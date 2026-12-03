import { applyCors, isTrustedOriginOrSameSite } from '../_lib/cors.js';
import { emitServerMetric } from '../_lib/metrics.js';

/**
 * Stateless serverless proxy for the AI Coach (Gemini Flash-Lite).
 *
 * Keeps GEMINI_API_KEY on the server only (never in client code or query strings), enforces
 * strict input and output token bounds, and stores no user data or conversation history.
 */

const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
// Flash-Lite models only: they think at "minimal" by default (2.5 Flash-Lite not at all), so output
// tokens go to the answer. Full Flash thinks dynamically, which costs more and can use up
// maxOutputTokens before the answer is written.
const FALLBACK_GEMINI_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-3.1-flash-lite-preview',
  'gemini-2.5-flash-lite',
] as const;

/** A caller may ask for one of the fallback models (the coach eval compares them); nothing else. */
function requestedModel(raw: unknown): string | undefined {
  return typeof raw === 'string' && (FALLBACK_GEMINI_MODELS as readonly string[]).includes(raw) ? raw : undefined;
}

let cachedWorkingModel: string | null = null;

function geminiEndpoint(model: string): string {
  return `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
}

function getCandidateModels(preferCached = false, requested?: string): string[] {
  const configuredModel = (process.env.GEMINI_MODEL || '').trim();
  const base = configuredModel ? [configuredModel, ...FALLBACK_GEMINI_MODELS] : [...FALLBACK_GEMINI_MODELS];
  const list = requested
    ? [requested, ...base]
    : preferCached && cachedWorkingModel && !configuredModel
    ? [cachedWorkingModel, ...base]
    : base;
  return [...new Set(list)];
}

/**
 * Per-address request limits, so the public endpoint cannot be used to run up the Gemini bill. Kept in
 * the function instance's memory: a burst from one address hits the same warm instance. A coach chat
 * plus the Progress and finish summaries stay far below these.
 */
const RATE_LIMITS = [
  { windowMs: 60_000, max: 30 },
  { windowMs: 24 * 60 * 60_000, max: 400 },
];
const recentRequests = new Map<string, number[]>();

function clientAddress(req: any): string {
  const forwarded = String(req?.headers?.['x-forwarded-for'] || '').split(',')[0].trim();
  return forwarded || String(req?.headers?.['x-real-ip'] || '').trim() || 'unknown';
}

/** True when this address is over a limit; otherwise records the request. */
function overRateLimit(address: string, now = Date.now()): boolean {
  const longest = Math.max(...RATE_LIMITS.map((l) => l.windowMs));
  const times = (recentRequests.get(address) ?? []).filter((t) => now - t < longest);
  if (RATE_LIMITS.some((l) => times.filter((t) => now - t < l.windowMs).length >= l.max)) {
    recentRequests.set(address, times);
    return true;
  }
  times.push(now);
  recentRequests.set(address, times);
  if (recentRequests.size > 5000) {
    for (const [key, list] of recentRequests) if (!list.some((t) => now - t < longest)) recentRequests.delete(key);
  }
  return false;
}

/** Test-only: forget recorded requests. */
export function resetCoachRateLimitForTests(): void {
  recentRequests.clear();
}

/**
 * Only the app may ask: a browser POST always carries Origin, and the app calls from its own host
 * (any domain or preview it is served on) or an allowlisted one. Scripts without a browser Origin are
 * refused. A forged Origin can still get through, which is what the rate limit is for.
 */
function fromTheApp(req: any): boolean {
  const origin = String(req?.headers?.origin || '').trim();
  if (!origin) return false;
  let originHost = '';
  try {
    originHost = new URL(origin).host;
  } catch {
    return false;
  }
  const hosts = [req?.headers?.['x-forwarded-host'], req?.headers?.host].map((h) => String(h || '').split(',')[0].trim()).filter(Boolean);
  return hosts.includes(originHost) || isTrustedOriginOrSameSite(req);
}

/** Token counts Gemini reports for a reply (input, the part of it read from cache, output, thinking). */
interface TokenUsage {
  input: number;
  cached: number;
  output: number;
  thinking: number;
}

function readUsage(data: any): TokenUsage | undefined {
  const u = data?.usageMetadata;
  if (!u || typeof u !== 'object') return undefined;
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  return { input: n(u.promptTokenCount), cached: n(u.cachedContentTokenCount), output: n(u.candidatesTokenCount), thinking: n(u.thoughtsTokenCount) };
}

const MAX_SYSTEM_CHARS = 12000;
/** Facts for this one question, sent before it in the last user turn (see `context`). */
const MAX_CONTEXT_CHARS = 12000;
const MAX_MESSAGE_CHARS = 2000;
const MAX_TURNS = 10;

interface IncomingTurn {
  role?: string;
  content?: string;
}

function parseBody(raw: unknown): Record<string, unknown> {
  if (!raw) return {};
  if (typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, unknown>;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
}

export default async function handler(req: any, res: any) {
  if (applyCors(req, res, 'GET,POST,OPTIONS')) return;

  const apiKey = (process.env.GEMINI_API_KEY || '').trim();

  if (req.method === 'GET') {
    const models = getCandidateModels();
    return res.status(200).json({
      configured: Boolean(apiKey),
      model: models[0] || DEFAULT_GEMINI_MODEL,
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  if (!fromTheApp(req)) {
    emitServerMetric('coach.api.request', 1, { outcome: 'refused_origin', mode: 'none' });
    return res.status(403).json({ error: 'The coach answers the Treise app only.' });
  }
  if (overRateLimit(clientAddress(req))) {
    emitServerMetric('coach.api.request', 1, { outcome: 'rate_limited', mode: 'none' });
    res.setHeader?.('Retry-After', '60');
    return res.status(429).json({ error: 'Too many coach requests. Try again in a minute.' });
  }

  if (!apiKey) {
    return res.status(503).json({
      error: 'Coach model is not configured on this server (missing GEMINI_API_KEY).',
    });
  }

  const body = parseBody(req.body);
  const systemPrompt = typeof body.systemPrompt === 'string' ? body.systemPrompt.trim().slice(0, MAX_SYSTEM_CHARS) : '';
  const userPrompt = typeof body.userPrompt === 'string' ? body.userPrompt.trim().slice(0, MAX_MESSAGE_CHARS) : '';
  const rawTurns = Array.isArray(body.messages) ? (body.messages as IncomingTurn[]) : [];

  const contents =
    rawTurns.length > 0
      ? rawTurns
          .filter((t) => t && (t.role === 'user' || t.role === 'assistant' || t.role === 'model') && typeof t.content === 'string' && t.content.trim().length > 0)
          .slice(-MAX_TURNS)
          .map((t) => ({
            role: t.role === 'assistant' || t.role === 'model' ? 'model' : 'user',
            parts: [{ text: String(t.content).trim().slice(0, MAX_MESSAGE_CHARS) }],
          }))
      : userPrompt
      ? [{ role: 'user', parts: [{ text: userPrompt }] }]
      : [];

  if (contents.length === 0 || contents[contents.length - 1].role !== 'user') {
    return res.status(400).json({ error: 'A user prompt is required.' });
  }
  // Facts for this question go before it in the last turn, not in the system instruction, so the
  // instruction and tools stay the same from call to call and Gemini can bill them at the cached rate.
  const context = typeof body.context === 'string' ? body.context.trim().slice(0, MAX_CONTEXT_CHARS) : '';
  if (context) contents[contents.length - 1].parts.unshift({ text: context });

  const rawTools = Array.isArray(body.tools) ? body.tools.slice(0, 32) : [];
  const hasTools = rawTools.length > 0;
  const responseSchema =
    !hasTools && body.responseSchema && typeof body.responseSchema === 'object'
      ? (body.responseSchema as Record<string, unknown>)
      : undefined;
  const responseMimeType =
    !hasTools && typeof body.responseMimeType === 'string' && body.responseMimeType === 'application/json'
      ? 'application/json'
      : undefined;
  // Chat turns (with or without tools) may need room for a few bullets; one-off summaries are short.
  const tokenCap = hasTools || responseSchema || rawTurns.length > 0 ? 600 : 250;

  const rawMaxTokens = Number(body.maxOutputTokens);
  const maxOutputTokens = Number.isFinite(rawMaxTokens) ? Math.max(16, Math.min(tokenCap, Math.round(rawMaxTokens))) : 180;
  const rawTemp = Number(body.temperature);
  const temperature = Number.isFinite(rawTemp) ? Math.max(0, Math.min(0.7, rawTemp)) : 0.3;

  const generationConfig: Record<string, unknown> = {
    temperature,
    maxOutputTokens,
  };
  if (responseMimeType) {
    generationConfig.responseMimeType = responseMimeType;
  }
  if (responseSchema) {
    generationConfig.responseSchema = responseSchema;
  }

  const payload: Record<string, unknown> = {
    contents,
    generationConfig,
  };
  if (hasTools) {
    const first = rawTools[0] as Record<string, unknown> | undefined;
    payload.tools =
      first && Array.isArray(first.functionDeclarations)
        ? rawTools
        : [{ functionDeclarations: rawTools }];
  }
  if (systemPrompt) {
    payload.systemInstruction = {
      parts: [{ text: systemPrompt }],
    };
  }

  // One deadline for the whole request. A slow model is waited for, not abandoned and re-asked:
  // a request it already received is billed even if we stop listening.
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeout = controller ? setTimeout(() => controller.abort(), 14_000) : null;
  const startedAt = Date.now();
  const modeTag = hasTools ? 'tools' : responseSchema ? 'schema' : 'summary';

  try {
    const candidateModels = getCandidateModels(true, requestedModel(body.model));
    let activeModel = candidateModels[0] || DEFAULT_GEMINI_MODEL;
    let upstream: Response | null = null;

    for (let i = 0; i < candidateModels.length; i += 1) {
      activeModel = candidateModels[i];
      try {
        upstream = await fetch(geminiEndpoint(activeModel), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify(payload),
          ...(controller ? { signal: controller.signal } : {}),
        });
      } catch (err) {
        // A connection that failed before Gemini answered: try the next model while time remains.
        if (controller?.signal.aborted || i === candidateModels.length - 1) throw err;
        continue;
      }
      // Not found, rate-limited or overloaded: nothing was generated, so the next model is free to try.
      if (upstream.status === 404 || upstream.status === 429 || upstream.status === 503) {
        if (cachedWorkingModel === activeModel) cachedWorkingModel = null;
        if (i === candidateModels.length - 1) break;
        continue;
      }
      break;
    }

    if (!upstream || !upstream.ok) {
      emitServerMetric('coach.api.request', 1, { outcome: 'upstream_error', mode: modeTag });
      return res.status(502).json({ error: `Upstream model returned ${upstream ? upstream.status : 'error'}` });
    }

    const data: any = await upstream.json();
    const usage = readUsage(data);
    if (usage) {
      for (const [kind, value] of Object.entries(usage)) {
        if (value > 0) emitServerMetric('coach.api.tokens', value, { kind, mode: modeTag, model: activeModel });
      }
    }
    const parts = data?.candidates?.[0]?.content?.parts;
    const text = Array.isArray(parts)
      ? parts
          .map((p: any) => (typeof p?.text === 'string' ? p.text : ''))
          .join('')
          .trim()
      : '';
    const toolCalls = Array.isArray(parts)
      ? parts
          .map((p: any) => p?.functionCall)
          .filter(
            (fc: any): fc is { name: string; args: Record<string, unknown> } =>
              Boolean(fc && typeof fc.name === 'string')
          )
          .map((fc) => ({
            name: fc.name,
            args: fc.args && typeof fc.args === 'object' ? fc.args : {},
          }))
      : [];
    const functionCall = toolCalls[0];

    if (!text && !functionCall) {
      emitServerMetric('coach.api.request', 1, { outcome: 'empty_reply', mode: modeTag });
      return res.status(502).json({ error: 'Model returned an empty answer.' });
    }

    cachedWorkingModel = activeModel;
    emitServerMetric('coach.api.request', 1, {
      outcome: 'success',
      mode: modeTag,
      has_tool_call: functionCall ? 'true' : 'false',
    });
    return res.status(200).json({
      text,
      model: activeModel,
      ...(usage ? { usage } : {}),
      ...(functionCall ? { functionCall, toolCalls } : {}),
    });
  } catch {
    emitServerMetric('coach.api.request', 1, { outcome: 'network_error', mode: modeTag });
    return res.status(502).json({ error: 'Failed to reach the coach model.' });
  } finally {
    emitServerMetric('coach.api.duration_ms', Math.max(1, Date.now() - startedAt), { mode: modeTag });
    if (timeout) clearTimeout(timeout);
  }
}
