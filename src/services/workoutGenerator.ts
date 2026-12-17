import {
  ExerciseDefinition,
  ExerciseSession,
  HomeEquipmentTag,
  ProgramSplitType,
  ReadinessState,
  TrainingLocation,
  WorkoutSession,
  WorkoutSet,
  GoalPhase,
} from '../engine/types';
import { withPrimaryLiftsFirstSession } from '../engine/exerciseOrder';
import {
  canPerformExerciseInLocation,
  getMovementFamilyLabel,
  getMovementVectorId,
  getRelatedSwapAlternatives,
  findLastCompletedExerciseSession,
  prescribeDoubleProgression,
} from '../engine/progression';
import {
  calculateE1RM,
  calculateHypertrophyBodyweightReps,
  translateWeightBetweenImplements,
} from '../engine/e1rm';
import { getExerciseBiomechanicalMeta } from '../engine/knowledgeGraph';
import { minimumImplementWeightKg, prescribeFatigueAwareSetRirs } from '../engine/progressionRules';
import { blockHoldsLoad, blockPhaseForWeek, blockRepRange, blockRir, blockSetCount } from '../engine/periodization';
import { lighterWeekWeightKg } from '../engine/loadPersonalization';
import { WORKOUT_TEMPLATES_24 } from '../engine/muscleBuildingProgram';
import {
  calculateWarmupPrescription,
  generateWarmupSets,
  isFirstCompoundForPillar,
} from '../engine/warmup';
import { localDateString, daysBetweenLocalDates } from '../utils/date';
import { snapLoadKg } from '../utils/units';
import { SEED_EXERCISES } from './seedData';
import { isWorkingSet, setWeightKg } from '../engine/sets';

export type SplitDayType = 'Push' | 'Pull' | 'Legs' | 'Upper';

const SPLIT_TEMPLATES: Record<
  SplitDayType,
  {
    sessionTitle: string;
    exercises: {
      exerciseId: string;
      defaultWeightKg: number;
      baseSets: number;
      /** Planned rest, where the usual rest would take the workout past an hour (SESSION_LENGTH). */
      restSeconds?: number;
      highVolumeResponder?: boolean;
      notes: string;
    }[];
  }
> = {
  Push: {
    sessionTitle: 'Push Day — Chest, Shoulders & Triceps',
    exercises: [
      {
        exerciseId: 'ex-bench-press',
        defaultWeightKg: 92.5,
        baseSets: 3,
        notes: 'Lower the bar under control for 2 seconds, then press up smoothly.',
      },
      {
        exerciseId: 'ex-ohp',
        defaultWeightKg: 57.5,
        baseSets: 3,
        notes: 'Brace your core and glutes, and press to a full lockout overhead.',
      },
      {
        exerciseId: 'ex-db-bench-press',
        defaultWeightKg: 34,
        baseSets: 3,
        notes: 'Lower the dumbbells to a comfortable stretch at chest level.',
      },
      {
        exerciseId: 'ex-db-lateral-raise',
        defaultWeightKg: 8,
        baseSets: 4,
        highVolumeResponder: true,
        notes: 'Lean forward slightly and lead with your elbows to target the side shoulders.',
      },
      {
        exerciseId: 'ex-tricep-pushdown',
        defaultWeightKg: 32.5,
        baseSets: 3,
        notes: 'Keep your elbows tucked at your sides and lock out fully at the bottom.',
      },
    ],
  },
  Pull: {
    sessionTitle: 'Pull Day — Back, Rear Shoulders & Biceps',
    exercises: [
      {
        exerciseId: 'ex-weighted-pullup',
        defaultWeightKg: 17.5,
        baseSets: 3,
        notes: 'Start from a full hang at the bottom and pull your chest toward the bar.',
      },
      {
        exerciseId: 'ex-barbell-row',
        defaultWeightKg: 77.5,
        baseSets: 3,
        notes: 'Hinge forward with a flat back and drive your elbows back toward your hips.',
      },
      {
        exerciseId: 'ex-face-pull',
        defaultWeightKg: 27.5,
        baseSets: 4,
        highVolumeResponder: true,
        notes: 'Pull the rope toward your forehead with high elbows to work your rear shoulders.',
      },
      {
        exerciseId: 'ex-bicep-curl',
        defaultWeightKg: 12,
        baseSets: 3,
        notes: 'Let your arms stretch fully at the bottom of each rep on the incline bench.',
      },
    ],
  },
  Legs: {
    sessionTitle: 'Leg Day — Quads, Hamstrings & Calves',
    exercises: [
      {
        exerciseId: 'ex-barbell-squat',
        defaultWeightKg: 117.5,
        baseSets: 3,
        notes: 'Brace your core and squat to full depth with knees tracking over your toes.',
      },
      {
        exerciseId: 'ex-rdl',
        defaultWeightKg: 127.5,
        baseSets: 3,
        notes: 'Push your hips back with a flat spine and pause briefly at peak hamstring stretch.',
      },
      {
        exerciseId: 'ex-leg-curl',
        defaultWeightKg: 57.5,
        baseSets: 3,
        notes: 'Control the weight all the way back up for a full hamstring stretch.',
      },
      {
        exerciseId: 'ex-standing-calf-raise',
        defaultWeightKg: 87.5,
        baseSets: 4,
        highVolumeResponder: true,
        notes: 'Pause for 2 seconds in the deep stretch at the bottom of every rep.',
      },
    ],
  },
  Upper: {
    sessionTitle: 'Upper Body — Chest, Back & Shoulders',
    exercises: [
      {
        exerciseId: 'ex-bench-press',
        defaultWeightKg: 87.5,
        baseSets: 3,
        notes: 'Focus on smooth bar speed and steady chest control.',
      },
      {
        exerciseId: 'ex-cable-row',
        defaultWeightKg: 72.5,
        baseSets: 3,
        notes: 'Let your shoulder blades stretch forward slightly, then squeeze them back.',
      },
      {
        exerciseId: 'ex-cable-lateral-raise',
        restSeconds: 75,
        defaultWeightKg: 10,
        baseSets: 4,
        highVolumeResponder: true,
        notes: 'Cross the cable in front of your hip for continuous tension on your side shoulders.',
      },
      {
        exerciseId: 'ex-seated-calf-raise',
        restSeconds: 75,
        defaultWeightKg: 47.5,
        baseSets: 4,
        highVolumeResponder: true,
        notes: 'Pause for 2 seconds at the bottom stretch before pressing all the way up.',
      },
      {
        exerciseId: 'ex-bicep-curl',
        restSeconds: 75,
        defaultWeightKg: 12,
        baseSets: 3,
        notes: 'Turn your palms up as you curl and squeeze at the top.',
      },
    ],
  },
};

