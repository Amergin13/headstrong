import {
  capAndSnapWeight as capAndSnapEquipmentWeight,
  equivalentWeightForReps,
  evaluateRepRangeDoubleProgression,
  hadQualityEffort,
  isPlausibleHistoricalWorkingWeightKg,
  loadIncrementFor,
  minimumImplementWeightKg,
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
import { isAssistedExercise, isTimedExercise, learnExerciseEnduranceSlope, usesTwoDumbbells } from './e1rm';
import { isMesocycleLoadHoldTransition } from './hypertrophyVolume';
import { isPillarBenchmarkExercise } from './strengthStandards';
import { formatWeight, snapLoadKg, WeightUnit } from '../utils/units';
import { isWorkingSet as isWorking, setWeightKg } from './sets';
import { extraWarmupSet, isFirstCompoundForPillar, warmupSetsForWorkingWeight } from './warmup';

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
      if (
        top <= 0 ||
        !isPlausibleHistoricalWorkingWeightKg(top, {
          equipment: ex.equipment,
          exerciseId: ex.exerciseId,
          name: ex.name,
          pillar: ex.pillar,
          isIsolation: ex.isIsolation,
          isWeightedCalisthenic: ex.isWeightedCalisthenic,
          isAssisted: isAssistedExercise(ex),
          isTimed: isTimedExercise(ex),
        })
      ) {
        continue;
      }
      seen.add(ex.exerciseId);
      const clampedRatio = Math.max(0.25, Math.min(1.5, top / def));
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

  const overall = samples.length > 0 ? median(samples.map((s) => s.ratio)) : null;
  const byPillar: Partial<Record<StrengthPillar, number>> = {};
  const pillars = new Set([...freeWeightSamples, ...fallbackCompoundSamples].map((s) => s.pillar));
  for (const p of pillars) {
    const fw = freeWeightSamples.filter((s) => s.pillar === p).map((s) => s.ratio);
    const fb = fallbackCompoundSamples.filter((s) => s.pillar === p).map((s) => s.ratio);
    const chosen = fw.length > 0 ? fw : fb;
    if (chosen.length > 0) {
      let pRatio = median(chosen);
      // Dampen single-exercise unilateral outliers relative to multi-pillar overall baseline so
      // one generous unilateral lift cannot prescribe a bilateral barbell row heavier than deadlift.
      if (overall !== null && samples.length >= 2) {
        pRatio = Math.max(overall * 0.65, Math.min(overall * 1.35, pRatio));
      }
      byPillar[p] = pRatio;
    }
  }
  return { byPillar, overall };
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
  return capAndSnapEquipmentWeight(ex.equipment, weight, prevWeight, unit, undefined, ex);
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
  if (
    kg <= 0 ||
    !isPlausibleHistoricalWorkingWeightKg(kg, {
      equipment: ex.equipment,
      exerciseId: ex.exerciseId,
      name: ex.name,
      pillar: ex.pillar,
      isIsolation: ex.isIsolation,
      isWeightedCalisthenic: ex.isWeightedCalisthenic,
      isAssisted: isAssistedExercise(ex),
      isTimed: isTimedExercise(ex),
    })
  ) {
    return null;
  }
  const reps = last.actualReps ?? last.targetReps;
  const rir = last.actualRir ?? last.targetRir ?? 3;
  const working = ex.sets.filter(isWorking);
  const newRir = working[working.length - 1]?.targetRir ?? 2;
  const matched = equivalentWeightForReps(kg, reps, rir, ex.minReps, newRir);
  const capped = capAndSnapEquipmentWeight(ex.equipment, matched, kg, unit, undefined, ex);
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
    exerciseId: ex.exerciseId,
    exerciseName: ex.name,
    pillar: ex.pillar,
    isIsolation: ex.isIsolation,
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
  repsBySet: number[] | undefined,
  isFirstCompound: boolean
): ExerciseSession {
  const floorKg =
    isPureBodyweight(ex) || isAssistedExercise(ex) || ex.isWeightedCalisthenic
      ? 0
      : minimumImplementWeightKg(ex, unit);
  const snapped = snapLoadKg(newWorkingKg, unit, ex.equipment, floorKg);
  let workingIndex = 0;

  const workingSets = ex.sets.filter(isWorking).map((s) => {
    if (s.completed) return s;
    const reps = repsBySet?.[workingIndex++];
    return {
      ...s,
      targetWeightKg: snapped,
      actualWeightKg: snapped,
      ...(reps !== undefined ? { targetReps: reps, actualReps: reps, repDisplay: `${reps}` } : {}),
    };
  });
  // Warm-ups are worked out again from the new working weight (warmup.ts), never scaled from the
  // template's: the plan's warm-up count is the most it gets.
  const existingWarmups = ex.sets.filter((s) => !isWorking(s));
  const warmups =
    existingWarmups.length === 0
      ? []
      : warmupSetsForWorkingWeight(ex, snapped, isFirstCompound, {
          existing: existingWarmups,
          maxCount: existingWarmups.length,
          snap: (kg) => snapLoadKg(kg, unit, ex.equipment),
        });

  return {
    ...ex,
    sets: normalizeStraightSetRirs([...warmups, ...workingSets].map((s, idx) => ({ ...s, setNumber: idx + 1 }))),
  };
}

