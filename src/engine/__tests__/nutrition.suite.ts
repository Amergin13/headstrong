/**
 * Suite 91. Nutrition: one page with or without a plan or targets, numbers that are never invented, and a feature
 * nobody sees without the private link. The plan here is made up for the tests.
 */
import { COMMON_FOODS } from '../foodList';
import {
  addEntry, applyMealPlan, asksAboutFoodToday, buildFoodDay, cleanNutrition, describeFoodDay, macroShares, recentFoods, summarizeMeal, uneatSuggestions, eatSuggestions, emptyNutrition, findFoodNamed,
  foodSwaps, isTargetTooLow, numbersForAmount, parseMealPlan, readNutrientWords, removeEntries, fitMeals, followGoal, mealsGap, planTargetIsChoice, searchFoods, setTarget, totalNumbers, usesDayKinds,
  type FoodEntry, type NutritionData,
} from '../nutrition';
import { activityFromSteps, describeEnergyTarget, proteinTargetG, restingKcal, workOutTarget, type EnergyTarget, type TargetBasis } from '../energyTargets';
import { GOAL_RATE } from '../../services/progressSeries';
import { runReadAloudQaGate } from '../contentStrategy';
import { canSeeNutrition, isNutritionCode, loadNutritionUnlock, NUTRITION_PHONE_KEY, readNutritionLink, saveNutritionUnlock } from '../../services/nutritionAccess';
import { exportAllUserDataJSON, importUserDataJSON, loadNutrition, permanentlyEraseAllUserData, saveNutrition } from '../../services/storage';
import { isWorkoutTrainingDay, workoutWeekFor, type StripDay } from '../../services/sessionSchedule';
import type { UserProfile } from '../types';
import { localDateString } from '../../utils/date';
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
  assert(plan.every?.kcal === 2400 && plan.every?.carbsG === 260 && plan.rest?.kcal === 2100 && plan.rest?.proteinG === 180, 'Reads both targets, and the weight it was written for is not a food or a mystery');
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
  const planned = applyMealPlan(ate, plan, DAY, true);
  assert(usesDayKinds(planned) && planned.entries.length === 1, 'Using a plan keeps what was eaten');
  const trainingDay = buildFoodDay(planned, DAY, 'training');
  assert(trainingDay.meals.some((m) => m.meal.name === 'Lunch' && m.eaten.length === 1), 'Food in a meal the plan replaced still shows that day');
  const restDay = buildFoodDay(planned, DAY, 'rest');
  assert(trainingDay.nutrients.kcal.target === 2400 && restDay.nutrients.kcal.target === 2100 && restDay.meals[0].toAdd.map((s) => s.name).join() === 'Eggs,Spinach', 'Training and rest days have their own targets and foods');
  const added = eatSuggestions(planned, DAY, trainingDay.meals[0].meal, trainingDay.meals[0].toAdd);
  const after = buildFoodDay(added.data, DAY, 'training');
  assert(after.meals[0].eaten.length === 2 && after.meals[0].toAdd.length === 0 && added.addedIds.length === 2, 'One tap adds a meal as suggested');
  assert(removeEntries(added.data, added.addedIds).entries.length === planned.entries.length, 'Undo takes off exactly what was added');

  // ---- Training or rest is Workout's to say ----
  const week = workoutWeekFor({ profile: { ...SAMPLE_DEMO_PROFILE, habitAnchor: { ...SAMPLE_DEMO_PROFILE.habitAnchor, preferredDays: ['Mon', 'Wed', 'Fri'] }, weekDayChanges: undefined } as UserProfile, workouts: [], activeWorkout: createTodaysActiveWorkout(), plan: undefined, exerciseCatalog: SEED_EXERCISES });
  const ahead = week.filter((d) => !d.isToday && d.date > localDateString());
  assert(week.length === 7 && ahead.every((d) => isWorkoutTrainingDay(d) === ['Mon', 'Wed', 'Fri'].includes(d.label)), "Days ahead are training days exactly where Workout's week puts them");
  const idle: StripDay = { date: DAY, label: 'Mon', isToday: true, status: 'rest' };
  const started = createTodaysActiveWorkout();
  started.exercises[0].sets[0].completed = true;
  assert(!isWorkoutTrainingDay(idle, createTodaysActiveWorkout()) && isWorkoutTrainingDay(idle, started), 'A rest day becomes a training day once a set is logged on it');
  assert(isWorkoutTrainingDay({ ...idle, isToday: false, missed: true }) && !isWorkoutTrainingDay({ ...idle, isToday: false }, started), 'A training day that passed without a workout keeps its numbers; a past rest day stays one');
  assert(!('dayKinds' in (cleanNutrition({ ...empty, dayKinds: { [DAY]: 'rest' } }) as object)), 'Nutrition keeps no training or rest days of its own, and drops any saved before');

  // ---- One meal, and the macros ----
  const planMeal = trainingDay.meals[0];
  const asPlanned = summarizeMeal(planMeal, planned);
  assert(asPlanned.isPlanned && !asPlanned.isDone && asPlanned.items.length === planMeal.toAdd.length && (asPlanned.numbers.kcal ?? 0) > 0, "A planned meal shows its foods and what they come to before it's eaten");
  const checkedDay = addEntry(eatSuggestions(planned, DAY, planMeal.meal, planMeal.toAdd).data, { ...entry, id: 'extra', mealId: planMeal.meal.id, mealName: planMeal.meal.name });
  const checkedMeal = buildFoodDay(checkedDay, DAY, 'training').meals[0];
  assert(summarizeMeal(checkedMeal, checkedDay).isDone && uneatSuggestions(checkedDay, checkedMeal).entries.filter((e) => e.mealId === planMeal.meal.id).map((e) => e.id).join() === 'extra', 'Unchecking a meal takes off its planned foods only');
  const dragonMeal = summarizeMeal(restDay.meals[1], planned);
  assert(dragonMeal.missing.join() === 'Dragon fruit', `A meal names the food whose numbers are missing (${dragonMeal.missing.join()})`);
  const bareMeal = summarizeMeal(bare.meals[0], empty);
  assert(!bareMeal.isPlanned && bareMeal.items.length === 0 && bareMeal.numbers.kcal === undefined, 'A meal with nothing in it has no numbers, not zeros');
  const shares = macroShares({ proteinG: 100, carbsG: 100, fatG: 100 / 9 });
  assert(shares.proteinG + shares.carbsG + shares.fatG === 100 && shares.fatG === 11, `Shares of calories always add up to 100 (${Object.values(shares).join()})`);
  assert(Object.values(macroShares({})).join() === '0,0,0', 'Nothing eaten is 0% of each');
  const eatenTwice = addEntry(addEntry(ate, { ...entry, id: 'e3', name: 'Soup', foodId: undefined }), { ...entry, id: 'e4', amount: 120, numbers: numbersForAmount(chicken, 120) });
  assert(recentFoods(eatenTwice).map((f) => `${f.name} ${f.amount}`).join() === 'Chicken breast 120,Soup 180', 'Recent foods are newest first, once each, in the amount last eaten');
  assert(cleanNutrition({ ...empty, macroView: 'share' })?.macroView === 'share' && !('macroView' in (cleanNutrition({ ...empty, macroView: 'pie' }) as object)), 'The macro view is remembered, and an unknown one is dropped');

  // ---- Swaps ----
  const swaps = foodSwaps({ ...rice, numbers: rice.numbers! }, planned);
  const sweet = swaps.find((s) => s.food.id === 'sweet-potato');
  assert(sweet?.amount === 250 && Math.round(sweet.numbers.carbsG ?? 0) === 50, `65 g rice swaps for 250 g sweet potato, the same 50 g of carbs (${sweet?.amount})`);
  assert(swaps.every((s) => s.food.kind === 'carbs' && s.food.id !== 'white-rice') && foodSwaps({ amount: 100, unit: 'g', numbers: {} }, planned).length === 0, 'Swaps stay the same kind of food, and an unknown food offers none');

  // ---- Targets from weight and goal ----
  // The regression gives its own study group's average (ten Haaf and Weijs, 2014, Table 2: 1,837 kcal for 53 men and 37 women).
  const group = { weightKg: 70.3, heightCm: 178, age: 23.2 };
  const average = (53 * restingKcal({ ...group, sex: 'male' }) + 37 * restingKcal({ ...group, sex: 'female' })) / 90;
  assert(Math.abs(average - 1837) < 5, `Resting calories match the study they come from (${Math.round(average)})`);
  const lean: TargetBasis = { goal: 'Cut / Recomp', weightKg: 80, heightCm: 180, age: 35, sex: 'male', workoutsPerWeek: 4, level: 'intermediate', activity: 'sitting' };
  const cut = workOutTarget(lean) as EnergyTarget;
  const build = workOutTarget({ ...lean, goal: 'Lean Bulk' }) as EnergyTarget;
  const stay = workOutTarget({ ...lean, goal: 'Maingain' }) as EnergyTarget;
  assert(cut.burnKcal === build.burnKcal && cut.changeKcal === -500 && stay.changeKcal === 0 && build.changeKcal > 250 && build.changeKcal < 400, `Losing is 500 under, staying matches, building is a little over (${cut.changeKcal}, ${stay.changeKcal}, ${build.changeKcal})`);
  for (const goal of ['Cut / Recomp', 'Lean Bulk', 'Maingain'] as const) {
    for (const weightKg of [55, 70, 90, 120]) {
      for (const level of ['new', 'intermediate', 'experienced'] as const) {
        const t = workOutTarget({ ...lean, heightCm: 165, goal, weightKg, level }) as EnergyTarget;
        const pct = (t.perWeekKg / weightKg) * 100;
        assert(pct >= GOAL_RATE[goal].min - 0.02 && pct <= GOAL_RATE[goal].max + 0.02, `${goal} at ${weightKg} kg, ${level}: the target's pace is the goal's own (${pct.toFixed(2)}% a week)`);
        const n = t.numbers;
        assert(Math.abs(n.proteinG * 4 + n.carbsG * 4 + n.fatG * 9 - n.kcal) <= 8, `${goal} at ${weightKg} kg: the grams add up to the calories`);
      }
    }
  }
  assert(cut.numbers.proteinG === 176 && proteinTargetG('Lean Bulk', 80) === 160 && proteinTargetG('Cut / Recomp', 140, 175) === 202, 'Protein follows bodyweight, up to a limit for height');
  assert((workOutTarget({ ...lean, activity: 'physical' }) as EnergyTarget).burnKcal > cut.burnKcal + 500, 'A physical day burns more');
  assert(workOutTarget({ ...lean, age: 17 }) === 'under_18' && workOutTarget({ ...lean, weightKg: 58 }) === 'underweight' && typeof workOutTarget({ ...lean, goal: 'Lean Bulk', weightKg: 58 }) !== 'string', 'No target under 18, or to lose weight that is already low');
  const small = workOutTarget({ ...lean, sex: 'female', weightKg: 45, heightCm: 150, age: 60, workoutsPerWeek: 2 });
  assert(typeof small === 'string' || small.numbers.kcal >= 1200, 'Never a target under 1,200 calories');
  assert(typeof small === 'string' || small.numbers.kcal >= small.restingKcal, 'Never a target under resting calories');
  const stepDays = (steps: number) => Array.from({ length: 8 }, (_, i) => ({ date: new Date(Date.now() - (i + 1) * 86400000).toISOString().slice(0, 10), bodyweightKg: 0, hrvRmssd: 0, restingHr: 0, sleepHours: 0, steps, activeZoneMinutes: 0 }));
  assert(activityFromSteps(stepDays(9000)) === 'feet' && activityFromSteps(stepDays(4000)) === 'sitting' && activityFromSteps([]) === 'sitting', 'Logged steps give the first guess at the day');

  // ---- The target follows the athlete ----
  const followed = followGoal(empty, lean, DAY);
  assert(followed.targets[0].every.kcal === cut.numbers.kcal && Boolean(followed.targets[0].basis), 'With weight, height, age and sex the target sets itself');
  assert(followGoal(followed, { ...lean, weightKg: 80.6 }, '2026-03-10') === followed, 'Under 1 kg of change is water: the target stays');
  const lighter = followGoal(followed, { ...lean, weightKg: 78.5 }, '2026-03-10');
  assert(lighter.targets.length === 2 && (lighter.targets[1].every.kcal as number) < cut.numbers.kcal && buildFoodDay(lighter, DAY, 'training').nutrients.kcal.target === cut.numbers.kcal, 'A new weight gives a new target from that day, and earlier days keep theirs');
  assert(followGoal(followed, { ...lean, goal: 'Lean Bulk' }, DAY).targets[0].every.kcal === build.numbers.kcal, 'A new goal gives a new target');
  assert(followGoal(proteinOnly, lean, DAY) === proteinOnly, "The athlete's own numbers are never replaced");
  const { heightCm: _height, ...noHeight } = lean;
  assert(followGoal(empty, noHeight, DAY) === empty && followGoal(empty, { ...lean, age: 16 }, DAY) === empty, 'Nothing is guessed for a missing detail');

  // ---- The plan brings the foods, the target the amounts ----
  const whole = parseMealPlan(`Target: 1,900 kcal, 200 g protein
Meal 1: Whey isolate 45 g (P40), Oats 80 g (F5 C50)
Meal 2: Chicken breast 180 g (P40), White rice 65 g (C50), Broccoli 150 g, Olive oil 1 tbsp (F15)
Meal 3: Lean beef 200 g (P40 F20), White rice 65 g (C50), Almond butter 20 g (F10)`);
  assert(planTargetIsChoice(followed, whole) && !planTargetIsChoice(empty, whole), "A plan's target is a choice only when there is one already");
  const onGoal = applyMealPlan(followed, whole, DAY);
  const sums = totalNumbers(onGoal.meals.flatMap((m) => m.suggestions).map((s) => ({ numbers: s.numbers ?? {} })));
  assert(onGoal.targets === followed.targets, "The plan's own target doesn't replace the one from weight and goal");
  assert(Math.abs(sums.proteinG.total - cut.numbers.proteinG) < 8 && Math.abs(sums.kcal.total - cut.numbers.kcal) < cut.numbers.kcal * 0.05, `The plan's foods are fitted to it (${sums.proteinG.total} g protein, ${sums.kcal.total} of ${cut.numbers.kcal} kcal)`);
  const names = (d: NutritionData) => d.meals.flatMap((m) => m.suggestions.map((s) => s.name)).join();
  assert(names(onGoal) === whole.meals.flatMap((m) => m.suggestions.map((s) => s.name)).join() && onGoal.meals[1].suggestions[2].amount === 150, 'The same foods, with the vegetables as the plan wrote them');
  const theirs = applyMealPlan(followed, whole, DAY, true);
  assert(theirs.targets[0].every.kcal === 1900 && !theirs.targets[0].basis && theirs.meals === whole.meals, "The plan's target and amounts as written, when the athlete asks");
  assert(applyMealPlan(empty, whole, DAY).targets[0].every.kcal === 1900, "With no target yet, the plan's is used");
  assert(mealsGap(onGoal, 'training') === undefined, 'Nothing to fit once it fits');
  const big = followGoal(empty, { ...lean, goal: 'Lean Bulk', weightKg: 95, activity: 'physical' }, DAY);
  assert(applyMealPlan(big, whole, DAY).meals.flatMap((m) => m.suggestions).every((s) => s.foodId !== 'oats' || s.amount <= 150), 'No portion grows past two and a half usual ones');
  const bulking = followGoal(onGoal, { ...lean, goal: 'Lean Bulk' }, '2026-03-12');
  const gap = mealsGap(bulking, 'training');
  assert(Boolean(gap) && bulking.meals === onGoal.meals && (mealsGap({ ...bulking, meals: gap!.fitted! }, 'training')?.kcal ?? Infinity) > gap!.kcal + 50, 'After a new goal the amounts are offered, not changed');
  const dinnerOnly = parseMealPlan('Dinner: Salmon 150 g, White rice 65 g');
  assert(fitMeals(followed, dinnerOnly.meals, followed.targets[0]) === dinnerOnly.meals, 'One meal is never stretched into a whole day');

  // ---- Words ----
  const said = describeFoodDay(after);
  assert(/left today/.test(said) && /Meal 2 is next: chicken breast \(180 g\)/.test(said), `The coach says what's left and what's next (${said})`);
  assert(runReadAloudQaGate(said).passed, `The coach's food answer reads well (${runReadAloudQaGate(said).violations.join('; ')})`);
  for (const q of ['how much protein do i have left', "what's my next meal", 'what have i eaten today', 'how many calories left']) assert(asksAboutFoodToday(q), `"${q}" is about today's food`);
  for (const q of ['what should i eat before training', 'how do i lose body fat', 'how much protein should i eat a day', 'what is my next workout']) assert(!asksAboutFoodToday(q), `"${q}" is not about today's food`);
  assert(searchFoods('chick', planned)[0]?.id === 'chicken-breast' && searchFoods('', planned)[0]?.id === 'chicken-breast', 'Search finds foods, and recent foods come first');

  const ask = (userMessage: string, foodToday?: string, foodTarget?: string) =>
    processAssistantMessage({
      userMessage, foodToday, foodTarget, profile: { ...SAMPLE_DEMO_PROFILE }, activeWorkout: createTodaysActiveWorkout(), workouts: [], biometrics: generateSeedBiometrics(),
      exerciseCatalog: SEED_EXERCISES, bodyweightEmaKg: 80, readinessState: 'Normal',
    } as AssistantProcessInput).then((r) => r.message.text);
  assert((await ask('How much protein do I have left today?', said)).includes('left today'), 'The coach answers from today\'s food');
  const inKg = (kg: number) => `${Math.round(kg * 10) / 10} kg`;
  const targetSaid = describeEnergyTarget(lean, cut, inKg);
  assert(runReadAloudQaGate(targetSaid).passed && /500 less than you burn, for Get Lean at 80 kg/.test(targetSaid), `The coach's calorie target reads well (${targetSaid}) ${runReadAloudQaGate(targetSaid).violations.join('; ')}`);
  assert((await ask('How many calories should I eat?', said, targetSaid)) === targetSaid, 'The coach gives the target Nutrition shows');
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
  assert(cleanNutrition(followed)?.targets[0].basis?.weightKg === 80 && cleanNutrition({ ...followed, targets: [{ ...followed.targets[0], basis: { weightKg: 'x' } }] })?.targets[0].basis === undefined, 'What a target was worked out from is saved, and damage to it is dropped');
  permanentlyEraseAllUserData();
  assert(loadNutrition().entries.length === 0 && loadNutritionUnlock() === undefined && localStorage.getItem(NUTRITION_PHONE_KEY) === null, 'Deleting all data deletes Nutrition and its unlock');
}
