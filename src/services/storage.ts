import { cleanNutrition, emptyNutrition, type NutritionData } from '../engine/nutrition';
import { NUTRITION_PHONE_KEY } from './nutritionAccess';
import { seedBodyweightKg } from '../engine/ema';
import { cleanWeekDayChanges } from './sessionSchedule';
import {
  AuthUser,
  BiometricLog,
  ExerciseDefinition,
  ProgramSplitType,
  StrengthPillar,
  UserProfile,
  WorkoutSession,
} from '../engine/types';
import {
  NEW_USER_PROFILE,
  SAMPLE_DEMO_PROFILE,
  SEED_EXERCISES,
  createTodaysActiveWorkout,
  generateSeedBiometrics,
  generateSeedWorkouts,
  EXERCISE_ID_MERGES,
  buildExerciseRemap,
  consolidateExerciseRefs,
} from './seedData';
import {
  calculateE1RM,
  extractBarbellBenchmarksKg,
  isLikelyCombinedTwoDumbbellWeight,
  usesOneDumbbell,
  usesTwoDumbbells,
} from '../engine/e1rm';
import { isPillarBenchmarkExercise } from '../engine/strengthStandards';
import { getLatestBodyweightEma } from '../engine/ema';
import { HARD_SET_MAX_RIR } from '../engine/e1rm';
import { localDateString, DAY_MS, localDateOffset } from '../utils/date';
import { ProgramWorkoutTemplate, buildPlanOverview, generatePlanWorkout, getSessionPlanId, isActiveSlot, withPlanWorkoutName } from '../engine/muscleBuildingProgram';
import { getPlanById, isPlanProgram, resolveActivePlan } from '../engine/trainingPlans';
import { blockPhaseForWeek, lighterBlockWeek } from '../engine/periodization';
import type { BlockPhase } from '../engine/types';
import { prepareSessionForAthlete } from './sessionPreparation';
import { buildStarterPlan } from '../engine/starterPlan';
import { ActivityLog } from '../engine/activeDays';
import { rebuildIsolatedProgressionStates } from '../engine/continuityEngine';
import { minimumImplementWeightKg } from '../engine/progressionRules';
import { snapLoadKg, WeightUnit } from '../utils/units';
import {
  clearDriveSessionCredentials,
} from './encryptedBackup';
import { isDoneWorkingSet, isWorkingSet, setWeightKg } from '../engine/sets';

const KEYS = {
  PROFILE: 'treise_profile_v3',
  BIOMETRICS: 'treise_biometrics_v3',
  WORKOUTS: 'treise_workouts_v3',
  ACTIVE_WORKOUT: 'treise_active_workout_v3',
  EXERCISES: 'treise_exercises_v3',
  AUTH_USER: 'treise_auth_user_v1',
  /** Active-day sessions (rides, runs, walks, classes), kept apart from lifting workouts. */
  ACTIVITIES: 'treise_activities_v1',
  /** Source ids of found workouts the athlete removed, so they aren't imported again. */
  DISMISSED_ACTIVITIES: 'treise_activities_dismissed_v1',
  /** Food eaten, meals and targets (engine/nutrition.ts); written only once Nutrition is in use. */
  NUTRITION: 'treise_nutrition_v1',
};

const LEGACY_KEYS = {
  PROFILE: 'headstrong_profile_v3',
  BIOMETRICS: 'headstrong_biometrics_v3',
  WORKOUTS: 'headstrong_workouts_v3',
  ACTIVE_WORKOUT: 'headstrong_active_workout_v3',
  EXERCISES: 'headstrong_exercises_v3',
  AUTH_USER: 'headstrong_auth_user_v1',
};

/**
 * Version of the saved-data format. Bump it and add a step to runStorageMigrations whenever
 * the shape of stored data changes, so existing athletes' history keeps loading.
 */
export const STORAGE_SCHEMA_VERSION = 14;
const SCHEMA_VERSION_KEY = 'treise_schema_version';

/**
 * Upgrades data saved by older versions. Safe to run on every launch.
 * v4: removes any Whoop client secret earlier builds stored on the device, and drops the
 *     stored profile copy of it.
 */
/**
 * Older versions saved simulated wearable syncs as real readings and guessed Whoop steps and
 * active minutes from strain (strain x 650 / x 3.5). Drop the simulated days and clear the
 * guessed values, keeping everything the wearable actually measured.
 */
const SIMULATED_SYNC_FINGERPRINTS = [
  { bodyweightKg: 81.8, vo2Max: 47, avgWorkoutHr: 142, workoutDurationMin: 60 }, // Whoop simulator
  { bodyweightKg: 82.1, vo2Max: 46.2, avgWorkoutHr: 144, workoutDurationMin: 65 }, // Pixel Watch simulator
  { bodyweightKg: 82.0, vo2Max: 46.5, avgWorkoutHr: 143, workoutDurationMin: 62 }, // Health Connect simulator
];

/** Older "Delete All Data" left this placeholder day behind (80 kg, HRV 58, RHR 58, 7.5 h, VO2 max 44). */
/**
 * Storage v11: the abdomen tape site is waist, the industry-standard name for the same navel
 * measurement. A day's abdomen reading becomes its waist reading; where the day already has a waist
 * reading the abdomen number stays stored (unread), so no saved number is lost.
 */
export function foldAbdomenIntoWaist(logs: BiometricLog[]): BiometricLog[] {
  return logs.map((l) => {
    if (!l || !((l.abdomenCm ?? 0) > 0) || (l.waistCm ?? 0) > 0) return l;
    const { abdomenCm, ...rest } = l;
    return { ...rest, waistCm: abdomenCm };
  });
}

/** Storage v11: a pinned Abdomen chart becomes the Waist chart (once). */
export function foldAbdomenWidget<T extends { progressWidgets?: string[] }>(profile: T): T {
  const widgets = profile.progressWidgets;
  if (!Array.isArray(widgets) || !widgets.includes('chart:abdomen')) return profile;
  const folded = widgets.map((w) => (w === 'chart:abdomen' ? 'chart:waist' : w)).filter((w, i, all) => all.indexOf(w) === i);
  return { ...profile, progressWidgets: folded };
}

function isErasePlaceholder(l: BiometricLog): boolean {
  return (
    l.bodyweightKg === 80 &&
    l.hrvRmssd === 58 &&
    l.restingHr === 58 &&
    l.sleepHours === 7.5 &&
    l.vo2Max === 44 &&
    !l.steps &&
    !l.source
  );
}

export function removeFabricatedBiometrics(): void {
  const raw = localStorage.getItem(KEYS.BIOMETRICS);
  if (!raw) return;
  const logs: BiometricLog[] = JSON.parse(raw);
  if (!Array.isArray(logs)) return;
  const cleaned = logs
    .filter(
      (l) =>
        !SIMULATED_SYNC_FINGERPRINTS.some(
          (f) =>
            l.bodyweightKg === f.bodyweightKg &&
            l.vo2Max === f.vo2Max &&
            l.avgWorkoutHr === f.avgWorkoutHr &&
            l.workoutDurationMin === f.workoutDurationMin
        )
    )
    // Whoop reports real steps (step_count) but no active minutes. Clear only values that match the old guesses.
    .map((l) => {
      if (l.source !== 'whoop') return l;
      const strain = typeof l.strain === 'number' ? l.strain : undefined;
      return {
        ...l,
        steps: strain !== undefined && l.steps === Math.round(strain * 650) ? 0 : l.steps,
        activeZoneMinutes: 0,
      };
    });
  localStorage.setItem(KEYS.BIOMETRICS, JSON.stringify(cleaned));
}

/**
 * Older versions stored Whoop's all-day heart rate as workout heart rate when no Whoop workout
 * matched the session. A real Whoop workout always comes with its strain, so heart rate without
 * strain on a Whoop session (or a Whoop day log) is cleared.
 */
export function removeDayHeartRateFromWorkouts(): void {
  const rawWorkouts = localStorage.getItem(KEYS.WORKOUTS);
  if (rawWorkouts) {
    const workouts: WorkoutSession[] = JSON.parse(rawWorkouts);
    if (Array.isArray(workouts)) {
      const cleaned = workouts.map((w) =>
        w.wearableSource === 'whoop' && !(typeof w.whoopStrain === 'number' && w.whoopStrain > 0)
          ? { ...w, avgHeartRate: undefined, maxHeartRate: undefined, hasMeasuredHeartRate: false }
          : w
      );
      localStorage.setItem(KEYS.WORKOUTS, JSON.stringify(cleaned));
    }
  }
  const rawLogs = localStorage.getItem(KEYS.BIOMETRICS);
  if (rawLogs) {
    const logs: BiometricLog[] = JSON.parse(rawLogs);
    if (Array.isArray(logs)) {
      const cleaned = logs.map((l) =>
        l.source === 'whoop' && !(typeof l.workoutStrain === 'number' && l.workoutStrain > 0)
          ? { ...l, avgWorkoutHr: undefined, maxWorkoutHr: undefined }
          : l
      );
      localStorage.setItem(KEYS.BIOMETRICS, JSON.stringify(cleaned));
    }
  }
}

/** Exercises in the 6-week muscle plan whose templates were already written as weight per dumbbell. */
const NATIVE_MB6_PER_DB_EXERCISES = new Set([
  'ex-seated-lateral-raise',
  'ex-db-upright-row',
  'ex-hammer-preacher-curl',
  'ex-incline-db-curl', // merged into ex-bicep-curl at v12; v9 runs first on older data
]);

const halveCombinedDumbbellKg = (kg: number | undefined): number | undefined => {
  if (kg === undefined || kg <= 0) return kg;
  return Math.max(1, Math.round(kg / 2));
};

/**
 * Converts legacy combined-pair two-dumbbell set weights (e.g. 48 kg Incline DB Press)
 * into per-dumbbell weights (24 kg) while leaving single-dumbbell moves and already-per-hand
 * 6-week muscle-plan dumbbell exercises untouched.
 */
