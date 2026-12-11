/**
 * Authoritative Hypertrophy Volume Landmarks Engine
 * Based on peer-reviewed exercise science & physiology:
 * - Dr. Mike Israetel (Renaissance Periodization Volume Landmarks)
 * - Dr. Brad Schoenfeld (Science and Development of Muscle Hypertrophy)
 * - Dr. Eric Helms (Muscle and Strength Training Pyramids)
 * 
 * Replaces simplistic blanket volume recommendations with physiological,
 * muscle-specific Volume Landmarks:
 * - MV:  Maintenance Volume (preserve mass)
 * - MEV: Minimum Effective Volume (initiate adaptation)
 * - MAV: Maximum Adaptive Volume (optimal hypertrophic sweet spot)
 * - MRV: Maximum Recoverable Volume (fatigue ceiling / overreaching threshold)
 */
import type { ExperienceLevel } from './types';

export interface MuscleVolumeLandmark {
  key: string;
  displayName: string;
  mv: number;        // Maintenance Volume (sets/week)
  mev: number;       // Minimum Effective Volume (sets/week)
  mavMin: number;    // Maximum Adaptive Volume lower boundary (sets/week)
  mavMax: number;    // Maximum Adaptive Volume upper boundary (sets/week)
  mrv: number;       // Maximum Recoverable Volume (sets/week)
  frequencyMin: number; // Minimum optimal frequency (days/week)
  frequencyMax: number; // Maximum optimal frequency (days/week)
  category: 'High Volume Responder' | 'Moderate Tolerance' | 'Fatigue / Damage Sensitive' | 'High Compound Crossover';
  recoveryKineticsHours: number; // Typical localized recovery window
  fiberProfile: string;
  scientificRationale: string;
  recommendedRepRanges: string;
}

export type VolumeStatus = 
  | 'below_mv'     // Below maintenance volume for a trained lifter
  | 'maintenance'  // Preserving existing tissue
  | 'effective'    // Above MEV, stimulating modest growth
  | 'optimal_mav'  // In the physiological sweet spot
  | 'near_mrv'     // High strain, approaching overreaching
  | 'above_mrv';   // Above maximum recoverable volume (more fatigue than growth)

/**
 * Authoritative science-backed volume landmarks for every major muscle group
 */
