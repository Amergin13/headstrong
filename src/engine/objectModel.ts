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
import type { CoachToolName, WeekdayShort } from './types';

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
  | 'StrengthStandard'
  | 'Meal'
  | 'Food';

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
  /** What the athlete may call it (see AthleteTerms). The coach reads messages only through these. */
  terms?: AthleteTerms;
  /** The Body chart that draws it (a buildCompositionCharts id), so the coach can show it. */
  chart?: string;
}

/**
 * The words athletes use for an object, attribute or instance, so "losing weight", "my scale",
 * "lean mass" and "belly" all reach the same thing on screens and in the coach. Whole words or
 * phrases, lower case. A term in one of the `when…` lists also names something else, so it counts
 * only with that context.
 */
export interface AthleteTerms {
  /** Always mean this ("body fat", "weigh-in", "waist"). */
  always: string[];
  /** Mean this only next to a measuring word ("chest measurement"); otherwise the Muscle. */
  whenMeasured?: string[];
  /** Mean this only next to a word for change ("losing fat", "gaining muscle"). */
  whenChanging?: string[];
  /** Mean this unless an exercise or a lift's weight is named ("my weight", not "my bench weight"). */
  whenNoLift?: string[];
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
  /** What the athlete may call the object itself ("sets", "reps"). */
  terms?: AthleteTerms;
  /** Named instances athletes refer to (each muscle group), with their words. */
  instances?: Record<string, { label: string; terms: AthleteTerms; specific?: boolean }>;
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
    description: 'The person training: their goal, units, location, kit, training days and what the coach remembers.',
    storedIn: 'UserProfile (treise_profile)',
    attributes: {
      goalPhase: { source: 'setting' },
      weightUnit: { source: 'setting' },
      activeLocation: { source: 'setting' },
      homeEquipment: { source: 'setting' },
      // The usual week. "Every week" words make a day change lasting rather than this week's only.
      trainingDays: {
        source: 'setting',
        calculatedBy: 'trainingDaysOf',
        terms: {
          always: ['training days', 'training day', 'gym days', 'gym day', 'lifting days', 'workout days', 'days i train', 'days i lift', 'days i work out', 'days i can train', 'usual days', 'can only', 'only train', 'only lift', 'only work out', 'every week', 'each week', 'from now on', 'going forward', 'from next week', 'for good', 'permanently', 'any more', 'anymore', 'no longer', 'always', 'normally', 'usually'],
        },
      },
      // One week only (Program > This week): the usual days stay and next week goes back to them.
      weekDayChanges: {
        source: 'setting',
        calculatedBy: 'weekChangesFor',
        terms: {
          always: ['this week only', 'only this week', 'just this week', 'for this week', 'this week', 'this weekend', 'just this once', 'just once', 'this time', 'one-off', 'one off', 'this coming', 'this mon', 'this monday', 'this tue', 'this tues', 'this tuesday', 'this wed', 'this wednesday', 'this thu', 'this thurs', 'this thursday', 'this fri', 'this friday', 'this sat', 'this saturday', 'this sun', 'this sunday'],
        },
      },
      bodyweightKg: { source: 'calculated', calculatedBy: 'getLatestBodyweightEma' },
      readiness: { source: 'calculated', calculatedBy: 'calculateDailyReadiness' },
      streakDays: { source: 'calculated', calculatedBy: 'computeTrainingStreak' },
    },
    relationships: [
      { relation: 'FOLLOWS', to: 'Program', cardinality: '1:many' },
      { relation: 'PURSUES', to: 'Goal', cardinality: '1:many' },
      { relation: 'LOGS', to: 'Workout', cardinality: '1:many' },
      { relation: 'LOGS', to: 'ActiveDay', cardinality: '1:many' },
      { relation: 'EATS', to: 'Meal', cardinality: '1:many' },
      { relation: 'RECORDS', to: 'BiometricReading', cardinality: '1:many' },
      { relation: 'REMEMBERS', to: 'Memory', cardinality: '1:many' },
      { relation: 'COMPARED_WITH', to: 'StrengthStandard', cardinality: '1:many' },
      { relation: 'WRITES', to: 'ExerciseNote', cardinality: '1:many' },
    ],
    exposure: 'destination',
  },
  Program: {
    type: 'Program',
    description: 'A 6-week program of workouts for the athlete’s goal, with their edits to it.',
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
      // Week 1 (one set fewer) and the deload (about half) have fewer sets on purpose: read as planned, never as short.
      lighterWeek: { source: 'calculated', calculatedBy: 'lighterBlockWeek' },
    },
    relationships: [
      { relation: 'CONTAINS', to: 'Workout', cardinality: '1:many' },
      { relation: 'TARGETS', to: 'Muscle', cardinality: 'many:many' },
    ],
    exposure: 'inContext',
    shownOn: ['Program', 'Workout'],
    // The days of a week, as athletes name them ("Mondays", "weds", "this weekend"); read by weekdaysNamedIn.
    instances: {
      Mon: { label: 'Mon', terms: { always: ['mondays', 'monday', 'mon', 'this mon', 'this monday', 'weekdays'] } },
      Tue: { label: 'Tue', terms: { always: ['tuesdays', 'tuesday', 'tues', 'tue', 'this tue', 'this tues', 'this tuesday', 'weekdays'] } },
      Wed: { label: 'Wed', terms: { always: ['wednesdays', 'wednesday', 'weds', 'wed', 'this wed', 'this wednesday', 'weekdays'] } },
      Thu: { label: 'Thu', terms: { always: ['thursdays', 'thursday', 'thurs', 'thur', 'thu', 'this thu', 'this thurs', 'this thursday', 'weekdays'] } },
      Fri: { label: 'Fri', terms: { always: ['fridays', 'friday', 'fri', 'this fri', 'this friday', 'weekdays'] } },
      Sat: { label: 'Sat', terms: { always: ['saturdays', 'saturday', 'sat', 'this sat', 'this saturday', 'weekends', 'weekend', 'this weekend'] } },
      Sun: { label: 'Sun', terms: { always: ['sundays', 'sunday', 'sun', 'this sun', 'this sunday', 'weekends', 'weekend', 'this weekend'] } },
    },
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
    // Movement words, so "my bench weight" is a lift even before findExerciseNamed names the exercise.
    terms: {
      always: ['exercises', 'exercise', 'bench', 'squats', 'squat', 'deadlifts', 'deadlift', 'rdl', 'ohp', 'presses', 'press', 'rows', 'row', 'curls', 'curl', 'raises', 'raise', 'pulldowns', 'pulldown', 'pull-ups', 'pull-up', 'pullups', 'pullup', 'chin-ups', 'chin-up', 'chinups', 'chinup', 'dips', 'dip', 'lunges', 'lunge', 'extensions', 'extension', 'flyes', 'flye', 'flys', 'fly', 'pushdowns', 'pushdown', 'thrusts', 'thrust', 'push-ups', 'push-up', 'pushups', 'pushup'],
    },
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
    terms: { always: ['sets', 'reps', 'rep', 'set of'] },
    attributes: {
      // A lift's weight: the reason plain "weight" is not always bodyweight.
      weightKg: { source: 'logged', calculatedBy: 'setWeightKg', terms: { always: ['working weight', 'weights', 'load', 'loads', 'plates', 'on the bar', 'lifting', 'lift', 'lifts'] } },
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
      'A muscle group: the sets that train it each week (on a program, each program week’s planned sets), its size where measured, and strength from the exercises whose primary muscle it is (the Body lens on Progress).',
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
    // Keys match MuscleProgress / the knowledge graph's muscle keys.
    instances: {
      Chest: { label: 'Chest', terms: { always: ['chest', 'pecs', 'pec'] } },
      Back: { label: 'Back', terms: { always: ['back', 'lats', 'lat', 'traps', 'trap', 'upper back'] } },
      SideDelts: { label: 'Side delts', terms: { always: ['side delts', 'side delt', 'side shoulders', 'lateral delts', 'shoulders', 'shoulder', 'delts', 'delt'] } },
      RearDelts: { label: 'Rear delts', terms: { always: ['rear delts', 'rear delt', 'rear shoulders', 'posterior delts', 'shoulders', 'shoulder', 'delts', 'delt'] } },
      FrontDelts: { label: 'Front delts', terms: { always: ['front delts', 'front delt', 'front shoulders', 'anterior delts', 'shoulders', 'shoulder', 'delts', 'delt'] } },
      Biceps: { label: 'Biceps', terms: { always: ['biceps', 'bicep', 'bis', 'arms', 'arm', 'guns'] } },
      Triceps: { label: 'Triceps', terms: { always: ['triceps', 'tricep', 'tris', 'arms', 'arm', 'guns'] } },
      Core: { label: 'Core', terms: { always: ['core', 'abs', 'six pack', 'six-pack'] } },
      Quads: { label: 'Quads', terms: { always: ['quads', 'quad', 'quadriceps', 'front thighs', 'front thigh', 'legs', 'leg'] } },
      Hamstrings: { label: 'Hamstrings', terms: { always: ['hamstrings', 'hamstring', 'hams', 'back of my legs', 'legs', 'leg'] } },
      Glutes: { label: 'Glutes', terms: { always: ['glutes', 'glute', 'butt', 'bum', 'legs', 'leg'] } },
      Calves: { label: 'Calves', terms: { always: ['calves', 'calf', 'legs', 'leg'] } },
    },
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
      // What the chosen goal can realistically deliver over the plan (weight, waist, body fat, main
      // lifts), carried by the knowledge graph as `goalExpectation`.
      expectation: {
        source: 'calculated',
        calculatedBy: 'buildGoalExpectationProfile',
        terms: {
          always: [
            'realistic',
            'realistically',
            'unrealistic',
            'achievable',
            'doable',
            'attainable',
            'expectations',
            'what can i expect',
            'what should i expect',
            'what to expect',
            'possible to lose',
            'possible to gain',
            'possible to build',
            'can i lose',
            'can i gain',
            'can i build',
            'can i put on',
            'can i drop',
            'how much can i lose',
            'how much can i gain',
            'how much muscle can i',
            'how much stronger can i',
            'how fast can i',
            'how quickly can i',
          ],
        },
      },
      // Whether the athlete is ahead, in line or behind that, since the plan began.
      tracking: { source: 'calculated', calculatedBy: 'checkGoalExpectation' },
    },
    relationships: [
      { relation: 'MEASURED_BY', to: 'Exercise', cardinality: 'many:many' },
      { relation: 'JUDGED_ON', to: 'BiometricReading', cardinality: 'many:many' },
      { relation: 'PACED_BY', to: 'Program', cardinality: 'many:many' },
    ],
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
    // Keys are BiometricLog fields (and two calculated readings), so a term resolves straight to data.
    attributes: {
      bodyweightKg: {
        source: 'logged',
        chart: 'bodyweight',
        terms: {
          always: ['weight loss', 'weight gain', 'my weight', 'body weight', 'bodyweight', 'body-weight', 'weigh-ins', 'weigh-in', 'weigh ins', 'weigh in', 'weighins', 'weighin', 'weighed', 'weighing', 'weigh', 'scale weight', 'the scale', 'my scale', 'scale'],
          whenNoLift: ['weight', 'heavier', 'lighter', 'kilos', 'pounds', 'lbs', 'kg'],
        },
      },
      bodyFatPct: {
        source: 'logged',
        chart: 'body-fat',
        terms: {
          always: ['body fat percentage', 'body fat percent', 'body fat %', 'body-fat', 'body fat', 'bodyfat', 'bf%', 'bf %', 'bf', 'fat percentage', 'fat percent', 'fat %', 'fat level', 'fat loss'],
          whenChanging: ['fat', 'leaner', 'lean', 'fatter', 'shredded', 'chubby'],
        },
      },
      leanMassKg: {
        source: 'calculated',
        calculatedBy: 'buildBodyCompositionKnowledgeGraph',
        chart: 'lean-mass',
        terms: {
          always: ['lean body mass', 'lean mass', 'lbm', 'fat-free mass', 'fat free mass', 'ffm', 'muscle mass', 'skeletal muscle', 'muscle gain'],
          whenChanging: ['muscle'],
        },
      },
      composition: {
        source: 'calculated',
        calculatedBy: 'buildBodyCompositionKnowledgeGraph',
        terms: { always: ['body composition', 'body comp', 'composition', 'recomposition', 'recomp', 'physique', 'body shape', 'toned', 'fat and muscle', 'muscle and fat'] },
      },
      neckCm: { source: 'logged', chart: 'neck', terms: { always: ['neck'] } },
      shouldersCm: { source: 'logged', chart: 'shoulders', terms: { always: [], whenMeasured: ['shoulders', 'shoulder', 'shoulder width'] } },
      chestCm: { source: 'logged', chart: 'chest', terms: { always: [], whenMeasured: ['chest'] } },
      // Waist is measured at the navel, so the belly words mean it too (the old abdomen site, storage v11).
      waistCm: { source: 'logged', chart: 'waist', terms: { always: ['waistline', 'waist size', 'waist', 'belt size', 'trouser size', 'pants size', 'love handles', 'abdomen', 'stomach', 'belly button', 'belly', 'tummy', 'navel', 'gut', 'midsection', 'mid-section'] } },
      hipsCm: { source: 'logged', chart: 'hips', terms: { always: ['hips', 'hip'], whenMeasured: ['glutes', 'butt', 'bum'] } },
      bicepLeftCm: { source: 'logged', chart: 'bicep-left', terms: { always: ['left bicep', 'left biceps', 'left arm', 'bicep left', 'arm left'], whenMeasured: ['biceps', 'bicep', 'arms', 'arm'] } },
      bicepRightCm: { source: 'logged', chart: 'bicep-right', terms: { always: ['right bicep', 'right biceps', 'right arm', 'bicep right', 'arm right'], whenMeasured: ['biceps', 'bicep', 'arms', 'arm'] } },
      thighLeftCm: { source: 'logged', chart: 'thigh-left', terms: { always: ['left thigh', 'left quad', 'thigh left'], whenMeasured: ['thighs', 'thigh', 'quads', 'quad', 'legs', 'leg'] } },
      thighRightCm: { source: 'logged', chart: 'thigh-right', terms: { always: ['right thigh', 'right quad', 'thigh right'], whenMeasured: ['thighs', 'thigh', 'quads', 'quad', 'legs', 'leg'] } },
      calfLeftCm: { source: 'logged', chart: 'calf-left', terms: { always: ['left calf', 'calf left'], whenMeasured: ['calves', 'calf'] } },
      calfRightCm: { source: 'logged', chart: 'calf-right', terms: { always: ['right calf', 'calf right'], whenMeasured: ['calves', 'calf'] } },
      steps: { source: 'logged', terms: { always: ['step count', 'daily steps', 'steps', 'step'] } },
      sleepHours: { source: 'logged', terms: { always: ['sleep', 'slept', 'sleeping'] } },
      hrv: { source: 'logged', terms: { always: ['hrv', 'heart rate variability'] } },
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
  Meal: {
    type: 'Meal',
    description: 'Breakfast, lunch or any meal of the day: the foods it offers and what was eaten. Only where Nutrition shows.',
    storedIn: 'NutritionData.meals (treise_nutrition_v1)',
    attributes: {
      numbers: { source: 'calculated', calculatedBy: 'summarizeMeal' },
    },
    relationships: [{ relation: 'CONTAINS', to: 'Food', cardinality: 'many:many' }],
    exposure: 'destination',
  },
  Food: {
    type: 'Food',
    description: 'Something eaten or offered, with its calories, protein, carbs and fat for an amount.',
    storedIn: 'foodList.ts, NutritionData.foods (typed or scanned) and NutritionData.entries (eaten)',
    attributes: {
      numbers: { source: 'reviewed' },
      amount: { source: 'logged' },
    },
    relationships: [],
    exposure: 'inContext',
    shownOn: ['Meal'],
  },
  ActiveDay: {
    type: 'ActiveDay',
    description: 'A non-lifting session such as a run or ride that counts as the program’s active day.',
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
    id: 'goal-expectations',
    topic: 'What the chosen goal can realistically deliver over the program, and whether the athlete is tracking on it',
    exposure: 'inContext',
    shownOn: ['Program', 'Goal', 'BiometricReading', 'StrengthStandard'],
    onScreen:
      'One sentence where the goal is judged: the Program verdict (range and tracking), the Main goal card and the Body card (range in kg), the Strength card (main lifts). Never its own card.',
    coachReads: 'knowledgeGraph.goalExpectation (buildGoalExpectationProfile); answerGoalExpectation for a named target',
  },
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
    onScreen: 'Off a program only, on the week’s sets per muscle. On a program the program week sets the sets, so it never suggests adding sets.',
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
  /**
   * The shared functions (src/services/sessionPreparation.ts) that perform the action, called by both the
   * coach tool and the screen, so a tap and a typed request change the workout the same way. Suite 85
   * checks that coachTools.ts and a screen both call each one.
   */
  performedBy?: string[];
  /** Shared functions in performedBy that only the coach calls: the screen has no control for them (the exercise
   * menu holds details, swap and note; the plan sets the order, and an unlogged exercise is simply not done). */
  coachOnly?: string[];
}

