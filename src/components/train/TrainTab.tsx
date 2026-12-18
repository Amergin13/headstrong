import React, { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import { Suggestion } from '../common/Header';
import { PageTopGradient } from '../common/PageTopGradient';
import {
  BiometricLog,
  EquipmentInventory,
  ExerciseDefinition,
  ExerciseSession,
  LeverageUpgradeNudge,
  ProgramExerciseOverride,
  TrainingLocation,
  UserProfile,
  WorkoutSession,
  WorkoutSet,
  MuscleGroup,
  WorkoutDisplaySettings,
  DEFAULT_WORKOUT_DISPLAY_SETTINGS,
  resolveWorkoutDisplaySettings,
  resolveRirTrackingEnabled,
  isWhoopConfigured,
  type WeekdayShort,
} from '../../engine/types';
import type { StateChangeBy } from '../../engine/objectModel';
import { getActiveEquipmentInventory } from '../../engine/equipmentInventory';
import { ReadinessEvaluation, evaluateSet1RirConfirmation } from '../../engine/readiness';
import { ExerciseCard } from './ExerciseCard';
import { ExerciseDetailModal } from './ExerciseDetailModal';
import { ExerciseSwapModal, ExerciseSwapScope } from './ExerciseSwapModal';
import { PlateCalculatorModal } from './PlateCalculatorModal';
import { WorkoutFinishScreen } from './WorkoutFinishScreen';
import { PastWorkoutModal } from '../program/PastWorkoutModal';
import { buildCompletedExerciseSummaries, WorkoutFinish, buildWorkoutFinish } from '../../services/workoutFinish';
import {
  WhoopWorkoutStrainSummary,
  fetchWhoopWorkoutStrain,
} from '../../services/whoopService';
import {
  applyRecoveryModulation,
  clearRecoveryModulation,
  LOW_RECOVERY_LOAD_PERCENT,
  LOW_RECOVERY_OPTION_LABEL,
  computeMuscleRecovery,
  restDayLines,
  evaluateSessionRecovery,
  MUSCLE_FRIENDLY_NAMES,
  READY_THRESHOLD, getWorkoutCompletedAt } from '../../engine/recovery';
import { TrainingPlan, getSessionPlanId, planWorkoutLabel } from '../../engine/muscleBuildingProgram';
import { ActivityLog } from '../../engine/activeDays';
import { formatShortDate, formatWorkoutDate, localDateString, weekStart } from '../../utils/date';
import { CoachSummaryText } from '../common/CoachSummaryText';
import { ExerciseRow, ObjectRowList, ToggleRow, joinMeta } from '../common/ObjectRow';
import { buildPersonalBests } from '../../services/progressOverview';
import { formatSentenceCase } from '../../utils/typography';
import {
  prepareAddedExercise,
  addExerciseToWorkout,
  newExerciseSession,
  recordSetUpdate,
  startingWeightForNewExercise,
  swapExerciseInWorkout,
} from '../../services/sessionPreparation';
import { useUnits } from '../../utils/unitsContext';
import {
  prescribeDoubleProgression,
  getMovementVectorId,
  SwapPrescription,
} from '../../engine/progression';
import { calculateSubTierQuest, standardsAge } from '../../engine/strengthStandards';
import { blockWeek, blockWeekLine } from '../../engine/periodization';
import { buildPlanOverview, buildPlanWeeks, describePlanWeek, doFirstWorkoutNumbers, generatePlanWorkout } from '../../engine/muscleBuildingProgram';
import { calculateE1RM } from '../../engine/e1rm';
import { knowledgeGraphFor, getExerciseBiomechanicalMeta, AthleteKnowledgeGraph } from '../../engine/knowledgeGraph';
import { HeaderActionButton } from '../common/Header';
import { calculateWeeklyMuscleVolume } from '../../services/storage';
import { calculateSessionTonnage } from '../../engine/wci';
import { CompletedExerciseCard, FinishedWorkoutSummaryCard, WhoopStrainCard } from './FinishedWorkoutCards';
import { WorkoutPageHeader } from './WorkoutPageHeader';
import { OverflowMenuItem } from '../common/Header';
import { CurrentSessionCard, ProgramProgressCard, StickySessionHeader } from './ProgramProgressCard';
import { addDaysThisWeek, cleanWeekDayChanges, forecastPlanWeek, isTrainingDate, trainingDaysOf, weekChangesFor, weekdayOf, recoveryClashLines, recoveryClashOn, workoutWeekFor } from '../../services/sessionSchedule';
import { buildExerciseInsight, getPreviousWorkingSets, workoutsForExerciseCard } from '../../services/exerciseInsight';
import { buildInspectExerciseSession } from '../../services/exerciseDetails';
import {
  acceptExerciseNote,
  buildExerciseNoteFacts,
  cacheExerciseNote,
  generateExerciseNote,
  getCachedExerciseNote,
} from '../../services/exerciseCoachNote';
import { CoachIntervention } from '../../services/coachInterventions';
import { getActiveModelTier } from '../../services/onDeviceModel';
import { trackMetric } from '../../services/telemetry';
import '../../services/deviceModels';
import {
  getSplitDaysForProgram,
  SplitDayType,
} from '../../services/workoutGenerator';
import {
  Calendar,
  History,
  SlidersHorizontal,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { CustomExerciseModal } from '../program/CustomExerciseModal';
import { triggerHaptic } from '../../utils/haptics';
import { isDoneWorkingSet, isExerciseComplete, isWorkingSet } from '../../engine/sets';
import { homeEquipmentLabel, TRAINING_LOCATION_OPTIONS } from '../../engine/contentStrategy';
import { nextSetToDo } from '../../services/setCompletion';

/** The study on the "Train … today" suggestion (H1-19): the bronze brain, for a change worked out for the athlete's week. */
const OFFER_TODAY_ILLUSTRATION = '/illustrations/suggestions/brain.jpg';
/** The rest day empty state's study (H1-19): the bronze chaise. */
const REST_DAY_ILLUSTRATION = '/illustrations/rest-day.jpg';

interface TrainTabProps {
  /** The athlete's 6-week plan (see resolveActivePlan). */
  trainingPlan: TrainingPlan;
  activeWorkout: WorkoutSession;
  workouts: WorkoutSession[];
  readiness: ReadinessEvaluation;
  latestBiometrics: BiometricLog;
  /** Full biometric history, used for the athlete's knowledge graph. */
  biometrics?: BiometricLog[];
  bodyweightEmaKg: number;
  profile: UserProfile;
  exerciseCatalog: ExerciseDefinition[];
  /** Saves an exercise of the athlete's own (from Add exercise when nothing matches the search). */
  onAddCustomExercise?: (newEx: ExerciseDefinition) => void;
  /** Saves today's workout; `by` names the declared change (ACTIONS or SCREEN_ACTIONS). */
  onUpdateWorkout: (updated: WorkoutSession, by: StateChangeBy) => void;
  onSetCompleted: (
    exerciseName: string,
    setNumber: number,
    completedSet?: WorkoutSet,
    exercise?: ExerciseSession,
    restMeta?: {
      recalibrationStatus?: string;
      leverageUpgradeNudge?: LeverageUpgradeNudge;
      onApplyLeverageUpgrade?: () => void;
    }
  ) => void;
  /** Saves the workout and moves the program on; called as soon as Finish is pressed. */
  onFinishWorkout: () => void;
  /** The finish screen closed, with anything a watch measured meanwhile. */
  onCloseFinish?: (whoopTelemetry?: WhoopWorkoutStrainSummary) => void;
  /** The rest timer is open: leaves room under the page so nothing sits behind it. */
  resting?: boolean;
  /** The next set the running rest names; the set table circles it (`nextSetToDo`). */
  restNextSetId?: string;
  onShiftWorkout: () => void;
  onSwitchLocation?: (location: TrainingLocation) => void;
  /** Opens the Program tab (plan overview, weeks, splits). */
  onOpenProgram?: () => void;
  /** Focus mode: true from the first logged set until Finish or Pause, so the app can hide the tab bar. */
  onFocusChange?: (focused: boolean) => void;
  /** Swap today's queued session for another split day (standard splits only). */
  onSwitchSplitDay?: (split: SplitDayType) => void;
  /** Loads a plan workout to do first ("Do legs first"): offered when today's muscles haven't recovered. */
  onLaunchWorkoutNumber?: (workoutNumber: number) => void;
  /** Saves personal defaults (e.g. Workout page layout settings) to the athlete's profile. */
  onUpdateProfile?: (update: Partial<UserProfile>) => void;
  /** Active days (rides, runs, walks, classes), kept alongside lifting workouts. */
  activities?: ActivityLog[];
  /** The athlete's knowledge graph, built once in App.tsx; the component builds its own only when rendered alone (embed, design system). */
  knowledgeGraph?: AthleteKnowledgeGraph;
  /** Opens Progress -> Training insights (optionally focused on an exercise's notes history). */
  /** Opens Treise coach with a pre-filled OOUX HITL intervention prompt. */
  onOpenCoachIntervention?: (opts: { prompt: string; exerciseId?: string }) => void;
  /** Opens Treise coach in Workout context (optionally scoped to an exercise or prompt). */
  onOpenCoach?: (opts?: { exerciseId?: string; prompt?: string }) => void;
  /** Directly executes and persists an accepted adaptation suggestion across the entire product. */
  onAcceptIntervention?: (intervention: CoachIntervention) => void;
  /** Dismisses an adaptation suggestion and persists dismissal across the entire product. */
  onDismissIntervention?: (intervention: CoachIntervention) => void;
  /** Saves inline edits to a completed past workout. */
  onUpdatePastWorkout?: (updated: WorkoutSession) => void;
  /** Deletes a completed past workout from history. */
  onDeletePastWorkout?: (workoutId: string) => void;
}

/** Primary muscles each split day trains, used to suggest a recovered alternative. */
const SPLIT_TARGET_MUSCLES: Record<SplitDayType, MuscleGroup[]> = {
  Push: ['Chest', 'Shoulders', 'Triceps', 'Side Delts'],
  Pull: ['Back', 'Rear Delts', 'Biceps'],
  Legs: ['Quads', 'Hamstrings', 'Glutes', 'Calves'],
  Upper: ['Chest', 'Back', 'Side Delts', 'Biceps'],
};


export const TrainTab: React.FC<TrainTabProps> = ({
  onFocusChange,
  trainingPlan,
  activities = [],
  knowledgeGraph: knowledgeGraphProp,
  activeWorkout,
  workouts,
  readiness,
  latestBiometrics,
  biometrics = [],
  bodyweightEmaKg,
  profile,
  exerciseCatalog,
  onUpdateWorkout,
  onSetCompleted,
  onFinishWorkout,
  onCloseFinish,
  resting = false,
  restNextSetId,
  onShiftWorkout,
  onSwitchLocation,
  onOpenProgram,
  onSwitchSplitDay,
  onLaunchWorkoutNumber,
  onUpdateProfile,
  onOpenCoachIntervention,
  onOpenCoach,
  onAcceptIntervention,
  onDismissIntervention,
  onUpdatePastWorkout,
  onDeletePastWorkout,
  onAddCustomExercise,
}) => {
  const units = useUnits();
  const [detailExerciseId, setDetailExerciseId] = useState<string | null>(null);
  const [swappingExercise, setSwappingExercise] = useState<ExerciseSession | null>(null);
  const [plateCalcWeight, setPlateCalcWeight] = useState<number | null>(null);
  const [workoutFinish, setWorkoutFinish] = useState<WorkoutFinish | null>(null);
  const [previewPastWorkout, setPreviewPastWorkout] = useState<WorkoutSession | null>(null);
  const [showWorkoutDisplayModal, setShowWorkoutDisplayModal] = useState(false);
  const [showAddExerciseModal, setShowAddExerciseModal] = useState(false);
  const [ownExerciseName, setOwnExerciseName] = useState<string | null>(null);
  const [addExerciseQuery, setAddExerciseQuery] = useState('');
  const pendingRecalRef = useRef<{
    exerciseSessionId: string;
    recalibrationStatus?: string;
    leverageUpgradeNudge?: LeverageUpgradeNudge;
  } | null>(null);
  const [whoopStrainSummary, setWhoopStrainSummary] = useState<WhoopWorkoutStrainSummary | null>(null);
  const [isSyncingWhoopStrain, setIsSyncingWhoopStrain] = useState(false);
  const [selectedStripDate, setSelectedStripDate] = useState<string | null>(null);

  const workoutDisplay = useMemo(
    () => resolveWorkoutDisplaySettings(profile.workoutDisplay),
    [profile.workoutDisplay]
  );
  const showRir = resolveRirTrackingEnabled(profile);
  const activeLocationForInventory = activeWorkout.location || profile.activeLocation || 'gym';
  const activeInventory = useMemo(
    () => getActiveEquipmentInventory(profile, activeLocationForInventory),
    [profile, activeLocationForInventory]
  );
  const activeDisplayCount = [
    workoutDisplay.showProgramCard,
    workoutDisplay.showSessionCard,
    workoutDisplay.showExerciseSummaries,
    workoutDisplay.showExerciseCharts,
    showRir,
  ].filter(Boolean).length;
  const defaultRirForExperience = (profile.experienceLevel ?? 'intermediate') !== 'new';
  const isDefaultWorkoutDisplay =
    workoutDisplay.showProgramCard === DEFAULT_WORKOUT_DISPLAY_SETTINGS.showProgramCard &&
    workoutDisplay.showSessionCard === DEFAULT_WORKOUT_DISPLAY_SETTINGS.showSessionCard &&
    workoutDisplay.showExerciseSummaries === DEFAULT_WORKOUT_DISPLAY_SETTINGS.showExerciseSummaries &&
    workoutDisplay.showExerciseCharts === DEFAULT_WORKOUT_DISPLAY_SETTINGS.showExerciseCharts &&
    showRir === defaultRirForExperience;

  const handleToggleWorkoutDisplay = (key: keyof WorkoutDisplaySettings) => {
    const currentValue = key === 'showRirTracking' ? showRir : Boolean(workoutDisplay[key]);
    const nextValue = !currentValue;
    trackMetric('workout.display_customized', 1, {
      toggle_key: key,
      enabled: String(nextValue),
    });
    const next: WorkoutDisplaySettings = {
      ...workoutDisplay,
      [key]: nextValue,
    };
    onUpdateProfile?.({ workoutDisplay: next });
  };

  const handleSaveEquipmentInventory = (nextInv: EquipmentInventory) => {
    const targetLoc: 'gym' | 'home' = activeLocationForInventory === 'home' ? 'home' : 'gym';
    onUpdateProfile?.({
      equipmentInventories: {
        ...(profile.equipmentInventories ?? {}),
        [targetLoc]: nextInv,
      },
    });
  };

  const handleResetWorkoutDisplay = () => {
    // Resets the Workout page only; a hidden smart scale or tape card stays hidden.
    const { showScaleCard, showTapeCard } = profile.workoutDisplay ?? {};
    const kept = {
      ...(showScaleCard === false ? { showScaleCard } : {}),
      ...(showTapeCard === false ? { showTapeCard } : {}),
    };
    onUpdateProfile?.({ workoutDisplay: Object.keys(kept).length ? kept : undefined });
  };

  const exMap = new Map(exerciseCatalog.map((e) => [e.id, e]));

  const handleApplyLeverageUpgrade = (exerciseSessionId: string, nudge: LeverageUpgradeNudge) => {
    const nextExercises = activeWorkoutRef.current.exercises.map((ex) => {
      if (ex.id !== exerciseSessionId) return ex;
      const suggestedDef = nudge.suggestedExerciseId ? exMap.get(nudge.suggestedExerciseId) : undefined;
      return {
        ...ex,
        ...(suggestedDef ? { name: suggestedDef.name } : {}),
        setupLabel: nudge.suggestedSetupLabel,
        tempo: suggestedDef ? ex.tempo : '3210',
        sets: ex.sets.map((s) =>
          s.completed || !isWorkingSet(s)
            ? s
            : {
                ...s,
                setupLabel: nudge.suggestedSetupLabel,
                tempo: suggestedDef ? s.tempo : '3210',
              }
        ),
      };
    });
    onUpdateWorkout({ ...activeWorkoutRef.current, exercises: nextExercises }, 'log_workout_set');
  };

  const handleUpdateSet = (exerciseId: string, setId: string, updated: Partial<WorkoutSet>) => {
    // The same function the coach's log_workout_set action uses, so a tick and a typed set behave alike.
    const result = recordSetUpdate({
      workout: activeWorkout,
      exerciseSessionId: exerciseId,
      setId,
      updated,
      profile,
      exerciseCatalog,
      bodyweightEmaKg,
      unit: units.unit,
    });
    if (result.recalibration) pendingRecalRef.current = result.recalibration;
    if (result.progressionStates) onUpdateProfile?.({ exerciseProgressionStates: result.progressionStates });
    onUpdateWorkout(result.workout, 'log_workout_set');
  };

  const handleUpdateExerciseNotes = (exerciseId: string, athleteNotes: string) => {
    const nextExercises = activeWorkout.exercises.map((ex) =>
      ex.id === exerciseId ? { ...ex, athleteNotes } : ex
    );
    onUpdateWorkout({ ...activeWorkout, exercises: nextExercises }, 'update_exercise_note');
  };

  const resolveNewExerciseFallbackWeight = (def: ExerciseDefinition): number | undefined => {
    const isPureBw = def.equipment === 'bodyweight' && !def.isWeightedCalisthenic;
    if (isPureBw) return 0;
    const seedEx = newExerciseSession(def);
    return (
      startingWeightForNewExercise(activeWorkout, seedEx, {
        history: workouts,
        bodyweightKg: bodyweightEmaKg,
        readinessState: readiness.state,
        gender: profile.gender,
        experienceLevel: profile.experienceLevel,
        unit: units.unit,
      }) ?? undefined
    );
  };

  const handleAddExerciseToSession = (def: ExerciseDefinition) => {
    const prepared = prepareAddedExercise(activeWorkout, newExerciseSession(def), {
      history: workouts,
      bodyweightKg: bodyweightEmaKg,
      readinessState: readiness.state,
      gender: profile.gender,
      experienceLevel: profile.experienceLevel,
      unit: units.unit,
    });
    onUpdateWorkout(addExerciseToWorkout(activeWorkout, prepared), 'modify_workout_exercises');
    trackMetric('workout.exercise_added', 1, {
      program_type: profile.programType,
      equipment: def.equipment,
    });
    setShowAddExerciseModal(false);
    setAddExerciseQuery('');
  };

  const handleConfirmSwap = (
    newDef: ExerciseDefinition,
    convertedWeightKg: number,
    explicitPrescription?: SwapPrescription,
    scope: ExerciseSwapScope = 'today'
  ) => {
    if (!swappingExercise) return;
    // The one swap action (sessionPreparation.ts), shared with the AI Coach's swap tool.
    const swapped = swapExerciseInWorkout({
      workout: activeWorkout,
      exerciseSessionId: swappingExercise.id,
      newDef,
      workouts,
      exerciseCatalog,
      profile,
      readinessState: readiness.state,
      bodyweightEmaKg,
      unit: units.unit,
      scope,
      activeInventory,
      planId: trainingPlan?.id ?? getSessionPlanId(activeWorkout) ?? 'default',
      explicitPrescription,
      fallbackTargetWeightKg: convertedWeightKg > 0 ? convertedWeightKg : resolveNewExerciseFallbackWeight(newDef),
    });
    if (!swapped) return;
    const { continuity, rx } = swapped;
    const nextExercises = swapped.workout.exercises;

    onUpdateWorkout({ ...activeWorkout, exercises: nextExercises }, 'swap_exercise');
    trackMetric('workout.exercise_swapped', 1, {
      program_type: profile.programType,
      goal_phase: profile.goalPhase,
      location: activeWorkout.location || profile.activeLocation || 'gym',
      scope,
      calibration: continuity.prescription.calibrationSource || 'STANDARD',
      source: 'swap_modal',
      from_family: getMovementVectorId(swappingExercise),
      to_family: getMovementVectorId(newDef),
      // Swapping an exercise that was itself a swap today suggests the first choice didn't fit.
      is_reswap: String(Boolean(swappingExercise.anchorExerciseId && swappingExercise.anchorExerciseId !== swappingExercise.exerciseId)),
    });

    if (scope === 'permanent' && onUpdateProfile) {
      const targetPlanId = trainingPlan?.id ?? getSessionPlanId(activeWorkout) ?? 'starter_6wk';
      const newOverride: ProgramExerciseOverride = {
        id: `ov-swap-${swappingExercise.exerciseId}-${newDef.id}-${Date.now()}`,
        planId: targetPlanId,
        kind: 'swap_exercise',
        targetExerciseId: swappingExercise.exerciseId,
        targetExerciseName: swappingExercise.name,
        replacementExerciseId: newDef.id,
        replacementExerciseName: newDef.name,
        replacementPillar: newDef.pillar,
        replacementEquipment: newDef.equipment,
        replacementRepRange: [rx.minReps, rx.maxReps],
        ...(rx.isTimed ? { replacementIsTimed: true, replacementDurationSeconds: rx.targetDurationSeconds || 45 } : {}),
        reason: 'permanent gym-floor swap',
        createdAt: new Date().toISOString(),
      };
      const prevOverrides = (profile.programOverrides ?? []).filter(
        (ov) =>
          !(
            ov.planId === targetPlanId &&
            ov.kind === 'swap_exercise' &&
            ov.targetExerciseId === swappingExercise.exerciseId
          )
      );
      onUpdateProfile({ programOverrides: [...prevOverrides, newOverride] });
    }

    setSwappingExercise(null);
  };

  const totalSets = activeWorkout.exercises.reduce((acc, ex) => acc + ex.sets.length, 0);
  const completedSets = activeWorkout.exercises.reduce(
    (acc, ex) => acc + ex.sets.filter((s) => s.completed).length,
    0
  );

  const bwForTonnage = biometrics.some((b) => (b.bodyweightKg || 0) > 0) ? bodyweightEmaKg : 0;
  const liveTonnageKg = Math.round(calculateSessionTonnage(activeWorkout, bwForTonnage).tonnageKg);

  // The set to do next, circled in the rest timer's blue so the two read together.
  const nextSetId = nextSetToDo(activeWorkout, restNextSetId);

  // Prescriptions look only at past sessions; sets ticked today must not change the target or PREV.
  const exercisePrescriptions = activeWorkout.exercises.map((ex) => {
    const prescription = prescribeDoubleProgression(
      { ...ex, sets: ex.sets.map((st) => ({ ...st, completed: false })) },
      readiness.state,
      workouts,
      bodyweightEmaKg,
      profile.goalPhase,
      units.unit
    );
    return { ex, prescription };
  });

  const mesoWeek = profile.mesocycleWeek || 1;

  const activeWorkoutRef = useRef(activeWorkout);
  activeWorkoutRef.current = activeWorkout;
  /** The workout just finished: its sets date the watch readings while the finish screen is open. */
  const finishedWorkoutRef = useRef<WorkoutSession | null>(null);
  const whoopConfigured = isWhoopConfigured(profile);

  const syncWhoopWorkoutTelemetry = useCallback(() => {
    if (!profile.whoopAccessToken) return;
    setIsSyncingWhoopStrain(true);
    const setTimes = (finishedWorkoutRef.current ?? activeWorkoutRef.current).exercises
      .flatMap((ex) => ex.sets)
      .filter((st) => st.completed && st.completedAt)
      .map((st) => new Date(st.completedAt as string).getTime())
      .filter((t) => !Number.isNaN(t));
    const end = new Date().toISOString();
    const start = new Date(setTimes.length > 0 ? Math.min(...setTimes) : Date.now() - 60 * 60 * 1000).toISOString();
    fetchWhoopWorkoutStrain(profile.whoopAccessToken, profile.whoopRefreshToken, { start, end })
      .then((summary) => {
        setWhoopStrainSummary(summary);
      })
      .catch((err) => {
        console.warn('Could not auto-fetch live Whoop workout strain:', err);
      })
      .finally(() => {
        setIsSyncingWhoopStrain(false);
      });
  }, [profile.whoopAccessToken, profile.whoopRefreshToken]);

  const handleFinishWorkoutClick = () => {
    triggerHaptic('success');
    setWhoopStrainSummary(null);
    finishedWorkoutRef.current = activeWorkout;
    // Built from the workout as logged, before it is saved and the next one takes its place.
    setWorkoutFinish(
      buildWorkoutFinish({
        profile,
        workouts,
        finished: activeWorkout,
        activities,
        biometrics,
        exerciseCatalog,
        bodyweightKg: biometrics.some((b) => (b.bodyweightKg || 0) > 0) ? bodyweightEmaKg : undefined,
        formatWeight: (kg) => units.formatPrecise(kg),
      })
    );
    onFinishWorkout();

    if (whoopConfigured && profile.whoopAccessToken) {
      syncWhoopWorkoutTelemetry();
    }
  };

  const handleCloseSummary = () => {
    setWorkoutFinish(null);
    const syncedTelemetry = whoopStrainSummary || undefined;
    setWhoopStrainSummary(null);
    onCloseFinish?.(syncedTelemetry);
  };

  // Week name and rule from the shared training block (engine/periodization.ts).
  const phaseMeta = blockWeek(mesoWeek);
  const recentCompletedWorkouts = workouts
    .filter((w) => w.completed)
    .sort((a, b) => getWorkoutCompletedAt(b) - getWorkoutCompletedAt(a))
    .slice(0, 4);
  const currentLoc = activeWorkout.location || profile.activeLocation || 'gym';

  // Unified advisory recovery status (combines local muscle recovery with systemic Amber Shield 1.2x multiplier).
  // Never hides today's queued workout behind a blocking rest card; only shows today's finished summary
  // after the athlete already completed a workout today.
  const recoveryGate = evaluateSessionRecovery(activeWorkout, workouts, exerciseCatalog, Date.now(), readiness.state);
  const showTrainedTodaySummary =
    recoveryGate.trainedToday && completedSets === 0 && !activeWorkout.recoveryOverride;
  const set1Confirmation = evaluateSet1RirConfirmation(activeWorkout);
  // "Train anyway" settles local recovery for this workout; low recovery across the body is still worth saying.
  const hasRecoveryAdvisory =
    !recoveryGate.trainedToday &&
    ((!recoveryGate.isReady && !activeWorkout.recoveryOverride) || readiness.state === 'Amber Shield');
  const handleModulateSession = () => {
    trackMetric('recovery.modulation_applied', 1, {
      action: 'lighter_load',
      readiness: readiness.state,
    });
    onUpdateWorkout(applyRecoveryModulation(activeWorkout, profile.weightUnit || 'kg'), 'lighter_day');
  };
  const handleRestoreModulation = () => {
    trackMetric('recovery.modulation_applied', 1, {
      action: 'restore',
      readiness: readiness.state,
    });
    onUpdateWorkout(clearRecoveryModulation(activeWorkout), 'planned_weights');
  };
  const recoveredAlternative: SplitDayType | null = (() => {
    if (!onSwitchSplitDay || recoveryGate.trainedToday) return null;
    const recovery = computeMuscleRecovery(workouts, exerciseCatalog, Date.now(), readiness.state);
    const options = getSplitDaysForProgram(profile.programType).map((o) => o.id);
    return (
      options.find(
        (split) =>
          split !== activeWorkout.splitDay &&
          SPLIT_TARGET_MUSCLES[split].every((m) => {
            const r = recovery[m];
            return !r || r.recoveryPct >= READY_THRESHOLD * 100;
          })
      ) || null
    );
  })();
  // On a plan: the next workout this plan week whose muscles have recovered by tonight, to do first instead
  // (recoveryClashOn, the same check as the week strip). Only before a set is logged.
  const recoveredPlanSwap = (() => {
    if (!onLaunchWorkoutNumber || recoveryGate.trainedToday || recoveryGate.isReady || completedSets > 0) return undefined;
    if (getSessionPlanId(activeWorkout) !== trainingPlan.id) return undefined;
    const overview = buildPlanOverview(workouts, trainingPlan, activities, profile.planCycleStarts, profile.planStartWorkouts);
    const alternatives = doFirstWorkoutNumbers(trainingPlan, overview).map((n) => generatePlanWorkout(trainingPlan, n));
    return recoveryClashOn({
      session: activeWorkout,
      date: localDateString(),
      before: workouts.filter((w) => w.completed),
      exerciseCatalog,
      plan: trainingPlan,
      alternatives,
    })?.swap;
  })();
  // After today's workout: its summary and each exercise done, from the saved session (the same
  // data and words as the finish screen).
  const todayFinished = useMemo(() => {
    if (!showTrainedTodaySummary) return null;
    const finished = workouts
      .filter((w) => w.completed)
      .sort((x, y) => getWorkoutCompletedAt(x) - getWorkoutCompletedAt(y))
      .pop();
    if (!finished) return null;
    const hasWeighIn = biometrics.some((b) => (b.bodyweightKg || 0) > 0);
    const finish = buildWorkoutFinish({
      profile,
      workouts,
      finished,
      activities,
      biometrics,
      exerciseCatalog,
      bodyweightKg: hasWeighIn ? bodyweightEmaKg : undefined,
      formatWeight: (kg) => units.formatPrecise(kg),
    });
    if (!finish) return null;
    return {
      workout: finished,
      finish,
      exercises: buildCompletedExerciseSummaries({
        finished,
        workouts,
        bodyweightKg: hasWeighIn ? bodyweightEmaKg : 0,
        biometrics,
        formatWeight: (kg) => units.formatPrecise(kg),
      }),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showTrainedTodaySummary, workouts, biometrics, exerciseCatalog, profile, activities, bodyweightEmaKg, units.unit]);
  const sessionReport = todayFinished?.finish.report ?? null;

  // 6-Week plan sessions show their own week and phase.
  const planWorkoutNumber =
    getSessionPlanId(activeWorkout) === trainingPlan.id ? activeWorkout.programWorkoutNumber : undefined;
  const planWeek = planWorkoutNumber ? Math.ceil(planWorkoutNumber / trainingPlan.workoutsPerWeek) : undefined;
  // The week's phase, described the same way as on the Program page (calibration for a new lifter's week 1).
  const planWeekInfo = planWeek ? describePlanWeek(trainingPlan, planWeek, activeWorkout.blockPhase === 'calibration', profile.goalPhase) : undefined;

  const homeGearDetail =
    profile.homeEquipment && profile.homeEquipment.length > 0
      ? profile.homeEquipment.map(homeEquipmentLabel).join(', ')
      : 'Configured in Settings';

  const LOCATION_CONFIG: Array<{ id: TrainingLocation; label: string; detail: string }> = TRAINING_LOCATION_OPTIONS.map((o) =>
    o.id === 'home' ? { ...o, detail: homeGearDetail } : o
  );

  // Program card: plan phase and position, or the mesocycle week for standard splits.
  // The count in the workout card and sticky header tracks the sets in this workout.
  const planTemplate = planWorkoutNumber ? trainingPlan.templates.find((t) => t.workoutNumber === planWorkoutNumber) : undefined;
  const sessionSetsTotal = todayFinished
    ? todayFinished.workout.exercises.reduce((acc, ex) => acc + ex.sets.length, 0)
    : totalSets;
  const sessionSetsCurrent = todayFinished
    ? todayFinished.workout.exercises.reduce((acc, ex) => acc + ex.sets.filter((s) => s.completed).length, 0)
    : completedSets;
  // After an explicit rest day, an unfinished session is queued as next rather than today's.
  const isNextSession = !todayFinished && activeWorkout.date > localDateString();
  const rawSessionName = todayFinished
    ? getSessionPlanId(todayFinished.workout) === trainingPlan.id
      ? planWorkoutLabel(todayFinished.workout.name)
      : todayFinished.workout.name.split(' — ')[0]
    : planWorkoutNumber
      ? planTemplate
        ? planWorkoutLabel(planTemplate.title)
        : activeWorkout.name
      : activeWorkout.name.split(' — ')[0];
  const sessionLabel = isNextSession ? `Next: ${rawSessionName}` : rawSessionName;
  const programCard = planWorkoutNumber
    ? {
        title: `Week ${planWeek}: ${planWeekInfo?.job ?? planWeekInfo?.label ?? ''}`,
        description: planWeekInfo?.weekLine ?? '',
        sessionLabel,
        current: sessionSetsCurrent,
        total: sessionSetsTotal,
      }
    : {
        title: `Week ${mesoWeek}: ${phaseMeta.name}`,
        description: blockWeekLine(mesoWeek, profile.goalPhase, activeWorkout.blockPhase === 'calibration'),
        sessionLabel,
        current: sessionSetsCurrent,
        total: sessionSetsTotal,
      };
  // Title: the workout the page is about. Caption: where it sits in the plan.
  const planTotalWeeks = Math.max(1, ...trainingPlan.templates.map((t) => t.week));

  const stripDays = useMemo(
    () =>
      workoutWeekFor({ profile, workouts, activeWorkout, plan: trainingPlan, exerciseCatalog }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [workouts, activeWorkout.id, activeWorkout.date, activeWorkout.programWorkoutNumber, profile.programType, trainingPlan, exerciseCatalog, profile.habitAnchor, profile.weekDayChanges, profile.planCycleStarts, profile.planStartWorkouts]
  );

  // Exercise overviews: personal notes written from the athlete's knowledge graph (engine-memoized).
  const savedWeeklyVolume = useMemo(
    () => calculateWeeklyMuscleVolume(workouts, exerciseCatalog),
    [workouts, exerciseCatalog]
  );
  const knowledgeGraph = useMemo(
    () =>
      knowledgeGraphFor(knowledgeGraphProp, workouts, biometrics, exerciseCatalog, profile, savedWeeklyVolume, activities),
    [knowledgeGraphProp, workouts, biometrics, exerciseCatalog, profile, savedWeeklyVolume, activities]
  );
  const programLabel = planWorkoutNumber
    ? `week ${planWeek} of ${planTotalWeeks} (${planWeekInfo?.job ?? planWeekInfo?.label ?? ''})`
    : `week ${mesoWeek} of 6 (${phaseMeta.name})`;
  const hasWeighIn = biometrics.some((b) => (b.bodyweightKg || 0) > 0);
  const measuredBodyweightKg = hasWeighIn ? bodyweightEmaKg : 0;

  const exerciseNotes = useMemo(
    () =>
      activeWorkout.exercises.map((ex) => {
        const def = exMap.get(ex.exerciseId);
        const muscleLabel = def ? MUSCLE_FRIENDLY_NAMES[def.primaryMuscle] : undefined;
        return buildExerciseNoteFacts({
          exercise: ex,
          insight: buildExerciseInsight(ex, workouts, readiness.state, measuredBodyweightKg, 12, (kg) => units.formatPrecise(kg), biometrics, muscleLabel, profile.goalPhase),
          workouts,
          readinessState: readiness.state,
          knowledgeGraph,
          primaryMuscle: def?.primaryMuscle,
          muscleLabel,
          programLabel,
          goalPhase: profile.goalPhase,
          formatWeight: (kg) => units.formatPrecise(kg),
        });
      }),
    // Facts use planned targets and history only, so ticking sets doesn't rewrite the notes. A new target
    // (a change of unit, a lighter day) does: the line under the name always says the table's numbers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeWorkout.id, activeWorkout.exercises.map((e) => `${e.id}:${e.exerciseId}:${e.sets.map((s) => `${s.targetWeightKg}x${s.targetReps}`).join(',')}`).join('|'), workouts, readiness.state, knowledgeGraph, programLabel, profile.goalPhase, units.unit, measuredBodyweightKg, biometrics]
  );
  const [generatedNotes, setGeneratedNotes] = useState<Record<string, string>>({});
  const noteKeys = exerciseNotes.map((n) => n.key).join('|');
  useEffect(() => {
    if (showTrainedTodaySummary) return;
    let cancelled = false;
    const cached: Record<string, string> = {};
    for (const n of exerciseNotes) {
      const hit = acceptExerciseNote(getCachedExerciseNote(n.key) ?? null, n);
      if (hit) cached[n.key] = hit;
    }
    setGeneratedNotes(cached);
    const timer = setTimeout(() => {
      (async () => {
        // Economical AI budget: per-exercise card rewrites run automatically only on free local
        // on-device models (Gemini Nano). Over the cloud proxy, deterministic 2-line exercise briefs
        // already carry exact kg/lb history & stimulus without firing 6-8 background API calls per workout.
        if (cancelled || (await getActiveModelTier()) !== 'local') return;
        // One at a time, top to bottom: the model answers one request at a time.
        // First-time exercises (hasHistory === false) already have an exact 2-line baseline fallback.
        for (const n of exerciseNotes) {
          if (cancelled) return;
          if (cached[n.key] || !n.hasHistory) continue;
          const note = await generateExerciseNote(n);
          if (cancelled || !note) continue;
          cacheExerciseNote(n.key, note);
          setGeneratedNotes((prev) => ({ ...prev, [n.key]: note }));
        }
        // Any failure leaves the fact-based summaries in place.
      })().catch(() => undefined);
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noteKeys, showTrainedTodaySummary]);

  // Page background: canvas top tint fading to canvas base exactly where the first workout card starts.
  const cardsTopRef = useRef<HTMLDivElement>(null);
  const exercisesTopRef = useRef<HTMLDivElement>(null);
  const sessionBlockRef = useRef<HTMLDivElement>(null);
  const stickyHeaderRef = useRef<HTMLDivElement>(null);
  const stickyMeasureRef = useRef<HTMLDivElement>(null);
  const [sessionDocked, setSessionDocked] = useState(false);

  useEffect(() => {
    const MORPH_PX = 32;
    const update = () => {
      const sessionEl = sessionBlockRef.current;
      const stickyEl = stickyHeaderRef.current;
      const measureEl = stickyMeasureRef.current;
      if (!sessionEl || !stickyEl || !measureEl) {
        setSessionDocked(false);
        return;
      }
      // Read both rects before writing styles so the hand-off locks to the exact top pixel of the session row.
      const dockOffset = measureEl.getBoundingClientRect().top - sessionEl.getBoundingClientRect().top;
      const isDocked = dockOffset >= 0;
      const t = isDocked ? Math.min(1, dockOffset / MORPH_PX) : 0;

      stickyEl.style.setProperty('--dock-active', isDocked ? '1' : '0');
      stickyEl.style.setProperty('--dock-pe', isDocked ? 'auto' : 'none');
      stickyEl.style.setProperty('--dock-t', t.toFixed(4));
      sessionEl.style.opacity = isDocked ? '0' : '1';
      setSessionDocked((prev) => (prev === isDocked ? prev : isDocked));
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [todayFinished, workoutDisplay.showProgramCard, workoutDisplay.showSessionCard]);

  const workoutMenuItems: OverflowMenuItem[] = [
    ...LOCATION_CONFIG.map((loc, idx) => ({
      id: `loc-${loc.id}`,
      label: loc.label,
      detail: loc.detail,
      role: 'menuitemradio' as const,
      checked: currentLoc === loc.id,
      sectionLabel: idx === 0 ? 'Location' : undefined,
      onSelect: () => {
        if (onSwitchLocation && loc.id !== currentLoc) {
          triggerHaptic('medium');
          onSwitchLocation(loc.id);
        }
      },
    })),
    ...(!todayFinished
      ? [
          {
            id: 'add-exercise',
            label: 'Add exercise',
            icon: <Plus className="w-4 h-4 stroke-[2]" aria-hidden="true" />,
            sectionBorderTop: true,
            onSelect: () => {
              triggerHaptic('light');
              setAddExerciseQuery('');
              setShowAddExerciseModal(true);
            },
          },
        ]
      : []),
    {
      id: 'customize-workout',
      label: 'Customize workout page',
      trailing: `${activeDisplayCount}/7`,
      icon: <SlidersHorizontal className="w-4 h-4 stroke-[2]" aria-hidden="true" />,
      sectionBorderTop: Boolean(todayFinished),
      onSelect: () => {
        triggerHaptic('light');
        setShowWorkoutDisplayModal(true);
      },
    },
    // A logged rest day is undone here (H1-19): the page itself is the one rest day view, with no card of its own.
    activeWorkout.date > localDateString() && completedSets === 0
      ? {
          id: 'train-today-instead',
          label: 'Train today instead',
          icon: <Calendar className="w-4 h-4 stroke-[2]" aria-hidden="true" />,
          onSelect: () => {
            triggerHaptic('light');
            onUpdateWorkout({ ...activeWorkout, date: localDateString() }, 'start_workout');
          },
        }
      : {
          id: 'log-rest-day',
          label: 'Log rest day',
          icon: <Calendar className="w-4 h-4 stroke-[2]" aria-hidden="true" />,
          onSelect: () => {
            triggerHaptic('medium');
            onShiftWorkout();
          },
        },
    ...(recentCompletedWorkouts.length > 0
      ? [
          {
            id: 'last-workout',
            label: 'Last workout',
            icon: <History className="w-4 h-4 stroke-[2]" aria-hidden="true" />,
            onSelect: () => {
              setPreviewPastWorkout(recentCompletedWorkouts[0]);
            },
          },
        ]
      : []),
  ];

  const todayDateStr = localDateString();
  // Not a training day, and the week's workouts left don't fit the days left (H1-19): offer today, this week only.
  // Calm when the week fits: the strip already shows the next training day. Until the athlete accepts, today stays a rest
  // day: the workout shows once today is a training day.
  const trainingDayList = trainingDaysOf(profile.habitAnchor);
  const weekChanges = weekChangesFor(profile.weekDayChanges, todayDateStr);
  // The week needs today (whether or not the suggestion was dismissed); the suggestion shows until it is dismissed.
  const weekShort = useMemo(() => {
    if (trainingDayList.length === 0 || !trainingPlan) return undefined;
    const overview = buildPlanOverview(workouts, trainingPlan, activities, profile.planCycleStarts, profile.planStartWorkouts);
    const weeks = buildPlanWeeks(trainingPlan, overview);
    const week = weeks.find((w) => w.week === overview.activeWeek) ?? weeks.find((w) => w.status === 'current');
    const forecast = week ? forecastPlanWeek({ week, plan: trainingPlan, profile, exerciseCatalog, todayStr: todayDateStr, firstWorkoutNumber: activeWorkout.programWorkoutNumber }) : undefined;
    return forecast && !forecast.onTrack ? forecast : undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trainingDayList.join(","), weekChanges, todayDateStr, workouts, trainingPlan, activities, profile.planCycleStarts, profile.planStartWorkouts, exerciseCatalog, activeWorkout.programWorkoutNumber]);
  // The week forecast's one day-to-add option, the same one Program shows (never a suggestion of the Workout tab's own).
  const weekAddDay = weekShort?.options.find((o) => o.kind === 'add_day');
  const weekNeedsToday =
    weekAddDay?.days?.includes(weekdayOf(todayDateStr)) && !isTrainingDate(todayDateStr, trainingDayList, weekChanges) ? weekAddDay : undefined;
  const offerToday = weekChanges?.dismissed ? undefined : weekNeedsToday;
  const isRestDayToday = activeWorkout.date > todayDateStr && completedSets === 0;
  // A day off the week needs: today stays a rest day, with its workout hidden, until the athlete accepts the "Train …
  // today" suggestion; dismissing it keeps the rest day.
  const restUntilAccepted = Boolean(weekNeedsToday) && Boolean(onUpdateProfile) && !todayFinished && completedSets === 0;
  // Recovery is advisory, never blocking: a logged rest day, or a day off not taken up, hides today's exercises.
  const isNonTrainingToday = !todayFinished && (isRestDayToday || restUntilAccepted);
  const rawInspectedDay = selectedStripDate ? stripDays.find((d) => d.date === selectedStripDate) ?? null : null;
  const inspectedLiftingWorkout = useMemo(() => {
    if (!rawInspectedDay || rawInspectedDay.date > todayDateStr) return null;
    return (
      workouts
        .filter((w) => w.completed && localDateString(new Date(getWorkoutCompletedAt(w))) === rawInspectedDay.date)
        .sort((x, y) => getWorkoutCompletedAt(x) - getWorkoutCompletedAt(y))
        .pop() ?? null
    );
  }, [rawInspectedDay, todayDateStr, workouts]);
  // Every day on the week strip opens (H1-19): today, a done workout, a planned workout, or a rest day with the
  // workout it could take. Past rest days (even with Health Connect steps/walks) never open as historical workouts.
  const inspectedDay = rawInspectedDay;
  const isPastInspected = Boolean(inspectedDay && inspectedDay.date < todayDateStr && inspectedLiftingWorkout);
  const isFutureInspected = Boolean(inspectedDay && inspectedDay.date > todayDateStr);
  const isNonTrainingView = inspectedDay
    ? inspectedDay.isToday
      ? isNonTrainingToday
      : isFutureInspected
      ? true
      : !inspectedLiftingWorkout
    : isNonTrainingToday;
  const showActiveExercises = !isNonTrainingView && (!inspectedDay || inspectedDay.isToday) && !todayFinished;

  // Focus mode: logging the first set opens it (there is no Start button).
  // Workout time still runs from the first logged set, so an idle start never counts as training.
  const [focusStarted, setFocusStarted] = useState(false);
  const canFocus = showActiveExercises && !isNextSession && !isRestDayToday;
  const inFocus = canFocus && focusStarted;

  const todayWeekday = weekdayOf(todayDateStr);
  const restLines = useMemo(
    () => restDayLines(workouts, exerciseCatalog, Date.now(), readiness.state),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [workouts, exerciseCatalog, readiness.state, todayDateStr]
  );
  const showOfferToday = Boolean(offerToday) && Boolean(onUpdateProfile) && !inFocus && !inspectedDay && !todayFinished && completedSets === 0;
  const inspectedRestDay = inspectedDay && !inspectedDay.isToday && inspectedDay.status === 'rest' ? inspectedDay : null;
  // A rest day ahead this week that the week needs (H1-19): the same suggestion as on the Program page, in place of the
  // rest day view, until accepted or dismissed.
  const addDayOption = !weekChanges?.dismissed ? weekAddDay : undefined;
  const offerRestDay =
    inspectedRestDay && onUpdateProfile && addDayOption?.days && inspectedRestDay.date > todayDateStr && weekStart(inspectedRestDay.date) === weekStart(todayDateStr) && addDayOption.days.includes(weekdayOf(inspectedRestDay.date))
      ? addDayOption
      : undefined;
  const restView: [string, string] | null = offerRestDay
    ? null
    : inspectedRestDay
    ? inspectedRestDay.restLines ?? null
    : isNonTrainingToday && !inspectedDay && !showOfferToday
    ? restLines
    : null;
  const prevCompletedSetsRef = useRef(completedSets);
  useEffect(() => {
    if (prevCompletedSetsRef.current === 0 && completedSets > 0) setFocusStarted(true);
    prevCompletedSetsRef.current = completedSets;
  }, [completedSets]);
  useEffect(() => {
    onFocusChange?.(inFocus);
    if (!inFocus || typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;
    let lock: { release: () => Promise<void> } | undefined;
    (navigator as Navigator & { wakeLock: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock
      .request('screen')
      .then((l) => { lock = l; })
      .catch(() => undefined);
    return () => { void lock?.release(); };
  }, [inFocus, onFocusChange]);
  useEffect(() => () => onFocusChange?.(false), [onFocusChange]);

  const formatDayShort = (date: string) => formatShortDate(date);
  // Each exercise's estimated max, from the same personal bests Progress lists (one source per number).
  const plannedE1rmById = useMemo(
    () => new Map(buildPersonalBests(workouts, bwForTonnage, biometrics).map((b) => [b.exerciseId, b.e1rmKg])),
    [workouts, bwForTonnage, biometrics]
  );
  const plannedE1rmKg = (exerciseId: string) => plannedE1rmById.get(exerciseId);

  return (
    <div className="wk -mx-4 px-4 pb-28">
      <PageTopGradient
        markerRef={exercisesTopRef}
        fallbackRef={cardsTopRef}
        observeRef={cardsTopRef}
        deps={[hasRecoveryAdvisory, sessionReport, isNonTrainingView]}
      />
      {workoutDisplay.showSessionCard && !isNonTrainingView && !isPastInspected && (
        <StickySessionHeader
          sessionLabel={programCard.sessionLabel}
          current={programCard.current}
          total={programCard.total}
          docked={sessionDocked}
          headerRef={stickyHeaderRef}
          measureRef={stickyMeasureRef}
        />
      )}
      <WorkoutPageHeader
        title={(isNonTrainingToday && !inspectedDay) || inspectedRestDay ? 'Rest day' : formatSentenceCase(rawSessionName)}
        days={inFocus ? [] : stripDays}
        selectedDate={inspectedDay?.date ?? null}
        onSelectDay={(day) => {
          if (day.isToday) {
            setSelectedStripDate(null);
            return;
          }
          setSelectedStripDate((prev) => (prev === day.date ? null : day.date));
        }}
        menuItems={
          inFocus
            ? [
                {
                  id: 'pause-workout',
                  label: 'Pause workout',
                  detail: 'Shows the tabs again; your sets stay logged',
                  onSelect: () => {
                    triggerHaptic('light');
                    setFocusStarted(false);
                  },
                },
                ...workoutMenuItems.map((item, i) => (i === 0 ? { ...item, sectionBorderTop: true } : item)),
              ]
            : workoutMenuItems
        }
      />

      <div ref={cardsTopRef} className="flex flex-col gap-3 mt-6">
      {showOfferToday && offerToday && (
        <section aria-label="This week" className="wk-card overflow-hidden">
          <Suggestion
            illustration={OFFER_TODAY_ILLUSTRATION}
            headline={offerToday.headline}
            reason={offerToday.reason}
            applied={false}
            onAccept={() => {
              triggerHaptic('success');
              const days = (offerToday.days ?? [todayWeekday]) as WeekdayShort[];
              onUpdateProfile?.({ weekDayChanges: addDaysThisWeek(weekChanges, days, todayDateStr) });
            }}
            onDismiss={() => onUpdateProfile?.({ weekDayChanges: cleanWeekDayChanges({ ...weekChanges, weekStart: todayDateStr, dismissed: true }) })}
          />
        </section>
      )}
      {offerRestDay?.days && (
        <section aria-label="This week" className="wk-card overflow-hidden">
          <Suggestion
            illustration={OFFER_TODAY_ILLUSTRATION}
            headline={offerRestDay.headline}
            reason={offerRestDay.reason}
            applied={false}
            onAccept={() => {
              triggerHaptic('success');
              const days = offerRestDay.days as WeekdayShort[];
              onUpdateProfile?.({ weekDayChanges: addDaysThisWeek(weekChanges, days, todayDateStr) });
            }}
            onDismiss={() => onUpdateProfile?.({ weekDayChanges: cleanWeekDayChanges({ ...weekChanges, weekStart: todayDateStr, dismissed: true }) })}
          />
        </section>
      )}
      {/* After today's session: lead with "complete" and the progress breakdown. */}
      {todayFinished && (!inspectedDay || inspectedDay.isToday) ? (() => {
        const finishedDayBio = biometrics.find((b) => b.date === todayFinished.workout.date);
        const dayStrainValue = finishedDayBio?.strain ?? (latestBiometrics.date === todayFinished.workout.date ? latestBiometrics.strain : undefined);
        const finishedWorkoutStrain = todayFinished.workout.whoopStrain ?? finishedDayBio?.workoutStrain;
        const finishedAvgHr = todayFinished.workout.avgHeartRate ?? finishedDayBio?.avgWorkoutHr;
        const finishedMaxHr = todayFinished.workout.maxHeartRate ?? finishedDayBio?.maxWorkoutHr;
        return (
          <>
            {workoutDisplay.showProgramCard && (
              <ProgramProgressCard
                title={programCard.title}
                description={programCard.description}
                onOpen={onOpenProgram}
              />
            )}
            {workoutDisplay.showSessionCard && (
              <CurrentSessionCard
                sessionLabel={programCard.sessionLabel}
                current={programCard.current}
                total={programCard.total}
                sessionRef={sessionBlockRef}
              />
            )}
            <FinishedWorkoutSummaryCard finish={todayFinished.finish} />
            {whoopConfigured && (
              <WhoopStrainCard
                workoutStrain={finishedWorkoutStrain}
                dayStrain={dayStrainValue}
                avgHr={finishedAvgHr}
                maxHr={finishedMaxHr}
                hasLiveConnection={Boolean(profile.whoopAccessToken)}
              />
            )}
            {todayFinished.exercises.map((ex) => (
              <CompletedExerciseCard
                key={ex.id}
                summary={ex}
                onOpenDetail={() => setDetailExerciseId(ex.exerciseId)}
              />
            ))}
          </>
        );
      })() : canFocus && !inFocus && activeWorkout.blockPhase !== 'calibration' ? null /* Before the first set: the exercise list alone (H1-19), except a first week, which keeps how to find starting weights. */
 : !isNonTrainingView && !isPastInspected ? (
        <>
          {/* A calibration session always shows how to find starting weights, whatever the display settings. */}
          {!inFocus && (workoutDisplay.showProgramCard || activeWorkout.blockPhase === 'calibration') && (
            <ProgramProgressCard
              title={programCard.title}
              description={programCard.description}
              onOpen={onOpenProgram}
            />
          )}
          {workoutDisplay.showSessionCard && (
            <CurrentSessionCard
              sessionLabel={programCard.sessionLabel}
              current={programCard.current}
              total={programCard.total}
              sessionRef={sessionBlockRef}
            />
          )}
        </>
      ) : null}

      {isFutureInspected && inspectedDay && (
        inspectedDay.status === 'planned' && inspectedDay.plannedSession ? (
          <section aria-label="Upcoming training day" className="wk-card">
            <div className="wk-card-header">
              <div>
                <h2 className="wk-h1">
                  {formatSentenceCase(inspectedDay.plannedSession.name)}
                </h2>
                <p className="wk-caption mt-1">
                  {joinMeta([
                    formatWorkoutDate(inspectedDay.date),
                    inspectedDay.plannedSession.programWorkoutNumber && inspectedDay.plannedSession.totalProgramWorkouts
                      ? `Workout ${inspectedDay.plannedSession.programWorkoutNumber} of ${inspectedDay.plannedSession.totalProgramWorkouts}`
                      : undefined,
                    `${inspectedDay.plannedSession.exercises.length} exercises`,
                  ])}
                </p>
              </div>
            </div>

            {/* Recovery checks the day (H1-19): the workout stays on it, with what won't have recovered and what to do. */}
            {inspectedDay.recoveryClash && (
              <CoachSummaryText
                text={recoveryClashLines(inspectedDay.recoveryClash, inspectedDay.date, inspectedDay.plannedSession.name).join('\n')}
                splitBy="lines"
                swapKey={`clash-${inspectedDay.date}`}
              />
            )}

            <ObjectRowList className="mt-2" ariaLabel="Exercises">
              {inspectedDay.plannedSession.exercises.map((ex, i) => (
                <ExerciseRow
                  key={`${ex.exerciseId}-${i}`}
                  name={ex.name}
                  context={`${ex.setsCount} sets of ${ex.targetLabel}`}
                  e1rmKg={plannedE1rmKg(ex.exerciseId)}
                  onOpen={() => setDetailExerciseId(ex.exerciseId)}
                />
              ))}
            </ObjectRowList>
          </section>
        ) : null
      )}


      {/* Every rest day reads the same (H1-19): today's, or any rest day opened on the strip, is the chaise and two lines
          (why rest matters, then what is recovering that day), unless today has the "Train … today" suggestion. */}
      {restView && (
        <section aria-label="Rest day" className="flex flex-col items-center text-center gap-1 pt-2">
          <img
            src={REST_DAY_ILLUSTRATION}
            alt=""
            aria-hidden="true"
            width={720}
            height={540}
            className="w-full"
            style={{
              maxWidth: 320,
              height: 'auto',
              WebkitMaskImage: 'radial-gradient(closest-side, black 45%, transparent)',
              maskImage: 'radial-gradient(closest-side, black 45%, transparent)',
            }}
          />
          <p className="wk-subhead max-w-prose mt-2" style={{ color: 'var(--color-text-primary)' }}>
            {restView[0]}
          </p>
          <p className="wk-body max-w-prose" style={{ color: 'var(--color-text-secondary)' }}>
            {restView[1]}
          </p>
        </section>
      )}


      {/* Recovery shows only here, and only when it changes today's workout (UI_EXPOSURE_TOPICS 'recovery'):
          one advisory with the optional 1-tap lighter weight. Never blocking, no score or per-muscle bars. */}
      {showActiveExercises && hasRecoveryAdvisory && (
          <section aria-label="Recovery advisory" className="wk-card flex flex-col gap-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="wk-subhead">
                  {readiness.state !== 'Amber Shield'
                    ? 'Muscles still recovering'
                    : readiness.trendStatus === 'single_day_dip'
                      ? 'One low day'
                      : readiness.trendStatus === 'sustained_low'
                        ? `Low recovery for ${readiness.consecutiveLowDays || 4} days`
                        : 'Low recovery today'}
                </h2>
                <p className="wk-body mt-1 max-w-prose">
                  {recoveryGate.advisoryMessage}
                </p>
              </div>
            </div>

            {readiness.state === 'Amber Shield' && set1Confirmation.status !== 'pending' && set1Confirmation.message && (
              <p className="wk-body" style={{ color: 'var(--color-text-secondary)' }}>
                {set1Confirmation.message}
              </p>
            )}

            <div className="flex flex-col gap-2 pt-2 border-t" style={{ borderColor: 'var(--color-border-subtle)' }}>
              <div className="flex items-center justify-between gap-2">
                <span className="wk-label">Optional today</span>
                {activeWorkout.recoveryModulation && (
                  <span className="wk-pill">
                    About {LOW_RECOVERY_LOAD_PERCENT}% lighter
                  </span>
                )}
              </div>
              <button
                type="button"
                aria-pressed={Boolean(activeWorkout.recoveryModulation)}
                onClick={() => {
                  triggerHaptic('light');
                  if (activeWorkout.recoveryModulation) handleRestoreModulation();
                  else handleModulateSession();
                }}
                className="wk-btn-secondary w-full min-h-[44px] justify-center"
              >
                {activeWorkout.recoveryModulation ? 'Back to planned weights' : LOW_RECOVERY_OPTION_LABEL}
              </button>
              {recoveredAlternative && onSwitchSplitDay && (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('medium');
                    onSwitchSplitDay(recoveredAlternative);
                  }}
                  className="wk-btn-secondary w-full min-h-[44px] justify-center"
                >
                  Switch to {recoveredAlternative} instead
                </button>
              )}
              {recoveredPlanSwap && onLaunchWorkoutNumber && (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('medium');
                    onLaunchWorkoutNumber(recoveredPlanSwap.workoutNumber);
                  }}
                  className="wk-btn-secondary w-full min-h-[44px] justify-center"
                >
                  Do {recoveredPlanSwap.name.toLowerCase()} instead
                </button>
              )}
            </div>
          </section>
        )}

      {inspectedDay && !inspectedDay.isToday && inspectedLiftingWorkout && (() => {
        const doneSetsCount = inspectedLiftingWorkout.exercises.reduce(
          (acc, ex) => acc + ex.sets.filter((s) => isDoneWorkingSet(s)).length,
          0
        );
        return (
          <>
            <section aria-label="Completed training day" className="wk-card">
              <div className="wk-card-header">
                <div className="min-w-0">
                  <div className="flex items-center flex-wrap gap-2">
                    <h2 className="wk-h1">
                      {formatSentenceCase(planWorkoutLabel(inspectedLiftingWorkout.name))}
                    </h2>
                    <span
                      className="wk-pill"
                      style={{ background: 'var(--color-status-positive-soft)', color: 'var(--wk-accent)' }}
                    >
                      Completed
                    </span>
                  </div>
                  <p className="wk-caption mt-1">
                    {inspectedDay.label} ({formatDayShort(inspectedDay.date)}) • {doneSetsCount} {doneSetsCount === 1 ? 'set' : 'sets'}
                    {inspectedLiftingWorkout.durationMinutes && inspectedLiftingWorkout.durationMinutes > 0
                      ? ` • ${Math.round(inspectedLiftingWorkout.durationMinutes)} min`
                      : ''}
                  </p>
                </div>
              </div>
            </section>
            {buildCompletedExerciseSummaries({
              finished: inspectedLiftingWorkout,
              workouts,
              bodyweightKg: hasWeighIn ? bodyweightEmaKg : 0,
              biometrics,
              formatWeight: (kg) => units.formatPrecise(kg),
            }).map((ex) => (
              <CompletedExerciseCard
                key={ex.id}
                summary={ex}
                onOpenDetail={() => setDetailExerciseId(ex.exerciseId)}
              />
            ))}
          </>
        );
      })()}

      {showActiveExercises && (<>
      {/* Exercise cards (the page gradient ends where the first one starts) */}
      <div ref={exercisesTopRef} className="flex flex-col gap-3">
        {exercisePrescriptions.map(({ ex, prescription }, index) => {
          const def = exMap.get(ex.exerciseId);
          const meta = def
            ? getExerciseBiomechanicalMeta(def)
            : {
                isIsolation: ex.isIsolation ?? false,
                resistanceProfile: ex.resistanceProfile ?? ('mid' as const),
                sfrScore: ex.sfrScore ?? 8.2,
              };

          const currentWorkingWeight =
            ex.sets.find((s) => isWorkingSet(s))?.actualWeightKg ??
            ex.sets.find((s) => isWorkingSet(s))?.targetWeightKg ??
            prescription.nextWeightKg ??
            20;

          const currentBestE1rm = calculateE1RM(
            currentWorkingWeight,
            ex.minReps,
            2,
            ex.equipment,
            ex.isRdl,
            ex.isWeightedCalisthenic,
            bodyweightEmaKg,
            ex.exerciseId,
            ex.pillar,
            ex.name
          );

          const quest = calculateSubTierQuest(
            ex.pillar,
            currentBestE1rm,
            bodyweightEmaKg,
            currentWorkingWeight,
            ex.minReps,
            ex.equipment,
            ex.isRdl,
            ex.isWeightedCalisthenic,
            profile.gender,
            {
              isIsolation: meta.isIsolation,
              maxReps: ex.maxReps,
              sfrScore: meta.sfrScore,
              resistanceProfile: meta.resistanceProfile,
            },
            profile.weightUnit || 'kg',
            standardsAge(profile),
            ex.exerciseId,
            ex.name
          );

          const isBlockCompleted = isExerciseComplete(ex.sets);
          const liveInsightWorkouts = workoutsForExerciseCard(workouts, activeWorkout, ex);

          const lastAthleteNote = (() => {
            const ordered = workouts
              .filter((w) => w.completed)
              .sort((a, b) => (b.completedAt || b.date).localeCompare(a.completedAt || a.date));
            for (const w of ordered) {
              const found = w.exercises.find((e) => e.exerciseId === ex.exerciseId && e.athleteNotes?.trim());
              if (found?.athleteNotes?.trim()) {
                return { date: formatShortDate(w.date, 'auto'), text: found.athleteNotes.trim() };
              }
            }
            return undefined;
          })();

          return (
            <ExerciseCard
              key={ex.id}
              nextSetId={nextSetId}
              exerciseIndex={index + 1}
              totalExercises={activeWorkout.exercises.length}
              exercise={ex}
              exerciseDef={def}
              exerciseCatalog={exerciseCatalog}
              workouts={liveInsightWorkouts}
              prescription={prescription}
              quest={quest}
              readinessState={readiness.state}
              bodyweightKg={measuredBodyweightKg}
              lastAthleteNote={lastAthleteNote}
              onUpdateNotes={(notes) => handleUpdateExerciseNotes(ex.id, notes)}
              onUpdateSet={(setId, updated) => handleUpdateSet(ex.id, setId, updated)}
              onCompleteSet={(setId) => {
                const s = ex.sets.find((item) => item.id === setId);
                const pending =
                  pendingRecalRef.current && pendingRecalRef.current.exerciseSessionId === ex.id
                    ? pendingRecalRef.current
                    : null;
                if (pending) pendingRecalRef.current = null;
                onSetCompleted(
                  ex.name,
                  s?.setNumber || 1,
                  s,
                  ex,
                  pending
                    ? {
                        recalibrationStatus: pending.recalibrationStatus,
                        leverageUpgradeNudge: pending.leverageUpgradeNudge,
                        onApplyLeverageUpgrade: pending.leverageUpgradeNudge
                          ? () => handleApplyLeverageUpgrade(ex.id, pending.leverageUpgradeNudge!)
                          : undefined,
                      }
                    : undefined
                );
              }}
              onOpenDetail={() => setDetailExerciseId(ex.id)}
              onOpenSwap={() => setSwappingExercise(ex)}
              onOpenPlateCalc={(kg) => setPlateCalcWeight(kg)}
              muscleLabel={def ? MUSCLE_FRIENDLY_NAMES[def.primaryMuscle] : undefined}
              previousSets={getPreviousWorkingSets(ex.exerciseId, workouts)}
              insight={buildExerciseInsight(ex, liveInsightWorkouts, readiness.state, measuredBodyweightKg, 12, (kg) => units.formatPrecise(kg), biometrics, def ? MUSCLE_FRIENDLY_NAMES[def.primaryMuscle] : undefined, profile.goalPhase)}
              note={
                isBlockCompleted
                  ? undefined
                  : (() => {
                      const n = exerciseNotes[index];
                      return n ? generatedNotes[n.key] ?? n.fallback : undefined;
                    })()
              }
              showSummary={workoutDisplay.showExerciseSummaries}
              showChart={workoutDisplay.showExerciseCharts}
              showRir={showRir}
            />
          );
        })}
      </div>

      {/* Finish (primary action CTA): only once the workout has started, so it never shows before the first set. */}
      {completedSets > 0 && (
        <button
          type="button"
          onClick={handleFinishWorkoutClick}
          className="wk-button flex-col transition-transform active:scale-[0.98]"
          style={{ background: 'var(--color-action-primary-bg)', color: 'var(--color-action-primary-fg)' }}
        >
          Finish workout
          <span className="wk-caption block tabular-nums" style={{ color: 'inherit', opacity: 0.75 }}>
            {completedSets} of {totalSets} sets logged
            {liveTonnageKg > 0 ? ` • ${Math.round(units.toDisplay(liveTonnageKg)).toLocaleString()} ${units.unit}` : ''}
          </span>
        </button>
      )}
      {/* Room to scroll the last sets and Finish clear of the rest timer. */}
      {resting && <div aria-hidden="true" style={{ height: 132 }} />}
      </>)}
      </div>

      {/* Customize Workout Page Defaults Modal */}
      {showWorkoutDisplayModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Customize workout page"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 backdrop-blur-md"
          style={{ background: 'var(--color-bg-scrim)' }}
        >
          <div className="wk-card wk-sheet w-full max-w-md shadow-2xl flex flex-col overflow-hidden" style={{ maxHeight: '85vh' }}>
            <div className="wk-sheet-header">
              <div className="wk-card-header">
                <h3 className="wk-h1 min-w-0">Workout page defaults</h3>
                <HeaderActionButton icon={X} label="Close workout page settings" onClick={() => setShowWorkoutDisplayModal(false)} />
              </div>
            </div>
            <div className="wk-sheet-body">
              <p className="wk-caption">Choose which cards, summaries and charts appear on your Workout screen.</p>

            <div className="overflow-y-auto no-scrollbar" style={{ borderTop: '1px solid var(--color-border-subtle)' }}>
              <ObjectRowList endRule>
                {(
                  [
                    {
                      key: 'showProgramCard' as const,
                      title: 'Program & phase card',
                      description: 'Show the current phase summary and link to your Program.',
                    },
                    {
                      key: 'showSessionCard' as const,
                      title: 'Current session card',
                      description: "Show today's workout title and completed sets progress bar.",
                    },
                    {
                      key: 'showExerciseSummaries' as const,
                      title: 'Exercise written summaries',
                      description: '2-line weight history and session focus on each exercise card.',
                    },
                    {
                      key: 'showExerciseCharts' as const,
                      title: 'Exercise trend charts',
                      description: 'Estimated 1-rep max or best-set chart inside each exercise card.',
                    },
                    {
                      key: 'showRirTracking' as const,
                      title: 'Track reps in the tank (RIR)',
                      description: 'Adds an RIR column to every set: how many good reps you had left. Off by default for new lifters.',
                    },
                  ]
                ).map((item) => {
                  const enabled = item.key === 'showRirTracking' ? showRir : Boolean(workoutDisplay[item.key]);
                  return (
                    <ToggleRow
                      key={item.key}
                      title={item.title}
                      description={item.description}
                      checked={enabled}
                      onToggle={() => {
                        triggerHaptic('light');
                        handleToggleWorkoutDisplay(item.key);
                      }}
                    />
                  );
                })}
              </ObjectRowList>
            </div>

            <div className="flex flex-col gap-2">
              {!isDefaultWorkoutDisplay && (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    handleResetWorkoutDisplay();
                  }}
                  className="wk-btn-secondary w-full"
                >
                  Reset to defaults
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowWorkoutDisplayModal(false)}
                className="wk-button"
                style={{
                  background: 'var(--color-action-primary-bg)',
                  color: 'var(--color-action-primary-fg)',
                }}
              >
                Done
              </button>
            </div>
            </div>
          </div>
        </div>
      )}

      {/* Exercise Drill-In Detail Modal (canonical single view for active, finished, past & upcoming exercises) */}
      {(() => {
        if (!detailExerciseId) return null;
        const entry = exercisePrescriptions.find(
          ({ ex }) => ex.id === detailExerciseId || ex.exerciseId === detailExerciseId
        );
        if (entry) {
          const detailEx = entry.ex;
          const detailDef = exMap.get(detailEx.exerciseId);
          const detailWorkingSets = detailEx.sets.filter((s) => isWorkingSet(s));
          const detailBlockDone = detailWorkingSets.length > 0 && detailWorkingSets.every((s) => s.completed);
          const detailInsightWorkouts = detailBlockDone
            ? [
                ...workouts.filter((w) => w.id !== activeWorkout.id),
                {
                  ...activeWorkout,
                  completed: true,
                  completedAt: new Date().toISOString(),
                  exercises: [detailEx],
                },
              ]
            : workouts;
          return (
            <ExerciseDetailModal
              exercise={detailEx}
              fromWorkout
              athleteSex={profile.gender}
              athleteAge={standardsAge(profile)}
              exerciseDef={detailDef}
              exerciseCatalog={exerciseCatalog}
              workouts={detailInsightWorkouts}
              activeWorkout={activeWorkout}
              biometrics={biometrics}
              insight={buildExerciseInsight(
                detailEx,
                detailInsightWorkouts,
                readiness.state,
                measuredBodyweightKg,
                12,
                (kg) => units.formatPrecise(kg),
                biometrics,
                detailDef ? MUSCLE_FRIENDLY_NAMES[detailDef.primaryMuscle] : undefined,
                profile.goalPhase
              )}
              bodyweightKg={measuredBodyweightKg}
              muscleLabel={detailDef ? MUSCLE_FRIENDLY_NAMES[detailDef.primaryMuscle] : undefined}
              goalPhase={profile.goalPhase}
              prescription={entry.prescription}
              readinessState={readiness.state}
              onOpenSwap={() => setSwappingExercise(detailEx)}
              onOpenPlateCalc={(kg) => setPlateCalcWeight(kg)}
              onAskCoach={
                onOpenCoach
                  ? (exerciseId) => onOpenCoach({ exerciseId })
                  : undefined
              }
              onClose={() => setDetailExerciseId(null)}
            />
          );
        }

        const inspected = buildInspectExerciseSession({
          exerciseId: detailExerciseId,
          exerciseCatalog,
          workouts,
        });
        if (!inspected) return null;
        return (
          <ExerciseDetailModal
            exercise={inspected.exercise}
            athleteSex={profile.gender}
            athleteAge={standardsAge(profile)}
            exerciseDef={inspected.exerciseDef}
            exerciseCatalog={exerciseCatalog}
            workouts={workouts}
            biometrics={biometrics}
            bodyweightKg={measuredBodyweightKg}
            muscleLabel={
              inspected.exerciseDef ? MUSCLE_FRIENDLY_NAMES[inspected.exerciseDef.primaryMuscle] : undefined
            }
            goalPhase={profile.goalPhase}
            readinessState={readiness.state}
            onOpenPlateCalc={(kg) => setPlateCalcWeight(kg)}
            onAskCoach={
              onOpenCoach
                ? (exerciseId) => onOpenCoach({ exerciseId })
                : undefined
            }
            onClose={() => setDetailExerciseId(null)}
          />
        );
      })()}

      {/* Smart Equipment Swap Modal */}
      {swappingExercise && (
        <ExerciseSwapModal
          currentExercise={swappingExercise}
          exerciseCatalog={exerciseCatalog}
          bodyweightEmaKg={bodyweightEmaKg}
          activeLocation={activeWorkout.location || profile.activeLocation}
          homeEquipment={profile.homeEquipment}
          workouts={workouts}
          activeOverlay={profile.activeEnvironmentOverlay}
          storedProgressionStates={profile.exerciseProgressionStates}
          athleteMemories={profile.athleteMemories}
          readinessState={readiness.state}
          goalPhase={profile.goalPhase}
          unit={units.unit}
          resolveFallbackWeight={resolveNewExerciseFallbackWeight}
          onConfirmSwap={handleConfirmSwap}
          onClose={() => setSwappingExercise(null)}
          excludeExerciseIds={activeWorkout.exercises.map((e) => e.exerciseId)}
        />
      )}

      {/* Barbell Plate Calculator Modal */}
      {plateCalcWeight !== null && (
        <PlateCalculatorModal
          initialWeightKg={plateCalcWeight}
          location={activeLocationForInventory}
          inventory={activeInventory}
          onSaveInventory={handleSaveEquipmentInventory}
          onClose={() => setPlateCalcWeight(null)}
        />
      )}

      {/* Workout finished: summary, personal bests and goals moved */}
      {workoutFinish && (
        <WorkoutFinishScreen
          finish={workoutFinish}
          onDone={handleCloseSummary}
          whoopConfigured={whoopConfigured}
          whoopTelemetry={whoopStrainSummary}
          dayStrain={latestBiometrics.strain}
          hasLiveWhoopConnection={Boolean(profile.whoopAccessToken)}
          isSyncingWhoop={isSyncingWhoopStrain}
          onRefreshWhoop={profile.whoopAccessToken ? syncWhoopWorkoutTelemetry : undefined}
        />
      )}

      {/* Add Exercise to Today's Session Modal */}
      {showAddExerciseModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Add exercise to workout"
          className="wk fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 backdrop-blur-md"
          style={{ background: 'var(--color-bg-scrim)' }}
          onClick={() => setShowAddExerciseModal(false)}
        >
          <div
            className="wk-card wk-sheet flex flex-col overflow-hidden w-full sm:max-w-md rounded-b-none sm:rounded-2xl max-h-[85vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="wk-sheet-header">
              <div className="wk-card-header">
                <h3 className="wk-h1 min-w-0">Add exercise</h3>
                <HeaderActionButton icon={X} label="Close add exercise modal" onClick={() => setShowAddExerciseModal(false)} />
              </div>
            </div>
            <div className="wk-sheet-body">
              <p className="wk-caption">Adds to today&apos;s session with your personalized starting weight.</p>

            <div className="relative">
              <Search
                className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                style={{ color: 'var(--color-text-muted)' }}
                aria-hidden="true"
              />
              <input
                type="search"
                value={addExerciseQuery}
                onChange={(e) => setAddExerciseQuery(e.target.value)}
                placeholder="Search exercise, muscle, implement, or category…"
                aria-label="Search exercises"
                className="wk-field w-full pl-10"
              />
            </div>

            <div className="overflow-y-auto space-y-2 pr-1">
              {(() => {
                const existingIds = new Set(activeWorkout.exercises.map((e) => e.exerciseId));
                const q = addExerciseQuery.trim().toLowerCase();
                const candidates = exerciseCatalog
                  .filter((def) => !existingIds.has(def.id))
                  .filter((def) => {
                    if (!q) return true;
                    const friendlyMuscle = MUSCLE_FRIENDLY_NAMES[def.primaryMuscle] ?? def.primaryMuscle;
                    return (
                      def.name.toLowerCase().includes(q) ||
                      friendlyMuscle.toLowerCase().includes(q) ||
                      def.equipment.toLowerCase().includes(q) ||
                      (def.implementLabel?.toLowerCase().includes(q) ?? false) ||
                      (def.category?.toLowerCase().includes(q) ?? false) ||
                      (def.movementFamilyLabel?.toLowerCase().includes(q) ?? false) ||
                      (def.aliases?.some((a) => a.toLowerCase().includes(q)) ?? false)
                    );
                  })
                  .slice(0, 50);

                if (candidates.length === 0) {
                  return (
                    <>
                      <p className="wk-body text-center py-6" style={{ color: 'var(--color-text-secondary)' }}>
                        No matching exercises available to add.
                      </p>
                      {onAddCustomExercise && (
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic('light');
                            setOwnExerciseName(addExerciseQuery.trim());
                          }}
                          className="wk-button w-full"
                          style={{
                            background: 'var(--color-action-secondary-bg)',
                            color: 'var(--color-action-secondary-fg)',
                            border: '1px solid var(--color-border-strong)',
                          }}
                        >
                          Add your own exercise
                        </button>
                      )}
                    </>
                  );
                }

                return candidates.map((def) => {
                  const friendlyMuscle = MUSCLE_FRIENDLY_NAMES[def.primaryMuscle] ?? def.primaryMuscle;
                  const implementDisplay = def.implementLabel || formatSentenceCase(def.equipment);
                  return (
                    <button
                      key={def.id}
                      type="button"
                      onClick={() => {
                        triggerHaptic('success');
                        handleAddExerciseToSession(def);
                      }}
                      className="wk-raised w-full text-left flex items-center justify-between gap-3 min-h-[48px] active:scale-[0.99] transition-transform"
                    >
                      <span className="min-w-0">
                        <span className="wk-subhead block truncate">{formatSentenceCase(def.name)}</span>
                        <span className="wk-caption block mt-1">
                          {friendlyMuscle} • {implementDisplay}
                          {def.category && def.category !== 'Strength' ? ` • ${def.category}` : ''}
                        </span>
                      </span>
                      <Plus className="w-4 h-4 shrink-0" style={{ color: 'var(--color-text-secondary)' }} aria-hidden="true" />
                    </button>
                  );
                });
              })()}
            </div>
            </div>
          </div>
        </div>
      )}

      {/* An exercise of the athlete's own: saved to the library and added to today's workout. */}
      {ownExerciseName !== null && onAddCustomExercise && (
        <CustomExerciseModal
          initialName={ownExerciseName}
          onAddExercise={(def) => {
            onAddCustomExercise(def);
            handleAddExerciseToSession(def);
            setOwnExerciseName(null);
          }}
          onClose={() => setOwnExerciseName(null)}
        />
      )}

      {/* Past Workout Preview / Edit / Delete Modal */}
      {previewPastWorkout && (
        <PastWorkoutModal
          workoutNumber={previewPastWorkout.programWorkoutNumber}
          title={previewPastWorkout.name}
          session={workouts.find((w) => w.id === previewPastWorkout.id) ?? previewPastWorkout}
          onSelectExercise={(ex) => {
            setPreviewPastWorkout(null);
            setDetailExerciseId(ex.exerciseId);
          }}
          onSaveWorkout={onUpdatePastWorkout}
          onDeleteWorkout={onDeletePastWorkout}
          onClose={() => setPreviewPastWorkout(null)}
        />
      )}
    </div>
  );
};
