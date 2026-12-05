/**
 * `npm run qa`: the automated gate for every change (docs/RELEASE_PLAN.md, "The quality gate").
 * Runs each check in order, stops at the first failure, and records the result in
 * qa/status.json so the Project page of the design-system site shows it.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const STEPS = [
  ['Types', 'npx tsc --noEmit -p .'],
  ['Duplicates', 'npm run audit:duplicates'],
  ['Engine', 'npm run test:engine'],
  ['API', 'npm run test:api'],
  ['Build', 'npm run build'],
  ['Scenarios', 'npm run test:local:e2e'],
];

function git(args) {
  try {
    return execFileSync('git', args, { encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
}

export function writeQaStatus(key, value) {
  const file = path.resolve('qa', 'status.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let status = {};
  try {
    status = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    // first run
  }
  status[key] = value;
  fs.writeFileSync(file, `${JSON.stringify(status, null, 2)}\n`);
}

export function gitState() {
  return { branch: git(['rev-parse', '--abbrev-ref', 'HEAD']), sha: git(['rev-parse', '--short', 'HEAD']) };
}

async function main() {
  const steps = [];
  let failed = false;
  for (const [name, command] of STEPS) {
    if (failed) {
      steps.push({ name, command, result: 'not run', seconds: 0 });
      continue;
    }
    console.log(`\n▶ ${name}: ${command}`);
    const started = Date.now();
    const run = spawnSync(command, { shell: true, stdio: 'inherit' });
    const ok = run.status === 0;
    steps.push({ name, command, result: ok ? 'passed' : 'failed', seconds: Math.round((Date.now() - started) / 1000) });
    if (!ok) failed = true;
  }
  writeQaStatus('qa', { at: new Date().toISOString(), ...gitState(), ok: !failed, steps });
  console.log(`\nQA ${failed ? 'FAILED' : 'passed'}: ${steps.map((s) => `${s.name} ${s.result}`).join(' · ')}`);
  process.exitCode = failed ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  await main();
}
