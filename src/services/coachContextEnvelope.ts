/**
 * Strict OOUX Object Interfaces, JSON Schemas, and 3-Tier ContextEnvelope Builder
 * for the Treise Agentic AI Coach.
 *
 * Every coach request builds a lightweight ContextEnvelope combining:
 * 1. Working State: active app route, active Program (week/day, completion %), today's Workout, Goals
 * 2. Episodic Memory: last 5 workout summaries, recent PRs, stalled lifts, adherence streak
 * 3. Semantic Memory & Knowledge Graph Edges: persistent athlete attributes & injury/contraindication edges
 */
import { buildWeekStrip, recoveryClashLines, trainingDaysOf, weekChangesFor } from './sessionSchedule';
import { formatPreciseWeight } from '../utils/units';
import { buildWeeklySummary, weeklySummaryFacts } from './weeklySummary';
import { ActivityLog, activeDayDates, describeActivity } from '../engine/activeDays';
import { buildSwapWhyThisWorksForExercise, resolveActiveOverlay } from '../engine/continuityEngine';
import { calculateE1RM, isTimedExercise } from '../engine/e1rm';
import { bodyweightOnDate } from '../engine/ema';
import { AthleteKnowledgeGraph, knowledgeGraphFor } from '../engine/knowledgeGraph';
import { buildPlanOverview, buildPlanRoadmap, describePlanShape, describePlanWeek, getNextProgramWorkoutNumber, planWorkoutLabel } from '../engine/muscleBuildingProgram';
import { activePlanWeekVolume } from './storage';
import { HYPERTROPHY_VOLUME_LANDMARKS } from '../engine/hypertrophyVolume';
import { computeTrainingStreak, getWorkoutCompletedAt } from '../engine/recovery';
import { resolveActivePlan } from '../engine/trainingPlans';
import { detectBodyParts, exerciseStressesBodyPart, needsSafetyReply, reportsPainOrDiscomfort } from '../engine/safetySignals';
import { calculateSessionTonnage } from '../engine/wci';
import {
  AthleteMemoryCategory,
  AthleteMemoryFact,
  BiometricLog,
  ExerciseDefinition,
  GoalPhase,
  HomeEquipmentTag,
  ReadinessState,
  TrainingLocation,
  UserProfile,
  WorkoutSession,
} from '../engine/types';
import { localDateString, DAY_MS } from '../utils/date';
import { formatSentenceCase } from '../utils/typography';
import { GOAL_DISPLAY_NAME } from '../utils/goalNames';
import { formatWeight } from '../utils/units';
import type { CoachPlace } from './coachContext';
import type { CoachContextSliceScope, CoachInteractionMode } from './coachPersonalization';
import { isWorkingSet as isWorking, isDoneWorkingSet as isDoneWorking, setWeightKg, isStrengthSet } from '../engine/sets';

// ============================================================================
// 1. STRICT OOUX DOMAIN OBJECTS
// ============================================================================

export interface OouxExercise {
  id: string;
  exercise_id: string;
  name: string;
  pillar: string;
  primary_muscle: string;
  equipment: string;
  is_timed: boolean;
  min_reps: number;
  max_reps: number;
  target_weight_kg: number;
  target_reps: number;
  target_duration_seconds: number | null;
  target_rir: number;
  completed_sets: number;
  total_sets: number;
  estimated_1rm_kg: number | null;
  athlete_notes: string | null;
  stalled: boolean;
  anchor_exercise_name?: string | null;
  calibration_source?: string | null;
  swap_why_it_works?: string | null;
}

export interface OouxEnvironmentOverlay {
  label: string;
  profile_type: string;
  scope: string;
  max_dumbbell_kg: number | null;
  max_session_minutes: number | null;
  expires_at_iso: string | null;
}

export interface OouxWorkout {
  id: string;
  name: string;
  split_day: string;
  day_instance_kind: 'lifting_workout' | 'active_day' | 'rest_day';
  location: TrainingLocation;
  active_environment_overlay?: OouxEnvironmentOverlay | null;
  readiness_state: ReadinessState;
  program_workout_number: number | null;
  completed: boolean;
  completed_sets: number;
  total_sets: number;
  exercises: OouxExercise[];
}

export interface OouxActiveDay {
  id: string;
  date: string;
  activity_type: string;
  duration_minutes: number;
  distance_km: number | null;
  source: string;
  summary: string;
}

export interface OouxExerciseNote {
  exercise_id: string;
  exercise_name: string;
  date: string;
  note: string;
}

export interface OouxProgram {
  id: string;
  name: string;
  current_week: number;
  total_weeks: number;
  current_day_number: number;
  total_workouts: number;
  completed_workouts: number;
  completion_pct: number;
  phase_name: string;
  cycle_started_at: string | null;
  overrides_count?: number;
  active_overrides?: string[];
  /** Program → Phase → Week context, as the Program page shows it. */
  goal?: string;
  plan_shape?: string;
  phase_purpose?: string;
  week_rule?: string;
  /** This plan week's hard sets per muscle, logged of planned ("Chest 3/9"). */
  week_muscle_sets?: string[];
  /** Sunday evening to Monday noon: the Week in review's facts (buildWeeklySummary), so the coach says what the screen shows. */
  week_in_review?: string[];
  /** Planned days this week whose muscles won't have recovered (recoveryClashOn, as the Workout tab's week strip shows). */
  recovery_clashes?: string[];
  /** Is the plan getting the athlete to their goal (buildPlanGoalStory): verdict and what comes next. No body figures. */
  goal_verdict?: string;
  /** What is realistic over the plan and whether the athlete is tracking on it (the Goal's expectation). */
  goal_expectation?: string;
  /** Each phase as the job it does for the goal ("Weeks 1–4 Accumulation: grow muscle (now)"). */
  roadmap?: string[];
}

export interface OouxGoal {
  id: string;
  kind: 'process' | 'outcome';
  title: string;
  metric: string;
  current: number;
  target: number;
  unit: string;
  progress_pct: number;
  achieved: boolean;
}

export interface AthleteExerciseEdge {
  from: 'Athlete';
  relation: 'CONTRAINDICATED_WITH' | 'AVOIDS' | 'HIGH_JOINT_STRAIN' | 'REPORTED_PAIN';
  to_exercise_id: string;
  to_exercise_name: string;
  reason: string;
  severity: 'caution' | 'avoid';
}

