import { buildPlanOverview, buildPlanWeeks, type TrainingPlan } from '../engine/muscleBuildingProgram';
import type { BiometricLog, ExerciseDefinition, UserProfile, WorkoutSession } from '../engine/types';
import { DAY_MS, localDateOffset, localDateString, parseLocalDate, weekStart } from '../utils/date';
import { activePlanWeekVolume } from './storage';
import { WEEKLY_SUMMARY_NOTIFY_AT, strengthLevelUp } from './weeklySummary';
import { canOpenAppScreens, getAppBridgeVersion, onAppMessage, openAppScreen, sendAppMessage } from './healthConnectBridge';
import { datesForWorkoutsLeft, forecastPlanWeek, isTrainingDate, liftDaysOf, weekChangesFor } from './sessionSchedule';

/**
 * Training reminders through the Treise Android app (H1-19) and iPhone app (H1-08). Four kinds, each only when there is something to act on
 * or a real result to show, never about a missed day or a streak:
 *   - the week: a workout no longer fits the week, naming the day it could go on (buildWeekReminder);
 *   - the Weekly summary is ready, Sunday 6:30 PM, after a week with at least one workout (buildWeekSummaryReminder);
 *   - a small muscle (side or rear shoulders, calves) got no hard sets and no workout is left this week, Saturday
 *     9:30 AM (buildTopUpReminder);
 *   - a main lift reached a new strength level, 9 AM the next morning, at most once in 14 days (buildStrengthLevelReminder).
 * planReminders keeps at most 1 a day and 2 a week across all four, the week first. The page only schedules them
 * while it is open and at most a week ahead, so after a week without opening the app nothing more is scheduled. The page works out what it says and when; the app only schedules it
 * on the phone and shows it (ReminderBridge.kt, NotificationBridge.swift). Nothing leaves the phone. In a browser, or an app too old to know
 * reminders, nothing is scheduled.
 *
 * Messages (JSON strings, on the Health Connect channel):
 *   page -> app  {type:'reminder-status'}                          is the app allowed to show notifications?
 *   app -> page  {type:'reminder-status', granted}
 *   page -> app  {type:'reminder-set', id, at, title, body, path}  show it at `at` (ms); the same id replaces it
 *   page -> app  {type:'reminder-cancel', id}
 * Turning reminders on opens the phone's notification prompt (treise://notifications; {type:'notifications'} on iPhone).
 */

/** The one reminder about this week: the page keeps it up to date, so it always says what the week needs now. */
export const WEEK_REMINDER_ID = 'week-missed-workout';
/** The athlete's choice, on this phone only. Reminders are on unless turned off (the phone still asks first). */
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

