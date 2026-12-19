import {
  BlockPhase,
  ExerciseSession,
  GoalPhase,
  IntensityProtocol,
  PlanId,
  WarmupProtocol,
  WorkoutSession,
  WorkoutSet,
} from './types';
import { localDateString, daysBetweenLocalDates, weekStart } from '../utils/date';
import { formatSentenceCase } from '../utils/typography';
import { ActivityLog, activeDayDates } from './activeDays';
import { repairPairs } from './sessionLength';
import { orderPrimaryLiftsFirst } from './exerciseOrder';
import { prescribeFatigueAwareSetRirs } from './progressionRules';
import { isLoggedWorkingSet } from './sets';
import { BLOCK_PHASE_DESCRIPTION, BLOCK_PHASE_GOAL_VALUE, BLOCK_PHASE_LABEL, BLOCK_PHASE_PURPOSE, CALIBRATION_RULE, blockWeek, blockWeekLine, isCalibrationWeek } from './periodization';

export const WARMUP_PROTOCOL: WarmupProtocol = {
  description:
    'Perform before the first compound exercise of the workout based on your target work-set weight (example shown for 100kg work-set weight):',
  sets: [
    {
      setNumber: 1,
      reps: 8,
      percentageOfWorkWeight: 30,
      exampleWeightKg: 30,
      restSecondsMin: 0,
      restSecondsMax: 15,
      restLabel: 'Minimal rest',
    },
    {
      setNumber: 2,
      reps: 5,
      percentageOfWorkWeight: 50,
      exampleWeightKg: 50,
      restSecondsMin: 30,
      restSecondsMax: 60,
      restLabel: '30–60 seconds rest',
    },
    {
      setNumber: 3,
      reps: 3,
      percentageOfWorkWeight: 70,
      exampleWeightKg: 70,
      restSecondsMin: 45,
      restSecondsMax: 75,
      restLabel: '45–75 seconds rest',
    },
    {
      setNumber: 4,
      reps: 2,
      percentageOfWorkWeight: 85,
      exampleWeightKg: 85,
      restSecondsMin: 60,
      restSecondsMax: 75,
      restLabel: '60–75 seconds rest',
    },
    {
      setNumber: 5,
      reps: 1,
      percentageOfWorkWeight: 95,
      exampleWeightKg: 95,
      restSecondsMin: 60,
      restSecondsMax: 75,
      restLabel: '60–75 seconds rest',
    },
  ],
};

export const INTENSITY_PROTOCOLS: Record<string, IntensityProtocol> = {
  double_rest_pause: {
    id: 'double_rest_pause',
    symbol: '●',
    name: 'Double Rest-Pause (Start Position)',
    instruction:
      'Once you have completed the final set, pause and rest in the start position, then perform as many reps as you can. Upon reaching failure, stay in the start position, pause and rest again, then perform as many reps until you reach failure at which point the set is over.',
  },
  triple_drop_set: {
    id: 'triple_drop_set',
    symbol: '●●',
    name: 'Triple Drop-Set',
    instruction:
      'Once you have completed the final set, immediately lower the weight then perform as many reps as you can until you reach failure. When you do, drop the weight again and lift until failure, then reduce the weight one final time and lift until failure again at which point the set is over.',
  },
  triple_rest_pause: {
    id: 'triple_rest_pause',
    symbol: '●●●',
    name: 'Triple Rest-Pause (Start Position)',
    instruction:
      'Once you have completed the final set, pause and rest in the start position, then perform as many reps as you can. Upon failure, stay in the start position, pause and rest again, then perform as many reps as possible. Repeat for a third time until you reach failure at which point the set is over.',
  },
  delts_12_8_double_drop: {
    id: 'delts_12_8_double_drop',
    symbol: '●',
    name: '12/8 Wave + Double Drop-Set',
    instruction:
      'Perform 12 reps in the first set, then 8 in the second. Once you have completed the second set, reduce the weight and lift to failure. Once you do, reduce the weight again and lift to failure, at which point the set is over.',
  },
  delts_triple_drop_iso_laterals: {
    id: 'delts_triple_drop_iso_laterals',
    symbol: '●●',
    name: 'Triple Drop-Set + Double-Weight Locked-Arm Iso Holds',
    instruction:
      'Perform 12 reps in both sets, then reduce the weight and lift to failure. Do this a total of three times. After reaching failure on the second set, take a dumbbell in each hand double that of your starting weight. With arms locked, raise the weights out as far to the sides as you can and hold for 2sec then return to the start. Repeat 10 times.',
  },
  delts_12_6_partials_drop: {
    id: 'delts_12_6_partials_drop',
    symbol: '●●●',
    name: '12/6 Wave + Partials & Drop-Set',
    instruction:
      'Perform 12 reps in the first set, then do 10 partial reps. For the second set pick a weight that allows you to do 6 reps with perfect form, then reduce the weight and perform additional reps to failure.',
  },
  biceps_preacher_finisher: {
    id: 'biceps_preacher_finisher',
    symbol: '🔴',
    name: 'Preacher Curl Final-Set Finisher',
    instruction:
      'On the final set, perform your target reps with strict 4010 tempo, then apply a rest-pause or drop-set finisher to complete muscular failure.',
  },
  biceps_hammer_finisher: {
    id: 'biceps_hammer_finisher',
    symbol: '🔴🔴',
    name: 'Incline Hammer Curl Final-Set Finisher',
    instruction:
      'On the final set, perform your target reps with strict 4010 tempo, then extend the set past failure with partial reps or a drop-set.',
  },
  form_failure: {
    id: 'form_failure',
    symbol: 'F*',
    name: 'Technical Form Failure',
    instruction:
      'Do as many reps as you can until you can no longer do any more with proper form.',
  },
};

export interface ProgramPhaseMeta {
  phaseNumber: number;
  /** The phase's role in the training block (periodization.ts). Imported plans may not say. */
  blockPhase?: BlockPhase;
  name: string;
  /** Plain-English phase summary shown on the Workout page, e.g. "Building foundations". */
  shortName: string;
  /** One-sentence explanation shown on the Program page. */
  planSummary: string;
  weeks: [number, number];
  description: string;
  intensityFocus: string;
}

export const PROGRAM_PHASES: ProgramPhaseMeta[] = [
  {
    phaseNumber: 1,
    blockPhase: 'accumulation',
    shortName: 'Building foundations',
    planSummary: 'Two weeks of paired exercises and plenty of sets, lowering each rep slowly to build a solid base.',
    name: 'Phase 1: Antagonist Supersets & Volume Foundation',
    weeks: [1, 2],
    description:
      'Four sets of paired chest and back exercises, straight sets and arm pairs for shoulders and arms, and 10×10 then 10×9 squats on leg day.',
    intensityFocus: 'Lots of sets, lowering each rep for 3–4 seconds, to build your base.',
  },
  {
    phaseNumber: 2,
    blockPhase: 'intensification',
    shortName: 'Pushing intensity',
    planSummary: 'Two weeks of fewer, harder sets: heavy weights, rest-pause and drop sets that take you past the point where reps get tough.',
    name: 'Phase 2: High-Intensity Overload (Rest-Pause & Drop-Sets)',
    weeks: [3, 4],
    description:
      'Two hard working sets taken past the point where reps get tough, with rest-pause sets, drop sets and heavy partial holds, and 10×8 squats on leg day.',
    intensityFocus: 'Heavy weights and very hard sets, with 10×8 squats.',
  },
  {
    phaseNumber: 3,
    // Density work (giant sets, no rest) is a volume phase: accumulation, not realisation.
    blockPhase: 'accumulation',
    shortName: 'Building density',
    planSummary: 'Two weeks of back-to-back exercises with no rest between them, for a big pump and more work in less time.',
    name: 'Phase 3: High-Density Giant Sets & Tri-Sets',
    weeks: [5, 6],
    description:
      'Giant sets of 4 exercises and tri-sets of 3, back to back with no rest, and heavy 10×6 squats on leg day.',
    intensityFocus: 'More work in less time, no rest between exercises, and heavy 10×6 squats.',
  },
];

export interface ProgramExerciseTemplate {
  order: string;
  name: string;
  exerciseId: string;
  pillar: ExerciseSession['pillar'];
  equipment: ExerciseSession['equipment'];
  sets: number;
  reps: string;
  tempo: string;
  restSeconds: number;
  useWarmupProtocol?: boolean;
  durationSeconds?: number;
  durationMinutesRange?: [number, number];
  intensityProtocol?: IntensityProtocol;
  notes?: string;
  defaultWeightKg?: number;
  writtenWeightFor?: string;
  isRdl?: boolean;
  isWeightedCalisthenic?: boolean;
}

export interface ProgramWorkoutTemplate {
  workoutNumber: number;
  week: number;
  dayOfWeek: 'Monday' | 'Wednesday' | 'Friday' | 'Saturday';
  phase: number;
  title: string;
  splitDay: ExerciseSession['pillar'] extends any ? 'Push' | 'Pull' | 'Legs' | 'Upper' : never;
  exercises: ProgramExerciseTemplate[];
  /** 'active' = the week's active day (a ride, run, walk or class of 20+ minutes), not a lifting workout. */
  kind?: 'lift' | 'active';
}

/** True for a plan slot that is an active day rather than a lifting workout. */
export const isActiveSlot = (t: Pick<ProgramWorkoutTemplate, 'kind'>): boolean => t.kind === 'active';

export const MUSCLE_BUILDING_PROGRAM_META = {
  id: '6-week-muscle-building-plan',
  name: '6-Week Muscle Building Program',
  subtitle: 'Lots of sets, then very hard sets, then giant sets',
  description:
    'A hard 6-week, 24-workout muscle-building program in three 2-week phases: paired exercises with lots of sets, then fewer very hard sets with rest-pause and drop sets, then giant sets with no rest. Each leg day has 10 sets of squats that get heavier over the program (10×10 down to 10×6), plus core work and sprints.',
  durationWeeks: 6,
  daysPerWeek: 4,
  scheduleDays: ['Monday', 'Wednesday', 'Friday', 'Saturday'],
  goal: 'Build muscle and change body composition',
};

// ============================================================================
// ALL 24 WORKOUT TEMPLATES ACROSS PHASES 1, 2, AND 3
// ============================================================================