export interface OouxPersonalBestSummary {
  exercise_id: string;
  exercise_name: string;
  heaviest_weight_kg: number;
  heaviest_reps: number;
  best_1rm_kg: number | null;
  e1rm_kg: number;
  sessions: number;
}

export interface OouxAthlete {
  id: string;
  name: string;
  weight_unit: 'kg' | 'lb';
  experience_level: string;
  age: number | null;
  goal_phase: GoalPhase;
  identity_goal: string;
  bodyweight_kg: number | null;
  training_maxes_kg: Record<string, number>;
  tested_1rms_kg?: Record<string, number>;
  home_equipment: HomeEquipmentTag[];
  active_location: TrainingLocation;
  adherence_streak_days: number;
  memories: AthleteMemoryFact[];
  contraindications: AthleteExerciseEdge[];
}

export interface EpisodicWorkoutSummary {
  id: string;
  date: string;
  name: string;
  split_day: string;
  completed_sets: number;
  total_volume_kg: number;
  top_lift: string | null;
}

export interface EpisodicPrSummary {
  exercise_id: string;
  exercise_name: string;
  e1rm_kg: number;
  weight_kg: number;
  reps: number;
  date: string;
}

export interface EpisodicStallSummary {
  exercise_id: string;
  exercise_name: string;
  last_weight_kg: number;
  last_reps: number;
  sessions_flat: number;
}

export interface ContextEnvelope {
  schema_version: '1.0';
  working_state: {
    app_route: string;
    athlete: OouxAthlete;
    program: OouxProgram;
    today_workout: OouxWorkout;
    goals: OouxGoal[];
  };
  episodic_memory: {
    recent_workouts: EpisodicWorkoutSummary[];
    recent_active_days: OouxActiveDay[];
    exercise_notes: OouxExerciseNote[];
    recent_prs: EpisodicPrSummary[];
    stalled_lifts: EpisodicStallSummary[];
    adherence_streak_days: number;
  };
  semantic_memory: {
    athlete_attributes: {
      bodyweight_kg: number | null;
      training_maxes_kg: Record<string, number>;
      tested_1rms_kg?: Record<string, number>;
      personal_bests?: OouxPersonalBestSummary[];
      home_equipment: HomeEquipmentTag[];
      identity_goal: string;
      weight_unit: 'kg' | 'lb';
      age: number | null;
    };
    saved_memories: AthleteMemoryFact[];
    knowledge_graph_edges: Array<{
      from: string;
      relation: string;
      to: string;
      weight_or_severity: number | string;
      reason: string;
    }>;
  };
}

// ============================================================================
// 2. JSON SCHEMAS FOR CORE OOUX OBJECTS
// ============================================================================

export const OOUX_OBJECT_SCHEMAS = {
  Athlete: {
    type: 'object',
    additionalProperties: false,
    required: ['id', 'name', 'weight_unit', 'goal_phase', 'identity_goal', 'home_equipment', 'active_location', 'adherence_streak_days'],
    properties: {
      id: { type: 'string' },
      name: { type: 'string' },
      weight_unit: { type: 'string', enum: ['kg', 'lb'] },
      experience_level: { type: 'string' },
      age: { type: ['number', 'null'] },
      goal_phase: { type: 'string', enum: ['Lean Bulk', 'Cut / Recomp', 'Maingain'] },
      identity_goal: { type: 'string' },
      bodyweight_kg: { type: ['number', 'null'] },
      training_maxes_kg: { type: 'object' },
      tested_1rms_kg: { type: 'object' },
      home_equipment: { type: 'array', items: { type: 'string' } },
      active_location: { type: 'string', enum: ['gym', 'home', 'travel'] },
      adherence_streak_days: { type: 'number' },
      memories: { type: 'array', items: { type: 'object' } },
      contraindications: { type: 'array', items: { type: 'object' } },
    },
  },
  Program: {
    type: 'object',
    additionalProperties: false,
    required: ['id', 'name', 'current_week', 'total_weeks', 'current_day_number', 'total_workouts', 'completed_workouts', 'completion_pct', 'phase_name'],
    properties: {
      id: { type: 'string' },
      name: { type: 'string' },
      current_week: { type: 'number' },
      total_weeks: { type: 'number' },
      current_day_number: { type: 'number' },
      total_workouts: { type: 'number' },
      completed_workouts: { type: 'number' },
      completion_pct: { type: 'number', minimum: 0, maximum: 100 },
      phase_name: { type: 'string' },
      cycle_started_at: { type: ['string', 'null'] },
      overrides_count: { type: 'number' },
      active_overrides: { type: 'array', items: { type: 'string' } },
      goal: { type: 'string' },
      plan_shape: { type: 'string' },
      phase_purpose: { type: 'string' },
      week_rule: { type: 'string' },
      week_muscle_sets: { type: 'array', items: { type: 'string' } },
      week_in_review: { type: 'array', items: { type: 'string' } },
      recovery_clashes: { type: 'array', items: { type: 'string' } },
      goal_verdict: { type: 'string' },
      goal_expectation: { type: 'string' },
      roadmap: { type: 'array', items: { type: 'string' } },
    },
  },
  Workout: {
    type: 'object',
    additionalProperties: false,
    required: ['id', 'name', 'split_day', 'day_instance_kind', 'location', 'readiness_state', 'completed', 'completed_sets', 'total_sets', 'exercises'],
    properties: {
      id: { type: 'string' },
      name: { type: 'string' },
      split_day: { type: 'string' },
      day_instance_kind: { type: 'string', enum: ['lifting_workout', 'active_day', 'rest_day'] },
      location: { type: 'string', enum: ['gym', 'home', 'travel'] },
      active_environment_overlay: { type: ['object', 'null'] },
      readiness_state: { type: 'string', enum: ['Primed', 'Normal', 'Amber Shield'] },
      program_workout_number: { type: ['number', 'null'] },
      completed: { type: 'boolean' },
      completed_sets: { type: 'number' },
      total_sets: { type: 'number' },
      exercises: { type: 'array', items: { type: 'object' } },
    },
  },
  Exercise: {
    type: 'object',
    additionalProperties: false,
    required: ['id', 'exercise_id', 'name', 'pillar', 'primary_muscle', 'equipment', 'is_timed', 'min_reps', 'max_reps', 'target_weight_kg', 'target_reps', 'target_duration_seconds', 'target_rir', 'completed_sets', 'total_sets', 'stalled'],
    properties: {
      id: { type: 'string' },
      exercise_id: { type: 'string' },
      name: { type: 'string' },
      pillar: { type: 'string' },
      primary_muscle: { type: 'string' },
      equipment: { type: 'string' },
      is_timed: { type: 'boolean' },
      min_reps: { type: 'number' },
      max_reps: { type: 'number' },
      target_weight_kg: { type: 'number' },
      target_reps: { type: 'number' },
      target_duration_seconds: { type: ['number', 'null'] },
      target_rir: { type: 'number' },
      completed_sets: { type: 'number' },
      total_sets: { type: 'number' },
      estimated_1rm_kg: { type: ['number', 'null'] },
      athlete_notes: { type: ['string', 'null'] },
      stalled: { type: 'boolean' },
      anchor_exercise_name: { type: ['string', 'null'] },
      calibration_source: { type: ['string', 'null'] },
      swap_why_it_works: { type: ['string', 'null'] },
    },
  },
  Goal: {
    type: 'object',
    additionalProperties: false,
    required: ['id', 'kind', 'title', 'metric', 'current', 'target', 'unit', 'progress_pct', 'achieved'],
    properties: {
      id: { type: 'string' },
      kind: { type: 'string', enum: ['process', 'outcome'] },
      title: { type: 'string' },
      metric: { type: 'string' },
      current: { type: 'number' },
      target: { type: 'number' },
      unit: { type: 'string' },
      progress_pct: { type: 'number', minimum: 0, maximum: 100 },
      achieved: { type: 'boolean' },
    },
  },
  ActiveDay: {
    type: 'object',
    additionalProperties: false,
    required: ['id', 'date', 'activity_type', 'duration_minutes', 'source', 'summary'],
    properties: {
      id: { type: 'string' },
      date: { type: 'string' },
      activity_type: { type: 'string' },
      duration_minutes: { type: 'number' },
      distance_km: { type: ['number', 'null'] },
      source: { type: 'string' },
      summary: { type: 'string' },
    },
  },
  ExerciseNote: {
    type: 'object',
    additionalProperties: false,
    required: ['exercise_id', 'exercise_name', 'date', 'note'],
    properties: {
      exercise_id: { type: 'string' },
      exercise_name: { type: 'string' },
      date: { type: 'string' },
      note: { type: 'string' },
    },
  },
} as const;

