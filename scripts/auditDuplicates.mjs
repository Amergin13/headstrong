#!/usr/bin/env node
/**
 * npm run audit:duplicates: finds a rule written twice before it ships.
 *
 *   1. Same name, two homes: a top-level function or constant declared in more than one source file.
 *   2. Same body, two names: functions whose bodies are identical once whitespace and names are ignored.
 *   3. Unused exports: an export no other file (tests included) imports.
 *   4. Solo fields: a UserProfile field the app saves (onboarding, settings) that no feature reads.
 *   5. Same pattern twice: a word-matching regex (40+ characters) written out in two places. A rule
 *      for reading what the athlete typed lives once (COACH_INTENTS, EVERYDAY_LIFT_NAMES,
 *      SUMMARY_CLAIM_RULES, WEIGHT_WITH_UNIT) and is imported.
 *   6. Rebuilt derived facts: a builder the athlete graph already runs (goals, the goal's expectation,
 *      the plan's verdict, the body profile, the graph itself) called outside the files allowed below. Screens, the coach and
 *      its services read those facts from the one graph App.tsx builds.
 *   7. Second write paths: a step of a workout change (carrying a set forward, recalibrating after
 *      set 1, rebuilding a swapped exercise) called outside the shared function that performs the
 *      action, so a tap and a typed request can never change the workout in two ways.
 *   8. Direct data writes: a setter of the athlete's saved data (profile, workouts, readings,
 *      activities, today's workout) called outside App.tsx's commit(by, …), which names the declared
 *      action or event (ACTIONS, SCREEN_ACTIONS, SYSTEM_EVENTS) behind every change.
 *
 * Owners live in CANONICAL_ARCHITECTURE_REGISTRY (src/engine/governance.ts); suite 85 enforces their
 * ownedSymbols and forbiddenPatterns. This audit catches what is not registered yet. Exit code 1 on any
 * finding not listed in ALLOWED below, so it can gate CI.
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const SOURCE_DIRS = ['src', 'api'];
const REFERENCE_DIRS = ['src', 'api', 'tests', 'scripts'];
const REFERENCE_ROOT_FILES = ['vite.config.ts', 'embed.html', 'index.html', 'design-system.html'];

/**
 * Names that are meant to exist in several files, each with why. Keep this list short: a new entry
 * needs a reason a reviewer would accept, never "it was already there".
 */
const ALLOWED = {
  sameName: {
    // React component-local helpers named by role, not shared rules.
    Row: 'local layout component', Label: 'local layout component', Section: 'local layout component',
    // Each serverless function exports its own Vercel handler.
    handler: 'Vercel entry point per file', config: 'Vercel per-function config',
    // Test seams.
    reset: 'module-local test reset',
  },
  soloField: {
    whoopClientSecret: 'declared only so the storage migration can delete old copies (secrets never live in the client)',
    authProvider: 'account metadata kept with the saved account and backups',
    lastLoginAt: 'account metadata kept with the saved account and backups',
  },
  unusedExport: new Set([
    // Vercel entry points and config.
    'default', 'config',
  ]),
};

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, out);
    else if (/\.(ts|tsx|mjs|js)$/.test(e.name) && !e.name.endsWith('.d.ts')) out.push(path.relative(ROOT, full));
  }
  return out;
}

const isTest = (f) => f.includes('__tests__') || f.startsWith('tests/');
const sources = SOURCE_DIRS.flatMap((d) => walk(d)).filter((f) => !isTest(f) && /\.(ts|tsx)$/.test(f));
const references = [...REFERENCE_DIRS.flatMap((d) => walk(d)), ...REFERENCE_ROOT_FILES.filter((f) => fs.existsSync(f))];
const text = new Map(references.map((f) => [f, fs.readFileSync(f, 'utf8')]));
for (const f of sources) if (!text.has(f)) text.set(f, fs.readFileSync(f, 'utf8'));

// Top-level declarations only (column 0), so locals inside functions never count.
const DECL = /^(export\s+)?(?:async\s+)?(?:function\s+([A-Za-z_$][\w$]*)|const\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(\(|async\s*\(|function\b|[A-Za-z_$][\w$]*\s*=>))/gm;

const declsByName = new Map();
const bodies = new Map();
for (const f of sources) {
  const src = text.get(f);
  for (const m of src.matchAll(DECL)) {
    const name = m[2] || m[3];
    if (!name) continue;
    if (!declsByName.has(name)) declsByName.set(name, new Set());
    declsByName.get(name).add(f);
    // Body: from the match to the first line that closes at column 0 (functions) or the statement end.
    const start = m.index;
    const rest = src.slice(start);
    const end = m[2] ? rest.search(/\n\}\n/) + 3 : rest.search(/;\n/) + 2;
    if (end <= 2) continue;
    const body = rest.slice(0, end);
    const normalized = body
      .replace(/\/\/.*$/gm, '')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^(export\s+)?(async\s+)?(function\s+|const\s+)[\w$]+/, '')
      .replace(/\s+/g, '');
    if (normalized.length < 60) continue; // one-liners like `x => x * 2` are not worth a module
    if (!bodies.has(normalized)) bodies.set(normalized, []);
    bodies.get(normalized).push(`${f}#${name}`);
  }
}

