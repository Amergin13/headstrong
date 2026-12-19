/**
 * The Workout page's 7-day strip: days already trained, today, and the days the next sessions
 * are expected to fall on. Expected days come from the recovery model (each session waits until
 * its muscles recover), never from a fixed calendar.
 */
import { isTimedExercise } from '../engine/e1rm';
import {
  TrainingPlan,
  generatePlanWorkout,
  getNextProgramWorkoutNumber,
  getProgramWorkoutNumber,
  getSessionPlanId,
  isActiveSlot,
  lastLiftNumber,
  planWorkoutLabel,
} from '../engine/muscleBuildingProgram';
import { getPlanById } from '../engine/trainingPlans';
import { PlanWeekForecast, PlanWeekOverview, planWeekForecast } from '../engine/muscleBuildingProgram';
import { getExerciseBiomechanicalMeta } from '../engine/knowledgeGraph';
import { mentionsIn } from '../engine/objectModel';
import type { UserProfile } from '../engine/types';
import { evaluateSessionRecovery, getDisplayReadyAt, getTrainableReadyAt, getWorkoutCompletedAt, LOW_RECOVERY_OPTION_SENTENCE, plainMuscleName, restDayLines } from '../engine/recovery';
import { ExerciseDefinition, ExerciseSession, HabitAnchor, ProgramSplitType, WeekDayChanges, WeekdayShort, WorkoutSession } from '../engine/types';
import { formatWorkoutDate, localDateOffset, localDateString, parseLocalDate, weekStart, workoutDay } from '../utils/date';
import { getNextSplitDay, getSplitTemplateExerciseIds, SplitDayType } from './workoutGenerator';
import { isWorkingSet } from '../engine/sets';

export type StripDayStatus = 'trained' | 'planned' | 'rest';

/**
 * Training days (H1-19): the days of the week the athlete said they can train, picked in onboarding, on
 * Goal settings or with the coach. They decide WHEN; the plan's queue decides WHAT comes next; recovery
 * only checks. Stored as `habitAnchor.preferredDays`: undefined means never asked, an empty list means
 * "It varies" (each workout then goes on the first day its muscles have recovered).
 */
export const TRAINING_WEEKDAYS: WeekdayShort[] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
/** Fewest training days a week the picker accepts (matches the weekly sessions goal's floor). */
export const MIN_TRAINING_DAYS = 2;
/** From this many training days a week, a new athlete starts on the 4-workout plan. */
export const FOUR_DAY_PLAN_FROM_DAYS = 4;
/** Two training days: two full-body workouts a week (starterPlan.ts 'lift2'). */
export const TWO_DAY_PLAN_DAYS = 2;

/** The athlete's training days in week order (Mon first); empty when never asked or "It varies". */
export function trainingDaysOf(anchor: HabitAnchor | undefined): WeekdayShort[] {
  const days = new Set(anchor?.preferredDays ?? []);
  return TRAINING_WEEKDAYS.filter((d) => days.has(d));
}

/** True once the athlete has answered "Which days can you train?" (days picked, or "It varies"). */
export function trainingDaysAnswered(anchor: HabitAnchor | undefined): boolean {
  return Array.isArray(anchor?.preferredDays);
}

/** The plan a new athlete starts on for this many training days. */
export function planTypeForTrainingDays(dayCount: number): ProgramSplitType {
  return dayCount >= FOUR_DAY_PLAN_FROM_DAYS ? 'starter_4day' : dayCount === TWO_DAY_PLAN_DAYS ? 'starter_2day' : 'starter_6wk';
}

/** Lifting workouts a week in each built-in starter program: the number of training days that picks it. */
export const STARTER_LIFT_DAYS: Partial<Record<ProgramSplitType, number>> = { starter_2day: 2, starter_6wk: 3, starter_4day: 4 };

/**
 * The days a program with `count` lifting workouts a week trains on: every training day when there are no more than
 * that, else the `count` spread furthest apart round the week (Mon, Tue, Thu and Fri give two full-body workouts Mon
 * and Thu, never Mon and Tue back to back). Ties go to the earliest days.
 */
export function spreadTrainingDays(days: WeekdayShort[], count: number): WeekdayShort[] {
  const ordered = trainingDaysOf({ preferredDays: days });
  if (count <= 0 || ordered.length <= count) return ordered;
  const index = (d: WeekdayShort) => TRAINING_WEEKDAYS.indexOf(d);
  const smallestGap = (pick: WeekdayShort[]) =>
    Math.min(...pick.map((d, i) => (i + 1 < pick.length ? index(pick[i + 1]) - index(d) : index(pick[0]) + 7 - index(d))));
  let best: WeekdayShort[] = ordered.slice(0, count);
  const choose = (from: number, pick: WeekdayShort[]) => {
    if (pick.length === count) {
      if (smallestGap(pick) > smallestGap(best)) best = pick;
      return;
    }
    for (let i = from; i <= ordered.length - (count - pick.length); i++) choose(i + 1, [...pick, ordered[i]]);
  };
  choose(0, []);
  return best;
}

