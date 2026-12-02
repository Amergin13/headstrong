import {
  EquipmentType,
  ExerciseDefinition,
  ExerciseSession,
  StrengthPillar,
  WorkoutSet,
} from './types';
import { toCombinedExternalLoadKg } from './e1rm';
import { isWorkingSet } from './sets';

/**
 * Treise Evidence-Based Warmup Set Protocol
 *
 * Grounded in exercise physiology:
 * 1. Warmup sets elevate muscle temperature, lubricate joint capsules with synovial fluid,
 *    and potentiate the central nervous system (post-activation potentiation) without inducing
 *    metabolic fatigue or muscle microtrauma.
 * 2. Crucially, warmup sets DO NOT count toward hypertrophy weekly volume landmarks (MV/MEV/MAV/MRV).
 * 3. Primary compound lifts (e.g., Barbell Bench Press, Back Squat, Deadlift, Barbell Row)
 *    utilize a 2-stage ramping warmup:
 *      - Stage 1 (General Ramp): ~50% of working weight for 8 reps (RIR 4+).
 *      - Stage 2 (Neural Potentiation): ~70–75% of working weight for 4 reps (RIR 3).
 * 4. Secondary compound lifts (e.g., Incline DB Press or OHP following Bench Press) utilize
 *    a 1-stage acclimation warmup:
 *      - Stage 1 (Acclimation): ~60% of working weight for 5 reps (RIR 3–4).
 * 5. Weighted calisthenics (e.g. weighted pull-ups or weighted dips with external load):
 *    Warmup set uses bodyweight only (+0 kg external load) for 5 reps.
 * 6. Isolation exercises (e.g., Lateral Raises, Curls, Triceps Pushdowns, Calf Raises, Face Pulls):
 *    0 warmup sets (muscles are already warm from compounds, and zero axial fatigue is generated).
 * 7. Pure bodyweight travel exercises (0 kg external load):
 *    0 warmup sets.
 */

/** The warm-up protocol's numbers (science register `warmup-ramp`). */
export const WARMUP_PROTOCOL = {
  /** First ramp set on a heavy first compound: fraction of working weight × reps. */
  firstRampFraction: 0.5,
  firstRampReps: 8,
  /** Second ramp set on a heavy first compound. */
  secondRampFraction: 0.72,
  secondRampReps: 4,
  /** The single warm-up set on a moderate first compound or a second compound. */
  singleFraction: 0.6,
  singleRepsFirst: 6,
  singleRepsSecond: 5,
  /** At or above this (combined) working weight the first compound gets two ramp sets. */
  heavyKg: 40,
  heavyDumbbellKg: 18,
  /** Below this (combined) working weight there are no warm-up sets. */
  minKg: 25,
  minDumbbellKg: 10,
} as const;

export interface WarmupPrescription {
  count: number;
  sets: Array<{
    weightKg: number;
    reps: number;
    rir: number;
    label: string;
  }>;
  rationale: string;
}

/**
 * Checks if an exercise is an isolation movement (minimal axial strain, single-joint).
 */
export function isIsolationMovement(exercise: {
  pillar?: StrengthPillar;
  isIsolation?: boolean;
  name?: string;
  exerciseId?: string;
}): boolean {
  if (exercise.isIsolation) return true;

  const name = (exercise.name || exercise.exerciseId || '').toLowerCase();
  const isolationKeywords = [
    'raise',
    'fly',
    'flye',
    'curl',
    'pushdown',
    'extension',
    'kickback',
    'calf',
    'crunch',
    'plank',
    'face pull',
    'shrug',
  ];

  return isolationKeywords.some((keyword) => name.includes(keyword));
}

/**
 * Checks if an exercise is a primary or secondary compound movement.
 */
export function isCompoundMovement(exercise: {
  pillar?: StrengthPillar;
  isIsolation?: boolean;
  equipment?: EquipmentType;
  isWeightedCalisthenic?: boolean;
  name?: string;
  exerciseId?: string;
}): boolean {
  return !isIsolationMovement(exercise);
}

