#!/usr/bin/env node
// Checks the coach use-case map (references/coach-use-cases.json) against the app's own code, then
// writes references/coach-use-cases.md from it.
// Usage: node .claude/skills/content-design/scripts/check-use-cases.mjs
//
// Checks:
// - 100 cases, unique ids, every object an OBJECT_MODEL type, every route a known route.
// - Every action an ACTIONS id, with the confirmation ACTIONS gives it; action and confirm routes name one.
// - Action and confirm requests are ones messageAllowsActions lets run; questions on answer routes are not.
// - Safety cases are caught by classifySafetySignal; no other case is.
// - Every reply and no-data reply passes the voice gates (the same checks as check-copy.mjs), 140 words at most.
// - 1-3 next steps per case (none only for an urgent stop), each leading to a case that exists, none repeating
//   what the athlete just said; every case is reached from another case, so conversations can run on.
import { execSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../../../..');
const dataPath = resolve(here, '../references/coach-use-cases.json');
const mdPath = resolve(here, '../references/coach-use-cases.md');
const out = mkdtempSync(join(tmpdir(), 'treise-cases-'));
const entries = [
  'src/engine/contentStrategy.ts',
  'src/services/coachPersonalization.ts',
  'src/services/factChecks.ts',
  'src/engine/objectModel.ts',
  'src/engine/safetySignals.ts',
];
try {
  execSync(
    `npx tsc ${entries.join(' ')} --rootDir src --outDir ${out} --module commonjs --target es2020 --moduleResolution node --skipLibCheck --esModuleInterop --resolveJsonModule`,
    { cwd: repo, stdio: ['ignore', 'ignore', 'inherit'] }
  );
} catch {
  // Type errors elsewhere in the tree still emit JavaScript; carry on if the files exist.
}
writeFileSync(join(out, 'package.json'), '{"type":"commonjs"}');
const require = createRequire(join(out, 'index.js'));
const { runReadAloudQaGate, anatomyJargonIn, drawsVisualInText } = require(join(out, 'engine/contentStrategy.js'));
const { checkSummaryVoiceGuidelines, coachReplyVoiceIssues, COACH_OFFERS } = require(join(out, 'services/coachPersonalization.js'));
const { clinicalAdviceIn } = require(join(out, 'services/factChecks.js'));
const { OBJECT_MODEL, ACTIONS, messageAllowsActions } = require(join(out, 'engine/objectModel.js'));
const { classifySafetySignal } = require(join(out, 'engine/safetySignals.js'));

const data = JSON.parse(readFileSync(dataPath, 'utf8'));
const cases = data.cases;
const byId = new Map(cases.map((c) => [c.id, c]));
const problems = [];
const fail = (id, msg) => problems.push(`${id}: ${msg}`);

// A reply that ends with one of the app's own offers (COACH_OFFERS) may end with that question: a "yes" carries it out.
const endsWithOffer = (text) => Object.values(COACH_OFFERS).some((o) => text.trim().endsWith(o));
const voiceProblems = (text) =>
  [
    ...runReadAloudQaGate(text).violations,
    endsWithOffer(text) ? null : checkSummaryVoiceGuidelines(text),
    ...coachReplyVoiceIssues(text),
    anatomyJargonIn(text) && `anatomy jargon ("${anatomyJargonIn(text)}")`,
    clinicalAdviceIn(text) && `medical advice ("${clinicalAdviceIn(text)}")`,
    drawsVisualInText(text) && 'draws a chart or table in text',
    text.split(/\s+/).length > 140 && 'over 140 words',
  ].filter(Boolean);

if (cases.length !== 100) fail('all', `${cases.length} cases, expected 100`);
if (byId.size !== cases.length) fail('all', 'duplicate ids');

const reached = new Set();
for (const c of cases) {
  if (!OBJECT_MODEL[c.object]) fail(c.id, `object "${c.object}" is not in OBJECT_MODEL`);
  if (!data.routes[c.route]) fail(c.id, `route "${c.route}" is not a known route`);
  if (!Array.isArray(c.says) || c.says.length === 0) fail(c.id, 'no example message');

  // Actions match the object model.
  const action = c.action ? ACTIONS.find((a) => a.id === c.action) : undefined;
  if (c.action && !action) fail(c.id, `action "${c.action}" is not in ACTIONS`);
  if ((c.route === 'action' || c.route === 'confirm') && !c.action && !/SYSTEM_EVENTS/.test(c.handledBy)) fail(c.id, `${c.route} route names no action`);
  if (action && c.confirm && action.confirmation !== c.confirm) fail(c.id, `confirm "${c.confirm}" but ACTIONS says "${action.confirmation}"`);
  if (c.route === 'confirm' && action && action.confirmation !== 'confirm') fail(c.id, `confirm route but ${c.action} applies with undo`);

  // Routing matches what the app does with the first phrasing.
  const first = c.says[0];
  const signal = classifySafetySignal(first);
  const caught = signal.level !== 'none' && signal.level !== 'discomfort';
  if (c.route === 'safety' && !caught) fail(c.id, `"${first}" is not caught by classifySafetySignal (level ${signal.level})`);
  if (c.route !== 'safety' && caught) fail(c.id, `"${first}" is caught by classifySafetySignal (${signal.level}) but routed to ${c.route}`);
  if ((c.route === 'action' || c.route === 'confirm') && c.action && !messageAllowsActions(first)) fail(c.id, `"${first}" is a question, so no action may run on it`);
  if ((c.route === 'answer' || c.route === 'model') && /\?\s*$/.test(first) && messageAllowsActions(first)) fail(c.id, `"${first}" is a question but messageAllowsActions would let a tool run`);

  // Replies pass the voice gates.
  if (c.route !== 'safety' && !c.reply) fail(c.id, 'no reply');
  if (c.offer && !COACH_OFFERS[c.offer]) fail(c.id, `offer "${c.offer}" is not in COACH_OFFERS`);
  if (c.offer && !c.reply.trim().endsWith(COACH_OFFERS[c.offer])) fail(c.id, `reply must end with the COACH_OFFERS.${c.offer} text so a yes carries it out`);
  for (const [field, text] of [['reply', c.reply], ['noData', c.noData]]) {
    if (!text) continue;
    for (const p of voiceProblems(text)) fail(c.id, `${field}: ${p}`);
  }

  // Next steps keep the conversation going.
  const next = c.next ?? [];
  const urgent = c.route === 'safety' && signal.level === 'urgent';
  if (!urgent && (next.length < 1 || next.length > 3)) fail(c.id, `${next.length} next steps, expected 1-3`);
  if (urgent && next.length > 0) fail(c.id, 'an urgent stop offers no next steps');
  for (const n of next) {
    if (!byId.has(n.to)) fail(c.id, `next step "${n.label}" leads to missing case ${n.to}`);
    if (n.prompt.trim().toLowerCase() === first.trim().toLowerCase() && n.to !== c.id) fail(c.id, `next step "${n.label}" repeats what the athlete said`);
    if (n.label.split(/\s+/).length > 6) fail(c.id, `next step label "${n.label}" is over 6 words`);
    for (const p of runReadAloudQaGate(n.label).violations) fail(c.id, `next step "${n.label}": ${p}`);
    if (n.to !== c.id) reached.add(n.to);
  }
}
for (const c of cases) if (!reached.has(c.id) && !c.entry) fail(c.id, 'no other case leads here and it is not marked as an entry (a message athletes open with)');

rmSync(out, { recursive: true, force: true });

if (problems.length) {
  console.log(`✗ ${problems.length} problem${problems.length === 1 ? '' : 's'}`);
  for (const p of problems) console.log(`  - ${p}`);
  process.exit(1);
}

// Write the readable version.
const routeCounts = Object.fromEntries(Object.keys(data.routes).map((r) => [r, cases.filter((c) => c.route === r).length]));
const objects = [...new Set(cases.map((c) => c.object))];
const groups = [...new Set(cases.map((c) => c.group))];
const esc = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
let md = `# AI coach: the 100 most likely conversations\n\n`;
md += `Generated from \`coach-use-cases.json\` by \`scripts/check-use-cases.mjs\`, which checks every case against the code first. Edit the JSON, never this file.\n\n`;
md += `${data.about}\n\n`;
md += `## How to read a case\n\n`;
md += `- **Says:** what the athlete types (first phrasing is the one checked).\n`;
md += `- **Route:** how the coach handles it. ${Object.entries(data.routes).map(([r, d]) => `\`${r}\` (${routeCounts[r]}): ${d}`).join(' ')}\n`;
md += `- **Object / action:** the OOUX object it is about and the \`ACTIONS\` id it runs, if any.\n`;
md += `- **Reply:** the answer with the athlete's data, then **No data:** the answer before there is any.\n`;
md += `- **Entry:** marked cases are messages athletes open a conversation with; every other case is reached by a next step.\n`;
md += `- **Gap in the app today:** where the app does not yet behave as the case describes.\n`;
md += `- **Next:** 1–3 suggested next steps. Each leads to another case (→ id), so a conversation can carry on for several turns without a fixed menu.\n\n`;
md += `Objects covered: ${objects.join(', ')}.\n\n`;
md += `## Rules every case follows\n\n`;
md += `1. The answer comes first, from the athlete's data, in at most about 140 words.\n`;
md += `2. Questions never change data. Requests run one action, answered in one line plus a receipt card with undo; wide changes ask first.\n`;
md += `3. Pain, injury, warning symptoms and conditions get the fixed safety reply. The next steps after pain are a swap that matches the muscle, a rest day, or saving the constraint, never a "safe" exercise.\n`;
md += `4. Next steps follow the subject of the turn (\`chipsForSubject\`): the obvious follow-up question, the action the answer points to, or the same question for a related object (another lift, another muscle).\n`;
md += `5. After an action, the next steps are the next thing to do (usually logging the next set) and undo.\n`;
md += `6. A next step never repeats what the athlete just asked, and never sets homework.\n\n`;
for (const g of groups) {
  md += `## ${g}\n\n`;
  for (const c of cases.filter((x) => x.group === g)) {
    md += `### ${c.id}. ${esc(c.says[0])}${c.entry ? ' (entry)' : ''}\n\n`;
    md += `- **Says:** ${c.says.map((s) => `"${esc(s)}"`).join(', ')}\n`;
    md += `- **Object:** ${c.object} · **Route:** \`${c.route}\` · **Handled by:** \`${esc(c.handledBy)}\`${c.action ? ` · **Action:** \`${c.action}\` (${c.confirm ?? 'undo'})` : ''} · **How often:** ${c.likelihood}\n`;
    if (c.route === 'safety') md += `- **Reply:** the fixed \`buildSafetyResponse\` text. The model never answers.\n`;
    else md += `- **Reply:** ${esc(c.reply)}\n`;
    if (c.noData) md += `- **No data:** ${esc(c.noData)}\n`;
    if (c.card) md += `- **Card:** ${esc(c.card)}\n`;
    if (c.gap) md += `- **Gap in the app today:** ${esc(c.gap)}\n`;
    md += `- **Next:** ${c.next.length ? c.next.map((n) => `${esc(n.label)} → ${n.to}`).join(' · ') : 'none (stop now)'}\n\n`;
  }
}
writeFileSync(mdPath, md);
console.log(`✓ 100 cases pass (${Object.entries(routeCounts).map(([r, n]) => `${r} ${n}`).join(', ')}); wrote references/coach-use-cases.md`);
