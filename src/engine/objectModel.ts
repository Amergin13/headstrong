/**
 * Treise's object model (OOUX): the objects athletes see, what each is made of, how they relate,
 * and the actions that change them. This file is the single source for those definitions.
 *
 * - Screens, the AI Coach's context and its tools describe the same objects; the coherence suite
 *   (85) checks that every coach tool is an action here and that the coach's context validates
 *   against these objects.
 * - Calculations stay in their engines; an attribute names the engine function that owns it
 *   (`calculatedBy`) instead of re-implementing it.
 * - Storage is unchanged: `storedIn` says where an object is saved today (no migration).
 */
import type { CoachToolName } from './types';

export type ObjectType =
  | 'Athlete'
  | 'Program'
  | 'Phase'
  | 'Week'
  | 'Workout'
  | 'Exercise'
  | 'Set'
  | 'Muscle'
  | 'Joint'
  | 'Goal'
  | 'ExerciseNote'
  | 'Memory'
  | 'BiometricReading'
  | 'ActiveDay'
  | 'StrengthStandard';

/** Where an attribute's value comes from. */
export type AttributeSource =
  /** Entered or logged by the athlete (or synced from their devices). */
  | 'logged'
  /** Curated exercise-library data that a person has checked. */
  | 'reviewed'
  /** Curated library data inferred from names and movement patterns, not yet checked. */
  | 'inferred'
  /** Worked out by an engine from other data. */
  | 'calculated'
  /** A setting the athlete chose. */
  | 'setting';

export interface AttributeDefinition {
  source: AttributeSource;
  /** The engine function or constant that owns a calculated attribute. */
  calculatedBy?: string;
}

export interface RelationshipDefinition {
  relation: string;
  to: ObjectType;
  cardinality: '1:1' | '1:many' | 'many:many';
}

export interface ObjectDefinition {
  type: ObjectType;
  /** Plain-English description, as an athlete would understand it. */
  description: string;
  /** Where the object is saved today (or 'derived' when it is built from other objects). */
  storedIn: string;
  attributes: Record<string, AttributeDefinition>;
  relationships: RelationshipDefinition[];
  /** How screens show this object (the coach can read every object). See UiExposure. */
  exposure: UiExposure;
  /** For 'inContext' objects: the objects whose screens show it. */
  shownOn?: ObjectType[];
}

/**
 * How much of an object or topic the screens show. The AI Coach can read and explain all of them.
 * - 'destination': it has its own card, screen or sheet.
 * - 'inContext': it appears only as a line or value inside another object's card, and only when it
 *   changes what that object means today. Never its own card, tab or page.
 * - 'coachOnly': no card, tab or page; the coach references it in answers.
 */
export type UiExposure = 'destination' | 'inContext' | 'coachOnly';

