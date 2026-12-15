/**
 * Single-source Exercise Swap Recommendation Engine.
 *
 * Ranks eligible replacement exercises for both ExerciseSwapModal and the AI Coach's
 * swap_exercise tool using biomechanical pattern continuity, muscle & stretch-profile match,
 * equipment/location fit, the athlete's own logged history, recovery readiness (Amber Shield),
 * and saved injury/preference contraindications—returning one clear Recommended Swap with
 * athlete-readable logic plus the remaining ranked alternatives for progressive disclosure.
 */
import { plainMuscleName } from '../engine/recovery';
import {
  AthleteMemoryFact,
  EnvironmentOverlay,
  ExerciseDefinition,
  ExerciseProgressionState,
  ExerciseSession,
  GoalPhase,
  HomeEquipmentTag,
  MovementPlaneAngle,
  ReadinessState,
  TrainingLocation,
  WorkoutSession,
} from '../engine/types';
import {
  createOverlayForTrainingLocation,
  deriveIsolatedProgressionStateFromHistory,
  evaluateSingleExerciseContinuitySwap,
  resolveMovementPattern,
  resolveSlotForOverlay,
  toBarbellEquivalentAnchorE1rm,
} from '../engine/continuityEngine';

export type SingleExerciseContinuitySwapResult = ReturnType<typeof evaluateSingleExerciseContinuitySwap>;
import { calculateE1RM, epleyOneRepMax, isTimedExercise, isUnilateralExercise, minimumImplementWeightKg, usesTwoDumbbells } from '../engine/e1rm';
import { getExerciseBiomechanicalMeta } from '../engine/knowledgeGraph';
import {
  canPerformExerciseInLocation,
  getMovementFamilyLabel,
  getMovementVectorId,
  getRelatedSwapAlternatives,
  prescribeExerciseSwap,
  SwapPrescription,
} from '../engine/progression';
import { deriveContraindicationEdges } from './coachContextEnvelope';
import { WeightUnit } from '../utils/units';
import { isWorkingSet } from '../engine/sets';

export interface RankedSwapCandidate {
  exercise: ExerciseDefinition;
  /** False when exact same biomechanical movement family; true when related pattern hitting the same muscle. */
  isRelatedPattern: boolean;
  score: number;
  /** True when blocked by an injury/contraindication athlete memory. */
  isContraindicated: boolean;
  /** True when flagged as a preference/caution edge. */
  isCaution: boolean;
  /** Human reason if flagged as contraindicated or caution. */
  cautionReason?: string;
  /** Concise headline tag for the recommended swap card (e.g. "Recommended swap", "Recovery-friendly pick"). */
  badgeLabel: string;
  /** Optional secondary pill tag (e.g. "From your history", "Different gear"). */
  highlightTag?: string;
  /** 2–3 concrete, plain-English bullet reasons explaining WHY this replacement was recommended. */
  reasons: string[];
  /** Single-paragraph summary joining the core logic for compact cards or coach replies. */
  whyRecommended: string;
  prescription: SwapPrescription;
  continuity: SingleExerciseContinuitySwapResult;
}

export interface SwapRecommendationResult {
  recommended: RankedSwapCandidate | null;
  /** Remaining eligible options sorted by score (safe options first, contraindicated last). */
  otherOptions: RankedSwapCandidate[];
  /** All ranked candidates (`recommended` first, followed by `otherOptions`). */
  allRanked: RankedSwapCandidate[];
}

export interface RankSwapRecommendationsParams {
  currentExercise: ExerciseSession;
  exerciseCatalog: ExerciseDefinition[];
  bodyweightEmaKg: number;
  location?: TrainingLocation;
  homeEquipment?: HomeEquipmentTag[];
  workouts?: WorkoutSession[];
  activeOverlay?: EnvironmentOverlay | null;
  storedProgressionStates?: Record<string, ExerciseProgressionState>;
  athleteMemories?: AthleteMemoryFact[];
  readinessState?: ReadinessState;
  goalPhase?: GoalPhase;
  unit?: WeightUnit;
  excludeExerciseIds?: string[];
  resolveFallbackWeight?: (def: ExerciseDefinition) => number | undefined;
}

const EQUIP_PHRASE: Record<ExerciseDefinition['equipment'], string> = {
  barbell: 'a barbell',
  dumbbell: 'dumbbells',
  cable: 'cables',
  machine: 'a machine',
  bodyweight: 'bodyweight',
  weighted_bodyweight: 'weighted bodyweight',
};

function describeImplementPhrase(ex: {
  equipment: ExerciseDefinition['equipment'];
  implementLabel?: string;
}): string {
  const lbl = ex.implementLabel?.toLowerCase();
  if (lbl) {
    if (lbl === 'kettlebell') return 'a kettlebell';
    if (lbl === 'double kettlebells') return 'kettlebells';
    if (lbl === 'trap bar') return 'a trap bar';
    if (lbl === 'safety squat bar') return 'a safety squat bar';
    if (lbl === 'swiss bar') return 'a neutral-grip swiss bar';
    if (lbl === 'ez-bar') return 'an EZ-bar';
    if (lbl === 'landmine') return 'a landmine';
    if (lbl === 'smith machine') return 'a Smith machine';
    if (lbl === 'rings') return 'gymnastic rings';
    if (lbl === 'trx') return 'a suspension trainer';
    if (lbl === 'resistance bands') return 'resistance bands';
    if (lbl === 'sled') return 'a sled';
    if (lbl === 'erg') return 'an erg';
    if (lbl === 'medicine ball') return 'a medicine ball';
    if (lbl === 'plyo box') return 'a plyo box';
  }
  return EQUIP_PHRASE[ex.equipment];
}

const RESISTANCE_PHRASE: Record<'lengthened' | 'mid' | 'shortened', string> = {
  lengthened: 'the most work in the stretch',
  mid: 'even work through the range',
  shortened: 'the most work at the squeeze',
};

