/**
 * The athlete's goals, built only from their plan and logged data. Two kinds, measured the way
 * they are measured in practice:
 *
 * PROCESS goals are things the athlete does, and have no finish line.
 * - 4 workouts a week. Two loops: the small one is this week's sessions out of 4; the long one
 *   is how many weeks in a row the athlete has done it. Weeks are calendar weeks (Monday to Sunday),
 *   because that is what "4 times a week" means and how the habit research counts it (Kaushal &
 *   Rhodes, 2015: exercising at least 4 times a week for 6 weeks). A session is a day with a
 *   finished workout or a qualifying active day.
 *
 * OUTCOME goals are results.
 * - Each movement with a published strength standard has one: reach its next level (Kilgore /
 *   Poliquin, the levels on Progress → Strength standards). It is counted in reps, the way a lifter
 *   tracks it: the reps needed at the weight of their best set to reach that level (for chin-ups,
 *   reps at bodyweight), against the reps they did. Never a percentage. When that would take more
 *   than 20 reps the weight is the wrong one to chase reps on, so the goal is given as the estimated
 *   max to reach instead. These need a logged bodyweight (a level compares the lift with it).
 * - The goal the athlete chose (Build Muscle, Get Lean, Stay Lean). There is no single number for
 *   these, so the goal is judged on three signs, each from the best evidence logged:
 *     1. strength (repeated lifts stronger, or held when losing fat),
 *     2. bodyweight moving at the pace that suits the goal (needs a week of weigh-ins),
 *     3. size: fat-free mass from body-fat readings, else tape measurements (muscle sites and waist).
 *   The goal states how good its evidence is. Fat-free mass is the standard field measure of muscle
 *   gain; tape is next; weight plus strength alone is only an estimate and is labelled as one.
 *
 * The knowledge graph carries these as `goals`; the Progress page draws them and the finish screen
 * compares them before and after a workout.
 */
import { plural, sentenceCaseNamesInProse } from '../utils/typography';
import { ActivityLog, activeDayDates } from '../engine/activeDays';
import { bestSessionE1rmKg, calculateE1RM } from '../engine/e1rm';
import { calculateEmaSeries } from '../engine/ema';
import { PlanOverview, TrainingPlan, buildPlanOverview, buildPlanRoadmap, describePlanWeek, isActiveSlot, planMainLiftIds } from '../engine/muscleBuildingProgram';
import { STRENGTH_SHOWS_IN } from '../engine/periodization';
import { bodyweightOnDate, seedBodyweightKg } from '../engine/ema';
import { evaluateStrengthStandard, standardsAge } from '../engine/strengthStandards';
import { resolveActivePlan } from '../engine/trainingPlans';
import { stepsOnDate } from '../engine/wearableReadings';
import { BiometricLog, CustomGoal, ExerciseDefinition, ExerciseSession, ExperienceLevel, GoalPhase, StrengthPillar, UserProfile, WorkoutSession, WorkoutSet } from '../engine/types';
import { daysBetweenLocalDates, localDateString, parseLocalDate, DAY_MS, weekStart, workoutDay } from '../utils/date';
import { GOAL_AIM, GOAL_DISPLAY_NAME } from '../utils/goalNames';
import { WeightUnit, formatPreciseWeight, formatWeight, kgToUnit, round1 } from '../utils/units';
import { buildMovementStandards } from './movementStandards';
import { GOAL_RATE, weightPace } from './progressSeries';
import { WEIGHT_STEADY_KG } from './compositionOverview';
import { calculateBestPillarDetails, plannedWeeklyMuscleSets } from './storage';
import { SEED_EXERCISES } from './seedData';
import { strengthTrend } from './strengthTrend';
import { trainingDaysOf } from './sessionSchedule';
import { isLoggedWorkingSet as isDone, setWeightKg as weightOf } from '../engine/sets';

export type GoalKind = 'outcome' | 'process';

/** One calendar week of the weekly sessions goal. */
export interface GoalWeek {
  /** The Monday the week starts on (YYYY-MM-DD). */
  start: string;
  sessions: number;
  hit: boolean;
  /** The week that is still running. */
  current: boolean;
}

/** One calendar month of the weekly sessions goal. */
export interface GoalMonth {
  /** Calendar month key in YYYY-MM (local date). */
  month: string;
  sessions: number;
  target: number;
  hit: boolean;
  /** The month that is still running. */
  current: boolean;
}

/** Process: sessions a week. The inner ring is `thisWeek` of `perWeek`, then 4 weeks in the month, then 12 months in the year outside. */
export interface FrequencyMeasure {
  type: 'frequency';
  perWeek: number;
  thisWeek: number;
  /** Up to the last 12 weeks since the athlete's first session, oldest first, ending with this week. */
  weeks: GoalWeek[];
  /** Up to the last 12 calendar months since the athlete's first session, oldest first, ending with this month. */
  months: GoalMonth[];
  /** Weeks in a row at target, counting this week once it is reached. */
  streakWeeks: number;
  /** Every week at target since the athlete started. */
  weeksHit: number;
  /** Weeks with at least one session since the athlete started (weeks off don't count). */
  weeksTracked: number;
  /** Calendar months hitting `perWeek * 4` sessions since the athlete started. */
  monthsHit: number;
  /** Calendar months with at least one session since the athlete started. */
  monthsTracked: number;
}

/** Outcome: reps at a set weight to reach a strength level. */
export interface RepsMeasure {
  type: 'reps';
  currentReps: number;
  targetReps: number;
  /** The weight the reps are counted at; 0 means bodyweight only. */
  weightKg: number;
  atBodyweight: boolean;
  /** A bodyweight move done with extra weight (a weighted chin-up): the weight is added to bodyweight. */
  addedToBodyweight: boolean;
  /** The exercise the best set came from. */
  exerciseName: string;
  /** The level this reaches, e.g. "Intermediate II". */
  level: string;
  currentLevel: string;
  e1rmKg: number;
  targetE1rmKg: number;
}

/** Outcome: an estimated max to reach, when reps at the current weight aren't a sensible target. */
export interface LoadMeasure {
  type: 'load';
  exerciseName: string;
  level: string;
  currentLevel: string;
  e1rmKg: number;
  targetE1rmKg: number;
}

export type BodyEvidence = 'tape' | 'weight-and-strength' | 'strength-only' | 'none';

export interface BodySign {
  id: 'strength' | 'weight' | 'size';
  label: string;
  /** null = not measured yet. */
  met: boolean | null;
  detail: string;
  /** The sign in a few words, for a one-line row ("11 of 24 lifts up", "+0.5 kg a week, on pace"). */
  short: string;
  /** What the sign shows now, as a plain sentence without the full stop (set once it is measured). */
  statement?: string;
}

/**
 * Secondary consumer BIA fat-free mass overlay (Siedler et al., 2023):
 * consumer foot-to-foot scales have ±3.4–5.2% BF (±2.0–4.9 kg) individual 95% LoA,
 * so BIA FFM is never used as a Tier-1 goal gate and is shown only as a secondary
 * 12+ week directional overlay with an explicit uncertainty band and fasted morning prompt.
 */
export interface BiaDirectionalOverlay {
  spanDays: number;
  isDirectionalReady: boolean;
  fatFreeMassChangeKg?: number;
  fatMassChangeKg?: number;
  uncertaintyBandKg: number;
  summary: string;
  fastedWeighInPrompt: string;
}

/** Outcome: the chosen goal, judged on three Tier-1 signs (anchor-lift E1RM, 7-day EMA bodyweight, optional waist/tape). */
export interface BodyMeasure {
  type: 'body';
  phase: GoalPhase;
  signs: BodySign[];
  signsMet: number;
  signsMeasured: number;
  evidence: BodyEvidence;
  /** How far the evidence can be trusted, in plain words. */
  evidenceLabel: string;
  /** What to log to judge the goal better; empty when the best evidence is already in. */
  nextStep: string;
  /** Change in fat-free mass over logged BIA readings when 12+ weeks span (secondary overlay only). */
  fatFreeMassChangeKg?: number;
  /** Secondary 12+ week consumer BIA directional overlay with explicit uncertainty band. */
  biaOverlay?: BiaDirectionalOverlay;
  /** What is realistic for the goal over the plan, as one short sentence in kg (GoalExpectationProfile.short). */
  expectation: string;
}

/** Outcome: a target the athlete set themselves (on one exercise or daily steps). */
export interface TargetMeasure {
  type: 'target';
  metric: 'weight' | 'reps' | 'steps';
  exerciseId: string;
  exerciseName: string;
  /** Heaviest logged set in kg (weight), most reps in one set (reps), or today's steps (steps); 0 before logged. */
  best: number;
  target: number;
  /** When the best/reading was logged (YYYY-MM-DD). */
  bestOn?: string;
  createdOn: string;
}

export type GoalMeasure = FrequencyMeasure | RepsMeasure | LoadMeasure | BodyMeasure | TargetMeasure;

export interface AthleteGoal {
  /** Stable across sessions: 'process-sessions-per-week', 'strength-<movement>', 'chosen-goal' or 'custom-<id>'. */
  id: string;
  kind: GoalKind;
  /** e.g. "4 workouts a week", "Bench press: Intermediate II", "Build Muscle". */
  title: string;
  /** Where it stands, in words (weights in kg; screens format their own). */
  detail: string;
  /** How it is measured, in one or two plain sentences. */
  method: string;
  measure: GoalMeasure;
  /** The count the goal is tracked by, and its target (reps, sessions, signs, steps, or kg for a load goal). */
  current: number;
  target: number;
  unit: 'sessions' | 'reps' | 'kg' | 'signs' | 'steps';
  /** 0–100, only for drawing; never shown as a figure for outcome goals. */
  progressPct: number;
  achieved: boolean;
  /** Strength goals: the movement and how many sub-levels up the standard the athlete is now. */
  pillar?: StrengthPillar;
  levelStep?: number;
  /** The athlete chose this strength level to lead the Progress page. */
  featured?: boolean;
  /** True when the goal is as the plan sets it; false when the athlete changed it. */
  fromPlan: boolean;
}

export interface AthleteGoalsInput {
  profile: UserProfile;
  workouts: WorkoutSession[];
  activities?: ActivityLog[];
  biometrics: BiometricLog[];
  /** 7-day average bodyweight. Only used when the athlete has logged a weigh-in. */
  bodyweightKg?: number;
  now?: number;
  /** What is realistic for the goal, as the knowledge graph carries it (built here when absent). */
  expectation?: GoalExpectationProfile;
}

export const WEEKLY_GOAL_ID = 'process-sessions-per-week';
/** Sessions a week the athlete may aim for. */
export const MIN_SESSIONS_PER_WEEK = 2;
export const MAX_SESSIONS_PER_WEEK = 7;

/**
 * The sessions a week the goal counts against: the athlete's training days when set (H1-19: their number is
 * the goal, so it is never kept in two places), else their own figure, else the plan's.
 */
export function sessionsPerWeekTarget(profile: UserProfile): { perWeek: number; planPerWeek: number; fromPlan: boolean } {
  const planPerWeek = resolveActivePlan(profile).workoutsPerWeek;
  const days = trainingDaysOf(profile.habitAnchor).length;
  if (days >= MIN_SESSIONS_PER_WEEK) return { perWeek: days, planPerWeek, fromPlan: days === planPerWeek };
  const own = profile.goalSettings?.sessionsPerWeek;
  const valid = typeof own === 'number' && Number.isInteger(own) && own >= MIN_SESSIONS_PER_WEEK && own <= MAX_SESSIONS_PER_WEEK;
  return { perWeek: valid ? own : planPerWeek, planPerWeek, fromPlan: !valid || own === planPerWeek };
}
export const CHOSEN_GOAL_ID = 'chosen-goal';
/** Above this many reps, a rep target at that weight says little about strength. */
export const MAX_REP_TARGET = 20;
const WEEKS_SHOWN = 12;
const MONTHS_SHOWN = 12;

