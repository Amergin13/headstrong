import {
  ACTIVITY_LABELS,
  ActivityLog,
  ActivityType,
  MIN_ACTIVE_MINUTES,
  activeDayDates,
} from '../engine/activeDays';
import {
  MIN_TRAINING_DAYS,
  TRAINING_WEEKDAYS,
  cleanWeekDayChanges,
  forecastPlanWeek,
  formatTrainingDays,
  trainingDaysAnswered,
  trainingDaysForProgram,
  trainingDaysOf,
  trainingDaysThisWeek,
  upcomingDaysThisWeek,
  weekChangesFor,
} from './sessionSchedule';
import { PRIMARY_FIRST_REASON, allowedMoveIndex, isPrimaryLift } from '../engine/exerciseOrder';
import {
  applyEnvironmentOverlayToSession,
  buildSwapWhyThisWorksForExercise,
  createOverlayForTrainingLocation,
  createPresetOverlay,
  overlayToTrainingLocation,
  resolveActiveOverlay,
} from '../engine/continuityEngine';
import { isTimedExercise, isUnilateralExercise, usesOneDumbbell, usesTwoDumbbells } from '../engine/e1rm';
import { AthleteKnowledgeGraph } from '../engine/knowledgeGraph';
import {
  buildPlanOverview,
  buildPlanWeeks,
  generatePlanWorkout,
  getNextProgramWorkoutNumber,
  getSessionPlanId,
  isActiveSlot,
  planWorkoutLabel,
  TrainingPlan,
} from '../engine/muscleBuildingProgram';
import {
  applyProgramOverridesToPlan,
  matchesWorkoutTemplateFilter,
  previewProgramOverrides,
} from '../engine/programOverrides';
import { minimumImplementWeightKg, reduceWeightKg } from '../engine/progressionRules';
import { isTapeReading, mentionsIn, OBJECT_MODEL } from '../engine/objectModel';
import { buildFoodDay, type DayKind, type MealSuggestion, type NutritionData } from '../engine/nutrition';
import { applyFoodRequest, describeFoodChange, describeLeft, describeReplaced, describeSaidFood, describeUnknownFoods, readFoodRequest } from '../engine/foodRequests';
import { computeTrainingStreak, evaluateSessionRecovery, formatReadyTime, LOW_RECOVERY_COACH_PROMPT, LOW_RECOVERY_LOAD_PERCENT, LOW_RECOVERY_OPTION_LABEL, LOW_RECOVERY_OPTION_SENTENCE, MUSCLE_FRIENDLY_NAMES } from '../engine/recovery';
import { canUseMusclePlan, getPlanById, isPlanProgram, resolveActivePlan } from '../engine/trainingPlans';
import {
  AssistantActionType,
  AthleteMemoryCategory,
  AthleteMemoryFact,
  BiometricLog,
  CoachMutationStatus,
  CoachPendingConfirmation,
  CoachStateDiff,
  CoachSuggestedAction,
  CoachToolName,
  CoachUndoSnapshot,
  EnvironmentOverlay,
  ExerciseDefinition,
  ExerciseSession,
  ExperienceLevel,
  Gender,
  GoalPhase,
  HomeEquipmentTag,
  PlanId,
  ProgramExerciseOverride,
  ProgramSplitType,
  ReadinessState,
  StrengthPillar,
  TrainingLocation,
  UserProfile,
  WorkoutDisplaySettings,
  WorkoutSession,
  WorkoutSet,
  resolveWorkoutDisplaySettings,
  WeekdayShort,
} from '../engine/types';
import { setIntent, setIntentPhrase } from './exerciseInsight';
import { localDateOffset, localDateString, DAY_MS, weekStart, workoutDay } from '../utils/date';
import { formatSentenceCase, sentenceCaseNamesInProse } from '../utils/typography';
import type { CoachTurnSubject } from './coachPersonalization';
import { dayChangePrompt } from './coachPersonalization';
import { liftName } from './athleteGoals';
import { GOAL_DISPLAY_NAME } from '../utils/goalNames';
import { createDefaultEquipmentInventory } from '../engine/equipmentInventory';
import { formatPreciseWeight, formatWeight, snapLoadKg, unitToKg } from '../utils/units';
import { parseEnvironmentConstraintText } from './environmentOverlayParser';
import { exerciseNamedIn, findExerciseNamed } from './coachAnswers';
import { CoachPlace } from './coachContext';
import { ContextEnvelope, createMemoryFact, deriveContraindicationEdges } from './coachContextEnvelope';
import {
  buildOverridesForIntervention,
  CoachIntervention,
  detectCoachInterventions,
} from './coachInterventions';
import { detectGoalChange } from './coachGoals';
import { GOOGLE_AUTH_CONFIG, isSupabaseConfigured } from './googleAuthService';
import { detectProgressWidgetChange } from './progressWidgets';
import { BODY_MEASUREMENT_SITES, BodySiteDefinition } from './renphoBluetooth';
import { addExerciseToWorkout, moveExerciseInWorkout, newExerciseSession, prepareAddedExercise, removeExerciseFromWorkout, prepareSessionForAthlete, recordSetUpdate, swapExerciseInWorkout } from './sessionPreparation';
import { loadAuthUser, normalizeProgramType, saveActiveWorkout, saveActivities, saveBiometrics, saveProfile } from './storage';
import { exerciseUsesKit, pickSafeReplacement, SessionKit } from './swapRecommendations';
import { adaptWorkoutSessionToLocation } from './workoutGenerator';
import { minutesAvailableIn, repairPairs, SESSION_LENGTH, sessionMinutesLeft, trimSessionToMinutes } from '../engine/sessionLength';
import { isDoneWorkingSet, isWorkingSet, setWeightKg } from '../engine/sets';
import { trainingLocationLabel, MEDICAL_BOUNDARY, HOME_EQUIPMENT_TAGS, homeEquipmentLabel } from '../engine/contentStrategy';

// ============================================================================
// 1. Gemini Function Calling / Tool Declarations (Strict JSON Schema)
// ============================================================================

export interface GeminiFunctionDeclaration {
  name: CoachToolName;
  description: string;
  parameters: {
    type: 'object';
    properties: Record<string, unknown>;
    required: string[];
  };
}

/** The 11 tape sites by id, as the model names them (BODY_MEASUREMENT_SITES). */
const TAPE_SITE_ENUM = BODY_MEASUREMENT_SITES.map((site) => site.id);
/** What athletes call each tape site (OBJECT_MODEL terms), so the model maps "belly" to waist. */
const TAPE_SITE_TERMS_HINT = BODY_MEASUREMENT_SITES.map((site) => {
  const t = OBJECT_MODEL.BiometricReading.attributes[site.field]?.terms;
  const words = [...(t?.always ?? []), ...(t?.whenMeasured ?? [])].filter((w) => w.replace(/\s+/g, '_') !== site.id).slice(0, 4);
  return words.length ? `${site.id} (${words.join(', ')})` : site.id;
}).join('; ');

/** Read and run on the phone only: what someone eats is never sent to a model, so neither are these tools. */
export const PHONE_ONLY_TOOLS: readonly string[] = ['log_food', 'remove_food'];

export const COACH_TOOL_DECLARATIONS: GeminiFunctionDeclaration[] = [
  {
    name: 'log_food',
    description: 'Log food eaten today, in place of a planned meal or food when asked, or add it to a meal for every day, training days or rest days, from the athlete\'s own sentence.',
    parameters: { type: 'object', properties: { message: { type: 'string', description: 'The athlete\'s sentence.' } }, required: ['message'] },
  },
  {
    name: 'remove_food',
    description: 'Take a food or a whole meal off today, or stop a meal offering it, from the athlete\'s own sentence.',
    parameters: { type: 'object', properties: { message: { type: 'string', description: 'The athlete\'s sentence.' } }, required: ['message'] },
  },
  {
    name: 'reset_program',
    description:
      'Reset the athlete active program back to a target week and day (defaults to Week 1, Day 1) without deleting past completed workout logs. Set confirmation_required=true if the athlete currently has logged sets in an active session or asks to wipe current week progress.',
    parameters: {
      type: 'object',
      properties: {
        program_id: {
          type: 'string',
          description: 'Target program or split id (optional; defaults to current active program).',
        },
        target_week: {
          type: 'integer',
          description: 'Week number to start from (default 1).',
        },
        target_day: {
          type: 'integer',
          description: 'Day/workout slot within the target week to start from (default 1).',
        },
        confirmation_required: {
          type: 'boolean',
          description:
            'True when resetting would discard in-progress sets in today workout or when the athlete should confirm before wiping progress.',
        },
      },
      required: ['target_week', 'target_day', 'confirmation_required'],
    },
  },
  {
    name: 'swap_exercise',
    description:
      'Swap an exercise in the active workout for an appropriate alternative based on equipment, injury contraindications, or preference. Preserves already logged sets.',
    parameters: {
      type: 'object',
      properties: {
        workout_id: {
          type: 'string',
          description: 'ID of the active workout session.',
        },
        old_exercise_id: {
          type: 'string',
          description: 'Exercise ID or name currently in today workout to replace.',
        },
        new_exercise_id: {
          type: 'string',
          description: 'Target replacement exercise ID or name (optional; best match chosen if omitted).',
        },
        reason: {
          type: 'string',
          description: 'Concise reason for the swap (e.g. knee pain, no cables available).',
        },
      },
      required: ['old_exercise_id', 'reason'],
    },
  },
  {
    name: 'adjust_workout_volume',
    description:
      'Adjust set counts or working load targets for uncompleted sets in the active workout (e.g. short on time, recovery adjustment, exact set count, or extra working sets on a specific lift).',
    parameters: {
      type: 'object',
      properties: {
        workout_id: {
          type: 'string',
          description: 'ID of the active workout session.',
        },
        modifier_type: {
          type: 'string',
          enum: ['reduce_sets', 'increase_sets', 'deload_load', 'short_on_time'],
          description: 'Volume or load adjustment mode.',
        },
        exercise_name: {
          type: 'string',
          description: 'Optional exercise ID or name to scope the change to one exercise in today workout.',
        },
        target_sets: {
          type: 'integer',
          description: 'Optional exact target working set count (1-10) when setting an exercise to N sets.',
        },
        set_delta: {
          type: 'integer',
          description: 'Optional number of working sets to add or remove (e.g. +2 or -1).',
        },
        load_delta_pct: {
          type: 'number',
          description: 'Optional percentage load reduction (e.g. -10 or -15) for deload_load.',
        },
        target_minutes: {
          type: 'integer',
          description: 'For short_on_time: how many minutes the athlete has. The app trims the workout to fit.',
        },
        details: {
          type: 'string',
          description: 'Specific target muscle/exercise or detail (e.g. "-1 working set per lift", "25 min express").',
        },
      },
      required: ['modifier_type', 'details'],
    },
  },
  {
    name: 'save_athlete_memory',
    description:
      'Persist a durable athlete constraint, injury/pain contraindication, equipment note, or training preference into athlete semantic memory and knowledge graph edges.',
    parameters: {
      type: 'object',
      properties: {
        fact_category: {
          type: 'string',
          enum: ['injury', 'contraindication', 'equipment', 'preference', 'goal', 'schedule'],
          description: 'Category of athlete memory fact.',
        },
        fact_value: {
          type: 'string',
          description: 'Concise factual statement to remember across future sessions.',
        },
      },
      required: ['fact_category', 'fact_value'],
    },
  },
  {
    name: 'modify_workout_exercises',
    description:
      'Add a new exercise to today active workout (with optional working set count) or remove an existing exercise from today active workout while keeping completed sets.',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['add', 'remove'],
          description: 'Whether to add or remove the named exercise.',
        },
        exercise_name: {
          type: 'string',
          description: 'Exercise ID or name to add or remove.',
        },
        sets: {
          type: 'integer',
          description: 'Optional working sets count (1-8, default 3) when adding an exercise.',
        },
        reason: {
          type: 'string',
          description: 'Optional reason for the change.',
        },
      },
      required: ['action', 'exercise_name'],
    },
  },
  {
    name: 'switch_location',
    description:
      'Switch training location between gym, home, travel (bodyweight), or a temporary hotel/dumbbell/time-constrained environment overlay for today or a multi-day trip, or schedule a specific future week (1-6) away/home.',
    parameters: {
      type: 'object',
      properties: {
        location: {
          type: 'string',
          enum: ['gym', 'home', 'travel'],
          description: 'Target training environment (travel = bodyweight without equipment).',
        },
        week: {
          type: 'integer',
          description: 'Optional future program week number (1-6) to schedule this location for.',
        },
        constraint_text: {
          type: 'string',
          description:
            'Optional natural-language environment constraint (e.g. "Hotel dumbbells up to 30 kg for 5 days" or "Only have 25 minutes today") parsed into a temporary EnvironmentOverlay.',
        },
        max_dumbbell_kg: {
          type: 'number',
          description: 'Optional maximum available dumbbell weight per hand in kg.',
        },
        max_session_minutes: {
          type: 'integer',
          description: 'Optional session duration cap in minutes (e.g. 25 or 30).',
        },
        duration_days: {
          type: 'integer',
          description: 'Optional number of days before the temporary environment overlay auto-reverts to Full Gym.',
        },
      },
      required: ['location'],
    },
  },
  {
    name: 'update_home_equipment',
    description:
      'Add or remove equipment tags saved for home workouts (only when the athlete owns, bought, added, or sold/removed home equipment—never when gym equipment is temporarily busy).',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['add', 'remove'],
          description: 'Add or remove the listed equipment tags.',
        },
        equipment: {
          type: 'array',
          items: {
            type: 'string',
            enum: [...HOME_EQUIPMENT_TAGS],
          },
          description: 'Equipment tags to add or remove.',
        },
        dumbbell_max_kg: {
          type: 'number',
          description: 'The heaviest dumbbell the athlete has at home, in kg each, only when they say so ("dumbbells up to 20 kg").',
        },
      },
      required: ['action', 'equipment'],
    },
  },
  {
    name: 'switch_program',
    description:
      'Switch the athlete active training program (e.g. Starter 3-day + active day, Starter 4-day / Upper-Lower, 6-Week Muscle Program if unlocked, or a saved custom program).',
    parameters: {
      type: 'object',
      properties: {
        program_name: {
          type: 'string',
          description: 'Program name or id (e.g. starter_2day, starter_6wk, starter_4day, 2-day, 4-day, upper lower, Phase 1 BT).',
        },
      },
      required: ['program_name'],
    },
  },
  {
    name: 'switch_goal_phase',
    description:
      'Switch the athlete primary training goal between Lean Bulk (Build Muscle), Cut / Recomp (Get Lean: lose fat, keep or build muscle), and Maingain (Stay Lean).',
    parameters: {
      type: 'object',
      properties: {
        goal_phase: {
          type: 'string',
          enum: ['Lean Bulk', 'Cut / Recomp', 'Maingain'],
          description: 'Target training goal phase.',
        },
      },
      required: ['goal_phase'],
    },
  },
  {
    name: 'log_rest_day',
    description:
      'Log a rest day by moving today unstarted workout to tomorrow without breaking the athlete streak.',
    parameters: {
      type: 'object',
      properties: {
        reason: {
          type: 'string',
          description: 'Optional note for resting today.',
        },
      },
      required: [],
    },
  },
  {
    name: 'update_goals',
    description:
      'Update weekly training session target (2-7), daily steps target, personal lift target (weight or reps), featured strength standard lift, or reset goals to program defaults.',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: [
            'set_sessions_per_week',
            'set_step_goal',
            'set_lift_goal',
            'set_strength_focus',
            'remove_custom_goal',
            'reset_goals',
          ],
          description: 'Goal operation to perform.',
        },
        value: {
          type: 'number',
          description: 'Numeric target (sessions/week 2-7, steps count, weight amount, or rep count).',
        },
        metric: {
          type: 'string',
          enum: ['weight', 'reps'],
          description: 'Whether a custom lift target is weight or reps.',
        },
        unit: {
          type: 'string',
          enum: ['kg', 'lb'],
          description: 'Weight unit for custom lift weight goals.',
        },
        exercise_name: {
          type: 'string',
          description: 'Lift name (e.g. Bench Press, Chin-Ups, Squat) when setting/removing a lift goal or focus.',
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'update_progress_widgets',
    description:
      'Add, remove, or reset dashboard cards/charts on the Progress screen (e.g. composition, balance, measurements, trophy, goals, steps, whoop, specific exercise/tape charts).',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['add', 'remove', 'reset'],
          description: 'Widget update mode.',
        },
        widget_names: {
          type: 'array',
          items: { type: 'string' },
          description: 'Names of widgets, measurements, or exercises to add or remove.',
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'log_entry',
    description:
      'Log an athlete-supplied measurement (bodyweight, body fat %, any of the 11 tape circumference sites, daily steps, height) or deliberate active day cardio/sport session.',
    parameters: {
      type: 'object',
      properties: {
        kind: {
          type: 'string',
          enum: [
            'bodyweight',
            'body_fat',
            'waist',
            'tape_measurement',
            'steps',
            'height',
            'active_day',
          ],
          description: 'Measurement or activity type.',
        },
        value: {
          type: 'number',
          description: 'Numeric value provided by the athlete (weight, %, tape measurement, steps, height, or duration minutes).',
        },
        unit: {
          type: 'string',
          enum: ['kg', 'lb', 'cm', 'in', 'steps', 'minutes'],
          description: 'Unit for the supplied value.',
        },
        measurement_site: {
          type: 'string',
          enum: TAPE_SITE_ENUM,
          description: `Tape measurement site when kind is tape_measurement (or waist). Athlete words: ${TAPE_SITE_TERMS_HINT}.`,
        },
        activity_type: {
          type: 'string',
          enum: ['run', 'walk', 'cycle', 'swim', 'row', 'elliptical', 'hike', 'class', 'sport', 'strength', 'other'],
          description: 'Activity type when kind is active_day.',
        },
        distance_km: {
          type: 'number',
          description: 'Optional distance in km for an active day run/ride/walk/row/swim.',
        },
        date: {
          type: 'string',
          description: 'Optional local date YYYY-MM-DD (or "yesterday"); defaults to today.',
        },
      },
      required: ['kind', 'value'],
    },
  },
  {
    name: 'delete_entry',
    description:
      'Remove a measurement the athlete logged by mistake (a weigh-in, body fat %, daily steps or one of the 11 tape sites), by default the latest reading for that kind or site. With move_to_site, the tape reading is moved to the site it belonged to instead (e.g. logged as hip but it was the waist). Applies at once with 1-tap undo.',
    parameters: {
      type: 'object',
      properties: {
        kind: {
          type: 'string',
          enum: ['bodyweight', 'body_fat', 'waist', 'tape_measurement', 'steps'],
          description: 'Which kind of reading to remove.',
        },
        measurement_site: {
          type: 'string',
          enum: TAPE_SITE_ENUM,
          description: `Tape site of the reading to remove when kind is tape_measurement (or waist). Athlete words: ${TAPE_SITE_TERMS_HINT}.`,
        },
        move_to_site: {
          type: 'string',
          enum: TAPE_SITE_ENUM,
          description: 'Optional: the tape site the reading really was; it is moved there instead of removed.',
        },
        date: {
          type: 'string',
          description: 'Optional local date YYYY-MM-DD (or "today"/"yesterday") of the reading; defaults to the latest one.',
        },
      },
      required: ['kind'],
    },
  },
  {
    name: 'modify_program',
    description:
      'Create permanent structural changes across all (or filtered) workouts in the athlete active training program: permanently swap an exercise across sessions, add/remove an exercise, adjust working sets or rep range across the program, move a lagging lift first, remove a single custom edit, or clear program adaptations. Uses confirmation_required=true by default so the athlete approves multi-session changes (human-in-the-loop).',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: [
            'swap_exercise',
            'add_exercise',
            'remove_exercise',
            'adjust_sets',
            'adjust_rep_range',
            'prioritize_first',
            'remove_override',
            'clear_overrides',
          ],
          description: 'Program-level adaptation to perform.',
        },
        old_exercise_id: {
          type: 'string',
          description: 'Exercise ID or name currently in the program to swap, remove, adjust, prioritize, or un-override.',
        },
        new_exercise_id: {
          type: 'string',
          description: 'Replacement or newly added exercise ID or name.',
        },
        sets: {
          type: 'integer',
          description: 'Target working sets per session (1-10) when adding or adjusting sets.',
        },
        set_delta: {
          type: 'integer',
          description: 'Relative working set change (e.g. +1 or -1) when adjusting sets across sessions.',
        },
        min_reps: {
          type: 'integer',
          description: 'Lower bound of target rep range (e.g. 6 for 6-8) when action is adjust_rep_range.',
        },
        max_reps: {
          type: 'integer',
          description: 'Upper bound of target rep range (e.g. 8 for 6-8) when action is adjust_rep_range.',
        },
        workout_filter: {
          type: 'string',
          description: 'Optional filter (e.g. "Upper", "Legs", "Full Body A", "Chest and Back", "Week 2") to limit which workouts change; omit for all matching workouts.',
        },
        reason: {
          type: 'string',
          description: 'Clinical or athlete rationale (e.g. "shoulder comfort", "balance pull vs push").',
        },
        confirmation_required: {
          type: 'boolean',
          description: 'True to show a human-in-the-loop approval preview before applying permanent program changes (default true).',
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'rebalance_program',
    description:
      'Analyze real strength imbalances (Poliquin pull-vs-push, Kilgore movement tier gaps), left/right asymmetries (<90% symmetry), stalled lifts, saved contraindications, or under-target muscle volume and propose permanent program adaptations with human-in-the-loop confirmation.',
    parameters: {
      type: 'object',
      properties: {
        focus: {
          type: 'string',
          enum: ['auto', 'pull_vs_push', 'level_gap', 'left_right_symmetry', 'plateau', 'contraindication', 'muscle_volume'],
          description: 'Specific imbalance or intervention category to address (default auto).',
        },
        target_muscle_or_pillar: {
          type: 'string',
          description: 'Optional muscle or movement pattern the athlete wants to bring up across the program (e.g. "pull", "rear delts", "hamstrings", "squat").',
        },
        confirmation_required: {
          type: 'boolean',
          description: 'True to present a human-in-the-loop approval card before changing the program (default true).',
        },
      },
      required: [],
    },
  },
  {
    name: 'log_workout_set',
    description:
      'Log, complete, or edit a working set on an exercise in today active workout (weight per dumbbell for paired DB lifts, reps or timed hold seconds, RIR, optional left/right unilateral reps).',
    parameters: {
      type: 'object',
      properties: {
        exercise_name: {
          type: 'string',
          description: 'Exercise ID or name in today active workout.',
        },
        set_number: {
          type: 'integer',
          description: 'Optional 1-based working set number to update; defaults to the next uncompleted working set.',
        },
        weight: {
          type: 'number',
          description: 'Weight used (per dumbbell for paired two-dumbbell exercises).',
        },
        unit: {
          type: 'string',
          enum: ['kg', 'lb'],
          description: 'Weight unit; defaults to athlete profile unit.',
        },
        reps: {
          type: 'integer',
          description: 'Repetitions completed.',
        },
        reps_left: {
          type: 'integer',
          description: 'Left-side repetitions for unilateral exercises.',
        },
        reps_right: {
          type: 'integer',
          description: 'Right-side repetitions for unilateral exercises.',
        },
        duration_seconds: {
          type: 'integer',
          description: 'Hold or carry duration in seconds for timed exercises.',
        },
        rir: {
          type: 'integer',
          description: 'Reps in reserve (0-5).',
        },
      },
      required: ['exercise_name'],
    },
  },
  {
    name: 'reorder_workout_exercises',
    description:
      'Reorder exercises within today active workout (e.g. move an exercise first, or place it before/after another exercise).',
    parameters: {
      type: 'object',
      properties: {
        exercise_name: {
          type: 'string',
          description: 'Exercise ID or name in today workout to move.',
        },
        position: {
          type: 'string',
          enum: ['first', 'last', 'before', 'after'],
          description: 'Where to move the exercise.',
        },
        reference_exercise_name: {
          type: 'string',
          description: 'Target exercise name when position is before or after.',
        },
      },
      required: ['exercise_name', 'position'],
    },
  },
  {
    name: 'update_exercise_note',
    description:
      'Save, append, or clear a session cue/note on an exercise in today active workout (e.g. seat height, grip width, brace cue).',
    parameters: {
      type: 'object',
      properties: {
        exercise_name: {
          type: 'string',
          description: 'Exercise ID or name in today workout.',
        },
        note: {
          type: 'string',
          description: 'Note text to save on the exercise.',
        },
        mode: {
          type: 'string',
          enum: ['set', 'append', 'clear'],
          description: 'Whether to set, append to, or clear the note (default set).',
        },
      },
      required: ['exercise_name'],
    },
  },
  {
    name: 'override_recovery_gate',
    description:
      'Unlock today queued workout when its muscles are still recovering (Train anyway). Always confirms with the athlete first so recovery is respected.',
    parameters: {
      type: 'object',
      properties: {
        confirmation_required: {
          type: 'boolean',
          description: 'True to warn about recovering muscles and ask for confirmation first (default true).',
        },
      },
      required: [],
    },
  },
  {
    name: 'delete_athlete_memory',
    description:
      'Forget/remove a saved athlete memory fact (e.g. resolved injury, old preference) by keyword or category, or clear all saved memories with confirmation.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Keyword or phrase matching the saved memory to remove (e.g. "shoulder", "overhead press").',
        },
        category: {
          type: 'string',
          enum: ['injury', 'contraindication', 'equipment', 'preference', 'goal', 'schedule'],
          description: 'Optional category filter.',
        },
        clear_all: {
          type: 'boolean',
          description: 'True to remove all saved athlete memories (requires confirmation).',
        },
        confirmation_required: {
          type: 'boolean',
          description: 'True to confirm before clearing all saved memories.',
        },
      },
      required: [],
    },
  },
  {
    name: 'update_athlete_profile',
    description:
      'Update athlete profile settings or display preferences: training days (the days of the week the athlete can train, or that it varies), weight units (kg/lb), age, strength standard category (male/female), experience level, height, Workout card display toggles, or the smart scale / smart tape cards on Log weight and Log measurements (use these when the athlete wants to add, connect or set up a Renpho smart scale or tape).',
    parameters: {
      type: 'object',
      properties: {
        weight_unit: {
          type: 'string',
          enum: ['kg', 'lb'],
          description: 'Switch weight display and rounding between kg and lb.',
        },
        age: {
          type: 'integer',
          description: 'Athlete age in years (13-100) for strength standards age group.',
        },
        gender: {
          type: 'string',
          enum: ['male', 'female'],
          description: 'Strength standard category (male or female).',
        },
        experience_level: {
          type: 'string',
          enum: ['new', 'beginner', 'intermediate', 'experienced'],
          description: 'Training experience level for starting weight calibration.',
        },
        height_cm: {
          type: 'number',
          description: 'Athlete height in cm (110-250).',
        },
        display_setting: {
          type: 'string',
          enum: [
            'showExerciseCharts',
            'showExerciseSummaries',
            'showSessionCard',
            'showProgramCard',
            'showStepsCard',
            'showScaleCard',
            'showTapeCard',
          ],
          description: 'Display card toggle to update: Workout screen cards, or showScaleCard / showTapeCard for the smart scale and tape cards on the logging sheets.',
        },
        display_enabled: {
          type: 'boolean',
          description: 'Whether to show (true) or hide (false) the specified Workout screen card.',
        },
        training_days: {
          type: 'array',
          items: { type: 'string', enum: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] },
          description: `The days of the week the athlete can train (at least ${MIN_TRAINING_DAYS}). Workouts go on them in program order and the weekly sessions goal follows their number.`,
        },
        training_days_vary: {
          type: 'boolean',
          description: 'True when the athlete has no set training days ("it varies"): each workout goes on the first day its muscles have recovered.',
        },
        week_cant_make: {
          type: 'array',
          items: { type: 'string', enum: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] },
          description: 'Training days still ahead this week the athlete can\'t make, for this week only ("I can\'t make Monday this week"). The usual training days stay.',
        },
        week_add: {
          type: 'array',
          items: { type: 'string', enum: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] },
          description: 'Days still ahead this week the athlete can also train, for this week only ("I can train Saturday this week").',
        },
      },
      required: [],
    },
  },
];

// ============================================================================
// 2. Formatting Helpers & Transactional Persistence
// ============================================================================

export function formatStateDiffText(diff?: CoachStateDiff): string {
  if (!diff) return '';
  // Something added where there was nothing before: just what it is now.
  if (!Object.keys(diff.previous_state).length && typeof diff.new_state.display === 'string') return diff.new_state.display;
  const prev =
    typeof diff.previous_state.display === 'string'
      ? diff.previous_state.display
      : JSON.stringify(diff.previous_state);
  const next =
    typeof diff.new_state.display === 'string'
      ? diff.new_state.display
      : JSON.stringify(diff.new_state);
  return `${prev} → ${next}`;
}

export type SupabaseSyncHook = (payload: {
  toolName: CoachToolName;
  updatedProfile?: Partial<UserProfile>;
  updatedWorkout?: WorkoutSession;
}) => Promise<{ ok: boolean; error?: string }>;

export interface CoachToolExecutionContext {
  /** The app's graph, so tools read the same derived facts as the screens. */
  knowledgeGraph?: AthleteKnowledgeGraph;
  profile: UserProfile;
  activeWorkout: WorkoutSession;
  workouts: WorkoutSession[];
  biometrics?: BiometricLog[];
  activities?: ActivityLog[];
  exerciseCatalog: ExerciseDefinition[];
  bodyweightEmaKg: number;
  readinessState: ReadinessState;
  place?: CoachPlace;
  supabaseSyncFn?: SupabaseSyncHook;
  /** Kit taken or missing in this conversation; swaps never pick an exercise that needs it. */
  unavailableKit?: SessionKit[];
  /** Food data, only where Nutrition shows. */
  nutrition?: CoachNutrition;
}

export interface CoachNutrition {
  data: NutritionData;
  /** Whether today is a training day, from the Workout week. */
  kind: DayKind;
}

export interface CoachToolOutcome {
  toolName: CoachToolName;
  actionType?: AssistantActionType;
  mutationStatus: CoachMutationStatus;
  summaryText: string;
  updatedProfile?: Partial<UserProfile>;
  updatedWorkout?: WorkoutSession;
  updatedBiometrics?: BiometricLog[];
  updatedActivities?: ActivityLog[];
  updatedNutrition?: NutritionData;
  stateDiff?: CoachStateDiff;
  undoSnapshot?: CoachUndoSnapshot;
  pendingConfirmation?: CoachPendingConfirmation;
  memorySaved?: AthleteMemoryFact;
  navigateTarget?: 'train' | 'program' | 'analytics' | 'nutrition';
  navigateLabel?: string;
  navigateDetail?: {
    detail?: string;
    goalId?: string;
    exerciseId?: string;
  };
  errorMessage?: string;
}

function getEnvVar(key: string): string {
  try {
    if (typeof process !== 'undefined' && process.env?.[key]) {
      return process.env[key] as string;
    }
  } catch {}
  try {
    const metaEnv = new Function('return typeof import.meta !== "undefined" ? import.meta.env : null')();
    if (metaEnv?.[key]) return String(metaEnv[key]);
  } catch {}
  return '';
}