export const OBJECT_MODEL: Record<ObjectType, ObjectDefinition> = {
  Athlete: {
    type: 'Athlete',
    description: 'The person training: their goal, units, location, kit and what the coach remembers.',
    storedIn: 'UserProfile (treise_profile)',
    attributes: {
      goalPhase: { source: 'setting' },
      weightUnit: { source: 'setting' },
      activeLocation: { source: 'setting' },
      homeEquipment: { source: 'setting' },
      bodyweightKg: { source: 'calculated', calculatedBy: 'getLatestBodyweightEma' },
      readiness: { source: 'calculated', calculatedBy: 'calculateDailyReadiness' },
      streakDays: { source: 'calculated', calculatedBy: 'computeTrainingStreak' },
    },
    relationships: [
      { relation: 'FOLLOWS', to: 'Program', cardinality: '1:many' },
      { relation: 'PURSUES', to: 'Goal', cardinality: '1:many' },
      { relation: 'LOGS', to: 'Workout', cardinality: '1:many' },
      { relation: 'LOGS', to: 'ActiveDay', cardinality: '1:many' },
      { relation: 'RECORDS', to: 'BiometricReading', cardinality: '1:many' },
      { relation: 'REMEMBERS', to: 'Memory', cardinality: '1:many' },
      { relation: 'COMPARED_WITH', to: 'StrengthStandard', cardinality: '1:many' },
      { relation: 'WRITES', to: 'ExerciseNote', cardinality: '1:many' },
    ],
    exposure: 'destination',
  },
  Program: {
    type: 'Program',
    description: 'A 6-week plan of workouts for the athlete’s goal, with their edits to it.',
    storedIn: 'trainingPlans.ts templates + UserProfile.programOverrides / customPlans',
    attributes: {
      name: { source: 'setting' },
      goal: { source: 'setting' },
      shape: { source: 'calculated', calculatedBy: 'describePlanShape' },
      position: { source: 'calculated', calculatedBy: 'getNextProgramWorkoutNumber' },
      overview: { source: 'calculated', calculatedBy: 'buildPlanOverview' },
    },
    relationships: [
      { relation: 'CONTAINS', to: 'Phase', cardinality: '1:many' },
      { relation: 'CONTAINS', to: 'Workout', cardinality: '1:many' },
    ],
    exposure: 'destination',
  },
  Phase: {
    type: 'Phase',
    description: 'A run of weeks in the program with one intention: calibration, accumulation, intensification or realisation.',
    storedIn: 'derived',
    attributes: {
      name: { source: 'calculated', calculatedBy: 'BLOCK_PHASE_LABEL' },
      purpose: { source: 'calculated', calculatedBy: 'BLOCK_PHASE_PURPOSE' },
      description: { source: 'calculated', calculatedBy: 'BLOCK_PHASE_DESCRIPTION' },
    },
    relationships: [{ relation: 'CONTAINS', to: 'Week', cardinality: '1:many' }],
    exposure: 'inContext',
    shownOn: ['Program'],
  },
  Week: {
    type: 'Week',
    description: 'One week of the program: what it asks (sets and effort) and the sets per muscle it adds up to.',
    storedIn: 'derived',
    attributes: {
      rule: { source: 'calculated', calculatedBy: 'describePlanWeek' },
      plannedSets: { source: 'calculated', calculatedBy: 'plannedWeeklyMuscleSets' },
      loggedSets: { source: 'calculated', calculatedBy: 'activePlanWeekVolume' },
    },
    relationships: [
      { relation: 'CONTAINS', to: 'Workout', cardinality: '1:many' },
      { relation: 'TARGETS', to: 'Muscle', cardinality: 'many:many' },
    ],
    exposure: 'inContext',
    shownOn: ['Program', 'Workout'],
  },
  Workout: {
    type: 'Workout',
    description: 'One training session: planned, in progress or finished.',
    storedIn: 'treise_workouts_v3 / active workout',
    attributes: {
      name: { source: 'setting', calculatedBy: 'planWorkoutLabel' },
      location: { source: 'setting' },
      completed: { source: 'logged' },
      durationMinutes: { source: 'calculated' },
    },
    relationships: [{ relation: 'CONTAINS', to: 'Exercise', cardinality: 'many:many' }],
    exposure: 'destination',
  },
  Exercise: {
    type: 'Exercise',
    description: 'A movement from the library, and each time it is done in a workout.',
    storedIn: 'SEED_EXERCISES + custom exercises; ExerciseSession inside a Workout',
    attributes: {
      primaryMuscle: { source: 'inferred' },
      secondaryMuscles: { source: 'inferred' },
      joints: { source: 'inferred', calculatedBy: 'getExerciseBiomechanicalMeta' },
      equipmentNeeded: { source: 'inferred', calculatedBy: 'resolveExerciseMetadata' },
      estimatedMaxKg: { source: 'calculated', calculatedBy: 'bestSessionE1rmKg' },
      swapOptions: { source: 'calculated', calculatedBy: 'rankSwapRecommendations' },
      brief: { source: 'calculated', calculatedBy: 'buildGoalDrivenLine1' },
    },
    relationships: [
      { relation: 'HAS', to: 'Set', cardinality: '1:many' },
      { relation: 'TRAINS', to: 'Muscle', cardinality: 'many:many' },
      { relation: 'INVOLVES', to: 'Joint', cardinality: 'many:many' },
      { relation: 'NOTED_IN', to: 'ExerciseNote', cardinality: '1:many' },
    ],
    exposure: 'destination',
  },
  Set: {
    type: 'Set',
    description: 'One set of an exercise: weight, reps or time, effort, and whether it is done.',
    storedIn: 'WorkoutSet inside an ExerciseSession',
    attributes: {
      weightKg: { source: 'logged', calculatedBy: 'setWeightKg' },
      reps: { source: 'logged' },
      rir: { source: 'logged' },
      countsTowardsStrength: { source: 'calculated', calculatedBy: 'isStrengthSet' },
    },
    relationships: [],
    exposure: 'inContext',
    shownOn: ['Exercise'],
  },
  Muscle: {
    type: 'Muscle',
    description:
      'A muscle group: the sets that train it each week (on a plan, each plan week’s planned sets), its size where measured, and strength from the exercises whose primary muscle it is (the Body lens on Progress).',
    storedIn: 'derived',
    attributes: {
      weeklySets: { source: 'calculated', calculatedBy: 'activePlanWeekVolume' },
      setsByPlanWeek: { source: 'calculated', calculatedBy: 'planWeekHistory' },
      targetRange: { source: 'calculated', calculatedBy: 'HYPERTROPHY_VOLUME_LANDMARKS' },
      strengthLifts: { source: 'calculated', calculatedBy: 'buildMuscleProgress' },
      size: { source: 'logged' },
    },
    relationships: [],
    exposure: 'destination',
  },
  Joint: {
    type: 'Joint',
    description: 'A joint whose weekly load is estimated from the exercises that involve it.',
    storedIn: 'derived',
    attributes: {
      weeklyLoad: { source: 'calculated', calculatedBy: 'buildAthleteKnowledgeGraph' },
    },
    relationships: [],
    exposure: 'coachOnly',
  },
  Goal: {
    type: 'Goal',
    description: 'Something the athlete is working towards: sessions a week, a lift level, steps.',
    storedIn: 'UserProfile.goalSettings (built by buildAthleteGoals)',
    attributes: {
      progress: { source: 'calculated', calculatedBy: 'buildAthleteGoals' },
    },
    relationships: [{ relation: 'MEASURED_BY', to: 'Exercise', cardinality: 'many:many' }],
    exposure: 'destination',
  },
  ExerciseNote: {
    type: 'ExerciseNote',
    description: 'What the athlete wrote on an exercise in a workout.',
    storedIn: 'ExerciseSession.athleteNotes',
    attributes: {
      text: { source: 'logged' },
      reportsPain: { source: 'calculated', calculatedBy: 'reportsPainOrDiscomfort' },
    },
    relationships: [{ relation: 'ABOUT', to: 'Exercise', cardinality: 'many:many' }],
    exposure: 'inContext',
    shownOn: ['Exercise'],
  },
  Memory: {
    type: 'Memory',
    description: 'A fact the athlete asked the coach to remember (an injury, a preference, kit).',
    storedIn: 'UserProfile.athleteMemories',
    attributes: {
      category: { source: 'logged' },
      bodyParts: { source: 'calculated', calculatedBy: 'detectBodyParts' },
    },
    relationships: [{ relation: 'RESTRICTS', to: 'Exercise', cardinality: 'many:many' }],
    exposure: 'inContext',
    shownOn: ['Athlete'],
  },
  BiometricReading: {
    type: 'BiometricReading',
    description: 'A weigh-in, tape measurement or wearable reading on a date.',
    storedIn: 'BiometricLog (treise_biometrics)',
    attributes: {
      bodyweightKg: { source: 'logged' },
      sleepHours: { source: 'logged' },
      hrv: { source: 'logged' },
    },
    relationships: [{ relation: 'SETS_READINESS_FOR', to: 'Workout', cardinality: '1:many' }],
    exposure: 'destination',
  },
  StrengthStandard: {
    type: 'StrengthStandard',
    description: 'A published strength level for a movement (Kilgore, Poliquin) that a lift is compared with.',
    storedIn: 'kilgoreStandards.ts / strengthStandards.ts',
    attributes: {
      level: { source: 'calculated', calculatedBy: 'buildMovementStandards' },
    },
    relationships: [],
    exposure: 'destination',
  },
  ActiveDay: {
    type: 'ActiveDay',
    description: 'A non-lifting session such as a run or ride that counts as the plan’s active day.',
    storedIn: 'treise_activities_v1',
    attributes: {
      minutes: { source: 'logged' },
    },
    relationships: [],
    exposure: 'inContext',
    shownOn: ['Week'],
  },
};