/**
 * The athlete's training days after picking a program: the days define the program, so a built-in starter program
 * with fewer workouts a week than the athlete has days keeps the days spread furthest apart (spreadTrainingDays).
 * Undefined when the days stay as they are.
 */
export function trainingDaysForProgram(anchor: HabitAnchor | undefined, programType: ProgramSplitType): WeekdayShort[] | undefined {
  const count = STARTER_LIFT_DAYS[programType];
  const days = trainingDaysOf(anchor);
  if (count === undefined || days.length <= count) return undefined;
  return spreadTrainingDays(days, count);
}

/**
 * The days the program lifts on: the athlete's training days, or, when a starter program lifts on fewer, the ones
 * spread furthest apart (Mon, Tue, Thu and Fri on 2 days: Mon and Thu). The days the athlete gave stay saved as they
 * are, so switching to a program with more workouts uses all of them again. Everything that places workouts on days
 * (the week strip, the forecast, missed days, reminders, the weekly goal) reads this.
 */
export function liftDaysOf(profile: Pick<UserProfile, 'habitAnchor'> & { programType?: UserProfile['programType'] }): WeekdayShort[] {
  return (profile.programType && trainingDaysForProgram(profile.habitAnchor, profile.programType)) || trainingDaysOf(profile.habitAnchor);
}

/** "Mon, Wed and Fri", in week order; `asGiven` keeps the order passed (a run such as Sat, Sun and Mon). */
export function formatTrainingDays(days: WeekdayShort[], asGiven = false): string {
  const ordered = asGiven ? days : TRAINING_WEEKDAYS.filter((d) => days.includes(d));
  return ordered.length <= 1 ? ordered.join('') : `${ordered.slice(0, -1).join(', ')} and ${ordered[ordered.length - 1]}`;
}

/** Three or more training days in a row (Sun to Mon counts), which leaves little time to recover; else null. */
export function backToBackTrainingDays(days: WeekdayShort[]): WeekdayShort[] | null {
  const ordered = trainingDaysOf({ preferredDays: days });
  if (ordered.length < 3 || ordered.length >= 7) return null;
  const on = TRAINING_WEEKDAYS.map((d) => ordered.includes(d));
  // Start the scan just after a day off, so a run across Sunday to Monday stays whole.
  const start = on.findIndex((v) => !v);
  let run: WeekdayShort[] = [];
  let best: WeekdayShort[] = [];
  for (let i = 1; i <= 7; i++) {
    const idx = (start + i) % 7;
    if (on[idx]) {
      run.push(TRAINING_WEEKDAYS[idx]);
      if (run.length > best.length) best = [...run];
    } else run = [];
  }
  return best.length >= 3 ? best : null;
}

/** Weekdays named in a message ("Monday, Wednesday and Friday", "mon wed fri", "weekdays"), in week order, read through the object model's Week days. */
export function weekdaysNamedIn(text: string): WeekdayShort[] {
  return mentionsIn(text).days;
}

/** The weekdays left this week, from today (tomorrow once today is trained) to Sunday. */
export function upcomingDaysThisWeek(todayStr: string, trainedToday: boolean): WeekdayShort[] {
  const out: WeekdayShort[] = [];
  const sunday = localDateOffset(6, parseLocalDate(weekStart(todayStr)));
  for (let d = nextTrainingDateFrom(todayStr, trainedToday); d <= sunday; d = localDateOffset(1, parseLocalDate(d))) out.push(weekdayOf(d));
  return out;
}

/** The training weekday a local date falls on ("Mon" … "Sun"). */
export function weekdayOf(date: string): WeekdayShort {
  return WEEKDAY_LABELS[parseLocalDate(date).getDay()] as WeekdayShort;
}

/** A saved week change that is well formed, else undefined (storage migration v13 and backup import). */
export function cleanWeekDayChanges(raw: unknown): WeekDayChanges | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  if (typeof r.weekStart !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(r.weekStart)) return undefined;
  const days = (v: unknown) => (Array.isArray(v) ? TRAINING_WEEKDAYS.filter((d) => v.includes(d)) : []);
  const added = days(r.added);
  const removed = days(r.removed).filter((d) => !added.includes(d));
  return {
    weekStart: weekStart(r.weekStart),
    ...(added.length ? { added } : {}),
    ...(removed.length ? { removed } : {}),
    ...(r.dismissed === true ? { dismissed: true } : {}),
  };
}

/** The week change in force for the week `todayStr` falls in, else undefined (a passed week snaps back). */
export function weekChangesFor(changes: WeekDayChanges | undefined, todayStr: string): WeekDayChanges | undefined {
  return changes && changes.weekStart === weekStart(todayStr) ? changes : undefined;
}

/** This week's changes with `days` added: the week's suggestions on Accept, and signing up. */
export function addDaysThisWeek(changes: WeekDayChanges | undefined, days: WeekdayShort[], todayStr: string): WeekDayChanges | undefined {
  const current = weekChangesFor(changes, todayStr);
  return cleanWeekDayChanges({
    ...current,
    weekStart: weekStart(todayStr),
    added: [...(current?.added ?? []), ...days],
    removed: (current?.removed ?? []).filter((d) => !days.includes(d)),
  });
}

