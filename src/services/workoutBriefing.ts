/**
 * The workout briefing's second line: one sentence about today's workout, from the athlete's own
 * data (docs: the content-design skill, "Workout summary card"). The first line, about the week,
 * comes from `describePlanWeek(...).weekLine` (`blockWeekLine` in periodization.ts).
 *
 * The first case that applies decides the line:
 *   1. calibration: how to find today's starting weights;
 *   2. first workout back after a gap: weights stay at last time's with one set fewer;
 *   3. lighter weights already chosen today;
 *   4. muscles still recovering (time since they were last trained, stretched on a low-recovery day);
 *   5. low recovery score today (wearable only): a one-day dip or several low days;
 *   6. exercises changed (location or swap), with progress carried over;
 *   7. first time on this workout: weights come from the athlete's other lifts;
 *   8. recovered: with a wearable score (high or normal) or, without one, from rest time alone.
 * Recovery words follow `recoveryLevelLabel` (low, normal, high); "recovered" is said only when
 * `evaluateSessionRecovery` is ready, and without a wearable the line says the claim rests on rest
 * time. Effort words never contradict the week: a high score in a week that leaves 3 or more reps in
 * the tank keeps the plan's effort.
 */
import type { GoalPhase, WorkoutSession, ExerciseDefinition } from '../engine/types';
import type { ReadinessEvaluation } from '../engine/readiness';
import {
  LOW_RECOVERY_BRIEF,
  LOW_RECOVERY_LOAD_PERCENT,
  formatReadyTime,
  plainMuscleName,
  type SessionRecoveryGate,
} from '../engine/recovery';
import { CALIBRATION_RULE } from '../engine/periodization';
import { recoveryLevelLabel, trainingLocationLabel } from '../engine/contentStrategy';
import { isDoneWorkingSet, isWorkingSet } from '../engine/sets';
import { explainExerciseLoad } from '../engine/loadPersonalization';
import type { PlanWorkoutOverview, TrainingPlan } from '../engine/muscleBuildingProgram';
import { plannedWorkoutMinutes } from '../engine/sessionLength';
import { countHardSets } from './storage';

export type WorkoutBriefingCase =
  | 'calibration'
  | 'first_back'
  | 'lighter_chosen'
  | 'recovering'
  | 'low_recovery'
  | 'changed'
  | 'new_plan'
  | 'first_time'
  | 'recovered';

export interface WorkoutBriefingLine {
  case: WorkoutBriefingCase;
  text: string;
  /** True when the line offers the optional lighter weight (or the way back from it). */
  offersLighterWeight: boolean;
}

export interface WorkoutBriefingInput {
  session: WorkoutSession;
  workouts: WorkoutSession[];
  exerciseCatalog: ExerciseDefinition[];
  readiness: Pick<ReadinessEvaluation, 'state' | 'hasRecoveryData' | 'provider' | 'trendStatus' | 'consecutiveLowDays'>;
  gate: SessionRecoveryGate;
  /** Block week (1-6) the workout belongs to, for the effort rule. */
  week: number;
  goalPhase?: GoalPhase;
  calibrating: boolean;
  /** The first week of a plan that follows earlier training: its weights carry over from what was logged before. */
  startsNewPlan?: boolean;
  /** The athlete's usual location; a session elsewhere says so when exercises changed. */
  usualLocation?: WorkoutSession['location'];
  now?: number;
}

const joinNames = (names: string[]) => names.join(' and ');
const verb = (names: string[], one: string, many: string) => (names.length === 1 && !names[0].endsWith('s') ? one : many);

/** The workout's name without its plan suffix, to match it against earlier workouts. */
function workoutKey(name: string): string {
  return name.split(' — ')[0].replace(/\s*\(.*\)\s*$/, '').trim().toLowerCase();
}