const clampPct = (n: number) => Math.round(Math.max(0, Math.min(100, n)));
/**
 * How many of the lifts done twice or more moved the goal's way, as a sentence without the full stop:
 * "All 5 lifts you have repeated are stronger…", "Only 9 of the 21…", "None of the 4…".
 */
function repeatedLiftsStatement(n: number, of: number, enough: boolean, what: 'stronger' | 'held'): string {
  const verb = (plural: boolean) =>
    what === 'stronger'
      ? `${plural ? 'are' : 'is'} stronger than when you first logged ${of === 1 ? 'it' : 'them'}`
      : `${plural ? 'are' : 'is'} the same or stronger than when you first logged ${of === 1 ? 'it' : 'them'}`;
  const not = what === 'stronger' ? `is not stronger yet than when you first logged it` : 'has slipped';
  if (of === 1) return `The one lift you have repeated ${n === 1 ? verb(false) : not}`;
  if (n === 0) return `None of the ${of} lifts you have repeated ${verb(true)} yet`;
  if (n === of) return `All ${of} lifts you have repeated ${verb(true)}`;
  return `${enough ? '' : 'Only '}${n} of the ${of} lifts you have repeated ${verb(n !== 1)}`;
}

/** The weight reps are counted at, in words: "at bodyweight", "with 15 kg added", "at 80 kg". */
export function repsAt(m: Pick<RepsMeasure, 'atBodyweight' | 'addedToBodyweight' | 'weightKg'>, formatWeight: (kg: number) => string): string {
  return m.atBodyweight ? 'at bodyweight' : m.addedToBodyweight ? `with ${formatWeight(m.weightKg)} added` : `at ${formatWeight(m.weightKg)}`;
}


// ---------------------------------------------------------------------------------------------
// Process: train N times a week
// ---------------------------------------------------------------------------------------------

/**
 * Pro-rates a weekly session target to the exact number of calendar days in a given month
 * (28/29/30/31 days) instead of assuming every month is exactly 4 weeks (4 × perWeek).
 * Example at 4 sessions/week: Feb (28d) = 16, Apr (30d) = 17, May (31d) = 18.
 */
export function proRatedMonthlyTarget(year: number, month1Based: number, perWeek: number): number {
  const daysInMonth = new Date(year, month1Based, 0).getDate();
  return Math.max(perWeek, Math.round((daysInMonth / 7) * perWeek));
}

function sessionsPerWeekGoal(input: AthleteGoalsInput): AthleteGoal {
  const { perWeek, planPerWeek, fromPlan } = sessionsPerWeekTarget(input.profile);
  const today = localDateString(new Date(input.now ?? Date.now()));
  const thisWeekStart = weekStart(today);
  // A session is a day trained: a finished workout, or an active day of 20+ minutes.
  const days = new Set<string>();
  for (const w of input.workouts) {
    if (w.completed) days.add(workoutDay(w));
  }
  for (const d of activeDayDates(input.activities ?? [])) days.add(d);
  const byWeek = new Map<string, number>();
  const byMonth = new Map<string, number>();
  for (const d of days) {
    if (d > today) continue;
    const start = weekStart(d);
    byWeek.set(start, (byWeek.get(start) ?? 0) + 1);
    const month = d.slice(0, 7);
    byMonth.set(month, (byMonth.get(month) ?? 0) + 1);
  }

  // Every week from the athlete's first session to now, so a week off shows as a week off.
  const firstWeek = [...byWeek.keys()].sort()[0] ?? thisWeekStart;
  const all: GoalWeek[] = [];
  for (let d = parseLocalDate(firstWeek); localDateString(d) <= thisWeekStart; d.setDate(d.getDate() + 7)) {
    const start = localDateString(d);
    const sessions = byWeek.get(start) ?? 0;
    all.push({ start, sessions, hit: sessions >= perWeek, current: start === thisWeekStart });
  }
  const thisMonth = today.slice(0, 7);
  const firstMonth = [...byMonth.keys()].sort()[0] ?? thisMonth;
  const allMonths: GoalMonth[] = [];
  const [startYear, startMonth] = firstMonth.split('-').map(Number);
  const [endYear, endMonth] = thisMonth.split('-').map(Number);
  for (let y = startYear, mo = startMonth; y < endYear || (y === endYear && mo <= endMonth); ) {
    const month = `${y}-${String(mo).padStart(2, '0')}`;
    const sessions = byMonth.get(month) ?? 0;
    const monthTarget = proRatedMonthlyTarget(y, mo, perWeek);
    allMonths.push({ month, sessions, target: monthTarget, hit: sessions >= monthTarget, current: month === thisMonth });
    mo += 1;
    if (mo > 12) {
      mo = 1;
      y += 1;
    }
  }
  const currentMonthTarget = proRatedMonthlyTarget(endYear, endMonth, perWeek);
  const thisWeek = all[all.length - 1].sessions;
  // The run of weeks at target. This week joins it once reached; until then it neither adds nor breaks it.
  let streakWeeks = 0;
  for (let i = all.length - 1; i >= 0; i--) {
    if (all[i].current && !all[i].hit) continue;
    if (!all[i].hit) break;
    streakWeeks += 1;
  }
  const weeksHit = all.filter((w) => w.hit).length;
  const monthsHit = allMonths.filter((m) => m.hit).length;
  const measure: FrequencyMeasure = {
    type: 'frequency',
    perWeek,
    thisWeek,
    weeks: all.slice(-WEEKS_SHOWN),
    months: allMonths.slice(-MONTHS_SHOWN),
    streakWeeks,
    weeksHit,
    weeksTracked: all.filter((w) => w.sessions > 0).length,
    monthsHit,
    monthsTracked: allMonths.filter((m) => m.sessions > 0).length,
  };
  return {
    id: WEEKLY_GOAL_ID,
    kind: 'process',
    title: `${perWeek} workouts a week`,
    detail: `${thisWeek} of ${perWeek} sessions this week${streakWeeks > 0 ? `, ${plural(streakWeeks, 'week')} in a row at ${perWeek}` : ''}`,
    method: `A session is a day with a finished workout or an active day of 20 minutes or more. Weeks run Monday to Sunday; monthly targets pro-rate to each month's days (${currentMonthTarget} sessions this month at ${perWeek}/week). ${fromPlan ? `${perWeek} a week is what your program is built on.` : `You set ${perWeek} a week; your program is built on ${planPerWeek}.`}`,
    measure,
    current: thisWeek,
    target: perWeek,
    unit: 'sessions',
    progressPct: clampPct((thisWeek / perWeek) * 100),
    achieved: thisWeek >= perWeek,
    fromPlan,
  };
}

// ---------------------------------------------------------------------------------------------
// Outcome: the next strength level on each standard movement
// ---------------------------------------------------------------------------------------------

interface BestSet {
  exercise: ExerciseSession;
  set: WorkoutSet;
  e1rmKg: number;
}

/** The set behind a movement's best estimated max (the same sets and formula as the strength levels). */
function bestSetFor(workouts: WorkoutSession[], exerciseId: string | undefined, bodyweightKg: number, biometrics?: BiometricLog[]): BestSet | null {
  if (!exerciseId) return null;
  const bwOn = bodyweightOnDate(biometrics, bodyweightKg);
  let best: BestSet | null = null;
  for (const w of workouts) {
    if (!w.completed) continue;
    const sessionBw = bwOn(w.date);
    for (const ex of w.exercises) {
      if (ex.exerciseId !== exerciseId) continue;
      for (const s of ex.sets.filter(isDone)) {
        const e = calculateE1RM(weightOf(s), s.actualReps ?? 0, s.actualRir ?? s.targetRir ?? 2, ex.equipment, ex.isRdl, ex.isWeightedCalisthenic, sessionBw, ex.exerciseId, ex.pillar);
        if (!best || e > best.e1rmKg) best = { exercise: ex, set: s, e1rmKg: e };
      }
    }
  }
  return best;
}

/** The fewest reps at the best set's weight (same reps in reserve) whose estimated max reaches the target. */
function repsToReach(best: BestSet, targetE1rmKg: number, bodyweightKg: number): number | null {
  const { exercise: ex, set } = best;
  for (let r = set.actualReps ?? 0; r <= MAX_REP_TARGET; r++) {
    const e = calculateE1RM(weightOf(set), r, set.actualRir ?? set.targetRir ?? 2, ex.equipment, ex.isRdl, ex.isWeightedCalisthenic, bodyweightKg, ex.exerciseId, ex.pillar);
    if (e >= targetE1rmKg) return r;
  }
  return null;
}

function strengthLevelGoals(input: AthleteGoalsInput): AthleteGoal[] {
  const hasWeighIn = input.biometrics.some((b) => (b.bodyweightKg || 0) > 0);
  const bodyweightKg = input.bodyweightKg ?? 0;
  if (!hasWeighIn || bodyweightKg <= 0) return [];
  const age = standardsAge(input.profile);
  const unit = input.profile.weightUnit || 'kg';
  const fmtLoad = (kg: number) => (unit === 'lb' ? formatWeight(kg, 'lb') : `${round1(kg)} kg`);
  const bwOn = bodyweightOnDate(input.biometrics, bodyweightKg);
  const report = buildMovementStandards({ workouts: input.workouts, biometrics: input.biometrics, bodyweightKg, gender: input.profile.gender, age });
  const bests = calculateBestPillarDetails(input.workouts, bodyweightKg, { bodyweightOnDate: bwOn });
  const goals: AthleteGoal[] = [];
  for (const level of report.levels) {
    if (!level.logged || level.source === 'none' || !level.next || level.step === undefined) continue;
    const standard = evaluateStrengthStandard(level.pillar, level.e1rmKg, bodyweightKg, input.profile.gender, age);
    const targetE1rmKg = round1(standard.targetRatio * bodyweightKg);
    if (!(targetE1rmKg > 0)) continue;
    const currentLevel = `${level.tier} ${level.subDivision}`;
    const best = bestSetFor(input.workouts, bests[level.pillar]?.exerciseId, bodyweightKg, input.biometrics);
    const targetReps = best ? repsToReach(best, targetE1rmKg, bodyweightKg) : null;
    const exerciseName = best?.exercise.name ?? level.bestFrom ?? level.name;
    const base = {
      id: `strength-${level.pillar}`,
      kind: 'outcome' as const,
      title: `${level.name}: ${level.next}`,
      achieved: false,
      fromPlan: true,
      pillar: level.pillar,
      levelStep: level.step,
      progressPct: clampPct(level.progress ?? 0),
    };
    const currentReps = best?.set.actualReps ?? 0;
    if (best && targetReps !== null && targetReps > currentReps) {
      const weightKg = weightOf(best.set);
      const atBodyweight = weightKg <= 0;
      const addedToBodyweight = !atBodyweight && (best.exercise.isWeightedCalisthenic === true || best.exercise.equipment === 'bodyweight' || best.exercise.equipment === 'weighted_bodyweight');
      const at = repsAt({ atBodyweight, addedToBodyweight, weightKg }, fmtLoad);
      goals.push({
        ...base,
        detail: `${currentReps} of ${targetReps} reps ${at} on ${exerciseName}`,
        method: `Counted in reps at the weight of your best set${atBodyweight ? ' (bodyweight)' : ''}: ${targetReps} reps ${at} gives the estimated max that ${level.next} needs at your bodyweight.`,
        measure: { type: 'reps', currentReps, targetReps, weightKg, atBodyweight, addedToBodyweight, exerciseName, level: level.next, currentLevel, e1rmKg: round1(level.e1rmKg), targetE1rmKg },
        current: currentReps,
        target: targetReps,
        unit: 'reps',
        // Reps done toward the reps needed, for the ring's arc.
        progressPct: clampPct((currentReps / targetReps) * 100),
      });
    } else {
      goals.push({
        ...base,
        detail: unit === 'lb' ? `${fmtLoad(level.e1rmKg)} of ${fmtLoad(targetE1rmKg)} estimated max on ${exerciseName}` : `${round1(level.e1rmKg)} of ${targetE1rmKg} kg estimated max on ${exerciseName}`,
        method: `${level.next} needs an estimated max of ${fmtLoad(targetE1rmKg)} at your bodyweight. That is more than ${MAX_REP_TARGET} reps away at the weight of your best set, so it is tracked by the estimated max.`,
        measure: { type: 'load', exerciseName, level: level.next, currentLevel, e1rmKg: round1(level.e1rmKg), targetE1rmKg },
        current: round1(level.e1rmKg),
        target: targetE1rmKg,
        unit: 'kg',
      });
    }
  }
  return goals;
}

