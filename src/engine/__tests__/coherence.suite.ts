/**
 * Suite 85. Coherence: behaviour checks from docs/COHERENCE_PLAN.md.
 * Each section proves a rule has one owner and that the owner behaves correctly, by running code
 * rather than searching source text.
 */
import * as fs from 'fs';
import * as path from 'path';
import { classifySafetySignal, needsSafetyReply } from '../safetySignals';
import { UserProfile } from '../types';
import { CANONICAL_ARCHITECTURE_REGISTRY } from '../governance';
import {
  buildCoachSystemPrompt,
  buildSafetyResponse,
  COACH_SYSTEM_PROMPT_MAX_CHARS,
} from '../../services/aiAssistantService';
import {
  SAMPLE_DEMO_PROFILE,
  SEED_EXERCISES,
  createTodaysActiveWorkout,
  generateSeedBiometrics,
  generateSeedWorkouts,
} from '../../services/seedData';
import { calculateWeeklyMuscleVolume } from '../../services/storage';
import { pickSafeReplacement, rankSwapRecommendations } from '../../services/swapRecommendations';
import { answerSwapWithOptions, findExerciseNamed } from '../../services/coachAnswers';
import { ACTIONS, OBJECT_MODEL, actionFor, messageAllowsActions, schemaProblems } from '../objectModel';
import { COACH_TOOL_DECLARATIONS, executeCoachToolCall } from '../../services/coachTools';
import { OOUX_OBJECT_SCHEMAS, buildContextEnvelope } from '../../services/coachContextEnvelope';
import { swapExerciseInWorkout } from '../../services/sessionPreparation';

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
  { text: "I can't breathe properly", level: 'urgent' },
  { text: 'no chest pain, just tired', level: 'none' },
  { text: 'pains in my knee when I squat', level: 'pain' },
  { text: 'my shoulder is pinching when I press', level: 'pain' },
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
  { text: 'I love the muscle burn', level: 'none' },
  { text: 'I pull a sled on fridays', level: 'none' },
  { text: 'back squats felt heavy', level: 'none' },
  { text: "it doesn't hurt anymore", level: 'none' },
  { text: 'my quads are sore', level: 'discomfort' },
  { text: 'hips feel tight', level: 'discomfort' },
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
      messageAllowsActions('Swap the bench press') &&
      messageAllowsActions('Can you swap the bench press?') &&
      messageAllowsActions('I only have 30 minutes, shorten it'),
    'Questions never run actions; requests (including polite ones) do'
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
