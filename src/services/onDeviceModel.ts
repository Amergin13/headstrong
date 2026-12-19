/**
 * On-device language model access through Chrome's built-in Prompt API (Gemini Nano).
 *
 * On Pixel phones Chrome runs Gemini Nano through Android AICore on the Tensor chip; on desktop
 * Chrome it runs on the local GPU/CPU. Either way the prompt and answer never leave the device.
 * When the API or model is unavailable, callers fall back to the rule-based coach.
 *
 * Supports both the current global `LanguageModel` API (availability/create/prompt/promptStreaming)
 * and the older `window.ai.languageModel` shape (capabilities/create).
 */

export type OnDeviceModelStatus = 'available' | 'downloadable' | 'downloading' | 'unavailable';

const MODEL_OPTIONS = {
  expectedInputs: [{ type: 'text', languages: ['en'] }],
  expectedOutputs: [{ type: 'text', languages: ['en'] }],
};

function getLanguageModelApi(): any | null {
  if (typeof window === 'undefined') return null;
  const w = window as any;
  return w.LanguageModel || w.ai?.languageModel || null;
}

let cachedStatus: { value: OnDeviceModelStatus; at: number } | null = null;
/** In-flight model warm-up, so a question asked meanwhile doesn't load the model a second time. */
let warmUpPromise: Promise<void> | null = null;

/** A model that doesn't say whether it is ready within this time is treated as not ready. */
const STATUS_TIMEOUT_MS = 4500;

/**
 * Health of the on-device model. A model that errors or runs out of time twice in a row is left
 * alone for a few minutes, so the fact-based answer shows straight away instead of after another
 * long wait. One good answer clears it. (An answer the checks reject is still an answer.)
 */
const FAILURES_BEFORE_PAUSE = 2;
const PAUSE_MS = 5 * 60 * 1000;
let consecutiveFailures = 0;
let pausedUntil = 0;

function recordModelResult(ok: boolean, now = Date.now()): void {
  if (ok) {
    consecutiveFailures = 0;
    pausedUntil = 0;
    return;
  }
  consecutiveFailures += 1;
  if (consecutiveFailures >= FAILURES_BEFORE_PAUSE) pausedUntil = now + PAUSE_MS;
}

/** True while the model is being left alone after repeated failures. */
export function isOnDeviceModelPaused(now = Date.now()): boolean {
  return now < pausedUntil;
}

/** Clears the failure count and any pause (for tests, and when the athlete downloads the model again). */
export function resetOnDeviceModelHealth(): void {
  consecutiveFailures = 0;
  pausedUntil = 0;
  cachedStatus = null;
  warmUpPromise = null;
}

export async function getOnDeviceModelStatus(force = false): Promise<OnDeviceModelStatus> {
  const api = getLanguageModelApi();
  if (!api) {
    cachedStatus = null;
    return 'unavailable';
  }
  if (!force && cachedStatus && Date.now() - cachedStatus.at < 30_000) return cachedStatus.value;
  let value: OnDeviceModelStatus = 'unavailable';
  let timedOut = false;
  try {
    if (api && typeof api.availability === 'function') {
      const raw = await withTimeout(Promise.resolve(api.availability(MODEL_OPTIONS)), STATUS_TIMEOUT_MS);
      timedOut = raw === null;
      value = raw === 'available' || raw === 'downloadable' || raw === 'downloading' ? raw : 'unavailable';
    } else if (api && typeof api.capabilities === 'function') {
      const caps: any = await withTimeout(Promise.resolve(api.capabilities()), STATUS_TIMEOUT_MS);
      timedOut = caps === null;
      value =
        caps?.available === 'readily'
          ? 'available'
          : caps?.available === 'after-download'
          ? 'downloadable'
          : 'unavailable';
    }
  } catch {
    value = 'unavailable';
  }
  // Only cache positive answers; "unavailable" is re-checked so a model that finishes
  // downloading in the background is picked up right away.
  // A model that didn't answer in time is not asked again for a while, so one slow check doesn't
  // become a wait on every question.
  cachedStatus = value === 'unavailable' && !timedOut ? null : { value, at: Date.now() };
  return value;
}

