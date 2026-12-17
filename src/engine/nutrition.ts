import { COMMON_FOODS, type Food, type FoodKind, type FoodNumbers, type FoodUnit } from './foodList';
import { ACTIVITY_FACTOR, basisChanged, isComplete, workOutTarget, type KnownBasis, type TargetBasis } from './energyTargets';
import { isRecord } from './productFood';
import { round1 } from '../utils/units';

/**
 * Nutrition (H3): what was eaten, against whatever the athlete has: daily targets, a meal plan, both or neither.
 * The page is the same for all of them. A target is optional number by number; a meal's suggested foods are
 * optional too. Only what was eaten is saved; what's left is worked out here, so nothing can disagree.
 * A figure nobody gave is unknown and is counted as unknown, never as zero. Targets come only from the athlete's
 * weight and goal (energyTargets.ts); a meal plan supplies foods, fitted to the target.
 */
export type { Food, FoodKind, FoodNumbers, FoodUnit };
/** Which of a target's and plan's two sides a day uses. Workout decides it (isWorkoutTrainingDay); Nutrition only reads it. */
export type DayKind = 'training' | 'rest';
export type NutrientKey = 'kcal' | 'proteinG' | 'carbsG' | 'fatG' | 'fibreG';

export const NUTRIENT_KEYS: readonly NutrientKey[] = ['kcal', 'proteinG', 'carbsG', 'fatG', 'fibreG'];
/** The four every food should have; fibre is often left off a label. */
const MACRO_KEYS: readonly NutrientKey[] = ['proteinG', 'kcal', 'carbsG', 'fatG'];
export const NUTRIENT_LABEL: Record<NutrientKey, string> = { kcal: 'Calories', proteinG: 'Protein', carbsG: 'Carbs', fatG: 'Fat', fibreG: 'Fibre' };
export const NUTRIENT_UNIT: Record<NutrientKey, string> = { kcal: 'kcal', proteinG: 'g', carbsG: 'g', fatG: 'g', fibreG: 'g' };

/** Targets from a date on. `rest` replaces `every` on rest days. */
export interface FoodTarget {
  from: string;
  every: FoodNumbers;
  rest?: FoodNumbers;
  /** What it was worked out from. Missing only on targets saved before they all came from weight and goal. */
  basis?: TargetBasis;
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
  /** Foods the athlete typed in from a label, or scanned. */
  foods: Food[];
  /** Planned foods left out on one day, because something else was eaten instead. The plan keeps them. */
  skipped?: SkippedFood[];
  /** How the macros card was last shown. */
  macroView?: MacroView;
}

export interface SkippedFood {
  id: string;
  date: string;
  suggestionId: string;
}

