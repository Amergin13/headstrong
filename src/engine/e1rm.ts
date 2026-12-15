import { SEED_BODYWEIGHT_KG } from './ema';
import { EquipmentInventory, EquipmentType, WorkoutSession } from './types';
import { setWeightKg, isDoneWorkingSet, isWorkingSet, isStrengthSet, SetShape } from './sets';
import { LB_PER_KG, WeightUnit } from '../utils/units';

/** Above this many reps from failure, rep-max equations stop being reliable. */
export const MAX_E1RM_REPS_FROM_FAILURE = 15;

/**
 * Cap logged RIR at 6 ("6+" in UI) because human rep-in-reserve perception loses precision
 * beyond ~5–6 reps from failure (Halperin et al., 2022; Robinson et al., 2024).
 */
export const MAX_LOGGABLE_RIR = 6;

/** Population-average Epley strength-endurance denominator (30). */
export const DEFAULT_EPLEY_DENOMINATOR = 30;

/**
 * Sets logged further than 3 reps from failure are excluded from E1RM calculation
 * (Halperin et al., 2022: lifters mispredict reps to failure by ~0.95 reps SD 1.45,
 * with error rising sharply further from failure and above 12 reps).
 */
export const MAX_E1RM_RIR = 3;

/**
 * Single-source hard-set RIR threshold shared across weekly muscle volume accounting,
 * Program WeeklyVolumeCard, ExerciseDetailModal, MuscleProgressCard, and Post-Session Continuity Card.
 */
export const HARD_SET_MAX_RIR = 3;

/** Above 12 reps, RIR prediction error rises sharply (Halperin et al., 2022), so RIR credit is dampened. */
export const HIGH_REP_RIR_DAMPEN_THRESHOLD = 12;

/**
 * An estimated max that moves less than this share of where it started reads as steady: a rep or a rep in the tank
 * either way on a light dumbbell moves it a few percent. One band for the exercise card's line 1 and its trend line.
 */
export const ESTIMATED_MAX_STEADY_PCT = 3;

/** Up, down or steady (within ESTIMATED_MAX_STEADY_PCT of the first value). */
export function estimatedMaxChange(first: number, last: number): 'up' | 'down' | 'steady' {
  if (!(first > 0)) return last > first ? 'up' : last < first ? 'down' : 'steady';
  const pct = ((last - first) / first) * 100;
  return Math.abs(pct) < ESTIMATED_MAX_STEADY_PCT ? 'steady' : pct > 0 ? 'up' : 'down';
}

/** True when a logged set is close enough to failure (<= 3 RIR) to yield a valid E1RM estimate. */
export function isE1rmEligibleSet(reps: number, rir: number = 0): boolean {
  return reps > 0 && rir <= MAX_E1RM_RIR;
}

/** True for counterweight-assisted calisthenics (e.g. Assisted Chin-Up / Assisted Dip) where lower counterweight = heavier load. */
export function isAssistedExercise(ex: {
  isAssisted?: boolean;
  exerciseId?: string;
  id?: string;
  name?: string;
}): boolean {
  if (ex.isAssisted) return true;
  const s = `${ex.exerciseId || ex.id || ''} ${ex.name || ''}`.toLowerCase();
  return /(assisted.*(chin|pull|dip)|(chin|pull|dip).*assisted)/.test(s);
}

export const EQUIPMENT_MULTIPLIERS = {
  DUMBBELL: 1.18, // 1.18x combined dumbbell weight (stabilizer & bilateral deficit)
  RDL: 1.20,      // 1.20x vs Conventional Deadlift standard
};

/**
 * Load on a single-arm or single-leg variation compared with the two-sided lift of the same
 * movement. One side does the work, so it starts from half. This is a conservative starting
 * approximation, not a published ratio (no study found gives a split squat to back squat conversion);
 * the athlete's first logged sets replace it. It only converts starting weights: estimated maxes
 * and strength levels never use it.
 */
export const UNILATERAL_LOAD_FRACTION = 0.5;

/** Single-arm or single-leg exercises, where each side works on its own. */
export function isUnilateralExercise(ex: { exerciseId?: string; name?: string }): boolean {
  const s = `${ex.exerciseId || ''} ${ex.name || ''}`.toLowerCase();
  return /(single[- ]?(arm|leg)|one[- ]?(arm|leg)|1[- ]?(arm|leg)|\bsa[- ]|split[- ]squat|bulgarian|lunge|pistol|step[- ]?(up|down)|unilateral|copenhagen|suitcase|waiter|bottoms[- ]up|turkish|get[- ]up|\btgu\b|windmill|meadows|kroc|concentration|kickstand|b[- ]stance|cossack|archer)/.test(s);
}

/** Moves done holding one dumbbell or single kettlebell, so the weight logged IS the total external load moved. */
export function usesOneDumbbell(ex: { exerciseId?: string; id?: string; name?: string }): boolean {
  const id = (ex.exerciseId || ex.id || '').toLowerCase();
  const s = `${id} ${(ex.name || '').toLowerCase()}`;
  if (
    id === 'ex-db-hip-thrust' ||
    id === 'ex-gymball-crunch' ||
    id === 'ex-db-calf-raise' ||
    id === 'ex-overhead-db-extension'
  ) {
    return true;
  }
  if (/(two[- ]?(hand|dumbbell|kettlebell)|double[- ]?(kettlebell|kb|db|dumbbell)|bilateral|paired)/.test(s)) {
    return false;
  }
  if (/\btwo[- ]arm\b/.test(s) && !/(1[- ]db|single[- ](db|dumbbell|kettlebell|kb)|kettlebell[- ]swing|kb[- ]swing|goblet|pullover|overhead.*tricep)/.test(s)) {
    return false;
  }
  return /(goblet|pullover|single[- ]?arm|one[- ]?arm|1[- ]?arm|suitcase|waiter|turkish|get[- ]up|\btgu\b|windmill|halo|kettlebell[- ]swing|kb[- ]swing|russian[- ]swing|american[- ]swing|db[- ]snatch|dumbbell[- ]snatch|kettlebell[- ]snatch|kb[- ]snatch|single[- ]arm.*clean|kroc|concentration|sumo[- ]dumbbell[- ]squat|db[- ]leg[- ]curl|lying leg curl|hip thrust|gym ?ball crunch|step calf raise|overhead.*tricep)/.test(
    s
  );
}

/** True when a dumbbell movement holds a pair of dumbbells (one in each hand), so logged weight is per dumbbell. */
export function usesTwoDumbbells(ex: {
  equipment?: EquipmentType;
  exerciseId?: string;
  id?: string;
  name?: string;
}): boolean {
  if (ex.equipment && ex.equipment !== 'dumbbell') return false;
  return !usesOneDumbbell(ex);
}

/** 2 for paired two-dumbbell lifts (logged per dumbbell), 1 otherwise. */
export function getDumbbellCount(ex: {
  equipment?: EquipmentType;
  exerciseId?: string;
  id?: string;
  name?: string;
}): 1 | 2 {
  return ex.equipment === 'dumbbell' && !usesOneDumbbell(ex) ? 2 : 1;
}

/** Converts logged set weight (per DB for paired DB exercises, full load otherwise) into total external mass moved. */
export function toCombinedExternalLoadKg(
  loggedWeightKg: number,
  ex: { equipment?: EquipmentType; exerciseId?: string; id?: string; name?: string }
): number {
  return loggedWeightKg * getDumbbellCount(ex);
}