/**
 * "Start my first workout" opens on a workout whatever day the athlete signs up: when today isn't one of the days they
 * chose, it joins this week only, so their own days stay as chosen and every tab reads today as a training day. Nothing
 * to add on a training day, with no set days ("It varies"), or when an imported log already has a workout today.
 */
export function firstWorkoutWeekChanges(
  profile: Pick<UserProfile, 'habitAnchor' | 'weekDayChanges'> & { programType?: UserProfile['programType'] },
  workouts: WorkoutSession[],
  todayStr: string = localDateString()
): WeekDayChanges | undefined {
  const days = liftDaysOf(profile);
  const changes = weekChangesFor(profile.weekDayChanges, todayStr);
  if (days.length === 0 || isTrainingDate(todayStr, days, changes)) return profile.weekDayChanges;
  if (workouts.some((w) => w.completed && workoutDay(w) === todayStr)) return profile.weekDayChanges;
  return addDaysThisWeek(changes, [weekdayOf(todayStr)], todayStr);
}

/** Is `date` a training day: one of the usual days, with that week's additions and days the athlete can't make. */
export function isTrainingDate(date: string, days: WeekdayShort[], changes?: WeekDayChanges): boolean {
  const wd = WEEKDAY_LABELS[parseLocalDate(date).getDay()] as WeekdayShort;
  if (changes && weekStart(date) === changes.weekStart) {
    if (changes.removed?.includes(wd)) return false;
    if (changes.added?.includes(wd)) return true;
  }
  return days.includes(wd);
}

/** The week's training days after its changes (Program > This week, the week forecast). */
export function trainingDaysThisWeek(days: WeekdayShort[], changes: WeekDayChanges | undefined): WeekdayShort[] {
  return TRAINING_WEEKDAYS.filter((d) => (changes?.removed?.includes(d) ? false : changes?.added?.includes(d) || days.includes(d)));
}

/**
 * The next `count` training-day dates from `fromDate` (inclusive): the days each workout left in the queue
 * goes on, in plan order, with this week's changes. Empty without training days.
 */
export function upcomingTrainingDates(days: WeekdayShort[], fromDate: string, count: number, changes?: WeekDayChanges): string[] {
  if (days.length === 0 || count <= 0) return [];
  const out: string[] = [];
  const d = parseLocalDate(fromDate);
  for (let i = 0; out.length < count && i < count * 7 + 7; i++) {
    const date = localDateString(d);
    if (isTrainingDate(date, days, changes)) out.push(date);
    d.setDate(d.getDate() + 1);
  }
  return out;
}

/**
 * When each workout left this week falls (Program > This week), in plan order: a date on the athlete's
 * training days, or undefined once it falls after this week's Sunday ("Next week": the plan waits and
 * its sets still count toward the plan week). Empty without training days.
 */
export function datesForWorkoutsLeft(input: {
  count: number;
  trainingDays: WeekdayShort[];
  todayStr: string;
  trainedToday: boolean;
  /** This week's changes (days added or that the athlete can't make). */
  weekDayChanges?: WeekDayChanges;
}): Array<string | undefined> {
  const sunday = localDateOffset(6, parseLocalDate(weekStart(input.todayStr)));
  return upcomingTrainingDates(input.trainingDays, nextTrainingDateFrom(input.todayStr, input.trainedToday), input.count, input.weekDayChanges).map((d) =>
    d <= sunday ? d : undefined
  );
}

/**
 * The quiet "Missed Wednesday" on Program's next workout: training days that passed this week without a workout,
 * unless a workout on another day made them up. Days before the first workout ever, and days the athlete said they
 * can't make, were not missed. On a program, days before its first workout weren't missed either (`programStart`:
 * that workout's date, or null before it), and no more days are missed than the week has workouts left
 * (`workoutsLeft`): 2 workouts on 3 training days leave a day spare.
 */
export function missedDaysLabel(input: {
  workouts: WorkoutSession[];
  trainingDays: WeekdayShort[];
  todayStr: string;
  weekDayChanges?: WeekDayChanges;
  programStart?: string | null;
  workoutsLeft?: number;
}): string | undefined {
  const monday = weekStart(input.todayStr);
  const trained = input.workouts.filter((w) => w.completed).map((w) => localDateString(new Date(getWorkoutCompletedAt(w)))).sort();
  if (trained.length === 0 || input.programStart === null) return undefined;
  const from = input.programStart && input.programStart > trained[0] ? input.programStart : trained[0];
  const passed = Array.from({ length: 7 }, (_, i) => localDateOffset(i, parseLocalDate(monday))).filter(
    (d) => d < input.todayStr && d > from && isTrainingDate(d, input.trainingDays, input.weekDayChanges)
  );
  // Today's workout on a training day is today's own; on any other day it makes up an earlier one.
  const todayIsTrainingDay = isTrainingDate(input.todayStr, input.trainingDays, input.weekDayChanges);
  const done = trained.filter((d) => d >= monday && d <= input.todayStr && !(d === input.todayStr && todayIsTrainingDay));
  const open = passed.filter((d) => !done.includes(d));
  const madeUp = done.filter((d) => !passed.includes(d) && d > from).length;
  const missed = open.slice(madeUp, input.workoutsLeft === undefined ? undefined : madeUp + input.workoutsLeft).map((d) => parseLocalDate(d).toLocaleDateString('en-US', { weekday: 'long' }));
  if (missed.length === 0) return undefined;
  return `Missed ${missed.length === 1 ? missed[0] : `${missed.slice(0, -1).join(', ')} and ${missed[missed.length - 1]}`}`;
}