const findings = [];
for (const [name, files] of declsByName) {
  if (files.size < 2 || ALLOWED.sameName[name]) continue;
  findings.push(`Same name, two homes: ${name} in ${[...files].join(', ')}`);
}
for (const [, where] of bodies) {
  const files = new Set(where.map((w) => w.split('#')[0]));
  if (files.size < 2) continue;
  findings.push(`Same body, two names: ${where.join(' = ')}`);
}

// Same pattern twice: long word-matching regex literals written out in more than one place.
const REGEX_LITERAL = /\/((?:\\\/|\[[^\]\n]*\]|[^\/\n\[])+)\/[gimsuy]*/g;
const patterns = new Map();
for (const f of sources) {
  const src = text.get(f);
  for (const m of src.matchAll(REGEX_LITERAL)) {
    const body = m[1];
    if (body.length < 40 || !/\\b|\\s/.test(body)) continue;
    if (!patterns.has(body)) patterns.set(body, []);
    patterns.get(body).push(`${f}:${src.slice(0, m.index).split('\n').length}`);
  }
}
for (const [body, where] of patterns) {
  if (where.length < 2) continue;
  findings.push(`Same pattern twice: /${body.slice(0, 60)}${body.length > 60 ? '…' : ''}/ at ${where.join(', ')}`);
}