export function personalizeSessionLoads(
  session: WorkoutSession,
  ctx: LoadPersonalizationContext
): WorkoutSession {
  const learned = learnStrengthRatios(ctx.history, ctx.templateDefaultFor);
  const exercises = session.exercises.map((_, exIdx) => loadForExercise(session, exIdx, ctx, learned));
  return { ...session, exercises };
}

/** One exercise's load, by the decision order on the Project page (Training rules). */
function loadForExercise(
  session: WorkoutSession,
  exIdx: number,
  ctx: LoadPersonalizationContext,
  learned: ReturnType<typeof learnStrengthRatios>
): ExerciseSession {
  const ex = session.exercises[exIdx];
  const unit = ctx.unit || 'kg';
  // First workout back after a gap (markFirstWorkoutBack): the same no-increase rule as a low-recovery day.
  const readiness: ReadinessState = ex.firstBackAfterDays !== undefined ? 'Amber Shield' : ctx.readinessState || 'Normal';
  const referenceFactor = EXPERIENCE_FACTORS[ctx.templateReferenceLevel || 'experienced'];
  if (isPureBodyweight(ex)) return ex;
  const firstCompound = isFirstCompoundForPillar(ex, exIdx, session.exercises);
  const apply = (kg: number, repsBySet?: number[]) => applyWeightToExercise(ex, kg, unit, repsBySet, firstCompound);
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
      if (calibrated !== null) return apply(calibrated, ex.sets.filter(isWorking).map(() => ex.minReps));
    }
    if (session.blockPhase === 'realisation' && !previous.isCrossImplementTransfer) {
      const held = lighterWeekWeightKg(previous.session);
      if (held !== null) return apply(held, ex.sets.filter(isWorking).map(() => ex.minReps));
    }
    if (!previous.isCrossImplementTransfer) {
      const learnedSlope = learnExerciseEnduranceSlope(ex.exerciseId, ctx.history);
      const slopeDenom = learnedSlope.isPersonalized ? learnedSlope.denominator : undefined;
      if (hasRepRange(ex)) {
        const next = progressThroughRepRange(ex, previous.session, readiness, unit, slopeDenom);
        if (next) return apply(next.weightKg, next.repsBySet);
      }
      const carried = carryOverWeight(ex, previous.session, readiness, unit);
      if (carried !== null) return apply(carried);
    }
  }

  if (templateWeight <= 0) return ex;
  // Their own program's weight is theirs already, so nothing scales it.
  if (ex.writtenWeightFor === ex.exerciseId) return apply(templateWeight);
  const athleteFactor =
    learned.byPillar[ex.pillar] ??
    learned.overall ??
    getStarterStrengthFactor(ex.pillar, ctx.bodyweightKg, ctx.experienceLevel, ctx.gender);
  return apply((templateWeight / exerciseReferenceFactor) * athleteFactor);
}

