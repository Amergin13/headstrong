/**
 * Suite 79: Cross-Surface AI Content Guidelines Audit
 *
 * Ensures every AI-generated and AI-fallback content surface in Treise strictly adheres to
 * the Content Strategy (`src/engine/contentStrategy.ts`) and Voice/Personalisation guidelines
 * (`src/services/coachPersonalization.ts`):
 * 1. Exercise 2-line briefs (swapped first-session, swapped with history, bodyweight, timed,
 *    Amber Shield, and gym re-entry) clearly explain what is replaced and how target-muscle
 *    growth and saved progression stay intact — never opaque idioms like "standing in for"
 *    or "covering <exercise>".
 * 2. Runtime validators across all 5 AI surfaces (Exercise Brief, Workout Finish, Progress
 *    Goals, Body Composition, and AI Coach Chat) reject vague swap idioms,
 *    internal engineering jargon, drifted terminology, surveillance phrasing, and third-person
 *    brand references — and feed actionable retry reasons back to the model.
 * 3. Every deterministic fallback across all 5 non-chat summary surfaces + Continuity Engine
 *    copy passes both `runReadAloudQaGate` and `checkSummaryVoiceGuidelines` with 0 violations.
 * 4. System prompts & serialized context envelopes never leak internal "temporary overlay" or
 *    "(covering ...)" phrasing into model inputs.
 */
import {
  buildExerciseBriefContractPrompt,
  EXERCISE_BRIEF_BLUEPRINT,
  runReadAloudQaGate,
  runRotContentAudit,
  plainLanguageRewrite,
} from '../contentStrategy';
import {
  buildContinuityCopy,
  buildSwapWhyThisWorksForExercise,
} from '../continuityEngine';
import { buildAthleteKnowledgeGraph } from '../knowledgeGraph';
import { buildPlanOverview, generate6WeekMuscleBuildingWorkout } from '../muscleBuildingProgram';
import { BiometricLog, ContinuityRationaleKind, ExerciseSession, UserProfile, WorkoutSession } from '../types';
import { NEW_USER_PROFILE, SEED_EXERCISES } from '../../services/seedData';
import {
  buildExerciseInsight,
  buildGoalDrivenLine1,
  buildGoalDrivenLine2,
  buildSwappedExerciseCopy,
  FIRST_TIME_LINE1,
  setIntent,
  setIntentPhrase,
} from '../../services/exerciseInsight';
import { EXERCISE_BRIEF_LINE_MAX_CHARS } from '../contentStrategy';
import {
  acceptExerciseNote,
  buildExerciseNoteFacts,
  checkExerciseNote,
  EXERCISE_NOTE_SYSTEM_PROMPT,
  generateExerciseNote,
} from '../../services/exerciseCoachNote';
import { buildWorkoutFinish, checkWorkoutSummary } from '../../services/workoutFinish';
import {
  buildGoalCardSummaries,
  buildGoalRings,
  buildGoalsSummary,
  buildPersonalBests,
  buildStrengthSummary,
  checkGoalsSummary,
  generateGoalsSummary,
  STRENGTH_SUMMARY_SYSTEM_PROMPT,
} from '../../services/progressOverview';
import { buildMovementStandards } from '../../services/movementStandards';
import { buildCompositionOverview, checkCompositionInsight } from '../../services/compositionOverview';
import { checkSummaryVoiceGuidelines } from '../../services/coachPersonalization';
import { buildCoachSystemPrompt, processAssistantMessage } from '../../services/aiAssistantService';
import { buildContextEnvelope, serializeContextEnvelopeForPrompt } from '../../services/coachContextEnvelope';
import { buildCoachOpening, CoachPlace } from '../../services/coachContext';
import { answerWeeklySchedule } from '../../services/coachAnswers';
import { buildAthleteGoals, CHOSEN_GOAL_ID, WEEKLY_GOAL_ID } from '../../services/athleteGoals';

type AssertFn = (condition: boolean, message: string) => void;