export function migrateSessionDumbbellWeightsToPerHand(session: WorkoutSession): WorkoutSession {
  const isNativeMb6 = getSessionPlanId(session) === 'muscle_building_6wk';
  let sessionChanged = false;
  const exercises = session.exercises.map((ex) => {
    if (ex.equipment !== 'dumbbell' || usesOneDumbbell(ex)) return ex;
    if (isNativeMb6 && NATIVE_MB6_PER_DB_EXERCISES.has(ex.exerciseId)) return ex;
    sessionChanged = true;
    return {
      ...ex,
      sets: ex.sets.map((s) => ({
        ...s,
        targetWeightKg: halveCombinedDumbbellKg(s.targetWeightKg) ?? 0,
        ...(s.actualWeightKg !== undefined
          ? { actualWeightKg: halveCombinedDumbbellKg(s.actualWeightKg) }
          : {}),
      })),
    };
  });
  return sessionChanged ? { ...session, exercises } : session;
}

export function migrateCombinedDumbbellWeightsToPerHand(): void {
  const migrateListKey = (key: string, fallbackLegacyKey?: string) => {
    const raw = localStorage.getItem(key) || (fallbackLegacyKey ? localStorage.getItem(fallbackLegacyKey) : null);
    if (!raw) return;
    const workouts: WorkoutSession[] = JSON.parse(raw);
    if (!Array.isArray(workouts)) return;
    localStorage.setItem(key, JSON.stringify(workouts.map(migrateSessionDumbbellWeightsToPerHand)));
  };
  const migrateSingleKey = (key: string, fallbackLegacyKey?: string) => {
    const raw = localStorage.getItem(key) || (fallbackLegacyKey ? localStorage.getItem(fallbackLegacyKey) : null);
    if (!raw) return;
    const session: WorkoutSession = JSON.parse(raw);
    if (!session || !Array.isArray(session.exercises)) return;
    localStorage.setItem(key, JSON.stringify(migrateSessionDumbbellWeightsToPerHand(session)));
  };
  migrateListKey(KEYS.WORKOUTS, LEGACY_KEYS.WORKOUTS);
  migrateSingleKey(KEYS.ACTIVE_WORKOUT, LEGACY_KEYS.ACTIVE_WORKOUT);
}

/**
 * Pure, idempotent v10 data repair fixing:
 * 1. Pre-v9 doubled two-dumbbell defaults saved inside profile.customPlans (e.g. Phase 1 BT).
 * 2. Unambiguously un-halved combined two-dumbbell working weights (e.g. 46.5–60 kg logged as
 *    per-dumbbell Incline DB Press -> ~150 kg E1RM) while preserving legitimate elite lifters.
 * 3. Fractional .5 kg dumbbell prescriptions on unstarted active workouts in kg mode.
 * 4. Leaked maxReps > 15 (such as 8–20 reps) on loaded compound exercises in unstarted workouts.
 * 5. Stale/mixed-unit ExerciseProgressionState entries (rebuilt cleanly from repaired workouts).
 */
export function repairCorruptedDumbbellAndRepRangeState(params: {
  profile: UserProfile;
  workouts: WorkoutSession[];
  activeWorkout: WorkoutSession | null;
  biometrics?: BiometricLog[];
  exerciseCatalog?: ExerciseDefinition[];
}): {
  profile: UserProfile;
  workouts: WorkoutSession[];
  activeWorkout: WorkoutSession | null;
  didChange: boolean;
} {
  const { profile, workouts, activeWorkout, biometrics = [], exerciseCatalog = SEED_EXERCISES } = params;
  const unit: WeightUnit = profile.weightUnit === 'lb' ? 'lb' : 'kg';
  const exMap = new Map(exerciseCatalog.map((e) => [e.id, e]));
  const benchmarks = extractBarbellBenchmarksKg(workouts);
  let didChange = false;

  const repairSetWeightIfCombined = (
    w: number | undefined,
    ex: { equipment?: ExerciseDefinition['equipment']; exerciseId?: string; name?: string; pillar?: string; isIsolation?: boolean }
  ): number | undefined => {
    if (w === undefined || w <= 0) return w;
    if (!isLikelyCombinedTwoDumbbellWeight(w, ex, benchmarks)) return w;
    const halved = snapLoadKg(w / 2, unit, 'dumbbell');
    if (Math.abs(halved - w) > 0.05) {
      didChange = true;
      return halved;
    }
    return w;
  };

  // 1. Repair legacy doubled two-dumbbell defaultWeightKg inside saved customPlans
  let nextProfile = profile;
  if (Array.isArray(profile.customPlans) && profile.customPlans.length > 0) {
    let customPlansChanged = false;
    const repairedPlans = profile.customPlans.map((plan) => {
      let planChanged = false;
      const templates = plan.templates.map((tmpl) => {
        let tmplChanged = false;
        const exercises = tmpl.exercises.map((item) => {
          const def = exMap.get(item.exerciseId);
          const equip = item.equipment ?? def?.equipment;
          const isIso = def?.isIsolation;
          if (
            equip !== 'dumbbell' ||
            !usesTwoDumbbells({ equipment: equip, exerciseId: item.exerciseId, name: item.name }) ||
            !item.defaultWeightKg ||
            item.defaultWeightKg <= 0
          ) {
            return item;
          }
          const isLegacyPhase1BtDoubled =
            plan.id === 'custom:phase-1-bt' &&
            ((item.exerciseId === 'ex-db-bench-press' && item.defaultWeightKg >= 38) ||
              (item.exerciseId === 'ex-db-shoulder-press' && item.defaultWeightKg >= 28) ||
              (item.exerciseId === 'ex-chest-supported-db-row' && item.defaultWeightKg >= 42) ||
              (item.exerciseId === 'ex-db-floor-press' && item.defaultWeightKg >= 36) ||
              ((item.exerciseId === 'ex-bicep-curl' || item.exerciseId === 'ex-hammer-preacher-curl') &&
                item.defaultWeightKg >= 20));
          const flaggedCombined =
            isLegacyPhase1BtDoubled ||
            isLikelyCombinedTwoDumbbellWeight(
              item.defaultWeightKg,
              {
                equipment: equip,
                exerciseId: item.exerciseId,
                name: item.name,
                pillar: item.pillar ?? def?.pillar,
                isIsolation: isIso,
              },
              benchmarks
            );
          if (!flaggedCombined) return item;
          const fixedDefault = Math.max(1, Math.round(item.defaultWeightKg / 2));
          if (fixedDefault === item.defaultWeightKg) return item;
          tmplChanged = true;
          planChanged = true;
          customPlansChanged = true;
          didChange = true;
          return { ...item, defaultWeightKg: fixedDefault };
        });
        return tmplChanged ? { ...tmpl, exercises } : tmpl;
      });
      return planChanged ? { ...plan, templates } : plan;
    });
    if (customPlansChanged) {
      nextProfile = { ...nextProfile, customPlans: repairedPlans };
    }
  }

  // 2. Repair unambiguously un-halved combined two-dumbbell sets in completed history
  const repairedWorkouts = workouts.map((w) => {
    let wChanged = false;
    const exercises = w.exercises.map((ex) => {
      if (ex.equipment !== 'dumbbell' || !usesTwoDumbbells(ex)) return ex;
      const def = exMap.get(ex.exerciseId);
      const exMeta = {
        equipment: ex.equipment,
        exerciseId: ex.exerciseId,
        name: ex.name,
        pillar: ex.pillar ?? def?.pillar,
        isIsolation: ex.isIsolation ?? def?.isIsolation,
      };
      let exChanged = false;
      const sets = ex.sets.map((s) => {
        const nextTarget = repairSetWeightIfCombined(s.targetWeightKg, exMeta) ?? s.targetWeightKg;
        const nextActual =
          s.actualWeightKg !== undefined ? repairSetWeightIfCombined(s.actualWeightKg, exMeta) : undefined;
        if (nextTarget !== s.targetWeightKg || nextActual !== s.actualWeightKg) {
          exChanged = true;
          wChanged = true;
          return {
            ...s,
            targetWeightKg: nextTarget,
            ...(s.actualWeightKg !== undefined ? { actualWeightKg: nextActual } : {}),
          };
        }
        return s;
      });
      return exChanged ? { ...ex, sets } : ex;
    });
    return wChanged ? { ...w, exercises } : w;
  });

  // 3. Repair unstarted exercises in activeWorkout (combined paired-DB weights, .5 kg DB increments in kg, leaked 8-20 rep ceilings)
  let repairedActive = activeWorkout;
  if (activeWorkout && Array.isArray(activeWorkout.exercises)) {
    const activeMaxDbCap =
      nextProfile.activeLocation === 'home'
        ? nextProfile.activeEnvironmentOverlay?.maxDumbbellKg ?? nextProfile.equipmentInventories?.home?.dumbbellMaxKg ?? null
        : null;
    let activeChanged = false;
    const repairedExercises = activeWorkout.exercises.map((ex) => {
      const anyCompleted = ex.sets.some((s) => s.completed);
      if (anyCompleted) return ex;
      const def = exMap.get(ex.exerciseId);
      const exMeta = {
        equipment: ex.equipment,
        exerciseId: ex.exerciseId,
        name: ex.name,
        pillar: ex.pillar ?? def?.pillar,
        isIsolation: ex.isIsolation ?? def?.isIsolation,
      };

      let exChanged = false;
      let nextMinReps = ex.minReps;
      let nextMaxReps = ex.maxReps;
      let nextRationale = ex.continuityRationaleKind;
      let nextCoarsePct = ex.coarseJumpPct;
      let nextCalSource = ex.calibrationSource;
      let nextSetupLabel = ex.setupLabel;
      const isFreeWeight = ex.equipment === 'barbell' || ex.equipment === 'dumbbell';
      if (isFreeWeight && nextCalSource === 'EFFORT_ONLY') {
        nextCalSource = 'ANCHOR_PRIOR';
        if (nextRationale === 'EFFORT_ONLY') nextRationale = undefined;
        if (nextSetupLabel === 'Pick moderate') nextSetupLabel = undefined;
        exChanged = true;
        activeChanged = true;
        didChange = true;
      }
      const exFloorKg =
        ex.equipment === 'bodyweight' || ex.isWeightedCalisthenic || ex.isAssisted
          ? 0
          : minimumImplementWeightKg(
              {
                equipment: ex.equipment,
                exerciseId: ex.exerciseId,
                name: ex.name,
                pillar: exMeta.pillar,
                isIsolation: exMeta.isIsolation,
                isWeightedCalisthenic: ex.isWeightedCalisthenic,
              },
              unit
            );

      // 3a. Repair un-halved paired-DB loads, snap illegal fractional kg dumbbell increments, and lift sub-floor free-weight sets
      const nextSets = ex.sets.map((s) => {
        let tw = s.targetWeightKg;
        let aw = s.actualWeightKg;
        let setCal = s.calibrationSource;
        let setLabel = s.setupLabel;
        if (isFreeWeight && setCal === 'EFFORT_ONLY') {
          setCal = 'ANCHOR_PRIOR';
          if (setLabel === 'Pick moderate') setLabel = null;
          didChange = true;
        }
        if (ex.equipment === 'dumbbell' && usesTwoDumbbells(ex)) {
          const fixedT = repairSetWeightIfCombined(tw, exMeta);
          if (fixedT !== undefined) tw = fixedT;
          if (aw !== undefined) {
            const fixedA = repairSetWeightIfCombined(aw, exMeta);
            if (fixedA !== undefined) aw = fixedA;
          }
        }
        if (isWorkingSet(s) && exFloorKg > 0 && tw > 0 && tw < exFloorKg - 0.05) {
          tw = snapLoadKg(exFloorKg, unit, ex.equipment, exFloorKg);
          if (aw !== undefined) aw = tw;
          didChange = true;
        }
        if (ex.equipment === 'dumbbell' && unit === 'kg') {
          if (tw > 0) {
            const snappedT = snapLoadKg(tw, 'kg', 'dumbbell', isWorkingSet(s) ? exFloorKg : 0);
            if (Math.abs(snappedT - tw) > 0.01) {
              tw = snappedT;
              didChange = true;
            }
          }
          if (aw !== undefined && aw > 0) {
            const snappedA = snapLoadKg(aw, 'kg', 'dumbbell', isWorkingSet(s) ? exFloorKg : 0);
            if (Math.abs(snappedA - aw) > 0.01) {
              aw = snappedA;
              didChange = true;
            }
          }
        }
        if (tw !== s.targetWeightKg || aw !== s.actualWeightKg || setCal !== s.calibrationSource || setLabel !== s.setupLabel) {
          exChanged = true;
          activeChanged = true;
          return {
            ...s,
            targetWeightKg: tw,
            ...(s.actualWeightKg !== undefined ? { actualWeightKg: aw } : {}),
            ...(setCal !== s.calibrationSource ? { calibrationSource: setCal } : {}),
            ...(setLabel !== s.setupLabel ? { setupLabel: setLabel } : {}),
          };
        }
        return s;
      });

      // 3b. Repair leaked maxReps > 15 (e.g. 8–20 reps) on loaded compound exercises
      const isLoadedCompound =
        !(ex.isIsolation ?? def?.isIsolation) &&
        ex.equipment !== 'bodyweight' &&
        ex.equipment !== 'weighted_bodyweight' &&
        ex.repTargetType !== 'form_failure';
      const firstWorkingWeight = nextSets.find((s) => isWorkingSet(s))?.targetWeightKg ?? 0;
      const isLegitimatelyCapped =
        ex.continuityRationaleKind === 'COARSE_JUMP_EXPANDED' &&
        activeMaxDbCap != null &&
        firstWorkingWeight >= activeMaxDbCap - 0.1;

      if (isLoadedCompound && ex.maxReps > 15 && !isLegitimatelyCapped) {
        const cleanMin = ex.anchorMinReps ?? def?.defaultRepRange[0] ?? Math.min(ex.minReps || 8, 8);
        const cleanMax = ex.anchorMaxReps ?? def?.defaultRepRange[1] ?? 12;
        if (cleanMax <= 15 && (cleanMin !== ex.minReps || cleanMax !== ex.maxReps)) {
          nextMinReps = cleanMin;
          nextMaxReps = cleanMax;
          if (nextRationale === 'COARSE_JUMP_EXPANDED') {
            nextRationale = undefined;
            nextCoarsePct = undefined;
          }
          exChanged = true;
          activeChanged = true;
          didChange = true;
        }
      }

      const clampedSets = exChanged
        ? nextSets.map((s) => {
            if (!isWorkingSet(s)) return s;
            const tr = Math.min(nextMaxReps, Math.max(nextMinReps, s.targetReps || nextMinReps));
            const ar =
              s.actualReps !== undefined
                ? Math.min(nextMaxReps, Math.max(nextMinReps, s.actualReps))
                : undefined;
            return {
              ...s,
              targetReps: tr,
              ...(s.actualReps !== undefined ? { actualReps: ar } : {}),
            };
          })
        : nextSets;

      if (!exChanged) return ex;
      return {
        ...ex,
        minReps: nextMinReps,
        maxReps: nextMaxReps,
        calibrationSource: nextCalSource,
        setupLabel: nextSetupLabel,
        continuityRationaleKind: nextRationale,
        coarseJumpPct: nextCoarsePct,
        sets: clampedSets,
      };
    });
    if (activeChanged) {
      repairedActive = { ...activeWorkout, exercises: repairedExercises };
    }
  }

  // 4. Rebuild isolated ExerciseProgressionStates cleanly in unified logged-weight Epley convention
  const bwEma = getLatestBodyweightEma(biometrics);
  const rebuiltStates = rebuildIsolatedProgressionStates(repairedWorkouts, seedBodyweightKg(bwEma));
  const statesChanged =
    JSON.stringify(nextProfile.exerciseProgressionStates ?? {}) !== JSON.stringify(rebuiltStates);
  if (statesChanged) {
    nextProfile = {
      ...nextProfile,
      exerciseProgressionStates: rebuiltStates,
    };
    didChange = true;
  }

  return {
    profile: nextProfile,
    workouts: repairedWorkouts,
    activeWorkout: repairedActive,
    didChange,
  };
}

