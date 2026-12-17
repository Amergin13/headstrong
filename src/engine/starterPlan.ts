import { ExerciseSession, GoalPhase } from './types';
import { ProgramExerciseTemplate, ProgramPhaseMeta, ProgramWorkoutTemplate, TrainingPlan } from './muscleBuildingProgram';
import {
  BLOCK_PHASE_LABEL,
  GOAL_BLOCK_RULES,
  blockRepRangeText,
  blockRir,
  blockSetCount,
  blockWeek,
} from './periodization';

/**
 * The 6-week starter plan everyone gets: one plan, written for the athlete's goal.
 *
 * Evidence it follows (knowledge graph principle `sp-starter-plan`):
 * - 4 sessions a week for 6 weeks: the minimum linked to forming an exercise habit in new gym
 *   members (Kaushal & Rhodes, 2015). By default 3 lifting workouts plus 1 active day (any exercise
 *   counts toward the habit); or 4 lifting days (upper/lower) for people who can lift 4 times.
 * - Full body, 3 days a week (or upper/lower over 4), so each muscle is trained about twice a week. Novices do best on
 *   2–3 full-body days (ACSM progression models, 2009), and training a muscle twice a week grows
 *   it more than once (Schoenfeld, Ogborn & Krieger, 2016).
 * - About 9–12 hard sets per muscle per week by the end: more sets give more growth up to a point
 *   (Schoenfeld, Ogborn & Krieger, 2017), and beginners grow well at the lower end.
 * - 6–15 reps (6–20 on small muscles), stopping 1–3 reps short of failure: loads across this range
 *   build muscle when sets are hard (Schoenfeld et al., 2017; Refalo et al., 2023).
 * - Longer rests on the big lifts (Schoenfeld et al., 2016).
 * - Weeks follow the shared training block (periodization.ts BLOCK_WEEKS): four weeks building
 *   volume (accumulation), one week of heavier loads (intensification), then a deload (realisation).
 *   A new lifter with no data spends week 1 on calibration (periodization.ts isCalibrationWeek).
 * - Losing fat: keep the weights heavy and the sets hard but don't add volume, so strength and
 *   muscle are kept while eating less (Helms et al., 2014; Murphy & Koehler, 2022).
 * - Every major muscle gets direct work (calves and rear shoulders included), so the plan meets the
 *   beginner weekly-set range in hypertrophyVolume.ts (suite 85 checks it).
 */

type Role = 'main' | 'compound' | 'isolation' | 'small';

interface StarterExercise {
  name: string;
  exerciseId: string;
  pillar: ExerciseSession['pillar'];
  equipment: ExerciseSession['equipment'];
  role: Role;
  /**
   * Starting weight for the plan's intermediate reference lifter, only where no other template has
   * one to borrow; it is scaled to each athlete like every plan weight.
   */
  defaultWeightKg?: number;
}

/** Workout A: squat, horizontal press, vertical pull, hinge, side shoulders, triceps, calves. */
const WORKOUT_A: StarterExercise[] = [
  { name: 'Barbell Back Squat', exerciseId: 'ex-barbell-squat', pillar: 'Squat', equipment: 'barbell', role: 'main' },
  { name: 'Barbell Bench Press', exerciseId: 'ex-bench-press', pillar: 'Horizontal Push', equipment: 'barbell', role: 'main' },
  { name: 'Lat Pulldown', exerciseId: 'ex-lat-pulldown', pillar: 'Vertical Pull', equipment: 'cable', role: 'compound', defaultWeightKg: 55 },
  { name: 'Barbell Romanian Deadlift', exerciseId: 'ex-rdl', pillar: 'Hinge', equipment: 'barbell', role: 'compound' },
  { name: 'Dumbbell Lateral Raise', exerciseId: 'ex-db-lateral-raise', pillar: 'Vertical Push', equipment: 'dumbbell', role: 'small' },
  { name: 'Cable Tricep Pushdown', exerciseId: 'ex-tricep-pushdown', pillar: 'Horizontal Push', equipment: 'cable', role: 'isolation' },
  { name: 'Standing Calf Raise', exerciseId: 'ex-standing-calf-raise', pillar: 'Squat', equipment: 'machine', role: 'isolation' },
];

