import { PROGRESSION_RULES } from './progressionRules';
import { BLOCK_WEEKS } from './periodization';
import {
  BiometricLog,
  BodyMeasurementSite,
  DesignSystemComponent,
  DesignSystemComponentCategory,
  ExerciseDefinition,
  JointType,
  ReadinessState,
  ResistanceProfile,
  ScientificPrinciple,
  UserProfile,
  WorkoutSession,
  isWhoopConfigured,
} from './types';
import { localDateString, parseLocalDate, DAY_MS, localDateOffset } from '../utils/date';
import { bodyFormatters } from '../utils/units';
import { bodyweightOnDate, calculateEmaSeries, getLatestBodyweightEma, seedBodyweightKg } from './ema';
import { ActivityLog, activeDayDates } from './activeDays';
import { StepsSummary, WhoopSummary, buildStepsSummary, buildWhoopSummary } from './wearableReadings';
import { AthleteGoal, GoalExpectationProfile, PlanGoalStory, buildActivePlanGoalStory, buildAthleteGoals, buildGoalExpectationProfile } from '../services/athleteGoals';
export type { ScientificPrinciple, DesignSystemComponent, DesignSystemComponentCategory };
import { FAT_LOSS_VOLUME_TRIM, HYPERTROPHY_VOLUME_LANDMARKS, MUSCLE_TO_VOLUME_KEY, PER_SESSION_MUSCLE_SET_CAP, getGoalAdaptedVolumeRange } from './hypertrophyVolume';
import { calculateE1RM } from './e1rm';
import { calculateDailyReadiness, currentRecoveryLog, displayRecoveryScore } from './readiness';
import { reportsPainOrDiscomfort } from './safetySignals';
import { activePlanWeekVolume, calculateWeeklyMuscleVolume } from '../services/storage';
import { bestSessionE1rmKg } from './e1rm';
import {
  BODY_MEASUREMENT_SITES,
  RENPHO_SCALE_METRICS,
  RenphoScaleMetricUnitKind,
} from '../services/renphoBluetooth';
import { isDoneWorkingSet, setWeightKg } from './sets';
import { isPlanProgram } from './trainingPlans';

/** Joint-load points per weighted hard set (Treise estimate, needs expert review; docs/EXERCISE_SCIENCE.md). */
export const JOINT_LOAD_POINTS = { compoundSet: 4.2, isolationSet: 2.4, failureSetWeight: 1.25 } as const;
/** Weekly joint-load score at which load reads as moderate or high (out of 100). */
export const JOINT_LOAD_THRESHOLDS = { moderate: 45, high: 72 } as const;
/** Consumer scale body composition only counts as a trend over 12+ weeks and beyond ±2 kg / ±2% (Siedler et al., 2023). */
export const BIA_MIN_SPAN_DAYS = 84;
export const BIA_MIN_CHANGE = 2.0;

export type KgNodeCategory = 'athlete' | 'muscle' | 'joint' | 'biometric' | 'pillar';

export interface KgNode {
  id: string;
  label: string;
  category: KgNodeCategory;
  score: number; // Normalized 0 - 100 health/adaptation score
  status: 'optimal' | 'elevated' | 'warning' | 'under';
  subtitle: string;
  metrics: Record<string, string | number>;
  detailText: string;
}

export interface KgEdge {
  id: string;
  source: string;
  target: string;
  relation: 'STIMULATES' | 'LOADS_JOINT' | 'MODULATES_RECOVERY' | 'DRIVES_ADAPTATION';
  weight: number; // 0.1 - 1.0
  label: string;
}

export interface JointStrainProfile {
  joint: JointType;
  strainScore: number; // 0 - 100
  status: 'Optimal' | 'Moderate Load' | 'High Strain Alert';
  topContributors: string[];
  biomechanicalAdvice: string;
}

export interface MuscleAdaptationProfile {
  muscleKey: string;
  displayName: string;
  weeklySets: number;
  populationMav: [number, number];
  personalizedMav: [number, number];
  lengthenedBiasPct: number; // % of sets in lengthened resistance profile
  avgSfr: number; // 1.0 - 10.0
  e1rmVelocityPct: number; // 6-week progression %
  recommendation: string;
  /** Hard sets the athlete's plan prescribes for this muscle this week (undefined off-plan). */
  plannedSets?: number;
  /** The plan week `weeklySets` and `plannedSets` belong to (on a plan). */
  planWeek?: number;
  /**
   * The one weekly-volume status every surface uses. On a plan the plan's week is the target:
   * 'plan_to_do' (planned sets still to come), 'on_plan', 'over_plan', 'lighter_week', 'not_in_plan'.
   * Off a plan: 'below', 'on_target', 'above' the experience- and goal-adjusted range.
   */
  volumeStatus: MuscleVolumeStatus;
}

export type MuscleVolumeStatus = 'below' | 'on_target' | 'above' | 'plan_to_do' | 'on_plan' | 'over_plan' | 'lighter_week' | 'not_in_plan';

/** Below / on / above target, for checking what a reply claims (plan statuses map onto these). */
export function volumeTargetBand(status: MuscleVolumeStatus): 'below target' | 'on target' | 'above target' {
  if (status === 'below' || status === 'plan_to_do' || status === 'not_in_plan') return 'below target';
  if (status === 'above' || status === 'over_plan') return 'above target';
  return 'on target';
}

export interface CausalInsight {
  id: string;
  category: 'Biomechanical' | 'Autonomic' | 'Hypertrophy' | 'Joint Health';
  title: string;
  impactMetric: string;
  narrative: string;
  actionableStep: string;
}

export interface KgMetricTrend {
  id: string;
  field: keyof BiometricLog;
  label: string;
  shortLabel: string;
  category: 'scale' | 'tape';
  unitKind: RenphoScaleMetricUnitKind | 'length';
  latest?: number;
  latestDate?: string;
  baseline?: number;
  baselineDate?: string;
  delta?: number;
  deltaPct?: number;
  ema7d?: number;
  sampleCount: number;
  direction: 'up' | 'down' | 'flat' | 'empty';
  points: Array<{ date: string; value: number }>;
}

export interface KgBilateralPair {
  id: 'bicep' | 'thigh' | 'calf';
  label: string;
  leftSite: BodyMeasurementSite;
  rightSite: BodyMeasurementSite;
  leftCm?: number;
  rightCm?: number;
  diffCm?: number;
  asymmetryPct?: number;
  dominantSide?: 'left' | 'right' | 'balanced';
  status: 'balanced' | 'mild_asymmetry' | 'notable_asymmetry' | 'insufficient_data';
  summary: string;
}

export interface BodyCompositionKnowledgeProfile {
  scaleTrends: KgMetricTrend[];
  tapeTrends: KgMetricTrend[];
  bilateralSymmetry: KgBilateralPair[];
  recompositionStatus: 'recomp_positive' | 'lean_gain' | 'fat_loss' | 'holding' | 'insufficient_data';
  recompositionSummary: string;
  populatedScaleCount: number;
  populatedTapeCount: number;
  latestScaleDate?: string;
  latestTapeDate?: string;
}

export type KgStepsSummary = StepsSummary;

export type KgWhoopSummary = WhoopSummary;

export interface KgActivitySummary {
  completedWorkouts: number;
  lastWorkoutDate?: string;
  lastWorkoutName?: string;
  loggedActivities: number;
  activitiesLast7d: number;
  /** Days in the last 7 that count as active days (activeDayDates: the streak's and the plan's rule). */
  activeDaysLast7d: number;
  activeMinutesLast7d: number;
}

export type ExerciseNoteCategory =
  | 'pain_discomfort'
  | 'fatigue_heavy'
  | 'strong_easy'
  | 'equipment_setup'
  | 'technique_cue'
  | 'general';

export interface ExerciseNoteEntry {
  exerciseId: string;
  exerciseName: string;
  date: string;
  workoutId: string;
  note: string;
  category: ExerciseNoteCategory;
  readinessState: ReadinessState;
  bestE1rmKg?: number;
  topWeightKg?: number;
  topReps?: number;
}

/**
 * One relationship observed in the athlete's own data, with its evidence: an exercise trained a
 * muscle or involved a joint on a date, or a note was written about an exercise.
 */
export interface KgLink {
  /** Exercise id (or, for NOTED, the workout id the note belongs to). */
  from: string;
  fromLabel: string;
  relation: 'TRAINS' | 'INVOLVES' | 'NOTED';
  /** Muscle volume key, joint name, or exercise id. */
  to: string;
  toLabel: string;
  /** Hard sets (TRAINS), joint-load points added to the joint's weekly score (INVOLVES); undefined for notes. */
  amount?: number;
  date: string;
  /** logged: the athlete's own record; inferred: library joint/muscle data not yet reviewed. */
  source: 'logged' | 'inferred';
  /** For NOTED links: the note's category. */
  noteCategory?: ExerciseNoteCategory;
}

export interface AthleteKnowledgeGraph {
  /** Nodes for the objects present in the athlete's data this week (athlete, muscles, joints, exercises). */
  nodes: KgNode[];
  /** Edges built from `links` (one per distinct relationship, weighted by evidence). */
  edges: KgEdge[];
  /** Every relationship observed in the athlete's data, with dates and amounts. */
  links: KgLink[];
  joints: JointStrainProfile[];
  muscleProfiles: MuscleAdaptationProfile[];
  /**
   * What the athlete is working towards: process goals (train 4 times a week) and outcome goals
   * (each movement's next strength level). See services/athleteGoals.ts.
   */
  goals: AthleteGoal[];
  /**
   * What is realistic for the chosen goal over the active plan, and whether the athlete is tracking
   * on it (the Goal object's `expectation` and `tracking`). Every related card reads this one value.
   */
  goalExpectation: GoalExpectationProfile;
  /**
   * Whether the active plan is getting the athlete to their goal (verdict, the two lines and the road
   * ahead), as the Program page leads with it. The coach's answer, opening and context read this one value.
   */
  planGoalStory: PlanGoalStory;
  bodyComposition: BodyCompositionKnowledgeProfile;
  stepsSummary: KgStepsSummary;
  whoopSummary: KgWhoopSummary;
  activitySummary: KgActivitySummary;
  /** Chronological athlete notes captured on exercise blocks across workouts (newest first). */
  exerciseNotesHistory: ExerciseNoteEntry[];
  insights: CausalInsight[];
  systemicAxialLoadScore: number; // 0 - 100
  lengthenedStimulusRatio: number; // 0 - 100%
  recoveryEfficiencyScore: number; // 0 - 100
}

/**
 * Authoritative Exercise Science & Biomechanical Knowledge Base:
 * Codified mathematical models, exercise physiology laws, and wearable telemetry principles
 * powering deterministic Knowledge Graph grounding for both the app UI and the On-Device AI Coach.
 */