/**
 * Every change the athlete (or the AI Coach on their behalf) can make. Each coach tool in
 * `COACH_TOOL_DECLARATIONS` must be one of these, and the coach only runs one when the athlete
 * asked for an action, never in answer to a question.
 */
export const ACTIONS: ActionDefinition[] = [
  { id: 'swap_exercise', object: 'Exercise', label: 'Swap exercise', scope: 'today', confirmation: 'undo', performedBy: ['swapExerciseInWorkout'] },
  { id: 'modify_workout_exercises', object: 'Workout', label: 'Add or remove exercises', scope: 'today', confirmation: 'undo', performedBy: ['addExerciseToWorkout', 'removeExerciseFromWorkout'], coachOnly: ['removeExerciseFromWorkout'] },
  { id: 'adjust_workout_volume', object: 'Workout', label: 'Adjust sets', scope: 'today', confirmation: 'undo' },
  { id: 'reorder_workout_exercises', object: 'Workout', label: 'Reorder exercises', scope: 'today', confirmation: 'undo', performedBy: ['moveExerciseInWorkout'], coachOnly: ['moveExerciseInWorkout'] },
  { id: 'switch_location', object: 'Workout', label: 'Change location', scope: 'today', confirmation: 'undo' },
  { id: 'override_recovery_gate', object: 'Workout', label: 'Train anyway', scope: 'today', confirmation: 'confirm' },
  { id: 'log_workout_set', object: 'Set', label: 'Log a set', scope: 'log', confirmation: 'undo', performedBy: ['recordSetUpdate'] },
  { id: 'update_exercise_note', object: 'ExerciseNote', label: 'Save a note', scope: 'log', confirmation: 'undo' },
  { id: 'log_rest_day', object: 'ActiveDay', label: 'Log a rest day', scope: 'log', confirmation: 'undo' },
  { id: 'log_entry', object: 'BiometricReading', label: 'Log a measurement', scope: 'log', confirmation: 'undo' },
  { id: 'delete_entry', object: 'BiometricReading', label: 'Remove a measurement', scope: 'log', confirmation: 'undo' },
  { id: 'log_food', object: 'Meal', label: 'Log food', scope: 'log', confirmation: 'undo', performedBy: ['applyFoodRequest'], coachOnly: ['applyFoodRequest'] },
  { id: 'remove_food', object: 'Meal', label: 'Remove food', scope: 'log', confirmation: 'undo', performedBy: ['applyFoodRequest'], coachOnly: ['applyFoodRequest'] },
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

/**
 * Changes the athlete makes on a screen that have no coach tool. With ACTIONS they are every athlete
 * change; App.tsx's commit() takes one of these, an ACTIONS id or a SYSTEM_EVENTS id for every write.
 */
export const SCREEN_ACTIONS = {
  sign_in: 'Sign in with Google',
  sign_out: 'Sign out',
  complete_onboarding: 'Finish onboarding',
  start_workout: "Start or pick today's workout",
  mark_all_sets_done: 'Mark every set done',
  lighter_day: 'Lift lighter today (low recovery)',
  planned_weights: 'Go back to the planned weights',
  finish_workout: 'Finish the workout',
  edit_past_workout: 'Edit a past workout',
  delete_past_workout: 'Delete a past workout',
  accept_suggestion: 'Accept a suggested change',
  dismiss_suggestion: 'Dismiss a suggested change',
  remove_program_edit: 'Undo one change to the program',
  clear_program_edits: 'Undo every change to the program',
  import_program: 'Import a program spreadsheet',
  delete_custom_plan: 'Delete a custom program',
  import_history: 'Import history from another app',
  import_backup: 'Import a backup file',
  set_cloud_backup: 'Turn Drive backup on or off, or back up now',
  set_coach_cloud: "Allow or decline Google's Gemini for the coach",
  restore_cloud_backup: 'Restore from Drive backup',
  set_health_connect: 'Turn Health Connect activities on or off',
  update_settings: 'Change a setting',
  delete_all_data: 'Delete all data',
  coach_change: 'A change the coach made at the athlete\'s request',
} as const;

/** Changes the app makes itself, each with why; never a decision for the athlete. */
export const SYSTEM_EVENTS = {
  repair_saved: 'Fill weights missing from an older saved workout',
  replan_for_unit: 'Re-plan an unstarted workout after kg/lb changes',
  restore_from_device_mirror: 'Reload saved data from the on-device copy after the browser cleared it',
  cloud_backup_status: 'Record a finished Drive backup',
  streak_refresh: 'Recount the streak from saved workouts',
  seed_owner_program: "Load the owner's saved program once",
  sync_plan_workout: "Keep the unstarted workout equal to the program's next one",
  recovery_replan: 'Re-plan an unstarted workout when recovery changes',
  first_back_replan: 'Re-plan a waiting workout as the first one back after a long break',
  overlay_expired: 'End a temporary location when it expires',
  undo: 'Undo the last change (1-tap undo)',
  wearable_sync: 'Readings and workouts synced from a connected wearable',
  activity_sync: 'Activities synced from Health Connect or Strava',
  apply_test_scenario: 'Local Test Lab scenario (development only)',
} as const;

export type ScreenActionId = keyof typeof SCREEN_ACTIONS;
export type SystemEventId = keyof typeof SYSTEM_EVENTS;
/** Who or what made a change to saved data: a coach tool action, a screen action or a system event. */
export type StateChangeBy = CoachToolName | ScreenActionId | SystemEventId;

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
  // A bare "yes", "ok" or "thanks" names no action. A yes to the coach's own offer is carried out by the
  // app before this point; with nothing on offer, it must never let the model repeat the last change.
  if (/^(?:yes|yeah|yep|yup|ya|sure|ok|okay|alright|fine|cool|great|nice|perfect|no|nope|nah|thanks|thank you|cheers|got it)(?:[\s,!.]+(?:please|thanks|thank you|mate))?[\s!.]*$/.test(lower)) return false;
  const politeRequest = /^(?:can|could|would|will)\s+you\b|\bplease\b/.test(lower);
  if (politeRequest) return true;
  return !/\?\s*$/.test(lower);
}