/** Workout B: leg press, overhead press, row, incline press, hamstring curl, biceps, rear shoulders, calves. */
const WORKOUT_B: StarterExercise[] = [
  { name: 'Leg Press', exerciseId: 'ex-leg-press', pillar: 'Squat', equipment: 'machine', role: 'compound' },
  { name: 'Seated Dumbbell Shoulder Press', exerciseId: 'ex-db-shoulder-press', pillar: 'Vertical Push', equipment: 'dumbbell', role: 'compound' },
  { name: 'Seated Cable Row', exerciseId: 'ex-cable-row', pillar: 'Horizontal Pull', equipment: 'cable', role: 'compound' },
  { name: 'Incline Dumbbell Press', exerciseId: 'ex-db-bench-press', pillar: 'Horizontal Push', equipment: 'dumbbell', role: 'compound' },
  { name: 'Seated Leg Curl', exerciseId: 'ex-leg-curl', pillar: 'Hinge', equipment: 'machine', role: 'isolation' },
  { name: 'Incline Dumbbell Curl', exerciseId: 'ex-bicep-curl', pillar: 'Horizontal Pull', equipment: 'dumbbell', role: 'isolation' },
  { name: 'Cable Face Pull', exerciseId: 'ex-face-pull', pillar: 'Horizontal Pull', equipment: 'cable', role: 'small' },
  { name: 'Seated Calf Raise', exerciseId: 'ex-seated-calf-raise', pillar: 'Squat', equipment: 'machine', role: 'isolation' },
];

/** Working sets per exercise in a full week (block weeks 2–3); the block adjusts it week by week. */
export const STARTER_BASE_SETS = 3;

/** Rep ranges by exercise role and goal (block weeks 1–4; intensification and realisation take ~2 reps off). */
export const STARTER_REP_RANGES: Record<GoalPhase, Record<Role, string>> = {
  'Lean Bulk': { main: '6-10', compound: '8-12', isolation: '10-15', small: '12-20' },
  // Lose fat: heavier reps on the big lifts to keep strength and muscle.
  'Cut / Recomp': { main: '5-8', compound: '6-10', isolation: '10-15', small: '12-20' },
  Maingain: { main: '6-10', compound: '8-12', isolation: '10-15', small: '12-20' },
};

/** Rest between sets by exercise role (seconds); see the science register, rule plans-rest. */
export const STARTER_REST_SECONDS: Record<Role, number> = { main: 150, compound: 120, isolation: 75, small: 60 };

/** The main lifts rest longer in the heavy week, when the weights go up for fewer reps. */
export const STARTER_HEAVY_WEEK_MAIN_REST_SECONDS = 180;

/** Sessions a week: 4, because exercising at least 4 times a week for 6 weeks is linked to forming the habit (Kaushal & Rhodes, 2015). */
export const STARTER_SESSIONS_PER_WEEK = 4;
export const STARTER_WEEKS = 6;
export const STARTER_WORKOUT_COUNT = STARTER_SESSIONS_PER_WEEK * STARTER_WEEKS;

/** The starter plan's three phases, one per block phase (accumulation, intensification, realisation). */
function starterPhases(goal: GoalPhase): ProgramPhaseMeta[] {
  const bonus = GOAL_BLOCK_RULES[goal].smallMuscleBonusSets;
  const lastRir = blockRir(4, goal).finalRir;
  return [
    {
      phaseNumber: 1,
      blockPhase: 'accumulation',
      shortName: BLOCK_PHASE_LABEL.accumulation,
      planSummary: `Four weeks of steadily more work: ${blockSetCount(STARTER_BASE_SETS, 1)} sets per exercise in week 1, ${STARTER_BASE_SETS} from week 2${
        bonus > 0 ? ' and an extra set on smaller muscles in week 4' : ''
      }, with the last set leaving about ${lastRir} rep${lastRir === 1 ? '' : 's'} in the tank by week 3. When you hit the top of the rep range, the weight goes up.`,
      name: `Phase 1: ${BLOCK_PHASE_LABEL.accumulation}`,
      weeks: [1, 4],
      description: 'Learn each lift, then add sets and effort week by week.',
      intensityFocus: 'More hard sets each week.',
    },
    {
      phaseNumber: 2,
      blockPhase: 'intensification',
      shortName: BLOCK_PHASE_LABEL.intensification,
      planSummary: blockWeek(5).rule,
      name: `Phase 2: ${BLOCK_PHASE_LABEL.intensification}`,
      weeks: [5, 5],
      description: blockWeek(5).rule,
      intensityFocus: 'Heavier weights for fewer reps.',
    },
    {
      phaseNumber: 3,
      blockPhase: 'realisation',
      shortName: BLOCK_PHASE_LABEL.realisation,
      planSummary: blockWeek(6).rule,
      name: `Phase 3: ${BLOCK_PHASE_LABEL.realisation}`,
      weeks: [6, 6],
      description: blockWeek(6).rule,
      intensityFocus: 'Recover and keep your strength.',
    },
  ];
}

/** Which starter phase a week belongs to (1 = weeks 1–4, 2 = week 5, 3 = week 6). */
export function starterPhaseForWeek(week: number): number {
  const phase = blockWeek(week).phase;
  return phase === 'accumulation' ? 1 : phase === 'intensification' ? 2 : 3;
}