/** Exercise IDs in the routine for a split day, in workout order. */
export function getSplitTemplateExerciseIds(split: SplitDayType): string[] {
  return (SPLIT_TEMPLATES[split] || SPLIT_TEMPLATES.Push).exercises.map((e) => e.exerciseId);
}

/**
 * Template working weight for an exercise, expressed for the experienced reference lifter.
 * Split templates are written for that lifter; the 6-week plan is written for an intermediate
 * lifter (factor 0.75), so its weights are scaled up to the same reference.
 */
export function getTemplateDefaultWeight(exerciseId: string): number | undefined {
  const direct = getDirectTemplateDefaultWeight(exerciseId);
  if (direct !== undefined) return direct;

  // Explicit per-exercise catalog baseline takes precedence over cross-exercise borrowing so
  // isolation moves (e.g. Dumbbell Chest Fly = 10 kg, Cable Fly = 25 kg) never inherit compound bench loads.
  const explicitCatalogFallback = CATALOG_FALLBACK_WEIGHTS_KG[exerciseId];
  if (explicitCatalogFallback !== undefined) return explicitCatalogFallback;

  // Not in any template or fallback table: borrow the default of a templated exercise with the same
  // movement & isolation role, converted between implements (same equipment preferred).
  const def = SEED_EXERCISES.find((e) => e.id === exerciseId);
  if (!def || def.equipment === 'bodyweight' || def.isWeightedCalisthenic) return undefined;
  const vector = getMovementVectorId(def);
  const withDefaults = (match: (e: ExerciseDefinition) => boolean) =>
    SEED_EXERCISES.filter(
      (e) =>
        e.id !== exerciseId &&
        e.equipment !== 'bodyweight' &&
        !e.isWeightedCalisthenic &&
        Boolean(e.isIsolation) === Boolean(def.isIsolation) &&
        match(e)
    )
      .map((e) => ({ e, weight: getDirectTemplateDefaultWeight(e.id) }))
      .filter((x): x is { e: ExerciseDefinition; weight: number } => x.weight !== undefined)
      .sort((a, b) => Number(b.e.equipment === def.equipment) - Number(a.e.equipment === def.equipment));
  // Same movement first; otherwise the lightest default for the same pillar on the same implement,
  // so a rare exercise starts conservatively rather than with no weight at all.
  const source =
    withDefaults((e) => getMovementVectorId(e) === vector)[0] ??
    withDefaults((e) => e.pillar === def.pillar && e.equipment === def.equipment).sort((a, b) => a.weight - b.weight)[0];
  if (!source) return undefined;
  const converted = translateWeightBetweenImplements(
    source.weight,
    { ...source.e, exerciseId: source.e.id },
    { ...def, exerciseId: def.id }
  );
  return converted > 0 ? converted : undefined;
}

