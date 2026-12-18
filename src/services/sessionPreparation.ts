import { SEED_BODYWEIGHT_KG, seedBodyweightKg } from '../engine/ema';
import { allowedMoveIndex, orderPrimaryLiftsFirst, withPrimaryLiftsFirstSession } from '../engine/exerciseOrder';
import { isTimedExercise } from '../engine/e1rm';
import {
  EquipmentInventory,
  ExerciseDefinition,
  ActiveSetPrescription,
  ExerciseSession,
  ProgramSlot,
  ReadinessState,
  UserProfile,
  WorkoutSession,
  WorkoutSet,
} from '../engine/types';
import {
  evaluateSingleExerciseContinuitySwap,
  recalibrateSetsAfterSet1,
  resolveActiveOverlay,
  resolveMovementPattern,
  SingleExerciseSwapPreview,
} from '../engine/continuityEngine';
import { snapWeightToInventory } from '../engine/equipmentInventory';
import { getExerciseBiomechanicalMeta } from '../engine/knowledgeGraph';
import { carryLoggedSetForward, personalizeSessionLoads } from '../engine/loadPersonalization';
import { getMovementFamilyLabel, getMovementVectorId, prescribeExerciseSwap, SwapPrescription } from '../engine/progression';
import { repairPairs } from '../engine/sessionLength';
import { calculateWarmupPrescription, generateWarmupSets, isFirstCompoundForPillar } from '../engine/warmup';
import { getTemplateDefaultWeight } from './workoutGenerator';
import { snapLoadKg, WeightUnit } from '../utils/units';
import { isWorkingSet, setWeightKg } from '../engine/sets';
import { maxSwapStartWeightKg } from './swapRecommendations';
import { loadIncrementFor, minimumImplementWeightKg } from '../engine/progressionRules';
import { getPlanById } from '../engine/trainingPlans';
import { daysSinceLastWorkout, isCalibrationWeek, markFirstWorkoutBack, RETURN_AFTER_GAP_DAYS } from '../engine/periodization';

export interface SessionPreparationContext {
  history: WorkoutSession[];
  bodyweightKg: number;
  readinessState: ReadinessState;
  gender?: UserProfile['gender'];
  experienceLevel?: UserProfile['experienceLevel'];
  unit?: WeightUnit;
  /** True for 6-Week Muscle Building Plan sessions (template weights ignore history). */
  isProgramPlan?: boolean;
}

/**
 * Final step for every generated session: personalize weights to this athlete (carry-over from
 * history, learned strength ratios, onboarding calibration) and snap loads to real plates.
 */
export function prepareSessionForAthlete(input: WorkoutSession, ctx: SessionPreparationContext): WorkoutSession {
  const unit = ctx.unit || 'kg';
  // A new lifter's first week finds starting weights; a first workout back after a gap restarts gently.
  // Primary lifts first, whatever order the plan or import wrote (exerciseOrder.ts).
  const ordered = markFirstWorkoutBack(markCalibration(withPrimaryLiftsFirstSession(input), ctx.history), ctx.history);
  // Weights worked out again make any kept gym version out of date.
  const session = { ...ordered, exercises: ordered.exercises.map((ex) => (ex.gymVersion ? { ...ex, gymVersion: undefined } : ex)) };
  const personalized = personalizeSessionLoads(session, {
    history: ctx.history,
    bodyweightKg: ctx.bodyweightKg,
    gender: ctx.gender,
    experienceLevel: ctx.experienceLevel,
    readinessState: ctx.readinessState,
    unit,
    templateDefaultFor: getTemplateDefaultWeight,
    templateReferenceLevel: ctx.isProgramPlan ? 'intermediate' : 'experienced',
    carryOverExactHistory: Boolean(ctx.isProgramPlan),
  });
  // What the weights were prepared for, so a later change in recovery can be noticed.
  const prepared = { ...personalized, readinessState: ctx.readinessState };
  if (unit !== 'lb') return prepared;
  return {
    ...prepared,
    exercises: personalized.exercises.map((ex) => {
      const floorKg =
        !ex.isWeightedCalisthenic && !ex.isAssisted && ex.equipment !== 'bodyweight'
          ? minimumImplementWeightKg(ex, 'lb')
          : 0;
      return {
        ...ex,
        sets: ex.sets.map((s) =>
          s.completed || s.targetWeightKg <= 0
            ? s
            : {
                ...s,
                targetWeightKg: snapLoadKg(s.targetWeightKg, 'lb', ex.equipment, isWorkingSet(s) ? floorKg : 0),
                actualWeightKg: snapLoadKg(setWeightKg(s), 'lb', ex.equipment, isWorkingSet(s) ? floorKg : 0),
              }
        ),
      };
    }),
  };
}