export function migrateRepairCorruptedDumbbellAndRepRangeData(): void {
  const rawProfile = localStorage.getItem(KEYS.PROFILE) || localStorage.getItem(LEGACY_KEYS.PROFILE);
  const rawWorkouts = localStorage.getItem(KEYS.WORKOUTS) || localStorage.getItem(LEGACY_KEYS.WORKOUTS);
  const rawActive = localStorage.getItem(KEYS.ACTIVE_WORKOUT) || localStorage.getItem(LEGACY_KEYS.ACTIVE_WORKOUT);
  const rawBio = localStorage.getItem(KEYS.BIOMETRICS) || localStorage.getItem(LEGACY_KEYS.BIOMETRICS);
  const rawEx = localStorage.getItem(KEYS.EXERCISES) || localStorage.getItem(LEGACY_KEYS.EXERCISES);

  const profile: UserProfile | null = rawProfile ? JSON.parse(rawProfile) : null;
  const workouts: WorkoutSession[] = rawWorkouts ? JSON.parse(rawWorkouts) : [];
  const activeWorkout: WorkoutSession | null = rawActive ? JSON.parse(rawActive) : null;
  const biometrics: BiometricLog[] = rawBio ? JSON.parse(rawBio) : [];
  const exercises: ExerciseDefinition[] = rawEx ? JSON.parse(rawEx) : SEED_EXERCISES;

  if (!profile && !Array.isArray(workouts) && !activeWorkout) return;

  const repaired = repairCorruptedDumbbellAndRepRangeState({
    profile: profile ?? NEW_USER_PROFILE,
    workouts: Array.isArray(workouts) ? workouts : [],
    activeWorkout,
    biometrics: Array.isArray(biometrics) ? biometrics : [],
    exerciseCatalog: Array.isArray(exercises) && exercises.length > 0 ? exercises : SEED_EXERCISES,
  });

  if (profile && repaired.didChange) {
    localStorage.setItem(KEYS.PROFILE, JSON.stringify(repaired.profile));
  }
  if (rawWorkouts && repaired.didChange) {
    localStorage.setItem(KEYS.WORKOUTS, JSON.stringify(repaired.workouts));
  }
  if (rawActive && repaired.activeWorkout && repaired.didChange) {
    localStorage.setItem(KEYS.ACTIVE_WORKOUT, JSON.stringify(repaired.activeWorkout));
  }
  if (repaired.didChange) {
    for (const cacheKey of REBUILDABLE_CACHE_KEYS) {
      localStorage.removeItem(cacheKey);
    }
  }
}

/**
 * v12: one name per exercise. Saved workouts, the active workout, the profile (plans, goals, progression) and
 * the saved catalog move every duplicate exercise onto its catalog id and full name ("Incline BB Bench Press"
 * and "DB Lateral Raise" read as "Incline Barbell Bench Press" and "Dumbbell Lateral Raise"). Sets, weights and
 * dates are untouched; only which exercise they belong to and its name change.
 */
export function consolidateSavedExercises<T extends { exercises: ExerciseDefinition[]; data: unknown[] }>(saved: T): {
  exercises: ExerciseDefinition[];
  data: unknown[];
} {
  const remap = buildExerciseRemap(saved.exercises, saved.data);
  return {
    exercises: saved.exercises.filter((e) => !remap[e.id]),
    data: saved.data.map((d) => (d == null ? d : consolidateExerciseRefs(d, remap))),
  };
}

export function migrateConsolidateExerciseNames(): void {
  const keys = [KEYS.WORKOUTS, KEYS.ACTIVE_WORKOUT, KEYS.PROFILE];
  const read = (k: string): unknown => {
    const raw = localStorage.getItem(k);
    return raw ? JSON.parse(raw) : null;
  };
  const rawExercises = read(KEYS.EXERCISES);
  const out = consolidateSavedExercises({
    exercises: Array.isArray(rawExercises) ? (rawExercises as ExerciseDefinition[]) : [],
    data: keys.map(read),
  });
  keys.forEach((k, i) => {
    if (out.data[i] != null) localStorage.setItem(k, JSON.stringify(out.data[i]));
  });
  if (Array.isArray(rawExercises)) localStorage.setItem(KEYS.EXERCISES, JSON.stringify(out.exercises));
}