// ============================================================================
// 3. CONTEXT ENVELOPE CONSTRUCTION
// ============================================================================


function routeFromPlace(place?: CoachPlace): string {
  if (!place) return '/train';
  if (place.tab === 'program') return '/program';
  if (place.tab === 'analytics') {
    if (place.goalId) return `/progress/goals/${place.goalId}`;
    if (place.detail) return `/progress/${place.detail}`;
    return '/progress';
  }
  if (place.exerciseId) return `/train/exercise/${place.exerciseId}`;
  return '/train';
}

export function deriveContraindicationEdges(
  memories: AthleteMemoryFact[],
  exerciseCatalog: ExerciseDefinition[],
  kg?: AthleteKnowledgeGraph
): AthleteExerciseEdge[] {
  const edges: AthleteExerciseEdge[] = [];
  const seen = new Set<string>();

  for (const mem of memories) {
    if (mem.category !== 'injury' && mem.category !== 'contraindication' && mem.category !== 'preference') {
      continue;
    }
    const lowerVal = mem.value.toLowerCase();
    // Body parts are read by the one shared safety vocabulary (engine/safetySignals.ts).
    const memoryParts =
      mem.category === 'injury' || mem.category === 'contraindication' ? detectBodyParts(lowerVal).filter((p) => p !== 'chest') : [];
    // Explicit exercise match from memory text or relatedExerciseIds
    for (const def of exerciseCatalog) {
      const explicitHit =
        mem.relatedExerciseIds?.includes(def.id) || lowerVal.includes(def.name.toLowerCase());
      const patternHit = memoryParts.some((part) => exerciseStressesBodyPart(def, part, 'avoid'));

      if (!explicitHit && !patternHit) continue;
      const relation: AthleteExerciseEdge['relation'] =
        mem.category === 'preference' && /\b(avoid|hate|dislike|skip|no )\b/i.test(lowerVal)
          ? 'AVOIDS'
          : 'CONTRAINDICATED_WITH';
      if (mem.category === 'preference' && relation !== 'AVOIDS' && !explicitHit) continue;

      const key = `${relation}:${def.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push({
        from: 'Athlete',
        relation,
        to_exercise_id: def.id,
        to_exercise_name: def.name,
        reason: mem.value,
        severity: mem.category === 'injury' || mem.category === 'contraindication' ? 'avoid' : 'caution',
      });
    }
  }

  // Also include elevated/overloaded joints from the Knowledge Graph as caution edges for active contributors
  if (kg) {
    for (const j of kg.joints) {
      if (j.status === 'Optimal') continue;
      for (const contributor of j.topContributors.slice(0, 2)) {
        // Match by id through the graph's links, so a renamed exercise keeps its warning.
        const linkedId = kg.links?.find((l) => l.relation === 'INVOLVES' && l.to === j.joint && l.fromLabel === contributor)?.from;
        const def =
          (linkedId ? exerciseCatalog.find((d) => d.id === linkedId) : undefined) ??
          exerciseCatalog.find((d) => d.name.toLowerCase() === contributor.toLowerCase());
        if (!def) continue;
        const key = `HIGH_JOINT_STRAIN:${def.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        edges.push({
          from: 'Athlete',
          relation: 'HIGH_JOINT_STRAIN',
          to_exercise_id: def.id,
          to_exercise_name: def.name,
          reason: `${j.joint} load ${j.strainScore}/100 (${j.status})`,
          // A load estimate alone never rules an exercise out; only a saved injury does.
          severity: 'caution',
        });
      }
    }
    // Pain the athlete reported in an exercise note in the last 3 weeks: a caution on that exercise.
    const since = localDateString(new Date(Date.now() - 21 * DAY_MS));
    for (const n of kg.exerciseNotesHistory ?? []) {
      if (n.date < since || !needsSafetyReply(n.note) || !reportsPainOrDiscomfort(n.note)) continue;
      const key = `REPORTED_PAIN:${n.exerciseId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push({
        from: 'Athlete',
        relation: 'REPORTED_PAIN',
        to_exercise_id: n.exerciseId,
        to_exercise_name: n.exerciseName,
        reason: `Pain noted on ${n.date}`,
        severity: 'caution',
      });
    }
  }

  return edges;
}

export function buildContextEnvelope(input: {
  profile: UserProfile;
  activeWorkout: WorkoutSession;
  workouts: WorkoutSession[];
  biometrics: BiometricLog[];
  exerciseCatalog: ExerciseDefinition[];
  bodyweightEmaKg: number;
  readinessState: ReadinessState;
  weeklyVolume?: Record<string, number>;
  activities?: ActivityLog[];
  place?: CoachPlace;
  routeName?: 'train' | 'program' | 'analytics';
  knowledgeGraph?: AthleteKnowledgeGraph;
}): ContextEnvelope {
  const {
    profile,
    activeWorkout,
    workouts,
    biometrics,
    exerciseCatalog,
    bodyweightEmaKg,
    readinessState,
    weeklyVolume,
    activities = [],
    place,
  } = input;

  const kg = knowledgeGraphFor(input.knowledgeGraph, workouts, biometrics, exerciseCatalog, profile, weeklyVolume ?? {}, activities);
  const bwOn = bodyweightOnDate(biometrics, 0);
  const hasRealBw = biometrics.some((b) => (b.bodyweightKg || 0) > 0);
  const completedWorkouts = workouts
    .filter((w) => w.completed)
    .sort((a, b) => getWorkoutCompletedAt(b) - getWorkoutCompletedAt(a));

  const stallAnalysis = analyzeExerciseHistoryAndStalls(completedWorkouts, bwOn);
  const { trainingMaxesKg, tested1rmsKg, personalBests, recentPrs, stalledLifts, stalledIds } = stallAnalysis;

  const unit = profile.weightUnit || 'kg';
  const recentWorkouts: EpisodicWorkoutSummary[] = completedWorkouts.slice(0, 5).map((w) => {
    const doneSets = w.exercises.flatMap((ex) => ex.sets.filter(isDoneWorking));
    const bwForDay = bwOn(w.date);
    const totalVolumeKg = Math.round(calculateSessionTonnage(w, bwForDay).tonnageKg);
    const heaviest = w.exercises
      .filter((ex) => !isTimedExercise(ex))
      .flatMap((ex) => ex.sets.filter(isDoneWorking).map((s) => ({ name: ex.name, w: setWeightKg(s), r: s.actualReps ?? s.targetReps ?? 0 })))
      .sort((a, b) => b.w - a.w)[0];
    return {
      id: w.id,
      date: w.date,
      name: planWorkoutLabel(w.name),
      split_day: w.splitDay,
      completed_sets: doneSets.length,
      total_volume_kg: totalVolumeKg,
      top_lift: heaviest ? `${heaviest.name} ${formatWeight(heaviest.w, unit)}×${heaviest.r}` : null,
    };
  });

  const recentActiveDays: OouxActiveDay[] = [...activities]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 5)
    .map((a) => ({
      id: a.id,
      date: a.date,
      activity_type: a.type,
      duration_minutes: a.minutes,
      distance_km: a.distanceKm ?? null,
      source: a.source,
      summary: describeActivity(a),
    }));

  const exerciseNotes: OouxExerciseNote[] = (kg.exerciseNotesHistory ?? []).slice(0, 6).map((n) => ({
    exercise_id: n.exerciseId,
    exercise_name: n.exerciseName,
    date: n.date,
    note: n.note,
  }));

  // Program state (1:1 with ProgramTab)
  const plan = resolveActivePlan(profile);
  const overview = buildPlanOverview(workouts, plan, activities, profile.planCycleStarts, profile.planStartWorkouts);
  const nextNum = getNextProgramWorkoutNumber(workouts, plan, profile.planCycleStarts, profile.planStartWorkouts);
  const totalWeeks = Math.max(1, ...plan.templates.map((t) => t.week));
  const totalWorkouts = plan.templates.length;
  const nextTemplate = plan.templates.find((t) => t.workoutNumber === nextNum);
  const currentWeek = nextTemplate?.week ?? 1;
  const currentPhase =
    plan.phases.find((p) => p.phaseNumber === overview.activePhase) ??
    plan.phases[0];
  const completionPct =
    totalWorkouts > 0 ? Math.min(100, Math.round((overview.completedCount / totalWorkouts) * 100)) : 0;

  // Program → Phase → Week: the goal, how the phases add up, this week's purpose and rule, and the
  // sets per muscle logged this plan week against what it prescribes (same figures as the Program page).
  const programHierarchy = (): Partial<OouxProgram> => {
    const weekInfo = describePlanWeek(plan, currentWeek, overview.calibrating);
    const planWeek = activePlanWeekVolume(profile, workouts, exerciseCatalog, activities, activeWorkout);
    const muscleSets = planWeek
      ? Object.entries(planWeek.plannedSets)
          .filter(([, planned]) => planned > 0)
          .sort((a, b) => b[1] - a[1])
          .map(([key, planned]) => `${HYPERTROPHY_VOLUME_LANDMARKS[key]?.displayName ?? key} ${planWeek.loggedSets[key]?.total ?? 0}/${planned}`)
      : [];
    return {
      ...(plan.followsBlock && profile.goalPhase ? { goal: GOAL_DISPLAY_NAME[profile.goalPhase] } : {}),
      plan_shape: describePlanShape(plan),
      ...(weekInfo.purpose ? { phase_purpose: weekInfo.purpose } : {}),
      ...(weekInfo.rule ? { week_rule: weekInfo.rule } : {}),
      ...(muscleSets.length ? { week_muscle_sets: muscleSets } : {}),
      ...(() => {
        // The week strip's recovery check, in the same words as its day sheet.
        const strip = buildWeekStrip({
          workouts,
          nextSession: activeWorkout,
          programType: profile.programType,
          plan,
          exerciseCatalog,
          trainingDays: trainingDaysOf(profile.habitAnchor),
          weekDayChanges: weekChangesFor(profile.weekDayChanges, localDateString()),
          planNextWorkoutNumber: overview.nextWorkoutNumber,
        });
        const clashes = strip
          .filter((d) => d.recoveryClash && d.plannedSession)
          .map((d) => `${formatSentenceCase(d.plannedSession!.name)} on ${d.label}: ${recoveryClashLines(d.recoveryClash!, d.date, d.plannedSession!.name).join(' ')}`);
        return clashes.length ? { recovery_clashes: clashes } : {};
      })(),
      ...(() => {
        const review = buildWeeklySummary({ profile, workouts, exerciseCatalog, biometrics, activities, bodyweightKg: bodyweightEmaKg, knowledgeGraph: kg, formatWeight: (w) => formatPreciseWeight(w, unit) });
        return review ? { week_in_review: weeklySummaryFacts(review) } : {};
      })(),
      ...(plan.followsBlock
        ? (() => {
            const story = kg.planGoalStory;
            return {
              goal_verdict: `${story.verdictLabel}. ${story.lines[1]}`,
              // What is realistic over the plan and whether the athlete is tracking on it (the Goal's expectation).
              goal_expectation: story.expectation,
              roadmap: buildPlanRoadmap(plan, overview, profile.goalPhase).map(
                (s) => `${s.span} ${s.name}: ${s.job.toLowerCase()}${s.status === 'current' ? ' (now)' : s.status === 'done' ? ' (done)' : ''}`
              ),
            };
          })()
        : {}),
    };
  };
  const planOverrides = (profile.programOverrides ?? []).filter((o) => o.planId === plan.id);
  const activeOverrides = planOverrides.map((ov) => {
    if (ov.kind === 'swap_exercise') return `Swap ${ov.targetExerciseName || ov.targetExerciseId} → ${ov.replacementExerciseName || ov.replacementExerciseId}`;
    if (ov.kind === 'add_exercise') return `Add ${ov.replacementExerciseName || ov.replacementExerciseId} (${ov.sets ?? 3} sets)`;
    if (ov.kind === 'remove_exercise') return `Remove ${ov.targetExerciseName || ov.targetExerciseId}`;
    if (ov.kind === 'adjust_sets') return `Sets on ${ov.targetExerciseName || ov.targetExerciseId}: ${ov.sets ?? `${(ov.setDelta ?? 1) > 0 ? '+' : ''}${ov.setDelta ?? 1}`}`;
    if (ov.kind === 'adjust_rep_range' && ov.repRange) return `Rep range on ${ov.targetExerciseName || ov.targetExerciseId}: ${ov.repRange[0]}–${ov.repRange[1]}`;
    if (ov.kind === 'prioritize_first') return `Prioritize ${ov.targetExerciseName || ov.targetExerciseId} first`;
    return ov.kind;
  });

  const programObj: OouxProgram = {
    id: plan.id,
    name: plan.name,
    current_week: currentWeek,
    total_weeks: totalWeeks,
    current_day_number: nextNum,
    total_workouts: totalWorkouts,
    completed_workouts: overview.completedCount,
    completion_pct: completionPct,
    phase_name: currentPhase?.shortName ?? 'Current Phase',
    cycle_started_at: profile.planCycleStarts?.[plan.id] ?? null,
    overrides_count: planOverrides.length,
    active_overrides: activeOverrides,
    ...programHierarchy(),
  };

  // Today's Workout OOUX object
  const exById = new Map(exerciseCatalog.map((d) => [d.id, d]));
  const oouxExercises: OouxExercise[] = activeWorkout.exercises.map((ex) => {
    const working = ex.sets.filter(isWorking);
    const done = working.filter((s) => s.completed);
    const first = working[0];
    const def = exById.get(ex.exerciseId);
    const timed = Boolean(isTimedExercise(ex) || (def && isTimedExercise(def)));
    const targetDur = timed
      ? first?.targetDurationSeconds ?? def?.defaultDurationSeconds ?? 45
      : null;
    const swapWhy = buildSwapWhyThisWorksForExercise({
      exercise: ex,
      exerciseCatalog,
      unit: profile.weightUnit || 'kg',
    });
    return {
      id: ex.id,
      exercise_id: ex.exerciseId,
      name: ex.name,
      pillar: ex.pillar,
      primary_muscle: def?.primaryMuscle ?? ex.pillar,
      equipment: ex.equipment,
      is_timed: timed,
      min_reps: ex.minReps,
      max_reps: ex.maxReps,
      target_weight_kg: first?.targetWeightKg ?? 0,
      target_reps: first?.targetReps ?? ex.minReps,
      target_duration_seconds: targetDur,
      target_rir: first?.targetRir ?? 2,
      completed_sets: done.length,
      total_sets: working.length,
      estimated_1rm_kg: timed ? null : trainingMaxesKg[ex.exerciseId] ?? null,
      athlete_notes: ex.athleteNotes?.trim() ? ex.athleteNotes.trim() : null,
      stalled: stalledIds.has(ex.exerciseId),
      ...(ex.anchorExerciseName ? { anchor_exercise_name: ex.anchorExerciseName } : {}),
      ...(ex.calibrationSource ? { calibration_source: ex.calibrationSource } : {}),
      ...(swapWhy ? { swap_why_it_works: `${swapWhy.tier1} ${swapWhy.whyBullets[0] ?? ''}`.trim() } : {}),
    };
  });

  const todayDateStr = localDateString();
  const hasActiveDayToday = activities.some((a) => a.date === todayDateStr);
  const totalDoneSets = oouxExercises.reduce((sum, e) => sum + e.completed_sets, 0);
  const dayInstanceKind: OouxWorkout['day_instance_kind'] =
    activeWorkout.date > todayDateStr && totalDoneSets === 0
      ? hasActiveDayToday
        ? 'active_day'
        : 'rest_day'
      : 'lifting_workout';

  const resolvedOverlay = resolveActiveOverlay(profile.activeEnvironmentOverlay).active;
  const activeOverlayObj: OouxEnvironmentOverlay | null = resolvedOverlay
    ? {
        label: resolvedOverlay.label ?? resolvedOverlay.activeProfileType,
        profile_type: resolvedOverlay.activeProfileType,
        scope: resolvedOverlay.scope,
        max_dumbbell_kg: resolvedOverlay.maxDumbbellKg ?? null,
        max_session_minutes: resolvedOverlay.maxSessionMinutes ?? null,
        expires_at_iso:
          resolvedOverlay.expiresAtEpochMs != null
            ? localDateString(new Date(resolvedOverlay.expiresAtEpochMs))
            : null,
      }
    : null;

  const todayWorkoutObj: OouxWorkout = {
    id: activeWorkout.id,
    name: planWorkoutLabel(activeWorkout.name),
    split_day: activeWorkout.splitDay,
    day_instance_kind: dayInstanceKind,
    location: activeWorkout.location ?? profile.activeLocation ?? 'gym',
    active_environment_overlay: activeOverlayObj,
    readiness_state: readinessState,
    program_workout_number: activeWorkout.programWorkoutNumber ?? null,
    completed: activeWorkout.completed,
    completed_sets: totalDoneSets,
    total_sets: oouxExercises.reduce((sum, e) => sum + e.total_sets, 0),
    exercises: oouxExercises,
  };

  // Goals OOUX objects
  // The graph's goals (built with the measured bodyweight and the Goal's expectation, as the screens show them).
  const rawGoals = kg.goals;
  const goals: OouxGoal[] = rawGoals.map((g) => ({
    id: g.id,
    kind: g.kind,
    title: g.title,
    metric: g.measure.type,
    current: g.current,
    target: g.target,
    unit: g.unit,
    progress_pct: g.progressPct,
    achieved: g.achieved,
  }));

  const streakDays = computeTrainingStreak(workouts, Date.now(), activeDayDates(activities));
  const memories = profile.athleteMemories ?? [];
  const contraindications = deriveContraindicationEdges(memories, exerciseCatalog, kg);

  const athleteObj: OouxAthlete = {
    id: profile.authUserId || profile.email || 'local-athlete',
    name: profile.name || 'Athlete',
    weight_unit: profile.weightUnit || 'kg',
    experience_level: profile.experienceLevel || 'intermediate',
    age: profile.ageEntered ? profile.age : null,
    goal_phase: profile.goalPhase,
    identity_goal: GOAL_DISPLAY_NAME[profile.goalPhase] ?? profile.goalPhase,
    bodyweight_kg: hasRealBw ? Math.round(bodyweightEmaKg * 10) / 10 : null,
    training_maxes_kg: trainingMaxesKg,
    tested_1rms_kg: tested1rmsKg,
    home_equipment: profile.homeEquipment || [],
    active_location: profile.activeLocation || 'gym',
    adherence_streak_days: streakDays,
    memories,
    contraindications,
  };

  const kgEdges = [
    ...contraindications.map((e) => ({
      from: e.from,
      relation: e.relation,
      to: e.to_exercise_name,
      weight_or_severity: e.severity,
      reason: e.reason,
    })),
    ...kg.edges.map((e) => ({
      from: e.source,
      relation: e.relation,
      to: e.target,
      weight_or_severity: e.weight,
      reason: e.label,
    })),
  ];

  return {
    schema_version: '1.0',
    working_state: {
      app_route: routeFromPlace(place ?? (input.routeName ? { tab: input.routeName } : undefined)),
      athlete: athleteObj,
      program: programObj,
      today_workout: todayWorkoutObj,
      goals,
    },
    episodic_memory: {
      recent_workouts: recentWorkouts,
      recent_active_days: recentActiveDays,
      exercise_notes: exerciseNotes,
      recent_prs: recentPrs.slice(0, 4),
      stalled_lifts: stalledLifts.slice(0, 4),
      adherence_streak_days: streakDays,
    },
    semantic_memory: {
      athlete_attributes: {
        bodyweight_kg: athleteObj.bodyweight_kg,
        training_maxes_kg: trainingMaxesKg,
        tested_1rms_kg: tested1rmsKg,
        personal_bests: personalBests,
        home_equipment: athleteObj.home_equipment,
        identity_goal: athleteObj.identity_goal,
        weight_unit: athleteObj.weight_unit,
        age: athleteObj.age,
      },
      saved_memories: memories,
      knowledge_graph_edges: kgEdges,
    },
  };
}

function analyzeExerciseHistoryAndStalls(
  completedWorkouts: WorkoutSession[],
  bwOn: (date: string) => number
) {
  const sessionsByEx = new Map<
    string,
    Array<{ name: string; date: string; e1rmKg: number; weightKg: number; reps: number; best1rmKg: number }>
  >();

  for (const w of completedWorkouts) {
    const bw = bwOn(w.date);
    for (const ex of w.exercises) {
      if (isTimedExercise(ex)) continue;
      const sets = ex.sets.filter(isStrengthSet);
      if (sets.length === 0) continue;
      let topE1rm = 0;
      let topWeight = 0;
      let topReps = 0;
      let session1rm = 0;
      for (const s of sets) {
        const wt = setWeightKg(s);
        const reps = s.actualReps ?? s.targetReps ?? 0;
        if (reps === 1 && wt > session1rm) {
          session1rm = wt;
        }
        const e1 = calculateE1RM(
          wt,
          reps,
          s.actualRir ?? s.targetRir ?? 2,
          ex.equipment,
          ex.isRdl,
          ex.isWeightedCalisthenic,
          bw,
          ex.exerciseId,
          ex.pillar,
          ex.name
        );
        if (e1 >= topE1rm) {
          topE1rm = Math.round(e1 * 10) / 10;
          topWeight = wt;
          topReps = reps;
        }
      }
      if (!sessionsByEx.has(ex.exerciseId)) sessionsByEx.set(ex.exerciseId, []);
      sessionsByEx.get(ex.exerciseId)!.push({
        name: ex.name,
        date: w.date,
        e1rmKg: topE1rm,
        weightKg: topWeight,
        reps: topReps,
        best1rmKg: session1rm,
      });
    }
  }

  const trainingMaxesKg: Record<string, number> = {};
  const tested1rmsKg: Record<string, number> = {};
  const personalBests: OouxPersonalBestSummary[] = [];
  const recentPrs: EpisodicPrSummary[] = [];
  const stalledLifts: EpisodicStallSummary[] = [];
  const stalledIds = new Set<string>();

  for (const [exerciseId, hist] of sessionsByEx.entries()) {
    if (hist.length === 0) continue;
    const best = hist.reduce((a, b) => (b.e1rmKg > a.e1rmKg ? b : a));
    const heaviest = hist.reduce((a, b) =>
      b.weightKg > a.weightKg || (b.weightKg === a.weightKg && b.reps > a.reps) ? b : a
    );
    const max1rm = hist.reduce((m, s) => Math.max(m, s.best1rmKg), 0);
    if (best.e1rmKg > 0) {
      trainingMaxesKg[exerciseId] = best.e1rmKg;
    }
    if (max1rm > 0) {
      tested1rmsKg[exerciseId] = max1rm;
    }
    if (heaviest.weightKg > 0 || best.e1rmKg > 0) {
      personalBests.push({
        exercise_id: exerciseId,
        exercise_name: best.name,
        heaviest_weight_kg: heaviest.weightKg,
        heaviest_reps: heaviest.reps,
        best_1rm_kg: max1rm > 0 ? max1rm : null,
        e1rm_kg: best.e1rmKg,
        sessions: hist.length,
      });
    }
    if (hist.length >= 2) {
      const latest = hist[0];
      const priorBest = hist.slice(1).reduce((m, s) => Math.max(m, s.e1rmKg), 0);
      if (latest.e1rmKg > priorBest) {
        recentPrs.push({
          exercise_id: exerciseId,
          exercise_name: latest.name,
          e1rm_kg: latest.e1rmKg,
          weight_kg: latest.weightKg,
          reps: latest.reps,
          date: latest.date,
        });
      } else if (hist.length >= 3 && latest.e1rmKg <= hist[1].e1rmKg && hist[1].e1rmKg <= hist[2].e1rmKg) {
        stalledIds.add(exerciseId);
        stalledLifts.push({
          exercise_id: exerciseId,
          exercise_name: latest.name,
          last_weight_kg: latest.weightKg,
          last_reps: latest.reps,
          sessions_flat: 3,
        });
      }
    }
  }

  personalBests.sort(
    (a, b) => b.heaviest_weight_kg - a.heaviest_weight_kg || b.e1rm_kg - a.e1rm_kg
  );

  return {
    trainingMaxesKg,
    tested1rmsKg,
    personalBests: personalBests.slice(0, 15),
    recentPrs,
    stalledLifts,
    stalledIds,
  };
}

export function detectStalledExerciseIds(
  workouts: WorkoutSession[],
  biometrics: BiometricLog[]
): Set<string> {
  const bwOn = bodyweightOnDate(biometrics, 0);
  const completed = workouts
    .filter((w) => w.completed)
    .sort((a, b) => getWorkoutCompletedAt(b) - getWorkoutCompletedAt(a));
  return analyzeExerciseHistoryAndStalls(completed, bwOn).stalledIds;
}

export interface SerializeEnvelopeOptions {
  mode?: CoachInteractionMode;
  scope?: CoachContextSliceScope;
  focusedExerciseId?: string;
  /**
   * For the cloud model: replace the athlete's own wording (notes, saved memories, injury reasons)
   * with categories, body parts and exercise names. See public/privacy.html.
   */
  redactFreeText?: boolean;
}

/** A saved memory or note described by category, body parts and named exercises only. */
function redactedFact(category: string, text: string, exerciseNames: string[]): string {
  const parts = detectBodyParts(text);
  const named = exerciseNames.filter((n) => text.toLowerCase().includes(n.toLowerCase()));
  const about = [...parts, ...named].join(', ');
  return about ? `[${category}] about ${about}` : `[${category}]`;
}

export function serializeContextEnvelopeForPrompt(
  env: ContextEnvelope,
  opts?: SerializeEnvelopeOptions
): string {
  const { working_state: ws, episodic_memory: ep, semantic_memory: sm } = env;
  const unit = ws.athlete.weight_unit || 'kg';
  const scope = opts?.scope;
  const mode = opts?.mode;
  const isFloorScoped = scope === 'exercise_focus' || scope === 'mid_workout';
  const todayExerciseIds = new Set(ws.today_workout.exercises.map((e) => e.exercise_id));

  const recentLimit = isFloorScoped ? 2 : 5;
  const recentText =
    ep.recent_workouts.length > 0
      ? ep.recent_workouts
          .slice(0, recentLimit)
          .map(
            (w) =>
              `${w.date} ${w.name} (${w.completed_sets} sets${w.total_volume_kg > 0 ? `, vol ${formatWeight(w.total_volume_kg, unit)}` : ''}${w.top_lift ? `, ${w.top_lift}` : ''})`
          )
          .join('; ')
      : 'none yet';
  const goalsText =
    ws.goals.length > 0
      ? ws.goals
          .slice(0, isFloorScoped ? 2 : 5)
          .map((g) => `${g.title}: ${g.current}/${g.target} ${g.unit} (${g.progress_pct}%)`)
          .join('; ')
      : 'none';
  const overridesText =
    ws.program.active_overrides && ws.program.active_overrides.length > 0
      ? ws.program.active_overrides.join('; ')
      : 'none';
  const scopedPrs = isFloorScoped
    ? ep.recent_prs.filter((p) => todayExerciseIds.has(p.exercise_id))
    : ep.recent_prs;
  const prsText =
    scopedPrs.length > 0
      ? scopedPrs.map((p) => `${p.exercise_name} estimated max ${formatWeight(p.e1rm_kg, unit)}`).join(', ')
      : 'none';
  const scopedStalls = isFloorScoped
    ? ep.stalled_lifts.filter((s) => todayExerciseIds.has(s.exercise_id))
    : ep.stalled_lifts;
  const stallText =
    scopedStalls.length > 0
      ? scopedStalls.map((s) => `${s.exercise_name} (${formatWeight(s.last_weight_kg, unit)}×${s.last_reps})`).join(', ')
      : 'none';
  const knownExerciseNames = [
    ...ws.today_workout.exercises.map((e) => e.name),
    ...ws.athlete.contraindications.map((c) => c.to_exercise_name),
    ...(sm.athlete_attributes.personal_bests ?? []).map((b) => b.exercise_name),
  ];
  const memoriesText =
    sm.saved_memories.length > 0
      ? sm.saved_memories
          .map((m) => (opts?.redactFreeText ? redactedFact(m.category, m.value, knownExerciseNames) : `[${m.category}] ${m.value}`))
          .join(' | ')
      : 'none';
  const contraText =
    ws.athlete.contraindications.length > 0
      ? ws.athlete.contraindications
          .slice(0, 5)
          .map((c) => (opts?.redactFreeText ? `${c.to_exercise_name} (${c.relation})` : `${c.to_exercise_name} (${c.relation}: ${c.reason})`))
          .join('; ')
      : 'none';

  const activeDaysText =
    ep.recent_active_days.length > 0
      ? ep.recent_active_days.slice(0, isFloorScoped ? 1 : 3).map((a) => `${a.date} ${a.summary}`).join('; ')
      : 'none';

  // Prioritize carried-over exercise notes matching the focused exercise or today's workout first.
  const prioritizedNotes = [...ep.exercise_notes].sort((a, b) => {
    const aFocus = opts?.focusedExerciseId && a.exercise_id === opts.focusedExerciseId ? 2 : todayExerciseIds.has(a.exercise_id) ? 1 : 0;
    const bFocus = opts?.focusedExerciseId && b.exercise_id === opts.focusedExerciseId ? 2 : todayExerciseIds.has(b.exercise_id) ? 1 : 0;
    return bFocus - aFocus;
  });
  const notesText =
    prioritizedNotes.length > 0
      ? prioritizedNotes
          .slice(0, 4)
          .map((n) =>
            opts?.redactFreeText
              ? `${n.exercise_name} (${n.date}): ${reportsPainOrDiscomfort(n.note) ? 'noted pain or discomfort' : 'left a note'}`
              : `${n.exercise_name} (${n.date}): "${n.note}"`
          )
          .join('; ')
      : 'none';
  const timedToday = ws.today_workout.exercises
    .filter((e) => e.is_timed)
    .map((e) => `${e.name} (${e.target_duration_seconds ?? 45}s hold)`)
    .join(', ');

  const modePrefix = mode && scope ? `Mode: ${mode} | Scope: ${scope} | ` : '';
  const overlayObj = ws.today_workout.active_environment_overlay;
  const overlayLine = overlayObj
    ? `Active training setup: ${overlayObj.label} (${overlayObj.profile_type}, ${overlayObj.scope}${overlayObj.max_dumbbell_kg ? `, max DB ${formatWeight(overlayObj.max_dumbbell_kg, unit)}` : ''}${overlayObj.max_session_minutes ? `, max ${overlayObj.max_session_minutes} min` : ''}${overlayObj.expires_at_iso ? `, reverts after ${overlayObj.expires_at_iso}` : ''}).`
    : '';
  const swappedSlots = ws.today_workout.exercises
    .filter((e) => e.anchor_exercise_name || e.swap_why_it_works)
    .map(
      (e) =>
        `${e.name}${e.anchor_exercise_name ? ` (replaces ${e.anchor_exercise_name})` : ''}${
          e.swap_why_it_works ? `: ${e.swap_why_it_works}` : ''
        }`
    )
    .join('; ');
  const lines = [
    `${modePrefix}Route: ${ws.app_route} | Day mode: ${ws.today_workout.day_instance_kind} | Program completion: ${ws.program.completion_pct}% (${ws.program.completed_workouts}/${ws.program.total_workouts}, Wk ${ws.program.current_week}/${ws.program.total_weeks} Day ${ws.program.current_day_number}).`,
  ];
  // Program → Phase → Week context, worded as on the Program page.
  if (ws.program.plan_shape) {
    lines.push(
      `Plan: ${ws.program.goal ? `${ws.program.goal}: ` : ''}${ws.program.plan_shape}. Week ${ws.program.current_week} is ${ws.program.phase_name}${
        ws.program.phase_purpose ? ` (${ws.program.phase_purpose})` : ''
      }${ws.program.week_rule ? `: ${ws.program.week_rule}` : ''}.${
        !isFloorScoped && ws.program.week_muscle_sets?.length ? ` Sets per muscle this plan week, logged/planned: ${ws.program.week_muscle_sets.join(', ')}.` : ''
      }`
    );
    if (!isFloorScoped && ws.program.roadmap?.length) {
      lines.push(`Phases: ${ws.program.roadmap.join('; ')}.${ws.program.goal_verdict ? ` Goal on this plan: ${ws.program.goal_verdict}` : ''}${ws.program.goal_expectation ? ` ${ws.program.goal_expectation}` : ''}`);
    }
    // The week strip's recovery check (recoveryClashOn): planned days whose muscles won't have recovered.
    if (!isFloorScoped && ws.program.recovery_clashes?.length) {
      lines.push(`Recovery check on the planned days: ${ws.program.recovery_clashes.join(' ')}`);
    }
    // Sunday evening to Monday noon: the Week in review, as its screen shows it.
    if (!isFloorScoped && ws.program.week_in_review?.length) {
      lines.push(`Week in review: ${ws.program.week_in_review.join(' ')}`);
    }
  }
  if (overlayLine) {
    lines.push(`${overlayLine}${swappedSlots ? ` Swapped slots: ${swappedSlots}.` : ''}`);
  } else if (swappedSlots) {
    lines.push(`Swapped slots today: ${swappedSlots}.`);
  }
  const allTimeBests = (sm.athlete_attributes.personal_bests ?? [])
    .filter((b) => b.heaviest_weight_kg > 0)
    .slice(0, 6)
    .map(
      (b) =>
        `${b.exercise_name} ${formatWeight(b.heaviest_weight_kg, unit)}×${b.heaviest_reps}${
          b.best_1rm_kg ? ` (1RM ${formatWeight(b.best_1rm_kg, unit)})` : ''
        }${b.e1rm_kg > 0 ? ` [estimated max ${formatWeight(b.e1rm_kg, unit)}]` : ''}`
    )
    .join('; ');
  if (!isFloorScoped) {
    lines.push(`Goals: ${goalsText}. Program overrides: ${overridesText}.`);
    lines.push(`Streak: ${ep.adherence_streak_days}d. Recent 5: ${recentText}. Active days: ${activeDaysText}.`);
    if (allTimeBests) {
      lines.push(`All-time bests: ${allTimeBests}.`);
    }
  } else {
    lines.push(`Streak: ${ep.adherence_streak_days}d. Recent sessions: ${recentText}. Program overrides: ${overridesText}.`);
  }
  lines.push(`PRs: ${prsText}. Stalled: ${stallText}.${timedToday ? ` Timed holds today: ${timedToday}.` : ''}`);
  lines.push(`Notes: ${notesText}. Memory: ${memoriesText}. Contraindications: ${contraText}.`);
  return lines.join('\n');
}

export function createMemoryFact(
  category: AthleteMemoryCategory,
  value: string,
  exerciseCatalog: ExerciseDefinition[]
): AthleteMemoryFact {
  const clean = value.trim();
  const lower = clean.toLowerCase();
  const relatedExerciseIds = exerciseCatalog
    .filter((d) => lower.includes(d.name.toLowerCase()))
    .map((d) => d.id);
  return {
    id: `mem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    category,
    value: clean,
    createdAt: new Date().toISOString(),
    source: 'coach',
    ...(relatedExerciseIds.length > 0 ? { relatedExerciseIds } : {}),
  };
}