const PREFERRED_BIOMECHANICAL_SWAPS: Record<string, string[]> = {
  'ex-bench-press': ['ex-flat-db-press', 'ex-db-bench-press', 'ex-machine-chest-press', 'ex-swiss-bar-bench'],
  'ex-incline-barbell-bench': ['ex-db-bench-press', 'ex-plate-incline-press', 'ex-smith-incline-press'],
  'ex-close-grip-bench': ['ex-swiss-bar-bench', 'ex-jm-press', 'ex-db-floor-press'],
  'ex-decline-barbell-bench': ['ex-decline-machine-press', 'ex-weighted-dip', 'ex-flat-db-press'],
  'ex-guillotine-press': ['ex-db-bench-press', 'ex-flat-db-press', 'ex-machine-chest-press'],
  'ex-db-bench-press': ['ex-incline-barbell-bench', 'ex-plate-incline-press', 'ex-flat-db-press'],
  'ex-flat-db-press': ['ex-bench-press', 'ex-machine-chest-press', 'ex-db-bench-press'],
  'ex-db-fly': ['ex-cable-fly', 'ex-pec-deck', 'ex-incline-db-fly'],
  'ex-cable-fly': ['ex-pec-deck', 'ex-db-fly', 'ex-low-to-high-cable-fly'],
  'ex-pec-deck': ['ex-cable-fly', 'ex-db-fly', 'ex-incline-db-fly'],
  'ex-barbell-squat': ['ex-leg-press', 'ex-bulgarian-split-squat', 'ex-hack-squat', 'ex-db-front-squat'],
  'ex-front-squat': ['ex-hack-squat', 'ex-pendulum-squat', 'ex-ssb-squat', 'ex-db-front-squat'],
  'ex-ssb-squat': ['ex-front-squat', 'ex-hack-squat', 'ex-leg-press'],
  'ex-hack-squat': ['ex-pendulum-squat', 'ex-leg-press', 'ex-front-squat'],
  'ex-pendulum-squat': ['ex-hack-squat', 'ex-leg-press', 'ex-belt-squat'],
  'ex-leg-press': ['ex-hack-squat', 'ex-barbell-squat', 'ex-bulgarian-split-squat', 'ex-db-front-squat'],
  'ex-deadlift': ['ex-trap-bar-deadlift', 'ex-rdl', 'ex-sumo-deadlift', 'ex-db-rdl'],
  'ex-trap-bar-deadlift': ['ex-deadlift', 'ex-rdl', 'ex-db-rdl'],
  'ex-sumo-deadlift': ['ex-trap-bar-deadlift', 'ex-deadlift', 'ex-rdl'],
  'ex-rdl': ['ex-db-rdl', 'ex-good-morning', 'ex-45-back-extension', 'ex-deadlift'],
  'ex-hip-thrust': ['ex-machine-hip-thrust', 'ex-smith-hip-thrust', 'ex-db-hip-thrust'],
  'ex-ohp': ['ex-db-shoulder-press', 'ex-standing-db-ohp', 'ex-machine-shoulder-press', 'ex-arnold-press'],
  'ex-db-shoulder-press': ['ex-machine-shoulder-press', 'ex-ohp', 'ex-arnold-press'],
  'ex-barbell-row': ['ex-chest-supported-db-row', 'ex-t-bar-row', 'ex-cable-row', 'ex-single-arm-db-row'],
  'ex-pendlay-row': ['ex-barbell-row', 'ex-t-bar-row', 'ex-seal-row'],
  'ex-cable-row': ['ex-chest-supported-tbar-row', 'ex-chest-supported-db-row', 'ex-barbell-row'],
  'ex-chinup': ['ex-lat-pulldown', 'ex-neutral-grip-pulldown', 'ex-neutral-grip-pullup'],
  'ex-weighted-pullup': ['ex-lat-pulldown', 'ex-neutral-grip-pulldown', 'ex-pronated-pullup', 'ex-chinup'],
  'ex-lat-pulldown': ['ex-neutral-grip-pulldown', 'ex-iso-lateral-pulldown', 'ex-chinup'],
  'ex-straight-arm-pulldown': ['ex-cable-lat-prayer', 'ex-machine-pullover', 'ex-db-pullover'],
  'ex-leg-curl': ['ex-single-leg-curl', 'ex-lying-leg-curl', 'ex-db-leg-curl', 'ex-db-rdl'],
  'ex-lying-leg-curl': ['ex-leg-curl', 'ex-db-leg-curl', 'ex-stability-ball-leg-curl'],
  'ex-standing-calf-raise': ['ex-leg-press-calf-raise', 'ex-donkey-calf-raise', 'ex-db-calf-raise'],
  'ex-seated-calf-raise': ['ex-standing-calf-raise', 'ex-leg-press-calf-raise'],
  'ex-kneeling-overhead-tricep-ext': ['ex-overhead-db-extension', 'ex-incline-skullcrusher', 'ex-cross-body-cable-tricep'],
  'ex-tricep-pushdown': ['ex-single-arm-cable-pushdown', 'ex-cross-body-cable-tricep', 'ex-kneeling-overhead-tricep-ext'],
  'ex-bicep-curl': ['ex-bayesian-cable-curl', 'ex-ez-preacher-curl', 'ex-cable-curl'],
  'ex-bayesian-cable-curl': ['ex-bicep-curl', 'ex-ez-preacher-curl', 'ex-machine-preacher-curl'],
  'ex-cable-lateral-raise': ['ex-behind-back-cable-lateral', 'ex-side-lying-lateral-raise', 'ex-machine-lateral-raise'],
  'ex-db-lateral-raise': ['ex-cable-lateral-raise', 'ex-machine-lateral-raise', 'ex-seated-lateral-raise'],
  'ex-power-clean': ['ex-hang-power-clean', 'ex-barbell-high-pull', 'ex-trap-bar-deadlift'],
  'ex-kb-swing': ['ex-single-arm-kb-swing', 'ex-db-snatch', 'ex-broad-jump'],
};

/**
 * Resolves regional pressing/pulling joint plane so clavicular (incline), sternal (flat),
 * costal (decline), and vertical (overhead) hypertrophy vectors match like-for-like.
 */
export function resolvePlaneAngle(ex: {
  id?: string;
  exerciseId?: string;
  name?: string;
  planeAngle?: MovementPlaneAngle;
  pillar?: string;
}): MovementPlaneAngle {
  if (ex.planeAngle) return ex.planeAngle;
  const s = `${ex.exerciseId || ex.id || ''} ${ex.name || ''}`.toLowerCase();
  if (/(incline|low[- ]to[- ]high|guillotine|landmine|viking|db-bench-press)/.test(s)) {
    return 'incline';
  }
  if (/(decline|high[- ]to[- ]low|\bdip\b)/.test(s)) {
    return 'decline';
  }
  if (/(ohp|overhead|shoulder[- ]press|arnold|push[- ]press|z[- ]press|pike[- ]pushup|handstand|bottoms[- ]up)/.test(s)) {
    return 'overhead';
  }
  if (
    /(flat|ex-bench-press|barbell bench press|larsen|spoto|floor[- ]press|swiss[- ]bar[- ]bench|smith[- ]bench|machine[- ]chest[- ]press|cable[- ]chest[- ]press|pec[- ]deck|ex-db-fly|ex-cable-fly|ex-pushup|wide[- ]pushup|deficit[- ]pushup|archer[- ]pushup|trx[- ]pushup|ring[- ]pressup)/.test(
      s
    )
  ) {
    return 'flat';
  }
  return 'neutral';
}

