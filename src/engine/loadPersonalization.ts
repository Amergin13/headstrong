import {
  PROGRESSION_RULES,
  capAndSnapWeight as capAndSnapEquipmentWeight,
  equivalentWeightForReps,
  evaluateRepRangeDoubleProgression,
  hadQualityEffort,
  loadIncrementFor,
  normalizeStraightSetRirs,
} from './progressionRules';
import {
  ExerciseSession,
  ExperienceLevel,
  Gender,
  ReadinessState,
  StrengthPillar,
  WorkoutSession,
  WorkoutSet,
} from './types';
import { findLastCompletedExerciseSession } from './progression';
import { isAssistedExercise, learnExerciseEnduranceSlope } from './e1rm';
import { isMesocycleLoadHoldTransition } from './hypertrophyVolume';
import { isPillarBenchmarkExercise } from './strengthStandards';
import { snapLoadKg, WeightUnit } from '../utils/units';
import { isWorkingSet as isWorking, setWeightKg } from './sets';

/**
 * Personalizes the working weights of a generated session so they reflect the athlete, not
 * the template's reference lifter.
 *
 * 1. Same exercise done before → carry the last real working weight forward, adjusted for the
 *    new rep target (Epley) and stepped up when every set hit its target last time.
 * 2. Never done before → scale the template weight by what the athlete has actually lifted
 *    relative to the templates on other exercises (same movement pillar first, then overall).
 * 3. No history at all → scale by onboarding calibration (experience, bodyweight, sex).
 */

/** Template weights were written for an experienced ~80 kg male lifter. */
const REFERENCE_BODYWEIGHT_KG = 80;

const EXPERIENCE_FACTORS: Record<ExperienceLevel, number> = {
  new: 0.5,
  intermediate: 0.75,
  experienced: 1.0,
};

const UPPER_BODY_PILLARS: StrengthPillar[] = [
  'Horizontal Push',
  'Vertical Push',
  'Horizontal Pull',
  'Vertical Pull',
];

export interface LoadPersonalizationContext {
  history: WorkoutSession[];
  bodyweightKg: number;
  gender?: Gender;
  experienceLevel?: ExperienceLevel;
  readinessState?: ReadinessState;
  unit?: WeightUnit;
  /**
   * Template default working weight for an exercise, expressed for the experienced reference
   * lifter (used to learn the athlete's strength ratio across exercises).
   */
  templateDefaultFor: (exerciseId: string) => number | undefined;
  /** The experience level the session's template weights already assume. */
  templateReferenceLevel?: ExperienceLevel;
  /**
   * When true, exercises with exact history are re-prescribed here (the generator ignored history).
   * When false, exercises with any history are left as the generator prescribed them.
   */
  carryOverExactHistory?: boolean;
}

function isPureBodyweight(ex: ExerciseSession): boolean {
  return ex.equipment === 'bodyweight' && !ex.isWeightedCalisthenic;
}

/** Calibration factor from onboarding answers, relative to the experienced reference lifter. */
export function getStarterStrengthFactor(
  pillar: StrengthPillar | undefined,
  bodyweightKg: number,
  experienceLevel: ExperienceLevel = 'intermediate',
  gender: Gender = 'male'
): number {
  const experience = EXPERIENCE_FACTORS[experienceLevel] ?? 0.75;
  // Strength scales with roughly bodyweight^(2/3) (allometric scaling).
  const bwFactor = Math.max(0.7, Math.min(1.3, Math.pow(Math.max(40, bodyweightKg) / REFERENCE_BODYWEIGHT_KG, 0.67)));
  const isUpper = pillar ? UPPER_BODY_PILLARS.includes(pillar) : false;
  const sexFactor = gender === 'female' ? (isUpper ? 0.6 : 0.75) : 1;
  return experience * bwFactor * sexFactor;
}

/**
 * Learns how the athlete compares to template weights from exercises they have logged.
 * Returns a ratio per pillar plus an overall median, or nulls when there is no usable history.
 */