/**
 * Words that put a body part on the tape ("chest measurement", "arm size", "40 cm") rather than
 * meaning the muscle. A number with a length unit counts too (see mentionsIn).
 */
export const MEASURING_TERMS = ['how big', 'measurements', 'measurement', 'measured', 'measuring', 'measure', 'tape measure', 'tape', 'circumference', 'size', 'girth', 'cm', 'centimetres', 'centimeters', 'inches', 'inch'];

/** Words for change, by direction. "Losing", "leaner" and "put on" make "fat", "muscle" and "weight" mean the body. */
export const CHANGE_TERMS: Record<'up' | 'down' | 'any', string[]> = {
  up: ['gained', 'gaining', 'gain', 'put on', 'putting on', 'heavier', 'bigger', 'growing', 'grown', 'grow', 'build', 'building', 'built', 'bulking', 'bulk', 'increasing', 'increase', 'stronger', 'going up', 'gone up', 'up'],
  down: ['lost', 'losing', 'lose', 'loss', 'dropped', 'dropping', 'drop', 'lighter', 'smaller', 'leaner', 'slimmer', 'thinner', 'shrinking', 'cutting', 'cut', 'trimming', 'shredding', 'decreasing', 'decrease', 'weaker', 'going down', 'gone down', 'down'],
  any: ['changed', 'changing', 'change', 'trending', 'trend', 'progressing', 'progress', 'moving', 'going', 'doing', 'improving', 'improved', 'over time', 'since', 'compared'],
};