/**
 * Which load rule set an exercise's weight today, and why, in one plain sentence. This is the one
 * reason trace: `prescribeExerciseLoad` attaches it to every prescription, and the coach's "why is
 * my weight…" answer reads it, so the numbers and the explanation always come from the same rules.
 */
export type LoadRuleId =
  | 'first_time'
  | 'calibration'
  | 'lighter_week'
  | 'low_recovery_hold'
  | 'low_recovery_lighter'
  | 'first_back'
  | 'range_change'
  | 'top_of_range'
  | 'matched_reps'
  | 'below_range'
  | 'build_reps'
  | 'match_last'
  | 'starting_estimate';

export interface LoadDecision {
  rule: LoadRuleId;
  /** The science register rule behind it (`SCIENCE_RULES` id). */
  scienceRule: string;
  reason: string;
  /** Today's weight against last time's (undefined when there is no last time). */
  change?: 'up' | 'down' | 'same';
}

const LOAD_RULE_SCIENCE: Record<LoadRuleId, string> = {
  first_time: 'progression-personalized-start',
  starting_estimate: 'progression-personalized-start',
  calibration: 'periodisation-calibration',
  lighter_week: 'periodisation-realisation',
  low_recovery_hold: 'recovery-low-day-load',
  low_recovery_lighter: 'recovery-low-day-load',
  first_back: 'periodisation-return-after-gap',
  range_change: 'progression-double',
  top_of_range: 'progression-double',
  matched_reps: 'progression-double',
  below_range: 'progression-double',
  build_reps: 'progression-double',
  match_last: 'progression-double',
};

