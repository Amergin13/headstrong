import type { Food, FoodNumbers } from '../engine/foodList';
import { round1 } from '../utils/units';

/**
 * A food's barcode: read from the camera, checked, and looked up in Open Food Facts (openfoodfacts.org, open data).
 * Pictures never leave the phone; only the barcode's number is sent, and only the first time (the food is then saved).
 * Figures come from the product's label as people entered them: a missing one stays unknown, and one that can't be
 * true is dropped.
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
  // A 12-digit number is the same product as its 13-digit form.
  return code.length === 12 ? `0${code}` : code;
}

/* ---- Looking it up ---- */

const PRODUCT_URL = 'https://world.openfoodfacts.org/api/v2/product/';
const FIELDS = 'product_name,product_name_en,brands,nutriments,serving_quantity,serving_quantity_unit,product_quantity_unit';
const TIMEOUT_MS = 10_000;

export type BarcodeLookup = { status: 'found'; food: Food } | { status: 'not_found' } | { status: 'offline' };

interface Product {
  product_name?: string;
  product_name_en?: string;
  brands?: string;
  nutriments?: Record<string, unknown>;
  serving_quantity?: unknown;
  serving_quantity_unit?: string;
  product_quantity_unit?: string;
}

/** A product as a food for 100 g or 100 ml, or undefined when it has no name. */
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
  // More than 100 g of macros in 100 g is a typing mistake somewhere, so none of it can be trusted.
  const isPossible = (read.proteinG ?? 0) + (read.carbsG ?? 0) + (read.fatG ?? 0) <= 105;
  const numbers = isPossible ? (Object.fromEntries(Object.entries(read).filter(([, v]) => v !== undefined)) as FoodNumbers) : {};
  const serving = Number(product.serving_quantity);
  const isLiquid = [product.serving_quantity_unit, product.product_quantity_unit].some((u) => /^(ml|cl|l)$/i.test(u ?? ''));
  const full = brand && !name.toLowerCase().includes(brand.toLowerCase()) ? `${name}, ${brand}` : name;
  return {
    id: `barcode-${code}`, barcode: code, name: full.length > 60 ? `${full.slice(0, 59).trim()}…` : full, kind: 'other', unit: isLiquid ? 'ml' : 'g', per: 100,
    usual: serving > 0 && serving <= 1000 ? Math.round(serving) : 100, numbers,
  };
}

/** Labels a shop prints for itself (weighed cheese, deli): the same number is another food in another shop. */
const SHOP_LABEL = /^(2\d|02)\d{11}$/;

