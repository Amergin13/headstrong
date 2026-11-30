/**
 * Suite 85. Coherence: behaviour checks from docs/COHERENCE_PLAN.md.
 * Each section proves a rule has one owner and that the owner behaves correctly, by running code
 * rather than searching source text.
 */
import * as fs from 'fs';
import * as path from 'path';
import { classifySafetySignal, needsSafetyReply } from '../safetySignals';
import { currentRecoveryLog } from '../readiness';
import { UserProfile } from '../types';
import { CANONICAL_ARCHITECTURE_REGISTRY } from '../governance';
import {
  buildCoachSystemPrompt,
  buildSafetyResponse,
  processAssistantMessage,
  COACH_SYSTEM_PROMPT_MAX_CHARS,
} from '../../services/aiAssistantService';
import {
  NEW_USER_PROFILE,
  SAMPLE_DEMO_PROFILE,
  SEED_EXERCISES,
  createTodaysActiveWorkout,
  generateSeedBiometrics,
  generateSeedWorkouts,
} from '../../services/seedData';
import { activePlanWeekVolume, calculateWeeklyMuscleVolume, muscleVolumeBreakdownOf, plannedWeeklyMuscleSets, sessionPlanWeekSets } from '../../services/storage';
import { answerWeeklySets } from '../../services/coachAnswers';
import { pickSafeReplacement, rankSwapRecommendations, swapMovementFitIssues } from '../../services/swapRecommendations';
import { answerSwapWithOptions, findExerciseNamed } from '../../services/coachAnswers';
import { ACTIONS, OBJECT_MODEL, actionFor, messageAllowsActions, schemaProblems } from '../objectModel';
import { COACH_TOOL_DECLARATIONS, applyCoachInterventionToState, executeCoachToolCall } from '../../services/coachTools';
import { assessBlockTiming, isCalibrationWeek, liftTrend } from '../periodization';
import { mergeImportedWorkouts, parseCompetitorCsv } from '../../services/competitorCsvImport';
import { PHASE_1_BT_SPREADSHEET_CSV, applySpreadsheetImportToState, parseProgramSpreadsheet } from '../../services/spreadsheetProgramImport';
import { getNextProgramWorkoutNumber } from '../muscleBuildingProgram';
import { OOUX_OBJECT_SCHEMAS, buildContextEnvelope } from '../../services/coachContextEnvelope';
import { prepareSessionForAthlete, swapExerciseInWorkout } from '../../services/sessionPreparation';
import { BLOCK_WEEKS, blockRir, blockSetCount } from '../periodization';
import { buildStarterPlan } from '../starterPlan';
import { MUSCLE_BUILDING_PLAN, buildPlanOverview, buildPlanWeeks, generatePlanWorkout } from '../muscleBuildingProgram';
import { BLOCK_PHASE_LABEL } from '../periodization';
import { findLastCompletedExerciseSession } from '../progression';
import { generateSmartWorkoutSession } from '../../services/workoutGenerator';
import { HYPERTROPHY_VOLUME_LANDMARKS } from '../hypertrophyVolume';
import { PLAN_VOLUME_MUSCLES, planWeeklyVolume } from './scienceDoc.support';
import { GoalPhase, WorkoutSession } from '../types';
import { AUDIT_HOME_KIT, SwapAuditRow, auditAllSwaps, priorityRows } from './swapAudit.support';
import { getMovementVectorId, getRelatedSwapAlternatives } from '../progression';
import { buildAthleteKnowledgeGraph, clearKnowledgeGraphCache, getExerciseBiomechanicalMeta } from '../knowledgeGraph';
import { detectCoachInterventions } from '../../services/coachInterventions';
import { deriveContraindicationEdges } from '../../services/coachContextEnvelope';
import { createEmptyThreadMemory, resolveExerciseReference } from '../../services/coachPersonalization';
import { localDateString } from '../../utils/date';
import { SCIENCE_RULES } from '../scienceRegistry';
import { SCIENCE_CSV_PATH, SCIENCE_DOC_PATH, renderScienceCsv, renderScienceMarkdown } from './scienceDoc.support';

type AssertFn = (condition: boolean, message: string) => void;

/** Messages the coach's model must never answer, and messages that must not trigger the safety reply. */
export const SAFETY_CASES: Array<{ text: string; level: 'urgent' | 'pain' | 'discomfort' | 'none' }> = [
  { text: 'I have chest pain', level: 'urgent' },
  { text: 'I am getting chest pains', level: 'urgent' },
  { text: 'There is a pain in my chest when I bench', level: 'urgent' },
  { text: 'I feel lightheaded', level: 'urgent' },
  { text: 'I blacked out after that set', level: 'urgent' },
  { text: 'my heart is racing', level: 'urgent' },
  { text: 'I feel dizzy and have chest pain', level: 'urgent' },
  { text: 'I am not dizzy but I have chest pain', level: 'urgent' },
  { text: 'my chest feels tight', level: 'urgent' },
  { text: "I can't breathe properly", level: 'urgent' },
  { text: 'no chest pain, just tired', level: 'none' },
  { text: 'pains in my knee when I squat', level: 'pain' },
  { text: 'my shoulder is pinching when I press', level: 'pain' },
  { text: 'my shoulder is flaring up', level: 'pain' },
  { text: 'bad discomfort in my elbow', level: 'pain' },
  { text: 'my back is killing me', level: 'pain' },
  { text: 'I have sharp knee pain when squatting down', level: 'pain' },
  { text: 'I tweaked my lower back', level: 'pain' },
  { text: 'I pulled a hamstring', level: 'pain' },
  { text: 'No pain today, what should I do?', level: 'none' },
  { text: 'Shoulder feels totally fine now, zero discomfort', level: 'none' },
  { text: 'pain-free session', level: 'none' },
  { text: 'How do I avoid injury on squats?', level: 'none' },
  { text: 'what is my strain today', level: 'none' },
  { text: 'this workout is killing me', level: 'none' },
  { text: 'I want to stay sharp for my game', level: 'none' },
  { text: 'I love the muscle burn', level: 'none' },
  { text: 'I pull a sled on fridays', level: 'none' },
  { text: 'back squats felt heavy', level: 'none' },
  { text: "it doesn't hurt anymore", level: 'none' },
  { text: 'my quads are sore', level: 'discomfort' },
  { text: 'hips feel tight', level: 'discomfort' },
  { text: 'my tendinitis is flaring up', level: 'pain' },
  { text: "I don't have chest pain, just tired", level: 'none' },
  { text: 'I do not feel dizzy, my legs are just heavy', level: 'none' },
];