export function runStorageMigrations(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const current = parseInt(localStorage.getItem(SCHEMA_VERSION_KEY) || '0', 10) || 0;
    if (current < 4) {
      localStorage.removeItem('whoop_client_secret');
      if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem('whoop_client_secret');
      const rawProfile = localStorage.getItem(KEYS.PROFILE) || localStorage.getItem(LEGACY_KEYS.PROFILE);
      if (rawProfile) {
        const parsed = JSON.parse(rawProfile);
        delete parsed.whoopClientSecret;
        localStorage.setItem(KEYS.PROFILE, JSON.stringify(parsed));
      }
    }
    if (current < 5) {
      removeFabricatedBiometrics();
    }
    if (current < 7) {
      // v6 ran before the daily sync stopped writing all-day heart rate; v7 runs it again.
      removeDayHeartRateFromWorkouts();
    }
    if (current < 8) {
      const raw = localStorage.getItem(KEYS.BIOMETRICS);
      const logs: BiometricLog[] = raw ? JSON.parse(raw) : [];
      if (Array.isArray(logs) && logs.some(isErasePlaceholder)) {
        localStorage.setItem(KEYS.BIOMETRICS, JSON.stringify(logs.filter((l) => !isErasePlaceholder(l))));
      }
    }
    if (current < 9) {
      migrateCombinedDumbbellWeightsToPerHand();
    }
    if (current < 10) {
      migrateRepairCorruptedDumbbellAndRepRangeData();
    }
    if (current < 11) {
      const raw = localStorage.getItem(KEYS.BIOMETRICS);
      const logs: BiometricLog[] = raw ? JSON.parse(raw) : [];
      if (Array.isArray(logs) && logs.some((l) => (l?.abdomenCm ?? 0) > 0)) {
        localStorage.setItem(KEYS.BIOMETRICS, JSON.stringify(foldAbdomenIntoWaist(logs)));
      }
      const rawProfile = localStorage.getItem(KEYS.PROFILE);
      if (rawProfile) {
        const parsed = JSON.parse(rawProfile);
        const folded = foldAbdomenWidget(parsed);
        if (folded !== parsed) localStorage.setItem(KEYS.PROFILE, JSON.stringify(folded));
      }
    }
    if (current < 12) {
      migrateConsolidateExerciseNames();
    }
    if (current < 13) {
      // v13 adds `weekDayChanges` (one week's training-day changes, H1-19): keep it only when well formed.
      const rawProfile = localStorage.getItem(KEYS.PROFILE);
      if (rawProfile) {
        const parsed = JSON.parse(rawProfile);
        if ('weekDayChanges' in parsed) {
          const cleaned = cleanWeekDayChanges(parsed.weekDayChanges);
          if (cleaned) parsed.weekDayChanges = cleaned;
          else delete parsed.weekDayChanges;
          localStorage.setItem(KEYS.PROFILE, JSON.stringify(parsed));
        }
      }
    }
    if (current < 14) {
      // v14 repairs sub-floor unstarted prescriptions, clears bogus EFFORT_ONLY on free weights, and rebuilds
      // isolated progression states ignoring physically impossible sub-barbell/sub-compound-dumbbell sets.
      migrateRepairCorruptedDumbbellAndRepRangeData();
    }
    if (current < STORAGE_SCHEMA_VERSION) {
      localStorage.setItem(SCHEMA_VERSION_KEY, String(STORAGE_SCHEMA_VERSION));
    }
  } catch (e) {
    console.error('Saved data migration failed:', e);
  }
}


/** Fired on `window` when data couldn't be saved even after clearing caches (e.g. storage full). */
export const SAVE_FAILED_EVENT = 'treise-save-failed';
/** Fired on `window` when core training data changes, so opt-in automated encrypted backup can sync. */
export const DATA_CHANGED_EVENT = 'treise-data-changed';
const BACKUP_TRIGGER_KEYS = new Set<string>([
  KEYS.PROFILE,
  KEYS.BIOMETRICS,
  KEYS.WORKOUTS,
  KEYS.EXERCISES,
  KEYS.ACTIVITIES,
  KEYS.NUTRITION,
]);
const MIRRORED_STORAGE_KEYS = new Set<string>([
  KEYS.PROFILE,
  KEYS.BIOMETRICS,
  KEYS.WORKOUTS,
  KEYS.ACTIVE_WORKOUT,
  KEYS.EXERCISES,
  KEYS.ACTIVITIES,
  KEYS.DISMISSED_ACTIVITIES,
  KEYS.NUTRITION,
]);
const IDB_MIRROR_DB_NAME = 'treise_idb_mirror_v1';
const IDB_MIRROR_STORE_NAME = 'kv';
const memoryIdbMirror = new Map<string, string>();

function openMirrorIndexedDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined' || !indexedDB || typeof indexedDB.open !== 'function') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_MIRROR_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_MIRROR_STORE_NAME)) {
          db.createObjectStore(IDB_MIRROR_STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Mirrors core localStorage writes asynchronously into an on-device IndexedDB backup store
 * (plus in-memory fallback for non-IDB environments) so accidental localStorage eviction
 * can be transparently recovered without external server storage.
 */
export async function mirrorKeyToIndexedDb(key: string, value: string): Promise<void> {
  if (!MIRRORED_STORAGE_KEYS.has(key)) return;
  memoryIdbMirror.set(key, value);
  const db = await openMirrorIndexedDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_MIRROR_STORE_NAME, 'readwrite');
      tx.objectStore(IDB_MIRROR_STORE_NAME).put(value, key);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      try {
        db.close();
      } catch {
        // Ignore close errors
      }
      resolve();
    }
  });
}

async function readAllMirroredIndexedDbKeys(): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  for (const [k, v] of memoryIdbMirror.entries()) {
    result[k] = v;
  }
  const db = await openMirrorIndexedDb();
  if (!db) return result;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_MIRROR_STORE_NAME, 'readonly');
      const store = tx.objectStore(IDB_MIRROR_STORE_NAME);
      const keysToRead = Array.from(MIRRORED_STORAGE_KEYS);
      let remaining = keysToRead.length;
      if (remaining === 0) {
        db.close();
        resolve(result);
        return;
      }
      for (const k of keysToRead) {
        const req = store.get(k);
        req.onsuccess = () => {
          if (typeof req.result === 'string' && req.result.length > 0) {
            result[k] = req.result;
          }
          remaining--;
          if (remaining === 0) {
            db.close();
            resolve(result);
          }
        };
        req.onerror = () => {
          remaining--;
          if (remaining === 0) {
            db.close();
            resolve(result);
          }
        };
      }
    } catch {
      try {
        db.close();
      } catch {
        // Ignore
      }
      resolve(result);
    }
  });
}

export async function clearIndexedDbMirror(): Promise<void> {
  memoryIdbMirror.clear();
  const db = await openMirrorIndexedDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_MIRROR_STORE_NAME, 'readwrite');
      tx.objectStore(IDB_MIRROR_STORE_NAME).clear();
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      try {
        db.close();
      } catch {
        // Ignore
      }
      resolve();
    }
  });
}

/**
 * Self-heals `localStorage` from the on-device IndexedDB mirror when `localStorage` is empty
 * or missing saved workout/profile history (e.g. after browser cache pressure).
 * Never overwrites non-empty active `localStorage` data.
 */
export async function recoverFromIndexedDbMirror(): Promise<{ recovered: boolean; keys: string[] }> {
  if (typeof localStorage === 'undefined') return { recovered: false, keys: [] };
  const currentWorkoutsRaw = localStorage.getItem(KEYS.WORKOUTS);
  const hasCurrentWorkouts = (() => {
    if (!currentWorkoutsRaw) return false;
    try {
      const parsed = JSON.parse(currentWorkoutsRaw);
      return Array.isArray(parsed) && parsed.length > 0;
    } catch {
      return false;
    }
  })();
  if (hasCurrentWorkouts) {
    return { recovered: false, keys: [] };
  }

  const mirrored = await readAllMirroredIndexedDbKeys();
  const mirroredWorkoutsRaw = mirrored[KEYS.WORKOUTS];
  const hasMirroredWorkouts = (() => {
    if (!mirroredWorkoutsRaw) return false;
    try {
      const parsed = JSON.parse(mirroredWorkoutsRaw);
      return Array.isArray(parsed) && parsed.length > 0;
    } catch {
      return false;
    }
  })();
  const hasMirroredOnboardedProfile = (() => {
    const raw = mirrored[KEYS.PROFILE];
    if (!raw) return false;
    try {
      const parsed = JSON.parse(raw);
      return Boolean(parsed && parsed.onboardingCompleted === true);
    } catch {
      return false;
    }
  })();

  if (!hasMirroredWorkouts && !hasMirroredOnboardedProfile) {
    return { recovered: false, keys: [] };
  }

  const restoredKeys: string[] = [];
  for (const key of MIRRORED_STORAGE_KEYS) {
    const val = mirrored[key];
    if (typeof val === 'string' && val.length > 0) {
      try {
        localStorage.setItem(key, val);
        restoredKeys.push(key);
        if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
          try {
            window.dispatchEvent(new StorageEvent('storage', { key, newValue: val }));
          } catch {
            // Some environments disallow constructing StorageEvent without init dict
          }
        }
      } catch {
        // Ignore quota failure during recovery
      }
    }
  }
  return { recovered: restoredKeys.length > 0, keys: restoredKeys };
}
/** Caches that can be rebuilt (written AI notes); cleared first when storage is full. */
const REBUILDABLE_CACHE_KEYS = [
  'treise_exercise_notes_v1',
  'treise_exercise_notes_v2',
  'treise_identity_message_v1',
  'treise_workout_summary_v1',
  'treise_goals_summary_v1',
  'treise_composition_insight_v1',
  'treise_ai_rejected_v1',
  'treise_telemetry_v1',
];

/**
 * Saves one key. If storage is full, clears the rebuildable caches and tries once more; if it still
 * fails, tells the app so the athlete can be warned instead of losing data silently.
 */
function persist(key: string, value: string): boolean {
  if (typeof localStorage === 'undefined') return false;
  const emitWindowEvent = (eventName: string) => {
    if (
      typeof window !== 'undefined'
      && typeof window.dispatchEvent === 'function'
      && typeof CustomEvent === 'function'
    ) {
      window.dispatchEvent(new CustomEvent(eventName, { detail: { key } }));
    }
  };
  const emitChanged = () => {
    if (BACKUP_TRIGGER_KEYS.has(key)) emitWindowEvent(DATA_CHANGED_EVENT);
  };
  try {
    localStorage.setItem(key, value);
    void mirrorKeyToIndexedDb(key, value);
    emitChanged();
    return true;
  } catch {
    try {
      REBUILDABLE_CACHE_KEYS.forEach((k) => localStorage.removeItem(k));
      localStorage.setItem(key, value);
      void mirrorKeyToIndexedDb(key, value);
      emitChanged();
      return true;
    } catch (e) {
      console.error(`Failed to save ${key}:`, e);
      emitWindowEvent(SAVE_FAILED_EVENT);
      return false;
    }
  }
}