// ---------------------------------------------------------------------------------------------
// Outcome: the chosen goal (Build Muscle, Get Lean, Stay Lean)
// ---------------------------------------------------------------------------------------------

/** A tape reading must be this far from the first one before a change in it means anything. */
const MIN_BODY_SPAN_DAYS = 14;
/** Consumer BIA FFM needs at least 12 weeks before reading as a secondary directional overlay (Siedler et al., 2023). */
export const MIN_BIA_OVERLAY_DAYS = 84;
/** Tape readings closer than this are within measuring error. */
const TAPE_NOISE_CM = 0.5;
/** Morning weigh-in guidance for smart scales (water shifts move their readings). */
export const FASTED_BIA_WEIGH_IN_PROMPT =
  'Weigh in first thing in the morning, after the bathroom and before eating, so water shifts move the reading less.';

type TapeSite = 'bicepRightCm' | 'bicepLeftCm' | 'chestCm' | 'thighRightCm' | 'thighLeftCm' | 'waistCm';

function firstAndLast<T extends { date: string }>(rows: T[], minSpanDays: number = MIN_BODY_SPAN_DAYS): [T, T] | null {
  if (rows.length < 2) return null;
  const sorted = [...rows].sort((a, b) => a.date.localeCompare(b.date));
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  return parseLocalDate(last.date).getTime() - parseLocalDate(first.date).getTime() >= minSpanDays * DAY_MS ? [first, last] : null;
}

function fatFreeMassOf(b: BiometricLog): number {
  if ((b.fatFreeMassKg ?? 0) > 0) return b.fatFreeMassKg as number;
  return (b.bodyFatPct ?? 0) > 0 && b.bodyweightKg > 0 ? b.bodyweightKg * (1 - (b.bodyFatPct as number) / 100) : 0;
}

/**
 * Individual 95% longitudinal uncertainty band for consumer BIA FFM (~3.4–5.2% BF per Siedler et al., 2023,
 * translating to roughly ±2.0 to ±4.9 kg for 60–95 kg lifters).
 */
export function consumerBiaUncertaintyKg(bodyweightKg: number): number {
  const bw = seedBodyweightKg(bodyweightKg);
  return round1(Math.max(2.0, Math.min(4.9, bw * 0.043)));
}

