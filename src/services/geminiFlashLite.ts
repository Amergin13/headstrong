/**
 * Stateless Gemini 2.5 Flash-Lite client via `/api/coach/generate`.
 *
 * Used wherever Chrome does not expose a built-in on-device `LanguageModel` (Gemini Nano),
 * replacing the old 1 GB WebGPU download with a zero-download serverless call. The API key lives
 * only on the server (`GEMINI_API_KEY`); when the athlete is offline or the server is not
 * configured, `isFlashLiteReady()` returns false and every screen uses its deterministic
 * fact-based text immediately.
 */
import { CoachSuggestedAction, CoachToolName } from '../engine/types';
import type { GeminiFunctionDeclaration } from './coachTools';
import { MAX_REMEMBERED_EXCHANGES, withoutLastExchange, type PromptImage } from './onDeviceModel';

export interface FlashLiteFunctionCall {
  name: CoachToolName;
  args: Record<string, unknown>;
}

export interface FlashLiteStructuredResult {
  text: string;
  functionCall?: FlashLiteFunctionCall;
  toolCalls?: FlashLiteFunctionCall[];
  suggestedActions?: CoachSuggestedAction[];
}

type ChatTurn = { role: 'user' | 'assistant'; content: string };

const STATUS_TTL_MS = 5 * 60 * 1000;
const FAILURE_STATUS_TTL_MS = 15 * 1000;
const TRANSIENT_FAILURE_TTL_MS = 3 * 1000;
const STATUS_TIMEOUT_MS = 4500;
const REQUEST_TIMEOUT_MS = 20_000;

let cachedStatus: { configured: boolean; at: number; ttlMs: number } | null = null;
let inFlightStatus: Promise<boolean> | null = null;
const inFlightStateless = new Map<string, Promise<string | null>>();
let lastSystemPrompt = '';
let conversation: ChatTurn[] = [];

function isJsonResponse(res: Response): boolean {
  const ct = res.headers?.get?.('content-type') ?? '';
  return !ct || ct.includes('application/json');
}

async function fetchWithTimeout(input: string, init: RequestInit, ms: number): Promise<Response | null> {
  if (typeof AbortController === 'undefined') {
    return Promise.race([fetch(input, init), new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))]);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Whether the athlete allowed questions to go to Google's Gemini (App Store 5.1.2(i): ask before
 * sending personal data to a third-party AI). Off until they say yes; App.tsx sets it from
 * `UserProfile.coachCloudConsent`. Without it every surface keeps its fact-based text.
 */
let cloudCoachAllowed = false;
export function setCloudCoachConsent(allowed: boolean): void {
  if (allowed !== cloudCoachAllowed) {
    cloudCoachAllowed = allowed;
    if (!allowed) conversation = [];
  }
}

/** True when the athlete allowed the cloud coach, the browser is online and `/api/coach/generate` has `GEMINI_API_KEY` configured. */
export async function isFlashLiteReady(force = false): Promise<boolean> {
  if (!cloudCoachAllowed) return false;
  if (typeof window === 'undefined' || typeof fetch !== 'function') return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  if (!force && cachedStatus && Date.now() - cachedStatus.at < cachedStatus.ttlMs) {
    return cachedStatus.configured;
  }
  if (!force && inFlightStatus) return inFlightStatus;
  let check: Promise<boolean> | null = null;
  check = (async () => {
    try {
      const res = await fetchWithTimeout('/api/coach/generate', { method: 'GET', cache: 'no-store' }, STATUS_TIMEOUT_MS);
      if (!res) {
        cachedStatus = { configured: false, at: Date.now(), ttlMs: TRANSIENT_FAILURE_TTL_MS };
        return false;
      }
      if (!res.ok || !isJsonResponse(res)) {
        cachedStatus = { configured: false, at: Date.now(), ttlMs: FAILURE_STATUS_TTL_MS };
        return false;
      }
      const body: any = await res.json();
      const configured = Boolean(body?.configured);
      cachedStatus = { configured, at: Date.now(), ttlMs: configured ? STATUS_TTL_MS : FAILURE_STATUS_TTL_MS };
      return configured;
    } catch {
      cachedStatus = { configured: false, at: Date.now(), ttlMs: TRANSIENT_FAILURE_TTL_MS };
      return false;
    } finally {
      if (inFlightStatus === check) inFlightStatus = null;
    }
  })();
  inFlightStatus = check;
  return check;
}

