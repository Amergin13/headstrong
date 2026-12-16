import { COMMON_FOODS, type Food, type FoodKind, type FoodNumbers, type FoodUnit } from './foodList';
import { round1 } from '../utils/units';
import type { WeekDayChanges, WeekdayShort } from './types';

/**
 * Nutrition (H3): what was eaten, against whatever the athlete has: daily targets, a meal plan, both or neither.
 * The page is the same for all of them. A target is optional number by number; a meal's suggested foods are
 * optional too. Only what was eaten is saved; what's left is worked out here, so nothing can disagree.
 * A figure nobody gave is unknown and is counted as unknown, never as zero. Treise sets no calorie target.
 */
export type { Food, FoodKind, FoodNumbers, FoodUnit };
export type DayKind = 'training' | 'rest';
export type NutrientKey = 'kcal' | 'proteinG' | 'carbsG' | 'fatG' | 'fibreG';

export const NUTRIENT_KEYS: readonly NutrientKey[] = ['kcal', 'proteinG', 'carbsG', 'fatG', 'fibreG'];
/** The four every food should have; fibre is often left off a label. */
const MACRO_KEYS: readonly NutrientKey[] = ['proteinG', 'kcal', 'carbsG', 'fatG'];
export const NUTRIENT_LABEL: Record<NutrientKey, string> = { kcal: 'Calories', proteinG: 'Protein', carbsG: 'Carbs', fatG: 'Fat', fibreG: 'Fibre' };
export const NUTRIENT_UNIT: Record<NutrientKey, string> = { kcal: 'kcal', proteinG: 'g', carbsG: 'g', fatG: 'g', fibreG: 'g' };

/** Below this many calories a day a target is a matter for a doctor or registered dietitian, so it isn't saved. */
export const LOWEST_DAILY_KCAL = 1200;

/** Targets from a date on. `rest` replaces `every` on rest days. */
export interface FoodTarget {
  from: string;
  every: FoodNumbers;
  rest?: FoodNumbers;
}

/** A food a meal offers. `numbers` are the plan's own for this amount; without them the food list is used. */
export interface MealSuggestion {
  id: string;
  name: string;
  amount: number;
  unit: FoodUnit;
  days: 'every' | DayKind;
  foodId?: string;
  kind?: FoodKind;
  numbers?: FoodNumbers;
}

export interface Meal {
  id: string;
  name: string;
  suggestions: MealSuggestion[];
}

/** Something eaten. Its numbers are copied in, so later changes to a food or plan never rewrite a past day. */
export interface FoodEntry {
  id: string;
  date: string;
  mealId: string;
  mealName: string;
  name: string;
  amount: number;
  unit: FoodUnit;
  numbers: FoodNumbers;
  foodId?: string;
  kind?: FoodKind;
  suggestionId?: string;
}

export interface NutritionData {
  version: 1;
  targets: FoodTarget[];
  meals: Meal[];
  entries: FoodEntry[];
  /** Foods the athlete typed in from a label. */
  foods: Food[];
  /** Days the athlete marked as training or rest themselves. */
  dayKinds: Record<string, DayKind>;
  /** The bodyweight the targets and amounts were written for. */
  writtenForKg?: number;
}