/**
 * Words for whether the athlete can train on a day. "Can't make Monday" and "busy Sunday" take a day
 * away; "free Saturday" and "can train Sunday" add one. Unavailable is read first, so "not free" is unavailable.
 */
export const AVAILABILITY_TERMS: Record<'unavailable' | 'available', string[]> = {
  unavailable: ["can't make", 'cant make', 'cannot make', "won't make", 'wont make', "can't do", 'cannot do', "can't train", 'cant train', 'cannot train', "can't lift", 'cannot lift', "can't work out", "can't get to the gym", "won't be able to", 'unable to', 'not able to', 'not free', 'not available', 'unavailable', 'no time', 'busy', 'away', 'travelling', 'traveling', 'out of town', 'on holiday', 'on vacation', 'working late', 'skip', 'drop', 'remove', 'take off', 'cancel', 'move off'],
  available: ['can make', 'can train', 'can also train', 'could train', 'can lift', 'can work out', 'can do', 'can go', 'can get to the gym', 'free', 'available', 'have time', 'got time', 'fit in', 'squeeze in', 'extra day', 'add', 'train on', 'work out on', 'lift on'],
};

/** Days named relative to today. "Tomorrow" is a day this week (or next, on a Sunday); "today" is today's workout. */
export const RELATIVE_DAY_TERMS: Record<'today' | 'tomorrow', string[]> = {
  today: ['today', 'tonight', 'this morning', 'this afternoon', 'this evening'],
  tomorrow: ['tomorrow', 'tmrw', 'tmr'],
};