export function learnStrengthRatios(
  history: WorkoutSession[],
  templateDefaultFor: (exerciseId: string) => number | undefined
): { byPillar: Partial<Record<StrengthPillar, number>>; overall: number | null } {
  const freeWeightSamples: { pillar: StrengthPillar; ratio: number }[] = [];
  const fallbackCompoundSamples: { pillar: StrengthPillar; ratio: number }[] = [];
  const seen = new Set<string>();
  const ordered = history
    .filter((w) => w.completed)
    .sort((a, b) => (b.completedAt || b.date).localeCompare(a.completedAt || a.date));

  for (const w of ordered) {
    for (const ex of w.exercises) {
      if (seen.has(ex.exerciseId) || isPureBodyweight(ex) || isAssistedExercise(ex)) continue;
      // Exclude core & isolation lifts (e.g. 82 kg cable rope crunch or 59 kg tricep pushdown)
      // whose variable pulley stacks otherwise pollute compound pressing/pulling pillar ratios.
      if (ex.isIsolation || !isPillarBenchmarkExercise(ex)) continue;
      const def = templateDefaultFor(ex.exerciseId);
      if (!def || def <= 0) continue;
      const done = ex.sets.filter((s) => s.completed && isWorking(s));
      if (done.length === 0) continue;
      const top = Math.max(...done.map((s) => setWeightKg(s)));
      if (top <= 0) continue;
      seen.add(ex.exerciseId);
      const clampedRatio = Math.max(0.25, Math.min(1.75, top / def));
      if (ex.equipment === 'barbell' || ex.equipment === 'dumbbell') {
        freeWeightSamples.push({ pillar: ex.pillar, ratio: clampedRatio });
      } else {
        fallbackCompoundSamples.push({ pillar: ex.pillar, ratio: clampedRatio });
      }
    }
  }

  // Prefer standardized barbell & dumbbell compound benchmarks; fall back to compound machines/cables
  // only when the athlete has no barbell/dumbbell history for a pillar.
  const samples = freeWeightSamples.length > 0 ? freeWeightSamples : fallbackCompoundSamples;

  const median = (vals: number[]) => {
    const sorted = [...vals].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  };

  const byPillar: Partial<Record<StrengthPillar, number>> = {};
  const pillars = new Set([...freeWeightSamples, ...fallbackCompoundSamples].map((s) => s.pillar));
  for (const p of pillars) {
    const fw = freeWeightSamples.filter((s) => s.pillar === p).map((s) => s.ratio);
    const fb = fallbackCompoundSamples.filter((s) => s.pillar === p).map((s) => s.ratio);
    const chosen = fw.length > 0 ? fw : fb;
    if (chosen.length > 0) byPillar[p] = median(chosen);
  }
  return { byPillar, overall: samples.length > 0 ? median(samples.map((s) => s.ratio)) : null };
}

function loadIncrementKg(ex: ExerciseSession, unit: WeightUnit): number {
  return loadIncrementFor(ex.equipment, unit);
}

/** Carry-over weight for an exercise the athlete has done before (exact same exercise only). */
function carryOverWeight(
  ex: ExerciseSession,
  previous: ExerciseSession,
  readinessState: ReadinessState,
  unit: WeightUnit
): number | null {
  const done = previous.sets.filter((s) => s.completed && isWorking(s));
  if (done.length === 0) return null;

  // Use the heaviest completed working set as the anchor.
  const anchor = done.reduce((best, s) =>
    (setWeightKg(s)) > (setWeightKg(best)) ? s : best
  );
  const prevWeight = setWeightKg(anchor);
  if (prevWeight <= 0) return null;
  const prevReps = anchor.actualReps ?? anchor.targetReps;
  const prevRir = anchor.actualRir ?? anchor.targetRir ?? 2;

  const workingSets = ex.sets.filter(isWorking);
  const firstWorking = workingSets[0];
  const peakWorking = workingSets[workingSets.length - 1] ?? firstWorking;
  const newReps = firstWorking?.targetReps ?? prevReps;
  const newRir = peakWorking?.targetRir ?? prevRir;

  let weight = equivalentWeightForReps(prevWeight, prevReps, prevRir, newReps, newRir);

  // Double progression (knowledge graph `sp-double-progression`): this path is for a fixed rep
  // target, which is the top of the range. Every prescribed set reaching it with quality reps → one load step.
  // Missed reps or ground-out sets → the weight that matches what was actually lifted (no increase).
  const prevWorkingSets = previous.sets.filter(isWorking);
  const prescribedCount = prevWorkingSets.length;
  const targetCount = workingSets.length;
  const sourceTargetRir = prevWorkingSets[prevWorkingSets.length - 1]?.targetRir;
  const holdForMesocycleStepUp = isMesocycleLoadHoldTransition({
    sourceTargetRir,
    targetRir: peakWorking?.targetRir,
    sourcePrescribedSetCount: prescribedCount,
    targetSetCount: targetCount,
  });
  const hitAllTargets =
    done.length >= prescribedCount &&
    done.every(
      (s) => (s.actualReps ?? s.targetReps) >= s.targetReps && hadQualityEffort(s.actualRir, s.targetRir)
    );
  if (hitAllTargets && !holdForMesocycleStepUp && readinessState !== 'Amber Shield' && newReps >= prevReps) {
    weight = Math.max(weight, prevWeight) + loadIncrementKg(ex, unit);
  } else if (holdForMesocycleStepUp || readinessState === 'Amber Shield' || newReps >= prevReps) {
    // Low recovery, mesocycle set+RIR step-up, or the same/higher rep target: never heavier than last time.
    weight = Math.min(weight, prevWeight);
  }
  return capAndSnapEquipmentWeight(ex.equipment, weight, prevWeight, unit);
}