function buildBiaDirectionalOverlay(
  biometrics: BiometricLog[],
  fallbackBwKg: number,
  fmt: (kg: number) => string
): BiaDirectionalOverlay | undefined {
  const rows = biometrics
    .filter((b) => fatFreeMassOf(b) > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
  if (rows.length === 0) return undefined;
  const first = rows[0];
  const last = rows[rows.length - 1];
  const spanDays = Math.max(
    0,
    Math.round((parseLocalDate(last.date).getTime() - parseLocalDate(first.date).getTime()) / DAY_MS)
  );
  const uncertaintyBandKg = consumerBiaUncertaintyKg(last.bodyweightKg || fallbackBwKg);
  const isDirectionalReady = rows.length >= 2 && spanDays >= MIN_BIA_OVERLAY_DAYS;
  const signed = (n: number) => (n > 0 ? `up ${fmt(n)}` : n < 0 ? `down ${fmt(-n)}` : 'unchanged');
  const fatFreeMassChangeKg =
    rows.length >= 2 ? round1(fatFreeMassOf(last) - fatFreeMassOf(first)) : undefined;
  const fatMassChangeKg =
    rows.length >= 2 && last.bodyweightKg > 0 && first.bodyweightKg > 0
      ? round1(last.bodyweightKg - fatFreeMassOf(last) - (first.bodyweightKg - fatFreeMassOf(first)))
      : undefined;

  const summary = isDirectionalReady && fatFreeMassChangeKg !== undefined
    ? `Over ${Math.round(spanDays / 7)} weeks your scale shows lean mass ${signed(fatFreeMassChangeKg)}. Smart scales can be off by about ${fmt(uncertaintyBandKg)} either way, so read it next to your weight, lifts and waist.`
    : `Smart scales can be off by about ${fmt(uncertaintyBandKg)} on lean mass, so the trend means little until you have 12 weeks of morning weigh-ins (${spanDays} of ${MIN_BIA_OVERLAY_DAYS} days so far).`;

  return {
    spanDays,
    isDirectionalReady,
    fatFreeMassChangeKg,
    fatMassChangeKg,
    uncertaintyBandKg,
    summary,
    fastedWeighInPrompt: FASTED_BIA_WEIGH_IN_PROMPT,
  };
}

/** Change in the first of these tape sites with two readings two weeks or more apart. */
function tapeChange(biometrics: BiometricLog[], sites: TapeSite[]): number | null {
  for (const site of sites) {
    const pair = firstAndLast(biometrics.filter((b) => (b[site] ?? 0) > 0));
    if (pair) return round1((pair[1][site] as number) - (pair[0][site] as number));
  }
  return null;
}

function chosenGoal(input: AthleteGoalsInput): AthleteGoal {
  const phase: GoalPhase = input.profile.goalPhase || 'Lean Bulk';
  const building = phase === 'Lean Bulk';
  const losing = phase === 'Cut / Recomp';
  const hasWeighIn = input.biometrics.some((b) => (b.bodyweightKg || 0) > 0);
  const fmtKg = (kg: number) => formatWeight(kg, input.profile.weightUnit || 'kg');
  const trend = strengthTrend(input.workouts, hasWeighIn && input.bodyweightKg ? input.bodyweightKg : 0, input.biometrics);

  // 1. Strength.
  const strongEnough = building ? trend.improved * 2 >= trend.repeated : trend.heldOrImproved * 5 >= trend.repeated * 4;
  const strength: BodySign = {
    id: 'strength',
    label: building ? 'Lifts getting stronger' : 'Lifts the same or stronger',
    met: trend.repeated > 0 ? strongEnough : null,
    detail:
      trend.repeated === 0
        ? 'Repeat a lift to start measuring this.'
        : building
        ? `${trend.improved} of ${plural(trend.repeated, 'repeated lift')} stronger than when first logged (at least half is the sign).`
        : `${trend.heldOrImproved} of ${plural(trend.repeated, 'repeated lift')} the same or stronger than when first logged (at least 4 in 5 is the sign).`,
    short:
      trend.repeated === 0
        ? 'Repeat a lift to start'
        : building
        ? `${trend.improved} of ${trend.repeated} lifts up`
        : `${trend.heldOrImproved} of ${trend.repeated} lifts same or up`,
    // Counted over every lift done twice or more (not only the main lifts on the Strength card), so it says so.
    ...(trend.repeated > 0
      ? {
          statement: building
            ? repeatedLiftsStatement(trend.improved, trend.repeated, strongEnough, 'stronger')
            : repeatedLiftsStatement(trend.heldOrImproved, trend.repeated, strongEnough, 'held'),
        }
      : {}),
  };

  // 2. Bodyweight at the pace that suits the goal.
  const pace = weightPace(input.biometrics, phase);
  const weight: BodySign = {
    id: 'weight',
    label: building ? 'Weight rising at a steady pace' : losing ? 'Weight falling at a steady pace' : 'Weight staying the same',
    met: pace ? pace.pace === 'on' : null,
    detail: !pace
      ? hasWeighIn
        ? 'Needs a week of weigh-ins.'
        : 'Log your weight to measure this.'
      : `7-day average ${pace.direction === 'steady' ? 'steady' : `${pace.perWeekKg > 0 ? 'up' : 'down'} ${formatPreciseWeight(Math.abs(round1(pace.perWeekKg)), input.profile.weightUnit || 'kg')} a week`}: ${
          pace.pace === 'on' ? 'on pace for' : pace.wrongWay ? 'the wrong way for' : pace.pace === 'faster' ? 'faster than suits' : 'slower than suits'
        } ${pace.goalLabel}.`,
    short: !pace
      ? hasWeighIn
        ? 'Needs a week of weigh-ins'
        : 'Not logged yet'
      : `${pace.direction === 'steady' ? 'Steady' : `${pace.perWeekKg > 0 ? '+' : '−'}${formatPreciseWeight(Math.abs(pace.perWeekKg), input.profile.weightUnit || 'kg')} a week`}, ${
          pace.pace === 'on' ? 'on pace' : pace.wrongWay ? 'the wrong way' : pace.pace === 'faster' ? 'faster than ideal' : 'slower than ideal'
        }`,
    ...(pace
      ? {
          statement: `Your weight is ${
            pace.direction === 'steady'
              ? `staying the same, ${pace.pace === 'on' ? 'which suits' : 'slower than suits'}`
              : `${pace.direction === 'gaining' ? 'rising' : 'falling'} ${pace.pace === 'on' ? 'at the pace that suits' : pace.wrongWay ? 'the wrong way for' : pace.pace === 'faster' ? 'faster than suits' : 'slower than suits'}`
          } ${GOAL_AIM[phase]}`,
        }
      : {}),
  };

  // 3. Tier-1 Size sign: optional waist circumference (and muscle tape sites when logged).
  // Consumer BIA fat-free mass is retired from Tier-1 goal gating (Siedler et al., 2023) and
  // demoted to a secondary 12+ week directional overlay with an explicit uncertainty band.
  const biaOverlay = buildBiaDirectionalOverlay(input.biometrics, seedBodyweightKg(input.bodyweightKg), fmtKg);
  const muscleTape = tapeChange(input.biometrics, ['bicepRightCm', 'bicepLeftCm', 'chestCm', 'thighRightCm', 'thighLeftCm']);
  const waist = tapeChange(input.biometrics, ['waistCm']);
  let size: BodySign;
  let evidence: BodyEvidence;
  if (muscleTape !== null || waist !== null) {
    evidence = 'tape';
    const cm = (n: number) => `${n > 0 ? '+' : ''}${n} cm`;
    const parts = [muscleTape !== null ? `arm, chest or thigh ${cm(muscleTape)}` : '', waist !== null ? `waist ${cm(waist)}` : ''].filter(Boolean).join(', ');
    const met = building
      ? muscleTape !== null
        ? muscleTape >= TAPE_NOISE_CM && (waist === null || waist <= muscleTape)
        : waist !== null
        ? waist <= TAPE_NOISE_CM * 2
        : null
      : waist !== null
      ? losing
        ? waist <= -TAPE_NOISE_CM
        : waist <= TAPE_NOISE_CM
      : null;
    size = {
      id: 'size',
      label: building
        ? muscleTape !== null
          ? 'Muscle sites up, waist steady'
          : 'Waist staying controlled'
        : losing
        ? 'Waist down'
        : 'Waist steady',
      met,
      detail: `By tape since your first reading: ${parts}.`,
      short: `${parts.charAt(0).toUpperCase()}${parts.slice(1)}`,
      ...(met !== null
        ? {
            statement: building
              ? muscleTape !== null
                ? met
                  ? 'Your arm, chest or thigh measurements are up with a steady waist'
                  : 'Your tape measurements do not show muscle gained yet'
                : met
                ? 'Your waist is staying controlled'
                : 'Your waist is growing'
              : losing
              ? met
                ? 'Your waist is coming down'
                : 'Your waist is not coming down yet'
              : met
              ? 'Your waist is staying the same'
              : 'Your waist is growing',
          }
        : {}),
    };
  } else {
    evidence = 'none';
    size = {
      id: 'size',
      label: building ? 'Waist & muscle tape (optional)' : 'Waist circumference (optional)',
      met: null,
      detail: building
        ? 'Optional: tape your waist (and arm, chest or thigh) every couple of weeks to check the gain is muscle.'
        : 'Optional: tape your waist every couple of weeks to check the loss is fat.',
      short: 'Not measured',
    };
  }
  // Without a measured tape sign, Tier-1 rests on 7-day EMA bodyweight + anchor-lift E1RM.
  if (size.met === null) evidence = pace ? 'weight-and-strength' : trend.repeated > 0 ? 'strength-only' : 'none';

  const signs = [strength, weight, size];
  const signsMeasured = signs.filter((s) => s.met !== null).length;
  const signsMet = signs.filter((s) => s.met === true).length;
  const evidenceLabel =
    evidence === 'tape'
      ? 'Based on your 7-day average weight, the estimated max of the lifts you repeat and tape measurements.'
      : evidence === 'weight-and-strength'
      ? 'Based on your 7-day average weight and the estimated max of the lifts you repeat.'
      : evidence === 'strength-only'
      ? 'Based on the estimated max of the lifts you repeat so far.'
      : 'Nothing to go on yet.';
  const nextStep =
    evidence === 'tape'
      ? ''
      : !pace
      ? hasWeighIn
        ? 'Keep weighing in each morning before eating; after a week you will see your weight trend.'
        : 'Weigh in each morning before eating; after a week you will see your weight trend.'
      : 'Add a waist measurement to track size too.';

  return {
    id: CHOSEN_GOAL_ID,
    kind: 'outcome',
    title: GOAL_DISPLAY_NAME[phase],
    detail: signsMeasured > 0 ? `${signsMet} of ${signsMeasured} measured signs are showing` : 'Nothing measured yet',
    method: `Progress uses your 7-day average weight, your main-lift estimated max over several weeks and, if you tape it, your waist. Smart-scale lean mass is too rough to count, so it only shows as a 12-week trend.`,
    measure: {
      type: 'body',
      phase,
      signs,
      signsMet,
      signsMeasured,
      evidence,
      evidenceLabel,
      nextStep,
      fatFreeMassChangeKg: biaOverlay?.isDirectionalReady ? biaOverlay.fatFreeMassChangeKg : undefined,
      biaOverlay,
      expectation: (input.expectation ?? buildGoalExpectationProfile(input)).short,
    },
    current: signsMet,
    target: signs.length,
    unit: 'signs',
    progressPct: clampPct((signsMet / signs.length) * 100),
    achieved: signsMeasured === signs.length && signsMet === signs.length,
    fromPlan: true,
  };
}

// ---------------------------------------------------------------------------------------------
// What is realistic for the goal, and whether the athlete is tracking on it
// ---------------------------------------------------------------------------------------------

/**
 * Weekly gain in a main lift's estimated max an athlete can expect, as % of it, by training age.
 * Treise estimate from the training literature (new lifters gain fastest); needs expert review.
 */
export const STRENGTH_GAIN_PCT_PER_WEEK: Record<ExperienceLevel, { min: number; max: number }> = {
  new: { min: 1, max: 2 },
  intermediate: { min: 0.5, max: 1 },
  experienced: { min: 0.2, max: 0.5 },
};
/** Centimetres off the waist for each kilogram lost (a rough field figure; needs expert review). */
export const WAIST_CM_PER_KG_LOST = { min: 0.5, max: 1 };
/** Share of the weight lost on a steady fat-loss pace that is fat, when lifting holds muscle. */
export const FAT_SHARE_OF_LOSS = { min: 0.75, max: 1 };
/** The most of a lean gain that is muscle; the rest is fat, water and glycogen. */
export const LEAN_GAIN_MUSCLE_SHARE_MAX = 0.5;
/** Weeks of logged training after which a lifter who called themselves new is treated as intermediate. */
export const NEW_LIFTER_WEEKS = 26;
/** The span expectations are given over when there is no plan to take it from. */
export const EXPECTATION_DEFAULT_WEEKS = 6;
/** Weeks into a plan before weight is judged against what was expected (water and food swamp less). */
export const EXPECTATION_MIN_WEEKS_IN = 2;
/** Lifts within this many percent of what is expected count as on track: one session's form moves more. */
export const STRENGTH_EXPECTATION_SLACK_PCT = 1;

type Range = { min: number; max: number };

export interface GoalExpectation {
  phase: GoalPhase;
  weeks: number;
  level: ExperienceLevel;
  /** Bodyweight change over the span, kg (signed). Needs a weigh-in. */
  weightKg?: Range;
  /** Waist change over the span, cm (signed); only when losing fat. */
  waistCm?: Range;
  /** Body-fat points over the span (signed); only when losing fat and a scale reading exists. */
  bodyFatPoints?: Range;
  /** Weekly bodyweight change, % (signed): the goal's pace. */
  weightPctPerWeek: Range;
  /** Change in the main lifts' estimated max over the span, %. */
  strengthPct: Range;
}

/**
 * The athlete's training age: what they told us, moved up from 'new' once their own logged (or
 * imported) history spans NEW_LIFTER_WEEKS, because an imported year of training isn't a beginner's.
 */
/** Training age from the earliest imported workout date: 3+ years is experienced, NEW_LIFTER_WEEKS or more is intermediate, else new. */
export function experienceFromHistory(dates: string[], now: number = Date.now()): ExperienceLevel {
  const first = dates.filter(Boolean).sort()[0];
  if (!first) return 'new';
  const days = daysBetweenLocalDates(first, localDateString(new Date(now)));
  if (days >= 3 * 365) return 'experienced';
  return days >= NEW_LIFTER_WEEKS * 7 ? 'intermediate' : 'new';
}

export function effectiveExperience(profile: UserProfile, workouts: WorkoutSession[], now: number = Date.now()): ExperienceLevel {
  const level = profile.experienceLevel ?? 'intermediate';
  if (level !== 'new') return level;
  const first = workouts.filter((w) => w.completed).map((w) => w.date).sort()[0];
  return first && daysBetweenLocalDates(first, localDateString(new Date(now))) >= NEW_LIFTER_WEEKS * 7 ? 'intermediate' : 'new';
}

/**
 * What is realistic for the chosen goal over `weeks` (the plan's own length, any length, or 6 off a
 * plan): bodyweight from the goal's weekly pace (GOAL_RATE), the waist and body fat that follow
 * from it when losing fat, and main-lift strength by training age (held, not gained, when losing).
 */
export function goalExpectations(input: {
  phase: GoalPhase;
  weeks: number;
  level: ExperienceLevel;
  bodyweightKg?: number;
  bodyFatPct?: number;
}): GoalExpectation {
  const { phase, level } = input;
  const weeks = Math.max(1, Math.round(input.weeks));
  const rate = GOAL_RATE[phase] ?? GOAL_RATE.Maingain;
  const bw = input.bodyweightKg && input.bodyweightKg > 0 ? input.bodyweightKg : undefined;
  const weightKg = bw ? { min: (rate.min / 100) * bw * weeks, max: (rate.max / 100) * bw * weeks } : undefined;
  const lift = STRENGTH_GAIN_PCT_PER_WEEK[level];
  const strengthPct = phase === 'Cut / Recomp' ? { min: 0, max: lift.min * weeks } : { min: lift.min * weeks, max: lift.max * weeks };
  const out: GoalExpectation = { phase, weeks, level, weightKg, weightPctPerWeek: { min: rate.min, max: rate.max }, strengthPct };
  if (phase === 'Cut / Recomp' && bw && weightKg) {
    const least = -weightKg.max;
    const most = -weightKg.min;
    out.waistCm = { min: -most * WAIST_CM_PER_KG_LOST.max, max: -least * WAIST_CM_PER_KG_LOST.min };
    const fatPct = input.bodyFatPct;
    if (fatPct && fatPct > 0) {
      const fat = (bw * fatPct) / 100;
      const pointsAfter = (lostKg: number, fatShare: number) => ((fat - lostKg * fatShare) / (bw - lostKg)) * 100 - fatPct;
      out.bodyFatPoints = { min: pointsAfter(most, FAT_SHARE_OF_LOSS.max), max: pointsAfter(least, FAT_SHARE_OF_LOSS.min) };
    }
  }
  return out;
}

/**
 * Change in the 7-day average weight since `startDate`: from the average on (or just before) that
 * day, else the first one within a week after, to the latest. Undefined without both ends.
 */
export function weightChangeSince(biometrics: BiometricLog[], startDate: string): number | undefined {
  const ema = calculateEmaSeries(biometrics);
  if (ema.length < 2) return undefined;
  const from = [...ema].reverse().find((p) => p.date <= startDate) ?? ema.find((p) => daysBetweenLocalDates(startDate, p.date) <= 7);
  const to = ema[ema.length - 1];
  if (!from || from === to) return undefined;
  return to.ema - from.ema;
}

const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;
const pctRange = (r: Range) => `${Math.round(r.min)}–${Math.round(r.max)}%`;
/** "1.2–2.4 kg", smaller figure first, in the athlete's unit. */
const kgRange = (r: Range, unit: WeightUnit) => {
  const [a, b] = [Math.abs(r.min), Math.abs(r.max)].sort((x, y) => x - y);
  return `${r1(kgToUnit(a, unit))}–${formatPreciseWeight(b, unit)}`;
};

/**
 * The expectation as one sentence: "Over 6 weeks, a realistic gain is 1.2–2.4 kg, …"; `short` for a
 * goal card ("Over 6 weeks, expect 1.2–2.4 kg total, with up to half from new muscle."), empty without a weigh-in.
 */
export function describeGoalExpectation(e: GoalExpectation, unit: WeightUnit, form: 'full' | 'short' = 'full'): string {
  const over = `Over ${plural(e.weeks, 'week')}`;
  if (form === 'short') {
    // Goal cards count in kg, never percentages, so the short form needs a weigh-in.
    if (!e.weightKg) return '';
    const head = `Realistic over ${plural(e.weeks, 'week')}`;
    // User's Body card copy (H1-19); "up to half" keeps the science (at most half of a gain is muscle).
    if (e.phase === 'Lean Bulk') return `${over}, expect ${kgRange(e.weightKg, unit)} total, with up to half from new muscle.`;
    if (e.phase === 'Cut / Recomp') return `Expect ${kgRange(e.weightKg, unit)} over ${plural(e.weeks, 'week')}.`;
    return `${head}: your weight within ${formatPreciseWeight(Math.abs(e.weightKg.max), unit)}.`;
  }

  const lifts = `your main lifts up about ${pctRange(e.strengthPct)}`;
  const pace = (r: Range) => {
    const [a, b] = [Math.abs(r.min), Math.abs(r.max)].sort((x, y) => x - y);
    return `${r2(a)}–${r2(b)}% of your bodyweight a week`;
  };
  if (e.phase === 'Lean Bulk') {
    const gain = e.weightKg ? kgRange(e.weightKg, unit) : pace(e.weightPctPerWeek);
    return `${over}, a realistic gain is ${gain}, at most half of it muscle, with ${lifts}.`;
  }
  if (e.phase === 'Cut / Recomp') {
    const loss = e.weightKg ? kgRange(e.weightKg, unit) : pace(e.weightPctPerWeek);
    const waist = e.waistCm ? ` and ${Math.round(Math.abs(e.waistCm.max))}–${Math.round(Math.abs(e.waistCm.min))} cm off your waist` : '';
    return `${over}, a realistic loss is ${loss}${waist}, with your lifts as strong as now.`;
  }
  const band = e.weightKg ? `within about ${formatPreciseWeight(Math.abs(e.weightKg.max), unit)}` : `within ${r2(e.weightPctPerWeek.max)}% of your bodyweight a week`;
  return `${over}, expect your weight to stay ${band}, with ${lifts}.`;
}

export type ExpectationState = 'ahead' | 'on' | 'behind' | 'wrong_way' | 'too_early';

export interface ExpectationCheck {
  id: 'weight' | 'strength';
  state: ExpectationState;
  /** Change so far: kg for weight, % for strength. */
  actual: number;
  /** The change expected by now, pro-rated from the span. */
  expected: Range;
  /** A clause, lower case, no full stop: "your weight is in line with what's realistic". Empty when too early to say. */
  clause: string;
}

/**
 * Is the athlete tracking on what was expected? The expected change is pro-rated to `weeksIn`;
 * weight gets the steady band either side for water and food; strength isn't judged behind before
 * the plan's heavier phase (`strengthJudgedFrom`), when fatigue is meant to hide it.
 */
export function checkGoalExpectation(
  e: GoalExpectation,
  progress: { weeksIn: number; weightChangeKg?: number; liftChangePct?: number; strengthJudgedFrom?: number },
  unit: WeightUnit
): ExpectationCheck[] {
  const out: ExpectationCheck[] = [];
  const share = Math.min(1, Math.max(0, progress.weeksIn / e.weeks));
  if (progress.weightChangeKg !== undefined && e.weightKg && progress.weeksIn >= EXPECTATION_MIN_WEEKS_IN) {
    const exp = { min: e.weightKg.min * share, max: e.weightKg.max * share };
    const a = progress.weightChangeKg;
    const lo = exp.min - WEIGHT_STEADY_KG;
    const hi = exp.max + WEIGHT_STEADY_KG;
    const shown = kgRange(exp, unit);
    let state: ExpectationState;
    let clause: string;
    if (a >= lo && a <= hi) {
      state = 'on';
      clause = "your weight is in line with what's realistic";
    } else if (e.phase === 'Maingain') {
      state = 'wrong_way';
      clause = `your weight is drifting ${a > 0 ? 'up' : 'down'}`;
    } else if (e.phase === 'Lean Bulk') {
      state = a > hi ? 'ahead' : a < -WEIGHT_STEADY_KG ? 'wrong_way' : 'behind';
      clause =
        state === 'ahead'
          ? 'your weight is rising faster than expected, so some of it is likely fat'
          : state === 'wrong_way'
          ? 'your weight is falling, the wrong way for building muscle'
          : `your weight is behind the ${shown} gain expected by now`;
    } else {
      state = a < lo ? 'ahead' : a > WEIGHT_STEADY_KG ? 'wrong_way' : 'behind';
      clause =
        state === 'ahead'
          ? 'your weight is falling faster than expected, which risks muscle'
          : state === 'wrong_way'
          ? 'your weight is rising, the wrong way for getting lean'
          : `your weight is behind the ${shown} loss expected by now`;
    }
    out.push({ id: 'weight', state, actual: a, expected: exp, clause });
  }
  if (progress.liftChangePct !== undefined && progress.weeksIn >= 1) {
    const exp = { min: e.strengthPct.min * share, max: e.strengthPct.max * share };
    const a = progress.liftChangePct;
    const early = progress.strengthJudgedFrom !== undefined && progress.weeksIn < progress.strengthJudgedFrom - 1;
    const slack = STRENGTH_EXPECTATION_SLACK_PCT;
    const state: ExpectationState = a > exp.max + slack ? 'ahead' : a >= exp.min - slack ? 'on' : early ? 'too_early' : 'behind';
    const clause =
      state === 'ahead'
        ? 'your lifts are ahead of what was expected'
        : state === 'on'
        ? e.phase === 'Cut / Recomp'
          ? 'your lifts are as strong as when you started, as they should be'
          : "your lifts are in line with what's realistic"
        : state === 'behind'
        ? e.phase === 'Cut / Recomp'
          ? 'your lifts are slipping, which a smaller deficit would ease'
          : `your lifts are behind the ${pctRange(exp)} expected by now`
        : '';
    out.push({ id: 'strength', state, actual: a, expected: exp, clause });
  }
  return out;
}

/** The checks as one sentence: "Your weight is in line with what's realistic and your lifts are ahead of what was expected." */
export function describeExpectationChecks(checks: ExpectationCheck[]): string {
  const said = checks.filter((c) => c.clause);
  if (!said.length) return '';
  if (said.length > 1 && said.every((c) => c.state === 'on')) return "Your weight and lifts are both in line with what's realistic.";
  const text = said.map((c) => c.clause).join(said.some((c) => c.clause.includes(',')) ? '; ' : ' and ');
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}

// ---------------------------------------------------------------------------------------------
// Outcome: targets the athlete set themselves
// ---------------------------------------------------------------------------------------------

export const CUSTOM_GOAL_PREFIX = 'custom-';
/**
 * An athlete has 3 to 5 goals. Three come with the plan and are always there: sessions a week, the
 * chosen goal, and one strength level. Up to two more are goals of their own.
 */
export const PLAN_GOAL_COUNT = 3;
export const MAX_GOALS = 5;
export const MAX_CUSTOM_GOALS = MAX_GOALS - PLAN_GOAL_COUNT;
/** Limits on a target, so a slip of the thumb can't set one that means nothing. */
export const MAX_CUSTOM_WEIGHT_KG = 500;
export const MAX_CUSTOM_REPS = 100;
export const MIN_CUSTOM_STEPS = 500;
export const MAX_CUSTOM_STEPS = 100000;
export const STEPS_GOAL_EXERCISE_ID = 'daily-steps';

export interface OwnGoalOption {
  exerciseId: string;
  label: string;
  metric: CustomGoal['metric'];
}

/** The lifts offered when setting a goal of one's own in onboarding, each counted the way it is trained. */
export const OWN_GOAL_LIFTS: { exerciseId: string; label: string; metric: CustomGoal['metric'] }[] = [
  { exerciseId: 'ex-chinup', label: 'Chin-ups', metric: 'reps' },
  { exerciseId: 'ex-pushup', label: 'Push-ups', metric: 'reps' },
  { exerciseId: 'ex-bench-press', label: 'Bench press', metric: 'weight' },
  { exerciseId: 'ex-barbell-squat', label: 'Squat', metric: 'weight' },
  { exerciseId: 'ex-deadlift', label: 'Deadlift', metric: 'weight' },
];

export const STEPS_GOAL_OPTION: OwnGoalOption = {
  exerciseId: STEPS_GOAL_EXERCISE_ID,
  label: 'Daily steps',
  metric: 'steps',
};

/** Every preset custom goal offered when adding a goal of one's own (lifts + daily steps). */
export const OWN_GOAL_OPTIONS: OwnGoalOption[] = [...OWN_GOAL_LIFTS, STEPS_GOAL_OPTION];

/** The everyday name for a goal ("Chin-ups", "Daily steps"), where the library's name is long. */
export function ownGoalName(exerciseId: string, libraryName: string): string {
  return OWN_GOAL_OPTIONS.find((l) => l.exerciseId === exerciseId)?.label ?? libraryName;
}

/** Steps recorded for `date` (defaults to today in local time). */
const CHINUP_IDS = new Set(['ex-chinup', 'ex-weighted-pullup', 'ex-hammer-chinup']);

/** A goal of the athlete's own, or null when the target isn't one that can be tracked. */
export function makeCustomGoal(exerciseId: string, exerciseName: string, metric: CustomGoal['metric'], target: number, createdOn: string): CustomGoal | null {
  const rounded = metric === 'weight' ? Math.round(target * 100) / 100 : Math.round(target);
  const goal: CustomGoal = { id: `${exerciseId}-${metric}`, exerciseId, exerciseName, metric, target: rounded, createdOn };
  return isValidCustomGoal(goal) ? goal : null;
}

/** The athlete's best on an exercise: heaviest logged set (kg) and most reps in one set, with dates. */
export function bestOnExercise(workouts: WorkoutSession[], exerciseId: string): { weightKg: number; weightOn?: string; reps: number; repsOn?: string } {
  const best: { weightKg: number; weightOn?: string; reps: number; repsOn?: string } = { weightKg: 0, reps: 0 };
  for (const w of workouts) {
    if (!w.completed) continue;
    const on = workoutDay(w);
    for (const ex of w.exercises) {
      if (ex.exerciseId !== exerciseId && !(exerciseId === 'ex-chinup' && CHINUP_IDS.has(ex.exerciseId))) continue;
      for (const st of ex.sets.filter(isDone)) {
        if (weightOf(st) > best.weightKg) {
          best.weightKg = weightOf(st);
          best.weightOn = on;
        }
        if ((st.actualReps ?? 0) > best.reps) {
          best.reps = st.actualReps ?? 0;
          best.repsOn = on;
        }
      }
    }
  }
  return best;
}

function isValidCustomGoal(g: CustomGoal | undefined): g is CustomGoal {
  if (!g || typeof g.id !== 'string' || typeof g.exerciseId !== 'string' || typeof g.exerciseName !== 'string') return false;
  if (!Number.isFinite(g.target)) return false;
  if (g.metric === 'steps') return g.target >= MIN_CUSTOM_STEPS && g.target <= MAX_CUSTOM_STEPS;
  return (g.metric === 'weight' || g.metric === 'reps') && g.target > 0 && g.target <= (g.metric === 'weight' ? MAX_CUSTOM_WEIGHT_KG : MAX_CUSTOM_REPS);
}

function customGoals(input: AthleteGoalsInput): AthleteGoal[] {
  const saved = input.profile.goalSettings?.customGoals;
  if (!Array.isArray(saved)) return [];
  const today = localDateString(new Date(input.now ?? Date.now()));
  const unit = input.profile.weightUnit || 'kg';
  const fmtLoad = (kg: number) => (unit === 'lb' ? formatWeight(kg, 'lb') : `${kg} kg`);
  return saved.filter(isValidCustomGoal).slice(0, MAX_CUSTOM_GOALS).map((g) => {
    if (g.metric === 'steps') {
      const current = stepsOnDate(input.biometrics, today);
      const targetFmt = g.target.toLocaleString('en-US');
      const currentFmt = current.toLocaleString('en-US');
      return {
        id: `${CUSTOM_GOAL_PREFIX}${g.id}`,
        kind: 'outcome' as const,
        title: g.exerciseName || 'Daily steps',
        detail: current > 0 ? `${currentFmt} of ${targetFmt} steps today` : `${targetFmt} steps a day; no steps logged today`,
        method: 'A goal you set. Counted by your steps today from Health Connect or your watch.',
        measure: { type: 'target' as const, metric: 'steps', exerciseId: g.exerciseId, exerciseName: g.exerciseName || 'Daily steps', best: current, target: g.target, bestOn: current > 0 ? today : undefined, createdOn: g.createdOn },
        current,
        target: g.target,
        unit: 'steps' as const,
        progressPct: clampPct((current / g.target) * 100),
        achieved: current >= g.target,
        fromPlan: false,
      };
    }
    const best = bestOnExercise(input.workouts, g.exerciseId);
    const current = g.metric === 'weight' ? round1(best.weightKg) : best.reps;
    const what = g.metric === 'weight' ? `${fmtLoad(g.target)} on ${g.exerciseName}` : `${g.target} reps on ${g.exerciseName}`;
    const currentText = g.metric === 'weight' && unit === 'lb' ? formatWeight(current, 'lb') : String(current);
    return {
      id: `${CUSTOM_GOAL_PREFIX}${g.id}`,
      kind: 'outcome' as const,
      // A weight target is shown in the athlete's unit by the screen, so it stays out of the title.
      title: g.metric === 'weight' ? g.exerciseName : `${g.exerciseName}: ${g.target} reps`,
      detail: current > 0 ? `${currentText} of ${what}` : `${what}; not logged yet`,
      method:
        g.metric === 'weight'
          ? 'A goal you set. Counted by the heaviest set you have logged on this exercise, whatever the reps.'
          : 'A goal you set. Counted by the most reps you have logged in one set of this exercise.',
      measure: { type: 'target' as const, metric: g.metric, exerciseId: g.exerciseId, exerciseName: g.exerciseName, best: current, target: g.target, bestOn: g.metric === 'weight' ? best.weightOn : best.repsOn, createdOn: g.createdOn },
      current,
      target: g.target,
      unit: g.metric === 'weight' ? ('kg' as const) : ('reps' as const),
      progressPct: clampPct((current / g.target) * 100),
      achieved: current >= g.target,
      fromPlan: false,
    };
  });
}

/** Every goal the athlete is working towards right now: process first, then outcomes. */
export function buildAthleteGoals(input: AthleteGoalsInput): AthleteGoal[] {
  const focus = input.profile.goalSettings?.strengthFocus;
  const strength = strengthLevelGoals(input).map((g) => (focus && g.pillar === focus ? { ...g, featured: true, fromPlan: false } : g));
  return [sessionsPerWeekGoal(input), chosenGoal(input), ...strength, ...customGoals(input)];
}

/**
 * The athlete's 3 to 5 goals, in the order they are shown: sessions a week, one strength level (the
 * lift they chose to follow, else the one nearest its next level; reps goals first, since those can
 * be acted on today), the chosen goal, then any goals of their own. Every other strength level is
 * still tracked, on Progress → Strength standards.
 */
export function activeGoals(goals: AthleteGoal[]): AthleteGoal[] {
  const remaining = (g: AthleteGoal) => (g.target - g.current) / Math.max(1, g.target);
  const levels = goals.filter((g) => g.id.startsWith('strength-'));
  const strength = levels.find((g) => g.featured) ?? [...levels].sort((a, b) => Number(b.unit === 'reps') - Number(a.unit === 'reps') || remaining(a) - remaining(b))[0];
  const weekly = goals.find((g) => g.id === WEEKLY_GOAL_ID);
  const chosen = goals.find((g) => g.id === CHOSEN_GOAL_ID);
  const own = goals.filter((g) => g.id.startsWith(CUSTOM_GOAL_PREFIX)).slice(0, MAX_CUSTOM_GOALS);
  return [weekly, strength, chosen, ...own].filter((g): g is AthleteGoal => Boolean(g));
}

// ---------------------------------------------------------------------------------------------
// What a workout moved
// ---------------------------------------------------------------------------------------------

export interface GoalProgress {
  /** 'reached' = the target was hit in this workout; 'progressed' = it moved closer. */
  status: 'reached' | 'progressed';
  kind: GoalKind;
  /** The goal as the athlete was chasing it, e.g. "Bench press: Intermediate II". */
  title: string;
  /** The goal after the workout (for a level just reached, the goal that was being chased). */
  goal: AthleteGoal;
  /** 0–100 for the card's bar. */
  progressPct: number;
}

const e1rmOf = (g: AthleteGoal) => (g.measure.type === 'reps' || g.measure.type === 'load' ? g.measure.e1rmKg : 0);

/**
 * Which goals a workout moved, comparing the goals before it with the goals after it. A movement
 * logged for the first time is a starting point, not progress, and the chosen goal is a running
 * judgment on the Progress page rather than a per-workout card.
 */
export function goalsProgressedBy(before: AthleteGoal[], after: AthleteGoal[]): GoalProgress[] {
  const earlier = new Map(before.map((g) => [g.id, g]));
  const moved: GoalProgress[] = [];
  for (const goal of after) {
    const was = earlier.get(goal.id);
    if (goal.id === CHOSEN_GOAL_ID) continue;
    if (goal.kind === 'process') {
      if (goal.current === 0 || (was && goal.current <= was.current)) continue;
      moved.push({ status: goal.achieved && !(was?.achieved ?? false) ? 'reached' : 'progressed', kind: 'process', title: goal.title, goal, progressPct: goal.progressPct });
      continue;
    }
    if (goal.measure.type === 'target') {
      // The athlete's own target: it moved if their best on the exercise went up.
      if (!was || goal.current <= was.current) continue;
      moved.push({ status: goal.achieved && !was.achieved ? 'reached' : 'progressed', kind: 'outcome', title: goal.title, goal, progressPct: goal.progressPct });
      continue;
    }
    if (!was) continue;
    if ((goal.levelStep ?? 0) > (was.levelStep ?? 0)) {
      // The level they were chasing is the level they now hold.
      moved.push({ status: 'reached', kind: 'outcome', title: was.title, goal: was, progressPct: 100 });
    } else if (e1rmOf(goal) > e1rmOf(was) + 0.05) {
      moved.push({ status: 'progressed', kind: 'outcome', title: goal.title, goal, progressPct: goal.progressPct });
    }
  }
  return moved;
}

/** Where a goal stands, in the athlete's unit, e.g. "8 of 10 reps at 80 kg" or "3 of 4 sessions this week". */
export function describeGoalStanding(goal: AthleteGoal, formatWeight: (kg: number) => string): string {
  const m = goal.measure;
  if (m.type === 'frequency') return `${m.thisWeek} of ${m.perWeek} sessions this week`;
  if (m.type === 'reps') return `${m.currentReps} of ${m.targetReps} reps ${repsAt(m, formatWeight)}`;
  if (m.type === 'load') return `${formatWeight(m.e1rmKg)} of ${formatWeight(m.targetE1rmKg)} estimated max`;
  if (m.type === 'target') {
    if (m.metric === 'steps') {
      if (m.best <= 0) return `${m.target.toLocaleString()} steps today: none recorded yet`;
      return `${m.best.toLocaleString()} of ${m.target.toLocaleString()} steps today`;
    }
    if (m.best <= 0) return m.metric === 'weight' ? `${formatWeight(m.target)}: not logged yet` : `${m.target} reps: not logged yet`;
    return m.metric === 'weight' ? `${formatWeight(m.best)} of ${formatWeight(m.target)}` : `${m.best} of ${m.target} reps`;
  }
  return m.signsMeasured > 0 ? `${m.signsMet} of ${m.signsMeasured} measured signs showing` : 'Nothing measured yet';
}

// ---------------------------------------------------------------------------------------------
// The plan as the road to the chosen goal (the Program page's verdict card and the coach)
// ---------------------------------------------------------------------------------------------

export type PlanGoalVerdict = 'on_track' | 'partly' | 'off_track' | 'too_early';

export const PLAN_GOAL_VERDICT_LABEL: Record<PlanGoalVerdict, string> = {
  on_track: 'On track',
  partly: 'Partly on track',
  off_track: 'Not on track yet',
  too_early: 'Too early to tell',
};

/** One of the chosen goal's signs as the plan reads it. 'later' is a sign this phase isn't meant to move. */
export interface PlanGoalSign {
  id: BodySign['id'];
  label: 'Strength' | 'Weight' | 'Size';
  state: 'met' | 'not_met' | 'later' | 'not_measured';
  text: string;
  /** For 'later': the week the plan expects it to show. */
  dueWeek?: number;
  /** The summary's first line already states this sign, so the screen doesn't repeat it as a row. */
  inSummary?: boolean;
}

export interface PlanGoalStory {
  goalName: string;
  verdict: PlanGoalVerdict;
  verdictLabel: string;
  /** Line 1: what has changed since the plan began. Line 2: how the plan gets the athlete there from here. */
  lines: [string, string];
  /** Why the plan's design suits the goal (planDesignLine). */
  design: string;
  /** Build Muscle: the Main goal card's line 2, the body weight pace (goalPaceLine). */
  paceLine?: string;
  signs: PlanGoalSign[];
  /** The coach's answer to "is my program working?" without the phases: the verdict, then one line each for body weight and strength. */
  answer: { verdict: string; points: { label: string; text: string }[] };
  /** What is realistic over this plan's length, then whether the athlete is tracking on it. */
  expectation: string;
  expectationChecks: ExpectationCheck[];
  /** The same story as plain facts, for the coach. */
  facts: string[];
}

/**
 * How much each of the plan's main lifts (or `exerciseIds`) has moved since this run of the plan began:
 * the estimated max of its last session before the plan (or its first in the plan) to its latest.
 * One source for the Program verdict and the coach's "why is my squat going down?".
 */
export function planLiftChanges(input: {
  plan: TrainingPlan;
  overview: PlanOverview;
  workouts: WorkoutSession[];
  bodyweightKg?: number;
  exerciseIds?: string[];
}): { exerciseId: string; name: string; change: number; fromKg: number; toKg: number; startDate: string }[] {
  const planSessions = input.overview.workouts.filter((w) => w.session && !w.isActive).map((w) => w.session as WorkoutSession);
  const startDate = planSessions.map((w) => w.date).sort()[0];
  if (!startDate) return [];
  const bw = seedBodyweightKg(input.bodyweightKg);
  const done = input.workouts.filter((w) => w.completed).sort((a, b) => a.date.localeCompare(b.date));
  const out: { exerciseId: string; name: string; change: number; fromKg: number; toKg: number; startDate: string }[] = [];
  for (const id of input.exerciseIds ?? planMainLiftIds(input.plan)) {
    const pts = done
      .map((w) => {
        const ex = w.exercises.find((e) => e.exerciseId === id);
        return ex ? { date: w.date, name: ex.name, e1rm: bestSessionE1rmKg(ex, bw) } : undefined;
      })
      .filter((p): p is { date: string; name: string; e1rm: number } => Boolean(p && p.e1rm > 0));
    const inPlan = pts.filter((p) => p.date >= startDate);
    const before = pts.filter((p) => p.date < startDate).pop();
    const from = before ?? (inPlan.length >= 2 ? inPlan[0] : undefined);
    const to = inPlan[inPlan.length - 1];
    if (from && to && to !== from) {
      out.push({ exerciseId: id, name: to.name, change: round1(to.e1rm - from.e1rm), fromKg: from.e1rm, toKg: to.e1rm, startDate });
    }
  }
  return out;
}

/** A main lift whose estimated max moves less than this since the plan began is holding steady. */
export const PLAN_LIFT_STEADY_KG = 1;


/** "Barbell Back Squat" → "Back squat": the lift as people say it. */
export const liftName = (name: string): string => {
  const plain = name.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/^Barbell\s+/i, '').trim();
  return `${plain.charAt(0).toUpperCase()}${plain.slice(1).toLowerCase()}`;
};