/**
 * Bilateral single-dumbbell exercises constrained by rack/balance/leverage (~0.5× bilateral bar/cable load),
 * unlike two-arm single-DB tricep extension which matches full combined tricep load.
 */
function isLeverageLimitedSingleDumbbell(ex: { exerciseId?: string; id?: string; name?: string }): boolean {
  if (!usesOneDumbbell(ex) || isUnilateralExercise(ex)) return false;
  const id = (ex.exerciseId || ex.id || '').toLowerCase();
  const s = `${id} ${(ex.name || '').toLowerCase()}`;
  return /(goblet|pullover|hip thrust|sumo[- ]dumbbell[- ]squat|kettlebell[- ]swing|kb[- ]swing|halo|db[- ]leg[- ]curl|lying leg curl|gym ?ball crunch)/.test(s);
}

/** True when an exercise is tracked by time (seconds/minutes held) rather than repetition count. */
export function isTimedExercise(ex: {
  isTimed?: boolean;
  durationSeconds?: number;
  durationMinutesRange?: [number, number];
  repTargetType?: string;
  exerciseId?: string;
  id?: string;
}): boolean {
  const id = (ex.exerciseId || ex.id || '').toLowerCase();
  return Boolean(
    ex.isTimed ||
      (ex.durationSeconds !== undefined && ex.durationSeconds > 0) ||
      ex.durationMinutesRange ||
      ex.repTargetType === 'duration' ||
      id === 'ex-decline-gymball-plank' ||
      id === 'ex-forearm-plank' ||
      id === 'ex-side-plank' ||
      id === 'ex-rkc-plank' ||
      id === 'ex-copenhagen-plank' ||
      id === 'ex-hollow-body-hold' ||
      id === 'ex-l-sit' ||
      id === 'ex-dead-hang' ||
      id === 'ex-wall-sit' ||
      id === 'ex-farmers-walk' ||
      id === 'ex-suitcase-carry' ||
      id === 'ex-trap-bar-carry' ||
      id === 'ex-front-rack-kb-carry' ||
      id === 'ex-waiter-carry' ||
      id === 'ex-sled-push' ||
      id === 'ex-backward-sled-drag' ||
      id === 'ex-rowerg-intervals' ||
      id === 'ex-skierg-intervals' ||
      id === 'ex-airbike-intervals' ||
      id === 'ex-hiit-sprints' ||
      id === 'ex-couch-stretch'
  );
}

/**
 * Biomechanical Bodyweight Load Fractions (percentage of body mass supported/lifted):
 * Based on published exercise biomechanics (Ebben et al., 2011; Suprak et al., 2011; Vigotsky et al., 2019):
 * - Push-Up (standard): ~64% BW
 * - Feet-Elevated Deficit Push-Up: ~74% BW
 * - Incline Push-Up (hands elevated): ~45% BW
 * - Diamond Push-Up: ~68% BW
 * - Pike Push-Up / Elevated Pike: ~65–75% BW
 * - Inverted Table / Bar Row: ~60% BW
 * - Pull-Up / Chin-Up: ~100% BW
 * - Bulgarian Split Squat (single working leg): ~85% BW
 * - Bodyweight Squat (bilateral): ~65% BW
 * - Single-Leg RDL / Hip Hinge: ~80% BW
 * - Single-Leg Calf Raise: ~100% BW
 */
export const BODYWEIGHT_LOAD_RATIOS: Record<string, number> = {
  // Push / Horizontal Chest
  'ex-deficit-pushup': 0.74,
  'ex-pushup': 0.64,
  'ex-wide-pushup': 0.64,
  'ex-incline-pushup': 0.45,
  'ex-diamond-pushup': 0.68,
  'ex-trx-pushup': 0.60,
  'ex-ring-pressup': 0.68,
  'ex-archer-pushup': 0.70,
  'ex-plyo-pushup': 0.64,
  'ex-ring-fly': 0.55,
  'ex-ring-dip': 1.00,
  'ex-triceps-dip': 1.00,
  'ex-dip': 1.00,
  'ex-weighted-dip': 1.00,
  'ex-bw-tricep-extension': 0.45,
  'ex-trx-tricep-extension': 0.55,
  // Overhead / Vertical Push
  'ex-pike-pushup': 0.65,
  'ex-dolphin-pushup': 0.68,
  'ex-elevated-pike-pushup': 0.75,
  'ex-handstand-pushup': 0.85,
  'ex-wall-handstand-pushup': 0.85,
  'ex-pike-walkout': 0.62,
  // Rows / Horizontal Pull
  'ex-inverted-row': 0.60,
  'ex-bodyweight-inverted-row': 0.60,
  'ex-table-inverted-row': 0.60,
  'ex-doorframe-row': 0.45,
  'ex-trx-row': 0.55,
  'ex-trx-inverted-row': 0.55,
  'ex-ring-row': 0.62,
  // Vertical Pull
  'ex-pullup': 1.00,
  'ex-pronated-pullup': 1.00,
  'ex-neutral-grip-pullup': 1.00,
  'ex-ring-pullup': 1.00,
  'ex-chinup': 1.00,
  'ex-hammer-chinup': 1.00,
  'ex-weighted-pullup': 1.00,
  'ex-sliding-lat-pulldown': 0.45,
  'ex-sliding-floor-pulldown': 0.45,
  'ex-doorway-lat-pull': 0.50,
  // Squat / Quads
  'ex-bw-squat': 0.65,
  'ex-bulgarian-split-squat': 0.85,
  'ex-bw-split-squat': 0.85,
  'ex-cossack-squat': 0.75,
  'ex-sissy-squat': 0.70,
  'ex-spanish-squat': 0.68,
  'ex-poliquin-step-down': 0.75,
  'ex-pistol-squat': 0.90,
  'ex-trx-single-leg-squat': 0.75,
  'ex-trx-pistol-squat': 0.75,
  'ex-walking-lunge': 0.75,
  'ex-reverse-nordic': 0.55,
  // Hinge / Hamstrings & Glutes
  'ex-single-leg-rdl-bw': 0.80,
  'ex-single-leg-rdl': 0.80,
  'ex-bw-good-morning': 0.45,
  'ex-glute-bridge-bw': 0.45,
  'ex-frog-pump': 0.45,
  'ex-45-back-extension': 0.55,
  'ex-ghr': 0.70,
  'ex-single-leg-glute-bridge': 0.75,
  'ex-sliding-hamstring-curl': 0.50,
  'ex-sliding-leg-curl': 0.50,
  'ex-stability-ball-leg-curl': 0.52,
  'ex-trx-hamstring-curl': 0.55,
  'ex-hamstring-walkout': 0.55,
  'ex-nordic-curl': 0.65,
  // Arms / Core / Calves / Plyo / Mobility
  'ex-trx-bicep-curl': 0.50,
  'ex-underhand-bar-curl': 0.70,
  'ex-single-leg-calf-raise': 1.00,
  'ex-bw-single-leg-calf': 1.00,
  'ex-slow-calf-raise': 1.00,
  'ex-tibialis-raise': 0.35,
  'ex-dead-hang': 1.00,
  'ex-wall-sit': 0.55,
  'ex-decline-gymball-plank': 0,
  'ex-forearm-plank': 0,
  'ex-side-plank': 0,
  'ex-rkc-plank': 0,
  'ex-copenhagen-plank': 0,
  'ex-hollow-body-hold': 0,
  'ex-l-sit': 0,
  'ex-ab-wheel-rollout': 0.55,
  'ex-toes-to-bar': 0.55,
  'ex-captains-chair-leg-raise': 0.45,
  'ex-bird-dog': 0,
  'ex-russian-twist': 0,
  'ex-dead-bug': 0,
  'ex-hollow-body-crunch': 0,
  'ex-bicycle-crunch': 0,
  'ex-reverse-crunch': 0,
  'ex-hiit-sprints': 0,
  'ex-rowerg-intervals': 0,
  'ex-skierg-intervals': 0,
  'ex-airbike-intervals': 0,
  'ex-box-jump': 1.00,
  'ex-depth-jump': 1.00,
  'ex-broad-jump': 1.00,
  'ex-hurdle-hop': 1.00,
  'ex-band-leg-curl': 0,
  'ex-band-lat-pulldown': 0,
  'ex-band-seated-row': 0,
  'ex-band-pull-apart': 0,
  'ex-band-chest-press': 0,
  'ex-band-chest-fly': 0,
  'ex-band-straight-arm-pulldown': 0,
  'ex-band-tricep-pushdown': 0,
  'ex-band-pallof-press': 0,
  'ex-band-dislocates': 0,
  'ex-band-external-rotation': 0,
  'ex-worlds-greatest-stretch': 0,
  'ex-90-90-hip-switch': 0,
  'ex-couch-stretch': 0,
  'ex-thoracic-open-book': 0,
  'ex-cat-cow-thread-needle': 0,
  'ex-ankle-wall-mobilization': 0,
  'ex-scapular-wall-slide': 0,
  'ex-sleeper-external-rotation': 0,
};