/**
 * Insight topics that are not objects of their own. Each names where it may appear and how the coach
 * reads it. Nothing here gets a card, tab or page: in-context topics add a line to the object they
 * change, and coach-only topics live in the coach's answers. (This replaced the Training insights page.)
 */
export interface ExposureTopic {
  id: string;
  topic: string;
  exposure: Exclude<UiExposure, 'destination'>;
  shownOn?: ObjectType[];
  /** What a screen may show, in plain words. */
  onScreen: string;
  /** Where the coach reads it. */
  coachReads: string;
}

export const UI_EXPOSURE_TOPICS: ExposureTopic[] = [
  {
    id: 'recovery',
    topic: 'Recovery and readiness (sleep, HRV, watch recovery, muscles still recovering)',
    exposure: 'inContext',
    shownOn: ['Workout'],
    onScreen:
      'Only when it changes today’s workout: one advisory line on the Workout with the 1-tap lighter weight. No recovery score, bars or a card that says there is no data.',
    coachReads: 'buildCoachSystemPrompt (recovery level, watch readings when asked), answerShouldTrain',
  },
  {
    id: 'joint-load',
    topic: 'Estimated weekly joint load and spinal (axial) load',
    exposure: 'coachOnly',
    onScreen: 'Nothing. The joints an exercise uses stay a fact on the Exercise sheet.',
    coachReads: 'buildCoachSystemPrompt (“Joint load: …”), deriveContraindicationEdges',
  },
  {
    id: 'full-stretch-share',
    topic: 'Share of the week’s sets done at long muscle length',
    exposure: 'coachOnly',
    onScreen: 'Nothing.',
    coachReads: 'buildCoachSystemPrompt (insights from buildAthleteKnowledgeGraph)',
  },
  {
    id: 'science-library',
    topic: 'The exercise-science library: how weights, sets and recovery are worked out',
    exposure: 'coachOnly',
    onScreen: 'Nothing. A line on an object may say what a rule did today, never the library itself.',
    coachReads: 'EXERCISE_SCIENCE_KNOWLEDGE_BASE in aiAssistantService answers',
  },
  {
    id: 'volume-headroom',
    topic: 'Room for more weekly sets on a muscle',
    exposure: 'inContext',
    shownOn: ['Week'],
    onScreen: 'Off a plan only, on the week’s sets per muscle. On a plan the plan week sets the sets, so it never suggests adding sets.',
    coachReads: 'buildCoachSystemPrompt (weekly volume against getGoalAdaptedVolumeRange)',
  },
  {
    id: 'exercise-notes',
    topic: 'The athlete’s own notes on an exercise over time',
    exposure: 'inContext',
    shownOn: ['Exercise'],
    onScreen: 'On the Exercise sheet’s history, next to the session each note was written in.',
    coachReads: 'buildCoachSystemPrompt (exerciseNotesHistory, local only)',
  },
  {
    id: 'bodyweight-training',
    topic: 'Progressing bodyweight exercises while away from kit',
    exposure: 'inContext',
    shownOn: ['Workout'],
    onScreen: 'On the Workout when the location has no kit: how today’s exercises get harder without weight.',
    coachReads: 'buildCoachSystemPrompt (location and exercises)',
  },
];

