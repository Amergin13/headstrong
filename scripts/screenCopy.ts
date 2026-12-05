/**
 * Reads rendered screen text (JSON { "scenario / tab": ["line", ...] } in the file named by the first
 * argument) and prints, as JSON, every line that fails the copy checks model replies already pass:
 * runReadAloudQaGate (jargon, plain training words, vague words, drawn charts) and clinicalAdviceIn.
 * scripts/verifyLocalTestCopy.mjs runs it on each use-case scenario's tabs, so fixed text on a screen
 * fails `npm run qa` the same way a model reply would.
 */
import fs from 'node:fs';
import { runReadAloudQaGate } from '../src/engine/contentStrategy';
import { clinicalAdviceIn } from '../src/services/factChecks';

const screens = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')) as Record<string, string[]>;
const out: Record<string, Array<{ line: string; problems: string[] }>> = {};
for (const [screen, lines] of Object.entries(screens)) {
  for (const line of new Set(lines)) {
    const problems = runReadAloudQaGate(line).violations.filter((v) => v !== 'Empty content string');
    const clinical = clinicalAdviceIn(line);
    if (clinical) problems.push(`Clinical advice ("${clinical}")`);
    if (problems.length) (out[screen] ??= []).push({ line, problems });
  }
}
process.stdout.write(JSON.stringify(out));
