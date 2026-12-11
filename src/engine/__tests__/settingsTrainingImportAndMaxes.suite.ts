/**
 * Suite 84: Settings Multi-Source Training Data & Lift Maxes Import (TrainHeroic .zip / CSV / TSV / JSON, Hevy, Strong, FitNotes, 1RM Sheet)
 *
 * Verifies:
 * 1. Exact 1-rep max boundary condition (`1 rep @ 0 RIR === 1.00x`, zero Epley inflation).
 * 2. TrainHeroic set-by-set CSV parsing (ignores unperformed prescribed rows, converts units, maps 304-lift catalog).
 * 3. Client-side PKZIP unpacking (`extractTrainingFilesFromZip` & `parseTrainingImportArchiveOrText`) for TrainHeroic data-export `.zip` archives (deflate-raw + stored entries, skips messages/__MACOSX).
 * 4. TrainHeroic copy-pasted Analytics -> Lift History TSV, TrainHeroic JSON, and generic 1RM / Maxes sheet.
 * 5. End-to-end documentation of Best 1RM, Heaviest Set, and Best Estimated 1RM across `buildPersonalBests`, `buildExerciseDetailModel`, and `rebuildIsolatedProgressionStates`.
 * 6. First-class Settings UI wiring (`ProfileSettingsSections.tsx`, `GoogleAuthModal.tsx`, `ImportProgramModal.tsx`, `App.tsx`).
 */
import * as fs from 'fs';
import * as path from 'path';
import * as zlib from 'zlib';
import { calculateE1RM } from '../e1rm';
import { rebuildIsolatedProgressionStates } from '../continuityEngine';
import {
  detectCompetitorCsvFormat,
  extractTrainingFilesFromZip,
  mergeImportedWorkouts,
  parseCompetitorCsv,
  parseTrainingImportArchiveOrText,
} from '../../services/competitorCsvImport';
import { buildPersonalBests } from '../../services/progressOverview';
import { buildExerciseDetailModel, buildInspectExerciseSession } from '../../services/exerciseDetails';
import { buildAthleteKnowledgeGraph } from '../knowledgeGraph';
import { buildContextEnvelope, serializeContextEnvelopeForPrompt } from '../../services/coachContextEnvelope';
import { buildCoachSystemPrompt, processAssistantMessage } from '../../services/aiAssistantService';
import { NEW_USER_PROFILE, SEED_EXERCISES } from '../../services/seedData';
import { PHASE_1_BT_SPREADSHEET_CSV } from '../../services/spreadsheetProgramImport';

type AssertFn = (condition: boolean, message: string) => void;

/** Builds a valid PKZIP archive buffer in memory (supports stored method 0 and deflate-raw method 8). */
function buildTestZipArchive(
  entries: Array<{ name: string; content: string; compress?: boolean }>
): Uint8Array {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let localOffset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const rawBuf = Buffer.from(entry.content, 'utf8');
    const method = entry.compress ? 8 : 0;
    const dataBuf = entry.compress ? zlib.deflateRawSync(rawBuf) : rawBuf;

    // Local file header (30 bytes + filename)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0, 6); // flags
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(0, 10); // mod time
    localHeader.writeUInt16LE(0, 12); // mod date
    localHeader.writeUInt32LE(0, 14); // crc32 (unused by reader)
    localHeader.writeUInt32LE(dataBuf.length, 18);
    localHeader.writeUInt32LE(rawBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // extra len

    localParts.push(localHeader, nameBuf, dataBuf);

    // Central directory header (46 bytes + filename)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4); // version made by
    centralHeader.writeUInt16LE(20, 6); // version needed
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(0, 16);
    centralHeader.writeUInt32LE(dataBuf.length, 20);
    centralHeader.writeUInt32LE(rawBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(localOffset, 42);

    centralParts.push(centralHeader, nameBuf);
    localOffset += localHeader.length + nameBuf.length + dataBuf.length;
  }

  const centralDirBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirBuf.length, 12);
  eocd.writeUInt32LE(localOffset, 16);
  eocd.writeUInt16LE(0, 20);

  const full = Buffer.concat([...localParts, centralDirBuf, eocd]);
  return new Uint8Array(full.buffer, full.byteOffset, full.byteLength);
}