/** Only app versions that announce reminders (bridge version 6, Android and iPhone) can show them. */
export function areNativeRemindersAvailable(): boolean {
  return getAppBridgeVersion() >= 6;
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

/** Whether the phone lets the app show notifications. */
export function getReminderPermission(): Promise<boolean> {
  if (!areNativeRemindersAvailable()) return Promise.resolve(false);
  const answer = nextStatus(3000);
  sendAppMessage({ type: 'reminder-status' });
  return answer;
}

/** Shows the phone's notification prompt (from a tap) and resolves once the athlete answers. */
export function requestReminderPermission(): Promise<boolean> {
  if (!areNativeRemindersAvailable() || !canOpenAppScreens()) return Promise.resolve(false);
  const answer = nextStatus(120000);
  openAppScreen('notifications');
  return answer;
}

/** Cancels every reminder the page set (turning reminders off). */
export function cancelWeekReminder(): void {
  if (!areNativeRemindersAvailable()) return;
  for (const id of REMINDER_IDS) sendAppMessage({ type: 'reminder-cancel', id });
  writeReminderLog([]);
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
  profile: Pick<UserProfile, 'habitAnchor' | 'weekDayChanges' | 'planCycleStarts' | 'planStartWorkouts'> & { programType?: UserProfile['programType'] };
  exerciseCatalog: ExerciseDefinition[];
  now?: Date;
}): WeekReminder | undefined {
  const now = input.now ?? new Date();
  const todayStr = localDateString(now);
  const days = liftDaysOf(input.profile);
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

// ---------------------------------------------------------------------------------------------
// The other three reminders, and the limits across all four.

export const WEEK_SUMMARY_REMINDER_ID = 'week-summary';
export const TOP_UP_REMINDER_ID = 'week-top-up';
export const STRENGTH_LEVEL_REMINDER_ID = 'strength-level';
/** In priority order: when two want the same day or the week is full, the earlier one wins. */
export const REMINDER_IDS = [WEEK_REMINDER_ID, WEEK_SUMMARY_REMINDER_ID, STRENGTH_LEVEL_REMINDER_ID, TOP_UP_REMINDER_ID] as const;
export type ReminderId = (typeof REMINDER_IDS)[number];
/** At most this many reminders on one day, and in one week (Monday to Sunday), across all kinds. */
export const REMINDERS_PER_DAY = 1;
export const REMINDERS_PER_WEEK = 2;
/** A strength level reminder at most once in this many days. */
export const STRENGTH_LEVEL_REMINDER_GAP_DAYS = 14;
/** The small muscles a weekend top-up is for: a few sets of one isolation lift each, easy to fit in. */
export const TOP_UP_MUSCLES = ['SideDelts', 'RearDelts', 'Calves'] as const;
const TOP_UP_MUSCLE_NAME: Record<(typeof TOP_UP_MUSCLES)[number], string> = { SideDelts: 'side shoulders', RearDelts: 'rear shoulders', Calves: 'calves' };
/** Saturday 9:30 AM for the top-up; 9 AM the morning after for a strength level. */
const TOP_UP_AT = { hour: 9, minute: 30 } as const;
const STRENGTH_LEVEL_HOUR = 9;
/** The reminders set and when, on this phone only, so the limits count those already shown this week. */
const REMINDER_LOG_KEY = 'treise_reminder_log_v1';

export interface PlannedReminder extends WeekReminder {
  id: ReminderId;
  /** Where a tap opens the app (useLaunchLinks: ?tab=program, ?tab=chat, ?tab=analytics). */
  path: string;
}

export interface ReminderLogEntry {
  id: ReminderId;
  at: number;
}

function atTime(date: string, hour: number, minute = 0): number {
  const d = parseLocalDate(date);
  d.setHours(hour, minute, 0, 0);
  return d.getTime();
}

/** Sunday 6:30 PM this week, when the week has at least one finished workout (a week off gets no notification). */
export function buildWeekSummaryReminder(input: { workouts: WorkoutSession[]; now?: Date }): PlannedReminder | undefined {
  const now = input.now ?? new Date();
  const ws = weekStart(localDateString(now));
  const sunday = localDateOffset(6, parseLocalDate(ws));
  const at = atTime(sunday, WEEKLY_SUMMARY_NOTIFY_AT.hour, WEEKLY_SUMMARY_NOTIFY_AT.minute);
  if (at <= now.getTime()) return undefined;
  if (!input.workouts.some((w) => w.completed && w.date >= ws && w.date <= sunday)) return undefined;
  return {
    id: WEEK_SUMMARY_REMINDER_ID,
    at,
    title: 'Your week in review is ready',
    body: 'See which muscles hit their hard-set target and what next week brings.',
    path: '/?tab=program&review=current',
  };
}

/**
 * Saturday 9:30 AM, when a small muscle this plan week trains (side or rear shoulders, calves) has no hard sets and no
 * workout of the week is left to give it any. Only with training days set, since they say which workouts are left
 * this week.
 */
export function buildTopUpReminder(input: {
  profile: UserProfile;
  workouts: WorkoutSession[];
  plan: TrainingPlan;
  exerciseCatalog: ExerciseDefinition[];
  now?: Date;
}): PlannedReminder | undefined {
  const now = input.now ?? new Date();
  const todayStr = localDateString(now);
  const saturday = localDateOffset(5, parseLocalDate(weekStart(todayStr)));
  const at = atTime(saturday, TOP_UP_AT.hour, TOP_UP_AT.minute);
  if (at <= now.getTime()) return undefined;
  const days = liftDaysOf(input.profile);
  if (days.length === 0) return undefined;
  const planWeek = activePlanWeekVolume(input.profile, input.workouts, input.exerciseCatalog);
  if (!planWeek) return undefined;
  const overview = buildPlanOverview(input.workouts, input.plan, [], input.profile.planCycleStarts, input.profile.planStartWorkouts);
  const week = buildPlanWeeks(input.plan, overview).find((w) => w.week === planWeek.week);
  const left = week ? week.workouts.filter((w) => w.status !== 'done' && !w.isActive).length : 0;
  const trainedToday = input.workouts.some((w) => w.completed && w.date === todayStr);
  const dates = datesForWorkoutsLeft({ count: left, trainingDays: days, todayStr, trainedToday, weekDayChanges: weekChangesFor(input.profile.weekDayChanges, todayStr) });
  if (dates.some((d) => d !== undefined && d <= saturday)) return undefined;
  const muscle = TOP_UP_MUSCLES.find((m) => (planWeek.plannedSets[m] ?? 0) > 0 && (planWeek.loggedSets[m]?.direct ?? 0) === 0);
  if (!muscle) return undefined;
  const name = TOP_UP_MUSCLE_NAME[muscle];
  return {
    id: TOP_UP_REMINDER_ID,
    at,
    title: `A few sets for your ${name} this weekend?`,
    body: `Your ${name} got no hard sets this week. Ask the coach for a few to do at home or the gym.`,
    path: '/?tab=chat',
  };
}

/** 9 AM the morning after a workout that moved a main lift up a strength level, at most once in 14 days. */
export function buildStrengthLevelReminder(input: {
  profile: UserProfile;
  workouts: WorkoutSession[];
  biometrics: BiometricLog[];
  bodyweightKg: number;
  log?: ReminderLogEntry[];
  now?: Date;
}): PlannedReminder | undefined {
  const now = input.now ?? new Date();
  const done = input.workouts.filter((w) => w.completed).sort((a, b) => (a.completedAt ?? a.date).localeCompare(b.completedAt ?? b.date));
  const last = done[done.length - 1];
  if (!last) return undefined;
  const at = atTime(localDateOffset(1, parseLocalDate(last.date)), STRENGTH_LEVEL_HOUR);
  if (at <= now.getTime()) return undefined;
  const gap = STRENGTH_LEVEL_REMINDER_GAP_DAYS * DAY_MS;
  if ((input.log ?? []).some((e) => e.id === STRENGTH_LEVEL_REMINDER_ID && e.at < at && at - e.at < gap)) return undefined;
  const up = strengthLevelUp({ before: done.slice(0, -1), added: [last], profile: input.profile, biometrics: input.biometrics, bodyweightKg: input.bodyweightKg });
  if (!up) return undefined;
  return {
    id: STRENGTH_LEVEL_REMINDER_ID,
    at,
    title: `${up.movement} reached ${up.level}`,
    body: 'See where your main lifts stand in Strength standards.',
    path: '/?tab=analytics',
  };
}

/**
 * Which reminders to keep: in priority order (REMINDER_IDS), at most 1 a day and 2 a week (Monday to Sunday),
 * counting those already shown (the log entries before now). A reminder set again keeps its place.
 */
export function planReminders(candidates: PlannedReminder[], log: ReminderLogEntry[], now: Date = new Date()): PlannedReminder[] {
  const shown = log.filter((e) => e.at <= now.getTime());
  const dayOf = (at: number) => localDateString(new Date(at));
  const kept: PlannedReminder[] = [];
  const ordered = [...candidates].sort((a, b) => REMINDER_IDS.indexOf(a.id) - REMINDER_IDS.indexOf(b.id));
  for (const c of ordered) {
    if (c.at <= now.getTime()) continue;
    const taken = [...shown.map((e) => e.at), ...kept.map((k) => k.at)];
    const sameDay = taken.filter((t) => dayOf(t) === dayOf(c.at)).length;
    const sameWeek = taken.filter((t) => weekStart(dayOf(t)) === weekStart(dayOf(c.at))).length;
    if (sameDay >= REMINDERS_PER_DAY || sameWeek >= REMINDERS_PER_WEEK) continue;
    kept.push(c);
  }
  return kept;
}

export function readReminderLog(): ReminderLogEntry[] {
  try {
    const raw = JSON.parse(localStorage.getItem(REMINDER_LOG_KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter((e) => REMINDER_IDS.includes(e?.id) && typeof e?.at === 'number') : [];
  } catch {
    return [];
  }
}

function writeReminderLog(entries: ReminderLogEntry[]): void {
  try {
    // A month is enough for the weekly limit and the 14-day strength level gap.
    const since = Date.now() - 31 * DAY_MS;
    localStorage.setItem(REMINDER_LOG_KEY, JSON.stringify(entries.filter((e) => e.at >= since)));
  } catch {
    // Private mode: the limits count this visit only.
  }
}

/** Sets the reminders that pass the limits on the phone and cancels the rest, or cancels all when reminders are off. */
export function syncTrainingReminders(candidates: PlannedReminder[], now: Date = new Date()): void {
  if (!areNativeRemindersAvailable()) return;
  if (!weekRemindersEnabled()) {
    cancelWeekReminder();
    return;
  }
  const log = readReminderLog();
  const kept = planReminders(candidates, log, now);
  for (const id of REMINDER_IDS) {
    const r = kept.find((k) => k.id === id);
    if (r) sendAppMessage({ type: 'reminder-set', id, at: r.at, title: r.title, body: r.body, path: r.path });
    else sendAppMessage({ type: 'reminder-cancel', id });
  }
  // Shown ones stay in the log; those still ahead are now exactly the kept ones.
  writeReminderLog([...log.filter((e) => e.at <= now.getTime()), ...kept.map((k) => ({ id: k.id, at: k.at }))]);
}
