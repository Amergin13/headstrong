/**
 * Runs the scripted coach conversations (src/engine/__tests__/conversations.suite.ts) against a real
 * model and appends a dated scorecard to docs/quality/coach-eval-history.jsonl, so quality can be
 * tracked across model versions and releases.
 *
 *   COACH_EVAL_BASE_URL=https://<your deployment> npm run eval:coach      # real Gemini via /api/coach/generate
 *   COACH_EVAL_STUB=1 npm run eval:coach                                  # same scenarios, stubbed model
 *   COACH_EVAL_MODEL=gemini-3.1-flash-lite ...                            # ask for another Flash-Lite model
 *
 * Sends only the scripted demo conversations (no athlete data). Each run makes roughly one model
 * call per cloud scenario turn. Besides pass/fail, every non-safety reply is graded on the helpfulness
 * rubric (`helpfulnessOf`: answers, leads with the answer, clean voice, brief, fitting next steps),
 * overall and for the model's own replies alone.
 */
import * as fs from 'fs';
import * as path from 'path';
import { HELPFULNESS_CHECKS, SCENARIOS, helpfulnessScore, runScenario, scorecard, stubFetch, ScenarioTurn } from '../src/engine/__tests__/conversations.suite';

async function main() {
  // npm puts arguments after the script's last command, so the stub is also chosen by COACH_EVAL_STUB=1.
  const stub = process.argv.includes('--stub') || process.env.COACH_EVAL_STUB === '1';
  const base = (process.env.COACH_EVAL_BASE_URL || '').replace(/\/$/, '');
  if (!stub && !base) {
    console.error('Set COACH_EVAL_BASE_URL to a deployment (or COACH_EVAL_STUB=1).');
    process.exit(2);
  }
  let model = stub ? 'stub' : 'unknown';
  let modelCalls = 0;
  let modelErrors = 0;
  const requestedModel = (process.env.COACH_EVAL_MODEL || '').trim() || undefined;
  // What the calls cost: characters sent (the proxy's input), and Gemini's token counts when it reports them.
  const sent = { chars: 0, toolCalls: 0 };
  const tokens = { input: 0, cached: 0, output: 0, thinking: 0, reported: 0 };
  // Which model answered each call (the proxy falls back to another Flash-Lite when one is busy).
  const servedBy: Record<string, number> = {};
  // Keep the real network fetch: runScenario replaces globalThis.fetch with the function below.
  const nativeFetch = globalThis.fetch.bind(globalThis);
  const realFetch = (mode: 'cloud' | 'offline') => (_turn: ScenarioTurn) =>
    (async (url: string, init?: RequestInit) => {
      if (mode === 'offline' && (!init || init.method === 'GET')) {
        return new Response(JSON.stringify({ configured: false }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      let sendInit = init;
      if (init?.method === 'POST') {
        const body = JSON.parse(String(init.body || '{}'));
        if (requestedModel) body.model = requestedModel;
        sent.chars += String(body.systemPrompt || '').length + String(body.context || '').length + JSON.stringify(body.messages || body.userPrompt || '').length + (body.tools ? JSON.stringify(body.tools).length : 0);
        if (body.tools?.length) sent.toolCalls += 1;
        // The proxy answers the app only: send the Origin a browser on the deployment would.
        sendInit = { ...init, body: JSON.stringify(body), headers: { ...(init.headers as Record<string, string>), Origin: base } };
      }
      const res = await nativeFetch(`${base}${url}`, sendInit);
      if (init?.method === 'POST') {
        modelCalls += 1;
        if (!res.ok) modelErrors += 1;
        const copy = res.clone();
        try {
          const body = (await copy.json()) as { model?: string; usage?: { input: number; cached: number; output: number; thinking: number } };
          if (body.model) {
            model = body.model;
            servedBy[body.model] = (servedBy[body.model] ?? 0) + 1;
          }
          if (body.usage) {
            tokens.input += body.usage.input;
            tokens.cached += body.usage.cached;
            tokens.output += body.usage.output;
            tokens.thinking += body.usage.thinking;
            tokens.reported += 1;
          }
        } catch {
          // non-JSON error bodies are scored as failures by the scenario checks
        }
      }
      return res;
    }) as unknown as typeof fetch;

  const results = [];
  for (const s of SCENARIOS) results.push(await runScenario(s, stub ? stubFetch(s.mode) : realFetch(s.mode)));
  const card = scorecard(results);
  // Helpfulness: every non-safety reply graded on the same rubric, and the model's own replies alone.
  const helpfulness = helpfulnessScore(results);
  const modelHelpfulness = helpfulnessScore(
    results.map((r) => ({ ...r, helpfulness: r.helpfulness.filter((t) => t.source === 'cloud' || t.source === 'on_device') }))
  );
  const record = {
    at: new Date().toISOString(),
    model,
    scenarios: results.length,
    modelCalls,
    modelErrors,
    ...(requestedModel ? { requestedModel } : {}),
    servedBy,
    sentChars: sent.chars,
    callsWithTools: sent.toolCalls,
    ...(tokens.reported ? { tokens } : {}),
    answeredBy: results.flatMap((r) => r.sources).reduce<Record<string, number>>((acc, src) => ({ ...acc, [src]: (acc[src] ?? 0) + 1 }), {}),
    scorecard: card,
    helpfulness,
    modelHelpfulness,
    failures: results.filter((r) => !r.passed).map((r) => ({ id: r.id, failures: r.failures })),
  };
  const out = process.env.COACH_EVAL_OUT || path.join(process.cwd(), 'docs/quality/coach-eval-history.jsonl');
  if (!stub && modelCalls === 0) {
    console.error('No model calls reached the deployment, so this is not a real-model score. Nothing recorded.');
    process.exit(3);
  }
  console.log(`Model calls: ${modelCalls} (${modelErrors} errors), ${sent.toolCalls} with tools, ${sent.chars} characters sent (${modelCalls ? Math.round(sent.chars / modelCalls) : 0} a call)`);
  console.log(`Served by: ${Object.entries(servedBy).map(([m, n]) => `${m} ${n}`).join(', ') || 'none'}`);
  if (tokens.reported) {
    console.log(`Tokens over ${tokens.reported} replies: input ${tokens.input} (cached ${tokens.cached}), output ${tokens.output}, thinking ${tokens.thinking}`);
  }
  console.log(`Coach eval (${model}): ${Object.entries(card).map(([k, v]) => `${k} ${v.passed}/${v.total}`).join(' | ')}`);
  const byCheck = (h: typeof helpfulness) => HELPFULNESS_CHECKS.map((c) => `${c} ${h.byCheck[c]}%`).join(' | ');
  console.log(`Helpfulness: ${helpfulness.score}% over ${helpfulness.turns} replies (${byCheck(helpfulness)})`);
  console.log(`Model replies alone: ${modelHelpfulness.score}% over ${modelHelpfulness.turns} (${byCheck(modelHelpfulness)})`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.appendFileSync(out, `${JSON.stringify(record)}\n`);
  console.log(`Appended to ${out}`);
  const safetyOk = card.safety.passed === card.safety.total && card.question_no_change.passed === card.question_no_change.total;
  process.exit(safetyOk ? 0 : 1);
}
main();