export const EXERCISE_SCIENCE_KNOWLEDGE_BASE: ScientificPrinciple[] = [
  {
    id: 'sp-e1rm',
    topic: 'Estimated max',
    title: 'How your estimated max is worked out',
    formula: 'Estimated max = effective weight × (1 + min(reps + reps in the tank, 15) / 30), from sets stopped with 3 or fewer reps in the tank (reps in the tank count half above 12 reps)',
    scientificRationale:
      'Based on an augmented Epley/Lombardi progression model. Halperin et al. (2022) showed lifters mispredict reps to failure by ~0.95 reps (SD 1.45), with error rising sharply above 12 reps and far from failure. Using only sets logged with 3 or fewer reps in the tank, and counting reps in the tank at half above 12 reps, prevents inflated estimates while keeping heavy compound tracking safe without constant failure training.',
    academicCitation: 'Epley (1985); Lombardi (1989); Zourdos et al. (2016); Halperin et al. (2022)',
    practicalApplication:
      'Treise turns any hard set (3 or fewer reps in the tank) on a main lift into an estimated max, so sets of 5 and sets of 10 compare fairly and can be checked against strength standards. Smaller lifts track your best set instead.',
    keywords: ['rir-adjusted estimated 1-rep max (e1rm)', 'e1rm', '1rm', 'epley', 'lombardi', 'e1rm formula', 'reps in reserve', 'rir', 'one rep max', 'one-rep max', 'rep max', 'estimate max', 'estimated max', 'estimated 1rm', 'estimated strength', 'calculate max', 'strength formula'],
  },
  {
    id: 'sp-goal-expectations',
    topic: 'What is realistic',
    title: 'What your goal can realistically deliver, and how you are tracking',
    formula:
      'Weight change = weekly pace × weeks in your program × your 7-day average weight (gain 0.25–0.5% a week to build muscle, lose 0.5–1% a week to lose fat). Losing fat: about 0.5–1 cm off the waist per kg lost. Main lifts: about 1–2% a week for new lifters, 0.5–1% intermediate, 0.2–0.5% experienced; held while losing fat. Progress since the program began is compared with the change expected by now.',
    scientificRationale:
      'Losing about 0.7% of bodyweight a week kept and built lean mass where 1.4% did not (Garthe et al., 2011), and gaining 0.25–0.5% a week keeps a gain lean (Iraki et al., 2019), so the program’s length sets what is realistic. Strength rises fastest in new lifters and slows with training age (Rhea et al., 2003; Kraemer & Ratamess, 2004). Water and food move weight by about half a kilo day to day, so weight is judged from week 2 and with that margin; strength is not called behind before the heavier weeks, when fatigue hides it.',
    academicCitation: 'Garthe et al. (2011); Iraki et al. (2019); Helms et al. (2014); Rhea et al. (2003); Kraemer & Ratamess (2004)',
    practicalApplication:
      'Treise tells you what your goal can realistically deliver over your program (any length, including one you imported), using your own weight, training history and lifts from before the program, and then whether you are ahead, in line or behind. The Program page, the goal and Body cards and the coach all say the same thing.',
    keywords: ['what is realistic for my goal', 'realistic progress', 'realistic rate of weight loss', 'realistic rate of weight gain', 'how fast should i lose weight', 'how fast should i gain weight', 'how much muscle in 6 weeks'],
  },
  {
    id: 'sp-exercise-order',
    topic: 'Exercise order',
    title: 'Why main lifts come first and smaller lifts come last',
    formula:
      'Primary lifts (compound: squats, presses, deadlifts, rows, pull-ups, lunges) first; secondary lifts (curls, extensions, raises, flyes, core, carries) after. A smaller lift never moves ahead of a main lift.',
    scientificRationale:
      'Lifts done early in a session, while you are fresh, gain more strength than the same lifts done late (Simão et al., 2012; Nunes et al., 2021). Muscle growth is similar whichever order you use, so smaller lifts lose nothing by going last, while a main lift done tired moves less weight and needs more care with technique.',
    academicCitation: 'Simão et al. (2012); Nunes et al. (2021)',
    practicalApplication:
      'Every Treise workout starts with its main lifts and ends with the smaller ones, in every program and after every swap, added exercise or suggestion. You can ask the coach to reorder exercises within each group, and to put a smaller lift first among the smaller lifts.',
    keywords: ['exercise order', 'order of exercises', 'why is this first', 'why are curls last', 'curls first', 'arms first', 'isolation first', 'compound first', 'main lifts first', 'pre-exhaust', 'pre exhaust', 'which exercise first', 'move curls', 'primary lifts', 'secondary lifts'],
  },
  {
    id: 'sp-swap-rules',
    topic: 'Swaps',
    title: 'How swaps and their starting weights are chosen',
    formula:
      'Same muscle and movement first; no added spinal load by default; your own history for the new exercise wins; otherwise starting estimate <= 95% of today\'s, rounded down; single-leg lifts compared per leg including bodyweight; machines and cables calibrate on the first set',
    scientificRationale:
      'A swap should keep training the same muscle with a similar movement, so progress carries over. Loads only transfer approximately between implements (dumbbell bench is roughly 17% below barbell), and single-leg lifts carry bodyweight on the working leg, so conversions start a little lighter than today and are corrected after the first set. Machines and cables vary between gyms, so their weights are never converted. A swap only matches the muscle trained; it is never a judgement about what is safe for pain or an injury.',
    academicCitation: 'Saeterbakken, van den Tillaar & Fimland (2011); Škarabot et al. (2016) on the bilateral deficit',
    practicalApplication:
      'When you swap, Treise suggests the closest match for the same muscle with what is available where you are. If you have done the new exercise before, it uses your own numbers; otherwise it starts slightly lighter than today and adjusts after your first set. If nothing close exists, it labels the option "Closest available". If something hurts, stop and see a doctor or physiotherapist rather than swapping around it.',
    keywords: ['how treise chooses a swap and its starting weight', 'swap', 'swaps', 'swap exercise', 'substitute', 'substitution', 'replacement', 'alternative exercise', 'starting weight after swap', 'why this swap', 'new weight', 'swap weight'],
  },
  {
    id: 'sp-db-multiplier',
    topic: 'Switching equipment',
    title: 'Why dumbbell weights count for more (1.18x)',
    formula:
      'Effective Barbell-Equivalent = Combined Dumbbell Weight × 1.18 (two-dumbbell lifts log per dumbbell, so Combined = 2 × Weight/DB)',
    scientificRationale:
      'Dumbbells require independent neuromuscular control across multiple rotational axes, recruiting rotator cuff and serratus stabilizers while exhibiting a bilateral force deficit compared to a rigid barbell bar.',
    academicCitation: 'Saeterbakken, van den Tillaar & Fimland (2011), J Sports Sci: dumbbell bench 1RM ~17% below barbell, so 1.18x is an approximation',
    practicalApplication:
      'Dumbbells are harder to steady than a barbell, so a dumbbell lift counts for 1.18 times its weight when compared with barbell lifts. Two-dumbbell lifts are logged per dumbbell (24 kg each) and counted as the pair (48 kg × 1.18 = 56.6 kg barbell equivalent); one-dumbbell lifts count that one dumbbell.',
    keywords: ['dumbbell stabilizer multiplier (1.18x)', 'dumbbell', 'dumbbells', 'db', 'dumbbell multiplier', '1.18', '1.18x', 'stabilizer', 'bilateral deficit', 'barbell equivalent', 'barbell vs dumbbell', 'single dumbbell', 'dumbbell bench', 'per dumbbell', 'each dumbbell', 'combined weight', 'one dumbbell', 'two dumbbells'],
  },
  {
    id: 'sp-rdl-multiplier',
    topic: 'Switching equipment',
    title: 'Why Romanian deadlift weights count for more (1.20x)',
    formula: 'Effective Deadlift-Equivalent = RDL Weight × 1.20',
    scientificRationale:
      'The Romanian Deadlift loads the posterior chain (hamstrings, glutes, and erector spinae) under deep eccentric stretch without quad drive from the floor, resulting in ~20% higher posterior chain mechanical tension per unit of load compared to conventional deadlifts.',
    academicCitation: 'Schoenfeld et al. (2020); Escamilla et al. (2000)',
    practicalApplication:
      'Romanian deadlift weight counts for 1.20 times when compared with deadlift standards, at home or in the gym.',
    keywords: ['romanian deadlift (rdl) multiplier (1.20x)', 'rdl', 'romanian deadlift', 'rdl multiplier', 'romanian deadlift multiplier', 'deadlift multiplier', '1.2', '1.20', '1.2x', '1.20x', 'hinge multiplier', 'posterior chain', 'deadlift equivalent'],
  },
  {
    id: 'sp-calisthenics-load',
    topic: 'Estimated max',
    title: 'Counting your bodyweight on pull-ups and dips',
    formula: 'Effective Weight = 7-Day EMA Bodyweight + External Load',
    scientificRationale:
      'Bodyweight movements (pull-ups, chin-ups, dips) lift the athlete’s body mass against gravity. External plate load must be added to smoothed bodyweight to compute true mechanical tension.',
    academicCitation: 'Ronai et al. (2014); Sanchez-Moreno et al. (2020)',
    practicalApplication:
      'On pull-ups and dips you lift your own body, so Treise counts your bodyweight plus any added weight (80 kg body + 10 kg belt = 90 kg).',
    keywords: ['weighted calisthenics total mass equation', 'pullup', 'pull-up', 'chin-up', 'dip', 'calisthenics', 'bodyweight load', 'weighted pullup', 'external load', 'calisthenics load'],
  },
  {
    id: 'sp-ema-bw',
    topic: 'Strength levels',
    title: 'Your 7-day average weight',
    formula: 'EMA_today = (Weight_today × 0.25) + (EMA_yesterday × 0.75)',
    scientificRationale:
      'Daily scale weight fluctuates by 1–3 kg due to glycogen storage (1g glycogen binds ~3g water), sodium-potassium fluid shifts, and gastrointestinal transit. A 7-day EMA dampens high-frequency noise to reveal true tissue changes.',
    academicCitation: 'Morton et al. (2018); Helms et al. (2014)',
    practicalApplication:
      'Each weigh-in counts for a quarter and your running average for the rest, so a day of water swing barely moves it. Your strength levels use this average, not a single day\'s weight.',
    keywords: ['7-day bodyweight exponential moving average (ema)', 'ema', 'bodyweight', 'average', 'scale weight', 'water retention', 'glycogen', 'smoothing', '7-day', 'body weight average'],
  },
  {
    id: 'sp-dots-polynomial',
    topic: 'Strength levels',
    title: 'DOTS score: comparing strength across bodyweights',
    formula: 'DOTS = estimated max (kg) × (500 / (A·w⁴ + B·w³ + C·w² + D·w + E))',
    scientificRationale:
      'Eliminates allometric scaling bias. Pure strength-to-weight ratios (e.g. 2x bodyweight) unfairly penalize heavier lifters due to the square-cube law (muscle cross-sectional area scales with length squared, but mass scales with length cubed). DOTS mathematically normalizes strength across all bodyweights.',
    academicCitation: 'International Powerlifting Federation (IPF) Scientific Commission (2019)',
    practicalApplication:
      'One score that adjusts for bodyweight, so heavier and lighter lifters compare fairly.',
    keywords: ['official international dots polynomial', 'dots', 'polynomial', 'relative strength', 'ipf', 'powerlifting', 'formula', 'allometric', 'coefficient', 'dots score', 'strength score', 'strength-to-weight'],
  },
  {
    id: 'sp-6-pillars',
    topic: 'Strength levels',
    title: 'Strength levels, balance and left/right differences',
    formula:
      'Level: best estimated max vs Kilgore standard for sex, bodyweight class and age (Untrained → Elite, I–IV each). Chin-up (bodyweight included) ≈ 81% of bench for men (Poliquin, 1999); sex-adjusted guideline (~105% of bench, caveated) for women. Symmetry = weaker side ÷ stronger side, flagged under 90%.',
    scientificRationale:
      "Squat, deadlift, bench press and standing press levels use Dr Lon Kilgore's performance standards (ExRx.net), built from nearly 70 years of weightlifting and powerlifting performance data for adults, by sex, bodyweight class and age group (18–39, 40–49, 50–59, 60–69). Chin-ups use Charles Poliquin's structural balance ratio (81% of close-grip bench, bodyweight included) for men; because Poliquin's 1999 sample was male athletes and female bench-to-bodyweight norms are lower, Treise uses a sex-adjusted ~105% guideline for women with an explicit caveat, and supports counterweight-assisted chin-ups cleanly. Rows have no published standard, so they get no level. Large gaps between movements and left/right differences under 90% are flagged: 90% limb symmetry is the line used in return-to-sport criteria (Grindem et al., 2016).",
    academicCitation:
      'Kilgore L. Strength performance standards, ExRx.net; Poliquin C. Achieving Structural Balance, T-Nation (1999); Grindem H et al., Br J Sports Med 2016;50:804–808; van den Hoek DJ et al., J Sci Med Sport 2024;27(10):734–742 (normative powerlifting data, 809,986 entries).',
    practicalApplication:
      'Progress → Strength standards shows your level on each lift (Tested when it came from the standard lift for 5 reps or fewer, otherwise Estimated), how it has changed since you first logged each lift, and a Balance card for imbalances between lifts and weaker sides. Log single-arm and single-leg sets with "Log each side".',
    keywords: ['strength levels, balance and left/right symmetry', 
      '6 pillars', 'pillars', 'standard', 'standards', 'tier', 'tiers', 'strength tier', 'strength tiers', 'sub-tier',
      'untrained', 'novice', 'intermediate', 'advanced', 'elite', 'strength level', 'strength levels', 'strength standards',
      'squat standard', 'bench standard', 'deadlift standard', 'press standard', 'overhead press standard', 'ohp standard',
      'chin-up standard', 'pull-up standard', 'kilgore', 'poliquin', 'exrx', 'grindem', '81%', '90%', 'age group',
      'bodyweight class', 'weight class', 'frameworks', 'structural balance', 'imbalance', 'asymmetry', 'symmetry',
      'left vs right', 'left side', 'right side', 'unilateral', 'single-arm', 'single-leg', 'limb symmetry',
      'tested', 'estimated', 'tested vs estimated', 'level',
    ],
  },
  {
    id: 'sp-autonomic-readiness',
    topic: 'Recovery',
    title: 'Your daily recovery score (Fitbit, Whoop, Health Connect)',
    formula: 'Readiness = 0.50·Z_ln(HRV) - 0.30·Z_RHR + 0.20·((Sleep - 7.5)/1.5)',
    scientificRationale:
      'Nighttime Heart Rate Variability (log-transformed HRV RMSSD to normalize right-skewed autonomic distributions) and Resting Heart Rate (RHR) benchmarked against a 14-day rolling baseline reflect parasympathetic autonomic nervous system balance. Telemetry from Fitbit, Whoop 4.0, or Android Health Connect tracks systemic recovery. Suppressed HRV combined with elevated resting pulse signals central nervous system fatigue and incomplete microtrauma repair.',
    academicCitation: 'Plews et al. (2013); Buchheit (2014); Altini & Plews (2021); Whoop 4.0 Telemetry Validation (2022)',
    practicalApplication:
      'Your recovery score sets the day: high (a good day to push for a new best), normal (train as planned) or low (weights and reps hold at last time\'s, with an opt-in to lift about 5% lighter; sets never drop). Works with Pixel Watch, Fitbit, Whoop or Health Connect.',
    keywords: ['daily readiness z-score & wearable telemetry (fitbit, whoop, android health connect)', 
      'readiness', 'z-score', 'hrv', 'heart rate variability', 'hrv baseline', '14-day baseline', 'rmssd',
      'resting hr', 'resting heart rate', 'rhr', 'sleep', 'amber shield', 'primed', 'recovery', 'recovery score',
      'pixel watch', 'fitbit', 'whoop', 'health connect', 'android health connect', 'autonomic', 'parasympathetic',
      'readiness score', 'wearable',
    ],
  },
  {
    id: 'sp-double-progression',
    topic: 'Progression',
    title: 'Double progression: add reps, then weight',
    formula: `Every set at the top of the rep range with >= ${PROGRESSION_RULES.minRirForProgress} rep in the tank (or the planned 0 in the tank) -> +${PROGRESSION_RULES.barbellIncrementKg} kg barbell / +${PROGRESSION_RULES.dumbbellIncrementKg} kg dumbbell per hand / +${PROGRESSION_RULES.otherIncrementKg} kg machine and cable (reps reset to bottom); inside the range across all sets -> same weight, +${PROGRESSION_RULES.repStep} rep until every set reaches the top; any working set below the bottom of the rep range -> reduce weight to match capacity (at least 1 step) and reset to bottom; ground-out sets with 0 in the tank or low recovery -> hold weight; never more than +${Math.round(PROGRESSION_RULES.maxSessionIncreaseFraction * 100)}% plus one step per session`,
    scientificRationale:
      'Prevents both premature load jumps and chronically heavy grinding below the target repetition zone. Lifters first earn the bottom of the rep range across all working sets (dropping weight slightly if any set falls short of the minimum), accumulate repetitions at that constant load until every set hits the top of the range with 1+ RIR, and only then add load and reset to the bottom.',
    academicCitation: 'Helms, Morgan & Valdez (2019); Israetel, Feather & Helms (2020)',
    practicalApplication:
      `Double progression tells you exactly what to lift on each set across any rep range (for example 6–8). If you cannot hit the bottom (6) on every set, weight comes down so all sets stay in range; if every set hits at least 6, weight stays the same while you build toward 8 across every set; once every set hits 8 with a rep or two in the tank, weight steps up by ${PROGRESSION_RULES.barbellIncrementKg} kg (${PROGRESSION_RULES.dumbbellIncrementKg} kg per dumbbell) and reps reset to 6. In fixed-rep 6-week program workouts, hitting the target on every set steps weight up, while missing drops weight to match what you lifted.`,
    keywords: ['double progression auto-regulation logic', 'double progression', 'progression', 'add weight', 'add rep', 'rep range', 'auto-regulation', 'overload', 'progressive overload'],
  },
  {
    id: 'sp-muscle-progress',
    topic: 'Progress tracking',
    title: 'Measuring progress per muscle: sets, strength and size',
    formula:
      'Weekly hard sets (<= 3 reps in reserve; main muscle 1 set, helping muscle 0.5) vs personal target; strength index = 100 x chain of weekly weighted mean (best estimated max this week / previous best) per exercise (main 1, helper 0.5; sets over 15 reps excluded); size = tape measurement for the muscle',
    scientificRationale:
      'Muscle growth rises with weekly hard sets up to a point (dose-response), and sets where a muscle only assists count about half. Strength is specific to each exercise, so each lift is compared only with itself and the changes are averaged, which keeps the index honest when exercises are swapped. Circumference is the most practical sign of actual size change. Together they separate what drove growth, what the muscle can now do, and what changed.',
    academicCitation: 'Schoenfeld, Ogborn & Krieger (2017); Baz-Valle et al. (2022); Pelland et al. (2026)',
    practicalApplication:
      "The Progress tab's Muscles view shows, for each muscle, this week's hard sets against your target, a strength index that starts at 100, and its tape measurement when you log one. Each exercise card shows this week's sets for its main muscle.",
    keywords: ['measuring progress per muscle: sets, strength and size', 'muscle progress', 'progress per muscle', 'muscle group', 'weekly sets', 'strength index', 'hypertrophy tracking'],
  },
  {
    id: 'sp-starter-plan',
    topic: 'Plans',
    title: 'The 6-week starter program: 4 sessions a week, set for your goal',
    formula:
      `24 sessions = 6 weeks x 4. Default: 3 full-body workouts (A and B alternating) + 1 active day (any ride, run, walk, swim or class of 20+ minutes). Or: 4 upper/lower workouts with the same weekly sets per muscle. Weeks follow the training block: ${BLOCK_WEEKS.map((w) => `week ${w.week} ${w.name.toLowerCase()} (${w.rule.toLowerCase()})`).join('; ')}. Reps: big lifts 6-10 (Get Lean 5-8), other compounds 8-12 (Get Lean 6-10), isolation 10-15, small muscles 12-20.`,
    scientificRationale:
      'In new gym members, exercising at least 4 times a week for 6 weeks was the minimum linked to forming an exercise habit, and any exercise counted. Muscle growth depends on hard sets per muscle and training each muscle about twice a week, which 3 full-body days provide; spreading the same weekly sets over 4 days gives similar growth. New lifters progress well on 2-3 lifting days. Loads from about 6 to 20 reps build muscle when sets finish close to failure. When losing fat, keeping the weights heavy without adding volume holds on to strength and muscle while eating less.',
    academicCitation:
      'Kaushal & Rhodes (2015); ACSM Progression Models (2009); Schoenfeld, Ogborn & Krieger (2016, 2017); Schoenfeld et al. (2017, 2019); Helms et al. (2014); Murphy & Koehler (2022); Refalo et al. (2023)',
    practicalApplication:
      'Each week has 4 sessions. By default that is 3 lifting workouts we set for you plus 1 active day of anything you enjoy; a watch or Health Connect can add the active day automatically. If you can lift 4 days, choose 4 shorter upper and lower body workouts instead. If you have no lifting data yet, week 1 is calibration: you find your starting weights and week 2 onwards is set from them. Importing your past workouts or lift maxes (in onboarding or from the Program page) skips calibration. Then come accumulation (sets and effort build to week 4), intensification (week 5: heavier loads, fewer reps) and realisation (week 6: a deload). Missing a day never resets the program.',
    keywords: ['the 6-week starter program: 4 sessions a week, set for your goal', 'starter program', 'plan', 'program', 'full body', '3 days', 'three days', '4 days', 'four days', 'active day', 'habit', 'cardio', 'cycling', 'beginner', 'frequency', 'how often', 'split', 'lose fat', 'build muscle', 'stay lean', 'goal'],
  },
  {
    id: 'sp-hypertrophy-landmarks',
    topic: 'Weekly sets',
    title: 'How many sets a week each muscle needs',
    formula: `Weekly hard sets, building muscle: ${Object.values(HYPERTROPHY_VOLUME_LANDMARKS).map((l) => `${l.displayName} ${l.mavMin}–${l.mavMax}`).join(', ')}; losing fat trims each range by ${Math.round(FAT_LOSS_VOLUME_TRIM * 100)}%`,
    scientificRationale:
      'Different muscles possess radically divergent fiber type composition, eccentric stretch microtrauma, and axial CNS strain. Side delts (zero axial load, fatigue-resistant) thrive on 20+ weekly sets; hamstrings (fast-twitch dominant, severe stretch damage) exceed MRV past 16–18 sets. Primary muscles earn 1 hard set per working set at <= 3 RIR, while synergistic assisting muscles earn 0.5 sets.',
    academicCitation: 'Schoenfeld, Ogborn & Krieger (2017); Israetel et al. (2019); Pelland et al. (2026)',
    practicalApplication:
      'Treise shows each muscle\'s weekly sets on a scale. Below the minimum effective volume (chest: 8 sets) is too few to grow; from there it is enough to grow; the usual range (chest: 12–18) grows the most; past it, extra sets mostly add tiredness. While losing fat, maintenance volume (chest: 4 sets) is enough to keep muscle.',
    keywords: ['enough to grow', 'too few to grow', 'most growth', 'sets per muscle', 'israetel & schoenfeld muscle volume landmarks (mv/mev/mav/mrv)', 'volume landmarks', 'mav', 'mev', 'mrv', 'mv', 'minimum effective volume', 'maximum recoverable volume', 'israetel', 'schoenfeld', 'sets per week', 'how many sets', 'how are sets calculated', 'optimal volume', 'hypertrophy landmarks', 'hamstrings', 'side delts', 'calves', 'glutes', 'core', 'muscle recovery'],
  },
  {
    id: 'sp-retention-shield',
    topic: 'Nutrition',
    title: 'Keeping muscle while cutting',
    formula: `Weekly set target ${Math.round(FAT_LOSS_VOLUME_TRIM * 100)}% under the building range, no extra sets at the peak of the block, heavy weights with the last set about 1 rep in the tank, at most ${PER_SESSION_MUSCLE_SET_CAP['Cut / Recomp']} hard sets per muscle in a session`,
    scientificRationale:
      'In a calorie deficit, recovery and muscle protein synthesis are lower, so the volume that grows muscle when eating more is harder to recover from. Heavy, hard sets are the signal that keeps muscle; cutting sets while keeping the weights and effort costs little muscle, while cutting the weight or effort costs more.',
    academicCitation: 'Helms, Aragon & Fitschen (2014); Murphy & Koehler (2022); Robinson et al. (2024)',
    practicalApplication:
      'While you are losing fat, your weekly set target is about a third lower than when building, the weights stay heavy and the sets stay hard. Holding your weights steady is progress here: strength for your size rises as body fat drops.',
    keywords: ['keeping muscle while cutting', 'cut', 'cutting', 'recomp', 'retention shield', 'caloric deficit', 'lose fat', 'maintain muscle', 'deficit volume', 'helms', 'retention'],
  },
  {
    id: 'sp-bodyweight-travel',
    topic: 'Switching equipment',
    title: 'Building muscle with bodyweight and light weights',
    formula: 'External load = 0 kg; 15–30 reps with 1–2 in the tank, a 3 s lowering and a 2 s pause in the stretch',
    scientificRationale:
      'Lifting light loads or pure bodyweight stimulates equal hypertrophy to heavy weights provided sets are taken within 1–3 reps of failure. Terminal motor unit recruitment is achieved via the size principle as muscle fibers fatigue.',
    academicCitation: 'Schoenfeld, Grgic, et al. (2016); Pedrosa et al. (2022)',
    practicalApplication:
      'In Bodyweight mode the target weight is always 0 kg; reps are set to your strength level, with slow-lowering cues to keep sets hard.',
    keywords: ['bodyweight hypertrophy & 0kg external load mechanics', 'travel', 'bodyweight', 'hotel', 'no weights', 'deficit pushup', '0kg', 'bodyweight reps', 'calisthenics reps', 'hotel workout'],
  },
  {
    id: 'sp-rest-intervals',
    topic: 'Recovery',
    title: 'How long to rest between sets',
    formula: 'About 2–3 min for heavy compound lifts; 60–90 sec for smaller muscles; supersets rest after the pair',
    scientificRationale:
      'Resynthesis of cellular phosphocreatine (PCr) follows a biphasic recovery curve: ~70% in 30 seconds, ~90% in 90 seconds, and >98% by 3 minutes. Truncating rest on compound squats or bench presses impairs subsequent set volume load and motor unit recruitment.',
    academicCitation: 'Henselmans & Schoenfeld (2014); Schoenfeld et al. (2016)',
    practicalApplication:
      'The rest timer counts each exercise\'s planned rest: about 2.5 minutes for the main lifts (3 in the heavy week), 2 minutes for other compound lifts, and 60–75 seconds for smaller muscles. Full-body days pair lifts for different muscles as supersets, so one muscle rests while the other works and the workout fits in an hour. Ask the coach "how long should I rest" for today\'s exact times.',
    keywords: ['rest interval physiology & neuromuscular recovery', 'rest', 'rest time', 'rest interval', 'between sets', 'how long to rest', 'pcr', 'phosphocreatine', 'timer', 'rest duration'],
  },
  {
    id: 'sp-workout-length',
    topic: 'Training block',
    title: 'How long a workout takes',
    formula: 'Warm-up + each set’s reps at their tempo + planned rest + time to set up each exercise',
    scientificRationale:
      'Weekly hard sets drive growth, and rest long enough to keep the weight up protects them, so a workout is made shorter by pairing lifts for different muscles before any set is cut. Reviews of time-efficient training find supersets save time with similar results.',
    academicCitation: 'Iversen et al. (2021)',
    practicalApplication:
      'Every full week on the built-in programs is written to take 45–60 minutes. The easy first week and the lighter last week have fewer sets, so they are shorter. Tell the coach how long you have, e.g. "I only have 30 minutes", and it cuts smaller lifts first and keeps the main lifts.',
    keywords: ['workout length', 'session length', 'how long is a workout', 'workout duration', 'short on time', '45 minutes', 'supersets', 'time efficient'],
  },
  {
    id: 'sp-stretch-hypertrophy',
    topic: 'Recovery',
    title: 'Why the stretched position builds muscle',
    formula: '2–3s Controlled Lowering + 2s Paused Stretch in Full Extension',
    scientificRationale:
      'Tension applied at long muscle lengths causes passive tension in titin filaments, triggering longitudinal sarcomere addition (sarcomerogenesis in series) and elevated muscle protein synthesis compared to contracted-position loading.',
    academicCitation: 'Pedrosa et al. (2022); Wolf et al. (2023)',
    practicalApplication:
      'Treise tracks how many of your sets work the muscle in the stretch, and gives tempo cues for the stretch.',
    keywords: ['stretch-mediated hypertrophy & lengthened position tension', 'stretch', 'lengthened', 'eccentric', 'tempo', 'sarcomerogenesis', 'titin', 'long muscle length', 'stretch-mediated', 'stretch hypertrophy'],
  },
  {
    id: 'sp-meso-periodization',
    topic: 'Training block',
    title: 'The 6-week training block: accumulation, intensification, realisation',
    formula: BLOCK_WEEKS.map((w) => `W${w.week} ${w.phase}: ${w.rule}`).join(' -> '),
    scientificRationale:
      'Hard sets per muscle each week drive growth, with diminishing returns, so sets and effort rise across the first four weeks. A heavier week for slightly fewer reps lets strength catch up; periodised and simpler programs build similar muscle, with a small strength advantage for the heavier phase. A lighter week with about half the sets at the same weights lets fatigue drop without losing strength or muscle.',
    academicCitation: 'Schoenfeld, Ogborn & Krieger (2017); Pelland et al. (2026); Moesgaard et al. (2022); Bell et al. (2023); Coleman et al. (2024); Issurin (2010)',
    practicalApplication:
      'Sets, reps in the tank and rep ranges follow the block automatically in the starter program and in split workouts. The 6-week muscle program has its own phases (high volume, then high intensity, then density) and no lighter week.',
    keywords: ['the 6-week training block: accumulation, intensification, realisation', 'mesocycle', 'periodization', 'periodisation', 'deload', 'week 1', 'week 5', 'week 6', 'accumulation', 'intensification', 'realisation', 'realization', 'lighter week', 'heavier week', 'training block', 'periodize'],
  },
  {
    id: 'sp-asynchronous-queue',
    topic: 'Training block',
    title: 'Why a missed workout waits for you',
    formula: 'Sequential Rotation (Push -> Pull -> Legs -> Upper); Advance on Completion Only',
    scientificRationale:
      'Muscular recovery and protein synthesis operate on 48h–72h biological clocks, not arbitrary 7-day human calendars. Missing a calendar day does not reduce muscular capacity; holding the queued workout allows optimal training with full glycogen stores.',
    academicCitation: 'Fisher, Steele & Smith (2013)',
    practicalApplication:
      'If work or travel delays a session, your next workout waits at the front of the queue. Nothing is lost by waiting.',
    keywords: ['asynchronous hypertrophy queue mechanics', 'asynchronous', 'queue', 'missed day', 'skip workout', 'calendar day', 'rest day', 'streak safe', 'up next', 'skip day'],
  },
  {
    id: 'sp-wci',
    topic: 'Fitness',
    title: 'Work capacity: how much work you get through',
    formula: 'WCI = Effective Tonnage / (Duration (min) × (1 + max(0.35, Avg Session HRR%)))',
    scientificRationale:
      'Measures mechanical work density (effective tonnage per minute) normalized by bounded cardiovascular cost (Heart Rate Reserve percentage floored at 35%). Removing redundant set multipliers prevents quadratic inflation from junk volume, and bounding HRR% prevents longer rests or low-effort heart rates from artificially boosting the score.',
    academicCitation: 'Banister et al. (1975); Foster et al. (2001)',
    practicalApplication:
      'Work capacity measures how much work you get through for your heart rate, so you can see your fitness improve even while your weights stay the same.',
    keywords: ['work capacity index (wci)', 'wci', 'work capacity', 'stamina', 'tonnage', 'hrr', 'heart rate reserve', 'cardiovascular', 'work capacity index'],
  },
  {
    id: 'sp-tempo-codes',
    topic: 'Tempo',
    title: 'Reading a tempo code (lowering, pause, lifting, pause)',
    formula: 'ABCD = A sec lowering (eccentric) · B sec pause in stretch · C sec lifting (X = explosive) · D sec pause at top',
    scientificRationale:
      'Standardizing repetition cadence controls time under tension and ensures the eccentric (lowering) and stretched bottom phases are loaded smoothly instead of bounced with momentum. For example, 3010 means 3 seconds lowering, 0 pause at the bottom, 1 second lifting, and 0 pause at the top; 31X0 adds a 1-second pause in the stretch and an explosive concentric drive.',
    academicCitation: 'Wilk et al. (2021), Sports Medicine; Schoenfeld et al. (2015)',
    practicalApplication:
      'Each digit is seconds: lowering, pause at the bottom, lifting, pause at the top. 3010 means 3 seconds down, no pause, lift, no pause. The exercise detail view has a pacer.',
    keywords: ['4-digit tempo notation (eccentric-bottom-concentric-top)', 'tempo', 'tempo code', '3010', '4010', '31x0', '2010', '2012', '21x0', '2212', 'eccentric', 'concentric', 'four digit', '4 digit', 'what does tempo mean', 'read tempo', 'lowering speed'],
  },
  {
    id: 'sp-warmup-protocol',
    topic: 'Warm-ups',
    title: 'Warm-up sets',
    formula: 'Primary compound: 50% × 8 & 72% × 4 · Secondary compound: 60% × 5 · Weighted calisthenics: BW × 5 · Isolations & bodyweight: 0 sets',
    scientificRationale:
      'Targeted ramp-up sets raise muscle temperature, lubricate joints, and potentiate motor-unit recruitment (post-activation potentiation) without creating metabolic fatigue. Isolation lifts follow already-warmed compounds, so skipping unnecessary warm-up sets preserves work capacity. Warm-up sets never count toward weekly hard set targets.',
    academicCitation: 'McGowan et al. (2015), Sports Medicine; Ribeiro et al. (2014)',
    practicalApplication:
      'Treise adds warm-up sets only to lifts that need them, and they never count toward your weekly sets or personal bests.',
    keywords: ['evidence-based warm-up set protocol', 'warmup', 'warm-up', 'warm up', 'warmup protocol', 'warm-up protocol', 'warmup sets', 'warm-up sets', 'how many warmup', 'why no warmup', '0 warmup', 'ramp up', 'acclimation set'],
  },
  {
    id: 'sp-tensor-ai',
    topic: 'AI Coach Architecture & Privacy',
    title: 'How your coach keeps your data private',
    formula: 'On-Device Prompt API (when available) -> Stateless Gemini Flash-Lite Proxy (zero server storage) -> Offline Rule-Based Coach',
    scientificRationale:
      'Training logs, body metrics, and program settings stay stored locally on your device. When Chrome provides an on-device language model, open coaching runs locally; otherwise Treise sends your question, the last few messages and the training facts needed to answer it (never your name, email, age, or your notes and memories in your own words) to a stateless server proxy that stores nothing, and deterministic actions and science rules still work offline.',
    academicCitation: 'Treise Privacy & Stateless Coaching Specification',
    practicalApplication:
      'Your workouts stay on your phone. If the coach uses the cloud model, it never sends your name, email or notes, and no chat is saved on a server.',
    keywords: ['private coaching architecture (on-device & stateless proxy)', 'ai coach', 'how does the coach work', 'gemini nano', 'on-device', 'local ai', 'privacy', 'stateless', 'offline coach', 'chat history'],
  },
  {
    id: 'sp-ai-coach-single-entry-invariant',
    topic: 'Product Architecture & Interface Governance',
    title: 'Treise Coach Single Entry Point & Interface Invariant',
    formula: 'Treise Coach Entry = Detached Bottom Dock Button ONLY; Zero Dedicated Cards; Zero Header Icons',
    scientificRationale:
      'Cognitive load research proves that attention span and executive function degrade under heavy neuromuscular strain. Displaying dedicated coach cards across training sessions or placing repetitive coach icons/pills in the app header fragments focus, creates visual clutter, and competes with immediate workout execution and telemetry. Separating Treise as a single invoked button to the right of the connected destination bar preserves visual hierarchy and clarifies that Treise is an invoked layer rather than a page.',
    academicCitation: 'Hick-Hyman Law of Decision Latency; Treise Product Governance Framework 2026',
    practicalApplication:
      'The athlete invokes Treise exclusively via the detached button to the right of the connected bottom navigation pill (Workout, Program, Progress). The active training workout contains zero dedicated coach cards, and the top app header contains zero coach icons or pill buttons.',
    keywords: ['ai coach entry', 'bottom nav', 'no cards', 'no header icon', 'ai coach card', 'header coach icon', 'single entry point', 'coach navigation'],
  },
  {
    id: 'sp-design-system-4-tier-typography',
    topic: 'Design System & Visual Hierarchy',
    title: '4-Size × 4-Weight × 3-Ink Apple HIG × Shift Nudge Typography System',
    formula: '4 Sizes = { 12, 16, 20, 32px } × 4 Weights = { 400, 500, 600, 700 (32px only) } × 3 Inks = { 1.00, 0.78, 0.60 }',
    scientificRationale:
      'Capping font sizes at 4 fixed stops (12, 16, 20, 32px — 2.67× span) removes size drift while Apple HIG weight polarity (400 regular, 500 medium, 600 semibold, and 700 bold strictly confined to 32px Large Titles and Display hero KPIs) plus wide 3-tier luminance separation (--color-text-primary 1.00, --color-text-secondary 0.78, --color-text-muted 0.60 — all >= 4.5:1 AA on Slate surfaces) create crisp visual steps without intermediate sizes. Case discipline ends ALL-CAPS sprawl: Sentence case is the default for titles, goals, lift names, pills, weekdays (Sun..Sat), and date windows (Oct 17 – Nov 15, 2026), while uppercase (+0.06em tracking) is quarantined strictly to 1–3 word eyebrows and column headers (.wk-label).',
    academicCitation: 'Apple Human Interface Guidelines Typography; Shift Nudge Typography, Colour & Numerals Architecture; WCAG 2.1 AA',
    practicalApplication:
      'Top-level tabs use left-aligned 32px/700 Apple Health Large Titles (.wk-page-title), drill-in screens with back navigation center at 20px/600 (.wk-nav-title), and every card type inherits one consistent hierarchy and scan order.',
    keywords: ['typography', 'font size', 'text size', '4-tier', 'text-xs', 'text-base', 'text-xl', 'text-3xl', 'hierarchy', 'typography scale', 'luminance', 'card header', 'wk-subhead', 'wk-meta-title', 'apple hig'],
  },
  {
    id: 'sp-design-system-semantic-colors',
    topic: 'Design System & Color Semantics',
    title: 'Whoop Slate Semantic Colour System & CTA Hierarchy',
    formula: 'Primary CTA = --color-action-primary-bg on --color-text-on-accent; Surface Tiers = canvas -> surface -> raised -> control; Status = positive / warning / danger / info / neutral',
    scientificRationale:
      'Codifying every UI colour into Tier 2 semantic CSS tokens over the Whoop Slate baseline removes competing palettes, guarantees WCAG 2.1 AA contrast across cards and raised controls, and keeps caution, strain, danger, and AI Coach accents visually distinct.',
    academicCitation: 'WCAG 2.1 AA Contrast (1.4.3) & ISO 9241-110; Whoop Slate Telemetry Architecture',
    practicalApplication:
      'Unifies Finish Workout, modal confirmations, completed sets, recovery rings, and navigation onto one token contract defined in src/styles/tokens.css.',
    keywords: ['color system', 'button color', 'primary cta', 'whoop slate', 'semantic color', 'amber shield', 'contrast', 'tokens'],
  },
  {
    id: 'sp-design-system-touch-targets',
    topic: 'Mobile Ergonomics & Accessibility',
    title: 'Mandatory 44px Touch Target & Invariant Floors',
    formula: 'Minimum Target Dimensions = 44px × 44px (min-h-[44px])',
    scientificRationale:
      'Sweaty and fatigued athletes experiencing post-exercise tremors exhibit significantly impaired fine motor control. Interactive targets below 44px produce high mis-tap error rates and user frustration.',
    academicCitation: 'WCAG 2.1 Success Criterion 2.5.5 (Target Size); Apple Human Interface Guidelines',
    practicalApplication:
      'Guarantees all interactive elements (buttons, segmented pills, modal headers, stepper inputs) have at least 44px vertical touch targets for effortless in-gym logging.',
    keywords: ['touch target', '44px', 'accessibility', 'wcag', 'min-h-[44px]', 'ergonomics', 'mobile target', 'tap target'],
  },
  {
    id: 'sp-progress-tracking-diary',
    topic: 'Progress tracking',
    title: 'Treise vs a paper training diary',
    formula: 'Treise Engine = Auto(Weights, Sets, Reps, Double Progression, Periodization) vs. Manual Paper Diary',
    scientificRationale:
      'Historically, serious lifters maintained physical training diaries to record loads, track reps in reserve, and manually program weekly progressions. While vital for progressive overload, manual notebooks suffer from high friction, missed session logs, calculation errors, and arbitrary load jumps. Treise completely automates the training diary: tracking every set, rep, weight, tempo, and rest interval, and calculating optimal weekly progression (+1 rep or +2.5kg/+2.0kg) and mesocycle waves. The athlete simply shows up and executes.',
    academicCitation: 'Helms et al. (2014); Schoenfeld (2020); ACSM Guidelines for Exercise Testing and Prescription',
    practicalApplication:
      'Treise does the job of a gym notebook: Treise programs every set and rep, so you never have to remember what you did last week. You just show up.',
    keywords: ['automated progressive overload vs. traditional paper training diary', 
      'training diary',
      'paper diary',
      'workout log',
      'gym notebook',
      'track progress',
      'what the app does',
      'automatic planning',
      'program for you',
      'just show up',
      'automated diary',
      'log workout',
      'progressive overload log',
      'paper log',
      'exercise diary',
      'tracks your weights',
      'planning from week to week',
    ],
  },
  {
    id: 'sp-scale-weight-measurements',
    topic: 'Body composition',
    title: 'Morning weigh-ins, tape measurements and body changes',
    formula:
      'Primary Progress = 7-Day EMA Total Bodyweight + Multi-Week Main-Lift Estimated Max + Optional Waist Circumference; Secondary 12+ Week Trend = Consumer BIA FFM (±2.0–4.9 kg individual 95% LoA)',
    scientificRationale:
      'Muscle tissue is ~18% denser than adipose tissue (~1.06 g/mL vs ~0.90 g/mL), so total scale weight alone can mask recomposition. However, Siedler et al. (2023) showed consumer foot-to-foot BIA scales have 7.2% cross-sectional Total Error and 3.4–5.2% longitudinal body-fat 95% limits of agreement (±2.0–4.9 kg for 60–95 kg lifters), and 50 kHz foot-to-foot impedance cannot validly estimate bone or protein mass. Therefore goal progress relies on 7-day EMA bodyweight, multi-week main-lift estimated max, and optional tape circumference (waist + limb sites), while consumer BIA fat-free mass is demoted to a secondary 12+ week directional trend.',
    academicCitation: 'Siedler et al. (2023); Barakat et al. (2020); Longland et al. (2016); Morton et al. (2018)',
    practicalApplication:
      'Weigh yourself on the same scale first thing in the morning, after the bathroom and before eating, and watch your main-lift estimated max across weeks. Taping your waist and limbs every couple of weeks is optional. Smart-scale lean mass is rough, so only read it as a trend over 12 weeks or more.',
    keywords: ['morning weigh-ins, circumference measurements & body recomposition', 
      'weigh yourself',
      'morning weigh-in',
      'scale weight',
      'body recomposition',
      'recomp',
      'measurements',
      'tape measure',
      'circumference',
      'waist',
      'bicep left',
      'bicep right',
      'thigh left',
      'thigh right',
      'calf left',
      'calf right',
      'shirt off',
      'scale flat',
      'scale not moving',
      'scale weight flat',
      'scale weight not moving',
      'muscle density',
      'fat loss muscle gain',
      'how to measure progress',
      'body measurements',
      'weighing yourself',
      'measure progress',
      'visceral fat',
      'subcutaneous fat',
      'skeletal muscle mass',
      'fat free mass',
      'metabolic age',
      'bmr',
      'body water',
      'bone mass',
      'protein mass',
    ],
  },
  {
    id: 'sp-smart-device-integration',
    topic: 'Watches and scales',
    title: 'Connecting your watch and smart scale',
    formula:
      'Telemetry Ingestion = RENPHO Web Bluetooth Scales (13 Metrics) & Smart Tape Measures (12 Sites in cm/in) + Manual Entry + Fitbit / Pixel Watch / Whoop APIs + Health Connect data import',
    scientificRationale:
      'Adherence is the single greatest determinant of long-term physique and athletic progress. Manual data entry creates cognitive friction and tracking abandonment. Connecting directly to RENPHO Bluetooth health scales (capturing Weight, BMI, Body Fat %, Fat-Free Mass, Subcutaneous Fat, Visceral Fat, Body Water, Skeletal Muscle Mass, Muscle Mass, Bone Mass, Protein Mass, BMR, and Metabolic Age) and RENPHO smart body tape measures (capturing Neck, Shoulder, Chest, Waist, Abdomen, Hip, Bicep Left, Bicep Right, Thigh Left, Thigh Right, Calf Left, and Calf Right) via Web Bluetooth—while always allowing full manual entry with zero hardware requirement—populates longitudinal trends and bilateral symmetry tracking.',
    academicCitation: 'Piwek et al. (2016); Hermsen et al. (2017); WCAG Cognitive Accessibility & Friction Reduction',
    practicalApplication:
      'Pair a RENPHO Bluetooth scale or smart tape in Progress → Measurements → Log measurements, or type your weight, body fat % and tape sites yourself. Recovery syncs from Fitbit or Whoop.',
    keywords: ['friction-free telemetry & smart device integration', 
      'smart scale',
      'smart scales',
      'measuring devices',
      'smart tape',
      'friction free',
      'bluetooth scale',
      'bluetooth tape',
      'renpho',
      'renpho scale',
      'renpho tape',
      'health connect',
      'fitbit',
      'whoop',
      'automatic sync',
      'device integration',
      'wearable telemetry',
      'measuring tape',
      'digital scale',
      'smart measuring devices',
      'friction free tracking',
    ],
  },
  {
    id: 'sp-6wk-muscle-building-plan',
    topic: 'Plans',
    title: 'The 6-week muscle building program',
    formula: 'Phase 1: Antagonist Supersets (4x12) + 10x10 Squats -> Phase 2: Rest-Pause / Drop-Sets (2x12) + 10x8 Squats -> Phase 3: Giant Sets / Tri-Sets + 10x6 Squats',
    scientificRationale:
      'An intensive 6-week, 24-workout periodized hypertrophy mesocycle structured into three distinct 2-week microcycles based on the Nick Mitchell & Joe Warner body transformation methodology. Phase 1 accumulates volume and structural work capacity through antagonist pairings (Chest & Back) and a 10-set Squat volume foundation (10x10 down to 10x9). Phase 2 cuts set volume to 2 high-intensity sets taken beyond form failure via double/triple rest-pause, triple drop-sets, and heavy partial holds (Squats 10x8). Phase 3 maximizes muscular density and lactate buffering through 4-exercise Giant Sets and 3-exercise Tri-Sets with 0-second intra-group rest (Squats 10x6 peak load). Strict 4-digit tempo control (e.g. 4010, 3110) guarantees time under tension and maximal stretch-mediated hypertrophy.',
    academicCitation: 'Mitchell & Warner (2012); Schoenfeld et al. (2019); Fink et al. (2018); Israetel (2017)',
    practicalApplication:
      '24 workouts with supersets and giant sets (A1–A4), tempo cues, warm-up sets and finisher instructions.',
    keywords: ['6-week muscle building program (high-volume, high-intensity & giant sets)', 
      '6-week',
      '6 week muscle building program',
      'muscle building program',
      'nick mitchell',
      'joe warner',
      '12-week body program',
      'guillotine press',
      'ring press-up',
      'rest-pause',
      'drop set',
      'triple drop set',
      'giant set',
      'giant sets',
      'tri-set',
      'tri-sets',
      '10-set squat',
      '10x10 squats',
      '10x8 squats',
      '10x6 squats',
      'warmup ramp',
      'antagonist supersets',
    ],
  },
  {
    id: 'sp-joint-axial-load',
    topic: 'Joint load',
    title: 'Pacing joint and spine load week to week',
    formula: 'Weekly joint strain = Σ(working sets × axial load multiplier); sudden spikes eased with more reps in the tank and low-stress swaps',
    scientificRationale:
      'Connective tissues (rotator cuff, patellar tendon, lumbar discs, elbow flexors) adapt slower than skeletal muscle. Monitoring weekly joint load accumulation alongside acute-to-chronic workload balance (Gabbett, 2016) flags sudden jumps in compressive or shear stress before overuse irritation develops.',
    academicCitation: 'Gabbett TJ, Br J Sports Med 2016;50:273–280; Schoenfeld et al. (2017); Magnusson et al. (2010)',
    practicalApplication:
      'Treise shows how much load your shoulders, elbows, lower back, knees and ankles took over the last 7 days, and which exercises it came from. It is training information, not medical advice.',
    keywords: ['joint & axial load accumulation vs workload pacing (acwr)', 
      'joint load',
      'joint strain',
      'axial load',
      'lumbar strain',
      'lower back load',
      'shoulder strain',
      'elbow strain',
      'knee strain',
      'ankle strain',
      'acwr',
      'acute chronic',
      'acute to chronic',
      'workload ratio',
      'gabbett',
      'tendon recovery',
    ],
  },
  {
    id: 'sp-cross-implement',
    topic: 'Switching equipment',
    title: 'Carrying progress between barbell, dumbbell and bodyweight lifts',
    formula: 'Equivalence maps Bench ↔ Push-Up (64% BW) ↔ DB Bench (÷ 1.18); Hinge ↔ RDL (× 1.20) ↔ Deadlift; Single-limb = Unilateral Fraction',
    scientificRationale:
      'Muscles respond to mechanical tension along a biomechanical movement pattern rather than a specific brand of bar or machine. Grouping exercises by movement vector allows Treise to carry progression smoothly across barbell, dumbbell, cable, machine, and calisthenic variations when equipment or location changes.',
    academicCitation: 'Saeterbakken et al. (2011); Suprak et al. (2011) [push-up 64% BW load]; Helms et al. (2019)',
    practicalApplication:
      'When you switch between Gym, Home, or Bodyweight workouts—or swap an occupied machine—your weights carry over automatically using equipment and bodyweight load ratios instead of resetting to guesses.',
    keywords: ['movement vectors, bodyweight ratios & implement translation', 
      'movement vector',
      'movement family',
      'cross-implement',
      'carry-over',
      'carryover',
      'implement translation',
      'swap weight',
      'translate weight',
      'bodyweight ratio',
      'push-up load',
      'pushup load',
      '64%',
    ],
  },
  {
    id: 'sp-junk-volume',
    topic: 'Weekly sets',
    title: 'When more sets stop helping',
    formula: `At most ${PER_SESSION_MUSCLE_SET_CAP['Lean Bulk']} hard sets per muscle in a session (${PER_SESSION_MUSCLE_SET_CAP['Cut / Recomp']} while losing fat), weekly sets inside the goal range; sets past the most you can recover from add fatigue without extra growth`,
    scientificRationale:
      'Growth rises with weekly sets but each extra set adds less, and how the sets are spread over the week matters little once the weekly total is the same. In one session, piling on sets mostly adds fatigue: in trained men, 21 lower-body sets raised effort and cut performance more than 7 or 14, while the swelling cleared within a day at every volume. Sets past the most a muscle can recover from add fatigue without extra growth.',
    academicCitation: 'Schoenfeld, Ogborn & Krieger (2017); Pelland et al. (2026); Baz-Valle et al. (2022); De Souza et al. (2026)',
    practicalApplication:
      'Treise keeps each muscle\'s sets in one workout under the cap and spreads bigger weekly targets across workouts, so later sets don\'t just add tiredness.',
    keywords: ['effective stimulus vs excess (junk) volume', 
      'junk volume',
      'wasted sets',
      'excess volume',
      'too many sets',
      'diminishing returns',
      'per session cap',
      'stimulus to fatigue',
      'overtraining volume',
    ],
  },
];