export interface FlashLitePromptOptions {
  /** One-off request (exercise note, identity message, goals/workout summary) outside chat memory. */
  stateless?: boolean;
  maxTokens?: number;
  /** A photo to look at; sent once, stateless, and never kept. */
  image?: PromptImage;
}

/** Asks Gemini 2.5 Flash-Lite via the stateless serverless proxy. Returns null if unavailable or on error. */
export async function promptFlashLite(
  systemPrompt: string,
  userPrompt: string,
  onPartial?: (textSoFar: string) => void,
  options: FlashLitePromptOptions = {}
): Promise<string | null> {
  if (!(await isFlashLiteReady())) return null;

  try {
    if (options.stateless || options.image) {
      const maxOutputTokens = options.maxTokens ?? 140;
      const dedupeKey = `${maxOutputTokens}\n${systemPrompt}\n${userPrompt}\n${options.image?.data.slice(-64) ?? ''}`;
      const existing = inFlightStateless.get(dedupeKey);
      if (existing) {
        const reused = await existing;
        if (reused) onPartial?.(reused);
        return reused;
      }
      let reqPromise: Promise<string | null> | null = null;
      reqPromise = (async (): Promise<string | null> => {
        try {
          const res = await fetchWithTimeout(
            '/api/coach/generate',
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                systemPrompt,
                userPrompt,
                maxOutputTokens,
                temperature: 0.25,
                ...(options.image ? { image: options.image } : {}),
              }),
            },
            REQUEST_TIMEOUT_MS
          );
          if (!res) return null;
          if (res.status === 503) {
            cachedStatus = { configured: false, at: Date.now(), ttlMs: STATUS_TTL_MS };
            return null;
          }
          if (!res.ok || !isJsonResponse(res)) return null;
          const data: any = await res.json();
          const text = typeof data?.text === 'string' ? data.text.trim() : '';
          return text || null;
        } catch {
          return null;
        } finally {
          if (inFlightStateless.get(dedupeKey) === reqPromise) inFlightStateless.delete(dedupeKey);
        }
      })();
      inFlightStateless.set(dedupeKey, reqPromise);
      const text = await reqPromise;
      if (!text) return null;
      onPartial?.(text);
      return text;
    }

    const exchanges = conversation.length / 2;
    // The system prompt is resent on every request, so a changed prompt (new facts for a new
    // question) keeps the conversation; only the exchange cap trims history.
    lastSystemPrompt = systemPrompt;
    if (exchanges >= MAX_REMEMBERED_EXCHANGES) {
      conversation = conversation.slice(-(MAX_REMEMBERED_EXCHANGES - 1) * 2);
    }

    const messages: ChatTurn[] = [...conversation, { role: 'user', content: userPrompt }];
    const res = await fetchWithTimeout(
      '/api/coach/generate',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemPrompt,
          messages,
          maxOutputTokens: options.maxTokens ?? 200,
          temperature: 0.35,
        }),
      },
      REQUEST_TIMEOUT_MS
    );
    if (!res) return null;
    if (res.status === 503) {
      cachedStatus = { configured: false, at: Date.now(), ttlMs: STATUS_TTL_MS };
      return null;
    }
    if (!res.ok || !isJsonResponse(res)) return null;
    const data: any = await res.json();
    const answer = typeof data?.text === 'string' ? data.text.trim() : '';
    if (!answer) return null;
    onPartial?.(answer);
    conversation = [...messages, { role: 'assistant', content: answer }];
    return answer;
  } catch {
    conversation = [];
    return null;
  }
}

export interface FlashLiteStructuredOptions {
  systemPrompt?: string;
  tools?: GeminiFunctionDeclaration[];
  maxTokens?: number;
  temperature?: number;
  responseSchema?: Record<string, unknown>;
}

/**
 * Structured Gemini Flash-Lite request with optional tool declarations and JSON reply parsing.
 */