/**
 * Asks the browser to keep Treise's data even when the device is low on space or the site
 * hasn't been opened for a while. Safe to call repeatedly; returns whether storage is persistent.
 */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.persist) return false;
    if (await navigator.storage.persisted()) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

function getItemWithFallback(key: keyof typeof LEGACY_KEYS): string | null {
  if (typeof localStorage === 'undefined') return null;
  return localStorage.getItem(KEYS[key]) || localStorage.getItem(LEGACY_KEYS[key]);
}

export function loadAuthUser(): AuthUser | null {
  try {
    const raw = getItemWithFallback('AUTH_USER');
    if (raw) return JSON.parse(raw);
  } catch (e) {
    console.error('Failed to load auth user:', e);
  }
  return null;
}

export function saveAuthUser(user: AuthUser | null): void {
  try {
    if (user) {
      localStorage.setItem(KEYS.AUTH_USER, JSON.stringify(user));
    } else {
      localStorage.removeItem(KEYS.AUTH_USER);
    }
  } catch (e) {
    console.error('Failed to save auth user:', e);
  }
}

export function clearAuthUser(): void {
  saveAuthUser(null);
}

export function loadProfile(): UserProfile {
  try {
    const raw = getItemWithFallback('PROFILE');
    if (raw) {
      // XP, levels and the leaderboard were removed; drop their old saved fields.
      const { currentXp: _xp, level: _level, leaderboardOptIn: _opt, leaderboardDisplayName: _name, ...parsed } =
        JSON.parse(raw) as UserProfile & Record<string, unknown>;
      return {
        ...NEW_USER_PROFILE,
        ...parsed,
        whoopClientId: parsed.whoopClientId || NEW_USER_PROFILE.whoopClientId,
        programType: normalizeProgramType(parsed.programType),
        activeLocation: parsed.activeLocation || 'gym',
        availableLocations: parsed.availableLocations || ['gym', 'home', 'travel'],
        homeEquipment: parsed.homeEquipment || [],
      };
    }
  } catch (e) {
    console.error('Failed to load profile:', e);
  }
  return {
    ...NEW_USER_PROFILE,
    onboardingCompleted: false,
  };
}

/**
 * Only the two 6-week plans are offered now. Profiles on an older split (PPL, Upper/Lower, Full Body)
 * move to the starter plan; their saved workouts are kept.
 */
export function normalizeProgramType(programType?: ProgramSplitType): ProgramSplitType {
  if (
    programType === 'muscle_building_6wk' ||
    programType === 'starter_2day' ||
    programType === 'starter_4day' ||
    (typeof programType === 'string' && programType.startsWith('custom:'))
  ) {
    return programType;
  }
  return 'starter_6wk';
}

export function saveProfile(profile: UserProfile): void {
  persist(KEYS.PROFILE, JSON.stringify(profile));
}

export function loadBiometrics(): BiometricLog[] {
  try {
    const raw = getItemWithFallback('BIOMETRICS');
    if (raw) return JSON.parse(raw);
  } catch (e) {
    console.error('Failed to load biometrics:', e);
  }
  return [];
}

export function saveBiometrics(logs: BiometricLog[]): void {
  persist(KEYS.BIOMETRICS, JSON.stringify(logs));
}

export function loadWorkouts(): WorkoutSession[] {
  try {
    const raw = getItemWithFallback('WORKOUTS');
    if (raw) return (JSON.parse(raw) as WorkoutSession[]).map((w) => withPlanWorkoutName(w));
  } catch (e) {
    console.error('Failed to load workouts:', e);
  }
  return [];
}

export function saveWorkouts(workouts: WorkoutSession[]): void {
  persist(KEYS.WORKOUTS, JSON.stringify(workouts));
}

export function loadActiveWorkout(): WorkoutSession {
  try {
    const raw = getItemWithFallback('ACTIVE_WORKOUT');
    if (raw) return withPlanWorkoutName(JSON.parse(raw));
  } catch (e) {
    console.error('Failed to load active workout:', e);
  }
  const fresh = createTodaysActiveWorkout();
  saveActiveWorkout(fresh);
  return fresh;
}

export function saveActiveWorkout(workout: WorkoutSession): void {
  persist(KEYS.ACTIVE_WORKOUT, JSON.stringify(workout));
}

export function loadExercises(): ExerciseDefinition[] {
  try {
    const raw = getItemWithFallback('EXERCISES');
    if (raw) {
      const stored = JSON.parse(raw) as ExerciseDefinition[];
      const seedMap = new Map(SEED_EXERCISES.map((s) => [s.id, s]));
      // Enrich stored exercises with latest SEED_EXERCISES metadata and append any new seed exercises
      // A retired duplicate (EXERCISE_ID_MERGES) never comes back from an old saved copy.
      const merged: ExerciseDefinition[] = stored.filter((ex) => !EXERCISE_ID_MERGES[ex.id]).map((ex) => {
        const seed = seedMap.get(ex.id);
        return seed ? { ...ex, ...seed } : ex;
      });
      const existingIds = new Set(merged.map((m) => m.id));
      for (const seed of SEED_EXERCISES) {
        if (!existingIds.has(seed.id)) {
          merged.push(seed);
        }
      }
      saveExercises(merged);
      return merged;
    }
  } catch (e) {
    console.error('Failed to load exercises:', e);
  }
  saveExercises(SEED_EXERCISES);
  return SEED_EXERCISES;
}

export function saveExercises(exercises: ExerciseDefinition[]): void {
  persist(KEYS.EXERCISES, JSON.stringify(exercises));
}

/** How many of the sample athlete's workouts count towards the plan: 10 of 24 puts them in week 3. */
const DEMO_PLAN_WORKOUTS_DONE = 10;
const DEMO_BODYWEIGHT_KG = 82;

export function resetAllToSeedData(): {
  profile: UserProfile;
  biometrics: BiometricLog[];
  workouts: WorkoutSession[];
  activeWorkout: WorkoutSession;
  exercises: ExerciseDefinition[];
} {
  localStorage.clear();
  localStorage.setItem(SCHEMA_VERSION_KEY, String(STORAGE_SCHEMA_VERSION));
  // The sample athlete is partway through the plan: their latest workouts fill its first sessions,
  // so the Workout and Program pages show the same mid-plan story as Progress.
  const profile: UserProfile = { ...SAMPLE_DEMO_PROFILE, programType: 'starter_4day' };
  const biometrics = generateSeedBiometrics();
  const plan = buildStarterPlan(profile.goalPhase, 'lift4');
  const seedWorkouts = generateSeedWorkouts();
  const byDate = [...seedWorkouts].sort((a, b) => (a.completedAt || a.date).localeCompare(b.completedAt || b.date));
  // Replaced with the plan's own workouts, logged as prescribed, so names, exercises and recovery agree.
  const replaced = byDate.slice(-DEMO_PLAN_WORKOUTS_DONE);
  const earlier = seedWorkouts.filter((w) => !replaced.includes(w));
  const planDone: WorkoutSession[] = [];
  replaced.forEach((seed, idx) => {
    const prepared = prepareSessionForAthlete(generatePlanWorkout(plan, plan.templates[idx].workoutNumber), {
      history: [...earlier, ...planDone],
      bodyweightKg: DEMO_BODYWEIGHT_KG,
      readinessState: 'Normal',
      gender: profile.gender,
      experienceLevel: 'intermediate',
      unit: 'kg',
      isProgramPlan: true,
    });
    planDone.push({
      ...prepared,
      id: seed.id,
      date: seed.date,
      completed: true,
      completedAt: seed.completedAt,
      startedAt: seed.startedAt,
      durationMinutes: seed.durationMinutes,
      exercises: prepared.exercises.map((ex) => ({
        ...ex,
        sets: ex.sets.map((s) => ({
          ...s,
          completed: true,
          completedAt: seed.completedAt,
          actualWeightKg: s.targetWeightKg,
          actualReps: s.targetReps,
          actualRir: s.targetRir,
        })),
      })),
    });
  });
  const workouts = [...earlier, ...planDone];
  const activeWorkout = createTodaysActiveWorkout();
  const exercises = SEED_EXERCISES;

  saveProfile(profile);
  saveBiometrics(biometrics);
  saveWorkouts(workouts);
  saveActiveWorkout(activeWorkout);
  saveExercises(exercises);

  return { profile, biometrics, workouts, activeWorkout, exercises };
}

/**
 * Computes all-time best E1RM per strength pillar from completed workouts history
 * Strictly filters to compound benchmark pillar lifts and excludes warmup sets.
 */
/** The best estimated max for one movement, and the set it came from. */
export interface PillarBest {
  e1rmKg: number;
  exerciseId?: string;
  exerciseName?: string;
  reps?: number;
  /** ISO time of the workout. */
  at?: string;
}

/**
 * The lift each strength standard is defined on (Kilgore: back squat below parallel, deadlift,
 * bench press, standing press; Poliquin: supinated chin-up). A best set on one of these, for 5 reps
 * or fewer, is "Tested"; anything else (other variations, higher reps) is "Estimated".
 */
export const STANDARD_TEST_EXERCISE: Partial<Record<StrengthPillar, string>> = {
  Squat: 'ex-barbell-squat',
  Hinge: 'ex-deadlift',
  'Horizontal Push': 'ex-bench-press',
  'Vertical Push': 'ex-ohp',
  'Vertical Pull': 'ex-chinup',
};

/** The lifts that set each standard: the standard lift, and for chin-ups the assisted chin-up too (the same
 * movement with less load; bodyweight minus the help is its estimated max). Other lifts in a movement are listed
 * beside the standard but never set it (calculateBestPillarDetails standardLiftOnly). */
export const STANDARD_LIFT_IDS: Partial<Record<StrengthPillar, string[]>> = {
  ...Object.fromEntries(Object.entries(STANDARD_TEST_EXERCISE).map(([p, id]) => [p, [id as string]])),
  'Vertical Pull': ['ex-chinup', 'ex-assisted-chinup'],
};