export function getBodyweightLoadRatio(exerciseId?: string, pillar?: string): number {
  if (exerciseId && exerciseId in BODYWEIGHT_LOAD_RATIOS) {
    return BODYWEIGHT_LOAD_RATIOS[exerciseId];
  }
  const id = (exerciseId || '').toLowerCase();
  if (id.includes('deficit') && id.includes('pushup')) return 0.74;
  if (id.includes('incline') && id.includes('pushup')) return 0.45;
  if (id.includes('diamond') && id.includes('pushup')) return 0.68;
  if (id.includes('pushup') || id.includes('pressup')) return 0.64;
  if (id.includes('handstand')) return 0.85;
  if (id.includes('pike')) return 0.72;
  if (id.includes('inverted-row') || id.includes('table')) return 0.60;
  if (id.includes('doorframe') || id.includes('towel')) return 0.45;
  if (id.includes('sliding') && id.includes('lat')) return 0.45;
  if (id.includes('pullup') || id.includes('chinup') || id.includes('dip') || id.includes('dead-hang')) return 1.00;
  if (id.includes('bulgarian') || id.includes('split-squat')) return 0.85;
  if (id.includes('pistol') || id.includes('single-leg-squat')) return 0.90;
  if (id.includes('lunge')) return 0.75;
  if (id.includes('squat')) return 0.65;
  if (id.includes('rdl') || id.includes('hinge')) return 0.80;
  if (id.includes('nordic')) return 0.60;
  if (id.includes('bridge')) return 0.50;
  if (id.includes('calf')) return 1.00;
  if (id.includes('trx')) return 0.65;

  if (pillar === 'Vertical Pull') return 1.00;
  if (pillar === 'Horizontal Push') return 0.64;
  if (pillar === 'Vertical Push') return 0.70;
  if (pillar === 'Horizontal Pull') return 0.60;
  if (pillar === 'Squat') return 0.75;
  if (pillar === 'Hinge') return 0.75;

  return 0.65;
}

/**
 * Portion of the athlete's own bodyweight moved on a bodyweight/calisthenic movement.
 * Returns 0 when bodyweight hasn't been logged yet (never invents an 80 kg figure).
 */
export function getEffectiveBodyweightLoadKg(
  bodyweightKg: number | undefined,
  exerciseId?: string,
  pillar?: string
): number {
  if (!bodyweightKg || bodyweightKg <= 0) return 0;
  return Math.round(bodyweightKg * getBodyweightLoadRatio(exerciseId, pillar) * 10) / 10;
}

/**
 * Calculates effective canonical load normalized for barbell strength standards:
 * - Weighted calisthenics: Weight = (7Day_EMA_Bodyweight * BW_Ratio) + External_Load
 * - Pure bodyweight: Weight = (7Day_EMA_Bodyweight * BW_Ratio) + External_Load
 * - Dumbbells: Paired two-DB moves store per-DB weight so Combined_Dumbbell_Weight = External * 2;
 *   Single-DB moves use External * 1. Then Effective = Combined_Dumbbell_Weight * 1.18
 * - RDLs: Weight = RDL_Weight * 1.20
 */
export function calculateEffectiveLoad(
  externalWeightKg: number,
  equipment: EquipmentType,
  isRdl?: boolean,
  isWeightedCalisthenic?: boolean,
  bodyweightEmaKg: number = SEED_BODYWEIGHT_KG,
  exerciseId?: string,
  pillar?: string,
  exerciseName?: string
): number {
  let effectiveLoad = Math.max(0, externalWeightKg);

  if (isAssistedExercise({ exerciseId, name: exerciseName })) {
    // Counterweight-assisted calisthenics (e.g. Assisted Chin-Up): effective load is BW - counterweight.
    const ratio = getBodyweightLoadRatio(exerciseId, pillar || 'Vertical Pull');
    effectiveLoad = Math.max(5, bodyweightEmaKg * ratio - Math.max(0, externalWeightKg));
  } else if (isWeightedCalisthenic || equipment === 'weighted_bodyweight') {
    // Weighted calisthenics (e.g. Weighted Pull-Up) uses full bodyweight or specific ratio + plate load
    const ratio = getBodyweightLoadRatio(exerciseId, pillar || (equipment === 'weighted_bodyweight' ? 'Vertical Pull' : undefined));
    effectiveLoad = bodyweightEmaKg * ratio + Math.max(0, externalWeightKg);
  } else if (equipment === 'bodyweight') {
    // Pure bodyweight movements load a specific biomechanical fraction of bodyweight
    const ratio = getBodyweightLoadRatio(exerciseId, pillar);
    effectiveLoad = bodyweightEmaKg * ratio + Math.max(0, externalWeightKg);
  }

  if (equipment === 'dumbbell') {
    effectiveLoad = toCombinedExternalLoadKg(effectiveLoad, { equipment, exerciseId, name: exerciseName }) * EQUIPMENT_MULTIPLIERS.DUMBBELL;
  }

  if (isRdl) {
    effectiveLoad *= EQUIPMENT_MULTIPLIERS.RDL;
  }

  return effectiveLoad;
}

export interface ImplementFloorMeta {
  equipment?: EquipmentType | string;
  exerciseId?: string;
  name?: string;
  implementLabel?: string;
  pillar?: string;
  isIsolation?: boolean;
  isWeightedCalisthenic?: boolean;
}

