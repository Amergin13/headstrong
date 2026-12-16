/**
 * Suite 88: Multi-Scenario Prescription Integrity (Weights, Reps, Sets, Warmups & RIR)
 *
 * End-to-end behavioural verification across:
 * 1. Physical implement minimum floors (20 kg / 45 lb Olympic barbells, 10 kg / 25 lb EZ-bars,
 *    4–5 kg / 10 lb compound dumbbells, 2 kg / 5 lb isolation dumbbells) across kg & lb and stale inventories.
 * 2. Importer & self-healing guards against the "2 kg Barbell Bench Press & Dumbbell Row" failure modes
 *    (TrainHeroic note deltas like "Up 2 kg", +2 kg weighted chin-up multi-option disambiguation,
 *    ambiguous "Max Reps"/"Workload"/"Deload" CSV columns, inline swap contamination in spreadsheets,
 *    and v14 storage migration + corrupted-anchor skipping).
 * 3. Full matrix of athlete profiles × built-in/imported plans × standard splits × locations (Gym, Home gear
 *    combinations, Travel), live Day-1 Gym -> Home -> Travel -> Gym overlays, and free-weight ↔ machine swaps.
 * 4. Longitudinal 6-week block progression: Week 1 calibration -> Week 2 calibrated conversion -> Week 3–4
 *    double progression (top-of-range step-up, mid-range +1 rep, 0-RIR grind hold, below-range step-down
 *    clamped at bar floor) -> Week 5 intensification -> Week 6 realisation deload -> Cycle 2 anchor skip,
 *    Amber Shield hold + 1-tap 5% lighter modulation, Set-1 recalibration, and >= 14-day return-from-gap.
 */
import { getPlanById, savedPlanToTrainingPlan } from '../trainingPlans';
import { generatePlanWorkout } from '../muscleBuildingProgram';
import {
  adaptWorkoutSessionToLocation,
  generateSmartWorkoutSession,
  getTemplateDefaultWeight,
} from '../../services/workoutGenerator';
import {
  newExerciseSession,
  prepareAddedExercise,
  prepareSessionForAthlete,
  recordSetUpdate,
  swapExerciseInWorkout,
} from '../../services/sessionPreparation';
import {
  applyEnvironmentOverlayToSession,
  createOverlayForTrainingLocation,
} from '../continuityEngine';
import {
  evaluateRepRangeDoubleProgression,
  hasInvertedStraightSetRir,
  lowRecoveryWeightKg,
  minimumImplementWeightKg,
} from '../progressionRules';
import { learnStrengthRatios } from '../loadPersonalization';
import { applyRecoveryModulation } from '../recovery';
import { canPerformExerciseInLocation, findLastCompletedExerciseSession } from '../progression';
import { createDefaultEquipmentInventory, snapWeightToInventory } from '../equipmentInventory';
import { parseCompetitorCsv } from '../../services/competitorCsvImport';
import {
  parseProgramSpreadsheet,
  PHASE_1_BT_SPREADSHEET_CSV,
} from '../../services/spreadsheetProgramImport';
import { rankSwapRecommendations } from '../../services/swapRecommendations';
import { NEW_USER_PROFILE, SEED_EXERCISES } from '../../services/seedData';
import {
  loadActiveWorkout,
  loadProfile,
  runStorageMigrations,
  STORAGE_SCHEMA_VERSION,
} from '../../services/storage';
import { isWorkingSet, setWeightKg } from '../sets';
import { LB_PER_KG, WeightUnit } from '../../utils/units';
import { ExerciseSession, WorkoutSession, WorkoutSet } from '../types';

type AssertFn = (condition: boolean, message: string) => void;