export function buildWorkoutBriefingLine(input: WorkoutBriefingInput): WorkoutBriefingLine {
  const { session, workouts, readiness, gate, calibrating } = input;
  const now = input.now ?? Date.now();
  const line = (c: WorkoutBriefingCase, text: string, offersLighterWeight = false): WorkoutBriefingLine => ({
    case: c,
    text,
    offersLighterWeight,
  });

  // 1. Calibration.
  if (calibrating || session.blockPhase === 'calibration') {
    // "Start light · Add weight each set until about 3 reps are left in the tank" → one Today line.
    const [first, rest] = CALIBRATION_RULE.split(' · ');
    return line('calibration', `Today ${first.toLowerCase().replace(/^start/, 'starts')} and ${rest.charAt(0).toLowerCase()}${rest.slice(1).replace(/^dd/, 'dds')}.`);
  }

  // 2. First workout back after a gap (markFirstWorkoutBack).
  const gapDays = session.exercises.find((ex) => ex.firstBackAfterDays)?.firstBackAfterDays;
  if (gapDays) {
    return line('first_back', `Today restarts at last time's weights with one set fewer, after ${gapDays} days off.`);
  }

  // 3. Lighter weights already chosen.
  if (session.recoveryModulation) {
    return line('lighter_chosen', `Today runs about ${LOW_RECOVERY_LOAD_PERCENT}% lighter, with your usual sets and reps.`, true);
  }

  const low = recoveryLevelLabel(readiness.state) === 'low' && readiness.hasRecoveryData !== false;

  // 4. Muscles still recovering.
  if (gate.advisoryStatus === 'recovering' && gate.limitingMuscles.length > 0) {
    const names = gate.limitingMuscles.slice(0, 2).map((m) => plainMuscleName(m.muscle));
    const when = formatReadyTime(gate.limitingMuscles[0].readyAt, now);
    const also = low ? ', with low recovery' : '';
    const sets = setsChangeSinceLastTime(session, workouts);
    const trains = sets ? `${sets}, before your ${joinNames(names)} ${verb(names, 'recovers', 'recover')} fully` : `trains your ${joinNames(names)} before ${verb(names, 'it recovers', 'they recover')} fully`;
    return line('recovering', `Today ${trains} ${when}${also}; ${LOW_RECOVERY_BRIEF}`, true);
  }

  // 5. Low recovery score today (only a wearable can say this).
  if (gate.advisoryStatus === 'systemic_low' && low) {
    // Weights and reps stay at last time's on a low day (LOW_RECOVERY_DEFAULT_SENTENCE); a planned set change still happens.
    const sets = setsChangeSinceLastTime(session, workouts);
    const keeps = sets ? `${sets}${sets.startsWith('has') ? ',' : ''} at last time's weights` : "keeps last time's weights";
    if (readiness.trendStatus === 'single_day_dip') {
      return line('low_recovery', `Today ${keeps}; ${LOW_RECOVERY_BRIEF}`, true);
    }
    const days = readiness.trendStatus === 'sustained_low' && (readiness.consecutiveLowDays ?? 0) > 1 ? readiness.consecutiveLowDays : 0;
    return line(
      'low_recovery',
      `Today ${days ? (sets ? `${keeps}, after ${days} days of low recovery` : `follows ${days} days of low recovery`) : keeps}; ${LOW_RECOVERY_BRIEF}`,
      true
    );
  }

  // 6. Exercises changed for a location or by a swap.
  const changed = session.exercises.filter(
    (ex) => ex.anchorExerciseId && ex.anchorExerciseId !== ex.exerciseId && !ex.sets.some((s) => isDoneWorkingSet(s))
  );
  if (changed.length > 0) {
    const elsewhere = session.location && input.usualLocation && session.location !== input.usualLocation;
    if (changed.length === 1 && !elsewhere) {
      const ex = changed[0];
      const anchor = ex.anchorExerciseName ?? 'the planned lift';
      return line('changed', `Today swaps ${anchor.toLowerCase()} for ${ex.name.toLowerCase()}; your ${anchor.toLowerCase()} progress carries over.`);
    }
    const where = elsewhere ? ` for ${trainingLocationLabel(session.location).toLowerCase()}` : '';
    return line('changed', `Today changes ${countOf(changed.length, 'lift', 'lifts')}${where}; your progress carries over.`);
  }

  // 7. The first week of a new plan, building on what was logged before.
  if (input.startsNewPlan) {
    return line('new_plan', `Today starts this program from your last program's lifts and ${changesSinceLastTime(session, workouts, readiness.state)}.`);
  }

  // 8. First time on this workout.
  const key = workoutKey(session.name);
  const doneBefore = workouts.some(
    (w) => w.completed && w.id !== session.id && workoutKey(w.name) === key && w.exercises.some((ex) => ex.sets.some((s) => isDoneWorkingSet(s)))
  );
  if (!doneBefore) {
    const fromFile = session.exercises.some((ex) => ex.writtenWeightFor === ex.exerciseId);
    const otherLifts = !fromFile && workouts.some((w) => w.completed && w.exercises.some((ex) => ex.sets.some(isDoneWorkingSet)));
    return line(
      'first_time',
      otherLifts
        ? 'Today is your first time on this workout; weights come from your other lifts.'
        : 'Today is your first time on this workout; adjust after your first set.'
    );
  }

  // 9. Otherwise: what changes since the last time this workout was done.
  if (gate.trainedToday) {
    return line('recovered', 'Today is your second workout; keep to your planned weights and reps.');
  }
  return line('recovered', describeChangesSinceLastTime(session, workouts, readiness.state));
}

