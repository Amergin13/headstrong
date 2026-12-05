/** Request helpers shared by the serverless functions. */

/** A JSON request body as an object: parsed when it arrives as text, {} when missing or not an object. */
export function parseBody(raw: unknown): Record<string, unknown> {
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

/** The WHOOP client secret, from Vercel env only (never in client code). */
export const getWhoopClientSecret = (): string => process.env.WHOOP_CLIENT_SECRET || '';