function isJointSparingVariation(def: ExerciseDefinition): boolean {
  const s = `${def.id} ${def.name} ${def.implementLabel || ''}`.toLowerCase();
  return /(neutral[- ]grip|hammer|swiss|football|trap[- ]bar|hex[- ]bar|landmine|chest[- ]supported|seal[- ]row|helms|belt[- ]squat|safety[- ]squat|\bssb\b|floor[- ]press|cable)/.test(
    s
  );
}

function lowercaseMuscle(muscle: string): string {
  return muscle.toLowerCase();
}

function formatMuscleList(primary: string, secondaries: string[]): string {
  const all = [lowercaseMuscle(primary), ...secondaries.slice(0, 2).map(lowercaseMuscle)];
  if (all.length === 1) return all[0];
  if (all.length === 2) return `${all[0]} and ${all[1]}`;
  return `${all.slice(0, -1).join(', ')}, and ${all[all.length - 1]}`;
}

function buildRecommendationReasons(params: {
  currentExercise: ExerciseSession;
  currentDef?: ExerciseDefinition;
  candidate: ExerciseDefinition;
  isRelatedPattern: boolean;
  prescription: SwapPrescription;
  continuity: SingleExerciseContinuitySwapResult;
  location: TrainingLocation;
  readinessState: ReadinessState;
  currentMeta: ReturnType<typeof getExerciseBiomechanicalMeta> | null;
  candMeta: ReturnType<typeof getExerciseBiomechanicalMeta>;
  sidesteppedContraindication: boolean;
  isContraindicated: boolean;
  cautionReason?: string;
  isBestBodyweightTier: boolean;
}): {
  badgeLabel: string;
  highlightTag?: string;
  reasons: string[];
  whyRecommended: string;
} {
  const {
    currentExercise,
    currentDef,
    candidate,
    isRelatedPattern,
    prescription,
    continuity,
    location,
    readinessState,
    currentMeta,
    candMeta,
    sidesteppedContraindication,
    isContraindicated,
    cautionReason,
    isBestBodyweightTier,
  } = params;

  const familyLabel = getMovementFamilyLabel(currentDef || currentExercise).toLowerCase();
  const primaryMuscle = lowercaseMuscle(candidate.primaryMuscle);
  const musclePhrase = formatMuscleList(candidate.primaryMuscle, candidate.secondaryMuscles ?? []);

  const sameProfile = currentMeta && currentMeta.resistanceProfile === candMeta.resistanceProfile;
  const sourcePlane = resolvePlaneAngle(currentDef || currentExercise);
  const candPlane = resolvePlaneAngle(candidate);
  const candEquipPhrase = describeImplementPhrase(candidate);
  const curEquipPhrase = describeImplementPhrase(currentDef || currentExercise);
  const diffEquip =
    candidate.equipment !== currentExercise.equipment ||
    (candidate.implementLabel && candidate.implementLabel !== currentDef?.implementLabel);
  const hasOwnHistory =
    prescription.usedOwnHistory || continuity.prescription.calibrationSource === 'OWN_HISTORY';
  const isEffortMachine =
    !prescription.isTimed &&
    continuity.prescription.calibrationSource === 'EFFORT_ONLY' &&
    continuity.targetMetadata.equipmentClass === 'VARIABLE_MACHINE_OR_CABLE';
  const isAnchorEstimate =
    !prescription.isTimed &&
    continuity.prescription.calibrationSource === 'ANCHOR_PRIOR' &&
    continuity.targetMetadata.equipmentClass === 'STANDARDIZED_FREE_WEIGHT';
  const isPureBw = prescription.isPureBodyweight;
  const lowerAxial = currentMeta != null && candMeta.axialLoadIndex < currentMeta.axialLoadIndex - 0.15;
  const highStability = candMeta.stability === 'high';
  const recoveryFriendly = readinessState === 'Amber Shield' && (highStability || lowerAxial);

  const reasons: string[] = [];

  // 1. Biomechanical & equipment fit
  const planeQualifier =
    sourcePlane === candPlane && (sourcePlane === 'incline' || sourcePlane === 'decline')
      ? `${sourcePlane} `
      : '';
  if (isRelatedPattern) {
    reasons.push(
      `Targets your ${primaryMuscle} through a closely related pattern using ${candEquipPhrase}.`
    );
  } else if (location === 'travel') {
    reasons.push(
      `Keeps your ${familyLabel} work on ${musclePhrase} with no equipment.`
    );
  } else if (diffEquip && candEquipPhrase !== curEquipPhrase) {
    const profileNote = sameProfile
      ? ` while keeping ${RESISTANCE_PHRASE[candMeta.resistanceProfile]}`
      : '';
    reasons.push(
      `Matches your ${planeQualifier}${familyLabel} pattern using ${candEquipPhrase} instead of ${curEquipPhrase}${profileNote}.`
    );
  } else {
    reasons.push(
      `Matches your ${planeQualifier}${familyLabel} pattern on ${musclePhrase} with ${RESISTANCE_PHRASE[candMeta.resistanceProfile]}.`
    );
  }

  // 2. Load calibration / strength matching
  if (prescription.isTimed) {
    reasons.push(
      `Targets a ${prescription.targetDurationSeconds ?? 45}s controlled hold to match this slot's isometric work.`
    );
  } else if (hasOwnHistory) {
    reasons.push(
      'Uses your logged history on this movement so your working load and reps carry straight over.'
    );
  } else if (isPureBw && isBestBodyweightTier && continuity.prescription.setupLabel) {
    reasons.push(
      `Set up to match your strength (${continuity.prescription.setupLabel}) so your sets stay in a muscle-building rep range.`
    );
  } else if (isEffortMachine) {
    reasons.push(
      'Pick a moderate pin weight on Set 1—Sets 2 and 3 calibrate automatically from your effort.'
    );
  } else if (isAnchorEstimate) {
    reasons.push(
      'Starting load is estimated from your current lift, a little lighter to be safe, and dials in automatically after Set 1.'
    );
  }

  // 3. Recovery, safety, or stability advantage
  if (isContraindicated && cautionReason) {
    reasons.push(`Heads up: matches a flagged note (${cautionReason}).`);
  } else if (sidesteppedContraindication) {
    reasons.push("Avoids the exercise you asked to avoid. It only matches the muscle trained; I can't say what is safe for an injury.");
  } else if (recoveryFriendly) {
    reasons.push(
      'More stable and less tiring, which suits a low-recovery day.'
    );
  } else if (highStability && currentMeta && currentMeta.stability !== 'high') {
    reasons.push(
      'Higher external stability lets you focus output on the target muscle with less joint fatigue.'
    );
  } else if (lowerAxial && !candMeta.isIsolation) {
    reasons.push('Less load on your spine and less tiring overall, while still working the target muscle hard.');
  } else if (candMeta.resistanceProfile === 'lengthened' && !sameProfile && !isRelatedPattern) {
    reasons.push('Works the muscle hard in the stretched position, which helps it grow.');
  }

  // Pick a calm, truthful headline badge and optional secondary highlight tag
  const badgeLabel = recoveryFriendly
    ? 'Recovery-friendly pick'
    : sidesteppedContraindication
    ? 'Avoids your flagged exercise'
    : 'Recommended swap';

  const highlightTag = hasOwnHistory
    ? 'From your history'
    : location === 'travel'
    ? 'Strength-matched'
    : recoveryFriendly
    ? 'Lower fatigue'
    : diffEquip
    ? `Uses ${candEquipPhrase.replace(/^(a|an) /, '')}`
    : undefined;

  const trimmedReasons = reasons.slice(0, 3);
  return {
    badgeLabel,
    highlightTag,
    reasons: trimmedReasons,
    whyRecommended: trimmedReasons.join(' '),
  };
}