/** A planned workout's day in a row: "Today", "Tomorrow", "Fri, Dec 18", or "Next week". */
export function plannedDayLabel(date: string | undefined, todayStr: string): string {
  if (!date) return 'Next week';
  if (date === todayStr) return 'Today';
  if (date === localDateOffset(1, parseLocalDate(todayStr))) return 'Tomorrow';
  return formatWorkoutDate(date);
}

/** A workout's day in its row: "Mon" in this calendar week, "Next week" when it falls after Sunday, else "Fri, Dec 18". */
export function workoutRowDayLabel(date: string | undefined, todayStr: string): string {
  if (!date) return 'Next week';
  const label = formatWorkoutDate(date);
  return weekStart(date) === weekStart(todayStr) ? label.split(',')[0] : label;
}

/** The first day the next workout can go on: today, unless a workout was already finished today. */
export function nextTrainingDateFrom(todayStr: string, trainedToday: boolean): string {
  return trainedToday ? localDateOffset(1, parseLocalDate(todayStr)) : todayStr;
}

export interface UpcomingSessionPreview {
  name: string;
  splitDay?: string;
  programWorkoutNumber?: number;
  totalProgramWorkouts?: number;
  exercises: Array<{
    exerciseId: string;
    name: string;
    setsCount: number;
    targetLabel: string;
  }>;
}

export interface StripDay {
  date: string;
  /** 'Sat', 'Sun', ... */
  label: string;
  isToday: boolean;
  status: StripDayStatus;
  /** One of the athlete's training days (H1-19). */
  isTrainingDay?: boolean;
  /** A training day that passed without a workout: shown as quietly as a rest day, never as a warning. The
   * workout was not lost; it is still next in the queue. */
  missed?: boolean;
  /** Scheduled workout preview for upcoming 'planned' training days. */
  plannedSession?: UpcomingSessionPreview;
  /** A rest day other than today: why rest matters, then what is recovering that day (restDayLines), counting the
   * workouts planned before it. Today's rest day is worked out live on the Workout tab. */
  restLines?: [string, string];
  /** A planned workout whose muscles won't have recovered by the end of that day, counting the workouts planned
   * before it (recoveryClashOn). Recovery only checks: the workout stays on its day until the athlete swaps it. */
  recoveryClash?: RecoveryClash;
}

/**
 * Training days decide when and the plan decides what (H1-19), so two workouts for the same muscles can land too
 * close together. Recovery checks each planned day: a muscle the workout trains most that won't have recovered by the
 * end of that day is a clash. A muscle that recovers later that same day isn't, so a near miss is never flagged.
 */
export interface RecoveryClash {
  /** Lower case, most-limiting first, at most 2: ["chest"]. */
  muscles: string[];
  /** When the last of them has recovered. */
  readyAt: number;
  /** The next plan workout this plan week whose muscles have recovered by then, to do first ("Do legs first"). */
  swap?: { workoutNumber: number; name: string };
}

/**
 * The clash in two lines, for the planned day on the week strip: what won't have recovered and until when, then
 * what to do that day. "Your chest won't have recovered by Tuesday: it needs until Wed 7 AM." /
 * "That day, do legs and abs first; chest and back stays next."
 */
export function recoveryClashLines(clash: RecoveryClash, date: string, sessionName: string): [string, string] {
  const dayName = WEEKDAY_NAMES[WEEKDAY_LABELS[parseLocalDate(date).getDay()]];
  const ready = new Date(getDisplayReadyAt(clash.readyAt));
  const when = `${WEEKDAY_LABELS[ready.getDay()]} ${ready.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
  const muscles = clash.muscles.join(' and ');
  const line1 = `Your ${muscles} won't have recovered by ${dayName}: ${clash.muscles.length > 1 ? 'they need' : 'it needs'} until ${when}.`;
  const line2 = clash.swap
    ? `That day, do ${clash.swap.name.toLowerCase()} first; ${sessionName.toLowerCase()} stays next.`
    : `If you train that day, ${LOW_RECOVERY_OPTION_SENTENCE}`;
  return [line1, line2];
}

function endOfDay(date: string): number {
  const d = parseLocalDate(date);
  d.setHours(23, 59, 0, 0);
  return d.getTime();
}

/**
 * Does `session` on `date` clash with recovery, given the workouts done or planned before it? `alternatives` are the
 * plan's next workouts in order; the first that has recovered by the end of the day, in the same plan week and not
 * the plan's last workout (it ends the run), is the swap.
 */