export function isTestedBest(pillar: StrengthPillar, best: PillarBest): boolean {
  return Boolean(best.exerciseId) && best.exerciseId === STANDARD_TEST_EXERCISE[pillar] && (best.reps ?? 99) <= 5;
}

/** Best estimated max per movement with the set it came from (same formula as the charts). */
export function calculateBestPillarDetails(
  workouts: WorkoutSession[],
  bodyweightEmaKg: number,
  options: {
    loadedLiftsOnly?: boolean;
    before?: string;
    bodyweightOnDate?: (date: string) => number;
    /** Only the lifts each standard is defined on (STANDARD_LIFT_IDS); rows, with none, keep every lift. */
    standardLiftOnly?: boolean;
  } = {}
): Record<StrengthPillar, PillarBest> {
  const best: Record<StrengthPillar, PillarBest> = {
    Squat: { e1rmKg: 0 },
    Hinge: { e1rmKg: 0 },
    'Horizontal Push': { e1rmKg: 0 },
    'Vertical Push': { e1rmKg: 0 },
    'Horizontal Pull': { e1rmKg: 0 },
    'Vertical Pull': { e1rmKg: 0 },
  };

  for (const w of workouts) {
    if (!w.completed) continue;
    const at = w.completedAt || w.date;
    if (options.before && at && at >= options.before) continue;
    const sessionBw = options.bodyweightOnDate ? options.bodyweightOnDate(w.date) : bodyweightEmaKg;
    for (const ex of w.exercises) {
      if (!isPillarBenchmarkExercise(ex)) continue;
      // "Big 3" style numbers should come from loaded lifts, not push-ups or chin-ups.
      if (options.loadedLiftsOnly && ex.equipment === 'bodyweight') continue;
      const standardLifts = STANDARD_LIFT_IDS[ex.pillar];
      if (options.standardLiftOnly && standardLifts && !standardLifts.includes(ex.exerciseId)) continue;

      for (const s of ex.sets) {
        if (!isDoneWorkingSet(s) || !s.actualReps || s.actualReps <= 0) {
          continue;
        }
        const weight = setWeightKg(s);
        const rir = s.actualRir ?? s.targetRir ?? 2;
        // Same formula and inputs as the Progress tab's strength charts.
        const e1rm = calculateE1RM(
          weight,
          s.actualReps,
          rir,
          ex.equipment,
          ex.isRdl,
          ex.isWeightedCalisthenic,
          sessionBw,
          ex.exerciseId,
          ex.pillar
        );
        if (e1rm > best[ex.pillar].e1rmKg) {
          best[ex.pillar] = { e1rmKg: e1rm, exerciseId: ex.exerciseId, exerciseName: ex.name, reps: s.actualReps, at };
        }
      }
    }
  }
  return best;
}

export function calculateBestPillarE1rms(
  workouts: WorkoutSession[],
  bodyweightEmaKg: number,
  options: { loadedLiftsOnly?: boolean } = {}
): Record<StrengthPillar, number> {
  const details = calculateBestPillarDetails(workouts, bodyweightEmaKg, options);
  return Object.fromEntries(Object.entries(details).map(([k, v]) => [k, v.e1rmKg])) as Record<StrengthPillar, number>;
}

/**
 * Calculates weekly muscle group volume (hard sets count) for current rolling 7-day window.
 * Accumulates exact 0.5 fractional synergist sets and excludes warmup sets.
 */
/** Muscles tracked for weekly hard sets (knowledge-graph keys). */
export const EMPTY_MUSCLE_VOLUME = (): Record<string, number> => ({
  SideDelts: 0,
  Calves: 0,
  RearDelts: 0,
  Back: 0,
  Chest: 0,
  Quads: 0,
  Hamstrings: 0,
  Triceps: 0,
  Biceps: 0,
  Glutes: 0,
  Core: 0,
  FrontDelts: 0,
  Shoulders: 0,
});

/**
 * Credits one exercise's hard sets to the muscles it trains: full credit to the main muscle, half
 * to muscles that help (fractional counting, Pelland et al., 2026).
 */
export function creditMuscleSets(
  volume: Record<string, number>,
  def: ExerciseDefinition | undefined,
  pillar: WorkoutSession['exercises'][number]['pillar'],
  hardSets: number
): void {
  if (hardSets === 0) return;
  if (def) {
    const primary = def.primaryMuscle;
    if (primary === 'Side Delts') {
      volume.SideDelts = (volume.SideDelts || 0) + hardSets;
      volume.Shoulders = (volume.Shoulders || 0) + hardSets;
    } else if (primary === 'Rear Delts') {
      volume.RearDelts = (volume.RearDelts || 0) + hardSets;
      volume.Shoulders = (volume.Shoulders || 0) + hardSets;
    } else if (primary === 'Front Delts') {
      volume.FrontDelts = (volume.FrontDelts || 0) + hardSets;
      volume.Shoulders = (volume.Shoulders || 0) + hardSets;
    } else if (primary === 'Shoulders') {
      volume.Shoulders = (volume.Shoulders || 0) + hardSets;
      volume.FrontDelts = (volume.FrontDelts || 0) + hardSets;
      volume.SideDelts = (volume.SideDelts || 0) + hardSets * 0.5;
    } else {
      volume[primary] = (volume[primary] || 0) + hardSets;
    }
    for (const sec of def.secondaryMuscles ?? []) {
      const secCredit = hardSets * 0.5;
      if (sec === 'Side Delts') {
        volume.SideDelts = (volume.SideDelts || 0) + secCredit;
      } else if (sec === 'Rear Delts') {
        volume.RearDelts = (volume.RearDelts || 0) + secCredit;
      } else if (sec === 'Shoulders') {
        volume.Shoulders = (volume.Shoulders || 0) + secCredit;
        volume.FrontDelts = (volume.FrontDelts || 0) + secCredit;
      } else {
        volume[sec] = (volume[sec] || 0) + secCredit;
      }
    }
    return;
  }
  if (pillar === 'Squat') volume.Quads += hardSets;
  if (pillar === 'Hinge') volume.Hamstrings += hardSets;
  if (pillar === 'Horizontal Push') volume.Chest += hardSets;
  if (pillar === 'Vertical Push') {
    volume.Shoulders += hardSets;
    volume.SideDelts += hardSets;
  }
  if (pillar === 'Horizontal Pull') volume.Back += hardSets;
  if (pillar === 'Vertical Pull') volume.Back += hardSets;
}

/** Hard sets: completed working sets taken within HARD_SET_MAX_RIR (3) reps of failure. */
export function countHardSets(ex: WorkoutSession['exercises'][number]): number {
  return ex.sets.filter((s) => isDoneWorkingSet(s) && (s.actualRir ?? 2) <= HARD_SET_MAX_RIR).length;
}

/** Hard sets per muscle for sessions dated from `fromDate` to `toDate` (inclusive, local dates). */
export function muscleSetsBetween(
  sessions: WorkoutSession[],
  exerciseCatalog: ExerciseDefinition[],
  fromDate: string,
  toDate?: string
): Record<string, number> {
  const exMap = new Map(exerciseCatalog.map((e) => [e.id, e]));
  const volume = EMPTY_MUSCLE_VOLUME();
  for (const w of sessions) {
    if (w.date < fromDate || (toDate && w.date > toDate)) continue;
    for (const ex of w.exercises) creditMuscleSets(volume, exMap.get(ex.exerciseId), ex.pillar, countHardSets(ex));
  }
  // Round to nearest 0.5 set for clean presentation
  for (const key of Object.keys(volume)) {
    volume[key] = Math.round(volume[key] * 2) / 2;
  }
  return volume;
}

/**
 * Weekly hard sets per muscle that a set of plan workouts prescribes, counted exactly like logged
 * sets (creditMuscleSets): what "on plan" means for weekly volume.
 */
export function plannedWeeklyMuscleSets(
  templates: Pick<ProgramWorkoutTemplate, 'exercises' | 'kind'>[],
  exerciseCatalog: ExerciseDefinition[]
): Record<string, number> {
  const exMap = new Map(exerciseCatalog.map((e) => [e.id, e]));
  const volume = EMPTY_MUSCLE_VOLUME();
  for (const t of templates) {
    if (isActiveSlot(t)) continue;
    for (const ex of t.exercises) creditMuscleSets(volume, exMap.get(ex.exerciseId), ex.pillar, ex.sets);
  }
  for (const key of Object.keys(volume)) volume[key] = Math.round(volume[key] * 2) / 2;
  return volume;
}

/**
 * This week of the athlete's active plan: the weekly sets it prescribes per muscle, and the hard sets
 * logged so far in this plan week's workouts. On a plan, "this week" for muscle volume is the plan
 * week (Program → Phase → Week → Workout), not the last 7 calendar days.
 */
export interface PlanWeekVolume {
  planName: string;
  week: number;
  /** The week's role in the block, when the plan says (realisation has fewer sets on purpose). */
  blockPhase?: BlockPhase;
  /** A block week with fewer sets on purpose (lighterBlockWeek): the comfortable start or the deload. */
  lighterWeek?: 'start' | 'deload';
  plannedSets: Record<string, number>;
  /** Hard sets logged since this plan week began (any finished session, and the workout in progress). */
  loggedSets: Record<string, MuscleVolumeBreakdownEntry>;
  /**
   * True when the week's start is known (an earlier plan week, the run's start, or a workout of this
   * week). When false, no workout of this run is done yet, so `loggedSets` holds only a workout in progress.
   */
  anchored: boolean;
  /** Muscles the plan deliberately trains little, with the reason. */
  volumeNotes?: { muscles: string[]; note: string };
}