/**
 * Evaluates and ranks every valid replacement exercise for `currentExercise` in `location`,
 * returning a clear top `recommended` swap with concrete coaching logic plus `otherOptions`.
 */
/** Kit that can be taken or missing for a session: an equipment type, a bench, the incline bench or a rack. */
export type SessionKit = 'barbell' | 'dumbbell' | 'cable' | 'machine' | 'bench' | 'incline_bench' | 'rack';

/**
 * Whether an exercise needs a piece of kit, so "the incline bench is taken" rules out every swap that
 * needs it, not only exercises of one equipment type.
 */
export function exerciseUsesKit(
  ex: { name: string; equipment: string; requiredHomeEquipment?: readonly string[] },
  kit: SessionKit
): boolean {
  const name = ex.name.toLowerCase();
  switch (kit) {
    case 'incline_bench':
      return /\bincline\b/.test(name);
    case 'bench':
      return /\b(bench|incline|decline|guillotine|skull ?crusher|lying)\b/.test(name) || Boolean(ex.requiredHomeEquipment?.includes('bench'));
    case 'rack':
      return ex.equipment === 'barbell' && /\b(squat|bench press|overhead press|ohp|military press|rack)\b/.test(name);
    default:
      return ex.equipment === kit;
  }
}

export function rankSwapRecommendations(
  params: RankSwapRecommendationsParams
): SwapRecommendationResult {
  const {
    currentExercise,
    exerciseCatalog,
    bodyweightEmaKg,
    location = 'gym',
    homeEquipment = ['bench', 'dumbbells', 'trx', 'pullup_bar'],
    workouts = [],
    activeOverlay = null,
    storedProgressionStates,
    athleteMemories = [],
    readinessState = 'Normal',
    goalPhase = 'Lean Bulk',
    unit = 'kg',
    excludeExerciseIds = [],
    resolveFallbackWeight,
  } = params;

  const currentDef = exerciseCatalog.find((e) => e.id === currentExercise.exerciseId);
  const targetVectorId = getMovementVectorId(currentDef || currentExercise);
  const currentMeta = currentDef ? getExerciseBiomechanicalMeta(currentDef) : null;
  const excludedSet = new Set<string>([currentExercise.exerciseId, ...excludeExerciseIds]);

  const sameFamily = exerciseCatalog.filter((ex) => {
    if (excludedSet.has(ex.id)) return false;
    if (getMovementVectorId(ex) !== targetVectorId) return false;
    return canPerformExerciseInLocation(ex, location, homeEquipment);
  });

  const related = getRelatedSwapAlternatives(
    currentDef || currentExercise,
    exerciseCatalog,
    location,
    homeEquipment,
    [...excludedSet, ...sameFamily.map((a) => a.id)]
  );

  const pool: Array<{ exercise: ExerciseDefinition; isRelatedPattern: boolean }> = [
    ...sameFamily.map((exercise) => ({ exercise, isRelatedPattern: false })),
    ...related.map((exercise) => ({ exercise, isRelatedPattern: true })),
  ];

  if (pool.length === 0) {
    return { recommended: null, otherOptions: [], allRanked: [] };
  }

  // Derive injury / contraindication / preference edges from athlete memories
  const edges = deriveContraindicationEdges(athleteMemories, exerciseCatalog);
  const avoidEdgeById = new Map<string, string>();
  const cautionEdgeById = new Map<string, string>();
  for (const edge of edges) {
    if (edge.severity === 'avoid') {
      avoidEdgeById.set(edge.to_exercise_id, edge.reason);
    } else if (!avoidEdgeById.has(edge.to_exercise_id)) {
      cautionEdgeById.set(edge.to_exercise_id, edge.reason);
    }
  }
  const currentIsFlagged =
    avoidEdgeById.has(currentExercise.exerciseId) || cautionEdgeById.has(currentExercise.exerciseId);

  // Determine the Continuity Engine's ideal preferred substitute for the selected location
  // (e.g., Flat DB Press for BB Bench at Home, or leverage-matched Feet-Elevated Push-Up in Travel)
  let continuityPreferredId: string | null = null;
  if (currentDef && location !== 'gym') {
    const locationOverlay =
      activeOverlay &&
      ((location === 'travel' && activeOverlay.activeProfileType === 'BODYWEIGHT') ||
        (location === 'home' && activeOverlay.activeProfileType !== 'BODYWEIGHT'))
        ? activeOverlay
        : createOverlayForTrainingLocation(location, homeEquipment);
    const anchorState = deriveIsolatedProgressionStateFromHistory(
      currentDef.id,
      workouts,
      storedProgressionStates,
      bodyweightEmaKg
    );
    const resolved = resolveSlotForOverlay({
      slot: {
        slotId: currentExercise.slotId ?? currentExercise.orderCode ?? currentExercise.id,
        programId: 'swap',
        workoutDayId: 'Swap',
        movementPattern: resolveMovementPattern(currentDef),
        anchorExerciseId: currentDef.id,
        targetSets: Math.max(1, currentExercise.sets.filter((s) => isWorkingSet(s)).length),
        targetRepMin: currentExercise.minReps || currentDef.defaultRepRange[0],
        targetRepMax: currentExercise.maxReps || currentDef.defaultRepRange[1],
        targetRirInitial: 2,
        restSeconds: currentExercise.restSeconds ?? 120,
      },
      overlay: locationOverlay,
      exerciseCatalog,
      anchorE1rmKg: toBarbellEquivalentAnchorE1rm(anchorState, currentDef),
      userBodyweightKg: bodyweightEmaKg,
    });
    if (resolved.wasSwapped) {
      continuityPreferredId = resolved.exerciseDef.id;
    }
  }

  const ranked: RankedSwapCandidate[] = pool.map(({ exercise: cand, isRelatedPattern }) => {
    const candMeta = getExerciseBiomechanicalMeta(cand);
    const prescription = prescribeExerciseSwap({
      sourceExercise: currentExercise,
      targetDef: cand,
      workouts,
      readinessState,
      goalPhase,
      bodyweightEmaKg,
      location,
      unit,
      fallbackTargetWeightKg: resolveFallbackWeight?.(cand),
    });
    const continuity = evaluateSingleExerciseContinuitySwap({
      currentExercise,
      replacementDef: cand,
      historicalWorkouts: workouts,
      exerciseCatalog,
      storedProgressionStates,
      activeOverlay,
      userBodyweightKg: bodyweightEmaKg,
      unit,
    });

    const isContraindicated = avoidEdgeById.has(cand.id);
    const isCaution = !isContraindicated && cautionEdgeById.has(cand.id);
    const cautionReason = avoidEdgeById.get(cand.id) ?? cautionEdgeById.get(cand.id);
    const sidesteppedContraindication = currentIsFlagged && !isContraindicated && !isCaution;

    let score = 0;

    // 1. Safety / contraindication guardrail (highest weight)
    if (isContraindicated) score -= 1000;
    else if (isCaution) score -= 35;
    if (sidesteppedContraindication) {
      score += 20;
      if (isJointSparingVariation(cand)) score += 8;
    }

    // 1b. Swap fit rules (swapMovementFitIssues): never add spinal load, change muscle or add a joint by default.
    if (currentDef) {
      for (const issue of swapMovementFitIssues(currentDef, cand, location, homeEquipment)) {
        if (issue.code === 'more_spinal_load') score -= issue.severity === 'block' ? 80 : 30;
        else if (issue.code === 'different_muscle') score -= issue.severity === 'block' ? 40 : 10;
        else if (issue.code === 'muscle_secondary_only') score -= 20;
        else if (issue.code === 'adds_joint') score -= 12;
      }
    }

    // 2. Movement family & muscle continuity
    score += isRelatedPattern ? 8 : 34;
    if (currentDef && cand.primaryMuscle === currentDef.primaryMuscle) {
      score += 18;
    }
    if (currentDef?.secondaryMuscles && cand.secondaryMuscles) {
      const sharedSec = cand.secondaryMuscles.filter((m) =>
        currentDef.secondaryMuscles!.includes(m)
      ).length;
      score += Math.min(6, sharedSec * 3);
    }

    // 3. Strict compound vs isolation role fidelity (prevents fly <-> heavy press contamination)
    if (currentMeta) {
      score += candMeta.isIsolation === currentMeta.isIsolation ? 20 : -22;
    }

    // 4. Regional hypertrophy plane & bilateral/unilateral symmetry alignment
    const sourcePlane = resolvePlaneAngle(currentDef || currentExercise);
    const candPlane = resolvePlaneAngle(cand);
    if (sourcePlane !== 'neutral' && candPlane !== 'neutral') {
      if (sourcePlane === candPlane) {
        score += 10;
      } else if (
        (sourcePlane === 'incline' && candPlane === 'decline') ||
        (sourcePlane === 'decline' && candPlane === 'incline')
      ) {
        score -= 6;
      }
    }
    if (
      isUnilateralExercise({ exerciseId: cand.id, name: cand.name }) ===
      isUnilateralExercise(currentExercise)
    ) {
      score += 5;
    }

    // 5. Environment & equipment fit
    const isBestBodyweightTier = location === 'travel' && continuityPreferredId === cand.id;
    if (location === 'travel') {
      if (isBestBodyweightTier) score += 28;
      if (!cand.requiredHomeEquipment || cand.requiredHomeEquipment.length === 0) {
        score += 12;
      }
    } else {
      if (cand.equipment !== 'bodyweight') score += 18;
      if (continuityPreferredId === cand.id) score += 16;
      const preferredOrder = PREFERRED_BIOMECHANICAL_SWAPS[currentExercise.exerciseId] ?? [];
      const prefIdx = preferredOrder.indexOf(cand.id);
      if (prefIdx >= 0) {
        score += Math.max(4, 16 - prefIdx * 4);
      }
      // At the gym, athletes most commonly swap because the current station/implement is occupied
      // or uncomfortable; slightly favoring a different implement keeps swaps immediately actionable.
      if (location === 'gym' && cand.equipment !== currentExercise.equipment) {
        score += 6;
      }
      // Prefer standardized free weights (accurate anchor prior) slightly over unfamiliar machines
      // unless Amber Shield / low recovery specifically favors high-stability machines.
      if (
        readinessState !== 'Amber Shield' &&
        (cand.equipment === 'dumbbell' || cand.equipment === 'barbell')
      ) {
        score += 5;
      }
    }

    // 6. Athlete's own logged history (calibrated working load ready to go)
    const hasOwnHistory =
      prescription.usedOwnHistory || continuity.prescription.calibrationSource === 'OWN_HISTORY';
    if (hasOwnHistory) {
      score += 14;
    }

    // 7. Biarticular muscle-length & external torque profile continuity
    // (Maeo et al., 2021, 2023; Pedrosa et al., 2022, 2023; Kassiano et al., 2023; Kinoshita et al., 2023)
    if (currentMeta) {
      if (candMeta.resistanceProfile === currentMeta.resistanceProfile) {
        score += 12;
      } else if (currentMeta.resistanceProfile === 'lengthened') {
        // Guard against losing biarticular stretch tension (e.g. straight-knee gastroc -> bent-knee soleus,
        // seated leg curl -> prone/shortened, overhead long-head triceps -> shortened pushdown).
        score -= 6;
      } else if (
        !isRelatedPattern &&
        candMeta.resistanceProfile === 'lengthened' &&
        (goalPhase === 'Lean Bulk' || goalPhase === 'Maingain')
      ) {
        score += 4;
      }
    }
    score += Math.max(0, Math.min(8, Math.round((candMeta.sfrScore - 6) * 2)));

    // 8. Systemic fatigue & goal-phase modulation (Amber Shield + Cut/Recomp Retention Shield)
    if (readinessState === 'Amber Shield') {
      if (candMeta.stability === 'high') score += 20;
      if (currentMeta && candMeta.axialLoadIndex < currentMeta.axialLoadIndex) {
        score += 14;
      }
      if (candMeta.axialLoadIndex > 0.75) score -= 10;
    } else if (goalPhase === 'Cut / Recomp') {
      if (candMeta.stability === 'high') score += 6;
      if (currentMeta && candMeta.axialLoadIndex < currentMeta.axialLoadIndex - 0.15) {
        score += 5;
      }
    }

    const copy = buildRecommendationReasons({
      currentExercise,
      currentDef,
      candidate: cand,
      isRelatedPattern,
      prescription,
      continuity,
      location,
      readinessState,
      currentMeta,
      candMeta,
      sidesteppedContraindication,
      isContraindicated,
      cautionReason,
      isBestBodyweightTier,
    });

    return {
      exercise: cand,
      isRelatedPattern,
      score,
      isContraindicated,
      isCaution,
      cautionReason,
      badgeLabel: copy.badgeLabel,
      highlightTag: copy.highlightTag,
      reasons: copy.reasons,
      whyRecommended: copy.whyRecommended,
      prescription,
      continuity,
    };
  });

  // A swap that breaks a blocking fit rule (including an implement whose physical minimum weight
  // would start heavier than today's planned estimate) never outranks one that breaks none.
  const breaksBlockingRule = new Map(
    ranked.map((r) => {
      const hasMoveBlock =
        !!currentDef &&
        swapMovementFitIssues(currentDef, r.exercise, location, homeEquipment).some((i) => i.severity === 'block');
      if (hasMoveBlock) return [r.exercise.id, true] as const;
      const usedOwn =
        r.prescription.usedOwnHistory || r.continuity.prescription.calibrationSource === 'OWN_HISTORY';
      const isTimed = isTimedExercise(r.exercise);
      const isPureBw = r.exercise.equipment === 'bodyweight' && !r.exercise.isWeightedCalisthenic;
      const isEffortMach =
        !isTimed &&
        r.continuity.prescription.calibrationSource === 'EFFORT_ONLY' &&
        r.continuity.targetMetadata.equipmentClass === 'VARIABLE_MACHINE_OR_CABLE';
      if (!usedOwn && !isTimed && !isPureBw && !isEffortMach && !r.exercise.isWeightedCalisthenic && !r.exercise.isAssisted) {
        const floorKg = minimumImplementWeightKg(r.exercise, unit);
        const srcSet = currentExercise.sets.find((st) => isWorkingSet(st) && st.targetWeightKg > 0);
        if (floorKg > 0 && srcSet) {
          const repTarget = r.continuity.prescription.sets[0]?.targetRepsMin ?? r.prescription.targetReps;
          const rirTarget = r.continuity.prescription.sets[0]?.targetRir ?? r.prescription.targetRir;
          const replacementShape = {
            ...currentExercise,
            exerciseId: r.exercise.id,
            name: r.exercise.name,
            pillar: r.exercise.pillar,
            equipment: r.exercise.equipment,
            isRdl: r.exercise.isRdl,
            isWeightedCalisthenic: r.exercise.isWeightedCalisthenic,
            repTargetType: 'reps' as const,
          };
          if (loadsCompare(currentExercise, replacementShape)) {
            const before = setEstimate(currentExercise, srcSet.targetWeightKg, srcSet.targetReps, srcSet.targetRir ?? 2, bodyweightEmaKg);
            const afterAtFloor = setEstimate(replacementShape, floorKg, repTarget, rirTarget, bodyweightEmaKg);
            if (before > 0 && afterAtFloor / before > 1.0) {
              return [r.exercise.id, true] as const;
            }
          }
        }
      }
      return [r.exercise.id, false] as const;
    })
  );
  ranked.sort((a, b) => {
    const blockDiff = Number(breaksBlockingRule.get(a.exercise.id)) - Number(breaksBlockingRule.get(b.exercise.id));
    if (blockDiff !== 0) return blockDiff;
    if (b.score !== a.score) return b.score - a.score;
    return a.exercise.name.localeCompare(b.exercise.name);
  });

  // When even the best option trains a different muscle, say so instead of calling it a match.
  const top = ranked[0];
  if (top && currentDef && swapMovementFitIssues(currentDef, top.exercise, location, homeEquipment).some((i) => i.code === 'different_muscle' && i.severity === 'block')) {
    ranked[0] = {
      ...top,
      badgeLabel: 'Closest available',
      reasons: [
        `There's no closer match here: ${top.exercise.name} trains ${plainMuscleName(top.exercise.primaryMuscle)}, not ${plainMuscleName(currentDef.primaryMuscle)}.`,
        ...top.reasons,
      ],
    };
  }
  const [recommended, ...otherOptions] = ranked;
  return {
    recommended: recommended ?? null,
    otherOptions,
    allRanked: ranked,
  };
}