export const WORKOUT_TEMPLATES_24: ProgramWorkoutTemplate[] = [
  // --------------------------------------------------------------------------
  // WEEK 1 (PHASE 1)
  // --------------------------------------------------------------------------
  {
    workoutNumber: 1,
    week: 1,
    dayOfWeek: 'Monday',
    phase: 1,
    title: 'Chest and Back',
    splitDay: 'Upper',
    exercises: [
      { order: 'A1', name: 'Ring press-up', exerciseId: 'ex-ring-pressup', pillar: 'Horizontal Push', equipment: 'bodyweight', sets: 4, reps: '12', tempo: '3110', restSeconds: 60, defaultWeightKg: 0 },
      { order: 'A2', name: 'Hammer-grip chin-up', exerciseId: 'ex-hammer-chinup', pillar: 'Vertical Pull', equipment: 'bodyweight', sets: 4, reps: '12', tempo: '3010', restSeconds: 60, defaultWeightKg: 0 },
      { order: 'B1', name: 'Guillotine press', exerciseId: 'ex-guillotine-press', pillar: 'Horizontal Push', equipment: 'barbell', sets: 4, reps: '12', tempo: '3010', restSeconds: 60, defaultWeightKg: 60 },
      { order: 'B2', name: 'Reverse-grip bent-over row', exerciseId: 'ex-reverse-bb-row', pillar: 'Horizontal Pull', equipment: 'barbell', sets: 4, reps: '12', tempo: '2012', restSeconds: 60, defaultWeightKg: 65 },
      { order: 'C', name: 'Weighted gym ball crunch', exerciseId: 'ex-gymball-crunch', pillar: 'Squat', equipment: 'dumbbell', sets: 4, reps: '15', tempo: '2012', restSeconds: 60, defaultWeightKg: 10 },
    ],
  },
  {
    workoutNumber: 2,
    week: 1,
    dayOfWeek: 'Wednesday',
    phase: 1,
    title: 'Delts and Arms',
    splitDay: 'Upper',
    exercises: [
      { order: 'A', name: 'Seated lateral raise', exerciseId: 'ex-seated-lateral-raise', pillar: 'Vertical Push', equipment: 'dumbbell', sets: 4, reps: '15', tempo: '2010', restSeconds: 60, defaultWeightKg: 10 },
      { order: 'B', name: 'Seated barbell behind-the-neck press', exerciseId: 'ex-btn-press', pillar: 'Vertical Push', equipment: 'barbell', sets: 4, reps: '12', tempo: '3010', restSeconds: 60, defaultWeightKg: 45 },
      { order: 'C', name: 'Dumbbell upright row', exerciseId: 'ex-db-upright-row', pillar: 'Vertical Pull', equipment: 'dumbbell', sets: 4, reps: '15', tempo: '2010', restSeconds: 60, defaultWeightKg: 16 },
      { order: 'D1', name: 'Dumbbell hammer preacher curl', exerciseId: 'ex-hammer-preacher-curl', pillar: 'Horizontal Pull', equipment: 'dumbbell', sets: 4, reps: '12', tempo: '3010', restSeconds: 60, defaultWeightKg: 12 },
      { order: 'D2', name: 'Triceps dip', exerciseId: 'ex-triceps-dip', pillar: 'Horizontal Push', equipment: 'bodyweight', sets: 4, reps: '15', tempo: '4010', restSeconds: 60, defaultWeightKg: 0 },
      { order: 'E1', name: 'Incline Dumbbell Curl', exerciseId: 'ex-bicep-curl', pillar: 'Horizontal Pull', equipment: 'dumbbell', sets: 4, reps: '10', tempo: '3010', restSeconds: 45, defaultWeightKg: 12 },
      { order: 'E2', name: 'Kneeling overhead cable triceps extension', exerciseId: 'ex-kneeling-overhead-tricep-ext', pillar: 'Horizontal Push', equipment: 'cable', sets: 4, reps: '15', tempo: '3010', restSeconds: 45, defaultWeightKg: 25 },
    ],
  },
  {
    workoutNumber: 3,
    week: 1,
    dayOfWeek: 'Friday',
    phase: 1,
    title: 'Chest and Back',
    splitDay: 'Upper',
    exercises: [
      { order: 'A1', name: 'Ring press-up', exerciseId: 'ex-ring-pressup', pillar: 'Horizontal Push', equipment: 'bodyweight', sets: 4, reps: '12', tempo: '3110', restSeconds: 60, defaultWeightKg: 0 },
      { order: 'A2', name: 'Hammer-grip chin-up', exerciseId: 'ex-hammer-chinup', pillar: 'Vertical Pull', equipment: 'bodyweight', sets: 4, reps: '12', tempo: '3010', restSeconds: 60, defaultWeightKg: 0 },
      { order: 'B1', name: 'Guillotine press', exerciseId: 'ex-guillotine-press', pillar: 'Horizontal Push', equipment: 'barbell', sets: 4, reps: '12', tempo: '3010', restSeconds: 60, defaultWeightKg: 60 },
      { order: 'B2', name: 'Reverse-grip bent-over row', exerciseId: 'ex-reverse-bb-row', pillar: 'Horizontal Pull', equipment: 'barbell', sets: 4, reps: '12', tempo: '2012', restSeconds: 60, defaultWeightKg: 65 },
      { order: 'C', name: 'Weighted gym ball crunch', exerciseId: 'ex-gymball-crunch', pillar: 'Squat', equipment: 'dumbbell', sets: 4, reps: '15', tempo: '2012', restSeconds: 60, defaultWeightKg: 10 },
    ],
  },
  {
    workoutNumber: 4,
    week: 1,
    dayOfWeek: 'Saturday',
    phase: 1,
    title: 'Legs and Abs',
    splitDay: 'Legs',
    exercises: [
      { order: 'A', name: 'Squat', exerciseId: 'ex-barbell-squat', pillar: 'Squat', equipment: 'barbell', sets: 10, reps: '10', tempo: '4010', restSeconds: 90, useWarmupProtocol: true, defaultWeightKg: 85 },
      { order: 'B', name: 'Weighted gym ball crunch', exerciseId: 'ex-gymball-crunch', pillar: 'Squat', equipment: 'dumbbell', sets: 4, reps: '15', tempo: '2012', restSeconds: 60, defaultWeightKg: 10 },
      { order: 'C', name: 'Decline gym ball plank', exerciseId: 'ex-decline-gymball-plank', pillar: 'Squat', equipment: 'bodyweight', sets: 4, reps: '1', tempo: '60sec', durationSeconds: 60, restSeconds: 60, defaultWeightKg: 0 },
      { order: 'D', name: 'High-intensity interval sprints', exerciseId: 'ex-hiit-sprints', pillar: 'Squat', equipment: 'bodyweight', sets: 1, reps: '1', tempo: '15-30min', durationMinutesRange: [15, 30], restSeconds: 0, defaultWeightKg: 0 },
    ],
  },

  // --------------------------------------------------------------------------
  // WEEK 2 (PHASE 1)
  // --------------------------------------------------------------------------
  {
    workoutNumber: 5,
    week: 2,
    dayOfWeek: 'Monday',
    phase: 1,
    title: 'Delts and Arms',
    splitDay: 'Upper',
    exercises: [
      { order: 'A', name: 'Seated lateral raise', exerciseId: 'ex-seated-lateral-raise', pillar: 'Vertical Push', equipment: 'dumbbell', sets: 4, reps: '15', tempo: '2010', restSeconds: 60, defaultWeightKg: 10 },
      { order: 'B', name: 'Seated barbell behind-the-neck press', exerciseId: 'ex-btn-press', pillar: 'Vertical Push', equipment: 'barbell', sets: 4, reps: '12', tempo: '3010', restSeconds: 60, defaultWeightKg: 45 },
      { order: 'C', name: 'Dumbbell upright row', exerciseId: 'ex-db-upright-row', pillar: 'Vertical Pull', equipment: 'dumbbell', sets: 3, reps: '15', tempo: '2010', restSeconds: 60, defaultWeightKg: 16 },
      { order: 'D1', name: 'Dumbbell hammer preacher curl', exerciseId: 'ex-hammer-preacher-curl', pillar: 'Horizontal Pull', equipment: 'dumbbell', sets: 4, reps: '12', tempo: '3010', restSeconds: 60, defaultWeightKg: 12 },
      { order: 'D2', name: 'Triceps dip', exerciseId: 'ex-triceps-dip', pillar: 'Horizontal Push', equipment: 'bodyweight', sets: 4, reps: '12', tempo: '4010', restSeconds: 60, defaultWeightKg: 0 },
      { order: 'E1', name: 'Incline Dumbbell Curl', exerciseId: 'ex-bicep-curl', pillar: 'Horizontal Pull', equipment: 'dumbbell', sets: 4, reps: '10', tempo: '4010', restSeconds: 45, defaultWeightKg: 12 },
      { order: 'E2', name: 'Kneeling overhead cable triceps extension', exerciseId: 'ex-kneeling-overhead-tricep-ext', pillar: 'Horizontal Push', equipment: 'cable', sets: 4, reps: '15', tempo: '3010', restSeconds: 45, defaultWeightKg: 25 },
    ],
  },
  {
    workoutNumber: 6,
    week: 2,
    dayOfWeek: 'Wednesday',
    phase: 1,
    title: 'Chest and Back',
    splitDay: 'Upper',
    exercises: [
      { order: 'A1', name: 'Ring press-up', exerciseId: 'ex-ring-pressup', pillar: 'Horizontal Push', equipment: 'bodyweight', sets: 4, reps: '12', tempo: '3110', restSeconds: 60, defaultWeightKg: 0 },
      { order: 'A2', name: 'Hammer-grip chin-up', exerciseId: 'ex-hammer-chinup', pillar: 'Vertical Pull', equipment: 'bodyweight', sets: 4, reps: '12', tempo: '3010', restSeconds: 60, defaultWeightKg: 0 },
      { order: 'B1', name: 'Guillotine press', exerciseId: 'ex-guillotine-press', pillar: 'Horizontal Push', equipment: 'barbell', sets: 4, reps: '12', tempo: '3010', restSeconds: 60, defaultWeightKg: 62.5 },
      { order: 'B2', name: 'Reverse-grip bent-over row', exerciseId: 'ex-reverse-bb-row', pillar: 'Horizontal Pull', equipment: 'barbell', sets: 4, reps: '12', tempo: '2012', restSeconds: 60, defaultWeightKg: 67.5 },
      { order: 'C', name: 'Weighted gym ball crunch', exerciseId: 'ex-gymball-crunch', pillar: 'Squat', equipment: 'dumbbell', sets: 4, reps: '15', tempo: '2012', restSeconds: 60, defaultWeightKg: 10 },
    ],
  },
  {
    workoutNumber: 7,
    week: 2,
    dayOfWeek: 'Friday',
    phase: 1,
    title: 'Delts and Arms',
    splitDay: 'Upper',
    exercises: [
      { order: 'A', name: 'Seated lateral raise', exerciseId: 'ex-seated-lateral-raise', pillar: 'Vertical Push', equipment: 'dumbbell', sets: 4, reps: '15', tempo: '2010', restSeconds: 60, defaultWeightKg: 10 },
      { order: 'B', name: 'Seated barbell behind-the-neck press', exerciseId: 'ex-btn-press', pillar: 'Vertical Push', equipment: 'barbell', sets: 4, reps: '12', tempo: '3010', restSeconds: 60, defaultWeightKg: 45 },
      { order: 'C', name: 'Dumbbell upright row', exerciseId: 'ex-db-upright-row', pillar: 'Vertical Pull', equipment: 'dumbbell', sets: 4, reps: '15', tempo: '2010', restSeconds: 60, defaultWeightKg: 16 },
      { order: 'D1', name: 'Dumbbell hammer preacher curl', exerciseId: 'ex-hammer-preacher-curl', pillar: 'Horizontal Pull', equipment: 'dumbbell', sets: 4, reps: '12', tempo: '3010', restSeconds: 60, defaultWeightKg: 12 },
      { order: 'D2', name: 'Triceps dip', exerciseId: 'ex-triceps-dip', pillar: 'Horizontal Push', equipment: 'bodyweight', sets: 4, reps: '15', tempo: '4010', restSeconds: 60, defaultWeightKg: 0 },
      { order: 'E1', name: 'Incline Dumbbell Curl', exerciseId: 'ex-bicep-curl', pillar: 'Horizontal Pull', equipment: 'dumbbell', sets: 4, reps: '10', tempo: '3010', restSeconds: 45, defaultWeightKg: 12 },
      { order: 'E2', name: 'Kneeling overhead cable triceps extension', exerciseId: 'ex-kneeling-overhead-tricep-ext', pillar: 'Horizontal Push', equipment: 'cable', sets: 4, reps: '15', tempo: '3010', restSeconds: 45, defaultWeightKg: 25 },
    ],
  },
  {
    workoutNumber: 8,
    week: 2,
    dayOfWeek: 'Saturday',
    phase: 1,
    title: 'Legs and Abs',
    splitDay: 'Legs',
    exercises: [
      { order: 'A', name: 'Squat', exerciseId: 'ex-barbell-squat', pillar: 'Squat', equipment: 'barbell', sets: 10, reps: '9', tempo: '4010', restSeconds: 90, useWarmupProtocol: true, defaultWeightKg: 87.5 },
      { order: 'B', name: 'Weighted gym ball crunch', exerciseId: 'ex-gymball-crunch', pillar: 'Squat', equipment: 'dumbbell', sets: 4, reps: '15', tempo: '2012', restSeconds: 60, defaultWeightKg: 10 },
      { order: 'C', name: 'Decline gym ball plank', exerciseId: 'ex-decline-gymball-plank', pillar: 'Squat', equipment: 'bodyweight', sets: 4, reps: '1', tempo: '60sec', durationSeconds: 60, restSeconds: 60, defaultWeightKg: 0 },
      { order: 'D', name: 'High-intensity interval sprints', exerciseId: 'ex-hiit-sprints', pillar: 'Squat', equipment: 'bodyweight', sets: 1, reps: '1', tempo: '15-30min', durationMinutesRange: [15, 30], restSeconds: 0, defaultWeightKg: 0 },
    ],
  },

  // --------------------------------------------------------------------------
  // WEEK 3 (PHASE 2 - HIGH INTENSITY REST-PAUSE & DROP SETS)
  // --------------------------------------------------------------------------
  {
    workoutNumber: 9,
    week: 3,
    dayOfWeek: 'Monday',
    phase: 2,
    title: 'Chest and Back',
    splitDay: 'Upper',
    exercises: [
      { order: 'A1', name: 'Ring press-up', exerciseId: 'ex-ring-pressup', pillar: 'Horizontal Push', equipment: 'bodyweight', sets: 2, reps: '12', tempo: '3110', restSeconds: 60, intensityProtocol: INTENSITY_PROTOCOLS.double_rest_pause, defaultWeightKg: 0 },
      { order: 'A2', name: 'Hammer-grip chin-up', exerciseId: 'ex-hammer-chinup', pillar: 'Vertical Pull', equipment: 'bodyweight', sets: 2, reps: '12', tempo: '3010', restSeconds: 60, intensityProtocol: INTENSITY_PROTOCOLS.double_rest_pause, defaultWeightKg: 0 },
      { order: 'B1', name: 'Guillotine press', exerciseId: 'ex-guillotine-press', pillar: 'Horizontal Push', equipment: 'barbell', sets: 2, reps: '12', tempo: '3010', restSeconds: 60, intensityProtocol: INTENSITY_PROTOCOLS.triple_drop_set, defaultWeightKg: 65 },
      { order: 'B2', name: 'Reverse-grip bent-over row', exerciseId: 'ex-reverse-bb-row', pillar: 'Horizontal Pull', equipment: 'barbell', sets: 2, reps: '12', tempo: '2012', restSeconds: 60, intensityProtocol: INTENSITY_PROTOCOLS.triple_drop_set, defaultWeightKg: 70 },
      { order: 'C', name: 'Weighted gym ball crunch', exerciseId: 'ex-gymball-crunch', pillar: 'Squat', equipment: 'dumbbell', sets: 3, reps: 'F*', tempo: '2012', restSeconds: 60, intensityProtocol: INTENSITY_PROTOCOLS.form_failure, defaultWeightKg: 12 },
    ],
  },
  {
    workoutNumber: 10,
    week: 3,
    dayOfWeek: 'Wednesday',
    phase: 2,
    title: 'Delts and Arms',
    splitDay: 'Upper',
    exercises: [
      { order: 'A', name: 'Seated lateral raise', exerciseId: 'ex-seated-lateral-raise', pillar: 'Vertical Push', equipment: 'dumbbell', sets: 2, reps: '12/8', tempo: '2010', restSeconds: 60, intensityProtocol: INTENSITY_PROTOCOLS.delts_12_8_double_drop, defaultWeightKg: 12 },
      { order: 'B', name: 'Seated barbell behind-the-neck press', exerciseId: 'ex-btn-press', pillar: 'Vertical Push', equipment: 'barbell', sets: 2, reps: '12', tempo: '3010', restSeconds: 60, intensityProtocol: INTENSITY_PROTOCOLS.double_rest_pause, defaultWeightKg: 47.5 },
      { order: 'C', name: 'Dumbbell upright row', exerciseId: 'ex-db-upright-row', pillar: 'Vertical Pull', equipment: 'dumbbell', sets: 2, reps: '12', tempo: '2010', restSeconds: 60, intensityProtocol: INTENSITY_PROTOCOLS.triple_drop_set, defaultWeightKg: 18 },
      { order: 'D1', name: 'Dumbbell hammer preacher curl', exerciseId: 'ex-hammer-preacher-curl', pillar: 'Horizontal Pull', equipment: 'dumbbell', sets: 2, reps: '12', tempo: '3010', restSeconds: 60, intensityProtocol: INTENSITY_PROTOCOLS.biceps_preacher_finisher, defaultWeightKg: 14 },
      { order: 'D2', name: 'Triceps dip', exerciseId: 'ex-triceps-dip', pillar: 'Horizontal Push', equipment: 'bodyweight', sets: 2, reps: '12', tempo: '4010', restSeconds: 60, intensityProtocol: INTENSITY_PROTOCOLS.triple_rest_pause, defaultWeightKg: 0 },
      { order: 'E1', name: 'Incline Dumbbell Curl', exerciseId: 'ex-bicep-curl', pillar: 'Horizontal Pull', equipment: 'dumbbell', sets: 2, reps: '10', tempo: '4010', restSeconds: 45, intensityProtocol: INTENSITY_PROTOCOLS.biceps_hammer_finisher, defaultWeightKg: 14 },
      { order: 'E2', name: 'Kneeling overhead cable triceps extension', exerciseId: 'ex-kneeling-overhead-tricep-ext', pillar: 'Horizontal Push', equipment: 'cable', sets: 2, reps: '12', tempo: '3010', restSeconds: 45, intensityProtocol: INTENSITY_PROTOCOLS.triple_drop_set, defaultWeightKg: 27.5 },
    ],
  },
  {
    workoutNumber: 11,
    week: 3,
    dayOfWeek: 'Friday',
    phase: 2,
    title: 'Chest and Back',
    splitDay: 'Upper',
    exercises: [
      { order: 'A1', name: 'Ring press-up', exerciseId: 'ex-ring-pressup', pillar: 'Horizontal Push', equipment: 'bodyweight', sets: 2, reps: '12', tempo: '3110', restSeconds: 60, intensityProtocol: INTENSITY_PROTOCOLS.double_rest_pause, defaultWeightKg: 0 },
      { order: 'A2', name: 'Hammer-grip chin-up', exerciseId: 'ex-hammer-chinup', pillar: 'Vertical Pull', equipment: 'bodyweight', sets: 2, reps: '12', tempo: '3010', restSeconds: 60, intensityProtocol: INTENSITY_PROTOCOLS.double_rest_pause, defaultWeightKg: 0 },
      { order: 'B1', name: 'Guillotine press', exerciseId: 'ex-guillotine-press', pillar: 'Horizontal Push', equipment: 'barbell', sets: 2, reps: '12', tempo: '3010', restSeconds: 60, intensityProtocol: INTENSITY_PROTOCOLS.triple_drop_set, defaultWeightKg: 65 },
      { order: 'B2', name: 'Reverse-grip bent-over row', exerciseId: 'ex-reverse-bb-row', pillar: 'Horizontal Pull', equipment: 'barbell', sets: 2, reps: '12', tempo: '2012', restSeconds: 60, intensityProtocol: INTENSITY_PROTOCOLS.triple_drop_set, defaultWeightKg: 70 },
      { order: 'C', name: 'Weighted gym ball crunch', exerciseId: 'ex-gymball-crunch', pillar: 'Squat', equipment: 'dumbbell', sets: 3, reps: 'F*', tempo: '2012', restSeconds: 60, intensityProtocol: INTENSITY_PROTOCOLS.form_failure, defaultWeightKg: 12 },
    ],
  },
  {
    workoutNumber: 12,
    week: 3,
    dayOfWeek: 'Saturday',
    phase: 2,
    title: 'Legs and Abs',
    splitDay: 'Legs',
    exercises: [
      { order: 'A', name: 'Squat', exerciseId: 'ex-barbell-squat', pillar: 'Squat', equipment: 'barbell', sets: 10, reps: '8', tempo: '4010', restSeconds: 90, useWarmupProtocol: true, defaultWeightKg: 90 },
      { order: 'B', name: 'Weighted gym ball crunch', exerciseId: 'ex-gymball-crunch', pillar: 'Squat', equipment: 'dumbbell', sets: 3, reps: 'F*', tempo: '2012', restSeconds: 60, intensityProtocol: INTENSITY_PROTOCOLS.form_failure, defaultWeightKg: 12 },
      { order: 'C', name: 'Decline gym ball plank', exerciseId: 'ex-decline-gymball-plank', pillar: 'Squat', equipment: 'bodyweight', sets: 3, reps: '1', tempo: '60sec', durationSeconds: 60, restSeconds: 60, defaultWeightKg: 0 },
      { order: 'D', name: 'High-intensity interval sprints', exerciseId: 'ex-hiit-sprints', pillar: 'Squat', equipment: 'bodyweight', sets: 1, reps: '1', tempo: '15-30min', durationMinutesRange: [15, 30], restSeconds: 0, defaultWeightKg: 0 },
    ],
  },

  // --------------------------------------------------------------------------
  // WEEK 4 (PHASE 2)
  // --------------------------------------------------------------------------
  {
    workoutNumber: 13,
    week: 4,
    dayOfWeek: 'Monday',
    phase: 2,
    title: 'Delts and Arms',
    splitDay: 'Upper',
    exercises: [
      { order: 'A', name: 'Seated lateral raise', exerciseId: 'ex-seated-lateral-raise', pillar: 'Vertical Push', equipment: 'dumbbell', sets: 2, reps: '12', tempo: '2010', restSeconds: 60, intensityProtocol: INTENSITY_PROTOCOLS.delts_triple_drop_iso_laterals, defaultWeightKg: 12 },
      { order: 'B', name: 'Seated barbell behind-the-neck press', exerciseId: 'ex-btn-press', pillar: 'Vertical Push', equipment: 'barbell', sets: 2, reps: '12/6', tempo: '3010', restSeconds: 60, intensityProtocol: INTENSITY_PROTOCOLS.delts_12_6_partials_drop, defaultWeightKg: 50 },
      { order: 'C', name: 'Dumbbell upright row', exerciseId: 'ex-db-upright-row', pillar: 'Vertical Pull', equipment: 'dumbbell', sets: 2, reps: '12', tempo: '2010', restSeconds: 60, intensityProtocol: INTENSITY_PROTOCOLS.triple_drop_set, defaultWeightKg: 18 },
      { order: 'D1', name: 'Dumbbell hammer preacher curl', exerciseId: 'ex-hammer-preacher-curl', pillar: 'Horizontal Pull', equipment: 'dumbbell', sets: 2, reps: '12', tempo: '3010', restSeconds: 60, intensityProtocol: INTENSITY_PROTOCOLS.biceps_preacher_finisher, defaultWeightKg: 14 },
      { order: 'D2', name: 'Triceps dip', exerciseId: 'ex-triceps-dip', pillar: 'Horizontal Push', equipment: 'bodyweight', sets: 2, reps: '12', tempo: '4010', restSeconds: 60, intensityProtocol: INTENSITY_PROTOCOLS.triple_rest_pause, defaultWeightKg: 0 },
      { order: 'E1', name: 'Incline Dumbbell Curl', exerciseId: 'ex-bicep-curl', pillar: 'Horizontal Pull', equipment: 'dumbbell', sets: 2, reps: '10', tempo: '4010', restSeconds: 45, intensityProtocol: INTENSITY_PROTOCOLS.biceps_hammer_finisher, defaultWeightKg: 14 },
      { order: 'E2', name: 'Kneeling overhead cable triceps extension', exerciseId: 'ex-kneeling-overhead-tricep-ext', pillar: 'Horizontal Push', equipment: 'cable', sets: 2, reps: '12', tempo: '3010', restSeconds: 45, intensityProtocol: INTENSITY_PROTOCOLS.triple_drop_set, defaultWeightKg: 30 },
    ],
  },
  {
    workoutNumber: 14,
    week: 4,
    dayOfWeek: 'Wednesday',
    phase: 2,
    title: 'Chest and Back',
    splitDay: 'Upper',
    exercises: [
      { order: 'A1', name: 'Ring press-up', exerciseId: 'ex-ring-pressup', pillar: 'Horizontal Push', equipment: 'bodyweight', sets: 2, reps: '12', tempo: '3110', restSeconds: 60, intensityProtocol: INTENSITY_PROTOCOLS.triple_rest_pause, defaultWeightKg: 0 },
      { order: 'A2', name: 'Hammer-grip chin-up', exerciseId: 'ex-hammer-chinup', pillar: 'Vertical Pull', equipment: 'bodyweight', sets: 2, reps: '12', tempo: '3010', restSeconds: 60, intensityProtocol: INTENSITY_PROTOCOLS.triple_rest_pause, defaultWeightKg: 0 },
      { order: 'B1', name: 'Guillotine press', exerciseId: 'ex-guillotine-press', pillar: 'Horizontal Push', equipment: 'barbell', sets: 2, reps: '12', tempo: '3010', restSeconds: 60, intensityProtocol: INTENSITY_PROTOCOLS.triple_drop_set, defaultWeightKg: 67.5 },
      { order: 'B2', name: 'Reverse-grip bent-over row', exerciseId: 'ex-reverse-bb-row', pillar: 'Horizontal Pull', equipment: 'barbell', sets: 2, reps: '12', tempo: '2012', restSeconds: 60, intensityProtocol: INTENSITY_PROTOCOLS.triple_drop_set, defaultWeightKg: 72.5 },
      { order: 'C', name: 'Weighted gym ball crunch', exerciseId: 'ex-gymball-crunch', pillar: 'Squat', equipment: 'dumbbell', sets: 3, reps: 'F*', tempo: '2012', restSeconds: 60, intensityProtocol: INTENSITY_PROTOCOLS.form_failure, defaultWeightKg: 14 },
    ],
  },
  {
    workoutNumber: 15,
    week: 4,
    dayOfWeek: 'Friday',
    phase: 2,
    title: 'Delts and Arms',
    splitDay: 'Upper',
    exercises: [
      { order: 'A', name: 'Seated lateral raise', exerciseId: 'ex-seated-lateral-raise', pillar: 'Vertical Push', equipment: 'dumbbell', sets: 2, reps: '12', tempo: '2010', restSeconds: 60, intensityProtocol: INTENSITY_PROTOCOLS.delts_triple_drop_iso_laterals, defaultWeightKg: 12 },
      { order: 'B', name: 'Seated barbell behind-the-neck press', exerciseId: 'ex-btn-press', pillar: 'Vertical Push', equipment: 'barbell', sets: 2, reps: '12/6', tempo: '3010', restSeconds: 60, intensityProtocol: INTENSITY_PROTOCOLS.delts_12_6_partials_drop, defaultWeightKg: 50 },
      { order: 'C', name: 'Dumbbell upright row', exerciseId: 'ex-db-upright-row', pillar: 'Vertical Pull', equipment: 'dumbbell', sets: 2, reps: '12', tempo: '2010', restSeconds: 60, intensityProtocol: INTENSITY_PROTOCOLS.triple_drop_set, defaultWeightKg: 18 },
      { order: 'D1', name: 'Dumbbell hammer preacher curl', exerciseId: 'ex-hammer-preacher-curl', pillar: 'Horizontal Pull', equipment: 'dumbbell', sets: 2, reps: '12', tempo: '3010', restSeconds: 60, intensityProtocol: INTENSITY_PROTOCOLS.biceps_preacher_finisher, defaultWeightKg: 14 },
      { order: 'D2', name: 'Triceps dip', exerciseId: 'ex-triceps-dip', pillar: 'Horizontal Push', equipment: 'bodyweight', sets: 2, reps: '12', tempo: '4010', restSeconds: 60, intensityProtocol: INTENSITY_PROTOCOLS.triple_rest_pause, defaultWeightKg: 0 },
      { order: 'E1', name: 'Incline Dumbbell Curl', exerciseId: 'ex-bicep-curl', pillar: 'Horizontal Pull', equipment: 'dumbbell', sets: 2, reps: '10', tempo: '4010', restSeconds: 45, intensityProtocol: INTENSITY_PROTOCOLS.biceps_hammer_finisher, defaultWeightKg: 14 },
      { order: 'E2', name: 'Kneeling overhead cable triceps extension', exerciseId: 'ex-kneeling-overhead-tricep-ext', pillar: 'Horizontal Push', equipment: 'cable', sets: 2, reps: '12', tempo: '3010', restSeconds: 45, intensityProtocol: INTENSITY_PROTOCOLS.triple_drop_set, defaultWeightKg: 30 },
    ],
  },
  {
    workoutNumber: 16,
    week: 4,
    dayOfWeek: 'Saturday',
    phase: 2,
    title: 'Legs and Abs',
    splitDay: 'Legs',
    exercises: [
      { order: 'A', name: 'Squat', exerciseId: 'ex-barbell-squat', pillar: 'Squat', equipment: 'barbell', sets: 10, reps: '8', tempo: '4010', restSeconds: 90, useWarmupProtocol: true, defaultWeightKg: 92.5 },
      { order: 'B', name: 'Weighted gym ball crunch', exerciseId: 'ex-gymball-crunch', pillar: 'Squat', equipment: 'dumbbell', sets: 3, reps: 'F*', tempo: '2012', restSeconds: 60, intensityProtocol: INTENSITY_PROTOCOLS.form_failure, defaultWeightKg: 14 },
      { order: 'C', name: 'Decline gym ball plank', exerciseId: 'ex-decline-gymball-plank', pillar: 'Squat', equipment: 'bodyweight', sets: 3, reps: '1', tempo: '60sec', durationSeconds: 60, restSeconds: 60, defaultWeightKg: 0 },
      { order: 'D', name: 'High-intensity interval sprints', exerciseId: 'ex-hiit-sprints', pillar: 'Squat', equipment: 'bodyweight', sets: 1, reps: '1', tempo: '15-30min', durationMinutesRange: [15, 30], restSeconds: 0, defaultWeightKg: 0 },
    ],
  },

  // --------------------------------------------------------------------------
  // WEEK 5 (PHASE 3 - GIANT SETS & TRI-SETS)
  // --------------------------------------------------------------------------
  {
    workoutNumber: 17,
    week: 5,
    dayOfWeek: 'Monday',
    phase: 3,
    title: 'Chest and Back (Giant Sets)',
    splitDay: 'Upper',
    exercises: [
      { order: 'A1', name: 'Ring press-up', exerciseId: 'ex-ring-pressup', pillar: 'Horizontal Push', equipment: 'bodyweight', sets: 3, reps: '10', tempo: '3110', restSeconds: 0, defaultWeightKg: 0 },
      { order: 'A2', name: 'Hammer-grip chin-up', exerciseId: 'ex-hammer-chinup', pillar: 'Vertical Pull', equipment: 'bodyweight', sets: 3, reps: '10', tempo: '3010', restSeconds: 0, defaultWeightKg: 0 },
      { order: 'A3', name: 'Guillotine press', exerciseId: 'ex-guillotine-press', pillar: 'Horizontal Push', equipment: 'barbell', sets: 3, reps: '10', tempo: '3010', restSeconds: 0, defaultWeightKg: 62.5 },
      { order: 'A4', name: 'Reverse-grip bent-over row', exerciseId: 'ex-reverse-bb-row', pillar: 'Horizontal Pull', equipment: 'barbell', sets: 3, reps: '10', tempo: '2012', restSeconds: 90, defaultWeightKg: 67.5 },
      { order: 'B', name: 'Weighted gym ball crunch', exerciseId: 'ex-gymball-crunch', pillar: 'Squat', equipment: 'dumbbell', sets: 3, reps: '15', tempo: '2012', restSeconds: 60, intensityProtocol: INTENSITY_PROTOCOLS.form_failure, defaultWeightKg: 14 },
    ],
  },
  {
    workoutNumber: 18,
    week: 5,
    dayOfWeek: 'Wednesday',
    phase: 3,
    title: 'Delts and Arms (Tri-Sets)',
    splitDay: 'Upper',
    exercises: [
      { order: 'A1', name: 'Seated lateral raise', exerciseId: 'ex-seated-lateral-raise', pillar: 'Vertical Push', equipment: 'dumbbell', sets: 3, reps: '12', tempo: '2010', restSeconds: 0, defaultWeightKg: 10 },
      { order: 'A2', name: 'Seated barbell behind-the-neck press', exerciseId: 'ex-btn-press', pillar: 'Vertical Push', equipment: 'barbell', sets: 3, reps: '10', tempo: '3010', restSeconds: 0, defaultWeightKg: 45 },
      { order: 'A3', name: 'Dumbbell upright row', exerciseId: 'ex-db-upright-row', pillar: 'Vertical Pull', equipment: 'dumbbell', sets: 3, reps: '12', tempo: '2010', restSeconds: 90, defaultWeightKg: 16 },
      { order: 'B1', name: 'Dumbbell hammer preacher curl', exerciseId: 'ex-hammer-preacher-curl', pillar: 'Horizontal Pull', equipment: 'dumbbell', sets: 3, reps: '10', tempo: '3010', restSeconds: 0, defaultWeightKg: 12 },
      { order: 'B2', name: 'Triceps dip', exerciseId: 'ex-triceps-dip', pillar: 'Horizontal Push', equipment: 'bodyweight', sets: 3, reps: '12', tempo: '4010', restSeconds: 0, defaultWeightKg: 0 },
      { order: 'B3', name: 'Kneeling overhead cable triceps extension', exerciseId: 'ex-kneeling-overhead-tricep-ext', pillar: 'Horizontal Push', equipment: 'cable', sets: 3, reps: '12', tempo: '3010', restSeconds: 90, defaultWeightKg: 25 },
      { order: 'C', name: 'Incline Dumbbell Curl', exerciseId: 'ex-bicep-curl', pillar: 'Horizontal Pull', equipment: 'dumbbell', sets: 3, reps: '10', tempo: '4010', restSeconds: 60, intensityProtocol: INTENSITY_PROTOCOLS.form_failure, defaultWeightKg: 12 },
    ],
  },
  {
    workoutNumber: 19,
    week: 5,
    dayOfWeek: 'Friday',
    phase: 3,
    title: 'Chest and Back (Giant Sets)',
    splitDay: 'Upper',
    exercises: [
      { order: 'A1', name: 'Ring press-up', exerciseId: 'ex-ring-pressup', pillar: 'Horizontal Push', equipment: 'bodyweight', sets: 3, reps: '10', tempo: '3110', restSeconds: 0, defaultWeightKg: 0 },
      { order: 'A2', name: 'Hammer-grip chin-up', exerciseId: 'ex-hammer-chinup', pillar: 'Vertical Pull', equipment: 'bodyweight', sets: 3, reps: '10', tempo: '3010', restSeconds: 0, defaultWeightKg: 0 },
      { order: 'A3', name: 'Guillotine press', exerciseId: 'ex-guillotine-press', pillar: 'Horizontal Push', equipment: 'barbell', sets: 3, reps: '10', tempo: '3010', restSeconds: 0, defaultWeightKg: 62.5 },
      { order: 'A4', name: 'Reverse-grip bent-over row', exerciseId: 'ex-reverse-bb-row', pillar: 'Horizontal Pull', equipment: 'barbell', sets: 3, reps: '10', tempo: '2012', restSeconds: 90, defaultWeightKg: 67.5 },
      { order: 'B', name: 'Weighted gym ball crunch', exerciseId: 'ex-gymball-crunch', pillar: 'Squat', equipment: 'dumbbell', sets: 3, reps: '15', tempo: '2012', restSeconds: 60, intensityProtocol: INTENSITY_PROTOCOLS.form_failure, defaultWeightKg: 14 },
    ],
  },
  {
    workoutNumber: 20,
    week: 5,
    dayOfWeek: 'Saturday',
    phase: 3,
    title: 'Legs and Abs',
    splitDay: 'Legs',
    exercises: [
      { order: 'A', name: 'Squat', exerciseId: 'ex-barbell-squat', pillar: 'Squat', equipment: 'barbell', sets: 10, reps: '6', tempo: '4010', restSeconds: 90, useWarmupProtocol: true, defaultWeightKg: 97.5 },
      { order: 'B', name: 'Weighted gym ball crunch', exerciseId: 'ex-gymball-crunch', pillar: 'Squat', equipment: 'dumbbell', sets: 3, reps: '15', tempo: '2012', restSeconds: 60, defaultWeightKg: 14 },
      { order: 'C', name: 'Decline gym ball plank', exerciseId: 'ex-decline-gymball-plank', pillar: 'Squat', equipment: 'bodyweight', sets: 3, reps: '1', tempo: '60sec', durationSeconds: 60, restSeconds: 60, defaultWeightKg: 0 },
      { order: 'D', name: 'High-intensity interval sprints', exerciseId: 'ex-hiit-sprints', pillar: 'Squat', equipment: 'bodyweight', sets: 1, reps: '1', tempo: '15-30min', durationMinutesRange: [15, 30], restSeconds: 0, defaultWeightKg: 0 },
    ],
  },

  // --------------------------------------------------------------------------
  // WEEK 6 (PHASE 3)
  // --------------------------------------------------------------------------
  {
    workoutNumber: 21,
    week: 6,
    dayOfWeek: 'Monday',
    phase: 3,
    title: 'Delts and Arms (Tri-Sets)',
    splitDay: 'Upper',
    exercises: [
      { order: 'A1', name: 'Seated lateral raise', exerciseId: 'ex-seated-lateral-raise', pillar: 'Vertical Push', equipment: 'dumbbell', sets: 3, reps: '12', tempo: '2010', restSeconds: 0, defaultWeightKg: 11 },
      { order: 'A2', name: 'Seated barbell behind-the-neck press', exerciseId: 'ex-btn-press', pillar: 'Vertical Push', equipment: 'barbell', sets: 3, reps: '10', tempo: '3010', restSeconds: 0, defaultWeightKg: 47.5 },
      { order: 'A3', name: 'Dumbbell upright row', exerciseId: 'ex-db-upright-row', pillar: 'Vertical Pull', equipment: 'dumbbell', sets: 3, reps: '12', tempo: '2010', restSeconds: 90, defaultWeightKg: 17 },
      { order: 'B1', name: 'Dumbbell hammer preacher curl', exerciseId: 'ex-hammer-preacher-curl', pillar: 'Horizontal Pull', equipment: 'dumbbell', sets: 3, reps: '10', tempo: '3010', restSeconds: 0, defaultWeightKg: 13 },
      { order: 'B2', name: 'Triceps dip', exerciseId: 'ex-triceps-dip', pillar: 'Horizontal Push', equipment: 'bodyweight', sets: 3, reps: '12', tempo: '4010', restSeconds: 0, defaultWeightKg: 0 },
      { order: 'B3', name: 'Kneeling overhead cable triceps extension', exerciseId: 'ex-kneeling-overhead-tricep-ext', pillar: 'Horizontal Push', equipment: 'cable', sets: 3, reps: '12', tempo: '3010', restSeconds: 90, defaultWeightKg: 27.5 },
      { order: 'C', name: 'Incline Dumbbell Curl', exerciseId: 'ex-bicep-curl', pillar: 'Horizontal Pull', equipment: 'dumbbell', sets: 3, reps: '10', tempo: '4010', restSeconds: 60, intensityProtocol: INTENSITY_PROTOCOLS.form_failure, defaultWeightKg: 13 },
    ],
  },
  {
    workoutNumber: 22,
    week: 6,
    dayOfWeek: 'Wednesday',
    phase: 3,
    title: 'Chest and Back (Giant Sets)',
    splitDay: 'Upper',
    exercises: [
      { order: 'A1', name: 'Ring press-up', exerciseId: 'ex-ring-pressup', pillar: 'Horizontal Push', equipment: 'bodyweight', sets: 3, reps: '10', tempo: '3110', restSeconds: 0, defaultWeightKg: 0 },
      { order: 'A2', name: 'Hammer-grip chin-up', exerciseId: 'ex-hammer-chinup', pillar: 'Vertical Pull', equipment: 'bodyweight', sets: 3, reps: '10', tempo: '3010', restSeconds: 0, defaultWeightKg: 0 },
      { order: 'A3', name: 'Guillotine press', exerciseId: 'ex-guillotine-press', pillar: 'Horizontal Push', equipment: 'barbell', sets: 3, reps: '10', tempo: '3010', restSeconds: 0, defaultWeightKg: 65 },
      { order: 'A4', name: 'Reverse-grip bent-over row', exerciseId: 'ex-reverse-bb-row', pillar: 'Horizontal Pull', equipment: 'barbell', sets: 3, reps: '10', tempo: '2012', restSeconds: 90, defaultWeightKg: 70 },
      { order: 'B', name: 'Weighted gym ball crunch', exerciseId: 'ex-gymball-crunch', pillar: 'Squat', equipment: 'dumbbell', sets: 3, reps: '15', tempo: '2012', restSeconds: 60, intensityProtocol: INTENSITY_PROTOCOLS.form_failure, defaultWeightKg: 15 },
    ],
  },
  {
    workoutNumber: 23,
    week: 6,
    dayOfWeek: 'Friday',
    phase: 3,
    title: 'Delts and Arms (Tri-Sets)',
    splitDay: 'Upper',
    exercises: [
      { order: 'A1', name: 'Seated lateral raise', exerciseId: 'ex-seated-lateral-raise', pillar: 'Vertical Push', equipment: 'dumbbell', sets: 3, reps: '12', tempo: '2010', restSeconds: 0, defaultWeightKg: 11 },
      { order: 'A2', name: 'Seated barbell behind-the-neck press', exerciseId: 'ex-btn-press', pillar: 'Vertical Push', equipment: 'barbell', sets: 3, reps: '10', tempo: '3010', restSeconds: 0, defaultWeightKg: 47.5 },
      { order: 'A3', name: 'Dumbbell upright row', exerciseId: 'ex-db-upright-row', pillar: 'Vertical Pull', equipment: 'dumbbell', sets: 3, reps: '12', tempo: '2010', restSeconds: 90, defaultWeightKg: 17 },
      { order: 'B1', name: 'Dumbbell hammer preacher curl', exerciseId: 'ex-hammer-preacher-curl', pillar: 'Horizontal Pull', equipment: 'dumbbell', sets: 3, reps: '10', tempo: '3010', restSeconds: 0, defaultWeightKg: 13 },
      { order: 'B2', name: 'Triceps dip', exerciseId: 'ex-triceps-dip', pillar: 'Horizontal Push', equipment: 'bodyweight', sets: 3, reps: '12', tempo: '4010', restSeconds: 0, defaultWeightKg: 0 },
      { order: 'B3', name: 'Kneeling overhead cable triceps extension', exerciseId: 'ex-kneeling-overhead-tricep-ext', pillar: 'Horizontal Push', equipment: 'cable', sets: 3, reps: '12', tempo: '3010', restSeconds: 90, defaultWeightKg: 27.5 },
      { order: 'C', name: 'Incline Dumbbell Curl', exerciseId: 'ex-bicep-curl', pillar: 'Horizontal Pull', equipment: 'dumbbell', sets: 3, reps: '10', tempo: '4010', restSeconds: 60, intensityProtocol: INTENSITY_PROTOCOLS.form_failure, defaultWeightKg: 13 },
    ],
  },
  {
    workoutNumber: 24,
    week: 6,
    dayOfWeek: 'Saturday',
    phase: 3,
    title: 'Legs and Abs',
    splitDay: 'Legs',
    exercises: [
      { order: 'A', name: 'Squat', exerciseId: 'ex-barbell-squat', pillar: 'Squat', equipment: 'barbell', sets: 10, reps: '6', tempo: '4010', restSeconds: 90, useWarmupProtocol: true, defaultWeightKg: 100 },
      { order: 'B', name: 'Weighted gym ball crunch', exerciseId: 'ex-gymball-crunch', pillar: 'Squat', equipment: 'dumbbell', sets: 3, reps: '15', tempo: '2012', restSeconds: 60, defaultWeightKg: 15 },
      { order: 'C', name: 'Decline gym ball plank', exerciseId: 'ex-decline-gymball-plank', pillar: 'Squat', equipment: 'bodyweight', sets: 3, reps: '1', tempo: '60sec', durationSeconds: 60, restSeconds: 60, defaultWeightKg: 0 },
      { order: 'D', name: 'High-intensity interval sprints', exerciseId: 'ex-hiit-sprints', pillar: 'Squat', equipment: 'bodyweight', sets: 1, reps: '1', tempo: '15-30min', durationMinutesRange: [15, 30], restSeconds: 0, defaultWeightKg: 0 },
    ],
  },
];