/**
 * The active plan's verdict: whether it is getting the athlete to their goal, in the Program page's
 * words. The graph holds it (AthleteKnowledgeGraph.planGoalStory) so the Program page, the coach's
 * answer, its opening and its context all read one value.
 */
export function buildActivePlanGoalStory(input: AthleteGoalsInput & { expectation?: GoalExpectationProfile }): PlanGoalStory {
  const plan = resolveActivePlan(input.profile);
  const overview = buildPlanOverview(input.workouts, plan, input.activities ?? [], input.profile.planCycleStarts, input.profile.planStartWorkouts);
  return buildPlanGoalStory({ ...input, plan, overview });
}

/**
 * Is the plan getting the athlete to their chosen goal? Judged on the chosen goal's own signs
 * (strength, weight pace, size), except that a strength sign is not held against the plan before the
 * phase where strength is meant to show (STRENGTH_SHOWS_IN): fatigue hides it while sets climb.
 * Line 1 states what changed since this run of the plan began (7-day average weight, main lifts'
 * estimated max); line 2 ties that to the phase the athlete is in and what comes next.
 */
const TIMES_A_WEEK = ['', 'once', 'twice', '3 times', '4 times', '5 times', '6 times'];

/**
 * Why this plan suits the goal, from the plan itself (H1-19 Program hierarchy): its lifting workouts in an ordinary
 * week, how often that week trains each muscle (the most common count over the muscles it trains, from
 * `plannedWeeklyMuscleSets`), and the reps its main lifts use. Nothing here is a claim the plan doesn't make.
 */