export async function promptFlashLiteStructured(
  userPrompt: string,
  options: FlashLiteStructuredOptions = {}
): Promise<FlashLiteStructuredResult | null> {
  if (!(await isFlashLiteReady())) return null;
  const systemPrompt = options.systemPrompt?.trim() || '';
  const exchanges = conversation.length / 2;
  lastSystemPrompt = systemPrompt;
  if (exchanges >= MAX_REMEMBERED_EXCHANGES) {
    conversation = conversation.slice(-(MAX_REMEMBERED_EXCHANGES - 1) * 2);
  }

  try {
    const messages: ChatTurn[] = [...conversation, { role: 'user', content: userPrompt }];
    const res = await fetchWithTimeout(
      '/api/coach/generate',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemPrompt,
          messages,
          maxOutputTokens: options.maxTokens ?? 400,
          temperature: options.temperature ?? 0.25,
          ...(options.tools?.length ? { tools: options.tools } : {}),
          ...(options.responseSchema && !options.tools?.length
            ? { responseMimeType: 'application/json', responseSchema: options.responseSchema }
            : {}),
        }),
      },
      REQUEST_TIMEOUT_MS
    );
    if (!res || !res.ok || !isJsonResponse(res)) {
      if (res?.status === 503) cachedStatus = { configured: false, at: Date.now(), ttlMs: FAILURE_STATUS_TTL_MS };
      return null;
    }

    const data: any = await res.json();
    const rawToolCalls: any[] = Array.isArray(data?.toolCalls)
      ? data.toolCalls
      : data?.functionCall
      ? [data.functionCall]
      : [];
    const allowedTools = options.tools?.length
      ? new Set<string>(options.tools.map((t) => t.name))
      : null;
    const toolCalls: FlashLiteFunctionCall[] = rawToolCalls
      .filter((fc: any) => Boolean(fc && typeof fc.name === 'string' && allowedTools?.has(fc.name)))
      .map((fc: any) => ({
        name: fc.name as CoachToolName,
        args: fc.args && typeof fc.args === 'object' ? fc.args : {},
      }));
    const functionCall = toolCalls[0];

    const rawText = typeof data?.text === 'string' ? data.text.trim() : '';
    let text = rawText;
    let suggestedActions: CoachSuggestedAction[] | undefined;

    // Gracefully unwrap JSON payloads shaped like { reply, suggested_actions }.
    if (rawText.startsWith('{') && rawText.endsWith('}')) {
      try {
        const parsed: any = JSON.parse(rawText);
        if (typeof parsed?.reply === 'string' && parsed.reply.trim()) {
          text = parsed.reply.trim();
        }
        if (Array.isArray(parsed?.suggested_actions)) {
          suggestedActions = parsed.suggested_actions
            .filter((s: any) => typeof s?.label === 'string' && typeof s?.prompt === 'string')
            .slice(0, 3);
        }
      } catch {
        // Keep raw text as-is when not JSON
      }
    }

    if (!text && !functionCall) return null;
    if (text && !functionCall) {
      conversation = [...messages, { role: 'assistant', content: text }];
    }
    return {
      text,
      functionCall,
      ...(toolCalls.length > 0 ? { toolCalls } : {}),
      suggestedActions,
    };
  } catch {
    conversation = [];
    return null;
  }
}

/** Records a completed tool-execution exchange in chat memory so follow-ups keep context. */
export function recordFlashLiteExchange(userPrompt: string, assistantText: string): void {
  const cleanUser = userPrompt.trim();
  const cleanAssistant = assistantText.trim();
  if (!cleanUser || !cleanAssistant) return;
  if (conversation.length / 2 >= MAX_REMEMBERED_EXCHANGES) {
    conversation = conversation.slice(-(MAX_REMEMBERED_EXCHANGES - 1) * 2);
  }
  conversation = [...conversation, { role: 'user', content: cleanUser }, { role: 'assistant', content: cleanAssistant }];
}

/** Drops the last question and answer from chat memory when the answer was rejected by fact checks. */
export function forgetLastFlashLiteExchange(): void {
  conversation = withoutLastExchange([{ role: 'system' as const, content: lastSystemPrompt }, ...conversation]).slice(1) as ChatTurn[];
}

/** Clears chat conversation memory while keeping cached server status. */
export function resetFlashLiteConversation(): void {
  conversation = [];
  lastSystemPrompt = '';
}

/** Resets conversation memory and cached server status (for tests or when closing the coach). */
export function resetFlashLiteState(): void {
  resetFlashLiteConversation();
  cachedStatus = null;
  inFlightStatus = null;
  inFlightStateless.clear();
}