export const EXERCISE_NOTES_MAP: Record<string, string[]> = {
  'Ring press-up': [
    'Assume a press-up position with toes on the floor and holding a gymnastic ring in each hand.',
    'Keeping your core braced and shoulders engaged, lower your chest down between the rings.',
    'Press forcefully back to the starting lockout, stabilizing the rings throughout.',
  ],
  'Hammer-grip chin-up': [
    'Grip parallel handles with palms facing each other (neutral hammer grip).',
    'Start from a full dead hang, pull your shoulder blades back and down, and pull until your chin clears the bar.',
    'Lower under strict 3010 tempo to a complete hang before initiating the next rep.',
  ],
  'Guillotine press': [
    'Lie flat on the bench with feet planted under knees and upper back firmly braced.',
    'Take a shoulder-width overhand grip and unrack the barbell under complete control.',
    'Lower the bar slowly toward your clavicle/neck area with elbows flared at ~90 degrees.',
    'Push through your chest back up to the start.',
  ],
  'Reverse-grip bent-over row': [
    'Bend forward at the hips to about 45 degrees with a flat back, holding the barbell with an underhand grip.',
    'Pull the bar smoothly back toward your lower sternum/umbilicus, driving elbows behind your torso.',
    'Pause for 2 seconds at peak contraction before lowering under control.',
  ],
  'Weighted gym ball crunch': [
    'Lie back on an exercise ball with lower back supported and feet planted firmly on the floor.',
    'Hold a dumbbell or plate against your chest.',
    'Contract your abdominals to curl your ribcage toward your pelvis, pausing at the top.',
  ],
  'Seated lateral raise': [
    'Sit on the edge of a bench with dumbbells held at your sides.',
    'Lead with your elbows and raise the weights out to shoulder level without swinging.',
    'Lower under control for 2 seconds to maintain constant lateral delt tension.',
  ],
  'Seated barbell behind-the-neck press': [
    'Sit tall with core engaged and grip the barbell slightly wider than shoulder width.',
    'Lower the bar with strict control just behind the crown of your head to upper-ear level.',
    'Press smoothly back up to lockout overhead.',
  ],
  'Dumbbell upright row': [
    'Hold dumbbells in front of thighs with palms facing you.',
    'Pull the dumbbells vertically up towards your mid-chest, leading with your elbows high and wide.',
    'Lower under control without leaning backward.',
  ],
  'Dumbbell hammer preacher curl': [
    'Rest your upper arms flat against the preacher bench pad, holding dumbbells with a neutral hammer grip.',
    'Curl the weights upward while keeping your elbows stationary on the pad.',
    'Lower slowly under 3010 tempo to a full stretch at the bottom.',
  ],
  'Triceps dip': [
    'Grip parallel dip bars with arms locked and body upright to emphasize the triceps.',
    'Lower your body for 4 seconds until your elbows reach 90 degrees.',
    'Press forcefully through palms to return to full lockout.',
  ],
  'Incline dumbbell biceps curl': [
    'Lie back on an incline bench set to 45–60 degrees with arms hanging straight down.',
    'Curl the dumbbells with palms supinating outward at the top for maximum biceps peak.',
    'Lower slowly under strict control to feel the deep stretch at the bottom.',
  ],
  'Kneeling overhead cable triceps extension': [
    'Kneel facing away from a high pulley holding a rope attachment behind your head.',
    'Keep your upper arms stationary beside your ears and extend your forearms forward.',
    'Squeeze your triceps at the top, then lower slowly into the stretch.',
  ],
  Squat: [
    'Set feet shoulder-width apart with toes flared slightly out and barbell across upper traps.',
    'Breathe in, brace your whole core, and lower for a slow count of 4.',
    'Reach parallel or below, drive feet hard through the floor, and return to standing.',
  ],
  'Decline gym ball plank': [
    'Place your shins and feet on an exercise ball with forearms on the floor in plank position.',
    'Brace your core, glutes, and shoulders to maintain a straight line from heels to crown.',
    'Hold for the target duration without letting your lower back sag.',
  ],
  'High-intensity interval sprints': [
    'Perform high-intensity interval bursts (e.g., 20s sprint / 40s walk on treadmill or track).',
    'Preserves lean muscle mass while driving high metabolic rate and cardiovascular capacity.',
  ],
};