const CATALOG_FALLBACK_WEIGHTS_KG: Record<string, number> = {
  'ex-db-leg-curl': 14,
  'ex-lying-leg-curl': 42.5,
  'ex-single-leg-curl': 22.5,
  'ex-single-leg-db-rdl': 12,
  'ex-kickstand-db-rdl': 18,
  'ex-kb-rdl': 20,
  'ex-trap-bar-deadlift': 120,
  'ex-sumo-deadlift': 115,
  'ex-deficit-deadlift': 100,
  'ex-rack-pull': 130,
  'ex-good-morning': 55,
  'ex-seated-good-morning': 45,
  'ex-barbell-hip-thrust': 80,
  'ex-machine-hip-thrust': 80,
  'ex-smith-hip-thrust': 75,
  'ex-db-hip-thrust': 30,
  'ex-single-leg-hip-thrust': 20,
  'ex-cable-pull-through': 35,
  'ex-cable-glute-kickback': 15,
  'ex-hip-abduction-machine': 50,
  'ex-hip-adduction-machine': 50,
  'ex-leg-extension': 45,
  'ex-single-leg-extension': 22.5,
  'ex-front-squat': 80,
  'ex-ssb-squat': 87.5,
  'ex-pause-squat': 85,
  'ex-hack-squat': 90,
  'ex-pendulum-squat': 50,
  'ex-belt-squat': 90,
  'ex-smith-squat': 80,
  'ex-db-front-squat': 18,
  'ex-kb-goblet-squat': 24,
  'ex-double-kb-front-squat': 16,
  'ex-sumo-dumbbell-squat': 26,
  'ex-db-walking-lunge': 14,
  'ex-deficit-reverse-lunge': 14,
  'ex-barbell-reverse-lunge': 55,
  'ex-barbell-walking-lunge': 50,
  'ex-db-step-up': 12,
  'ex-leg-press-calf-raise': 90,
  'ex-donkey-calf-raise': 65,
  'ex-incline-barbell-bench': 77.5,
  'ex-close-grip-bench': 82.5,
  'ex-decline-barbell-bench': 92.5,
  'ex-larsen-press': 80,
  'ex-spoto-press': 82.5,
  'ex-swiss-bar-bench': 82.5,
  'ex-db-floor-press': 24,
  'ex-single-arm-db-bench': 24,
  'ex-kb-floor-press': 20,
  'ex-db-fly': 10,
  'ex-incline-db-fly': 10,
  'ex-cable-fly': 25,
  'ex-pec-deck': 45,
  'ex-low-to-high-cable-fly': 20,
  'ex-high-to-low-cable-crossover': 25,
  'ex-pendlay-row': 72.5,
  'ex-t-bar-row': 65,
  'ex-seal-row': 65,
  'ex-meadows-row': 30,
  'ex-helms-db-row': 28,
  'ex-kroc-row': 36,
  'ex-gorilla-kb-row': 24,
  'ex-single-arm-db-row': 34,
  'ex-lat-pulldown': 70,
  'ex-iso-lateral-pulldown': 75,
  'ex-machine-dip': 75,
  'ex-assisted-chinup': 25,
  'ex-assisted-dip': 25,
  'ex-weighted-dip': 15,
  'ex-barbell-shrug': 85,
  'ex-trap-bar-shrug': 90,
  'ex-db-shrug': 28,
  'ex-kelso-db-shrug': 20,
  'ex-straight-arm-pulldown': 27.5,
  'ex-cable-lat-prayer': 27.5,
  'ex-machine-pullover': 50,
  'ex-neutral-grip-pulldown': 55,
  'ex-underhand-lat-pulldown': 55,
  'ex-single-arm-cable-pulldown': 27.5,
  'ex-standing-db-ohp': 18,
  'ex-arnold-press': 14,
  'ex-push-press': 65,
  'ex-z-press': 42.5,
  'ex-landmine-single-arm-press': 25,
  'ex-half-kneeling-landmine-press': 22.5,
  'ex-single-arm-kb-press': 16,
  'ex-double-kb-clean-press': 16,
  'ex-kb-bottoms-up-press': 10,
  'ex-behind-back-cable-lateral': 10,
  'ex-side-lying-lateral-raise': 7,
  'ex-lu-raise': 6,
  'ex-reverse-pec-deck': 35,
  'ex-chest-supported-rear-delt-row': 12,
  'ex-db-skullcrusher': 9,
  'ex-ez-skullcrusher': 27.5,
  'ex-incline-skullcrusher': 25,
  'ex-jm-press': 55,
  'ex-tate-press': 12,
  'ex-single-arm-cable-pushdown': 15,
  'ex-cross-body-cable-tricep': 15,
  'ex-db-tricep-kickback': 8,
  'ex-barbell-curl': 30,
  'ex-ez-bar-curl': 30,
  'ex-ez-preacher-curl': 27.5,
  'ex-machine-preacher-curl': 30,
  'ex-bayesian-cable-curl': 12.5,
  'ex-spider-db-curl': 10,
  'ex-concentration-curl': 12,
  'ex-zottman-curl': 10,
  'ex-cable-hammer-curl': 25,
  'ex-reverse-ez-curl': 22.5,
  'ex-db-wrist-curl': 8,
  'ex-power-clean': 65,
  'ex-hang-power-clean': 62.5,
  'ex-squat-clean': 65,
  'ex-clean-and-jerk': 60,
  'ex-power-snatch': 47.5,
  'ex-hang-power-snatch': 45,
  'ex-barbell-high-pull': 70,
  'ex-db-snatch': 20,
  'ex-single-arm-kb-clean': 20,
  'ex-kb-swing': 24,
  'ex-single-arm-kb-swing': 20,
  'ex-turkish-get-up': 16,
  'ex-pallof-press': 15,
  'ex-cable-woodchop': 17.5,
  'ex-machine-ab-crunch': 40,
  'ex-farmers-walk': 22,
  'ex-suitcase-carry': 22,
  'ex-trap-bar-carry': 90,
  'ex-front-rack-kb-carry': 20,
  'ex-waiter-carry': 16,
  'ex-sled-push': 70,
  'ex-backward-sled-drag': 50,
  'ex-sleeper-external-rotation': 4,
  'ex-kb-halo': 12,
};

function getDirectTemplateDefaultWeight(exerciseId: string): number | undefined {
  for (const tmpl of Object.values(SPLIT_TEMPLATES)) {
    const item = tmpl.exercises.find((e) => e.exerciseId === exerciseId);
    if (item && item.defaultWeightKg > 0) return item.defaultWeightKg;
  }
  for (const w of WORKOUT_TEMPLATES_24) {
    const item = w.exercises.find((e) => e.exerciseId === exerciseId);
    if (item && (item.defaultWeightKg ?? 0) > 0) return (item.defaultWeightKg as number) / 0.75;
  }
  return undefined;
}

export function getNextSplitDay(
  current: string,
  programType: ProgramSplitType = 'ppl_upper'
): SplitDayType {
  let order: SplitDayType[] = ['Push', 'Pull', 'Legs', 'Upper'];

  if (programType === 'ppl') {
    order = ['Push', 'Pull', 'Legs'];
  } else if (programType === 'upper_lower' || programType === 'muscle_building_6wk') {
    order = ['Upper', 'Legs'];
  } else if (programType === 'full_body') {
    order = ['Push', 'Pull', 'Legs'];
  } else {
    order = ['Push', 'Pull', 'Legs', 'Upper'];
  }

  const idx = order.indexOf(current as SplitDayType);
  if (idx === -1) return order[0];
  return order[(idx + 1) % order.length];
}

export function getSplitDaysForProgram(
  programType: ProgramSplitType = 'ppl_upper'
): { id: SplitDayType; label: string; desc: string }[] {
  switch (programType) {
    case 'muscle_building_6wk':
      return [
        { id: 'Upper', label: 'Upper Body', desc: 'Chest, Back, Delts & Arms' },
        { id: 'Legs', label: 'Legs & Abs', desc: '10-set squats & core' },
      ];
    case 'ppl':
      return [
        { id: 'Push', label: 'Push', desc: 'Chest, Shoulders & Triceps' },
        { id: 'Pull', label: 'Pull', desc: 'Back, Rear Delts & Biceps' },
        { id: 'Legs', label: 'Legs', desc: 'Quads, Hamstrings & Calves' },
      ];
    case 'upper_lower':
      return [
        { id: 'Upper', label: 'Upper', desc: 'Chest, Back & Shoulders' },
        { id: 'Legs', label: 'Lower', desc: 'Quads, Hamstrings & Calves' },
      ];
    case 'full_body':
      return [
        { id: 'Push', label: 'Full Body A', desc: 'Squat & Chest Dominant' },
        { id: 'Pull', label: 'Full Body B', desc: 'Hinge & Back Dominant' },
        { id: 'Legs', label: 'Full Body C', desc: 'Unilateral & Posterior Chain' },
      ];
    case 'ppl_upper':
    default:
      return [
        { id: 'Push', label: 'Push', desc: 'Chest, Shoulders & Triceps' },
        { id: 'Pull', label: 'Pull', desc: 'Back, Rear Delts & Biceps' },
        { id: 'Legs', label: 'Legs', desc: 'Quads, Hamstrings & Calves' },
        { id: 'Upper', label: 'Upper', desc: 'Chest, Back & Arms' },
      ];
  }
}