export interface PickSafeReplacementParams extends Omit<RankSwapRecommendationsParams, 'currentExercise'> {
  /** The exercise being replaced: a logged session, or a catalogue definition (program-wide swaps). */
  current: ExerciseSession | ExerciseDefinition;
  /** Exercises that must never be picked (saved-injury "avoid" edges, exercises already in the session). */
  avoidExerciseIds?: string[];
  /** Kit the athlete doesn't have right now ("no dumbbells today"). */
  avoidEquipment?: ExerciseDefinition['equipment'];
}

function asSession(current: ExerciseSession | ExerciseDefinition): ExerciseSession {
  if ('exerciseId' in current) return current;
  return {
    id: `pick-${current.id}`,
    exerciseId: current.id,
    name: current.name,
    pillar: current.pillar,
    equipment: current.equipment,
    isRdl: current.isRdl,
    isWeightedCalisthenic: current.isWeightedCalisthenic,
    minReps: current.defaultRepRange[0],
    maxReps: current.defaultRepRange[1],
    sets: [],
  } as unknown as ExerciseSession;
}

/**
 * The one way to choose a single replacement exercise (coach chat, coach tools, program-wide
 * safety swaps). Uses the same ranking as ExerciseSwapModal, then falls back to the same movement
 * pillar and muscle, then to a neighbouring movement when the athlete has ruled out the whole pillar.
 */