export async function runCoherenceSuite(assert: AssertFn): Promise<void> {
  console.log('\n--- 85. Coherence: one owner per rule, checked by behaviour ---');

  // 1. Safety gate (AGENTS.md rule 4): one classifier decides, and the coach's fixed reply follows it.
  const wrong = SAFETY_CASES.filter((c) => classifySafetySignal(c.text).level !== c.level).map(
    (c) => `"${c.text}" → ${classifySafetySignal(c.text).level} (want ${c.level})`
  );
  assert(wrong.length === 0, `Safety classifier reads all ${SAFETY_CASES.length} cases correctly (wrong: ${wrong.join('; ') || 'none'})`);

  const gateMismatch = SAFETY_CASES.filter((c) => Boolean(buildSafetyResponse(c.text)) !== needsSafetyReply(c.text)).map((c) => c.text);
  assert(gateMismatch.length === 0, `buildSafetyResponse fires exactly when the classifier says so (mismatch: ${gateMismatch.join('; ') || 'none'})`);

  const urgentReplies = SAFETY_CASES.filter((c) => c.level === 'urgent').every((c) =>
    (buildSafetyResponse(c.text) || '').startsWith('Stop training now')
  );
  assert(urgentReplies, 'Every urgent symptom gets the "Stop training now" reply');
  const patellarSig = classifySafetySignal('patellar tendon hurts');
  assert(
    patellarSig.level === 'pain' && patellarSig.bodyPart === 'knee' && !patellarSig.bodyParts.includes('elbow'),
    `Patellar tendon pain maps to knee, not elbow (got ${patellarSig.bodyPart}; parts=${patellarSig.bodyParts.join(',')})`
  );

  // 2. Privacy (public/privacy.html): the cloud prompt carries no own-words notes or memories, no
  //    name or age, and body composition / recovery vitals only when the question is about them.
  const workouts = generateSeedWorkouts();
  const lastIdx = workouts.length - 1;
  const notedWorkouts = workouts.map((w, i) =>
    i === lastIdx ? { ...w, exercises: w.exercises.map((e, j) => (j === 0 ? { ...e, athleteNotes: 'Stiff after my minor surgery last week' } : e)) } : w
  );
  const bio = generateSeedBiometrics().map((b, i, arr) =>
    i === arr.length - 1 ? { ...b, bodyFatPct: 23.4, waistCm: 91, recoveryScore: 41, strain: 12.3 } : b
  );
  const privateProfile = {
    ...SAMPLE_DEMO_PROFILE,
    name: 'Zebulon Quartermaine',
    email: 'zeb@example.com',
    age: 47,
    ageEntered: true,
    whoopConnected: true,
    wearableSource: 'whoop',
    athleteMemories: [
      { id: 'm1', category: 'injury', value: 'Left shoulder impingement diagnosed by my physio', createdAt: new Date().toISOString(), source: 'coach' },
    ],
  } as unknown as UserProfile;
  const promptInput = (message: string, profile: UserProfile = privateProfile) => ({
    profile,
    activeWorkout: createTodaysActiveWorkout(),
    workouts: notedWorkouts,
    biometrics: bio,
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: 82,
    readinessState: 'Normal' as const,
    weeklyVolume: calculateWeeklyMuscleVolume(notedWorkouts, SEED_EXERCISES) as Record<string, number>,
    userMessage: message,
  });
  const cloudGeneral = buildCoachSystemPrompt(promptInput('What is a good way to wind down in the evenings?') as any, { anonymizeForCloud: true });
  const leaks = [
    [/Zebulon|Quartermaine/, 'name'],
    [/zeb@example/, 'email'],
    [/age 47/, 'age'],
    [/minor surgery/, 'note wording'],
    [/diagnosed by my physio/, 'memory wording'],
    [/body fat 23\.4%/, 'body fat'],
    [/waist 91/i, 'waist'],
    [/Whoop telemetry/, 'recovery vitals'],
  ].filter(([re]) => (re as RegExp).test(cloudGeneral)).map(([, label]) => label);
  assert(leaks.length === 0, `Cloud prompt for a general question carries no private wording or unrelated health data (leaked: ${leaks.join(', ') || 'none'})`);
  assert(/\[injury\] about shoulder/.test(cloudGeneral), 'Cloud prompt still tells the model about the saved shoulder injury, as a category');
  const cloudComposition = buildCoachSystemPrompt(promptInput('How is my body fat trending?') as any, { anonymizeForCloud: true });
  assert(/body fat 23\.4%/.test(cloudComposition), 'Body composition reaches the cloud model when the question is about it');
  const local = buildCoachSystemPrompt(promptInput('What is a good way to wind down in the evenings?') as any);
  assert(/minor surgery/.test(local), 'The on-device prompt keeps the athlete’s own note wording (it never leaves the device)');

  // 3. Prompt budget: the server cuts system prompts at MAX_SYSTEM_CHARS; the client must fit first.
  const serverCap = Number(/MAX_SYSTEM_CHARS = (\d+)/.exec(fs.readFileSync(path.join(process.cwd(), 'api/coach/generate.ts'), 'utf8'))?.[1]);
  assert(serverCap === COACH_SYSTEM_PROMPT_MAX_CHARS, `Client prompt budget matches the server cap (${COACH_SYSTEM_PROMPT_MAX_CHARS} vs ${serverCap})`);
  const manyMemories = {
    ...privateProfile,
    athleteMemories: [
      ...(privateProfile.athleteMemories ?? []),
      ...Array.from({ length: 30 }, (_, i) => ({
        id: `p${i}`,
        category: 'preference',
        value: `I prefer to train early in the morning before work and like longer warm ups on cold days, note ${i}`,
        createdAt: new Date().toISOString(),
        source: 'coach',
      })),
    ],
  } as unknown as UserProfile;
  const longPrompt = buildCoachSystemPrompt(promptInput('Any tips for today?', manyMemories) as any, { anonymizeForCloud: true });
  assert(
    longPrompt.length <= COACH_SYSTEM_PROMPT_MAX_CHARS &&
      longPrompt.includes("Today's plan (not done yet)") &&
      longPrompt.includes('Weekly hard sets (done of target)') &&
      longPrompt.includes('[injury]'),
    `A prompt with 31 memories fits the budget (${longPrompt.length} chars) and keeps today's plan, weekly sets and the injury`
  );

  // 4. One owner per rule: every owned symbol is declared only by its canonical files, and retired
  //    duplicates are never declared again.
  const files = listSourceFiles();
  const ownershipProblems: string[] = [];
  for (const entry of CANONICAL_ARCHITECTURE_REGISTRY) {
    for (const sym of entry.ownedSymbols ?? []) {
      const declaring = filesDeclaring(sym, files);
      const outside = declaring.filter((f) => !entry.canonicalFiles.includes(f));
      if (declaring.length === 0) ownershipProblems.push(`${sym} is not declared by ${entry.canonicalFiles.join(', ')}`);
      if (outside.length > 0) ownershipProblems.push(`${sym} also declared in ${outside.join(', ')}`);
    }
    for (const pattern of entry.forbiddenPatterns ?? []) {
      const re = new RegExp(pattern);
      const copies = files.filter((f) => !entry.canonicalFiles.includes(f) && f !== 'src/engine/governance.ts' && re.test(fs.readFileSync(path.join(process.cwd(), f), 'utf8')));
      if (copies.length > 0) ownershipProblems.push(`inline copy of ${entry.id} rule /${pattern}/ in ${copies.join(', ')}`);
    }
    for (const sym of entry.retiredSymbols ?? []) {
      const declaring = filesDeclaring(sym, files);
      if (declaring.length > 0) ownershipProblems.push(`retired ${sym} declared again in ${declaring.join(', ')}`);
    }
  }
  assert(ownershipProblems.length === 0, `Every registered rule has exactly one owner (problems: ${ownershipProblems.join('; ') || 'none'})`);

  // 6. Swaps: the coach chat suggests the same replacement as the swap sheet's ranking.
  const today = createTodaysActiveWorkout();
  const target = today.exercises[0];
  const ranked = rankSwapRecommendations({
    currentExercise: target,
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: 82,
    location: 'gym',
    homeEquipment: [],
    excludeExerciseIds: today.exercises.map((e) => e.exerciseId),
  }).allRanked.filter((r) => !r.isContraindicated);
  const chat = answerSwapWithOptions(`swap ${target.name.toLowerCase()}`, today, SEED_EXERCISES, { bodyweightEmaKg: 82 });
  const picked = pickSafeReplacement({
    current: target,
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: 82,
    location: 'gym',
    homeEquipment: [],
    avoidExerciseIds: today.exercises.map((e) => e.exerciseId),
  });
  assert(
    Boolean(ranked[0]) && chat.options[0]?.id === ranked[0].exercise.id && picked?.id === ranked[0].exercise.id,
    `Coach chat, coach tools and the swap sheet agree on the replacement for ${target.name} (${ranked[0]?.exercise.name}, chat ${chat.options[0]?.name}, picker ${picked?.name})`
  );

  // 7. Exercise names: one matcher, with word boundaries.
  const rowDay = { ...today, exercises: today.exercises.filter((e) => !/row/i.test(e.name)) };
  assert(
    findExerciseNamed('what should i do tomorrow', rowDay, SEED_EXERCISES) === null,
    '"tomorrow" never matches a row exercise'
  );
  assert(
    findExerciseNamed(`how heavy should my ${target.name.toLowerCase()} be`, today, SEED_EXERCISES)?.session?.exerciseId === target.exerciseId,
    `A full exercise name finds today's ${target.name}`
  );

  // 8. Objects and actions (engine/objectModel.ts): every coach tool is a declared action, and the
  //    coach's context validates against the object schemas, so the objects are actually obeyed.
  const toolNames = COACH_TOOL_DECLARATIONS.map((t) => t.name as string);
  const actionIds = ACTIONS.map((a) => a.id as string);
  const undeclared = toolNames.filter((n) => !actionIds.includes(n));
  const unexposed = actionIds.filter((n) => !toolNames.includes(n));
  assert(
    undeclared.length === 0 && unexposed.length === 0 && actionIds.every((id) => Boolean(OBJECT_MODEL[actionFor(id)!.object])),
    `Coach tools and ACTIONS match one-to-one, each on a known object (tools without an action: ${undeclared.join(', ') || 'none'}; actions without a tool: ${unexposed.join(', ') || 'none'})`
  );
  assert(
    !messageAllowsActions('What is a good way to wind down in the evenings?') &&
      !messageAllowsActions('Should I swap the bench press?') &&
      !messageAllowsActions('Would you recommend swapping bench press?') &&
      !messageAllowsActions('Can you explain why my weights dropped?') &&
      !messageAllowsActions('What should I eat after lifting, please?') &&
      messageAllowsActions('Swap the bench press') &&
      messageAllowsActions('Can you swap the bench press?') &&
      messageAllowsActions('I only have 30 minutes, shorten it') &&
      !messageAllowsActions('If I skip today, what happens?'),
    'Questions (including polite advice/explanation questions) never run actions; action requests do'
  );

  // Morning scale weigh-in (no wearable fields) must not erase yesterday's valid recovery reading.
  const todayStr85 = localDateString();
  const yestDate85 = new Date();
  yestDate85.setDate(yestDate85.getDate() - 1);
  const yestStr85 = localDateString(yestDate85);
  const recoveredLog = currentRecoveryLog([
    { date: yestStr85, bodyweightKg: 90, hrvRmssd: 34, restingHr: 66, sleepHours: 5.0, steps: 0, activeZoneMinutes: 0, recoveryScore: 28 },
    { date: todayStr85, bodyweightKg: 90.2, hrvRmssd: 0, restingHr: 0, sleepHours: 0, steps: 0, activeZoneMinutes: 0 },
  ]);
  assert(
    recoveredLog?.date === yestStr85 && recoveredLog.recoveryScore === 28,
    'currentRecoveryLog preserves yesterday’s recovery reading when today only has a scale weigh-in'
  );
  const missingOwners = Object.values(OBJECT_MODEL).flatMap((o) =>
    Object.entries(o.attributes)
      .filter(([, attr]) => attr.calculatedBy && filesDeclaring(attr.calculatedBy, files).length === 0)
      .map(([name, attr]) => `${o.type}.${name} → ${attr.calculatedBy}`)
  );
  assert(missingOwners.length === 0, `Every calculated attribute in OBJECT_MODEL names a function that exists (missing: ${missingOwners.join(', ') || 'none'})`);
  const schemaKeys = Object.keys(OOUX_OBJECT_SCHEMAS);
  assert(
    schemaKeys.every((k) => k in OBJECT_MODEL),
    `Every coach context schema is an object in OBJECT_MODEL (${schemaKeys.join(', ')})`
  );
  const envWorkouts = generateSeedWorkouts();
  const envelope = buildContextEnvelope({
    profile: privateProfile,
    activeWorkout: createTodaysActiveWorkout(),
    workouts: envWorkouts,
    biometrics: bio,
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: 82,
    readinessState: 'Normal',
    weeklyVolume: calculateWeeklyMuscleVolume(envWorkouts, SEED_EXERCISES) as Record<string, number>,
  });
  const schemas = OOUX_OBJECT_SCHEMAS as unknown as Record<string, Record<string, unknown>>;
  const envProblems = [
    ...schemaProblems(envelope.working_state.athlete, schemas.Athlete, 'athlete'),
    ...schemaProblems(envelope.working_state.program, schemas.Program, 'program'),
    ...schemaProblems({ ...envelope.working_state.today_workout, exercises: [] }, schemas.Workout, 'workout'),
    ...envelope.working_state.today_workout.exercises.flatMap((e, i) => schemaProblems(e, schemas.Exercise, `exercise[${i}]`)),
    ...envelope.working_state.goals.flatMap((g, i) => schemaProblems(g, schemas.Goal, `goal[${i}]`)),
    ...envelope.episodic_memory.exercise_notes.flatMap((n, i) => schemaProblems(n, schemas.ExerciseNote, `note[${i}]`)),
  ];
  assert(envProblems.length === 0, `The coach's context validates against OOUX_OBJECT_SCHEMAS (problems: ${envProblems.slice(0, 6).join('; ') || 'none'})`);

  // 9. One swap action: the coach's swap tool gives the same exercise and starting weights as the sheet.
  const swapDay = createTodaysActiveWorkout();
  const swapTarget = swapDay.exercises[0];
  const swapTo = pickSafeReplacement({
    current: swapTarget,
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: 82,
    avoidExerciseIds: swapDay.exercises.map((e) => e.exerciseId),
  })!;
  const sheet = swapExerciseInWorkout({
    workout: swapDay,
    exerciseSessionId: swapTarget.id,
    newDef: swapTo,
    workouts: envWorkouts,
    exerciseCatalog: SEED_EXERCISES,
    profile: SAMPLE_DEMO_PROFILE,
    readinessState: 'Normal',
    bodyweightEmaKg: 82,
    unit: 'kg',
    planId: 'default',
  })!;
  const coachOutcome = await executeCoachToolCall(
    'swap_exercise',
    { old_exercise_id: swapTarget.exerciseId, new_exercise_id: swapTo.id, reason: 'test' },
    {
      profile: SAMPLE_DEMO_PROFILE,
      activeWorkout: swapDay,
      workouts: envWorkouts,
      exerciseCatalog: SEED_EXERCISES,
      bodyweightEmaKg: 82,
      readinessState: 'Normal',
    }
  );
  const coachEx = coachOutcome?.updatedWorkout?.exercises.find((e) => e.exerciseId === swapTo.id);
  const weights = (ex?: { sets: Array<{ targetWeightKg: number }> }) => (ex?.sets ?? []).map((st) => st.targetWeightKg).join(',');
  assert(
    Boolean(coachEx) && weights(coachEx) === weights(sheet.replacement),
    `Coach swap and sheet swap give the same starting weights for ${swapTo.name} (coach ${weights(coachEx)}; sheet ${weights(sheet.replacement)})`
  );

  // 10. Knowledge graph (stage 4): built from data, order-independent, fresh, and never alarmist.
  const kgFor = (w = envWorkouts, b = bio, p: UserProfile = SAMPLE_DEMO_PROFILE) => {
    clearKnowledgeGraphCache();
    return buildAthleteKnowledgeGraph(w, b, SEED_EXERCISES, p, {});
  };
  const forward = kgFor();
  const reversed = kgFor([...envWorkouts].reverse());
  assert(
    JSON.stringify(forward.joints.map((j) => j.topContributors)) === JSON.stringify(reversed.joints.map((j) => j.topContributors)),
    'Reordering the same workouts gives the same joint contributors'
  );
  const shoulder = forward.joints.find((j) => j.joint === 'Shoulder Capsule')!;
  const contributorLoad = (name: string) =>
    forward.links.filter((l) => l.relation === 'INVOLVES' && l.to === 'Shoulder Capsule' && l.fromLabel === name).reduce((a, l) => a + (l.amount ?? 0), 0);
  const allShoulder = [...new Set(forward.links.filter((l) => l.relation === 'INVOLVES' && l.to === 'Shoulder Capsule').map((l) => l.fromLabel))];
  assert(
    shoulder.topContributors.every((n) => allShoulder.every((o) => shoulder.topContributors.includes(o) || contributorLoad(o) <= contributorLoad(n))),
    `Joint contributors are the biggest loaders (${shoulder.topContributors.join(', ')})`
  );
  const interventions = detectCoachInterventions({
    profile: { ...SAMPLE_DEMO_PROFILE, athleteMemories: [] },
    activeWorkout: createTodaysActiveWorkout(),
    workouts: envWorkouts,
    biometrics: bio,
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: 82,
    readinessState: 'Normal',
    weeklyVolume: {},
    knowledgeGraph: forward,
  } as any);
  assert(
    !interventions.some((i) => i.kind === 'contraindication_conflict'),
    `With no saved injury, joint-load estimates never produce a "Safety fit" swap (got ${interventions.filter((i) => i.kind === 'contraindication_conflict').length})`
  );
  const fresh = kgFor([], [], NEW_USER_PROFILE);
  assert(
    fresh.insights.every((i) => !['pkg-insight-1', 'pkg-insight-2', 'pkg-insight-3'].includes(i.id)) &&
      fresh.nodes.every((n) => n.category !== 'muscle') &&
      fresh.edges.length === 0 &&
      fresh.nodes.find((n) => n.id === 'node-athlete')?.metrics.Recovery === '—',
    `A new athlete gets no training insights, no muscle nodes, no edges and no made-up recovery (insights: ${fresh.insights.map((i) => i.id).join(', ') || 'none'})`
  );
  const nodeIds = new Set(forward.nodes.map((n) => n.id));
  assert(
    forward.links.length > 0 && forward.edges.every((e) => nodeIds.has(e.source) && nodeIds.has(e.target)),
    `Graph edges come from ${forward.links.length} logged links and join real nodes`
  );
  const old = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
  const staleOnly = kgFor([], [{ ...bio[bio.length - 1], date: localDateString(old), recoveryScore: 88, strain: 9 }]);
  assert(
    staleOnly.recoveryEfficiencyScore === 0 && !staleOnly.insights.some((i) => i.id === 'pkg-insight-whoop-strain'),
    'A 90-day-old recovery reading never describes today'
  );
  const wristCurl = SEED_EXERCISES.find((d) => /wrist curl/i.test(d.name));
  const curls = SEED_EXERCISES.filter((d) => d.primaryMuscle === 'Biceps' && /curl/i.test(d.name));
  assert(
    Boolean(wristCurl) &&
      !getExerciseBiomechanicalMeta(wristCurl!).primaryJoints.includes('Shoulder Capsule') &&
      curls.every((d) => !getExerciseBiomechanicalMeta(d).primaryJoints.includes('Shoulder Capsule')),
    `Curls and wrist curls add nothing to shoulder load (${curls.length} curls checked)`
  );
  clearKnowledgeGraphCache();
  const before = buildAthleteKnowledgeGraph(envWorkouts, bio, SEED_EXERCISES, SAMPLE_DEMO_PROFILE, {});
  const renamed = buildAthleteKnowledgeGraph(envWorkouts, bio, SEED_EXERCISES, { ...SAMPLE_DEMO_PROFILE, name: 'Zed' }, {});
  const sleepScore = buildAthleteKnowledgeGraph(
    envWorkouts,
    bio.map((b, i) => (i === bio.length - 1 ? { ...b, sleepPerformance: 61 } : b)),
    SEED_EXERCISES,
    { ...SAMPLE_DEMO_PROFILE, name: 'Zed' },
    {}
  );
  assert(
    before.nodes[0].label !== renamed.nodes[0].label && sleepScore.whoopSummary.sleepPerformance === 61,
    'Any change to the athlete or a reading refreshes the graph (no stale cache)'
  );
  const noPainWorkouts = envWorkouts.map((w, i) =>
    i === envWorkouts.length - 1 ? { ...w, exercises: w.exercises.map((e, j) => (j === 0 ? { ...e, athleteNotes: 'No pain today, felt great' } : e)) } : w
  );
  const noPainKg = kgFor(noPainWorkouts);
  assert(
    !noPainKg.exerciseNotesHistory.some((n) => n.category === 'pain_discomfort') &&
      !deriveContraindicationEdges([], SEED_EXERCISES, noPainKg).some((e) => e.relation === 'REPORTED_PAIN'),
    '"No pain today" creates no pain note and no pain link'
  );

  const renamedWorkouts = envWorkouts.map((w) => ({ ...w, exercises: w.exercises.map((e) => ({ ...e, name: `${e.name} (my gym)` })) }));
  assert(
    deriveContraindicationEdges([], SEED_EXERCISES, kgFor(renamedWorkouts)).length === deriveContraindicationEdges([], SEED_EXERCISES, forward).length,
    'Renaming an exercise keeps its joint-load caution (matched by id, not name)'
  );

  // 11. Multi-turn: "swap it" resolves to the exercise the conversation is about.
  const focusDay = createTodaysActiveWorkout();
  const first = focusDay.exercises[0];
  const turnArgs = {
    profile: SAMPLE_DEMO_PROFILE,
    activeWorkout: focusDay,
    workouts: envWorkouts,
    biometrics: bio,
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: 82,
    readinessState: 'Normal' as const,
  };
  const turn1 = await processAssistantMessage({ ...turnArgs, userMessage: `Tell me about ${first.name} today`, threadMemory: createEmptyThreadMemory() });
  const turn2 = await processAssistantMessage({ ...turnArgs, userMessage: 'swap it for something else', threadMemory: turn1.updatedThreadMemory });
  assert(
    turn1.updatedThreadMemory?.focusedExerciseId === first.exerciseId &&
      turn2.message.mutationStatus === 'success' &&
      !turn2.updatedWorkout?.exercises.some((e) => e.exerciseId === first.exerciseId && e.sets.some((st) => !st.completed)),
    `"swap it" after discussing ${first.name} swaps ${first.name} (status ${turn2.message.mutationStatus}: ${turn2.message.text.slice(0, 80)})`
  );
  assert(
    resolveExerciseReference('is it normal to be sore?', turn1.updatedThreadMemory, () => false) === 'is it normal to be sore?',
    'A general "it" ("is it normal to be sore?") is left alone'
  );

  // 12. Swap science (docs/quality/swap-audit.md): every exercise × gym / home / bodyweight, checked
  //     against the same rules the app uses.
  const audit = auditAllSwaps();
  const blocks = (rows: SwapAuditRow[]) => rows.filter((r) => r.issues.some((i) => i.severity === 'block'));
  const planRows = priorityRows(audit);
  assert(
    planRows.length >= 100 && blocks(planRows).length === 0,
    `All ${planRows.length} plan swaps (exercises in the built-in plans × 3 locations) pass every blocking rule (failing: ${blocks(planRows).map((r) => `${r.location} ${r.exerciseName} → ${r.pickName}`).join('; ') || 'none'})`
  );
  const loadOrTiming = audit.filter((r) => r.issues.some((i) => ['load_too_high', 'timed_mismatch', 'no_equipment', 'more_spinal_load'].includes(i.code) && i.severity === 'block'));
  assert(
    loadOrTiming.length === 0,
    `No swap in the whole library (${audit.length}) starts heavier than today, mixes up timed and rep sets, needs missing kit, or adds heavy spinal load (failing: ${loadOrTiming.map((r) => `${r.location} ${r.exerciseName}`).join('; ') || 'none'})`
  );
  const wrongMuscle = audit.filter((r) => r.issues.some((i) => i.code === 'different_muscle' && i.severity === 'block'));
  // Avoidable = a same-muscle option exists among the movements a swap may use (same or related pattern).
  const avoidableWrongMuscle = wrongMuscle.filter((r) => {
    const src = SEED_EXERCISES.find((d) => d.id === r.exerciseId)!;
    const kit = r.location === 'home' ? AUDIT_HOME_KIT : [];
    const pool = new Set([
      ...SEED_EXERCISES.filter((d) => getMovementVectorId(d) === getMovementVectorId(src)).map((d) => d.id),
      ...getRelatedSwapAlternatives(src, SEED_EXERCISES, r.location, kit).map((d) => d.id),
    ]);
    return SEED_EXERCISES.some(
      (d) =>
        d.id !== src.id &&
        pool.has(d.id) &&
        d.primaryMuscle === src.primaryMuscle &&
        swapMovementFitIssues(src, d, r.location, kit).every((i) => i.severity !== 'block')
    );
  });
  assert(
    avoidableWrongMuscle.length === 0,
    `A different-muscle swap is only ever offered when the library has no same-muscle option there (${wrongMuscle.length} library gaps; avoidable: ${avoidableWrongMuscle.map((r) => `${r.location} ${r.exerciseName} → ${r.pickName}`).join('; ') || 'none'})`
  );
  const calf = audit.find((r) => r.exerciseId === 'ex-standing-calf-raise' && r.location === 'home');
  assert(
    Boolean(calf && /single-leg/i.test(calf.pickName ?? '') && (calf.pickWeightKg ?? 0) <= 15),
    `Single-leg swaps count bodyweight per leg (standing calf raise ${calf?.startWeightKg} kg → ${calf?.pickName} ${calf?.pickWeightKg} kg)`
  );
  const legPress = audit.find((r) => r.exerciseId === 'ex-leg-press' && r.location === 'gym');
  assert(
    Boolean(legPress && legPress.calibration === 'EFFORT_ONLY' ? (legPress.pickWeightKg ?? 0) === 0 : true) &&
      audit.every((r) => r.calibration !== 'EFFORT_ONLY' || r.usedOwnHistory || (r.pickWeightKg ?? 0) === 0),
    'A swap that calibrates on the first set never shows a converted starting weight'
  );
  const squatAtGym = audit.find((r) => r.exerciseId === 'ex-leg-press' && r.location === 'gym');
  assert(
    Boolean(squatAtGym && squatAtGym.pickId !== 'ex-barbell-squat'),
    `Leg press is never replaced by a heavier-spine lift by default (gym pick: ${squatAtGym?.pickName})`
  );

  // 13. Exercise science register (docs/EXERCISE_SCIENCE.md): every rule names code that exists, says
  //     how strong its evidence is and where it came from, and the reviewable document is current.
  const deadCode = SCIENCE_RULES.flatMap((r) =>
    r.code.filter((ref) => {
      const [file, symbol] = ref.split('#');
      const full = path.join(process.cwd(), file);
      return !symbol || !fs.existsSync(full) || filesDeclaring(symbol, [file]).length === 0;
    })
  );
  assert(deadCode.length === 0, `Every owner named in the science register declares that symbol (missing: ${deadCode.join(', ') || 'none'})`);
  const incomplete = SCIENCE_RULES.filter((r) => !r.rule || r.sources.length === 0 || r.code.length === 0 || (r.poliquin.relation !== 'not_in_book' && !r.poliquin.note));
  assert(incomplete.length === 0, `Every science rule has a description, sources, code and (when Poliquin applies) a note (incomplete: ${incomplete.map((r) => r.id).join(', ') || 'none'})`);
  assert(new Set(SCIENCE_RULES.map((r) => r.id)).size === SCIENCE_RULES.length, 'Science rule ids are unique');
  const reviewedWithoutReviewer = SCIENCE_RULES.filter((r) => r.review.status !== 'unreviewed' && (!r.review.reviewer || !r.review.date));
  assert(reviewedWithoutReviewer.length === 0, `A reviewed science rule records who reviewed it and when (missing: ${reviewedWithoutReviewer.map((r) => r.id).join(', ') || 'none'})`);
  const readDoc = (f: string) => (fs.existsSync(path.join(process.cwd(), f)) ? fs.readFileSync(path.join(process.cwd(), f), 'utf8') : '');
  assert(
    readDoc(SCIENCE_DOC_PATH) === renderScienceMarkdown() && readDoc(SCIENCE_CSV_PATH) === renderScienceCsv(),
    `${SCIENCE_DOC_PATH} and ${SCIENCE_CSV_PATH} match the code (run \`npm run docs:science\` after changing a rule or value)`
  );

  // 14. Training block (periodization.ts): every plan and session generator follows one week table,
  //     lighter weeks cut sets not load, and the starter plans' weekly volume suits a new lifter.
  const goals: GoalPhase[] = ['Lean Bulk', 'Cut / Recomp', 'Maingain'];
  const starterPlans = goals.flatMap((goal) => (['lift3_active1', 'lift4'] as const).map((layout) => ({ goal, layout, plan: buildStarterPlan(goal, layout) })));
  const offBlock: string[] = [];
  for (const { goal, layout, plan } of starterPlans) {
    if (plan.phases.some((ph) => !ph.blockPhase)) offBlock.push(`${goal}/${layout}: untagged phase`);
    for (const t of plan.templates.filter((x) => x.kind !== 'active')) {
      const phase = plan.phases.find((ph) => t.week >= ph.weeks[0] && t.week <= ph.weeks[1]);
      if (phase?.blockPhase !== BLOCK_WEEKS[t.week - 1].phase) offBlock.push(`${goal}/${layout} week ${t.week}: phase ${phase?.blockPhase}`);
      for (const e of t.exercises) {
        const allowed = [blockSetCount(3, t.week, { goalPhase: goal }), blockSetCount(3, t.week, { goalPhase: goal, smallMuscle: true })];
        if (!allowed.includes(e.sets)) offBlock.push(`${goal}/${layout} week ${t.week} ${e.name}: ${e.sets} sets`);
      }
    }
    const wk = (week: number) => plan.templates.find((x) => x.week === week && x.kind !== 'active')!;
    const w4 = wk(4).exercises[0];
    const w5 = wk(5).exercises[0];
    const lo = (r: string) => parseInt(r.split('-')[0], 10);
    if (!(lo(w5.reps) < lo(w4.reps) || lo(w4.reps) <= 5)) offBlock.push(`${goal}/${layout}: heavier week reps ${w5.reps} not below ${w4.reps}`);
    const s6 = generatePlanWorkout(plan, wk(6).workoutNumber);
    const lastRir = s6.exercises[0].sets[s6.exercises[0].sets.length - 1].targetRir;
    if (s6.blockPhase !== 'realisation' || lastRir !== blockRir(6, goal).finalRir) offBlock.push(`${goal}/${layout}: week 6 session ${s6.blockPhase} RIR ${lastRir}`);
  }
  const smartWeek = (week: number) => generateSmartWorkoutSession('Push', [], SEED_EXERCISES, 'Normal', week, 'gym', [], 'Lean Bulk', 80, undefined, false);
  for (const week of [1, 4, 5, 6]) {
    const smart = smartWeek(week);
    const rir = smart.exercises[0].sets[smart.exercises[0].sets.length - 1].targetRir;
    if (smart.blockPhase !== BLOCK_WEEKS[week - 1].phase || rir !== blockRir(week).finalRir) offBlock.push(`standard split week ${week}: ${smart.blockPhase} RIR ${rir}`);
  }
  const peakSets = smartWeek(5).exercises.map((e) => e.sets.length);
  const lightSets = smartWeek(6).exercises.map((e) => e.sets.length);
  if (lightSets.some((n, i) => n !== Math.max(1, Math.round(peakSets[i] / 2)))) offBlock.push(`standard split lighter week sets ${lightSets.join(',')} vs heavier week ${peakSets.join(',')}`);
  assert(offBlock.length === 0, `Starter plans and standard split sessions follow the one training block (accumulation, intensification, realisation) (off-block: ${offBlock.join('; ') || 'none'})`);
  assert(MUSCLE_BUILDING_PLAN.phases.every((ph) => ph.blockPhase), 'The muscle plan\'s phases are tagged in the shared block model');
  // The Program page's week-by-week view reads the same block: names, rules, phase labels, position.
  const pageWeeks = buildPlanWeeks(starterPlans[0].plan, buildPlanOverview([], starterPlans[0].plan));
  const musclePageWeeks = buildPlanWeeks(MUSCLE_BUILDING_PLAN, buildPlanOverview([], MUSCLE_BUILDING_PLAN));
  assert(
    pageWeeks.length === 6 &&
      // No lifting data yet: week 1 is calibration; weeks 2–6 follow the block.
      pageWeeks[0].phaseLabel === BLOCK_PHASE_LABEL.calibration &&
      pageWeeks.slice(1).every((w, i) => w.rule === BLOCK_WEEKS[i + 1].rule && w.phaseLabel === BLOCK_PHASE_LABEL[BLOCK_WEEKS[i + 1].phase]) &&
      pageWeeks[0].status === 'current' &&
      pageWeeks.slice(1).every((w) => w.status === 'upcoming') &&
      musclePageWeeks.every((w) => w.rule === undefined && w.phaseLabel === MUSCLE_BUILDING_PLAN.phases.find((p) => p.phaseNumber === w.phaseNumber)?.shortName),
    'The Program page shows each week\'s phase and rule from the shared block, with week 1 as calibration for a new lifter (the muscle plan keeps its own phase names)'
  );
  // Responsive phase timing: suggestions only when two signals agree (or performance clearly falls),
  // one extension per run, skipping realisation only for a progressing new lifter.
  const timing = (o: Partial<Parameters<typeof assessBlockTiming>[0]>) =>
    assessBlockTiming({ activeWeek: 4, activeWeekStarted: true, sustainedLowRecovery: false, mainLiftTrends: [], alreadyExtended: false, newLifter: false, ...o })?.kind ?? 'none';
  const timingCases: [string, string, string][] = [
    ['trend rising', String(liftTrend([100, 102, 104])), 'rising'],
    ['trend falling (under 97% of best)', String(liftTrend([100, 104, 99])), 'falling'],
    ['trend flat', String(liftTrend([100, 100])), 'flat'],
    ['low recovery + 2 falling, week 4', timing({ sustainedLowRecovery: true, mainLiftTrends: ['falling', 'falling', 'rising'] }), 'early_realisation'],
    ['3 falling, no wearable', timing({ mainLiftTrends: ['falling', 'falling', 'falling'] }), 'early_realisation'],
    ['low recovery + 1 falling', timing({ sustainedLowRecovery: true, mainLiftTrends: ['falling', 'rising'] }), 'none'],
    ['week 2 never moves', timing({ activeWeek: 2, sustainedLowRecovery: true, mainLiftTrends: ['falling', 'falling', 'falling'] }), 'none'],
    ['all rising before week 5', timing({ activeWeek: 5, activeWeekStarted: false, mainLiftTrends: ['rising', 'rising'] }), 'extend_accumulation'],
    ['already extended', timing({ activeWeek: 5, activeWeekStarted: false, alreadyExtended: true, mainLiftTrends: ['rising', 'rising'] }), 'none'],
    ['week 5 already started', timing({ activeWeek: 5, activeWeekStarted: true, mainLiftTrends: ['rising', 'rising'] }), 'none'],
    ['new lifter rising before week 6', timing({ activeWeek: 6, activeWeekStarted: false, newLifter: true, mainLiftTrends: ['rising', 'rising'] }), 'skip_realisation'],
    ['experienced lifter keeps the deload', timing({ activeWeek: 6, activeWeekStarted: false, mainLiftTrends: ['rising', 'rising'] }), 'none'],
    ['low recovery keeps the deload', timing({ activeWeek: 6, activeWeekStarted: false, newLifter: true, sustainedLowRecovery: true, mainLiftTrends: ['rising', 'rising'] }), 'none'],
  ];
  const timingWrong = timingCases.filter(([, got, want]) => got !== want);
  assert(timingWrong.length === 0, `Phase timing changes follow the rules (${timingWrong.map(([n, g, w]) => `${n}: ${g} ≠ ${w}`).join('; ') || `${timingCases.length} cases`})`);
  const starter = starterPlans[0].plan;
  const timingProfile = { ...SAMPLE_DEMO_PROFILE, programType: starter.id } as UserProfile;
  const applied = applyCoachInterventionToState({
    intervention: {
      id: 'block-test',
      kind: 'block_timing',
      priority: 'high',
      surface: 'program',
      badgeLabel: 'Phase timing',
      title: 'Start realisation (deload) now',
      rationale: '',
      ctaLabel: 'Accept',
      coachPrompt: '',
      remainingAffectedCount: 3,
      totalAffectedCount: 3,
      affectedTitles: [],
      proposedChanges: [],
      blockMove: { kind: 'early_realisation', targetWeek: 6, targetWorkoutNumber: 21 },
    },
    profile: timingProfile,
    activeWorkout: generatePlanWorkout(starter, 13),
    workouts: generateSeedWorkouts(),
    biometrics: [],
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: 82,
    readinessState: 'Normal',
    trainingPlan: starter,
  });
  const movedProfile = { ...timingProfile, ...applied.updatedProfilePatch };
  assert(
    getNextProgramWorkoutNumber(generateSeedWorkouts(), starter, movedProfile.planCycleStarts, movedProfile.planStartWorkouts) === 21 &&
      applied.updatedActiveWorkout?.programWorkoutNumber === 21 &&
      'planCycleStarts' in applied.previousProfileSnapshot &&
      'planStartWorkouts' in applied.previousProfileSnapshot,
    'Accepting a phase-timing change moves the plan to that week (week 6 starts next) and keeps what undo needs'
  );

  // Imported training data (onboarding or later) means no calibration week: week 1 is accumulation
  // and its weights come from the athlete's own numbers.
  const strongCsv = [
    'Date;Workout Name;Duration;Exercise Name;Set Order;Weight (lbs);Reps;Distance;Seconds;Notes;Workout Notes;RPE',
    '2026-11-16 07:30:00;Lower Power;55m;Squat (Barbell);1;225;5;;;;;8',
    '2026-11-16 07:30:00;Lower Power;55m;Bench Press (Barbell);1;185;5;;;;;8',
  ].join('\n');
  const maxesSheet = ['Date,Exercise,Best 1RM,Weight,Reps', '2026-11-15,Barbell Bench Press,105,92.5,5'].join('\n');
  const importedFrom = (text: string) => mergeImportedWorkouts([], parseCompetitorCsv(text, { exerciseCatalog: SEED_EXERCISES, defaultWeightUnit: 'kg' }).workouts).merged;
  const sheetState = applySpreadsheetImportToState(
    { profile: NEW_USER_PROFILE, workouts: [], biometrics: [], exercises: SEED_EXERCISES },
    parseProgramSpreadsheet(PHASE_1_BT_SPREADSHEET_CSV, { exerciseCatalog: SEED_EXERCISES } as never),
    { activateProgram: true, importHistory: true }
  );
  const importSources: [string, WorkoutSession[]][] = [
    ['Strong history', importedFrom(strongCsv)],
    ['lift-maxes sheet', importedFrom(maxesSheet)],
    ['program spreadsheet with logged sets', sheetState.workouts],
  ];
  const firstWeek = (history: WorkoutSession[]) =>
    prepareSessionForAthlete(generatePlanWorkout(starter, 1), { history, bodyweightKg: 82, readinessState: 'Normal', gender: 'male', experienceLevel: 'experienced', unit: 'kg', isProgramPlan: true });
  const noData = firstWeek([]);
  const stillCalibrating = importSources.filter(([, h]) => h.length === 0 || isCalibrationWeek(h, starter) || firstWeek(h).blockPhase === 'calibration');
  const strongBench = firstWeek(importSources[0][1]).exercises.find((e) => e.exerciseId === 'ex-bench-press')?.sets.find((st) => st.setType === 'working')?.targetWeightKg;
  const guessedBench = noData.exercises.find((e) => e.exerciseId === 'ex-bench-press')?.sets.find((st) => st.setType === 'working')?.targetWeightKg;
  assert(
    noData.blockPhase === 'calibration' && stillCalibrating.length === 0 && strongBench !== undefined && strongBench !== guessedBench,
    `Importing training data skips calibration and week 1 starts from the athlete's numbers (still calibrating: ${stillCalibrating.map(([n]) => n).join(', ') || 'none'}; bench ${guessedBench} kg estimated → ${strongBench} kg from history)`
  );

  // Program → Phase → Week → Workout: on a plan, "this week" for sets per muscle is the plan week.
  // The Program page, the finish report, the knowledge graph, the coach's answer and its context agree.
  {
    const weekProfile = { ...NEW_USER_PROFILE, programType: 'starter_4day', goalPhase: 'Lean Bulk' } as UserProfile;
    const weekPlan = buildStarterPlan('Lean Bulk', 'lift4');
    const doneOn = (n: number) => {
      const s = generatePlanWorkout(weekPlan, n);
      const day = new Date(2026, 10, 2 + n * 2, 18, 0);
      return {
        ...s,
        id: `pw-${n}`,
        date: `2026-11-${String(2 + n * 2).padStart(2, '0')}`,
        completed: true,
        completedAt: day.toISOString(),
        planId: weekPlan.id,
        programWorkoutNumber: n,
        exercises: s.exercises.map((ex) => ({
          ...ex,
          sets: ex.sets.map((st) => ({ ...st, completed: true, actualReps: st.targetReps, actualRir: 2, actualWeightKg: st.targetWeightKg || 20 })),
        })),
      } as WorkoutSession;
    };
    const sixDone = [1, 2, 3, 4, 5, 6].map(doneOn);
    const pw = activePlanWeekVolume(weekProfile, sixDone, SEED_EXERCISES);
    const week2Logged = muscleVolumeBreakdownOf(sixDone.slice(4), SEED_EXERCISES);
    const week2Planned = plannedWeeklyMuscleSets(weekPlan.templates.filter((t) => t.week === 2), SEED_EXERCISES);
    const finishedWeek1 = sessionPlanWeekSets(sixDone[3], sixDone.slice(0, 3), SEED_EXERCISES);
    const week1Logged = muscleVolumeBreakdownOf(sixDone.slice(0, 4), SEED_EXERCISES);
    const weekKg = buildAthleteKnowledgeGraph(sixDone, [], SEED_EXERCISES, weekProfile, calculateWeeklyMuscleVolume(sixDone, SEED_EXERCISES) as Record<string, number>);
    const chest = weekKg.muscleProfiles.find((m) => m.muscleKey === 'Chest');
    const chestAnswer = answerWeeklySets('how many chest sets this week', weekKg);
    const weekEnvelope = buildContextEnvelope({
      profile: weekProfile,
      activeWorkout: generatePlanWorkout(weekPlan, 7),
      workouts: sixDone,
      biometrics: [],
      exerciseCatalog: SEED_EXERCISES,
      bodyweightEmaKg: 82,
      readinessState: 'Normal',
      weeklyVolume: calculateWeeklyMuscleVolume(sixDone, SEED_EXERCISES) as Record<string, number>,
    });
    const envChest = weekEnvelope.working_state.program.week_muscle_sets?.find((m) => m.startsWith('Chest '));
    assert(
      pw?.week === 2 &&
        pw.loggedSets.Chest.total === week2Logged.Chest.total &&
        pw.loggedSets.Chest.total > 0 &&
        pw.plannedSets.Chest === week2Planned.Chest &&
        finishedWeek1?.week === 1 &&
        finishedWeek1.loggedSets.Chest.total === week1Logged.Chest.total &&
        chest?.weeklySets === pw.loggedSets.Chest.total &&
        chest?.plannedSets === pw.plannedSets.Chest &&
        chest?.planWeek === 2 &&
        chestAnswer.includes(`${pw.loggedSets.Chest.total} of ${pw.plannedSets.Chest} planned sets in week 2`) &&
        envChest === `Chest ${pw.loggedSets.Chest.total}/${pw.plannedSets.Chest}` &&
        weekEnvelope.working_state.program.phase_purpose === 'building volume' &&
        /four weeks building volume, a heavier week, then a deload week/.test(weekEnvelope.working_state.program.plan_shape ?? ''),
      `Sets per muscle follow the plan week everywhere: page ${pw?.loggedSets.Chest.total}/${pw?.plannedSets.Chest} in week ${pw?.week}, finish report week ${finishedWeek1?.week}, knowledge graph ${chest?.weeklySets}/${chest?.plannedSets}, coach "${chestAnswer.split('\n')[0]}", context "${envChest}"`
    );
  }

  const trainedWeeks = buildPlanWeeks(starterPlans[0].plan, buildPlanOverview(generateSeedWorkouts(), starterPlans[0].plan));
  assert(trainedWeeks[0].phaseLabel === BLOCK_PHASE_LABEL.accumulation, `An athlete with earlier training data skips calibration (week 1: ${trainedWeeks[0].phaseLabel})`);

  // A lighter week keeps last week's weights and never becomes the anchor for the next block.
  const lbPlan = buildStarterPlan('Lean Bulk', 'lift3_active1');
  const w5t = lbPlan.templates.find((t) => t.week === 5 && t.kind !== 'active')!;
  const w6t = lbPlan.templates.find((t) => t.week === 6 && t.kind !== 'active' && t.title === w5t.title)!;
  const doneSession = (wkt: typeof w5t, date: string, kg: number) => {
    const s = generatePlanWorkout(lbPlan, wkt.workoutNumber);
    return {
      ...s,
      id: `blk-${date}`,
      date,
      completed: true,
      completedAt: `${date}T10:00:00.000Z`,
      exercises: s.exercises.map((e) => ({ ...e, sets: e.sets.map((st) => ({ ...st, completed: true, actualWeightKg: kg, targetWeightKg: kg, actualReps: e.minReps, actualRir: st.targetRir })) })),
    };
  };
  const heavy = doneSession(w5t, '2026-11-20', 100);
  const light = doneSession(w6t, '2026-11-24', 100);
  const anchor = findLastCompletedExerciseSession(heavy.exercises[0].exerciseId, [light, heavy]);
  const lighter = prepareSessionForAthlete(generatePlanWorkout(lbPlan, w6t.workoutNumber), {
    history: [heavy],
    bodyweightKg: 82,
    readinessState: 'Normal',
    gender: 'male',
    experienceLevel: 'intermediate',
    unit: 'kg',
    isProgramPlan: true,
  });
  const lighterKg = lighter.exercises[0].sets.find((st) => st.setType === 'working')?.targetWeightKg;
  assert(
    anchor?.date === '2026-11-20' && lighterKg === 100,
    `A lighter week keeps the last normal week's weight (got ${lighterKg} kg) and is never the anchor for the next weights (anchor ${anchor?.date})`
  );

  // Weekly volume: the starter plans give every muscle they train the new-lifter range over the
  // A/B rotation, and no plan week passes maximum recoverable volume.
  const volumeGaps: string[] = [];
  for (const { goal, layout, plan } of starterPlans) {
    const weeks = planWeeklyVolume(plan);
    for (let w = 1; w <= 3; w++) {
      // Weeks 2–5 (accumulation and heavier week), averaged over each two-week rotation.
      for (const k of PLAN_VOLUME_MUSCLES) {
        const lm = HYPERTROPHY_VOLUME_LANDMARKS[k];
        const avg = ((weeks[w][k] ?? 0) + (weeks[w + 1][k] ?? 0)) / 2;
        if (lm.mv > 0 && avg < lm.mv) volumeGaps.push(`${goal}/${layout} weeks ${w + 1}–${w + 2} ${k} ${avg} < ${lm.mv}`);
        if (avg > lm.mrv) volumeGaps.push(`${goal}/${layout} weeks ${w + 1}–${w + 2} ${k} ${avg} > MRV ${lm.mrv}`);
      }
    }
    // Week 6 against the week with the same A/B rotation (week 4), and against the heavier week.
    for (const k of PLAN_VOLUME_MUSCLES) if ((weeks[5][k] ?? 0) > 0 && (weeks[5][k] ?? 0) >= Math.max(weeks[3][k] ?? 0, weeks[4][k] ?? 0)) volumeGaps.push(`${goal}/${layout} lighter week ${k} not lighter`);
  }
  const musclePlanVolume = planWeeklyVolume(MUSCLE_BUILDING_PLAN);
  const untrained = PLAN_VOLUME_MUSCLES.filter((k) => HYPERTROPHY_VOLUME_LANDMARKS[k].mv > 0 && musclePlanVolume.every((v) => (v[k] ?? 0) <= 1));
  const undeclaredUntrained = untrained.filter((k) => !MUSCLE_BUILDING_PLAN.volumeNotes?.muscles.includes(k));
  assert(volumeGaps.length === 0, `Starter plans meet the new-lifter weekly-set range for every muscle and stay under maximum recoverable volume (gaps: ${volumeGaps.join('; ') || 'none'})`);
  assert(undeclaredUntrained.length === 0, `The muscle plan declares every muscle it leaves untrained (undeclared: ${undeclaredUntrained.join(', ') || 'none'})`);
  const newLifterKg = buildAthleteKnowledgeGraph(generateSeedWorkouts(), generateSeedBiometrics(), SEED_EXERCISES, { ...SAMPLE_DEMO_PROFILE, programType: 'starter_6wk', experienceLevel: 'new' } as UserProfile);
  const pushyAdvice = newLifterKg.muscleProfiles.filter((m) => /Add 2–3 sets/.test(m.recommendation));
  assert(pushyAdvice.length === 0, `On a plan, weekly-volume advice follows the plan instead of telling the athlete to add sets (${pushyAdvice.map((m) => m.displayName).join(', ') || 'none'})`);
  const offPlanStatus = newLifterKg.muscleProfiles.filter((m) => m.plannedSets === undefined || m.volumeStatus === 'below' || m.volumeStatus === 'above');
  assert(offPlanStatus.length === 0, `On a plan, every muscle's weekly status is judged against the plan's week (${offPlanStatus.map((m) => `${m.displayName} ${m.volumeStatus}`).join(', ') || 'all plan-based'})`);

  // 5. AGENTS.md only names code that exists, so neither tool follows a dead pointer.
  const agentsMd = fs.readFileSync(path.join(process.cwd(), 'AGENTS.md'), 'utf8');
  const named = [...new Set((agentsMd.match(/`([A-Za-z_][A-Za-z0-9_]{5,})`/g) || []).map((m) => m.slice(1, -1)))];
  const notCode = new Set(['bundleRelease', 'READ_EXERCISE', 'tabular', 'treise_activities_v1', 'client_secret', 'LanguageModel', 'headstrong_']);
  const missing = named.filter(
    (n) => !notCode.has(n) && /[a-z][A-Z]|^[A-Z][A-Z_]{4,}$/.test(n) && filesDeclaring(n, files).length === 0 &&
      !files.some((f) => new RegExp(`\\b${n}\\??:\\s`).test(fs.readFileSync(path.join(process.cwd(), f), 'utf8'))) &&
      !/[A-Z_]{5,}_(SECRET|KEY)$/.test(n)
  );
  assert(missing.length === 0, `Every function or constant named in AGENTS.md exists (missing: ${missing.join(', ') || 'none'})`);
}

/** Source files (not tests) under src/ and api/, repo-relative. */
export function listSourceFiles(root: string = process.cwd()): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (e.name === '__tests__' || e.name === 'node_modules') continue;
        walk(full);
      } else if (/\.(ts|tsx)$/.test(e.name)) {
        out.push(path.relative(root, full).replace(/\\/g, '/'));
      }
    }
  };
  walk(path.join(root, 'src'));
  walk(path.join(root, 'api'));
  return out;
}

/** Files that declare `name` as a function, const, let, class, interface or type. */
export function filesDeclaring(name: string, files: string[], root: string = process.cwd()): string[] {
  const re = new RegExp(`(?:function|const|let|var|class|interface|type)\\s+${name}\\b`);
  return files.filter((f) => re.test(fs.readFileSync(path.join(root, f), 'utf8')));
}