/**
 * Rounds weight to implement-specific plate/dumbbell increments.
 */
function roundToImplementIncrement(weightKg: number, equipment: EquipmentType): number {
  if (weightKg <= 0) return 0;
  if (equipment === 'dumbbell') {
    // 1.0 kg per-dumbbell step
    return Math.max(1, Math.round(weightKg));
  }
  // Standard 2.5 kg barbell / machine jumps
  return Math.max(2.5, Math.round(weightKg / 2.5) * 2.5);
}

/**
 * Calculates the exact warmup prescription (loads and reps) for an exercise.
 */
export function calculateWarmupPrescription(
  exercise: {
    pillar?: StrengthPillar;
    equipment?: EquipmentType;
    isIsolation?: boolean;
    isWeightedCalisthenic?: boolean;
    name?: string;
    exerciseId?: string;
  },
  workingWeightKg: number,
  isFirstCompoundForMuscleOrPillar: boolean = false
): WarmupPrescription {
  const equip = exercise.equipment || 'barbell';
  const isPureBw = equip === 'bodyweight' && !exercise.isWeightedCalisthenic;

  // 1. Pure bodyweight exercises with no external load -> 0 warmup sets
  if (isPureBw || workingWeightKg <= 0) {
    if (exercise.isWeightedCalisthenic && workingWeightKg > 0) {
      // Handled below in calisthenics
    } else {
      return {
        count: 0,
        sets: [],
        rationale: 'Bodyweight exercise: go straight to your working sets.',
      };
    }
  }

  // 2. Pure isolation movements -> 0 warmup sets
  if (isIsolationMovement(exercise)) {
    return {
      count: 0,
      sets: [],
      rationale: 'Single-joint exercise: the muscle is already warm from your earlier lifts.',
    };
  }

  // 3. Weighted Calisthenics (e.g. Weighted Pull-Ups, Weighted Dips)
  if (exercise.isWeightedCalisthenic && workingWeightKg > 0) {
    return {
      count: 1,
      sets: [
        {
          weightKg: 0,
          reps: 5,
          rir: 4,
          label: 'Bodyweight warm-up',
        },
      ],
      rationale: 'One set at bodyweight before you add the weight.',
    };
  }

  // 4. Very light external load (< 25 kg on barbell/machine, < 10 kg combined on dumbbell) -> 0 warmup sets
  const isDumbbell = equip === 'dumbbell';
  const combinedWeightKg = toCombinedExternalLoadKg(workingWeightKg, {
    equipment: equip,
    exerciseId: exercise.exerciseId,
    name: exercise.name,
  });
  const step = isDumbbell ? 1.0 : 2.5;
  const minThresholdKg = isDumbbell ? WARMUP_PROTOCOL.minDumbbellKg : WARMUP_PROTOCOL.minKg;
  if (combinedWeightKg < minThresholdKg) {
    return {
      count: 0,
      sets: [],
      rationale: 'Light working weight: no warm-up sets needed.',
    };
  }

  // 5. Primary Compound Movement (First exercise for pillar / muscle group in session)
  if (isFirstCompoundForMuscleOrPillar) {
    const heavyThresholdKg = isDumbbell ? WARMUP_PROTOCOL.heavyDumbbellKg : WARMUP_PROTOCOL.heavyKg;

    if (combinedWeightKg >= heavyThresholdKg) {
      // 2-stage Ramp: 50% and 72% of working load
      let rawW1 = workingWeightKg * WARMUP_PROTOCOL.firstRampFraction;
      if (equip === 'barbell') {
        rawW1 = Math.max(20, rawW1); // At least empty 20kg bar
      }
      const w1 = roundToImplementIncrement(rawW1, equip);

      const rawW2 = workingWeightKg * WARMUP_PROTOCOL.secondRampFraction;
      let w2 = roundToImplementIncrement(rawW2, equip);
      if (w2 <= w1) {
        w2 = w1 + step;
      }
      if (w2 >= workingWeightKg) {
        w2 = Math.max(w1, workingWeightKg - step);
      }

      return {
        count: 2,
        sets: [
          {
            weightKg: w1,
            reps: WARMUP_PROTOCOL.firstRampReps,
            rir: 4,
            label: 'First warm-up (about half your working weight)',
          },
          {
            weightKg: w2,
            reps: WARMUP_PROTOCOL.secondRampReps,
            rir: 3,
            label: 'Second warm-up (about three-quarters)',
          },
        ],
        rationale:
          'First big lift for these muscles: two short warm-up sets build up to your working weight without tiring you.',
      };
    }

    // Moderate compound (between 25kg and 40kg): 1 warmup set at ~60%
    const rawW1 = Math.max(equip === 'barbell' ? 20 : 3, workingWeightKg * WARMUP_PROTOCOL.singleFraction);
    const w1 = roundToImplementIncrement(rawW1, equip);
    return {
      count: 1,
      sets: [
        {
          weightKg: Math.min(w1, workingWeightKg - step),
          reps: WARMUP_PROTOCOL.singleRepsFirst,
          rir: 3,
          label: 'Warm-up (about 60% of your working weight)',
        },
      ],
      rationale: 'First lift for these muscles at a moderate weight: one warm-up set to practise the movement.',
    };
  }

  // 6. Secondary Compound Movement (e.g. Incline DB Press after Bench Press)
  // Muscles are already warm; only motor angle acclimation is needed: 1 warmup set at ~60%
  const rawW = Math.max(isDumbbell ? 4 : 20, workingWeightKg * WARMUP_PROTOCOL.singleFraction);
  const w = roundToImplementIncrement(rawW, equip);
  const finalW = Math.min(w, Math.max(isDumbbell ? 3 : 20, workingWeightKg - step));

  return {
    count: 1,
    sets: [
      {
        weightKg: finalW,
        reps: WARMUP_PROTOCOL.singleRepsSecond,
        rir: 3,
        label: 'Warm-up (about 60% of your working weight)',
      },
    ],
    rationale:
      'These muscles are already warm: one lighter set gets you used to the new angle without tiring you.',
  };
}