const COUNT_WORDS = ['', 'a', 'two', 'three'];
export const countOf = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The last finished time this workout was done (same name, with logged working sets). */
function lastTimeOf(session: WorkoutSession, workouts: WorkoutSession[]): WorkoutSession | undefined {
  const key = workoutKey(session.name);
  return workouts
    .filter((w) => w.completed && w.id !== session.id && workoutKey(w.name) === key && w.exercises.some((ex) => ex.sets.some(isDoneWorkingSet)))
    .sort((a, b) => (a.completedAt ?? a.date).localeCompare(b.completedAt ?? b.date))
    .pop();
}

/**
 * How today's working sets differ from the last time this workout was done, as a verb phrase after "Today"
 * ("adds a set to each lift", "halves your sets", "has 3 more sets than last time"), or '' when they match.
 * Exception lines keep it too, so a low-recovery day still says the plan adds a set.
 */
function setsChangeSinceLastTime(session: WorkoutSession, workouts: WorkoutSession[]): string {
  const last = lastTimeOf(session, workouts);
  if (!last) return '';
  const lastSets = new Map(last.exercises.map((ex) => [ex.exerciseId, ex.sets.filter(isDoneWorkingSet).length]));
  const shared = session.exercises.filter((ex) => lastSets.has(ex.exerciseId));
  if (!shared.length) return '';
  const diffs = shared.map((ex) => ex.sets.filter(isWorkingSet).length - lastSets.get(ex.exerciseId)!);
  const today = shared.reduce((sum, ex) => sum + ex.sets.filter(isWorkingSet).length, 0);
  const before = shared.reduce((sum, ex) => sum + lastSets.get(ex.exerciseId)!, 0);
  if (before > 0 && today <= before * 0.6) return 'halves your sets';
  const each = diffs[0];
  if (each && diffs.every((d) => d === each) && Math.abs(each) < COUNT_WORDS.length) {
    const n = Math.abs(each);
    return each > 0 ? `adds ${COUNT_WORDS[n]} ${n === 1 ? 'set' : 'sets'} to each lift` : `drops ${COUNT_WORDS[n]} ${n === 1 ? 'set' : 'sets'} from each lift`;
  }
  return today !== before ? `has ${countOf(Math.abs(today - before), 'set', 'sets')} ${today > before ? 'more' : 'fewer'} than last time` : '';
}

/** The briefing's second line on a normal day: "Today" and what changes since the last time this workout was done. */
export function describeChangesSinceLastTime(
  session: WorkoutSession,
  workouts: WorkoutSession[],
  readinessState: ReadinessEvaluation['state']
): string {
  return `Today ${changesSinceLastTime(session, workouts, readinessState)}.`;
}

/**
 * What today changes, as a verb phrase after "Today" ("adds weight to 2 lifts and reps to the rest, on the same lifts
 * as last time"). Sets are counted against the last time this workout was done; weights come from each exercise card's
 * own decision (explainExerciseLoad), so the briefing never disagrees with the cards. Names one lift, counts more.
 */