/**
 * Switching kg/lb on a workout not yet started: each weight is rounded to real plates and dumbbells in
 * the new unit, always from the weight as planned, so kg to lb and back changes nothing.
 */
export function replanSessionForUnit(session: WorkoutSession, unit: WeightUnit): WorkoutSession {
  const other: WeightUnit = unit === 'kg' ? 'lb' : 'kg';
  const convert = (ex: ExerciseSession): ExerciseSession => {
    const loaded = !ex.isWeightedCalisthenic && !ex.isAssisted && ex.equipment !== 'bodyweight';
    return {
      ...ex,
      ...(ex.gymVersion ? { gymVersion: convert(ex.gymVersion) } : {}),
      sets: ex.sets.map((s) => {
        const now = setWeightKg(s);
        if (now <= 0) return s;
        const snap = (kg: number, u: WeightUnit) =>
          snapLoadKg(kg, u, ex.equipment, loaded && isWorkingSet(s) ? minimumImplementWeightKg(ex, u) : 0);
        const before = s.weightBeforeUnitSwitchKg;
        // A weight changed by hand since the last switch is the one to keep.
        const planned = before !== undefined && Math.abs(snap(before, other) - now) < 0.01 ? before : now;
        const next = snap(planned, unit);
        return { ...s, targetWeightKg: next, actualWeightKg: next, weightBeforeUnitSwitchKg: planned };
      }),
    };
  };
  return { ...session, exercises: session.exercises.map(convert) };
}

/**
 * True when a plan workout waiting since before a long break should be worked out again as the first
 * workout back (markFirstWorkoutBack): it was prepared when the break had not happened yet.
 */
export function needsFirstBackReplan(session: WorkoutSession, history: WorkoutSession[], today: string): boolean {
  if (session.completed || session.exercises.some((ex) => ex.firstBackAfterDays !== undefined || ex.sets.some((s) => s.completed))) return false;
  const gap = daysSinceLastWorkout(history, today);
  return gap !== undefined && gap >= RETURN_AFTER_GAP_DAYS;
}

/**
 * A new lifter's first week of a block-based plan is calibration (periodization.ts
 * isCalibrationWeek): the session is marked so it reads as calibration everywhere, and so the
 * weights from week 2 come from what the athlete logs in it.
 */
export function markCalibration(session: WorkoutSession, history: WorkoutSession[]): WorkoutSession {
  if (!session.planId || !session.programWorkoutNumber || session.planId.startsWith('custom:')) return session;
  const plan = getPlanById(session.planId);
  if (plan.id !== session.planId || session.programWorkoutNumber > plan.workoutsPerWeek) return session;
  return isCalibrationWeek(history, plan) ? { ...session, blockPhase: 'calibration' } : session;
}

/**
 * Starting weight for an exercise the athlete has never done, added to a session by hand. It comes
 * from the exercise's own default scaled by what the athlete lifts relative to the defaults (like
 * every generated session), never from another exercise's number. Null when the exercise has no
 * known default (a custom exercise or a weighted bodyweight move).
 */
/**
 * A new exercise as it enters today's workout, before any weights: the catalog's rep range (or hold),
 * its movement family and `setsCount` working sets, the last at 1 rep in the tank. The Workout tab's
 * "Add exercise" sheet and the coach's add action both start here, then go through prepareAddedExercise.
 */
export function newExerciseSession(def: ExerciseDefinition, setsCount = 3): ExerciseSession {
  const meta = getExerciseBiomechanicalMeta(def);
  const timed = isTimedExercise(def);
  const holdSeconds = def.defaultDurationSeconds || 45;
  const sets = Math.max(1, Math.min(8, Math.round(setsCount || 3)));
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  return {
    id: `active-ex-${stamp}`,
    exerciseId: def.id,
    name: def.name,
    pillar: def.pillar,
    equipment: def.equipment,
    isRdl: def.isRdl,
    isWeightedCalisthenic: def.isWeightedCalisthenic,
    isIsolation: meta.isIsolation,
    movementFamily: getMovementVectorId(def),
    movementFamilyLabel: getMovementFamilyLabel(def),
    resistanceProfile: meta.resistanceProfile,
    sfrScore: meta.sfrScore,
    minReps: timed ? 1 : def.defaultRepRange[0],
    maxReps: timed ? 1 : def.defaultRepRange[1],
    ...(timed ? { repTargetType: 'duration' as const, durationSeconds: holdSeconds, tempo: `${holdSeconds}sec` } : {}),
    notes: timed
      ? `Hold with controlled tension for ${holdSeconds}s per set.`
      : meta.resistanceProfile === 'lengthened'
      ? 'Focus on a controlled stretch at the bottom of each rep.'
      : 'Keep a steady, controlled pace on every rep.',
    sets: Array.from({ length: sets }, (_, i) => i + 1).map((n) => ({
      id: `s-${stamp}-${n}`,
      setNumber: n,
      targetWeightKg: 0,
      targetReps: timed ? 1 : def.defaultRepRange[0],
      targetRir: n === sets ? 1 : 2,
      ...(timed ? { targetDurationSeconds: holdSeconds, actualDurationSeconds: holdSeconds } : {}),
      completed: false,
      setType: 'working' as const,
    })),
  };
}