// Rebuilt derived facts: who may call the builders the graph already runs, each exception with its reason.
const GRAPH_BUILDERS = {
  buildAthleteKnowledgeGraph: {
    'src/App.tsx': 'builds the one graph and passes it down',
    'src/engine/knowledgeGraph.ts': 'knowledgeGraphFor: the fallback for tests, the embed and the design-system page',
  },
  buildBodyCompositionKnowledgeGraph: { 'src/engine/knowledgeGraph.ts': 'the graph\'s bodyComposition' },
  buildGoalExpectationProfile: {
    'src/engine/knowledgeGraph.ts': 'the graph\'s goalExpectation',
    'src/services/athleteGoals.ts': 'its own fallback when a caller passes no expectation',
  },
  buildPlanGoalStory: {
    'src/services/athleteGoals.ts': 'buildActivePlanGoalStory, the graph\'s planGoalStory',
    'src/components/program/ProgramPlanView.tsx': 'only for a plan other than the active one',
  },
  buildStepsSummary: { 'src/engine/knowledgeGraph.ts': 'the graph\'s stepsSummary' },
  buildWhoopSummary: { 'src/engine/knowledgeGraph.ts': 'the graph\'s whoopSummary' },
  buildAthleteGoals: {
    'src/engine/knowledgeGraph.ts': 'the graph\'s goals',
    'src/services/coachContext.ts': 'only when no graph was passed (tests, the embed)',
    'src/services/workoutFinish.ts': 'goals before and after the workout being finished, compared like for like',
    'src/designSystem/showcaseFixtures.ts': 'design-system sample data',
  },
};
for (const [builder, allowed] of Object.entries(GRAPH_BUILDERS)) {
  const call = new RegExp(`\\b${builder}\\(`);
  for (const f of sources) {
    if (allowed[f]) continue;
    const lines = text.get(f).split('\n').filter((l) => call.test(l) && !/^\s*(\/\/|\*)/.test(l) && !/function\s+\w+\(/.test(l));
    if (lines.length) findings.push(`Rebuilt derived fact: ${f} calls ${builder}; read it from the app's graph (knowledgeGraph.${builder === 'buildAthleteGoals' ? 'goals' : builder === 'buildGoalExpectationProfile' ? 'goalExpectation' : builder === 'buildBodyCompositionKnowledgeGraph' ? 'bodyComposition' : builder === 'buildPlanGoalStory' ? 'planGoalStory' : builder === 'buildStepsSummary' ? 'stepsSummary' : builder === 'buildWhoopSummary' ? 'whoopSummary' : '…'}) or use knowledgeGraphFor`);
  }
}

// One write path: the steps inside a workout change run only inside the shared function that performs
// the action (ACTIONS performedBy, sessionPreparation.ts), never in a screen or a coach tool directly.
const WRITE_STEPS = {
  carryLoggedSetForward: { 'src/engine/loadPersonalization.ts': 'its home', 'src/services/sessionPreparation.ts': 'recordSetUpdate' },
  recalibrateSetsAfterSet1: { 'src/engine/continuityEngine.ts': 'its home', 'src/services/sessionPreparation.ts': 'recordSetUpdate' },
  buildSwappedSessionExercises: { 'src/services/sessionPreparation.ts': 'swapExerciseInWorkout' },
};
for (const [step, allowed] of Object.entries(WRITE_STEPS)) {
  const call = new RegExp(`\\b${step}\\(`);
  for (const f of sources) {
    if (allowed[f]) continue;
    const lines = text.get(f).split('\n').filter((l) => call.test(l) && !/^\s*(\/\/|\*)/.test(l) && !/function\s+\w+\(/.test(l));
    if (lines.length) findings.push(`Second write path: ${f} calls ${step}; call the action's shared function (performedBy in ACTIONS) instead`);
  }
}

// One way to change saved data: App.tsx's commit(by, …) names the declared action or event
// (ACTIONS, SCREEN_ACTIONS, SYSTEM_EVENTS in objectModel.ts) for every write. No setter of the
// athlete's data is called anywhere else, except where a writer bound to one declared source is used.
const DATA_SETTER = /\bset(?:Profile|Workouts|Biometrics|Activities|ActiveWorkout)\(/;
const SETTER_ALLOWED = {
  'src/hooks/useWearableSync.ts': "calls the writers App.tsx binds to 'wearable_sync' (writersFor)",
  'src/hooks/useActivitySync.ts': "calls the writers App.tsx binds to 'activity_sync' (writersFor)",
  'src/embed/main.tsx': "the website embed's example athlete, in memory only and cut off from storage",
};
for (const f of sources) {
  if (SETTER_ALLOWED[f]) continue;
  const lines = text.get(f).split('\n').filter((l) => DATA_SETTER.test(l) && !/^\s*(\/\/|\*)/.test(l));
  if (lines.length) findings.push(`Direct data write: ${f} calls ${lines[0].trim().slice(0, 60)}; use commit(by, …) with a declared ACTIONS, SCREEN_ACTIONS or SYSTEM_EVENTS id`);
}

// Unused exports (named exports no other file mentions).
const EXPORT = /^export\s+(?:async\s+)?(?:function|const|class|interface|type|enum)\s+([A-Za-z_$][\w$]*)/gm;
const tokenCounts = new Map();
for (const [f, src] of text) {
  const counts = new Map();
  for (const t of src.match(/[A-Za-z_$][\w$]*/g) ?? []) counts.set(t, (counts.get(t) ?? 0) + 1);
  tokenCounts.set(f, counts);
}
for (const f of sources) {
  if (f.startsWith('api/') && !f.startsWith('api/_lib/')) continue; // Vercel routes are entry points
  for (const m of text.get(f).matchAll(EXPORT)) {
    const name = m[1];
    if (ALLOWED.unusedExport.has(name)) continue;
    const self = (tokenCounts.get(f).get(name) ?? 0) - 1;
    let others = 0;
    for (const [g, counts] of tokenCounts) if (g !== f) others += counts.get(name) ?? 0;
    if (others === 0 && self === 0) findings.push(`Unused export: ${name} in ${f}`);
  }
}

// Solo fields: saved on the profile, read by nothing but the places that write or store it.
const PROFILE_WRITERS = new Set([
  'src/engine/types.ts',
  'src/components/onboarding/OnboardingModal.tsx',
  'src/services/storage.ts',
  'src/services/seedData.ts',
  'src/designSystem/showcaseFixtures.ts',
  'src/localTest/testScenarios.ts',
]);
const profileType = /export interface UserProfile \{([\s\S]*?)\n\}/.exec(fs.readFileSync('src/engine/types.ts', 'utf8'));
for (const [, field] of (profileType?.[1] ?? '').matchAll(/^ {2}(\w+)\??:/gm)) {
  if (ALLOWED.soloField[field]) continue;
  const read = new RegExp(`\\.${field}\\b|\\b${field}\\s*[,}]|\\{\\s*${field}\\b`);
  const readers = sources.filter((f) => !PROFILE_WRITERS.has(f) && read.test(text.get(f)));
  if (readers.length === 0) findings.push(`Solo field: UserProfile.${field} is saved but no feature reads it`);
}

if (findings.length === 0) {
  console.log(`audit:duplicates passed: ${sources.length} source files, no rule or pattern written twice, no unused exports, no solo profile fields.`);
  process.exit(0);
}
console.log(`audit:duplicates found ${findings.length} issue(s). Extend the owner in CANONICAL_ARCHITECTURE_REGISTRY instead of writing a second copy:\n`);
for (const f of findings.sort()) console.log(`  ✗ ${f}`);
process.exit(1);