export const HYPERTROPHY_VOLUME_LANDMARKS: Record<string, MuscleVolumeLandmark> = {
  SideDelts: {
    key: 'SideDelts',
    displayName: 'Side Shoulders',
    mv: 6,
    mev: 8,
    mavMin: 16,
    mavMax: 26,
    mrv: 30,
    frequencyMin: 3,
    frequencyMax: 5,
    category: 'High Volume Responder',
    recoveryKineticsHours: 24,
    fiberProfile: 'Recovers in about 24 hours',
    scientificRationale: 'Side shoulders put zero strain on your lower back and barely get worked during bench press. Because they recover within 24 hours, they grow best with higher weekly sets (16–26) across 3–5 workouts.',
    recommendedRepRanges: '12–20 reps (cable or dumbbell lateral raises)',
  },
  Calves: {
    key: 'Calves',
    displayName: 'Calves',
    mv: 6,
    mev: 8,
    mavMin: 16,
    mavMax: 24,
    mrv: 28,
    frequencyMin: 3,
    frequencyMax: 5,
    category: 'High Volume Responder',
    recoveryKineticsHours: 24,
    fiberProfile: 'Recovers in about 24 hours',
    scientificRationale: 'Your calves carry your body weight for thousands of steps every day. To make them grow, they need higher weekly volume (16–24 sets) and a 2-second pause in the bottom stretch on every rep.',
    recommendedRepRanges: '10–15 reps (standing), 12–20 reps (seated)',
  },
  RearDelts: {
    key: 'RearDelts',
    displayName: 'Rear Shoulders',
    mv: 6,
    mev: 8,
    mavMin: 14,
    mavMax: 22,
    mrv: 26,
    frequencyMin: 3,
    frequencyMax: 4,
    category: 'High Volume Responder',
    recoveryKineticsHours: 36,
    fiberProfile: 'Recovers in about 36 hours',
    scientificRationale: 'Small muscles that recover quickly. Rows train them too; direct face pulls and reverse flyes add the rest.',
    recommendedRepRanges: '12–20 reps (face pulls, reverse flyes)',
  },
  Back: {
    key: 'Back',
    displayName: 'Back & Lats',
    mv: 8,
    mev: 10,
    mavMin: 14,
    mavMax: 22,
    mrv: 25,
    frequencyMin: 2,
    frequencyMax: 4,
    category: 'Moderate Tolerance',
    recoveryKineticsHours: 48,
    fiberProfile: 'Recovers in about 48 hours',
    scientificRationale: 'Your upper back and lats are a large muscle group that handles a strong mix of vertical pull-ups/pulldowns and horizontal rows.',
    recommendedRepRanges: '6–12 reps (pull-ups & barbell rows), 10–15 reps (cable rows)',
  },
  Chest: {
    key: 'Chest',
    displayName: 'Chest',
    mv: 4,
    mev: 8,
    mavMin: 12,
    mavMax: 18,
    mrv: 20,
    frequencyMin: 1.5,
    frequencyMax: 3,
    category: 'Fatigue / Damage Sensitive',
    recoveryKineticsHours: 60,
    fiberProfile: 'Recovers in about 60 hours',
    scientificRationale: 'Pressing loads the chest through a long range. Beyond about 18 hard sets a week, extra sets add more fatigue than growth for most lifters.',
    recommendedRepRanges: '6–10 reps (barbell press), 8–12 reps (dumbbell or cable press)',
  },
  Quads: {
    key: 'Quads',
    displayName: 'Quads (Front Thighs)',
    mv: 4,
    mev: 6,
    mavMin: 12,
    mavMax: 18,
    mrv: 20,
    frequencyMin: 1.5,
    frequencyMax: 3,
    category: 'Fatigue / Damage Sensitive',
    recoveryKineticsHours: 60,
    fiberProfile: 'Recovers in about 60 hours',
    scientificRationale: 'Heavy squats and leg presses are very demanding on your whole body. A focused 12–18 quality sets per week builds maximum leg size without burning you out.',
    recommendedRepRanges: '6–10 reps (squats), 10–15 reps (leg press or leg extensions)',
  },
  Hamstrings: {
    key: 'Hamstrings',
    displayName: 'Hamstrings',
    mv: 4,
    mev: 6,
    mavMin: 10,
    mavMax: 16,
    mrv: 18,
    frequencyMin: 1.5,
    frequencyMax: 2.5,
    category: 'Fatigue / Damage Sensitive',
    recoveryKineticsHours: 72,
    fiberProfile: 'Recovers in about 72 hours',
    scientificRationale: 'Romanian deadlifts and leg curls create a deep stretch that takes up to 3 days to fully repair. Keep hamstrings in a focused 10–16 set window for best results.',
    recommendedRepRanges: '8–10 reps (Romanian deadlifts), 10–15 reps (seated leg curls)',
  },
  Triceps: {
    key: 'Triceps',
    displayName: 'Triceps',
    mv: 4,
    mev: 6,
    mavMin: 10,
    mavMax: 16,
    mrv: 18,
    frequencyMin: 2,
    frequencyMax: 3,
    category: 'High Compound Crossover',
    recoveryKineticsHours: 48,
    fiberProfile: 'Recovers in about 48 hours',
    scientificRationale: 'Your triceps already work on every bench press and shoulder press. 10–16 total weekly sets, counting half a set for each pressing set, is plenty to grow.',
    recommendedRepRanges: '10–15 reps (cable pushdowns, overhead extensions)',
  },
  Biceps: {
    key: 'Biceps',
    displayName: 'Biceps',
    mv: 4,
    mev: 6,
    mavMin: 12,
    mavMax: 18,
    mrv: 22,
    frequencyMin: 2,
    frequencyMax: 4,
    category: 'Moderate Tolerance',
    recoveryKineticsHours: 36,
    fiberProfile: 'Recovers in about 36 hours',
    scientificRationale: 'Biceps recover fairly quickly after back workouts and respond well to controlled curls with a full stretch at the bottom.',
    recommendedRepRanges: '8–12 reps (dumbbell curls), 10–15 reps (incline or cable curls)',
  },
  Glutes: {
    key: 'Glutes',
    displayName: 'Glutes',
    mv: 2,
    mev: 4,
    mavMin: 10,
    mavMax: 16,
    mrv: 20,
    frequencyMin: 2,
    frequencyMax: 3,
    category: 'Moderate Tolerance',
    recoveryKineticsHours: 48,
    fiberProfile: 'Recovers in about 48 hours',
    scientificRationale: 'Heavily worked during deep squats and deadlifts. Direct hip thrusts or split squats add targeted growth with low back strain.',
    recommendedRepRanges: '8–12 reps (squats, deadlifts, hip thrusts)',
  },
  FrontDelts: {
    key: 'FrontDelts',
    displayName: 'Front Shoulders',
    mv: 0,
    mev: 0,
    mavMin: 4,
    mavMax: 8,
    mrv: 12,
    frequencyMin: 1,
    frequencyMax: 2,
    category: 'High Compound Crossover',
    recoveryKineticsHours: 48,
    fiberProfile: 'Recovers in about 48 hours',
    scientificRationale: 'Already heavily worked during flat bench, incline press, and overhead press. Extra front raises are rarely needed.',
    recommendedRepRanges: '6–10 reps (overhead press, incline press)',
  },
  Core: {
    key: 'Core',
    displayName: 'Core & Abs',
    mv: 0,
    mev: 4,
    mavMin: 8,
    mavMax: 16,
    mrv: 20,
    frequencyMin: 2,
    frequencyMax: 4,
    category: 'Moderate Tolerance',
    recoveryKineticsHours: 36,
    fiberProfile: 'Recovers in about 36 hours',
    scientificRationale: 'Braces your body on heavy lifts, and grows best with 8–16 controlled sets of cable crunches or leg raises.',
    recommendedRepRanges: '12–20 reps (cable crunches, hanging leg raises)',
  },
};