/**
 * The one path for an exercise added by hand: whatever weights it arrived with are dropped and the
 * load engine prepares it like any planned exercise (own history, else a start scaled from the
 * athlete's other lifts; warm-ups; low recovery). Used by the Workout tab's "Add exercise" sheet and the
 * coach's add action.
 */
export function prepareAddedExercise(
  session: WorkoutSession,
  exercise: ExerciseSession,
  ctx: SessionPreparationContext
): ExerciseSession {
  const unloaded = {
    ...exercise,
    sets: exercise.sets.map((s) => ({ ...s, targetWeightKg: 0, actualWeightKg: 0 })),
  };
  // Always from the catalog's starting weights scaled by the athlete's other lifts: an added
  // exercise has no template weight to scale, so the off-plan path would start it at 0 kg.
  return prepareSessionForAthlete({ ...session, exercises: [unloaded] }, { ...ctx, isProgramPlan: true }).exercises[0];
}

export function startingWeightForNewExercise(
  session: WorkoutSession,
  exercise: ExerciseSession,
  ctx: SessionPreparationContext
): number | null {
  const prepared = prepareAddedExercise(session, exercise, ctx);
  const weight = prepared.sets.find((s) => isWorkingSet(s))?.targetWeightKg ?? 0;
  return weight > 0 ? weight : null;
}

/**
 * Pure session-exercise builder for confirming an exercise swap (`ExerciseSwapModal`).
 * Preserves already-logged sets on the original exercise, calibrates remaining working sets
 * (including `EFFORT_ONLY`, `ANCHOR_PRIOR`, `OWN_HISTORY`, and timed holds), re-creates warmups
 * only when the replaced exercise had them, and preserves anchor metadata on `'today'` swaps.
 */
