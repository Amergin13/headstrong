import {
  addEntry, allFoods, currentTarget, describeFoodDay, eatSuggestions, foodInSentence, formatAmount, kcalFromMacros, leaveOut, newNutritionId, NUTRIENT_KEYS, numbersForAmount, numbersForMeasure, readNutrientWords, recentFoods, removeEntries, scaleNumbers, suggestionNumbers, summarizeMeal, tidy, totalNumbers, updateMeal,
  type Food, type FoodDay, type FoodNumbers, type FoodUnit, type Meal, type MealOnDay, type MealSuggestion, type NutritionData,
} from './nutrition';
import { describeHowWorkedOut, workOutTarget } from './energyTargets';
import { messageAllowsActions } from './objectModel';

/**
 * Food said in a sentence: "I have a cappuccino with 300 ml of whole milk every morning", "I had 2 eggs and toast
 * for breakfast", "stop the cappuccino". Read here by rule, so it works offline and what someone eats is never sent
 * to a model. A food is matched only by its whole name: a food nobody knows is said to be unknown, never guessed at.
 */
export interface SaidFood {
  name: string;
  amount: number;
  unit: FoodUnit;
  numbers: FoodNumbers;
  foodId?: string;
  kind?: Food['kind'];
  /** No amount was given, so a usual one was used; the reply says so. */
  assumed?: boolean;
}

export interface FoodRequest {
  action: 'log' | 'remove';
  foods: SaidFood[];
  /** Foods named that nothing is known about. */
  unknown: string[];
  mealId?: string;
  /** Offered in the meal on these days from now on; without it, eaten today. */
  days?: MealSuggestion['days'];
  /** The meal's planned foods were eaten ("I had my breakfast"). */
  asPlanned?: boolean;
  /** Eaten yesterday, not today. */
  yesterday?: boolean;
  /** What comes off first: whole meals ("replace meals 2 and 3 with…", "skip lunch"), or one food in them. */
  replaces?: { mealIds: string[]; food?: string };
}

/* ---- Reading foods ---- */

const ML: Record<string, number> = { ml: 1, l: 1000, litre: 1000, litres: 1000, liter: 1000, liters: 1000, tbsp: 15, tablespoon: 15, tablespoons: 15, tsp: 5, teaspoon: 5, teaspoons: 5, cup: 240, cups: 240, mug: 300, mugs: 300, pint: 568, pints: 568, 'fl oz': 30 };
const GRAMS: Record<string, number> = { g: 1, gram: 1, grams: 1, kg: 1000, oz: 28.35, ounce: 28.35, ounces: 28.35, lb: 453.6, lbs: 453.6 };
const COUNTED = 'slices?|scoops?|pieces?|fillets?|handfuls?|bowls?|plates?|glass(?:es)?|servings?|portions?|pots?|tins?|cans?|bars?|shots?|rashers?';
const NUMBER_WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, half: 0.5, couple: 2 };
const AMOUNT = '\\d+(?:[.,]\\d+)?|½';
const UNIT = [...Object.keys(ML), ...Object.keys(GRAMS)].sort((a, b) => b.length - a.length).join('|');

const singularFood = (s: string) => s.replace(/ies\b/g, 'y').replace(/(?<=toe)s\b|(?<=toes)es\b/g, '').replace(/oes\b/g, 'o').replace(/(?<!s)s\b/g, '');
const toNumber = (s: string) => (s === '½' ? 0.5 : Number(s.replace(',', '.')));
/** How it was cooked or served, which the food list leaves out. */
const PREPARED = /\b(grilled|baked|roast(?:ed)?|fried|pan fried|scrambled|poached|raw|fresh|steamed|boiled|cooked|toasted|plain|sliced|chopped|large|medium|small|big|little|some|my|usual|regular|hot|iced|warm|nice|homemade|whole piece of)\b/g;
/** Dry weights are three times the cooked food's numbers, so "boiled pasta" is never read as dry pasta. */
const COOKED = /\b(cooked|boiled|steamed)\b/;

export function findSaidFood(text: string, foods: readonly Food[]): Food | undefined {
  const said = tidy(text);
  if (!said) return undefined;
  const names = (f: Food) => [f.name, f.name.split(',')[0], ...(f.also ?? [])].flatMap((n) => [tidy(n), singularFood(tidy(n))]);
  const named = (wanted: string, from: readonly Food[]) => (wanted ? from.find((f) => names(f).includes(wanted) || names(f).includes(singularFood(wanted))) : undefined);
  const bare = said.replace(PREPARED, ' ').replace(/\s+/g, ' ').trim();
  return named(said, foods) ?? named(bare, COOKED.test(said) ? foods.filter((f) => !/, dry$/.test(f.name)) : foods);
}

interface Measure {
  amount?: number;
  unit: FoodUnit;
  rest: string;
}

function readMeasure(text: string): Measure {
  const body = text.replace(/\s+/g, ' ').trim();
  const measured = new RegExp(`(?:(${AMOUNT})|\\b(a|an|one|two|three|four|five|six|half a|a couple of))\\s*(?:x\\s*)?(${UNIT})\\b\\s*(?:of\\s+)?`, 'i').exec(body);
  if (measured) {
    const word = measured[3].toLowerCase();
    const n = measured[1] ? toNumber(measured[1]) : NUMBER_WORDS[(measured[2].toLowerCase().match(/half|couple/) ?? [measured[2].toLowerCase()])[0]];
    const rest = body.replace(measured[0], ' ');
    return ML[word] ? { amount: Math.round(n * ML[word]), unit: 'ml', rest } : { amount: Math.round(n * GRAMS[word]), unit: 'g', rest };
  }
  const counted = new RegExp(`^(?:(${AMOUNT})|(a couple of|half an?|a|an|one|two|three|four|five|six)\\b)\\s*(?:x\\s+)?(?:(?:large|small|medium|big)\\s+)?(?:(${COUNTED})\\s+(?:of\\s+)?)?`, 'i').exec(body);
  if (!counted) return { unit: 'item', rest: body };
  const said = counted[2]?.toLowerCase();
  const amount = counted[1] ? toNumber(counted[1]) : NUMBER_WORDS[(said.match(/half|couple/) ?? [said])[0]];
  return { amount, unit: 'item', rest: body.slice(counted[0].length) };
}