export function pickSafeReplacement(params: PickSafeReplacementParams): ExerciseDefinition | undefined {
  const { current, exerciseCatalog, location = 'gym', homeEquipment = [], avoidEquipment } = params;
  const session = asSession(current);
  const avoid = new Set<string>([session.exerciseId, ...(params.avoidExerciseIds ?? [])]);
  const ok = (d: ExerciseDefinition) =>
    !avoid.has(d.id) && d.equipment !== avoidEquipment && canPerformExerciseInLocation(d, location, homeEquipment);

  const ranked = rankSwapRecommendations({
    ...params,
    currentExercise: session,
    excludeExerciseIds: [...(params.excludeExerciseIds ?? []), ...avoid],
  });
  // Never pick a replacement that trains a different muscle on the athlete's behalf.
  const sourceDef = exerciseCatalog.find((d) => d.id === session.exerciseId);
  const best = ranked.allRanked.find(
    (r) =>
      !r.isContraindicated &&
      ok(r.exercise) &&
      !(sourceDef && swapMovementFitIssues(sourceDef, r.exercise, location, homeEquipment).some((i) => i.code === 'different_muscle' && i.severity === 'block'))
  );
  if (best) return best.exercise;

  const currentDef = exerciseCatalog.find((d) => d.id === session.exerciseId);
  const muscle = currentDef?.primaryMuscle;
  const pillar = session.pillar;
  return (
    exerciseCatalog.find((d) => ok(d) && d.pillar === pillar && (!muscle || d.primaryMuscle === muscle)) ??
    exerciseCatalog.find((d) => ok(d) && d.pillar === pillar) ??
    // The athlete ruled out the whole pillar (e.g. asked to avoid overhead pressing): a neighbouring movement.
    // This only matches muscles; it is never a judgement about what is safe for an injury.
    exerciseCatalog.find(
      (d) =>
        ok(d) &&
        ((muscle && d.primaryMuscle === muscle) ||
          (pillar === 'Vertical Push' &&
            (currentDef?.isIsolation
              ? d.id === 'ex-face-pull' || d.primaryMuscle === 'Rear Delts'
              : d.id === 'ex-db-floor-press' || d.id === 'ex-face-pull' || d.primaryMuscle === 'Rear Delts')) ||
          (pillar === 'Squat' && (d.id === 'ex-glute-bridge' || (d.pillar === 'Hinge' && !d.isRdl))) ||
          (pillar === 'Hinge' && d.id === 'ex-leg-curl'))
    )
  );
}