/** True on Google Pixel phones (where Gemini Nano runs on the Tensor chip via AICore). */
export async function isPixelPhone(): Promise<boolean> {
  if (typeof navigator === 'undefined') return false;
  const uaData = (navigator as any).userAgentData;
  try {
    if (uaData?.getHighEntropyValues) {
      const { model } = await uaData.getHighEntropyValues(['model']);
      if (typeof model === 'string' && /pixel/i.test(model)) return true;
    }
  } catch {
    // High-entropy hints unavailable
  }
  return /Pixel/i.test(navigator.userAgent || '');
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([promise, new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))]);
}

/**
 * Rejects answers that aren't real model output: Chromium builds without Gemini Nano ship a stub
 * that reports "available" but echoes the prompt back, and any reply repeating our instructions
 * is unusable.
 */
export function isUsableModelAnswer(answer: string, systemPrompt: string, userPrompt: string): boolean {
  const text = answer.trim();
  if (text.length < 2) return false;
  if (/on-device model is not available|just echoing back the input/i.test(text)) return false;
  const promptHead = systemPrompt.trim().slice(0, 60);
  if (promptHead && text.includes(promptHead)) return false;
  if (text === userPrompt.trim()) return false;
  return true;
}

export interface OnDevicePromptOptions {
  /** Called with the full answer so far while it streams. */
  onPartial?: (textSoFar: string) => void;
  /** Called with 0-1 while the model downloads for the first time. */
  onDownloadProgress?: (fraction: number) => void;
  /** Overall time limit for creating the session and answering. */
  timeoutMs?: number;
  /** A one-off request that must not join an ongoing chat conversation. */
  stateless?: boolean;
  /** Tight cap on generated tokens for short summaries/notes. */
  maxTokens?: number;
  /** A photo to look at (a food photo). Only the cloud model reads photos, so Gemini Nano is skipped. */
  image?: PromptImage;
}

/** A photo sent with a prompt: base64 without the data: prefix. */
export interface PromptImage {
  mimeType: 'image/jpeg';
  data: string;
}

async function createSession(systemPrompt: string, onDownloadProgress?: (f: number) => void): Promise<any | null> {
  const api = getLanguageModelApi();
  if (!api || typeof api.create !== 'function') return null;
  const monitor = onDownloadProgress
    ? (m: any) =>
        m.addEventListener?.('downloadprogress', (e: any) => {
          const loaded = typeof e.loaded === 'number' ? e.loaded : 0;
          const total = typeof e.total === 'number' && e.total > 0 ? e.total : 1;
          onDownloadProgress(Math.min(1, loaded / total));
        })
    : undefined;
  try {
    if (typeof api.availability === 'function') {
      return await api.create({
        ...MODEL_OPTIONS,
        initialPrompts: [{ role: 'system', content: systemPrompt }],
        monitor,
      });
    }
    // Older API shape
    return await api.create({ systemPrompt, monitor });
  } catch (err) {
    console.warn('On-device model session could not be created:', err);
    return null;
  }
}

/**
 * Answers a prompt with the on-device model. Returns null when the model is unavailable,
 * errors, or runs past the time limit, so the caller can fall back.
 */
/**
 * A fallback model used when Chrome's Gemini Nano isn't exposed (e.g. Chrome on Android).
 * Registered by the UI (services/deviceModels.ts connects services/geminiFlashLite.ts), so this
 * module stays decoupled in pure engine unit tests unless registered.
 */
interface FallbackModel {
  isReady: () => Promise<boolean>;
  prompt: (
    systemPrompt: string,
    userPrompt: string,
    onPartial?: (t: string) => void,
    options?: { stateless?: boolean; maxTokens?: number; image?: PromptImage }
  ) => Promise<string | null>;
  /** Drops the last question and answer from the chat (the answer was rejected). */
  forgetLast?: () => void;
  /** Clears chat conversation memory (e.g. when the coach closes). */
  resetConversation?: () => void;
}
let fallbackModel: FallbackModel | null = null;
export function registerFallbackOnDeviceModel(model: FallbackModel | null): void {
  fallbackModel = model;
}

/**
 * The chat conversation with Chrome's model. Questions with the same instructions continue it, so a
 * follow-up ("and after that?") is understood. Each question is asked on a copy of the conversation;
 * the copy only becomes the conversation when the next question arrives without the answer having
 * been rejected (forgetOnDeviceExchange), so a rejected answer is never remembered.
 */