function assertSessionInvariants(
  assert: AssertFn,
  label: string,
  session: WorkoutSession,
  unit: WeightUnit,
  opts: { allowWidowmakerReps?: boolean; allowBodyweightCappedDumbbellSwap?: boolean } = {}
): void {
  const check = (cond: boolean, msg: string) => {
    if (!cond) assert(false, msg);
  };
  for (const ex of session.exercises) {
    const isPureBw = ex.equipment === 'bodyweight' && !ex.isWeightedCalisthenic;
    const isTimed = ex.repTargetType === 'duration' || Boolean(ex.durationSeconds);
    const isFreeWeight = ex.equipment === 'barbell' || ex.equipment === 'dumbbell';
    const isEffortMachine =
      ex.calibrationSource === 'EFFORT_ONLY' && (ex.equipment === 'cable' || ex.equipment === 'machine');

    if (isFreeWeight && ex.calibrationSource === 'EFFORT_ONLY') {
      assert(false, `${label}: free-weight ${ex.name} (${ex.equipment}) must never use machine EFFORT_ONLY`);
    }

    const isStandingBwCappedSwap =
      Boolean(opts.allowBodyweightCappedDumbbellSwap) &&
      ex.equipment === 'dumbbell' &&
      /\b(split[- ]?squat|lunge|step[- ]?up|calf|crunch)\b/i.test(`${ex.exerciseId} ${ex.name}`);
    const floorKg =
      isPureBw || ex.isWeightedCalisthenic || ex.isAssisted || isStandingBwCappedSwap
        ? 0
        : minimumImplementWeightKg(ex, unit);
    const warmups = ex.sets.filter((s) => !isWorkingSet(s));
    const working = ex.sets.filter((s) => isWorkingSet(s));

    check(working.length >= 1, `${label}: ${ex.name} must prescribe at least 1 working set`);
    check(
      !hasInvertedStraightSetRir(ex.sets),
      `${label}: ${ex.name} has inverted straight-set RIR (${working.map((s) => s.targetRir).join(' -> ')})`
    );

    const firstWorkingKg = working[0]?.targetWeightKg ?? 0;
    for (let i = 0; i < warmups.length; i++) {
      const w = warmups[i];
      if (!isPureBw && !ex.isWeightedCalisthenic && firstWorkingKg > 0) {
        check(
          w.targetWeightKg < firstWorkingKg - 0.04,
          `${label}: ${ex.name} warmup ${w.targetWeightKg} kg must be strictly lighter than working ${firstWorkingKg} kg`
        );
      }
      if (ex.equipment === 'barbell' && w.targetWeightKg > 0) {
        check(
          w.targetWeightKg >= floorKg - 0.5,
          `${label}: ${ex.name} barbell warmup ${w.targetWeightKg} kg must be >= empty bar ${floorKg.toFixed(1)} kg`
        );
      }
      if (i > 0) {
        check(
          w.targetWeightKg >= warmups[i - 1].targetWeightKg - 0.04,
          `${label}: ${ex.name} warmups must ramp non-decreasingly in load`
        );
      }
    }

    const repCeiling = opts.allowWidowmakerReps ? 60 : 35;
    for (const s of working) {
      check(
        Number.isFinite(s.targetWeightKg) && s.targetWeightKg >= 0,
        `${label}: ${ex.name} set ${s.setNumber} has invalid weight ${s.targetWeightKg}`
      );
      if (!isPureBw && !isEffortMachine && !ex.isWeightedCalisthenic && !ex.isAssisted && !isTimed) {
        check(
          s.targetWeightKg >= floorKg - 0.05,
          `${label}: ${ex.name} (${ex.equipment}) prescribed ${s.targetWeightKg.toFixed(2)} kg below physical floor ${floorKg.toFixed(2)} kg`
        );
      }
      if (!isTimed) {
        check(
          Number.isFinite(s.targetReps) && s.targetReps >= 1 && s.targetReps <= repCeiling,
          `${label}: ${ex.name} set ${s.setNumber} has out-of-bounds targetReps=${s.targetReps}`
        );
      }
      const rir = s.targetRir ?? 2;
      check(
        Number.isFinite(rir) && rir >= 0 && rir <= 4,
        `${label}: ${ex.name} set ${s.setNumber} has out-of-bounds targetRir=${rir}`
      );
      if (unit === 'lb' && s.targetWeightKg > 0) {
        const lb = s.targetWeightKg * LB_PER_KG;
        check(
          Math.abs(lb - Math.round(lb / 5) * 5) <= 0.1,
          `${label}: ${ex.name} lb weight ${lb.toFixed(2)} lb is not a clean 5 lb step`
        );
      }
      if (unit === 'kg' && ex.equipment === 'dumbbell' && s.targetWeightKg > 0) {
        check(
          Math.abs(s.targetWeightKg - Math.round(s.targetWeightKg)) <= 0.02,
          `${label}: ${ex.name} kg dumbbell weight ${s.targetWeightKg} kg must be a whole-kg dumbbell`
        );
      }
    }
  }
}

function completeSessionAsPlanned(
  session: WorkoutSession,
  date: string,
  adjust?: (ex: ExerciseSession, set: WorkoutSet, workingIdx: number) => Partial<WorkoutSet>
): WorkoutSession {
  return {
    ...session,
    date,
    completed: true,
    completedAt: `${date}T18:00:00.000Z`,
    exercises: session.exercises.map((ex) => {
      let wIdx = 0;
      return {
        ...ex,
        sets: ex.sets.map((s) => {
          if (!isWorkingSet(s)) {
            return {
              ...s,
              actualWeightKg: s.targetWeightKg,
              actualReps: s.targetReps,
              actualRir: s.targetRir,
              completed: true,
            };
          }
          const patch = adjust ? adjust(ex, s, wIdx) : {};
          wIdx++;
          return {
            ...s,
            actualWeightKg: s.targetWeightKg,
            actualReps: s.targetReps,
            actualRir: s.targetRir,
            ...patch,
            completed: true,
          };
        }),
      };
    }),
  };
}