// ============================================================================
// Swap fit rules: the one definition of a sound swap. Ranking penalises them, the swap action caps
// starting loads with them, and suite 85 / scripts/swapAudit.ts audit every exercise against them.
// ============================================================================

/** Share of bodyweight above the working legs in standing lower-body lifts (Treise estimate, needs review). */
export const STANDING_BODYWEIGHT_SHARE = 0.85;
/** Share of the load on the front leg in split-stance lifts (Treise estimate, needs review). */
export const SPLIT_STANCE_FRONT_LEG_SHARE = 0.85;
/** A default swap may raise spinal (axial) load by at most this much before it is penalised. */
export const SWAP_MAX_SPINAL_INCREASE = 0.15;
/** Without the athlete's own history, a swap's starting estimate stays at or below this share of today's. */
export const SWAP_MAX_START_LOAD_RATIO = 0.95;

export type SwapFitCode =
  | 'no_equipment'
  | 'different_muscle'
  | 'muscle_secondary_only'
  | 'role_change'
  | 'more_spinal_load'
  | 'adds_joint'
  | 'load_too_high'
  | 'load_too_low'
  | 'reps_out_of_range'
  | 'timed_mismatch';

export interface SwapFitIssue {
  code: SwapFitCode;
  /** block: the swap is wrong as a default; warn: acceptable but a person should check it. */
  severity: 'block' | 'warn';
  detail: string;
}

/** The movement facts that decide whether a replacement fits (no loads involved). */
export function swapMovementFitIssues(
  sourceDef: ExerciseDefinition,
  candidate: ExerciseDefinition,
  location: TrainingLocation,
  homeEquipment: HomeEquipmentTag[] = []
): SwapFitIssue[] {
  const issues: SwapFitIssue[] = [];
  if (!canPerformExerciseInLocation(candidate, location, homeEquipment)) {
    issues.push({ code: 'no_equipment', severity: 'block', detail: `${candidate.name} needs kit not available at ${location}` });
  }
  // Conditioning (carries, ergs, sprints) is matched by purpose, not by one muscle.
  const bothConditioning =
    getMovementVectorId(sourceDef) === 'vector-carry-conditioning' && getMovementVectorId(candidate) === 'vector-carry-conditioning';
  if (!bothConditioning && candidate.primaryMuscle !== sourceDef.primaryMuscle) {
    const secondary = (candidate.secondaryMuscles ?? []).includes(sourceDef.primaryMuscle);
    // Within the same movement pattern (e.g. two hip hinges labelled Back and Hamstrings) the muscles
    // overlap, so a different main-muscle label is a warning for review, not a wrong swap.
    // Mobility drills target one region, so a drill for another region never counts as the same pattern.
    const samePattern =
      getMovementVectorId(sourceDef) === getMovementVectorId(candidate) && getMovementVectorId(sourceDef) !== 'vector-mobility-prehab';
    issues.push(
      secondary
        ? { code: 'muscle_secondary_only', severity: 'warn', detail: `${sourceDef.primaryMuscle} is only a secondary muscle of ${candidate.name}` }
        : {
            code: 'different_muscle',
            severity: samePattern ? 'warn' : 'block',
            detail: `${candidate.name} trains ${candidate.primaryMuscle}, not ${sourceDef.primaryMuscle}${samePattern ? ' (same movement pattern)' : ''}`,
          }
    );
  }
  const s = getExerciseBiomechanicalMeta(sourceDef);
  const c = getExerciseBiomechanicalMeta(candidate);
  if (s.isIsolation !== c.isIsolation) {
    issues.push({ code: 'role_change', severity: 'warn', detail: `${s.isIsolation ? 'isolation' : 'compound'} → ${c.isIsolation ? 'isolation' : 'compound'}` });
  }
  const spinal = c.axialLoadIndex - s.axialLoadIndex;
  if (spinal > SWAP_MAX_SPINAL_INCREASE) {
    issues.push({
      code: 'more_spinal_load',
      severity: spinal > 0.3 ? 'block' : 'warn',
      detail: `spinal load index ${s.axialLoadIndex.toFixed(2)} → ${c.axialLoadIndex.toFixed(2)}`,
    });
  }
  const added = c.primaryJoints.filter((j) => !s.primaryJoints.includes(j));
  if (added.length > 0) {
    issues.push({ code: 'adds_joint', severity: 'warn', detail: `also loads ${added.join(', ')}` });
  }
  return issues;
}