export const newNutritionId = (): string => `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export function emptyNutrition(): NutritionData {
  return {
    version: 1,
    targets: [],
    meals: ['Breakfast', 'Lunch', 'Snack', 'Dinner'].map((name) => ({ id: `meal-${name.toLowerCase()}`, name, suggestions: [] })),
    entries: [],
    foods: [],
    dayKinds: {},
  };
}

/* ---- Numbers ---- */


export function scaleNumbers(numbers: FoodNumbers, factor: number): FoodNumbers {
  const out: FoodNumbers = {};
  for (const k of NUTRIENT_KEYS) if (numbers[k] !== undefined) out[k] = round1((numbers[k] as number) * factor);
  return out;
}

export const numbersForAmount = (food: Food, amount: number): FoodNumbers => scaleNumbers(food.numbers, amount / food.per);

export interface NumberTotal {
  total: number;
  /** Foods with no figure for this nutrient: the total is at least this much. */
  unknown: number;
}

export function totalNumbers(items: Array<{ numbers: FoodNumbers }>): Record<NutrientKey, NumberTotal> {
  const out = {} as Record<NutrientKey, NumberTotal>;
  for (const k of NUTRIENT_KEYS) {
    out[k] = { total: round1(items.reduce((n, i) => n + (i.numbers[k] ?? 0), 0)), unknown: items.filter((i) => i.numbers[k] === undefined).length };
  }
  return out;
}

const hasAny = (n?: FoodNumbers): n is FoodNumbers => Boolean(n && NUTRIENT_KEYS.some((k) => (n[k] ?? 0) > 0));

/* ---- Foods ---- */

const tidy = (s: string) => s.toLowerCase().replace(/[^a-z0-9%]+/g, ' ').trim();

export const allFoods = (data: NutritionData): Food[] => [...data.foods, ...COMMON_FOODS];

/** The food a typed name means: its own name, a name it's also known by, or its first word ("Chicken breast, raw"). */
export function findFoodNamed(name: string, foods: readonly Food[]): Food | undefined {
  const wanted = tidy(name);
  if (!wanted) return undefined;
  const names = (f: Food) => [f.name, f.name.split(',')[0], ...(f.also ?? [])].map(tidy);
  return foods.find((f) => names(f).includes(wanted)) ?? foods.find((f) => names(f).some((n) => n.length > 3 && ` ${wanted} `.includes(` ${n} `)));
}

export function searchFoods(query: string, data: NutritionData): Food[] {
  const words = tidy(query).split(' ').filter(Boolean);
  const matches = allFoods(data).filter((f) => {
    const text = [f.name, ...(f.also ?? [])].map(tidy).join(' ');
    return words.every((w) => text.includes(w));
  });
  if (words.length) return matches;
  // Nothing typed: what was eaten most recently comes first.
  const recent = [...data.entries].reverse().map((e) => e.foodId);
  const rank = (f: Food) => (recent.includes(f.id) ? recent.indexOf(f.id) : Infinity);
  return [...matches].sort((a, b) => (rank(a) === rank(b) ? 0 : rank(a) - rank(b)));
}

const KIND_NUTRIENT: Partial<Record<FoodKind, NutrientKey>> = { protein: 'proteinG', carbs: 'carbsG', fat: 'fatG' };
const roundAmount = (n: number, unit: FoodUnit) => (unit === 'item' ? Math.max(1, Math.round(n)) : Math.max(5, Math.round(n / 5) * 5));

export interface FoodSwap {
  food: Food;
  amount: number;
  numbers: FoodNumbers;
}

/** Foods of the same kind, in the amount that gives the same protein, carbs or fat (greens: the same weight). */
export function foodSwaps(item: Pick<FoodEntry, 'foodId' | 'kind' | 'amount' | 'unit' | 'numbers'>, data: NutritionData): FoodSwap[] {
  const key = item.kind && KIND_NUTRIENT[item.kind];
  if (!item.kind || item.kind === 'other' || (key && !(item.numbers[key] ?? 0))) return [];
  return allFoods(data)
    .filter((f) => f.kind === item.kind && f.id !== item.foodId && (!key || (f.numbers[key] ?? 0) > 0))
    .map((food) => {
      const raw = key ? ((item.numbers[key] as number) / (food.numbers[key] as number)) * food.per : food.unit === item.unit ? item.amount : food.usual;
      const amount = roundAmount(raw, food.unit);
      return { food, amount, numbers: numbersForAmount(food, amount) };
    });
}

/* ---- The day ---- */

/** Training or rest, in this order: what the athlete marked, a workout done that day, then their training days. */
export function dayKindFor(
  data: NutritionData,
  date: string,
  training: { days: WeekdayShort[]; trainedDates: ReadonlySet<string>; isTrainingDate: (date: string, days: WeekdayShort[], changes?: WeekDayChanges) => boolean; changes?: WeekDayChanges }
): DayKind {
  if (data.dayKinds[date]) return data.dayKinds[date];
  if (training.trainedDates.has(date)) return 'training';
  // Training days never picked: every day uses the training-day numbers.
  if (!training.days.length) return 'training';
  return training.isTrainingDate(date, training.days, training.changes) ? 'training' : 'rest';
}

/** Whether training and rest days differ at all; if not, the page never mentions them. */
export const usesDayKinds = (data: NutritionData): boolean =>
  Boolean(currentTarget(data)?.rest) || data.meals.some((m) => m.suggestions.some((s) => s.days !== 'every'));

const currentTarget = (data: NutritionData): FoodTarget | undefined => data.targets[data.targets.length - 1];

/** The target in force on a date: the last one that started by then. */
export function targetOn(data: NutritionData, date: string, kind: DayKind): FoodNumbers {
  const t = [...data.targets].reverse().find((x) => x.from <= date);
  if (!t) return {};
  return kind === 'rest' && t.rest ? t.rest : t.every;
}

/** Saves targets from `date` on; earlier days keep the target they had. */
export function setTarget(data: NutritionData, date: string, every: FoodNumbers, rest?: FoodNumbers): NutritionData {
  const before = data.targets.filter((t) => t.from < date);
  return { ...data, targets: [...before, { from: date, every, ...(rest ? { rest } : {}) }] };
}

export const isTargetTooLow = (n: FoodNumbers): boolean => n.kcal !== undefined && n.kcal > 0 && n.kcal < LOWEST_DAILY_KCAL;

export function suggestionNumbers(s: MealSuggestion, data: NutritionData): FoodNumbers {
  if (s.numbers) return s.numbers;
  const food = allFoods(data).find((f) => f.id === s.foodId);
  return food && food.unit === s.unit ? numbersForAmount(food, s.amount) : {};
}

export interface MealOnDay {
  meal: Meal;
  eaten: FoodEntry[];
  /** Suggested for this kind of day. */
  suggested: MealSuggestion[];
  /** Suggested and not eaten yet. Empty once anything was eaten in this meal without the suggestion. */
  toAdd: MealSuggestion[];
}

export interface NutrientOnDay extends NumberTotal {
  key: NutrientKey;
  target?: number;
  /** Target minus eaten, in whole numbers so it always adds up with what's shown; below zero when past it. */
  left?: number;
}

export interface FoodDay {
  date: string;
  kind: DayKind;
  meals: MealOnDay[];
  nutrients: Record<NutrientKey, NutrientOnDay>;
  eatenCount: number;
  /** Foods eaten with a calorie, protein, carbs or fat figure missing: the totals are at least this high. */
  incompleteCount: number;
}

export function buildFoodDay(data: NutritionData, date: string, kind: DayKind): FoodDay {
  const entries = data.entries.filter((e) => e.date === date);
  const target = targetOn(data, date, kind);
  const totals = totalNumbers(entries);
  const nutrients = {} as Record<NutrientKey, NutrientOnDay>;
  for (const key of NUTRIENT_KEYS) {
    const goal = target[key];
    nutrients[key] = { key, ...totals[key], ...(goal ? { target: goal, left: Math.round(goal) - Math.round(totals[key].total) } : {}) };
  }
  // Food logged in a meal that was later removed still shows, under the name it had.
  const gone = entries.filter((e) => !data.meals.some((m) => m.id === e.mealId));
  const goneMeals: Meal[] = [...new Map(gone.map((e) => [e.mealId, { id: e.mealId, name: e.mealName, suggestions: [] }])).values()];
  const meals = [...data.meals, ...goneMeals].map((meal): MealOnDay => {
    const eaten = entries.filter((e) => e.mealId === meal.id);
    const suggested = meal.suggestions.filter((s) => s.days === 'every' || s.days === kind);
    return { meal, eaten, suggested, toAdd: suggested.filter((s) => !eaten.some((e) => e.suggestionId === s.id)) };
  });
  return { date, kind, meals, nutrients, eatenCount: entries.length, incompleteCount: entries.filter((e) => MACRO_KEYS.some((k) => e.numbers[k] === undefined)).length };
}

/* ---- Changes ---- */

export function eatSuggestions(data: NutritionData, date: string, meal: Meal, suggestions: MealSuggestion[]): { data: NutritionData; addedIds: string[] } {
  const added = suggestions.map((s): FoodEntry => ({
    id: newNutritionId(), date, mealId: meal.id, mealName: meal.name, name: s.name, amount: s.amount, unit: s.unit,
    numbers: suggestionNumbers(s, data), suggestionId: s.id, ...(s.foodId ? { foodId: s.foodId } : {}), ...(s.kind ? { kind: s.kind } : {}),
  }));
  return { data: { ...data, entries: [...data.entries, ...added] }, addedIds: added.map((e) => e.id) };
}

export const addEntry = (data: NutritionData, entry: FoodEntry): NutritionData => ({ ...data, entries: [...data.entries, entry] });
export const removeEntries = (data: NutritionData, ids: string[]): NutritionData => ({ ...data, entries: data.entries.filter((e) => !ids.includes(e.id)) });
export const replaceEntry = (data: NutritionData, entry: FoodEntry): NutritionData => ({ ...data, entries: data.entries.map((e) => (e.id === entry.id ? entry : e)) });
export const updateMeal = (data: NutritionData, id: string, change: (meal: Meal) => Meal): NutritionData => ({ ...data, meals: data.meals.map((m) => (m.id === id ? change(m) : m)) });

/* ---- Another bodyweight ---- */

/** Changes smaller than this are day-to-day water, not a new weight. */
export const WEIGHT_CHANGE_WORTH_SCALING_KG = 1;

/**
 * The same plan for another bodyweight: targets and suggested amounts move by the same share as the weight.
 * Only ever run when the athlete asks; nothing eaten changes. Undefined when there is nothing to scale from.
 */
export function scaleToWeight(data: NutritionData, toKg: number, date: string): NutritionData | undefined {
  const fromKg = data.writtenForKg;
  if (!fromKg || !(toKg > 0)) return undefined;
  const factor = toKg / fromKg;
  const target = currentTarget(data);
  const whole = (n: FoodNumbers): FoodNumbers => {
    const out: FoodNumbers = {};
    for (const k of NUTRIENT_KEYS) if (n[k] !== undefined) out[k] = k === 'kcal' ? Math.round(((n[k] as number) * factor) / 5) * 5 : Math.round((n[k] as number) * factor);
    return out;
  };
  const meals = data.meals.map((m) => ({
    ...m,
    suggestions: m.suggestions.map((s) => {
      const amount = roundAmount(s.amount * factor, s.unit);
      return { ...s, amount, ...(s.numbers ? { numbers: scaleNumbers(s.numbers, amount / s.amount) } : {}) };
    }),
  }));
  const next: NutritionData = { ...data, meals, writtenForKg: Math.round(toKg * 10) / 10 };
  return target ? setTarget(next, date, whole(target.every), target.rest && whole(target.rest)) : next;
}

/* ---- A pasted meal plan ---- */

export interface ParsedMealPlan {
  meals: Meal[];
  every?: FoodNumbers;
  rest?: FoodNumbers;
  writtenForKg?: number;
  /** Lines that couldn't be read, shown so nothing disappears silently. */
  unread: string[];
}

const LETTER_KEY: Record<string, NutrientKey> = { p: 'proteinG', protein: 'proteinG', f: 'fatG', fat: 'fatG', c: 'carbsG', carb: 'carbsG', carbs: 'carbsG', fi: 'fibreG', fibre: 'fibreG', fiber: 'fibreG', kcal: 'kcal', cal: 'kcal', cals: 'kcal', calories: 'kcal' };
const NUTRIENT_WORDS = 'protein|fibre|fiber|carbs?|calories|cals?|kcal|fat|fi|p|f|c';

/** "P40 F5 C50", "40 g protein, 2,075 kcal" and the like. */
export function readNutrientWords(text: string): FoodNumbers {
  const out: FoodNumbers = {};
  const clean = text.toLowerCase().replace(/(\d),(\d{3})\b/g, '$1$2');
  const put = (word: string, value: string) => {
    const key = LETTER_KEY[word];
    if (key && out[key] === undefined) out[key] = Number(value);
  };
  // Short forms first ("P40"), then each part on its own: "protein: 200 g" or "200 g protein".
  const rest = clean.replace(/\b(fi|p|f|c)(\d+(?:\.\d+)?)\s*g?\b/g, (_, word: string, value: string) => {
    put(word, value);
    return ',';
  });
  const wordFirst = new RegExp(`\\b(${NUTRIENT_WORDS})\\s*:?\\s*(\\d+(?:\\.\\d+)?)`, 'g');
  const numberFirst = new RegExp(`(\\d+(?:\\.\\d+)?)\\s*g?\\s*(?:of\\s+)?(${NUTRIENT_WORDS})\\b`, 'g');
  for (const part of rest.split(/[,;]/)) {
    if (/^\W*[a-z]/.test(part)) for (const m of part.matchAll(wordFirst)) put(m[1], m[2]);
    else for (const m of part.matchAll(numberFirst)) put(m[2], m[1]);
  }
  return out;
}

/** 4 kcal per gram of protein and carbs and 9 per gram of fat, when a plan gives grams but no calories. */
export const kcalFromMacros = (n: FoodNumbers): number => Math.round((n.proteinG ?? 0) * 4 + (n.carbsG ?? 0) * 4 + (n.fatG ?? 0) * 9);

/** Numbers a plan gives for a food are its own count: what it leaves out, it counts as none. */
function planNumbers(stated: FoodNumbers): FoodNumbers | undefined {
  if (!hasAny(stated)) return undefined;
  if (stated.kcal !== undefined && stated.proteinG === undefined && stated.carbsG === undefined && stated.fatG === undefined) return stated;
  const full = { proteinG: 0, carbsG: 0, fatG: 0, fibreG: 0, ...stated };
  return { kcal: stated.kcal ?? kcalFromMacros(full), ...full };
}

const UNIT_G: Record<string, [FoodUnit, number]> = { g: ['g', 1], gram: ['g', 1], grams: ['g', 1], kg: ['g', 1000], oz: ['g', 28.35], ml: ['ml', 1], tbsp: ['ml', 15], tsp: ['ml', 5] };

function readFood(text: string, days: MealSuggestion['days'], id: string, needsAmount: boolean): MealSuggestion | undefined {
  const stated = /\(([^)]*)\)/.exec(text)?.[1];
  const body = text.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  const measured = /(\d+(?:\.\d+)?)\s*(kg|grams?|g|oz|ml|tbsp|tsp)\b/i.exec(body);
  const counted = measured ? null : /^(\d+)\s*x?\s+/i.exec(body);
  const rest = body.replace((measured ?? counted)?.[0] ?? '', ' ').replace(/^\s*(of|[-•*])\s+/i, '').replace(/\s+/g, ' ').trim();
  // "Chicken or turkey": the first is suggested; the others are there as swaps.
  const name = rest.split(/\s+or\s+/i)[0].trim();
  if (!/[a-z]{2}/i.test(name)) return undefined;
  const food = findFoodNamed(name, COMMON_FOODS);
  // A line of its own with no amount and no known food is a note, not a food.
  if (needsAmount && !measured && !counted && !food) return undefined;
  let [unit, factor]: [FoodUnit, number] = measured ? UNIT_G[measured[2].toLowerCase()] : ['item', 1];
  let amount = Math.round(Number((measured ?? counted)?.[1] ?? 1) * factor);
  // Oils are listed by weight: a 15 ml tablespoon is about 14 g.
  if (unit === 'ml' && food?.kind === 'fat') [unit, amount] = ['g', Math.round(amount * 0.92)];
  if (!measured && !counted && food) [unit, amount] = [food.unit, food.usual];
  const numbers = stated ? planNumbers(readNutrientWords(stated)) : undefined;
  return {
    id, name: name.charAt(0).toUpperCase() + name.slice(1), amount, unit, days,
    ...(food ? { foodId: food.id, kind: food.kind } : {}),
    ...(numbers ? { numbers } : {}),
  };
}

/**
 * Reads a plan written as text: "Training days" / "Rest days" headings, "Meal 1: oats 80 g, eggs 3" lines, an
 * optional "Target:" line under each heading and an optional "Written for 80 kg". Nothing is saved from here;
 * the athlete checks it first.
 */
export function parseMealPlan(text: string): ParsedMealPlan {
  const meals = new Map<string, Meal>();
  const out: ParsedMealPlan = { meals: [], unread: [] };
  let days: MealSuggestion['days'] = 'every';
  let open: Meal | undefined;
  const addFoods = (meal: Meal, foods: string, ownLine: boolean): void => {
    // Commas inside brackets belong to the numbers, not the list.
    for (const part of foods.split(/[,;+](?![^()]*\))/).map((p) => p.trim()).filter(Boolean)) {
      const s = readFood(part, days, `${meal.id}-${meal.suggestions.length + 1}`, ownLine);
      if (s) meal.suggestions.push(s);
      else out.unread.push(part);
    }
  };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim().replace(/^[-•*]\s*/, '');
    if (!line) continue;
    if (/^(every|all|training|workout|rest|non-?training)\s+days?\b[:\s]*$/i.test(line)) {
      days = /^(rest|non)/i.test(line) ? 'rest' : /^(every|all)/i.test(line) ? 'every' : 'training';
      open = undefined;
      continue;
    }
    const weight = /^written for\s+(\d+(?:\.\d+)?)\s*(kg|lbs?)\b/i.exec(line);
    if (weight) {
      out.writtenForKg = round1(Number(weight[1]) * (/^kg/i.test(weight[2]) ? 1 : 0.45359237));
      continue;
    }
    const target = /^(?:daily\s+)?targets?\s*:?\s*(.+)$/i.exec(line);
    if (target) {
      const n = readNutrientWords(target[1]);
      if (!hasAny(n)) out.unread.push(line);
      else if (days === 'rest') out.rest = n;
      else out.every = n;
      continue;
    }
    const heading = /^([^:(),]{2,30}):\s*(.*)$/.exec(line);
    if (heading && !/\d\s*(g|ml|kg|oz)\b/i.test(heading[1])) {
      const name = heading[1].trim();
      const key = tidy(name);
      open = meals.get(key) ?? { id: `meal-${key.replace(/ /g, '-')}`, name, suggestions: [] };
      meals.set(key, open);
      if (heading[2]) addFoods(open, heading[2], false);
      continue;
    }
    if (open) addFoods(open, line, true);
    else out.unread.push(line);
  }
  if (out.rest && !out.every) {
    // Only a rest-day target was given: without the other there is nothing to split.
    out.every = out.rest;
    delete out.rest;
  }
  out.meals = [...meals.values()].filter((m) => m.suggestions.length);
  out.unread = [...new Set(out.unread)];
  return out;
}

/** Replaces the meals, and the targets if the plan gives any. Everything eaten stays. */
export function applyMealPlan(data: NutritionData, plan: ParsedMealPlan, date: string): NutritionData {
  const next: NutritionData = { ...data, meals: plan.meals.length ? plan.meals : data.meals };
  if (plan.writtenForKg) next.writtenForKg = plan.writtenForKg;
  return plan.every && !isTargetTooLow(plan.every) && !(plan.rest && isTargetTooLow(plan.rest)) ? setTarget(next, date, plan.every, plan.rest) : next;
}

/* ---- Saved data ---- */

const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isRecord = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/** Saved or imported nutrition with anything malformed left out, or undefined when it isn't nutrition data. */
export function cleanNutrition(raw: unknown): NutritionData | undefined {
  if (!isRecord(raw) || !Array.isArray(raw.entries) || !Array.isArray(raw.meals)) return undefined;
  const numbers = (v: unknown): FoodNumbers => {
    const out: FoodNumbers = {};
    if (isRecord(v)) for (const k of NUTRIENT_KEYS) if (typeof v[k] === 'number' && Number.isFinite(v[k]) && (v[k] as number) >= 0) out[k] = v[k] as number;
    return out;
  };
  const named = (v: unknown): v is Record<string, unknown> & { id: string; name: string } => isRecord(v) && typeof v.id === 'string' && typeof v.name === 'string';
  const measured = (v: Record<string, unknown>) => typeof v.amount === 'number' && v.amount > 0 && ['g', 'ml', 'item'].includes(v.unit as string);
  const list = (v: unknown) => (Array.isArray(v) ? v : []);
  const dayKinds: Record<string, DayKind> = {};
  if (isRecord(raw.dayKinds)) for (const [d, k] of Object.entries(raw.dayKinds)) if (isDate(d) && (k === 'training' || k === 'rest')) dayKinds[d] = k;
  return {
    version: 1,
    targets: list(raw.targets)
      .filter((t) => isRecord(t) && isDate(t.from))
      .map((t) => ({ from: t.from, every: numbers(t.every), ...(isRecord(t.rest) ? { rest: numbers(t.rest) } : {}) }))
      .sort((a, b) => a.from.localeCompare(b.from)),
    meals: raw.meals.filter(named).map((m) => ({
      id: m.id, name: m.name,
      suggestions: list(m.suggestions).filter((s) => named(s) && measured(s)).map((s) => ({ ...s, days: s.days === 'training' || s.days === 'rest' ? s.days : 'every', ...(s.numbers ? { numbers: numbers(s.numbers) } : {}) })),
    })),
    entries: raw.entries.filter((e) => named(e) && isDate(e.date) && typeof e.mealId === 'string' && measured(e)).map((e) => ({ ...e, mealName: typeof e.mealName === 'string' ? e.mealName : 'Meal', numbers: numbers(e.numbers) })),
    foods: list(raw.foods).filter((f) => named(f) && typeof f.per === 'number' && f.per > 0).map((f) => ({ ...f, numbers: numbers(f.numbers) })),
    dayKinds,
    ...(typeof raw.writtenForKg === 'number' && raw.writtenForKg > 0 ? { writtenForKg: raw.writtenForKg } : {}),
  };
}

/* ---- In words ---- */

export const formatAmount = (amount: number, unit: FoodUnit): string => (unit === 'item' ? `× ${amount}` : `${amount} ${unit}`);
export const formatNutrient = (key: NutrientKey, value: number): string => `${Math.round(value).toLocaleString('en-US')} ${NUTRIENT_UNIT[key]}`;

export const describeIncomplete = (count: number): string => `${count} ${count === 1 ? 'food has' : 'foods have'} numbers missing, so the real total is higher.`;

/** The figure a food is chosen for: carbs for rice, fat for oil, protein for chicken, else its calories. */
export function mainFigure(kind: FoodKind | undefined, numbers: FoodNumbers): { value: string; unit: string } | undefined {
  const key = (kind && KIND_NUTRIENT[kind]) ?? 'kcal';
  const value = numbers[key];
  // A plan that counts a food's carbs or fat as none says nothing worth a figure.
  if (!value) return undefined;
  return { value: String(Math.round(value)), unit: key === 'kcal' ? 'kcal' : `g ${NUTRIENT_LABEL[key].toLowerCase()}` };
}

/** The coach's answer about today's food: what's left or eaten, then the next meal. Only logged food and set targets. */
export function describeFoodDay(day: FoodDay): string {
  const shown = MACRO_KEYS.map((k) => day.nutrients[k]);
  const withTarget = shown.filter((n) => n.target !== undefined);
  const word = (n: NutrientOnDay) => (n.key === 'kcal' ? `${Math.round(Math.abs(n.left ?? n.total)).toLocaleString('en-US')} calories` : `${formatNutrient(n.key, Math.abs(n.left ?? n.total))} of ${NUTRIENT_LABEL[n.key].toLowerCase()}`);
  const join = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
  const lines: string[] = [];
  if (withTarget.length) {
    const left = withTarget.filter((n) => (n.left as number) > 0);
    const past = withTarget.filter((n) => (n.left as number) < 0);
    if (left.length) lines.push(`You have ${join(left.map(word))} left today.`);
    if (past.length) lines.push(`You're ${join(past.map(word))} past your target.`);
    if (!left.length && !past.length) lines.push("You've reached today's targets.");
  } else if (day.eatenCount) {
    lines.push(`You've eaten ${join(shown.filter((n) => n.total > 0).map(word))} today.`);
  } else {
    lines.push('You haven\'t added any food today.');
  }
  if (day.incompleteCount) lines.push(describeIncomplete(day.incompleteCount));
  const next = day.meals.find((m) => !m.eaten.length && m.toAdd.length);
  if (next) lines.push(`${next.meal.name} is next: ${join(next.toAdd.map((s) => `${s.name.toLowerCase()} (${s.unit === 'item' ? s.amount : formatAmount(s.amount, s.unit)})`))}.`);
  return lines.join(' ');
}

/** "How much protein have I got left?", "what's my next meal?", "what have I eaten today?" */
export function asksAboutFoodToday(msg: string): boolean {
  // What to eat around training, and body fat or weight, are other answers.
  if (/\b(before|after|pre|post)\b|\bbody ?fat\b|\b(lose|losing|burn(?:ed|t)?)\b/.test(msg)) return false;
  if (/\bnext meal\b|\bwhat\b.*\b(eat|eaten|ate)\b/.test(msg)) return true;
  return /\b(protein|carbs?|fat|fibre|fiber|calories|kcal|macros?|food)\b/.test(msg) && /\b(left|remaining|so far|eaten|had|today)\b/.test(msg);
}