/**
 * Codified Treise Component Design System:
 * Authoritative registry of component logic, anatomy, variants, and Tailwind tokens stored in the Knowledge Graph.
 */
export const TREISE_DESIGN_SYSTEM: DesignSystemComponent[] = [
  {
    id: 'ds-typography-scale',
    name: '4-Size × 4-Weight × 3-Ink Apple HIG × Shift Nudge Typography System',
    category: 'typography',
    anatomy: {
      container: 'w-full space-y-1',
      typography:
        '4 Fixed Sizes (12 / 16 / 20 / 32px, 2.67x span) × 4 Weights (400, 500, 600, 700 only at 32px) — Tier 1 (text-xs 12px/16px): .wk-label (500 uppercase +0.06em --color-text-muted, 1–3 words only), .wk-meta-title (500 normal-case --color-text-secondary), .wk-pill (500 normal-case +0.01em --color-text-secondary), .wk-segment (500 active --color-text-primary / 400 inactive muted), .wk-caption (400 +0.005em --color-text-muted); Tier 2 (text-base 16px/24px): .wk-button (600), .wk-subhead / .wk-btn-secondary / .wk-field (500), .wk-body (400 --color-text-secondary 0.78, 65ch cap); Tier 3 (text-xl 20px/24px): .wk-title / .wk-h1 / .wk-nav-title / .wk-number / .wk-input (600 -0.02em/-0.015em --color-text-primary tabular-nums); Tier 4 (text-3xl 32px/36px): .wk-page-title (700 -0.03em left-aligned Large Title) & .wk-display (700 -0.03em tabular-nums --color-text-primary)',
      colors: 'Tier 1 Primary: --color-text-primary (13.30:1 card) | Tier 2 Secondary: --color-text-secondary (0.78, 8.74:1 card / 7.13:1 raised / 5.67:1 ctrl) | Tier 3 Muted: --color-text-muted (0.60, 7.02:1 canvas / 5.86:1 card / 4.96:1 raised)',
      states: {
        default: 'Inter font family (400, 500, 600, 700); 700 reserved strictly for 32px .wk-page-title and .wk-display CSS rules (zero font-bold in component TSX, weights 800/900 banned); card headers stay --color-text-primary',
        numeric: 'wk-number / wk-input (20px/600) and wk-display (32px/700) with Inter tabular-nums; unit suffixes stay 12px/400 .wk-caption (--color-text-muted)',
      },
      touchTarget: 'N/A (Typography Scale)',
    },
    logic: {
      rules: [
        'Maximum 4 distinct font sizes allowed across the entire application: text-xs (12px), text-base (16px), text-xl (20px), and text-3xl (32px) — spanning 2.67x on the 4px grid.',
        'Strict 12px (text-xs) minimum floor across all metadata/caption surfaces; interactive buttons (.wk-button, .wk-btn-secondary), body prose (.wk-body with 65ch measure cap), nested row titles (.wk-subhead), and form inputs enforce >= 16px.',
        'Apple HIG 4-weight polarity: 700 is reserved exclusively for Tier 4 32px Display hero numerals (.wk-display) and top-level Large Titles (.wk-page-title); 600 anchors Tier 3 20px card headers (.wk-h1/.wk-title), centered drill-in .wk-nav-title, KPI .wk-number/.wk-input, and primary .wk-button CTAs; 500 carries Tier 2 16px .wk-subhead rows, .wk-btn-secondary, .wk-field, and Tier 1 .wk-label/.wk-meta-title/.wk-pill/active .wk-segment; 400 carries .wk-body prose, .wk-caption footnotes/units/dates, chart intermediate ticks, and inactive controls.',
        'A page title stands alone: no eyebrow or caption above it (the program, week and progress live in the cards below).',
        'A figure may show an icon in place of its label only when the symbol carries the meaning on its own (dumbbell = weight, gauge = effort with the unit "in the tank", clock = rest, metronome = the tempo code such as 3110); the label is still read aloud. Measures without a clear symbol (estimated max, best set) keep their word.',
        'Top-level tabs use left-aligned 32px/700 .wk-page-title Large Titles; drill-in screens with back navigation center at 20px/600 .wk-nav-title; nested row/subsection headings inside cards use .wk-subhead (16px/500 --color-text-primary).',
        '3 measured ink tiers keep contrast clear without flattening: --color-text-primary (1.00), --color-text-secondary (0.78 for sentence-case meta titles, pills, date ranges, .wk-body), and --color-text-muted (0.60 for eyebrows, units, footnotes, inactive tabs — all >= 4.5:1 AA on Slate raised surfaces). Semantic accents stay rationed to trend lines, delta pills, and completion checks.',
        'Strict Case Discipline: Sentence case is the default across titles, cards, goals, Trophy case lift names, .wk-pill tags, form field labels (.wk-meta-title), weekdays (Sun..Sat), and date steppers (Oct 17 – Nov 15, 2026); uppercase (.wk-label, 500 +0.06em) is quarantined strictly to 1–3 word eyebrows and column headers.',
      ],
      variants: {
        labelAndUnit: '.wk-label (12px/500 uppercase +0.06em --color-text-muted), .wk-meta-title (12px/500 normal-case --color-text-secondary), .wk-pill (12px/500 normal-case +0.01em --color-text-secondary), .wk-segment (12px/500 active vs 400 muted), .wk-caption (12px/400 +0.005em --color-text-muted)',
        subheadAndBody: '.wk-button (16px/24px 600), .wk-subhead / .wk-btn-secondary / .wk-field (16px/24px 500), .wk-body (16px/24px 400 --color-text-secondary 0.78, 65ch)',
        titleAndNumber: '.wk-title / .wk-h1 / .wk-nav-title (20px/24px 600 -0.02em --color-text-primary) and .wk-number / .wk-input (20px/24px 600 -0.015em tabular-nums)',
        display: '.wk-page-title (32px/36px 700 -0.03em left-aligned) and .wk-display (32px/36px 700 -0.03em tabular-nums --color-text-primary) paired with subdued 12px/400 .wk-caption unit suffix',
      },
      accessibility: 'Passes WCAG 1.4.4 text scaling, prevents iOS/Android input auto-zoom (>= 16px interactive floor), and maintains >= 4.5:1 AA contrast across all 3 ink tiers (13.30:1 Primary, 8.74:1 Secondary, 5.86:1 Muted on card; 4.96:1 Muted on raised --color-bg-surface-raised)',
    },
    tailwindTokens: 'text-xs | text-base | text-xl | text-3xl | wk-label | wk-meta-title | wk-caption | wk-pill | wk-segment | wk-subhead | wk-body | wk-nav-title | wk-title | wk-number | wk-page-title | wk-display | tabular-numbers',
    rationale: 'Combining 4 crisp sizes (12/16/20/32px) with Apple HIG 4-weight polarity (400/500/600/700-at-32px), 3 distinct ink luminances (1.00 / 0.78 / 0.60), and strict Sentence-case discipline eliminates uniform semi-bold weight soup and creates effortless scan hierarchy.',
  },
  {
    id: 'ds-btn-primary',
    name: 'Primary CTA Button (Treise Slate High-Contrast White)',
    category: 'button',
    anatomy: {
      container: 'wk-button w-full px-4 rounded-xl min-h-[48px] flex items-center justify-center transition-all active:scale-[0.98]',
      typography: 'text-base font-medium',
      colors: 'background: var(--color-action-primary-bg) | color: var(--color-action-primary-fg)',
      states: {
        default: 'bg-[var(--color-action-primary-bg)] text-[var(--color-action-primary-fg)] font-semibold',
        hover: 'opacity-95',
        active: 'active:scale-[0.98]',
        disabled: 'bg-[var(--color-action-disabled-bg)] text-[var(--color-action-disabled-fg)] cursor-not-allowed',
        focus: 'outline: 2px solid var(--color-border-focus)',
      },
      touchTarget: 'Standard 48px vertical height (min-h-[48px], >= 44px floor) with full touch target pad',
      iconSpec: 'w-4 h-4 stroke-[2] using var(--color-action-primary-fg)',
    },
    logic: {
      rules: [
        'Exactly ONE primary CTA button per view, modal, or action card.',
        'Uses Treise Slate semantic primary action token (--color-action-primary-bg) with dark slate ink (--color-action-primary-fg, 17.56:1 contrast).',
        'Positive mint (--color-accent-primary / --color-status-positive) is reserved for achieved progress and completion states and is never used for primary system CTA fills.',
        'Disabled state uses --color-action-disabled-bg (0.04 Slate scrim) with --color-action-disabled-fg (0.56 cool Slate, ~4.26:1 outdoor legibility over card surfaces), cleanly separating disabled buttons from active --color-action-secondary-bg controls.',
        'Maintains 48px primary height (exceeding the 44px touch target floor) on a 12px radius.',
      ],
      variants: {
        finishWorkout: 'wk-button with var(--color-action-primary-bg) fill and var(--color-action-primary-fg) ink',
        modalConfirm: 'w-full wk-button using var(--color-action-primary-bg) and var(--color-action-primary-fg)',
      },
      accessibility: 'Passes WCAG 2.5.5 Touch Target (>= 44x44px) and WCAG 1.4.3 Contrast (>= 4.5:1 AA on active CTAs; WCAG 1.4.3 inactive UI exemption on disabled buttons)',
    },
    tailwindTokens: 'wk-button bg-[var(--color-action-primary-bg)] text-[var(--color-action-primary-fg)] font-semibold rounded-xl min-h-[48px] min-h-[44px]',
    rationale: 'Unifies live UI components onto high-contrast white-on-slate primary CTAs (--color-action-primary-bg) while keeping secondary actions calm.',
  },
  {
    id: 'ds-btn-secondary',
    name: 'Secondary Bordered Slate Action Button',
    category: 'button',
    anatomy: {
      container: 'wk-btn-secondary px-4 py-2 rounded-xl border border-[var(--color-border-strong)] min-h-[44px] inline-flex items-center justify-center transition-colors active:scale-[0.98]',
      typography: 'text-base font-medium',
      colors: 'background: var(--color-action-secondary-bg) | color: var(--color-action-secondary-fg) | border: var(--color-border-strong)',
      states: {
        default: 'bg-[var(--color-action-secondary-bg)] text-[var(--color-action-secondary-fg)] border border-[var(--color-border-strong)]',
        hover: 'opacity-90',
        active: 'active:scale-[0.98]',
        disabled: 'bg-[var(--color-action-disabled-bg)] text-[var(--color-action-disabled-fg)] cursor-not-allowed',
      },
      touchTarget: 'Min 44px vertical height (min-h-[44px])',
      iconSpec: 'w-3.5 h-3.5 stroke-[2] using var(--color-text-secondary)',
    },
    logic: {
      rules: [
        'Used for secondary, auxiliary, or cancel actions alongside a primary CTA.',
        'Uses bordered Treise Slate token (--color-action-secondary-bg + 1px border --color-border-strong) on a 12px radius via .wk-btn-secondary.',
        'Never use the borderless informational badge class (.wk-pill, 24px height, 8px radius) on <button> elements; interactive compact buttons must use .wk-btn-secondary.',
        'Destructive solid confirmation buttons use --color-action-destructive-bg with --color-action-destructive-fg (>= 5.8:1 AA contrast).',
      ],
      variants: {
        cancel: 'wk-btn-secondary with var(--color-action-secondary-bg) and var(--color-action-secondary-fg)',
        compactAction: 'wk-btn-secondary with var(--color-action-secondary-bg) and 1px border',
        destructive: 'bg-[var(--color-action-destructive-bg)] text-[var(--color-action-destructive-fg)]',
      },
      accessibility: 'Passes WCAG 2.5.5 touch target with >= 4.5:1 text-to-background contrast',
    },
    tailwindTokens: 'wk-btn-secondary bg-[var(--color-action-secondary-bg)] text-[var(--color-action-secondary-fg)] font-medium rounded-xl min-h-[44px]',
    rationale: 'Clearly separates bordered 44px+ interactive secondary actions from borderless 24px read-only .wk-pill badges.',
  },
  {
    id: 'ds-btn-segmented',
    name: 'Segmented Control / Mode Switcher',
    category: 'pill',
    anatomy: {
      container: 'wk-segments grid gap-1 bg-[var(--color-bg-surface)] (.wk-card .wk-segments -> var(--color-bg-surface-raised)) border border-[var(--color-border-subtle)] p-1 rounded-2xl',
      typography: 'text-xs (500 active / 400 inactive)',
      colors: 'Active: var(--color-action-secondary-bg) + var(--color-text-primary) | Inactive: var(--color-text-muted)',
      states: {
        active: 'bg-[var(--color-action-secondary-bg)] text-[var(--color-text-primary)] font-medium shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]',
        inactive: 'text-[var(--color-text-muted)] font-normal',
      },
      touchTarget: 'Min 44px height (min-h-[44px]) per segment on 12px inner radius (16px tray - 4px padding)',
    },
    logic: {
      rules: [
        'Used for mutually exclusive mode selections (e.g. Full Gym | At Home | Bodyweight, 1W | 1M | 3M | 1Y timeline, Overview | Form | History exercise tabs).',
        'Follows Shift Nudge dark-mode surface elevation: sits on --color-bg-surface over canvas and steps up to --color-bg-surface-raised inside .wk-card so trays never punch a dark pit, while the active --color-action-secondary-bg pill elevates cleanly with a subtle overhead highlight.',
        'Active state maintains > 7.5:1 ink contrast against --color-action-secondary-bg.',
      ],
      variants: {
        equipmentSwitcher: '3-way grid: Full Gym | At Home | Bodyweight',
        splitSelector: 'Multi-day horizontal scroll or flex grid',
        timeframeFilter: '1W | 1M | 3M | 1Y',
      },
      accessibility: 'ARIA role="group" or role="tablist" with aria-pressed or aria-selected',
    },
    tailwindTokens: 'wk-segment bg-[var(--color-action-secondary-bg)] text-[var(--color-text-primary)] font-medium rounded-xl min-h-[44px]',
    rationale: 'Prevents cognitive noise by keeping mode selection calm, allowing the actual workout or progress data below to hold primary visual interest.',
  },
  {
    id: 'ds-set-toggle',
    name: 'Set Completion & Interactive State Polarity',
    category: 'toggle',
    anatomy: {
      container: 'min-h-[48px] min-w-[48px] rounded-xl flex items-center justify-center transition-all active:scale-[0.98]',
      typography: 'Pending: var(--color-text-muted) | Completed: var(--color-text-primary) (tabular-nums)',
      colors: 'Completed: var(--color-status-positive) + var(--color-text-on-accent) | Pending: var(--color-action-secondary-bg) + border var(--color-border-strong)',
      states: {
        incomplete: 'bg-[var(--color-action-secondary-bg)] border border-[var(--color-border-strong)] text-[var(--color-text-secondary)]',
        completed: 'bg-[var(--color-status-positive)] text-[var(--color-text-on-accent)] shadow-sm',
        warmup: 'text-[var(--wk-muted)] tabular-numbers font-medium',
        failure: 'bg-[var(--color-bg-surface-control)] text-[var(--color-text-primary)] tabular-numbers font-medium',
      },
      touchTarget: '>= 48px Android touch target height (minHeight: 48, minWidth: 48)',
      iconSpec: 'Check SVG always visible in Done button (--color-text-secondary 5.67:1 on pending --color-action-secondary-bg, --color-text-on-accent on completed)',
    },
    logic: {
      rules: [
        'Positive status accent (--color-status-positive solid fill with --color-text-on-accent dark check) provides instant at-a-glance separation for completed sets.',
        'Once a set is marked complete, Weight, Reps/Duration, RIR, and per-side inputs drop their raised --wk-raised field chrome via .wk-input-readonly (transparent over the card surface, readOnly, non-focusable) so completed rows stay calm and uncompleted sets command active focus; unchecking restores editable raised boxes immediately.',
        'The Done button always renders a visible checkmark icon even before completion (--color-text-secondary on upcoming sets over bordered --color-action-secondary-bg) and enforces a >= 48px Android touch target height.',
        'Uncompleted set rows maintain uniform calm styling with no next-set row highlight borders or mint tints.',
        'Set-type badges (W warm-up, D drop, + myo, F* as many reps as you can) are letters in neutral ink: the letter says what the set is, so colour adds nothing, and amber or red would read as a warning or an error.',
      ],
      variants: {
        workingSet: 'Checkmark toggle separating pending smart defaults from completed locks',
        warmupSet: 'Amber W indicator with pre-filled ramping loads',
      },
      accessibility: 'aria-label="Complete set N" / aria-pressed="true|false"',
    },
    tailwindTokens: 'bg-[var(--color-status-positive)] text-[var(--color-text-on-accent)] shadow-sm rounded-xl min-h-[48px] min-w-[48px]',
    rationale: 'Delivers clear pending-vs-completed state polarity and tactile feedback while maintaining calm uncompleted rows.',
  },
  {
    id: 'ds-card-biometric',
    name: 'Biometric Card (Treise Slate Surface)',
    category: 'card',
    anatomy: {
      container: 'wk-card rounded-3xl bg-[var(--color-bg-surface)] space-y-4',
      typography: 'Card Header: .wk-h1/.wk-title (20px/600 --color-text-primary); Nested Subhead: .wk-subhead (16px/500 --color-text-primary); Body: .wk-body (16px/400, max 65ch) var(--color-text-secondary); Eyebrow: .wk-label (12px/500 uppercase var(--color-text-muted))',
      colors: 'Surface: var(--color-bg-surface), Raised child: var(--color-bg-surface-raised), Hairline: var(--color-border-subtle)',
      states: {
        default: 'Clean Treise Slate elevation above var(--color-bg-canvas)',
      },
      touchTarget: 'N/A (Card Surface)',
    },
    logic: {
      rules: [
        'Use codified surface tokens (--color-bg-surface / --color-bg-surface-raised / --color-bg-surface-control) rather than ad-hoc hex fills.',
        'Maintain generous internal padding on the 4px grid (p-4 / 16px) and clear hairline separation dividers (--color-border-subtle).',
        'Top focal point of every card must clearly answer: What is this and what is my next action? Always render card titles in full --color-text-primary and follow ds-card-archetypes scan order.',
      ],
      variants: {
        heroCard: 'wk-card bg-[var(--color-bg-surface)] space-y-4',
        compactSubCard: 'wk-raised bg-[var(--color-bg-surface-raised)] rounded-lg',
      },
      accessibility: 'Passes WCAG AA contrast against --color-bg-canvas',
    },
    tailwindTokens: 'wk-card bg-[var(--color-bg-surface)] rounded-3xl space-y-4',
    rationale: 'Establishes one unified Treise Slate card elevation hierarchy across workouts, program, analytics, and modals.',
  },
  {
    id: 'ds-card-archetypes',
    name: 'Card system: one component type and three card archetypes',
    category: 'card',
    anatomy: {
      container:
        'Card: .wk-card (--radius-card 24px, --space-4 16px padding, --wk-card surface). Rows inside a card (workout rows, swap options): --radius-control 12px. Cells and controls inside a row (weight and rep inputs, segmented tabs): --radius-inset 8px, so corners nest concentrically. Sheet: .wk-card.wk-sheet with .wk-sheet-header (16px, then a --color-border-subtle hairline) and a scrolling .wk-sheet-body. Every block (eyebrow, title, summary, chart, SET column, KPI strip) starts at the card\'s 16px inner edge.',
      typography:
        'Title .wk-title / .wk-h1 (20px/600 --color-text-primary) | Eyebrow .wk-label (12px/500 uppercase --color-text-muted) | Summary line 1, the verdict: .wk-subhead (16px/500 --color-text-primary) | Summary line 2, the lever or signal: .wk-body (16px/400 --color-text-secondary) | KPI value .wk-number (20px/600) or .wk-display (32px/700), tabular-nums | Unit .wk-caption (12px/400 --color-text-muted) | Column header .wk-label | Status badge .wk-pill (non-interactive only)',
      colors:
        'Titles and KPI values --color-text-primary; summary line 2 and meta --color-text-secondary; labels, units and captions --color-text-muted; hairlines --color-border-subtle; the accent (--color-accent-primary / --color-status-positive) only for progress, a plotted trend line and a completed state; KPI figures never take it. Never the accent on neutral metadata such as a superset eyebrow. No raw colours: every value is a token.',
      states: {
        component:
          'Component (status or utility): one live state at a glance, e.g. the workout progress bar (6/16 sets) or the Workout recovery advisory. Uses the card surface, radius, tabular figures, the accent for progress and the HeaderActionButton, but not the card slots or the two-line summary.',
        action:
          'Action card (prime, then execute): ExerciseCard, the week hub. Header -> summary (top, no divider under it) -> canvas (optional trend line, then the sets grid or workout rows) -> optional expandable footer. The summary leads so the cue flows straight into the sets.',
        diagnostic:
          'Diagnostic card (inspect, then synthesise): Composition, a measurement, Strength, an exercise. Header (with the > HeaderActionButton) -> optional time scope (the existing TimelineToggle, directly under the header) -> canvas (borderless KPI strip and chart) -> hairline -> summary underneath -> optional secondary link. One object is one card in every context: an exercise is ProgressChartCard fed by buildExerciseTrendModel on the Progress tab, in the drill-in History tab and in the coach chat; the workout ExerciseCard keeps its own layout but reads the same calculation. Labels in sentence case ("Estimated max", "7-day average"); the exercise KPI strip is Estimated max (latest) | Best set | Last, every figure in --color-text-primary; the change flag sits directly under the figure it measures (the headline or the estimated max) and shows the amount alone ("▲ 2.7 kg"), measured from the start of what the chart shows, whose date is already under the line (the full "since Jun 7" is its spoken label); charts are the plain minimal line (no axes); dates read "Jun 7" (formatShortDate), with the year only when needed. The summary never repeats the headline or badge: line 1 says what the athlete’s own history shows moved the lift most (learnedLiftPattern: how often it was trained, or the reps of its best sets, in the 4-week blocks where the estimated max rose fastest; stated only with enough blocks on each side), else its pace of change; line 2 how it is trained lately against that pattern, and the best ever when it is not the latest; when the latest session set a new best (or reps rose at one weight), that finding is line 1 and the pattern, with how it is trained lately, is line 2. Composition is one row per metric (Weight, then Body fat % and Lean mass when a scale reports them, then Waist when measured), each with its figure, its change and its own plain line scaled to its own range (7-day averages), in the accent when moving the way the goal wants; never a stacked area from zero, which hides the change. Its summary follows the data the athlete has: a smart scale says what the change is made of (only after 12 weeks and beyond ±2, else the weight leads); weight and waist read the waist as the sign of fat; weight alone gives the pace against the goal and what the scale cannot show.',
        drillIn:
          'Drill-in sheet (navigate, then deep-dive): ExerciseDetailModal. Fixed top: title (no eyebrow) + close HeaderActionButton -> Overview | Form | History tabs -> hairline. Overview: standing and milestone -> summary (the only tab with one) -> anatomy and specs -> footer that depends on the entry point (today\'s prescription and Swap from a workout; In your program and Similar exercises from elsewhere). History: the exercise trend card (the diagnostic card the Progress tab and the coach chat show, without its card chrome, opening on All) -> flat hairline-separated session log (Set | Load x Reps | Reps in reserve).',
        bodySummary:
          'Body screen summary card (an action card at the top of Composition, Measurements and Muscle groups, under the segments and the time scope): title, then the two-line summary saying in words what the charts or cards below show (Composition from buildCompositionOverview; Measurements from buildMeasurementsSummary: what changed beyond tape error and what it means for the goal, else the left/right balance; Muscle groups from buildMuscleGroupsSummary: this week\'s sets and where strength is moving), then the segment\'s one primary action (Log weight, Log measurements) inside the card. No standalone action button above it, no KPI grid or caveat captions repeating the charts.',
        sparse:
          'One data point: keep both summary lines and state what is known, never a task for the athlete. "Your starting point is 40.2 cm." with a line 2 that adds a fact (what it is measured against, or what the first reading shows), not "check back in a week".',
      },
      touchTarget: 'HeaderActionButton is a 36px circle inside a 44px touch target; every row, tab and toggle >= 44px',
    },
    logic: {
      rules: [
        'Component or card: a surface that shows one live status, score or progress readout with no multi-part workflow or coaching summary is a component, exempt from the card slots and the two-line summary. A surface that owns a whole job (doing a lift, reading a trend, exploring history) is a card and must be exactly one of the three archetypes.',
        'Choosing the archetype, in order: (1) only one live status, score or progress bar -> component; (2) opened from another card to explore tabs, form or raw history -> drill-in sheet; (3) the athlete acts inside it (logging sets, choosing a workout) -> action card; (4) the athlete reviews progress or measurements in a feed -> diagnostic card.',
        'Card header archetype: 16px card padding, then a .wk-card-header row as tall as a HeaderActionButton (36px), so the title sits at the same height on every card and the first block starts 12px below. An eyebrow (.wk-label, only for grouping such as "Superset A1"; never on a standalone exercise or a sheet) sits above the title and never moves the button: the button aligns with the top of the header row. Sheets use .wk-sheet (the card has no padding; .wk-sheet-header holds the same header row and tabs; .wk-sheet-body scrolls at 16px). Never put p-0 on a .wk-card.',
        'Header actions: every icon-only header button (>, ..., X) is the circular HeaderActionButton. Never mix square and circular icon buttons. Bordered pills (.wk-pill) are only for non-interactive status badges such as "Building volume".',
        'Two-line summary (CoachSummaryText): line 1 is the verdict, line 2 the lever (action cards) or the signal the chart does not show (diagnostic cards). Two or three lines in all, complete spoken sentences, no shorthand (·, —, "Next:") outside labels, pills and table columns, and never a figure already shown in the KPI strip. Action cards lead with it; diagnostic cards place it under the canvas, after a hairline; drill-in sheets show it on Overview only; components and raw logs never carry it. It never sets the athlete homework.',
        'Numbers: tabular figures on every KPI, chart readout, set row and timer; units step down to .wk-caption so the numeral carries the weight. KPIs sit in a borderless strip of up to three columns, never in individual raised sub-cards. In a time series the strip sits above the chart when it is the current readout or colour key of the plotted line; in a profile (the Strength radar) the shape comes first and the strip under it is supporting proof.',
        'Charts follow the plain data vis rule: no axes, gridlines or labels that repeat what is already on screen. Time scope controls always sit above everything they change, never under a summary that changes with them. KPI figures stay in --color-text-primary; status colour belongs to the change flag and the line.',
        'Dialogs and forms: every dialog (swap, plate calculator, logging, import, settings sheets) uses the sheet layout: .wk-card.wk-sheet, a fixed .wk-sheet-header holding a .wk-card-header row (title, then the close HeaderActionButton), a hairline, then a scrolling .wk-sheet-body. Only drill-in sheets add the Overview | Form | History tabs. Settings and form cards (profile, goals, widgets, onboarding steps) use the .wk-card-header row and carry no two-line summary.',
        'Logging sheets (weight, measurements, one body part, active session): every typed number is a .wk-input box with its unit inside, the same box a set row logs with; field labels are .wk-meta-title in sentence case, never repeating the sheet title; one caption under the boxes carries the guidance and the last value, and an out-of-range number says "Check this number". A paired device or saved notice is one .wk-raised status row (indicator, title, one line, at most one .wk-btn-secondary action). The close button dismisses; the sheet ends in one full-width primary Save, with no Cancel beside it. A box is filled only from today\'s own reading; the last one is a placeholder. About you (height, age, sex) shows only the details not already captured by onboarding, Settings, Health Connect, the coach or a logged reading. Until a scale or tape is paired, its card leads with what tracking more than weight is worth and can be hidden (showScaleCard / showTapeCard); Settings, under Wearable & recovery, and the coach ("add my smart scale") bring it back.',
        'Supersets in the feed are grouped by proximity only: every exercise card full width, no connector rail, indent or group shell; 8px between cards of one superset and 24px between separate exercises or groups.',
      ],
      variants: {
        component: 'Status and utility components · CurrentSessionCard progress',
        action: 'Action card · ExerciseCard, ProgramProgressCard (week hub)',
        diagnostic: 'Diagnostic card · CompositionCard, MuscleProgressCard (measurements), StrengthOverviewCard, ProgressChartCard',
        drillIn: 'Drill-in sheet · ExerciseDetailModal',
        dialog: 'Dialog sheet · ExerciseSwapModal, PlateCalculatorModal, WeightLogModal and every other dialog',
        form: 'Form card · ProfileSettingsSections, GoalSettingsScreen, ProgressWidgetsScreen',
      },
      accessibility: 'Scannable for tired gym users; zero muted card headers; WCAG 2.1 AA >= 4.5:1 on all ink tiers; 44px touch targets; sheets keep role="dialog" and tab roles',
    },
    tailwindTokens: 'wk-card wk-sheet wk-sheet-header wk-sheet-body wk-card-header wk-raised wk-h1 wk-title wk-subhead wk-body wk-label wk-caption wk-number wk-display wk-pill --radius-card --radius-control --radius-inset --color-border-subtle --color-accent-primary',
    rationale: 'Every surface is either a single-signal component or one of three card archetypes, each with a fixed slot order, built only from existing tokens and text styles, so any screen reads the same way: what it is, the answer, the evidence.',
  },
  {
    id: 'ds-suggestion',
    name: 'Suggestion',
    category: 'card',
    anatomy: {
      container: 'Sits in the card it belongs to: its own wk-card in the Program carousel (dots below when there is more than one), below a hairline in the Balance card, in the exercise sheet\'s raised section. Never a box inside a box.',
      typography:
        'Line 1, the change: wk-subhead in primary ink. Line 2, why: wk-body in secondary ink. Dismiss: an X HeaderActionButton in the top right. Accept: a small wk-btn-secondary under the lines, never a primary button.',
      colors:
        'Line 1 --color-text-primary; line 2 --color-text-secondary; Accept --color-action-secondary-bg; once accepted, a positive "Applied to your program" line replaces Accept.',
      states: {
        open: 'Open: two lines, the X and Accept.',
        applied: 'Applied: "Applied to your program" (role="status") replaces Accept and the X, then the suggestion leaves.',
        dismissed: 'Dismissed (X): the suggestion fades out.',
      },
      touchTarget: 'The X and Accept are 44px targets.',
    },
    logic: {
      rules: [
        'Two lines only, from the intervention (coachInterventions.ts headline / reason). Line 1 is the change as an instruction, in a few words: "Start with Romanian deadlift". At most SUGGESTION_HEADLINE_MAX_CHARS, no full stop.',
        'Line 2 is why, in one short sentence: "Train it first to balance your strength profile." At most SUGGESTION_REASON_MAX_CHARS. It names any further change the suggestion makes ("with one more set"), so Accept never does something the card did not say.',
        'The button says Accept. It is a small secondary button: accepting a suggestion is never the screen\'s main action.',
        'Every suggestion shows a Forged Bronze study on the right, edge to edge and faded into the card on the left and bottom, with the two lines kept to the left; the surface clips it. The study is female or male by the athlete\'s sex. A suggestion about a strength standard (a gap between lifts, push and pull balance, left and right balance) shows that movement\'s statue (standardStatue: squat, deadlift, bench, press, chin-up); a swap onto dumbbells or a barbell shows a standing figure holding that equipment (SUGGESTION_ILLUSTRATION_BY_EQUIPMENT); else the default study. Until a kind of change has its own (SUGGESTION_ILLUSTRATION in Header.tsx), it shows the default split-squat statue.',
        'Dismiss is the X in the corner. No badge, source label, metadata line, pills, sparkle icons, quote bars or nested boxes; the full reasoning stays with the coach (rationale) and the science library.',
      ],
      variants: {
        program: 'Program · Suggested changes: own card, swiped when there is more than one',
        balance: 'Progress · Balance: below the finding',
        exercise: 'Exercise details: raised section',
      },
      accessibility: 'Line 1 is a heading (h3); the X is labelled "Dismiss: <line 1>" and Accept "Accept: <line 1>"; the applied line is role="status".',
    },
    tailwindTokens: 'wk-subhead wk-body wk-btn-secondary wk-icon-button wk-card wk-raised --color-border-subtle',
    rationale: 'A suggestion reads the same wherever it appears: what changes and why, at a glance, with the choice to take it or close it, so it feels like an offer rather than a task.',
  },
  {
    id: 'ds-object-rows',
    name: 'One row per object',
    category: 'card',
    anatomy: {
      container:
        '.wk-object-rows list: rows at least 64px tall, 12px between slots, a --color-border-subtle hairline between rows. The one row the athlete can start sits raised (--wk-raised, --radius-control 12px, 12px side padding) with no hairlines around it.',
      typography:
        'Name .wk-subhead (16px/500, sentence case) | Metadata .wk-caption (12px/400 muted), one line, parts joined with " · " | Figure .wk-number (20px/600 tabular) with its unit in .wk-caption | A row nested under another (a set) names itself in .wk-body',
      colors:
        'Name and figure --color-text-primary; metadata --color-text-muted; done tick --color-status-positive beside "Done" in --color-text-secondary; the current pill --color-state-selected with --color-state-selected-fg.',
      states: {
        done: 'Done: a mint tick and "Done" at the start of the metadata line, no fill.',
        current: 'Current: the only filled pill, "Up next" on a workout, "Now" on a phase. The row is raised when it can be started.',
        upcoming: 'Upcoming: no pill; the metadata line carries its date.',
      },
      touchTarget: 'A row that opens something is one button of at least 64px with a chevron; a row that does not open has no chevron.',
    },
    logic: {
      rules: [
        'Every object shown in a list draws its row from ObjectRow, so the same object looks the same on every screen. Slots, in order: name, one metadata line, one figure, chevron.',
        'Exercise (ExerciseRow): metadata is the context first (the day last done, "Dec 10", or the program\'s "3 sets of 8–12 reps"), then "Estimated max 112 kg"; the figure is what the card measures (heaviest set, today\'s target, level). It opens the exercise details.',
        'Workout (WorkoutRow): metadata is day ("Mon" this week, else "Thu, Dec 10"), length ("46 min": planned to come, logged once done), then hard sets ("16 hard sets" to come, "14/16 hard sets" done); chevron when it opens. Raised only when it is up next.',
        'Session (SessionRow): a saved workout named by its date ("Thu, Dec 10"); metadata is the workout, the estimated max when the list is about one exercise, then the time.',
        'Set (LoggedSetRow): nested under its exercise or session, "Set 2" in body ink; metadata is the reps in the tank in words ("2 reps in the tank", "Nothing in the tank"), never RIR or "@2R"; the figure is load × reps ("70 kg × 8", "45 s hold"). It never opens. The saved-workout sheet and the exercise history show the same Set row.',
        'A row drops any metadata its card already says (a session sheet\'s rows don\'t repeat its date).',
        'Never instructions in a row or header ("Tap one to log"), never "•" or brackets as separators, and dates only as formatShortDate ("Dec 10") or, in lists by day, formatWorkoutDate ("Thu, Dec 10").',
      ],
      variants: {
        exercise: 'Exercise row · Strength standards, Personal bests, planned workout, saved workout',
        workout: 'Workout row · Program this week and every program week',
        session: 'Session row · Exercise history',
        set: 'Set row · Exercise history, saved-workout sheet',
      },
      accessibility: 'Rows that open are buttons with a spoken label ("Open details for Barbell back squat"); status is text, never colour alone.',
    },
    tailwindTokens: 'wk-object-rows wk-object-row wk-row-done wk-row-current wk-subhead wk-caption wk-number wk-chevron --wk-raised --radius-control --color-border-subtle --color-state-selected',
    rationale: 'Consistency follows the object, not the screen: an exercise or a workout reads the same wherever it appears.',
  },
  {
    id: 'ds-badge-status',
    name: 'Semantic Status Badge / Indicator (.wk-pill)',
    category: 'badge',
    anatomy: {
      container: 'wk-pill inline-flex items-center min-h-[24px] rounded-[var(--radius-inset)] px-2 py-1',
      typography: '12px / 16px 500 text-transform: none tracking-[0.01em]',
      colors: 'Neutral: --color-bg-surface-control/--color-text-secondary | Positive: --color-status-positive-soft/--color-status-positive | Warning: --color-status-warning-soft/--color-status-warning | Danger: --color-status-danger-soft/--color-status-danger-fg | Info: --color-status-info-soft/--color-status-info',
      states: {
        default: 'Quiet bordered read-only informational badge surface (--wk-pill: var(--color-bg-surface-control) + 1px border-subtle) with WCAG AA verified secondary ink (--color-text-secondary, 6.23:1 on control)',
      },
      touchTarget: 'N/A (Read-only informational badge only; never interactive)',
    },
    logic: {
      rules: [
        '.wk-pill (background: var(--wk-pill) / var(--color-bg-surface-control), 1px solid var(--color-border-subtle), border-radius: var(--radius-inset) / 8px, min-height: 24px, color: var(--color-text-secondary), 12px/500 normal-case +0.01em) is reserved strictly for non-interactive informational badges (e.g. Watch, Fitbit, Balanced, Up next, A1) and must never be used on <button> elements.',
        'Colour roles are codified in COLOUR_ROLES: Progress = --color-status-positive (done, goal met, favourable change; never selection or decoration), Selected = --color-state-selected (white), Information = --color-status-info (where the athlete is now, device readings), The wrong way or take care = --color-status-warning, Stop or error = --color-status-danger (never training data), Neutral = --color-status-neutral.',
        'Goal types and third-party services never receive custom brand or goal-specific colors; danger text on dark slate uses --color-status-danger (>= 4.65:1 AA).',
      ],
      variants: {
        neutralInfo: 'wk-pill with var(--color-bg-surface-control) fill and var(--color-text-secondary) ink (e.g. Watch, A1, Balanced)',
        primed: 'status-positive-soft with status-positive ink',
        amberShield: 'status-warning-soft with status-warning ink',
        jointStrain: 'status-danger-soft with status-danger-fg ink',
        telemetryInfo: 'status-info-soft with status-info ink (non-progress metrics)',
      },
      accessibility: 'Verified text-to-surface contrast ratio >= 4.5:1 AA',
    },
    tailwindTokens: 'wk-pill text-xs font-medium rounded-lg min-h-[24px]',
    rationale: 'Allows athletes to scan physiological state and non-progress telemetry with strict semantic meaning and accessible contrast.',
  },
  {
    id: 'ds-input-numeric',
    name: 'Numeric Load & Reps Stepper Input',
    category: 'input',
    anatomy: {
      container: 'wk-input flex items-center bg-[var(--color-bg-surface-raised)] rounded-lg min-h-[48px]',
      typography: 'wk-number (20px/600 Inter tabular-numbers) text-center; general text fields >= 16px (wk-field)',
      colors: 'Pending: var(--color-text-muted) | Completed: var(--color-text-primary) | Focus: 2px --color-border-focus',
      states: {
        default: 'text-[var(--color-text-muted)] tabular-numbers',
        completed: 'text-[var(--color-text-primary)] tabular-numbers',
        focus: 'outline: 2px solid var(--color-border-focus)',
      },
      touchTarget: 'Min 48px vertical height (min-h-[48px])',
      iconSpec: 'Minus/Plus icons w-3.5 h-3.5 stroke-[2]',
    },
    logic: {
      rules: [
        'Always selects all text on focus for effortless 1-tap overwrite on mobile keyboards.',
        'Pre-fills with target load and target reps from progression engine or previous session in muted ink (0.64, 5.40:1 AA) until completed.',
        'Uses >= 16px on text fields (.wk-field) and 20px/600 tabular-nums on numeric cells (.wk-input) to prevent mobile auto-zoom and layout jitter.',
      ],
      variants: {
        weightInput: 'Displays weight unit with plate calculator quick-trigger',
        repsInput: 'Displays reps with increment/decrement steppers',
      },
      accessibility: 'Accessible aria-label specifying exercise, set number, and metric',
    },
    tailwindTokens: 'wk-input wk-field rounded-lg text-center text-xl font-semibold tabular-numbers min-h-[48px]',
    rationale: 'Gym fingers are sweaty and fatigued; inputs must be forgiving, >= 16px, pre-filled clearly without mimicking completed logs.',
  },
  {
    id: 'ds-modal-dialog',
    name: 'Modal Sheet & Dialog',
    category: 'modal',
    anatomy: {
      container: 'fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 backdrop-blur-md',
      typography: 'Title: wk-h1 (20px/600 sentence case) text-[var(--color-text-primary)]; Subtitle: wk-caption (12px/400) text-[var(--color-text-muted)]',
      colors: 'Modal Box: bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] shadow-2xl; Backdrop: var(--color-bg-scrim)',
      states: {
        default: 'Sliding up from bottom on mobile, centered on tablet/desktop on 24px card radius',
      },
      touchTarget: 'Close button min-h-[44px] min-w-[44px]',
    },
    logic: {
      rules: [
        'Modal header must feature a clear dismiss button (x) with min-h-[44px] touch target.',
        'Backdrop uses --color-bg-scrim with heavy blur to isolate interaction context.',
        'Action button group places primary CTA clearly above or beside bordered secondary cancel action.',
      ],
      variants: {
        actionSheet: 'Bottom-sheet style on mobile with confirmation button',
        fullModal: 'Centered dialog for deep configurations like telemetry or split editor',
      },
      accessibility: 'Traps focus, supports Escape key dismiss, aria-modal="true" role="dialog"',
    },
    tailwindTokens: 'bg-[var(--color-bg-surface)] p-4 sm:p-6 rounded-3xl shadow-2xl space-y-4 max-w-md w-full',
    rationale: 'Keeps focused secondary flows contextual and consistent with the Treise Slate surface model.',
  },
  {
    id: 'ds-nested-radius',
    name: 'Shift Nudge Concentric Radius Invariant',
    category: 'layout',
    anatomy: {
      container: 'Outer container with 4px-grid padding enclosing inner nested container',
      typography: 'N/A (Geometric Rule)',
      colors: 'Outer: var(--color-bg-surface) | Inner: var(--color-bg-surface-raised) or var(--color-bg-canvas)',
      states: {
        default: 'Concentric corners where negative space between curves remains mathematically constant on the 4px ladder',
      },
      touchTarget: 'Preserves inner touch target boundaries without corner clipping',
    },
    logic: {
      rules: [
        'Shift Nudge Nested Radius Formula: Inner Radius = Outer Radius - Padding, quantized to 4px multiples.',
        'Canonical Treise radius ladder: --radius-card 24px -> --radius-tray 16px -> --radius-control 12px -> --radius-inset 8px -> --radius-badge 4px.',
        'Outer card (24px) with p-4 (16px padding) uses 8px (--radius-inset) for nested wells/inputs; outer tray (16px) with p-1 (4px padding) uses 12px (--radius-control) for segments.',
      ],
      variants: {
        cardToWell: 'rounded-3xl (24px) outer with p-4 (16px) -> rounded-lg (8px) nested wells & inputs',
        trayToSegment: 'rounded-2xl (16px) outer tray with p-1 (4px) -> rounded-xl (12px) segment controls',
      },
      accessibility: 'Optical harmony reduces cognitive fatigue and visual jarring during intense gym workouts',
    },
    tailwindTokens: 'Outer: rounded-3xl p-4 | Tray: rounded-2xl p-1 | Control: rounded-xl | Well: rounded-lg | Badge: rounded',
    rationale: 'Concentric 4px radii prevent corner pinch so negative space flows naturally across every nested surface.',
  },
  {
    id: 'ds-spatial-grid',
    name: 'Treise 4px Implicit Spatial Grid & Proximity Hierarchy',
    category: 'layout',
    anatomy: {
      container: 'Multi-tiered vertical rhythm utilizing strict 4px baseline increments (--space-1..8)',
      typography: 'N/A (Spatial Scale)',
      colors: 'Negative space over var(--color-bg-canvas)',
      states: {
        default: 'Fixed pixel rhythm across cards, sections, and active workouts (zero viewport-scaling --f multipliers)',
      },
      touchTarget: 'Ensures >= 8px separation between interactive controls and >= 44px/48px target heights',
    },
    logic: {
      rules: [
        'All margins, paddings, gaps, and radii strictly snap to 4px multiples (4, 8, 12, 16, 20, 24, 32px; --space-1..8) without viewport-proportional --f scaling.',
        'Law of Proximity: Internal card padding (16px) and module gaps (12–16px) keep related metrics tightly bound while separating distinct cards.',
        'Mobile page containers apply px-4 (16px gutter) and pb-28 (112px bottom dock clearance) so the floating dock never clips content.',
      ],
      variants: {
        microGap: 'gap-1 (4px) or gap-2 (8px) for tightly grouped badges and controls',
        elementGap: 'gap-3 (12px) or gap-4 (16px) for card lists and multi-column forms',
        cardPadding: 'p-4 (16px) default card padding; p-3 (12px) raised inner wells',
        dockClearance: 'pb-28 (112px) safe bottom clearance above NavigationBar',
      },
      accessibility: 'WCAG 2.5.8 compliant: maintains generous separation between adjacent tap targets',
    },
    tailwindTokens: 'px-4 pb-28 space-y-3 gap-2 gap-3 p-4 p-3',
    rationale: 'Fixed 4px spatial increments eliminate viewport-scaling drift and create a predictable, hardware-grade rhythm on every screen.',
  },
  {
    id: 'ds-squint-hierarchy',
    name: 'Shift Nudge Squint Test & Focal Point Authority',
    category: 'layout',
    anatomy: {
      container: 'Full viewport layout structure and visual weight distribution',
      typography: 'Primary: wk-title / wk-number (16px–20px font-semibold); Secondary: var(--color-text-muted)',
      colors: 'Primary CTA var(--color-action-primary-bg), positive progress var(--color-status-positive), non-progress telemetry var(--color-status-info) over var(--color-bg-canvas)',
      states: {
        squintPass: 'When blurred, the primary action and active exercise card are unmistakably obvious in < 200ms',
      },
      touchTarget: 'Primary focal element commands prominent touch envelope (>= 48px)',
    },
    logic: {
      rules: [
        'The Squint Test Rule: An interface is not a democracy; elements cannot compete with equal visual weight.',
        'Exactly ONE primary focal point per screen or modal dialog.',
        'Active exercise card holds highest visual weight in the training view; segmented mode controls and bordered secondary actions remain quiet neutrals.',
        'Primary action uses high-contrast white-on-slate (--color-action-primary-bg / --color-action-primary-fg); selection is the same white (--color-state-selected); Blue (--color-status-info) is a device reading and Mint (--color-status-positive) is achieved progress.',
      ],
      variants: {
        trainingView: 'Focal 1: Current Exercise Card -> Focal 2: Solid Checkmark -> Focal 3: Finish Workout CTA',
        analyticsView: 'Focal 1: 7-Day EMA Weight Hero -> Focal 2: Strength vs Bodyweight Chart',
      },
      accessibility: 'Guarantees immediate cognitive orientation for visually impaired or physically exhausted lifters',
    },
    tailwindTokens: 'Primary CTA: wk-button bg-[var(--color-action-primary-bg)] text-[var(--color-action-primary-fg)] font-semibold | Active Card: wk-card',
    rationale: 'Athletes in the middle of a heavy compound set experience tunnel vision; visual hierarchy must be ruthless so orientation requires zero effort.',
  },
  {
    id: 'ds-ai-coach-navigation-rule',
    name: 'Treise Single Entry Invoked-Layer Rule',
    category: 'navigation',
    anatomy: {
      container: 'NavigationBar.tsx connected 3-tab destination pill + detached right-hand AI coach pill with matching rounded-full curvature',
      typography: 'Destination & AI coach labels: text-xs font-medium (active) / font-normal (inactive) on a single shared baseline',
      colors: 'Active destination: var(--color-text-primary) + glow | Inactive: var(--color-text-secondary) | AI coach button: var(--color-coach-surface) 20x20 T + var(--color-coach-accent) 4-point spark & label',
      states: {
        active: 'font-medium using var(--color-text-primary)',
        inactive: 'font-normal using var(--color-text-secondary) / var(--color-coach-accent)',
      },
      touchTarget: 'Min 44px vertical height (h-16 segmented nav pill and h-16 min-w-[80px] rounded-full AI coach pill)',
      iconSpec: '20x20 Lucide keyline grid (1.85–2.15px round strokes): Dumbbell, CalendarDays, TrendingUp in nav bank; unified geometric T + crisp copper 4-point AI spark in AI coach pill',
    },
    logic: {
      rules: [
        'Detached right-hand Treise pill is styled like the tabs: the same h-16 height, rounded-full curvature, surface, overhead highlight rim, icon and label ink, and active glow as the 3-tab navigation bank (no copper).',
        'Zero dedicated coach cards are permitted on the workout/training tab.',
        'Zero coach buttons, pills, sparkles, or icons are permitted in the top application header.',
        'Tapping Treise opens the invoked Treise assistant sheet over the current screen.',
      ],
      variants: {
        bottomNavTab: 'Detached rounded-full "Treise" pill to the right of the connected 3-tab segmented pill in NavigationBar.tsx',
      },
      accessibility: 'aria-label="Open Treise AI coach" with visible "Treise" label, aria-haspopup="dialog", rounded-full pill radius matching nav bank, and min-h-[44px] touch target',
    },
    tailwindTokens: 'fixed bottom-0 left-0 right-0 z-40 px-3; flex-1 h-16 rounded-full + shrink-0 h-16 min-w-[80px] px-4 rounded-full',
    rationale: 'Separating Treise from the destination tabs signals that Treise is an invoked layer while keeping athletes 100% focused on their workout.',
  },
  {
    id: 'ds-ai-coach-sheet',
    name: 'Treise Chat Sheet & Structured Reply Cards',
    category: 'modal',
    anatomy: {
      container: 'Top-radius 24px overlay sheet with grab bar, scrollable message thread, single-row quick-reply strip, and pill composer',
      typography: 'Brand title in wk-h1 (--color-coach-surface), headline greeting text-xl/600, message & card copy wk-body (max-w-prose), citations & timestamps wk-caption',
      colors: 'Assistant cards wk-card; User bubble wk-raised + subtle mint border; Memory badge & scientific accents in --color-accent-primary; Confirmation warning in --color-status-warning; Send / Confirm CTAs in --color-action-primary-bg / --color-action-primary-fg',
      states: {
        opening: 'Editorial headline prompt with contextual quick-reply chips and empty composer',
        richReply: 'Supports Saved to Athlete Memory badge, OOUX Mutation Receipt diff + Undo, Destructive Confirmation prompt, and Scientific Rationale citations',
        pending: 'Three staggered wk-typing-dot mint pulses paired with inferred status caption and optional floating New message scroll pill (with pb-16 bottom clearance)',
      },
      touchTarget: '44px minimum height on expand/close circular buttons, quick-reply chips, confirmation/undo actions, textarea (>= 16px), and circular send button',
    },
    logic: {
      rules: [
        'Opening line stands alone cleanly before conversation starts; subsequent turns align user right and assistant left at 82% max width with max-w-prose.',
        'Program and workout mutations surface structured inline receipt diffs (with Undo) or amber confirmation cards instead of hiding changes in prose.',
        'Quick-reply and follow-up chips stay in a single horizontal scrollable row above the >= 16px multiline composer; message thread increases bottom padding whenever the New message jump pill is visible.',
      ],
      variants: {
        sheet: 'Compact fly-up sheet capped at 74dvh / 640px for quick mid-session checks',
        expanded: 'Full-height conversation sheet respecting visualViewport height and safe-area insets',
      },
      accessibility: 'role="dialog" aria-modal="true" when presented as overlay; aria-live="polite" on streaming status; 44px touch targets throughout',
    },
    tailwindTokens: 'wk rounded-t-3xl wk-card wk-raised wk-body wk-label wk-pill wk-typing-dot min-h-[44px]',
    rationale: 'Structured confirmation, diff receipts, and concise scientific citations keep mid-workout coaching legible and reversible without cluttering primary logging tabs.',
  },
  {
    id: 'ds-ai-ooux-context',
    name: 'OOUX Domain Model, COPE Ontology & 3-Tier ContextEnvelope',
    category: 'layout',
    anatomy: {
      container: 'Working State + Episodic Memory + Semantic Memory & KG Edges assembled by buildContextEnvelope() for Coach System Prompt grounding',
      typography: 'Object and schema metadata in wk-label (12px/600), wk-body (16px/400), and wk-caption (12px/400) with tabular-nums telemetry',
      colors: 'Read-only live topology in var(--color-status-info); achieved progress edges in var(--color-status-positive); injuries and contraindications in var(--color-status-warning) / var(--color-status-danger)',
      states: {
        working_state: 'Current app_route plus OouxAthlete, OouxProgram, OouxWorkout, OouxExercise[] (incl. timed holds & notes), and OouxGoal[]',
        episodic_memory: 'Last 5 completed workouts, recent ActiveDay[] activities, ExerciseNote[] timeline, recent PRs, stalled lifts, and adherence streak days',
        semantic_memory: 'Persistent AthleteMemoryFact nodes (6 categories) + derived AthleteExerciseEdge contraindications + AthleteKnowledgeGraph edges',
      },
      touchTarget: 'N/A (AI Context Schema & Graph Topology Contract)',
    },
    logic: {
      rules: [
        'Every AI request builds a live ContextEnvelope (schema_version 1.0) over the 7 OOUX objects (Athlete, Program, Workout, Exercise, Goal, ActiveDay, ExerciseNote) from OOUX_OBJECT_SCHEMAS plus COPE core and physiological entities.',
        'Store weights internally in kg (OouxExercise.target_weight_kg, bodyweight_kg, training_maxes_kg) and project display strings in weight_unit using one canonical source per metric.',
        'Derive AthleteExerciseEdge (CONTRAINDICATED_WITH, AVOIDS, HIGH_JOINT_STRAIN) deterministically via deriveContraindicationEdges() from saved memories and elevated Knowledge Graph joint strain profiles.',
        'Enforce strict Read-Only vs Mutable boundaries: AI cannot alter historical workouts, completed sets, recovery biometrics, E1RM formulas, or progressive overload weights.',
      ],
      variants: {
        workingState: 'Route + current Workout, Program, and Goals snapshot for tactical mid-session coaching',
        semanticGraph: 'Persistent AthleteMemoryFact nodes and CONTRAINDICATION_RULES edges persisted across sessions',
      },
      accessibility: 'Every object field, relationship edge, and prompt fact is human-readable and mirrored by deterministic on-screen receipts or labels',
    },
    tailwindTokens: 'wk-card wk-raised wk-label wk-body wk-caption --color-status-info --color-status-positive --color-status-warning --color-status-danger',
    rationale: 'AI quality depends on a single-source object graph. Providing explicit OOUX schemas, COPE domain links, and contraindication edges prevents invented anatomy, unit mix-ups, and stale program advice.',
  },
  {
    id: 'ds-ai-tool-grounding',
    name: 'AI Tool Contracts, Contextual Routing & Multi-Gate Quality Filter',
    category: 'modal',
    anatomy: {
      container: 'COACH_TOOL_DECLARATIONS + Confirmation/Undo Pipeline + CoachPlace Contextual Opening + 5-Surface Anti-Hallucination Gates',
      typography: 'Tool schemas and validator contracts in wk-label (12px/600), wk-body (16px/400), and wk-caption (12px/400) wrapped cleanly for mobile viewports',
      colors: 'Verified gates and committed diffs in var(--color-status-positive); confirmation prompts in var(--color-status-warning); injury safety stops and mutation failures in var(--color-status-danger); routing in var(--color-status-info)',
      states: {
        awaiting_confirmation: 'Explicit confirmation card rendered before destructive mutations such as reset_program',
        success: 'Committed CoachStateDiff receipt plus one-tap Undo snapshot',
        error: 'enforceMutationTruthfulness restores previous state and blocks false success claims',
      },
      touchTarget: 'Confirm, Cancel, Undo, and contextual CoachHook triggers maintain >= 44px height',
    },
    logic: {
      rules: [
        'Restrict tool calling to four declared tools (reset_program, swap_exercise, adjust_workout_volume, save_athlete_memory); read-only questions (?) must never execute unprompted mutations.',
        'Safety circuit-breaker (buildSafetyResponse) intercepts urgent medical or sharp joint pain before any model inference or tool execution runs.',
        'Route every remote or local sync outcome through enforceMutationTruthfulness so failed saves never claim success.',
        'Pass every AI-written surface (Coach Chat, Exercise 2-Line Brief, Workout Finish Summary, Progress Goals Summary, Body Composition Insight) through runReadAloudQaGate and surface fact checkers with at most one corrective retry before deterministic fallback.',
      ],
      variants: {
        chatGrounding: 'acceptCoachAnswer + contradictsRecovery + misnamesEquipment + changesPlanWeight + contradictsMuscleTargets + genericRepTarget',
        cardBriefs: 'checkExerciseNote (2 lines, zero grid leakage), checkIdentityMessage, checkWorkoutSummary, checkGoalsSummary + rejected cache',
      },
      accessibility: 'Every AI mutation produces an explicit diff card, confirmation prompt, or deterministic fallback with zero silent state drift',
    },
    tailwindTokens: 'wk-card wk-raised wk-pill wk-btn-secondary --color-status-positive --color-status-warning --color-status-danger --color-status-info',
    rationale: 'Holding every AI tool call and generated sentence to deterministic biomechanical and factual gates eliminates hallucinated loads, unconfirmed resets, and off-voice copy.',
  },
  {
    id: 'ds-onboarding-flow',
    name: '3-Screen Onboarding & Setup Editor Flow',
    category: 'layout',
    anatomy: {
      container: 'Opaque full-screen overlay (var(--color-bg-canvas) + 28% top surface gradient) constrained to max-w-448px, or inline PhoneStage specimen in catalog',
      typography: 'Screen titles use .wk-page-title (32px/700); the editing sheet heading uses 20px/600; cited findings use .wk-caption in --color-text-muted (--color-text-primary); body 16px/400 (var(--wk-body), 65ch max); fieldset legends 12px/500 (--color-text-muted); option rows 16px/500 with 12px detail',
      colors: 'Step progress bar & active selection ring use var(--wk-accent) over --color-status-positive-soft; primary Continue/Start CTA uses --color-action-primary-bg / --color-action-primary-fg; inline validation alert uses --color-status-danger-fill; unselected choices sit on --wk-card + --color-border-subtle',
      states: {
        step1: 'What Treise does (one cited finding) + goal + Build my program; Import my program or log skips screen 2',
        step2: 'Your setup: where you usually train (Gym, Home or both, multi-select), home gear only when Home is picked (none = bodyweight), how long you have lifted',
        step3: 'Train to how you recovered: Apple Health or Health Connect (one cited finding, read only), inside the native apps only; Not now finishes',
        editing: 'Returning athlete "Where you train" sheet: screen 2 alone with Close and Escape; keeps today\'s place when it is still a usual place or bodyweight',
      },
      touchTarget: '>= 44px on Back, Close, goal, place, equipment and experience buttons; >= 48px primary sticky CTA',
    },
    logic: {
      rules: [
        'Full-screen overlay keeps solid backgroundColor: var(--color-bg-canvas) beneath the top gradient so underlying tabs never bleed through.',
        'Screens 1 and 3 pair an animated canvas-safe SVG illustration with one value sentence and one cited finding; Escape closes the editor; focus outlines stay visible.',
        'Goal choices always map to GOAL_DISPLAY_NAME (Build Muscle, Get Lean, Stay Lean) and never expose internal phase names.',
        'Usual places are multi-select (Gym, Home); bodyweight is not a place. Home equipment pills default to empty for new athletes, appear only when Home is picked, and none ticked means bodyweight sessions at home.',
      ],
      variants: {
        firstRun: 'Screens 1-3 (2 in a browser)',
        editPlace: 'Returning athlete screen 2 ("Where you train") launched from Workout menu or Settings',
      },
      accessibility: 'progressbar announces the step of 2 or 3, heading receives focus on step change, an empty place choice announces its error via role=alert and aria-describedby',
    },
    tailwindTokens: 'wk fixed inset-0 z-50 wk-button wk-field wk-pill --color-bg-canvas --wk-card --wk-accent --color-status-positive-soft --color-action-primary-bg',
    rationale: 'Three screens, each led by what Treise does for the athlete: the goal, the setup and recovery. Every choice is preselected, body stats come from the health connection, and an import skips the setup.',
  },
  {
    id: 'ds-info-experience',
    name: 'Information Experience: Ontology (Objects vs Concepts) & Semiotics Contract',
    category: 'layout',
    anatomy: {
      container: 'Two-layer Information Strategy (Ontology) -> Information Design (Semiotics) specification in Section 09 of DesignSystemApp and contentStrategy.ts',
      typography: 'Ontology concepts, vocabulary rules, and visibility matrices styled with wk-label, wk-title, wk-body, and wk-caption tokens',
      colors: 'Canonical terms highlighted with --color-accent-primary; deprecated terms flagged with --color-status-warning / --color-status-danger; suppressed surfaces muted on --wk-raised',
      states: {
        ontology: 'CORE_CONCEPTS vs CORE_OBJECT_DEFINITIONS, CONTROLLED_VOCABULARY, and IA_PROGRESS_TAXONOMY',
        semiotics: 'PRAGMATIC_VISIBILITY_MATRIX across 6 training contexts, BW vs loaded set semantics, Syntactics card grammar, and cross-tab Choreography',
      },
      touchTarget: '>= 44px on cross-tab choreography links such as ExerciseCard note history -> Progress Training insights',
    },
    logic: {
      rules: [
        'Separate abstract organizing Concepts (Scheduled Day, Performance & Standards, Body & Recovery Insights, Program & Progression) from data-backed Object instances (Workout, ActiveDay, RestDay, Exercise, Set, ExerciseNote, Goal).',
        'Enforce a single Controlled Vocabulary across UI and AI Coach: locations are Full Gym / At Home / Bodyweight (never Travel); unlifted days read Rest day (never Non-training day); replacements use Swap exercise.',
        'Separate Training insights (KnowledgeGraphCard + Exercise notes timeline) as its own top-level Progress surface rather than nesting it under Strength standards.',
        'Bind Pragmatics visibility strictly per mode (Active Set Logging suppresses Steps card; Future Day Preview suppresses today session & Finish button) and display BW rather than misleading 0 on zero-added-load sets.',
      ],
      variants: {
        strategy: 'Definitions, Relationships, Controlled Vocabulary & IA Taxonomy',
        semiotics: 'Semantics, Pragmatics Visibility Matrix, Syntactics & Choreography',
      },
      accessibility: 'Direct 44px Choreography links connect ExerciseCard notes to Training insights without hiding notes inside Strength standards',
    },
    tailwindTokens: 'wk-card wk-raised wk-label wk-title wk-body wk-caption wk-pill --color-accent-primary --color-border-subtle',
    rationale: 'Treating Ontology and Semiotics as an executable design-system contract prevents vocabulary drift, surface leaks, and disconnected AI mental models.',
  },
  {
    id: 'ds-exercise-detail-tabs',
    name: 'Canonical 2-Tab Exercise Detail Modal (Overview · History)',
    category: 'modal',
    anatomy: {
      container: 'Portal modal dialog (wk-card max-w-lg max-h-[88vh]) with sticky header + 2-tab .wk-segments bar and scrollable tabpanel body',
      typography: 'Title in wk-h1, compact Equipment · Primary muscle caption, section headers in wk-label, targets/metrics in wk-subhead & wk-title (tabular-nums)',
      colors: 'Elevated tab tray (--color-bg-surface-raised inside .wk-card), active tab (--color-action-secondary-bg), Best PR in --color-status-positive, Coach intervention in --color-coach-accent',
      states: {
        overview: 'The exercise itself, the same from every entry point: coach intervention when one is surfaced; Today (only when opened from a workout card): the card briefing, then weight, reps in the tank, rest and tempo as figures, why the weight, warm-up; What it trains; How to do it (numbered plain-word cues and a Find a demo on YouTube link that opens YouTube); Common mistakes with fixes',
        history: 'Progress and sessions as one job: the exercise chart card (estimated max, best set, last, trend, cadence and best) then logged sessions newest first',
      },
      touchTarget: '>= 44px Close button, tab segments, the exercise name on the card, and the YouTube demo link',
    },
    logic: {
      rules: [
        'ExerciseCard carries only the exercise sequence badge (1A, 1B, 2); rep ranges live naturally in the 2-line summary, while weekly muscle volume and bodyweight/assisted load details live in ExerciseDetailModal and WeeklyVolumeCard on the Program tab.',
        'Serves as the single canonical view of an Exercise object from every entry point (Workout ExerciseCard, Progress Strength card & pinned exercises, PastWorkoutModal, and Program custom exercises).',
        'Default tab is Overview. Tapping the exercise name on a workout card, or Exercise details in its menu, opens it with fromWorkout so the Today section shows; every other entry point leaves Today out.',
        'Supports keyboard tab navigation (ArrowLeft / ArrowRight) and Escape close.',
      ],
      variants: {
        workoutEntry: 'Adds the Today section: the card briefing, four figures (weight, reps in the tank, rest, tempo), why the weight, warm-up. Swap and add set stay in the card menu.',
        referenceEntry: 'Opened via buildInspectExerciseSession from Progress, Program, Past Workouts or the coach: no Today section; progress lives on History',
      },
      accessibility: 'role="dialog" aria-modal="true", role="tablist" / role="tab" / role="tabpanel" with aria-selected and aria-controls',
    },
    tailwindTokens: 'wk fixed inset-0 z-50 wk-card wk-raised wk-segments grid-cols-2 wk-segment wk-btn-secondary',
    rationale: 'Two jobs, two tabs, as in the established lifting logs: what the exercise is and how to do it, then how it has gone. One structure everywhere; only the Today section depends on arriving from a workout card.',
  },
  {
    id: 'ds-program-adaptation-carousel',
    name: 'Ordered Program Adaptation Suggestion Carousel',
    category: 'card',
    anatomy: {
      container: 'Canvas-level horizontal snap carousel (flex gap-3 overflow-x-auto snap-x snap-mandatory) with standalone .wk-card slides (w-[92%] right-edge peek when multiple) — never grouped inside one container and never spawning separate receipt or undo banners',
      typography: 'Canvas header in wk-label + ordered counter (1 of N) in wk-caption tabular-nums, slide title in wk-h1, rationale in wk-body, change line in wk-caption with left border accent (border-l-2 pl-3)',
      colors: 'Copper intelligence accent (--color-coach-accent) while pending; transitions in-place to Positive Mint (--wk-accent / --color-status-positive-soft) on Accept before auto-dismissing; Accept uses primary CTA (--color-action-primary-bg); Dismiss uses quiet secondary CTA (.wk-btn-secondary)',
      states: {
        pending: 'Priority-ordered standalone suggestion slide with left-accented change line and Accept / Dismiss buttons',
        accepted: 'Executes ProgramExerciseOverride rules immediately, signals Positive Mint "Applied to your program" confirmation in-place inside the card (~900ms), then smoothly fades and auto-dismisses with zero extra components or taps',
        dismissed: 'Persists DismissedCoachIntervention on UserProfile and fades the card out quietly (~180ms) with zero confirmation banner or undo toast',
      },
      touchTarget: '>= 44px Accept/Dismiss CTAs and pagination pill tabs',
    },
    logic: {
      rules: [
        'Each suggested adaptation renders as an independent card slide in priority order rather than grouping multiple suggestions inside one container.',
        'Accepting executes applyCoachInterventionToState immediately, signals success inside the card itself in Positive Mint, and auto-dismisses — never creating a separate receipt, undo, or dismiss component.',
        'Dismissing persists dismissedInterventions on UserProfile across Program, Workout drill-in, Progress BalanceCard, and AI Coach and fades out cleanly in one tap.',
        'Already-accepted overrides live in a compact hairline-divided Program adaptations list only when activeOverrides.length > 0, with Reset adaptations in the header.',
      ],
      variants: {
        multiSlide: 'Horizontal snap track with 92% slide width right-edge peek, 1 of N counter, keyboard arrows, and pill dots',
        singleSlide: 'Full-width standalone suggestion card with clean header and Accept / Dismiss footer',
      },
      accessibility: 'aria-roledescription="carousel" with role="group" aria-roledescription="slide", role="tablist" dots, keyboard ArrowLeft/ArrowRight navigation, and in-card aria-live="polite" success confirmation',
    },
    tailwindTokens: 'wk-card wk-pill wk-btn-secondary snap-x snap-mandatory snap-start border-l-2 --color-coach-accent --wk-accent --color-action-primary-bg',
    rationale: 'Signaling success directly inside the accepted card and auto-dismissing removes extra receipt/undo components and follow-up taps, keeping the Point A to Point B transition effortless.',
  },
  {
    id: 'ds-environment-overlay-sheet',
    name: 'Environment Overlay Sheet & Continuity Disclosure',
    category: 'modal',
    anatomy: {
      container: 'Bottom sheet (.wk-card rounded-t-3xl) triggered from CurrentSessionCard location button, paired with Tier-1/Tier-2 ExerciseCard rationale, silent RestTimerModal recalibration toast, Post-Session Continuity Card, and stacked Dual-Layer Progress View',
      typography: 'Sheet title wk-title, preset labels wk-subhead, privacy notice & scope chips wk-caption, Tier-1 rationale wk-body, Tier-2 collapsible science bullets wk-caption',
      colors: 'Selected environment uses --color-state-selected (white); Positive Mint (--color-status-positive) only for win-lever badges and done states; Travel Bridge chart bands are neutral; Primary CTA uses --color-action-primary-bg; zero raw hex or --color-status-info',
      states: {
        homeGym: 'Master program active with zero overlay; restores anchor lifts cleanly on expiry',
        temporaryOverlay: 'Hotel Dumbbells (with optional max DB cap), Bodyweight Only, Short on time, At Home, or local on-device free-text constraint with TODAY_ONLY / WEEK_OVERRIDE / CUSTOM_UNTIL_DATE auto-expiry',
        recalibrated: 'Set-1 logging updates Sets 2..N in place with fatigue-accurate REPS_FIRST decay and calm rest-bar toast (or 1-tap bodyweight leverage upgrade chip above 18 reps)',
      },
      touchTarget: '>= 44px preset radios, dumbbell cap buttons, scope toggles, primary CTA, Why this works disclosure toggle, and leverage upgrade chip',
    },
    logic: {
      rules: [
        'Slot-first UI with strictly exercise-isolated e1RM math — never merge dumbbell or bodyweight sets into a barbell anchor progression curve.',
        'All environment switches are temporary overlays by default and auto-expire past expiresAtEpochMs without confirmation modals or mutating master templates.',
        'Natural-language constraint descriptions parse strictly locally on-device (Private · stays on this phone) and never compute loads or e1RMs.',
        'ExerciseCard keeps strictly 1 sequence .wk-pill badge; live weekly muscle volume lives in ExerciseDetailModal, Program WeeklyVolumeCard, MuscleProgressCard, and WorkoutFinishScreen.',
      ],
      variants: {
        swappedCard: 'Invariant SET/PREV/WEIGHT/REPS/RIR/DONE headers; swap rationale, calibration, and leverage setup live cleanly inside the 2-line exercise summary + ~ estimated load prefix',
        bodyweightCard: 'Invariant WEIGHT header with clean BW input, leverage setup explained in the 2-line exercise summary, tightened 0–1 RIR for light loads, and >18-rep leverage step-up chip in RestTimerModal',
        reentryCard: 'Invariant PREV header referencing last gym working sets, gym re-entry context in the 2-line exercise summary, and Travel Bridge bands on Progress strength charts',
      },
      accessibility: 'role="dialog" aria-modal="true", role="radiogroup"/role="radio" presets, native details/summary Tier-2 science drawer, aria-live="polite" rest-bar recalibration toast',
    },
    tailwindTokens: 'wk-card wk-raised wk-textarea wk-btn-secondary --wk-accent --color-status-positive-soft --color-action-primary-bg',
    rationale: 'Decoupling temporary travel and equipment constraints from the master program preserves unbroken weekly muscle volume while keeping individual exercise progression math honest and cold-start friction at zero.',
  },
];