/**
 * Calculates the 5-step warmup ramp from a target working weight.
 */
export function calculate5StepWarmupRamp(targetWorkingWeightKg: number) {
  const roundTo2_5 = (val: number) => Math.max(20, Math.round(val / 2.5) * 2.5);
  return WARMUP_PROTOCOL.sets.map((step) => {
    const rawWeight = targetWorkingWeightKg * (step.percentageOfWorkWeight / 100);
    const calculatedWeight = roundTo2_5(rawWeight);
    return {
      setNumber: step.setNumber,
      reps: step.reps,
      percentage: step.percentageOfWorkWeight,
      targetWeightKg: calculatedWeight,
      restMin: step.restSecondsMin,
      restMax: step.restSecondsMax,
      restLabel: step.restLabel,
    };
  });
}

/**
 * A 6-week plan: its workouts, its three phases and how hard each phase is.
 * The muscle plan is fixed; the starter plan's workouts are written for the athlete's goal.
 */
export interface TrainingPlan {
  id: PlanId;
  /** Shown as the page title, e.g. "6-Week Muscle Plan". */
  name: string;
  workoutsPerWeek: number;
  templates: ProgramWorkoutTemplate[];
  phases: ProgramPhaseMeta[];
  /** Reps in reserve to aim for on a working set in this phase. */
  targetRirForPhase: (phase: number) => number;
  /** Week-by-week reps in reserve (last set, and the most on any set) for plans built on the shared block. */
  blockRirForWeek?: (week: number) => { finalRir: number; maxRir: number };
  /** True when the plan's weeks follow the shared training block (periodization.ts BLOCK_WEEKS). */
  followsBlock?: boolean;
  /**
   * Muscles this plan deliberately trains little or not at all, with the reason. Weekly-volume
   * screens say so instead of flagging them, and suite 85 accepts them.
   */
  volumeNotes?: { muscles: string[]; note: string };
}