export function planDesignLine(plan: TrainingPlan, phase: GoalPhase, exerciseCatalog: ExerciseDefinition[] = SEED_EXERCISES): string {
  const weeks = [...new Set(plan.templates.map((t) => t.week))].sort((a, b) => a - b);
  const ordinary = weeks.includes(2) ? 2 : weeks[0];
  const lifts = plan.templates.filter((t) => t.week === ordinary && !isActiveSlot(t));
  const timesByMuscle = new Map<string, number>();
  for (const t of lifts) {
    for (const [muscle, sets] of Object.entries(plannedWeeklyMuscleSets([t], exerciseCatalog))) {
      if (sets >= 2) timesByMuscle.set(muscle, (timesByMuscle.get(muscle) ?? 0) + 1);
    }
  }
  const mostCommon = (values: string[]): string | undefined => {
    const counts = new Map<string, number>();
    values.forEach((v) => counts.set(v, (counts.get(v) ?? 0) + 1));
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || Number(b[0].split('-')[0]) - Number(a[0].split('-')[0]))[0]?.[0];
  };
  const counts = [...timesByMuscle.values()];
  const times = Number(mostCommon(counts.map(String)) ?? 0);
  const share = counts.filter((c) => c === times).length;
  const mainIds = new Set(planMainLiftIds(plan));
  const reps = mostCommon(lifts.flatMap((t) => t.exercises.filter((e) => mainIds.has(e.exerciseId) && /^\d+\s*-\s*\d+$/.test(e.reps)).map((e) => e.reps.replace(/\s/g, ''))));
  // Only a count most muscles share: "each muscle" when every one does, "most muscles" when over half do.
  const often =
    times > 0 && times < TIMES_A_WEEK.length && share * 2 > counts.length
      ? ` train ${share === counts.length ? 'each muscle' : 'most muscles'} ${TIMES_A_WEEK[times]}`
      : '';
  // Build Muscle (user's goal card guideline, 2026-12-12): the principle, tied to the plan's workouts a week.
  if (phase === 'Lean Bulk') {
    return `Muscle growth comes from weekly hard sets per muscle group, spread across ${lifts.length} workouts so you recover well.`;
  }
  const repsPart = reps ? ` with the main lifts at ${reps.replace('-', '–')} reps` : '';
  const why =
    phase === 'Cut / Recomp'
      ? 'because heavy, hard sets keep your muscle and strength while you lose fat'
      : phase === 'Maingain'
      ? 'so you keep adding muscle slowly while staying lean'
      : 'because hard sets spread across the week are what grow muscle';
  return `Why this program: ${lifts.length} workouts a week${often},${repsPart ? `${repsPart},` : ''} ${why}.`;
}