function changesSinceLastTime(session: WorkoutSession, workouts: WorkoutSession[], readinessState: ReadinessEvaluation['state']): string {
  const last = lastTimeOf(session, workouts);

  const decisions = session.exercises.map((ex) => ({
    name: ex.name.toLowerCase(),
    d: explainExerciseLoad(ex, workouts, readinessState, 'kg', { blockPhase: session.blockPhase }),
  }));
  const lifts = (group: { name: string }[]) => (group.length === 1 ? group[0].name : countOf(group.length, 'lift', 'lifts'));
  const heavierRange = decisions.filter((x) => x.d?.rule === 'range_change' && x.d.change === 'up');
  const lighterRange = decisions.filter((x) => x.d?.rule === 'range_change' && x.d.change === 'down');
  const up = decisions.filter((x) => x.d?.change === 'up' && x.d.rule !== 'range_change');
  const down = decisions.filter((x) => x.d?.change === 'down' && x.d.rule !== 'range_change');
  const reps = decisions.filter((x) => x.d?.change === 'same' && x.d.rule === 'build_reps');
  const moved = up.length + down.length + heavierRange.length + lighterRange.length;

  // Sets against that workout come first; the weights ride along after them.
  const sets = setsChangeSinceLastTime(session, workouts);
  if (sets) {
    const heavier = up.length + heavierRange.length;
    const lighter = down.length + lighterRange.length;
    const weights = moved
      ? `, with ${[heavier ? `${countOf(heavier, 'lift', 'lifts')} heavier` : '', lighter ? `${lighter} lighter` : ''].filter(Boolean).join(' and ')}`
      : sets.startsWith('halves') ? " at last time's weights" : ", at last time's weights";
    return `${sets}${sets.startsWith('halves') && moved ? '' : weights}`;
  }

  // Weights and reps, from each card's decision.
  if (heavierRange.length && !up.length && !down.length) return `lifts heavier for fewer reps on ${lifts(heavierRange)}`;
  if (lighterRange.length && !up.length && !down.length) return `moves ${lifts(lighterRange)} to lighter weights for more reps`;
  if (moved === 0) return reps.length ? 'aims for more reps at the same weights as last time' : "repeats last time's weights and reps";
  const sameLifts = last && session.exercises.every((ex) => last.exercises.some((l) => l.exerciseId === ex.exerciseId)) ? ', on the same lifts as last time' : '';
  const rest = up.length + reps.length === decisions.length ? 'the rest' : lifts(reps);
  const parts = [
    up.length ? `adds weight to ${lifts(up)}${reps.length ? ` and reps to ${rest}` : ''}` : '',
    down.length ? `lightens ${lifts(down)} to match your reps` : '',
  ].filter(Boolean);
  return `${parts.join(', and ')}${sameLifts}`;
}

/**
 * How long this workout usually takes, measured from the first logged set to finish: the last 3 times this workout
 * was done, else the last 5 workouts. Null until a timed workout is saved (never estimated). The briefing and the
 * coach both read it.
 */
export function measuredWorkoutMinutes(
  session: Pick<WorkoutSession, 'name'>,
  workouts: WorkoutSession[]
): { lo: number; hi: number; count: number; sameWorkout: boolean } | null {
  const timed = workouts.filter((w) => w.completed && (w.durationMinutes ?? 0) > 0);
  const same = timed.filter((w) => w.name === session.name).slice(-3);
  const pool = same.length ? same : timed.slice(-5);
  if (!pool.length) return null;
  const mins = pool.map((w) => Math.round(w.durationMinutes!));
  return { lo: Math.min(...mins), hi: Math.max(...mins), count: pool.length, sameWorkout: same.length > 0 };
}

/** The briefing eyebrow's time: the middle of this workout's measured times, null until one is timed. */
export function typicalWorkoutMinutes(session: Pick<WorkoutSession, 'name'>, workouts: WorkoutSession[]): number | null {
  const time = measuredWorkoutMinutes(session, workouts);
  return time ? Math.round((time.lo + time.hi) / 2) : null;
}

/**
 * Workout layer: how long a workout takes and its hard sets, as its row says them. A finished workout shows what was
 * logged; one to come shows the plan's sets and its planned length (plannedWorkoutMinutes).
 */
export function planWorkoutFacts(
  w: PlanWorkoutOverview,
  trainingPlan: TrainingPlan
): { minutes?: number; hardSets: { planned: number; done?: number } } {
  if (w.session) {
    return {
      minutes: w.session.durationMinutes,
      hardSets: { planned: w.setCount, done: w.session.exercises.reduce((n, ex) => n + countHardSets(ex), 0) },
    };
  }
  const template = trainingPlan.templates.find((t) => t.workoutNumber === w.workoutNumber);
  return { minutes: template ? plannedWorkoutMinutes(template.exercises) : undefined, hardSets: { planned: w.setCount } };
}