/**
 * Hydrates a WorkoutSession from one of a plan's workout templates.
 * Reps written as a range ("8-12") give the double-progression range; loaded exercises without a
 * template weight start at 0 and get the athlete's own starting weight when the session is prepared.
 */
export function generatePlanWorkout(plan: TrainingPlan, workoutNumber: number): WorkoutSession {
  const written = plan.templates.find((w) => w.workoutNumber === workoutNumber) || plan.templates[0];
  // Primary lifts before secondary ones, whatever order the template was written in (exerciseOrder.ts). Ordered
  // before the sessions are built, so superset rests follow the new neighbours.
  const tmpl = { ...written, exercises: orderPrimaryLiftsFirst(written.exercises, { codeKey: 'order' }) };

  const today = localDateString();

  const exercises: ExerciseSession[] = tmpl.exercises.map((e, idx) => {
    const notesArray = EXERCISE_NOTES_MAP[e.name] || [];
    const exerciseNotesCombined = e.notes || notesArray.join(' ');

    const range = /^(\d+)\s*[-–]\s*(\d+)$/.exec(e.reps);
    const isTimed = e.durationSeconds !== undefined || e.tempo.includes('sec') || e.tempo.includes('min');
    let repTargetType: 'reps' | 'wave' | 'form_failure' | 'duration' = 'reps';
    if (isTimed) {
      repTargetType = 'duration';
    } else if (e.reps.includes('/')) {
      repTargetType = 'wave';
    } else if (e.reps === 'F*') {
      repTargetType = 'form_failure';
    }

    const weekRir = plan.blockRirForWeek?.(tmpl.week);
    const phaseEndRir = weekRir?.finalRir ?? plan.targetRirForPhase(tmpl.phase);
    const straightSetRirs =
      repTargetType === 'reps' && !isTimed && e.sets >= 2
        ? prescribeFatigueAwareSetRirs(e.sets, phaseEndRir, weekRir ? { maxRir: weekRir.maxRir } : undefined)
        : Array.from({ length: e.sets }, () => phaseEndRir);

    const sets: WorkoutSet[] = Array.from({ length: e.sets }).map((_, sIdx) => {
      let targetReps = 10;
      let repDisplay = e.reps;

      if (range) {
        targetReps = parseInt(range[1], 10);
        repDisplay = `${targetReps}`;
      } else if (e.reps === '12/8') {
        targetReps = sIdx === 0 ? 12 : 8;
        repDisplay = sIdx === 0 ? '12' : '8';
      } else if (e.reps === '12/6') {
        targetReps = sIdx === 0 ? 12 : 6;
        repDisplay = sIdx === 0 ? '12' : '6';
      } else if (e.reps === 'F*') {
        targetReps = 15;
        repDisplay = 'F*';
      } else if (isTimed) {
        targetReps = 1;
        repDisplay = e.tempo;
      } else {
        const parsed = parseInt(e.reps, 10);
        targetReps = Number.isNaN(parsed) ? 10 : parsed;
        repDisplay = `${targetReps}`;
      }

      const weight = e.defaultWeightKg ?? (e.equipment === 'bodyweight' ? 0 : range ? 0 : 20);
      const holdSeconds = isTimed ? (e.durationSeconds ?? 60) : undefined;
      return {
        id: `set-${tmpl.workoutNumber}-${idx}-${sIdx + 1}`,
        setNumber: sIdx + 1,
        targetWeightKg: weight,
        actualWeightKg: weight,
        targetReps,
        actualReps: targetReps,
        ...(holdSeconds !== undefined
          ? { targetDurationSeconds: holdSeconds, actualDurationSeconds: holdSeconds }
          : {}),
        targetRir: straightSetRirs[sIdx] ?? phaseEndRir,
        completed: false,
        isWarmup: false,
        setType: 'working',
        tempo: e.tempo,
        isFormFailure: repTargetType === 'form_failure',
        repDisplay,
      };
    });

    const currentLetter = e.order.charAt(0);
    const hasNextInGroup =
      tmpl.exercises[idx + 1] &&
      tmpl.exercises[idx + 1].order.length > 1 &&
      tmpl.exercises[idx + 1].order.startsWith(currentLetter);
    const effectiveRestSeconds = hasNextInGroup ? 0 : e.restSeconds;

    return {
      id: `ex-sess-${tmpl.workoutNumber}-${idx}`,
      exerciseId: e.exerciseId,
      name: e.name,
      pillar: e.pillar,
      equipment: e.equipment,
      ...(e.writtenWeightFor ? { writtenWeightFor: e.writtenWeightFor } : {}),
      ...(e.isRdl ? { isRdl: true } : {}),
      ...(e.isWeightedCalisthenic ? { isWeightedCalisthenic: true } : {}),
      minReps: range
        ? parseInt(range[1], 10)
        : repTargetType === 'wave'
        ? 6
        : repTargetType === 'form_failure'
        ? 15
        : sets[0].targetReps,
      maxReps: range
        ? parseInt(range[2], 10)
        : repTargetType === 'wave'
        ? 12
        : repTargetType === 'form_failure'
        ? 25
        : sets[0].targetReps,
      sets,
      notes: exerciseNotesCombined,
      orderCode: e.order,
      tempo: e.tempo,
      restSeconds: effectiveRestSeconds,
      durationSeconds: e.durationSeconds,
      durationMinutesRange: e.durationMinutesRange,
      intensityProtocol: e.intensityProtocol,
      useWarmupProtocol: e.useWarmupProtocol,
      repTargetType,
      exerciseNotes: notesArray,
    };
  });

  const idPrefix =
    plan.id === 'muscle_building_6wk'
      ? 'workout-6wk'
      : plan.id.startsWith('custom:')
      ? `workout-${plan.id.replace(/[^a-zA-Z0-9_-]+/g, '-')}`
      : 'workout-starter';

  return {
    id: `${idPrefix}-${tmpl.workoutNumber}-${today}`,
    date: today,
    // Plain name, the same one the Program page and Workout page show.
    name: planWorkoutLabel(tmpl.title),
    splitDay: tmpl.splitDay,
    exercises: repairPairs(exercises),
    completed: false,
    readinessState: 'Normal',
    readinessZScore: 0.2,
    location: 'gym',
    programWorkoutNumber: tmpl.workoutNumber,
    planId: plan.id,
    ...(() => {
      const blockPhase = plan.phases.find((p) => tmpl.week >= p.weeks[0] && tmpl.week <= p.weeks[1])?.blockPhase;
      return blockPhase ? { blockPhase } : {};
    })(),
  };
}

