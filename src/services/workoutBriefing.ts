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
  LOW_RECOVERY_LOAD_PERCENT,
  LOW_RECOVERY_OPTION_SENTENCE,
  computeMuscleRecovery,
  formatReadyTime,
  getSessionTargetMuscles,
  plainMuscleName,
  type SessionRecoveryGate,
} from '../engine/recovery';
import { CALIBRATION_RULE, blockRir } from '../engine/periodization';
import { recoveryLevelLabel, trainingLocationLabel } from '../engine/contentStrategy';
import { isDoneWorkingSet } from '../engine/sets';

export type WorkoutBriefingCase =
  | 'calibration'
  | 'first_back'
  | 'lighter_chosen'
  | 'recovering'
  | 'low_recovery'
  | 'changed'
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
  /** The athlete's usual location; a session elsewhere says so when exercises changed. */
  usualLocation?: WorkoutSession['location'];
  now?: number;
}

const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const joinNames = (names: string[]) => names.join(' and ');
const verb = (names: string[], one: string, many: string) => (names.length === 1 && !names[0].endsWith('s') ? one : many);

/** The workout's name without its plan suffix, to match it against earlier workouts. */
function workoutKey(name: string): string {
  return name.split(' — ')[0].replace(/\s*\(.*\)\s*$/, '').trim().toLowerCase();
}

export function buildWorkoutBriefingLine(input: WorkoutBriefingInput): WorkoutBriefingLine {
  const { session, workouts, exerciseCatalog, readiness, gate, week, goalPhase, calibrating } = input;
  const now = input.now ?? Date.now();
  const line = (c: WorkoutBriefingCase, text: string, offersLighterWeight = false): WorkoutBriefingLine => ({
    case: c,
    text,
    offersLighterWeight,
  });

  // 1. Calibration.
  if (calibrating || session.blockPhase === 'calibration') {
    const [first, rest] = CALIBRATION_RULE.split(' · ');
    return line('calibration', `${first} on each exercise and ${rest.charAt(0).toLowerCase()}${rest.slice(1)}.`);
  }

  // 2. First workout back after a gap (markFirstWorkoutBack).
  const gapDays = session.exercises.find((ex) => ex.firstBackAfterDays)?.firstBackAfterDays;
  if (gapDays) {
    return line('first_back', `Your first workout in ${gapDays} days: weights stay at last time's with one set fewer, so you restart comfortably.`);
  }

  // 3. Lighter weights already chosen.
  if (session.recoveryModulation) {
    return line('lighter_chosen', 'You chose lighter weights today, with your usual sets and reps.', true);
  }

  const low = recoveryLevelLabel(readiness.state) === 'low' && readiness.hasRecoveryData !== false;

  // 4. Muscles still recovering.
  if (gate.advisoryStatus === 'recovering' && gate.limitingMuscles.length > 0) {
    const names = gate.limitingMuscles.slice(0, 2).map((m) => plainMuscleName(m.muscle));
    const when = formatReadyTime(gate.limitingMuscles[0].readyAt, now);
    const also = low ? ' and your recovery score is low today' : '';
    return line(
      'recovering',
      `Your ${joinNames(names)} ${verb(names, 'recovers', 'recover')} fully ${when}${also}, so ${LOW_RECOVERY_OPTION_SENTENCE}`,
      true
    );
  }

  // 5. Low recovery score today (only a wearable can say this).
  if (gate.advisoryStatus === 'systemic_low' && low) {
    if (readiness.trendStatus === 'single_day_dip') {
      return line(
        'low_recovery',
        `Your recovery score dipped today: if your first set feels on target, keep your planned weights; if not, lift about ${LOW_RECOVERY_LOAD_PERCENT}% lighter.`,
        true
      );
    }
    const days = readiness.trendStatus === 'sustained_low' && (readiness.consecutiveLowDays ?? 0) > 1 ? readiness.consecutiveLowDays : 0;
    return line(
      'low_recovery',
      `${days ? `Your recovery score has been low for ${days} days` : 'Your recovery score is low today'}, so ${LOW_RECOVERY_OPTION_SENTENCE}`,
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
      return line('changed', `${sentence(ex.name.toLowerCase())} replaces ${anchor.toLowerCase()} today, and your progress on ${anchor.toLowerCase()} carries over.`);
    }
    const where = elsewhere ? ` for ${trainingLocationLabel(session.location).toLowerCase()}` : '';
    const count = changed.length === 1 ? 'One exercise is' : `${changed.length} exercises are`;
    return line('changed', `${count} changed${where}, and your progress on the planned lifts carries over.`);
  }

  // 7. First time on this workout.
  const key = workoutKey(session.name);
  const doneBefore = workouts.some(
    (w) => w.completed && w.id !== session.id && workoutKey(w.name) === key && w.exercises.some((ex) => ex.sets.some((s) => isDoneWorkingSet(s)))
  );
  const recovery = computeMuscleRecovery(workouts, exerciseCatalog, now, readiness.state);
  const targets = getSessionTargetMuscles(session, exerciseCatalog);
  const trained = targets.filter((m) => recovery[m]);
  if (!doneBefore) {
    return line(
      'first_time',
      trained.length > 0
        ? 'First time on this workout: its weights come from your other lifts, so adjust after the first set if it feels too light or heavy.'
        : 'First time on this workout: adjust after the first set if it feels too light or heavy, and the next sets follow what you log.'
    );
  }

  // 8. Recovered.
  const names = (trained.length > 0 ? trained : targets).slice(0, 2).map(plainMuscleName);
  const muscles = names.length > 0 ? `your ${joinNames(names)}` : 'your muscles';
  const are = verb(names, 'is', 'are');
  if (gate.trainedToday) {
    return line('recovered', 'This is your second workout today, so keep to your planned weights and reps.');
  }
  if (readiness.hasRecoveryData) {
    const level = recoveryLevelLabel(readiness.state);
    if (level === 'high') {
      const { finalRir } = blockRir(week, goalPhase);
      return line(
        'recovered',
        finalRir >= 3
          ? `Your recovery score is high today, and this week still leaves about ${finalRir} reps in the tank, so keep to your planned weights.`
          : `Your recovery score is high and ${muscles} ${are} recovered, so today is a good day to hit every planned rep.`
      );
    }
    return line('recovered', `Your recovery score is normal and ${muscles} ${are} recovered, so today runs at your planned weights.`);
  }
  // No score today (no wearable, or nothing synced yet): the claim rests on rest time alone, and says so.
  return line(
    'recovered',
    `${sentence(muscles)} ${verb(names, 'has had its', 'have had their')} full rest since you last trained ${verb(names, 'it', 'them')}, so today runs at your planned weights.`
  );
}