async function syncMutationRemote(
  context: CoachToolExecutionContext,
  toolName: CoachToolName,
  updatedProfile?: Partial<UserProfile>,
  updatedWorkout?: WorkoutSession
): Promise<{ ok: boolean; error?: string }> {
  if (context.supabaseSyncFn) {
    try {
      return await context.supabaseSyncFn({ toolName, updatedProfile, updatedWorkout });
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Remote sync failed.' };
    }
  }

  const syncTable = getEnvVar('VITE_SUPABASE_SYNC_TABLE');
  if (!syncTable || !isSupabaseConfigured()) {
    return { ok: true };
  }
  const auth = loadAuthUser();
  if (!auth?.accessToken) {
    return { ok: true };
  }

  try {
    const res = await fetch(`${GOOGLE_AUTH_CONFIG.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/${syncTable}`, {
      method: 'POST',
      headers: {
        apikey: GOOGLE_AUTH_CONFIG.SUPABASE_ANON_KEY,
        Authorization: `Bearer ${auth.accessToken}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify({
        user_id: auth.id,
        updated_at: new Date().toISOString(),
        last_tool: toolName,
        profile_patch: updatedProfile ?? null,
        active_workout: updatedWorkout ?? null,
      }),
    });
    if (!res.ok) {
      return { ok: false, error: `Sync failed (${res.status}).` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error during sync.' };
  }
}

async function commitMutationTransaction(args: {
  context: CoachToolExecutionContext;
  toolName: CoachToolName;
  actionType?: AssistantActionType;
  updatedProfile?: Partial<UserProfile>;
  updatedWorkout?: WorkoutSession;
  updatedBiometrics?: BiometricLog[];
  updatedActivities?: ActivityLog[];
  stateDiff: CoachStateDiff;
  summaryText: string;
  memorySaved?: AthleteMemoryFact;
  navigateTarget?: 'train' | 'program' | 'analytics' | 'nutrition';
  navigateLabel?: string;
  navigateDetail?: {
    detail?: string;
    goalId?: string;
    exerciseId?: string;
  };
}): Promise<CoachToolOutcome> {
  const {
    context,
    toolName,
    actionType,
    updatedProfile,
    updatedWorkout,
    updatedBiometrics,
    updatedActivities,
    stateDiff,
    summaryText,
    memorySaved,
    navigateTarget,
    navigateLabel,
    navigateDetail,
  } = args;

  const undoSnapshot: CoachUndoSnapshot = {
    label: stateDiff.label,
    // Every field the change touches is carried explicitly, even when it was unset before (habitAnchor on an
    // athlete who never picked days), so undo puts it back to unset instead of keeping the new value.
    previousProfile: updatedProfile
      ? {
          ...context.profile,
          ...Object.fromEntries(
            (Object.keys(updatedProfile) as Array<keyof UserProfile>).map((k) => [k, context.profile[k]])
          ),
        }
      : undefined,
    previousWorkout: updatedWorkout
      ? {
          ...context.activeWorkout,
          exercises: context.activeWorkout.exercises.map((e) => ({
            ...e,
            sets: e.sets.map((s) => ({ ...s })),
          })),
        }
      : undefined,
    previousBiometrics: updatedBiometrics && context.biometrics ? context.biometrics.map((b) => ({ ...b })) : undefined,
    previousActivities: updatedActivities && context.activities ? context.activities.map((a) => ({ ...a })) : undefined,
  };

  const remote = await syncMutationRemote(context, toolName, updatedProfile, updatedWorkout);
  if (!remote.ok) {
    if (updatedProfile) saveProfile(context.profile);
    if (updatedWorkout) saveActiveWorkout(context.activeWorkout);
    if (updatedBiometrics && context.biometrics) saveBiometrics(context.biometrics);
    if (updatedActivities && context.activities) saveActivities(context.activities);
    return {
      toolName,
      actionType,
      mutationStatus: 'error',
      summaryText: `Could not complete "${stateDiff.label}": ${remote.error || 'save rejected'}. No training state was changed.`,
      errorMessage: remote.error || 'Sync failed.',
    };
  }

  if (updatedProfile) {
    saveProfile({ ...context.profile, ...updatedProfile });
  }
  if (updatedWorkout) {
    saveActiveWorkout(updatedWorkout);
  }
  if (updatedBiometrics) {
    saveBiometrics(updatedBiometrics);
  }
  if (updatedActivities) {
    saveActivities(updatedActivities);
  }

  return {
    toolName,
    actionType,
    mutationStatus: 'success',
    summaryText,
    updatedProfile,
    updatedWorkout,
    updatedBiometrics,
    updatedActivities,
    stateDiff,
    undoSnapshot,
    memorySaved,
    navigateTarget,
    navigateLabel,
    navigateDetail,
  };
}

// ============================================================================
// 3. Deterministic Tool Execution Handlers
// ============================================================================

/**
 * Moves a plan to a workout: a new run of the plan starting there (earlier logs stay in history and
 * stats). The one way the plan's position changes, used by reset_program and by accepted
 * phase-timing suggestions.
 */
export function planPositionPatch(
  profile: UserProfile,
  planId: string,
  targetWorkoutNumber: number,
  week: number
): Partial<UserProfile> {
  const cycleStarts = {
    ...(profile.planCycleStarts || {}),
    [planId]: new Date(Date.now() + 1).toISOString(),
  };
  const nextStartWorkouts: Record<string, number> = { ...(profile.planStartWorkouts || {}) };
  if (targetWorkoutNumber > 1) nextStartWorkouts[planId] = targetWorkoutNumber;
  else delete nextStartWorkouts[planId];
  return {
    programType: planId as UserProfile['programType'],
    mesocycleWeek: week,
    planCycleStarts: cycleStarts,
    planStartWorkouts: Object.keys(nextStartWorkouts).length > 0 ? nextStartWorkouts : undefined,
  };
}

function buildPreparedSessionForReset(
  plan: ReturnType<typeof resolveActivePlan>,
  workoutNumber: number,
  context: CoachToolExecutionContext,
  targetProfile: UserProfile
): WorkoutSession {
  const raw = generatePlanWorkout(plan, workoutNumber);
  const loc = targetProfile.activeLocation || context.activeWorkout?.location || 'gym';
  const placed =
    loc !== 'gym'
      ? adaptWorkoutSessionToLocation(
          raw,
          loc,
          targetProfile.homeEquipment || [],
          context.exerciseCatalog,
          context.workouts,
          context.readinessState,
          context.bodyweightEmaKg
        )
      : raw;
  return prepareSessionForAthlete(placed, {
    history: context.workouts,
    bodyweightKg: context.bodyweightEmaKg,
    readinessState: context.readinessState,
    gender: targetProfile.gender,
    experienceLevel: targetProfile.experienceLevel,
    unit: targetProfile.weightUnit || 'kg',
    isProgramPlan: true,
  });
}

function hasInProgressSets(workout?: WorkoutSession): boolean {
  if (!workout || workout.completed) return false;
  return workout.exercises.some((ex) =>
    ex.sets.some((st) => isDoneWorkingSet(st))
  );
}

export interface ResetProgramArgs {
  program_id?: string;
  target_week?: number;
  target_day?: number;
  confirmation_required?: boolean;
}

export async function executeResetProgram(
  rawArgs: ResetProgramArgs,
  context: CoachToolExecutionContext
): Promise<CoachToolOutcome> {
  const targetWeek = Math.max(1, Math.round(rawArgs.target_week ?? 1));
  const targetDay = Math.max(1, Math.round(rawArgs.target_day ?? 1));
  // Older split programs (PPL, upper/lower, full body) move to the starter plan, exactly as on load.
  const requestedProgramId = normalizeProgramType((rawArgs.program_id || context.profile.programType || 'muscle_building_6wk') as ProgramSplitType);
  const plan = isPlanProgram(requestedProgramId)
    ? getPlanById(
        requestedProgramId as PlanId,
        context.profile.goalPhase,
        context.profile.customPlans,
        context.profile.programOverrides
      )
    : resolveActivePlan(context.profile);

  const overviewBefore = buildPlanOverview(
    context.workouts,
    plan,
    context.activities ?? [],
    context.profile.planCycleStarts,
    context.profile.planStartWorkouts
  );
  const completedInProgress = hasInProgressSets(context.activeWorkout);
  const shouldConfirm =
    rawArgs.confirmation_required === true ||
    (rawArgs.confirmation_required !== false && (completedInProgress || overviewBefore.completedCount > 0));

  const totalWeeks = Math.max(1, ...plan.templates.map((t) => t.week));
  const clampedWeek = Math.min(totalWeeks, targetWeek);
  const liftingSlots = plan.templates.filter((t) => !isActiveSlot(t));
  const weekSlots = liftingSlots.filter((t) => t.week === clampedWeek);
  const targetWorkoutNumber =
    clampedWeek === 1 && targetDay === 1
      ? liftingSlots[0]?.workoutNumber ?? 1
      : weekSlots[Math.min(Math.max(0, targetDay - 1), Math.max(0, weekSlots.length - 1))]?.workoutNumber ??
        liftingSlots[
          Math.min(
            Math.max(0, (clampedWeek - 1) * Math.max(1, Math.round(liftingSlots.length / totalWeeks)) + (targetDay - 1)),
            Math.max(0, liftingSlots.length - 1)
          )
        ]?.workoutNumber ??
        1;

  const currentWeekBefore =
    plan.templates.find((t) => t.workoutNumber === overviewBefore.nextWorkoutNumber)?.week ||
    context.profile.mesocycleWeek ||
    1;
  const previousDisplay = `Week ${currentWeekBefore}, ${overviewBefore.completedCount} done`;
  const newDisplay = `Week ${clampedWeek}, Day ${targetDay} (${planWorkoutLabel(plan.templates.find((t) => t.workoutNumber === targetWorkoutNumber)?.title || 'Day 1')})`;

  const previewDiff: CoachStateDiff = {
    object_type: 'Program',
    object_id: plan.id,
    label: `Program Reset • Week ${clampedWeek}, Day ${targetDay}`,
    previous_state: {
      display: previousDisplay,
      week: currentWeekBefore,
      completed_workouts: overviewBefore.completedCount,
    },
    new_state: {
      display: newDisplay,
      week: clampedWeek,
      day: targetDay,
      workout_number: targetWorkoutNumber,
    },
  };

  if (shouldConfirm) {
    const pendingConfirmation: CoachPendingConfirmation = {
      tool_name: 'reset_program',
      title: `Reset ${plan.name} to Week ${clampedWeek}, Day ${targetDay}?`,
      summary: `${previousDisplay} → ${newDisplay}`,
      warning: completedInProgress
        ? `Today's session (${context.activeWorkout.name}) has logged sets in progress. Confirming restarts your current program run at Week ${clampedWeek}, Day ${targetDay} while keeping past finished workouts in history.`
        : overviewBefore.completedCount > 0
          ? `You have ${overviewBefore.completedCount} completed workout${overviewBefore.completedCount === 1 ? '' : 's'} in this run of ${plan.name}. Confirming starts a fresh cycle at Week ${clampedWeek}, Day ${targetDay} while keeping your workout log and personal bests.`
          : `Confirming starts a fresh run of ${plan.name} at Week ${clampedWeek}, Day ${targetDay} while keeping your workout log and personal bests.`,
      confirm_label: `Reset to W${clampedWeek} Day ${targetDay}`,
      cancel_label: 'Cancel',
      preview_diff: previewDiff,
      status: 'pending',
      args: {
        program_id: requestedProgramId,
        target_week: clampedWeek,
        target_day: targetDay,
        confirmation_required: false,
      },
    };
    return {
      toolName: 'reset_program',
      mutationStatus: 'awaiting_confirmation',
      summaryText: completedInProgress
        ? `Today's **${context.activeWorkout.name}** already has logged sets in progress. Confirm below if you want to discard today's uncompleted draft and restart **${plan.name}** at Week ${clampedWeek}, Day ${targetDay} (saved workouts stay in history).`
        : overviewBefore.completedCount > 0
          ? `You currently have **${overviewBefore.completedCount} completed workout${overviewBefore.completedCount === 1 ? '' : 's'}** in this run of **${plan.name}**. Confirm below to restart at Week ${clampedWeek}, Day ${targetDay} (your past workout history stays intact).`
          : `Confirm below to reset **${plan.name}** to Week ${clampedWeek}, Day ${targetDay} (your past workout history stays intact).`,
      pendingConfirmation,
      stateDiff: previewDiff,
    };
  }

  const updatedProfilePatch: Partial<UserProfile> = planPositionPatch(context.profile, plan.id, targetWorkoutNumber, clampedWeek);
  const nextProfile = { ...context.profile, ...updatedProfilePatch };
  const freshWorkout = buildPreparedSessionForReset(plan, targetWorkoutNumber, context, nextProfile);

  return commitMutationTransaction({
    context,
    toolName: 'reset_program',
    actionType: 'RESET_PROGRAM',
    updatedProfile: updatedProfilePatch,
    updatedWorkout: freshWorkout,
    stateDiff: previewDiff,
    summaryText: `**${plan.name} reset to Week ${clampedWeek}, Day ${targetDay}.** Today's queued workout is **${planWorkoutLabel(freshWorkout.name)}**, and your past completed logs remain in history.`,
    navigateTarget: 'program',
    navigateLabel: 'View Program',
  });
}

export interface SwapExerciseArgs {
  workout_id?: string;
  old_exercise_id: string;
  new_exercise_id?: string;
  reason?: string;
}

function cleanExerciseQuery(raw?: string): string {
  return (raw || '')
    .trim()
    .replace(/[?!.,;:]+$/g, '')
    .replace(/\b(?:please|thanks|thank you|today|tonight|now)\b/gi, '')
    .replace(/^(?:the|a|an|my)\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function bestTokenMatch<T extends { name: string }>(items: T[], query: string): T | undefined {
  const qTokens = normalizeExerciseTokens(query);
  if (qTokens.length === 0) return undefined;
  let best: T | undefined;
  let bestScore = 0;
  for (const item of items) {
    const itemTokens = normalizeExerciseTokens(item.name);
    const overlap = qTokens.filter((t) => itemTokens.includes(t)).length;
    if (overlap === qTokens.length) {
      const score = overlap * 10 - Math.abs(itemTokens.length - qTokens.length);
      if (score > bestScore) {
        bestScore = score;
        best = item;
      }
    }
  }
  return best;
}

export function resolveWorkoutExerciseByName(
  query: string,
  workout: WorkoutSession,
  catalog: ExerciseDefinition[]
): ExerciseSession | undefined {
  return findWorkoutExercise(query, workout, catalog);
}

function findWorkoutExercise(query: string, workout: WorkoutSession, catalog: ExerciseDefinition[]): ExerciseSession | undefined {
  const cleaned = cleanExerciseQuery(query);
  if (!cleaned) return undefined;
  const q = cleaned.toLowerCase();
  return (
    workout.exercises.find((e) => e.id.toLowerCase() === q || e.exerciseId.toLowerCase() === q) ??
    workout.exercises.find((e) => e.name.toLowerCase() === q) ??
    findExerciseNamed(q, workout, catalog)?.session ??
    workout.exercises.find((e) => e.name.toLowerCase().includes(q) || q.includes(e.name.toLowerCase())) ??
    bestTokenMatch(workout.exercises, cleaned)
  );
}

function normalizeExerciseTokens(text: string): string[] {
  const stopWords = new Set(['the', 'a', 'an', 'to', 'for', 'with', 'in', 'on', 'of', 'my', 'today', 'todays', 'workout', 'session']);
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/[\s-]+/)
    .filter(Boolean)
    .map((tok) => {
      if (tok === 'db' || tok === 'dbs') return 'dumbbell';
      if (tok === 'bb') return 'barbell';
      if (tok === 'ohp') return 'overhead';
      if (tok === 'rdl' || tok === 'rdls') return 'romanian';
      if (tok === 'flyes' || tok === 'flies') return 'fly';
      if (tok === 'pulldowns') return 'pulldown';
      if (tok === 'pushdowns') return 'pushdown';
      if (tok === 'pullups') return 'pullup';
      if (tok === 'chinups') return 'chinup';
      if (tok === 'raises') return 'raise';
      if (tok === 'presses') return 'press';
      if (tok === 'crunches') return 'crunch';
      if (tok.length > 4 && tok.endsWith('s') && !tok.endsWith('ss')) return tok.slice(0, -1);
      return tok;
    })
    .filter((tok) => !stopWords.has(tok));
}

export function resolveCatalogExerciseByName(
  query: string,
  catalog: ExerciseDefinition[],
  workout?: WorkoutSession
): ExerciseDefinition | undefined {
  return findCatalogExercise(query, catalog, workout);
}

function findCatalogExercise(query: string, catalog: ExerciseDefinition[], workout?: WorkoutSession): ExerciseDefinition | undefined {
  const cleaned = cleanExerciseQuery(query);
  if (!cleaned) return undefined;
  const q = cleaned.toLowerCase();
  const byId = catalog.find((d) => d.id.toLowerCase() === q);
  if (byId) return byId;
  const byExact = catalog.find((d) => d.name.toLowerCase() === q);
  if (byExact) return byExact;
  const bySub = catalog.find((d) => d.name.toLowerCase().includes(q) || q.includes(d.name.toLowerCase()));
  if (bySub) return bySub;
  const byToken = bestTokenMatch(catalog, cleaned);
  if (byToken) return byToken;
  const dummyWorkout: WorkoutSession = workout ?? {
    id: 'catalog-lookup',
    date: localDateString(),
    name: 'Lookup',
    splitDay: 'Full Body',
    exercises: [],
    completed: false,
    readinessState: 'Normal',
    readinessZScore: 0,
  };
  return findExerciseNamed(q, dummyWorkout, catalog)?.def;
}

function findBestReplacementExercise(
  currentEx: ExerciseSession,
  requestedNew: string | undefined,
  catalog: ExerciseDefinition[],
  todayWorkout: WorkoutSession,
  context: CoachToolExecutionContext
): ExerciseDefinition | undefined {
  const avoidedIds = new Set(
    deriveContraindicationEdges(context.profile.athleteMemories ?? [], catalog)
      .filter((edge) => edge.severity === 'avoid')
      .map((edge) => edge.to_exercise_id)
  );
  const where = todayWorkout.location ?? 'gym';
  const homeEquip = context.profile.homeEquipment ?? [];
  const fitsHomeEquip = (d: ExerciseDefinition) =>
    where !== 'home' ||
    !d.requiredHomeEquipment?.length ||
    d.requiredHomeEquipment.every((tag) => homeEquip.includes(tag));

  const cleanedNew = cleanExerciseQuery(requestedNew);
  if (cleanedNew) {
    const q = cleanedNew.toLowerCase();
    const byId = catalog.find((d) => d.id.toLowerCase() === q);
    if (byId && byId.id !== currentEx.exerciseId) return byId;
    const byExact = catalog.find((d) => d.name.toLowerCase() === q);
    if (byExact && byExact.id !== currentEx.exerciseId) return byExact;
    const bySafeSubstring = catalog.find(
      (d) =>
        d.id !== currentEx.exerciseId &&
        !avoidedIds.has(d.id) &&
        fitsHomeEquip(d) &&
        (d.name.toLowerCase().includes(q) || q.includes(d.name.toLowerCase()))
    );
    if (bySafeSubstring) return bySafeSubstring;
    const namedCatalog = findCatalogExercise(cleanedNew, catalog, todayWorkout);
    if (namedCatalog && namedCatalog.id !== currentEx.exerciseId) return namedCatalog;
    const bySubstring = catalog.find(
      (d) => d.id !== currentEx.exerciseId && (d.name.toLowerCase().includes(q) || q.includes(d.name.toLowerCase()))
    );
    if (bySubstring) return bySubstring;
  }

  const existingIds = new Set(todayWorkout.exercises.map((e) => e.exerciseId));
  const takenKitIds = (context.unavailableKit ?? []).length
    ? catalog.filter((d) => context.unavailableKit!.some((k) => exerciseUsesKit(d, k))).map((d) => d.id)
    : [];
  // The same ranking and fallbacks as ExerciseSwapModal and program safety swaps.
  return pickSafeReplacement({
    current: currentEx,
    exerciseCatalog: catalog,
    bodyweightEmaKg: context.bodyweightEmaKg,
    location: where,
    homeEquipment: homeEquip,
    workouts: context.workouts,
    activeOverlay: context.profile.activeEnvironmentOverlay,
    storedProgressionStates: context.profile.exerciseProgressionStates,
    athleteMemories: context.profile.athleteMemories,
    readinessState: context.readinessState,
    goalPhase: context.profile.goalPhase,
    unit: context.profile.weightUnit || 'kg',
    avoidExerciseIds: [...existingIds, ...avoidedIds, ...takenKitIds],
  });
}


export async function executeSwapExercise(
  rawArgs: SwapExerciseArgs,
  context: CoachToolExecutionContext
): Promise<CoachToolOutcome> {
  const { activeWorkout, exerciseCatalog } = context;
  const oldQuery = cleanExerciseQuery(rawArgs.old_exercise_id);
  const targetEx = findWorkoutExercise(oldQuery, activeWorkout, exerciseCatalog);

  if (!targetEx) {
    const names = activeWorkout.exercises.map((e) => e.name).join(', ');
    return {
      toolName: 'swap_exercise',
      actionType: 'SWAP_EXERCISE',
      mutationStatus: 'error',
      summaryText: names
        ? `Couldn't find "${oldQuery || 'that exercise'}" in today's **${activeWorkout.name}** session (today's exercises: ${names}). No exercises were changed.`
        : `Couldn't find "${oldQuery || 'that exercise'}" in today's **${activeWorkout.name}** session. No exercises were changed.`,
      errorMessage: 'Exercise not in active workout.',
    };
  }

  const replacement = findBestReplacementExercise(targetEx, rawArgs.new_exercise_id, exerciseCatalog, activeWorkout, context);
  if (!replacement) {
    return {
      toolName: 'swap_exercise',
      actionType: 'SWAP_EXERCISE',
      mutationStatus: 'error',
      summaryText: `Couldn't find a matching replacement for **${targetEx.name}** in the exercise library. No exercises were changed.`,
      errorMessage: 'Replacement exercise not found.',
    };
  }

  // The same swap action as the workout sheet (sessionPreparation.ts), so starting weights match.
  const swapped = swapExerciseInWorkout({
    workout: activeWorkout,
    exerciseSessionId: targetEx.id,
    newDef: replacement,
    workouts: context.workouts,
    exerciseCatalog,
    profile: context.profile,
    readinessState: context.readinessState,
    bodyweightEmaKg: context.bodyweightEmaKg,
    unit: context.profile.weightUnit || 'kg',
    planId: getSessionPlanId(activeWorkout) ?? 'default',
  });
  if (!swapped) {
    return {
      toolName: 'swap_exercise',
      actionType: 'SWAP_EXERCISE',
      mutationStatus: 'error',
      summaryText: `Couldn't swap **${targetEx.name}** right now. No exercises were changed.`,
      errorMessage: 'Swap could not be built.',
    };
  }
  const finalReplacement = swapped.replacement;
  const updatedWorkout: WorkoutSession = swapped.workout;

  // The reply says why; the receipt card says what changed and the new targets.
  const unit = context.profile.weightUnit || 'kg';
  const working = finalReplacement.sets.filter((st) => isWorkingSet(st));
  const firstSet = working[0];
  const reps = finalReplacement.minReps === finalReplacement.maxReps ? `${finalReplacement.minReps}` : `${finalReplacement.minReps}–${finalReplacement.maxReps}`;
  const load =
    firstSet && firstSet.targetWeightKg > 0
      ? ` at ${formatWeight(firstSet.targetWeightKg, unit)}${usesTwoDumbbells(finalReplacement) ? ' each' : ''}`
      : finalReplacement.equipment === 'bodyweight'
      ? ' at bodyweight'
      : '';
  const prescription = working.length ? `${working.length} × ${reps}${load}` : undefined;
  const oldDef = exerciseCatalog.find((d) => d.id === targetEx.exerciseId);
  const muscle = (MUSCLE_FRIENDLY_NAMES[replacement.primaryMuscle] ?? replacement.primaryMuscle).toLowerCase();
  const takenKit = (context.unavailableKit ?? []).find((k) => exerciseUsesKit({ ...targetEx, requiredHomeEquipment: oldDef?.requiredHomeEquipment }, k));
  const KIT_SAID: Record<SessionKit, string> = {
    incline_bench: 'the incline bench',
    bench: 'a bench',
    rack: 'a rack',
    barbell: 'a barbell',
    dumbbell: 'dumbbells',
    cable: 'the cables',
    machine: 'that machine',
  };
  const fit = [
    oldDef?.primaryMuscle === replacement.primaryMuscle ? `trains the same muscles (${muscle})` : `trains your ${muscle}`,
    ...(takenKit ? [`doesn't need ${KIT_SAID[takenKit]}`] : []),
  ].join(' and ');
  const swapWhy = buildSwapWhyThisWorksForExercise({
    exercise: finalReplacement,
    exerciseCatalog,
    unit,
  });
  const weightLine = swapWhy ? ` ${swapWhy.tier1}` : '';
  return commitMutationTransaction({
    context,
    toolName: 'swap_exercise',
    actionType: 'SWAP_EXERCISE',
    updatedWorkout,
    stateDiff: {
      object_type: 'Workout',
      object_id: activeWorkout.id,
      label: 'Swapped for today',
      previous_state: { display: targetEx.name, exercise_id: targetEx.exerciseId },
      new_state: { display: replacement.name, exercise_id: replacement.id, ...(prescription ? { detail: prescription } : {}) },
    },
    summaryText: `Swapped in **${replacement.name}** for ${targetEx.name}: it ${fit}.${weightLine}`,
    navigateTarget: 'train',
    navigateLabel: 'View workout',
  });
}

export interface AdjustWorkoutVolumeArgs {
  workout_id?: string;
  modifier_type: 'reduce_sets' | 'increase_sets' | 'deload_load' | 'short_on_time';
  exercise_name?: string;
  target_sets?: number;
  set_delta?: number;
  load_delta_pct?: number;
  target_minutes?: number;
  details?: string;
}

export async function executeAdjustWorkoutVolume(
  rawArgs: AdjustWorkoutVolumeArgs,
  context: CoachToolExecutionContext
): Promise<CoachToolOutcome> {
  const { activeWorkout, exerciseCatalog } = context;
  const workingCountBefore = activeWorkout.exercises.reduce(
    (sum, ex) => sum + ex.sets.filter((s) => isWorkingSet(s)).length,
    0
  );
  if (workingCountBefore === 0) {
    return {
      toolName: 'adjust_workout_volume',
      actionType: 'ADJUST_WORKOUT_VOLUME',
      mutationStatus: 'error',
      summaryText: `There are no working sets in **${activeWorkout.name}** to adjust.`,
      errorMessage: 'Empty workout.',
    };
  }

  if (rawArgs.modifier_type === 'increase_sets' && context.readinessState === 'Amber Shield') {
    return {
      toolName: 'adjust_workout_volume',
      actionType: 'ADJUST_WORKOUT_VOLUME',
      mutationStatus: 'error',
      summaryText: `Recovery is low today, so working sets in **${activeWorkout.name}** stay capped to protect your joints and recovery.`,
      errorMessage: 'Sets can’t go up on a low-recovery day.',
    };
  }

  const detailText = (rawArgs.details || '').toLowerCase();
  const explicitExQuery = (rawArgs.exercise_name || '').trim();
  const isExplicitlyAll = /\b(all|every|each|whole|entire)\b/.test(detailText) && !explicitExQuery;

  // Resolve a named exercise FIRST so phrases like "Add a set to Bench Press in today's workout"
  // target that exercise instead of mutating every lift in the session.
  let specificEx: ExerciseSession | undefined;
  if (rawArgs.modifier_type !== 'short_on_time' && !isExplicitlyAll) {
    if (explicitExQuery) {
      specificEx = findWorkoutExercise(explicitExQuery, activeWorkout, exerciseCatalog);
    }
    if (!specificEx && detailText) {
      specificEx = findWorkoutExercise(detailText, activeWorkout, exerciseCatalog);
    }
  }

  // If the athlete asked to add N sets of an exercise that is NOT in today's workout (e.g. "Add 4 sets of Face Pulls"),
  // delegate cleanly to executeModifyWorkoutExercises(add) rather than bumping every unrelated lift.
  if (
    !specificEx &&
    rawArgs.modifier_type === 'increase_sets' &&
    !isExplicitlyAll &&
    (explicitExQuery || /\b(?:of|for|on)\s+[a-z]/i.test(detailText))
  ) {
    const candidateQuery =
      explicitExQuery ||
      detailText.match(/\b(?:of|for|on)\s+([a-z0-9\s-]{3,40}?)(?:\s+(?:to|in)\s+today|$)/i)?.[1]?.trim() ||
      '';
    const catalogDef = candidateQuery ? findCatalogExercise(candidateQuery, exerciseCatalog, activeWorkout) : undefined;
    if (catalogDef && !activeWorkout.exercises.some((e) => e.exerciseId === catalogDef.id)) {
      const explicitSetMatch = detailText.match(/\b(\d+)\s*(?:working\s*)?sets?\b/i);
      const setsToAdd =
        typeof rawArgs.target_sets === 'number'
          ? rawArgs.target_sets
          : typeof rawArgs.set_delta === 'number'
            ? rawArgs.set_delta
            : explicitSetMatch
              ? Number(explicitSetMatch[1])
              : 3;
      return executeModifyWorkoutExercises(
        {
          action: 'add',
          exercise_name: catalogDef.name,
          sets: Math.max(1, Math.min(8, Math.round(setsToAdd))),
          reason: rawArgs.details,
        },
        context
      );
    }
  }

  // Parse explicit target set count, set delta, or load percentage from args or details text.
  const targetSetsMatch = detailText.match(/\b(?:to|at)\s+(\d+)\s*(?:working\s*)?sets?\b/i);
  const explicitTargetSets =
    typeof rawArgs.target_sets === 'number'
      ? Math.max(1, Math.min(10, Math.round(rawArgs.target_sets)))
      : targetSetsMatch
        ? Math.max(1, Math.min(10, Number(targetSetsMatch[1])))
        : undefined;
  const parsedDeltaMatch = detailText.match(/(?:^|\s)[+-]?(\d+)\s*(?:more|extra|working)?\s*sets?\b/i);
  const deltaStep =
    typeof rawArgs.set_delta === 'number'
      ? Math.max(1, Math.min(5, Math.abs(Math.round(rawArgs.set_delta))))
      : !explicitTargetSets && parsedDeltaMatch
        ? Math.max(1, Math.min(5, Number(parsedDeltaMatch[1])))
        : 1;
  const parsedPctMatch = detailText.match(/(\d+(?:\.\d+)?)\s*%/);
  const loadDropPct =
    typeof rawArgs.load_delta_pct === 'number'
      ? Math.max(5, Math.min(40, Math.abs(rawArgs.load_delta_pct)))
      : parsedPctMatch
        ? Math.max(5, Math.min(40, Number(parsedPctMatch[1])))
        : /\bdeload\b/i.test(detailText)
          ? 10
          : LOW_RECOVERY_LOAD_PERCENT;

  const unit = context.profile.weightUnit || 'kg';
  let changed = false;
  const isShortOnTime = rawArgs.modifier_type === 'short_on_time';
  const minutesBefore = sessionMinutesLeft(activeWorkout);
  const minutesAvailable = Math.max(
    10,
    Math.min(120, Math.round(rawArgs.target_minutes || minutesAvailableIn(rawArgs.details ?? '') || SESSION_LENGTH.shortMinutes))
  );
  if (isShortOnTime && minutesBefore > 0 && minutesBefore <= minutesAvailable) {
    return {
      toolName: 'adjust_workout_volume',
      actionType: 'ADJUST_WORKOUT_VOLUME',
      mutationStatus: 'error',
      summaryText: `**${activeWorkout.name}** already fits: about ${minutesBefore} minutes ${activeWorkout.exercises.some((e) => e.sets.some((s) => s.completed)) ? 'left' : 'with warm-up and rest'}. Nothing needed to change.`,
      errorMessage: 'Already fits the time available.',
    };
  }
  const trimmed = isShortOnTime ? trimSessionToMinutes(activeWorkout.exercises, minutesAvailable) : activeWorkout.exercises;
  if (trimmed !== activeWorkout.exercises) changed = true;
  const updatedExercises = isShortOnTime ? trimmed : activeWorkout.exercises.map((ex, exIdx) => {
    if (specificEx && ex.id !== specificEx.id) return ex;
    const warmups = ex.sets.filter((s) => !isWorkingSet(s));
    const working = ex.sets.filter((s) => isWorkingSet(s));
    const completedWorking = working.filter((s) => s.completed);
    const pendingWorking = working.filter((s) => !s.completed);
    if (pendingWorking.length === 0 && rawArgs.modifier_type !== 'increase_sets') return ex;

    if (rawArgs.modifier_type === 'reduce_sets') {
      const targetRemaining = explicitTargetSets !== undefined ? explicitTargetSets : Math.max(1, working.length - deltaStep);
      const keepTotal = Math.max(completedWorking.length, Math.min(working.length, targetRemaining));
      if (keepTotal < working.length) {
        changed = true;
        const nextSets = [...warmups, ...completedWorking, ...pendingWorking.slice(0, keepTotal - completedWorking.length)].map(
          (s, idx) => ({ ...s, setNumber: idx + 1 })
        );
        return { ...ex, sets: nextSets };
      }
      return ex;
    }

    if (rawArgs.modifier_type === 'increase_sets') {
      const lastWorking = working[working.length - 1];
      if (!lastWorking) return ex;
      const desiredTotal =
        explicitTargetSets !== undefined
          ? Math.min(10, Math.max(working.length, explicitTargetSets))
          : Math.min(10, working.length + deltaStep);
      const addCount = desiredTotal - working.length;
      if (addCount <= 0) return ex;
      changed = true;
      const extras: WorkoutSet[] = Array.from({ length: addCount }, (_, idx) => ({
        ...lastWorking,
        id: `${ex.id}-extra-${Date.now()}-${exIdx}-${idx}`,
        setNumber: ex.sets.length + idx + 1,
        completed: false,
        completedAt: undefined,
      }));
      return { ...ex, sets: [...ex.sets, ...extras] };
    }

    if (rawArgs.modifier_type === 'deload_load') {
      // Lighter weight only: sets, reps and reps in the tank stay as planned (science rule
      // `recovery-low-day-load`). Rounded down to a loadable weight by the shared helper.
      const nextWorking = working.map((s) => {
        if (s.completed || s.targetWeightKg <= 0) return s;
        const reduced = reduceWeightKg(s.targetWeightKg, 1 - loadDropPct / 100, ex.equipment, unit, ex);
        if (reduced >= s.targetWeightKg) return s;
        changed = true;
        return { ...s, targetWeightKg: reduced, actualWeightKg: reduced };
      });
      return { ...ex, sets: [...warmups, ...nextWorking] };
    }

    return ex;
  });

  if (!changed) {
    return {
      toolName: 'adjust_workout_volume',
      actionType: 'ADJUST_WORKOUT_VOLUME',
      mutationStatus: 'error',
      summaryText: specificEx
        ? `**${specificEx.name}** is already at that set count or completed. No volume changes were made.`
        : `Every exercise in **${activeWorkout.name}** is already at its minimum or completed. No volume changes were made.`,
      errorMessage: 'No adjustable pending sets.',
    };
  }

  const workingCountAfter = updatedExercises.reduce(
    (sum, ex) => sum + ex.sets.filter((s) => isWorkingSet(s)).length,
    0
  );
  const updatedWorkout: WorkoutSession = { ...activeWorkout, exercises: updatedExercises };

  // The receipt card says what changed; the reply says why, in terms of the goal. Neither leads with set counts.
  const isTrim = rawArgs.modifier_type === 'reduce_sets' || isShortOnTime;
  const goalPurpose = setIntentPhrase(setIntent(context.profile.goalPhase));
  const exName = (ex: ExerciseSession) => formatSentenceCase(ex.name);
  const workingOf = (ex: ExerciseSession) => ex.sets.filter((s) => isWorkingSet(s)).length;
  const mainLifts = updatedExercises.filter((ex) => workingOf(ex) > 0 && isPrimaryLift(ex));
  const mainLiftNames = mainLifts.slice(0, 3).map(exName);
  const keptList =
    mainLiftNames.length <= 1 ? mainLiftNames.join('') : `${mainLiftNames.slice(0, -1).join(', ')} and ${mainLiftNames[mainLiftNames.length - 1]}`;
  const specificAfter = specificEx ? workingOf(updatedExercises.find((ex) => ex.id === specificEx!.id) ?? specificEx) : 0;

  let previousDisplay: string;
  let nextDisplay: string;
  let detail: string | undefined;
  let summaryText: string;
  if (rawArgs.modifier_type === 'deload_load') {
    previousDisplay = 'Planned weights';
    nextDisplay = `About ${Math.round(loadDropPct)}% lighter`;
    detail = 'Same sets and reps';
    summaryText = `Lightened the sets still to do on ${specificEx ? `**${specificEx.name}** in ` : ''}**${activeWorkout.name}** by about ${Math.round(loadDropPct)}%. Sets and reps stay the same.`;
  } else if (specificEx) {
    previousDisplay = `${exName(specificEx)}: ${workingOf(specificEx)} sets`;
    nextDisplay = `${specificAfter} sets`;
    summaryText = `**${specificEx.name}** now has ${specificAfter} ${specificAfter === 1 ? 'set' : 'sets'}; the rest of **${activeWorkout.name}** is unchanged.`;
  } else if (isTrim) {
    const minutesAfter = sessionMinutesLeft(updatedWorkout);
    previousDisplay = isShortOnTime ? `About ${minutesBefore} minutes` : 'Full session';
    nextDisplay = isShortOnTime ? `About ${minutesAfter} minutes` : 'Shorter session';
    const mainFirst = isShortOnTime && Boolean(keptList);
    const left = updatedExercises.map((e) => e.id);
    const out = activeWorkout.exercises.filter((e) => !left.includes(e.id)).map((e) => exName(e).toLowerCase());
    const outLine = out.length ? ` Left out today: ${out.length === 1 ? out[0] : `${out.slice(0, -1).join(', ')} and ${out[out.length - 1]}`}.` : '';
    // "Most of their work" only when it is true of these numbers.
    const mainSets = (list: ExerciseSession[]) => list.filter((e) => isPrimaryLift(e)).reduce((n, e) => n + workingOf(e), 0);
    const keepsMost = mainSets(updatedExercises) > mainSets(activeWorkout.exercises) / 2;
    const one = mainLifts.length === 1;
    const mainLine = keepsMost
      ? `Your main ${one ? 'lift keeps most of its' : 'lifts keep most of their'} work, because ${one ? 'it trains' : 'they train'} the most muscle in each set, and the smaller lifts are cut back`
      : `Your main ${one ? 'lift comes' : 'lifts come'} first, because ${one ? 'it trains' : 'they train'} the most muscle in each set`;
    detail = mainFirst ? (keepsMost ? `Most work stays on ${keptList}` : `${keptList} first`) : undefined;
    const tooLong = minutesAfter > minutesAvailable ? ' That is as short as it goes, so stop when your time is up.' : '';
    summaryText = mainFirst
      ? `**${activeWorkout.name}** now takes about ${minutesAfter} minutes. ${mainLine}, so the time you have still goes ${goalPurpose}.${outLine}${tooLong}`
      : isShortOnTime
        ? `**${activeWorkout.name}** now takes about ${minutesAfter} minutes, so the time you have still goes ${goalPurpose}.${outLine}${tooLong}`
        : `**${activeWorkout.name}** is shorter now, with each lift cut back evenly, so the time you have still goes ${goalPurpose}.`;
  } else {
    previousDisplay = 'Planned sets';
    nextDisplay = 'More sets';
    summaryText = `Added more sets across **${activeWorkout.name}** ${goalPurpose}.`;
  }

  return commitMutationTransaction({
    context,
    toolName: 'adjust_workout_volume',
    actionType: 'ADJUST_WORKOUT_VOLUME',
    updatedWorkout,
    stateDiff: {
      object_type: 'Workout',
      object_id: activeWorkout.id,
      label:
        rawArgs.modifier_type === 'deload_load'
          ? 'Lighter weights today'
          : rawArgs.modifier_type === 'increase_sets'
            ? 'Sets added'
            : 'Workout shortened',
      previous_state: { display: previousDisplay, working_sets: workingCountBefore },
      new_state: { display: nextDisplay, working_sets: workingCountAfter, ...(detail ? { detail } : {}) },
    },
    summaryText,
    navigateTarget: 'train',
    navigateLabel: 'View Workout',
  });
}

export interface SaveAthleteMemoryArgs {
  fact_category: AthleteMemoryCategory;
  fact_value: string;
}

export async function executeSaveAthleteMemory(
  rawArgs: SaveAthleteMemoryArgs,
  context: CoachToolExecutionContext
): Promise<CoachToolOutcome> {
  const cleanedValue = (rawArgs.fact_value || '').trim();
  if (!cleanedValue) {
    return {
      toolName: 'save_athlete_memory',
      actionType: 'SAVE_ATHLETE_MEMORY',
      mutationStatus: 'error',
      summaryText: 'No memory detail was provided to save.',
      errorMessage: 'Empty memory fact.',
    };
  }

  const existing = context.profile.athleteMemories ?? [];
  const fact = createMemoryFact(rawArgs.fact_category || 'preference', cleanedValue, context.exerciseCatalog);
  const deduped = existing.filter(
    (m) => m.value.toLowerCase() !== fact.value.toLowerCase() || m.category !== fact.category
  );
  const nextMemories = [...deduped, fact].slice(-25);

  return commitMutationTransaction({
    context,
    toolName: 'save_athlete_memory',
    actionType: 'SAVE_ATHLETE_MEMORY',
    updatedProfile: { athleteMemories: nextMemories },
    memorySaved: fact,
    stateDiff: {
      object_type: 'Athlete',
      object_id: context.profile.name || 'athlete',
      label: 'Memory Updated',
      previous_state: { display: `${existing.length} saved note${existing.length === 1 ? '' : 's'}`, count: existing.length },
      new_state: { display: `${fact.category}: ${fact.value}`, count: nextMemories.length },
    },
    summaryText:
      fact.category === 'injury' || fact.category === 'contraindication'
        ? `Saved to your athlete profile: **${fact.value}**. ${MEDICAL_BOUNDARY.memoryReferral}`
        : `Saved to your athlete profile: **${fact.value}**. I will apply this context in future coaching and exercise suggestions.`,
  });
}

export interface ModifyWorkoutExercisesArgs {
  action: 'add' | 'remove';
  exercise_name: string;
  sets?: number;
  reason?: string;
}

function buildCalibratedAddedExercise(
  def: ExerciseDefinition,
  setsCount: number,
  workout: WorkoutSession,
  context: CoachToolExecutionContext
): { exercise: ExerciseSession; fallbackKg: number; isPureBw: boolean } {
  // The same new exercise and the same load engine as the Workout tab's "Add exercise" sheet.
  const isPureBw = def.equipment === 'bodyweight' && !def.isWeightedCalisthenic;
  const exercise = prepareAddedExercise(workout, newExerciseSession(def, setsCount), {
    history: context.workouts,
    bodyweightKg: context.bodyweightEmaKg,
    readinessState: context.readinessState,
    gender: context.profile.gender,
    experienceLevel: context.profile.experienceLevel,
    unit: context.profile.weightUnit || 'kg',
  });
  const fallbackKg = isPureBw ? 0 : (exercise.sets.find((s) => isWorkingSet(s))?.targetWeightKg ?? 0);
  return { exercise, fallbackKg, isPureBw };
}

export async function executeModifyWorkoutExercises(
  rawArgs: ModifyWorkoutExercisesArgs,
  context: CoachToolExecutionContext
): Promise<CoachToolOutcome> {
  const { activeWorkout, exerciseCatalog } = context;
  const query = cleanExerciseQuery(rawArgs.exercise_name);
  if (!query) {
    return {
      toolName: 'modify_workout_exercises',
      actionType: rawArgs.action === 'remove' ? 'REMOVE_EXERCISE' : 'ADD_EXERCISE',
      mutationStatus: 'error',
      summaryText: 'Tell me which exercise you want to add or remove from today\'s workout.',
      errorMessage: 'Missing exercise name.',
    };
  }

  if (rawArgs.action === 'remove') {
    const target = findWorkoutExercise(query, activeWorkout, exerciseCatalog);
    if (!target) {
      return {
        toolName: 'modify_workout_exercises',
        actionType: 'REMOVE_EXERCISE',
        mutationStatus: 'error',
        summaryText: `Couldn't find "${query}" in today's **${activeWorkout.name}** session. No exercises were removed.`,
        errorMessage: 'Exercise not in active workout.',
      };
    }
    const completedSets = target.sets.filter((s) => s.completed);
    const pendingSets = target.sets.filter((s) => !s.completed);
    if (completedSets.length > 0 && pendingSets.length === 0) {
      return {
        toolName: 'modify_workout_exercises',
        actionType: 'REMOVE_EXERCISE',
        mutationStatus: 'error',
        summaryText: `All sets on **${target.name}** are already logged, so it stays in **${activeWorkout.name}**.`,
        errorMessage: 'Cannot remove exercise with all sets completed.',
      };
    }
    if (completedSets.length === 0 && activeWorkout.exercises.length <= 1) {
      return {
        toolName: 'modify_workout_exercises',
        actionType: 'REMOVE_EXERCISE',
        mutationStatus: 'error',
        summaryText: `**${target.name}** is the only exercise left in **${activeWorkout.name}**. Swap it for another lift or log a rest day instead.`,
        errorMessage: 'Cannot empty active workout.',
      };
    }
    // The same remove as Skip today on the card: logged sets stay, nothing done is lost.
    const nextExercises = removeExerciseFromWorkout(activeWorkout, target.id).exercises;
    return commitMutationTransaction({
      context,
      toolName: 'modify_workout_exercises',
      actionType: 'REMOVE_EXERCISE',
      updatedWorkout: { ...activeWorkout, exercises: nextExercises },
      stateDiff: {
        object_type: 'Workout',
        object_id: activeWorkout.id,
        label: 'Exercise Removed',
        previous_state: { display: `${activeWorkout.exercises.length} exercises` },
        new_state: { display: `${nextExercises.length} exercises (removed ${target.name})` },
      },
      summaryText:
        completedSets.length > 0
          ? `Kept your ${completedSets.length} logged set${completedSets.length === 1 ? '' : 's'} on **${target.name}** and removed remaining pending sets from **${activeWorkout.name}**.`
          : `Removed **${target.name}** from **${activeWorkout.name}**.`,
      navigateTarget: 'train',
      navigateLabel: 'View Workout',
    });
  }

  const def = findCatalogExercise(query, exerciseCatalog, activeWorkout);
  if (!def) {
    return {
      toolName: 'modify_workout_exercises',
      actionType: 'ADD_EXERCISE',
      mutationStatus: 'error',
      summaryText: `Couldn't find "${query}" in the exercise library. No exercises were added.`,
      errorMessage: 'Exercise not found.',
    };
  }
  if (activeWorkout.exercises.some((e) => e.exerciseId === def.id)) {
    return {
      toolName: 'modify_workout_exercises',
      actionType: 'ADD_EXERCISE',
      mutationStatus: 'error',
      summaryText: `**${def.name}** is already in today's **${activeWorkout.name}** session.`,
      errorMessage: 'Exercise already present.',
    };
  }

  const unit = context.profile.weightUnit || 'kg';
  const { exercise: finalEx, fallbackKg, isPureBw } = buildCalibratedAddedExercise(
    def,
    rawArgs.sets ?? 3,
    activeWorkout,
    context
  );

  return commitMutationTransaction({
    context,
    toolName: 'modify_workout_exercises',
    actionType: 'ADD_EXERCISE',
    updatedWorkout: addExerciseToWorkout(activeWorkout, finalEx),
    stateDiff: {
      object_type: 'Workout',
      object_id: activeWorkout.id,
      label: 'Exercise Added',
      previous_state: { display: `${activeWorkout.exercises.length} exercises` },
      new_state: { display: `${activeWorkout.exercises.length + 1} exercises (+ ${def.name})` },
    },
    summaryText: `Added **${def.name}** (${finalEx.sets.filter((s) => isWorkingSet(s)).length} working sets @ ${isPureBw ? 'bodyweight' : `${formatWeight(fallbackKg, unit)}${def.equipment === 'dumbbell' && !usesOneDumbbell(def) ? ' each' : ''}`}) to **${activeWorkout.name}**.`,
    navigateTarget: 'train',
    navigateLabel: 'View Workout',
  });
}

const LOCATION_LABELS: Record<TrainingLocation, string> = {
  gym: trainingLocationLabel('gym'),
  home: trainingLocationLabel('home'),
  travel: trainingLocationLabel('travel'),
};

export interface SwitchLocationArgs {
  location: TrainingLocation;
  week?: number;
  constraint_text?: string;
  max_dumbbell_kg?: number;
  max_session_minutes?: number;
  duration_days?: number;
}

export async function executeSwitchLocation(
  rawArgs: SwitchLocationArgs,
  context: CoachToolExecutionContext
): Promise<CoachToolOutcome> {
  const targetLoc: TrainingLocation =
    rawArgs.location === 'home' || rawArgs.location === 'travel' ? rawArgs.location : 'gym';
  const nowMs = Date.now();
  const unit = context.profile.weightUnit || 'kg';

  const activePlanForWeek = resolveActivePlan(context.profile);
  const maxPlanWeeks = Math.max(6, ...activePlanForWeek.templates.map((t) => t.week));
  if (typeof rawArgs.week === 'number' && rawArgs.week >= 1 && rawArgs.week <= maxPlanWeeks) {
    const targetWeek = Math.round(rawArgs.week);
    const currentSchedule = { ...(context.profile.scheduledWeekLocations || {}) };
    const prevWeekLoc = currentSchedule[targetWeek] ?? context.profile.activeLocation ?? 'gym';
    currentSchedule[targetWeek] = targetLoc;
    const updatedProfile: Partial<UserProfile> = { scheduledWeekLocations: currentSchedule };
    let updatedWorkout: WorkoutSession | undefined;

    const planOverview = buildPlanOverview(
      context.workouts,
      activePlanForWeek,
      context.activities ?? [],
      context.profile.planCycleStarts,
      context.profile.planStartWorkouts
    );
    const currentPlanWeek = isPlanProgram(context.profile.programType)
      ? activePlanForWeek.templates.find((t) => t.workoutNumber === planOverview.nextWorkoutNumber)?.week ||
        context.profile.mesocycleWeek ||
        1
      : context.profile.mesocycleWeek || 1;

    if (currentPlanWeek === targetWeek && context.activeWorkout.location !== targetLoc) {
      const weekOverlay = createOverlayForTrainingLocation(
        targetLoc,
        context.profile.homeEquipment,
        nowMs,
        {
          scope: 'WEEK_OVERRIDE',
          maxDumbbellKg: context.profile.equipmentInventories?.home?.dumbbellMaxKg ?? null,
          dumbbellStepKg: context.profile.equipmentInventories?.home?.dumbbellStepKg ?? null,
        }
      );
      updatedWorkout = applyEnvironmentOverlayToSession({
        session: context.activeWorkout,
        overlay: weekOverlay,
        exerciseCatalog: context.exerciseCatalog,
        historicalWorkouts: context.workouts,
        storedProgressionStates: context.profile.exerciseProgressionStates,
        userBodyweightKg: context.bodyweightEmaKg,
        nowMs,
        unit,
      });
      updatedProfile.activeLocation = targetLoc;
      updatedProfile.activeEnvironmentOverlay = weekOverlay;
    }

    const summary =
      targetLoc === 'travel'
        ? `Done. Week ${targetWeek} of your program is set to bodyweight training. When you reach it, each workout switches to exercises that need no equipment, like push-ups, split squats and inverted rows, with reps matched to your strength. Back early? Switch to the gym from the Workout tab.`
        : `Scheduled Week ${targetWeek} for **${LOCATION_LABELS[targetLoc]}** mode.`;

    return commitMutationTransaction({
      context,
      toolName: 'switch_location',
      actionType: 'SCHEDULE_LOCATION_WEEK',
      updatedProfile,
      updatedWorkout,
      stateDiff: {
        object_type: 'Program',
        object_id: `week-${targetWeek}`,
        label: `Week ${targetWeek} Location`,
        previous_state: { display: `Week ${targetWeek}: ${LOCATION_LABELS[prevWeekLoc]}` },
        new_state: { display: `Week ${targetWeek}: ${LOCATION_LABELS[targetLoc]}` },
      },
      summaryText: summary,
      navigateTarget: updatedWorkout ? 'train' : 'program',
      navigateLabel: updatedWorkout ? 'View Workout' : 'View Program',
    });
  }

  const prevLoc = context.activeWorkout.location ?? context.profile.activeLocation ?? 'gym';
  const prevOverlay = resolveActiveOverlay(context.profile.activeEnvironmentOverlay, nowMs).active;

  // Build unified EnvironmentOverlay from natural-language constraints, structured caps, or TrainingLocation.
  let nextOverlay: EnvironmentOverlay | null = null;
  const hasStructuredConstraint =
    Boolean(rawArgs.constraint_text && rawArgs.constraint_text.trim().length > 0) ||
    typeof rawArgs.max_dumbbell_kg === 'number' ||
    typeof rawArgs.max_session_minutes === 'number' ||
    typeof rawArgs.duration_days === 'number';

  if (rawArgs.constraint_text && rawArgs.constraint_text.trim().length > 0) {
    const parsed = parseEnvironmentConstraintText(rawArgs.constraint_text, { nowMs });
    nextOverlay = parsed.activeProfileType === 'HOME_GYM' ? null : parsed;
  } else if (hasStructuredConstraint) {
    const scope =
      typeof rawArgs.duration_days === 'number' && rawArgs.duration_days > 1
        ? 'CUSTOM_UNTIL_DATE'
        : 'TODAY_ONLY';
    const expiresAtEpochMs =
      typeof rawArgs.duration_days === 'number' && rawArgs.duration_days > 0
        ? nowMs + Math.round(rawArgs.duration_days) * DAY_MS
        : undefined;
    const profileType =
      typeof rawArgs.max_dumbbell_kg === 'number'
        ? 'HOTEL_DUMBBELLS'
        : typeof rawArgs.max_session_minutes === 'number' && targetLoc === 'gym'
        ? 'TIME_CONSTRAINED'
        : targetLoc === 'travel'
        ? 'BODYWEIGHT'
        : targetLoc === 'home'
        ? 'CUSTOM'
        : 'HOME_GYM';
    nextOverlay =
      profileType === 'HOME_GYM'
        ? null
        : createPresetOverlay(profileType, scope, {
            nowMs,
            maxDumbbellKg: rawArgs.max_dumbbell_kg ?? null,
            maxSessionMinutes: rawArgs.max_session_minutes ?? null,
            expiresAtEpochMs,
            homeEquipment: context.profile.homeEquipment,
          });
  } else {
    nextOverlay = createOverlayForTrainingLocation(targetLoc, context.profile.homeEquipment, nowMs, {
      maxDumbbellKg: context.profile.equipmentInventories?.home?.dumbbellMaxKg ?? null,
      dumbbellStepKg: context.profile.equipmentInventories?.home?.dumbbellStepKg ?? null,
    });
  }

  const resolvedLoc: TrainingLocation = nextOverlay ? overlayToTrainingLocation(nextOverlay) : 'gym';

  let baseSessionForOverlay = context.activeWorkout;
  const returningToGymWithoutAnchors =
    !nextOverlay &&
    (context.activeWorkout.location ?? context.profile.activeLocation) !== 'gym' &&
    !context.activeWorkout.exercises.some((ex) => Boolean(ex.anchorExerciseId));

  if (returningToGymWithoutAnchors) {
    const adaptedGym = adaptWorkoutSessionToLocation(
      context.activeWorkout,
      'gym',
      context.profile.homeEquipment || [],
      context.exerciseCatalog,
      context.workouts,
      context.readinessState,
      context.bodyweightEmaKg
    );
    baseSessionForOverlay = prepareSessionForAthlete(adaptedGym, {
      history: context.workouts,
      bodyweightKg: context.bodyweightEmaKg,
      readinessState: context.readinessState,
      gender: context.profile.gender,
      experienceLevel: context.profile.experienceLevel,
      unit,
      isProgramPlan: isPlanProgram(context.profile.programType),
    });
  }

  const updatedWorkout = applyEnvironmentOverlayToSession({
    session: baseSessionForOverlay,
    overlay: nextOverlay,
    exerciseCatalog: context.exerciseCatalog,
    historicalWorkouts: context.workouts,
    storedProgressionStates: context.profile.exerciseProgressionStates,
    userBodyweightKg: context.bodyweightEmaKg,
    nowMs,
    unit,
  });

  let reply: string;
  if (nextOverlay && hasStructuredConstraint) {
    const capPart = nextOverlay.maxDumbbellKg
      ? ` with dumbbells capped at ${formatWeight(nextOverlay.maxDumbbellKg, unit)}`
      : '';
    const minsPart = nextOverlay.maxSessionMinutes
      ? `, now about ${sessionMinutesLeft(updatedWorkout)} minutes`
      : '';
    const expiryPart =
      nextOverlay.scope === 'CUSTOM_UNTIL_DATE' && nextOverlay.expiresAtEpochMs
        ? ` Auto-reverts to your master program after ${localDateString(new Date(nextOverlay.expiresAtEpochMs))}.`
        : nextOverlay.scope === 'WEEK_OVERRIDE'
        ? ' Auto-reverts to your master program at the end of this week.'
        : ' Applies to today only — your master program stays untouched.';
    reply = `Switched to **${nextOverlay.label}**${capPart}${minsPart}. Set 1 weights are anchored from your gym history and will calibrate on the fly.${expiryPart}`;
  } else {
    reply =
      resolvedLoc === 'travel'
        ? `Switched today's workout to bodyweight. Every exercise now needs no equipment, with reps matched to your strength.`
        : resolvedLoc === 'home'
        ? `Switched today's workout to home. It now uses ${(context.profile.homeEquipment || []).map(homeEquipmentLabel).join(', ') || 'your bodyweight'}.`
        : `Switched today's workout back to the gym, with barbells, cables and machines available again.`;
  }

  const firstSwappedWhy = updatedWorkout.exercises
    .map((ex) =>
      buildSwapWhyThisWorksForExercise({
        exercise: ex,
        exerciseCatalog: context.exerciseCatalog,
        unit,
      })
    )
    .find(Boolean);
  const locationWhyClause =
    firstSwappedWhy && resolvedLoc !== 'gym'
      ? `\n\n**Why these swaps work:** ${firstSwappedWhy.whyBullets[0] ?? firstSwappedWhy.tier1}`
      : '';

  return commitMutationTransaction({
    context,
    toolName: 'switch_location',
    actionType: 'SWITCH_LOCATION',
    updatedProfile: {
      activeLocation: resolvedLoc,
      activeEnvironmentOverlay: nextOverlay,
    },
    updatedWorkout,
    stateDiff: {
      object_type: 'Workout',
      object_id: context.activeWorkout.id,
      label: nextOverlay && hasStructuredConstraint ? 'Environment Overlay Applied' : 'Location Switched',
      previous_state: { display: prevOverlay ? prevOverlay.label : LOCATION_LABELS[prevLoc] },
      new_state: { display: nextOverlay ? nextOverlay.label : LOCATION_LABELS[resolvedLoc] },
    },
    summaryText: `${reply}${locationWhyClause}`,
    navigateTarget: 'train',
    navigateLabel: 'View Workout',
  });
}

export interface UpdateHomeEquipmentArgs {
  action: 'add' | 'remove';
  equipment: HomeEquipmentTag[];
  /** Heaviest home dumbbell, kg each, when the athlete says it. */
  dumbbell_max_kg?: number;
}

export async function executeUpdateHomeEquipment(
  rawArgs: UpdateHomeEquipmentArgs,
  context: CoachToolExecutionContext
): Promise<CoachToolOutcome> {
  const validTags = (rawArgs.equipment || []).filter((t): t is HomeEquipmentTag => (HOME_EQUIPMENT_TAGS as string[]).includes(t));
  if (validTags.length === 0) {
    return {
      toolName: 'update_home_equipment',
      actionType: 'UPDATE_EQUIPMENT',
      mutationStatus: 'error',
      summaryText: `No recognized home equipment items were named (supported: ${HOME_EQUIPMENT_TAGS.map(homeEquipmentLabel).join(', ')}).`,
      errorMessage: 'No recognized equipment tags.',
    };
  }

  const prevList = context.profile.homeEquipment || [];
  const nextSet = new Set<HomeEquipmentTag>(prevList);
  for (const tag of validTags) {
    if (rawArgs.action === 'remove') nextSet.delete(tag);
    else nextSet.add(tag);
  }
  const nextEquip = Array.from(nextSet);
  const changedLabels = validTags.map(homeEquipmentLabel).join(', ');

  let updatedWorkout: WorkoutSession | undefined;
  if (context.activeWorkout.location === 'home') {
    const adapted = adaptWorkoutSessionToLocation(
      context.activeWorkout,
      'home',
      nextEquip,
      context.exerciseCatalog,
      context.workouts,
      context.readinessState,
      context.bodyweightEmaKg
    );
    updatedWorkout = prepareSessionForAthlete(adapted, {
      history: context.workouts,
      bodyweightKg: context.bodyweightEmaKg,
      readinessState: context.readinessState,
      gender: context.profile.gender,
      experienceLevel: context.profile.experienceLevel,
      unit: context.profile.weightUnit || 'kg',
      isProgramPlan: isPlanProgram(context.profile.programType),
    });
  }

  const unit = context.profile.weightUnit || 'kg';
  const maxKg = Number(rawArgs.dumbbell_max_kg);
  const limitKg = rawArgs.action === 'add' && validTags.includes('dumbbells') && maxKg >= 1 && maxKg <= 100 ? maxKg : undefined;
  const homeInventory = limitKg
    ? { ...(context.profile.equipmentInventories?.home ?? createDefaultEquipmentInventory('home', unit)), dumbbellMode: 'range' as const, dumbbellMaxKg: limitKg }
    : undefined;
  const newTags = validTags.filter((t) => !prevList.includes(t));
  const listOf = (tags: HomeEquipmentTag[]) => tags.map((t) => homeEquipmentLabel(t)).join(', ');

  let reply: string;
  if (rawArgs.action === 'add' && (limitKg || newTags.length < validTags.length)) {
    // Said exactly: what is new, what was already there, and the heaviest dumbbell now planned for.
    const had = validTags.filter((t) => !newTags.includes(t));
    reply = [
      newTags.length ? `Added ${listOf(newTags)} to your home equipment.` : '',
      had.length ? `${listOf(had)} ${had.length === 1 && !homeEquipmentLabel(had[0]).endsWith('s') ? 'was' : 'were'} already on your list.` : '',
      limitKg ? `Home workouts now use dumbbells up to ${formatWeight(limitKg, unit)} each.` : '',
    ].filter(Boolean).join(' ');
  } else if (rawArgs.action === 'remove') {
    reply = `Done. Removed ${changedLabels} from your home equipment, so your home workouts and swap options won't use ${validTags.length === 1 ? 'it' : 'them'}.`;
  } else if (validTags.length === 1 && validTags[0] === 'pullup_bar') {
    reply = `Nice addition. I've added the Pull-Up Bar to your home equipment, so your home workouts can now include pull-ups and chin-ups.`;
  } else if (validTags.length === 1 && validTags[0] === 'dumbbells') {
    reply = `Great. I've added Dumbbells to your home equipment, so your home workouts can now include dumbbell presses, rows and Romanian deadlifts.`;
  } else if (validTags.length === 1 && validTags[0] === 'bench') {
    reply = `Added an Exercise Bench to your home equipment. Your home workouts can now include flat and incline presses with proper back support.`;
  } else if (validTags.length === 1 && validTags[0] === 'trx') {
    reply = `Added the TRX Suspension Trainer to your home equipment. Your home workouts can now include TRX rows, push-ups and single-leg squats.`;
  } else {
    reply = `Added ${changedLabels} to your home equipment. Your home workouts and swap options can now use ${validTags.length === 1 ? 'it' : 'them'}.`;
  }

  return commitMutationTransaction({
    context,
    toolName: 'update_home_equipment',
    actionType: 'UPDATE_EQUIPMENT',
    updatedProfile: {
      homeEquipment: nextEquip,
      ...(homeInventory ? { equipmentInventories: { ...(context.profile.equipmentInventories ?? {}), home: homeInventory } } : {}),
    },
    updatedWorkout,
    stateDiff: {
      object_type: 'Athlete',
      object_id: 'home-equipment',
      label: 'Equipment Updated',
      previous_state: { display: prevList.map(homeEquipmentLabel).join(', ') || 'None' },
      new_state: { display: nextEquip.map(homeEquipmentLabel).join(', ') || 'None' },
    },
    summaryText: reply,
    navigateTarget: updatedWorkout ? 'train' : undefined,
    navigateLabel: updatedWorkout ? 'View Workout' : undefined,
  });
}

export interface SwitchProgramArgs {
  program_name: string;
}

export function resolveProgramSelection(
  query: string,
  profile: UserProfile
): { id: ProgramSplitType; name: string } | null {
  const lower = query.toLowerCase().trim();
  if (!lower) return null;
  for (const custom of profile.customPlans ?? []) {
    const cname = custom.name.toLowerCase();
    if (
      lower === custom.id.toLowerCase() ||
      lower.includes(cname) ||
      cname.includes(lower) ||
      (cname.includes('phase 1') && /\bphase\s*1\b/i.test(lower)) ||
      (cname.includes('bt') && /\bbt\b/i.test(lower))
    ) {
      return { id: custom.id, name: custom.name };
    }
  }
  if (/\b(muscle_building_6wk|6[\s-]*week\s*muscle|muscle\s*building|muscle\s*(?:plan|program))\b/i.test(lower)) {
    return { id: 'muscle_building_6wk', name: '6-Week Muscle Building Program' };
  }
  if (/\b(starter_4day|4[\s-]*day|lift\s*4|four\s*day|upper\s*[\/-]?\s*lower|upper\s+and\s+lower)\b/i.test(lower)) {
    return { id: 'starter_4day', name: '6-Week Starter Program (4-Day Upper/Lower)' };
  }
  if (/\b(starter_2day|2[\s-]*days?|two[\s-]*days?|lift\s*2|2\s*workouts?|twice\s+a\s+week)\b/i.test(lower)) {
    return { id: 'starter_2day', name: '6-Week Starter Program (2-Day Full Body)' };
  }
  if (/\b(starter_6wk|starter\s*plan|starter|3[\s-]*day|three\s*day|3\s*workouts?|full[\s-]*body)\b/i.test(lower)) {
    return { id: 'starter_6wk', name: '6-Week Starter Program (3-Day Full Body)' };
  }
  return null;
}

export async function executeSwitchProgram(
  rawArgs: SwitchProgramArgs,
  context: CoachToolExecutionContext
): Promise<CoachToolOutcome> {
  const matchedPlan = resolveProgramSelection(rawArgs.program_name || '', context.profile);
  const currentPlan = resolveActivePlan(context.profile);
  if (!matchedPlan) {
    return {
      toolName: 'switch_program',
      actionType: 'SWITCH_PROGRAM_SPLIT',
      mutationStatus: 'error',
      summaryText: `Couldn't find a saved program matching "${rawArgs.program_name || 'that'}". Active program remains **${currentPlan.name}**.`,
      errorMessage: 'Program not found.',
    };
  }
  if (matchedPlan.id === 'muscle_building_6wk' && !canUseMusclePlan(context.profile.email)) {
    return {
      toolName: 'switch_program',
      actionType: 'SWITCH_PROGRAM_SPLIT',
      mutationStatus: 'error',
      summaryText: `The 6-Week Muscle Building Program isn't enabled on this account, so I kept **${currentPlan.name}** active.`,
      errorMessage: 'Program not unlocked.',
    };
  }

  // The days define the program: fewer workouts a week than training days lifts on the days furthest apart (liftDaysOf);
  // the days the athlete gave stay saved, so a program with more workouts uses them all again.
  const fittedDays = trainingDaysForProgram(context.profile.habitAnchor, matchedPlan.id as ProgramSplitType);
  const nextProfile: UserProfile = { ...context.profile, programType: matchedPlan.id };
  const targetPlan = resolveActivePlan(nextProfile);
  const nextNum = getNextProgramWorkoutNumber(
    context.workouts,
    targetPlan,
    nextProfile.planCycleStarts,
    nextProfile.planStartWorkouts
  );
  const nextWeek = targetPlan.templates.find((t) => t.workoutNumber === nextNum)?.week ?? 1;
  const freshWorkout = buildPreparedSessionForReset(targetPlan, nextNum, context, nextProfile);

  return commitMutationTransaction({
    context,
    toolName: 'switch_program',
    actionType: 'SWITCH_PROGRAM_SPLIT',
    updatedProfile: { programType: matchedPlan.id, mesocycleWeek: nextWeek },
    updatedWorkout: freshWorkout,
    stateDiff: {
      object_type: 'Program',
      object_id: targetPlan.id,
      label: 'Program Updated',
      previous_state: { display: currentPlan.id === 'starter_2day' ? '6-Week Starter Program (2-Day Full Body)' : currentPlan.id === 'starter_4day' ? '6-Week Starter Program (4-Day Upper/Lower)' : currentPlan.id === 'starter_6wk' ? '6-Week Starter Program (3-Day Full Body)' : currentPlan.name },
      new_state: { display: matchedPlan.name },
    },
    summaryText: `Switched your program to **${matchedPlan.name}**. Your next session on the Workout tab is **Workout ${nextNum} of ${targetPlan.templates.length}: ${planWorkoutLabel(freshWorkout.name)}** (Week ${nextWeek}).${
      fittedDays ? ` You lift on ${formatTrainingDays(fittedDays)}, the days furthest apart, so each muscle has time to recover.` : ''
    }`,
    navigateTarget: 'program',
    navigateLabel: 'View Program',
  });
}

export interface SwitchGoalPhaseArgs {
  goal_phase: GoalPhase;
}

export async function executeSwitchGoalPhase(
  rawArgs: SwitchGoalPhaseArgs,
  context: CoachToolExecutionContext
): Promise<CoachToolOutcome> {
  const prevGoal = context.profile.goalPhase;
  const targetGoal: GoalPhase =
    rawArgs.goal_phase === 'Cut / Recomp' || rawArgs.goal_phase === 'Maingain' ? rawArgs.goal_phase : 'Lean Bulk';

  const nextProfile: UserProfile = { ...context.profile, goalPhase: targetGoal };
  let updatedWorkout: WorkoutSession | undefined;
  const hasStartedSets = context.activeWorkout.exercises.some((ex) => ex.sets.some((st) => st.completed));
  if (!hasStartedSets && isPlanProgram(nextProfile.programType)) {
    const plan = resolveActivePlan(nextProfile);
    if (plan.id !== 'muscle_building_6wk' && !plan.id.startsWith('custom:')) {
      const nextNum = getNextProgramWorkoutNumber(
        context.workouts,
        plan,
        nextProfile.planCycleStarts,
        nextProfile.planStartWorkouts
      );
      updatedWorkout = buildPreparedSessionForReset(plan, nextNum, context, nextProfile);
    }
  }

  const reply =
    targetGoal === 'Cut / Recomp'
      ? `Your goal is now ${GOAL_DISPLAY_NAME[targetGoal]}. From your next workout the big lifts stay heavy, with no extra sets, so you keep your strength and muscle while you eat a little less.`
      : targetGoal === 'Lean Bulk'
      ? `Your goal is now ${GOAL_DISPLAY_NAME[targetGoal]}. From your next workout your sets build across the 6 weeks, with an extra set on smaller muscles in the last two weeks.`
      : `Your goal is now ${GOAL_DISPLAY_NAME[targetGoal]}. From your next workout you'll keep a steady 3 sets per exercise to get stronger without wearing yourself down.`;

  return commitMutationTransaction({
    context,
    toolName: 'switch_goal_phase',
    actionType: 'SWITCH_GOAL_PHASE',
    updatedProfile: { goalPhase: targetGoal },
    updatedWorkout,
    stateDiff: {
      object_type: 'Goal',
      object_id: 'goal-phase',
      label: 'Goal Updated',
      previous_state: { display: GOAL_DISPLAY_NAME[prevGoal] || prevGoal },
      new_state: { display: GOAL_DISPLAY_NAME[targetGoal] },
    },
    summaryText: reply,
    navigateTarget: 'analytics',
    navigateLabel: 'View Goals',
    navigateDetail: { detail: 'goals' },
  });
}

export async function executeLogRestDay(
  _rawArgs: { reason?: string },
  context: CoachToolExecutionContext
): Promise<CoachToolOutcome> {
  if (hasInProgressSets(context.activeWorkout)) {
    return {
      toolName: 'log_rest_day',
      actionType: 'SHIFT_WORKOUT',
      mutationStatus: 'error',
      summaryText: `You already have logged sets in **${context.activeWorkout.name}** today. Finish the session or ask to reset your workout if you're stopping early.`,
      errorMessage: 'Active workout already has completed sets.',
    };
  }
  const today = new Date();
  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate() + 1);
  const tomorrowStr = localDateString(tomorrow);
  const streak = computeTrainingStreak(context.workouts, Date.now(), activeDayDates(context.activities ?? []));
  const updatedWorkout: WorkoutSession = { ...context.activeWorkout, date: tomorrowStr };

  return commitMutationTransaction({
    context,
    toolName: 'log_rest_day',
    actionType: 'SHIFT_WORKOUT',
    updatedWorkout,
    stateDiff: {
      object_type: 'Workout',
      object_id: context.activeWorkout.id,
      label: 'Rest Day Logged',
      previous_state: { display: `${context.activeWorkout.name} (today)` },
      new_state: { display: `${context.activeWorkout.name} (tomorrow)` },
    },
    summaryText: `Rest day logged. ${context.activeWorkout.name} will be waiting for you tomorrow. Missing a day doesn't set your program back${streak > 0 ? `, and your ${streak}-day streak is safe` : ''}.`,
    navigateTarget: 'train',
    navigateLabel: 'View Workout',
  });
}

export interface UpdateGoalsToolArgs {
  action: 'set_sessions_per_week' | 'set_step_goal' | 'set_lift_goal' | 'set_strength_focus' | 'remove_custom_goal' | 'reset_goals';
  value?: number;
  metric?: 'weight' | 'reps';
  unit?: 'kg' | 'lb';
  exercise_name?: string;
}

export async function executeUpdateGoals(
  rawArgs: UpdateGoalsToolArgs,
  context: CoachToolExecutionContext
): Promise<CoachToolOutcome> {
  const unit = rawArgs.unit || context.profile.weightUnit || 'kg';
  let syntheticMsg = '';
  switch (rawArgs.action) {
    case 'reset_goals':
      syntheticMsg = 'reset my goals';
      break;
    case 'set_sessions_per_week':
      syntheticMsg = `change my goal to ${Math.round(rawArgs.value ?? 3)} times a week`;
      break;
    case 'set_step_goal':
      syntheticMsg = `set a steps goal of ${Math.round(rawArgs.value ?? 8000)}`;
      break;
    case 'set_strength_focus':
      syntheticMsg = `follow my ${rawArgs.exercise_name || 'bench press'} strength level`;
      break;
    case 'remove_custom_goal':
      syntheticMsg = `remove my ${rawArgs.exercise_name ? `${rawArgs.exercise_name} ` : ''}goal`;
      break;
    case 'set_lift_goal': {
      const targetStr =
        rawArgs.metric === 'reps'
          ? `${Math.round(rawArgs.value ?? 10)} reps`
          : `${rawArgs.value ?? 100} ${unit}`;
      syntheticMsg = `set a goal of ${targetStr} on ${rawArgs.exercise_name || 'bench press'}`;
      break;
    }
  }

  const result = detectGoalChange(
    syntheticMsg.toLowerCase(),
    context.profile,
    context.activeWorkout,
    context.workouts,
    context.exerciseCatalog
  );
  if (!result || !result.changed) {
    return {
      toolName: 'update_goals',
      actionType: 'UPDATE_GOALS',
      mutationStatus: 'error',
      summaryText: result?.reply || "Tell me what goal you'd like to set (for example, weekly sessions, daily steps, or a lift target).",
      errorMessage: 'Goal update not applied.',
    };
  }

  return commitMutationTransaction({
    context,
    toolName: 'update_goals',
    actionType: 'UPDATE_GOALS',
    updatedProfile: { goalSettings: result.goalSettings },
    stateDiff: {
      object_type: 'Goal',
      object_id: 'goals',
      label: 'Goals Updated',
      previous_state: { display: `${(context.profile.goalSettings?.customGoals?.length ?? 0)} custom goal(s)` },
      new_state: { display: result.summary || 'Goals updated' },
    },
    summaryText: result.reply,
    navigateTarget: 'analytics',
    navigateLabel: 'View Goals',
    navigateDetail: { detail: 'goals' },
  });
}

export interface UpdateProgressWidgetsToolArgs {
  action: 'add' | 'remove' | 'reset';
  widget_names?: string[];
}

export async function executeUpdateProgressWidgets(
  rawArgs: UpdateProgressWidgetsToolArgs,
  context: CoachToolExecutionContext
): Promise<CoachToolOutcome> {
  const names = (rawArgs.widget_names || []).filter(Boolean).join(', ');
  const syntheticMsg =
    rawArgs.action === 'reset'
      ? 'reset my progress widgets'
      : `${rawArgs.action === 'remove' ? 'remove' : 'add'} ${names} ${rawArgs.action === 'remove' ? 'from' : 'to'} my progress page`;

  const result = detectProgressWidgetChange(
    syntheticMsg.toLowerCase(),
    context.profile,
    context.exerciseCatalog,
    context.activeWorkout
  );
  if (!result || !result.changed) {
    return {
      toolName: 'update_progress_widgets',
      actionType: 'UPDATE_PROGRESS_WIDGETS',
      mutationStatus: 'error',
      summaryText: result?.reply || 'Tell me which Progress card or chart you want to add or remove.',
      errorMessage: 'Progress widgets unchanged.',
    };
  }

  return commitMutationTransaction({
    context,
    toolName: 'update_progress_widgets',
    actionType: 'UPDATE_PROGRESS_WIDGETS',
    updatedProfile: { progressWidgets: result.progressWidgets },
    stateDiff: {
      object_type: 'Dashboard',
      object_id: 'progress-widgets',
      label: 'Progress Updated',
      previous_state: { display: `${(context.profile.progressWidgets ?? []).length || 'Default'} widgets` },
      new_state: { display: result.summary || 'Progress widgets updated' },
    },
    summaryText: result.reply,
    navigateTarget: 'analytics',
    navigateLabel: 'View Progress',
    navigateDetail: { detail: 'overview' },
  });
}

export interface LogEntryArgs {
  kind: 'bodyweight' | 'body_fat' | 'waist' | 'tape_measurement' | 'steps' | 'height' | 'active_day';
  value: number;
  unit?: 'kg' | 'lb' | 'cm' | 'in' | 'steps' | 'minutes';
  measurement_site?: string;
  activity_type?: ActivityType | 'mobility';
  distance_km?: number;
  date?: string;
}

function resolveLogDateString(rawDate?: string): { dateStr: string; label: string } {
  const today = new Date();
  const todayStr = localDateString(today);
  if (!rawDate) return { dateStr: todayStr, label: 'today' };
  const cleaned = rawDate.trim().toLowerCase();
  if (cleaned === 'today') return { dateStr: todayStr, label: 'today' };
  if (cleaned === 'yesterday') {
    const y = new Date(today);
    y.setDate(today.getDate() - 1);
    return { dateStr: localDateString(y), label: 'yesterday' };
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(cleaned)) {
    return { dateStr: cleaned, label: cleaned === todayStr ? 'today' : cleaned };
  }
  return { dateStr: todayStr, label: 'today' };
}

/**
 * A tape site from a tool argument or the athlete's words: the site id ("bicep_left"), its label, or
 * any BiometricReading term in OBJECT_MODEL ("belly" → waist, "glutes" → hips). An unsided arm,
 * thigh or calf is the right side, as the tape is usually read.
 */
function resolveTapeSite(rawSite?: string): BodySiteDefinition | undefined {
  if (!rawSite) return undefined;
  const s = rawSite.toLowerCase().trim().replace(/[\s-]+/g, '_');
  const direct = BODY_MEASUREMENT_SITES.find((site) => site.id === s || site.label.toLowerCase().replace(/\s+/g, '_') === s);
  if (direct) return direct;
  const tape = mentionsIn(rawSite, { measuring: true }).readings.filter(isTapeReading);
  const field = tape[tape.length - 1];
  return field ? BODY_MEASUREMENT_SITES.find((site) => site.field === field) : undefined;
}

/** "today", "yesterday", or day/month ("16/11"), as dates read elsewhere in the app. */
function shortDayMonth(date: string): string {
  if (date === localDateString()) return 'today';
  if (date === localDateOffset(-1)) return 'yesterday';
  const [, m, d] = date.split('-');
  return `${d}/${m}`;
}

interface DeleteEntryArgs {
  kind: 'bodyweight' | 'body_fat' | 'waist' | 'tape_measurement' | 'steps';
  measurement_site?: string;
  move_to_site?: string;
  date?: string;
}

/**
 * Removes one logged reading (or moves a tape reading to the site it really was). Missing data is
 * stored as undefined (a weigh-in as 0), so charts and summaries simply lose that point.
 */
export async function executeDeleteEntry(
  rawArgs: DeleteEntryArgs,
  context: CoachToolExecutionContext
): Promise<CoachToolOutcome> {
  const unit = context.profile.weightUnit || 'kg';
  const existingBio = context.biometrics ?? [];
  const lengthText = (cm: number) => (unit === 'lb' ? `${Math.round((cm / 2.54) * 10) / 10} in` : `${cm} cm`);
  const site =
    rawArgs.kind === 'waist'
      ? BODY_MEASUREMENT_SITES.find((s) => s.id === 'waist')
      : rawArgs.kind === 'tape_measurement'
        ? resolveTapeSite(rawArgs.measurement_site)
        : undefined;
  if ((rawArgs.kind === 'tape_measurement' || rawArgs.kind === 'waist') && !site) {
    return {
      toolName: 'delete_entry',
      actionType: 'DELETE_BIOMETRIC',
      mutationStatus: 'error',
      summaryText: 'Tell me which measurement to remove, like "remove my hip measurement".',
      errorMessage: 'Unknown tape site.',
    };
  }
  const field: keyof BiometricLog =
    site?.field ?? (rawArgs.kind === 'bodyweight' ? 'bodyweightKg' : rawArgs.kind === 'body_fat' ? 'bodyFatPct' : 'steps');
  const name = site ? `${site.label.toLowerCase()} measurement` : rawArgs.kind === 'bodyweight' ? 'weigh-in' : rawArgs.kind === 'body_fat' ? 'body fat reading' : 'step count';
  const valueOf = (b: BiometricLog) => {
    const v = b[field];
    return typeof v === 'number' && v > 0 ? v : undefined;
  };
  const display = (v: number) =>
    site ? lengthText(v) : rawArgs.kind === 'bodyweight' ? formatPreciseWeight(v, unit) : rawArgs.kind === 'body_fat' ? `${v}%` : `${v.toLocaleString()} steps`;

  const wanted = rawArgs.date ? resolveLogDateString(rawArgs.date).dateStr : undefined;
  const target = [...existingBio]
    .sort((a, b) => b.date.localeCompare(a.date))
    .find((b) => valueOf(b) !== undefined && (!wanted || b.date === wanted));
  if (!target) {
    return {
      toolName: 'delete_entry',
      actionType: 'DELETE_BIOMETRIC',
      mutationStatus: 'noop',
      summaryText: `There is no ${name} logged${wanted ? ` ${['today', 'yesterday'].includes(shortDayMonth(wanted)) ? shortDayMonth(wanted) : `on ${shortDayMonth(wanted)}`}` : ''}, so nothing was removed.`,
    };
  }
  const value = valueOf(target)!;
  const moveTo = site && rawArgs.move_to_site ? resolveTapeSite(rawArgs.move_to_site) : undefined;
  if (moveTo && (value < moveTo.minCm || value > moveTo.maxCm)) {
    return {
      toolName: 'delete_entry',
      actionType: 'DELETE_BIOMETRIC',
      mutationStatus: 'error',
      summaryText: `${lengthText(value)} is outside the range for a ${moveTo.label.toLowerCase()} measurement, so it was left as it is.`,
      errorMessage: 'Moved value out of range.',
    };
  }
  const cleared: BiometricLog = { ...target, [field]: rawArgs.kind === 'bodyweight' ? 0 : undefined };
  const updated: BiometricLog = moveTo && moveTo.id !== site!.id ? { ...cleared, [moveTo.field]: value } : cleared;
  const updatedBiometrics = existingBio.map((b) => (b === target ? updated : b));
  const day = shortDayMonth(target.date);
  const when = day === 'today' || day === 'yesterday' ? day : `on ${day}`;
  const moved = Boolean(moveTo && moveTo.id !== site!.id);
  return commitMutationTransaction({
    context,
    toolName: 'delete_entry',
    actionType: 'DELETE_BIOMETRIC',
    updatedBiometrics,
    stateDiff: {
      object_type: 'Biometric',
      object_id: target.date,
      label: moved ? 'Measurement Moved' : 'Measurement Removed',
      previous_state: { display: `${site ? site.label : formatSentenceCase(name)}: ${display(value)} (${day})` },
      new_state: { display: moved ? `${moveTo!.label}: ${lengthText(value)} (${day})` : 'Removed' },
    },
    summaryText: moved
      ? `Moved **${lengthText(value)}** ${when} from ${site!.label.toLowerCase()} to ${moveTo!.label.toLowerCase()}.`
      : `Removed your **${name}** of ${display(value)} ${when}.`,
    navigateTarget: 'analytics',
    navigateLabel: site ? 'View measurements' : 'View body',
    navigateDetail: { detail: site ? 'measurements' : rawArgs.kind === 'steps' ? 'steps' : 'weight' },
  });
}

export async function executeLogEntry(
  rawArgs: LogEntryArgs,
  context: CoachToolExecutionContext
): Promise<CoachToolOutcome> {
  const val = Number(rawArgs.value);
  const { dateStr: targetDateStr, label: dateLabel } = resolveLogDateString(rawArgs.date);
  const profileUnit = context.profile.weightUnit || 'kg';

  if (rawArgs.kind === 'active_day') {
    const mins = Math.round(val);
    if (!Number.isFinite(mins) || mins < 5 || mins > 600) {
      return {
        toolName: 'log_entry',
        actionType: 'LOG_ACTIVE_DAY',
        mutationStatus: 'error',
        summaryText: 'Give me a valid workout duration between 5 and 600 minutes to log.',
        errorMessage: 'Invalid activity duration.',
      };
    }
    const rawType = rawArgs.activity_type === 'mobility' ? 'class' : rawArgs.activity_type;
    const actType: ActivityType = rawType && rawType in ACTIVITY_LABELS ? (rawType as ActivityType) : 'other';
    const label = ACTIVITY_LABELS[actType];
    const distKm =
      typeof rawArgs.distance_km === 'number' && Number.isFinite(rawArgs.distance_km) && rawArgs.distance_km > 0 && rawArgs.distance_km <= 300
        ? Math.round(rawArgs.distance_km * 10) / 10
        : undefined;
    const existing = context.activities ?? [];
    const entry: ActivityLog = {
      id: `act-coach-${Date.now()}`,
      date: targetDateStr,
      startedAt: new Date().toISOString(),
      minutes: mins,
      type: actType,
      source: 'manual',
      name: `${label} (${mins} min${distKm ? ` · ${distKm} km` : ''})`,
      ...(distKm ? { distanceKm: distKm } : {}),
    };
    const updatedActivities = [...existing, entry];
    const countsActiveDay = mins >= MIN_ACTIVE_MINUTES;
    return commitMutationTransaction({
      context,
      toolName: 'log_entry',
      actionType: 'LOG_ACTIVE_DAY',
      updatedActivities,
      stateDiff: {
        object_type: 'ActiveDay',
        object_id: entry.id,
        label: 'Activity Logged',
        previous_state: { display: `${existing.length} logged activities` },
        new_state: { display: `${label} · ${mins} min${distKm ? ` (${distKm} km)` : ''}` },
      },
      summaryText: countsActiveDay
        ? `Logged your **${mins}-minute ${label.toLowerCase()}**${distKm ? ` (${distKm} km)` : ''} for ${dateLabel}. It counts as an active day toward your weekly sessions and keeps your streak alive.`
        : `Logged your **${mins}-minute ${label.toLowerCase()}** for ${dateLabel}. Sessions of ${MIN_ACTIVE_MINUTES}+ minutes count toward your weekly active-day goal.`,
      navigateTarget: 'train',
      navigateLabel: 'View Workout',
    });
  }

  if (!Number.isFinite(val) || val <= 0) {
    return {
      toolName: 'log_entry',
      actionType: 'LOG_BIOMETRIC',
      mutationStatus: 'error',
      summaryText: 'Provide a positive measurement value to record.',
      errorMessage: 'Invalid measurement value.',
    };
  }

  if (rawArgs.kind === 'height') {
    const lenUnit = rawArgs.unit === 'in' || rawArgs.unit === 'cm' ? rawArgs.unit : profileUnit === 'lb' ? 'in' : 'cm';
    const cm = Math.round((lenUnit === 'in' ? val * 2.54 : val) * 10) / 10;
    if (cm < 110 || cm > 250) {
      return {
        toolName: 'log_entry',
        actionType: 'UPDATE_PROFILE',
        mutationStatus: 'error',
        summaryText: 'Height must be between 110 and 250 cm.',
        errorMessage: 'Height out of range.',
      };
    }
    const prevHeight = context.profile.measuredHeightCm
      ? `${context.profile.measuredHeightCm} cm`
      : 'Not set';
    return commitMutationTransaction({
      context,
      toolName: 'log_entry',
      actionType: 'UPDATE_PROFILE',
      updatedProfile: { heightCm: Math.round(cm), measuredHeightCm: Math.round(cm) },
      stateDiff: {
        object_type: 'Athlete',
        object_id: 'height',
        label: 'Height Updated',
        previous_state: { display: prevHeight },
        new_state: { display: `${Math.round(cm)} cm` },
      },
      summaryText: `Saved your height as **${Math.round(cm)} cm**. Body composition ratios now use it.`,
      navigateTarget: 'analytics',
      navigateLabel: 'View Measurements',
      navigateDetail: { detail: 'measurements' },
    });
  }

  const existingBio = context.biometrics ?? [];
  const dayIdx = existingBio.findIndex((b) => b.date === targetDateStr);
  const currentDay = dayIdx >= 0 ? existingBio[dayIdx] : undefined;

  let patch: Partial<BiometricLog> = {};
  let displayPrev = dateLabel === 'today' ? 'Not logged today' : `Not logged (${dateLabel})`;
  let displayNew = '';
  let navDetail: { detail?: string } = { detail: 'weight' };
  let navLabel = 'View Body Weight';

  if (rawArgs.kind === 'bodyweight') {
    const unitUsed = rawArgs.unit === 'lb' || rawArgs.unit === 'kg' ? rawArgs.unit : profileUnit;
    const kg = Math.round(unitToKg(val, unitUsed) * 10) / 10;
    if (kg < 25 || kg > 300) {
      return {
        toolName: 'log_entry',
        actionType: 'LOG_BIOMETRIC',
        mutationStatus: 'error',
        summaryText: `Bodyweight ${val} ${unitUsed} looks outside a realistic range (25–300 kg).`,
        errorMessage: 'Bodyweight out of range.',
      };
    }
    patch = { bodyweightKg: kg, isManualEntry: true };
    if (currentDay?.bodyweightKg && currentDay.bodyweightKg > 0) {
      displayPrev = `Weight: ${formatPreciseWeight(currentDay.bodyweightKg, profileUnit)}`;
    }
    displayNew = `Weight: ${formatPreciseWeight(kg, profileUnit)}`;
  } else if (rawArgs.kind === 'body_fat') {
    const bf = Math.round(val * 10) / 10;
    if (bf < 3 || bf > 65) {
      return {
        toolName: 'log_entry',
        actionType: 'LOG_BIOMETRIC',
        mutationStatus: 'error',
        summaryText: 'Body fat percentage must be between 3% and 65%.',
        errorMessage: 'Body fat out of range.',
      };
    }
    patch = { bodyFatPct: bf, isManualEntry: true };
    if (typeof currentDay?.bodyFatPct === 'number' && currentDay.bodyFatPct > 0) {
      displayPrev = `Body fat: ${currentDay.bodyFatPct}%`;
    }
    displayNew = `Body fat: ${bf}%`;
    navDetail = { detail: 'composition' };
    navLabel = 'View Composition';
  } else if (rawArgs.kind === 'steps') {
    const steps = Math.round(val);
    if (steps < 100 || steps > 100000) {
      return {
        toolName: 'log_entry',
        actionType: 'LOG_BIOMETRIC',
        mutationStatus: 'error',
        summaryText: 'Daily steps should be between 100 and 100,000.',
        errorMessage: 'Steps out of range.',
      };
    }
    patch = { steps, isManualEntry: true };
    if (currentDay?.steps && currentDay.steps > 0) {
      displayPrev = `${currentDay.steps.toLocaleString()} steps`;
    }
    displayNew = `${steps.toLocaleString()} steps`;
    navDetail = { detail: 'steps' };
    navLabel = 'View Steps';
  } else {
    // waist or any of the 11 tape_measurement sites
    const siteDef =
      rawArgs.kind === 'waist'
        ? BODY_MEASUREMENT_SITES.find((s) => s.id === 'waist')!
        : resolveTapeSite(rawArgs.measurement_site) ?? BODY_MEASUREMENT_SITES.find((s) => s.id === 'waist')!;
    const lenUnit = rawArgs.unit === 'in' || rawArgs.unit === 'cm' ? rawArgs.unit : profileUnit === 'lb' ? 'in' : 'cm';
    const cm = Math.round((lenUnit === 'in' ? val * 2.54 : val) * 10) / 10;
    if (cm < siteDef.minCm || cm > siteDef.maxCm) {
      return {
        toolName: 'log_entry',
        actionType: 'LOG_BIOMETRIC',
        mutationStatus: 'error',
        summaryText: `${siteDef.label} measurement must be between ${siteDef.minCm} and ${siteDef.maxCm} cm.`,
        errorMessage: `${siteDef.label} out of range.`,
      };
    }
    patch = { [siteDef.field]: cm, isManualEntry: true } as Partial<BiometricLog>;
    const prevVal = currentDay?.[siteDef.field];
    if (typeof prevVal === 'number' && prevVal > 0) {
      displayPrev =
        profileUnit === 'lb'
          ? `${siteDef.label}: ${Math.round((prevVal / 2.54) * 10) / 10} in`
          : `${siteDef.label}: ${prevVal} cm`;
    }
    displayNew =
      profileUnit === 'lb'
        ? `${siteDef.label}: ${Math.round((cm / 2.54) * 10) / 10} in`
        : `${siteDef.label}: ${cm} cm`;
    navDetail = { detail: 'measurements' };
    navLabel = 'View Measurements';
  }

  const nextLog: BiometricLog = currentDay
    ? { ...currentDay, ...patch }
    : {
        date: targetDateStr,
        bodyweightKg: 0,
        hrvRmssd: 0,
        restingHr: 0,
        sleepHours: 0,
        steps: 0,
        activeZoneMinutes: 0,
        ...patch,
      };
  const updatedBiometrics =
    dayIdx >= 0
      ? existingBio.map((b, i) => (i === dayIdx ? nextLog : b))
      : [...existingBio, nextLog].sort((a, b) => a.date.localeCompare(b.date));

  return commitMutationTransaction({
    context,
    toolName: 'log_entry',
    actionType: 'LOG_BIOMETRIC',
    updatedBiometrics,
    stateDiff: {
      object_type: 'Biometric',
      object_id: targetDateStr,
      label: 'Measurement Logged',
      previous_state: { display: displayPrev },
      new_state: { display: displayNew },
    },
    summaryText: `Logged **${displayNew}** for ${dateLabel}. Your Progress trend charts now reflect it.`,
    navigateTarget: 'analytics',
    navigateLabel: navLabel,
    navigateDetail: navDetail,
  });
}

function findProgramTemplateExercise(
  query: string,
  plan: ReturnType<typeof resolveActivePlan>,
  catalog: ExerciseDefinition[]
): { exerciseId: string; name: string; pillar: StrengthPillar; equipment: ExerciseSession['equipment'] } | undefined {
  const cleaned = cleanExerciseQuery(query);
  if (!cleaned) return undefined;
  const q = cleaned.toLowerCase();
  const planEntries = plan.templates
    .filter((t) => !isActiveSlot(t))
    .flatMap((t) => t.exercises);
  const direct =
    planEntries.find((e) => e.exerciseId.toLowerCase() === q) ??
    planEntries.find((e) => e.name.toLowerCase() === q) ??
    planEntries.find((e) => e.name.toLowerCase().includes(q) || q.includes(e.name.toLowerCase())) ??
    bestTokenMatch(planEntries, cleaned);
  if (direct) {
    return {
      exerciseId: direct.exerciseId,
      name: direct.name,
      pillar: direct.pillar,
      equipment: direct.equipment,
    };
  }
  const cat = findCatalogExercise(cleaned, catalog);
  if (cat && planEntries.some((e) => e.exerciseId === cat.id)) {
    return {
      exerciseId: cat.id,
      name: cat.name,
      pillar: cat.pillar,
      equipment: cat.equipment,
    };
  }
  return undefined;
}

function syncActiveWorkoutWithOverrides(
  plan: ReturnType<typeof resolveActivePlan>,
  appliedOverrides: ProgramExerciseOverride[],
  context: CoachToolExecutionContext
): WorkoutSession | undefined {
  const { activeWorkout, exerciseCatalog } = context;
  if (activeWorkout.completed || !activeWorkout.programWorkoutNumber) return undefined;
  if (getSessionPlanId(activeWorkout) !== plan.id) return undefined;
  const tmpl = plan.templates.find((t) => t.workoutNumber === activeWorkout.programWorkoutNumber);
  if (!tmpl) return undefined;

  let current: WorkoutSession = {
    ...activeWorkout,
    exercises: activeWorkout.exercises.map((e) => ({
      ...e,
      sets: e.sets.map((s) => ({ ...s })),
    })),
  };
  let touched = false;

  for (const ov of appliedOverrides) {
    if (!matchesWorkoutTemplateFilter(tmpl, ov.workoutFilter)) continue;

    if (ov.kind === 'swap_exercise' && ov.replacementExerciseId) {
      const replacementDef = exerciseCatalog.find((d) => d.id === ov.replacementExerciseId);
      const targetEx = current.exercises.find(
        (e) =>
          (ov.targetExerciseId && e.exerciseId === ov.targetExerciseId) ||
          (ov.targetExerciseName && e.name.toLowerCase() === ov.targetExerciseName.toLowerCase())
      );
      if (replacementDef && targetEx) {
        const alreadyHasRep = current.exercises.some(
          (e) => e.exerciseId === replacementDef.id && e.id !== targetEx.id
        );
        const hasLogged = targetEx.sets.some((st) => st.completed);
        const swappedSession = swapExerciseInWorkout({
          workout: current,
          exerciseSessionId: targetEx.id,
          newDef: replacementDef,
          workouts: context.workouts,
          exerciseCatalog,
          profile: context.profile,
          readinessState: context.readinessState,
          bodyweightEmaKg: context.bodyweightEmaKg,
          unit: context.profile.weightUnit || 'kg',
          scope: 'permanent',
          planId: getSessionPlanId(current) ?? 'default',
        });
        current = alreadyHasRep
          ? {
              ...current,
              exercises: hasLogged
                ? current.exercises.map((e) => (e.id === targetEx.id ? { ...e, sets: e.sets.filter((st) => st.completed) } : e))
                : current.exercises.filter((e) => e.id !== targetEx.id),
            }
          : swappedSession?.workout ?? current;
        touched = true;
      }
    } else if (ov.kind === 'add_exercise' && ov.replacementExerciseId) {
      const addDef = exerciseCatalog.find((d) => d.id === ov.replacementExerciseId);
      if (addDef && !current.exercises.some((e) => e.exerciseId === addDef.id)) {
        const { exercise } = buildCalibratedAddedExercise(addDef, ov.sets ?? 3, current, {
          ...context,
          activeWorkout: current,
        });
        current = { ...current, exercises: [...current.exercises, exercise] };
        touched = true;
      }
    } else if (ov.kind === 'remove_exercise') {
      const targetEx = current.exercises.find(
        (e) =>
          (ov.targetExerciseId && e.exerciseId === ov.targetExerciseId) ||
          (ov.targetExerciseName && e.name.toLowerCase() === ov.targetExerciseName.toLowerCase())
      );
      if (targetEx && !targetEx.sets.some((s) => s.completed) && current.exercises.length > 1) {
        current = { ...current, exercises: repairPairs(current.exercises.filter((e) => e.id !== targetEx.id)) };
        touched = true;
      }
    } else if (ov.kind === 'adjust_sets') {
      const targetEx = current.exercises.find(
        (e) =>
          (ov.targetExerciseId && e.exerciseId === ov.targetExerciseId) ||
          (ov.targetExerciseName && e.name.toLowerCase() === ov.targetExerciseName.toLowerCase())
      );
      if (targetEx) {
        const warmups = targetEx.sets.filter((s) => !isWorkingSet(s));
        const working = targetEx.sets.filter((s) => isWorkingSet(s));
        const desiredCount =
          typeof ov.sets === 'number'
            ? Math.max(1, Math.min(10, Math.round(ov.sets)))
            : Math.max(1, Math.min(10, working.length + Math.round(ov.setDelta ?? 1)));
        if (desiredCount > working.length) {
          const sample = working[working.length - 1];
          const extra: WorkoutSet[] = Array.from({ length: desiredCount - working.length }, (_, idx) => ({
            id: `prog-set-${Date.now()}-${idx}`,
            setNumber: working.length + idx + 1,
            setType: 'working',
            targetWeightKg: sample?.targetWeightKg ?? 0,
            actualWeightKg: sample?.targetWeightKg ?? 0,
            targetReps: sample?.targetReps ?? targetEx.minReps,
            actualReps: sample?.targetReps ?? targetEx.minReps,
            targetRir: sample?.targetRir ?? 2,
            actualRir: sample?.targetRir ?? 2,
            ...(sample?.targetDurationSeconds
              ? { targetDurationSeconds: sample.targetDurationSeconds, actualDurationSeconds: sample.actualDurationSeconds }
              : {}),
            completed: false,
          }));
          const combined = [...warmups, ...working, ...extra].map((st, idx) => ({ ...st, setNumber: idx + 1 }));
          current = {
            ...current,
            exercises: current.exercises.map((e) => (e.id === targetEx.id ? { ...e, sets: combined } : e)),
          };
          touched = true;
        } else if (desiredCount < working.length) {
          const doneWorking = working.filter((s) => s.completed);
          const uncompleted = working.filter((s) => !s.completed);
          const keepUncompleted = Math.max(0, desiredCount - doneWorking.length);
          const nextWorking = [...doneWorking, ...uncompleted.slice(0, keepUncompleted)];
          if (nextWorking.length < working.length) {
            const combined = [...warmups, ...nextWorking].map((st, idx) => ({ ...st, setNumber: idx + 1 }));
            current = {
              ...current,
              exercises: current.exercises.map((e) => (e.id === targetEx.id ? { ...e, sets: combined } : e)),
            };
            touched = true;
          }
        }
      }
    } else if (ov.kind === 'adjust_rep_range' && ov.repRange) {
      const targetEx = current.exercises.find(
        (e) =>
          (ov.targetExerciseId && e.exerciseId === ov.targetExerciseId) ||
          (ov.targetExerciseName && e.name.toLowerCase() === ov.targetExerciseName.toLowerCase())
      );
      if (targetEx) {
        const [minR, maxR] = ov.repRange;
        current = {
          ...current,
          exercises: current.exercises.map((e) =>
            e.id === targetEx.id
              ? {
                  ...e,
                  minReps: minR,
                  maxReps: maxR,
                  sets: e.sets.map((s) =>
                    s.completed || !isWorkingSet(s)
                      ? s
                      : { ...s, targetReps: minR, actualReps: minR }
                  ),
                }
              : e
          ),
        };
        touched = true;
      }
    } else if (ov.kind === 'prioritize_first') {
      const hasStarted = current.exercises.some((e) => e.sets.some((s) => s.completed));
      const idx = current.exercises.findIndex(
        (e) =>
          (ov.targetExerciseId && e.exerciseId === ov.targetExerciseId) ||
          (ov.targetExerciseName && e.name.toLowerCase() === ov.targetExerciseName.toLowerCase())
      );
      if (!hasStarted && idx > 0) {
        const reordered = [...current.exercises];
        const [promoted] = reordered.splice(idx, 1);
        reordered.unshift(promoted);
        current = { ...current, exercises: reordered };
        touched = true;
      }
    }
  }

  return touched ? current : undefined;
}

export interface FoodToolArgs {
  /** The athlete's sentence, read by readFoodRequest. */
  message?: string;
}

/** Logs food, adds it to a meal for every day, or takes it off. Read on the phone; never sent to a model. */
export async function executeFoodRequest(toolName: 'log_food' | 'remove_food', args: FoodToolArgs, context: CoachToolExecutionContext): Promise<CoachToolOutcome> {
  const actionType = toolName === 'log_food' ? ('LOG_FOOD' as const) : ('REMOVE_FOOD' as const);
  const { nutrition } = context;
  const request = nutrition && readFoodRequest(args.message ?? '', { data: nutrition.data, hour: new Date().getHours(), onNutrition: context.place?.tab === 'nutrition' });
  if (!nutrition || !request) return { toolName, actionType, mutationStatus: 'noop', summaryText: 'Tell me the food and how much, like “2 eggs and 40 g oats”.' };
  const today = localDateString();
  const before = nutrition.data;
  const date = request.yesterday ? localDateOffset(-1) : today;
  const planned = request.yesterday ? undefined : buildFoodDay(before, today, nutrition.kind).meals.find((m) => m.meal.id === request.mealId);
  if (request.asPlanned && request.yesterday) return { toolName, actionType, mutationStatus: 'noop', summaryText: 'Pick yesterday in the week on Nutrition, then mark the meal done there.' };
  if (request.asPlanned && !planned?.toAdd.length) {
    const name = planned?.meal.name ?? 'that meal';
    return { toolName, actionType, mutationStatus: 'noop', summaryText: planned?.eaten.length ? `${name} is already logged today.` : `What did you have for ${name.toLowerCase()}? Tell me the food and how much, like “2 eggs and 40 g oats”.` };
  }
  // Nothing comes off a meal until everything that replaces it has numbers.
  if (request.replaces && request.unknown.length) return { toolName, actionType, mutationStatus: 'noop', summaryText: `${describeUnknownFoods(request.unknown)} Nothing has changed.` };
  if (!request.foods.length && !request.asPlanned && !request.replaces) return { toolName, actionType, mutationStatus: 'noop', summaryText: describeUnknownFoods(request.unknown) };
  if (request.replaces?.food) {
    const { food, mealIds } = request.replaces;
    const onDay = buildFoodDay(before, date, nutrition.kind).meals.filter((m) => mealIds.includes(m.meal.id));
    const isThere = onDay.some((m) => [...m.eaten, ...(request.days ? m.meal.suggestions : m.suggested)].some((x) => x.name === food));
    if (!isThere) return { toolName, actionType, mutationStatus: 'noop', summaryText: `${food} isn't in ${request.yesterday ? "yesterday's" : "today's"} food, so nothing has changed.` };
  }
  const change = applyFoodRequest(before, request, date, planned?.toAdd ?? []);
  const day = buildFoodDay(change.data, today, nutrition.kind);
  const left = request.days || request.yesterday || request.action === 'remove' ? '' : describeLeft(day);
  const foods = change.foods.map(describeSaidFood).join(', ');
  const said = foods ? `${foods.charAt(0).toUpperCase()}${foods.slice(1)}` : 'Nothing planned';
  const name = request.replaces && !request.replaces.food ? describeReplaced(request, before) : change.meal?.name ?? 'Today';
  return {
    toolName,
    actionType,
    mutationStatus: 'success',
    summaryText: [describeFoodChange(request, change), left].filter(Boolean).join(' '),
    updatedNutrition: change.data,
    stateDiff: {
      object_type: 'Meal',
      object_id: change.meal?.id ?? 'today',
      label: request.action === 'remove' && !request.replaces ? 'Food removed' : request.days ? `${name}, ${FOOD_DAYS_LABEL[request.days]}` : `${name}, ${request.yesterday ? 'yesterday' : 'today'}`,
      previous_state: {},
      new_state: { display: said },
    },
    undoSnapshot: { label: request.action === 'remove' ? 'food removed' : 'food added', nutrition: { before, after: change.data } },
    navigateTarget: 'nutrition',
    navigateLabel: 'View Nutrition',
  };
}

const FOOD_DAYS_LABEL: Record<MealSuggestion['days'], string> = { every: 'every day', training: 'training days', rest: 'rest days' };

export interface ApplyCoachInterventionInput {
  intervention: CoachIntervention;
  profile: UserProfile;
  activeWorkout: WorkoutSession;
  workouts: WorkoutSession[];
  biometrics: BiometricLog[];
  exerciseCatalog: ExerciseDefinition[];
  bodyweightEmaKg: number;
  readinessState: ReadinessState;
  trainingPlan?: TrainingPlan;
}

export interface ApplyCoachInterventionResult {
  appliedOverrides: ProgramExerciseOverride[];
  updatedProfilePatch: Partial<UserProfile>;
  updatedActiveWorkout?: WorkoutSession;
  previousProfileSnapshot: Partial<UserProfile>;
  previousActiveWorkout: WorkoutSession;
  summaryText: string;
  affectedCount: number;
}

/**
 * Deterministically executes a suggested CoachIntervention when accepted by the athlete:
 * persists the resulting ProgramExerciseOverride rules on UserProfile, updates the active plan,
 * and synchronizes today's uncompleted active workout so changes take effect immediately across
 * Program, Workout, Progress, Knowledge Graph, and AI Coach.
 */
export function applyCoachInterventionToState(
  input: ApplyCoachInterventionInput
): ApplyCoachInterventionResult {
  const {
    intervention,
    profile,
    activeWorkout,
    workouts,
    biometrics,
    exerciseCatalog,
    bodyweightEmaKg,
    readinessState,
  } = input;
  const plan = input.trainingPlan ?? resolveActivePlan(profile);

  // A phase-timing change moves the plan to another week, exactly as reset_program does.
  if (intervention.blockMove) {
    const { targetWorkoutNumber, targetWeek } = intervention.blockMove;
    const patch = planPositionPatch(profile, plan.id, targetWorkoutNumber, targetWeek);
    const nextProfile = { ...profile, ...patch };
    const context: CoachToolExecutionContext = { profile, activeWorkout, workouts, biometrics, exerciseCatalog, bodyweightEmaKg, readinessState };
    const started = activeWorkout.exercises.some((ex) => ex.sets.some((s) => s.completed));
    return {
      appliedOverrides: [],
      updatedProfilePatch: patch,
      updatedActiveWorkout: started ? undefined : buildPreparedSessionForReset(plan, targetWorkoutNumber, context, nextProfile),
      previousProfileSnapshot: {
        planCycleStarts: profile.planCycleStarts,
        planStartWorkouts: profile.planStartWorkouts,
        mesocycleWeek: profile.mesocycleWeek,
        programType: profile.programType,
      },
      previousActiveWorkout: activeWorkout,
      summaryText: intervention.title,
      affectedCount: intervention.totalAffectedCount,
    };
  }

  const appliedOverrides = buildOverridesForIntervention(intervention, plan.id);
  const nextOverrides = [...(profile.programOverrides ?? []), ...appliedOverrides];
  const updatedPlan = applyProgramOverridesToPlan(plan, appliedOverrides);

  const syntheticContext: CoachToolExecutionContext = {
    profile,
    activeWorkout,
    workouts,
    biometrics,
    exerciseCatalog,
    bodyweightEmaKg,
    readinessState,
  };

  let updatedActiveWorkout = syncActiveWorkoutWithOverrides(updatedPlan, appliedOverrides, syntheticContext);

  // Also synchronize custom/split active workouts (when not tied to a numbered 6-week plan slot)
  // if the current uncompleted workout contains an affected exercise.
  if (!updatedActiveWorkout && !activeWorkout.completed && !activeWorkout.programWorkoutNumber) {
    const mappedSplitDay: 'Push' | 'Pull' | 'Legs' | 'Upper' =
      activeWorkout.splitDay === 'Lower'
        ? 'Legs'
        : activeWorkout.splitDay === 'Full Body'
        ? 'Upper'
        : activeWorkout.splitDay;
    const syntheticTemplate = {
      workoutNumber: 1,
      week: profile.mesocycleWeek ?? 1,
      phase: 1,
      dayOfWeek: 'Monday' as const,
      title: activeWorkout.name,
      splitDay: mappedSplitDay,
      exercises: [],
    };
    const syntheticPlan: TrainingPlan = {
      ...updatedPlan,
      templates: [syntheticTemplate],
    };
    const synced = syncActiveWorkoutWithOverrides(syntheticPlan, appliedOverrides, {
      ...syntheticContext,
      activeWorkout: { ...activeWorkout, planId: updatedPlan.id, programWorkoutNumber: 1 },
    });
    if (synced) {
      updatedActiveWorkout = {
        ...synced,
        planId: activeWorkout.planId,
        programWorkoutNumber: activeWorkout.programWorkoutNumber,
      };
    }
  }

  const affectedCount = intervention.remainingAffectedCount || intervention.totalAffectedCount;
  const sessionsLabel = `${affectedCount} ${affectedCount === 1 ? 'session' : 'sessions'}`;
  const changeSummary = intervention.proposedChanges.map((c) => c.humanSummary).join(' · ');

  return {
    appliedOverrides,
    updatedProfilePatch: { programOverrides: nextOverrides },
    updatedActiveWorkout,
    previousProfileSnapshot: {
      programOverrides: profile.programOverrides,
      dismissedInterventions: profile.dismissedInterventions,
    },
    previousActiveWorkout: activeWorkout,
    summaryText: changeSummary
      ? `Applied across ${sessionsLabel}: ${changeSummary}.`
      : `Applied "${intervention.title}" across ${sessionsLabel}.`,
    affectedCount,
  };
}

export interface ModifyProgramArgs {
  action:
    | 'swap_exercise'
    | 'add_exercise'
    | 'remove_exercise'
    | 'adjust_sets'
    | 'adjust_rep_range'
    | 'prioritize_first'
    | 'remove_override'
    | 'clear_overrides';
  old_exercise_id?: string;
  new_exercise_id?: string;
  sets?: number;
  set_delta?: number;
  min_reps?: number;
  max_reps?: number;
  workout_filter?: string;
  reason?: string;
  confirmation_required?: boolean;
}

export async function executeModifyProgram(
  rawArgs: ModifyProgramArgs,
  context: CoachToolExecutionContext
): Promise<CoachToolOutcome> {
  const plan = resolveActivePlan(context.profile);
  const existingOverrides = context.profile.programOverrides ?? [];
  const planOverrides = existingOverrides.filter((o) => o.planId === plan.id);

  if (rawArgs.action === 'remove_override') {
    if (planOverrides.length === 0) {
      return {
        toolName: 'modify_program',
        actionType: 'MODIFY_PROGRAM',
        mutationStatus: 'noop',
        summaryText: `**${plan.name}** has no custom program edits to remove.`,
      };
    }
    const q = (rawArgs.old_exercise_id || rawArgs.new_exercise_id || rawArgs.reason || '').toLowerCase().trim();
    const matched = q
      ? planOverrides.find(
          (o) =>
            o.targetExerciseName?.toLowerCase().includes(q) ||
            o.replacementExerciseName?.toLowerCase().includes(q) ||
            o.targetExerciseId?.toLowerCase() === q ||
            o.replacementExerciseId?.toLowerCase() === q ||
            o.reason?.toLowerCase().includes(q)
        )
      : planOverrides[planOverrides.length - 1];
    if (!matched) {
      return {
        toolName: 'modify_program',
        actionType: 'MODIFY_PROGRAM',
        mutationStatus: 'error',
        summaryText: `Couldn't find a custom program edit matching "${q}" in **${plan.name}**.`,
        errorMessage: 'Override not found.',
      };
    }
    const matchedLabel =
      matched.kind === 'swap_exercise'
        ? `${matched.targetExerciseName || matched.targetExerciseId} → ${matched.replacementExerciseName || matched.replacementExerciseId}`
        : matched.kind === 'add_exercise'
          ? `+ ${matched.replacementExerciseName || matched.replacementExerciseId}`
          : matched.targetExerciseName || matched.targetExerciseId || matched.kind;
    const removeDiff: CoachStateDiff = {
      object_type: 'Program',
      object_id: plan.id,
      label: 'Program Edit Removed',
      previous_state: { display: `${planOverrides.length} active edit${planOverrides.length === 1 ? '' : 's'}` },
      new_state: { display: `Removed: ${matchedLabel}` },
    };
    if (rawArgs.confirmation_required !== false) {
      const pendingConfirmation: CoachPendingConfirmation = {
        tool_name: 'modify_program',
        args: {
          action: 'remove_override',
          old_exercise_id: matched.targetExerciseName || matched.replacementExerciseName || matched.targetExerciseId,
          confirmation_required: false,
        },
        title: `Remove "${matchedLabel}" from ${plan.name}?`,
        summary: `Restores that edit to the default program while keeping ${planOverrides.length - 1} other edit${planOverrides.length - 1 === 1 ? '' : 's'}`,
        warning: `Only this single customization is removed; your other program adaptations and past logs stay untouched.`,
        confirm_label: 'Remove edit',
        cancel_label: 'Keep edit',
        preview_diff: removeDiff,
        status: 'pending',
      };
      return {
        toolName: 'modify_program',
        actionType: 'MODIFY_PROGRAM',
        mutationStatus: 'awaiting_confirmation',
        summaryText: `Confirm below to remove **${matchedLabel}** from **${plan.name}**.`,
        stateDiff: removeDiff,
        pendingConfirmation,
      };
    }
    const nextOverrides = existingOverrides.filter((o) => o.id !== matched.id);
    const nextProfile: UserProfile = {
      ...context.profile,
      programOverrides: nextOverrides.length > 0 ? nextOverrides : undefined,
    };
    const rebuiltPlan = resolveActivePlan(nextProfile);
    let updatedWorkout: WorkoutSession | undefined;
    if (
      !context.activeWorkout.completed &&
      context.activeWorkout.programWorkoutNumber &&
      getSessionPlanId(context.activeWorkout) === rebuiltPlan.id &&
      !hasInProgressSets(context.activeWorkout)
    ) {
      updatedWorkout = buildPreparedSessionForReset(
        rebuiltPlan,
        context.activeWorkout.programWorkoutNumber,
        context,
        nextProfile
      );
    }
    return commitMutationTransaction({
      context,
      toolName: 'modify_program',
      actionType: 'MODIFY_PROGRAM',
      updatedProfile: { programOverrides: nextProfile.programOverrides },
      updatedWorkout,
      stateDiff: removeDiff,
      summaryText: `Removed the **${matchedLabel}** customization from **${rebuiltPlan.name}**. ${nextOverrides.filter((o) => o.planId === plan.id).length} custom edit${nextOverrides.filter((o) => o.planId === plan.id).length === 1 ? '' : 's'} remain active.`,
      navigateTarget: 'program',
      navigateLabel: 'View Program',
    });
  }

  if (rawArgs.action === 'clear_overrides') {
    if (planOverrides.length === 0) {
      return {
        toolName: 'modify_program',
        actionType: 'MODIFY_PROGRAM',
        mutationStatus: 'noop',
        summaryText: `**${plan.name}** is already using its original exercises and set counts.`,
      };
    }
    const clearDiff: CoachStateDiff = {
      object_type: 'Program',
      object_id: plan.id,
      label: 'Program Adaptations',
      previous_state: { display: `${planOverrides.length} active adaptation${planOverrides.length === 1 ? '' : 's'}` },
      new_state: { display: `Default ${plan.name} program` },
    };
    if (rawArgs.confirmation_required !== false) {
      const pendingConfirmation: CoachPendingConfirmation = {
        tool_name: 'modify_program',
        args: { action: 'clear_overrides', confirmation_required: false },
        title: `Restore default exercises in ${plan.name}?`,
        summary: `${planOverrides.length} custom program edit${planOverrides.length === 1 ? '' : 's'} → Original program`,
        warning: `All remaining sessions will return to the default ${plan.name} template. Past completed sessions remain unchanged.`,
        confirm_label: 'Restore default program',
        cancel_label: 'Keep adaptations',
        preview_diff: clearDiff,
        status: 'pending',
      };
      return {
        toolName: 'modify_program',
        actionType: 'MODIFY_PROGRAM',
        mutationStatus: 'awaiting_confirmation',
        summaryText: `Review the reset below before removing ${planOverrides.length} adaptation${planOverrides.length === 1 ? '' : 's'} from **${plan.name}**.`,
        stateDiff: clearDiff,
        pendingConfirmation,
      };
    }

    const nextOverrides = existingOverrides.filter((o) => o.planId !== plan.id);
    const nextProfile: UserProfile = {
      ...context.profile,
      programOverrides: nextOverrides.length > 0 ? nextOverrides : undefined,
    };
    const restoredPlan = resolveActivePlan(nextProfile);
    let updatedWorkout: WorkoutSession | undefined;
    if (
      !context.activeWorkout.completed &&
      context.activeWorkout.programWorkoutNumber &&
      getSessionPlanId(context.activeWorkout) === restoredPlan.id &&
      !hasInProgressSets(context.activeWorkout)
    ) {
      updatedWorkout = buildPreparedSessionForReset(
        restoredPlan,
        context.activeWorkout.programWorkoutNumber,
        context,
        nextProfile
      );
    }
    return commitMutationTransaction({
      context,
      toolName: 'modify_program',
      actionType: 'MODIFY_PROGRAM',
      updatedProfile: { programOverrides: nextProfile.programOverrides },
      updatedWorkout,
      stateDiff: clearDiff,
      summaryText: `Restored **${restoredPlan.name}** to its default exercise program across remaining sessions.`,
      navigateTarget: 'program',
      navigateLabel: 'View Program',
    });
  }

  let targetEx:
    | { exerciseId: string; name: string; pillar: StrengthPillar; equipment: ExerciseSession['equipment'] }
    | undefined;
  let replacementDef: ExerciseDefinition | undefined;

  if (rawArgs.action !== 'add_exercise') {
    targetEx = findProgramTemplateExercise(rawArgs.old_exercise_id || '', plan, context.exerciseCatalog);
    if (!targetEx) {
      const sampleNames = Array.from(
        new Set(plan.templates.filter((t) => !isActiveSlot(t)).flatMap((t) => t.exercises.map((e) => e.name)))
      )
        .slice(0, 6)
        .join(', ');
      return {
        toolName: 'modify_program',
        actionType: 'MODIFY_PROGRAM',
        mutationStatus: 'error',
        summaryText: `Couldn't find "${rawArgs.old_exercise_id || 'that exercise'}" inside **${plan.name}** (current exercises include: ${sampleNames}).`,
        errorMessage: 'Exercise not found in active program.',
      };
    }
  }

  if (rawArgs.action === 'swap_exercise' || rawArgs.action === 'add_exercise') {
    if (rawArgs.new_exercise_id) {
      replacementDef = findCatalogExercise(rawArgs.new_exercise_id, context.exerciseCatalog, context.activeWorkout);
    } else if (rawArgs.action === 'swap_exercise' && targetEx) {
      const pseudoSession: ExerciseSession = {
        id: targetEx.exerciseId,
        exerciseId: targetEx.exerciseId,
        name: targetEx.name,
        pillar: targetEx.pillar,
        equipment: targetEx.equipment,
        minReps: 8,
        maxReps: 12,
        sets: [],
      };
      replacementDef = findBestReplacementExercise(
        pseudoSession,
        undefined,
        context.exerciseCatalog,
        context.activeWorkout,
        context
      );
    }
    if (!replacementDef) {
      return {
        toolName: 'modify_program',
        actionType: 'MODIFY_PROGRAM',
        mutationStatus: 'error',
        summaryText: `Couldn't find a matching replacement "${rawArgs.new_exercise_id || ''}" in the exercise library.`,
        errorMessage: 'Replacement exercise not found.',
      };
    }
  }

  let validatedRepRange: [number, number] | undefined;
  if (rawArgs.action === 'adjust_rep_range') {
    const minR = Math.round(rawArgs.min_reps ?? 6);
    const maxR = Math.round(rawArgs.max_reps ?? Math.max(minR, minR + 2));
    if (!Number.isFinite(minR) || !Number.isFinite(maxR) || minR < 1 || maxR > 30 || maxR < minR) {
      return {
        toolName: 'modify_program',
        actionType: 'MODIFY_PROGRAM',
        mutationStatus: 'error',
        summaryText: 'Provide a valid rep range between 1 and 30 reps (for example, 6–8 or 8–12).',
        errorMessage: 'Invalid rep range.',
      };
    }
    validatedRepRange = [minR, maxR];
  }

  const now = new Date().toISOString();
  const candidate: ProgramExerciseOverride = {
    id: `ov-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    planId: plan.id,
    kind: rawArgs.action,
    ...(targetEx ? { targetExerciseId: targetEx.exerciseId, targetExerciseName: targetEx.name } : {}),
    ...(replacementDef
      ? {
          replacementExerciseId: replacementDef.id,
          replacementExerciseName: replacementDef.name,
          replacementPillar: replacementDef.pillar,
          replacementEquipment: replacementDef.equipment,
          replacementRepRange: replacementDef.defaultRepRange,
          replacementIsTimed: replacementDef.isTimed,
          replacementDurationSeconds: replacementDef.defaultDurationSeconds,
        }
      : {}),
    ...(typeof rawArgs.sets === 'number' ? { sets: Math.max(1, Math.min(10, Math.round(rawArgs.sets))) } : {}),
    ...(typeof rawArgs.set_delta === 'number' ? { setDelta: Math.round(rawArgs.set_delta) } : {}),
    ...(validatedRepRange ? { repRange: validatedRepRange } : {}),
    ...(rawArgs.workout_filter ? { workoutFilter: rawArgs.workout_filter } : {}),
    ...(rawArgs.reason ? { reason: rawArgs.reason } : {}),
    createdAt: now,
  };

  const preview = previewProgramOverrides(plan, [candidate], context.workouts, context.profile.planCycleStarts);
  if (preview.totalAffectedCount === 0) {
    return {
      toolName: 'modify_program',
      actionType: 'MODIFY_PROGRAM',
      mutationStatus: 'error',
      summaryText:
        rawArgs.action === 'add_exercise' && replacementDef
          ? `**${replacementDef.name}** is already included in the matching workouts of **${plan.name}**.`
          : `No workouts in **${plan.name}** needed changing for that adjustment.`,
      errorMessage: 'No program templates changed.',
    };
  }

  const sessionCount = preview.remainingAffectedCount || preview.totalAffectedCount;
  const affectedLabel = preview.affectedTitles.slice(0, 2).join(', ');
  const slotsText = `${sessionCount} session${sessionCount === 1 ? '' : 's'}${affectedLabel ? ` · ${affectedLabel}` : ''}`;
  let titleText = `Update ${plan.name}?`;
  let prevDisplay = targetEx?.name || plan.name;
  let newDisplay = replacementDef?.name || plan.name;
  let commitSummary = `Updated **${plan.name}** across ${slotsText}.`;

  if (rawArgs.action === 'swap_exercise' && targetEx && replacementDef) {
    titleText = `Swap ${targetEx.name} → ${replacementDef.name} across ${plan.name}?`;
    prevDisplay = targetEx.name;
    newDisplay = `${replacementDef.name} (${slotsText})`;
    commitSummary = `Permanently swapped **${targetEx.name} → ${replacementDef.name}** across ${slotsText} in **${plan.name}**.`;
  } else if (rawArgs.action === 'add_exercise' && replacementDef) {
    const setsLbl = `${candidate.sets ?? 3} sets`;
    titleText = `Add ${replacementDef.name} (${setsLbl}) across ${plan.name}?`;
    prevDisplay = plan.name;
    newDisplay = `+ ${replacementDef.name} (${setsLbl}, ${slotsText})`;
    commitSummary = `Permanently added **${replacementDef.name}** (${setsLbl}) across ${slotsText} in **${plan.name}**.`;
  } else if (rawArgs.action === 'remove_exercise' && targetEx) {
    titleText = `Remove ${targetEx.name} across ${plan.name}?`;
    prevDisplay = targetEx.name;
    newDisplay = `Removed across ${slotsText}`;
    commitSummary = `Permanently removed **${targetEx.name}** across ${slotsText} in **${plan.name}**.`;
  } else if (rawArgs.action === 'adjust_sets' && targetEx) {
    const label = typeof candidate.sets === 'number' ? `${candidate.sets} sets` : `${(candidate.setDelta ?? 1) > 0 ? '+' : ''}${candidate.setDelta ?? 1} set`;
    titleText = `Adjust sets on ${targetEx.name} (${label}) across ${plan.name}?`;
    prevDisplay = `${targetEx.name}`;
    newDisplay = `${targetEx.name}: ${label} (${slotsText})`;
    commitSummary = `Adjusted **${targetEx.name}** (${label}) across ${slotsText} in **${plan.name}**.`;
  } else if (rawArgs.action === 'adjust_rep_range' && targetEx && validatedRepRange) {
    const rangeLbl =
      validatedRepRange[0] === validatedRepRange[1]
        ? `${validatedRepRange[0]} reps`
        : `${validatedRepRange[0]}–${validatedRepRange[1]} reps`;
    titleText = `Change ${targetEx.name} rep range to ${rangeLbl} across ${plan.name}?`;
    prevDisplay = targetEx.name;
    newDisplay = `${targetEx.name}: ${rangeLbl} (${slotsText})`;
    commitSummary = `Updated **${targetEx.name}** to **${rangeLbl}** across ${slotsText} in **${plan.name}**. Double progression will now progress within ${rangeLbl}.`;
  } else if (rawArgs.action === 'prioritize_first' && targetEx && isPrimaryLift(targetEx)) {
    titleText = `Train ${targetEx.name} first across ${plan.name}?`;
    prevDisplay = `${targetEx.name} (later slot)`;
    newDisplay = `${targetEx.name} first (${slotsText})`;
    commitSummary = `Moved **${targetEx.name}** to exercise #1 across ${slotsText} in **${plan.name}**.`;
  } else if (rawArgs.action === 'prioritize_first' && targetEx) {
    // A secondary lift goes first among the secondary lifts, never ahead of a primary one (exerciseOrder.ts).
    titleText = `Train ${targetEx.name} first of your smaller lifts across ${plan.name}?`;
    prevDisplay = `${targetEx.name} (later slot)`;
    newDisplay = `${targetEx.name} first after the main lifts (${slotsText})`;
    commitSummary = `Moved **${targetEx.name}** to the first of your smaller lifts, right after the main lifts, across ${slotsText} in **${plan.name}**. ${PRIMARY_FIRST_REASON}`;
  }

  const stateDiff: CoachStateDiff = {
    object_type: 'Program',
    object_id: plan.id,
    label: 'Program Adapted',
    previous_state: { display: prevDisplay },
    new_state: { display: newDisplay },
  };

  if (rawArgs.confirmation_required !== false) {
    const pendingConfirmation: CoachPendingConfirmation = {
      tool_name: 'modify_program',
      args: {
        action: rawArgs.action,
        ...(targetEx ? { old_exercise_id: targetEx.exerciseId } : {}),
        ...(replacementDef ? { new_exercise_id: replacementDef.id } : {}),
        ...(candidate.sets !== undefined ? { sets: candidate.sets } : {}),
        ...(candidate.setDelta !== undefined ? { set_delta: candidate.setDelta } : {}),
        ...(validatedRepRange ? { min_reps: validatedRepRange[0], max_reps: validatedRepRange[1] } : {}),
        ...(rawArgs.workout_filter ? { workout_filter: rawArgs.workout_filter } : {}),
        ...(rawArgs.reason ? { reason: rawArgs.reason } : {}),
        confirmation_required: false,
      },
      title: titleText,
      summary: `${slotsText} · ${formatStateDiffText(stateDiff)}`,
      warning: `${rawArgs.reason && !/^(athlete|user)\s+request$/i.test(rawArgs.reason.trim()) ? `Reason: ${rawArgs.reason}. ` : ''}Applies to remaining weeks of ${plan.name}; past history stays intact and you can Undo anytime.`,
      confirm_label: 'Apply to program',
      cancel_label: 'Keep current program',
      preview_diff: stateDiff,
      status: 'pending',
    };
    return {
      toolName: 'modify_program',
      actionType: 'MODIFY_PROGRAM',
      mutationStatus: 'awaiting_confirmation',
      summaryText: `Confirm below to apply this change across **${slotsText}** in **${plan.name}**.`,
      stateDiff,
      pendingConfirmation,
    };
  }

  const nextOverrides = [...existingOverrides, candidate];
  const updatedPlan = applyProgramOverridesToPlan(plan, [candidate]);
  const updatedWorkout = syncActiveWorkoutWithOverrides(updatedPlan, [candidate], context);

  return commitMutationTransaction({
    context,
    toolName: 'modify_program',
    actionType: 'MODIFY_PROGRAM',
    updatedProfile: { programOverrides: nextOverrides },
    updatedWorkout,
    stateDiff,
    summaryText: `${commitSummary} Remaining workouts now follow this update automatically.`,
    navigateTarget: 'program',
    navigateLabel: 'View Program',
  });
}

export interface RebalanceProgramArgs {
  focus?: 'auto' | 'pull_vs_push' | 'level_gap' | 'left_right_symmetry' | 'plateau' | 'contraindication' | 'muscle_volume';
  target_muscle_or_pillar?: string;
  confirmation_required?: boolean;
}

export async function executeRebalanceProgram(
  rawArgs: RebalanceProgramArgs,
  context: CoachToolExecutionContext
): Promise<CoachToolOutcome> {
  const plan = resolveActivePlan(context.profile);
  const interventions = detectCoachInterventions({
    profile: context.profile,
    activeWorkout: context.activeWorkout,
    workouts: context.workouts,
    biometrics: context.biometrics ?? [],
    exerciseCatalog: context.exerciseCatalog,
    bodyweightEmaKg: context.bodyweightEmaKg,
    readinessState: context.readinessState,
    activities: context.activities,
    trainingPlan: plan,
    knowledgeGraph: context.knowledgeGraph,
  });

  const focusMap: Record<NonNullable<RebalanceProgramArgs['focus']>, string[]> = {
    auto: [],
    pull_vs_push: ['pull_push_imbalance'],
    level_gap: ['strength_level_gap'],
    left_right_symmetry: ['unilateral_asymmetry'],
    plateau: ['exercise_plateau'],
    contraindication: ['contraindication_conflict'],
    muscle_volume: ['volume_gap'],
  };

  const query = (rawArgs.target_muscle_or_pillar || '').toLowerCase().trim();
  const focusKinds = rawArgs.focus ? focusMap[rawArgs.focus] : [];

  let chosen =
    (focusKinds.length > 0
      ? interventions.find((it) => focusKinds.includes(it.kind))
      : undefined) ??
    (query
      ? interventions.find(
          (it) =>
            it.title.toLowerCase().includes(query) ||
            it.rationale.toLowerCase().includes(query) ||
            (it.pillar && it.pillar.toLowerCase().includes(query))
        )
      : undefined) ??
    // A muscle the athlete named is never answered with a change to something else.
    (query && focusKinds.length === 0 ? undefined : interventions[0]);

  // If no existing diagnostic triggered yet (e.g. athlete explicitly names a muscle/symmetry preference), build targeted adaptation cleanly
  let candidateChanges = chosen?.proposedChanges;
  let chosenTitle = chosen?.title;
  let chosenRationale = chosen?.rationale;

  if (!candidateChanges && query) {
    const planExercises = plan.templates.filter((t) => !isActiveSlot(t)).flatMap((t) => t.exercises);
    if (/\b(symmetr|unilateral|left|right|single[\s-]?(arm|leg)|one[\s-]?side)\b/i.test(query)) {
      const bilateralSwapMap: Record<string, string> = {
        'ex-bench-press': 'ex-flat-db-press',
        'ex-barbell-row': 'ex-single-arm-db-row',
        'ex-barbell-squat': 'ex-bulgarian-split-squat',
        'ex-leg-press': 'ex-bulgarian-split-squat',
        'ex-rdl': 'ex-single-leg-db-rdl',
      };
      const match = planExercises.find((e) => bilateralSwapMap[e.exerciseId]);
      const uniDef = match ? context.exerciseCatalog.find((d) => d.id === bilateralSwapMap[match.exerciseId]) : undefined;
      if (match && uniDef) {
        candidateChanges = [
          {
            kind: 'swap_exercise',
            targetExerciseId: match.exerciseId,
            targetExerciseName: match.name,
            replacementExerciseId: uniDef.id,
            replacementExerciseName: uniDef.name,
            replacementPillar: uniDef.pillar,
            replacementEquipment: uniDef.equipment,
            replacementRepRange: uniDef.defaultRepRange,
            reason: 'unilateral symmetry balance',
            humanSummary: `${match.name} → ${uniDef.name} across sessions`,
          },
        ];
        chosenTitle = `Switch ${match.name} to unilateral ${uniDef.name}`;
        chosenRationale = `Replacing bilateral ${match.name} with ${uniDef.name} lets your weaker side set the pace on every set.`;
      }
    } else {
      const wanted = ({ legs: 'quads', leg: 'quads', arms: 'biceps', arm: 'biceps', abs: 'core', calf: 'calves' } as Record<string, string>)[query] ?? query;
      const trains = (d?: ExerciseDefinition) => Boolean(d?.primaryMuscle.toLowerCase().includes(wanted));
      // An exercise already in the plan that trains it comes first; otherwise one is added.
      const inPlan = planExercises.map((e) => context.exerciseCatalog.find((d) => d.id === e.exerciseId)).find(trains);
      const catMatch =
        inPlan ??
        context.exerciseCatalog.find((d) => trains(d) || d.pillar.toLowerCase().includes(query)) ??
        findCatalogExercise(query, context.exerciseCatalog, context.activeWorkout);
      if (catMatch) {
        const existing = planExercises.find((e) => e.exerciseId === catMatch.id) ?? (inPlan ? undefined : planExercises.find((e) => e.pillar === catMatch.pillar && !trains(catMatch)));
        if (existing) {
          candidateChanges = [
            {
              kind: 'adjust_sets',
              targetExerciseId: existing.exerciseId,
              targetExerciseName: existing.name,
              setDelta: 1,
              reason: `bring up ${query}`,
              humanSummary: `+1 working set on ${existing.name} across sessions`,
            },
          ];
          chosenTitle = `Increase ${existing.name} focus in ${plan.name}`;
          chosenRationale = `Adds +1 working set on ${existing.name} across remaining workouts to bring up your ${query}.`;
        } else {
          candidateChanges = [
            {
              kind: 'add_exercise',
              replacementExerciseId: catMatch.id,
              replacementExerciseName: catMatch.name,
              replacementPillar: catMatch.pillar,
              replacementEquipment: catMatch.equipment,
              replacementRepRange: catMatch.defaultRepRange,
              sets: 3,
              workoutFilter: catMatch.pillar === 'Squat' || catMatch.pillar === 'Hinge' ? 'lower_or_full' : 'upper_or_full',
              reason: `bring up ${query}`,
              humanSummary: `Add ${catMatch.name} (3 sets) to matching workouts`,
            },
          ];
          chosenTitle = `Add ${catMatch.name} across ${plan.name}`;
          chosenRationale = `Adds ${catMatch.name} to matching sessions so your ${query} get direct work every week.`;
        }
      }
    }
  }

  if (!candidateChanges || candidateChanges.length === 0) {
    return {
      toolName: 'rebalance_program',
      actionType: 'MODIFY_PROGRAM',
      mutationStatus: 'error',
      summaryText: `Your lifts currently show no strength imbalances or symmetry gaps to rebalance in **${plan.name}**. Log more sessions across main lifts (or "Log each side" on unilateral exercises), or tell me a specific lift or muscle to emphasize across your program.`,
      errorMessage: 'No active imbalance intervention detected.',
    };
  }

  const now = new Date().toISOString();
  const overridesToApply: ProgramExerciseOverride[] = candidateChanges.map((c, idx) => ({
    id: `ov-rebal-${Date.now()}-${idx}`,
    planId: plan.id,
    kind: c.kind,
    targetExerciseId: c.targetExerciseId,
    targetExerciseName: c.targetExerciseName,
    replacementExerciseId: c.replacementExerciseId,
    replacementExerciseName: c.replacementExerciseName,
    replacementPillar: c.replacementPillar,
    replacementEquipment: c.replacementEquipment,
    replacementRepRange: c.replacementRepRange,
    replacementIsTimed: c.replacementIsTimed,
    replacementDurationSeconds: c.replacementDurationSeconds,
    sets: c.sets,
    setDelta: c.setDelta,
    workoutFilter: c.workoutFilter,
    reason: c.reason,
    createdAt: now,
  }));

  const preview = previewProgramOverrides(
    plan,
    overridesToApply,
    context.workouts,
    context.profile.planCycleStarts
  );
  const sessionCount = preview.remainingAffectedCount || preview.totalAffectedCount;
  const slotsText = `${sessionCount} session${sessionCount === 1 ? '' : 's'}`;
  const changeListText = candidateChanges.map((c) => c.humanSummary).join(' + ');

  const stateDiff: CoachStateDiff = {
    object_type: 'Program',
    object_id: plan.id,
    label: 'Program Rebalanced',
    previous_state: { display: `${plan.name} (current setup)` },
    new_state: { display: `${changeListText} (${slotsText})` },
  };

  if (rawArgs.confirmation_required !== false) {
    const pendingConfirmation: CoachPendingConfirmation = {
      tool_name: 'rebalance_program',
      args: {
        ...(rawArgs.focus ? { focus: rawArgs.focus } : {}),
        ...(rawArgs.target_muscle_or_pillar ? { target_muscle_or_pillar: rawArgs.target_muscle_or_pillar } : {}),
        confirmation_required: false,
      },
      title: chosenTitle || `Rebalance ${plan.name}?`,
      summary: `${slotsText} affected · ${changeListText}`,
      warning: `${chosenRationale || 'Targeted adjustment based on your logged strength ratios and symmetry.'} Past logs stay untouched and you can Undo anytime.`,
      confirm_label: 'Apply to program',
      cancel_label: 'Keep current program',
      preview_diff: stateDiff,
      status: 'pending',
    };
    return {
      toolName: 'rebalance_program',
      actionType: 'MODIFY_PROGRAM',
      mutationStatus: 'awaiting_confirmation',
      summaryText: `${chosenRationale || ''}\n\nConfirm below to apply **${changeListText}** across **${slotsText}** in **${plan.name}**.`.trim(),
      stateDiff,
      pendingConfirmation,
    };
  }

  const nextOverrides = [...(context.profile.programOverrides ?? []), ...overridesToApply];
  const updatedPlan = applyProgramOverridesToPlan(plan, overridesToApply);
  const updatedWorkout = syncActiveWorkoutWithOverrides(updatedPlan, overridesToApply, context);

  return commitMutationTransaction({
    context,
    toolName: 'rebalance_program',
    actionType: 'MODIFY_PROGRAM',
    updatedProfile: { programOverrides: nextOverrides },
    updatedWorkout,
    stateDiff,
    summaryText: `Applied **${changeListText}** across **${slotsText}** in **${plan.name}**. Your Program schedule and remaining sessions now reflect this change.`,
    navigateTarget: 'program',
    navigateLabel: 'View Program',
  });
}

export interface LogWorkoutSetArgs {
  exercise_name: string;
  set_number?: number;
  weight?: number;
  unit?: 'kg' | 'lb';
  reps?: number;
  reps_left?: number;
  reps_right?: number;
  duration_seconds?: number;
  rir?: number;
}

export async function executeLogWorkoutSet(
  rawArgs: LogWorkoutSetArgs,
  context: CoachToolExecutionContext
): Promise<CoachToolOutcome> {
  const { activeWorkout, exerciseCatalog } = context;
  const query = cleanExerciseQuery(rawArgs.exercise_name);
  let targetEx = query ? findWorkoutExercise(query, activeWorkout, exerciseCatalog) : undefined;
  if (!targetEx && context.place?.exerciseId) {
    targetEx = activeWorkout.exercises.find(
      (e) => e.exerciseId === context.place?.exerciseId || e.id === context.place?.exerciseId
    );
  }
  if (!targetEx) {
    return {
      toolName: 'log_workout_set',
      actionType: 'LOG_WORKOUT_SET',
      mutationStatus: 'error',
      summaryText: query
        ? `Couldn't find "${query}" in today's **${activeWorkout.name}** session.`
        : `Tell me which exercise in **${activeWorkout.name}** you want to log a set for.`,
      errorMessage: 'Exercise not found in active workout.',
    };
  }

  const workingIndices: number[] = [];
  targetEx.sets.forEach((s, idx) => {
    if (isWorkingSet(s)) workingIndices.push(idx);
  });
  if (workingIndices.length === 0) {
    return {
      toolName: 'log_workout_set',
      actionType: 'LOG_WORKOUT_SET',
      mutationStatus: 'error',
      summaryText: `**${targetEx.name}** has no working sets to log.`,
      errorMessage: 'No working sets.',
    };
  }

  let workingPos = -1;
  if (typeof rawArgs.set_number === 'number' && Number.isFinite(rawArgs.set_number)) {
    const requested = Math.round(rawArgs.set_number);
    if (requested >= 1 && requested <= workingIndices.length) {
      workingPos = requested - 1;
    } else {
      return {
        toolName: 'log_workout_set',
        actionType: 'LOG_WORKOUT_SET',
        mutationStatus: 'error',
        summaryText: `**${targetEx.name}** has ${workingIndices.length} working set${workingIndices.length === 1 ? '' : 's'} (1–${workingIndices.length}).`,
        errorMessage: 'Set number out of range.',
      };
    }
  } else {
    workingPos = workingIndices.findIndex((idx) => !targetEx!.sets[idx].completed);
    if (workingPos < 0) workingPos = workingIndices.length - 1;
  }

  const setIdx = workingIndices[workingPos];
  const prevSet = targetEx.sets[setIdx];
  const profileUnit = context.profile.weightUnit || 'kg';
  const inputUnit = rawArgs.unit === 'lb' || rawArgs.unit === 'kg' ? rawArgs.unit : profileUnit;
  const timed = isTimedExercise(targetEx);
  const unilateral = isUnilateralExercise(targetEx);

  let nextWeightKg = setWeightKg(prevSet);
  if (typeof rawArgs.weight === 'number' && Number.isFinite(rawArgs.weight)) {
    // Converted exactly, as the Workout tab stores a typed weight, so 200 lb stays 200 lb on screen.
    const converted = unitToKg(rawArgs.weight, inputUnit);
    if (converted < 0 || converted > 500) {
      return {
        toolName: 'log_workout_set',
        actionType: 'LOG_WORKOUT_SET',
        mutationStatus: 'error',
        summaryText: `Weight ${rawArgs.weight} ${inputUnit} is outside a realistic range (0–500 kg).`,
        errorMessage: 'Weight out of range.',
      };
    }
    nextWeightKg = converted;
  }

  let nextReps = prevSet.actualReps ?? prevSet.targetReps;
  let repsLeft = prevSet.actualRepsLeft;
  let repsRight = prevSet.actualRepsRight;
  if (
    typeof rawArgs.reps_left === 'number' &&
    typeof rawArgs.reps_right === 'number' &&
    Number.isFinite(rawArgs.reps_left) &&
    Number.isFinite(rawArgs.reps_right)
  ) {
    const l = Math.round(rawArgs.reps_left);
    const r = Math.round(rawArgs.reps_right);
    if (l < 1 || l > 100 || r < 1 || r > 100) {
      return {
        toolName: 'log_workout_set',
        actionType: 'LOG_WORKOUT_SET',
        mutationStatus: 'error',
        summaryText: 'Left and right side reps must be between 1 and 100.',
        errorMessage: 'Unilateral reps out of range.',
      };
    }
    repsLeft = l;
    repsRight = r;
    nextReps = Math.min(l, r);
  } else if (typeof rawArgs.reps === 'number' && Number.isFinite(rawArgs.reps)) {
    const r = Math.round(rawArgs.reps);
    if (r < 1 || r > 100) {
      return {
        toolName: 'log_workout_set',
        actionType: 'LOG_WORKOUT_SET',
        mutationStatus: 'error',
        summaryText: 'Reps must be between 1 and 100.',
        errorMessage: 'Reps out of range.',
      };
    }
    nextReps = r;
  }

  let nextDuration = prevSet.actualDurationSeconds ?? prevSet.targetDurationSeconds;
  if (typeof rawArgs.duration_seconds === 'number' && Number.isFinite(rawArgs.duration_seconds)) {
    const secs = Math.round(rawArgs.duration_seconds);
    if (secs < 5 || secs > 600) {
      return {
        toolName: 'log_workout_set',
        actionType: 'LOG_WORKOUT_SET',
        mutationStatus: 'error',
        summaryText: 'Hold duration must be between 5 and 600 seconds.',
        errorMessage: 'Duration out of range.',
      };
    }
    nextDuration = secs;
  }

  let nextRir = prevSet.actualRir ?? prevSet.targetRir;
  if (typeof rawArgs.rir === 'number' && Number.isFinite(rawArgs.rir)) {
    const rir = Math.round(rawArgs.rir);
    if (rir < 0 || rir > 6) {
      return {
        toolName: 'log_workout_set',
        actionType: 'LOG_WORKOUT_SET',
        mutationStatus: 'error',
        summaryText: 'RIR (reps in reserve) must be between 0 and 6.',
        errorMessage: 'RIR out of range.',
      };
    }
    nextRir = rir;
  }

  const nowIso = new Date().toISOString();
  // The same function a tick on the Workout tab runs: the sets still to do recalibrate after set 1,
  // or carry this weight forward, exactly as if the athlete had logged it on screen.
  const recorded = recordSetUpdate({
    workout: { ...activeWorkout, startedAt: activeWorkout.startedAt || nowIso },
    exerciseSessionId: targetEx.id,
    setId: prevSet.id,
    updated: {
      actualWeightKg: nextWeightKg,
      actualReps: timed ? 1 : nextReps,
      ...(repsLeft !== undefined ? { actualRepsLeft: repsLeft } : {}),
      ...(repsRight !== undefined ? { actualRepsRight: repsRight } : {}),
      ...(nextDuration !== undefined ? { actualDurationSeconds: nextDuration } : {}),
      actualRir: nextRir,
      completed: true,
      completedAt: nowIso,
    },
    profile: context.profile,
    exerciseCatalog,
    bodyweightEmaKg: context.bodyweightEmaKg,
    unit: profileUnit,
  });
  const updatedWorkout = recorded.workout;

  const pairSuffix = usesTwoDumbbells(targetEx) ? ' each' : '';
  const loadLabel =
    nextWeightKg > 0
      ? `${formatWeight(nextWeightKg, profileUnit)}${pairSuffix}`
      : 'Bodyweight';
  const perfLabel = timed
    ? `${nextDuration ?? 45}s hold`
    : repsLeft !== undefined && repsRight !== undefined
      ? `L ${repsLeft} / R ${repsRight} reps`
      : `${nextReps} reps`;
  const rirLabel = `${nextRir} ${nextRir === 1 ? 'rep' : 'reps'} in the tank`;
  const workingNum = workingPos + 1;

  return commitMutationTransaction({
    context,
    toolName: 'log_workout_set',
    actionType: 'LOG_WORKOUT_SET',
    updatedWorkout,
    ...(recorded.progressionStates ? { updatedProfile: { exerciseProgressionStates: recorded.progressionStates } } : {}),
    stateDiff: {
      object_type: 'Workout',
      object_id: activeWorkout.id,
      label: `Set ${workingNum} Logged`,
      previous_state: {
        display: prevSet.completed
          ? `Set ${workingNum}: ${formatWeight(setWeightKg(prevSet), profileUnit)} × ${prevSet.actualReps ?? prevSet.targetReps}`
          : `Set ${workingNum}: pending`,
      },
      new_state: {
        display: `${targetEx.name} Set ${workingNum}: ${loadLabel} × ${perfLabel} @ ${rirLabel}`,
      },
    },
    summaryText: `Logged set ${workingNum} on **${targetEx.name}**: **${loadLabel} × ${perfLabel}** with ${rirLabel}${unilateral && repsLeft !== undefined && repsRight !== undefined && repsLeft !== repsRight ? ` (tracking the weaker side at ${nextReps} reps for balanced progression)` : ''}.`,
    navigateTarget: 'train',
    navigateLabel: 'View Workout',
  });
}

export interface ReorderWorkoutExercisesArgs {
  exercise_name: string;
  position: 'first' | 'last' | 'before' | 'after';
  reference_exercise_name?: string;
}

export async function executeReorderWorkoutExercises(
  rawArgs: ReorderWorkoutExercisesArgs,
  context: CoachToolExecutionContext
): Promise<CoachToolOutcome> {
  const { activeWorkout, exerciseCatalog } = context;
  const target = findWorkoutExercise(cleanExerciseQuery(rawArgs.exercise_name), activeWorkout, exerciseCatalog);
  if (!target) {
    return {
      toolName: 'reorder_workout_exercises',
      actionType: 'REORDER_WORKOUT',
      mutationStatus: 'error',
      summaryText: `Couldn't find "${rawArgs.exercise_name || 'that exercise'}" in today's **${activeWorkout.name}** session.`,
      errorMessage: 'Exercise not found in active workout.',
    };
  }
  const fromIdx = activeWorkout.exercises.findIndex((e) => e.id === target.id);
  const remaining = activeWorkout.exercises.filter((e) => e.id !== target.id);
  let toIdx = 0;
  if (rawArgs.position === 'first') {
    toIdx = 0;
  } else if (rawArgs.position === 'last') {
    toIdx = remaining.length;
  } else {
    const ref = findWorkoutExercise(cleanExerciseQuery(rawArgs.reference_exercise_name), activeWorkout, exerciseCatalog);
    if (!ref || ref.id === target.id) {
      return {
        toolName: 'reorder_workout_exercises',
        actionType: 'REORDER_WORKOUT',
        mutationStatus: 'error',
        summaryText: `Tell me which exercise in **${activeWorkout.name}** to place **${target.name}** ${rawArgs.position}.`,
        errorMessage: 'Reference exercise not found.',
      };
    }
    const refIdx = remaining.findIndex((e) => e.id === ref.id);
    toIdx = rawArgs.position === 'before' ? Math.max(0, refIdx) : Math.min(remaining.length, refIdx + 1);
  }

  // Primary lifts stay ahead of secondary ones (exerciseOrder.ts): the move goes as near the request as the rule allows.
  const requestedIdx = toIdx;
  toIdx = allowedMoveIndex(activeWorkout.exercises, fromIdx, requestedIdx);
  const heldByRule = toIdx !== requestedIdx;
  const ruleNote = heldByRule
    ? ` ${isPrimaryLift(target) ? `**${target.name}** is a main lift, so it stays ahead of the smaller lifts.` : `**${target.name}** is a smaller lift, so it stays after the main lifts.`} ${PRIMARY_FIRST_REASON}`
    : '';

  if (toIdx === fromIdx) {
    return {
      toolName: 'reorder_workout_exercises',
      actionType: 'REORDER_WORKOUT',
      mutationStatus: 'noop',
      summaryText: heldByRule
        ? `**${target.name}** stays in slot #${fromIdx + 1} of **${activeWorkout.name}**.${ruleNote}`
        : `**${target.name}** is already in slot #${fromIdx + 1} of **${activeWorkout.name}**.`,
    };
  }

  return commitMutationTransaction({
    context,
    toolName: 'reorder_workout_exercises',
    actionType: 'REORDER_WORKOUT',
    // The same move as the card's Move down, so numbered order codes follow the new order.
    updatedWorkout: moveExerciseInWorkout(activeWorkout, target.id, toIdx),
    stateDiff: {
      object_type: 'Workout',
      object_id: activeWorkout.id,
      label: 'Workout Reordered',
      previous_state: { display: `${target.name} (#${fromIdx + 1})` },
      new_state: { display: `${target.name} (#${toIdx + 1})` },
    },
    summaryText: `Moved **${target.name}** to exercise **#${toIdx + 1}** in today's **${activeWorkout.name}** session.${ruleNote}`,
    navigateTarget: 'train',
    navigateLabel: 'View Workout',
  });
}

export interface UpdateExerciseNoteArgs {
  exercise_name: string;
  note?: string;
  mode?: 'set' | 'append' | 'clear';
}

export async function executeUpdateExerciseNote(
  rawArgs: UpdateExerciseNoteArgs,
  context: CoachToolExecutionContext
): Promise<CoachToolOutcome> {
  const { activeWorkout, exerciseCatalog } = context;
  let target = findWorkoutExercise(cleanExerciseQuery(rawArgs.exercise_name), activeWorkout, exerciseCatalog);
  if (!target && context.place?.exerciseId) {
    target = activeWorkout.exercises.find(
      (e) => e.exerciseId === context.place?.exerciseId || e.id === context.place?.exerciseId
    );
  }
  if (!target) {
    return {
      toolName: 'update_exercise_note',
      actionType: 'UPDATE_EXERCISE_NOTE',
      mutationStatus: 'error',
      summaryText: `Couldn't find "${rawArgs.exercise_name || 'that exercise'}" in today's **${activeWorkout.name}** session.`,
      errorMessage: 'Exercise not found in active workout.',
    };
  }

  const mode = rawArgs.mode || 'set';
  const cleanedNote = (rawArgs.note || '').trim();
  if (mode !== 'clear' && !cleanedNote) {
    return {
      toolName: 'update_exercise_note',
      actionType: 'UPDATE_EXERCISE_NOTE',
      mutationStatus: 'error',
      summaryText: `Tell me what note you'd like saved on **${target.name}**.`,
      errorMessage: 'Empty note.',
    };
  }

  const prevNote = target.athleteNotes?.trim() || '';
  const nextNote =
    mode === 'clear'
      ? undefined
      : mode === 'append' && prevNote
        ? `${prevNote} · ${cleanedNote}`
        : cleanedNote;

  const updatedWorkout: WorkoutSession = {
    ...activeWorkout,
    exercises: activeWorkout.exercises.map((e) => (e.id === target!.id ? { ...e, athleteNotes: nextNote } : e)),
  };

  return commitMutationTransaction({
    context,
    toolName: 'update_exercise_note',
    actionType: 'UPDATE_EXERCISE_NOTE',
    updatedWorkout,
    stateDiff: {
      object_type: 'Exercise',
      object_id: target.exerciseId,
      label: mode === 'clear' ? 'Note Cleared' : 'Exercise Note Saved',
      previous_state: { display: prevNote || 'No note' },
      new_state: { display: nextNote || 'Cleared' },
    },
    summaryText:
      mode === 'clear'
        ? `Cleared your session note on **${target.name}**.`
        : `Saved your note on **${target.name}**: "${nextNote}".`,
    navigateTarget: 'train',
    navigateLabel: 'View Workout',
  });
}

export interface OverrideRecoveryGateArgs {
  confirmation_required?: boolean;
}

export async function executeOverrideRecoveryGate(
  rawArgs: OverrideRecoveryGateArgs,
  context: CoachToolExecutionContext
): Promise<CoachToolOutcome> {
  const { activeWorkout, workouts, exerciseCatalog } = context;
  if (activeWorkout.recoveryOverride) {
    return {
      toolName: 'override_recovery_gate',
      actionType: 'OVERRIDE_RECOVERY',
      mutationStatus: 'noop',
      summaryText: `**${activeWorkout.name}** is already unlocked on your Workout tab.`,
    };
  }

  const rec = evaluateSessionRecovery(activeWorkout, workouts, exerciseCatalog);
  const recoveringNames = rec.limitingMuscles
    .map((m) => MUSCLE_FRIENDLY_NAMES[m.muscle] || m.muscle)
    .slice(0, 3);
  const musclesText = recoveringNames.length > 0 ? recoveringNames.join(', ') : 'target muscles';
  const readyLabel = rec.readyAt ? formatReadyTime(rec.readyAt) : 'soon';

  const diff: CoachStateDiff = {
    object_type: 'Workout',
    object_id: activeWorkout.id,
    label: 'Train Anyway Override',
    previous_state: { display: rec.isReady ? 'Ready' : `Recovering (${musclesText})` },
    new_state: { display: `${activeWorkout.name} unlocked today` },
  };

  if (rawArgs.confirmation_required !== false) {
    const pendingConfirmation: CoachPendingConfirmation = {
      tool_name: 'override_recovery_gate',
      args: { confirmation_required: false },
      title: `Train ${activeWorkout.name} before recovery finishes?`,
      summary: rec.isReady
        ? `Unlock ${activeWorkout.name} on the Workout tab`
        : `${musclesText} still recovering · ready ${readyLabel}`,
      warning: rec.isReady
        ? `This unlocks ${activeWorkout.name} right now on your Workout tab.`
        : `Your ${musclesText} are still recovering. If you train anyway, ${LOW_RECOVERY_OPTION_SENTENCE}`,
      confirm_label: 'Train anyway',
      cancel_label: 'Respect recovery',
      preview_diff: diff,
      status: 'pending',
    };
    return {
      toolName: 'override_recovery_gate',
      actionType: 'OVERRIDE_RECOVERY',
      mutationStatus: 'awaiting_confirmation',
      summaryText: rec.isReady
        ? `Confirm below to unlock **${activeWorkout.name}** on your Workout tab.`
        : `Your **${musclesText}** are still recovering (ready ${readyLabel}). Confirm below if you still want to unlock **${activeWorkout.name}** and train anyway. If you go ahead, ${LOW_RECOVERY_OPTION_SENTENCE}`,
      stateDiff: diff,
      pendingConfirmation,
    };
  }

  return commitMutationTransaction({
    context,
    toolName: 'override_recovery_gate',
    actionType: 'OVERRIDE_RECOVERY',
    updatedWorkout: { ...activeWorkout, recoveryOverride: true },
    stateDiff: diff,
    summaryText: `Unlocked **${activeWorkout.name}** on your Workout tab. While those muscles recover, ${LOW_RECOVERY_OPTION_SENTENCE}`,
    navigateTarget: 'train',
    navigateLabel: 'View Workout',
  });
}

export interface DeleteAthleteMemoryArgs {
  query?: string;
  category?: AthleteMemoryCategory;
  clear_all?: boolean;
  confirmation_required?: boolean;
}

export async function executeDeleteAthleteMemory(
  rawArgs: DeleteAthleteMemoryArgs,
  context: CoachToolExecutionContext
): Promise<CoachToolOutcome> {
  const existing = context.profile.athleteMemories ?? [];
  if (existing.length === 0) {
    return {
      toolName: 'delete_athlete_memory',
      actionType: 'DELETE_ATHLETE_MEMORY',
      mutationStatus: 'noop',
      summaryText: "You don't have any saved coaching memories on file yet.",
    };
  }

  if (rawArgs.clear_all) {
    const clearDiff: CoachStateDiff = {
      object_type: 'Athlete',
      object_id: 'memories',
      label: 'Memories Cleared',
      previous_state: { display: `${existing.length} saved note${existing.length === 1 ? '' : 's'}` },
      new_state: { display: '0 saved notes' },
    };
    if (rawArgs.confirmation_required !== false) {
      const pendingConfirmation: CoachPendingConfirmation = {
        tool_name: 'delete_athlete_memory',
        args: { clear_all: true, confirmation_required: false },
        title: `Clear all ${existing.length} saved coaching notes?`,
        summary: `${existing.length} saved note${existing.length === 1 ? '' : 's'} → None`,
        warning: 'Injuries, contraindications, and preferences saved in chat will be forgotten until you tell me again.',
        confirm_label: 'Clear all notes',
        cancel_label: 'Keep notes',
        preview_diff: clearDiff,
        status: 'pending',
      };
      return {
        toolName: 'delete_athlete_memory',
        actionType: 'DELETE_ATHLETE_MEMORY',
        mutationStatus: 'awaiting_confirmation',
        summaryText: `Confirm below to forget all **${existing.length}** saved coaching note${existing.length === 1 ? '' : 's'}.`,
        stateDiff: clearDiff,
        pendingConfirmation,
      };
    }
    return commitMutationTransaction({
      context,
      toolName: 'delete_athlete_memory',
      actionType: 'DELETE_ATHLETE_MEMORY',
      updatedProfile: { athleteMemories: undefined },
      stateDiff: clearDiff,
      summaryText: `Cleared all ${existing.length} saved coaching note${existing.length === 1 ? '' : 's'} from your profile.`,
    });
  }

  const q = (rawArgs.query || '').toLowerCase().trim();
  const qTokens = q
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3 && !['the', 'my', 'note', 'memory', 'fact', 'about', 'that', 'injury', 'pain'].includes(t));

  const matched = existing.filter((m) => {
    if (rawArgs.category && m.category === rawArgs.category && !q) return true;
    const hay = `${m.category} ${m.value}`.toLowerCase();
    if (q && hay.includes(q)) return true;
    if (qTokens.length > 0 && qTokens.some((tok) => hay.includes(tok))) return true;
    if (rawArgs.category && m.category === rawArgs.category && /\b(injury|pain|constraint|preference)\b/i.test(q)) {
      return true;
    }
    return false;
  });

  if (matched.length === 0) {
    const listed = existing.map((m) => `"${m.value}"`).join(', ');
    return {
      toolName: 'delete_athlete_memory',
      actionType: 'DELETE_ATHLETE_MEMORY',
      mutationStatus: 'error',
      summaryText: `Couldn't find a saved note matching "${rawArgs.query || rawArgs.category || 'that'}". Currently saved: ${listed}.`,
      errorMessage: 'Memory fact not found.',
    };
  }

  const matchedIds = new Set(matched.map((m) => m.id));
  const remaining = existing.filter((m) => !matchedIds.has(m.id));
  const removedLabel = matched.map((m) => m.value).join('; ');

  return commitMutationTransaction({
    context,
    toolName: 'delete_athlete_memory',
    actionType: 'DELETE_ATHLETE_MEMORY',
    updatedProfile: { athleteMemories: remaining.length > 0 ? remaining : undefined },
    stateDiff: {
      object_type: 'Athlete',
      object_id: 'memories',
      label: 'Memory Removed',
      previous_state: { display: `${existing.length} saved note${existing.length === 1 ? '' : 's'}` },
      new_state: { display: `Forgot: ${removedLabel}` },
    },
    summaryText: `Forgot **${removedLabel}** from your athlete profile.${remaining.length > 0 ? ` ${remaining.length} saved note${remaining.length === 1 ? '' : 's'} remain.` : ''}`,
  });
}

export interface UpdateAthleteProfileArgs {
  weight_unit?: 'kg' | 'lb';
  age?: number;
  gender?: Gender;
  experience_level?: ExperienceLevel | 'beginner';
  height_cm?: number;
  display_setting?: keyof WorkoutDisplaySettings;
  display_enabled?: boolean;
  /** The days the athlete can train ('Mon'…'Sun'); workouts go on them in plan order (H1-19). */
  training_days?: string[];
  /** True for "It varies": no set days, each workout on the first day its muscles have recovered. */
  training_days_vary?: boolean;
  /** Days still ahead this week the athlete can't make, this week only; the usual days stay (H1-19). */
  week_cant_make?: string[];
  /** Days still ahead this week the athlete can also train, this week only (H1-19). */
  week_add?: string[];
}

const DISPLAY_SETTING_LABELS: Record<keyof WorkoutDisplaySettings, string> = {
  showExerciseCharts: 'exercise charts',
  showExerciseSummaries: 'exercise summaries',
  showRecoveryCard: 'recovery card',
  showSessionCard: 'session card',
  showProgramCard: 'program card',
  showStepsCard: 'daily steps card',
  showScaleCard: 'smart scale card',
  showTapeCard: 'smart tape card',
  showRirTracking: 'RIR tracking',
};

export async function executeUpdateAthleteProfile(
  rawArgs: UpdateAthleteProfileArgs,
  context: CoachToolExecutionContext
): Promise<CoachToolOutcome> {
  const patch: Partial<UserProfile> = {};
  const prevParts: string[] = [];
  const nextParts: string[] = [];
  let updatedWorkout: WorkoutSession | undefined;
  let navTarget: 'train' | 'program' | 'analytics' | 'nutrition' | undefined;
  let navLabel: string | undefined;
  let deviceCardDetail: 'weight' | 'measurements' | undefined;
  let deviceCardSummary: string | undefined;

  if (rawArgs.weight_unit === 'kg' || rawArgs.weight_unit === 'lb') {
    const prevUnit = context.profile.weightUnit || 'kg';
    if (prevUnit !== rawArgs.weight_unit) {
      patch.weightUnit = rawArgs.weight_unit;
      prevParts.push(`Units: ${prevUnit}`);
      nextParts.push(`Units: ${rawArgs.weight_unit}`);
      const hasStarted = context.activeWorkout.exercises.some((ex) => ex.sets.some((s) => s.completed));
      if (!hasStarted) {
        updatedWorkout = {
          ...context.activeWorkout,
          exercises: context.activeWorkout.exercises.map((ex) => {
            const floorKg =
              ex.equipment === 'bodyweight' || ex.isWeightedCalisthenic || ex.isAssisted
                ? 0
                : minimumImplementWeightKg(ex, rawArgs.weight_unit!);
            return {
              ...ex,
              sets: ex.sets.map((st) =>
                st.targetWeightKg > 0
                  ? {
                      ...st,
                      targetWeightKg: snapLoadKg(
                        st.targetWeightKg,
                        rawArgs.weight_unit!,
                        ex.equipment,
                        isWorkingSet(st) ? floorKg : 0
                      ),
                      actualWeightKg: snapLoadKg(
                        st.targetWeightKg,
                        rawArgs.weight_unit!,
                        ex.equipment,
                        isWorkingSet(st) ? floorKg : 0
                      ),
                    }
                  : st
              ),
            };
          }),
        };
      }
      navTarget = 'train';
      navLabel = 'View Workout';
    }
  }

  if (typeof rawArgs.age === 'number' && Number.isFinite(rawArgs.age)) {
    const age = Math.round(rawArgs.age);
    if (age < 13 || age > 100) {
      return {
        toolName: 'update_athlete_profile',
        actionType: 'UPDATE_PROFILE',
        mutationStatus: 'error',
        summaryText: 'Age must be between 13 and 100 years.',
        errorMessage: 'Age out of range.',
      };
    }
    patch.age = age;
    patch.ageEntered = true;
    prevParts.push(context.profile.ageEntered ? `Age: ${context.profile.age}` : 'Age: default (18–39)');
    nextParts.push(`Age: ${age}`);
    navTarget = navTarget || 'analytics';
    navLabel = navLabel || 'View Standards';
  }

  if (rawArgs.gender === 'male' || rawArgs.gender === 'female') {
    patch.gender = rawArgs.gender;
    patch.sexEntered = true;
    prevParts.push(`Category: ${context.profile.gender}`);
    nextParts.push(`Category: ${rawArgs.gender}`);
    navTarget = navTarget || 'analytics';
    navLabel = navLabel || 'View Standards';
  }

  if (
    rawArgs.experience_level === 'new' ||
    rawArgs.experience_level === 'beginner' ||
    rawArgs.experience_level === 'intermediate' ||
    rawArgs.experience_level === 'experienced'
  ) {
    const normalizedExp: ExperienceLevel =
      rawArgs.experience_level === 'beginner' ? 'new' : rawArgs.experience_level;
    patch.experienceLevel = normalizedExp;
    prevParts.push(`Experience: ${context.profile.experienceLevel || 'unset'}`);
    nextParts.push(`Experience: ${normalizedExp === 'new' ? 'beginner' : normalizedExp}`);
  }

  if (typeof rawArgs.height_cm === 'number' && Number.isFinite(rawArgs.height_cm)) {
    const cm = Math.round(rawArgs.height_cm);
    if (cm < 110 || cm > 250) {
      return {
        toolName: 'update_athlete_profile',
        actionType: 'UPDATE_PROFILE',
        mutationStatus: 'error',
        summaryText: 'Height must be between 110 and 250 cm.',
        errorMessage: 'Height out of range.',
      };
    }
    patch.heightCm = cm;
    patch.measuredHeightCm = cm;
    prevParts.push(context.profile.measuredHeightCm ? `Height: ${context.profile.measuredHeightCm} cm` : 'Height: unset');
    nextParts.push(`Height: ${cm} cm`);
  }

  if (rawArgs.display_setting && rawArgs.display_setting in DISPLAY_SETTING_LABELS) {
    const resolved = resolveWorkoutDisplaySettings(context.profile.workoutDisplay);
    const desired = rawArgs.display_enabled ?? !resolved[rawArgs.display_setting];
    patch.workoutDisplay = { ...resolved, [rawArgs.display_setting]: desired };
    const lbl = DISPLAY_SETTING_LABELS[rawArgs.display_setting];
    prevParts.push(`${lbl}: ${resolved[rawArgs.display_setting] ? 'shown' : 'hidden'}`);
    nextParts.push(`${lbl}: ${desired ? 'shown' : 'hidden'}`);
    const deviceCard = rawArgs.display_setting === 'showScaleCard' || rawArgs.display_setting === 'showTapeCard';
    if (deviceCard) {
      if (resolved[rawArgs.display_setting] === desired && Object.keys(patch).length === 1) {
        delete patch.workoutDisplay;
        prevParts.pop();
        nextParts.pop();
        return {
          toolName: 'update_athlete_profile',
          actionType: 'UPDATE_PROFILE',
          mutationStatus: 'noop',
          summaryText:
            rawArgs.display_setting === 'showScaleCard'
              ? desired
                ? 'The smart scale card is already on Log weight, where you can pair your scale.'
                : 'The smart scale card is already hidden.'
              : desired
              ? 'The smart tape card is already on Log measurements, where you can pair your tape.'
              : 'The smart tape card is already hidden.',
        };
      }
      navTarget = 'analytics';
      navLabel = rawArgs.display_setting === 'showScaleCard' ? 'Open Body' : 'View Measurements';
      deviceCardDetail = rawArgs.display_setting === 'showScaleCard' ? 'weight' : 'measurements';
      deviceCardSummary =
        rawArgs.display_setting === 'showScaleCard'
          ? desired
            ? 'The smart scale card is back on **Log weight**, where you can pair your Renpho scale.'
            : 'Hid the smart scale card on **Log weight**.'
          : desired
          ? 'The smart tape card is back on **Log measurements**, where you can pair your Renpho tape.'
          : 'Hid the smart tape card on **Log measurements**.';
    } else {
      navTarget = 'train';
      navLabel = 'View Workout';
    }
  }

  // Training days (H1-19): they decide when workouts go; the queue still decides what comes next.
  let daysSummary: string | undefined;
  if (Array.isArray(rawArgs.training_days) || rawArgs.training_days_vary === true) {
    const days = rawArgs.training_days_vary ? [] : TRAINING_WEEKDAYS.filter((d) => rawArgs.training_days!.includes(d));
    if (days.length > 0 && days.length < MIN_TRAINING_DAYS) {
      return {
        toolName: 'update_athlete_profile',
        actionType: 'UPDATE_PROFILE',
        mutationStatus: 'error',
        summaryText: `Pick at least ${MIN_TRAINING_DAYS} training days, or say it varies.`,
        errorMessage: 'Too few training days.',
      };
    }
    const prevDays = trainingDaysOf(context.profile.habitAnchor);
    const describe = (d: WeekdayShort[], answered: boolean) => (d.length > 0 ? formatTrainingDays(d) : answered ? 'it varies' : 'not set');
    const onlyDays = Object.entries(rawArgs).every(([k, v]) => v === undefined || k === 'training_days' || k === 'training_days_vary');
    if (onlyDays && trainingDaysAnswered(context.profile.habitAnchor) && prevDays.join() === days.join()) {
      return {
        toolName: 'update_athlete_profile',
        actionType: 'UPDATE_PROFILE',
        mutationStatus: 'noop',
        summaryText: days.length > 0 ? `Your training days are already **${formatTrainingDays(days)}**.` : 'Your training days are already set to vary.',
      };
    }
    if (!(trainingDaysAnswered(context.profile.habitAnchor) && prevDays.join() === days.join())) {
      patch.habitAnchor = { ...context.profile.habitAnchor, preferredDays: days };
      // The days' number is the weekly sessions goal, so an own figure isn't kept alongside them.
      if (days.length > 0 && context.profile.goalSettings?.sessionsPerWeek !== undefined) {
        const { sessionsPerWeek: _dropped, ...rest } = context.profile.goalSettings;
        patch.goalSettings = Object.values(rest).some((v) => v !== undefined) ? rest : undefined;
      }
      prevParts.push(`Training days: ${describe(prevDays, trainingDaysAnswered(context.profile.habitAnchor))}`);
      nextParts.push(`Training days: ${describe(days, true)}`);
      navTarget = navTarget || 'program';
      navLabel = navLabel || 'View This week';
      const liftDays = context.profile.programType && trainingDaysForProgram({ preferredDays: days }, context.profile.programType);
      daysSummary =
        days.length > 0
          ? `Your training days are **${formatTrainingDays(days)}**. ${
              liftDays ? `Your program lifts on ${formatTrainingDays(liftDays)}, the days furthest apart, in program order` : 'Your workouts go on them in program order'
            }, and a missed day never drops one: it waits for the next.`
          : 'No set days: each workout goes on the first day your muscles have recovered.';
    }
  }

  // One week only (H1-19): a day the athlete can't make, or an extra day, this week. Same change as Program >
  // This week (weekDayChanges); the usual days stay and next week goes back to them.
  if (Array.isArray(rawArgs.week_cant_make) || Array.isArray(rawArgs.week_add)) {
    const usual = trainingDaysOf(context.profile.habitAnchor);
    if (usual.length === 0) {
      return {
        toolName: 'update_athlete_profile',
        actionType: 'UPDATE_PROFILE',
        mutationStatus: 'noop',
        summaryText: 'You have no set training days, so nothing needs to move: each workout goes on the first day your muscles have recovered.',
      };
    }
    const todayStr = localDateString();
    const trainedToday = context.workouts.some((w) => w.completed && workoutDay(w) === todayStr);
    const ahead = upcomingDaysThisWeek(todayStr, trainedToday);
    const current = weekChangesFor(context.profile.weekDayChanges, todayStr);
    const thisWeek = trainingDaysThisWeek(usual, current);
    const pick = (raw?: string[]) => TRAINING_WEEKDAYS.filter((d) => (raw ?? []).includes(d));
    const cant = pick(rawArgs.week_cant_make).filter((d) => ahead.includes(d) && thisWeek.includes(d));
    const add = pick(rawArgs.week_add).filter((d) => ahead.includes(d) && !thisWeek.includes(d));
    const asked = [...pick(rawArgs.week_cant_make), ...pick(rawArgs.week_add)];
    if (cant.length === 0 && add.length === 0) {
      const passed = asked.filter((d) => !ahead.includes(d));
      return {
        toolName: 'update_athlete_profile',
        actionType: 'UPDATE_PROFILE',
        mutationStatus: 'noop',
        summaryText:
          passed.length > 0
            ? `${formatTrainingDays(passed)} ${passed.length === 1 ? 'has' : 'have'} already passed this week, so nothing moves. This week's training days are ${formatTrainingDays(thisWeek.filter((d) => ahead.includes(d))) || 'all done'}.`
            : pick(rawArgs.week_cant_make).length > 0
              ? `${formatTrainingDays(pick(rawArgs.week_cant_make))} ${pick(rawArgs.week_cant_make).length === 1 ? "isn't a training day" : "aren't training days"} this week, so nothing moves. This week's training days are ${formatTrainingDays(thisWeek)}.`
              : `${formatTrainingDays(pick(rawArgs.week_add))} ${pick(rawArgs.week_add).length === 1 ? 'is' : 'are'} already a training day this week. This week's training days are ${formatTrainingDays(thisWeek)}.`,
      };
    }
    const next = cleanWeekDayChanges({
      weekStart: weekStart(todayStr),
      added: [...(current?.added ?? []).filter((d) => !cant.includes(d)), ...add],
      removed: [...(current?.removed ?? []).filter((d) => !add.includes(d)), ...cant.filter((d) => !(current?.added ?? []).includes(d))],
    });
    patch.weekDayChanges = next;
    const after = trainingDaysThisWeek(usual, next);
    prevParts.push(`This week: ${formatTrainingDays(thisWeek)}`);
    nextParts.push(`This week: ${formatTrainingDays(after) || 'no training days'}`);
    navTarget = navTarget || 'program';
    navLabel = navLabel || 'View This week';
    const what = [cant.length ? `you can't make **${formatTrainingDays(cant)}**` : '', add.length ? `**${formatTrainingDays(add)}** added` : '']
      .filter(Boolean)
      .join(' and ');
    let dayPlan = '';
    if (isPlanProgram(context.profile.programType)) {
      const plan = resolveActivePlan(context.profile);
      const overview = buildPlanOverview(context.workouts, plan, context.activities ?? [], context.profile.planCycleStarts, context.profile.planStartWorkouts);
      const week = buildPlanWeeks(plan, overview).find((w) => w.week === overview.activeWeek);
      const forecast = week
        ? forecastPlanWeek({
            week,
            plan,
            profile: { habitAnchor: context.profile.habitAnchor, weekDayChanges: next },
            exerciseCatalog: context.exerciseCatalog,
            todayStr,
            firstWorkoutNumber: context.activeWorkout.programWorkoutNumber,
          })
        : undefined;
      if (forecast) dayPlan = ` ${forecast.lines[1].startsWith('Main lifts') ? forecast.lines[0] : forecast.lines[1]}`;
    }
    daysSummary = `This week only: ${what}.${dayPlan} Next week goes back to ${formatTrainingDays(usual)}.`;
  }

  if (Object.keys(patch).length === 0) {
    return {
      toolName: 'update_athlete_profile',
      actionType: 'UPDATE_PROFILE',
      mutationStatus: 'noop',
      summaryText: 'Your profile setting already matches that value.',
    };
  }

  const unitSnapNote =
    patch.weightUnit && updatedWorkout
      ? ` Unstarted weights in today's session were snapped to real ${patch.weightUnit} increments.`
      : '';

  return commitMutationTransaction({
    context,
    toolName: 'update_athlete_profile',
    actionType: 'UPDATE_PROFILE',
    updatedProfile: patch,
    updatedWorkout,
    stateDiff: {
      object_type: 'Athlete',
      object_id: 'profile',
      label: 'Profile Updated',
      previous_state: { display: prevParts.join(' · ') },
      new_state: { display: nextParts.join(' · ') },
    },
    summaryText:
      deviceCardSummary && nextParts.length === 1
        ? deviceCardSummary
        : daysSummary && nextParts.length === 1
        ? daysSummary
        : `Updated your profile: **${nextParts.join(' · ')}**.${unitSnapNote}`,
    navigateTarget: navTarget,
    navigateLabel: navLabel,
    navigateDetail: deviceCardDetail
      ? { detail: deviceCardDetail }
      : navLabel === 'View Standards'
      ? { detail: 'standards' }
      : undefined,
  });
}

export async function executeCoachToolCall(
  toolName: CoachToolName,
  rawArgs: Record<string, unknown>,
  context: CoachToolExecutionContext
): Promise<CoachToolOutcome> {
  switch (toolName) {
    case 'reset_program':
      return executeResetProgram(rawArgs as unknown as ResetProgramArgs, context);
    case 'modify_program':
      return executeModifyProgram(rawArgs as unknown as ModifyProgramArgs, context);
    case 'rebalance_program':
      return executeRebalanceProgram(rawArgs as unknown as RebalanceProgramArgs, context);
    case 'swap_exercise':
      return executeSwapExercise(rawArgs as unknown as SwapExerciseArgs, context);
    case 'adjust_workout_volume':
      return executeAdjustWorkoutVolume(rawArgs as unknown as AdjustWorkoutVolumeArgs, context);
    case 'save_athlete_memory':
      return executeSaveAthleteMemory(rawArgs as unknown as SaveAthleteMemoryArgs, context);
    case 'modify_workout_exercises':
      return executeModifyWorkoutExercises(rawArgs as unknown as ModifyWorkoutExercisesArgs, context);
    case 'switch_location':
      return executeSwitchLocation(rawArgs as unknown as SwitchLocationArgs, context);
    case 'update_home_equipment':
      return executeUpdateHomeEquipment(rawArgs as unknown as UpdateHomeEquipmentArgs, context);
    case 'switch_program':
      return executeSwitchProgram(rawArgs as unknown as SwitchProgramArgs, context);
    case 'switch_goal_phase':
      return executeSwitchGoalPhase(rawArgs as unknown as SwitchGoalPhaseArgs, context);
    case 'log_rest_day':
      return executeLogRestDay(rawArgs as { reason?: string }, context);
    case 'update_goals':
      return executeUpdateGoals(rawArgs as unknown as UpdateGoalsToolArgs, context);
    case 'update_progress_widgets':
      return executeUpdateProgressWidgets(rawArgs as unknown as UpdateProgressWidgetsToolArgs, context);
    case 'log_entry':
      return executeLogEntry(rawArgs as unknown as LogEntryArgs, context);
    case 'delete_entry':
      return executeDeleteEntry(rawArgs as unknown as DeleteEntryArgs, context);
    case 'log_food':
    case 'remove_food':
      return executeFoodRequest(toolName, rawArgs as unknown as FoodToolArgs, context);
    case 'log_workout_set':
      return executeLogWorkoutSet(rawArgs as unknown as LogWorkoutSetArgs, context);
    case 'reorder_workout_exercises':
      return executeReorderWorkoutExercises(rawArgs as unknown as ReorderWorkoutExercisesArgs, context);
    case 'update_exercise_note':
      return executeUpdateExerciseNote(rawArgs as unknown as UpdateExerciseNoteArgs, context);
    case 'override_recovery_gate':
      return executeOverrideRecoveryGate(rawArgs as unknown as OverrideRecoveryGateArgs, context);
    case 'delete_athlete_memory':
      return executeDeleteAthleteMemory(rawArgs as unknown as DeleteAthleteMemoryArgs, context);
    case 'update_athlete_profile':
      return executeUpdateAthleteProfile(rawArgs as unknown as UpdateAthleteProfileArgs, context);
  }
}

export async function executeCoachToolCalls(
  calls: Array<{ name: CoachToolName; args: Record<string, unknown> }>,
  context: CoachToolExecutionContext
): Promise<CoachToolOutcome | null> {
  if (!calls.length) return null;
  if (calls.length === 1) {
    return executeCoachToolCall(calls[0].name, calls[0].args, context);
  }

  let rollingCtx: CoachToolExecutionContext = { ...context };
  let mergedProfile: Partial<UserProfile> | undefined;
  let latestWorkout: WorkoutSession | undefined;
  let latestBiometrics: BiometricLog[] | undefined;
  let latestActivities: ActivityLog[] | undefined;
  let memorySaved: AthleteMemoryFact | undefined;
  const summaries: string[] = [];
  const diffs: string[] = [];
  let lastOutcome: CoachToolOutcome | null = null;

  const initialUndoSnapshot: CoachUndoSnapshot = {
    label: 'Coach Actions',
    previousProfile: {
      ...context.profile,
      programOverrides: context.profile.programOverrides,
    },
    previousWorkout: {
      ...context.activeWorkout,
      exercises: context.activeWorkout.exercises.map((e) => ({
        ...e,
        sets: e.sets.map((s) => ({ ...s })),
      })),
    },
    previousBiometrics: context.biometrics ? context.biometrics.map((b) => ({ ...b })) : undefined,
    previousActivities: context.activities ? context.activities.map((a) => ({ ...a })) : undefined,
  };

  for (const call of calls) {
    const outcome = await executeCoachToolCall(call.name, call.args, rollingCtx);
    if (outcome.mutationStatus === 'awaiting_confirmation') {
      // Preserve any earlier committed tool mutations so React state never falls out of sync with storage.
      if (lastOutcome) {
        return {
          ...outcome,
          summaryText: [...summaries, outcome.summaryText].join('\n\n'),
          updatedProfile: mergedProfile,
          updatedWorkout: latestWorkout,
          updatedBiometrics: latestBiometrics,
          updatedActivities: latestActivities,
          memorySaved,
          undoSnapshot: { ...initialUndoSnapshot, label: `${diffs.length || 1} Updates Applied` },
        };
      }
      return outcome;
    }
    if (outcome.mutationStatus !== 'success') {
      if (!lastOutcome) return outcome;
      summaries.push(outcome.summaryText);
      continue;
    }
    lastOutcome = outcome;
    if (outcome.updatedProfile) {
      mergedProfile = { ...(mergedProfile ?? {}), ...outcome.updatedProfile };
      rollingCtx = { ...rollingCtx, profile: { ...rollingCtx.profile, ...outcome.updatedProfile } };
    }
    if (outcome.updatedWorkout) {
      latestWorkout = outcome.updatedWorkout;
      rollingCtx = { ...rollingCtx, activeWorkout: outcome.updatedWorkout };
    }
    if (outcome.updatedBiometrics) {
      latestBiometrics = outcome.updatedBiometrics;
      rollingCtx = { ...rollingCtx, biometrics: outcome.updatedBiometrics };
    }
    if (outcome.updatedActivities) {
      latestActivities = outcome.updatedActivities;
      rollingCtx = { ...rollingCtx, activities: outcome.updatedActivities };
    }
    if (outcome.memorySaved) memorySaved = outcome.memorySaved;
    summaries.push(outcome.summaryText);
    if (outcome.stateDiff) diffs.push(formatStateDiffText(outcome.stateDiff));
  }

  if (!lastOutcome) return null;
  return {
    ...lastOutcome,
    summaryText: summaries.join('\n\n'),
    updatedProfile: mergedProfile,
    updatedWorkout: latestWorkout,
    updatedBiometrics: latestBiometrics,
    updatedActivities: latestActivities,
    memorySaved,
    stateDiff:
      diffs.length > 1
        ? {
            object_type: lastOutcome.stateDiff?.object_type ?? 'Program',
            object_id: 'multi-action',
            label: `${diffs.length} Updates Applied`,
            previous_state: { display: 'Previous state' },
            new_state: { display: diffs.join(' · ') },
          }
        : lastOutcome.stateDiff,
    undoSnapshot: { ...initialUndoSnapshot, label: `${diffs.length || 1} Updates Applied` },
  };
}

export async function executePendingConfirmation(
  pending: CoachPendingConfirmation,
  context: CoachToolExecutionContext
): Promise<CoachToolOutcome> {
  return executeCoachToolCall(pending.tool_name, { ...pending.args, confirmation_required: false }, context);
}

// ============================================================================
// 4. Truthfulness Gate & Tailored Next-Action Chips (1–3 items max)
// ============================================================================

const FALSE_SUCCESS_RE =
  /\b(i['’]?ve reset|i have reset|program reset|reset to week|permanently swapped|rebalanced your program|applied.*to your program|swapped\b.+\bfor\b|adjusted your sets|volume adjusted|saved to (?:your )?memory|updated your (?:plan|workout|program|profile)|logged your (?:weight|bodyweight|waist|body fat|set)|removed\b.+\bfrom today|added\b.+\bto today|forgot\b.+\bfrom your profile)\b/i;

/**
 * Hard contract: never allow assistant text to claim a state mutation succeeded
 * unless `mutationStatus === 'success'`.
 */
export function enforceMutationTruthfulness(
  replyText: string,
  mutationStatus?: CoachMutationStatus,
  fallbackText?: string
): string {
  if (mutationStatus === 'success') return replyText;
  if (mutationStatus === 'error') {
    if (fallbackText) return fallbackText;
    if (!FALSE_SUCCESS_RE.test(replyText) && replyText.trim().length > 0) return replyText;
    return 'The update could not be saved, so your training data was left unchanged. Please try again.';
  }
  if (mutationStatus === 'awaiting_confirmation') {
    if (FALSE_SUCCESS_RE.test(replyText)) {
      return fallbackText || 'Confirm below before I change your current program.';
    }
    return replyText;
  }
  if (FALSE_SUCCESS_RE.test(replyText)) {
    return fallbackText || replyText.replace(FALSE_SUCCESS_RE, 'I have checked that option');
  }
  return replyText;
}

/** Names in a chip as people write them ("Swap incline dumbbell press for…"), whatever built it. */
const CHIP_NAME_RE = /\b(?:[A-Z][a-z]+(?:-[A-Z]?[a-z]+)?\s+){1,5}[A-Z][a-z]+(?:-[A-Z]?[a-z]+)?\b(?!\s+—)/g;
function chipCase(text: string): string {
  const names = text.match(CHIP_NAME_RE) ?? [];
  return sentenceCaseNamesInProse(text, names);
}

export function dedupeAgainstUserMessage(
  chips: CoachSuggestedAction[],
  lastUserMessage?: string,
  maxCount = 3
): CoachSuggestedAction[] {
  const normUser = (lastUserMessage || '').toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
  const seen = new Set<string>();
  const filtered: CoachSuggestedAction[] = [];
  for (const chip of chips) {
    if (!chip.label?.trim() || !chip.prompt?.trim()) continue;
    const normPrompt = chip.prompt.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
    if (normUser && normPrompt === normUser) continue;
    if (seen.has(normPrompt)) continue;
    seen.add(normPrompt);
    filtered.push({ ...chip, label: chipCase(chip.label), prompt: chip.fill ? chip.prompt : chipCase(chip.prompt) });
    if (filtered.length >= maxCount) break;
  }
  return filtered;
}

/** Lifts people compare with each other, for "What about bench?" after a question about squat. */
const COMPARABLE_LIFTS = ['squat', 'bench', 'deadlift', 'overhead press'];

/**
 * The next steps a reply's subject leads to, in the athlete's own words: after "Is my plan working?",
 * why a lift is down, what this phase is for and how weight is moving; after a lift's trend, how
 * heavy it is today and the same question for another lift. Empty for a general reply.
 */
function chipsForSubject(
  subject: CoachTurnSubject,
  ctx: {
    todayExercises: ContextEnvelope['working_state']['today_workout']['exercises'];
    logHookFor: (name?: string) => CoachSuggestedAction | null;
    threadConstraints: string[];
  }
): CoachSuggestedAction[] {
  const whatsToday: CoachSuggestedAction = { label: "What's today?", prompt: 'What am I lifting today?' };
  const planWorking: CoachSuggestedAction = { label: 'Is my program working?', prompt: 'Is my program working?' };
  const shortOnTime = ctx.threadConstraints.some((c) => /minutes|short on time/i.test(c));
  const shorter: CoachSuggestedAction[] = shortOnTime ? [] : [{ label: 'Make it shorter', prompt: 'I only have 30 minutes today' }];
  const lighter: CoachSuggestedAction = { label: 'Lift lighter today', prompt: LOW_RECOVERY_COACH_PROMPT };
  const inToday = (name: string) => ctx.todayExercises.find((e) => e.name.toLowerCase() === name.toLowerCase());
  switch (subject.kind) {
    case 'plan_goal':
      return [
        subject.liftDown
          ? { label: `Why is ${subject.liftDown} down?`, prompt: `Why is my ${subject.liftDown} going down?` }
          : { label: 'Am I getting stronger?', prompt: 'Am I getting stronger?' },
        { label: "What's this phase for?", prompt: 'What phase am I in?' },
        { label: 'How is my weight moving?', prompt: 'How is my weight changing?' },
      ];
    case 'plan_position':
      return [planWorking, whatsToday, { label: 'Weekly sets', prompt: 'Am I doing enough sets this week?' }];
    case 'tired':
      return [lighter, { label: 'Take a rest day', prompt: 'Take a rest day today' }, ...shorter];
    case 'readiness':
      return [lighter, ...shorter, whatsToday];
    case 'weekly_sets':
      return [{ label: 'Rebalance my program', prompt: 'Rebalance my program for any imbalances' }, planWorking, whatsToday];
    case 'body':
      return [planWorking, { label: 'Am I losing fat?', prompt: 'Am I losing fat?' }, { label: "Log today's weight", prompt: 'Log weight ', fill: true }];
    case 'streak':
      return [whatsToday, planWorking];
    case 'strength_levels':
      return [{ label: 'My weakest lift', prompt: "What's my weakest lift?" }, planWorking];
    case 'workout_today': {
      const first = ctx.todayExercises.find((e) => e.completed_sets < e.total_sets) ?? ctx.todayExercises[0];
      const hook = ctx.logHookFor(first?.name);
      return [...(hook ? [hook] : []), ...shorter, ...(first ? [{ label: `Swap ${liftName(first.name).toLowerCase()}`, prompt: `Swap ${first.name} for something else` }] : [])];
    }
    case 'day_scope':
      return [
        ...(subject.thisWeekDays.length > 0 ? [{ label: 'Just this week', prompt: dayChangePrompt(subject.thisWeekDays, subject.availability, 'thisWeek') }] : []),
        { label: 'Every week', prompt: dayChangePrompt(subject.days, subject.availability, 'everyWeek') },
      ];
    case 'swap_done': {
      const hook = ctx.logHookFor(subject.to);
      return [
        { label: 'Keep it for the whole program', prompt: `Swap ${subject.from} for ${subject.to} across my whole program` },
        ...(hook ? [hook] : []),
        { label: 'Why that one?', prompt: `Why ${subject.to} today?` },
      ];
    }
    case 'lift': {
      const spoken = liftName(subject.name).toLowerCase();
      const other = COMPARABLE_LIFTS.find((l) => !spoken.includes(l) && !(l === 'overhead press' && /\bpress\b/.test(spoken)));
      const today = inToday(subject.name);
      if (subject.intent === 'trend') {
        return [
          today
            ? { label: 'How heavy today?', prompt: `How heavy should ${subject.name} be today?` }
            : { label: 'My estimated max', prompt: `What's my estimated max on ${subject.name}?` },
          ...(other ? [{ label: `What about ${other}?`, prompt: `What about ${other}?` }] : []),
          planWorking,
        ];
      }
      if (subject.intent === 'history') {
        return [{ label: 'How is it trending?', prompt: `How is my ${spoken} trending?` }, whatsToday];
      }
      if (subject.intent === 'today') {
        const hook = today ? ctx.logHookFor(subject.name) : null;
        return [
          ...(hook ? [hook] : []),
          { label: 'Swap it', prompt: `Swap ${subject.name} for something else` },
          { label: 'How is it trending?', prompt: `How is my ${spoken} trending?` },
        ];
      }
      return [];
    }
    default:
      return [];
  }
}

/** What follows a reply about food. */
export const FOOD_NEXT_STEPS: CoachSuggestedAction[] = [
  { label: "What's left today?", prompt: "What's left today?" },
  { label: 'What should I eat next?', prompt: 'What should I eat next?' },
  { label: 'Log food', prompt: 'I had ', fill: true },
  { label: 'Photo of food', prompt: 'Photo of food', photo: true },
  { label: 'Add an everyday food', prompt: 'Every morning I have ', fill: true },
];

export function buildSuggestedActions(params: {
  toolName?: CoachToolName;
  mutationStatus?: CoachMutationStatus;
  envelope: ContextEnvelope;
  place?: CoachPlace;
  custom?: CoachSuggestedAction[];
  lastSwap?: { from: string; to: string };
  lastUserMessage?: string;
  answerText?: string;
  isSafetyResponse?: boolean;
  /** What the reply was about; its next steps come from it before any keyword guess. */
  subject?: CoachTurnSubject;
  /** Temporary limits said in this conversation ("only 30 minutes", "bench is taken"). */
  threadConstraints?: string[];
}): CoachSuggestedAction[] {
  if (params.custom && params.custom.length > 0) {
    return dedupeAgainstUserMessage(params.custom, params.lastUserMessage);
  }

  const { toolName, mutationStatus, envelope, place, lastSwap, lastUserMessage, answerText, isSafetyResponse } = params;
  const todayExercises = envelope.working_state.today_workout?.exercises ?? [];
  const todayFirstEx = todayExercises[0]?.name;
  const nextActiveEx =
    todayExercises.find((e) => e.completed_sets < e.total_sets) ?? todayExercises[0];
  const unit = envelope.working_state.athlete?.weight_unit || 'kg';
  const lowerUser = (lastUserMessage || '').toLowerCase();
  const lowerReply = (answerText || '').toLowerCase();

  const buildLogSetHookFor = (ex: (typeof todayExercises)[number] | undefined): CoachSuggestedAction | null => {
    if (!ex || ex.is_timed || ex.completed_sets >= ex.total_sets) return null;
    // Said the way the athlete would say it: "Log 26 kg × 8 with 2 in the tank on Incline dumbbell press".
    const what = ex.target_weight_kg > 0 ? `${formatWeight(ex.target_weight_kg, unit)} × ${ex.target_reps}` : `${ex.target_reps} reps`;
    const tank = typeof ex.target_rir === 'number' ? ` with ${ex.target_rir} in the tank` : '';
    return {
      label: `Log ${what}`,
      prompt: `Log ${what}${tank} on ${ex.name}`,
    };
  };
  const logHookFor = (name?: string) =>
    buildLogSetHookFor(name ? todayExercises.find((e) => e.name.toLowerCase() === name.toLowerCase()) : undefined);

  if (isSafetyResponse) {
    return dedupeAgainstUserMessage(
      [
        ...(todayFirstEx
          ? [
              {
                label: `Swap ${todayFirstEx.split(' ').slice(0, 2).join(' ')}`,
                prompt: `Swap ${todayFirstEx} for a gentler alternative`,
              },
            ]
          : []),
        { label: 'Take a rest day', prompt: 'Take a rest day today' },
        { label: 'Remember constraint', prompt: 'Remember I have ', fill: true },
      ],
      lastUserMessage
    );
  }

  if (mutationStatus === 'awaiting_confirmation') {
    return dedupeAgainstUserMessage(
      [
        { label: 'How recovery looks', prompt: 'Should I train today?' },
        { label: 'Keep current program', prompt: 'Cancel' },
      ],
      lastUserMessage
    );
  }

  if (mutationStatus === 'error') {
    return dedupeAgainstUserMessage(
      [
        { label: "What's today?", prompt: 'What am I lifting today?' },
        { label: 'Where am I in my program?', prompt: 'Where am I in my program?' },
      ],
      lastUserMessage
    );
  }

  if ((toolName === 'modify_program' || toolName === 'rebalance_program') && mutationStatus === 'success') {
    return dedupeAgainstUserMessage(
      [
        { label: "What's today?", prompt: 'What am I lifting today?' },
        { label: 'List my program edits', prompt: 'What custom changes are on my program?' },
        { label: 'Where am I in my program?', prompt: 'Where am I in my program?' },
      ],
      lastUserMessage
    );
  }

  if (toolName === 'reset_program' && mutationStatus === 'success') {
    return dedupeAgainstUserMessage(
      [
        { label: "What's today?", prompt: 'What am I lifting today?' },
        { label: 'Check starting effort', prompt: 'How hard should I push today?' },
        { label: 'How the schedule works', prompt: 'How does the weekly schedule work?' },
      ],
      lastUserMessage
    );
  }

  if (toolName === 'swap_exercise' && mutationStatus === 'success') {
    const subject: CoachTurnSubject = lastSwap ? { kind: 'swap_done', from: lastSwap.from, to: lastSwap.to } : { kind: 'workout_today' };
    return dedupeAgainstUserMessage(
      chipsForSubject(subject, { todayExercises, logHookFor, threadConstraints: params.threadConstraints ?? [] }),
      lastUserMessage
    );
  }

  if (
    (toolName === 'modify_workout_exercises' ||
      toolName === 'switch_location' ||
      toolName === 'reorder_workout_exercises' ||
      toolName === 'update_exercise_note' ||
      toolName === 'override_recovery_gate') &&
    mutationStatus === 'success'
  ) {
    const logNext = buildLogSetHookFor(nextActiveEx);
    return dedupeAgainstUserMessage(
      [
        ...(logNext ? [logNext] : []),
        { label: "What's today?", prompt: 'What am I lifting today?' },
        { label: 'Weekly sets', prompt: 'Am I doing enough sets this week?' },
        { label: 'Make it shorter', prompt: "Shorten today's workout" },
      ],
      lastUserMessage
    );
  }

  if (toolName === 'log_workout_set' && mutationStatus === 'success') {
    const logNext = buildLogSetHookFor(nextActiveEx);
    return dedupeAgainstUserMessage(
      [
        ...(logNext ? [logNext] : [{ label: 'Log another set', prompt: 'Log set ', fill: true }]),
        { label: 'Rest between sets', prompt: 'How long should I rest between sets?' },
        { label: 'How hard to push', prompt: 'How hard should I push today?' },
      ],
      lastUserMessage
    );
  }

  if (toolName === 'adjust_workout_volume' && mutationStatus === 'success') {
    const logNext = buildLogSetHookFor(nextActiveEx);
    return dedupeAgainstUserMessage(
      [
        ...(logNext ? [logNext] : []),
        { label: "What's today?", prompt: 'What am I lifting today?' },
        { label: 'Rest between sets', prompt: 'How long should I rest between sets?' },
      ],
      lastUserMessage
    );
  }

  if ((toolName === 'save_athlete_memory' || toolName === 'delete_athlete_memory') && mutationStatus === 'success') {
    return dedupeAgainstUserMessage(
      [
        { label: 'What do you remember?', prompt: 'What do you remember about me?' },
        ...(todayFirstEx
          ? [
              {
                label: `Swap ${todayFirstEx.split(' ').slice(0, 2).join(' ')}`,
                prompt: `Swap ${todayFirstEx}`,
              },
            ]
          : [{ label: "What's today?", prompt: 'What am I lifting today?' }]),
        { label: 'Rebalance my program', prompt: 'Rebalance my program for any imbalances' },
      ],
      lastUserMessage
    );
  }

  if (
    (toolName === 'update_goals' ||
      toolName === 'switch_goal_phase' ||
      toolName === 'log_entry' ||
      toolName === 'delete_entry' ||
      toolName === 'update_progress_widgets' ||
      toolName === 'update_athlete_profile') &&
    mutationStatus === 'success'
  ) {
    return dedupeAgainstUserMessage(
      [
        { label: 'How am I doing?', prompt: 'How am I doing?' },
        { label: 'What are my goals?', prompt: 'What are my goals?' },
        { label: "What's today?", prompt: 'What am I lifting today?' },
      ],
      lastUserMessage
    );
  }

  if ((toolName === 'switch_program' || toolName === 'log_rest_day' || toolName === 'update_home_equipment') && mutationStatus === 'success') {
    return dedupeAgainstUserMessage(
      [
        { label: "What's today?", prompt: 'What am I lifting today?' },
        { label: 'Where am I in my program?', prompt: 'Where am I in my program?' },
        { label: 'Weekly sets', prompt: 'Am I doing enough sets this week?' },
      ],
      lastUserMessage
    );
  }

  // -------------------------------------------------------------------------
  // Topic-aware & state-aware contextual next-action hooks for conversational turns
  // -------------------------------------------------------------------------
  // 1. Short on time / workout duration
  // A question answered: the next steps follow from what the answer was about.
  if (params.subject && !toolName) {
    const fromSubject = chipsForSubject(params.subject, { todayExercises, logHookFor, threadConstraints: params.threadConstraints ?? [] });
    if (fromSubject.length > 0) return dedupeAgainstUserMessage(fromSubject, lastUserMessage);
  }

  if (/\b(short\s+on\s+time|in\s+a\s+(?:rush|hurry)|quick|shorter|how\s+long.*(?:take|workout|session)|25\s*min|30\s*min)\b/.test(lowerUser)) {
    const logNext = buildLogSetHookFor(nextActiveEx);
    return dedupeAgainstUserMessage(
      [
        { label: LOW_RECOVERY_OPTION_LABEL, prompt: LOW_RECOVERY_COACH_PROMPT },
        { label: '25-min express workout', prompt: "Shorten today's workout to 25 minutes" },
        ...(logNext ? [logNext] : []),
        { label: "What's today?", prompt: 'What am I lifting today?' },
      ],
      lastUserMessage
    );
  }

  // 2. Focused exercise discussion (why weight moved, form cues, tempo, warm-up, rest, history, joints)
  const isBodyCompOrScaleQuery =
    /\b(scale\s*weight|body\s*weight|bodyweight|body\s*comp\w*|recomp\w*|body\s*fat|waist|tape|measure\w*)\b/.test(
      lowerUser
    );
  const mentionedTodayEx = !isBodyCompOrScaleQuery
    ? todayExercises.find(
        (e) =>
          (place?.exerciseId && (e.exercise_id === place.exerciseId || e.id === place.exerciseId)) ||
          lowerUser.includes(e.name.toLowerCase()) ||
          exerciseNamedIn(lowerUser, e.name)
      ) ?? null
    : null;

  if (
    mentionedTodayEx &&
    /\b(why|weight|load|how\s+do\s+i|how\s+to|form|technique|tempo|warm[\s-]?up|rest|targets?|sets?|reps?|joints?|history|last\s+time)\b/.test(
      lowerUser
    )
  ) {
    const shortName = mentionedTodayEx.name.split(' ').slice(0, 2).join(' ');
    const logExHook = buildLogSetHookFor(mentionedTodayEx);
    return dedupeAgainstUserMessage(
      [
        ...(logExHook ? [logExHook] : []),
        { label: `How to do ${shortName}`, prompt: `How do I do the ${mentionedTodayEx.name.toLowerCase()}?` },
        { label: 'Why this weight?', prompt: `Why is my ${mentionedTodayEx.name.toLowerCase()} weight set to this?` },
        { label: `Swap ${shortName}`, prompt: `Swap ${mentionedTodayEx.name}` },
        { label: 'Warm-up ramp', prompt: `How should I warm up for ${mentionedTodayEx.name}?` },
      ],
      lastUserMessage
    );
  }

  // 3. Recovery, readiness, soreness, sleep, or "Should I train today?"
  if (
    /\b(should\s+i\s+(?:train|skip|lift)|ready|recover\w*|readiness|whoop|hrv|sore\w*|doms|slept|sleep|amber|tired|fatigu\w*)\b/.test(
      lowerUser
    )
  ) {
    const isLowOrRecovering =
      envelope.working_state.today_workout?.readiness_state === 'Amber Shield' ||
      /\b(still\s+recovering|recovery\s+is\s+low|lighter\s+effort)\b/.test(lowerReply);
    if (isLowOrRecovering) {
      return dedupeAgainstUserMessage(
        [
          { label: LOW_RECOVERY_OPTION_LABEL, prompt: LOW_RECOVERY_COACH_PROMPT },
          { label: 'Take a rest day', prompt: 'Take a rest day today' },
          { label: 'Log 20m active day', prompt: 'Log 20 min walk' },
          { label: "What's today?", prompt: 'What am I lifting today?' },
        ],
        lastUserMessage
      );
    }
    const logNext = buildLogSetHookFor(nextActiveEx);
    return dedupeAgainstUserMessage(
      [
        ...(logNext ? [logNext] : []),
        { label: "What's today?", prompt: 'What am I lifting today?' },
        ...(todayFirstEx
          ? [{ label: 'Warm-up ramp', prompt: `How should I warm up for ${todayFirstEx}?` }]
          : []),
        { label: 'How hard to push', prompt: 'How hard should I push today?' },
      ],
      lastUserMessage
    );
  }

  // 4. Weekly muscle sets, hypertrophy volume, or growing a muscle
  if (/\b(weekly\s+(?:sets|volume)|enough\s+sets|sets\s+this\s+week|which\s+muscles|hard\s+sets|bigger|grow\w*|lagging)\b/.test(lowerUser)) {
    return dedupeAgainstUserMessage(
      [
        { label: 'Rebalance my program', prompt: 'Rebalance my program for any imbalances' },
        { label: "What's today?", prompt: 'What am I lifting today?' },
        { label: "What's my weakest lift?", prompt: "What's my weakest lift?" },
      ],
      lastUserMessage
    );
  }

  // 5. Strength standards, weakest lift, imbalances, PRs, or "Am I getting stronger?"
  if (
    /\b(weakest|strongest|standard|level|tier|kilgore|poliquin|imbalanc\w*|symmetr\w*|getting\s+stronger|progress\w*|e1rm|1rm|tonnage|last\s+workout)\b/.test(
      lowerUser
    )
  ) {
    return dedupeAgainstUserMessage(
      [
        { label: 'Rebalance my program', prompt: 'Rebalance my program for any imbalances' },
        { label: "What's my weakest lift?", prompt: "What's my weakest lift?" },
        { label: 'Set a lift goal', prompt: 'Set a goal of ', fill: true },
        { label: 'Which muscles need sets?', prompt: 'Which muscles need more sets this week?' },
      ],
      lastUserMessage
    );
  }

  // 6. Body weight, body fat %, composition, recomp, or tape measurements
  if (/\b(weight|weigh|body\s*fat|composition|recomp\w*|waist|tape|measure\w*|bicep|thigh|chest|hip|neck|scale)\b/.test(lowerUser)) {
    return dedupeAgainstUserMessage(
      [
        { label: "Log today's weight", prompt: 'Log weight ', fill: true },
        { label: 'Log waist measurement', prompt: 'Log waist ', fill: true },
        { label: 'Composition trend', prompt: 'How is my body composition trending?' },
        { label: 'How much protein?', prompt: 'How much protein do I need?' },
      ],
      lastUserMessage
    );
  }

  // 7. Nutrition, protein, calories, or supplements
  if (/\b(protein|calorie|macros?|eat\w*|meal|food|diet|creatine|supplement)\b/.test(lowerUser)) {
    return dedupeAgainstUserMessage(
      [
        { label: 'Check weight trend', prompt: 'Am I gaining weight?' },
        { label: "Log today's weight", prompt: 'Log weight ', fill: true },
        { label: 'How many calories?', prompt: 'How many calories should I eat?' },
        { label: 'Change my goal', prompt: 'Change my goal to ', fill: true },
      ],
      lastUserMessage
    );
  }

  // 8. Daily steps, walking, or cardio / active days
  if (/\b(steps?|walk\w*|cardio|run\w*|active\s+days?|ride|swim\w*)\b/.test(lowerUser)) {
    return dedupeAgainstUserMessage(
      [
        { label: 'Log 30m walk', prompt: 'Log 30 min walk' },
        { label: 'Log steps today', prompt: 'Log ', fill: true },
        { label: 'How can I improve steps?', prompt: 'How can I increase my daily steps?' },
        { label: 'Set 10k step goal', prompt: 'Set a goal of 10000 daily steps' },
      ],
      lastUserMessage
    );
  }

  // 9. Missed workouts, schedule, away/travel week, or plan position
  if (/\b(missed|skip\w*|away|travel\w*|week\s+\d|phase|where\s+am\s+i|what'?s\s+next|schedule)\b/.test(lowerUser)) {
    return dedupeAgainstUserMessage(
      [
        { label: "What's today?", prompt: 'What am I lifting today?' },
        { label: LOW_RECOVERY_OPTION_LABEL, prompt: LOW_RECOVERY_COACH_PROMPT },
        { label: "I'm away next week", prompt: "I'll be away travelling next week" },
        { label: 'Weekly schedule', prompt: 'How does the weekly schedule work?' },
      ],
      lastUserMessage
    );
  }

  if (place?.tab === 'nutrition') return dedupeAgainstUserMessage(FOOD_NEXT_STEPS, lastUserMessage);

  if (place?.tab === 'program') {
    return dedupeAgainstUserMessage(
      [
        { label: 'Next workout program', prompt: 'Where am I in my program?' },
        { label: 'Rebalance my program', prompt: 'Rebalance my program for any imbalances' },
        { label: "I'm away next week", prompt: "I'll be away travelling next week" },
        { label: 'Weekly muscle sets', prompt: 'Am I doing enough sets this week?' },
      ],
      lastUserMessage
    );
  }

  if (place?.tab === 'analytics') {
    return dedupeAgainstUserMessage(
      [
        { label: 'Strength balance', prompt: 'What are my strength standards?' },
        { label: 'Body composition', prompt: 'How is my body composition trending?' },
        { label: "Log today's weight", prompt: 'Log weight ', fill: true },
        { label: 'What are my goals?', prompt: 'What are my goals?' },
      ],
      lastUserMessage
    );
  }

  const logFirstHook = buildLogSetHookFor(nextActiveEx);
  const defaults: CoachSuggestedAction[] = [
    { label: "What's today?", prompt: 'What am I lifting today?' },
    ...(logFirstHook ? [logFirstHook] : []),
    { label: 'Am I ready to train?', prompt: 'Should I train today?' },
  ];
  if (todayFirstEx) {
    defaults.push({
      label: `Swap ${todayFirstEx.split(' ').slice(0, 2).join(' ')}`,
      prompt: `What can I swap ${todayFirstEx} for?`,
    });
  }
  defaults.push({ label: LOW_RECOVERY_OPTION_LABEL, prompt: LOW_RECOVERY_COACH_PROMPT });
  return dedupeAgainstUserMessage(defaults, lastUserMessage);
}
