/**
 * Common foods and what 100 g (or one item) holds. Every figure is from USDA FoodData Central, SR Legacy
 * (public domain; `fdcId` is its record), read on 2026-12-16. Weights are raw or dry unless the name says otherwise.
 * Anything not here is typed in from its label. Add a food only with its record; never type a figure from memory.
 */
export type FoodKind = 'protein' | 'carbs' | 'fat' | 'greens' | 'other';
export type FoodUnit = 'g' | 'ml' | 'item';

/** Energy and macros for an amount of food. A missing figure is unknown, never zero. */
export interface FoodNumbers {
  kcal?: number;
  proteinG?: number;
  fatG?: number;
  carbsG?: number;
  fibreG?: number;
}

export interface Food {
  id: string;
  name: string;
  kind: FoodKind;
  unit: FoodUnit;
  /** What `numbers` describe: 100 g, or 1 item. */
  per: number;
  numbers: FoodNumbers;
  /** The amount offered first. */
  usual: number;
  /** Other names it's found by. */
  also?: string[];
  fdcId?: number;
  /** The barcode it was scanned from, so the next scan finds it without the internet. */
  barcode?: string;
  /** Where a scanned product's figures come from. */
  source?: 'open-food-facts' | 'label';
  /** It is in the shared food list, under its barcode. */
  shared?: boolean;
  /** Grams in one of it ("2 apples", "a slice of toast"); without it, one is the usual amount. A portion to check, not a measured figure. */
  each?: number;
  /** Grams in 1 ml, for what people measure by volume. */
  gPerMl?: number;
}

type Row = [id: string, name: string, kind: FoodKind, usual: number, fdcId: number, kcal: number, protein: number, fat: number, carbs: number, fibre: number | undefined, also?: string[]];