export async function lookUpBarcode(code: string, fetcher: typeof fetch = fetch): Promise<BarcodeLookup> {
  if (SHOP_LABEL.test(code)) return { status: 'not_found' };
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), TIMEOUT_MS);
  try {
    const res = await fetcher(`${PRODUCT_URL}${code}.json?fields=${FIELDS}`, { signal: stop.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (res.status === 404) return { status: 'not_found' };
    if (!res.ok) return { status: 'offline' };
    const body = (await res.json()) as { status?: number; product?: Product };
    const food = body.product && foodFromProduct(code, body.product);
    return food ? { status: 'found', food } : { status: 'not_found' };
  } catch {
    return { status: 'offline' };
  } finally {
    clearTimeout(timer);
  }
}

/* ---- Reading it from the camera ---- */

/** Bar widths of each digit, as in the left half (the right half is the same); G is L backwards. */
const L_WIDTHS = ['3211', '2221', '2122', '1411', '1132', '1231', '1114', '1312', '1213', '3112'];
const G_WIDTHS = L_WIDTHS.map((w) => [...w].reverse().join(''));
/** Which left digits are written as G gives the first digit of an EAN-13. */
const FIRST_DIGIT = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

function readDigit(runs: number[], at: number, unit: number, withG: boolean): { digit: number; set: 'L' | 'G' } | undefined {
  const widths = runs.slice(at, at + 4);
  if (widths.length < 4) return undefined;
  const total = widths[0] + widths[1] + widths[2] + widths[3];
  if (total < unit * 5 || total > unit * 9) return undefined;
  let best: { digit: number; set: 'L' | 'G'; off: number } | undefined;
  for (const [set, table] of [['L', L_WIDTHS], ['G', withG ? G_WIDTHS : []]] as const) {
    table.forEach((w, digit) => {
      const off = widths.reduce((n, x, i) => n + Math.abs((x / total) * 7 - Number(w[i])), 0);
      if (!best || off < best.off) best = { digit, set, off };
    });
  }
  return best && best.off < 1.6 ? best : undefined;
}

/** Reads an EAN-13, UPC-A or EAN-8 from one line of brightness values, or undefined. */
export function decodeBarcodeLine(line: ArrayLike<number>): string | undefined {
  const n = line.length;
  let low = Infinity;
  let high = -Infinity;
  for (let i = 0; i < n; i++) { low = Math.min(low, line[i]); high = Math.max(high, line[i]); }
  // Peaks and dips that differ by more than noise; each edge lies where the brightness is halfway between them, so a
  // blurred bar keeps its width.
  const swing = Math.max(12, (high - low) * 0.12);
  const turns: number[] = [];
  let min = 0;
  let max = 0;
  let rising = 0;
  for (let i = 1; i < n; i++) {
    if (line[i] < line[min]) min = i;
    if (line[i] > line[max]) max = i;
    if (rising >= 0 && line[max] - line[i] > swing) { turns.push(max); rising = -1; min = i; }
    else if (rising <= 0 && line[i] - line[min] > swing) { turns.push(min); rising = 1; max = i; }
  }
  if (turns.length < 40) return undefined;
  turns.push(rising > 0 ? max : min);
  const edges: number[] = [];
  for (let t = 1; t < turns.length; t++) {
    const half = (line[turns[t - 1]] + line[turns[t]]) / 2;
    const falls = line[turns[t - 1]] > line[turns[t]];
    let i = turns[t - 1];
    while (i < turns[t] && (falls ? line[i + 1] > half : line[i + 1] < half)) i++;
    edges.push(i + (line[i + 1] === line[i] ? 0.5 : (half - line[i]) / (line[i + 1] - line[i])));
  }
  const runs = edges.map((e, i) => e - (i ? edges[i - 1] : 0));
  runs.push(n - edges[edges.length - 1]);
  // Light first: odd places are dark bars.
  if (line[turns[0]] < line[turns[1]]) runs.unshift(0);
  const dark = runs.length % 2 === 0;
  const tryRuns = (r: number[]): string | undefined => {
    // A code starts with three bars of one width after a quiet margin.
    for (let s = 1; s + 43 - 1 < r.length + 1; s += 2) {
      const unit = (r[s] + r[s + 1] + r[s + 2]) / 3;
      if (!unit || r[s - 1] < unit * 4 || [0, 1, 2].some((k) => Math.abs(r[s + k] - unit) > unit * 0.7)) continue;
      for (const half of [6, 4]) {
        let at = s + 3;
        let sets = '';
        const digits: number[] = [];
        const read = (withG: boolean) => {
          for (let k = 0; k < half; k++, at += 4) {
            const d = readDigit(r, at, unit, withG);
            if (!d) return false;
            digits.push(d.digit);
            sets += d.set;
          }
          return true;
        };
        if (!read(half === 6)) continue;
        const left = sets;
        at += 5;
        if (!read(false)) continue;
        const first = half === 6 ? FIRST_DIGIT.indexOf(left) : undefined;
        if (first === -1) continue;
        const code = readBarcodeNumber(`${first ?? ''}${digits.join('')}`);
        if (code) return code;
      }
    }
    return undefined;
  };
  // Upside down reads the other way; a dark last run needs a light one after it.
  const ended = dark ? [...runs, 0] : runs;
  return tryRuns(ended) ?? tryRuns([...ended].reverse());
}

interface Detector {
  detect(source: HTMLVideoElement): Promise<Array<{ rawValue: string }>>;
}
type DetectorClass = { new (options: { formats: string[] }): Detector; getSupportedFormats(): Promise<string[]> };
const FORMATS = ['ean_13', 'ean_8', 'upc_a'];

/** Reads frames with the phone's own barcode reader where it has one, else line by line here. */
export async function createFrameReader(): Promise<(video: HTMLVideoElement) => Promise<string | undefined>> {
  const Native = (globalThis as { BarcodeDetector?: DetectorClass }).BarcodeDetector;
  const formats = Native ? await Native.getSupportedFormats().then((f) => FORMATS.filter((x) => f.includes(x)), () => []) : [];
  const detector = Native && formats.includes('ean_13') ? new Native({ formats }) : undefined;
  const canvas = document.createElement('canvas');
  const byLines = (video: HTMLVideoElement): string | undefined => {
    const width = Math.min(1280, video.videoWidth);
    const height = Math.round((video.videoHeight / video.videoWidth) * width);
    if (!width || !height) return undefined;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return undefined;
    ctx.drawImage(video, 0, 0, width, height);
    for (let k = 0; k < 15; k++) {
      // From the middle out, where the code is held.
      const y = Math.round(height * (0.5 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.05));
      const { data } = ctx.getImageData(0, y, width, 1);
      const line = new Float32Array(width);
      for (let i = 0; i < width; i++) line[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
      const code = decodeBarcodeLine(line);
      if (code) return code;
    }
    return undefined;
  };
  return async (video) => {
    if (video.readyState < 2) return undefined;
    if (!detector) return byLines(video);
    try {
      for (const { rawValue } of await detector.detect(video)) {
        const code = readBarcodeNumber(rawValue);
        if (code) return code;
      }
      return undefined;
    } catch {
      return byLines(video);
    }
  };
}