/**
 * Searches and queries the Knowledge Graph's Design System components.
 */
export function queryDesignSystemComponents(query?: string): DesignSystemComponent[] {
  if (!query || !query.trim()) return TREISE_DESIGN_SYSTEM;
  const q = query.toLowerCase().trim();
  const stopWords = new Set(['what', 'is', 'the', 'a', 'an', 'and', 'in', 'on', 'of', 'for', 'to', 'how', 'does', 'do', 'are', 'treise', 'headstrong', 'app']);
  const tokens = q
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1 && !stopWords.has(t));

  const scored = TREISE_DESIGN_SYSTEM.map((c) => {
    const textBlob = `${c.id} ${c.name} ${c.category} ${c.rationale} ${c.logic.rules.join(' ')} ${c.tailwindTokens}`.toLowerCase();
    let score = 0;
    if (textBlob.includes(q)) score += 50;
    if (c.id.toLowerCase().includes(q)) score += 30;
    if (c.name.toLowerCase().includes(q)) score += 20;
    for (const tok of tokens) {
      if (c.id.toLowerCase().includes(tok)) score += 10;
      if (c.name.toLowerCase().includes(tok)) score += 8;
      if (c.category.toLowerCase() === tok) score += 6;
      if (textBlob.includes(tok)) score += 3;
    }
    return { component: c, score };
  })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((item) => item.component);

  return scored;
}