let chat: { base: any; pending: any | null; systemPrompt: string; exchanges: number } | null = null;
/** Question-and-answer pairs a chat remembers, on device and in the cloud fallback alike. */
export const MAX_REMEMBERED_EXCHANGES = 4;
const destroy = (session: any) => {
  try {
    session?.destroy?.();
  } catch {
    // ignore
  }
};
function endChat(): void {
  if (!chat) return;
  destroy(chat.pending);
  destroy(chat.base);
  chat = null;
}

/** A chat without its last question and answer (unchanged if it doesn't end with an answer). */
export function withoutLastExchange<T extends { role: string }>(turns: T[]): T[] {
  return turns.length >= 3 && turns[turns.length - 1].role === 'assistant' && turns[turns.length - 2].role === 'user' ? turns.slice(0, -2) : turns;
}

/** Call when a chat answer was rejected: the model must not build on it in later answers. */
export function forgetOnDeviceExchange(): void {
  if (chat) {
    if (chat.pending) {
      destroy(chat.pending);
      chat.pending = null;
    } else {
      endChat();
    }
  }
  try {
    fallbackModel?.forgetLast?.();
  } catch {
    // ignore
  }
}

/** Ends the remembered chat (e.g. when the coach is closed). */
export function resetOnDeviceConversation(): void {
  endChat();
  try {
    fallbackModel?.resetConversation?.();
  } catch {
    // ignore
  }
}

/** True when some on-device model (Gemini Nano, or the downloaded GPU model) can answer now. */
export async function isOnDeviceModelReady(): Promise<boolean> {
  if (isOnDeviceModelPaused()) return false;
  if ((await getOnDeviceModelStatus()) === 'available') return true;
  try {
    return fallbackModel ? (await withTimeout(Promise.resolve(fallbackModel.isReady()), STATUS_TIMEOUT_MS)) === true : false;
  } catch {
    return false;
  }
}

/**
 * Identifies which inference tier is currently active so callers can be economical:
 * - 'local': Chrome built-in Prompt API (Gemini Nano on-device — zero network/API token cost)
 * - 'cloud': Stateless `/api/coach/generate` fallback (metered API calls — avoid high-cardinality bursts)
 * - 'none': Offline / unavailable / circuit-breaker paused (use deterministic copy immediately)
 */
export async function getActiveModelTier(): Promise<'local' | 'cloud' | 'none'> {
  if (isOnDeviceModelPaused()) return 'none';
  if ((await getOnDeviceModelStatus()) === 'available') return 'local';
  if (!fallbackModel) return 'none';
  try {
    const ready = (await withTimeout(Promise.resolve(fallbackModel.isReady()), STATUS_TIMEOUT_MS)) === true;
    return ready ? 'cloud' : 'none';
  } catch {
    return 'none';
  }
}