export function buildSwappedSessionExercises(params: {
  exercises: ExerciseSession[];
  swappingExerciseId: string;
  newDef: ExerciseDefinition;
  rx: SwapPrescription;
  continuity: SingleExerciseSwapPreview;
  scope: 'today' | 'permanent';
  unit: WeightUnit;
  activeInventory?: EquipmentInventory;
  nowMs?: number;
  /** Athlete bodyweight for the starting-load limit (bodyweight-loaded lifts). */
  bodyweightKg?: number;
}): ExerciseSession[] {
  const {
    exercises,
    swappingExerciseId,
    newDef,
    rx,
    continuity,
    scope,
    unit,
    activeInventory,
    nowMs = Date.now(),
    bodyweightKg = SEED_BODYWEIGHT_KG,
  } = params;
  const usedOwnHistory = rx.usedOwnHistory || continuity.prescription.calibrationSource === 'OWN_HISTORY';
  const meta = getExerciseBiomechanicalMeta(newDef);
  const isPureBw = rx.isPureBodyweight;
  const timed = rx.isTimed;
  const isEffortMachine =
    !timed &&
    continuity.prescription.calibrationSource === 'EFFORT_ONLY' &&
    continuity.targetMetadata.equipmentClass === 'VARIABLE_MACHINE_OR_CABLE';
  const targetFloorKg =
    isPureBw || newDef.isAssisted || newDef.isWeightedCalisthenic
      ? 0
      : minimumImplementWeightKg(newDef, unit, activeInventory);
  const continuitySet1Weight = continuity.prescription.sets[0]?.suggestedWeightKg ?? null;
  const rawTargetWeight =
    isPureBw || isEffortMachine
      ? 0
      : continuitySet1Weight != null && continuitySet1Weight > 0
      ? continuitySet1Weight
      : rx.targetWeightKg;
  const effectiveTargetWeight =
    rawTargetWeight > 0
      ? snapWeightToInventory(rawTargetWeight, newDef.equipment, unit, activeInventory, targetFloorKg)
      : !isPureBw && !isEffortMachine && targetFloorKg > 0
      ? snapWeightToInventory(targetFloorKg, newDef.equipment, unit, activeInventory, targetFloorKg)
      : 0;
  const defaultTargetReps = rx.targetReps;
  const suppressMachineEffortCopy =
    !isEffortMachine && continuity.prescription.calibrationSource === 'EFFORT_ONLY';

  const customNotes = timed
    ? rx.rationale
    : !suppressMachineEffortCopy && continuity.prescription.copy?.tier1
    ? continuity.prescription.copy.tier1
    : rx.tempoCue
    ? `${rx.tempoCue}. ${rx.rationale}.`
    : meta.resistanceProfile === 'lengthened'
    ? `${rx.rationale}. Focus on a controlled stretch at the bottom of each rep.`
    : `${rx.rationale}. Keep a steady, controlled pace on every rep.`;

  return exercises.flatMap((ex, exIdx) => {
    if (ex.id !== swappingExerciseId) return [ex];

    // Logged sets stay on the exercise that was done; only the sets still to do move to the new one.
    const loggedSets = ex.sets.filter((s) => s.completed);
    const setsToDo = ex.sets.filter((s) => !s.completed);
    const workingSetsOnly = setsToDo.filter((s) => isWorkingSet(s));
    if (workingSetsOnly.length === 0) return [ex];

    const calibratedWorkingSets: WorkoutSet[] = workingSetsOnly.map((s, sIdx) => {
      const contSet =
        continuity.prescription.sets[sIdx] ??
        continuity.prescription.sets[continuity.prescription.sets.length - 1];
      const setWeight =
        isPureBw || isEffortMachine
          ? 0
          : contSet?.suggestedWeightKg != null && contSet.suggestedWeightKg > 0
          ? snapWeightToInventory(contSet.suggestedWeightKg, newDef.equipment, unit, activeInventory, targetFloorKg)
          : effectiveTargetWeight;
      let setReps = timed ? 1 : (contSet?.targetRepsMin ?? defaultTargetReps);
      const setRir = timed ? rx.targetRir : Math.max(s.targetRir ?? 2, contSet?.targetRir ?? rx.targetRir);
      // Without the athlete's own history, never start above today's estimate (swapRecommendations.ts
      // maxSwapStartWeightKg): round down to the next real increment, never below the implement's physical floor.
      let startWeight = setWeight;
      // "Calibrate on the first set" applies only to unfamiliar variable machines/cables, never free weights.
      if (!usedOwnHistory && !timed && isEffortMachine) startWeight = 0;
      if (!usedOwnHistory && !timed && startWeight > 0) {
        const cap = maxSwapStartWeightKg({
          source: ex,
          replacement: { ...ex, exerciseId: newDef.id, name: newDef.name, pillar: newDef.pillar, equipment: newDef.equipment, isRdl: newDef.isRdl, isWeightedCalisthenic: newDef.isWeightedCalisthenic, repTargetType: 'reps' },
          reps: setReps,
          rir: setRir,
          bodyweightKg,
        });
        if (cap !== undefined && startWeight > cap) {
          const step = loadIncrementFor(newDef.equipment, unit);
          const rawCapped = Math.max(0, Math.floor(cap / step) * step);
          if (cap <= 0 && newDef.equipment !== 'barbell') {
            startWeight = 0;
          } else {
            startWeight = snapWeightToInventory(Math.max(targetFloorKg, rawCapped), newDef.equipment, unit, activeInventory, targetFloorKg);
            if (rawCapped < targetFloorKg) {
              setReps = Math.max(1, Math.min(setReps, s.targetReps));
            }
          }
        } else if (startWeight < targetFloorKg) {
          startWeight = snapWeightToInventory(targetFloorKg, newDef.equipment, unit, activeInventory, targetFloorKg);
        }
      }
      const effectiveSetCalSource = timed
        ? undefined
        : suppressMachineEffortCopy
        ? 'ANCHOR_PRIOR'
        : (contSet?.calibrationSource ?? continuity.prescription.calibrationSource);
      return {
        ...s,
        setNumber: sIdx + 1,
        targetWeightKg: startWeight,
        actualWeightKg: startWeight,
        targetReps: setReps,
        actualReps: setReps,
        targetRir: setRir,
        actualRir: setRir,
        isWeightEstimated: !timed && (Boolean(contSet?.isWeightEstimated) || startWeight !== setWeight || suppressMachineEffortCopy) && startWeight > 0,
        setupLabel: timed || suppressMachineEffortCopy ? null : (contSet?.setupLabel ?? null),
        calibrationSource: effectiveSetCalSource,
        ...(timed
          ? {
              targetDurationSeconds: rx.targetDurationSeconds || 45,
              actualDurationSeconds: rx.targetDurationSeconds || 45,
            }
          : {
              targetDurationSeconds: undefined,
              actualDurationSeconds: undefined,
            }),
        isWarmup: false,
        setType: 'working' as const,
      };
    });

    const originalWarmupCount = setsToDo.filter((st) => !isWorkingSet(st)).length;
    let calibratedSets: WorkoutSet[] = calibratedWorkingSets;
    if (originalWarmupCount > 0 && !isPureBw && !isEffortMachine && effectiveTargetWeight > 0 && !meta.isIsolation && !timed) {
      const isFirstCompound = isFirstCompoundForPillar(
        {
          pillar: newDef.pillar,
          isIsolation: meta.isIsolation,
          equipment: newDef.equipment,
          isWeightedCalisthenic: newDef.isWeightedCalisthenic,
          name: newDef.name,
          exerciseId: newDef.id,
        },
        exIdx,
        exercises
      );
      const warmupPrescription = calculateWarmupPrescription(
        {
          pillar: newDef.pillar,
          equipment: newDef.equipment,
          isIsolation: meta.isIsolation,
          isWeightedCalisthenic: newDef.isWeightedCalisthenic,
          name: newDef.name,
          exerciseId: newDef.id,
        },
        effectiveTargetWeight,
        isFirstCompound
      );
      const warmupSets = generateWarmupSets(newDef.id, warmupPrescription).slice(-originalWarmupCount);
      calibratedSets = [...warmupSets, ...calibratedWorkingSets].map((st, i) => ({ ...st, setNumber: i + 1 }));
    }

    const isNewLoadedCompound =
      !timed && !isPureBw && !meta.isIsolation && newDef.equipment !== 'bodyweight' && newDef.equipment !== 'weighted_bodyweight';
    const rawMaxAcrossSets = timed
      ? rx.maxReps
      : Math.max(rx.maxReps, ...continuity.prescription.sets.map((p) => p.targetRepsMax));
    const maxRepAcrossSets =
      isNewLoadedCompound &&
      continuity.prescription.rationaleKind !== 'COARSE_JUMP_EXPANDED' &&
      rawMaxAcrossSets > 15 &&
      newDef.defaultRepRange[1] <= 15
        ? Math.max(rx.minReps, newDef.defaultRepRange[1])
        : rawMaxAcrossSets;
    const keepAnchorMeta = scope === 'today' && continuity.anchorDef && continuity.anchorDef.id !== newDef.id;
    const preservedAnchorMin = keepAnchorMeta ? (ex.anchorMinReps ?? continuity.anchorDef?.defaultRepRange[0] ?? ex.minReps) : undefined;
    const preservedAnchorMax = keepAnchorMeta ? (ex.anchorMaxReps ?? continuity.anchorDef?.defaultRepRange[1] ?? ex.maxReps) : undefined;

    const replacement: ExerciseSession = {
      ...ex,
      exerciseId: newDef.id,
      name: newDef.name,
      pillar: newDef.pillar,
      equipment: isPureBw ? 'bodyweight' : newDef.equipment,
      isRdl: newDef.isRdl,
      isWeightedCalisthenic: isPureBw ? false : newDef.isWeightedCalisthenic,
      isAssisted: newDef.isAssisted,
      isIsolation: meta.isIsolation,
      movementFamily: getMovementVectorId(newDef),
      movementFamilyLabel: getMovementFamilyLabel(newDef),
      resistanceProfile: meta.resistanceProfile,
      sfrScore: meta.sfrScore,
      minReps: rx.minReps,
      maxReps: maxRepAcrossSets,
      repTargetType: timed ? 'duration' : 'reps',
      durationSeconds: timed ? rx.targetDurationSeconds : undefined,
      tempo: timed && rx.targetDurationSeconds ? `${rx.targetDurationSeconds}sec` : undefined,
      notes: customNotes,
      athleteNotes: ex.athleteNotes,
      slotId: ex.slotId ?? ex.orderCode ?? ex.id,
      anchorExerciseId: keepAnchorMeta ? continuity.anchorDef!.id : undefined,
      anchorExerciseName: keepAnchorMeta ? continuity.anchorDef!.name : undefined,
      anchorMinReps: preservedAnchorMin,
      anchorMaxReps: preservedAnchorMax,
      anchorReferenceLabel: keepAnchorMeta ? continuity.anchorReferenceLabel : undefined,
      calibrationSource: timed
        ? undefined
        : suppressMachineEffortCopy
        ? 'ANCHOR_PRIOR'
        : continuity.prescription.calibrationSource,
      continuityRationaleKind:
        timed || suppressMachineEffortCopy ? undefined : continuity.prescription.rationaleKind,
      coarseJumpPct: timed ? undefined : continuity.prescription.coarseJumpPct,
      setupLabel: timed || suppressMachineEffortCopy ? undefined : continuity.prescription.setupLabel,
      bodyweightLoadPct: timed ? undefined : continuity.prescription.bodyweightLoadPct,
      leverageTier: timed ? undefined : continuity.targetMetadata.leverageTier,
      isBridgeReentry: false,
      reentryFromLabel: undefined,
      sets: calibratedSets,
    };
    if (loggedSets.length === 0) return [replacement];
    return [{ ...ex, sets: loggedSets }, { ...replacement, id: `${ex.id}-swap-${nowMs}` }];
  });
}