export function recoveryClashOn(input: {
  session: WorkoutSession;
  date: string;
  before: WorkoutSession[];
  exerciseCatalog: ExerciseDefinition[];
  plan?: TrainingPlan;
  alternatives?: WorkoutSession[];
}): RecoveryClash | undefined {
  const at = endOfDay(input.date);
  const gate = evaluateSessionRecovery(input.session, input.before, input.exerciseCatalog, at);
  const limiting = gate.limitingMuscles.filter((m) => m.readyAt > at);
  if (limiting.length === 0) return undefined;
  const plan = input.plan;
  const number = getProgramWorkoutNumber(input.session);
  const weekOf = (n: number | undefined) => plan?.templates.find((t) => t.workoutNumber === n)?.week;
  const swapSession = plan
    ? (input.alternatives ?? []).find((alt) => {
        const n = getProgramWorkoutNumber(alt);
        if (n === undefined || n === number || n === lastLiftNumber(plan) || weekOf(n) !== weekOf(number)) return false;
        const g = evaluateSessionRecovery(alt, input.before, input.exerciseCatalog, at);
        return g.limitingMuscles.every((m) => m.readyAt <= at);
      })
    : undefined;
  const swapNumber = swapSession ? getProgramWorkoutNumber(swapSession) : undefined;
  return {
    muscles: limiting.slice(0, 2).map((m) => plainMuscleName(m.muscle)),
    readyAt: Math.max(...limiting.map((m) => m.readyAt)),
    ...(swapSession && swapNumber !== undefined ? { swap: { workoutNumber: swapNumber, name: planWorkoutLabel(swapSession.name) } } : {}),
  };
}