/**
 * Line 2 of the Main goal card for Build Muscle (user's guideline, 2026-12-12): the body weight pace (weightPace, the
 * figure Body and the goal check use) with its number, and when off pace one small food step. Undefined for other
 * goals, which keep the verdict and what changed.
 */
export function goalPaceLine(pace: ReturnType<typeof weightPace>, phase: GoalPhase, fmtKg: (kg: number) => string): string | undefined {
  if (phase !== 'Lean Bulk') return undefined;
  if (!pace) return 'Log your body weight weekly to see if your nutrition is matching your training.';
  const perWeek = round1(Math.abs(pace.perWeekKg));
  if (pace.pace === 'on') return `Body weight is on track (+${fmtKg(perWeek)} a week, the right pace for building muscle).`;
  if (pace.pace === 'faster') return `Body weight is up ${fmtKg(perWeek)} a week—easing food intake slightly will keep gains lean.`;
  const where =
    Math.abs(pace.perWeekKg) < 0.1
      ? 'is flat over the last 2 weeks'
      : pace.perWeekKg > 0
      ? `is up ${fmtKg(perWeek)} a week`
      : `is down ${fmtKg(perWeek)} a week`;
  return `Body weight ${where}—a small bump in daily food will support growth.`;
}

/** Whether the hard sets logged rose from the program's first week to its latest finished week. */
function loggedSetsRising(overview: PlanOverview): boolean {
  const byWeek = new Map<number, { sets: number; left: number }>();
  for (const w of overview.workouts) {
    const week = byWeek.get(w.week) ?? { sets: 0, left: 0 };
    if (w.session && !w.isActive) week.sets += w.session.exercises.reduce((n, e) => n + e.sets.filter(isDone).length, 0);
    else if (!w.isActive) week.left++;
    byWeek.set(w.week, week);
  }
  const finished = [...byWeek.entries()].filter(([, v]) => v.left === 0 && v.sets > 0).sort((a, b) => a[0] - b[0]);
  return finished.length >= 2 && finished[finished.length - 1][1].sets > finished[0][1].sets;
}

/** The zone each goal's weight pace aims for, after "in the target zone for". */
const PACE_ZONE: Record<GoalPhase, string> = {
  'Lean Bulk': 'adding muscle without excess fat',
  'Cut / Recomp': 'losing fat while you keep your muscle',
  Maingain: 'building muscle while you stay lean',
};

/**
 * The coach's answer to "is my program working?" in the user's structure (2026-12-17): a yes, partly or not yet
 * that names the program, then body weight against its benchmark and the main lifts' estimated max, each with its numbers.
 */
function programAnswer(input: {
  phase: GoalPhase;
  verdict: PlanGoalVerdict;
  signs: PlanGoalSign[];
  pace: ReturnType<typeof weightPace>;
  expectation: GoalExpectation;
  lifts: { name: string; change: number; fromKg: number; toKg: number }[];
  setsRising: boolean;
  strengthWeek?: number;
  beforeStrength: boolean;
  unit: WeightUnit;
}): PlanGoalStory['answer'] {
  const { phase, verdict, signs, pace, expectation, lifts, unit } = input;
  const fmt = (kg: number) => formatPreciseWeight(kg, unit);
  const program = `your ${GOAL_DISPLAY_NAME[phase]} program`;
  const named = (state: PlanGoalSign['state']) =>
    signs.filter((s) => s.state === state).map((s) => (s.id === 'weight' ? 'body weight' : s.label.toLowerCase())).join(' and ');
  const heading =
    verdict === 'on_track'
      ? `Yes—${program} is on track.`
      : verdict === 'partly'
      ? `Partly—${program} is on track for ${named('met')}, but not ${named('not_met')} yet.`
      : verdict === 'off_track'
      ? `Not yet—${program} isn't on track.`
      : `Too early to say how ${program} is working.`;

  const points: { label: string; text: string }[] = [];
  if (pace) {
    const range = expectation.weightKg;
    const over = `over ${plural(expectation.weeks, 'week')}`;
    const benchmark = !range
      ? ''
      : phase === 'Maingain'
      ? ` (within ${fmt(Math.abs(range.max))} ${over} is a solid benchmark)`
      : ` (${kgRange(range, unit)} ${over} is a solid benchmark)`;
    const moved = pace.direction === 'steady' ? 'Level' : `${pace.direction === 'gaining' ? 'Up' : 'Down'} ~${fmt(Math.abs(round1(pace.perWeekKg)))}/week`;
    const where =
      pace.pace === 'on'
        ? `right in the target zone for ${PACE_ZONE[phase]}`
        : pace.wrongWay
        ? `the wrong way for ${PACE_ZONE[phase]}`
        : `${pace.pace} than the target zone for ${PACE_ZONE[phase]}`;
    points.push({ label: 'Bodyweight', text: `${moved}, ${where}${benchmark}.` });
  } else {
    points.push({ label: 'Bodyweight', text: 'No trend yet. Weigh in across a week to see your pace.' });
  }

  // The biggest increase for its size: 4 kg on a bench press is more than 4 kg on a leg press.
  const share = (l: (typeof lifts)[number]) => l.change / l.fromKg;
  const up = lifts.filter((l) => l.change >= PLAN_LIFT_STEADY_KG).sort((a, b) => share(b) - share(a));
  const down = lifts.filter((l) => l.change <= -PLAN_LIFT_STEADY_KG).sort((a, b) => share(a) - share(b));
  const led = (l: (typeof lifts)[number]) =>
    `${l.name} with the biggest increase in estimated max, from ${fmt(round1(l.fromKg))} to ${fmt(round1(l.toKg))} since the program started`;
  const dropped = (l: (typeof lifts)[number]) => `${l.name} is down ${fmt(-l.change)}`;
  const later = input.beforeStrength && input.strengthWeek ? ` That's normal while sets climb; expect strength to show in week ${input.strengthWeek}.` : '';
  if (up.length && !down.length) {
    points.push({
      label: 'Strength',
      text: `Core lifts are trending up, led by ${led(up[0])}—showing your strength is building${input.setsRising ? ' alongside rising weekly hard sets' : ''}.`,
    });
  } else if (up.length) {
    points.push({ label: 'Strength', text: `Core lifts are mixed, led by ${led(up[0])}, while ${dropped(down[0])}.${later}` });
  } else if (down.length) {
    points.push({ label: 'Strength', text: `${down.length === lifts.length ? 'Core lifts are down, and' : 'Most core lifts are level, but'} ${dropped(down[0])} in estimated max since the program started.${later}` });
  } else if (lifts.length) {
    points.push({
      label: 'Strength',
      text: phase === 'Cut / Recomp' ? 'Core lifts are as strong as when the program started, which is the aim while you lose fat.' : `Core lifts are the same as when the program started.${later}`,
    });
  } else {
    points.push({ label: 'Strength', text: 'Nothing to compare yet. Do your main lifts a second time to see your trend.' });
  }

  // Size has its own line only when it was measured and is what keeps the verdict from a yes.
  const size = signs.find((s) => s.id === 'size' && s.state === 'not_met');
  if (size) points.push({ label: 'Size', text: `${size.text}.` });
  const names = lifts.map((l) => l.name);
  return { verdict: heading, points: points.map((p) => ({ ...p, text: sentenceCaseNamesInProse(p.text, names) })) };
}