/**
 * True for EZ-bar, fixed curl-bar, and single-arm landmine sleeve movements tagged `equipment: 'barbell'`
 * whose unloaded implement weighs ~10 kg (25 lb) rather than a full 20 kg (45 lb) Olympic bar.
 */
export function isLightBarbellExercise(meta?: ImplementFloorMeta | string): boolean {
  if (!meta || typeof meta === 'string') return false;
  const hay = `${meta.exerciseId ?? ''} ${meta.name ?? ''} ${meta.implementLabel ?? ''}`.toLowerCase();
  return /\b(ez[- ]?bar|ez[- ]?(preacher|curl|skull)|skull\s*crusher|preacher[- ]?curl|barbell[- ]?(strict[- ]?)?curl|bicep[- ]?curl|wrist[- ]?curl|landmine[- ]?(single|press)|half[- ]?kneeling[- ]?landmine|meadows)\b/.test(
    hay
  );
}

export function inferIsolationFromImplementMeta(meta?: ImplementFloorMeta): boolean {
  if (!meta) return false;
  if (meta.isIsolation !== undefined) return meta.isIsolation;
  const hay = `${meta.exerciseId ?? ''} ${meta.name ?? ''}`.toLowerCase();
  return /\b(raise|fly|flye|curl|pushdown|extension|kickback|calf|crunch|plank|face[- ]?pull|shrug|rotation|halo|pull[- ]?apart|dislocate)\b/.test(
    hay
  );
}

/**
 * Canonical physical minimum load (in kg) for an implement/exercise so prescriptions never recommend
 * sub-bar weights on Olympic barbells (20 kg / 45 lb), sub-bar EZ-bars (10 kg / 25 lb), or 2 kg toy
 * weights on compound dumbbell presses, rows, squats, and hinges.
 */
export function minimumImplementWeightKg(
  metaOrEquipment: ImplementFloorMeta | EquipmentType | string | undefined,
  unit: WeightUnit = 'kg',
  inventory?: EquipmentInventory | null
): number {
  const meta: ImplementFloorMeta =
    !metaOrEquipment
      ? {}
      : typeof metaOrEquipment === 'string'
      ? { equipment: metaOrEquipment }
      : metaOrEquipment;
  const equipment = meta.equipment;
  if (!equipment || (equipment === 'bodyweight' && !meta.isWeightedCalisthenic)) return 0;
  if (equipment === 'weighted_bodyweight' || meta.isWeightedCalisthenic) return 0;

  if (equipment === 'barbell') {
    if (isLightBarbellExercise(meta)) {
      return unit === 'lb' ? 25 / LB_PER_KG : 10;
    }
    if (inventory && inventory.barWeightKg > 0) {
      return inventory.barWeightKg;
    }
    return unit === 'lb' ? 45 / LB_PER_KG : 20;
  }

  const isIso = inferIsolationFromImplementMeta(meta);
  if (equipment === 'dumbbell') {
    if (typeof metaOrEquipment === 'string' || isIso) {
      return unit === 'lb' ? 5 / LB_PER_KG : 2;
    }
    const hay = `${meta.exerciseId ?? ''} ${meta.name ?? ''}`.toLowerCase();
    const isLighterCompound =
      meta.pillar === 'Vertical Push' ||
      /\b(shoulder[- ]?press|arnold|ohp|bottoms[- ]?up|split[- ]?squat|lunge|step[- ]?up|single[- ]?leg|turkish|waiter|snatch|upright[- ]?row|pullover)\b/.test(
        hay
      );
    if (unit === 'lb') return 10 / LB_PER_KG;
    return isLighterCompound ? 4 : 5;
  }

  if (equipment === 'cable' || equipment === 'machine') {
    if (typeof metaOrEquipment === 'string' || isIso) {
      return unit === 'lb' ? 5 / LB_PER_KG : 2.5;
    }
    return unit === 'lb' ? 10 / LB_PER_KG : 5;
  }

  return unit === 'lb' ? 5 / LB_PER_KG : 2.5;
}

/**
 * Inverse of calculateEffectiveLoad:
 * Converts a Canonical Barbell-Equivalent Load into the logged external load
 * required on any target implement (Barbell, per-DB weight for paired Dumbbell moves,
 * single-DB weight for one-DB moves, RDL, Weighted Calisthenics).
 * Pure bodyweight exercises ALWAYS return 0 external load.
 */
export function convertEffectiveToExternalLoad(
  effectiveLoadKg: number,
  targetEquipment: EquipmentType,
  targetIsRdl?: boolean,
  targetIsWeightedCalisthenic?: boolean,
  bodyweightEmaKg: number = SEED_BODYWEIGHT_KG,
  targetExerciseId?: string,
  targetPillar?: string,
  targetExerciseName?: string
): number {
  // Pure bodyweight exercises (bodyweight squats, push-ups, lunges, travel exercises) have ZERO external load
  if (targetEquipment === 'bodyweight' && !targetIsWeightedCalisthenic) {
    return 0;
  }

  let rawExternal = effectiveLoadKg;

  if (targetIsRdl) {
    rawExternal /= EQUIPMENT_MULTIPLIERS.RDL;
  }

  if (targetEquipment === 'dumbbell') {
    rawExternal /= EQUIPMENT_MULTIPLIERS.DUMBBELL;
    const pairCount = getDumbbellCount({
      equipment: 'dumbbell',
      exerciseId: targetExerciseId,
      name: targetExerciseName,
    });
    const perDumbbellKg = rawExternal / pairCount;
    const minDbKg = minimumImplementWeightKg(
      targetExerciseId || targetExerciseName
        ? { equipment: 'dumbbell', exerciseId: targetExerciseId, name: targetExerciseName, pillar: targetPillar }
        : 'dumbbell',
      'kg'
    );
    return Math.max(minDbKg, Math.round(perDumbbellKg));
  }

  // Counterweight-assisted calisthenics (e.g. Assisted Chin-Up): assistance = BW - effectiveLoad
  if (isAssistedExercise({ exerciseId: targetExerciseId, name: targetExerciseName })) {
    const ratio = getBodyweightLoadRatio(targetExerciseId, targetPillar || 'Vertical Pull');
    rawExternal = Math.max(0, bodyweightEmaKg * ratio - effectiveLoadKg);
    return Math.round(rawExternal / 2.5) * 2.5;
  }

  // Weighted calisthenics (e.g. weighted pull-up with dip belt)
  if (targetIsWeightedCalisthenic || targetEquipment === 'weighted_bodyweight') {
    const ratio = getBodyweightLoadRatio(targetExerciseId, targetPillar || 'Vertical Pull');
    rawExternal = Math.max(0, rawExternal - (bodyweightEmaKg * ratio));
    // Round to nearest 1.25kg plate increment
    return Math.round(rawExternal / 1.25) * 1.25;
  }

  // Standard Barbell (20 kg Olympic / 10 kg EZ-bar) vs Cable / Machine: round to nearest 2.5 kg
  if (targetEquipment === 'barbell') {
    const minBarKg = minimumImplementWeightKg(
      { equipment: 'barbell', exerciseId: targetExerciseId, name: targetExerciseName },
      'kg'
    );
    return Math.max(minBarKg, Math.round(rawExternal / 2.5) * 2.5);
  }
  return Math.max(5, Math.round(rawExternal / 2.5) * 2.5);
}