export interface SwapExerciseInWorkoutParams {
  workout: WorkoutSession;
  /** The session exercise (ExerciseSession.id) being replaced. */
  exerciseSessionId: string;
  newDef: ExerciseDefinition;
  /** Saved workouts, for weight carry-over and continuity bridging. */
  workouts: WorkoutSession[];
  exerciseCatalog: ExerciseDefinition[];
  profile: UserProfile;
  readinessState: ReadinessState;
  bodyweightEmaKg: number;
  unit: WeightUnit;
  scope?: 'today' | 'permanent';
  activeInventory?: EquipmentInventory;
  planId?: string;
  /** A prescription already shown to the athlete (the swap sheet's preview). */
  explicitPrescription?: SwapPrescription;
  /** Starting weight when there is no history to carry over. */
  fallbackTargetWeightKg?: number;
  nowMs?: number;
}

/**
 * The one swap action: prescription, continuity bridging (anchor weights, machine calibration) and
 * the rebuilt session. The swap sheet, the coach's swap tool and program-wide swaps all call it,
 * so a swap gives the same starting weights wherever it is made.
 */
export function swapExerciseInWorkout(params: SwapExerciseInWorkoutParams): {
  workout: WorkoutSession;
  replacement: ExerciseSession;
  rx: SwapPrescription;
  continuity: SingleExerciseSwapPreview;
} | null {
  const { workout, exerciseSessionId, newDef, workouts, profile } = params;
  const unit: WeightUnit = params.unit || profile.weightUnit || 'kg';
  const current = workout.exercises.find((e) => e.id === exerciseSessionId);
  if (!current) return null;
  const location = workout.location || profile.activeLocation || 'gym';
  const rx =
    params.explicitPrescription ??
    prescribeExerciseSwap({
      sourceExercise: current,
      targetDef: newDef,
      workouts,
      readinessState: params.readinessState,
      goalPhase: profile.goalPhase,
      bodyweightEmaKg: params.bodyweightEmaKg,
      location,
      unit,
      ...(params.fallbackTargetWeightKg && params.fallbackTargetWeightKg > 0
        ? { fallbackTargetWeightKg: params.fallbackTargetWeightKg }
        : {}),
    });
  const continuity = evaluateSingleExerciseContinuitySwap({
    currentExercise: current,
    replacementDef: newDef,
    historicalWorkouts: workouts,
    exerciseCatalog: params.exerciseCatalog,
    storedProgressionStates: profile.exerciseProgressionStates,
    activeOverlay: resolveActiveOverlay(profile.activeEnvironmentOverlay).active,
    userBodyweightKg: params.bodyweightEmaKg,
    unit,
    planId: params.planId ?? 'default',
    splitDay: workout.splitDay,
  });
  const exercises = buildSwappedSessionExercises({
    exercises: workout.exercises,
    swappingExerciseId: exerciseSessionId,
    newDef,
    rx,
    continuity,
    scope: params.scope ?? 'today',
    unit,
    activeInventory: params.activeInventory,
    nowMs: params.nowMs,
    bodyweightKg: params.bodyweightEmaKg,
  });
  const replacement =
    exercises.find((e) => e.exerciseId === newDef.id && (e.id === exerciseSessionId || e.id.startsWith(`${exerciseSessionId}-swap-`))) ??
    exercises.find((e) => e.exerciseId === newDef.id)!;
  // A swap can turn a secondary lift into a primary one (or back), so the order follows the rule again.
  return { workout: withExerciseOrder(workout, orderPrimaryLiftsFirst(exercises, { codeKey: 'orderCode' })), replacement, rx, continuity };
}