/**
 * Builds pre-filled WorkoutSet objects for the calculated warmup prescription.
 */
export function generateWarmupSets(
  exerciseId: string,
  prescription: WarmupPrescription
): WorkoutSet[] {
  if (prescription.count === 0 || prescription.sets.length === 0) {
    return [];
  }

  return prescription.sets.map((item, idx) => ({
    id: `set-warmup-${Date.now()}-${exerciseId}-${idx + 1}`,
    setNumber: idx + 1,
    targetWeightKg: item.weightKg,
    actualWeightKg: item.weightKg,
    targetReps: item.reps,
    actualReps: item.reps,
    targetRir: item.rir,
    actualRir: item.rir,
    completed: false,
    isWarmup: true,
    setType: 'warmup',
  }));
}

/**
 * Helper to determine if an exercise is the first compound lift in a workout
 * for its movement pillar or primary muscle group.
 */
export function isFirstCompoundForPillar(
  currentEx: {
    pillar?: StrengthPillar;
    isIsolation?: boolean;
    name?: string;
    exerciseId?: string;
    equipment?: EquipmentType;
    isWeightedCalisthenic?: boolean;
  },
  currentIndex: number,
  allExercises: Array<{
    pillar?: StrengthPillar;
    isIsolation?: boolean;
    name?: string;
    exerciseId?: string;
    equipment?: EquipmentType;
    isWeightedCalisthenic?: boolean;
  }>
): boolean {
  if (isIsolationMovement(currentEx)) return false;

  const pillar = currentEx.pillar;
  for (let i = 0; i < currentIndex; i++) {
    const prior = allExercises[i];
    if (prior.pillar === pillar && isCompoundMovement(prior)) {
      return false;
    }
  }

  return true;
}

/**
 * Adds appropriate pre-filled warmup sets to an ExerciseSession if it doesn't already have warmup sets.
 */