export function activePlanWeekVolume(
  profile: UserProfile,
  workouts: WorkoutSession[],
  exerciseCatalog: ExerciseDefinition[],
  activities: ActivityLog[] = [],
  /** The workout in progress, counted when it belongs to this plan week. */
  activeWorkout?: WorkoutSession
): PlanWeekVolume | undefined {
  if (!isPlanProgram(profile.programType)) return undefined;
  const plan = resolveActivePlan(profile);
  if (plan.templates.length === 0) return undefined;
  const overview = buildPlanOverview(workouts, plan, activities, profile.planCycleStarts, profile.planStartWorkouts);
  const week = currentPlanWeek(plan, overview);
  const phase = plan.phases.find((p) => week >= p.weeks[0] && week <= p.weeks[1]);
  return {
    planName: plan.name,
    week,
    blockPhase: phase?.blockPhase ?? (plan.blockRirForWeek ? blockPhaseForWeek(week) : undefined),
    lighterWeek: plan.followsBlock ? lighterBlockWeek(week) : (phase?.blockPhase ?? (plan.blockRirForWeek ? blockPhaseForWeek(week) : undefined)) === 'realisation' ? 'deload' : undefined,
    plannedSets: plannedWeeklyMuscleSets(plan.templates.filter((t) => t.week === week), exerciseCatalog),
    ...(() => {
      const window = planWeekSessions(overview, week, workouts, profile.planCycleStarts?.[plan.id], activeWorkout);
      return { loggedSets: muscleVolumeBreakdownOf(window.sessions, exerciseCatalog), anchored: window.anchored };
    })(),
    volumeNotes: plan.volumeNotes,
  };
}

/** A plan week runs within this many days of any of its workouts (a later run of the plan is a different week). */
const PLAN_WEEK_SPAN_DAYS = 10;

/**
 * The plan week a finished workout belongs to, with the hard sets per muscle logged across that week's
 * workouts (it included). The finish report uses it; the plan's current week is activePlanWeekVolume.
 */
export function sessionPlanWeekSets(
  session: WorkoutSession,
  workouts: WorkoutSession[],
  exerciseCatalog: ExerciseDefinition[]
): { week: number; loggedSets: Record<string, MuscleVolumeBreakdownEntry> } | undefined {
  if (!session.planId || !session.programWorkoutNumber || session.planId.startsWith('custom:')) return undefined;
  const plan = getPlanById(session.planId);
  const template = plan.templates.find((t) => t.workoutNumber === session.programWorkoutNumber);
  if (!template) return undefined;
  const inWeek = new Set(plan.templates.filter((t) => t.week === template.week).map((t) => t.workoutNumber));
  const at = new Date(session.completedAt || session.date).getTime();
  const span = PLAN_WEEK_SPAN_DAYS * DAY_MS;
  const sessions = [
    session,
    ...workouts.filter(
      (w) =>
        w.id !== session.id &&
        w.completed &&
        w.planId === session.planId &&
        inWeek.has(w.programWorkoutNumber ?? -1) &&
        Math.abs(new Date(w.completedAt || w.date).getTime() - at) <= span
    ),
  ];
  return { week: template.week, loggedSets: muscleVolumeBreakdownOf(sessions, exerciseCatalog) };
}

/** The plan week the next workout belongs to (1 … the plan's last week). */
function currentPlanWeek(plan: { templates: { week: number }[]; workoutsPerWeek: number }, overview: ReturnType<typeof buildPlanOverview>): number {
  const lastWeek = Math.max(...plan.templates.map((t) => t.week));
  return Math.min(lastWeek, Math.max(1, Math.ceil(overview.nextWorkoutNumber / Math.max(1, plan.workoutsPerWeek))));
}

/** One plan week so far in this run of the plan: the sessions in it, its hard sets per muscle, and its planned sets. */
export interface PlanWeekHistoryEntry {
  week: number;
  /** The day the week ended (the next week's first workout's start), or today for the current week. */
  endDate: string;
  sessions: WorkoutSession[];
  loggedSets: Record<string, MuscleVolumeBreakdownEntry>;
  plannedSets: Record<string, number>;
}

/**
 * Week 1 to the current week of this run of the plan, each counted like activePlanWeekVolume (every
 * session finished in the week's window), so muscle history reads in plan weeks. Off a plan: undefined.
 */
export function planWeekHistory(
  profile: UserProfile,
  workouts: WorkoutSession[],
  exerciseCatalog: ExerciseDefinition[],
  activities: ActivityLog[] = [],
  now: number = Date.now()
): PlanWeekHistoryEntry[] | undefined {
  if (!isPlanProgram(profile.programType)) return undefined;
  const plan = resolveActivePlan(profile);
  if (plan.templates.length === 0) return undefined;
  const overview = buildPlanOverview(workouts, plan, activities, profile.planCycleStarts, profile.planStartWorkouts);
  const current = currentPlanWeek(plan, overview);
  const at = (w: WorkoutSession) => new Date(w.completedAt || w.date).getTime();
  const cycleStart = profile.planCycleStarts?.[plan.id];
  const out: PlanWeekHistoryEntry[] = [];
  for (let week = 1; week <= current; week++) {
    const { sessions } = planWeekSessions(overview, week, workouts, cycleStart, undefined, now);
    const upTo = overview.workouts.filter((w) => w.week <= week && w.session && !w.isActive).map((w) => at(w.session!));
    const end = week < current && upTo.length > 0 ? Math.max(...upTo) : now;
    const inWeek = sessions.filter((s) => at(s) <= end);
    out.push({
      week,
      endDate: localDateString(new Date(end)),
      sessions: inWeek,
      loggedSets: muscleVolumeBreakdownOf(inWeek, exerciseCatalog),
      plannedSets: plannedWeeklyMuscleSets(plan.templates.filter((t) => t.week === week), exerciseCatalog),
    });
  }
  return out;
}

/**
 * The sessions in a plan week: every workout finished since the plan week began (the previous plan
 * week's last workout, or the start of this run of the plan, or 7 days ago when neither is known), so
 * extra sessions outside the plan count too, plus the workout in progress.
 */
function planWeekSessions(
  overview: ReturnType<typeof buildPlanOverview>,
  week: number,
  workouts: WorkoutSession[],
  cycleStart?: string,
  activeWorkout?: WorkoutSession,
  now: number = Date.now()
): { sessions: WorkoutSession[]; anchored: boolean } {
  const at = (w: WorkoutSession) => new Date(w.completedAt || w.date).getTime();
  const earlierWeeks = overview.workouts.filter((w) => w.week < week && w.session && !w.isActive).map((w) => at(w.session!));
  const thisWeek = overview.workouts.filter((w) => w.week === week && w.session && !w.isActive).map((w) => at(w.session!));
  const start =
    earlierWeeks.length > 0
      ? Math.max(...earlierWeeks)
      : cycleStart
      ? new Date(cycleStart).getTime()
      : thisWeek.length > 0
      ? Math.min(...thisWeek) - 1
      : // No workout of this run yet: its first week hasn't begun, so another program's recent workouts aren't its sets
        // (only a workout in progress counts).
        now;
  const finished = workouts.filter((w) => w.completed && at(w) > start);
  const live = activeWorkout && !activeWorkout.completed && !finished.some((w) => w.id === activeWorkout.id) ? [activeWorkout] : [];
  return { sessions: [...finished, ...live], anchored: earlierWeeks.length > 0 || Boolean(cycleStart) || thisWeek.length > 0 };
}

export interface MuscleVolumeBreakdownEntry {
  total: number;
  direct: number;
  fractional: number;
}

/**
 * Credits one exercise's hard sets into separate direct (1.0× primary) and fractional (0.5×
 * synergist) buckets (Pelland et al., 2026), guaranteeing exact parity with
 * `creditMuscleSets` (`direct + fractional === total`).
 */
export function creditMuscleSetsBreakdown(
  breakdown: Record<string, MuscleVolumeBreakdownEntry>,
  def: ExerciseDefinition | undefined,
  pillar: WorkoutSession['exercises'][number]['pillar'],
  hardSets: number
): void {
  if (hardSets === 0) return;
  const add = (key: string, amount: number, kind: 'direct' | 'fractional') => {
    const entry = breakdown[key] ?? { total: 0, direct: 0, fractional: 0 };
    entry[kind] += amount;
    entry.total += amount;
    breakdown[key] = entry;
  };
  if (def) {
    const primary = def.primaryMuscle;
    if (primary === 'Side Delts') {
      add('SideDelts', hardSets, 'direct');
      add('Shoulders', hardSets, 'direct');
    } else if (primary === 'Rear Delts') {
      add('RearDelts', hardSets, 'direct');
      add('Shoulders', hardSets, 'direct');
    } else if (primary === 'Front Delts') {
      add('FrontDelts', hardSets, 'direct');
      add('Shoulders', hardSets, 'direct');
    } else if (primary === 'Shoulders') {
      add('Shoulders', hardSets, 'direct');
      add('FrontDelts', hardSets, 'direct');
      add('SideDelts', hardSets * 0.5, 'fractional');
    } else {
      add(primary, hardSets, 'direct');
    }
    for (const sec of def.secondaryMuscles ?? []) {
      const secCredit = hardSets * 0.5;
      if (sec === 'Side Delts') {
        add('SideDelts', secCredit, 'fractional');
      } else if (sec === 'Rear Delts') {
        add('RearDelts', secCredit, 'fractional');
      } else if (sec === 'Shoulders') {
        add('Shoulders', secCredit, 'fractional');
        add('FrontDelts', secCredit, 'fractional');
      } else {
        add(sec, secCredit, 'fractional');
      }
    }
    return;
  }
  if (pillar === 'Squat') add('Quads', hardSets, 'direct');
  if (pillar === 'Hinge') add('Hamstrings', hardSets, 'direct');
  if (pillar === 'Horizontal Push') add('Chest', hardSets, 'direct');
  if (pillar === 'Vertical Push') {
    add('Shoulders', hardSets, 'direct');
    add('SideDelts', hardSets, 'direct');
  }
  if (pillar === 'Horizontal Pull') add('Back', hardSets, 'direct');
  if (pillar === 'Vertical Pull') add('Back', hardSets, 'direct');
}

/**
 * Returns weekly hard sets broken down into direct (1.0×) and fractional synergist (0.5×) sets
 * per muscle group for live intra-workout visibility and transparent volume accounting.
 */
export function calculateWeeklyMuscleVolumeBreakdown(
  workouts: WorkoutSession[],
  exerciseCatalog: ExerciseDefinition[],
  activeWorkout?: WorkoutSession,
  now: Date = new Date()
): Record<string, MuscleVolumeBreakdownEntry> {
  const fromDate = localDateOffset(-7, now);
  const sessionsToScan = activeWorkout
    ? [activeWorkout, ...workouts.filter((w) => w.id !== activeWorkout.id)]
    : workouts;
  return muscleVolumeBreakdownOf(sessionsToScan.filter((w) => w.date >= fromDate), exerciseCatalog);
}