const PER_100_G: Row[] = [
  ['whey', 'Whey protein', 'protein', 30, 173180, 352, 78.1, 1.56, 6.25, 3.1, ['whey isolate', 'whey protein isolate', 'protein powder', 'whey']],
  ['chicken-breast', 'Chicken breast', 'protein', 150, 171077, 120, 22.5, 2.62, 0, 0, ['chicken']],
  ['turkey-breast', 'Turkey breast', 'protein', 150, 171098, 114, 23.7, 1.48, 0.14, 0, ['turkey']],
  ['cod', 'Cod', 'protein', 150, 171955, 82, 17.8, 0.67, 0, 0, ['white fish']],
  ['haddock', 'Haddock', 'protein', 150, 171964, 74, 16.3, 0.45, 0, 0],
  ['prawns', 'Prawns', 'protein', 150, 175179, 85, 20.1, 0.51, 0, undefined, ['shrimp']],
  ['tuna', 'Tuna, canned in water', 'protein', 100, 171986, 116, 25.5, 0.82, 0, 0, ['tuna']],
  ['salmon', 'Salmon, farmed', 'protein', 150, 175167, 208, 20.4, 13.4, 0, 0, ['salmon', 'oily fish']],
  ['mackerel', 'Mackerel', 'protein', 120, 175119, 205, 18.6, 13.9, 0, 0],
  ['beef-mince', 'Beef mince, 10% fat', 'protein', 150, 174030, 176, 20, 10, 0, 0, ['beef', 'lean beef', 'lean red meat', 'ground beef', 'red meat']],
  ['sirloin-steak', 'Sirloin steak, lean', 'protein', 200, 174055, 131, 22.1, 4.08, 0, 0, ['steak', 'beef steak', 'sirloin']],
  ['pork-tenderloin', 'Pork tenderloin', 'protein', 150, 168312, 120, 20.6, 3.53, 0, 0, ['pork', 'pork fillet']],
  ['tofu', 'Tofu, firm', 'protein', 150, 172475, 144, 17.3, 8.72, 2.78, 2.3, ['tofu']],
  ['greek-yogurt', 'Greek yogurt, fat free', 'protein', 170, 171312, 54, 9.53, 0.24, 3.43, 0.2, ['greek yogurt', 'yogurt', 'yoghurt']],
  ['cottage-cheese', 'Cottage cheese, 1% fat', 'protein', 150, 173417, 72, 12.4, 1.02, 2.72, 0, ['cottage cheese']],
  ['oats', 'Oats', 'carbs', 60, 173904, 379, 13.2, 6.52, 67.7, 10.1, ['porridge', 'oatmeal']],
  ['white-rice', 'White rice, dry', 'carbs', 65, 168881, 358, 6.5, 0.52, 79.2, 2.8, ['rice', 'white rice', 'basmati rice']],
  ['cooked-rice', 'White rice, cooked', 'carbs', 180, 169712, 151, 3.2, 0.27, 33.9, 0.9, ['cooked rice', 'boiled rice', 'steamed rice', 'cooked white rice']],
  ['sweet-potato', 'Sweet potato', 'carbs', 250, 168482, 86, 1.57, 0.05, 20.1, 3],
  ['potato', 'Potato', 'carbs', 250, 170026, 77, 2.05, 0.09, 17.5, 2.1, ['potatoes']],
  ['quinoa', 'Quinoa, dry', 'carbs', 70, 168874, 368, 14.1, 6.07, 64.2, 7, ['quinoa']],
  ['pasta', 'Pasta, dry', 'carbs', 70, 168927, 371, 13, 1.51, 74.7, 3.2, ['pasta', 'spaghetti']],
  ['cooked-pasta', 'Pasta, cooked', 'carbs', 200, 169751, 157, 5.8, 0.93, 30.6, 1.8, ['cooked pasta', 'boiled pasta', 'cooked spaghetti']],
  ['white-bread', 'White bread', 'carbs', 80, 174924, 266, 8.85, 3.33, 49.4, 2.7, ['white toast']],
  ['bagel', 'Bagel, plain', 'carbs', 100, 175049, 275, 10.5, 1.6, 53.4, 2.3, ['bagel']],
  ['pita', 'Pita bread, white', 'carbs', 60, 174915, 275, 9.1, 1.2, 55.7, 2.2, ['pita', 'pitta', 'pitta bread']],
  ['wholewheat-bread', 'Whole-wheat bread', 'carbs', 80, 172688, 252, 12.4, 3.5, 42.7, 6, ['bread', 'toast', 'wholemeal bread']],
  ['lentils', 'Lentils, cooked', 'carbs', 200, 172421, 116, 9.02, 0.38, 20.1, 7.9, ['lentils']],
  ['chickpeas', 'Chickpeas, cooked', 'carbs', 150, 173757, 164, 8.86, 2.59, 27.4, 7.6, ['chickpeas', 'garbanzo beans']],
  ['black-beans', 'Black beans, cooked', 'carbs', 150, 173735, 132, 8.86, 0.54, 23.7, 8.7, ['black beans', 'beans']],
  ['banana', 'Banana', 'carbs', 120, 173944, 89, 1.09, 0.33, 22.8, 2.6, ['bananas']],
  ['blueberries', 'Blueberries', 'carbs', 100, 171711, 57, 0.74, 0.33, 14.5, 2.4, ['berries']],
  ['strawberries', 'Strawberries', 'carbs', 100, 167762, 32, 0.67, 0.3, 7.68, 2],
  ['raspberries', 'Raspberries', 'carbs', 100, 167755, 52, 1.2, 0.65, 11.9, 6.5],
  ['apple', 'Apple', 'carbs', 180, 171688, 52, 0.26, 0.17, 13.8, 2.4, ['apples']],
  ['orange', 'Orange', 'carbs', 130, 169097, 47, 0.94, 0.12, 11.8, 2.4, ['oranges']],
  ['pear', 'Pear', 'carbs', 180, 169118, 57, 0.36, 0.14, 15.2, 3.1, ['pears']],
  ['mango', 'Mango', 'carbs', 150, 169910, 60, 0.82, 0.38, 15, 1.6],
  ['olive-oil', 'Olive oil', 'fat', 10, 171413, 884, 0, 100, 0, 0],
  ['coconut-oil', 'Coconut oil', 'fat', 10, 171412, 892, 0, 99.1, 0, 0],
  ['butter', 'Butter', 'fat', 10, 173430, 717, 0.85, 81.1, 0.06, 0],
  ['almond-butter', 'Almond butter', 'fat', 20, 168588, 614, 21, 55.5, 18.8, 10.3, ['nut butter']],
  ['peanut-butter', 'Peanut butter', 'fat', 20, 172470, 598, 22.2, 51.4, 22.3, 5],
  ['almonds', 'Almonds', 'fat', 20, 170567, 579, 21.2, 49.9, 21.6, 12.5, ['nuts']],
  ['walnuts', 'Walnuts', 'fat', 15, 170187, 654, 15.2, 65.2, 13.7, 6.7],
  ['avocado', 'Avocado', 'fat', 70, 171705, 160, 2, 14.7, 8.53, 6.7],
  ['mozzarella', 'Mozzarella, whole milk', 'fat', 50, 170845, 299, 22.2, 22.1, 2.4, 0, ['mozzarella']],
  ['hummus', 'Hummus', 'fat', 50, 174289, 237, 7.78, 17.8, 15, 5.5, ['houmous']],
  ['cheddar', 'Cheddar cheese', 'fat', 30, 173414, 403, 22.9, 33.3, 3.37, 0, ['cheese', 'cheddar']],
  ['broccoli', 'Broccoli', 'greens', 150, 170379, 34, 2.82, 0.37, 6.64, 2.6, ['greens', 'green vegetables']],
  ['spinach', 'Spinach', 'greens', 100, 168462, 23, 2.86, 0.39, 3.63, 2.2],
  ['kale', 'Kale', 'greens', 100, 168421, 35, 2.92, 1.49, 4.42, 4.1],
  ['green-beans', 'Green beans', 'greens', 150, 169961, 31, 1.83, 0.22, 6.97, 2.7],
  ['asparagus', 'Asparagus', 'greens', 150, 168389, 20, 2.2, 0.12, 3.88, 2.1],
  ['cauliflower', 'Cauliflower', 'greens', 150, 169986, 25, 1.92, 0.28, 4.97, 2],
  ['cabbage', 'Cabbage', 'greens', 150, 169975, 25, 1.28, 0.1, 5.8, 2.5],
  ['brussels-sprouts', 'Brussels sprouts', 'greens', 150, 170383, 43, 3.38, 0.3, 8.95, 3.8],
  ['lettuce', 'Romaine lettuce', 'greens', 80, 169247, 17, 1.23, 0.3, 3.29, 2.1, ['lettuce', 'salad']],
  ['red-pepper', 'Red pepper', 'greens', 100, 170108, 26, 0.99, 0.3, 6.03, 2.1, ['peppers', 'bell pepper']],
  ['carrots', 'Carrots', 'greens', 80, 170393, 41, 0.93, 0.24, 9.58, 2.8, ['carrot']],
  ['cucumber', 'Cucumber', 'greens', 100, 168409, 15, 0.65, 0.11, 3.63, 0.5],
  ['tomatoes', 'Tomatoes', 'greens', 100, 170457, 18, 0.88, 0.2, 3.89, 1.2, ['tomato']],
  ['onion', 'Onion', 'greens', 80, 170000, 40, 1.1, 0.1, 9.34, 1.7, ['onions']],
];

