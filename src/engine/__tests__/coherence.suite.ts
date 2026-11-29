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
import { calculateWeeklyMuscleVolume } from '../../services/storage';
import { pickSafeReplacement, rankSwapRecommendations, swapMovementFitIssues } from '../../services/swapRecommendations';
import { answerSwapWithOptions, findExerciseNamed } from '../../services/coachAnswers';
import { ACTIONS, OBJECT_MODEL, actionFor, messageAllowsActions, schemaProblems } from '../objectModel';
import { COACH_TOOL_DECLARATIONS, executeCoachToolCall } from '../../services/coachTools';
import { OOUX_OBJECT_SCHEMAS, buildContextEnvelope } from '../../services/coachContextEnvelope';
import { swapExerciseInWorkout } from '../../services/sessionPreparation';
import { AUDIT_HOME_KIT, SwapAuditRow, auditAllSwaps, priorityRows } from './swapAudit.support';
import { getMovementVectorId, getRelatedSwapAlternatives } from '../progression';
import { buildAthleteKnowledgeGraph, clearKnowledgeGraphCache, getExerciseBiomechanicalMeta } from '../knowledgeGraph';
import { detectCoachInterventions } from '../../services/coachInterventions';
import { deriveContraindicationEdges } from '../../services/coachContextEnvelope';
import { createEmptyThreadMemory, resolveExerciseReference } from '../../services/coachPersonalization';
import { localDateString } from '../../utils/date';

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