/** When an action asks before it changes anything. */
export type ActionConfirmation =
  /** Applies at once, with 1-tap undo. */
  | 'undo'
  /** Destructive or wide-reaching: shows a confirmation card first whenever it would discard logged progress or rewrite the program. */
  | 'confirm';

export interface ActionDefinition {
  id: CoachToolName;
  /** The object the action changes. */
  object: ObjectType;
  label: string;
  /** What it changes: today's workout only, the whole program, the athlete's settings, or the log. */
  scope: 'today' | 'program' | 'profile' | 'log';
  confirmation: ActionConfirmation;
}

/**
 * Every change the athlete (or the AI Coach on their behalf) can make. Each coach tool in
 * `COACH_TOOL_DECLARATIONS` must be one of these, and the coach only runs one when the athlete
 * asked for an action, never in answer to a question.
 */
export const ACTIONS: ActionDefinition[] = [
  { id: 'swap_exercise', object: 'Exercise', label: 'Swap exercise', scope: 'today', confirmation: 'undo' },
  { id: 'modify_workout_exercises', object: 'Workout', label: 'Add or remove exercises', scope: 'today', confirmation: 'undo' },
  { id: 'adjust_workout_volume', object: 'Workout', label: 'Adjust sets', scope: 'today', confirmation: 'undo' },
  { id: 'reorder_workout_exercises', object: 'Workout', label: 'Reorder exercises', scope: 'today', confirmation: 'undo' },
  { id: 'switch_location', object: 'Workout', label: 'Change location', scope: 'today', confirmation: 'undo' },
  { id: 'override_recovery_gate', object: 'Workout', label: 'Train anyway', scope: 'today', confirmation: 'confirm' },
  { id: 'log_workout_set', object: 'Set', label: 'Log a set', scope: 'log', confirmation: 'undo' },
  { id: 'update_exercise_note', object: 'ExerciseNote', label: 'Save a note', scope: 'log', confirmation: 'undo' },
  { id: 'log_rest_day', object: 'ActiveDay', label: 'Log a rest day', scope: 'log', confirmation: 'undo' },
  { id: 'log_entry', object: 'BiometricReading', label: 'Log a measurement', scope: 'log', confirmation: 'undo' },
  { id: 'modify_program', object: 'Program', label: 'Change the program', scope: 'program', confirmation: 'confirm' },
  { id: 'rebalance_program', object: 'Program', label: 'Rebalance the program', scope: 'program', confirmation: 'confirm' },
  { id: 'switch_program', object: 'Program', label: 'Switch program', scope: 'program', confirmation: 'undo' },
  { id: 'reset_program', object: 'Program', label: 'Restart the program', scope: 'program', confirmation: 'confirm' },
  { id: 'switch_goal_phase', object: 'Athlete', label: 'Change goal', scope: 'profile', confirmation: 'undo' },
  { id: 'update_goals', object: 'Goal', label: 'Set a goal', scope: 'profile', confirmation: 'undo' },
  { id: 'update_progress_widgets', object: 'Athlete', label: 'Change Progress cards', scope: 'profile', confirmation: 'undo' },
  { id: 'update_home_equipment', object: 'Athlete', label: 'Update home kit', scope: 'profile', confirmation: 'undo' },
  { id: 'update_athlete_profile', object: 'Athlete', label: 'Update profile', scope: 'profile', confirmation: 'undo' },
  { id: 'save_athlete_memory', object: 'Memory', label: 'Remember this', scope: 'profile', confirmation: 'undo' },
  { id: 'delete_athlete_memory', object: 'Memory', label: 'Forget this', scope: 'profile', confirmation: 'confirm' },
];

