import type { Food } from '../engine/foodList';
import { isCompleteFood, isShopLabel, productFoodId, readBarcodeNumber } from '../engine/productFood';

/**
 * A food's barcode: read from the camera, checked, and looked up in the shared food list (api/foods/barcode.ts), which
 * adds the product the first time anyone scans it. Pictures never leave the phone; only the barcode's number is sent,
 * and, for a product nobody has, what its label says.
 */

/* ---- Looking it up ---- */

const LOOKUP_URL = '/api/foods/barcode';
const TIMEOUT_MS = 15_000;

export type BarcodeLookup = { status: 'found'; food: Food } | { status: 'not_found' } | { status: 'offline' };

async function askFoodList(code: string, label: Food | undefined, fetcher: typeof fetch): Promise<BarcodeLookup> {
  if (isShopLabel(code)) return { status: 'not_found' };
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), TIMEOUT_MS);
  try {
    const { name, kind, unit, per, usual, numbers } = label ?? ({} as Food);
    const res = await fetcher(LOOKUP_URL, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'omit', signal: stop.signal,
      body: JSON.stringify({ code, ...(label ? { food: { name, kind, unit, per, usual, numbers } } : {}) }),
    });
    if (!res.ok) return { status: 'offline' };
    const body = (await res.json()) as { status?: string; food?: Food; shared?: boolean };
    if (body.status === 'found' && body.food?.name) return { status: 'found', food: { ...body.food, ...(body.shared ? { shared: true } : {}) } };
    return { status: body.status === 'not_found' ? 'not_found' : 'offline' };
  } catch {
    return { status: 'offline' };
  } finally {
    clearTimeout(timer);
  }
}

export const lookUpBarcode = (code: string, fetcher: typeof fetch = fetch): Promise<BarcodeLookup> => askFoodList(code, undefined, fetcher);

/**
 * Puts a food saved on this phone in the shared list, and returns the list's own entry: this one, or the one someone
 * added before it. Undefined when there is nothing to share, or the list can't take it now (the next scan tries again).
 */
export async function shareScannedFood(food: Food, fetcher: typeof fetch = fetch): Promise<Food | undefined> {
  if (!food.barcode || food.shared || !isCompleteFood(food)) return undefined;
  const isFromLabel = food.source === 'label' || food.id !== productFoodId(food.barcode);
  const result = await askFoodList(food.barcode, isFromLabel ? food : undefined, fetcher);
  return result.status === 'found' && result.food.shared ? result.food : undefined;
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