/** What a set-1 recalibration tells the rest bar (shown after the set is ticked). */
export interface SetRecalibration {
  exerciseSessionId: string;
  recalibrationStatus: ReturnType<typeof recalibrateSetsAfterSet1>['restBarStatus'];
  leverageUpgradeNudge: ReturnType<typeof recalibrateSetsAfterSet1>['leverageUpgradeNudge'];
}

/**
 * The one way a set changes in today's workout, whether the athlete ticks it on the Workout tab or tells
 * the coach ("log 80 kg for 8"). A completed working set recalibrates the sets after set 1, or carries
 * the logged weight forward to the sets still to do. Returns the workout, any progression-state patch
 * for the profile, and the recalibration for the rest bar.
 */
export function recordSetUpdate(params: {
  workout: WorkoutSession;
  exerciseSessionId: string;
  setId: string;
  updated: Partial<WorkoutSet>;
  profile: UserProfile;
  exerciseCatalog: ExerciseDefinition[];
  bodyweightEmaKg: number;
  unit: WeightUnit;
}): { workout: WorkoutSession; progressionStates: NonNullable<UserProfile['exerciseProgressionStates']> | null; recalibration: SetRecalibration | null } {
  const { workout, exerciseSessionId, setId, updated, profile, exerciseCatalog, bodyweightEmaKg, unit } = params;
  const activeEnv = resolveActiveOverlay(profile.activeEnvironmentOverlay).active;
  let isolatedStatePatch: NonNullable<UserProfile['exerciseProgressionStates']> | null = null;
  let recalibration: SetRecalibration | null = null;
  const catalogById = new Map(exerciseCatalog.map((d) => [d.id, d]));

  const nextExercises = workout.exercises.map((ex) => {
    if (ex.id !== exerciseSessionId) return ex;

    const updatedSets = ex.sets.map((s) => (s.id === setId ? { ...s, ...updated } : s));

    if (updated.completed) {
      const completedIndex = updatedSets.findIndex((s) => s.id === setId);
      const sourceSet = updatedSets[completedIndex];
      if (sourceSet && isWorkingSet(sourceSet)) {
        const workingIndices = updatedSets
          .map((s, idx) => (isWorkingSet(s) ? idx : -1))
          .filter((idx) => idx >= 0);
        const isFirstWorkingSet = workingIndices[0] === completedIndex;
        const def = catalogById.get(ex.exerciseId);
        const sourceWeight = setWeightKg(sourceSet);
        const sourceReps = sourceSet.actualReps ?? sourceSet.targetReps;
        const sourceRir = sourceSet.actualRir ?? sourceSet.targetRir ?? 2;

        let handledBySet1Recalibration = false;
        if (isFirstWorkingSet && def && !isTimedExercise(ex) && workingIndices.length > 1) {
          const currentPrescriptions: ActiveSetPrescription[] = workingIndices.map((wIdx, k) => {
            const st = updatedSets[wIdx];
            return {
              setNumber: k + 1,
              suggestedWeightKg:
                ex.equipment === 'bodyweight' && !ex.isWeightedCalisthenic
                  ? null
                  : st.targetWeightKg > 0
                  ? st.targetWeightKg
                  : null,
              isWeightEstimated: Boolean(st.isWeightEstimated),
              setupLabel: st.setupLabel ?? ex.setupLabel ?? null,
              targetRepsMin: st.targetReps || ex.minReps,
              targetRepsMax: Math.max(st.targetReps || ex.minReps, ex.maxReps),
              targetRir: st.targetRir ?? 2,
              calibrationSource: st.calibrationSource ?? ex.calibrationSource ?? 'OWN_HISTORY',
            };
          });
          const slot: ProgramSlot = {
            slotId: ex.slotId ?? ex.orderCode ?? 'A1',
            programId: workout.planId ?? 'default',
            workoutDayId: workout.splitDay,
            movementPattern: resolveMovementPattern(def),
            anchorExerciseId: ex.anchorExerciseId ?? ex.exerciseId,
            targetSets: workingIndices.length,
            targetRepMin: ex.minReps,
            targetRepMax: ex.maxReps,
            targetRirInitial: sourceSet.targetRir ?? 2,
            restSeconds: ex.restSeconds ?? (def.isIsolation ? 75 : 120),
          };
          const recal = recalibrateSetsAfterSet1({
            slot,
            targetDef: def,
            currentPrescriptions,
            loggedSet1: {
              weightKg: ex.equipment === 'bodyweight' && !ex.isWeightedCalisthenic ? null : sourceWeight,
              reps: sourceReps,
              rir: sourceRir,
            },
            previousTargetState: profile.exerciseProgressionStates?.[ex.exerciseId] ?? null,
            overlay: activeEnv,
            exerciseCatalog,
            userBodyweightKg: seedBodyweightKg(bodyweightEmaKg),
            unit,
          });

          if (recal.didRecalibrate || recal.leverageUpgradeNudge) {
            handledBySet1Recalibration = true;
            isolatedStatePatch = {
              ...(profile.exerciseProgressionStates ?? {}),
              [ex.exerciseId]: recal.updatedProgressionState,
            };
            recalibration = {
              exerciseSessionId: ex.id,
              recalibrationStatus: recal.restBarStatus,
              leverageUpgradeNudge: recal.leverageUpgradeNudge,
            };

            const firstWorkingIdx = workingIndices[0];
            if (firstWorkingIdx !== undefined && updatedSets[firstWorkingIdx]) {
              updatedSets[firstWorkingIdx] = {
                ...updatedSets[firstWorkingIdx],
                isWeightEstimated: false,
                setupLabel:
                  ex.equipment === 'bodyweight' && !ex.isWeightedCalisthenic
                    ? updatedSets[firstWorkingIdx].setupLabel
                    : null,
                calibrationSource: 'SET_1_RECALIBRATED',
              };
            }

            for (let k = 1; k < workingIndices.length; k++) {
              const wIdx = workingIndices[k];
              const presc = recal.prescriptions[k];
              if (!updatedSets[wIdx].completed && presc) {
                const nextW = presc.suggestedWeightKg ?? 0;
                updatedSets[wIdx] = {
                  ...updatedSets[wIdx],
                  targetWeightKg: nextW,
                  actualWeightKg: nextW,
                  targetReps: presc.targetRepsMin,
                  actualReps: presc.targetRepsMin,
                  targetRir: presc.targetRir,
                  actualRir: presc.targetRir,
                  isWeightEstimated: false,
                  setupLabel: presc.setupLabel,
                  calibrationSource: 'SET_1_RECALIBRATED',
                };
              }
            }

            return {
              ...ex,
              anchorMinReps: recal.coarseJump?.expanded ? (ex.anchorMinReps ?? ex.minReps) : ex.anchorMinReps,
              anchorMaxReps: recal.coarseJump?.expanded ? (ex.anchorMaxReps ?? ex.maxReps) : ex.anchorMaxReps,
              maxReps: recal.coarseJump?.expanded ? recal.coarseJump.expandedRepMax : ex.maxReps,
              setupLabel:
                ex.equipment === 'bodyweight' && !ex.isWeightedCalisthenic ? ex.setupLabel : undefined,
              calibrationSource: 'SET_1_RECALIBRATED' as const,
              continuityRationaleKind: recal.coarseJump?.expanded
                ? 'COARSE_JUMP_EXPANDED'
                : ex.continuityRationaleKind === 'EFFORT_ONLY'
                ? undefined
                : ex.continuityRationaleKind,
              coarseJumpPct: recal.coarseJump?.expanded ? recal.coarseJump.jumpPct : ex.coarseJumpPct,
              sets: updatedSets,
            };
          }
        }

        if (!handledBySet1Recalibration) {
          return { ...ex, sets: carryLoggedSetForward(updatedSets, completedIndex) };
        }
      }
    }

    return {
      ...ex,
      sets: updatedSets,
    };
  });
  const anyCompleted = Boolean(updated.completed);
  return {
    workout: { ...workout, ...(anyCompleted && !workout.startedAt ? { startedAt: new Date().toISOString() } : {}), exercises: nextExercises },
    progressionStates: isolatedStatePatch,
    recalibration,
  };
}