export type VolumeSemanticTone = 'positive' | 'info' | 'warning' | 'danger' | 'neutral';

/**
 * Evaluates the current weekly set volume against scientific landmarks for a given muscle
 */
export function evaluateVolumeStatus(
  muscleKey: string,
  weeklySets: number
): {
  status: VolumeStatus;
  landmark: MuscleVolumeLandmark;
  statusLabel: string;
  tone: VolumeSemanticTone;
  advice: string;
  percentageOfMavMax: number;
} {
  const landmark = HYPERTROPHY_VOLUME_LANDMARKS[muscleKey] || {
    key: muscleKey,
    displayName: muscleKey,
    mv: 4,
    mev: 6,
    mavMin: 10,
    mavMax: 16,
    mrv: 20,
    frequencyMin: 2,
    frequencyMax: 3,
    category: 'Moderate Tolerance' as const,
    recoveryKineticsHours: 48,
    fiberProfile: 'Balanced',
    scientificRationale: 'Balanced weekly set target.',
    recommendedRepRanges: '8–15 reps',
  };

  const percentageOfMavMax = Math.min(125, Math.round((weeklySets / landmark.mavMax) * 100));

  if (weeklySets < landmark.mv) {
    return {
      status: 'below_mv',
      landmark,
      statusLabel: 'Needs More Sets',
      tone: 'danger',
      advice: `You have logged ${weeklySets} sets this week. Aim for at least ${landmark.mev} sets to start building muscle.`,
      percentageOfMavMax,
    };
  }

  if (weeklySets < landmark.mev) {
    return {
      status: 'maintenance',
      landmark,
      statusLabel: 'Maintaining',
      tone: 'neutral',
      advice: `Enough to maintain your current size, but add ${landmark.mev - weeklySets} more sets to trigger new growth.`,
      percentageOfMavMax,
    };
  }

  if (weeklySets < landmark.mavMin) {
    return {
      status: 'effective',
      landmark,
      statusLabel: 'Building',
      tone: 'info',
      advice: `Making steady progress. Add ${landmark.mavMin - weeklySets} sets to reach the ideal ${landmark.mavMin}–${landmark.mavMax} set growth zone.`,
      percentageOfMavMax,
    };
  }

  if (weeklySets <= landmark.mavMax) {
    return {
      status: 'optimal_mav',
      landmark,
      statusLabel: 'In Target Zone',
      tone: 'positive',
      advice: `Right in the sweet spot (${landmark.mavMin}–${landmark.mavMax} sets) for maximum growth and healthy recovery.`,
      percentageOfMavMax,
    };
  }

  if (weeklySets <= landmark.mrv) {
    return {
      status: 'near_mrv',
      landmark,
      statusLabel: 'Near Weekly Limit',
      tone: 'warning',
      advice: `Approaching your weekly recovery limit (${landmark.mrv} sets). Avoid adding extra sets this week.`,
      percentageOfMavMax,
    };
  }

  return {
    status: 'above_mrv',
    landmark,
    statusLabel: 'Over Weekly Limit',
    tone: 'danger',
    advice: `This week's ${weeklySets} sets are above what most lifters recover from (${landmark.mrv} sets). Extra sets past this point add fatigue rather than growth.`,
    percentageOfMavMax,
  };
}