export function explainExerciseLoad(
  ex: ExerciseSession,
  history: WorkoutSession[],
  readinessState: ReadinessState,
  unit: WeightUnit,
  options: { lighterToday?: boolean; blockPhase?: WorkoutSession['blockPhase'] } = {}
): LoadDecision | null {
  const today = ex.sets.filter(isWorking);
  if (!today.length) return null;
  const todayKg = today[0].targetWeightKg;
  const todayReps = today.map((s) => s.targetReps);
  const load = (kg: number) => (kg <= 0 ? 'bodyweight' : `${formatWeight(kg, unit)}${usesTwoDumbbells(ex) ? ' each' : ''}`);
  let change: LoadDecision['change'];
  const decide = (rule: LoadRuleId, reason: string): LoadDecision => ({ rule, scienceRule: LOAD_RULE_SCIENCE[rule], reason, ...(change ? { change } : {}) });
  const last = findLastCompletedExerciseSession(ex.exerciseId, history);
  if (!last && todayKg <= 0) {
    return decide('first_time', `${ex.name}: first time, at bodyweight. Your first sets set your rep targets.`);
  }
  if (!last && ex.writtenWeightFor === ex.exerciseId) {
    return decide('first_time', `${ex.name}: ${load(todayKg)}, the weight in the program you imported. Your first sets show whether it fits.`);
  }
  if (!last) {
    return decide('first_time', `${ex.name}: first time, so today's ${load(todayKg)} is a starting point worked out from your other lifts. Your first sets show where you really are.`);
  }
  const done = last.session.sets.filter((s) => s.completed && isWorking(s));
  if (!done.length) return null;
  const lastKg = Math.max(...done.map((s) => setWeightKg(s)));
  const lastReps = done.map((s) => s.actualReps ?? s.targetReps);
  change = todayKg > lastKg + 0.01 ? 'up' : todayKg < lastKg - 0.01 ? 'down' : 'same';
  const top = last.session.maxReps;
  const allAtTop =
    done.length === last.session.sets.filter(isWorking).length &&
    done.every((s) => (s.actualReps ?? s.targetReps) >= top && hadQualityEffort(s.actualRir, s.targetRir));
  const repsText = (r: number[]) => r.join(', ');
  if (options.lighterToday) {
    return decide('low_recovery_lighter', `${ex.name}: ${load(todayKg)} today, about 5% lighter because you chose the lighter option on a low-recovery day. Sets and reps stay the same.`);
  }
  if (ex.firstBackAfterDays !== undefined && todayKg <= lastKg + 0.01) {
    return decide('first_back', `${ex.name}: stays at ${load(todayKg)}, the weight you last lifted, with one set fewer. It's your first workout in ${ex.firstBackAfterDays} days, so it restarts comfortably and the program builds on from what you log.`);
  }
  if (readinessState === 'Amber Shield' && todayKg <= lastKg + 0.01) {
    return decide('low_recovery_hold', `${ex.name}: stays at ${load(todayKg)} because your recovery is low today, so nothing goes up. Sets and reps stay as planned.`);
  }
  if (options.blockPhase === 'realisation') {
    return decide('lighter_week', `${ex.name}: ${load(todayKg)}, the same weight as your last normal week. This is the lighter week, so there are about half the sets and the reps sit at the bottom of the range.`);
  }
  if (last.blockPhase === 'calibration' && Math.abs(todayKg - lastKg) > 0.01) {
    return decide('calibration', `${ex.name}: ${load(lastKg)} → ${load(todayKg)}, set from the weight you settled on in your first week, matched to today's reps.`);
  }
  if (todayKg > lastKg + 0.01) {
    if (ex.minReps !== last.session.minReps || ex.maxReps !== last.session.maxReps) {
      return decide('range_change', `${ex.name}: ${load(lastKg)} → ${load(todayKg)} because your rep range changed to ${ex.minReps}–${ex.maxReps}, and the weight was matched to what you lifted.`);
    }
    return allAtTop
      ? decide('top_of_range', `${ex.name}: ${load(lastKg)} → ${load(todayKg)} because every set reached the top of ${top} reps last time (${repsText(lastReps)}). Reps go back to ${ex.minReps} and build up again.`)
      : decide('matched_reps', `${ex.name}: ${load(lastKg)} → ${load(todayKg)}, matched to how many reps you managed last time (${repsText(lastReps)}).`);
  }
  if (todayKg < lastKg - 0.01) {
    if (ex.minReps !== last.session.minReps || ex.maxReps !== last.session.maxReps) {
      return decide('range_change', `${ex.name}: ${load(lastKg)} → ${load(todayKg)} because your rep range changed to ${ex.minReps}–${ex.maxReps}, and the weight was matched to what you lifted.`);
    }
    const lowestLast = Math.min(...lastReps);
    const bestLast = Math.max(...lastReps);
    // "Fell below the range" only when a set really did; otherwise the weight was matched to the reps.
    return bestLast < last.session.minReps
      ? decide('below_range', `${ex.name}: ${load(lastKg)} → ${load(todayKg)} because your best set last time (${bestLast} reps) was under the ${last.session.minReps}–${top} range, so the weight was matched to what you could lift.`)
      : lowestLast < last.session.minReps
        ? decide('below_range', `${ex.name}: ${load(lastKg)} → ${load(todayKg)} because a set fell to ${lowestLast} reps last time (${repsText(lastReps)}), under the ${last.session.minReps}–${top} range, so the weight came down to keep every set in range.`)
        : decide('matched_reps', `${ex.name}: ${load(lastKg)} → ${load(todayKg)}, matched to how many reps you managed last time (${repsText(lastReps)}).`);
  }
  const repsUp = todayReps.some((r, i) => r > (lastReps[i] ?? 0));
  return repsUp
    ? decide('build_reps', `${ex.name}: same ${load(todayKg)}, aiming for ${repsText(todayReps)} reps (last time ${repsText(lastReps)}). The weight goes up once every set reaches ${ex.maxReps}.`)
    : decide('match_last', `${ex.name}: same ${load(todayKg)} and reps as last time, so match them before adding more.`);
}

/**
 * The single entry point for an exercise's load today: the prescribed exercise and the reason trace.
 * `personalizeSessionLoads` runs it for every exercise in a session.
 */
