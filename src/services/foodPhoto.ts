/**
 * A photo of food, guessed by the model and confirmed by the athlete (H3-01).
 *
 * The photo is made small on the phone and sent once, with nothing about the athlete, through
 * `promptOnDeviceModel` (the cloud coach, with the athlete's cloud consent). The reply is only a best
 * guess: every number is checked here, a name is shown only if it passes the AI guidelines (no clinical
 * advice, no vague words: `AI_GUIDELINES_SOURCE_CONTEXT`), and nothing is logged until the athlete has
 * looked at each food and pressed Add. The fact-based fallback is the food search: without a model, or
 * with a reply that doesn't hold up, nothing is guessed.
 */
import { promptOnDeviceModel } from './onDeviceModel';
import { vagueTermIn } from '../engine/contentStrategy';
import { clinicalAdviceIn } from './factChecks';
import type { FoodNumbers } from '../engine/nutrition';
import { foodNameSaid } from '../engine/foodRequests';

export interface FoodPhotoItem {
  name: string;
  grams: number;
  /** For the grams given. */
  numbers: FoodNumbers;
}

export type FoodPhotoGuess = { status: 'guessed'; items: FoodPhotoItem[] } | { status: 'no_food' } | { status: 'unavailable' };

/** The photo sent: JPEG, its longest side at most this many pixels. */
export const FOOD_PHOTO_MAX_SIDE = 768;
/** The most foods read from one photo. */
const MAX_ITEMS = 6;

export const FOOD_PHOTO_SYSTEM_PROMPT = [
  'You estimate the food in a photo for a food log.',
  'Name each separate food on the plate or in the picture in plain words (for example "Grilled chicken breast", "White rice"), at most 6.',
  'Estimate how many grams of each is there, and its calories, protein, carbs and fat for that amount.',
  'If there is no food in the photo, return an empty list.',
  'Reply only with JSON: {"items":[{"name":string,"grams":number,"kcal":number,"protein_g":number,"carbs_g":number,"fat_g":number}]}.',
].join(' ');

const replyNumber = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : undefined);
const round = (v: number) => Math.round(v * 10) / 10;

/**
 * The model's reply as foods, or undefined when it can't be trusted. A food is kept only with a plain
 * name, a weight between 1 g and 2 kg, and numbers that fit together: no macro above the food's weight,
 * and calories within reach of what its protein, carbs and fat add up to (4, 4 and 9 per gram).
 */
export function readFoodPhotoReply(reply: string): FoodPhotoItem[] | undefined {
  const json = reply.slice(reply.indexOf('{'), reply.lastIndexOf('}') + 1);
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return undefined;
  }
  const raw = (parsed as { items?: unknown })?.items;
  if (!Array.isArray(raw)) return undefined;
  const items: FoodPhotoItem[] = [];
  for (const r of raw.slice(0, MAX_ITEMS)) {
    const row = (r ?? {}) as Record<string, unknown>;
    // Only the food's name, never a description of it: the same reading as a food typed in the coach.
    const name = typeof row.name === 'string' ? foodNameSaid(row.name) : '';
    const grams = replyNumber(row.grams);
    const kcal = replyNumber(row.kcal);
    const proteinG = replyNumber(row.protein_g);
    const carbsG = replyNumber(row.carbs_g);
    const fatG = replyNumber(row.fat_g);
    if (!/^[\p{L}][\p{L}\p{N} ,'()&/-]{1,59}$/u.test(name) || clinicalAdviceIn(name) || vagueTermIn(name)) continue;
    if (grams === undefined || grams < 1 || grams > 2000) continue;
    if ([kcal, proteinG, carbsG, fatG].some((v) => v === undefined || (v as number) < 0)) continue;
    const p = proteinG as number;
    const c = carbsG as number;
    const f = fatG as number;
    if (p + c + f > grams * 1.05) continue;
    const fromMacros = p * 4 + c * 4 + f * 9;
    if (Math.abs((kcal as number) - fromMacros) > Math.max(40, fromMacros * 0.25)) continue;
    items.push({
      name: name.charAt(0).toUpperCase() + name.slice(1),
      grams: Math.round(grams),
      numbers: { kcal: Math.round(kcal as number), proteinG: round(p), carbsG: round(c), fatG: round(f) },
    });
  }
  return items;
}

/** The photo as a small JPEG (base64, no data: prefix), so it sends quickly and costs little. */
export async function shrinkFoodPhoto(file: Blob): Promise<{ dataUrl: string; base64: string }> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, FOOD_PHOTO_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
  return { dataUrl, base64: dataUrl.slice(dataUrl.indexOf(',') + 1) };
}

/** Asks the model what food is in the photo. Never logs anything. */
export async function guessFoodPhoto(base64Jpeg: string): Promise<FoodPhotoGuess> {
  const reply = await promptOnDeviceModel(FOOD_PHOTO_SYSTEM_PROMPT, 'What food is in this photo, and how much?', {
    stateless: true,
    maxTokens: 500,
    timeoutMs: 25_000,
    image: { mimeType: 'image/jpeg', data: base64Jpeg },
  });
  if (!reply) return { status: 'unavailable' };
  const items = readFoodPhotoReply(reply);
  if (!items) return { status: 'unavailable' };
  return items.length ? { status: 'guessed', items } : { status: 'no_food' };
}