export async function runSettingsTrainingImportAndMaxesSuite(assert: AssertFn): Promise<void> {
  console.log(
    '\n[Suite 84] Testing Settings Multi-Source Training Import (TrainHeroic .zip/CSV/TSV/JSON) & Per-Exercise 1RM Documentation...'
  );

  // 1. True 1RM exactness (`1 rep @ 0 RIR === 1.00x`, zero +3.3% Epley inflation)
  const squat1rmExact = calculateE1RM(
    160,
    1,
    0,
    'barbell',
    false,
    false,
    80,
    'ex-barbell-squat',
    'Squat',
    'Barbell Back Squat'
  );
  const squat1RepWithReserve = calculateE1RM(
    160,
    1,
    1,
    'barbell',
    false,
    false,
    80,
    'ex-barbell-squat',
    'Squat',
    'Barbell Back Squat'
  );
  const bench5rmEpley = calculateE1RM(
    100,
    5,
    0,
    'barbell',
    false,
    false,
    80,
    'ex-bench-press',
    'Horizontal Push',
    'Barbell Bench Press'
  );
  assert(
    squat1rmExact === 160 &&
      squat1RepWithReserve > 160 &&
      Math.abs(bench5rmEpley - 116.7) < 0.2,
    `True 1RM (1 rep @ 0 RIR) equals exact lifted weight (${squat1rmExact} kg === 160 kg) while 1 rep @ 1 RIR (${squat1RepWithReserve.toFixed(1)}) and 5RM (${bench5rmEpley.toFixed(1)}) apply Epley scaling`
  );

  // 2. TrainHeroic Set-by-Set CSV Export (prescribed vs performed, skips unperformed rows)
  const trainHeroicSetCsv = [
    'date,workout,block,exercise_name,set,prescribed_weight,prescribed_reps,performed_weight,performed_reps,rpe,athlete_notes',
    '2026-10-12,Lower Heavy,A,Barbell Back Squat,1,140,3,140,3,8,Smooth opener',
    '2026-10-12,Lower Heavy,A,Barbell Back Squat,2,160,1,165,1,10,New tested 1RM!',
    '2026-10-12,Lower Heavy,A,Barbell Back Squat,3,170,1,,, ,Skipped attempt',
    '2026-10-14,Upper Heavy,A,Barbell Bench Press,1,100,5,102.5,5,9,Strong drive',
    '2026-10-14,Upper Heavy,B,Trap Bar Deadlift,1,180,3,185,3,8.5,High handles',
  ].join('\n');

  assert(
    detectCompetitorCsvFormat(trainHeroicSetCsv) === 'trainheroic',
    'detectCompetitorCsvFormat auto-detects TrainHeroic set-by-set CSV exports'
  );

  const thParsed = parseCompetitorCsv(trainHeroicSetCsv, {
    exerciseCatalog: SEED_EXERCISES,
    defaultWeightUnit: 'kg',
    bodyweightKg: 82,
  });

  const squatMax = thParsed.exerciseMaxes.find((m) => m.exerciseId === 'ex-barbell-squat');
  const benchMax = thParsed.exerciseMaxes.find((m) => m.exerciseId === 'ex-bench-press');
  const trapDeadliftMax = thParsed.exerciseMaxes.find((m) => m.exerciseId === 'ex-trap-bar-deadlift');

  assert(
    thParsed.format === 'trainheroic' &&
      thParsed.summary.workoutsCount === 2 &&
      thParsed.summary.totalSetsCount === 4 && // unperformed 170 kg row strictly excluded!
      thParsed.summary.documentedMaxesCount === 3 &&
      thParsed.summary.testedOneRepMaxCount === 1 &&
      squatMax?.bestOneRepMaxKg === 165 &&
      squatMax?.bestEstimated1rmKg === 165 &&
      benchMax?.bestOneRepMaxKg === null &&
      benchMax?.heaviestSetWeightKg === 102.5 &&
      benchMax?.heaviestSetReps === 5 &&
      (benchMax?.bestEstimated1rmKg ?? 0) > 118 &&
      trapDeadliftMax?.matchedCatalog === true &&
      trapDeadliftMax?.heaviestSetWeightKg === 185,
    'TrainHeroic set-by-set CSV imports performed sets, never fabricates blank prescribed sets, matches specialty implements, and documents exact 1RM + multi-rep E1RMs'
  );

  // 3. TrainHeroic Data-Export .zip Archive (deflate-raw + stored + ignored non-workout files)
  const workingMaxesCsv = [
    'Exercise,Working Max (kg),Date',
    'Barbell Bench Press,122.5,10/20/2026',
    'Overhead Press,77.5,10/20/2026',
  ].join('\n');
  const ignoredMessagesCsv = 'message_id,sender,body\n1,Coach,Great block!';

  const zipBytes = buildTestZipArchive([
    { name: 'trainheroic-export/workout_history.csv', content: trainHeroicSetCsv, compress: true },
    { name: 'trainheroic-export/working_maxes.csv', content: workingMaxesCsv, compress: true },
    { name: 'trainheroic-export/messages.csv', content: ignoredMessagesCsv, compress: false },
    { name: '__MACOSX/._workout_history.csv', content: 'junk', compress: false },
  ]);

  const extractedFiles = await extractTrainingFilesFromZip(zipBytes);
  assert(
    extractedFiles.length === 2 &&
      extractedFiles.some((f) => f.fileName.endsWith('workout_history.csv')) &&
      extractedFiles.some((f) => f.fileName.endsWith('working_maxes.csv')),
    'extractTrainingFilesFromZip unpacks deflate-raw training CSVs and skips messages.csv and __MACOSX metadata'
  );

  const zipImported = await parseTrainingImportArchiveOrText(
    zipBytes,
    'trainheroic-data-export.zip',
    { exerciseCatalog: SEED_EXERCISES, defaultWeightUnit: 'kg', bodyweightKg: 82 }
  );

  const zipSquat = zipImported.exerciseMaxes.find((m) => m.exerciseId === 'ex-barbell-squat');
  const zipBench = zipImported.exerciseMaxes.find((m) => m.exerciseId === 'ex-bench-press');
  const zipOhp = zipImported.exerciseMaxes.find((m) => m.exerciseId === 'ex-ohp');

  assert(
    zipImported.format === 'trainheroic' &&
      zipImported.summary.sourceFilesParsed?.length === 2 &&
      zipSquat?.bestOneRepMaxKg === 165 &&
      zipBench?.bestOneRepMaxKg === 122.5 &&
      zipBench?.heaviestSetWeightKg === 122.5 &&
      zipOhp?.bestOneRepMaxKg === 77.5 &&
      zipImported.summary.testedOneRepMaxCount === 3,
    'parseTrainingImportArchiveOrText merges TrainHeroic workout logs + working maxes from a single .zip archive and documents all 3 best 1RMs'
  );

  // 4. TrainHeroic Analytics -> Lift History Copy-Pasted TSV, TrainHeroic JSON & Generic 1RM Sheet
  const pastedLiftHistoryTsv = [
    'Exercise\tWorking Max\tDate',
    'Safety Bar Squat\t315 lb\t11/02/2026',
    'Weighted Chin-Up\t90 lb\t11/02/2026',
  ].join('\n');

  const tsvParsed = parseCompetitorCsv(pastedLiftHistoryTsv, {
    exerciseCatalog: SEED_EXERCISES,
    defaultWeightUnit: 'lb',
    bodyweightKg: 82,
  });
  const ssbMax = tsvParsed.exerciseMaxes.find((m) => m.exerciseId === 'ex-ssb-squat');
  assert(
    tsvParsed.format === 'trainheroic' &&
      ssbMax !== undefined &&
      Math.abs((ssbMax.bestOneRepMaxKg ?? 0) - 142.9) < 0.2,
    'Copy-pasted TrainHeroic Lift History TSV converts lb working maxes to kg and maps Safety Bar Squat'
  );

  const thJson = JSON.stringify({
    workouts: [
      {
        date: '2026-11-10',
        title: 'Strength Block W4D1',
        exercises: [
          {
            name: 'Romanian Deadlift',
            sets: [
              { performedWeight: 150, performedReps: 6, rir: 1 },
            ],
          },
        ],
      },
    ],
    workingMaxes: [
      { exercise: 'Barbell Conventional Deadlift', oneRepMax: 210, date: '2026-11-05', unit: 'kg' },
    ],
  });
  const jsonParsed = parseCompetitorCsv(thJson, {
    exerciseCatalog: SEED_EXERCISES,
    defaultWeightUnit: 'kg',
    bodyweightKg: 82,
  });
  const dlJsonMax = jsonParsed.exerciseMaxes.find((m) => m.exerciseId === 'ex-deadlift');
  const rdlJsonMax = jsonParsed.exerciseMaxes.find((m) => m.exerciseId === 'ex-rdl');
  assert(
    jsonParsed.format === 'trainheroic' &&
      dlJsonMax?.bestOneRepMaxKg === 210 &&
      rdlJsonMax?.heaviestSetWeightKg === 150 &&
      rdlJsonMax?.heaviestSetReps === 6,
    'TrainHeroic JSON export imports both session sets and workingMaxes accurately'
  );

  const genericMaxesSheet = [
    'Date,Exercise,Best 1RM,Weight,Reps',
    '2026-11-15,Incline Barbell Bench Press,105,92.5,5',
  ].join('\n');
  const maxesSheetParsed = parseCompetitorCsv(genericMaxesSheet, {
    exerciseCatalog: SEED_EXERCISES,
    defaultWeightUnit: 'kg',
  });
  assert(
    maxesSheetParsed.format === 'maxes_sheet' &&
      maxesSheetParsed.exerciseMaxes[0]?.bestOneRepMaxKg === 105 &&
      maxesSheetParsed.exerciseMaxes[0]?.heaviestSetWeightKg === 105,
    'Generic 1RM / Maxes sheet documents both Best 1RM and multi-rep sets'
  );

  // 5. End-to-End Propagation into Personal Bests, ExerciseDetailModal & Progression States
  const merged = mergeImportedWorkouts([], zipImported.workouts);
  const personalBests = buildPersonalBests(merged.merged, 82);
  const benchPb = personalBests.find((p) => p.exerciseId === 'ex-bench-press');
  const squatPb = personalBests.find((p) => p.exerciseId === 'ex-barbell-squat');
  assert(
    benchPb?.bestOneRepMaxKg === 122.5 &&
      squatPb?.bestOneRepMaxKg === 165 &&
      squatPb?.bestOneRepMaxDate === '2026-10-12',
    'buildPersonalBests exposes exact bestOneRepMaxKg and bestOneRepMaxDate for Progress -> Personal bests'
  );

  const inspected = buildInspectExerciseSession({
    exerciseId: 'ex-bench-press',
    exerciseCatalog: SEED_EXERCISES,
    workouts: merged.merged,
  })!;
  const detailModel = buildExerciseDetailModel({
    exercise: inspected.exercise,
    exerciseDef: inspected.exerciseDef,
    workouts: merged.merged,
    bodyweightKg: 82,
    formatWeight: (kg) => `${Math.round(kg)} kg`,
    formatPreciseWeight: (kg) => `${kg} kg`,
  });
  const [maxStat, bestSetStat, lastStat] = detailModel.headlineStats;
  assert(
    detailModel.headlineStats.map((s) => s.label).join('|') === 'Estimated max|Best set|Last' &&
      bestSetStat.value === '122.5 kg' &&
      bestSetStat.note === '1 rep' &&
      lastStat.value !== '—' &&
      Number.parseFloat(maxStat.value) > 0,
    `ExerciseDetailModal headlines Estimated max, Best set and Last from imported history (${JSON.stringify(detailModel.headlineStats)})`
  );

  const progStates = rebuildIsolatedProgressionStates(merged.merged, 82, {});
  assert(
    (progStates['ex-barbell-squat']?.lastWorkingWeightKg ?? 0) > 0 &&
      (progStates['ex-bench-press']?.estimated1rmKg ?? 0) >= 122.5,
    'rebuildIsolatedProgressionStates seeds personalized working loads & E1RMs from imported TrainHeroic history'
  );

  // 6. Zero-config automatic processing across block spreadsheets & combined two-hand dumbbell auto-normalization
  const blockSheetHistory = await parseTrainingImportArchiveOrText(
    PHASE_1_BT_SPREADSHEET_CSV,
    'phase-1-bt.csv',
    { exerciseCatalog: SEED_EXERCISES, autoNormalizeTwoHandDumbbells: true }
  );
  assert(
    blockSheetHistory.workouts.length > 0 &&
      blockSheetHistory.exerciseMaxes.length > 0,
    'parseTrainingImportArchiveOrText automatically extracts historical workouts & maxes even from block-formatted program spreadsheets'
  );

  const combinedDbCsv = [
    'Date,Workout Name,Exercise Name,Set Order,Weight,Reps',
    '2026-11-01,Upper,Barbell Bench Press,1,80,8',
    '2026-11-01,Upper,Incline Dumbbell Bench Press,1,56,10',
  ].join('\n');
  const autoNormalizedDb = await parseTrainingImportArchiveOrText(
    combinedDbCsv,
    'workouts.csv',
    { exerciseCatalog: SEED_EXERCISES, defaultWeightUnit: 'kg', autoNormalizeTwoHandDumbbells: true }
  );
  const inclineDbMax = autoNormalizedDb.exerciseMaxes.find(
    (m) => m.exerciseId === 'ex-db-bench-press'
  );
  assert(
    inclineDbMax?.heaviestSetWeightKg === 28,
    `autoNormalizeTwoHandDumbbells automatically converts combined two-hand dumbbell loads (56 kg -> ${inclineDbMax?.heaviestSetWeightKg} kg/DB) without user toggles`
  );

  // 7. Static Wiring Across Program 3-Dots Menu, Settings, ImportProgramModal, Toasts & Progress
  const repoRoot = process.cwd();
  const read = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');
  const settingsSrc = read('src/components/auth/ProfileSettingsSections.tsx');
  const authModalSrc = read('src/components/auth/GoogleAuthModal.tsx');
  const programMenuSrc = read('src/components/program/ProgramHeaderMenu.tsx');
  const programTabSrc = read('src/components/program/ProgramTab.tsx');
  const importModalSrc = read('src/components/program/ImportProgramModal.tsx');
  const analyticsSrc = read('src/components/analytics/AnalyticsTab.tsx');
  const detailModalSrc = read('src/components/train/ExerciseDetailModal.tsx');
  const appSrc = read('src/App.tsx');

  assert(
    programMenuSrc.includes('Import training program') &&
      programMenuSrc.includes('Import training history') &&
      !programMenuSrc.includes('Import from spreadsheet') &&
      programTabSrc.includes('onOpenImportHistory') &&
      settingsSrc.includes('Training data &amp; lift maxes') &&
      settingsSrc.includes('Import training history') &&
      settingsSrc.includes('Documented lift maxes') &&
      settingsSrc.includes('onViewPersonalBests') &&
      authModalSrc.includes('onViewPersonalBests={onViewPersonalBests}') &&
      !importModalSrc.includes('Hevy CSV') &&
      !importModalSrc.includes('Strong CSV') &&
      !importModalSrc.includes('FitNotes CSV') &&
      importModalSrc.includes('Automatic processing') &&
      importModalSrc.includes('Processing training data') &&
      importModalSrc.includes('Processing training program') &&
      importModalSrc.includes('parseTrainingImportArchiveOrText') &&
      importModalSrc.includes('.zip') &&
      analyticsSrc.includes('bestOneRepMaxKg') &&
      detailModalSrc.includes('<ProgressChartCard embedded') &&
      appSrc.includes("tag: 'Training history imported'") &&
      appSrc.includes("tag: 'Program imported'") &&
      appSrc.includes("setProgressDetailRequest({ detail: 'bests'"),
    'Program 3-dots menu exposes separate Import training program & Import training history actions, importer auto-detects formats with zero manual pickers, and fires processing -> completion toasts'
  );

  // 8. Official TrainHeroic account.trainheroic.com/data-export .zip (`training_data.csv` + `readiness_survey_data.csv` + `user_info.csv`)
  const realShapeTrainHeroicCsv = [
    'WorkoutTitle,ScheduledDate,RescheduledDate,WorkoutNotes,BlockValue,BlockUnits,BlockInstructions,BlockNotes,ExerciseTitle,ExerciseData,ExerciseNotes',
    // Session 1: Uncompleted calendar session (blank ExerciseData) -> MUST SKIP
    'Lower Body - Accumulation,2023-11-18,,,0.00,,,,Back Squat, rep x  kilogram,',
    'Lower Body - Accumulation,2023-11-18,,,0.00,,,,Plank, time x  ,',
    // Session 2: Prescribed-only previewed session (left reps only, zero right numbers/notes/BlockValue) -> MUST SKIP
    'Upper Body - Previewed Only,2023-11-19,,,0.00,,,,Bench Press,"6, 6, 6 rep x  kilogram",',
    'Upper Body - Previewed Only,2023-11-19,,,0.00,,,,Fist Bumps & Out!,1:00 time x ,',
    // Session 3: Performed session with lb-mislabeled-as-kilogram floats, ramp-up warmup, failure note, band note, echoed BW & 2xDB note
    'Upper Body - Intensification,2023-11-21,,,0.00,,,,Bench Press,"5, 4, 3, 3, 3 rep x 66.14, 132.28, 143.3, 148.81, 132.28 kilogram",Failed on second rep of last set at 67.5',
    'Upper Body - Intensification,2023-11-21,,,0.00,,,,Pull Up or Chin Up or SA DB Row,"6, 6, 6 rep x 209.44, 209.44, 209.44 kilogram",Black band',
    'Upper Body - Intensification,2023-11-21,,,0.00,,,,DB / KB Bent Over Row,"8, 8, 8 rep x 105.82, 105.82, 105.82 kilogram",24 x 2',
    'Upper Body - Intensification,2023-11-21,,,0.00,,,,Bench Press, rep x  kilogram,', // uncompleted extra block inside performed session -> skipped!
    // Session 4: Performed session with echoed BW Chin-Up, SA DB Row load disambiguation, TRX Row vs KB RDL, and Pin Press -> DB Press note
    'Full Body - Realization,2025-12-08,,,0.00,,,,Pull Up or Chin Up or SA DB Row,"5, 5, 5 rep x 209.44, 209.44, 209.44 kilogram",',
    'Full Body - Realization,2025-12-08,,,0.00,,,,TRX Row Or KB RDL,"10, 10, 10 rep x 209.44, 209.44, 209.44 kilogram",',
    'Full Body - Realization,2025-12-08,,,0.00,,,,Pin Press,"10, 10 rep x 44.09, 44.09 kilogram",Dumbbell press',
    'Full Body - Realization,2025-12-08,,,0.00,,,,Romanian Deadlift,"5, 5 rep x 242.51, 242.51 kilogram",Left shoulder felt weak on grip',
    // Timed weighted circuit ("40, 40 second x ...") -> MUST NOT fabricate a false 1-rep max!
    'Full Body - Realization,2025-12-08,,,0.00,,,,Alternate Arm Incline DB Bench Press,"40, 40 second x 38.58, 27.56 kilogram",',
  ].join('\n');

  const readinessSurveyCsv = [
    'created_date,title,label',
    '2023-11-21,sleep,Poor',
    '2023-11-21,energy,Exhausted',
    '2025-12-08,sleep,Great',
    '2025-12-08,energy,Energized',
  ].join('\n');

  const userInfoCsv = ['FirstName,LastName,Weight', 'Ben,Taylor,198.42'].join('\n');

  const officialThZip = buildTestZipArchive([
    { name: 'training_data.csv', content: realShapeTrainHeroicCsv, compress: true },
    { name: 'readiness_survey_data.csv', content: readinessSurveyCsv, compress: true },
    { name: 'user_info.csv', content: userInfoCsv, compress: true },
    { name: 'exercise_library.csv', content: 'No Data', compress: false },
  ]);

  const realThImported = await parseTrainingImportArchiveOrText(officialThZip, 'user-data.zip', {
    exerciseCatalog: SEED_EXERCISES,
    autoNormalizeTwoHandDumbbells: true,
  });

  const nov21Session = realThImported.workouts.find((w) => w.date === '2023-11-21');
  const dec08Session = realThImported.workouts.find((w) => w.date === '2025-12-08');
  const nov21Bench = nov21Session?.exercises.find((e) => e.exerciseId === 'ex-bench-press');
  const nov21AssistChin = nov21Session?.exercises.find((e) => e.exerciseId === 'ex-assisted-chinup');
  const nov21DbRow = nov21Session?.exercises.find((e) => e.exerciseId === 'ex-chest-supported-db-row');
  const dec08Chin = dec08Session?.exercises.find((e) => e.exerciseId === 'ex-chinup');
  const dec08Trx = dec08Session?.exercises.find((e) => e.exerciseId === 'ex-trx-inverted-row');
  const dec08DbPress = dec08Session?.exercises.find((e) => e.exerciseId === 'ex-flat-db-press');
  const dec08RdlMax = realThImported.exerciseMaxes.find((m) => m.exerciseId === 'ex-rdl');

  assert(
    realThImported.summary.workoutsCount === 2 &&
      realThImported.summary.skippedUncompletedWorkoutsCount === 2 &&
      realThImported.summary.correctedMislabeledLbAsKg === true &&
      realThImported.summary.readinessDaysMappedCount === 2 &&
      nov21Session?.readinessState === 'Amber Shield' &&
      dec08Session?.readinessState === 'Primed' &&
      nov21Bench?.sets.length === 5 &&
      nov21Bench?.sets[0]?.actualWeightKg === 30 &&
      nov21Bench?.sets[0]?.isWarmup === true &&
      nov21Bench?.sets[3]?.actualWeightKg === 67.5 &&
      nov21Bench?.sets[4]?.actualRir === 0 &&
      Boolean(nov21AssistChin) &&
      nov21DbRow?.sets[0]?.actualWeightKg === 24 &&
      dec08Chin?.sets[0]?.actualWeightKg === 0 &&
      dec08Trx?.sets[0]?.actualWeightKg === 0 &&
      dec08DbPress?.sets[0]?.actualWeightKg === 20 &&
      dec08RdlMax?.heaviestSetWeightKg === 110 &&
      realThImported.summary.testedOneRepMaxCount === 0,
    'TrainHeroic data-export .zip skips uncompleted & previewed sessions, auto-corrects lb-as-kg floats (67.5 kg bench, 110 kg RDL), normalizes 24x2 DB rows, never mistakes timed circuits for 1RMs, and maps readiness surveys'
  );

  // 9. Universal Multi-Structure Schemas (`Sets × Reps × Weight`, Wide `Set 1..N`, Flat JSON) & Knowledge Graph + AI Coach Grounding
  const summarySetsCsv = [
    'Date,Workout,Exercise,Sets,Reps,Weight (kg)',
    '2026-11-20,Lower A,Barbell Back Squat,4,6,115',
  ].join('\n');
  const summarySetsParsed = await parseTrainingImportArchiveOrText(summarySetsCsv, 'trainerize.csv');
  assert(
    summarySetsParsed.summary.totalSetsCount === 4 &&
      summarySetsParsed.exerciseMaxes[0]?.heaviestSetWeightKg === 115 &&
      summarySetsParsed.exerciseMaxes[0]?.heaviestSetReps === 6,
    'Universal tabular parser expands Sets × Reps × Weight summary sheets into exact completed working sets'
  );

  const wideSetsCsv = [
    'Date,Exercise,Set 1,Set 2,Set 3',
    '2026-11-22,Barbell Bench Press,82.5x8,82.5x8,82.5x7',
  ].join('\n');
  const wideSetsParsed = await parseTrainingImportArchiveOrText(wideSetsCsv, 'wide-log.csv');
  assert(
    wideSetsParsed.summary.totalSetsCount === 3 &&
      wideSetsParsed.exerciseMaxes[0]?.heaviestSetWeightKg === 82.5 &&
      wideSetsParsed.exerciseMaxes[0]?.heaviestSetReps === 8,
    'Universal tabular parser intakes wide Set 1..N spreadsheets ("82.5x8") accurately'
  );

  const flatJsonLog = JSON.stringify([
    { date: '2026-11-25', exercise: 'Overhead Press', weight: '62.5 kg', reps: 5 },
    { date: '2026-11-25', exercise: 'Overhead Press', weight: '70 kg', reps: 1 },
  ]);
  const flatJsonParsed = await parseTrainingImportArchiveOrText(flatJsonLog, 'flat-log.json');
  assert(
    flatJsonParsed.exerciseMaxes[0]?.bestOneRepMaxKg === 70 &&
      flatJsonParsed.exerciseMaxes[0]?.heaviestSetWeightKg === 70,
    'Universal JSON parser intakes flat set-record JSON arrays and documents exact 1RM'
  );

  // Knowledge Graph + ContextEnvelope + AI Coach end-to-end verification over imported TrainHeroic history
  const fullCatalog84 = [...SEED_EXERCISES, ...realThImported.addedExercises];
  const profile84 = { ...NEW_USER_PROFILE, onboardingCompleted: true };
  const kg84 = buildAthleteKnowledgeGraph(realThImported.workouts, [], fullCatalog84, profile84, {});
  const activeWo84 = {
    id: 'wo-active-84',
    date: '2026-11-29',
    name: 'Workout 1',
    splitDay: 'Full Body' as const,
    exercises: [],
    completed: false,
    readinessState: 'Normal' as const,
    readinessZScore: 0,
    location: 'gym' as const,
  };
  const env84 = buildContextEnvelope({
    profile: profile84,
    activeWorkout: activeWo84,
    workouts: realThImported.workouts,
    biometrics: [],
    exerciseCatalog: fullCatalog84,
    bodyweightEmaKg: 90,
    readinessState: 'Normal',
    routeName: 'analytics',
  });
  const envText84 = serializeContextEnvelopeForPrompt(env84);
  const sysPrompt84 = buildCoachSystemPrompt({
    userMessage: 'What are my personal bests?',
    profile: profile84,
    activeWorkout: activeWo84,
    workouts: realThImported.workouts,
    biometrics: [],
    exerciseCatalog: fullCatalog84,
    bodyweightEmaKg: 90,
    readinessState: 'Normal',
    routeName: 'analytics',
  });
  const coachReply84 = await processAssistantMessage({
    userMessage: 'What are my personal bests?',
    profile: profile84,
    activeWorkout: activeWo84,
    workouts: realThImported.workouts,
    biometrics: [],
    exerciseCatalog: fullCatalog84,
    bodyweightEmaKg: 90,
    readinessState: 'Normal',
  });

  assert(
    kg84.exerciseNotesHistory.some((n) => n.category === 'fatigue_heavy') &&
      (env84.semantic_memory.athlete_attributes.training_maxes_kg['ex-rdl'] ?? 0) > 125 &&
      envText84.includes('All-time bests:') &&
      envText84.includes('Barbell Romanian Deadlift 110 kg×5') &&
      sysPrompt84.includes('Documented personal bests:') &&
      /barbell romanian deadlift/i.test(coachReply84.message.text) &&
      coachReply84.message.text.includes('110 kg'),
    'Imported TrainHeroic history maps directly into AthleteKnowledgeGraph, ContextEnvelope, AI Coach system prompt, and personal-bests Q&A'
  );
}