/** Plain numbered order codes ("1", "2"…) follow the list after any change; lettered supersets keep theirs. */
function withExerciseOrder(workout: WorkoutSession, exercises: ExerciseSession[]): WorkoutSession {
  return {
    ...workout,
    exercises: repairPairs(exercises).map((item, idx) => (item.orderCode && /^\d+$/.test(item.orderCode) ? { ...item, orderCode: String(idx + 1) } : item)),
  };
}

/** Adds a prepared exercise to today's workout (the Add exercise sheet and the coach): a primary lift goes after
 * the other primary lifts, a secondary lift at the end. */
export function addExerciseToWorkout(workout: WorkoutSession, exercise: ExerciseSession): WorkoutSession {
  return withExerciseOrder(workout, orderPrimaryLiftsFirst([...workout.exercises, exercise], { codeKey: 'orderCode' }));
}

/**
 * Takes an exercise out of today's workout (Skip today on the card, or asking the coach). Sets already
 * logged are kept, renumbered, so nothing done is lost; with none logged the exercise goes.
 */
export function removeExerciseFromWorkout(workout: WorkoutSession, exerciseSessionId: string): WorkoutSession {
  const target = workout.exercises.find((e) => e.id === exerciseSessionId);
  if (!target) return workout;
  const done = target.sets.filter((s) => s.completed);
  const exercises =
    done.length === 0
      ? workout.exercises.filter((e) => e.id !== exerciseSessionId)
      : workout.exercises.map((e) => (e.id === exerciseSessionId ? { ...e, sets: done.map((s, idx) => ({ ...s, setNumber: idx + 1 })) } : e));
  return withExerciseOrder(workout, exercises);
}

/** Moves an exercise to `toIndex` among the others (asking the coach). A primary lift stays among the primary
 * lifts and a secondary lift among the secondary ones (allowedMoveIndex), so the nearest allowed slot wins. */
export function moveExerciseInWorkout(workout: WorkoutSession, exerciseSessionId: string, toIndex: number): WorkoutSession {
  const movingIndex = workout.exercises.findIndex((e) => e.id === exerciseSessionId);
  const moving = workout.exercises[movingIndex];
  if (!moving) return workout;
  const others = workout.exercises.filter((e) => e.id !== exerciseSessionId);
  const at = allowedMoveIndex(workout.exercises, movingIndex, toIndex);
  return withExerciseOrder(workout, [...others.slice(0, at), moving, ...others.slice(at)]);
}