/** How a term reached its target: plainly, or because of the words around it. */
export type TermContext = 'always' | 'measured' | 'changing' | 'noLift';

export interface TermHit {
  object: ObjectType;
  /** Attribute key (BiometricReading field, Set attribute) or instance key (muscle), or the object itself. */
  key: string;
  term: string;
  context: TermContext;
}

export interface MessageMentions {
  /** BiometricReading attributes named, in message order (keys are BiometricLog fields, plus 'composition'). */
  readings: string[];
  /** Muscle instances named (knowledge-graph muscle keys). */
  muscles: string[];
  /** An exercise, or a lift's weight, sets or reps, is named, so plain "weight" is the bar, not the body. */
  lift: boolean;
  measuring: boolean;
  change: 'up' | 'down' | 'any' | null;
  /** Weekdays named (Week instances), in week order. "Weekend" counts only when no Sat or Sun is named. */
  days: WeekdayShort[];
  /** Whether the athlete says they can or can't train (AVAILABILITY_TERMS). */
  availability: 'unavailable' | 'available' | null;
  /** A day named relative to today (RELATIVE_DAY_TERMS). */
  relativeDay: 'today' | 'tomorrow' | null;
  /** How long a day change lasts: this week only (Athlete.weekDayChanges) or every week (Athlete.trainingDays). */
  scope: 'thisWeek' | 'everyWeek' | null;
  hits: TermHit[];
}

