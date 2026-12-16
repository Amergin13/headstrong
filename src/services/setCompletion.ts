import { ExerciseSession, LeverageUpgradeNudge, WorkoutSession, WorkoutSet } from '../engine/types';
import { evaluateExerciseProgress, Milestone } from '../engine/milestones';
import { isPillarBenchmarkExercise } from '../engine/strengthStandards';
import { isWorkingSet as isWorking, setWeightKg } from '../engine/sets';
import { formatSentenceCase } from '../utils/typography';
import { formatWeight, WeightUnit } from '../utils/units';

/** What the rest timer shows: the exercise just done, what's next, and why this rest length. */
export interface RestTimerContext {
  exerciseName: string;
  nextLabel: string;
  restReason?: string;
  /** Calm 1-line status shown inside the rest bar after Set-1 recalibration updates Sets 2..N. */
  recalibrationStatus?: string;
  /** Optional non-blocking bodyweight leverage step-up chip when Set 1 exceeds 18 reps. */
  leverageUpgradeNudge?: LeverageUpgradeNudge;
  /** Callback to apply the leverage upgrade to remaining sets on tap. */
  onApplyLeverageUpgrade?: () => void;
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
  const seconds = restSecs === 0 ? 0 : hasPlannedRest ? (restSecs as number) : isCompound ? 150 : 90;

  const workingSets = exercise.sets.filter(isWorking);
  const nextSet = exercise.sets.find((s) => !s.completed && s.id !== completedSetId);
  const exIdx = workout.exercises.findIndex((e) => e.id === exercise.id);
  const nextExercise = workout.exercises.slice(exIdx + 1).find((e) => e.sets.some((s) => !s.completed));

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