/**
 * Directly translates working weight from one exercise implement to another
 * while preserving 100% Canonical Pillar Mechanical Tension / E1RM equivalence.
 * Two-dumbbell moves accept & return weight per dumbbell (e.g. 90 kg Barbell -> 38 kg per DB).
 */
export function translateWeightBetweenImplements(
  sourceWeightKg: number,
  sourceMeta: {
    equipment: EquipmentType;
    isRdl?: boolean;
    isWeightedCalisthenic?: boolean;
    exerciseId?: string;
    name?: string;
    pillar?: string;
  },
  targetMeta: {
    equipment: EquipmentType;
    isRdl?: boolean;
    isWeightedCalisthenic?: boolean;
    exerciseId?: string;
    name?: string;
    pillar?: string;
  },
  bodyweightEmaKg: number = SEED_BODYWEIGHT_KG
): number {
  if (targetMeta.equipment === 'bodyweight' && !targetMeta.isWeightedCalisthenic) {
    return 0;
  }

  const canonicalLoad = calculateEffectiveLoad(
    sourceWeightKg,
    sourceMeta.equipment,
    sourceMeta.isRdl,
    sourceMeta.isWeightedCalisthenic,
    bodyweightEmaKg,
    sourceMeta.exerciseId,
    sourceMeta.pillar,
    sourceMeta.name
  );

  const sourceUnilateral = isUnilateralExercise(sourceMeta);
  const targetUnilateral = isUnilateralExercise(targetMeta);
  const sourceLimitedSingle = sourceMeta.equipment === 'dumbbell' && isLeverageLimitedSingleDumbbell(sourceMeta);
  const targetLimitedSingle = targetMeta.equipment === 'dumbbell' && isLeverageLimitedSingleDumbbell(targetMeta);
  const oneDumbbellFactor =
    targetLimitedSingle && !sourceLimitedSingle
      ? 0.5
      : sourceLimitedSingle && !targetLimitedSingle
      ? 2
      : 1;
  const sideFactor =
    targetUnilateral && !sourceUnilateral
      ? UNILATERAL_LOAD_FRACTION
      : sourceUnilateral && !targetUnilateral
      ? 1 / UNILATERAL_LOAD_FRACTION
      : 1;

  return convertEffectiveToExternalLoad(
    canonicalLoad * sideFactor * oneDumbbellFactor,
    targetMeta.equipment,
    targetMeta.isRdl,
    targetMeta.isWeightedCalisthenic,
    bodyweightEmaKg,
    targetMeta.exerciseId,
    targetMeta.pillar,
    targetMeta.name
  );
}

/**
 * Formats an implement load for clear gym-floor ergonomics:
 * Two-dumbbell lifts store per-hand weight and show e.g. "24kg/DB (48kg total)";
 * single-dumbbell lifts show e.g. "24kg".
 */
export function formatImplementWeightLabel(
  externalWeightKg: number,
  equipment: EquipmentType,
  isWeightedCalisthenic?: boolean,
  exerciseMeta?: { exerciseId?: string; id?: string; name?: string }
): string {
  if (equipment === 'dumbbell') {
    if (exerciseMeta && usesOneDumbbell(exerciseMeta)) {
      return `${externalWeightKg}kg`;
    }
    const combined = Math.round(externalWeightKg * 2 * 10) / 10;
    return `${externalWeightKg}kg/DB (${combined}kg total)`;
  }
  if (equipment === 'bodyweight' && (!isWeightedCalisthenic || externalWeightKg === 0)) {
    return 'Bodyweight';
  }
  if (isWeightedCalisthenic || equipment === 'weighted_bodyweight') {
    return externalWeightKg > 0 ? `BW + ${externalWeightKg}kg` : 'Bodyweight';
  }
  return `${externalWeightKg}kg`;
}

export interface HypertrophyBodyweightPrescription {
  targetReps: number;
  effectiveBwLoadKg: number;
  bwLoadRatio: number;
  tempoCue?: string;
  isHighEnduranceCap: boolean;
  explanation: string;
}

/**
 * Calculates the exact hypertrophy-effective bodyweight reps based on:
 * 1. The lifter's existing strength profile (Canonical Pillar E1RM)
 * 2. 7-Day EMA bodyweight
 * 3. The exercise's biomechanical load fraction (e.g. 64% BW for pushup, 85% for split squat)
 * 4. Target 1–2 RIR threshold for muscle hypertrophy
 */
export function calculateHypertrophyBodyweightReps(
  pillarE1rmKg: number,
  bodyweightEmaKg: number = SEED_BODYWEIGHT_KG,
  exerciseId?: string,
  pillar?: string,
  minReps: number = 8,
  maxReps: number = 20,
  targetRir: number = 2
): HypertrophyBodyweightPrescription {
  const bwLoadRatio = getBodyweightLoadRatio(exerciseId, pillar);
  const effectiveBwLoadKg = Math.round(bodyweightEmaKg * bwLoadRatio * 10) / 10;

  if (pillarE1rmKg <= 0 || effectiveBwLoadKg <= 0) {
    return {
      targetReps: minReps,
      effectiveBwLoadKg,
      bwLoadRatio,
      isHighEnduranceCap: false,
      explanation: `Aim for ${minReps}–${maxReps} reps.`,
    };
  }

  // E1RM = W_eff * (1 + (Reps + RIR)/30)
  // Reps = 30 * (E1RM / W_eff - 1) - RIR
  const rawReps = 30 * (pillarE1rmKg / effectiveBwLoadKg - 1) - targetRir;
  const roundedReps = Math.round(rawReps);

  let targetReps: number;
  let tempoCue: string | undefined;
  let isHighEnduranceCap = false;
  let explanation: string;

  if (roundedReps > 30) {
    // Advanced lifter: performing >30 reps causes endurance/cardiovascular limitation.
    // Cap target reps at 25-30 and prescribe high-tension tempo & paused stretch!
    targetReps = Math.min(30, Math.max(20, maxReps));
    isHighEnduranceCap = true;
    tempoCue = 'Lower for 3 seconds and pause 2 seconds at the bottom';
    explanation = `You're strong for this move (estimated max ${Math.round(pillarE1rmKg)} kg vs about ${effectiveBwLoadKg} kg of bodyweight load). Do ${targetReps} reps, lowering for 3 seconds and pausing 2 seconds at the bottom, so it builds muscle rather than endurance.`;
  } else if (roundedReps >= minReps) {
    targetReps = roundedReps;
    if (targetReps >= 18) {
      tempoCue = 'Lower for 3 seconds';
    }
    explanation = `Set from your ${Math.round(pillarE1rmKg)} kg estimated max and ${bodyweightEmaKg} kg bodyweight (about ${effectiveBwLoadKg} kg of load). Do ${targetReps} reps, stopping with 1–2 in the tank.`;
  } else {
    // Bodyweight movement provides heavy mechanical tension (e.g. pullups for untrained)
    targetReps = minReps;
    explanation = `This move is already heavy for you (about ${effectiveBwLoadKg} kg of load vs a ${Math.round(pillarE1rmKg)} kg estimated max). Aim for ${minReps} clean reps, stopping with 1–2 in the tank.`;
  }

  return {
    targetReps,
    effectiveBwLoadKg,
    bwLoadRatio,
    tempoCue,
    isHighEnduranceCap,
    explanation,
  };
}