const escapeTerm = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '[\\s-]+');
/** A term as a whole word or phrase; digits may touch it ("80kg", "40cm"). */
export function termsPattern(terms: string[]): string {
  return `(?<![a-z])(?:${[...terms].sort((a, b) => b.length - a.length).map(escapeTerm).join('|')})(?![a-z])`;
}
const containsTerm = (text: string, terms: string[]) => terms.length > 0 && new RegExp(termsPattern(terms)).test(text);

interface TermTarget { object: ObjectType; key: string; context: TermContext }
let termIndex: Map<string, TermTarget[]> | null = null;
function athleteTermIndex(): Map<string, TermTarget[]> {
  if (termIndex) return termIndex;
  const index = new Map<string, TermTarget[]>();
  const add = (object: ObjectType, key: string, terms?: AthleteTerms) => {
    if (!terms) return;
    const lists: Array<[TermContext, string[] | undefined]> = [
      ['always', terms.always],
      ['measured', terms.whenMeasured],
      ['changing', terms.whenChanging],
      ['noLift', terms.whenNoLift],
    ];
    for (const [context, list] of lists) {
      for (const term of list ?? []) index.set(term, [...(index.get(term) ?? []), { object, key, context }]);
    }
  };
  for (const def of Object.values(OBJECT_MODEL)) {
    add(def.type, def.type, def.terms);
    for (const [key, attr] of Object.entries(def.attributes)) add(def.type, key, attr.terms);
    for (const [key, inst] of Object.entries(def.instances ?? {})) add(def.type, key, inst.terms);
  }
  termIndex = index;
  return index;
}