/** The 24-workout muscle plan (shown only to the owner's account; see planAccess.ts). */
export const MUSCLE_BUILDING_PLAN: TrainingPlan = {
  id: 'muscle_building_6wk',
  name: '6-Week Muscle Program',
  workoutsPerWeek: 4,
  get templates() {
    return WORKOUT_TEMPLATES_24;
  },
  get phases() {
    return PROGRAM_PHASES;
  },
  targetRirForPhase: (phase) => (phase === 1 ? 2 : phase === 2 ? 0 : 1),
  volumeNotes: {
    muscles: ['Hamstrings', 'Calves', 'RearDelts'],
    note: 'This program prioritises upper body and squats; hamstrings, calves and rear shoulders get little or no direct work.',
  },
};

/** Hydrates a 6-Week Muscle Building Plan workout. */
export function generate6WeekMuscleBuildingWorkout(workoutNumber: number, _bodyweightEmaKg?: number): WorkoutSession {
  return generatePlanWorkout(MUSCLE_BUILDING_PLAN, workoutNumber);
}

/** Plan position of a session, including sessions saved before the field existed. */
export function getProgramWorkoutNumber(w: WorkoutSession): number | undefined {
  if (w.programWorkoutNumber) return w.programWorkoutNumber;
  const match = /^workout-6wk-(\d+)-/.exec(w.id);
  return match ? parseInt(match[1], 10) : undefined;
}

/** Which plan a session belongs to. Plan sessions saved before plans had ids are muscle-plan sessions. */
export function getSessionPlanId(w: WorkoutSession): PlanId | undefined {
  if (w.planId) return w.planId;
  return getProgramWorkoutNumber(w) !== undefined ? 'muscle_building_6wk' : undefined;
}

function isPlanSession(w: WorkoutSession, plan: TrainingPlan): boolean {
  return getSessionPlanId(w) === plan.id && getProgramWorkoutNumber(w) !== undefined;
}

/** Number of the plan's last lifting workout (a run of the plan ends when it is done). */
export function lastLiftNumber(plan: TrainingPlan): number {
  const lifts = plan.templates.filter((t) => !isActiveSlot(t));
  return lifts.length ? lifts[lifts.length - 1].workoutNumber : plan.templates.length;
}

/** The first lifting workout after `n` (wrapping to the start), skipping active days. */
function nextLiftAfter(plan: TrainingPlan, n: number): number {
  const lifts = plan.templates.filter((t) => !isActiveSlot(t)).map((t) => t.workoutNumber);
  if (!lifts.length) return 1;
  return lifts.find((x) => x > n) ?? lifts[0];
}

function completedPlanSessions(
  workouts: WorkoutSession[],
  plan: TrainingPlan,
  planCycleStarts?: Record<string, string>
): WorkoutSession[] {
  const cycleStart = planCycleStarts?.[plan.id];
  return workouts.filter((w) => {
    if (!w.completed || !isPlanSession(w, plan)) return false;
    if (!cycleStart) return true;
    const stamp = w.completedAt || `${w.date}T23:59:59.999Z`;
    return stamp >= cycleStart;
  });
}

/**
 * Next lifting workout in a plan (H1-19 queue): the earliest lifting workout not yet done in the current run,
 * from the plan week of the most recently completed one, so doing a later workout first ("Do legs first") never
 * drops an earlier one. A run ends when the plan's last lifting workout is completed; the next run starts at the
 * first. Active days and other sessions are skipped.
 */
export function getNextProgramWorkoutNumber(
  workouts: WorkoutSession[],
  plan: TrainingPlan = MUSCLE_BUILDING_PLAN,
  planCycleStarts?: Record<string, string>,
  planStartWorkouts?: Record<string, number>
): number {
  const done = completedPlanSessions(workouts, plan, planCycleStarts)
    .sort((a, b) => (a.completedAt || a.date).localeCompare(b.completedAt || b.date));
  const finalLift = lastLiftNumber(plan);
  let run: WorkoutSession[] = [];
  for (const w of done) {
    run.push(w);
    if ((getProgramWorkoutNumber(w) as number) >= finalLift) run = [];
  }
  const startOverride = planStartWorkouts?.[plan.id];
  const firstRun = run.length === done.length;
  if (run.length === 0) {
    if (done.length === 0 && startOverride && startOverride >= 1) {
      const match = plan.templates.find((t) => t.workoutNumber === startOverride && !isActiveSlot(t));
      if (match) return match.workoutNumber;
      return nextLiftAfter(plan, startOverride - 1);
    }
    return nextLiftAfter(plan, 0);
  }
  const doneNumbers = new Set(run.map((w) => getProgramWorkoutNumber(w) as number));
  const latest = getProgramWorkoutNumber(run[run.length - 1]) as number;
  const fromWeek = plan.templates.find((t) => t.workoutNumber === latest)?.week ?? 1;
  const floor = firstRun && startOverride && startOverride >= 1 ? startOverride - 1 : 0;
  const earliest = plan.templates.find(
    (t) => !isActiveSlot(t) && t.week >= fromWeek && t.workoutNumber > floor && !doneNumbers.has(t.workoutNumber)
  );
  return earliest?.workoutNumber ?? nextLiftAfter(plan, latest);
}