export function ensureWarmupSetsOnExercise(
  exercise: ExerciseSession,
  isFirstCompound: boolean
): ExerciseSession {
  // If the exercise already has warmup sets, retain them
  const hasExistingWarmups = exercise.sets.some(
    (s) => !isWorkingSet(s)
  );
  if (hasExistingWarmups) {
    return exercise;
  }

  // Find the primary working set weight to anchor the warmup loads
  const firstWorkingSet =
    exercise.sets.find((s) => isWorkingSet(s)) ??
    exercise.sets[0];
  const workingWeightKg =
    firstWorkingSet?.actualWeightKg ?? firstWorkingSet?.targetWeightKg ?? 20;

  const prescription = calculateWarmupPrescription(
    exercise,
    workingWeightKg,
    isFirstCompound
  );

  if (prescription.count === 0) {
    return exercise;
  }

  const warmupSets = generateWarmupSets(exercise.exerciseId, prescription);

  // Preserve working sets with renumbered sequential indices
  const workingSets = exercise.sets
    .filter((s) => isWorkingSet(s))
    .map((s, idx) => ({
      ...s,
      setNumber: idx + 1,
      setType: s.setType || 'working',
    }));

  return {
    ...exercise,
    sets: [...warmupSets, ...workingSets],
  };
}

/**
 * The warm-up sets for an exercise at a given working weight, from the protocol above. Used
 * whenever the working weight is set or changes (plan sessions, swaps, the coach), so warm-ups are
 * always worked out from today's working weight rather than scaled from an old one. Keeps the ids
 * of existing warm-ups (and any already logged), rounds to a loadable weight in the athlete's unit,
 * and never adds more warm-ups than the exercise had when `maxCount` is given.
 */
export function warmupSetsForWorkingWeight(
  exercise: Parameters<typeof calculateWarmupPrescription>[0] & { exerciseId: string },
  workingWeightKg: number,
  isFirstCompound: boolean,
  options: { existing?: WorkoutSet[]; maxCount?: number; snap?: (kg: number) => number } = {}
): WorkoutSet[] {
  const existing = options.existing ?? [];
  const logged = existing.filter((s) => s.completed);
  if (logged.length > 0) return existing;
  const prescription = calculateWarmupPrescription(exercise, workingWeightKg, isFirstCompound);
  const all = generateWarmupSets(exercise.exerciseId, prescription);
  const trimmed = options.maxCount === undefined ? all : options.maxCount <= 0 ? [] : all.slice(-options.maxCount);
  return trimmed.map((s, idx) => {
    const kg = options.snap && s.targetWeightKg > 0 ? options.snap(s.targetWeightKg) : s.targetWeightKg;
    const prior = existing[existing.length - trimmed.length + idx];
    return { ...s, id: prior?.id ?? s.id, targetWeightKg: kg, actualWeightKg: kg };
  });
}

/**
 * One extra warm-up set the athlete adds by hand: the lightest set of the protocol for this
 * working weight, or a set at about 60% when the protocol has none (light or single-joint lifts).
 */
export function extraWarmupSet(
  exercise: Parameters<typeof calculateWarmupPrescription>[0] & { exerciseId: string },
  workingWeightKg: number,
  /** Rounds to a weight the athlete can load in their own unit (as planned warm-ups are). */
  snap: (kg: number) => number = (kg) => kg
): { weightKg: number; reps: number; rir: number } {
  const equip = exercise.equipment || 'barbell';
  if (equip === 'bodyweight' && !exercise.isWeightedCalisthenic) return { weightKg: 0, reps: 6, rir: 3 };
  const first = calculateWarmupPrescription(exercise, workingWeightKg, false).sets[0];
  if (first) return { weightKg: first.weightKg > 0 ? snap(first.weightKg) : first.weightKg, reps: first.reps, rir: first.rir };
  return { weightKg: snap(roundToImplementIncrement(Math.max(equip === 'dumbbell' ? 2 : 20, workingWeightKg * WARMUP_PROTOCOL.singleFraction), equip)), reps: WARMUP_PROTOCOL.singleRepsFirst, rir: 3 };
}
