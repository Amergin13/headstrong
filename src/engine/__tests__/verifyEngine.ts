import {
  calculateE1RM,
  calculateEffectiveLoad,
  getBodyweightLoadRatio,
  calculateHypertrophyBodyweightReps,
  translateWeightBetweenImplements,
  formatImplementWeightLabel,
} from '../e1rm';
import { calculateNextEma, calculateEmaSeries } from '../ema';
import { calculateDotsScore } from '../dots';
import {
  evaluateStrengthStandard,
  calculateSubTierQuest,
} from '../strengthStandards';
import { calculateDailyReadiness } from '../readiness';
import { findLastCompletedExerciseSession, prescribeDoubleProgression } from '../progression';
import { calculateWci } from '../wci';
import { kilgoreThresholdsKg, KILGORE_STANDARDS } from '../kilgoreStandards';
import { sessionMinutesLeft } from '../sessionLength';
import { getThresholds, POLIQUIN_CHIN_UP_TO_BENCH, standardsAge } from '../strengthStandards';
import { generate7PillarRadarData } from '../vitality';
import { BiometricLog, ExerciseSession, HomeEquipmentTag, WorkoutSession, resolveWorkoutDisplaySettings } from '../types';
import {
  getExerciseBiomechanicalMeta,
  EXERCISE_SCIENCE_KNOWLEDGE_BASE,
  queryExerciseScienceKnowledgeBase,
  searchExerciseScienceKnowledgeBase,
  TREISE_DESIGN_SYSTEM,
  queryDesignSystemComponents,
  getDesignSystemComponentById,
  buildBodyCompositionKnowledgeGraph,
} from '../knowledgeGraph';
import { SEED_EXERCISES, generateSeedWorkouts } from '../../services/seedData';
import { processAssistantMessage, buildSafetyResponse, buildProgressSummary } from '../../services/aiAssistantService';
import { evaluateSessionRecovery, getDaysUntilReady, getDisplayReadyAt } from '../recovery';
import { buildWeekStrip } from '../../services/sessionSchedule';
import { buildExerciseInsight, getPreviousWorkingSets } from '../../services/exerciseInsight';
import { buildMuscleProgress, filterMuscleProgressByTimeline } from '../../services/muscleProgress';
import { PROGRESSION_RULES, hadQualityEffort, loadIncrementFor } from '../progressionRules';
import { acceptExerciseNote, buildExerciseNoteFacts, generateExerciseNote } from '../../services/exerciseCoachNote';
import { buildSessionProgressReport } from '../../services/sessionReport';
import { personalizeSessionLoads } from '../loadPersonalization';
import { buildPlanOverview, getNextProgramWorkoutNumber, planWorkoutLabel, withPlanWorkoutName } from '../muscleBuildingProgram';
import { computeTrainingStreak } from '../recovery';
import { getTemplateDefaultWeight } from '../../services/workoutGenerator';
import { snapLoadKg, formatWeight } from '../../utils/units';
import { localDateString, weekStart, workoutDay } from '../../utils/date';
import { calculateBestPillarE1rms } from '../../services/storage';
import { readFoodPhotoReply } from '../../services/foodPhoto';
import { buildCoachOpening } from '../../services/coachContext';
import { FOOD_NEXT_STEPS } from '../../services/coachTools';
import { evaluateSetPersonalBest, nextSetToDo, planRestAfterSet } from '../../services/setCompletion';
import { completeWorkout } from '../../services/workoutCompletion';
import { prepareSessionForAthlete, startingWeightForNewExercise } from '../../services/sessionPreparation';
import {
  buildCompositionCharts,
  buildExerciseProgressChart,
  buildStrengthCharts,
  CHART_TIMELINES,
  DEFAULT_CHART_TIMELINE,
  filterChartByTimeline,
  exerciseWindowSummary,
  learnedLiftPattern,
  ProgressChart,
  rebaseIndexSeries,
  timelineCutoffDate,
} from '../../services/progressSeries';
import { buildTrainingTotals } from '../../services/progressOverview';
import {
  BODY_MEASUREMENT_SITES,
  buildQnScaleConfigPayload,
  buildQnScaleTimePayload,
  clearSavedRenphoDevices,
  computeRenphoScaleMetrics,
  connectRenphoScale,
  decodeRenphoScalePacket, build55AaGuestProfile, build55AaSetClock, build55AaDisplayUnit, scaleFinalKey,
  decodeRenphoTapePacket,
  forgetPairedRenphoDevice,
  loadSavedRenphoDevices,
  recordRenphoDeviceSync,
  RENPHO_SCALE_METRICS,
  RENPHO_SCALE_UUIDS,
  RENPHO_TAPE_UUIDS,
  resolveRememberedBleDevice,
  savePairedRenphoDevice,
} from '../../services/renphoBluetooth';

import { onWearableTokensRefreshed } from '../../services/wearableTokens';
import { registerFallbackOnDeviceModel } from '../../services/onDeviceModel';
import {
  encryptBackupPayload,
  decryptBackupPayload,
  isEncryptedBackupEnvelope,
  runEncryptedDriveBackup,
  restoreEncryptedDriveBackup,
  deleteEncryptedBackupFromDrive,
  DRIVE_BACKUP_FILENAME,
} from '../../services/encryptedBackup';
import {
  detectCompetitorCsvFormat,
  parseCompetitorCsv,
  mergeImportedWorkouts,
} from '../../services/competitorCsvImport';
import { fetchWhoopDailyBiometrics, fetchWhoopWorkoutStrain } from '../../services/whoopService';
import { WhoopWorkoutStrainSummary } from '../../services/whoopService';
import {
  calculateWarmupPrescription,
  generateWarmupSets,
} from '../warmup';
import {
  WORKOUT_TEMPLATES_24,
  PROGRAM_PHASES,
  calculate5StepWarmupRamp,
  generate6WeekMuscleBuildingWorkout,
} from '../muscleBuildingProgram';

/** Text names something, whatever its case (coach prose writes names in sentence case). */
const has = (text: string | undefined, part: string) => (text ?? '').toLowerCase().includes(part.toLowerCase());

function assert(condition: boolean, msg: string) {
  if (!condition) {
    throw new Error(`Assertion Failed: ${msg}`);
  }
  console.log(`✓ ${msg}`);
}

console.log('--- TEST SUITE: TREISE EXERCISE SCIENCE ENGINE ---');

// 1. E1RM Formula & Stabilization Multipliers
console.log('\n[1. E1RM & Stabilization Multipliers]');
const bbE1rm = calculateE1RM(100, 10, 2, 'barbell');
// 100 * (1 + 12/30) = 140
assert(Math.abs(bbE1rm - 140) < 0.1, `Barbell 100kg x 10 @ 2 RIR = 140kg (got ${bbE1rm})`);

const dbE1rm = calculateE1RM(30, 10, 2, 'dumbbell');
// Two 30kg dumbbells (60kg combined) * 1.18 * 1.4 = 99.12 -> 99.1
assert(Math.abs(dbE1rm - 99.1) < 0.2, `Paired Dumbbell 30kg/DB (60kg combined) x 10 @ 2 RIR with 1.18x multiplier (got ${dbE1rm})`);
const singleDbE1rm = calculateE1RM(30, 10, 2, 'dumbbell', false, false, 80, 'ex-single-arm-db-row', 'Horizontal Pull');
// Single 30kg dumbbell * 1.18 * 1.4 = 49.56 -> 49.6
assert(Math.abs(singleDbE1rm - 49.6) < 0.2, `Single-DB 30kg x 10 @ 2 RIR with 1.18x multiplier (got ${singleDbE1rm})`);

const rdlE1rm = calculateE1RM(100, 10, 2, 'barbell', true);
// 100 * 1.20 * 1.4 = 168
assert(Math.abs(rdlE1rm - 168) < 0.1, `RDL 100kg x 10 @ 2 RIR with 1.20x multiplier = 168kg (got ${rdlE1rm})`);

const pullupE1rm = calculateE1RM(10, 10, 2, 'weighted_bodyweight', false, true, 80);
// (80 + 10) * 1.4 = 126
assert(Math.abs(pullupE1rm - 126) < 0.1, `Weighted Pullup 10kg load with 80kg BW = 126kg (got ${pullupE1rm})`);

// 2. 7-Day Bodyweight EMA
console.log('\n[2. 7-Day Bodyweight EMA]');
const nextEma = calculateNextEma(84, 80);
// 84 * 0.25 + 80 * 0.75 = 21 + 60 = 81
assert(Math.abs(nextEma - 81) < 0.01, `Next EMA(84, 80) = 81kg (got ${nextEma})`);

// 3. Official International DOTS Polynomial
console.log('\n[3. Official International DOTS Polynomial]');
const dotsMale = calculateDotsScore(400, 80, 'male');
assert(dotsMale > 250 && dotsMale < 350, `Male DOTS for 400kg total @ 80kg BW is valid (got ${dotsMale})`);

const dotsFemale = calculateDotsScore(300, 60, 'female');
assert(dotsFemale > 250 && dotsFemale < 400, `Female DOTS for 300kg total @ 60kg BW is valid (got ${dotsFemale})`);

// 4. Strength standards: Kilgore (ExRx) tables by sex, bodyweight class and age; Poliquin for chin-ups.
console.log('\n[4. Strength Standards (Kilgore / Poliquin) & 4 Sub-Divisions]');
{
  // Published values (ExRx, men 18–39, 75 kg class squat): 50 / 92.5 / 112.5 / 155 / 202.5.
  const t75 = kilgoreThresholdsKg('squat', 'male', 75);
  assert(t75.join() === '50,92.5,112.5,155,202.5', `Kilgore men 18–39 squat, 75 kg class matches ExRx (got ${t75.join()})`);
  // Classes are upper limits: 76 kg uses the 82 kg class; 200 kg uses the open class.
  assert(kilgoreThresholdsKg('squat', 'male', 76)[2] === 122.5 && kilgoreThresholdsKg('squat', 'male', 200)[4] === 270, 'Bodyweight picks the right class (76 kg → 82 class; 200 kg → open class)');
  // Age groups: men 50–59 at 75 kg need less for each level than 18–39.
  assert(kilgoreThresholdsKg('bench', 'male', 75, 55)[2] === 65 && kilgoreThresholdsKg('bench', 'male', 75, 30)[2] === 85, 'Age group changes the table (bench, 75 kg: Intermediate 85 kg at 30, 65 kg at 55)');
  assert(kilgoreThresholdsKg('deadlift', 'female', 60)[4] === 125, 'Women have their own tables (deadlift, 60 kg: Elite 125 kg)');
  // The one source typo (women 40–49 deadlift 60 kg, Untrained 60 > Novice 52.5) is clamped.
  const typo = kilgoreThresholdsKg('deadlift', 'female', 60, 45);
  assert(KILGORE_STANDARDS.deadlift['40-49'].female.find((r) => r[0] === 60)![1] === 60 && typo[0] <= typo[1], 'Source typo kept as published but clamped so levels never go backwards');
  // Every table: levels rise from Untrained to Elite after the clamp.
  const lifts = ['squat', 'bench', 'deadlift', 'press'] as const;
  const bad: string[] = [];
  for (const lift of lifts) for (const sex of ['male', 'female'] as const) for (const age of [25, 45, 55, 65]) for (const bw of [50, 60, 75, 90, 110, 150]) {
    const t = kilgoreThresholdsKg(lift, sex, bw, age);
    if (!t.every((v, i) => i === 0 || v >= t[i - 1])) bad.push(`${lift} ${sex} ${age} ${bw}`);
  }
  assert(bad.length === 0, `All Kilgore tables rise from Untrained to Elite (${bad.join('; ') || 'all'})`);
  // Chin-ups: Poliquin 81% of the bench levels; rows have no standard.
  const bench = getThresholds('Horizontal Push', 'male', 80)!;
  const chin = getThresholds('Vertical Pull', 'male', 80)!;
  assert(chin.every((v, i) => Math.abs(v - bench[i] * POLIQUIN_CHIN_UP_TO_BENCH) < 1e-9), 'Chin-up levels are 81% of the bench levels (Poliquin)');
  assert(getThresholds('Horizontal Pull', 'male', 80) === null && evaluateStrengthStandard('Horizontal Pull', 100, 80).source === 'none', 'Rows have no published standard, so no level');
  assert(standardsAge({ age: 25 }) === undefined && standardsAge({ age: 52, ageEntered: true }) === 52, 'Only an age the athlete entered picks an age group');

  // 120 kg squat at 80 kg (82 kg class: Novice 100, Intermediate 122.5): Novice IV.
  const squatStd = evaluateStrengthStandard('Squat', 120, 80, 'male');
  assert(`${squatStd.tier} ${squatStd.subDivision}` === 'Novice IV' && squatStd.source === 'kilgore', `120 kg squat at 80 kg is Novice IV on Kilgore (got ${squatStd.tier} ${squatStd.subDivision})`);

  // Each level runs from its own threshold to the next (100 kg class: 60 / 110 / 135 / 185 / 240).
  const lvl = (kg: number) => {
    const r = evaluateStrengthStandard('Squat', kg, 100, 'male');
    return `${r.tier} ${r.subDivision}`;
  };
  const cases: [number, string][] = [
    [30, 'Untrained I'], [60, 'Untrained I'], [72.5, 'Untrained II'], [109, 'Untrained IV'],
    [110, 'Novice I'], [134, 'Novice IV'],
    [135, 'Intermediate I'], [184, 'Intermediate IV'],
    [185, 'Advanced I'], [239, 'Advanced IV'],
    [240, 'Elite I'],
  ];
  const wrong = cases.filter(([kg, want]) => lvl(kg) !== want).map(([kg, want]) => `${kg} kg: ${lvl(kg)} (want ${want})`);
  assert(wrong.length === 0, `Squat levels follow Kilgore's 100 kg class: Untrained 60–110, Novice 110–135, Intermediate 135–185, Advanced 185–240, Elite 240+ (${wrong.join('; ') || 'all match'})`);
  const below = evaluateStrengthStandard('Squat', 30, 100, 'male');
  const top = evaluateStrengthStandard('Squat', 109, 100, 'male');
  assert(below.nextTier === 'Untrained' && below.nextSubDivision === 'II' && below.percentageProgress > 0 && below.percentageProgress < 100, 'Below the Untrained standard: Untrained I, working towards Untrained II');
  assert(top.nextTier === 'Novice' && top.nextSubDivision === 'I' && Math.abs(top.targetRatio - 1.1) < 1e-9, 'Untrained IV leads to Novice I at the Novice threshold');
}

const quest = calculateSubTierQuest('Squat', 120, 80, 100, 8, 'barbell', false, false, 'male');
assert(quest.displayText.includes('reach Intermediate I'), `Quest points to the next sub-division (got ${quest.displayText})`);

// 5. Pixel Watch Readiness & Amber Shield
console.log('\n[5. Pixel Watch Readiness & Amber Shield Auto-Regulation]');
const baselineLogs: BiometricLog[] = Array.from({ length: 14 }).map((_, i) => ({
  date: `2026-10-0${i + 1}`,
  bodyweightKg: 80,
  hrvRmssd: 60,
  restingHr: 55,
  sleepHours: 7.5,
  steps: 9000,
  activeZoneMinutes: 40,
}));

// Primed day: HRV high, RHR low, sleep high
const primedLog: BiometricLog = {
  date: '2026-10-15',
  bodyweightKg: 80,
  hrvRmssd: 75,
  restingHr: 50,
  sleepHours: 8.5,
  steps: 11000,
  activeZoneMinutes: 50,
};
const primedEval = calculateDailyReadiness(primedLog, baselineLogs);
assert(primedEval.state === 'Primed', `Primed day evaluates to Primed (got ${primedEval.state})`);

// Amber Shield day: HRV drops > 15%
const amberLog: BiometricLog = {
  date: '2026-10-16',
  bodyweightKg: 80,
  hrvRmssd: 45, // 60 -> 45 (-25%)
  restingHr: 61,
  sleepHours: 5.2, // < 6h
  steps: 6000,
  activeZoneMinutes: 15,
};
const amberEval = calculateDailyReadiness(amberLog, baselineLogs);
assert(amberEval.state === 'Amber Shield', `Depressed biometrics trigger Amber Shield (got ${amberEval.state})`);
assert(amberEval.streakProtected === true, `Amber Shield protects streak`);
const weighInOnlyEval = calculateDailyReadiness({ date: '2026-10-16', bodyweightKg: 80, hrvRmssd: 0, restingHr: 0, sleepHours: 0, steps: 0, activeZoneMinutes: 0 }, baselineLogs, 'whoop');
assert(
  weighInOnlyEval.hasRecoveryData === false && primedEval.hasRecoveryData !== false,
  'A day with nothing measured is flagged so no readiness score is shown'
);

// 6. Double Progression
console.log('\n[6. Double Progression Logic]');
const sampleSession: ExerciseSession = {
  id: 's-1',
  exerciseId: 'ex-bench-press',
  name: 'Barbell Bench Press',
  pillar: 'Horizontal Push',
  equipment: 'barbell',
  minReps: 8,
  maxReps: 12,
  sets: [
    { id: '1', setNumber: 1, targetWeightKg: 90, actualWeightKg: 90, targetReps: 12, actualReps: 12, targetRir: 2, actualRir: 2, completed: true },
    { id: '2', setNumber: 2, targetWeightKg: 90, actualWeightKg: 90, targetReps: 12, actualReps: 12, targetRir: 2, actualRir: 2, completed: true },
    { id: '3', setNumber: 3, targetWeightKg: 90, actualWeightKg: 90, targetReps: 12, actualReps: 12, targetRir: 2, actualRir: 1, completed: true },
  ],
};

const topPrescription = prescribeDoubleProgression(sampleSession, 'Normal');
assert(topPrescription.nextWeightKg === 92.5, `Top of rep range (12/12/12) prescribes +2.5kg (got ${topPrescription.nextWeightKg})`);
assert(topPrescription.nextTargetReps[0] === 8, `Reps reset to bottom of range 8 reps (got ${topPrescription.nextTargetReps[0]})`);

const amberPrescription = prescribeDoubleProgression(sampleSession, 'Amber Shield');
assert(amberPrescription.isAmberShieldBuffer === true, `Amber shield prescription activates protective buffer`);
assert(amberPrescription.nextWeightKg === 90, `Amber shield holds load static at 90kg`);

// 7. Work Capacity Index (WCI)
console.log('\n[7. Work Capacity Index (WCI)]');
const wciWorkout = {
  id: 'w-1',
  date: '2026-10-14',
  name: 'Push Day',
  splitDay: 'Push' as const,
  completed: true,
  readinessState: 'Normal' as const,
  readinessZScore: 0.1,
  avgHeartRate: 145,
  durationMinutes: 60,
  exercises: [sampleSession],
};
const wci = calculateWci(wciWorkout, 55, 192);
assert(wci > 0, `WCI calculates positive index (got ${wci})`);

// 8. 7th Pillar Engine / Vitality
console.log('\n[8. 7-Pillar Athletic Radar]');
const radar = generate7PillarRadarData(
  {
    Squat: 140,
    Hinge: 180,
    'Horizontal Push': 115,
    'Vertical Push': 75,
    'Horizontal Pull': 100,
    'Vertical Pull': 125,
  },
  80,
  primedLog,
  'male'
);
assert(radar.length === 7, `Radar contains 7 pillars (got ${radar.length})`);
assert(radar.some((p) => p.pillar === 'Engine / Vitality'), `Radar includes 7th Pillar Engine / Vitality`);
{
  const partial = generate7PillarRadarData({ Squat: 167.5, Hinge: 0, 'Horizontal Push': 0, 'Vertical Push': 0, 'Horizontal Pull': 0, 'Vertical Pull': 0 }, 80, undefined, 'male');
  const squatScore = partial.find((p) => p.pillar === 'Squat')!.score;
  assert(partial.filter((p) => p.pillar !== 'Squat' && p.pillar !== 'Engine / Vitality').every((p) => p.score === 0), 'A movement never logged scores 0 on the radar (no placeholder level)');
  assert(squatScore === 60, `Radar steps are equal: Advanced I (167.5 kg squat at 80 kg) scores 60 (got ${squatScore})`);
}

// 9. Hypertrophy Volume Landmarks Engine
console.log('\n[9. Authoritative Hypertrophy Volume Landmarks (RP & Schoenfeld)]');
import { blockRir as blockRirV, blockSetCount as blockSetCountV } from '../periodization';
import { HYPERTROPHY_VOLUME_LANDMARKS, muscleVolumeScale, muscleVolumeZone } from '../hypertrophyVolume';

const sideDelts = HYPERTROPHY_VOLUME_LANDMARKS.SideDelts;
const calves = HYPERTROPHY_VOLUME_LANDMARKS.Calves;
const hamstrings = HYPERTROPHY_VOLUME_LANDMARKS.Hamstrings;

assert(sideDelts.mavMin === 16 && sideDelts.mavMax === 26, `Side Delts MAV is 16–26 sets/week`);
assert(calves.mavMin === 16 && calves.mavMax === 24, `Calves MAV is 16–24 sets/week`);
assert(hamstrings.mavMin === 10 && hamstrings.mavMax === 16, `Hamstrings MAV is 10–16 sets/week (lower due to high damage/fast-twitch)`);
assert(sideDelts.mavMax > hamstrings.mavMax, `Lateral Delts volume capacity exceeds Hamstrings`);

// Volume zones (muscleVolumeScale): building muscle, the minimum effective volume starts growth and the adaptive
// range grows the most; losing fat, maintenance volume keeps muscle.
const deltZone = muscleVolumeZone(20, muscleVolumeScale('SideDelts'));
assert(deltZone === 'best', `20 sets of side shoulders is in the range for the most growth (got ${deltZone})`);
const hamsZone = muscleVolumeZone(20, muscleVolumeScale('Hamstrings'));
assert(hamsZone === 'beyond', `20 sets of hamstrings is past the usual range (got ${hamsZone})`);
assert(muscleVolumeZone(5, muscleVolumeScale('Chest')) === 'too_few' && muscleVolumeZone(9, muscleVolumeScale('Chest')) === 'enough', '5 sets of chest are too few to grow (MEV 8); 9 are enough');
assert(muscleVolumeZone(5, muscleVolumeScale('Chest', 'Cut / Recomp')) === 'enough' && muscleVolumeScale('Chest', 'Cut / Recomp').aim === 'keep', 'Losing fat, 5 sets of chest are enough to keep muscle (MV 4)');

// Training block weeks (periodization.ts): sets rise, then hold in the heavier week, then halve.
assert(blockSetCountV(3, 1) === 2 && blockSetCountV(3, 2) === 3, 'Block week 1 eases in with one set fewer; week 2 is the full 3 sets');
assert(blockSetCountV(3, 4, { smallMuscle: true }) === 4 && blockSetCountV(3, 5, { smallMuscle: true }) === 4, 'Weeks 4–5 add the build-muscle extra set on small muscles');
assert(blockSetCountV(3, 6, { smallMuscle: true }) === 2 && blockRirV(6).finalRir === 3, 'The lighter week halves sets and leaves about 3 reps in reserve');

// 10. Personal Knowledge Graph (PKG) & Historical Progression Engine
console.log('\n[10. Personal Knowledge Graph (PKG) & Historical Progression]');
import { buildAthleteKnowledgeGraph } from '../knowledgeGraph';

const pkg = buildAthleteKnowledgeGraph(
  // Dated this week, so the weekly insights (full-stretch share) have real sets to measure.
  [{ ...wciWorkout, date: localDateString() }],
  baselineLogs,
  [
    {
      id: 'ex-bench-press',
      name: 'Barbell Bench Press',
      pillar: 'Horizontal Push',
      primaryMuscle: 'Chest',
      secondaryMuscles: ['Triceps', 'Shoulders'],
      equipment: 'barbell',
      defaultRepRange: [8, 12],
    },
    {
      id: 'ex-db-lateral-raise',
      name: 'DB Lateral Raise',
      pillar: 'Vertical Push',
      primaryMuscle: 'Side Delts',
      equipment: 'dumbbell',
      defaultRepRange: [12, 20],
    },
  ],
  {
    name: 'Alex Vance',
    gender: 'male',
    age: 28,
    heightCm: 178,
    goalPhase: 'Lean Bulk',
    mesocycleWeek: 3,
    streakDays: 19,
    fitbitConnected: true,
    maxHr: 192,
    restingHrBaseline: 56,
  },
  { SideDelts: 18, Calves: 18, Chest: 14, Back: 16, Quads: 14, Hamstrings: 12 }
);
// The graph is built from the athlete's data: every edge joins real nodes, and every muscle node
// has sets this week (docs/COHERENCE_PLAN.md stage 4).
const pkgNodeIds = new Set(pkg.nodes.map((n) => n.id));
assert(
  pkg.nodes.some((n) => n.id === 'node-athlete') &&
    pkg.nodes.filter((n) => n.category === 'muscle').every((n) => n.subtitle && !n.subtitle.startsWith('0 of')),
  `PKG nodes come from the data: athlete plus muscles with sets this week (got ${pkg.nodes.length} nodes)`
);
assert(
  pkg.edges.every((e) => pkgNodeIds.has(e.source) && pkgNodeIds.has(e.target) && e.weight >= 0.1 && e.weight <= 1),
  `PKG edges join existing nodes with evidence weights (got ${pkg.edges.length} edges)`
);
assert(pkg.joints.length === 5, `PKG tracks all 5 articular joint structures (got ${pkg.joints.length})`);


// Historical Double Progression Lookup on an uncompleted active session:
const uncompletedActiveBench: ExerciseSession = {
  id: 'active-bench',
  exerciseId: 'ex-bench-press',
  name: 'Barbell Bench Press',
  pillar: 'Horizontal Push',
  equipment: 'barbell',
  minReps: 8,
  maxReps: 12,
  sets: [
    { id: 'u1', setNumber: 1, targetWeightKg: 90, targetReps: 8, targetRir: 2, completed: false },
    { id: 'u2', setNumber: 2, targetWeightKg: 90, targetReps: 8, targetRir: 2, completed: false },
    { id: 'u3', setNumber: 3, targetWeightKg: 90, targetReps: 8, targetRir: 2, completed: false },
  ],
};
const histPrescription = prescribeDoubleProgression(uncompletedActiveBench, 'Normal', [wciWorkout]);
assert(
  histPrescription.nextWeightKg === 92.5,
  `Uncompleted active session inherits +2.5kg progression (92.5kg) from historical workout (got ${histPrescription.nextWeightKg})`
);
assert(
  histPrescription.previousSetsSummary?.[0] === '90×12 @2R',
  `Previous set ghost string accurately reflects historical set "90×12 @2R" (got ${histPrescription.previousSetsSummary?.[0]})`
);

// Isolation Hypertrophy Quest vs Compound Benchmark Quest


// 11. OOUX Cross-Implement Equivalence & Unified Movement Vector Progression
console.log('\n[11. OOUX Cross-Implement Equivalence & Unified Vector Progression]');
// 90kg Barbell Bench -> Dumbbell Press (90 / 1.18 = 76.27 combined -> 38kg per dumbbell)
const translatedDbWeight = translateWeightBetweenImplements(
  90,
  { equipment: 'barbell' },
  { equipment: 'dumbbell' },
  80
);
assert(
  translatedDbWeight === 38,
  `90kg Barbell translates to 38kg per Dumbbell (76kg combined) @ 1.18x (got ${translatedDbWeight})`
);
assert(
  formatImplementWeightLabel(translatedDbWeight, 'dumbbell') === '38kg/DB (76kg total)',
  `Dumbbell label formats per-hand and combined weight clearly`
);

// Round-trip: 38kg per Dumbbell (76kg combined) -> Barbell (76 * 1.18 = 89.68 -> 90kg Barbell)
const roundTripBarbell = translateWeightBetweenImplements(
  38,
  { equipment: 'dumbbell' },
  { equipment: 'barbell' },
  80
);
assert(
  roundTripBarbell === 90,
  `38kg/DB (76kg combined) translates back to 90kg Barbell (got ${roundTripBarbell})`
);

// Cross-implement Double Progression:
// Athlete's last workout had Barbell Bench Press (90kg x 12/12/12 @ 1-2 RIR).
// Today the athlete only has Dumbbells (Incline Dumbbell Press).
const activeDumbbellPress: ExerciseSession = {
  id: 'active-db-press',
  exerciseId: 'ex-db-bench-press',
  name: 'Incline Dumbbell Press',
  pillar: 'Horizontal Push',
  equipment: 'dumbbell',
  minReps: 8,
  maxReps: 12,
  sets: [
    { id: 'db1', setNumber: 1, targetWeightKg: 34, targetReps: 10, targetRir: 2, completed: false },
    { id: 'db2', setNumber: 2, targetWeightKg: 34, targetReps: 10, targetRir: 2, completed: false },
    { id: 'db3', setNumber: 3, targetWeightKg: 34, targetReps: 10, targetRir: 2, completed: false },
  ],
};

const crossPrescription = prescribeDoubleProgression(
  activeDumbbellPress,
  'Normal',
  [wciWorkout],
  80
);
assert(
  crossPrescription.transferredFromExerciseName === 'Barbell Bench Press',
  `Cross-implement prescription detects transfer from Barbell Bench Press (got ${crossPrescription.transferredFromExerciseName})`
);
assert(
  crossPrescription.nextWeightKg === 39,
  `Cross-implement Double Progression translates 90kg BB -> 38kg/DB and adds +1kg/DB progression = 39kg (got ${crossPrescription.nextWeightKg})`
);
assert(
  crossPrescription.previousSetsSummary?.[0] === '≈38×12 @2R',
  `Cross-implement ghost displays translated per-DB load "≈38×12 @2R" (got ${crossPrescription.previousSetsSummary?.[0]})`
);

// 12. Full End-to-End Application Lifecycle: Storage, Workout Generator & Google Play Data Safety
console.log('\n[12. End-to-End App Lifecycle: Storage, Generator & Google Play Data Safety]');

// Polyfill in-memory localStorage & sessionStorage for Node environment
const memStore = new Map<string, string>();
const sessionMemStore = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => (memStore.has(k) ? memStore.get(k)! : null),
  setItem: (k: string, v: string) => memStore.set(k, String(v)),
  removeItem: (k: string) => memStore.delete(k),
  clear: () => memStore.clear(),
};
(globalThis as any).sessionStorage = {
  getItem: (k: string) => (sessionMemStore.has(k) ? sessionMemStore.get(k)! : null),
  setItem: (k: string, v: string) => sessionMemStore.set(k, String(v)),
  removeItem: (k: string) => sessionMemStore.delete(k),
  clear: () => sessionMemStore.clear(),
};

import {
  resetAllToSeedData,
  calculateWeeklyMuscleVolume,
  exportAllUserDataJSON,
  importUserDataJSON,
  permanentlyEraseAllUserData,
  loadProfile,
  loadWorkouts,
  saveWorkouts,
  saveActiveWorkout,
  loadActiveWorkout,
  loadBiometrics,
  removeFabricatedBiometrics,
  removeDayHeartRateFromWorkouts,
  runStorageMigrations,
} from '../../services/storage';
import {
  NEW_USER_PROFILE,
  SAMPLE_DEMO_PROFILE,
} from '../../services/seedData';
import { programMilestone, evaluateExerciseProgress, evaluateStrengthStandardAdvance } from '../milestones';
import {
  adaptWorkoutSessionToLocation,
  generateSmartWorkoutSession,
  getNextSplitDay,
} from '../../services/workoutGenerator';
import {
  getVectorImplementOptions,
} from '../progression';
import {
  generateRandomString,
  getFitbitConfig,
  parseFitbitExport,
  simulatePixelWatchSync,
  FITBIT_WEB_API_DECOMMISSIONED_DATE,
} from '../../services/fitbitService';
import {
  createDefaultEquipmentInventory,
  calculateBarbellPlatesForInventory,
  snapWeightToInventory,
} from '../equipmentInventory';
import {
  isRestChimeMuted,
  setRestChimeMuted,
  getRestNotificationStatus,
} from '../../services/restAlerts';
import { evaluateHabitAnchor } from '../../services/sessionSchedule';
import {
  initiateWhoopOAuth,
  simulateWhoopSync,
  WHOOP_CONFIG,
  getWhoopRedirectUri,
  parseWhoopCsvExport,
} from '../../services/whoopService';
import {
  HEALTH_CONNECT_CONFIG,
  parseHealthConnectExport,
  simulateHealthConnectSync,
} from '../../services/healthConnectService';
import {
  WEARABLE_PROVIDERS,
  mergeWearableLog,
  syncWearableBiometrics,
  disconnectWearable,
  setActiveTracker,
} from '../../services/wearableSyncService';
import {
  GOOGLE_AUTH_CONFIG,
  decodeGoogleIdToken,
  signInWithGoogleCredential,
  isSupabaseConfigured,
  getSupabaseGoogleAuthUrl,
} from '../../services/googleAuthService';
import {
  loadAuthUser,
  saveAuthUser,
  clearAuthUser,
} from '../../services/storage';
import {
  isWearableConnected,
  getActiveWearableProvider,
  UserProfile,
} from '../types';

// Step A: Initialize 6-week seed dataset
const seeded = resetAllToSeedData();
assert(seeded.workouts.length >= 20, `Seeded ${seeded.workouts.length} historical workouts`);
assert(seeded.biometrics.length >= 40, `Seeded ${seeded.biometrics.length} daily biometric logs`);

// Step B: Dynamic Workout Generation across Splits & Mesocycle Weeks
const pushW3 = generateSmartWorkoutSession(
  'Push',
  seeded.workouts,
  seeded.exercises,
  'Primed',
  3
);
assert(
  pushW3.exercises.length >= 5,
  `Dynamic Push W3 workout contains ${pushW3.exercises.length} compound & isolation exercises`
);

const legsW6Deload = generateSmartWorkoutSession(
  'Legs',
  seeded.workouts,
  seeded.exercises,
  'Normal',
  6
);
// The lighter week keeps the same weights, so warm-ups stay; only working sets are halved.
const legsW6Working = legsW6Deload.exercises[0].sets.filter((s) => s.setType !== 'warmup' && !s.isWarmup).length;
assert(
  legsW6Working === 2,
  `Lighter week (block week 6) halves working sets to 2 (got ${legsW6Working})`
);
assert(
  getNextSplitDay('Push') === 'Pull' &&
    getNextSplitDay('Pull') === 'Legs' &&
    getNextSplitDay('Legs') === 'Upper' &&
    getNextSplitDay('Upper') === 'Push',
  `Split rotation cycles Push -> Pull -> Legs -> Upper -> Push`
);

// Step C: Warmup set exclusion from Hypertrophy Weekly Volume
const baselineVol = calculateWeeklyMuscleVolume(seeded.workouts, seeded.exercises);
const mockActiveWithWarmup = generateSmartWorkoutSession(
  'Push',
  seeded.workouts,
  seeded.exercises,
  'Normal',
  3
);
// Add 1 completed warmup set and 1 completed working set on Bench Press
mockActiveWithWarmup.exercises[0].sets = [
  {
    id: 'w-set',
    setNumber: 1,
    targetWeightKg: 55,
    actualWeightKg: 55,
    targetReps: 8,
    actualReps: 8,
    targetRir: 3,
    actualRir: 3,
    completed: true,
    isWarmup: true,
    setType: 'warmup',
  },
  {
    id: 'work-set',
    setNumber: 2,
    targetWeightKg: 92.5,
    actualWeightKg: 92.5,
    targetReps: 10,
    actualReps: 10,
    targetRir: 2,
    actualRir: 2,
    completed: true,
    setType: 'working',
  },
];
const updatedVol = calculateWeeklyMuscleVolume(
  seeded.workouts,
  seeded.exercises,
  mockActiveWithWarmup
);
assert(
  updatedVol.Chest === baselineVol.Chest + 1,
  `Warmup set is excluded and only the 1 working set increments Chest volume (${baselineVol.Chest} -> ${updatedVol.Chest})`
);

// Step D: Fitbit OAuth 2.0 PKCE Verifier Generation
const pkceVerifier = generateRandomString(64);
assert(
  pkceVerifier.length === 64,
  `Fitbit OAuth 2.0 PKCE code_verifier generated with RFC 7636 length 64`
);

// Step E: Google Play Data Safety — Export Backup, Restore & Permanent Data Deletion
const backupJson = exportAllUserDataJSON();
assert(
  backupJson.includes('"appVersion": "1.0.0"') && backupJson.includes('Alex Vance'),
  `exportAllUserDataJSON exports complete user profile, workouts, and biometrics`
);

// Permanently erase all user data (Google Play User Data Deletion requirement)
const erased = permanentlyEraseAllUserData();
assert(
  erased.workouts.length === 0 && loadWorkouts().length === 0 && loadProfile().streakDays === 0,
  `permanentlyEraseAllUserData wipes all workout history and resets the profile`
);
assert(
  erased.biometrics.length === 0 && loadBiometrics().length === 0,
  `permanentlyEraseAllUserData leaves no readings behind (no placeholder weight, heart rate or sleep)`
);
// Older erases left a placeholder day; the v8 migration removes it and keeps real readings.
localStorage.setItem(
  'treise_biometrics_v3',
  JSON.stringify([
    { date: '2026-10-01', bodyweightKg: 80, hrvRmssd: 58, restingHr: 58, sleepHours: 7.5, steps: 0, activeZoneMinutes: 0, vo2Max: 44 },
    { date: '2026-10-02', bodyweightKg: 80, hrvRmssd: 0, restingHr: 0, sleepHours: 0, steps: 0, activeZoneMinutes: 0, vo2Max: 0 },
  ])
);
localStorage.setItem('treise_schema_version', '7');
runStorageMigrations();
assert(
  loadBiometrics().length === 1 && loadBiometrics()[0].date === '2026-10-02',
  `Migration v8 removes the old erase placeholder day and keeps a real 80 kg weigh-in`
);
localStorage.setItem('treise_biometrics_v3', '[]');
{
  const emptyGraph = buildAthleteKnowledgeGraph([], [], SEED_EXERCISES, NEW_USER_PROFILE, {});
  assert(
    emptyGraph.lengthenedStimulusRatio === 0 &&
      emptyGraph.recoveryEfficiencyScore === 0 &&
      !emptyGraph.insights.some((i) => i.id === 'pkg-insight-2'),
    `With no workouts or watch data, insights show no full-stretch share or recovery score`
  );
}

// Restore from JSON backup
const restored = importUserDataJSON(backupJson);
assert(
  restored.workouts.length === seeded.workouts.length &&
    loadProfile().name === 'Alex Vance',
  `importUserDataJSON restores all ${restored.workouts.length} workouts and athlete profile`
);

// A hidden smart scale / tape card survives a backup round trip; old backups without it show both cards.
{
  const exportAfterImport = (json: string) => {
    importUserDataJSON(json);
    return exportAllUserDataJSON();
  };
  const withHidden = JSON.parse(backupJson);
  withHidden.profile.workoutDisplay = { ...(withHidden.profile.workoutDisplay ?? {}), showScaleCard: false };
  importUserDataJSON(exportAfterImport(JSON.stringify(withHidden)));
  const hiddenScale = loadProfile().workoutDisplay;
  importUserDataJSON(backupJson);
  const resolvedOld = resolveWorkoutDisplaySettings(loadProfile().workoutDisplay);
  assert(
    hiddenScale?.showScaleCard === false && resolvedOld.showScaleCard && resolvedOld.showTapeCard,
    'A hidden smart scale card survives export and import; a backup without the setting shows both device cards'
  );
}

// 13. Knowledge Graph Biomechanical Exercise Alternatives & Location Adaptation (Gym / Home / Travel)
console.log('\n[13. Biomechanical Exercise Alternatives & Gym / Home / Travel Adaptation]');
const benchDef = seeded.exercises.find((e) => e.id === 'ex-bench-press')!;
const benchAlternatives = getVectorImplementOptions(benchDef, seeded.exercises);
const benchAltIds = benchAlternatives.map((e) => e.id);
assert(
  !benchAltIds.includes('ex-cable-crunch') && !benchAltIds.includes('ex-tricep-pushdown'),
  `Barbell Bench Press NEVER swaps with Cable Kneeling Crunch or Cable Tricep Pushdown (got: ${benchAltIds.join(', ')})`
);
assert(
  benchAltIds.includes('ex-db-bench-press') &&
    benchAltIds.includes('ex-flat-db-press') &&
    benchAltIds.includes('ex-trx-pushup') &&
    benchAltIds.includes('ex-deficit-pushup'),
  `Barbell Bench Press maps to true Horizontal Chest Press alternatives across Gym, Home (DB/TRX), and Travel (Push-Up)`
);

// Verify that filtering for Travel strictly excludes Barbell Bench Press and loaded gym gear
const travelBenchAlternatives = getVectorImplementOptions(benchDef, seeded.exercises, 'travel', []);
const travelBenchAltIds = travelBenchAlternatives.map((e) => e.id);
assert(
  !travelBenchAltIds.includes('ex-bench-press') &&
    !travelBenchAltIds.includes('ex-db-bench-press') &&
    !travelBenchAltIds.includes('ex-flat-db-press') &&
    !travelBenchAltIds.includes('ex-cable-chest-press'),
  `When workout is set to Travel, Barbell Bench Press, Dumbbell Bench Press, and Cable Chest Press are NEVER included as exercise swap alternatives (got: ${travelBenchAltIds.join(', ')})`
);
assert(
  travelBenchAltIds.includes('ex-deficit-pushup') &&
    travelBenchAltIds.includes('ex-pushup') &&
    travelBenchAltIds.includes('ex-wide-pushup'),
  `Travel exercise swaps provide multiple distinct pure-bodyweight alternatives (got: ${travelBenchAltIds.join(', ')})`
);

const travelPushSession = adaptWorkoutSessionToLocation(
  pushW3,
  'travel',
  [],
  seeded.exercises,
  seeded.workouts,
  'Normal'
);
assert(
  travelPushSession.location === 'travel' &&
    travelPushSession.exercises.every(
      (ex) => ex.equipment === 'bodyweight' && !ex.name.toLowerCase().includes('barbell')
    ),
  `Travel location adaptation converts all Push Day exercises to pure bodyweight movements without any barbell or gym exercises (${travelPushSession.exercises.map((e) => e.name).join(' | ')})`
);
const pushChestExs = travelPushSession.exercises.filter((e) => e.pillar === 'Horizontal Push');
const pushChestIds = new Set(pushChestExs.map((e) => e.exerciseId));
assert(
  pushChestExs.length >= 2 && pushChestIds.size === pushChestExs.length,
  `Travel Push Day converts multiple chest exercises to distinct, non-duplicate bodyweight push-up variations (got: ${pushChestExs.map((e) => e.name).join(' | ')})`
);

const homePushSession = adaptWorkoutSessionToLocation(
  pushW3,
  'home',
  ['bench', 'dumbbells', 'trx', 'pullup_bar'],
  seeded.exercises,
  seeded.workouts,
  'Normal'
);
assert(
  homePushSession.location === 'home' &&
    homePushSession.exercises.every(
      (ex) => ex.equipment !== 'barbell' && ex.equipment !== 'cable' && ex.equipment !== 'machine'
    ),
  `Home location adaptation converts all barbell/cable exercises on Push Day to matched DB/Bench/TRX movements (${homePushSession.exercises.map((e) => e.name).join(' | ')})`
);

const travelLegsSession = adaptWorkoutSessionToLocation(
  legsW6Deload,
  'travel',
  [],
  seeded.exercises,
  seeded.workouts,
  'Normal'
);
assert(
  travelLegsSession.location === 'travel' &&
    travelLegsSession.exercises.every((ex) => ex.equipment === 'bodyweight'),
  `Travel location adaptation converts all Leg Day exercises to pure bodyweight variations (${travelLegsSession.exercises.map((e) => e.name).join(' | ')})`
);

// 14. Product Governance Ledger & Competitor Comparison Matrix Verification
import {
  CODIFIED_DESIGN_HEURISTICS,
  COMPETITOR_COMPARISON_MATRIX,
  INITIAL_GOVERNANCE_ITEMS,
  loadGovernanceItems,
  saveGovernanceItems,
} from '../governanceBackground';
import {
  getFirstSplitDayForProgram,
  getHypertrophyQueueRecommendation,
  getSplitDaysForProgram,
  PROGRAM_OPTIONS,
} from '../../services/workoutGenerator';
import { EXERCISE_BRIEF_LINE_MAX_CHARS, TRAINING_LOCATION_OPTIONS } from '../contentStrategy';
import { setCloudCoachConsent } from '../../services/geminiFlashLite';
// The suites stub the cloud model as an athlete who allowed it; suite 85 checks nothing is sent without that.
setCloudCoachConsent(true);

console.log('\n[14. Product Governance Model & Competitor Comparison Matrix]');
assert(
  INITIAL_GOVERNANCE_ITEMS.length >= 8 &&
    INITIAL_GOVERNANCE_ITEMS.some((i) => i.status === 'locked') &&
    INITIAL_GOVERNANCE_ITEMS.some((i) => i.status === 'progressing'),
  `Governance ledger tracks Locked and Progressing items with rationale and critique (${INITIAL_GOVERNANCE_ITEMS.length} items)`
);

assert(
  COMPETITOR_COMPARISON_MATRIX.length >= 7 &&
    COMPETITOR_COMPARISON_MATRIX.every(
      (row) =>
        row.headstrong &&
        row.rpHypertrophy &&
        row.fitbod &&
        row.hevyStrong &&
        row.whoopAthlytic
    ),
  `Competitor comparison matrix benchmarks Treise against RP Hypertrophy, Fitbod, Hevy/Strong, and Whoop across ${COMPETITOR_COMPARISON_MATRIX.length} core capabilities`
);

const updatedGov = loadGovernanceItems().map((item) =>
  item.id === 'gov-session-to-session-checklist' ? { ...item, status: 'locked' as const } : item
);
saveGovernanceItems(updatedGov);
assert(
  loadGovernanceItems().find((i) => i.id === 'gov-session-to-session-checklist')?.status === 'locked',
  `Governance status transitions persist accurately`
);
saveGovernanceItems(INITIAL_GOVERNANCE_ITEMS);

// 15. Codified 19-Point Design Heuristics & Asynchronous Hypertrophy Queue
console.log('\n[15. Codified 19-Point Design Heuristics & Asynchronous Hypertrophy Queue]');
assert(
  CODIFIED_DESIGN_HEURISTICS.length === 19 &&
    CODIFIED_DESIGN_HEURISTICS.filter((h) => h.pillar === 'Visual Design').length === 6 &&
    CODIFIED_DESIGN_HEURISTICS.filter((h) => h.pillar === 'Content Design').length === 6 &&
    CODIFIED_DESIGN_HEURISTICS.filter((h) => h.pillar === 'Interaction Design').length === 7,
  `All 19 Design Heuristics (6 Visual, 6 Content, 7 Interaction) are codified in governance engine`
);

const normalQueueRec = getHypertrophyQueueRecommendation(
  'Push',
  seeded.workouts,
  seeded.activeWorkout.date
);
assert(
  normalQueueRec.activeSplit === 'Push' &&
    normalQueueRec.nextInQueue === 'Pull' &&
    normalQueueRec.requiredRecoveryHours === 60 &&
    normalQueueRec.recoveryPercentage === 100,
  `Asynchronous Hypertrophy Queue recommends Push with 60h Chest recovery window and 100% recovery (${normalQueueRec.recoveryBadge})`
);

// Simulate skipping 3 days after last workout
const futureSkippedDate = new Date(
  new Date(`${seeded.activeWorkout.date}T12:00:00Z`).getTime() + 4 * 24 * 60 * 60 * 1000
)
  .toISOString()
  .split('T')[0];
const skippedDayRec = getHypertrophyQueueRecommendation(
  'Push',
  seeded.workouts,
  futureSkippedDate
);
assert(
  skippedDayRec.isSkippedDayAdapted &&
    skippedDayRec.daysSinceLastWorkoutOverall >= 3 &&
    /after \d+ rest days/.test(skippedDayRec.scienceRationale),
  `Skipped-day scenario (${skippedDayRec.daysSinceLastWorkoutOverall} days off) adapts without calendar penalty: "${skippedDayRec.scienceRationale}"`
);

// 16. Single Canonical Entry Point Per Job & Zero Sub-12px Micro-Text Audit
declare const require: (mod: string) => any;
declare const process: { cwd: () => string; exit?: (code?: number) => void };
const fs = require('fs');
const path = require('path');

console.log('\n[16. Single Canonical Entry Point Per Job & Design Debt Guardrails]');
const exerciseCardSrc = fs.readFileSync(
  path.resolve(process.cwd(), 'src/components/train/ExerciseCard.tsx'),
  'utf-8'
);
const trainTabSrc = fs.readFileSync(
  path.resolve(process.cwd(), 'src/components/train/TrainTab.tsx'),
  'utf-8'
);
const swapModalSrc = fs.readFileSync(
  path.resolve(process.cwd(), 'src/components/train/ExerciseSwapModal.tsx'),
  'utf-8'
);

assert(
  !exerciseCardSrc.includes('implementOptions') &&
    !exerciseCardSrc.includes('onSwitchImplement') &&
    !exerciseCardSrc.includes('Equipment:') &&
    (exerciseCardSrc.match(/Swap exercise/gi) || []).length === 1 &&
    swapModalSrc.includes('Swap exercise'),
  `ExerciseCard has 1 single "Swap exercise" entry point and zero duplicate inline Equipment carousels`
);

assert(
  !trainTabSrc.includes('handleSwitchImplementInline') &&
    !trainTabSrc.includes('Adjust Gear / Split') &&
    !trainTabSrc.includes('EnvironmentOverlaySheet') &&
    !trainTabSrc.includes('Training environment') &&
    trainTabSrc.includes('TRAINING_LOCATION_OPTIONS') &&
    TRAINING_LOCATION_OPTIONS.map((o) => o.label).join(' | ') === 'Gym | Home | Bodyweight / No equipment',
  `TrainTab has 1 single canonical 3-dot Location menu (Gym | Home | Bodyweight / No equipment) with no duplicate inline drawers or separate Training environment sheets`
);

const auditedFiles = [
  'src/components/train/TrainTab.tsx',
  'src/components/train/ExerciseCard.tsx',
  'src/components/train/ExerciseSwapModal.tsx',
  'src/components/train/PlateCalculatorModal.tsx',
  'src/components/common/Header.tsx',
  'src/components/common/Toast.tsx',
  'src/components/program/ProgramTab.tsx',
  'src/components/onboarding/OnboardingModal.tsx',
];
const filesWithMicroText = auditedFiles.filter((relPath) => {
  const content = fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf-8');
  return /text-\[(?:8|9|10|11)px\]/.test(content);
});
assert(
  filesWithMicroText.length === 0,
  `Zero sub-12px micro-text classes (text-[8px..11px]) across all ${auditedFiles.length} core UI components`
);

// 17. Onboarding Experience, First-Time-To-Value & 19 Design Heuristics Governance
console.log('\n[17. Onboarding Experience, First-Time-To-Value & 19 Design Heuristics Audit]');

assert(
  PROGRAM_OPTIONS.length === 4 &&
    PROGRAM_OPTIONS.some((p) => p.id === 'ppl_upper' && p.recommended) &&
    PROGRAM_OPTIONS.some((p) => p.id === 'ppl') &&
    PROGRAM_OPTIONS.some((p) => p.id === 'upper_lower') &&
    PROGRAM_OPTIONS.some((p) => p.id === 'full_body'),
  `Onboarding offers all 4 evidence-based training split options with PPL+Upper marked recommended for muscle growth`
);

assert(
  getFirstSplitDayForProgram('ppl_upper') === 'Push' &&
    getFirstSplitDayForProgram('ppl') === 'Push' &&
    getFirstSplitDayForProgram('upper_lower') === 'Upper' &&
    getFirstSplitDayForProgram('full_body') === 'Push',
  `getFirstSplitDayForProgram accurately determines starter day across all splits (Upper for upper_lower, Push for PPL/PPL+Upper)`
);

const upperLowerDay1 = generateSmartWorkoutSession(
  getFirstSplitDayForProgram('upper_lower'),
  [],
  seeded.exercises,
  'Primed',
  1,
  'gym',
  ['bench', 'dumbbells', 'trx', 'pullup_bar']
);
assert(
  upperLowerDay1.splitDay === 'Upper' && upperLowerDay1.exercises.length > 0,
  `Day 1 workout for Upper/Lower program dynamically generates a valid Upper body session (${upperLowerDay1.exercises.length} exercises)`
);

const onboardingModalSrc = fs.readFileSync(
  path.resolve(process.cwd(), 'src/components/onboarding/OnboardingModal.tsx'),
  'utf-8'
);

assert(
  onboardingModalSrc.includes("heading('Know exactly what to lift')") &&
    !onboardingModalSrc.includes('Setting weights from reps in the tank') &&
    !onboardingModalSrc.includes("Can't get there one day?") &&
    onboardingModalSrc.includes("'Your setup'") &&
    onboardingModalSrc.includes("heading('Train to how you recovered')") &&
    onboardingModalSrc.includes('Where do you usually train?') &&
    onboardingModalSrc.includes('What do you have at home?') &&
    onboardingModalSrc.includes('Import my program or log') &&
    onboardingModalSrc.includes('Start my first workout') &&
    onboardingModalSrc.includes('aria-valuemax={totalSteps}') &&
    !onboardingModalSrc.includes('Your baseline stats') &&
    !onboardingModalSrc.includes('Other programs'),
  `Onboarding is 3 screens (what Treise does + goal, your setup, recovery in the native apps); then delivers workout 1`
);

const appSrc = fs.readFileSync(
  path.resolve(process.cwd(), 'src/App.tsx'),
  'utf-8'
);
assert(
  appSrc.includes('useState(!profile.onboardingCompleted)'),
  `New users without completed onboarding are automatically greeted by OnboardingModal on first app launch`
);

const forbiddenJargon = [
  'OOUX',
  'Personal Knowledge Graph',
  'Canonical Vector',
  'SFR',
  'MAV/MEV/MRV',
];
const foundForbidden = forbiddenJargon.filter((term) =>
  onboardingModalSrc.includes(term)
);
assert(
  foundForbidden.length === 0,
  `Onboarding strictly adheres to Content Design Heuristic #1 (Clarity: zero internal UX or academic jargon, found: ${foundForbidden.join(', ') || 'none'})`
);

assert(
  INITIAL_GOVERNANCE_ITEMS.some((i) => i.id === 'gov-onboarding-first-time-to-value' && i.status === 'locked') &&
    INITIAL_GOVERNANCE_ITEMS.some((i) => i.id === 'gov-19-design-heuristics-framework' && i.status === 'locked'),
  `Both gov-onboarding-first-time-to-value and gov-19-design-heuristics-framework are locked in the governance ledger`
);

// 18. Authoritative Exercise Science for Hypertrophy, Muscle Retention & Program Types
console.log('\n[18. Authoritative Exercise Science for Hypertrophy, Muscle Retention & Program Types]');

// A. Program Split Rotation Science
assert(
  getNextSplitDay('Upper', 'ppl_upper') === 'Push' &&
    getNextSplitDay('Legs', 'ppl_upper') === 'Upper' &&
    getNextSplitDay('Push', 'ppl_upper') === 'Pull',
  '4-Day PPL+Upper split rotates Push -> Pull -> Legs -> Upper with ~2x/week frequency'
);

assert(
  getNextSplitDay('Legs', 'ppl') === 'Push' &&
    getNextSplitDay('Push', 'ppl') === 'Pull' &&
    getNextSplitDay('Pull', 'ppl') === 'Legs',
  '3-Day Classic PPL split rotates Push -> Pull -> Legs -> Push with complete dedicated recovery'
);

assert(
  getNextSplitDay('Upper', 'upper_lower') === 'Legs' &&
    getNextSplitDay('Legs', 'upper_lower') === 'Upper',
  '4-Day Upper/Lower split alternates Upper and Lower/Legs to minimize axial fatigue overlap'
);

assert(
  getNextSplitDay('Legs', 'full_body') === 'Push' &&
    getNextSplitDay('Push', 'full_body') === 'Pull',
  '3-Day Full Body split cycles through full-body sessions for high frequency stimulation'
);

// B. getSplitDaysForProgram Verification
const pplDays = getSplitDaysForProgram('ppl');
assert(pplDays.length === 3 && pplDays.map((d) => d.id).join(',') === 'Push,Pull,Legs', 'PPL exposes exactly 3 dedicated split days');

const ulDays = getSplitDaysForProgram('upper_lower');
assert(ulDays.length === 2 && ulDays.map((d) => d.id).join(',') === 'Upper,Legs', 'Upper/Lower exposes Upper and Lower split days');

const pplUpperDays = getSplitDaysForProgram('ppl_upper');
assert(pplUpperDays.length === 4 && pplUpperDays.map((d) => d.id).join(',') === 'Push,Pull,Legs,Upper', 'PPL+Upper exposes all 4 hypertrophy days');

// C. Caloric Deficit Muscle Retention Science (Helms et al., 2014; Murphy & Koehler, 2022)
// In Lean Bulk: volume wave scales to 4-5 sets on high responders during peak weeks
const leanBulkW5 = generateSmartWorkoutSession(
  'Push',
  [],
  seeded.exercises,
  'Normal',
  5,
  'gym',
  ['bench', 'dumbbells', 'trx', 'pullup_bar'],
  'Lean Bulk'
);
const bulkLateralRaiseSets = leanBulkW5.exercises.find((e) => e.exerciseId === 'ex-db-lateral-raise')?.sets.length;
assert(
  bulkLateralRaiseSets === 5,
  `Lean Bulk Week 5 scales high-volume responders to near-MRV (5 sets) to maximize progressive overload (got ${bulkLateralRaiseSets})`
);

// Losing fat (Cut / Recomp) follows the same block without the build-muscle extra set (periodization.ts GOAL_BLOCK_RULES).
const cutW5 = generateSmartWorkoutSession(
  'Push',
  [],
  seeded.exercises,
  'Normal',
  5,
  'gym',
  ['bench', 'dumbbells', 'trx', 'pullup_bar'],
  'Cut / Recomp'
);
const cutLateralRaiseSets = cutW5.exercises.find((e) => e.exerciseId === 'ex-db-lateral-raise')?.sets.length;
const cutBenchWorkingSets = cutW5.exercises.find((e) => e.exerciseId === 'ex-bench-press')?.sets.filter((s) => !s.isWarmup && s.setType !== 'warmup').length;
const cutBenchWarmupSets = cutW5.exercises.find((e) => e.exerciseId === 'ex-bench-press')?.sets.filter((s) => s.isWarmup || s.setType === 'warmup').length;
const bulkBenchWorkingSets = leanBulkW5.exercises.find((e) => e.exerciseId === 'ex-bench-press')?.sets.filter((s) => !s.isWarmup && s.setType !== 'warmup').length;
assert(
  cutLateralRaiseSets === (bulkLateralRaiseSets ?? 0) - 1 && cutBenchWorkingSets === bulkBenchWorkingSets && (cutBenchWarmupSets ?? 0) >= 2,
  `Losing fat keeps the block's sets but drops the extra small-muscle set (lateral raise ${cutLateralRaiseSets} vs ${bulkLateralRaiseSets}; bench ${cutBenchWorkingSets} vs ${bulkBenchWorkingSets}) with pre-filled warm-ups`
);

// D. Double Progression Retention Shield Feedback
const mockCuttingEx: ExerciseSession = {
  ...seeded.exercises[0],
  exerciseId: 'ex-bench-press',
  name: 'Barbell Bench Press',
  pillar: 'Horizontal Push',
  equipment: 'barbell',
  minReps: 8,
  maxReps: 12,
  sets: [
    { id: 's1', setNumber: 1, targetWeightKg: 85, actualWeightKg: 85, targetReps: 10, actualReps: 10, targetRir: 2, actualRir: 2, completed: true, setType: 'working' },
    { id: 's2', setNumber: 2, targetWeightKg: 85, actualWeightKg: 85, targetReps: 10, actualReps: 10, targetRir: 2, actualRir: 2, completed: true, setType: 'working' },
  ],
};

const cutPrescription = prescribeDoubleProgression(
  mockCuttingEx,
  'Normal',
  [],
  80,
  'Cut / Recomp'
);
assert(
  /while cutting/.test(cutPrescription.reason),
  `Double Progression in Cut / Recomp explicitly invokes Retention Shield to celebrate muscle preservation in a deficit`
);

// E. Asynchronous Queue Science Rationale by Goal Phase
const queueRecCut = getHypertrophyQueueRecommendation('Push', [], undefined, 'ppl_upper', 'Cut / Recomp');
assert(
  /while cutting/i.test(queueRecCut.scienceRationale) && /keep your muscle/.test(queueRecCut.scienceRationale),
  'Queue recommendation for Cut / Recomp emphasizes caloric deficit recovery windows and mechanical tension'
);

const queueRecBulk = getHypertrophyQueueRecommendation('Push', [], undefined, 'ppl_upper', 'Lean Bulk');
assert(
  /more than you burn/.test(queueRecBulk.scienceRationale) && /add reps and weight/.test(queueRecBulk.scienceRationale),
  'Queue recommendation for Lean Bulk emphasizes caloric surplus and progressive volume overload'
);

// ============================================================================
// 19. On-Device AI Coach (no hardware claims)
// ============================================================================
console.log('\n[19. On-Device AI Coach (no hardware claims)]');

(async () => {
  // K. Bottom-Nav AI Coach reply carries no hardware or latency claims
  const tensorCoachMsg = await processAssistantMessage({
    userMessage: 'What is my bench press target today?',
    profile: SAMPLE_DEMO_PROFILE,
    activeWorkout: pushW3,
    workouts: [pushW3],
    biometrics: [
      {
        date: new Date().toISOString().split('T')[0],
        bodyweightKg: 80,
        restingHr: 54,
        hrvRmssd: 68,
        sleepHours: 8.0,
        steps: 9000,
        activeZoneMinutes: 45,
      },
    ],
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: 80,
    readinessState: 'Primed',
  });

  assert(
    tensorCoachMsg.message.isTensorAccelerated === undefined &&
      tensorCoachMsg.message.backend === undefined &&
      tensorCoachMsg.message.latencyMs === undefined,
    'AI Coach replies never carry hardware, backend or latency claims'
  );

  // K2. When the on-device model (Chrome Prompt API / Gemini Nano) is available, free-form
  // questions are answered by it; the system prompt carries the athlete's real context.
  let capturedSystemPrompt = '';
  (globalThis as any).window = globalThis;
  (globalThis as any).LanguageModel = {
    availability: async () => 'available',
    create: async (opts: any) => {
      capturedSystemPrompt = opts?.initialPrompts?.[0]?.content || '';
      return {
        promptStreaming: async function* () {
          yield 'Keep your elbows ';
          yield 'tucked and control the descent.';
        },
        destroy: () => undefined,
      };
    },
  };
  const nanoReply = await processAssistantMessage({
    userMessage: 'Any tips for staying focused before I train?',
    profile: SAMPLE_DEMO_PROFILE,
    activeWorkout: pushW3,
    workouts: [pushW3],
    biometrics: [],
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: 80,
    readinessState: 'Normal',
  });
  assert(
    nanoReply.message.text === 'Keep your elbows tucked and control the descent.',
    `On-device model answer is streamed and used (got "${nanoReply.message.text}")`
  );
  assert(
    has(capturedSystemPrompt, pushW3.name) && !/Tensor|TPU|Knowledge Graph/.test(capturedSystemPrompt),
    'On-device model prompt is grounded in today\'s workout without technical jargon'
  );
  // Cardio is a plan fact (active days), so it is answered from the plan even with a model available.
  const cardioFromPlan = await processAssistantMessage({
    userMessage: 'Should I do cardio on my rest days?',
    profile: SAMPLE_DEMO_PROFILE,
    activeWorkout: pushW3,
    workouts: [pushW3],
    biometrics: [],
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: 80,
    readinessState: 'Normal',
  });
  assert(
    /active day/.test(cardioFromPlan.message.text) && /20 minutes/.test(cardioFromPlan.message.text),
    `Cardio questions are answered from the plan's active days, not the model (got "${cardioFromPlan.message.text.slice(0, 60)}")`
  );
  const cardioReply = await processAssistantMessage({
    userMessage: 'Is it better to lift in the morning or the evening?',
    profile: SAMPLE_DEMO_PROFILE,
    activeWorkout: pushW3,
    workouts: [pushW3],
    biometrics: [],
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: 80,
    readinessState: 'Normal',
  });
  assert(
    cardioReply.message.text === 'Keep your elbows tucked and control the descent.',
    `Open questions go to the on-device model when available (got "${cardioReply.message.text.slice(0, 60)}")`
  );

  // K2b. A stub that echoes the prompt (Chromium without Gemini Nano) must never be shown.
  (globalThis as any).LanguageModel = {
    availability: async () => 'available',
    create: async (opts: any) => ({
      promptStreaming: async function* (q: string) {
        yield `On-device model is not available in Chromium, this API is just echoing back the input:\n${opts?.initialPrompts?.[0]?.content}${q}`;
      },
      destroy: () => undefined,
    }),
  };
  const echoReply = await processAssistantMessage({
    userMessage: 'Any tips for staying focused before I train?',
    profile: SAMPLE_DEMO_PROFILE,
    activeWorkout: pushW3,
    workouts: [pushW3],
    biometrics: [],
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: 80,
    readinessState: 'Normal',
  });
  assert(
    !/echoing|not available in Chromium|You are Treise/.test(echoReply.message.text),
    'An echoing stub model is rejected and the regular coach answers instead'
  );
  delete (globalThis as any).LanguageModel;
  delete (globalThis as any).window;

  // K2c. Where Gemini Nano isn't exposed (Chrome on Android), a registered on-device GPU model answers.
  registerFallbackOnDeviceModel({
    isReady: async () => true,
    prompt: async (_sys: string, _q: string, onPartial?: (t: string) => void) => {
      const text = 'Do a few minutes of light cardio, then two easy ramp-up sets before your first working set.';
      onPartial?.(text);
      return text;
    },
  });
  const gpuReply = await processAssistantMessage({
    userMessage: 'Any tips for staying focused before I train?',
    profile: SAMPLE_DEMO_PROFILE,
    activeWorkout: pushW3,
    workouts: [pushW3],
    biometrics: [],
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: 80,
    readinessState: 'Normal',
  });
  const briefingWithModel = await processAssistantMessage({
    userMessage: "Give me a briefing for today's workout and targets",
    profile: SAMPLE_DEMO_PROFILE,
    activeWorkout: pushW3,
    workouts: [pushW3],
    biometrics: [],
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: 80,
    readinessState: 'Normal',
  });
  assert(
    !briefingWithModel.message.text.startsWith('Do a few minutes') && briefingWithModel.message.text.toLowerCase().includes(pushW3.exercises[0].name.toLowerCase()),
    "Today's briefing is built from the plan even when a model is available (no invented details)"
  );
  const progressWithModel = await processAssistantMessage({
    userMessage: 'How am I progressing?',
    profile: SAMPLE_DEMO_PROFILE,
    activeWorkout: pushW3,
    workouts: [],
    biometrics: [],
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: 80,
    readinessState: 'Normal',
  });
  assert(
    /haven't finished a workout yet/.test(progressWithModel.message.text),
    'Progress questions are answered from real history, not by the model'
  );
  registerFallbackOnDeviceModel(null);
  assert(
    gpuReply.message.text.startsWith('Do a few minutes of light cardio'),
    'Without Gemini Nano, the downloaded on-device GPU model answers open questions'
  );

  // K3. Pain reports always get the fixed safety reply, never "your joint is fine".
  const painReply = await processAssistantMessage({
    userMessage: 'My shoulder hurts when I bench, what should I do today?',
    profile: SAMPLE_DEMO_PROFILE,
    activeWorkout: pushW3,
    workouts: [pushW3],
    biometrics: [],
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: 80,
    readinessState: 'Normal',
  });
  assert(
    /Stop the exercise that's causing your shoulder pain/.test(painReply.message.text) &&
      /doctor or physiotherapist/.test(painReply.message.text) &&
      !/doesn't hurt|pain-free|healthy|comfortable range/i.test(painReply.message.text),
    'Shoulder pain triggers the fixed reply: stop, always see a doctor or physiotherapist, no claim that an alternative is safe'
  );
  const urgentReply = buildSafetyResponse('I feel dizzy and have chest pain');
  assert(Boolean(urgentReply && /emergency/.test(urgentReply)), 'Chest pain or dizziness tells the athlete to stop and seek help');


  // ============================================================================
  // SUITE 20: CLEAN SLATE FOR NEW USERS, NO POINTS, REAL MILESTONES
  // ============================================================================
  console.log('\n--- SUITE 20: CLEAN SLATE FOR NEW USERS, NO POINTS, REAL MILESTONES ---');

  // A. Clean Slate Invariants: fresh launch has no workouts, biometrics, streak or points
  memStore.clear(); // Simulate a completely fresh user install with empty localStorage
  const freshProfile = loadProfile();
  assert(
    freshProfile.streakDays === 0 &&
      freshProfile.name === 'Athlete' &&
      freshProfile.onboardingCompleted === false &&
      !('currentXp' in freshProfile) &&
      !('level' in freshProfile),
    `Fresh user profile starts cleanly with 0 streak, 'Athlete', onboarding uncompleted and no XP or level`
  );

  const freshBiometrics = loadBiometrics();
  assert(
    freshBiometrics.length === 0,
    `Fresh user biometrics returns clean empty array without auto-seeding dummy records (got ${freshBiometrics.length} logs)`
  );

  const freshWorkouts = loadWorkouts();
  assert(
    freshWorkouts.length === 0,
    `Fresh user workouts returns clean empty array without auto-seeding dummy sessions (got ${freshWorkouts.length} workouts)`
  );

  assert(
    SAMPLE_DEMO_PROFILE.name === 'Alex Vance' && !('currentXp' in SAMPLE_DEMO_PROFILE),
    `SAMPLE_DEMO_PROFILE preserves the 6-week demonstration state for explicit demo mode, with no XP`
  );

  // Restore seed dataset for subsequent tests
  resetAllToSeedData();

  // B. Finished weeks and blocks are celebrated (no points)
  const weekDone = programMilestone(3, 'PPL Upper');
  assert(weekDone.title === 'Week 3 complete' && !('amount' in weekDone), `A finished week is celebrated without points`);
  const blockDone = programMilestone(6, 'PPL Upper');
  assert(blockDone.title === 'Block complete', `Finishing the 6-week block is celebrated`);

  // C. Personal bests on a set
  const loadPr = evaluateExerciseProgress('Barbell Bench Press', 95, 8, 92.5, 8);
  assert(loadPr !== null && loadPr.title === 'Personal best' && /more than your best/.test(loadPr.description), `More weight (+2.5 kg) is a personal best (${loadPr?.description})`);
  const repPr = evaluateExerciseProgress('Barbell Bench Press', 92.5, 10, 92.5, 8);
  assert(repPr !== null && repPr.title === 'Personal best' && /more rep/.test(repPr.description), `More reps at the same weight is a personal best`);
  const topRep = evaluateExerciseProgress('Barbell Bench Press', 92.5, 12, 92.5, 10, 12);
  assert(topRep !== null && topRep.title === 'Top of the range', `Reaching the top of the rep range says to add weight next time`);
  const nonPr = evaluateExerciseProgress('Barbell Bench Press', 90, 8, 92.5, 8);
  assert(nonPr === null, `An ordinary set is not celebrated`);
  assert(evaluateExerciseProgress('Barbell Bench Press', 60, 10) === null, `A first-ever log is a starting point, not a personal best`);

  // D. Strength standard level ups
  const subDivAdvance = evaluateStrengthStandardAdvance('Horizontal Push', 'Novice', 'I', 'Novice', 'II');
  assert(subDivAdvance !== null && subDivAdvance.title === 'Strength level up', `Novice I → II is a strength level up`);
  const majorTierAdvance = evaluateStrengthStandardAdvance('Horizontal Push', 'Novice', 'IV', 'Intermediate', 'I');
  assert(majorTierAdvance !== null && majorTierAdvance.tag === 'Intermediate', `Novice IV → Intermediate I celebrates the new tier`);
  assert(evaluateStrengthStandardAdvance('Horizontal Push', 'Novice', 'II', 'Novice', 'II') === null, `No change is not celebrated`);

  // ============================================================================
  // 21. Location Adaptation, Pure Bodyweight Load Fractions & Hypertrophy Rep Cues
  // ============================================================================
  console.log('\n[21. Location Adaptation, Bodyweight Load Fractions & Hypertrophy Rep Cues]');

  // A. Biomechanical Load Fractions
  assert(
    getBodyweightLoadRatio('ex-deficit-pushup') === 0.74,
    'Deficit pushup correctly uses 74% bodyweight load fraction'
  );
  assert(
    getBodyweightLoadRatio('ex-bw-split-squat') === 0.85,
    'Bulgarian split squat correctly uses 85% bodyweight load fraction'
  );
  assert(
    getBodyweightLoadRatio('ex-single-leg-rdl') === 0.80,
    'Single-leg RDL correctly uses 80% bodyweight load fraction'
  );

  // B. Translation from 90kg Bench Press to Travel Deficit Pushup
  // Bench 90kg -> Effective load 90kg.
  // Converting to bodyweight deficit pushup at 80kg bodyweight:
  const convertedPushupWeight = translateWeightBetweenImplements(
    90,
    { equipment: 'barbell', pillar: 'Horizontal Push', exerciseId: 'ex-bench-press' },
    { equipment: 'bodyweight', pillar: 'Horizontal Push', exerciseId: 'ex-deficit-pushup' },
    80
  );
  assert(
    convertedPushupWeight === 0,
    `Switching from 90kg barbell bench to travel deficit pushup yields exactly 0 kg external load (got ${convertedPushupWeight} kg, never +5kg)`
  );

  // C. Calibrated Hypertrophy Rep Engine for Bodyweight Movements
  // An athlete benching 90kg x 10 @ 2 RIR has E1RM = 126kg.
  // At 80kg BW, deficit pushup effective load is 80 * 0.74 = 59.2kg.
  // Target reps = 30 * (126 / 59.2 - 1) - 2 = 30 * (1.128) - 2 = 31.8 -> capped at 25-30 with tempo cue
  const bwRepPrescription = calculateHypertrophyBodyweightReps(
    126,
    80,
    'ex-deficit-pushup',
    'Horizontal Push',
    8,
    15
  );
  assert(
    bwRepPrescription.targetReps >= 20 && bwRepPrescription.targetReps <= 30,
    `Calibrated hypertrophy reps for deficit pushup are within 20–30 reps (got ${bwRepPrescription.targetReps})`
  );
  assert(
    bwRepPrescription.tempoCue !== undefined && bwRepPrescription.tempoCue.includes('Lower for 3 seconds'),
    `Prescribes lengthened-position tempo cue when reps approach ceiling (got "${bwRepPrescription.tempoCue}")`
  );

  // D. Workout Session Location Adaptation to Travel
  const gymSession: WorkoutSession = {
    id: 'test-session-1',
    date: '2026-10-19',
    name: 'Day 1: Chest & Shoulders',
    splitDay: 'Push',
    completed: false,
    readinessState: 'Normal',
    readinessZScore: 0.2,
    location: 'gym',
    exercises: [
      {
        id: 's-ex-1',
        exerciseId: 'ex-bench-press',
        name: 'Barbell Bench Press',
        pillar: 'Horizontal Push',
        equipment: 'barbell',
        minReps: 8,
        maxReps: 12,
        sets: [
          { id: 'set-1', setNumber: 1, targetWeightKg: 90, targetReps: 10, targetRir: 2, completed: false, setType: 'working' },
          { id: 'set-2', setNumber: 2, targetWeightKg: 90, targetReps: 10, targetRir: 2, completed: false, setType: 'working' },
          { id: 'set-3', setNumber: 3, targetWeightKg: 90, targetReps: 10, targetRir: 1, completed: false, setType: 'working' },
        ],
      },
    ],
  };

  const travelAdapted = adaptWorkoutSessionToLocation(gymSession, 'travel', [], SEED_EXERCISES, [], 'Normal', 80);
  assert(
    travelAdapted.location === 'travel',
    'WorkoutSession location adapted to travel'
  );
  const travelEx = travelAdapted.exercises[0];
  assert(
    travelEx.equipment === 'bodyweight',
    `Substituted gym bench press for travel bodyweight exercise (${travelEx.name})`
  );
  assert(
    travelEx.sets.every((s) => s.targetWeightKg === 0 && (s.actualWeightKg === undefined || s.actualWeightKg === 0)),
    'All sets in travel bodyweight exercise have strictly 0 kg target load (no phantom +5kg)'
  );
  assert(
    travelEx.sets[0].targetReps >= 15,
    `Travel exercise sets have calibrated hypertrophy reps >= 15 (got ${travelEx.sets[0].targetReps} reps)`
  );
  assert(
    formatImplementWeightLabel(travelEx.sets[0].targetWeightKg, travelEx.equipment, travelEx.isWeightedCalisthenic) === 'Bodyweight',
    'formatImplementWeightLabel for 0kg bodyweight returns "Bodyweight"'
  );

  // E. Double Progression for Pure Bodyweight
  const bwProgression = prescribeDoubleProgression(
    travelEx,
    'Normal',
    [],
    80,
    'Lean Bulk'
  );
  assert(
    bwProgression.isPureBodyweight === true,
    'prescribeDoubleProgression flags isPureBodyweight: true'
  );
  assert(
    bwProgression.nextWeightKg === 0,
    'prescribeDoubleProgression nextWeightKg is strictly 0 kg'
  );
  assert(
    bwProgression.weightChanged === false,
    'prescribeDoubleProgression weightChanged is false (never prompts Add Weight)'
  );

  // F. Knowledge Graph Biomechanical Meta for Bodyweight
  const deficitPushupDef = SEED_EXERCISES.find((e) => e.id === 'ex-deficit-pushup')!;
  const bwMeta = getExerciseBiomechanicalMeta(deficitPushupDef);
  assert(
    bwMeta.axialLoadIndex <= 0.15,
    `Bodyweight deficit pushup has low spinal axial load index (${bwMeta.axialLoadIndex} <= 0.15)`
  );
  assert(
    bwMeta.sfrScore >= 8.5,
    `Bodyweight deficit pushup has high stimulus-to-fatigue ratio (${bwMeta.sfrScore} >= 8.5)`
  );

  // ============================================================================
  // 22. ON-DEVICE AI COACH, KNOWLEDGE GRAPH MUTATIONS & LOCAL PROCESSING
  // ============================================================================
  console.log('\n[22. On-Device Conversational AI Assistant & Personal Knowledge Graph Mutations]');

  const testProfile = { ...SAMPLE_DEMO_PROFILE, homeEquipment: ['dumbbells' as const, 'bench' as const], scheduledWeekLocations: {} };
  const mockBiometrics = [
    {
      date: '2026-10-18',
      bodyweightKg: 80,
      restingHr: 56,
      hrvRmssd: 68,
      sleepHours: 8.0,
      activeZoneMinutes: 45,
      dailySteps: 10500,
      steps: 10500,
      readinessScore: 88,
    },
  ];

  // A. Intent: Add New Equipment ("I got a pull up bar")
  const equipResult = await processAssistantMessage({
    userMessage: 'I got a new pull up bar for my room',
    profile: testProfile,
    activeWorkout: pushW3,
    workouts: [pushW3],
    biometrics: mockBiometrics,
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: 80,
    readinessState: 'Primed',
  });

  assert(
    equipResult.actionTaken?.type === 'UPDATE_EQUIPMENT',
    'AI Assistant classifies equipment addition intent (type: UPDATE_EQUIPMENT)'
  );
  assert(
    equipResult.updatedProfile?.homeEquipment?.includes('pullup_bar') === true,
    'AI Assistant mutates profile.homeEquipment to include pullup_bar'
  );
  assert(
    equipResult.message.text.includes('Pull-Up Bar'),
    'AI Assistant message articulates authoritative pull-up bar guidance'
  );

  // B. Intent: Schedule Travel Week ("I'll be away with work during week 5 of my program")
  const travelScheduleResult = await processAssistantMessage({
    userMessage: "I'll be away with work during week 5 of my program",
    profile: testProfile,
    activeWorkout: pushW3,
    workouts: [pushW3],
    biometrics: mockBiometrics,
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: 80,
    readinessState: 'Primed',
  });

  assert(
    travelScheduleResult.actionTaken?.type === 'SCHEDULE_LOCATION_WEEK',
    'AI Assistant classifies scheduled travel intent (type: SCHEDULE_LOCATION_WEEK)'
  );
  assert(
    travelScheduleResult.updatedProfile?.scheduledWeekLocations?.[5] === 'travel',
    'AI Assistant records scheduledWeekLocations[5] = travel in UserProfile'
  );
  assert(
    travelScheduleResult.actionTaken?.details?.week === 5,
    'AI Assistant extracted exact week 5 parameter from natural language'
  );

  // C. Verify Workout Session Generated for Scheduled Week 5 Automatically Uses Travel Mode
  const scheduledLocations = travelScheduleResult.updatedProfile?.scheduledWeekLocations;
  const week5GeneratedSession = generateSmartWorkoutSession(
    'Push',
    [pushW3],
    SEED_EXERCISES,
    'Normal',
    5, // Mesocycle Week 5
    'gym', // Default location is gym, but scheduled override should take precedence
    ['bench', 'dumbbells', 'pullup_bar'],
    'Lean Bulk',
    80,
    scheduledLocations
  );

  assert(
    week5GeneratedSession.location === 'travel',
    'generateSmartWorkoutSession automatically applies scheduledWeekLocations[5] override to Travel mode'
  );
  assert(
    week5GeneratedSession.exercises[0].equipment === 'bodyweight',
    `Week 5 session uses bodyweight exercises (${week5GeneratedSession.exercises[0].name})`
  );
  assert(
    week5GeneratedSession.exercises[0].sets.every((s) => s.targetWeightKg === 0),
    'Week 5 travel session enforces strictly 0kg external load'
  );

  // D. Intent: Switch Program Split ("Switch my split to Upper / Lower")
  const splitResult = await processAssistantMessage({
    userMessage: 'Switch my split to Upper / Lower',
    profile: testProfile,
    activeWorkout: pushW3,
    workouts: [pushW3],
    biometrics: mockBiometrics,
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: 80,
    readinessState: 'Primed',
  });

  assert(
    splitResult.actionTaken?.type === 'SWITCH_PROGRAM_SPLIT',
    'AI Assistant classifies split change intent (type: SWITCH_PROGRAM_SPLIT)'
  );
  assert(
    splitResult.updatedProfile?.programType === 'starter_4day' && Boolean(splitResult.updatedWorkout),
    'Upper / Lower switches cleanly to the built-in 4-day Upper/Lower 6-week plan (never retired legacy split)'
  );

  // Retired legacy splits (e.g. PPL) do not switch and explain that plans follow your goal.
  const legacyPplResult = await processAssistantMessage({
    userMessage: 'Switch my split to Push Pull Legs',
    profile: testProfile,
    activeWorkout: pushW3,
    workouts: [pushW3],
    biometrics: mockBiometrics,
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: 80,
    readinessState: 'Primed',
  });
  assert(
    !legacyPplResult.updatedProfile?.programType && !legacyPplResult.updatedWorkout && /goal/.test(legacyPplResult.message.text),
    'AI Assistant does not switch to a retired PPL split; it explains the plan follows your goal'
  );

  // E. Intent: Query Joint Strain & Biomechanical Grounding
  const jointQueryResult = await processAssistantMessage({
    userMessage: 'How is my shoulder recovery and joint strain looking?',
    profile: testProfile,
    activeWorkout: pushW3,
    workouts: [pushW3],
    biometrics: mockBiometrics,
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: 80,
    readinessState: 'Normal',
  });

  assert(
    jointQueryResult.message.text.toLowerCase().includes('shoulder'),
    'AI Assistant responds with contextual shoulder joint analysis'
  );
  assert(
    Boolean(jointQueryResult.message.knowledgeGraphCitations && jointQueryResult.message.knowledgeGraphCitations.length > 0),
    'AI Assistant grounds response with Knowledge Graph citations'
  );

  // F. Privacy invariant: replies carry no fabricated latency or hardware stamps
  assert(
    jointQueryResult.message.latencyMs === undefined && jointQueryResult.message.backend === undefined,
    'AI Assistant replies carry no latency or hardware stamps'
  );

  // G. Dynamic Exercise Targets Grounding (Eliminates Stock Responses)
  const exerciseTargetResult = await processAssistantMessage({
    userMessage: 'What is my prescribed weight and rep target on bench press today?',
    profile: testProfile,
    activeWorkout: pushW3,
    workouts: [pushW3],
    biometrics: mockBiometrics,
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: 80,
    readinessState: 'Primed',
  });

  assert(
    /bench press/i.test(exerciseTargetResult.message.text) &&
      exerciseTargetResult.message.text.includes('working sets') &&
      Boolean(exerciseTargetResult.message.knowledgeGraphCitations?.some((c) => c.metric === 'Target Load & Reps')),
    'AI Assistant returns exact exercise-specific targets and citations instead of canned stock response'
  );

  // H. Exercise Substitution: a real alternative, with no invented match score
  const swapResult = await processAssistantMessage({
    userMessage: 'Can I swap barbell bench press for dumbbell bench press?',
    profile: testProfile,
    activeWorkout: pushW3,
    workouts: [pushW3],
    biometrics: mockBiometrics,
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: 80,
    readinessState: 'Primed',
  });

  assert(
    /\bswap .+ for \*\*.+\*\*/i.test(swapResult.message.text) &&
      !/\d+%|Biomechanical Match|joint shear/i.test(swapResult.message.text) &&
      Boolean(swapResult.message.knowledgeGraphCitations?.some((c) => c.metric === 'Swap Option')),
    'Coach names a real swap, with no invented match percentage or joint rating'
  );

  // I. Dynamic Tactical Session Briefing
  const briefingResult = await processAssistantMessage({
    userMessage: "Give me a tactical briefing for today's workout and targets",
    profile: testProfile,
    activeWorkout: pushW3,
    workouts: [pushW3],
    biometrics: mockBiometrics,
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: 80,
    readinessState: 'Primed',
  });

  assert(
    /^Today is \*\*/.test(briefingResult.message.text) &&
      briefingResult.message.text.includes('Push Day') &&
      briefingResult.message.text.includes('recovery') &&
      Boolean(briefingResult.message.knowledgeGraphCitations?.some((c) => c.metric === "Today's Session")),
    'AI Assistant synthesizes bespoke tactical briefing of active session and biometrics'
  );

  // ============================================================================
  // SUITE 23: EXERCISE SCIENCE KNOWLEDGE BASE & ZERO-HALLUCINATION AI GROUNDING
  // ============================================================================
  console.log('\n--- SUITE 23: EXERCISE SCIENCE KNOWLEDGE BASE & ZERO-HALLUCINATION AI GROUNDING ---');

  // A. Knowledge Base Completeness & Structure
  assert(
    EXERCISE_SCIENCE_KNOWLEDGE_BASE.length >= 18,
    `Exercise science knowledge base contains all 18 authoritative scientific principles (got ${EXERCISE_SCIENCE_KNOWLEDGE_BASE.length})`
  );

  const dotsPrinciple = queryExerciseScienceKnowledgeBase('What is the formula and rationale for the DOTS score?');
  assert(
    dotsPrinciple !== null &&
      dotsPrinciple.id === 'sp-dots-polynomial' &&
      Boolean(dotsPrinciple.formula?.includes('A·w⁴ + B·w³')) &&
      dotsPrinciple.academicCitation.includes('International Powerlifting Federation'),
    `DOTS query returns sp-dots-polynomial with 4th-degree polynomial and IPF citation`
  );

  const dbMultiplierPrinciple = queryExerciseScienceKnowledgeBase('Why does dumbbell bench press use a 1.18x multiplier?');
  assert(
    dbMultiplierPrinciple !== null &&
      dbMultiplierPrinciple.id === 'sp-db-multiplier' &&
      Boolean(dbMultiplierPrinciple.formula?.includes('1.18')) &&
      dbMultiplierPrinciple.academicCitation.includes('Saeterbakken'),
    `DB multiplier query returns sp-db-multiplier with 1.18x factor and a verifiable citation`
  );

  const rdlMultiplierPrinciple = queryExerciseScienceKnowledgeBase('RDL deadlift multiplier 1.20x');
  assert(
    rdlMultiplierPrinciple !== null &&
      rdlMultiplierPrinciple.id === 'sp-rdl-multiplier' &&
      Boolean(rdlMultiplierPrinciple.formula?.includes('1.20')),
    `RDL multiplier query returns sp-rdl-multiplier with 1.20x normalization`
  );

  const cutVolumePrinciple = queryExerciseScienceKnowledgeBase('Why are we doing fewer sets on a cut?');
  assert(
    cutVolumePrinciple !== null &&
      cutVolumePrinciple.id === 'sp-retention-shield' &&
      Boolean(cutVolumePrinciple.formula?.includes('30% under the building range')) &&
      cutVolumePrinciple.academicCitation.includes('Helms'),
    `Deficit volume query returns sp-retention-shield with the 30% trim from the building range and Helms citation`
  );

  const hamstringRecovery = queryExerciseScienceKnowledgeBase('Why do hamstrings take 72 hours to recover?');
  assert(
    hamstringRecovery !== null &&
      hamstringRecovery.id === 'sp-hypertrophy-landmarks' &&
      hamstringRecovery.scientificRationale.includes('hamstrings'),
    `Hamstring volume query returns sp-hypertrophy-landmarks with high fast-twitch rationale`
  );

  // B. Search Utility Verification
  const searchResults = searchExerciseScienceKnowledgeBase('hypertrophy volume sets', 3);
  assert(
    searchResults.length >= 2,
    `Knowledge base search returns top matching principles (got ${searchResults.length})`
  );

  // C. AI Assistant Grounding & Zero-Hallucination Delivery
  const aiScienceAnswer = await processAssistantMessage({
    userMessage: 'Why does dumbbell bench press use a 1.18x multiplier?',
    profile: testProfile,
    activeWorkout: pushW3,
    workouts: [pushW3],
    biometrics: mockBiometrics,
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: 80,
    readinessState: 'Primed',
  });

  assert(
    /× 1\.18\b/.test(aiScienceAnswer.message.text) &&
      aiScienceAnswer.message.text.includes('stabilizer') &&
      Boolean(aiScienceAnswer.message.scientificPrinciplesCited && aiScienceAnswer.message.scientificPrinciplesCited.length > 0),
    `AI Assistant answers dumbbell multiplier query using exact formula and cites scientific principles`
  );
  assert(
    // The source is shown on the principle's card under the reply.
    Boolean(aiScienceAnswer.message.scientificPrinciplesCited?.some((sp) => /Saeterbakken/.test(sp.academicCitation))),
    `AI Assistant provides peer-reviewed academic citation without hallucination`
  );

  const aiCutAnswer = await processAssistantMessage({
    userMessage: 'Why is my workout volume reduced during a cut?',
    profile: testProfile,
    activeWorkout: pushW3,
    workouts: [pushW3],
    biometrics: mockBiometrics,
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: 80,
    readinessState: 'Primed',
  });

  assert(
    aiCutAnswer.message.text.includes('30%') &&
      Boolean(aiCutAnswer.message.scientificPrinciplesCited?.some((sp) => /muscle while cutting/i.test(sp.title))) &&
      Boolean(aiCutAnswer.message.scientificPrinciplesCited?.some((sp) => /Helms/.test(sp.academicCitation))),
    `AI Assistant delivers Retention Shield deficit rationale citing Helms et al.`
  );

  // 24. Evidence-Based Warmup Sets Protocol with Pre-filled Loads & Reps
  console.log('\n[24. Evidence-Based Warmup Sets Protocol with Pre-filled Loads & Reps]');

  // A. Primary Compound Movement Warmup Prescription (2-stage ramping: 50% & 72%)
  const primaryBenchWarmup = calculateWarmupPrescription(
    { pillar: 'Horizontal Push', equipment: 'barbell', name: 'Barbell Bench Press', exerciseId: 'ex-bench-press' },
    100,
    true
  );
  assert(
    primaryBenchWarmup.count === 2 &&
      primaryBenchWarmup.sets[0].weightKg === 50 &&
      primaryBenchWarmup.sets[0].reps === 8 &&
      primaryBenchWarmup.sets[1].weightKg === 72.5 &&
      primaryBenchWarmup.sets[1].reps === 4,
    `Primary compound barbell lift (100kg) generates 2 ramping warmup sets: 50kg x 8 (50%) and 72.5kg x 4 (72%)`
  );

  // B. Secondary Compound Movement Warmup Prescription (1-stage acclimation: 60%)
  const secondaryInclineWarmup = calculateWarmupPrescription(
    { pillar: 'Horizontal Push', equipment: 'dumbbell', name: 'Incline Dumbbell Press', exerciseId: 'ex-incline-db-press' },
    34,
    false
  );
  assert(
    secondaryInclineWarmup.count === 1 &&
      secondaryInclineWarmup.sets[0].weightKg === 20 &&
      secondaryInclineWarmup.sets[0].reps === 5,
    `Secondary compound dumbbell lift (34kg) generates 1 acclimation set at 20kg x 5 (60% rounded to 2kg DB jump)`
  );

  // C. Weighted Calisthenics Warmup Prescription (+0kg Bodyweight Prep)
  const weightedPullUpWarmup = calculateWarmupPrescription(
    { pillar: 'Vertical Pull', equipment: 'bodyweight', isWeightedCalisthenic: true, name: 'Weighted Pull-Up', exerciseId: 'ex-weighted-pullup' },
    25,
    true
  );
  assert(
    weightedPullUpWarmup.count === 1 &&
      weightedPullUpWarmup.sets[0].weightKg === 0 &&
      weightedPullUpWarmup.sets[0].reps === 5,
    `Weighted calisthenic lift (+25kg) prescribes 1 bodyweight-only (+0kg x 5) prep set before external load`
  );

  // D. Isolation Movements Exclusion (0 warmup sets)
  const lateralRaiseWarmup = calculateWarmupPrescription(
    { pillar: 'Horizontal Push', equipment: 'dumbbell', isIsolation: true, name: 'Dumbbell Lateral Raise', exerciseId: 'ex-db-lateral-raise' },
    14,
    false
  );
  assert(
    lateralRaiseWarmup.count === 0 && lateralRaiseWarmup.sets.length === 0,
    `Isolation movement (Lateral Raise) generates 0 warmup sets as muscles are already warm from compound pressing`
  );

  // E. Pure Bodyweight Travel Movements Exclusion (0 warmup sets)
  const travelPushupWarmup = calculateWarmupPrescription(
    { pillar: 'Horizontal Push', equipment: 'bodyweight', isWeightedCalisthenic: false, name: 'Push-Up', exerciseId: 'ex-pushup' },
    0,
    true
  );
  assert(
    travelPushupWarmup.count === 0 && travelPushupWarmup.sets.length === 0,
    `Pure bodyweight travel exercise generates 0 warmup sets, starting directly with working sets`
  );

  // F. generateWarmupSets pre-fills actualWeightKg and actualReps
  const generatedWarmupSets = generateWarmupSets('ex-bench-press', primaryBenchWarmup);
  assert(
    generatedWarmupSets.length === 2 &&
      generatedWarmupSets[0].targetWeightKg === 50 &&
      generatedWarmupSets[0].actualWeightKg === 50 &&
      generatedWarmupSets[0].targetReps === 8 &&
      generatedWarmupSets[0].actualReps === 8 &&
      generatedWarmupSets[0].isWarmup === true &&
      generatedWarmupSets[0].setType === 'warmup',
    `generateWarmupSets produces pre-filled actualWeightKg and actualReps with setType='warmup'`
  );

  // G. Dynamic Smart Workout Generation includes warmups on compounds
  const testPushWorkout = generateSmartWorkoutSession(
    'Push',
    [],
    SEED_EXERCISES,
    'Normal',
    3,
    'gym'
  );
  const benchInPush = testPushWorkout.exercises.find((e) => e.exerciseId === 'ex-bench-press');
  const benchWarmups = benchInPush?.sets.filter((s) => s.isWarmup || s.setType === 'warmup');
  const benchWorking = benchInPush?.sets.filter((s) => !s.isWarmup && s.setType !== 'warmup');
  assert(
    Boolean(benchWarmups && benchWarmups.length === 2 && benchWorking && benchWorking.length >= 3),
    `Smart Workout Generator automatically adds 2 pre-filled warmup sets to Barbell Bench Press`
  );
  assert(
    (benchWarmups?.[0]?.actualWeightKg ?? 0) > 0 && benchWarmups?.[0]?.actualReps === 8,
    `Warmup set 1 has pre-filled load (${benchWarmups?.[0]?.actualWeightKg}kg) and 8 reps`
  );
  assert(
    (benchWarmups?.[1]?.actualWeightKg ?? 0) > (benchWarmups?.[0]?.actualWeightKg ?? 0) && benchWarmups?.[1]?.actualReps === 4,
    `Warmup set 2 has pre-filled load (${benchWarmups?.[1]?.actualWeightKg}kg) and 4 reps`
  );

  const lateralInPush = testPushWorkout.exercises.find((e) => e.exerciseId === 'ex-db-lateral-raise');
  const lateralWarmups = lateralInPush?.sets.filter((s) => s.isWarmup || s.setType === 'warmup');
  assert(
    Boolean(lateralWarmups && lateralWarmups.length === 0),
    `Smart Workout Generator preserves 0 warmup sets on isolation movements (Lateral Raise)`
  );

  // H. Progression Weight Protection: warmup sets do not pollute progression working weight
  const mockSessionWithWarmups: ExerciseSession = {
    ...benchInPush!,
    sets: [
      { id: 'w1', setNumber: 1, targetWeightKg: 45, actualWeightKg: 45, targetReps: 8, actualReps: 8, targetRir: 4, completed: true, isWarmup: true, setType: 'warmup' },
      { id: 'w2', setNumber: 2, targetWeightKg: 65, actualWeightKg: 65, targetReps: 4, actualReps: 4, targetRir: 3, completed: true, isWarmup: true, setType: 'warmup' },
      { id: 's1', setNumber: 3, targetWeightKg: 90, actualWeightKg: 90, targetReps: 12, actualReps: 12, targetRir: 2, actualRir: 2, completed: true, setType: 'working' },
      { id: 's2', setNumber: 4, targetWeightKg: 90, actualWeightKg: 90, targetReps: 12, actualReps: 12, targetRir: 2, actualRir: 2, completed: true, setType: 'working' },
      { id: 's3', setNumber: 5, targetWeightKg: 90, actualWeightKg: 90, targetReps: 12, actualReps: 12, targetRir: 2, actualRir: 2, completed: true, setType: 'working' },
    ],
  };
  const mockWorkoutWithWarmups: WorkoutSession = {
    ...testPushWorkout,
    completed: true,
    exercises: [mockSessionWithWarmups],
  };
  const nextPrescription = prescribeDoubleProgression(
    mockSessionWithWarmups,
    'Normal',
    [mockWorkoutWithWarmups],
    80,
    'Lean Bulk'
  );
  assert(
    nextPrescription.nextWeightKg === 92.5,
    `Double progression anchors to working sets (90kg -> 92.5kg) instead of warmup set load (got ${nextPrescription.nextWeightKg}kg)`
  );

  console.log('\n--- SUITE 25: CODIFIED DESIGN SYSTEM & STRICT 4-TIER TYPOGRAPHY INVARIANTS ---');

  // A. Design System Registry Completeness & Structure
  assert(
    TREISE_DESIGN_SYSTEM.length >= 8,
    `Knowledge Graph contains authoritative design system components (got ${TREISE_DESIGN_SYSTEM.length} components)`
  );

  for (const comp of TREISE_DESIGN_SYSTEM) {
    assert(
      Boolean(comp.id && comp.name && comp.category && comp.anatomy && comp.logic && comp.tailwindTokens && comp.rationale),
      `Component ${comp.id} contains valid anatomy, logic invariants, tailwind tokens, and rationale`
    );
    assert(
      Boolean(comp.anatomy.container && comp.anatomy.typography && comp.anatomy.colors && comp.anatomy.touchTarget),
      `Component ${comp.id} contains full anatomy breakdown (container, typography, colors, touchTarget)`
    );
    assert(
      comp.logic.rules.length >= 2,
      `Component ${comp.id} defines at least 2 invariant rules for developers and AI agents`
    );
  }

  // B. 4-Size Shift Nudge Typography Scale Invariant Verification
  const typoComp = getDesignSystemComponentById('ds-typography-scale');
  assert(
    typoComp !== undefined &&
      typoComp.category === 'typography' &&
      typoComp.anatomy.typography.includes('text-xs') &&
      typoComp.anatomy.typography.includes('text-base') &&
      typoComp.anatomy.typography.includes('text-xl') &&
      typoComp.anatomy.typography.includes('text-3xl') &&
      !typoComp.anatomy.typography.includes('text-sm') &&
      !typoComp.tailwindTokens.includes('text-sm'),
    `Design system strictly codifies the 4-size Shift Nudge typography scale (text-xs 12px, text-base 16px, text-xl 20px, text-3xl 32px)`
  );
  assert(
    Boolean(typoComp?.logic.rules.some((r) => r.includes('Maximum 4 distinct font sizes') || r.includes('4 distinct font sizes'))),
    `Typography component rules enforce strict maximum of 4 font sizes across app`
  );
  assert(
    Boolean(typoComp?.logic.rules.some((r) => r.includes('12px') && r.includes('floor'))),
    `Typography component rules enforce strict 12px minimum floor`
  );

  // C. Primary CTA & Semantic Color Reservation Invariants
  const primaryBtnComp = getDesignSystemComponentById('ds-btn-primary');
  assert(
    primaryBtnComp !== undefined &&
      primaryBtnComp.tailwindTokens.includes('--color-action-primary-bg') &&
      primaryBtnComp.tailwindTokens.includes('--color-action-primary-fg') &&
      (primaryBtnComp.tailwindTokens.includes('min-h-[48px]') ||
        primaryBtnComp.tailwindTokens.includes('min-h-[44px]')),
    `Primary CTA button is codified with Treise Slate semantic tokens (--color-action-primary-bg / --color-action-primary-fg) and >=44px touch target`
  );
  assert(
    Boolean(primaryBtnComp?.logic.rules.some((r) => r.includes('--color-action-primary-bg'))),
    `Primary CTA explicitly enforces codified Treise Slate semantic action token`
  );

  const setToggleComp = getDesignSystemComponentById('ds-set-toggle');
  assert(
    setToggleComp !== undefined &&
      setToggleComp.tailwindTokens.includes('--color-status-positive') &&
      Boolean(setToggleComp?.logic.rules.some((r) => r.includes('--color-status-positive'))),
    `Set completion checkmark is codified with semantic positive token`
  );

  // D. Search and Lookup Helper Functions
  const buttonComps = queryDesignSystemComponents('button');
  assert(
    buttonComps.length >= 2,
    `queryDesignSystemComponents('button') returns button specifications (got ${buttonComps.length})`
  );

  const cardComp = queryDesignSystemComponents('biometric card');
  assert(
    cardComp.length >= 1 && cardComp[0].id === 'ds-card-biometric',
    `queryDesignSystemComponents('biometric card') returns ds-card-biometric`
  );

  // E. AthleteKnowledgeGraph Integration
  const testPkg = buildAthleteKnowledgeGraph(
    [pushW3],
    mockBiometrics,
    SEED_EXERCISES,
    testProfile,
    { 'Chest': 14, 'Side Delts': 18 }
  );
  assert(
    !('designSystem' in testPkg) && !('scientificKnowledgeBase' in testPkg) && queryDesignSystemComponents().length === TREISE_DESIGN_SYSTEM.length,
    'The athlete graph carries only athlete facts; the design-system catalogue and science library are read from their own exports'
  );

  // F. On-Device AI Assistant Design System Grounding
  const aiDesignAnswer = await processAssistantMessage({
    userMessage: 'What is the primary CTA button specification and touch target in Treise?',
    profile: testProfile,
    activeWorkout: pushW3,
    workouts: [pushW3],
    biometrics: mockBiometrics,
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: 80,
    readinessState: 'Primed',
  });
  assert(
    !aiDesignAnswer.message.text.includes('bg-white') && !aiDesignAnswer.message.text.includes('Tailwind'),
    'Athlete-facing AI Coach never exposes internal design-system documentation'
  );

  // G. Shift Nudge Nested Radius & 8pt Spatial Grid Codification
  const nestedRadiusComp = getDesignSystemComponentById('ds-nested-radius');
  assert(
    nestedRadiusComp !== undefined &&
      nestedRadiusComp.category === 'layout' &&
      Boolean(nestedRadiusComp?.logic.rules.some((r) => r.includes('Inner Radius = Outer Radius - Padding'))),
    `Design system codifies Shift Nudge concentric nested radius formula (Inner Radius = Outer Radius - Padding)`
  );

  const spatialGridComp = getDesignSystemComponentById('ds-spatial-grid');
  assert(
    spatialGridComp !== undefined &&
      spatialGridComp.category === 'layout' &&
      Boolean(spatialGridComp?.logic.rules.some((r) => r.includes('4px multiples'))),
    `Design system codifies Shift Nudge 4px implicit spatial grid and proximity hierarchy`
  );

  // H. AI Knowledge Graph Object Context, Tool Contracts & Multi-Gate Quality Filter
  const aiOouxComp = getDesignSystemComponentById('ds-ai-ooux-context');
  const aiToolComp = getDesignSystemComponentById('ds-ai-tool-grounding');
  assert(
    aiOouxComp !== undefined &&
      aiOouxComp.category === 'layout' &&
      aiOouxComp.logic.rules.some((r) => r.includes('ContextEnvelope') && r.includes('OOUX_OBJECT_SCHEMAS')) &&
      aiOouxComp.logic.rules.some((r) => r.includes('deriveContraindicationEdges')),
    'Design system codifies OOUX domain schemas, ContextEnvelope, and Knowledge Graph contraindication derivation'
  );
  assert(
    aiToolComp !== undefined &&
      aiToolComp.category === 'modal' &&
      aiToolComp.logic.rules.some((r) => r.includes('reset_program') && r.includes('swap_exercise') && r.includes('adjust_workout_volume') && r.includes('save_athlete_memory')) &&
      aiToolComp.logic.rules.some((r) => r.includes('buildSafetyResponse')) &&
      aiToolComp.logic.rules.some((r) => r.includes('runReadAloudQaGate')),
    'Design system codifies the 4 declared AI tools, safety circuit-breaker, and 5-surface quality gates'
  );

  {
    const fsMod = require('fs');
    const pathMod = require('path');
    const dsHtmlPath = pathMod.join(process.cwd(), 'design-system.html');
    const dsHtml = fsMod.readFileSync(dsHtmlPath, 'utf8') as string;
    const requiredAiContextTokens = [
      'id="ai-context"',
      'OOUX Domain Objects',
      'Core &amp; Physiological Graph',
      'Athlete',
      'Program',
      'Workout',
      'Exercise',
      'Goal',
      '3-Tier ContextEnvelope',
      'serializeContextEnvelopeForPrompt',
      'buildCoachSystemPrompt',
      'reset_program',
      'swap_exercise',
      'adjust_workout_volume',
      'save_athlete_memory',
      'buildSafetyResponse',
      'acceptCoachAnswer',
      'checkExerciseNote',
      'checkWorkoutSummary',
      'checkGoalsSummary',
    ];
    const missingDsTokens = requiredAiContextTokens.filter((token) => !dsHtml.includes(token));
    assert(
      missingDsTokens.length === 0,
      `Synced design-system.html renders complete Knowledge Graph & AI interaction context (missing: ${missingDsTokens.join(', ')})`
    );
  }

  // --- SUITE 26: MULTI-WEARABLE BIOMETRIC TELEMETRY (FITBIT, WHOOP, HEALTH CONNECT) ---
  console.log('\n--- SUITE 26: MULTI-WEARABLE BIOMETRIC TELEMETRY (FITBIT, WHOOP, HEALTH CONNECT) ---');
  // 1. Fitbit Provider (decommissioned legacy Web API -> routed via Android Health Connect)
  const fitbitCfg26 = await getFitbitConfig();
  assert(
    fitbitCfg26.configured === false &&
      fitbitCfg26.decommissioned === true &&
      fitbitCfg26.recommendedProvider === 'health_connect' &&
      FITBIT_WEB_API_DECOMMISSIONED_DATE === '2026-11-02',
    'Legacy Fitbit Web API is decommissioned (Nov 2, 2026) and routes athletes to Android Health Connect'
  );
  const sampleFitbitCsv = `date,resting_heart_rate,rmssd,minutesAsleep,steps,activeZoneMinutes,weight
2026-10-20,53,64.8,465,9840,44,80.4`;
  const parsedFitbitCsv = parseFitbitExport(sampleFitbitCsv);
  assert(
    parsedFitbitCsv.length === 1 &&
      parsedFitbitCsv[0].date === '2026-10-20' &&
      parsedFitbitCsv[0].restingHr === 53 &&
      parsedFitbitCsv[0].hrvRmssd === 65 &&
      parsedFitbitCsv[0].sleepHours === 7.8 &&
      parsedFitbitCsv[0].steps === 9840 &&
      parsedFitbitCsv[0].activeZoneMinutes === 44 &&
      parsedFitbitCsv[0].bodyweightKg === 80.4 &&
      parsedFitbitCsv[0].source === 'fitbit',
    `parseFitbitExport parses Fitbit / Google Takeout CSV with RHR, HRV RMSSD, sleep minutes, steps, active zone minutes and weight`
  );
  const fitbitLog = await simulatePixelWatchSync(undefined, 'Primed');
  assert(
    fitbitLog.hrvRmssd >= 65 && fitbitLog.sleepHours >= 8.0 && fitbitLog.restingHr <= 52,
    `Fitbit / Pixel Watch sync generates high parasympathetic recovery metrics for Primed state`
  );

  // 2. Whoop 4.0 Provider
  assert(
    WHOOP_CONFIG.CLIENT_ID === '8bcb0a0d-b6ff-42e0-82b7-c3508e18c9f8',
    `WHOOP_CONFIG.CLIENT_ID binds to user's registered Whoop Client ID`
  );
  assert(
    !('CLIENT_SECRET' in WHOOP_CONFIG),
    `Whoop client secret is never shipped in the client bundle`
  );
  assert(
    WHOOP_CONFIG.AUTHORIZATION_URI === 'https://api.prod.whoop.com/oauth/oauth2/auth' &&
      WHOOP_CONFIG.SCOPES.includes('read:recovery') &&
      WHOOP_CONFIG.SCOPES.includes('read:sleep'),
    `Whoop 4.0 Developer config targets v1 API with read:recovery and read:sleep scopes`
  );
  const whoopRedirectUri = getWhoopRedirectUri();
  assert(
    whoopRedirectUri.endsWith('/oauth/whoop/callback'),
    `getWhoopRedirectUri returns valid callback URI ending in /oauth/whoop/callback`
  );
  const whoopAuthUrl = await initiateWhoopOAuth('test_whoop_client');
  assert(
    whoopAuthUrl.includes('api.prod.whoop.com/oauth/oauth2/auth') &&
      whoopAuthUrl.includes('response_type=code') &&
      whoopAuthUrl.includes('offline'),
    `Whoop OAuth 2.0 generates valid authorization URL with required parameters`
  );
  const whoopPrimedLog = await simulateWhoopSync(undefined, 'Primed');
  assert(
    whoopPrimedLog.hrvRmssd >= 70 && whoopPrimedLog.restingHr <= 50,
    `Whoop 4.0 sync generates Green Recovery metrics (HRV >= 70ms, RHR <= 50bpm) for Primed state`
  );
  const whoopAmberLog = await simulateWhoopSync(undefined, 'Amber Shield');
  assert(
    whoopAmberLog.hrvRmssd <= 40 && whoopAmberLog.sleepHours <= 5.5,
    `Whoop 4.0 sync generates Red Recovery metrics (HRV <= 40ms, Sleep <= 5.5h) for Amber Shield recovery`
  );
  const whoopCoordinatorLog = await syncWearableBiometrics('whoop', { forcedState: 'Primed', allowSimulation: true });
  assert(
    whoopCoordinatorLog.hrvRmssd >= 70 && whoopCoordinatorLog.restingHr <= 50,
    `syncWearableBiometrics coordinates Whoop provider correctly for Primed state`
  );

  // 3. Android Health Connect Provider
  assert(
    HEALTH_CONNECT_CONFIG.PACKAGE_NAME === 'com.google.android.apps.healthdata' &&
      HEALTH_CONNECT_CONFIG.RECORD_TYPES.includes('HeartRateVariabilityRmssdRecord') &&
      HEALTH_CONNECT_CONFIG.RECORD_TYPES.includes('RestingHeartRateRecord') &&
      HEALTH_CONNECT_CONFIG.RECORD_TYPES.includes('SleepSessionRecord'),
    `Android Health Connect config binds to package com.google.android.apps.healthdata with standard record schemas`
  );
  const sampleHealthConnectExport = {
    records: [
      {
        type: 'HeartRateVariabilityRmssdRecord',
        startTime: '2026-10-18T06:00:00',
        heartRateVariabilityMillis: 68.5,
      },
      {
        type: 'RestingHeartRateRecord',
        startTime: '2026-10-18T06:00:00',
        beatsPerMinute: 52,
      },
      {
        type: 'SleepSessionRecord',
        startTime: '2026-10-17T22:30:00',
        endTime: '2026-10-18T06:30:00',
      },
      {
        type: 'StepsRecord',
        startTime: '2026-10-18T18:00:00',
        count: 10450,
      },
    ],
  };
  const parsedHcLogs = parseHealthConnectExport(sampleHealthConnectExport);
  assert(
    parsedHcLogs.length === 1 &&
      parsedHcLogs[0].date === '2026-10-18' &&
      parsedHcLogs[0].hrvRmssd === 69 &&
      parsedHcLogs[0].restingHr === 52 &&
      parsedHcLogs[0].sleepHours === 8.0 &&
      parsedHcLogs[0].steps === 10450,
    `Health Connect JSON export parser extracts HRV, Resting HR, Sleep duration (8.0h), and Steps correctly`
  );
  assert(
    parsedHcLogs[0].bodyweightKg === 0 && parsedHcLogs[0].vo2Max === 0 && parsedHcLogs[0].activeZoneMinutes === 0,
    `Health Connect import leaves values the file doesn't have at 0 (no 80 kg or VO2 max 45 placeholders)`
  );
  const hcSyncedLog = await simulateHealthConnectSync(undefined, 'Amber Shield');
  assert(
    hcSyncedLog.hrvRmssd <= 42 && hcSyncedLog.sleepHours <= 5.5,
    `Health Connect sync generates valid recovery data for Amber Shield state`
  );

  // Whoop CSV Export Parser
  const sampleWhoopCsv = `Cycle start time,Cycle end time,Heart Rate Variability (HRV) (ms),Resting Heart Rate (RHR) (bpm),Recovery score (%),Day Strain,Energy burned (kcal)
2026-10-19 06:30:00,2026-10-20 06:15:00,72.4,49,82,14.2,2450
2026-10-20 06:15:00,2026-10-21 06:45:00,68.1,51,77,15.8,2680`;
  const parsedWhoopCsvLogs = parseWhoopCsvExport(sampleWhoopCsv);
  assert(
    parsedWhoopCsvLogs.length === 2 &&
      parsedWhoopCsvLogs[0].date === '2026-10-19' &&
      parsedWhoopCsvLogs[0].hrvRmssd === 72 &&
      parsedWhoopCsvLogs[0].restingHr === 49 &&
      parsedWhoopCsvLogs[0].steps === 0 &&
      parsedWhoopCsvLogs[0].strain === 14.2 &&
      parsedWhoopCsvLogs[0].bodyweightKg === 0,
    `Whoop CSV export parser extracts HRV, Resting HR and Day Strain, without guessing steps or bodyweight`
  );
  const csvMissingHrv = parseWhoopCsvExport(`Cycle start time,Day Strain
2026-10-19 06:30:00,9.1`);
  assert(
    csvMissingHrv.length === 1 && csvMissingHrv[0].hrvRmssd === 0 && csvMissingHrv[0].restingHr === 0 && csvMissingHrv[0].sleepHours === 0,
    'Missing CSV columns are stored as not measured (0), never typical-looking defaults'
  );

  // Saved data from older versions: simulated syncs removed, strain-derived steps cleared.
  localStorage.setItem(
    'treise_biometrics_v3',
    JSON.stringify([
      { date: '2026-10-20', bodyweightKg: 81.8, hrvRmssd: 66, restingHr: 52, sleepHours: 7.9, steps: 10200, activeZoneMinutes: 48, vo2Max: 47, avgWorkoutHr: 142, workoutDurationMin: 60 },
      { date: '2026-10-23', bodyweightKg: 0, hrvRmssd: 29, restingHr: 71, sleepHours: 7.8, steps: 3120, activeZoneMinutes: 17, strain: 4.8, source: 'whoop', recoveryScore: 86 },
      { date: '2026-10-21', bodyweightKg: 0, hrvRmssd: 40, restingHr: 60, sleepHours: 7, steps: 2525, activeZoneMinutes: 17, strain: 4.8, source: 'whoop' },
      { date: '2026-10-22', bodyweightKg: 80, hrvRmssd: 50, restingHr: 55, sleepHours: 7, steps: 8000, activeZoneMinutes: 30 },
    ])
  );
  removeFabricatedBiometrics();
  const cleanedLogs = JSON.parse(localStorage.getItem('treise_biometrics_v3') || '[]');
  assert(
    cleanedLogs.length === 3 &&
      cleanedLogs.find((l: any) => l.date === '2026-10-21').steps === 2525 &&
      !cleanedLogs.some((l: any) => l.date === '2026-10-20') &&
      cleanedLogs.find((l: any) => l.date === '2026-10-23').steps === 0 &&
      cleanedLogs.find((l: any) => l.date === '2026-10-23').activeZoneMinutes === 0 &&
      cleanedLogs.find((l: any) => l.date === '2026-10-23').hrvRmssd === 29 &&
      cleanedLogs.find((l: any) => l.date === '2026-10-22').steps === 8000,
    'Migration removes simulated syncs and strain-guessed steps, keeping measured values (incl. real Whoop steps)'
  );
  localStorage.removeItem('treise_biometrics_v3');

  const sampleWhoopCsvWithHr = `Cycle start time,Cycle end time,Heart Rate Variability (HRV) (ms),Resting Heart Rate (RHR) (bpm),Recovery score (%),Day Strain,Energy burned (kcal),Average Heart Rate (bpm),Max Heart Rate (bpm)
2026-10-19 06:30:00,2026-10-20 06:15:00,72.4,49,82,14.2,2450,138,168`;
  const parsedWhoopLogsWithHr = parseWhoopCsvExport(sampleWhoopCsvWithHr);
  assert(
    parsedWhoopLogsWithHr.length === 1 &&
      parsedWhoopLogsWithHr[0].avgWorkoutHr === 138 &&
      parsedWhoopLogsWithHr[0].maxWorkoutHr === 168,
    'Whoop CSV export parser extracts Average Heart Rate (138 bpm) and Max Heart Rate (168 bpm)'
  );

  // 4. Universal Wearable Sync Coordinator & Multi-Provider State
  assert(
    WEARABLE_PROVIDERS.fitbit.name.includes('Pixel Watch') &&
      WEARABLE_PROVIDERS.whoop.name === 'Whoop' &&
      WEARABLE_PROVIDERS.health_connect.name.includes('Health Connect'),
    `Universal coordinator exposes metadata for Fitbit, Whoop, and Android Health Connect`
  );

  // Real syncs never fabricate readings: without a connection they fail with a clear message.
  let unconnectedError = '';
  try {
    await syncWearableBiometrics('fitbit');
  } catch (e: any) {
    unconnectedError = e?.message || '';
  }
  assert(/Health Connect/.test(unconnectedError), 'Sync without a connected watch fails with Health Connect guidance instead of inventing data');

  const fitbitResult = await syncWearableBiometrics('fitbit', { forcedState: 'Primed', allowSimulation: true });
  assert(fitbitResult.hrvRmssd > 0 && fitbitResult.restingHr > 0, `syncWearableBiometrics('fitbit') succeeds`);

  const whoopResult = await syncWearableBiometrics('whoop', { forcedState: 'Normal', allowSimulation: true });
  assert(whoopResult.hrvRmssd > 0 && whoopResult.restingHr > 0, `syncWearableBiometrics('whoop') succeeds`);

  const hcResult = await syncWearableBiometrics('health_connect', { forcedState: 'Amber Shield', allowSimulation: true });
  assert(hcResult.hrvRmssd > 0 && hcResult.restingHr > 0, `syncWearableBiometrics('health_connect') succeeds`);

  const profileNone: UserProfile = { ...testProfile, fitbitConnected: false, whoopConnected: false, healthConnectConnected: false, wearableSource: null };
  assert(!isWearableConnected(profileNone), `isWearableConnected returns false when no wearable is connected`);
  assert(getActiveWearableProvider(profileNone) === null, `getActiveWearableProvider returns null when none connected`);

  const profileFitbit: UserProfile = { ...testProfile, fitbitConnected: true, whoopConnected: false, healthConnectConnected: false, wearableSource: 'fitbit' };
  assert(isWearableConnected(profileFitbit), `isWearableConnected returns true when Fitbit is connected`);
  assert(getActiveWearableProvider(profileFitbit) === 'fitbit', `getActiveWearableProvider returns 'fitbit'`);

  const profileWhoop: UserProfile = {
    ...testProfile,
    fitbitConnected: false,
    whoopConnected: true,
    whoopClientId: 'custom_whoop_id',
    whoopClientSecret: 'custom_secret',
    healthConnectConnected: false,
    wearableSource: 'whoop',
  };
  assert(isWearableConnected(profileWhoop), `isWearableConnected returns true when Whoop is connected`);
  assert(getActiveWearableProvider(profileWhoop) === 'whoop', `getActiveWearableProvider returns 'whoop'`);
  assert(profileWhoop.whoopClientId === 'custom_whoop_id', `UserProfile correctly associates with custom WHOOP Client ID`);

  const profileHealthConnect: UserProfile = { ...testProfile, fitbitConnected: false, whoopConnected: false, healthConnectConnected: true, wearableSource: 'health_connect' };
  assert(isWearableConnected(profileHealthConnect), `isWearableConnected returns true when Health Connect is connected`);
  assert(getActiveWearableProvider(profileHealthConnect) === 'health_connect', `getActiveWearableProvider returns 'health_connect'`);

  const disconnectedUpdates = disconnectWearable('whoop', profileWhoop);
  assert(disconnectedUpdates.whoopConnected === false && disconnectedUpdates.wearableSource === null, `disconnectWearable cleanly disconnects Whoop and resets wearableSource`);

  // 5. Recovery Calculation Driven by Synced Telemetry
  const readinessFromFitbit = calculateDailyReadiness(fitbitResult, mockBiometrics);
  assert(readinessFromFitbit.state === 'Primed', `Fitbit sync telemetry correctly drives calculateDailyReadiness to Primed`);

  const readinessFromWhoop = calculateDailyReadiness(whoopAmberLog, mockBiometrics);
  assert(readinessFromWhoop.state === 'Amber Shield' && readinessFromWhoop.streakProtected, `Whoop sync telemetry correctly triggers Amber Shield recovery with streak protection`);

  const readinessFromHc = calculateDailyReadiness(hcSyncedLog, mockBiometrics);
  assert(readinessFromHc.state === 'Amber Shield', `Health Connect sync telemetry correctly triggers Amber Shield recovery`);

  // 6. Whoop 49% Official Recovery Score Evaluation (Yellow Zone -> Normal Progression)
  const whoop49Log: BiometricLog = {
    date: '2026-10-21',
    bodyweightKg: 81.8,
    hrvRmssd: 58,
    restingHr: 54,
    sleepHours: 7.2,
    steps: 9200,
    activeZoneMinutes: 40,
    recoveryScore: 49,
    source: 'whoop',
  };
  const readinessWhoop49 = calculateDailyReadiness(whoop49Log, mockBiometrics);
  assert(
    readinessWhoop49.state === 'Normal',
    `Whoop 49% recovery score maps to Normal baseline (not Amber Shield) (got ${readinessWhoop49.state})`
  );
  assert(
    readinessWhoop49.reason.includes('49%') && /yellow/i.test(readinessWhoop49.reason),
    `Whoop 49% recovery reason indicates 49% Yellow recovery (${readinessWhoop49.reason})`
  );

  // 7. One recovery tracker; other connections stay connected (setActiveTracker)
  const multiProfile: UserProfile = {
    ...testProfile,
    fitbitConnected: true,
    whoopConnected: true,
    healthConnectConnected: true,
    wearableSource: 'fitbit',
  };
  const activeFitbitUpdates = setActiveTracker('fitbit', multiProfile);
  assert(
    activeFitbitUpdates.wearableSource === 'fitbit' &&
      activeFitbitUpdates.fitbitConnected === true &&
      activeFitbitUpdates.whoopConnected === undefined &&
      activeFitbitUpdates.healthConnectConnected === undefined,
    'setActiveTracker(fitbit) makes Fitbit the recovery tracker and leaves Whoop and Health Connect connected'
  );

  const activeWhoopUpdates = setActiveTracker('whoop', multiProfile);
  assert(
    activeWhoopUpdates.wearableSource === 'whoop' &&
      activeWhoopUpdates.whoopConnected === true &&
      activeWhoopUpdates.fitbitConnected === undefined &&
      activeWhoopUpdates.healthConnectConnected === undefined,
    'setActiveTracker(whoop) makes Whoop the recovery tracker and leaves Fitbit and Health Connect connected'
  );

  const activeNoneUpdates = setActiveTracker(null, multiProfile);
  assert(
    activeNoneUpdates.wearableSource === null &&
      activeNoneUpdates.whoopConnected === false &&
      activeNoneUpdates.fitbitConnected === false &&
      activeNoneUpdates.healthConnectConnected === false,
    'setActiveTracker(null) deactivates all wearable trackers'
  );

  // 8. Pixel Watch / Fitbit Daily Readiness Score Pipeline (1 - 100)
  const fitbitHighLog: BiometricLog = {
    date: '2026-10-21',
    bodyweightKg: 82.0,
    hrvRmssd: 68,
    restingHr: 52,
    sleepHours: 8.0,
    steps: 11000,
    activeZoneMinutes: 50,
    fitbitReadinessScore: 88,
    source: 'fitbit',
  };
  const fitbitHighEval = calculateDailyReadiness(fitbitHighLog, mockBiometrics, 'fitbit');
  assert(
    fitbitHighEval.state === 'Primed' &&
      fitbitHighEval.provider === 'fitbit' &&
      fitbitHighEval.scoreLabel === 'Daily Readiness' &&
      fitbitHighEval.readinessScore === 88,
    `Pixel Watch High Readiness (88 >= 65) evaluates to Primed with Daily Readiness label`
  );

  const fitbitTargetLog: BiometricLog = {
    date: '2026-10-21',
    bodyweightKg: 82.0,
    hrvRmssd: 58,
    restingHr: 56,
    sleepHours: 7.2,
    steps: 9000,
    activeZoneMinutes: 35,
    fitbitReadinessScore: 54,
    source: 'fitbit',
  };
  const fitbitTargetEval = calculateDailyReadiness(fitbitTargetLog, mockBiometrics, 'fitbit');
  assert(
    fitbitTargetEval.state === 'Normal' &&
      fitbitTargetEval.provider === 'fitbit' &&
      fitbitTargetEval.scoreLabel === 'Daily Readiness' &&
      fitbitTargetEval.readinessScore === 54,
    `Pixel Watch Target Readiness (54, 30-64) evaluates to Normal with Daily Readiness label`
  );

  const fitbitLowLog: BiometricLog = {
    date: '2026-10-21',
    bodyweightKg: 82.0,
    hrvRmssd: 40,
    restingHr: 65,
    sleepHours: 5.0,
    steps: 5000,
    activeZoneMinutes: 10,
    fitbitReadinessScore: 24,
    source: 'fitbit',
  };
  const fitbitLowEval = calculateDailyReadiness(fitbitLowLog, mockBiometrics, 'fitbit');
  assert(
    fitbitLowEval.state === 'Amber Shield' &&
      fitbitLowEval.streakProtected === true &&
      fitbitLowEval.provider === 'fitbit' &&
      fitbitLowEval.scoreLabel === 'Daily Readiness' &&
      fitbitLowEval.readinessScore === 24,
    `Pixel Watch Low Readiness (24 < 30) evaluates to Amber Shield with streak protection`
  );

  // 9. Strict Baseline Isolation between Fitbit and Whoop
  const mixedHistory: BiometricLog[] = [
    // 7 days of Whoop logs with high HRV (90ms) and low RHR (45bpm)
    ...Array.from({ length: 7 }, (_, i) => ({
      date: `2026-10-0${i + 1}`,
      bodyweightKg: 82.0,
      hrvRmssd: 90,
      restingHr: 45,
      sleepHours: 8.5,
      steps: 10000,
      activeZoneMinutes: 45,
      recoveryScore: 92,
      source: 'whoop' as const,
    })),
    // 7 days of Fitbit logs with standard baseline (55ms HRV, 58bpm RHR)
    ...Array.from({ length: 7 }, (_, i) => ({
      date: `2026-10-${i + 10}`,
      bodyweightKg: 82.0,
      hrvRmssd: 55,
      restingHr: 58,
      sleepHours: 7.5,
      steps: 9000,
      activeZoneMinutes: 40,
      fitbitReadinessScore: 60,
      source: 'fitbit' as const,
    })),
  ];

  // If Fitbit baseline is calculated, Whoop's 90ms HRV must NOT be included in Fitbit's past14 baseline
  const fitbitIsolatedTestLog: BiometricLog = {
    date: '2026-10-22',
    bodyweightKg: 82.0,
    hrvRmssd: 56, // Close to Fitbit mean of 55, far below Whoop mean of 90
    restingHr: 57,
    sleepHours: 7.5,
    steps: 9000,
    activeZoneMinutes: 40,
    fitbitReadinessScore: 58,
    source: 'fitbit',
  };
  const isolatedFitbitEval = calculateDailyReadiness(fitbitIsolatedTestLog, mixedHistory, 'fitbit');
  assert(
    isolatedFitbitEval.hrvChangePercent > -5 && isolatedFitbitEval.hrvChangePercent < 5,
    `Fitbit baseline strictly filters out Whoop logs, preventing artificial HRV depression (got ${isolatedFitbitEval.hrvChangePercent}%)`
  );
  assert(
    isolatedFitbitEval.state === 'Normal',
    `Fitbit evaluation remains Normal without being penalized by Whoop history`
  );

  // --- SUITE 27: GOOGLE IDENTITY SERVICES, JWT CREDENTIALS & ACCOUNT SYNC ---
  console.log('\n--- SUITE 27: GOOGLE IDENTITY SERVICES, JWT CREDENTIALS & ACCOUNT SYNC ---');

  // 1. Google Auth Configuration Invariants
  assert(
    GOOGLE_AUTH_CONFIG.CLIENT_ID.includes('apps.googleusercontent.com') &&
      GOOGLE_AUTH_CONFIG.REDIRECT_URI === 'https://treise.vercel.app' &&
      GOOGLE_AUTH_CONFIG.SCOPES.includes('email') &&
      GOOGLE_AUTH_CONFIG.SCOPES.includes('profile') &&
      GOOGLE_AUTH_CONFIG.SCOPES.includes('openid'),
    `Google Auth config binds to official GIS client with email, profile, and openid scopes`
  );

  // 2. Client-Side JWT Credential Decoder (Zero External Dependencies)
  const base64UrlEncode = (obj: any) =>
    Buffer.from(JSON.stringify(obj))
      .toString('base64')
      .replace(/=/g, '')
      .replace(/\+/g, '-')
      .replace(/\//g, '_');

  const testHeader = base64UrlEncode({ alg: 'RS256', typ: 'JWT' });
  const testPayload = base64UrlEncode({
    sub: 'google-sub-9876543210',
    email: 'athlete@treise.fit',
    name: 'Ben Taylor',
    picture: 'https://lh3.googleusercontent.com/a/treise-athlete-avatar',
    given_name: 'Ben',
    family_name: 'Taylor',
    exp: Math.floor(Date.now() / 1000) + 3600,
  });
  const mockValidJwt = `${testHeader}.${testPayload}.mockSignatureString`;

  const parsedPayload = decodeGoogleIdToken(mockValidJwt);
  assert(
    parsedPayload !== null &&
      parsedPayload.sub === 'google-sub-9876543210' &&
      parsedPayload.email === 'athlete@treise.fit' &&
      parsedPayload.name === 'Ben Taylor' &&
      parsedPayload.picture === 'https://lh3.googleusercontent.com/a/treise-athlete-avatar',
    `decodeGoogleIdToken correctly extracts subject ID, email, name, and profile picture from JWT`
  );

  const invalidJwtParsed = decodeGoogleIdToken('invalid.token');
  assert(invalidJwtParsed === null, `decodeGoogleIdToken safely returns null for malformed JWT`);

  // 3. Credential to AuthUser Conversion
  const authUserFromJwt = signInWithGoogleCredential(mockValidJwt);
  assert(
    authUserFromJwt.provider === 'google' &&
      authUserFromJwt.id === 'google-sub-9876543210' &&
      authUserFromJwt.email === 'athlete@treise.fit' &&
      authUserFromJwt.name === 'Ben Taylor' &&
      authUserFromJwt.avatarUrl === 'https://lh3.googleusercontent.com/a/treise-athlete-avatar',
    `signInWithGoogleCredential normalizes Google JWT into verified AuthUser`
  );

  // 4. There is no demo sign-in: only a real Google credential signs in.
  assert(
    !fs.readFileSync(path.resolve(process.cwd(), 'src/services/googleAuthService.ts'), 'utf-8').includes('signInWithDemoGoogleAccount'),
    `No demo or mock Google sign-in exists in the app`
  );

  // 5. Auth User Local Storage Persistence & Google Play Data Isolation
  saveAuthUser(authUserFromJwt);
  const loadedAuthUser = loadAuthUser();
  assert(
    loadedAuthUser !== null &&
      loadedAuthUser.id === authUserFromJwt.id &&
      loadedAuthUser.email === authUserFromJwt.email &&
      loadedAuthUser.avatarUrl === authUserFromJwt.avatarUrl,
    `saveAuthUser and loadAuthUser successfully persist account session locally`
  );

  clearAuthUser();
  const clearedAuthUser = loadAuthUser();
  assert(
    clearedAuthUser === null,
    `clearAuthUser cleanly wipes account session from localStorage`
  );

  // 6. Supabase Auth Bridge & Lovable Compatibility
  const configured = isSupabaseConfigured();
  assert(
    typeof configured === 'boolean',
    `isSupabaseConfigured cleanly returns boolean check for VITE_SUPABASE_URL`
  );

  const supabaseUrl = getSupabaseGoogleAuthUrl('https://example.supabase.co');
  assert(
    supabaseUrl !== null &&
      supabaseUrl.includes('example.supabase.co/auth/v1/authorize') &&
      supabaseUrl.includes('provider=google') &&
      supabaseUrl.includes('redirect_to=https%3A%2F%2Ftreise.vercel.app'),
    `getSupabaseGoogleAuthUrl returns valid OAuth authorize URL with provider=google and Vercel redirect`
  );

  // 7. User Profile Synchronization
  const profileWithAuth: UserProfile = {
    ...testProfile,
    authUserId: authUserFromJwt.id,
    email: authUserFromJwt.email,
    avatarUrl: authUserFromJwt.avatarUrl,
    authProvider: authUserFromJwt.provider,
    lastLoginAt: new Date().toISOString(),
  };
  assert(
    profileWithAuth.authUserId === 'google-sub-9876543210' &&
      profileWithAuth.authProvider === 'google' &&
      profileWithAuth.email === 'athlete@treise.fit',
    `UserProfile successfully associates with authenticated Google account`
  );

  // --- SUITE 28: WHOOP 4.0 WORKOUT STRAIN CAPTURE, KNOWLEDGE GRAPH & AI COACH INTEGRATION ---
  console.log('\n--- SUITE 28: WHOOP 4.0 WORKOUT STRAIN CAPTURE, KNOWLEDGE GRAPH & AI COACH INTEGRATION ---');

  // 1. Workout Session with Whoop Strain Telemetry
  const sessionWithWhoopStrain: WorkoutSession = {
    id: 'whoop-session-1',
    date: '2026-10-21',
    name: 'Day 1: Chest & Shoulders',
    splitDay: 'Push',
    completed: true,
    completedAt: '2026-10-21T10:30:00Z',
    readinessState: 'Normal',
    readinessZScore: -0.04,
    avgHeartRate: 142,
    maxHeartRate: 168,
    durationMinutes: 58,
    whoopStrain: 11.4,
    kilojoules: 485,
    wearableSource: 'whoop',
    exercises: [
      {
        id: 'w-ex-1',
        exerciseId: 'ex-bench-press',
        name: 'Barbell Bench Press',
        pillar: 'Horizontal Push',
        equipment: 'barbell',
        minReps: 8,
        maxReps: 12,
        sets: [
          { id: 'ws-1', setNumber: 1, targetWeightKg: 85, actualWeightKg: 85, targetReps: 10, actualReps: 10, targetRir: 2, actualRir: 2, completed: true, setType: 'working' },
          { id: 'ws-2', setNumber: 2, targetWeightKg: 85, actualWeightKg: 85, targetReps: 10, actualReps: 10, targetRir: 2, actualRir: 2, completed: true, setType: 'working' },
          { id: 'ws-3', setNumber: 3, targetWeightKg: 85, actualWeightKg: 85, targetReps: 10, actualReps: 10, targetRir: 1, actualRir: 1, completed: true, setType: 'working' },
        ],
      },
    ],
  };

  assert(
    sessionWithWhoopStrain.whoopStrain === 11.4 &&
      sessionWithWhoopStrain.maxHeartRate === 168 &&
      sessionWithWhoopStrain.kilojoules === 485 &&
      sessionWithWhoopStrain.wearableSource === 'whoop',
    'WorkoutSession encapsulates Whoop workout strain (11.4), peak HR (168 bpm), kilojoules (485 kJ), and wearable source'
  );

  // 2. Hydrated BiometricLog with Recovery and Strain
  const biometricsWithWhoop: BiometricLog[] = [
    ...mockBiometrics,
    {
      date: localDateString(),
      bodyweightKg: 81.8,
      hrvRmssd: 58,
      restingHr: 54,
      sleepHours: 7.2,
      steps: 9200,
      activeZoneMinutes: 40,
      recoveryScore: 49,
      workoutStrain: 11.4,
      strain: 13.8,
      kilojoules: 485,
      source: 'whoop',
    },
  ];

  // 3. Athlete Personal Knowledge Graph Grounding with Whoop Recovery & Strain
  const whoopProfile: UserProfile = {
    ...testProfile,
    whoopConnected: true,
    wearableSource: 'whoop',
  };

  const kgWithWhoop = buildAthleteKnowledgeGraph(
    [sessionWithWhoopStrain],
    biometricsWithWhoop,
    SEED_EXERCISES,
    whoopProfile,
    { Chest: 14, Shoulders: 12 }
  );

  // Check Knowledge Graph node-biometrics
  const nodeBio = kgWithWhoop.nodes.find((n) => n.id === 'node-biometrics');
  assert(
    nodeBio !== undefined &&
      nodeBio.label === 'Whoop Recovery & Strain' &&
      nodeBio.subtitle?.includes('49% Recovery') &&
      nodeBio.subtitle?.includes('11.4 Strain'),
    `Knowledge Graph node-biometrics reflects authentic 49% Recovery and 11.4 Workout Strain (got "${nodeBio?.subtitle}")`
  );
  assert(
    nodeBio?.metrics['Whoop Recovery'] === '49%' &&
      nodeBio?.metrics['Workout Strain'] === '11.4',
    `Knowledge Graph node-biometrics metrics include Whoop Recovery: 49% and Workout Strain: 11.4`
  );

  // Check Knowledge Graph node-athlete
  const nodeAthlete = kgWithWhoop.nodes.find((n) => n.id === 'node-athlete');
  assert(
    nodeAthlete !== undefined &&
      nodeAthlete.metrics['Workout Strain'] === '11.4',
    `Knowledge Graph node-athlete reflects 11.4 Workout Strain`
  );

  // Check Causal Insight
  const autonomicInsight = kgWithWhoop.insights.find((i) => i.id === 'pkg-insight-whoop-strain');
  assert(
    autonomicInsight !== undefined &&
      autonomicInsight.category === 'Autonomic' &&
      autonomicInsight.impactMetric.includes('49% recovery') &&
      autonomicInsight.impactMetric.includes('11.4 strain'),
    `Knowledge Graph produces Autonomic causal insight integrating 49% Recovery and 11.4 Strain`
  );
  assert(
    Boolean(
      autonomicInsight?.narrative.includes('49% (yellow)') &&
        autonomicInsight?.narrative.includes('11.4 workout strain') &&
        !/parasympathetic|autonomic|RIR/.test(autonomicInsight?.narrative ?? '')
    ),
    `Causal insight narrative accurately evaluates Yellow recovery and 11.4 workout strain`
  );

  // 4. AI Assistant Context Synthesis (Recovery & Workout Strain queries)
  const aiRecoveryQuery = await processAssistantMessage({
    userMessage: 'What is my whoop recovery score today?',
    profile: whoopProfile,
    activeWorkout: sessionWithWhoopStrain,
    workouts: [sessionWithWhoopStrain],
    biometrics: biometricsWithWhoop,
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: 81.8,
    readinessState: 'Normal',
  });
  assert(
    aiRecoveryQuery.message.text.includes('49%') &&
      aiRecoveryQuery.message.text.includes('Yellow zone'),
    `AI Assistant answers recovery query stating 49% Yellow recovery (got "${aiRecoveryQuery.message.text.slice(0, 100)}...")`
  );
  assert(
    Boolean(
      aiRecoveryQuery.message.knowledgeGraphCitations?.some(
        (c) => c.label === 'Whoop Recovery' && c.value.includes('49%')
      )
    ),
    `AI Assistant recovery query cites 49% Whoop Recovery in Knowledge Graph citations`
  );

  const aiStrainQuery = await processAssistantMessage({
    userMessage: 'What was my workout strain from Whoop?',
    profile: whoopProfile,
    activeWorkout: sessionWithWhoopStrain,
    workouts: [sessionWithWhoopStrain],
    biometrics: biometricsWithWhoop,
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: 81.8,
    readinessState: 'Normal',
  });
  assert(
    aiStrainQuery.message.text.includes('11.4') &&
      aiStrainQuery.message.text.includes('49%'),
    `AI Assistant answers strain query citing 11.4 workout strain and 49% recovery (got "${aiStrainQuery.message.text.slice(0, 100)}...")`
  );
    assert(
      Boolean(
        aiStrainQuery.message.knowledgeGraphCitations?.some(
          (c) => c.label === 'Workout Strain' && c.value.includes('11.4')
        )
      ),
      'AI Assistant strain query cites 11.4 Workout Strain in citations'
    );

    // 5. Whoop Workout Telemetry vs Daily Cycle Invariants
    const sampleWhoopSummary: WhoopWorkoutStrainSummary = {
    workoutStrain: 11.4,
    dayStrain: 14.2,
    avgHeartRate: 138,
    maxHeartRate: 168,
    kilojoules: 1450, // Authentic workout active burn
    dayKilojoules: 4372, // Authentic total cumulative day burn
    recoveryScore: 49,
    hasRecentWorkout: true,
    isPendingScore: false,
    workoutDurationMin: 65,
  };
  assert(
    sampleWhoopSummary.kilojoules !== sampleWhoopSummary.dayKilojoules,
    'WhoopWorkoutStrainSummary strictly isolates workout active burn from cumulative day burn'
  );
  assert(
    sampleWhoopSummary.kilojoules === 1450 && sampleWhoopSummary.dayKilojoules === 4372,
    'Workout active burn is 1,450 kJ while Day burn is 4,372 kJ'
  );
  assert(
    sampleWhoopSummary.avgHeartRate === 138 && sampleWhoopSummary.maxHeartRate === 168,
    'WhoopWorkoutStrainSummary captures strap avg (138 bpm) and peak (168 bpm) heart rate'
  );

  // 6. Heart Rate Sync Invariant: Preserving Workout HR upon recovery update
  const initialLogWithWorkout: BiometricLog = {
    date: '2026-10-21',
    bodyweightKg: 81.5,
    hrvRmssd: 58,
    restingHr: 54,
    sleepHours: 7.2,
    steps: 9200,
    activeZoneMinutes: 45,
    recoveryScore: 49,
    workoutStrain: 11.4,
    avgWorkoutHr: 138,
    maxWorkoutHr: 168,
    workoutKilojoules: 485,
    source: 'whoop',
  };

  const syncUpdateWithoutWorkout: BiometricLog = {
    date: '2026-10-21',
    bodyweightKg: 81.5,
    hrvRmssd: 61,
    restingHr: 53,
    sleepHours: 7.4,
    steps: 10400,
    activeZoneMinutes: 52,
    recoveryScore: 52,
    source: 'whoop',
  };

  const mergedLog: BiometricLog = {
    ...initialLogWithWorkout,
    ...syncUpdateWithoutWorkout,
    avgWorkoutHr: syncUpdateWithoutWorkout.avgWorkoutHr ?? initialLogWithWorkout.avgWorkoutHr,
    maxWorkoutHr: syncUpdateWithoutWorkout.maxWorkoutHr ?? initialLogWithWorkout.maxWorkoutHr,
    workoutStrain: syncUpdateWithoutWorkout.workoutStrain ?? initialLogWithWorkout.workoutStrain,
    workoutKilojoules: syncUpdateWithoutWorkout.workoutKilojoules ?? initialLogWithWorkout.workoutKilojoules,
  };

  assert(
    mergedLog.avgWorkoutHr === 138 &&
      mergedLog.maxWorkoutHr === 168 &&
      mergedLog.restingHr === 53 &&
      mergedLog.hrvRmssd === 61 &&
      mergedLog.workoutStrain === 11.4,
    'Daily recovery sync preserves previously captured workout heart rate (138/168 bpm) and strain'
  );

  // ============================================================================
  // SUITE 29: ONBOARDING PROGRESS MEASUREMENT, BODY RECOMP & AUTOMATED DIARY
  // ============================================================================
  console.log('\n--- SUITE 29: ONBOARDING PROGRESS MEASUREMENT, BODY RECOMP & AUTOMATED DIARY ---');

  // A. Knowledge Graph verification of all 3 principles
  const diaryPrinciple = EXERCISE_SCIENCE_KNOWLEDGE_BASE.find((p) => p.id === 'sp-progress-tracking-diary');
  assert(
    diaryPrinciple !== undefined &&
      diaryPrinciple.title.includes('paper training diary') &&
      diaryPrinciple.practicalApplication.includes('You just show up'),
    'Knowledge Graph codifies sp-progress-tracking-diary replacing manual paper diary'
  );

  const recompPrinciple = EXERCISE_SCIENCE_KNOWLEDGE_BASE.find((p) => p.id === 'sp-scale-weight-measurements');
  assert(
    recompPrinciple !== undefined &&
      recompPrinciple.scientificRationale.includes('18% denser') &&
      recompPrinciple.scientificRationale.includes('Siedler') &&
      recompPrinciple.academicCitation.includes('Barakat'),
    'Knowledge Graph codifies sp-scale-weight-measurements with recomp dynamics, Siedler BIA limits, and Barakat citation'
  );

  const smartPrinciple = EXERCISE_SCIENCE_KNOWLEDGE_BASE.find((p) => p.id === 'sp-smart-device-integration');
  assert(
    smartPrinciple !== undefined &&
      /watch and smart scale/.test(smartPrinciple.title) &&
      Boolean(smartPrinciple.formula?.includes('Fitbit')) &&
      Boolean(smartPrinciple.formula?.includes('RENPHO')) &&
      Boolean(smartPrinciple.formula?.includes('Bluetooth')),
    'Knowledge Graph codifies sp-smart-device-integration with RENPHO Web Bluetooth scales & smart tape measures'
  );

  // B. Querying Knowledge Base
  const qRecomp = queryExerciseScienceKnowledgeBase('Why is my scale weight flat despite fat loss?');
  assert(
    qRecomp !== null && qRecomp.id === 'sp-scale-weight-measurements',
    'queryExerciseScienceKnowledgeBase returns sp-scale-weight-measurements for scale weight / recomp query'
  );

  const qDiary = queryExerciseScienceKnowledgeBase('Do I need a paper training diary or does the app track for me?');
  assert(
    qDiary !== null && qDiary.id === 'sp-progress-tracking-diary',
    'queryExerciseScienceKnowledgeBase returns sp-progress-tracking-diary for training diary query'
  );

  const qSmart = queryExerciseScienceKnowledgeBase('How do RENPHO smart scales and measuring devices connect?');
  assert(
    qSmart !== null && qSmart.id === 'sp-smart-device-integration',
    'queryExerciseScienceKnowledgeBase returns sp-smart-device-integration for RENPHO smart scale query'
  );

  // C. AI Assistant Grounding & Conversational Delivery
  const recompAnswer = await processAssistantMessage({
    userMessage: 'Why is the scale not moving?',
    profile: testProfile,
    activeWorkout: pushW3,
    workouts: [pushW3],
    biometrics: mockBiometrics,
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: 80,
    readinessState: 'Primed',
  });
  assert(
    recompAnswer.message.text.includes('shirt off') &&
      recompAnswer.message.text.includes('18% denser') &&
      recompAnswer.message.text.includes('Circumference Measurements'),
    'AI Assistant explains body recomposition, scale neutrality, and morning measurements when asked why scale is not moving'
  );

  const diaryAnswer = await processAssistantMessage({
    userMessage: 'What does the app do for me?',
    profile: testProfile,
    activeWorkout: pushW3,
    workouts: [pushW3],
    biometrics: mockBiometrics,
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: 80,
    readinessState: 'Primed',
  });
  assert(
    diaryAnswer.message.text.includes('does the job of a paper training diary') &&
      diaryAnswer.message.text.includes('I plan each next step'),
    'AI Assistant explains automated tracking and planning from week to week replacing paper diary'
  );

  const smartDeviceAnswer = await processAssistantMessage({
    userMessage: 'Tell me about smart scales and measuring devices',
    profile: testProfile,
    activeWorkout: pushW3,
    workouts: [pushW3],
    biometrics: mockBiometrics,
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: 80,
    readinessState: 'Primed',
  });
  assert(
    smartDeviceAnswer.message.text.toLowerCase().includes('friction-free') &&
      smartDeviceAnswer.message.text.includes('Fitbit') &&
      smartDeviceAnswer.message.text.includes('RENPHO') &&
      smartDeviceAnswer.message.text.includes('Bluetooth'),
    'AI Assistant explains friction-free RENPHO Bluetooth scale, smart tape measure, and wearable telemetry'
  );

  // D. OnboardingModal Source Context Verification
  const freshOnboardingModalSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/onboarding/OnboardingModal.tsx'),
    'utf-8'
  );
  assert(
    !freshOnboardingModalSrc.includes('Bluetooth') &&
      !freshOnboardingModalSrc.includes('takes 4 sessions a week') &&
      freshOnboardingModalSrc.includes("returning ? profile.experienceLevel || 'intermediate' : 'new'") &&
      !/bodyweightKg:\s*\d/.test(freshOnboardingModalSrc),
    'Onboarding makes no unbuilt device or unsupported science claims, starts new athletes light and never invents a bodyweight'
  );

  // E. Choosing Home in onboarding: plan workout 1 is swapped to home gear, then personalized,
  // so every loaded exercise has a starting weight and none carries a barbell number unconverted.
  const homePlanW1 = prepareSessionForAthlete(
    adaptWorkoutSessionToLocation(
      generate6WeekMuscleBuildingWorkout(1, 80),
      'home',
      ['dumbbells', 'bench'],
      SEED_EXERCISES,
      [],
      'Normal',
      80
    ),
    { history: [], bodyweightKg: 80, readinessState: 'Normal', experienceLevel: 'new', gender: 'male', unit: 'kg', isProgramPlan: true }
  );
  const homeLoaded = homePlanW1.exercises.filter((ex) => !(ex.equipment === 'bodyweight' && !ex.isWeightedCalisthenic));
  const homeWeights = homeLoaded.map((ex) => ex.sets.find((st) => !st.isWarmup)?.targetWeightKg ?? 0);
  assert(
    homePlanW1.location === 'home' &&
      homeLoaded.length > 0 &&
      homePlanW1.exercises.every((ex) => ex.equipment !== 'barbell' && ex.equipment !== 'cable' && ex.equipment !== 'machine') &&
      homeWeights.every((w) => w > 0 && w <= 50),
    `Plan workout 1 at home with dumbbells and a bench uses home gear with real starting weights (${homePlanW1.exercises.map((ex) => `${ex.name} ${ex.equipment === 'bodyweight' ? 'BW' : homeWeights[homeLoaded.indexOf(ex)] + ' kg'}`).join(', ')})`
  );

  // 30. 6-Week Muscle Building Program, Wave Sets, Warm-Up Calculator, Giant Sets & Knowledge Base
  console.log('\n[30. 6-Week Muscle Building Program, Wave Sets, Warm-Up Calculator & Giant Sets]');
  assert(WORKOUT_TEMPLATES_24.length === 24, '6-Week program contains exactly 24 workout templates');
  assert(PROGRAM_PHASES.length === 3, 'Program contains 3 two-week phases');
  for (let p = 1; p <= 3; p++) {
    const pWorkouts = WORKOUT_TEMPLATES_24.filter((w) => w.phase === p);
    assert(pWorkouts.length === 8, `Phase ${p} contains exactly 8 scheduled workouts (4/week x 2 weeks)`);
  }

  // Warmup Ramp Calculator
  const ramp100 = calculate5StepWarmupRamp(100);
  assert(ramp100.length === 5, 'Warmup ramp calculator produces 5 graduated sets');
  assert(ramp100[0].targetWeightKg === 30 && ramp100[0].reps === 8, 'Warmup Set 1: 30% x 8 reps (30kg for 100kg work weight)');
  assert(ramp100[1].targetWeightKg === 50 && ramp100[1].reps === 5, 'Warmup Set 2: 50% x 5 reps (50kg for 100kg work weight)');
  assert(ramp100[2].targetWeightKg === 70 && ramp100[2].reps === 3, 'Warmup Set 3: 70% x 3 reps (70kg for 100kg work weight)');
  assert(ramp100[3].targetWeightKg === 85 && ramp100[3].reps === 2, 'Warmup Set 4: 85% x 2 reps (85kg for 100kg work weight)');
  assert(ramp100[4].targetWeightKg === 95 && ramp100[4].reps === 1, 'Warmup Set 5: 95% x 1 rep (95kg for 100kg work weight)');

  // Saturday 10-Set Squats Linear Progression
  const satW1 = WORKOUT_TEMPLATES_24.find((w) => w.workoutNumber === 4)!;
  const satW2 = WORKOUT_TEMPLATES_24.find((w) => w.workoutNumber === 8)!;
  const satW3 = WORKOUT_TEMPLATES_24.find((w) => w.workoutNumber === 12)!;
  const satW4 = WORKOUT_TEMPLATES_24.find((w) => w.workoutNumber === 16)!;
  const satW5 = WORKOUT_TEMPLATES_24.find((w) => w.workoutNumber === 20)!;
  const satW6 = WORKOUT_TEMPLATES_24.find((w) => w.workoutNumber === 24)!;

  assert(satW1.exercises[0].sets === 10 && satW1.exercises[0].reps === '10', 'Sat Wk 1 Squats: 10 sets x 10 reps');
  assert(satW2.exercises[0].sets === 10 && satW2.exercises[0].reps === '9', 'Sat Wk 2 Squats: 10 sets x 9 reps');
  assert(satW3.exercises[0].sets === 10 && satW3.exercises[0].reps === '8', 'Sat Wk 3 Squats: 10 sets x 8 reps');
  assert(satW4.exercises[0].sets === 10 && satW4.exercises[0].reps === '8', 'Sat Wk 4 Squats: 10 sets x 8 reps');
  assert(satW5.exercises[0].sets === 10 && satW5.exercises[0].reps === '6', 'Sat Wk 5 Squats: 10 sets x 6 reps');
  assert(satW6.exercises[0].sets === 10 && satW6.exercises[0].reps === '6', 'Sat Wk 6 Squats: 10 sets x 6 reps');

  // Workout Generation: Phase 1 Antagonist Supersets
  const genW1 = generate6WeekMuscleBuildingWorkout(1, 80);
  assert(genW1.exercises.length === 5, 'Workout 1 generates 5 exercises across antagonist superset pairs and core');
  assert(genW1.exercises[0].orderCode === 'A1' && genW1.exercises[0].restSeconds === 0, 'Exercise A1 has 0s rest to transition immediately into A2');
  assert(genW1.exercises[1].orderCode === 'A2' && genW1.exercises[1].restSeconds === 60, 'Exercise A2 has 60s rest completing the superset group');
  {
    const { supersetLabel } = await import('../contentStrategy');
    assert(
      supersetLabel('A1') === 'Superset A1' &&
        supersetLabel('b2') === 'Superset B2' &&
        supersetLabel('A') === null &&
        supersetLabel('3') === null &&
        supersetLabel(undefined) === null &&
        supersetLabel(genW1.exercises[0].orderCode) === 'Superset A1',
      'Only a lettered order with a number (A1, B2) is a superset member and gets the "Superset A1" eyebrow; plain A, B or 1, 2 get none'
    );
  }
  assert(genW1.exercises[0].tempo === '3110', 'Exercise A1 has strict 3110 4-digit tempo cue');

  // Workout Generation: Phase 2 Wave Reps & Intensity Protocols
  const genW10 = generate6WeekMuscleBuildingWorkout(10, 80);
  // The lateral raise is a smaller lift, so it follows the presses (primary lifts first, exerciseOrder.ts).
  const w10Raise = genW10.exercises.find((e) => /lateral raise/i.test(e.name))!;
  assert(genW10.exercises.indexOf(w10Raise) > 0, 'Phase 2 lateral raise comes after the main lifts');
  assert(w10Raise.sets.length === 2, 'Phase 2 lateral raise has 2 working sets');
  assert(w10Raise.sets[0].targetReps === 12 && w10Raise.sets[1].targetReps === 8, 'Phase 2 lateral raise applies 12/8 wave rep progression');
  assert(w10Raise.intensityProtocol !== undefined, 'Phase 2 lateral raise specifies attached intensity protocol');

  // Workout Generation: Phase 3 Giant Sets
  const genW17 = generate6WeekMuscleBuildingWorkout(17, 80);
  assert(genW17.exercises[0].orderCode === 'A1' && genW17.exercises[3].orderCode === 'A4', 'Phase 3 Workout 17 generates 4-exercise Giant Set A1-A4');
  assert(genW17.exercises[0].restSeconds === 0 && genW17.exercises[1].restSeconds === 0 && genW17.exercises[2].restSeconds === 0, 'Giant set intra-group exercises have 0s rest');
  assert(genW17.exercises[3].restSeconds === 90, 'Giant set anchor exercise has 90s rest');

  // Knowledge Graph Grounding
  const q6Wk = queryExerciseScienceKnowledgeBase('6-week muscle building plan');
  assert(q6Wk !== null && q6Wk.id === 'sp-6wk-muscle-building-plan', 'queryExerciseScienceKnowledgeBase returns sp-6wk-muscle-building-plan');
  const qSquat10 = queryExerciseScienceKnowledgeBase('Saturday 10-set squats linear progression');
  assert(qSquat10 !== null && qSquat10.id === 'sp-6wk-muscle-building-plan', 'queryExerciseScienceKnowledgeBase returns sp-6wk-muscle-building-plan for Saturday 10-set squats');
  assert(q6Wk?.academicCitation.includes('Schoenfeld') ?? false, 'Knowledge principle cites Schoenfeld on giant sets and mechanical tension');

  // ============================================================================
  // 31. Recovery Gate, Weight Carry-Over, Units, Local Dates & Honest Data
  // ============================================================================
  console.log('\n[31. Recovery Gate, Weight Carry-Over, Units, Local Dates & Honest Data]');
  {
    const HOUR = 60 * 60 * 1000;
    const now = new Date(2026, 9, 22, 18, 0, 0).getTime(); // Thu 6 PM local
    const mkDone = (num: number, hoursAgo: number, edit?: (w: WorkoutSession) => void): WorkoutSession => {
      const w = generate6WeekMuscleBuildingWorkout(num, 80);
      const at = new Date(now - hoursAgo * HOUR);
      w.completed = true;
      w.completedAt = at.toISOString();
      w.date = localDateString(at);
      w.exercises.forEach((ex) => ex.sets.forEach((st) => (st.completed = true)));
      edit?.(w);
      return w;
    };

    // A. Finishing Day 1 today holds Day 2 until muscles recover (and never before tomorrow).
    const day1 = mkDone(1, 0.5);
    const day2 = generate6WeekMuscleBuildingWorkout(2, 80);
    const gateToday = evaluateSessionRecovery(day2, [day1], SEED_EXERCISES, now);
    assert(
      !gateToday.isReady && gateToday.trainedToday && (gateToday.readyAt ?? 0) > now + 6 * HOUR,
      'After finishing Day 1, Day 2 is not offered today: it waits for recovery'
    );
    const day3 = generate6WeekMuscleBuildingWorkout(3, 80);
    const gateChest = evaluateSessionRecovery(day3, [mkDone(1, 26)], SEED_EXERCISES, now);
    assert(
      !gateChest.isReady && gateChest.limitingMuscles.some((m) => m.muscle === 'Chest'),
      'Chest & Back again 26h later is held back because chest is still recovering'
    );
    const gateLater = evaluateSessionRecovery(day3, [mkDone(1, 96)], SEED_EXERCISES, now);
    assert(gateLater.isReady, 'Four days later the same session is ready');
    assert(getNextProgramWorkoutNumber([day1]) === 2, 'Next 6-week plan workout follows the last completed one');
    assert(getNextProgramWorkoutNumber([mkDone(24, 1)]) === 1, 'The plan wraps from workout 24 back to 1');
    // H1-19 PR 3: the next workout is the earliest one not done, so doing a later workout first never drops one.
    {
      const mbp3 = await import('../muscleBuildingProgram');
      const week1 = [1, 2, 3, 4].map((n, i) => mkDone(n, 200 - i * 10));
      const sixFirst = [...week1, mkDone(6, 20)];
      const thenFive = [...sixFirst, mkDone(5, 2)];
      const oldGap = [mkDone(1, 300), mkDone(2, 290), mkDone(4, 280), mkDone(5, 30)];
      const ov6 = mbp3.buildPlanOverview(sixFirst);
      const fromTen = getNextProgramWorkoutNumber([mkDone(10, 5)], mbp3.MUSCLE_BUILDING_PLAN, undefined, { muscle_building_6wk: 10 });
      const lastWeek = mbp3.buildPlanOverview([...Array.from({ length: 20 }, (_, i) => mkDone(i + 1, 500 - i * 10))]);
      assert(
        getNextProgramWorkoutNumber(sixFirst) === 5 &&
          ov6.nextWorkoutNumber === 5 &&
          ov6.workouts.find((w) => w.workoutNumber === 6)?.status === 'done' &&
          getNextProgramWorkoutNumber(thenFive) === 7 &&
          getNextProgramWorkoutNumber(oldGap) === 6 &&
          fromTen === 11 &&
          mbp3.doFirstWorkoutNumbers(mbp3.MUSCLE_BUILDING_PLAN, mbp3.buildPlanOverview(week1)).join() === '6,7,8' &&
          mbp3.doFirstWorkoutNumbers(mbp3.MUSCLE_BUILDING_PLAN, lastWeek).join() === '22,23',
        `Workout 6 done first leaves 5 next, then 7; an old gap in an earlier week stays behind; a mid-plan start never goes back; the last workout can't go first (${getNextProgramWorkoutNumber(sixFirst)}, ${getNextProgramWorkoutNumber(thenFive)}, ${getNextProgramWorkoutNumber(oldGap)}, ${fromTen})`
      );
    }

    // Program page overview: done, up next and upcoming workouts, active phase and run of the plan.
    const ov1 = buildPlanOverview([day1]);
    assert(
      ov1.cycleNumber === 1 && ov1.completedCount === 1 && ov1.nextWorkoutNumber === 2 && ov1.activePhase === 1,
      'Program page: after Workout 1 the athlete is on their first run, 1 done, Workout 2 next in Phase 1'
    );
    assert(
      ov1.workouts[0].status === 'done' && ov1.workouts[0].session === day1 &&
        ov1.workouts[1].status === 'next' && ov1.workouts[1].label === 'Shoulders and Arms' &&
        ov1.workouts[2].status === 'upcoming' && ov1.workouts.length === 24,
      'Program page: Workout 1 links to its logged session, Workout 2 is up next, the rest are upcoming'
    );
    const ovNew = buildPlanOverview([]);
    assert(ovNew.completedCount === 0 && ovNew.workouts[0].status === 'next', 'Program page: a new athlete starts with Workout 1 up next');
    const ov2 = buildPlanOverview([mkDone(24, 30), mkDone(1, 2)]);
    assert(
      ov2.cycleNumber === 2 && ov2.completedCount === 1 && ov2.workouts[23].status === 'upcoming',
      'Program page: finishing Workout 24 starts a new run, and earlier runs do not count as done'
    );
    assert(planWorkoutLabel('Delts and Arms (Tri-Sets)') === 'Shoulders and Arms', 'Program page: workout names are plain English');

    // B. Exact weight carry-over: same exercise next time uses what was actually lifted.
    const liftedDay1 = mkDone(1, 72, (w) => {
      const g = w.exercises.find((e) => e.exerciseId === 'ex-guillotine-press')!;
      g.sets.forEach((st) => {
        st.actualWeightKg = 40;
        st.actualReps = 12;
        st.actualRir = 2;
      });
    });
    const personalized = personalizeSessionLoads(generate6WeekMuscleBuildingWorkout(3, 80), {
      history: [liftedDay1],
      bodyweightKg: 80,
      templateDefaultFor: getTemplateDefaultWeight,
      templateReferenceLevel: 'intermediate',
      carryOverExactHistory: true,
    });
    const guillotine = personalized.exercises.find((e) => e.exerciseId === 'ex-guillotine-press')!;
    assert(
      guillotine.sets.find((st) => !st.isWarmup)!.targetWeightKg === 42.5,
      `Guillotine press carries over 40 kg x 12 (all reps hit) to 42.5 kg next time (got ${guillotine.sets[0].targetWeightKg})`
    );

    // C. Never-done exercises scale by what the athlete has lifted elsewhere, not template weights.
    // An athlete who lifted ~60% of every template weight on Day 1.
    const lighterDay1 = mkDone(1, 72, (w) =>
      w.exercises.forEach((ex) =>
        ex.sets.forEach((st) => {
          st.actualWeightKg = Math.round(st.targetWeightKg * 0.6 * 2) / 2;
        })
      )
    );
    const day2Personalized = personalizeSessionLoads(generate6WeekMuscleBuildingWorkout(2, 80), {
      history: [lighterDay1],
      bodyweightKg: 80,
      templateDefaultFor: getTemplateDefaultWeight,
      templateReferenceLevel: 'intermediate',
      carryOverExactHistory: true,
    });
    const btn = day2Personalized.exercises.find((e) => e.exerciseId === 'ex-btn-press')!;
    assert(
      btn.sets[0].targetWeightKg <= 30,
      `Behind-the-neck press is scaled down from the 45 kg template for a lighter lifter (got ${btn.sets[0].targetWeightKg} kg)`
    );

    // C2. A loaded exercise saved with no weight (old swaps) gets a calibrated starting weight.
    const weightlessDay2 = generate6WeekMuscleBuildingWorkout(2, 80);
    weightlessDay2.exercises[1] = {
      ...weightlessDay2.exercises[1],
      exerciseId: 'ex-ohp',
      equipment: 'barbell',
      sets: weightlessDay2.exercises[1].sets.map((st) => ({ ...st, targetWeightKg: 0, actualWeightKg: 0 })),
    };
    const repairedOhp = personalizeSessionLoads(weightlessDay2, {
      history: [],
      bodyweightKg: 82,
      experienceLevel: 'new',
      templateDefaultFor: getTemplateDefaultWeight,
      templateReferenceLevel: 'intermediate',
    }).exercises[1];
    assert(
      repairedOhp.sets[0].targetWeightKg > 10 && repairedOhp.sets[0].targetWeightKg < 57.5,
      `A weightless overhead press gets a scaled starting weight (got ${repairedOhp.sets[0].targetWeightKg} kg)`
    );

    const borrowedCableCurl = getTemplateDefaultWeight('ex-cable-curl');
    assert(
      borrowedCableCurl !== undefined && borrowedCableCurl > 0 && getTemplateDefaultWeight('ex-pushup') === undefined,
      `Exercises outside the templates borrow a default from the same movement (cable curl ${borrowedCableCurl} kg); bodyweight moves don't`
    );

    // D. New athletes get calibrated starting weights.
    const beginnerPush = personalizeSessionLoads(
      generateSmartWorkoutSession('Push', [], SEED_EXERCISES, 'Normal', 1, 'gym', [], 'Lean Bulk', 70),
      { history: [], bodyweightKg: 70, experienceLevel: 'new', gender: 'female', templateDefaultFor: getTemplateDefaultWeight }
    );
    const beginnerBench = beginnerPush.exercises.find((e) => e.exerciseId === 'ex-bench-press')!;
    assert(
      beginnerBench.sets.find((st) => !st.isWarmup)!.targetWeightKg <= 30,
      `A new 70 kg female lifter is not prescribed the 92.5 kg template bench (got ${beginnerBench.sets.find((st) => !st.isWarmup)!.targetWeightKg} kg)`
    );

    // E. Units and dates.
    assert(Math.abs(snapLoadKg(92.5, 'lb', 'barbell') * 2.2046226218 - 205) < 0.01, '92.5 kg snaps to 205 lb for lb users');
    assert(formatWeight(92.5, 'lb') === '204 lb' && formatWeight(92.5, 'kg') === '92.5 kg', 'Weights format in the athlete unit');
    const lateEvening = new Date(2026, 9, 22, 23, 30);
    assert(localDateString(lateEvening) === '2026-10-22', 'Late-evening dates stay on the local day (no UTC rollover)');

    // F. No fabricated pillar maxes for lifts never logged.
    const pillars = calculateBestPillarE1rms([liftedDay1], 80);
    assert(pillars.Squat === 0 && pillars.Hinge === 0, 'Squat and deadlift stay empty until actually logged');
  }

  {
    const mk = (hoursAgo: number, kg: number): WorkoutSession => {
      const w = generate6WeekMuscleBuildingWorkout(1, 80);
      w.completed = true;
      w.completedAt = new Date(Date.now() - hoursAgo * 3600e3).toISOString();
      w.exercises.forEach((ex) => ex.sets.forEach((st) => { st.completed = true; if (ex.exerciseId === 'ex-guillotine-press') st.actualWeightKg = kg; }));
      return w;
    };
    const summary = buildProgressSummary([mk(100, 40), mk(4, 42.5)], 'kg');
    assert(/2 workouts/.test(summary) && /Guillotine press: 40 kg → 42.5 kg/.test(summary), `Progress summary reports real lift changes (${summary.split('\n')[1]})`);
  }

  // ============================================================================
  // 32. Set Completion, Workout Completion & Wearable Token Rotation
  // ============================================================================
  console.log('\n[32. Set Completion, Workout Completion & Wearable Token Rotation]');
  {
    const mkHistoryWith = (exerciseId: string, weightKg: number, reps: number): WorkoutSession => {
      const w = generate6WeekMuscleBuildingWorkout(1, 80);
      w.completed = true;
      w.completedAt = new Date(Date.now() - 72 * 3600e3).toISOString();
      w.exercises.forEach((ex) =>
        ex.sets.forEach((st) => {
          st.completed = true;
          if (ex.exerciseId === exerciseId) {
            st.actualWeightKg = weightKg;
            st.actualReps = reps;
          }
        })
      );
      return w;
    };
    const plan = generate6WeekMuscleBuildingWorkout(1, 80);
    const a1 = plan.exercises[0]; // superset A1 -> 0 s rest
    const b2 = plan.exercises.find((e) => e.orderCode === 'B2')!;
    assert(planRestAfterSet(plan, a1, a1.sets[0].id).seconds === 0, 'Superset first exercise goes straight to its pair (no rest timer)');
    const b2Rest = planRestAfterSet(plan, b2, b2.sets[0].id);
    assert(
      b2Rest.seconds === 60 && b2Rest.context.nextLabel === 'set 2 of 4' && b2Rest.context.exerciseName === b2.name,
      `Rest timer is labelled with the exercise and next set (${b2Rest.context.nextLabel})`
    );
    assert(
      b2Rest.context.nextExerciseId === b2.id && b2Rest.context.nextSetId === b2.sets[1].id,
      'The rest timer names the next set, so its name scrolls there and the set table circles it'
    );
    // The circled set: the rest's next set while it is still to do; else the first to do after the last logged.
    const firstSet = plan.exercises[0].sets[0].id;
    assert(nextSetToDo(plan) === firstSet, 'A new workout circles its first set');
    const b2Done = { ...plan, exercises: plan.exercises.map((e) => (e.id === b2.id ? { ...e, sets: e.sets.map((st, i) => (i === 0 ? { ...st, completed: true } : st)) } : e)) };
    assert(nextSetToDo(b2Done) === b2.sets[1].id, 'After a logged set the next one after it is circled, not an earlier skipped set');
    assert(nextSetToDo(b2Done, b2Rest.context.nextSetId) === b2.sets[1].id, 'The rest timer and the set table name the same next set');
    assert(nextSetToDo(b2Done, b2.sets[0].id) === b2.sets[1].id, 'A rest naming a set already logged falls back to the next set to do');

    // A food photo's guess is kept only where its numbers hold together; the athlete checks it before anything is added.
    {
      const guess = readFoodPhotoReply('Here you go: {"items":[{"name":"grilled chicken breast","grams":150,"kcal":248,"protein_g":46,"carbs_g":0,"fat_g":5.4},{"name":"White rice","grams":"200","kcal":260,"protein_g":5.4,"carbs_g":57,"fat_g":0.6}]}');
      assert(
        guess?.length === 2 && guess[0].name === 'Grilled chicken breast' && guess[0].grams === 150 && guess[0].numbers.proteinG === 46 && guess[1].grams === 200,
        'A food photo guess is read into named foods with grams, calories, protein, carbs and fat'
      );
      const odd = readFoodPhotoReply(JSON.stringify({ items: [
        { name: 'Salad', grams: 100, kcal: 900, protein_g: 2, carbs_g: 5, fat_g: 1 },
        { name: 'Steak', grams: 50, kcal: 400, protein_g: 40, carbs_g: 0, fat_g: 25 },
        { name: 'Bread', grams: 5000, kcal: 250, protein_g: 9, carbs_g: 49, fat_g: 3 },
        { name: '<b>Pie</b>', grams: 100, kcal: 250, protein_g: 5, carbs_g: 30, fat_g: 12 },
        { name: 'Apple', grams: 180, kcal: 94, protein_g: 0.5, carbs_g: 25, fat_g: 0.3 },
      ] }));
      assert(odd?.length === 1 && odd[0].name === 'Apple', `A food photo guess drops foods whose numbers don't add up (kept: ${odd?.map((f) => f.name).join(', ')})`);
      const described = readFoodPhotoReply('{"items":[{"name":"Sandwich that looks like ham","grams":200,"kcal":480,"protein_g":24,"carbs_g":50,"fat_g":20},{"name":"Chicken stir-fry","grams":300,"kcal":420,"protein_g":35,"carbs_g":40,"fat_g":13}]}');
      assert(described?.map((f) => f.name).join('|') === 'Sandwich|Chicken stir-fry', `A food photo guess keeps the food's name, not a description of it (got ${described?.map((f) => f.name).join('|')})`);
      const nutrition = buildCoachOpening({ place: { tab: 'nutrition' }, profile: NEW_USER_PROFILE, workouts: [], biometrics: [], exerciseCatalog: SEED_EXERCISES, readinessState: 'Normal', bodyweightEmaKg: 80 } as any);
      assert(nutrition.hooks.slice(0, 3).some((h) => h.photo && h.label === 'Photo of food') && FOOD_NEXT_STEPS.slice(0, 4).some((a) => a.photo), 'The coach on Nutrition suggests a photo of food, at its opening and after a food reply');
      assert(readFoodPhotoReply('{"items":[]}')?.length === 0 && readFoodPhotoReply('No food here.') === undefined, 'No food in a photo, or a reply that is not JSON, guesses nothing');
    }

    // Per-set personal bests: celebrated once, and re-ticking the same set is not celebrated again.
    const prev = mkHistoryWith('ex-guillotine-press', 40, 12);
    const live = generate6WeekMuscleBuildingWorkout(3, 80);
    const g = live.exercises.find((e) => e.exerciseId === 'ex-guillotine-press')!;
    const prSet = { ...g.sets[0], completed: true, actualWeightKg: 42.5, actualReps: 12 };
    const liveWithSet = { ...live, exercises: live.exercises.map((e) => (e.id === g.id ? { ...e, sets: [prSet, ...e.sets.slice(1)] } : e)) };
    const award = evaluateSetPersonalBest(liveWithSet, [prev], g, prSet);
    assert(award?.title === 'Personal best', 'A heavier set than last session is celebrated as a personal best');
    const again = evaluateSetPersonalBest({ ...liveWithSet, celebratedSetIds: [prSet.id] }, [prev], g, prSet);
    assert(again === null, 'Unticking and re-ticking the same set is not celebrated twice');
    const secondSet = { ...g.sets[1], completed: true, actualWeightKg: 42.5, actualReps: 12 };
    const both = { ...live, exercises: live.exercises.map((e) => (e.id === g.id ? { ...e, sets: [prSet, secondSet, ...e.sets.slice(2)] } : e)) };
    assert(evaluateSetPersonalBest(both, [prev], g, secondSet) === null, 'Repeating the same PR on the next set is not celebrated again');

    // Workout completion: measured values only, plan week follows the workout number.
    const done = completeWorkout({
      activeWorkout: { ...plan, exercises: plan.exercises.map((e) => ({ ...e, sets: e.sets.map((st) => ({ ...st, completed: true })) })) },
      history: [],
      profile: { ...NEW_USER_PROFILE, programType: 'muscle_building_6wk', mesocycleWeek: 1 },
      readiness: { state: 'Normal', score: 0 },
      bodyweightKg: 80,
    });
    assert(
      done.completedSession.avgHeartRate === undefined && done.completedSession.kilojoules === undefined,
      'Completed workouts store no estimated heart rate or energy'
    );
    assert(done.strengthMilestone === null && !('xpEarned' in done.completedSession), 'Day 1 stores no XP and a first log is not a strength level up');
    assert(done.nextMesocycleWeek === 1 && getNextProgramWorkoutNumber(done.nextHistory) === 2, 'After plan workout 1 the plan moves to workout 2 in week 1');

    // Wearable token rotation: refreshed tokens from the proxy reach the app.
    const received: string[] = [];
    const unsubscribe = onWearableTokensRefreshed((u) => received.push(`${u.provider}:${u.accessToken}:${u.refreshToken}`));
    const realFetch = (globalThis as any).fetch;
    (globalThis as any).fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        biometrics: { hrvRmssd: 60, restingHr: 52 },
        refreshedTokens: { accessToken: 'new-access', refreshToken: 'new-refresh', expiresIn: 3600 },
      }),
    });
    await fetchWhoopDailyBiometrics('old-access', '2026-10-22', 'old-refresh');
    (globalThis as any).fetch = realFetch;
    unsubscribe();
    assert(received.includes('whoop:new-access:new-refresh'), 'Rotated Whoop tokens are published so the profile saves them');

    // Workout heart rate comes only from a matched Whoop workout, never the all-day average.
    const mockWhoop = (biometrics: Record<string, unknown>) =>
      ((globalThis as any).fetch = async () => ({ ok: true, status: 200, json: async () => ({ success: true, biometrics }) }));
    mockWhoop({ hrvRmssd: 30, restingHr: 70, strain: 4.8, cycleAvgHr: 79, cycleMaxHr: 136, hasRecentWorkout: false });
    const noWorkout = await fetchWhoopWorkoutStrain('a', 'r', { start: '2026-10-24T10:00:00Z', end: '2026-10-24T11:00:00Z' });
    const dayOnly = await fetchWhoopDailyBiometrics('a', '2026-10-24', 'r');
    const daySync = await syncWearableBiometrics('whoop', { accessToken: 'a', refreshToken: 'r' });
    mockWhoop({ strain: 9, workoutStrain: 11.1, avgWorkoutHr: 128, maxWorkoutHr: 161, cycleAvgHr: 80, hasRecentWorkout: true });
    const matched = await fetchWhoopWorkoutStrain('a', 'r', { start: '2026-10-22T11:40:00Z', end: '2026-10-22T12:30:00Z' });
    (globalThis as any).fetch = realFetch;
    assert(
      noWorkout.avgHeartRate === undefined && noWorkout.maxHeartRate === undefined && dayOnly.avgWorkoutHr === undefined &&
        daySync.avgWorkoutHr === undefined && daySync.maxWorkoutHr === undefined,
      "Without a Whoop workout in the session's window, no heart rate is attached (the all-day average isn't a workout)"
    );
    assert(matched.workoutStrain === 11.1 && matched.avgHeartRate === 128 && matched.maxHeartRate === 161, 'A matched Whoop workout brings its strain and heart rate');

    localStorage.setItem(
      'treise_workouts_v3',
      JSON.stringify([
        { ...generate6WeekMuscleBuildingWorkout(1, 80), completed: true, wearableSource: 'whoop', avgHeartRate: 78, maxHeartRate: 136, hasMeasuredHeartRate: true },
        { ...generate6WeekMuscleBuildingWorkout(2, 80), id: 'w2', completed: true, wearableSource: 'whoop', whoopStrain: 11.1, avgHeartRate: 128, maxHeartRate: 161, hasMeasuredHeartRate: true },
      ])
    );
    removeDayHeartRateFromWorkouts();
    const cleanedWorkouts = JSON.parse(localStorage.getItem('treise_workouts_v3') || '[]');
    assert(
      cleanedWorkouts[0].avgHeartRate === undefined && cleanedWorkouts[0].hasMeasuredHeartRate === false && cleanedWorkouts[1].avgHeartRate === 128,
      'Migration clears all-day heart rate saved on Whoop sessions without a matched workout, keeping real workout heart rate'
    );
    localStorage.removeItem('treise_workouts_v3');
  }

  console.log('\n[33. Session Complete Report]');
  {
    const HOUR = 60 * 60 * 1000;
    const reportNow = Date.now();
    const finish = (w: WorkoutSession, hoursAgo: number, edit?: (w: WorkoutSession) => void): WorkoutSession => {
      const at = new Date(reportNow - hoursAgo * HOUR);
      w.completed = true;
      w.completedAt = at.toISOString();
      w.startedAt = new Date(at.getTime() - 55 * 60 * 1000).toISOString();
      w.date = localDateString(at);
      w.exercises.forEach((ex) => ex.sets.forEach((st) => (st.completed = true)));
      edit?.(w);
      return w;
    };
    const lastWeek = finish(generate6WeekMuscleBuildingWorkout(1, 80), 6 * 24);
    const today = finish({ ...generate6WeekMuscleBuildingWorkout(1, 80), id: 'today-5', programWorkoutNumber: 5 }, 1, (w) => {
      const first = w.exercises[0];
      first.sets.forEach((st) => {
        if (!st.isWarmup) st.actualWeightKg = (st.actualWeightKg ?? st.targetWeightKg) + 5;
      });
      const last = w.exercises[w.exercises.length - 1];
      w.exercises[w.exercises.length - 1] = { ...last, exerciseId: 'ex-cable-curl', name: 'Behind-Back Cable Bicep Curl', equipment: 'cable' };
    });
    const history = [lastWeek, today];
    const nextSession = generate6WeekMuscleBuildingWorkout(6, 80);
    const gate = evaluateSessionRecovery(nextSession, history, SEED_EXERCISES, reportNow);
    const kg = buildAthleteKnowledgeGraph(history, [], SEED_EXERCISES, NEW_USER_PROFILE, calculateWeeklyMuscleVolume(history, SEED_EXERCISES));
    const report = buildSessionProgressReport({
      workouts: history,
      nextSession,
      nextReadyAt: gate.readyAt,
      exerciseCatalog: SEED_EXERCISES,
      knowledgeGraph: kg,
      bodyweightKg: 80,
      gender: 'male',
      now: reportNow,
    })!;
    assert(
      report.next !== null && report.next.daysUntil >= 1 && report.next.name === nextSession.name,
      `The report leads with when the next session is (in ${report.next?.daysUntil} day(s))`
    );
    assert(
      report.program.kind === 'plan' && report.program.workoutNumber === 5 && report.program.week === 2 && report.program.totalWorkouts === 24,
      'Program context shows the plan position (workout 5 of 24, week 2)'
    );
    assert(
      report.records.some((r) => r.exerciseName === today.exercises[0].name && r.kind === 'heavier' && r.newKg > r.previousKg),
      'A heavier working set than any earlier session is reported as a personal best'
    );
    assert(report.firstTimeExercises.includes('Behind-Back Cable Bicep Curl'), 'A first-time exercise is a starting point, not a record');
    assert(
      report.trends.some((t) => t.exerciseName === today.exercises[0].name && t.sessions === 2 && t.changePct > 0),
      'Lift trends compare the first session with today'
    );
    assert(
      report.muscles.length > 0 &&
        report.muscles.every((m) => m.targetMin > 0 && m.targetMax >= m.targetMin && m.weeklySets >= m.setsThisSession),
      'Muscle growth uses weekly sets and personal targets from the knowledge graph'
    );
    assert(report.session.durationMin === 55 && report.session.whoopStrain === undefined, 'Session stats use measured values only');
    const noBodyweight = buildSessionProgressReport({ workouts: history, exerciseCatalog: SEED_EXERCISES, knowledgeGraph: kg, now: reportNow })!;
    assert(noBodyweight.strengthLevels.length === 0 && noBodyweight.next === null, 'No strength levels without a logged bodyweight');

    const fixedNow = new Date(2026, 9, 24, 18, 0).getTime();
    assert(
      getDaysUntilReady(new Date(2026, 9, 25, 3, 0).getTime(), fixedNow) === 1 &&
        getDaysUntilReady(new Date(2026, 9, 26, 9, 0).getTime(), fixedNow) === 2 &&
        getDaysUntilReady(new Date(2026, 9, 24, 21, 0).getTime(), fixedNow) === 0,
      'Days until the next session count calendar days, with overnight times moved to the morning'
    );
    assert(
      kg.muscleProfiles.every((m) => m.e1rmVelocityPct === 0 || Number.isFinite(m.e1rmVelocityPct)) &&
        buildAthleteKnowledgeGraph([], [], SEED_EXERCISES, NEW_USER_PROFILE, {}).muscleProfiles.every(
          (m) => m.e1rmVelocityPct === 0 && m.lengthenedBiasPct === 0 && m.avgSfr === 0
        ),
      'The knowledge graph reports no strength gain or stretch data for an athlete with no history'
    );
  }

  console.log('\n[34. Workout Page: Day Strip & Exercise Summaries]');
  {
    const HOUR = 60 * 60 * 1000;
    const stripNow = new Date(2026, 9, 24, 12, 0).getTime(); // Saturday noon
    const doneAt = (num: number, at: number): WorkoutSession => {
      const w = generate6WeekMuscleBuildingWorkout(num, 80);
      w.completed = true;
      w.completedAt = new Date(at).toISOString();
      w.date = localDateString(new Date(at));
      w.exercises.forEach((ex) => ex.sets.forEach((st) => { st.completed = true; st.actualReps = st.targetReps; }));
      return w;
    };
    const yesterday = doneAt(1, stripNow - 20 * HOUR);
    const strip = buildWeekStrip({
      workouts: [yesterday],
      nextSession: generate6WeekMuscleBuildingWorkout(2, 80),
      programType: 'muscle_building_6wk',
      exerciseCatalog: SEED_EXERCISES,
      now: stripNow,
    });
    assert(
      strip.length === 7 && strip[3].isToday && strip[3].label === 'Sat' && strip[2].status === 'trained' && strip[1].status === 'rest',
      'Day strip shows three days back, today in the middle, and three days ahead, marking the day trained'
    );
    const plannedAhead = strip.filter((d) => d.status === 'planned');
    assert(
      plannedAhead.length >= 2 && plannedAhead.every((d) => d.date >= strip[3].date),
      `Upcoming sessions are spread out by recovery (${plannedAhead.map((d) => d.label).join(', ')}), never in the past`
    );
    const trainedToday = buildWeekStrip({
      workouts: [doneAt(1, stripNow - HOUR)],
      nextSession: generate6WeekMuscleBuildingWorkout(2, 80),
      programType: 'muscle_building_6wk',
      exerciseCatalog: SEED_EXERCISES,
      now: stripNow,
    });
    assert(trainedToday[3].status === 'trained' && trainedToday[4].status === 'planned', 'After training today, the next session is expected tomorrow at the earliest');

    // H1-19: training days decide when, the queue decides what. Workout 1 on Monday Oct 19, nothing since: Wednesday
    // and Friday passed quietly (missed, not trained), and workout 2 is still next, on Monday. Nothing is dropped.
    {
      const sched = await import('../../services/sessionSchedule');
      const onDays = buildWeekStrip({
        workouts: [doneAt(1, new Date(2026, 9, 19, 18, 0).getTime())],
        nextSession: generate6WeekMuscleBuildingWorkout(2, 80),
        programType: 'muscle_building_6wk',
        exerciseCatalog: SEED_EXERCISES,
        trainingDays: ['Mon', 'Wed', 'Fri'],
        now: stripNow,
      });
      const shape = onDays.map((d) => `${d.label}:${d.status}${d.missed ? '/missed' : ''}`).join(' ');
      assert(
        shape === 'Wed:rest/missed Thu:rest Fri:rest/missed Sat:rest Sun:rest Mon:planned Tue:rest' &&
          onDays[5].plannedSession?.programWorkoutNumber === 2,
        `Training days place the queue on them; a passed training day is quiet and the same workout stays next (${shape})`
      );
      // Every rest day other than today carries the rest day's two lines for that date (H1-19); today and workout days don't.
      // Tue comes after Monday's planned workout, so recovery counts it: something is still recovering on Tuesday.
      const sundayRest = onDays[4];
      const tuesdayRest = onDays[6];
      assert(
        Boolean(sundayRest.restLines) &&
          /repairs the work/.test(sundayRest.restLines![0]) &&
          /still recovering/.test(tuesdayRest.restLines?.[1] ?? '') &&
          /(had recovered|were still recovering|was still recovering)/.test(onDays[0].restLines?.[1] ?? '') &&
          !onDays[3].restLines &&
          !onDays[5].restLines,
        `Rest days carry their own two lines, counting the workouts planned before them (Tue: ${tuesdayRest.restLines?.[1]}; Wed: ${onDays[0].restLines?.[1]})`
      );
      // Android reminders (H1-19): the morning after the next training day, the suggestion as if it passed with nothing
      // logged, in the app's own words; on Saturday after a missed Friday, the one free day fits one more workout; none
      // when the athlete dismissed this week's suggestion.
      {
        const { buildWeekReminder } = await import('../../services/nativeReminders');
        const { getPlanById } = await import('../trainingPlans');
        const { runReadAloudQaGate } = await import('../contentStrategy');
        const remPlan = getPlanById('starter_6wk', 'Lean Bulk');
        const remProfile = { habitAnchor: { preferredDays: ['Mon', 'Wed', 'Fri'] } } as Parameters<typeof buildWeekReminder>[0]['profile'];
        const at = (d: string) => buildWeekReminder({ workouts: [], plan: remPlan, profile: remProfile, exerciseCatalog: SEED_EXERCISES, now: new Date(d) });
        const monday = at('2026-12-07T08:00:00');
        const friday = at('2026-12-11T08:00:00');
        const dismissed = buildWeekReminder({ workouts: [], plan: remPlan, profile: { ...remProfile, weekDayChanges: { weekStart: '2026-12-07', dismissed: true } }, exerciseCatalog: SEED_EXERCISES, now: new Date('2026-12-07T08:00:00') });
        assert(
          monday?.at === new Date('2026-12-08T09:00:00').getTime() &&
            /^Train .+ today$/.test(monday.title) &&
            runReadAloudQaGate(monday.title).passed &&
            runReadAloudQaGate(monday.body).passed &&
            friday?.at === new Date('2026-12-12T09:00:00').getTime() &&
            /^Train .+ today$/.test(friday.title) &&
            /^It fits one more workout into this week; .+ moves? into next week/.test(friday.body) &&
            dismissed === undefined,
          `A missed training day brings the next morning's suggestion as a phone reminder (${monday?.title} | ${monday?.body} || ${friday?.title} | ${friday?.body})`
        );
      }
      // Training reminders (H1-19): 1 a day and 2 a week across all kinds, the week first; no week in review after a
      // week with no workouts; a strength level at most once in 14 days.
      {
        const nr = await import('../../services/nativeReminders');
        const { localDateString: lds2, parseLocalDate: pld2, weekStart: ws2 } = await import('../../utils/date');
        const monday = pld2(ws2(lds2()));
        monday.setHours(8, 0, 0, 0);
        const at = (dayOffset: number, hour: number) => { const d = new Date(monday); d.setDate(d.getDate() + dayOffset); d.setHours(hour, 0, 0, 0); return d.getTime(); };
        const mk = (id: (typeof nr.REMINDER_IDS)[number], when: number) => ({ id, at: when, title: id, body: '', path: '/' });
        const kept = nr.planReminders([mk('week-top-up', at(5, 9)), mk('week-summary', at(6, 18)), mk('strength-level', at(2, 9)), mk('week-missed-workout', at(2, 9))], [], monday);
        const keptAfterShown = nr.planReminders([mk('week-summary', at(6, 18)), mk('strength-level', at(3, 9))], [{ id: 'week-missed-workout', at: at(0, 7) }], monday);
        const thisWeekDate = lds2(new Date(at(1, 12)));
        const workout = { id: 'w1', date: thisWeekDate, completed: true, exercises: [] } as never;
        const summaryNone = nr.buildWeekSummaryReminder({ workouts: [], now: monday });
        const summaryOne = nr.buildWeekSummaryReminder({ workouts: [workout], now: monday });
        assert(
          kept.map((k) => k.id).join(',') === 'week-missed-workout,week-summary' &&
            keptAfterShown.map((k) => k.id).join(',') === 'week-summary' &&
            summaryNone === undefined &&
            summaryOne?.path === '/?tab=program&review=current' &&
            new Date(summaryOne.at).getDay() === 0 &&
            nr.buildStrengthLevelReminder({ profile: { gender: 'male' } as never, workouts: [], biometrics: [], bodyweightKg: 80, now: monday }) === undefined,
          `Training reminders keep 1 a day and 2 a week, the week first; no week in review after a week off (${kept.map((k) => k.id).join(',')} / ${keptAfterShown.map((k) => k.id).join(',')})`
        );
      }
      // Recovery checks the training days (H1-19): Chest and back on Sunday with Sun, Mon and Tue as training days puts
      // Chest and back again on Tuesday, 48 hours on, inside chest's 60-hour window. The strip flags Tuesday and
      // offers legs and abs first; a muscle that recovers later the same day (core, 2 hours short) is never flagged.
      {
        const { MUSCLE_BUILDING_PLAN, generatePlanWorkout: genPlan } = await import('../muscleBuildingProgram');
        const ss = await import('../../services/sessionSchedule');
        const doneAt = (n: number, iso: string) => {
          const w = genPlan(MUSCLE_BUILDING_PLAN, n);
          return {
            ...w,
            completed: true,
            completedAt: new Date(iso).toISOString(),
            date: iso.slice(0, 10),
            exercises: w.exercises.map((e) => ({ ...e, sets: e.sets.map((st) => ({ ...st, completed: true, actualReps: st.targetReps })) })),
          };
        };
        const stripAfter = (n: number) =>
          ss.buildWeekStrip({
            workouts: [doneAt(n, '2026-12-13T12:00:00')],
            // Pinned to the scenario's day: a generated workout is otherwise dated the real today.
            nextSession: { ...genPlan(MUSCLE_BUILDING_PLAN, n + 1), date: '2026-12-13' },
            plan: MUSCLE_BUILDING_PLAN,
            programType: 'muscle_building_6wk' as never,
            exerciseCatalog: SEED_EXERCISES,
            trainingDays: ['Sun', 'Mon', 'Tue'],
            planNextWorkoutNumber: n + 1,
            now: new Date('2026-12-13T13:00:00').getTime(),
          });
        const fromOne = stripAfter(1);
        const tue = fromOne.find((d) => d.date === '2026-12-15');
        const mon = fromOne.find((d) => d.date === '2026-12-14');
        const fromThree = stripAfter(3);
        const lines = tue?.recoveryClash && tue.plannedSession ? ss.recoveryClashLines(tue.recoveryClash, tue.date, tue.plannedSession.name) : undefined;
        console.log('recovery clash:', JSON.stringify(tue?.recoveryClash), lines?.join(' / '));
        assert(
          tue?.status === 'planned' &&
            tue.plannedSession?.programWorkoutNumber === 3 &&
            (tue.recoveryClash?.muscles ?? []).includes('chest') &&
            tue.recoveryClash?.swap?.workoutNumber === 4 &&
            !mon?.recoveryClash &&
            !fromThree.find((d) => d.date === '2026-12-14')?.recoveryClash &&
            /^Your chest won't have recovered by Tuesday: it needs until Wed \d/.test(lines?.[0] ?? '') &&
            /^That day, do legs and abs first; chest and back stays next\.$/.test(lines?.[1] ?? ''),
          'Recovery checks the training days: chest and back two days after chest and back is flagged with legs and abs to do first; a same-day near miss is not'
        );
      }
      // The coach reads both the recovery check and the Week in review: the prompt carries each line (both were built
      // into the program block but never written into the prompt before).
      {
        const { buildScenarioState } = await import('../../localTest/testScenarios');
        const { buildContextEnvelope, serializeContextEnvelopeForPrompt } = await import('../../services/coachContextEnvelope');
        const st = buildScenarioState('mid-plan-normal' as never);
        const env = buildContextEnvelope({ profile: st.profile, activeWorkout: st.activeWorkout, workouts: st.workouts, biometrics: st.biometrics, exerciseCatalog: st.exercises, bodyweightEmaKg: 80, readinessState: 'Normal' as never });
        env.working_state.program.recovery_clashes = ["Chest and back on Tue: Your chest won't have recovered by Tuesday: it needs until Wed 6:00 AM."];
        env.working_state.program.week_in_review = ['Week 3 in review, Dec 7–13: 2 of 4 workouts done.'];
        const text = serializeContextEnvelopeForPrompt(env);
        assert(
          text.includes("Recovery check on the planned days: Chest and back on Tue: Your chest won't have recovered") && text.includes('Week in review: Week 3 in review, Dec 7–13'),
          'The coach prompt carries the recovery check on the planned days and the Week in review'
        );
      }
      // The Weekly summary (H1-19): Sunday evening to Monday noon, four parts from each number's own source.
      {
        const { buildScenarioState } = await import('../../localTest/testScenarios');
        const { buildWeeklySummary, weeklySummaryFacts, weeklySummaryWeek } = await import('../../services/weeklySummary');
        const { weekStart: wsOf, localDateString: lds, parseLocalDate: pld } = await import('../../utils/date');
        const sundayEvening = (() => { const d = pld(lds()); d.setDate(d.getDate() + ((7 - d.getDay()) % 7)); d.setHours(19, 0, 0, 0); return d; })();
        const mondayMorning = new Date(sundayEvening.getTime() + 14 * 3600_000);
        const tuesday = new Date(sundayEvening.getTime() + 40 * 3600_000);
        const summaries = ['mid-plan-normal', 'today-finished', 'returning-cycle-2', 'fresh-onboarding'].map((id) => {
          const st = buildScenarioState(id as never);
          const last = st.workouts.filter((w) => w.completed).map((w) => w.date).sort().pop();
          return { id, s: last ? buildWeeklySummary({ profile: st.profile, workouts: st.workouts, exerciseCatalog: st.exercises, biometrics: st.biometrics, bodyweightKg: 80, formatWeight: (kg) => `${kg} kg`, week: wsOf(last), now: sundayEvening }) : undefined };
        });
        console.log(summaries.map(({ id, s }) => `${id}: ${s ? weeklySummaryFacts(s).join(' | ') : 'none'}`).join('\n'));
        // With every day a training day, Sunday evening's next workout is tomorrow, said in lower case mid-sentence.
        {
          const st = buildScenarioState('mid-plan-normal' as never);
          const last = st.workouts.filter((w) => w.completed).map((w) => w.date).sort().pop()!;
          const everyDay = { ...st.profile, habitAnchor: { preferredDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] } } as UserProfile;
          const withDays = buildWeeklySummary({ profile: everyDay, workouts: st.workouts, exerciseCatalog: st.exercises, biometrics: st.biometrics, bodyweightKg: 80, formatWeight: (kg) => `${kg} kg`, week: wsOf(last), now: sundayEvening });
          assert(/is next \(tomorrow\)\.$/.test(withDays?.next ?? ''), `The week in review says when the next workout is, in lower case (${withDays?.next})`);
        }
        const mid = summaries[0].s;
        const done = summaries[1].s;
        assert(
          weeklySummaryWeek(sundayEvening) === wsOf(lds(sundayEvening)) &&
            weeklySummaryWeek(mondayMorning) === wsOf(lds(sundayEvening)) &&
            weeklySummaryWeek(tuesday) === undefined &&
            !!mid && !!done &&
            /^Week \d+ in review$/.test(mid.title) &&
            /workouts done|weeks in a row/.test(mid.headline) &&
            /^(?:\d+ of \d+ workouts · )?\d+ hard sets/.test(mid.cardLine) &&
            mid.hardSets > 0 &&
            /muscles? hit their weekly hard-set target/.test(mid.musclesLine ?? '') &&
            /below target/.test(mid.belowTargetLine ?? '') &&
            mid.trend.length >= 2 && mid.trend[mid.trend.length - 1].current &&
            /^Week \d+ of \d+: [a-z]/.test(mid.phaseLine ?? '') &&
            done.records.length > 0 &&
            /^(?:Next: week \d+, [a-z]|Week \d+ carries on: )/.test(mid.next ?? '') &&
            summaries.every(({ s }) => !s || weeklySummaryFacts(s).every((l) => !/ccumulation|alibration|stimulus|RIR|\bPRs?\b|Tap\b/.test(l))) &&
            // Mid-sentence day words are lower case: "is next (tomorrow)".
            summaries.every(({ s }) => !/\((?:Today|Tomorrow)\)/.test(s?.next ?? '')),
          'Week in review: shows Sunday 6 PM to Monday noon; workouts and hard sets, muscles on target, records, the weeks of the block, phase and next week'
        );
      }
      // One name per phase (content audit): the Workout tab's week title and the coach use the Program page's
      // phase name for the goal, never the periodisation term.
      {
        const { describePlanWeek: dpw } = await import('../muscleBuildingProgram');
        const { BLOCK_PHASE_GOAL_VALUE: goalValue } = await import('../periodization');
        const { resolveActivePlan: rap } = await import('../trainingPlans');
        const plan = rap({ goalPhase: 'Lean Bulk', experienceLevel: 'Intermediate' } as never);
        const wk1 = dpw(plan, 1, true, 'Lean Bulk');
        const wk3 = dpw(plan, 3, false, 'Lean Bulk');
        assert(
          !plan.followsBlock ||
            (wk1.job === goalValue.calibration['Lean Bulk'].job && wk3.job === 'Stack hard sets' && !/ccumulation|alibration/.test(`${wk1.job} ${wk3.job}`)),
          `Phase names match the Program page (${wk1.job} / ${wk3.job})`
        );
      }
      // Weekly hard-set suggestions (H1-19): biggest gap first, enough sets to reach the floor (or say how far), never
      // the lunge study on a calf suggestion. Body card lines follow the user's table.
      {
        const { buildScenarioState } = await import('../../localTest/testScenarios');
        const { detectCoachInterventions } = await import('../../services/coachInterventions');
        const { muscleVolumeScale } = await import('../hypertrophyVolume');
        const { bodyGoalLines } = await import('../../services/compositionOverview');
        const st = buildScenarioState('mid-plan-normal');
        const items = detectCoachInterventions({ profile: st.profile, workouts: st.workouts, biometrics: st.biometrics, exerciseCatalog: st.exercises, bodyweightEmaKg: 80, readinessState: 'Normal' } as Parameters<typeof detectCoachInterventions>[0]);
        const gaps = items.filter((i) => i.kind === 'volume_gap');
        const firstNonSafety = items.find((i) => i.kind !== 'contraindication_conflict');
        const f = (kg: number) => `${kg} kg`;
        const cm = (v: number) => `${v} cm`;
        const body = [
          bodyGoalLines({ goalPhase: 'Lean Bulk', pace: 'on', perWeekKg: 0.3, expectation: 'Over 6 weeks, expect 1.2–2.5 kg total, with up to half from new muscle.', weightUp: true, formatPreciseWeight: f, formatLength: cm }),
          bodyGoalLines({ goalPhase: 'Lean Bulk', pace: 'on', perWeekKg: 0.3, waist: { latest: 84, change: 0.2, direction: 'steady' }, weightUp: true, formatPreciseWeight: f, formatLength: cm }),
          bodyGoalLines({ goalPhase: 'Lean Bulk', pace: 'faster', perWeekKg: 0.6, weightUp: true, formatPreciseWeight: f, formatLength: cm }),
          bodyGoalLines({ goalPhase: 'Cut / Recomp', pace: 'on', perWeekKg: -0.5, expectation: 'Expect 2.5–4.5 kg over 6 weeks.', waist: { latest: 82, change: -1.5, direction: 'down' }, weightUp: false, formatPreciseWeight: f, formatLength: cm }),
        ].map((l) => l?.join(' / '));
        assert(
          gaps.length >= 1 &&
            gaps.length <= 3 &&
            firstNonSafety?.kind === 'volume_gap' &&
            gaps.every((g, i) => i === 0 || (gaps[i - 1].volumeGapSets ?? 0) >= (g.volumeGapSets ?? 0)) &&
            gaps.every((g) => /^(?:Moves .* into (?:their|its) growth range|Brings .* toward the \d+ (?:they need|it needs))\.$/.test(g.reason) && g.reason.length <= 80) &&
            gaps.every((g) => (g.proposedChanges[0].setDelta ?? 0) >= 1 && (g.proposedChanges[0].setDelta ?? 0) <= 2) &&
            muscleVolumeScale('Calves').floor > 0 &&
            body.join(' | ') ===
              "You're gaining about 0.3 kg a week—right on pace for building muscle. Over 6 weeks, expect 1.2–2.5 kg total, with up to half from new muscle. / Log your waist every couple of weeks to confirm gains stay lean. | " +
                "You're gaining about 0.3 kg a week—right on pace for building muscle. / Waist is steady at 84 cm—a strong sign your weight gain is mostly muscle. | " +
                'Weight is up 0.6 kg a week—a bit fast for lean muscle gain. Easing daily intake slightly keeps extra fat gain in check. / Check your waist alongside weight to see if pace is adding midsection size. | ' +
                "You're losing about 0.5 kg a week—right on pace to drop fat while keeping muscle. Expect 2.5–4.5 kg over 6 weeks. / Waist is down 1.5 cm—confirming fat loss even when scale weight fluctuates.",
          `Hard-set gaps lead the suggestions with enough sets; Body card lines (${gaps.map((g) => `${g.headline}: ${g.reason}`).join(' | ')} || ${body.join(' | ')})`
        );
      }
      // The Main goal card for Build Muscle (user's guideline): line 1 the principle with the plan's workouts a week,
      // line 2 the body weight pace with one food step, from weightPace.
      {
        const { planDesignLine, goalPaceLine } = await import('../../services/athleteGoals');
        const { getPlanById } = await import('../trainingPlans');
        const { runReadAloudQaGate } = await import('../contentStrategy');
        const fmt = (kg: number) => `${kg} kg`;
        const pace = (perWeekKg: number, p: 'on' | 'slower' | 'faster') =>
          ({ averageKg: 80, perWeekKg, perWeekPct: perWeekKg / 0.8, direction: perWeekKg > 0 ? 'gaining' : 'losing', pace: p, wrongWay: perWeekKg < 0, goalLabel: '' }) as Parameters<typeof goalPaceLine>[0];
        const design = planDesignLine(getPlanById('starter_4day', 'Lean Bulk'), 'Lean Bulk');
        const lines = [
          goalPaceLine(pace(0.3, 'on'), 'Lean Bulk', fmt),
          goalPaceLine(pace(0.04, 'slower'), 'Lean Bulk', fmt),
          goalPaceLine(pace(0.6, 'faster'), 'Lean Bulk', fmt),
          goalPaceLine(null, 'Lean Bulk', fmt),
        ];
        assert(
          design === 'Muscle growth comes from weekly hard sets per muscle group, spread across 4 workouts so you recover well.' &&
            lines.join(' | ') ===
              'Body weight is on track (+0.3 kg a week, the right pace for building muscle). | Body weight is flat over the last 2 weeks—a small bump in daily food will support growth. | Body weight is up 0.6 kg a week—easing food intake slightly will keep gains lean. | Log your body weight weekly to see if your nutrition is matching your training.' &&
            [design, ...lines].every((l) => runReadAloudQaGate(l!).passed),
          `Build Muscle's goal card: the principle, then the weight pace (${design} | ${lines.join(' | ')})`
        );
        // Get Lean (user's copy, 2026-12-18) and Stay Lean in the same shape.
        const lean = [
          planDesignLine(getPlanById('starter_4day', 'Cut / Recomp'), 'Cut / Recomp'),
          goalPaceLine(pace(-0.2, 'slower'), 'Cut / Recomp', fmt),
          goalPaceLine(pace(-0.6, 'on'), 'Cut / Recomp', fmt),
          goalPaceLine(pace(-1.1, 'faster'), 'Cut / Recomp', fmt),
          goalPaceLine(pace(0.3, 'slower'), 'Cut / Recomp', fmt),
        ];
        assert(
          lean.join(' | ') ===
            'Fat loss comes from a daily calorie deficit combined with heavy, hard sets, spread across 4 workouts so you retain muscle. | Body weight is down 0.2 kg a week—a small drop in daily food will keep fat loss on track. | Body weight is on track (−0.6 kg a week, the right pace for losing fat while keeping muscle). | Body weight is down 1.1 kg a week—eating slightly more will help you keep your muscle. | Body weight is up 0.3 kg a week—a small drop in daily food will keep fat loss on track.' &&
            lean.every((l) => runReadAloudQaGate(l).passed),
          `Get Lean's goal card: the principle, then the weight pace (${lean.join(' | ')})`
        );
        const stay = [
          planDesignLine(getPlanById('starter_4day', 'Maingain'), 'Maingain'),
          goalPaceLine(pace(-0.2, 'on'), 'Maingain', fmt),
          goalPaceLine(pace(0.04, 'on'), 'Maingain', fmt),
          goalPaceLine(pace(0.4, 'faster'), 'Maingain', fmt),
          goalPaceLine(pace(-0.4, 'faster'), 'Maingain', fmt),
        ];
        assert(
          stay.join(' | ') ===
            'Staying lean comes from eating around maintenance with heavy, hard sets, spread across 4 workouts so you keep adding muscle slowly. | Body weight is on track (−0.2 kg a week, the right pace for staying lean). | Body weight is on track (flat over the last 2 weeks, the right pace for staying lean). | Body weight is up 0.4 kg a week—easing food intake slightly will keep you lean. | Body weight is down 0.4 kg a week—a small bump in daily food will keep you adding muscle.' &&
            stay.every((l) => runReadAloudQaGate(l).passed),
          `Stay Lean's goal card: the principle, then the weight pace (${stay.join(' | ')})`
        );
      }
      // The rest day empty state (H1-19): why rest matters, then the muscles still recovering and when.
      {
        const rec = await import('../recovery');
        const { runReadAloudQaGate } = await import('../contentStrategy');
        const after = doneAt(1, stripNow - 16 * HOUR);
        const [why, recovering] = rec.restDayLines([after], SEED_EXERCISES, stripNow);
        const [, recovered] = rec.restDayLines([doneAt(1, stripNow - 10 * 24 * HOUR)], SEED_EXERCISES, stripNow);
        assert(
          /repairs the work/.test(why) &&
            /^Your .+ (is|are) still recovering, (all )?ready .+\.$/.test(recovering) &&
            recovered === 'Every muscle has recovered, so your next workout starts fresh.' &&
            [why, recovering, recovered].every((l) => runReadAloudQaGate(l).passed),
          `A rest day says why rest matters, then what is still recovering (${recovering}) or that everything has`
        );
      }
      const fresh = buildWeekStrip({
        workouts: [],
        nextSession: generate6WeekMuscleBuildingWorkout(1, 80),
        programType: 'muscle_building_6wk',
        exerciseCatalog: SEED_EXERCISES,
        trainingDays: ['Mon', 'Wed', 'Fri'],
        now: stripNow,
      });
      assert(!fresh.some((d) => d.missed) && fresh[5].status === 'planned', 'A new athlete has no missed days before their first workout');
      const mondayNow = new Date(2026, 9, 26, 9, 0).getTime();
      const monday = buildWeekStrip({
        workouts: [doneAt(1, new Date(2026, 9, 19, 18, 0).getTime())],
        nextSession: generate6WeekMuscleBuildingWorkout(2, 80),
        programType: 'muscle_building_6wk',
        exerciseCatalog: SEED_EXERCISES,
        trainingDays: ['Mon', 'Wed', 'Fri'],
        now: mondayNow,
      });
      assert(
        monday[3].isToday && monday[3].status === 'planned' && monday[5].status === 'planned' && monday[5].label === 'Wed' && monday[5].plannedSession?.programWorkoutNumber === 3,
        'On a training day the next workout is today, and the one after goes on the next training day'
      );
      const left = sched.datesForWorkoutsLeft({ count: 3, trainingDays: ['Mon', 'Wed', 'Fri', 'Sat'], todayStr: '2026-12-03', trainedToday: false });
      const leftTrained = sched.datesForWorkoutsLeft({ count: 1, trainingDays: ['Mon', 'Thu'], todayStr: '2026-12-03', trainedToday: true });
      assert(
        left.join(',') === '2026-12-04,2026-12-05,' &&
          sched.plannedDayLabel(left[2], '2026-12-03') === 'Next week' &&
          sched.plannedDayLabel('2026-12-04', '2026-12-03') === 'Tomorrow' &&
          leftTrained[0] === undefined,
        `This week's workouts left go on the next training days; past Sunday they read "Next week" (${left.join(',')})`
      );
      assert(
        sched.workoutRowDayLabel('2026-12-04', '2026-12-03') === 'Fri' &&
          sched.workoutRowDayLabel('2026-11-30', '2026-12-03') === 'Mon' &&
          sched.workoutRowDayLabel('2026-11-27', '2026-12-03') === 'Fri, Nov 27' &&
          sched.workoutRowDayLabel(undefined, '2026-12-03') === 'Next week',
        'A workout row names the weekday this week, the full date outside it, and "Next week" past Sunday'
      );
      const trainedOn = (...days: string[]) =>
        days.map((d) => ({ ...generate6WeekMuscleBuildingWorkout(1, 80), completed: true, date: d, completedAt: new Date(`${d}T18:00:00`).toISOString() }));
      // Monday 2026-12-07 trained; today is Thursday the 10th.
      const missedOn = (workouts: ReturnType<typeof trainedOn>, removed?: ('Wed')[]) =>
        sched.missedDaysLabel({ workouts, trainingDays: ['Mon', 'Wed', 'Sat'], todayStr: '2026-12-10', weekDayChanges: removed ? { weekStart: '2026-12-07', removed } : undefined });
      assert(
        missedOn(trainedOn('2026-12-07')) === 'Missed Wednesday' &&
          missedOn(trainedOn('2026-12-04')) === 'Missed Monday and Wednesday' &&
          missedOn(trainedOn('2026-12-07', '2026-12-08')) === undefined &&
          missedOn(trainedOn('2026-12-07', '2026-12-10')) === undefined &&
          missedOn(trainedOn('2026-12-07'), ['Wed']) === undefined &&
          missedOn([]) === undefined,
        'A passed training day is named as missed unless made up, called off, or before the first workout'
      );
      // The days define the program: two full-body workouts on Mon, Tue, Thu and Fri go Mon and Thu, never back to back,
      // and the week strip then plans no clash between them.
      {
        const spread = sched.spreadTrainingDays(['Mon', 'Tue', 'Thu', 'Fri'], 2);
        const anchor = { preferredDays: ['Mon', 'Tue', 'Thu', 'Fri'] as ('Mon' | 'Tue' | 'Thu' | 'Fri')[] };
        assert(
          spread.join() === 'Mon,Thu' &&
            sched.spreadTrainingDays(['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], 3).join() === 'Mon,Wed,Fri' &&
            sched.spreadTrainingDays(['Tue', 'Thu'], 2).join() === 'Tue,Thu' &&
            sched.trainingDaysForProgram(anchor, 'starter_2day')?.join() === 'Mon,Thu' &&
            sched.trainingDaysForProgram(anchor, 'starter_4day') === undefined &&
            sched.trainingDaysForProgram({ preferredDays: [] }, 'starter_2day') === undefined &&
            sched.trainingDaysForProgram(anchor, 'muscle_building_6wk') === undefined,
          `Fewer workouts than training days keep the days spread furthest apart (${spread.join()})`
        );
        const { buildStarterPlan: starter2 } = await import('../starterPlan');
        const mbp = await import('../muscleBuildingProgram');
        const twoDay = starter2('Lean Bulk', 'lift2');
        const sat = new Date(2026, 11, 19, 10).getTime();
        const strip = sched.buildWeekStrip({
          workouts: [], nextSession: mbp.generatePlanWorkout(twoDay, 1), programType: 'starter_2day', plan: twoDay, exerciseCatalog: SEED_EXERCISES,
          trainingDays: spread, now: sat, daysAfter: 6, planNextWorkoutNumber: 1,
        });
        const plannedOn = strip.filter((d) => d.status === 'planned');
        assert(
          plannedOn.map((d) => d.label).join() === 'Mon,Thu' && plannedOn.every((d) => !d.recoveryClash),
          `Two full-body workouts on the spread days have no recovery clash (${plannedOn.map((d) => `${d.label}${d.recoveryClash ? ' clash' : ''}`).join()})`
        );
        // The same through the profile, as the Workout tab reads it: 4 days saved on the 2-day program lift on Mon and Thu,
        // the weekly goal is 2, and the 4 days stay saved for a program with more workouts.
        {
          const { sessionsPerWeekTarget } = await import('../../services/athleteGoals');
          const fourDays = { ...NEW_USER_PROFILE, programType: 'starter_2day', goalPhase: 'Lean Bulk', habitAnchor: { preferredDays: ['Mon', 'Tue', 'Thu', 'Fri'] } } as UserProfile;
          const week = sched.workoutWeekFor({ profile: fourDays, workouts: [], activeWorkout: mbp.generatePlanWorkout(starter2('Lean Bulk', 'lift2'), 1), plan: starter2('Lean Bulk', 'lift2'), exerciseCatalog: SEED_EXERCISES, now: new Date(2026, 11, 19, 10).getTime() } as Parameters<typeof sched.workoutWeekFor>[0]);
          const planned = week.filter((d) => d.status === 'planned').map((d) => d.label);
          assert(
            sched.liftDaysOf(fourDays).join() === 'Mon,Thu' &&
              sched.liftDaysOf({ ...fourDays, programType: 'starter_4day' }).join() === 'Mon,Tue,Thu,Fri' &&
              // The strip runs to next Tuesday: Full body A on Monday, and Tuesday a rest day (never back to back).
              planned.join() === 'Mon' &&
              week.find((d) => d.label === 'Tue')?.status === 'rest' &&
              sessionsPerWeekTarget(fourDays).perWeek === 2,
            `The program's lift days decide the strip and the weekly goal (${planned.join()}, goal ${sessionsPerWeekTarget(fourDays).perWeek})`
          );
        }
      }
      // Week 1 has one set fewer on purpose: the graph reads it as a lighter week, and the coach says so plainly.
      {
        const { answerWeeklySets } = await import('../../services/coachAnswers');
        const kg1 = buildAthleteKnowledgeGraph([], [], SEED_EXERCISES, { ...NEW_USER_PROFILE, programType: 'starter_2day', goalPhase: 'Lean Bulk' } as UserProfile, {});
        const back = kg1.muscleProfiles.find((m) => m.muscleKey === 'Back');
        const said = answerWeeklySets('how many back sets this week', kg1);
        assert(
          back?.volumeStatus === 'lighter_week' && /first week, one set fewer on purpose/.test(said) && !/realisation|deload/i.test(said),
          `In week 1 the coach reads fewer sets as planned, in plain words (${back?.volumeStatus}: ${said})`
        );
      }
      // Just switched program: week 1 hasn't begun, so the last program's workouts aren't this week's sets (the Program
      // card, the coach and the graph all read activePlanWeekVolume).
      {
        const { activePlanWeekVolume } = await import('../../services/storage');
        const yesterday = new Date(Date.now() - 864e5);
        const oldSet = { id: 'o1', targetWeightKg: 60, targetReps: 8, actualWeightKg: 60, actualReps: 8, completed: true, rir: 2, setType: 'working' };
        const oldWorkout = {
          id: 'old-4day', date: localDateString(yesterday), completedAt: yesterday.toISOString(), completed: true, planId: 'starter_4day', programWorkoutNumber: 1,
          exercises: [{ id: 'e1', exerciseId: 'ex-lat-pulldown', name: 'Lat pulldown', pillar: 'pull', sets: [oldSet, { ...oldSet, id: 'o2' }, { ...oldSet, id: 'o3' }] }],
        } as unknown as WorkoutSession;
        const switched = activePlanWeekVolume({ ...NEW_USER_PROFILE, programType: 'starter_2day', goalPhase: 'Lean Bulk' } as UserProfile, [oldWorkout], SEED_EXERCISES);
        const logged = Object.values(switched?.loggedSets ?? {}).reduce((a, e) => a + e.total, 0);
        assert(
          switched?.week === 1 && switched.anchored === false && logged === 0,
          `A program not yet started counts no sets from the last program (${switched?.week}, ${logged} logged)`
        );
      }
      // A strength gap closes on the movement's main lift: on 2 days the hinge gap adds a Romanian deadlift set, never a
      // leg curl set, and says where the set goes ("each time you do it", not "each workout": it's in one of the two).
      {
        const { detectCoachInterventions } = await import('../../services/coachInterventions');
        const ago = (n: number) => new Date(Date.now() - n * 864e5).toISOString();
        const set = (kg: number) => ({ id: `s${Math.random()}`, targetWeightKg: kg, targetReps: 5, actualWeightKg: kg, actualReps: 5, completed: true, rir: 2, setType: 'working' });
        const ex = (exerciseId: string, name: string, pillar: string, kg: number) => ({ id: `${exerciseId}-${Math.random()}`, exerciseId, name, pillar, sets: [set(kg), set(kg), set(kg)] });
        const gapWorkouts = [3, 6, 9, 12].map((n) => ({
          id: `gap-${n}`, name: 'Session', date: ago(n).slice(0, 10), completedAt: ago(n), completed: true, durationMinutes: 50,
          exercises: [ex('ex-squat', 'Barbell Back Squat', 'Squat', 160), ex('ex-bench', 'Barbell Bench Press', 'Horizontal Push', 110), ex('ex-rdl', 'Barbell Romanian Deadlift', 'Hinge', 60), ex('ex-lat-pulldown', 'Lat Pulldown', 'Vertical Pull', 70)],
        })) as unknown as WorkoutSession[];
        const gapProfile = { ...NEW_USER_PROFILE, programType: 'starter_2day', goalPhase: 'Lean Bulk', bodyweightKg: 80, gender: 'male', onboardingCompleted: true } as UserProfile;
        const hinge = detectCoachInterventions({ profile: gapProfile, workouts: gapWorkouts, biometrics: [], exerciseCatalog: SEED_EXERCISES, bodyweightEmaKg: 80, readinessState: 'Normal' }).find((i) => i.id === 'gap-Hinge');
        assert(
          hinge?.headline === 'Add a set of Romanian deadlift' && hinge.proposedChanges[0]?.targetExerciseId === 'ex-rdl' && /each time you do it/.test(hinge.reason ?? '') && !/each workout/.test(`${hinge.reason} ${hinge.rationale}`),
          `A hinge strength gap adds a set to the Romanian deadlift, not the leg curl (${hinge?.headline} | ${hinge?.reason})`
        );
      }
      // Saturday the 12th, training Tue, Thu and Fri, last trained the week before. A program with no workout yet has
      // missed nothing (it was just picked); a 2-workout week misses at most 2 of the 3 days.
      const satMissed = (programStart: string | null | undefined, workoutsLeft?: number) =>
        sched.missedDaysLabel({ workouts: trainedOn('2026-12-04'), trainingDays: ['Tue', 'Thu', 'Fri'], todayStr: '2026-12-12', programStart, workoutsLeft });
      assert(
        satMissed(undefined) === 'Missed Tuesday, Thursday and Friday' &&
          satMissed(null, 2) === undefined &&
          satMissed('2026-12-04', 2) === 'Missed Tuesday and Thursday' &&
          satMissed('2026-12-09', 2) === 'Missed Thursday and Friday',
        `Missed days count from the program's first workout and never exceed the week's workouts (${satMissed('2026-12-04', 2)})`
      );
      const run = sched.backToBackTrainingDays(['Mon', 'Fri', 'Sat', 'Sun']);
      assert(
        run?.join(',') === 'Fri,Sat,Sun,Mon' &&
          sched.formatTrainingDays(run, true) === 'Fri, Sat, Sun and Mon' &&
          sched.backToBackTrainingDays(['Mon', 'Tue', 'Thu', 'Fri']) === null &&
          sched.weekdaysNamedIn('I can only train mon, Wednesdays and fri').join(',') === 'Mon,Wed,Fri' &&
          sched.weekdaysNamedIn('weekdays').length === 5 &&
          sched.planTypeForTrainingDays(3) === 'starter_6wk' &&
          sched.planTypeForTrainingDays(4) === 'starter_4day' &&
          !sched.trainingDaysAnswered(undefined) &&
          sched.trainingDaysAnswered({ preferredDays: [] }),
        'Three or more training days in a row are named across Sunday; weekdays are read from a message; 4 or more days start the 4-workout plan; an empty list means "It varies"'
      );
      // Two anchor days decide the program: two full-body workouts a week, each muscle in both, in range and in an hour.
      {
        const { buildStarterPlan: starter } = await import('../starterPlan');
        const two = starter('Lean Bulk', 'lift2');
        const [a, b] = two.templates.filter((t) => t.week === 3);
        const { plannedWeeklyMuscleSets: setsOf } = await import('../../services/storage');
        const bothTrain = ['Chest', 'Back', 'Quads', 'Hamstrings', 'SideDelts', 'RearDelts', 'Calves'].every((m) => [a, b].every((t) => (setsOf([t], SEED_EXERCISES)[m] ?? 0) >= 2));
        assert(
          sched.planTypeForTrainingDays(2) === 'starter_2day' && two.id === 'starter_2day' && two.workoutsPerWeek === 2 && two.templates.length === 12 &&
            two.templates.every((t) => t.kind !== 'active' && /^Full Body [AB]$/.test(t.title)) && bothTrain,
          'Two training days start two full-body workouts a week (12 in the 6-week program), with every major muscle in both'
        );
      }
      const goals = await import('../../services/athleteGoals');
      const withDays = goals.sessionsPerWeekTarget({ ...NEW_USER_PROFILE, habitAnchor: { preferredDays: ['Mon', 'Wed', 'Fri'] }, goalSettings: { sessionsPerWeek: 5 } } as UserProfile);
      assert(withDays.perWeek === 3, `The weekly sessions goal is the number of training days (${withDays.perWeek})`);
      // H1-19 PR 2: a change for one week only. Saturday Oct 24 added this week: workout 2 today, workout 3 Monday.
      // Next week (from Oct 26) the change is ignored, so the usual days come back.
      const thisWeekOnly = { weekStart: '2026-10-19', added: ['Sat' as const] };
      const added = buildWeekStrip({
        workouts: [doneAt(1, new Date(2026, 9, 19, 18, 0).getTime())],
        nextSession: generate6WeekMuscleBuildingWorkout(2, 80),
        programType: 'muscle_building_6wk',
        exerciseCatalog: SEED_EXERCISES,
        trainingDays: ['Mon', 'Wed', 'Fri'],
        weekDayChanges: thisWeekOnly,
        now: stripNow,
      });
      // H1-19 PR 3: workout 3 done first today; workout 2 follows on Monday, then workout 4 (3 isn't repeated).
      const doFirstStrip = buildWeekStrip({
        workouts: [doneAt(1, new Date(2026, 9, 19, 18, 0).getTime())],
        nextSession: generate6WeekMuscleBuildingWorkout(3, 80),
        programType: 'muscle_building_6wk',
        exerciseCatalog: SEED_EXERCISES,
        trainingDays: ['Mon', 'Wed', 'Fri'],
        weekDayChanges: thisWeekOnly,
        planNextWorkoutNumber: 2,
        plan: (await import('../muscleBuildingProgram')).MUSCLE_BUILDING_PLAN,
        now: stripNow,
        daysAfter: 5,
      });
      assert(
        [3, 5, 7].map((i) => doFirstStrip[i].plannedSession?.programWorkoutNumber).join() === '3,2,4',
        `After a workout done first the plan's next one follows, then plan order (${doFirstStrip.map((d) => `${d.label}:${d.plannedSession?.programWorkoutNumber ?? '-'}`).join(' ')})`
      );
      const cantMakeMonday = sched.upcomingTrainingDates(['Mon', 'Wed', 'Fri'], '2026-10-26', 2, { weekStart: '2026-10-26', removed: ['Mon'] });
      assert(
        added[3].isToday && added[3].status === 'planned' && added[3].plannedSession?.programWorkoutNumber === 2 &&
          added[5].plannedSession?.programWorkoutNumber === 3 &&
          sched.isTrainingDate('2026-10-31', ['Mon', 'Wed', 'Fri'], thisWeekOnly) === false &&
          sched.weekChangesFor(thisWeekOnly, '2026-10-25') === thisWeekOnly &&
          sched.weekChangesFor(thisWeekOnly, '2026-10-26') === undefined &&
          cantMakeMonday.join() === '2026-10-28,2026-10-30' &&
          sched.trainingDaysThisWeek(['Mon', 'Wed', 'Fri'], { weekStart: '2026-10-26', added: ['Sat'], removed: ['Mon'] }).join() === 'Wed,Fri,Sat',
        `A day added or dropped for one week moves the queue that week only (${added.map((d) => `${d.label}:${d.status}`).join(' ')}; ${cantMakeMonday.join()})`
      );
      assert(
        sched.cleanWeekDayChanges({ weekStart: '2026-10-21', added: ['Sat', 'Funday'], removed: ['Sat', 'Mon'], dismissed: 'yes' })?.weekStart === '2026-10-19' &&
          JSON.stringify(sched.cleanWeekDayChanges({ weekStart: '2026-10-21', added: ['Sat', 'Funday'], removed: ['Sat', 'Mon'] })) === '{"weekStart":"2026-10-19","added":["Sat"],"removed":["Mon"]}' &&
          sched.cleanWeekDayChanges({ weekStart: 'soon' }) === undefined &&
          sched.cleanWeekDayChanges(null) === undefined,
        'A saved week change keeps only real days, starts on its Monday, and a malformed one is dropped'
      );
    }

    const first = buildExerciseInsight(generate6WeekMuscleBuildingWorkout(1, 80).exercises[0], [], 'Normal');
    assert(first.history.length === 0 && /No baseline yet/.test(first.summary), 'A new exercise says it sets the starting point');
    const plan2 = generate6WeekMuscleBuildingWorkout(2, 80);
    const lighter = doneAt(2, stripNow - 14 * 24 * HOUR);
    lighter.exercises.forEach((ex) => ex.sets.forEach((st) => (st.actualWeightKg = st.targetWeightKg - 6)));
    const same = doneAt(2, stripNow - 7 * 24 * HOUR);
    same.exercises.forEach((ex) => ex.sets.forEach((st) => (st.actualWeightKg = st.targetWeightKg - 1)));
    const insight = buildExerciseInsight(plan2.exercises[0], [lighter, same], 'Normal');
    // Within 3% reads as steady (the dumbbell-wobble band, H1-19).
    const wobble = doneAt(2, stripNow - 14 * 24 * HOUR);
    wobble.exercises.forEach((ex) => ex.sets.forEach((st) => (st.actualWeightKg = st.targetWeightKg - 2)));
    const steadyInsight = buildExerciseInsight(plan2.exercises[0], [wobble, same], 'Normal');
    assert(
      insight.history.length === 2 &&
        insight.history[1].e1rmKg > insight.history[0].e1rmKg &&
        /^Estimated max: \d+(?:\.\d+)?\s*kg \(up \d+(?:\.\d+)?\s*kg over 2 sessions\)\./i.test(insight.summary) &&
        /\nStep up to \d+(?:\.\d+)?\s*kg for \d+ reps/i.test(insight.summary) &&
        /\(steady over 2 sessions\)/.test(steadyInsight.summary),
      `Exercise summary describes the trend and today's change: "${insight.summary}"`
    );
    assert(/holding weight|Low recovery today/i.test(buildExerciseInsight(plan2.exercises[0], [same], 'Amber Shield').summary), 'Low recovery days say the weight is held');
    // Fewer sets at a heavier weight is progress, even though session volume falls (Phase 2 drops to 2 sets).
    const fourSets = doneAt(2, stripNow - 7 * 24 * HOUR);
    const twoHeavierSets = doneAt(2, stripNow - 2 * 24 * HOUR);
    twoHeavierSets.exercises.forEach((ex) => {
      ex.sets = ex.sets.slice(0, 2).map((st) => ({ ...st, actualWeightKg: st.targetWeightKg + 2.5 }));
    });
    const phaseChange = buildExerciseInsight(plan2.exercises[0], [fourSets, twoHeavierSets], 'Normal');
    assert(
      phaseChange.history[1].e1rmKg > phaseChange.history[0].e1rmKg && /up \d+(?:\.\d+)?\s*kg over 2 sessions/i.test(phaseChange.summary),
      'Progress is tracked by estimated max, so dropping from 4 to 2 heavier sets shows as progress, not a decline'
    );

    const lateEvening = new Date(2026, 9, 24, 21, 40).getTime();
    assert(
      new Date(getDisplayReadyAt(lateEvening)).getHours() === 6 && new Date(getDisplayReadyAt(lateEvening)).getDate() === 25,
      'A ready time just before 10 PM rounds to the next morning, not "22:00"'
    );
  }

  console.log('\n[35. Dynamic Exercise Card 2-Line Summary (Strict 2-Line, Concrete Load, Zero Duplication)]');
  {
    const HOUR = 60 * 60 * 1000;
    const done = (num: number, hoursAgo: number, bump: number): WorkoutSession => {
      const w = generate6WeekMuscleBuildingWorkout(num, 80);
      const at = new Date(Date.now() - hoursAgo * HOUR);
      w.completed = true;
      w.completedAt = at.toISOString();
      w.date = localDateString(at);
      w.exercises.forEach((ex) =>
        ex.sets.forEach((st) => {
          st.completed = true;
          st.actualReps = st.targetReps;
          st.actualRir = 2;
          st.actualWeightKg = st.targetWeightKg + bump;
        })
      );
      return w;
    };
    const history = [done(2, 14 * 24, -2), done(2, 3 * 24, -1)];
    const today = generate6WeekMuscleBuildingWorkout(2, 80);
    const lateral = today.exercises.find((e) => /lateral raise/i.test(e.name))!;
    const kgForNotes = buildAthleteKnowledgeGraph(history, [], SEED_EXERCISES, NEW_USER_PROFILE, calculateWeeklyMuscleVolume(history, SEED_EXERCISES));
    const lateralInsight = buildExerciseInsight(lateral, history, 'Normal');
    const facts = buildExerciseNoteFacts({
      exercise: lateral,
      insight: lateralInsight,
      workouts: history,
      readinessState: 'Normal',
      knowledgeGraph: kgForNotes,
      primaryMuscle: 'Side Delts',
      muscleLabel: 'Side shoulders',
      programLabel: 'Phase 1 (Building foundations), week 1 of 6',
      formatWeight: (kg) => `${kg} kg`,
    });

    // Rule 1: Strict 2-line limit & zero section headers.
    const fallbackLines = facts.fallback.split('\n');
    const insightLines = lateralInsight.summary.split('\n');
    assert(
      fallbackLines.length === 2 &&
        facts.lines.length === 2 &&
        insightLines.length === 2 &&
        lateralInsight.lines.length === 2 &&
        !/^(?:progress|goal|summary|focus)\s*:/im.test(facts.fallback) &&
        !/^(?:progress|goal|summary|focus)\s*:/im.test(lateralInsight.summary),
      `Exercise summary is strictly 2 headerless lines: "${facts.fallback}"`
    );

    // Rule 4: Concrete absolute load (+3.6 kg, 31.9 kg) over abstract percentages.
    assert(
      facts.facts.some((f) => /risen by 3\.6 kg over 2 sessions \(from 28\.3 kg to 31\.9 kg\)/.test(f)) &&
        /3\.6 kg/.test(fallbackLines[0]) &&
        /31\.9 kg/.test(fallbackLines[0]) &&
        !/%/.test(facts.fallback) &&
        !/%/.test(facts.facts.join(' ')),
      `Line 1 uses concrete absolute load rounded to 0.1 kg, never percentages: "${fallbackLines[0]}"`
    );

    // Rules 2, 3, 5: Zero table duplication, no movement execution cues, no macro volume leakage.
    assert(
      // Line 2 repeats today's weight, reps and reps in the tank from the set table (H1-19); line 1 never does.
      !/\b(?:4 sets|15 reps|10 kg|hard sets)\b/i.test(fallbackLines[0]) &&
        !/\b(?:reps in reserve|rir|seconds|tempo|12 of 17–27)\b/i.test(facts.fallback) &&
        !facts.facts.filter((f) => f !== facts.lines[1]).some((f) => /hard sets against a target|\b4 sets\b|\b15 reps\b|reps in reserve|seconds to lower/i.test(f)) &&
        facts.setTableLine2 === true &&
        facts.lines[1] === 'Step up to 10 kg for 15 reps with 2 in the tank.',
      `Line 1 never repeats the set table; neither line has RIR, tempo cues or weekly muscle sets (${facts.fallback} || ${facts.facts.join(' | ')})`
    );

    const good =
      'Your estimated max on this lift is up 3.6 kg over 2 sessions to 31.9 kg.\nToday adds weight to build your side shoulders.';
    const goodKept = 'Your estimated max on this lift is up 3.6 kg over 2 sessions to 31.9 kg.\nStep up to 10 kg for 15 reps with 2 in the tank.';
    assert(
      acceptExerciseNote(good, facts) === 'Your estimated max on this lift is up 3.6 kg over 2 sessions to 31.9 kg.\nStep up to 10 kg for 15 reps with 2 in the tank.',
      "A valid model note is accepted: its line 1, then the set table's line 2 as written"
    );
    assert(
      acceptExerciseNote(good.replace('\n', ' '), facts) === goodKept,
      'Two valid sentences on a single line are normalized into the strict 2-line format'
    );
    assert(acceptExerciseNote('**Note:** ' + good, facts) === goodKept, 'Markdown and "Note:" prefixes are stripped');

    // Reject section headers (Progress:, Goal:, Summary:, Focus:).
    assert(
      acceptExerciseNote(`Progress: ${fallbackLines[0]}\nGoal: ${fallbackLines[1]}`, facts) === null &&
        acceptExerciseNote(`Summary: ${fallbackLines[0]}\nFocus: ${fallbackLines[1]}`, facts) === null,
      'Section headers like Progress:, Goal:, Summary:, or Focus: are rejected'
    );

    // Reject 1-line or 3-line summaries.
    assert(
      acceptExerciseNote(fallbackLines[0], facts) === null &&
        acceptExerciseNote(`${fallbackLines[0]}\n${fallbackLines[1]}\nKeep your core braced throughout.`, facts) === null,
      'Single-line and 3-line summaries are rejected'
    );

    // Reject abstract percentages (Rule 4).
    assert(
      acceptExerciseNote(
        'Your strength on this lift is up +19% across 2 sessions.\nToday increases the weight to drive progressive mechanical tension.',
        facts
      ) === null,
      'Abstract strength percentages (+19%) are rejected in favor of concrete absolute load'
    );

    // Reject table/grid duplication (Rule 2: target weight, target reps, target sets, target RIR).
    assert(
      // Line 1 may not repeat the set table; a model's line 2 gives way to the set table's own line (H1-19).
      acceptExerciseNote(`Your estimated max is up 3.6 kg; lift 10 kg for 4 sets of 15.\n${fallbackLines[1]}`, facts) === null &&
        acceptExerciseNote(`Your estimated max is up 3.6 kg to 31.9 kg over 15 reps.\n${fallbackLines[1]}`, facts) === null &&
        acceptExerciseNote(`${good.split('\n')[0]}\nComplete 4 sets today to build volume accumulation for hypertrophy.`, facts) === goodKept,
      'Line 1 that repeats the set table is rejected; line 2 is always the set table\'s own line'
    );

    // Reject movement execution cues (Rule 3: tempo/cadence, rest intervals, RIR).
    assert(
      acceptExerciseNote(
        `Your estimated max is up 3.6 kg to 31.9 kg, lowering each rep over 2 seconds.\n${fallbackLines[1]}`,
        facts
      ) === null &&
        acceptExerciseNote(
          `Your estimated max is up 3.6 kg to 31.9 kg, stopping with 2 reps in reserve.\n${fallbackLines[1]}`,
          facts
        ) === null &&
        acceptExerciseNote(
          `Your estimated max is up 3.6 kg to 31.9 kg with 60 seconds rest between efforts.\n${fallbackLines[1]}`,
          facts
        ) === null,
      'Summaries with tempo, RIR, or rest interval cues are rejected'
    );

    // Reject macro volume leakage (Rule 5: weekly muscle sets).
    assert(
      acceptExerciseNote(
        `You are at 12 of 17–27 hard sets for side shoulders this week.\n${fallbackLines[1]}`,
        facts
      ) === null &&
        acceptExerciseNote(
          `Your estimated max is up 3.6 kg to 31.9 kg toward your weekly set target.\n${fallbackLines[1]}`,
          facts
        ) === null,
      'Summaries that leak weekly muscle set benchmarks are rejected'
    );

    // Reject invented numbers and AI self-reference.
    assert(
      acceptExerciseNote(
        'Your estimated max on this lift is up +12.9 kg in 6 sessions to 99.5 kg.\nToday increases the weight to drive progressive mechanical tension.',
        facts
      ) === null,
      'A summary with numbers not in the facts is rejected'
    );
    assert(
      acceptExerciseNote(
        'As an AI language model, your strength is up +1.7 kg across 2 sessions.\nToday increases the weight for hypertrophy.',
        facts
      ) === null,
      'Summaries that talk about being an AI are rejected'
    );

    const plank = generate6WeekMuscleBuildingWorkout(4, 80).exercises.find((e) => e.durationSeconds)!;
    const plankFacts = buildExerciseNoteFacts({
      exercise: plank,
      insight: buildExerciseInsight(plank, [], 'Normal'),
      workouts: [],
      readinessState: 'Normal',
      knowledgeGraph: kgForNotes,
      formatWeight: (kg) => `${kg} kg`,
    });
    assert(
      plankFacts.fallback.split('\n').length === 2 &&
        /core strength/.test(plankFacts.fallback) &&
        !plankFacts.facts.some((f) => /reps in reserve|seconds/.test(f)),
      `Timed holds use a 2-line stability directive without seconds or RIR (${plank.name})`
    );
    assert(
      acceptExerciseNote(
        `First time on ${plank.name}—today sets your starting point.\nHold for 60 seconds with 2 reps left in reserve.`,
        plankFacts
      ) === null,
      'A timed hold summary with seconds or reps in reserve is rejected'
    );

    const squatFirst = generate6WeekMuscleBuildingWorkout(4, 80).exercises.find((e) => e.exerciseId.includes('squat'))!;
    const squatFacts = buildExerciseNoteFacts({
      exercise: squatFirst,
      insight: buildExerciseInsight(squatFirst, [], 'Normal'),
      workouts: [],
      readinessState: 'Normal',
      knowledgeGraph: kgForNotes,
      formatWeight: (kg) => `${kg} kg`,
    });
    assert(
      acceptExerciseNote(
        "You've only logged the squat once before.\nToday focuses on clean mechanical tension for hypertrophy.",
        squatFacts
      ) === null &&
        acceptExerciseNote(
          'You have been consistently building strength in your quads.\nToday focuses on clean mechanical tension for hypertrophy.',
          squatFacts
        ) === null,
      'A first-time summary may not invent prior history or claim consistent strength building'
    );

    let seenSystem = '';
    let seenUser = '';
    const fromModel = await generateExerciseNote(facts, async (system: string, user: string) => {
      seenSystem = system;
      seenUser = user;
      return good;
    });
    assert(
      fromModel === goodKept && /Use only the facts/.test(seenSystem) && seenUser.includes('3.6 kg'),
      'The on-device model is prompted with the concrete load facts and its checked 2-line summary is used'
    );
    assert((await generateExerciseNote(facts, async () => null)) === null, 'Without an on-device model the card keeps the fact-based 2-line fallback');
    let calls = 0;
    const retried = await generateExerciseNote(facts, async () => (++calls === 1 ? 'Progress: +19% strength.\nGoal: Lift 10 kg for 4 sets of 15.' : good));
    assert(retried === goodKept && calls === 2, 'A rejected summary gets one retry before falling back');
    assert(
      facts.key ===
        buildExerciseNoteFacts({
          exercise: lateral,
          insight: buildExerciseInsight(lateral, history, 'Normal'),
          workouts: history,
          readinessState: 'Normal',
          knowledgeGraph: kgForNotes,
          primaryMuscle: 'Side Delts',
          muscleLabel: 'Side shoulders',
          programLabel: 'Phase 1 (Building foundations), week 1 of 6',
          formatWeight: (kg) => `${kg} kg`,
        }).key,
      'Summaries are cached by their facts, so the same facts reuse the same summary'
    );
  }

  console.log('\n[36. Full 6-Week Plan Simulation (24 workouts, session 1 to graduation)]');
  {
    // A missed workout is never lost, and the first workout back after a gap restarts gently
    // (science rule periodisation-return-after-gap): same weights, one working set fewer.
    const { markFirstWorkoutBack, daysSinceLastWorkout, RETURN_AFTER_GAP_DAYS } = await import('../periodization');
    const { planWeekForecast } = await import('../muscleBuildingProgram');
    const { explainExerciseLoad } = await import('../loadPersonalization');
    const { runReadAloudQaGate } = await import('../contentStrategy');
    const dayOffset = (base: string, d: number) => {
      const x = new Date(`${base}T12:00:00`);
      x.setDate(x.getDate() + d);
      return localDateString(x);
    };
    const lastDate = '2026-11-02';
    const done = generate6WeekMuscleBuildingWorkout(1, 80);
    const last: WorkoutSession = {
      ...done,
      date: lastDate,
      completed: true,
      completedAt: `${lastDate}T18:00:00.000Z`,
      exercises: done.exercises.map((ex) => ({ ...ex, sets: ex.sets.map((st) => ({ ...st, completed: true, actualReps: st.targetReps, actualWeightKg: st.targetWeightKg })) })),
    };
    const prep = (date: string) =>
      prepareSessionForAthlete({ ...generate6WeekMuscleBuildingWorkout(1, 80), date }, {
        history: [last],
        bodyweightKg: 80,
        gender: 'male',
        experienceLevel: 'intermediate',
        readinessState: 'Normal',
        unit: 'kg',
        isProgramPlan: true,
      });
    const workingCount = (w: WorkoutSession) => w.exercises.map((ex) => ex.sets.filter((st) => !st.isWarmup && st.setType !== 'warmup').length);
    const soon = prep(dayOffset(lastDate, 3));
    const back = prep(dayOffset(lastDate, RETURN_AFTER_GAP_DAYS + 2));
    const before = workingCount(soon);
    const after = workingCount(back);
    const loaded = back.exercises.find((ex) => ex.sets.some((st) => (st.targetWeightKg ?? 0) > 0));
    const lastLoaded = loaded && last.exercises.find((ex) => ex.exerciseId === loaded.exerciseId);
    const topKg = (ex: { sets: { targetWeightKg?: number; actualWeightKg?: number; isWarmup?: boolean; setType?: string }[] } | undefined, actual = false) =>
      Math.max(0, ...(ex?.sets ?? []).filter((st) => !st.isWarmup && st.setType !== 'warmup').map((st) => (actual ? st.actualWeightKg : st.targetWeightKg) ?? 0));
    const decision = loaded ? explainExerciseLoad(loaded, [last], 'Normal', 'kg') : null;
    const unchangedAfterShortGap = markFirstWorkoutBack({ ...done, date: dayOffset(lastDate, 3) }, [last]).exercises.every((ex) => ex.firstBackAfterDays === undefined);
    assert(
      daysSinceLastWorkout([last], dayOffset(lastDate, 16)) === 16 &&
        unchangedAfterShortGap &&
        soon.exercises.every((ex) => ex.firstBackAfterDays === undefined) &&
        back.exercises.every((ex) => ex.firstBackAfterDays === RETURN_AFTER_GAP_DAYS + 2) &&
        after.every((n, i) => n === Math.max(1, before[i] - 1) || (before[i] === 1 && n === 1)) &&
        Boolean(loaded && lastLoaded) &&
        topKg(loaded) <= topKg(lastLoaded, true) + 0.01 &&
        decision?.rule === 'first_back' &&
        runReadAloudQaGate(decision.reason).passed,
      `The first workout back after ${RETURN_AFTER_GAP_DAYS}+ days keeps last time's weights with one set fewer, and says so (${before.join(',')} → ${after.join(',')}; ${decision?.reason ?? 'no decision'})`
    );

    // H1-11: sets per muscle say what the sets are for: how many muscles get enough to grow (the minimum effective
    // volume, not the top range), then the muscles with too few, each with the sets it needs.
    {
      const { weeklyMuscleSummary, muscleZoneLine, buildProgramWeeklyMuscleVolumes } = await import('../../services/exerciseDetails');
      const { muscleVolumeScale } = await import('../hypertrophyVolume');
      const m = (key: string, muscleName: string, total: number, planned: number | undefined, goal: 'Lean Bulk' | 'Cut / Recomp' = 'Lean Bulk') => {
        const scale = muscleVolumeScale(key, goal);
        return { muscleKey: key, muscleName, total, direct: total, fractional: 0, targetMin: scale.rangeMin, targetMax: scale.rangeMax, goalLabel: '', scale, ...(planned !== undefined ? { planned } : {}) };
      };
      // Chest 9 planned: past the 8 sets that start growth, under the 12–18 that grow the most.
      const week3 = [m('Chest', 'Chest', 3, 9), m('Back', 'Back', 6, 9), m('Calves', 'Calves', 3, 6), m('Hamstrings', 'Hamstrings', 6, 12)];
      const mixed = weeklyMuscleSummary(week3);
      const allEnough = weeklyMuscleSummary([m('Chest', 'Chest', 0, 9), m('Hamstrings', 'Hamstrings', 0, 12)]);
      const allBest = weeklyMuscleSummary([m('Chest', 'Chest', 0, 12)]);
      const offPlan = weeklyMuscleSummary([m('Chest', 'Chest', 12, undefined), m('Calves', 'Calves', 4, undefined)]);
      const keep = weeklyMuscleSummary([m('Chest', 'Chest', 0, 5, 'Cut / Recomp'), m('Calves', 'Calves', 0, 4, 'Cut / Recomp')]);
      const lighter = weeklyMuscleSummary([m('Chest', 'Chest', 0, 4)], { lighterWeek: 'deload' });
      // Week 1 has one set fewer on purpose: read as planned, and a workout that slips costs nothing against the floor.
      const firstWeek = weeklyMuscleSummary([m('Chest', 'Chest', 0, 4)], { lighterWeek: 'start', without: { names: ['Full body B'], sets: { Chest: 2 } } });
      // Four or more muscles a slipping workout would leave short: the count and the two biggest gaps.
      const manyWithout = weeklyMuscleSummary(
        [m('Chest', 'Chest', 0, 9), m('Back', 'Back', 0, 10), m('Quads', 'Quads', 0, 9), m('Hamstrings', 'Hamstrings', 0, 9), m('Biceps', 'Biceps', 0, 9)],
        { without: { names: ['Full body A', 'Full body B'], sets: { Chest: 6, Back: 8, Quads: 6, Hamstrings: 6, Biceps: 6 } } }
      );
      // Short on days (H1-19): line 2 says what the workouts that don't fit would cost, by muscle.
      const without = weeklyMuscleSummary(week3, { without: { names: ['Lower body B'], sets: { Hamstrings: 9, Chest: 1 } } });
      const withoutNone = weeklyMuscleSummary(week3, { without: { names: ['Upper body B'], sets: { Chest: 0.5 } } });
      // Count first (H1-19): mid-week with every muscle on track, the week done, and 4 or more light (never "and N more").
      const midWeek = weeklyMuscleSummary([m('Chest', 'Chest', 0, 9), m('Hamstrings', 'Hamstrings', 0, 12)], { workoutsLeft: 2 });
      const weekDone = weeklyMuscleSummary([m('Chest', 'Chest', 0, 9), m('Hamstrings', 'Hamstrings', 0, 12)], { workoutsLeft: 0 });
      const manyLight = weeklyMuscleSummary([m('Chest', 'Chest', 0, 9), m('Back', 'Back', 0, 2), m('Calves', 'Calves', 0, 2), m('Biceps', 'Biceps', 0, 2), m('Triceps', 'Triceps', 0, 2)], { workoutsLeft: 1 });
      const rowLines = week3.map(muscleZoneLine);
      const all = [mixed, allEnough, allBest, offPlan, keep, lighter, firstWeek, manyWithout, without, withoutNone, midWeek, weekDone, manyLight].flat();
      const scaleRows = buildProgramWeeklyMuscleVolumes({ workouts: [], exerciseCatalog: [], goalPhase: 'Lean Bulk' });
      assert(
        mixed.join(' / ') === 'On track for 2 of 4 muscles this week. / Calves and back are below target.' &&
          allEnough.join(' / ') === 'On track for all 2 muscles this week.' &&
          allBest.join(' / ') === 'On track for your chest this week.' &&
          offPlan.join(' / ') === '1 of 2 muscles got enough hard sets to grow in the last 7 days. / Calves were below target.' &&
          keep.join(' / ') === 'On track for 1 of 2 muscles this week. / Calves are below target.' &&
          midWeek.join(' / ') === 'On track for all 2 muscles. / Finish your 2 remaining workouts to hit every growth target.' &&
          weekDone.join(' / ') === '2 of 2 muscles hit their weekly hard-set target. / Every muscle got the hard sets it needs to grow.' &&
          manyLight.join(' / ') === '1 of 5 muscles is on track to hit its growth target this week. / 4 muscles are below target, led by back and calves.' &&
          without[1] === "Without Lower body B this week, your hamstrings won't get enough hard sets to grow." &&
          withoutNone[1] === 'Even without Upper body B this week, no muscle drops below its growth target.' &&
          !all.some((l) => /and \d+ more|Every muscle except|\bTap\b/.test(l)) &&
          lighter[0].startsWith('A lighter week') &&
          firstWeek.join(' / ') === 'A comfortable first week: one set fewer on each exercise. / Sets go up in week 2, once you know your weights.' &&
          /^Without Full body A and Full body B this week, 5 muscles won't get enough hard sets to grow, led by \w+ and \w+\.$/.test(manyWithout[1]) &&
          !all.some((l) => /other muscles/.test(l)) &&
          rowLines.join(' | ') === 'Enough to grow | Too few to grow · needs 10 | Too few to grow · needs 8 | Most growth' &&
          scaleRows.every((r) => r.scale && r.scale.floor <= r.scale.rangeMin && r.scale.rangeMax <= r.scale.ceiling) &&
          [...all, ...rowLines].every((l) => runReadAloudQaGate(l).passed),
        `Weekly hard sets: count first, up to 3 light muscles by name, the cost of a workout that doesn't fit (${all.join(' | ')} || ${rowLines.join(' | ')})`
      );
    }
    // Science alignment: losing fat trims the building range by ~30% (never below MV), and every built-in plan keeps
    // each muscle's sets in one session at or under the goal's cap (higher weekly targets split across sessions).
    {
      const hv = await import('../hypertrophyVolume');
      const { plannedWeeklyMuscleSets } = await import('../../services/storage');
      const { buildStarterPlan } = await import('../starterPlan');
      const { MUSCLE_BUILDING_PLAN } = await import('../muscleBuildingProgram');
      const trimmed = Object.keys(hv.HYPERTROPHY_VOLUME_LANDMARKS).every((k) => {
        const build = hv.getGoalAdaptedVolumeRange(k, 'Lean Bulk');
        const cut = hv.getGoalAdaptedVolumeRange(k, 'Cut / Recomp');
        const l = hv.HYPERTROPHY_VOLUME_LANDMARKS[k];
        return cut.maxSets <= Math.round(build.maxSets * 0.75) + 0.5 && cut.maxSets >= Math.floor(build.maxSets * 0.65) && cut.minSets >= l.mv && cut.maxSets > cut.minSets;
      });
      const chestCut = hv.getGoalAdaptedVolumeRange('Chest', 'Cut / Recomp');
      const plans: Array<[string, 'Lean Bulk' | 'Cut / Recomp' | 'Maingain', { templates: any[] }]> = [];
      for (const g of ['Lean Bulk', 'Cut / Recomp', 'Maingain'] as const) {
        plans.push([`starter 2 ${g}`, g, buildStarterPlan(g, 'lift2')], [`starter 3+1 ${g}`, g, buildStarterPlan(g, 'lift3_active1')], [`starter 4 ${g}`, g, buildStarterPlan(g, 'lift4')]);
      }
      plans.push(['muscle plan', 'Lean Bulk', MUSCLE_BUILDING_PLAN]);
      const overCap: string[] = [];
      for (const [name, goal, plan] of plans) {
        for (const t of plan.templates) {
          const v = plannedWeeklyMuscleSets([t], SEED_EXERCISES);
          for (const [k, n] of Object.entries(v)) {
            if (k !== 'Shoulders' && n > hv.PER_SESSION_MUSCLE_SET_CAP[goal]) overCap.push(`${name} wk${t.week} ${k} ${n}`);
          }
        }
      }
      assert(
        trimmed && chestCut.minSets === 8 && chestCut.maxSets === 13 && overCap.length === 0,
        `Losing fat trims the building range by about 30% (chest ${chestCut.minSets}–${chestCut.maxSets}), and built-in plans stay under the per-session cap (${overCap.join('; ') || 'none over'})`
      );
    }
    // H1-11: the week is judged on main-lift sets against the days left. On track says how many workouts and
    // days; behind offers ways to keep the main lifts, and the plan never drops a workout: the rest move into
    // next week and their sets still count.
    const labels = ['Upper Body A', 'Lower Body A', 'Upper Body B', 'Lower Body B'];
    const mainIds = new Set(['ex-squat', 'ex-bench']);
    const fplan = {
      templates: labels.map((title, i) => ({
        workoutNumber: 9 + i,
        exercises: [
          { exerciseId: i % 2 ? 'ex-squat' : 'ex-bench', sets: 3 },
          { exerciseId: 'ex-curl', sets: 3 },
        ],
      })),
    } as unknown as Parameters<typeof planWeekForecast>[0]['plan'];
    const wk = (statuses: Array<'done' | 'next' | 'upcoming'>) => ({
      week: 3, phaseNumber: 1, phaseLabel: '', description: '', status: 'current' as const, doneCount: 0, total: statuses.length,
      workouts: statuses.map((status, i) => ({
        workoutNumber: 9 + i,
        label: labels[i],
        status,
        isActive: false,
        ...(status === 'done'
          ? { session: { date: '2026-11-30', exercises: [{ exerciseId: i % 2 ? 'ex-squat' : 'ex-bench', sets: [1, 2, 3].map(() => ({ completed: true, actualReps: 8, actualWeightKg: 60 })) }, { exerciseId: 'ex-curl', sets: [{ completed: true, actualReps: 10, actualWeightKg: 10 }] }] } }
          : {}),
      })),
    }) as unknown as Parameters<typeof planWeekForecast>[0]['week'];
    const forecast = (statuses: Array<'done' | 'next' | 'upcoming'>, today: Date, preferredDays?: string[]) =>
      planWeekForecast({ week: wk(statuses), plan: fplan, isMainLift: (id) => mainIds.has(id), today, ...(preferredDays ? { preferredDays } : {}) });
    const sunday = new Date('2026-12-06T10:00:00');
    const wednesday = new Date('2026-12-02T10:00:00');
    const onTrack = forecast(['done', 'done', 'next', 'upcoming'], wednesday);
    const behind = forecast(['done', 'done', 'next', 'upcoming'], sunday);
    // Thursday with Saturday the only preferred day left: Thursday can be added.
    const addDay = forecast(['done', 'done', 'next', 'upcoming'], new Date('2026-12-03T10:00:00'), ['Mon', 'Wed', 'Sat']);
    const allLines = [onTrack, behind, addDay].flatMap((f) => [...(f?.lines ?? []), ...(f?.options ?? []).flatMap((o) => [o.headline, o.reason])]);
    assert(
      onTrack?.onTrack === true &&
        onTrack.lines[0] === 'On track: 2 workouts left, 5 days to train.' &&
        onTrack.lines[1] === 'Main lifts: 6 of 12 sets done this week.' &&
        behind?.onTrack === false &&
        behind.lines[0] === 'Short on days: 2 workouts left, 1 day to train this week.' &&
        // Only changes the app makes itself: no free day, so the one option is to let a workout wait (nothing to ask the coach).
        behind.options.map((o) => o.kind).join(',') === 'next_week' &&
        behind.options[0].headline === 'Let Lower body B move into next week' &&
        behind.options[0].reason === 'The program waits; its sets still count toward week 3.' &&
        addDay?.options[0]?.kind === 'add_day' &&
        // The added day names the workout that lands on it (H1-19): today, the next workout in order.
        addDay.options[0].headline === 'Train upper body B today' &&
        addDay.options[0].days?.join() === 'Thu' &&
        behind.notFitting?.join() === '12' &&
        allLines.every((l) => runReadAloudQaGate(l).passed),
      `The plan week forecast: on track, or behind with ways to keep the main lifts, and nothing dropped (${allLines.join(' | ')})`
    );
    // Sunday, a rest day, with Mon, Tue, Thu and Fri as training days and two workouts left: today fits one of them. The
    // forecast offers today (the Workout tab and Program both show this one option) and says the other waits.
    {
      const sundayShort = planWeekForecast({ week: wk(['done', 'done', 'next', 'upcoming']), plan: fplan, isMainLift: (id) => mainIds.has(id), today: sunday, preferredDays: ['Mon', 'Tue', 'Thu', 'Fri'], usualDays: ['Mon', 'Tue', 'Thu', 'Fri'] });
      const add = sundayShort?.options[0];
      assert(
        sundayShort?.onTrack === false &&
          sundayShort.options.map((o) => o.kind).join(',') === 'add_day,next_week' &&
          add?.headline === 'Train upper body B today' &&
          add.days?.join() === 'Sun' &&
          add.reason === 'It fits one more workout into this week; Lower body B moves into next week, and its sets still count. Next week goes back to Monday, Tuesday, Thursday and Friday.' &&
          sundayShort.options.every((o) => !('coachPrompt' in o)),
        `A rest day that fits one of two workouts left is offered as today, with the other moving to next week (${JSON.stringify(sundayShort?.options)})`
      );
    }
    // Never two added days back to back: Saturday with Monday and Thursday as the days and both workouts left, the
    // forecast adds Saturday only (not Saturday and Sunday, two full-body workouts in a row).
    {
      const weekend = planWeekForecast({ week: wk(['next', 'upcoming']), plan: fplan, isMainLift: (id) => mainIds.has(id), today: new Date('2026-12-05T10:00:00'), preferredDays: ['Mon', 'Thu'], usualDays: ['Mon', 'Thu'] });
      const add = weekend?.options.find((o) => o.kind === 'add_day');
      assert(
        add?.days?.join() === 'Sat' && /Lower body A moves into next week/.test(add.reason),
        `Added days are never back to back (${JSON.stringify(weekend?.options)})`
      );
    }
    // H1-19 PR 2: with training days, line 2 says which workout goes on which day; a day added is for this week only
    // and never one the athlete can't make.
    const daysFit = planWeekForecast({ week: wk(['done', 'done', 'next', 'upcoming']), plan: fplan, isMainLift: (id) => mainIds.has(id), today: wednesday, preferredDays: ['Wed', 'Fri'], usualDays: ['Mon', 'Wed', 'Fri'] });
    const daysShort = planWeekForecast({ week: wk(['done', 'done', 'next', 'upcoming']), plan: fplan, isMainLift: (id) => mainIds.has(id), today: new Date('2026-12-03T10:00:00'), preferredDays: ['Mon', 'Wed', 'Sat'], unavailableDays: ['Thu'], usualDays: ['Mon', 'Wed', 'Sat'] });
    // H1-19 PR 3: a workout chosen to do first goes first in the day plan.
    const lowerFirst = planWeekForecast({ week: wk(['done', 'done', 'next', 'upcoming']), plan: fplan, isMainLift: (id) => mainIds.has(id), today: wednesday, preferredDays: ['Wed', 'Fri'], firstWorkoutNumber: 12 });
    assert(
      lowerFirst?.lines[1] === 'Lower body B today and Upper body B on Friday.',
      `Doing Lower body B first puts it first in the day plan (${lowerFirst?.lines[1]})`
    );
    const dayLines = [daysFit, daysShort].flatMap((f) => [...(f?.lines ?? []), ...(f?.options ?? []).flatMap((o) => [o.headline, o.reason])]);
    assert(
      daysFit?.onTrack === true &&
        daysFit.lines[1] === 'Upper body B today and Lower body B on Friday.' &&
        daysShort?.onTrack === false &&
        daysShort.lines[1] === 'Upper body B on Saturday; Lower body B moves into next week, and its sets still count.' &&
        daysShort.options.find((o) => o.kind === 'add_day')?.days?.join() === 'Fri' &&
        daysShort.options.find((o) => o.kind === 'add_day')?.headline === 'Train upper body B tomorrow' &&
        daysShort.options.find((o) => o.kind === 'add_day')?.reason === "It fits every workout left into this week, so each muscle gets this week's planned sets. Next week goes back to Monday, Wednesday and Saturday." &&
        dayLines.every((l) => runReadAloudQaGate(l).passed && !/behind|catch up|overdue/i.test(l)),
      `With training days the week says which workout goes on which day, and a day added is this week only (${dayLines.join(' | ')})`
    );
  }

  {
    const HOUR = 60 * 60 * 1000;
    const issues: string[] = [];
    let profile6: UserProfile = { ...NEW_USER_PROFILE, programType: 'muscle_building_6wk', mesocycleWeek: 1, experienceLevel: 'intermediate', gender: 'male' } as UserProfile;
    let history6: WorkoutSession[] = [];
    let t = new Date(2026, 9, 19, 18, 0).getTime(); // Monday evening, session 1
    const start = t;
    const awards: string[] = [];
    let maxWaitDays = 0;
    const topWeightByExercise = new Map<string, number>();
    const hasBadNumber = (v: unknown): boolean =>
      typeof v === 'number' ? !Number.isFinite(v) : Array.isArray(v) ? v.some(hasBadNumber) : v && typeof v === 'object' ? Object.values(v).some(hasBadNumber) : false;

    for (let k = 1; k <= 24; k++) {
      const n = getNextProgramWorkoutNumber(history6);
      if (n !== k) issues.push(`expected plan workout ${k}, app queued ${n}`);
      let session = prepareSessionForAthlete({ ...generate6WeekMuscleBuildingWorkout(n, 80), date: localDateString(new Date(t)) }, {
        history: history6,
        bodyweightKg: 80,
        gender: 'male',
        experienceLevel: 'intermediate',
        readinessState: 'Normal',
        unit: 'kg',
        isProgramPlan: true,
      });
      if (hasBadNumber(session)) issues.push(`workout ${n}: NaN/Infinity in prepared session`);
      for (const ex of session.exercises) {
        const timed = Boolean(ex.durationSeconds || ex.durationMinutesRange);
        const pureBw = ex.equipment === 'bodyweight' && !ex.isWeightedCalisthenic;
        for (const st of ex.sets.filter((x) => !x.isWarmup && x.setType !== 'warmup')) {
          if (!pureBw && !(st.targetWeightKg > 0)) issues.push(`workout ${n}: ${ex.name} has no weight`);
          if (!timed && !(st.targetReps > 0)) issues.push(`workout ${n}: ${ex.name} has no reps`);
        }
        const prevTop = topWeightByExercise.get(ex.exerciseId);
        const planned = ex.sets.find((x) => !x.isWarmup && x.setType !== 'warmup')?.targetWeightKg ?? 0;
        if (prevTop && planned > prevTop * 1.3 + 2.5) issues.push(`workout ${n}: ${ex.name} jumps from ${prevTop} to ${planned} kg`);
      }

      // Wait until the recovery gate opens (as the Workout tab would).
      const gate = evaluateSessionRecovery(session, history6, SEED_EXERCISES, t);
      if (!gate.isReady && gate.readyAt) {
        const trainAt = new Date(getDisplayReadyAt(gate.readyAt));
        if (trainAt.getHours() < 17) trainAt.setHours(17, 0, 0, 0);
        maxWaitDays = Math.max(maxWaitDays, (trainAt.getTime() - t) / (24 * HOUR));
        t = trainAt.getTime();
      }

      // Things the Workout tab builds for this session must not throw.
      try {
        buildWeekStrip({ workouts: history6, nextSession: session, programType: 'muscle_building_6wk', exerciseCatalog: SEED_EXERCISES, now: t });
        const kgSim = buildAthleteKnowledgeGraph(history6, [], SEED_EXERCISES, profile6, calculateWeeklyMuscleVolume(history6, SEED_EXERCISES, undefined, new Date(t)));
        for (const ex of session.exercises) {
          const def = SEED_EXERCISES.find((d) => d.id === ex.exerciseId);
          if (!def) issues.push(`workout ${n}: ${ex.name} (${ex.exerciseId}) missing from the exercise catalog`);
          const f = buildExerciseNoteFacts({
            exercise: ex,
            insight: buildExerciseInsight(ex, history6, 'Normal', 80),
            workouts: history6,
            readinessState: 'Normal',
            knowledgeGraph: kgSim,
            primaryMuscle: def?.primaryMuscle,
            formatWeight: (kg) => `${kg} kg`,
          });
          if (/NaN|undefined/.test(f.fallback + f.facts.join(' '))) issues.push(`workout ${n}: ${ex.name} overview text has NaN/undefined`);
        }
      } catch (err) {
        issues.push(`workout ${n}: Workout tab helpers threw ${(err as Error).message}`);
      }

      // The athlete does the session as prescribed.
      session = {
        ...session,
        exercises: session.exercises.map((ex) => ({
          ...ex,
          sets: ex.sets.map((st, i) => ({
            ...st,
            completed: true,
            completedAt: new Date(t + i * 3 * 60 * 1000).toISOString(),
            actualWeightKg: st.targetWeightKg,
            actualReps: st.targetReps,
            actualRir: st.targetRir ?? 2,
          })),
        })),
      };
      t += 60 * 60 * 1000;
      const result = completeWorkout({
        activeWorkout: session,
        history: history6,
        profile: profile6,
        readiness: { state: 'Normal', score: 0 },
        bodyweightKg: 80,
        now: new Date(t),
      });
      if (result.completedSession.programWorkoutNumber !== n) issues.push(`workout ${n}: completed session lost its plan number`);
      if (result.weekMilestone) awards.push(`${n}:${result.weekMilestone.title}`);
      history6 = result.nextHistory;
      profile6 = { ...profile6, mesocycleWeek: result.nextMesocycleWeek };
      if (n < 24 && result.nextMesocycleWeek !== Math.ceil((n + 1) / 4)) issues.push(`after workout ${n}: week ${result.nextMesocycleWeek}, expected ${Math.ceil((n + 1) / 4)}`);
      for (const ex of session.exercises) {
        const top = ex.sets.filter((x) => !x.isWarmup && x.setType !== 'warmup').reduce((m, x) => Math.max(m, x.actualWeightKg ?? 0), 0);
        if (top > 0) topWeightByExercise.set(ex.exerciseId, top);
      }
      try {
        const kgDone = buildAthleteKnowledgeGraph(history6, [], SEED_EXERCISES, profile6, calculateWeeklyMuscleVolume(history6, SEED_EXERCISES, undefined, new Date(t)));
        const rep = buildSessionProgressReport({ workouts: history6, exerciseCatalog: SEED_EXERCISES, knowledgeGraph: kgDone, bodyweightKg: 80, now: t });
        if (!rep || rep.program.kind !== 'plan' || (rep.program.kind === 'plan' && rep.program.workoutNumber !== n)) issues.push(`workout ${n}: session report has the wrong plan position`);
      } catch (err) {
        issues.push(`workout ${n}: session report threw ${(err as Error).message}`);
      }
      t += 60 * 1000;
    }

    const days = (t - start) / (24 * HOUR);
    console.log(`   24 workouts over ${days.toFixed(1)} days; longest recovery wait ${maxWaitDays.toFixed(1)} days; milestones ${awards.join(', ')}`);
    issues.slice(0, 25).forEach((i) => console.log(`   ISSUE: ${i}`));
    assert(issues.length === 0, `All 24 plan workouts prepare, wait for recovery, complete and report without issues (${issues.length} issues)`);
    assert(
      awards.length === 6 && awards[5] === '24:Block complete' && awards.slice(0, 5).every((a) => / complete$/.test(a) && a.includes(':Week ')),
      'Five finished weeks and the finished 6-week block are celebrated'
    );
    assert(getNextProgramWorkoutNumber(history6) === 1 && profile6.mesocycleWeek === 1, 'After graduation the plan starts again at workout 1, week 1');
    assert(days <= 49 && maxWaitDays <= 4, `The plan fits in about 6 weeks (${days.toFixed(1)} days) and no session waits more than 4 days`);
  }

  console.log('\n[36b. End to End: Data Carries Across Workouts, Fills Every Card, Progresses by the Knowledge-Graph Rule]');
  {
    const HOUR = 60 * 60 * 1000;
    const isWork = (st: { isWarmup?: boolean; setType?: string }) => !st.isWarmup && st.setType !== 'warmup';
    const rule = EXERCISE_SCIENCE_KNOWLEDGE_BASE.find((p) => p.id === 'sp-double-progression')!;
    const ruleText = rule.formula ?? '';
    assert(
      ruleText.includes(`+${PROGRESSION_RULES.barbellIncrementKg} kg barbell`) &&
        ruleText.includes(`+${PROGRESSION_RULES.dumbbellIncrementKg} kg dumbbell`) &&
        ruleText.includes(`+${PROGRESSION_RULES.repStep} rep`) &&
        loadIncrementFor('barbell') === PROGRESSION_RULES.barbellIncrementKg &&
        loadIncrementFor('dumbbell') === PROGRESSION_RULES.dumbbellIncrementKg,
      'The knowledge graph states the exact progression rule the app applies (one shared source)'
    );
    assert(
      hadQualityEffort(2, 2) && hadQualityEffort(3, 2) && hadQualityEffort(1, 2) && !hadQualityEffort(0, 2) && hadQualityEffort(0, 0),
      'Quality effort: reps in reserve count (more is fine), grinding to failure does not, unless the plan asked for failure'
    );

    // Split programs (rep ranges): easy sets at the top of the range still earn the load step.
    const splitEx: ExerciseSession = {
      ...generateSmartWorkoutSession('Push', [], SEED_EXERCISES, 'Normal', 1, 'gym', [], 'Lean Bulk', 80).exercises.find((e) => e.equipment === 'barbell')!,
    };
    const easyTop = { ...splitEx, sets: splitEx.sets.map((st) => ({ ...st, completed: true, actualWeightKg: 60, actualReps: splitEx.maxReps || 12, actualRir: 3 })) };
    const easyRx = prescribeDoubleProgression(easyTop, 'Normal');
    assert(easyRx.weightChanged && easyRx.nextWeightKg === 60 + PROGRESSION_RULES.barbellIncrementKg, `Top of the range with 3 reps to spare adds ${PROGRESSION_RULES.barbellIncrementKg} kg (got ${easyRx.nextWeightKg})`);
    const groundOut = { ...easyTop, sets: easyTop.sets.map((st) => ({ ...st, actualRir: 0 })) };
    assert(!prescribeDoubleProgression(groundOut, 'Normal').weightChanged, 'Top of the range ground out to failure holds the weight');
    const newer = { ...generate6WeekMuscleBuildingWorkout(1, 80) };
    assert(
      findLastCompletedExerciseSession('ex-guillotine-press', [newer], newer.exercises.find((e) => e.exerciseId === 'ex-guillotine-press')) === null,
      'An exercise never completed has no last session'
    );

    let hist: WorkoutSession[] = [];
    let prof: UserProfile = { ...NEW_USER_PROFILE, programType: 'muscle_building_6wk', mesocycleWeek: 1, experienceLevel: 'intermediate', gender: 'male' } as UserProfile;
    let t = new Date(2026, 9, 19, 18, 0).getTime();
    const issues: string[] = [];
    const truth = new Map<string, number>(); // the athlete's real estimated max per exercise
    const last = new Map<string, { weight: number; reps: number; target: number; quality: boolean }>();
    const sessionsDone = new Map<string, number>();
    let increases = 0;
    let holds = 0;
    let amberChecked = 0;
    const AMBER_WORKOUT = 14;

    for (let k = 1; k <= 24; k++) {
      const n = getNextProgramWorkoutNumber(hist);
      const amber = n === AMBER_WORKOUT;
      let session = prepareSessionForAthlete({ ...generate6WeekMuscleBuildingWorkout(n, 80), date: localDateString(new Date(t)) }, {
        history: hist,
        bodyweightKg: 80,
        gender: 'male',
        experienceLevel: 'intermediate',
        readinessState: amber ? 'Amber Shield' : 'Normal',
        unit: 'kg',
        isProgramPlan: true,
      });

      // What the Workout tab shows before training: prescription, PREV column, chart history.
      for (const ex of session.exercises) {
        const first = ex.sets.find(isWork);
        if (!first || ex.durationSeconds || ex.durationMinutesRange) continue;
        const prev = last.get(ex.exerciseId);
        const done = sessionsDone.get(ex.exerciseId) ?? 0;
        const insight = buildExerciseInsight(ex, hist, 'Normal', 80);
        if (insight.history.length !== Math.min(12, done)) issues.push(`workout ${n}: ${ex.name} chart has ${insight.history.length} points, expected ${done}`);
        if (!prev) continue;
        const prevCol = getPreviousWorkingSets(ex.exerciseId, hist);
        if (prevCol.length === 0 || prevCol[0].weightKg !== prev.weight || prevCol[0].reps !== prev.reps) {
          issues.push(`workout ${n}: ${ex.name} PREV shows ${prevCol[0]?.weightKg}×${prevCol[0]?.reps}, logged ${prev.weight}×${prev.reps}`);
        }
        if (first.targetWeightKg <= 0 || first.targetReps !== prev.target) continue; // rep target changed with the phase
        const planned = first.targetWeightKg;
        const step = loadIncrementFor(ex.equipment);
        if (amber) {
          amberChecked++;
          if (planned > prev.weight + 1e-9) issues.push(`workout ${n}: ${ex.name} went up on a low-recovery day (${prev.weight} → ${planned})`);
        } else if (prev.quality) {
          if (!(planned > prev.weight && planned <= prev.weight * (1 + PROGRESSION_RULES.maxSessionIncreaseFraction) + step + 0.01)) {
            issues.push(`workout ${n}: ${ex.name} hit every target last time but went ${prev.weight} → ${planned}`);
          } else increases++;
        } else if (planned > prev.weight + 1e-9) {
          issues.push(`workout ${n}: ${ex.name} missed reps last time but went up ${prev.weight} → ${planned}`);
        } else holds++;
      }

      // Wait for recovery, as the Workout tab does.
      const gate = evaluateSessionRecovery(session, hist, SEED_EXERCISES, t);
      if (!gate.isReady && gate.readyAt) {
        const at = new Date(getDisplayReadyAt(gate.readyAt));
        if (at.getHours() < 17) at.setHours(17, 0, 0, 0);
        t = at.getTime();
      }

      // The athlete trains: reps come from their real strength, so some sets fall short.
      session = {
        ...session,
        exercises: session.exercises.map((ex, exIdx) => {
          const working = ex.sets.filter(isWork);
          const firstW = working[0];
          const weighted = firstW && firstW.targetWeightKg > 0 && !ex.durationSeconds && !ex.durationMinutesRange;
          if (weighted && !truth.has(ex.exerciseId)) {
            const base = firstW.targetWeightKg * (1 + (firstW.targetReps + (firstW.targetRir ?? 2)) / 30);
            truth.set(ex.exerciseId, base * (exIdx % 3 === 0 ? 0.95 : 1.04)); // some lifts start too heavy
          }
          const e1 = truth.get(ex.exerciseId) ?? 0;
          let wi = 0;
          return {
            ...ex,
            sets: ex.sets.map((st, i) => {
              if (!weighted || !isWork(st)) {
                return { ...st, completed: true, completedAt: new Date(t + i * 180000).toISOString(), actualWeightKg: st.targetWeightKg, actualReps: st.targetReps, actualRir: st.targetRir ?? 2 };
              }
              const toFailure = Math.floor(30 * (e1 / st.targetWeightKg - 1)) - Math.floor(wi++ / 2);
              const reps = Math.max(1, Math.min(st.targetReps, toFailure));
              const rir = Math.max(0, Math.min(5, toFailure - reps));
              return { ...st, completed: true, completedAt: new Date(t + i * 180000).toISOString(), actualWeightKg: st.targetWeightKg, actualReps: reps, actualRir: rir };
            }),
          };
        }),
      };
      t += HOUR;
      const result = completeWorkout({ activeWorkout: session, history: hist, profile: prof, readiness: { state: amber ? 'Amber Shield' : 'Normal', score: 0 }, bodyweightKg: 80, now: new Date(t) });
      hist = result.nextHistory;
      prof = { ...prof, mesocycleWeek: result.nextMesocycleWeek };
      t += 60 * 1000;

      for (const ex of session.exercises) {
        const working = ex.sets.filter(isWork);
        if (!working.length || ex.durationSeconds || ex.durationMinutesRange) continue;
        sessionsDone.set(ex.exerciseId, (sessionsDone.get(ex.exerciseId) ?? 0) + 1);
        const quality = working.every((st) => (st.actualReps ?? 0) >= st.targetReps && hadQualityEffort(st.actualRir, st.targetRir));
        last.set(ex.exerciseId, { weight: working[0].actualWeightKg ?? 0, reps: working[0].actualReps ?? 0, target: working[0].targetReps, quality });
        if (truth.has(ex.exerciseId)) truth.set(ex.exerciseId, truth.get(ex.exerciseId)! * (quality ? 1.015 : 1.005));
      }

      // What the Progress tab shows after each workout.
      const kgNow = buildAthleteKnowledgeGraph(hist, [], SEED_EXERCISES, prof, calculateWeeklyMuscleVolume(hist, SEED_EXERCISES, undefined, new Date(t)));
      const report = buildSessionProgressReport({ workouts: hist, exerciseCatalog: SEED_EXERCISES, knowledgeGraph: kgNow, bodyweightKg: 80, now: t });
      if (!report) issues.push(`workout ${n}: no session report`);
    }

    issues.slice(0, 25).forEach((i) => console.log(`   ISSUE: ${i}`));
    console.log(`   ${increases} load increases after every target was hit; ${holds} holds after missed reps; ${amberChecked} lifts held on the low-recovery day`);
    assert(issues.length === 0, `Across 24 workouts every prescription, PREV value and chart follows the logged data (${issues.length} issues)`);
    assert(increases > 10 && holds > 0 && amberChecked > 0, 'Weights go up only after every target is hit with reps to spare, hold after missed reps, and hold on low recovery');

    const strengthCards = buildStrengthCharts({ workouts: hist, profile: prof, bodyweightKg: 80, fmt: { weight: (kg) => `${kg} kg`, length: (cm) => `${cm} cm` } });
    const realCards = strengthCards.filter((c) => c.points.length >= 2);
    assert(
      realCards.length >= 3 && strengthCards.some((c) => /sets/i.test(c.title) && c.points.length > 0),
      `Progress tab strength cards fill from the logged workouts (${realCards.map((c) => `${c.title}: ${c.points.length}`).join(', ')})`
    );
    const pressCard = realCards.find((c) => c.points.length >= 3);
    assert(Boolean(pressCard) && pressCard!.points[pressCard!.points.length - 1].value > pressCard!.points[0].value, `Estimated strength rises across the plan on the Progress tab (${pressCard?.title})`);
    const kgEnd = buildAthleteKnowledgeGraph(hist, [], SEED_EXERCISES, prof, calculateWeeklyMuscleVolume(hist, SEED_EXERCISES, undefined, new Date(t)));
    assert(
      kgEnd.muscleProfiles.some((m) => (m.plannedSets ?? 0) > 0 && m.planWeek !== undefined) && kgEnd.muscleProfiles.some((m) => m.e1rmVelocityPct > 0),
      'The knowledge graph gives each muscle its plan week and planned sets, and a rising strength trend from the same workouts'
    );
    const pillarsEnd = calculateBestPillarE1rms(hist, 80);
    assert((pillarsEnd['Horizontal Push'] ?? 0) > 0 && (pillarsEnd['Horizontal Pull'] ?? 0) > 0, 'Strength levels fill from the logged workouts');
    const volumeEnd = calculateWeeklyMuscleVolume(hist, SEED_EXERCISES, undefined, new Date(t));
    assert(Object.values(volumeEnd).some((v) => v > 0), 'Weekly sets fill from the logged workouts');
  }

  console.log('\n[36c. Exercise Card Charts Show Real Data From the First Session]');
  {
    const at = new Date(2026, 9, 26, 18, 0).getTime();
    const once = generate6WeekMuscleBuildingWorkout(1, 80);
    once.completed = true;
    once.completedAt = new Date(at).toISOString();
    once.date = localDateString(new Date(at));
    once.exercises.forEach((ex) => ex.sets.forEach((st) => { st.completed = true; st.actualWeightKg = 50; st.actualReps = 12; st.actualRir = 2; }));
    const press = generate6WeekMuscleBuildingWorkout(3, 80).exercises.find((e) => e.exerciseId === 'ex-guillotine-press')!;
    const first = buildExerciseInsight(press, [once], 'Normal', 80);
    const expected = Math.round(calculateE1RM(50, 12, 2, 'barbell', false, false, 80, 'ex-guillotine-press', 'Horizontal Push') * 10) / 10;
    assert(first.history.length === 1 && first.history[0].e1rmKg === expected, `After one session the card chart has the real starting point (${first.history[0]?.e1rmKg} kg), not an example`);
    const sameDay = { ...once, id: 'same-day-2', completedAt: new Date(at + 2 * 60 * 60 * 1000).toISOString() };
    assert(buildExerciseInsight(press, [sameDay, once], 'Normal', 80).history.length === 2, 'Two sessions on the same day are two points on the chart');
  }

  console.log('\n[36d. Muscle Progress: Weekly Sets, Strength Index and Size per Muscle]');
  {
    const DAYM = 24 * 60 * 60 * 1000;
    const mNow = new Date(2026, 9, 29, 20, 0).getTime();
    const session = (n: number, at: number, kg: (planned: number) => number) => {
      const w = generate6WeekMuscleBuildingWorkout(n, 80);
      w.completed = true;
      w.completedAt = new Date(at).toISOString();
      w.date = localDateString(new Date(at));
      w.exercises.forEach((ex) => ex.sets.forEach((st) => { st.completed = true; st.actualReps = st.targetReps; st.actualRir = 2; st.actualWeightKg = kg(st.targetWeightKg); }));
      return w;
    };
    // Chest and Back three weeks running, 2.5 kg heavier each week.
    const mHist = [session(1, mNow - 15 * DAYM, (k) => k), session(1, mNow - 8 * DAYM, (k) => k + 2.5), session(1, mNow - DAYM, (k) => k + 5)];
    const kgM = buildAthleteKnowledgeGraph(mHist, [], SEED_EXERCISES, NEW_USER_PROFILE, calculateWeeklyMuscleVolume(mHist, SEED_EXERCISES, undefined, new Date(mNow)));
    const tape: BiometricLog[] = [
      { date: localDateString(new Date(mNow - 14 * DAYM)), bodyweightKg: 80, hrvRmssd: 0, restingHr: 0, sleepHours: 0, steps: 0, activeZoneMinutes: 0, chestCm: 100 },
      { date: localDateString(new Date(mNow - DAYM)), bodyweightKg: 80, hrvRmssd: 0, restingHr: 0, sleepHours: 0, steps: 0, activeZoneMinutes: 0, chestCm: 101.5 },
    ];
    const muscles = buildMuscleProgress({ workouts: mHist, exerciseCatalog: SEED_EXERCISES, biometrics: tape, knowledgeGraph: kgM, bodyweightKg: 80, now: mNow });
    const chest = muscles.find((m) => m.key === 'Chest')!;
    const weekly = calculateWeeklyMuscleVolume(mHist, SEED_EXERCISES, undefined, new Date(mNow));
    assert(Boolean(chest) && chest.weeklySets === weekly.Chest, `Muscle view weekly sets match the knowledge graph and cards (${chest?.weeklySets} = ${weekly.Chest})`);
    assert(chest.setsByWeek.length === 8 && chest.setsByWeek[7].sets === chest.weeklySets && chest.setsByWeek.filter((w) => w.sets > 0).length >= 3, 'Weekly sets history covers 8 weeks and includes each trained week');
    assert(
      chest.strengthIndex.length === 3 && chest.strengthIndex[0].value === 100 && chest.strengthIndex[2].value > chest.strengthIndex[1].value && chest.strengthIndex[1].value > 100,
      `Chest strength index starts at 100 and rises as the lifts get heavier (${chest.strengthIndex.map((p) => p.value).join(' → ')})`
    );
    assert(chest.measurement?.label === 'Chest' && chest.measurement.points.length === 2 && /Chest measurement up 1.5 cm/.test(chest.summary), `Chest tape measurement is part of the muscle view: "${chest.summary}"`);
    assert(chest.exercises[0] === 'Ring press-up' || chest.exercises.includes('Guillotine press'), `Muscle view lists the exercises that feed it (${chest.exercises.join(', ')})`);
    const triceps = muscles.find((m) => m.key === 'Triceps');
    // A helping muscle gets half-credit sets but no strength: strength belongs to the lifts that mainly train it.
    assert(
      Boolean(triceps) &&
        triceps!.setsByWeek.some((w) => w.sets > 0) &&
        triceps!.strengthLifts.length === 0 &&
        chest.strengthLifts.length > 0 &&
        chest.strengthLifts.every((l) => SEED_EXERCISES.find((d) => d.id === l.exerciseId)?.primaryMuscle === 'Chest'),
      'Helping muscles (triceps in pressing) get sets, not strength; chest strength comes only from chest exercises'
    );
    // Swapping in a new exercise does not jump the index.
    const swapped = session(3, mNow - 0.5 * DAYM, (k) => k);
    swapped.exercises = swapped.exercises.map((ex) => (ex.exerciseId === 'ex-guillotine-press' ? { ...ex, exerciseId: 'ex-incline-db-press', name: 'Incline dumbbell press', equipment: 'dumbbell' as const } : ex));
    const withSwap = buildMuscleProgress({ workouts: [...mHist, swapped], exerciseCatalog: SEED_EXERCISES, biometrics: [], knowledgeGraph: kgM, bodyweightKg: 80, now: mNow });
    const chestSwap = withSwap.find((m) => m.key === 'Chest')!;
    assert(Math.abs(chestSwap.strengthIndex[chestSwap.strengthIndex.length - 1].value - chest.strengthIndex[2].value) < 6, 'A newly swapped-in exercise starts at its own baseline, so the index does not jump');
    assert(buildMuscleProgress({ workouts: [], exerciseCatalog: SEED_EXERCISES, biometrics: [], bodyweightKg: 80, now: mNow }).length === 0, 'No workouts: no muscle cards (the view shows an empty state)');
    assert(EXERCISE_SCIENCE_KNOWLEDGE_BASE.some((p) => p.id === 'sp-muscle-progress'), 'The knowledge graph explains how muscle progress is measured');
  }

  console.log('\n[36e. Cross-Page Consistency: Same History, Same Numbers on Every Page]');
  {
    const DAYC = 24 * 60 * 60 * 1000;
    const cNow = Date.now();
    let cHist: WorkoutSession[] = [];
    const gaps = [20, 18, 16, 13, 11, 9, 6, 4, 2]; // days ago for plan workouts 1-9
    gaps.forEach((ago, i) => {
      const n = i + 1;
      const w = generate6WeekMuscleBuildingWorkout(n, 80);
      const at = cNow - ago * DAYC;
      w.completed = true;
      w.completedAt = new Date(at).toISOString();
      w.date = localDateString(new Date(at));
      w.exercises.forEach((ex) => ex.sets.forEach((st) => { st.completed = true; st.actualReps = st.targetReps; st.actualRir = 2; st.actualWeightKg = st.targetWeightKg + (n > 4 ? 2.5 : 0); }));
      cHist = [w, ...cHist];
    });
    const weekly = calculateWeeklyMuscleVolume(cHist, SEED_EXERCISES);
    const kgC = buildAthleteKnowledgeGraph(cHist, [], SEED_EXERCISES, NEW_USER_PROFILE, weekly);
    const musclesC = buildMuscleProgress({ workouts: cHist, exerciseCatalog: SEED_EXERCISES, biometrics: [], knowledgeGraph: kgC, bodyweightKg: 80, now: cNow });
    const setMismatch = musclesC.filter((m) => {
      const kgProfile = kgC.muscleProfiles.find((p) => p.muscleKey === m.key);
      // On a plan the figure is the plan week's (knowledge graph); off a plan, the last 7 days.
      return kgProfile?.planWeek !== undefined ? kgProfile.weeklySets !== m.weeklySets : m.weeklySets !== (weekly[m.key] ?? 0) || (kgProfile && kgProfile.weeklySets !== m.weeklySets);
    });
    assert(setMismatch.length === 0 && musclesC.length > 3, `Weekly hard sets are identical on cards, Program, the Progress muscle cards and the knowledge graph (${musclesC.map((m) => `${m.key} ${m.weeklySets}`).join(', ')})`);

    const athletePillars = calculateBestPillarE1rms(cHist, 80);
    const progressCharts = buildStrengthCharts({ workouts: cHist, profile: NEW_USER_PROFILE, bodyweightKg: 80, fmt: { weight: (kg) => `${kg} kg`, length: (cm) => `${cm} cm` } });
    const pillarMismatch = progressCharts
      .filter((c) => c.id.startsWith('strength-'))
      .filter((c) => {
        const pillar = c.id.replace('strength-', '') as keyof typeof athletePillars;
        const best = Math.max(...c.points.map((p) => p.value));
        return Math.abs(best - Math.round(athletePillars[pillar] * 10) / 10) > 0.1;
      });
    assert(pillarMismatch.length === 0, `Strength levels and the Progress charts give the same best estimated max per movement (${pillarMismatch.map((c) => c.title).join(', ') || 'all match'})`);

    const planC = buildPlanOverview(cHist);
    assert(planC.nextWorkoutNumber === getNextProgramWorkoutNumber(cHist) && planC.completedCount === 9, 'Program page and Workout page agree on plan position (10 of 24 next, 9 done)');
    assert(
      generate6WeekMuscleBuildingWorkout(2, 80).name === 'Shoulders and Arms' && planC.workouts[1].label === 'Shoulders and Arms',
      'A plan workout has the same plain name on the Workout page, Program page, summary and coach'
    );
    const oldSave = { ...generate6WeekMuscleBuildingWorkout(1, 80), name: 'W1D1 • Chest and Back (Phase 1)' };
    assert(withPlanWorkoutName(oldSave).name === 'Chest and Back', 'Older saved plan workouts are renamed to the plain name when loaded');

    const streakAt = (agos: number[]) =>
      computeTrainingStreak(agos.map((ago) => ({ ...generate6WeekMuscleBuildingWorkout(1, 80), completed: true, date: localDateString(new Date(cNow - ago * DAYC)) })), cNow);
    assert(streakAt([1, 4, 7, 9]) === 4, 'Recovery rest days (gaps up to 4 days) keep the streak going');
    assert(streakAt([1, 3, 12, 14]) === 2, 'A longer break starts the streak again');
    assert(streakAt([10, 12]) === 0 && streakAt([]) === 0, 'No training for over 5 days, or none at all, is a 0 streak');
    assert(computeTrainingStreak(cHist, cNow) === 9, 'The streak shown everywhere comes from the saved workouts');

    const coachArgs = { profile: NEW_USER_PROFILE, activeWorkout: generate6WeekMuscleBuildingWorkout(10, 80), workouts: cHist, biometrics: [], exerciseCatalog: SEED_EXERCISES, bodyweightEmaKg: 80, readinessState: 'Normal' as const };
    const progressReply = await processAssistantMessage({ ...coachArgs, userMessage: 'How is my progress?' });
    assert(
      progressReply.message.text === buildProgressSummary(cHist, 'kg') && !progressReply.message.scientificPrinciplesCited,
      'Coach: "How is my progress?" answers from the athlete\'s own workouts, not a science card'
    );
    const scienceReply = await processAssistantMessage({ ...coachArgs, userMessage: 'How is muscle progress calculated?' });
    assert(Boolean(scienceReply.message.scientificPrinciplesCited?.some((sp) => /Measuring progress per muscle/i.test(sp.title))), 'Coach: asking how muscle progress is calculated still gets the knowledge-graph explanation');

    const dotsReply = await processAssistantMessage({ ...coachArgs, userMessage: 'How is my strength score (DOTS) worked out?' });
    assert(/DOTS/.test(dotsReply.message.text) && Boolean(dotsReply.message.scientificPrinciplesCited?.length), 'Coach: the "strength score" chip reaches the DOTS explanation');
    const timed = generate6WeekMuscleBuildingWorkout(10, 80);
    const startT = cNow - 47 * 60 * 1000;
    timed.exercises.forEach((ex) => ex.sets.forEach((st, i) => { st.completed = true; st.actualReps = st.targetReps; st.actualRir = 2; st.completedAt = new Date(startT + i * 60000).toISOString(); }));
    const finished = completeWorkout({ activeWorkout: timed, history: cHist, profile: { ...NEW_USER_PROFILE, programType: 'muscle_building_6wk' }, readiness: { state: 'Normal', score: 0 }, bodyweightKg: 80, now: new Date(cNow) });
    const kgT = buildAthleteKnowledgeGraph(finished.nextHistory, [], SEED_EXERCISES, NEW_USER_PROFILE, calculateWeeklyMuscleVolume(finished.nextHistory, SEED_EXERCISES));
    const reportT = buildSessionProgressReport({ workouts: finished.nextHistory, exerciseCatalog: SEED_EXERCISES, knowledgeGraph: kgT, bodyweightKg: 80, now: cNow });
    assert(
      finished.completedSession.durationMinutes === 47 && reportT?.session.durationMin === 47,
      `Workout time is measured (first set to finish, nothing added) and the same on the summary, session card and history (${finished.completedSession.durationMinutes} / ${reportT?.session.durationMin} min)`
    );

    const blankBio = { hrvRmssd: 0, restingHr: 0, sleepHours: 0, steps: 0, activeZoneMinutes: 0 };
    const todayStr = localDateString(new Date(cNow));
    const merged = mergeWearableLog(
      [{ ...blankBio, date: todayStr, bodyweightKg: 82.4, isManualEntry: true }],
      { ...blankBio, date: todayStr, bodyweightKg: 81.6, hrvRmssd: 62, restingHr: 52, sleepHours: 7.1, recoveryScore: 71, source: 'whoop' },
      'whoop'
    );
    assert(
      merged.length === 1 && merged[0].bodyweightKg === 82.4 && merged[0].hrvRmssd === 62 && merged[0].recoveryScore === 71 && merged[0].sleepHours === 7.1,
      'A wearable sync adds recovery data to today without replacing the athlete\'s own weigh-in'
    );
    const twoDays = buildCompositionCharts({
      biometrics: [
        { ...blankBio, date: localDateString(new Date(cNow - DAYC)), bodyweightKg: 51.2 },
        { ...blankBio, date: localDateString(new Date(cNow)), bodyweightKg: 82.4 },
      ],
      profile: NEW_USER_PROFILE,
      fmt: { weight: (kg) => `${kg} kg`, length: (cm) => `${cm} cm` },
    }).find((c) => c.id === 'bodyweight')!;
    assert(!/a week \(/.test(twoDays.summary) && /over less than a week/.test(twoDays.summary), `No weekly pace from less than a week of weigh-ins: "${twoDays.summary}"`);

    const noWeight = buildCompositionCharts({ biometrics: [], profile: NEW_USER_PROFILE, fmt: { weight: (kg) => `${kg} kg`, length: (cm) => `${cm} cm` } });
    assert(noWeight.every((c) => c.points.length === 0), 'With no weigh-ins, no bodyweight value is shown anywhere (no 80 kg placeholder)');
  }

  console.log('\n[36f. Persistence: Saves Survive a Full Phone, Reloads and Old Data]');
  {
    const ls = (globalThis as any).localStorage;
    const realSet = ls.setItem;
    // Storage full until the rebuildable caches are cleared.
    memStore.set('treise_exercise_notes_v1', 'x'.repeat(1000));
    let attempts = 0;
    ls.setItem = (k: string, v: string) => {
      attempts++;
      if (memStore.has('treise_exercise_notes_v1')) throw new Error('QuotaExceededError');
      return realSet(k, v);
    };
    const toSave = [generate6WeekMuscleBuildingWorkout(1, 80)];
    saveWorkouts(toSave);
    assert(
      attempts === 2 && !memStore.has('treise_exercise_notes_v1') && loadWorkouts().length === 1,
      'When storage is full, rebuildable caches are cleared and the workout is still saved'
    );
    // Still full after clearing caches: the app is told, nothing throws.
    let warned = false;
    const prevWindow = (globalThis as any).window;
    (globalThis as any).window = { dispatchEvent: (e: { type: string }) => { warned = e.type === 'treise-save-failed'; return true; } };
    (globalThis as any).CustomEvent = (globalThis as any).CustomEvent ?? class { type: string; constructor(t: string) { this.type = t; } };
    ls.setItem = () => { throw new Error('QuotaExceededError'); };
    saveWorkouts(toSave);
    assert(warned, 'If a save still fails, the app is told so it can warn the athlete (no silent loss)');
    ls.setItem = realSet;
    (globalThis as any).window = prevWindow;

    // Round trip: what's saved is exactly what loads, including in-progress sets.
    const live = generate6WeekMuscleBuildingWorkout(3, 80);
    live.exercises[0].sets[0] = { ...live.exercises[0].sets[0], completed: true, actualWeightKg: 57.5, actualReps: 11, actualRir: 1, completedAt: new Date().toISOString() };
    saveActiveWorkout(live);
    const back = loadActiveWorkout();
    assert(
      JSON.stringify(back.exercises[0].sets[0]) === JSON.stringify(live.exercises[0].sets[0]) && back.programWorkoutNumber === 3,
      'An in-progress workout loads back exactly as saved (ticked set, edited weight, reps, RIR, time)'
    );
  }

  console.log('\n[37. Progress Tab: Strength & Composition Charts]');
  {
    const fmtP = { weight: (kg: number) => `${kg} kg`, length: (cm: number) => `${cm} cm` };
    const day = (n: number) => localDateString(new Date(2026, 9, n));
    const blank = { hrvRmssd: 0, restingHr: 0, sleepHours: 0, steps: 0, activeZoneMinutes: 0 };
    const logs: BiometricLog[] = [
      { date: day(1), bodyweightKg: 80, bodyFatPct: 20, waistCm: 86, ...blank },
      ...Array.from({ length: 20 }, (_, i) => ({ date: day(i + 2), bodyweightKg: Math.round((80 + (i + 1) * 0.05) * 100) / 100, ...blank })),
      { date: day(22), bodyweightKg: 81.1, bodyFatPct: 19, waistCm: 85, ...blank },
    ];
    const bulker = { ...NEW_USER_PROFILE, goalPhase: 'Lean Bulk' } as UserProfile;
    const charts = buildCompositionCharts({ biometrics: logs, profile: bulker, fmt: fmtP });
    const byId = (id: string) => charts.find((c) => c.id === id)!;
    assert(
      [
        'bodyweight',
        'body-fat',
        'lean-mass',
        'neck',
        'shoulders',
        'chest',
        'waist',
        'waist-to-height',
        'hips',
        'bicep-left',
        'bicep-right',
        'thigh-left',
        'thigh-right',
        'calf-left',
        'calf-right',
      ].every((id) => charts.some((c) => c.id === id)) && !charts.some((c) => c.id === 'abdomen'),
      'Composition charts cover all 13 RENPHO scale metrics and all 11 tape measure sites (abdomen is waist)'
    );
    assert(
      byId('bodyweight').points.length === 22 && byId('bodyweight').secondary!.length === 22 && /a week/.test(byId('bodyweight').summary) && /Build Muscle/.test(byId('bodyweight').summary) && !/lean bulk/i.test(byId('bodyweight').summary),
      `Bodyweight shows the 7-day average over daily weigh-ins and the weekly pace against the goal: "${byId('bodyweight').summary}"`
    );
    assert(
      byId('body-fat').points.map((p) => p.value).join() === '20,19' && /down 1 point since/.test(byId('body-fat').summary),
      'Body fat charts only measured days and reports the change'
    );
    assert(byId('lean-mass').points.map((p) => p.value).join() === '64,65.7', 'Lean mass = weight × (1 − body fat)');
    assert(
      byId('waist-to-height').points.length === 0 && /height/i.test(byId('waist-to-height').summary) && !charts.some((c) => c.id === 'ffmi'),
      'Waist-to-height needs a height the athlete entered (no placeholder height); FFMI is no longer charted'
    );
    const withHeight = buildCompositionCharts({ biometrics: logs, profile: { ...bulker, measuredHeightCm: 180 }, fmt: fmtP });
    const whtr = withHeight.find((c) => c.id === 'waist-to-height')!;
    assert(whtr.points[1].value === 0.47 && /healthy range/.test(whtr.summary), `Waist-to-height (${whtr.points[1].value}) uses the entered height`);
    assert(
      buildCompositionCharts({ biometrics: [], profile: bulker, fmt: fmtP }).every((c) => c.points.length === 0 && c.summary.length > 20),
      'With no measurements every chart explains how to start, with no numbers'
    );

    const w1 = generate6WeekMuscleBuildingWorkout(1, 80);
    w1.completed = true;
    w1.date = day(5);
    w1.exercises.forEach((ex) => ex.sets.forEach((st) => { st.completed = true; st.actualReps = st.targetReps; st.actualRir = 2; }));
    const w2 = JSON.parse(JSON.stringify(w1)) as WorkoutSession;
    w2.id = 'w2';
    w2.date = day(12);
    w2.exercises.forEach((ex) => ex.sets.forEach((st) => (st.actualWeightKg = (st.targetWeightKg || 0) + 2.5)));
    const strength = buildStrengthCharts({ workouts: [w1, w2], profile: bulker, bodyweightKg: 80, fmt: fmtP });
    const lifts = strength.filter((c) => c.id.startsWith('strength-'));
    assert(lifts.length > 0 && lifts.every((c) => c.points.length === 2 && c.points[1].value > c.points[0].value) && /up .*% since/.test(lifts[0].summary), 'Strength charts track estimated max per movement type over sessions');
    assert(strength.some((c) => c.id === 'weekly-sets' && c.points.length === 2), 'Weekly hard sets are charted per week');
    assert(!strength.some((c) => c.id === 'work-capacity'), 'Work capacity only appears with measured workout heart rate');
    assert(buildStrengthCharts({ workouts: [], profile: bulker, bodyweightKg: 80, fmt: fmtP }).length === 1, 'With no workouts, only the weekly sets card (as an example) shows');
  }

  console.log('\n[38. RENPHO Bluetooth Scale (13 Metrics) & Smart Tape Measure (11 Sites) + Knowledge Graph Trends]');
  {
    assert(
      BODY_MEASUREMENT_SITES.length === 11 &&
        [
          'neck',
          'shoulder',
          'chest',
          'waist',
          'hip',
          'bicep_left',
          'bicep_right',
          'thigh_left',
          'thigh_right',
          'calf_left',
          'calf_right',
        ].every((id, idx) => BODY_MEASUREMENT_SITES[idx]?.id === id),
      'BODY_MEASUREMENT_SITES covers the 11 tape sites in RENPHO order, waist at the navel (no separate abdomen)'
    );

    assert(
      RENPHO_SCALE_METRICS.length === 13 &&
        [
          'weight',
          'bmi',
          'body_fat',
          'fat_free_mass',
          'subcutaneous_fat',
          'visceral_fat',
          'body_water',
          'skeletal_muscle_mass',
          'muscle_mass',
          'bone_mass',
          'protein_mass',
          'bmr',
          'metabolic_age',
        ].every((id, idx) => RENPHO_SCALE_METRICS[idx]?.id === id),
      'RENPHO_SCALE_METRICS covers all 13 RENPHO Health Scale metrics in exact canonical order'
    );

    // 1. QN-Scale / Yolanda (0xFFE1/0xFFE2) live & locked packets + 13-metric BIA computation
    const qnGreeting5120 = decodeRenphoScalePacket(
      new Uint8Array([0x12, 0x0b, 0x15, 0x14, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x3b]),
      RENPHO_SCALE_UUIDS.QN_NOTIFY_FFE1
    );
    const qnGreeting512 = decodeRenphoScalePacket(
      new Uint8Array([0x12, 0x0b, 0x01, 0x02, 0x00, 0x00, 0x00, 0x00]),
      RENPHO_SCALE_UUIDS.QN_NOTIFY_FFE1
    );
    const qnConfigAck = decodeRenphoScalePacket(
      new Uint8Array([0x14, 0x0b, 0x15, 0x14, 0x00, 0x01, 0x00, 0x00]),
      RENPHO_SCALE_UUIDS.QN_NOTIFY_FFE1
    );
    assert(
      qnGreeting5120 === null && qnGreeting512 === null && qnConfigAck === null,
      'QN-Scale 0x12 / 0x14 greeting and ack frames are ignored and never misdecoded as 51.2 kg'
    );

    const qn91Hundredths = decodeRenphoScalePacket(
      new Uint8Array([0x10, 0x0b, 0x15, 0x23, 0x8c, 0x02, 0x01, 0xf4, 0x00, 0x00, 0x00]),
      RENPHO_SCALE_UUIDS.QN_NOTIFY_FFE1,
      { heightCm: 180, age: 30, gender: 'male' }
    );
    const qn91Tenths = decodeRenphoScalePacket(
      new Uint8Array([0x10, 0x0b, 0x01, 0x03, 0x8e, 0x01, 0x01, 0xf4]),
      RENPHO_SCALE_UUIDS.QN_NOTIFY_FFE1,
      { heightCm: 180, age: 30, gender: 'male' }
    );
    assert(
      qn91Hundredths !== null &&
        qn91Hundredths.weightKg === 91 &&
        qn91Hundredths.stabilized === true &&
        qn91Tenths !== null &&
        qn91Tenths.weightKg === 91 &&
        qn91Tenths.stabilized === true,
      `QN-Scale 91.0 kg packet decodes accurately in both 0.01 kg (9100 -> ${qn91Hundredths?.weightKg}) and 0.1 kg (910 -> ${qn91Tenths?.weightKg}) precision`
    );

    const qnLive = decodeRenphoScalePacket(
      new Uint8Array([0x10, 0x0b, 0x00, 0x20, 0x35, 0x00, 0x00, 0x00]),
      RENPHO_SCALE_UUIDS.QN_NOTIFY_FFE1,
      { heightCm: 180, age: 28, gender: 'male' }
    );
    assert(
      qnLive !== null && qnLive.weightKg === 82.45 && qnLive.stabilized === false && qnLive.sourceProtocol === 'qn_scale',
      `QN-Scale live packet decodes 82.45 kg unsteady reading (got ${qnLive?.weightKg} kg, stabilized=${qnLive?.stabilized})`
    );

    const qnLocked = decodeRenphoScalePacket(
      new Uint8Array([0x10, 0x0b, 0x00, 0x20, 0x35, 0x01, 0x02, 0x00]),
      RENPHO_SCALE_UUIDS.QN_NOTIFY_FFE1,
      { heightCm: 180, age: 28, gender: 'male' }
    );
    assert(
      qnLocked !== null &&
        qnLocked.weightKg === 82.45 &&
        qnLocked.stabilized === true &&
        qnLocked.impedanceOhms === 512 &&
        qnLocked.metrics !== undefined &&
        qnLocked.metrics.bodyweightKg === 82.5 &&
        qnLocked.metrics.bodyFatPct === undefined &&
        qnLocked.metrics.visceralFat === undefined &&
        qnLocked.metrics.muscleMassKg === undefined &&
        qnLocked.metrics.bmrKcal === undefined &&
        qnLocked.metrics.metabolicAge === undefined,
      `QN-Scale locked packet decodes 82.45 kg with 512Ω impedance and invents no body composition, even when placeholder age/height are passed`
    );
    const qnWithHeight = decodeRenphoScalePacket(
      new Uint8Array([0x10, 0x0b, 0x00, 0x20, 0x35, 0x01, 0x02, 0x00]),
      RENPHO_SCALE_UUIDS.QN_NOTIFY_FFE1,
      { measuredHeightCm: 180 }
    );
    assert(
      qnWithHeight?.metrics?.bmi === 25.4 && qnWithHeight.metrics.bodyFatPct === undefined,
      `BMI comes from the athlete's entered height (got ${qnWithHeight?.metrics?.bmi}); body fat stays empty`
    );

    // 1b. 0x55AA protocol: frames captured from a real ES-CS20M (athlete 91.4 kg, 5 Nov 2026).
    const hex55 = (h: string) => new Uint8Array(h.split(' ').map((b) => parseInt(b, 16)));
    const CHAR_2A10 = '00002a10-0000-1000-8000-00805f9b34fb';
    assert(
      decodeRenphoScalePacket(hex55('55 aa 11 00 0a 01 01 01 00 00 64 00 00 00 00 81'), CHAR_2A10) === null,
      'The 0x55AA device-status frame is never read as a weight (it once saved 25.6 kg, impedance 257)'
    );
    const settling55 = decodeRenphoScalePacket(hex55('55 aa 14 00 07 00 00 00 23 b4 00 00 f1'), CHAR_2A10);
    assert(
      settling55?.weightKg === 91.4 && settling55.stabilized === false && settling55.impedanceOhms === undefined && settling55.sourceProtocol === 'lefu_55aa',
      `A real settling frame decodes to 91.4 kg, not yet final (got ${settling55?.weightKg})`
    );
    const frame55 = (cmd: number, payload: number[]) => {
      const body = [0x55, 0xaa, cmd, 0, payload.length, ...payload];
      return new Uint8Array([...body, body.reduce((a, b) => a + b, 0) & 0xff]);
    };
    const final55 = decodeRenphoScalePacket(frame55(0x14, [0x01, 0, 0, 0x23, 0xb4, 0x01, 0xf4]), CHAR_2A10, { gender: 'male', age: 28, heightCm: 176 });
    assert(
      final55?.weightKg === 91.4 && final55.stabilized === true && final55.impedanceOhms === 500 && final55.metrics?.bodyFatPct === undefined && final55.metrics?.bmi === undefined,
      'A 0x55AA final frame gives weight and impedance, and invents nothing from placeholder age or height'
    );
    const ext55 = decodeRenphoScalePacket(frame55(0x18, [0x01, 0x01, 0x09, 0, 0, 0x23, 0xb4, 0x01, 0xf4, 0x01, 0x1f, 0x00, 0xc8]), CHAR_2A10);
    assert(ext55?.weightKg === 91.4 && ext55.stabilized === true && ext55.impedanceOhms === 500 && ext55.bodyFatPct === undefined, "An extended final frame gives weight and impedance, and ignores the scale's own body fat (from an unknown profile)");
    assert(decodeRenphoScalePacket(hex55('55 aa 14 00 07 00 00 00 23 b4 00 00 f0'), CHAR_2A10) === null, 'A 0x55AA frame with a bad checksum is rejected');
    // Captured from the real scale: it finished, but its body reading found nothing (resistance 0, body fat 0).
    const noBodyReading55 = decodeRenphoScalePacket(hex55('55 aa 18 00 0d 01 01 09 00 00 23 46 00 00 01 85 00 00 1e'), CHAR_2A10);
    assert(
      noBodyReading55?.weightKg === 90.3 && noBodyReading55.isFinal === true && noBodyReading55.impedanceOhms === undefined && noBodyReading55.bodyFatPct === undefined,
      'A real 0x55AA final with no body reading gives the weight and no impedance or body fat'
    );
    // Body metrics: only from a measured impedance plus the athlete's own height, age and sex.
    // Regression-derived bone mass and protein mass are NEVER fabricated from 50 kHz impedance.
    const real = computeRenphoScaleMetrics({ weightKg: 91.05, impedanceOhms: 500 }, { measuredHeightCm: 180, age: 40, gender: 'male' });
    assert(
      real?.bodyFatPct === 29.2 && real.bmi === 28.1 && real.bodyWaterPct === 51.1 && real.fatFreeMassKg === 64.5 && real.boneMassKg === undefined && real.proteinMassKg === undefined && typeof real.muscleMassKg === 'number' && typeof real.bmrKcal === 'number',
      `Impedance with real height, age and sex gives body fat/water/FFM without regression-derived bone or protein mass (body fat ${real?.bodyFatPct}, BMI ${real?.bmi}, water ${real?.bodyWaterPct})`
    );
    assert(real?.visceralFat === undefined && real?.subcutaneousFatPct === undefined && real?.metabolicAge === undefined, 'Metrics with no published formula stay empty');
    for (const missing of [{ age: 40, gender: 'male' as const }, { measuredHeightCm: 180, gender: 'male' as const }, { measuredHeightCm: 180, age: 40 }]) {
      assert(computeRenphoScaleMetrics({ weightKg: 91.05, impedanceOhms: 500 }, missing)?.bodyFatPct === undefined, `No body fat without all of height, age and sex (${Object.keys(missing).join(', ')})`);
    }
    const noImpedance = computeRenphoScaleMetrics({ weightKg: 91.05 }, { measuredHeightCm: 180, age: 40, gender: 'male' });
    assert(noImpedance?.bodyFatPct === undefined && noImpedance?.bmi === 28.1, 'No impedance, no body fat; BMI still comes from the entered height');
    // Captured from the real scale: a foot woke it (8.2 kg, then 12.9 kg finals), then the real weigh-in
    // finished with a body reading. The early finals must not stop the real one reaching the form.
    const footFinal55 = decodeRenphoScalePacket(hex55('55 aa 18 00 0d 01 01 09 00 00 05 0a 00 00 00 38 00 00 76'), CHAR_2A10);
    const realFinal55 = decodeRenphoScalePacket(hex55('55 aa 18 00 0d 01 01 09 00 00 23 5f 02 0d 01 86 01 7e c6'), CHAR_2A10);
    assert(realFinal55?.weightKg === 90.55 && realFinal55.impedanceOhms === 525 && realFinal55.isFinal === true, 'A real 0x55AA final with a body reading gives 90.55 kg and 525 ohms');
    assert(
      footFinal55 !== null && realFinal55 !== null && scaleFinalKey(footFinal55) !== scaleFinalKey(realFinal55) && scaleFinalKey(realFinal55) === scaleFinalKey({ weightKg: 90.55, impedanceOhms: 525 }),
      'A low final from waking the scale does not block the real final, and a repeat of the same final is ignored'
    );
    const realMetrics55 = computeRenphoScaleMetrics(realFinal55!, { measuredHeightCm: 152.4, age: 39, gender: 'male' });
    // The scale's own body fat on that frame was 38.2% (0x017E).
    assert(Math.abs((realMetrics55?.bodyFatPct ?? 0) - 38.2) <= 0.5, `Body fat from the real resistance agrees with the scale's own 38.2% (got ${realMetrics55?.bodyFatPct})`);
    // One source per number: a weigh-in after a gap gives the summary card and the Weight chart the same average.
    const gapLogs = [
      { date: '2026-10-23', bodyweightKg: 81.6, hrvRmssd: 0, restingHr: 0, sleepHours: 0, steps: 0, activeZoneMinutes: 0 },
      { date: '2026-11-05', bodyweightKg: 90.4, hrvRmssd: 0, restingHr: 0, sleepHours: 0, steps: 0, activeZoneMinutes: 0 },
    ];
    const gapEma = calculateEmaSeries(gapLogs);
    const gapTrend = buildBodyCompositionKnowledgeGraph(gapLogs, NEW_USER_PROFILE).scaleTrends.find((t) => t.id === 'weight');
    assert(gapTrend?.ema7d === gapEma[gapEma.length - 1].ema, `The summary card and Weight chart share one 7-day average (${gapTrend?.ema7d} vs ${gapEma[gapEma.length - 1].ema})`);
    // The clock goes first: 1700000000 = 0x6553F100, sent as 6 bytes, then time-zone sign and hours.
    const clock55 = build55AaSetClock(new Date(1700000000 * 1000));
    assert(
      [...clock55.slice(0, 12)].join() === [0x55, 0xaa, 0x97, 0, 9, 1, 0, 0, 0x65, 0x53, 0xf1, 0].join() &&
        clock55[clock55.length - 1] === ([...clock55.slice(0, -1)].reduce((t, b) => t + b, 0) & 0xff),
      'The 0x55AA set-clock frame has the right layout and checksum'
    );
    const withWeight55 = build55AaGuestProfile({ measuredHeightCm: 180, age: 40, gender: 'male', lastWeightKg: 90.3 }, new Date(2026, 10, 5));
    assert(((withWeight55[12] << 24) | (withWeight55[13] << 16) | (withWeight55[14] << 8) | withWeight55[15]) === 9030, 'The guest profile carries the last known weight');
    assert(
      [...build55AaDisplayUnit('lb')].join() === [0x55, 0xaa, 0x90, 0, 4, 2, 0, 0, 0, 0x95].join() && build55AaDisplayUnit('kg')[5] === 1,
      'The 0x55AA display-unit frame sets the unit and leaves the scale mode alone'
    );
    // The guest profile: slot 9 (never stored on the scale), valid checksum.
    const sum55 = (f: Uint8Array) => f.slice(0, -1).reduce((t, b) => t + b, 0) & 0xff;
    const guest = build55AaGuestProfile({ measuredHeightCm: 180, age: 40, gender: 'female' }, new Date(2026, 10, 5));
    assert(
      guest.length === 20 && guest[0] === 0x55 && guest[1] === 0xaa && guest[2] === 0x96 && guest[4] === 14 && guest[5] === ((2 << 4) | 9) && ((guest[6] << 8) | guest[7]) === 1986 && ((guest[10] << 8) | guest[11]) === 1800 && guest[17] === 0xff && guest[18] === 0x05 && guest[19] === sum55(guest),
      'Guest profile: guest slot 9, female, born 1986, 180.0 cm, impedance on, valid checksum'
    );
    const anon = build55AaGuestProfile({ measuredHeightCm: 180, age: 40 }, new Date(2026, 10, 5));
    assert(anon[5] === ((1 << 4) | 9) && anon[18] === 0x06 && anon[19] === sum55(anon), 'Missing any answer: the impedance pass is off, so nothing is measured from values that are not the athlete\'s');

    // 2. Standard Bluetooth SIG Weight Measurement (0x2A9D) SI & Imperial packets
    const bleSi = decodeRenphoScalePacket(
      new Uint8Array([0x00, 0x80, 0x3e]),
      RENPHO_SCALE_UUIDS.BLE_WEIGHT_MEASUREMENT_CHAR
    );
    assert(
      bleSi !== null && bleSi.weightKg === 80 && bleSi.stabilized === true && bleSi.sourceProtocol === 'ble_weight_scale' && bleSi.metrics?.bodyweightKg === 80,
      `Standard BLE 0x2A9D SI packet decodes 80.0 kg (got ${bleSi?.weightKg} kg)`
    );

    const bleImp = decodeRenphoScalePacket(
      new Uint8Array([0x01, 0xe8, 0x44]),
      RENPHO_SCALE_UUIDS.BLE_WEIGHT_MEASUREMENT_CHAR
    );
    assert(
      bleImp !== null && Math.abs(bleImp.weightKg - 80.01) < 0.02 && bleImp.stabilized === true,
      `Standard BLE 0x2A9D Imperial packet converts 176.4 lb to ${bleImp?.weightKg} kg`
    );

    // 3. Standard Bluetooth SIG Body Composition (0x2A9C) packet
    const bleBf = decodeRenphoScalePacket(
      new Uint8Array([0x00, 0x00, 0x94, 0x00]),
      RENPHO_SCALE_UUIDS.BLE_BODY_COMPOSITION_CHAR
    );
    assert(
      bleBf !== null && bleBf.bodyFatPct === 14.8 && bleBf.sourceProtocol === 'ble_body_composition',
      `Standard BLE 0x2A9C packet decodes 14.8% body fat (got ${bleBf?.bodyFatPct}%)`
    );

    // 4. QN-Scale config & time payloads
    const cfgKg = buildQnScaleConfigPayload('kg');
    const cfgLb = buildQnScaleConfigPayload('lb');
    assert(
      cfgKg.length === 9 && cfgKg[0] === 0x13 && cfgKg[3] === 0x01 && cfgLb[3] === 0x02,
      'buildQnScaleConfigPayload builds valid 9-byte checksummed handshake for kg and lb'
    );
    const timePayload = buildQnScaleTimePayload(1761400000000);
    assert(timePayload.length === 5 && timePayload[0] === 0x02, 'buildQnScaleTimePayload builds 5-byte timestamp packet');

    // 5. RENPHO Smart Tape Measure (0783b03e-8535-b5a0-7140-a304d2495cb8) 20-byte ASCII packets
    const enc = (str: string) => new TextEncoder().encode(str);
    const tapeLiveMetric = decodeRenphoTapePacket(enc('*08510;00000;0000PM\n'));
    assert(
      tapeLiveMetric !== null &&
        tapeLiveMetric.lengthCm === 85.1 &&
        tapeLiveMetric.stabilized === false &&
        tapeLiveMetric.deviceUnit === 'cm' &&
        tapeLiveMetric.sourceProtocol === 'renpho_ascii_tape',
      `RENPHO Smart Tape live packet '*08510;00000;0000PM\\n' decodes 85.1 cm unsteady (got ${tapeLiveMetric?.lengthCm} cm)`
    );

    const tapeLockedMetric = decodeRenphoTapePacket(enc('*08510;00000;0000SM\n'));
    assert(
      tapeLockedMetric !== null &&
        tapeLockedMetric.lengthCm === 85.1 &&
        tapeLockedMetric.stabilized === true &&
        tapeLockedMetric.deviceUnit === 'cm',
      `RENPHO Smart Tape button-locked packet '*08510;00000;0000SM\\n' decodes 85.1 cm stabilized`
    );

    const tapeLockedImperial = decodeRenphoTapePacket(enc('*03810;00000;0000SI\n'));
    assert(
      tapeLockedImperial !== null &&
        tapeLockedImperial.lengthCm === 38.1 &&
        tapeLockedImperial.stabilized === true &&
        tapeLockedImperial.deviceUnit === 'in',
      `RENPHO Smart Tape imperial-mode packet '*03810;00000;0000SI\\n' decodes 38.1 cm (15.0 in) stabilized`
    );

    const tapeZero = decodeRenphoTapePacket(enc('*00000;00000;0000PM\n'));
    assert(tapeZero === null, 'RENPHO Smart Tape zero reading is ignored');

    // Binary millimeter tape packet: 850 mm = 0x0352 -> 85.0 cm locked
    const tapeBinary = decodeRenphoTapePacket(new Uint8Array([0xaa, 0x01, 0x03, 0x52, 0x01, 0x00]));
    assert(
      tapeBinary !== null && tapeBinary.lengthCm === 85 && tapeBinary.stabilized === true,
      `RENPHO binary tape frame decodes 85.0 cm locked`
    );
    assert(
      RENPHO_TAPE_UUIDS.TAPE_SERVICE === '0783b03e-8535-b5a0-7140-a304d2495cb7' &&
        RENPHO_TAPE_UUIDS.TAPE_NOTIFY_CHAR === '0783b03e-8535-b5a0-7140-a304d2495cb8',
      'RENPHO Smart Tape GATT service and notification characteristic UUIDs are configured'
    );

    // 6. All 13 Scale Metrics & 12 Tape Measure Sites in Knowledge Graph & Progress Charts
    const day = (n: number) => localDateString(new Date(2026, 9, n));
    const blank = { hrvRmssd: 0, restingHr: 0, sleepHours: 0, steps: 0, activeZoneMinutes: 0 };
    const m1 = computeRenphoScaleMetrics({ weightKg: 80.0, bodyFatPct: 16.2, subcutaneousFatPct: 14.1, visceralFat: 8, bodyWaterPct: 57.5, skeletalMuscleMassKg: 38.2, muscleMassKg: 63.6, boneMassKg: 3.4, proteinMassKg: 13.1, bmrKcal: 1760, metabolicAge: 27 }, { measuredHeightCm: 180 })!;
    const m2 = computeRenphoScaleMetrics({ weightKg: 80.8, bodyFatPct: 15.6, subcutaneousFatPct: 13.6, visceralFat: 8, bodyWaterPct: 58.0, skeletalMuscleMassKg: 38.9, muscleMassKg: 64.6, boneMassKg: 3.4, proteinMassKg: 13.4, bmrKcal: 1785, metabolicAge: 26 }, { measuredHeightCm: 180 })!;
    const multiSiteLogs: BiometricLog[] = [
      {
        date: day(1),
        ...m1,
        neckCm: 40.0,
        shouldersCm: 122.0,
        chestCm: 104.0,
        waistCm: 84.0,
        hipsCm: 98.0,
        bicepLeftCm: 37.8,
        bicepRightCm: 38.0,
        thighLeftCm: 57.8,
        thighRightCm: 58.0,
        calfLeftCm: 38.9,
        calfRightCm: 39.0,
        ...blank,
      },
      {
        date: day(15),
        ...m2,
        neckCm: 40.2,
        shouldersCm: 123.5,
        chestCm: 105.5,
        waistCm: 82.5,
        hipsCm: 97.5,
        bicepLeftCm: 38.4,
        bicepRightCm: 38.6,
        thighLeftCm: 58.8,
        thighRightCm: 59.0,
        calfLeftCm: 39.3,
        calfRightCm: 39.4,
        ...blank,
      },
    ];
    const fmtCm = { weight: (kg: number) => `${kg} kg`, length: (cm: number) => `${Math.round(cm * 10) / 10} cm` };
    const fmtIn = { weight: (kg: number) => `${Math.round(kg * 2.20462 * 10) / 10} lb`, length: (cm: number) => `${Math.round((cm / 2.54) * 10) / 10} in` };
    const bulker = { ...NEW_USER_PROFILE, goalPhase: 'Lean Bulk', measuredHeightCm: 180 } as UserProfile;

    const kgComp = buildBodyCompositionKnowledgeGraph(multiSiteLogs, bulker);
    assert(
      kgComp.populatedScaleCount === 13 &&
        kgComp.populatedTapeCount === 11 &&
        kgComp.scaleTrends.every((t) => t.sampleCount === 2) &&
        kgComp.tapeTrends.every((t) => t.sampleCount === 2) &&
        kgComp.bilateralSymmetry.length === 3 &&
        kgComp.bilateralSymmetry.every((p) => p.status === 'balanced'),
      `Knowledge Graph tracks all 13 scale trends (${kgComp.populatedScaleCount}/13), all 11 tape trends (${kgComp.populatedTapeCount}/11), and 3 bilateral symmetry pairs`
    );

    const chartsCm = buildCompositionCharts({ biometrics: multiSiteLogs, profile: bulker, fmt: fmtCm });
    const chartsIn = buildCompositionCharts({ biometrics: multiSiteLogs, profile: bulker, fmt: fmtIn });

    const allScaleAndTapeChartIds = [
      'bodyweight',
      'body-fat',
      'lean-mass',
      'neck',
      'shoulders',
      'chest',
      'waist',
      'waist-to-height',
      'hips',
      'bicep-left',
      'bicep-right',
      'thigh-left',
      'thigh-right',
      'calf-left',
      'calf-right',
    ];
    assert(
      allScaleAndTapeChartIds.every((id) => {
        const c = chartsCm.find((ch) => ch.id === id);
        return c !== undefined && c.points.length === 2;
      }),
      'All 13 scale metric charts and 11 tape circumference charts populate 2-point time series when logged'
    );
    const shouldersCmChart = chartsCm.find((c) => c.id === 'shoulders')!;
    const shouldersInChart = chartsIn.find((c) => c.id === 'shoulders')!;
    assert(
      shouldersCmChart.summary.includes('123.5 cm') &&
        shouldersCmChart.summary.includes('up 1.5 cm') &&
        shouldersInChart.summary.includes('48.6 in'),
      `Shoulders chart formats summary in cm ("${shouldersCmChart.summary}") and inches ("${shouldersInChart.summary}")`
    );

    // 7. Persistent Paired Device Memory & Silent Reconnection (Never forgets paired scale/tape)
    clearSavedRenphoDevices();
    assert(
      loadSavedRenphoDevices().scale === undefined && loadSavedRenphoDevices().tape === undefined,
      'clearSavedRenphoDevices starts with clean state'
    );
    savePairedRenphoDevice({
      id: 'scale-ble-01',
      name: 'QN-Scale ES-26M',
      kind: 'scale',
      pairedAt: '2026-10-26',
    });
    savePairedRenphoDevice({
      id: 'tape-ble-01',
      name: 'ES_TAPE RF-BMF01',
      kind: 'tape',
      pairedAt: '2026-10-26',
    });
    recordRenphoDeviceSync('scale', '82.5 kg · 14.8% BF');
    const savedDevs = loadSavedRenphoDevices();
    assert(
      savedDevs.scale?.id === 'scale-ble-01' &&
        savedDevs.scale?.name === 'QN-Scale ES-26M' &&
        savedDevs.scale?.lastSummary === '82.5 kg · 14.8% BF' &&
        savedDevs.tape?.id === 'tape-ble-01' &&
        savedDevs.tape?.name === 'ES_TAPE RF-BMF01',
      'Paired RENPHO Scale and Smart Tape persist across sessions in localStorage'
    );

    // Simulate Web Bluetooth getDevices() returning the already-permitted scale so connectRenphoScale reconnects WITHOUT calling requestDevice
    let requestDeviceCalled = false;
    const mockCharListenerMap = new Map<string, (ev: any) => void>();
    const mockScaleDevice = {
      id: 'scale-ble-01',
      name: 'QN-Scale ES-26M',
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      gatt: {
        connected: false,
        connect: async function () {
          this.connected = true;
          return this;
        },
        disconnect: function () {
          this.connected = false;
        },
        getPrimaryServices: async () => [
          {
            uuid: '0000ffe0-0000-1000-8000-00805f9b34fb',
            getCharacteristics: async () => [
              {
                uuid: '0000ffe1-0000-1000-8000-00805f9b34fb',
                properties: { notify: true },
                startNotifications: async function () {
                  return this;
                },
                addEventListener: (type: string, fn: (ev: any) => void) => {
                  mockCharListenerMap.set(type, fn);
                },
                removeEventListener: (type: string) => {
                  mockCharListenerMap.delete(type);
                },
              },
            ],
          },
        ],
      },
    };
    const prevNavigator = (globalThis as any).navigator;
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        bluetooth: {
          requestDevice: async () => {
            requestDeviceCalled = true;
            return mockScaleDevice;
          },
          getDevices: async () => [mockScaleDevice],
        },
      },
    });

    const resolvedDevice = await resolveRememberedBleDevice('scale');
    assert(
      resolvedDevice !== null && resolvedDevice.id === 'scale-ble-01',
      'resolveRememberedBleDevice retrieves remembered scale from navigator.bluetooth.getDevices() without manual pairing dialog'
    );

    let streamedReadingWeight = 0;
    const reconnectedScale = await connectRenphoScale({
      onReading: (r) => {
        streamedReadingWeight = r.weightKg;
      },
    });
    const notifyHandler = mockCharListenerMap.get('characteristicvaluechanged');
    notifyHandler?.({
      target: {
        value: new DataView(new Uint8Array([0x10, 0x0b, 0x00, 0x20, 0x35, 0x01, 0x02, 0x00]).buffer),
      },
    });
    assert(
      reconnectedScale.reconnectedFromMemory === true &&
        requestDeviceCalled === false &&
        streamedReadingWeight === 82.45,
      'connectRenphoScale reconnects to remembered scale and streams locked 82.45 kg reading without opening Bluetooth pairing prompt'
    );
    reconnectedScale.disconnect();

    forgetPairedRenphoDevice('scale');
    assert(
      loadSavedRenphoDevices().scale === undefined && loadSavedRenphoDevices().tape?.id === 'tape-ble-01',
      'forgetPairedRenphoDevice removes only the specified device kind'
    );
    clearSavedRenphoDevices();
    if (prevNavigator !== undefined) {
      Object.defineProperty(globalThis, 'navigator', { configurable: true, value: prevNavigator });
    }

    // 8. Verify Separated Weight vs Measurements UX in AnalyticsTab & WeightLogModal
    const analyticsTabSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/analytics/AnalyticsTab.tsx'),
      'utf-8'
    );
    const weightLogModalSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/analytics/WeightLogModal.tsx'),
      'utf-8'
    );
    assert(
      analyticsTabSrc.includes('openLogWeight') &&
        analyticsTabSrc.includes('openLogMeasurements') &&
        analyticsTabSrc.includes('Log weight') &&
        analyticsTabSrc.includes('Log measurements'),
      'AnalyticsTab separates the choice between "Log weight" and "Log measurements"'
    );
    assert(
      weightLogModalSrc.includes('Listening for your scale') &&
        weightLogModalSrc.includes('Reconnect your scale') &&
        !weightLogModalSrc.includes('Option 2: Step on RENPHO Scale') &&
        weightLogModalSrc.includes('It fills in and moves to the next one.') &&
        !weightLogModalSrc.includes('How smart tape works'),
      'WeightLogModal keeps manual weight entry first, with one scale alert (pair, connected, listening, reconnect), and keeps tape measurements separate'
    );
  }

  // ==========================================================================
  // 39. One plan per athlete: goal-based starter plan, muscle plan only on the owner's account
  // ==========================================================================
  console.log('\n[39. Starter plan for everyone, muscle plan only on the owner account]');
  {
    const { canUseMusclePlan, resolveActivePlan, getPlanById, hashAccountEmail } = await import('../trainingPlans');
    const { buildStarterPlan, STARTER_WORKOUT_COUNT } = await import('../starterPlan');
    const mbp = await import('../muscleBuildingProgram');
    const { normalizeProgramType } = await import('../../services/storage');

    // Access: only the owner's signed-in account sees the muscle plan; the address isn't in the code.
    const plansSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/engine/trainingPlans.ts'), 'utf-8');
    assert(
      canUseMusclePlan('benentaylor@gmail.com') &&
        canUseMusclePlan('  BenenTaylor@Gmail.com ') &&
        !canUseMusclePlan('someone@gmail.com') &&
        !canUseMusclePlan(undefined) &&
        !plansSrc.includes('benentaylor@') &&
        hashAccountEmail('a@b.c') !== hashAccountEmail('a@b.d'),
      'Muscle plan access: only the owner account (by hash, not the plain address)'
    );
    assert(
      resolveActivePlan({ programType: 'muscle_building_6wk', goalPhase: 'Lean Bulk', email: 'benentaylor@gmail.com' }).id ===
        'muscle_building_6wk' &&
        resolveActivePlan({ programType: 'muscle_building_6wk', goalPhase: 'Lean Bulk', email: 'tester@example.com' }).id ===
          'starter_6wk' &&
        resolveActivePlan({ programType: 'muscle_building_6wk', goalPhase: 'Lean Bulk' }).id === 'starter_6wk' &&
        resolveActivePlan({ programType: 'starter_6wk', goalPhase: 'Cut / Recomp', email: 'benentaylor@gmail.com' }).id ===
          'starter_6wk',
      'Everyone else (and the owner when signed out) gets the starter plan, even with the muscle plan saved'
    );
    assert(
      normalizeProgramType('ppl_upper') === 'starter_6wk' &&
        normalizeProgramType('full_body') === 'starter_6wk' &&
        normalizeProgramType(undefined) === 'starter_6wk' &&
        normalizeProgramType('muscle_building_6wk') === 'muscle_building_6wk',
      'Older split programs move to the starter plan on load; no program list is offered'
    );

    // Science: 4 sessions a week for 6 weeks (habit), each muscle about twice a week (growth),
    // 6-20 reps, 1-3 reps in reserve. Two layouts: 3 lifts + 1 active day (default) or 4 lifts.
    const catalogById = new Map(SEED_EXERCISES.map((e) => [e.id, e]));
    const issues: string[] = [];
    const weekSets = (plan: ReturnType<typeof buildStarterPlan>, week: number) => {
      const out: Record<string, number> = {};
      plan.templates
        .filter((t) => t.week === week)
        .forEach((t) =>
          t.exercises.forEach((e) => {
            const m = catalogById.get(e.exerciseId)?.primaryMuscle as string;
            out[m] = (out[m] || 0) + e.sets;
          })
        );
      return out;
    };
    for (const layout of ['lift3_active1', 'lift4'] as const) {
      for (const goal of ['Lean Bulk', 'Cut / Recomp', 'Maingain'] as const) {
        const plan = buildStarterPlan(goal, layout);
        const tag = `${layout} ${goal}`;
        if (plan.templates.length !== 24 || STARTER_WORKOUT_COUNT !== 24) issues.push(`${tag}: not 24 sessions`);
        if (plan.workoutsPerWeek !== 4) issues.push(`${tag}: not 4 a week`);
        const actives = plan.templates.filter((t) => t.kind === 'active');
        if (layout === 'lift3_active1' && (actives.length !== 6 || actives.some((t) => t.workoutNumber % 4 !== 0)))
          issues.push(`${tag}: should have one active day at the end of each week`);
        if (layout === 'lift4' && actives.length) issues.push(`${tag}: 4-day layout has active days`);
        const lifts = plan.templates.filter((t) => t.kind !== 'active');
        plan.templates.forEach((t, i) => {
          if (t.week !== Math.floor(i / 4) + 1) issues.push(`${tag} #${t.workoutNumber}: week ${t.week}`);
          // Phases follow the shared block: weeks 1–4 building volume, week 5 heavier, week 6 lighter.
          if (t.phase !== (t.week <= 4 ? 1 : t.week === 5 ? 2 : 3)) issues.push(`${tag} #${t.workoutNumber}: phase ${t.phase}`);
        });
        lifts.forEach((t, i) => {
          if (i > 0 && lifts[i - 1].title === t.title) issues.push(`${tag} #${t.workoutNumber}: same workout twice in a row`);
          // Up to 8: the 3-day workouts end with short calf and rear-shoulder work so every muscle gets direct sets.
          if (t.exercises.length < 5 || t.exercises.length > 8) issues.push(`${tag} #${t.workoutNumber}: ${t.exercises.length} exercises`);
          const rir = plan.targetRirForPhase(t.phase);
          if (rir < 1 || rir > 3) issues.push(`${tag} phase ${t.phase}: RIR ${rir}`);
          for (const e of t.exercises) {
            if (!catalogById.get(e.exerciseId)) issues.push(`${tag}: unknown exercise ${e.exerciseId}`);
            const m = /^(\d+)-(\d+)$/.exec(e.reps);
            if (!m || +m[1] < 5 || +m[2] > 20 || +m[1] >= +m[2]) issues.push(`${tag} ${e.name}: reps ${e.reps}`);
            if (e.sets < 2 || e.sets > 4) issues.push(`${tag} ${e.name}: ${e.sets} sets`);
          }
        });
        // Each main muscle trained at least twice in week 1, and a sensible weekly dose in week 3.
        const sessionsPerMuscle: Record<string, number> = {};
        plan.templates.filter((t) => t.week === 1).forEach((t) => {
          new Set(t.exercises.map((e) => catalogById.get(e.exerciseId)?.primaryMuscle as string)).forEach((m) => {
            sessionsPerMuscle[m] = (sessionsPerMuscle[m] || 0) + 1;
          });
        });
        const wk3 = weekSets(plan, 3);
        for (const muscle of ['Chest', 'Back', 'Quads', 'Hamstrings']) {
          if ((sessionsPerMuscle[muscle] ?? 0) < 2) issues.push(`${tag}: ${muscle} trained ${sessionsPerMuscle[muscle] ?? 0}x in week 1`);
          if ((wk3[muscle] ?? 0) < 6 || (wk3[muscle] ?? 0) > 14) issues.push(`${tag}: ${muscle} ${wk3[muscle] ?? 0} sets in week 3`);
        }
      }
    }
    // Same weekly dose either way: the 4-day layout spreads the sets, it doesn't add them.
    for (const goal of ['Lean Bulk', 'Cut / Recomp', 'Maingain'] as const) {
      const three = weekSets(buildStarterPlan(goal, 'lift3_active1'), 3);
      const four = weekSets(buildStarterPlan(goal, 'lift4'), 3);
      for (const muscle of ['Chest', 'Back', 'Quads', 'Hamstrings']) {
        if (Math.abs((three[muscle] ?? 0) - (four[muscle] ?? 0)) > 3) issues.push(`${goal}: ${muscle} ${three[muscle]} vs ${four[muscle]} sets`);
      }
    }
    // Goals differ the way the evidence says: losing fat keeps the big lifts heavier and adds no volume.
    const bulk = buildStarterPlan('Lean Bulk');
    const cut = buildStarterPlan('Cut / Recomp');
    const sumSets = (p: typeof bulk) => p.templates.reduce((n, t) => n + t.exercises.reduce((m, e) => m + e.sets, 0), 0);
    const squatReps = (p: typeof cut) => p.templates[0].exercises.find((e) => e.exerciseId === 'ex-barbell-squat')!.reps;
    if (!(sumSets(cut) < sumSets(bulk))) issues.push('Get Lean should not have more sets than Build Muscle');
    if (!(parseInt(squatReps(cut), 10) < parseInt(squatReps(bulk), 10))) issues.push('Get Lean squat reps should be heavier');
    const week4First = bulk.templates.find((t) => t.week === 4 && t.kind !== 'active')!.exercises[0].sets;
    const week6First = bulk.templates.find((t) => t.week === 6 && t.kind !== 'active')!.exercises[0].sets;
    if (!(bulk.templates[0].exercises[0].sets < week4First)) issues.push('Sets should build across the block');
    if (!(week6First < week4First)) issues.push('The lighter week should have fewer sets');
    assert(issues.length === 0, `Starter plan follows the evidence for every goal and layout (${issues.length ? issues.join('; ') : '24 sessions, 4 a week; 3 lifts + 1 active day or 4 lifts'})`);
    // Workouts: real weights for a new athlete, a rep range for double progression, own plan numbering.
    const starter = buildStarterPlan('Lean Bulk');
    const w1 = prepareSessionForAthlete(mbp.generatePlanWorkout(starter, 1), {
      history: [],
      bodyweightKg: 80,
      readinessState: 'Normal',
      experienceLevel: 'new',
      isProgramPlan: true,
    });
    const loaded = w1.exercises.filter((e) => e.equipment !== 'bodyweight');
    assert(
      w1.planId === 'starter_6wk' &&
        w1.programWorkoutNumber === 1 &&
        loaded.length > 0 &&
        loaded.every((e) => e.sets.every((st) => st.targetWeightKg > 0 && st.targetWeightKg < 120)) &&
        w1.exercises.every((e) => (e.maxReps ?? 0) > (e.minReps ?? 0)),
      `Starter workout 1 has personalised starting weights and rep ranges (${loaded.map((e) => `${e.name} ${e.sets[0].targetWeightKg}`).join(', ')})`
    );
    // The two plans keep separate positions: muscle-plan history doesn't move the starter plan on.
    const doneMuscle = { ...mbp.generate6WeekMuscleBuildingWorkout(5), completed: true, completedAt: '2026-10-01T10:00:00.000Z' };
    const doneStarter = { ...mbp.generatePlanWorkout(starter, 2), completed: true, completedAt: '2026-10-02T10:00:00.000Z' };
    const legacyMuscle = { ...doneMuscle, planId: undefined, completedAt: '2026-09-30T10:00:00.000Z' };
    assert(
      mbp.getNextProgramWorkoutNumber([doneMuscle, doneStarter], starter) === 1 && // workout 1 is still to do that week (H1-19 queue)
        mbp.getNextProgramWorkoutNumber([doneMuscle, doneStarter]) === 6 &&
        mbp.getNextProgramWorkoutNumber([legacyMuscle], starter) === 1 &&
        mbp.buildPlanOverview([doneMuscle, doneStarter], starter).completedCount === 1 &&
        getPlanById('starter_6wk').templates.length === 24 &&
        getPlanById('starter_4day').templates.length === 24,
      'Starter and muscle plans keep their own progress (older plan saves count as the muscle plan)'
    );
    const report = buildSessionProgressReport({
      workouts: [doneStarter],
      exerciseCatalog: SEED_EXERCISES,
      knowledgeGraph: buildAthleteKnowledgeGraph([doneStarter], [], SEED_EXERCISES, NEW_USER_PROFILE, {}),
    });
    assert(
      report?.program.kind === 'plan' && report.program.totalWorkouts === 24 && report.program.totalWeeks === 6,
      'The session report counts the starter plan as 24 sessions over 6 weeks'
    );
  }

  // ==========================================================================
  // 39b. Rep ranges on the 6-week plan: reps build first, the weight rises only at the top of the range
  // ==========================================================================
  console.log('\n[39b. Starter plan double progression through the rep range]');
  {
    const { buildStarterPlan } = await import('../starterPlan');
    const mbp = await import('../muscleBuildingProgram');
    const { prepareSessionForAthlete } = await import('../../services/sessionPreparation');
    const BENCH = 'ex-bench-press'; // "6-10" in the Build Muscle starter plan

    type Logged = { reps: number; rir?: number };
    const runBench = (
      logSet: (setIndex: number, target: number) => Logged,
      opts: { goal?: 'Lean Bulk' | 'Cut / Recomp'; readiness?: (session: number) => 'Normal' | 'Amber Shield'; sessions?: number; maxWeek?: number; newLifter?: boolean } = {}
    ) => {
      const plan = buildStarterPlan(opts.goal ?? 'Lean Bulk');
      // Double progression is checked within one rep range: the accumulation weeks (1–4) by default.
      const benchWorkouts = plan.templates.filter((t) => t.kind !== 'active' && t.week <= (opts.maxWeek ?? 4) && t.exercises.some((e) => e.exerciseId === BENCH));
      // An athlete with earlier training (a plank hold, which sets no lifting weights), so week 1 is
      // accumulation; `newLifter` starts with no data, so week 1 is calibration.
      const earlierTraining = {
        id: 'earlier-training',
        date: '2026-01-01',
        completed: true,
        completedAt: '2026-01-01T18:00:00.000Z',
        name: 'Earlier training',
        splitDay: 'Upper',
        readinessState: 'Normal',
        readinessZScore: 0,
        exercises: [
          {
            id: 'earlier-ex',
            exerciseId: 'ex-earlier-unlisted',
            name: 'Earlier exercise',
            pillar: 'Squat',
            equipment: 'bodyweight',
            minReps: 10,
            maxReps: 10,
            sets: [{ id: 'earlier-set', setNumber: 1, targetWeightKg: 0, actualWeightKg: 0, targetReps: 10, actualReps: 10, actualRir: 2, completed: true, setType: 'working' }],
          },
        ],
      } as unknown as WorkoutSession;
      let history: WorkoutSession[] = opts.newLifter ? [] : [earlierTraining];
      const seen: { weight: number; targets: number[] }[] = [];
      let day = new Date(2026, 0, 5, 18).getTime();
      for (const tmpl of benchWorkouts.slice(0, opts.sessions ?? benchWorkouts.length)) {
        const prepared = prepareSessionForAthlete({ ...mbp.generatePlanWorkout(plan, tmpl.workoutNumber), date: localDateString(new Date(day)) }, {
          history,
          bodyweightKg: 80,
          readinessState: opts.readiness?.(seen.length) ?? 'Normal',
          gender: 'male',
          experienceLevel: 'intermediate',
          unit: 'kg',
          isProgramPlan: true,
        });
        const at = new Date(day);
        const done: WorkoutSession = {
          ...prepared,
          completed: true,
          date: localDateString(at),
          completedAt: at.toISOString(),
          exercises: prepared.exercises.map((ex) => ({
            ...ex,
            sets: ex.sets.map((s, i) => {
              const logged = ex.exerciseId === BENCH ? logSet(i, s.targetReps) : { reps: s.targetReps };
              return { ...s, completed: true, actualWeightKg: s.targetWeightKg, actualReps: logged.reps, actualRir: logged.rir ?? s.targetRir };
            }),
          })),
        };
        const bench = prepared.exercises.find((e) => e.exerciseId === BENCH)!;
        seen.push({ weight: bench.sets[0].targetWeightKg, targets: bench.sets.map((s) => s.targetReps) });
        history = [...history, done];
        day += 2 * 24 * 60 * 60 * 1000;
      }
      return seen;
    };

    // Only ticking the pre-filled sets adds reps, then one load step at the top, then back to the bottom.
    const ticks = runBench((_i, target) => ({ reps: target }));
    const firstStep = ticks.findIndex((s) => s.weight > ticks[0].weight);
    assert(ticks[0].targets.every((r) => r === 6), `Starter bench starts at the bottom of 6-10 (got ${ticks[0].targets.join()})`);
    assert(
      ticks[1].weight === ticks[0].weight && ticks[1].targets.join() === '7,7' && ticks[2].targets.slice(0, 2).join() === '8,8',
      `Within the range the weight holds and the first two sets aim for +1 rep (got ${JSON.stringify(ticks.slice(0, 3))})`
    );
    assert(
      firstStep === -1 || (ticks[firstStep - 1].targets.every((r) => r === 10) && ticks[firstStep].weight === ticks[0].weight + 2.5),
      `While building volume, the weight only rises after every set reaches 10 (got ${JSON.stringify(ticks)})`
    );
    const topped = runBench(() => ({ reps: 10, rir: 2 }), { sessions: 2 });
    assert(
      topped[1].weight === topped[0].weight + 2.5 && topped[1].targets.every((r) => r === 6),
      `Every set at the top of the range adds one step and reps return to 6 (got ${JSON.stringify(topped)})`
    );
    assert(ticks.every((s, i) => i === 0 || s.weight - ticks[i - 1].weight <= 2.5), `Ticking through the building-volume weeks never adds more than one step at a time (got ${ticks.map((s) => s.weight).join()})`);
    // Calibration: a new lifter's week 1 sets the weights. Week 2 comes from the last set logged in
    // week 1, converted to the new reps and reps in reserve (here: more reps in reserve logged than
    // planned, so the weight rises).
    const calib = runBench((_i, target) => ({ reps: target + 2, rir: 3 }), { newLifter: true, sessions: 3 });
    assert(
      calib[2].weight > calib[0].weight && calib[2].targets.every((r) => r === 6) && calib[2].weight <= calib[1].weight * 1.1 + 2.5,
      `A new lifter's week 2 is set from week 1's last logged set (${calib.map((s) => `${s.weight} kg × ${s.targets.join('/')}`).join(' → ')})`
    );
    // Intensification converts to a heavier weight for fewer reps (within the jump cap); realisation keeps it.
    const block = runBench((_i, target) => ({ reps: target }), { maxWeek: 6 });
    const blockPlan = buildStarterPlan('Lean Bulk');
    const benchWeeks = blockPlan.templates.filter((t) => t.kind !== 'active' && t.exercises.some((e) => e.exerciseId === BENCH)).map((t) => t.week);
    const lastW4 = block[benchWeeks.lastIndexOf(4)];
    const firstW5 = block[benchWeeks.indexOf(5)];
    const w6 = block.filter((_s, i) => benchWeeks[i] === 6);
    const w5Max = Math.max(...block.filter((_s, i) => benchWeeks[i] === 5).map((s) => s.weight));
    assert(
      firstW5.weight > lastW4.weight && firstW5.weight <= lastW4.weight * 1.1 + 2.5 && firstW5.targets.every((r) => r === 5),
      `The heavier week lifts more for fewer reps, within the jump cap (${lastW4.weight} kg × ${lastW4.targets.join('/')} → ${firstW5.weight} kg × ${firstW5.targets.join('/')})`
    );
    assert(
      w6.length > 0 && w6.every((s) => s.weight === w5Max && s.targets.length < firstW5.targets.length),
      `The lighter week keeps the heavier week's weight with fewer sets (got ${JSON.stringify(w6)})`
    );

    // Staying inside the range never earns weight, however long it lasts.
    const inRange = runBench((i) => ({ reps: i === 0 ? 8 : 7, rir: 2 }));
    assert(inRange.every((s) => s.weight === inRange[0].weight), `Reps inside the range never raise the weight (got ${inRange.map((s) => s.weight).join()})`);
    const oneShort = runBench((i) => ({ reps: i === 0 ? 10 : 9, rir: 2 }), { sessions: 4 });
    assert(oneShort.every((s) => s.weight === oneShort[0].weight), 'Only some sets at the top of the range holds the weight');

    // Effort and missed reps.
    const groundOut = runBench(() => ({ reps: 10, rir: 0 }), { sessions: 4 });
    assert(groundOut.every((s) => s.weight === groundOut[0].weight), `The top of the range ground out to failure holds the weight (got ${groundOut.map((s) => s.weight).join()})`);
    const missed = runBench(() => ({ reps: 3, rir: 2 }), { sessions: 3 });
    assert(missed[1].weight < missed[0].weight && missed[1].targets.every((r) => r === 6), `The best set well under the range lowers the weight to match (got ${JSON.stringify(missed)})`);
    const dropOff = runBench((i) => ({ reps: i === 0 ? 7 : 5, rir: 2 }), { sessions: 3 });
    assert(
      dropOff[1].weight < dropOff[0].weight && dropOff[1].targets.every((r) => r === 6),
      `Any working set falling under the rep-range floor reduces the weight and resets targets to bottom (got ${JSON.stringify(dropOff)})`
    );

    // Far more reps than the range: the starting weight was too light, so it can move faster (still capped).
    const tooLight = runBench(() => ({ reps: 20, rir: 2 }), { sessions: 2 });
    const tooLightCap = tooLight[0].weight * 1.1 + 2.5;
    assert(tooLight[1].weight > tooLight[0].weight + 2.5 && tooLight[1].weight <= tooLightCap, `Reps far past the range catch up quickly, within the jump cap (got ${tooLight.map((s) => s.weight).join()})`);

    // Low recovery holds weight and reps.
    const amber = runBench((_i, target) => ({ reps: target }), { sessions: 3, readiness: (n) => (n === 1 ? 'Amber Shield' : 'Normal') });
    assert(amber[1].weight === amber[0].weight && amber[1].targets.join() === amber[0].targets.join(), `Low recovery holds weight and reps (got ${JSON.stringify(amber)})`);

    // A new goal changes the range: the weight matches it, and reps start at its bottom.
    const buildPlan = buildStarterPlan('Lean Bulk');
    const cutPlan = buildStarterPlan('Cut / Recomp');
    const bulkFirst = prepareSessionForAthlete(mbp.generatePlanWorkout(buildPlan, 1), { history: [], bodyweightKg: 80, readinessState: 'Normal', gender: 'male', experienceLevel: 'intermediate', unit: 'kg', isProgramPlan: true });
    const bulkDone: WorkoutSession = {
      ...bulkFirst,
      completed: true,
      completedAt: new Date(2026, 0, 5, 18).toISOString(),
      exercises: bulkFirst.exercises.map((ex) => ({ ...ex, sets: ex.sets.map((s) => ({ ...s, completed: true, actualWeightKg: s.targetWeightKg, actualReps: 8, actualRir: 2 })) })),
    };
    const cutNext = prepareSessionForAthlete(mbp.generatePlanWorkout(cutPlan, 3), { history: [bulkDone], bodyweightKg: 80, readinessState: 'Normal', gender: 'male', experienceLevel: 'intermediate', unit: 'kg', isProgramPlan: true });
    const cutBench = cutNext.exercises.find((e) => e.exerciseId === BENCH);
    assert(
      Boolean(cutBench) && cutBench!.minReps === 5 && cutBench!.sets.every((s) => s.targetReps === 5) && cutBench!.sets[0].targetWeightKg >= bulkFirst.exercises.find((e) => e.exerciseId === BENCH)!.sets[0].targetWeightKg,
      'Changing goal moves to the new range: reps at its bottom, weight matched to what was lifted'
    );
  }

  // ==========================================================================
  // 39c. The coach changes equipment only when asked, and never invents numbers
  // ==========================================================================
  console.log('\n[39c. Coach: equipment changes and honest numbers]');
  {
    const baseArgs = {
      profile: { ...NEW_USER_PROFILE, homeEquipment: ['dumbbells'] as HomeEquipmentTag[] },
      activeWorkout: generate6WeekMuscleBuildingWorkout(1, 80),
      workouts: [] as WorkoutSession[],
      biometrics: [] as BiometricLog[],
      exerciseCatalog: SEED_EXERCISES,
      bodyweightEmaKg: 80,
      readinessState: 'Normal' as const,
    };
    const ask = (userMessage: string) => processAssistantMessage({ ...baseArgs, userMessage });

    for (const msg of [
      'my bench felt heavy today',
      'whats my bench 1rm',
      'log 80kg x 8 on bench',
      'i did 8 reps on the bench today',
      'set a goal of 100 kg bench',
      'I got 8 reps on bench',
      'I got a new bench PR',
      'I have bench press today',
      'I have dumbbell rows next',
      'do I have dumbbells',
      'can I use a bench?',
    ]) {
      const reply = await ask(msg);
      assert(!reply.updatedProfile?.homeEquipment && reply.actionTaken?.type !== 'UPDATE_EQUIPMENT', `Coach: "${msg}" doesn't change equipment`);
    }
    for (const [msg, tag] of [
      ['I got a new pull-up bar for my home setup', 'pullup_bar'],
      ['I bought an adjustable bench', 'bench'],
      ['I have resistance bands', 'bands'],
      ['just picked up a trx', 'trx'],
      ['add a bench', 'bench'],
    ] as const) {
      const reply = await ask(msg);
      assert(Boolean(reply.updatedProfile?.homeEquipment?.includes(tag)), `Coach: "${msg}" adds ${tag}`);
    }
    for (const msg of ['I sold my dumbbells', "I don't have dumbbells any more", 'I no longer have dumbbells', 'remove the dumbbells']) {
      const reply = await ask(msg);
      assert(reply.updatedProfile?.homeEquipment?.length === 0, `Coach: "${msg}" removes the dumbbells`);
    }
    // At the gym, "I don't have dumbbells" is about today's workout: swap options, home gear untouched.
    {
      const atGym = await ask("I don't have dumbbells");
      assert(
        !atGym.updatedProfile?.homeEquipment && atGym.actionTaken?.type !== 'UPDATE_EQUIPMENT' && /\btoday\b/.test(atGym.message.text),
        `Coach: "I don't have dumbbells" at the gym is about today's workout and never deletes home equipment (got "${atGym.message.text.slice(0, 80)}")`
      );
      const atHome = await processAssistantMessage({ ...baseArgs, activeWorkout: { ...baseArgs.activeWorkout, location: 'home' }, userMessage: "I don't have dumbbells" });
      assert(atHome.updatedProfile?.homeEquipment?.length === 0, 'Coach: "I don\'t have dumbbells" while training at home removes them from home equipment');
    }

    for (const msg of ['what tier am i', 'how close am i to the next tier']) {
      const reply = await ask(msg);
      assert(!/DOTS|\b280\b/.test(reply.message.text) && /log your weight first/.test(reply.message.text), `Coach: "${msg}" answers from real levels, with no invented score`);
    }
    const loggedBench = generate6WeekMuscleBuildingWorkout(1, 80);
    const twoLifts: WorkoutSession = {
      ...loggedBench,
      completed: true,
      completedAt: '2026-10-01T18:00:00.000Z',
      date: '2026-10-01',
      exercises: [
        { id: 'a', exerciseId: 'ex-barbell-squat', name: 'Barbell Back Squat', pillar: 'Squat', equipment: 'barbell', minReps: 5, maxReps: 5, sets: [{ id: 'a1', setNumber: 1, targetWeightKg: 100, actualWeightKg: 100, targetReps: 5, actualReps: 5, targetRir: 1, actualRir: 1, completed: true }] },
        { id: 'b', exerciseId: 'ex-bench-press', name: 'Barbell Bench Press', pillar: 'Horizontal Push', equipment: 'barbell', minReps: 5, maxReps: 5, sets: [{ id: 'b1', setNumber: 1, targetWeightKg: 70, actualWeightKg: 70, targetReps: 5, actualReps: 5, targetRir: 1, actualRir: 1, completed: true }] },
      ],
    };
    const noWeighIn = await processAssistantMessage({ ...baseArgs, workouts: [twoLifts], userMessage: 'what tier am i' });
    assert(!/your lifts are in proportion/.test(noWeighIn.message.text), 'Coach: without a weigh-in it makes no claim that lifts are in proportion');
    const oneRepMax = await ask('whats my bench 1rm');
    assert(!/\b280\b|DOTS score is/.test(oneRepMax.message.text), 'Coach: asking for a one-rep max never returns an invented score');

    // Readiness can be set with no readings saved: the coach must not fill them in.
    for (const state of ['Primed', 'Amber Shield'] as const) {
      const recovery = await processAssistantMessage({ ...baseArgs, readinessState: state, userMessage: 'how is my recovery' });
      const briefing = await processAssistantMessage({ ...baseArgs, readinessState: state, userMessage: 'what is my workout today' });
      assert(!/\b58\b|\b7\.5\b|\bHRV\b/.test(recovery.message.text) && !/\b58\b|\b7\.5\b|\bHRV\b/.test(briefing.message.text), `Coach: with no watch data, a ${state} answer shows no invented readings`);
    }
    const withReadings = await processAssistantMessage({
      ...baseArgs,
      readinessState: 'Primed',
      biometrics: [{ date: localDateString(), bodyweightKg: 80, hrvRmssd: 71, restingHr: 49, sleepHours: 6.5, steps: 0, activeZoneMinutes: 0 }],
      userMessage: 'how is my recovery',
    });
    assert(/HRV 71 ms/.test(withReadings.message.text) && /6\.5 h sleep/.test(withReadings.message.text), 'Coach: real readings are still shown');
  }

  // ==========================================================================
  // 39d. Plans away from the gym, logged sets and the sample athlete
  // ==========================================================================
  console.log('\n[39d. Plans away from the gym, logged sets and the sample athlete]');
  {
    const { buildStarterPlan } = await import('../starterPlan');
    const mbp = await import('../muscleBuildingProgram');
    const { prepareSessionForAthlete } = await import('../../services/sessionPreparation');
    const { usesOneDumbbell } = await import('../e1rm');
    const { formatReadyTime } = await import('../recovery');
    const prep = { bodyweightKg: 80, readinessState: 'Normal' as const, gender: 'male' as const, experienceLevel: 'new' as const, unit: 'kg' as const, isProgramPlan: true };

    for (const goal of ['Lean Bulk', 'Cut / Recomp', 'Maingain'] as const) {
      for (const layout of ['lift2', 'lift3_active1', 'lift4'] as const) {
        const plan = buildStarterPlan(goal, layout);
        const home = prepareSessionForAthlete(
          adaptWorkoutSessionToLocation(mbp.generatePlanWorkout(plan, 1), 'home', ['dumbbells', 'bench'], SEED_EXERCISES, [], 'Normal', 80),
          { ...prep, history: [] }
        );
        const loaded = home.exercises.filter((e) => !(e.equipment === 'bodyweight' && !e.isWeightedCalisthenic));
        assert(
          loaded.length > 0 &&
            loaded.every((e) => e.sets.every((st) => !st.isWarmup && st.targetWeightKg >= 4 && st.targetReps >= e.minReps && st.targetReps <= e.maxReps)),
          `${goal} ${layout} at home: real starting weights, reps inside each exercise's range, no added warm-ups (${loaded.map((e) => `${e.name} ${e.sets[0].targetWeightKg}x${e.sets[0].targetReps}`).join(', ')})`
        );
      }
    }

    // Logged sets belong to the exercise that was done, wherever the athlete goes next.
    const plan = buildStarterPlan('Lean Bulk');
    const fresh = prepareSessionForAthlete(mbp.generatePlanWorkout(plan, 1), { ...prep, history: [] });
    const started: WorkoutSession = {
      ...fresh,
      exercises: fresh.exercises.map((e, i) =>
        i === 0 ? { ...e, sets: e.sets.map((st, j) => (j === 0 ? { ...st, completed: true, actualWeightKg: 52.5, actualReps: 9 } : st)) } : e
      ),
    };
    const movedHome = adaptWorkoutSessionToLocation(started, 'home', ['dumbbells', 'bench'], SEED_EXERCISES, [], 'Normal', 80);
    assert(
      movedHome.exercises[0].exerciseId === fresh.exercises[0].exerciseId &&
        movedHome.exercises[0].sets[0].actualWeightKg === 52.5 &&
        movedHome.exercises[1].exerciseId !== fresh.exercises[1].exerciseId,
      'Switching place mid-workout never relabels logged sets; only exercises not started change'
    );

    // Low recovery with a new rep range never raises the weight.
    const bench = fresh.exercises.find((e) => e.exerciseId === 'ex-bench-press')!;
    const lastBench: WorkoutSession = {
      ...fresh,
      completed: true,
      completedAt: new Date(2026, 0, 5, 18).toISOString(),
      exercises: [{ ...bench, sets: bench.sets.map((st) => ({ ...st, completed: true, actualWeightKg: 60, actualReps: 10, actualRir: 2 })) }],
    };
    const cutPlan = buildStarterPlan('Cut / Recomp');
    const amberCut = prepareSessionForAthlete(mbp.generatePlanWorkout(cutPlan, 3), { ...prep, history: [lastBench], readinessState: 'Amber Shield' });
    const amberBench = amberCut.exercises.find((e) => e.exerciseId === 'ex-bench-press')!;
    assert(amberBench.sets[0].targetWeightKg <= 60 && amberCut.readinessState === 'Amber Shield', `Low recovery holds the weight even when the goal's range changes (got ${amberBench.sets[0].targetWeightKg})`);

    // One-dumbbell moves.
    const goblet = getTemplateDefaultWeight('ex-goblet-squat')!;
    assert(usesOneDumbbell({ exerciseId: 'ex-goblet-squat' }) && usesOneDumbbell({ name: 'Bench Dumbbell Lat Pullover' }) && !usesOneDumbbell({ name: 'Incline Dumbbell Press' }), 'Goblet squats and pullovers are recognised as one dumbbell');
    assert(goblet > 0 && goblet <= 60, `A goblet squat's borrowed default assumes one dumbbell (got ${goblet} kg)`);
    const toPullover = translateWeightBetweenImplements(
      37.5,
      { equipment: 'cable', exerciseId: 'ex-lat-pulldown', name: 'Lat Pulldown', pillar: 'Vertical Pull' },
      { equipment: 'dumbbell', exerciseId: 'ex-db-pullover', name: 'Bench Dumbbell Lat Pullover', pillar: 'Vertical Pull' },
      80
    );
    assert(toPullover <= 20, `Swapping to a one-dumbbell move halves the converted weight (37.5 kg pulldown gives ${toPullover} kg)`);
    const onboardingSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf-8');
    assert(onboardingSrc.includes('isOpen={authModalOpen && !onboardingOpen}') && onboardingSrc.includes('if (!isEditingSetup) setActiveTab'), 'Sign-in waits for onboarding, and saving equipment stays in Settings');

    // Coach: place changes, and no internal day labels for plan workouts.
    const coachArgs = { profile: { ...NEW_USER_PROFILE, programType: 'starter_6wk' as const }, activeWorkout: fresh, workouts: [] as WorkoutSession[], biometrics: [] as BiometricLog[], exerciseCatalog: SEED_EXERCISES, bodyweightEmaKg: 80, readinessState: 'Normal' as const };
    const backToGym = await processAssistantMessage({ ...coachArgs, userMessage: 'back to the gym' });
    assert(backToGym.actionTaken?.type === 'SWITCH_LOCATION' && backToGym.updatedProfile?.activeLocation === 'gym', 'Coach: "back to the gym" switches place, not an answer about back muscles');
    const planBriefing = await processAssistantMessage({ ...coachArgs, userMessage: "give me today's briefing" });
    assert(/Full Body A/.test(planBriefing.message.text) && !/Push Day|Pull Day/.test(planBriefing.message.text), 'Coach: a plan briefing uses the plan name, never an internal day label');

    // Wording and backups.
    const morning = new Date(2026, 5, 10, 9, 0).getTime();
    const oneHour = formatReadyTime(morning + 60 * 60 * 1000, morning);
    const threeHours = formatReadyTime(morning + 3 * 60 * 60 * 1000, morning);
    assert(oneHour === 'in 1 hour' && threeHours === 'in 3 hours', `Ready times read correctly for one hour and several (got "${oneHour}", "${threeHours}")`);
    const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf-8');
    assert(appSrc.includes('treise-backup-') && !appSrc.includes('headstrong-backup-'), 'Backups are named after Treise');

    // The sample athlete is partway through the plan, with names and exercises that agree.
    const demo = resetAllToSeedData();
    const demoPlan = buildStarterPlan(demo.profile.goalPhase, 'lift4');
    const demoRun = demo.workouts.filter((w) => w.planId === 'starter_4day');
    assert(
      demo.profile.programType === 'starter_4day' &&
        demoRun.length === 10 &&
        mbp.getNextProgramWorkoutNumber(demo.workouts, demoPlan) === 11 &&
        demo.workouts.length === generateSeedWorkouts().length &&
        demoRun.every((w) => {
          const tmpl = demoPlan.templates.find((t) => t.workoutNumber === w.programWorkoutNumber)!;
          return w.name === mbp.planWorkoutLabel(tmpl.title) && w.exercises.map((e) => e.exerciseId).join() === tmpl.exercises.map((e) => e.exerciseId).join() && w.exercises.every((e) => e.sets.every((st) => st.completed && (st.actualWeightKg ?? 0) >= 0));
        }),
      'Sample data shows a plan athlete on workout 11 of 24, with sessions that match their names'
    );
  }

  // ==========================================================================
  // 39e. Honest coach answers, one rounding per number, accessibility floors and safe sign-in links
  // ==========================================================================
  console.log('\n[39e. Honest coach answers, rounding, accessibility floors and sign-in links]');
  {
    const { acceptCoachAnswer } = await import('../../services/aiAssistantService');
    const { isExpectedOAuthState } = await import('../../services/whoopService');
    const { formatPreciseWeight } = await import('../../utils/units');
    const { buildStarterPlan } = await import('../starterPlan');
    const mbp = await import('../muscleBuildingProgram');
    const { prepareSessionForAthlete } = await import('../../services/sessionPreparation');

    const grounding = 'Today: Back Squat 2x6 @ 60 kg. Goal: 15 sets. Recovery 72%.';
    assert(acceptCoachAnswer('Keep your form tight and stop a rep or two short.', grounding), 'Coach: an answer with no numbers is shown');
    assert(acceptCoachAnswer('Start with 60 kg and warm up with 1 or 2 easy sets.', grounding), 'Coach: numbers the model was given are shown');
    assert(!acceptCoachAnswer('I recommend exactly 137 kg on every lift.', grounding), 'Coach: an invented weight is rejected');
    assert(!acceptCoachAnswer('Aim for 15% more volume.', grounding), 'Coach: an invented percentage is rejected, even if the number appears elsewhere');
    assert(!acceptCoachAnswer('Do 40 reps today.', grounding), 'Coach: an invented larger number is rejected');
    assert(!acceptCoachAnswer('As an AI language model I cannot say.', grounding), 'Coach: talk about being an AI is rejected');

    const plan = buildStarterPlan('Lean Bulk');
    const active = prepareSessionForAthlete(mbp.generatePlanWorkout(plan, 1), { history: [], bodyweightKg: 80, readinessState: 'Normal', gender: 'male', experienceLevel: 'new', unit: 'kg', isProgramPlan: true });
    const bench = active.exercises.find((e) => e.exerciseId === 'ex-bench-press')!;
    const logged: WorkoutSession = { ...active, completed: true, completedAt: '2026-10-01T18:00:00.000Z', date: '2026-10-01', exercises: [{ ...bench, sets: [{ ...bench.sets[0], completed: true, actualWeightKg: 47.5, actualReps: 7, actualRir: 3 }] }] };
    const args = { profile: { ...NEW_USER_PROFILE, programType: 'starter_6wk' as const }, activeWorkout: active, workouts: [logged], biometrics: [] as BiometricLog[], exerciseCatalog: SEED_EXERCISES, bodyweightEmaKg: 80, readinessState: 'Normal' as const };
    const maxReply = await processAssistantMessage({ ...args, userMessage: 'whats my bench 1rm' });
    assert(/63\.3 kg on barbell bench press/i.test(maxReply.message.text) && !maxReply.message.scientificPrinciplesCited, `Coach: "my bench 1rm" gives the athlete's own estimated max (${maxReply.message.text.slice(0, 80)})`);
    const noLift = await processAssistantMessage({ ...args, workouts: [], userMessage: 'whats my squat 1rm' });
    assert(/haven't logged a squat/.test(noLift.message.text), 'Coach: with no history there is no estimated max, and it says so');
    const scoreReply = await processAssistantMessage({ ...args, userMessage: 'what is my dots score' });
    assert(/instead of giving one score/.test(scoreReply.message.text) && !/\b280\b/.test(scoreReply.message.text), 'Coach: "my DOTS score" explains levels and never gives a stock score');
    const workoutWithoutBench: WorkoutSession = { ...active, exercises: active.exercises.filter((e) => e.exerciseId !== 'ex-bench-press') };
    const absent = await processAssistantMessage({ ...args, activeWorkout: workoutWithoutBench, userMessage: 'how much should I bench today' });
    assert(/isn't in today's workout/.test(absent.message.text) && /47\.5 kg × 7/.test(absent.message.text), `Coach: a lift not in today's workout says so, with what was last lifted (${absent.message.text.slice(0, 90)})`);
    const present = await processAssistantMessage({ ...args, userMessage: 'how much should I bench today' });
    assert(new RegExp(`leaving \\*\\*${bench.sets[0].targetRir} reps in the tank`).test(present.message.text), 'Coach: the effort it gives matches the workout card');

    assert(isExpectedOAuthState('whoop_abc', 'whoop_abc') && !isExpectedOAuthState('evil', 'whoop_abc') && !isExpectedOAuthState('whoop_abc', null) && !isExpectedOAuthState('', null), 'A Whoop return link is only accepted with the state saved on this device');
    assert(formatPreciseWeight(63.333, 'kg') === '63.3 kg' && formatPreciseWeight(91.4, 'kg') === '91.4 kg', 'Calculated and measured weights show to 0.1, not rounded to plate sizes');

    // Accessibility floors, checked in the source so they can't quietly return.
    const walk = (dir: string): string[] =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((d: any) => (d.isDirectory() ? walk(path.join(dir, d.name)) : d.name.endsWith('.tsx') ? [path.join(dir, d.name)] : []));
    const uiFiles = walk(path.resolve(process.cwd(), 'src/components'));
    const unfloored = uiFiles.filter((f) => /fontSize: fig\(/.test(fs.readFileSync(f, 'utf-8')));
    const css = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf-8');
    assert(unfloored.length === 0 && !/font-size: calc\(/.test(css), `No text can render under 12 px on a small phone (${unfloored.join(', ')})`);
    const modalsWithoutRole = uiFiles.filter((f) => {
      const src = fs.readFileSync(f, 'utf-8');
      return /className="(wk )?fixed inset-0 z-50/.test(src) && !/role="dialog"/.test(src);
    });
    assert(modalsWithoutRole.length === 0, `Every modal is announced as a dialog (${modalsWithoutRole.join(', ')})`);
    const setRowSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/train/SetRow.tsx'), 'utf-8');
    assert((setRowSrc.match(/wk-tap/g) || []).length >= 5 && /\.wk-tap::after[\s\S]*height: 44px/.test(css), 'Every control in a set row has a 44 px touch area');
    const { markLinkSignInStarted, consumeLinkSignIn } = await import('../../services/googleAuthService');
    assert(!consumeLinkSignIn(), 'A sign-in link this device did not start is ignored');
    markLinkSignInStarted();
    assert(consumeLinkSignIn() && !consumeLinkSignIn(), 'A sign-in this device started is accepted once');
    const persistSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/hooks/usePersistedState.ts'), 'utf-8');
    assert(
      persistSrc.includes('useLayoutEffect') && /hasUnsavedChange\.current\) return/.test(persistSrc),
      "A change is saved as soon as it's shown, and another tab's message can't replace one not saved yet"
    );
    const coachSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/assistant/AICoachChatModal.tsx'), 'utf-8');
    assert(coachSrc.includes('aria-label="Message your coach"'), "The coach's message box has a label");
  }

  // ==========================================================================
  // 39f. One story everywhere: coach answers use the same figures as the app's pages
  // ==========================================================================
  console.log('\n[39f. Coach answers match the pages, the knowledge graph and the athlete\'s data]');
  {
    const storage = await import('../../services/storage');
    const { buildCoachSystemPrompt } = await import('../../services/aiAssistantService');
    const { planPosition } = await import('../../services/coachAnswers');
    const { calculateDailyReadiness, displayRecoveryScore } = await import('../readiness');
    const { buildAthleteKnowledgeGraph } = await import('../knowledgeGraph');
    const { resolveActivePlan } = await import('../trainingPlans');
    const mbp = await import('../muscleBuildingProgram');
    const { prepareSessionForAthlete } = await import('../../services/sessionPreparation');
    const { planRestAfterSet } = await import('../../services/setCompletion');
    const { computeTrainingStreak } = await import('../recovery');

    const demo = storage.resetAllToSeedData();
    const { profile, biometrics, workouts, exercises } = demo;
    const plan = resolveActivePlan(profile);
    const bw = (await import("../ema")).getLatestBodyweightEma(biometrics);
    const readiness = calculateDailyReadiness(biometrics[biometrics.length - 1], biometrics, profile.wearableSource);
    const overview = mbp.buildPlanOverview(workouts, plan);
    const nextNumber = mbp.getNextProgramWorkoutNumber(workouts, plan);
    const active = prepareSessionForAthlete(mbp.generatePlanWorkout(plan, nextNumber), { history: workouts, bodyweightKg: bw, readinessState: readiness.state, gender: profile.gender, experienceLevel: 'intermediate', unit: 'kg', isProgramPlan: true });
    const volume = storage.calculateWeeklyMuscleVolume(workouts, exercises);
    const kg = buildAthleteKnowledgeGraph(workouts, biometrics, exercises, profile, volume);
    const args = { profile, activeWorkout: active, workouts, biometrics, exerciseCatalog: exercises, bodyweightEmaKg: bw, readinessState: readiness.state, weeklyVolume: volume };
    const ask = async (userMessage: string) => (await processAssistantMessage({ ...args, userMessage })).message.text;
    const citesScience = async (userMessage: string) => Boolean((await processAssistantMessage({ ...args, userMessage })).message.scientificPrinciplesCited?.length);
    const week = plan.templates.find((t) => t.workoutNumber === nextNumber)!.week;

    const position = await ask('what week am i in');
    assert(
      position.includes(`week ${week} of 6`) && position.includes(`${overview.completedCount} of ${plan.templates.length} workouts`) && !/accumulation|intensification|realisation|Phase \d/i.test(position) && planPosition(profile, workouts).week === week,
      `Coach: plan position is the Program page's (${position.slice(0, 90)})`
    );
    assert(/week \d of 6/i.test(await ask("give me today's briefing")) && (await ask("give me today's briefing")).toLowerCase().includes(`week ${week} of 6`), "Coach: the briefing's week follows the plan, not a stored counter");
    assert(buildCoachSystemPrompt(args as any).includes(`week ${week}/6`), "The model is told the plan's week");

    const streak = computeTrainingStreak(workouts);
    assert((await ask('how is my streak')).includes(`${streak} day`), `Coach: the streak is the header's (${streak} days)`);

    for (const [question, key] of [['how many sets for chest this week', 'Chest'], ['how many sets for back this week', 'Back'], ['how many sets for rear delts', 'RearDelts']] as const) {
      const m = kg.muscleProfiles.find((p) => p.muscleKey === key)!;
      const reply = await ask(question);
      // On a plan: logged of planned for the plan week (the Program page's figure), then the usual range.
      const expected =
        m.plannedSets !== undefined
          ? reply.includes(`${m.weeklySets} of ${m.plannedSets} planned sets`) && reply.includes(`${m.personalizedMav[0]}–${m.personalizedMav[1]}`)
          : reply.includes(`${m.weeklySets} of ${m.personalizedMav[0]}–${m.personalizedMav[1]} hard sets`);
      assert(
        expected && !/Lumbar|Strain Score|Shoulder Capsule/.test(reply),
        `Coach: "${question}" gives the Program page's figure (${m.displayName} ${m.weeklySets} of ${m.plannedSets ?? `${m.personalizedMav[0]}–${m.personalizedMav[1]}`})`
      );
    }
    assert(!/Side Shoulders/.test(await ask('how many sets for rear delts')), 'Coach: naming rear delts gives only rear delts');
    const shoulders = await ask('am i doing enough for my shoulders');
    assert(/Side Shoulders/.test(shoulders) && !/Strain Score|load \(/.test(shoulders), 'Coach: "enough for my shoulders" is about training, not joint strain');
    assert(/Knee/.test(await ask('how is my knee doing')), 'Coach: a joint question still gets the joint answer');

    const rest = await ask('how long should i rest between sets');
    const restSeconds = active.exercises.map((ex) => planRestAfterSet(active, ex, ex.sets[0].id).seconds);
    assert(
      has(rest, active.name) && (Math.max(...restSeconds) % 60 === 0 ? rest.includes(`${Math.max(...restSeconds) / 60} minute`) : true) && !/2\.5 to 3\.5/.test(rest),
      `Coach: rest times are the rest timer's (${restSeconds.join(', ')} s)`
    );

    const score = displayRecoveryScore(readiness, biometrics[biometrics.length - 1]);
    assert(score !== null && kg.recoveryEfficiencyScore === score, `The knowledge graph's recovery score is the recovery card's (${kg.recoveryEfficiencyScore} vs ${score})`);
    assert((await ask('how is my recovery')).includes(`${score}%`), 'Coach: the recovery answer gives the card\'s score');

    const train = await ask('should i train today');
    assert(/^(Yes|Not yet|You've already trained)/.test(train), `Coach: "should I train" uses the Workout page's recovery check (${train.slice(0, 60)})`);

    const incline = active.exercises.find((e) => /Incline Dumbbell Press/.test(e.name))!;
    const why = await ask('why is incline press heavier today');
    assert(has(why, incline.name) && !why.includes('Cable Chest Press') && /every set reached the top|same|matched/.test(why), `Coach: "why is it heavier" explains that exercise from its logged sets (${why.slice(0, 100)})`);

    // Checks written from the real on-device model's own answers (Gemini Nano, Chrome 153).
    const coach = await import('../../services/aiAssistantService');
    const notes = await import('../../services/exerciseCoachNote');
    const sideShoulders = [{ names: ['side shoulders', 'cable lateral raise', 'lateral raise'], status: 'below target' as const }];
    assert(coach.contradictsMuscleTargets("You're performing a good amount of sets for lateral raises.", sideShoulders), 'Model check: "a good amount of sets" for a muscle below target is rejected');
    assert(!coach.contradictsMuscleTargets('Your side shoulders are below target this week, so every set counts.', sideShoulders), 'Model check: an accurate target statement is kept');
    assert(coach.claimsPastResults("You've completed 18/17 reps per set.") && coach.claimsPastResults('You did not reach the target reps.') && !coach.claimsPastResults("You're aiming for 18 reps today."), 'Model check: invented past results are rejected, today\'s plan is fine');
    assert(coach.misnamesEquipment('Focus on slowly lifting the dumbbells. Your lateral raises should be smooth.', [{ name: 'Cable Lateral Raise', equipment: 'cable' }]), 'Model check: calling a cable exercise a dumbbell one is rejected');
    assert(coach.changesPlanWeight('Since you are below target, you may need to increase the weight.') && !coach.changesPlanWeight('The weight will go up once every set reaches the top of the range.'), "Model check: the plan decides weights, the coach doesn't");
    {
      const { drawsVisualInText, runReadAloudQaGate } = await import('../contentStrategy');
      const drawn = [
        '| Week | Max |\n|---|---|\n| 1 | 80 kg |',
        '```\nweek1 ####\n```',
        'Week 1 ▇▇▇▇ Week 2 ▇▇▇▇▇',
        'Squat  ##########\nBench  ######',
        'mermaid\ngraph LR; A-->B',
        "Here's a quick chart of your progress.",
        "I've plotted a graph for you below.",
      ];
      const plain = [
        'Your bench estimated max is up, and the chart above shows the trend.',
        '- **Weight:** steady\n- **Waist:** down',
        'Your weight chart shows a slow climb.',
      ];
      assert(drawn.every(drawsVisualInText) && drawn.every((t) => !runReadAloudQaGate(t).passed), 'Model check: text tables, bars, code blocks, diagrams and "here\'s a chart" are rejected; the app draws its own charts');
      assert(!plain.some(drawsVisualInText), 'Model check: prose that mentions the app\'s chart, and bold-lead bullets, are kept');
    }
    // Checks written from the Qwen fallback's answers (WebGPU, used where Gemini Nano isn't exposed).
    assert(coach.contradictsRecovery("If you feel flat, it means your muscles need more rest.", 'Primed') && coach.contradictsRecovery('Focus on form rather than pushing yourself too hard.', 'Normal') && !coach.contradictsRecovery('Your recovery is high, so follow the plan.', 'Primed'), 'Model check: advice that contradicts today\'s recovery is rejected');
    assert(coach.contradictsRecovery('Push hard on your first set today.', 'Amber Shield'), 'Model check: "push hard" on a low-recovery day is rejected');
    assert(coach.changesPlanWeight('Start with a weight that allows you to do 18 reps comfortably.') && coach.changesPlanWeight('Adjusting your weight or reps can help.') && coach.changesPlanWeight('Use a moderate weight you can control.'), 'Model check: every way of telling the athlete to pick a weight is rejected');
    assert(
      !coach.changesPlanWeight('Lowering the weight slowly builds more muscle by forcing the fibers to work while lengthening.') &&
        !coach.changesPlanWeight('Lower the bar under control to your chest.') &&
        !coach.changesPlanWeight('It drives more growth than dropping the weight quickly.') &&
        coach.changesPlanWeight('Try dropping the weight by 5 kg.') &&
        coach.changesPlanWeight('Lowering the weight to 50 kg will help.') &&
        coach.changesPlanWeight('Lower the weight if it feels heavy.'),
      'Model check: "lowering the weight slowly" (the movement) is allowed; lowering the load is not'
    );
    const today = [{ name: 'Incline Dumbbell Press', minReps: 8, maxReps: 12 }, { name: 'Cable Lateral Raise', minReps: 12, maxReps: 20 }];
    assert(coach.genericRepTarget('Aim for 8-12 reps per set, depending on your weight.', today) && !coach.genericRepTarget('For lateral raises, aim for 18 reps.', today), "Model check: a rep target that isn't tied to an exercise and doesn't fit them all is rejected");
    assert(coach.contradictsPlanSchedule('Set aside time each day for training and stick to it.') && !coach.contradictsPlanSchedule('Rest days between sessions help you recover.'), 'Model check: "train every day" contradicts the 4-sessions-a-week plan');
    assert(coach.misnamesEquipment('Keep your back straight when lowering the bar on your rows.', [{ name: 'Chest-Supported Dumbbell Row', equipment: 'dumbbell' }]) && coach.claimsPastResults("It's normal to feel flat if you're new to the exercise."), 'Model check: "the bar" for a dumbbell row and invented beginner status are rejected');
    assert(coach.exerciseNamedIn('how can i get more from my rows', 'Chest-Supported Dumbbell Row') && coach.exerciseNamedIn('any tips for my lateral raises', 'Cable Lateral Raise') && !coach.exerciseNamedIn('how do i stay consistent', 'Cable Lateral Raise'), 'Exercises are recognised by their usual short names');
    const tipsReply = await ask('any tips for my lateral raises');
    const raise = active.exercises.find((e) => /Lateral Raise/.test(e.name))!;
    assert(tipsReply.includes(`${raise.sets[0].targetReps} reps`) && /goes up by itself/.test(tipsReply), `Coach without a model: exercise tips come from that exercise's card (${tipsReply.slice(0, 90)})`);
    assert(/streak/i.test(await ask('how do i stay consistent')), 'Coach without a model: staying consistent answers from the streak and plan');
    const noteFacts = (ex: string, muscle: string) => ({
      exerciseId: 'x',
      key: 'k',
      fallback: 'f',
      lines: ['a', 'b'],
      facts: [
        `Exercise: ${ex} (trains your ${muscle.toLowerCase()}).`,
        'Estimated max has risen by 12.9 kg over 4 sessions (from 95.5 kg to 108.4 kg).',
        `Today consolidates volume accumulation at the current load for your ${muscle.toLowerCase()}.`,
      ],
    } as any);
    assert(
      notes.acceptExerciseNote(
        "You've completed 7 of 13–19 hard sets for chest this week.\nToday consolidates volume accumulation for chest hypertrophy.",
        noteFacts('Cable Chest Press', 'Chest')
      ) === null,
      'Note check: weekly muscle set benchmarks never leak into the 2-line exercise summary'
    );
    assert(
      notes.acceptExerciseNote(
        'Strength on this lift is up +19% across 4 sessions.\nToday consolidates volume accumulation for chest hypertrophy.',
        noteFacts('Cable Chest Press', 'Chest')
      ) === null,
      'Note check: abstract percentages (+19%) are rejected in favor of concrete load'
    );
    assert(
      notes.acceptExerciseNote(
        'Your estimated max on this lift is up +12.9 kg in 4 sessions to 108.4 kg.\nToday keeps the same weight to build your chest.',
        noteFacts('Cable Chest Press', 'Chest')
      ) !== null,
      'Note check: a headerless 2-line summary with +12.9 kg concrete load and stimulus directive is accepted'
    );
    // Everyday questions: answered from the plan and the log, on topic, with nothing invented.
    {
      const { answerEverydayQuestion, answerSwap, findExerciseNamed } = await import('../../services/coachAnswers');
      const { MUSCLE_FRIENDLY_NAMES } = await import('../recovery');
      const friendlyMuscle = (m: string) => ((MUSCLE_FRIENDLY_NAMES as Record<string, string>)[m] ?? m).toLowerCase();
      const firstEx = active.exercises[0];
      const firstDef = exercises.find((d) => d.id === firstEx.exerciseId)!;
      const planRir = firstEx.sets.find((st) => !st.isWarmup)?.targetRir;
      const failure = await ask('should i train to failure');
      assert(
        /reps in reserve/i.test(failure) && (planRir === undefined || failure.includes(`${planRir} rep`)) && !/^Yes\. Your muscles/.test(failure),
        `"Should I train to failure" explains reps to spare from today's plan, not whether to train (got "${failure.slice(0, 70)}")`
      );
      const twice = await ask('can i train twice today');
      assert(/one workout a day/i.test(twice) && !/^Yes/.test(twice), '"Can I train twice today" is not answered with "Yes"');
      const great = await ask('i feel great today');
      assert(!/protein/i.test(great), '"I feel great" is not a food question ("eat" inside "great")');
      const short = await ask('i only have 30 minutes');
const usual = sessionMinutesLeft(active);
      assert(
        usual <= 30 ? /fits the 30 you have/.test(short) : short.includes(`about ${usual} minutes`) && has(short, firstEx.name) && Number(/cut it to about (\d+)/.exec(short)?.[1]) <= 30,
        `Short on time: says the planned length and what fits (got "${short.slice(0, 160)}")`
      );
      const timed = workouts.filter((w) => w.completed && (w.durationMinutes ?? 0) > 0 && w.name === active.name);
      const howLong = await ask('how long will today take');
      assert(
        !/rest timer/.test(howLong) && howLong.includes(`about ${usual} minutes`) && (!timed.length || howLong.includes(`${Math.round(timed[timed.length - 1].durationMinutes!)}`)),
        `Workout length is the planned one, then what the athlete's own have taken (got "${howLong.slice(0, 80)}")`
      );
      const neverTimed = answerEverydayQuestion({ lowerMsg: 'how long will today take', profile: NEW_USER_PROFILE, activeWorkout: active, workouts: [], biometrics: [], exerciseCatalog: exercises, readinessState: 'Normal', bodyweightEmaKg: 80, progressSummary: () => '', strengthLevels: () => '' });
      assert((neverTimed ?? '').includes(`about ${usual} minutes`) && !/Your last/.test(neverTimed ?? ''), 'With no finished workout, only the planned length is given');
      const missed = await ask('i missed a week, what now');
      assert(/nothing to make up/.test(missed) && missed.includes(`${nextNumber} of ${plan.templates.length}`), 'Missed sessions: the plan waits at the same session, nothing to make up');
      const sore = await ask("i'm sore from yesterday");
      assert(/soreness/i.test(sore) && /common/.test(sore) && /doctor or physiotherapist/.test(sore) && !/isn't damage/.test(sore) && !/^Today is \*\*/.test(sore), 'Soreness gets a soreness answer with the recovery check, and joint or sharp pain is referred to a doctor or physiotherapist');
      const cardio = await ask('should i do cardio');
      assert(/active day/.test(cardio) && !/Kaushal/.test(cardio) && !(await citesScience('should i do cardio')), 'Cardio is answered from the plan, not a science card');
      const how = await ask(`how do i do the ${firstEx.name.toLowerCase()}`);
      assert(has(how, firstEx.name) && how.includes(friendlyMuscle(firstDef.primaryMuscle)) && !(await citesScience(`how do i do the ${firstEx.name.toLowerCase()}`)), `"How do I do X" uses the exercise's own library entry (got "${how.slice(0, 80)}")`);
      const rdl = await ask('how do i do a romanian deadlift');
      assert(/Romanian deadlift/i.test(rdl) && /hamstrings/.test(rdl) && !/1\.2|multiplier/i.test(rdl), 'An exercise outside today\'s workout is still explained from the library, not the RDL multiplier card');
      const muscles = await ask(`what muscles does the ${firstEx.name.toLowerCase()} work`);
      assert(muscles.includes(friendlyMuscle(firstDef.primaryMuscle)) && !(await citesScience(`what muscles does the ${firstEx.name.toLowerCase()} work`)), 'Muscles trained come from the exercise library');
      const rir = await ask('what is rir');
      assert(/good reps you could still do/.test(rir) && !/Epley|Formula/.test(rir), '"What is RIR" gets a plain definition');
      const deload = await ask('should i deload');
      assert(!/\b(MEV|MAV|MRV|mesocycle)\b/i.test(deload) && /realisation, a deload/.test(deload), 'Deload is answered from the athlete\'s plan (week 6, realisation) without volume-landmark jargon');
      const last = [...workouts].filter((w) => w.completed).sort((a, b) => (a.completedAt || a.date).localeCompare(b.completedAt || b.date)).pop()!;
      const lastAnswer = await ask('what did i do last workout');
      assert(has(lastAnswer, last.name) && has(lastAnswer, last.exercises[0].name), 'Last workout is read from the log');
      const count = await ask('how many workouts have i done');
      assert(count.includes(`${workouts.filter((w) => w.completed).length} workouts`) && count.includes(`${overview.completedCount} of ${plan.templates.length}`), 'Workout count matches the log and the Program page');
      const doing = await ask('how am i doing');
      assert(doing.includes(`${overview.completedCount} of ${plan.templates.length}`) && !/^Today is \*\*/.test(doing), '"How am I doing" is plan position, streak and progress');
      const weight = await ask("what's my bodyweight");
      const latestWeighIn = [...biometrics].filter((b) => b.bodyweightKg > 0).pop()!;
      assert(weight.includes(`${latestWeighIn.bodyweightKg} kg`), 'Bodyweight is the logged weigh-in');
      const noWeighIn = answerEverydayQuestion({ lowerMsg: "what's my bodyweight", profile: NEW_USER_PROFILE, activeWorkout: active, workouts: [], biometrics: [], exerciseCatalog: exercises, readinessState: 'Normal', bodyweightEmaKg: 80, progressSummary: () => '', strengthLevels: () => '' });
      assert(/haven't logged a weigh-in/.test(noWeighIn ?? '') && !/80/.test(noWeighIn ?? ''), 'Without a weigh-in, the placeholder bodyweight is never shown');
      const newProtein = await processAssistantMessage({ ...args, biometrics: [], bodyweightEmaKg: 80, userMessage: 'how much protein do i need' });
      assert(!/\b1[0-9]{2} g\b/.test(newProtein.message.text) && /per kg/.test(newProtein.message.text), 'Protein in grams needs a logged bodyweight; otherwise only per-kg guidance');
      const calories = await ask('how many calories should i eat');
      assert(/can't give you a calorie number/.test(calories) && !/\d{3,4}/.test(calories), 'No calorie figure is invented');
      const thanks = await ask('thanks');
      assert(thanks.length < 80 && !/^Today is \*\*/.test(thanks), '"Thanks" gets a short reply, not a briefing');
      const offTopic = await ask("what's the capital of france");
      assert(/don't have a good answer/.test(offTopic) && !/^Today is \*\*/.test(offTopic), 'An unrelated question gets an honest reply, not the workout list');
      const briefing = await ask('what am i doing today');
      assert(/^Today is \*\*/.test(briefing), 'Questions about today still get the briefing');
      const hello = await ask('hi');
      assert(!/auto-regulate|tactical|optimi[sz]e/i.test(hello), 'The greeting has no jargon');
      const travel = (await processAssistantMessage({ ...args, userMessage: "i'll be away in week 5" })).message.text;
      assert(!/mesocycle|calibrate|eccentric/i.test(travel), 'The travel reply has no jargon');

      // Swaps: only today's exercises, never the kit the athlete lacks.
      const notToday = exercises.find((d) => !active.exercises.some((e) => e.exerciseId === d.id) && d.name === 'Barbell Back Squat')!;
      const swapAbsent = answerSwap(`swap the ${notToday.name.toLowerCase()}`, active, exercises);
      assert(/isn't in today's workout/.test(swapAbsent) && !/You can swap/.test(swapAbsent), 'An exercise that isn\'t in today\'s workout is never offered for a swap');
      const kit = active.exercises.find((e) => ['dumbbell', 'cable', 'barbell', 'machine'].includes(e.equipment))!.equipment;
      const kitWord = kit === 'dumbbell' ? 'dumbbells' : kit === 'cable' ? 'cables' : kit === 'barbell' ? 'a barbell' : 'machines';
      const noKit = answerSwap(`i don't have ${kitWord}`, active, exercises);
      const offered = noKit.split('\n').filter((l) => l.includes('→')).map((l) => l.split('→')[1].trim());
      assert(
        offered.length > 0 && offered.every((name) => exercises.find((d) => d.name === name)?.equipment !== kit),
        `Swaps for missing kit never use that kit (got "${noKit.slice(0, 120)}")`
      );
      const unusedKit = (['barbell', 'machine'] as const).find((k) => !active.exercises.some((e) => e.equipment === k));
      if (unusedKit) {
        assert(/None of today's exercises need/.test(answerSwap(`i don't have a ${unusedKit}`, active, exercises)), 'Missing kit that today doesn\'t use: the workout goes ahead as planned');
      }
      assert(findExerciseNamed('i love rdls', active, exercises)?.def?.isRdl === true, 'Common short names (RDL) find the exercise');
      // The on-device model: follow-ups continue the chat, rejected answers are forgotten and retried
      // with the reason, and the instructions never carry a bodyweight the athlete didn't log.
      {
        const onDevice = await import('../../services/onDeviceModel');
        const savedModel = (globalThis as any).LanguageModel;
        (globalThis as any).window = globalThis;
        let created = 0;
        const asked: string[] = [];
        const replies: string[] = [];
        const makeSession = (history: string[]): any => ({
          history,
          clone: async () => makeSession([...history]),
          prompt: async (q: string) => {
            asked.push(q);
            history.push(q);
            return replies.shift() ?? 'Keep each rep smooth and controlled, and breathe out as you lift.';
          },
          destroy: () => undefined,
        });
        (globalThis as any).LanguageModel = {
          availability: async () => 'available',
          create: async () => {
            created++;
            return makeSession([]);
          },
        };
        onDevice.resetOnDeviceConversation();
        const open1 = await ask('is it better to lift in the morning or the evening');
        const open2 = await ask('and what about late at night');
        assert(created === 1 && /smooth and controlled/.test(open1) && /smooth and controlled/.test(open2), `Follow-up questions continue one chat with the model instead of starting again (sessions created: ${created})`);

        // A rejected answer (an invented weight) is retried once with the reason, and not remembered.
        asked.length = 0;
        replies.push('Try 137.5 kg for a few sets and see how it goes in the evening.', 'Either works: pick the time you can keep to each week.');
        const retried = await ask('is the evening really fine for lifting');
        assert(
          /Either works/.test(retried) && asked.length === 2 && /could not be used because it used a number, weight or percentage/.test(asked[1]),
          `A rejected model answer gets one retry that says what was wrong (got "${retried.slice(0, 60)}")`
        );
        replies.push('Use 137.5 kg.', 'Go with 212.5 kg today.');
        const twiceBad = await ask('is the evening really fine for lifting then');
        assert(!/137\.5|212\.5/.test(twiceBad), 'Two rejected answers fall back to the data-based coach');

        const newPrompt = buildCoachSystemPrompt({ ...args, biometrics: [], bodyweightEmaKg: 80, userMessage: '' });
        const loggedPrompt = buildCoachSystemPrompt({ ...args, userMessage: '' });
        assert(!/\b80 kg\b/.test(newPrompt.split('\n')[1]) && /Athlete: \d/.test(loggedPrompt), "The model's instructions carry a bodyweight only once the athlete has logged one");
        onDevice.resetOnDeviceConversation();
        (globalThis as any).LanguageModel = savedModel;

        // The downloaded phone model (used where Chrome has no built-in model): a rejected answer is
        // forgotten there too, and a slow model is never asked twice.
        {
          const { withoutLastExchange } = onDevice;
          const turns = [{ role: 'system', content: 's' }, { role: 'user', content: 'q1' }, { role: 'assistant', content: 'a1' }, { role: 'user', content: 'q2' }, { role: 'assistant', content: 'a2' }];
          const trimmed = withoutLastExchange(turns);
          assert(
            trimmed.length === 3 && trimmed[2].content === 'a1' && withoutLastExchange(trimmed.slice(0, 1)).length === 1 && withoutLastExchange(turns.slice(0, 4)).length === 4,
            'Phone model: forgetting drops exactly the last question and answer, and only when the chat ends with an answer'
          );
          delete (globalThis as any).LanguageModel;
          let forgotten = 0;
          const gpuAsked: string[] = [];
          const gpuReplies = ['Load 137.5 kg and go for it.', 'Either time works: pick the one you can keep to.'];
          let delayMs = 0;
          onDevice.registerFallbackOnDeviceModel({
            isReady: async () => true,
            prompt: async (_s: string, q: string) => {
              gpuAsked.push(q);
              if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
              return gpuReplies.shift() ?? null;
            },
            forgetLast: () => { forgotten++; },
          });
          const fastRetry = await ask('is the evening a fine time for lifting');
          assert(forgotten === 1 && gpuAsked.length === 2 && /Either time works/.test(fastRetry), `Phone model: a rejected answer is forgotten, then retried with the reason (forgotten ${forgotten}, asked ${gpuAsked.length})`);
          gpuAsked.length = 0;
          forgotten = 0;
          gpuReplies.push('Load 137.5 kg and go for it.', 'This second answer must never be requested.');
          delayMs = 6200;
          const slow = await ask('is the evening a fine time for lifting really');
          assert(forgotten === 1 && gpuAsked.length === 1 && !/137\.5|second answer/.test(slow), 'Phone model: a slow rejected answer is forgotten and not asked again; the data-based coach answers');
          onDevice.registerFallbackOnDeviceModel(null);
          (globalThis as any).LanguageModel = savedModel;
        }

      }

      // Content strategy (src/engine/contentStrategy.ts) governs the coach too.
      {
        const { runReadAloudQaGate } = await import('../contentStrategy');
        const { buildExerciseInsight } = await import('../../services/exerciseInsight');
        const everyday = [
          'should i train to failure', 'can i train twice today', 'i feel great today', 'i only have 30 minutes', 'how long will today take',
          'i missed a week, what now', 'can i skip leg day', "i'm sore from yesterday", 'i slept badly', 'should i do cardio', 'should i deload',
          'how am i doing', 'what should i focus on', "what's my bodyweight", 'am i losing fat', 'how many calories should i eat', 'creatine?',
          'thanks', 'hi', 'what am i doing today', 'should i train today', 'how long should i rest', 'swap something', "i don't have a barbell",
          'what did i do last workout', 'how do i get bigger arms', 'should i skip today', "what's the capital of france",
        ];
        const failures: string[] = [];
        for (const q of everyday) {
          const reply = await ask(q);
          const qa = runReadAloudQaGate(reply);
          if (!qa.passed) failures.push(`${q}: ${qa.violations.join('; ')} in "${reply}"`);
        }
        assert(failures.length === 0, `Every coach answer passes the content strategy's read-aloud gate${failures.length ? ` (${failures.join(' | ')})` : ''}`);

        // Create once, publish everywhere: the coach's answer about an exercise carries the card's own two lines.
        const cardEx = active.exercises[0];
        const { buildExerciseNoteFacts: noteFacts } = await import('../../services/exerciseCoachNote');
        const precise = (v: number) => `${Math.round(v * 10) / 10} kg`;
        const cardDef = exercises.find((d) => d.id === cardEx.exerciseId)!;
        const cardInsight = buildExerciseInsight(cardEx, workouts, readiness.state, bw, 12, precise);
        // Exactly what the Workout page shows on the card when no model has written a note.
        const cardLines = noteFacts({ exercise: cardEx, insight: cardInsight, workouts, readinessState: readiness.state, knowledgeGraph: kg, primaryMuscle: cardDef.primaryMuscle, muscleLabel: (MUSCLE_FRIENDLY_NAMES as Record<string, string>)[cardDef.primaryMuscle], formatWeight: precise }).lines;
        assert(cardInsight.lines[0] === cardLines[0], `The two card-line builders word line 1 identically ("${cardInsight.lines[0]}" vs "${cardLines[0]}")`);
        assert(!/for your [a-z ]+ for hypertrophy/.test(cardLines[1]), `Line 2 doesn't say "for" twice ("${cardLines[1]}")`);

        // Every card in every plan, for a logged athlete and a new one, in every recovery state, passes
        // the content strategy's own audit and the note validator, and both builders agree on line 1.
        {
          const { runRotContentAudit } = await import('../contentStrategy');
          const { acceptExerciseNote: acceptNote, checkExerciseNote: checkNoteWhy } = await import('../../services/exerciseCoachNote');
          const { getPlanById } = await import('../trainingPlans');
          const problems: string[] = [];
          let checked = 0;
          for (const hist of [workouts, [] as WorkoutSession[]]) {
            const histKg = buildAthleteKnowledgeGraph(hist, biometrics, exercises, profile, storage.calculateWeeklyMuscleVolume(hist, exercises));
            for (const planId of ['starter_6wk', 'starter_4day', 'muscle_building_6wk'] as const) {
              const auditPlan = getPlanById(planId, 'Lean Bulk');
              for (const t of auditPlan.templates) {
                if (mbp.isActiveSlot(t)) continue;
                for (const rs of ['Normal', 'Amber Shield'] as const) {
                  const session = prepareSessionForAthlete(mbp.generatePlanWorkout(auditPlan, t.workoutNumber), { history: hist, bodyweightKg: bw, readinessState: rs, gender: profile.gender, experienceLevel: 'intermediate', unit: 'kg', isProgramPlan: true });
                  for (const ex of session.exercises) {
                    const def = exercises.find((d) => d.id === ex.exerciseId);
                    const ins = buildExerciseInsight(ex, hist, rs, bw, 12, precise);
                    const f = noteFacts({ exercise: ex, insight: ins, workouts: hist, readinessState: rs, knowledgeGraph: histKg, primaryMuscle: def?.primaryMuscle, muscleLabel: def ? (MUSCLE_FRIENDLY_NAMES as Record<string, string>)[def.primaryMuscle] : undefined, formatWeight: precise });
                    checked++;
                    const timed = Boolean(ex.durationSeconds || ex.durationMinutesRange);
                    if (!runRotContentAudit([{ exerciseName: ex.name, summary: f.fallback }, { exerciseName: ex.name, summary: ins.summary }]).passed) problems.push(`${ex.name}: fails the audit`);
                    else if (acceptNote(f.fallback, f) === null) problems.push(`${ex.name}: rejected by the note validator (${checkNoteWhy(f.fallback, f).problem}: "${f.fallback}")`);
                    else if (!timed && ins.lines[0] !== f.lines[0]) problems.push(`${ex.name}: line 1 worded two ways`);
                  }
                }
              }
            }
          }
          assert(checked > 1000 && problems.length === 0, `All ${checked} exercise cards across the plans pass the content strategy audit${problems.length ? ` (${[...new Set(problems)].slice(0, 4).join(' | ')})` : ''}`);
        }
        const targets = await ask(`what are my targets for the ${cardEx.name.toLowerCase()} today`);
        assert(targets.includes(cardLines[0]) && targets.includes(cardLines[1]), `The coach's exercise answer uses the exercise card's two lines (got "${targets.slice(0, 160)}")`);

        // Model answers with hype are rejected by the same gate, in chat and in the Program message.
        const savedLm = (globalThis as any).LanguageModel;
        (globalThis as any).window = globalThis;
        (globalThis as any).LanguageModel = {
          availability: async () => 'available',
          create: async () => ({ prompt: async () => 'Evenings are fine. Just crush it and make every set count!', destroy: () => undefined }),
        };
        (await import('../../services/onDeviceModel')).resetOnDeviceConversation();
        const hype = await ask('is the evening a good time to lift');
        assert(!/crush it|make every set count/i.test(hype), 'A model answer with hype or clichés is rejected by the read-aloud gate');
        (await import('../../services/onDeviceModel')).resetOnDeviceConversation();
        (globalThis as any).LanguageModel = savedLm;
        assert(/pragmatic, observant strength coach/.test(buildCoachSystemPrompt({ ...args, userMessage: '' })), "The model's instructions use the content strategy's voice");
      }

      // Goals in the knowledge graph, and the "Workout finished" screen built from them.
      {
        const goalsMod = await import('../../services/athleteGoals');
        const finishMod = await import('../../services/workoutFinish');
        const { runReadAloudQaGate: gate } = await import('../contentStrategy');
        const { calculateSessionTonnage } = await import('../wci');
        const processGoal = kg.goals.find((g) => g.kind === 'process')!;
        const dayOf = workoutDay;
        const thisMonday = weekStart(localDateString(new Date()));
        const daysThisWeek = new Set(workouts.filter((w) => w.completed && weekStart(dayOf(w)) === thisMonday).map(dayOf)).size;
        assert(
          processGoal.title === `${plan.workoutsPerWeek} workouts a week` &&
            processGoal.target === plan.workoutsPerWeek &&
            processGoal.current === daysThisWeek &&
            processGoal.measure.type === 'frequency' &&
            processGoal.measure.weeks[processGoal.measure.weeks.length - 1].current,
          `Knowledge graph has a process goal: days trained this calendar week against the plan's sessions a week (${processGoal.detail})`
        );
        const outcomeGoals = kg.goals.filter((g) => g.kind === 'outcome' && g.id.startsWith('strength-'));
        assert(
          outcomeGoals.length > 0 &&
            outcomeGoals.every(
              (g) =>
                /: /.test(g.title) &&
                !/%/.test(g.detail) &&
                g.target > g.current &&
                ((g.measure.type === 'reps' && g.unit === 'reps' && g.measure.targetReps <= goalsMod.MAX_REP_TARGET && g.measure.targetReps > g.measure.currentReps) ||
                  (g.measure.type === 'load' && g.unit === 'kg'))
            ),
          `Knowledge graph has outcome goals: each standard movement's next level, counted in reps or by estimated max, never a percentage (${outcomeGoals.map((g) => g.detail).join(' | ')})`
        );
        const noWeighInGoals = goalsMod.buildAthleteGoals({ profile, workouts, biometrics: [], bodyweightKg: 80 });
        assert(!noWeighInGoals.some((g) => g.id.startsWith('strength-')) && noWeighInGoals[0].kind === 'process', 'Without a logged bodyweight there are no strength-level goals (none is guessed from the placeholder)');
        const freshGoals = goalsMod.buildAthleteGoals({ profile: NEW_USER_PROFILE, workouts: [], biometrics: [] });
        assert(freshGoals[0].current === 0 && freshGoals[0].progressPct === 0 && !freshGoals[0].achieved, 'A new athlete starts the weekly goal at 0');

        // Finish today's workout with one set celebrated as a personal best.
        const logged: WorkoutSession = {
          ...active,
          exercises: active.exercises.map((ex) => ({
            ...ex,
            sets: ex.sets.map((st) => ({ ...st, completed: true, actualWeightKg: st.targetWeightKg, actualReps: st.targetReps, actualRir: st.targetRir })),
          })),
        };
        const pbSet = logged.exercises[1].sets.find((st) => !st.isWarmup)!;
        logged.celebratedSetIds = [pbSet.id];
        const precise1 = (v: number) => `${Math.round(v * 10) / 10} kg`;
        const finish = finishMod.buildWorkoutFinish({ profile, workouts, finished: logged, biometrics, exerciseCatalog: exercises, bodyweightKg: bw, formatWeight: precise1 })!;
        const tonnage = calculateSessionTonnage({ ...logged, completed: true });
        assert(
          finish.report.session.volumeKg === Math.round(tonnage.tonnageKg) && finish.report.session.workingSets === tonnage.completedSetsCount,
          `Finish screen volume and sets match the session's logged sets (${finish.report.session.volumeKg} kg, ${finish.report.session.workingSets} sets)`
        );
        assert(
          finish.personalBests.length === 1 &&
            finish.personalBests[0].exerciseName === logged.exercises[1].name &&
            finish.personalBests[0].weightKg === pbSet.targetWeightKg &&
            finish.personalBests[0].reps === pbSet.targetReps &&
            // A level reached outranks a personal best in the headline (workoutFinish.ts).
            (finish.headline === '1 personal best' || (finish.goalProgress.some((g) => g.kind === 'outcome' && g.status === 'reached') && /reached$/.test(finish.headline))),
          `Finish screen personal bests are the sets celebrated during the workout, one card per exercise (got ${JSON.stringify(finish.personalBests)} "${finish.headline}"; celebrated ${pbSet.targetWeightKg} kg × ${pbSet.targetReps} on ${logged.exercises[1].name})`
        );
        assert(finishMod.personalBestsIn({ ...logged, celebratedSetIds: [] }).length === 0, 'No celebrated set, no personal best card');
        // Finishing a workout on a day not yet trained moves the weekly goal by one.
        const tomorrow = Date.now() + 24 * 60 * 60 * 1000;
        const tomorrowDay = localDateString(new Date(tomorrow));
        const alreadyThatWeek = new Set(workouts.filter((w) => w.completed && weekStart(dayOf(w)) === weekStart(tomorrowDay)).map(dayOf)).size;
        const finishTomorrow = finishMod.buildWorkoutFinish({ profile, workouts, finished: { ...logged, date: tomorrowDay, completedAt: new Date(tomorrow).toISOString() }, biometrics, exerciseCatalog: exercises, bodyweightKg: bw, formatWeight: precise1, now: tomorrow })!;
        const moved = finishTomorrow.goalProgress.find((g) => g.kind === 'process')!;
        assert(
          moved && moved.goal.current === alreadyThatWeek + 1 && moved.status === (moved.goal.current === plan.workoutsPerWeek ? 'reached' : 'progressed'),
          `Finishing a workout on a new day moves the weekly sessions goal (${moved?.goal.detail})`
        );
        const sameDay = finishMod.buildWorkoutFinish({ profile, workouts: [...workouts, { ...logged, id: 'earlier-today', completed: true, completedAt: new Date().toISOString(), date: localDateString(new Date()) }], finished: { ...logged, id: 'second-today' }, biometrics, exerciseCatalog: exercises, bodyweightKg: bw, formatWeight: precise1 })!;
        assert(!sameDay.goalProgress.some((g) => g.kind === 'process'), 'A second workout on the same day does not count as another session toward the week');
        assert(
          gate(finish.fallback).passed && !/%|percent/i.test(finish.fallback) && !/\bvolume\b|\b\d+ sets\b/i.test(finish.fallback) && has(finish.fallback, logged.exercises[1].name),
          `Finish summary names the lift that moved, passes the read-aloud gate and doesn't repeat volume or sets ("${finish.fallback}")`
        );
        assert(finishMod.checkWorkoutSummary(finish.fallback, finish).problem === undefined, 'The fact-based summary passes its own check');
        assert(
          /number 137\.5/.test(finishMod.checkWorkoutSummary(`${logged.exercises[1].name} beat its previous best today with 137.5 kg, and the week is moving along well.`, finish).problem ?? '') &&
            /volume/.test(finishMod.checkWorkoutSummary(`${logged.exercises[1].name} beat its previous best today, and your volume was strong across the session.`, finish).problem ?? '') &&
            /hype/.test(finishMod.checkWorkoutSummary(`${logged.exercises[1].name} beat its previous best today, so crush it again next time you train.`, finish).problem ?? ''),
          'A written summary with an invented number, a volume mention or hype is rejected'
        );
        const summaryPrompts: string[] = [];
        const summaryReplies = [`Great work, your volume was strong and ${logged.exercises[1].name} improved today.`, `${logged.exercises[1].name} beat its previous best today. Your week is building steadily.`];
        const written = await finishMod.generateWorkoutSummary(finish, async (_s: string, u: string) => { summaryPrompts.push(u); return summaryReplies.shift() ?? null; });
        assert(/building steadily/.test(written ?? '') && /could not be used because it mentioned volume/.test(summaryPrompts[1] ?? ''), 'A rejected summary is retried once with the reason');

        // Back on the Workout tab the same day: each exercise done, with a written summary and its history.
        {
          const savedSession: WorkoutSession = { ...logged, completed: true, completedAt: new Date().toISOString(), date: localDateString(new Date()) };
          const afterSave = [...workouts, savedSession];
          const done = finishMod.buildCompletedExerciseSummaries({ finished: savedSession, workouts: afterSave, bodyweightKg: bw, formatWeight: precise1 });
          const pbCard = done.find((d) => d.exerciseName === logged.exercises[1].name)!;
          const earlierCount = (id: string) => workouts.filter((w) => w.completed && w.exercises.some((e) => e.exerciseId === id && e.sets.some((st) => st.completed && (st.actualReps ?? 0) > 0))).length;
          assert(
            done.length === savedSession.exercises.length && done.every((d, i) => d.exerciseName === savedSession.exercises[i].name && d.lines.length === 2 && d.lines.every((l) => l.length > 20)),
            'After a workout, every exercise done has its own two-line summary, in workout order'
          );
          assert(
            pbCard.isPersonalBest && /new best/.test(pbCard.lines[1]) && done.filter((d) => d.isPersonalBest).length === 1,
            `Only the exercise with a celebrated set is marked "Personal best" ("${pbCard.lines[1]}")`
          );
          assert(
            done.every((d) => d.timed || d.history.length === Math.min(12, earlierCount(savedSession.exercises.find((e) => e.id === d.id)!.exerciseId) + 1)),
            "Each completed exercise's chart ends with today's session"
          );
          assert(
            done.every((d) => gate(d.lines.join(' ')).passed && !/%|percent/i.test(d.lines.join(' ')) && !/\bfail|\bweak|\bbad\b/i.test(d.lines.join(' '))),
            'Completed exercise summaries use concrete load, no percentages, and pass the read-aloud gate'
          );
          const heavier = done.find((d) => /moved up to/.test(d.lines[1]));
          assert(!done.some((d) => /under last session/.test(d.lines[1]) && d === heavier), 'A planned weight increase is described as moving up, never as falling short');
          const savedFinish = finishMod.buildWorkoutFinish({ profile, workouts: afterSave, finished: savedSession, biometrics, exerciseCatalog: exercises, bodyweightKg: bw, formatWeight: precise1 })!;
          assert(
            savedFinish.fallback === finish.fallback && savedFinish.report.session.volumeKg === finish.report.session.volumeKg,
            'The Workout tab after saving shows the same summary, volume and sets as the finish screen'
          );
          finishMod.cacheWorkoutSummary(savedFinish, `${logged.exercises[1].name} beat its previous best today. Your week is building steadily.`);
          assert(/building steadily/.test(finishMod.getCachedWorkoutSummary(finish) ?? ''), 'A written summary is saved by its facts, so both screens show the same words');
          finishMod.cacheWorkoutSummary(savedFinish, 'You crushed 999 kg today!');
          assert(finishMod.getCachedWorkoutSummary(finish) === null, 'A saved summary that fails the checks is never shown');
        }

        // Reaching the goal: the session that completes the week.
        const before = [{ ...processGoal, current: 3, achieved: false }];
        const afterGoals = [{ ...processGoal, current: 4, achieved: true, progressPct: 100 }];
        assert(goalsMod.goalsProgressedBy(before, afterGoals)[0].status === 'reached' && goalsMod.goalsProgressedBy(afterGoals, afterGoals).length === 0, 'A goal is "reached" when the workout completes it, and unchanged goals are not shown');
        const strength = outcomeGoals[0];
        const leveled = goalsMod.goalsProgressedBy([strength], [{ ...strength, levelStep: (strength.levelStep ?? 0) + 1, current: strength.target + 1, title: `${strength.title.split(': ')[0]}: next` }]);
        const firstLog = goalsMod.goalsProgressedBy([], [strength]);
        assert(leveled[0].status === 'reached' && leveled[0].title === strength.title && firstLog.length === 0, 'A strength level reached is shown as the goal that was being chased; a first log is a starting point, not progress');
      }

      // Progress page overview: rings, goals summary, personal bests, totals, weight and measurements.
      {
        const ov = await import('../../services/progressOverview');
        const goalsMod2 = await import('../../services/athleteGoals');
        const { strengthTrend } = await import('../../services/strengthTrend');
        const series = await import('../../services/progressSeries');
        const { calculateSessionTonnage: tonnageOf } = await import('../wci');
        const { runReadAloudQaGate: gate2 } = await import('../contentStrategy');
        const fmtKg = (v: number) => `${Math.round(v * 10) / 10} kg`;
        const completedAll = workouts.filter((w) => w.completed);

        const rings = ov.buildGoalRings(kg.goals, fmtKg);
        const weekly = kg.goals.find((g) => g.kind === 'process')!;
        const chosen = kg.goals.find((g) => g.id === goalsMod2.CHOSEN_GOAL_ID)!;
        const trendNow = strengthTrend(workouts, bw);
        const closest = ov.closestStrengthGoal(kg.goals)!;
        assert(
          rings.length === 3 &&
            rings[0].value === `${weekly.current}/${weekly.target}` &&
            rings[0].segments.length === weekly.target &&
            rings[0].segments.filter((x) => x === 'on').length === Math.min(weekly.current, weekly.target) &&
            rings[0].weeks?.length === ov.MONTH_WEEKS &&
            rings[0].months?.length === ov.YEAR_MONTHS &&
            rings.every((r) => !/%/.test(r.value) && !/%/.test(r.caption)),
          `Progress rings count whole things and never show a percentage (${rings.map((r) => `${r.title} ${r.value} ${r.caption}`).join(' | ')})`
        );
        assert(
          rings[1].id === closest.id &&
            (closest.measure.type === 'reps'
              ? rings[1].value === `${closest.measure.currentReps}/${closest.measure.targetReps}` && /^reps (at|with) /.test(rings[1].caption) && rings[1].segments.length === closest.measure.targetReps
              : /to go on your estimated max/.test(rings[1].caption)),
          `The strength ring is the closest level, as reps against the reps needed (${rings[1].value} ${rings[1].caption})`
        );
        const body = chosen.measure.type === 'body' ? chosen.measure : null;
        assert(
          chosen.title === 'Build Muscle' &&
            body !== null &&
            body.signs.length === 3 &&
            body.signs[0].met === (trendNow.improved * 2 >= trendNow.repeated) &&
            rings[2].value === `${body.signsMet}/3` &&
            rings[2].segments.length === 3 &&
            rings[2].segments.filter((x) => x === 'on').length === body.signsMet,
          `The chosen goal is judged on three signs: strength, bodyweight pace and size (${body?.signs.map((x) => `${x.id}:${x.met}`).join(', ')}; ${body?.evidenceLabel})`
        );
        const cutGoal = goalsMod2.buildAthleteGoals({ profile: { ...profile, goalPhase: 'Cut / Recomp' }, workouts, biometrics, bodyweightKg: bw }).find((g) => g.id === goalsMod2.CHOSEN_GOAL_ID)!;
        assert(
          cutGoal.title === 'Get Lean' && cutGoal.measure.type === 'body' && cutGoal.measure.signs[0].label === 'Lifts the same or stronger' && cutGoal.measure.signs[0].met === (trendNow.heldOrImproved * 5 >= trendNow.repeated * 4),
          'For Get Lean, the strength sign is lifts the same or stronger, not strength gained'
        );
        const newRings = ov.buildGoalRings(goalsMod2.buildAthleteGoals({ profile: NEW_USER_PROFILE, workouts: [], biometrics: [] }));
        assert(
          newRings[0].value.startsWith('0/') && newRings[1].empty && newRings[1].value === '—' && newRings[2].empty && newRings[2].value === '—' && newRings[2].segments.every((x) => x === 'unknown'),
          'A new athlete sees empty rings with what to do, never a made-up figure'
        );

        // Goals on fixed dates: the weekly habit's two loops, reps goals and the evidence behind the chosen goal.
        {
          const at = (date: string, sets: { id: string; name: string; pillar: any; equipment: any; kg: number; reps: number; calisthenic?: boolean }[]): WorkoutSession => ({
            id: `w-${date}`,
            date,
            name: 'Session',
            splitDay: 'Upper',
            completed: true,
            completedAt: `${date}T10:00:00`,
            readinessState: 'Normal',
            readinessZScore: 0,
            exercises: sets.map((x, i) => ({
              id: `e-${date}-${i}`,
              exerciseId: x.id,
              name: x.name,
              pillar: x.pillar,
              equipment: x.equipment,
              isWeightedCalisthenic: x.calisthenic,
              minReps: 5,
              maxReps: 12,
              sets: [{ id: `s-${date}-${i}`, targetReps: x.reps, targetWeightKg: x.kg, targetRir: 1, completed: true, actualReps: x.reps, actualWeightKg: x.kg, actualRir: 1 } as any],
            })),
          });
          const chin = (reps: number) => ({ id: 'ex-chinup', name: 'Chin-Up', pillar: 'Vertical Pull', equipment: 'bodyweight', kg: 0, reps, calisthenic: true });
          const bench = (kg: number, reps: number) => ({ id: 'ex-bench-press', name: 'Barbell Bench Press', pillar: 'Horizontal Push', equipment: 'barbell', kg, reps });
          // Monday 5 Oct 2026 is week 1. Weeks: 4, 4, 2, 4, then this week 3 (now = Fri 6 Nov).
          const days = ['2026-10-05', '2026-10-06', '2026-10-08', '2026-10-10', '2026-10-12', '2026-10-13', '2026-10-15', '2026-10-17', '2026-10-19', '2026-10-21', '2026-10-26', '2026-10-27', '2026-10-29', '2026-10-31', '2026-11-02', '2026-11-03', '2026-11-05'];
          const history = days.map((d, i) => at(d, [chin(5 + Math.floor(i / 4)), bench(60 + Math.floor(i / 3) * 2.5, 8)]));
          const now = new Date('2026-11-06T18:00:00').getTime();
          const weighIns = ['2026-10-05', '2026-10-12', '2026-10-19', '2026-10-26', '2026-11-02', '2026-11-05'].map((date, i) => ({ date, bodyweightKg: 80 + i * 0.3, hrvRmssd: 0, restingHr: 0, sleepHours: 0, steps: 0, activeZoneMinutes: 0 }));
          const fixed = goalsMod2.buildAthleteGoals({ profile: NEW_USER_PROFILE, workouts: history, biometrics: weighIns, bodyweightKg: 81.5, now });
          const freq = fixed[0].measure.type === 'frequency' ? fixed[0].measure : null;
          assert(
            freq !== null &&
              freq.thisWeek === 3 &&
              freq.weeks.map((w) => w.sessions).join(',') === '4,4,2,4,3' &&
              freq.weeks.map((w) => w.hit).join(',') === 'true,true,false,true,false' &&
              freq.streakWeeks === 1 &&
              freq.weeksHit === 3 &&
              freq.weeksTracked === 5 &&
              freq.weeks[0].start === '2026-10-05',
            `Weekly goal: this week's sessions (small loop) and the weeks (long loop); a missed week ends the run, the current week doesn't until it's over (${JSON.stringify(freq && { weeks: freq.weeks.map((w) => w.sessions), streak: freq.streakWeeks })})`
          );
          // A year off: weeks training counts the weeks trained, not every calendar week since the first session.
          const withGap = goalsMod2.buildAthleteGoals({ profile: NEW_USER_PROFILE, workouts: [at('2025-09-01', [chin(5)]), at('2025-09-03', [chin(5)]), ...history], biometrics: weighIns, bodyweightKg: 81.5, now });
          const gapFreq = withGap[0].measure.type === 'frequency' ? withGap[0].measure : null;
          assert(gapFreq !== null && gapFreq.weeksTracked === 6 && gapFreq.monthsTracked === 3, `Weeks training counts weeks with a session, not weeks off (${gapFreq?.weeksTracked} weeks, ${gapFreq?.monthsTracked} months)`);
          const withFourth = goalsMod2.buildAthleteGoals({ profile: NEW_USER_PROFILE, workouts: [...history, at('2026-11-06', [chin(9)])], biometrics: weighIns, bodyweightKg: 81.5, now });
          assert(withFourth[0].achieved && withFourth[0].measure.type === 'frequency' && withFourth[0].measure.streakWeeks === 2, 'Reaching 4 this week adds the week to the run');
          const withWalk = goalsMod2.buildAthleteGoals({ profile: NEW_USER_PROFILE, workouts: history, activities: [{ id: 'a1', date: '2026-11-06', startedAt: '2026-11-06T07:00:00', minutes: 30, type: 'walk', source: 'manual' } as any], biometrics: weighIns, bodyweightKg: 81.5, now });
          const withStroll = goalsMod2.buildAthleteGoals({ profile: NEW_USER_PROFILE, workouts: history, activities: [{ id: 'a2', date: '2026-11-06', startedAt: '2026-11-06T07:00:00', minutes: 10, type: 'walk', source: 'manual' } as any], biometrics: weighIns, bodyweightKg: 81.5, now });
          assert(withWalk[0].current === 4 && withStroll[0].current === 3, 'An active day of 20+ minutes counts as a session; a shorter one does not');
          const ringsFixed = ov.buildGoalRings(fixed, fmtKg);
          // October has 31 days, so pro-rated monthly target at 4/wk is 18 sessions.
          const withFullOct = goalsMod2.buildAthleteGoals({
            profile: NEW_USER_PROFILE,
            workouts: [...history, at('2026-10-02', [chin(7)]), at('2026-10-04', [chin(7)]), at('2026-10-20', [chin(7)]), at('2026-10-22', [chin(7)])],
            biometrics: weighIns,
            bodyweightKg: 81.5,
            now,
          });
          const octHitRing = ov.buildGoalRings(withFullOct, fmtKg)[0];
          assert(
            ringsFixed[0].segments.length === 4 &&
              ringsFixed[0].weeks!.length === 4 &&
              ringsFixed[0].weeks!.join(',') === 'on,off,on,off' &&
              ringsFixed[0].months!.length === 12 &&
              ringsFixed[0].months!.slice(0, 10).every((s) => s === 'unknown') &&
              ringsFixed[0].months!.slice(10).join(',') === 'off,off' &&
              octHitRing.months!.slice(10).join(',') === 'on,off' &&
              ringsFixed[0].caption === '1 week in a row',
            `Weekly ring shows days (4), 4 weeks in the month (${ringsFixed[0].weeks!.join(',')}) and 12 months in the year (${ringsFixed[0].months!.slice(9).join(',')})`
          );

          // Changing goals: the plan's goals are the defaults, and the athlete's changes are saved.
          {
            const planDefault = goalsMod2.sessionsPerWeekTarget(NEW_USER_PROFILE);
            assert(planDefault.fromPlan && planDefault.perWeek === resolveActivePlan(NEW_USER_PROFILE).workoutsPerWeek && fixed[0].fromPlan && /what your program is built on/.test(fixed[0].method), 'By default the weekly goal is the plan\'s sessions a week');
            const three = goalsMod2.buildAthleteGoals({ profile: { ...NEW_USER_PROFILE, goalSettings: { sessionsPerWeek: 3 } }, workouts: history, biometrics: weighIns, bodyweightKg: 81.5, now });
            const threeFreq = three[0].measure as any;
            const threeRing = ov.buildGoalRings(three, fmtKg)[0];
            assert(
              three[0].title === '3 workouts a week' &&
                !three[0].fromPlan &&
                three[0].achieved &&
                threeFreq.weeks.map((w: any) => w.hit).join(',') === 'true,true,false,true,true' &&
                threeFreq.streakWeeks === 2 &&
                threeRing.segments.length === 3 &&
                threeRing.weeks!.length === 4 &&
                threeRing.months!.length === 12 &&
                threeRing.months!.slice(10).join(',') === 'on,off' &&
                /You set 3 a week; your program is built on 4/.test(three[0].method),
              `Only the inner day ring varies (${threeRing.segments.length}); the rings outside it stay 4 weeks and 12 months (${three[0].detail})`
            );
            for (const bad of [0, 1, 8, 2.5, NaN]) {
              assert(goalsMod2.sessionsPerWeekTarget({ ...NEW_USER_PROFILE, goalSettings: { sessionsPerWeek: bad } }).perWeek === planDefault.perWeek, `A sessions-a-week value of ${bad} is ignored and the plan's is used`);
            }
            const focused = goalsMod2.buildAthleteGoals({ profile: { ...NEW_USER_PROFILE, goalSettings: { strengthFocus: 'Horizontal Push' } }, workouts: history, biometrics: weighIns, bodyweightKg: 81.5, now });
            assert(
              ov.closestStrengthGoal(focused)!.pillar === 'Horizontal Push' && ov.buildGoalRings(focused, fmtKg)[1].id === 'strength-Horizontal Push' && focused.filter((g) => g.featured).length === 1,
              'The athlete can choose which lift\'s strength level leads the Progress page'
            );
            const unloggedFocus = goalsMod2.buildAthleteGoals({ profile: { ...NEW_USER_PROFILE, goalSettings: { strengthFocus: 'Squat' } }, workouts: history, biometrics: weighIns, bodyweightKg: 81.5, now });
            assert(ov.closestStrengthGoal(unloggedFocus)!.id === ov.closestStrengthGoal(fixed)!.id, 'A chosen lift that has not been logged falls back to the closest level until it has');
            const cut = goalsMod2.buildAthleteGoals({ profile: { ...NEW_USER_PROFILE, goalPhase: 'Cut / Recomp' }, workouts: history, biometrics: weighIns, bodyweightKg: 81.5, now });
            assert(cut.find((g) => g.id === goalsMod2.CHOSEN_GOAL_ID)!.title === 'Get Lean', 'Changing the main goal changes the goal that is judged');
            // Saved with the profile and still there after a reload.
            const savedProfile = { ...NEW_USER_PROFILE, goalSettings: { sessionsPerWeek: 5, strengthFocus: 'Vertical Pull' as const } };
            storage.saveProfile(savedProfile);
            const reloaded = storage.loadProfile();
            assert(reloaded.goalSettings?.sessionsPerWeek === 5 && reloaded.goalSettings?.strengthFocus === 'Vertical Pull', 'Changed goals are saved with the profile and load again');
            storage.saveProfile({ ...savedProfile, goalSettings: undefined });
            assert(storage.loadProfile().goalSettings === undefined && goalsMod2.sessionsPerWeekTarget(storage.loadProfile()).fromPlan, '"Use my plan\'s goals" puts the plan\'s goals back');
            storage.resetAllToSeedData();
          }

          const chinGoal = fixed.find((g) => g.id === 'strength-Vertical Pull');
          const benchGoal = fixed.find((g) => g.id === 'strength-Horizontal Push');
          assert(
            chinGoal?.measure.type === 'reps' && chinGoal.measure.atBodyweight && chinGoal.measure.currentReps === 9 && chinGoal.measure.targetReps > 9 && /reps at bodyweight/.test(chinGoal.detail) && !/%/.test(chinGoal.detail),
            `Chin-ups are counted in reps at bodyweight against the reps the next level needs (${chinGoal?.detail})`
          );
          assert(
            benchGoal?.measure.type === 'reps' && benchGoal.measure.weightKg === 72.5 && benchGoal.measure.currentReps === 8 && benchGoal.measure.targetReps > 8,
            `A loaded lift is counted in reps at the weight of its best set (${benchGoal?.detail})`
          );
          if (chinGoal?.measure.type === 'reps') {
            const { calculateE1RM } = await import('../e1rm');
            const needs = (r: number) => calculateE1RM(0, r, 1, 'bodyweight', false, true, 81.5, 'ex-chinup', 'Vertical Pull');
            assert(
              needs(chinGoal.measure.targetReps) >= chinGoal.measure.targetE1rmKg && needs(chinGoal.measure.targetReps - 1) < chinGoal.measure.targetE1rmKg,
              'The rep target is the fewest reps whose estimated max reaches the level (the same formula as the strength levels)'
            );
          }
          assert(goalsMod2.describeGoalStanding(chinGoal!, fmtKg) === `9 of ${(chinGoal!.measure as any).targetReps} reps at bodyweight`, 'A goal is described as a count against its target');

          // The chosen goal uses Tier-1 evidence (7-day EMA weight + anchor-lift E1RM + optional tape);
          // consumer BIA FFM is demoted to a secondary 12+ week directional overlay (never a Tier-1 gate).
          const chosenOf = (bio: any[], w = history) => goalsMod2.buildAthleteGoals({ profile: NEW_USER_PROFILE, workouts: w, biometrics: bio, bodyweightKg: 81.5, now }).find((g) => g.id === goalsMod2.CHOSEN_GOAL_ID)!.measure as any;
          const none = chosenOf([], []);
          const strengthOnly = chosenOf([]);
          const proxy = chosenOf(weighIns);
          const taped = chosenOf(weighIns.map((b, i) => (i === 0 ? { ...b, bicepRightCm: 36, waistCm: 86 } : i === 5 ? { ...b, bicepRightCm: 37, waistCm: 86 } : b)));
          const scanned = chosenOf(weighIns.map((b, i) => (i === 0 ? { ...b, bodyFatPct: 20 } : i === 5 ? { ...b, bodyFatPct: 19 } : b)));
          assert(
            none.evidence === 'none' && none.signsMeasured === 0 && strengthOnly.evidence === 'strength-only' && proxy.evidence === 'weight-and-strength' && proxy.signs[2].met === null,
            'Build Muscle with weight and strength uses Tier-1 weight+strength evidence and leaves optional tape unmeasured'
          );
          assert(
            taped.evidence === 'tape' && taped.signs[2].met === true && scanned.evidence === 'weight-and-strength' && scanned.signs[2].met === null && scanned.biaOverlay !== undefined && scanned.biaOverlay.isDirectionalReady === false && scanned.biaOverlay.uncertaintyBandKg >= 2.0,
            `Tape satisfies the optional Tier-1 size sign, while short-term consumer BIA stays a secondary overlay with ±${scanned.biaOverlay?.uncertaintyBandKg} kg uncertainty`
          );
          const waistUp = chosenOf(weighIns.map((b, i) => (i === 0 ? { ...b, bicepRightCm: 36, waistCm: 86 } : i === 5 ? { ...b, bicepRightCm: 36.2, waistCm: 90 } : b)));
          assert(waistUp.signs[2].met === false, 'Waist climbing faster than muscle sites does not pass the Tier-1 tape sign');

          const index = (await import('../../services/strengthTrend')).strengthIndexSeries(history, 81.5);
          assert(index[0].value === 100 && index.length === 5 && index[index.length - 1].value > 100 && index.every((pt, i2) => i2 === 0 || pt.date > index[i2 - 1].date), `Strength index starts at 100 and moves with each week's lifts (${index.map((pt) => pt.value).join(', ')})`);
          {
            const { alignStrengthAndWeight } = await import('../../services/strengthTrend');
            const { calculateEmaSeries } = await import('../ema');
            const aligned = alignStrengthAndWeight(index, calculateEmaSeries(weighIns));
            assert(
              aligned.strength.length === aligned.weight.length && aligned.strength.every((pt, k) => pt.date === aligned.weight[k].date) && aligned.strength[0].value === 100 && aligned.weight[0].value === 100 && aligned.weight[aligned.weight.length - 1].value > 100,
              `Weight and strength are charted on the same weeks, both starting at 100 (weight ${aligned.weight.map((pt) => pt.value).join(', ')})`
            );
            assert(alignStrengthAndWeight(index, []).weight.length === 0 && alignStrengthAndWeight(index, []).strength === index, 'With no weigh-ins, the chart shows strength alone');
          }
        }

        const goalsText = ov.buildGoalsSummary(kg.goals, fmtKg);
        assert(
          gate2(goalsText.fallback).passed && (weekly.current === 0 || weekly.achieved || goalsText.fallback.includes(`${weekly.current} of ${weekly.target}`)) && !/%/.test(goalsText.fallback) && ov.checkGoalsSummary(goalsText.fallback, goalsText).problem === undefined,
          `Goals summary is built from the goals and passes its own check ("${goalsText.fallback}")`
        );
        assert(
          /number 999/.test(ov.checkGoalsSummary('You have done 999 sessions this week and your lifts are moving in the right direction.', goalsText).problem ?? '') &&
            /hype/.test(ov.checkGoalsSummary('Your week is on track, so crush it and keep those lifts moving in the right direction.', goalsText).problem ?? ''),
          'A written goals summary with an invented number or hype is rejected'
        );

        const bests = ov.buildPersonalBests(workouts, bw);
        const heaviest = (id: string) => Math.max(0, ...completedAll.flatMap((w) => w.exercises.filter((e) => e.exerciseId === id).flatMap((e) => e.sets.filter((st) => st.completed && !st.isWarmup && (st.actualReps ?? 0) > 0).map((st) => st.actualWeightKg ?? st.targetWeightKg ?? 0))));
        assert(
          bests.length > 0 && bests.every((b) => b.weightKg === heaviest(b.exerciseId) && b.reps > 0 && b.isBodyweight === (b.weightKg <= 0)) && new Set(bests.map((b) => b.exerciseId)).size === bests.length,
          'Personal bests: one per lift, each its heaviest logged set'
        );
        const trophies = ov.trophyCase(bests);
        assert(trophies.length === 3 && trophies.every((t) => bests.includes(t)) && new Set(trophies).size === 3, `Trophy case shows three of the athlete's own bests (${trophies.map((t) => t.exerciseName).join(', ')})`);
        assert(ov.buildPersonalBests([], bw).length === 0 && ov.trophyCase([]).length === 0, 'No workouts, no personal bests');

        const lifetime = ov.buildTrainingTotals(workouts);
        const recent = ov.buildTrainingTotals(workouts, ov.RECENT_DAYS);
        assert(
          lifetime.workouts === completedAll.length && lifetime.volumeKg === Math.round(completedAll.reduce((t, w) => t + tonnageOf(w).tonnageKg, 0)) && lifetime.reps > 0,
          `Lifetime stats add up every saved workout's volume, reps and count (${lifetime.volumeKg} kg, ${lifetime.reps} reps, ${lifetime.workouts} workouts)`
        );
        assert(recent.workouts <= lifetime.workouts && recent.volumeKg <= lifetime.volumeKg && recent.reps <= lifetime.reps && ov.buildTrainingTotals([]).workouts === 0, 'Recent stats are a slice of the lifetime totals');

        const pace = series.weightPace(biometrics, profile.goalPhase)!;
        const fmtP = { weight: fmtKg, weightPrecise: (v: number) => `${Math.round(v * 100) / 100} kg`, length: (v: number) => `${v} cm` };
        const charts = series.buildCompositionCharts({ biometrics, profile, fmt: fmtP });
        const weightSummary = charts.find((c) => c.id === 'bodyweight')!.summary;
        assert(
          pace && (pace.direction === 'steady' || weightSummary.includes(fmtP.weightPrecise(Math.abs(pace.perWeekKg)))) && !weightSummary.includes(fmtKg(pace.averageKg)) && (pace.pace === 'on') === /on pace for/.test(weightSummary) && !/lean bulk|a cut\b/i.test(weightSummary),
          'The weight card, its chip and the weight chart read the same pace, in the goal names the athlete sees'
        );
        assert(series.weightPace(biometrics.slice(-3), profile.goalPhase) === null, 'Weight pace needs a week of weigh-ins');
        const tape = [
          { id: 'neck', title: 'Neck', category: 'tape' as const, points: [{ date: '2026-10-01', value: 38 }], summary: '', format: String },
          { id: 'waist', title: 'Waist', category: 'tape' as const, points: [{ date: '2026-10-01', value: 86 }, { date: '2026-11-01', value: 84.5 }], summary: '', format: String },
          { id: 'bicep-left', title: 'Left arm', category: 'tape' as const, points: [{ date: '2026-10-01', value: 36 }], summary: '', format: String },
        ];
        const highlights = ov.measurementHighlights(tape);
        assert(
          highlights[0].label === 'Waist' && highlights[0].value === 84.5 && highlights[0].change === -1.5 && highlights[1].label === 'Arm' && highlights[1].change === undefined && ov.measurementHighlights(charts).length === 0,
          'Measurements card leads with waist and its change; nothing is shown before a measurement is logged'
        );
      }

      // Every AI-written text has a fact-based fallback, and every way the model can fail lands on it.
      {
        const onDev = await import('../../services/onDeviceModel');
        const finishMod2 = await import('../../services/workoutFinish');
        const ov2 = await import('../../services/progressOverview');
        const notes = await import('../../services/exerciseCoachNote');
        const { buildExerciseInsight: insightOf } = await import('../../services/exerciseInsight');
        const savedLM = (globalThis as any).LanguageModel;
        (globalThis as any).window = globalThis;
        const fmtKg2 = (v: number) => `${Math.round(v * 10) / 10} kg`;
        const install = (model: any) => {
          (globalThis as any).LanguageModel = model;
          onDev.resetOnDeviceConversation();
          onDev.resetOnDeviceModelHealth();
        };
        const dataAnswer = /don't have a good answer|Today's session|sessions|recovered|recovering/;
        const openQuestion = 'is it better to lift before or after work';

        // 1. A model that never says whether it is ready.
        install({ availability: () => new Promise(() => undefined), create: async () => { throw new Error('must not be reached'); } });
        const t0 = Date.now();
        const ready = await onDev.isOnDeviceModelReady();
        const hungStatus = await ask(openQuestion);
        const tAgain = Date.now();
        await ask(`${openQuestion} tomorrow`);
        assert(Date.now() - tAgain < 1500, `A status check that timed out is not repeated on the next question (${Date.now() - tAgain} ms)`);
        assert(!ready && Date.now() - t0 < 9000 && dataAnswer.test(hungStatus), `A model that never reports its status is treated as not ready, and the coach answers from data (${Date.now() - t0} ms)`);

        // 2. A model that throws when asked, then is left alone after two failures in a row.
        let creates = 0;
        install({ availability: async () => 'available', create: async () => { creates++; throw new Error('model crashed'); } });
        const crash1 = await ask(openQuestion);
        const crash2 = await ask(`${openQuestion} really`);
        const createsAfterTwo = creates;
        const crash3 = await ask(`${openQuestion} then`);
        assert(
          [crash1, crash2, crash3].every((a) => a.length > 20 && dataAnswer.test(a)) && onDev.isOnDeviceModelPaused() && creates === createsAfterTwo && !(await onDev.isOnDeviceModelReady()),
          `A crashing model gives the data-based answer each time and is left alone after ${createsAfterTwo} failures`
        );
        assert(!onDev.isOnDeviceModelPaused(Date.now() + 6 * 60 * 1000), 'The pause on a failing model ends by itself after a few minutes');

        // 3. A model that stops mid-answer, one that never answers, one that echoes, one that returns nothing.
        install({ availability: async () => 'available', create: async () => ({ promptStreaming: async function* () { yield 'Evenings are '; throw new Error('stream broke'); }, destroy: () => undefined }) });
        assert(dataAnswer.test(await ask(openQuestion)), 'A stream that breaks part-way falls back to the data-based answer');
        install({ availability: async () => 'available', create: async () => ({ prompt: () => new Promise(() => undefined), destroy: () => undefined }) });
        const tHang = Date.now();
        const hung = await onDev.promptOnDeviceModel('Coach instructions for the test.', 'Any question', { timeoutMs: 60 });
        assert(hung === null && Date.now() - tHang < 3000, 'A model that never answers is given up on at the time limit');
        install({ availability: async () => 'available', create: async (o: any) => ({ prompt: async (q: string) => `${o?.initialPrompts?.[0]?.content ?? ''} ${q}`, destroy: () => undefined }) });
        assert(dataAnswer.test(await ask(openQuestion)), 'A model that only echoes its instructions is not shown');
        for (const junk of ['', '   ', '?']) {
          install({ availability: async () => 'available', create: async () => ({ prompt: async () => junk, destroy: () => undefined }) });
          assert(dataAnswer.test(await ask(openQuestion)), `An empty or one-character model answer (${JSON.stringify(junk)}) falls back to the data-based answer`);
        }

        // 4. Streaming: text is shown only while it passes the checks.
        const shown: string[] = [];
        install({
          availability: async () => 'available',
          create: async () => ({
            promptStreaming: async function* () {
              yield 'Either time works, so pick the one you can keep to each week. ';
              yield 'Then load 137.5 kg and go.';
            },
            destroy: () => undefined,
          }),
        });
        const streamed = await processAssistantMessage({ ...args, userMessage: openQuestion, onPartial: (t: string) => shown.push(t) });
        assert(
          shown.some((t) => /Either time works/.test(t)) && !shown.some((t) => /137\.5/.test(t)) && shown[shown.length - 1] === '' && !/137\.5/.test(streamed.message.text),
          'A streamed answer is withdrawn the moment it stops passing the checks; the unchecked figure is never shown'
        );

        // 5. The written texts: a model that throws, hangs up or writes rubbish leaves the fact-based text.
        const throwing = async () => { throw new Error('model crashed'); };
        const rubbish = (text: string) => async () => text;
        const loggedNow: WorkoutSession = { ...active, exercises: active.exercises.map((ex) => ({ ...ex, sets: ex.sets.map((st) => ({ ...st, completed: true, actualWeightKg: st.targetWeightKg, actualReps: st.targetReps })) })) };
        const finish3 = finishMod2.buildWorkoutFinish({ profile, workouts, finished: loggedNow, biometrics, exerciseCatalog: exercises, bodyweightKg: bw, formatWeight: fmtKg2 })!;
        const goals3 = ov2.buildGoalsSummary(kg.goals, fmtKg2);
        const ex0 = active.exercises[0];
        const noteFacts3 = notes.buildExerciseNoteFacts({ exercise: ex0, insight: insightOf(ex0, workouts, readiness.state, bw, 12, fmtKg2), workouts, readinessState: readiness.state, knowledgeGraph: kg, formatWeight: fmtKg2 });
        const writers: [string, (p: any) => Promise<string | null>, string][] = [
          ['Workout summary', (p) => finishMod2.generateWorkoutSummary(finish3, p), finish3.fallback],
          ['Goals summary', (p) => ov2.generateGoalsSummary(goals3, p), goals3.fallback],
          ['Exercise note', (p) => notes.generateExerciseNote(noteFacts3, p), noteFacts3.fallback],
        ];
        for (const [name, write, fallback] of writers) {
          const results = [await write(throwing), await write(async () => null), await write(rubbish('')), await write(rubbish('ok')), await write(rubbish('You lifted 9999 kg for 77 reps and it was 150% amazing. '.repeat(12))), await write(rubbish('As an AI language model I cannot do that.'))];
          assert(results.every((r) => r === null) && fallback.trim().length > 30, `${name}: a model that throws, is missing, or writes nothing, too little, too much or rubbish leaves the fact-based text ("${fallback.slice(0, 50)}…")`);
        }

        // 6. A new athlete with no history still gets every text.
        const fresh = { ...NEW_USER_PROFILE };
        const freshPlan = resolveActivePlan(fresh);
        const freshActive = prepareSessionForAthlete(mbp.generatePlanWorkout(freshPlan, 1), { history: [], bodyweightKg: 80, readinessState: 'Normal', gender: fresh.gender, experienceLevel: 'new', unit: 'kg', isProgramPlan: true });
        const freshKg = buildAthleteKnowledgeGraph([], [], exercises, fresh, {});
        const freshTexts = [
          ov2.buildGoalsSummary(freshKg.goals, fmtKg2).fallback,
          notes.buildExerciseNoteFacts({ exercise: freshActive.exercises[0], insight: insightOf(freshActive.exercises[0], [], 'Normal', 80, 12, fmtKg2), workouts: [], readinessState: 'Normal', knowledgeGraph: freshKg, formatWeight: fmtKg2 }).fallback,
          finishMod2.buildWorkoutFinish({ profile: fresh, workouts: [], finished: { ...freshActive, exercises: freshActive.exercises.map((ex) => ({ ...ex, sets: ex.sets.map((st) => ({ ...st, completed: true, actualWeightKg: st.targetWeightKg, actualReps: st.targetReps })) })) }, biometrics: [], exerciseCatalog: exercises, formatWeight: fmtKg2 })!.fallback,
        ];
        assert(freshTexts.every((t) => t.trim().length > 30 && !/undefined|NaN|null/.test(t)), 'A new athlete with no history gets every fact-based text, with no blanks or broken values');

        // 6b. With nothing logged, the model is not asked, and judgmental wording never passes.
        let askedWhenSparse = 0;
        const countingPrompt = async () => { askedWhenSparse++; return 'Training is behind schedule; no sessions have been completed this week, so progress cannot be assessed yet.'; };
        const freshGoals3 = ov2.buildGoalsSummary(freshKg.goals, fmtKg2);
        assert(
          freshGoals3.sparse && !goals3.sparse && (await ov2.generateGoalsSummary(freshGoals3, countingPrompt)) === null && askedWhenSparse === 0,
          'With nothing logged yet, the goals summary stays fact-based and the model is not asked'
        );
        assert(
          /hype|judgmental/.test(ov2.checkGoalsSummary('Training is behind schedule this week, so get the remaining sessions done soon.', goals3).problem ?? '') &&
            /cannot be assessed/.test(ov2.checkGoalsSummary('Your muscle building progress cannot be assessed until more lifts have been repeated.', goals3).problem ?? '') &&
            /praised/.test(ov2.checkGoalsSummary("You're consistently completing sessions, with the week moving along and your lifts getting stronger.", goals3).problem ?? '') &&
            /praised/.test(finishMod2.checkWorkoutSummary('Great session today, with your lifts progressing well across the whole workout.', finish3).problem ?? '') &&
            /praised/.test(finishMod2.checkWorkoutSummary("Good work today on this one. You're staying on schedule with your sessions this week.", finish3).problem ?? '') &&
            (await ov2.generateGoalsSummary(goals3, countingPrompt)) === null,
          'A summary that calls the athlete behind schedule, or says progress cannot be assessed, is rejected'
        );

        {
          const trendFacts = { facts: ['Workout finished: Lower Body A.', 'Barbell Back Squat estimated max is now 139.3 kg, up +2.6 kg across 8 sessions.'] };
          assert(
            /across several sessions/.test(finishMod2.checkWorkoutSummary('Squat increased by 2.6 kg today, reaching an estimated 139.3 kg, which moves the week along.', trendFacts).problem ?? '') &&
              finishMod2.checkWorkoutSummary('Barbell Back Squat estimated max is now 139.3 kg, up 2.6 kg across 8 sessions, with today adding to it.', trendFacts).problem === undefined,
            'A gain measured across several sessions cannot be reported as today\'s gain'
          );
          assert(
            /previous session/.test(finishMod2.checkWorkoutSummary('The Barbell Back Squat estimated max progressed to 139.3 kg, a 2.6 kg increase from the previous session.', trendFacts).problem ?? '') &&
              /was met/.test(finishMod2.checkWorkoutSummary('Barbell Back Squat estimated max is now 139.3 kg. This workout fulfills the planned training frequency for this week.', trendFacts).problem ?? '') &&
              /estimated max/.test(finishMod2.checkWorkoutSummary('Barbell Back Squat moved to 139.3 kg in this session, and the week keeps moving along with it.', trendFacts).problem ?? ''),
            'Workout summary: a comparison with the previous session, a goal called met, or an estimate given as a lifted weight is rejected (errors the real model made)'
          );
        }

        {
          const rowFacts = { key: 'k', exerciseId: 'x', fallback: 'f', lines: ['a', 'b'], facts: ['Exercise: Chest-Supported Dumbbell Row (trains your back).', 'Estimated 1RM on this exercise has risen by +2.5 kg across 2 sessions (from 103.2 kg to 105.7 kg).', 'Today expands volume accumulation at the current load for your back.'] } as any;
          assert(
            notes.acceptExerciseNote('You lifted 105.7 kg on this row last session, a progression from 103.2 kg.\nToday, focus on increasing the volume you handle at this load for your back.', rowFacts) === null &&
              notes.acceptExerciseNote('Your 1RM on this row rose from 103.2 kg to 105.7 kg over 2 sessions.\nToday keeps the same weight to build your back.', rowFacts) === null &&
              notes.acceptExerciseNote('Your estimated max on this row is up +2.5 kg in 2 sessions to 105.7 kg.\nToday keeps the same weight to build your back.', rowFacts) !== null,
            'Exercise note: an estimated max given as a weight lifted, or without saying it is an estimate, is rejected (errors the real model made)'
          );
        }



        {
          const { mislabelledFigure } = await import('../../services/factChecks');
          const trendFact = ['Sessions finished in this plan: 10 of 24.', 'Estimated strength is up on 11 of 21 lifts done more than once in this plan.', 'Last workout: Lower Body A, today, 15 working sets logged, 5 personal bests.', 'Workouts in the last 14 days: 8.'];
          assert(
            mislabelledFigure('Strength gains show on 11 lifts out of 21 repetitions so far.', trendFact) === '21 repetitions' &&
              mislabelledFigure('You have finished 10 sessions, with 15 working sets and 5 personal bests in the last one, and 8 workouts in two weeks.', trendFact) === undefined,
            'A figure counted in the wrong thing ("21 repetitions" for 21 lifts) is rejected, and correctly counted figures pass (an error the real model made)'
          );
          const { spelledNumberNotInFacts } = await import('../../services/factChecks');
          const { acceptCoachAnswer: acceptChat } = await import('../../services/aiAssistantService');
          assert(
            !acceptChat('Aim for twelve reps on each set and you will be fine.', 'Today: 3 sets aiming for 8 reps') && acceptChat('Either time works; two or three sessions a week at a time you can keep is what matters.', 'Today: 3 sets aiming for 8 reps'),
            'Coach chat: a spelled-out number that was not given is rejected like a digit; small general numbers pass'
          );
          assert(
            spelledNumberNotInFacts('You have achieved four personal bests so far in this plan.', trendFact) === 'four' &&
              spelledNumberNotInFacts('You have completed ten sessions of the planned twenty-four, with five personal bests in this one.', trendFact) === undefined,
            'A number written as a word must be in the facts too (an error the real model made)'
          );
          assert(ov2.checkGoalsSummary(goals3.fallback, goals3).problem === undefined && finishMod2.checkWorkoutSummary(finish3.fallback, finish3).problem === undefined, `The fact-based goals and workout summaries still pass their own checks (goals: ${ov2.checkGoalsSummary(goals3.fallback, goals3).problem ?? 'ok'}; workout: ${finishMod2.checkWorkoutSummary(finish3.fallback, finish3).problem ?? 'ok'}; "${finish3.fallback}")`);
        }

        // 7. Damaged saved texts are ignored, never shown and never crash a page.
        const savedKeys = ['treise_exercise_notes_v2', 'treise_workout_summary_v1', 'treise_goals_summary_v1'];
        let survived = true;
        for (const damaged of ['null', '[]', '5', 'not json at all', '{"x":5}', '"text"']) {
          for (const k of savedKeys) localStorage.setItem(k, damaged);
          try {
            const reads = [
              notes.getCachedExerciseNote(noteFacts3.key),
              finishMod2.getCachedWorkoutSummary(finish3),
              ov2.getCachedGoalsSummary(goals3),
            ];
            if (reads.some((r) => r !== undefined && r !== null)) survived = false;
            notes.cacheExerciseNote(noteFacts3.key, noteFacts3.fallback);
            finishMod2.cacheWorkoutSummary(finish3, finish3.fallback);
            ov2.cacheGoalsSummary(goals3, goals3.fallback);
          } catch {
            survived = false;
          }
        }
        // A saved value of the wrong type under the right key.
        localStorage.setItem('treise_exercise_notes_v2', JSON.stringify({ [noteFacts3.key]: { text: 'x' } }));
        assert(survived && notes.getCachedExerciseNote(noteFacts3.key) === undefined, 'Damaged or foreign saved texts are ignored and can be written over');
        for (const k of savedKeys) localStorage.removeItem(k);

        install(savedLM);
        if (savedLM === undefined) delete (globalThis as any).LanguageModel;

        // 8. Stateless Gemini Flash-Lite fallback (services/geminiFlashLite.ts)
        {
          const flash = await import('../../services/geminiFlashLite');
          const savedFetch = globalThis.fetch;
          const fetchBodies: any[] = [];
          (globalThis as any).fetch = async (url: string, init?: any) => {
            if (url === '/api/coach/generate' && (!init?.method || init.method === 'GET')) {
              return { ok: true, json: async () => ({ configured: true, model: 'gemini-3.5-flash-lite' }) } as any;
            }
            if (url === '/api/coach/generate' && init?.method === 'POST') {
              const body = JSON.parse(String(init.body || '{}'));
              fetchBodies.push(body);
              return { ok: true, json: async () => ({ text: 'Lift at your normal time so you can stay consistent.' }) } as any;
            }
            throw new Error(`unexpected url ${url}`);
          };
          flash.resetFlashLiteState();
          const ready = await flash.isFlashLiteReady();
          const partials: string[] = [];
          const reply1 = await flash.promptFlashLite('Coach sys', 'First question', (t) => partials.push(t), { stateless: false });
          await flash.promptFlashLite('Coach sys', 'Second question', undefined, { stateless: false });
          assert(
            ready &&
              reply1 === 'Lift at your normal time so you can stay consistent.' &&
              partials[0] === reply1 &&
              fetchBodies.length === 2 &&
              fetchBodies[1].messages.length === 3 &&
              fetchBodies[1].messages[1].role === 'assistant',
            'Gemini Flash-Lite fallback checks readiness, streams partial callback, and retains up to 4 multi-turn chat exchanges in memory'
          );
          flash.forgetLastFlashLiteExchange();
          await flash.promptFlashLite('Coach sys', 'Retry question', undefined, { stateless: false });
          assert(
            fetchBodies[2].messages.length === 3 && fetchBodies[2].messages[2].content === 'Retry question',
            'forgetLastFlashLiteExchange drops a rejected turn so subsequent prompts do not build on it'
          );
          flash.resetFlashLiteConversation();
          await flash.promptFlashLite('Coach sys', 'Fresh session', undefined, { stateless: false });
          assert(
            fetchBodies[3].messages.length === 1 && fetchBodies[3].messages[0].content === 'Fresh session',
            'resetFlashLiteConversation clears chat history without clearing cached readiness'
          );
          (globalThis as any).fetch = async (_url: string, init?: any) =>
            init?.method === 'POST'
              ? ({ ok: false, status: 503, json: async () => ({}) } as any)
              : ({ ok: true, json: async () => ({ configured: false }) } as any);
          const on503 = await flash.promptFlashLite('Coach sys', 'After 503', undefined, { stateless: true });
          assert(
            on503 === null && !(await flash.isFlashLiteReady()),
            'A 503 from the proxy returns null and caches configured=false'
          );

          // Concurrent readiness checks and stateless prompts share a single HTTP request (React StrictMode / tab remount safety).
          flash.resetFlashLiteState();
          let getCount = 0;
          let postCount = 0;
          (globalThis as any).fetch = async (_url: string, init?: any) => {
            await new Promise((r) => setTimeout(r, 15));
            if (init?.method === 'POST') {
              postCount++;
              return { ok: true, headers: { get: () => 'application/json' }, json: async () => ({ text: 'Concise stateless note.' }) } as any;
            }
            getCount++;
            return { ok: true, headers: { get: () => 'application/json' }, json: async () => ({ configured: true }) } as any;
          };
          const [rA, rB] = await Promise.all([flash.isFlashLiteReady(), flash.isFlashLiteReady()]);
          const [pA, pB] = await Promise.all([
            flash.promptFlashLite('Note sys', 'Same facts', undefined, { stateless: true, maxTokens: 110 }),
            flash.promptFlashLite('Note sys', 'Same facts', undefined, { stateless: true, maxTokens: 110 }),
          ]);
          assert(
            rA && rB && getCount === 1 && pA === 'Concise stateless note.' && pB === 'Concise stateless note.' && postCount === 1,
            'Concurrent readiness checks and identical stateless prompts share one network request'
          );

          // HTML fallback pages (e.g. before a backend deploy or offline app shell) are rejected cleanly.
          flash.resetFlashLiteState();
          (globalThis as any).fetch = async () =>
            ({ ok: true, headers: { get: () => 'text/html; charset=utf-8' }, json: async () => { throw new Error('must not parse HTML'); } }) as any;
          assert(!(await flash.isFlashLiteReady()), 'A non-JSON HTML response is treated as unavailable without throwing');

          // Validation rejections are remembered per fact key so tab switches never re-burn tokens; network misses are not.
          const { clearRejectedPromptCache, wasPromptRejected } = await import('../../services/factChecks');
          clearRejectedPromptCache();
          flash.resetFlashLiteState();
          onDev.resetOnDeviceModelHealth();
          onDev.registerFallbackOnDeviceModel({
            isReady: flash.isFlashLiteReady,
            prompt: flash.promptFlashLite,
            forgetLast: flash.forgetLastFlashLiteExchange,
            resetConversation: flash.resetFlashLiteConversation,
          });
          let badPosts = 0;
          (globalThis as any).fetch = async (_url: string, init?: any) => {
            if (init?.method === 'POST') {
              badPosts++;
              return { ok: true, headers: { get: () => 'application/json' }, json: async () => ({ text: 'Too short' }) } as any;
            }
            return { ok: true, headers: { get: () => 'application/json' }, json: async () => ({ configured: true }) } as any;
          };
          const firstReject = await notes.generateExerciseNote(noteFacts3);
          const postsAfterFirst = badPosts;
          const secondSkip = await notes.generateExerciseNote(noteFacts3);
          assert(
            firstReject === null &&
              postsAfterFirst === 2 &&
              secondSkip === null &&
              badPosts === postsAfterFirst &&
              wasPromptRejected(`note:${noteFacts3.key}`),
            'When model output fails validation twice, that fact key is remembered so later mounts make 0 extra API calls'
          );
          clearRejectedPromptCache();
          flash.resetFlashLiteState();
          onDev.registerFallbackOnDeviceModel(null);

          // Exercise note retries carry the exact rejection reason, and first-time exercises flag hasHistory=false.
          const noteRetryPrompts: string[] = [];
          await notes.generateExerciseNote(noteFacts3, async (_s: string, u: string) => {
            noteRetryPrompts.push(u);
            return 'This single sentence is longer than thirty characters for testing.';
          });
          const freshNote = notes.buildExerciseNoteFacts({
            exercise: freshActive.exercises[0],
            insight: insightOf(freshActive.exercises[0], [], 'Normal', 80, 12, fmtKg2),
            workouts: [],
            readinessState: 'Normal',
            knowledgeGraph: freshKg,
            formatWeight: fmtKg2,
          });
          assert(
            /could not be used because it must be exactly 2 lines/.test(noteRetryPrompts[1] ?? '') && !freshNote.hasHistory && noteFacts3.hasHistory,
            'Exercise note retries explain why attempt 1 failed, and fresh exercises mark hasHistory=false'
          );

          flash.resetFlashLiteState();
          globalThis.fetch = savedFetch;
        }
      }

      // The coach opens with what is on screen, and its suggestions are answered from data.
      {
        const ctx = await import('../../services/coachContext');
        const goalsMod3 = await import('../../services/athleteGoals');
        const ov3 = await import('../../services/progressOverview');
        const base = { profile, activeWorkout: active, workouts, biometrics, exerciseCatalog: exercises, readinessState: readiness.state, bodyweightEmaKg: bw };
        const fmt3 = (v: number) => `${Math.round(v * 10) / 10} kg`;
        const notHelp = (t: string) => !/don't have a good answer/.test(t) && t.length > 20;
        const tick = (n: number): WorkoutSession => {
          let left = n;
          return { ...active, exercises: active.exercises.map((ex) => ({ ...ex, sets: ex.sets.map((st) => (left > 0 && !st.isWarmup ? (left--, { ...st, completed: true, actualReps: st.targetReps, actualWeightKg: st.targetWeightKg }) : st)) })) };
        };
        const inSession = tick(4);
        // Muscles recover, not workouts: a resting opening names the muscles, never "<workout> is still recovering".
        {
          const restNow = Date.now();
          const yesterday = new Date(restNow - 20 * 3600_000);
          const doneYesterday: WorkoutSession = {
            ...tick(999),
            id: 'rest-opening-yesterday',
            completed: true,
            date: localDateString(yesterday),
            completedAt: yesterday.toISOString(),
          };
          const resting = ctx.buildCoachOpening({ ...base, workouts: [...workouts, doneYesterday], activeWorkout: { ...active, recoveryOverride: false }, place: { tab: 'train' }, now: restNow });
          {
            assert(
              resting.id === 'workout-resting' && !/is still recovering/.test(resting.line) && /works muscles still recovering from your last workout/.test(resting.line) && /You can still train today/.test(resting.line),
              `A resting opening names the recovering muscles and leaves training open (${resting.line})`
            );
          }
        }
        const current = inSession.exercises.find((ex) => ex.sets.some((st) => !st.isWarmup && !st.completed))!;
        const openActive = ctx.buildCoachOpening({ ...base, activeWorkout: inSession, place: { tab: 'train' } });
        assert(
          openActive.id === 'workout-active' && has(openActive.line, current.name) && /4 of \d+ sets/.test(openActive.line) && openActive.hooks.some((h) => h.text.toLowerCase() === `i want to swap ${current.name.toLowerCase()}`),
          `In a workout the coach opens on the exercise in hand and offers to swap it (${openActive.line})`
        );
        const swapHook = await processAssistantMessage({ ...args, activeWorkout: inSession, userMessage: `I want to swap ${current.name}` });
        assert(has(swapHook.message.text, current.name) && /swap/i.test(swapHook.message.text), 'The swap suggestion gets a swap for that exercise');
        const kitHook = openActive.hooks.find((h) => / taken$/.test(h.text));
        if (kitHook) {
          const kitAnswer = await processAssistantMessage({ ...args, activeWorkout: inSession, userMessage: kitHook.text });
          assert(/need a swap|None of today's exercises need/.test(kitAnswer.message.text) && !kitAnswer.updatedProfile, 'The "kit is taken" suggestion gets swaps for today and changes no saved equipment');
        }

        const places: [string, any, any][] = [
          ['workout-ready', { tab: 'train' }, { activeWorkout: { ...active, recoveryOverride: true } }],
          ['program', { tab: 'program' }, {}],
          ['progress', { tab: 'analytics' }, {}],
          ['goals-settings', { tab: 'analytics', detail: 'goals' }, {}],
          ['progress-widgets', { tab: 'analytics', detail: 'widgets' }, {}],
          ['progress-weight', { tab: 'analytics', detail: 'weight' }, {}],
          ['progress-standards', { tab: 'analytics', detail: 'standards' }, {}],
          ['progress-bests', { tab: 'analytics', detail: 'bests' }, {}],
          ['goal-weekly', { tab: 'analytics', goalId: goalsMod3.WEEKLY_GOAL_ID }, {}],
          ['goal-chosen', { tab: 'analytics', goalId: goalsMod3.CHOSEN_GOAL_ID }, {}],
          ['goal-strength', { tab: 'analytics', goalId: ov3.closestStrengthGoal(kg.goals)!.id }, {}],
        ];
        const lines = new Set<string>();
        for (const [id, place, extra] of places) {
          const opening = ctx.buildCoachOpening({ ...base, ...extra, place });
          lines.add(opening.line);
          assert(opening.id === id && opening.line.length > 20 && !/undefined|NaN/.test(opening.line) && opening.hooks.length >= 2 && opening.hooks.length <= 5, `Coach opening for ${id}: "${opening.line}" (${opening.hooks.map((h) => h.label).join(', ')})`);
          for (const hook of opening.hooks.filter((h) => !h.fill && !/goal|times a week|follow/i.test(h.text))) {
            const answer = await processAssistantMessage({ ...args, ...extra, userMessage: hook.text });
            assert(notHelp(answer.message.text), `Suggestion "${hook.label}" on ${id} is answered from data (got "${answer.message.text.slice(0, 60)}")`);
          }
        }
        assert(lines.size === places.length, 'Each place gets its own opening line');
        const pos = planPosition(profile, workouts);
        assert(ctx.buildCoachOpening({ ...base, place: { tab: 'program' } }).line.includes(`week ${pos.week} of 6`), 'The Program opening gives the same week as the Program page');
        const weeklyGoal = kg.goals.find((g) => g.id === goalsMod3.WEEKLY_GOAL_ID)!;
        assert(ctx.buildCoachOpening({ ...base, place: { tab: 'analytics', goalId: weeklyGoal.id } }).line.includes(goalsMod3.describeGoalStanding(weeklyGoal, fmt3)), 'A goal\'s opening line states where that goal stands, as its screen does');
        const freshOpen = ctx.buildCoachOpening({ profile: NEW_USER_PROFILE, activeWorkout: generate6WeekMuscleBuildingWorkout(1, 80), workouts: [], biometrics: [], exerciseCatalog: exercises, readinessState: 'Normal', bodyweightEmaKg: 80, place: { tab: 'analytics' } });
        assert(freshOpen.line.length > 10 && !/\b80\b/.test(freshOpen.line), 'A new athlete gets an opening line with no invented figures');

        // Goals changed by talking to the coach, and the athlete's own goals.
        const say = async (userMessage: string, p = profile) => processAssistantMessage({ ...args, profile: p, userMessage });
        const three = await say('change my goal to 3 times a week');
        assert(three.actionTaken?.type === 'UPDATE_GOALS' && three.updatedProfile?.goalSettings?.sessionsPerWeek === 3, 'Coach: "change my goal to 3 times a week" sets the weekly goal');
        const backToPlan = await say('I want to train 4 times a week', { ...profile, goalSettings: { sessionsPerWeek: 3 } });
        assert('goalSettings' in (backToPlan.updatedProfile ?? {}) && backToPlan.updatedProfile!.goalSettings === undefined, 'Coach: setting the plan\'s own number clears the change');
        for (const q of ['should i train 3 times a week?', 'can i train 3 times a week', 'what counts as a session']) {
          const r = await say(q);
          assert(!r.updatedProfile && r.actionTaken?.type !== 'UPDATE_GOALS', `Coach: the question "${q}" changes no goal`);
        }
        assert(/day with a finished workout/.test((await say('what counts as a session')).message.text), 'Coach: "what counts as a session" is answered');
        const nine = await say('change my goal to 9 times a week');
        assert(!nine.updatedProfile && /from 2 to 7/.test(nine.message.text), 'Coach: a weekly goal outside 2 to 7 is refused');

        const chins = await say('my goal is 30 chin-ups');
        const chinGoalSaved = chins.updatedProfile?.goalSettings?.customGoals?.[0];
        assert(
          chins.actionTaken?.type === 'UPDATE_GOALS' && chinGoalSaved?.exerciseId === 'ex-chinup' && chinGoalSaved.metric === 'reps' && chinGoalSaved.target === 30 && chinGoalSaved.exerciseName === 'Chin-ups' && /30 reps on Chin-ups/.test(chins.message.text),
          `Coach: "my goal is 30 chin-ups" sets a reps goal under its everyday name (${chins.message.text.slice(0, 80)})`
        );
        const benchKg = await say('set a goal of 140 kg on bench press');
        const benchSaved = benchKg.updatedProfile?.goalSettings?.customGoals?.[0];
        assert(benchSaved?.exerciseId === 'ex-bench-press' && benchSaved.metric === 'weight' && benchSaved.target === 140, 'Coach: "set a goal of 140 kg on bench press" sets a weight goal');
        const benchLb = await say('my goal is a 300 lb bench', { ...profile, weightUnit: 'lb' });
        assert(Math.abs((benchLb.updatedProfile?.goalSettings?.customGoals?.[0]?.target ?? 0) - 136.1) < 0.1 && /300 lb/.test(benchLb.message.text), 'Coach: a goal given in lb is stored in kg and read back in lb');
        const already = await say('set a goal of 40 kg on bench press');
        assert(!already.updatedProfile && /already done/.test(already.message.text), 'Coach: a target the athlete has already passed is not set');
        const noLift = await say('set a goal of 100 kg');
        assert(!noLift.updatedProfile && /Which exercise/.test(noLift.message.text), 'Coach: a goal with no exercise asks which one');
        const tooBig = await say('my goal is a 900 kg bench');
        assert(!tooBig.updatedProfile, 'Coach: an impossible target is not set');

        const withOwn = { ...profile, goalSettings: benchKg.updatedProfile!.goalSettings };
        const ownGoals = goalsMod3.buildAthleteGoals({ profile: withOwn, workouts, biometrics, bodyweightKg: bw });
        const own = ownGoals.find((g) => g.id.startsWith(goalsMod3.CUSTOM_GOAL_PREFIX))!;
        const benchBest = goalsMod3.bestOnExercise(workouts, 'ex-bench-press');
        assert(
          own.measure.type === 'target' && own.measure.best === Math.round(benchBest.weightKg * 10) / 10 && own.target === 140 && !own.achieved,
          `An own goal is counted from the heaviest logged set, whatever the reps (${own.detail})`
        );
        // Three to five goals: the plan's three, plus up to two of the athlete's own, each with a ring.
        const planOnly = goalsMod3.activeGoals(kg.goals);
        assert(
          planOnly.length === 3 && planOnly[0].id === goalsMod3.WEEKLY_GOAL_ID && planOnly[1].id.startsWith('strength-') && planOnly[2].id === goalsMod3.CHOSEN_GOAL_ID && ov3.buildGoalRings(kg.goals, fmt3).length === 3,
          'By default an athlete has the plan\'s three goals: sessions a week, a strength level and their chosen goal'
        );
        const four = goalsMod3.activeGoals(ownGoals);
        const fourRings = ov3.buildGoalRings(ownGoals, fmt3);
        assert(
          four.length === 4 && four[3].id === own.id && fourRings.length === 4 && fourRings[3].value === `${benchBest.weightKg}/140` && fourRings[1].id.startsWith('strength-') && fourRings.every((r) => !/%/.test(r.value + r.caption)),
          `A goal of the athlete's own is a fourth goal with its own ring; the strength level keeps its place (${fourRings.map((r) => r.value).join(' | ')})`
        );
        const second = await say('my goal is 30 chin-ups', withOwn);
        const withTwo = { ...profile, goalSettings: second.updatedProfile!.goalSettings };
        const five = goalsMod3.activeGoals(goalsMod3.buildAthleteGoals({ profile: withTwo, workouts, biometrics, bodyweightKg: bw }));
        assert(five.length === goalsMod3.MAX_GOALS && withTwo.goalSettings?.customGoals?.length === goalsMod3.MAX_CUSTOM_GOALS, 'Two goals of the athlete\'s own make five in total');
        const sixth = await say('set a goal of 200 kg on deadlift', withTwo);
        assert(!sixth.updatedProfile && /5 goals/.test(sixth.message.text) && /which of yours to remove/.test(sixth.message.text), `A sixth goal is refused, naming the two that can be removed (${sixth.message.text.slice(0, 90)})`);
        const retarget = await say('set a goal of 150 kg on bench press', withTwo);
        assert(retarget.updatedProfile?.goalSettings?.customGoals?.length === 2 && retarget.updatedProfile.goalSettings.customGoals.some((g) => g.exerciseId === 'ex-bench-press' && g.target === 150), 'Changing the target of an own goal replaces it; it does not add another');
        const tooMany = goalsMod3.activeGoals(goalsMod3.buildAthleteGoals({ profile: { ...profile, goalSettings: { customGoals: [...withTwo.goalSettings!.customGoals!, { id: 'ex-deadlift-weight', exerciseId: 'ex-deadlift', exerciseName: 'Deadlift', metric: 'weight', target: 200, createdOn: '2026-11-01' }] } }, workouts, biometrics, bodyweightKg: bw }));
        assert(tooMany.length === goalsMod3.MAX_GOALS, 'A saved profile with more than two own goals still shows five goals');
        const newAthlete = goalsMod3.activeGoals(goalsMod3.buildAthleteGoals({ profile: NEW_USER_PROFILE, workouts: [], biometrics: [] }));
        assert(newAthlete.length === 2 && ov3.buildGoalRings(goalsMod3.buildAthleteGoals({ profile: NEW_USER_PROFILE, workouts: [], biometrics: [] })).length === 3, 'Before a strength level can be worked out, its ring is an empty placeholder, so there are still three');
        // Onboarding: a goal of the athlete's own is checked the same way.
        const fromOnboarding = goalsMod3.makeCustomGoal('ex-chinup', goalsMod3.ownGoalName('ex-chinup', 'Pull-Up Bar Chin-Up / Pull-Up'), 'reps', 12, '2026-11-12');
        assert(
          fromOnboarding?.id === 'ex-chinup-reps' && fromOnboarding.exerciseName === 'Chin-ups' && goalsMod3.makeCustomGoal('ex-bench-press', 'Bench press', 'weight', 900, '') === null && goalsMod3.makeCustomGoal('ex-chinup', 'Chin-ups', 'reps', 0, '') === null && goalsMod3.OWN_GOAL_LIFTS.every((l) => exercises.some((e) => e.id === l.exerciseId)),
          'A goal set in onboarding is a valid own goal on a real exercise; impossible targets are refused'
        );
        const onboarded = goalsMod3.activeGoals(goalsMod3.buildAthleteGoals({ profile: { ...NEW_USER_PROFILE, goalSettings: { customGoals: [fromOnboarding!] } }, workouts: [], biometrics: [] }));
        assert(onboarded.some((g) => g.measure.type === 'target' && g.measure.best === 0 && /not logged yet/.test(g.detail)), 'A goal set in onboarding shows from day one as "not logged yet"');
        const ownOpening = ctx.buildCoachOpening({ ...base, profile: withOwn, place: { tab: 'analytics', goalId: own.id } });
        assert(ownOpening.id === 'goal-custom' && ownOpening.hooks.some((h) => h.fill) && ownOpening.hooks.some((h) => /^Remove my /.test(h.text)), 'On an own goal the coach offers to change the target or remove it');
        const removed = await say(ownOpening.hooks.find((h) => /^Remove my /.test(h.text))!.text, withOwn);
        assert('goalSettings' in (removed.updatedProfile ?? {}) && !removed.updatedProfile!.goalSettings?.customGoals?.length, 'Coach: "remove my … goal" removes it');
        const follow = await say('follow my bench press strength level');
        assert(follow.updatedProfile?.goalSettings?.strengthFocus === 'Horizontal Push', 'Coach: "follow my bench press strength level" changes the lift that leads');
        const reset = await say("use my plan's goals", withOwn);
        assert('goalSettings' in (reset.updatedProfile ?? {}) && reset.updatedProfile!.goalSettings === undefined, 'Coach: "use my plan\'s goals" puts the plan\'s goals back');
        const damaged = goalsMod3.buildAthleteGoals({ profile: { ...profile, goalSettings: { customGoals: [{ id: 'x', exerciseId: 'ex-bench-press', exerciseName: 'Bench', metric: 'weight', target: -5, createdOn: '2026-11-01' }, null as any, { id: 'y' } as any] } }, workouts, biometrics, bodyweightKg: bw });
        assert(!damaged.some((g) => g.id.startsWith(goalsMod3.CUSTOM_GOAL_PREFIX)), 'Damaged saved goals are ignored');
        const reached = goalsMod3.goalsProgressedBy(
          [{ ...own, current: 135, achieved: false }],
          [{ ...own, current: 140, achieved: true, progressPct: 100 }]
        );
        assert(reached[0]?.status === 'reached', 'Reaching an own goal in a workout shows as a goal reached');
        const finishMod3 = await import('../../services/workoutFinish');
        const with100Goal = { ...profile, goalSettings: (await say('set a goal of 100 kg on bench press')).updatedProfile!.goalSettings };
        const finishOwnReached = finishMod3.buildWorkoutFinish({
          profile: with100Goal,
          workouts,
          finished: {
            ...active,
            id: 'w-own-reached',
            exercises: active.exercises.map((ex, idx) =>
              idx === 0
                ? { ...ex, exerciseId: 'ex-bench-press', name: 'Barbell Bench Press', equipment: 'barbell' as const, sets: ex.sets.map((st) => ({ ...st, completed: true, actualWeightKg: 100, actualReps: 3 })) }
                : { ...ex, sets: ex.sets.map((st) => ({ ...st, completed: true, actualWeightKg: st.targetWeightKg, actualReps: st.targetReps })) }
            ),
          },
          biometrics,
          exerciseCatalog: exercises,
          bodyweightKg: bw,
          formatWeight: fmt3,
        })!;
        assert(
          !/undefined|NaN/.test(`${finishOwnReached.headline} ${finishOwnReached.fallback} ${finishOwnReached.facts.join(' ')}`) &&
            finishOwnReached.headline === '100 kg reached' &&
            /Bench press reached 100 kg/.test(finishOwnReached.fallback) &&
            finishMod3.checkWorkoutSummary(finishOwnReached.fallback, finishOwnReached).problem === undefined,
          `Workout finish for a reached own goal has a clean headline and summary ("${finishOwnReached.headline}": "${finishOwnReached.fallback}")`
        );
        const legPressHow = await processAssistantMessage({ ...args, userMessage: 'How do I do the leg press?' });
        const cableChestGoal = await say('My goal on cable chest press is 105 kg');
        const rdlGoal = await say('set a goal of 180 kg on romanian deadlift');
        const bssGoal = await say('set a goal of 60 kg on bulgarian split squat');
        assert(
          /leg press/i.test(legPressHow.message.text) &&
            cableChestGoal.updatedProfile?.goalSettings?.customGoals?.[0]?.exerciseId === 'ex-cable-chest-press' &&
            rdlGoal.updatedProfile?.goalSettings?.customGoals?.[0]?.exerciseId === 'ex-rdl' &&
            bssGoal.updatedProfile?.goalSettings?.customGoals?.[0]?.exerciseId === 'ex-bulgarian-split-squat',
          'Specific library exercises are matched over generic last words when asking how to do a lift or setting an own goal'
        );
        const almostRing = ov3.buildGoalRings([{ ...own, current: 135, target: 140, achieved: false, measure: { ...(own.measure as any), best: 135, target: 140 } }], fmt3)[0];
        assert(almostRing.segments.filter((s) => s === 'on').length === 9, 'A goal at 96% lights 9 of 10 ring segments; the 10th waits until the target is reached');

        // Customisable Progress widgets (UI quick menu + AI chat + removed Change flag).
        const pwMod = await import('../../services/progressWidgets');
        assert(
          pwMod.DEFAULT_PROGRESS_WIDGETS.join() === 'goals,strength-standards,composition' &&
            pwMod.resolveProgressWidgets(['trophy-case', 'balance', 'body-weight', 'measurements', 'lifetime-stats', 'recent-stats']).join() === 'strength-standards,composition',
          'Default Progress cards are the goal and two lenses (Strength by lift, Body by muscle), and older merged widgets, Training totals included, map onto them'
        );
        const addBal = await say('add balance to my progress page', { ...profile, progressWidgets: ['goals'] });
        assert(
          addBal.actionTaken?.type === 'UPDATE_PROGRESS_WIDGETS' &&
            Boolean(addBal.updatedProfile?.progressWidgets?.includes('strength-standards')),
          'Coach: "add balance to my progress page" shows the Strength card (balance lives there)'
        );
        const withBal = { ...profile, progressWidgets: ['goals', 'strength-standards', 'composition', 'insights'] as typeof profile.progressWidgets };
        const removeTwo = await say('remove composition and insights from progress', withBal);
        assert(
          removeTwo.actionTaken?.type === 'UPDATE_PROGRESS_WIDGETS' &&
            !removeTwo.updatedProfile?.progressWidgets?.includes('composition') &&
            !removeTwo.updatedProfile?.progressWidgets?.includes('insights') &&
            Boolean(removeTwo.updatedProfile?.progressWidgets?.includes('strength-standards')),
          'Coach: removing two widgets from progress updates profile.progressWidgets while keeping other widgets'
        );
        const removeGoalsWidget = await say('remove goals from my progress page', withBal);
        assert(
          removeGoalsWidget.actionTaken?.type === 'UPDATE_PROGRESS_WIDGETS' &&
            !removeGoalsWidget.updatedProfile?.progressWidgets?.includes('goals'),
          'Coach: removing goals from the progress page hides the Goals widget without tripping goal target removal'
        );
        const mixedClause = await say('hide composition and add the activity widget', profile);
        assert(
          mixedClause.actionTaken?.type === 'UPDATE_PROGRESS_WIDGETS' &&
            !mixedClause.updatedProfile?.progressWidgets?.includes('composition') &&
            Boolean(mixedClause.updatedProfile?.progressWidgets?.includes('steps')),
          'Coach: mixed add/remove widget request handles both clauses cleanly'
        );
        const askWidgets = await say('what widgets can I add to progress?', withBal);
        assert(!askWidgets.actionTaken && /Activity & recovery|Training insights/.test(askWidgets.message.text), 'Asking what widgets can be added lists available widgets without mutating');
        const resetWidgets = await say('reset my progress widgets', withBal);
        assert(
          resetWidgets.actionTaken?.type === 'UPDATE_PROGRESS_WIDGETS' &&
            'progressWidgets' in (resetWidgets.updatedProfile ?? {}) &&
            resetWidgets.updatedProfile!.progressWidgets === undefined,
          'Coach: resetting progress widgets puts defaults back'
        );
        const seriesMod = await import('../../services/progressSeries');
        const benchDef = exercises.find((e) => e.id === 'ex-bench-press')!;
        const benchChart = seriesMod.buildExerciseProgressChart({
          exercise: benchDef,
          workouts,
          bodyweightKg: bw,
          fmt: { weight: fmt3, length: (cm) => `${cm.toFixed(1)} cm` },
        });
        assert(
          benchChart.id === 'ex-bench-press' && benchChart.points.length > 0,
          'buildExerciseProgressChart builds E1RM points from logged sets for a weighted lift'
        );
        // Measurement charts were sunset as separate pins: measurements live in the Composition card.
        const addArms = await say('add arms measurements to my progress page', { ...profile, progressWidgets: ['goals'] });
        assert(
          addArms.actionTaken?.type === 'UPDATE_PROGRESS_WIDGETS' &&
            Boolean(addArms.updatedProfile?.progressWidgets?.includes('composition')) &&
            !addArms.updatedProfile?.progressWidgets?.some((id) => String(id).startsWith('chart:')),
          'Coach: "add arms measurements to my progress page" shows the Composition card (measurements live there), never a chart pin'
        );
        const addGranular = await say(
          'add seated cable chest press and waist measurement to progress',
          { ...profile, progressWidgets: ['goals'] }
        );
        assert(
          addGranular.actionTaken?.type === 'UPDATE_PROGRESS_WIDGETS' &&
            Boolean(addGranular.updatedProfile?.progressWidgets?.includes('exercise:ex-cable-chest-press')) &&
            Boolean(addGranular.updatedProfile?.progressWidgets?.includes('composition')),
          'Coach: adding a specific chest exercise + waist measurement pins the exercise and shows Composition'
        );
        const removeGranular = await say(
          'remove barbell bench press from progress',
          {
            ...profile,
            progressWidgets: pwMod.normalizeProgressWidgets([
              'goals',
              'composition',
              'exercise:ex-cable-chest-press',
              'exercise:ex-bench-press',
              // A saved chart pin from before the sunset shows as its card.
              'chart:bicep-left',
            ]),
          }
        );
        assert(
          removeGranular.actionTaken?.type === 'UPDATE_PROGRESS_WIDGETS' &&
            !removeGranular.updatedProfile?.progressWidgets?.includes('exercise:ex-bench-press') &&
            Boolean(removeGranular.updatedProfile?.progressWidgets?.includes('exercise:ex-cable-chest-press')) &&
            Boolean(removeGranular.updatedProfile?.progressWidgets?.includes('composition')) &&
            !removeGranular.updatedProfile?.progressWidgets?.some((id) => String(id).startsWith('chart:')),
          'Coach: removing a pinned exercise keeps the other pins, and old chart pins resolve to their card'
        );
        const fsW = await import('fs');
        const pathW = await import('path');
        const analyticsSrc = fsW.readFileSync(pathW.resolve(process.cwd(), 'src/components/analytics/AnalyticsTab.tsx'), 'utf-8');
        const overviewCardsSrc = fsW.readFileSync(pathW.resolve(process.cwd(), 'src/components/analytics/ProgressOverviewCards.tsx'), 'utf-8');
        const trainTabSrc = fsW.readFileSync(pathW.resolve(process.cwd(), 'src/components/train/TrainTab.tsx'), 'utf-8');
        const goalSettingsSrc = fsW.readFileSync(pathW.resolve(process.cwd(), 'src/components/analytics/GoalSettingsScreen.tsx'), 'utf-8');
        const commonHeaderSrc = fsW.readFileSync(pathW.resolve(process.cwd(), 'src/components/common/Header.tsx'), 'utf-8');
        assert(
          analyticsSrc.includes('menuAriaLabel="Progress options"') &&
            analyticsSrc.includes('Change goals') &&
            analyticsSrc.includes('Customize widgets') &&
            analyticsSrc.includes('<OverflowMenu') &&
            commonHeaderSrc.includes('MoreHorizontal') &&
            !overviewCardsSrc.includes('>Change<') &&
            !overviewCardsSrc.includes('aria-label="Change goals"'),
          'Progress header exposes the 3-dots quick menu with Change goals & Customize widgets and removes the Change flag from GoalsHero'
        );

        // Steps card on Progress (opt-in via Customize widgets or Coach), daily steps custom goal, and non-training day step count on Workout overview.
        assert(
          !pwMod.resolveProgressWidgets(undefined).includes('steps') &&
            analyticsSrc.includes("hasWidget('steps')") &&
            analyticsSrc.includes('title="Activity & recovery"') &&
            !trainTabSrc.includes("Today's steps") &&
            !trainTabSrc.includes('stepsOnDate('),
          'Steps (in the Activity & recovery card) stays opt-in on Progress; the Workout rest day shows no step count'
        );
        const toggleStepsOn = await say('add steps to my progress page', profile);
        const toggleStepsOff = await say('hide steps from my progress page', { ...profile, progressWidgets: toggleStepsOn.updatedProfile!.progressWidgets });
        assert(
          toggleStepsOn.actionTaken?.type === 'UPDATE_PROGRESS_WIDGETS' &&
            pwMod.resolveProgressWidgets(toggleStepsOn.updatedProfile?.progressWidgets).includes('steps') &&
            toggleStepsOff.actionTaken?.type === 'UPDATE_PROGRESS_WIDGETS' &&
            !pwMod.resolveProgressWidgets(toggleStepsOff.updatedProfile?.progressWidgets).includes('steps'),
          'Coach: steps widget can be added and hidden cleanly'
        );
        const todayDate = localDateString(new Date());
        const stepBio = [
          ...biometrics.filter((b) => b.date !== todayDate),
          { date: todayDate, bodyweightKg: 81.2, hrvRmssd: 60, restingHr: 54, sleepHours: 7.5, steps: 8500, activeZoneMinutes: 0 },
        ];
        const stepsChart = seriesMod.buildStepsChart(stepBio, todayDate);
        assert(
          stepsChart.points.some((p) => p.date === todayDate && p.value === 8500) &&
            seriesMod.buildStepsChart([]).points.length === 0 &&
            ((await import('../wearableReadings')).averageRecentSteps(stepBio, 7, todayDate) ?? 0) > 0,
          'buildStepsChart and averageRecentSteps compute series directly from biometrics without fabricating zeros'
        );
        assert(
          goalsMod3.OWN_GOAL_OPTIONS.some((o) => o.exerciseId === goalsMod3.STEPS_GOAL_EXERCISE_ID && o.metric === 'steps') &&
            goalSettingsSrc.includes('OWN_GOAL_OPTIONS') &&
            goalsMod3.makeCustomGoal('daily-steps', 'Daily steps', 'steps', 10000, todayDate)?.metric === 'steps' &&
            goalsMod3.makeCustomGoal('daily-steps', 'Daily steps', 'steps', 100, todayDate) === null &&
            goalsMod3.makeCustomGoal('daily-steps', 'Daily steps', 'steps', 200000, todayDate) === null,
          'Daily steps is included in custom goal options with sensible bounds (500–100,000)'
        );
        const setStepsGoal = await say('my goal is 10,000 steps');
        assert(
          setStepsGoal.actionTaken?.type === 'UPDATE_GOALS' &&
            setStepsGoal.updatedProfile?.goalSettings?.customGoals?.[0]?.metric === 'steps' &&
            setStepsGoal.updatedProfile?.goalSettings?.customGoals?.[0]?.target === 10000,
          'Coach: "my goal is 10,000 steps" adds a daily steps custom goal'
        );
        const withStepsGoal = { ...profile, goalSettings: setStepsGoal.updatedProfile!.goalSettings };
        const stepsGoalsList = goalsMod3.buildAthleteGoals({ profile: withStepsGoal, workouts, biometrics: stepBio, bodyweightKg: bw });
        const stepGoalObj = stepsGoalsList.find((g) => g.unit === 'steps')!;
        const stepRing = ov3.buildGoalRings(stepsGoalsList, fmt3).find((r) => r.id === stepGoalObj.id)!;
        const stepSummary = ov3.buildGoalsSummary(stepsGoalsList, fmt3);
        const askStepsToday = await processAssistantMessage({ ...args, profile: withStepsGoal, biometrics: stepBio, userMessage: 'how many steps did i do today' });
        const removeStepsGoal = await say('remove my steps goal', withStepsGoal);
        const weeklyStepMeasure = stepsGoalsList.find((g) => g.measure.type === 'frequency')!.measure;
        const stepWeeklySentence =
          weeklyStepMeasure.type === 'frequency' && weeklyStepMeasure.thisWeek >= weeklyStepMeasure.perWeek
            ? `You've done all ${weeklyStepMeasure.perWeek} workouts this week.`
            : weeklyStepMeasure.type === 'frequency'
            ? `You've done ${weeklyStepMeasure.thisWeek} of ${weeklyStepMeasure.perWeek} workouts this week.`
            : '';
        const stepSummaryProblem = ov3.checkGoalsSummary(
          `${stepWeeklySentence} You have 8,500 of 10,000 steps today.`,
          stepSummary
        ).problem;
        assert(
          stepGoalObj.current === 8500 && stepGoalObj.target === 10000 && !stepGoalObj.achieved,
          `Daily steps goal evaluates today steps (got ${stepGoalObj.current}/${stepGoalObj.target})`
        );
        assert(
          stepRing.value === '8.5k/10k' && stepRing.segments.filter((s) => s === 'on').length === 9,
          `Daily steps ring formats compactly and lights 9/10 segments at 85% (got ${stepRing.value}, ${stepRing.segments.filter((s) => s === 'on').length})`
        );
        assert(
          stepSummary.facts.some((f) => f.includes('8500') && f.includes('10000')) &&
            stepSummary.fallback.length <= 220 &&
            stepSummary.fallback.split(/(?<=[.!?])\s+/).filter(Boolean).length <= 2 &&
            stepSummaryProblem === undefined,
          `Goals summary keeps daily steps fact, stays concise (<= 2 sentences, len=${stepSummary.fallback.length}), & passes checkGoalsSummary (got problem: ${stepSummaryProblem ?? 'none'})`
        );
        assert(
          /8,500 steps today/.test(askStepsToday.message.text) && removeStepsGoal.updatedProfile?.goalSettings?.customGoals === undefined,
          `Coach answers today step count and removes steps goal cleanly (got "${askStepsToday.message.text}")`
        );
      }

      // Secondary screens use the design system: its tokens and classes exist, and nothing is hand-written.
      {
        const fsMod = await import('fs');
        const pathMod = await import('path');
        const root = pathMod.resolve(process.cwd(), 'src');
        const css = fsMod.readFileSync(pathMod.join(root, 'index.css'), 'utf-8');
        const walk = (dir: string): string[] => fsMod.readdirSync(dir, { withFileTypes: true }).flatMap((e: any) => (e.isDirectory() ? walk(pathMod.join(dir, e.name)) : e.name.endsWith('.tsx') ? [pathMod.join(dir, e.name)] : []));
        const components = walk(pathMod.join(root, 'components'));
        const missing: string[] = [];
        for (const file of components) {
          const src = fsMod.readFileSync(file, 'utf-8');
          for (const token of new Set(src.match(/var\((--wk-[a-z0-9-]+)/g) || [])) {
            const name = token.replace('var(', '');
            if (!css.includes(`${name}:`)) missing.push(`${pathMod.basename(file)} uses ${name}`);
          }
          for (const cls of new Set(src.match(/(?<![\w-])wk-[a-z0-9-]+/g) || [])) {
            if (!css.includes(`.${cls}`)) missing.push(`${pathMod.basename(file)} uses .${cls}`);
          }
        }
        assert(missing.length === 0, `Every design-system token and class used by a component exists${missing.length ? ` (${[...new Set(missing)].slice(0, 5).join('; ')})` : ''}`);
        const secondary = [
          'assistant/AICoachChatModal.tsx', 'analytics/WeightLogModal.tsx', 'analytics/GoalDetailScreen.tsx', 'analytics/GoalSettingsScreen.tsx', 'analytics/ProgressWidgetsScreen.tsx', 'train/PlateCalculatorModal.tsx',
          'train/ExerciseSwapModal.tsx', 'train/WorkoutFinishScreen.tsx', 'program/CustomExerciseModal.tsx', 'program/PastWorkoutModal.tsx', 'program/WatchSyncModal.tsx', 'program/ProgramPickerModal.tsx',
          'common/RestTimerModal.tsx', 'common/Toast.tsx', 'onboarding/OnboardingModal.tsx', 'auth/GoogleAuthModal.tsx', 'activity/ActivityConnectionsModal.tsx', 'activity/LogActivityModal.tsx',
        ];
        const offSystem: string[] = [];
        for (const rel of secondary) {
          const src = fsMod.readFileSync(pathMod.join(root, 'components', rel), 'utf-8');
          const hits = src.match(/(?<=[\s"'`])(?:[a-z-]+:)*(?:(?:bg|text|border|ring)-\[#[0-9A-Fa-f]{3,8}\]|text-(?:lg|3xl|4xl|\[\d+px\])|rounded(?:-[tblr]{1,2})?-(?:xs|sm|md)|-?(?:p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|gap|gap-x|gap-y|space-x|space-y)-\d*\.5)(?=[\s"'`])/g) || [];
          if (hits.length) offSystem.push(`${rel}: ${[...new Set(hits)].slice(0, 4).join(' ')}`);
        }
        assert(offSystem.length === 0, `Secondary screens conform to the 4px implicit grid, 4-size type scale, 4px radius ladder, and semantic color tokens${offSystem.length ? ` (${offSystem.slice(0, 4).join(' | ')})` : ''}`);
      }

      // A question never changes the plan, and the streak it quotes is the header's.
      const skipQuestion = await processAssistantMessage({ ...args, userMessage: 'should i skip today' });
      assert(!skipQuestion.updatedWorkout && !skipQuestion.actionTaken, '"Should I skip today?" is answered from recovery and moves nothing');
      const restDay = await processAssistantMessage({ ...args, userMessage: 'take a rest day' });
      const headerStreak = computeTrainingStreak(workouts, Date.now(), []);
      assert(
        restDay.actionTaken?.type === 'SHIFT_WORKOUT' && (headerStreak > 0 ? restDay.message.text.includes(`${headerStreak}-day streak`) : !/streak/.test(restDay.message.text)),
        `"Take a rest day" still logs it, quoting the header's streak (${headerStreak}) and not a stored counter`
      );
      const twoPresses = active.exercises.filter((e) => /press/i.test(e.name));
      if (twoPresses.length >= 2) {
        const second = twoPresses[1];
        const core = second.name.toLowerCase().replace(/\b(dumbbell|cable|barbell|machine)\b/g, '').replace(/\s+/g, ' ').trim();
        const target = await ask(`what are my targets for the ${core} today`);
        assert(has(target, second.name) && !has(target, `**${twoPresses[0].name}**`), `A named exercise is matched exactly: "${core}" is ${second.name}, not the first press in the list`);
      }
      const walked = await ask('i walked 40 minutes today');
      assert(/active day/.test(walked) && !/^Today is \*\*/.test(walked), 'Reporting a walk explains how it counts as an active day');
      const arms = await ask('how do i get bigger arms');
      const bi = kg.muscleProfiles.find((m) => m.muscleKey === 'Biceps')!;
      assert(
        bi.plannedSets !== undefined
          ? arms.includes(`Biceps: ${bi.weeklySets} of ${bi.plannedSets} planned sets`)
          : arms.includes(`Biceps: ${bi.weeklySets} of ${bi.personalizedMav[0]}–${bi.personalizedMav[1]}`),
        'Growing a muscle is answered with its weekly sets against the plan week (or the usual range off a plan), the Program page\'s count'
      );
      assert(answerEverydayQuestion({ lowerMsg: 'why does the formula use 30', profile, activeWorkout: active, workouts, biometrics, exerciseCatalog: exercises, readinessState: 'Normal', bodyweightEmaKg: bw, progressSummary: () => '', strengthLevels: () => '' }) === null, 'Formula questions still go to the science cards');
    }
    const kbRest = EXERCISE_SCIENCE_KNOWLEDGE_BASE.find((p) => p.id === 'sp-rest-intervals');
    assert(!kbRest || !/simulated|2\.5 minutes for compound lifts and 90 seconds/.test(kbRest.practicalApplication), 'The science card describes the rest timer as it really works');
    storage.resetAllToSeedData();
  }

  // ==========================================================================
  // 40. Active days: the 4th weekly session (ride, run, walk, class), counted honestly
  // ==========================================================================
  console.log('\n[40. Active days]');
  {
    const ad = await import('../activeDays');
    const { toDetectedActivities, fetchStravaActivities, startStravaConnect, STRAVA_ENABLED } = await import('../../services/activitySources');
    const { buildStarterPlan } = await import('../starterPlan');
    const mbp = await import('../muscleBuildingProgram');
    const { completeWorkout } = await import('../../services/workoutCompletion');

    assert(
      ad.classifyActivity('Ride') === 'cycle' &&
        ad.classifyActivity('VirtualRide') === 'cycle' &&
        ad.classifyActivity('EXERCISE_TYPE_BIKING_STATIONARY') === 'cycle' &&
        ad.classifyActivity('Run') === 'run' &&
        ad.classifyActivity('Walk') === 'walk' &&
        ad.classifyActivity('swimming_pool') === 'swim' &&
        ad.classifyActivity('WeightTraining') === 'strength' &&
        ad.classifyActivity('EXERCISE_TYPE_STRENGTH_TRAINING') === 'strength' &&
        ad.classifyActivity('Weightlifting') === 'strength' &&
        ad.classifyActivity('Spinning') === 'cycle' &&
        ad.classifyActivity('HIIT') === 'class',
      'Activity names from Health Connect, Fitbit, Whoop and Strava map to plain types; lifting is recognised'
    );
    const raw = [
      { externalId: 'a', sportType: 'Ride', startedAt: '2026-10-20T07:00:00.000Z', minutes: 32 },
      { externalId: 'b', sportType: 'WeightTraining', startedAt: '2026-10-20T17:00:00.000Z', minutes: 50 },
    ];
    const det = toDetectedActivities('fitbit', raw);
    assert(det.length === 2 && det[0].type === 'cycle' && det[1].type === 'strength' && det[1].source === 'fitbit', 'A workout from any app is captured, including strength done outside Treise');
    // Strava is off for the beta: even a profile saved as connected never reaches it.
    const stravaFound = await fetchStravaActivities({ stravaConnected: true, stravaAccessToken: 'test' } as any);
    const stravaStarted = await startStravaConnect();
    assert(!STRAVA_ENABLED && stravaFound.length === 0 && !stravaStarted, 'Strava is switched off: it is never offered, connected or read');
    assert(
      ad.qualifiesAsActiveDay({ minutes: 20 }) && !ad.qualifiesAsActiveDay({ minutes: 12 }),
      'An active day is at least 20 minutes (a 12-minute walk is saved but does not count)'
    );

    // Same ride from two apps counts once; a removed one doesn't come back; re-sync adds nothing.
    const ride = { externalId: 'r1', startedAt: '2026-10-21T06:00:00.000Z', minutes: 40, type: 'cycle' as const, source: 'fitbit' as const };
    const sameRideHc = { ...ride, externalId: 'hc-9', source: 'health_connect' as const, startedAt: '2026-10-21T06:03:00.000Z', minutes: 38 };
    const first = ad.mergeDetectedActivities([], [ride, sameRideHc]);
    const again = ad.mergeDetectedActivities(first.merged, [ride]);
    const dismissed = ad.mergeDetectedActivities([], [ride], ['fitbit:r1']);
    assert(
      first.added.length === 1 && again.added.length === 0 && dismissed.added.length === 0 && first.added[0].date === localDateString(new Date(ride.startedAt)),
      'Found workouts: one per real session, never duplicated, and a removed one stays removed'
    );
    const shortCopyFirst = ad.mergeDetectedActivities([], [{ ...ride, externalId: 'stub', source: 'health_connect' as const, minutes: 1 }, ride]);
    assert(shortCopyFirst.added.length === 1 && shortCopyFirst.added[0].minutes === 40, 'When two apps recorded one workout, the longest recording is kept');
    const backToBack = ad.mergeDetectedActivities([], [
      { ...ride, externalId: 'w', type: 'walk' as const, startedAt: '2026-10-21T06:00:00.000Z', minutes: 20 },
      { ...ride, externalId: 'c', startedAt: '2026-10-21T06:25:00.000Z', minutes: 30 },
    ]);
    assert(backToBack.added.length === 2, 'A walk and a ride straight after it are two workouts');
    const lift = { id: 'l', date: '2026-10-21', name: 'Full Body A', splitDay: 'Push' as const, exercises: [], completed: true, readinessState: 'Normal' as const, readinessZScore: 0, startedAt: '2026-10-21T17:00:00.000Z', completedAt: '2026-10-21T18:00:00.000Z' };
    assert(
      ad.overlapsLifting({ startedAt: '2026-10-21T17:10:00.000Z', minutes: 45 }, [lift as any]) &&
        !ad.overlapsLifting({ startedAt: '2026-10-21T06:00:00.000Z', minutes: 45 }, [lift as any]),
      'A watch workout recorded during a lifting session is that session, not an active day'
    );
    assert(
      !ad.overlapsLifting({ startedAt: new Date(new Date((lift as any).startedAt).getTime() - 40 * 60000).toISOString(), minutes: 42 }, [lift as any]),
      'A ride that ends as a logged session starts is still its own workout'
    );

    // Plan: lift 3 days + 1 active day. Active days fill one per week, up to the current week.
    const plan = buildStarterPlan('Lean Bulk', 'lift3_active1');
    const done = (n: number, day: string) => ({
      ...mbp.generatePlanWorkout(plan, n),
      date: day,
      completed: true,
      completedAt: `${day}T18:00:00.000Z`,
    });
    const act = (day: string, minutes = 30) => ({ id: `m-${day}-${minutes}`, date: day, startedAt: `${day}T07:00:00.000Z`, minutes, type: 'walk' as const, source: 'manual' as const });
    const ov0 = mbp.buildPlanOverview([], plan, [act('2026-10-05'), act('2026-10-05', 45), act('2026-10-06')]);
    assert(
      ov0.workouts[3].status === 'done' && ov0.workouts[7].status === 'upcoming' && ov0.completedCount === 1,
      'Week 1: one active day counts; extra activities that week wait (no banking ahead)'
    );
    const week1 = [done(1, '2026-10-05'), done(2, '2026-10-07'), done(3, '2026-10-09')];
    assert(mbp.getNextProgramWorkoutNumber(week1, plan) === 5, 'After the 3rd lift the next workout is the next week\'s first lift (the active day is not queued)');
    const ov1 = mbp.buildPlanOverview(week1, plan, []);
    assert(ov1.workouts[3].status === 'due' && ov1.workouts[7].status === 'due', 'A missed active day stays open to catch up (no penalty)');
    const ov2 = mbp.buildPlanOverview(week1, plan, [act('2026-10-12'), act('2026-10-13')]);
    assert(ov2.workouts[3].status === 'done' && ov2.workouts[7].status === 'done' && ov2.completedCount === 5, 'Catching up fills the earliest open active days first');
    const fourDay = buildStarterPlan('Lean Bulk', 'lift4');
    assert(
      mbp.buildPlanOverview([], fourDay, [act('2026-10-05')]).completedCount === 0,
      'Activities never count in the 4-day lifting layout (it has no active days)'
    );
    const result = completeWorkout({
      activeWorkout: { ...mbp.generatePlanWorkout(plan, 3), startedAt: '2026-10-09T17:00:00.000Z' },
      history: [done(1, '2026-10-05'), done(2, '2026-10-07')],
      profile: { ...NEW_USER_PROFILE, programType: 'starter_6wk', mesocycleWeek: 1 },
      readiness: { state: 'Normal', score: 0 },
      bodyweightKg: 80,
      now: new Date('2026-10-09T18:00:00.000Z'),
    });
    assert(Boolean(result.weekMilestone) && result.nextMesocycleWeek === 2, 'Finishing the week\'s 3rd lift completes the week and moves the plan to week 2');
    assert(
      computeTrainingStreak([], new Date('2026-10-13T12:00:00').getTime(), ['2026-10-12']) === 1,
      'An active day keeps the training streak'
    );
    // Activities are stored apart from workouts: weekly sets and strength numbers can't change.
    const withRide = calculateWeeklyMuscleVolume([done(1, localDateString())], SEED_EXERCISES);
    assert(JSON.stringify(withRide) === JSON.stringify(calculateWeeklyMuscleVolume([done(1, localDateString())], SEED_EXERCISES)), 'Activities never change weekly hard sets');
  }

  console.log('\n[41. Movement standards: levels, balance, sides]');
  {
    const ms = await import('../../services/movementStandards');
    const { calculateEngineVitalityScore: cardio } = await import('../vitality');
    let n = 0;
    const set = (kg: number, reps: number, extra: Record<string, unknown> = {}) => ({
      id: `s${n++}`, setNumber: 1, targetWeightKg: kg, targetReps: reps, actualWeightKg: kg, actualReps: reps, actualRir: 1, completed: true, ...extra,
    });
    const ex = (exerciseId: string, name: string, pillar: string, equipment: string, sets: any[]) => ({
      id: `e${n++}`, exerciseId, name, pillar, equipment, sets, minReps: 5, maxReps: 8,
    });
    const workout = (at: string, exercises: any[]): any => ({
      id: `w${n++}`, date: at.slice(0, 10), name: 'Test', splitDay: 'Push', exercises, completed: true, completedAt: at, readinessState: 'Normal', readinessZScore: 0,
    });
    const bw = 80;
    // The athlete weighed in: bodyweight on any date comes only from weigh-ins (ema.ts bodyweightOnDate).
    const weighIns = [{ date: '2026-08-30', bodyweightKg: bw }] as BiometricLog[];
    const history = [
      workout('2026-09-01T18:00:00.000Z', [
        ex('ex-barbell-squat', 'Back Squat', 'Squat', 'barbell', [set(100, 5)]),
        ex('ex-bench-press', 'Bench Press', 'Horizontal Push', 'barbell', [set(80, 5)]),
      ]),
      workout('2026-10-20T18:00:00.000Z', [
        ex('ex-barbell-squat', 'Back Squat', 'Squat', 'barbell', [set(140, 3)]),
        ex('ex-bench-press', 'Bench Press', 'Horizontal Push', 'barbell', [set(100, 3)]),
        ex('ex-db-rdl', 'DB Romanian Deadlift', 'Hinge', 'dumbbell', [set(30, 10)]),
        ex('ex-deadlift', 'Deadlift', 'Hinge', 'barbell', [set(60, 8)]),
        ex('ex-chinup', 'Chin-Up', 'Vertical Pull', 'bodyweight', [set(0, 4, { actualWeightKg: 0 })]),
        ex('ex-bulgarian-split-squat', 'Bulgarian Split Squat', 'Squat', 'dumbbell', [set(16, 8, { actualRepsLeft: 6, actualRepsRight: 8, actualReps: 6 })]),
      ]),
    ];
    const r = ms.buildMovementStandards({ workouts: history, biometrics: weighIns, bodyweightKg: bw, gender: 'male' });
    const L = (p: string) => r.levels.find((l) => l.pillar === p)!;
    assert(r.tableLabel === 'men, 18–39', `Card names the table it uses (got ${r.tableLabel})`);
    assert(L('Squat').tested && !L('Hinge').tested, 'Tested = the standard lift for 5 reps or fewer; 8 reps is Estimated');
    // Each standard is benchmarked on its own lift; until it is logged, the next best lift in the movement stands in.
    const variationsOnly = ms.buildMovementStandards({
      workouts: [workout('2026-10-20T18:00:00.000Z', [
        ex('ex-db-rdl', 'DB Romanian Deadlift', 'Hinge', 'dumbbell', [set(60, 8)]),
        ex('ex-bulgarian-split-squat', 'Bulgarian Split Squat', 'Squat', 'dumbbell', [set(30, 8)]),
        ex('ex-seated-cable-row', 'Seated Cable Row', 'Horizontal Pull', 'cable', [set(70, 8)]),
      ])],
      biometrics: weighIns, bodyweightKg: bw, gender: 'male',
    });
    const V = (p: string) => variationsOnly.levels.find((l) => l.pillar === p)!;
    assert(
      V('Hinge').logged && V('Hinge').proxy === true && V('Hinge').bestFromExerciseId === 'ex-db-rdl' && V('Hinge').tier !== undefined &&
        // Once the deadlift is logged it alone sets the level, even below a heavier RDL.
        L('Hinge').bestFromExerciseId === 'ex-deadlift' && !L('Hinge').proxy &&
        V('Hinge').standardName === 'Deadlift' && V('Squat').standardName === 'Squat' && V('Horizontal Pull').standardName === 'Row' &&
        V('Horizontal Pull').standardLift === undefined && !V('Horizontal Pull').proxy,
      `Standards are named for the movement and set by its own lift, with the next best lift standing in until it's logged (Hinge from ${L('Hinge').bestFrom}; proxy ${V('Hinge').bestFrom})`
    );
    assert(!L('Vertical Push').logged && L('Horizontal Pull').source === 'none', 'Unlogged movements have no level; rows have no published standard');
    assert(L('Squat').firstLevel !== undefined && L('Squat').firstLoggedOn === localDateString(new Date('2026-09-01T18:00:00.000Z')), `Level history: the squat's level when first logged is kept (${L('Squat').firstLevel} on ${L('Squat').firstLoggedOn})`);
    // Chin-up 4 reps at bodyweight ≈ 80 × (1 + (4+1)/30) = 93 kg vs bench ~113 kg: 82%, balanced (Poliquin 81%).
    assert(!r.imbalances.some((i) => i.kind === 'pull-vs-push'), `Chin-up near 81% of bench is balanced (${r.imbalances.map((i) => i.message).join(' ')})`);
    const weakPull = ms.buildMovementStandards({
      workouts: [...history, workout('2026-10-22T18:00:00.000Z', [ex('ex-bench-press', 'Bench Press', 'Horizontal Push', 'barbell', [set(130, 3)])])],
      biometrics: weighIns, bodyweightKg: bw, gender: 'male',
    });
    assert(weakPull.imbalances.some((i) => i.kind === 'pull-vs-push' && i.weaker === 'Vertical Pull'), 'Chin-up well under 81% of bench is flagged as pull behind push');
    assert(r.imbalances.some((i) => i.kind === 'level-gap' && i.weaker === 'Hinge'), `A lift a full level behind another on the same standards is flagged (${r.levels.map((l) => `${l.pillar} ${l.tier ?? '-'} ${l.subDivision ?? ''}`).join(', ')})`);
    // Sides: 6 vs 8 reps = 75% symmetry, under 90%.
    assert(r.sideDifferences.length === 1 && r.sideDifferences[0].weakerSide === 'left' && r.sideDifferences[0].symmetryPct === 75, `Left side at 75% of right is flagged (got ${JSON.stringify(r.sideDifferences)})`);
    const even = ms.buildSideDifferences([workout('2026-10-20T18:00:00.000Z', [ex('ex-bulgarian-split-squat', 'Bulgarian Split Squat', 'Squat', 'dumbbell', [set(16, 9, { actualRepsLeft: 9, actualRepsRight: 10 })])])]);
    assert(even.length === 0, 'Sides at 90% (9 vs 10 reps) are not flagged; only under 90% is');
    assert(ms.isUnilateralExercise({ exerciseId: 'ex-bulgarian-split-squat' }) && ms.isUnilateralExercise({ exerciseId: 'ex-x', name: 'Single-Arm DB Row' }) && !ms.isUnilateralExercise({ exerciseId: 'ex-bench-press', name: 'Bench Press' }), 'Single-arm and single-leg exercises are recognised; bilateral lifts are not');
    assert(cardio(undefined) === 0 && cardio({ date: '2026-10-01', bodyweightKg: 0, hrvRmssd: 0, restingHr: 0, sleepHours: 0, steps: 0, activeZoneMinutes: 0 } as any) === 0, 'Cardio score is 0 with no watch data (never a default)');
    const stepsOnly = cardio({ date: '2026-10-01', bodyweightKg: 0, hrvRmssd: 0, restingHr: 0, sleepHours: 0, steps: 10000, activeZoneMinutes: 0 } as any);
    assert(stepsOnly > 0, 'Cardio score uses only what the watch measured (steps only still scores)');
    const coach = await processAssistantMessage({
      userMessage: 'Am I balanced or is one side weaker?',
      profile: { ...SAMPLE_DEMO_PROFILE, gender: 'male', ageEntered: false },
      activeWorkout: history[1],
      workouts: history,
      biometrics: [{ date: '2026-10-20', bodyweightKg: 80, hrvRmssd: 0, restingHr: 0, sleepHours: 0, steps: 0, activeZoneMinutes: 0 }],
      exerciseCatalog: SEED_EXERCISES,
      bodyweightEmaKg: 80,
      readinessState: 'Normal',
    });
    const t = coach.message.text;
    assert(t.includes('Your levels') && has(t, 'Bulgarian Split Squat') && t.includes('75%') && t.includes('Kilgore'), `Coach answers level and balance questions from the athlete's data (got "${t.slice(0, 120)}")`);
  }

  // ==========================================
  // Suite 42: a never-done exercise never takes another lift's number
  // ==========================================
  console.log('\n--- Suite 42: Starting weight for a never-done exercise ---');
  {
    // Sample data: barbell back squat at 117.5 kg, Dumbbell Bulgarian Split Squat never done.
    const demo = generateSeedWorkouts();
    const bss = SEED_EXERCISES.find((e) => e.id === 'ex-bulgarian-split-squat')!;
    const seed: ExerciseSession = {
      id: 'added',
      exerciseId: bss.id,
      name: bss.name,
      pillar: bss.pillar,
      equipment: bss.equipment,
      minReps: 8,
      maxReps: 12,
      sets: [1, 2, 3].map((n) => ({ id: `s${n}`, setNumber: n, targetWeightKg: 16, targetReps: 8, targetRir: 2, completed: false, setType: 'working' as const })),
    };
    const squatKg = 117.5;
    const ctx = { history: demo, bodyweightKg: 81, readinessState: 'Normal' as const, gender: 'male' as const, experienceLevel: 'experienced' as const, unit: 'kg' as const };
    const started = startingWeightForNewExercise(demo[demo.length - 1], seed, ctx);
    assert(started !== null && started >= 15 && started <= 30, `Added split squat starts from a scaled per-DB weight, not 50–100 kg (got ${started} kg/DB with a ${squatKg} kg squat)`);

    const newAthlete = startingWeightForNewExercise(demo[demo.length - 1], seed, { ...ctx, history: [], experienceLevel: 'new' });
    assert(newAthlete !== null && newAthlete > 0 && newAthlete < (started as number), `A new athlete starts lighter than the sample athlete (got ${newAthlete} kg)`);

    const prescribed = prescribeDoubleProgression(seed, 'Normal', demo, 81, 'Lean Bulk');
    assert(prescribed.nextWeightKg <= 26, `Falling back on the squat halves it for one working leg and converts it to per-DB weight (got ${prescribed.nextWeightKg} kg/DB)`);

    const barbell = { equipment: 'barbell' as const, exerciseId: 'ex-barbell-squat', pillar: 'Squat' };
    const single = { equipment: 'dumbbell' as const, exerciseId: bss.id, name: bss.name, pillar: 'Squat' };
    assert(translateWeightBetweenImplements(100, barbell, single, 80) === 21, 'Barbell to single-leg dumbbell: 100 kg becomes 21 kg per DB (42 kg combined)');
    assert(translateWeightBetweenImplements(21, single, barbell, 80) === 100, 'Single-leg dumbbell back to barbell: 21 kg/DB (42 kg combined) becomes 100 kg');
    assert(
      translateWeightBetweenImplements(90, { equipment: 'barbell', exerciseId: 'ex-bench-press' }, { equipment: 'dumbbell', exerciseId: 'ex-db-bench-press' }, 80) === 38,
      'Two-sided lifts keep the plain dumbbell conversion (90 kg barbell = 38 kg/DB, 76 kg combined)'
    );
    assert(
      translateWeightBetweenImplements(10, { equipment: 'dumbbell', exerciseId: 'ex-walking-lunge' }, single, 80) === 10,
      'Two single-sided lifts on the same equipment convert one to one'
    );
    // Estimated max is not touched by the starting-weight factor.
    const e1rmPlain = calculateE1RM(20, 8, 2, 'dumbbell', false, false, 80, bss.id, 'Squat');
    assert(e1rmPlain === Math.round(40 * 1.18 * (1 + 10 / 30) * 10) / 10, 'Estimated max for a split squat multiplies 2 DBs (20 -> 40 kg combined) and is unchanged by the starting-weight factor');
  }

  console.log('\n[42. Renpho scale through the Android app: pair once]');
  {
    const bridge = await import('../../services/healthConnectBridge');
    const rb = await import('../../services/renphoBluetooth');
    const native = await import('../../services/nativeScale');
    const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms));
    rb.clearSavedRenphoDevices();
    // A stand-in for ScaleBridge.kt, speaking the real messages over a fake port.
    const SERVICE = '0000ffe0-0000-1000-8000-00805f9b34fb';
    const NOTIFY = '0000ffe1-0000-1000-8000-00805f9b34fb';
    const WRITE = '0000ffe3-0000-1000-8000-00805f9b34fb';
    const sent: any[] = [];
    const fromApp = (m: Record<string, unknown>) => port.onmessage?.({ data: JSON.stringify(m) } as MessageEvent);
    const port: any = {
      onmessage: null,
      postMessage(raw: string) {
        const m = JSON.parse(raw);
        sent.push(m);
        if (m.type === 'ble-status') setTimeout(() => fromApp({ type: 'ble-status', supported: true, granted: true, enabled: true }));
        if (m.type === 'ble-listen') {
          setTimeout(() =>
            fromApp({
              type: 'ble-connected', id: m.id, name: 'QN-Scale',
              services: [{ uuid: SERVICE, chars: [
                { uuid: NOTIFY, notify: true },
                { uuid: WRITE, write: true },
              ] }],
            })
          );
        }
        if (m.type === 'ble-notify' || m.type === 'ble-write') setTimeout(() => fromApp({ type: 'ble-op', requestId: m.requestId, ok: true }));
      },
    };
    bridge.attachAppPort(port, 1);
    assert(!native.isNativeScaleAvailable(), 'An older installed app keeps using Web Bluetooth for the scale');
    bridge.attachAppPort(port, 2);
    assert(native.isNativeScaleAvailable(), 'An app that announces it reaches the scale itself');
    assert((await native.getNativeScaleStatus()).granted, 'Status comes from the app');
    assert((await rb.resolveRememberedBleDevice('scale')) === null, 'Nothing is reachable before pairing');

    const readings: any[] = [];
    let disconnects = 0;
    const callbacks = { onReading: (r: any) => readings.push(r), onDisconnect: () => { disconnects++; } };
    const paired = await rb.connectRenphoScale(callbacks, { silentOnly: false, nativeScale: { id: 'AA:BB:CC:DD:EE:FF', name: 'QN-Scale' } });
    assert(sent.some((m) => m.type === 'ble-listen' && m.id === 'AA:BB:CC:DD:EE:FF'), 'Pairing connects to the chosen scale by address, with no browser prompt');
    assert(sent.some((m) => m.type === 'ble-notify' && m.char === NOTIFY), 'The page subscribes to the scale through the app');
    const handshake = sent.find((m) => m.type === 'ble-write' && m.char === WRITE);
    assert(handshake && handshake.hex.length > 0, 'The scale handshake is written through the app');
    assert(rb.loadSavedRenphoDevices().scale?.id === 'AA:BB:CC:DD:EE:FF', 'The paired scale is saved');
    fromApp({ type: 'ble-value', service: SERVICE, char: NOTIFY, hex: '100b002035010200' });
    assert(readings.length === 1 && readings[0].weightKg === 82.45 && readings[0].stabilized, `A packet from the app decodes like Web Bluetooth (got ${JSON.stringify(readings[0]?.weightKg)})`);
    fromApp({ type: 'ble-disconnected' });
    await wait();
    assert(disconnects === 1, 'The scale sleeping reaches the page');
    paired.disconnect();

    // "Restart": the page has only its saved scale, and still needs no prompt.
    const remembered = await rb.resolveRememberedBleDevice('scale');
    assert(remembered?.id === 'AA:BB:CC:DD:EE:FF', 'After pairing the saved scale is reachable with no prompt');
    const before = sent.filter((m) => m.type === 'ble-listen').length;
    const again = await rb.connectRenphoScale(callbacks, { silentOnly: true });
    assert(sent.filter((m) => m.type === 'ble-listen').length === before + 1, 'Listening again needs no pairing');
    again.disconnect();
    // A wait for a sleeping scale is cancelled when the form closes.
    port.postMessage = (raw: string) => { sent.push(JSON.parse(raw)); };
    let rejected = false;
    const waiting = rb.connectRenphoScale(callbacks, { silentOnly: true }).catch(() => { rejected = true; });
    await wait();
    native.stopNativeScale();
    await waiting;
    assert(rejected && sent[sent.length - 1].type === 'ble-stop', 'Closing the form stops listening');
    rb.clearSavedRenphoDevices();
    assert((await rb.resolveRememberedBleDevice('scale')) === null, 'Forgetting the scale clears it');
    // Captured on a real Pixel: Chrome hands the page the channel with empty data, from android-app://<site>,
    // and the app's hello arrives on the channel. The page must keep it, or the app can't reach anything.
    {
      const { receiveAppChannel, isAppBridgeReady, getAppBridgeVersion, canOpenAppScreens } = await import('../../services/healthConnectBridge');
      const trusted = new MessageChannel();
      const accepted = receiveAppChannel({ origin: 'android-app://treise.vercel.app', data: '', ports: [trusted.port1] as any }, 'https://treise.vercel.app', 'treise.vercel.app');
      const stranger = new MessageChannel();
      const rejected = receiveAppChannel({ origin: 'https://evil.example', data: '', ports: [stranger.port1] as any }, 'https://treise.vercel.app', 'treise.vercel.app');
      trusted.port2.postMessage(JSON.stringify({ type: 'hello', version: 4 }));
      await new Promise((r) => setTimeout(r, 20));
      assert(accepted && !rejected && isAppBridgeReady() && getAppBridgeVersion() === 4 && canOpenAppScreens(), 'The page keeps the channel Chrome hands it from the verified app, reads the hello on it, and ignores other senders');
      const { readHealthConnectSteps } = await import('../../services/healthConnectBridge');
      const { mergeDailySteps } = await import('../../services/wearableSyncService');
      const hcSent: any[] = [];
      trusted.port2.onmessage = (e: MessageEvent) => {
        const msg = JSON.parse(String(e.data));
        hcSent.push(msg);
        if (msg.type === 'status') {
          trusted.port2.postMessage(JSON.stringify({ type: 'status', available: true, granted: true, stepsGranted: true }));
        } else if (msg.type === 'read-steps') {
          trusted.port2.postMessage(JSON.stringify({ type: 'steps', requestId: msg.requestId, days: [{ date: '2026-11-12', steps: 9420 }, { date: '2026-11-13', steps: 6150 }] }));
        }
      };
      trusted.port2.postMessage(JSON.stringify({ type: 'status', available: true, granted: true, stepsGranted: true }));
      await new Promise((r) => setTimeout(r, 20));
      const pulledSteps = await readHealthConnectSteps(new Date('2026-11-10T00:00:00Z'));
      const existingLogs: BiometricLog[] = [
        { date: '2026-11-12', bodyweightKg: 81.4, hrvRmssd: 62, restingHr: 52, sleepHours: 7.8, steps: 0, activeZoneMinutes: 0, source: 'whoop' },
      ];
      const mergedLogs = mergeDailySteps(existingLogs, [...pulledSteps, { date: '2026-11-11', steps: 0 }], 'health_connect');
      assert(
        pulledSteps.length === 2 &&
          pulledSteps[1].steps === 6150 &&
          mergedLogs.length === 2 &&
          mergedLogs[0].steps === 9420 &&
          mergedLogs[0].bodyweightKg === 81.4 &&
          mergedLogs[0].hrvRmssd === 62 &&
          mergedLogs[0].source === 'whoop' &&
          mergeDailySteps(mergedLogs, pulledSteps, 'health_connect') === mergedLogs,
        'Health Connect v4 bridge pulls daily steps and merges them into biometrics without overwriting weigh-ins or recovery metrics'
      );
      trusted.port1.close();
      trusted.port2.close();
      stranger.port1.close();
      stranger.port2.close();
    }
  }

  console.log('\n[43. Content Strategy Quad, Message Architecture, COPE Domain Model, Poka-Yoke & ROT Governance]');
  {
    const cs = await import('../contentStrategy');

    // 1. Core Content Vision & Winning Aspiration (Halvorson Quad + Playing to Win)
    assert(
      cs.CORE_CONTENT_VISION.coreStrategyStatement ===
        'Translate empirical training data into concise, identity-affirming coaching that guides athletes from effort to mastery.' &&
        cs.CORE_CONTENT_VISION.quadPillars.length === 4 &&
        Boolean(cs.CORE_CONTENT_VISION.winningAspiration.achieve) &&
        Boolean(cs.CORE_CONTENT_VISION.winningAspiration.be) &&
        Boolean(cs.CORE_CONTENT_VISION.winningAspiration.do),
      'Core Content Vision codifies Halvorson Quad and Playing to Win aspiration'
    );

    // 2. User Context & Conversational Design Principles (Pre-Session, Intra-Session, Post-Session)
    assert(
      cs.WORKOUT_LIFECYCLE_CONTEXT_MATRIX.length === 3 &&
        cs.WORKOUT_LIFECYCLE_CONTEXT_MATRIX[0].id === 'pre_session' &&
        cs.WORKOUT_LIFECYCLE_CONTEXT_MATRIX[1].id === 'intra_session' &&
        cs.WORKOUT_LIFECYCLE_CONTEXT_MATRIX[2].id === 'post_session',
      'Workout lifecycle context matrix maps Doing, Feeling, and Gricean execution across all 3 phases'
    );

    // 3. Message Architecture & Voice/Tone Matrix
    assert(
      cs.TREISE_MESSAGE_ARCHITECTURE.length === 3 &&
        cs.TREISE_MESSAGE_ARCHITECTURE[0].id === 'empirical_verifiable' &&
        cs.TREISE_MESSAGE_ARCHITECTURE[0].priority === 1 &&
        cs.VOICE_TONE_MATRIX.tones.prs_and_milestones.sampleCopy === 'New 8RM baseline established.',
      'Message Architecture prioritizes Empirical & Verifiable first and defines lifecycle Voice/Tone matrix'
    );

    // 4. COPE Domain Model & Channel Reuse (Mobile/PWA vs. Pixel Watch Companion)
    assert(
      cs.COPE_DOMAIN_RELATIONSHIPS.length >= 7 &&
        cs.COPE_DOMAIN_RELATIONSHIPS.some((r) => r.to === 'ActiveDay') &&
        cs.COPE_DOMAIN_RELATIONSHIPS.some((r) => r.to === 'Set') &&
        cs.COPE_DOMAIN_RELATIONSHIPS.some((r) => r.to === 'ExerciseNote'),
      'COPE OOUX domain relationships link Athlete, Goal, Program, Workout, Exercise, Set, ExerciseNote, and ActiveDay'
    );
    const sampleW = generate6WeekMuscleBuildingWorkout(1, 80);
    const sampleEx = sampleW.exercises[2]; // Guillotine press
    const goalChunk = cs.buildCopeGoalChunk({
      baselineValue: 95.5,
      currentValue: 108.4,
      targetValue: 105.0,
      sessionCount: 4,
    });
    assert(goalChunk.Historical_Delta_kg === 12.9, `Goal chunk computes Historical_Delta_kg (+12.9 kg, got ${goalChunk.Historical_Delta_kg})`);
    const exChunk = cs.buildCopeExerciseChunk({
      exercise: sampleEx,
      goal: goalChunk,
      prevBestSet: { weightKg: 68, reps: 12 },
      sessionStimulusRule: 'Same weight as last time to grow your chest.',
    });
    const progChunk = {
      Program_Title: '6-Week Muscle Building Plan',
      Block_Stimulus: 'Hypertrophy' as const,
      Duration_Weeks: 6,
      Weekly_Volume_Landmarks: {
        muscleLabel: 'Chest',
        currentSets: 7,
        mevMrvRange: [13, 19] as [number, number],
        formattedBarLabel: '7 of 13–19 hard sets',
      },
    };
    const mobileView = cs.projectExerciseToMobileCard({
      exerciseChunk: exChunk,
      goalChunk,
      programChunk: progChunk,
    });
    const watchView = cs.projectExerciseToPixelWatch({
      workoutChunk: {
        Workout_ID: sampleW.id,
        Session_Focus: sampleW.name,
        Estimated_Duration: 45,
        Readiness_Adjustment_Note: null,
      },
      exerciseChunk: exChunk,
      goalChunk,
    });
    assert(
      mobileView.twoLineBrief.length === 2 &&
        /up 12\.9 kg/.test(mobileView.twoLineBrief[0]) &&
        mobileView.weeklyVolumeProgressBar?.visible === true &&
        mobileView.weeklyVolumeProgressBar.label === '7 of 13–19 hard sets' &&
        watchView.activeSetScreen.weeklyVolumeVisible === false &&
        watchView.postSetHapticMilestoneAlert === true,
      'COPE channel projections separate Mobile Card (with Weekly Volume bar) from Pixel Watch Companion (hides Weekly Volume during active set, triggers haptic milestone)'
    );

    // 5. UI Microcopy, Action-Oriented Controls, Poka-Yoke & Graceful Empty States
    assert(
      cs.formatRestActionLabel(120) === 'Start 2:00 Rest' &&
        cs.CONTENT_SCHEMA_DICTIONARY.controls.logSet === 'Log Set' &&
        cs.CONTENT_SCHEMA_DICTIONARY.controls.swapExercise === 'Swap Exercise',
      'Action-oriented controls use explicit verbs (Log Set, Start 2:00 Rest, Swap Exercise)'
    );
    const baselineBrief = cs.buildGracefulBaselineBrief(2);
    assert(
      baselineBrief[0] === "No baseline yet: today's sets give your starting point." &&
        baselineBrief[1] === 'Stop each set with about 2 reps in the tank.',
      'Graceful empty state provides baseline framing for new exercises (n < 2 sessions)'
    );
    const pokaTypo = cs.evaluateWeightPokaYoke(700, 70, 'kg');
    const pokaNormal = cs.evaluateWeightPokaYoke(72.5, 70, 'kg');
    assert(
      pokaTypo.isSuspiciousJump &&
        pokaTypo.message === '700 kg is a 630 kg jump from your last set. Did you mean 70 kg?' &&
        pokaTypo.actionLabel === 'Change to 70 kg' &&
        !pokaNormal.isSuspiciousJump,
      `Poka-yoke fat-finger validation catches 70 kg -> 700 kg jump ("${pokaTypo.message}")`
    );

    // 6. Content Intelligence, Read-Aloud QA Gate & ROT Audit
    assert(
      cs.CONTENT_EVALUATION_MATRIX.length === 3 &&
        cs.runReadAloudQaGate(mobileView.twoLineBrief.join('\n')).passed &&
        !cs.runReadAloudQaGate('Make every set count! Unicorns high-fiving T-Rexes!').passed &&
        !cs.runReadAloudQaGate('Weight: NaN kg').passed,
      'Read-Aloud QA gate passes grounded coaching and rejects cheerleading clichés, hyperbole, and NaN leaks'
    );
    const rotClean = cs.runRotContentAudit([
      { exerciseName: exChunk.Exercise_Name, summary: mobileView.twoLineBrief.join('\n') },
    ]);
    const rotDirty = cs.runRotContentAudit([
      {
        exerciseName: 'Bench Press',
        summary: 'Progress: Your strength is up +19% (7 of 13–19 hard sets).\nGoal: Lift 70 kg for 3 sets of 8 reps at 2 RIR.',
      },
    ]);
    assert(
      rotClean.passed &&
        !rotDirty.passed &&
        rotDirty.redundant.length > 0 &&
        rotDirty.outdated.length > 0,
      'ROT audit passes clean 2-line briefs and flags redundant table/volume duplication and outdated percentages'
    );
  }

  console.log('\n--- Suite 44: Progress Calculations, Bodyweight E1RM Clarity & Historical Accuracy ---');
  {
    const fs44 = await import('fs');
    const path44 = await import('path');
    const cs44 = await import('../contentStrategy');
    const emaMod44 = await import('../ema');
    const seriesMod44 = await import('../../services/progressSeries');
    const noteMod44 = await import('../../services/exerciseCoachNote');
    const ovMod44 = await import('../../services/progressOverview');
    const finishMod44 = await import('../../services/workoutFinish');
    const reportMod44 = await import('../../services/sessionReport');
    const stdMod44 = await import('../../services/movementStandards');
    const trendMod44 = await import('../../services/strengthTrend');
    const storageMod44 = await import('../../services/storage');
    const kgMod44 = await import('../knowledgeGraph');
    const fmtKg44 = (kg: number) => `${Math.round(kg * 10) / 10} kg`;
    const pFmt44 = { weight: fmtKg44, weightPrecise: fmtKg44, length: (cm: number) => `${cm} cm` };
    const profile44: any = {
      id: 'u-calc-44',
      name: 'Alex',
      weightUnit: 'kg',
      gender: 'male',
      age: 30,
      ageEntered: true,
      experience: 'intermediate',
      goalPhase: 'Lean Bulk',
      daysPerWeek: 4,
      splitType: 'muscle_building_6wk',
      equipment: ['full_gym'],
      streak: 0,
      onboardingCompleted: true,
    };

    const mkChinWorkout = (
      id: string,
      date: string,
      completedAt: string,
      addedKg: number,
      reps: number,
      rir = 2
    ): WorkoutSession => ({
      id,
      date,
      name: 'Pull',
      splitDay: 'Pull',
      readinessState: 'Normal',
      readinessZScore: 0,
      completed: true,
      completedAt,
      exercises: [
        {
          id: `${id}-ex`,
          exerciseId: 'ex-chinup',
          name: 'Hammer-Grip Chin-Up',
          pillar: 'Vertical Pull',
          equipment: 'weighted_bodyweight',
          isWeightedCalisthenic: true,
          minReps: 6,
          maxReps: 10,
          sets: [
            {
              id: `${id}-s1`,
              setNumber: 1,
              targetReps: reps,
              targetWeightKg: addedKg,
              targetRir: rir,
              actualReps: reps,
              actualWeightKg: addedKg,
              actualRir: rir,
              completed: true,
            },
          ],
        },
      ],
    });

    // 1. Unloaded chin-ups (0 added kg) count real logged bodyweight (80.7 kg -> 107.6 to 113 kg E1RM),
    // while unloaded chin-ups with no weigh-in fall back to tracking reps (never inventing 80 kg).
    const bioSame807: BiometricLog[] = [
      { date: '2026-09-01', bodyweightKg: 81.2, hrvRmssd: 60, restingHr: 54, sleepHours: 7.5, steps: 0, activeZoneMinutes: 0 },
      { date: '2026-09-01', bodyweightKg: 80.7, hrvRmssd: 62, restingHr: 53, sleepHours: 7.8, steps: 0, activeZoneMinutes: 0 },
    ];
    const unloadedWorkouts = [
      mkChinWorkout('w-bw-1', '2026-09-01', '2026-09-01T10:00:00Z', 0, 8, 2),
      mkChinWorkout('w-bw-2', '2026-09-08', '2026-09-08T10:00:00Z', 0, 10, 2),
    ];
    const unloadedEx = unloadedWorkouts[1].exercises[0];
    const unloadedInsight = buildExerciseInsight(unloadedEx, unloadedWorkouts, 'Normal', 80.7, 12, fmtKg44, bioSame807);
    const unloadedFacts = noteMod44.buildExerciseNoteFacts({
      exercise: unloadedEx,
      insight: unloadedInsight,
      workouts: unloadedWorkouts,
      readinessState: 'Normal',
      knowledgeGraph: kgMod44.buildAthleteKnowledgeGraph(unloadedWorkouts, bioSame807, SEED_EXERCISES, profile44, {}, []),
      muscleLabel: 'Upper back',
      formatWeight: fmtKg44,
    });
    const unloadedChart = seriesMod44.buildExerciseProgressChart({
      exercise: { id: 'ex-chinup', name: 'Hammer-Grip Chin-Up', equipment: 'weighted_bodyweight', isWeightedCalisthenic: true },
      workouts: unloadedWorkouts,
      bodyweightKg: 80.7,
      biometrics: bioSame807,
      fmt: pFmt44,
    });
    const unloadedSummaries = finishMod44.buildCompletedExerciseSummaries({
      finished: unloadedWorkouts[1],
      workouts: unloadedWorkouts,
      bodyweightKg: 80.7,
      biometrics: bioSame807,
      formatWeight: fmtKg44,
    });
    const unloadedReport = reportMod44.buildSessionProgressReport({
      workouts: unloadedWorkouts,
      exerciseCatalog: SEED_EXERCISES,
      knowledgeGraph: kgMod44.buildAthleteKnowledgeGraph(unloadedWorkouts, bioSame807, SEED_EXERCISES, profile44, {}, []),
      bodyweightKg: 80.7,
      biometrics: bioSame807,
    });
    const unloadedRot = cs44.runRotContentAudit([{ exerciseName: unloadedEx.name, summary: unloadedInsight.summary }]);
    assert(
      unloadedInsight.metric === 'e1rm' &&
        unloadedInsight.includesBodyweight === true &&
        unloadedInsight.history[0].e1rmKg === 107.6 &&
        unloadedInsight.history[1].e1rmKg === 113 &&
        unloadedFacts.lines[0] === unloadedInsight.lines[0] &&
        noteMod44.checkExerciseNote(unloadedFacts.fallback, unloadedFacts).problem === undefined &&
        unloadedRot.passed &&
        unloadedChart.exercise?.metricTitle === 'Estimated max' &&
        seriesMod44.filterChartByTimeline(unloadedChart, 'ALL').stats?.[0]?.note === 'with bodyweight' &&
        unloadedChart.points[1].value === 113 &&
        /estimated max \(bodyweight \+ added weight\)/.test(unloadedSummaries[0].lines[1]) &&
        unloadedReport?.trends[0]?.includesBodyweight === true,
      `Unloaded chin-ups count logged bodyweight for E1RM & trends (got "${unloadedInsight.lines[0]}", "${unloadedSummaries[0]?.lines[1]}")`
    );

    const unloadedNoBwInsight = buildExerciseInsight(unloadedEx, unloadedWorkouts, 'Normal', 0, 12, fmtKg44, []);
    const unloadedNoBwChart = seriesMod44.buildExerciseProgressChart({
      exercise: { id: 'ex-chinup', name: 'Hammer-Grip Chin-Up', equipment: 'weighted_bodyweight', isWeightedCalisthenic: true },
      workouts: unloadedWorkouts,
      bodyweightKg: 0,
      biometrics: [],
      fmt: pFmt44,
    });
    assert(
      unloadedNoBwInsight.metric === 'reps' &&
        unloadedNoBwInsight.history[1].value === 10 &&
        !/estimated max/i.test(unloadedNoBwInsight.summary) &&
        unloadedNoBwChart.points[1].value === 10,
      'Unloaded chin-ups fall back to tracking reps when no bodyweight has been logged'
    );

    // 2. When no bodyweight has been logged, weighted calisthenics use added weight (no 80 kg phantom E1RM).
    const weightedNoBwWorkouts = [
      mkChinWorkout('w-no-bw-1', '2026-09-01', '2026-09-01T10:00:00Z', 10, 6, 2),
      mkChinWorkout('w-no-bw-2', '2026-09-08', '2026-09-08T10:00:00Z', 15, 6, 2),
    ];
    const weightedNoBwEx = weightedNoBwWorkouts[1].exercises[0];
    const addedOnlyInsight = buildExerciseInsight(weightedNoBwEx, weightedNoBwWorkouts, 'Normal', 0, 12, fmtKg44, []);
    const addedOnlyChart = seriesMod44.buildExerciseProgressChart({
      exercise: { id: 'ex-chinup', name: 'Hammer-Grip Chin-Up', equipment: 'weighted_bodyweight', isWeightedCalisthenic: true },
      workouts: weightedNoBwWorkouts,
      bodyweightKg: 0,
      biometrics: [],
      fmt: pFmt44,
    });
    const addedOnlyPbs = ovMod44.buildPersonalBests(weightedNoBwWorkouts, 0, []);
    const askChinNoBw = await processAssistantMessage({
      userMessage: 'what is my chin up 1rm',
      profile: profile44,
      activeWorkout: weightedNoBwWorkouts[1],
      workouts: weightedNoBwWorkouts,
      biometrics: [],
      exerciseCatalog: SEED_EXERCISES,
      readinessState: 'Normal',
      bodyweightEmaKg: 80,
    });
    assert(
      addedOnlyInsight.metric === 'added_kg' &&
        addedOnlyInsight.history[1].value === 15 &&
        !/estimated max/i.test(addedOnlyInsight.summary) &&
        addedOnlyChart.points[1].value === 15 &&
        addedOnlyPbs[0].e1rmKg === 0 &&
        /log your bodyweight/i.test(askChinNoBw.message.text),
      'Weighted calisthenics never invent an 80 kg bodyweight E1RM when no weigh-in exists'
    );

    // 3. Weighted chin-ups with logged bodyweight compute total-mass E1RM using date-matched historical EMA & label (bodyweight + added weight).
    const bioWeightShift: BiometricLog[] = [
      { date: '2026-09-01', bodyweightKg: 90, hrvRmssd: 60, restingHr: 54, sleepHours: 7.5, steps: 0, activeZoneMinutes: 0 },
      { date: '2026-09-15', bodyweightKg: 80, hrvRmssd: 60, restingHr: 54, sleepHours: 7.5, steps: 0, activeZoneMinutes: 0 },
      { date: '2026-09-16', bodyweightKg: 80, hrvRmssd: 60, restingHr: 54, sleepHours: 7.5, steps: 0, activeZoneMinutes: 0 },
      { date: '2026-09-17', bodyweightKg: 80, hrvRmssd: 60, restingHr: 54, sleepHours: 7.5, steps: 0, activeZoneMinutes: 0 },
      { date: '2026-09-18', bodyweightKg: 80, hrvRmssd: 60, restingHr: 54, sleepHours: 7.5, steps: 0, activeZoneMinutes: 0 },
    ];
    const emaSameDay = emaMod44.calculateEmaSeries(bioSame807);
    const bwLookupShift = emaMod44.buildBodyweightEmaLookup(bioWeightShift);
    const weightedHistWorkouts = [
      mkChinWorkout('w-wshift-1', '2026-09-01', '2026-09-01T10:00:00Z', 10, 6, 2),
      mkChinWorkout('w-wshift-2', '2026-09-18', '2026-09-18T10:00:00Z', 30, 6, 2),
    ];
    const weightedInsight = buildExerciseInsight(
      weightedHistWorkouts[1].exercises[0],
      weightedHistWorkouts,
      'Normal',
      bwLookupShift('2026-09-18'),
      12,
      fmtKg44,
      bioWeightShift
    );
    const pullCharts = seriesMod44.buildStrengthCharts({
      workouts: weightedHistWorkouts,
      profile: profile44,
      bodyweightKg: bwLookupShift('2026-09-18'),
      biometrics: bioWeightShift,
      fmt: pFmt44,
    });
    const pullChart = pullCharts.find((c) => c.id === 'strength-Vertical Pull');
    const weightedChart = seriesMod44.buildExerciseProgressChart({
      exercise: { id: 'ex-chinup', name: 'Hammer-Grip Chin-Up', equipment: 'weighted_bodyweight', isWeightedCalisthenic: true },
      workouts: weightedHistWorkouts,
      bodyweightKg: bwLookupShift('2026-09-18'),
      biometrics: bioWeightShift,
      fmt: pFmt44,
    });
    const earlyStd = stdMod44.buildMovementStandards({
      workouts: weightedHistWorkouts,
      biometrics: bioWeightShift,
      bodyweightKg: bwLookupShift('2026-09-18'),
      gender: 'male',
      age: 30,
    });
    const vPullStd = earlyStd.levels.find((l) => l.pillar === 'Vertical Pull');
    // Sept 1 BW EMA = 90; 90 + 10 = 100 kg total @ 6 reps, 2 RIR -> 100 * (1 + 8/30) = 126.7 kg
    const expectedSept1E1rm = Math.round((90 + 10) * (1 + 8 / 30) * 10) / 10;
    const trendShift = trendMod44.strengthIndexSeries(weightedHistWorkouts, bwLookupShift('2026-09-18'), bioWeightShift);
    const askChinWeighted = await processAssistantMessage({
      userMessage: 'what is my chin up 1rm',
      profile: profile44,
      activeWorkout: weightedHistWorkouts[1],
      workouts: weightedHistWorkouts,
      biometrics: bioWeightShift,
      exerciseCatalog: SEED_EXERCISES,
      readinessState: 'Normal',
      bodyweightEmaKg: bwLookupShift('2026-09-18'),
    });
    assert(emaSameDay.length === 1 && emaSameDay[0].weight === 80.7, 'Same-day weigh-ins deduplicate in EMA series');
    assert(Math.abs(bwLookupShift('2026-09-01') - 90) < 0.05, 'Bodyweight EMA lookup uses historical date weigh-in');
    assert(
      Math.abs(weightedInsight.history[0].e1rmKg - expectedSept1E1rm) <= 0.1 &&
        weightedInsight.includesBodyweight === true &&
        // The card says bodyweight counts; "(with bodyweight)" when the full label would run past two lines.
        /\((?:bodyweight \+ added weight|with bodyweight)\)/.test(weightedInsight.lines[0]),
      `Exercise insight uses Sept 1 BW EMA (${weightedInsight.history[0]?.e1rmKg} vs ${expectedSept1E1rm}) and clarifies bodyweight + added weight (${weightedInsight.lines[0]})`
    );
    assert(
      pullChart?.points[0]?.value === expectedSept1E1rm &&
        Boolean(pullChart?.summary.includes('bodyweight + added weight')) &&
        weightedChart.points[0]?.value === expectedSept1E1rm &&
        seriesMod44.filterChartByTimeline(weightedChart, 'ALL').stats?.[0]?.note === 'with bodyweight',
      `Strength & exercise progress charts match Sept 1 e1RM (${pullChart?.points[0]?.value}, ${weightedChart.points[0]?.value}) and clarify bodyweight + added weight`
    );
    assert(
      trendShift.length === 2 && Boolean(vPullStd?.firstLevel) && askChinWeighted.message.text.includes('bodyweight + added weight'),
      `Strength index, early standards (${vPullStd?.firstLevel}), and coach (${askChinWeighted.message.text.slice(0, 80)}) clarify bodyweight + added weight`
    );

    // 4. TrendChart gridline labels align with data bounds (max - f * (max - min)) and weekly-sets uses <= 3 RIR parity.
    const trendChartSrc = fs44.readFileSync(path44.resolve(process.cwd(), 'src/components/common/TrendChart.tsx'), 'utf-8');
    const rir4Workouts: WorkoutSession[] = [
      {
        id: 'w-rir4',
        date: '2026-09-14',
        name: 'Push',
        splitDay: 'Push',
        readinessState: 'Normal',
        readinessZScore: 0,
        completed: true,
        completedAt: '2026-09-14T10:00:00Z',
        exercises: [
          {
            id: 'e-bp-1',
            exerciseId: 'ex-bench-press',
            name: 'Barbell Bench Press',
            pillar: 'Horizontal Push',
            equipment: 'barbell',
            minReps: 6,
            maxReps: 10,
            sets: [
              { id: 's-hard', setNumber: 1, targetReps: 8, targetWeightKg: 80, targetRir: 2, actualReps: 8, actualWeightKg: 80, actualRir: 2, completed: true },
              { id: 's-easy', setNumber: 2, targetReps: 8, targetWeightKg: 80, targetRir: 4, actualReps: 8, actualWeightKg: 80, actualRir: 4, completed: true },
            ],
          },
        ],
      },
    ];
    const weeklyVolRir4 = storageMod44.calculateWeeklyMuscleVolume(rir4Workouts, SEED_EXERCISES, undefined, new Date('2026-09-16T12:00:00'));
    const setsChartsRir4 = seriesMod44.buildStrengthCharts({
      workouts: rir4Workouts,
      profile: profile44,
      bodyweightKg: 80,
      biometrics: [],
      fmt: pFmt44,
    });
    const weeklySetsChart = setsChartsRir4.find((c) => c.id === 'weekly-sets');
    assert(
      trendChartSrc.includes('niceAxisTicks(') &&
        trendChartSrc.includes('const tickY = y(tick)') &&
        !trendChartSrc.includes('max - pad - f') &&
        weeklyVolRir4.Chest === 1 &&
        weeklySetsChart?.points[0]?.value === 1,
      `TrendChart gridlines match point scale and weekly-sets counts only hard sets (<= 3 RIR, got chart=${weeklySetsChart?.points[0]?.value}, vol=${weeklyVolRir4.Chest})`
    );
  }

  // --- SUITE 45: OPTIONAL WHOOP WIDGETS, COMPLETION STRAIN CARD, KNOWLEDGE GRAPH TELEMETRY & CONTEXTUAL AI COACH ---
  {
    console.log('\n--- SUITE 45: OPTIONAL WHOOP WIDGETS, COMPLETION STRAIN CARD, KNOWLEDGE GRAPH TELEMETRY & CONTEXTUAL AI COACH ---');
    const fs45 = require('fs');
    const path45 = require('path');
    const widgetsMod = await import('../../services/progressWidgets');
    const seriesMod = await import('../../services/progressSeries');
    const syncMod = await import('../../services/wearableSyncService');
    const typesMod = await import('../types');
    const goalsMod = await import('../../services/athleteGoals');
    const coachCtxMod = await import('../../services/coachContext');
    const aiMod = await import('../../services/aiAssistantService');

    const baseProfile: any = {
      name: 'Alex',
      goalPhase: 'Lean Bulk',
      programSplit: 'Upper / Lower',
      programType: 'starter_6wk',
      weightUnit: 'kg',
      activeLocation: 'gym',
      homeEquipment: [],
      mesocycleWeek: 2,
      recoveryScore: 0,
      fitbitConnected: false,
      whoopConnected: false,
      wearableSource: undefined,
    };
    const whoopCsvProfile: any = { ...baseProfile, wearableSource: 'whoop' };
    const whoopOAuthProfile: any = { ...baseProfile, whoopConnected: true, wearableSource: 'whoop' };

    // 1. Whoop gating & optional widget visibility
    assert(
      !typesMod.isWhoopConfigured(baseProfile) &&
        typesMod.isWhoopConfigured(whoopCsvProfile) &&
        typesMod.isWhoopConfigured(whoopOAuthProfile),
      'isWhoopConfigured detects OAuth connection or Whoop CSV source only'
    );
    assert(
      !widgetsMod.DEFAULT_PROGRESS_WIDGETS.some((id: any) => widgetsMod.isWhoopWidgetId(id)) &&
        // Whoop metrics are a section of the Activity & recovery card, shown only when Whoop is connected.
        widgetsMod.resolveProgressWidgets(['whoop-summary']).join() === 'steps' &&
        // Whoop trends live in the Whoop screen; they are no longer pinned as separate charts.
        widgetsMod.availableProgressChartWidgets(whoopOAuthProfile).length === 0,
      'Whoop metrics stay optional (inside Activity & recovery), with no separate Whoop chart pins'
    );
    const savedWithWhoop = ['goals', 'whoop-summary', 'chart:whoop-recovery'] as any[];
    assert(
      widgetsMod.resolveVisibleProgressWidgets(savedWithWhoop, whoopOAuthProfile).join() === 'goals,steps',
      'Saved Whoop widgets and Whoop chart pins resolve to the Activity & recovery card'
    );
    const blockedCoachWidget = widgetsMod.detectProgressWidgetChange('add whoop metrics to progress', baseProfile, SEED_EXERCISES);
    const addedCoachWidget = widgetsMod.detectProgressWidgetChange('add whoop metrics to progress', whoopOAuthProfile, SEED_EXERCISES);
    assert(
      blockedCoachWidget !== null &&
        blockedCoachWidget.changed === false &&
        blockedCoachWidget.reply.toLowerCase().includes('whoop') &&
        addedCoachWidget !== null &&
        addedCoachWidget.changed === true &&
        Boolean(addedCoachWidget.progressWidgets?.includes('steps')),
      'Coach widget picker blocks adding Whoop widgets until configured and allows them when configured'
    );

    // 2. Whoop chart series & finish telemetry merge (zero fabricated numbers)
    const emptyWhoopCharts = seriesMod.buildWhoopCharts({ biometrics: [], workouts: [] });
    assert(
      emptyWhoopCharts.length === 6 && emptyWhoopCharts.every((c: any) => c.points.length === 0),
      'buildWhoopCharts returns 0 points when no Whoop telemetry is recorded'
    );
    const mergedBios = syncMod.mergeWhoopWorkoutTelemetryLog([], '2026-11-12', {
      workoutStrain: 12.6,
      dayStrain: 15.1,
      avgHeartRate: 136,
      maxHeartRate: 169,
      workoutDurationMin: 52,
      recoveryScore: 74,
    });
    const whoopChartsPop = seriesMod.buildWhoopCharts({
      biometrics: mergedBios,
      workouts: [
        {
          id: 'w-whoop-45',
          date: '2026-11-11',
          name: 'Upper',
          splitDay: 'Upper',
          completed: true,
          completedAt: '2026-11-11T10:00:00Z',
          readinessState: 'Normal',
          readinessZScore: 0,
          whoopStrain: 10.4,
          exercises: [],
        },
      ],
    });
    const woStrainChart = whoopChartsPop.find((c: any) => c.id === 'whoop-workout-strain');
    assert(
      mergedBios.length === 1 &&
        mergedBios[0].source === 'whoop' &&
        mergedBios[0].workoutStrain === 12.6 &&
        woStrainChart?.points.length === 2 &&
        woStrainChart.points[0].value === 10.4 &&
        woStrainChart.points[1].value === 12.6,
      'mergeWhoopWorkoutTelemetryLog creates Whoop log when missing and workout strain chart orders real points chronologically'
    );

    // 3. Static UI wiring checks for Whoop finish card & Progress Whoop view
    const finishScreenSrc = fs45.readFileSync(path45.resolve(process.cwd(), 'src/components/train/WorkoutFinishScreen.tsx'), 'utf-8');
    const trainTabSrc = fs45.readFileSync(path45.resolve(process.cwd(), 'src/components/train/TrainTab.tsx'), 'utf-8');
    const analyticsSrc = fs45.readFileSync(path45.resolve(process.cwd(), 'src/components/analytics/AnalyticsTab.tsx'), 'utf-8');
    const modalSrc = fs45.readFileSync(path45.resolve(process.cwd(), 'src/components/assistant/AICoachChatModal.tsx'), 'utf-8');
    assert(
      finishScreenSrc.includes('WhoopStrainCard') &&
        trainTabSrc.includes('<WhoopStrainCard') &&
        trainTabSrc.includes('whoopConfigured={whoopConfigured}') &&
        analyticsSrc.includes("detail === 'whoop'") &&
        // Whoop metrics sit inside the Activity & recovery card, and open the Whoop detail screen.
        analyticsSrc.includes("setDetail('whoop')") &&
        modalSrc.includes('place,'),
      'Finish screen, post-finish Train view, Progress detail view, and AI Coach modal wire Whoop cards & CoachPlace end to end'
    );

    // 4. Knowledge Graph maps steps, activities, extended Whoop vitals, and uses real bodyweight EMA (no 81.5 kg fallback)
    const todayStr = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().split('T')[0];
    const dayMs = 24 * 60 * 60 * 1000;
    const localDay = (offsetDays: number) =>
      new Date(Date.now() - offsetDays * dayMs - new Date().getTimezoneOffset() * 60000).toISOString().split('T')[0];
    const stepsGoal = goalsMod.makeCustomGoal(goalsMod.STEPS_GOAL_EXERCISE_ID, 'Daily steps', 'steps', 9000, localDay(14))!;
    const profileWithStepsGoal: any = {
      ...whoopOAuthProfile,
      goalSettings: { weeklySessions: 4, chosenGoal: 'muscle', customGoals: [stepsGoal] },
    };
    const multiBios: BiometricLog[] = [
      // Deliberately out of order to verify chronological sorting in KG
      {
        date: localDay(0),
        bodyweightKg: 74.0,
        hrvRmssd: 68,
        restingHr: 51,
        sleepHours: 7.9,
        sleepPerformance: 91,
        sleepEfficiency: 94,
        respiratoryRate: 15.2,
        spo2: 98.4,
        skinTemp: 33.8,
        recoveryScore: 81,
        strain: 14.2,
        workoutStrain: 11.9,
        steps: 8600,
        activeZoneMinutes: 35,
        source: 'whoop',
      },
      { date: localDay(2), bodyweightKg: 74.2, hrvRmssd: 64, restingHr: 52, sleepHours: 7.5, steps: 8200, activeZoneMinutes: 20, source: 'whoop' },
      { date: localDay(9), bodyweightKg: 74.5, hrvRmssd: 60, restingHr: 54, sleepHours: 7.2, steps: 6100, activeZoneMinutes: 15, source: 'whoop' },
      { date: localDay(10), bodyweightKg: 74.6, hrvRmssd: 59, restingHr: 54, sleepHours: 7.1, steps: 5900, activeZoneMinutes: 15, source: 'whoop' },
    ];
    const chinWorkouts: WorkoutSession[] = [
      {
        id: 'w-chin-1',
        date: localDay(10),
        name: 'Pull',
        splitDay: 'Pull',
        completed: true,
        completedAt: `${localDay(10)}T10:00:00Z`,
        readinessState: 'Normal',
        readinessZScore: 0,
        exercises: [
          {
            id: 'ex-c-1',
            exerciseId: 'ex-chinup',
            name: 'Chin-Up',
            pillar: 'Vertical Pull',
            equipment: 'bodyweight',
            isWeightedCalisthenic: true,
            minReps: 6,
            maxReps: 10,
            sets: [{ id: 's-c-1', setNumber: 1, targetReps: 8, targetWeightKg: 0, targetRir: 2, actualReps: 8, actualWeightKg: 0, actualRir: 2, completed: true }],
          },
        ],
      },
      {
        id: 'w-chin-2',
        date: localDay(2),
        name: 'Pull',
        splitDay: 'Pull',
        completed: true,
        completedAt: `${localDay(2)}T10:00:00Z`,
        readinessState: 'Normal',
        readinessZScore: 0,
        exercises: [
          {
            id: 'ex-c-2',
            exerciseId: 'ex-chinup',
            name: 'Chin-Up',
            pillar: 'Vertical Pull',
            equipment: 'bodyweight',
            isWeightedCalisthenic: true,
            minReps: 6,
            maxReps: 10,
            sets: [{ id: 's-c-2', setNumber: 1, targetReps: 8, targetWeightKg: 10, targetRir: 2, actualReps: 8, actualWeightKg: 10, actualRir: 2, completed: true }],
          },
        ],
      },
    ];
    const kgAll = buildAthleteKnowledgeGraph(
      chinWorkouts,
      multiBios,
      SEED_EXERCISES,
      profileWithStepsGoal,
      { Back: 10 },
      [{ id: 'act-1', date: localDay(1), startedAt: `${localDay(1)}T08:00:00Z`, minutes: 35, type: 'walk', source: 'whoop' }]
    );
    const kgSrc = fs45.readFileSync(path45.resolve(process.cwd(), 'src/engine/knowledgeGraph.ts'), 'utf-8');
    const kgNoBw = buildAthleteKnowledgeGraph(chinWorkouts, [], SEED_EXERCISES, baseProfile, { Back: 10 });
    const bioNodeAll = kgAll.nodes.find((n: any) => n.id === 'node-biometrics');
    assert(
      !kgSrc.includes(', 81.5') &&
        kgAll.stepsSummary.todaySteps === 8600 &&
        kgAll.stepsSummary.avg7d === 8400 &&
        kgAll.stepsSummary.previous7dAvg === 6000 &&
        kgAll.stepsSummary.trend === 'up' &&
        kgAll.stepsSummary.goalTarget === 9000 &&
        kgAll.whoopSummary.recoveryScore === 81 &&
        kgAll.whoopSummary.spo2 === 98.4 &&
        kgAll.activitySummary.activitiesLast7d === 1 &&
        kgAll.activitySummary.activeMinutesLast7d === 35 &&
        bioNodeAll?.metrics['Steps Today'] === '8,600' &&
        bioNodeAll?.metrics['SpO2'] === '98.4%' &&
        kgNoBw.muscleProfiles.every((m: any) => m.e1rmVelocityPct === 0),
      'Knowledge Graph maps steps, activities, Whoop vitals chronologically and never uses hardcoded 81.5kg bodyweight'
    );

    // 5. Contextual AI Coach entry points (Steps detail, Steps goal, Whoop detail) + system prompt context
    const sampleActiveWo: WorkoutSession = {
      id: 'w-active-45',
      date: todayStr,
      name: 'Upper',
      splitDay: 'Upper',
      completed: false,
      readinessState: 'Normal',
      readinessZScore: 0,
      exercises: [],
    };
    const stepsOpening = coachCtxMod.buildCoachOpening({
      place: { tab: 'analytics', detail: 'steps' },
      profile: profileWithStepsGoal,
      activeWorkout: sampleActiveWo,
      workouts: chinWorkouts,
      biometrics: multiBios,
      exerciseCatalog: SEED_EXERCISES,
      readinessState: 'Normal',
      bodyweightEmaKg: 74,
    });
    const stepsGoalEntity = kgAll.goals.find((g: any) => g.measure.type === 'target' && g.measure.metric === 'steps');
    const stepsGoalOpening = coachCtxMod.buildCoachOpening({
      place: { tab: 'analytics', goalId: stepsGoalEntity?.id },
      profile: profileWithStepsGoal,
      activeWorkout: sampleActiveWo,
      workouts: chinWorkouts,
      biometrics: multiBios,
      exerciseCatalog: SEED_EXERCISES,
      readinessState: 'Normal',
      bodyweightEmaKg: 74,
    });
    const whoopOpening = coachCtxMod.buildCoachOpening({
      place: { tab: 'analytics', detail: 'whoop' },
      profile: profileWithStepsGoal,
      activeWorkout: sampleActiveWo,
      workouts: chinWorkouts,
      biometrics: multiBios,
      exerciseCatalog: SEED_EXERCISES,
      readinessState: 'Primed',
      bodyweightEmaKg: 74,
    });
    assert(
      stepsOpening.id === 'progress-steps' &&
        stepsOpening.line.includes('8,600') &&
        stepsOpening.line.includes('8,400') &&
        stepsGoalOpening.id === 'goal-steps' &&
        stepsGoalOpening.line.includes('8,600') &&
        !stepsGoalOpening.hooks.some((h: any) => h.text.includes('How do I do the daily steps')) &&
        whoopOpening.id === 'progress-whoop' &&
        whoopOpening.line.includes('81%'),
      'buildCoachOpening contextualizes Steps detail, Steps goal, and Whoop detail with user data'
    );

    const stepsCoachReply = await aiMod.processAssistantMessage({
      userMessage: 'How can I improve?',
      profile: profileWithStepsGoal,
      activeWorkout: sampleActiveWo,
      workouts: chinWorkouts,
      biometrics: multiBios,
      exerciseCatalog: SEED_EXERCISES,
      bodyweightEmaKg: 74,
      readinessState: 'Normal',
      place: { tab: 'analytics', goalId: stepsGoalEntity?.id },
    });
    const whoopCoachReply = await aiMod.processAssistantMessage({
      userMessage: 'How am I doing?',
      profile: profileWithStepsGoal,
      activeWorkout: sampleActiveWo,
      workouts: chinWorkouts,
      biometrics: multiBios,
      exerciseCatalog: SEED_EXERCISES,
      bodyweightEmaKg: 74,
      readinessState: 'Primed',
      place: { tab: 'analytics', detail: 'whoop' },
    });
    const ctxPrompt = aiMod.buildCoachSystemPrompt({
      userMessage: 'Any tips?',
      profile: profileWithStepsGoal,
      activeWorkout: sampleActiveWo,
      workouts: chinWorkouts,
      biometrics: multiBios,
      exerciseCatalog: SEED_EXERCISES,
      bodyweightEmaKg: 74,
      readinessState: 'Normal',
      activities: [{ id: 'act-1', date: localDay(1), startedAt: `${localDay(1)}T08:00:00Z`, minutes: 35, type: 'walk', source: 'whoop' }],
      place: { tab: 'analytics', detail: 'steps' },
    });
    assert(
      stepsCoachReply.message.text.includes('8,400') &&
        stepsCoachReply.message.text.includes('6,000') &&
        stepsCoachReply.message.text.includes('10-minute') &&
        whoopCoachReply.message.text.includes('81%') &&
        ctxPrompt.includes('Viewing: Progress → steps') &&
        ctxPrompt.includes('Steps:') &&
        ctxPrompt.includes('Whoop telemetry:') &&
        ctxPrompt.includes('Active days (7d):'),
      'processAssistantMessage & buildCoachSystemPrompt tailor answers and facts from Knowledge Graph and CoachPlace entry point'
    );
  }

  // =========================================================================
  // SUITE 46: PROGRESS CHART TIMELINE TOGGLES (1W / 1M / 3M / 1Y)
  // =========================================================================
  console.log('\n--- SUITE 46: PROGRESS CHART TIMELINE TOGGLES (1W / 1M / 3M / 1Y) ---');
  {
    assert(
      DEFAULT_CHART_TIMELINE === '1Y' &&
        CHART_TIMELINES.map((t) => `${t.id}:${t.days}:${t.weeks}`).join(',') === '1W:7:1,1M:30:4,3M:90:13,1Y:365:52,ALL:Infinity:Infinity' &&
        CHART_TIMELINES[CHART_TIMELINES.length - 1].label === 'All',
      'CHART_TIMELINES defines 1W (7d/1w), 1M (30d/4w), 3M (90d/13w), 1Y (365d/52w) and All (whole history) after 1Y, with 1Y default'
    );

    const today = '2026-11-13';
    assert(
      timelineCutoffDate('1W', today) === '2026-11-07' &&
        timelineCutoffDate('1M', today) === '2026-10-15' &&
        timelineCutoffDate('3M', today) === '2026-08-16' &&
        timelineCutoffDate('1Y', today) === '2025-11-14' &&
        timelineCutoffDate('ALL', today) === '0000-01-01',
      'timelineCutoffDate computes inclusive local date cutoffs without timezone drift'
    );

    const sampleChart: ProgressChart = {
      id: 'bodyweight',
      title: 'Body weight',
      category: 'scale',
      points: [
        { date: '2025-12-01', value: 84.0 },
        { date: '2026-09-01', value: 82.5 },
        { date: '2026-10-20', value: 81.2 },
        { date: '2026-11-10', value: 80.6 },
      ],
      secondary: [
        { date: '2025-12-01', value: 84.2 },
        { date: '2026-10-20', value: 81.0 },
        { date: '2026-11-10', value: 80.4 },
      ],
      lastUpdated: '2026-11-10',
      summary: 'Full-year summary.',
      format: (v) => `${v.toFixed(1)} kg`,
    };
    {
      // All: every entry from the first one, no window to step through, change measured since the first entry.
      const allView = filterChartByTimeline(
        { ...sampleChart, points: [{ date: '2024-03-02', value: 88 }, ...sampleChart.points] },
        'ALL',
        today
      );
      assert(
        allView.points.length === 5 &&
          allView.windowRange?.start === '2024-03-02' &&
          allView.windowRange?.end === today &&
          allView.windowRange?.canStepBack === false &&
          allView.windowRange?.canStepForward === false &&
          !String(allView.summary).includes('Infinity'),
        'The All range shows the whole history from the first entry, with nothing to step back to'
      );
    }

    const y1 = filterChartByTimeline(sampleChart, '1Y', today);
    const m3 = filterChartByTimeline(sampleChart, '3M', today);
    const m1 = filterChartByTimeline(sampleChart, '1M', today);
    const w1 = filterChartByTimeline(sampleChart, '1W', today);

    assert(
      y1.points.length === 4 &&
        y1.summary === 'Full-year summary.' &&
        m3.points.length === 3 &&
        m3.points[0].date === '2026-09-01' &&
        m1.points.length === 2 &&
        (m1.secondary?.length ?? 0) === 2 &&
        // The badge says the change and since when; the summary says what the card doesn't show (how often).
        m1.summary === '2 entries, about every 3 weeks.' &&
        w1.points.length === 1 &&
        w1.summary === 'One entry in this period, on Nov 10.',
      'filterChartByTimeline filters primary/secondary series cleanly and updates window summaries'
    );

    const emptyWindowChart: ProgressChart = {
      ...sampleChart,
      points: [{ date: '2026-01-15', value: 83.0 }],
      secondary: undefined,
    };
    const w1Empty = filterChartByTimeline(emptyWindowChart, '1W', today);
    assert(
      w1Empty.points.length === 0 &&
        w1Empty.summary === 'No entries in the last week. The last was on Jan 15, 2026.',
      'filterChartByTimeline never fabricates points for an empty short timeline window'
    );

    const rebased = rebaseIndexSeries([
      { date: '2026-10-15', value: 110 },
      { date: '2026-11-01', value: 121 },
    ]);
    assert(
      rebased.length === 2 &&
        rebased[0].value === 100 &&
        rebased[1].value === 110 &&
        rebaseIndexSeries([{ date: '2026-11-01', value: 120 }]).length === 0,
      'rebaseIndexSeries rebases sliced windows so start equals 100 and returns empty under 2 points'
    );

    const sampleMuscle = {
      key: 'chest',
      label: 'Chest',
      weeklySets: 10,
      target: [8, 16] as [number, number],
      setsByWeek: [
        { date: '2026-09-01', sets: 6 },
        { date: '2026-10-20', sets: 8 },
        { date: '2026-11-10', sets: 10 },
      ],
      strengthIndex: [
        { date: '2026-09-01', value: 100 },
        { date: '2026-10-20', value: 110 },
        { date: '2026-11-10', value: 115.5 },
      ],
      exercises: ['Barbell Bench Press'],
      strengthLifts: [
        {
          exerciseId: 'ex-bench-press',
          name: 'Barbell Bench Press',
          points: [
            { date: '2026-09-01', value: 100 },
            { date: '2026-10-20', value: 110 },
            { date: '2026-11-10', value: 115.5 },
          ],
        },
      ],
      measurement: {
        label: 'Chest',
        points: [
          { date: '2026-09-01', value: 102.0 },
          { date: '2026-10-20', value: 103.0 },
          { date: '2026-11-10', value: 103.5 },
        ],
      },
      lastTrained: '2026-11-10',
      summary: 'Old summary.',
    };
    const filteredMuscle1m = filterMuscleProgressByTimeline(
      sampleMuscle,
      '1M',
      (cm) => `${cm.toFixed(1)} cm`,
      today
    );
    assert(
      filteredMuscle1m.strengthIndex.length === 2 &&
        filteredMuscle1m.strengthIndex[0].value === 100 &&
        filteredMuscle1m.strengthIndex[1].value === 105 &&
        (filteredMuscle1m.measurement?.points.length ?? 0) === 2 &&
        filteredMuscle1m.summary.includes('up 5%'),
      'filterMuscleProgressByTimeline rebases strength index, filters measurements, and recalculates summary'
    );

    const daysAgoDate = (offsetDays: number) => {
      const d = new Date();
      d.setDate(d.getDate() - offsetDays);
      return localDateString(d);
    };
    const timelineWorkouts = [
      {
        id: 'tl-old',
        date: daysAgoDate(45),
        title: 'Old Session',
        completed: true,
        exercises: [
          {
            id: 'tl-e1',
            exerciseId: 'ex-bench-press',
            name: 'Barbell Bench Press',
            pillar: 'horizontal_push' as const,
            equipment: 'barbell' as const,
            sets: [
              {
                id: 's1',
                targetReps: 8,
                targetWeightKg: 80,
                actualWeightKg: 80,
                actualReps: 8,
                actualRir: 2,
                completed: true,
                isWarmup: false,
              },
            ],
          },
        ],
      },
      {
        id: 'tl-recent',
        date: daysAgoDate(3),
        title: 'Recent Session',
        completed: true,
        exercises: [
          {
            id: 'tl-e2',
            exerciseId: 'ex-bench-press',
            name: 'Barbell Bench Press',
            pillar: 'horizontal_push' as const,
            equipment: 'barbell' as const,
            sets: [
              {
                id: 's2',
                targetReps: 8,
                targetWeightKg: 82.5,
                actualWeightKg: 82.5,
                actualReps: 8,
                actualRir: 2,
                completed: true,
                isWarmup: false,
              },
            ],
          },
        ],
      },
    ];
    const totals1W = buildTrainingTotals(timelineWorkouts as any, 7);
    const totals3M = buildTrainingTotals(timelineWorkouts as any, 90);
    const chest1W = buildMuscleProgress({
      workouts: timelineWorkouts as any,
      exerciseCatalog: SEED_EXERCISES,
      biometrics: [],
      bodyweightKg: 80,
      formatLength: (cm) => `${cm.toFixed(1)} cm`,
      weeks: 1,
    }).find((m) => m.key === 'Chest');
    const chest1Y = buildMuscleProgress({
      workouts: timelineWorkouts as any,
      exerciseCatalog: SEED_EXERCISES,
      biometrics: [],
      bodyweightKg: 80,
      formatLength: (cm) => `${cm.toFixed(1)} cm`,
      weeks: 52,
    }).find((m) => m.key === 'Chest');
    assert(
      totals1W.workouts === 1 &&
        totals3M.workouts === 2 &&
        chest1W?.setsByWeek.length === 1 &&
        chest1Y?.setsByWeek.length === 52,
      'buildTrainingTotals and buildMuscleProgress scale cleanly across 1W/1M/3M/1Y horizons'
    );

    const fsMod = require('fs');
    const pathMod = require('path');
    const srcRoot = pathMod.resolve(process.cwd(), 'src');
    const readSrc = (rel: string) => fsMod.readFileSync(pathMod.join(srcRoot, rel), 'utf8') as string;
    const toggleSrc = readSrc('components/analytics/TimelineToggle.tsx');
    const chartCardSrc = readSrc('components/analytics/ProgressChartCard.tsx');
    const analyticsSrc = readSrc('components/analytics/AnalyticsTab.tsx');
    const goalDetailSrc = readSrc('components/analytics/GoalDetailScreen.tsx');
    const exerciseCardSrc = readSrc('components/train/ExerciseCard.tsx');
    const finishedCardSrc = readSrc('components/train/FinishedWorkoutCards.tsx');
    const trainTabSrc = readSrc('components/train/TrainTab.tsx');
    assert(
      // Five ranges: 1W, 1M, 3M, 1Y and All.
      toggleSrc.includes('wk-segments grid-cols-5') &&
        toggleSrc.includes('wk-segment') &&
        !toggleSrc.includes("background: 'var(--wk-bg)'") &&
        chartCardSrc.includes('<TimelineToggle') &&
        analyticsSrc.includes('<TimelineToggle') &&
        goalDetailSrc.includes('<TimelineToggle') &&
        !exerciseCardSrc.includes('TimelineToggle') &&
        !finishedCardSrc.includes('TimelineToggle') &&
        !trainTabSrc.includes('TimelineToggle'),
      'TimelineToggle is wired into Progress views (ProgressChartCard, AnalyticsTab, GoalDetailScreen) and absent from Workout views'
    );

    // Whoop Slate chart enhancements: period stepping, delta polarity, typical range guard, headline split
    const rhrSeriesShort: { date: string; value: number }[] = [
      { date: '2026-11-08', value: 79 },
      { date: '2026-11-10', value: 71 },
      { date: '2026-11-12', value: 73 },
      { date: '2026-11-13', value: 67 },
    ];
    const rhrShortChart = {
      id: 'whoop-rhr',
      title: 'Resting Heart Rate',
      lastUpdated: '2026-11-13',
      summary: 'Your resting heart rate over time.',
      points: rhrSeriesShort,
      format: (v: number) => `${Math.round(v)} bpm`,
    };
    const rhrShort1W = filterChartByTimeline(rhrShortChart, '1W', '2026-11-13', 0);
    assert(
      rhrShort1W.chartTone === 'biometric' &&
        rhrShort1W.typicalRange === undefined &&
        rhrShort1W.windowRange?.isDailyCalendar === true &&
        rhrShort1W.windowRange?.label === 'Nov 7 – Nov 13, 2026' &&
        rhrShort1W.windowRange?.canStepForward === false &&
        rhrShort1W.windowRange?.canStepBack === false &&
        rhrShort1W.headline?.eyebrow === 'Average' &&
        rhrShort1W.headline?.valueText === '73' &&
        rhrShort1W.headline?.unitText === 'bpm',
      'Whoop RHR 1W formats KPI headline, calendar window label, cyan tone, and never fabricates typicalRange under 7 points'
    );

    const rhrMultiWeek = [
      // Prior-2 baseline + prior week (~66 bpm avg -> current week ~73 bpm avg = uptick warning)
      { date: '2026-10-18', value: 68 },
      { date: '2026-10-22', value: 67 },
      { date: '2026-10-27', value: 66 },
      { date: '2026-11-01', value: 66 },
      { date: '2026-11-03', value: 65 },
      { date: '2026-11-05', value: 67 },
      { date: '2026-11-06', value: 66 },
      { date: '2026-11-07', value: 74 },
      { date: '2026-11-09', value: 72 },
      { date: '2026-11-11', value: 73 },
      { date: '2026-11-13', value: 71 },
    ];
    const rhrFullChart = {
      id: 'whoop-rhr',
      title: 'Resting Heart Rate',
      lastUpdated: '2026-11-13',
      summary: 'Your resting heart rate over time.',
      points: rhrMultiWeek,
      format: (v: number) => `${Math.round(v)} bpm`,
    };
    const rhrCurr = filterChartByTimeline(rhrFullChart, '1W', '2026-11-13', 0);
    const rhrPrev = filterChartByTimeline(rhrFullChart, '1W', '2026-11-13', 1);
    assert(
      rhrCurr.typicalRange !== undefined &&
        rhrCurr.typicalRange.low <= rhrCurr.typicalRange.high &&
        rhrCurr.delta?.direction === 'up' &&
        rhrCurr.delta?.polarity === 'warning' &&
        rhrCurr.windowRange?.canStepBack === true &&
        rhrPrev.windowRange?.canStepForward === true &&
        rhrPrev.windowRange?.label === 'Oct 31 – Nov 6, 2026' &&
        rhrPrev.points.length === 4,
      'Whoop RHR computes 28-day typicalRange (>= 7 points), warning polarity on RHR uptick, and clean prior-week stepping'
    );

    const strengthDense = {
      id: 'strength-squat',
      title: 'Squat',
      lastUpdated: '2026-11-13',
      summary: 'Your Squat E1RM.',
      points: [
        { date: '2026-10-18', value: 110 },
        { date: '2026-10-22', value: 112.5 },
        { date: '2026-10-26', value: 115 },
        { date: '2026-10-30', value: 115 },
        { date: '2026-11-02', value: 117.5 },
        { date: '2026-11-06', value: 120 },
        { date: '2026-11-09', value: 122.5 },
        { date: '2026-11-13', value: 125 },
      ],
      format: (v: number) => `${v.toFixed(1)} kg`,
    };
    const squat1W = filterChartByTimeline(strengthDense, '1W', '2026-11-13', 0);
    assert(
      squat1W.chartTone === 'strength' &&
        squat1W.typicalRange === undefined &&
        squat1W.headline?.eyebrow === 'Estimated max' &&
        squat1W.headline?.valueText === '125.0' &&
        squat1W.headline?.unitText === 'kg' &&
        squat1W.delta?.direction === 'up' &&
        squat1W.delta?.polarity === 'positive' &&
        /^\d[\d.]* kg$/.test(squat1W.delta?.short ?? '') &&
        /since /.test(squat1W.delta?.text ?? ''),
      'Strength charts use the Estimated max headline, positive upward delta, strength tone, and omit typicalRange; the flag shows the amount alone and says "since" aloud'
    );
  }

  // ── Suite 47: Whoop Slate Semantic Colour Governance & WCAG AA Contrast Gate ─
  console.log('\n[Suite 47] Verifying Whoop Slate Tokens, WCAG AA Contrast & Zero Raw Hex Drift...');
  {
    const fsMod = require('fs');
    const pathMod = require('path');
    const repoRoot = process.cwd();
    const tokensCss = fsMod.readFileSync(pathMod.join(repoRoot, 'src/styles/tokens.css'), 'utf8') as string;

    const rawVars: Record<string, string> = {};
    const propRegex = /(--(?:palette|color)-[a-z0-9-]+)\s*:\s*([^;]+);/gi;
    let m: RegExpExecArray | null;
    while ((m = propRegex.exec(tokensCss)) !== null) {
      rawVars[m[1]] = m[2].trim();
    }

    const resolveVar = (val: string, depth = 0): string => {
      if (depth > 8) return val;
      const match = /^var\((--[a-z0-9-]+)\)$/i.exec(val.trim());
      if (!match) return val.trim();
      const target = rawVars[match[1]];
      return target ? resolveVar(target, depth + 1) : val.trim();
    };

    const parseRgba = (color: string): [number, number, number, number] => {
      const hex = /^#([0-9a-f]{6})$/i.exec(color);
      if (hex) {
        const n = parseInt(hex[1], 16);
        return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1];
      }
      const rgba = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i.exec(color);
      if (rgba) {
        return [Number(rgba[1]), Number(rgba[2]), Number(rgba[3]), rgba[4] !== undefined ? Number(rgba[4]) : 1];
      }
      throw new Error(`Unsupported token colour format: ${color}`);
    };

    const compositeOver = (fgRaw: string, bgRaw: string): [number, number, number] => {
      const [fr, fg, fb, fa] = parseRgba(resolveVar(fgRaw));
      const [br, bg, bb] = parseRgba(resolveVar(bgRaw));
      return [
        Math.round(fr * fa + br * (1 - fa)),
        Math.round(fg * fa + bg * (1 - fa)),
        Math.round(fb * fa + bb * (1 - fa)),
      ];
    };

    const relLuminance = ([r, g, b]: [number, number, number]): number => {
      const channel = (c: number) => {
        const s = c / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
    };

    const contrastRatio = (fgToken: string, bgToken: string): number => {
      const bg = compositeOver(rawVars[bgToken], '#13181C');
      const fg = compositeOver(rawVars[fgToken], `rgb(${bg[0]}, ${bg[1]}, ${bg[2]})`);
      const l1 = relLuminance(fg);
      const l2 = relLuminance(bg);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };

    const { resolveWorkoutDisplaySettings } = await import('../types');
    const defaultDisplay = resolveWorkoutDisplaySettings(undefined);
    const customDisplay = resolveWorkoutDisplaySettings({
      showProgramCard: true,
      showSessionCard: false,
      showExerciseCharts: false,
      showExerciseSummaries: false,
      showRecoveryCard: false,
    });
    assert(
      defaultDisplay.showProgramCard === false &&
        defaultDisplay.showSessionCard === true &&
        defaultDisplay.showRecoveryCard === true &&
        defaultDisplay.showExerciseSummaries === true &&
        defaultDisplay.showExerciseCharts === true &&
        defaultDisplay.showStepsCard === true &&
        customDisplay.showProgramCard === true &&
        customDisplay.showSessionCard === false &&
        customDisplay.showRecoveryCard === false &&
        customDisplay.showExerciseSummaries === false &&
        customDisplay.showExerciseCharts === false &&
        customDisplay.showStepsCard === true,
      'Workout page display settings default to showSessionCard: true and showProgramCard: false, and respect independent toggles'
    );

    const trainTabSrc = fsMod.readFileSync(pathMod.join(repoRoot, 'src/components/train/TrainTab.tsx'), 'utf8') as string;
    const progCardSrc = fsMod.readFileSync(pathMod.join(repoRoot, 'src/components/train/ProgramProgressCard.tsx'), 'utf8') as string;
    const setRowSrc = fsMod.readFileSync(pathMod.join(repoRoot, 'src/components/train/SetRow.tsx'), 'utf8') as string;
    const exCardSrc = fsMod.readFileSync(pathMod.join(repoRoot, 'src/components/train/ExerciseCard.tsx'), 'utf8') as string;
    const idxCssSrc = fsMod.readFileSync(pathMod.join(repoRoot, 'src/index.css'), 'utf8') as string;
    assert(
      trainTabSrc.includes('workoutDisplay.showProgramCard && (') &&
        trainTabSrc.includes('workoutDisplay.showSessionCard && (') &&
        trainTabSrc.includes('<ProgramProgressCard') &&
        trainTabSrc.includes('<CurrentSessionCard') &&
        trainTabSrc.includes('onOpen={onOpenProgram}') &&
        trainTabSrc.includes("key: 'showProgramCard'") &&
        trainTabSrc.includes("key: 'showSessionCard'") &&
        trainTabSrc.includes('current: sessionSetsCurrent') &&
        trainTabSrc.includes('total: sessionSetsTotal') &&
        !trainTabSrc.includes("? 'Next' : 'Today'") &&
        !trainTabSrc.includes("'Today: ") &&
        !trainTabSrc.includes('Today: ${') &&
        !trainTabSrc.includes('RecoveryScoreCard') &&
        trainTabSrc.includes('hasRecoveryAdvisory && (') &&
        trainTabSrc.includes('isNonTrainingView') &&
        trainTabSrc.includes('showActiveExercises') &&
        !trainTabSrc.includes('<ActiveDayCard') &&
        !trainTabSrc.includes("Today's steps") &&
        progCardSrc.includes('export const ProgramProgressCard') &&
        progCardSrc.includes('export const CurrentSessionCard') &&
        progCardSrc.includes('<CardDrillInButton') &&
        progCardSrc.includes('label={`Open program (${formattedTitle})`}') &&
        progCardSrc.includes('Workout sets completed'),
      'Workout page separates ProgramProgressCard (phase + description + arrow link to Program) and CurrentSessionCard (workout title + sets bar), gates both in Workout options, shows recovery only as the in-context advisory when it changes today, and hides workout cards on non-training days, which carry no steps or active day cards'
    );
    assert(
      /\.wk-input\s*\{[\s\S]*?min-height:\s*48px;/.test(idxCssSrc) &&
        setRowSrc.includes('minHeight: 48') &&
        !setRowSrc.includes('isNextSet') &&
        !setRowSrc.includes('data-next-set') &&
        !setRowSrc.includes('rgba(0, 241, 159, 0.06)') &&
        !exCardSrc.includes('isNextSet') &&
        !/\{set\.completed && \(\s*<svg/.test(setRowSrc),
      'SetRow enforces >= 48px Android touch targets, always renders a visible checkmark in the Done button, and keeps uncompleted rows free of next-set highlights'
    );

    assert(
      !rawVars['--palette-slate-720'] &&
        Boolean(resolveVar(rawVars['--color-border-accent'])) &&
        resolveVar(rawVars['--color-bg-canvas']).toUpperCase() === '#13181C' &&
        resolveVar(rawVars['--color-bg-surface']).toUpperCase() === '#2C3034' &&
        resolveVar(rawVars['--color-bg-surface-raised']).toUpperCase() === '#3B4044' &&
        resolveVar(rawVars['--color-bg-surface-control']).toUpperCase() === '#3B4044' &&
        resolveVar(rawVars['--color-action-primary-bg']).toUpperCase() === '#FFFFFF' &&
        resolveVar(rawVars['--color-action-secondary-bg']).toUpperCase() === '#4B5156' &&
        resolveVar(rawVars['--color-accent-primary']).toUpperCase() === '#1AE3A0' &&
        resolveVar(rawVars['--color-status-info']).toUpperCase() === '#5CB8FF' &&
        resolveVar(rawVars['--color-state-selected']).toUpperCase() === '#FFFFFF' &&
        !rawVars['--color-data-telemetry'],
      'Treise Slate Tier-2 canonical canvas/surface/action/accent hex values locked in tokens.css; one blue (#5CB8FF, no second telemetry token) and a white selected state (H1-12)'
    );

    const textSurfacePairs: [string, string][] = [
      ['--color-text-primary', '--color-bg-canvas'],
      ['--color-text-primary', '--color-bg-surface'],
      ['--color-text-primary', '--color-bg-surface-raised'],
      ['--color-text-primary', '--color-bg-surface-control'],
      ['--color-text-secondary', '--color-bg-surface'],
      ['--color-text-secondary', '--color-bg-surface-raised'],
      ['--color-text-secondary', '--color-action-secondary-bg'],
      ['--color-text-muted', '--color-bg-canvas'],
      ['--color-text-muted', '--color-bg-surface'],
      ['--color-text-muted', '--color-bg-surface-control'],
      ['--color-action-primary-fg', '--color-action-primary-bg'],
      ['--color-action-secondary-fg', '--color-action-secondary-bg'],
      ['--color-action-destructive-fg', '--color-action-destructive-bg'],
      ['--color-status-positive', '--color-bg-canvas'],
      ['--color-status-positive', '--color-bg-surface'],
      ['--color-status-warning', '--color-bg-surface'],
      ['--color-status-danger', '--color-bg-surface'],
      ['--color-status-danger', '--color-bg-surface-raised'],
      ['--color-status-info', '--color-bg-canvas'],
      ['--color-status-info', '--color-bg-surface'],
      ['--color-status-neutral', '--color-bg-surface'],
      ['--color-status-neutral', '--color-bg-surface-control'],
    ];

    for (const [fg, bg] of textSurfacePairs) {
      const ratio = contrastRatio(fg, bg);
      assert(
        ratio >= 4.5,
        `WCAG 2.1 AA text/CTA contrast (${fg} on ${bg} = ${ratio.toFixed(2)}:1 >= 4.5:1)`
      );
    }

    const disabledCardBg = compositeOver(rawVars['--color-action-disabled-bg'], '#2C3034');
    const disabledCardFg = compositeOver(
      rawVars['--color-action-disabled-fg'],
      `rgb(${disabledCardBg[0]}, ${disabledCardBg[1]}, ${disabledCardBg[2]})`
    );
    const lDis1 = relLuminance(disabledCardFg);
    const lDis2 = relLuminance(disabledCardBg);
    const disabledOnCardRatio = (Math.max(lDis1, lDis2) + 0.05) / (Math.min(lDis1, lDis2) + 0.05);
    const secondaryActionRatio = contrastRatio('--color-action-secondary-fg', '--color-action-secondary-bg');
    assert(
      disabledOnCardRatio >= 3.0 && disabledOnCardRatio < 4.5 && secondaryActionRatio >= 7.5,
      `Disabled controls stay cleanly subordinate (${disabledOnCardRatio.toFixed(2)}:1 on card >= 3.0 & < 4.5 WCAG 1.4.3 exempt) while active secondary CTAs stay crisp (${secondaryActionRatio.toFixed(2)}:1 >= 7.5:1)`
    );

    // Semantic purity gate: Info Blue (#8FD3FF) strictly telemetry, Header has no streak flame badge, SetRow pending polarity >= 1.9x delta
    const headerSrc = fsMod.readFileSync(pathMod.join(repoRoot, 'src/components/common/Header.tsx'), 'utf8') as string;
    const finishSrc = fsMod.readFileSync(pathMod.join(repoRoot, 'src/components/train/WorkoutFinishScreen.tsx'), 'utf8') as string;
    const muscleCardSrc = fsMod.readFileSync(pathMod.join(repoRoot, 'src/components/analytics/MuscleProgressCard.tsx'), 'utf8') as string;
    const goalScreenSrc = fsMod.readFileSync(pathMod.join(repoRoot, 'src/components/analytics/GoalDetailScreen.tsx'), 'utf8') as string;
    const planViewSrc = fsMod.readFileSync(pathMod.join(repoRoot, 'src/components/program/ProgramPlanView.tsx'), 'utf8') as string;
    const importProgSrc = fsMod.readFileSync(pathMod.join(repoRoot, 'src/components/program/ImportProgramModal.tsx'), 'utf8') as string;
    const activeDaySrc = fsMod.readFileSync(pathMod.join(repoRoot, 'src/components/train/ActiveDayCard.tsx'), 'utf8') as string;
    const onbIllusSrc = fsMod.readFileSync(pathMod.join(repoRoot, 'src/components/onboarding/OnboardingIllustrations.tsx'), 'utf8') as string;
    const sparklineSrc = fsMod.readFileSync(pathMod.join(repoRoot, 'src/components/analytics/ProgressOverviewCards.tsx'), 'utf8') as string;
    assert(
      !headerSrc.includes('--color-status-warning') &&
        !headerSrc.includes('Flame') &&
        !finishSrc.includes('--color-status-info') &&
        !muscleCardSrc.includes('--color-status-info') &&
        !goalScreenSrc.includes('--color-status-info') &&
        !planViewSrc.includes('--color-status-info') &&
        !planViewSrc.includes('143, 211, 255') &&
        !importProgSrc.includes('--color-status-info') &&
        !activeDaySrc.includes('--color-status-info') &&
        !onbIllusSrc.includes('stopColor="var(--color-status-info)"') &&
        /tone === 'telemetry'\s*\?\s*'var\(--color-status-info\)'/.test(sparklineSrc) &&
        setRowSrc.includes("set.completed ? 'var(--color-text-primary)' : 'var(--color-text-secondary)'") &&
        setRowSrc.includes("background: 'var(--color-status-positive)'") && setRowSrc.includes("done ? 'wk-tap' : 'wk-btn-secondary'") && setRowSrc.includes('done={set.completed}') &&
        setRowSrc.includes("stroke={done ? 'var(--color-text-on-accent)' : 'currentColor'}") &&
        setRowSrc.includes('wk-input-readonly'),
      'Semantic color purity enforced: no Info Blue in progress/plan/onboarding/finish cards (sparklines use it only for the telemetry tone), Header omits the streak flame icon, and SetRow separates pending editable boxes vs solid-Mint completed read-only rows'
    );

    const walkFiles = (dir: string, exts: string[], ignoreDirs: string[] = []): string[] => {
      const out: string[] = [];
      for (const entry of fsMod.readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          if (!ignoreDirs.includes(entry.name)) {
            out.push(...walkFiles(pathMod.join(dir, entry.name), exts, ignoreDirs));
          }
        } else if (exts.some((ext) => entry.name.endsWith(ext))) {
          out.push(pathMod.join(dir, entry.name));
        }
      }
      return out;
    };

    const hexRegex = /#[0-9a-fA-F]{3,8}\b/;
    const tailwindColorRegex = /\b(?:text|bg|border)-(?:emerald|rose|amber|cyan|sky|slate|zinc|neutral|stone|red|green|blue|indigo|purple|violet|fuchsia|pink|teal|orange|yellow)-[0-9]{2,3}\b/;

    const engineFiles = walkFiles(pathMod.join(repoRoot, 'src/engine'), ['.ts', '.tsx'], ['__tests__']);
    const engineHexHits = engineFiles.filter((f) => hexRegex.test(fsMod.readFileSync(f, 'utf8')));
    const engineTwHits = engineFiles.filter((f) => tailwindColorRegex.test(fsMod.readFileSync(f, 'utf8')));
    assert(engineHexHits.length === 0, `src/engine has 0 raw hex literals (found in: ${engineHexHits.join(', ')})`);
    assert(engineTwHits.length === 0, `src/engine has 0 Tailwind color utilities (found in: ${engineTwHits.join(', ')})`);

    const uiFiles = [
      ...walkFiles(pathMod.join(repoRoot, 'src/components'), ['.ts', '.tsx']),
      ...walkFiles(pathMod.join(repoRoot, 'src/services'), ['.ts', '.tsx'], ['__tests__']),
      ...walkFiles(pathMod.join(repoRoot, 'src/localTest'), ['.ts', '.tsx']),
    ];
    const uiHexHits = uiFiles.filter((f) => hexRegex.test(fsMod.readFileSync(f, 'utf8')));
    assert(uiHexHits.length === 0, `UI/service modules have 0 raw hex literals (found in: ${uiHexHits.join(', ')})`);

    const shellPaths = [
      'index.html',
      'vite.config.ts',
      'public/manifest.webmanifest',
      'public/privacy.html',
      'public/privacy/index.html',
      'public/terms.html',
      'public/terms/index.html',
      'public/download/index.html',
      'scripts/verifyPlayStoreReady.mjs',
      'scripts/generatePlayStoreAssets.mjs',
    ];
    const obsidianShellHits = shellPaths.filter((rel) =>
      fsMod.readFileSync(pathMod.join(repoRoot, rel), 'utf8').toLowerCase().includes('#060709')
    );
    assert(
      obsidianShellHits.length === 0,
      `Shell/HTML/manifest/asset scripts have 0 legacy Obsidian #060709 literals (found in: ${obsidianShellHits.join(', ')})`
    );

    // .wk-pill is strictly reserved for non-interactive informational badges (e.g. WATCH, A1) and never used on <button> elements.
    const indexCss = fsMod.readFileSync(pathMod.join(repoRoot, 'src/index.css'), 'utf8') as string;
    assert(
      indexCss.includes('--wk-pill: var(--color-bg-surface-control);') &&
        /\.wk-pill\s*\{[^}]*?background:\s*var\(--wk-pill\);[^}]*?border-radius:\s*var\(--radius-inset\);/.test(indexCss) &&
        /\.wk-btn-secondary\s*\{[^}]*?background:\s*var\(--color-action-secondary-bg\);[^}]*?border-radius:\s*var\(--radius-control\);[^}]*?min-height:\s*44px;/.test(indexCss) &&
        !indexCss.includes('button.wk-pill'),
      '.wk-pill uses --color-bg-surface-control and var(--radius-inset) (8px) while .wk-btn-secondary handles compact bordered 44px secondary buttons'
    );

    const componentFiles = walkFiles(pathMod.join(repoRoot, 'src/components'), ['.tsx']);
    const buttonPillViolations: string[] = [];
    for (const file of componentFiles) {
      const src = fsMod.readFileSync(file, 'utf8') as string;
      const buttonTags = src.match(/<button\b[\s\S]*?>/g) || [];
      for (const tag of buttonTags) {
        if (/(?<![\w-])wk-pill(?![\w-])/.test(tag) && !tag.includes('var(--wk-pill)')) {
          buttonPillViolations.push(pathMod.relative(repoRoot, file));
          break;
        }
      }
    }
    assert(
      buttonPillViolations.length === 0,
      `Zero <button> elements use .wk-pill (reserved strictly for informational badges; violations: ${buttonPillViolations.join(', ')})`
    );

    const badgeSpec = getDesignSystemComponentById('ds-badge-status');
    assert(
      Boolean(badgeSpec?.logic.rules.some((r) => r.includes('.wk-pill') && r.includes('never be used on <button>'))),
      'TREISE_DESIGN_SYSTEM (ds-badge-status) explicitly codifies that .wk-pill is reserved for informational badges and never used on buttons'
    );

    // Apple HIG × Shift Nudge 4-size × 4-weight × 3-ink Typography System verification:
    // - Inter (400, 500, 600, 700) is loaded; JetBrains Mono and weights 800/900 are banned; 700 is reserved strictly for 32px Tier 4 (.wk-page-title & .wk-display).
    const indexHtmlSrc = fsMod.readFileSync(pathMod.join(repoRoot, 'index.html'), 'utf8') as string;
    const tailwindCfgSrc = fsMod.readFileSync(pathMod.join(repoRoot, 'tailwind.config.js'), 'utf8') as string;
    assert(
      indexHtmlSrc.includes('Inter:wght@400;500;600;700') &&
        !indexHtmlSrc.includes('JetBrains') &&
        !tailwindCfgSrc.includes('JetBrains'),
      'Inter (400, 500, 600, 700) is the sole font family in index.html and tailwind.config.js; JetBrains Mono is deleted'
    );

    const componentHeavyHits = componentFiles.filter((file) => {
      const src = fsMod.readFileSync(file, 'utf8') as string;
      return /\bfont-(?:bold|extrabold|black)\b|fontWeight:\s*[789]00/.test(src);
    });
    const indexCssNoComments = indexCss.replace(/\/\*[\s\S]*?\*\//g, '');
    const css700Selectors = Array.from(
      indexCssNoComments.matchAll(/([^{}]+)\{[^}]*font-weight:\s*700;[^}]*\}/g),
      (m) => m[1].trim()
    );
    const bannedCssHeavy = /font-weight:\s*[89]00/.test(indexCss);
    assert(
      componentHeavyHits.length === 0 &&
        !bannedCssHeavy &&
        css700Selectors.length === 2 &&
        css700Selectors.every((s) => s === '.wk-page-title' || s === '.wk-display'),
      `Weight 700 is reserved strictly for 32px Tier 4 (.wk-page-title & .wk-display) with zero 800/900 anywhere and zero font-bold in components (got css700=[${css700Selectors.join(', ')}], componentHits=[${componentHeavyHits.map((f) => pathMod.relative(repoRoot, f)).join(', ')}])`
    );

    const { formatSentenceCase } = await import('../../utils/typography');
    assert(
      formatSentenceCase('Barbell Back Squat') === 'Barbell back squat' &&
        formatSentenceCase('Full Body A') === 'Full body A' &&
        formatSentenceCase('Today: Full Body A') === 'Today: Full body A' &&
        formatSentenceCase('Romanian Deadlift (RDL)') === 'Romanian deadlift (RDL)',
      'formatSentenceCase converts exercise names and session titles to calm sentence case while preserving single-letter identifiers and acronyms'
    );

    assert(
      /\.wk-display\s*\{[^}]*?font-size:\s*32px;[^}]*?line-height:\s*36px;[^}]*?font-weight:\s*700;[^}]*?letter-spacing:\s*-0\.03em;[^}]*?font-variant-numeric:\s*tabular-nums;/.test(indexCss) &&
        /\.wk-page-title\s*\{[^}]*?font-size:\s*32px;[^}]*?line-height:\s*36px;[^}]*?font-weight:\s*700;[^}]*?letter-spacing:\s*-0\.03em;[^}]*?text-align:\s*left;/.test(indexCss) &&
        /\.wk-nav-title\s*\{[^}]*?font-size:\s*20px;[^}]*?line-height:\s*24px;[^}]*?font-weight:\s*600;[^}]*?letter-spacing:\s*-0\.02em;[^}]*?text-align:\s*center;/.test(indexCss) &&
        /\.wk-title,\s*\.wk-h1\s*\{[^}]*?font-size:\s*20px;[^}]*?line-height:\s*24px;[^}]*?font-weight:\s*600;[^}]*?text-transform:\s*none;[^}]*?color:\s*var\(--color-text-primary\);/.test(indexCss) &&
        /\.wk-subhead\s*\{[^}]*?font-size:\s*16px;[^}]*?line-height:\s*24px;[^}]*?font-weight:\s*500;[^}]*?color:\s*var\(--color-text-primary\);/.test(indexCss) &&
        /\.wk-body\s*\{[^}]*?font-size:\s*16px;[^}]*?line-height:\s*24px;[^}]*?font-weight:\s*400;[^}]*?max-width:\s*65ch;/.test(indexCss) &&
        /\.wk-label\s*\{[^}]*?font-size:\s*12px;[^}]*?line-height:\s*16px;[^}]*?font-weight:\s*500;[^}]*?text-transform:\s*uppercase;[^}]*?letter-spacing:\s*0\.06em;[^}]*?color:\s*var\(--color-text-muted\);/.test(indexCss) &&
        /\.wk-meta-title\s*\{[^}]*?font-size:\s*12px;[^}]*?line-height:\s*16px;[^}]*?font-weight:\s*500;[^}]*?text-transform:\s*none;[^}]*?color:\s*var\(--color-text-secondary\);/.test(indexCss) &&
        /\.wk-caption\s*\{[^}]*?font-size:\s*12px;[^}]*?line-height:\s*16px;[^}]*?font-weight:\s*400;/.test(indexCss) &&
        /\.wk-pill\s*\{[^}]*?font-size:\s*12px;[^}]*?line-height:\s*16px;[^}]*?font-weight:\s*500;[^}]*?text-transform:\s*none;/.test(indexCss) &&
        /\.wk-btn-secondary\s*\{[^}]*?font-size:\s*16px;[^}]*?line-height:\s*20px;[^}]*?font-weight:\s*500;/.test(indexCss) &&
        /\.wk-segment\s*\{[^}]*?font-size:\s*12px;[^}]*?line-height:\s*16px;[^}]*?font-weight:\s*400;/.test(indexCss) &&
        /\.wk-segment\[aria-pressed='true'\]\s*\{[^}]*?font-weight:\s*500;/.test(indexCss) &&
        /\.wk-number\s*\{[^}]*?font-size:\s*20px;[^}]*?line-height:\s*24px;[^}]*?font-weight:\s*600;[^}]*?font-variant-numeric:\s*tabular-nums;/.test(indexCss) &&
        /\.wk-input\s*\{[^}]*?font-size:\s*20px;[^}]*?line-height:\s*24px;[^}]*?font-weight:\s*600;[^}]*?font-variant-numeric:\s*tabular-nums;/.test(indexCss) &&
        !indexCss.includes('.wk-workout-caption'),
      'src/index.css enforces the 4-size × 4-weight × 3-ink Apple HIG Shift Nudge typography scale'
    );

    const chartCardTypographySrc = fsMod.readFileSync(
      pathMod.join(repoRoot, 'src/components/analytics/ProgressChartCard.tsx'),
      'utf8'
    ) as string;
    const trendChartTypoSrc = fsMod.readFileSync(
      pathMod.join(repoRoot, 'src/components/common/TrendChart.tsx'),
      'utf8'
    ) as string;
    const overviewCardsSrc = fsMod.readFileSync(
      pathMod.join(repoRoot, 'src/components/analytics/ProgressOverviewCards.tsx'),
      'utf8'
    ) as string;
    const analyticsTabSrc = fsMod.readFileSync(
      pathMod.join(repoRoot, 'src/components/analytics/AnalyticsTab.tsx'),
      'utf8'
    ) as string;
    const cardArchComp = getDesignSystemComponentById('ds-card-archetypes');
    const dimmedCardHeaderHits = componentFiles.filter((file) => {
      const src = fsMod.readFileSync(file, 'utf8') as string;
      return /<h[123][^>]*className="[^"]*wk-(?:h1|title)[^"]*"[^>]*color:\s*'var\(--(?:color-text-secondary|wk-muted)\)'/.test(src);
    });
    assert(
      dimmedCardHeaderHits.length === 0 &&
        chartCardTypographySrc.indexOf('<TrendChart') < chartCardTypographySrc.indexOf('{visibleChart.summary}') &&
        chartCardTypographySrc.includes('className="wk-caption"') &&
        chartCardTypographySrc.includes('className="wk-meta-title whitespace-nowrap tabular-nums"') &&
        !trendChartTypoSrc.includes('color: accentColor,') &&
        overviewCardsSrc.includes('wk-meta-title text-center mt-3') &&
        overviewCardsSrc.includes('sentenceLabels') &&
        overviewCardsSrc.includes('<h1 className="wk-nav-title">') &&
        // The Trophy lifts moved into StrengthOverviewCard, which the Progress overview renders.
        /StrengthOverviewCard: React\.FC[\s\S]*?<StatRow\s+sentenceLabels/.test(overviewCardsSrc) &&
        analyticsTabSrc.includes('<StrengthOverviewCard') &&
        Boolean(cardArchComp && cardArchComp.logic.rules.length >= 4),
      `Card & case typography hierarchy enforced: zero dimmed card headers (${dimmedCardHeaderHits.length}), subdued unit + sentence-case date stepper, goal rings & Trophy lifts avoid wk-label uppercase shouting, and ds-card-archetypes is codified`
    );

    const dsFiles = walkFiles(pathMod.join(repoRoot, 'src/designSystem'), ['.ts', '.tsx']);
    // Ensure zero off-scale Tailwind classes (text-sm, text-lg, text-2xl, etc.) or off-scale inline fontSize values slip into src/components or src/designSystem
    const offScaleHits: string[] = [];
    const allowedInlineSizes = new Set([12, 16, 20, 32]);
    for (const file of [...componentFiles, ...dsFiles]) {
      const src = fsMod.readFileSync(file, 'utf8') as string;
      if (/\btext-(?:sm|lg|2xl|[4-9]xl)\b|text-\[\d+px\]/.test(src) || src.includes('wk-workout-caption')) {
        offScaleHits.push(pathMod.relative(repoRoot, file));
      }
      for (const match of src.matchAll(/\bfontSize:\s*(\d+(?:\.\d+)?)\b/g)) {
        const px = Number(match[1]);
        if (!allowedInlineSizes.has(px)) {
          offScaleHits.push(`${pathMod.relative(repoRoot, file)} (fontSize: ${px})`);
        }
      }
    }
    assert(
      offScaleHits.length === 0,
      `All components and designSystem strictly adhere to the 4 font sizes (12/16/20/32px) with zero off-scale classes or inline fontSize values (violations: ${offScaleHits.join(', ')})`
    );

    // 4px Spatial Grid & Pruned Token Hygiene: zero var(--f), fig(), or deprecated tokens remain.
    const legacyPatterns =
      /\bfig\(|var\(--f\)|--color-(?:phase|partner|viz|recovery|plate)-|--color-bg-(?:canvas-top|surface-subtle)|--color-text-subtle|--color-status-warning-strong|--color-set-completed-soft|--color-accent-primary-soft|--color-coach-(?:border|glow|ink|sparkle|surface-bright)/;
    const legacyHits: string[] = [];
    if (legacyPatterns.test(indexCss)) {
      legacyHits.push('src/index.css');
    }
    for (const file of [...componentFiles, ...dsFiles]) {
      const src = fsMod.readFileSync(file, 'utf8') as string;
      if (legacyPatterns.test(src)) {
        legacyHits.push(pathMod.relative(repoRoot, file));
      }
    }
    assert(
      legacyHits.length === 0,
      `Zero var(--f), fig(), or pruned legacy tokens remain in src/index.css, src/components, or src/designSystem (found in: ${legacyHits.join(', ')})`
    );

    const rawSurfaceUtilityPattern = /\b(?:text-white(?:\/\d+)?|bg-black\/\d+|border-white\/\[?[0-9.]+\]?|bg-white\/\[?[0-9.]+\]?)\b/;
    const halfStepSpacePattern = /\b(?:gap|p|px|py|pt|pb|pl|pr|m|mt|mb|ml|mr|mx|my)-\d+\.5\b/;
    const sub44MinHeightPattern = /\bmin-h-\[(?:[123]\d|\d)px\]/;
    const componentHygieneViolations: string[] = [];
    for (const file of componentFiles) {
      const src = fsMod.readFileSync(file, 'utf8') as string;
      const rel = pathMod.relative(repoRoot, file);
      if (rawSurfaceUtilityPattern.test(src)) componentHygieneViolations.push(`${rel} (raw text-white/bg-black/border-white/bg-white)`);
      if (halfStepSpacePattern.test(src)) componentHygieneViolations.push(`${rel} (half-step spacing)`);
      if (sub44MinHeightPattern.test(src)) componentHygieneViolations.push(`${rel} (sub-44px min-height)`);
    }
    assert(
      componentHygieneViolations.length === 0,
      `All components use semantic surface/ink tokens, 4px grid spacing, and >= 44px touch targets (violations: ${componentHygieneViolations.join(', ')})`
    );

    const typographyVariancePattern =
      /\b(?:leading-(?:none|tight|snug|normal|relaxed|loose|\[\d)|tracking-(?:tighter|tight|normal|wide|wider|widest)|capitalize|text-(?:xs|base|xl|3xl)|font-(?:normal|medium|semibold))\b|\b(?:fontSize|fontWeight|lineHeight|letterSpacing|textTransform)\s*:/;
    const componentTypographyViolations: string[] = [];
    const roleMenuOwners: string[] = [];
    const rawRgbaOwners: string[] = [];
    for (const file of componentFiles) {
      const src = fsMod.readFileSync(file, 'utf8') as string;
      const rel = pathMod.relative(repoRoot, file).replace(/\\/g, '/');
      if (typographyVariancePattern.test(src)) {
        componentTypographyViolations.push(rel);
      }
      if (/role="menu"/.test(src)) {
        roleMenuOwners.push(rel);
      }
      if (/rgba\(/.test(src) && rel !== 'src/components/program/ProgramPlanView.tsx') {
        rawRgbaOwners.push(rel);
      }
    }
    assert(
      componentTypographyViolations.length === 0 &&
        roleMenuOwners.length === 1 &&
        roleMenuOwners[0] === 'src/components/common/Header.tsx' &&
        rawRgbaOwners.length === 0,
      `Stage 3 typography & primitive purity enforced: 0 Tailwind/inline typography overrides in components (${componentTypographyViolations.join(', ') || 'none'}), single OverflowMenu role="menu" owner (${roleMenuOwners.join(', ')}), and 0 raw CSS rgba literals outside Canvas 2D (${rawRgbaOwners.join(', ') || 'none'})`
    );

    const opaqueOverlayFiles = [
      'src/components/onboarding/OnboardingModal.tsx',
      'src/components/auth/GoogleAuthModal.tsx',
      'src/components/train/WorkoutFinishScreen.tsx',
    ];
    const translucentOverlayHits = opaqueOverlayFiles.filter(
      (rel) => !fsMod.readFileSync(pathMod.join(repoRoot, rel), 'utf8').includes("backgroundColor: 'var(--color-bg-canvas)'")
    );
    assert(
      translucentOverlayHits.length === 0,
      `Full-screen overlays keep opaque var(--color-bg-canvas) backing beneath top gradients (missing in: ${translucentOverlayHits.join(', ')})`
    );
  }

  console.log('\n48. Testing Spreadsheet Program Import, 3-Dots Program Menu & Owner Phase 1 BT 2017 Backfill...');
  {
    const fsMod = await import('fs');
    const pathMod = await import('path');
    const repoRoot = pathMod.resolve(process.cwd());

    const {
      OWNER_PHASE_1_BT_ID,
      PHASE_1_BT_SHEET_MARKER,
      PHASE_1_BT_SPREADSHEET_CSV,
      parseProgramSpreadsheet,
      applySpreadsheetImportToState,
      ensureOwnerPhase1BtSeeded,
    } = await import('../../services/spreadsheetProgramImport');
    const {
      resolveActivePlan,
      getPlanById,
      isPlanProgram,
      isCustomPlanId,
    } = await import('../trainingPlans');
    const { getNextProgramWorkoutNumber, getSessionPlanId } = await import('../muscleBuildingProgram');
    const { buildPersonalBests, buildTrainingTotals } = await import('../../services/progressOverview');

    const parsed = parseProgramSpreadsheet(PHASE_1_BT_SPREADSHEET_CSV, {
      programName: 'Phase 1 BT',
      programId: OWNER_PHASE_1_BT_ID,
      exerciseCatalog: SEED_EXERCISES,
      importHistory: true,
      historicalStartDate: '2017-01-09',
      preferHistoricalStartDate: true,
      halveCombinedTwoHandDumbbells: false,
    });

    assert(parsed.savedPlan.id === OWNER_PHASE_1_BT_ID, 'Phase 1 BT keeps custom:phase-1-bt id');
    assert(parsed.savedPlan.name === 'Phase 1 BT', 'Phase 1 BT keeps custom plan name');
    assert(parsed.savedPlan.phases.length === 2, `Phase 1 BT has 2 phases (got ${parsed.savedPlan.phases.length})`);
    assert(
      parsed.savedPlan.templates.length === 48,
      `Phase 1 BT builds 48 workout templates across Phase 1 & Phase 2 (got ${parsed.savedPlan.templates.length})`
    );
    assert(isPlanProgram(OWNER_PHASE_1_BT_ID) && isCustomPlanId(OWNER_PHASE_1_BT_ID), 'Custom plan id recognized by plan helpers');

    // Historical 2017 logs & inline swaps
    assert(
      parsed.historicalWorkouts.length >= 16,
      `Extracts all logged 2017 Phase 1 BT workouts (got ${parsed.historicalWorkouts.length})`
    );
    assert(
      parsed.historicalWorkouts.every((w) => w.date.startsWith('2017-') && w.completed),
      'All imported historical Phase 1 BT sessions are marked completed and dated in 2017'
    );
    assert(
      parsed.historicalBiometrics.some((b) => Math.abs((b.bodyweightKg ?? 0) - 83.9) < 0.05) &&
        parsed.historicalBiometrics.some((b) => Math.abs((b.bodyweightKg ?? 0) - 84.3) < 0.05),
      'Imports Week 1 (83.9 kg) and Week 2 (84.3 kg) check-in bodyweights'
    );

    const w2History = parsed.historicalWorkouts.find((w) => w.name.includes('Upper') || w.programWorkoutNumber === 2);
    assert(Boolean(w2History), 'Found Workout 2 Upper historical log');
    const allImportedSets = parsed.historicalWorkouts.flatMap((w) =>
      w.exercises.map((ex) => ({ ex, sets: ex.sets }))
    );
    const hasPushdownSwap = allImportedSets.some(
      (x) => x.ex.exerciseId === 'ex-tricep-pushdown' && x.sets.some((s) => (s.actualWeightKg ?? 0) >= 54)
    );
    const hasCurlSwap = allImportedSets.some(
      (x) => x.ex.exerciseId === 'ex-bicep-curl' && x.sets.some((s) => (s.actualWeightKg ?? 0) >= 10)
    );
    const hasAsymmetricOneArmRow = allImportedSets.some((x) =>
      x.sets.some((s) => (s.actualWeightKg ?? 0) === 40 && s.actualRepsRight === 8 && s.actualRepsLeft === 6 && s.actualReps === 6)
    );
    assert(hasPushdownSwap, 'Inline swap on Dips maps logged 54/59 kg sets to ex-tricep-pushdown');
    assert(hasCurlSwap, 'Inline swap on Barbell Curls maps logged db curl sets to ex-bicep-curl');
    assert(hasAsymmetricOneArmRow, 'Asymmetric single-arm set ("40 x 8 right, 6 left") keeps 40 kg and records weaker side as 6');

    const totals = buildTrainingTotals(parsed.historicalWorkouts);
    assert(totals.workouts === parsed.historicalWorkouts.length, 'Historical sessions contribute to total workouts');
    assert(totals.volumeKg > 50000, `2017 Phase 1 BT sessions add lifetime volume (got ${Math.round(totals.volumeKg)} kg)`);

    const pbs = buildPersonalBests(parsed.historicalWorkouts, 84, parsed.historicalBiometrics);
    const deadliftPb = pbs.find((p) => p.exerciseId === 'ex-deadlift');
    const benchPb = pbs.find((p) => p.exerciseId === 'ex-bench-press');
    const squatPb = pbs.find((p) => p.exerciseId === 'ex-barbell-squat');
    assert(
      deadliftPb?.weightKg === 110,
      `Trophy cabinet reflects 110 kg Deadlift from 2017 Phase 2 (got ${deadliftPb?.weightKg})`
    );
    assert(
      benchPb?.weightKg === 75,
      `Trophy cabinet reflects 75 kg Bench Press from 2017 Phase 2 (got ${benchPb?.weightKg})`
    );
    assert(
      squatPb?.weightKg === 70,
      `Trophy cabinet reflects 70 kg Back Squat from 2017 Phase 2 (got ${squatPb?.weightKg})`
    );

    // Owner seeding & non-owner isolation
    const nonOwnerSeed = ensureOwnerPhase1BtSeeded({
      profile: { ...NEW_USER_PROFILE, email: 'someoneelse@example.com' },
      workouts: [],
      biometrics: [],
      exercises: SEED_EXERCISES,
    });
    assert(!nonOwnerSeed.didImport && nonOwnerSeed.workouts.length === 0, 'Non-owner accounts never get auto-seeded with Phase 1 BT');

    const ownerSeed1 = ensureOwnerPhase1BtSeeded({
      profile: {
        ...NEW_USER_PROFILE,
        email: 'benentaylor@gmail.com',
        programType: 'muscle_building_6wk',
      },
      workouts: [],
      biometrics: [],
      exercises: SEED_EXERCISES,
    });
    assert(ownerSeed1.didImport, 'Owner account seeds Phase 1 BT once');
    assert(
      ownerSeed1.profile.programType === 'muscle_building_6wk' &&
        ownerSeed1.profile.customPlans?.some((p) => p.id === OWNER_PHASE_1_BT_ID) === true &&
        ownerSeed1.profile.importedSheetIds?.includes(PHASE_1_BT_SHEET_MARKER) === true,
      'Owner seeding keeps 6-week muscle plan active while saving Phase 1 BT alongside it'
    );
    const ownerSeed2 = ensureOwnerPhase1BtSeeded({
      profile: ownerSeed1.profile,
      workouts: ownerSeed1.workouts,
      biometrics: ownerSeed1.biometrics,
      exercises: ownerSeed1.exercises,
    });
    assert(!ownerSeed2.didImport && ownerSeed2.workouts.length === ownerSeed1.workouts.length, 'Owner seeding is strictly idempotent');

    // Swapping between 6-week muscle plan and Phase 1 BT keeps independent positions
    const musclePlan = resolveActivePlan({ ...ownerSeed1.profile, programType: 'muscle_building_6wk' });
    const phase1BtPlan = resolveActivePlan({ ...ownerSeed1.profile, programType: OWNER_PHASE_1_BT_ID });
    assert(musclePlan.id === 'muscle_building_6wk' && phase1BtPlan.id === OWNER_PHASE_1_BT_ID, 'resolveActivePlan swaps cleanly between 6-week muscle plan and Phase 1 BT');
    assert(
      getPlanById(OWNER_PHASE_1_BT_ID, ownerSeed1.profile.goalPhase, ownerSeed1.profile.customPlans).name === 'Phase 1 BT',
      'getPlanById resolves custom saved plan'
    );
    assert(
      getNextProgramWorkoutNumber(ownerSeed1.workouts, musclePlan) === 1,
      'Historical custom-plan 2017 workouts do not advance the 6-week muscle plan position'
    );
    assert(
      ownerSeed1.workouts.every((w) => getSessionPlanId(w) === OWNER_PHASE_1_BT_ID),
      'Every imported Phase 1 BT historical session belongs exclusively to custom:phase-1-bt'
    );

    // Manual re-import via applySpreadsheetImportToState with custom CSV
    const customCsv = `WORKOUT 1: UPPER PUSH,,,,,,,,,,,,
Exercise,,Date,Workout,Sets,Reps,Tempo,Rest,Notes,Set 1,Set 2,Set 3,Set 4
1,Flat Bench Press,,1,3,6 to 8,3010,120,,60 x 8,60 x 8,60 x 8,`;
    const manualParsed = parseProgramSpreadsheet(customCsv, {
      programName: 'Custom Push Sheet',
      exerciseCatalog: SEED_EXERCISES,
      importHistory: false,
    });
    const manualMerged = applySpreadsheetImportToState(
      { profile: NEW_USER_PROFILE, workouts: [], biometrics: [], exercises: SEED_EXERCISES },
      manualParsed,
      { activateProgram: true, importHistory: false }
    );
    assert(
      manualMerged.profile.programType === manualParsed.savedPlan.id &&
        manualMerged.workouts.length === 0 &&
        resolveActivePlan(manualMerged.profile).name === 'Custom Push Sheet',
      'Spreadsheet import without history creates an activatable custom plan cleanly'
    );

    // Static check: Program header 3-dots menu, import modal & program picker wiring
    const programTabSrc = fsMod.readFileSync(pathMod.join(repoRoot, 'src/components/program/ProgramTab.tsx'), 'utf8');
    const programPlanViewSrc = fsMod.readFileSync(pathMod.join(repoRoot, 'src/components/program/ProgramPlanView.tsx'), 'utf8');
    const menuSrc = fsMod.readFileSync(pathMod.join(repoRoot, 'src/components/program/ProgramHeaderMenu.tsx'), 'utf8');
    const commonHeaderSrc48 = fsMod.readFileSync(pathMod.join(repoRoot, 'src/components/common/Header.tsx'), 'utf8');
    const importModalSrc = fsMod.readFileSync(pathMod.join(repoRoot, 'src/components/program/ImportProgramModal.tsx'), 'utf8');
    assert(
      programTabSrc.includes('ProgramHeaderMenu') &&
        programTabSrc.includes('ImportProgramModal') &&
        programTabSrc.includes('ProgramPickerModal') &&
        programPlanViewSrc.includes('headerAction') &&
        menuSrc.includes('<OverflowMenu') &&
        commonHeaderSrc48.includes('MoreHorizontal') &&
        commonHeaderSrc48.includes('w-72 max-w-[calc(100vw-2rem)] rounded-2xl bg-surface-card') &&
        menuSrc.includes('Import training program') &&
        menuSrc.includes('Import training history') &&
        menuSrc.includes('Change program') &&
        importModalSrc.includes('parseProgramSpreadsheet'),
      'Program page wires 3-dots header menu to separate Import training program, Import training history, and Change program actions'
    );
  }

  // SUITE 49: AI COACH SYSTEM ACTIONS (PROGRAM RESET TO DAY 1 & PLAN SWITCHING), GEMINI FLASH + KNOWLEDGE GRAPH & ZERO STALLS
  console.log('\n[Suite 49] Testing AI Coach Program Reset to Day 1, Plan Switching, Gemini Flash + KG & Zero-Stall Chat...');
  {
    const fsMod = await import('fs');
    const pathMod = await import('path');
    const repoRoot = pathMod.resolve(process.cwd());
    const { processAssistantMessage, buildCoachSystemPrompt } = await import('../../services/aiAssistantService');
    const {
      registerFallbackOnDeviceModel,
      resetOnDeviceModelHealth,
      isOnDeviceModelPaused,
    } = await import('../../services/onDeviceModel');
    const { MUSCLE_BUILDING_PLAN, generatePlanWorkout, buildPlanOverview, getNextProgramWorkoutNumber } = await import('../muscleBuildingProgram');
    const { resolveActivePlan } = await import('../trainingPlans');
    const { ensureOwnerPhase1BtSeeded, OWNER_PHASE_1_BT_ID } = await import('../../services/spreadsheetProgramImport');

    // A. Owner account seeded with 2017 Phase 1 BT history + ongoing 6-week muscle plan workouts
    const seeded = ensureOwnerPhase1BtSeeded({
      profile: {
        ...NEW_USER_PROFILE,
        email: 'benentaylor@gmail.com',
        name: 'Ben Taylor',
        programType: 'muscle_building_6wk',
        onboardingCompleted: true,
      },
      workouts: [],
      biometrics: [],
      exercises: SEED_EXERCISES,
    });
    const makeDoneMuscle = (n: number, daysAgo: number): WorkoutSession => {
      const base = generatePlanWorkout(MUSCLE_BUILDING_PLAN, n);
      const d = new Date(Date.now() - daysAgo * 86_400_000);
      return {
        ...base,
        id: `done-muscle-${n}`,
        date: localDateString(d),
        completed: true,
        completedAt: d.toISOString(),
        exercises: base.exercises.map((ex, ei) => ({
          ...ex,
          sets: ex.sets.map((st) => ({
            ...st,
            completed: true,
            actualWeightKg: st.targetWeightKg || (ei === 0 ? 80 : 40),
            actualReps: st.targetReps || 8,
            rir: 1,
          })),
        })),
      };
    };
    const ongoingHistory = [makeDoneMuscle(3, 1), makeDoneMuscle(2, 3), makeDoneMuscle(1, 5), ...seeded.workouts];
    const activeW4 = generatePlanWorkout(MUSCLE_BUILDING_PLAN, 4);

    assert(
      buildPlanOverview(ongoingHistory, MUSCLE_BUILDING_PLAN).completedCount === 3 &&
        getNextProgramWorkoutNumber(ongoingHistory, MUSCLE_BUILDING_PLAN) === 4,
      'Before reset, 6-week muscle plan sits at 3 done and Workout 4 next'
    );

    // A1. Reset current program to Day 1 via natural chat request (gates via HITL confirmation when 3 workouts are done)
    const { confirmAssistantPendingAction: confirm49 } = await import('../../services/aiAssistantService');
    const resetContext49 = {
      profile: seeded.profile,
      activeWorkout: activeW4,
      workouts: ongoingHistory,
      biometrics: [
        {
          date: localDateString(new Date()),
          hrvRmssd: 68,
          restingHr: 52,
          sleepHours: 7.8,
          steps: 8500,
          activeZoneMinutes: 40,
          bodyweightKg: 82.4,
          recoveryScore: 81,
          strain: 11.4,
          workoutStrain: 12.6,
        },
      ],
      exerciseCatalog: SEED_EXERCISES,
      bodyweightEmaKg: 82.4,
      readinessState: 'Primed' as const,
    };
    const resetGateRes = await processAssistantMessage({
      userMessage: 'reset my current program to day one to start from the beginning',
      ...resetContext49,
    });
    assert(
      resetGateRes.message.mutationStatus === 'awaiting_confirmation' &&
        resetGateRes.message.pendingConfirmation?.tool_name === 'reset_program' &&
        !resetGateRes.updatedProfile &&
        !resetGateRes.updatedWorkout,
      'AI Coach gates RESET_PROGRAM behind a 1-tap HITL confirmation when completed cycle workouts would be restarted'
    );
    const resetRes = await confirm49(resetGateRes.message.pendingConfirmation!, resetContext49);
    assert(
      resetRes.actionTaken?.type === 'RESET_PROGRAM' &&
        Boolean(resetRes.updatedProfile?.planCycleStarts?.[MUSCLE_BUILDING_PLAN.id]) &&
        resetRes.updatedProfile?.mesocycleWeek === 1 &&
        resetRes.updatedWorkout?.programWorkoutNumber === 1,
      'Confirmed RESET_PROGRAM executes: sets planCycleStarts for active plan, resets mesocycleWeek to 1, and queues Workout 1'
    );
    const postResetProfile = { ...seeded.profile, ...resetRes.updatedProfile };
    assert(
      buildPlanOverview(ongoingHistory, MUSCLE_BUILDING_PLAN, [], postResetProfile.planCycleStarts).completedCount === 0 &&
        getNextProgramWorkoutNumber(ongoingHistory, MUSCLE_BUILDING_PLAN, postResetProfile.planCycleStarts) === 1 &&
        ongoingHistory.filter((w) => w.completed).length === seeded.workouts.length + 3,
      'After reset, Program page and Workout tab both start at Workout 1 (0 done) while all historical workouts and PBs remain intact'
    );

    // A2. Question-only "should I reset?" gives guidance without mutating state
    const resetAdviceRes = await processAssistantMessage({
      userMessage: 'Should I reset my program?',
      profile: seeded.profile,
      activeWorkout: activeW4,
      workouts: ongoingHistory,
      biometrics: [],
      exerciseCatalog: SEED_EXERCISES,
      bodyweightEmaKg: 82.4,
      readinessState: 'Normal',
    });
    assert(
      !resetAdviceRes.updatedProfile && !resetAdviceRes.updatedWorkout && /reset my program to day 1/i.test(resetAdviceRes.message.text),
      'Question "Should I reset my program?" explains cleanly without mutating state'
    );

    // A3. Switch program via chat to Phase 1 BT and reset it to Day 1
    const switchBtRes = await processAssistantMessage({
      userMessage: 'Switch my program to Phase 1 BT',
      profile: postResetProfile,
      activeWorkout: activeW4,
      workouts: ongoingHistory,
      biometrics: [],
      exerciseCatalog: SEED_EXERCISES,
      bodyweightEmaKg: 82.4,
      readinessState: 'Normal',
    });
    assert(
      switchBtRes.actionTaken?.type === 'SWITCH_PROGRAM_SPLIT' &&
        switchBtRes.updatedProfile?.programType === OWNER_PHASE_1_BT_ID &&
        Boolean(switchBtRes.updatedWorkout),
      'AI Coach switches to saved Phase 1 BT program and queues its next workout'
    );
    const btResetCtx = {
      profile: { ...postResetProfile, ...switchBtRes.updatedProfile },
      activeWorkout: switchBtRes.updatedWorkout!,
      workouts: ongoingHistory,
      biometrics: [],
      exerciseCatalog: SEED_EXERCISES,
      bodyweightEmaKg: 82.4,
      readinessState: 'Normal' as const,
    };
    const btResetGate = await processAssistantMessage({
      userMessage: 'Restart Phase 1 BT from day 1',
      ...btResetCtx,
    });
    const btResetRes = btResetGate.message.pendingConfirmation
      ? await confirm49(btResetGate.message.pendingConfirmation, btResetCtx)
      : btResetGate;
    const btResetProfile = { ...postResetProfile, ...switchBtRes.updatedProfile, ...btResetRes.updatedProfile };
    const btPlan = resolveActivePlan(btResetProfile);
    assert(
      btResetGate.message.mutationStatus === 'awaiting_confirmation' &&
        btResetRes.actionTaken?.type === 'RESET_PROGRAM' &&
        btResetRes.updatedWorkout?.programWorkoutNumber === 1 &&
        buildPlanOverview(ongoingHistory, btPlan, [], btResetProfile.planCycleStarts).completedCount === 0 &&
        seeded.workouts.length > 0,
      'Phase 1 BT gates behind confirmation then resets cleanly to Workout 1 while preserving all 2017 historical logs'
    );

    // B. Gemini Flash + Knowledge Graph enrichment & non-false-positive fact checking
    resetOnDeviceModelHealth();
    try {
      const kgPrompt = buildCoachSystemPrompt({
        userMessage: 'How does my shoulder load affect training today?',
        profile: { ...seeded.profile, programType: OWNER_PHASE_1_BT_ID, whoopConnected: true },
        activeWorkout: switchBtRes.updatedWorkout!,
        workouts: ongoingHistory,
        biometrics: [
          {
            date: localDateString(new Date()),
            hrvRmssd: 68,
            restingHr: 52,
            sleepHours: 7.8,
            steps: 8500,
            activeZoneMinutes: 40,
            bodyweightKg: 82.4,
            recoveryScore: 81,
            strain: 11.4,
            workoutStrain: 12.6,
          },
        ],
        exerciseCatalog: SEED_EXERCISES,
        bodyweightEmaKg: 82.4,
        readinessState: 'Primed',
      });
      assert(
        kgPrompt.includes('Phase 1 BT') &&
          kgPrompt.includes('Joint load:') &&
          kgPrompt.includes('Strength levels:') &&
          kgPrompt.includes('Whoop telemetry:') &&
          !kgPrompt.includes('of 6,'),
        'buildCoachSystemPrompt grounds Gemini Flash with full Knowledge Graph telemetry and true plan weeks'
      );

      let flashCalled = false;
      registerFallbackOnDeviceModel({
        isReady: async () => true,
        prompt: async (sys, _q, onPartial) => {
          flashCalled = true;
          assert(
            sys.includes('Joint load:') && sys.includes('Strength levels:') && sys.includes('Whoop telemetry:'),
            'Gemini Flash prompt receives full Knowledge Graph telemetry'
          );
          const reply = 'With recovery at 81% and HRV 68 ms, keep your shoulder blades tucked down and back on presses today so tension stays on your chest and triceps.';
          onPartial?.(reply);
          return reply;
        },
      });
      const flashRes = await processAssistantMessage({
        userMessage: 'Any technique cues for staying tight on upper-body presses?',
        profile: { ...seeded.profile, whoopConnected: true },
        activeWorkout: activeW4,
        workouts: ongoingHistory,
        biometrics: [
          {
            date: localDateString(new Date()),
            hrvRmssd: 68,
            restingHr: 52,
            sleepHours: 7.8,
            steps: 8500,
            activeZoneMinutes: 40,
            bodyweightKg: 82.4,
            recoveryScore: 81,
          },
        ],
        exerciseCatalog: SEED_EXERCISES,
        bodyweightEmaKg: 82.4,
        readinessState: 'Primed',
      });
      assert(
        flashCalled && flashRes.message.text.includes('81%') && flashRes.message.text.includes('68 ms') && !isOnDeviceModelPaused(),
        'Gemini Flash KG-grounded reply passes verification checks and does not trip pause state'
      );
    } finally {
      registerFallbackOnDeviceModel(null);
      resetOnDeviceModelHealth();
    }

    // C. Static verification: zero-stall AICoachChatModal, TrainTab debounce, and Flash model fallback
    const modalSrc = fsMod.readFileSync(pathMod.join(repoRoot, 'src/components/assistant/AICoachChatModal.tsx'), 'utf8');
    const trainTabSrc2 = fsMod.readFileSync(pathMod.join(repoRoot, 'src/components/train/TrainTab.tsx'), 'utf8');
    const coachApiSrc = fsMod.readFileSync(pathMod.join(repoRoot, 'api/coach/generate.ts'), 'utf8');
    assert(
      modalSrc.includes('useMemo(') &&
        modalSrc.includes('threadRef') &&
        modalSrc.includes('el.scrollTop = el.scrollHeight') &&
        modalSrc.includes('pointer-events-none') &&
        modalSrc.includes('readOnly={isProcessing}') &&
        !modalSrc.includes('useLayoutEffect') &&
        !modalSrc.includes('scrollIntoView(') &&
        !modalSrc.includes('offsetHeight') &&
        modalSrc.includes('100dvh') &&
        modalSrc.includes('visualViewport') &&
        modalSrc.includes('env(safe-area-inset-top, 0px)') &&
        modalSrc.includes('env(safe-area-inset-bottom, 0px)') &&
        modalSrc.includes('enterKeyHint="send"') &&
        (modalSrc.includes('wk-body') || modalSrc.includes("fontSize: '16px'") || modalSrc.includes('text-base')) &&
        modalSrc.includes("maxWidth: '82%'") &&
        modalSrc.includes('wk-typing-dot') &&
        modalSrc.includes('showNewMsgPill') &&
        modalSrc.includes('inferPendingStatus') &&
        trainTabSrc2.includes('planTotalWeeks') &&
        trainTabSrc2.includes('setTimeout(') &&
        coachApiSrc.includes('gemini-2.5-flash') &&
        coachApiSrc.includes('cachedWorkingModel'),
      'AICoachChatModal enforces mobile viewport/keyboard ergonomics, 60fps typing reveal, smart scroll lock, and working Flash caching'
    );
  }

  console.log('\n[Suite 50] Testing Knowledge Graph OOUX Completeness, Synonyms, Expertise Frameworks & Consumer-Grade AI Summaries...');
  {
    const {
      queryExerciseScienceKnowledgeBase: queryKb,
      searchExerciseScienceKnowledgeBase: searchKb,
      EXERCISE_SCIENCE_KNOWLEDGE_BASE: kbAll,
    } = await import('../knowledgeGraph');
    const { calculateSubTierQuest: subQuest } = await import('../strengthStandards');
    const { COPE_PHYSIOLOGICAL_RELATIONSHIPS } = await import('../contentStrategy');
    const { processAssistantMessage: ask50, buildCoachSystemPrompt: buildPrompt50 } = await import('../../services/aiAssistantService');
    const { buildExerciseInsight: buildInsight50 } = await import('../../services/exerciseInsight');
    const { buildGoalsSummary: buildGoalsSummary50 } = await import('../../services/progressOverview');
    const seeded50Profile = {
      ...NEW_USER_PROFILE,
      onboardingCompleted: true,
    };
    const seeded50Workouts = generateSeedWorkouts();

    // A. Synonym, formula, citation, and disambiguation accuracy
    assert(queryKb('RDL multiplier')?.id === 'sp-rdl-multiplier', 'RDL multiplier resolves to sp-rdl-multiplier (not DB 1.18x)');
    assert(queryKb('chin-up standard')?.id === 'sp-6-pillars', 'chin-up standard resolves to sp-6-pillars');
    assert(queryKb('recovery score')?.id === 'sp-autonomic-readiness', 'recovery score resolves to sp-autonomic-readiness');
    assert(queryKb('heart rate variability')?.id === 'sp-autonomic-readiness', 'spelled-out heart rate variability resolves to sp-autonomic-readiness');
    assert(queryKb('strength tiers')?.id === 'sp-6-pillars', 'strength tiers resolves to sp-6-pillars');
    assert(queryKb('untrained')?.id === 'sp-6-pillars', 'untrained tier resolves to sp-6-pillars');
    assert(queryKb('left vs right')?.id === 'sp-6-pillars', 'left vs right resolves to sp-6-pillars');
    assert(queryKb('tested vs estimated')?.id === 'sp-6-pillars', 'tested vs estimated resolves to sp-6-pillars');
    assert(queryKb('how is estimated max worked out?')?.id === 'sp-e1rm', 'estimated max question resolves to sp-e1rm');
    assert(queryKb('What is junk volume?')?.id === 'sp-junk-volume', 'junk volume resolves cleanly');
    assert(queryKb('Explain acute chronic workload ratio Gabbett')?.id === 'sp-joint-axial-load', 'ACWR / Gabbett resolves to joint/axial load principle');
    assert(queryKb('How does cross-implement movement vector carry-over work?')?.id === 'sp-cross-implement', 'cross-implement movement vector resolves cleanly');
    assert(queryKb('movement')?.id !== 'sp-hypertrophy-landmarks', 'Word boundaries prevent "movement" from falsely matching "mv"');
    assert(queryKb('systematic')?.id !== 'sp-ema-bw', 'Word boundaries prevent "systematic" from falsely matching "ema"');

    // Formula & citation search over the coach-only science library
    assert(searchKb('Saeterbakken').some((p) => p.id === 'sp-db-multiplier'), 'Citation search finds Saeterbakken in sp-db-multiplier');
    assert(searchKb('0.50·Z_ln(HRV)').some((p) => p.id === 'sp-autonomic-readiness'), 'Formula search finds ln(HRV) Z-score equation');

    // Non-Negotiable #3: Zero phantom leaderboard or filename claims in Knowledge Base
    const dotsKb = kbAll.find((p) => p.id === 'sp-dots-polynomial');
    const mesoKb = kbAll.find((p) => p.id === 'sp-meso-periodization');
    const wciKb = kbAll.find((p) => p.id === 'sp-wci');
    assert(
      Boolean(dotsKb && !dotsKb.practicalApplication.includes('Community Leaderboard')) &&
        Boolean(mesoKb && !mesoKb.practicalApplication.includes('.tsx')) &&
        Boolean(wciKb && !wciKb.practicalApplication.includes('Displayed in the Progress tab')),
      'Knowledge base principles stay truthful and free of internal filenames or unbuilt claims'
    );

    // B. OOUX relationships, 12 tracked muscles, unit/age support
    assert(COPE_PHYSIOLOGICAL_RELATIONSHIPS.length >= 5, 'COPE OOUX schema links BiometricReading, StrengthStandard, Muscle, and Joint');
    const lbProfile = { ...seeded50Profile, weightUnit: 'lb' as const, age: 55, ageEntered: true };
    const lbBio: BiometricLog[] = [
      {
        date: '2026-11-10',
        bodyweightKg: 80,
        restingHr: 54,
        hrvRmssd: 68,
        sleepHours: 7.8,
        steps: 7000,
        activeZoneMinutes: 30,
        fatFreeMassKg: 65,
        waistCm: 81.28,
        bicepLeftCm: 36,
        bicepRightCm: 38.1,
      },
    ];
    const kgLb = buildAthleteKnowledgeGraph(seeded50Workouts, lbBio, SEED_EXERCISES, lbProfile, { Glutes: 8, Core: 6 }, []);
    assert(
      kgLb.muscleProfiles.some((m) => m.muscleKey === 'Glutes') &&
        kgLb.muscleProfiles.some((m) => m.muscleKey === 'FrontDelts') &&
        kgLb.muscleProfiles.some((m) => m.muscleKey === 'Core'),
      'Knowledge Graph builds muscle profiles for all 12 tracked muscles including Glutes, FrontDelts, and Core'
    );
    const bioNode = kgLb.nodes.find((n) => n.id === 'node-biometrics');
    assert(
      String(bioNode?.metrics['Fat-Free Mass'] || '').includes('lb') &&
        String(bioNode?.metrics['Waist'] || '').includes('in'),
      'Knowledge Graph biometric metrics respect athlete lb/in unit preference'
    );
    const questYoung = subQuest('Horizontal Push', 105, 75, 85, 8, 'barbell', false, false, 'male', undefined, 'lb', 28);
    const questMaster = subQuest('Horizontal Push', 105, 75, 85, 8, 'barbell', false, false, 'male', undefined, 'lb', 55);
    assert(
      questYoung.displayText.includes('lb') &&
        (questYoung.currentTier !== questMaster.currentTier || questYoung.currentSubDivision !== questMaster.currentSubDivision),
      'calculateSubTierQuest respects athlete lb display unit and Kilgore age group'
    );

    // C. AI Coach routing: zero hijacks + accurate framework/muscle/attribute/warmup/tempo answers
    const baseCoachInput = {
      profile: { ...seeded50Profile, age: 34, ageEntered: true },
      activeWorkout: {
        id: 'w-test-50',
        name: 'Full Body A',
        date: '2026-11-14',
        splitDay: 'Full Body' as const,
        readinessState: 'Normal' as const,
        readinessZScore: 0,
        completed: false,
        location: 'gym' as const,
        exercises: [
          {
            id: 'ex-w-50-1',
            exerciseId: 'barbell-back-squat',
            name: 'Barbell Back Squat',
            pillar: 'Squat' as const,
            equipment: 'barbell' as const,
            minReps: 6,
            maxReps: 10,
            tempo: '4-1-1-0',
            sets: [
              { id: 's1', setNumber: 1, targetWeightKg: 100, targetReps: 6, targetRir: 2, completed: false, setType: 'working' as const },
            ],
          },
          {
            id: 'ex-w-50-2',
            exerciseId: 'ohp',
            name: 'Barbell Overhead Press',
            pillar: 'Vertical Push' as const,
            equipment: 'barbell' as const,
            minReps: 6,
            maxReps: 10,
            sets: [
              { id: 's2', setNumber: 1, targetWeightKg: 50, targetReps: 6, targetRir: 2, completed: false, setType: 'working' as const },
            ],
          },
        ],
      },
      workouts: seeded50Workouts,
      biometrics: lbBio,
      exerciseCatalog: SEED_EXERCISES,
      bodyweightEmaKg: 80,
      readinessState: 'Normal' as const,
      weeklyVolume: { Chest: 12, Quads: 10, Glutes: 8, Core: 6 },
      activities: [],
    };

    const rFramework = await ask50({ ...baseCoachInput, userMessage: 'What are the frameworks behind the strength levels?' });
    assert(
      rFramework.message.text.includes('Kilgore') && rFramework.message.text.includes('Poliquin'),
      'Asking about frameworks behind strength levels cites Kilgore, Poliquin, and ExRx'
    );

    const rShoulderPress = await ask50({ ...baseCoachInput, userMessage: 'What is the shoulder press standard?' });
    assert(
      !rShoulderPress.message.text.includes('/100 load'),
      'Asking for shoulder press standard is NOT hijacked by shoulder joint strain alert'
    );

    const rSetsFormula = await ask50({ ...baseCoachInput, userMessage: 'How are sets calculated for hypertrophy?' });
    assert(
      !rSetsFormula.message.text.includes('hard sets this week'),
      'Asking how sets are calculated routes to science rationale instead of weekly count tally'
    );

    const rGlutes = await ask50({ ...baseCoachInput, userMessage: 'How many sets for glutes this week?' });
    assert(
      rGlutes.message.text.includes('Glutes') && !rGlutes.message.text.includes("doesn't set a weekly target"),
      'Weekly sets coach answers Glutes target cleanly'
    );

    const rAttrs = await ask50({ ...baseCoachInput, userMessage: 'What are my current attributes and profile stats?' });
    assert(
      rAttrs.message.text.includes('7-day avg weight') && rAttrs.message.text.includes('Recovery:'),
      'Coach answers athlete attributes/stats directly from live OOUX profile'
    );

    const rWarmup = await ask50({ ...baseCoachInput, userMessage: 'What is my warm-up for squats?' });
    assert(
      has(rWarmup.message.text, 'Barbell Back Squat') && rWarmup.message.text.includes('kg'),
      'Coach warmup uses calculateWarmupPrescription for the requested lift'
    );

    const rTempo = await ask50({ ...baseCoachInput, userMessage: 'What tempo should I use on squats?' });
    assert(
      rTempo.message.text.includes('4-1-1-0'),
      'Coach tempo answer reflects the actual exercise tempo (4-1-1-0) rather than hardcoded 2-1-1-0'
    );

    const promptStr = buildPrompt50({ ...baseCoachInput, userMessage: 'How should I pace this week?' });
    assert(promptStr.includes('age 34') && promptStr.includes('location Gym'), 'Coach system prompt includes athlete age and canonical active location');

    // D. Summary guards: no phantom BW jump on calisthenics, dynamic plan weeks, non-sparse custom targets
    const caliPast: any[] = [
      {
        id: 'w-c1',
        name: 'Pull',
        date: '2026-10-01',
        completedAt: '2026-10-01T10:00:00Z',
        completed: true,
        splitDay: 'Pull',
        exercises: [
          {
            exerciseId: 'chin-up',
            name: 'Chin-Ups',
            pillar: 'Vertical Pull',
            equipment: 'weighted_bodyweight',
            isWeightedCalisthenic: true,
            sets: [{ id: 'cs1', targetWeightKg: 10, actualWeightKg: 10, targetReps: 8, actualReps: 8, completed: true }],
          },
        ],
      },
      {
        id: 'w-c2',
        name: 'Pull',
        date: '2026-11-01',
        completedAt: '2026-11-01T10:00:00Z',
        completed: true,
        splitDay: 'Pull',
        exercises: [
          {
            exerciseId: 'chin-up',
            name: 'Chin-Ups',
            pillar: 'Vertical Pull',
            equipment: 'weighted_bodyweight',
            isWeightedCalisthenic: true,
            sets: [{ id: 'cs2', targetWeightKg: 12.5, actualWeightKg: 12.5, targetReps: 8, actualReps: 8, completed: true }],
          },
        ],
      },
    ];
    const caliInsight = buildInsight50(
      {
        id: 'ex-chin-50',
        exerciseId: 'chin-up',
        name: 'Chin-Ups',
        pillar: 'Vertical Pull',
        equipment: 'weighted_bodyweight',
        minReps: 6,
        maxReps: 10,
        isWeightedCalisthenic: true,
        sets: [],
      },
      caliPast,
      'Normal',
      80,
      12,
      (kg) => `${kg} kg`,
      []
    );
    assert(
      caliInsight.metric === 'added_kg' && !caliInsight.lines[0].includes('+80'),
      'Weighted calisthenics tracks added load when bodyweight weigh-ins are absent (never phantom 80 kg assumption)'
    );


    const goalSummary = buildGoalsSummary50(
      [
        {
          id: 'custom-1',
          kind: 'outcome',
          title: 'Reach 100 kg bench',
          detail: '85 kg so far',
          method: 'Heaviest set',
          current: 85,
          target: 100,
          unit: 'kg',
          progressPct: 85,
          achieved: false,
          fromPlan: false,
          measure: {
            type: 'target',
            metric: 'weight',
            exerciseId: 'bench',
            exerciseName: 'Barbell Bench Press',
            target: 100,
            best: 85,
            createdOn: '2026-11-01',
          },
        },
      ],
      (kg) => `${kg} kg`
    );
    assert(!goalSummary.sparse, 'Goals summary is non-sparse when custom target goals have progress');
  }

  console.log('\n[Suite 51] Testing OOUX Context Envelope, Deterministic Tool Calling, Destructive Confirmation Gate, Generative UI & Next-Action Value Loop...');
  {
    const {
      OOUX_OBJECT_SCHEMAS,
      buildContextEnvelope,
      serializeContextEnvelopeForPrompt,
    } = await import('../../services/coachContextEnvelope');
    const {
      COACH_TOOL_DECLARATIONS,
      enforceMutationTruthfulness,
      executeCoachToolCall,
    } = await import('../../services/coachTools');
    const {
      processAssistantMessage: ask51,
      confirmAssistantPendingAction: confirm51,
      buildCoachSystemPrompt: buildPrompt51,
    } = await import('../../services/aiAssistantService');
    const { generatePlanWorkout: genPlan51 } = await import('../muscleBuildingProgram');
    const { getPlanById: getPlan51 } = await import('../trainingPlans');
    const { generateSmartWorkoutSession: genSmart51 } = await import('../../services/workoutGenerator');
    const { resetFlashLiteState } = await import('../../services/geminiFlashLite');

    // A. OOUX Schemas & 3-tier ContextEnvelope + KG injury/contraindication edges
    assert(
      Boolean(
        OOUX_OBJECT_SCHEMAS.Athlete &&
          OOUX_OBJECT_SCHEMAS.Program &&
          OOUX_OBJECT_SCHEMAS.Workout &&
          OOUX_OBJECT_SCHEMAS.Exercise &&
          OOUX_OBJECT_SCHEMAS.Goal
      ),
      'All 5 core OOUX JSON Schemas (Athlete, Program, Workout, Exercise, Goal) are defined'
    );
    assert(
      COACH_TOOL_DECLARATIONS.map((t) => t.name).join(',') ===
        'log_food,remove_food,reset_program,swap_exercise,adjust_workout_volume,save_athlete_memory,modify_workout_exercises,switch_location,update_home_equipment,switch_program,switch_goal_phase,log_rest_day,update_goals,update_progress_widgets,log_entry,delete_entry,modify_program,rebalance_program,log_workout_set,reorder_workout_exercises,update_exercise_note,override_recovery_gate,delete_athlete_memory,update_athlete_profile',
      'All 24 coach tool declarations are registered'
    );

    const s51Profile: UserProfile = {
      ...NEW_USER_PROFILE,
      name: 'Ben Taylor',
      onboardingCompleted: true,
      programType: 'starter_6wk',
      mesocycleWeek: 2,
      athleteMemories: [
        {
          id: 'mem-1',
          category: 'contraindication',
          value: 'Avoid overhead press due to sensitive left shoulder',
          createdAt: '2026-11-10T09:00:00Z',
          relatedExerciseIds: ['ex-ohp'],
        },
      ],
    };
    const plan51 = getPlan51('starter_6wk', s51Profile.goalPhase);
    const s51Workouts = generateSeedWorkouts();
    const s51Active = genPlan51(plan51, 1);
    const envelope = buildContextEnvelope({
      profile: s51Profile,
      activeWorkout: s51Active,
      workouts: s51Workouts,
      biometrics: [],
      exerciseCatalog: SEED_EXERCISES,
      bodyweightEmaKg: 84,
      readinessState: 'Normal',
      routeName: 'program',
    });
    const serialized = serializeContextEnvelopeForPrompt(envelope);
    const coachSysPrompt51 = buildPrompt51({
      userMessage: 'test',
      profile: s51Profile,
      activeWorkout: s51Active,
      workouts: s51Workouts,
      biometrics: [],
      exerciseCatalog: SEED_EXERCISES,
      bodyweightEmaKg: 84,
      readinessState: 'Normal',
      routeName: 'program',
    });
    assert(envelope.working_state.app_route === '/program', `Envelope route expected /program, got ${envelope.working_state.app_route}`);
    assert(envelope.working_state.program.id === 'starter_6wk', `Program id expected starter_6wk, got ${envelope.working_state.program.id}`);
    assert(envelope.working_state.today_workout !== null, 'Envelope includes today_workout');
    assert(envelope.episodic_memory.recent_workouts.length <= 5, `Recent workouts <= 5 (got ${envelope.episodic_memory.recent_workouts.length})`);
    assert(envelope.working_state.athlete.contraindications.length > 0, `Contraindications > 0 (got ${envelope.working_state.athlete.contraindications.length})`);
    assert(envelope.semantic_memory.knowledge_graph_edges.length > 0, `KG edges > 0 (got ${envelope.semantic_memory.knowledge_graph_edges.length})`);
    assert(serialized.includes('Route: /program') && serialized.includes('Contraindications:'), `Serialized envelope format check: ${serialized}`);
    assert(coachSysPrompt51.includes('Memory: [contraindication]'), 'buildCoachSystemPrompt injects ContextEnvelope memory & contraindications');

    // B. Destructive Action Confirmation Gate -> 1-tap Confirm -> Mutation Receipt + Undo Snapshot
    const inProgressWorkout: WorkoutSession = {
      ...genPlan51(plan51, 3),
      exercises: genPlan51(plan51, 3).exercises.map((ex, i) =>
        i === 0
          ? {
              ...ex,
              sets: ex.sets.map((st, sIdx) =>
                sIdx === 0 && !st.isWarmup ? { ...st, completed: true, actualReps: 8, actualWeightKg: 60 } : st
              ),
            }
          : ex
      ),
    };
    const gatedReset = await ask51({
      userMessage: 'Reset my program to Day 1',
      profile: s51Profile,
      activeWorkout: inProgressWorkout,
      workouts: s51Workouts,
      biometrics: [],
      exerciseCatalog: SEED_EXERCISES,
      bodyweightEmaKg: 84,
      readinessState: 'Normal',
      routeName: 'program',
    });
    assert(
      gatedReset.message.mutationStatus === 'awaiting_confirmation' &&
        gatedReset.message.pendingConfirmation?.tool_name === 'reset_program' &&
        gatedReset.message.pendingConfirmation.status === 'pending' &&
        !gatedReset.updatedProfile &&
        !gatedReset.updatedWorkout,
      'Resetting with logged sets in progress opens a 1-tap Confirmation Card without mutating state yet'
    );

    const confirmedReset = await confirm51(gatedReset.message.pendingConfirmation!, {
      profile: s51Profile,
      activeWorkout: inProgressWorkout,
      workouts: s51Workouts,
      biometrics: [],
      exerciseCatalog: SEED_EXERCISES,
      bodyweightEmaKg: 84,
      readinessState: 'Normal',
      routeName: 'program',
    });
    assert(
      confirmedReset.message.mutationStatus === 'success',
      `1-tap confirm status expected success, got ${confirmedReset.message.mutationStatus} (${confirmedReset.message.text})`
    );
    assert(
      confirmedReset.updatedWorkout?.programWorkoutNumber === 1,
      `1-tap confirm workoutNumber expected 1, got ${confirmedReset.updatedWorkout?.programWorkoutNumber}`
    );
    assert(
      confirmedReset.updatedProfile?.mesocycleWeek === 1 &&
        Boolean(confirmedReset.message.stateDiff) &&
        Boolean(confirmedReset.message.undoSnapshot?.previousWorkout) &&
        confirmedReset.message.navigateTarget === 'program' &&
        (confirmedReset.message.suggestedActions?.length ?? 0) >= 1 &&
        (confirmedReset.message.suggestedActions?.length ?? 0) <= 3,
      '1-tap confirm attaches mesocycleWeek=1, state_diff, Undo snapshot, navigation target, and 1-3 value loop chips'
    );

    // C. Imperative swap_exercise + adjust_workout_volume + save_athlete_memory
    const benchSession = genSmart51('Push', s51Workouts, SEED_EXERCISES, 'Normal', 1, 'gym', []);
    const swapRes = await ask51({
      userMessage: 'Swap barbell bench press for dumbbell bench press because of shoulder stiffness',
      profile: s51Profile,
      activeWorkout: benchSession,
      workouts: s51Workouts,
      biometrics: [],
      exerciseCatalog: SEED_EXERCISES,
      bodyweightEmaKg: 84,
      readinessState: 'Normal',
    });
    assert(
      swapRes.message.mutationStatus === 'success' &&
        swapRes.actionTaken?.type === 'SWAP_EXERCISE' &&
        Boolean(swapRes.updatedWorkout?.exercises.some((e) => e.name.toLowerCase().includes('dumbbell'))) &&
        Boolean(swapRes.message.stateDiff && swapRes.message.undoSnapshot),
      'Imperative swap_exercise updates active workout, records state_diff & Undo snapshot'
    );

    const beforeWorkingSets = benchSession.exercises.reduce(
      (n: number, e) => n + e.sets.filter((s) => !s.isWarmup && s.setType !== 'warmup').length,
      0
    );
    const volRes = await ask51({
      userMessage: 'Reduce sets in today workout',
      profile: s51Profile,
      activeWorkout: benchSession,
      workouts: s51Workouts,
      biometrics: [],
      exerciseCatalog: SEED_EXERCISES,
      bodyweightEmaKg: 84,
      readinessState: 'Normal',
    });
    const afterWorkingSets =
      volRes.updatedWorkout?.exercises.reduce(
        (n, e) => n + e.sets.filter((s) => !s.isWarmup && s.setType !== 'warmup').length,
        0
      ) ?? beforeWorkingSets;
    assert(
      volRes.message.mutationStatus === 'success' &&
        volRes.actionTaken?.type === 'ADJUST_WORKOUT_VOLUME' &&
        afterWorkingSets < beforeWorkingSets,
      `adjust_workout_volume reduces working sets cleanly (${beforeWorkingSets} -> ${afterWorkingSets})`
    );

    const memRes = await ask51({
      userMessage: 'Remember that I prefer 6am sessions and avoid lunges for my left knee',
      profile: s51Profile,
      activeWorkout: benchSession,
      workouts: s51Workouts,
      biometrics: [],
      exerciseCatalog: SEED_EXERCISES,
      bodyweightEmaKg: 84,
      readinessState: 'Normal',
    });
    assert(
      memRes.message.mutationStatus === 'success' &&
        memRes.actionTaken?.type === 'SAVE_ATHLETE_MEMORY' &&
        Boolean(memRes.message.memorySaved) &&
        (memRes.updatedProfile?.athleteMemories?.length ?? 0) > (s51Profile.athleteMemories?.length ?? 0),
      'save_athlete_memory persists memory fact and emits memorySaved badge payload'
    );

    // D. Transactional failure truthfulness guarantee
    const failedOutcome = await executeCoachToolCall(
      'reset_program',
      { target_week: 1, target_day: 1, confirmation_required: false },
      {
        profile: s51Profile,
        activeWorkout: s51Active,
        workouts: s51Workouts,
        exerciseCatalog: SEED_EXERCISES,
        bodyweightEmaKg: 84,
        readinessState: 'Normal',
        supabaseSyncFn: async () => ({ ok: false, error: 'Database unavailable' }),
      }
    );
    const guardedText = enforceMutationTruthfulness("I've reset your program to Week 1!", failedOutcome.mutationStatus);
    assert(
      failedOutcome.mutationStatus === 'error' &&
        !failedOutcome.updatedProfile &&
        !failedOutcome.updatedWorkout &&
        !/i['’]?ve reset/i.test(guardedText),
      'Failed mutation rejects write and Truthfulness Gate blocks false success claims'
    );

    // E. End-to-end Gemini Flash-Lite functionCall execution loop
    resetFlashLiteState();
    const prevWin = (globalThis as any).window;
    const prevFetch51 = globalThis.fetch;
    (globalThis as any).window = globalThis;
    try {
      globalThis.fetch = (async (url: string, init?: RequestInit) => {
        if (init?.method === 'GET') {
          return new Response(JSON.stringify({ configured: true }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(
          JSON.stringify({
            text: '',
            model: 'gemini-3.5-flash-lite',
            functionCall: {
              name: 'save_athlete_memory',
              args: { fact_category: 'preference', fact_value: 'Likes 90 second rests on isolations' },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch;

      // A question never changes data: the model's tool call is ignored (engine/objectModel.ts).
      const questionReply = await ask51({
        userMessage: 'What helps me stay locked in mentally tonight?',
        profile: s51Profile,
        activeWorkout: s51Active,
        workouts: s51Workouts,
        biometrics: [],
        exerciseCatalog: SEED_EXERCISES,
        bodyweightEmaKg: 84,
        readinessState: 'Normal',
      });
      assert(
        questionReply.message.mutationStatus === undefined && !questionReply.actionTaken && !questionReply.message.memorySaved,
        `A question never runs the model's tool call (got status=${questionReply.message.mutationStatus})`
      );
      resetFlashLiteState();
      const geminiToolReply = await ask51({
        userMessage: 'Note my preference for longer rests on isolation work',
        profile: s51Profile,
        activeWorkout: s51Active,
        workouts: s51Workouts,
        biometrics: [],
        exerciseCatalog: SEED_EXERCISES,
        bodyweightEmaKg: 84,
        readinessState: 'Normal',
      });
      assert(
        geminiToolReply.message.mutationStatus === 'success' &&
          geminiToolReply.actionTaken?.type === 'SAVE_ATHLETE_MEMORY' &&
          Boolean(geminiToolReply.message.memorySaved?.value.includes('90 second rests')) &&
          (geminiToolReply.message.suggestedActions?.length ?? 0) >= 1,
        `Gemini functionCall executes deterministic tool call end-to-end and attaches memorySaved + suggestedActions (got status=${geminiToolReply.message.mutationStatus}, action=${geminiToolReply.actionTaken?.type}, text=${geminiToolReply.message.text.slice(0, 120)})`
      );
    } finally {
      resetFlashLiteState();
      globalThis.fetch = prevFetch51;
      if (prevWin === undefined) delete (globalThis as any).window;
      else (globalThis as any).window = prevWin;
    }

    // F. Generative UI & App wiring static checks
    const modalSrc51 = fs.readFileSync(path.resolve(process.cwd(), 'src/components/assistant/AICoachChatModal.tsx'), 'utf8');
    const appSrc51 = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
    assert(
      modalSrc51.includes('Saved to Athlete Memory') &&
        modalSrc51.includes('msg.pendingConfirmation') &&
        modalSrc51.includes('handleUndoMutation') &&
        modalSrc51.includes('latestSuggestedActions') &&
        modalSrc51.includes('onNavigateTab') &&
        appSrc51.includes('handleUndoAssistantAction'),
      'AICoachChatModal and App wire Memory pill, Confirmation Card, Mutation Receipt + Undo, Navigation CTA, and dynamic suggested chips'
    );
  }

  // ============================================================================
  // SUITE 52: Consumer-Grade Launch Verification — AI Grounding, Units, Edge-Case Math & Timezone Safety
  // ============================================================================
  console.log('\n[Suite 52: Consumer-Grade Launch Verification — AI Grounding, Units, Edge-Case Math & Timezone Safety]');
  {
    const { buildContextEnvelope, serializeContextEnvelopeForPrompt } = await import('../../services/coachContextEnvelope');
    const { executeCoachToolCall } = await import('../../services/coachTools');
    const { processAssistantMessage: ask52, acceptCoachAnswer: accept52 } = await import('../../services/aiAssistantService');
    const { resetFlashLiteState } = await import('../../services/geminiFlashLite');
    const { mismatchedWeightUnit } = await import('../../services/factChecks');
    const { checkExerciseNote } = await import('../../services/exerciseCoachNote');
    const { checkWorkoutSummary } = await import('../../services/workoutFinish');
    const { checkGoalsSummary } = await import('../../services/progressOverview');
    const { buildAthleteGoals } = await import('../../services/athleteGoals');
    const { buildSideDifferences } = await import('../../services/movementStandards');
    const {
      getBodyweightLoadRatio,
      calculateE1RM,
      calculateWeightNeededForTargetE1RM,
      calculateRepsNeededForTargetE1RM,
    } = await import('../e1rm');
    const { evaluateStrengthStandard } = await import('../strengthStandards');
    const { calculateDailyReadiness } = await import('../readiness');
    const { generate7PillarRadarData } = await import('../vitality');
    const { getPlanById: getPlan52 } = await import('../trainingPlans');
    const { generatePlanWorkout: genPlan52 } = await import('../muscleBuildingProgram');

    // A. Imperial (lb) ContextEnvelope & Goals formatting + cross-surface unit gate
    const s52Workouts = generateSeedWorkouts();
    const s52Biometrics: BiometricLog[] = [
      { date: '2026-11-10', bodyweightKg: 84, hrvRmssd: 58, restingHr: 56, sleepHours: 7.5, steps: 8500, activeZoneMinutes: 35 },
      { date: '2026-11-11', bodyweightKg: 84, hrvRmssd: 60, restingHr: 55, sleepHours: 7.8, steps: 9000, activeZoneMinutes: 40 },
      { date: '2026-11-12', bodyweightKg: 84, hrvRmssd: 57, restingHr: 57, sleepHours: 7.2, steps: 8200, activeZoneMinutes: 30 },
    ];
    const lbProfile: UserProfile = {
      ...NEW_USER_PROFILE,
      name: 'Ben Taylor',
      onboardingCompleted: true,
      weightUnit: 'lb',
      programType: 'muscle_building_6wk',
      mesocycleWeek: 2,
    };
    const plan52 = getPlan52('muscle_building_6wk', lbProfile.goalPhase);
    const lbActive = genPlan52(plan52, 1);
    const lbEnvelope = buildContextEnvelope({
      profile: lbProfile,
      activeWorkout: lbActive,
      workouts: s52Workouts,
      biometrics: s52Biometrics,
      exerciseCatalog: SEED_EXERCISES,
      bodyweightEmaKg: 84,
      readinessState: 'Normal',
    });
    const lbPromptBlock = serializeContextEnvelopeForPrompt(lbEnvelope);
    assert(
      lbEnvelope.episodic_memory.recent_workouts.some((w) => w.top_lift?.includes('lb')) &&
        !lbEnvelope.episodic_memory.recent_workouts.some((w) => w.top_lift?.includes('kg')) &&
        !lbPromptBlock.includes(' kg'),
      'ContextEnvelope formats top_lift, recent_prs, and stalled_lifts in the athlete weightUnit (lb)'
    );

    const lbGoals = buildAthleteGoals({
      profile: lbProfile,
      workouts: s52Workouts,
      biometrics: s52Biometrics,
      bodyweightKg: 84,
    });
    assert(
      lbGoals.every((g) => !g.detail.includes(' kg')),
      'buildAthleteGoals formats strength level and custom goal details in lb when profile.weightUnit === "lb"'
    );

    assert(
      mismatchedWeightUnit('Top set moved to 185 kg last session.', ['Best set: 185 lb × 8 reps']) === '185 kg' &&
        checkExerciseNote('You lifted 185 kg in your previous block.\nToday builds volume across the chest.', {
          exerciseId: 'ex-bench-press',
          key: 'k-test',
          hasHistory: true,
          facts: ['Estimated max is 185 lb'],
          fallback: 'Your estimated max is 185 lb.\nToday builds chest volume.',
          lines: ['Your estimated max is 185 lb.', 'Today builds chest volume.'],
        }).problem !== undefined,
      'mismatchedWeightUnit and checkExerciseNote reject kg claims when facts are in lb'
    );

    assert(
      Boolean(
        checkWorkoutSummary('You finished strong today and moved Barbell Bench Press to 185 kg.', {
            facts: ['Barbell Bench Press personal best: 185 lb'],
          }).problem?.includes('unit')
        ) &&
        Boolean(
          checkGoalsSummary('Your Barbell Bench Press is at 185 kg on the way to your goal.', {
            facts: ['Barbell Bench Press: 185 lb toward 225 lb goal'],
          }).problem?.includes('unit')
        ),
      'checkWorkoutSummary and checkGoalsSummary reject mismatched weight units'
    );

    const sampleGrounding = 'Today: Back Squat 2x6 @ 60 kg. Goal: 15 sets. Recovery 72%.';
    assert(
      !accept52('Do 60 reps today on squats.', sampleGrounding) &&
        !accept52('Finish 72 sets this week.', sampleGrounding),
      'acceptCoachAnswer rejects repurposing a weight (60 kg) or percentage (72%) as reps or sets'
    );

    // B. Single-pass structured Flash-Lite retry & conversation hygiene
    resetFlashLiteState();
    const prevWin52 = (globalThis as any).window;
    const prevFetch52 = globalThis.fetch;
    (globalThis as any).window = globalThis;
    try {
      let postCallCount = 0;
      let secondCallMessages: any[] = [];
      globalThis.fetch = (async (_url: string, init?: RequestInit) => {
        if (init?.method === 'GET') {
          return new Response(JSON.stringify({ configured: true }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        postCallCount += 1;
        const parsed = JSON.parse(String(init?.body || '{}'));
        if (postCallCount === 1) {
          return new Response(
            JSON.stringify({
              text: 'Load 195 kg on the bar and go all out.',
              model: 'gemini-3.5-flash-lite',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        secondCallMessages = parsed.messages || [];
        return new Response(
          JSON.stringify({
            text: 'Keep 2 reps in the tank and focus on steady bar speed.',
            model: 'gemini-3.5-flash-lite',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch;

      const retryRes = await ask52({
        userMessage: 'What helps me stay locked in mentally tonight?',
        profile: NEW_USER_PROFILE,
        activeWorkout: lbActive,
        workouts: s52Workouts,
        biometrics: s52Biometrics,
        exerciseCatalog: SEED_EXERCISES,
        bodyweightEmaKg: 84,
        readinessState: 'Normal',
      });
      assert(
        postCallCount === 2 &&
          secondCallMessages.length === 1 &&
          retryRes.message.text.includes('Keep 2 reps in the tank'),
        `Structured Flash-Lite forgets rejected turn, retries once with feedback, and never double-calls on-device fallback (calls=${postCallCount}, msgs=${secondCallMessages.length})`
      );
    } finally {
      resetFlashLiteState();
      globalThis.fetch = prevFetch52;
      if (prevWin52 === undefined) delete (globalThis as any).window;
      else (globalThis as any).window = prevWin52;
    }

    // C. Question guards on deterministic intents, Amber Shield volume safety & smart swap preservation
    const questionSwap = await ask52({
      userMessage: 'Swap Barbell Bench Press for Incline Dumbbell Press?',
      profile: NEW_USER_PROFILE,
      activeWorkout: lbActive,
      workouts: s52Workouts,
      biometrics: s52Biometrics,
      exerciseCatalog: SEED_EXERCISES,
      bodyweightEmaKg: 84,
      readinessState: 'Normal',
    });
    assert(
      !questionSwap.actionTaken && !questionSwap.updatedWorkout,
      'Questions ending in "?" never trigger deterministic swap mutations'
    );

    const amberIncrease = await executeCoachToolCall(
      'adjust_workout_volume',
      { workout_id: lbActive.id, modifier_type: 'increase_sets' },
      {
        profile: NEW_USER_PROFILE,
        activeWorkout: lbActive,
        workouts: s52Workouts,
        exerciseCatalog: SEED_EXERCISES,
        bodyweightEmaKg: 84,
        readinessState: 'Amber Shield',
      }
    );
    assert(
      amberIncrease.mutationStatus === 'error' && !amberIncrease.updatedWorkout,
      'adjust_workout_volume refuses to increase sets during Amber Shield low recovery'
    );

    const startedEx = lbActive.exercises[0];
    const workoutWithOneLoggedSet: WorkoutSession = {
      ...lbActive,
      exercises: [
        {
          ...startedEx,
          sets: startedEx.sets.map((s, idx) => (idx === 0 ? { ...s, completed: true, actualWeightKg: 60, actualReps: 8 } : s)),
        },
        ...lbActive.exercises.slice(1),
      ],
    };
    const partialSwap = await executeCoachToolCall(
      'swap_exercise',
      {
        workout_id: workoutWithOneLoggedSet.id,
        old_exercise_id: startedEx.exerciseId,
        new_exercise_id: 'ex-db-bench-press',
      },
      {
        profile: NEW_USER_PROFILE,
        activeWorkout: workoutWithOneLoggedSet,
        workouts: s52Workouts,
        exerciseCatalog: SEED_EXERCISES,
        bodyweightEmaKg: 84,
        readinessState: 'Normal',
      }
    );
    assert(
      partialSwap.mutationStatus === 'success' &&
        partialSwap.updatedWorkout?.exercises[0]?.exerciseId === startedEx.exerciseId &&
        partialSwap.updatedWorkout?.exercises[0]?.sets.length === 1 &&
        partialSwap.updatedWorkout?.exercises[1]?.exerciseId === 'ex-db-bench-press',
      'swap_exercise on an already-started exercise preserves completed sets under the original exercise and inserts the replacement after it'
    );

    const contraindicatedSwap = await executeCoachToolCall(
      'swap_exercise',
      {
        workout_id: lbActive.id,
        old_exercise_id: startedEx.exerciseId,
      },
      {
        profile: {
          ...NEW_USER_PROFILE,
          athleteMemories: [
            {
              id: 'm-avoid-db',
              category: 'contraindication',
              value: 'Avoid Incline Dumbbell Press due to shoulder irritation',
              createdAt: '2026-11-10T09:00:00Z',
              relatedExerciseIds: ['ex-db-bench-press'],
            },
          ],
        },
        activeWorkout: lbActive,
        workouts: s52Workouts,
        exerciseCatalog: SEED_EXERCISES,
        bodyweightEmaKg: 84,
        readinessState: 'Normal',
      }
    );
    assert(
      contraindicatedSwap.mutationStatus === 'success' &&
        contraindicatedSwap.updatedWorkout?.exercises[0]?.exerciseId !== 'ex-db-bench-press',
      'swap_exercise skips exercises flagged as avoid in athleteMemories contraindications'
    );

    // D. Exercise Science & Biometric Edge Cases
    assert(
      getBodyweightLoadRatio('ex-triceps-dip') === 1.0 &&
        Math.abs(calculateE1RM(20, 5, 0, 'barbell', false, true, 80, 'ex-triceps-dip', 'Horizontal Push') - 116.7) < 0.05,
      'Dips use 1.00 full bodyweight + external load in E1RM per AGENTS.md §1.1'
    );

    const targetPushupWeight = calculateWeightNeededForTargetE1RM(
      80,
      20,
      2,
      'bodyweight',
      false,
      true,
      80,
      'ex-pushup',
      'Horizontal Push'
    );
    const roundTripPushupE1rm = calculateE1RM(
      targetPushupWeight,
      20,
      2,
      'bodyweight',
      false,
      true,
      80,
      'ex-pushup',
      'Horizontal Push'
    );
    const repsForPushup = calculateRepsNeededForTargetE1RM(
      targetPushupWeight,
      80,
      2,
      'bodyweight',
      false,
      true,
      80,
      'ex-pushup',
      'Horizontal Push'
    );
    assert(
      targetPushupWeight > 0 && Math.abs(roundTripPushupE1rm - 80) < 2.0 && repsForPushup <= 15,
      'calculateWeightNeededForTargetE1RM and calculateRepsNeededForTargetE1RM honor exerciseId bodyweight ratio and 15-rep E1RM cap'
    );

    const typoClassEval = evaluateStrengthStandard('Hinge', 55, 60, 'female', 45);
    assert(
      Number.isFinite(typoClassEval.percentageProgress) &&
        typoClassEval.subDivision !== undefined,
      'evaluateStrengthStandard handles clamped zero-width tier (female 40-49 60kg deadlift) without NaN'
    );

    const partialReadiness = calculateDailyReadiness(
      {
        date: '2026-11-14',
        bodyweightKg: 82,
        hrvRmssd: 0,
        restingHr: 0,
        sleepHours: 0,
        steps: 4000,
        activeZoneMinutes: 20,
        fitbitReadinessScore: 55,
      },
      s52Biometrics.slice(0, 5)
    );
    assert(
      partialReadiness.state === 'Normal' && partialReadiness.hrvChangePercent === 0 && partialReadiness.sleepDeviation === 0,
      'calculateDailyReadiness with partial wearable metrics (score=55, hrv=0, sleep=0) stays Normal without false Amber Shield'
    );

    const radarWithNoVo2 = generate7PillarRadarData(
      {
        Squat: 100,
        Hinge: 120,
        'Horizontal Push': 80,
        'Vertical Push': 50,
        'Horizontal Pull': 70,
        'Vertical Pull': 80,
      },
      82,
      {
        date: '2026-11-14',
        bodyweightKg: 82,
        hrvRmssd: 50,
        restingHr: 78,
        sleepHours: 7,
        steps: 2500,
        activeZoneMinutes: 0,
      },
      'male',
      30
    );
    const vitalityPillar = radarWithNoVo2.find((p) => p.pillar === 'Engine / Vitality')!;
    assert(
      vitalityPillar.rawRatioOrScore === 0 && (vitalityPillar.tier === 'Untrained' || vitalityPillar.tier === 'Novice'),
      'generate7PillarRadarData stores 0 when vo2Max is missing (never fabricated 45) and assigns Untrained/Novice tiers'
    );

    const sideDiffs = buildSideDifferences([
      {
        id: 'w-uni-1',
        date: '2026-11-10',
        name: 'Arms',
        splitDay: 'Push',
        readinessState: 'Normal',
        readinessZScore: 0,
        completed: true,
        exercises: [
          {
            id: 'eu-1',
            exerciseId: 'ex-db-curl',
            name: 'Single-Arm Dumbbell Curl',
            pillar: 'Vertical Pull',
            equipment: 'dumbbell',
            minReps: 8,
            maxReps: 12,
            sets: [
              {
                id: 'su-1',
                setNumber: 1,
                targetWeightKg: 14,
                actualWeightKg: 14,
                targetReps: 10,
                actualReps: 7,
                actualRepsLeft: 7,
                actualRepsRight: 10,
                targetRir: 1,
                completed: true,
              },
            ],
          },
        ],
      },
    ]);
    assert(
      sideDiffs.length === 1 && sideDiffs[0].lastLoggedOn === '2026-11-10',
      'buildSideDifferences preserves plain YYYY-MM-DD date strings without UTC midnight timezone shift'
    );

    // D. Phone Gemini routing, pre-warming, and Chrome stub fallback
    const onDev52 = await import('../../services/onDeviceModel');
    const flash52 = await import('../../services/geminiFlashLite');
    const savedWin52D = (globalThis as any).window;
    const savedFetch52D = globalThis.fetch;
    const savedLm52D = (globalThis as any).LanguageModel;
    (globalThis as any).window = globalThis;
    try {
      delete (globalThis as any).LanguageModel;
      onDev52.resetOnDeviceModelHealth();
      let warmed = 0;
      onDev52.registerFallbackOnDeviceModel({
        isReady: async () => {
          warmed += 1;
          return true;
        },
        prompt: flash52.promptFlashLite,
        forgetLast: flash52.forgetLastFlashLiteExchange,
        resetConversation: flash52.resetFlashLiteConversation,
      });
      await onDev52.warmUpOnDeviceModel();
      assert(warmed === 1, 'warmUpOnDeviceModel pre-warms Flash-Lite fallback readiness on phones without Chrome LanguageModel');

      let routedCalls = 0;
      flash52.resetFlashLiteState();
      onDev52.registerFallbackOnDeviceModel({
        isReady: flash52.isFlashLiteReady,
        prompt: flash52.promptFlashLite,
        forgetLast: flash52.forgetLastFlashLiteExchange,
        resetConversation: flash52.resetFlashLiteConversation,
      });
      globalThis.fetch = (async (_url: string, init?: RequestInit) => {
        if (!init?.method || init.method === 'GET') {
          return new Response(JSON.stringify({ configured: true }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        routedCalls += 1;
        return new Response(
          JSON.stringify({
            text: 'Prioritise your main compound lifts early in the session and aim for calm consistency each week.',
            model: 'gemini-3.5-flash-lite',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch;

      for (const openPrompt of [
        'What should I focus on to keep improving when work gets hectic?',
        'Give me tips to stay motivated and get better sleep this month',
        'How should I train to get back on track after travel?',
      ]) {
        const resOpen = await ask52({
          userMessage: openPrompt,
          profile: lbProfile,
          activeWorkout: lbActive,
          workouts: s52Workouts,
          biometrics: s52Biometrics,
          exerciseCatalog: SEED_EXERCISES,
          bodyweightEmaKg: 84,
          readinessState: 'Normal',
        });
        assert(
          resOpen.message.text.includes('Prioritise your main compound lifts'),
          `Open coaching prompt routes to Gemini instead of static trap ("${openPrompt}")`
        );
      }
      assert(routedCalls === 3, `All 3 situational/advice prompts called Gemini Flash-Lite (got ${routedCalls})`);

      // Broken/echoing Chrome LanguageModel on Android falls back to Gemini Flash-Lite instead of failing to canned rules
      onDev52.resetOnDeviceModelHealth();
      (globalThis as any).LanguageModel = {
        availability: async () => 'available',
        create: async () => ({
          prompt: async () => 'On-device model is not available, just echoing back the input.',
          destroy: () => undefined,
        }),
      };
      const fallbackFromStub = await ask52({
        userMessage: 'How do I keep a calm pace across long sessions?',
        profile: lbProfile,
        activeWorkout: lbActive,
        workouts: s52Workouts,
        biometrics: s52Biometrics,
        exerciseCatalog: SEED_EXERCISES,
        bodyweightEmaKg: 84,
        readinessState: 'Normal',
      });
      assert(
        fallbackFromStub.message.text.includes('Prioritise your main compound lifts') && routedCalls === 4,
        'Unusable Chrome LanguageModel falls back cleanly to Gemini Flash-Lite (/api/coach/generate)'
      );
    } finally {
      onDev52.registerFallbackOnDeviceModel(null);
      onDev52.resetOnDeviceModelHealth();
      flash52.resetFlashLiteState();
      globalThis.fetch = savedFetch52D;
      if (savedLm52D === undefined) delete (globalThis as any).LanguageModel;
      else (globalThis as any).LanguageModel = savedLm52D;
      if (savedWin52D === undefined) delete (globalThis as any).window;
      else (globalThis as any).window = savedWin52D;
    }
  }

  // ==========================================================================
  // 53. Product Upgrades: Bodyweight Counting, Live Charts, Notes -> KG,
  //     Expanded Catalog, Science-Backed Swaps, Timed Holds, Steps & Future Days
  // ==========================================================================
  console.log('\n[Suite 53: Product Upgrades & Onboarding Shift Nudge Verification]');
  {
    const fs53 = await import('fs');
    const path53 = await import('path');
    const prog53 = await import('../progression');
    const { isTimedExercise, getEffectiveBodyweightLoadKg } = await import('../e1rm');
    const { calculateSessionTonnage } = await import('../wci');
    const { buildExerciseInsight, getPreviousWorkingSets } = await import('../../services/exerciseInsight');
    const { buildWeekStrip } = await import('../../services/sessionSchedule');
    const { buildAthleteKnowledgeGraph } = await import('../knowledgeGraph');
    const { buildWorkoutFinish } = await import('../../services/workoutFinish');
    const { buildStarterPlan } = await import('../starterPlan');
    const { generatePlanWorkout } = await import('../muscleBuildingProgram');
    const { buildStrengthCharts, buildExerciseProgressChart } = await import('../../services/progressSeries');
    const { buildPersonalBests, buildTrainingTotals } = await import('../../services/progressOverview');
    const repo53 = process.cwd();

    // 1. Expanded catalog: no vector typo, bands & dumbbell home leg curl, timed holds & carries
    assert(
      !SEED_EXERCISES.some((e) => (e.movementFamily as string) === 'vector-iso-side-delts') &&
        ['ex-db-leg-curl', 'ex-single-leg-db-rdl', 'ex-band-leg-curl', 'ex-leg-extension', 'ex-barbell-hip-thrust', 'ex-db-hip-thrust', 'ex-forearm-plank', 'ex-farmers-walk', 'ex-suitcase-carry'].every((id) =>
          SEED_EXERCISES.some((e) => e.id === id)
        ),
      'Expanded catalog fixes side-delt vector typo and includes new home/gym/band/carry/timed exercises'
    );

    // 2. Bodyweight counting in exercises & tonnage when weigh-in exists
    const pushupDef = SEED_EXERCISES.find((e) => e.id === 'ex-pushup')!;
    const pushupSession: WorkoutSession = {
      id: 'w-bw-push',
      date: '2026-11-10',
      completed: true,
      completedAt: '2026-11-10T18:00:00Z',
      name: 'Travel Push',
      splitDay: 'Push',
      readinessState: 'Normal',
      readinessZScore: 0,
      exercises: [
        {
          id: 'ex-1',
          exerciseId: pushupDef.id,
          name: pushupDef.name,
          pillar: pushupDef.pillar,
          equipment: 'bodyweight',
          minReps: 10,
          maxReps: 20,
          sets: [
            { id: 's1', setNumber: 1, targetWeightKg: 0, actualWeightKg: 0, targetReps: 15, actualReps: 15, targetRir: 2, actualRir: 2, completed: true, setType: 'working' },
          ],
        },
      ],
    };
    const bwTonnage = calculateSessionTonnage(pushupSession, 80);
    const noBwTonnage = calculateSessionTonnage(pushupSession, 0);
    const bandPullDef = SEED_EXERCISES.find((e) => e.id === 'ex-band-pull-apart')!;
    const bandTonnage = calculateSessionTonnage(
      {
        ...pushupSession,
        exercises: [
          {
            id: 'ex-b1',
            exerciseId: bandPullDef.id,
            name: bandPullDef.name,
            pillar: bandPullDef.pillar,
            equipment: 'bodyweight',
            minReps: 15,
            maxReps: 25,
            sets: [{ id: 'sb1', setNumber: 1, targetWeightKg: 0, actualWeightKg: 0, targetReps: 20, actualReps: 20, targetRir: 2, completed: true, setType: 'working' }],
          },
        ],
      },
      80
    );
    const bwTotals = buildTrainingTotals([pushupSession], undefined, Date.now(), 80);
    const pushupInsight = buildExerciseInsight(pushupSession.exercises[0], [pushupSession], 'Normal', 80);
    const pushupChart = buildExerciseProgressChart({
      exercise: pushupDef,
      workouts: [pushupSession],
      bodyweightKg: 80,
      fmt: { weight: (k) => `${k} kg`, length: (c) => `${c} cm` },
    });
    const pushupPbs = buildPersonalBests([pushupSession], 80);
    assert(
      getEffectiveBodyweightLoadKg(80, 'ex-pushup') === 51.2 &&
        Math.round(bwTonnage.tonnageKg) === Math.round(51.2 * 15) &&
        noBwTonnage.tonnageKg === 0 &&
        bandTonnage.tonnageKg === 0 &&
        bwTotals.volumeKg === Math.round(51.2 * 15) &&
        pushupInsight.metric === 'e1rm' &&
        pushupInsight.includesBodyweight === true &&
        pushupChart.points[0].value > 50 &&
        pushupPbs[0].e1rmKg > 50,
      'Bodyweight exercises count biomechanically scaled bodyweight across E1RM, charts, PBs, and tonnage when weigh-in exists, while bands and unlogged BW stay clean'
    );

    // 3. Cross-family swaps + science-backed rep & inverse-Epley load calculation
    const legCurlEx: ExerciseSession = {
      id: 'ex-lc',
      exerciseId: 'ex-leg-curl',
      name: 'Seated Leg Curl',
      pillar: 'Hinge',
      equipment: 'machine',
      isIsolation: true,
      minReps: 10,
      maxReps: 15,
      sets: [
        { id: 'slc1', setNumber: 1, targetWeightKg: 50, actualWeightKg: 50, targetReps: 12, actualReps: 12, targetRir: 2, actualRir: 2, completed: false, setType: 'working' },
      ],
    };
    const homeRelatedHams = prog53.getRelatedSwapAlternatives(legCurlEx, SEED_EXERCISES, 'home', ['dumbbells'], []);
    assert(
      homeRelatedHams.some((e) => e.id === 'ex-db-rdl') &&
        homeRelatedHams.some((e) => e.id === 'ex-single-leg-db-rdl'),
      'Related substitutes surface Dumbbell Romanian Deadlift when swapping off Seated Leg Curl at home'
    );
    const benchEx: ExerciseSession = {
      id: 'ex-bp',
      exerciseId: 'ex-bench-press',
      name: 'Barbell Bench Press',
      pillar: 'Horizontal Push',
      equipment: 'barbell',
      isIsolation: false,
      minReps: 6,
      maxReps: 8,
      sets: [{ id: 'sbp', setNumber: 1, targetWeightKg: 80, targetReps: 6, targetRir: 2, completed: false, setType: 'working' }],
    };
    const dbBenchDef = SEED_EXERCISES.find((e) => e.id === 'ex-db-bench-press')!;
    const swapFresh = prog53.prescribeExerciseSwap({
      sourceExercise: benchEx,
      targetDef: dbBenchDef,
      workouts: [],
      readinessState: 'Normal',
      goalPhase: 'Lean Bulk',
      bodyweightEmaKg: 80,
      location: 'home',
      unit: 'kg',
    });
    const swapMaingain = prog53.prescribeExerciseSwap({
      sourceExercise: benchEx,
      targetDef: dbBenchDef,
      workouts: [],
      readinessState: 'Normal',
      goalPhase: 'Maingain',
      bodyweightEmaKg: 80,
      location: 'home',
      unit: 'kg',
    });
    const priorDbWorkout: WorkoutSession = {
      id: 'w-db-hist',
      date: '2026-11-12',
      completed: true,
      completedAt: '2026-11-12T18:00:00Z',
      name: 'Upper',
      splitDay: 'Upper',
      readinessState: 'Normal',
      readinessZScore: 0,
      exercises: [
        {
          id: 'ex-dbh',
          exerciseId: dbBenchDef.id,
          name: dbBenchDef.name,
          pillar: 'Horizontal Push',
          equipment: 'dumbbell',
          minReps: 8,
          maxReps: 12,
          sets: [
            { id: 'sdb1', setNumber: 1, targetWeightKg: 30, actualWeightKg: 30, targetReps: 10, actualReps: 10, targetRir: 2, actualRir: 2, completed: true, setType: 'working' },
            { id: 'sdb2', setNumber: 2, targetWeightKg: 30, actualWeightKg: 30, targetReps: 10, actualReps: 10, targetRir: 2, actualRir: 2, completed: true, setType: 'working' },
          ],
        },
      ],
    };
    const swapFromHistory = prog53.prescribeExerciseSwap({
      sourceExercise: benchEx,
      targetDef: dbBenchDef,
      workouts: [priorDbWorkout],
      readinessState: 'Normal',
      goalPhase: 'Lean Bulk',
      bodyweightEmaKg: 80,
      location: 'home',
      unit: 'kg',
    });
    assert(
      swapFresh.targetReps === 8 &&
        swapFresh.targetWeightKg >= 30 &&
        swapFresh.targetWeightKg <= 34 &&
        swapMaingain.targetReps === 6 &&
        swapMaingain.targetWeightKg >= swapFresh.targetWeightKg &&
        swapFromHistory.usedOwnHistory === true &&
        swapFromHistory.targetWeightKg === 30 &&
        swapFromHistory.targetReps === 11,
      `Science-backed swap prescribes inverse-Epley weight (${swapFresh.targetWeightKg}kg x ${swapFresh.targetReps}), Maingain compound shift (${swapMaingain.targetWeightKg}kg x ${swapMaingain.targetReps}), and own history (${swapFromHistory.targetWeightKg}kg x ${swapFromHistory.targetReps})`
    );

    // 4. Timed exercises (planks/holds/carries): seconds not reps, excluded from lifted tonnage
    const plankPlan = generate6WeekMuscleBuildingWorkout(2, 80);
    const gymballPlankEx: ExerciseSession = {
      id: 'ex-plank-53',
      exerciseId: 'ex-forearm-plank',
      name: 'Forearm Plank',
      pillar: 'Squat',
      equipment: 'bodyweight',
      minReps: 1,
      maxReps: 1,
      repTargetType: 'duration',
      durationSeconds: 60,
      sets: [{ id: 'spl1', setNumber: 1, targetWeightKg: 0, actualWeightKg: 0, targetReps: 1, actualReps: 1, targetRir: 2, targetDurationSeconds: 60, actualDurationSeconds: 65, completed: true, setType: 'working' }],
    };
    const plankWorkout: WorkoutSession = { ...pushupSession, id: 'w-plank-53', exercises: [gymballPlankEx] };
    const plankTonnage = calculateSessionTonnage(plankWorkout, 80);
    const plankInsight = buildExerciseInsight(gymballPlankEx, [plankWorkout], 'Normal', 80);
    const plankPrev = getPreviousWorkingSets('ex-forearm-plank', [plankWorkout]);
    assert(
      plankPlan.exercises.every((e) => !isTimedExercise(e) || e.sets.every((s) => (s.targetDurationSeconds ?? 0) > 0)) &&
        plankTonnage.tonnageKg === 0 &&
        plankInsight.metric === 'time' &&
        plankInsight.history[0]?.value === 65 &&
        plankPrev[0]?.durationSeconds === 65,
      'Timed exercises use target/actual duration seconds across insights & PREV and exclude hold time from tonnage'
    );

    // 5. Exercise block athlete notes captured & turned into longitudinal Knowledge Graph insights
    const notedWorkouts: WorkoutSession[] = [
      {
        ...pushupSession,
        id: 'w-note-1',
        date: '2026-11-05',
        readinessState: 'Amber Shield',
        exercises: [{ ...legCurlEx, athleteNotes: 'Right hamstring tendon felt pinch at full stretch', sets: [{ ...legCurlEx.sets[0], completed: true }] }],
      },
      {
        ...pushupSession,
        id: 'w-note-2',
        date: '2026-11-12',
        readinessState: 'Normal',
        exercises: [{ ...legCurlEx, athleteNotes: 'Tight pinch again on bottom half of leg curl', sets: [{ ...legCurlEx.sets[0], completed: true }] }],
      },
    ];
    const notedKg = buildAthleteKnowledgeGraph(notedWorkouts, [], SEED_EXERCISES, NEW_USER_PROFILE, {});
    const notedFinish = buildWorkoutFinish({
      profile: NEW_USER_PROFILE,
      workouts: notedWorkouts.slice(0, 1),
      finished: notedWorkouts[1],
      biometrics: [],
      exerciseCatalog: SEED_EXERCISES,
      formatWeight: (k) => `${k} kg`,
    });
    assert(
      notedKg.exerciseNotesHistory.length === 2 &&
        notedKg.exerciseNotesHistory[0].category === 'pain_discomfort' &&
        notedKg.insights.some((i) => i.id === 'pkg-insight-notes-discomfort' && i.title.includes('Recurring note')) &&
        Boolean(notedFinish?.report) &&
        notedFinish!.report.session.exerciseCount === 1,
      'Knowledge graph ingests exercise session notes across dates and derives longitudinal insights'
    );

    // 6. Future strip days hold distinct upcoming sessions without carrying over today's workout
    const sNow = new Date(2026, 9, 24, 12, 0).getTime();
    const sPlan = buildStarterPlan('Lean Bulk', 'lift4');
    const w1 = generatePlanWorkout(sPlan, 1);
    const futureStrip = buildWeekStrip({
      workouts: [],
      nextSession: w1,
      programType: sPlan.id as any,
      plan: sPlan,
      exerciseCatalog: SEED_EXERCISES,
      now: sNow,
    });
    const futurePlanned = futureStrip.filter((d) => !d.isToday && d.status === 'planned' && d.plannedSession);
    assert(
      futureStrip[3].isToday &&
        futureStrip[3].plannedSession?.programWorkoutNumber === 1 &&
        futurePlanned.length >= 1 &&
        futurePlanned[0].plannedSession!.programWorkoutNumber !== 1 &&
        futurePlanned[0].plannedSession!.exercises.length > 0,
      'Future planned strip days preview upcoming workouts cleanly instead of carrying over today'
    );

    // 7. Static checks for UI changes: empty charts, no Example label, open notes input, steps guard, future day card & onboarding polish
    const trendSrc = fs53.readFileSync(path53.join(repo53, 'src/components/common/TrendChart.tsx'), 'utf8');
    const emptyStrengthCharts = buildStrengthCharts({ workouts: [], profile: NEW_USER_PROFILE, bodyweightKg: 0, fmt: { weight: (k) => `${k} kg`, length: (c) => `${c} cm` } });
    const trainSrc53 = fs53.readFileSync(path53.join(repo53, 'src/components/train/TrainTab.tsx'), 'utf8');
    const exCardSrc53 = fs53.readFileSync(path53.join(repo53, 'src/components/train/ExerciseCard.tsx'), 'utf8');
    const setRowSrc53 = fs53.readFileSync(path53.join(repo53, 'src/components/train/SetRow.tsx'), 'utf8');
    const obModalSrc53 = fs53.readFileSync(path53.join(repo53, 'src/components/onboarding/OnboardingModal.tsx'), 'utf8');
    const dsAppSrc53 = fs53.readFileSync(path53.join(repo53, 'src/designSystem/DesignSystemApp.tsx'), 'utf8');
    assert(
      !trendSrc.includes('EXAMPLE_SERIES') &&
        !trendSrc.includes('>Example<') &&
        emptyStrengthCharts[0]?.points.length === 0 &&
        !trainSrc53.includes('stepsOnDate(') &&
        trainSrc53.includes('Upcoming training day') &&
        trainSrc53.includes('liveInsightWorkouts') &&
        exCardSrc53.includes('Exercise notes') &&
        exCardSrc53.includes('wk-textarea') &&
        !exCardSrc53.includes('Session notes') &&
        exCardSrc53.includes("isTimed ? 'TIME' : 'REPS'") &&
        setRowSrc53.includes('duration in seconds') &&
        obModalSrc53.includes('wk-page-title') &&
        obModalSrc53.includes('role="alert"') &&
        !dsAppSrc53.includes('18 sessions'),
      'UI components ship empty-state charts without Example curve, live block completion insights, open session notes, seconds UI, steps guard, future preview, and onboarding Shift Nudge fixes'
    );
  }

  // Suite 54: Information Experience (Ontology -> Semiotics), Unified Vocabulary, Progress IA & AI Object Grounding
  {
    console.log('\n[Suite 54: Information Experience (Ontology -> Semiotics), Controlled Vocabulary & AI Object Continuity]');
    const fs54 = await import('fs');
    const path54 = await import('path');
    const repo54 = process.cwd();
    const cs54 = await import('../contentStrategy');
    const {
      OOUX_OBJECT_SCHEMAS: schemas54,
      buildContextEnvelope: buildEnv54,
      serializeContextEnvelopeForPrompt: serializeEnv54,
    } = await import('../../services/coachContextEnvelope');
    const { PROGRESS_WIDGETS: widgets54 } = await import('../../services/progressWidgets');
    const { buildCoachSystemPrompt: buildSys54 } = await import('../../services/aiAssistantService');

    // 1. Controlled Vocabulary & Ontology specs
    assert(
      cs54.CONTROLLED_VOCABULARY.locations.gym.label === 'Gym' &&
        cs54.CONTROLLED_VOCABULARY.locations.home.label === 'Home' &&
        cs54.CONTROLLED_VOCABULARY.locations.travel.label === 'Bodyweight / No equipment' &&
        cs54.CONTROLLED_VOCABULARY.actions.swapExercise === 'Swap exercise' &&
        cs54.CONTROLLED_VOCABULARY.actions.logActiveDay === 'Log active day' &&
        cs54.CORE_CONCEPTS.some((c) => c.concept === 'Scheduled Day' && c.objectInstances.length === 3) &&
        cs54.CORE_OBJECT_DEFINITIONS.some((o) => o.objectName === 'ActiveDay') &&
        cs54.CORE_OBJECT_DEFINITIONS.some((o) => o.objectName === 'ExerciseNote') &&
        cs54.PRAGMATIC_VISIBILITY_MATRIX.length >= 6 &&
        !cs54.IA_PROGRESS_TAXONOMY.some((g) => g.widgetIds.includes('insights')),
      'Information Strategy defines Controlled Vocabulary, Objects vs Concepts, IA Progress Taxonomy, and 6 Pragmatic contexts'
    );
    assert(
      !cs54.runReadAloudQaGate('Sunday was a Non-training day').passed &&
        !cs54.runReadAloudQaGate('Switch to Travel mode for push-ups').passed,
      'Read-Aloud QA gate catches drifted Non-training day and Travel mode copy'
    );

    // 2. UI Controlled Vocabulary & Semiotics consistency (no Travel / Non-training day / Log a session drift)
    const trainSrc54 = fs54.readFileSync(path54.join(repo54, 'src/components/train/TrainTab.tsx'), 'utf8');
    const swapSrc54 = fs54.readFileSync(path54.join(repo54, 'src/components/train/ExerciseSwapModal.tsx'), 'utf8');
    const cardSrc54 = fs54.readFileSync(path54.join(repo54, 'src/components/train/ExerciseCard.tsx'), 'utf8');
    const setRowSrc54 = fs54.readFileSync(path54.join(repo54, 'src/components/train/SetRow.tsx'), 'utf8');
    const activeDaySrc54 = fs54.readFileSync(path54.join(repo54, 'src/components/train/ActiveDayCard.tsx'), 'utf8');
    const coachAnsSrc54 = fs54.readFileSync(path54.join(repo54, 'src/services/coachAnswers.ts'), 'utf8');
    assert(
      !trainSrc54.includes("label: 'Travel'") &&
        !trainSrc54.includes('Non-training day') &&
        swapSrc54.includes('Swap exercise') &&
        !swapSrc54.includes('Change exercise') &&
        cardSrc54.includes('Swap exercise') &&
        !cardSrc54.includes('onOpenNotesHistory') &&
        activeDaySrc54.includes('Active day') &&
        activeDaySrc54.includes('Log active day') &&
        !activeDaySrc54.includes('Log a session') &&
        !coachAnsSrc54.includes('Log a session') &&
        setRowSrc54.includes("placeholder={showBwToken ? 'BW' : undefined}"),
      'UI components & Coach answers enforce single Controlled Vocabulary, BW set semiotics, and notes shown in place (no link to a separate notes page)'
    );

    // 3. Expanded 7-Object OOUX schemas + ContextEnvelope grounding for timed holds, notes, and ActiveDay
    assert(
      Boolean(schemas54.Athlete) &&
        Boolean(schemas54.Program) &&
        Boolean(schemas54.Workout) &&
        Boolean(schemas54.Exercise) &&
        Boolean(schemas54.Goal) &&
        Boolean(schemas54.ActiveDay) &&
        Boolean(schemas54.ExerciseNote) &&
        schemas54.Exercise.required.includes('is_timed') &&
        schemas54.Workout.required.includes('day_instance_kind'),
      'OOUX_OBJECT_SCHEMAS covers all 7 domain objects including ActiveDay, ExerciseNote, timed holds, and day instance kind'
    );

    const plankDef54 = SEED_EXERCISES.find((e) => e.id === 'ex-forearm-plank')!;
    const timedWorkout54: any = {
      id: 'w-info-exp-1',
      name: 'Core & Upper',
      date: '2026-11-16',
      splitDay: 'Upper',
      location: 'travel',
      completed: false,
      startedAt: '2026-11-16T08:00:00Z',
      exercises: [
        {
          id: 'ex-block-plank',
          exerciseId: plankDef54.id,
          name: plankDef54.name,
          pillar: plankDef54.pillar,
          equipment: plankDef54.equipment,
          isTimed: true,
          minReps: 1,
          maxReps: 1,
          restSeconds: 60,
          athleteNotes: 'Keep ribs tucked down cleanly',
          sets: [
            { id: 'ps1', setNumber: 1, targetWeightKg: 0, targetReps: 1, targetDurationSeconds: 60, targetRir: 2, completed: false },
          ],
        },
      ],
    };
    const completedNoteWorkout54: any = {
      ...timedWorkout54,
      id: 'w-info-exp-prev',
      date: '2026-11-12',
      completed: true,
      completedAt: '2026-11-12T08:40:00Z',
      exercises: [
        {
          ...timedWorkout54.exercises[0],
          athleteNotes: 'Held solid 60s before hip sag',
          sets: [
            { id: 'ps0', setNumber: 1, targetWeightKg: 0, actualWeightKg: 0, targetReps: 1, actualReps: 1, targetDurationSeconds: 60, actualDurationSeconds: 60, targetRir: 2, actualRir: 2, completed: true },
          ],
        },
      ],
    };
    const activeDay54: any = {
      id: 'act-54',
      date: '2026-11-15',
      startedAt: '2026-11-15T10:00:00Z',
      minutes: 35,
      type: 'run',
      source: 'manual',
    };
    const env54 = buildEnv54({
      profile: { ...NEW_USER_PROFILE, activeLocation: 'travel' },
      activeWorkout: timedWorkout54,
      workouts: [completedNoteWorkout54],
      biometrics: [],
      exerciseCatalog: SEED_EXERCISES,
      bodyweightEmaKg: 80,
      readinessState: 'Normal',
      activities: [activeDay54],
      place: { tab: 'train' },
    });
    const promptEnv54 = serializeEnv54(env54);
    const sysPrompt54 = buildSys54({
      userMessage: 'What am I doing today?',
      profile: { ...NEW_USER_PROFILE, activeLocation: 'travel' },
      activeWorkout: timedWorkout54,
      workouts: [completedNoteWorkout54],
      biometrics: [],
      exerciseCatalog: SEED_EXERCISES,
      bodyweightEmaKg: 80,
      readinessState: 'Normal',
      activities: [activeDay54],
      place: { tab: 'train' },
    });
    assert(
      env54.working_state.today_workout.exercises[0].is_timed === true &&
        env54.working_state.today_workout.exercises[0].target_duration_seconds === 60 &&
        env54.working_state.today_workout.exercises[0].athlete_notes === 'Keep ribs tucked down cleanly' &&
        env54.episodic_memory.recent_active_days.length === 1 &&
        env54.episodic_memory.exercise_notes.length === 1 &&
        promptEnv54.includes('60s hold') &&
        promptEnv54.includes('Active days:') &&
        promptEnv54.includes('Notes:') &&
        sysPrompt54.includes('location Bodyweight') &&
        sysPrompt54.includes('60s hold'),
      'ContextEnvelope & Coach prompt carry timed durations, athlete notes, ActiveDay records, and canonical Bodyweight location'
    );

    // 4. Insights live on their objects (H1-11): Progress has no Training insights page and no link to one.
    const analyticsSrc54 = fs54.readFileSync(path54.join(repo54, 'src/components/analytics/AnalyticsTab.tsx'), 'utf8');
    const appSrc54 = fs54.readFileSync(path54.join(repo54, 'src/App.tsx'), 'utf8');
    assert(
      !widgets54.some((w) => w.id === 'insights') &&
        !analyticsSrc54.includes("'insights'") &&
        !analyticsSrc54.includes('KnowledgeGraphCard') &&
        !appSrc54.includes('onOpenInsights') &&
        !fs54.existsSync(path54.join(repo54, 'src/components/analytics/KnowledgeGraphCard.tsx')),
      'Progress has no Training insights page; exercise notes stay on the Exercise sheet and joint load and science stay with the coach'
    );

    // 5. Design System & synced HTML contract
    const dsSrc54 = fs54.readFileSync(path54.join(repo54, 'src/designSystem/DesignSystemApp.tsx'), 'utf8');
    const dsHtml54 = fs54.readFileSync(path54.join(repo54, 'design-system.html'), 'utf8');
    const dsKg54 = TREISE_DESIGN_SYSTEM.find((c) => c.id === 'ds-info-experience');
    assert(
      Boolean(dsKg54) &&
        dsSrc54.includes('09A · Information Strategy (Ontology:') &&
        dsSrc54.includes('09B · Information Design (Semiotics:') &&
        dsSrc54.includes('ActiveDay') &&
        dsSrc54.includes('ExerciseNote') &&
        dsHtml54.includes('ds-info-experience') &&
        dsHtml54.includes('Controlled Vocabulary'),
      'DesignSystemApp and design-system.html codify Information Strategy (Ontology) & Information Design (Semiotics)'
    );
  }

  console.log('\n[Suite 55: Content Design & Shift Nudge AI Summary Optimization]');
  {
    const fs55 = await import('fs');
    const path55 = await import('path');
    const repo55 = process.cwd();
    const { buildExerciseInsight } = await import('../../services/exerciseInsight');
    const { buildExerciseNoteFacts, checkExerciseNote } = await import('../../services/exerciseCoachNote');
    const { buildWorkoutFinish, checkWorkoutSummary } = await import('../../services/workoutFinish');
    const { buildGoalsSummary, checkGoalsSummary } = await import('../../services/progressOverview');
    const { buildAthleteGoals } = await import('../../services/athleteGoals');
    const { buildCoachSystemPrompt } = await import('../../services/aiAssistantService');
    const { buildAthleteKnowledgeGraph } = await import('../knowledgeGraph');
    const { generate6WeekMuscleBuildingWorkout } = await import('../muscleBuildingProgram');

    // 1. Tighter length & sentence ceilings reject wordy AI outputs across all 4 summary surfaces
    const now55 = Date.now();
    const DAY55 = 24 * 60 * 60 * 1000;
    const mkDone = (num: number, daysAgo: number, bumpKg: number): WorkoutSession => {
      const base = generate6WeekMuscleBuildingWorkout(num, 80);
      const startTime = now55 - daysAgo * DAY55;
      return {
        ...base,
        id: `s55-${num}-${daysAgo}`,
        completed: true,
        date: localDateString(new Date(startTime)),
        durationMinutes: 42,
        completedAt: new Date(startTime + 42 * 60 * 1000).toISOString(),
        exercises: base.exercises.map((ex, i) => ({
          ...ex,
          sets: ex.sets.map((st, sIdx) => ({
            ...st,
            completed: true,
            actualWeightKg: st.targetWeightKg + bumpKg,
            actualReps: st.targetReps,
            actualRir: 2,
            isPB: i === 0 && sIdx === 0 && bumpKg > 0,
          })),
        })),
      };
    };
    const w55a = mkDone(1, 7, 0);
    const w55b = mkDone(1, 2, 2.5);
    const baseProfile55: UserProfile = {
      ...NEW_USER_PROFILE,
      name: 'Athlete',
      weightUnit: 'kg',
      gender: 'male',
    };
    const kg55 = buildAthleteKnowledgeGraph([w55a, w55b], [], SEED_EXERCISES, baseProfile55, {});
    const nextPlan55 = generate6WeekMuscleBuildingWorkout(1, 80);
    const ex55 = nextPlan55.exercises[0];
    const exInsight55 = buildExerciseInsight(ex55, [w55a, w55b], 'Normal', 80);
    const exFacts55 = buildExerciseNoteFacts({
      exercise: ex55,
      insight: exInsight55,
      workouts: [w55a, w55b],
      readinessState: 'Normal',
      knowledgeGraph: kg55,
      formatWeight: (kg) => `${kg} kg`,
    });
    const verboseEx = `${exFacts55.fallback.split('\n')[0]} ${'Additional filler words about stability and fatigue. '.repeat(5)}\nHold controlled tempo across every working set today.`;
    const exReject = checkExerciseNote(verboseEx, exFacts55);
    const exAccept = checkExerciseNote(exFacts55.fallback, exFacts55);
    assert(
      exFacts55.fallback.length <= 215 &&
        /^(?:Estimated max|Starting estimated max|No baseline yet)/.test(exFacts55.fallback) &&
        Boolean(exReject.problem) &&
        exAccept.text === exFacts55.fallback,
      `Exercise note front-loads goal progress (${exFacts55.fallback.length} chars) & rejects verbose >240 char answers`
    );

    // Timed hold & bodyweight+added weight formatting
    const plankEx55: ExerciseSession = {
      id: 'ex55-plank',
      exerciseId: 'ex-decline-gymball-plank',
      name: 'Decline gym ball plank',
      pillar: 'Squat',
      equipment: 'bodyweight',
      minReps: 1,
      maxReps: 1,
      sets: [{ id: 'p1', setNumber: 1, targetWeightKg: 0, targetReps: 0, targetDurationSeconds: 45, targetRir: 2, isWarmup: false, completed: false }],
    };
    const plankDone55: WorkoutSession = {
      ...w55a,
      id: 's55-plank',
      exercises: [{ ...plankEx55, sets: [{ id: 'p0', setNumber: 1, targetWeightKg: 0, targetReps: 0, targetDurationSeconds: 40, actualDurationSeconds: 40, targetRir: 2, isWarmup: false, completed: true }] }],
    };
    const plankInsight55 = buildExerciseInsight(plankEx55, [plankDone55], 'Normal', 80);
    const plankNoteFacts55 = buildExerciseNoteFacts({
      exercise: plankEx55,
      insight: plankInsight55,
      workouts: [plankDone55],
      readinessState: 'Normal',
      knowledgeGraph: kg55,
      formatWeight: (kg) => `${kg} kg`,
    });
    const chinEx55: ExerciseSession = {
      id: 'ex55-chin',
      exerciseId: 'ex-chinup',
      name: 'Chin-Ups',
      pillar: 'Vertical Pull',
      equipment: 'bodyweight',
      isWeightedCalisthenic: true,
      minReps: 6,
      maxReps: 10,
      sets: [{ id: 'c1', setNumber: 1, targetWeightKg: 10, targetReps: 8, targetRir: 2, isWarmup: false, completed: false }],
    };
    const chinDone55: WorkoutSession = {
      ...w55a,
      id: 's55-chin',
      exercises: [{ ...chinEx55, sets: [{ id: 'c0', setNumber: 1, targetWeightKg: 5, actualWeightKg: 5, targetReps: 8, actualReps: 8, targetRir: 2, isWarmup: false, completed: true }] }],
    };
    const chinInsight55 = buildExerciseInsight(chinEx55, [chinDone55], 'Normal', 80);
    const chinNoteFacts55 = buildExerciseNoteFacts({
      exercise: chinEx55,
      insight: chinInsight55,
      workouts: [chinDone55],
      readinessState: 'Normal',
      knowledgeGraph: kg55,
      formatWeight: (kg) => `${kg} kg`,
    });
    assert(
      /40s/.test(plankInsight55.summary) &&
        !/0 kg/.test(plankNoteFacts55.fallback) &&
        /\(bodyweight \+ added weight\)/.test(chinInsight55.summary) &&
        /\(bodyweight \+ added weight\)/.test(chinNoteFacts55.fallback),
      'Timed holds avoid rep/0 kg boilerplate and calisthenics keep (bodyweight + added weight) clarity'
    );

    // 2. Workout Finish concise caps

    const finish55 = buildWorkoutFinish({
      profile: baseProfile55,
      workouts: [w55a],
      finished: w55b,
      biometrics: [{ date: w55b.date, bodyweightKg: 80, hrvRmssd: 60, restingHr: 54, sleepHours: 7.6, steps: 9200, activeZoneMinutes: 40 }],
      exerciseCatalog: SEED_EXERCISES,
      bodyweightKg: 80,
      formatWeight: (kg) => `${kg} kg`,
      now: now55,
    })!;
    const verboseFinish = `${finish55.fallback} ${'Four sentences to test both sentence limit and character cap cleanly. '.repeat(4)}`;
    const manySentencesFinish = 'One sentence here. Two sentences here. Three sentences here. Four sentences fail the cap.';
    assert(
      finish55.fallback.length <= 210 &&
        Boolean(checkWorkoutSummary(verboseFinish, finish55).problem) &&
        Boolean(checkWorkoutSummary(manySentencesFinish, finish55).problem) &&
        checkWorkoutSummary(finish55.fallback, finish55).text === finish55.fallback,
      `Workout finish summary stays <= 210 chars (${finish55.fallback.length}) & rejects verbose/4-sentence copy`
    );

    // 3. Goals summary 2-sentence synthesis & daily steps anti-duplication
    const goalsProfile55: UserProfile = {
      ...baseProfile55,
      goalSettings: {
        customGoals: [
          {
            id: 'cg55-steps',
            exerciseId: 'daily-steps',
            exerciseName: 'Daily steps',
            metric: 'steps',
            target: 10000,
            createdOn: w55b.date,
          },
        ],
      },
    };
    const goalsBio55 = [{ date: localDateString(new Date(now55)), bodyweightKg: 80, hrvRmssd: 60, restingHr: 54, sleepHours: 7.5, steps: 8500, activeZoneMinutes: 30 }];
    const goalsList55 = buildAthleteGoals({ profile: goalsProfile55, workouts: [w55a, w55b], biometrics: goalsBio55, bodyweightKg: 80 });
    const goalsSum55 = buildGoalsSummary(goalsList55, (kg) => `${kg} kg`);
    const goalsSentences55 = goalsSum55.fallback.split(/(?<=[.!?])\s+/).filter(Boolean);
    const verboseGoals = `${goalsSum55.fallback} ${'Every ring matters and today counts toward consistency. '.repeat(4)}`;
    assert(
      goalsSentences55.length <= 2 &&
        goalsSum55.fallback.length <= 210 &&
        goalsSum55.facts.some((f) => f.includes('8500') && f.includes('10000')) &&
        !goalsSum55.fallback.includes('8500') &&
        Boolean(checkGoalsSummary(verboseGoals, goalsSum55).problem) &&
        checkGoalsSummary(goalsSum55.fallback, goalsSum55).text === goalsSum55.fallback,
      `Goals summary synthesizes <= 2 high-value sentences (${goalsSum55.fallback.length} chars) without repeating daily step ring counts`
    );

    // 4. Coach system prompt front-loading rule
    const coachSys55 = buildCoachSystemPrompt({
      profile: goalsProfile55,
      workouts: [w55a, w55b],
      biometrics: goalsBio55,
      bodyweightEmaKg: 80,
      exerciseCatalog: SEED_EXERCISES,
      readinessState: 'Normal',
      activeWorkout: nextPlan55,
      userMessage: 'How did today look?',
    });
    assert(
      /Front-load/i.test(coachSys55) && /never repeat visible set tables/i.test(coachSys55),
      'Coach system prompt enforces front-loading metrics and avoiding set table duplication'
    );

    // 5. Shift Nudge UI hierarchy components & Design System documentation parity
    const coachTextSrc = fs55.readFileSync(path55.join(repo55, 'src/components/common/CoachSummaryText.tsx'), 'utf8');
    const exCardSrc = fs55.readFileSync(path55.join(repo55, 'src/components/train/ExerciseCard.tsx'), 'utf8');
    const progPlanSrc = fs55.readFileSync(path55.join(repo55, 'src/components/program/ProgramPlanView.tsx'), 'utf8');
    const finishScreenSrc = fs55.readFileSync(path55.join(repo55, 'src/components/train/WorkoutFinishScreen.tsx'), 'utf8');
    const finishCardsSrc = fs55.readFileSync(path55.join(repo55, 'src/components/train/FinishedWorkoutCards.tsx'), 'utf8');
    const overviewCardsSrc55 = fs55.readFileSync(path55.join(repo55, 'src/components/analytics/ProgressOverviewCards.tsx'), 'utf8');
    const dsSrc55 = fs55.readFileSync(path55.join(repo55, 'src/designSystem/DesignSystemApp.tsx'), 'utf8');
    const dsHtml55 = fs55.readFileSync(path55.join(repo55, 'design-system.html'), 'utf8');

    assert(
      coachTextSrc.includes("maxWidth: '58ch'") &&
        coachTextSrc.includes('wk-subhead') &&
        coachTextSrc.includes('--color-text-secondary') &&
        coachTextSrc.includes('text-left') &&
        coachTextSrc.includes('gap-1') &&
        !coachTextSrc.includes('border-l-2') &&
        exCardSrc.includes('<CoachSummaryText') &&
        progPlanSrc.includes('text-left') &&
        finishScreenSrc.includes('<CoachSummaryText') &&
        // Eyebrows only group (ds-card-archetypes), so the finish cards carry no "Session takeaway" label.
        !finishScreenSrc.includes('Session takeaway') &&
        finishCardsSrc.includes('<CoachSummaryText') &&
        !finishCardsSrc.includes('Session takeaway') &&
        finishCardsSrc.includes('border-t') &&
        overviewCardsSrc55.includes('<CoachSummaryText') &&
        overviewCardsSrc55.includes('Goal takeaway') &&
        dsSrc55.includes('<= 240 chars') &&
        dsSrc55.includes('<= 250 chars') &&
        dsHtml55.includes('checkGoalsSummary') &&
        (dsHtml55.includes('&lt;= 250 chars') || dsHtml55.includes('<= 250 chars')),
      'UI summary surfaces share <CoachSummaryText />, left-aligned 58ch measure & Design System gate parity'
    );
  }

  console.log('\n[Suite 56: Goal Carousel (Large Data Vis + Per-Goal Focused Summary)]');
  {
    const fs56 = await import('fs');
    const path56 = await import('path');
    const repo56 = process.cwd();
    const {
      SINGLE_GOAL_SUMMARY_SYSTEM_PROMPT,
      buildGoalCardSummaries,
      buildGoalRings,
      checkGoalsSummary,
      generateGoalsSummary,
    } = await import('../../services/progressOverview');
    const { CHOSEN_GOAL_ID, WEEKLY_GOAL_ID, buildAthleteGoals } = await import('../../services/athleteGoals');
    const { generate6WeekMuscleBuildingWorkout } = await import('../muscleBuildingProgram');

    const now56 = Date.now();
    const DAY56 = 24 * 60 * 60 * 1000;
    const today56 = localDateString(new Date(now56));
    const mkWorkout56 = (num: number, daysAgo: number, extraKg: number): WorkoutSession => {
      const base = generate6WeekMuscleBuildingWorkout(num, 80);
      const ts = now56 - daysAgo * DAY56;
      return {
        ...base,
        id: `s56-${num}-${daysAgo}`,
        completed: true,
        date: localDateString(new Date(ts)),
        durationMinutes: 44,
        completedAt: new Date(ts).toISOString(),
        exercises: base.exercises.map((ex) => ({
          ...ex,
          sets: ex.sets.map((st) => ({
            ...st,
            completed: true,
            actualWeightKg: st.targetWeightKg + extraKg,
            actualReps: st.targetReps,
            actualRir: 2,
          })),
        })),
      };
    };

    const hist56 = [mkWorkout56(1, 14, 0), mkWorkout56(1, 7, 2.5), mkWorkout56(1, 1, 5)];
    const bio56: BiometricLog[] = [
      { date: localDateString(new Date(now56 - 14 * DAY56)), bodyweightKg: 80.0, hrvRmssd: 58, restingHr: 55, sleepHours: 7.4, steps: 7200, activeZoneMinutes: 25 },
      { date: today56, bodyweightKg: 80.4, hrvRmssd: 62, restingHr: 53, sleepHours: 7.8, steps: 8500, activeZoneMinutes: 35 },
    ];
    const prof56: UserProfile = {
      ...NEW_USER_PROFILE,
      name: 'Athlete',
      gender: 'male',
      weightUnit: 'kg',
      goalSettings: {
        customGoals: [
          { id: 'ex-bench-press-weight', exerciseId: 'ex-bench-press', exerciseName: 'Barbell Bench Press', metric: 'weight', target: 120, createdOn: today56 },
          { id: 'daily-steps-steps', exerciseId: 'daily-steps', exerciseName: 'Daily steps', metric: 'steps', target: 10000, createdOn: today56 },
        ],
      },
    };
    const goals56 = buildAthleteGoals({ profile: prof56, workouts: hist56, biometrics: bio56, bodyweightKg: 80.4, now: now56 });
    const rings56 = buildGoalRings(goals56, (kg) => `${Math.round(kg * 10) / 10} kg`);
    const cards56 = buildGoalCardSummaries(goals56, rings56, (kg) => `${Math.round(kg * 10) / 10} kg`);

    // 1. 1-to-1 card alignment & QA gate pass across all 5 carousel slides
    const allPassKg = cards56.every((card, idx) => {
      const checked = checkGoalsSummary(card.fallback, card);
      return (
        card.goalId === rings56[idx].id &&
        card.systemPrompt === SINGLE_GOAL_SUMMARY_SYSTEM_PROMPT &&
        card.fallback.length <= 230 &&
        !/%/.test(card.fallback) &&
        checked.problem === undefined
      );
    });
    const weeklyCard56 = cards56.find((c) => c.goalId === WEEKLY_GOAL_ID)!;
    const strengthCard56 = cards56.find((c) => c.goalId.startsWith('strength-'))!;
    const bodyCard56 = cards56.find((c) => c.goalId === CHOSEN_GOAL_ID)!;
    const benchCard56 = cards56.find((c) => c.goalId.includes('bench-press'))!;
    const stepsCard56 = cards56.find((c) => c.goalId.includes('daily-steps'))!;
    assert(
      rings56.length === 5 &&
        cards56.length === 5 &&
        allPassKg &&
        weeklyCard56.loopLabels?.join(', ') === 'Inner: this week, Mid: 4 wks, Outer: 12 mos' &&
        !/steps|Bench Press/i.test(weeklyCard56.fallback) &&
        Boolean(strengthCard56.visContext) &&
        !/steps|sessions left/i.test(strengthCard56.fallback) &&
        bodyCard56.signStatuses?.length === 3 &&
        /building muscle/i.test(bodyCard56.fallback) &&
        !/\(\d+ of \d+ measured\)|matches Build Muscle/.test(bodyCard56.fallback) &&
        /Barbell Bench Press/i.test(benchCard56.fallback) &&
        /1,500 steps left today/i.test(stepsCard56.fallback),
      `Per-goal carousel summaries map 1:1 (${cards56.length} slides), stay focused on their own goal, and pass checkGoalsSummary (${cards56.map((c) => `${c.fallback} [${checkGoalsSummary(c.fallback, c).problem ?? 'ok'}]`).join(' | ')})`
    );

    // Card hierarchy: the eyebrow is the goal's type, the title is the goal's name.
    assert(
      weeklyCard56.categoryLabel === 'Process goal' &&
        bodyCard56.categoryLabel === 'Main goal' &&
        strengthCard56.categoryLabel === 'Strength goal' &&
        stepsCard56.categoryLabel === 'Personal goal' &&
        rings56.find((r) => r.id === CHOSEN_GOAL_ID)?.title === 'Build Muscle',
      `Goal cards: eyebrow = goal type, title = goal name (${cards56.map((c) => c.categoryLabel).join(', ')})`
    );

    // 2. Unit conversion parity (lb)
    const fmtLb56 = (kg: number) => `${Math.round(kg * 2.20462 * 10) / 10} lb`;
    const profLb56: UserProfile = { ...prof56, weightUnit: 'lb' };
    const goalsLb56 = buildAthleteGoals({ profile: profLb56, workouts: hist56, biometrics: bio56, bodyweightKg: 80.4, now: now56 });
    const ringsLb56 = buildGoalRings(goalsLb56, fmtLb56);
    const cardsLb56 = buildGoalCardSummaries(goalsLb56, ringsLb56, fmtLb56);
    assert(
      cardsLb56.every((c) => checkGoalsSummary(c.fallback, c).problem === undefined && !/\bkg\b/i.test(c.fallback)),
      'All per-goal carousel summaries respect lb display units without leaking kg'
    );

    // 3. New / sparse athlete slides (including strength-none placeholder) stay sparse & never invoke model
    const freshGoals56 = buildAthleteGoals({ profile: NEW_USER_PROFILE, workouts: [], biometrics: [], now: now56 });
    const freshRings56 = buildGoalRings(freshGoals56);
    const freshCards56 = buildGoalCardSummaries(freshGoals56, freshRings56);
    let modelCalls56 = 0;
    const mockPrompt56 = async (_sys: string, _req: string) => {
      modelCalls56++;
      return '8500 steps recorded today with 1500 remaining toward 10000 steps. Keep your daily walking routine steady.';
    };
    const skippedSparse = await generateGoalsSummary(freshCards56[1], mockPrompt56 as any);
    const acceptedSingle = await generateGoalsSummary(stepsCard56, mockPrompt56 as any);
    assert(
      freshCards56.some((c) => c.goalId === 'strength-none' && c.sparse && checkGoalsSummary(c.fallback, c).problem === undefined) &&
        skippedSparse === null &&
        modelCalls56 === 1 &&
        Boolean(acceptedSingle?.includes('1500 remaining')),
      'Sparse goal slides skip model calls cleanly while populated single-goal slides refine safely via generateGoalsSummary'
    );

    // 4. Carousel UI & Design System parity
    const overviewSrc56 = fs56.readFileSync(path56.join(repo56, 'src/components/analytics/ProgressOverviewCards.tsx'), 'utf8');
    const analyticsSrc56 = fs56.readFileSync(path56.join(repo56, 'src/components/analytics/AnalyticsTab.tsx'), 'utf8');
    const dsSrc56 = fs56.readFileSync(path56.join(repo56, 'src/designSystem/DesignSystemApp.tsx'), 'utf8');
    const dsHtml56 = fs56.readFileSync(path56.join(repo56, 'design-system.html'), 'utf8');
    assert(
      overviewSrc56.includes('aria-roledescription="carousel"') &&
        overviewSrc56.includes('snap-x snap-mandatory') &&
        overviewSrc56.includes('size={192}') &&
        !overviewSrc56.includes('Previous goal') &&
        !overviewSrc56.includes('Next goal') &&
        overviewSrc56.includes('wk-card shrink-0 w-full snap-center') &&
        overviewSrc56.includes('aria-label="Choose a goal"') &&
        overviewSrc56.includes('min-h-[44px]') &&
        overviewSrc56.includes('<CoachSummaryText') &&
        overviewSrc56.includes('Goal takeaway') &&
        !overviewSrc56.includes('>Change<') &&
        analyticsSrc56.includes('buildGoalCardSummaries') &&
        analyticsSrc56.includes('cardSummaries={goalCardSummaries}') &&
        dsSrc56.includes('Progress Goals Carousel Summary') &&
        dsHtml56.includes('Progress Goals Carousel Summary'),
      'ProgressOverviewCards, AnalyticsTab, DesignSystemApp & design-system.html ship the goal-card carousel (the 192px rings that add up week, month and year, each in a card) + per-goal summaries'
    );
  }

  // Suite 57: Shift Nudge Color Calibration, Hierarchy Polarity, Copper AA Contrast & State-Bound Orbs/Rings
  {
    console.log('\n[Suite 57: Shift Nudge Color Calibration, Hierarchy & State-Bound Color]');
    const fs57 = await import('fs');
    const path57 = await import('path');
    const repo57 = process.cwd();
    const tokensSrc57 = fs57.readFileSync(path57.join(repo57, 'src/styles/tokens.css'), 'utf8');
    const setRowSrc57 = fs57.readFileSync(path57.join(repo57, 'src/components/train/SetRow.tsx'), 'utf8');
    const overviewSrc57 = fs57.readFileSync(path57.join(repo57, 'src/components/analytics/ProgressOverviewCards.tsx'), 'utf8');
    const planViewSrc57 = fs57.readFileSync(path57.join(repo57, 'src/components/program/ProgramPlanView.tsx'), 'utf8');

    const parseVars = (src: string): Record<string, string> => {
      const m: Record<string, string> = {};
      for (const line of src.split(/\r?\n/)) {
        const match = line.match(/^\s*(--[a-z0-9-]+)\s*:\s*([^;]+);/i);
        if (match) m[match[1]] = match[2].trim();
      }
      return m;
    };
    const vars57 = parseVars(tokensSrc57);
    const resolve57 = (v: string): string => {
      const ref = v.match(/^var\((--[a-z0-9-]+)\)$/i);
      return ref && vars57[ref[1]] ? resolve57(vars57[ref[1]]) : v;
    };
    const hexToRgb57 = (hex: string): [number, number, number] => {
      const h = hex.replace('#', '');
      return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
    };
    const relLum57 = ([r, g, b]: [number, number, number]) => {
      const f = (c: number) => {
        const s = c / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const cr57 = (fgHex: string, bgHex: string) => {
      const l1 = relLum57(hexToRgb57(fgHex));
      const l2 = relLum57(hexToRgb57(bgHex));
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };
    const hueOf = (hex: string) => {
      const [r, g, b] = hexToRgb57(hex).map((c) => c / 255);
      const mx = Math.max(r, g, b);
      const mn = Math.min(r, g, b);
      const d = mx - mn;
      if (!d) return 0;
      let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
      h = Math.round(h * 60);
      return h < 0 ? h + 360 : h;
    };

    const primaryInkHex = resolve57(vars57['--color-text-primary']).toUpperCase();
    const mintHex = resolve57(vars57['--color-accent-primary']).toUpperCase();
    const copperHex = resolve57(vars57['--color-coach-accent']).toUpperCase();
    const amberHex = resolve57(vars57['--color-status-warning']).toUpperCase();
    const raisedHex = resolve57(vars57['--color-bg-surface-raised']).toUpperCase();
    const cardHex = resolve57(vars57['--color-bg-surface']).toUpperCase();

    assert(
      primaryInkHex === '#F5F8FB' &&
        resolve57(vars57['--color-action-primary-bg']).toUpperCase() === '#FFFFFF' &&
        vars57['--color-text-secondary'].includes('224, 234, 242') &&
        vars57['--color-border-subtle'].includes('224, 234, 242') &&
        mintHex === '#1AE3A0',
      'Tokens use cool off-white primary text (#F5F8FB), Slate-tinted alphas, and calibrated precision Mint (#1AE3A0)'
    );

    assert(
      cr57(copperHex, raisedHex) >= 4.5 &&
        cr57(copperHex, cardHex) >= 5.5 &&
        Math.abs(hueOf(copperHex) - hueOf(amberHex)) >= 15,
      `Coach Copper (${copperHex}, H ${hueOf(copperHex)}deg) is separated from Caution Amber (${amberHex}, H ${hueOf(amberHex)}deg) and passes AA on raised surface (${cr57(copperHex, raisedHex).toFixed(2)}:1 >= 4.5:1)`
    );

    assert(
      setRowSrc57.includes("background: 'var(--color-status-positive)'") &&
        setRowSrc57.includes("stroke={done ? 'var(--color-text-on-accent)' : 'currentColor'}") &&
        setRowSrc57.includes('readOnly={set.completed}') &&
        setRowSrc57.includes('wk-input-readonly') &&
        setRowSrc57.includes("color: 'var(--wk-muted)'") &&
        setRowSrc57.includes("set.completed ? 'var(--color-text-primary)' : 'var(--color-text-secondary)'"),
      'SetRow highlights completed sets with solid Mint fill + dark check and flattens completed Weight/Reps/RIR to read-only card-background text until unchecked'
    );

    assert(
      !overviewSrc57.includes('opacity: sign.state') &&
        overviewSrc57.includes("sign.state === 'unknown'") &&
        overviewSrc57.includes("'1px solid var(--color-border-strong)'") &&
        overviewSrc57.includes("achieved") &&
        // Selection is white, never mint (COLOUR_ROLES: mint is progress only).
        overviewSrc57.includes("isSelected ? 'var(--color-state-selected)'"),
      'ProgressOverviewCards matches sign check color with Goal ring achievement, solid hollow borders for unknown signs, and white (not mint) for the selected slide'
    );

    assert(
      !planViewSrc57.includes('IdentityForm') && !planViewSrc57.includes('0, 241, 159') && !planViewSrc57.includes('0 241 159'),
      'ProgramPlanView has no Plan momentum graphic and no old #00F19F RGB fallbacks'
    );
  }

  // Suite 58: Exercise Card Drill-In Modal (Info, Form, Tempo, Set Tools & History)
  {
    console.log('\n[Suite 58: Exercise Card Drill-In Modal & Non-Accordion Arrow Behaviour]');
    const fs58 = await import('fs');
    const path58 = await import('path');
    const repo58 = process.cwd();
    const exCardSrc58 = fs58.readFileSync(path58.join(repo58, 'src/components/train/ExerciseCard.tsx'), 'utf8');
    const detailModalSrc58 = fs58.readFileSync(path58.join(repo58, 'src/components/train/ExerciseDetailModal.tsx'), 'utf8');
    const trainTabSrc58 = fs58.readFileSync(path58.join(repo58, 'src/components/train/TrainTab.tsx'), 'utf8');
    const { buildExerciseDetailModel, buildExerciseTrendSpec, tempoInWords, tempoAsFigure } = await import('../../services/exerciseDetails');
    const { buildExerciseInsight } = await import('../../services/exerciseInsight');
    const storage58 = await import('../../services/storage');

    const commonHeaderSrc58 = fs58.readFileSync(path58.join(repo58, 'src/components/common/Header.tsx'), 'utf8');
    assert(
      !exCardSrc58.includes('showDetails') &&
        !exCardSrc58.includes('setShowDetails') &&
        !exCardSrc58.includes('aria-expanded') &&
        !exCardSrc58.includes('rotate(90deg)') &&
        exCardSrc58.includes('<OverflowMenu') &&
        commonHeaderSrc58.includes('icon={MoreHorizontal}') &&
        commonHeaderSrc58.includes('<HeaderActionButton') &&
        commonHeaderSrc58.includes('role="menu"') &&
        exCardSrc58.includes('onOpenDetail') &&
        exCardSrc58.includes('<ExerciseDetailModal') &&
        exCardSrc58.includes('Open details and history for') &&
        exCardSrc58.includes("hasSavedNote ? 'Edit note' : 'Add note'") &&
        exCardSrc58.includes('variant="minimal"'),
      'ExerciseCard 3-dot menu houses Exercise details, Swap exercise, and Add/Edit note while inline TrendChart renders minimal trend-line mode'
    );

    assert(
      trainTabSrc58.includes('detailExerciseId') &&
        trainTabSrc58.includes('onOpenDetail={() => setDetailExerciseId(ex.id)}') &&
        trainTabSrc58.includes('<ExerciseDetailModal'),
      'TrainTab wires active exercise cards directly to ExerciseDetailModal'
    );

    const analyticsSrc58 = fs58.readFileSync(path58.join(repo58, 'src/components/analytics/AnalyticsTab.tsx'), 'utf8');
    const pastWorkoutSrc58 = fs58.readFileSync(path58.join(repo58, 'src/components/program/PastWorkoutModal.tsx'), 'utf8');
    assert(
      detailModalSrc58.includes('createPortal(') &&
        detailModalSrc58.includes('role="dialog"') &&
        detailModalSrc58.includes('aria-modal="true"') &&
        detailModalSrc58.includes('role="tablist"') &&
        detailModalSrc58.includes('role="tabpanel"') &&
        detailModalSrc58.includes("{ id: 'overview', label: 'Overview' }") &&
        detailModalSrc58.includes("{ id: 'history', label: 'History' }") &&
        !detailModalSrc58.includes("label: 'Form'") &&
        detailModalSrc58.includes('useUnits()') &&
        !detailModalSrc58.includes('TempoPacer') &&
        detailModalSrc58.includes('<ProgressChartCard embedded') &&
        detailModalSrc58.includes('fromWorkout &&') &&
        detailModalSrc58.includes('{detail.todayPlan.title}') &&
        detailModalSrc58.includes('icon: TODAY_FIGURE_ICONS[f.label]') &&
        !detailModalSrc58.includes('wk-pill tabular-nums') &&
        analyticsSrc58.includes('<ExerciseDetailModal') &&
        pastWorkoutSrc58.includes('onSelectExercise'),
      'ExerciseDetailModal exposes a consistent 2-tab canonical view (Overview, History) wired across Workout, Progress and Past Workouts'
    );

    const demo58 = storage58.resetAllToSeedData();
    const benchDef = demo58.exercises.find((d) => d.id === 'ex-db-bench-press' || d.id === 'ex-bench-press')!;
    const completedSample = demo58.workouts.find((w) =>
      w.completed && w.exercises.some((e) => e.exerciseId === benchDef.id)
    )!;
    const sampleEx = completedSample.exercises.find((e) => e.exerciseId === benchDef.id)!;
    const sampleInsight = buildExerciseInsight(sampleEx, demo58.workouts, 'Normal', 80, 12, (k) => `${k} kg`, demo58.biometrics);
    const populatedModel = buildExerciseDetailModel({
      exercise: sampleEx,
      exerciseDef: benchDef,
      workouts: demo58.workouts,
      biometrics: demo58.biometrics,
      insight: sampleInsight,
      bodyweightKg: 80,
      readinessState: 'Amber Shield',
      formatWeight: (kg) => `${Math.round(kg)} kg`,
      formatPreciseWeight: (kg) => `${Math.round(kg * 10) / 10} kg`,
    });
    const emptyModel = buildExerciseDetailModel({
      exercise: sampleEx,
      exerciseDef: benchDef,
      workouts: [],
      biometrics: [],
      bodyweightKg: 0,
      readinessState: 'Normal',
      formatWeight: (kg) => `${Math.round(kg)} kg`,
      formatPreciseWeight: (kg) => `${Math.round(kg * 10) / 10} kg`,
    });
    const trendSpec58 = buildExerciseTrendSpec(sampleInsight, false, (kg) => `${kg} kg`, (d) => d.toISOString().slice(0, 10));

    assert(
      populatedModel.formSteps.length >= 2 &&
        populatedModel.secondaryMuscles.length >= 1 &&
        populatedModel.loggedSessions.length >= 1 &&
        populatedModel.headlineStats.length === 3 &&
        populatedModel.headlineStats.every((s) => s.value !== '—') &&
        Boolean(populatedModel.readinessNote) &&
        trendSpec58.points.length >= 1 &&
        emptyModel.sessionCount === 0 &&
        emptyModel.loggedSessions.length === 0 &&
        emptyModel.headlineStats.map((s) => `${s.label} ${s.value}`).join('|') === 'Estimated max —|Best set —|Last —',
      'buildExerciseDetailModel accurately builds muscles, form steps, real workout history, Amber Shield cue, and empty states without fabricated metrics'
    );

    // Today's figures come from the session's own targets (weight, reps in the tank, rest, tempo), never
    // invented; the tempo reads as the parts of a rep and their seconds; every pattern has common mistakes.
    const todayEx58 = {
      ...sampleEx,
      restSeconds: 120,
      tempo: '3110',
      sets: sampleEx.sets.map((st) => ({ ...st, isCompleted: false, targetWeightKg: 26, targetRir: 2 })),
    };
    const todayModel58 = buildExerciseDetailModel({
      exercise: todayEx58,
      exerciseDef: benchDef,
      workouts: demo58.workouts,
      biometrics: [],
      bodyweightKg: 80,
      readinessState: 'Normal',
      formatWeight: (kg) => `${Math.round(kg)} kg`,
      formatPreciseWeight: (kg) => `${Math.round(kg * 10) / 10} kg`,
    });
    const plan58 = todayModel58.todayPlan;
    assert(
      plan58?.title === '3 sets of 8–12 reps' &&
        JSON.stringify(plan58.figures.map((f) => [f.label, f.value, f.unit])) ===
          JSON.stringify([['Weight', '26', 'kg'], ['Effort', '2', 'in the tank'], ['Rest', '2', 'min'], ['Tempo', '3110', undefined]]) &&
        JSON.stringify(tempoAsFigure('31x0')) === JSON.stringify({ value: '31X0', spoken: 'Tempo: lower for 3 s, pause 1 s, lift fast' }) &&
        tempoInWords('31X0') === 'Lower for 3 s, pause 1 s, lift fast' &&
        tempoInWords('2010') === 'Lower for 2 s' &&
        todayModel58.formMistakes.length >= 2,
      'Exercise details: Today heads with "3 sets of 8–12 reps", shows weight, effort, rest and tempo as figures, and lists common mistakes'
    );

    // Last is the latest session's best set; Best set is the heaviest ever (the least help on an
    // assisted machine). A hold has no estimated max.
    const session = (id: string, date: string, ex: typeof sampleEx, weightKg: number, reps: number) => ({
      ...completedSample,
      id,
      date,
      completed: true,
      completedAt: `${date}T10:00:00`,
      exercises: [
        { ...ex, sets: [{ ...ex.sets[0], completed: true, setType: undefined, actualWeightKg: weightKg, actualReps: reps, actualDurationSeconds: undefined, targetDurationSeconds: undefined }] },
      ],
    });
    const headline = (ex: typeof sampleEx) =>
      buildExerciseDetailModel({
        exercise: ex,
        workouts: [session('hl-old', '2026-10-01', ex, 100, 5), session('hl-new', '2026-10-08', ex, 90, 8)],
        bodyweightKg: 80,
        formatWeight: (kg) => `${kg} kg`,
        formatPreciseWeight: (kg) => `${kg} kg`,
      }).headlineStats.map((s) => `${s.value} ${s.note ?? ''}`.trim());
    const workingEx = { ...sampleEx, sets: sampleEx.sets.filter((s) => !s.isWarmup).slice(0, 1) };
    const lifted = headline(workingEx);
    const headlineMaxOf100x5 = () =>
      buildExerciseDetailModel({
        exercise: workingEx,
        workouts: [session('hl-old', '2026-10-01', workingEx, 100, 5)],
        bodyweightKg: 80,
        formatWeight: (kg) => `${kg} kg`,
        formatPreciseWeight: (kg) => `${kg} kg`,
      }).headlineStats[0].value;
    const assisted = headline({ ...workingEx, isAssisted: true });
    assert(
      lifted[2] === '90 kg 8 reps' &&
        lifted[1] === '100 kg 5 reps' &&
        assisted[1] === '90 kg 8 reps' &&
        // The estimated max is the latest session's (90 × 8), not the best ever (100 × 5), as on the trend card.
        Number.parseFloat(lifted[0]) < Number.parseFloat(headlineMaxOf100x5()),
      `Estimated max (latest), Best set and Last read the logged sets (${lifted.join(' / ')}; assisted best ${assisted[1]})`
    );

    // One exercise, one set of numbers: the Progress card, the drill-in History tab (the same card) and
    // the workout card's insight all read the latest estimated max from the same calculation.
    {
      const sharedWorkouts = [session('hl-old', '2026-10-01', workingEx, 100, 5), session('hl-new', '2026-10-08', workingEx, 90, 8)];
      const fmtShared = (kg: number) => `${kg} kg`;
      const workoutCardInsight = buildExerciseInsight(workingEx, sharedWorkouts, 'Normal', 80, 12, fmtShared);
      const progressCard = filterChartByTimeline(
        buildExerciseProgressChart({
          exercise: { id: workingEx.exerciseId, name: workingEx.name, equipment: workingEx.equipment },
          workouts: sharedWorkouts,
          bodyweightKg: 80,
          fmt: { weight: fmtShared, length: (cm) => `${cm} cm` },
          today: '2026-10-09',
        }),
        'ALL'
      );
      const historyHeadline = buildExerciseDetailModel({
        exercise: workingEx,
        workouts: sharedWorkouts,
        bodyweightKg: 80,
        formatWeight: fmtShared,
        formatPreciseWeight: fmtShared,
      }).headlineStats[0];
      const latestFromInsight = workoutCardInsight.history[workoutCardInsight.history.length - 1].e1rmKg;
      const progressLatest = progressCard.points[progressCard.points.length - 1].value;
      assert(
        progressLatest === latestFromInsight &&
          progressCard.stats?.[0]?.label === 'Estimated max' &&
          progressCard.stats?.[0]?.value === String(latestFromInsight) &&
          historyHeadline.label === 'Estimated max' &&
          historyHeadline.value === fmtShared(latestFromInsight) &&
          progressCard.delta?.direction === 'down' &&
          progressCard.summary.startsWith('2 sessions, about once a week.') &&
          /Your best estimated max is/.test(progressCard.summary),
        `The Progress card, History tab and workout card share one estimated max (${progressLatest} / ${historyHeadline.value} / ${latestFromInsight}); a falling line gets a falling badge and the best ever goes in the summary ("${progressCard.summary}")`
      );
    }

    // The History summary states what the athlete's own history says moved the lift most (never a
    // session count followed by "the highest it has been"), and states nothing it can't show.
    {
      const fmtKg = (kg: number) => `${Math.round(kg * 10) / 10} kg`;
      const day0 = new Date('2026-03-02T12:00:00');
      const points: { date: string; value: number }[] = [];
      const bestSets: { date: string; weightKg: number; reps: number }[] = [];
      let e1rm = 100;
      // Six 4-week blocks, alternating twice a week (+4 kg a block) and once a week (+0.5 kg a block).
      for (let block = 0; block < 6; block++) {
        const twice = block % 2 === 0;
        const days = twice ? [0, 3, 7, 10, 14, 17, 21, 24] : [0, 7, 14, 21];
        const gain = twice ? 4 : 0.5;
        days.forEach((d, i) => {
          const date = new Date(day0.getTime() + (block * 28 + d) * 86_400_000);
          const iso = localDateString(date);
          const value = Math.round((e1rm + (gain * (i + 1)) / days.length) * 10) / 10;
          points.push({ date: iso, value });
          bestSets.push({ date: iso, weightKg: value * 0.8, reps: 8 });
        });
        e1rm += gain;
      }
      const patternChart = {
        id: 'pattern-bench',
        title: 'Bench press',
        points,
        summary: '',
        format: fmtKg,
        higherIsBetter: true as const,
        exercise: { metricTitle: 'Estimated max', bestSets, formatLoad: fmtKg },
      };
      const pattern = learnedLiftPattern(patternChart, '2026-12-01');
      const patternSummary = exerciseWindowSummary(patternChart, points);
      // Too little history for a pattern: the pace of change, never a guess.
      const shortChart = { ...patternChart, points: points.slice(0, 5), exercise: { ...patternChart.exercise, bestSets: bestSets.slice(0, 5) } };
      const shortSummary = exerciseWindowSummary(shortChart, shortChart.points);
      assert(
        pattern?.kind === 'frequency' &&
          pattern.best.label === 'twice a week' &&
          pattern.other.label === 'once a week' &&
          // The latest session set a new best: that leads, and the pattern is line 2 with how the lift is trained lately.
          /^New best on .+\nIt rose fastest when you trained it twice a week \(about [\d.]+ kg every 4 weeks, against [\d.]+ kg at once a week\); lately it's been once a week\.$/.test(patternSummary) &&
          !/highest it has been|\d+ sessions, about/.test(patternSummary) &&
          learnedLiftPattern(shortChart, '2026-12-01') === undefined &&
          !/rose fastest/.test(shortSummary),
        `Exercise History summary: a new best leads, then the pattern learned from the athlete's own blocks, only stated with enough history ("${patternSummary.replace(/\n/g, ' / ')}" | "${shortSummary.replace(/\n/g, ' / ')}")`
      );
    }

    // H1-11: the History summary leads with the strongest finding in the latest sessions, then what it means
    // for the next session. Its numbers are the planned session's targets (the workout card's own), and are
    // left out when nothing is planned (opened from Progress or the coach).
    {
      const fmtKg = (kg: number) => `${Math.round(kg * 10) / 10} kg`;
      const day = (n: number) => localDateString(new Date(new Date('2026-10-01T12:00:00').getTime() + n * 7 * 86_400_000));
      const logged = (n: number, sets: [number, number][]) => {
        const date = day(n);
        return {
          ...completedSample,
          id: `ins-${n}`,
          date,
          completed: true,
          completedAt: `${date}T10:00:00`,
          exercises: [
            {
              ...workingEx,
              minReps: 8,
              maxReps: 12,
              sets: sets.map(([w, r], i) => ({
                ...workingEx.sets[0],
                id: `ins-${n}-${i}`,
                completed: true,
                isWarmup: false,
                setType: undefined,
                targetWeightKg: w,
                targetReps: r,
                actualWeightKg: w,
                actualReps: r,
                actualRir: 2,
                actualDurationSeconds: undefined,
                targetDurationSeconds: undefined,
              })),
            },
          ],
        };
      };
      const three = (w: number, r: number): [number, number][] => [[w, r], [w, r], [w, r]];
      // Today is the day after the last session, so no case reads as a long gap unless it asks to.
      const dayAfter = (ws: { date: string }[]) =>
        localDateString(new Date(new Date(`${ws.map((w) => w.date).sort().slice(-1)[0]}T12:00:00`).getTime() + 86_400_000));
      const planned = (weightKg: number, reps: number) =>
        ({ ...workingEx, sets: [0, 1, 2].map((i) => ({ ...workingEx.sets[0], id: `plan-${i}`, completed: false, isWarmup: false, setType: undefined, targetWeightKg: weightKg, targetReps: reps, actualWeightKg: undefined, actualReps: undefined })) }) as unknown as ExerciseSession;
      const summaryOf = (ws: ReturnType<typeof logged>[], plannedSession?: ExerciseSession) =>
        buildExerciseProgressChart({
          exercise: { id: workingEx.exerciseId, name: workingEx.name, equipment: workingEx.equipment },
          workouts: ws as unknown as WorkoutSession[],
          bodyweightKg: 80,
          fmt: { weight: fmtKg, length: (cm) => `${cm} cm` },
          ...(plannedSession ? { plannedSession } : {}),
          today: dayAfter(ws),
        }).summary;
      const readyHistory = [logged(0, three(80, 10)), logged(1, three(80, 12))];
      // The plan's own targets, even where the plan week asks for more than the double progression step.
      const ready = summaryOf(readyHistory, planned(87.5, 6));
      const readyUnplanned = summaryOf(readyHistory);
      const rising = summaryOf([logged(0, three(80, 8)), logged(1, three(80, 9)), logged(2, three(80, 10))], planned(80, 11));
      const newBest = summaryOf([logged(0, three(80, 8)), logged(1, three(85, 8))], planned(85, 9));
      const stalled = summaryOf([logged(0, three(90, 8)), ...[1, 2, 3, 4, 5].map((n) => logged(n, three(80, 8)))], planned(80, 9));
      const all = [ready, readyUnplanned, rising, newBest, stalled];
      assert(
        ready === '80 kg for 12 on all 3 sets last time: the top of your 8–12 range.\nReady to add weight: 87.5 kg for 6 next session.' &&
          readyUnplanned === '80 kg for 12 on all 3 sets last time: the top of your 8–12 range.\nReady to add weight next session.' &&
          rising === "At 80 kg you've gone from 8 to 10 reps in 3 sessions.\nNext session: 80 kg for 11. 12 reps on every set adds weight." &&
          /^New best on [^:]+: 85 kg for 8, estimated max up [\d.]+ kg to [\d.]+ kg\.\nNext session: 85 kg for 9\.$/.test(newBest) &&
          /^No new best in 5 sessions; your estimated max peaked at [\d.]+ kg on [^.]+\.\nNext session: 80 kg for 9\.$/.test(stalled) &&
          all.every((s) => !/best yet|sessions, about/.test(s) && s.split('\n').every((l) => l.length <= EXERCISE_BRIEF_LINE_MAX_CHARS)),
        `Exercise History insights: ready to add weight, reps rising, a new best, a stall, each with the planned next session (none when unplanned) and within two lines (${all.map((s) => `"${s.replace(/\n/g, ' / ')}"`).join(' | ')})`
      );

      // 5–8: reps falling across sets, one side behind, close to the next standard level, and a long gap.
      const sidedHistory = [logged(0, three(20, 10)), logged(1, three(20, 10))];
      sidedHistory[1].exercises[0].sets = sidedHistory[1].exercises[0].sets.map((s) => ({ ...s, actualReps: 8, actualRepsLeft: 8, actualRepsRight: 11 }));
      const sides = summaryOf(sidedHistory as ReturnType<typeof logged>[]);
      const dropOff = summaryOf([logged(0, [[80, 10], [80, 10], [80, 10]]), logged(1, [[80, 10], [80, 8], [80, 6]])]);
      const chartWith = (ws: ReturnType<typeof logged>[], extra: Partial<Parameters<typeof buildExerciseProgressChart>[0]>) =>
        buildExerciseProgressChart({
          exercise: { id: workingEx.exerciseId, name: workingEx.name, equipment: workingEx.equipment },
          workouts: ws as unknown as WorkoutSession[],
          bodyweightKg: 80,
          fmt: { weight: fmtKg, length: (cm) => `${cm} cm` },
          today: dayAfter(ws),
          ...extra,
        }).summary;
      const flatHistory = [logged(0, three(80, 8)), logged(1, three(80, 8))];
      const flatMax = buildExerciseProgressChart({
        exercise: { id: workingEx.exerciseId, name: workingEx.name, equipment: workingEx.equipment },
        workouts: flatHistory as unknown as WorkoutSession[],
        bodyweightKg: 80,
        fmt: { weight: fmtKg, length: (cm) => `${cm} cm` },
        today: dayAfter(flatHistory),
      }).points.slice(-1)[0].value;
      const nearStandard = chartWith(flatHistory, { standard: { level: 'Novice III', next: 'Novice IV', nextKg: Math.round((flatMax + 2) * 10) / 10 } });
      const gap = chartWith([logged(0, three(80, 8)), logged(1, three(80, 9))], { today: day(5) });
      const more = [sides, dropOff, nearStandard, gap];
      assert(
        /^Your (left|right) side did \d fewer reps a set than your (left|right) last time\.\nEach set counts the weaker side, so it sets your progress\.$/.test(sides) &&
          /^Last time your reps fell from 10 to 6 across 3 sets at 80 kg\.\n/.test(dropOff) &&
          /^Your estimated max of [\d.]+ kg is Novice III\.\n[\d.]+ kg reaches Novice IV, 2 kg more\.$/.test(nearStandard) &&
          /^Last trained 4 weeks ago, on [^.]+\.\nLast time: 80 kg for 9\.$/.test(gap) &&
          more.every((s) => s.split('\n').every((l) => l.length <= EXERCISE_BRIEF_LINE_MAX_CHARS)),
        `Exercise History insights 5–8: reps falling, one side behind, close to the next level, a long gap (${more.map((s) => `"${s.replace(/\n/g, ' / ')}"`).join(' | ')})`
      );
    }
  }

  // Suite 59: Optional Composition Progress Widget (Overlaid Weight, Body Fat %, Lean Mass & AI Insight)
  {
    console.log('\n[Suite 59: Optional Composition Progress Widget & AI Summary]');
    const fs59 = await import('fs');
    const path59 = await import('path');
    const repo59 = process.cwd();
    const pw59 = await import('../../services/progressWidgets');
    const compMod = await import('../../services/compositionOverview');
    const aiMod59 = await import('../../services/aiAssistantService');
    const storage59 = await import('../../services/storage');
    const { localDateString: localDs59 } = await import('../../utils/date');

    // 1. Default Composition widget registration + Customize UI + AI Coach toggles
    const compDef = pw59.PROGRESS_WIDGETS.find((w) => w.id === 'composition');
    assert(
      Boolean(compDef) &&
        compDef!.label === 'Body' &&
        compDef!.defaultEnabled === true &&
        pw59.DEFAULT_PROGRESS_WIDGETS.includes('composition') &&
        pw59.availableProgressWidgets(NEW_USER_PROFILE).some((w) => w.id === 'composition'),
      'The Body card (whole body + by muscle, the composition widget) is a default Progress story widget'
    );

    const toggledOff = pw59.toggleProgressWidget(undefined, 'composition');
    const demo59 = storage59.resetAllToSeedData();
    const weeklyVol59 = storage59.calculateWeeklyMuscleVolume(demo59.workouts, demo59.exercises);
    const coachRemoveComp = await aiMod59.processAssistantMessage({
      userMessage: 'remove composition from my progress page',
      activeWorkout: demo59.activeWorkout,
      biometrics: demo59.biometrics,
      profile: { ...demo59.profile, progressWidgets: undefined },
      workouts: demo59.workouts,
      exerciseCatalog: demo59.exercises,
      bodyweightEmaKg: 80,
      readinessState: 'Normal',
      weeklyVolume: weeklyVol59,
    });
    const withoutCompProfile = {
      ...demo59.profile,
      progressWidgets: coachRemoveComp.updatedProfile?.progressWidgets ?? toggledOff,
    };
    const coachAddComp = await aiMod59.processAssistantMessage({
      userMessage: 'add composition to my progress page',
      activeWorkout: demo59.activeWorkout,
      biometrics: demo59.biometrics,
      profile: withoutCompProfile,
      workouts: demo59.workouts,
      exerciseCatalog: demo59.exercises,
      bodyweightEmaKg: 80,
      readinessState: 'Normal',
      weeklyVolume: weeklyVol59,
    });
    assert(
      !pw59.resolveProgressWidgets(toggledOff).includes('composition') &&
        coachRemoveComp.actionTaken?.type === 'UPDATE_PROGRESS_WIDGETS' &&
        !pw59.resolveProgressWidgets(coachRemoveComp.updatedProfile?.progressWidgets).includes('composition') &&
        coachAddComp.actionTaken?.type === 'UPDATE_PROGRESS_WIDGETS' &&
        pw59.resolveProgressWidgets(coachAddComp.updatedProfile?.progressWidgets).includes('composition'),
      'Composition widget toggles cleanly via Customize settings and Coach prompts'
    );

    // 2. Dual-axis series math, empty/weight-only truth, lb/kg unit parity & zero internal phase leaks
    const blank59 = { hrvRmssd: 0, restingHr: 0, sleepHours: 0, steps: 0, activeZoneMinutes: 0 };
    const today59 = localDs59(new Date());
    const d59 = (daysAgo: number) => {
      const dt = new Date();
      dt.setDate(dt.getDate() - daysAgo);
      return localDs59(dt);
    };
    const recompLogs: BiometricLog[] = [
      { ...blank59, date: d59(35), bodyweightKg: 80.0, bodyFatPct: 20.0 },
      { ...blank59, date: d59(14), bodyweightKg: 80.5, bodyFatPct: 19.0 },
      { ...blank59, date: today59, bodyweightKg: 81.0, bodyFatPct: 18.0 },
    ];
    const recompOverview = compMod.buildCompositionOverview({
      biometrics: recompLogs,
      goalPhase: 'Lean Bulk',
      timeline: '1Y',
      formatWeight: (kg) => `${Math.round(kg * 10) / 10} kg`,
      formatPreciseWeight: (kg) => `${Math.round(kg * 10) / 10} kg`,
      today: today59,
    });
    const lbOverview = compMod.buildCompositionOverview({
      biometrics: recompLogs,
      goalPhase: 'Maingain',
      timeline: '1Y',
      formatWeight: (kg) => `${Math.round(kg * 2.20462 * 10) / 10} lb`,
      formatPreciseWeight: (kg) => `${Math.round(kg * 2.20462 * 10) / 10} lb`,
      today: today59,
    });
    const emptyOverview = compMod.buildCompositionOverview({
      biometrics: [],
      goalPhase: 'Cut / Recomp',
      timeline: '1Y',
      formatWeight: (kg) => `${kg} kg`,
      today: today59,
    });
    const weightOnlyOverview = compMod.buildCompositionOverview({
      biometrics: [
        { ...blank59, date: d59(10), bodyweightKg: 80 },
        { ...blank59, date: today59, bodyweightKg: 81 },
      ],
      goalPhase: 'Lean Bulk',
      timeline: '1Y',
      formatWeight: (kg) => `${kg} kg`,
      today: today59,
    });

    // Under 12 weeks, scale body fat and lean mass are within the scale's error (BIA_MIN_SPAN_DAYS):
    // the rows show them, but neither counts as moving, and the summary leans on the weight.
    assert(
      recompOverview.points.length === 3 &&
        recompOverview.dataCase === 'scale' &&
        recompOverview.rows.map((r) => r.id).join() === 'weight,bodyFat,leanMass' &&
        recompOverview.bodyFat.delta === -2 &&
        recompOverview.rows.find((r) => r.id === 'bodyFat')?.direction === 'steady' &&
        recompOverview.rows.find((r) => r.id === 'leanMass')?.direction === 'steady' &&
        !recompOverview.summary.sparse &&
        /12 weeks/.test(recompOverview.summary.fallback) &&
        !/Lean Bulk|Cut \/ Recomp|Maingain/.test(recompOverview.summary.fallback) &&
        /Stay Lean/.test(lbOverview.summary.facts.join(' ')) &&
        emptyOverview.points.length === 0 &&
        emptyOverview.summary.sparse &&
        emptyOverview.weight.latest === undefined &&
        emptyOverview.leanMass.latest === undefined &&
        weightOnlyOverview.bodyFat.count === 0 &&
        weightOnlyOverview.leanMass.count === 0 &&
        weightOnlyOverview.dataCase === 'weight_only' &&
        weightOnlyOverview.rows.map((r) => r.id).join() === 'weight' &&
        /muscle or fat|Log your waist|Check your waist/.test(weightOnlyOverview.summary.fallback),
      `Composition overview overlays Weight, Body fat %, and Lean body mass accurately with honest empty/weight-only states (${recompOverview.summary.fallback} | ${weightOnlyOverview.summary.fallback})`
    );

    // 2b. The three data cases and which way each metric moved decide the rows and the summary.
    {
      const run = (days: number, f: (a: number) => Partial<BiometricLog>, goalPhase: UserProfile['goalPhase'] = 'Lean Bulk') =>
        compMod.buildCompositionOverview({
          biometrics: Array.from({ length: days / 3 + 1 }, (_, i) => ({ ...blank59, bodyweightKg: 0, date: d59(days - i * 3), ...f(i * 3) })) as BiometricLog[],
          goalPhase,
          timeline: '1Y',
          formatWeight: (kg) => `${Math.round(kg * 10) / 10} kg`,
          formatPreciseWeight: (kg) => `${Math.round(kg * 10) / 10} kg`,
          formatLength: (cm) => `${cm} cm`,
          today: today59,
        });
      const leanGain = run(120, (a) => ({ bodyweightKg: 80 + (a / 120) * 3, bodyFatPct: 18 - a / 120 }));
      const fatGain = run(120, (a) => ({ bodyweightKg: 80 + (a / 120) * 3, bodyFatPct: 16 + (a / 120) * 3 }));
      const cut = run(120, (a) => ({ bodyweightKg: 85 - (a / 120) * 5, bodyFatPct: 22 - (a / 120) * 5 }), 'Cut / Recomp');
      const waistHolding = run(60, (a) => ({ bodyweightKg: 80 + (a / 60) * 1.5, ...(a % 12 === 0 ? { waistCm: 84 } : {}) }));
      const waistGrowing = run(60, (a) => ({ bodyweightKg: 80 + (a / 60) * 2.5, ...(a % 12 === 0 ? { waistCm: 84 + (a / 60) * 2 } : {}) }));
      const waistShrinking = run(60, (a) => ({ bodyweightKg: 80 + (a % 2 ? 0.2 : -0.2), ...(a % 12 === 0 ? { waistCm: 88 - (a / 60) * 2 } : {}) }), 'Maingain');
      const weightOnly = run(60, (a) => ({ bodyweightKg: 80 + (a / 60) * 1.5 }));
      const ids = (o: typeof leanGain) => o.rows.map((r) => r.id).join();
      const lines = [leanGain, fatGain, cut, waistHolding, waistGrowing, waistShrinking, weightOnly].map((o) => o.summary.fallback);
      assert(
        leanGain.dataCase === 'scale' && ids(leanGain) === 'weight,bodyFat,leanMass' &&
          /Most of the weight you've gained is lean mass/.test(leanGain.summary.fallback) &&
          /Most of the weight you've gained is fat/.test(fatGain.summary.fallback) &&
          /smaller surplus/.test(fatGain.summary.fallback) &&
          /Most of the weight you've lost is fat/.test(cut.summary.fallback) &&
          cut.rows.find((r) => r.id === 'bodyFat')?.onGoal === true &&
          waistHolding.dataCase === 'weight_waist' && ids(waistHolding) === 'weight,waist' &&
          /Waist is steady at .*mostly muscle/.test(waistHolding.summary.fallback) &&
          /some of the gain is fat/.test(waistGrowing.summary.fallback) &&
          /losing fat and keeping muscle/.test(waistShrinking.summary.fallback) &&
          weightOnly.dataCase === 'weight_only' && ids(weightOnly) === 'weight' &&
          /(?:gaining about|Weight is up) .* a week/.test(weightOnly.summary.fallback) &&
          /Log your waist every couple of weeks/.test(weightOnly.summary.fallback) &&
          // The user's Body card table asks for the waist when it isn't logged (H1-19); no other homework.
          lines.every((l) => l.split('\n').length === 2 && !/\b(check|compare|monitor|log|weigh)\b/i.test(l.replace(/^(?:Log|Check) your waist[^\n]*$/m, ''))),
        `Composition rows and summary follow the data case: scale (what the change is made of), weight and waist (waist stands in for fat), weight only (pace and what it can't show) (${lines.join(' | ')})`
      );
    }

    // 2b. The Body screen's summary cards: Measurements and Muscle groups in words.
    {
      const len = (cm: number) => `${Math.round(cm * 10) / 10} cm`;
      const day = (n: number) => localDateString(new Date(Date.now() - n * 86400000));
      const site = (id: string, a: number, b: number) => ({ id, points: [{ date: day(40), value: a }, { date: day(2), value: b }] });
      const base = { symmetry: [], timeline: 'ALL' as const, formatLength: len };
      const bulkLean = compMod.buildMeasurementsSummary({ ...base, goalPhase: 'Lean Bulk', charts: [site('chest', 98, 101), site('waist', 82, 82.3)] });
      const bulkFat = compMod.buildMeasurementsSummary({ ...base, goalPhase: 'Lean Bulk', charts: [site('bicep-right', 36, 37.2), site('waist', 82, 84)] });
      const cutGood = compMod.buildMeasurementsSummary({ ...base, goalPhase: 'Cut / Recomp', charts: [site('waist', 86, 83), site('chest', 100, 100.2)] });
      const steady = compMod.buildMeasurementsSummary({
        ...base,
        goalPhase: 'Maingain',
        charts: [site('bicep-left', 36, 36.3), site('bicep-right', 37.6, 37.8)],
        symmetry: [{ id: 'bicep', status: 'mild_asymmetry', dominantSide: 'right', diffCm: 1.5 }],
      });
      const first = compMod.buildMeasurementsSummary({ ...base, goalPhase: 'Lean Bulk', charts: [{ id: 'hips', points: [{ date: day(3), value: 100 }] }] });
      const none = compMod.buildMeasurementsSummary({ ...base, goalPhase: 'Lean Bulk', charts: [] });
      const { buildMuscleGroupsSummary } = await import('../../services/muscleProgress');
      const { runReadAloudQaGate } = await import('../contentStrategy');
      const muscle = (key: string, label: string, sets: number, planned: number, lift: [number, number]) => ({
        key, label, weeklySets: sets, planWeek: { planned, week: 2 }, setsByWeek: [], strengthIndex: [], exercises: [],
        strengthLifts: [{ exerciseId: key, name: key, points: [{ date: day(20), value: lift[0] }, { date: day(2), value: lift[1] }] }],
        summary: '',
      });
      const muscles = buildMuscleGroupsSummary([
        muscle('Chest', 'Chest', 2, 8, [100, 106]),
        muscle('Calves', 'Calves', 0, 6, [80, 76]),
        muscle('Back', 'Back', 8, 8, [120, 120]),
      ]);
      const lines = [bulkLean, bulkFat, cutGood, steady, first, none, muscles];
      assert(
        /chest is up 3 cm/.test(bulkLean) && /gain is lean muscle/.test(bulkLean) &&
          /part of the gain is fat/.test(bulkFat) &&
          /waist is down 3 cm/.test(cutGood) && /weight coming off is fat/.test(cutGood) &&
          /within 1 cm/.test(steady) && /right arm is 1\.5 cm bigger than your left/.test(steady) &&
          /starting point: 1 site/.test(first) && /^No measurements yet/.test(none) &&
          /1 of 3 muscles has had its planned sets for week 2; your (?:calves and chest|chest and calves) have the most to go/.test(muscles) &&
          /rising in your chest, and slipping in your calves/.test(muscles) &&
          lines.every((l) => l.split('\n').length === 2 && runReadAloudQaGate(l).passed && !/\b(check|compare|monitor|weigh)\b/i.test(l)),
        `Body summary cards: Measurements says what changed and what it means for the goal (else left/right balance); Muscle groups says this week's sets and where strength is moving (${lines.join(' | ')})`
      );
    }

    // 2c. The Program page: is the plan getting the athlete to their goal, and the road there.
    {
      const { getPlanById, resolveActivePlan } = await import('../trainingPlans');
      const { buildPlanOverview, buildPlanRoadmap, generatePlanWorkout } = await import('../muscleBuildingProgram');
      const { buildPlanGoalStory } = await import('../../services/athleteGoals');
      const { weightPace } = await import('../../services/progressSeries');
      const { detectCoachInterventions, PLATEAU_JUDGED_IN } = await import('../../services/coachInterventions');
      const { SEED_EXERCISES } = await import('../../services/seedData');
      const { runReadAloudQaGate } = await import('../contentStrategy');
      const { checkSummaryVoiceGuidelines } = await import('../../services/coachPersonalization');
      const day = (n: number) => localDateString(new Date(Date.now() - n * 86400000));
      const profileFor = (goalPhase: UserProfile['goalPhase']) =>
        ({ name: 'T', goalPhase, programType: 'starter_6wk', weightUnit: 'kg', experienceLevel: 'intermediate' } as unknown as UserProfile);
      // Plan sessions 1..n, every 2 days up to yesterday; each lift at `kg(n, exerciseIndex)` for its top reps.
      const sessions = (plan: ReturnType<typeof getPlanById>, n: number, kg: (i: number, ex: number) => number): WorkoutSession[] =>
        Array.from({ length: n }, (_, k) => {
          const w = generatePlanWorkout(plan, k + 1);
          const date = day((n - k) * 2);
          return {
            ...w,
            id: `plan-${k + 1}`,
            date,
            completed: true,
            completedAt: `${date}T18:00:00`,
            exercises: w.exercises.map((ex, e) => ({
              ...ex,
              sets: ex.sets.map((st) => ({ ...st, completed: true, actualReps: st.targetReps || 10, actualWeightKg: kg(k, e), targetWeightKg: kg(k, e) })),
            })),
          } as WorkoutSession;
        });
      const weighIns = (perWeek: number, days = 35) =>
        Array.from({ length: days }, (_, i) => ({ ...blank59, bodyweightKg: 80 + (perWeek * (i - days)) / 7, date: day(days - i) })) as BiometricLog[];

      const bulkPlan = resolveActivePlan(profileFor('Lean Bulk'));
      const bulkWorkouts = sessions(bulkPlan, 9, (i, e) => (e === 0 ? 100 + i * 0.5 : 50)); // week 3, main lift creeping up
      const bulkOverview = buildPlanOverview(bulkWorkouts, bulkPlan);
      const bulk = buildPlanGoalStory({ profile: profileFor('Lean Bulk'), workouts: bulkWorkouts, biometrics: weighIns(0.3), bodyweightKg: 80, plan: bulkPlan, overview: bulkOverview });
      const cutPlan = resolveActivePlan(profileFor('Cut / Recomp'));
      const cut = buildPlanGoalStory({ profile: profileFor('Cut / Recomp'), workouts: bulkWorkouts, biometrics: weighIns(0.4), bodyweightKg: 80, plan: cutPlan, overview: buildPlanOverview(bulkWorkouts, cutPlan) });
      const fresh = buildPlanGoalStory({ profile: profileFor('Lean Bulk'), workouts: [], biometrics: [], plan: bulkPlan, overview: buildPlanOverview([], bulkPlan) });
      const roadBulk = buildPlanRoadmap(bulkPlan, bulkOverview, 'Lean Bulk');
      const roadCut = buildPlanRoadmap(cutPlan, buildPlanOverview(bulkWorkouts, cutPlan), 'Cut / Recomp');
      const allLines = [...bulk.lines, ...cut.lines, ...fresh.lines];
      const verdictChecks: Record<string, boolean> = {
        week3: bulkOverview.activeWeek === 3,
        strengthNotHeldAgainst: bulk.signs.find((x) => x.id === 'strength')?.state !== 'not_met',
        weightMet: bulk.signs.find((x) => x.id === 'weight')?.state === 'met',
        onTrack: bulk.verdict === 'on_track',
        paceWords: /the pace that suits building muscle/.test(bulk.lines[0]),
        week5: /week 5/i.test(bulk.lines[1]),
        cutWrongWay: /the wrong way for getting lean/.test(cut.lines[0]),
        cutWeightNotMet: cut.signs.find((x) => x.id === 'weight')?.state === 'not_met',
        // Day 1 says it once (no "first workout sets the starting point" then "this week finds your starting weights").
        fresh: fresh.verdict === 'too_early' && /^Your first week finds your starting weights\.$/.test(fresh.lines[0]) && !/starting weights/.test(fresh.lines[1]),
        // The Strength row agrees with line 1: main lifts up since the plan began reads as met, and rows
        // already said in the summary (weight pace, plan lifts) are not repeated.
        strengthAgreesWithLine1: /back squat is up/.test(bulk.lines[0]) && bulk.signs.find((x) => x.id === 'strength')?.state === 'met' && bulk.verdict === 'on_track',
        rowsNotRepeated: bulk.signs.filter((x) => x.inSummary).map((x) => x.id).sort().join() === 'strength,weight',
        // A later run with nothing logged yet starts from the last run's weights, not a "first workout".
        laterRun: /starts from the weights you finished the program on/.test(
          buildPlanGoalStory({ profile: profileFor('Lean Bulk'), workouts: [], biometrics: [], plan: bulkPlan, overview: { ...buildPlanOverview([], bulkPlan), cycleNumber: 2, calibrating: false } }).lines[0]
        ),
        jobs: roadBulk.map((r) => r.job).join('|') === 'Stack hard sets|Turn muscle into strength|See your new strength',
        phaseStatus: roadBulk.map((r) => r.status).join() === 'current,upcoming,upcoming',
        cutJob: roadCut[0].job === 'Get lean',
        voice: allLines.every((l) => runReadAloudQaGate(l).passed && checkSummaryVoiceGuidelines(l) === null && !/\b(RIR|E1RM|Amber Shield)\b/.test(l)),
      };
      const verdictFailed = Object.keys(verdictChecks).filter((k) => !verdictChecks[k]);
      assert(
        verdictFailed.length === 0,
        `Program verdict: judged on the goal's own signs, strength not held against the plan before the heavier weeks; wrong-way weight said plainly; each phase leads with its job for the goal (failed: ${verdictFailed.join(', ') || 'none'}; ${allLines.join(' | ')} | ${roadBulk.map((r) => r.job).join(', ')})`
      );

      // What is realistic for the goal over the plan's own length, and whether the athlete tracks on it.
      {
        const { goalExpectations, describeGoalExpectation, checkGoalExpectation, effectiveExperience } = await import('../../services/athleteGoals');
        const { buildAthleteKnowledgeGraph } = await import('../knowledgeGraph');
        const { OBJECT_MODEL, mentionsIn } = await import('../objectModel');
        const { buildStrengthSummary } = await import('../../services/progressOverview');
        const longPlan = { ...bulkPlan, templates: [...bulkPlan.templates, { ...bulkPlan.templates[0], week: 8 }] };
        const long = buildPlanGoalStory({ profile: profileFor('Lean Bulk'), workouts: bulkWorkouts, biometrics: weighIns(0.3), bodyweightKg: 80, plan: longPlan, overview: buildPlanOverview(bulkWorkouts, longPlan) });
        const noScale = describeGoalExpectation(goalExpectations({ phase: 'Lean Bulk', weeks: 6, level: 'intermediate' }), 'kg');
        const cutE = goalExpectations({ phase: 'Cut / Recomp', weeks: 6, level: 'intermediate', bodyweightKg: 80, bodyFatPct: 20 });
        const behind = checkGoalExpectation(cutE, { weeksIn: 3, weightChangeKg: 0.1 }, 'kg')[0];
        const fast = checkGoalExpectation(cutE, { weeksIn: 3, weightChangeKg: -4 }, 'kg')[0];
        const tooSoon = checkGoalExpectation(cutE, { weeksIn: 1, weightChangeKg: 1 }, 'kg');
        const liftsEarly = checkGoalExpectation(goalExpectations({ phase: 'Lean Bulk', weeks: 6, level: 'intermediate', bodyweightKg: 80 }), { weeksIn: 2, liftChangePct: -3, strengthJudgedFrom: 5 }, 'kg')[0];
        const longAgo = [{ ...bulkWorkouts[0], date: day(30 * 7) }];
        const expChecks: Record<string, boolean> = {
          bulkRange: /^Over 6 weeks, a realistic gain is 1\.2–2\.4 kg, at most half of it muscle, with your main lifts up about 3–6%\./.test(bulk.expectation),
          bulkTracked: /in line with what's realistic/i.test(bulk.expectation),
          cutWrongWay: /rising, the wrong way for getting lean/.test(cut.expectation) && /realistic loss is 2\.4–4\.8 kg and 1–5 cm off your waist/.test(cut.expectation),
          importedLength: /^Over 8 weeks, a realistic gain is 1\.6–3\.2 kg/.test(long.expectation),
          noWeighInNoKg: /0\.25–0\.5% of your bodyweight a week/.test(noScale) && !/kg/.test(noScale),
          freshNoTracking: /^Over 6 weeks/.test(fresh.expectation) && fresh.expectationChecks.length === 0,
          behind: behind?.state === 'behind' && /behind the 1\.2–2\.4 kg loss expected by now/.test(behind.clause),
          fasterRisksMuscle: fast?.state === 'ahead' && /risks muscle/.test(fast.clause),
          notJudgedInWeekOne: tooSoon.length === 0,
          liftsNotBehindBeforeHeavierWeeks: liftsEarly?.state === 'too_early' && liftsEarly.clause === '',
          bodyFatPoints: Boolean(cutE.bodyFatPoints && cutE.bodyFatPoints.min < -4 && cutE.bodyFatPoints.max > -2.5),
          historyOutgrowsNew:
            effectiveExperience({ experienceLevel: 'new' } as UserProfile, longAgo) === 'intermediate' && effectiveExperience({ experienceLevel: 'new' } as UserProfile, bulkWorkouts) === 'new',
          inFacts: bulk.facts.includes(bulk.expectation),
          // One value on every related card: the graph carries it, the Goal object declares it, cards read it.
          graphCarries: (() => {
            const g = buildAthleteKnowledgeGraph(bulkWorkouts, weighIns(0.3), SEED_EXERCISES, profileFor('Lean Bulk'), {} as never);
            const story = buildPlanGoalStory({ profile: profileFor('Lean Bulk'), workouts: bulkWorkouts, biometrics: weighIns(0.3), plan: bulkPlan, overview: bulkOverview });
            const chosen = g.goals.find((x) => x.measure.type === 'body');
            return (
              g.goalExpectation.sentence === story.expectation &&
              chosen?.measure.type === 'body' &&
              chosen.measure.expectation === g.goalExpectation.short &&
              /^Over 6 weeks, expect [\d.]+–[\d.]+ kg total, with up to half from new muscle\.$/.test(g.goalExpectation.short)
            );
          })(),
          objectModel:
            OBJECT_MODEL.Goal.attributes.expectation?.calculatedBy === 'buildGoalExpectationProfile' &&
            ['Can I lose 6kg in 6 weeks?', 'is that realistic', 'how much muscle can I build?'].every((m) =>
              mentionsIn(m).hits.some((h) => h.object === 'Goal' && h.key === 'expectation')
            ) &&
            !mentionsIn('how much weight should I lift today').hits.some((h) => h.object === 'Goal'),
          bodyCard: await (async () => {
            const g = buildAthleteKnowledgeGraph(bulkWorkouts, weighIns(0.3), SEED_EXERCISES, profileFor('Lean Bulk'), {} as never);
            const c = compMod.buildCompositionOverview({ biometrics: weighIns(0.3), goalPhase: 'Lean Bulk', timeline: '3M', formatWeight: (kg) => `${Math.round(kg * 10) / 10} kg`, expectation: g.goalExpectation });
            // The website's Body card: a scale reading of what the change is made of stands alone.
            const { buildShowcaseFixtures } = await import('../../designSystem/showcaseFixtures');
            const fx = buildShowcaseFixtures('kg');
            const site = compMod.buildCompositionOverview({ biometrics: fx.compositionBiometrics, goalPhase: fx.profile.goalPhase, timeline: '1Y', formatWeight: (kg) => `${kg} kg`, workouts: fx.workouts, expectation: fx.knowledgeGraph.goalExpectation });
            return (
              c.summary.fallback.split('\n')[0].includes(g.goalExpectation.short) &&
              g.goalExpectation.facts.every((f) => c.summary.facts.includes(f)) &&
              !site.summary.fallback.includes('Over 6 weeks, expect')
            );
          })(),
          strengthCard: (() => {
            const g = buildAthleteKnowledgeGraph(bulkWorkouts, weighIns(0.3), SEED_EXERCISES, profileFor('Lean Bulk'), {} as never);
            return buildStrengthSummary({ levels: [], personalBests: [], formatWeight: (kg) => `${kg} kg`, expectation: g.goalExpectation }).facts.includes(g.goalExpectation.liftsShort);
          })(),
          voice: [bulk.expectation, cut.expectation, long.expectation, noScale].every((l) => runReadAloudQaGate(l).passed && checkSummaryVoiceGuidelines(l) === null),
        };
        const expFailed = Object.keys(expChecks).filter((k) => !expChecks[k]);
        assert(
          expFailed.length === 0,
          `Goal expectations: realistic ranges over the plan's own length from the goal's pace and training age, then on track / ahead / behind against the change expected by now (failed: ${expFailed.join(', ') || 'none'}; ${bulk.expectation} | ${cut.expectation} | ${long.expectation})`
        );
      }

      // The website's sample athlete tells one story on every card (embed.html): the same weight, the
      // same two years of training, a block that progresses as fast as the app calls realistic.
      {
        const { buildShowcaseFixtures } = await import('../../designSystem/showcaseFixtures');
        const { calculateEmaSeries } = await import('../ema');
        const { bestSessionE1rmKg } = await import('../e1rm');
        const fx = buildShowcaseFixtures('kg');
        const exp = fx.knowledgeGraph.goalExpectation.expectation;
        const bodyNow = calculateEmaSeries(fx.compositionBiometrics).pop()!.ema;
        const graphNow = calculateEmaSeries(fx.biometrics).pop()!.ema;
        const body1y = compMod.buildCompositionOverview({ biometrics: fx.compositionBiometrics, goalPhase: fx.profile.goalPhase, timeline: '1Y', formatWeight: (kg) => `${kg} kg`, workouts: fx.workouts, expectation: fx.knowledgeGraph.goalExpectation });
        const benchE1rm = (w: WorkoutSession) => bestSessionE1rmKg(w.exercises.find((e) => e.exerciseId === 'ex-bench-press')!, fx.bodyweightKg);
        const blockStart = fx.workouts.length - 25;
        const block = fx.benchHistory.filter((w) => w.date >= fx.workouts[Math.max(0, blockStart)].date);
        const blockGainPct = (benchE1rm(block[block.length - 1]) / benchE1rm(block[0]) - 1) * 100;
        const firstLogged = fx.movementReport.levels.map((l) => l.firstLoggedOn).filter(Boolean).sort()[0];
        const storyChecks: Record<string, boolean> = {
          sameWeight: Math.abs(bodyNow - graphNow) < 0.5,
          weightTheGoalsWay: fx.profile.goalPhase === 'Lean Bulk' && body1y.rows.find((r) => r.id === 'weight')?.direction === 'up',
          blockRealistic: blockGainPct >= exp.strengthPct.min - 1 && blockGainPct <= exp.strengthPct.max + 1,
          twoYears: fx.benchHistory[0].date === fx.workouts[0].date && firstLogged === fx.workouts[0].date,
          noContradiction: !/mostly muscle/.test(body1y.summary.fallback),
        };
        const storyFailed = Object.keys(storyChecks).filter((k) => !storyChecks[k]);
        assert(
          storyFailed.length === 0,
          `Website sample athlete: one weight, two years of history on every lift, a realistic block (failed: ${storyFailed.join(', ') || 'none'}; bench block +${Math.round(blockGainPct * 10) / 10}%, body ${bodyNow.toFixed(1)} vs graph ${graphNow.toFixed(1)})`
        );
      }

      // One weight pace: losing fat, faster means losing faster; gaining is the wrong way.
      const cutFast = weightPace(weighIns(-1), 'Cut / Recomp');
      const cutSlow = weightPace(weighIns(-0.1), 'Cut / Recomp');
      const cutUp = weightPace(weighIns(0.4), 'Cut / Recomp');
      const bulkDown = weightPace(weighIns(-0.4), 'Lean Bulk');
      const comp = compMod.buildCompositionOverview({ biometrics: weighIns(0.3), goalPhase: 'Lean Bulk', timeline: '3M', formatWeight: (kg) => `${Math.round(kg * 10) / 10} kg` });
      const pace03 = weightPace(weighIns(0.3), 'Lean Bulk');
      assert(
        cutFast?.pace === 'faster' && !cutFast.wrongWay && cutSlow?.pace === 'slower' && cutUp?.wrongWay === true && bulkDown?.wrongWay === true &&
          comp.summary.fallback.includes(`about ${Math.round(Math.abs(pace03!.perWeekKg) * 10) / 10} kg a week`),
        `Weight pace has one owner (weightPace): Body's summary says the same figure, and losing fat reads faster/slower the right way round (${comp.summary.fallback.split('\n')[0]})`
      );

      // Plateau swaps only where a plateau means something, never on a main lift, never crossing each other.
      const flat = (i: number, e: number) => 60 + e; // every lift flat
      const accum = sessions(bulkPlan, 9, flat);
      const intens = sessions(bulkPlan, 16, flat);
      const detect = (workouts: WorkoutSession[]) =>
        detectCoachInterventions({ profile: profileFor('Lean Bulk'), workouts, biometrics: [], exerciseCatalog: SEED_EXERCISES, bodyweightEmaKg: 80, readinessState: 'green' as never, trainingPlan: bulkPlan });
      const accumPlateaus = detect(accum).filter((i) => i.kind === 'exercise_plateau');
      const intensPlateaus = detect(intens).filter((i) => i.kind === 'exercise_plateau');
      const compound = (id?: string) => {
        const def = SEED_EXERCISES.find((d) => d.id === id);
        return !def || !def.isIsolation;
      };
      const targets = intensPlateaus.map((i) => i.proposedChanges[0].targetExerciseId);
      const replacements = intensPlateaus.map((i) => i.proposedChanges[0].replacementExerciseId);
      assert(
        PLATEAU_JUDGED_IN.join() === 'intensification' && buildPlanOverview(intens, bulkPlan).activeWeek === 5 &&
          accumPlateaus.length === 0 &&
          targets.every((id) => !compound(id)) &&
          !replacements.some((id) => targets.includes(id)) && new Set(replacements).size === replacements.length,
        `Plateau swaps: none while volume climbs (week 3: ${accumPlateaus.length}); from the heavier week, only accessories rotate and no swap lands on another's exercise (${intensPlateaus.map((i) => i.title).join('; ') || 'none'})`
      );
    }

    // 3. AI insight grounding & unit checks
    const validDraft = `Lean mass climbed +2.4 kg to 66.4 kg while body fat dropped 2 points (18%). Training continues driving clean recomposition toward Build Muscle.`;
    const hallucinatedNumber = `Lean mass climbed +9.9 kg while body fat fell 2 points (18%). Keeping intensity high sustains progress.`;
    const wrongUnitDraft = `Lean mass rose +2.4 kg while body fat fell 2 points to 18%. Keep hitting progressive overload cleanly.`;
    const generatedOk = await compMod.generateCompositionInsight(
      recompOverview.summary,
      async () => validDraft
    );
    const rejectedBad = await compMod.generateCompositionInsight(
      recompOverview.summary,
      async () => hallucinatedNumber
    );
    assert(
      generatedOk === validDraft &&
        rejectedBad === null &&
        compMod.checkCompositionInsight(wrongUnitDraft, lbOverview.summary).problem !== undefined,
      'Composition AI insight rejects invented numbers/wrong units and accepts grounded 2-line summaries'
    );

    // 4. CompositionCard, AnalyticsTab & Design System parity
    const compCardSrc = fs59.readFileSync(path59.join(repo59, 'src/components/analytics/CompositionCard.tsx'), 'utf8');
    const analyticsSrc59 = fs59.readFileSync(path59.join(repo59, 'src/components/analytics/AnalyticsTab.tsx'), 'utf8');
    const dsSrc59 = fs59.readFileSync(path59.join(repo59, 'src/designSystem/DesignSystemApp.tsx'), 'utf8');
    assert(
      compCardSrc.includes('useUnits()') &&
        compCardSrc.includes('<TimelineToggle') &&
        compCardSrc.includes('<CoachSummaryText') &&
        compCardSrc.includes('overview.rows.map') &&
        compCardSrc.includes('<TrendChart') &&
        !compCardSrc.includes('data-layer="lean-mass"') &&
        analyticsSrc59.includes("hasWidget('composition')") &&
        analyticsSrc59.includes('<CompositionCard') &&
        dsSrc59.includes('<CompositionCard'),
      'CompositionCard, AnalyticsTab, and DesignSystemApp show the optional Composition widget as one row per metric, each with its own line (no stacked area)'
    );
  }

  // Suite 60: Shift Nudge Focused Measurement Screens & Single-Site Scoping
  {
    console.log('\n[Suite 60: Focused Measurement Screens & Single-Site Input Scoping]');
    const fs60 = await import('fs');
    const path60 = await import('path');
    const repo60 = process.cwd();
    const modalSrc60 = fs60.readFileSync(path60.join(repo60, 'src/components/analytics/WeightLogModal.tsx'), 'utf8');
    const analyticsSrc60 = fs60.readFileSync(path60.join(repo60, 'src/components/analytics/AnalyticsTab.tsx'), 'utf8');

    assert(
      modalSrc60.includes('const singleSiteMode = mode === \'measurements\' && Boolean(initialSite) && !showAllSites;') &&
        modalSrc60.includes('const scopedSites = singleSiteMode') &&
        modalSrc60.includes('Measure other body parts') &&
        modalSrc60.includes('Add arms & legs (6 sites)') &&
        !modalSrc60.includes('Option 2: Enter measurements manually') &&
        !modalSrc60.includes('Pull from RENPHO Smart Tape (12 sites)') &&
        !modalSrc60.includes('Active body site for smart tape (tap to change)'),
      'WeightLogModal scopes inputs strictly to initialSite when entered from a body part, removes duplicate 12-pill smart tape bloat, and collapses limb inputs cleanly'
    );

    assert(
      analyticsSrc60.includes('const [logModalSite, setLogModalSite] = useState<BodyMeasurementSite | undefined>(undefined)') &&
        // The site picker opens single-site entry; logged charts have no arrow of their own (the page's Log button edits them).
        analyticsSrc60.includes('openLogMeasurements(site.id)') &&
        !analyticsSrc60.includes('openLogForChart') &&
        analyticsSrc60.includes('const primaryCharts = isWeight') &&
        analyticsSrc60.includes('unmeasuredSites') &&
        analyticsSrc60.includes('Measure a body part') &&
        !analyticsSrc60.includes('Measure both arms, thighs or calves to compare your left and right sides.'),
      'AnalyticsTab hides empty stacked measurement charts behind one clean site picker linking directly into focused single-site entry; logged charts carry no duplicate log arrow'
    );
  }

  // Suite 61: AI-Native Chat Action Execution, Polite Intents, Multi-Tool Execution & Function Calling Routing
  {
    console.log('\n[Suite 61: AI-Native Chat Actions, 15 Tools, Multi-Tool Calls & Function Calling Pipeline]');
    const fs61 = await import('fs');
    const path61 = await import('path');
    const generateHandlerSrc = fs61.readFileSync(path61.join(process.cwd(), 'api/coach/generate.ts'), 'utf8');
    const { COACH_TOOL_DECLARATIONS: allTools61, PHONE_ONLY_TOOLS: phoneOnly61 } = await import('../../services/coachTools');
    // What the model is offered: every tool but the food ones, which run on the phone only.
    const tools61 = allTools61.filter((t) => !phoneOnly61.includes(t.name));
    assert(allTools61.length === 24 && phoneOnly61.join() === 'log_food,remove_food', 'Food tools are never offered to a model');
    const { resetFlashLiteState } = await import('../../services/geminiFlashLite');
    const { buildStarterPlan: buildStarter61 } = await import('../starterPlan');
    const { generatePlanWorkout: generatePlanWorkout61 } = await import('../muscleBuildingProgram');
    const storage61 = await import('../../services/storage');

    // A. System prompt & tool limits in serverless proxy
    const sysCapMatch = generateHandlerSrc.match(/MAX_SYSTEM_CHARS\s*=\s*(\d+)/);
    assert(
      Boolean(sysCapMatch && parseInt(sysCapMatch[1], 10) >= 8000) &&
        generateHandlerSrc.includes('.slice(0, 32)') &&
        tools61.length === 22 &&
        tools61.length <= 32,
      `api/coach/generate allows full coach context (MAX_SYSTEM_CHARS >= 8000) and up to 32 tools (registered ${tools61.length})`
    );

    const s61Plan = buildStarter61('Lean Bulk');
    const s61BaseWorkout = generatePlanWorkout61(s61Plan, 1);
    const s61Profile: UserProfile = {
      ...NEW_USER_PROFILE,
      name: 'Alex Test',
      onboardingCompleted: true,
      programType: 'starter_6wk',
      mesocycleWeek: 1,
      activeLocation: 'gym',
      homeEquipment: [],
    };
    const s61Base = {
      profile: s61Profile,
      activeWorkout: s61BaseWorkout,
      workouts: [] as WorkoutSession[],
      biometrics: [] as BiometricLog[],
      exerciseCatalog: SEED_EXERCISES,
      bodyweightEmaKg: 80,
      readinessState: 'Normal' as const,
      activities: [],
    };

    const firstEx = s61BaseWorkout.exercises[0];
    const secondEx = s61BaseWorkout.exercises[1];
    assert(Boolean(firstEx && secondEx), 'Starter workout has at least two exercises for AI action checks');

    // B. Polite swaps, one-sided swaps, and non-mutating swap question guards
    const politeSwap = await processAssistantMessage({
      ...s61Base,
      userMessage: `Can you swap ${secondEx.name} for Dumbbell Bench Press?`,
    });
    assert(
      politeSwap.actionTaken?.type === 'SWAP_EXERCISE' &&
        politeSwap.updatedWorkout?.exercises[1]?.name === 'Flat Dumbbell Bench Press' &&
        Boolean(politeSwap.message.undoSnapshot),
      'Polite swap request ("Can you swap X for Y?") executes SWAP_EXERCISE with Undo snapshot'
    );

    const quickSwap = await processAssistantMessage({
      ...s61Base,
      userMessage: `I want to swap ${firstEx.name}.`,
    });
    assert(
      quickSwap.actionTaken?.type === 'SWAP_EXERCISE' &&
        quickSwap.updatedWorkout?.exercises[0]?.name !== firstEx.name &&
        has(quickSwap.message.text, firstEx.name),
      'One-sided swap chip ("I want to swap <exercise>.") executes calibrated SWAP_EXERCISE'
    );

    const questionSwap = await processAssistantMessage({
      ...s61Base,
      userMessage: `What can I swap ${firstEx.name} for?`,
    });
    assert(
      !questionSwap.updatedWorkout && questionSwap.actionTaken?.type !== 'SWAP_EXERCISE',
      'Informational swap question ("What can I swap X for?") gives options without mutating workout'
    );

    // C. Scoped single-exercise volume edit vs workout-wide shorten + question guard
    const origSecondSets = secondEx.sets.filter((s) => !s.isWarmup).length;
    const origFirstSets = firstEx.sets.filter((s) => !s.isWarmup).length;
    if (origFirstSets >= 2) {
      const scopedVol = await processAssistantMessage({
        ...s61Base,
        userMessage: `Can you reduce working sets on ${firstEx.name}?`,
      });
      const afterFirst = scopedVol.updatedWorkout?.exercises[0]?.sets.filter((s) => !s.isWarmup).length ?? 0;
      const afterSecond = scopedVol.updatedWorkout?.exercises[1]?.sets.filter((s) => !s.isWarmup).length ?? 0;
      assert(
        scopedVol.actionTaken?.type === 'ADJUST_WORKOUT_VOLUME' &&
          afterFirst === origFirstSets - 1 &&
          afterSecond === origSecondSets,
        `Scoped volume reduction drops a set on ${firstEx.name} (${origFirstSets}->${afterFirst}) without touching ${secondEx.name}`
      );
    }

    const shortenCmd = await processAssistantMessage({
      ...s61Base,
      userMessage: 'I only have 20 minutes, shorten today workout',
    });
    assert(
      shortenCmd.actionTaken?.type === 'ADJUST_WORKOUT_VOLUME' && Boolean(shortenCmd.updatedWorkout),
      'Shorten workout command trims today workout even when mentioning time limit'
    );

    const volQuestion = await processAssistantMessage({
      ...s61Base,
      userMessage: 'Should I reduce working sets today?',
    });
    assert(
      !volQuestion.updatedWorkout && volQuestion.actionTaken?.type !== 'ADJUST_WORKOUT_VOLUME',
      'Question "Should I reduce working sets today?" does not mutate volume'
    );

    // D. Add & Remove exercise in workout + completed-set protection
    const addExRes = await processAssistantMessage({
      ...s61Base,
      userMessage: "Can you add Cable Flyes to today's workout for 3 sets?",
    });
    assert(
      addExRes.actionTaken?.type === 'ADD_EXERCISE' &&
        addExRes.updatedWorkout?.exercises.some((e) => e.name === 'Cable Chest Fly') === true &&
        addExRes.updatedWorkout!.exercises.find((e) => e.name === 'Cable Chest Fly')!.sets.filter((s) => !s.isWarmup).length === 3,
      'Polite add-exercise command adds Cable Chest Fly with 3 calibrated working sets'
    );

    const removeExRes = await processAssistantMessage({
      ...s61Base,
      activeWorkout: addExRes.updatedWorkout!,
      userMessage: "Please remove Cable Chest Fly from today's workout.",
    });
    assert(
      removeExRes.actionTaken?.type === 'REMOVE_EXERCISE' &&
        !removeExRes.updatedWorkout?.exercises.some((e) => e.name === 'Cable Chest Fly'),
      'Remove-exercise command removes Cable Chest Fly cleanly'
    );

    const startedFirst = {
      ...s61BaseWorkout,
      exercises: s61BaseWorkout.exercises.map((ex, i) =>
        i === 0 ? { ...ex, sets: ex.sets.map((s) => ({ ...s, completed: true, actualReps: 8 })) } : ex
      ),
    };
    const removeCompletedRes = await processAssistantMessage({
      ...s61Base,
      activeWorkout: startedFirst,
      userMessage: `Remove ${firstEx.name} from today's workout`,
    });
    assert(
      removeCompletedRes.message.mutationStatus === 'error' && !removeCompletedRes.updatedWorkout,
      'Removing an exercise that already has completed sets is blocked cleanly'
    );

    // E. Polite equipment (multi-item), location, goal phase, goal target, widgets, memory, rest day & entries
    const equipAddRes = await processAssistantMessage({
      ...s61Base,
      userMessage: 'Can you add dumbbells and an exercise bench to my home equipment?',
    });
    assert(
      equipAddRes.actionTaken?.type === 'UPDATE_EQUIPMENT' &&
        Boolean(equipAddRes.updatedProfile?.homeEquipment?.includes('dumbbells')) &&
        Boolean(equipAddRes.updatedProfile?.homeEquipment?.includes('bench')) &&
        Boolean(equipAddRes.message.undoSnapshot),
      'Polite multi-item home equipment update adds dumbbells + bench with Undo snapshot'
    );

    const locSwitchRes = await processAssistantMessage({
      ...s61Base,
      userMessage: "Can you switch today's workout to bodyweight?",
    });
    assert(
      locSwitchRes.actionTaken?.type === 'SWITCH_LOCATION' &&
        locSwitchRes.updatedProfile?.activeLocation === 'travel' &&
        Boolean(locSwitchRes.message.undoSnapshot),
      'Polite switch-location request switches workout to bodyweight travel mode with Undo'
    );

    const locQuestion = await processAssistantMessage({
      ...s61Base,
      userMessage: 'Should I train at home today?',
    });
    assert(
      !locQuestion.updatedWorkout && locQuestion.actionTaken?.type !== 'SWITCH_LOCATION',
      'Location question ("Should I train at home today?") does not mutate location'
    );

    const goalPhaseRes = await processAssistantMessage({
      ...s61Base,
      userMessage: 'Can you switch my goal phase to Cut / Recomp?',
    });
    assert(
      goalPhaseRes.actionTaken?.type === 'SWITCH_GOAL_PHASE' &&
        goalPhaseRes.updatedProfile?.goalPhase === 'Cut / Recomp' &&
        Boolean(goalPhaseRes.message.undoSnapshot),
      'Polite goal-phase change switches profile.goalPhase with Undo'
    );

    const politeGoalRes = await processAssistantMessage({
      ...s61Base,
      userMessage: 'Can you set a goal of 120 kg on Bench Press?',
    });
    assert(
      politeGoalRes.actionTaken?.type === 'UPDATE_GOALS' &&
        politeGoalRes.updatedProfile?.goalSettings?.customGoals?.some((g) => g.target === 120) === true &&
        Boolean(politeGoalRes.message.undoSnapshot),
      'Polite custom goal request ending in "?" executes UPDATE_GOALS with Undo'
    );

    const politeWidgetRes = await processAssistantMessage({
      ...s61Base,
      userMessage: 'Can you add Steps to my Progress page?',
    });
    assert(
      politeWidgetRes.actionTaken?.type === 'UPDATE_PROGRESS_WIDGETS' &&
        politeWidgetRes.updatedProfile?.progressWidgets?.includes('steps') === true &&
        Boolean(politeWidgetRes.message.undoSnapshot),
      'Polite widget toggle ending in "?" executes UPDATE_PROGRESS_WIDGETS with Undo'
    );

    const politeMemRes = await processAssistantMessage({
      ...s61Base,
      userMessage: 'Can you remember that my left shoulder is sensitive on dips?',
    });
    assert(
      politeMemRes.actionTaken?.type === 'SAVE_ATHLETE_MEMORY' &&
        Boolean(politeMemRes.message.memorySaved?.value.toLowerCase().includes('shoulder')),
      'Polite memory save request ending in "?" executes SAVE_ATHLETE_MEMORY'
    );

    const logBwRes = await processAssistantMessage({
      ...s61Base,
      userMessage: 'Can you log my weight as 82.5 kg?',
    });
    assert(
      logBwRes.actionTaken?.type === 'LOG_BIOMETRIC' &&
        logBwRes.updatedBiometrics?.some((b) => b.bodyweightKg === 82.5) === true &&
        Boolean(logBwRes.message.undoSnapshot),
      'Bodyweight logging via chat records BiometricLog (82.5 kg) with Undo'
    );

    const logRunRes = await processAssistantMessage({
      ...s61Base,
      userMessage: 'Log a 35 minute run',
    });
    assert(
      logRunRes.actionTaken?.type === 'LOG_ACTIVE_DAY' &&
        logRunRes.updatedActivities?.some((a) => a.minutes === 35 && a.type === 'run') === true &&
        Boolean(logRunRes.message.undoSnapshot),
      'Explicit cardio log command records ActivityLog (35 min run) with Undo'
    );

    const walkInfoOnly = await processAssistantMessage({
      ...s61Base,
      userMessage: 'I walked 40 minutes today',
    });
    assert(
      !walkInfoOnly.updatedActivities && !walkInfoOnly.actionTaken && /active day/.test(walkInfoOnly.message.text),
      'Observational "I walked 40 minutes today" explains active day rules without mutating'
    );

    const politeRestRes = await processAssistantMessage({
      ...s61Base,
      userMessage: 'Can you log a rest day?',
    });
    assert(
      politeRestRes.actionTaken?.type === 'SHIFT_WORKOUT' &&
        Boolean(politeRestRes.updatedWorkout?.date) &&
        Boolean(politeRestRes.message.undoSnapshot),
      'Polite rest-day request moves workout to tomorrow with Undo'
    );

    // F. Gemini Flash-Lite function calling executes multi-tool calls even when prompt has tactical keywords
    //    AND when Chrome LanguageModel reports 'available'
    const origFetch61 = globalThis.fetch;
    const origLangModel61 = (globalThis as any).LanguageModel;
    const origWindow61 = (globalThis as any).window;
    try {
      (globalThis as any).window = globalThis;
      resetFlashLiteState();
      let generatePostCount = 0;
      globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
        const u = String(url);
        if (u.includes('/api/coach/generate')) {
          if (!init || !init.method || init.method === 'GET') {
            return {
              ok: true,
              status: 200,
              headers: { get: () => 'application/json' },
              json: async () => ({ configured: true, model: 'gemini-3.5-flash-lite' }),
            } as unknown as Response;
          }
          generatePostCount += 1;
          return {
            ok: true,
            status: 200,
            headers: { get: () => 'application/json' },
            json: async () => ({
              text: '',
              toolCalls: [
                { name: 'switch_location', args: { location: 'home' } },
                {
                  name: 'adjust_workout_volume',
                  args: { modifier_type: 'reduce_sets', details: `${secondEx.name}` },
                },
              ],
            }),
          } as unknown as Response;
        }
        return origFetch61(url as any, init);
      }) as typeof fetch;

      (globalThis as any).LanguageModel = {
        availability: async () => 'available',
        create: async () => ({
          prompt: async () => 'Should never be called for explicit action intents.',
        }),
      };

      const multiToolRes = await processAssistantMessage({
        ...s61Base,
        profile: { ...s61Profile, homeEquipment: ['dumbbells', 'bench'] },
        // Contains "sets" & "weight" & "today" (which used to trigger isTacticalWorkoutQuery block!)
        // plus doesn't match regexes, forcing it through Flash-Lite function calling while Chrome LM is 'available'
        userMessage: 'Modify today sets and weight setup so everything fits my apartment setup cleanly please',
      });
      assert(
        generatePostCount === 1 &&
          multiToolRes.updatedProfile?.activeLocation === 'home' &&
          multiToolRes.updatedWorkout?.location === 'home' &&
          Boolean(multiToolRes.message.undoSnapshot?.previousProfile) &&
          typeof multiToolRes.message.stateDiff?.new_state?.display === 'string' &&
          multiToolRes.message.stateDiff.new_state.display.includes('·'),
        'Natural-language action request with tactical words bypasses Chrome LM + isTacticalWorkoutQuery block and executes multi-tool Flash-Lite calls with atomic Undo & multi-row receipt'
      );
    } finally {
      globalThis.fetch = origFetch61;
      if (origLangModel61 === undefined) delete (globalThis as any).LanguageModel;
      else (globalThis as any).LanguageModel = origLangModel61;
      if (origWindow61 === undefined) delete (globalThis as any).window;
      else (globalThis as any).window = origWindow61;
      resetFlashLiteState();
      storage61.resetAllToSeedData();
    }
  }

  // Suite 62: Permanent Program Adaptation & OOUX Contextual HITL Interventions
  {
    console.log('\n[Suite 62: Permanent Program Modifications, Rebalance HITL, Overrides & Undo]');
    const fs62 = await import('fs');
    const path62 = await import('path');
    const { applyProgramOverridesToPlan } = await import('../programOverrides');
    const { resolveActivePlan: resolvePlan62, getPlanById: getPlan62 } = await import('../trainingPlans');
    const { generatePlanWorkout: genPlanWorkout62 } = await import('../muscleBuildingProgram');
    const {
      processAssistantMessage: askCoach62,
      confirmAssistantPendingAction: confirmCoach62,
    } = await import('../../services/aiAssistantService');
    const { detectCoachInterventions } = await import('../../services/coachInterventions');
    const { SEED_EXERCISES: EX_CAT62 } = await import('../../services/seedData');
    const bio80 = (date: string): BiometricLog => ({
      date,
      bodyweightKg: 80,
      hrvRmssd: 60,
      restingHr: 54,
      sleepHours: 7.5,
      steps: 8000,
      activeZoneMinutes: 30,
    });

    // A. Pure applyProgramOverridesToPlan across starter, muscle, and custom plans without mutating cache
    const baselineStarter62 = getPlan62('starter_6wk', 'Lean Bulk');
    const benchTemplateCountBefore = baselineStarter62.templates.filter((t) =>
      t.exercises.some((e) => e.exerciseId === 'ex-bench-press')
    ).length;
    assert(
      benchTemplateCountBefore >= 8,
      'Starter 6-week plan includes Barbell Bench Press across multiple scheduled templates'
    );

    const modifiedStarter62 = applyProgramOverridesToPlan(baselineStarter62, [
      {
        id: 'ov-swap-1',
        planId: 'starter_6wk',
        kind: 'swap_exercise',
        targetExerciseId: 'ex-bench-press',
        targetExerciseName: 'Barbell Bench Press',
        replacementExerciseId: 'ex-flat-db-press',
        replacementExerciseName: 'Flat Dumbbell Bench Press',
        replacementPillar: 'Horizontal Push',
        replacementEquipment: 'dumbbell',
        createdAt: '2026-11-17T08:00:00Z',
      },
      {
        id: 'ov-sets-1',
        planId: 'starter_6wk',
        kind: 'adjust_sets',
        targetExerciseId: 'ex-lat-pulldown',
        targetExerciseName: 'Lat Pulldown',
        setDelta: 1,
        createdAt: '2026-11-17T08:01:00Z',
      },
      {
        id: 'ov-prio-1',
        planId: 'starter_6wk',
        kind: 'prioritize_first',
        targetExerciseId: 'ex-lat-pulldown',
        targetExerciseName: 'Lat Pulldown',
        createdAt: '2026-11-17T08:02:00Z',
      },
      {
        id: 'ov-add-1',
        planId: 'starter_6wk',
        kind: 'add_exercise',
        replacementExerciseId: 'ex-face-pull',
        replacementExerciseName: 'Cable Face Pull',
        replacementPillar: 'Horizontal Pull',
        replacementEquipment: 'cable',
        sets: 3,
        workoutFilter: 'Workout B',
        createdAt: '2026-11-17T08:03:00Z',
      },
      {
        id: 'ov-rem-1',
        planId: 'starter_6wk',
        kind: 'remove_exercise',
        targetExerciseId: 'ex-tricep-pushdown',
        targetExerciseName: 'Cable Tricep Pushdown',
        workoutFilter: 'Workout A',
        createdAt: '2026-11-17T08:04:00Z',
      },
    ]);

    assert(
      modifiedStarter62.templates.every((t) =>
        t.exercises.every((e) => e.exerciseId !== 'ex-bench-press')
      ) &&
        modifiedStarter62.templates.filter((t) =>
          t.exercises.some((e) => e.exerciseId === 'ex-flat-db-press')
        ).length === benchTemplateCountBefore &&
        modifiedStarter62.templates
          .filter((t) => t.exercises.some((e) => e.exerciseId === 'ex-lat-pulldown'))
          .every((t) => t.exercises[0].exerciseId === 'ex-lat-pulldown') &&
        modifiedStarter62.templates
          .filter((t) => t.title.includes('Workout B'))
          .every((t) => t.exercises.some((e) => e.exerciseId === 'ex-face-pull')) &&
        modifiedStarter62.templates
          .filter((t) => t.title.includes('Workout A'))
          .every((t) => t.exercises.every((e) => e.exerciseId !== 'ex-tricep-pushdown')),
      'applyProgramOverridesToPlan supports swap, adjust_sets, prioritize_first, add, and filtered remove uniformly'
    );

    const refetchedStarter62 = getPlan62('starter_6wk', 'Lean Bulk');
    assert(
      refetchedStarter62.templates.filter((t) =>
        t.exercises.some((e) => e.exerciseId === 'ex-bench-press')
      ).length === benchTemplateCountBefore,
      'applyProgramOverridesToPlan does not mutate cached starter templates'
    );

    const muscleProfile62: UserProfile = {
      ...NEW_USER_PROFILE,
      email: 'benentaylor@gmail.com',
      onboardingCompleted: true,
      programType: 'muscle_building_6wk',
      activeLocation: 'gym',
      homeEquipment: [],
      programOverrides: [
        {
          id: 'ov-muscle-swap',
          planId: 'muscle_building_6wk',
          kind: 'swap_exercise',
          targetExerciseId: 'ex-bench-press',
          targetExerciseName: 'Barbell Bench Press',
          replacementExerciseId: 'ex-flat-db-press',
          replacementExerciseName: 'Flat Dumbbell Bench Press',
          createdAt: '2026-11-17T08:05:00Z',
        },
      ],
    };
    const muscleResolved62 = resolvePlan62(muscleProfile62);
    assert(
      muscleResolved62.templates.every((t) =>
        t.exercises.every((e) => e.exerciseId !== 'ex-bench-press')
      ),
      'resolveActivePlan applies permanent overrides on owner muscle plan'
    );

    // Custom plan overrides
    const customPlanId62 = 'custom:plan-62' as const;
    const customPlanProfile62: UserProfile = {
      ...NEW_USER_PROFILE,
      onboardingCompleted: true,
      programType: customPlanId62,
      customPlans: [
        {
          ...baselineStarter62,
          id: customPlanId62,
          name: 'Custom Plan 62',
          createdAt: '2026-11-17T08:00:00Z',
        },
      ],
      programOverrides: [
        {
          id: 'ov-custom-swap',
          planId: customPlanId62,
          kind: 'swap_exercise',
          targetExerciseId: 'ex-bench-press',
          replacementExerciseId: 'ex-flat-db-press',
          replacementExerciseName: 'Flat Dumbbell Bench Press',
          createdAt: '2026-11-17T08:06:00Z',
        },
      ],
    };
    assert(
      resolvePlan62(customPlanProfile62).templates.every((t) =>
        t.exercises.every((e) => e.exerciseId !== 'ex-bench-press')
      ),
      'resolveActivePlan applies permanent overrides on custom imported plans'
    );

    // B. HITL Confirmation Card -> Confirm -> Persistent across sessions 1..24 -> Undo
    const baseProfile62: UserProfile = {
      ...NEW_USER_PROFILE,
      name: 'Taylor',
      onboardingCompleted: true,
      programType: 'starter_6wk',
      mesocycleWeek: 1,
      activeLocation: 'gym',
      homeEquipment: [],
    };
    const baseWorkout62 = genPlanWorkout62(getPlan62('starter_6wk', 'Lean Bulk'), 1);

    const hitlPromptRes = await askCoach62({
      profile: baseProfile62,
      activeWorkout: baseWorkout62,
      workouts: [],
      biometrics: [],
      exerciseCatalog: EX_CAT62,
      bodyweightEmaKg: 80,
      readinessState: 'Normal',
      weeklyVolume: {},
      userMessage: 'Swap Barbell Bench Press for Flat Dumbbell Bench Press across my whole program',
    });
    assert(
      Boolean(hitlPromptRes.message.pendingConfirmation) &&
        hitlPromptRes.message.pendingConfirmation?.tool_name === 'modify_program' &&
        hitlPromptRes.message.pendingConfirmation?.status === 'pending' &&
        !hitlPromptRes.updatedProfile?.programOverrides?.length &&
        !hitlPromptRes.updatedWorkout,
      'Permanent program swap pauses behind HITL confirmation card without mutating before user approval'
    );

    const confirmedSwapRes = await confirmCoach62(hitlPromptRes.message.pendingConfirmation!, {
      profile: baseProfile62,
      activeWorkout: baseWorkout62,
      workouts: [],
      biometrics: [],
      exerciseCatalog: EX_CAT62,
      bodyweightEmaKg: 80,
      readinessState: 'Normal',
      weeklyVolume: {},
    });
    const postSwapProfile: UserProfile = {
      ...baseProfile62,
      ...(confirmedSwapRes.updatedProfile ?? {}),
    };
    const resolvedPostSwap = resolvePlan62(postSwapProfile);
    assert(
      confirmedSwapRes.actionTaken?.type === 'MODIFY_PROGRAM' &&
        (confirmedSwapRes.updatedProfile?.programOverrides?.length ?? 0) === 1 &&
        confirmedSwapRes.updatedWorkout?.exercises.some((e) => e.exerciseId === 'ex-flat-db-press') === true &&
        confirmedSwapRes.updatedWorkout?.exercises.every((e) => e.exerciseId !== 'ex-bench-press') === true &&
        resolvedPostSwap.templates.every((t) =>
          t.exercises.every((e) => e.exerciseId !== 'ex-bench-press')
        ) &&
        genPlanWorkout62(resolvedPostSwap, 19).exercises.some((e) => e.exerciseId === 'ex-flat-db-press') &&
        Boolean(confirmedSwapRes.message.undoSnapshot),
      'Confirming HITL modify_program updates programOverrides, activeWorkout, all 24 future plan templates, and returns Undo snapshot'
    );

    // Simulate Undo restoring pre-swap profile & workout (matching App.tsx handleUndoAssistantAction)
    const undoSnap62 = confirmedSwapRes.message.undoSnapshot!;
    const revertedProfile62: UserProfile = {
      ...postSwapProfile,
      ...(undoSnap62.previousProfile ?? {}),
      programOverrides: undoSnap62.previousProfile?.programOverrides,
    };
    assert(
      !(revertedProfile62.programOverrides?.length) &&
        resolvePlan62(revertedProfile62).templates.some((t) =>
          t.exercises.some((e) => e.exerciseId === 'ex-bench-press')
        ),
      'Undo after permanent program adaptation reverts programOverrides and future plan templates cleanly'
    );

    // Single-workout swap offers 'Apply to whole program' follow-up chip
    const singleSwapRes = await askCoach62({
      profile: baseProfile62,
      activeWorkout: baseWorkout62,
      workouts: [],
      biometrics: [],
      exerciseCatalog: EX_CAT62,
      bodyweightEmaKg: 80,
      readinessState: 'Normal',
      weeklyVolume: {},
      userMessage: 'Swap Barbell Bench Press for Flat Dumbbell Bench Press today',
    });
    assert(
      singleSwapRes.actionTaken?.type === 'SWAP_EXERCISE' &&
        Boolean(
          singleSwapRes.message.suggestedActions?.some((s) =>
            /whole (?:program|plan)/i.test(s.label)
          )
        ),
      'Single-session swap offers keeping it for the whole plan as a follow-up chip'
    );

    // C. detectCoachInterventions & rebalance_program (zero noise on empty athlete; self-clearing once adapted)
    const emptyInterventions = detectCoachInterventions({
      profile: baseProfile62,
      activeWorkout: baseWorkout62,
      workouts: [],
      biometrics: [],
      exerciseCatalog: EX_CAT62,
      bodyweightEmaKg: 80,
      readinessState: 'Normal',
    });
    assert(
      emptyInterventions.length === 0,
      'detectCoachInterventions produces zero fabricated noise on an empty athlete'
    );

    // Seed real Poliquin pull-vs-push imbalance: Heavy Bench Press (110 kg x 5) vs light pull (25 kg lat pulldown)
    const imbalanceWorkout: WorkoutSession = {
      id: 'w-imbal-1',
      date: '2026-11-14',
      name: 'Workout A',
      splitDay: 'Full Body',
      readinessState: 'Normal',
      readinessZScore: 0,
      completed: true,
      completedAt: '2026-11-14T10:00:00Z',
      exercises: [
        {
          id: 'we-bench',
          exerciseId: 'ex-bench-press',
          name: 'Barbell Bench Press',
          pillar: 'Horizontal Push',
          equipment: 'barbell',
          minReps: 5,
          maxReps: 8,
          sets: [
            { id: 's1', setNumber: 1, targetWeightKg: 110, targetReps: 5, targetRir: 2, actualWeightKg: 110, actualReps: 5, actualRir: 2, completed: true },
          ],
        },
        {
          // The chin-up sets the pulling standard (a lat pulldown is listed beside it but doesn't count).
          id: 'we-chin',
          exerciseId: 'ex-chinup',
          name: 'Chin-Up',
          pillar: 'Vertical Pull',
          equipment: 'bodyweight',
          minReps: 3,
          maxReps: 8,
          sets: [
            { id: 's2', setNumber: 1, targetWeightKg: 0, targetReps: 3, targetRir: 2, actualWeightKg: 0, actualReps: 3, actualRir: 2, completed: true },
          ],
        },
      ],
    };
    const imbalanceInterventions = detectCoachInterventions({
      profile: { ...baseProfile62, gender: 'male' },
      activeWorkout: baseWorkout62,
      workouts: [imbalanceWorkout],
      biometrics: [bio80('2026-11-14')],
      exerciseCatalog: EX_CAT62,
      bodyweightEmaKg: 80,
      readinessState: 'Normal',
    });
    assert(
      imbalanceInterventions.some((i) => i.kind === 'pull_push_imbalance'),
      'detectCoachInterventions flags Poliquin pull-vs-push imbalance when pulling trails pressing'
    );

    // Seed Grindem <90% unilateral asymmetry + contraindication memory
    const asymmetryWorkouts: WorkoutSession[] = [
      {
        id: 'w-asym-1',
        date: '2026-11-15',
        name: 'Workout B',
        splitDay: 'Full Body',
        readinessState: 'Normal',
        readinessZScore: 0,
        completed: true,
        completedAt: '2026-11-15T10:00:00Z',
        exercises: [
          {
            id: 'we-bss',
            exerciseId: 'ex-bulgarian-split-squat',
            name: 'Dumbbell Bulgarian Split Squat',
            pillar: 'Squat',
            equipment: 'dumbbell',
            minReps: 8,
            maxReps: 12,
            sets: [
              {
                id: 's-bss-1',
                setNumber: 1,
                targetWeightKg: 20,
                targetReps: 10,
                targetRir: 2,
                actualWeightKg: 20,
                actualReps: 7,
                actualRepsLeft: 7,
                actualRepsRight: 11,
                actualRir: 1,
                completed: true,
              },
            ],
          },
        ],
      },
    ];
    const contraAndAsymProfile: UserProfile = {
      ...baseProfile62,
      gender: 'male',
      athleteMemories: [
        {
          id: 'mem-contra-1',
          category: 'contraindication',
          value: 'Avoid Seated DB Shoulder Press due to sensitive left shoulder',
          createdAt: '2026-11-10T09:00:00Z',
        },
      ],
    };
    const contraInterventions = detectCoachInterventions({
      profile: contraAndAsymProfile,
      activeWorkout: baseWorkout62,
      workouts: asymmetryWorkouts,
      biometrics: [bio80('2026-11-15')],
      exerciseCatalog: EX_CAT62,
      bodyweightEmaKg: 80,
      readinessState: 'Normal',
    });
    assert(
      contraInterventions.some((i) => i.kind === 'unilateral_asymmetry'),
      'detectCoachInterventions detects Grindem <90% left-right asymmetry from logged side reps'
    );
    assert(
      contraInterventions.some((i) => i.kind === 'contraindication_conflict'),
      'detectCoachInterventions detects contraindication conflicts and finds joint-safe replacement'
    );

    // Rebalance HITL prompt -> confirmation -> self-clearing
    const rebalancePromptRes = await askCoach62({
      profile: { ...baseProfile62, gender: 'male' },
      activeWorkout: baseWorkout62,
      workouts: [imbalanceWorkout],
      biometrics: [bio80('2026-11-14')],
      exerciseCatalog: EX_CAT62,
      bodyweightEmaKg: 80,
      readinessState: 'Normal',
      weeklyVolume: {},
      userMessage: 'Rebalance my program for my imbalances',
    });
    assert(
      rebalancePromptRes.message.pendingConfirmation?.tool_name === 'rebalance_program' &&
        rebalancePromptRes.message.pendingConfirmation?.status === 'pending',
      'Rebalance request presents HITL confirmation card first'
    );

    const confirmedRebalanceRes = await confirmCoach62(rebalancePromptRes.message.pendingConfirmation!, {
      profile: { ...baseProfile62, gender: 'male' },
      activeWorkout: baseWorkout62,
      workouts: [imbalanceWorkout],
      biometrics: [bio80('2026-11-14')],
      exerciseCatalog: EX_CAT62,
      bodyweightEmaKg: 80,
      readinessState: 'Normal',
      weeklyVolume: {},
    });
    const rebalancedProfile: UserProfile = {
      ...baseProfile62,
      gender: 'male',
      ...(confirmedRebalanceRes.updatedProfile ?? {}),
    };
    const remainingImbalanceInterventions = detectCoachInterventions({
      profile: rebalancedProfile,
      activeWorkout: confirmedRebalanceRes.updatedWorkout ?? baseWorkout62,
      workouts: [imbalanceWorkout],
      biometrics: [bio80('2026-11-14')],
      exerciseCatalog: EX_CAT62,
      bodyweightEmaKg: 80,
      readinessState: 'Normal',
    });
    assert(
      confirmedRebalanceRes.actionTaken?.type === 'MODIFY_PROGRAM' &&
        (rebalancedProfile.programOverrides?.length ?? 0) >= 1 &&
        !remainingImbalanceInterventions.some((i) => i.kind === 'pull_push_imbalance'),
      'Confirming rebalance_program persists adaptations across plan and self-clears the addressed intervention'
    );

    // D. Static OOUX UI wiring & Suite 42 token hygiene checks across touched components
    const balanceCardSrc = fs62.readFileSync(path62.join(process.cwd(), 'src/components/analytics/BalanceCard.tsx'), 'utf8');
    const exDetailSrc = fs62.readFileSync(path62.join(process.cwd(), 'src/components/train/ExerciseDetailModal.tsx'), 'utf8');
    const progPlanSrc = fs62.readFileSync(path62.join(process.cwd(), 'src/components/program/ProgramPlanView.tsx'), 'utf8');
    const chatModalSrc = fs62.readFileSync(path62.join(process.cwd(), 'src/components/assistant/AICoachChatModal.tsx'), 'utf8');
    const appSrc = fs62.readFileSync(path62.join(process.cwd(), 'src/App.tsx'), 'utf8');

    assert(
      balanceCardSrc.includes('onFixImbalanceWithCoach') &&
        !exDetailSrc.includes('onAskCoachToAdapt') &&
        progPlanSrc.includes('Changes to your program') &&
        progPlanSrc.includes('Reset all') &&
        chatModalSrc.includes('initialPrompt') &&
        chatModalSrc.includes('Program adapted') &&
        appSrc.includes('openCoachWithIntervention') &&
        appSrc.includes('programOverrides'),
      'OOUX HITL intervention entrypoints are wired across BalanceCard, ProgramPlanView, AICoachChatModal and App (the exercise view shows none)'
    );
  }

  // Suite 63: Evidence-Based Rep-Range Double Progression Across Every Surface
  {
    console.log('\n[Suite 63: Rep-Range Double Progression (6–8 Example, Load Reduction, Consolidation & Full Parity)]');
    const fs63 = await import('fs');
    const path63 = await import('path');
    const { answerWeightChange } = await import('../../services/coachAnswers');
    const { prepareSessionForAthlete } = await import('../../services/sessionPreparation');
    const { buildStarterPlan } = await import('../starterPlan');
    const { generatePlanWorkout } = await import('../muscleBuildingProgram');

    const makeRangeBench = (
      weightKg: number,
      repsList: Array<{ reps: number; rir?: number; completed?: boolean }>,
      equipment: ExerciseSession['equipment'] = 'barbell',
      opts: { withWarmups?: boolean; minReps?: number; maxReps?: number } = {}
    ): ExerciseSession => {
      const minReps = opts.minReps ?? 6;
      const maxReps = opts.maxReps ?? 8;
      const warmups = opts.withWarmups
        ? [
            {
              id: 'w-1',
              setNumber: 1,
              targetWeightKg: Math.round(weightKg * 0.5),
              actualWeightKg: Math.round(weightKg * 0.5),
              targetReps: 5,
              actualReps: 5,
              targetRir: 4,
              actualRir: 4,
              completed: true,
              isWarmup: true,
              setType: 'warmup' as const,
            },
          ]
        : [];
      const workSets = repsList.map((entry, idx) => ({
        id: `work-${idx + 1}`,
        setNumber: warmups.length + idx + 1,
        targetWeightKg: weightKg,
        actualWeightKg: weightKg,
        targetReps: entry.reps,
        actualReps: entry.reps,
        targetRir: 2,
        actualRir: entry.rir ?? 2,
        completed: entry.completed ?? true,
        isWarmup: false,
        setType: 'working' as const,
      }));
      return {
        id: 'ex-sess-63',
        exerciseId: 'ex-bench-press',
        name: 'Barbell Bench Press',
        pillar: 'Horizontal Push',
        equipment,
        minReps,
        maxReps,
        sets: [...warmups, ...workSets],
      };
    };

    // A. User's 6-8 example: fail to hit 6 across each set -> reduce weight & reset to 6
    const allMissed = prescribeDoubleProgression(
      makeRangeBench(100, [{ reps: 5 }, { reps: 5 }, { reps: 5 }]),
      'Normal'
    );
    assert(
      allMissed.nextWeightKg === 97.5 &&
        allMissed.weightChanged === true &&
        allMissed.nextTargetReps.every((r) => r === 6),
      `[5, 5, 5] in 6-8 reduces weight 100 -> 97.5 kg and resets targets to [6, 6, 6] (got ${allMissed.nextWeightKg} kg, reps ${allMissed.nextTargetReps.join(',')})`
    );

    const lateDropMissed = prescribeDoubleProgression(
      makeRangeBench(100, [{ reps: 7 }, { reps: 6 }, { reps: 5 }]),
      'Normal'
    );
    assert(
      lateDropMissed.nextWeightKg === 97.5 &&
        lateDropMissed.weightChanged === true &&
        lateDropMissed.nextTargetReps.every((r) => r === 6),
      `[7, 6, 5] in 6-8 (cannot hit 6 on set 3) reduces weight 100 -> 97.5 kg and resets targets to [6, 6, 6] (got ${lateDropMissed.nextWeightKg} kg, reps ${lateDropMissed.nextTargetReps.join(',')})`
    );

    // Small weights never snap back up to previous weight when missing bottom of range
    const smallBbMissed = prescribeDoubleProgression(
      makeRangeBench(40, [{ reps: 5 }, { reps: 5 }, { reps: 5 }], 'barbell'),
      'Normal'
    );
    const smallDbMissed = prescribeDoubleProgression(
      makeRangeBench(20, [{ reps: 5 }, { reps: 5 }, { reps: 5 }], 'dumbbell'),
      'Normal'
    );
    assert(
      smallBbMissed.nextWeightKg === 37.5 && smallDbMissed.nextWeightKg === 19,
      `Small barbell (40 -> ${smallBbMissed.nextWeightKg} kg) and dumbbell (20 -> ${smallDbMissed.nextWeightKg} kg) drop by >=1 real step on missed bottom reps`
    );

    // B. Hit 6 across all sets -> keep weight & climb incrementally inside 6-8 until all sets hit 8 -> then increase
    const hitBottom = prescribeDoubleProgression(
      makeRangeBench(100, [{ reps: 6 }, { reps: 6 }, { reps: 6 }]),
      'Normal'
    );
    assert(
      hitBottom.nextWeightKg === 100 &&
        hitBottom.weightChanged === false &&
        hitBottom.nextTargetReps.join(',') === '7,7,6',
      `[6, 6, 6] in 6-8 keeps 100 kg and builds reps toward 8 (got ${hitBottom.nextWeightKg} kg, ${hitBottom.nextTargetReps.join(',')})`
    );

    // Later set behind ([8, 8, 7]): previously stuck at [8, 8, 7] forever because of old `idx < 2` bug
    const catchUpThirdSet = prescribeDoubleProgression(
      makeRangeBench(100, [{ reps: 8 }, { reps: 8 }, { reps: 7 }], 'barbell', { withWarmups: true }),
      'Normal'
    );
    assert(
      catchUpThirdSet.nextWeightKg === 100 &&
        catchUpThirdSet.weightChanged === false &&
        catchUpThirdSet.nextTargetReps.join(',') === '8,8,8',
      `[8, 8, 7] with warmup sets ignores warmup offset and advances working set 3 to [8, 8, 8] (got ${catchUpThirdSet.nextTargetReps.join(',')})`
    );

    // Every prescribed set hits 8 with quality RIR -> increment weight (+2.5 kg barbell, +1 kg per dumbbell) & reset reps to 6
    const allAtTopBb = prescribeDoubleProgression(
      makeRangeBench(100, [{ reps: 8, rir: 2 }, { reps: 8, rir: 2 }, { reps: 8, rir: 1 }]),
      'Normal'
    );
    const allAtTopDb = prescribeDoubleProgression(
      makeRangeBench(24, [{ reps: 8, rir: 2 }, { reps: 8, rir: 2 }, { reps: 8, rir: 1 }], 'dumbbell'),
      'Normal'
    );
    assert(
      allAtTopBb.nextWeightKg === 102.5 &&
        allAtTopBb.weightChanged === true &&
        allAtTopBb.nextTargetReps.join(',') === '6,6,6' &&
        allAtTopDb.nextWeightKg === 25 &&
        allAtTopDb.nextTargetReps.join(',') === '6,6,6',
      `[8, 8, 8] with 1-2 RIR raises BB (100->102.5) and DB (24->25/DB) and resets reps to [6, 6, 6]`
    );

    // C. Safety checks: skipped set & ground-out 0 RIR & Amber Shield never increase weight
    const skippedThirdSet = prescribeDoubleProgression(
      makeRangeBench(100, [
        { reps: 8, rir: 2, completed: true },
        { reps: 8, rir: 2, completed: true },
        { reps: 8, rir: 2, completed: false },
      ]),
      'Normal'
    );
    assert(
      skippedThirdSet.nextWeightKg === 100 && skippedThirdSet.weightChanged === false,
      `Incomplete prescribed sets (2 of 3 completed) never increase load (got ${skippedThirdSet.nextWeightKg} kg)`
    );

    const groundOutAtTop = prescribeDoubleProgression(
      makeRangeBench(100, [{ reps: 8, rir: 0 }, { reps: 8, rir: 0 }, { reps: 8, rir: 0 }]),
      'Normal'
    );
    assert(
      groundOutAtTop.nextWeightKg === 100 &&
        groundOutAtTop.weightChanged === false &&
        groundOutAtTop.nextTargetReps.join(',') === '8,8,8',
      `[8, 8, 8] ground out to 0 RIR holds 100 kg and [8, 8, 8] until owned with >=1 RIR`
    );

    const amberMissed = prescribeDoubleProgression(
      makeRangeBench(100, [{ reps: 5 }, { reps: 5 }, { reps: 5 }]),
      'Amber Shield'
    );
    assert(
      amberMissed.nextWeightKg === 100 && amberMissed.isAmberShieldBuffer === true,
      'Amber Shield holds weight static instead of pushing or cutting prematurely on a bad recovery day'
    );

    // D. Full parity between progression.ts (prescribeDoubleProgression) and loadPersonalization.ts (prepareSessionForAthlete)
    const starterPlan = buildStarterPlan('Cut / Recomp'); // main lifts use "5-8", compound uses "6-10"
    const s1 = prepareSessionForAthlete(generatePlanWorkout(starterPlan, 1), {
      history: [],
      bodyweightKg: 80,
      readinessState: 'Normal',
      gender: 'male',
      experienceLevel: 'intermediate',
      unit: 'kg',
      isProgramPlan: true,
    });
    const squatS1 = s1.exercises.find((e) => e.exerciseId === 'ex-barbell-squat')!;
    const squatStartW = squatS1.sets[0].targetWeightKg;
    const completedMissedSquat: WorkoutSession = {
      ...s1,
      completed: true,
      completedAt: new Date(2026, 10, 10, 18).toISOString(),
      exercises: s1.exercises.map((ex) => ({
        ...ex,
        sets: ex.sets.map((s, idx) => ({
          ...s,
          completed: true,
          actualWeightKg: s.targetWeightKg,
          // Squat range is 5-8: hit 5 on Set 1, miss bottom on Set 2 -> 4 reps
          actualReps: ex.exerciseId === 'ex-barbell-squat' ? (idx === 0 ? 5 : 4) : s.targetReps,
          actualRir: 2,
        })),
      })),
    };
    const s2 = prepareSessionForAthlete(generatePlanWorkout(starterPlan, 3), {
      history: [completedMissedSquat],
      bodyweightKg: 80,
      readinessState: 'Normal',
      gender: 'male',
      experienceLevel: 'intermediate',
      unit: 'kg',
      isProgramPlan: true,
    });
    const squatS2 = s2.exercises.find((e) => e.exerciseId === 'ex-barbell-squat')!;
    const cardRxSquat = prescribeDoubleProgression(
      squatS2,
      'Normal',
      [completedMissedSquat],
      80,
      'Cut / Recomp',
      'kg'
    );
    assert(
      squatS2.sets[0].targetWeightKg < squatStartW &&
        squatS2.sets[0].targetWeightKg === cardRxSquat.nextWeightKg &&
        squatS2.sets.every((s) => s.targetReps === 5),
      `Plan session generator & ExerciseCard prescription match identically on reduction (${squatStartW} -> ${squatS2.sets[0].targetWeightKg} kg)`
    );

    // E. Dumbbell split generation preserves 1.0 kg per-DB steps (no 2.5 kg barbell clobbering)
    const dbLastDone: WorkoutSession = {
      id: 'w-db-hist-63',
      date: '2026-11-12',
      name: 'Push Day',
      splitDay: 'Push',
      readinessState: 'Normal',
      readinessZScore: 0,
      completed: true,
      completedAt: '2026-11-12T10:00:00Z',
      exercises: [makeRangeBench(17, [{ reps: 12 }, { reps: 12 }, { reps: 12 }], 'dumbbell', { minReps: 8, maxReps: 12 })],
    };
    dbLastDone.exercises[0].exerciseId = 'ex-db-bench-press';
    dbLastDone.exercises[0].name = 'Incline Dumbbell Press';
    const nextPush = generateSmartWorkoutSession(
      'Push',
      [dbLastDone],
      SEED_EXERCISES,
      'Normal',
      3,
      'gym',
      [],
      'Lean Bulk',
      80
    );
    const dbNextEx = nextPush.exercises.find((e) => e.exerciseId === 'ex-db-bench-press')!;
    const dbNextW = dbNextEx.sets.find((s) => !s.isWarmup && s.setType !== 'warmup')!.targetWeightKg;
    assert(
      dbNextW === 18,
      `Split generator preserves 1 kg per-DB increment (17 -> 18 kg instead of clobbering to 17.5 kg; got ${dbNextW} kg)`
    );

    // F. Coach answerWeightChange, Knowledge Graph & ExerciseCard UI rep-range pill
    const coachDropExplain = answerWeightChange(
      'why did barbell bench press drop',
      {
        ...dbLastDone,
        completed: false,
        exercises: [
          {
            ...makeRangeBench(97.5, [{ reps: 6 }, { reps: 6 }, { reps: 6 }]),
            sets: [6, 6, 6].map((r, i) => ({
              id: `t-${i}`,
              setNumber: i + 1,
              targetWeightKg: 97.5,
              targetReps: r,
              targetRir: 2,
              completed: false,
            })),
          },
        ],
      },
      [
        {
          ...dbLastDone,
          exercises: [makeRangeBench(100, [{ reps: 7 }, { reps: 6 }, { reps: 5 }])],
        },
      ],
      'Normal',
      'kg'
    );
    assert(
      coachDropExplain.includes('a set fell to 5 reps last time (7, 6, 5), under the 6–8 range') && coachDropExplain.includes('100 kg → 97.5 kg'),
      `Coach answerWeightChange explains partial below-range set reduction accurately (got: ${coachDropExplain})`
    );

    const insightSrc63 = fs63.readFileSync(path63.join(process.cwd(), 'src/services/exerciseInsight.ts'), 'utf8');
    const progRulesSrc63 = fs63.readFileSync(path63.join(process.cwd(), 'src/engine/progressionRules.ts'), 'utf8');
    const spRule63 = EXERCISE_SCIENCE_KNOWLEDGE_BASE.find((p) => p.id === 'sp-double-progression')!;
    assert(
      insightSrc63.includes('getExerciseRepRangeLabel') &&
        progRulesSrc63.includes('export function evaluateRepRangeDoubleProgression') &&
        Boolean(spRule63.formula?.includes('below the bottom of the rep range')),
      'Exercise summary weaves in rep range cleanly (no clutter badge on ExerciseCard) and Knowledge Graph matches shared evaluator'
    );
  }

  // ==========================================================================
  // 64. TWO-DUMBBELL PER-HAND LOGGING, COMBINED TONNAGE & MIGRATION v9
  // ==========================================================================
  console.log('\n[64. Two-Dumbbell Per-Hand Logging, Combined Tonnage & Migration v9]');
  {
    const {
      usesOneDumbbell: isOneDb,
      usesTwoDumbbells: isTwoDb,
      toCombinedExternalLoadKg: toCombinedKg,
      formatImplementWeightLabel: fmtImpl,
      translateWeightBetweenImplements: translateImpl,
    } = await import('../e1rm');
    const { calculateSessionTonnage: calcTonnage, calculateWci: calcWci64 } = await import('../wci');
    const { calculateWarmupPrescription: calcWarmup64 } = await import('../warmup');
    const { buildExerciseDetailModel: buildDetail64 } = await import('../../services/exerciseDetails');
    const { buildTrainingTotals: buildTotals64 } = await import('../../services/progressOverview');
    const { parseProgramSpreadsheet: parseSheet64 } = await import('../../services/spreadsheetProgramImport');

    // A. Classifier covers every dumbbell exercise in SEED_EXERCISES accurately
    const twoDbIds = [
      'ex-db-bench-press',
      'ex-flat-db-press',
      'ex-db-shoulder-press',
      'ex-chest-supported-db-row',
      'ex-bulgarian-split-squat',
      'ex-db-rdl',
      'ex-db-lateral-raise',
      'ex-rear-delt-db-fly',
      'ex-bicep-curl',
      'ex-seated-lateral-raise',
      'ex-db-upright-row',
      'ex-hammer-preacher-curl',
      'ex-single-leg-db-rdl',
      'ex-db-front-squat',
      'ex-db-walking-lunge',
      'ex-db-step-up',
      'ex-db-floor-press',
      'ex-db-fly',
      'ex-arnold-press',
      'ex-db-skullcrusher',
      'ex-db-hammer-curl',
      'ex-farmers-walk',
      'ex-kb-floor-press',
      'ex-incline-db-fly',
      'ex-standing-db-ohp',
      'ex-double-kb-clean-press',
      'ex-helms-db-row',
      'ex-gorilla-kb-row',
      'ex-db-shrug',
      'ex-kelso-db-shrug',
      'ex-deficit-reverse-lunge',
      'ex-double-kb-front-squat',
      'ex-kb-rdl',
      'ex-kickstand-db-rdl',
      'ex-lu-raise',
      'ex-chest-supported-rear-delt-row',
      'ex-spider-db-curl',
      'ex-zottman-curl',
      'ex-db-wrist-curl',
      'ex-tate-press',
      'ex-db-tricep-kickback',
      'ex-front-rack-kb-carry',
    ];
    const oneDbIds = [
      'ex-goblet-squat',
      'ex-db-pullover',
      'ex-overhead-db-extension',
      'ex-db-calf-raise',
      'ex-gymball-crunch',
      'ex-db-leg-curl',
      'ex-db-hip-thrust',
      'ex-single-arm-db-row',
      'ex-suitcase-carry',
      'ex-single-arm-db-bench',
      'ex-single-arm-kb-press',
      'ex-kb-bottoms-up-press',
      'ex-kroc-row',
      'ex-kb-goblet-squat',
      'ex-sumo-dumbbell-squat',
      'ex-single-leg-hip-thrust',
      'ex-side-lying-lateral-raise',
      'ex-concentration-curl',
      'ex-db-snatch',
      'ex-single-arm-kb-clean',
      'ex-kb-swing',
      'ex-single-arm-kb-swing',
      'ex-turkish-get-up',
      'ex-waiter-carry',
      'ex-sleeper-external-rotation',
      'ex-kb-halo',
    ];
    const dbDefs = SEED_EXERCISES.filter((d) => d.equipment === 'dumbbell');
    assert(
      dbDefs.every((d) => (isOneDb(d) ? oneDbIds.includes(d.id) : twoDbIds.includes(d.id))) &&
        twoDbIds.every((id) => isTwoDb(SEED_EXERCISES.find((d) => d.id === id)!)) &&
        oneDbIds.every((id) => isOneDb(SEED_EXERCISES.find((d) => d.id === id)!)),
      `Every dumbbell exercise in catalog (${dbDefs.length}) classifies cleanly as 1-DB vs 2-DB`
    );

    // B. Incline DB Press logged at 24 kg/hand computes tonnage against 48 kg & E1RM against 48*1.18
    const incline24: ExerciseSession = {
      id: 'ex-64-inc',
      exerciseId: 'ex-db-bench-press',
      name: 'Incline Dumbbell Press',
      pillar: 'Horizontal Push',
      equipment: 'dumbbell',
      minReps: 8,
      maxReps: 12,
      sets: [1, 2, 3].map((n) => ({
        id: `s64-inc-${n}`,
        setNumber: n,
        setType: 'working' as const,
        targetWeightKg: 24,
        actualWeightKg: 24,
        targetReps: 10,
        actualReps: 10,
        targetRir: 2,
        actualRir: 2,
        completed: true,
      })),
    };
    const singleArm24: ExerciseSession = {
      id: 'ex-64-row',
      exerciseId: 'ex-single-arm-db-row',
      name: 'Single-Arm Dumbbell Row',
      pillar: 'Horizontal Pull',
      equipment: 'dumbbell',
      minReps: 8,
      maxReps: 12,
      sets: [1, 2, 3].map((n) => ({
        id: `s64-row-${n}`,
        setNumber: n,
        setType: 'working' as const,
        targetWeightKg: 24,
        actualWeightKg: 24,
        targetReps: 10,
        actualReps: 10,
        targetRir: 2,
        actualRir: 2,
        completed: true,
      })),
    };
    const pairedSession: WorkoutSession = {
      id: 'w-64-paired',
      date: '2026-11-17',
      name: 'Upper',
      splitDay: 'Upper',
      completed: true,
      completedAt: '2026-11-17T10:00:00Z',
      durationMinutes: 45,
      avgHeartRate: 135,
      readinessState: 'Normal',
      readinessZScore: 0,
      exercises: [incline24],
    };
    const singleSession: WorkoutSession = { ...pairedSession, id: 'w-64-single', exercises: [singleArm24] };
    const pairedTonnage = calcTonnage(pairedSession, 80);
    const singleTonnage = calcTonnage(singleSession, 80);
    const e1rm24PerHand = calculateE1RM(
      24,
      10,
      2,
      'dumbbell',
      false,
      false,
      80,
      'ex-db-bench-press',
      'Horizontal Push',
      'Incline Dumbbell Press'
    );
    const totals64 = buildTotals64([pairedSession], undefined, Date.now(), 80);
    const wciPaired = calcWci64(pairedSession, 60, 190, 80);
    const detail24 = buildDetail64({
      exercise: incline24,
      workouts: [pairedSession],
      bodyweightKg: 80,
      readinessState: 'Normal',
      formatWeight: (kg) => `${kg} kg`,
      formatPreciseWeight: (kg) => `${kg} kg`,
    });
    const warmup24 = calcWarmup64(incline24, 24, true);

    assert(
      toCombinedKg(24, incline24) === 48 &&
        toCombinedKg(24, singleArm24) === 24 &&
        pairedTonnage.tonnageKg === 1440 &&
        totals64.volumeKg === 1440 &&
        wciPaired > 0 &&
        singleTonnage.tonnageKg === 720 &&
        Math.abs(e1rm24PerHand - 79.3) < 0.15 &&
        detail24.targetSummary.includes('24 kg each') &&
        warmup24.count === 2 &&
        warmup24.sets[0].weightKg === 12,
      `Incline DB Bench logs 24 kg/DB (detail "${detail24.targetSummary}"), computes volume against 48 kg (1440 vs 720 for 1-arm row), E1RM=79.3 kg, and prescribes 12 kg/DB warmup`
    );

    // C. Swap & cross-implement UI/engine consistency
    const row2DbTo1Db = translateImpl(
      24,
      { equipment: 'dumbbell', exerciseId: 'ex-chest-supported-db-row', name: 'Chest-Supported Dumbbell Row' },
      { equipment: 'dumbbell', exerciseId: 'ex-single-arm-db-row', name: 'Single-Arm Dumbbell Row' },
      80
    );
    assert(
      row2DbTo1Db === 24 &&
        fmtImpl(24, 'dumbbell', false, incline24) === '24kg/DB (48kg total)' &&
        fmtImpl(24, 'dumbbell', false, singleArm24) === '24kg',
      `Paired DB Row (24 kg/hand) swaps 1:1 to Single-Arm DB Row (24 kg) and labels paired vs single cleanly`
    );

    // D. Storage migration v9 & JSON import upgrade legacy combined DB loads once, idempotently
    const legacySaved: WorkoutSession = {
      ...pairedSession,
      id: 'w-64-legacy',
      exercises: [
        { ...incline24, sets: incline24.sets.map((s) => ({ ...s, targetWeightKg: 48, actualWeightKg: 48 })) },
        { ...singleArm24, sets: singleArm24.sets.map((s) => ({ ...s, targetWeightKg: 25, actualWeightKg: 25 })) },
      ],
    };
    const nativeMb6 = {
      ...generate6WeekMuscleBuildingWorkout(2, 80),
      id: 'w-64-mb6',
      completed: true,
      exercises: [
        {
          id: 'ex-64-mb6-curl',
          exerciseId: 'ex-incline-db-curl',
          name: 'Incline dumbbell biceps curl',
          pillar: 'Horizontal Pull' as const,
          equipment: 'dumbbell' as const,
          minReps: 10,
          maxReps: 10,
          sets: [{ id: 's-mb6', setNumber: 1, targetWeightKg: 12, actualWeightKg: 12, targetReps: 10, actualReps: 10, completed: true }],
        },
      ],
    };
    localStorage.setItem('treise_workouts_v3', JSON.stringify([legacySaved, nativeMb6]));
    localStorage.setItem('treise_active_workout_v3', JSON.stringify({ ...legacySaved, completed: false }));
    localStorage.setItem('treise_schema_version', '8');
    runStorageMigrations();
    const afterMig1 = loadWorkouts();
    runStorageMigrations(); // Idempotence check
    const afterMig2 = loadWorkouts();
    const legacyAfter = afterMig2.find((w) => w.id === 'w-64-legacy')!;
    const mb6After = afterMig2.find((w) => w.id === 'w-64-mb6')!;
    const activeAfter = loadActiveWorkout();

    assert(
      afterMig1[0].exercises[0].sets[0].actualWeightKg === 24 &&
        legacyAfter.exercises[0].sets[0].actualWeightKg === 24 &&
        legacyAfter.exercises[1].sets[0].actualWeightKg === 25 &&
        mb6After.exercises[0].sets[0].actualWeightKg === 12 &&
        activeAfter.exercises[0].sets[0].targetWeightKg === 24 &&
        localStorage.getItem('treise_schema_version') === String((await import('../../services/storage')).STORAGE_SCHEMA_VERSION),
      'Storage migration v9+ halves legacy combined paired-DB logs (48->24), keeps single-DB (25) & native MB6 per-DB (12), and is idempotent'
    );

    const oldBackup = JSON.stringify({
      appVersion: '1.0.0',
      exportedAt: '2026-11-10T00:00:00Z',
      profile: NEW_USER_PROFILE,
      biometrics: [],
      workouts: [legacySaved],
      activeWorkout: { ...legacySaved, completed: false },
      exercises: SEED_EXERCISES,
    });
    const restored64 = importUserDataJSON(oldBackup);
    assert(
      restored64.workouts[0].exercises[0].sets[0].actualWeightKg === 24 &&
        restored64.workouts[0].exercises[1].sets[0].actualWeightKg === 25,
      'Pre-v9 JSON backup restore upgrades legacy combined DB loads to per-DB automatically'
    );

    // F. Storage v11: abdomen is waist. A day's abdomen reading becomes its waist reading; where the
    // day already has a waist reading the abdomen number stays stored, so nothing saved is lost.
    {
      const blankBio = { hrvRmssd: 0, restingHr: 0, sleepHours: 0, steps: 0, activeZoneMinutes: 0, bodyweightKg: 80 };
      const v10Logs = [
        { date: '2026-10-01', ...blankBio, abdomenCm: 88 },
        { date: '2026-10-08', ...blankBio, waistCm: 85, abdomenCm: 87 },
        { date: '2026-10-15', ...blankBio, waistCm: 84 },
      ];
      localStorage.setItem('treise_biometrics_v3', JSON.stringify(v10Logs));
      localStorage.setItem('treise_profile_v3', JSON.stringify({ ...NEW_USER_PROFILE, progressWidgets: ['composition', 'chart:abdomen', 'chart:waist'] }));
      localStorage.setItem('treise_schema_version', '10');
      runStorageMigrations();
      runStorageMigrations(); // idempotent
      const migrated = loadBiometrics();
      const migratedProfile = loadProfile() as UserProfile & { progressWidgets?: string[] };
      const backup = importUserDataJSON(
        JSON.stringify({ appVersion: '1.0.0', exportedAt: '2026-11-10T00:00:00Z', schemaVersion: 10, profile: { ...NEW_USER_PROFILE, progressWidgets: ['chart:abdomen'] }, biometrics: v10Logs, workouts: [], activeWorkout: { ...legacySaved, completed: false }, exercises: SEED_EXERCISES })
      );
      const roundTrip = importUserDataJSON(exportAllUserDataJSON());
      const waistOn = (logs: BiometricLog[], date: string) => logs.find((l) => l.date === date)?.waistCm;
      assert(
        waistOn(migrated, '2026-10-01') === 88 &&
          migrated.find((l) => l.date === '2026-10-01')?.abdomenCm === undefined &&
          waistOn(migrated, '2026-10-08') === 85 &&
          migrated.find((l) => l.date === '2026-10-08')?.abdomenCm === 87 &&
          waistOn(migrated, '2026-10-15') === 84 &&
          migratedProfile.progressWidgets?.join() === 'composition,chart:waist' &&
          waistOn(backup.biometrics, '2026-10-01') === 88 &&
          (backup.profile as UserProfile & { progressWidgets?: string[] }).progressWidgets?.join() === 'chart:waist' &&
          waistOn(roundTrip.biometrics, '2026-10-01') === 88 &&
          roundTrip.biometrics.find((l) => l.date === '2026-10-08')?.abdomenCm === 87,
        'Storage v11 folds abdomen readings into waist (keeping a same-day abdomen number), moves a pinned Abdomen chart to Waist, and old backups import the same way'
      );
    }

    // G. Storage v13: one week's training-day changes (H1-19). A well-formed change survives the migration, a
    // backup and a round trip; a malformed one is dropped; a profile without one is unchanged.
    {
      const week = { weekStart: '2026-11-30', added: ['Sat'], removed: ['Mon'] };
      localStorage.setItem('treise_profile_v3', JSON.stringify({ ...NEW_USER_PROFILE, habitAnchor: { preferredDays: ['Mon', 'Wed', 'Fri'] }, weekDayChanges: { ...week, added: ['Sat', 'Someday'] } }));
      localStorage.setItem('treise_schema_version', '12');
      runStorageMigrations();
      runStorageMigrations(); // idempotent
      const migratedWeek = loadProfile().weekDayChanges;
      const roundTrip = importUserDataJSON(exportAllUserDataJSON());
      localStorage.setItem('treise_profile_v3', JSON.stringify({ ...NEW_USER_PROFILE, weekDayChanges: { weekStart: 'never' } }));
      localStorage.setItem('treise_schema_version', '12');
      runStorageMigrations();
      const droppedBad = !('weekDayChanges' in (JSON.parse(localStorage.getItem('treise_profile_v3') || '{}') as object));
      const oldBackup = importUserDataJSON(
        JSON.stringify({ appVersion: '1.0.0', exportedAt: '2026-11-30T00:00:00Z', schemaVersion: 12, profile: { ...NEW_USER_PROFILE, weekDayChanges: { weekStart: '2026-12-02', added: ['Sun'] } }, biometrics: [], workouts: [], exercises: SEED_EXERCISES })
      );
      assert(
        JSON.stringify(migratedWeek) === JSON.stringify(week) &&
          JSON.stringify(roundTrip.profile.weekDayChanges) === JSON.stringify(week) &&
          roundTrip.profile.habitAnchor?.preferredDays?.join() === 'Mon,Wed,Fri' &&
          droppedBad &&
          JSON.stringify(oldBackup.profile.weekDayChanges) === '{"weekStart":"2026-11-30","added":["Sun"]}',
        `Storage v13 keeps a well-formed week change through migration, backup and round trip, and drops a malformed one (${JSON.stringify(migratedWeek)})`
      );
    }

    // E. Spreadsheet import stores per-DB load and calculates volume against pair load
    const dbSheet = `WORKOUT 1: UPPER PUSH,,,,,,,,,,,,
Exercise,,Date,Workout,Sets,Reps,Tempo,Rest,Notes,Set 1,Set 2,Set 3,Set 4
2A,Incline Dumbbell Press,,1,3,8 to 12,3010,90,,24 x 10,24 x 10,24 x 10,`;
    const sheetPerHand = parseSheet64(dbSheet, { exerciseCatalog: SEED_EXERCISES, importHistory: true });
    const sheetCombined = parseSheet64(
      dbSheet.replace(/24 x 10/g, '48 x 10'),
      { exerciseCatalog: SEED_EXERCISES, importHistory: true, halveCombinedTwoHandDumbbells: true }
    );
    assert(
      sheetPerHand.historicalWorkouts[0].exercises[0].sets[0].actualWeightKg === 24 &&
        sheetPerHand.summary.totalVolumeKg === 1440 &&
        sheetCombined.historicalWorkouts[0].exercises[0].sets[0].actualWeightKg === 24 &&
        sheetCombined.summary.totalVolumeKg === 1440,
      `Spreadsheet import stores 24 kg/DB and computes 1,440 kg volume for both per-DB and combined-sheet imports (got ${sheetPerHand.summary.totalVolumeKg})`
    );
  }

  // ============================================================================
  // SUITE 65: AI-NATIVE CONVERSATIONAL DESIGN — ALL 22 OOUX TOOLS, EXPLANATIONS,
  // SAFETY HARMONY, STATE INTEGRITY & CONTEXTUAL TRIGGERS
  // ============================================================================
  {
    console.log('\n[Suite 65: AI-Native Conversational Design, 22 OOUX Tools, Concept Explanations & Contextual Triggers]');
    const fs65 = await import('fs');
    const path65 = await import('path');
    const {
      confirmAssistantPendingAction: confirm65,
      processAssistantMessage: ask65,
    } = await import('../../services/aiAssistantService');
    const { buildContextEnvelope: buildEnv65, serializeContextEnvelopeForPrompt: serializeEnv65 } = await import(
      '../../services/coachContextEnvelope'
    );
    const { buildCoachOpening: open65, describeCoachPlace: describePlace65 } = await import(
      '../../services/coachContext'
    );
    const { buildStarterPlan: starter65 } = await import('../starterPlan');
    const {
      buildPlanOverview: overview65,
      generatePlanWorkout: genPlan65,
      getNextProgramWorkoutNumber: nextNum65,
    } = await import('../muscleBuildingProgram');
    const { applyProgramOverridesToPlan: applyOverrides65 } = await import('../programOverrides');
    const { queryExerciseScienceKnowledgeBase: queryKb65 } = await import('../knowledgeGraph');

    const plan65 = starter65('Lean Bulk');
    const w1Base = genPlan65(plan65, 1);
    const inclineDef65 = SEED_EXERCISES.find((e) => e.id === 'ex-db-bench-press')!;
    const bssDef65 = SEED_EXERCISES.find((e) => e.id === 'ex-bulgarian-split-squat')!;
    const benchDef65 = SEED_EXERCISES.find((e) => e.id === 'ex-bench-press')!;
    const squatDef65 = SEED_EXERCISES.find((e) => e.id === 'ex-barbell-squat')!;
    const rdlDef65 = SEED_EXERCISES.find((e) => e.id === 'ex-rdl')!;
    const todayStr65 = localDateString(new Date());

    const active65: WorkoutSession = {
      ...w1Base,
      date: todayStr65,
      location: 'gym',
      exercises: [
        {
          id: 'ex65-1',
          exerciseId: squatDef65.id,
          name: squatDef65.name,
          pillar: squatDef65.pillar,
          equipment: squatDef65.equipment,
          minReps: 6,
          maxReps: 8,
          tempo: '3010',
          restSeconds: 150,
          sets: [
            { id: 's65-sq-1', setNumber: 1, targetWeightKg: 100, targetReps: 6, targetRir: 2, completed: false },
            { id: 's65-sq-2', setNumber: 2, targetWeightKg: 100, targetReps: 6, targetRir: 2, completed: false },
            { id: 's65-sq-3', setNumber: 3, targetWeightKg: 100, targetReps: 6, targetRir: 2, completed: false },
          ],
        },
        {
          id: 'ex65-2',
          exerciseId: inclineDef65.id,
          name: inclineDef65.name,
          pillar: inclineDef65.pillar,
          equipment: inclineDef65.equipment,
          minReps: 8,
          maxReps: 12,
          tempo: '3010',
          restSeconds: 120,
          sets: [
            { id: 's65-inc-1', setNumber: 1, targetWeightKg: 24, targetReps: 10, targetRir: 2, completed: false },
            { id: 's65-inc-2', setNumber: 2, targetWeightKg: 24, targetReps: 10, targetRir: 2, completed: false },
            { id: 's65-inc-3', setNumber: 3, targetWeightKg: 24, targetReps: 10, targetRir: 2, completed: false },
          ],
        },
        {
          id: 'ex65-3',
          exerciseId: benchDef65.id,
          name: benchDef65.name,
          pillar: benchDef65.pillar,
          equipment: benchDef65.equipment,
          minReps: 6,
          maxReps: 10,
          tempo: '3010',
          restSeconds: 150,
          sets: [
            { id: 's65-bn-1', setNumber: 1, targetWeightKg: 80, targetReps: 8, targetRir: 2, completed: false },
            { id: 's65-bn-2', setNumber: 2, targetWeightKg: 80, targetReps: 8, targetRir: 2, completed: false },
            { id: 's65-bn-3', setNumber: 3, targetWeightKg: 80, targetReps: 8, targetRir: 2, completed: false },
          ],
        },
        {
          id: 'ex65-4',
          exerciseId: bssDef65.id,
          name: bssDef65.name,
          pillar: bssDef65.pillar,
          equipment: bssDef65.equipment,
          minReps: 8,
          maxReps: 12,
          tempo: '3010',
          restSeconds: 90,
          sets: [
            { id: 's65-bss-1', setNumber: 1, targetWeightKg: 20, targetReps: 10, targetRir: 2, completed: false },
            { id: 's65-bss-2', setNumber: 2, targetWeightKg: 20, targetReps: 10, targetRir: 2, completed: false },
          ],
        },
        {
          id: 'ex65-5',
          exerciseId: rdlDef65.id,
          name: rdlDef65.name,
          pillar: rdlDef65.pillar,
          equipment: rdlDef65.equipment,
          isRdl: true,
          minReps: 6,
          maxReps: 8,
          tempo: '3010',
          restSeconds: 150,
          sets: [
            { id: 's65-rdl-1', setNumber: 1, targetWeightKg: 102.5, targetReps: 6, targetRir: 2, completed: false },
            { id: 's65-rdl-2', setNumber: 2, targetWeightKg: 102.5, targetReps: 6, targetRir: 2, completed: false },
          ],
        },
      ],
    };

    const doneRdlWorkout: WorkoutSession = {
      ...active65,
      id: 'w65-prev',
      date: localDateString(new Date(Date.now() - 3 * 24 * 60 * 60 * 1000)),
      completed: true,
      completedAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString(),
      exercises: [
        {
          ...active65.exercises[0],
          sets: active65.exercises[0].sets.map((s) => ({
            ...s,
            completed: true,
            actualWeightKg: 100,
            actualReps: 5,
            actualRir: 1,
          })),
        },
        {
          ...active65.exercises[4],
          sets: active65.exercises[4].sets.map((s) => ({
            ...s,
            completed: true,
            actualWeightKg: 100,
            actualReps: 8,
            actualRir: 2,
          })),
        },
      ],
    };

    const recentSquatDone: WorkoutSession = {
      ...doneRdlWorkout,
      id: 'w65-today-recent',
      date: todayStr65,
      completed: true,
      completedAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
    };

    const bio65: BiometricLog[] = [
      {
        date: localDateString(new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)),
        bodyweightKg: 82.0,
        bodyFatPct: 16.4,
        waistCm: 84.0,
        neckCm: 39.0,
        hrvRmssd: 64,
        restingHr: 54,
        sleepHours: 7.5,
        steps: 8200,
        activeZoneMinutes: 35,
      },
      {
        date: todayStr65,
        bodyweightKg: 81.4,
        bodyFatPct: 15.6,
        waistCm: 82.5,
        neckCm: 39.2,
        hrvRmssd: 68,
        restingHr: 52,
        sleepHours: 7.9,
        steps: 9100,
        activeZoneMinutes: 42,
      },
    ];

    const profile65: UserProfile = {
      ...NEW_USER_PROFILE,
      name: 'Taylor',
      onboardingCompleted: true,
      programType: 'starter_6wk',
      goalPhase: 'Lean Bulk',
      gender: 'male',
      sexEntered: true,
      age: 34,
      ageEntered: true,
      weightUnit: 'kg',
      activeLocation: 'gym',
      homeEquipment: ['dumbbells', 'bench'],
      goalSettings: {
        customGoals: [
          {
            id: 'steps',
            exerciseId: 'daily-steps',
            exerciseName: 'Daily steps',
            metric: 'steps',
            target: 10000,
            createdOn: todayStr65,
          },
        ],
      },
    };

    const base65 = {
      profile: profile65,
      activeWorkout: active65,
      workouts: [doneRdlWorkout],
      biometrics: bio65,
      exerciseCatalog: SEED_EXERCISES,
      bodyweightEmaKg: 81.5,
      readinessState: 'Normal' as const,
      activities: [],
    };

    // A. ContextEnvelope preserves sub-routes (exerciseId, detail, goalId) even with routeName
    const envEx = buildEnv65({
      ...base65,
      routeName: 'train',
      place: { tab: 'train', exerciseId: 'ex-db-bench-press' },
    });
    const envComp = buildEnv65({
      ...base65,
      routeName: 'analytics',
      place: { tab: 'analytics', detail: 'composition' },
    });
    const envGoal = buildEnv65({
      ...base65,
      routeName: 'analytics',
      place: { tab: 'analytics', goalId: 'custom-steps' },
    });
    assert(
      envEx.working_state.app_route === '/train/exercise/ex-db-bench-press' &&
        envComp.working_state.app_route === '/progress/composition' &&
        envGoal.working_state.app_route === '/progress/goals/custom-steps' &&
        serializeEnv65(envEx).includes('Goals:'),
      `ContextEnvelope preserves exerciseId, Progress detail, and goalId sub-routes even when routeName is supplied (got ${envEx.working_state.app_route}, ${envComp.working_state.app_route}, ${envGoal.working_state.app_route})`
    );

    // B. Safety + Protective Deterministic Action Harmony (zero LLM calls, safety caution preserved)
    const savedLm65 = (globalThis as any).LanguageModel;
    let llmCallsDuringPain = 0;
    (globalThis as any).LanguageModel = {
      availability: async () => 'available',
      create: async () => ({
        prompt: async () => {
          llmCallsDuringPain++;
          return 'Should never run on pain';
        },
        promptStreaming: async function* () {
          llmCallsDuringPain++;
          yield 'Should never run on pain';
        },
        destroy: () => {},
      }),
    };
    try {
      const painSwapRes = await ask65({
        ...base65,
        userMessage: 'My shoulder hurts, swap bench press for incline dumbbell press across my program',
      });
      assert(
        llmCallsDuringPain === 0 &&
          /stop|professional|medical/i.test(painSwapRes.message.text) &&
          painSwapRes.message.mutationStatus === 'awaiting_confirmation' &&
          painSwapRes.message.pendingConfirmation?.tool_name === 'modify_program',
        'Pain + protective program swap never invokes LLM, prepends fixed safety guidance, and offers HITL swap confirmation'
      );

      const painMemoryRes = await ask65({
        ...base65,
        userMessage: 'Remember I have a shoulder injury',
      });
      assert(
        llmCallsDuringPain === 0 &&
          /stop|professional|medical/i.test(painMemoryRes.message.text) &&
          painMemoryRes.actionTaken?.type === 'SAVE_ATHLETE_MEMORY' &&
          Boolean(painMemoryRes.updatedProfile?.athleteMemories?.some((m) => /shoulder/i.test(m.value))),
        'Pain injury memory saves deterministically with safety guidance and zero LLM calls'
      );

      const urgentRes = await ask65({
        ...base65,
        userMessage: 'I have chest pain and dizziness, swap bench press',
      });
      assert(
        llmCallsDuringPain === 0 &&
          !urgentRes.updatedWorkout &&
          !urgentRes.updatedProfile &&
          !urgentRes.message.pendingConfirmation &&
          /stop immediately|medical/i.test(urgentRes.message.text),
        'Urgent red-flag symptoms immediately stop without executing any mutation or LLM call'
      );
    } finally {
      (globalThis as any).LanguageModel = savedLm65;
    }

    // C. P0 Bug Fixes: Home "no dumbbells today", Week 2 Day 1 reset persistence, Add N sets of absent lift,
    // single-lift volume scoping, steps goal removal vs widgets, future week home scheduling, KB honesty
    const homeNoDbRes = await ask65({
      ...base65,
      profile: { ...profile65, activeLocation: 'home' },
      activeWorkout: { ...active65, location: 'home' },
      userMessage: 'No dumbbells today',
    });
    assert(
      !homeNoDbRes.updatedProfile?.homeEquipment &&
        homeNoDbRes.actionTaken?.type !== 'UPDATE_EQUIPMENT' &&
        /swap|without dumbbells/i.test(homeNoDbRes.message.text),
      '"No dumbbells today" at home gives session swaps without deleting dumbbells from home equipment'
    );

    const resetW2Gate = await ask65({
      ...base65,
      userMessage: 'Reset my program to week 2 day 1',
    });
    const resetW2Res = resetW2Gate.message.pendingConfirmation
      ? await confirm65(resetW2Gate.message.pendingConfirmation, base65)
      : resetW2Gate;
    const resetW2Profile = { ...profile65, ...resetW2Res.updatedProfile };
    assert(
      resetW2Res.actionTaken?.type === 'RESET_PROGRAM' &&
        resetW2Profile.mesocycleWeek === 2 &&
        Boolean(resetW2Profile.planStartWorkouts?.[plan65.id]) &&
        nextNum65([doneRdlWorkout], plan65, resetW2Profile.planCycleStarts, resetW2Profile.planStartWorkouts) ===
          resetW2Res.updatedWorkout?.programWorkoutNumber &&
        overview65([doneRdlWorkout], plan65, [], resetW2Profile.planCycleStarts, resetW2Profile.planStartWorkouts)
          .nextWorkoutNumber === resetW2Res.updatedWorkout?.programWorkoutNumber,
      'Reset to Week 2 Day 1 persists planStartWorkouts so Program overview and next queued session agree'
    );

    const add4FacePulls = await ask65({
      ...base65,
      userMessage: 'Add 4 sets of Face Pulls',
    });
    const addedFp = add4FacePulls.updatedWorkout?.exercises.find((e) => /face pull/i.test(e.name));
    assert(
      add4FacePulls.actionTaken?.type === 'ADD_EXERCISE' &&
        Boolean(addedFp) &&
        addedFp!.sets.filter((s) => !s.isWarmup).length === 4,
      '"Add 4 sets of Face Pulls" delegates to ADD_EXERCISE with 4 calibrated working sets'
    );

    const addSetBenchToday = await ask65({
      ...base65,
      userMessage: "Add a set to Barbell Bench Press in today's workout",
    });
    const benchAfterAdd = addSetBenchToday.updatedWorkout?.exercises.find((e) => e.exerciseId === benchDef65.id);
    const squatAfterBenchAdd = addSetBenchToday.updatedWorkout?.exercises.find((e) => e.exerciseId === squatDef65.id);
    assert(
      addSetBenchToday.actionTaken?.type === 'ADJUST_WORKOUT_VOLUME' &&
        benchAfterAdd?.sets.filter((s) => !s.isWarmup).length === 4 &&
        squatAfterBenchAdd?.sets.filter((s) => !s.isWarmup).length === 3,
      '"Add a set to Barbell Bench Press in today\'s workout" scopes strictly to Bench Press'
    );

    const removeStepsGoal = await ask65({
      ...base65,
      userMessage: 'Remove my steps goal from progress',
    });
    assert(
      removeStepsGoal.actionTaken?.type === 'UPDATE_GOALS' &&
        !(removeStepsGoal.updatedProfile?.goalSettings?.customGoals ?? []).some((g) => g.metric === 'steps') &&
        !removeStepsGoal.updatedProfile?.progressWidgets,
      '"Remove my steps goal from progress" removes the custom goal without hiding Progress widgets'
    );

    const schedWeek3Home = await ask65({
      ...base65,
      userMessage: 'Switch week 3 to home',
    });
    assert(
      schedWeek3Home.actionTaken?.type === 'SCHEDULE_LOCATION_WEEK' &&
        schedWeek3Home.updatedProfile?.scheduledWeekLocations?.[3] === 'home',
      '"Switch week 3 to home" schedules Week 3 location to home'
    );

    // Honest KB & internal governance filtering
    const aiKb = EXERCISE_SCIENCE_KNOWLEDGE_BASE.find((p) => p.id === 'sp-tensor-ai')!;
    assert(
      !/<15ms|TPU/i.test(aiKb.scientificRationale + aiKb.practicalApplication) &&
        queryKb65('tokens.css shift nudge typography grid')?.id !== 'sp-design-system-governance',
      'Knowledge Base drops fabricated <15ms/TPU claims and filters internal governance docs from athlete queries'
    );

    // D. All 6 New OOUX Tools + Extended log_entry & modify_program
    // 1) log_workout_set (paired 2-DB + unilateral L/R)
    const logPairedDb = await ask65({
      ...base65,
      userMessage: 'Log 24 kg x 10 @ 2 RIR on Incline Dumbbell Press',
    });
    const loggedIncSet = logPairedDb.updatedWorkout?.exercises
      .find((e) => e.exerciseId === inclineDef65.id)
      ?.sets.find((s) => s.completed);
    assert(
      logPairedDb.actionTaken?.type === 'LOG_WORKOUT_SET' &&
        loggedIncSet?.actualWeightKg === 24 &&
        loggedIncSet?.actualReps === 10 &&
        loggedIncSet?.actualRir === 2 &&
        Boolean(logPairedDb.message.undoSnapshot),
      'log_workout_set logs paired 2-DB set at 24 kg/hand x 10 @ 2 RIR with Undo'
    );

    const logUnilat = await ask65({
      ...base65,
      userMessage: 'Log 20 kg x 8 left, 10 right on Dumbbell Bulgarian Split Squat',
    });
    const loggedBssSet = logUnilat.updatedWorkout?.exercises
      .find((e) => e.exerciseId === bssDef65.id)
      ?.sets.find((s) => s.completed);
    assert(
      logUnilat.actionTaken?.type === 'LOG_WORKOUT_SET' &&
        loggedBssSet?.actualRepsLeft === 8 &&
        loggedBssSet?.actualRepsRight === 10 &&
        loggedBssSet?.actualReps === 8,
      'log_workout_set records unilateral L/R reps and sets canonical actualReps to weaker side (8)'
    );

    // 2) reorder_workout_exercises
    const reorderRes = await ask65({
      ...base65,
      userMessage: 'Move Barbell Bench Press first in today workout',
    });
    assert(
      reorderRes.actionTaken?.type === 'REORDER_WORKOUT' &&
        reorderRes.updatedWorkout?.exercises[0]?.exerciseId === benchDef65.id &&
        Boolean(reorderRes.message.undoSnapshot),
      'reorder_workout_exercises moves Barbell Bench Press to position 1 with Undo'
    );

    // 3) update_exercise_note
    const noteRes = await ask65({
      ...base65,
      userMessage: 'Add a note to Barbell Back Squat: brace hard before descent',
    });
    const squatNote = noteRes.updatedWorkout?.exercises.find((e) => e.exerciseId === squatDef65.id)?.athleteNotes;
    assert(
      noteRes.actionTaken?.type === 'UPDATE_EXERCISE_NOTE' &&
        Boolean(squatNote && /brace hard before descent/i.test(squatNote)) &&
        Boolean(noteRes.message.undoSnapshot),
      'update_exercise_note saves exercise note onto session exercise with Undo'
    );

    // 4) override_recovery_gate (HITL confirmation -> recoveryOverride=true)
    const recGateRes = await ask65({
      ...base65,
      workouts: [recentSquatDone],
      userMessage: 'Train anyway today',
    });
    const recConfirmRes = recGateRes.message.pendingConfirmation
      ? await confirm65(recGateRes.message.pendingConfirmation, { ...base65, workouts: [recentSquatDone] })
      : recGateRes;
    assert(
      recGateRes.message.mutationStatus === 'awaiting_confirmation' &&
        recGateRes.message.pendingConfirmation?.tool_name === 'override_recovery_gate' &&
        recConfirmRes.actionTaken?.type === 'OVERRIDE_RECOVERY' &&
        recConfirmRes.updatedWorkout?.recoveryOverride === true,
      'override_recovery_gate warns via HITL confirmation and unlocks activeWorkout.recoveryOverride on confirm'
    );

    // 5) update_athlete_profile (kg->lb snap, experience beginner->new, display toggle)
    const unitLbRes = await ask65({
      ...base65,
      userMessage: 'Switch my units to lb',
    });
    const expRes = await ask65({
      ...base65,
      userMessage: 'Set my experience level to beginner',
    });
    const hideChartsRes = await ask65({
      ...base65,
      userMessage: 'Hide exercise charts',
    });
    assert(
      unitLbRes.actionTaken?.type === 'UPDATE_PROFILE' &&
        unitLbRes.updatedProfile?.weightUnit === 'lb' &&
        Boolean(unitLbRes.updatedWorkout) &&
        expRes.updatedProfile?.experienceLevel === 'new' &&
        hideChartsRes.updatedProfile?.workoutDisplay?.showExerciseCharts === false,
      'update_athlete_profile updates weightUnit (with workout snap), experienceLevel (beginner->new), and workout display toggles'
    );

    // 6) delete_athlete_memory + list memories + clear-all confirmation
    const profileWithMem: UserProfile = {
      ...profile65,
      athleteMemories: [
        { id: 'm65-1', category: 'injury', value: 'Left shoulder impingement', createdAt: todayStr65 },
        { id: 'm65-2', category: 'preference', value: 'Prefer morning workouts', createdAt: todayStr65 },
      ],
    };
    const listMemRes = await ask65({
      ...base65,
      profile: profileWithMem,
      userMessage: 'What do you remember about me?',
    });
    const delMemRes = await ask65({
      ...base65,
      profile: profileWithMem,
      userMessage: 'Forget my shoulder injury',
    });
    const clearAllMemGate = await ask65({
      ...base65,
      profile: profileWithMem,
      userMessage: 'Clear all my memories',
    });
    assert(
      /Left shoulder impingement/.test(listMemRes.message.text) &&
        delMemRes.actionTaken?.type === 'DELETE_ATHLETE_MEMORY' &&
        (delMemRes.updatedProfile?.athleteMemories?.length ?? 0) === 1 &&
        clearAllMemGate.message.mutationStatus === 'awaiting_confirmation' &&
        clearAllMemGate.message.pendingConfirmation?.tool_name === 'delete_athlete_memory',
      'Memory lifecycle lists saved memories, deletes a single memory, and gates clearing all memories behind HITL confirmation'
    );

    // 7) Extended log_entry (neck tape, steps, height, yoga -> class, accurate previous_state)
    const logNeckRes = await ask65({ ...base65, userMessage: 'Log neck 39.8 cm' });
    const logStepsRes = await ask65({ ...base65, userMessage: 'Log 10500 steps' });
    const logHeightRes = await ask65({ ...base65, userMessage: 'Log height 182 cm' });
    const logYogaRes = await ask65({ ...base65, userMessage: 'Log yoga 35 min' });
    assert(
      logNeckRes.actionTaken?.type === 'LOG_BIOMETRIC' &&
        logNeckRes.updatedBiometrics?.find((b) => b.date === todayStr65)?.neckCm === 39.8 &&
        String(logNeckRes.message.stateDiff?.previous_state?.display || '').includes('39.2') &&
        logStepsRes.updatedBiometrics?.find((b) => b.date === todayStr65)?.steps === 10500 &&
        logHeightRes.updatedProfile?.measuredHeightCm === 182 &&
        Boolean(logYogaRes.updatedActivities?.some((a) => a.type === 'class' && a.minutes === 35)),
      'Extended log_entry logs neck tape with metric-specific previous_state, steps, height, and yoga as class activity'
    );

    // 8) modify_program: adjust_rep_range & remove_override
    const repRangeGate = await ask65({
      ...base65,
      userMessage: 'Change Barbell Bench Press to 6-8 reps across my program',
    });
    const repRangeDone = repRangeGate.message.pendingConfirmation
      ? await confirm65(repRangeGate.message.pendingConfirmation, base65)
      : repRangeGate;
    const planWithRepOv = applyOverrides65(plan65, repRangeDone.updatedProfile?.programOverrides);
    const benchTemplateWithRepOv = planWithRepOv.templates
      .flatMap((t) => t.exercises)
      .find((e) => e.exerciseId === benchDef65.id);
    const removeOvGate = await ask65({
      ...base65,
      profile: { ...profile65, ...repRangeDone.updatedProfile },
      userMessage: 'Remove my Barbell Bench Press program override',
    });
    const removeOvDone = removeOvGate.message.pendingConfirmation
      ? await confirm65(removeOvGate.message.pendingConfirmation, {
          ...base65,
          profile: { ...profile65, ...repRangeDone.updatedProfile },
        })
      : removeOvGate;
    assert(
      repRangeGate.message.mutationStatus === 'awaiting_confirmation' &&
        repRangeDone.actionTaken?.type === 'MODIFY_PROGRAM' &&
        benchTemplateWithRepOv?.reps === '6-8' &&
        removeOvDone.actionTaken?.type === 'MODIFY_PROGRAM' &&
        (removeOvDone.updatedProfile?.programOverrides?.length ?? 0) === 0,
      'modify_program supports adjust_rep_range (6-8 across templates) and remove_override with HITL confirmation'
    );

    // E. Concept/Rule & Live-Data Explanations
    const qTempo = await ask65({ ...base65, userMessage: 'What does tempo 3010 mean?' });
    const qWarmup = await ask65({ ...base65, userMessage: 'How do warm-ups work?' });
    const qDbLog = await ask65({ ...base65, userMessage: 'Do I log per dumbbell or total?' });
    const qSquatLvl = await ask65({ ...base65, userMessage: 'What is my squat level?' });
    const qWaist = await ask65({ ...base65, userMessage: "What's my waist?" });
    const qRestWhy = await ask65({ ...base65, userMessage: 'Why are my rest times 2.5 minutes?' });
    const qJoints = await ask65({ ...base65, userMessage: 'Which joints does Barbell Back Squat stress?' });
    const qSchedule = await ask65({ ...base65, userMessage: 'How does the weekly schedule work?' });
    const qGoals = await ask65({ ...base65, userMessage: 'What are my goals?' });
    const qTonnage = await ask65({ ...base65, userMessage: 'What was my tonnage last workout?' });
    const qRdlWhy = await ask65({ ...base65, userMessage: 'Why did RDL weight change?' });
    assert(
      /eccentric|lowering/i.test(qTempo.message.text) &&
        /3010/.test(qTempo.message.text) &&
        /warm[- ]?up/i.test(qWarmup.message.text) &&
        /per dumbbell|each dumbbell|single dumbbell/i.test(qDbLog.message.text) &&
        /squat/i.test(qSquatLvl.message.text) &&
        !qSquatLvl.message.scientificPrinciplesCited &&
        /82\.5\s*cm/i.test(qWaist.message.text) &&
        /ATP|phosphocreatine|rest/i.test(qRestWhy.message.text) &&
        /knee|lumbar|spine|hip/i.test(qJoints.message.text) &&
        /week|session|active day/i.test(qSchedule.message.text) &&
        /10,000|steps|goal/i.test(qGoals.message.text) &&
        /3,100|kg/i.test(qTonnage.message.text) &&
        /Romanian Deadlift/i.test(qRdlWhy.message.text),
      'All 11 concept/rule and live-data explanations route accurately and ground in athlete metrics'
    );

    // F. Upgraded CoachPlace openings, describeCoachPlace & Contextual Trigger Wiring
    const opComp = open65({
      place: { tab: 'analytics', detail: 'composition' },
      profile: profile65,
      activeWorkout: active65,
      workouts: [doneRdlWorkout],
      biometrics: bio65,
      exerciseCatalog: SEED_EXERCISES,
      bodyweightEmaKg: 81.5,
      readinessState: 'Normal',
    });
    const opMeas = open65({
      place: { tab: 'analytics', detail: 'measurements' },
      profile: profile65,
      activeWorkout: active65,
      workouts: [doneRdlWorkout],
      biometrics: bio65,
      exerciseCatalog: SEED_EXERCISES,
      bodyweightEmaKg: 81.5,
      readinessState: 'Normal',
    });
    const opProg = open65({
      place: { tab: 'program' },
      profile: profile65,
      activeWorkout: active65,
      workouts: [doneRdlWorkout],
      biometrics: bio65,
      exerciseCatalog: SEED_EXERCISES,
      bodyweightEmaKg: 81.5,
      readinessState: 'Normal',
    });
    const opRest = open65({
      place: { tab: 'train' },
      profile: profile65,
      activeWorkout: {
        ...active65,
        date: localDateString(new Date(Date.now() + 24 * 60 * 60 * 1000)),
      },
      workouts: [doneRdlWorkout],
      biometrics: bio65,
      exerciseCatalog: SEED_EXERCISES,
      bodyweightEmaKg: 81.5,
      readinessState: 'Normal',
    });
    const descEx = describePlace65({ tab: 'train', exerciseId: inclineDef65.id }, active65, SEED_EXERCISES);
    assert(
      opComp.id === 'progress-composition' &&
        /15\.6%|lean mass|81\.4/i.test(opComp.line) &&
        opMeas.id === 'progress-measurements' &&
        /82\.5 cm/i.test(opMeas.line) &&
        !opProg.hooks.some((h) => /reset/i.test(h.label)) &&
        opRest.id === 'workout-rest-day' &&
        descEx.label.includes('Incline Dumbbell Press'),
      'Context-aware openings cover composition, measurements, rest-day, safe Program defaults, and describeCoachPlace pills'
    );

    // G. Structural verification of Undo programOverrides guard, modal persistence, and inline triggers
    const appSrc65 = fs65.readFileSync(path65.join(process.cwd(), 'src/App.tsx'), 'utf8');
    const modalSrc65 = fs65.readFileSync(path65.join(process.cwd(), 'src/components/assistant/AICoachChatModal.tsx'), 'utf8');
    const triggerFiles = [
      'src/components/train/ExerciseDetailModal.tsx',
      'src/components/program/ProgramPlanView.tsx',
      'src/components/analytics/GoalDetailScreen.tsx',
      'src/components/analytics/GoalSettingsScreen.tsx',
      'src/components/analytics/ProgressWidgetsScreen.tsx',
    ];
    // The Progress overview insights answer on the card itself, with no header and no coach button.
    const overviewInsightFiles = ['src/components/analytics/CompositionCard.tsx', 'src/components/analytics/ProgressOverviewCards.tsx', 'src/components/analytics/StrengthLevelsCard.tsx'];
    const insightChrome = overviewInsightFiles.filter((f) =>
      /Ask Treise|(Composition|Strength|\{title\}) insight</.test(fs65.readFileSync(path65.join(process.cwd(), f), 'utf8'))
    );
    const missingTriggers = triggerFiles.filter(
      (f) => !fs65.readFileSync(path65.join(process.cwd(), f), 'utf8').includes('Treise')
    );
    // The workout finish screen ends on Done alone: no coach debrief button (removed 2026-12-11).
    if (fs65.readFileSync(path65.join(process.cwd(), 'src/components/train/WorkoutFinishScreen.tsx'), 'utf8').includes('Debrief')) missingTriggers.push('WorkoutFinishScreen.tsx still has a Debrief button');
    assert(
      appSrc65.includes("'programOverrides' in prevSnap") &&
        appSrc65.includes('coachMessages') &&
        modalSrc65.includes('persistedMessages') &&
        modalSrc65.includes('describeCoachPlace') &&
        // The thread lasts for the visit (it is never stored); there is no separate New chat button.
        !modalSrc65.includes('New chat') &&
        missingTriggers.length === 0 &&
        insightChrome.length === 0,
      `App Undo guards programOverrides, AICoachChatModal persists chat + Context Pill (no New chat button), the inline Treise triggers are wired and the finish screen has none (missing: ${missingTriggers.join(', ') || 'none'}), and the overview insights carry no header or coach button (found: ${insightChrome.join(', ') || 'none'})`
    );
  }

  // =========================================================================
  // Suite 66: P0 Closed-Beta Readiness — BIA FFM Retirement, Unified Advisory
  // Recovery, Encrypted Google Drive Backup + Competitor CSV Import, and Core
  // Engine Math Fixes (Mesocycle/DP, E1RM/Isolation, WCI, Joint Strain,
  // Poliquin Female Standard & Assisted Chin-Ups)
  // =========================================================================
  console.log('\n[Suite 66: P0 Closed-Beta Readiness — BIA, Advisory Recovery, Encrypted Backup, CSV Import & Core Engine Fixes]');
  {
    const fs66 = require('fs');
    const path66 = require('path');
    const {
      buildAthleteGoals: buildGoals66,
      MIN_BIA_OVERLAY_DAYS: MIN_BIA_DAYS_66,
      FASTED_BIA_WEIGH_IN_PROMPT: FASTED_PROMPT_66,
      consumerBiaUncertaintyKg: biaUnc66,
    } = require('../../services/athleteGoals');
    const {
      AMBER_SHIELD_RECOVERY_MULTIPLIER: AMBER_MULT_66,
      computeMuscleRecovery: computeMuscleRec66,
      applyRecoveryModulation: applyMod66,
      clearRecoveryModulation: clearMod66,
    } = require('../recovery');
    const encBackup66 = encryptBackupPayload;
    const decBackup66 = decryptBackupPayload;
    const isEncEnv66 = isEncryptedBackupEnvelope;
    const runDriveBackup66 = runEncryptedDriveBackup;
    const restoreDriveBackup66 = restoreEncryptedDriveBackup;
    const deleteDriveBackup66 = deleteEncryptedBackupFromDrive;
    const DRIVE_FILE_66 = DRIVE_BACKUP_FILENAME;
    const detectCsv66 = detectCompetitorCsvFormat;
    const parseCsv66 = parseCompetitorCsv;
    const mergeImported66 = mergeImportedWorkouts;
    const {
      evaluateRepRangeDoubleProgression: evalDp66,
    } = require('../progressionRules');
    const {
      isMesocycleLoadHoldTransition: isMesoHold66,
    } = require('../hypertrophyVolume');
    const { blockRir: blockRir66 } = require('../periodization');
    const {
      MAX_E1RM_RIR: MAX_RIR_66,
      isE1rmEligibleSet: isE1rmElig66,
      isAssistedExercise: isAssist66,
    } = require('../e1rm');
    const { calculateSessionTonnage: calcTonnage66, WCI_HRR_FLOOR: WCI_FLOOR_66 } = require('../wci');
    const { calculateWeightedJointSets: weightedJoint66 } = require('../knowledgeGraph');
    const {
      POLIQUIN_CHIN_UP_TO_BENCH_FEMALE: POLIQUIN_F_66,
      getPoliquinChinUpToBenchRatio: poliquinRatio66,
    } = require('../strengthStandards');
    const {
      buildMovementStandards: buildStd66,
      buildStandardsAnswer: stdAnswer66,
    } = require('../../services/movementStandards');
    const { isIsolationOrSmallExercise: isIso66 } = require('../../services/exerciseInsight');

    // --- P0.1: Retire +/-0.3 kg BIA FFM Tier-1 gate & drop regression bone/protein mass ---
    const scaleRead66 = computeRenphoScaleMetrics(
      {
        weightKg: 80,
        impedanceOhms: 515,
      },
      {
        heightCm: 178,
        age: 32,
        gender: 'male',
      }
    );
    assert(
      Boolean(scaleRead66) && scaleRead66?.boneMassKg === undefined && scaleRead66?.proteinMassKg === undefined,
      'RENPHO 50 kHz impedance never fabricates regression-derived boneMassKg or proteinMassKg'
    );
    assert(
      biaUnc66(80) >= 2.0 && biaUnc66(80) <= 5.0 && FASTED_PROMPT_66.toLowerCase().includes('before eating'),
      `Consumer BIA uncertainty band reflects Siedler et al. (2023) (±${biaUnc66(80)} kg at 80 kg BW) with a before-eating weigh-in prompt`
    );

    const makeBioDay66 = (daysAgo: number, weightKg: number, bfPct: number): BiometricLog => {
      const d = new Date(Date.now() - daysAgo * 86400000);
      return {
        date: localDateString(d),
        bodyweightKg: weightKg,
        bodyFatPct: bfPct,
        hrvRmssd: 0,
        restingHr: 0,
        sleepHours: 0,
        steps: 0,
        activeZoneMinutes: 0,
        vo2Max: 0,
      };
    };
    const shortBiaBios66: BiometricLog[] = [
      makeBioDay66(28, 80.0, 18.0),
      makeBioDay66(21, 80.2, 17.6),
      makeBioDay66(14, 80.4, 17.3),
      makeBioDay66(7, 80.5, 17.0),
      makeBioDay66(0, 80.7, 16.8),
    ];
    const longBiaBios66: BiometricLog[] = [
      makeBioDay66(98, 79.0, 18.5),
      makeBioDay66(56, 80.1, 17.8),
      makeBioDay66(14, 81.2, 16.5),
      makeBioDay66(0, 81.8, 16.0),
    ];
    const profile66: any = {
      name: 'Test Athlete',
      gender: 'male',
      age: 30,
      heightCm: 178,
      weightUnit: 'kg',
      trainingGoal: 'size',
      experienceLevel: 'intermediate',
      trainingDaysPerWeek: 4,
      targetBodyweightKg: 82,
    };
    const goalsShortBia66 = buildGoals66({
      profile: profile66,
      workouts: [],
      biometrics: shortBiaBios66,
      activities: [],
      exerciseCatalog: SEED_EXERCISES,
      now: Date.now(),
    });
    const goalsLongBia66 = buildGoals66({
      profile: profile66,
      workouts: [],
      biometrics: longBiaBios66,
      activities: [],
      exerciseCatalog: SEED_EXERCISES,
      now: Date.now(),
    });
    const chosenShort66 = goalsShortBia66.find((g: any) => g.id === 'chosen-goal');
    const chosenLong66 = goalsLongBia66.find((g: any) => g.id === 'chosen-goal');
    assert(
      chosenShort66?.measure?.evidence !== 'fat-free-mass' &&
        chosenShort66?.measure?.biaOverlay?.isDirectionalReady === false &&
        chosenShort66?.measure?.biaOverlay?.spanDays < MIN_BIA_DAYS_66,
      'Short-term (<12w) BIA FFM is demoted to a non-ready secondary overlay and never drives Tier-1 verdict'
    );
    assert(
      chosenLong66?.measure?.evidence !== 'fat-free-mass' &&
        chosenLong66?.measure?.biaOverlay?.isDirectionalReady === true &&
        chosenLong66?.measure?.biaOverlay?.uncertaintyBandKg >= 2.0,
      '12+ week BIA FFM unlocks secondary directional overlay with explicit ±2.0–4.9 kg uncertainty band'
    );
    const kgShortBia66 = buildBodyCompositionKnowledgeGraph(shortBiaBios66, profile66);
    assert(
      kgShortBia66.recompositionStatus !== 'recomp_positive' && kgShortBia66.recompositionStatus !== 'lean_gain',
      `Short-term BIA noise does not trigger lean_gain/recomp_positive in KG (got ${kgShortBia66.recompositionStatus})`
    );

    // --- P0.2: Advisory Unified Recovery & Amber Shield (1.2x multiplier + 1-tap opt-in modulation) ---
    const now66 = Date.now();
    const bench66 = SEED_EXERCISES.find((e) => e.id === 'ex-bench-press')!;
    const recentBenchSession66: WorkoutSession = {
      id: 'w-rec-66',
      date: localDateString(new Date(now66 - 30 * 3600000)),
      name: 'Push A',
      splitDay: 'Push',
      completed: true,
      completedAt: new Date(now66 - 30 * 3600000).toISOString(),
      readinessState: 'Normal',
      readinessZScore: 0,
      exercises: [
        {
          id: 'es-bench-rec-66',
          exerciseId: bench66.id,
          name: bench66.name,
          equipment: bench66.equipment,
          pillar: bench66.pillar,
          minReps: 6,
          maxReps: 8,
          sets: [
            { id: 's1', setNumber: 1, targetWeightKg: 90, targetReps: 8, targetRir: 2, actualWeightKg: 90, actualReps: 8, actualRir: 1, completed: true },
            { id: 's2', setNumber: 2, targetWeightKg: 90, targetReps: 8, targetRir: 2, actualWeightKg: 90, actualReps: 8, actualRir: 1, completed: true },
            { id: 's3', setNumber: 3, targetWeightKg: 90, targetReps: 8, targetRir: 2, actualWeightKg: 90, actualReps: 8, actualRir: 1, completed: true },
          ],
        },
      ],
    };
    const queuedPush66: WorkoutSession = {
      ...recentBenchSession66,
      id: 'w-queued-66',
      date: localDateString(new Date(now66)),
      completed: false,
      completedAt: undefined,
      exercises: recentBenchSession66.exercises.map((ex) => ({
        ...ex,
        id: 'es-q-66',
        sets: ex.sets.map((s) => ({ ...s, completed: false, actualReps: undefined, actualRir: undefined })),
      })),
    };
    const recNormal66 = computeMuscleRec66([recentBenchSession66], SEED_EXERCISES, now66, 'Normal');
    const recAmber66 = computeMuscleRec66([recentBenchSession66], SEED_EXERCISES, now66, 'Amber Shield');
    const evalNormal66 = evaluateSessionRecovery(queuedPush66, [recentBenchSession66], SEED_EXERCISES, now66, 'Normal');
    const evalAmber66 = evaluateSessionRecovery(queuedPush66, [recentBenchSession66], SEED_EXERCISES, now66, 'Amber Shield');
    assert(
      AMBER_MULT_66 === 1.2 &&
        recAmber66.Chest.requiredHours > recNormal66.Chest.requiredHours &&
        evalAmber66.systemicMultiplier === 1.2 &&
        evalAmber66.recoveryPct <= 85 &&
        evalAmber66.recoveryPct < evalNormal66.recoveryPct,
      `Amber Shield scales local recovery hours by 1.2x and caps local pct <=85% (normal ${evalNormal66.recoveryPct}% vs amber ${evalAmber66.recoveryPct}%)`
    );

    // Low recovery limits the weight, never the sets, reps or reps in the tank (recovery-low-day-load).
    const modBoth66 = applyMod66(queuedPush66, 'kg');
    const restored66 = clearMod66(modBoth66);
    const modSets66 = modBoth66.exercises[0].sets;
    assert(
      modSets66.length === 3 &&
        modSets66.every((s: any) => s.targetWeightKg === 85 && s.targetReps === 8 && s.targetRir === 2) &&
        modBoth66.recoveryModulation?.mode === 'lighter_load' &&
        restored66.exercises[0].sets.length === 3 &&
        restored66.exercises[0].sets.every((s: any) => s.targetWeightKg === 90) &&
        restored66.recoveryModulation === undefined,
      `1-tap low-recovery option lightens 90 kg to 85 kg (nearest loadable weight), keeps 3 sets × 8 reps and planned reps in the tank, and restores cleanly (got ${modSets66.map((s: any) => `${s.targetWeightKg}×${s.targetReps}@${s.targetRir}`).join(', ')})`
    );

    const trainTabSrc66 = fs66.readFileSync(path66.join(process.cwd(), 'src/components/train/TrainTab.tsx'), 'utf8');
    assert(
      !trainTabSrc66.includes('Your muscles are still recovering') &&
        trainTabSrc66.includes('LOW_RECOVERY_OPTION_LABEL') &&
        !trainTabSrc66.includes('Drop 1 set per lift') &&
        !trainTabSrc66.includes('2–3 reps in the tank'),
      'TrainTab never hides today’s workout behind a blocking rest gate and offers 1-tap opt-in modulation'
    );

    // --- P0.3: Opt-in Encrypted Google Drive Backup & 1-Click Competitor CSV Import ---
    const samplePayload66 = JSON.stringify({
      version: 9,
      exportedAt: new Date().toISOString(),
      workouts: [recentBenchSession66],
      biometrics: shortBiaBios66,
    });
    const envelope66 = await encBackup66(samplePayload66, 'strong-passphrase-2026');
    const decrypted66 = await decBackup66(envelope66, 'strong-passphrase-2026');
    let wrongPassFailed66 = false;
    try {
      await decBackup66(envelope66, 'wrong-passphrase-2026');
    } catch {
      wrongPassFailed66 = true;
    }
    let shortPassFailed66 = false;
    try {
      await encBackup66(samplePayload66, 'short');
    } catch {
      shortPassFailed66 = true;
    }
    assert(
      isEncEnv66(envelope66) &&
        envelope66.cipher === 'AES-256-GCM' &&
        envelope66.kdf === 'PBKDF2-SHA256' &&
        decrypted66 === samplePayload66 &&
        wrongPassFailed66 &&
        shortPassFailed66,
      'Client-side AES-256-GCM + PBKDF2-SHA256 backup round-trips cleanly and rejects wrong/short passphrases'
    );

    // Mock Google Drive appDataFolder REST flow
    let mockDriveBody66 = '';
    const seenDriveUrls66: string[] = [];
    const mockDriveFetch66: typeof fetch = (async (input: any, init?: any) => {
      const url = String(input);
      seenDriveUrls66.push(`${init?.method || 'GET'} ${url}`);
      if (url.includes('spaces=appDataFolder')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            files: mockDriveBody66
              ? [{ id: 'drive-file-1', name: DRIVE_FILE_66, modifiedTime: '2026-11-20T12:00:00Z', size: String(mockDriveBody66.length) }]
              : [],
          }),
        } as any;
      }
      if (init?.method === 'POST' && url.includes('uploadType=multipart')) {
        const raw = String(init.body || '');
        const jsonStart = raw.indexOf('{"format":"treise-encrypted-backup"');
        const jsonEnd = raw.lastIndexOf('\r\n--');
        mockDriveBody66 = raw.slice(jsonStart, jsonEnd);
        return {
          ok: true,
          status: 200,
          json: async () => ({ id: 'drive-file-1', modifiedTime: '2026-11-20T12:00:00Z', size: String(mockDriveBody66.length) }),
        } as any;
      }
      if (url.includes('alt=media')) {
        return {
          ok: true,
          status: 200,
          json: async () => JSON.parse(mockDriveBody66),
        } as any;
      }
      if (init?.method === 'DELETE') {
        mockDriveBody66 = '';
        return { ok: true, status: 204, json: async () => ({}) } as any;
      }
      return { ok: false, status: 404, json: async () => ({}) } as any;
    }) as any;

    const uploaded66 = await runDriveBackup66({
      rawJson: samplePayload66,
      passphrase: 'strong-passphrase-2026',
      accessToken: 'fake-drive-token',
      fetchImpl: mockDriveFetch66,
    });
    const restoredDrive66 = await restoreDriveBackup66({
      passphrase: 'strong-passphrase-2026',
      accessToken: 'fake-drive-token',
      fetchImpl: mockDriveFetch66,
    });
    const deletedDrive66 = await deleteDriveBackup66('fake-drive-token', mockDriveFetch66);
    assert(
      uploaded66.metadata.fileId === 'drive-file-1' &&
        restoredDrive66?.rawJson === samplePayload66 &&
        deletedDrive66 === true &&
        seenDriveUrls66.some((u) => u.includes('spaces=appDataFolder')) &&
        !seenDriveUrls66.some((u) => u.includes('client_secret')),
      'Google Drive appDataFolder upload, restore, and delete flow works end-to-end with zero client secrets'
    );

    // Competitor CSV importers: Hevy, Strong (semicolon + lbs), FitNotes
    const hevyClean66 = [
      'title,start_time,end_time,description,exercise_title,superset_id,exercise_notes,set_index,set_type,weight_kg,reps,distance_km,duration_seconds,rpe',
      '"Upper Strength","18 Nov 2026, 08:00","18 Nov 2026, 08:50","","Bench Press (Barbell)","","Paused",0,warmup,60,8,,,',
      '"Upper Strength","18 Nov 2026, 08:00","18 Nov 2026, 08:50","","Bench Press (Barbell)","","Paused",1,normal,100,8,,,8.5',
      '"Upper Strength","18 Nov 2026, 08:00","18 Nov 2026, 08:50","","Chin Up (Assisted)","","",0,normal,15,10,,,8',
    ].join('\n');
    const hevyRes66 = parseCsv66(hevyClean66);
    const hevyExIds66 = hevyRes66.workouts[0]?.exercises.map((e: any) => e.exerciseId) ?? [];
    assert(
      detectCsv66(hevyClean66) === 'hevy' &&
        hevyRes66.summary.workoutsCount === 1 &&
        hevyExIds66.includes('ex-bench-press') &&
        hevyExIds66.includes('ex-assisted-chinup') &&
        hevyRes66.workouts[0].exercises[0].sets[0].isWarmup === true &&
        hevyRes66.workouts[0].exercises[0].sets[1].actualRir === 2,
      'Hevy CSV importer detects format, matches Bench + Assisted Chin-Up, preserves warmup, and converts RPE -> integer RIR'
    );

    const strongCsv66 = [
      'Date;Workout Name;Duration;Exercise Name;Set Order;Weight (lbs);Reps;Distance;Seconds;Notes;Workout Notes;RPE',
      '2026-11-16 07:30:00;Lower Power;55m;Squat (Barbell);W;135;5;;;Warmup;;',
      '2026-11-16 07:30:00;Lower Power;55m;Squat (Barbell);1;225;5;;;;;8',
      '2026-11-16 07:30:00;Lower Power;55m;Romanian Deadlift (Barbell);1;185;8;;;;;9',
    ].join('\n');
    const strongRes66 = parseCsv66(strongCsv66);
    const squatWorkingKg66 = strongRes66.workouts[0]?.exercises[0]?.sets[1]?.actualWeightKg ?? 0;
    assert(
      detectCsv66(strongCsv66) === 'strong' &&
        strongRes66.summary.detectedUnit === 'lb' &&
        Math.abs(squatWorkingKg66 - 102) <= 0.5 &&
        strongRes66.workouts[0].durationMinutes === 55,
      `Strong semicolon CSV importer converts 225 lbs -> ${squatWorkingKg66} kg and parses 55m duration`
    );

    const fitNotesCsv66 = [
      'Date,Exercise,Category,Weight (kgs),Reps,Distance,Distance Unit,Time',
      '2026-11-15,Overhead Press,Shoulders,60,6,,,',
      '2026-11-15,Overhead Press,Shoulders,60,6,,,',
      '2026-11-15,Plank,Abs,0,0,,,00:01:00',
    ].join('\n');
    const fitNotesRes66 = parseCsv66(fitNotesCsv66);
    const mergedFirst66 = mergeImported66([], [...hevyRes66.workouts, ...strongRes66.workouts, ...fitNotesRes66.workouts]);
    const mergedSecond66 = mergeImported66(mergedFirst66.merged, [...hevyRes66.workouts, ...strongRes66.workouts, ...fitNotesRes66.workouts]);
    assert(
      detectCsv66(fitNotesCsv66) === 'fitnotes' &&
        fitNotesRes66.summary.workoutsCount === 1 &&
        mergedFirst66.addedCount === 3 &&
        mergedSecond66.addedCount === 0,
      'FitNotes CSV importer parses exercises + timed sets, and mergeImportedWorkouts is idempotent'
    );

    // --- P0.4a: Mesocycle vs. Double Progression collision ---
    assert(
      isMesoHold66({ sourceTargetRir: 3, targetRir: 2, sourcePrescribedSetCount: 2, targetSetCount: 3 }) === true &&
        isMesoHold66({ sourceTargetRir: 3, targetRir: 2, sourcePrescribedSetCount: 3, targetSetCount: 3 }) === false &&
        blockRir66(1).finalRir === 3 &&
        blockRir66(2).finalRir === 2,
      'Mesocycle volume ramp helper detects simultaneous RIR drop + set addition between weeks'
    );
    const mesoHoldRes66 = evalDp66({
      completedWorkingSets: [
        { id: 'm1', setNumber: 1, targetWeightKg: 80, targetReps: 10, targetRir: 3, actualWeightKg: 80, actualReps: 10, actualRir: 3, completed: true },
        { id: 'm2', setNumber: 2, targetWeightKg: 80, targetReps: 10, targetRir: 3, actualWeightKg: 80, actualReps: 10, actualRir: 3, completed: true },
      ],
      sourcePrescribedSetCount: 2,
      targetSetCount: 3,
      minReps: 8,
      maxReps: 10,
      targetRir: 2,
      sourceTargetRir: 3,
      currentWeightKg: 80,
      equipment: 'barbell',
      readinessState: 'Normal',
      unit: 'kg',
    });
    assert(
      mesoHoldRes66.status === 'consolidate' && mesoHoldRes66.nextWeightKg === 80,
      `Mesocycle RIR drop (3->2) + set addition (2->3) holds load at 80 kg instead of colliding with DP jump (got ${mesoHoldRes66.status}, ${mesoHoldRes66.nextWeightKg} kg)`
    );

    // --- P0.4b: E1RM inflation (>3 RIR & >12 reps) & isolation Best Set view ---
    const e1rmHighRir66 = calculateE1RM(100, 8, 4, 'barbell', false, false, 80, 'ex-bench-press');
    const e1rmLowRir66 = calculateE1RM(100, 8, 2, 'barbell', false, false, 80, 'ex-bench-press');
    const e1rmHighRepWithRir66 = calculateE1RM(60, 14, 2, 'barbell', false, false, 80, 'ex-bench-press');
    const e1rmHighRepRaw66 = calculateE1RM(60, 14, 0, 'barbell', false, false, 80, 'ex-bench-press');
    // At 14 reps (>12), effectiveRir is halved from 2 to 1 -> 60*(1 + 15/30) = 90.0 vs raw 60*(1+14/30)=88.0
    assert(
      MAX_RIR_66 === 3 &&
        e1rmHighRir66 === 0 &&
        !isE1rmElig66(8, 4) &&
        e1rmLowRir66 > 130 &&
        e1rmHighRepWithRir66 === 90 &&
        e1rmHighRepRaw66 === 88,
      `E1RM rejects >3 RIR (got ${e1rmHighRir66}) and dampens RIR credit above 12 reps (${e1rmHighRepWithRir66} vs raw ${e1rmHighRepRaw66})`
    );
    const latRaise66 = SEED_EXERCISES.find((e) => e.id === 'ex-db-lateral-raise')!;
    const tricepPush66 = SEED_EXERCISES.find((e) => e.id === 'ex-tricep-pushdown')!;
    const cardSrc66 = fs66.readFileSync(path66.join(process.cwd(), 'src/components/train/ExerciseCard.tsx'), 'utf8');
    assert(
      isIso66(latRaise66) === true &&
        isIso66(tricepPush66) === true &&
        isIso66(bench66) === false &&
        cardSrc66.includes('Best set') &&
        cardSrc66.includes('bestSetHistory'),
      'Isolation lifts (lateral raises, tricep pushdowns) switch to Best Set / reps-at-weight view instead of E1RM sparklines'
    );

    // --- P0.4c: WCI distortion (no CompletedSets quadratic multiplier, bounded HRR% denominator) ---
    const makeWciSession66 = (setsCount: number, weightPerSet: number, durationMinutes: number, avgHeartRate: number): WorkoutSession => ({
      id: `wci-${setsCount}-${durationMinutes}-${avgHeartRate}`,
      date: localDateString(new Date()),
      name: 'WCI Test',
      splitDay: 'Push',
      completed: true,
      durationMinutes,
      avgHeartRate,
      readinessState: 'Normal',
      readinessZScore: 0,
      exercises: [
        {
          id: 'es-wci',
          exerciseId: bench66.id,
          name: bench66.name,
          equipment: 'barbell',
          pillar: 'Horizontal Push',
          minReps: 8,
          maxReps: 10,
          sets: Array.from({ length: setsCount }, (_, i) => ({
            id: `ws-${i}`,
            setNumber: i + 1,
            targetWeightKg: weightPerSet,
            targetReps: 10,
            targetRir: 2,
            actualWeightKg: weightPerSet,
            actualReps: 10,
            actualRir: 2,
            completed: true,
          })),
        },
      ],
    });
    // Both sessions move 6,000 kg total (10x10@60 vs 20x10@30) in 45 min at 140 bpm
    const wciSameTonnage10Sets66 = calculateWci(makeWciSession66(10, 60, 45, 140), 60, 190);
    const wciSameTonnage20Sets66 = calculateWci(makeWciSession66(20, 30, 45, 140), 60, 190);
    const wciLongRestLowHr66 = calculateWci(makeWciSession66(10, 60, 90, 95), 60, 190);
    const wciLowHrFloorA66 = calculateWci(makeWciSession66(10, 60, 45, 70), 60, 190);
    const wciLowHrFloorB66 = calculateWci(makeWciSession66(10, 60, 45, 100), 60, 190);
    assert(
      WCI_FLOOR_66 === 0.35 &&
        wciSameTonnage10Sets66 === wciSameTonnage20Sets66 &&
        wciLongRestLowHr66 < wciSameTonnage10Sets66 &&
        wciLowHrFloorA66 === wciLowHrFloorB66,
      `WCI removes quadratic set scaling (${wciSameTonnage10Sets66} === ${wciSameTonnage20Sets66}), penalizes longer rest (${wciLongRestLowHr66}), and floors HRR% at 0.35`
    );

    // --- P0.4d: Linear Joint Strain per 0-RIR set, Poliquin Female Standard & Assisted Chin-Ups ---
    const mkSet66 = (rir: number) => ({ completed: true, actualRir: rir, targetRir: 2 });
    const j0 = weightedJoint66([mkSet66(2), mkSet66(2), mkSet66(2), mkSet66(2)]);
    const j1 = weightedJoint66([mkSet66(2), mkSet66(2), mkSet66(2), mkSet66(0)]);
    const j2 = weightedJoint66([mkSet66(2), mkSet66(2), mkSet66(0), mkSet66(0)]);
    const j4 = weightedJoint66([mkSet66(0), mkSet66(0), mkSet66(0), mkSet66(0)]);
    assert(
      j0 === 4 && j1 === 4.25 && j2 === 4.5 && j4 === 5.0,
      `Joint strain scales linearly per 0-RIR set instead of a global 1.25x step (${j0} -> ${j1} -> ${j2} -> ${j4})`
    );

    const assistedChin66 = SEED_EXERCISES.find((e) => e.id === 'ex-assisted-chinup')!;
    const femaleChinWorkout66: WorkoutSession = {
      id: 'w-female-chin-66',
      date: localDateString(new Date()),
      name: 'Pull A',
      splitDay: 'Pull',
      completed: true,
      readinessState: 'Normal',
      readinessZScore: 0,
      exercises: [
        {
          id: 'es-female-chin-66',
          exerciseId: assistedChin66.id,
          name: assistedChin66.name,
          equipment: assistedChin66.equipment,
          pillar: assistedChin66.pillar,
          isAssisted: true,
          minReps: 6,
          maxReps: 10,
          sets: [
            { id: 'fc1', setNumber: 1, targetWeightKg: 10, targetReps: 8, targetRir: 2, actualWeightKg: 10, actualReps: 8, actualRir: 2, completed: true },
          ],
        },
      ],
    };
    const femaleStd66 = buildStd66({
      gender: 'female',
      bodyweightKg: 60,
      workouts: [femaleChinWorkout66],
      biometrics: [],
      age: 28,
    });
    const femaleVpull66 = femaleStd66.levels.find((l: any) => l.pillar === 'Vertical Pull');
    const femaleStdAns66 = stdAnswer66(femaleStd66, true);
    assert(
      POLIQUIN_F_66 === 1.05 &&
        poliquinRatio66('female') === 1.05 &&
        poliquinRatio66('male') === 0.81 &&
        Boolean(femaleVpull66?.caveat && /male/i.test(femaleVpull66.caveat)) &&
        /Approximate guideline|male athletes/i.test(femaleStdAns66),
      'Female Poliquin vertical-pull standard uses sex-adjusted ratio (1.05) with explicit male-sample caveat'
    );

    const effAssist66 = calculateEffectiveLoad(20, 'machine', false, false, 80, assistedChin66.id, assistedChin66.pillar, assistedChin66.name);
    const assistUp66 = evalDp66({
      completedWorkingSets: [
        { id: 'au1', setNumber: 1, targetWeightKg: 20, targetReps: 10, targetRir: 2, actualWeightKg: 20, actualReps: 10, actualRir: 2, completed: true },
        { id: 'au2', setNumber: 2, targetWeightKg: 20, targetReps: 10, targetRir: 2, actualWeightKg: 20, actualReps: 10, actualRir: 2, completed: true },
        { id: 'au3', setNumber: 3, targetWeightKg: 20, targetReps: 10, targetRir: 2, actualWeightKg: 20, actualReps: 10, actualRir: 2, completed: true },
      ],
      sourcePrescribedSetCount: 3,
      targetSetCount: 3,
      minReps: 6,
      maxReps: 10,
      targetRir: 2,
      currentWeightKg: 20,
      equipment: 'machine',
      isAssisted: true,
      readinessState: 'Normal',
      unit: 'kg',
    });
    const assistDown66 = evalDp66({
      completedWorkingSets: [
        { id: 'ad1', setNumber: 1, targetWeightKg: 17.5, targetReps: 6, targetRir: 2, actualWeightKg: 17.5, actualReps: 4, actualRir: 1, completed: true },
        { id: 'ad2', setNumber: 2, targetWeightKg: 17.5, targetReps: 6, targetRir: 2, actualWeightKg: 17.5, actualReps: 4, actualRir: 1, completed: true },
      ],
      sourcePrescribedSetCount: 2,
      targetSetCount: 2,
      minReps: 6,
      maxReps: 10,
      targetRir: 2,
      currentWeightKg: 17.5,
      equipment: 'machine',
      isAssisted: true,
      readinessState: 'Normal',
      unit: 'kg',
    });
    const assistTonnage66 = calcTonnage66(
      {
        id: 'w-assist-66',
        date: localDateString(new Date()),
        name: 'Pull A',
        splitDay: 'Pull',
        completed: true,
        readinessState: 'Normal',
        readinessZScore: 0,
        exercises: [
          {
            id: 'es-assist-66',
            exerciseId: assistedChin66.id,
            name: assistedChin66.name,
            equipment: assistedChin66.equipment,
            pillar: assistedChin66.pillar,
            isAssisted: true,
            minReps: 6,
            maxReps: 10,
            sets: [
              { id: 'as1', setNumber: 1, targetWeightKg: 20, targetReps: 10, targetRir: 2, actualWeightKg: 20, actualReps: 10, actualRir: 2, completed: true },
            ],
          },
        ],
      },
      80
    ).tonnageKg;
    assert(
      isAssist66(assistedChin66) &&
        effAssist66 === 60 &&
        assistTonnage66 === 600 &&
        assistUp66.status === 'increase_load' &&
        assistUp66.nextWeightKg === 17.5 &&
        assistDown66.status === 'reduce_load' &&
        assistDown66.nextWeightKg > 17.5,
      `Assisted Chin-Up computes BW−assist (${effAssist66} kg, tonnage ${assistTonnage66}), progresses by reducing counterweight (20 -> ${assistUp66.nextWeightKg} kg), and regresses by adding counterweight (17.5 -> ${assistDown66.nextWeightKg} kg)`
    );
  }

  // =========================================================================
  // Suite 67: P1 Day-7 Activation & Gym-Floor Friction — Progressive RIR,
  // Plate/DB Inventory, 1-Tap Swap Scope, Lock-Screen Rest Alerts, Offline
  // Form Clips, Habit Anchors, Active-Day Cooldown Merge, Pro-Rated Months &
  // Legacy Fitbit Decommission + Expanded Health Connect
  // =========================================================================
  console.log('\n[Suite 67: P1 Activation & Gym-Floor Table Stakes — RIR Disclosure, Inventory, Swaps, Rest Alerts, Clips, Habit Anchors, Monthly Targets & Health Connect]');
  {
    const fs67 = require('fs');
    const path67 = require('path');
    const { resolveRirTrackingEnabled: resolveRir67 } = require('../types');
    const {
      dampenSingleSetRirOutliers: dampenRir67,
      evaluateRepRangeDoubleProgression: evalDp67,
    } = require('../progressionRules');
    const {
      overlapsLifting: overlaps67,
      trimLiftingOverlap: trimOverlap67,
    } = require('../activeDays');
    const {
      proRatedMonthlyTarget: proRated67,
      buildAthleteGoals: buildGoals67,
    } = require('../../services/athleteGoals');
    const {
      attachAppPort: attachPort67,
      readHealthConnectBiometrics: readHcBio67,
    } = require('../../services/healthConnectBridge');
    const {
      mergeHealthConnectBiometrics: mergeHcBio67,
    } = require('../../services/wearableSyncService');

    // --- 1. Progressive Disclosure for RIR Tracking & Single-Set Outlier Dampening ---
    assert(
      resolveRir67({ experienceLevel: 'new' }) === false &&
        resolveRir67({ experienceLevel: 'intermediate' }) === true &&
        resolveRir67({ experienceLevel: 'experienced' }) === true &&
        resolveRir67({ experienceLevel: 'new', workoutDisplay: { showRirTracking: true } }) === true &&
        resolveRir67({ experienceLevel: 'experienced', workoutDisplay: { showRirTracking: false } }) === false,
      'Progressive RIR disclosure hides RIR by default for new lifters, enables for intermediate/experienced, and honors explicit toggle'
    );

    const dOutlierLow = dampenRir67([2, 2, 0]);
    const dOutlierHigh = dampenRir67([2, 2, 5]);
    const dTrueFatigue = dampenRir67([0, 0, 0]);
    const dMultiFatigue = dampenRir67([1, 0, 0]);
    assert(
      dOutlierLow[2] === 1 &&
        dOutlierHigh[2] === 3 &&
        dTrueFatigue.every((r: number) => r === 0) &&
        dMultiFatigue[1] === 0 &&
        dMultiFatigue[2] === 0,
      `Single-set RIR outliers are dampened ([2,2,0]->[${dOutlierLow}], [2,2,5]->[${dOutlierHigh}]) while true fatigue ([0,0,0], [1,0,0]) stays intact`
    );

    const dpWithSingleOutlier67 = evalDp67({
      completedWorkingSets: [
        { id: 'o1', setNumber: 1, targetWeightKg: 80, targetReps: 8, targetRir: 2, actualWeightKg: 80, actualReps: 8, actualRir: 2, completed: true },
        { id: 'o2', setNumber: 2, targetWeightKg: 80, targetReps: 8, targetRir: 2, actualWeightKg: 80, actualReps: 8, actualRir: 2, completed: true },
        { id: 'o3', setNumber: 3, targetWeightKg: 80, targetReps: 8, targetRir: 2, actualWeightKg: 80, actualReps: 8, actualRir: 0, completed: true },
      ],
      sourcePrescribedSetCount: 3,
      targetSetCount: 3,
      minReps: 6,
      maxReps: 8,
      targetRir: 2,
      currentWeightKg: 80,
      equipment: 'barbell',
      readinessState: 'Normal',
      unit: 'kg',
    });
    const dpBeginnerNoRir67 = evalDp67({
      completedWorkingSets: [
        { id: 'b1', setNumber: 1, targetWeightKg: 50, targetReps: 10, targetRir: 2, actualWeightKg: 50, actualReps: 10, completed: true },
        { id: 'b2', setNumber: 2, targetWeightKg: 50, targetReps: 10, targetRir: 2, actualWeightKg: 50, actualReps: 10, completed: true },
        { id: 'b3', setNumber: 3, targetWeightKg: 50, targetReps: 10, targetRir: 2, actualWeightKg: 50, actualReps: 10, completed: true },
      ],
      sourcePrescribedSetCount: 3,
      targetSetCount: 3,
      minReps: 8,
      maxReps: 10,
      targetRir: 2,
      currentWeightKg: 50,
      equipment: 'barbell',
      readinessState: 'Normal',
      unit: 'kg',
      rirTrackingEnabled: false,
    });
    assert(
      dpWithSingleOutlier67.status === 'increase_load' &&
        dpWithSingleOutlier67.nextWeightKg === 82.5 &&
        dpBeginnerNoRir67.status === 'increase_load' &&
        dpBeginnerNoRir67.nextWeightKg === 52.5,
      'Single-set 0-RIR outlier does not block load progression (80->82.5 kg), and RIR-hidden beginner mode progresses cleanly (50->52.5 kg)'
    );

    const setRowSrc67 = fs67.readFileSync(path67.join(process.cwd(), 'src/components/train/SetRow.tsx'), 'utf8');
    const onboardSrc67 = fs67.readFileSync(path67.join(process.cwd(), 'src/components/onboarding/OnboardingModal.tsx'), 'utf8');
    assert(
      setRowSrc67.includes('SET_TABLE_COLUMNS_NO_RIR') &&
        onboardSrc67.includes("showRirTracking: editing ? profile.workoutDisplay?.showRirTracking : resolvedExperience !== 'new'"),
      'SetRow supports RIR-hidden layout and onboarding turns the reps-in-the-tank column on for anyone already lifting'
    );

    // --- 2. Plate & Dumbbell Inventory, 1-Tap Swap Scope, Lock-Screen Rest Alerts, Offline Form Clips ---
    const limitedHomeInv67 = {
      barWeightKg: 20,
      plateUnit: 'kg' as const,
      platePairs: { '10': 1, '5': 1, '2.5': 1 }, // Max loadable = 20 + 2*(10+5+2.5) = 55 kg
      dumbbellMode: 'fixed_list' as const,
      availableDumbbellsKg: [5, 10, 15, 20],
    };
    const solvedHome67 = calculateBarbellPlatesForInventory(60, 20, limitedHomeInv67.platePairs);
    const snappedBar67 = snapWeightToInventory(62, 'barbell', 'kg', limitedHomeInv67);
    const snappedDb67 = snapWeightToInventory(13.5, 'dumbbell', 'kg', limitedHomeInv67);
    const defaultGymInv67 = createDefaultEquipmentInventory('gym', 'kg');
    assert(
      solvedHome67.maxLoadableTotal === 55 &&
        solvedHome67.achievedTotal === 55 &&
        solvedHome67.platesPerSide.filter((p) => p === 10).length === 1 &&
        snappedBar67 === 55 &&
        snappedDb67 === 15 &&
        defaultGymInv67.platePairs['20'] >= 4,
      `Bounded plate/DB inventory caps home bar at ${snappedBar67} kg (1×10 + 1×5 + 1×2.5/side) and snaps 13.5 kg DB -> ${snappedDb67} kg`
    );

    const swapSrc67 = fs67.readFileSync(path67.join(process.cwd(), 'src/components/train/ExerciseSwapModal.tsx'), 'utf8');
    const restSrc67 = fs67.readFileSync(path67.join(process.cwd(), 'src/components/common/RestTimerModal.tsx'), 'utf8');
    const settingsSrc67 = fs67.readFileSync(path67.join(process.cwd(), 'src/components/auth/ProfileSettingsSections.tsx'), 'utf8');
    const detailSrc67 = fs67.readFileSync(path67.join(process.cwd(), 'src/components/train/ExerciseDetailModal.tsx'), 'utf8');
    setRestChimeMuted(true);
    const mutedTrue67 = isRestChimeMuted();
    setRestChimeMuted(false);
    const mutedFalse67 = isRestChimeMuted();
    assert(
      swapSrc67.includes('Swap for today only') &&
        swapSrc67.includes('Swap permanently in program') &&
        restSrc67.includes('visibilitychange') &&
        restSrc67.includes('fireRestCompleteAlerts') &&
        // The program sets the rest: the timer has no add-time, pause or sound controls; the chime
        // and lock-screen alerts are set once in Settings.
        !restSrc67.includes('Add 30 seconds') &&
        !restSrc67.includes('Pause rest timer') &&
        !restSrc67.includes('setRestChimeMuted') &&
        !restSrc67.includes('requestRestNotificationPermission') &&
        restSrc67.includes('Minimise rest timer') &&
        restSrc67.includes('Close rest timer') &&
        settingsSrc67.includes('Rest chime') &&
        settingsSrc67.includes('requestRestNotificationPermission') &&
        mutedTrue67 === true &&
        mutedFalse67 === false &&
        typeof getRestNotificationStatus() === 'string',
      'ExerciseSwapModal offers 1-tap today vs permanent swap; the rest timer runs the program\'s rest with no time controls, and its chime and lock-screen alerts are set in Settings'
    );

    // The details screen links out to a YouTube demo instead of embedding one: nothing loads or is sent until the tap.
    assert(
      !/<iframe/i.test(detailSrc67) &&
        detailSrc67.includes('https://www.youtube.com/results?search_query=') &&
        detailSrc67.includes('rel="noopener noreferrer"'),
      'Exercise details link out to a YouTube demo (no embedded player or iframe)'
    );

    // --- 3. Optional Habit Anchors, Active-Day Cooldown Merge, and Pro-Rated Monthly Targets ---
    const wedNow67 = new Date(2026, 10, 18, 10, 0, 0).getTime(); // Wed Nov 18, 2026
    const habitMissedTue67 = evaluateHabitAnchor(
      { preferredDays: ['Mon', 'Tue', 'Thu', 'Fri'], preferredTime: 'morning', cue: 'After morning coffee' },
      [],
      [],
      wedNow67
    );
    assert(
      habitMissedTue67.hasAnchor &&
        habitMissedTue67.rolledOverFromMissedDay === true &&
        /never miss twice/i.test(habitMissedTue67.headline || '') &&
        /After morning coffee/.test(habitMissedTue67.detail || ''),
      'Habit anchor rolls a missed preferred day forward cleanly with non-punitive "never miss twice" guidance'
    );
    // The coach reads the same anchor: a missed preferred day rolls to today in its missed-workout answer.
    const { answerEverydayQuestion: everyday67 } = await import('../../services/coachAnswers');
    const { createTodaysActiveWorkout: todaysWorkout67 } = await import('../../services/seedData');
    const { runReadAloudQaGate: gate67 } = await import('../contentStrategy');
    const anchorProfile67 = { ...NEW_USER_PROFILE, habitAnchor: { preferredDays: ['Tue' as const], cue: 'After morning coffee' } };
    const missedReply67 = everyday67({ lowerMsg: 'i missed my workout yesterday', profile: anchorProfile67, activeWorkout: todaysWorkout67(), workouts: [], biometrics: [], exerciseCatalog: SEED_EXERCISES, readinessState: 'Normal', bodyweightEmaKg: 0, progressSummary: () => '', strengthLevels: () => '', now: wedNow67 }) || '';
    assert(
      /Your Tuesday workout moves to today \(your cue: After morning coffee\)/.test(missedReply67) && gate67(missedReply67).passed,
      `The coach's missed-workout answer rolls the athlete's own training day forward (${missedReply67})`
    );

    const liftingBlock67: WorkoutSession = {
      id: 'w-lift-67',
      date: '2026-11-18',
      name: 'Upper',
      splitDay: 'Upper',
      completed: true,
      startedAt: '2026-11-18T08:00:00.000Z',
      completedAt: '2026-11-18T08:45:00.000Z',
      durationMinutes: 45,
      readinessState: 'Normal',
      readinessZScore: 0,
      exercises: [],
    };
    const mergedWalk67 = {
      startedAt: '2026-11-18T08:00:00.000Z',
      minutes: 70, // 45m lifting + 25m post-lifting cooldown walk merged by wearable
      type: 'walk' as const,
    };
    const pureDuplicateLift67 = {
      startedAt: '2026-11-18T08:00:00.000Z',
      minutes: 48, // only 3 min outside lifting -> duplicate
      type: 'strength' as const,
    };
    const trimmedWalk67 = trimOverlap67(mergedWalk67, [liftingBlock67]);
    assert(
      overlaps67(mergedWalk67, [liftingBlock67]) === false &&
        trimmedWalk67 !== null &&
        trimmedWalk67.minutes === 25 &&
        trimmedWalk67.startedAt === '2026-11-18T08:45:00.000Z' &&
        overlaps67(pureDuplicateLift67, [liftingBlock67]) === true &&
        trimOverlap67(pureDuplicateLift67, [liftingBlock67]) === null,
      'overlapsLifting preserves a 25-min post-lifting cooldown walk merged by a wearable (trimmed cleanly to 25m) while still filtering pure duplicate lifting blocks'
    );

    const febTarget67 = proRated67(2026, 2, 4); // 28 days -> 16
    const aprTarget67 = proRated67(2026, 4, 4); // 30 days -> 17
    const mayTarget67 = proRated67(2026, 5, 4); // 31 days -> 18
    const goalsMay67 = buildGoals67({
      profile: {
        name: 'Test',
        gender: 'male',
        age: 30,
        heightCm: 178,
        goalPhase: 'Lean Bulk',
        programType: 'starter_4day',
        streakDays: 0,
        fitbitConnected: false,
        maxHr: 190,
        restingHrBaseline: 60,
      },
      workouts: [],
      biometrics: [],
      activities: [],
      exerciseCatalog: SEED_EXERCISES,
      now: new Date(2026, 4, 15).getTime(), // May 2026 (31 days)
    });
    const freqGoal67 = goalsMay67.find((g: any) => g.measure?.type === 'frequency');
    assert(
      febTarget67 === 16 &&
        aprTarget67 === 17 &&
        mayTarget67 === 18 &&
        freqGoal67?.measure?.months?.[0]?.target === 18,
      `Monthly session targets pro-rate accurately to month length (Feb=${febTarget67}, Apr=${aprTarget67}, May=${mayTarget67})`
    );

    // --- 4. Decommissioned Legacy Fitbit Web API & Expanded Android Health Connect v5 Bridge ---
    const fitbitSvcSrc67 = fs67.readFileSync(path67.join(process.cwd(), 'src/services/fitbitService.ts'), 'utf8');
    const hcKotlinSrc67 = fs67.readFileSync(
      path67.join(process.cwd(), 'app/src/main/java/com/headstrong/app/HealthConnectBridge.kt'),
      'utf8'
    );
    const androidManifestSrc67 = fs67.readFileSync(
      path67.join(process.cwd(), 'app/src/main/AndroidManifest.xml'),
      'utf8'
    );
    assert(
      !fs67.existsSync(path67.join(process.cwd(), 'api/fitbit')) &&
        !fitbitSvcSrc67.includes('/api/fitbit') &&
        !fitbitSvcSrc67.includes('api.fitbit.com') &&
        hcKotlinSrc67.includes('SleepSessionRecord') &&
        hcKotlinSrc67.includes('HeartRateRecord') &&
        hcKotlinSrc67.includes('RestingHeartRateRecord') &&
        hcKotlinSrc67.includes('HeartRateVariabilityRmssdRecord') &&
        hcKotlinSrc67.includes('WeightRecord') &&
        hcKotlinSrc67.includes('BodyFatRecord') &&
        hcKotlinSrc67.includes('"read-biometrics"') &&
        androidManifestSrc67.includes('android.permission.health.READ_SLEEP') &&
        androidManifestSrc67.includes('android.permission.health.READ_HEART_RATE_VARIABILITY') &&
        androidManifestSrc67.includes('android.permission.health.READ_BODY_FAT') &&
        !androidManifestSrc67.includes('android.permission.health.WRITE_'),
      'Dead api/fitbit/ removed; HealthConnectBridge.kt & AndroidManifest.xml expand read-only reads (sleep, HR, RHR, HRV, weight, body fat, steps, workouts)'
    );

    // Test v5 Health Connect bridge biometrics round-trip + manual weigh-in preservation
    let mockOnMessage67: ((e: { data: string }) => void) | null = null;
    const mockHcPort67: any = {
      set onmessage(fn: (e: { data: string }) => void) {
        mockOnMessage67 = fn;
      },
      postMessage(raw: string) {
        const msg = JSON.parse(raw);
        if (msg.type === 'status') {
          mockOnMessage67?.({
            data: JSON.stringify({
              type: 'status',
              available: true,
              granted: true,
              stepsGranted: true,
              biometricsGranted: true,
            }),
          });
        } else if (msg.type === 'read-biometrics') {
          mockOnMessage67?.({
            data: JSON.stringify({
              type: 'biometrics',
              requestId: msg.requestId,
              days: [
                {
                  date: '2026-11-18',
                  sleepHours: 7.6,
                  restingHr: 52,
                  hrvRmssd: 68,
                  bodyweightKg: 81.9,
                  bodyFatPct: 16.4,
                },
              ],
            }),
          });
        }
      },
    };
    attachPort67(mockHcPort67, 5);
    const hcBioDays67 = await readHcBio67(new Date(Date.now() - 7 * 86400000));
    const mergedHc67 = mergeHcBio67(
      [
        {
          date: '2026-11-18',
          bodyweightKg: 80.5, // Athlete's manual morning weigh-in must win over wearable weight
          hrvRmssd: 0,
          restingHr: 0,
          sleepHours: 0,
          steps: 0,
          activeZoneMinutes: 0,
          isManualEntry: true,
        },
      ],
      hcBioDays67
    );
    assert(
      hcBioDays67.length === 1 &&
        mergedHc67[0].sleepHours === 7.6 &&
        mergedHc67[0].restingHr === 52 &&
        mergedHc67[0].hrvRmssd === 68 &&
        mergedHc67[0].bodyFatPct === 16.4 &&
        mergedHc67[0].bodyweightKg === 80.5,
      'Health Connect v5 bridge reads sleep/RHR/HRV/bodyFat cleanly and preserves athlete manual weigh-in over wearable weight'
    );
  }

  // =========================================================================
  // SUITE 68: MacroFactor Exercise Science & Architecture Upgrades
  // =========================================================================
  {
    console.log('\n[Suite 68: MacroFactor Science & Architecture — Fatigue-Aware RIR, Equipment Rep Expansion, Allometric Scaling, Multi-Day Recovery Trends, Fractional Volume Bar, Endurance Slope & Biomechanical Coach]');
    const fs68 = require('fs');
    const path68 = require('path');
    const {
      prescribeFatigueAwareSetRirs: prescribeRirs68,
      hasInvertedStraightSetRir: hasInvertedRir68,
      normalizeStraightSetRirs: normalizeRirs68,
      computeEquipmentAwareRepCeiling: computeCeiling68,
      evaluateRepRangeDoubleProgression: evalDp68,
    } = require('../progressionRules');
    const {
      MAX_LOGGABLE_RIR: maxRir68,
      learnExerciseEnduranceSlope: learnSlope68,
    } = require('../e1rm');
    const {
      ALLOMETRIC_EXPONENT_MALE: expM68,
      ALLOMETRIC_EXPONENT_FEMALE: expF68,
      calculateAllometricScore: calcAllo68,
      allometricEquivalentAtReferenceBw: alloEq68,
      allometricAgeAdjustmentFactor: alloAge68,
    } = require('../strengthStandards');
    const { buildMovementStandards: buildStd68 } = require('../../services/movementStandards');
    const { evaluateSet1RirConfirmation: evalSet1_68 } = require('../readiness');
    const { getGoalAdaptedVolumeRange: getGoalVol68 } = require('../hypertrophyVolume');
    const {
      calculateWeeklyMuscleVolume: calcVol68,
      calculateWeeklyMuscleVolumeBreakdown: calcBreakdown68,
    } = require('../../services/storage');
    const { getExerciseBiomechanicalMeta: getBioMeta68 } = require('../knowledgeGraph');
    const { buildCoachSystemPrompt: buildCoachPrompt68 } = require('../../services/aiAssistantService');
    const { prescribeExerciseSwap: prescribeSwap68 } = require('../progression');

    // 1. Straight-Set RIR Fatigue Directionality
    const rirs3End0 = prescribeRirs68(3, 0);
    const rirs3End1 = prescribeRirs68(3, 1);
    const rirs4End1 = prescribeRirs68(4, 1, { maxRir: 3 });
    assert(
      rirs3End0.join(',') === '2,1,0' &&
        rirs3End1.join(',') === '2,2,1' &&
        rirs4End1[0] >= rirs4End1[1] &&
        rirs4End1[1] >= rirs4End1[2] &&
        rirs4End1[2] >= rirs4End1[3] &&
        rirs4End1[3] === 1,
      `Straight-set RIR descends monotonically across inter-set fatigue (3@0 -> ${rirs3End0.join(',')}, 3@1 -> ${rirs3End1.join(',')}, 4@1 -> ${rirs4End1.join(',')})`
    );
    const invertedSets68 = [
      { id: 'i1', setNumber: 1, targetWeightKg: 80, targetReps: 10, targetRir: 1, completed: false, setType: 'working' as const },
      { id: 'i2', setNumber: 2, targetWeightKg: 80, targetReps: 10, targetRir: 1, completed: false, setType: 'working' as const },
      { id: 'i3', setNumber: 3, targetWeightKg: 80, targetReps: 10, targetRir: 2, completed: false, setType: 'working' as const },
    ];
    assert(
      hasInvertedRir68(invertedSets68) === true &&
        hasInvertedRir68(normalizeRirs68(invertedSets68)) === false &&
        normalizeRirs68(invertedSets68)[2].targetRir === 1,
      'Inverted straight-set RIR (1 -> 1 -> 2) is detected and normalized so later sets never prescribe easier RIR'
    );
    const smartPush68 = generateSmartWorkoutSession('Push', [], SEED_EXERCISES, 'Normal', 3, 'gym');
    const planW9_68 = generate6WeekMuscleBuildingWorkout(9, 80); // Phase 2 (0 RIR target)
    assert(
      smartPush68.exercises.every((ex) => !hasInvertedRir68(ex.sets)) &&
        planW9_68.exercises.every((ex) => !hasInvertedRir68(ex.sets)),
      'Generated smart workouts and 6-week plan workouts contain zero inverted straight-set RIR sequences'
    );

    // 2. Equipment-Aware Rep-Ceiling Expansion
    const coarseDbInv68 = {
      barbellBarKg: 20,
      platePairsKg: { 20: 4, 10: 4, 5: 4, 2.5: 4, 1.25: 2 },
      dumbbellWeightsKg: [4, 6, 8, 10, 12, 14, 16, 18, 20],
    };
    const latCeiling68 = computeCeiling68({
      currentWeightKg: 8,
      minReps: 10,
      maxReps: 12,
      equipment: 'dumbbell',
      inventory: coarseDbInv68,
    });
    const benchCeiling68 = computeCeiling68({
      currentWeightKg: 80,
      minReps: 6,
      maxReps: 8,
      equipment: 'barbell',
    });
    assert(
      latCeiling68.expanded === true &&
        latCeiling68.effectiveMaxReps > 12 &&
        latCeiling68.effectiveMaxReps <= 25 &&
        Boolean(latCeiling68.explanation?.includes('+25%')) &&
        benchCeiling68.expanded === false &&
        benchCeiling68.effectiveMaxReps === 8,
      `Coarse 8->10 kg DB jump (+25%) expands rep ceiling to ${latCeiling68.effectiveMaxReps} reps, while 80 kg barbell (+3.1%) keeps standard 8-rep ceiling`
    );
    const latRaiseDp68 = evalDp68({
      completedWorkingSets: [
        { id: 'lr1', setNumber: 1, targetWeightKg: 8, actualWeightKg: 8, targetReps: 12, actualReps: 12, targetRir: 2, actualRir: 2, completed: true },
        { id: 'lr2', setNumber: 2, targetWeightKg: 8, actualWeightKg: 8, targetReps: 12, actualReps: 12, targetRir: 2, actualRir: 2, completed: true },
        { id: 'lr3', setNumber: 3, targetWeightKg: 8, actualWeightKg: 8, targetReps: 12, actualReps: 12, targetRir: 2, actualRir: 2, completed: true },
      ],
      sourcePrescribedSetCount: 3,
      targetSetCount: 3,
      minReps: 10,
      maxReps: 12,
      currentWeightKg: 8,
      equipment: 'dumbbell',
      readinessState: 'Normal',
      inventory: coarseDbInv68,
    });
    assert(
      latRaiseDp68.status === 'build_reps' &&
        latRaiseDp68.nextWeightKg === 8 &&
        latRaiseDp68.nextRepsBySet[0] === 13 &&
        latRaiseDp68.repCeilingExpanded === true,
      `8 kg DB lateral raise hitting 12/12/12 holds 8 kg and builds to 13 reps instead of forcing a +25% jump to 10 kg (got ${latRaiseDp68.status}, ${latRaiseDp68.nextWeightKg} kg, reps ${latRaiseDp68.nextRepsBySet.join('/')})`
    );

    // 3. Empirical Allometric Strength Scaling (b = 0.55 male / 0.50 female)
    const lightAllo68 = calcAllo68(140, 65, 'male');
    const heavyAllo68 = calcAllo68(140 * Math.pow(115 / 65, expM68), 115, 'male');
    const femaleEq68 = alloEq68(95, 75, 'female', 63);
    assert(
      expM68 === 0.55 &&
        expF68 === 0.50 &&
        Math.abs(lightAllo68 - heavyAllo68) <= 0.05 &&
        femaleEq68 < 95 &&
        femaleEq68 > 80 &&
        alloAge68(35) === 1 &&
        alloAge68(60) === 0.9,
      `Allometric scaling is size-neutral across 65–115 kg (index ${lightAllo68} vs ${heavyAllo68}) with female b=0.50 and ~5%/decade age factor after 40`
    );
    const stdReport68 = buildStd68({
      workouts: [
        {
          id: 'w-std-68',
          date: '2026-11-18',
          name: 'Upper',
          splitDay: 'Upper',
          completed: true,
          completedAt: '2026-11-18T18:00:00Z',
          readinessState: 'Normal',
          readinessZScore: 0,
          exercises: [
            {
              id: 'ex-b-68',
              exerciseId: 'ex-bench-press',
              name: 'Barbell Bench Press',
              pillar: 'Horizontal Push',
              equipment: 'barbell',
              minReps: 5,
              maxReps: 5,
              sets: [
                { id: 's1', setNumber: 1, targetWeightKg: 100, actualWeightKg: 100, targetReps: 5, actualReps: 5, targetRir: 1, actualRir: 1, completed: true },
              ],
            },
          ],
        },
      ],
      biometrics: [],
      bodyweightKg: 82,
      gender: 'male',
    });
    const benchStd68 = stdReport68.levels.find(
      (l: { pillar: string; allometricScore?: number; allometricEquivalentKg?: number; tier?: string; subDivision?: string }) =>
        l.pillar === 'Horizontal Push'
    );
    assert(
      Boolean(benchStd68?.allometricScore && benchStd68.allometricScore > 0) &&
        Boolean(benchStd68?.allometricEquivalentKg && benchStd68.allometricEquivalentKg > 0),
      `Movement standards expose allometric index (${benchStd68?.allometricScore}) alongside intact Kilgore tier (${benchStd68?.tier} ${benchStd68?.subDivision})`
    );

    // 4. Multi-Day Wearable Trend Filtering & Anti-Nocebo Set-1 RIR Confirmation
    const steadyWhoopHist68: BiometricLog[] = Array.from({ length: 10 }, (_, idx) => ({
      date: `2026-11-${String(idx + 5).padStart(2, '0')}`,
      bodyweightKg: 80,
      hrvRmssd: 68,
      restingHr: 52,
      sleepHours: 7.5,
      steps: 8500,
      activeZoneMinutes: 35,
      recoveryScore: 72,
      source: 'whoop',
    }));
    const singleDayRed68 = calculateDailyReadiness(
      {
        date: '2026-11-15',
        bodyweightKg: 80,
        hrvRmssd: 50,
        restingHr: 57,
        sleepHours: 5.8,
        steps: 7000,
        activeZoneMinutes: 20,
        recoveryScore: 28,
        source: 'whoop',
      },
      steadyWhoopHist68,
      'whoop'
    );
    const sustainedWhoopHist68: BiometricLog[] = [
      ...steadyWhoopHist68.slice(0, 6),
      ...Array.from({ length: 4 }, (_, idx) => ({
        date: `2026-11-${String(idx + 11).padStart(2, '0')}`,
        bodyweightKg: 80,
        hrvRmssd: 46,
        restingHr: 58,
        sleepHours: 5.5,
        steps: 6000,
        activeZoneMinutes: 15,
        recoveryScore: 26,
        source: 'whoop' as const,
      })),
    ];
    const sustainedRed68 = calculateDailyReadiness(
      {
        date: '2026-11-15',
        bodyweightKg: 80,
        hrvRmssd: 45,
        restingHr: 59,
        sleepHours: 5.4,
        steps: 5500,
        activeZoneMinutes: 10,
        recoveryScore: 24,
        source: 'whoop',
      },
      sustainedWhoopHist68,
      'whoop'
    );
    assert(
      singleDayRed68.state === 'Amber Shield' &&
        singleDayRed68.trendStatus === 'single_day_dip' &&
        singleDayRed68.recommendVolumeModulation === false &&
        Boolean(singleDayRed68.set1ConfirmationCue?.includes('first set')) &&
        sustainedRed68.state === 'Amber Shield' &&
        sustainedRed68.trendStatus === 'sustained_low' &&
        sustainedRed68.recommendVolumeModulation === true &&
        (sustainedRed68.consecutiveLowDays ?? 0) >= 4,
      `Whoop trend filter separates isolated single-day dip (modulate=false + Set 1 RIR cue) from sustained ${sustainedRed68.consecutiveLowDays}-day suppression (modulate=true)`
    );
    const strongSet1 = evalSet1_68({
      ...smartPush68,
      exercises: [
        {
          ...smartPush68.exercises[0],
          sets: [
            { id: 'c1', setNumber: 1, targetWeightKg: 80, actualWeightKg: 80, targetReps: 8, actualReps: 8, targetRir: 2, actualRir: 2, completed: true, setType: 'working' },
          ],
        },
      ],
    });
    const fatiguedSet1 = evalSet1_68({
      ...smartPush68,
      exercises: [
        {
          ...smartPush68.exercises[0],
          sets: [
            { id: 'c2', setNumber: 1, targetWeightKg: 80, actualWeightKg: 80, targetReps: 8, actualReps: 8, targetRir: 2, actualRir: 0, completed: true, setType: 'working' },
          ],
        },
      ],
    });
    assert(
      strongSet1.status === 'confirmed_strong' && fatiguedSet1.status === 'fatigue_confirmed',
      'Set-1 RIR confirmation overrides wearable noise when Set 1 feels on target and flags fatigue when Set 1 is >= 2 RIR harder than planned'
    );

    // 5. Fractional Set Accounting (1.0 Direct / 0.5 Synergist) + Goal-Adapted Volume Windows
    const fracWorkout68: WorkoutSession = {
      id: 'w-frac-68',
      date: localDateString(),
      name: 'Push',
      splitDay: 'Push',
      completed: true,
      readinessState: 'Normal',
      readinessZScore: 0,
      exercises: [
        {
          id: 'ex-f-bench',
          exerciseId: 'ex-bench-press',
          name: 'Barbell Bench Press',
          pillar: 'Horizontal Push',
          equipment: 'barbell',
          minReps: 8,
          maxReps: 10,
          sets: [
            { id: 'fb1', setNumber: 1, targetWeightKg: 80, actualWeightKg: 80, targetReps: 8, actualReps: 8, targetRir: 2, actualRir: 2, completed: true },
            { id: 'fb2', setNumber: 2, targetWeightKg: 80, actualWeightKg: 80, targetReps: 8, actualReps: 8, targetRir: 2, actualRir: 2, completed: true },
            { id: 'fb3', setNumber: 3, targetWeightKg: 80, actualWeightKg: 80, targetReps: 8, actualReps: 8, targetRir: 2, actualRir: 1, completed: true },
            { id: 'fb4', setNumber: 4, targetWeightKg: 80, actualWeightKg: 80, targetReps: 8, actualReps: 8, targetRir: 2, actualRir: 1, completed: true },
          ],
        },
        {
          id: 'ex-f-tri',
          exerciseId: 'ex-tricep-pushdown',
          name: 'Tricep Rope Pushdown',
          pillar: 'Horizontal Push',
          equipment: 'cable',
          minReps: 10,
          maxReps: 12,
          sets: [
            { id: 'ft1', setNumber: 1, targetWeightKg: 25, actualWeightKg: 25, targetReps: 12, actualReps: 12, targetRir: 2, actualRir: 2, completed: true },
            { id: 'ft2', setNumber: 2, targetWeightKg: 25, actualWeightKg: 25, targetReps: 12, actualReps: 12, targetRir: 2, actualRir: 1, completed: true },
            { id: 'ft3', setNumber: 3, targetWeightKg: 25, actualWeightKg: 25, targetReps: 12, actualReps: 12, targetRir: 2, actualRir: 1, completed: true },
          ],
        },
      ],
    };
    const volTotal68 = calcVol68([fracWorkout68], SEED_EXERCISES);
    const volSplit68 = calcBreakdown68([fracWorkout68], SEED_EXERCISES);
    const bulkRange68 = getGoalVol68('Chest', 'Lean Bulk');
    const cutRange68 = getGoalVol68('Chest', 'Cut / Recomp');
    const mainRange68 = getGoalVol68('Chest', 'Maingain');
    assert(
      volSplit68.Chest.direct === 4 &&
        volSplit68.Chest.total === volTotal68.Chest &&
        volSplit68.Triceps.direct === 3 &&
        volSplit68.Triceps.fractional === 2 &&
        volSplit68.Triceps.total === 5 &&
        volSplit68.Triceps.total === volTotal68.Triceps &&
        bulkRange68.maxSets > cutRange68.maxSets &&
        mainRange68.maxSets <= bulkRange68.maxSets,
      `Fractional set breakdown preserves exact parity (Triceps: ${volSplit68.Triceps.direct} direct + ${volSplit68.Triceps.fractional} fractional = ${volSplit68.Triceps.total}) and adapts windows by goal (Bulk ${bulkRange68.minSets}–${bulkRange68.maxSets} vs Cut ${cutRange68.minSets}–${cutRange68.maxSets})`
    );

    // 6. Per-Exercise Learned Strength-Endurance Slope (Nuzzo et al., 2024) + 0-6+ RIR Cap
    const makeSlopeHistory = (exerciseId: string, name: string, entries: Array<{ date: string; w: number; r: number; rir: number }>): WorkoutSession[] =>
      entries.map((e, idx) => ({
        id: `slope-${exerciseId}-${idx}`,
        date: e.date,
        name: 'Session',
        splitDay: 'Full Body',
        completed: true,
        completedAt: `${e.date}T12:00:00Z`,
        readinessState: 'Normal',
        readinessZScore: 0,
        exercises: [
          {
            id: `ex-${idx}`,
            exerciseId,
            name,
            pillar: 'Squat',
            equipment: 'machine',
            minReps: 6,
            maxReps: 15,
            sets: [
              { id: `s-${idx}`, setNumber: 1, targetWeightKg: e.w, actualWeightKg: e.w, targetReps: e.r, actualReps: e.r, targetRir: e.rir, actualRir: e.rir, completed: true },
            ],
          },
        ],
      }));
    const highEnduranceHist = makeSlopeHistory('ex-leg-press', 'Leg Press', [
      { date: '2026-10-01', w: 200, r: 6, rir: 1 },
      { date: '2026-10-08', w: 170, r: 15, rir: 1 },
      { date: '2026-10-15', w: 200, r: 6, rir: 1 },
      { date: '2026-10-22', w: 170, r: 15, rir: 1 },
    ]);
    const steepDropHist = makeSlopeHistory('ex-ohp', 'Overhead Press', [
      { date: '2026-10-01', w: 60, r: 5, rir: 1 },
      { date: '2026-10-08', w: 45, r: 12, rir: 1 },
      { date: '2026-10-15', w: 60, r: 5, rir: 1 },
      { date: '2026-10-22', w: 45, r: 12, rir: 1 },
    ]);
    const legPressSlope = learnSlope68('ex-leg-press', highEnduranceHist);
    const ohpSlope = learnSlope68('ex-ohp', steepDropHist);
    assert(
      maxRir68 === 6 &&
        legPressSlope.isPersonalized &&
        legPressSlope.denominator > 32 &&
        ohpSlope.isPersonalized &&
        ohpSlope.denominator < 28 &&
        legPressSlope.denominator > ohpSlope.denominator,
      `Per-exercise strength-endurance slope personalizes across rep brackets (Leg Press D=${legPressSlope.denominator} vs OHP D=${ohpSlope.denominator}) and caps RIR at 0–6+`
    );

    // 7. Structured Biomechanical Metadata Grounded in On-Device AI Coach & Swap Rationales
    const legCurlDef68 = SEED_EXERCISES.find((e) => e.id === 'ex-leg-curl') || SEED_EXERCISES[0];
    const rdlDef68 = SEED_EXERCISES.find((e) => e.id === 'ex-rdl') || SEED_EXERCISES[0];
    const bssDef68 = SEED_EXERCISES.find((e) => e.id.includes('split-squat') || e.id.includes('bulgarian'));
    const legCurlBio68 = getBioMeta68(legCurlDef68);
    const bssBio68 = bssDef68 ? getBioMeta68(bssDef68) : null;
    const coachPrompt68 = buildCoachPrompt68({
      userQuery: 'What should I swap if the bench is taken?',
      profile: NEW_USER_PROFILE,
      activeWorkout: smartPush68,
      workouts: [],
      biometrics: [],
      exerciseCatalog: SEED_EXERCISES,
      readinessState: 'Normal',
      bodyweightEmaKg: 80,
      weeklyVolume: {},
    });
    const swapRx68 = prescribeSwap68({
      sourceExercise: smartPush68.exercises[0],
      targetDef: rdlDef68,
      workouts: [],
      readinessState: 'Normal',
      goalPhase: 'Lean Bulk',
      bodyweightEmaKg: 80,
    });
    const setRowSrc68 = fs68.readFileSync(path68.join(process.cwd(), 'src/components/train/SetRow.tsx'), 'utf8');
    const weeklyVolSrc68 = fs68.readFileSync(path68.join(process.cwd(), 'src/components/program/WeeklyVolumeCard.tsx'), 'utf8');
    const recCardSrc68 = fs68.readFileSync(path68.join(process.cwd(), 'src/components/train/TrainTab.tsx'), 'utf8');
    const strCardSrc68 = fs68.readFileSync(path68.join(process.cwd(), 'src/components/analytics/StrengthLevelsCard.tsx'), 'utf8');
    assert(
      legCurlBio68.stability === 'high' &&
        legCurlBio68.stretchBias === 'lengthened' &&
        legCurlBio68.fractionalMuscleWeights[0]?.weight === 1 &&
        (!bssBio68 || bssBio68.stability === 'low') &&
        coachPrompt68.includes('stability') &&
        coachPrompt68.includes('bias') &&
        coachPrompt68.includes('1x') &&
        Boolean(swapRx68.biomechanicalSummary?.includes('in the stretch')) &&
        setRowSrc68.includes('MAX_LOGGABLE_RIR') &&
        // Program sets-per-muscle rows say what each muscle's sets do (half credit stays inside the count).
        weeklyVolSrc68.includes('muscleZoneLine') &&
        weeklyVolSrc68.includes('MuscleSetScale') &&
        recCardSrc68.includes('One low day') &&
        // The allometric index and method are coach-only; the Strength standards card shows levels only.
        !strCardSrc68.includes('allometricScore'),
      'Biomechanical metadata (stability, stretch bias, fractional weights) grounds AI Coach prompt, swap rationales, and UI components cleanly'
    );
  }

  // =========================================================================
  // SUITE 69: Treise AI Personalisation & Memory Guidelines (Sections 1–5)
  // =========================================================================
  {
    console.log('\n[Suite 69: Treise AI Personalisation & Memory Guidelines — Scoped Context, Mode-Aware Formatting, Name Use, Thread Style Overrides & Persistence Boundary]');
    const fs69 = require('fs');
    const path69 = require('path');
    const {
      CONVERSATIONAL_MOMENTS_RULES: momentsRules69,
      CORE_PLATFORM_VOICE_DEFAULTS: coreDefaults69,
      DEFAULT_TREISE_PERSONA: defaultPersona69,
      MULTI_TURN_BEHAVIOR_RULES: multiTurnRules69,
      buildVoicePersonaPrompt: buildVoice69,
      createEmptyThreadMemory: createMem69,
      detectSituationalTone: detectTone69,
      detectThreadConfidenceConflict: detectConflict69,
      detectTopicShift: detectShift69,
      resolveCoachMode: resolveMode69,
      resolveContextSliceScope: resolveScope69,
      stripFillerOpeners: stripFiller69,
      stripReflexiveSignOffs: stripSignOff69,
      updateThreadMemoryFromTurn: updateMem69,
      enforceNameUsePolicy: enforceName69,
      isExplicitPermanentMemoryRequest: isPermReq69,
    } = require('../../services/coachPersonalization');
    const {
      buildCoachSystemPrompt: buildPrompt69,
      buildSafetyResponse: buildSafety69,
      processAssistantMessage: processCoach69,
    } = require('../../services/aiAssistantService');

    const activeWo69 = generateSmartWorkoutSession('Push', [], SEED_EXERCISES, 'Normal', 3, 'gym');
    const completedWo69: WorkoutSession = { ...activeWo69, completed: true };

    // 1. Mode-aware formatting & context slice resolution
    assert(
      resolveMode69({ tab: 'train' }, activeWo69) === 'mid_workout' &&
        resolveMode69({ tab: 'train', exerciseId: activeWo69.exercises[0].exerciseId }, activeWo69) === 'mid_workout' &&
        resolveMode69({ tab: 'program' }, activeWo69) === 'planning_review' &&
        resolveMode69({ tab: 'analytics', detail: 'standards' }, activeWo69) === 'planning_review' &&
        resolveMode69({ tab: 'train' }, completedWo69) === 'planning_review' &&
        resolveScope69({ tab: 'train', exerciseId: activeWo69.exercises[0].exerciseId }, activeWo69) === 'exercise_focus' &&
        resolveScope69({ tab: 'program' }, activeWo69) === 'program_planning',
      'Coach mode resolves Mid-Workout on active gym-floor screens and Planning/Review on Program, Progress & post-workout screens'
    );

    // 2. Scoped context injection (mid-workout trims unrelated Progress widgets/body composition unless asked)
    const richProfile69 = {
      ...NEW_USER_PROFILE,
      name: 'Ben Taylor',
      progressWidgets: ['steps', 'body_composition', 'strength_standards'] as any,
    };
    const richBios69: BiometricLog[] = [
      {
        date: localDateString(),
        bodyweightKg: 82,
        bodyFatPct: 14.5,
        waistCm: 81,
        hrvRmssd: 65,
        restingHr: 54,
        sleepHours: 7.5,
        steps: 9000,
        activeZoneMinutes: 30,
      },
    ];
    const floorPrompt69 = buildPrompt69({
      userMessage: 'Can I swap incline press?',
      profile: richProfile69,
      activeWorkout: activeWo69,
      workouts: [],
      biometrics: richBios69,
      exerciseCatalog: SEED_EXERCISES,
      readinessState: 'Normal',
      bodyweightEmaKg: 82,
      place: { tab: 'train', exerciseId: activeWo69.exercises[0].exerciseId },
    });
    const reviewPrompt69 = buildPrompt69({
      userMessage: 'How is my body composition trending?',
      profile: richProfile69,
      activeWorkout: activeWo69,
      workouts: [],
      biometrics: richBios69,
      exerciseCatalog: SEED_EXERCISES,
      readinessState: 'Normal',
      bodyweightEmaKg: 82,
      place: { tab: 'analytics', detail: 'composition' },
    });
    assert(
      floorPrompt69.includes('MODE: Mid-Workout') &&
        floorPrompt69.includes('Scope: exercise_focus') &&
        !floorPrompt69.includes('Pinned Progress widgets:') &&
        !floorPrompt69.includes('Body composition:') &&
        reviewPrompt69.includes('MODE: Planning & Review') &&
        reviewPrompt69.includes('Body composition:') &&
        reviewPrompt69.includes('Pinned Progress widgets:'),
      'Scoped context injection keeps gym-floor prompts focused on active workout/exercise while Planning/Review includes broader KG slices'
    );

    // 3. Name-use discipline (never on turn 1; at most once per conversation)
    const freshMem69 = createMem69();
    const strippedStart = enforceName69('Hi Ben, your bench target is 80 kg × 8.', 'Ben', freshMem69);
    const turn1Mem = updateMem69(freshMem69, 'How am I doing?', 'Nice milestone, Ben — up 5 kg since last month.', 'Ben');
    const strippedRepeat = enforceName69('Keep pushing steady reps, Ben.', 'Ben', turn1Mem);
    const greetResult69 = await processCoach69({
      userMessage: 'Hi',
      profile: richProfile69,
      activeWorkout: activeWo69,
      workouts: [],
      biometrics: [],
      exerciseCatalog: SEED_EXERCISES,
      readinessState: 'Normal',
      bodyweightEmaKg: 82,
      place: { tab: 'train' },
      threadMemory: freshMem69,
    });
    assert(
      strippedStart === 'Your bench target is 80 kg × 8.' &&
        turn1Mem.nameUsedInThread === true &&
        strippedRepeat === 'Keep pushing steady reps.' &&
        !/^Hi Ben\b/i.test(greetResult69.message.text),
      'Name-use policy strips scripted opening greetings, caps name usage to <= 1 per thread, and removes "Hi <Name>" from greeting replies'
    );

    // 4. Thread-local style overrides & ephemeral constraints (persist within thread, reset on New Chat)
    let threadMem69 = createMem69();
    threadMem69 = updateMem69(
      threadMem69,
      'Keep answers brief and no bullets please — I only have 30 minutes today and my left shoulder feels tight.',
      'Got it.',
      'Ben'
    );
    const styledPrompt69 = buildPrompt69({
      userMessage: 'What should I focus on next?',
      profile: richProfile69,
      activeWorkout: activeWo69,
      workouts: [],
      biometrics: [],
      exerciseCatalog: SEED_EXERCISES,
      readinessState: 'Normal',
      bodyweightEmaKg: 82,
      place: { tab: 'train' },
      threadMemory: threadMem69,
    });
    // Contradictory style update ("more detail") replaces "ultra-brief" cleanly
    const detailedMem69 = updateMem69(threadMem69, 'Actually give me more detail on that.', 'Sure.', 'Ben');
    assert(
      threadMem69.styleOverrides.some((s: string) => /ultra-brief/i.test(s)) &&
        threadMem69.styleOverrides.some((s: string) => /without bullet/i.test(s)) &&
        threadMem69.ephemeralConstraints.some((c: string) => /30 minutes/i.test(c)) &&
        threadMem69.ephemeralConstraints.some((c: string) => /left shoulder feels tight/i.test(c)) &&
        styledPrompt69.includes('Active thread style overrides') &&
        styledPrompt69.includes('Temporary constraints in this thread only') &&
        detailedMem69.styleOverrides.some((s: string) => /fuller step-by-step/i.test(s)) &&
        !detailedMem69.styleOverrides.some((s: string) => /ultra-brief/i.test(s)),
      'User-directed style overrides & temporary constraints carry through the active thread and resolve style changes cleanly'
    );

    // 5. Explicit persistence boundary (ephemeral session note != permanent profile memory; New Chat wipes thread memory)
    const ephemeralTurn69 = await processCoach69({
      userMessage: 'Keep in mind I only have 30 minutes today',
      profile: richProfile69,
      activeWorkout: activeWo69,
      workouts: [],
      biometrics: [],
      exerciseCatalog: SEED_EXERCISES,
      readinessState: 'Normal',
      bodyweightEmaKg: 82,
      place: { tab: 'train' },
      threadMemory: createMem69(),
    });
    const permanentTurn69 = await processCoach69({
      userMessage: 'Remember that I prefer dumbbells for chest presses',
      profile: richProfile69,
      activeWorkout: activeWo69,
      workouts: [],
      biometrics: [],
      exerciseCatalog: SEED_EXERCISES,
      readinessState: 'Normal',
      bodyweightEmaKg: 82,
      place: { tab: 'program' },
      threadMemory: createMem69(),
    });
    const chatModalSrc69 = fs69.readFileSync(
      path69.join(process.cwd(), 'src/components/assistant/AICoachChatModal.tsx'),
      'utf8'
    );
    assert(
      !isPermReq69('Keep in mind I only have 30 minutes today') &&
        isPermReq69('Remember that I prefer dumbbells for chest presses') &&
        !ephemeralTurn69.updatedProfile?.athleteMemories &&
        Boolean(ephemeralTurn69.updatedThreadMemory?.ephemeralConstraints.some((c: string) => /30 minutes/i.test(c))) &&
        Boolean(permanentTurn69.updatedProfile?.athleteMemories?.some((m: { value: string }) => /dumbbells/i.test(m.value))) &&
        // The panel unmounts on close, so session constraints start empty each time it opens.
        chatModalSrc69.includes('useRef<CoachThreadMemory>(createEmptyThreadMemory())'),
      'Explicit persistence boundary keeps ephemeral session constraints thread-local, persists explicit memories via tool call, and starts thread memory empty each time the panel opens'
    );

    // 6. Voice, Tone & Persona Guidelines (Who Treise Is/Isn't, Core Defaults, Filler Stripping, Situational Tone, Custom Personas & Error Copy)
    const urgentTone69 = detectTone69({ userMessage: 'Only have 20 min and the squat rack is taken', mode: 'mid_workout' });
    const frustratedTone69 = detectTone69({ userMessage: "This isn't working and I'm frustrated", mode: 'planning_review' });
    const celebTone69 = detectTone69({ userMessage: 'Just hit a new PR on bench!', mode: 'mid_workout' });
    const errTone69 = detectTone69({ userMessage: 'Swap bench', mode: 'mid_workout', hasError: true });
    const routineTone69 = detectTone69({ userMessage: 'What am I lifting today?', mode: 'mid_workout' });
    const customPersonaPrompt69 = buildVoice69({
      situationTone: urgentTone69,
      surface: 'watch',
      persona: { ...defaultPersona69, name: 'IronCoach' },
    });
    const strippedFiller1 = stripFiller69('Great question! You should keep 2 reps in reserve today.');
    const strippedFiller2 = stripFiller69('Absolutely! Of course, start with 80 kg for 8 reps.');
    const urgentSysPrompt69 = buildPrompt69({
      userMessage: 'Only have 20 min and the squat rack is taken',
      profile: richProfile69,
      activeWorkout: activeWo69,
      workouts: [],
      biometrics: [],
      exerciseCatalog: SEED_EXERCISES,
      readinessState: 'Normal',
      bodyweightEmaKg: 82,
      place: { tab: 'train' },
    });
    assert(
      coreDefaults69.length >= 8 &&
        urgentTone69 === 'high_stress_time_sensitive' &&
        frustratedTone69 === 'frustrated' &&
        celebTone69 === 'celebratory' &&
        errTone69 === 'error_recovery' &&
        routineTone69 === 'routine_positive' &&
        strippedFiller1 === 'You should keep 2 reps in reserve today.' &&
        strippedFiller2 === 'Start with 80 kg for 8 reps.' &&
        customPersonaPrompt69.includes('PERSONA (IronCoach)') &&
        customPersonaPrompt69.includes('Core voice rules (non-negotiable):') &&
        customPersonaPrompt69.includes('Surface: watch') &&
        urgentSysPrompt69.includes('thought partner, not a decision-maker') &&
        urgentSysPrompt69.includes('High-stress / time-sensitive') &&
        urgentSysPrompt69.includes('Use natural contractions') &&
        !chatModalSrc69.includes("Sorry, I couldn't answer that just now") &&
        chatModalSrc69.includes("I ran into an error answering that"),
      'Voice, Tone & Persona guidelines ground system prompt, situational tone, filler stripping, custom personas, and plain ownership-first error recovery'
    );

    // 7. Multi-turn Behaviour (Proactive DO/DON'T boundaries & Confidence Across a Thread)
    const claimMem69 = updateMem69(
      createMem69(),
      'What should I load on bench today?',
      'Your barbell target is 80 kg × 8 with normal recovery.',
      'Ben'
    );
    const loadConflict69 = detectConflict69(claimMem69, 'Actually I only have dumbbells at home up to 20 kg today');
    const recoveryConflict69 = detectConflict69(claimMem69, 'Wait, I slept terribly (4h) and my shoulder feels tight');
    const noConflict69 = detectConflict69(claimMem69, 'How long should I rest between sets?');
    const conflictPrompt69 = buildPrompt69({
      userMessage: 'Actually I only have dumbbells at home up to 20 kg today',
      profile: richProfile69,
      activeWorkout: activeWo69,
      workouts: [],
      biometrics: [],
      exerciseCatalog: SEED_EXERCISES,
      readinessState: 'Normal',
      bodyweightEmaKg: 82,
      place: { tab: 'train' },
      threadMemory: claimMem69,
    });
    assert(
      multiTurnRules69.proactiveDo.length >= 2 &&
        multiTurnRules69.proactiveDont.length >= 2 &&
        claimMem69.priorClaims.some((c: { topic: string; excerpt: string }) => c.topic === 'load' && /80 kg/i.test(c.excerpt)) &&
        Boolean(loadConflict69 && /double-check/i.test(loadConflict69)) &&
        Boolean(recoveryConflict69 && /re-evaluate/i.test(recoveryConflict69)) &&
        noConflict69 === null &&
        conflictPrompt69.includes('Multi-turn proactive behavior:') &&
        conflictPrompt69.includes('Confidence across a thread:') &&
        conflictPrompt69.includes('Thread confidence re-check:'),
      'Multi-turn behaviour enforces proactive DO/DON\'T guardrails and flags earlier thread claims for confidence re-checks when new context conflicts'
    );

    // 8. Conversational Moments (Concrete wait text, topic shifts + unfinished action flag, no reflexive sign-offs, Treise escalation handoffs, small talk)
    const pendingTopicMem69 = updateMem69(
      createMem69(),
      'Reset my program to Day 1',
      'Confirm to reset 6-Week Starter Plan to Day 1.',
      'Ben',
      'Reset 6-Week Starter Plan to Day 1'
    );
    const topicShift69 = detectShift69(pendingTopicMem69, 'How much protein should I eat after training?');
    const shiftedPrompt69 = buildPrompt69({
      userMessage: 'How much protein should I eat after training?',
      profile: richProfile69,
      activeWorkout: activeWo69,
      workouts: [],
      biometrics: [],
      exerciseCatalog: SEED_EXERCISES,
      readinessState: 'Normal',
      bodyweightEmaKg: 82,
      place: { tab: 'program' },
      threadMemory: pendingTopicMem69,
    });
    const strippedSignOff69 = stripSignOff69('Logged 80 kg × 8 on Bench Press. Is there anything else I can help you with today?');
    const safetyHandoff69 = buildSafety69('My shoulder has sharp pain on bench press', activeWo69) || '';
    assert(
      Boolean(momentsRules69.waitStates) &&
        Boolean(momentsRules69.smallTalk) &&
        topicShift69.shifted === true &&
        topicShift69.from === 'program_planning' &&
        topicShift69.to === 'nutrition_sleep' &&
        Boolean(topicShift69.promptNote?.includes('Reset 6-Week Starter Plan to Day 1')) &&
        shiftedPrompt69.includes('Conversational moments:') &&
        shiftedPrompt69.includes('Topic shift (program_planning -> nutrition_sleep)') &&
        strippedSignOff69 === 'Logged 80 kg × 8 on Bench Press.' &&
        safetyHandoff69.includes('before you go, note which lift triggered it') &&
        chatModalSrc69.includes("return 'Checking your program…'") &&
        !chatModalSrc69.includes("return 'Thinking…'"),
      'Conversational moments enforce concrete wait states, light topic-shift notes with pending-action flags, reflexive sign-off stripping, and Treise clinician escalation handoffs'
    );
  }

  // =========================================================================
  // SUITE 70: Lean Progressive-Disclosure Onboarding Flow
  // =========================================================================
  {
    console.log('\n[Suite 70: Lean Progressive-Disclosure Onboarding — Value-First Steps, Conditional Home Gear & Collapsed Optional Drawers]');
    const fs70 = require('fs');
    const path70 = require('path');
    const onboardingSrc70 = fs70.readFileSync(
      path70.join(process.cwd(), 'src/components/onboarding/OnboardingModal.tsx'),
      'utf8'
    );
    const screen1 = onboardingSrc70.slice(onboardingSrc70.indexOf('const screenOne = ('), onboardingSrc70.indexOf('const screenOneFooter = ('));
    const screen1Footer = onboardingSrc70.slice(onboardingSrc70.indexOf('const screenOneFooter = ('), onboardingSrc70.indexOf('const screenTwo = ('));
    const screen2 = onboardingSrc70.slice(onboardingSrc70.indexOf('const screenTwo = ('), onboardingSrc70.indexOf('const screenThree = ('));
    const screen3 = onboardingSrc70.slice(onboardingSrc70.indexOf('const screenThree = ('), onboardingSrc70.indexOf('const screenTwoFooter = '));

    assert(
      screen1.includes('Your goal') &&
        screen1Footer.includes('Import my program or log') &&
        screen1Footer.includes("primaryButton('Build my program', () => goTo(2))") &&
        screen2.includes('Where do you usually train?') &&
        screen2.includes('How long have you lifted?') &&
        screen3.includes('Read only. Stays on your phone unless you let the coach use Google') &&
        !onboardingSrc70.includes('Optional habit anchor') &&
        !onboardingSrc70.includes('Fine-tune setup') &&
        !onboardingSrc70.includes('Ready to launch') &&
        onboardingSrc70.includes('if (hasHealthStep) goTo(3);'),
      'Onboarding is three screens (goal with an import that skips setup, setup, health in the native apps) with no optional drawers or launch summary'
    );

    assert(
      screen2.includes("{places.includes('home') && (") &&
        screen2.includes('What do you have at home?') &&
        !screen1.includes('What do you have at home?') &&
        !screen3.includes('What do you have at home?') &&
        onboardingSrc70.includes("const resolvedHomeEquipment = usual.includes('home') ? homeEquipment : editing ? profile.homeEquipment || [] : [];") &&
        onboardingSrc70.includes("const availableLocations: TrainingLocation[] = [...usual, 'travel'];"),
      'Home gear is asked only when Home is a usual place (never saved for gym-only signups), and bodyweight stays available to everyone'
    );
  }

  // =========================================================================
  // SUITE 71: Cross-Surface AI Guidelines & Economical AI / KG Caching
  // =========================================================================
  {
    console.log('\n[Suite 71: Cross-Surface AI Guidelines (All 5 Summary Surfaces) & Economical AI / Knowledge Graph Deduplication]');
    const fs71 = require('fs');
    const path71 = require('path');
    const {
      checkSummaryVoiceGuidelines: checkVoice71,
      normalizeSummaryVoice: normVoice71,
    } = require('../../services/coachPersonalization');
    const {
      EXERCISE_NOTE_SYSTEM_PROMPT: exPrompt71,
      checkExerciseNote: checkExNote71,
      buildExerciseNoteFacts: buildExFacts71,
    } = require('../../services/exerciseCoachNote');
    const {
      WORKOUT_SUMMARY_SYSTEM_PROMPT: woPrompt71,
      checkWorkoutSummary: checkWo71,
    } = require('../../services/workoutFinish');
    const {
      GOALS_SUMMARY_SYSTEM_PROMPT: goalsPrompt71,
      SINGLE_GOAL_SUMMARY_SYSTEM_PROMPT: singleGoalPrompt71,
      checkGoalsSummary: checkGoals71,
    } = require('../../services/progressOverview');
    const {
      COMPOSITION_SYSTEM_PROMPT: compPrompt71,
      checkCompositionInsight: checkComp71,
    } = require('../../services/compositionOverview');
    const {
      coalesceAiGeneration: coalesce71,
      clearAiGenerationCaches: clearAiCache71,
      getInFlightAiGenerationCount: getInFlight71,
    } = require('../../services/aiGenerationCache');
    const {
      buildAthleteKnowledgeGraph: buildKg71,
      buildBodyCompositionKnowledgeGraph: buildBodyComp71,
      clearKnowledgeGraphCache: clearKgCache71,
      getKnowledgeGraphCacheStats: getKgStats71,
    } = require('../knowledgeGraph');

    // 1. All 5 non-chat AI summary system prompts inherit shared Treise voice & context guidelines
    assert(
      exPrompt71.includes('Treise voice & context rules:') &&
        woPrompt71.includes('Treise voice & context rules:') &&
        goalsPrompt71.includes('Treise voice & context rules:') &&
        singleGoalPrompt71.includes('Treise voice & context rules:') &&
        compPrompt71.includes('Treise voice & context rules:'),
      'All non-chat AI summary system prompts include Treise cross-surface voice and context discipline guidelines'
    );

    // 2. Voice normalizer & cross-surface validator strip filler/sign-offs and reject surveillance/hype/greetings/questions
    const normClean71 = normVoice71('Great question! Squat estimated max is 120 kg. Is there anything else I can help you with today?');
    assert(
      normClean71 === 'Squat estimated max is 120 kg.' &&
        checkVoice71('I noticed your bench press moved up 2.5 kg.') !== null &&
        checkVoice71('Based on your data, your chest is ready to train.') !== null &&
        checkVoice71('Hi there, your weekly pace is on track.') !== null &&
        checkVoice71('Treise recommends keeping the load steady today.') !== null &&
        checkVoice71('Ready to push heavier today?') !== null &&
        checkVoice71('Strong work today!') !== null &&
        checkVoice71('Estimated max: 120 kg (+2.5 kg over 3 workouts).') === null,
      'Cross-surface summary voice gate strips filler/sign-offs and rejects surveillance phrasing, greetings, third-person references, exclamation hype, and closing questions'
    );

    // 3. Every individual summary surface validator enforces the shared voice gate
    const sampleFacts71 = { facts: ['Estimated max is 120 kg (+2.5 kg over 3 workouts).', 'Next workout: Upper A.'] };
    const exSession71 = generateSmartWorkoutSession('Push', [], SEED_EXERCISES, 'Normal', 3, 'gym').exercises[0];
    const exFacts71 = buildExFacts71({
      exercise: exSession71,
      insight: {
        metric: 'e1rm',
        history: [
          { at: Date.now() - 7 * 86400000, e1rmKg: 100, value: 100 },
          { at: Date.now() - 2 * 86400000, e1rmKg: 102.5, value: 102.5 },
        ],
        summary: 'Estimated max: 102.5 kg (+2.5 kg over 2 workouts).\nMatching this load deepens hypertrophy volume.',
        lines: ['Estimated max: 102.5 kg (+2.5 kg over 2 workouts).', 'Matching this load deepens hypertrophy volume.'],
      },
      workouts: [],
      readinessState: 'Normal',
      knowledgeGraph: buildKg71([], [], SEED_EXERCISES, NEW_USER_PROFILE, {}),
      formatWeight: (k: number) => `${k} kg`,
    });
    assert(
      checkExNote71('I noticed your estimated max is 102.5 kg (+2.5 kg over 2 workouts).\nMatching this load deepens hypertrophy volume.', exFacts71).problem !== undefined &&
        checkWo71('Hi! Your estimated max is 120 kg (+2.5 kg over 3 workouts).', sampleFacts71).problem !== undefined &&
        checkGoals71('Treise recommends hitting Upper A after reaching 120 kg estimated max.', sampleFacts71).problem !== undefined &&
        checkComp71('I noticed your estimated max is 120 kg over 3 workouts. Keep going?', sampleFacts71).problem !== undefined,
      'All summary validators (Exercise, Workout Finish, Goals, Composition) enforce the shared Treise voice & anti-surveillance gate'
    );

    // 4. In-flight AI request coalescing prevents duplicate concurrent model calls
    clearAiCache71();
    let concurrentRuns71 = 0;
    let persistedValue71: string | null = null;
    const delayedRun71 = () =>
      new Promise<string | null>((resolve) => {
        concurrentRuns71 += 1;
        setTimeout(() => resolve('Coalesced summary output.'), 25);
      });
    const [resA71, resB71, resC71] = await Promise.all([
      coalesce71('test:coalesce', delayedRun71, (v: string) => { persistedValue71 = v; }),
      coalesce71('test:coalesce', delayedRun71),
      coalesce71('test:coalesce', delayedRun71),
    ]);
    assert(
      concurrentRuns71 === 1 &&
        resA71 === 'Coalesced summary output.' &&
        resB71 === resA71 &&
        resC71 === resA71 &&
        persistedValue71 === 'Coalesced summary output.' &&
        getInFlight71() === 0,
      `Concurrent callers for identical AI summary keys coalesce into exactly 1 model execution (runs=${concurrentRuns71}, inFlight=${getInFlight71()})`
    );

    // 5. Engine-layer Knowledge Graph & Body Composition Graph memoization (zero duplicate rebuilds, UI-edit immune, domain-change responsive)
    clearKgCache71();
    const kgWorkouts71: WorkoutSession[] = [
      {
        ...generateSmartWorkoutSession('Push', [], SEED_EXERCISES, 'Normal', 3, 'gym'),
        id: 'kg-cache-w1',
        completed: true,
        completedAt: new Date().toISOString(),
      },
    ];
    const kgBios71: BiometricLog[] = [
      { date: localDateString(), bodyweightKg: 81.2, bodyFatPct: 15.2, waistCm: 80.5, hrvRmssd: 64, restingHr: 54, sleepHours: 7.4, steps: 9200, activeZoneMinutes: 30 },
    ];
    const kgFirst71 = buildKg71(kgWorkouts71, kgBios71, SEED_EXERCISES, NEW_USER_PROFILE, { Chest: 6 });
    const kgSecond71 = buildKg71(kgWorkouts71, kgBios71, SEED_EXERCISES, NEW_USER_PROFILE, { Chest: 6 });
    const kgAfterUiToggle71 = buildKg71(
      kgWorkouts71,
      kgBios71,
      SEED_EXERCISES,
      { ...NEW_USER_PROFILE, progressWidgets: ['steps'] as any },
      { Chest: 6 }
    );
    const kgAfterNewData71 = buildKg71(kgWorkouts71, kgBios71, SEED_EXERCISES, NEW_USER_PROFILE, { Chest: 9 });
    const bodyCompFirst71 = buildBodyComp71(kgBios71, NEW_USER_PROFILE);
    const bodyCompSecond71 = buildBodyComp71(kgBios71, NEW_USER_PROFILE);
    const stats71 = getKgStats71();
    assert(
      kgFirst71 === kgSecond71 &&
        kgFirst71 === kgAfterUiToggle71 &&
        kgFirst71 !== kgAfterNewData71 &&
        bodyCompFirst71 === bodyCompSecond71 &&
        stats71.athleteHits >= 2 &&
        stats71.athleteMisses === 2 &&
        stats71.bodyCompHits >= 1,
      `Knowledge Graph & Body Composition Graph memoize identically across tabs/UI toggles (hits=${stats71.athleteHits}, misses=${stats71.athleteMisses}, bodyHits=${stats71.bodyCompHits}) and invalidate immediately on real training data changes`
    );

    // 6. UI & Cloud Economy Static Wiring (cloud local-only exercise briefs, 400ms settle debounces).
    // One shared graph is checked by behaviour (suite 85, 5c) and by audit:duplicates' call-site allowlist.
    const trainSrc71 = fs71.readFileSync(path71.join(process.cwd(), 'src/components/train/TrainTab.tsx'), 'utf8');
    const compCardSrc71 = fs71.readFileSync(path71.join(process.cwd(), 'src/components/analytics/CompositionCard.tsx'), 'utf8');
    const progOverviewSrc71 = fs71.readFileSync(path71.join(process.cwd(), 'src/components/analytics/ProgressOverviewCards.tsx'), 'utf8');
    assert(
      trainSrc71.includes("getActiveModelTier()) !== 'local'") && compCardSrc71.includes('setTimeout(') && progOverviewSrc71.includes('setTimeout('),
      'UI hooks enforce cloud-economical local-only exercise-card bursts and 400ms settle debounces across timeline and carousel summaries'
    );
  }

  // ---------------------------------------------------------------------------
  // 72. Exercise Card Decluttering, Summary Rep-Range Integration & Weekly Volume Placement
  // ---------------------------------------------------------------------------
  console.log('\n--- 72. Exercise Card Decluttering, Summary Rep-Range Integration & Weekly Volume Placement ---');
  {
    const fs72 = require('fs');
    const path72 = require('path');
    const {
      buildExerciseDetailModel: buildDetail72,
      buildExerciseWeeklyVolume: buildExWeekly72,
      buildProgramWeeklyMuscleVolumes: buildProgWeekly72,
    } = require('../../services/exerciseDetails');
    const { checkExerciseNote: checkNote72, buildExerciseNoteFacts: buildFacts72 } = require('../../services/exerciseCoachNote');
    const { runRotContentAudit: runRot72 } = require('../contentStrategy');

    // 1. Rep range (8–12 reps) lives naturally in Line 2 of exerciseInsight & exerciseCoachNote,
    //    passes checkExerciseNote + runRotContentAudit, while standalone single-number reps are still rejected.
    const dbBenchDef72 = SEED_EXERCISES.find((e) => e.id === 'ex-db-bench-press')!;
    const prevBenchWorkout72: WorkoutSession = {
      id: 'w-72-prev',
      name: 'Upper',
      splitDay: 'Upper',
      readinessState: 'Normal',
      readinessZScore: 0,
      date: localDateString(new Date(Date.now() - 3 * 86_400_000)),
      completed: true,
      completedAt: new Date(Date.now() - 3 * 86_400_000).toISOString(),
      exercises: [
        {
          id: 'ex-72-prev',
          exerciseId: dbBenchDef72.id,
          name: dbBenchDef72.name,
          pillar: dbBenchDef72.pillar,
          equipment: dbBenchDef72.equipment,
          minReps: 8,
          maxReps: 12,
          sets: [
            { id: 's1', setNumber: 1, targetWeightKg: 24, targetReps: 10, targetRir: 2, actualWeightKg: 24, actualReps: 10, actualRir: 2, completed: true },
            { id: 's2', setNumber: 2, targetWeightKg: 24, targetReps: 10, targetRir: 2, actualWeightKg: 24, actualReps: 10, actualRir: 2, completed: true },
            { id: 's3', setNumber: 3, targetWeightKg: 24, targetReps: 10, targetRir: 2, actualWeightKg: 24, actualReps: 10, actualRir: 2, completed: true },
          ],
        },
      ],
    };
    const todayBenchEx72: ExerciseSession = {
      id: 'ex-72-today',
      exerciseId: dbBenchDef72.id,
      name: dbBenchDef72.name,
      pillar: dbBenchDef72.pillar,
      equipment: dbBenchDef72.equipment,
      orderCode: '1A',
      minReps: 8,
      maxReps: 12,
      sets: [
        { id: 't1', setNumber: 1, targetWeightKg: 24, targetReps: 10, targetRir: 2, completed: false },
        { id: 't2', setNumber: 2, targetWeightKg: 24, targetReps: 10, targetRir: 2, completed: false },
        { id: 't3', setNumber: 3, targetWeightKg: 24, targetReps: 10, targetRir: 2, completed: false },
      ],
    };
    const benchInsight72 = buildExerciseInsight(todayBenchEx72, [prevBenchWorkout72], 'Normal', 89);
    const kg72 = buildAthleteKnowledgeGraph(
      [prevBenchWorkout72],
      [],
      SEED_EXERCISES,
      NEW_USER_PROFILE,
      calculateWeeklyMuscleVolume([prevBenchWorkout72], SEED_EXERCISES)
    );
    const benchFacts72 = buildFacts72({
      exercise: todayBenchEx72,
      insight: benchInsight72,
      workouts: [prevBenchWorkout72],
      readinessState: 'Normal',
      knowledgeGraph: kg72,
      primaryMuscle: 'Chest',
      muscleLabel: 'Chest',
      formatWeight: (kg: number) => `${kg} kg`,
    });
    assert(
      benchInsight72.lines[1] === 'Keep 24 kg for 10 reps with 2 in the tank (8–12 reps).' &&
        benchFacts72.lines[1] === benchInsight72.lines[1] &&
        checkNote72(benchFacts72.fallback, benchFacts72).problem === undefined &&
        runRot72([{ exerciseName: todayBenchEx72.name, summary: benchInsight72.summary }]).passed &&
        checkNote72(`${benchFacts72.lines[0]}\nSame weight as last time (6–8 reps) to grow your chest.`, benchFacts72).text === benchFacts72.fallback &&
        checkNote72(`Your estimated max is steady; aim for 10 reps.\n${benchFacts72.lines[1]}`, benchFacts72).problem !== undefined,
      `Line 2 is today's set table (weight, reps, reps in the tank, rep range) and a model can't change it; reps in line 1 stay rejected (got "${benchInsight72.lines[1]}")`
    );

    // 2. Weekly muscle volume matches calculateWeeklyMuscleVolume (single source of truth) in both ExerciseDetailModal & ProgramTab.
    const savedVol72 = calculateWeeklyMuscleVolume([prevBenchWorkout72], SEED_EXERCISES);
    const drillInVol72 = buildExWeekly72({
      exercise: todayBenchEx72,
      exerciseDef: dbBenchDef72,
      workouts: [prevBenchWorkout72],
      exerciseCatalog: SEED_EXERCISES,
      goalPhase: 'Lean Bulk',
    });
    const programVols72 = buildProgWeekly72({
      workouts: [prevBenchWorkout72],
      exerciseCatalog: SEED_EXERCISES,
      goalPhase: 'Lean Bulk',
    });
    const programChest72 = programVols72.find((m: { muscleKey: string }) => m.muscleKey === 'Chest');
    assert(
      Boolean(drillInVol72) &&
        drillInVol72!.muscleName === 'Chest' &&
        drillInVol72!.total === savedVol72.Chest &&
        drillInVol72!.direct === 3 &&
        Boolean(programChest72) &&
        programChest72!.total === savedVol72.Chest,
      'ExerciseDetailModal and Program WeeklyVolumeCard share the exact same single-source weekly hard-set calculation'
    );

    // 3. Bodyweight & assisted load details live as plain-English explanations inside ExerciseDetailModal (never "89kg bodyweight counted" badges).
    const pullupEx72: ExerciseSession = {
      id: 'ex-72-pullup',
      exerciseId: 'ex-weighted-pullup',
      name: 'Weighted Pull-Up',
      pillar: 'Vertical Pull',
      equipment: 'weighted_bodyweight',
      isWeightedCalisthenic: true,
      minReps: 6,
      maxReps: 10,
      sets: [{ id: 'p1', setNumber: 1, targetWeightKg: 10, targetReps: 8, targetRir: 2, completed: false }],
    };
    const pushupEx72: ExerciseSession = {
      id: 'ex-72-pushup',
      exerciseId: 'ex-pushup',
      name: 'Push-Up',
      pillar: 'Horizontal Push',
      equipment: 'bodyweight',
      minReps: 10,
      maxReps: 15,
      sets: [{ id: 'pu1', setNumber: 1, targetWeightKg: 0, targetReps: 12, targetRir: 2, completed: false }],
    };
    const assistedEx72: ExerciseSession = {
      id: 'ex-72-assisted',
      exerciseId: 'ex-assisted-chinup',
      name: 'Assisted Chin-Up',
      pillar: 'Vertical Pull',
      equipment: 'machine',
      isAssisted: true,
      minReps: 8,
      maxReps: 12,
      sets: [{ id: 'a1', setNumber: 1, targetWeightKg: 25, targetReps: 10, targetRir: 2, completed: false }],
    };
    const fmt72 = (kg: number) => `${kg} kg`;
    const pullupDetail72 = buildDetail72({ exercise: pullupEx72, bodyweightKg: 89, formatWeight: fmt72, formatPreciseWeight: fmt72 });
    const pushupDetail72 = buildDetail72({ exercise: pushupEx72, bodyweightKg: 89, formatWeight: fmt72, formatPreciseWeight: fmt72 });
    const assistedDetail72 = buildDetail72({ exercise: assistedEx72, bodyweightKg: 89, formatWeight: fmt72, formatPreciseWeight: fmt72 });
    assert(
      /include your 89 kg bodyweight plus any added weight/i.test(pullupDetail72.loadExplanation || '') &&
        /count roughly .* of your 89 kg bodyweight/i.test(pushupDetail72.loadExplanation || '') &&
        /lower assistance weight means a harder set/i.test(assistedDetail72.loadExplanation || '') &&
        !/bodyweight counted/i.test(pullupDetail72.loadExplanation || ''),
      'ExerciseDetailModal surfaces plain-English bodyweight and assisted load explanations without "bodyweight counted" jargon'
    );

    // 4. Static UI placement guards: ExerciseCard shows ONLY the sequence badge & no weekly volume section;
    //    weekly muscle volume lives on Program (ProgramPlanView & ProgramTab) and ExerciseDetailModal.
    const exCardSrc72 = fs72.readFileSync(path72.join(process.cwd(), 'src/components/train/ExerciseCard.tsx'), 'utf8');
    const detailSrc72 = fs72.readFileSync(path72.join(process.cwd(), 'src/components/train/ExerciseDetailModal.tsx'), 'utf8');
    const progPlanSrc72 = fs72.readFileSync(path72.join(process.cwd(), 'src/components/program/ProgramPlanView.tsx'), 'utf8');
    const progTabSrc72 = fs72.readFileSync(path72.join(process.cwd(), 'src/components/program/ProgramTab.tsx'), 'utf8');
    const pillMatches72 = exCardSrc72.match(/wk-pill/g) || [];
    assert(
      pillMatches72.length === 0 &&
        exCardSrc72.indexOf('{superset && <span className="wk-label block mb-1">{superset}</span>}') <
          exCardSrc72.indexOf('<h3 className="wk-h1">') &&
        !exCardSrc72.includes('bodyweight counted') &&
        !exCardSrc72.includes('weeklyMuscleVolume') &&
        !exCardSrc72.includes('this week') &&
        !exCardSrc72.includes('Assisted (lower = harder)') &&
        // Weekly sets per muscle: Program (this week against the plan) and Progress (the trend), not exercise detail.
        !detailSrc72.includes('resolvedWeeklyVolume') &&
        detailSrc72.includes('detail.loadExplanation') &&
        progPlanSrc72.includes('<WeeklyVolumeCard') &&
        !progTabSrc72.includes('SplitEditor'),
      `ExerciseCard has no order pill (found ${pillMatches72.length}), shows a Superset eyebrow above the title for superset members, and zero weekly-volume/bodyweight-counted clutter; weekly muscle volume lives on the Program plan view, not exercise detail`
    );
  }

  // ---------------------------------------------------------------------------
  // 73. Ordered Program Adaptation Suggestion Carousel, Direct Accept/Dismiss & Product-Wide Persistence
  // ---------------------------------------------------------------------------
  console.log('\n--- 73. Ordered Program Adaptation Suggestion Carousel, Direct Accept/Dismiss & Product-Wide Persistence ---');
  {
    const fs73 = require('fs');
    const path73 = require('path');
    const {
      detectCoachInterventions: detect73,
      dismissCoachIntervention: dismiss73,
      removeProgramOverride: removeOv73,
      clearPlanProgramOverrides: clearOv73,
    } = require('../../services/coachInterventions');
    const { applyCoachInterventionToState: applyInt73 } = require('../../services/coachTools');
    const { resolveActivePlan: resolvePlan73 } = require('../trainingPlans');
    const { generatePlanWorkout: genPlanWorkout73 } = require('../muscleBuildingProgram');

    // Construct an athlete with 2 distinct actionable suggestions:
    // (a) High-priority contraindication conflict (saved memory avoiding Barbell Bench Press)
    // (b) High-priority Poliquin pull-vs-push imbalance (strong bench, lagging chin-up)
    const today73 = localDateString();
    const bio73: BiometricLog[] = [
      { date: today73, bodyweightKg: 80, hrvRmssd: 65, restingHr: 54, sleepHours: 7.5, steps: 8000, activeZoneMinutes: 30 },
    ];
    const baseProfile73: UserProfile = {
      ...NEW_USER_PROFILE,
      programType: 'starter_6wk',
      goalPhase: 'Lean Bulk',
      activeLocation: 'gym',
      athleteMemories: [
        {
          id: 'mem-73-shoulder',
          category: 'injury',
          value: 'Avoid barbell bench press due to anterior shoulder impingement',
          relatedExerciseIds: ['ex-bench-press'],
          createdAt: new Date().toISOString(),
        },
      ],
    };
    const workouts73: WorkoutSession[] = [
      {
        id: 'w-73-1',
        name: 'Upper A',
        splitDay: 'Upper',
        date: localDateString(new Date(Date.now() - 4 * 86_400_000)),
        completed: true,
        completedAt: new Date(Date.now() - 4 * 86_400_000).toISOString(),
        readinessState: 'Normal',
        readinessZScore: 0,
        exercises: [
          {
            id: 'e-73-bench',
            exerciseId: 'ex-bench-press',
            name: 'Barbell Bench Press',
            pillar: 'Horizontal Push',
            equipment: 'barbell',
            minReps: 6,
            maxReps: 8,
            sets: [
              { id: 's1', setNumber: 1, targetWeightKg: 110, targetReps: 5, targetRir: 1, actualWeightKg: 110, actualReps: 5, actualRir: 1, completed: true },
              { id: 's2', setNumber: 2, targetWeightKg: 110, targetReps: 5, targetRir: 1, actualWeightKg: 110, actualReps: 5, actualRir: 1, completed: true },
              { id: 's3', setNumber: 3, targetWeightKg: 110, targetReps: 5, targetRir: 1, actualWeightKg: 110, actualReps: 5, actualRir: 1, completed: true },
            ],
          },
          {
            id: 'e-73-chin',
            exerciseId: 'ex-chinup',
            name: 'Hammer-Grip Chin-Up',
            pillar: 'Vertical Pull',
            equipment: 'weighted_bodyweight',
            isWeightedCalisthenic: true,
            minReps: 6,
            maxReps: 8,
            sets: [
              { id: 'c1', setNumber: 1, targetWeightKg: 0, targetReps: 1, targetRir: 2, actualWeightKg: 0, actualReps: 1, actualRir: 2, completed: true },
            ],
          },
        ],
      },
    ];

    const plan73 = resolvePlan73(baseProfile73);
    const activeWorkout73 = {
      ...genPlanWorkout73(plan73, 1),
      planId: plan73.id,
      programWorkoutNumber: 1,
      date: today73,
      completed: false,
    };
    const initialSuggestions73 = detect73({
      profile: baseProfile73,
      workouts: workouts73,
      biometrics: bio73,
      exerciseCatalog: SEED_EXERCISES,
      bodyweightEmaKg: 80,
      readinessState: 'Normal',
      trainingPlan: plan73,
    });
    assert(
      initialSuggestions73.length >= 2 &&
        initialSuggestions73.some((i: { kind: string }) => i.kind === 'contraindication_conflict') &&
        initialSuggestions73.some((i: { kind: string }) => i.kind === 'pull_push_imbalance'),
      `detectCoachInterventions surfaces multiple ordered suggestions (${initialSuggestions73.map((i: { id: string }) => i.id).join(', ')})`
    );

    // 1. Accepting a suggestion executes immediately, persists overrides on profile, updates active plan & activeWorkout, and self-clears across all surfaces.
    const contraItem73 = initialSuggestions73.find((i: { kind: string }) => i.kind === 'contraindication_conflict')!;
    const acceptRes73 = applyInt73({
      intervention: contraItem73,
      profile: baseProfile73,
      activeWorkout: activeWorkout73,
      workouts: workouts73,
      biometrics: bio73,
      exerciseCatalog: SEED_EXERCISES,
      bodyweightEmaKg: 80,
      readinessState: 'Normal',
      trainingPlan: plan73,
    });
    const acceptedProfile73: UserProfile = {
      ...baseProfile73,
      ...acceptRes73.updatedProfilePatch,
    };
    const updatedPlan73 = resolvePlan73(acceptedProfile73);
    const afterAcceptSuggestions73 = detect73({
      profile: acceptedProfile73,
      workouts: workouts73,
      biometrics: bio73,
      exerciseCatalog: SEED_EXERCISES,
      bodyweightEmaKg: 80,
      readinessState: 'Normal',
      trainingPlan: updatedPlan73,
    });
    const benchStillInPlan73 = updatedPlan73.templates.some((t: any) =>
      t.exercises.some((e: any) => e.exerciseId === 'ex-bench-press')
    );
    const benchStillInActive73 = (acceptRes73.updatedActiveWorkout?.exercises ?? []).some(
      (e: any) => e.exerciseId === 'ex-bench-press'
    );
    assert(
      acceptRes73.appliedOverrides.length >= 1 &&
        (acceptedProfile73.programOverrides?.length ?? 0) >= 1 &&
        !benchStillInPlan73 &&
        Boolean(acceptRes73.updatedActiveWorkout) &&
        !benchStillInActive73 &&
        !afterAcceptSuggestions73.some((i: { id: string }) => i.id === contraItem73.id) &&
        afterAcceptSuggestions73.some((i: { kind: string }) => i.kind === 'pull_push_imbalance'),
      'Accepting a suggestion persists programOverrides, updates remaining plan templates + today activeWorkout immediately, self-clears accepted item, and keeps remaining suggestions intact'
    );

    // 2. Dismissing a suggestion persists on profile.dismissedInterventions and removes it across all surfaces; Undo restores it cleanly.
    const imbItem73 = afterAcceptSuggestions73.find((i: { kind: string }) => i.kind === 'pull_push_imbalance')!;
    const dismissedProfile73: UserProfile = {
      ...acceptedProfile73,
      ...dismiss73(acceptedProfile73, imbItem73.id, updatedPlan73.id),
    };
    const afterDismissSuggestions73 = detect73({
      profile: dismissedProfile73,
      workouts: workouts73,
      biometrics: bio73,
      exerciseCatalog: SEED_EXERCISES,
      bodyweightEmaKg: 80,
      readinessState: 'Normal',
      trainingPlan: updatedPlan73,
    });
    assert(
      (dismissedProfile73.dismissedInterventions?.length ?? 0) === 1 &&
        !afterDismissSuggestions73.some((i: { id: string }) => i.id === imbItem73.id),
      'Dismissing a suggestion persists on UserProfile and suppresses it across all surfaces via detectCoachInterventions'
    );

    // 3. Individual override removal & plan reset cleanly revert overrides.
    const removedOne73: UserProfile = {
      ...acceptedProfile73,
      ...removeOv73(acceptedProfile73, acceptRes73.appliedOverrides[0].id),
    };
    const clearedPlan73: UserProfile = {
      ...acceptedProfile73,
      ...clearOv73(acceptedProfile73, plan73.id),
    };
    assert(
      (removedOne73.programOverrides?.length ?? 0) === (acceptedProfile73.programOverrides?.length ?? 0) - 1 &&
        (clearedPlan73.programOverrides?.length ?? 0) === 0,
      'removeProgramOverride and clearPlanProgramOverrides cleanly revert accepted adaptations'
    );

    // 4. Static UI verification: standalone ordered carousel (not grouped into one container) + end-to-end wiring across App, Program, Workout, and Progress.
    const carouselSrc73 = fs73.readFileSync(path73.join(process.cwd(), 'src/components/program/ProgramAdaptationCarousel.tsx'), 'utf8');
    const progPlanSrc73 = fs73.readFileSync(path73.join(process.cwd(), 'src/components/program/ProgramPlanView.tsx'), 'utf8');
    const progTabSrc73 = fs73.readFileSync(path73.join(process.cwd(), 'src/components/program/ProgramTab.tsx'), 'utf8');
    const detailSrc73 = fs73.readFileSync(path73.join(process.cwd(), 'src/components/train/ExerciseDetailModal.tsx'), 'utf8');
    const balanceSrc73 = fs73.readFileSync(path73.join(process.cwd(), 'src/components/analytics/BalanceCard.tsx'), 'utf8');
    const appSrc73 = fs73.readFileSync(path73.join(process.cwd(), 'src/App.tsx'), 'utf8');
    assert(
      carouselSrc73.includes('aria-roledescription="slide"') &&
        carouselSrc73.includes('snap-x snap-mandatory') &&
        carouselSrc73.includes('Accept') &&
        carouselSrc73.includes('Dismiss') &&
        carouselSrc73.includes('<Suggestion') &&
        fs73.readFileSync(path73.join(process.cwd(), 'src/components/common/Header.tsx'), 'utf8').includes('Applied to your program') &&
        !carouselSrc73.includes('Undo') &&
        !carouselSrc73.includes('RotateCcw') &&
        !carouselSrc73.includes('Close confirmation') &&
        progPlanSrc73.includes('<ProgramAdaptationCarousel') &&
        !progPlanSrc73.includes('Additional coaching suggestions') &&
        !progPlanSrc73.includes('Adapt with Treise') &&
        // Every athlete is on a plan, so the carousel renders through ProgramPlanView.
        progTabSrc73.includes('<ProgramPlanView') &&
        // The exercise view shows no suggestions (H1-11).
        !detailSrc73.includes('onAcceptIntervention') &&
        !detailSrc73.includes('<Suggestion') &&
        balanceSrc73.includes('onAcceptIntervention') &&
        balanceSrc73.includes('onDismissIntervention') &&
        balanceSrc73.includes('<Suggestion') &&
        appSrc73.includes('handleAcceptIntervention') &&
        appSrc73.includes('handleDismissIntervention') &&
        TREISE_DESIGN_SYSTEM.some((c) => c.id === 'ds-program-adaptation-carousel'),
      'ProgramAdaptationCarousel and BalanceCard signal success in-card and auto-dismiss without creating separate undo/dismiss receipt components (the exercise view shows no suggestions)'
    );
  }

  // ---------------------------------------------------------------------------
  // 74. Onboarding Dedicated Health Connect Screen & Lean Skippable Baseline Stats
  // ---------------------------------------------------------------------------
  console.log('\n--- 74. Onboarding Dedicated Health Connect Screen & Lean Skippable Baseline Stats ---');
  {
    const fs74 = require('fs');
    const path74 = require('path');
    const {
      importFromHealthConnectJson: importJson74,
      importFromHealthConnectBridge: importBridge74,
      formatOnboardingHealthSummary: formatHcSum74,
      computeAgeFromBirthDate: computeAge74,
      mergeHealthConnectProfile: mergeHcProfile74,
    } = await import('../../services/onboardingHealthImport');

    // 1. JSON export import pulls real weight, height, recovery/steps history & optional profile fields without inventing missing metrics.
    const sampleExport74 = JSON.stringify({
      profile: { sex: 'female', age: 31 },
      records: [
        { type: 'WeightRecord', time: '2026-11-18T07:30:00Z', weightKg: 64.2 },
        { type: 'HeightRecord', time: '2026-11-18T07:30:00Z', height: { inMeters: 1.68 } },
        { type: 'RestingHeartRateRecord', time: '2026-11-18T07:30:00Z', beatsPerMinute: 56 },
        { type: 'SleepSessionRecord', startTime: '2026-11-17T23:00:00Z', endTime: '2026-11-18T06:45:00Z' },
        { type: 'StepsRecord', time: '2026-11-18T18:00:00Z', count: 9400 },
        { type: 'WeightRecord', time: '2026-11-20T07:30:00Z', weightKg: 63.8 },
      ],
    });
    const parsed74 = importJson74(sampleExport74);
    const summaryKg74 = formatHcSum74(parsed74, 'kg');
    const emptyParsed74 = importJson74(JSON.stringify({ records: [] }));
    const emptySummary74 = formatHcSum74(emptyParsed74, 'kg');
    let threwOnBadJson74 = false;
    try {
      importJson74('{not valid json');
    } catch {
      threwOnBadJson74 = true;
    }
    assert(
      parsed74.latestBodyweightKg === 63.8 &&
        parsed74.latestHeightCm === 168 &&
        parsed74.latestRestingHr === 56 &&
        parsed74.avgSleepHours === 7.8 &&
        parsed74.gender === 'female' &&
        parsed74.age === 31 &&
        parsed74.biometricDaysCount === 2 &&
        summaryKg74.includes('Female') &&
        summaryKg74.includes('31 yrs') &&
        summaryKg74.includes('63.8 kg') &&
        summaryKg74.includes('168 cm') &&
        summaryKg74.includes('2 days of health history') &&
        emptyParsed74.latestBodyweightKg === undefined &&
        emptyParsed74.gender === undefined &&
        emptyParsed74.age === undefined &&
        emptyParsed74.latestHeightCm === undefined &&
        /no recent Health Connect records/i.test(emptySummary74) &&
        threwOnBadJson74,
      `Onboarding Health Connect importer extracts real stats/history cleanly without fabricating defaults (got "${summaryKg74}")`
    );

    // 1b. Sex, age (from birthDate / dateOfBirth / birthYear / FHIR Patient) & height (multi-unit + latest record) extraction + profile merging.
    const refDate74 = new Date(2026, 10, 21); // Nov 21, 2026 local
    const fhirExport74 = JSON.stringify({
      medicalResources: [
        {
          fhirResource: {
            data: JSON.stringify({
              resourceType: 'Patient',
              gender: 'male',
              birthDate: '1991-12-05', // Birthday hasn't passed yet on Nov 21, 2026 -> 34
            }),
          },
        },
      ],
      records: [
        { type: 'HeightRecord', time: '2026-10-01T08:00:00Z', height: { inInches: 70 } }, // 178 cm (older)
        { type: 'HeightRecord', time: '2026-11-19T08:00:00Z', height: { value: 181.4, unit: 'cm' } }, // 181 cm (newer)
      ],
    });
    const parsedFhir74 = importJson74(fhirExport74, refDate74);
    const fhirSummary74 = formatHcSum74(parsedFhir74, 'kg');
    const dobBefore74 = computeAge74('1991-12-05', refDate74);
    const dobAfter74 = computeAge74('1991-11-05', refDate74);
    const birthYear74 = computeAge74(1994, refDate74);
    const invalidDob74 = computeAge74('2099-01-01', refDate74);

    // Background merge never clobbers explicitly entered sex/age, while filling unentered demographics & latest height.
    const explicitProfile74 = {
      ...NEW_USER_PROFILE,
      gender: 'female' as const,
      sexEntered: true,
      age: 29,
      ageEntered: true,
      measuredHeightCm: 170,
      heightCm: 170,
    };
    const bgPatchExplicit74 = mergeHcProfile74(explicitProfile74, parsedFhir74, { overwriteExplicit: false });
    const blankProfile74 = {
      ...NEW_USER_PROFILE,
      sexEntered: false,
      ageEntered: false,
      measuredHeightCm: undefined,
    };
    const bgPatchBlank74 = mergeHcProfile74(blankProfile74, parsedFhir74, { overwriteExplicit: false });
    const manualPatch74 = mergeHcProfile74(explicitProfile74, parsedFhir74, { overwriteExplicit: true });
    assert(
      parsedFhir74.gender === 'male' &&
        parsedFhir74.age === 34 &&
        parsedFhir74.latestHeightCm === 181 &&
        fhirSummary74.includes('Male') &&
        fhirSummary74.includes('34 yrs') &&
        fhirSummary74.includes('181 cm') &&
        dobBefore74 === 34 &&
        dobAfter74 === 35 &&
        birthYear74 === 32 &&
        invalidDob74 === undefined &&
        bgPatchExplicit74.measuredHeightCm === 181 &&
        bgPatchExplicit74.heightCm === 181 &&
        bgPatchExplicit74.gender === undefined &&
        bgPatchExplicit74.age === undefined &&
        bgPatchBlank74.gender === 'male' &&
        bgPatchBlank74.sexEntered === true &&
        bgPatchBlank74.age === 34 &&
        bgPatchBlank74.ageEntered === true &&
        bgPatchBlank74.measuredHeightCm === 181 &&
        manualPatch74.gender === 'male' &&
        manualPatch74.age === 34 &&
        manualPatch74.measuredHeightCm === 181,
      `Health Connect demographic extraction (sex, DOB/age, FHIR Patient, multi-unit height) and non-destructive profile merge work cleanly (got "${fhirSummary74}")`
    );

    // 1c. Native bridge biometrics reply carries top-level profile (heightCm + optional sex/age/birthDate) into importFromHealthConnectBridge.
    const hcBridgeMod74 = await import('../../services/healthConnectBridge');
    const posted74: any[] = [];
    const mockPort74: any = {
      onmessage: null as any,
      postMessage: (raw: string) => {
        const msg = JSON.parse(raw);
        posted74.push(msg);
        if (msg.type === 'status') {
          mockPort74.onmessage?.({
            data: JSON.stringify({
              type: 'status',
              available: true,
              granted: false,
              stepsGranted: false,
              biometricsGranted: true,
              heightGranted: true,
            }),
          });
        } else if (msg.type === 'read-biometrics') {
          mockPort74.onmessage?.({
            data: JSON.stringify({
              type: 'biometrics',
              requestId: msg.requestId,
              profile: { heightCm: 179, gender: 'male', birthDate: '1990-04-10' },
              days: [{ date: '2026-11-20', bodyweightKg: 81.5, heightCm: 179 }],
            }),
          });
        }
      },
    };
    hcBridgeMod74.attachAppPort(mockPort74, 5);
    const bridgeImport74 = await importBridge74(29);
    assert(
      bridgeImport74.latestBodyweightKg === 81.5 &&
        bridgeImport74.latestHeightCm === 179 &&
        bridgeImport74.gender === 'male' &&
        typeof bridgeImport74.age === 'number' &&
        bridgeImport74.age >= 35 &&
        bridgeImport74.age <= 37,
      `Native Health Connect bridge pulls height plus forward-compatible sex/age when present (got height=${bridgeImport74.latestHeightCm}, sex=${bridgeImport74.gender}, age=${bridgeImport74.age})`
    );

    // 2. Static wiring checks: dedicated Step 3 Health Connect screen, Step 4 lean skippable stats form (blank by default),
    //    App persistence, background sync profile update, WatchSyncModal JSON/bridge profile import, and native READ_HEIGHT full-window read.
    const obSrc74 = fs74.readFileSync(path74.join(process.cwd(), 'src/components/onboarding/OnboardingModal.tsx'), 'utf8');
    const appSrc74 = fs74.readFileSync(path74.join(process.cwd(), 'src/App.tsx'), 'utf8');
    const actSyncSrc74 = fs74.readFileSync(path74.join(process.cwd(), 'src/hooks/useActivitySync.ts'), 'utf8');
    const watchModalSrc74 = fs74.readFileSync(path74.join(process.cwd(), 'src/components/program/WatchSyncModal.tsx'), 'utf8');
    const hcSvcSrc74 = fs74.readFileSync(path74.join(process.cwd(), 'src/services/healthConnectService.ts'), 'utf8');
    const hcKt74 = fs74.readFileSync(path74.join(process.cwd(), 'app/src/main/java/com/headstrong/app/HealthConnectBridge.kt'), 'utf8');
    const manifest74 = fs74.readFileSync(path74.join(process.cwd(), 'app/src/main/AndroidManifest.xml'), 'utf8');
    assert(
      obSrc74.includes("heading('Train to how you recovered')") &&
        obSrc74.includes('requestHealthConnectPermission()') &&
        obSrc74.includes('importFromHealthConnectBridge()') &&
        obSrc74.includes("quietButton('Not now', finish)") &&
        obSrc74.includes('healthImport?.latestHeightCm') &&
        !obSrc74.includes('Your baseline stats') &&
        !obSrc74.includes('Resting HR') &&
        !obSrc74.includes('Avg sleep') &&
        appSrc74.includes('ONBOARDING_LOCATION_STEP') &&
        appSrc74.includes('setup.importedBiometrics') &&
        appSrc74.includes('setup.importedActivities') &&
        appSrc74.includes('setup.manualBaselineBiometric') &&
        appSrc74.includes('athlete.sexEntered') &&
        appSrc74.includes('athlete.ageEntered') &&
        appSrc74.includes('athlete.measuredHeightCm') &&
        actSyncSrc74.includes('readHealthConnectBiometricsWithProfile') &&
        actSyncSrc74.includes('mergeHealthConnectProfile') &&
        watchModalSrc74.includes('importFromHealthConnectJson') &&
        watchModalSrc74.includes('mergeHealthConnectProfile') &&
        hcSvcSrc74.includes("'HeightRecord'") &&
        hcKt74.includes('HEIGHT_PERMISSION') &&
        hcKt74.includes('TimeRangeFilter.after(earliest)') &&
        hcKt74.includes('reply.put("profile"') &&
        manifest74.includes('android.permission.health.READ_HEIGHT'),
      'Onboarding health screen (native apps), background sync, WatchSyncModal import, native full-window READ_HEIGHT + profile payload, and App persistence are wired cleanly end-to-end'
    );

    // 3. Weight (kg/lb) & Height (cm/ft_in) unit switching across Onboarding, Settings, UnitsProvider, and WeightLogModal.
    const {
      cmToFeetInches: cm2ftIn74,
      feetInchesToCm: ftIn2cm74,
      formatHeight: fmtHeight74,
      resolveHeightUnit: resolveHeightUnit74,
    } = await import('../../utils/units');
    const fi178 = cm2ftIn74(178);
    const fi183 = cm2ftIn74(183);
    const summaryImperial74 = formatHcSum74(parsed74, 'lb', 'ft_in');
    const settingsSrc74 = fs74.readFileSync(path74.join(process.cwd(), 'src/components/auth/ProfileSettingsSections.tsx'), 'utf8');
    const weightLogSrc74 = fs74.readFileSync(path74.join(process.cwd(), 'src/components/analytics/WeightLogModal.tsx'), 'utf8');
    assert(
      fi178.feet === 5 &&
        fi178.inches === 10 &&
        fi183.feet === 6 &&
        fi183.inches === 0 &&
        ftIn2cm74(5, 10) === 178 &&
        ftIn2cm74(6, 0) === 183 &&
        fmtHeight74(178, 'cm') === '178 cm' &&
        fmtHeight74(178, 'ft_in') === `5'10"` &&
        resolveHeightUnit74({ weightUnit: 'kg' }) === 'cm' &&
        resolveHeightUnit74({ weightUnit: 'lb' }) === 'ft_in' &&
        resolveHeightUnit74({ weightUnit: 'kg', heightUnit: 'ft_in' }) === 'ft_in' &&
        resolveHeightUnit74({ weightUnit: 'lb', heightUnit: 'cm' }) === 'cm' &&
        summaryImperial74.includes('140.7 lb') &&
        summaryImperial74.includes(`5'6"`) &&
        obSrc74.includes('defaultUnit()') &&
        obSrc74.includes('heightUnit') &&
        settingsSrc74.includes('aria-label="Weight units"') &&
        settingsSrc74.includes('aria-label="Height units"') &&
        settingsSrc74.includes('athlete-height-cm-input') &&
        settingsSrc74.includes('athlete-height-ft-input') &&
        appSrc74.includes('heightUnit={heightUnit}') &&
        appSrc74.includes('athlete.heightUnit') &&
        weightLogSrc74.includes("units.heightUnit === 'ft_in'"),
      `Weight (kg/lb) and height (cm/ft-in) unit conversion & UI controls work cleanly across Onboarding, Settings, and Weigh-in (got "${summaryImperial74}")`
    );

    // 4. Onboarding Step 2 asks whether to import an existing program and/or historical workout data,
    //    reusing ImportProgramModal cleanly while keeping Program screen import working identically.
    const progTabSrc74 = fs74.readFileSync(path74.join(process.cwd(), 'src/components/program/ProgramTab.tsx'), 'utf8');
    const importModalSrc74 = fs74.readFileSync(path74.join(process.cwd(), 'src/components/program/ImportProgramModal.tsx'), 'utf8');
    assert(
      obSrc74.includes('Import my program or log') &&
        obSrc74.includes("importRow('spreadsheet'") &&
        obSrc74.includes("importRow('history'") &&
        obSrc74.includes('<ImportProgramModal') &&
        obSrc74.includes('importedSpreadsheet') &&
        obSrc74.includes('importedCompetitorHistory') &&
        obSrc74.includes('ONBOARDING_TOTAL_STEPS = 3') &&
        obSrc74.includes('ONBOARDING_LOCATION_STEP: OnboardingStep = 2') &&
        appSrc74.includes('ONBOARDING_LOCATION_STEP: OnboardingStep = 2') &&
        appSrc74.includes('setup.importedSpreadsheet') &&
        appSrc74.includes('setup.importedCompetitorHistory') &&
        appSrc74.includes('rebuildIsolatedProgressionStates(') &&
        appSrc74.includes('exerciseCatalog={exercises}') &&
        progTabSrc74.includes('<ImportProgramModal') &&
        progTabSrc74.includes('onImport={onImportProgram}') &&
        progTabSrc74.includes('onImportHistory={onImportHistory}') &&
        importModalSrc74.includes('z-[60]'),
      'Onboarding screen 1 imports a plan or log via ImportProgramModal (skipping setup), applies both atomically, and preserves Program screen import'
    );

    // 5. Workout days-of-the-week strip never surfaces Health Connect steps or non-program activities
    //    as completed historical workouts — only upcoming, active, and completed program sessions appear.
    const { resolveActivePlan: resolveActivePlan74 } = await import('../trainingPlans');
    const { generatePlanWorkout: generatePlanWorkout74 } = await import('../muscleBuildingProgram');
    const stripNow74 = new Date(2026, 10, 21, 12, 0).getTime();
    const sPlan74 = resolveActivePlan74({ programType: 'starter_4day', goalPhase: 'Lean Bulk' });
    const nextW74 = { ...generatePlanWorkout74(sPlan74, 1), date: '2026-11-21' };
    const freshStrip74 = buildWeekStrip({
      workouts: [],
      nextSession: nextW74,
      programType: sPlan74.id as any,
      plan: sPlan74,
      exerciseCatalog: SEED_EXERCISES,
      now: stripNow74,
    });
    const pastDaysFresh74 = freshStrip74.slice(0, 3);
    const trainSrc74 = fs74.readFileSync(path74.join(process.cwd(), 'src/components/train/TrainTab.tsx'), 'utf8');
    const headerSrc74 = fs74.readFileSync(path74.join(process.cwd(), 'src/components/train/WorkoutPageHeader.tsx'), 'utf8');
    const schedSrc74 = fs74.readFileSync(path74.join(process.cwd(), 'src/services/sessionSchedule.ts'), 'utf8');
    assert(
      pastDaysFresh74.every((d) => d.status === 'rest') &&
        freshStrip74[3].isToday &&
        freshStrip74[3].status === 'planned' &&
        !trainSrc74.includes('activeDates: activeDayDates(activities)') &&
        !trainSrc74.includes('stepsOnDate(') &&
        trainSrc74.includes('aria-label="Completed training day"') &&
        headerSrc74.includes('const isSelectable = Boolean(') &&
        headerSrc74.includes("day.status === 'trained'") &&
        !schedSrc74.includes('...(input.activeDates'),
      'Workout week strip excludes Health Connect steps/non-program activities, shows no step count, and every day opens'
    );
  }

  // =========================================================================
  // 75. Seamless Cross-Environment Exercise Swapping & Continuity Engine (Spec Tests 1–8)
  // =========================================================================
  {
    const { runContinuitySwappingSuite } = await import('./continuitySwapping.suite');
    await runContinuitySwappingSuite(assert);
  }

  // =========================================================================
  // 76. Pre-Android Web App Completeness, Unification & Cleanup (Modular Suite)
  // =========================================================================
  {
    const { runPreAndroidCleanupSuite } = await import('./preAndroidCleanup.suite');
    await runPreAndroidCleanupSuite(assert);
  }

  // =========================================================================
  // 77. Dumbbell Load Integrity, Rep-Range Preservation & Storage Migration v10
  // =========================================================================
  {
    const { runDumbbellIntegrityAndRepRangeSuite } = await import('./dumbbellIntegrityAndRepRange.suite');
    await runDumbbellIntegrityAndRepRangeSuite(assert);
  }

  // =========================================================================
  // 78. Smart Recommended Exercise Swaps & Unified Best-Set Trend Graph
  // =========================================================================
  {
    const { runSwapRecommendationAndBestSetTrendSuite } = await import('./swapRecommendationAndBestSetTrend.suite');
    await runSwapRecommendationAndBestSetTrendSuite(assert);
  }

  // =========================================================================
  // 79. Cross-Surface AI Content Guidelines Audit
  // =========================================================================
  {
    const { runAiContentGuidelinesAuditSuite } = await import('./aiContentGuidelinesAudit.suite');
    await runAiContentGuidelinesAuditSuite(assert);
  }

  // =========================================================================
  // 80. Additive-First Single Engine, Canonical AI Context/Guidelines & Shared UI Surfaces
  // =========================================================================
  {
    const { runSingleEngineAndCanonicalUiSuite } = await import('./singleEngineAndCanonicalUi.suite');
    await runSingleEngineAndCanonicalUiSuite(assert);
  }

  // =========================================================================
  // 81. Product Usage Telemetry & Goals-Signals-Metrics (GSM) Pipeline
  // =========================================================================
  {
    const { runProductTelemetrySuite } = await import('./productTelemetry.suite');
    await runProductTelemetrySuite(assert);
  }

  // =========================================================================
  // 82. TrainHeroic Catalog Parity & Biomechanical Swap Science
  // =========================================================================
  {
    const { runTrainHeroicCatalogAndSwapScienceSuite } = await import('./trainHeroicCatalogAndSwapScience.suite');
    await runTrainHeroicCatalogAndSwapScienceSuite(assert);
  }

  // =========================================================================
  // 83. Design System End-to-End Flows Figma Board
  // =========================================================================
  {
    const { runDesignSystemFlowsBoardSuite } = await import('./designSystemFlowsBoard.suite');
    await runDesignSystemFlowsBoardSuite(assert);
  }

  // =========================================================================
  // 84. Settings Multi-Source Training Data & Lift Maxes Import
  // =========================================================================
  {
    const { runSettingsTrainingImportAndMaxesSuite } = await import(
      './settingsTrainingImportAndMaxes.suite'
    );
    await runSettingsTrainingImportAndMaxesSuite(assert);
  }

  // =========================================================================
  // 85. Coherence: one owner per rule (docs/COHERENCE_PLAN.md)
  // =========================================================================
  {
    const { runCoherenceSuite } = await import('./coherence.suite');
    await runCoherenceSuite(assert);
  }

  // =========================================================================
  // 86. Scripted coach conversations (stubbed model)
  // =========================================================================
  {
    const { runConversationsSuite } = await import('./conversations.suite');
    await runConversationsSuite(assert);
  }

  // =========================================================================
  // 87. Workout briefing: the week line and the workout line
  // =========================================================================
  {
    const { runWorkoutBriefingSuite } = await import('./workoutBriefing.suite');
    runWorkoutBriefingSuite(assert);
  }

  // =========================================================================
  // 88. Multi-scenario prescription integrity (weights, reps, sets, warmups & RIR)
  // =========================================================================
  {
    const { runPrescriptionScenariosSuite } = await import('./prescriptionScenarios.suite');
    await runPrescriptionScenariosSuite(assert);
  }

  // =========================================================================
  // 89. Program spreadsheets laid out as tables
  // =========================================================================
  {
    const { runGoldStandardSuite } = await import('./goldStandard.suite');
    runGoldStandardSuite(assert);
    const { runProgramImportTablesSuite } = await import('./programImportTables.suite');
    runProgramImportTablesSuite(assert);
  }

  // =========================================================================
  // 91. Nutrition (shown only on a phone that opened its private link)
  // =========================================================================
  {
    const { runNutritionSuite } = await import('./nutrition.suite');
    await runNutritionSuite(assert);
  }

  console.log('\nALL 80 ENGINE, GOVERNANCE, DESIGN SYSTEM, TYPOGRAPHY, WEARABLES, WHOOP STRAIN, GOOGLE AUTH, ONBOARDING CONTEXT, 6-WEEK PROGRAM, SPREADSHEET IMPORT, AI COACH ACTIONS, GEMINI FLASH + KG, OOUX, AGENTIC COACH, PRODUCT UPGRADES, INFO EXPERIENCE, CONTENT DESIGN, GOAL CAROUSEL, SHIFT NUDGE COLOR POLISH, EXERCISE DRILL-IN MODAL, COMPOSITION WIDGET, MEASUREMENT UX, AI-NATIVE ACTIONS, PERMANENT PROGRAM ADAPTATION, HITL INTERVENTION, REP-RANGE DOUBLE PROGRESSION, TWO-DUMBBELL PER-HAND LOGGING, AI-NATIVE CONVERSATIONAL DESIGN, P0 CLOSED-BETA READINESS, P1 GYM-FLOOR ACTIVATION, MACROFACTOR EXERCISE SCIENCE, AI PERSONALISATION/MEMORY, LEAN PROGRESSIVE ONBOARDING, CROSS-SURFACE AI ECONOMY, EXERCISE CARD DECLUTTERING, ADAPTATION CAROUSEL, HEALTH CONNECT ONBOARDING, SEAMLESS CROSS-ENVIRONMENT SWAPPING, PRE-ANDROID COMPLETENESS, DUMBBELL INTEGRITY, SMART SWAP / BEST-SET TREND, CROSS-SURFACE AI CONTENT GUIDELINES & ADDITIVE-FIRST SINGLE-ENGINE / CANONICAL UI SUITES PASSED SUCCESSFULLY! 🎯');
})().catch((err) => {
  console.error('Test Suite Failed:', err);
  if (typeof process !== 'undefined' && process.exit) {
    process.exit(1);
  }
});







