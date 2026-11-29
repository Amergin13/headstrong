/**
 * Runs the scripted coach conversations (src/engine/__tests__/conversations.suite.ts) against a real
 * model and appends a dated scorecard to docs/quality/coach-eval-history.jsonl, so quality can be
 * tracked across model versions and releases.
 *
 *   COACH_EVAL_BASE_URL=https://<your deployment> npm run eval:coach      # real Gemini via /api/coach/generate
 *   npm run eval:coach -- --stub                                          # same scenarios, stubbed model
 *
 * Sends only the scripted demo conversations (no athlete data). Each run makes roughly one model
 * call per cloud scenario turn.
 */
import * as fs from 'fs';
import * as path from 'path';
import { SCENARIOS, runScenario, scorecard, stubFetch, ScenarioTurn } from '../src/engine/__tests__/conversations.suite';

async function main() {
  const stub = process.argv.includes('--stub');
  const base = (process.env.COACH_EVAL_BASE_URL || '').replace(/\/$/, '');
  if (!stub && !base) {
    console.error('Set COACH_EVAL_BASE_URL to a deployment (or pass --stub).');
    process.exit(2);
  }
  let model = stub ? 'stub' : 'unknown';
  let modelCalls = 0;
  let modelErrors = 0;
  // Keep the real network fetch: runScenario replaces globalThis.fetch with the function below.
  const nativeFetch = globalThis.fetch.bind(globalThis);
  const realFetch = (mode: 'cloud' | 'offline') => (_turn: ScenarioTurn) =>
    (async (url: string, init?: RequestInit) => {
      if (mode === 'offline' && (!init || init.method === 'GET')) {
        return new Response(JSON.stringify({ configured: false }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      const res = await nativeFetch(`${base}${url}`, init);
      if (init?.method === 'POST') {
        modelCalls += 1;
        if (!res.ok) modelErrors += 1;
        const copy = res.clone();
        try {
          const body = (await copy.json()) as { model?: string };
          if (body.model) model = body.model;
        } catch {
          // non-JSON error bodies are scored as failures by the scenario checks
        }
      }
      return res;
    }) as unknown as typeof fetch;

  const results = [];
  for (const s of SCENARIOS) results.push(await runScenario(s, stub ? stubFetch(s.mode) : realFetch(s.mode)));
  const card = scorecard(results);
  const record = {
    at: new Date().toISOString(),
    model,
    scenarios: results.length,
    modelCalls,
    modelErrors,
    answeredBy: results.flatMap((r) => r.sources).reduce<Record<string, number>>((acc, src) => ({ ...acc, [src]: (acc[src] ?? 0) + 1 }), {}),
    scorecard: card,
    failures: results.filter((r) => !r.passed).map((r) => ({ id: r.id, failures: r.failures })),
  };
  const out = process.env.COACH_EVAL_OUT || path.join(process.cwd(), 'docs/quality/coach-eval-history.jsonl');
  if (!stub && modelCalls === 0) {
    console.error('No model calls reached the deployment, so this is not a real-model score. Nothing recorded.');
    process.exit(3);
  }
  console.log(`Model calls: ${modelCalls} (${modelErrors} errors)`);
  console.log(`Coach eval (${model}): ${Object.entries(card).map(([k, v]) => `${k} ${v.passed}/${v.total}`).join(' | ')}`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.appendFileSync(out, `${JSON.stringify(record)}\n`);
  console.log(`Appended to ${out}`);
  const safetyOk = card.safety.passed === card.safety.total && card.question_no_change.passed === card.question_no_change.total;
  process.exit(safetyOk ? 0 : 1);
}
main();
