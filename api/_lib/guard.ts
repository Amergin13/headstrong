import { isTrustedOriginOrSameSite } from './cors.js';

/** Who may call a function, and how often. Shared by the coach and the food list. */

export interface RateLimit {
  windowMs: number;
  max: number;
}

export function clientAddress(req: any): string {
  const forwarded = String(req?.headers?.['x-forwarded-for'] || '').split(',')[0].trim();
  return forwarded || String(req?.headers?.['x-real-ip'] || '').trim() || 'unknown';
}

/**
 * Per-address request limits, kept in the function instance's memory: a burst from one address hits the
 * same warm instance. `over` is true when the address is past a limit; otherwise it records the request.
 */
export function createRateLimiter(limits: readonly RateLimit[]) {
  const recent = new Map<string, number[]>();
  const longest = Math.max(...limits.map((l) => l.windowMs));
  return {
    over(address: string, now = Date.now()): boolean {
      const times = (recent.get(address) ?? []).filter((t) => now - t < longest);
      if (limits.some((l) => times.filter((t) => now - t < l.windowMs).length >= l.max)) {
        recent.set(address, times);
        return true;
      }
      times.push(now);
      recent.set(address, times);
      if (recent.size > 5000) {
        for (const [key, list] of recent) if (!list.some((t) => now - t < longest)) recent.delete(key);
      }
      return false;
    },
    reset: (): void => recent.clear(),
  };
}

/**
 * Only the app may ask: a browser POST always carries Origin, and the app calls from its own host
 * (any domain or preview it is served on) or an allowlisted one. Scripts without a browser Origin are
 * refused. A forged Origin can still get through, which is what the rate limit is for.
 */
export function fromTheApp(req: any): boolean {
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