/** Coffee with milk in it: the espresso's shots, and the milk when nobody says how much. */
const MILKY_COFFEE: Record<string, { name: string; shots: number; milkMl: number }> = {
  cappuccino: { name: 'Cappuccino', shots: 1, milkMl: 150 },
  latte: { name: 'Latte', shots: 1, milkMl: 250 },
  'flat white': { name: 'Flat white', shots: 2, milkMl: 130 },
  cortado: { name: 'Cortado', shots: 1, milkMl: 60 },
};
const MILKY = new RegExp(`\\b(${Object.keys(MILKY_COFFEE).join('|')})s?\\b`, 'i');

const addNumbers = (...all: FoodNumbers[]): FoodNumbers => {
  const t = totalNumbers(all.map((numbers) => ({ numbers })));
  return Object.fromEntries(NUTRIENT_KEYS.filter((k) => t[k].unknown === 0).map((k) => [k, t[k].total]));
};

function readMilkyCoffee(text: string, foods: readonly Food[]): SaidFood | string | undefined {
  const drink = MILKY_COFFEE[(MILKY.exec(text)?.[1] ?? '').toLowerCase()];
  if (!drink) return undefined;
  const measured = new RegExp(`(${AMOUNT})\\s*(${UNIT})\\b`, 'i').exec(text);
  const word = measured?.[2].toLowerCase() ?? '';
  const milkMl = measured ? Math.round(toNumber(measured[1]) * (ML[word] ?? (GRAMS[word] ?? 1) / 1.03)) : drink.milkMl;
  // A milk with no record here (oat, almond) has numbers of its own, so it is never counted as cow's milk.
  const otherMilk = /\b(oat|almond|coconut|rice|cashew|pea|lactose)\b/i.exec(text);
  if (otherMilk) return `${otherMilk[1].toLowerCase()} milk`;
  const id = /\b(whole|full[- ]fat|full[- ]cream)\b/i.test(text) ? 'whole-milk' : /\b(skimmed|skim|non-?fat|fat[- ]free)\b/i.test(text) && !/\bsemi/i.test(text) ? 'skimmed-milk' : /\bsoya?\b/i.test(text) ? 'soy-milk' : 'milk';
  const milk = foods.find((f) => f.id === id);
  const espresso = foods.find((f) => f.id === 'espresso');
  if (!milk || !espresso) return undefined;
  const count = Number(/^\s*(\d+)\s+(?!ml|g\b|l\b)/i.exec(text)?.[1] ?? 1);
  const numbers = addNumbers(numbersForMeasure(milk, milkMl, 'ml') ?? {}, numbersForMeasure(espresso, drink.shots * espresso.usual, 'ml') ?? {});
  return {
    name: `${drink.name} with ${milk.name.charAt(0).toLowerCase()}${milk.name.slice(1)}`.replace('milk, 2% fat', '2% milk').replace('soy milk, unsweetened', 'unsweetened soy milk'),
    amount: milkMl * count, unit: 'ml', numbers: scaleNumbers(numbers, count), kind: 'other', ...(measured ? {} : { assumed: true }),
  };
}