type LoadShape = Pick<ExerciseSession, 'exerciseId' | 'name' | 'pillar' | 'equipment' | 'isRdl' | 'isWeightedCalisthenic'>;

/**
 * Standing lower-body lifts carry bodyweight as well as the bar or dumbbells, and single-leg versions
 * put most of it on one leg. Comparing their external loads alone made a single-leg calf raise with
 * a 38 kg dumbbell look lighter than an 85 kg two-leg calf raise; per leg it is about 40% heavier.
 */
function standingLowerBody(ex: LoadShape): { bodyweightShare: number; legShare: number } | undefined {
  const name = `${ex.exerciseId} ${ex.name}`.toLowerCase();
  if (/leg[\s-]?press|hack|extension|seated|lying|sled|belt[\s-]?squat|smith|leg[\s-]?curl|hip[\s-]?thrust|bridge|nordic/.test(name)) return undefined;
  const standing = ex.pillar === 'Squat' || /calf|lunge|split[\s-]?squat|bulgarian|step[\s-]?up|pistol|cossack/.test(name);
  if (!standing) return undefined;
  const unilateral = isUnilateralExercise(ex);
  const singleLeg = /single[\s-]?leg|one[\s-]?leg|pistol/.test(name);
  // Bodyweight above the working legs is about 85% of total; split stances keep ~15% on the back leg.
  return { bodyweightShare: STANDING_BODYWEIGHT_SHARE, legShare: !unilateral ? 0.5 : singleLeg ? 1 : SPLIT_STANCE_FRONT_LEG_SHARE };
}

/**
 * Estimated max of a set, comparable across lifts: barbell-equivalent for upper body and hinges
 * (handles dumbbells, RDLs and bodyweight moves), per working leg including bodyweight for standing
 * lower-body lifts.
 */
function setEstimate(ex: LoadShape, weightKg: number, reps: number, rir: number, bodyweightKg: number): number {
  const lower = standingLowerBody(ex);
  if (lower) {
    const external = weightKg * (ex.equipment === 'dumbbell' && usesTwoDumbbells(ex) ? 2 : 1);
    const perLeg = (external + bodyweightKg * lower.bodyweightShare) * lower.legShare;
    return epleyOneRepMax(perLeg, reps, rir);
  }
  return calculateE1RM(weightKg, reps, rir, ex.equipment, ex.isRdl, ex.isWeightedCalisthenic, bodyweightKg, ex.exerciseId, ex.pillar, ex.name);
}

/** True when both lifts are externally loaded strength sets, so their estimated maxes compare. */
function loadsCompare(a: ExerciseSession, b: ExerciseSession): boolean {
  const loaded = (e: ExerciseSession) =>
    e.equipment !== 'bodyweight' && !e.isWeightedCalisthenic && !isTimedExercise(e) && e.repTargetType !== 'duration';
  return loaded(a) && loaded(b);
}

/** The prescription facts: starting load, reps and timing of the rebuilt exercise. */
export function swapPrescriptionFitIssues(params: {
  source: ExerciseSession;
  replacement: ExerciseSession;
  candidate: ExerciseDefinition;
  usedOwnHistory: boolean;
  bodyweightKg: number;
}): SwapFitIssue[] {
  const { source, replacement, candidate, usedOwnHistory, bodyweightKg } = params;
  const issues: SwapFitIssue[] = [];
  const src = source.sets.find((st) => isWorkingSet(st));
  const dst = replacement.sets.find((st) => isWorkingSet(st));
  const candTimed = isTimedExercise(candidate);
  if (candTimed !== Boolean(dst?.targetDurationSeconds)) {
    issues.push({ code: 'timed_mismatch', severity: 'block', detail: candTimed ? 'timed exercise prescribed without a hold time' : 'rep exercise prescribed as a hold' });
  }
  if (dst && !candTimed) {
    const [lo, hi] = candidate.defaultRepRange;
    if (dst.targetReps < lo - 2 || dst.targetReps > Math.max(hi + 2, replacement.maxReps)) {
      issues.push({ code: 'reps_out_of_range', severity: 'warn', detail: `${dst.targetReps} reps vs ${lo}–${hi}` });
    }
  }
  if (src && dst && !usedOwnHistory && loadsCompare(source, replacement) && src.targetWeightKg > 0 && dst.targetWeightKg > 0) {
    const before = setEstimate(source, src.targetWeightKg, src.targetReps, src.targetRir ?? 2, bodyweightKg);
    const after = setEstimate(replacement, dst.targetWeightKg, dst.targetReps, dst.targetRir ?? 2, bodyweightKg);
    if (before > 0 && after > 0) {
      const ratio = after / before;
      if (ratio > 1.0) issues.push({ code: 'load_too_high', severity: 'block', detail: `starting estimate ×${ratio.toFixed(2)} of today's` });
      else if (ratio < 0.4) issues.push({ code: 'load_too_low', severity: 'warn', detail: `starting estimate ×${ratio.toFixed(2)} of today's` });
    }
  }
  return issues;
}

/**
 * The highest starting weight a swap may use without the athlete's own history for the new
 * exercise: its estimated max stays at or below SWAP_MAX_START_LOAD_RATIO of today's planned set.
 * Undefined when the loads don't compare (bodyweight, timed, or nothing planned).
 */
export function maxSwapStartWeightKg(params: {
  source: ExerciseSession;
  replacement: Pick<ExerciseSession, 'exerciseId' | 'name' | 'pillar' | 'equipment' | 'isRdl' | 'isWeightedCalisthenic' | 'repTargetType' | 'sets'>;
  reps: number;
  rir: number;
  bodyweightKg: number;
}): number | undefined {
  const { source, replacement, reps, rir, bodyweightKg } = params;
  if (!loadsCompare(source, replacement as ExerciseSession)) return undefined;
  const src = source.sets.find((st) => isWorkingSet(st) && st.targetWeightKg > 0);
  if (!src) return undefined;
  const limit = setEstimate(source, src.targetWeightKg, src.targetReps, src.targetRir ?? 2, bodyweightKg) * SWAP_MAX_START_LOAD_RATIO;
  if (!(limit > 0)) return undefined;
  // Largest weight whose estimate fits under the limit (estimates are linear in weight for loaded
  // lifts, with a bodyweight offset for standing lower-body lifts).
  const atZero = standingLowerBody(replacement) ? setEstimate(replacement, 0, reps, rir, bodyweightKg) : 0;
  const per = setEstimate(replacement, 1, reps, rir, bodyweightKg) - atZero;
  if (!(per > 0)) return undefined;
  return Math.max(0, (limit - atZero) / per);
}