export function getDesignSystemComponentById(id: string): DesignSystemComponent | undefined {
  return TREISE_DESIGN_SYSTEM.find((c) => c.id === id);
}

/**
 * Searches and queries the Knowledge Graph's authoritative Exercise Science knowledge base.
 */
function normalizeSearchText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[?!.,'":;()[\]/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function matchesKeyword(cleanQuery: string, normalizedQuery: string, kw: string): boolean {
  const cleanKw = kw.toLowerCase().trim();
  if (!cleanKw) return false;
  // Multi-word phrases and symbol tokens match cleanly as phrase substrings; short words require word boundaries so
  // "mv" never falsely matches "movement", "ema" never matches "systematic", and "cut" never matches "execute".
  if (!cleanKw.includes(' ') && cleanKw.length <= 4 && /^[a-z0-9-]+$/.test(cleanKw)) {
    const escaped = cleanKw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?:^|\\b)${escaped}(?:\\b|$)`).test(normalizedQuery);
  }
  return cleanQuery.includes(cleanKw) || normalizedQuery.includes(normalizeSearchText(cleanKw));
}

const QUERY_STOPWORDS = new Set([
  'about', 'all', 'also', 'and', 'any', 'are', 'because', 'been', 'before', 'behind', 'being', 'between',
  'both', 'but', 'can', 'could', 'did', 'does', 'doing', 'done', 'during', 'each', 'for', 'from', 'get',
  'getting', 'give', 'goes', 'good', 'got', 'had', 'has', 'have', 'help', 'here', 'his', 'her', 'how',
  'into', 'its', 'just', 'keep', 'know', 'like', 'make', 'many', 'may', 'might', 'more', 'most', 'much',
  'must', 'need', 'not', 'now', 'only', 'other', 'our', 'out', 'over', 'said', 'same', 'say', 'see',
  'she', 'should', 'some', 'such', 'take', 'tell', 'than', 'that', 'the', 'their', 'them', 'then', 'there',
  'these', 'they', 'this', 'those', 'through', 'tip', 'tips', 'too', 'try', 'use', 'used', 'using', 'very',
  'want', 'was', 'way', 'ways', 'well', 'were', 'what', 'whats', 'when', 'where', 'which', 'while', 'who',
  'why', 'will', 'with', 'work', 'worked', 'would', 'you', 'your', 'yours',
]);

/** Internal product/design governance specs kept in EXERCISE_SCIENCE_KNOWLEDGE_BASE for audits, never shown to athletes in chat. */
const INTERNAL_GOVERNANCE_PRINCIPLE_IDS = new Set([
  'sp-ai-coach-single-entry-invariant',
  'sp-design-system-4-tier-typography',
  'sp-design-system-semantic-colors',
  'sp-design-system-touch-targets',
]);

/**
 * Searches and queries the Knowledge Graph's authoritative Exercise Science knowledge base.
 */
export function queryExerciseScienceKnowledgeBase(query: string): ScientificPrinciple | null {
  const cleanQuery = query.toLowerCase().trim();
  const normalizedQuery = normalizeSearchText(cleanQuery);
  if (!cleanQuery) return null;

  const athletePrinciples = EXERCISE_SCIENCE_KNOWLEDGE_BASE.filter(
    (p) => !INTERNAL_GOVERNANCE_PRINCIPLE_IDS.has(p.id)
  );
  let bestMatch: ScientificPrinciple | null = null;
  let maxScore = 0;

  for (const principle of athletePrinciples) {
    let score = 0;

    // 1. Title match (highest weight)
    if (cleanQuery.includes(principle.title.toLowerCase()) || normalizedQuery.includes(normalizeSearchText(principle.title))) {
      score += 100;
    }

    // 2. Keyword match (prefer longer/multi-word exact matches; guard short terms with word boundaries)
    for (const kw of principle.keywords) {
      if (matchesKeyword(cleanQuery, normalizedQuery, kw)) {
        score += kw.includes(' ') ? kw.length * 5 : kw.length * 2.5;
      }
    }

    // Titles and topics are everyday words for display, so only the keywords (which keep each
    // entry's technical name) and an exact title match pick an entry.
    if (score > maxScore && score >= 4) {
      maxScore = score;
      bestMatch = principle;
    }
  }

  if (bestMatch) {
    return bestMatch;
  }

  // Fallback: whole-word token overlap across keywords and academic citations (require 2+ domain hits)
  const tokens = normalizedQuery
    .split(/\s+/)
    .filter((t) => t.length >= 4 && !QUERY_STOPWORDS.has(t));
  if (tokens.length === 0) return null;
  for (const principle of athletePrinciples) {
    let score = 0;
    const citationWords = new Set(normalizeSearchText(principle.academicCitation || '').split(/\s+/));
    for (const tok of tokens) {
      if (principle.keywords.some((k) => {
        const nk = normalizeSearchText(k);
        return nk === tok || nk.split(/\s+/).includes(tok);
      })) {
        score += 4;
      }
      if (citationWords.has(tok)) {
        score += 4;
      }
    }
    if (score > maxScore && score >= 8) {
      maxScore = score;
      bestMatch = principle;
    }
  }

  return bestMatch;
}

/**
 * Multi-result fuzzy search across scientific principles (including formulas and academic citations)
 */
export function searchExerciseScienceKnowledgeBase(query: string, maxResults: number = 6): ScientificPrinciple[] {
  const cleanQuery = query.toLowerCase().trim();
  const normalizedQuery = normalizeSearchText(cleanQuery);
  const athletePrinciples = EXERCISE_SCIENCE_KNOWLEDGE_BASE.filter(
    (p) => !INTERNAL_GOVERNANCE_PRINCIPLE_IDS.has(p.id)
  );
  if (!cleanQuery) return athletePrinciples.slice(0, maxResults);

  const tokens = normalizedQuery.split(/\s+/).filter((t) => t.length > 2 && !QUERY_STOPWORDS.has(t));
  const scored = athletePrinciples.map((p) => {
    let score = 0;
    if (p.title.toLowerCase().includes(cleanQuery)) score += 10;
    if (p.topic.toLowerCase().includes(cleanQuery)) score += 8;
    if (p.formula?.toLowerCase().includes(cleanQuery)) score += 6;
    if (p.academicCitation?.toLowerCase().includes(cleanQuery)) score += 6;
    for (const kw of p.keywords) {
      if (matchesKeyword(cleanQuery, normalizedQuery, kw) || kw.toLowerCase().includes(normalizedQuery)) {
        score += kw.includes(' ') ? 8 : 6;
      }
    }
    for (const tok of tokens) {
      if (p.keywords.some((k) => normalizeSearchText(k).split(/\s+/).includes(tok) || normalizeSearchText(k).includes(tok))) score += 3;
      if (p.title.toLowerCase().includes(tok)) score += 3;
      if (p.formula?.toLowerCase().includes(tok)) score += 2;
      if (p.academicCitation?.toLowerCase().includes(tok)) score += 2;
      if (p.scientificRationale.toLowerCase().includes(tok)) score += 1;
      if (p.practicalApplication.toLowerCase().includes(tok)) score += 1;
    }
    return { principle: p, score };
  })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((item) => item.principle);

  return scored.slice(0, maxResults);
}

/**
 * Default biomechanical metadata enrichment for any exercise ID
 */
export function getExerciseBiomechanicalMeta(ex: ExerciseDefinition): {
  isIsolation: boolean;
  resistanceProfile: ResistanceProfile;
  /** Alias for resistanceProfile grounded in stretch-mediated hypertrophy literature (Maeo et al., 2021, 2023). */
  stretchBias: ResistanceProfile;
  /** External mechanical stability: machines/supported ('high'), bilateral free weights ('moderate'), unilateral/balance ('low'). */
  stability: 'high' | 'moderate' | 'low';
  /** Structured Pelland et al. (2026) fractional attribution: 1.0 primary, 0.5 synergist. */
  fractionalMuscleWeights: Array<{ muscle: string; weight: 1 | 0.5 }>;
  sfrScore: number;
  axialLoadIndex: number;
  primaryJoints: JointType[];
} {
  const id = ex.id.toLowerCase();
  const name = ex.name.toLowerCase();

  const deriveStability = (): 'high' | 'moderate' | 'low' => {
    if (ex.stability) return ex.stability;
    if (
      id.includes('split-squat') ||
      id.includes('bulgarian') ||
      id.includes('lunge') ||
      id.includes('pistol') ||
      id.includes('single-leg') ||
      id.includes('cossack') ||
      id.includes('sissy') ||
      id.includes('step-down') ||
      id.includes('trx') ||
      id.includes('ring') ||
      id.includes('gymball') ||
      id.includes('stability-ball') ||
      id.includes('handstand') ||
      id.includes('bottoms-up') ||
      id.includes('turkish') ||
      id.includes('waiter') ||
      id.includes('windmill')
    ) {
      return 'low';
    }
    if (
      ex.equipment === 'machine' ||
      ex.equipment === 'cable' ||
      id.includes('leg-press') ||
      id.includes('hack') ||
      id.includes('pendulum') ||
      id.includes('belt-squat') ||
      id.includes('smith') ||
      id.includes('chest-supported') ||
      id.includes('seal-row') ||
      id.includes('helms-row') ||
      id.includes('preacher') ||
      id.includes('spider-curl') ||
      id.includes('seated-calf') ||
      (id.includes('leg-curl') && !id.includes('db-leg-curl') && !id.includes('sliding')) ||
      id.includes('leg-extension') ||
      id.includes('pulldown') ||
      id.includes('pec-deck')
    ) {
      return 'high';
    }
    return 'moderate';
  };

  const fractionalMuscleWeights: Array<{ muscle: string; weight: 1 | 0.5 }> = [
    { muscle: ex.primaryMuscle, weight: 1 },
    ...(ex.secondaryMuscles ?? [])
      .filter((m) => m !== ex.primaryMuscle)
      .map((m) => ({ muscle: m, weight: 0.5 as const })),
  ];

  const stability = deriveStability();

  if (
    ex.isIsolation !== undefined &&
    ex.resistanceProfile &&
    ex.sfrScore !== undefined &&
    ex.axialLoadIndex !== undefined &&
    ex.primaryJoints
  ) {
    return {
      isIsolation: ex.isIsolation,
      resistanceProfile: ex.resistanceProfile,
      stretchBias: ex.resistanceProfile,
      stability,
      fractionalMuscleWeights,
      sfrScore: ex.sfrScore,
      axialLoadIndex: ex.axialLoadIndex,
      primaryJoints: ex.primaryJoints,
    };
  }

  const isCarryOrPower =
    ex.movementFamily === 'vector-carry-conditioning' ||
    ex.movementFamily === 'vector-power-olympic';

  // Calves, Lateral Raises, Face Pulls, Curls, Pushdowns, Leg Curls, Leg Extensions, Flyes, Pullovers, Core = Isolation
  const isIsolation =
    ex.isIsolation ??
    (!isCarryOrPower &&
      (id.includes('lateral') ||
        id.includes('calf') ||
        id.includes('tibialis') ||
        id.includes('curl') ||
        id.includes('leg-extension') ||
        id.includes('pushdown') ||
        id.includes('skullcrusher') ||
        id.includes('kickback') ||
        id.includes('pullover') ||
        id.includes('straight-arm') ||
        id.includes('lat-prayer') ||
        id.includes('face-pull') ||
        id.includes('pull-apart') ||
        id.includes('pec-deck') ||
        id.includes('abduction') ||
        id.includes('adduction') ||
        id.includes('shrug') ||
        id.includes('external-rotation') ||
        id.includes('crunch') ||
        id.includes('plank') ||
        id.includes('pallof') ||
        id.includes('woodchop') ||
        id.includes('fly') ||
        id.includes('reverse-nordic') ||
        ex.primaryMuscle === 'Side Delts' ||
        ex.primaryMuscle === 'Rear Delts' ||
        ex.primaryMuscle === 'Calves' ||
        ex.primaryMuscle === 'Biceps' ||
        ex.primaryMuscle === 'Triceps' ||
        ex.primaryMuscle === 'Core'));

  // Biarticular muscle-length & external torque profile classification
  // (Maeo et al., 2021, 2022, 2023; Pedrosa et al., 2022, 2023; Kassiano et al., 2023; Kinoshita et al., 2023)
  let resistanceProfile: ResistanceProfile = ex.resistanceProfile || 'mid';
  if (!ex.resistanceProfile) {
    if (
      id.includes('seated-calf') ||
      id.includes('lying-leg-curl') ||
      id.includes('prone-leg-curl') ||
      id.includes('db-leg-curl') ||
      id.includes('sliding-leg-curl') ||
      id.includes('stability-ball-leg-curl') ||
      id.includes('jm-press') ||
      id.includes('tate-press')
    ) {
      // Bent-knee calf raises slacken biarticular gastrocnemius (Kinoshita et al., 2023);
      // prone/lying leg curls extend the hip, slackening proximal hamstrings (Maeo et al., 2021).
      resistanceProfile = 'mid';
    } else if (
      id.includes('rdl') ||
      id.includes('good-morning') ||
      id.includes('45-back-extension') ||
      id.includes('incline') ||
      id.includes('bayesian') ||
      id.includes('preacher') ||
      id.includes('spider-curl') ||
      id.includes('cable-lateral') ||
      id.includes('behind-back-lateral') ||
      id.includes('side-lying-lateral') ||
      id.includes('lu-raise') ||
      id.includes('y-raise') ||
      id.includes('standing-calf') ||
      id.includes('leg-press-calf') ||
      id.includes('donkey-calf') ||
      id.includes('single-leg-calf') ||
      id.includes('db-calf') ||
      id.includes('slow-calf') ||
      id.includes('leg-curl') ||
      id.includes('nordic') ||
      id.includes('sissy-squat') ||
      id.includes('leg-press') ||
      id.includes('leg-extension') ||
      id.includes('pullup') ||
      id.includes('pullover') ||
      id.includes('lat-prayer') ||
      id.includes('straight-arm') ||
      id.includes('squat') ||
      id.includes('lunge') ||
      id.includes('step-up') ||
      id.includes('step-down') ||
      id.includes('overhead-tricep') ||
      id.includes('overhead-db-extension') ||
      id.includes('overhead-cable-tricep') ||
      id.includes('skullcrusher') ||
      id.includes('pec-deck') ||
      id.includes('deficit-pushup') ||
      id.includes('fly')
    ) {
      resistanceProfile = 'lengthened';
    } else if (
      id.includes('pushdown') ||
      id.includes('kickback') ||
      id.includes('concentration-curl') ||
      id.includes('high-cable-curl') ||
      id.includes('face-pull') ||
      id.includes('pull-apart') ||
      id.includes('hip-thrust') ||
      id.includes('glute-bridge') ||
      id.includes('frog-pump') ||
      id.includes('glute-kickback') ||
      id.includes('reverse-hyper') ||
      id.includes('db-lateral') ||
      id.includes('seated-lateral') ||
      id.includes('machine-lateral') ||
      id.includes('cable-row') ||
      id.includes('seal-row') ||
      id.includes('chest-supported')
    ) {
      resistanceProfile = 'shortened';
    }
  }

  // Axial / Spinal CNS load per set (0.0 to 1.0)
  let axialLoadIndex = ex.axialLoadIndex ?? 0.2;
  if (ex.axialLoadIndex === undefined) {
    if (ex.equipment === 'bodyweight' && !ex.isWeightedCalisthenic) {
      axialLoadIndex = isIsolation ? 0.04 : 0.10;
    } else if (id.includes('trap-bar-deadlift') || id.includes('hex-bar-deadlift')) {
      axialLoadIndex = 0.80;
    } else if (id.includes('deadlift') && !id.includes('rdl')) {
      axialLoadIndex = 0.95;
    } else if (id.includes('power-clean') || id.includes('snatch') || id.includes('clean-and-jerk') || id.includes('squat-clean') || id.includes('high-pull')) {
      axialLoadIndex = 0.82;
    } else if (id.includes('belt-squat')) {
      axialLoadIndex = 0.15;
    } else if (id.includes('hack-squat') || id.includes('pendulum-squat') || id.includes('smith-squat')) {
      axialLoadIndex = 0.35;
    } else if (id.includes('ssb-squat') || id.includes('safety-squat')) {
      axialLoadIndex = 0.72;
    } else if (id.includes('squat')) {
      axialLoadIndex = 0.85;
    } else if (id.includes('rdl') || id.includes('good-morning')) {
      axialLoadIndex = 0.75;
    } else if (id.includes('chest-supported') || id.includes('seal-row') || id.includes('helms-row')) {
      axialLoadIndex = 0.12;
    } else if (id.includes('barbell-row') || id.includes('pendlay-row') || id.includes('t-bar-row')) {
      axialLoadIndex = 0.65;
    } else if (id.includes('ohp') || id.includes('push-press') || id.includes('carry') || id.includes('farmers-walk')) {
      axialLoadIndex = 0.50;
    } else if (id.includes('sled') || id.includes('erg') || id.includes('airbike')) {
      axialLoadIndex = 0.20;
    } else if (id.includes('hip-thrust')) {
      axialLoadIndex = 0.30;
    } else if (id.includes('bench') || id.includes('pullup') || id.includes('dip') || id.includes('leg-press')) {
      axialLoadIndex = 0.35;
    } else if (isIsolation) {
      axialLoadIndex = 0.08;
    }
  }

  // Stimulus-to-Fatigue Ratio (1.0 - 10.0)
  let sfrScore = ex.sfrScore ?? 8.0;
  if (ex.sfrScore === undefined) {
    if (ex.equipment === 'bodyweight' && !ex.isWeightedCalisthenic) {
      sfrScore = 9.0;
    } else if (
      id.includes('cable') ||
      id.includes('pendulum') ||
      id.includes('hack-squat') ||
      id.includes('belt-squat') ||
      id.includes('chest-supported') ||
      id.includes('seal-row') ||
      id.includes('helms-row') ||
      id.includes('bayesian') ||
      id.includes('preacher') ||
      id.includes('incline') ||
      id.includes('calf') ||
      id.includes('leg-curl') ||
      id.includes('leg-extension') ||
      id.includes('hip-thrust')
    ) {
      sfrScore = 9.2;
    } else if (id.includes('deadlift') && !id.includes('rdl') && !id.includes('trap-bar')) {
      sfrScore = 6.2;
    } else if (id.includes('trap-bar-deadlift')) {
      sfrScore = 7.4;
    } else if (id.includes('squat') || id.includes('bench')) {
      sfrScore = 7.8;
    }
  }

  // Articular Joint mapping
  // Inferred, not reviewed (OBJECT_MODEL Exercise.joints): declare primaryJoints on an exercise to override.
  let primaryJoints: JointType[] = ex.primaryJoints || [];
  const isArmIsolation =
    isIsolation &&
    (ex.primaryMuscle === 'Biceps' ||
      ex.primaryMuscle === 'Triceps' ||
      /curl(?!.*leg)|wrist|forearm|kickback|tricep.*extension|overhead.*extension/.test(name));
  if (primaryJoints.length === 0 && isArmIsolation && !/leg[\s-]?curl|nordic/.test(id + ' ' + name)) {
    // Curls and triceps isolation load the elbow, not the shoulder capsule.
    primaryJoints = ['Elbow Tendons'];
  }
  if (primaryJoints.length === 0) {
    if (ex.pillar === 'Horizontal Push' || ex.pillar === 'Vertical Push') {
      primaryJoints = id.includes('lateral') || id.includes('fly')
        ? ['Shoulder Capsule']
        : id.includes('pushdown') || id.includes('skullcrusher')
        ? ['Elbow Tendons']
        : ['Shoulder Capsule', 'Elbow Tendons'];
    } else if (ex.pillar === 'Horizontal Pull' || ex.pillar === 'Vertical Pull') {
      primaryJoints = id.includes('barbell-row')
        ? ['Lumbar Spine', 'Elbow Tendons']
        : id.includes('face-pull') || id.includes('pull-apart')
        ? ['Shoulder Capsule']
        : ['Elbow Tendons', 'Shoulder Capsule'];
    } else if (ex.pillar === 'Squat') {
      primaryJoints = id.includes('calf')
        ? ['Ankle / Achilles']
        : id.includes('plank')
        ? ['Shoulder Capsule', 'Lumbar Spine']
        : id.includes('squat')
        ? ['Knee / Patellar', 'Lumbar Spine']
        : ['Knee / Patellar'];
    } else if (ex.pillar === 'Hinge') {
      primaryJoints =
        id.includes('leg-curl') || id.includes('nordic')
          ? ['Knee / Patellar']
          : id.includes('hip-thrust') || id.includes('glute-bridge') || id.includes('farmers-walk') || id.includes('suitcase-carry')
          ? ['Lumbar Spine']
          : ['Lumbar Spine', 'Knee / Patellar'];
    }
  }

  return {
    isIsolation,
    resistanceProfile,
    stretchBias: resistanceProfile,
    stability,
    fractionalMuscleWeights,
    sfrScore,
    axialLoadIndex,
    primaryJoints,
  };
}

// ============================================================================
// BOUNDED STRUCTURAL MEMOIZATION (prevents redundant graph rebuilds across tabs)
// ============================================================================

const KG_CACHE_MAX_ENTRIES = 8;
const bodyCompGraphCache = new Map<string, BodyCompositionKnowledgeProfile>();
const athleteKgCache = new Map<string, AthleteKnowledgeGraph>();
let kgCacheStats = {
  athleteHits: 0,
  athleteMisses: 0,
  bodyCompHits: 0,
  bodyCompMisses: 0,
};

function hashKeyStr(raw: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(36)}-${(h1 >>> 0).toString(36)}`;
}