export function prescribeExerciseLoad(
  session: WorkoutSession,
  exIdx: number,
  ctx: LoadPersonalizationContext
): { exercise: ExerciseSession; decision: LoadDecision | null } {
  const exercise = loadForExercise(session, exIdx, ctx, learnStrengthRatios(ctx.history, ctx.templateDefaultFor));
  const decision = explainExerciseLoad(exercise, ctx.history, ctx.readinessState || 'Normal', ctx.unit || 'kg', {
    blockPhase: session.blockPhase,
    lighterToday: session.recoveryModulation?.mode === 'lighter_load',
  });
  return { exercise, decision };
}

/**
 * After the athlete logs a working set, the working sets still to do take what was actually lifted:
 * the same weight and reps (or hold time). Reps in the tank never rise above the logged set's, and a
 * planned last set that was harder (fewer in the tank) stays harder. Nothing is invented here: every
 * number comes from the set the athlete just logged. (Set 1 recalibration is the engine's
 * `recalibrateSetsAfterSet1`; this runs when it does not.)
 */
export function carryLoggedSetForward(sets: WorkoutSet[], completedIndex: number): WorkoutSet[] {
  const source = sets[completedIndex];
  if (!source || !isWorking(source)) return sets;
  const weight = setWeightKg(source);
  const reps = source.actualReps ?? source.targetReps;
  const duration = source.actualDurationSeconds ?? source.targetDurationSeconds;
  const rir = source.actualRir ?? source.targetRir ?? 2;
  return sets.map((st, i) => {
    if (i <= completedIndex || st.completed || !isWorking(st)) return st;
    const keptRir = Math.min(st.targetRir ?? rir, rir);
    return {
      ...st,
      targetWeightKg: weight,
      actualWeightKg: weight,
      targetReps: reps,
      actualReps: reps,
      ...(duration !== undefined ? { targetDurationSeconds: duration, actualDurationSeconds: duration } : {}),
      targetRir: keptRir,
      actualRir: keptRir,
    };
  });
}

/**
 * "Add set": a warm-up is worked out from today's first working weight (`extraWarmupSet`) and goes
 * first, at a weight loadable in the athlete's unit; a working set repeats the last working set's weight and reps (or hold time) at the
 * exercise's usual 2 reps in the tank. Sets are renumbered.
 */
export function addSetToExercise(ex: ExerciseSession, isWarmup: boolean, id: string, unit: WeightUnit): ExerciseSession {
  const working = ex.sets.filter((st) => isWorking(st));
  if (isWarmup) {
    const first = working[0] ?? ex.sets[0];
    const extra = extraWarmupSet(ex, first ? setWeightKg(first) : 0, (kg) => snapLoadKg(kg, unit, ex.equipment));
    const warmup: WorkoutSet = {
      id,
      setNumber: 1,
      targetWeightKg: extra.weightKg,
      actualWeightKg: extra.weightKg,
      targetReps: extra.reps,
      actualReps: extra.reps,
      targetRir: extra.rir,
      actualRir: extra.rir,
      completed: false,
      isWarmup: true,
      setType: 'warmup',
    };
    return { ...ex, sets: [warmup, ...ex.sets].map((st, i) => ({ ...st, setNumber: i + 1 })) };
  }
  const last = working[working.length - 1] ?? ex.sets[ex.sets.length - 1];
  const weight = last ? setWeightKg(last) : 0;
  const timed = isTimedExercise(ex);
  const reps = timed ? 1 : (last?.actualReps ?? last?.targetReps ?? ex.minReps);
  const hold = last?.actualDurationSeconds ?? last?.targetDurationSeconds ?? ex.durationSeconds ?? 45;
  const added: WorkoutSet = {
    id,
    setNumber: ex.sets.length + 1,
    targetWeightKg: weight,
    actualWeightKg: weight,
    targetReps: reps,
    actualReps: reps,
    ...(timed ? { targetDurationSeconds: hold, actualDurationSeconds: hold } : {}),
    targetRir: 2,
    actualRir: 2,
    completed: false,
    setType: 'working',
  };
  return { ...ex, sets: [...ex.sets, added] };
}