export async function runAiContentGuidelinesAuditSuite(assert: AssertFn): Promise<void> {
  console.log('\n[79. Cross-Surface AI Content Guidelines Audit]');

  const fmtKg = (kg: number) => `${Math.round(kg * 10) / 10} kg`;
  const now = Date.parse('2026-11-22T10:00:00Z');
  const profile: UserProfile = {
    ...NEW_USER_PROFILE,
    name: 'Alex',
    weightUnit: 'kg',
    gender: 'male',
    goalPhase: 'Lean Bulk',
    activeLocation: 'home',
    activeEnvironmentOverlay: {
      overlayId: 'ov-home-79',
      activeProfileType: 'HOTEL_DUMBBELLS',
      label: 'Hotel Dumbbells (≤30 kg)',
      availableEquipment: ['DUMBBELLS', 'BENCH'],
      maxDumbbellKg: 30,
      scope: 'TODAY_ONLY',
      createdAtEpochMs: now - 3600_000,
      expiresAtEpochMs: now + 12 * 3600_000,
    },
  };

  // Seed 2 historical workouts so both first-ever and experienced swapped lifts are exercised
  const prevDbBenchWorkout: WorkoutSession = {
    id: 'w79-db-1',
    date: '2026-11-12',
    completedAt: '2026-11-12T10:45:00Z',
    name: 'Upper Body A',
    splitDay: 'Upper',
    location: 'home',
    readinessState: 'Normal',
    readinessZScore: 0,
    completed: true,
    durationMinutes: 42,
    exercises: [
      {
        id: 'w79-db-ex-1',
        exerciseId: 'ex-flat-db-press',
        name: 'Flat Dumbbell Press',
        pillar: 'Horizontal Push',
        equipment: 'dumbbell',
        minReps: 8,
        maxReps: 12,
        sets: [
          { id: 's1', setNumber: 1, targetWeightKg: 24, targetReps: 10, targetRir: 2, actualWeightKg: 24, actualReps: 10, actualRir: 2, isWarmup: false, completed: true },
          { id: 's2', setNumber: 2, targetWeightKg: 24, targetReps: 10, targetRir: 2, actualWeightKg: 24, actualReps: 10, actualRir: 2, isWarmup: false, completed: true },
        ],
      },
    ],
  };
  const prevDbBenchWorkout2: WorkoutSession = {
    ...prevDbBenchWorkout,
    id: 'w79-db-2',
    date: '2026-11-17',
    completedAt: '2026-11-17T10:45:00Z',
    exercises: [
      {
        ...prevDbBenchWorkout.exercises[0],
        id: 'w79-db-ex-2',
        sets: [
          { id: 's3', setNumber: 1, targetWeightKg: 26, targetReps: 10, targetRir: 2, actualWeightKg: 26, actualReps: 10, actualRir: 2, isWarmup: false, completed: true },
          { id: 's4', setNumber: 2, targetWeightKg: 26, targetReps: 10, targetRir: 2, actualWeightKg: 26, actualReps: 10, actualRir: 2, isWarmup: false, completed: true },
        ],
      },
    ],
  };
  const workouts = [prevDbBenchWorkout, prevDbBenchWorkout2];
  const biometrics: BiometricLog[] = [
    { date: '2026-08-10', bodyweightKg: 80.2, bodyFatPct: 18.4, fatFreeMassKg: 65.4, hrvRmssd: 64, restingHr: 54, sleepHours: 7.4, steps: 8200, activeZoneMinutes: 25 },
    { date: '2026-11-21', bodyweightKg: 81.4, bodyFatPct: 16.0, fatFreeMassKg: 68.4, hrvRmssd: 68, restingHr: 52, sleepHours: 7.8, steps: 9100, activeZoneMinutes: 30 },
  ];
  const kg = buildAthleteKnowledgeGraph(workouts, biometrics, SEED_EXERCISES, profile, {}, []);

  // -------------------------------------------------------------------------
  // 1. Swapped & Re-Entry Exercise 2-Line Briefs (the exact user examples)
  // -------------------------------------------------------------------------
  const swappedFacePullFirst: ExerciseSession = {
    id: 'ex79-facepull-sub',
    exerciseId: 'ex-rear-delt-fly',
    name: 'Dumbbell Rear Delt Fly',
    pillar: 'Horizontal Pull',
    equipment: 'dumbbell',
    isIsolation: true,
    anchorExerciseId: 'ex-face-pull',
    anchorExerciseName: 'Cable Face Pull',
    continuityRationaleKind: 'ANCHOR_PRIOR',
    minReps: 12,
    maxReps: 15,
    sets: [{ id: 'fp1', setNumber: 1, targetWeightKg: 8, targetReps: 12, targetRir: 2, isWarmup: false, completed: false }],
  };
  const swappedBenchExperienced: ExerciseSession = {
    id: 'ex79-bench-sub',
    exerciseId: 'ex-flat-db-press',
    name: 'Flat Dumbbell Press',
    pillar: 'Horizontal Push',
    equipment: 'dumbbell',
    anchorExerciseId: 'ex-bench-press',
    anchorExerciseName: 'Barbell Bench Press',
    continuityRationaleKind: 'ANCHOR_PRIOR',
    minReps: 8,
    maxReps: 12,
    sets: [{ id: 'bp1', setNumber: 1, targetWeightKg: 26, targetReps: 11, targetRir: 2, isWarmup: false, completed: false }],
  };
  const swappedBwFirst: ExerciseSession = {
    id: 'ex79-bw-sub',
    exerciseId: 'ex-pushup',
    name: 'Push-Ups',
    pillar: 'Horizontal Push',
    equipment: 'bodyweight',
    anchorExerciseId: 'ex-bench-press',
    anchorExerciseName: 'Barbell Bench Press',
    continuityRationaleKind: 'BODYWEIGHT',
    setupLabel: 'Feet elevated (~74% BW)',
    minReps: 12,
    maxReps: 20,
    sets: [{ id: 'pu1', setNumber: 1, targetWeightKg: 0, targetReps: 15, targetRir: 1, isWarmup: false, completed: false }],
  };
  const swappedEffortOnlyFirst: ExerciseSession = {
    id: 'ex79-machine-sub',
    exerciseId: 'ex-machine-chest-press',
    name: 'Machine Chest Press',
    pillar: 'Horizontal Push',
    equipment: 'machine',
    anchorExerciseId: 'ex-bench-press',
    anchorExerciseName: 'Barbell Bench Press',
    continuityRationaleKind: 'EFFORT_ONLY',
    minReps: 8,
    maxReps: 12,
    sets: [{ id: 'mc1', setNumber: 1, targetWeightKg: 0, targetReps: 10, targetRir: 2, calibrationSource: 'EFFORT_ONLY', isWarmup: false, completed: false }],
  };
  const swappedTimedFirst: ExerciseSession = {
    id: 'ex79-timed-sub',
    exerciseId: 'ex-plank',
    name: 'Forearm Plank',
    pillar: 'Squat',
    equipment: 'bodyweight',
    repTargetType: 'duration',
    durationSeconds: 45,
    anchorExerciseId: 'ex-decline-gymball-plank',
    anchorExerciseName: 'Decline Gym Ball Plank',
    minReps: 1,
    maxReps: 1,
    sets: [{ id: 'pl1', setNumber: 1, targetWeightKg: 0, targetReps: 0, targetDurationSeconds: 45, targetRir: 2, isWarmup: false, completed: false }],
  };
  const reentryBench: ExerciseSession = {
    id: 'ex79-reentry',
    exerciseId: 'ex-flat-db-press',
    name: 'Flat Dumbbell Press',
    pillar: 'Horizontal Push',
    equipment: 'dumbbell',
    isBridgeReentry: true,
    minReps: 8,
    maxReps: 12,
    sets: [{ id: 're1', setNumber: 1, targetWeightKg: 26, targetReps: 10, targetRir: 2, isWarmup: false, completed: false }],
  };

  const cases: { ex: ExerciseSession; muscle: string; readiness: 'Normal' | 'Amber Shield'; label: string }[] = [
    { ex: swappedFacePullFirst, muscle: 'Rear shoulders', readiness: 'Normal', label: 'Swapped Face Pull first-ever (Normal)' },
    { ex: swappedFacePullFirst, muscle: 'Rear shoulders', readiness: 'Amber Shield', label: 'Swapped Face Pull first-ever (Amber Shield)' },
    { ex: swappedBenchExperienced, muscle: 'Chest', readiness: 'Normal', label: 'Swapped Bench w/ history (Normal)' },
    { ex: swappedBenchExperienced, muscle: 'Chest', readiness: 'Amber Shield', label: 'Swapped Bench w/ history (Amber Shield)' },
    { ex: swappedBwFirst, muscle: 'Chest', readiness: 'Normal', label: 'Swapped Bodyweight w/ setup first-ever (Normal)' },
    { ex: swappedEffortOnlyFirst, muscle: 'Chest', readiness: 'Normal', label: 'Swapped Effort-Only Machine first-ever (Normal)' },
    { ex: swappedTimedFirst, muscle: 'Core', readiness: 'Normal', label: 'Swapped Timed hold first-ever (Normal)' },
    { ex: reentryBench, muscle: 'Chest', readiness: 'Normal', label: 'Gym re-entry after away block (Normal)' },
    { ex: reentryBench, muscle: 'Chest', readiness: 'Amber Shield', label: 'Gym re-entry after away block (Amber Shield)' },
  ];

  const rotPayloads: { exerciseName: string; summary: string }[] = [];
  for (const c of cases) {
    const insight = buildExerciseInsight(c.ex, workouts, c.readiness, 81.4, 12, fmtKg, biometrics, c.muscle);
    const noteFacts = buildExerciseNoteFacts({
      exercise: c.ex,
      insight,
      workouts,
      readinessState: c.readiness,
      knowledgeGraph: kg,
      muscleLabel: c.muscle,
      formatWeight: fmtKg,
    });
    const qa = runReadAloudQaGate(noteFacts.fallback);
    const voice = checkSummaryVoiceGuidelines(noteFacts.fallback);
    const noteCheck = checkExerciseNote(noteFacts.fallback, noteFacts);
    assert(
      qa.passed &&
        voice === null &&
        noteCheck.problem === undefined &&
        insight.summary === noteFacts.fallback &&
        !/standing in for|covering /i.test(noteFacts.fallback) &&
        !/standing in for|today covers/i.test(noteFacts.facts.join(' ')),
      `${c.label} passes QA/voice/note checks with single-source clarity ("${noteFacts.fallback.replace(/\n/g, ' / ')}")`
    );
    rotPayloads.push({ exerciseName: c.ex.name, summary: noteFacts.fallback });
  }

  // Explicitly verify user's concrete examples & changing session contexts live inside the 2-line summary
  const facePullInsight = buildExerciseInsight(swappedFacePullFirst, workouts, 'Normal', 81.4, 12, fmtKg, biometrics, 'Rear shoulders', 'Lean Bulk');
  const benchSubInsight = buildExerciseInsight(swappedBenchExperienced, workouts, 'Normal', 81.4, 12, fmtKg, biometrics, 'Chest', 'Lean Bulk');
  const bwSetupInsight = buildExerciseInsight(swappedBwFirst, workouts, 'Normal', 81.4, 12, fmtKg, biometrics, 'Chest', 'Lean Bulk');
  const effortOnlyInsight = buildExerciseInsight(swappedEffortOnlyFirst, workouts, 'Normal', 81.4, 12, fmtKg, biometrics, 'Chest', 'Lean Bulk');
  const reentryInsight = buildExerciseInsight(reentryBench, workouts, 'Normal', 81.4, 12, fmtKg, biometrics, 'Chest', 'Lean Bulk');
  assert(
    facePullInsight.lines[0].includes('Replaces Cable Face Pull') &&
      facePullInsight.lines[0].includes('estimated weight') &&
      facePullInsight.lines[1].includes('adjust after your first set') &&
      benchSubInsight.lines[0].startsWith('Estimated max: ') && benchSubInsight.lines[0].includes('(up ') &&
      benchSubInsight.lines[1].includes('Replaces Barbell Bench Press') &&
      benchSubInsight.lines[1].includes('chest') &&
      bwSetupInsight.lines[0].includes('feet elevated') &&
      bwSetupInsight.lines[1].startsWith('Do 12–20 reps') &&
      !bwSetupInsight.summary.includes('%') &&
      effortOnlyInsight.lines[0].includes('moderate weight') &&
      reentryInsight.lines[1].includes('last gym weight'),
    `Swapped exercise, leverage setup, calibration, and gym re-entry contexts live cleanly inside the codified 2-line summary rather than varying table headers (${[facePullInsight, benchSubInsight, bwSetupInsight, effortOnlyInsight, reentryInsight].map((i) => i.summary.replace(/\n/g, ' / ')).join(' | ')})`
  );

  // -------------------------------------------------------------------------
  // 1b. Codified EXERCISE_BRIEF_BLUEPRINT End-to-End Scenarios
  //     (Line 1 = Overall Progress Against Goals; Line 2 = Today's Session Action from the set table)
  // -------------------------------------------------------------------------
  assert(
    EXERCISE_BRIEF_BLUEPRINT.line1.role === 'Overall Progress Against Goals' &&
      EXERCISE_BRIEF_BLUEPRINT.line2.role === 'Today’s Session Action' &&
      EXERCISE_NOTE_SYSTEM_PROMPT.startsWith(buildExerciseBriefContractPrompt()),
    'EXERCISE_BRIEF_BLUEPRINT is codified in contentStrategy.ts and drives EXERCISE_NOTE_SYSTEM_PROMPT directly'
  );

  // Build Barbell Bench history climbing by ~+19 kg E1RM (75 kg x 6 @ 2 RIR -> 90 kg x 6 @ 2 RIR)
  const benchHist1: WorkoutSession = {
    ...prevDbBenchWorkout,
    id: 'w79-bb-1',
    date: '2026-11-01',
    completedAt: '2026-11-01T10:00:00Z',
    exercises: [
      {
        id: 'bb-ex-1',
        exerciseId: 'ex-bench-press',
        name: 'Barbell Bench Press',
        pillar: 'Horizontal Push',
        equipment: 'barbell',
        minReps: 8,
        maxReps: 12,
        sets: [
          { id: 'bb1', setNumber: 1, targetWeightKg: 75, targetReps: 6, targetRir: 2, actualWeightKg: 75, actualReps: 6, actualRir: 2, isWarmup: false, completed: true },
        ],
      },
    ],
  };
  const benchHist2: WorkoutSession = {
    ...prevDbBenchWorkout,
    id: 'w79-bb-2',
    date: '2026-11-18',
    completedAt: '2026-11-18T10:00:00Z',
    exercises: [
      {
        id: 'bb-ex-2',
        exerciseId: 'ex-bench-press',
        name: 'Barbell Bench Press',
        pillar: 'Horizontal Push',
        equipment: 'barbell',
        minReps: 8,
        maxReps: 12,
        sets: [
          { id: 'bb2', setNumber: 1, targetWeightKg: 90, targetReps: 6, targetRir: 2, actualWeightKg: 90, actualReps: 6, actualRir: 2, isWarmup: false, completed: true },
        ],
      },
    ],
  };
  const benchHistory79 = [benchHist1, benchHist2];

  // Scenario A: Keeping same weight for 8–12 reps -> stimulates muscle growth
  const todaySameWtBench: ExerciseSession = {
    ...benchHist2.exercises[0],
    id: 'bb-today-same',
    minReps: 8,
    maxReps: 12,
    sets: [{ id: 't1', setNumber: 1, targetWeightKg: 90, targetReps: 6, targetRir: 2, isWarmup: false, completed: false }],
  };
  const sameWtBulk = buildExerciseInsight(todaySameWtBench, benchHistory79, 'Normal', 81.4, 12, fmtKg, biometrics, 'Chest', 'Lean Bulk');
  const sameWtCut = buildExerciseInsight(todaySameWtBench, benchHistory79, 'Normal', 81.4, 12, fmtKg, biometrics, 'Chest', 'Cut / Recomp');
  const sameWtRecomp = buildExerciseInsight(todaySameWtBench, benchHistory79, 'Normal', 81.4, 12, fmtKg, biometrics, 'Chest', 'Maingain');
  const sameWtFacts = buildExerciseNoteFacts({
    exercise: todaySameWtBench,
    insight: sameWtBulk,
    workouts: benchHistory79,
    readinessState: 'Normal',
    knowledgeGraph: kg,
    muscleLabel: 'Chest',
    goalPhase: 'Lean Bulk',
    formatWeight: fmtKg,
  });
  assert(
    sameWtBulk.lines[0] === 'Estimated max: 114 kg (up 19 kg over 2 sessions).' &&
      // Today's numbers from the set table, the same on every goal (H1-19); the card already names the muscle.
      sameWtBulk.lines[1] === 'Keep 90 kg for 6 reps with 2 in the tank (8–12 reps).' &&
      sameWtCut.lines[1] === sameWtBulk.lines[1] &&
      sameWtRecomp.lines[1] === sameWtBulk.lines[1] &&
      sameWtBulk.summary === sameWtFacts.fallback &&
      checkExerciseNote(sameWtFacts.fallback, sameWtFacts).problem === undefined &&
      runRotContentAudit([{ exerciseName: todaySameWtBench.name, summary: sameWtBulk.summary }]).passed,
    `Codified Scenario A (same weight for 8–12 reps across Bulk/Cut/Recomp) passes end-to-end ("${sameWtBulk.summary.replace(/\n/g, ' / ')}")`
  );

  // Every set says what it is for, matched to the goal: grow (Build Muscle), keep muscle while losing
  // fat (Get Lean) or get stronger (Stay Lean, and heavy sets of 6 or fewer reps on Build Muscle).
  assert(
    setIntent('Lean Bulk', 12) === 'grow' &&
      setIntent('Lean Bulk', 6) === 'strength' &&
      setIntent('Cut / Recomp', 5) === 'keep' &&
      setIntent('Maingain', 12) === 'strength' &&
      ['Chest', 'Side shoulders', 'Hamstrings', 'Back'].every((m) =>
        (['grow', 'keep', 'strength'] as const).every((i) => {
          const phrase = setIntentPhrase(i, m.toLowerCase());
          return /^to (grow your|keep muscle on your|build strength in your) [a-z ]+( while you get lean)?$/.test(phrase) && !/\b\w+s muscle\b/.test(phrase);
        })
      ),
    'Each set states one intent matched to the goal: grow, keep muscle while losing fat, or build strength'
  );

  // Scenario B: Increasing weight with fewer reps (5–8 strength range) -> builds overall strength
  const todayStrengthBench: ExerciseSession = {
    ...benchHist2.exercises[0],
    id: 'bb-today-strength',
    minReps: 5,
    maxReps: 8,
    sets: [{ id: 't2', setNumber: 1, targetWeightKg: 92.5, targetReps: 5, targetRir: 2, isWarmup: false, completed: false }],
  };
  const strengthInsight = buildExerciseInsight(todayStrengthBench, benchHistory79, 'Normal', 81.4, 12, fmtKg, biometrics, 'Chest', 'Lean Bulk');
  const strengthFacts = buildExerciseNoteFacts({
    exercise: todayStrengthBench,
    insight: strengthInsight,
    workouts: benchHistory79,
    readinessState: 'Normal',
    knowledgeGraph: kg,
    muscleLabel: 'Chest',
    goalPhase: 'Lean Bulk',
    formatWeight: fmtKg,
  });
  assert(
    strengthInsight.lines[1] === 'Step up to 92.5 kg for 5 reps with 2 in the tank (5–8 reps).' &&
      strengthInsight.summary === strengthFacts.fallback &&
      checkExerciseNote(strengthFacts.fallback, strengthFacts).problem === undefined,
    `Codified Scenario B (a heavier weight from the set table) passes end-to-end ("${strengthInsight.lines[1]}")`
  );

  // Scenario C: One-off swap backed by real logged Barbell Bench Press progression -> Flat DB Press (no own DB history)
  const oneOffSwapDb: ExerciseSession = {
    id: 'ex79-oneoff-db',
    exerciseId: 'ex-incline-db-press',
    name: 'Incline Dumbbell Press',
    pillar: 'Horizontal Push',
    equipment: 'dumbbell',
    anchorExerciseId: 'ex-bench-press',
    anchorExerciseName: 'Barbell Bench Press',
    continuityRationaleKind: 'ANCHOR_PRIOR',
    minReps: 8,
    maxReps: 12,
    sets: [{ id: 'od1', setNumber: 1, targetWeightKg: 28, targetReps: 10, targetRir: 2, isWeightEstimated: true, calibrationSource: 'ANCHOR_PRIOR', isWarmup: false, completed: false }],
  };
  const oneOffInsight = buildExerciseInsight(oneOffSwapDb, benchHistory79, 'Normal', 81.4, 12, fmtKg, biometrics, 'Chest', 'Lean Bulk');
  const oneOffFacts = buildExerciseNoteFacts({
    exercise: oneOffSwapDb,
    insight: oneOffInsight,
    workouts: benchHistory79,
    readinessState: 'Normal',
    knowledgeGraph: kg,
    muscleLabel: 'Chest',
    goalPhase: 'Lean Bulk',
    formatWeight: fmtKg,
  });
  assert(
    // The full line is 83 characters, past two lines on a phone, so the compact form keeps the progress.
    oneOffInsight.lines[0] === 'Replaces Barbell Bench Press (estimated max up 19 kg to 114 kg).' &&
      oneOffInsight.lines[1] === 'Start at the estimated weight (8–12 reps) and adjust after your first set.' &&
      oneOffInsight.summary === oneOffFacts.fallback &&
      checkExerciseNote(oneOffFacts.fallback, oneOffFacts).problem === undefined &&
      runRotContentAudit([{ exerciseName: oneOffSwapDb.name, summary: oneOffInsight.summary }]).passed,
    `Codified Scenario C (one-off swap anchored to real push strength progression) passes end-to-end ("${oneOffInsight.summary.replace(/\n/g, ' / ')}")`
  );

  // Bare KPI label dump ("Estimated max: 114 kg (+19 kg over 2 sessions).") is rejected on live AI rewrites
  const bareKpiReject = checkExerciseNote(
    'Estimated max: 114 kg (+19 kg over 2 sessions).\nSame weight as last time (8–12 reps) to grow your chest.',
    sameWtFacts
  );
  assert(
    Boolean(bareKpiReject.problem) && /bare KPI label/i.test(bareKpiReject.problem!),
    'checkExerciseNote rejects bare KPI label dumps in Line 1 in favor of plain-English goal-progress sentences'
  );

  const rotAudit = runRotContentAudit(rotPayloads);
  assert(
    rotAudit.passed,
    `All swapped and re-entry 2-line exercise briefs pass ROT Content Audit (R=${rotAudit.redundant.length}, O=${rotAudit.outdated.length}, T=${rotAudit.trivial.length})`
  );

  // -------------------------------------------------------------------------
  // 2. Runtime Validators Reject Vague Swap Idioms & Jargon Across ALL 6 AI Surfaces
  // -------------------------------------------------------------------------
  const badOutputs = [
    'Standing in for Cable Face Pull—first session sets your starting point.',
    'Covering Barbell Bench Press across 8–12 reps keeps mechanical tension moving.',
    'Switch to Travel mode for bodyweight workouts.',
    'Your knowledge graph and temporary overlay are active.',
    'Matching your pre-travel anchor-lift strength today.',
  ];
  assert(
    badOutputs.every((s) => !runReadAloudQaGate(s).passed),
    'runReadAloudQaGate rejects vague swap idioms ("standing in for", "covering <lift>") and internal jargon across all surfaces'
  );

  const benchSubFacts = buildExerciseNoteFacts({
    exercise: swappedBenchExperienced,
    insight: benchSubInsight,
    workouts,
    readinessState: 'Normal',
    knowledgeGraph: kg,
    muscleLabel: 'Chest',
    formatWeight: fmtKg,
  });
  const badModelCovering = `${benchSubFacts.lines[0]}\nCovering Barbell Bench Press for 8–12 reps keeps tension moving.`;
  const badModelStandingIn = `Standing in for Cable Face Pull—first session sets your starting point.\nTrains your rear shoulders for 12–15 reps; your progression stays intact.`;
  const facePullFacts = buildExerciseNoteFacts({
    exercise: swappedFacePullFirst,
    insight: facePullInsight,
    workouts,
    readinessState: 'Normal',
    knowledgeGraph: kg,
    muscleLabel: 'Rear shoulders',
    formatWeight: fmtKg,
  });

  const coverReject = checkExerciseNote(badModelCovering, benchSubFacts);
  const standReject = checkExerciseNote(badModelStandingIn, facePullFacts);
  assert(
    Boolean(coverReject.problem) &&
      /covering/i.test(coverReject.problem!) &&
      Boolean(standReject.problem) &&
      /standing in for/i.test(standReject.problem!),
    'checkExerciseNote rejects opaque "covering" and "standing in for" model outputs with actionable retry reasons'
  );

  // Live retry loop: attempt 1 emits bad "Covering ..." phrasing -> retry receives exact reason -> attempt 2 accepted
  let retryPromptSeen = '';
  let attemptCount = 0;
  const mockRetryModel = async (_sys: string, userPrompt: string): Promise<string | null> => {
    attemptCount += 1;
    if (attemptCount === 1) return badModelCovering;
    retryPromptSeen = userPrompt;
    return benchSubFacts.fallback;
  };
  const retriedNote = await generateExerciseNote(benchSubFacts, mockRetryModel as never, 2);
  assert(
    attemptCount === 2 &&
      /covering/i.test(retryPromptSeen) &&
      retriedNote === benchSubFacts.fallback &&
      acceptExerciseNote(retriedNote, benchSubFacts) === benchSubFacts.fallback,
    'generateExerciseNote retries once with explicit swap-clarity feedback and accepts compliant output'
  );

  // Check the remaining non-chat summary validators reject internal jargon & vague swap phrasing too
  const genericFacts = {
    key: 'test-79',
    fallback: 'Estimated max is 100 kg across 3 sessions. Next is Upper Body A.',
    facts: ['Estimated max is 100 kg across 3 sessions. Next is Upper Body A.'],
  };
  assert(
    checkWorkoutSummary('Flat Dumbbell Press was covering Barbell Bench Press at 100 kg across 3 sessions.', genericFacts).problem !== undefined &&
      checkGoalsSummary('Your anchor-lift strength reached 100 kg across 3 sessions; keep repeating Upper Body A.', genericFacts).problem !== undefined &&
      checkCompositionInsight('Weight and anchor-lift strength held steady at 100 kg across 3 sessions.\nTrack fasted morning weigh-ins.', genericFacts).problem !== undefined,
    'Workout Finish, Progress Goals, and Body Composition validators all enforce the hardened voice/jargon gate'
  );

  // -------------------------------------------------------------------------
  // 3. Continuity Copy & Swap Explanations Pass QA & Voice Gates
  // -------------------------------------------------------------------------
  const kinds: ContinuityRationaleKind[] = [
    'ANCHOR_PRIOR',
    'BODYWEIGHT',
    'EFFORT_ONLY',
    'COARSE_JUMP_EXPANDED',
    'HOME_GYM_REENTRY',
  ];
  for (const kind of kinds) {
    const block = buildContinuityCopy(kind, {
      anchorName: 'Barbell Bench Press',
      anchorWeightKg: 80,
      primaryMuscle: 'Chest',
      maxDumbbellKg: 30,
      coarseJumpPct: 16,
      unit: 'kg',
    });
    const allLines = [block.tier1, ...block.tier2Bullets];
    for (const line of allLines) {
      const qa = runReadAloudQaGate(line);
      const voice = checkSummaryVoiceGuidelines(line);
      assert(
        qa.passed && voice === null && !/\bpre-travel\b|\btravel break\b|\blets Treise\b|^Welcome back/i.test(line),
        `Continuity copy (${kind}) obeys QA & voice guidelines: "${line}"`
      );
    }
  }
  // Model replies: jargon with a clean plain word is swapped, then the reply is checked as usual.
  const plainRewrite = plainLanguageRewrite('Hypertrophy is driven by mechanical tension. A slow eccentric at 2 RIR helps your E1RM.');
  assert(
    plainRewrite === 'Muscle growth is driven by tension. A slow lowering at 2 reps in the tank helps your estimated max.' &&
      runReadAloudQaGate(plainRewrite).passed &&
      !runReadAloudQaGate(plainLanguageRewrite('The stimulus matters.')).passed,
    `plainLanguageRewrite swaps glossary jargon for its plain word and leaves terms with no clean swap to the gate ("${plainRewrite}")`
  );
  const swapWhyBench = buildSwapWhyThisWorksForExercise({
    exercise: swappedBenchExperienced,
    exerciseCatalog: SEED_EXERCISES,
    unit: 'kg',
  });
  assert(
    Boolean(swapWhyBench) &&
      swapWhyBench!.headline === 'Flat Dumbbell Press (replaces Barbell Bench Press)' &&
      runReadAloudQaGate(`${swapWhyBench!.headline}. ${swapWhyBench!.tier1} ${swapWhyBench!.whyBullets.join(' ')}`).passed,
    'buildSwapWhyThisWorksForExercise uses clear "(replaces ...)" framing and passes QA gate'
  );
  // A swap onto a lift the athlete has logged keeps their own weight; the copy must not call it an estimate.
  const swapWhyOwn = buildSwapWhyThisWorksForExercise({
    exercise: { ...swappedBenchExperienced, calibrationSource: 'OWN_HISTORY', continuityRationaleKind: undefined },
    exerciseCatalog: SEED_EXERCISES,
    unit: 'kg',
  });
  assert(
    Boolean(swapWhyOwn) && !/estimated/i.test(swapWhyOwn!.tier1) && /your last session/.test(swapWhyOwn!.tier1) && runReadAloudQaGate(swapWhyOwn!.tier1).passed,
    `A swap onto a lift with history says its weight is the athlete's own, not an estimate ("${swapWhyOwn?.tier1}")`
  );

  // -------------------------------------------------------------------------
  // 4. All 5 Non-Chat Deterministic Summary Fallbacks Pass QA + Voice Gates
  // -------------------------------------------------------------------------
  const planOverview = buildPlanOverview(workouts);
  const nextSession = generate6WeekMuscleBuildingWorkout(planOverview.nextWorkoutNumber, 81.4);
  const finish = buildWorkoutFinish({
    finished: prevDbBenchWorkout2,
    workouts: [prevDbBenchWorkout],
    profile,
    biometrics,
    exerciseCatalog: SEED_EXERCISES,
    bodyweightKg: 81.4,
    formatWeight: fmtKg,
    now,
  });
  const goals = buildAthleteGoals({ workouts, biometrics, profile, bodyweightKg: 81.4, now });
  const goalsSummary = buildGoalsSummary(goals, fmtKg);
  const goalRings = buildGoalRings(goals, fmtKg);
  const goalCards = buildGoalCardSummaries(goals, goalRings, fmtKg);
  const compOverview = buildCompositionOverview({
    biometrics,
    timeline: '1Y',
    goalPhase: 'Lean Bulk',
    formatWeight: fmtKg,
    formatPreciseWeight: fmtKg,
    today: '2026-11-22',
  });

  // Strength insight: the Strength card's two lines, on the governed summary pipeline.
  // The bench press sets the pressing standard; the dumbbell presses are listed beside it but don't count.
  const strengthLevels = buildMovementStandards({ workouts: [...workouts, benchHist1, benchHist2], biometrics, bodyweightKg: 81.4, gender: profile.gender }).levels;
  const strengthPbs = buildPersonalBests(workouts, 81.4, biometrics);
  const strengthSummary = buildStrengthSummary({ levels: strengthLevels, personalBests: strengthPbs, formatWeight: fmtKg, today: '2026-11-22' });
  const emptyStrength = buildStrengthSummary({ levels: [], personalBests: [], formatWeight: fmtKg, today: '2026-11-22' });
  const balancedStrength = buildStrengthSummary({
    levels: strengthLevels,
    personalBests: strengthPbs,
    balanceNote: 'Your pulling is behind your pressing.',
    formatWeight: fmtKg,
    today: '2026-11-22',
  });
  // A lift that has moved up since it was first logged is described by its levels, never a composite %.
  const firstLogged = strengthLevels.findIndex((l) => l.logged && l.tier);
  const movedLevels = strengthLevels.map((l, i) => (i === firstLogged ? { ...l, firstLevel: 'Novice I', firstLoggedOn: '2026-09-01' } : l));
  const movedStrength = buildStrengthSummary({ levels: movedLevels, personalBests: [], formatWeight: fmtKg, today: '2026-11-22' });
  let strengthPromptUsed = '';
  const strengthFromModel = await generateGoalsSummary(strengthSummary, async (system) => {
    strengthPromptUsed = system;
    return 'Your main lifts are up 37% since last spring. Keep adding weight to your bench press.';
  });
  assert(
    !strengthSummary.sparse &&
      strengthSummary.facts.length > 0 &&
      strengthSummary.fallback.split('\n').length === 2 &&
      checkGoalsSummary(strengthSummary.fallback.replace('\n', ' '), strengthSummary).problem === undefined &&
      emptyStrength.sparse &&
      /Log a squat, deadlift/.test(emptyStrength.fallback) &&
      firstLogged >= 0 &&
      // A concrete start point, never the ambiguous "since you started".
      /^(1 of your \d+ main lifts|Your main lift) moved up a level since you first logged it on Sep 1(, 2026)?\./.test(movedStrength.fallback) &&
      !/since you started|when you started/.test(movedStrength.fallback + movedStrength.facts.join(' ')) &&
      checkGoalsSummary(movedStrength.fallback.replace('\n', ' '), movedStrength).problem === undefined &&
      movedStrength.facts.some((f) => /up from Novice I when first logged on Sep 1/.test(f)) &&
      !/%/.test(strengthSummary.fallback + movedStrength.fallback) &&
      balancedStrength.fallback.endsWith('Your pulling is behind your pressing.') &&
      strengthPromptUsed === STRENGTH_SUMMARY_SYSTEM_PROMPT &&
      strengthFromModel === null,
    `Strength insight: two fact-based lines (level changes and new bests, then the balance gap or the lift closest to its next level), no composite %, nothing asked of the model when empty, and model text with an invented figure is rejected ("${movedStrength.fallback.replace(/\n/g, ' / ')}")`
  );

  const allFallbacks: { name: string; text: string }[] = [
    { name: 'Strength Insight', text: strengthSummary.fallback },
    { name: 'Strength Insight (empty)', text: emptyStrength.fallback },
    ...(finish ? [{ name: 'Workout Finish', text: finish.fallback }] : []),
    { name: 'Goals Overview', text: goalsSummary.fallback },
    ...goalCards.map((c) => ({ name: `Goal Card (${c.goalId})`, text: c.fallback })),
    { name: 'Body Composition', text: compOverview.summary.fallback },
  ];
  for (const fb of allFallbacks) {
    const qa = runReadAloudQaGate(fb.text);
    const voice = checkSummaryVoiceGuidelines(fb.text);
    assert(
      qa.passed && voice === null,
      `${fb.name} deterministic fallback passes QA + voice gate ("${fb.text.replace(/\n/g, ' / ')}")`
    );
  }

  // -------------------------------------------------------------------------
  // 5. System Prompts, Context Envelopes & AI Coach Chat Alignment
  // -------------------------------------------------------------------------
  const activeWithSwaps: WorkoutSession = {
    ...nextSession,
    completed: false,
    exercises: [swappedBenchExperienced, swappedFacePullFirst],
  };
  const coachPrompt = buildCoachSystemPrompt({
    userMessage: 'Why am I doing Flat Dumbbell Press today?',
    profile,
    activeWorkout: activeWithSwaps,
    workouts,
    biometrics,
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: 81.4,
    readinessState: 'Normal',
  });
  const envelope = buildContextEnvelope({
    profile,
    activeWorkout: activeWithSwaps,
    workouts,
    biometrics,
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: 81.4,
    readinessState: 'Normal',
    knowledgeGraph: kg,
  });
  const serializedEnv = serializeContextEnvelopeForPrompt(envelope);
  assert(
    EXERCISE_NOTE_SYSTEM_PROMPT.includes('standing in for') &&
      EXERCISE_NOTE_SYSTEM_PROMPT.includes("overall progress against the athlete's goals") &&
      EXERCISE_NOTE_SYSTEM_PROMPT.includes('movement-pattern strength progression') &&
      coachPrompt.includes('standing in for') &&
      coachPrompt.includes('Gym, Home, Bodyweight / No equipment') &&
      !coachPrompt.includes('temporary overlay') &&
      !coachPrompt.includes('(covering ') &&
      !serializedEnv.includes('Active environment overlay:') &&
      !serializedEnv.includes('(covering '),
    'Coach & Exercise prompts enforce goal-progress + swap-clarity rules and never leak "temporary overlay" or "(covering ...)" into model inputs'
  );

  const scheduleReply = answerWeeklySchedule(profile, workouts, []);
  const briefingReply = await processAssistantMessage({
    userMessage: "Give me today's briefing",
    profile,
    activeWorkout: activeWithSwaps,
    workouts,
    biometrics,
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: 81.4,
    readinessState: 'Normal',
  });
  assert(
    runReadAloudQaGate(scheduleReply).passed &&
      !scheduleReply.includes('temporary overlay') &&
      runReadAloudQaGate(briefingReply.message.text).passed &&
      /replaces barbell bench press/i.test(briefingReply.message.text) &&
      !briefingReply.message.text.includes('covering Barbell Bench Press'),
    `AI Coach schedule answer and swapped session briefing pass Read-Aloud QA gate cleanly (${[...runReadAloudQaGate(scheduleReply).violations, ...runReadAloudQaGate(briefingReply.message.text).violations].join('; ')} | ${briefingReply.message.text.slice(0, 600).replace(/\n/g, ' / ')})`
  );

  // -------------------------------------------------------------------------
  // 6. AI Coach Chat Conversational Experience Audit:
  //    Warm Coach Greeting on Open, Contextual Next-Action Hooks & First-Person Coach Voice
  // -------------------------------------------------------------------------
  const fs79 = require('fs');
  const path79 = require('path');
  const allOpeningPlaces: Array<{ label: string; place: CoachPlace; readiness?: 'Normal' | 'Amber Shield'; workout?: WorkoutSession }> = [
    { label: 'Workout ready (Normal)', place: { tab: 'train' }, workout: { ...activeWithSwaps, recoveryOverride: true } },
    { label: 'Workout ready (Amber Shield)', place: { tab: 'train' }, readiness: 'Amber Shield', workout: { ...activeWithSwaps, recoveryOverride: true } },
    {
      label: 'Workout active (in-progress)',
      place: { tab: 'train' },
      workout: {
        ...activeWithSwaps,
        exercises: activeWithSwaps.exercises.map((ex, idx) =>
          idx === 0
            ? { ...ex, sets: ex.sets.map((s) => ({ ...s, completed: true, actualWeightKg: s.targetWeightKg, actualReps: s.targetReps })) }
            : ex
        ),
      },
    },
    { label: 'Workout exercise drill-in', place: { tab: 'train', exerciseId: 'ex-flat-db-press' }, workout: activeWithSwaps },
    { label: 'Program tab', place: { tab: 'program' } },
    { label: 'Progress overview', place: { tab: 'analytics' } },
    { label: 'Progress -> Standards', place: { tab: 'analytics', detail: 'standards' } },
    { label: 'Progress -> Composition', place: { tab: 'analytics', detail: 'composition' } },
    { label: 'Progress -> Measurements', place: { tab: 'analytics', detail: 'measurements' } },
    { label: 'Progress -> Weight', place: { tab: 'analytics', detail: 'weight' } },
    { label: 'Progress -> Steps', place: { tab: 'analytics', detail: 'steps' } },
    { label: 'Progress -> Whoop', place: { tab: 'analytics', detail: 'whoop' } },
    { label: 'Progress -> Recent', place: { tab: 'analytics', detail: 'recent' } },
    { label: 'Progress -> Bests', place: { tab: 'analytics', detail: 'bests' } },
    { label: 'Progress -> Lifetime', place: { tab: 'analytics', detail: 'lifetime' } },
    { label: 'Progress -> Widgets', place: { tab: 'analytics', detail: 'widgets' } },
    { label: 'Progress -> Goals settings', place: { tab: 'analytics', detail: 'goals' } },
    { label: 'Goal -> Weekly frequency', place: { tab: 'analytics', goalId: WEEKLY_GOAL_ID } },
    { label: 'Goal -> Chosen goal', place: { tab: 'analytics', goalId: CHOSEN_GOAL_ID } },
  ];

  for (const item of allOpeningPlaces) {
    const opening = buildCoachOpening({
      place: item.place,
      profile,
      activeWorkout: item.workout ?? activeWithSwaps,
      workouts,
      biometrics,
      exerciseCatalog: SEED_EXERCISES,
      readinessState: item.readiness ?? 'Normal',
      bodyweightEmaKg: 81.4,
      now,
    });
    const qa = runReadAloudQaGate(opening.line);
    // Leads with what matters now; the hooks under it are the next steps, so no filler greeting and no
    // question listing options the hooks don't match.
    const hasWarmGreeting = !/^(?:hey|hi|hello)\b/i.test(opening.line);
    const hasNextActionQuestion = !/\bwant (?:to|a)\b[^.]*\?$/i.test(opening.line.trim());
    const noThirdPersonOrSurveillance =
      !/\bTreise\s+(?:thinks|recommends|suggests|uses|tracks|compares|replaces|makes)\b/i.test(opening.line) &&
      !/\b(?:i\s+noticed|based\s+on\s+your\s+data|according\s+to\s+your\s+profile)\b/i.test(opening.line);
    assert(
      qa.passed &&
        hasWarmGreeting &&
        hasNextActionQuestion &&
        noThirdPersonOrSurveillance &&
        opening.hooks.length >= 2 &&
        opening.hooks.length <= 3,
      `Coach opening (${item.label}) leads with what matters (no filler greeting or option question) and surfaces ${opening.hooks.length} contextual hooks ("${opening.line}")`
    );
  }

  // Multi-turn conversational next-action hooks & first-person coach voice checks
  const chatTurnScenarios: Array<{
    label: string;
    userMessage: string;
    place?: CoachPlace;
    readiness?: 'Normal' | 'Amber Shield';
    expectReplyRegex: RegExp;
    expectHookRegex: RegExp;
  }> = [
    {
      label: 'Short on time in workout',
      userMessage: "I'm short on time today",
      place: { tab: 'train' },
      // This workout is about 15 minutes, so there is nothing to cut (the cut itself: conversations suite).
      expectReplyRegex: /takes about 15 minutes.*already short, so do it as planned/i,
      expectHookRegex: /drop 1 set|25-min express/i,
    },
    {
      label: 'Exercise weight / form question',
      userMessage: 'Why is my Flat Dumbbell Press weight set to this?',
      place: { tab: 'train', exerciseId: 'ex-flat-db-press' },
      expectReplyRegex: /Flat Dumbbell Press/i,
      expectHookRegex: /Log Set 1|How to do|Swap|Warm-up/i,
    },
    {
      label: 'Busy equipment / missing kit today',
      userMessage: "I don't have dumbbells today",
      place: { tab: 'train' },
      expectReplyRegex: /need a swap/i,
      expectHookRegex: /Swap /i,
    },
    {
      label: 'Should I train today on Amber Shield',
      userMessage: 'Should I train today?',
      place: { tab: 'train' },
      readiness: 'Amber Shield',
      expectReplyRegex: /recovery is low|2–3 reps in the tank/i,
      expectHookRegex: /Lift lighter today|Take a rest day|Make it shorter/i,
    },
    {
      label: 'Weekly muscle volume check',
      userMessage: 'Which muscles need more sets this week?',
      place: { tab: 'program' },
      expectReplyRegex: /planned sets in week \d|hard sets this week/i,
      expectHookRegex: /Rebalance my program|weakest lift/i,
    },
    {
      label: 'Body composition & recomp check',
      userMessage: 'Why is scale weight flat during body recomposition?',
      place: { tab: 'analytics', detail: 'composition' },
      expectReplyRegex: /I track a 7-day rolling average/i,
      expectHookRegex: /Log today's weight|Log waist|How much protein/i,
    },
    {
      label: 'Greeting / capabilities turn',
      userMessage: 'Hey',
      place: { tab: 'train' },
      expectReplyRegex: /Hey — I'm Treise, your strength coach/i,
      expectHookRegex: /What's today|Log \d|Am I ready to train/i,
    },
  ];

  for (const sc of chatTurnScenarios) {
    const res = await processAssistantMessage({
      userMessage: sc.userMessage,
      profile,
      activeWorkout: activeWithSwaps,
      workouts,
      biometrics,
      exerciseCatalog: SEED_EXERCISES,
      bodyweightEmaKg: 81.4,
      readinessState: sc.readiness ?? 'Normal',
      place: sc.place ?? { tab: 'train' },
    });
    const text = res.message.text;
    const hooks = res.message.suggestedActions ?? [];
    const hooksJoined = hooks.map((h) => `${h.label} (${h.prompt})`).join(' | ');
    const qa = runReadAloudQaGate(text);
    const noThirdPerson =
      !/\bTreise\s+(?:thinks|recommends|suggests|uses|tracks|compares|replaces|makes)\b/i.test(text);
    const noSurveillance =
      !/\b(?:i\s+noticed|based\s+on\s+your\s+data|according\s+to\s+your\s+profile)\b/i.test(text);
    assert(
      qa.passed &&
        noThirdPerson &&
        noSurveillance &&
        sc.expectReplyRegex.test(text) &&
        hooks.length >= 2 &&
        hooks.length <= 3 &&
        sc.expectHookRegex.test(hooksJoined),
      `Chat turn (${sc.label}) speaks in first-person coach voice and surfaces top-3 contextual next-action hooks [${hooks.map((h) => h.label).join(', ')}] (${qa.violations.join('; ')} | ${text.slice(0, 500).replace(/\n/g, ' / ')})`
    );
  }

  const chatModalSrc79 = fs79.readFileSync(
    path79.resolve(process.cwd(), 'src/components/assistant/AICoachChatModal.tsx'),
    'utf8'
  );
  assert(
    chatModalSrc79.includes('data-coach-greeting="true"') &&
      !chatModalSrc79.includes('Coach greeting') &&
      !chatModalSrc79.includes('data-coach-context-pill') &&
      !chatModalSrc79.includes('aria-label="Suggestions"') &&
      chatModalSrc79.includes('data-coach-opening-hooks="true"') &&
      chatModalSrc79.includes('data-coach-reply-hooks="true"') &&
      chatModalSrc79.includes('Suggested next actions') &&
      chatModalSrc79.includes('lastCtxMsg'),
    'AICoachChatModal labels the opener Treise, omits screen-name pills and bottom chips, caps in-thread Suggested next actions to 3, and refreshes greeting on navigation'
  );

  // -------------------------------------------------------------------------
  // Plain-language corpus: every deterministic source of coach and card copy uses the
  // everyday words in CONTROLLED_VOCABULARY.plainTerms (no RIR, E1RM, hypertrophy, Amber
  // Shield, eccentric, stimulus... in prose). A jargon term is allowed only next to its plain
  // word, as a definition.
  // -------------------------------------------------------------------------
  {
    const { calculateDailyReadiness } = await import('../readiness');
    const { buildContinuityCopy } = await import('../continuityEngine');
    const { rankSwapRecommendations } = await import('../../services/swapRecommendations');
    const { getHypertrophyQueueRecommendation, PROGRAM_OPTIONS } = await import('../../services/workoutGenerator');
    const { PROGRAM_PHASES, MUSCLE_BUILDING_PROGRAM_META } = await import('../muscleBuildingProgram');
    const { EXERCISE_SCIENCE_KNOWLEDGE_BASE } = await import('../knowledgeGraph');
    const { prescribeDoubleProgression } = await import('../progression');
    const corpus: { source: string; text: string }[] = [];
    const add = (source: string, text: string | undefined | null) => {
      if (text && text.trim()) corpus.push({ source, text });
    };

    // Readiness: high, steady and low recovery, on one day and after several low days.
    const whoopDay = (date: string, recoveryScore: number): BiometricLog => ({
      date, bodyweightKg: 0, hrvRmssd: 40, restingHr: 60, sleepHours: 7.5, steps: 6000, activeZoneMinutes: 20, source: 'whoop', recoveryScore,
    });
    const past = Array.from({ length: 10 }, (_, i) => whoopDay(`2026-11-${String(10 + i).padStart(2, '0')}`, 60));
    const lowRun = Array.from({ length: 5 }, (_, i) => whoopDay(`2026-11-${String(20 + i).padStart(2, '0')}`, 20));
    for (const score of [85, 50, 20]) {
      const r = calculateDailyReadiness(whoopDay('2026-11-25', score), past, 'whoop');
      add(`readiness ${score}%`, r.reason);
      add(`readiness ${score}% set-1 cue`, (r as { set1ConfirmationCue?: string }).set1ConfirmationCue);
    }
    add('readiness sustained low', calculateDailyReadiness(whoopDay('2026-11-25', 18), [...past, ...lowRun], 'whoop').reason);

    // Swap explanations for every continuity kind.
    for (const kind of ['ANCHOR_PRIOR', 'BODYWEIGHT', 'EFFORT_ONLY', 'COARSE_JUMP_EXPANDED', 'HOME_GYM_REENTRY'] as ContinuityRationaleKind[]) {
      const copy = buildContinuityCopy(kind, { anchorName: 'Barbell Bench Press', anchorWeightKg: 80, primaryMuscle: 'Chest', maxDumbbellKg: 30, isAtEquipmentCap: kind === 'COARSE_JUMP_EXPANDED' });
      add(`continuity ${kind}`, copy.tier1);
      copy.tier2Bullets.forEach((b, n) => add(`continuity ${kind} bullet ${n + 1}`, b));
    }

    // Swap reasons for today's lifts, at the gym and with no equipment, on normal and low-recovery days.
    const plan = generate6WeekMuscleBuildingWorkout(1, 81.4);
    for (const ex of plan.exercises.slice(0, 4)) {
      for (const location of ['gym', 'travel'] as const) {
        for (const readinessState of ['Normal', 'Amber Shield'] as const) {
          const ranked = rankSwapRecommendations({ currentExercise: ex, exerciseCatalog: SEED_EXERCISES, bodyweightEmaKg: 81.4, location, workouts, readinessState } as Parameters<typeof rankSwapRecommendations>[0]);
          for (const c of ranked.allRanked.slice(0, 3)) {
            c.reasons.forEach((r) => add(`swap ${ex.name} -> ${c.exercise?.name ?? '?'} (${location}, ${readinessState})`, r));
            add(`swap summary ${ex.name} (${location}, ${readinessState})`, c.whyRecommended);
          }
        }
      }
    }

    // Progression notes for each goal and recovery state.
    for (const goal of ['Lean Bulk', 'Cut / Recomp', 'Maingain'] as const) {
      for (const readinessState of ['Normal', 'Amber Shield', 'Primed'] as const) {
        for (const ex of plan.exercises.slice(0, 3)) {
          add(`progression ${ex.name} (${goal}, ${readinessState})`, prescribeDoubleProgression(ex, readinessState, workouts, 81.4, goal).reason);
        }
      }
      add(`queue rationale (${goal}, no history)`, getHypertrophyQueueRecommendation('Push', [], undefined, 'ppl_upper', goal).scienceRationale);
      add(`queue rationale (${goal}, history)`, getHypertrophyQueueRecommendation('Push', workouts, undefined, 'ppl_upper', goal).scienceRationale);
    }

    // Plans, splits and what each science-library entry means for the athlete.
    PROGRAM_PHASES.forEach((ph) => {
      add(`plan phase ${ph.phaseNumber} summary`, ph.planSummary);
      add(`plan phase ${ph.phaseNumber} description`, ph.description);
      add(`plan phase ${ph.phaseNumber} focus`, ph.intensityFocus);
    });
    add('muscle plan description', MUSCLE_BUILDING_PROGRAM_META.description);
    PROGRAM_OPTIONS.forEach((o) => add(`split ${o.id}`, `${o.badge ?? ''} ${o.frequency} ${o.detail}`));
    EXERCISE_SCIENCE_KNOWLEDGE_BASE.forEach((e) => {
      add(`library ${e.id} (what Treise does)`, e.practicalApplication);
      add(`library ${e.id} title`, `${e.topic}: ${e.title}`);
    });

    // Program → Phase → Week copy: each goal's plan line, every phase purpose and week rule.
    {
      const { buildStarterPlan } = await import('../starterPlan');
      const { describePlanShape, describePlanWeek } = await import('../muscleBuildingProgram');
      for (const goal of ['Lean Bulk', 'Cut / Recomp', 'Maingain'] as const) {
        const starter = buildStarterPlan(goal, 'lift4');
        add(`plan line (${goal})`, describePlanShape(starter));
        for (let wk = 1; wk <= 6; wk++) {
          const d = describePlanWeek(starter, wk, wk === 1);
          add(`plan week ${wk} (${goal})`, `${d.label}: ${d.purpose ?? ''}. ${d.rule ?? ''}`);
        }
      }
    }

    // The exercise library's "why it works" lines (the coach quotes them).
    SEED_EXERCISES.forEach((d) => add(`exercise ${d.id} why it works`, (d as { whyItWorks?: string }).whyItWorks));

    // Body composition card and body goal: smart-scale readings over 13 weeks in each direction.
    const { buildCompositionOverview } = await import('../../services/compositionOverview');
    const { buildAthleteGoals } = await import('../../services/athleteGoals');
    const scaleDay = (date: string, bodyweightKg: number, bodyFatPct: number, waistCm?: number): BiometricLog => ({
      date, bodyweightKg, bodyFatPct, waistCm, hrvRmssd: 0, restingHr: 0, sleepHours: 0, steps: 0, activeZoneMinutes: 0, source: 'health_connect',
    });
    const scaleRuns: Record<string, BiometricLog[]> = {
      none: [],
      one: [scaleDay('2026-11-20', 80, 20)],
      recomp: [scaleDay('2026-08-20', 80, 22, 86), scaleDay('2026-11-20', 80, 18, 84)],
      leanGain: [scaleDay('2026-08-20', 78, 18), scaleDay('2026-11-20', 81, 18)],
      fatLoss: [scaleDay('2026-08-20', 85, 25), scaleDay('2026-11-20', 81, 22)],
      fatGain: [scaleDay('2026-08-20', 80, 18), scaleDay('2026-11-20', 82, 21)],
      leanLoss: [scaleDay('2026-08-20', 85, 20), scaleDay('2026-11-20', 80, 20.5)],
      steady: [scaleDay('2026-08-20', 80, 20), scaleDay('2026-11-20', 80.3, 20.2)],
    };
    for (const [name, logs] of Object.entries(scaleRuns)) {
      for (const goalPhase of ['Lean Bulk', 'Cut / Recomp'] as const) {
        add(`composition ${name} (${goalPhase})`, buildCompositionOverview({ biometrics: logs, goalPhase, timeline: '1Y', formatWeight: fmtKg, today: '2026-11-25' }).summary.fallback);
        const body = buildAthleteGoals({ profile: { ...profile, goalPhase }, workouts, biometrics: logs, bodyweightKg: logs.length ? 80 : undefined, now: new Date('2026-11-25T12:00:00').getTime() })
          .find((g) => g.measure.type === 'body');
        if (body?.measure.type === 'body') {
          add(`body goal ${name} (${goalPhase}) method`, body.method);
          add(`body goal ${name} (${goalPhase}) next step`, body.measure.nextStep);
          body.measure.signs.forEach((s) => add(`body goal ${name} (${goalPhase}) ${s.id}`, `${s.label}. ${s.detail}`));
          add(`body goal ${name} (${goalPhase}) smart scale`, body.measure.biaOverlay ? `${body.measure.biaOverlay.summary} ${body.measure.biaOverlay.fastedWeighInPrompt}` : undefined);
        }
      }
    }

    // The insight's second line answers from the waist and the lifts; it never sends the athlete off to look.
    const bench = (date: string, kg: number) =>
      ({
        id: `comp-lift-${date}`, date, name: 'Push', splitDay: 'Push', completed: true, completedAt: `${date}T18:00:00`,
        exercises: [{
          id: `comp-lift-ex-${date}`, exerciseId: 'ex-bench-press', name: 'Barbell Bench Press', pillar: 'Horizontal Push', equipment: 'barbell', minReps: 8, maxReps: 12,
          sets: [{ id: `comp-lift-set-${date}`, setNumber: 1, targetWeightKg: kg, actualWeightKg: kg, targetReps: 8, actualReps: 8, targetRir: 2, actualRir: 2, completed: true }],
        }],
      }) as WorkoutSession;
    const risingLifts = [bench('2026-08-24', 70), bench('2026-09-28', 75), bench('2026-11-16', 80)];
    const secondLine = (logs: BiometricLog[], lifts: WorkoutSession[] = []) =>
      buildCompositionOverview({ biometrics: logs, goalPhase: 'Lean Bulk', timeline: '1Y', formatWeight: fmtKg, workouts: lifts, today: '2026-11-25' }).summary.fallback.split('\n')[1];
    const answers = Object.entries(scaleRuns)
      .filter(([name]) => name !== 'none' && name !== 'one')
      .flatMap(([, logs]) => [
        secondLine(logs),
        secondLine(logs, risingLifts),
        secondLine(logs.map((l) => ({ ...l, waistCm: undefined })), [...risingLifts].map((w, i, all) => ({ ...all[all.length - 1 - i], date: w.date, completedAt: w.completedAt }))),
      ]);
    const homework = answers.filter((a) => /\b(check|compare|monitor|keep an eye|watch|read|log|weigh)\b/i.test(a));
    const waisted = [scaleDay('2026-08-20', 80, 22, 88), scaleDay('2026-11-20', 80, 18, 84)];
    assert(
      homework.length === 0 &&
        secondLine(waisted, risingLifts) === "With your waist down and your lifts going up, that's the change you want when building muscle." &&
        !/waist|lifts/i.test(secondLine(waisted.map((l) => ({ ...l, waistCm: undefined })))) &&
        checkCompositionInsight('Lean mass is up and body fat is down.\nCheck it against your lifts and waist.', { facts: [] }).problem !== undefined,
      `Composition insight leads with the answer from waist and lifts, claims neither when unlogged, and never asks the athlete to check (found: ${homework.join(' | ') || 'none'})`
    );

    // The exercise card drops today's directive once this is true.
    const { isExerciseComplete } = await import('../sets');
    const tick = (completed: boolean, setType: 'working' | 'warmup' = 'working') => ({ completed, setType });
    assert(
      isExerciseComplete([tick(false, 'warmup'), tick(true), tick(true)]) &&
        !isExerciseComplete([tick(true), tick(false)]) &&
        !isExerciseComplete([tick(true, 'warmup')]),
      'An exercise is complete once every working set is ticked; warm-ups neither finish nor block it'
    );

    // Library and form-cue text (never model replies) also avoids anatomy jargon.
    const { anatomyJargonIn } = await import('../contentStrategy');
    const { buildExerciseDetailModel, buildInspectExerciseSession } = await import('../../services/exerciseDetails');
    const libraryText = new Set<string>();
    for (const d of SEED_EXERCISES) {
      if ((d as { whyItWorks?: string }).whyItWorks) libraryText.add(`exercise ${d.id} why it works`);
      const inspected = buildInspectExerciseSession({ exerciseId: d.id, exerciseCatalog: SEED_EXERCISES, workouts: [] });
      if (!inspected) continue;
      const detail = buildExerciseDetailModel({ exercise: inspected.exercise, exerciseDef: d, formatWeight: fmtKg, formatPreciseWeight: fmtKg });
      detail.formSteps.forEach((step, n) => {
        add(`exercise ${d.id} form step ${n + 1}`, step);
        libraryText.add(`exercise ${d.id} form step ${n + 1}`);
      });
    }
    PROGRAM_PHASES.forEach((ph) => libraryText.add(`plan phase ${ph.phaseNumber} description`));

    const jargon = corpus
      .map((c) => {
        const violations = runReadAloudQaGate(c.text).violations.filter((v) => /^Training jargon|^Vague word|dialed|proven/.test(v));
        const anatomy = libraryText.has(c.source) ? anatomyJargonIn(c.text) : null;
        if (anatomy) violations.push(`Anatomy jargon ("${anatomy}")`);
        return { ...c, violations };
      })
      .filter((c) => c.violations.length > 0);
    assert(
      corpus.length > 150 && jargon.length === 0,
      `Plain-language corpus: ${corpus.length} deterministic coach and card texts use everyday words${
        jargon.length ? ` (${jargon.slice(0, 6).map((j) => `${j.source}: ${j.violations[0]} in "${j.text.slice(0, 140)}"`).join(' | ')}${jargon.length > 6 ? ` … +${jargon.length - 6} more` : ''})` : ''
      }`
    );
  }

  {
    // Vague state words ("holding steady", "next run", "roadmap") fail the gate; physical holds pass.
    const { vagueTermIn, plainLanguagePromptRule } = await import('../contentStrategy');
    const vague = ['Your weight is holding steady.', 'Your lifts are holding.', 'Holding your lifts is the aim.', 'The next run starts from your weights.', 'Your roadmap', 'Best set has held at 8 per set.'];
    const concrete = ['Hold the plank for 30 seconds.', 'Sit with dumbbells held at your sides.', 'Your weight is staying the same.', 'After week 6 the plan starts again at week 1.'];
    assert(
      vague.every((t) => vagueTermIn(t) && !runReadAloudQaGate(t).passed) && concrete.every((t) => !vagueTermIn(t)) && /never vague words/.test(plainLanguagePromptRule()),
      `Vague words fail the read-aloud gate and the prompt bans them; physical holds pass (${[...vague.filter((t) => !vagueTermIn(t)), ...concrete.filter((t) => vagueTermIn(t))].join(' | ') || 'ok'})`
    );
  }


  // Exercise cards (H1-05): line 1 never names the exercise (the card does), and each line fits two lines on a
  // phone. Every generated line is checked across long lift names, setups, rep ranges, recovery and goals.
  {
    const tooLong = new Set<string>();
    const fit = (s: string) => {
      if (s.length > EXERCISE_BRIEF_LINE_MAX_CHARS) tooLong.add(`${s.length}: ${s}`);
    };
    const anchors = ['Barbell Romanian Deadlift', 'Smith machine incline bench press'];
    for (const readinessState of ['Normal', 'Primed', 'Amber Shield'] as const)
      for (const muscleLabel of ['Hamstrings', 'Upper chest', undefined])
        for (const goalPhase of ['Lean Bulk', 'Cut / Recomp', 'Maingain', undefined] as const)
          for (const repRange of ['8–12 reps', '12–15 reps', null]) {
            for (const metric of ['e1rm', 'reps', 'added_kg', 'time'] as const)
              for (const hasOwnHistory of [true, false])
                for (const isReentry of [true, false])
                  for (const isAssisted of [true, false])
                    for (const [plannedTop, prevTop] of [[100, 95], [95, 100], [100, 100]])
                      fit(
                        buildGoalDrivenLine2({ readinessState, isTimed: metric === 'time', isIsometricTimed: metric === 'time', hasOwnHistory, isReentry, metric, isAssisted, isTwoDb: !isAssisted, repRange, muscleLabel, goalPhase, plannedTop, prevTop, plannedReps: 8, prevReps: 10, maxReps: 12, lastMaxReps: 10 }).line2
                      );
            for (const anchorName of anchors)
              for (const calibrationMode of ['ANCHOR_PRIOR', 'EFFORT_ONLY', 'SET_1_RECALIBRATED', 'MACHINE_CALIBRATED', 'BODYWEIGHT', undefined] as const)
                for (const hasOwnHistory of [true, false])
                  for (const setupLabel of [null, 'feet elevated on a box'])
                    for (const anchorProgress of [null, { sessions: 3, deltaKg: 12.5, latestE1rmKg: 142.5 }]) {
                      const swap = buildSwappedExerciseCopy({ anchorName, muscleLabel, repRange, readinessState, hasOwnHistory, calibrationMode, setupLabel, goalPhase, anchorProgress: anchorProgress as never });
                      fit(swap.firstSessionLine1);
                      fit(swap.line2);
                    }
          }
    for (const metric of ['e1rm', 'reps', 'added_kg', 'time'] as const)
      for (const sessionCount of [0, 1, 6])
        for (const bwQualifier of ['', ' (bodyweight + added weight)'])
          fit(buildGoalDrivenLine1({ exerciseName: 'Smith machine incline bench press', metric, sessionCount, firstValue: 80, latestValue: 112.5, bwQualifier }).line1);
    assert(tooLong.size === 0, `Every exercise card line fits two lines on a phone (${[...tooLong].slice(0, 3).join(' | ') || 'ok'})`);

    const firstDb = buildGoalDrivenLine1({ exerciseName: 'Dumbbell Romanian Deadlift', metric: 'e1rm', sessionCount: 0 }).line1;
    const firstDbLine2 = buildGoalDrivenLine2({ readinessState: 'Normal', isTimed: false, hasOwnHistory: false, isReentry: false, metric: 'e1rm', isAssisted: false, isTwoDb: true, repRange: '8–12 reps', plannedTop: 0, prevTop: 0, plannedReps: 0, prevReps: 0, maxReps: 12 }).line2;
    assert(
      firstDb === FIRST_TIME_LINE1 && firstDb === "No baseline yet: today's sets give your starting point." && /per dumbbell/.test(firstDbLine2) && /8–12 reps/.test(firstDbLine2),
      `A first time says there is no baseline yet; line 2 carries the context (${firstDb} | ${firstDbLine2})`
    );
  }

}