export function actionFor(id: string): ActionDefinition | undefined {
  return ACTIONS.find((a) => a.id === id);
}

/**
 * Whether a model's tool call may run for this message. Questions ("What should I…?", "Is my…?")
 * never change data; requests ("Swap…", "Can you…", "I only have 30 minutes, shorten it") may.
 */
export function messageAllowsActions(message: string): boolean {
  const lower = message.toLowerCase().trim();
  // Pure advice, opinion, or explanation questions never trigger mutations — even when phrased politely
  // ("Would you recommend...", "Can you explain...", "What should I eat, please?").
  const adviceOrExplanation =
    /^(?:(?:can|could|would|will)\s+you\s+(?:please\s+)?|please\s+)?(?:recommend|suggest|advise|explain|tell\s+me|describe|walk\s+me\s+through|help\s+me\s+understand)\b/.test(
      lower
    ) ||
    /^(?:what|which|how|why|when|where|who|should\s+i|can\s+i|could\s+i|do\s+i|did\s+i|am\s+i|are\s+my|is\s+my|is\s+it|is\s+there|if\s+i|any\s+(?:tips|thoughts|advice))\b/.test(
      lower
    );
  if (adviceOrExplanation) return false;
  const politeRequest = /^(?:can|could|would|will)\s+you\b|\bplease\b/.test(lower);
  if (politeRequest) return true;
  return !/\?\s*$/.test(lower);
}

