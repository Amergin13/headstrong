import type { Food, FoodKind, FoodNumbers, FoodUnit } from './foodList.js';
import { round1 } from '../utils/units.js';

/**
 * A scanned product: its barcode, its figures, and whether they're fit to share. Used by the phone and by the shared
 * food list's server (api/foods/barcode.ts), so both apply the same checks. No network and no storage here.
 */

/** The number if it is a real product barcode (EAN-8, UPC-A, EAN-13 or GTIN-14, with a correct last digit). */
export function readBarcodeNumber(text: string): string | undefined {
  const code = text.replace(/[\s-]/g, '');
  if (!/^(\d{8}|\d{12,14})$/.test(code)) return undefined;
  const digits = [...code].map(Number);
  const check = digits.pop() as number;
  // From the right, digits count three times and once in turn.
  const sum = digits.reverse().reduce((n, d, i) => n + d * (i % 2 ? 1 : 3), 0);
  if ((10 - (sum % 10)) % 10 !== check || Number(code) === 0) return undefined;
  // A 12-digit number is the same product as its 13-digit form, and so is a 14-digit one that starts with 0.
  if (code.length === 12) return `0${code}`;
  return code.length === 14 && code[0] === '0' ? code.slice(1) : code;
}

/** Labels a shop prints for itself (weighed cheese, deli): the same number is another food in another shop. */
export const isShopLabel = (code: string): boolean => /^(2\d|02)\d{11}$/.test(code);

/** One product is one food, whoever scanned it. */
export const productFoodId = (code: string): string => `barcode-${code}`;

export const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const MAX_NAME = 60;
const shortName = (name: string) => (name.length > MAX_NAME ? `${name.slice(0, MAX_NAME - 1).trim()}…` : name);
const MACROS = ['proteinG', 'carbsG', 'fatG'] as const;
const known = (numbers: FoodNumbers): FoodNumbers => Object.fromEntries(Object.entries(numbers).filter(([, v]) => v !== undefined)) as FoodNumbers;
/** More than 100 g of macros in 100 g is a typing mistake somewhere. */
const isPossible = (numbers: FoodNumbers, per: number) => MACROS.reduce((n, k) => n + (numbers[k] ?? 0), 0) <= per * 1.05;

/** A product as Open Food Facts gives it. */
export interface Product {
  product_name?: string;
  product_name_en?: string;
  brands?: string;
  nutriments?: Record<string, unknown>;
  serving_quantity?: unknown;
  serving_quantity_unit?: string;
  product_quantity_unit?: string;
}

/** A product as a food for 100 g or 100 ml, or undefined when it has no name. A missing figure stays unknown. */
export function foodFromProduct(code: string, product: Product): Food | undefined {
  const name = (product.product_name_en || product.product_name || '').trim();
  if (!name) return undefined;
  const brand = (product.brands ?? '').split(',')[0].trim();
  const figure = (key: string, most: number): number | undefined => {
    const raw = product.nutriments?.[key];
    const n = typeof raw === 'string' && raw.trim() ? Number(raw) : raw;
    return typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= most ? round1(n) : undefined;
  };
  const kj = figure('energy-kj_100g', 3800);
  const read: FoodNumbers = {
    kcal: figure('energy-kcal_100g', 905) ?? (kj === undefined ? undefined : Math.round(kj / 4.184)),
    proteinG: figure('proteins_100g', 100), carbsG: figure('carbohydrates_100g', 100), fatG: figure('fat_100g', 100), fibreG: figure('fiber_100g', 100),
  };
  const serving = Number(product.serving_quantity);
  const isLiquid = [product.serving_quantity_unit, product.product_quantity_unit].some((u) => /^(ml|cl|l)$/i.test(u ?? ''));
  const full = brand && !name.toLowerCase().includes(brand.toLowerCase()) ? `${name}, ${brand}` : name;
  return {
    id: productFoodId(code), barcode: code, name: shortName(full), kind: 'other', unit: isLiquid ? 'ml' : 'g', per: 100,
    usual: serving > 0 && serving <= 1000 ? Math.round(serving) : 100, numbers: isPossible(read, 100) ? known(read) : {}, source: 'open-food-facts',
  };
}

/** Only a food with its calories and all three macros is shared: the first entry stays, so it can't be a half-empty one. */
export const isCompleteFood = (food: Pick<Food, 'numbers'>): boolean => food.numbers.kcal !== undefined && MACROS.every((k) => food.numbers[k] !== undefined);

const KINDS: readonly FoodKind[] = ['protein', 'carbs', 'fat', 'greens', 'other'];
const UNITS: readonly FoodUnit[] = ['g', 'ml', 'item'];

/**
 * A food typed from its label, rebuilt from only the fields a label has, or undefined when it isn't fit for others to
 * see: no real name, an address, email or phone number in it, figures missing, or figures that can't be true.
 */
export function readLabelFood(code: string, raw: unknown): Food | undefined {
  if (!isRecord(raw) || typeof raw.name !== 'string' || !isRecord(raw.numbers)) return undefined;
  const name = raw.name.replace(/[\p{C}<>]/gu, ' ').replace(/\s+/g, ' ').trim();
  if (name.length < 2 || !/\p{L}{2}/u.test(name) || /@|https?:|www\.|\.(com|net|org|io)\b|(\d[\s-]?){7}/i.test(name)) return undefined;
  const { kind, unit, per, usual } = raw;
  if (!KINDS.includes(kind as FoodKind) || !UNITS.includes(unit as FoodUnit)) return undefined;
  const isAmount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 2000;
  if (!isAmount(per)) return undefined;
  // An item can weigh anything up to a family pizza; a weight can't hold more than itself.
  const grams = unit === 'item' ? per * 1000 : per;
  const numbers: FoodNumbers = {};
  for (const [key, most] of [['kcal', grams * 9.05], ['proteinG', grams], ['carbsG', grams], ['fatG', grams], ['fibreG', grams]] as const) {
    const v = (raw.numbers as Record<string, unknown>)[key];
    if (v === undefined) continue;
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > most) return undefined;
    numbers[key] = round1(v);
  }
  if (!isCompleteFood({ numbers }) || !isPossible(numbers, grams)) return undefined;
  return { id: productFoodId(code), barcode: code, name: shortName(name), kind: kind as FoodKind, unit: unit as FoodUnit, per, usual: isAmount(usual) ? usual : per, numbers, source: 'label' };
}