export function getFirstSplitDayForProgram(programType?: ProgramSplitType): SplitDayType {
  switch (programType) {
    case 'upper_lower':
    case 'muscle_building_6wk':
      return 'Upper';
    case 'ppl':
    case 'ppl_upper':
    case 'full_body':
    default:
      return 'Push';
  }
}

export interface ProgramSplitOption {
  id: ProgramSplitType;
  title: string;
  badge: string;
  recommended?: boolean;
  frequency: string;
  rotation: string;
  detail: string;
  firstSession: string;
}

export const PROGRAM_OPTIONS: ProgramSplitOption[] = [
  {
    id: 'ppl_upper',
    title: 'Push / Pull / Legs + Upper (4-Day)',
    badge: 'Recommended for muscle growth',
    recommended: true,
    frequency: '4 sessions per rotation • ~2x/week per muscle',
    rotation: 'Push (Chest/Shoulders) → Pull (Back/Biceps) → Legs → Upper Body',
    detail: 'A proven split for muscle growth: push, pull and legs days plus an upper-body day, without burning out.',
    firstSession: 'Push Day (Chest, Shoulders & Triceps)',
  },
  {
    id: 'ppl',
    title: 'Push / Pull / Legs (3-Day Classic)',
    badge: 'Classic Bodybuilding',
    frequency: '3 sessions per rotation • Dedicated planes',
    rotation: 'Push (Chest/Shoulders/Triceps) → Pull (Back/Biceps) → Legs (Quads/Hamstrings/Calves)',
    detail: 'Dedicated focus per movement plane with maximum joint and nervous system recovery between sessions.',
    firstSession: 'Push Day (Chest, Shoulders & Triceps)',
  },
  {
    id: 'upper_lower',
    title: 'Upper / Lower (4-Day Power & Mass)',
    badge: 'Strength & size',
    frequency: '4 sessions per rotation • Heavy main lifts',
    rotation: 'Upper Body A → Lower Body A → Upper Body B → Lower Body B',
    detail: 'Time-efficient compound split alternating upper body pressing and pulling with heavy squats and hinges.',
    firstSession: 'Upper Body (Chest, Back & Shoulders)',
  },
  {
    id: 'full_body',
    title: 'Full Body (3-Day High Frequency)',
    badge: 'Time Efficient',
    frequency: '3 sessions per rotation • Whole body each time',
    rotation: 'Full Body A → Full Body B → Full Body C',
    detail: 'Trains every major muscle 3 times a week with plenty of rest between sessions. Good for busy lifters.',
    firstSession: 'Full Body A (Squat & Chest)',
  },
];

export interface HypertrophyQueueRecommendation {
  activeSplit: SplitDayType;
  recommendedSplit: SplitDayType;
  nextInQueue: SplitDayType;
  targetMuscles: string;
  requiredRecoveryHours: number;
  hoursSinceLastTargetStimulus: number;
  daysSinceLastWorkoutOverall: number;
  recoveryPercentage: number;
  isSkippedDayAdapted: boolean;
  recoveryBadge: string;
  scienceRationale: string;
}

const SPLIT_RECOVERY_META: Record<
  SplitDayType,
  { targetMuscles: string; recoveryWindowHours: number }
> = {
  Push: {
    targetMuscles: 'Chest, Shoulders & Triceps',
    recoveryWindowHours: 60, // Chest 60h, Triceps 48h, Side Delts 24h (AGENTS.md 4.2)
  },
  Pull: {
    targetMuscles: 'Back, Rear Shoulders & Biceps',
    recoveryWindowHours: 48, // Back/Lats 48h, Rear Delts/Biceps 36h
  },
  Legs: {
    targetMuscles: 'Quads, Hamstrings & Calves',
    recoveryWindowHours: 72, // Hamstrings 72h, Quads 60h, Calves 24h
  },
  Upper: {
    targetMuscles: 'Chest, Back & Shoulders',
    recoveryWindowHours: 48, // Compound upper protein synthesis window 48h
  },
};

/**
 * Determines what the athlete should train next based on an Asynchronous Hypertrophy Queue
 * and muscle-specific recovery windows (24h–72h) rather than rigid calendar days.
 * Handles skipped days automatically without penalty.
 */