/**
 * The one Epley step every estimated max uses: reps in the tank count as reps that could have been
 * done, with their credit halved above 12 reps and the total capped at MAX_E1RM_REPS_FROM_FAILURE
 * (a true single at 0 in the tank equals the weight). No eligibility gate and no load conversion:
 * `calculateE1RM` adds both. Unrounded, so callers that compare or invert it stay exact.
 */
export function epleyOneRepMax(
  weightKg: number,
  reps: number,
  rir: number = 0,
  denominator: number = DEFAULT_EPLEY_DENOMINATOR
): number {
  if (weightKg <= 0 || reps <= 0) return 0;
  const repsFromFailure = epleyRepCredit(reps, rir);
  return repsFromFailure <= 1 ? weightKg : weightKg * (1 + repsFromFailure / denominator);
}

/** Reps a set counts for in Epley: reps plus reps in the tank (half credit above 12 reps), capped at MAX_E1RM_REPS_FROM_FAILURE. */
export function epleyRepCredit(reps: number, rir: number = 0): number {
  const safeReps = Math.max(0, reps);
  const clampedRir = Math.max(0, rir);
  const effectiveRir = safeReps > HIGH_REP_RIR_DAMPEN_THRESHOLD ? clampedRir * 0.5 : clampedRir;
  return Math.min(safeReps + effectiveRir, MAX_E1RM_REPS_FROM_FAILURE);
}

/** Epley inverted: the reps to failure at `weightKg` for a given estimated max (unrounded, 0 when the weight is the max or more). */
export function epleyRepsAtLoad(oneRepMaxKg: number, weightKg: number): number {
  if (weightKg <= 0 || oneRepMaxKg <= weightKg) return 0;
  return DEFAULT_EPLEY_DENOMINATOR * (oneRepMaxKg / weightKg - 1);
}

/** The reps at `weightKg` (leaving `rir` in the tank) that reach `oneRepMaxKg` by the same Epley step, rounded up. */
export function epleyRepsToReach(oneRepMaxKg: number, weightKg: number, rir: number = 0): number {
  if (weightKg <= 0 || oneRepMaxKg <= weightKg) return 1;
  return Math.ceil(epleyRepsAtLoad(oneRepMaxKg, weightKg) - Math.max(0, rir));
}

/**
 * RIR-Adjusted Estimated 1RM (E1RM):
 * Formula: E1RM = Weight * (1 + (Reps + EffectiveRIR) / 30)
 *
 * Restricted to sets logged at <= 3 RIR (returns 0 above 3 RIR), with RIR credit dampened
 * above 12 reps to avoid high-rep E1RM inflation (Halperin et al., 2022).
 */
export function calculateE1RM(
  externalWeightKg: number,
  reps: number,
  rir: number = 0,
  equipment: EquipmentType = 'barbell',
  isRdl?: boolean,
  isWeightedCalisthenic?: boolean,
  bodyweightEmaKg: number = SEED_BODYWEIGHT_KG,
  exerciseId?: string,
  pillar?: string,
  exerciseName?: string
): number {
  if (!isE1rmEligibleSet(reps, rir)) return 0;

  const effectiveWeight = calculateEffectiveLoad(
    externalWeightKg,
    equipment,
    isRdl,
    isWeightedCalisthenic,
    bodyweightEmaKg,
    exerciseId,
    pillar,
    exerciseName
  );

  // Dampened, capped Epley (Halperin et al., 2022; Epley, 1985): epleyOneRepMax.
  return Math.round(epleyOneRepMax(effectiveWeight, reps, rir) * 10) / 10;
}

/**
 * Calculates exact reps needed at working weight to hit a target E1RM:
 * E1RM = Weight * (1 + (Reps + RIR) / 30)
 * => Reps + RIR = 30 * (E1RM / Weight - 1)
 * => Reps = ceil(30 * (E1RM / Weight - 1) - RIR)
 */
export function calculateRepsNeededForTargetE1RM(
  targetE1rmKg: number,
  externalWeightKg: number,
  targetRir: number = 2,
  equipment: EquipmentType = 'barbell',
  isRdl?: boolean,
  isWeightedCalisthenic?: boolean,
  bodyweightEmaKg: number = SEED_BODYWEIGHT_KG,
  exerciseId?: string,
  pillar?: string,
  exerciseName?: string
): number {
  const effectiveWeight = calculateEffectiveLoad(
    externalWeightKg,
    equipment,
    isRdl,
    isWeightedCalisthenic,
    bodyweightEmaKg,
    exerciseId,
    pillar,
    exerciseName
  );

  if (targetE1rmKg <= 0 || effectiveWeight <= 0) return 1;
  if (effectiveWeight >= targetE1rmKg) return 1;

  const safeRir = Math.max(0, targetRir);
  const rawReps = 30 * (targetE1rmKg / effectiveWeight - 1) - safeRir;
  return Math.max(1, Math.ceil(rawReps));
}

/**
 * Reverses E1RM to find what external weight is needed for a specific rep target:
 * Weight = E1RM / (1 + (Reps + RIR) / 30)
 */
export function calculateWeightNeededForTargetE1RM(
  targetE1rmKg: number,
  targetReps: number,
  targetRir: number = 2,
  equipment: EquipmentType = 'barbell',
  isRdl?: boolean,
  isWeightedCalisthenic?: boolean,
  bodyweightEmaKg: number = SEED_BODYWEIGHT_KG,
  exerciseId?: string,
  pillar?: string,
  exerciseName?: string
): number {
  if (targetE1rmKg <= 0 || targetReps <= 0) return 0;
  const repsFromFailure = Math.min(targetReps + Math.max(0, targetRir), MAX_E1RM_REPS_FROM_FAILURE);
  const divisor = 1 + repsFromFailure / 30;
  const effectiveRequired = targetE1rmKg / divisor;

  return convertEffectiveToExternalLoad(
    effectiveRequired,
    equipment,
    isRdl,
    isWeightedCalisthenic,
    bodyweightEmaKg,
    exerciseId,
    pillar,
    exerciseName
  );
}

/**
 * Solves the external weight required on a target implement to preserve a canonical E1RM
 * stimulus at a new (targetReps, targetRir) prescription, accounting for unilateral and
 * single-dumbbell vs paired-dumbbell loading differences.
 */