/** Relationships as from → to pairs (for the design-system showcase and the coach context). */
export function objectRelationships(types?: ObjectType[]): Array<{ from: ObjectType; relation: string; to: ObjectType; cardinality: RelationshipDefinition['cardinality'] }> {
  const pick = types ? new Set(types) : undefined;
  return (Object.values(OBJECT_MODEL) as ObjectDefinition[]).flatMap((o) =>
    (pick && !pick.has(o.type) ? [] : o.relationships)
      .filter((r) => !pick || pick.has(r.to))
      .map((r) => ({ from: o.type, relation: r.relation, to: r.to, cardinality: r.cardinality }))
  );
}

/** A small JSON-schema check (type, enum, required, properties, additionalProperties, items, min/max). */
export function schemaProblems(value: unknown, schema: Record<string, unknown>, at = '$'): string[] {
  const problems: string[] = [];
  const types = schema.type === undefined ? [] : Array.isArray(schema.type) ? (schema.type as string[]) : [schema.type as string];
  const actual = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
  if (types.length && !types.includes(actual)) return [`${at} is ${actual}, expected ${types.join('|')}`];
  if (Array.isArray(schema.enum) && !(schema.enum as unknown[]).includes(value)) problems.push(`${at} = ${String(value)} is not one of ${(schema.enum as unknown[]).join(', ')}`);
  if (typeof value === 'number') {
    if (typeof schema.minimum === 'number' && value < schema.minimum) problems.push(`${at} below ${schema.minimum}`);
    if (typeof schema.maximum === 'number' && value > schema.maximum) problems.push(`${at} above ${schema.maximum}`);
  }
  if (actual === 'object' && value && schema.properties) {
    const obj = value as Record<string, unknown>;
    const props = schema.properties as Record<string, Record<string, unknown>>;
    for (const req of (schema.required as string[] | undefined) ?? []) if (!(req in obj)) problems.push(`${at}.${req} is missing`);
    for (const [k, v] of Object.entries(obj)) {
      if (props[k]) problems.push(...schemaProblems(v, props[k], `${at}.${k}`));
      else if (schema.additionalProperties === false && v !== undefined) problems.push(`${at}.${k} is not in the schema`);
    }
  }
  if (actual === 'array' && schema.items) (value as unknown[]).forEach((v, i) => problems.push(...schemaProblems(v, schema.items as Record<string, unknown>, `${at}[${i}]`)));
  return problems;
}
