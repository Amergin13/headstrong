import type { Food } from '../../src/engine/foodList.js';

/**
 * The shared food list: one record per barcode, in the Redis database connected to the Vercel project. The barcode is
 * the key and a record is only ever written when there is none (`SET … NX`, one step in the database), so two people
 * scanning the same product at the same moment still leave one. A record holds the product and nothing about who
 * scanned it.
 */
const TIMEOUT_MS = 4000;
const foodKey = (code: string) => `food:${code}`;

function database(): { url: string; token: string } | undefined {
  const url = (process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '').trim();
  const token = (process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
  return url && token ? { url, token } : undefined;
}

export const isFoodStoreConnected = (): boolean => Boolean(database());

/** Runs one command; throws when the database is missing or doesn't answer. */
async function run(command: Array<string | number>): Promise<unknown> {
  const db = database();
  if (!db) throw new Error('No food database is connected.');
  const res = await fetch(db.url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${db.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(command),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Food database answered ${res.status}.`);
  return ((await res.json()) as { result?: unknown }).result;
}

export async function readSharedFood(code: string): Promise<Food | undefined> {
  const saved = await run(['GET', foodKey(code)]);
  return typeof saved === 'string' ? (JSON.parse(saved) as Food) : undefined;
}

/** Adds the food unless its barcode already has one; returns the one that is in the list afterwards. */
export async function addSharedFood(code: string, food: Food): Promise<Food> {
  const added = await run(['SET', foodKey(code), JSON.stringify(food), 'NX']);
  if (added === 'OK') return food;
  const first = await readSharedFood(code);
  if (!first) throw new Error('The food was neither added nor found.');
  return first;
}

/** Foods typed from a label in this 24 hours, this one included, so nobody can fill the list with them. */
export async function countLabelFoods(): Promise<number> {
  const key = 'label-foods';
  const count = Number(await run(['INCR', key]));
  if (count === 1) await run(['EXPIRE', key, 24 * 60 * 60]);
  return count;
}