export function solveTargetWeightForE1RM(
  targetE1rmKg: number,
  targetReps: number,
  targetRir: number,
  sourceMeta: { exerciseId?: string; id?: string; name?: string; equipment: EquipmentType },
  targetMeta: {
    exerciseId?: string;
    id?: string;
    name?: string;
    equipment: EquipmentType;
    isRdl?: boolean;
    isWeightedCalisthenic?: boolean;
    pillar?: string;
  },
  bodyweightEmaKg: number = SEED_BODYWEIGHT_KG
): number {
  if (targetMeta.equipment === 'bodyweight' && !targetMeta.isWeightedCalisthenic) return 0;
  if (targetE1rmKg <= 0 || targetReps <= 0) return 0;

  const sourceUnilateral = isUnilateralExercise(sourceMeta);
  const targetUnilateral = isUnilateralExercise(targetMeta);
  const sourceLimitedSingle = sourceMeta.equipment === 'dumbbell' && isLeverageLimitedSingleDumbbell(sourceMeta);
  const targetLimitedSingle = targetMeta.equipment === 'dumbbell' && isLeverageLimitedSingleDumbbell(targetMeta);
  const oneDumbbellFactor =
    targetLimitedSingle && !sourceLimitedSingle
      ? 0.5
      : sourceLimitedSingle && !targetLimitedSingle
      ? 2
      : 1;
  const sideFactor =
    targetUnilateral && !sourceUnilateral
      ? UNILATERAL_LOAD_FRACTION
      : sourceUnilateral && !targetUnilateral
      ? 1 / UNILATERAL_LOAD_FRACTION
      : 1;

  const repsFromFailure = Math.min(targetReps + Math.max(0, targetRir), MAX_E1RM_REPS_FROM_FAILURE);
  const divisor = 1 + repsFromFailure / 30;
  const effectiveRequired = (targetE1rmKg * sideFactor * oneDumbbellFactor) / divisor;

  return convertEffectiveToExternalLoad(
    effectiveRequired,
    targetMeta.equipment,
    targetMeta.isRdl,
    targetMeta.isWeightedCalisthenic,
    bodyweightEmaKg,
    targetMeta.exerciseId || targetMeta.id,
    targetMeta.pillar,
    targetMeta.name
  );
}

export interface ExerciseEnduranceSlope {
  /** Personalized Epley denominator (clamped to [22, 42]; default 30). Higher = better high-rep endurance. */
  denominator: number;
  /** Number of eligible working sessions inspected for this exercise. */
  sampleCount: number;
  /** Number of valid distinct-rep-bracket pairs that informed the slope. */
  pairCount: number;
  /** True once at least 3 eligible sessions spanning >= 3 reps-to-failure yield a personalized estimate. */
  isPersonalized: boolean;
  /** Plain-English endurance curve label for transparent UI / coach display. */
  profile: 'high_endurance' | 'standard' | 'strength_biased';
  explanation: string;
}

/**
 * Learns an athlete's individual strength-endurance slope per exercise from multi-rep-range
 * training history (Nuzzo et al., 2024: individual reps-at-%1RM slopes vary widely across lifts
 * and lifters, e.g. leg press vs. overhead press).
 *
 * Uses exponentially weighted recency pairs across distinct rep brackets (separation >= 3 RTF)
 * with empirical-Bayes shrinkage toward the population Epley denominator (30), clamped safely
 * to [22, 42]. Standard Kilgore E1RM remains deterministic at D = 30; this slope personalizes
 * rep-range transitions and equipment-aware rep-ceiling conversions.
 */
export function learnExerciseEnduranceSlope(
  exerciseId: string,
  workouts: WorkoutSession[]
): ExerciseEnduranceSlope {
  const defaultResult = (sampleCount: number): ExerciseEnduranceSlope => ({
    denominator: DEFAULT_EPLEY_DENOMINATOR,
    sampleCount,
    pairCount: 0,
    isPersonalized: false,
    profile: 'standard',
    explanation: 'Using standard rep-to-load curve until more multi-rep-range history is logged.',
  });

  if (!exerciseId || !workouts || workouts.length === 0) return defaultResult(0);

  const ordered = workouts
    .filter((w) => w.completed)
    .sort((a, b) => (a.completedAt || a.date).localeCompare(b.completedAt || b.date));

  type Sample = { weight: number; rtf: number; sessionIdx: number };
  const samples: Sample[] = [];

  for (const w of ordered) {
    const ex = w.exercises.find((e) => e.exerciseId === exerciseId);
    if (!ex) continue;
    let bestInSession: { weight: number; rtf: number; score: number } | null = null;
    for (const s of ex.sets) {
      if (!isDoneWorkingSet(s)) continue;
      const weight = setWeightKg(s);
      const reps = s.actualReps ?? s.targetReps ?? 0;
      const rawRir = Math.max(0, Math.min(MAX_LOGGABLE_RIR, s.actualRir ?? s.targetRir ?? 2));
      if (weight <= 0 || reps < 1 || reps > 20 || rawRir > MAX_E1RM_RIR) continue;
      const effectiveRir = reps > HIGH_REP_RIR_DAMPEN_THRESHOLD ? rawRir * 0.5 : rawRir;
      const rtf = reps + effectiveRir;
      const score = weight * (1 + rtf / DEFAULT_EPLEY_DENOMINATOR);
      if (!bestInSession || score > bestInSession.score) {
        bestInSession = { weight, rtf, score };
      }
    }
    if (bestInSession) {
      samples.push({ weight: bestInSession.weight, rtf: bestInSession.rtf, sessionIdx: samples.length });
    }
  }

  if (samples.length < 3) return defaultResult(samples.length);

  const rtfs = samples.map((s) => s.rtf);
  if (Math.max(...rtfs) - Math.min(...rtfs) < 3) {
    return defaultResult(samples.length);
  }

  // Evaluate recent cross-rep-bracket pairs (within 10 sessions of each other so long-term strength
  // gain doesn't masquerade as endurance slope).
  const latestIdx = samples.length - 1;
  let weightedSum = 0;
  let totalWeight = 0;
  let pairCount = 0;

  for (let i = 0; i < samples.length; i++) {
    for (let j = i + 1; j < samples.length; j++) {
      const a = samples[i];
      const b = samples[j];
      if (b.sessionIdx - a.sessionIdx > 10) continue;
      const heavier = a.weight > b.weight ? a : b;
      const lighter = a.weight > b.weight ? b : a;
      const weightDiff = heavier.weight - lighter.weight;
      const rtfDiff = lighter.rtf - heavier.rtf;
      if (weightDiff <= 0.25 || rtfDiff < 3) continue;

      const rawD = (lighter.weight * lighter.rtf - heavier.weight * heavier.rtf) / weightDiff;
      if (!Number.isFinite(rawD) || rawD < 10 || rawD > 70) continue;

      const clampedPairD = Math.max(18, Math.min(48, rawD));
      const recencyAge = latestIdx - Math.max(a.sessionIdx, b.sessionIdx);
      const recencyWeight = Math.pow(0.85, recencyAge);
      const separationWeight = Math.min(2, rtfDiff / 4);
      const pairWeight = recencyWeight * separationWeight;

      weightedSum += clampedPairD * pairWeight;
      totalWeight += pairWeight;
      pairCount++;
    }
  }

  if (pairCount === 0 || totalWeight <= 0) return defaultResult(samples.length);

  // Empirical-Bayes shrinkage toward standard 30 with prior strength k = 2.0
  const PRIOR_WEIGHT = 2.0;
  const shrunk = (weightedSum + PRIOR_WEIGHT * DEFAULT_EPLEY_DENOMINATOR) / (totalWeight + PRIOR_WEIGHT);
  const denominator = Math.round(Math.max(22, Math.min(42, shrunk)) * 10) / 10;

  const profile: ExerciseEnduranceSlope['profile'] =
    denominator >= 33 ? 'high_endurance' : denominator <= 27 ? 'strength_biased' : 'standard';

  const explanation =
    profile === 'high_endurance'
      ? `Learned higher rep endurance on this lift (slope ${denominator} vs 30 standard) — higher-rep sets hold weight closer to your heavy sets.`
      : profile === 'strength_biased'
      ? `Learned steeper rep drop-off on this lift (slope ${denominator} vs 30 standard) — load adjustments scale more conservatively when reps rise.`
      : `Your rep-to-load curve on this lift tracks close to standard (slope ${denominator}).`;

  return {
    denominator,
    sampleCount: samples.length,
    pairCount,
    isPersonalized: true,
    profile,
    explanation,
  };
}

