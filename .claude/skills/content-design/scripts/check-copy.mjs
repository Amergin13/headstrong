#!/usr/bin/env node
// Runs athlete-facing copy through the app's own voice gates (the same code the app runs on model text).
// Usage: node .claude/skills/content-design/scripts/check-copy.mjs "First line of copy" "Another line"
//        echo "copy" | node .claude/skills/content-design/scripts/check-copy.mjs
import { execSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const out = mkdtempSync(join(tmpdir(), 'treise-copy-'));
const entries = ['src/engine/contentStrategy.ts', 'src/services/coachPersonalization.ts', 'src/services/factChecks.ts'];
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
const { checkSummaryVoiceGuidelines, coachReplyVoiceIssues } = require(join(out, 'services/coachPersonalization.js'));
const { clinicalAdviceIn } = require(join(out, 'services/factChecks.js'));

const args = process.argv.slice(2);
const texts = args.length ? args : readFileSync(0, 'utf8').split(/\n{2,}/).map((t) => t.trim()).filter(Boolean);
let failed = 0;
for (const text of texts) {
  const problems = [
    ...runReadAloudQaGate(text).violations,
    checkSummaryVoiceGuidelines(text),
    ...coachReplyVoiceIssues(text),
    anatomyJargonIn(text) && `Anatomy jargon ("${anatomyJargonIn(text)}"); say the body part and the move in everyday words`,
    clinicalAdviceIn(text) && `Medical advice ("${clinicalAdviceIn(text)}"); see MEDICAL_BOUNDARY`,
    drawsVisualInText(text) && 'Draws a chart or table in text; visuals come only from app components',
  ].filter(Boolean);
  const unique = [...new Set(problems)];
  if (unique.length) failed++;
  console.log(`${unique.length ? '✗' : '✓'} ${text.length > 90 ? text.slice(0, 87) + '…' : text}`);
  for (const p of unique) console.log(`    - ${p}`);
}
rmSync(out, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