/**
 * Full-body days group lifts for opposite muscles, or muscles far apart (one set of each, then rest), so every set still fits
 * in an hour (SESSION_LENGTH): each muscle rests while the other works, and no sets are cut.
 */
const FULL_BODY_GROUPS: string[][] = [
  ['ex-db-lateral-raise', 'ex-tricep-pushdown', 'ex-standing-calf-raise'],
  ['ex-db-shoulder-press', 'ex-cable-row'],
  ['ex-leg-curl', 'ex-bicep-curl'],
  ['ex-face-pull', 'ex-seated-calf-raise'],
];

/** Order codes: A, B, C1, C2, D… with each group sharing a letter. */
function orderCodes(exercises: StarterExercise[], groups: string[][]): string[] {
  const groupOf = (ex?: StarterExercise) => groups.find((g) => ex && g.includes(ex.exerciseId));
  let letter = -1;
  let place = 0;
  return exercises.map((ex, i) => {
    const group = groupOf(ex);
    const joins = Boolean(group && group === groupOf(exercises[i - 1]));
    place = joins ? place + 1 : 1;
    if (!joins) letter += 1;
    const grouped = joins || Boolean(group && group === groupOf(exercises[i + 1]));
    return `${String.fromCharCode(65 + letter)}${grouped ? place : ''}`;
  });
}

function toTemplate(ex: StarterExercise, order: string, week: number, goal: GoalPhase): ProgramExerciseTemplate {
  const isSmall = ex.role === 'isolation' || ex.role === 'small';
  return {
    order,
    name: ex.name,
    exerciseId: ex.exerciseId,
    pillar: ex.pillar,
    equipment: ex.equipment,
    sets: blockSetCount(STARTER_BASE_SETS, week, { smallMuscle: isSmall, goalPhase: goal }),
    reps: blockRepRangeText(STARTER_REP_RANGES[goal][ex.role], week),
    tempo: '2010',
    restSeconds: ex.role === 'main' && blockWeek(week).phase === 'intensification' ? STARTER_HEAVY_WEEK_MAIN_REST_SECONDS : STARTER_REST_SECONDS[ex.role],
    defaultWeightKg: ex.defaultWeightKg,
  };
}

/** The two ways to run the starter plan. Both are 24 sessions, 4 a week. */
export type StarterLayout = 'lift3_active1' | 'lift4';

/**
 * Upper/lower days for the 4-day layout. Weekly hard sets per muscle match the 3-day full-body
 * layout (about 9 for chest, back, quads and hamstrings in phase 2): spreading the same weekly sets
 * over more days gives similar growth (Schoenfeld et al., 2019), and each session is shorter.
 */
const UPPER_A: StarterExercise[] = [
  WORKOUT_A[1], // Bench press
  WORKOUT_A[2], // Lat pulldown
  WORKOUT_B[1], // Seated DB shoulder press
  WORKOUT_B[2], // Seated cable row
  WORKOUT_A[4], // DB lateral raise
  WORKOUT_A[5], // Triceps pushdown
];
const UPPER_B: StarterExercise[] = [
  WORKOUT_B[3], // Incline DB press
  { name: 'Chest-Supported Dumbbell Row', exerciseId: 'ex-chest-supported-db-row', pillar: 'Horizontal Pull', equipment: 'dumbbell', role: 'compound' },
  { name: 'Cable Chest Press', exerciseId: 'ex-cable-chest-press', pillar: 'Horizontal Push', equipment: 'cable', role: 'compound' },
  { name: 'Cable Lateral Raise', exerciseId: 'ex-cable-lateral-raise', pillar: 'Vertical Push', equipment: 'cable', role: 'small' },
  { name: 'Cable Face Pull', exerciseId: 'ex-face-pull', pillar: 'Horizontal Pull', equipment: 'cable', role: 'small' },
  WORKOUT_B[5], // Dumbbell incline curl
];
const LOWER_A: StarterExercise[] = [
  WORKOUT_A[0], // Back squat
  WORKOUT_A[3], // Romanian deadlift
  WORKOUT_B[4], // Seated leg curl
  { name: 'Standing Calf Raise', exerciseId: 'ex-standing-calf-raise', pillar: 'Squat', equipment: 'machine', role: 'isolation' },
  { name: 'Cable Kneeling Crunch', exerciseId: 'ex-cable-crunch', pillar: 'Horizontal Push', equipment: 'cable', role: 'small' },
];
const LOWER_B: StarterExercise[] = [
  WORKOUT_B[0], // Leg press
  { name: 'Dumbbell Bulgarian Split Squat', exerciseId: 'ex-bulgarian-split-squat', pillar: 'Squat', equipment: 'dumbbell', role: 'compound' },
  { name: 'Dumbbell Romanian Deadlift', exerciseId: 'ex-db-rdl', pillar: 'Hinge', equipment: 'dumbbell', role: 'compound' },
  WORKOUT_B[4], // Seated leg curl
  { name: 'Seated Calf Raise', exerciseId: 'ex-seated-calf-raise', pillar: 'Squat', equipment: 'machine', role: 'isolation' },
];