/**
 * What a message is about, read through the object model's athlete terms: "am I getting leaner?" →
 * body fat; "how much weight have I lost?" → bodyweight; "my belly measurement" → waist; "chest
 * size" → the chest tape, but "chest sets" → the Chest muscle; "why are my weights lower?" → a lift,
 * not bodyweight. Longer phrases win ("rear delts" is only the rear delts; "left arm" only the left).
 * Where a term names a reading by context (measured, changing, no lift), that reading wins over the
 * muscle of the same name. Pass `liftNamed` when the caller already found an exercise in the message;
 * `measuring` when the words are known to be a tape site (a tool argument).
 */
export function mentionsIn(message: string, opts: { liftNamed?: boolean; measuring?: boolean } = {}): MessageMentions {
  let text = ` ${message.toLowerCase().replace(/[’']/g, "'").replace(/_/g, ' ')} `;
  const measuring = Boolean(opts.measuring) || containsTerm(text, MEASURING_TERMS) || /\d\s*(?:cm|in|inch|inches|")(?![a-z])/.test(text);
  const change = containsTerm(text, CHANGE_TERMS.down) ? 'down' : containsTerm(text, CHANGE_TERMS.up) ? 'up' : containsTerm(text, CHANGE_TERMS.any) ? 'any' : null;
  const index = athleteTermIndex();
  const terms = [...index.keys()].sort((a, b) => b.length - a.length);
  const found: Array<{ at: number; hits: TermHit[] }> = [];
  // Lift words first, so "weight" in "my bench weight" knows a lift is named.
  let lift = Boolean(opts.liftNamed);
  for (const term of terms) {
    const re = new RegExp(termsPattern([term]), 'g');
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      const targets = index.get(term)!;
      const applies = (t: TermTarget) =>
        t.context === 'always' || (t.context === 'measured' && measuring) || (t.context === 'changing' && change !== null) || (t.context === 'noLift' && !lift);
      const contextual = targets.filter((t) => t.context !== 'always' && applies(t));
      const chosen = contextual.length ? contextual : targets.filter((t) => t.context === 'always');
      if (!chosen.length) continue;
      if (chosen.some((t) => t.object === 'Set' || t.object === 'Exercise')) lift = true;
      found.push({ at: m.index, hits: chosen.map((t) => ({ object: t.object, key: t.key, term, context: t.context })) });
      // Consume the words so a shorter term inside them ("arm" in "left arm") cannot match again.
      text = text.slice(0, m.index) + '#'.repeat(m[0].length) + text.slice(m.index + m[0].length);
      re.lastIndex = m.index + m[0].length;
    }
  }
  // "weight" read before a later lift word: drop the bodyweight reading it gave.
  const hits = found
    .sort((a, b) => a.at - b.at)
    .flatMap((f) => f.hits)
    .filter((h) => !(lift && h.context === 'noLift'));
  const keysOf = (object: ObjectType) => [...new Set(hits.filter((h) => h.object === object).map((h) => h.key))];
  const dayHits = hits.filter((h) => h.object === 'Week');
  const weekendTerm = (t: string) => /^weekends?$/.test(t);
  const namesSatOrSun = dayHits.some((h) => (h.key === 'Sat' || h.key === 'Sun') && !weekendTerm(h.term));
  const named = new Set(dayHits.filter((h) => !(namesSatOrSun && weekendTerm(h.term))).map((h) => h.key));
  const days = (Object.keys(OBJECT_MODEL.Week.instances ?? {}) as WeekdayShort[]).filter((d) => named.has(d));
  const lower = ` ${message.toLowerCase().replace(/[’']/g, "'")} `;
  const availability = containsTerm(lower, AVAILABILITY_TERMS.unavailable) ? 'unavailable' : containsTerm(lower, AVAILABILITY_TERMS.available) ? 'available' : null;
  const relativeDay = containsTerm(lower, RELATIVE_DAY_TERMS.tomorrow) ? 'tomorrow' : containsTerm(lower, RELATIVE_DAY_TERMS.today) ? 'today' : null;
  const scope = hits.some((h) => h.key === 'weekDayChanges') ? 'thisWeek' : hits.some((h) => h.key === 'trainingDays') ? 'everyWeek' : null;
  return { readings: keysOf('BiometricReading'), muscles: keysOf('Muscle'), lift, measuring, change, days, availability, relativeDay, scope, hits };
}