const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEKDAY_NAMES: Record<string, string> = { Sun: 'Sunday', Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday', Fri: 'Friday', Sat: 'Saturday' };
/** Sessions are assumed to be trained in the early evening when projecting ahead. */
const PROJECTED_TRAINING_HOUR = 18;

function asCompleted(session: WorkoutSession, at: number, index: number): WorkoutSession {
  return {
    ...session,
    id: `projected-${index}`,
    completed: true,
    completedAt: new Date(at).toISOString(),
    date: localDateString(new Date(at)),
    exercises: session.exercises.map((ex) => ({
      ...ex,
      sets: ex.sets.map((s) => ({ ...s, completed: true, actualReps: s.actualReps ?? s.targetReps })),
    })),
  };
}

/** Minimal session for a split day: enough for the recovery model (exercises and set counts). */
function splitDaySession(split: SplitDayType, catalog: ExerciseDefinition[]): WorkoutSession {
  const exercises: ExerciseSession[] = getSplitTemplateExerciseIds(split).map((id, i) => {
    const def = catalog.find((d) => d.id === id);
    return {
      id: `projected-${split}-${i}`,
      exerciseId: id,
      name: def?.name ?? id,
      pillar: def?.pillar ?? 'Horizontal Push',
      equipment: def?.equipment ?? 'barbell',
      minReps: 8,
      maxReps: 12,
      sets: [1, 2, 3].map((n) => ({ id: `${id}-${n}`, setNumber: n, targetWeightKg: 0, targetReps: 10, targetRir: 2, completed: false })),
    } as ExerciseSession;
  });
  return {
    id: `projected-${split}`,
    date: localDateString(),
    name: split,
    splitDay: split,
    exercises,
    completed: false,
    readinessState: 'Normal',
    readinessZScore: 0,
  };
}

/** The session that follows `session` in the athlete's program. */
export function getFollowingSession(
  session: WorkoutSession,
  programType: ProgramSplitType | undefined,
  catalog: ExerciseDefinition[],
  plan?: TrainingPlan
): WorkoutSession {
  const planNumber = getProgramWorkoutNumber(session);
  const planId = getSessionPlanId(session);
  if (planNumber && planId) {
    const p = plan && plan.id === planId ? plan : getPlanById(planId);
    // The next lifting workout; active days aren't lifting sessions.
    const lifts = p.templates.filter((t) => !isActiveSlot(t)).map((t) => t.workoutNumber);
    return generatePlanWorkout(p, lifts.find((n) => n > planNumber) ?? lifts[0] ?? 1);
  }
  return splitDaySession(getNextSplitDay(session.splitDay, programType), catalog);
}

function toUpcomingPreview(session: WorkoutSession, plan?: TrainingPlan): UpcomingSessionPreview {
  const num = getProgramWorkoutNumber(session);
  const planId = getSessionPlanId(session);
  const p = num && planId ? (plan && plan.id === planId ? plan : getPlanById(planId)) : undefined;
  const totalProgramWorkouts = p ? p.templates.filter((t) => !isActiveSlot(t)).length : undefined;
  return {
    name: planWorkoutLabel(session.name),
    splitDay: session.splitDay,
    ...(num ? { programWorkoutNumber: num, totalProgramWorkouts } : {}),
    exercises: session.exercises.map((ex) => {
      const working = ex.sets.filter((s) => isWorkingSet(s));
      const sets = working.length > 0 ? working : ex.sets;
      const timed = isTimedExercise(ex);
      const holdSecs = sets[0]?.targetDurationSeconds ?? ex.durationSeconds ?? 45;
      const targetLabel = timed
        ? `${holdSecs}s hold`
        : ex.minReps === ex.maxReps
        ? `${ex.minReps} reps`
        : `${ex.minReps}–${ex.maxReps} reps`;
      return {
        exerciseId: ex.exerciseId,
        name: ex.name,
        setsCount: sets.length,
        targetLabel,
      };
    }),
  };
}

/**
 * The week the Workout tab shows, for this athlete: every surface that asks about a day (Workout, Nutrition, the
 * coach) reads this one, so a day is a training day or a rest day everywhere or nowhere.
 */
export function workoutWeekFor(input: {
  profile: Pick<UserProfile, 'programType' | 'habitAnchor' | 'weekDayChanges' | 'planCycleStarts' | 'planStartWorkouts'>;
  workouts: WorkoutSession[];
  /** The queued session, or the one in progress. */
  activeWorkout: WorkoutSession;
  plan?: TrainingPlan;
  exerciseCatalog: ExerciseDefinition[];
  now?: number;
}): StripDay[] {
  const { profile, workouts, activeWorkout, plan, exerciseCatalog } = input;
  return buildWeekStrip({
    workouts,
    nextSession: activeWorkout,
    programType: profile.programType,
    plan,
    exerciseCatalog,
    trainingDays: liftDaysOf(profile),
    weekDayChanges: weekChangesFor(profile.weekDayChanges, localDateString(new Date(input.now ?? Date.now()))),
    now: input.now,
    planNextWorkoutNumber: plan ? getNextProgramWorkoutNumber(workouts, plan, profile.planCycleStarts, profile.planStartWorkouts) : undefined,
  });
}

/**
 * Whether the Workout tab treats a day as a training day: a workout done or planned on it, one of the training days
 * even if it passed without a workout, or today once a set of today's workout is logged.
 */
export function isWorkoutTrainingDay(day: StripDay, activeWorkout?: WorkoutSession): boolean {
  if (day.status !== 'rest' || day.missed) return true;
  return day.isToday && Boolean(activeWorkout?.exercises.some((ex) => ex.sets.some((s) => s.completed)));
}

export function buildWeekStrip(input: {
  workouts: WorkoutSession[];
  /** The queued session (today's or the next one). */
  nextSession: WorkoutSession;
  programType?: ProgramSplitType;
  /** The athlete's plan, so projected plan sessions use their goal's sets. */
  plan?: TrainingPlan;
  exerciseCatalog: ExerciseDefinition[];
  /** The athlete's training days (trainingDaysOf): workouts go on them in plan order. Empty: recovery decides. */
  trainingDays?: WeekdayShort[];
  /** This week's changes to the training days (weekChangesFor). */
  weekDayChanges?: WeekDayChanges;
  /** The plan's next workout (getNextProgramWorkoutNumber). When the queued session is one done first, this one follows it. */
  planNextWorkoutNumber?: number;
  now?: number;
  daysBefore?: number;
  daysAfter?: number;
}): StripDay[] {
  const now = input.now ?? Date.now();
  const today = new Date(now);
  // Today sits in the middle of the week.
  const daysBefore = input.daysBefore ?? 3;
  const daysAfter = input.daysAfter ?? 3;
  const dates = Array.from({ length: daysBefore + 1 + daysAfter }, (_, i) => localDateOffset(i - daysBefore, today));
  const lastDate = dates[dates.length - 1];
  const todayStr = localDateString(today);

  // Only completed program/lifting sessions count as trained days on the Workout week strip.
  // Health Connect steps and non-program activities never appear here as completed workouts.
  const completed = input.workouts.filter((w) => w.completed);
  const trained = new Set(
    completed.map((w) => localDateString(new Date(getWorkoutCompletedAt(w))))
  );

  const planned = new Set<string>();
  const plannedSessions = new Map<string, WorkoutSession>();
  // Do legs first (H1-19): after a workout done first, the plan's next workout follows, then plan order without it.
  const firstNumber = getProgramWorkoutNumber(input.nextSession);
  const doneFirst =
    input.plan && firstNumber !== undefined && input.planNextWorkoutNumber !== undefined && firstNumber !== input.planNextWorkoutNumber
      ? firstNumber
      : undefined;
  const following = (s: WorkoutSession): WorkoutSession => {
    if (doneFirst !== undefined && s === input.nextSession) return generatePlanWorkout(input.plan as TrainingPlan, input.planNextWorkoutNumber as number);
    let next = getFollowingSession(s, input.programType, input.exerciseCatalog, input.plan);
    if (doneFirst !== undefined && getProgramWorkoutNumber(next) === doneFirst) next = getFollowingSession(next, input.programType, input.exerciseCatalog, input.plan);
    return next;
  };
  const trainingDays = input.trainingDays ?? [];
  const isTrainingDay = (date: string) => isTrainingDate(date, trainingDays, input.weekDayChanges);
  // Today's session pushed onto a later day (a logged rest day) starts there.
  const pushedTo =
    input.nextSession.date > todayStr && input.nextSession.date <= lastDate && !input.nextSession.completed ? input.nextSession.date : undefined;

  // Every rest day other than today (H1-19): the rest day's two lines for that date. Days ahead count the workouts
  // planned before them as done at the usual training hour, so recovery reflects the week as planned.
  const withRestLines = (days: StripDay[]): StripDay[] => {
    const simulated = [...completed];
    return days.map((day) => {
      const at = parseLocalDate(day.date);
      at.setHours(PROJECTED_TRAINING_HOUR, 0, 0, 0);
      const session = day.date > todayStr && day.status === 'planned' ? plannedSessions.get(day.date) : undefined;
      if (session) simulated.push(asCompleted(session, at.getTime(), simulated.length));
      if (day.status !== 'rest' || day.isToday) return day;
      return { ...day, restLines: restDayLines(simulated, input.exerciseCatalog, at.getTime(), undefined, day.date < todayStr) };
    });
  };

  if (trainingDays.length > 0) {
    const firstTrainedDay = [...trained].sort()[0];
    // Training days decide when: the queue goes onto them in order, from today (tomorrow once today is trained).
    // A training day that passed without a workout changes nothing: the same workout is simply next.
    const from = pushedTo ?? nextTrainingDateFrom(todayStr, trained.has(todayStr));
    let next = input.nextSession;
    for (const day of upcomingTrainingDates(trainingDays, from, daysAfter + 1, input.weekDayChanges)) {
      if (day > lastDate) break;
      planned.add(day);
      plannedSessions.set(day, next);
      next = following(next);
    }
    // Recovery checks each planned day against the workouts done and planned before it (at the usual hour).
    const clashes = new Map<string, RecoveryClash>();
    {
      const simulated = [...completed];
      for (const day of [...planned].sort()) {
        const session = plannedSessions.get(day) as WorkoutSession;
        const alternatives = [following(session), following(following(session))];
        const clash = recoveryClashOn({ session, date: day, before: simulated, exerciseCatalog: input.exerciseCatalog, plan: input.plan, alternatives });
        if (clash) clashes.set(day, clash);
        const at = parseLocalDate(day);
        at.setHours(PROJECTED_TRAINING_HOUR, 0, 0, 0);
        simulated.push(asCompleted(session, Math.max(at.getTime(), now), simulated.length));
      }
    }
    return withRestLines(dates.map((date) => {
      const status: StripDayStatus = trained.has(date) ? 'trained' : planned.has(date) ? 'planned' : 'rest';
      const scheduled = status === 'planned' ? plannedSessions.get(date) : undefined;
      const onDay = isTrainingDay(date);
      return {
        date,
        label: WEEKDAY_LABELS[parseLocalDate(date).getDay()],
        isToday: date === todayStr,
        status,
        ...(onDay ? { isTrainingDay: true } : {}),
        // Only after the athlete started: days before their first workout weren't missed.
        ...(onDay && status === 'rest' && date < todayStr && firstTrainedDay !== undefined && date > firstTrainedDay ? { missed: true } : {}),
        ...(scheduled ? { plannedSession: toUpcomingPreview(scheduled, input.plan) } : {}),
        ...(status === 'planned' && clashes.has(date) ? { recoveryClash: clashes.get(date) } : {}),
      };
    }));
  }

  // "It varies": walk the queue forward, each session landing on the day its muscles are ready.
  const simulated = [...completed];
  let session = input.nextSession;
  // If today's session was deliberately pushed onto an upcoming day in this window (rest day), start projection there.
  let cursor = pushedTo ? Math.max(now, parseLocalDate(pushedTo).getTime()) : now;
  for (let i = 0; i < daysAfter + 2; i++) {
    const gate = evaluateSessionRecovery(session, simulated, input.exerciseCatalog, cursor);
    const readyAt = gate.isReady || gate.readyAt === null ? cursor : getTrainableReadyAt(gate.readyAt);
    const day = localDateString(new Date(readyAt));
    if (day > lastDate) break;
    planned.add(day);
    if (!plannedSessions.has(day)) {
      plannedSessions.set(day, session);
    }
    const trainAt = new Date(readyAt);
    if (trainAt.getHours() < PROJECTED_TRAINING_HOUR) trainAt.setHours(PROJECTED_TRAINING_HOUR, 0, 0, 0);
    simulated.push(asCompleted(session, trainAt.getTime(), i));
    session = following(session);
    cursor = trainAt.getTime() + 60 * 1000;
  }

  return withRestLines(dates.map((date) => {
    const status: StripDayStatus = trained.has(date)
      ? 'trained'
      : planned.has(date) && date >= todayStr
      ? 'planned'
      : 'rest';
    const scheduled = status === 'planned' ? plannedSessions.get(date) : undefined;
    return {
      date,
      label: WEEKDAY_LABELS[parseLocalDate(date).getDay()],
      isToday: date === todayStr,
      status,
      ...(scheduled ? { plannedSession: toUpcomingPreview(scheduled, input.plan) } : {}),
    };
  }));
}

export interface HabitAnchorStatus {
  hasAnchor: boolean;
  isPreferredDayToday: boolean;
  rolledOverFromMissedDay: boolean;
  headline?: string;
  detail?: string;
}

const TIME_LABELS: Record<NonNullable<HabitAnchor['preferredTime']>, string> = {
  morning: 'morning',
  midday: 'midday',
  evening: 'evening',
  flexible: 'any time',
};

/**
 * Evaluates an athlete's optional habit anchor (Kaushal & Rhodes, 2015) with non-punitive
 * asynchronous rollover (Lally et al., 2010: a single missed session does not break habit formation;
 * "never miss twice"). Never blocks training or penalizes streaks.
 */
export function evaluateHabitAnchor(
  anchor: HabitAnchor | undefined,
  workouts: WorkoutSession[],
  activeDates: string[] = [],
  now: number = Date.now()
): HabitAnchorStatus {
  const days = anchor?.preferredDays ?? [];
  const hasCue = Boolean(anchor?.cue?.trim());
  const hasTime = Boolean(anchor?.preferredTime && anchor.preferredTime !== 'flexible');
  if (days.length === 0 && !hasCue && !hasTime) {
    return { hasAnchor: false, isPreferredDayToday: false, rolledOverFromMissedDay: false };
  }

  const today = new Date(now);
  const todayStr = localDateString(today);
  const todayLabel = WEEKDAY_LABELS[today.getDay()] as WeekdayShort;
  const trainedSet = new Set<string>(activeDates);
  for (const w of workouts) {
    if (w.completed) trainedSet.add(workoutDay(w));
  }
  const trainedToday = trainedSet.has(todayStr);

  // Check if the most recent preferred day within the past 2 days was missed -> gentle "never miss twice" rollover.
  let missedRecentPreferredDay: WeekdayShort | null = null;
  if (!trainedToday && days.length > 0) {
    for (let offset = 1; offset <= 2; offset++) {
      const dStr = localDateOffset(-offset, today);
      const dLabel = WEEKDAY_LABELS[parseLocalDate(dStr).getDay()] as WeekdayShort;
      if (days.includes(dLabel)) {
        if (!trainedSet.has(dStr)) {
          missedRecentPreferredDay = dLabel;
        }
        break;
      }
    }
  }

  const isPreferredDayToday = days.includes(todayLabel);
  const cuePart = anchor?.cue?.trim();
  const timePart = hasTime && anchor?.preferredTime ? TIME_LABELS[anchor.preferredTime] : undefined;

  if (trainedToday) {
    return {
      hasAnchor: true,
      isPreferredDayToday,
      rolledOverFromMissedDay: false,
      headline: 'Habit cue hit today',
      detail: cuePart ? `Anchored to "${cuePart}".` : undefined,
    };
  }

  if (missedRecentPreferredDay) {
    return {
      hasAnchor: true,
      isPreferredDayToday,
      rolledOverFromMissedDay: true,
      headline: 'One missed day: never miss twice',
      detail: `Your ${WEEKDAY_NAMES[missedRecentPreferredDay]} workout moves to today${cuePart ? ` (your cue: ${cuePart})` : ''}. One missed day doesn't break the habit; two in a row is the one to avoid.`,
    };
  }

  if (isPreferredDayToday) {
    return {
      hasAnchor: true,
      isPreferredDayToday: true,
      rolledOverFromMissedDay: false,
      headline: timePart ? `Planned ${timePart} session` : 'Preferred training day',
      detail: cuePart ? `Cue: ${cuePart}` : `Scheduled for ${days.join(', ')}.`,
    };
  }

  return {
    hasAnchor: true,
    isPreferredDayToday: false,
    rolledOverFromMissedDay: false,
    headline: days.length > 0 ? `Preferred days: ${days.join(', ')}` : 'Habit anchor active',
    detail: cuePart ? `Cue: ${cuePart}` : timePart ? `Preferred window: ${timePart}` : undefined,
  };
}


/**
 * Will this plan week's workouts left fit the training days left (H1-19)? The week forecast with this week's
 * day changes applied: Program > This week and the Workout tab's non-training days read the same answer.
 */
export function forecastPlanWeek(input: {
  week: PlanWeekOverview;
  plan: TrainingPlan;
  profile: Pick<UserProfile, 'habitAnchor' | 'weekDayChanges'> & { programType?: UserProfile['programType'] };
  exerciseCatalog: ExerciseDefinition[];
  todayStr?: string;
  /** The workout loaded on the Workout tab (a workout chosen to do first goes first). */
  firstWorkoutNumber?: number;
}): PlanWeekForecast | undefined {
  const todayStr = input.todayStr ?? localDateString();
  const days = liftDaysOf(input.profile);
  const changes = weekChangesFor(input.profile.weekDayChanges, todayStr);
  const byId = new Map(input.exerciseCatalog.map((d) => [d.id, d]));
  return planWeekForecast({
    week: input.week,
    plan: input.plan,
    isMainLift: (id) => {
      const def = byId.get(id);
      return Boolean(def) && !getExerciseBiomechanicalMeta(def!).isIsolation;
    },
    preferredDays: trainingDaysThisWeek(days, changes),
    unavailableDays: changes?.removed,
    usualDays: days,
    firstWorkoutNumber: input.firstWorkoutNumber,
    today: parseLocalDate(todayStr),
  });
}