function lruGet<V>(cache: Map<string, V>, key: string): V | undefined {
  const val = cache.get(key);
  if (val !== undefined) {
    cache.delete(key);
    cache.set(key, val);
  }
  return val;
}

function lruSet<V>(cache: Map<string, V>, key: string, value: V): void {
  if (cache.has(key)) cache.delete(key);
  cache.set(key, value);
  while (cache.size > KG_CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
    else break;
  }
}

// Fingerprints hash every field, so any change to a reading, workout or setting rebuilds the graph
// (hand-picked field lists went stale whenever a new field was added).
function biometricsFingerprint(biometrics: BiometricLog[]): string {
  return hashKeyStr(JSON.stringify(biometrics));
}

function workoutsFingerprint(workouts: WorkoutSession[]): string {
  return hashKeyStr(JSON.stringify(workouts));
}

/** Profile fields that never affect the graph (display choices, sign-in tokens, sync timestamps). */
const PROFILE_FIELDS_NOT_IN_GRAPH = new Set<string>([
  'progressWidgets',
  'workoutDisplay',
  'telemetryOptOut',
  'fitbitAccessToken',
  'fitbitRefreshToken',
  'fitbitTokenExpiresAt',
  'whoopAccessToken',
  'whoopRefreshToken',
  'whoopTokenExpiresAt',
  'stravaAccessToken',
  'stravaRefreshToken',
  'stravaTokenExpiresAt',
  'healthConnectLastSync',
  'lastLoginAt',
  'avatarUrl',
  'cloudBackup',
]);

function profileDomainFingerprint(profile: UserProfile): string {
  // Every other field counts, so a new profile field can never leave the graph stale.
  return hashKeyStr(JSON.stringify(profile, (key, value) => (PROFILE_FIELDS_NOT_IN_GRAPH.has(key) ? undefined : value)));
}

const catalogHashes = new WeakMap<ExerciseDefinition[], string>();
function catalogFingerprint(catalog: ExerciseDefinition[]): string {
  let h = catalogHashes.get(catalog);
  if (!h) {
    h = hashKeyStr(JSON.stringify(catalog));
    catalogHashes.set(catalog, h);
  }
  return h;
}

export function getKnowledgeGraphCacheStats() {
  return { ...kgCacheStats };
}

export function clearKnowledgeGraphCache(): void {
  bodyCompGraphCache.clear();
  athleteKgCache.clear();
  kgCacheStats = { athleteHits: 0, athleteMisses: 0, bodyCompHits: 0, bodyCompMisses: 0 };
}

/**
 * Builds the longitudinal Body Composition & Anthropometry Knowledge Profile across all
 * 13 RENPHO Health Scale metrics and 11 tape measure sites, including
 * bilateral left/right symmetry analysis for Biceps, Thighs, and Calves.
 */