/** Hard sets per muscle (direct 1.0× and synergist 0.5×) across the given sessions. */
export function muscleVolumeBreakdownOf(
  sessions: WorkoutSession[],
  exerciseCatalog: ExerciseDefinition[]
): Record<string, MuscleVolumeBreakdownEntry> {
  const exMap = new Map(exerciseCatalog.map((e) => [e.id, e]));
  const breakdown: Record<string, MuscleVolumeBreakdownEntry> = {};
  for (const key of Object.keys(EMPTY_MUSCLE_VOLUME())) {
    breakdown[key] = { total: 0, direct: 0, fractional: 0 };
  }
  for (const w of sessions) {
    for (const ex of w.exercises) {
      creditMuscleSetsBreakdown(breakdown, exMap.get(ex.exerciseId), ex.pillar, countHardSets(ex));
    }
  }
  for (const key of Object.keys(breakdown)) {
    const e = breakdown[key];
    e.direct = Math.round(e.direct * 2) / 2;
    e.fractional = Math.round(e.fractional * 2) / 2;
    e.total = Math.round((e.direct + e.fractional) * 2) / 2;
  }
  return breakdown;
}

export function calculateWeeklyMuscleVolume(
  workouts: WorkoutSession[],
  exerciseCatalog: ExerciseDefinition[],
  activeWorkout?: WorkoutSession,
  /** The moment "this week" is counted back from; defaults to now (tests pass a fixed time). */
  now: Date = new Date()
): Record<string, number> {
  const sevenDaysAgo = localDateOffset(-7, now);
  const sessionsToScan = activeWorkout
    ? [activeWorkout, ...workouts.filter((w) => w.id !== activeWorkout.id)]
    : workouts;
  return muscleSetsBetween(sessionsToScan, exerciseCatalog, sevenDaysAgo);
}

export interface TreiseDataBackup {
  appVersion: string;
  schemaVersion?: number;
  exportedAt: string;
  profile: UserProfile;
  biometrics: BiometricLog[];
  workouts: WorkoutSession[];
  activeWorkout: WorkoutSession;
  exercises: ExerciseDefinition[];
  /** Added with active days; older backups don't have it. */
  activities?: ActivityLog[];
  /** Only there once something was saved in Nutrition. */
  nutrition?: NutritionData;
}

export function loadNutrition(): NutritionData {
  try {
    const raw = localStorage.getItem(KEYS.NUTRITION);
    if (raw) return cleanNutrition(JSON.parse(raw)) ?? emptyNutrition();
  } catch (e) {
    console.error('Failed to load nutrition:', e);
  }
  return emptyNutrition();
}

export function saveNutrition(data: NutritionData): void {
  persist(KEYS.NUTRITION, JSON.stringify(data));
}

export function loadActivities(): ActivityLog[] {
  try {
    const raw = localStorage.getItem(KEYS.ACTIVITIES);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    console.error('Failed to load activities:', e);
    return [];
  }
}

export function saveActivities(logs: ActivityLog[]): void {
  persist(KEYS.ACTIVITIES, JSON.stringify(logs));
}

export function loadDismissedActivityIds(): string[] {
  try {
    const raw = localStorage.getItem(KEYS.DISMISSED_ACTIVITIES);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveDismissedActivityIds(ids: string[]): void {
  persist(KEYS.DISMISSED_ACTIVITIES, JSON.stringify(ids.slice(-500)));
}

/**
 * Exports all user data as a portable JSON backup (Google Play Data Portability)
 */
export function exportAllUserDataJSON(): string {
  const payload: TreiseDataBackup = {
    appVersion: '1.0.0',
    schemaVersion: STORAGE_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    profile: loadProfile(),
    biometrics: loadBiometrics(),
    workouts: loadWorkouts(),
    activeWorkout: loadActiveWorkout(),
    exercises: loadExercises(),
    activities: loadActivities(),
    ...(localStorage.getItem(KEYS.NUTRITION) ? { nutrition: loadNutrition() } : {}),
  };
  return JSON.stringify(payload, null, 2);
}

/**
 * Validates and restores a JSON backup
 */
export function importUserDataJSON(rawJson: string): TreiseDataBackup {
  const parsed = JSON.parse(rawJson) as Partial<TreiseDataBackup>;
  if (!parsed || !parsed.profile || !Array.isArray(parsed.workouts)) {
    throw new Error('Invalid Treise backup file format.');
  }

  // XP, levels and the leaderboard were removed; old backups may still carry them.
  const { currentXp: _xp, level: _level, leaderboardOptIn: _opt, leaderboardDisplayName: _name, ...profile } =
    parsed.profile as UserProfile & Record<string, unknown>;
  // Same v11 fold as loading from storage: an older backup's abdomen readings are waist readings.
  const biometrics = foldAbdomenIntoWaist(Array.isArray(parsed.biometrics) ? parsed.biometrics : loadBiometrics());
  const needsDbPerHandMigration = (parsed.schemaVersion ?? 0) < 9;
  const needsV10Repair = (parsed.schemaVersion ?? 0) < 10;
  // Same clean-up as loading from storage, so imported data shows the same everywhere.
  const rawWorkouts = (parsed.workouts as WorkoutSession[]).map((w) => withPlanWorkoutName(w));
  const v9Workouts = needsDbPerHandMigration
    ? rawWorkouts.map(migrateSessionDumbbellWeightsToPerHand)
    : rawWorkouts;
  const rawActive = withPlanWorkoutName(parsed.activeWorkout || createTodaysActiveWorkout());
  const v9Active = needsDbPerHandMigration
    ? migrateSessionDumbbellWeightsToPerHand(rawActive)
    : rawActive;
  const importedExercises: ExerciseDefinition[] = Array.isArray(parsed.exercises) ? parsed.exercises : SEED_EXERCISES;
  profile.programType = normalizeProgramType(profile.programType);
  // Same v13 step as loading from storage: one week's training-day changes kept only when well formed.
  const importedWeekChanges = cleanWeekDayChanges(profile.weekDayChanges);
  if (importedWeekChanges) profile.weekDayChanges = importedWeekChanges;
  else delete profile.weekDayChanges;

  const repaired = needsV10Repair
    ? repairCorruptedDumbbellAndRepRangeState({
        profile,
        workouts: v9Workouts,
        activeWorkout: v9Active,
        biometrics,
        exerciseCatalog: importedExercises,
      })
    : { profile, workouts: v9Workouts, activeWorkout: v9Active };

  const foldedProfile = foldAbdomenWidget(repaired.profile as UserProfile & { progressWidgets?: string[] }) as UserProfile;
  // Same v12 step as loading from storage: one name per exercise.
  const consolidated =
    (parsed.schemaVersion ?? 0) < 12
      ? consolidateSavedExercises({
          exercises: importedExercises,
          data: [repaired.workouts, repaired.activeWorkout || v9Active, foldedProfile],
        })
      : { exercises: importedExercises, data: [repaired.workouts, repaired.activeWorkout || v9Active, foldedProfile] };
  const exercises = consolidated.exercises;
  const workouts = consolidated.data[0] as WorkoutSession[];
  const activeWorkout = consolidated.data[1] as WorkoutSession;
  const finalProfile = consolidated.data[2] as UserProfile;

  saveProfile(finalProfile);
  saveBiometrics(biometrics);
  saveWorkouts(workouts);
  saveActiveWorkout(activeWorkout);
  saveExercises(exercises);
  localStorage.setItem(SCHEMA_VERSION_KEY, String(STORAGE_SCHEMA_VERSION));
  const activities = Array.isArray(parsed.activities) ? (parsed.activities as ActivityLog[]) : loadActivities();
  saveActivities(activities);
  // A backup from before Nutrition, or without it, leaves what's on this phone alone.
  const nutrition = cleanNutrition(parsed.nutrition);
  if (nutrition) saveNutrition(nutrition);

  return {
    appVersion: parsed.appVersion || '1.0.0',
    exportedAt: parsed.exportedAt || new Date().toISOString(),
    profile: finalProfile,
    biometrics,
    workouts,
    activeWorkout,
    exercises,
    activities,
    ...(nutrition ? { nutrition } : {}),
  };
}

/**
 * Permanently erases all personal, workout, biometric, and OAuth data from the device
 * (Mandatory for Google Play Store User Data & Account Deletion Policy compliance)
 */
export function permanentlyEraseAllUserData() {
  try {
    Object.values(KEYS).forEach((k) => localStorage.removeItem(k));
    Object.values(LEGACY_KEYS).forEach((k) => localStorage.removeItem(k));
    localStorage.removeItem('treise_renpho_devices_v1');
    localStorage.removeItem('treise_telemetry_v1');
    localStorage.removeItem(NUTRITION_PHONE_KEY);
    clearDriveSessionCredentials();
    void clearIndexedDbMirror();
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem('fitbit_code_verifier');
      sessionStorage.removeItem('fitbit_oauth_state');
      sessionStorage.removeItem('whoop_code_verifier');
      sessionStorage.removeItem('whoop_oauth_state');
    }
  } catch (e) {
    console.error('Failed to clear storage:', e);
  }

  const todayStr = localDateString();
  const cleanProfile: UserProfile = {
    name: 'Athlete',
    gender: 'male',
    age: 25,
    heightCm: 175,
    goalPhase: 'Lean Bulk',
    mesocycleWeek: 1,
    streakDays: 0,
    lastWorkoutDate: todayStr,
    wearableSource: null,
    fitbitConnected: false,
    whoopConnected: false,
    healthConnectConnected: false,
    maxHr: 190,
    restingHrBaseline: 58,
  };

  // Erased means empty: no placeholder weight, heart rate or sleep (same as a fresh install).
  const cleanBiometrics: BiometricLog[] = [];

  const cleanWorkouts: WorkoutSession[] = [];
  const cleanActive = createTodaysActiveWorkout();

  saveProfile(cleanProfile);
  saveBiometrics(cleanBiometrics);
  saveWorkouts(cleanWorkouts);
  saveActiveWorkout(cleanActive);
  saveExercises(SEED_EXERCISES);
  localStorage.setItem(SCHEMA_VERSION_KEY, String(STORAGE_SCHEMA_VERSION));

  return {
    profile: cleanProfile,
    biometrics: cleanBiometrics,
    workouts: cleanWorkouts,
    activeWorkout: cleanActive,
    exercises: SEED_EXERCISES,
  };
}