export const newNutritionId = (): string => `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export function emptyNutrition(): NutritionData {
  return {
    version: 1,
    targets: [],
    meals: ['Breakfast', 'Lunch', 'Snack', 'Dinner'].map((name) => ({ id: `meal-${name.toLowerCase()}`, name, suggestions: [] })),
    entries: [],
    foods: [],
  };
}

/* ---- Numbers ---- */


export function scaleNumbers(numbers: FoodNumbers, factor: number): FoodNumbers {
  const out: FoodNumbers = {};
  for (const k of NUTRIENT_KEYS) if (numbers[k] !== undefined) out[k] = round1((numbers[k] as number) * factor);
  return out;
}

export const numbersForAmount = (food: Food, amount: number): FoodNumbers => scaleNumbers(food.numbers, amount / food.per);

/** The numbers for an amount said another way: 300 ml of milk, 2 bananas. Undefined when the food can't be measured that way. */
export function numbersForMeasure(food: Food, amount: number, unit: FoodUnit): FoodNumbers | undefined {
  if (unit === food.unit) return numbersForAmount(food, amount);
  if (food.unit !== 'g') return undefined;
  if (unit === 'item') return numbersForAmount(food, amount * (food.each ?? food.usual));
  return food.gPerMl ? numbersForAmount(food, amount * food.gPerMl) : undefined;
}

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

export const tidy = (s: string) => s.toLowerCase().replace(/[^a-z0-9%]+/g, ' ').trim();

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
export interface RecentFood {
  key: string;
  name: string;
  amount: number;
  unit: FoodUnit;
  numbers: FoodNumbers;
  foodId?: string;
  kind?: FoodKind;
}

/** What was eaten lately, newest first, in the amount it was last eaten. */
export function recentFoods(data: NutritionData, limit = 8): RecentFood[] {
  const out = new Map<string, RecentFood>();
  for (const e of [...data.entries].reverse()) {
    const key = e.foodId ?? tidy(e.name);
    if (out.has(key)) continue;
    out.set(key, { key, name: e.name, amount: e.amount, unit: e.unit, numbers: e.numbers, ...(e.foodId ? { foodId: e.foodId } : {}), ...(e.kind ? { kind: e.kind } : {}) });
    if (out.size === limit) break;
  }
  return [...out.values()];
}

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

/** Whether training and rest days differ at all; if not, the page never mentions them. */
export const usesDayKinds = (data: NutritionData): boolean =>
  Boolean(currentTarget(data)?.rest) || data.meals.some((m) => m.suggestions.some((s) => s.days !== 'every'));

export const currentTarget = (data: NutritionData): FoodTarget | undefined => data.targets[data.targets.length - 1];

/** The target in force on a date: the last one that started by then. */
export function targetOn(data: NutritionData, date: string, kind: DayKind): FoodNumbers {
  const t = [...data.targets].reverse().find((x) => x.from <= date);
  if (!t) return {};
  return kind === 'rest' && t.rest ? t.rest : t.every;
}

/** Saves targets from `date` on; earlier days keep the target they had. */
export function setTarget(data: NutritionData, date: string, every: FoodNumbers, rest?: FoodNumbers, basis?: TargetBasis): NutritionData {
  const before = data.targets.filter((t) => t.from < date);
  return { ...data, targets: [...before, { from: date, every, ...(rest ? { rest } : {}), ...(basis ? { basis } : {}) }] };
}

/** Targets from weight and goal from `date` on. Nothing is set when they can't be given (see NoTarget). */
export function setGoalTarget(data: NutritionData, basis: TargetBasis, date: string): NutritionData {
  const worked = workOutTarget(basis);
  return setTarget(data, date, typeof worked === 'string' ? {} : worked.numbers, undefined, basis);
}

/**
 * Keeps the target in step with the athlete: worked out as soon as their details are known, and again when their
 * weight has moved, or their goal, training, steps or details have changed. The same object comes back when nothing
 * changed. Earlier days keep the target they had.
 */
export function followGoal(data: NutritionData, known: KnownBasis, date: string): NutritionData {
  if (!isComplete(known)) return data;
  const current = currentTarget(data);
  if (current?.basis) return basisChanged(current.basis, known) ? setGoalTarget(data, known, date) : data;
  return !current && typeof workOutTarget(known) === 'string' ? data : setGoalTarget(data, known, date);
}

export function suggestionNumbers(s: MealSuggestion, data: NutritionData): FoodNumbers {
  if (s.numbers) return s.numbers;
  const food = allFoods(data).find((f) => f.id === s.foodId);
  return (food && numbersForMeasure(food, s.amount, s.unit)) ?? {};
}

export interface MealOnDay {
  meal: Meal;
  eaten: FoodEntry[];
  /** Suggested for this kind of day. */
  suggested: MealSuggestion[];
  /** Suggested and not eaten yet, whatever else was eaten. */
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
    const isSkipped = (s: MealSuggestion) => Boolean(data.skipped?.some((x) => x.date === date && x.suggestionId === s.id));
    const suggested = meal.suggestions.filter((s) => (s.days === 'every' || s.days === kind) && !isSkipped(s));
    return { meal, eaten, suggested, toAdd: suggested.filter((s) => !eaten.some((e) => e.suggestionId === s.id)) };
  });
  return { date, kind, meals, nutrients, eatenCount: entries.length, incompleteCount: entries.filter((e) => MACRO_KEYS.some((k) => e.numbers[k] === undefined)).length };
}

/** A food's name inside a sentence: small letters, but a brand ("Nutella") and "Greek" keep their capitals. */
export const foodInSentence = (f: { name: string; foodId?: string }): string =>
  f.foodId?.startsWith('barcode-') || /^Greek\b/.test(f.name) ? f.name : f.name.charAt(0).toLowerCase() + f.name.slice(1);

/* ---- Macros ---- */

export type MacroKey = 'proteinG' | 'carbsG' | 'fatG';
export const MACROS: readonly MacroKey[] = ['proteinG', 'carbsG', 'fatG'];
/** The macros card's views: grams eaten, grams left, and the share of calories each brings. */
export type MacroView = 'eaten' | 'left' | 'share';
export const MACRO_VIEWS: readonly MacroView[] = ['eaten', 'left', 'share'];
const KCAL_PER_G: Record<MacroKey, number> = { proteinG: 4, carbsG: 4, fatG: 9 };

/** Each macro's share of the calories the three bring, in whole percents that add up to 100 (0 each when there are none). */
export function macroShares(n: FoodNumbers): Record<MacroKey, number> {
  const kcal = MACROS.map((k) => (n[k] ?? 0) * KCAL_PER_G[k]);
  const all = kcal.reduce((a, b) => a + b, 0);
  const exact = kcal.map((x) => (all ? (x / all) * 100 : 0));
  const out = exact.map(Math.floor);
  // The percents lost to rounding go to the largest remainders.
  const order = exact.map((x, i) => ({ i, r: x - out[i] })).sort((a, b) => b.r - a.r);
  for (let left = all ? 100 - out.reduce((a, b) => a + b, 0) : 0, i = 0; left > 0; left--, i++) out[order[i].i]++;
  return Object.fromEntries(MACROS.map((k, i) => [k, out[i]])) as Record<MacroKey, number>;
}

/* ---- One meal ---- */

export interface MealItem {
  id: string;
  name: string;
  amount: number;
  unit: FoodUnit;
  numbers: FoodNumbers;
}

export interface MealSummary {
  /** What was eaten, then what the plan still suggests. */
  items: MealItem[];
  /** Totals of the items that give a figure; a figure none of them give is left out. */
  numbers: FoodNumbers;
  /** Names of items with a calorie, protein, carbs or fat figure missing. */
  missing: string[];
  isPlanned: boolean;
  /** Everything the plan suggests for this meal has been eaten. */
  isDone: boolean;
}

export function summarizeMeal(m: MealOnDay, data: NutritionData): MealSummary {
  const items: MealItem[] = [
    ...m.eaten.map(({ id, name, amount, unit, numbers }) => ({ id, name, amount, unit, numbers })),
    ...m.toAdd.map((s) => ({ id: s.id, name: s.name, amount: s.amount, unit: s.unit, numbers: suggestionNumbers(s, data) })),
  ];
  const totals = totalNumbers(items);
  const numbers: FoodNumbers = {};
  for (const k of NUTRIENT_KEYS) if (items.length && totals[k].unknown < items.length) numbers[k] = totals[k].total;
  return {
    items,
    numbers,
    missing: items.filter((i) => MACRO_KEYS.some((k) => i.numbers[k] === undefined)).map((i) => i.name),
    isPlanned: m.suggested.length > 0,
    isDone: m.suggested.length > 0 && m.toAdd.length === 0,
  };
}

/** Takes a meal's planned foods off a day again. Anything else eaten in it stays. */
export function uneatSuggestions(data: NutritionData, m: MealOnDay): NutritionData {
  const planned = new Set(m.suggested.map((s) => s.id));
  return removeEntries(data, m.eaten.filter((e) => e.suggestionId && planned.has(e.suggestionId)).map((e) => e.id));
}

/* ---- Changes ---- */

export function eatSuggestions(data: NutritionData, date: string, meal: Meal, suggestions: MealSuggestion[]): { data: NutritionData; addedIds: string[] } {
  const added = suggestions.map((s): FoodEntry => ({
    id: newNutritionId(), date, mealId: meal.id, mealName: meal.name, name: s.name, amount: s.amount, unit: s.unit,
    numbers: suggestionNumbers(s, data), suggestionId: s.id, ...(s.foodId ? { foodId: s.foodId } : {}), ...(s.kind ? { kind: s.kind } : {}),
  }));
  return { data: { ...data, entries: [...data.entries, ...added] }, addedIds: added.map((e) => e.id) };
}

/** Takes foods off one day: what was eaten is removed, and what the plan suggests is left out of that day only. */
export function leaveOut(data: NutritionData, date: string, off: { entries: FoodEntry[]; suggestions: MealSuggestion[] }): NutritionData {
  const skipped = off.suggestions.map((s): SkippedFood => ({ id: `${date}:${s.id}`, date, suggestionId: s.id }));
  const had = data.skipped ?? [];
  return { ...removeEntries(data, off.entries.map((e) => e.id)), skipped: [...had, ...skipped.filter((x) => !had.some((h) => h.id === x.id))] };
}

export const addEntry = (data: NutritionData, entry: FoodEntry): NutritionData => ({ ...data, entries: [...data.entries, entry] });
export const removeEntries = (data: NutritionData, ids: string[]): NutritionData => ({ ...data, entries: data.entries.filter((e) => !ids.includes(e.id)) });
export const replaceEntry = (data: NutritionData, entry: FoodEntry): NutritionData => ({ ...data, entries: data.entries.map((e) => (e.id === entry.id ? entry : e)) });
export const updateMeal = (data: NutritionData, id: string, change: (meal: Meal) => Meal): NutritionData => ({ ...data, meals: data.meals.map((m) => (m.id === id ? change(m) : m)) });

/* ---- Meals against the target ---- */

/** Suggested foods that come to this share of the day's calories are a whole day; less is part of one, left alone. */
const WHOLE_DAY = { min: 0.6, max: 1.7 };
/** No food goes below half or above double the plan's amount. */
const FIT_LIMIT = { min: 0.5, max: 2 };
/** Nor above this many usual portions: more than that is a meal's worth of another food. */
const MOST_PORTIONS = 2.5;

const offeredOn = (meals: Meal[], kind: DayKind) => meals.flatMap((m) => m.suggestions).filter((s) => s.days === 'every' || s.days === kind);
const sumOf = (data: NutritionData, items: MealSuggestion[], key: NutrientKey) => items.reduce((n, s) => n + (suggestionNumbers(s, data)[key] ?? 0), 0);

/** Whether a kind of day's suggested foods make a whole day of calories against a target. */
function coversDay(data: NutritionData, meals: Meal[], kind: DayKind, target: FoodNumbers): boolean {
  const share = target.kcal ? sumOf(data, offeredOn(meals, kind), 'kcal') / target.kcal : 0;
  return share >= WHOLE_DAY.min && share <= WHOLE_DAY.max;
}

/**
 * The same foods in amounts that reach the target: protein foods move to reach its protein, carb foods its carbs and
 * fat foods its fat, allowing for what the other foods bring. Greens and foods of no one kind stay as they are.
 * Meals that are only part of a day come back unchanged.
 */
export function fitMeals(data: NutritionData, meals: Meal[], target: { every: FoodNumbers; rest?: FoodNumbers }): Meal[] {
  let out = meals;
  const passes: Array<[DayKind, FoodNumbers, MealSuggestion['days'][]]> = [
    ['training', target.every, ['every', 'training']],
    // Foods for every day were settled with the training day; only rest-day foods move here.
    ['rest', target.rest ?? target.every, ['rest']],
  ];
  for (const [kind, goal, days] of passes) {
    const offered = offeredOn(out, kind);
    const moves = (s: MealSuggestion) => days.includes(s.days) && Boolean(s.kind && KIND_NUTRIENT[s.kind]);
    if (!offered.some(moves) || !coversDay(data, out, kind, goal)) continue;
    const factor: Partial<Record<FoodKind, number>> = { protein: 1, carbs: 1, fat: 1 };
    const of = (s: MealSuggestion) => (moves(s) ? (factor[s.kind as FoodKind] as number) : 1);
    // Each kind brings some of the others (salmon has fat), so settle them together.
    for (let round = 0; round < 25; round++) {
      for (const k of ['protein', 'carbs', 'fat'] as const) {
        const key = KIND_NUTRIENT[k] as NutrientKey;
        if (!goal[key]) continue;
        const own = sumOf(data, offered.filter((s) => moves(s) && s.kind === k), key);
        if (!own) continue;
        const others = offered.filter((s) => !(moves(s) && s.kind === k)).reduce((n, s) => n + (suggestionNumbers(s, data)[key] ?? 0) * of(s), 0);
        factor[k] = Math.min(FIT_LIMIT.max, Math.max(FIT_LIMIT.min, ((goal[key] as number) - others) / own));
      }
    }
    out = out.map((m) => ({
      ...m,
      suggestions: m.suggestions.map((s) => {
        if (!moves(s)) return s;
        const usual = allFoods(data).find((f) => f.id === s.foodId && f.unit === s.unit)?.usual;
        const most = usual ? Math.max(s.amount, usual * MOST_PORTIONS) : Infinity;
        const amount = roundAmount(Math.min(s.amount * of(s), most), s.unit);
        return amount === s.amount ? s : { ...s, amount, ...(s.numbers ? { numbers: scaleNumbers(s.numbers, amount / s.amount) } : {}) };
      }),
    }));
  }
  return out;
}

export interface MealsGap {
  /** What the suggested foods add up to on this kind of day. */
  kcal: number;
  target: number;
  /** The meals fitted, when other amounts get closer. Without it the day needs another food, or less of one. */
  fitted?: Meal[];
}

/** Set when a day's suggested foods miss the calorie target by more than 5%. */
export function mealsGap(data: NutritionData, kind: DayKind): MealsGap | undefined {
  const t = currentTarget(data);
  const goal = t && (kind === 'rest' && t.rest ? t.rest : t.every);
  if (!t || !goal?.kcal || !coversDay(data, data.meals, kind, goal)) return undefined;
  const kcal = sumOf(data, offeredOn(data.meals, kind), 'kcal');
  if (Math.abs(kcal - goal.kcal) <= goal.kcal * 0.05) return undefined;
  const fitted = fitMeals(data, data.meals, t);
  const after = sumOf(data, offeredOn(fitted, kind), 'kcal');
  return { kcal: Math.round(kcal), target: goal.kcal, ...(Math.abs(goal.kcal - after) < Math.abs(goal.kcal - kcal) - 50 ? { fitted } : {}) };
}

/* ---- A pasted meal plan ---- */

export interface ParsedMealPlan {
  meals: Meal[];
  every?: FoodNumbers;
  rest?: FoodNumbers;
  /** Lines that couldn't be read, shown so nothing disappears silently. */
  unread: string[];
}

const LETTER_KEY: Record<string, NutrientKey> = { p: 'proteinG', protein: 'proteinG', f: 'fatG', fat: 'fatG', c: 'carbsG', carb: 'carbsG', carbs: 'carbsG', fi: 'fibreG', fibre: 'fibreG', fiber: 'fibreG', kcal: 'kcal', cal: 'kcal', cals: 'kcal', calorie: 'kcal', calories: 'kcal' };
const NUTRIENT_WORDS = 'protein|fibre|fiber|carbs?|calories?|cals?|kcal|fat|fi|p|f|c';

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
    const words = [...part.matchAll(wordFirst)];
    const numbers = [...part.matchAll(numberFirst)];
    // Whichever way round reads more of it: "protein 200 carbs 250", or "a 1050 calories" and "bar 210 kcal 20 g protein".
    if (words.length > numbers.length || (words.length === numbers.length && /^\W*[a-z]/.test(part))) for (const m of words) put(m[1], m[2]);
    else for (const m of numbers) put(m[2], m[1]);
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
  if (unit === 'ml' && food?.kind === 'fat') [unit, amount] = ['g', Math.round(amount * (food.gPerMl ?? 0.92))];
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
    // The weight a plan was written for doesn't matter: its amounts are fitted to this athlete's target.
    if (/^written for\s+\d+(?:\.\d+)?\s*(kg|lbs?)\b/i.test(line)) continue;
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

const hasTarget = (data: NutritionData): boolean => hasAny(currentTarget(data)?.every);

/** Uses the plan's foods, in amounts fitted to the athlete's target. A target the plan gives is never taken. Everything eaten stays. */
export function applyMealPlan(data: NutritionData, plan: ParsedMealPlan): NutritionData {
  // A new plan can reuse the old one's ids, so what was left out of the old one is forgotten.
  const { skipped, ...kept } = data;
  const next: NutritionData = plan.meals.length ? { ...kept, meals: plan.meals } : { ...kept, ...(skipped ? { skipped } : {}) };
  return hasTarget(data) ? { ...next, meals: fitMeals(next, next.meals, currentTarget(data) as FoodTarget) } : next;
}

/* ---- Saved data ---- */

const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

const isBasis = (v: unknown): v is TargetBasis =>
  isRecord(v) && ['weightKg', 'heightCm', 'age', 'workoutsPerWeek'].every((k) => typeof v[k] === 'number' && Number.isFinite(v[k])) && ['goal', 'sex', 'level'].every((k) => typeof v[k] === 'string') && (v.activity as string) in ACTIVITY_FACTOR;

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
  return {
    version: 1,
    targets: list(raw.targets)
      .filter((t) => isRecord(t) && isDate(t.from))
      .map((t) => ({ from: t.from, every: numbers(t.every), ...(isRecord(t.rest) ? { rest: numbers(t.rest) } : {}), ...(isBasis(t.basis) ? { basis: t.basis } : {}) }))
      .sort((a, b) => a.from.localeCompare(b.from)),
    meals: raw.meals.filter(named).map((m) => ({
      id: m.id, name: m.name,
      suggestions: list(m.suggestions).filter((s) => named(s) && measured(s)).map((s) => ({ ...s, days: s.days === 'training' || s.days === 'rest' ? s.days : 'every', ...(s.numbers ? { numbers: numbers(s.numbers) } : {}) })),
    })),
    entries: raw.entries.filter((e) => named(e) && isDate(e.date) && typeof e.mealId === 'string' && measured(e)).map((e) => ({ ...e, mealName: typeof e.mealName === 'string' ? e.mealName : 'Meal', numbers: numbers(e.numbers) })),
    foods: list(raw.foods).filter((f) => named(f) && typeof f.per === 'number' && f.per > 0).map((f) => ({ ...f, numbers: numbers(f.numbers) })),
    ...(Array.isArray(raw.skipped) ? { skipped: raw.skipped.filter((x) => isRecord(x) && typeof x.id === 'string' && isDate(x.date) && typeof x.suggestionId === 'string') as SkippedFood[] } : {}),
    ...(MACRO_VIEWS.includes(raw.macroView as MacroView) ? { macroView: raw.macroView as MacroView } : {}),
  };
}

/**
 * Carries one change onto the data as it is now: foods and suggestions `to` has and `from` hasn't are added, the other
 * way round they go, and changed ones take `to`'s version. The coach's undo is the same change carried backwards, so
 * whatever was logged in between stays.
 */
export function carryChange(now: NutritionData, from: NutritionData, to: NutritionData): NutritionData {
  const carry = <T extends { id: string }>(list: T[], before: T[], after: T[]): T[] => {
    const had = new Map(before.map((x) => [x.id, x]));
    const has = new Map(after.map((x) => [x.id, x]));
    const kept = list.filter((x) => !had.has(x.id) || has.has(x.id)).map((x) => {
      const next = has.get(x.id);
      return next && JSON.stringify(next) !== JSON.stringify(had.get(x.id)) ? next : x;
    });
    return [...kept, ...after.filter((x) => !had.has(x.id) && !kept.some((k) => k.id === x.id))];
  };
  const suggested = (d: NutritionData, mealId: string) => d.meals.find((m) => m.id === mealId)?.suggestions ?? [];
  return {
    ...now,
    entries: carry(now.entries, from.entries, to.entries),
    ...(now.skipped || from.skipped || to.skipped ? { skipped: carry(now.skipped ?? [], from.skipped ?? [], to.skipped ?? []) } : {}),
    meals: now.meals.map((m) => ({ ...m, suggestions: carry(m.suggestions, suggested(from, m.id), suggested(to, m.id)) })),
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
  const shown = (['kcal', ...MACROS] as const).map((k) => day.nutrients[k]);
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
  if (next) lines.push(`${next.meal.name} is next: ${join(next.toAdd.map((s) => `${foodInSentence(s)} (${s.unit === 'item' ? s.amount : formatAmount(s.amount, s.unit)})`))}.`);
  return lines.join(' ');
}

/** "How much protein have I got left?", "what's my next meal?", "what have I eaten today?" */
export function asksAboutFoodToday(msg: string): boolean {
  // What to eat around training, and body fat or weight, are other answers.
  if (/\b(before|after|pre|post)\b|\bbody ?fat\b|\b(lose|losing|burn(?:ed|t)?)\b/.test(msg)) return false;
  if (/\bnext meal\b|\bwhat\b.*\b(eat|eaten|ate)\b/.test(msg)) return true;
  return /\b(protein|carbs?|fat|fibre|fiber|calories|kcal|macros?|food)\b/.test(msg) && /\b(left|remaining|so far|eaten|had|today)\b/.test(msg);
}