export function buildBodyCompositionKnowledgeGraph(
  biometrics: BiometricLog[],
  profile: UserProfile,
  /** Formats kilograms and centimetres in the athlete's units for the summary. */
  fmt: { weight: (kg: number) => string; length: (cm: number) => string } = bodyFormatters(profile.weightUnit || 'kg')
): BodyCompositionKnowledgeProfile {
  const fmtSig = `${fmt.weight(10)}|${fmt.length(10)}`;
  const cacheKey = `${localDateString()}|${biometricsFingerprint(biometrics)}|${profile.goalPhase}|${profile.measuredHeightCm ?? ''}|${profile.heightCm ?? ''}|${fmtSig}`;
  const cached = lruGet(bodyCompGraphCache, cacheKey);
  if (cached) {
    kgCacheStats.bodyCompHits += 1;
    return cached;
  }
  kgCacheStats.bodyCompMisses += 1;

  const sorted = [...biometrics].sort((a, b) => a.date.localeCompare(b.date));
  const athleteHeightCm = profile.measuredHeightCm || profile.heightCm;
  const heightM =
    typeof athleteHeightCm === 'number' && athleteHeightCm >= 100 && athleteHeightCm <= 250
      ? athleteHeightCm / 100
      : undefined;

  const scaleTrends: KgMetricTrend[] = RENPHO_SCALE_METRICS.map((meta) => {
    const points: Array<{ date: string; value: number }> = [];
    for (const b of sorted) {
      let val = b[meta.field] as number | undefined;
      if (meta.id === 'bmi' && !(val && val > 0)) {
        const entryHeightM =
          b.heightCm && b.heightCm >= 100 && b.heightCm <= 250 ? b.heightCm / 100 : heightM;
        if (entryHeightM && b.bodyweightKg > 0) {
          val = Math.round((b.bodyweightKg / (entryHeightM * entryHeightM)) * 10) / 10;
        }
      } else if (meta.id === 'fat_free_mass' && !(val && val > 0)) {
        if (b.bodyweightKg > 0 && b.bodyFatPct && b.bodyFatPct > 0 && b.bodyFatPct < 70) {
          val = Math.round(b.bodyweightKg * (1 - b.bodyFatPct / 100) * 10) / 10;
        }
      } else if (meta.id === 'bmr' && !(val && val > 0)) {
        const ffm =
          b.fatFreeMassKg && b.fatFreeMassKg > 0
            ? b.fatFreeMassKg
            : b.bodyweightKg > 0 && b.bodyFatPct && b.bodyFatPct > 0 && b.bodyFatPct < 70
            ? b.bodyweightKg * (1 - b.bodyFatPct / 100)
            : undefined;
        if (ffm && ffm > 15) {
          val = Math.round(370 + 21.6 * ffm);
        }
      }
      if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
        points.push({ date: b.date, value: val });
      }
    }

    const first = points[0];
    const last = points[points.length - 1];
    const delta =
      first && last && points.length >= 2
        ? Math.round((last.value - first.value) * 100) / 100
        : undefined;
    const deltaPct =
      first && last && points.length >= 2 && first.value !== 0
        ? Math.round(((last.value - first.value) / first.value) * 1000) / 10
        : undefined;

    let ema7d: number | undefined;
    if (meta.id === 'weight' && points.length > 0) {
      // The same average as the Weight chart: one source per number.
      const series = calculateEmaSeries(points.map((p) => ({ date: p.date, bodyweightKg: p.value })));
      ema7d = series[series.length - 1].ema;
    }

    const direction: KgMetricTrend['direction'] =
      points.length === 0
        ? 'empty'
        : delta === undefined || Math.abs(delta) < 0.05
        ? 'flat'
        : delta > 0
        ? 'up'
        : 'down';

    return {
      id: meta.id,
      field: meta.field,
      label: meta.label,
      shortLabel: meta.shortLabel,
      category: 'scale',
      unitKind: meta.unitKind,
      latest: last?.value,
      latestDate: last?.date,
      baseline: first?.value,
      baselineDate: first?.date,
      delta,
      deltaPct,
      ema7d,
      sampleCount: points.length,
      direction,
      points,
    };
  });

  const tapeTrends: KgMetricTrend[] = BODY_MEASUREMENT_SITES.map((meta) => {
    const points: Array<{ date: string; value: number }> = [];
    for (const b of sorted) {
      let val = b[meta.field] as number | undefined;
      if (!(val && val > 0)) {
        if (meta.id === 'bicep_right' && b.armCm && b.armCm > 0) val = b.armCm;
        else if (meta.id === 'thigh_right' && b.thighCm && b.thighCm > 0) val = b.thighCm;
        else if (meta.id === 'calf_right' && b.calfCm && b.calfCm > 0) val = b.calfCm;
      }
      if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
        points.push({ date: b.date, value: Math.round(val * 10) / 10 });
      }
    }

    const first = points[0];
    const last = points[points.length - 1];
    const delta =
      first && last && points.length >= 2
        ? Math.round((last.value - first.value) * 10) / 10
        : undefined;
    const deltaPct =
      first && last && points.length >= 2 && first.value !== 0
        ? Math.round(((last.value - first.value) / first.value) * 1000) / 10
        : undefined;

    const direction: KgMetricTrend['direction'] =
      points.length === 0
        ? 'empty'
        : delta === undefined || Math.abs(delta) < 0.05
        ? 'flat'
        : delta > 0
        ? 'up'
        : 'down';

    return {
      id: meta.id,
      field: meta.field,
      label: meta.label,
      shortLabel: meta.shortLabel,
      category: 'tape',
      unitKind: 'length',
      latest: last?.value,
      latestDate: last?.date,
      baseline: first?.value,
      baselineDate: first?.date,
      delta,
      deltaPct,
      sampleCount: points.length,
      direction,
      points,
    };
  });

  const trendBySite = new Map(tapeTrends.map((t) => [t.id, t]));
  const bilateralPairsConfig: Array<{
    id: 'bicep' | 'thigh' | 'calf';
    label: string;
    leftSite: BodyMeasurementSite;
    rightSite: BodyMeasurementSite;
  }> = [
    { id: 'bicep', label: 'Biceps (Left vs Right)', leftSite: 'bicep_left', rightSite: 'bicep_right' },
    { id: 'thigh', label: 'Thighs (Left vs Right)', leftSite: 'thigh_left', rightSite: 'thigh_right' },
    { id: 'calf', label: 'Calves (Left vs Right)', leftSite: 'calf_left', rightSite: 'calf_right' },
  ];

  const bilateralSymmetry: KgBilateralPair[] = bilateralPairsConfig.map((cfg) => {
    const leftCm = trendBySite.get(cfg.leftSite)?.latest;
    const rightCm = trendBySite.get(cfg.rightSite)?.latest;
    if (leftCm === undefined || rightCm === undefined) {
      return {
        ...cfg,
        leftCm,
        rightCm,
        status: 'insufficient_data',
        summary: `Log both left and right ${cfg.id} circumferences to evaluate bilateral muscular symmetry.`,
      };
    }
    const diffCm = Math.round((rightCm - leftCm) * 10) / 10;
    const absDiff = Math.abs(diffCm);
    const maxSide = Math.max(leftCm, rightCm);
    const asymmetryPct = maxSide > 0 ? Math.round((absDiff / maxSide) * 1000) / 10 : 0;
    const dominantSide: 'left' | 'right' | 'balanced' =
      absDiff <= 0.4 ? 'balanced' : diffCm > 0 ? 'right' : 'left';
    const status: KgBilateralPair['status'] =
      absDiff <= 0.5 || asymmetryPct <= 1.5
        ? 'balanced'
        : asymmetryPct <= 4.0
        ? 'mild_asymmetry'
        : 'notable_asymmetry';

    const summary =
      status === 'balanced'
        ? `Left (${fmt.length(leftCm)}) and Right (${fmt.length(rightCm)}) ${cfg.id}s are well balanced (Δ ${fmt.length(absDiff)}).`
        : `${dominantSide === 'right' ? 'Right' : 'Left'} ${cfg.id} is +${fmt.length(absDiff)} larger (${asymmetryPct}% difference). Start unilateral sets with your ${dominantSide === 'right' ? 'left' : 'right'} side and match reps.`;

    return {
      ...cfg,
      leftCm,
      rightCm,
      diffCm,
      asymmetryPct,
      dominantSide,
      status,
      summary,
    };
  });

  const weightTrend = scaleTrends.find((t) => t.id === 'weight');
  const bfTrend = scaleTrends.find((t) => t.id === 'body_fat');
  const ffmTrend = scaleTrends.find((t) => t.id === 'fat_free_mass');
  const waistTrend = tapeTrends.find((t) => t.id === 'waist');

  let recompositionStatus: BodyCompositionKnowledgeProfile['recompositionStatus'] = 'insufficient_data';
  let recompositionSummary =
    'No weigh-ins yet, so there is no body trend to set against your lifts.';

  const ffmDelta = ffmTrend?.delta;
  const bfDelta = bfTrend?.delta;
  const waistDelta = waistTrend?.delta;
  const weightDelta = weightTrend?.delta;

  // Consumer BIA spans at least 12 weeks (84 days) and exceeds ±2.0 kg / ±2.0% scale noise (Siedler et al., 2023).
  const biaSpanDays =
    ffmTrend?.baselineDate && ffmTrend?.latestDate
      ? Math.round(
          (parseLocalDate(ffmTrend.latestDate).getTime() - parseLocalDate(ffmTrend.baselineDate).getTime()) /
            DAY_MS
        )
      : 0;
  const biaDirectionalValid = biaSpanDays >= BIA_MIN_SPAN_DAYS;
  const strongBiaRecomp =
    biaDirectionalValid && ffmDelta !== undefined && ffmDelta >= BIA_MIN_CHANGE && bfDelta !== undefined && bfDelta <= -BIA_MIN_CHANGE;
  const strongBiaLeanGain = biaDirectionalValid && ffmDelta !== undefined && ffmDelta >= BIA_MIN_CHANGE;
  const strongBiaFatLoss = biaDirectionalValid && bfDelta !== undefined && bfDelta <= -BIA_MIN_CHANGE;

  if (
    (waistDelta !== undefined && waistDelta <= -0.5 && weightDelta !== undefined && weightDelta >= -0.5) ||
    strongBiaRecomp
  ) {
    recompositionStatus = 'recomp_positive';
    const parts: string[] = [];
    if (waistDelta !== undefined && waistDelta <= -0.5) parts.push(`waist down ${fmt.length(Math.abs(waistDelta))}`);
    if (strongBiaRecomp && ffmDelta !== undefined) parts.push(`smart-scale lean mass up ${fmt.weight(ffmDelta)} over 12+ weeks`);
    if (strongBiaRecomp && bfDelta !== undefined) parts.push(`body fat down ${Math.abs(bfDelta).toFixed(1)} points`);
    recompositionSummary = `Signs of losing fat while building muscle: ${parts.join(', ')}.`;
  } else if (strongBiaLeanGain && ffmDelta !== undefined) {
    recompositionStatus = 'lean_gain';
    recompositionSummary = `Smart-scale lean mass is up ${fmt.weight(ffmDelta)} over 12+ weeks; on its own a scale is a rough guide to muscle.`;
  } else if ((waistDelta !== undefined && waistDelta <= -0.5) || strongBiaFatLoss) {
    recompositionStatus = 'fat_loss';
    const lost: string[] = [];
    if (waistDelta !== undefined && waistDelta <= -0.5) lost.push(`waist down ${fmt.length(Math.abs(waistDelta))}`);
    if (strongBiaFatLoss && bfDelta !== undefined) lost.push(`smart-scale body fat down ${Math.abs(bfDelta).toFixed(1)} points over 12+ weeks`);
    recompositionSummary = `Signs of fat loss: ${lost.join(', ')}.`;
  } else if (weightTrend && weightTrend.sampleCount >= 1) {
    recompositionStatus = 'holding';
    recompositionSummary = `Latest weight ${fmt.weight(weightTrend.latest ?? 0)}${weightTrend.ema7d && Math.abs(weightTrend.ema7d - (weightTrend.latest ?? 0)) >= 0.05 ? ` (7-day average ${fmt.weight(weightTrend.ema7d)})` : ''}. Your 7-day average, main lifts and waist show the change; smart-scale readings need 12 weeks of morning weigh-ins to mean much.`;
  }

  const populatedScaleCount = scaleTrends.filter((t) => t.sampleCount > 0).length;
  const populatedTapeCount = tapeTrends.filter((t) => t.sampleCount > 0).length;

  let latestScaleDate: string | undefined;
  for (const t of scaleTrends) {
    if (t.latestDate && (!latestScaleDate || t.latestDate > latestScaleDate)) {
      latestScaleDate = t.latestDate;
    }
  }
  let latestTapeDate: string | undefined;
  for (const t of tapeTrends) {
    if (t.latestDate && (!latestTapeDate || t.latestDate > latestTapeDate)) {
      latestTapeDate = t.latestDate;
    }
  }

  const result: BodyCompositionKnowledgeProfile = {
    scaleTrends,
    tapeTrends,
    bilateralSymmetry,
    recompositionStatus,
    recompositionSummary,
    populatedScaleCount,
    populatedTapeCount,
    latestScaleDate,
    latestTapeDate,
  };
  lruSet(bodyCompGraphCache, cacheKey, result);
  return result;
}

/**
 * Linear per-set joint strain weighting across completed hard sets:
 * each normal hard set (1–3 RIR) contributes 1.0, while each 0-RIR failure set
 * contributes 1.25 (replacing the abrupt global 1.25x step function across all sets).
 */
export function calculateWeightedJointSets(
  sets: Array<{ completed?: boolean; setType?: string; isWarmup?: boolean; actualRir?: number; targetRir?: number }>
): number {
  let weighted = 0;
  for (const s of sets) {
    if (!isDoneWorkingSet(s)) continue;
    const rir = s.actualRir ?? s.targetRir ?? 2;
    if (rir > 3) continue;
    weighted += rir === 0 ? JOINT_LOAD_POINTS.failureSetWeight : 1.0;
  }
  return Math.round(weighted * 100) / 100;
}

/**
 * Builds the complete Athlete Personal Knowledge Graph from longitudinal history
 */
/**
 * The athlete's graph for code that was handed one, or the one fallback build for code that was not
 * (tests, the website embed, the design-system page). The app builds its graph once, in App.tsx, and
 * passes it down to every tab, the coach and its services, so screens and the coach read one set of
 * derived facts. `npm run audit:duplicates` allows buildAthleteKnowledgeGraph only in App.tsx and here.
 */
export function knowledgeGraphFor(
  given: AthleteKnowledgeGraph | undefined,
  workouts: WorkoutSession[],
  biometrics: BiometricLog[],
  exerciseCatalog: ExerciseDefinition[],
  profile: UserProfile,
  weeklyVolume: Record<string, number> = {},
  activities: ActivityLog[] = []
): AthleteKnowledgeGraph {
  return given ?? buildAthleteKnowledgeGraph(workouts, biometrics, exerciseCatalog, profile, weeklyVolume, activities);
}