const DAYS: ProgramWorkoutTemplate['dayOfWeek'][] = ['Monday', 'Wednesday', 'Friday', 'Saturday'];

function liftTemplate(
  workoutNumber: number,
  week: number,
  dayIdx: number,
  title: string,
  splitDay: ProgramWorkoutTemplate['splitDay'],
  exercises: StarterExercise[],
  goal: GoalPhase,
  groups: string[][] = []
): ProgramWorkoutTemplate {
  const phase = starterPhaseForWeek(week);
  const codes = orderCodes(exercises, groups);
  return {
    workoutNumber,
    week,
    dayOfWeek: DAYS[dayIdx],
    phase,
    title,
    splitDay,
    kind: 'lift',
    exercises: exercises.map((ex, idx) => toTemplate(ex, codes[idx], week, goal)),
  };
}

/**
 * The 24 sessions for a goal and layout.
 * - 'lift3_active1': each week is 3 full-body workouts (A B A, then B A B, so nothing is trained two
 *   days running) and 1 active day.
 * - 'lift4': each week is Upper A, Lower A, Upper B, Lower B.
 */
export function buildStarterTemplates(goal: GoalPhase, layout: StarterLayout = 'lift3_active1'): ProgramWorkoutTemplate[] {
  if (!STARTER_REP_RANGES[goal]) goal = 'Lean Bulk';
  const templates: ProgramWorkoutTemplate[] = [];
  let liftIndex = 0;
  for (let week = 1; week <= STARTER_WEEKS; week++) {
    for (let slot = 0; slot < STARTER_SESSIONS_PER_WEEK; slot++) {
      const workoutNumber = (week - 1) * STARTER_SESSIONS_PER_WEEK + slot + 1;
      if (layout === 'lift4') {
        const days: [string, ProgramWorkoutTemplate['splitDay'], StarterExercise[]][] = [
          ['Upper Body A', 'Upper', UPPER_A],
          ['Lower Body A', 'Legs', LOWER_A],
          ['Upper Body B', 'Upper', UPPER_B],
          ['Lower Body B', 'Legs', LOWER_B],
        ];
        const [title, split, exercises] = days[slot];
        templates.push(liftTemplate(workoutNumber, week, slot, title, split, exercises, goal));
      } else if (slot === 3) {
        templates.push({
          workoutNumber,
          week,
          dayOfWeek: 'Saturday',
          phase: starterPhaseForWeek(week),
          title: 'Active Day',
          splitDay: 'Legs',
          kind: 'active',
          exercises: [],
        });
      } else {
        const isA = liftIndex % 2 === 0;
        liftIndex++;
        templates.push(
          // splitDay isn't used for full-body sessions; recovery follows each exercise's muscles.
          liftTemplate(workoutNumber, week, slot, isA ? 'Full Body A' : 'Full Body B', isA ? 'Push' : 'Pull', isA ? WORKOUT_A : WORKOUT_B, goal, FULL_BODY_GROUPS)
        );
      }
    }
  }
  return templates;
}

const planCache = new Map<string, TrainingPlan>();

/** The starter plan for the athlete's goal and layout (one shared object per combination). */
export function buildStarterPlan(goal: GoalPhase, layout: StarterLayout = 'lift3_active1'): TrainingPlan {
  const cacheKey = `${goal}|${layout}`;
  const cached = planCache.get(cacheKey);
  if (cached) return cached;
  const planGoal: GoalPhase = STARTER_REP_RANGES[goal] ? goal : 'Lean Bulk';
  const plan: TrainingPlan = {
    id: layout === 'lift4' ? 'starter_4day' : 'starter_6wk',
    name: '6-Week Starter Program',
    workoutsPerWeek: STARTER_SESSIONS_PER_WEEK,
    templates: buildStarterTemplates(planGoal, layout),
    phases: starterPhases(planGoal),
    targetRirForPhase: (phase) => blockRir(phase === 1 ? 4 : phase === 2 ? 5 : 6, planGoal).finalRir,
    blockRirForWeek: (week) => blockRir(week, planGoal),
    followsBlock: true,
  };
  planCache.set(cacheKey, plan);
  return plan;
}
