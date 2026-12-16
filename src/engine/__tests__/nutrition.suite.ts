/**
 * Suite 91. Nutrition: one page with or without a plan or targets, numbers that are never invented, and a feature
 * nobody sees without the private link. The plan here is made up for the tests.
 */
import { COMMON_FOODS } from '../foodList';
import {
  addEntry, applyMealPlan, asksAboutFoodToday, buildFoodDay, cleanNutrition, dayKindFor, describeFoodDay, eatSuggestions, emptyNutrition, findFoodNamed,
  foodSwaps, isTargetTooLow, numbersForAmount, parseMealPlan, readNutrientWords, removeEntries, scaleToWeight, searchFoods, setTarget, totalNumbers, usesDayKinds,
  type FoodEntry, type NutritionData,
} from '../nutrition';
import { runReadAloudQaGate } from '../contentStrategy';
import { canSeeNutrition, isNutritionCode, loadNutritionUnlock, NUTRITION_PHONE_KEY, readNutritionLink, saveNutritionUnlock } from '../../services/nutritionAccess';
import { exportAllUserDataJSON, importUserDataJSON, loadNutrition, permanentlyEraseAllUserData, saveNutrition } from '../../services/storage';
import { isTrainingDate } from '../../services/sessionSchedule';
import { processAssistantMessage, type AssistantProcessInput } from '../../services/aiAssistantService';
import { createTodaysActiveWorkout, generateSeedBiometrics, SAMPLE_DEMO_PROFILE, SEED_EXERCISES } from '../../services/seedData';

type AssertFn = (condition: boolean, message: string) => void;

const PLAN = `Written for 80 kg
Training days
Target: 2,400 kcal, P180 F70 C260
Meal 1: Oats 80 g, 3 eggs
Meal 2: Chicken breast or cod 180 g, White rice 65 g (C50), Olive oil 1 tbsp
Rest days
Target: 2,100 kcal, 180 g protein
Meal 1: 3 eggs, Spinach 100 g
Meal 2: Dragon fruit 120 g
hello there`;

const DAY = '2026-03-04'; // a Wednesday