/** Where a food's name ends and the description of it begins: "a sandwich that my wife made", "the pizza is about", "a wrap from the cafe". */
const DESCRIBED = /\s*\b(?:that|which|who|it'?s|it|its|is|was|were|are|from|made|bought|about|around|roughly|approximately|approx|maybe|probably|i|i'd|i'm|we|my\s+(?:wife|husband|partner|mum|mom|dad|friend)|at)\b.*$|\s+[-–—]\s.*$/i;
/** A food's name only, never the sentence it was said in: what is logged is a food, not a description of one. */
export function foodNameSaid(text: string): string {
  const name = text.replace(/\s+/g, ' ').trim().replace(/^(?:(?:of|some|my|the|a|an|this|that|these|those)\s+)+/i, '').replace(DESCRIBED, '').replace(/\s+(?:with|and|of|or)$/i, '').trim();
  return /[a-z]{2}/i.test(name) ? name : '';
}

const withoutNutrients = (text: string) =>
  text.replace(/\b\d[\d.,]*\s*(?:k?cals?|calories?|g(?:rams?)?\s*(?:of\s+)?(?:protein|carbs?|fat|fibre|fiber))\b|\b(?:protein|carbs?|fat|fibre|fiber)\s*:?\s*\d[\d.]*\s*g?\b/gi, ' , ').replace(/,\s*(?:with|and|of)\b/gi, ', ').replace(/\b(?:with|has|and|is|that's|of)\b(?=\s*(?:,|$))/gi, ' ').replace(/[,\s]+/g, ' ').trim();

/** Every food in a phrase, and what nothing is known about. */
export function readSaidFoods(text: string, data: NutritionData): { foods: SaidFood[]; unknown: string[] } {
  const known = allFoods(data);
  const out: { foods: SaidFood[]; unknown: string[] } = { foods: [], unknown: [] };
  // Numbers read off a label describe one food: "a protein bar, 210 kcal, 20 g protein".
  const said = readNutrientWords(text);
  // Protein, carbs and fat without the calories: those follow from them.
  const isWhole = said.proteinG !== undefined && said.carbsG !== undefined && said.fatG !== undefined;
  const stated = said.kcal === undefined && isWhole ? { ...said, kcal: kcalFromMacros(said) } : said;
  if (stated.kcal !== undefined) {
    const m = readMeasure(withoutNutrients(text));
    const name = foodNameSaid(m.rest);
    if (!name) return out;
    out.foods.push({ name: name.charAt(0).toUpperCase() + name.slice(1), amount: m.amount ?? 1, unit: m.amount ? m.unit : 'item', numbers: stated, kind: 'other' });
    return out;
  }
  const readOne = (part: string) => {
    const m = readMeasure(part);
    const food = findSaidFood(m.rest, known);
    if (!food) {
      const name = foodNameSaid(m.rest.replace(PREPARED, ' '));
      if (name) out.unknown.push(name.toLowerCase());
      return;
    }
    const numbers = m.amount === undefined ? undefined : numbersForMeasure(food, m.amount, m.unit);
    const base = { name: food.name, foodId: food.id, kind: food.kind };
    // "Some chicken", "a cup of spinach": no amount that can be worked out, so its usual one.
    if (!numbers) out.foods.push({ ...base, amount: food.usual, unit: food.unit, numbers: numbersForMeasure(food, food.usual, food.unit) ?? {}, assumed: true });
    else if (m.unit === 'item' && food.unit === 'g') {
      const amount = Math.round((m.amount as number) * (food.each ?? food.usual));
      out.foods.push({ ...base, amount, unit: 'g', numbers: numbersForMeasure(food, amount, 'g') ?? {}, assumed: true });
    } else out.foods.push({ ...base, amount: m.amount as number, unit: m.unit, numbers });
  };
  for (const part of text.split(/\s*(?:,|;|\+|&|\band\b|\bplus\b|\balong with\b)\s*/i).map((p) => p.trim()).filter(Boolean)) {
    const coffee = readMilkyCoffee(part, known);
    if (typeof coffee === 'string') out.unknown.push(coffee);
    else if (coffee) out.foods.push(coffee);
    else if (findSaidFood(readMeasure(part).rest, known)) readOne(part);
    else part.split(/\s+(?:with|on|in)\s+/i).forEach(readOne);
  }
  return out;
}

/* ---- Reading the sentence ---- */

const MEAL_WORDS = 'breakfast|lunch|dinner|supper|snacks?';
const REPEATS = /\b(?:(?:every|each)\s+(?:single\s+)?(?:(training|workout|gym|lifting|rest)\s+)?(?:day|morning|afternoon|evening|night|breakfast|lunch|dinner)|on\s+(training|workout|gym|lifting|rest)\s+days|daily|(?:in\s+the\s+)?(?:mornings|evenings|afternoons)|most\s+(?:days|mornings))\b/i;
const MEAL_TIME: Array<[RegExp, number, string]> = [
  [/\b(breakfast|mornings?)\b/i, 0, 'breakfast'],
  [/\b(lunch(?:time)?|midday)\b/i, 1 / 3, 'lunch'],
  [/\b(snacks?|afternoons?)\b/i, 2 / 3, 'snack'],
  [/\b(dinner|tea ?time|supper|evenings?|nights?|tonight)\b/i, 1, 'dinner'],
];

const MEAL_NUMBERS = /\bmeals?\s*((?:\d|one|two|three|four|five|six)\b(?:\s*(?:,|&|and|to|-|\+)\s*(?:and\s+)?(?:meals?\s*)?(?:\d|one|two|three|four|five|six)\b)*)/i;

/** Every meal a phrase names: "meals 2 and 3", "meal 1 to 3", "lunch and dinner". A number is its name, else its place in the day. */
export function mealsSaid(text: string, meals: Meal[]): Meal[] {
  const said = ` ${tidy(text)} `;
  const found = new Set(meals.filter((m) => tidy(m.name) && said.includes(` ${tidy(m.name)} `)));
  const numbered = MEAL_NUMBERS.exec(text)?.[1];
  if (numbered) {
    const numbers = (numbered.toLowerCase().match(/\d|one|two|three|four|five|six/g) ?? []).map((n) => NUMBER_WORDS[n] ?? Number(n));
    const isRange = /\bto\b|-/.test(numbered) && numbers.length === 2;
    const wanted = isRange ? Array.from({ length: Math.max(0, numbers[1] - numbers[0] + 1) }, (_, i) => numbers[0] + i) : numbers;
    for (const n of wanted) {
      const meal = meals.find((m) => tidy(m.name) === `meal ${n}`) ?? (meals.some((m) => /^meal \d$/.test(tidy(m.name))) ? undefined : meals[n - 1]);
      if (meal) found.add(meal);
    }
  }
  for (const [word] of text.matchAll(new RegExp(`\\b(?:${MEAL_WORDS})\\b`, 'gi'))) {
    const time = MEAL_TIME.find(([re]) => re.test(word));
    const meal = time && (meals.find((m) => tidy(m.name).includes(time[2])) ?? meals[Math.round(time[1] * (meals.length - 1))]);
    if (meal) found.add(meal);
  }
  return meals.filter((m) => found.has(m));
}

/** The meal a sentence means: one it names, the one for that time of day, else the one for the hour it is now. */
export function mealFor(text: string, meals: Meal[], hour: number): Meal | undefined {
  if (!meals.length) return undefined;
  const said = ` ${tidy(text)} `;
  const named = [...meals].sort((a, b) => b.name.length - a.name.length).find((m) => tidy(m.name) && said.includes(` ${tidy(m.name)} `));
  if (named) return named;
  const [numbered] = mealsSaid(text, meals);
  if (numbered) return numbered;
  const time = MEAL_TIME.find(([re]) => re.test(text)) ?? MEAL_TIME[hour < 11 ? 0 : hour < 15 ? 1 : hour < 17 ? 2 : 3];
  // Meals called "Meal 1" to "Meal 5" go by their order in the day.
  return meals.find((m) => tidy(m.name).includes(time[2])) ?? meals[Math.round(time[1] * (meals.length - 1))];
}

const HABIT = '(?:(?:also|usually|always|normally|often|typically|just|only|already|have|regularly)\\s+)*';
const ATE = new RegExp(`^(?:(?:so|and|ok(?:ay)?|hey|well|also|today|yesterday|this morning|tonight|every (?:single )?(?:morning|day|night|evening|lunch|lunchtime)|(?:for|at|with) (?:my )?(?:breakfast|lunch|dinner|a snack|snack))[,\\s]+)*(?:i(?:'ve| have|'m|'ll)?\\s+|(?=(?:just |already )?(?:had|ate|eaten|drank)\\b))${HABIT}(have|had|having|eat|eaten|ate|eating|drink|drank|drunk|drinking|take|took|finished)\\s+(.+)$`, 'i');
const ADD = /^(?:please\s+|(?:can|could|would|will)\s+you\s+(?:please\s+)?|i(?:'d| would)? (?:like|want) to\s+)?(add|log|track|record|put|include|enter)\s+(.+)$/i;
const REMOVE = /^(?:please\s+|(?:can|could|would|will)\s+you\s+(?:please\s+)?)?(?:remove|delete|take\s+(?:out|off|away)|stop(?:\s+(?:adding|suggesting|logging|having))?|drop|undo)\s+(.+)$/i;
const REPLACE = /^(?:please\s+|(?:can|could|would|will)\s+you\s+(?:please\s+)?|i(?:'d| would)? (?:like|want) to\s+)?(?:replace|swap|switch|change|substitute|exchange)\s+(.+?)\s+(?:with|for|to(?!\s+(?:meal\s+)?\d\s+(?:with|for|to|by)\b)|by)\s+(.+)$/i;
const INSTEAD = /^(.+?)\s+(?:instead of|in place of|rather than)\s+(.+)$/i;
const SKIP = /^(?:please\s+|(?:can|could|would|will)\s+you\s+(?:please\s+)?|i(?:'m| am|'ve| have)?\s+(?:going to\s+)?)?(?:skip(?:ped|ping)?|clear|miss(?:ed|ing)?)\s+(.+)$/i;
/** "From now on", "in my plan": the plan changes, not just today. */
const FOR_GOOD = /\b(?:from now on|going forward|for good|permanently|always|in (?:my|the) (?:meal )?plan)\b/i;
const NO_LONGER = /^i(?:'m| am| have|'ve)?\s+(?:no longer|don't|do not|stopped|not)\s+(?:have|having|eat|eating|drink|drinking)\s+(.+?)(?:\s+any\s?more)?$/i;
const NOT_A_LOG = /\b(don't|do not|never|can't|cannot|allerg\w*|intoleran\w*|hate|avoid|want to|should|would like|thinking|might|instead of|remember|if i|had to|have to|in the (?:fridge|freezer|cupboard|house)|at home)\b/i;
/** A day this can't log to: only today and yesterday are said in a sentence; other days are picked on Nutrition. */
const OTHER_DAY = /\b(tomorrow|(?:mon|tues?|wed(?:nes)?|thurs?|fri|satur|sun)day|last week|days ago)\b/i;
/** What follows "and" when it isn't a food: "2 eggs and went to bed". */
const NOT_A_FOOD = /\b(ago|hours?|minutes?|sets?|reps?|workouts?|sleep|night|day|time|i|then|now|went|feel|felt|was|am|got|nothing|it|that)\b/;
/** The foods of a sentence, without when and where they were eaten. */
const foodsOnly = (text: string, meals: Meal[]) => {
  const names = meals.map((m) => m.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).filter(Boolean);
  const meal = [...names, MEAL_WORDS].join('|');
  return text
    .replace(REPEATS, ' ')
    .replace(FOR_GOOD, ' ')
    .replace(/\b(?:for|to|at|in|into|as)\s+(?:my\s+|the\s+)?meals?\s+\d\b/gi, ' ')
    .replace(new RegExp(`\\b(?:for|to|at|in|into|with|as|after|before)\\s+(?:my\\s+|the\\s+|a\\s+|today's\\s+)?(?:daily\\s+|usual\\s+)?(?:${meal})(?:\\s+(?:time|entry|meal))?(?!\\s+\\w*(?:bar|cereal))\\b`, 'gi'), ' ')
    .replace(/\b(?:as|to)\s+(?:a\s+|my\s+)?(?:daily|regular|usual)\s+(?:meal\s+|food\s+)?(?:entry|entries|meals?|foods?|log|diary)\b/gi, ' ')
    .replace(/\b(?:to|in|on)\s+(?:my\s+)?(?:nutrition|food (?:log|diary)|today|plan|the plan|meal plan)\b/gi, ' ')
    .replace(/\b(?:today|yesterday(?: (?:morning|afternoon|evening))?|last night|this (?:morning|afternoon|evening)|tonight|earlier|just now|right now|in the (?:morning|afternoon|evening)|at night|(?:before|in) bed|please|thanks|as well|too)\b/gi, ' ')
    .replace(/\s+([,.])/g, '$1').replace(/^[\s,.]+|[\s,.!]+$/g, '').replace(/\s+/g, ' ').trim();
};

export interface FoodRequestContext {
  data: NutritionData;
  hour: number;
  /** The coach was opened on Nutrition: a food said on its own ("2 eggs and toast") is one to log. */
  onNutrition?: boolean;
}

/** The days a change is for, from now on; without them it is for today (or yesterday). */
function daysSaid(said: string): Pick<FoodRequest, 'days' | 'yesterday'> {
  const repeat = REPEATS.exec(said);
  const kind = (repeat?.[1] ?? repeat?.[2])?.toLowerCase();
  if (repeat || FOR_GOOD.test(said) || /^(?:please )?stop\b/i.test(said)) return { days: kind === 'rest' ? 'rest' : kind ? 'training' : 'every' };
  return /\b(yesterday|last night)\b/i.test(said) ? { yesterday: true } : {};
}

/** "Replace meals 2 and 3 with a sandwich", "I had soup instead of lunch", "skip dinner". 'none' when it isn't one. */
function readReplacement(said: string, data: NutritionData): FoodRequest | undefined | 'none' {
  const instead = INSTEAD.exec(said);
  const swap = instead ? undefined : REPLACE.exec(said);
  const skip = (instead ? undefined : SKIP.exec(said) ?? REMOVE.exec(said))?.[1];
  const target = instead?.[2] ?? swap?.[1] ?? skip;
  if (!target) return 'none';
  // Only the meal itself: "replace the oats in meal 2" is about the oats.
  const bare = tidy(foodsOnly(target, data.meals).replace(MEAL_NUMBERS, ' ').replace(new RegExp(`\\b(?:${[...data.meals.map((m) => tidy(m.name)), MEAL_WORDS, 'meals?'].filter(Boolean).join('|')})\\b`, 'gi'), ' '))
    .replace(/\b(?:and|my|the|all|of|for|s|today|whole|entire|planned)\b/g, ' ').trim();
  let meals = mealsSaid(target, data.meals);
  let food: string | undefined;
  if (bare || !meals.length) {
    // One food in the plan or on the day. A skip of one food is a removal, read below.
    if (skip !== undefined || !bare) return 'none';
    const words = singularFood(bare).split(' ');
    const isIt = (name: string) => words.every((w) => ` ${singularFood(tidy(name))} `.includes(` ${w} `));
    const from = meals.length ? meals : data.meals;
    const holder = from.find((m) => m.suggestions.some((s) => isIt(s.name))) ?? from.find((m) => data.entries.some((e) => e.mealId === m.id && isIt(e.name)));
    if (!holder) return 'none';
    food = holder.suggestions.find((s) => isIt(s.name))?.name ?? data.entries.filter((e) => e.mealId === holder.id && isIt(e.name)).pop()!.name;
    meals = [holder];
  }
  if (OTHER_DAY.test(said)) return undefined;
  const base = { mealId: meals[0].id, replaces: { mealIds: meals.map((m) => m.id), ...(food ? { food } : {}) }, ...daysSaid(said) };
  if (skip !== undefined) return { action: 'remove', foods: [], unknown: [], ...base };
  const eaten = instead ? (ATE.exec(instead[1])?.[2] ?? ADD.exec(instead[1])?.[2] ?? instead[1]) : (swap as RegExpExecArray)[2];
  const { foods, unknown } = readSaidFoods(foodsOnly(eaten, data.meals), data);
  return foods.length || unknown.length ? { action: 'log', foods, unknown, ...base } : undefined;
}

const FOOD_COMMAND = /^(?:please\s+|(?:can|could|would|will)\s+you\s+(?:please\s+)?|i(?:'d| would)? (?:like|want) to\s+)?(?:replace|swap|switch|change|substitute|move|copy|skip|remove|delete|clear|add|log|track|put|make|set|update|edit)\b/i;

/** A change asked for about a meal or food that couldn't be read: said so here, never taken for the workout's. */
export function describeUnreadFood(message: string, data: NutritionData, onNutrition: boolean): string | undefined {
  const said = message.replace(/[’‘]/g, "'").trim();
  if (/\b(?:workouts?|exercises?|train\w*|sessions?|sets?|reps?|burn\w*|walk\w*|run\w*)\b/i.test(said)) return undefined;
  const isFood = /\bmeals?\b/i.test(said) || (onNutrition && (mealsSaid(said, data.meals).length > 0 || FOOD_FIGURE.test(said)));
  if (!isFood || !FOOD_COMMAND.test(said) || !messageAllowsActions(said)) return undefined;
  if (OTHER_DAY.test(said)) return 'I can change today\'s food, yesterday\'s, or what a meal has every day. For another day, pick it in the week on Nutrition. Nothing has changed.';
  return 'I couldn\'t read that, so nothing has changed. Try “replace meal 2 with 2 eggs and toast”, “skip meal 3”, or “add a sandwich, 500 calories, 30 g protein, 50 g carbs, 20 g fat to lunch”.';
}

const FOOD_FIGURE = /\b\d[\d.,]*\s*(?:k?cals?|calories?)\b|\bg(?:rams?)?\s*(?:of\s+)?(?:protein|carbs?|fat)\b/i;

/** What to change about the athlete's food, or undefined when the message isn't about that. A question never is. */
export function readFoodRequest(message: string, { data, hour, onNutrition }: FoodRequestContext): FoodRequest | undefined {
  const asked = message.replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
  if (!messageAllowsActions(asked) || asked.length > 300) return undefined;
  const said = asked.replace(/[.!?]+$/, '');

  const swap = readReplacement(said, data);
  if (swap !== 'none') return swap;

  const gone = NO_LONGER.exec(said)?.[1] ?? REMOVE.exec(said)?.[1];
  if (gone) {
    const words = singularFood(tidy(foodsOnly(gone, data.meals))).split(' ').filter((w) => w && !/^(the|my|a|an|from|of)$/.test(w));
    if (!words.length) return undefined;
    const named = (name: string) => { const n = ` ${singularFood(tidy(name))} `; return words.every((w) => n.includes(` ${w} `)); };
    const forGood = NO_LONGER.test(said) || REPEATS.test(said) || /^(?:please )?stop\b/i.test(said);
    const known = [...data.meals.flatMap((m) => m.suggestions), ...(forGood ? [] : data.entries)].find((x) => named(x.name));
    return known ? { action: 'remove', foods: [{ name: known.name, amount: known.amount, unit: known.unit, numbers: {} }], unknown: [], ...(forGood ? { days: 'every' as const } : {}) } : undefined;
  }

  if (NOT_A_LOG.test(said) || OTHER_DAY.test(said)) return undefined;
  const ate = ATE.exec(said);
  const add = ADD.exec(said);
  const phrase = ate?.[2] ?? add?.[2] ?? (onNutrition ? said : undefined);
  if (!phrase) return undefined;
  const repeat = REPEATS.exec(said);
  const isHabit = Boolean(repeat) || /\bi\s+(?:usually|always|normally)\b/i.test(said);
  const yesterday = /\b(yesterday|last night)\b/i.test(said) && !isHabit ? { yesterday: true } : {};
  let meal = mealFor(said, data.meals, hour);

  const whole = new RegExp(`^(?:all\\s+(?:of\\s+)?)?(?:my\\s+|the\\s+)?(?:planned\\s+)?(${[...data.meals.map((m) => tidy(m.name)), MEAL_WORDS].filter(Boolean).join('|')})$`, 'i').exec(tidy(phrase.replace(/\b(?:today|already|as planned|this morning|tonight)\b/gi, ' ')));
  if (whole && ate && !isHabit && meal) return { action: 'log', foods: [], unknown: [], mealId: meal.id, asPlanned: true, ...yesterday };

  // "I have eggs" is what someone has in the kitchen; "I had eggs" or "every morning" is what they eat.
  if (ate && /^have$/i.test(ate[1]) && !isHabit && !new RegExp(`\\b(?:${MEAL_WORDS})\\b`, 'i').test(said)) return undefined;
  const { foods, unknown: rest } = readSaidFoods(foodsOnly(phrase, data.meals), data);
  const unknown = rest.filter((u) => !NOT_A_FOOD.test(u) && u.split(' ').length <= 4);
  // "I had my cappuccino" goes to the meal that offers it, unless the sentence names one.
  if (!isHabit && foods.length && !MEAL_TIME.some(([re]) => re.test(said)) && !data.meals.some((m) => tidy(m.name) && ` ${tidy(said)} `.includes(` ${tidy(m.name)} `)))
    meal = data.meals.find((m) => m.suggestions.some((s) => isOffer(s, foods[0]))) ?? meal;
  const isFoodTalk = Boolean(ate && /^(?:eat|eaten|ate|eating|drink|drank|drunk|drinking)$/i.test(ate[1])) || new RegExp(`\\b(?:${MEAL_WORDS})\\b`, 'i').test(said) || MILKY.test(said);
  if (!foods.length) {
    // Nothing known in it: only an answer when it was clearly food, and short enough to be a food's name.
    return unknown.length && unknown.length === rest.length && (isFoodTalk || (onNutrition && Boolean(ate || add))) ? { action: 'log', foods, unknown, mealId: meal?.id } : undefined;
  }
  // On its own, a phrase is a log only when every part of it is a food.
  if (!ate && !add && rest.length) return undefined;
  const kind = (repeat?.[1] ?? repeat?.[2])?.toLowerCase();
  return { action: 'log', foods, unknown, mealId: meal?.id, ...yesterday, ...(isHabit ? { days: kind === 'rest' ? ('rest' as const) : kind ? ('training' as const) : ('every' as const) } : {}) };
}

/* ---- Carrying it out ---- */

const sameFood = (a: { name: string; foodId?: string }, b: { name: string; foodId?: string }) => (a.foodId ? a.foodId === b.foodId : tidy(a.name) === tidy(b.name));

/** The food a meal already offers: the same one, or the same coffee when no milk or amount was said. */
function isOffer(s: MealSuggestion, f: SaidFood): boolean {
  const drink = (name: string) => MILKY.exec(name)?.[1].toLowerCase();
  return sameFood(s, f) || Boolean(f.assumed && drink(f.name) && drink(f.name) === drink(s.name));
}

export interface FoodChange {
  data: NutritionData;
  meal?: Meal;
  /** The foods as they were saved. */
  foods: SaidFood[];
  /** Foods that were already offered in this meal, whose amount was replaced. */
  replaced: string[];
}

/** Takes off what a replacement is for: on its day, or from the plan when it is for good. */
function clearFood(data: NutritionData, { replaces, days }: FoodRequest, date: string): NutritionData {
  const { mealIds, food } = replaces!;
  const isIt = (x: { name: string }) => !food || tidy(x.name) === tidy(food);
  const meals = data.meals.filter((m) => mealIds.includes(m.id));
  if (!days)
    return leaveOut(data, date, {
      entries: data.entries.filter((e) => e.date === date && mealIds.includes(e.mealId) && isIt(e)),
      suggestions: meals.flatMap((m) => m.suggestions.filter(isIt)),
    });
  // Offered every day but changed only for one kind of day: the other kind keeps it.
  const other = days === 'training' ? ('rest' as const) : ('training' as const);
  return meals.reduce((d, meal) => updateMeal(d, meal.id, (m) => ({
    ...m, suggestions: m.suggestions.flatMap((s) => (!isIt(s) || (days !== 'every' && s.days === other) ? [s] : days !== 'every' && s.days === 'every' ? [{ ...s, days: other }] : [])),
  })), data);
}

/** Adds what was eaten today, or what a meal offers from now on. */
export function applyFoodRequest(data: NutritionData, request: FoodRequest, date: string, planned: MealSuggestion[] = []): FoodChange {
  const meal = data.meals.find((m) => m.id === request.mealId);
  if (request.replaces) {
    const cleared = clearFood(data, request, date);
    if (request.action === 'remove' || !meal) return { data: cleared, meal, foods: [], replaced: [] };
    return applyFoodRequest(cleared, { ...request, replaces: undefined }, date);
  }
  if (request.action === 'remove') {
    const [food] = request.foods;
    const today = data.entries.filter((e) => e.date === date && sameFood(e, food));
    const offered = data.meals.filter((m) => m.suggestions.some((s) => sameFood(s, food)));
    // Eaten today comes off today; otherwise, or when it is for good, the meal stops offering it.
    if (!request.days && today.length) return { data: removeEntries(data, today.map((e) => e.id)), meal: data.meals.find((m) => m.id === today[0].mealId), foods: request.foods, replaced: [] };
    return { data: { ...data, meals: data.meals.map((m) => ({ ...m, suggestions: m.suggestions.filter((s) => !sameFood(s, food)) })) }, meal: offered[0], foods: request.foods, replaced: [] };
  }
  if (!meal) return { data, foods: [], replaced: [] };
  if (request.asPlanned) return { data: eatSuggestions(data, date, meal, planned).data, meal, foods: planned.map((s) => ({ ...s, numbers: suggestionNumbers(s, data) })), replaced: [] };
  const replaced: string[] = [];
  const foods: SaidFood[] = [];
  let next = data;
  for (const said of request.foods) {
    // One the meal was offering is marked eaten, in its own amount unless another was said.
    const offer = request.days ? undefined : planned.find((s) => isOffer(s, said));
    const f: SaidFood = offer && said.assumed ? { name: offer.name, amount: offer.amount, unit: offer.unit, numbers: suggestionNumbers(offer, data), foodId: offer.foodId, kind: offer.kind } : said;
    foods.push(f);
    const food = { name: f.name, amount: f.amount, unit: f.unit, numbers: f.numbers, ...(f.foodId ? { foodId: f.foodId } : {}), ...(f.kind ? { kind: f.kind } : {}) };
    if (request.days) {
      const days = request.days;
      const already = meal.suggestions.find((s) => sameFood(s, f) && s.days === days);
      if (already) replaced.push(f.name);
      next = updateMeal(next, meal.id, (m) => ({ ...m, suggestions: already ? m.suggestions.map((s) => (s.id === already.id ? { ...food, id: s.id, days } : s)) : [...m.suggestions, { ...food, id: newNutritionId(), days }] }));
    } else next = addEntry(next, { ...food, id: newNutritionId(), date, mealId: meal.id, mealName: meal.name, ...(offer ? { suggestionId: offer.id } : {}) });
  }
  return { data: next, meal, foods, replaced };
}

/* ---- In words ---- */

const list = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
export const describeSaidFood = (f: Pick<SaidFood, 'name' | 'amount' | 'unit' | 'foodId'>): string => {
  if (f.unit !== 'item') return `${foodInSentence(f)} (${formatAmount(f.amount, f.unit)})`;
  const name = foodInSentence({ ...f, name: f.name.split(',')[0] });
  return `${f.amount} ${name}${f.amount > 1 && !/s$/.test(name) ? 's' : ''}`;
};

/** "187 calories, 10 g protein, 15 g carbs and 10 g fat"; a figure nobody gave is left out. */
export function describeNumbers(items: Array<{ numbers: FoodNumbers }>): string {
  const t = totalNumbers(items);
  const known = (k: 'kcal' | 'proteinG' | 'carbsG' | 'fatG') => t[k].unknown < items.length;
  return list([
    ...(known('kcal') ? [`${Math.round(t.kcal.total).toLocaleString('en-US')} calories`] : []),
    ...([['proteinG', 'protein'], ['carbsG', 'carbs'], ['fatG', 'fat']] as const).filter(([k]) => known(k)).map(([k, word]) => `${Math.round(t[k].total)} g ${word}`),
  ]);
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const DAYS_SAID: Record<MealSuggestion['days'], string> = { every: 'every day', training: 'on training days', rest: 'on rest days' };

const askForNumbers = (unknown: string[]) =>
  `I don't have numbers for ${list(unknown)}. Scan its barcode on Nutrition, or tell me what the label says, like “${unknown[0]}, 210 calories, 20 g protein”.`;

/** "Meal 2 and Meal 3", or the one food that was replaced. */
export const describeReplaced = (request: FoodRequest, data: NutritionData): string =>
  request.replaces?.food ? foodInSentence({ name: request.replaces.food }) : list(data.meals.filter((m) => request.replaces?.mealIds.includes(m.id)).map((m) => m.name));

/** The coach's reply to a food request, before today's totals. */
/** `figures: false` after an eating disorder or a condition that affects food is mentioned (foodRiskAcross). */
export function describeFoodChange(request: FoodRequest, change: FoodChange, { figures = true } = {}): string {
  const name = change.meal?.name ?? 'your day';
  if (request.replaces) {
    const off = describeReplaced(request, change.data);
    const when = request.days ? DAYS_SAID[request.days] : request.yesterday ? 'yesterday' : 'today';
    if (request.action === 'remove') return request.days ? `Done. ${off} ${request.replaces.mealIds.length > 1 ? 'have' : 'has'} nothing planned ${when}.` : `Cleared ${off} for ${when}. Your meal plan stays the same on other days.`;
    const assumed = change.foods.some((f) => f.assumed);
    return [
      `Replaced ${off} ${when} with ${list(change.foods.map(describeSaidFood))}, ${request.days ? 'planned' : 'logged'} in ${name}.`,
      figures && `That's ${describeNumbers(change.foods)}.`,
      assumed && 'I used a usual amount, so tell me if yours is different.',
      request.days ? `Mark ${name} done on Nutrition once you've had it.` : 'Your meal plan stays the same on other days.',
    ].filter(Boolean).join(' ');
  }
  if (request.action === 'remove') {
    const food = foodInSentence(request.foods[0]);
    return request.days ? `Done. ${name} no longer includes ${food}. What you've already logged stays.` : `Removed ${food} from ${name}.`;
  }
  const foods = list(change.foods.map(describeSaidFood));
  if (request.asPlanned) return [`${name} logged: ${foods}.`, figures && `That's ${describeNumbers(change.foods)}.`].filter(Boolean).join(' ');
  const assumed = change.foods.filter((f) => f.assumed);
  return [
    request.days
      ? `${change.replaced.length ? 'Updated in' : 'Added to'} ${name} ${DAYS_SAID[request.days]}: ${foods}.`
      : `Logged in ${name}${request.yesterday ? ' yesterday' : ''}: ${foods}.`,
    figures && `That's ${describeNumbers(change.foods)}.`,
    assumed.length > 0 && (assumed.length === change.foods.length ? "I used a usual amount, so tell me if yours is different." : `I used a usual amount for ${list(assumed.map(foodInSentence))}, so tell me if yours is different.`),
    request.days && `Mark ${name} done on Nutrition once you've had it.`,
    request.unknown.length > 0 && (figures ? askForNumbers(request.unknown) : `I didn't add ${list(request.unknown)}: it isn't in the food list.`),
  ].filter(Boolean).join(' ');
}

export const describeUnknownFoods = askForNumbers;

/* ---- Questions about food, asked from Nutrition ---- */

const numbersLeft = (day: FoodDay) => ({ protein: Math.max(0, day.nutrients.proteinG.left ?? 0), kcal: Math.max(0, day.nutrients.kcal.left ?? 0) });

/** What's left today, in one sentence; empty without a target. */
export function describeLeft(day: FoodDay): string {
  if (day.nutrients.kcal.target === undefined) return '';
  const { protein, kcal } = numbersLeft(day);
  if (!kcal) return "You've reached today's calories.";
  return `You have ${kcal.toLocaleString('en-US')} calories${protein ? ` and ${protein} g of protein` : ''} left today.`;
}

const IDEAS: Record<'protein' | 'carbs', string[]> = { protein: ['chicken-breast', 'greek-yogurt', 'egg', 'cod', 'tofu'], carbs: ['cooked-rice', 'banana', 'potato', 'oats'] };

/** Foods that fit what's left: what the athlete already eats first, each with what its usual amount brings. */
export function describeFoodIdeas(day: FoodDay, data: NutritionData): string {
  const { protein, kcal } = numbersLeft(day);
  if (day.nutrients.kcal.target === undefined) return 'Nutrition needs your weight, height, age and sex before I can say what fits. Open Adjust on Nutrition to add them.';
  if (!kcal) return "You've reached today's calories, so there's nothing left to fit in.";
  const kind = protein >= 10 ? 'protein' : 'carbs';
  const key = kind === 'protein' ? 'proteinG' : 'carbsG';
  const known = allFoods(data);
  const eaten = recentFoods(data, 20).filter((f) => f.kind === kind).map((f) => f.foodId);
  const fits = [...new Set([...eaten, ...IDEAS[kind]])]
    .map((id) => known.find((f) => f.id === id))
    .filter((f): f is Food => Boolean(f))
    .map((f) => ({ f, n: numbersForAmount(f, f.usual) }))
    .filter(({ n }) => (n.kcal ?? Infinity) <= kcal && (n[key] ?? 0) > 5)
    .slice(0, 3);
  const said = fits.map(({ f, n }) => `${Math.round(n[key] as number)} g from ${describeSaidFood({ name: f.name, amount: f.usual, unit: f.unit, foodId: f.id })}`);
  if (!said.length) return describeLeft(day);
  return `${describeLeft(day)} Ideas for ${kind}: ${list(said)}.`;
}

const describeMeal = (m: MealOnDay, data: NutritionData): string => {
  const s = summarizeMeal(m, data);
  if (!s.items.length) return `Nothing is logged or planned for ${m.meal.name} yet.`;
  return `${m.meal.name}${s.isPlanned && !s.isDone ? ' planned' : ''}: ${list(s.items.map(describeSaidFood))}. That's ${describeNumbers(s.items)}.`;
};

/**
 * Answers a question asked with Nutrition open ("what should I eat next?", "what's in my breakfast?", "how am I
 * doing?"). Undefined for anything that isn't about today's food, so the rest of the coach answers it.
 */
export function answerFoodQuestion(message: string, day: FoodDay, data: NutritionData, formatWeight: (kg: number) => string): string | undefined {
  const msg = message.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
  const isAboutTarget = /\b(calories|kcal|targets?|macros?|protein|carbs?)\b/.test(msg);
  if (isAboutTarget && /\b(worked out|work out|calculat\w*|come from|based on|how (?:do|did) you (?:get|set)|where (?:do|does|did)|why (?:is|are|do|so))\b/.test(msg)) {
    const basis = currentTarget(data)?.basis;
    const worked = basis && workOutTarget(basis);
    return worked && typeof worked !== 'string' ? describeHowWorkedOut(basis, worked, formatWeight) : 'Your calories come from your weight, height, age, sex, goal, workouts and steps. Open Adjust on Nutrition to see what is still missing.';
  }
  if (isAboutTarget && /^(?:please |can you |could you )?(?:set|change|make|lower|raise|increase|reduce|cut|drop|update)\b/.test(msg))
    return 'Your targets come from your weight, goal, workouts and steps, so they change when those do. Change your goal to eat for a different one.';
  if (/\b(before|after|pre|post)\b|\b(workout|training|exercise|lift|sets?|reps?)\b/.test(msg)) return undefined;
  const asked = /^(?:can|could|may|should) i (?:still )?(?:have|eat|drink|fit in) (.+)$/.exec(msg.replace(/[?.!]+$/, '')) ?? /^(?:how (?:many|much)|what(?:'s| is| are) the) (?:calories|kcal|protein|carbs?|fat|macros?)\b.*?\b(?:in|for|of|does|do) (.+?)(?: have| got| contain)?$/.exec(msg.replace(/[?.!]+$/, ''));
  if (asked) {
    const { foods, unknown } = readSaidFoods(foodsOnly(asked[1], data.meals), data);
    const kcal = totalNumbers(foods).kcal.total;
    const left = day.nutrients.kcal.left;
    if (foods.length && !unknown.length)
      return [
        `${capital(list(foods.map(describeSaidFood)))}: ${describeNumbers(foods)}.`,
        left !== undefined && left > 0 && kcal > left ? `That's ${Math.round(kcal - left).toLocaleString('en-US')} calories more than you have left today.` : describeLeft(day),
      ].filter(Boolean).join(' ');
    if (unknown.length && !foods.length && unknown.every((u) => !NOT_A_FOOD.test(u) && u.split(' ').length <= 4) && !/\b(my|should|today|week)\b/.test(asked[1])) return askForNumbers(unknown);
  }
  const named = day.meals.find((m) => tidy(m.meal.name) && ` ${tidy(msg)} `.includes(` ${tidy(m.meal.name)} `));
  const next = day.meals.find((m) => !m.eaten.length && m.toAdd.length);
  if (named && /^(?:what|show|how (?:much|many))\b/.test(msg)) return !named.eaten.length && !named.toAdd.length && /\b(should|could|can)\b/.test(msg) ? describeFoodIdeas(day, data) : describeMeal(named, data);
  if (/\b(ideas?|suggest\w*|recommend\w*|high[- ]protein|hungry|what (?:else )?(?:should|could|can) i (?:eat|have)|what to eat|what fits)\b/.test(msg)) return next && !/\b(else|ideas?|snack|hungry|high[- ]protein)\b/.test(msg) ? describeFoodDay(day) : describeFoodIdeas(day, data);
  if (/^how am i doing\b|\b(on track|what'?s left|how much (?:is|have i got|do i have) left|left today|so far|next meal|what'?s next)\b/.test(msg)) return describeFoodDay(day);
  return undefined;
}