/** The tape sites (BiometricLog fields, the same as BODY_MEASUREMENT_SITES), head to calf. */
export const TAPE_READINGS = ['neckCm', 'shouldersCm', 'chestCm', 'waistCm', 'hipsCm', 'bicepLeftCm', 'bicepRightCm', 'thighLeftCm', 'thighRightCm', 'calfLeftCm', 'calfRightCm'] as const;
/** Readings that describe what the body is made of (body fat, lean mass, both). */
export const COMPOSITION_READINGS = ['bodyFatPct', 'leanMassKg', 'composition'] as const;
/** Readings about the body itself (weight, composition, tape), not activity or recovery. */
export const isBodyReading = (key: string) => key === 'bodyweightKg' || (COMPOSITION_READINGS as readonly string[]).includes(key) || (TAPE_READINGS as readonly string[]).includes(key);
export const isTapeReading = (key: string) => (TAPE_READINGS as readonly string[]).includes(key);

/** The Body chart for a reading (buildCompositionCharts id); composition draws body fat and lean mass. */
export function readingCharts(key: string): string[] {
  if (key === 'composition') return ['body-fat', 'lean-mass'];
  const chart = OBJECT_MODEL.BiometricReading.attributes[key]?.chart;
  return chart ? [chart] : [];
}

/** Every term for a BiometricReading attribute (any context), for tool descriptions and log patterns. */
export function readingTerms(key: string): string[] {
  const t = OBJECT_MODEL.BiometricReading.attributes[key]?.terms;
  return t ? [...t.always, ...(t.whenMeasured ?? []), ...(t.whenChanging ?? []), ...(t.whenNoLift ?? [])] : [];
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