/**
 * Workouts the athlete can do before the next one (H1-19 "Do legs first"): lifting workouts left in the next
 * workout's plan week, other than the next one and the plan's last lifting workout (which ends the run).
 */
export function doFirstWorkoutNumbers(plan: TrainingPlan, overview: Pick<PlanOverview, 'workouts' | 'activeWeek' | 'nextWorkoutNumber'>): number[] {
  const finalLift = lastLiftNumber(plan);
  return overview.workouts
    .filter((w) => !w.isActive && w.week === overview.activeWeek && w.status === 'upcoming' && w.workoutNumber !== overview.nextWorkoutNumber && w.workoutNumber !== finalLift)
    .map((w) => w.workoutNumber);
}

/** Plain-English workout name for the Program page, e.g. "Shoulders and Arms". */
export function planWorkoutLabel(title: string): string {
  return title.replace(/\s*\(.*\)\s*$/, '').replace(/\bDelts\b/, 'Shoulders');
}

/** 'due' = an active day for this week (or an earlier one) that hasn't been done yet. */
export type PlanWorkoutStatus = 'done' | 'next' | 'due' | 'upcoming';

export interface PlanWorkoutOverview {
  workoutNumber: number;
  /** Plan week (1-based). */
  week: number;
  phase: number;
  /** Exercises and working sets the template prescribes (0 for an active day). */
  exerciseCount: number;
  setCount: number;
  label: string;
  status: PlanWorkoutStatus;
  /** The session logged for this workout in the current run of the plan, when done. */
  session?: WorkoutSession;
  /** True for an active day (not a lifting workout). */
  isActive?: boolean;
  /** The activity that counted as this active day, when done. */
  activity?: ActivityLog;
}

export interface PlanOverview {
  /** 1 for the athlete's first run through the plan, 2 for the next, ... */
  cycleNumber: number;
  completedCount: number;
  nextWorkoutNumber: number;
  activePhase: number;
  /** The week the next workout belongs to. */
  activeWeek: number;
  /** True when week 1 of this run is a calibration week (an athlete with no earlier lifting data). */
  calibrating: boolean;
  workouts: PlanWorkoutOverview[];
}

/**
 * Where the athlete is in a plan. A run of the plan ends when its last lifting workout is completed;
 * sessions from earlier runs (or another plan) don't count as done in the current one.
 * Active days are filled in date order from qualifying activities since the run started, one per
 * week, up to the week of the next lifting workout (a missed week can be caught up later).
 */
export function buildPlanOverview(
  history: WorkoutSession[],
  plan: TrainingPlan = MUSCLE_BUILDING_PLAN,
  activities: ActivityLog[] = [],
  planCycleStarts?: Record<string, string>,
  planStartWorkouts?: Record<string, number>
): PlanOverview {
  const done = completedPlanSessions(history, plan, planCycleStarts)
    .sort((a, b) => (a.completedAt || a.date).localeCompare(b.completedAt || b.date));
  const finalLift = lastLiftNumber(plan);
  let cycleNumber = 1;
  let current = new Map<number, WorkoutSession>();
  // Active days count from the start (first run), explicit reset date, or day after previous run ended.
  const cycleStart = planCycleStarts?.[plan.id];
  let runStartDate = cycleStart ? localDateString(new Date(cycleStart)) : '';
  for (const w of done) {
    const n = getProgramWorkoutNumber(w) as number;
    current.set(n, w);
    if (n >= finalLift) {
      cycleNumber += 1;
      current = new Map();
      const end = new Date(w.completedAt || `${w.date}T12:00:00`);
      end.setDate(end.getDate() + 1);
      runStartDate = localDateString(end);
    }
  }
  const nextWorkoutNumber = getNextProgramWorkoutNumber(history, plan, planCycleStarts, planStartWorkouts);
  const nextWeek = plan.templates.find((t) => t.workoutNumber === nextWorkoutNumber)?.week ?? 1;

  // Active days: qualifying activities since the run started, one per open week, in order.
  const activeSlots = plan.templates.filter(isActiveSlot);
  const assigned = new Map<number, ActivityLog>();
  if (activeSlots.length) {
    const dates = activeDayDates(activities).filter((d) => !runStartDate || d >= runStartDate);
    const firstByDate = new Map<string, ActivityLog>();
    for (const a of [...activities].sort((x, y) => y.minutes - x.minutes)) {
      if (dates.includes(a.date) && !firstByDate.has(a.date)) firstByDate.set(a.date, a);
    }
    let slotIdx = 0;
    for (const d of dates) {
      const slot = activeSlots[slotIdx];
      if (!slot || slot.week > nextWeek) break;
      assigned.set(slot.workoutNumber, firstByDate.get(d) as ActivityLog);
      slotIdx++;
    }
  }

  const workouts = plan.templates.map((t): PlanWorkoutOverview => {
    if (isActiveSlot(t)) {
      const activity = assigned.get(t.workoutNumber);
      return {
        workoutNumber: t.workoutNumber,
        week: t.week,
        phase: t.phase,
        exerciseCount: 0,
        setCount: 0,
        label: planWorkoutLabel(t.title),
        status: activity ? 'done' : t.week <= nextWeek ? 'due' : 'upcoming',
        isActive: true,
        activity,
      };
    }
    const session = current.get(t.workoutNumber);
    return {
      workoutNumber: t.workoutNumber,
      week: t.week,
      phase: t.phase,
      exerciseCount: t.exercises.length,
      setCount: t.exercises.reduce((n, e) => n + e.sets, 0),
      label: planWorkoutLabel(t.title),
      status: t.workoutNumber === nextWorkoutNumber ? 'next' : session ? 'done' : 'upcoming',
      session,
    };
  });
  return {
    cycleNumber,
    completedCount: current.size + assigned.size,
    nextWorkoutNumber,
    activePhase: plan.templates.find((t) => t.workoutNumber === nextWorkoutNumber)?.phase ?? 1,
    activeWeek: nextWeek,
    calibrating: cycleNumber === 1 && isCalibrationWeek(history, plan),
    workouts,
  };
}

/** A plan week's phase as athletes see it: the industry name, what it's for, what the week asks. */
export interface PlanWeekPhase {
  blockPhase?: BlockPhase;
  /** "Accumulation", "Intensification", "Realisation", "Calibration", or the plan's own phase name (coach and science text). */
  label: string;
  /** What the phase does for the athlete's goal ("Stack hard sets"): the name the Program page's Phases card shows. */
  job?: string;
  /** What the phase is for, in a sentence or two. */
  description: string;
  /** The phase's intention in a few words ("adding sets"). */
  purpose?: string;
  /** What the week asks for, in one line ("All planned sets · Leave about 1 rep in the tank on the last set"). */
  rule?: string;
  /** The briefing's first line: what this week asks for and why, for the athlete's goal (blockWeekLine). */
  weekLine: string;
}

/** The one description of a plan week used by the Program page, the Workout tab and the coach. */
export function describePlanWeek(plan: TrainingPlan, week: number, calibrating = false, goalPhase?: GoalPhase): PlanWeekPhase {
  const phase = plan.phases.find((p) => week >= p.weeks[0] && week <= p.weeks[1]);
  if (plan.followsBlock && calibrating && week === 1) {
    return {
      blockPhase: 'calibration',
      label: BLOCK_PHASE_LABEL.calibration,
      job: BLOCK_PHASE_GOAL_VALUE.calibration[goalPhase && BLOCK_PHASE_GOAL_VALUE.calibration[goalPhase] ? goalPhase : 'Lean Bulk'].job,
      description: BLOCK_PHASE_DESCRIPTION.calibration,
      purpose: BLOCK_PHASE_PURPOSE.calibration,
      rule: CALIBRATION_RULE,
      weekLine: blockWeekLine(week, goalPhase, true),
    };
  }
  if (plan.followsBlock && phase?.blockPhase) {
    return {
      blockPhase: phase.blockPhase,
      label: BLOCK_PHASE_LABEL[phase.blockPhase],
      job: BLOCK_PHASE_GOAL_VALUE[phase.blockPhase][goalPhase && BLOCK_PHASE_GOAL_VALUE[phase.blockPhase][goalPhase] ? goalPhase : 'Lean Bulk'].job,
      description: BLOCK_PHASE_DESCRIPTION[phase.blockPhase],
      purpose: BLOCK_PHASE_PURPOSE[phase.blockPhase],
      rule: blockWeek(week).rule,
      weekLine: blockWeekLine(week, goalPhase),
    };
  }
  return {
    blockPhase: phase?.blockPhase,
    label: phase?.shortName ?? `Phase ${phase?.phaseNumber ?? 1}`,
    description: phase?.planSummary ?? '',
    purpose: phase?.intensityFocus ? phase.intensityFocus.replace(/\.$/, '').toLowerCase() : undefined,
    weekLine: phase?.planSummary ?? '',
  };
}

const WEEK_COUNT_WORDS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];

/**
 * How the plan's phases add up, in one line: "four weeks adding sets, a heavier week, then a
 * lighter week". The Program page puts the goal in front; the coach gets the same line.
 */
export function describePlanShape(plan: TrainingPlan): string {
  const parts = plan.phases.map((p, i) => {
    const n = p.weeks[1] - p.weeks[0] + 1;
    const weeks = n === 1 ? 'a week' : `${WEEK_COUNT_WORDS[n] ?? n} weeks`;
    const then = i > 0 && i === plan.phases.length - 1 ? 'then ' : '';
    if (plan.followsBlock && p.blockPhase === 'realisation') return `${then}${n === 1 ? 'a lighter week' : `${weeks} lighter`}`;
    if (plan.followsBlock && p.blockPhase === 'intensification') return `${then}${n === 1 ? 'a heavier week' : `${weeks} going heavier`}`;
    if (plan.followsBlock && p.blockPhase) return `${then}${weeks} ${BLOCK_PHASE_PURPOSE[p.blockPhase]}`;
    return `${then}${weeks} of ${p.shortName.toLowerCase()}`;
  });
  return parts.join(', ');
}

/** One week of a plan, as the Program page shows it. */
export interface PlanWeekOverview {
  week: number;
  phaseNumber: number;
  blockPhase?: BlockPhase;
  /** The phase name ("Accumulation", "Calibration", or the plan's own phase name). */
  phaseLabel: string;
  /** What the phase is for. */
  description: string;
  /** The phase's intention in a few words ("adding sets"). */
  purpose?: string;
  /** What the week asks for, in one line. */
  rule?: string;
  status: 'done' | 'passed' | 'current' | 'upcoming';
  doneCount: number;
  total: number;
  workouts: PlanWorkoutOverview[];
}

/**
 * One way to handle a week whose workouts left don't fit the days left (PlanWeekForecast). Only changes the app makes
 * itself with one tap: add a day this week (as many workouts as it fits), or let the rest move into next week, which
 * needs no change (the plan waits). The Workout tab and Program show the same add_day option, never their own.
 */
export interface PlanWeekOption {
  kind: 'add_day' | 'next_week';
  /** Line 1: the change, in a few words. */
  headline: string;
  /** Line 2: what it does for the week. */
  reason: string;
  /** add_day: the days to add, this week only (H1-19). */
  days?: string[];
}

/**
 * Is the week on track (H1-11)? Main-lift working sets done this plan week and still to come in its workouts,
 * against the days left to train: the athlete's preferred days when set (habit anchor), else the calendar days.
 * Two lines (the verdict, then the main lifts), and when the workouts left don't fit, the ways to keep the
 * week's main lifts: add a day (or as many as are free), or let the rest move into next week: the plan waits, and its sets still count toward the plan week (science register
 * `periodisation-return-after-gap`). Undefined for a week that isn't current.
 */
export interface PlanWeekForecast {
  onTrack: boolean;
  lines: [string, string];
  mainSets: { done: number; left: number };
  options: PlanWeekOption[];
  /** Short on days: the workouts that don't fit the days left (workout numbers, in order). */
  notFitting?: number[];
}

/**
 * A week's lifting workouts not yet done, in the order they will be done: plan order, except that a workout the
 * athlete chose to do first ("Do legs first", H1-19) goes first. The day plan and the dated rows both use it.
 */