export function buildPlanGoalStory(input: AthleteGoalsInput & { plan: TrainingPlan; overview: PlanOverview; exerciseCatalog?: ExerciseDefinition[] }): PlanGoalStory {
  const { plan, overview, profile, workouts, biometrics } = input;
  const phase: GoalPhase = profile.goalPhase || 'Lean Bulk';
  // Calculated changes to 0.1 (never rounded to plate sizes).
  const fmtKg = (kg: number) => formatPreciseWeight(kg, profile.weightUnit || 'kg');
  const goal = chosenGoal(input);
  const body = goal.measure as BodyMeasure;

  const nowPhase = describePlanWeek(plan, overview.activeWeek, overview.calibrating).blockPhase;
  const strengthPhase = plan.followsBlock ? plan.phases.find((p) => p.blockPhase === STRENGTH_SHOWS_IN) : undefined;
  const strengthWeek = strengthPhase?.weeks[0];
  const beforeStrength =
    strengthWeek !== undefined && overview.activeWeek < strengthWeek && (nowPhase === 'accumulation' || nowPhase === 'calibration');

  // Line 1: since this run of the plan began.
  const planSessions = overview.workouts.filter((w) => w.session && !w.isActive).map((w) => w.session as WorkoutSession);
  const startDate = planSessions.map((w) => w.date).sort()[0];
  const parts: string[] = [];
  let liftsMove: 'up' | 'down' | 'mixed' | 'steady' | undefined;
  let pace: ReturnType<typeof weightPace> = null;
  let changes: ReturnType<typeof planLiftChanges> = [];
  if (startDate) {
    // Weight: the one current pace (weightPace), the figure the goal check and Body use.
    pace = weightPace(biometrics, phase);
    if (pace) {
      const how = pace.pace === 'on' ? 'the pace that suits' : pace.wrongWay ? 'the wrong way for' : `${pace.pace} than suits`;
      parts.push(
        pace.direction === 'steady'
          ? `Your weight is staying the same, ${how} ${GOAL_AIM[phase]}.`
          : `Your weight is ${pace.direction === 'gaining' ? 'rising' : 'falling'} about ${fmtKg(Math.abs(round1(pace.perWeekKg)))} a week, ${how} ${GOAL_AIM[phase]}.`
      );
    }

    changes = planLiftChanges({ plan, overview, workouts, bodyweightKg: input.bodyweightKg });
    const lifts = changes.map((l) => ({ name: liftName(l.name), change: l.change }));
    const allUp = lifts.filter((l) => l.change >= PLAN_LIFT_STEADY_KG).sort((a, b) => b.change - a.change);
    const allDown = lifts.filter((l) => l.change <= -PLAN_LIFT_STEADY_KG).sort((a, b) => a.change - b.change);
    liftsMove = allUp.length && allDown.length ? 'mixed' : allUp.length ? 'up' : allDown.length ? 'down' : lifts.length ? 'steady' : undefined;
    const said = [
      ...allUp.slice(0, allDown.length ? 1 : 2).map((l) => `${l.name.toLowerCase()} is up ${fmtKg(l.change)}`),
      ...allDown.slice(0, 1).map((l) => `${l.name.toLowerCase()} is down ${fmtKg(-l.change)}`),
    ];
    if (said.length) parts.push(`Since the program began, ${said.join(' and ')}.`);
    else if (lifts.length) parts.push('Your main lifts are the same weight as when the program began.');
  }
  const line1 = parts.length
    ? parts.join(' ')
    : startDate
    ? 'Nothing to compare yet: a week of weigh-ins and a second session of your main lifts fill this in.'
    : overview.cycleNumber > 1
    ? 'This time through starts from the weights you finished the program on.'
    : overview.calibrating
    ? 'Your first week finds your starting weights.'
    : 'Your first workout sets the starting point this program builds from.';

  // The signs, judged the way line 1 reads: strength on the plan's main lifts since this run began
  // when there is anything to compare (so the row never disagrees with the sentence above it).
  const LABEL: Record<BodySign['id'], PlanGoalSign['label']> = { strength: 'Strength', weight: 'Weight', size: 'Size' };
  const signs: PlanGoalSign[] = body.signs.map((s) => {
    if (s.id === 'strength' && liftsMove) {
      const met = phase === 'Lean Bulk' ? liftsMove === 'up' : liftsMove === 'up' || liftsMove === 'steady';
      const later = !met && beforeStrength;
      return { id: s.id, label: LABEL[s.id], state: met ? 'met' : later ? 'later' : 'not_met', text: s.short, dueWeek: later ? strengthWeek : undefined, inSummary: true };
    }
    const later = s.id === 'strength' && s.met === false && beforeStrength;
    return {
      id: s.id,
      label: LABEL[s.id],
      state: later ? 'later' : s.met === null ? 'not_measured' : s.met ? 'met' : 'not_met',
      text: s.short,
      dueWeek: later ? strengthWeek : undefined,
      ...(s.id === 'weight' && pace ? { inSummary: true } : {}),
    };
  });
  const judged = signs.filter((s) => s.state === 'met' || s.state === 'not_met');
  const met = judged.filter((s) => s.state === 'met').length;
  const verdict: PlanGoalVerdict =
    judged.length === 0 ? 'too_early' : met === judged.length ? 'on_track' : met === 0 ? 'off_track' : 'partly';

  // Line 2: how the plan gets there from here.
  const roadmap = buildPlanRoadmap(plan, overview, phase);
  const nextStep = roadmap.find((s) => s.status === 'upcoming');
  const deloadWeek = plan.phases.find((p) => p.blockPhase === 'realisation')?.weeks[0];
  let line2: string;
  if (nowPhase === 'calibration') {
    line2 = startDate
      ? 'This week finds your starting weights; from week 2 the program builds on them.'
      : 'From week 2, the program builds on what you log this week.';
  } else if (nowPhase === 'accumulation' && strengthWeek !== undefined) {
    line2 =
      phase === 'Cut / Recomp'
        ? `Keeping your lifts where they are is the aim while you get lean. Week ${strengthWeek} goes heavier to keep your strength.`
        : liftsMove === 'up'
        ? `Your lifts are rising even as sets climb. Week ${strengthWeek} goes heavier to push them further.`
        : liftsMove === 'mixed'
        ? `A dip while sets climb is normal. Strength should show in week ${strengthWeek}, when the weights go up.`
        : liftsMove
        ? `Flat lifts are normal while sets climb. Strength should show in week ${strengthWeek}, when the weights go up.`
        : `Sets climb each week until week ${strengthWeek}, when the weights go up.`;
  } else if (nowPhase === 'intensification') {
    line2 = `This is where strength should show: heavier weights for fewer reps.${
      deloadWeek ? ` Week ${deloadWeek} is lighter, so it comes through.` : ''
    }`;
  } else if (nowPhase === 'realisation') {
    line2 = "This lighter week clears fatigue, so it's the fairest read of your strength. After this week the program starts again at week 1, from the weights you finish on.";
  } else if (nextStep) {
    line2 = `Next: ${nextStep.job.toLowerCase()}, from week ${nextStep.weeks[0]}.`;
  } else {
    line2 = 'This is the last phase of the program. After it, the program starts again at week 1, from the weights you finish on.';
  }

  // What is realistic over this plan, and whether the athlete is tracking on it: the graph's profile.
  const profileOfGoal = input.expectation ?? buildGoalExpectationProfile({ ...input, plan, overview });
  const expectation = profileOfGoal.sentence;
  const expectationChecks = profileOfGoal.checks;

  const goalName = GOAL_DISPLAY_NAME[phase];
  return {
    goalName,
    verdict,
    verdictLabel: PLAN_GOAL_VERDICT_LABEL[verdict],
    lines: [line1, line2],
    design: planDesignLine(plan, phase, input.exerciseCatalog),
    paceLine: goalPaceLine(weightPace(biometrics, phase), phase, fmtKg),
    signs,
    answer: programAnswer({
      phase,
      verdict,
      signs,
      pace,
      expectation: profileOfGoal.expectation,
      lifts: changes,
      setsRising: loggedSetsRising(overview),
      strengthWeek,
      beforeStrength,
      unit: profile.weightUnit || 'kg',
    }),
    expectation,
    expectationChecks,
    facts: [
      `${goalName} on this program: ${PLAN_GOAL_VERDICT_LABEL[verdict].toLowerCase()}.`,
      line1,
      line2,
      expectation,
      ...signs.map((s) => `${s.label}: ${s.text}${s.state === 'later' ? ` (expected from week ${s.dueWeek})` : ''}.`),
    ],
  };
}

/**
 * What is realistic for the athlete's goal and whether they are tracking on it, in one place: the
 * knowledge graph carries it (`goalExpectation`) and every related card reads it (Program verdict,
 * Main goal, Body, Strength, the coach). The span is the active plan's own length, so imported or
 * custom plans of any length fit; the baseline is the plan's start (7-day average weight then, each
 * main lift's estimated max from its last session before the plan), so imported history counts.
 */
export interface GoalExpectationProfile {
  expectation: GoalExpectation;
  /** "Over 6 weeks, a realistic gain is 1.2–2.4 kg, at most half of it muscle, with your main lifts up about 3–6%." plus tracking. */
  sentence: string;
  /** Kg only, for goal cards and the Body card: "Over 6 weeks, expect 1.2–2.4 kg total, with up to half from new muscle." Empty without a weigh-in. */
  short: string;
  /** For the Strength card: "Realistic over 6 weeks: main lifts up about 3–6%." */
  liftsShort: string;
  checks: ExpectationCheck[];
  /** The checks as one sentence; empty until there is something to judge. */
  tracking: string;
  /** Weeks into the plan run (undefined before its first session). */
  weeksIn?: number;
  facts: string[];
}

export function buildGoalExpectationProfile(input: AthleteGoalsInput & { plan?: TrainingPlan; overview?: PlanOverview }): GoalExpectationProfile {
  const { profile, workouts, biometrics } = input;
  const phase: GoalPhase = profile.goalPhase || 'Lean Bulk';
  const unit = profile.weightUnit || 'kg';
  const plan = input.plan ?? resolveActivePlan(profile);
  const overview =
    input.overview ?? buildPlanOverview(workouts, plan, input.activities ?? [], profile.planCycleStarts, profile.planStartWorkouts);
  const weeks = plan.templates.length ? Math.max(...plan.templates.map((t) => t.week)) : EXPECTATION_DEFAULT_WEEKS;
  const hasWeighIn = biometrics.some((b) => (b.bodyweightKg || 0) > 0);
  const bodyweightKg = hasWeighIn ? input.bodyweightKg ?? calculateEmaSeries(biometrics).pop()?.ema : undefined;
  const bodyFatPct = [...biometrics].filter((b) => (b.bodyFatPct || 0) > 0).sort((a, b) => a.date.localeCompare(b.date)).pop()?.bodyFatPct;
  const expectation = goalExpectations({ phase, weeks, level: effectiveExperience(profile, workouts, input.now), bodyweightKg, bodyFatPct });

  const startDate = overview.workouts
    .filter((w) => w.session && !w.isActive)
    .map((w) => (w.session as WorkoutSession).date)
    .sort()[0];
  let checks: ExpectationCheck[] = [];
  let weeksIn: number | undefined;
  if (startDate) {
    weeksIn = daysBetweenLocalDates(startDate, localDateString(new Date(input.now ?? Date.now()))) / 7;
    const changes = planLiftChanges({ plan, overview, workouts, bodyweightKg });
    const liftChangePct = changes.length ? changes.reduce((sum, l) => sum + (l.toKg / l.fromKg - 1) * 100, 0) / changes.length : undefined;
    const strengthJudgedFrom = plan.followsBlock ? plan.phases.find((p) => p.blockPhase === STRENGTH_SHOWS_IN)?.weeks[0] : undefined;
    checks = checkGoalExpectation(expectation, { weeksIn, weightChangeKg: weightChangeSince(biometrics, startDate), liftChangePct, strengthJudgedFrom }, unit);
  }
  const range = describeGoalExpectation(expectation, unit);
  const tracking = describeExpectationChecks(checks);
  const liftsShort =
    phase === 'Cut / Recomp'
      ? `Realistic over ${plural(weeks, 'week')}: main lifts as strong as now while you get lean.`
      : `Realistic over ${plural(weeks, 'week')}: main lifts up about ${Math.round(expectation.strengthPct.min)}–${Math.round(expectation.strengthPct.max)}%.`;
  return {
    expectation,
    sentence: [range, tracking].filter(Boolean).join(' '),
    short: describeGoalExpectation(expectation, unit, 'short'),
    liftsShort,
    checks,
    tracking,
    weeksIn,
    facts: [
      `What is realistic for ${GOAL_DISPLAY_NAME[phase]}: ${range}`,
      ...checks.filter((c) => c.clause).map((c) => `Tracking (${c.id}, ${Math.round((weeksIn ?? 0) * 10) / 10} weeks into the program): ${c.clause}.`),
    ],
  };
}