type OtherRow = [id: string, name: string, usual: number, fdcId: number, kcal: number, protein: number, fat: number, carbs: number, fibre: number, gPerMl: number, also?: string[]];

/** What is poured, spread or stirred in. The last figure is grams per ml. */
const OTHER_PER_100_G: OtherRow[] = [
  ['milk', 'Milk, 2% fat', 250, 171267, 50, 3.3, 1.98, 4.8, 0, 1.03, ['milk', 'semi-skimmed milk', 'semi skimmed milk', 'reduced fat milk']],
  ['whole-milk', 'Whole milk', 250, 171265, 61, 3.15, 3.25, 4.8, 0, 1.03, ['full fat milk', 'full cream milk']],
  ['skimmed-milk', 'Skimmed milk', 250, 171269, 34, 3.37, 0.08, 4.96, 0, 1.03, ['skim milk', 'fat free milk', 'nonfat milk']],
  ['soy-milk', 'Soy milk, unsweetened', 250, 175215, 33, 2.86, 1.61, 1.74, 0.5, 1.03, ['soy milk', 'soya milk', 'unsweetened soy milk']],
  ['whole-yogurt', 'Yogurt, whole milk', 170, 171284, 61, 3.47, 3.25, 4.66, 0, 1.03, ['natural yogurt', 'plain yogurt', 'natural yoghurt', 'plain yoghurt']],
  ['espresso', 'Espresso', 30, 171891, 9, 0.12, 0.18, 1.67, 0, 1],
  ['coffee', 'Black coffee', 250, 171890, 1, 0.12, 0.02, 0, 0, 1, ['coffee', 'americano', 'filter coffee']],
  ['tea', 'Black tea', 250, 173227, 1, 0, 0, 0.3, 0, 1, ['tea', 'cup of tea']],
  ['orange-juice', 'Orange juice', 250, 169101, 47, 0.68, 0.12, 11.3, 0.3, 1.05],
  ['honey', 'Honey', 20, 169640, 304, 0.3, 0, 82.4, 0.2, 1.42],
  ['sugar', 'Sugar', 4, 169655, 387, 0, 0, 100, 0, 0.85, ['sugars']],
  ['jam', 'Jam', 20, 169641, 278, 0.37, 0.07, 68.9, 1.1, 1.35],
];