export function workoutsLeftInOrder(workouts: PlanWorkoutOverview[], firstWorkoutNumber?: number): PlanWorkoutOverview[] {
  const left = workouts.filter((w) => !w.isActive && w.status !== 'done');
  const i = firstWorkoutNumber === undefined ? -1 : left.findIndex((w) => w.workoutNumber === firstWorkoutNumber);
  return i > 0 ? [left[i], ...left.slice(0, i), ...left.slice(i + 1)] : left;
}

const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const WEEKDAY_LONG: Record<string, string> = { Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday', Fri: 'Friday', Sat: 'Saturday', Sun: 'Sunday' };

export function planWeekForecast(input: {
  week: PlanWeekOverview;
  plan: TrainingPlan;
  /** True for a main lift (not an isolation lift such as curls, raises or calf raises). */
  isMainLift: (exerciseId: string) => boolean;
  /** This week's training days, after the week's changes (trainingDaysThisWeek). */
  preferredDays?: string[];
  /** Days the athlete said they can't make this week: never offered as a day to add. */
  unavailableDays?: string[];
  /** The usual training days, so a one-week change can say next week goes back to them. */
  usualDays?: string[];
  /** The workout loaded on the Workout tab: one the athlete chose to do first goes first in the day plan. */
  firstWorkoutNumber?: number;
  today?: Date;
}): PlanWeekForecast | undefined {
  const { week, plan, isMainLift, preferredDays = [], unavailableDays = [], usualDays = [] } = input;
  const today = input.today ?? new Date();
  if (week.status !== 'current') return undefined;
  const lifting = week.workouts.filter((w) => !w.isActive);
  if (lifting.length === 0) return undefined;
  const todayStr = localDateString(today);
  const template = (n: number) => plan.templates.find((tp) => tp.workoutNumber === n);
  const plannedMain = (n: number) => (template(n)?.exercises ?? []).filter((ex) => isMainLift(ex.exerciseId)).reduce((a, ex) => a + ex.sets, 0);
  const done = lifting.filter((w) => w.status === 'done');
  const left = workoutsLeftInOrder(lifting, input.firstWorkoutNumber);
  const doneSets = done.reduce(
    (a, w) =>
      a +
      (w.session?.exercises ?? [])
        .filter((ex) => isMainLift(ex.exerciseId))
        .reduce((b, ex) => b + ex.sets.filter(isLoggedWorkingSet).length, 0),
    0
  );
  const leftSets = left.reduce((a, w) => a + plannedMain(w.workoutNumber), 0);
  const name = (w: PlanWorkoutOverview) => formatSentenceCase(w.label);
  const and = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
  const trainedToday = done.some((w) => w.session?.date === todayStr);
  // The days still open this week, today included unless already trained.
  const offset = daysBetweenLocalDates(weekStart(todayStr), todayStr);
  const openDays: string[] = [];
  for (let i = trainedToday ? 1 : 0; offset + i < 7; i++) {
    const d = new Date(today);
    d.setDate(d.getDate() + i);
    openDays.push(WEEKDAY_SHORT[d.getDay()]);
  }
  const hasDays = preferredDays.length > 0;
  const days = hasDays ? openDays.filter((d) => preferredDays.includes(d)) : openDays.filter((d) => !unavailableDays.includes(d));
  const mainSets = { done: doneSets, left: leftSets };
  const setsLine = `Main lifts: ${doneSets} of ${doneSets + leftSets} sets done this week.`;
  // With training days, line 2 says which workout goes on which day (H1-19): "Upper body B today, Lower body B on Friday."
  const dayWordFor = (d: string) => {
    const i = openDays.indexOf(d);
    return i === 0 && !trainedToday ? 'today' : (i === 0 && trainedToday) || (i === 1 && !trainedToday) ? 'tomorrow' : `on ${WEEKDAY_LONG[d]}`;
  };
  const dayPlan = (n: number) => left.slice(0, n).map((w, i) => `${name(w)} ${dayWordFor(days[i])}`);
  const capitalise = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

  if (left.length === 0) {
    return { onTrack: true, lines: ['Week done: every workout logged.', `Main lifts: ${doneSets} sets this week.`], mainSets, options: [] };
  }
  const dayWord = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;
  const workoutWord = (n: number) => `${n} ${n === 1 ? 'workout' : 'workouts'}`;
  if (left.length <= days.length) {
    return {
      onTrack: true,
      lines: [`On track: ${workoutWord(left.length)} left, ${dayWord(days.length)} to train.`, hasDays ? `${capitalise(and(dayPlan(left.length)))}.` : setsLine],
      mainSets,
      options: [],
    };
  }

  const options: PlanWeekOption[] = [];
  const spare = openDays.filter((d) => !days.includes(d) && !unavailableDays.includes(d));
  const short = left.length - days.length;
  if (spare.length > 0) {
    // As many free days as the week needs. When there are fewer, only the next one: it fits one more workout this week
    // without stacking workouts on back-to-back days, and the rest wait for next week.
    // Never two added days in a row (Saturday and Sunday would stack two workouts back to back): the next free day,
    // then only days with a day off before them.
    const spaced = spare.reduce<string[]>((acc, d) => (acc.length === 0 || openDays.indexOf(d) - openDays.indexOf(acc[acc.length - 1]) >= 2 ? [...acc, d] : acc), []);
    const addedDays = spaced.length >= short ? spaced.slice(0, short) : spaced.slice(0, 1);
    const added = addedDays.map((d) => WEEKDAY_LONG[d]);
    const usual = WEEKDAY_SHORT.slice(1).concat('Sun').filter((d) => usualDays.includes(d)).map((d) => WEEKDAY_LONG[d]);
    // The workout that lands on an added day: the workouts left go on the week's days in order, the added ones included.
    const withAdded = openDays.filter((d) => days.includes(d) || addedDays.includes(d));
    const landing = (d: string) => left[withAdded.indexOf(d)];
    const lowerFirst = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);
    const back = hasDays && usual.length > 0 ? ` Next week goes back to ${and(usual)}.` : '';
    const stillMoving = left.slice(withAdded.length).map(name);
    const fitsAll = stillMoving.length === 0;
    options.push({
      kind: 'add_day',
      headline:
        addedDays.length === 1 && landing(addedDays[0])
          ? `Train ${lowerFirst(name(landing(addedDays[0])))} ${dayWordFor(addedDays[0])}`
          : hasDays
          ? `Add ${and(added)} this week`
          : `Add ${and(added)}`,
      reason: fitsAll
        ? `It fits every workout left into this week, so each muscle gets this week's planned sets.${back}`
        : `It fits one more workout into this week; ${and(stillMoving)} ${
            stillMoving.length === 1 ? 'moves' : 'move'
          } into next week, and ${stillMoving.length === 1 ? 'its' : 'their'} sets still count.${back}`,
      days: addedDays,
    });
  }
  const moving = left.slice(days.length).map(name);
  options.push({
    kind: 'next_week',
    headline: `Let ${and(moving)} move into next week`,
    reason: `The program waits; ${moving.length === 1 ? 'its' : 'their'} sets still count toward week ${week.week}.`,
  });
  return {
    onTrack: false,
    // The verdict leads, as On track does (H1-19): short on days, then neutral words: the week doesn't fit, nothing is lost; never
    // "behind", "catch up" or "overdue".
    lines: [
      days.length === 0
        ? `Short on days: ${workoutWord(left.length)} left and no training days left this week.`
        : `Short on days: ${workoutWord(left.length)} left, ${dayWord(days.length)} to train this week.`,
      hasDays
        ? `${days.length > 0 ? `${capitalise(and(dayPlan(days.length)))}; ` : ''}${and(moving)} ${moving.length === 1 ? 'moves' : 'move'} into next week, and ${moving.length === 1 ? 'its' : 'their'} sets still count.`
        : setsLine,
    ],
    mainSets,
    options,
    notFitting: left.slice(days.length).map((w) => w.workoutNumber),
  };
}

/**
 * The plan week by week: its phase, what the week asks for and where the athlete is. Plans on the
 * shared block take week names and rules from periodization.ts; other plans use their own phases.
 */
export function buildPlanWeeks(plan: TrainingPlan, overview: PlanOverview): PlanWeekOverview[] {
  const weeks = [...new Set(plan.templates.map((t) => t.week))].sort((a, b) => a - b);
  return weeks.map((week) => {
    const workouts = overview.workouts.filter((w) => w.week === week);
    const phase = plan.phases.find((p) => week >= p.weeks[0] && week <= p.weeks[1]);
    const described = describePlanWeek(plan, week, overview.calibrating);
    const doneCount = workouts.filter((w) => w.status === 'done').length;
    return {
      week,
      phaseNumber: phase?.phaseNumber ?? workouts[0]?.phase ?? 1,
      blockPhase: described.blockPhase,
      phaseLabel: described.label,
      description: described.description,
      purpose: described.purpose,
      rule: described.rule,
      // A week left behind when the plan moved on (e.g. realisation started early) is 'passed', not done.
      status:
        doneCount === workouts.length
          ? 'done'
          : week < overview.activeWeek
          ? 'passed'
          : week === overview.activeWeek
          ? 'current'
          : 'upcoming',
      doneCount,
      total: workouts.length,
      workouts,
    };
  });
}

/** Main lifts: the first exercise of each lifting workout in an ordinary week (block timing, the Program verdict). */
export function planMainLiftIds(plan: TrainingPlan): string[] {
  const weeks = [...new Set(plan.templates.map((t) => t.week))].sort((a, b) => a - b);
  const ordinary = weeks.includes(2) ? 2 : weeks[0];
  return [
    ...new Set(plan.templates.filter((t) => t.week === ordinary && !isActiveSlot(t)).map((t) => t.exercises[0]?.exerciseId).filter(Boolean)),
  ] as string[];
}

/** One phase of the plan on the Program roadmap: the job it does for the goal, then what it is. */
export interface PlanRoadmapStep {
  phaseNumber: number;
  blockPhase?: BlockPhase;
  /** The phase's own name ("Accumulation"), shown small under the job. */
  name: string;
  /** What the phase gives the athlete for the goal ("Build muscle"). */
  job: string;
  /** What the athlete does in it and why, in one line. */
  line: string;
  /** The coach's one-line version of the phase ("Build weekly hard sets to drive muscle growth."). */
  next: string;
  weeks: [number, number];
  /** "Weeks 1–4" or "Week 5". */
  span: string;
  status: 'done' | 'current' | 'upcoming';
}

/**
 * The plan as a road to the athlete's goal: each phase with the job it does for that goal
 * (BLOCK_PHASE_GOAL_VALUE), its weeks and where the athlete is. Plans off the shared block use
 * their own phase names and summaries.
 */
export function buildPlanRoadmap(plan: TrainingPlan, overview: PlanOverview, goalPhase: GoalPhase = 'Lean Bulk'): PlanRoadmapStep[] {
  const week = overview.activeWeek;
  return plan.phases.map((phase) => {
    const [first, last] = phase.weeks;
    const status: PlanRoadmapStep['status'] = week > last ? 'done' : week >= first ? 'current' : 'upcoming';
    const value = plan.followsBlock && phase.blockPhase ? BLOCK_PHASE_GOAL_VALUE[phase.blockPhase][goalPhase] : undefined;
    return {
      phaseNumber: phase.phaseNumber,
      blockPhase: phase.blockPhase,
      name: plan.followsBlock && phase.blockPhase ? BLOCK_PHASE_LABEL[phase.blockPhase] : phase.name,
      job: value?.job ?? phase.shortName,
      line: value?.line ?? phase.planSummary,
      next: value?.next ?? phase.planSummary,
      weeks: phase.weeks,
      span: first === last ? `Week ${first}` : `Weeks ${first}–${last}`,
      status,
    };
  });
}

/** Renames a saved plan session to its plain name (older saves used "W1D1 • Chest and Back (Phase 1)"). */
export function withPlanWorkoutName(w: WorkoutSession, plan: TrainingPlan = MUSCLE_BUILDING_PLAN): WorkoutSession {
  if (getSessionPlanId(w) !== plan.id) return w;
  const n = getProgramWorkoutNumber(w);
  const tmpl = n ? plan.templates.find((t) => t.workoutNumber === n) : undefined;
  if (!tmpl) return w;
  const name = planWorkoutLabel(tmpl.title);
  return w.name === name ? w : { ...w, name };
}