export function getHypertrophyQueueRecommendation(
  activeSplitInput: string,
  historicalWorkouts: WorkoutSession[],
  referenceDateStr?: string,
  programType: ProgramSplitType = 'ppl_upper',
  goalPhase: GoalPhase = 'Lean Bulk'
): HypertrophyQueueRecommendation {
  const activeSplit: SplitDayType = (
    ['Push', 'Pull', 'Legs', 'Upper'].includes(activeSplitInput)
      ? activeSplitInput
      : getFirstSplitDayForProgram(programType)
  ) as SplitDayType;

  const completed = [...historicalWorkouts]
    .filter((w) => w.completed)
    .sort((a, b) => b.date.localeCompare(a.date));

  const lastOverall = completed[0];
  const recommendedSplit: SplitDayType = lastOverall
    ? getNextSplitDay(lastOverall.splitDay, programType)
    : getFirstSplitDayForProgram(programType);
  const nextInQueue = getNextSplitDay(activeSplit, programType);

  const meta = SPLIT_RECOVERY_META[activeSplit] || SPLIT_RECOVERY_META.Push;
  const refDate = referenceDateStr
    ? new Date(`${referenceDateStr}T12:00:00Z`)
    : new Date();

  // Whole local days, the same count periodization.daysSinceLastWorkout uses.
  const daysSinceLastWorkoutOverall = lastOverall?.date
    ? Math.max(1, daysBetweenLocalDates(lastOverall.date, referenceDateStr ?? localDateString()))
    : 1;

  const lastSameSplit = completed.find((w) => w.splitDay === activeSplit);
  let hoursSinceLastTargetStimulus = meta.recoveryWindowHours + 12;
  if (lastSameSplit?.date) {
    const sameDate = new Date(`${lastSameSplit.date}T12:00:00Z`);
    const diffHours = Math.round(
      (refDate.getTime() - sameDate.getTime()) / (1000 * 60 * 60)
    );
    hoursSinceLastTargetStimulus = Math.max(24, diffHours);
  }

  const recoveryPercentage = Math.min(
    100,
    Math.round((hoursSinceLastTargetStimulus / meta.recoveryWindowHours) * 100)
  );
  const isSkippedDayAdapted = daysSinceLastWorkoutOverall >= 2;

  const recoveryBadge =
    recoveryPercentage >= 100
      ? `${meta.targetMuscles.split(',')[0]} & Synergists 100% Recovered`
      : `${recoveryPercentage}% Muscle Recovery (${hoursSinceLastTargetStimulus}h / ${meta.recoveryWindowHours}h)`;

  let scienceRationale: string;
  const targetLabel = meta.targetMuscles.toLowerCase();
  const lastSessionName = lastOverall?.splitDay || 'previous';

  const rested = `Up next after ${lastSessionName}: your ${targetLabel} have rested ${hoursSinceLastTargetStimulus}h (about ${meta.recoveryWindowHours}h needed).`;
  const restDays = `Up next after ${daysSinceLastWorkoutOverall} rest days: your ${targetLabel} are recovered.`;
  const opener = !lastOverall ? `First up: your ${targetLabel}.` : isSkippedDayAdapted ? restDays : rested;
  if (goalPhase === 'Cut / Recomp') {
    scienceRationale = `${opener} While cutting, keep the weights heavy to keep your muscle.`;
  } else if (goalPhase === 'Maingain') {
    scienceRationale = `${opener} Keep your form clean and add reps or weight steadily.`;
  } else {
    scienceRationale = `${opener} Eating a little more than you burn helps you add reps and weight.`;
  }

  return {
    activeSplit,
    recommendedSplit,
    nextInQueue,
    targetMuscles: meta.targetMuscles,
    requiredRecoveryHours: meta.recoveryWindowHours,
    hoursSinceLastTargetStimulus,
    daysSinceLastWorkoutOverall,
    recoveryPercentage,
    isSkippedDayAdapted,
    recoveryBadge,
    scienceRationale,
  };
}


/**
 * Adapts an active WorkoutSession to a target TrainingLocation ('gym' | 'home' | 'travel')
 * and available home equipment, substituting exercises within the exact same Biomechanical
 * Movement Family while carrying over longitudinal strength progression.
 */