/** A slice, a scoop, or one of a fruit that isn't the amount offered first. */
const EACH_G: Record<string, number> = { 'wholewheat-bread': 40, 'white-bread': 40, tomatoes: 100, carrots: 60, avocado: 140, 'red-pepper': 120, onion: 110, potato: 200, 'sweet-potato': 200, strawberries: 12 };
const OIL_G_PER_ML = 0.92;
const BUTTER_G_PER_ML = 1;

/** A large egg without its shell weighs 50 g; its figures are the per-100 g record (171287) for that weight. */
const EGG_G = 50;
const perEgg = (per100: number) => Math.round(per100 * EGG_G) / 100;

export const COMMON_FOODS: readonly Food[] = [
  {
    id: 'egg', name: 'Egg, large', kind: 'protein', unit: 'item', per: 1, usual: 2, also: ['egg', 'eggs', 'whole eggs'], fdcId: 171287,
    numbers: { kcal: perEgg(143), proteinG: perEgg(12.6), fatG: perEgg(9.51), carbsG: perEgg(0.72), fibreG: 0 },
  },
  ...PER_100_G.map(([id, name, kind, usual, fdcId, kcal, proteinG, fatG, carbsG, fibreG, also]): Food => ({
    id, name, kind, unit: 'g', per: 100, usual, also, fdcId,
    numbers: { kcal, proteinG, fatG, carbsG, ...(fibreG === undefined ? {} : { fibreG }) },
    ...(EACH_G[id] ? { each: EACH_G[id] } : {}), ...(id.endsWith('-oil') ? { gPerMl: OIL_G_PER_ML } : /butter$/.test(id) ? { gPerMl: BUTTER_G_PER_ML } : {}),
  })),
  ...OTHER_PER_100_G.map(([id, name, usual, fdcId, kcal, proteinG, fatG, carbsG, fibreG, gPerMl, also]): Food => ({
    id, name, kind: 'other', unit: 'g', per: 100, usual, also, fdcId, gPerMl, numbers: { kcal, proteinG, fatG, carbsG, fibreG },
  })),
];