/**
 * The weight a calibration session points to (science register `periodisation-calibration`): the
 * last completed working set, the one the athlete settled on, converted with Epley to the new
 * session's bottom rep target and reps in reserve, then rounded to real plates (never more than the
 * usual jump cap above that set).
 */
export function calibratedWeightKg(
  ex: ExerciseSession,
  previous: ExerciseSession,
  unit: WeightUnit,
  readinessState: ReadinessState = 'Normal'
): number | null {
  const done = previous.sets.filter((s) => s.completed && isWorking(s));
  const last = done[done.length - 1];
  if (!last) return null;
  const kg = setWeightKg(last);
  if (kg <= 0) return null;
  const reps = last.actualReps ?? last.targetReps;
  const rir = last.actualRir ?? last.targetRir ?? 3;
  const working = ex.sets.filter(isWorking);
  const newRir = working[working.length - 1]?.targetRir ?? 2;
  const matched = equivalentWeightForReps(kg, reps, rir, ex.minReps, newRir);
  const capped = capAndSnapEquipmentWeight(ex.equipment, matched, kg, unit);
  // Low recovery never raises the weight, calibrated or not.
  return readinessState === 'Amber Shield' ? Math.min(capped, kg) : capped;
}

/**
 * A realisation (deload) week keeps the weights from the last normal week: the heaviest completed
 * working set there (Bell et al., 2023: deload by cutting sets, not load). Reps go to the bottom of
 * the range and effort is easy, so the week sheds fatigue without losing strength.
 */
export function lighterWeekWeightKg(previous: ExerciseSession): number | null {
  const done = previous.sets.filter((s) => s.completed && isWorking(s));
  if (done.length === 0) return null;
  const kg = Math.max(...done.map((s) => setWeightKg(s)));
  return kg > 0 ? kg : null;
}

/** True when the exercise works in a rep range (e.g. "6-8" or "6-10"), not a fixed target. */
function hasRepRange(ex: ExerciseSession): boolean {
  return (ex.repTargetType === undefined || ex.repTargetType === 'reps') && ex.minReps < ex.maxReps;
}

/**
 * Double progression through a rep range (knowledge graph `sp-double-progression`), delegating to the
 * single shared evaluator in `progressionRules.ts`.
 */
function progressThroughRepRange(
  ex: ExerciseSession,
  previous: ExerciseSession,
  readinessState: ReadinessState,
  unit: WeightUnit,
  epleyDenominator?: number
): { weightKg: number; repsBySet: number[] } | null {
  const done = previous.sets.filter((s) => s.completed && isWorking(s));
  if (done.length === 0) return null;
  const weightOf = (s: WorkoutSet) => setWeightKg(s);
  const prevWeight = Math.max(...done.map(weightOf));
  if (prevWeight <= 0) return null;

  const targetWorkingSets = ex.sets.filter(isWorking);
  const prevWorkingSets = previous.sets.filter(isWorking);
  const peakTargetWorking = targetWorkingSets[targetWorkingSets.length - 1];
  const peakPrevWorking = prevWorkingSets[prevWorkingSets.length - 1];
  const result = evaluateRepRangeDoubleProgression({
    completedWorkingSets: done,
    sourcePrescribedSetCount: prevWorkingSets.length,
    targetSetCount: targetWorkingSets.length,
    minReps: ex.minReps,
    maxReps: ex.maxReps,
    sourceMinReps: previous.minReps,
    sourceMaxReps: previous.maxReps,
    sourceTargetRir: peakPrevWorking?.targetRir,
    targetRir: peakTargetWorking?.targetRir,
    currentWeightKg: prevWeight,
    equipment: ex.equipment,
    readinessState,
    unit,
    isPureBodyweight: isPureBodyweight(ex),
    isAssisted: isAssistedExercise(ex),
    epleyDenominator,
  });

  return {
    weightKg: result.nextWeightKg,
    repsBySet: result.nextRepsBySet,
  };
}

