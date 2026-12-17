import * as fs from 'node:fs';
import * as path from 'node:path';
import { AI_GUIDELINES_SOURCE_CONTEXT, APPROVED_COMPONENT_FILES, CANONICAL_ARCHITECTURE_REGISTRY, DESIGN_SYSTEM_SOURCE_CONTEXT } from '../governance';
import { INITIAL_GOVERNANCE_ITEMS, SYSTEM_SWOT_EVALUATION } from '../governanceBackground';
import { buildAthleteKnowledgeGraph } from '../knowledgeGraph';
import { runReadAloudQaGate } from '../contentStrategy';
import {
  evaluateSingleExerciseContinuitySwap,
  recalibrateSetsAfterSet1,
  rebuildIsolatedProgressionStates,
} from '../continuityEngine';
import { getActiveEquipmentInventory } from '../equipmentInventory';
import { prescribeExerciseSwap } from '../progression';
import { BiometricLog, ExerciseSession, UserProfile, WorkoutSession } from '../types';
import { NEW_USER_PROFILE, SEED_EXERCISES } from '../../services/seedData';
import {
  calculateWeeklyMuscleVolume,
  clearIndexedDbMirror,
  mirrorKeyToIndexedDb,
  recoverFromIndexedDbMirror,
} from '../../services/storage';
import { buildExerciseInsight, resolveSwapCalibrationMode } from '../../services/exerciseInsight';
import { buildExerciseNoteFacts } from '../../services/exerciseCoachNote';
import { checkSummaryVoiceGuidelines } from '../../services/coachPersonalization';
import { buildInspectExerciseSession } from '../../services/exerciseDetails';
import { buildMovementStandards } from '../../services/movementStandards';
import { evaluateStrengthStandard } from '../strengthStandards';
import { buildSwappedSessionExercises } from '../../services/sessionPreparation';
import { buildCompletedExerciseSummaries } from '../../services/workoutFinish';

type AssertFn = (condition: boolean, message: string) => void;

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full));
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
  return out;
}