export interface GoalAdaptedVolumeRange {
  minSets: number;
  maxSets: number;
  goalLabel: string;
  frequencyCue: string;
}

/**
 * The athlete's weekly hard-set target for a muscle: one range for every screen, summary and AI fact.
 *
 * Experience (science register `volume-experience-bands`): the landmarks above are intermediate
 * values. People new to lifting grow well on less (Schoenfeld, Ogborn & Krieger, 2017; Pelland et
 * al., 2024: most of the gain comes from the first sets), so a new lifter's range runs from the
 * maintenance volume (MV) to the bottom of the adaptive range (MAV), for every goal.
 *
 * Goal, for intermediate and experienced lifters (Pelland et al., 2024; Helms et al., 2014):
 * - Lean Bulk (Build Muscle): the full adaptive range.
 * - Cut / Recomp (Get Lean): a retention range from about MEV to the lower third of the adaptive range.
 * - Maingain (Stay Lean): a narrower range around the lower half of the adaptive range.
 */
export function getGoalAdaptedVolumeRange(
  muscleKey: string,
  goalPhase: 'Lean Bulk' | 'Cut / Recomp' | 'Maingain' = 'Lean Bulk',
  experienceLevel: ExperienceLevel = 'intermediate'
): GoalAdaptedVolumeRange {
  const landmark = HYPERTROPHY_VOLUME_LANDMARKS[muscleKey] || HYPERTROPHY_VOLUME_LANDMARKS.Back;
  const freq = `${landmark.frequencyMin}–${landmark.frequencyMax}×/wk`;

  if (experienceLevel === 'new') {
    return {
      minSets: landmark.mv,
      maxSets: landmark.mavMin,
      goalLabel: 'New lifter target',
      frequencyCue: `Spread across ${freq}`,
    };
  }

  if (goalPhase === 'Cut / Recomp') {
    const minSets = Math.max(landmark.mv, Math.round(landmark.mev * 0.9));
    const maxSets = Math.max(minSets + 2, Math.round(landmark.mavMin + (landmark.mavMax - landmark.mavMin) * 0.35));
    return {
      minSets,
      maxSets,
      goalLabel: 'Keep-muscle target',
      frequencyCue: `Enough sets across ${freq} to keep your muscle`,
    };
  }

  if (goalPhase === 'Maingain') {
    const minSets = Math.max(landmark.mev, landmark.mavMin - 2);
    const maxSets = Math.max(minSets + 2, Math.round((landmark.mavMin + landmark.mavMax) / 2));
    return {
      minSets,
      maxSets,
      goalLabel: 'Stay-lean target',
      frequencyCue: `Sets spread across ${freq}`,
    };
  }

  return {
    minSets: landmark.mavMin,
    maxSets: landmark.mavMax,
    goalLabel: 'Growth target',
    frequencyCue: `Spread across ${freq} for growth`,
  };
}

/**
 * True when a mesocycle transition simultaneously drops target RIR (closer to failure)
 * and adds working sets. Double progression should hold external load on that exact
 * transition week instead of stacking a third overload variable (load + sets + RIR).
 */
export function isMesocycleLoadHoldTransition(params: {
  sourceTargetRir?: number;
  targetRir?: number;
  sourcePrescribedSetCount: number;
  targetSetCount: number;
}): boolean {
  const { sourceTargetRir, targetRir, sourcePrescribedSetCount, targetSetCount } = params;
  if (sourceTargetRir === undefined || targetRir === undefined) return false;
  return targetRir < sourceTargetRir && targetSetCount > sourcePrescribedSetCount;
}


/**
 * Which weekly-volume muscle key (HYPERTROPHY_VOLUME_LANDMARKS) an exercise's primary muscle counts
 * towards. The one table every screen, summary and AI fact uses.
 */
export const MUSCLE_TO_VOLUME_KEY: Record<string, string> = {
  'Side Delts': 'SideDelts',
  'Rear Delts': 'RearDelts',
  'Front Delts': 'FrontDelts',
  Shoulders: 'FrontDelts',
  Back: 'Back',
  Chest: 'Chest',
  Quads: 'Quads',
  Hamstrings: 'Hamstrings',
  Glutes: 'Glutes',
  Triceps: 'Triceps',
  Biceps: 'Biceps',
  Calves: 'Calves',
  Core: 'Core',
};