export function adaptWorkoutSessionToLocation(
  session: WorkoutSession,
  location: TrainingLocation,
  homeEquipment: HomeEquipmentTag[] = ['bench', 'dumbbells', 'trx', 'pullup_bar'],
  exerciseCatalog: ExerciseDefinition[],
  historicalWorkouts: WorkoutSession[] = [],
  readinessState: ReadinessState = 'Normal',
  bodyweightEmaKg: number = 81.5
): WorkoutSession {
  const exMap = new Map(exerciseCatalog.map((e) => [e.id, e]));
  const splitKey = (session.splitDay as SplitDayType) || 'Push';
  const gymTemplate = SPLIT_TEMPLATES[splitKey] || SPLIT_TEMPLATES.Push;
  const isStarted = (ex: ExerciseSession) => ex.sets.some((s) => s.completed);
  // Plan sessions get their weights, reps and warm-ups when they are prepared for the athlete.
  const isPlanSession = session.programWorkoutNumber !== undefined;
  const usedIds = new Set<string>(session.exercises.filter(isStarted).map((ex) => ex.exerciseId));

  const adaptedExercises: ExerciseSession[] = session.exercises.map((ex, idx) => {
    // Logged sets belong to the exercise that was done: never relabel them as another movement.
    if (isStarted(ex)) return ex;

    const currentDef = exMap.get(ex.exerciseId);
    const movementVector = getMovementVectorId(currentDef || ex);
    const familyLabel = getMovementFamilyLabel(currentDef || ex);

    // Determine best candidate ExerciseDefinition for this slot & location
    let targetDef: ExerciseDefinition | undefined = currentDef;

    if (location === 'gym') {
      // If returning to Gym, prefer the canonical Gym template exercise for this slot if same movement family
      const templateItem = gymTemplate.exercises[idx];
      const templateDef = templateItem ? exMap.get(templateItem.exerciseId) : undefined;
      if (templateDef && getMovementVectorId(templateDef) === movementVector && !usedIds.has(templateDef.id)) {
        targetDef = templateDef;
      } else if (!currentDef || !canPerformExerciseInLocation(currentDef, 'gym', homeEquipment) || usedIds.has(currentDef.id)) {
        const gymCandidates = exerciseCatalog.filter(
          (d) =>
            getMovementVectorId(d) === movementVector &&
            canPerformExerciseInLocation(d, 'gym', homeEquipment)
        );
        targetDef = gymCandidates.find((d) => !usedIds.has(d.id)) || gymCandidates[0] || currentDef;
      }
    } else if (location === 'home') {
      const homeCandidates = exerciseCatalog.filter(
        (d) =>
          getMovementVectorId(d) === movementVector &&
          canPerformExerciseInLocation(d, 'home', homeEquipment)
      );
      const hasLoadedSameFamily = homeCandidates.some(
        (d) => (d.requiredHomeEquipment?.length || 0) > 0 && d.equipment !== 'bodyweight' && !usedIds.has(d.id)
      );
      if (hasLoadedSameFamily) {
        // Prefer loaded home equipment (dumbbells / weighted_bodyweight / trx) before pure bodyweight
        const sortedHome = [...homeCandidates].sort((a, b) => {
          const aLoaded = (a.requiredHomeEquipment?.length || 0) > 0 ? 1 : 0;
          const bLoaded = (b.requiredHomeEquipment?.length || 0) > 0 ? 1 : 0;
          return bLoaded - aLoaded;
        });
        targetDef = sortedHome.find((d) => !usedIds.has(d.id)) || sortedHome[0] || currentDef;
      } else {
        // When the same movement family has no loaded home option (e.g., Seated Leg Curl with dumbbells),
        // check related same-muscle loaded options (e.g., Dumbbell Romanian Deadlift) before falling back to BW.
        const relatedLoadedHome = getRelatedSwapAlternatives(
          currentDef || ex,
          exerciseCatalog,
          'home',
          homeEquipment,
          Array.from(usedIds)
        ).filter((d) => d.equipment !== 'bodyweight' || d.isWeightedCalisthenic);
        if (relatedLoadedHome.length > 0) {
          targetDef = relatedLoadedHome[0];
        } else {
          const sortedHome = [...homeCandidates].sort((a, b) => {
            const aLoaded = (a.requiredHomeEquipment?.length || 0) > 0 ? 1 : 0;
            const bLoaded = (b.requiredHomeEquipment?.length || 0) > 0 ? 1 : 0;
            return bLoaded - aLoaded;
          });
          targetDef = sortedHome.find((d) => !usedIds.has(d.id)) || sortedHome[0] || currentDef;
        }
      }
    } else {
      // location === 'travel' — prioritize zero-equipment bodyweight movements first
      const travelCandidates = exerciseCatalog.filter(
        (d) =>
          getMovementVectorId(d) === movementVector &&
          canPerformExerciseInLocation(d, 'travel', homeEquipment)
      );
      const sortedTravel = [...travelCandidates].sort((a, b) => {
        const aPureBw = (!a.requiredHomeEquipment || a.requiredHomeEquipment.length === 0) ? 1 : 0;
        const bPureBw = (!b.requiredHomeEquipment || b.requiredHomeEquipment.length === 0) ? 1 : 0;
        return bPureBw - aPureBw;
      });
      targetDef = sortedTravel.find((d) => !usedIds.has(d.id)) || sortedTravel[0];
      if (!targetDef) {
        // Fallback within pillar if no exact vector match for travel
        const pillarTravelCandidates = exerciseCatalog.filter(
          (d) => d.pillar === ex.pillar && canPerformExerciseInLocation(d, 'travel', homeEquipment)
        );
        targetDef = pillarTravelCandidates.find((d) => !usedIds.has(d.id)) || pillarTravelCandidates[0];
      }
      if (!targetDef) {
        // Absolute fallback: any valid travel exercise in catalog
        const anyTravelCandidates = exerciseCatalog.filter((d) =>
          canPerformExerciseInLocation(d, 'travel', homeEquipment)
        );
        targetDef = anyTravelCandidates.find((d) => !usedIds.has(d.id)) || anyTravelCandidates[0];
      }
    }

    if (!targetDef) {
      return ex;
    }

    usedIds.add(targetDef.id);

    const isPureBw =
      (targetDef.equipment === 'bodyweight' && !targetDef.isWeightedCalisthenic) ||
      location === 'travel';

    // If exercise didn't change, ensure sets match travel bodyweight constraints
    if (targetDef.id === ex.exerciseId) {
      if (isPureBw) {
        return {
          ...ex,
          equipment: 'bodyweight',
          isWeightedCalisthenic: false,
          movementFamily: movementVector,
          movementFamilyLabel: familyLabel,
          sets: ex.sets
            .filter((s) => isWorkingSet(s))
            .map((s, sIdx) => ({
              ...s,
              setNumber: sIdx + 1,
              targetWeightKg: 0,
              actualWeightKg: s.completed ? s.actualWeightKg : 0,
              isWarmup: false,
              setType: 'working',
            })),
        };
      }
      return {
        ...ex,
        movementFamily: movementVector,
        movementFamilyLabel: familyLabel,
      };
    }

    const meta = getExerciseBiomechanicalMeta(targetDef);
    const firstWorkingSet =
      ex.sets.find((s) => isWorkingSet(s)) ?? ex.sets[0];
    const sourceWeight = firstWorkingSet?.actualWeightKg ?? firstWorkingSet?.targetWeightKg ?? 40;

    // A bodyweight move says nothing about what the athlete can lift with weights: the new exercise
    // starts weightless and gets the athlete's starting weight when the session is prepared.
    const sourceIsPureBw = ex.equipment === 'bodyweight' && !ex.isWeightedCalisthenic;
    // In a plan, a move the athlete hasn't done starts from its own default scaled to them, not a
    // number converted from another movement. A source with no weight yet has nothing to convert.
    const startsFromOwnDefault =
      isPlanSession &&
      !isPureBw &&
      !findLastCompletedExerciseSession(targetDef.id, historicalWorkouts) &&
      getTemplateDefaultWeight(targetDef.id) !== undefined;
    const translatedWeight = isPureBw || sourceIsPureBw || startsFromOwnDefault || sourceWeight <= 0
      ? 0
      : translateWeightBetweenImplements(
          sourceWeight,
          {
            equipment: ex.equipment,
            isRdl: ex.isRdl,
            isWeightedCalisthenic: ex.isWeightedCalisthenic,
            exerciseId: ex.exerciseId,
            name: ex.name,
            pillar: ex.pillar,
          },
          {
            equipment: targetDef.equipment,
            isRdl: targetDef.isRdl,
            isWeightedCalisthenic: targetDef.isWeightedCalisthenic,
            exerciseId: targetDef.id,
            name: targetDef.name,
            pillar: targetDef.pillar,
          },
          bodyweightEmaKg
        );

    const candidateSession: ExerciseSession = {
      ...ex,
      exerciseId: targetDef.id,
      name: targetDef.name,
      pillar: targetDef.pillar,
      equipment: isPureBw ? 'bodyweight' : targetDef.equipment,
      isRdl: targetDef.isRdl,
      isWeightedCalisthenic: isPureBw ? false : targetDef.isWeightedCalisthenic,
      isIsolation: meta.isIsolation,
      movementFamily: getMovementVectorId(targetDef),
      movementFamilyLabel: getMovementFamilyLabel(targetDef),
      resistanceProfile: meta.resistanceProfile,
      sfrScore: meta.sfrScore,
      minReps: targetDef.defaultRepRange[0],
      maxReps: targetDef.defaultRepRange[1],
      notes: targetDef.whyItWorks || ex.notes,
      // Unstarted sets carry the load converted to the new implement, not the old exercise's raw number.
      sets: ex.sets.map((s) =>
        s.completed || !isWorkingSet(s)
          ? s
          : { ...s, targetWeightKg: translatedWeight, actualWeightKg: translatedWeight }
      ),
    };

    const prescription = prescribeDoubleProgression(
      candidateSession,
      readinessState,
      historicalWorkouts,
      bodyweightEmaKg
    );

    // Compute source E1RM from ex's working sets to carry over scheduled mechanical tension
    let sourceE1rm = 0;
    for (const s of ex.sets) {
      if (!isWorkingSet(s)) continue;
      const w = setWeightKg(s);
      const r = s.actualReps ?? s.targetReps;
      const rir = s.actualRir ?? s.targetRir ?? 2;
      const e1rm = calculateE1RM(
        w,
        r,
        rir,
        ex.equipment,
        ex.isRdl,
        ex.isWeightedCalisthenic,
        bodyweightEmaKg,
        ex.exerciseId,
        ex.pillar
      );
      if (e1rm > sourceE1rm) sourceE1rm = e1rm;
    }
    const effectiveE1rm = Math.max(sourceE1rm, prescription.canonicalE1rmKg || 0);

    let bwPrescription: ReturnType<typeof calculateHypertrophyBodyweightReps> | undefined;
    if (isPureBw) {
      bwPrescription = calculateHypertrophyBodyweightReps(
        effectiveE1rm,
        bodyweightEmaKg,
        targetDef.id,
        targetDef.pillar,
        targetDef.defaultRepRange[0],
        targetDef.defaultRepRange[1]
      );
    }

    let calibratedSets: WorkoutSet[];
    const workingSetsOnly = candidateSession.sets.filter(
      (s) => isWorkingSet(s)
    );

    if (isPureBw) {
      // Pure bodyweight movements start directly with working sets (0 warmup sets)
      calibratedSets = workingSetsOnly.map((s, workingIdx) => {
        const nextReps = bwPrescription
          ? bwPrescription.targetReps
          : (prescription.nextTargetReps[workingIdx] ?? targetDef.defaultRepRange[0]);
        return {
          ...s,
          setNumber: workingIdx + 1,
          targetWeightKg: 0,
          actualWeightKg: s.completed ? s.actualWeightKg : 0,
          targetReps: nextReps,
          actualReps: s.completed ? s.actualReps : nextReps,
          isWarmup: false,
          setType: 'working',
        };
      });
    } else {
      // Loaded implements: generate appropriate warmup sets
      const isFirstCompound = isFirstCompoundForPillar(
        candidateSession,
        idx,
        session.exercises
      );
      let warmupSets: WorkoutSet[] = [];
      if (!meta.isIsolation && !isPlanSession) {
        const warmupPrescription = calculateWarmupPrescription(
          candidateSession,
          prescription.nextWeightKg,
          isFirstCompound
        );
        warmupSets = generateWarmupSets(candidateSession.exerciseId, warmupPrescription);
      }

      calibratedSets = [
        ...warmupSets,
        ...workingSetsOnly.map((s, workingIdx) => {
          const prescribedReps = prescription.nextTargetReps[workingIdx] ?? targetDef.defaultRepRange[0];
          // A plan's reps were written for the old exercise: keep them inside the new one's range.
          const nextReps = startsFromOwnDefault
            ? targetDef.defaultRepRange[0]
            : isPlanSession
            ? Math.min(targetDef.defaultRepRange[1], Math.max(targetDef.defaultRepRange[0], prescribedReps))
            : prescribedReps;
          const nextWeight = startsFromOwnDefault ? 0 : prescription.nextWeightKg;
          return {
            ...s,
            setNumber: workingIdx + 1,
            targetWeightKg: nextWeight,
            actualWeightKg: s.completed ? s.actualWeightKg : nextWeight,
            targetReps: nextReps,
            actualReps: s.completed ? s.actualReps : nextReps,
          };
        }),
      ];
    }

    const calibratedNotes = isPureBw && bwPrescription
      ? `${bwPrescription.explanation}${bwPrescription.tempoCue ? ` (${bwPrescription.tempoCue})` : ''}`
      : isPureBw && prescription.reason
      ? prescription.reason
      : candidateSession.notes;

    return {
      ...candidateSession,
      notes: calibratedNotes,
      sets: calibratedSets,
    };
  });

  return {
    ...session,
    location,
    exercises: adaptedExercises,
  };
}