export async function runNutritionSuite(assert: AssertFn) {
  console.log('\n[Suite 91: Nutrition]');

  // ---- Food list ----
  assert(COMMON_FOODS.every((f) => f.fdcId), 'Every common food names its USDA record');
  assert(new Set(COMMON_FOODS.map((f) => f.id)).size === COMMON_FOODS.length, 'Food ids are unique');
  for (const f of COMMON_FOODS) {
    const n = f.numbers;
    const worked = 4 * (n.proteinG ?? 0) + 4 * (n.carbsG ?? 0) + 9 * (n.fatG ?? 0);
    assert(Math.abs(worked - (n.kcal ?? 0)) <= Math.max(20, 0.35 * (n.kcal ?? 0)), `${f.name}: calories fit its macros (${n.kcal} and ${Math.round(worked)})`);
  }
  assert(findFoodNamed('lean beef', COMMON_FOODS)?.id === 'beef-mince' && findFoodNamed('Eggs', COMMON_FOODS)?.id === 'egg', 'Foods are found by the names people use');
  assert(findFoodNamed('eggplant', COMMON_FOODS) === undefined, 'A different food is never matched on part of a word');

  // ---- No plan, no targets ----
  const empty = emptyNutrition();
  const bare = buildFoodDay(empty, DAY, 'training');
  assert(bare.meals.map((m) => m.meal.name).join() === 'Breakfast,Lunch,Snack,Dinner' && !usesDayKinds(empty), 'Without a plan there are four plain meals and no training or rest days');
  assert(Object.values(bare.nutrients).every((n) => n.target === undefined && n.left === undefined), 'Without targets nothing is left or over');

  // ---- Targets only, one number is enough ----
  const proteinOnly = setTarget(empty, DAY, { proteinG: 150 });
  const chicken = COMMON_FOODS.find((f) => f.id === 'chicken-breast')!;
  const entry: FoodEntry = { id: 'e1', date: DAY, mealId: 'meal-lunch', mealName: 'Lunch', name: 'Chicken breast', amount: 180, unit: 'g', foodId: 'chicken-breast', kind: 'protein', numbers: numbersForAmount(chicken, 180) };
  const ate = addEntry(proteinOnly, entry);
  const day = buildFoodDay(ate, DAY, 'training');
  assert(day.nutrients.proteinG.total === 40.5 && day.nutrients.proteinG.left === 109 && day.nutrients.kcal.target === undefined, 'A protein target alone works: 180 g chicken is 40.5 g, 109 g left (150 less 41), calories stay a total');
  assert(day.meals.length === bare.meals.length, 'Targets change numbers, never the page');

  // ---- Unknown is never zero ----
  const mystery = addEntry(ate, { ...entry, id: 'e2', name: 'Soup', numbers: { kcal: 200 } });
  const t = totalNumbers(mystery.entries);
  assert(t.proteinG.unknown === 1 && t.proteinG.total === 40.5 && t.kcal.unknown === 0, 'A food without a protein figure is counted as unknown');
  assert(/1 food has numbers missing/.test(describeFoodDay(buildFoodDay(mystery, DAY, 'training'))), 'The coach says when a total is incomplete');

  // ---- Past days keep their target ----
  const later = setTarget(ate, '2026-03-10', { proteinG: 170 });
  assert(buildFoodDay(later, DAY, 'training').nutrients.proteinG.target === 150 && buildFoodDay(later, '2026-03-11', 'training').nutrients.proteinG.target === 170, 'A new target never changes an earlier day');
  assert(isTargetTooLow({ kcal: 1100 }) && !isTargetTooLow({ kcal: 1200 }) && !isTargetTooLow({ proteinG: 100 }), 'Under 1,200 calories is too low to save');

  // ---- Reading a plan ----
  assert(JSON.stringify(readNutrientWords('2,075 kcal, P200 F75 C150')) === JSON.stringify({ proteinG: 200, fatG: 75, carbsG: 150, kcal: 2075 }), 'Reads "2,075 kcal, P200 F75 C150"');
  assert(JSON.stringify(readNutrientWords('Protein: 180 g, 70g fat')) === JSON.stringify({ proteinG: 180, fatG: 70 }), 'Reads numbers written out in words');
  const plan = parseMealPlan(PLAN);
  assert(plan.writtenForKg === 80 && plan.every?.kcal === 2400 && plan.every?.carbsG === 260 && plan.rest?.kcal === 2100 && plan.rest?.proteinG === 180, 'Reads the weight and both targets');
  assert(plan.meals.map((m) => `${m.name}:${m.suggestions.length}`).join() === 'Meal 1:4,Meal 2:4', `Meals with the same name hold both kinds of day (${plan.meals.map((m) => `${m.name}:${m.suggestions.length}`).join()})`);
  const [oats, eggs] = plan.meals[0].suggestions;
  assert(oats.amount === 80 && oats.unit === 'g' && oats.foodId === 'oats' && eggs.amount === 3 && eggs.unit === 'item' && eggs.foodId === 'egg', 'Reads weighed and counted foods');
  const [choice, rice, oil] = plan.meals[1].suggestions;
  assert(choice.name === 'Chicken breast' && rice.numbers?.carbsG === 50 && rice.numbers?.kcal === 200 && rice.numbers?.proteinG === 0, 'Takes the first of two options, and a plan\'s own numbers as it counts them');
  assert(oil.unit === 'g' && oil.amount === 14, 'A tablespoon of oil becomes 14 g');
  assert(plan.unread.join() === 'hello there', `What can't be read is listed (${plan.unread.join()})`);
  const dragon = plan.meals[1].suggestions.find((s) => s.name === 'Dragon fruit');
  assert(Boolean(dragon) && !dragon!.foodId && !dragon!.numbers, 'A food nobody knows keeps its name and no invented numbers');
  const noDays = parseMealPlan('Breakfast: Oats 60 g\nDinner: Salmon 150 g');
  assert(noDays.meals.length === 2 && noDays.meals.every((m) => m.suggestions[0].days === 'every') && !noDays.every, 'A plan without days or targets is fine');
  assert(parseMealPlan('').meals.length === 0 && parseMealPlan('just some words\nand more').meals.length === 0, 'Text that is no plan gives no meals');

  // ---- Using it ----
  const planned = applyMealPlan(ate, plan, DAY);
  assert(usesDayKinds(planned) && planned.entries.length === 1, 'Using a plan keeps what was eaten');
  const trainingDay = buildFoodDay(planned, DAY, 'training');
  assert(trainingDay.meals.some((m) => m.meal.name === 'Lunch' && m.eaten.length === 1), 'Food in a meal the plan replaced still shows that day');
  const restDay = buildFoodDay(planned, DAY, 'rest');
  assert(trainingDay.nutrients.kcal.target === 2400 && restDay.nutrients.kcal.target === 2100 && restDay.meals[0].toAdd.map((s) => s.name).join() === 'Eggs,Spinach', 'Training and rest days have their own targets and foods');
  const added = eatSuggestions(planned, DAY, trainingDay.meals[0].meal, trainingDay.meals[0].toAdd);
  const after = buildFoodDay(added.data, DAY, 'training');
  assert(after.meals[0].eaten.length === 2 && after.meals[0].toAdd.length === 0 && added.addedIds.length === 2, 'One tap adds a meal as suggested');
  assert(removeEntries(added.data, added.addedIds).entries.length === planned.entries.length, 'Undo takes off exactly what was added');

  // ---- Training or rest ----
  const week = { days: ['Mon', 'Wed'] as any, trainedDates: new Set(['2026-03-05']), isTrainingDate };
  assert(dayKindFor(empty, DAY, week) === 'training' && dayKindFor(empty, '2026-03-06', week) === 'rest' && dayKindFor(empty, '2026-03-05', week) === 'training', 'The kind of day follows training days and finished workouts');
  assert(dayKindFor({ ...empty, dayKinds: { [DAY]: 'rest' } }, DAY, week) === 'rest', 'What the athlete marks wins');

  // ---- Swaps ----
  const swaps = foodSwaps({ ...rice, numbers: rice.numbers! }, planned);
  const sweet = swaps.find((s) => s.food.id === 'sweet-potato');
  assert(sweet?.amount === 250 && Math.round(sweet.numbers.carbsG ?? 0) === 50, `65 g rice swaps for 250 g sweet potato, the same 50 g of carbs (${sweet?.amount})`);
  assert(swaps.every((s) => s.food.kind === 'carbs' && s.food.id !== 'white-rice') && foodSwaps({ amount: 100, unit: 'g', numbers: {} }, planned).length === 0, 'Swaps stay the same kind of food, and an unknown food offers none');

  // ---- Another bodyweight ----
  const scaled = scaleToWeight(planned, 88, '2026-03-20')!;
  assert(scaled.targets[scaled.targets.length - 1].every.proteinG === 198 && scaled.targets[scaled.targets.length - 1].every.kcal === 2640 && scaled.meals[0].suggestions[0].amount === 90 && scaled.writtenForKg === 88, 'For 10% more bodyweight, targets and amounts rise 10%');
  assert(scaled.entries === planned.entries && buildFoodDay(scaled, DAY, 'training').nutrients.kcal.target === 2400, 'Scaling never changes what was eaten or an earlier day');
  assert(scaleToWeight(empty, 88, DAY) === undefined, 'Nothing to scale without the weight the numbers were written for');

  // ---- Words ----
  const said = describeFoodDay(after);
  assert(/left today/.test(said) && /Meal 2 is next: chicken breast \(180 g\)/.test(said), `The coach says what's left and what's next (${said})`);
  assert(runReadAloudQaGate(said).passed, `The coach's food answer reads well (${runReadAloudQaGate(said).violations.join('; ')})`);
  for (const q of ['how much protein do i have left', "what's my next meal", 'what have i eaten today', 'how many calories left']) assert(asksAboutFoodToday(q), `"${q}" is about today's food`);
  for (const q of ['what should i eat before training', 'how do i lose body fat', 'how much protein should i eat a day', 'what is my next workout']) assert(!asksAboutFoodToday(q), `"${q}" is not about today's food`);
  assert(searchFoods('chick', planned)[0]?.id === 'chicken-breast' && searchFoods('', planned)[0]?.id === 'chicken-breast', 'Search finds foods, and recent foods come first');

  const ask = (userMessage: string, foodToday?: string) =>
    processAssistantMessage({
      userMessage, foodToday, profile: { ...SAMPLE_DEMO_PROFILE }, activeWorkout: createTodaysActiveWorkout(), workouts: [], biometrics: generateSeedBiometrics(),
      exerciseCatalog: SEED_EXERCISES, bodyweightEmaKg: 80, readinessState: 'Normal',
    } as AssistantProcessInput).then((r) => r.message.text);
  assert((await ask('How much protein do I have left today?', said)).includes('left today'), 'The coach answers from today\'s food');
  assert(/don't track food/.test(await ask('How many calories should I eat?')), 'Without Nutrition the coach still says it doesn\'t track food');
  assert(/doctor|physio/i.test(await ask('I have chest pain, how much protein do I have left today?', said)), 'A warning symptom still gets the safety reply first');

  // ---- Only this phone, only this account ----
  assert(!canSeeNutrition(undefined, 'a') && canSeeNutrition({ unlocked: true }, undefined) && canSeeNutrition({ unlocked: true, accountId: 'a' }, 'a'), 'Nutrition shows only on an unlocked phone');
  assert(!canSeeNutrition({ unlocked: true, accountId: 'a' }, 'b') && !canSeeNutrition({ unlocked: true, accountId: 'a' }, undefined), 'Another account, or signing out, hides it');
  const testCodeHash = '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08'; // "test"
  assert((await isNutritionCode('test', testCodeHash)) && !(await isNutritionCode('test')) && !(await isNutritionCode('wrong', testCodeHash)), 'Only the right code unlocks it');
  assert(readNutritionLink('#nutrition=abc&plan=Meal%201%3A%20Oats%2080%20g')?.plan === 'Meal 1: Oats 80 g' && readNutritionLink('#id_token=x') === undefined, 'Reads the private link and leaves sign-in links alone');

  // ---- Saved, backed up, erased ----
  permanentlyEraseAllUserData();
  assert(!('nutrition' in JSON.parse(exportAllUserDataJSON())), 'A backup says nothing about Nutrition until it is used');
  const plainBackup = exportAllUserDataJSON();
  saveNutrition(added.data);
  saveNutritionUnlock({ unlocked: true, accountId: 'a' });
  const backup = exportAllUserDataJSON();
  assert(!backup.includes('unlocked'), 'The unlock never leaves the phone');
  importUserDataJSON(plainBackup);
  assert(loadNutrition().entries.length === added.data.entries.length, 'Restoring a backup without Nutrition leaves it alone');
  saveNutrition(emptyNutrition());
  importUserDataJSON(backup);
  assert(JSON.stringify(loadNutrition()) === JSON.stringify(cleanNutrition(added.data)), 'Nutrition survives a backup and restore');
  const broken = cleanNutrition({ meals: [{ id: 'm', name: 'Lunch' }, 5], entries: [{ id: 'x' }, { ...entry, numbers: { kcal: -5, proteinG: 'x' } }], targets: [{ from: 'soon' }] } as unknown) as NutritionData;
  assert(broken.meals.length === 1 && broken.entries.length === 1 && broken.entries[0].numbers.kcal === undefined && broken.targets.length === 0, 'Damaged data loses only what is damaged');
  permanentlyEraseAllUserData();
  assert(loadNutrition().entries.length === 0 && loadNutritionUnlock() === undefined && localStorage.getItem(NUTRITION_PHONE_KEY) === null, 'Deleting all data deletes Nutrition and its unlock');
}
