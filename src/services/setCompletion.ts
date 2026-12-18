import { ExerciseSession, LeverageUpgradeNudge, WorkoutSession, WorkoutSet } from '../engine/types';
import { evaluateExerciseProgress, Milestone } from '../engine/milestones';
import { isPillarBenchmarkExercise } from '../engine/strengthStandards';
import { SESSION_LENGTH } from '../engine/sessionLength';
import { isWorkingSet as isWorking, setWeightKg } from '../engine/sets';
import { formatSentenceCase } from '../utils/typography';
import { formatWeight, WeightUnit } from '../utils/units';

/** What the rest timer shows: the exercise just done, what's next, and why this rest length. */
export interface RestTimerContext {
  exerciseName: string;
  nextLabel: string;
  /** The workout exercise that holds the next set, so tapping its name in the rest timer scrolls to it. */
  nextExerciseId?: string;
  /** The next set to do; the set table circles its number in the rest timer's blue. */
  nextSetId?: string;
  restReason?: string;
  /** Calm 1-line status shown inside the rest bar after Set-1 recalibration updates Sets 2..N. */
  recalibrationStatus?: string;
  /** Optional non-blocking bodyweight leverage step-up chip when Set 1 exceeds 18 reps. */
  leverageUpgradeNudge?: LeverageUpgradeNudge;
  /** Callback to apply the leverage upgrade to remaining sets on tap. */
  onApplyLeverageUpgrade?: () => void;
}

/** A rest between sets that is running now. */
export interface ActiveRest {
  /** Clock time (ms) the rest ends. */
  endsAt: number;
  /** Clock time (ms) the rest began, so the timer's ring shows how much of it has run. */
  startedAt?: number;
  context?: RestTimerContext;
}

const ACTIVE_REST_KEY = 'treise_active_rest_v1';

/** Keeps the running rest on the phone, so closing the app mid-rest doesn't lose the countdown. */
export function saveActiveRest(rest: ActiveRest | null): void {
  try {
    if (rest) localStorage.setItem(ACTIVE_REST_KEY, JSON.stringify(rest));
    else localStorage.removeItem(ACTIVE_REST_KEY);
  } catch {
    // Storage full or blocked: the countdown still runs while the app stays open.
  }
}

/** The rest still running when the app opens, or null once it has ended. */
export function loadActiveRest(now: number = Date.now()): ActiveRest | null {
  try {
    const saved = JSON.parse(localStorage.getItem(ACTIVE_REST_KEY) ?? 'null') as ActiveRest | null;
    if (!saved || typeof saved.endsAt !== 'number' || saved.endsAt <= now) return null;
    // The "too light?" button's action can't be saved, so the offer isn't brought back without it.
    const { leverageUpgradeNudge: _nudge, ...context } = saved.context ?? ({} as RestTimerContext);
    return {
      endsAt: saved.endsAt,
      ...(typeof saved.startedAt === 'number' ? { startedAt: saved.startedAt } : {}),
      context: saved.context ? context : undefined,
    };
  } catch {
    return null;
  }
}

/**
 * The set to do next: the one the running rest names while it is still to do, otherwise the first set still
 * to do after the last one logged (in workout order), otherwise the first set still to do.
 */
export function nextSetToDo(workout: WorkoutSession, restNextSetId?: string): string | undefined {
  const sets = workout.exercises.flatMap((e) => e.sets);
  if (restNextSetId && sets.some((s) => s.id === restNextSetId && !s.completed)) return restNextSetId;
  let lastDone = -1;
  sets.forEach((s, i) => {
    if (s.completed) lastDone = i;
  });
  return (sets.slice(lastDone + 1).find((s) => !s.completed) ?? sets.find((s) => !s.completed))?.id;
}

export interface RestPlan {
  /** 0 = go straight to the next exercise (superset / giant set). */
  seconds: number;
  context: RestTimerContext;
}

/**
 * Rest after a completed set: the plan's own rest when it has one, otherwise 2–3 min for heavy
 * compound lifts and 60–90 s for smaller muscles. Labelled with the exercise and what's next.
 */
export function planRestAfterSet(
  workout: WorkoutSession,
  exercise: ExerciseSession,
  completedSetId: string
): RestPlan {
  const restSecs = exercise.restSeconds;
  const isCompound = isPillarBenchmarkExercise(exercise) && exercise.equipment !== 'bodyweight';
  const hasPlannedRest = restSecs !== undefined && restSecs > 0;
  const seconds = restSecs === 0 ? 0 : hasPlannedRest ? (restSecs as number) : SESSION_LENGTH.defaultRestSeconds[isCompound ? 'primary' : 'secondary'];

  const workingSets = exercise.sets.filter(isWorking);
  const nextSet = exercise.sets.find((s) => !s.completed && s.id !== completedSetId);
  const exIdx = workout.exercises.findIndex((e) => e.id === exercise.id);
  const nextExercise = workout.exercises.slice(exIdx + 1).find((e) => e.sets.some((s) => !s.completed));
  const nextUp = nextSet
    ? { exerciseId: exercise.id, setId: nextSet.id }
    : nextExercise
    ? { exerciseId: nextExercise.id, setId: nextExercise.sets.find((s) => !s.completed)?.id }
    : undefined;

  const nextLabel = nextSet
    ? isWorking(nextSet)
      ? `set ${workingSets.indexOf(nextSet) + 1} of ${workingSets.length}`
      : 'next warm-up set'
    : nextExercise
    ? nextExercise.name
    : 'finish your workout';

  return {
    seconds,
    context: {
      exerciseName: exercise.name,
      nextLabel,
      ...(nextUp ? { nextExerciseId: nextUp.exerciseId, nextSetId: nextUp.setId } : {}),
      restReason: hasPlannedRest ? 'planned rest' : isCompound ? 'heavy lift, 2–3 min' : 'smaller muscle, 60–90 s',
    },
  };
}

/**
 * Personal best on a just-completed working set, compared with the best set of this exercise in
 * past workouts and earlier in this session. Each set is celebrated at most once.
 */
export function evaluateSetPersonalBest(
  workout: WorkoutSession,
  history: WorkoutSession[],
  exercise: ExerciseSession,
  completedSet: WorkoutSet,
  unit: WeightUnit = 'kg'
): Milestone | null {
  if (!isWorking(completedSet)) return null;
  if ((workout.celebratedSetIds || []).includes(completedSet.id)) return null;

  const thisSession = workout.exercises.find((e) => e.id === exercise.id);
  const earlierThisSession = thisSession ? thisSession.sets.filter((s) => s.id !== completedSet.id) : [];
  const pastSets = history
    .filter((w) => w.completed)
    .flatMap((w) => w.exercises.filter((e) => e.exerciseId === exercise.exerciseId).flatMap((e) => e.sets));

  let bestWeight = 0;
  let bestReps = 0;
  for (const s of [...pastSets, ...earlierThisSession]) {
    if (!s.completed || !isWorking(s)) continue;
    const w = setWeightKg(s);
    const r = s.actualReps ?? s.targetReps ?? 0;
    if (w > bestWeight) {
      bestWeight = w;
      bestReps = r;
    } else if (w === bestWeight && r > bestReps) {
      bestReps = r;
    }
  }

  return evaluateExerciseProgress(
    formatSentenceCase(exercise.name),
    setWeightKg(completedSet),
    completedSet.actualReps ?? completedSet.targetReps ?? 0,
    bestWeight > 0 ? bestWeight : undefined,
    bestReps > 0 ? bestReps : undefined,
    exercise.maxReps || 12,
    (kg) => formatWeight(kg, unit)
  );
}