export async function promptOnDeviceModel(
  systemPrompt: string,
  userPrompt: string,
  options: OnDevicePromptOptions = {}
): Promise<string | null> {
  // A model that keeps failing is left alone for a while; the caller's fact-based text stands.
  if (isOnDeviceModelPaused()) return null;
  // Only answer with a model that is already on the device. Downloading happens separately
  // (prepareOnDeviceModel, or the athlete's opt-in for the GPU model) and never blocks a reply.
  const status = options.image ? 'unavailable' : await getOnDeviceModelStatus();
  if (status !== 'available') {
    if (!fallbackModel) return null;
    let fallbackReady = false;
    try {
      fallbackReady = (await withTimeout(Promise.resolve(fallbackModel.isReady()), STATUS_TIMEOUT_MS)) === true;
    } catch {
      fallbackReady = false;
    }
    // Not on this device: nothing failed, there is simply no model to ask.
    if (!fallbackReady) return null;
    try {
      let shown = false;
      const answer = await withTimeout(
        fallbackModel.prompt(
          systemPrompt,
          userPrompt,
          (text) => {
            if (shown || (text.length > 40 && isUsableModelAnswer(text, systemPrompt, userPrompt))) {
              shown = true;
              options.onPartial?.(text);
            }
          },
          { stateless: options.stateless, maxTokens: options.maxTokens, ...(options.image ? { image: options.image } : {}) }
        ),
        options.timeoutMs ?? 15_000
      );
      const usable = answer && isUsableModelAnswer(answer, systemPrompt, userPrompt) ? answer.trim() : null;
      recordModelResult(usable !== null);
      return usable;
    } catch {
      recordModelResult(false);
      return null;
    }
  }

  const ask = async (session: any): Promise<string | null> => {
    if (typeof session.promptStreaming === 'function') {
      let text = '';
      let shown = false;
      const stream = session.promptStreaming(userPrompt);
      for await (const chunk of stream as AsyncIterable<string>) {
        // Older Chrome builds stream the cumulative text; newer builds stream deltas.
        text = chunk.startsWith(text) ? chunk : text + chunk;
        // Only start showing once the opening text looks like a genuine answer.
        if (shown || (text.length > 40 && isUsableModelAnswer(text, systemPrompt, userPrompt))) {
          shown = true;
          options.onPartial?.(text);
        }
      }
      return isUsableModelAnswer(text, systemPrompt, userPrompt) ? text.trim() : null;
    }
    const answer = await session.prompt(userPrompt);
    return typeof answer === 'string' && isUsableModelAnswer(answer, systemPrompt, userPrompt) ? answer.trim() : null;
  };

  const run = async (): Promise<string | null> => {
    if (warmUpPromise) await warmUpPromise;
    if (options.stateless) {
      const session = await createSession(systemPrompt, options.onDownloadProgress);
      if (!session) return null;
      try {
        return await ask(session);
      } finally {
        destroy(session);
      }
    }
    // Chat: continue the conversation while the instructions are the same and it is still short.
    if (chat?.pending) {
      destroy(chat.base);
      chat = { ...chat, base: chat.pending, pending: null, exchanges: chat.exchanges + 1 };
    }
    if (chat && (chat.systemPrompt !== systemPrompt || chat.exchanges >= MAX_REMEMBERED_EXCHANGES)) endChat();
    if (!chat) {
      const base = await createSession(systemPrompt, options.onDownloadProgress);
      if (!base) return null;
      chat = { base, pending: null, systemPrompt, exchanges: 0 };
    }
    const current = chat;
    try {
      const canCopy = typeof current.base.clone === 'function';
      const session = canCopy ? await current.base.clone() : current.base;
      const answer = await ask(session);
      if (answer === null) {
        // Not a real answer (or nothing came back): start clean next time.
        if (canCopy) destroy(session);
        if (chat === current) endChat();
        return null;
      }
      if (chat === current) {
        if (canCopy) current.pending = session;
        else current.exchanges += 1;
      } else if (canCopy) {
        destroy(session);
      }
      return answer;
    } catch (err) {
      if (chat === current) endChat();
      throw err;
    }
  };

  const limit = options.timeoutMs ?? 30_000;
  try {
    const answer = await withTimeout(run(), limit);
    // Timed out: the half-finished conversation can't be continued.
    if (answer === null && !options.stateless) endChat();
    if (answer !== null || !options.stateless) recordModelResult(answer !== null);
    return answer;
  } catch (err) {
    console.warn('On-device model prompt failed:', err);
    if (!options.stateless) recordModelResult(false);
    return null;
  }
}

let prepareStarted = false;

/**
 * On Pixel phones, starts the one-time on-device model download in the background (Android
 * AICore manages it on the Tensor chip). Must be called from a user gesture, e.g. sending a chat
 * message. On other devices nothing is downloaded automatically. Never throws.
 */
export async function prepareOnDeviceModel(onDownloadProgress?: (fraction: number) => void): Promise<void> {
  if (prepareStarted) return;
  try {
    const status = await getOnDeviceModelStatus();
    if (status !== 'downloadable' || !(await isPixelPhone())) return;
    prepareStarted = true;
    const session = await createSession('You are a helpful assistant.', onDownloadProgress);
    session?.destroy?.();
    cachedStatus = null; // re-check availability on the next question
  } catch {
    prepareStarted = false;
  }
}


/**
 * Loads the on-device model into memory ahead of the first question (the first session can take
 * several seconds to create). Only runs when the model is already on the device. Never throws.
 */
export function warmUpOnDeviceModel(): Promise<void> {
  if (!warmUpPromise) {
    warmUpPromise = (async () => {
      try {
        if ((await getOnDeviceModelStatus()) === 'available') {
          const session = await createSession('You are a helpful assistant.');
          session?.destroy?.();
          return;
        }
        await fallbackModel?.isReady?.();
      } catch {
        // Model not usable; questions will fall back to the rule-based coach.
      }
    })();
  }
  return warmUpPromise;
}
