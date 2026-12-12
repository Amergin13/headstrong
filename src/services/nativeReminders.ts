import { buildPlanOverview, buildPlanWeeks, type TrainingPlan } from '../engine/muscleBuildingProgram';
import type { ExerciseDefinition, UserProfile, WorkoutSession } from '../engine/types';
import { localDateString, parseLocalDate, weekStart } from '../utils/date';
import { canOpenAppScreens, getAppBridgeVersion, isIosApp, onAppMessage, openAppScreen, sendAppMessage } from './healthConnectBridge';
import { forecastPlanWeek, isTrainingDate, trainingDaysOf, weekChangesFor } from './sessionSchedule';

/**
 * Training reminders through the Treise Android app (H1-19): a notification on the phone when a workout no longer
 * fits the week, naming the day it could go on. The page works out what it says and when; the app only schedules it
 * on the phone and shows it (ReminderBridge.kt). Nothing leaves the phone. In a browser, or an app too old to know
 * reminders, nothing is scheduled.
 *
 * Messages (JSON strings, on the Health Connect channel):
 *   page -> app  {type:'reminder-status'}                          is the app allowed to show notifications?
 *   app -> page  {type:'reminder-status', granted}
 *   page -> app  {type:'reminder-set', id, at, title, body, path}  show it at `at` (ms); the same id replaces it
 *   page -> app  {type:'reminder-cancel', id}
 * Turning reminders on opens Android's notification prompt (treise://notifications).
 */

/** The one reminder about this week: the page keeps it up to date, so it always says what the week needs now. */
export const WEEK_REMINDER_ID = 'week-missed-workout';
/** The athlete's choice, on this phone only. Reminders are on unless turned off (Android still asks first). */
export const WEEK_REMINDERS_STORAGE_KEY = 'treise_week_reminders_v1';
/** The reminder shows at 9 in the morning of the day it suggests. */
export const WEEK_REMINDER_HOUR = 9;
/** Fired when reminders are turned on or off, so the page sets or cancels this week's reminder. */
export const WEEK_REMINDERS_CHANGED_EVENT = 'treise:week-reminders-changed';

export interface WeekReminder {
  at: number;
  title: string;
  body: string;
}

/** Only Android app versions that announce reminders (bridge version 6) can show them. */
export function areNativeRemindersAvailable(): boolean {
  return !isIosApp() && getAppBridgeVersion() >= 6;
}

export function weekRemindersEnabled(): boolean {
  try {
    return localStorage.getItem(WEEK_REMINDERS_STORAGE_KEY) !== '0';
  } catch {
    return true;
  }
}

export function setWeekRemindersEnabled(on: boolean): void {
  try {
    localStorage.setItem(WEEK_REMINDERS_STORAGE_KEY, on ? '1' : '0');
  } catch {
    // Private mode: the choice lasts this visit.
  }
  if (!on) cancelWeekReminder();
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(WEEK_REMINDERS_CHANGED_EVENT));
}

function nextStatus(timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const off = onAppMessage((msg) => {
      if (msg?.type !== 'reminder-status') return;
      off();
      clearTimeout(timer);
      resolve(Boolean(msg.granted));
    });
    const timer = setTimeout(() => {
      off();
      resolve(false);
    }, timeoutMs);
  });
}

/** Whether Android lets the app show notifications. */
export function getReminderPermission(): Promise<boolean> {
  if (!areNativeRemindersAvailable()) return Promise.resolve(false);
  const answer = nextStatus(3000);
  sendAppMessage({ type: 'reminder-status' });
  return answer;
}

/** Shows Android's notification prompt (from a tap) and resolves once the athlete answers. */
export function requestReminderPermission(): Promise<boolean> {
  if (!areNativeRemindersAvailable() || !canOpenAppScreens()) return Promise.resolve(false);
  const answer = nextStatus(120000);
  openAppScreen('notifications');
  return answer;
}

export function cancelWeekReminder(): void {
  if (areNativeRemindersAvailable()) sendAppMessage({ type: 'reminder-cancel', id: WEEK_REMINDER_ID });
}

/**
 * The reminder for the next training day, in case it is missed. It shows the morning after that day, when the workout
 * left over no longer fits the training days left: the same suggestion the Program page and that rest day show
 * ("Train lower body B today"), worked out as if the training day passed with nothing logged. None when the week still
 * fits, the next training day is the last of the week, or the athlete dismissed this week's suggestion. Logging the
 * workout changes the next training day, so the page sets the reminder again and the old one is replaced.
 */
export function buildWeekReminder(input: {
  workouts: WorkoutSession[];
  plan: TrainingPlan;
  profile: Pick<UserProfile, 'habitAnchor' | 'weekDayChanges' | 'planCycleStarts' | 'planStartWorkouts'>;
  exerciseCatalog: ExerciseDefinition[];
  now?: Date;
}): WeekReminder | undefined {
  const now = input.now ?? new Date();
  const todayStr = localDateString(now);
  const days = trainingDaysOf(input.profile.habitAnchor);
  if (days.length === 0) return undefined;
  const trainedToday = input.workouts.some((w) => w.completed && w.date === todayStr);
  // The next training day still to come this week (today unless already trained).
  let trainingDay: string | undefined;
  for (let i = trainedToday ? 1 : 0; i < 7; i++) {
    const d = parseLocalDate(todayStr);
    d.setDate(d.getDate() + i);
    const ds = localDateString(d);
    if (weekStart(ds) !== weekStart(todayStr)) break;
    if (isTrainingDate(ds, days, weekChangesFor(input.profile.weekDayChanges, ds))) {
      trainingDay = ds;
      break;
    }
  }
  if (!trainingDay) return undefined;
  const after = parseLocalDate(trainingDay);
  after.setDate(after.getDate() + 1);
  const afterStr = localDateString(after);
  if (weekStart(afterStr) !== weekStart(trainingDay)) return undefined;
  if (weekChangesFor(input.profile.weekDayChanges, afterStr)?.dismissed) return undefined;
  const overview = buildPlanOverview(input.workouts, input.plan, [], input.profile.planCycleStarts, input.profile.planStartWorkouts);
  const weeks = buildPlanWeeks(input.plan, overview);
  const week = weeks.find((w) => w.week === overview.activeWeek) ?? weeks.find((w) => w.status === 'current');
  if (!week) return undefined;
  const forecast = forecastPlanWeek({ week, plan: input.plan, profile: input.profile, exerciseCatalog: input.exerciseCatalog, todayStr: afterStr });
  const addDay = forecast && !forecast.onTrack ? forecast.options.find((o) => o.kind === 'add_day') : undefined;
  if (!addDay?.days?.length) return undefined;
  const at = parseLocalDate(afterStr);
  at.setHours(WEEK_REMINDER_HOUR, 0, 0, 0);
  if (at.getTime() <= now.getTime()) return undefined;
  return { at: at.getTime(), title: addDay.headline, body: addDay.reason };
}

/** Sets this week's reminder on the phone, or cancels it when the week needs none or reminders are off. */
export function syncWeekReminder(reminder: WeekReminder | undefined): void {
  if (!areNativeRemindersAvailable()) return;
  if (!reminder || !weekRemindersEnabled()) {
    cancelWeekReminder();
    return;
  }
  sendAppMessage({ type: 'reminder-set', id: WEEK_REMINDER_ID, at: reminder.at, title: reminder.title, body: reminder.body, path: '/' });
}