/**
 * Generates an evidence-based workout session dynamically calibrated to:
 * 1. The athlete's historical Double Progression performance for each lift
 * 2. The current block week (engine/periodization.ts BLOCK_WEEKS: accumulation, intensification, realisation)
 * 3. Morning Pixel Watch Readiness state (Primed / Normal / Amber Shield)
 * 4. Active Training Location ('gym' | 'home' | 'travel') & Equipment Profile
 */
export function generateSmartWorkoutSession(
  splitDay: SplitDayType,
  historicalWorkouts: WorkoutSession[],
  exerciseCatalog: ExerciseDefinition[],
  readinessState: ReadinessState = 'Normal',
  mesocycleWeek: number = 3,
  location: TrainingLocation = 'gym',
  homeEquipment: HomeEquipmentTag[] = ['bench', 'dumbbells', 'trx', 'pullup_bar'],
  goalPhase: GoalPhase = 'Lean Bulk',
  bodyweightEmaKg: number = 81.5,
  scheduledWeekLocations?: Record<number, TrainingLocation>,
  includeWarmups: boolean = true
): WorkoutSession {
  const template = SPLIT_TEMPLATES[splitDay] || SPLIT_TEMPLATES.Push;
  const exMap = new Map(exerciseCatalog.map((e) => [e.id, e]));
  const todayStr = localDateString();

  // Sets, reps in reserve, rep ranges and load rule for the week all come from the shared block.
  // Low recovery holds load without altering sets, reps, or target RIR (scienceRegistry `recovery-low-day-load`).
  const weekRir = blockRir(mesocycleWeek, goalPhase);
  const baseRir = weekRir.maxRir;
  const finalSetRir = weekRir.finalRir;
  const holdLoad = blockHoldsLoad(mesocycleWeek);

  const exercises: ExerciseSession[] = template.exercises.map((item, exIdx) => {
    const def = exMap.get(item.exerciseId);
    const pureBodyweight = def?.equipment === 'bodyweight' && !def?.isWeightedCalisthenic;
    const libraryRange: [number, number] = [def?.defaultRepRange[0] ?? 8, def?.defaultRepRange[1] ?? 12];
    // Intensification and realisation take ~2 reps off loaded exercises; bodyweight moves keep their range.
    const [minReps, maxReps] = pureBodyweight ? libraryRange : blockRepRange(libraryRange, mesocycleWeek);
    const meta = def
      ? getExerciseBiomechanicalMeta(def)
      : {
          isIsolation: false,
          resistanceProfile: 'mid' as const,
          sfrScore: 8.0,
        };

    // Working sets for the week (shared block); small, fast-recovering muscles get the goal's extra set at the peak.
    const targetSetCount = blockSetCount(item.baseSets, mesocycleWeek, {
      smallMuscle: Boolean(item.highVolumeResponder) || meta.isIsolation,
      goalPhase,
    });

    // Prescribe physiologically descending (non-increasing) RIR across fixed-load straight sets
    const straightSetRirs = prescribeFatigueAwareSetRirs(targetSetCount, finalSetRir, {
      maxRir: Math.max(baseRir, finalSetRir),
    });

    // Seed dummy session to query historical Double Progression
    const seedSets: WorkoutSet[] = Array.from({ length: targetSetCount }, (_, sIdx) => ({
      id: `set-${Date.now()}-${exIdx}-${sIdx}`,
      setNumber: sIdx + 1,
      targetWeightKg: item.defaultWeightKg,
      targetReps: minReps,
      targetRir: straightSetRirs[sIdx] ?? finalSetRir,
      completed: false,
      setType: 'working',
    }));

    const seedSession: ExerciseSession = {
      id: `active-ex-${exIdx + 1}-${Date.now()}`,
      exerciseId: item.exerciseId,
      name: def?.name || item.exerciseId,
      pillar: def?.pillar || 'Horizontal Push',
      equipment: def?.equipment || 'barbell',
      isRdl: def?.isRdl,
      isWeightedCalisthenic: def?.isWeightedCalisthenic,
      isIsolation: meta.isIsolation,
      movementFamily: def ? getMovementVectorId(def) : undefined,
      movementFamilyLabel: def ? getMovementFamilyLabel(def) : undefined,
      resistanceProfile: meta.resistanceProfile,
      sfrScore: meta.sfrScore,
      minReps,
      maxReps,
      // Controlled 2-second lowering on every lift (matches the coaching cues); powers the tempo guide.
      tempo: '2010',
      ...(item.restSeconds ? { restSeconds: item.restSeconds } : {}),
      notes:
        goalPhase === 'Cut / Recomp'
          ? `${item.notes} • While cutting, keep the weights heavy to keep your muscle.`
          : item.notes,
      sets: seedSets,
    };

    const prescription = prescribeDoubleProgression(
      seedSession,
      readinessState,
      historicalWorkouts,
      bodyweightEmaKg,
      goalPhase
    );

    // Realisation (deload): same weights as the last normal week (sets are cut, not load).
    const lastNormal = holdLoad ? findLastCompletedExerciseSession(item.exerciseId, historicalWorkouts) : null;
    const heldWeight = lastNormal && !lastNormal.isCrossImplementTransfer ? lighterWeekWeightKg(lastNormal.session) : null;
    const baseWorkingWeight = heldWeight ?? (prescription.nextWeightKg || item.defaultWeightKg);
    const isPureBw = pureBodyweight;
    const floorKg =
      isPureBw || def?.isAssisted || def?.isWeightedCalisthenic
        ? 0
        : minimumImplementWeightKg(seedSession, 'kg');
    const prescribedWeight = isPureBw
      ? 0
      : baseWorkingWeight > 0
      ? snapLoadKg(baseWorkingWeight, 'kg', def?.equipment, floorKg) || baseWorkingWeight
      : 0;

    const calibratedSets: WorkoutSet[] = seedSets.map((s, idx) => ({
      ...s,
      targetWeightKg: prescribedWeight,
      actualWeightKg: prescribedWeight,
      targetReps: holdLoad ? minReps : prescription.nextTargetReps[idx] ?? minReps,
      actualReps: holdLoad ? minReps : prescription.nextTargetReps[idx] ?? minReps,
      targetRir: straightSetRirs[idx] ?? finalSetRir,
    }));

    let warmupSets: WorkoutSet[] = [];
    // Realisation keeps the same weights, so it keeps the warm-ups too.
    if (includeWarmups && !seedSession.isIsolation) {
      const isFirstCompound = isFirstCompoundForPillar(
        seedSession,
        exIdx,
        template.exercises.map((t) => {
          const d = exMap.get(t.exerciseId);
          return {
            pillar: d?.pillar || 'Horizontal Push',
            isIsolation: d ? getExerciseBiomechanicalMeta(d).isIsolation : false,
            equipment: d?.equipment,
            isWeightedCalisthenic: d?.isWeightedCalisthenic,
            name: d?.name,
            exerciseId: t.exerciseId,
          };
        })
      );

      const warmupPrescription = calculateWarmupPrescription(
        seedSession,
        prescribedWeight,
        isFirstCompound
      );
      warmupSets = generateWarmupSets(seedSession.exerciseId, warmupPrescription);
    }

    return {
      ...seedSession,
      sets: [...warmupSets, ...calibratedSets],
    };
  });

  const baseSession: WorkoutSession = {
    id: `active-workout-${splitDay.toLowerCase()}-${Date.now()}`,
    date: todayStr,
    name: template.sessionTitle,
    splitDay,
    completed: false,
    readinessState,
    readinessZScore: readinessState === 'Primed' ? 1.15 : readinessState === 'Amber Shield' ? -1.1 : 0.25,
    location: 'gym',
    exercises,
    blockPhase: blockPhaseForWeek(mesocycleWeek),
  };

  const effectiveLocation =
    scheduledWeekLocations && scheduledWeekLocations[mesocycleWeek]
      ? scheduledWeekLocations[mesocycleWeek]
      : location;

  if (effectiveLocation !== 'gym') {
    return withPrimaryLiftsFirstSession(
      adaptWorkoutSessionToLocation(
        baseSession,
        effectiveLocation,
        homeEquipment,
        exerciseCatalog,
        historicalWorkouts,
        readinessState,
        bodyweightEmaKg
      ),
      exerciseCatalog
    );
  }

  return withPrimaryLiftsFirstSession(baseSession, exerciseCatalog);
}
