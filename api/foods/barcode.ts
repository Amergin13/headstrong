import { applyCors } from '../_lib/cors.js';
import { addSharedFood, countLabelFoods, isFoodStoreConnected, readSharedFood } from '../_lib/foodStore.js';
import { clientAddress, createRateLimiter, fromTheApp } from '../_lib/guard.js';
import { parseBody } from '../_lib/http.js';
import { emitServerMetric } from '../_lib/metrics.js';
import type { Food } from '../../src/engine/foodList.js';
import { foodFromProduct, isCompleteFood, isShopLabel, readBarcodeNumber, readLabelFood, type Product } from '../../src/engine/productFood.js';

/**
 * Finds the food for a barcode (`/api/foods/barcode`), and adds it to the shared food list the first time anyone scans it.
 *
 * The list is read first, then Open Food Facts (openfoodfacts.org, open data). The phone sends only the number, so the
 * figures saved from Open Food Facts are always its own. A product it doesn't have can be sent as typed from its label
 * (`food`). Whatever is in the list first stays, and everyone who scans that barcode gets it. Nothing about the person
 * is read or saved.
 */
const PRODUCT_URL = 'https://world.openfoodfacts.org/api/v2/product/';
const FIELDS = 'product_name,product_name_en,brands,nutriments,serving_quantity,serving_quantity_unit,product_quantity_unit';
const PRODUCT_TIMEOUT_MS = 7000;
const MAX_LABEL_FOODS_A_DAY = 300;

const limiter = createRateLimiter([
  { windowMs: 60_000, max: 20 },
  { windowMs: 24 * 60 * 60_000, max: 300 },
]);

/** Test-only: forget recorded requests. */
export const resetFoodRateLimitForTests = (): void => limiter.reset();

/** The product in Open Food Facts; 'unknown' when it isn't there, 'unreachable' when it doesn't answer. */
async function askOpenFoodFacts(code: string): Promise<Food | 'unknown' | 'unreachable'> {
  try {
    const res = await fetch(`${PRODUCT_URL}${code}.json?fields=${FIELDS}`, { headers: { 'User-Agent': 'food-lookup/1.0' }, signal: AbortSignal.timeout(PRODUCT_TIMEOUT_MS) });
    if (res.status === 404) return 'unknown';
    if (!res.ok) return 'unreachable';
    const body = (await res.json()) as { product?: Product };
    return (body.product && foodFromProduct(code, body.product)) ?? 'unknown';
  } catch {
    return 'unreachable';
  }
}

export default async function handler(req: any, res: any) {
  if (applyCors(req, res, 'GET,POST,OPTIONS')) return;
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'GET') return res.status(200).json({ configured: isFoodStoreConnected() });
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const answer = (status: number, outcome: string, body: Record<string, unknown>) => {
    emitServerMetric('food.barcode.request', 1, { outcome });
    return res.status(status).json(body);
  };
  if (!fromTheApp(req)) return answer(403, 'refused_origin', { error: 'The food list answers the Treise app only.' });
  if (limiter.over(clientAddress(req))) {
    res.setHeader('Retry-After', '60');
    return answer(429, 'rate_limited', { error: 'Too many lookups. Try again in a minute.' });
  }

  const body = parseBody(req.body);
  const code = typeof body.code === 'string' ? readBarcodeNumber(body.code) : undefined;
  if (!code || isShopLabel(code)) return answer(400, 'not_a_product', { error: 'Expected a product barcode.' });

  // The list being down never stops a lookup: the food is found, and added on a later scan.
  let isListUp = isFoodStoreConnected();
  const attempt = async <T>(work: () => Promise<T>): Promise<T | undefined> => {
    if (!isListUp) return undefined;
    try {
      return await work();
    } catch (problem) {
      console.error('[foods]', problem instanceof Error ? problem.message : 'The food database failed.');
      isListUp = false;
      return undefined;
    }
  };
  const add = async (food: Food, outcome: string) => {
    const inList = await attempt(() => addSharedFood(code, food));
    return answer(200, inList ? outcome : 'found_not_saved', { status: 'found', food: inList ?? food, shared: Boolean(inList) });
  };

  const listed = await attempt(() => readSharedFood(code));
  if (listed) return answer(200, 'in_list', { status: 'found', food: listed, shared: true });

  const product = await askOpenFoodFacts(code);
  if (typeof product === 'object' && isCompleteFood(product)) return add(product, 'added_product');

  const label = body.food === undefined ? undefined : readLabelFood(code, body.food);
  // Only when Open Food Facts has answered: its own figures come before typed ones, and the first entry stays.
  if (label && product !== 'unreachable') {
    const count = await attempt(countLabelFoods);
    if (count !== undefined && count <= MAX_LABEL_FOODS_A_DAY) return add(label, 'added_label');
    return answer(200, 'label_not_saved', { status: 'found', food: label, shared: false });
  }
  if (typeof product === 'object') return answer(200, 'found_incomplete', { status: 'found', food: product, shared: false });
  if (product === 'unknown') return answer(200, 'not_found', { status: 'not_found' });
  return answer(502, 'unreachable', { error: "Open Food Facts didn't answer." });
}