function applyWeightToExercise(
  ex: ExerciseSession,
  newWorkingKg: number,
  unit: WeightUnit,
  repsBySet?: number[]
): ExerciseSession {
  const working = ex.sets.find(isWorking);
  const oldWorking = working?.targetWeightKg ?? 0;
  const snapped = snapLoadKg(newWorkingKg, unit, ex.equipment);
  const ratio = oldWorking > 0 ? snapped / oldWorking : 1;
  let workingIndex = 0;

  const updatedSets = ex.sets.map((s) => {
    if (s.completed) return s;
    if (isWorking(s)) {
      const reps = repsBySet?.[workingIndex++];
      return {
        ...s,
        targetWeightKg: snapped,
        actualWeightKg: snapped,
        ...(reps !== undefined ? { targetReps: reps, actualReps: reps, repDisplay: `${reps}` } : {}),
      };
    }
    // Warm-ups scale with the new working weight.
    const warm = s.targetWeightKg > 0 ? snapLoadKg(s.targetWeightKg * ratio, unit, ex.equipment) : 0;
    return { ...s, targetWeightKg: warm, actualWeightKg: warm };
  });

  return {
    ...ex,
    sets: normalizeStraightSetRirs(updatedSets),
  };
}

export function personalizeSessionLoads(
  session: WorkoutSession,
  ctx: LoadPersonalizationContext
): WorkoutSession {
  const unit = ctx.unit || 'kg';
  const readiness = ctx.readinessState || 'Normal';
  const referenceFactor = EXPERIENCE_FACTORS[ctx.templateReferenceLevel || 'experienced'];
  const learned = learnStrengthRatios(ctx.history, ctx.templateDefaultFor);

  const exercises = session.exercises.map((ex) => {
    if (isPureBodyweight(ex)) return ex;
    const working = ex.sets.find(isWorking);
    const sessionWeight = working?.targetWeightKg ?? 0;
    // A loaded exercise with no weight (e.g. swapped in from a bodyweight move) starts from its
    // known default, which is stated at the experienced reference level.
    const fallbackDefault = sessionWeight > 0 || ex.isWeightedCalisthenic ? undefined : ctx.templateDefaultFor(ex.exerciseId);
    const templateWeight = sessionWeight > 0 ? sessionWeight : fallbackDefault ?? 0;
    const exerciseReferenceFactor = fallbackDefault !== undefined ? EXPERIENCE_FACTORS.experienced : referenceFactor;
    if (templateWeight <= 0 && !ex.isWeightedCalisthenic) return ex;
    // Never rewrite an exercise the athlete has already started logging.
    if (ex.sets.some((s) => s.completed)) return ex;

    const previous = findLastCompletedExerciseSession(ex.exerciseId, ctx.history, ex);
    if (previous) {
      if (!ctx.carryOverExactHistory) return ex;
      // Calibration (a new lifter's first week): the last set they settled on sets the weight,
      // converted to this session's target reps and reps in reserve.
      if (previous.blockPhase === 'calibration' && !previous.isCrossImplementTransfer && !isAssistedExercise(ex)) {
        const calibrated = calibratedWeightKg(ex, previous.session, unit, readiness);
        if (calibrated !== null) return applyWeightToExercise(ex, calibrated, unit, ex.sets.filter(isWorking).map(() => ex.minReps));
      }
      if (session.blockPhase === 'realisation' && !previous.isCrossImplementTransfer) {
        const held = lighterWeekWeightKg(previous.session);
        if (held !== null) return applyWeightToExercise(ex, held, unit, ex.sets.filter(isWorking).map(() => ex.minReps));
      }
      if (!previous.isCrossImplementTransfer) {
        const learnedSlope = learnExerciseEnduranceSlope(ex.exerciseId, ctx.history);
        const slopeDenom = learnedSlope.isPersonalized ? learnedSlope.denominator : undefined;
        if (hasRepRange(ex)) {
          const next = progressThroughRepRange(ex, previous.session, readiness, unit, slopeDenom);
          if (next) return applyWeightToExercise(ex, next.weightKg, unit, next.repsBySet);
        }
        const carried = carryOverWeight(ex, previous.session, readiness, unit);
        if (carried !== null) return applyWeightToExercise(ex, carried, unit);
      }
    }

    if (templateWeight <= 0) return ex;
    const athleteFactor =
      learned.byPillar[ex.pillar] ??
      learned.overall ??
      getStarterStrengthFactor(ex.pillar, ctx.bodyweightKg, ctx.experienceLevel, ctx.gender);
    return applyWeightToExercise(ex, (templateWeight / exerciseReferenceFactor) * athleteFactor, unit);
  });

  return { ...session, exercises };
}