export async function runPrescriptionScenariosSuite(assert: AssertFn): Promise<void> {
  console.log(
    '\n[Suite 88] Testing Multi-Scenario Prescription Integrity (Weights, Reps, Sets, Warmups & RIR)...'
  );

  // ---------------------------------------------------------------------------
  // 1. Direct "2 kg Barbell Bench Press & Dumbbell Row" Reproduction & Guards
  // ---------------------------------------------------------------------------
  const thNoteDeltaCsv = [
    'WorkoutTitle,ScheduledDate,RescheduledDate,WorkoutNotes,BlockValue,BlockUnits,BlockInstructions,BlockNotes,ExerciseTitle,ExerciseData,ExerciseNotes',
    // Real earlier session: 176.37 lb-as-kg (= 80 kg) Bench Press, 66.14 lb-as-kg (= 30 kg) SA DB Row, 220.46 lb-as-kg (= 100 kg) Squat
    'Upper Heavy,2026-11-10,,,0.00,,,,Bench Press,"6, 6, 6 rep x 176.37, 176.37, 176.37 kilogram",Solid sets',
    'Upper Heavy,2026-11-10,,,0.00,,,,Pull Up or Chin Up or SA DB Row,"8, 8, 8 rep x 66.14, 66.14, 66.14 kilogram",DB row',
    'Upper Heavy,2026-11-10,,,0.00,,,,Back Squat,"5, 5, 5 rep x 220.46, 220.46, 220.46 kilogram",',
    // Later session where Bench Press was NOT logged (blank right side) with note "Up 2 kg next week",
    // and multi-option slot had a +2 kg (4.41 lb-as-kg) belt chin-up!
    'Upper Followup,2026-11-17,,,0.00,,,,Bench Press,"6, 6, 6 rep x  kilogram",Up 2 kg next week',
    'Upper Followup,2026-11-17,,,0.00,,,,Pull Up or Chin Up or SA DB Row,"5, 5, 5 rep x 4.41, 4.41, 4.41 kilogram",',
  ].join('\n');

  const parsedTh = parseCompetitorCsv(thNoteDeltaCsv, {
    exerciseCatalog: SEED_EXERCISES,
    defaultWeightUnit: 'kg',
  });
  const followupSession = parsedTh.workouts.find((w) => w.date === '2026-11-17');
  const followupBench = followupSession?.exercises.find((e) => e.exerciseId === 'ex-bench-press');
  const followupDbRow = followupSession?.exercises.find((e) => e.exerciseId === 'ex-single-arm-db-row');
  const followupWeightedPullup = followupSession?.exercises.find((e) => e.exerciseId === 'ex-weighted-pullup');

  const plan4d = getPlanById('starter_4day');
  const preparedAfterTh = prepareSessionForAthlete(generatePlanWorkout(plan4d, 1), {
    history: parsedTh.workouts,
    bodyweightKg: 82,
    readinessState: 'Normal',
    gender: 'male',
    experienceLevel: 'intermediate',
    unit: 'kg',
    isProgramPlan: true,
  });
  const benchRxKg = preparedAfterTh.exercises
    .find((e) => e.exerciseId === 'ex-bench-press')!
    .sets.find((s) => isWorkingSet(s))!.targetWeightKg;

  assert(
    followupBench === undefined &&
      followupDbRow === undefined &&
      followupWeightedPullup !== undefined &&
      benchRxKg >= 75,
    `TrainHeroic delta notes ("Up 2 kg next week") and +2 kg belt chin-ups never create 2 kg Bench Press or 2 kg DB Row history (Bench rx=${benchRxKg} kg)`
  );

  // Ambiguous universal CSV headers ("Max Reps", "Deload", "Workload") must never be parsed as weightKg!
  const ambiguousHeadersCsv = [
    'Date,Workout,Exercise,Sets,Reps,Max Reps,Deload,Weight (kg)',
    '2026-11-20,Upper,Barbell Bench Press,3,8,2,2,82.5',
    '2026-11-20,Upper,Single-Arm Dumbbell Row,3,10,2,2,32',
  ].join('\n');
  const parsedAmbiguous = parseCompetitorCsv(ambiguousHeadersCsv, {
    exerciseCatalog: SEED_EXERCISES,
    defaultWeightUnit: 'kg',
  });
  const ambBench = parsedAmbiguous.workouts[0]?.exercises.find((e) => e.exerciseId === 'ex-bench-press');
  const ambRow = parsedAmbiguous.workouts[0]?.exercises.find((e) => e.exerciseId === 'ex-single-arm-db-row');
  assert(
    ambBench?.sets[0]?.actualWeightKg === 82.5 &&
      ambRow?.sets[0]?.actualWeightKg === 32 &&
      parsedAmbiguous.exerciseMaxes.find((m) => m.exerciseId === 'ex-bench-press')?.bestOneRepMaxKg === null,
    `Universal CSV ignores "Max Reps" and "Deload" columns containing "2" (Bench=${ambBench?.sets[0]?.actualWeightKg} kg, Row=${ambRow?.sets[0]?.actualWeightKg} kg)`
  );

  // Corrupted saved phone state (2 kg Bench & 2 kg DB Row in workouts + activeWorkout + progressionStates):
  // findLastCompletedExerciseSession skips impossible 2 kg sets, and v14 migration lifts activeWorkout & clears states.
  const validEarlierSession: WorkoutSession = {
    id: 'w-valid-hist',
    date: '2026-11-10',
    completedAt: '2026-11-10T18:00:00Z',
    name: 'Upper A',
    splitDay: 'Upper',
    completed: true,
    readinessState: 'Normal',
    readinessZScore: 0,
    exercises: [
      {
        id: 'vh-bench',
        exerciseId: 'ex-bench-press',
        name: 'Barbell Bench Press',
        pillar: 'Horizontal Push',
        equipment: 'barbell',
        minReps: 6,
        maxReps: 8,
        sets: [{ id: 'vh-b1', setNumber: 1, targetWeightKg: 80, actualWeightKg: 80, targetReps: 8, actualReps: 8, targetRir: 2, actualRir: 2, completed: true, setType: 'working' }],
      },
      {
        id: 'vh-row',
        exerciseId: 'ex-single-arm-db-row',
        name: 'Single-Arm Dumbbell Row',
        pillar: 'Horizontal Pull',
        equipment: 'dumbbell',
        minReps: 8,
        maxReps: 12,
        sets: [{ id: 'vh-r1', setNumber: 1, targetWeightKg: 32, actualWeightKg: 32, targetReps: 10, actualReps: 10, targetRir: 2, actualRir: 2, completed: true, setType: 'working' }],
      },
    ],
  };
  const corrupted2KgSession: WorkoutSession = {
    ...validEarlierSession,
    id: 'w-corrupt-2kg',
    date: '2026-11-18',
    completedAt: '2026-11-18T18:00:00Z',
    exercises: validEarlierSession.exercises.map((ex) => ({
      ...ex,
      sets: [{ ...ex.sets[0], id: `${ex.id}-2kg`, targetWeightKg: 2, actualWeightKg: 2 }],
    })),
  };
  const benchAnchor = findLastCompletedExerciseSession('ex-bench-press', [corrupted2KgSession, validEarlierSession]);
  const rowAnchor = findLastCompletedExerciseSession('ex-single-arm-db-row', [corrupted2KgSession, validEarlierSession]);
  assert(
    setWeightKg(benchAnchor!.session.sets[0]) === 80 &&
      setWeightKg(rowAnchor!.session.sets[0]) === 32,
    'findLastCompletedExerciseSession skips physically impossible 2 kg Bench Press and 2 kg DB Row rows to preserve real 80 kg / 32 kg anchors'
  );

  // Migration v14 self-heals saved activeWorkout with 2 kg sets / bogus free-weight EFFORT_ONLY and rebuilds progressionStates
  const corruptedSavedActive: WorkoutSession = {
    id: 'w-saved-active-2kg',
    date: '2026-12-14',
    name: 'Upper Body A',
    splitDay: 'Upper',
    completed: false,
    readinessState: 'Normal',
    readinessZScore: 0,
    exercises: [
      {
        id: 'sa-bench',
        exerciseId: 'ex-bench-press',
        name: 'Barbell Bench Press',
        pillar: 'Horizontal Push',
        equipment: 'barbell',
        calibrationSource: 'EFFORT_ONLY',
        setupLabel: 'Pick moderate',
        minReps: 6,
        maxReps: 10,
        sets: [{ id: 'sa-b1', setNumber: 1, targetWeightKg: 2, actualWeightKg: 2, targetReps: 8, actualReps: 8, targetRir: 2, completed: false, setType: 'working', calibrationSource: 'EFFORT_ONLY', setupLabel: 'Pick moderate' }],
      },
      {
        id: 'sa-row',
        exerciseId: 'ex-single-arm-db-row',
        name: 'Single-Arm Dumbbell Row',
        pillar: 'Horizontal Pull',
        equipment: 'dumbbell',
        minReps: 8,
        maxReps: 12,
        sets: [{ id: 'sa-r1', setNumber: 1, targetWeightKg: 2, actualWeightKg: 2, targetReps: 10, actualReps: 10, targetRir: 2, completed: false, setType: 'working' }],
      },
    ],
  };
  localStorage.setItem(
    'treise_profile_v3',
    JSON.stringify({
      ...NEW_USER_PROFILE,
      onboardingCompleted: true,
      exerciseProgressionStates: {
        'ex-bench-press': { exerciseId: 'ex-bench-press', lastLoggedAt: Date.now(), estimated1rmKg: 2.5, lastWorkingWeightKg: 2, lastWorkingReps: 8, lastLoggedRir: 2, calibratedSessionCount: 1 },
      },
    })
  );
  localStorage.setItem('treise_workouts_v3', JSON.stringify([corrupted2KgSession, validEarlierSession]));
  localStorage.setItem('treise_active_workout_v3', JSON.stringify(corruptedSavedActive));
  localStorage.setItem('treise_schema_version', '13');
  runStorageMigrations();
  const healedActive = loadActiveWorkout();
  const healedProfile = loadProfile();
  assert(
    localStorage.getItem('treise_schema_version') === String(STORAGE_SCHEMA_VERSION) &&
      healedActive.exercises[0].sets[0].targetWeightKg >= 20 &&
      healedActive.exercises[0].calibrationSource !== 'EFFORT_ONLY' &&
      healedActive.exercises[1].sets[0].targetWeightKg >= 5 &&
      healedProfile.exerciseProgressionStates?.['ex-bench-press']?.lastWorkingWeightKg === 80,
    `Migration v14 heals saved 2 kg activeWorkout (Bench=${healedActive.exercises[0].sets[0].targetWeightKg} kg, Row=${healedActive.exercises[1].sets[0].targetWeightKg} kg) and restores 80 kg progression state`
  );

  // ---------------------------------------------------------------------------
  // 2. Physical Implement Floors, Cross-Unit Inventory Safety & Ratio Bounds
  // ---------------------------------------------------------------------------
  const kgGymInv = createDefaultEquipmentInventory('gym'); // plateUnit: 'kg'
  const lbSnappedWithStaleKgInv = snapWeightToInventory(
    20,
    'barbell',
    'lb',
    kgGymInv,
    minimumImplementWeightKg({ equipment: 'barbell', exerciseId: 'ex-bench-press', name: 'Barbell Bench Press' }, 'lb')
  );
  assert(
    Math.abs(lbSnappedWithStaleKgInv * LB_PER_KG - 45) < 0.05,
    `lb user with stale kg EquipmentInventory snaps Olympic barbell floor to exact 45 lb (got ${(lbSnappedWithStaleKgInv * LB_PER_KG).toFixed(2)} lb)`
  );

  // 20 kg empty bar never drops to 17.5 kg on missed reps or low-recovery modulation
  const barFloorDrop = evaluateRepRangeDoubleProgression({
    completedWorkingSets: [
      { id: 'bf1', setNumber: 1, targetWeightKg: 20, actualWeightKg: 20, targetReps: 8, actualReps: 5, targetRir: 2, actualRir: 0, completed: true, setType: 'working' },
    ],
    sourcePrescribedSetCount: 2,
    targetSetCount: 2,
    minReps: 8,
    maxReps: 12,
    currentWeightKg: 20,
    equipment: 'barbell',
    exerciseId: 'ex-ohp',
    exerciseName: 'Barbell Overhead Press',
    readinessState: 'Normal',
    unit: 'kg',
  });
  const barLighterToday = lowRecoveryWeightKg(20, 'barbell', 'kg', {
    meta: { equipment: 'barbell', exerciseId: 'ex-ohp', name: 'Barbell Overhead Press' },
  });
  assert(
    barFloorDrop.nextWeightKg === 20 && barLighterToday === 20,
    `20 kg empty Olympic bar never drops below 20 kg on missed reps (${barFloorDrop.nextWeightKg} kg) or lighter-day modulation (${barLighterToday} kg)`
  );

  // Set-1 recalibration on an empty 20 kg Olympic bar never steps Set 2 down to 17.5 kg on an undershot first set
  const emptyBarBenchDef = SEED_EXERCISES.find((e) => e.id === 'ex-bench-press')!;
  const dbRowDef = SEED_EXERCISES.find((e) => e.id === 'ex-single-arm-db-row')!;
  const addedBench = prepareAddedExercise(
    validEarlierSession,
    newExerciseSession(emptyBarBenchDef),
    { history: [], bodyweightKg: 48, gender: 'female', experienceLevel: 'new', readinessState: 'Normal', unit: 'kg', isProgramPlan: true }
  );
  const addedRow = prepareAddedExercise(
    validEarlierSession,
    newExerciseSession(dbRowDef),
    { history: [], bodyweightKg: 48, gender: 'female', experienceLevel: 'new', readinessState: 'Normal', unit: 'kg', isProgramPlan: true }
  );
  const emptyBarSession: WorkoutSession = {
    ...validEarlierSession,
    id: 'w-empty-bar-s1',
    completed: false,
    exercises: [
      {
        ...addedBench,
        calibrationSource: 'ANCHOR_PRIOR',
        sets: addedBench.sets.filter(isWorkingSet).map((s, idx) => ({ ...s, setNumber: idx + 1, targetWeightKg: 20, actualWeightKg: 20 })),
      },
    ],
  };
  const s1Undershot = recordSetUpdate({
    workout: emptyBarSession,
    exerciseSessionId: emptyBarSession.exercises[0].id,
    setId: emptyBarSession.exercises[0].sets[0].id,
    updated: { actualWeightKg: 20, targetWeightKg: 20, actualReps: 3, actualRir: 0, completed: true },
    profile: { ...NEW_USER_PROFILE, gender: 'female', experienceLevel: 'new', weightUnit: 'kg' },
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: 48,
    unit: 'kg',
  });
  const set2AfterUndershootKg = s1Undershot.workout.exercises[0].sets[1]?.targetWeightKg ?? 0;
  const addedBenchWorkingKg = addedBench.sets.find(isWorkingSet)?.targetWeightKg ?? 0;
  const addedRowWorkingKg = addedRow.sets.find(isWorkingSet)?.targetWeightKg ?? 0;
  assert(
    set2AfterUndershootKg >= 20 && addedBenchWorkingKg >= 20 && addedRowWorkingKg >= 5,
    `Set-1 undershoot keeps Olympic bar >= 20 kg (got ${set2AfterUndershootKg} kg) and Add Exercise prescribes Bench=${addedBenchWorkingKg} kg, DB Row=${addedRowWorkingKg} kg`
  );

  // Unilateral DB Row outlier dampening + calibrated catalog baseline
  assert(
    getTemplateDefaultWeight('ex-single-arm-db-row') === 34 &&
      getTemplateDefaultWeight('ex-lat-pulldown') === 70,
    'Catalog fallback weights include Lat Pulldown (70 kg) and calibrated Single-Arm DB Row (34 kg)'
  );
  const ratioCheck = learnStrengthRatios(
    [
      {
        ...validEarlierSession,
        exercises: [
          validEarlierSession.exercises[0], // 80 kg Bench (80 / 92.5 = 0.86)
          {
            ...validEarlierSession.exercises[1],
            sets: [{ ...validEarlierSession.exercises[1].sets[0], targetWeightKg: 40, actualWeightKg: 40 }], // 40 kg SA DB Row
          },
        ],
      },
    ],
    getTemplateDefaultWeight
  );
  assert(
    (ratioCheck.byPillar['Horizontal Pull'] ?? 0) <= 1.25,
    `learnStrengthRatios bounds unilateral Horizontal Pull ratio cleanly (${ratioCheck.byPillar['Horizontal Pull']?.toFixed(2)})`
  );

  // Home with zero equipment or bands never leaks gym-only apparatus (`Weighted Parallel-Bar Dip` / `Glute-Ham Raise`)
  const weightedDipDef = SEED_EXERCISES.find((e) => e.id === 'ex-weighted-dip')!;
  const ghrDef = SEED_EXERCISES.find((e) => e.id === 'ex-ghr')!;
  assert(
    !canPerformExerciseInLocation(weightedDipDef, 'home', []) &&
      !canPerformExerciseInLocation(weightedDipDef, 'home', ['bands']) &&
      !canPerformExerciseInLocation(ghrDef, 'home', ['dumbbells', 'bench']),
    'Gym-only apparatus (Weighted Parallel-Bar Dip, Glute-Ham Raise) never leaks into Home workouts'
  );

  // ---------------------------------------------------------------------------
  // 3. Matrix Audit: Plans × Profiles × Units × Locations × Overlays × Swaps
  // ---------------------------------------------------------------------------
  for (const planId of ['starter_6wk', 'starter_4day', 'muscle_building_6wk'] as const) {
    const plan = getPlanById(planId);
    for (const wNum of [1, 2, 3, 5, 17, 21]) {
      const base = generatePlanWorkout(plan, wNum);
      if (base.exercises.length === 0) continue;
      for (const loc of ['gym', 'home', 'travel'] as const) {
        const gears =
          loc === 'home'
            ? ([['barbell', 'dumbbells', 'bench'], ['dumbbells', 'bench'], ['bands'], []] as const)
            : ([['dumbbells', 'bench']] as const);
        for (const gear of gears) {
          for (const exp of ['new', 'intermediate', 'experienced'] as const) {
            for (const gender of ['male', 'female'] as const) {
              for (const bw of [0, 50, 80, 110]) {
                for (const unit of ['kg', 'lb'] as const) {
                  const placed =
                    loc !== 'gym'
                      ? adaptWorkoutSessionToLocation(base, loc, [...gear], SEED_EXERCISES, [], 'Normal', bw || 80)
                      : base;
                  const prep = prepareSessionForAthlete(placed, {
                    history: [],
                    bodyweightKg: bw,
                    readinessState: 'Normal',
                    gender,
                    experienceLevel: exp,
                    unit,
                    isProgramPlan: true,
                  });
                  assertSessionInvariants(
                    assert,
                    `${planId} W${wNum} ${loc} ${exp} ${gender} bw=${bw} ${unit}`,
                    prep,
                    unit
                  );
                }
              }
            }
          }
        }
      }
    }
  }

  // Standard splits across all 6 block weeks × 3 goals × Normal/Amber Shield × kg/lb
  for (const split of ['Push', 'Pull', 'Legs', 'Upper'] as const) {
    for (let wk = 1; wk <= 6; wk++) {
      for (const goal of ['Lean Bulk', 'Cut / Recomp', 'Maingain'] as const) {
        for (const rd of ['Normal', 'Amber Shield'] as const) {
          for (const unit of ['kg', 'lb'] as const) {
            const raw = generateSmartWorkoutSession(split, [], SEED_EXERCISES, rd, wk, 'gym', ['dumbbells', 'bench'], goal, 80);
            const prep = prepareSessionForAthlete(raw, {
              history: [],
              bodyweightKg: 52,
              readinessState: rd,
              gender: 'female',
              experienceLevel: 'new',
              unit,
              isProgramPlan: false,
            });
            assertSessionInvariants(assert, `Split ${split} wk${wk} ${goal} ${rd} ${unit}`, prep, unit);
            if (goal === 'Maingain') {
              for (const ex of prep.exercises) {
                for (const s of ex.sets.filter(isWorkingSet)) {
                  if (!((s.targetRir ?? 2) >= 2)) {
                    assert(false, `Maingain wk${wk} ${ex.name} keeps >= 2 RIR (got ${s.targetRir})`);
                  }
                }
              }
            }
          }
        }
      }
    }
  }

  // Day-1 live location overlay switch (Gym -> Home -> Travel -> Gym) & cross-equipment swaps
  for (const unit of ['kg', 'lb'] as const) {
    const day1Gym = prepareSessionForAthlete(generatePlanWorkout(plan4d, 1), {
      history: [],
      bodyweightKg: 52,
      readinessState: 'Normal',
      gender: 'female',
      experienceLevel: 'new',
      unit,
      isProgramPlan: true,
    });
    const homeOv = createOverlayForTrainingLocation('home', ['dumbbells', 'bench'], Date.now());
    const travelOv = createOverlayForTrainingLocation('travel', [], Date.now());
    const atHome = applyEnvironmentOverlayToSession({
      session: day1Gym,
      overlay: homeOv,
      exerciseCatalog: SEED_EXERCISES,
      historicalWorkouts: [],
      userBodyweightKg: 52,
      nowMs: Date.now(),
      unit,
    });
    assertSessionInvariants(assert, `Overlay Day1 Gym->Home ${unit}`, atHome, unit);
    const atTravel = applyEnvironmentOverlayToSession({
      session: atHome,
      overlay: travelOv,
      exerciseCatalog: SEED_EXERCISES,
      historicalWorkouts: [],
      userBodyweightKg: 52,
      nowMs: Date.now(),
      unit,
    });
    assertSessionInvariants(assert, `Overlay Day1 Home->Travel ${unit}`, atTravel, unit);
    const backAtGym = applyEnvironmentOverlayToSession({
      session: atTravel,
      overlay: null,
      exerciseCatalog: SEED_EXERCISES,
      historicalWorkouts: [],
      userBodyweightKg: 52,
      nowMs: Date.now(),
      unit,
    });
    assertSessionInvariants(assert, `Overlay Day1 Travel->Gym ${unit}`, backAtGym, unit);

    // Swap every exercise in Upper Body A & Lower Body A (including Cable -> Barbell/DB & Squat -> Bulgarian Split Squat)
    for (const wNum of [1, 2, 3, 4]) {
      const sess = prepareSessionForAthlete(generatePlanWorkout(plan4d, wNum), {
        history: [],
        bodyweightKg: 52,
        readinessState: 'Normal',
        gender: 'female',
        experienceLevel: 'new',
        unit,
        isProgramPlan: true,
      });
      for (const ex of sess.exercises) {
        const ranked = rankSwapRecommendations({
          currentExercise: ex,
          exerciseCatalog: SEED_EXERCISES,
          bodyweightEmaKg: 52,
          location: 'gym',
          homeEquipment: ['dumbbells', 'bench'],
          workouts: [],
          readinessState: 'Normal',
          unit,
        });
        const candidates = ranked.allRanked.slice(0, 4);
        for (const c of candidates) {
          const swapped = swapExerciseInWorkout({
            workout: sess,
            exerciseSessionId: ex.id,
            newDef: c.exercise,
            workouts: [],
            exerciseCatalog: SEED_EXERCISES,
            profile: { ...NEW_USER_PROFILE, gender: 'female', experienceLevel: 'new', weightUnit: unit },
            readinessState: 'Normal',
            bodyweightEmaKg: 52,
            unit,
          });
          if (!swapped) continue;
          assertSessionInvariants(assert, `Swap W${wNum} ${ex.name}->${c.exercise.name} ${unit}`, swapped.workout, unit, {
            allowBodyweightCappedDumbbellSwap: true,
          });

          // If swapped to an unfamiliar cable/machine (`EFFORT_ONLY`), verify Set-1 recalibration prescribes Sets 2+
          const workingAfterSwap = swapped.replacement.sets.filter(isWorkingSet);
          if (swapped.replacement.calibrationSource === 'EFFORT_ONLY' && workingAfterSwap.length >= 2) {
            const set1Weight = unit === 'lb' ? 45 / LB_PER_KG : 25;
            const recorded = recordSetUpdate({
              workout: swapped.workout,
              exerciseSessionId: swapped.replacement.id,
              setId: workingAfterSwap[0].id,
              updated: {
                actualWeightKg: set1Weight,
                targetWeightKg: set1Weight,
                actualReps: swapped.replacement.minReps + 1,
                actualRir: 2,
                completed: true,
              },
              profile: { ...NEW_USER_PROFILE, gender: 'female', experienceLevel: 'new', weightUnit: unit },
              exerciseCatalog: SEED_EXERCISES,
              bodyweightEmaKg: 52,
              unit,
            });
            const recalEx = recorded.workout.exercises.find((e) => e.id === swapped.replacement.id)!;
            const recalWorking = recalEx.sets.filter(isWorkingSet);
            if (!(recorded.recalibration !== null && (recalWorking[1]?.targetWeightKg ?? 0) >= 2.5)) {
              assert(
                false,
                `Set-1 recalibration dials in unfamiliar machine ${c.exercise.name} Sets 2+ (${recalWorking[1]?.targetWeightKg} kg)`
              );
            }
          }
        }
      }
    }
  }

  // Imported Phase 1 BT spreadsheet: inline swap hints ("Leg press 107 x 8", "54 kg push down") never contaminate template defaults
  const btParsed = parseProgramSpreadsheet(PHASE_1_BT_SPREADSHEET_CSV, {
    programName: 'Phase 1 BT',
    exerciseCatalog: SEED_EXERCISES,
  });
  const btPlan = savedPlanToTrainingPlan(btParsed.savedPlan);
  for (let wNum = 1; wNum <= btPlan.templates.length; wNum++) {
    const raw = generatePlanWorkout(btPlan, wNum);
    const prep = prepareSessionForAthlete(raw, {
      history: btParsed.historicalWorkouts,
      bodyweightKg: 82,
      readinessState: 'Normal',
      gender: 'male',
      experienceLevel: 'intermediate',
      unit: 'kg',
      isProgramPlan: true,
    });
    assertSessionInvariants(assert, `Phase1BT W${wNum}`, prep, 'kg', { allowWidowmakerReps: true });
    for (const ex of prep.exercises) {
      if (ex.exerciseId === 'ex-bulgarian-split-squat') {
        assert(
          ex.sets[0].targetWeightKg <= 40,
          `Bulgarian Split Squat is uncontaminated by inline 107 kg Leg Press swap (got ${ex.sets[0].targetWeightKg} kg)`
        );
      }
      if (ex.exerciseId === 'ex-triceps-dip') {
        assert(
          ex.sets[0].targetWeightKg === 0,
          `Bodyweight Triceps dip is uncontaminated by inline 54 kg pushdown swap (got ${ex.sets[0].targetWeightKg} kg)`
        );
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 4. Longitudinal 6-Week Block Simulation (Calibration -> Accumulation -> Intensification -> Realisation -> Cycle 2 & Gap Return)
  // ---------------------------------------------------------------------------
  const starter = getPlanById('starter_6wk');
  const history: WorkoutSession[] = [];

  // Week 1 (Workout 1, Full Body A): New 80 kg male lifter -> Calibration week (2 working sets @ 3 RIR)
  const w1Prep = prepareSessionForAthlete({ ...generatePlanWorkout(starter, 1), date: '2026-10-01' }, {
    history,
    bodyweightKg: 80,
    readinessState: 'Normal',
    gender: 'male',
    experienceLevel: 'new',
    unit: 'kg',
    isProgramPlan: true,
  });
  assertSessionInvariants(assert, 'Longitudinal W1 Calibration', w1Prep, 'kg');
  const w1Bench = w1Prep.exercises.find((e) => e.exerciseId === 'ex-bench-press')!;
  const w1BenchWorking = w1Bench.sets.filter(isWorkingSet);
  assert(
    w1Prep.blockPhase === 'calibration' &&
      w1BenchWorking.length === 2 &&
      w1BenchWorking.every((s) => s.targetRir === 3) &&
      w1BenchWorking[0].targetWeightKg >= 40,
    `Week 1 Calibration prescribes 2 working sets @ 3 RIR (Bench=${w1BenchWorking[0].targetWeightKg} kg)`
  );
  // Athlete settles on 60 kg × 8 @ 3 RIR on Bench Press in Week 1
  history.push(
    completeSessionAsPlanned(w1Prep, '2026-10-01', (ex) =>
      ex.exerciseId === 'ex-bench-press' ? { actualWeightKg: 60, actualReps: 8, actualRir: 3 } : {}
    )
  );

  // Week 2 (Workout 6, Full Body A): 3 full sets @ 2 RIR, Bench calibrated from 60 kg × 8 @ 3 RIR -> >= 60 kg × 6 @ 2 RIR
  const w2Prep = prepareSessionForAthlete({ ...generatePlanWorkout(starter, 6), date: '2026-10-08' }, {
    history,
    bodyweightKg: 80,
    readinessState: 'Normal',
    gender: 'male',
    experienceLevel: 'new',
    unit: 'kg',
    isProgramPlan: true,
  });
  assertSessionInvariants(assert, 'Longitudinal W2 Post-Calibration', w2Prep, 'kg');
  const w2Bench = w2Prep.exercises.find((e) => e.exerciseId === 'ex-bench-press')!;
  const w2BenchWorking = w2Bench.sets.filter(isWorkingSet);
  const w2BenchKg = w2BenchWorking[0].targetWeightKg;
  assert(
    w2BenchWorking.length === 3 &&
      w2BenchWorking[w2BenchWorking.length - 1].targetRir === 2 &&
      w2BenchKg >= 60 &&
      w2BenchKg <= 70,
    `Week 2 converts Week 1 calibration (60×8@3) into 3 sets @ 2 RIR at ${w2BenchKg} kg`
  );
  // Athlete hits top of 6–10 rep range (10, 10, 10 @ 2 RIR) on Bench Press, and mid-range (8, 8, 8) on Squat
  history.push(
    completeSessionAsPlanned(w2Prep, '2026-10-08', (ex, s) =>
      ex.exerciseId === 'ex-bench-press'
        ? { actualReps: ex.maxReps, actualRir: 2 }
        : ex.exerciseId === 'ex-barbell-squat'
        ? { actualReps: Math.min(ex.maxReps - 1, s.targetReps + 1), actualRir: 2 }
        : {}
    )
  );

  // Week 3 (Workout 9, Full Body A): Bench steps up +2.5 kg and resets to minReps; Squat holds load and adds +1 rep on first 2 sets
  const w3Prep = prepareSessionForAthlete({ ...generatePlanWorkout(starter, 9), date: '2026-10-15' }, {
    history,
    bodyweightKg: 80,
    readinessState: 'Normal',
    gender: 'male',
    experienceLevel: 'new',
    unit: 'kg',
    isProgramPlan: true,
  });
  assertSessionInvariants(assert, 'Longitudinal W3 Double Progression', w3Prep, 'kg');
  const w3BenchWorking = w3Prep.exercises.find((e) => e.exerciseId === 'ex-bench-press')!.sets.filter(isWorkingSet);
  const w3SquatWorking = w3Prep.exercises.find((e) => e.exerciseId === 'ex-barbell-squat')!.sets.filter(isWorkingSet);
  assert(
    w3BenchWorking[0].targetWeightKg === w2BenchKg + 2.5 &&
      w3BenchWorking.every((s) => s.targetReps === 6) &&
      w3SquatWorking[0].targetReps > w3SquatWorking[2].targetReps,
    `Week 3 steps Bench up +2.5 kg to ${w3BenchWorking[0].targetWeightKg} kg × 6 and adds reps on Squat (${w3SquatWorking.map((s) => s.targetReps).join('/')})`
  );

  // Amber Shield low-recovery day + 1-tap lighter modulation: holds weight & RIR, lighter drops ~5%, next normal session skips lighter anchor
  const w3Amber = prepareSessionForAthlete({ ...generatePlanWorkout(starter, 9), date: '2026-10-15' }, {
    history,
    bodyweightKg: 80,
    readinessState: 'Amber Shield',
    gender: 'male',
    experienceLevel: 'new',
    unit: 'kg',
    isProgramPlan: true,
  });
  const w3AmberBenchKg = w3Amber.exercises.find((e) => e.exerciseId === 'ex-bench-press')!.sets.filter(isWorkingSet)[0].targetWeightKg;
  const w3Modulated = applyRecoveryModulation(w3Amber, 'kg');
  assertSessionInvariants(assert, 'Longitudinal W3 Lighter Modulated', w3Modulated, 'kg');
  const w3ModBenchKg = w3Modulated.exercises.find((e) => e.exerciseId === 'ex-bench-press')!.sets.filter(isWorkingSet)[0].targetWeightKg;
  assert(
    w3AmberBenchKg === w2BenchKg && w3ModBenchKg < w3AmberBenchKg,
    `Amber Shield holds earned progression (${w3AmberBenchKg} kg) and 1-tap lighter drops ~5% to ${w3ModBenchKg} kg`
  );
  history.push(completeSessionAsPlanned(w3Modulated, '2026-10-15'));

  // Week 4 (Workout 14, Full Body A): Peak accumulation (1 RIR final set, 4 sets on small muscles in Lean Bulk); skips lighter W3 anchor!
  const w4Prep = prepareSessionForAthlete({ ...generatePlanWorkout(starter, 14), date: '2026-10-22' }, {
    history,
    bodyweightKg: 80,
    readinessState: 'Normal',
    gender: 'male',
    experienceLevel: 'new',
    unit: 'kg',
    isProgramPlan: true,
  });
  assertSessionInvariants(assert, 'Longitudinal W4 Peak Accumulation', w4Prep, 'kg');
  const w4BenchWorking = w4Prep.exercises.find((e) => e.exerciseId === 'ex-bench-press')!.sets.filter(isWorkingSet);
  const w4LatRaiseWorking = w4Prep.exercises.find((e) => e.exerciseId === 'ex-db-lateral-raise')!.sets.filter(isWorkingSet);
  assert(
    w4BenchWorking[0].targetWeightKg >= w2BenchKg &&
      w4BenchWorking[w4BenchWorking.length - 1].targetRir === 1 &&
      w4LatRaiseWorking.length === 4,
    `Week 4 skips lighter-day anchor (Bench=${w4BenchWorking[0].targetWeightKg} kg), hits 1 RIR peak effort, and adds 4th set on Lateral Raise`
  );
  history.push(completeSessionAsPlanned(w4Prep, '2026-10-22'));

  // Week 5 (Workout 17, Full Body A): Intensification (-2 rep shift, heavier load)
  const w5Prep = prepareSessionForAthlete({ ...generatePlanWorkout(starter, 17), date: '2026-10-29' }, {
    history,
    bodyweightKg: 80,
    readinessState: 'Normal',
    gender: 'male',
    experienceLevel: 'new',
    unit: 'kg',
    isProgramPlan: true,
  });
  assertSessionInvariants(assert, 'Longitudinal W5 Intensification', w5Prep, 'kg');
  const w5BenchEx = w5Prep.exercises.find((e) => e.exerciseId === 'ex-bench-press')!;
  const w5BenchWorking = w5BenchEx.sets.filter(isWorkingSet);
  const w5BenchKg = w5BenchWorking[0].targetWeightKg;
  assert(
    w5BenchEx.maxReps === 8 && w5BenchKg >= w4BenchWorking[0].targetWeightKg,
    `Week 5 Intensification shifts Bench rep range to ${w5BenchEx.minReps}–${w5BenchEx.maxReps} at ${w5BenchKg} kg`
  );
  history.push(completeSessionAsPlanned(w5Prep, '2026-10-29'));

  // Week 6 (Workout 22, Full Body A): Realisation Deload (halved sets, 3–4 RIR, holds Week 5 load)
  const w6Prep = prepareSessionForAthlete({ ...generatePlanWorkout(starter, 22), date: '2026-11-05' }, {
    history,
    bodyweightKg: 80,
    readinessState: 'Normal',
    gender: 'male',
    experienceLevel: 'new',
    unit: 'kg',
    isProgramPlan: true,
  });
  assertSessionInvariants(assert, 'Longitudinal W6 Realisation Deload', w6Prep, 'kg');
  const w6BenchWorking = w6Prep.exercises.find((e) => e.exerciseId === 'ex-bench-press')!.sets.filter(isWorkingSet);
  assert(
    w6Prep.blockPhase === 'realisation' &&
      w6BenchWorking.length === 2 &&
      w6BenchWorking[0].targetWeightKg === w5BenchKg &&
      (w6BenchWorking[w6BenchWorking.length - 1].targetRir ?? 0) >= 3,
    `Week 6 Realisation halves sets (${w6BenchWorking.length}), holds ${w5BenchKg} kg, and leaves >= 3 RIR`
  );
  history.push(completeSessionAsPlanned(w6Prep, '2026-11-05'));

  // Return after >= 14-day gap (2026-11-25, 20 days after W6): trims 1 working set (never below 1) and holds load
  const gapReturn = prepareSessionForAthlete(
    { ...generatePlanWorkout(starter, 6), date: '2026-11-25' },
    {
      history,
      bodyweightKg: 80,
      readinessState: 'Normal',
      gender: 'male',
      experienceLevel: 'intermediate',
      unit: 'kg',
      isProgramPlan: true,
    }
  );
  assertSessionInvariants(assert, 'Longitudinal Return After 20d Gap', gapReturn, 'kg');
  const gapBenchWorking = gapReturn.exercises.find((e) => e.exerciseId === 'ex-bench-press')!.sets.filter(isWorkingSet);
  assert(
    gapReturn.exercises[0].firstBackAfterDays !== undefined && gapBenchWorking.length === 2,
    `Return after 20-day gap trims 1 working set (3 -> ${gapBenchWorking.length}) while preserving valid loads`
  );

  console.log('✓ Multi-scenario prescription integrity verified across onboarding, imports, swaps, overlays, and 6-week blocks');
}