export async function runSingleEngineAndCanonicalUiSuite(assert: AssertFn): Promise<void> {
  console.log('\n--- 80. Additive-First Single Engine, Canonical AI Context/Guidelines & Shared UI Surfaces ---');
  const root = process.cwd();
  const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

  // -------------------------------------------------------------------------
  // 1. Permanent architectural rules in AGENTS.md & locked governance registry
  // -------------------------------------------------------------------------
  const agentsMd = read('AGENTS.md');
  const agentsByteLength = Buffer.byteLength(agentsMd, 'utf8');
  assert(
    agentsByteLength <= 15000,
    `AGENTS.md stays under 15,000 bytes by pointing to code (actual: ${agentsByteLength} bytes)`
  );
  assert(
    agentsMd.includes('12. **Additive-first; never duplicate engines, context, guidelines, or cards') &&
      agentsMd.includes('13. **Use existing Design System components; never introduce a new component without explicit user permission') &&
      agentsMd.includes('14. **Every AI feature and functionality must reference and validate against the canonical AI guidelines') &&
      agentsMd.includes('### Starting Point for All New Work (Mandatory Pre-Flight Protocol)') &&
      agentsMd.includes('### Canonical Architecture Registry') &&
      agentsMd.includes('## 12. System Evaluation: Strengths, Weaknesses, Opportunities & Risks (SWOT)'),
    'AGENTS.md codifies Rules #12–#14 (additive-first, Design System component freeze, AI guidelines contract), Pre-Flight Protocol, Canonical Architecture Registry, and SWOT evaluation'
  );

  const continuousGovMd = read('CONTINUOUS_GOVERNANCE_GUIDE.md');
  assert(
    continuousGovMd.includes('DESIGN_SYSTEM_SOURCE_CONTEXT') &&
      continuousGovMd.includes('APPROVED_COMPONENT_FILES') &&
      continuousGovMd.includes('AI_GUIDELINES_SOURCE_CONTEXT') &&
      continuousGovMd.includes('SYSTEM_SWOT_EVALUATION') &&
      continuousGovMd.includes('./gradlew bundleRelease') &&
      !continuousGovMd.includes('npx @bubblewrap/cli build') &&
      !continuousGovMd.includes('#060709'),
    'CONTINUOUS_GOVERNANCE_GUIDE.md aligns starting-point protocol, Design System freeze, AI guidelines, SWOT evaluation, and native Gradle build'
  );

  const govItem = INITIAL_GOVERNANCE_ITEMS.find((g) => g.id === 'gov-single-engine-additive-architecture');
  assert(
    Boolean(govItem && govItem.status === 'locked'),
    'src/engine/governanceBackground.ts locks gov-single-engine-additive-architecture'
  );

  assert(
    CANONICAL_ARCHITECTURE_REGISTRY.some((e) => e.kind === 'engine') &&
      CANONICAL_ARCHITECTURE_REGISTRY.some((e) => e.kind === 'ai_guideline_context') &&
      CANONICAL_ARCHITECTURE_REGISTRY.some((e) => e.kind === 'ui_surface'),
    'CANONICAL_ARCHITECTURE_REGISTRY registers engine, ai_guideline_context, and ui_surface canonical owners'
  );

  const missingCanonicalPaths: string[] = [];
  for (const entry of CANONICAL_ARCHITECTURE_REGISTRY) {
    for (const rel of [...entry.canonicalFiles, ...(entry.requiredEntryPoints ?? [])]) {
      if (!fs.existsSync(path.join(root, rel))) {
        missingCanonicalPaths.push(`${entry.id}: ${rel}`);
      }
    }
  }
  assert(
    missingCanonicalPaths.length === 0,
    `Every path in CANONICAL_ARCHITECTURE_REGISTRY exists on disk (missing: ${missingCanonicalPaths.join(', ') || 'none'})`
  );

  // Design System source context files exist
  const dsPaths = [
    ...DESIGN_SYSTEM_SOURCE_CONTEXT.tokenFiles,
    DESIGN_SYSTEM_SOURCE_CONTEXT.primitiveCssFile,
    DESIGN_SYSTEM_SOURCE_CONTEXT.specificationModule,
    ...DESIGN_SYSTEM_SOURCE_CONTEXT.showcaseFiles,
  ];
  const missingDsPaths = dsPaths.filter((rel) => !fs.existsSync(path.join(root, rel)));
  assert(
    missingDsPaths.length === 0 &&
      read(DESIGN_SYSTEM_SOURCE_CONTEXT.specificationModule).includes(
        `export const ${DESIGN_SYSTEM_SOURCE_CONTEXT.specificationExport}`
      ),
    `All DESIGN_SYSTEM_SOURCE_CONTEXT files and ${DESIGN_SYSTEM_SOURCE_CONTEXT.specificationExport} exist on disk (missing: ${missingDsPaths.join(', ') || 'none'})`
  );

  // AI Guidelines source context files exist
  const aiPaths = [
    ...AI_GUIDELINES_SOURCE_CONTEXT.guidelineModules,
    ...AI_GUIDELINES_SOURCE_CONTEXT.contextModules,
    AI_GUIDELINES_SOURCE_CONTEXT.sharedBriefModule,
    ...AI_GUIDELINES_SOURCE_CONTEXT.transportModules,
    ...AI_GUIDELINES_SOURCE_CONTEXT.deterministicToolModules,
    ...AI_GUIDELINES_SOURCE_CONTEXT.governedAiSurfaces,
  ];
  const missingAiPaths = aiPaths.filter((rel) => !fs.existsSync(path.join(root, rel)));
  assert(
    missingAiPaths.length === 0,
    `All AI_GUIDELINES_SOURCE_CONTEXT files exist on disk (missing: ${missingAiPaths.join(', ') || 'none'})`
  );

  // System SWOT evaluation completeness & file verification
  const swotEntries = [
    ...SYSTEM_SWOT_EVALUATION.strengths,
    ...SYSTEM_SWOT_EVALUATION.weaknesses,
    ...SYSTEM_SWOT_EVALUATION.opportunities,
    ...SYSTEM_SWOT_EVALUATION.risks,
  ];
  const missingSwotFiles = swotEntries.flatMap((entry) =>
    entry.sourceFiles.filter((rel) => !fs.existsSync(path.join(root, rel))).map((rel) => `${entry.id}:${rel}`)
  );
  assert(
    SYSTEM_SWOT_EVALUATION.strengths.length >= 4 &&
      SYSTEM_SWOT_EVALUATION.weaknesses.length >= 4 &&
      SYSTEM_SWOT_EVALUATION.opportunities.length >= 4 &&
      SYSTEM_SWOT_EVALUATION.risks.length >= 4 &&
      missingSwotFiles.length === 0,
    `SYSTEM_SWOT_EVALUATION codifies >=4 strengths, weaknesses, opportunities, and risks with verified source files (missing: ${missingSwotFiles.join(', ') || 'none'})`
  );

  // -------------------------------------------------------------------------
  // 2. Strict Component Freeze (No New Components Without Permission) & Zero Duplicate UI Modals
  // -------------------------------------------------------------------------
  const componentFiles = walkFiles(path.join(root, 'src/components'))
    .map((f) => path.relative(root, f).replace(/\\/g, '/'))
    .sort();
  const approvedSorted = [...APPROVED_COMPONENT_FILES].sort();
  const unapprovedComponents = componentFiles.filter((f) => !approvedSorted.includes(f));
  const missingApprovedComponents = approvedSorted.filter((f) => !componentFiles.includes(f));
  assert(
    unapprovedComponents.length === 0 && missingApprovedComponents.length === 0,
    `Strict component freeze holds: src/components/ matches APPROVED_COMPONENT_FILES with zero unapproved component files (unapproved: ${unapprovedComponents.join(', ') || 'none'}; missing: ${missingApprovedComponents.join(', ') || 'none'})`
  );

  const exerciseDetailComponents = componentFiles.filter((f) =>
    /(?:Exercise|Lift)Detail(?:Modal|Sheet|Drawer|Card|View)\.tsx$/i.test(path.basename(f))
  );
  assert(
    exerciseDetailComponents.length === 1 &&
      exerciseDetailComponents[0] === 'src/components/train/ExerciseDetailModal.tsx',
    `ExerciseDetailModal.tsx is the sole exercise detail drill-in component (found: ${exerciseDetailComponents.join(', ')})`
  );

  const exerciseSwapComponents = componentFiles.filter((f) =>
    /(?:Exercise|Lift)Swap(?:Modal|Sheet|Drawer|View)\.tsx$/i.test(path.basename(f))
  );
  assert(
    exerciseSwapComponents.length === 1 &&
      exerciseSwapComponents[0] === 'src/components/train/ExerciseSwapModal.tsx',
    `ExerciseSwapModal.tsx is the sole exercise swap component (found: ${exerciseSwapComponents.join(', ')})`
  );

  const trendChartComponents = componentFiles.filter((f) =>
    /TrendChart\.tsx$/i.test(path.basename(f))
  );
  assert(
    trendChartComponents.length === 1 && trendChartComponents[0] === 'src/components/common/TrendChart.tsx',
    `TrendChart.tsx is the sole trend chart component (found: ${trendChartComponents.join(', ')})`
  );

  const coachProseComponents = componentFiles.filter((f) =>
    /CoachSummaryText\.tsx$/i.test(path.basename(f))
  );
  assert(
    coachProseComponents.length === 1 &&
      coachProseComponents[0] === 'src/components/common/CoachSummaryText.tsx',
    `CoachSummaryText.tsx is the sole coach summary prose component (found: ${coachProseComponents.join(', ')})`
  );

  // -------------------------------------------------------------------------
  // 3. Every exercise entry point across Workout, Program & Progress opens canonical ExerciseDetailModal
  // -------------------------------------------------------------------------
  const trainTabSrc = read('src/components/train/TrainTab.tsx');
  const finishedCardsSrc = read('src/components/train/FinishedWorkoutCards.tsx');
  const programPlanSrc = read('src/components/program/ProgramPlanView.tsx');
  const programTabSrc = read('src/components/program/ProgramTab.tsx');
  const analyticsTabSrc = read('src/components/analytics/AnalyticsTab.tsx');
  const strengthLevelsSrc = read('src/components/analytics/StrengthLevelsCard.tsx');
  const balanceCardSrc = read('src/components/analytics/BalanceCard.tsx');

  assert(
    trainTabSrc.includes("import { ExerciseDetailModal } from './ExerciseDetailModal'") &&
      trainTabSrc.includes('buildInspectExerciseSession') &&
      trainTabSrc.includes('onOpenDetail={() => setDetailExerciseId(ex.exerciseId)}') &&
      trainTabSrc.includes('setDetailExerciseId(ex.exerciseId)') &&
      trainTabSrc.includes('onSelectExercise={(ex) =>'),
    'Workout tab routes active, finished, past strip, upcoming planned, and PastWorkoutModal exercises to canonical ExerciseDetailModal'
  );

  assert(
    finishedCardsSrc.includes('onOpenDetail?: () => void') &&
      finishedCardsSrc.includes('<CardDrillInButton') &&
      read('src/components/common/Header.tsx').includes('wk-icon-button') &&
      /\.wk-icon-button \{[^}]*width: 44px;[^}]*height: 44px;/.test(read('src/index.css')),
    'CompletedExerciseCard exposes an accessible >=44px circular CardDrillInButton (HeaderActionButton) trigger to canonical ExerciseDetailModal'
  );

  // Explicit card primitives, single radar, single ring & 48px intervention bar consolidation
  assert(
    read('src/components/train/ProgramProgressCard.tsx').includes('<CardDrillInButton') &&
      read('src/components/analytics/CompositionCard.tsx').includes('<CardDrillInButton') &&
      read('src/components/analytics/ProgressChartCard.tsx').includes('<CardDrillInButton') &&
      read('src/components/analytics/ProgressOverviewCards.tsx').includes('<CardDrillInButton') &&
      read('src/components/analytics/StrengthLevelsCard.tsx').includes('<StandardsRadar') &&
      !strengthLevelsSrc.includes('RadarChart') &&
      read('src/components/program/ProgramAdaptationCarousel.tsx').includes('<Suggestion') &&
      balanceCardSrc.includes('<Suggestion') &&
      // The exercise view shows no suggestions (H1-11): they live on Program and Balance.
      !read('src/components/train/ExerciseDetailModal.tsx').includes('<Suggestion') &&
      /export const Suggestion[\s\S]*?icon=\{X\}[\s\S]*?wk-btn-secondary/.test(read('src/components/common/Header.tsx')),
    'All drill-in cards share explicit 44px CardDrillInButton, gauges/radars consolidate to CircularRing + StandardsRadar, and interventions share the Suggestion archetype (an X to dismiss, a small secondary Apply)'
  );

  assert(
    programPlanSrc.includes("import { ExerciseDetailModal } from '../train/ExerciseDetailModal'") &&
      programPlanSrc.includes('onSelectExercise={(ex) => setInspectedExerciseId(ex.exerciseId)}') &&
      !programTabSrc.includes('aria-label="Custom exercises"'),
    'Program tab routes PastWorkoutModal to the canonical ExerciseDetailModal, with no custom exercises card'
  );

  assert(
    analyticsTabSrc.includes("import { ExerciseDetailModal } from '../train/ExerciseDetailModal'") &&
      analyticsTabSrc.includes('onSelectExercise={(id) => setInspectedExerciseId(id)}') &&
      // Each strength standard opens to the lifts that count toward it, with the same row (renderBestRow) that opens the sheet.
      strengthLevelsSrc.includes('liftsFor?: (level: MovementLevel) => React.ReactNode[]') &&
      analyticsTabSrc.includes('setInspectedExerciseId(b.exerciseId)') &&
      balanceCardSrc.includes('onSelectExercise?: (exerciseId: string) => void'),
    'Progress tab routes Trophy Case, pinned exercise charts, StrengthLevelsCard and BalanceCard to canonical ExerciseDetailModal'
  );

  // -------------------------------------------------------------------------
  // 4. Zero parallel engines or competing AI guideline / context modules
  // -------------------------------------------------------------------------
  const engineAndServiceFiles = [
    ...walkFiles(path.join(root, 'src/engine')).filter((f) => !f.includes('__tests__')),
    ...walkFiles(path.join(root, 'src/services')).filter((f) => !f.includes('__tests__')),
  ].map((f) => path.relative(root, f).replace(/\\/g, '/'));

  const guidelineModules = engineAndServiceFiles.filter((f) =>
    /(?:contentStrategy|guideline|voiceContract|copyPolicy|aiPolicy)/i.test(path.basename(f))
  );
  assert(
    guidelineModules.length === 1 && guidelineModules[0] === 'src/engine/contentStrategy.ts',
    `src/engine/contentStrategy.ts is the sole AI content strategy / guidelines module (found: ${guidelineModules.join(', ')})`
  );

  const contextEnvelopeModules = engineAndServiceFiles
    .filter((f) => /(?:coachContext|contextEnvelope|aiContext)/i.test(path.basename(f)))
    .sort();
  assert(
    contextEnvelopeModules.length === 2 &&
      contextEnvelopeModules[0] === 'src/services/coachContext.ts' &&
      contextEnvelopeModules[1] === 'src/services/coachContextEnvelope.ts',
    `coachContext.ts (UI route/openings) + coachContextEnvelope.ts (LLM context envelope) are the sole AI context modules (found: ${contextEnvelopeModules.join(', ')})`
  );

  const coachNoteSrc = read('src/services/exerciseCoachNote.ts');
  assert(
    coachNoteSrc.includes('buildGoalDrivenLine1') &&
      coachNoteSrc.includes('buildGoalDrivenLine2') &&
      coachNoteSrc.includes('buildSwappedExerciseCopy') &&
      !coachNoteSrc.includes('Your strength is rising—') &&
      !coachNoteSrc.includes('Your bodyweight strength is rising—') &&
      !coachNoteSrc.includes('Your added-weight strength is rising—'),
    'exerciseCoachNote.ts reuses canonical buildGoalDrivenLine1, buildGoalDrivenLine2 & buildSwappedExerciseCopy from exerciseInsight.ts with zero duplicated Line 1/Line 2 prose'
  );

  // Every service that invokes LLM inference (`promptOnDeviceModel`) MUST import canonical guidelines
  // (`contentStrategy` / `coachPersonalization`), and no service may bypass `onDeviceModel` / `geminiFlashLite`
  // to call `/api/coach/generate` directly.
  const llmCallingServices = engineAndServiceFiles.filter((rel) => {
    if (rel === 'src/services/onDeviceModel.ts' || rel === 'src/services/geminiFlashLite.ts') return false;
    const src = read(rel);
    return /import\s+\{[^}]*\bpromptOnDeviceModel\b[^}]*\}\s+from\s+['"][^'"]*onDeviceModel['"]/.test(src);
  });
  const governedSurfaces = [...AI_GUIDELINES_SOURCE_CONTEXT.governedAiSurfaces].sort();
  assert(
    [...llmCallingServices].sort().join('|') === governedSurfaces.join('|'),
    `Every AI generation surface is a governed surface routed through promptOnDeviceModel (governed ${governedSurfaces.length}, found ${llmCallingServices.length}: ${llmCallingServices.join(', ')})`
  );
  for (const rel of llmCallingServices) {
    const src = read(rel);
    assert(
      src.includes('contentStrategy') || src.includes('coachPersonalization'),
      `AI surface ${rel} imports canonical AI content guidelines (contentStrategy / coachPersonalization)`
    );
  }
  const directCoachApiCallers = engineAndServiceFiles.filter((rel) => {
    if (rel === 'src/services/geminiFlashLite.ts') return false;
    return /['"]\/api\/coach\/generate['"]/.test(read(rel));
  });
  assert(
    directCoachApiCallers.length === 0,
    `No parallel LLM transport calls /api/coach/generate outside geminiFlashLite.ts (found: ${directCoachApiCallers.join(', ') || 'none'})`
  );

  // -------------------------------------------------------------------------
  // 5. Runtime single-source verification: canonical drill-in IDs & Line 1/2 parity
  // -------------------------------------------------------------------------
  const biometrics: BiometricLog[] = [
    {
      date: '2026-11-10',
      bodyweightKg: 82,
      hrvRmssd: 64,
      restingHr: 54,
      sleepHours: 7.8,
      steps: 9000,
      activeZoneMinutes: 35,
    },
    {
      date: '2026-11-18',
      bodyweightKg: 82,
      hrvRmssd: 65,
      restingHr: 54,
      sleepHours: 7.9,
      steps: 9500,
      activeZoneMinutes: 40,
    },
  ];
  const profile: UserProfile = {
    ...NEW_USER_PROFILE,
    name: 'Canonical Athlete',
    gender: 'male',
    age: 32,
    ageEntered: true,
    goalPhase: 'Lean Bulk',
    activeLocation: 'gym',
    experienceLevel: 'intermediate',
    mesocycleWeek: 2,
    weightUnit: 'kg',
  };

  const makeCompletedSession = (
    id: string,
    date: string,
    benchKg: number,
    benchReps: number,
    pushupReps: number,
    plankSec: number
  ): WorkoutSession => ({
    id,
    date,
    name: 'Upper Push',
    splitDay: 'Upper',
    readinessState: 'Normal',
    readinessZScore: 0.1,
    completed: true,
    completedAt: `${date}T10:00:00Z`,
    exercises: [
      {
        id: `${id}-bench`,
        exerciseId: 'ex-bench-press',
        name: 'Barbell Bench Press',
        pillar: 'Horizontal Push',
        equipment: 'barbell',
        minReps: 6,
        maxReps: 10,
        sets: [
          {
            id: `${id}-b1`,
            setNumber: 1,
            targetWeightKg: benchKg,
            targetReps: benchReps,
            targetRir: 2,
            actualWeightKg: benchKg,
            actualReps: benchReps,
            actualRir: 2,
            completed: true,
          },
        ],
      },
      {
        id: `${id}-pushup`,
        exerciseId: 'ex-pushup',
        name: 'Push-Up',
        pillar: 'Horizontal Push',
        equipment: 'bodyweight',
        minReps: 10,
        maxReps: 20,
        sets: [
          {
            id: `${id}-p1`,
            setNumber: 1,
            targetWeightKg: 0,
            targetReps: pushupReps,
            targetRir: 2,
            actualWeightKg: 0,
            actualReps: pushupReps,
            actualRir: 2,
            completed: true,
          },
        ],
      },
      {
        id: `${id}-plank`,
        exerciseId: 'ex-plank',
        name: 'Front Plank',
        pillar: 'Horizontal Push',
        equipment: 'bodyweight',
        minReps: 1,
        maxReps: 1,
        durationSeconds: plankSec,
        repTargetType: 'duration',
        sets: [
          {
            id: `${id}-pl1`,
            setNumber: 1,
            targetWeightKg: 0,
            targetReps: 1,
            targetRir: 2,
            targetDurationSeconds: plankSec,
            actualWeightKg: 0,
            actualReps: 1,
            actualDurationSeconds: plankSec,
            actualRir: 2,
            completed: true,
          },
        ],
      },
    ],
  });

  const w1 = makeCompletedSession('w80-1', '2026-11-10', 80, 8, 14, 45);
  const w2 = makeCompletedSession('w80-2', '2026-11-18', 85, 8, 17, 60);
  const historyWorkouts = [w1, w2];

  // A. Movement standards carry bestFromExerciseId and resolve via canonical buildInspectExerciseSession
  const standards = buildMovementStandards({
    workouts: historyWorkouts,
    bodyweightKg: 82,
    biometrics,
    gender: 'male',
    age: 32,
  });
  const benchLevel = standards.levels.find((l) => l.pillar === 'Horizontal Push');
  assert(
    Boolean(benchLevel?.logged && benchLevel.bestFromExerciseId === 'ex-bench-press'),
    `buildMovementStandards populates bestFromExerciseId (got: ${benchLevel?.bestFromExerciseId})`
  );
  // Each movement card names the estimated max that reaches the next level: above today's, and exactly the
  // standard's next threshold at this bodyweight.
  const benchNext = benchLevel
    ? evaluateStrengthStandard('Horizontal Push', benchLevel.e1rmKg, 82, 'male', 32)
    : undefined;
  assert(
    Boolean(
      benchLevel?.nextKg &&
        benchNext &&
        benchLevel.nextKg > benchLevel.e1rmKg &&
        Math.abs(benchLevel.nextKg - benchNext.targetRatio * 82) < 0.01
    ),
    `buildMovementStandards gives the estimated max for the next level (got: ${benchLevel?.nextKg} vs best ${benchLevel?.e1rmKg})`
  );
  const resolvedStandard = buildInspectExerciseSession({
    exerciseId: benchLevel!.bestFromExerciseId!,
    exerciseCatalog: SEED_EXERCISES,
    workouts: historyWorkouts,
  });
  assert(
    Boolean(resolvedStandard && resolvedStandard.exercise.exerciseId === 'ex-bench-press'),
    'MovementLevel.bestFromExerciseId resolves through canonical buildInspectExerciseSession'
  );

  // B. Completed exercise summaries carry exerciseId and resolve via canonical buildInspectExerciseSession
  const completedSummaries = buildCompletedExerciseSummaries({
    finished: w2,
    workouts: historyWorkouts,
    bodyweightKg: 82,
    biometrics,
    formatWeight: (kg) => `${Math.round(kg * 10) / 10} kg`,
  });
  assert(
    completedSummaries.length === 3 &&
      completedSummaries.every((s) => Boolean(s.exerciseId)),
    'buildCompletedExerciseSummaries populates catalog exerciseId on every completed exercise'
  );
  for (const s of completedSummaries) {
    const resolved = buildInspectExerciseSession({
      exerciseId: s.exerciseId,
      exerciseCatalog: SEED_EXERCISES,
      workouts: historyWorkouts,
    });
    assert(
      Boolean(resolved && resolved.exercise.exerciseId === s.exerciseId),
      `CompletedExerciseSummary (${s.exerciseId}) resolves cleanly through canonical buildInspectExerciseSession`
    );
  }

  // C. Exact Line 1 + Line 2 parity between buildExerciseInsight and buildExerciseNoteFacts
  const weeklyVol = calculateWeeklyMuscleVolume(historyWorkouts, SEED_EXERCISES);
  const kg = buildAthleteKnowledgeGraph(historyWorkouts, biometrics, SEED_EXERCISES, profile, weeklyVol);
  const fmt = (val: number) => `${Math.round(val * 10) / 10} kg`;
  const parityCases: Array<{
    label: string;
    exercise: ExerciseSession;
    workouts: WorkoutSession[];
    bwKg: number;
    bios: BiometricLog[];
    muscle: string;
  }> = [
    {
      label: 'first-ever barbell lift',
      exercise: {
        id: 'p-first',
        exerciseId: 'ex-barbell-squat',
        name: 'Barbell Back Squat',
        pillar: 'Squat',
        equipment: 'barbell',
        minReps: 6,
        maxReps: 10,
        sets: [{ id: 's1', setNumber: 1, targetWeightKg: 80, targetReps: 6, targetRir: 2, completed: false }],
      },
      workouts: [],
      bwKg: 82,
      bios: biometrics,
      muscle: 'Quads',
    },
    {
      label: '1-session barbell lift',
      exercise: {
        id: 'p-one',
        exerciseId: 'ex-bench-press',
        name: 'Barbell Bench Press',
        pillar: 'Horizontal Push',
        equipment: 'barbell',
        minReps: 6,
        maxReps: 10,
        sets: [{ id: 's1', setNumber: 1, targetWeightKg: 80, targetReps: 9, targetRir: 2, completed: false }],
      },
      workouts: [w1],
      bwKg: 82,
      bios: biometrics,
      muscle: 'Chest',
    },
    {
      label: '2-session rising barbell lift',
      exercise: {
        id: 'p-rise',
        exerciseId: 'ex-bench-press',
        name: 'Barbell Bench Press',
        pillar: 'Horizontal Push',
        equipment: 'barbell',
        minReps: 6,
        maxReps: 10,
        sets: [{ id: 's1', setNumber: 1, targetWeightKg: 87.5, targetReps: 6, targetRir: 2, completed: false }],
      },
      workouts: historyWorkouts,
      bwKg: 82,
      bios: biometrics,
      muscle: 'Chest',
    },
    {
      label: '2-session bodyweight reps (no BW logged)',
      exercise: {
        id: 'p-bw',
        exerciseId: 'ex-pushup',
        name: 'Push-Up',
        pillar: 'Horizontal Push',
        equipment: 'bodyweight',
        minReps: 10,
        maxReps: 20,
        sets: [{ id: 's1', setNumber: 1, targetWeightKg: 0, targetReps: 18, targetRir: 2, completed: false }],
      },
      workouts: historyWorkouts,
      bwKg: 0,
      bios: [],
      muscle: 'Chest',
    },
    {
      label: '2-session timed hold',
      exercise: {
        id: 'p-time',
        exerciseId: 'ex-plank',
        name: 'Front Plank',
        pillar: 'Horizontal Push',
        equipment: 'bodyweight',
        minReps: 1,
        maxReps: 1,
        durationSeconds: 60,
        repTargetType: 'duration',
        sets: [
          {
            id: 's1',
            setNumber: 1,
            targetWeightKg: 0,
            targetReps: 1,
            targetRir: 2,
            targetDurationSeconds: 60,
            completed: false,
          },
        ],
      },
      workouts: historyWorkouts,
      bwKg: 82,
      bios: biometrics,
      muscle: 'Core',
    },
    {
      label: 'one-off swap anchored to rising barbell bench',
      exercise: {
        id: 'p-swap',
        exerciseId: 'ex-flat-db-press',
        name: 'Flat Dumbbell Press',
        pillar: 'Horizontal Push',
        equipment: 'dumbbell',
        minReps: 8,
        maxReps: 12,
        anchorExerciseId: 'ex-bench-press',
        anchorExerciseName: 'Barbell Bench Press',
        sets: [{ id: 's1', setNumber: 1, targetWeightKg: 32, targetReps: 8, targetRir: 2, completed: false }],
      },
      workouts: historyWorkouts,
      bwKg: 82,
      bios: biometrics,
      muscle: 'Chest',
    },
  ];

  for (const tc of parityCases) {
    const insight = buildExerciseInsight(
      tc.exercise,
      tc.workouts,
      'Normal',
      tc.bwKg,
      12,
      fmt,
      tc.bios,
      tc.muscle,
      profile.goalPhase
    );
    const note = buildExerciseNoteFacts({
      exercise: tc.exercise,
      insight,
      workouts: tc.workouts,
      readinessState: 'Normal',
      knowledgeGraph: kg,
      muscleLabel: tc.muscle,
      goalPhase: profile.goalPhase,
      formatWeight: fmt,
    });
    assert(
      insight.lines[0] === note.lines[0] && insight.lines[1] === note.lines[1],
      `Single-source Line 1 & Line 2 parity (${tc.label}): insight === note`
    );
  }

  // -------------------------------------------------------------------------
  // 6. Weakness Remediation Verification (Doc Drift, Service Modularization,
  //    IndexedDB Self-Healing Mirror & Machine Calibration Summary Integration)
  // -------------------------------------------------------------------------
  // A. Weakness 1: Secondary docs contain zero stale XP/5th-Athlete-tab contradictions
  const readmeMd = read('README.md');
  const iaTemplateMd = read('INTERACTION_DESIGN_MASTER_TEMPLATE.md');
  const prodGovMd = read('PRODUCT_GOVERNANCE.md');
  assert(
    !readmeMd.includes('5. **Athlete:**') &&
      !readmeMd.includes('XP protection') &&
      !iaTemplateMd.includes('250/500 XP') &&
      !iaTemplateMd.includes('Lv.{level}') &&
      !prodGovMd.includes('Primed XP') &&
      !prodGovMd.includes('(`Workout`, `Program`, `Progress`, `Athlete`)'),
    'Secondary docs (README.md, INTERACTION_DESIGN_MASTER_TEMPLATE.md, PRODUCT_GOVERNANCE.md) have zero stale XP or 5th-tab references'
  );

  // B. Weakness 2: the swap's one home is checked by behaviour now (suite 85: the coach's swap and the
  // sheet's give the same weights; ACTIONS performedBy) and by audit:duplicates' write-path allowlist.

  // C. Weakness 3: On-device IndexedDB mirror self-heals localStorage when cleared
  if (typeof localStorage !== 'undefined') {
    const prevWorkoutsRaw = localStorage.getItem('treise_workouts_v3');
    const prevProfileRaw = localStorage.getItem('treise_profile_v3');
    try {
      await clearIndexedDbMirror();
      const sampleWorkoutsJson = JSON.stringify(historyWorkouts);
      const sampleProfileJson = JSON.stringify({ ...profile, onboardingCompleted: true });
      await mirrorKeyToIndexedDb('treise_workouts_v3', sampleWorkoutsJson);
      await mirrorKeyToIndexedDb('treise_profile_v3', sampleProfileJson);

      // Simulate localStorage eviction
      localStorage.removeItem('treise_workouts_v3');
      localStorage.removeItem('treise_profile_v3');
      const healed = await recoverFromIndexedDbMirror();
      assert(
        healed.recovered &&
          healed.keys.includes('treise_workouts_v3') &&
          localStorage.getItem('treise_workouts_v3') === sampleWorkoutsJson,
        'recoverFromIndexedDbMirror transparently self-heals evicted localStorage workout & profile history'
      );

      // Verify it never overwrites active non-empty localStorage workout history
      const noOpWhenPresent = await recoverFromIndexedDbMirror();
      assert(
        noOpWhenPresent.recovered === false,
        'recoverFromIndexedDbMirror never overwrites non-empty active localStorage workouts'
      );
      await clearIndexedDbMirror();
    } finally {
      if (prevWorkoutsRaw !== null) localStorage.setItem('treise_workouts_v3', prevWorkoutsRaw);
      else localStorage.removeItem('treise_workouts_v3');
      if (prevProfileRaw !== null) localStorage.setItem('treise_profile_v3', prevProfileRaw);
      else localStorage.removeItem('treise_profile_v3');
    }
  }

  // D. Weakness 4: Machine Set-1 calibration + repeat swap persistence + 2-line exercise summary integration
  const machineChestDef = SEED_EXERCISES.find((e) => e.id === 'ex-machine-chest-press')!;
  const benchSourceEx: ExerciseSession = {
    id: 'active-bench-slot',
    exerciseId: 'ex-bench-press',
    name: 'Barbell Bench Press',
    pillar: 'Horizontal Push',
    equipment: 'barbell',
    minReps: 8,
    maxReps: 10,
    sets: [
      { id: 'bs-1', setNumber: 1, targetWeightKg: 85, targetReps: 8, targetRir: 2, completed: false },
      { id: 'bs-2', setNumber: 2, targetWeightKg: 85, targetReps: 8, targetRir: 2, completed: false },
      { id: 'bs-3', setNumber: 3, targetWeightKg: 85, targetReps: 8, targetRir: 1, completed: false },
    ],
  };

  // Step 1: First-time swap to uncalibrated machine -> EFFORT_ONLY
  const firstMachineContinuity = evaluateSingleExerciseContinuitySwap({
    currentExercise: benchSourceEx,
    replacementDef: machineChestDef,
    historicalWorkouts: historyWorkouts,
    exerciseCatalog: SEED_EXERCISES,
    storedProgressionStates: {},
    userBodyweightKg: 82,
    unit: 'kg',
  });
  const firstMachineRx = prescribeExerciseSwap({
    sourceExercise: benchSourceEx,
    targetDef: machineChestDef,
    workouts: historyWorkouts,
    readinessState: 'Normal',
    goalPhase: profile.goalPhase,
    bodyweightEmaKg: 82,
    location: 'gym',
    unit: 'kg',
  });
  const activeInventory = getActiveEquipmentInventory(profile, 'gym');
  const [swappedMachineInitial] = buildSwappedSessionExercises({
    exercises: [benchSourceEx],
    swappingExerciseId: benchSourceEx.id,
    newDef: machineChestDef,
    rx: firstMachineRx,
    continuity: firstMachineContinuity,
    scope: 'today',
    unit: 'kg',
    activeInventory,
  });
  assert(
    resolveSwapCalibrationMode(swappedMachineInitial) === 'EFFORT_ONLY',
    'Uncalibrated machine swap starts in EFFORT_ONLY calibration mode'
  );
  const initialMachineInsight = buildExerciseInsight(
    swappedMachineInitial,
    historyWorkouts,
    'Normal',
    82,
    12,
    fmt,
    biometrics,
    'Chest',
    profile.goalPhase
  );
  assert(
    initialMachineInsight.lines[1].startsWith('Find a weight you can lift for'),
    `Uncalibrated machine Line 2 explains opening-set calibration ("${initialMachineInsight.lines[1]}")`
  );

  // Step 2: Athlete logs Set 1 at 55 kg x 10 @ 2 RIR -> recalibrates Sets 2–3 and transitions summary to SET_1_RECALIBRATED
  const recalAfterSet1 = recalibrateSetsAfterSet1({
    slot: {
      slotId: 'A1',
      programId: 'starter_4day',
      workoutDayId: 'Upper',
      movementPattern: 'HORIZONTAL_PRESS',
      anchorExerciseId: 'ex-bench-press',
      targetSets: 3,
      targetRepMin: swappedMachineInitial.minReps,
      targetRepMax: swappedMachineInitial.maxReps,
      targetRirInitial: 2,
      restSeconds: 120,
    },
    targetDef: machineChestDef,
    currentPrescriptions: firstMachineContinuity.prescription.sets,
    loggedSet1: { weightKg: 55, reps: 10, rir: 2 },
    previousTargetState: null,
    unit: 'kg',
  });
  const machineAfterSet1: ExerciseSession = {
    ...swappedMachineInitial,
    setupLabel: undefined,
    calibrationSource: 'SET_1_RECALIBRATED',
    continuityRationaleKind: undefined,
    sets: swappedMachineInitial.sets.map((s, idx) =>
      idx === 0
        ? {
            ...s,
            targetWeightKg: 55,
            actualWeightKg: 55,
            targetReps: 10,
            actualReps: 10,
            targetRir: 2,
            actualRir: 2,
            completed: true,
            setupLabel: null,
            isWeightEstimated: false,
            calibrationSource: 'SET_1_RECALIBRATED',
          }
        : {
            ...s,
            targetWeightKg: recalAfterSet1.prescriptions[idx]?.suggestedWeightKg ?? 55,
            actualWeightKg: recalAfterSet1.prescriptions[idx]?.suggestedWeightKg ?? 55,
            targetReps: recalAfterSet1.prescriptions[idx]?.targetRepsMin ?? 9,
            actualReps: recalAfterSet1.prescriptions[idx]?.targetRepsMin ?? 9,
            targetRir: recalAfterSet1.prescriptions[idx]?.targetRir ?? 2,
            actualRir: recalAfterSet1.prescriptions[idx]?.targetRir ?? 2,
            setupLabel: null,
            isWeightEstimated: false,
            calibrationSource: 'SET_1_RECALIBRATED',
          }
    ),
  };
  assert(
    resolveSwapCalibrationMode(machineAfterSet1) === 'SET_1_RECALIBRATED',
    'After Set 1 is logged on an EFFORT_ONLY machine, resolveSwapCalibrationMode transitions to SET_1_RECALIBRATED'
  );
  const dialedMachineInsight = buildExerciseInsight(
    machineAfterSet1,
    historyWorkouts,
    'Normal',
    82,
    12,
    fmt,
    biometrics,
    'Chest',
    profile.goalPhase
  );
  const dialedMachineNote = buildExerciseNoteFacts({
    exercise: machineAfterSet1,
    insight: dialedMachineInsight,
    workouts: historyWorkouts,
    readinessState: 'Normal',
    knowledgeGraph: kg,
    muscleLabel: 'Chest',
    goalPhase: profile.goalPhase,
    formatWeight: fmt,
  });
  const dialedQa = runReadAloudQaGate(dialedMachineInsight.summary);
  const dialedVoiceErr = checkSummaryVoiceGuidelines(dialedMachineInsight.summary);
  assert(
    dialedMachineInsight.lines[1].startsWith('Stay at the weight your first set showed') &&
      dialedMachineInsight.lines[0] === dialedMachineNote.lines[0] &&
      dialedMachineInsight.lines[1] === dialedMachineNote.lines[1] &&
      dialedQa.passed &&
      dialedVoiceErr === null,
    `Dialed-in machine 2-line summary explains calibrated load in Line 2, matches note facts, and passes QA + voice gates ("${dialedMachineInsight.lines[1]}")`
  );

  // Step 3: Persisted machine calibration survives rebuildIsolatedProgressionStates and pre-fills repeat machine swaps
  const preservedStates = rebuildIsolatedProgressionStates(historyWorkouts, 82, {
    [machineChestDef.id]: recalAfterSet1.updatedProgressionState,
  });
  assert(
    preservedStates[machineChestDef.id]?.lastWorkingWeightKg === 55,
    'rebuildIsolatedProgressionStates preserves Set-1 calibrated machine state across rebuilds'
  );

  const repeatMachineContinuity = evaluateSingleExerciseContinuitySwap({
    currentExercise: benchSourceEx,
    replacementDef: machineChestDef,
    historicalWorkouts: historyWorkouts,
    exerciseCatalog: SEED_EXERCISES,
    storedProgressionStates: preservedStates,
    userBodyweightKg: 82,
    unit: 'kg',
  });
  const [repeatSwappedMachine] = buildSwappedSessionExercises({
    exercises: [benchSourceEx],
    swappingExerciseId: benchSourceEx.id,
    newDef: machineChestDef,
    rx: firstMachineRx,
    continuity: repeatMachineContinuity,
    scope: 'today',
    unit: 'kg',
    activeInventory,
  });
  assert(
    repeatSwappedMachine.sets[0].targetWeightKg === 55 &&
      repeatSwappedMachine.sets[0].calibrationSource === 'OWN_HISTORY' &&
      resolveSwapCalibrationMode(repeatSwappedMachine) === 'MACHINE_CALIBRATED',
    `Repeat swap to a calibrated machine pre-fills 55 kg (OWN_HISTORY / MACHINE_CALIBRATED) instead of EFFORT_ONLY (got ${repeatSwappedMachine.sets[0].targetWeightKg} kg)`
  );
  const repeatMachineInsight = buildExerciseInsight(
    repeatSwappedMachine,
    historyWorkouts,
    'Normal',
    82,
    12,
    fmt,
    biometrics,
    'Chest',
    profile.goalPhase
  );
  const repeatMachineNote = buildExerciseNoteFacts({
    exercise: repeatSwappedMachine,
    insight: repeatMachineInsight,
    workouts: historyWorkouts,
    readinessState: 'Normal',
    knowledgeGraph: kg,
    muscleLabel: 'Chest',
    goalPhase: profile.goalPhase,
    formatWeight: fmt,
  });
  const repeatQa = runReadAloudQaGate(repeatMachineInsight.summary);
  const repeatVoiceErr = checkSummaryVoiceGuidelines(repeatMachineInsight.summary);
  assert(
    repeatMachineInsight.lines[1].startsWith('Stay at the weight you found on this machine') &&
      repeatMachineInsight.lines[0] === repeatMachineNote.lines[0] &&
      repeatMachineInsight.lines[1] === repeatMachineNote.lines[1] &&
      repeatQa.passed &&
      repeatVoiceErr === null,
    `Repeat calibrated machine 2-line summary explains calibrated machine load in Line 2, matches note facts, and passes QA + voice gates ("${repeatMachineInsight.lines[1]}")`
  );

  // -------------------------------------------------------------------------
  // 9. P0 Fixes, 1-Tap OverflowMenu Controls & iOS Apple Health (HealthKit) Parity
  // -------------------------------------------------------------------------
  // P0.5: calculateWeeklyMuscleVolume deduplicates activeWorkout.id when already saved in workouts
  const completedDupWorkout: WorkoutSession = {
    id: 'w-dup-check-1',
    name: 'Upper A',
    splitDay: 'Upper',
    date: new Date().toISOString().slice(0, 10),
    completed: true,
    completedAt: new Date().toISOString(),
    readinessState: 'Normal',
    readinessZScore: 0,
    exercises: [
      {
        ...benchSourceEx,
        sets: benchSourceEx.sets.map((s) => ({ ...s, completed: true, actualReps: 8, actualWeightKg: 80 })),
      },
    ],
  };
  const volSingle = calculateWeeklyMuscleVolume([completedDupWorkout], SEED_EXERCISES);
  const volWithSameActive = calculateWeeklyMuscleVolume(
    [completedDupWorkout],
    SEED_EXERCISES,
    completedDupWorkout
  );
  assert(
    volWithSameActive.Chest === volSingle.Chest && volSingle.Chest > 0,
    `calculateWeeklyMuscleVolume deduplicates activeWorkout.id against saved workouts (got ${volWithSameActive.Chest} vs ${volSingle.Chest})`
  );

  // P0.3: Cloud AI prompt anonymization never sends athlete name over HTTPS
  const { buildCoachSystemPrompt } = await import('../../services/aiAssistantService');
  const namedProfile: UserProfile = { ...profile, name: 'JordanUniqueTestName' };
  const localPrompt = buildCoachSystemPrompt({
    userMessage: 'How is my bench?',
    profile: namedProfile,
    activeWorkout: historyWorkouts[0],
    workouts: historyWorkouts,
    biometrics,
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: 82,
    readinessState: 'Normal',
  });
  const cloudPrompt = buildCoachSystemPrompt(
    {
      userMessage: 'How is my bench?',
      profile: namedProfile,
      activeWorkout: historyWorkouts[0],
      workouts: historyWorkouts,
      biometrics,
      exerciseCatalog: SEED_EXERCISES,
      bodyweightEmaKg: 82,
      readinessState: 'Normal',
    },
    { anonymizeForCloud: true }
  );
  assert(
    localPrompt.includes('JordanUniqueTestName') && !cloudPrompt.includes('JordanUniqueTestName'),
    'buildCoachSystemPrompt strips athlete name when anonymizeForCloud is true while keeping it for on-device inference'
  );

  // P0.1, P0.2, P0.4, P0.5 & Workstream B (1-tap OverflowMenu controls, zero extra card buttons)
  const settingsSrc = read('src/components/auth/ProfileSettingsSections.tsx');
  const exCardSrc = read('src/components/train/ExerciseCard.tsx');
  const appRootSrc = read('src/App.tsx');
  const pkgJsonSrc = read('package.json');
  const viteConfigSrc = read('vite.config.ts');
  const indexCssSrc = read('src/index.css');
  assert(
    settingsSrc.includes('ageDraft') &&
      settingsSrc.includes('setAgeDraft') &&
      trainTabSrc.includes('workouts={liveInsightWorkouts}') &&
      trainTabSrc.includes("id: 'add-exercise'") &&
      // The exercise menu holds details, swap and note only: the plan sets the sets, warm-ups and order, and an
      // exercise left unlogged is simply not done.
      !["'add-set'", "'add-warmup-set'", "'remove-last-set'", "'move-down'", "'skip-today'"].some((id) => exCardSrc.includes(`id: ${id}`)) &&
      appRootSrc.includes("import('./services/coachTools')") &&
      appRootSrc.includes('Data backup & privacy') &&
      !pkgJsonSrc.includes('"recharts"') &&
      !pkgJsonSrc.includes('"@bubblewrap/cli"') &&
      !viteConfigSrc.includes('vendor-charts') &&
      indexCssSrc.includes('textarea:focus-visible') &&
      indexCssSrc.includes('a:focus-visible') &&
      !programTabSrc.includes('<div style={{ width: \'100%\' }} />'),
    'Settings ageDraft, ExerciseCard live bridgeBands, an exercise menu of details, swap and note, dynamic coachTools import, focus rings, and dead-bar removal are all wired cleanly'
  );

  // Workstream C: iOS Apple Health (HealthKit) native WKWebView bridge + export.xml parser + Swift bridge
  const {
    attachIosHealthHandler,
    getHealthConnectStatus,
    receiveNativeBridgeMessage,
  } = await import('../../services/healthConnectBridge');
  const {
    importFromAppleHealthXml,
    importFromHealthConnectBridge,
  } = await import('../../services/onboardingHealthImport');

  const sampleAppleXml = `<?xml version="1.0" encoding="UTF-8"?>
<HealthData locale="en_US">
  <Me HKCharacteristicTypeIdentifierDateOfBirth="1992-05-14" HKCharacteristicTypeIdentifierBiologicalSex="HKBiologicalSexFemale" />
  <Record type="HKQuantityTypeIdentifierBodyMass" sourceName="RENPHO" unit="lb" startDate="2026-11-25 07:30:00 +0000" endDate="2026-11-25 07:30:00 +0000" value="143.3" />
  <Record type="HKQuantityTypeIdentifierHeight" sourceName="Health" unit="ft" startDate="2026-11-01 09:00:00 +0000" endDate="2026-11-01 09:00:00 +0000" value="5.5" />
  <Record type="HKQuantityTypeIdentifierBodyFatPercentage" sourceName="RENPHO" unit="%" startDate="2026-11-25 07:30:00 +0000" endDate="2026-11-25 07:30:00 +0000" value="0.215" />
  <Record type="HKQuantityTypeIdentifierRestingHeartRate" sourceName="Apple Watch" unit="count/min" startDate="2026-11-25 06:00:00 +0000" endDate="2026-11-25 06:00:00 +0000" value="54" />
  <Record type="HKQuantityTypeIdentifierHeartRateVariabilitySDNN" sourceName="Apple Watch" unit="ms" startDate="2026-11-25 05:30:00 +0000" endDate="2026-11-25 05:30:00 +0000" value="68" />
  <Record type="HKQuantityTypeIdentifierStepCount" sourceName="Apple Watch" unit="count" startDate="2026-11-25 10:00:00 +0000" endDate="2026-11-25 10:30:00 +0000" value="3200" />
  <Record type="HKQuantityTypeIdentifierStepCount" sourceName="iPhone" unit="count" startDate="2026-11-25 10:05:00 +0000" endDate="2026-11-25 10:25:00 +0000" value="2900" />
  <Record type="HKCategoryTypeIdentifierSleepAnalysis" sourceName="Apple Watch" startDate="2026-11-24 23:00:00 +0000" endDate="2026-11-25 07:00:00 +0000" value="HKCategoryValueSleepAnalysisInBed" />
  <Record type="HKCategoryTypeIdentifierSleepAnalysis" sourceName="Apple Watch" startDate="2026-11-24 23:30:00 +0000" endDate="2026-11-25 06:45:00 +0000" value="HKCategoryValueSleepAnalysisAsleepCore" />
  <Workout workoutActivityType="HKWorkoutActivityTypeRunning" duration="32" durationUnit="min" totalDistance="5.2" totalDistanceUnit="km" sourceName="Apple Watch" startDate="2026-11-25 17:00:00 +0000" endDate="2026-11-25 17:32:00 +0000" />
</HealthData>`;

  const xmlImport = importFromAppleHealthXml(sampleAppleXml, new Date('2026-11-27T12:00:00Z'));
  const xmlDay = xmlImport.biometrics.find((b) => b.date === '2026-11-25');
  assert(
    xmlImport.source === 'apple_health_export' &&
      xmlImport.gender === 'female' &&
      typeof xmlImport.age === 'number' &&
      xmlImport.age >= 33 &&
      xmlImport.latestHeightCm !== undefined &&
      Math.abs(xmlImport.latestHeightCm - 167.6) < 0.5 &&
      xmlImport.latestBodyweightKg !== undefined &&
      Math.abs(xmlImport.latestBodyweightKg - 65.0) < 0.2 &&
      Boolean(xmlDay) &&
      xmlDay!.bodyFatPct === 21.5 &&
      xmlDay!.restingHr === 54 &&
      xmlDay!.hrvRmssd === 68 &&
      xmlDay!.steps === 3200 &&
      xmlDay!.sleepHours === 7.3 &&
      xmlImport.activities.length === 1 &&
      xmlImport.activities[0].type === 'run' &&
      xmlImport.activities[0].minutes === 32,
    `parseAppleHealthXmlExport parses <Me>, lb->kg weight, ft->cm height, fraction bodyFat, RHR, HRV, deduplicated steps, asleep-only sleep (7.3h excluding InBed), and Running workouts`
  );

  attachIosHealthHandler(
    {
      postMessage: (raw: string) => {
        const msg = JSON.parse(raw);
        if (msg.type === 'status') {
          receiveNativeBridgeMessage({
            type: 'status',
            provider: 'apple_health',
            available: true,
            granted: true,
            stepsGranted: true,
            biometricsGranted: true,
            heightGranted: true,
          });
        } else if (msg.type === 'read-biometrics') {
          receiveNativeBridgeMessage({
            type: 'biometrics',
            requestId: msg.requestId,
            profile: { heightCm: 175, gender: 'female', birthDate: '1994-03-10' },
            days: [
              {
                date: '2026-11-26',
                sleepHours: 7.8,
                restingHr: 52,
                hrvRmssd: 74,
                bodyweightKg: 64.5,
                steps: 9400,
              },
            ],
          });
        } else if (msg.type === 'read-sessions') {
          receiveNativeBridgeMessage({
            type: 'sessions',
            requestId: msg.requestId,
            sessions: [
              {
                id: 'hk-w-1',
                type: 'cycling',
                name: 'Outdoor Cycle',
                startTime: '2026-11-26T08:00:00Z',
                minutes: 45,
              },
            ],
          });
        } else if (msg.type === 'read-steps') {
          receiveNativeBridgeMessage({
            type: 'steps',
            requestId: msg.requestId,
            days: [{ date: '2026-11-26', steps: 9400 }],
          });
        }
      },
    },
    1
  );

  const iosStatus = getHealthConnectStatus();
  const iosBridgeImport = await importFromHealthConnectBridge(29);
  assert(
    iosStatus.bridge &&
      iosStatus.provider === 'apple_health' &&
      iosBridgeImport.source === 'apple_health_bridge' &&
      iosBridgeImport.latestHeightCm === 175 &&
      iosBridgeImport.latestBodyweightKg === 64.5 &&
      iosBridgeImport.gender === 'female' &&
      iosBridgeImport.activities.length === 1 &&
      iosBridgeImport.activities[0].minutes === 45,
    'iOS WKWebView HealthKit bridge (attachIosHealthHandler) syncs Apple Health workouts, steps, biometrics, and profile demographics end-to-end'
  );

  // The iPhone app (H1-08): what the page sends it and hides in it, with the app itself standing in.
  {
    const g = globalThis as any;
    const hadWindow = 'window' in g;
    const savedWindow = g.window;
    const sent: any[] = [];
    let permission: { granted: boolean; denied: boolean } = { granted: false, denied: false };
    const handler = {
      postMessage: (raw: string) => {
        const msg = JSON.parse(raw);
        sent.push(msg);
        // The version comes with the status alone: the page missed the app's hello.
        if (msg.type === 'status') receiveNativeBridgeMessage({ type: 'status', version: 6, provider: 'apple_health', available: true, granted: true });
        if (msg.type === 'reminder-status') receiveNativeBridgeMessage({ type: 'reminder-status', ...permission });
      },
    };
    g.window = Object.assign(Object.create(savedWindow ?? null), {
      webkit: { messageHandlers: { treiseHealth: handler } },
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => true,
    });
    try {
      const rest = await import('../../services/restAlerts');
      const { areNativeRemindersAvailable } = await import('../../services/nativeReminders');
      const { isNativeScaleAvailable } = await import('../../services/nativeScale');
      const { canSeeNutrition } = await import('../../services/nutritionAccess');
      const { answerAppHelp } = await import('../../services/coachAnswers');
      const { hasHealthReadings, formatOnboardingHealthSummary } = await import('../../services/onboardingHealthImport');
      const { triggerHaptic } = await import('../../utils/haptics');

      attachIosHealthHandler(handler);
      assert(areNativeRemindersAvailable(), 'The iPhone app offers reminders when only its status reply says the version');

      const seen: string[] = [];
      const stop = rest.watchRestNotificationStatus((s) => seen.push(s));
      permission = { granted: false, denied: true };
      receiveNativeBridgeMessage({ type: 'reminder-status', ...permission });
      permission = { granted: true, denied: false };
      receiveNativeBridgeMessage({ type: 'reminder-status', ...permission });
      stop();
      assert(seen.join() === 'default,denied,granted' && rest.getRestNotificationStatus() === 'granted', `Rest alerts follow the iPhone's own permission (${seen})`);

      sent.length = 0;
      const endsAt = Date.now() + 90_000;
      const cancel = rest.scheduleNativeRestAlert(endsAt, { exerciseName: 'Barbell Back Squat', nextLabel: 'set 2 of 2' });
      const set = sent.find((m) => m.type === 'reminder-set');
      cancel();
      assert(
        set?.id === rest.REST_ALERT_ID && set.at === endsAt && set.body === 'Next up: set 2 of 2 (Barbell back squat)' &&
          sent.some((m) => m.type === 'reminder-cancel' && m.id === rest.REST_ALERT_ID),
        `The iPhone app is given the rest alert when the rest starts, and it is cancelled when the rest is skipped (${JSON.stringify(set)})`
      );
      sent.length = 0;
      rest.scheduleNativeRestAlert(Date.now() - 1000, {});
      assert(sent.length === 0, 'A rest already over is never scheduled');

      triggerHaptic('light');
      assert(sent.some((m) => m.type === 'haptic'), 'The iPhone app vibrates through its own bridge (web pages cannot on iPhone)');
      assert(!isNativeScaleAvailable(), 'The iPhone app never offers the Bluetooth scale it cannot read');
      assert(!canSeeNutrition({} as any, undefined), 'Nutrition is never in the iPhone app');

      const help = answerAppHelp('connections', 'does it work with apple watch?', {} as any);
      assert(/Apple Health/.test(help) && !/Android|Health Connect|Play Store/.test(help), `The iPhone coach names Apple Health and no other phone (${help})`);

      const empty = { source: 'apple_health_bridge', biometrics: [], activities: [], biometricDaysCount: 0, sessionsCount: 0 } as any;
      assert(
        !hasHealthReadings(empty) && hasHealthReadings({ ...empty, biometricDaysCount: 1 }) && !/connected/i.test(formatOnboardingHealthSummary(empty, 'kg')),
        'Apple Health that returns nothing is never said to be connected'
      );
    } finally {
      if (hadWindow) g.window = savedWindow;
      else delete g.window;
      attachIosHealthHandler(null);
    }
  }

  // iOS runs the service worker (opening without a connection) only when both halves are set.
  const iosWebViewSrc = read('ios/Treise/WebViewController.swift');
  const iosPlist = read('ios/Treise/Info.plist');
  const boundDomains = iosPlist.slice(iosPlist.indexOf('WKAppBoundDomains'));
  assert(
    iosWebViewSrc.includes('limitsNavigationsToAppBoundDomains') && boundDomains.includes('treise.vercel.app') && boundDomains.includes('whoop.com'),
    'The iPhone app opens without a connection and the page keeps its Apple Health connection (with WKAppBoundDomains in Info.plist, iOS hides message handlers unless the web view is limited to them), and Whoop sign-in is still one of its allowed sites'
  );

  const swiftBridgeSrc = read('ios/Treise/HealthKitBridge.swift');
  const watchModalSrc = read('src/components/program/WatchSyncModal.tsx');
  const activityModalSrc = read('src/components/activity/ActivityConnectionsModal.tsx');
  const privacySrc = read('public/privacy.html');
  const termsSrc = read('public/terms.html');
  const termsMirrorSrc = read('public/terms/index.html');
  assert(
    swiftBridgeSrc.includes('static let handlerName = "treiseHealth"') &&
      swiftBridgeSrc.includes('toShare: nil') &&
      watchModalSrc.includes('importFromAppleHealthXml') &&
      watchModalSrc.includes('Apple Health') &&
      activityModalSrc.includes('Apple Health') &&
      privacySrc.includes('Apple Health / HealthKit (iOS app)') &&
      termsSrc === termsMirrorSrc &&
      !termsSrc.includes('from the Program tab'),
    'Native Swift HealthKitBridge (read-only), WatchSyncModal, ActivityConnectionsModal, privacy.html, and terms.html all support iOS Apple Health cleanly'
  );
}