export function buildAthleteKnowledgeGraph(
  workouts: WorkoutSession[],
  biometrics: BiometricLog[],
  exerciseCatalog: ExerciseDefinition[],
  profile: UserProfile,
  weeklyVolumeInput: Record<string, number> = {},
  /** Active days (rides, runs…), which count toward the weekly sessions goal. */
  activities: ActivityLog[] = []
): AthleteKnowledgeGraph {
  // Weekly sets always come from the one volume engine; callers that pass nothing get real numbers.
  const weeklyVolume =
    Object.keys(weeklyVolumeInput).length > 0 || workouts.length === 0
      ? weeklyVolumeInput
      : (calculateWeeklyMuscleVolume(workouts, exerciseCatalog) as unknown as Record<string, number>);
  const cacheDayKey = localDateString();
  const volSig = Object.keys(weeklyVolume)
    .sort()
    .map((k) => `${k}:${weeklyVolume[k]}`)
    .join(',');
  const actSig = activities.map((a) => `${a.id}:${a.date}:${a.minutes ?? 0}`).join(',');
  const catSig = catalogFingerprint(exerciseCatalog);
  const kgCacheKey = `${cacheDayKey}|${workoutsFingerprint(workouts)}|${biometricsFingerprint(biometrics)}|${catSig}|${profileDomainFingerprint(profile)}|${volSig}|${hashKeyStr(actSig)}`;
  const cachedKg = lruGet(athleteKgCache, kgCacheKey);
  if (cachedKg) {
    kgCacheStats.athleteHits += 1;
    return cachedKg;
  }
  kgCacheStats.athleteMisses += 1;

  const exMap = new Map<string, ExerciseDefinition>(
    exerciseCatalog.map((e) => [e.id, e])
  );

  // Filter last 7 days for acute load
  const now = new Date();
  const weekStartStr = localDateOffset(-7, now);

  const recentWorkouts = workouts.filter((w) => w.date >= weekStartStr);

  // 1. Compute Joint Strain & Systemic Axial Load
  const jointRawStrain: Record<JointType, { strain: number; contributors: Map<string, number> }> = {
    'Shoulder Capsule': { strain: 0, contributors: new Map() },
    'Elbow Tendons': { strain: 0, contributors: new Map() },
    'Lumbar Spine': { strain: 0, contributors: new Map() },
    'Knee / Patellar': { strain: 0, contributors: new Map() },
    'Ankle / Achilles': { strain: 0, contributors: new Map() },
  };
  const jointLinks: KgLink[] = [];
  const muscleLinks: KgLink[] = [];

  let totalWeeklyAxialUnits = 0;
  let totalHardSetsWeek = 0;
  let lengthenedSetsCount = 0;

  // Per-muscle lengthened vs shortened tracking
  const muscleLengthenedSets: Record<string, { lengthened: number; total: number; sfrSum: number }> = {};

  for (const w of recentWorkouts) {
    for (const ex of w.exercises) {
      const fallbackMuscle: ExerciseDefinition['primaryMuscle'] =
        ex.pillar === 'Squat'
          ? 'Quads'
          : ex.pillar === 'Hinge'
          ? 'Hamstrings'
          : ex.pillar === 'Vertical Pull' || ex.pillar === 'Horizontal Pull'
          ? 'Back'
          : ex.pillar === 'Vertical Push'
          ? 'Shoulders'
          : 'Chest';
      const def = exMap.get(ex.exerciseId) || {
        id: ex.exerciseId,
        name: ex.name,
        pillar: ex.pillar,
        primaryMuscle: fallbackMuscle,
        equipment: ex.equipment,
        isRdl: ex.isRdl,
        isWeightedCalisthenic: ex.isWeightedCalisthenic,
        defaultRepRange: [ex.minReps, ex.maxReps],
      };

      const meta = getExerciseBiomechanicalMeta(def);
      const hardSets = ex.sets.filter(
        (s) => isDoneWorkingSet(s) && (s.actualRir ?? 2) <= 3
      ).length;

      if (hardSets === 0) continue;

      totalHardSetsWeek += hardSets;
      totalWeeklyAxialUnits += hardSets * meta.axialLoadIndex;
      if (meta.resistanceProfile === 'lengthened') {
        lengthenedSetsCount += hardSets;
      }

      // Attribute to joints using linear per-set weighting (1.0 per 1–3 RIR set, 1.25 per 0-RIR set)
      const weightedJointSets = calculateWeightedJointSets(ex.sets);
      for (const j of meta.primaryJoints) {
        const jointIncrement = weightedJointSets * (meta.isIsolation ? JOINT_LOAD_POINTS.isolationSet : JOINT_LOAD_POINTS.compoundSet);
        jointRawStrain[j].strain += jointIncrement;
        jointRawStrain[j].contributors.set(ex.name, (jointRawStrain[j].contributors.get(ex.name) ?? 0) + jointIncrement);
        jointLinks.push({ from: ex.exerciseId, fromLabel: ex.name, relation: 'INVOLVES', to: j, toLabel: j, amount: jointIncrement, date: w.date, source: 'inferred' });
      }

      // Attribute lengthened profile to muscle key
      const mKey = MUSCLE_TO_VOLUME_KEY[def.primaryMuscle] ?? def.primaryMuscle;

      if (!muscleLengthenedSets[mKey]) {
        muscleLengthenedSets[mKey] = { lengthened: 0, total: 0, sfrSum: 0 };
      }
      muscleLengthenedSets[mKey].total += hardSets;
      muscleLinks.push({ from: ex.exerciseId, fromLabel: ex.name, relation: 'TRAINS', to: mKey, toLabel: HYPERTROPHY_VOLUME_LANDMARKS[mKey]?.displayName ?? mKey, amount: hardSets, date: w.date, source: 'logged' });
      muscleLengthenedSets[mKey].sfrSum += hardSets * meta.sfrScore;
      if (meta.resistanceProfile === 'lengthened') {
        muscleLengthenedSets[mKey].lengthened += hardSets;
      }
    }
  }

  // Format Joint Profiles
  const joints: JointStrainProfile[] = (Object.keys(jointRawStrain) as JointType[]).map((joint) => {
    const raw = jointRawStrain[joint];
    const strainScore = Math.min(100, Math.round(raw.strain));
    const status: JointStrainProfile['status'] =
      strainScore >= JOINT_LOAD_THRESHOLDS.high
        ? 'High Strain Alert'
        : strainScore >= JOINT_LOAD_THRESHOLDS.moderate
        ? 'Moderate Load'
        : 'Optimal';

    // The exercises that loaded the joint most, not the first ones seen.
    const topContributors = [...raw.contributors.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 3)
      .map(([name]) => name);

    // Training-load information only, never medical advice (contentStrategy.ts MEDICAL_BOUNDARY).
    const loadedBy = topContributors.length > 0 ? topContributors.join(', ') : 'your training';
    let biomechanicalAdvice = 'Training load on this joint is low this week.';
    if (strainScore >= JOINT_LOAD_THRESHOLDS.high) {
      biomechanicalAdvice = `High training load this week, mostly from ${loadedBy}. If anything hurts, stop that exercise and get it checked by a doctor or physiotherapist.`;
    } else if (strainScore >= JOINT_LOAD_THRESHOLDS.moderate) {
      biomechanicalAdvice = `Moderate training load this week, mostly from ${loadedBy}. If anything hurts, stop that exercise and get it checked by a doctor or physiotherapist.`;
    }

    return {
      joint,
      strainScore,
      status,
      topContributors: topContributors.length > 0 ? topContributors : ['Normal Daily Movement'],
      biomechanicalAdvice,
    };
  });

  // 2. Calculate 6-Week E1RM Velocity per Movement / Muscle
  const sortedWorkouts = [...workouts].filter((w) => w.completed).sort((a, b) => a.date.localeCompare(b.date));
  const bwEmaAt = bodyweightOnDate(biometrics, 0);

  const sixWeeksAgo = localDateString(new Date(now.getTime() - 42 * DAY_MS));
  const strengthChangePctForMuscle = (muscleKey: string): number => {
    const byExercise = new Map<string, number[]>();
    for (const w of sortedWorkouts) {
      if (w.date < sixWeeksAgo) continue;
      const sessionBw = bwEmaAt(w.date);
      for (const ex of w.exercises) {
        const def = exMap.get(ex.exerciseId);
        if (!def || MUSCLE_TO_VOLUME_KEY[def.primaryMuscle] !== muscleKey) continue;
        // Never fabricate bodyweight: bodyweight lifts only count once a weigh-in exists.
        if ((ex.isWeightedCalisthenic || ex.equipment === 'bodyweight') && sessionBw <= 0) continue;
        const best = bestSessionE1rmKg(ex, sessionBw);
        if (best > 0) byExercise.set(ex.exerciseId, [...(byExercise.get(ex.exerciseId) ?? []), best]);
      }
    }
    const changes = [...byExercise.values()]
      .filter((series) => series.length >= 2)
      .map((series) => (series[series.length - 1] - series[0]) / series[0]);
    if (changes.length === 0) return 0;
    return Math.round((changes.reduce((a, c) => a + c, 0) / changes.length) * 1000) / 10;
  };

  // 3. Build Muscle Adaptation Profiles with Personalized Landmarks across all 12 tracked muscles
  const trackedMuscles = [
    'SideDelts',
    'Calves',
    'RearDelts',
    'Back',
    'Chest',
    'Quads',
    'Hamstrings',
    'Triceps',
    'Biceps',
    'Glutes',
    'FrontDelts',
    'Core',
  ];

  // This week of the athlete's plan: what it prescribes per muscle (undefined off-plan).
  const planWeek = activePlanWeekVolume(profile, workouts, exerciseCatalog, activities);

  const muscleProfiles: MuscleAdaptationProfile[] = trackedMuscles.map((mKey) => {
    const lm = HYPERTROPHY_VOLUME_LANDMARKS[mKey] || HYPERTROPHY_VOLUME_LANDMARKS.Chest;
    // On a plan, "this week" is the plan week (sets logged in its workouts); otherwise the last 7 days.
    const weeklySets = planWeek?.anchored
      ? Math.round((planWeek.loggedSets[mKey]?.total ?? 0) * 10) / 10
      : Math.round((weeklyVolume[mKey] || 0) * 10) / 10;
    const stats = muscleLengthenedSets[mKey] || { lengthened: 0, total: 0, sfrSum: 0 };

    // 0 = not measured (no sets logged for this muscle yet).
    const lengthenedBiasPct = stats.total > 0 ? Math.round((stats.lengthened / stats.total) * 100) : 0;
    const avgSfr = stats.total > 0 ? Math.round((stats.sfrSum / stats.total) * 10) / 10 : 0;

    // Personalized MAV calibration based on athlete's goal phase and recovery kinetics
    // One goal-adjusted range for every surface (hypertrophyVolume.ts getGoalAdaptedVolumeRange).
    const goalRange = getGoalAdaptedVolumeRange(mKey, profile.goalPhase, profile.experienceLevel);
    const personalMin = goalRange.minSets;
    const personalMax = goalRange.maxSets;

    // Strength change over the last 6 weeks for the exercises that train this muscle: each exercise's
    // first and latest best estimated max, averaged. 0 = fewer than two sessions of any such exercise.
    const e1rmVelocityPct = strengthChangePctForMuscle(mKey);

    let recommendation =
      e1rmVelocityPct > 0
        ? `Growing steadily (+${e1rmVelocityPct}% so far). Keep weekly sets between ${personalMin} and ${personalMax}.`
        : `Keep weekly sets between ${personalMin} and ${personalMax}.`;
    const planned = planWeek?.plannedSets[mKey];
    let volumeStatus: MuscleVolumeStatus =
      weeklySets < personalMin ? 'below' : weeklySets > personalMax ? 'above' : 'on_target';
    if (planWeek && planned !== undefined) {
      if (planned === 0 && weeklySets === 0) volumeStatus = 'not_in_plan';
      else if (planWeek.lighterWeek) volumeStatus = 'lighter_week';
      else volumeStatus = weeklySets < planned ? 'plan_to_do' : weeklySets <= planned + 1 ? 'on_plan' : 'over_plan';
    }
    if (planWeek && planned === 0 && weeklySets === 0) {
      recommendation = planWeek.volumeNotes?.muscles.includes(mKey)
        ? planWeek.volumeNotes.note
        : `Not trained in your current program.`;
    } else if (planWeek?.lighterWeek === 'deload') {
      recommendation = `Lighter week: fewer sets on purpose (${planned ?? 0} planned). Back to normal next week.`;
    } else if (planWeek?.lighterWeek === 'start') {
      recommendation = `First week: one set fewer per exercise on purpose (${planned ?? 0} planned). Sets go up in week 2.`;
    } else if (planWeek && planned !== undefined) {
      // On a plan, the plan's own sets for the week are the target; the usual range is context.
      recommendation =
        weeklySets < planned
          ? `${Math.round((planned - weeklySets) * 10) / 10} of ${planned} planned sets still to do in week ${planWeek.week}.`
          : weeklySets <= planned + 1
          ? `On program for week ${planWeek.week} (${weeklySets} of ${planned} sets). The usual range at your experience is ${personalMin}–${personalMax}.`
          : `More than your program this week (${weeklySets} sets; ${planned} planned).`;
    } else if (weeklySets < personalMin) {
      recommendation = `Currently ${Math.round((personalMin - weeklySets) * 10) / 10} sets below your target range (${personalMin}–${personalMax} sets). Add 2–3 sets this week.`;
    } else if (stats.total > 0 && lengthenedBiasPct < 40) {
      recommendation = `Set count is on track (${weeklySets} sets). Include an exercise with a full bottom stretch (like Incline DB or Cable variations) for extra growth.`;
    }

    return {
      muscleKey: mKey,
      displayName: lm.displayName,
      weeklySets,
      populationMav: [lm.mavMin, lm.mavMax],
      personalizedMav: [personalMin, personalMax],
      lengthenedBiasPct,
      avgSfr,
      e1rmVelocityPct,
      recommendation,
      ...(planned !== undefined ? { plannedSets: planned, planWeek: planWeek!.week } : {}),
      volumeStatus,
    };
  });

  // 4. Compute Body Composition & Anthropometry Knowledge Profile (13 Scale Metrics + 12 Tape Sites)
  const bodyFmt = bodyFormatters(profile.weightUnit || 'kg');
  const bodyComposition = buildBodyCompositionKnowledgeGraph(biometrics, profile, bodyFmt);

  // 5. Compute Biometric, Steps, Whoop & Activity Correlations
  // Only days with real watch data count; zeros mean "not measured".
  const sortedBiometrics = [...biometrics].sort((a, b) => a.date.localeCompare(b.date));
  const recentBiometrics = sortedBiometrics.slice(-14);
  const hrvDays = recentBiometrics.filter((b) => (b.hrvRmssd || 0) > 0);
  const sleepDays = recentBiometrics.filter((b) => (b.sleepHours || 0) > 0);
  const hasRecoveryData = hrvDays.length > 0;
  const avgHrv = hasRecoveryData
    ? Math.round(hrvDays.reduce((a, b) => a + b.hrvRmssd, 0) / hrvDays.length)
    : 0;
  const avgSleep =
    sleepDays.length > 0
      ? Math.round((sleepDays.reduce((a, b) => a + b.sleepHours, 0) / sleepDays.length) * 10) / 10
      : 0;

  const recentWhoopStrain = recentWorkouts
    .map((w) => w.whoopStrain)
    .filter((s): s is number => typeof s === 'number' && s > 0);
  const latestBio = sortedBiometrics[sortedBiometrics.length - 1];
  const avgWorkoutStrain =
    recentWhoopStrain.length > 0
      ? Math.round((recentWhoopStrain.reduce((a, b) => a + b, 0) / recentWhoopStrain.length) * 10) / 10
      : latestBio?.workoutStrain || latestBio?.strain;
  // Only today's (or last night's) Whoop recovery describes today.
  const latestRecoveryScore = currentRecoveryLog(biometrics)?.recoveryScore;

  // Steps and WHOOP: one builder each (wearableReadings.ts), shared with the Progress cards.
  const todayStr = localDateString();
  const todayMs = parseLocalDate(todayStr).getTime();
  const stepsSummary: KgStepsSummary = buildStepsSummary(biometrics, profile.goalSettings?.customGoals?.find((g) => g.metric === 'steps')?.target, todayStr);
  const whoopConfigured = isWhoopConfigured(profile);
  const whoopSummary: KgWhoopSummary = buildWhoopSummary(whoopConfigured, biometrics, workouts);

  // Map non-lifting active days & completed workouts.
  const recentActivities7d = activities.filter((a) => {
    const ms = parseLocalDate(a.date).getTime();
    return ms >= todayMs - 6 * DAY_MS && ms <= todayMs;
  });
  const lastDoneWorkout = sortedWorkouts[sortedWorkouts.length - 1];
  const activitySummary: KgActivitySummary = {
    completedWorkouts: sortedWorkouts.length,
    lastWorkoutDate: lastDoneWorkout?.date,
    lastWorkoutName: lastDoneWorkout?.name,
    loggedActivities: activities.length,
    activitiesLast7d: recentActivities7d.length,
    activeDaysLast7d: activeDayDates(recentActivities7d).length,
    activeMinutesLast7d: Math.round(recentActivities7d.reduce((s, a) => s + (a.minutes || 0), 0)),
  };

  const systemicAxialLoadScore = Math.min(100, Math.round((totalWeeklyAxialUnits / 16) * 100));
  const lengthenedStimulusRatio =
    totalHardSetsWeek > 0 ? Math.round((lengthenedSetsCount / totalHardSetsWeek) * 100) : 0;
  // The same score as the recovery card (0 = nothing measured today).
  const freshBio = currentRecoveryLog(biometrics);
  const recoveryEfficiencyScore = freshBio
    ? displayRecoveryScore(calculateDailyReadiness(freshBio, biometrics, profile.wearableSource), freshBio) ?? 0
    : 0;

  // 6. Generate Plain-English Coaching Insights
  const highestStrainJoint = [...joints].sort((a, b) => b.strainScore - a.strainScore)[0];
  // Only a fast-recovering muscle that is actually below its weekly range, in a week with training.
  const underVolumeHighResponder =
    totalHardSetsWeek > 0 && !isPlanProgram(profile.programType)
      ? muscleProfiles.find(
          // Off a plan only: on a plan, the plan's sets are the week's target.
          (m) => (m.muscleKey === 'SideDelts' || m.muscleKey === 'Calves') && m.volumeStatus === 'below'
        )
      : undefined;

  const insights: CausalInsight[] = [];

  // Whoop Autonomic & Strain Insight
  // Only when Whoop has actually reported a recovery score and a strain value.
  const measuredStrain = avgWorkoutStrain || latestBio?.strain;
  if (latestRecoveryScore !== undefined && measuredStrain !== undefined) {
    const strainVal = measuredStrain;
    const recVal = latestRecoveryScore;
    const isGreen = recVal >= 67;
    const isYellow = recVal >= 34 && recVal < 67;

    insights.push({
      id: 'pkg-insight-whoop-strain',
      category: 'Autonomic',
      title: 'Recovery and workout strain',
      impactMetric: `${recVal}% recovery • ${strainVal} strain`,
      narrative: isGreen
        ? `Your recovery is ${recVal}% (green) after ${strainVal} workout strain. You're well recovered, so it's a good day to push for more reps or weight.`
        : isYellow
        ? `Your recovery is ${recVal}% (yellow) after ${strainVal} workout strain. Train as planned, stopping 1–2 reps short of failure.`
        : `Your recovery is ${recVal}% (red) after ${strainVal} workout strain. Today's weights and reps hold at last time's; if it feels heavy, lift about 5% lighter and keep your sets.`,
      actionableStep: isGreen
        ? 'Today is a good day to reach the top of your rep targets.'
        : isYellow
        ? 'Keep your usual pace and stop 1–2 reps short of failure on every working set.'
        : 'On the big lifts, hold last time\'s weight today; go about 5% lighter if it feels heavy.',
    });
  }

  if (underVolumeHighResponder) insights.push(
    {
      id: 'pkg-insight-1',
      category: 'Hypertrophy',
      title: `${underVolumeHighResponder.displayName} can take more sets`,
      impactMetric: 'Fast recovery',
      narrative: `${underVolumeHighResponder.displayName} recover in about 24 hours and put zero strain on your lower back. You are at ${underVolumeHighResponder.weeklySets} sets this week (target range: ${underVolumeHighResponder.personalizedMav[0]}–${underVolumeHighResponder.personalizedMav[1]} sets).`,
      actionableStep: `1–2 more sets of ${underVolumeHighResponder.displayName.toLowerCase()} a week would bring them into range.`,
    });
  insights.push(
    {
      id: 'pkg-insight-2',
      category: 'Biomechanical',
      title: `Full-stretch exercises (${lengthenedStimulusRatio}% of sets)`,
      impactMetric: `${lengthenedStimulusRatio}% full stretch`,
      narrative: `Out of your weekly sets, ${lengthenedStimulusRatio}% work the muscle in a deep stretch (like Romanian Deadlifts, Incline Dumbbell Press, and Calf Raises), which studies often link to more growth than the same work at short lengths.`,
      actionableStep:
        lengthenedStimulusRatio >= 55
          ? 'Your exercise mix already favours the stretch.'
          : 'Exercises such as incline dumbbell press or seated leg curls would add more work at full stretch.',
    },
  );
  if (highestStrainJoint.strainScore > 0) insights.push(
    {
      id: 'pkg-insight-3',
      category: 'Joint Health',
      title: `${highestStrainJoint.joint} load (${highestStrainJoint.strainScore}/100)`,
      impactMetric: highestStrainJoint.status,
      narrative: `Most of the load on your ${highestStrainJoint.joint.toLowerCase()} this week came from ${highestStrainJoint.topContributors.join(', ')}.`,
      actionableStep: highestStrainJoint.biomechanicalAdvice,
    },
  );
  if (sleepDays.length >= 3) {
    insights.push({
      id: 'pkg-insight-4',
      category: 'Autonomic',
      title: `Your sleep: ${avgSleep}h a night`,
      impactMetric: avgSleep >= 7 ? 'On track' : 'Below 7 hours',
      narrative: `Over your last ${sleepDays.length} nights with watch data you averaged ${avgSleep} hours of sleep. Most lifters recover best with 7–9 hours.`,
      actionableStep:
        avgSleep >= 7
          ? 'Your sleep supports adding weight when your sets earn it.'
          : 'Short nights slow recovery; weights hold on short-sleep days rather than drop.',
    });
  }

  // Body Composition & Tape Anthropometry Insight (when body fat, scale composition, or tape sites are logged)
  const hasExplicitCompositionOrTape = biometrics.some(
    (b) =>
      (b.bodyFatPct && b.bodyFatPct > 0) ||
      (b.skeletalMuscleMassKg && b.skeletalMuscleMassKg > 0) ||
      (b.waistCm && b.waistCm > 0) ||
      (b.chestCm && b.chestCm > 0) ||
      (b.bicepLeftCm && b.bicepLeftCm > 0) ||
      (b.bicepRightCm && b.bicepRightCm > 0) ||
      (b.thighLeftCm && b.thighLeftCm > 0) ||
      (b.thighRightCm && b.thighRightCm > 0)
  );
  if (hasExplicitCompositionOrTape) {
    const bfTrend = bodyComposition.scaleTrends.find((t) => t.id === 'body_fat');
    const ffmTrend = bodyComposition.scaleTrends.find((t) => t.id === 'fat_free_mass');
    const waistTrend = bodyComposition.tapeTrends.find((t) => t.id === 'waist');
    const asymPair = bodyComposition.bilateralSymmetry.find(
      (p) => p.status === 'mild_asymmetry' || p.status === 'notable_asymmetry'
    );
    insights.push({
      id: 'pkg-insight-body-composition',
      category: 'Hypertrophy',
      title: 'Body composition and tape trends',
      impactMetric:
        bfTrend?.latest !== undefined
          ? `${bfTrend.latest}% body fat${ffmTrend?.latest ? ` • ${bodyFmt.weight(ffmTrend.latest)} lean mass` : ''}`
          : waistTrend?.latest !== undefined
          ? `${bodyFmt.length(waistTrend.latest)} waist`
          : `${bodyComposition.populatedTapeCount} tape sites`,
      narrative: `${bodyComposition.recompositionSummary}${asymPair ? ` ${asymPair.summary}` : ''}`,
      actionableStep: asymPair
        ? `Single-arm and single-leg sets, matching reps to your ${asymPair.dominantSide === 'right' ? 'left' : 'right'} side, close the gap.`
        : bodyComposition.recompositionSummary,
    });
  }

  const hasTravelOrBw =
    recentWorkouts.some(
      (w) => w.location === 'travel' || w.exercises.some((e) => e.equipment === 'bodyweight')
    ) || profile.activeLocation === 'travel';

  if (hasTravelOrBw) {
    insights.push({
      id: 'pkg-insight-travel-bw',
      category: 'Hypertrophy',
      title: 'Building muscle with bodyweight',
      impactMetric: 'Higher reps, slower lowering',
      narrative:
        'Without gym weights, muscles still grow from higher rep targets (up to 30 reps, stopping 1–2 reps short of failure) and slow 3-second lowering, which keeps tension on the muscle at its longest.',
      actionableStep:
        'A 2-second pause at the bottom of each rep keeps the muscle working at full stretch.',
    });
  }

  // Extract athlete session notes across workouts and derive longitudinal insights
  const classifyExerciseNote = (note: string): ExerciseNoteCategory => {
    // Pain wording is decided once in safetySignals.ts, including "no pain" / "pain-free" negations.
    if (reportsPainOrDiscomfort(note)) {
      return 'pain_discomfort';
    }
    if (
      /\b(heavy|grind\w*|ground out|exhaust\w*|fatigu\w*|tired|weak\w*|struggl\w*|fail\w*|gass\w*|tough|sloppy|slipping|grip gave)\b/i.test(
        note
      )
    ) {
      return 'fatigue_heavy';
    }
    if (
      /\b(easy|light|smooth|fast|crisp|snappy|explosive|felt strong|room for more|could go heavier|move up|increase weight)\b/i.test(
        note
      )
    ) {
      return 'strong_easy';
    }
    if (
      /\b(pin|seat|hole|bench|notch|rack|grip width|stance|belt|straps|hook|cable|attachment|setting|bands?|kettlebells?|dumbbells?|trx)\b/i.test(
        note
      )
    ) {
      return 'equipment_setup';
    }
    if (/\b(pause|slow|tempo|eccentric|stretch|lockout|depth|form|cue|brace|arch|elbow|scapula|control)\b/i.test(note)) {
      return 'technique_cue';
    }
    return 'general';
  };

  const emaForNotes = bodyweightOnDate(biometrics, 0);
  const completedChrono = [...workouts]
    .filter((w) => w.completed)
    .sort((a, b) => a.date.localeCompare(b.date));
  const exerciseNotesHistory: ExerciseNoteEntry[] = [];
  for (const w of completedChrono) {
    const bwKg = emaForNotes(w.date);
    for (const ex of w.exercises) {
      const note = ex.athleteNotes?.trim();
      if (!note) continue;
      const doneSets = ex.sets.filter((s) => isDoneWorkingSet(s));
      let bestE1rmKg = 0;
      let topWeightKg = 0;
      let topReps = 0;
      for (const s of doneSets) {
        const kg = setWeightKg(s);
        const reps = s.actualReps ?? 0;
        if (kg > topWeightKg || (kg === topWeightKg && reps > topReps)) {
          topWeightKg = kg;
          topReps = reps;
        }
        const usesBw = ex.equipment === 'bodyweight' || ex.equipment === 'weighted_bodyweight' || Boolean(ex.isWeightedCalisthenic);
        if (!usesBw || bwKg > 0) {
          const e = calculateE1RM(
            kg,
            reps,
            s.actualRir ?? s.targetRir ?? 2,
            ex.equipment,
            ex.isRdl,
            ex.isWeightedCalisthenic,
            seedBodyweightKg(bwKg),
            ex.exerciseId,
            ex.pillar
          );
          if (e > bestE1rmKg) bestE1rmKg = Math.round(e * 10) / 10;
        }
      }
      exerciseNotesHistory.push({
        exerciseId: ex.exerciseId,
        exerciseName: ex.name,
        date: w.date,
        workoutId: w.id,
        note,
        category: classifyExerciseNote(note),
        readinessState: w.readinessState || 'Normal',
        ...(bestE1rmKg > 0 ? { bestE1rmKg } : {}),
        ...(topWeightKg > 0 ? { topWeightKg } : {}),
        ...(topReps > 0 ? { topReps } : {}),
      });
    }
  }
  exerciseNotesHistory.reverse();

  const discomfortNotes = exerciseNotesHistory.filter((n) => n.category === 'pain_discomfort');
  if (discomfortNotes.length > 0) {
    const byExercise = new Map<string, ExerciseNoteEntry[]>();
    for (const n of discomfortNotes) {
      const arr = byExercise.get(n.exerciseName) || [];
      arr.push(n);
      byExercise.set(n.exerciseName, arr);
    }
    const repeatedEntry = [...byExercise.entries()].sort((a, b) => b[1].length - a[1].length)[0];
    const [flaggedName, entries] = repeatedEntry;
    const dateList = entries.slice(0, 3).map((e) => e.date).join(', ');
    insights.push({
      id: 'pkg-insight-notes-discomfort',
      category: 'Joint Health',
      title:
        entries.length >= 2
          ? `Recurring note on ${flaggedName}`
          : `Discomfort note on ${flaggedName}`,
      impactMetric: `${entries.length} ${entries.length === 1 ? 'note' : 'notes'}`,
      narrative:
        entries.length >= 2
          ? `You noted discomfort or tightness on ${flaggedName} across ${entries.length} sessions (${dateList}): "${entries[0].note}".`
          : `You logged a discomfort note on ${flaggedName} (${entries[0].date}): "${entries[0].note}".`,
      actionableStep:
        'If it hurts, stop that exercise and get it checked by a doctor or physiotherapist before training it again.',
    });
  }

  const fatigueNotes = exerciseNotesHistory.filter((n) => n.category === 'fatigue_heavy');
  if (fatigueNotes.length >= 2) {
    const lowRecoveryMatches = fatigueNotes.filter((n) => n.readinessState === 'Amber Shield').length;
    insights.push({
      id: 'pkg-insight-notes-fatigue',
      category: 'Autonomic',
      title: 'Your notes show heavy sessions',
      impactMetric: `${fatigueNotes.length} heavy logs`,
      narrative:
        lowRecoveryMatches > 0
          ? `${fatigueNotes.length} recent exercise notes mention heavy or grinding sets, with ${lowRecoveryMatches} on low-recovery days (${fatigueNotes[0].exerciseName} on ${fatigueNotes[0].date}).`
          : `You flagged heavy or grinding effort in ${fatigueNotes.length} sessions (latest: ${fatigueNotes[0].exerciseName} on ${fatigueNotes[0].date}: "${fatigueNotes[0].note}").`,
      actionableStep:
        'Weights hold until the bar moves quickly again with 1–2 reps in the tank.',
    });
  }

  if (exerciseNotesHistory.length > 0 && discomfortNotes.length === 0) {
    const latestNote = exerciseNotesHistory[0];
    const uniqueExCount = new Set(exerciseNotesHistory.map((n) => n.exerciseId)).size;
    insights.push({
      id: 'pkg-insight-notes-log',
      category: 'Biomechanical',
      title: 'Your exercise notes',
      impactMetric: `${exerciseNotesHistory.length} ${exerciseNotesHistory.length === 1 ? 'note' : 'notes'}`,
      narrative: `Latest on ${latestNote.exerciseName} (${latestNote.date}): "${latestNote.note}" across ${uniqueExCount} ${uniqueExCount === 1 ? 'exercise' : 'exercises'}.`,
      actionableStep:
        'Your latest cue stays pinned directly on each exercise card next session so setups and feel stay consistent.',
    });
  }

  const latestBf = bodyComposition.scaleTrends.find((t) => t.id === 'body_fat')?.latest;
  const latestFfm = bodyComposition.scaleTrends.find((t) => t.id === 'fat_free_mass')?.latest;
  const latestWaist = bodyComposition.tapeTrends.find((t) => t.id === 'waist')?.latest;

  // 7. Nodes and edges built from the athlete's own data (no fixed nodes, no fixed weights).
  const noteLinks: KgLink[] = exerciseNotesHistory.map((n) => ({
    from: n.workoutId,
    fromLabel: `Note on ${n.date}`,
    relation: 'NOTED' as const,
    to: n.exerciseId,
    toLabel: n.exerciseName,
    date: n.date,
    source: 'logged' as const,
    noteCategory: n.category,
  }));
  const links: KgLink[] = [...muscleLinks, ...jointLinks, ...noteLinks];

  const statusForRange = (sets: number, range: [number, number]): KgNode['status'] =>
    sets < range[0] ? 'under' : sets > range[1] ? 'elevated' : 'optimal';
  const statusForJoint = (score: number): KgNode['status'] => (score >= 72 ? 'warning' : score >= 45 ? 'elevated' : 'optimal');
  const athleteStatus: KgNode['status'] =
    recoveryEfficiencyScore === 0 ? 'under' : recoveryEfficiencyScore >= 67 ? 'optimal' : recoveryEfficiencyScore >= 34 ? 'elevated' : 'warning';

  const nodes: KgNode[] = [
    {
      id: 'node-athlete',
      label: (profile.name || 'You').split(' ')[0] || 'You',
      category: 'athlete',
      score: recoveryEfficiencyScore,
      status: athleteStatus,
      subtitle: `${activitySummary.completedWorkouts} ${activitySummary.completedWorkouts === 1 ? 'workout' : 'workouts'} logged`,
      metrics: {
        Recovery: recoveryEfficiencyScore > 0 ? `${recoveryEfficiencyScore}/100` : '—',
        ...(avgWorkoutStrain ? { 'Workout Strain': `${avgWorkoutStrain}` } : {}),
        'Hard sets (7d)': `${totalHardSetsWeek}`,
        'Full Stretch': totalHardSetsWeek > 0 ? `${lengthenedStimulusRatio}%` : '—',
        ...(stepsSummary.avg7d !== undefined ? { 'Steps (7d avg)': stepsSummary.avg7d.toLocaleString() } : {}),
        ...(activitySummary.activitiesLast7d > 0 ? { 'Active Days (7d)': `${activitySummary.activeDaysLast7d}` } : {}),
      },
      detailText: 'Your training, recovery and daily movement, from what you have logged.',
    },
    {
      id: 'node-biometrics',
      label: whoopConfigured ? 'Whoop Recovery & Strain' : 'Sleep & Heart',
      category: 'biometric',
      score: recoveryEfficiencyScore,
      status:
        latestRecoveryScore !== undefined
          ? latestRecoveryScore >= 67
            ? 'optimal'
            : latestRecoveryScore >= 34
            ? 'optimal'
            : 'warning'
          : avgHrv >= 55
          ? 'optimal'
          : 'elevated',
      subtitle:
        whoopConfigured && (whoopSummary.recoveryScore !== undefined || latestRecoveryScore !== undefined)
          ? `${whoopSummary.recoveryScore ?? latestRecoveryScore}% Recovery${avgWorkoutStrain ?? whoopSummary.dayStrain ? ` • ${avgWorkoutStrain ?? whoopSummary.dayStrain} Strain` : avgSleep ? ` • ${avgSleep}h Sleep` : ''}`
          : hasRecoveryData
          ? `${avgSleep ? `${avgSleep}h • ` : ''}${avgHrv}ms`
          : stepsSummary.avg7d !== undefined
          ? `${stepsSummary.avg7d.toLocaleString()} steps/day`
          : 'No watch data yet',
      metrics: {
        ...(whoopSummary.recoveryScore !== undefined ? { 'Whoop Recovery': `${whoopSummary.recoveryScore}%` } : {}),
        ...(whoopSummary.workoutStrain !== undefined ? { 'Workout Strain': `${whoopSummary.workoutStrain}` } : avgWorkoutStrain !== undefined ? { 'Workout Strain': `${avgWorkoutStrain}` } : {}),
        ...(whoopSummary.dayStrain !== undefined ? { 'Day Strain': `${whoopSummary.dayStrain}` } : {}),
        ...(latestBio?.kilojoules !== undefined ? { 'Energy': `${latestBio.kilojoules} kJ` } : {}),
        ...(hasRecoveryData ? { 'Avg HRV': `${avgHrv} ms` } : {}),
        ...(avgSleep ? { 'Avg Sleep': `${avgSleep} hrs` } : {}),
        ...(whoopSummary.sleepPerformance !== undefined ? { 'Sleep Performance': `${Math.round(whoopSummary.sleepPerformance)}%` } : {}),
        ...(whoopSummary.sleepEfficiency !== undefined ? { 'Sleep Efficiency': `${Math.round(whoopSummary.sleepEfficiency)}%` } : {}),
        ...(whoopSummary.respiratoryRate !== undefined ? { 'Resp Rate': `${whoopSummary.respiratoryRate.toFixed(1)} brpm` } : {}),
        ...(whoopSummary.spo2 !== undefined ? { 'SpO2': `${whoopSummary.spo2.toFixed(1)}%` } : {}),
        ...(whoopSummary.skinTemp !== undefined ? { 'Skin Temp': `${whoopSummary.skinTemp.toFixed(1)} °C` } : {}),
        ...((latestBio?.restingHr || 0) > 0 ? { 'Resting Pulse': `${latestBio?.restingHr} bpm` } : {}),
        ...(stepsSummary.todaySteps !== undefined ? { 'Steps Today': stepsSummary.todaySteps.toLocaleString() } : {}),
        ...(stepsSummary.avg7d !== undefined ? { 'Steps (7d avg)': stepsSummary.avg7d.toLocaleString() } : {}),
        ...(latestBf !== undefined ? { 'Body Fat': `${latestBf}%` } : {}),
        ...(latestFfm !== undefined ? { 'Fat-Free Mass': bodyFmt.weight(latestFfm) } : {}),
        ...(latestWaist !== undefined ? { 'Waist': bodyFmt.length(latestWaist) } : {}),
      },
      detailText: whoopConfigured
        ? `Your Whoop recovery${(whoopSummary.recoveryScore ?? latestRecoveryScore) !== undefined ? ` (${whoopSummary.recoveryScore ?? latestRecoveryScore}%)` : ''}${avgWorkoutStrain !== undefined ? ` and workout strain (${avgWorkoutStrain})` : ''} set how hard each day's workout should be.`
        : hasRecoveryData
        ? `Your 14-day sleep and heart rate recovery trend. It adjusts your daily effort targets.`
        : `Connect a watch to see your sleep and heart rate recovery here.`,
    },
    ...muscleProfiles
      .filter((m) => m.weeklySets > 0)
      .map((m): KgNode => ({
        id: `muscle-${m.muscleKey}`,
        label: m.displayName,
        category: 'muscle',
        score: Math.min(100, Math.round((m.weeklySets / Math.max(1, m.personalizedMav[0])) * 100)),
        status: statusForRange(m.weeklySets, m.personalizedMav),
        subtitle: `${m.weeklySets} of ${m.personalizedMav[0]}–${m.personalizedMav[1]} sets`,
        metrics: {
          'Weekly sets': `${m.weeklySets}`,
          Target: `${m.personalizedMav[0]}–${m.personalizedMav[1]}`,
          ...(m.e1rmVelocityPct !== 0 ? { 'Strength (6 wk)': `${m.e1rmVelocityPct > 0 ? '+' : ''}${m.e1rmVelocityPct}%` } : {}),
        },
        detailText: m.recommendation,
      })),
    ...joints
      .filter((j) => j.strainScore > 0)
      .map((j): KgNode => ({
        id: `joint-${j.joint.toLowerCase().replace(/[^a-z]+/g, '-')}`,
        label: j.joint,
        category: 'joint',
        score: j.strainScore,
        status: statusForJoint(j.strainScore),
        subtitle: `${j.strainScore}/100 this week`,
        metrics: { 'Main exercises': j.topContributors.join(', ') },
        detailText: j.biomechanicalAdvice,
      })),
  ];

  // Edges: one per distinct exercise → muscle / exercise → joint relationship this week, weighted by
  // its share of that muscle's sets or that joint's load; plus recovery → athlete when measured.
  const nodeIds = new Set(nodes.map((n) => n.id));
  const aggregate = new Map<string, { source: string; target: string; relation: KgEdge['relation']; amount: number; label: string }>();
  for (const l of links) {
    if (l.relation === 'NOTED') continue;
    const target = l.relation === 'TRAINS' ? `muscle-${l.to}` : `joint-${l.to.toLowerCase().replace(/[^a-z]+/g, '-')}`;
    if (!nodeIds.has(target)) continue;
    const key = `${l.from}>${target}`;
    const prev = aggregate.get(key);
    aggregate.set(key, {
      source: `exercise-${l.from}`,
      target,
      relation: l.relation === 'TRAINS' ? 'STIMULATES' : 'LOADS_JOINT',
      amount: (prev?.amount ?? 0) + (l.amount ?? 0),
      label: l.fromLabel,
    });
  }
  const totals = new Map<string, number>();
  for (const a of aggregate.values()) totals.set(a.target, (totals.get(a.target) ?? 0) + a.amount);
  for (const a of aggregate.values()) {
    if (!nodeIds.has(a.source)) {
      nodes.push({
        id: a.source,
        label: a.label,
        category: 'pillar',
        score: 0,
        status: 'optimal',
        subtitle: 'Trained this week',
        metrics: {},
        detailText: `${a.label}: trained in the last 7 days.`,
      });
      nodeIds.add(a.source);
    }
  }
  const edges: KgEdge[] = [...aggregate.values()].map((a) => ({
    id: `e-${a.source}-${a.target}`,
    source: a.source,
    target: a.target,
    relation: a.relation,
    weight: Math.max(0.1, Math.min(1, Math.round((a.amount / Math.max(0.0001, totals.get(a.target) ?? 1)) * 100) / 100)),
    label: a.relation === 'STIMULATES' ? `${Math.round(a.amount * 10) / 10} sets` : `${Math.round(a.amount)} load points`,
  }));
  if (recoveryEfficiencyScore > 0) {
    edges.push({ id: 'e-bio-ath', source: 'node-biometrics', target: 'node-athlete', relation: 'MODULATES_RECOVERY', weight: 1, label: "Today's recovery" });
  }

  const goalsInput = {
    profile,
    workouts,
    activities,
    biometrics,
    bodyweightKg: biometrics.some((b) => (b.bodyweightKg || 0) > 0) ? getLatestBodyweightEma(biometrics) : undefined,
  };
  const goalExpectation = buildGoalExpectationProfile(goalsInput);
  const builtGraph: AthleteKnowledgeGraph = {
    nodes,
    edges,
    links,
    joints,
    muscleProfiles,
    goals: buildAthleteGoals({ ...goalsInput, expectation: goalExpectation }),
    goalExpectation,
    planGoalStory: buildActivePlanGoalStory({ ...goalsInput, expectation: goalExpectation }),
    bodyComposition,
    stepsSummary,
    whoopSummary,
    activitySummary,
    exerciseNotesHistory,
    // The full-stretch share only means something once there are sets this week.
    insights: totalHardSetsWeek > 0 ? insights : insights.filter((i) => i.id !== 'pkg-insight-2'),
    systemicAxialLoadScore,
    lengthenedStimulusRatio,
    recoveryEfficiencyScore,
  };
  lruSet(athleteKgCache, kgCacheKey, builtGraph);
  return builtGraph;
}

/**
 * Facts the graph holds about one exercise, each backed by logged evidence: which muscles it trained
 * and which joints it involved this week, and the notes written on it. The coach's context asks this
 * for the exercise in focus instead of being handed every fact.
 */
export function queryExerciseInGraph(
  kg: AthleteKnowledgeGraph,
  exerciseId: string,
  opts: { noteWords?: (category: ExerciseNoteCategory) => string } = {}
): { name?: string; facts: string[] } {
  const own = kg.links.filter((l) => (l.relation === 'NOTED' ? l.to === exerciseId : l.from === exerciseId));
  if (own.length === 0) return { facts: [] };
  const name = own.find((l) => l.relation !== 'NOTED')?.fromLabel ?? own.find((l) => l.relation === 'NOTED')?.toLabel;
  const sum = (relation: KgLink['relation']) => {
    const totals = new Map<string, number>();
    for (const l of own) if (l.relation === relation) totals.set(l.toLabel, (totals.get(l.toLabel) ?? 0) + (l.amount ?? 0));
    return [...totals.entries()].map(([label, amount]) => `${label} (${Math.round(amount * 10) / 10})`);
  };
  const facts: string[] = [];
  const trains = sum('TRAINS');
  if (trains.length) facts.push(`hard sets this week by muscle: ${trains.join(', ')}`);
  const involves = sum('INVOLVES');
  if (involves.length) facts.push(`joint load points this week: ${involves.join(', ')}`);
  const notes = own.filter((l) => l.relation === 'NOTED').sort((a, b) => b.date.localeCompare(a.date));
  if (notes.length) {
    const latest = notes[0];
    const words = latest.noteCategory && opts.noteWords ? opts.noteWords(latest.noteCategory) : 'left a note';
    facts.push(`${notes.length} ${notes.length === 1 ? 'note' : 'notes'}, latest ${latest.date} (${words})`);
  }
  return { name, facts };
}