export interface BarbellBenchmarksKg {
  benchKg: number;
  ohpKg: number;
  rowKg: number;
  lowerKg: number;
}

/**
 * Extracts the athlete's strongest completed barbell working weights per movement group
 * so combined-dumbbell detection protects legitimate elite lifters while catching un-halved
 * pair totals on intermediate/recreational accounts.
 */
export function extractBarbellBenchmarksKg(workouts: WorkoutSession[]): BarbellBenchmarksKg {
  const out: BarbellBenchmarksKg = { benchKg: 0, ohpKg: 0, rowKg: 0, lowerKg: 0 };
  for (const w of workouts) {
    if (!w.completed) continue;
    for (const ex of w.exercises) {
      if (ex.equipment !== 'barbell' || ex.isIsolation) continue;
      for (const s of ex.sets) {
        if (!isDoneWorkingSet(s)) continue;
        const wt = setWeightKg(s);
        if (wt <= 0) continue;
        if (ex.pillar === 'Horizontal Push') out.benchKg = Math.max(out.benchKg, wt);
        else if (ex.pillar === 'Vertical Push') out.ohpKg = Math.max(out.ohpKg, wt);
        else if (ex.pillar === 'Horizontal Pull') out.rowKg = Math.max(out.rowKg, wt);
        else if (ex.pillar === 'Squat' || ex.pillar === 'Hinge') out.lowerKg = Math.max(out.lowerKg, wt);
      }
    }
  }
  return out;
}

/**
 * Returns true when a stored per-hand weight on a paired two-dumbbell exercise is almost certainly
 * an un-halved combined pair total (e.g. 46.5–60 kg logged as per-dumbbell Incline DB Press when
 * barbell bench working sets are <105 kg), while leaving legitimate elite lifters untouched.
 */
export function isLikelyCombinedTwoDumbbellWeight(
  weightKg: number,
  ex: {
    equipment?: EquipmentType;
    exerciseId?: string;
    id?: string;
    name?: string;
    pillar?: string;
    isIsolation?: boolean;
  },
  benchmarks: BarbellBenchmarksKg
): boolean {
  if (weightKg <= 0 || ex.equipment !== 'dumbbell' || !usesTwoDumbbells(ex)) return false;

  const idAndName = `${ex.exerciseId || ex.id || ''} ${ex.name || ''}`.toLowerCase();
  const isLateralOrRear = /(lateral|rear[- ]?delt|y[- ]?fly|reverse[- ]?fly)/.test(idAndName);
  const isIso = Boolean(ex.isIsolation) || /(curl|fly|flye|skullcrusher|extension|lateral|rear[- ]?delt)/.test(idAndName);

  if (isLateralOrRear) {
    return weightKg >= 18 && benchmarks.benchKg < 130;
  }
  if (isIso) {
    return weightKg >= 24 && benchmarks.benchKg < 120;
  }
  if (ex.pillar === 'Horizontal Push') {
    if (benchmarks.benchKg >= 40 && weightKg >= 35 && weightKg > benchmarks.benchKg * 0.65) {
      return true;
    }
    return weightKg >= 42 && (benchmarks.benchKg === 0 || benchmarks.benchKg < 105 || weightKg > benchmarks.benchKg * 0.58);
  }
  if (ex.pillar === 'Vertical Push') {
    if (benchmarks.ohpKg >= 25 && weightKg >= 24 && weightKg > benchmarks.ohpKg * 0.65) {
      return true;
    }
    return weightKg >= 30 && (benchmarks.ohpKg === 0 ? benchmarks.benchKg < 115 : weightKg > benchmarks.ohpKg * 0.58);
  }
  if (ex.pillar === 'Horizontal Pull') {
    if (benchmarks.rowKg >= 40 && weightKg >= 36 && weightKg > benchmarks.rowKg * 0.65) {
      return true;
    }
    return weightKg >= 44 && (benchmarks.rowKg === 0 ? benchmarks.benchKg < 115 : weightKg > benchmarks.rowKg * 0.62);
  }
  if (ex.pillar === 'Squat' || ex.pillar === 'Hinge') {
    return weightKg >= 48 && (benchmarks.lowerKg === 0 || benchmarks.lowerKg < 150 || weightKg > benchmarks.lowerKg * 0.55);
  }
  return false;
}

export interface CombinedDumbbellWarning {
  exerciseName: string;
  exampleWeightKg: number;
  flaggedExerciseCount: number;
}

/**
 * Inspects imported workouts to warn when paired two-dumbbell exercises look like combined pair
 * totals rather than per-dumbbell weights, so the athlete can flip the divide-by-2 toggle before importing.
 */
export function detectLikelyCombinedTwoDumbbellImport(
  workouts: WorkoutSession[]
): CombinedDumbbellWarning | null {
  const benchmarks = extractBarbellBenchmarksKg(workouts);
  const flaggedNames = new Set<string>();
  let worst: { name: string; weightKg: number } | null = null;

  for (const w of workouts) {
    for (const ex of w.exercises) {
      if (ex.equipment !== 'dumbbell' || !usesTwoDumbbells(ex)) continue;
      for (const s of ex.sets) {
        if (!isWorkingSet(s)) continue;
        const wt = setWeightKg(s);
        if (isLikelyCombinedTwoDumbbellWeight(wt, ex, benchmarks)) {
          flaggedNames.add(ex.name);
          if (!worst || wt > worst.weightKg) {
            worst = { name: ex.name, weightKg: wt };
          }
        }
      }
    }
  }

  if (!worst) return null;
  return {
    exerciseName: worst.name,
    exampleWeightKg: Math.round(worst.weightKg * 10) / 10,
    flaggedExerciseCount: flaggedNames.size,
  };
}

/** The exercise fields the best-set estimate reads (a logged session of one exercise). */
export interface E1rmSessionShape {
  exerciseId: string;
  name?: string;
  equipment: EquipmentType;
  pillar?: string;
  isRdl?: boolean;
  isWeightedCalisthenic?: boolean;
  sets: Array<SetShape & { actualRir?: number; targetRir?: number }>;
}

/**
 * The best estimated max across one exercise's logged working sets (timed sets never count).
 * The one rule for "best E1RM this session" on every screen, summary and AI fact.
 */
export function bestSessionE1rmKg(
  ex: E1rmSessionShape,
  bodyweightKg: number,
  opts: { maxReps?: number } = {}
): number {
  let best = 0;
  for (const s of ex.sets) {
    if (!isStrengthSet(s)) continue;
    const reps = s.actualReps ?? 0;
    if (opts.maxReps !== undefined && reps > opts.maxReps) continue;
    const e = calculateE1RM(
      setWeightKg(s),
      reps,
      s.actualRir ?? s.targetRir ?? 2,
      ex.equipment,
      ex.isRdl,
      ex.isWeightedCalisthenic,
      bodyweightKg,
      ex.exerciseId,
      ex.pillar,
      ex.name
    );
    if (e > best) best = e;
  }
  return best;
}
