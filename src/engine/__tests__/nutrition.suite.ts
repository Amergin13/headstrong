/**
 * Suite 91. Nutrition: one page with or without a plan or targets, numbers that are never invented, and a feature
 * nobody sees without the private link. The plan here is made up for the tests.
 */
import { buildCoachOpening } from '../../services/coachContext';
import { COMMON_FOODS } from '../foodList';
import {
  addEntry, applyMealPlan, asksAboutFoodToday, buildFoodDay, cleanNutrition, describeFoodDay, macroShares, recentFoods, summarizeMeal, uneatSuggestions, eatSuggestions, emptyNutrition, findFoodNamed,
  foodSwaps, numbersForAmount, parseMealPlan, readNutrientWords, removeEntries, fitMeals, followGoal, mealsGap, carryChange, numbersForMeasure, searchFoods, setTarget, totalNumbers, usesDayKinds,
  type FoodEntry, type NutritionData,
} from '../nutrition';
import { answerFoodQuestion, applyFoodRequest, describeUnreadFood, readFoodRequest, type FoodRequestContext } from '../foodRequests';
import { foodFromProduct, isCompleteFood, readBarcodeNumber, readLabelFood } from '../productFood';
import { decodeBarcodeLine, lookUpBarcode, shareScannedFood } from '../../services/foodBarcode';
import { activityFromSteps, describeEnergyTarget, proteinTargetG, restingKcal, workOutTarget, type EnergyTarget, type TargetBasis } from '../energyTargets';
import { GOAL_RATE } from '../../services/progressSeries';
import { runReadAloudQaGate } from '../contentStrategy';
import { canSeeNutrition, isNutritionCode, loadNutritionUnlock, NUTRITION_PHONE_KEY, readNutritionLink, saveNutritionUnlock } from '../../services/nutritionAccess';
import { exportAllUserDataJSON, importUserDataJSON, loadNutrition, permanentlyEraseAllUserData, saveNutrition } from '../../services/storage';
import { firstWorkoutWeekChanges, isWorkoutTrainingDay, weekChangesFor, workoutWeekFor, type StripDay } from '../../services/sessionSchedule';
import { generatePlanWorkout } from '../muscleBuildingProgram';
import { resolveActivePlan } from '../trainingPlans';
import type { UserProfile } from '../types';
import { localDateString } from '../../utils/date';
import { processAssistantMessage, type AssistantProcessInput } from '../../services/aiAssistantService';
import { createTodaysActiveWorkout, generateSeedBiometrics, NEW_USER_PROFILE, SAMPLE_DEMO_PROFILE, SEED_EXERCISES } from '../../services/seedData';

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
  const planned = setTarget(applyMealPlan({ ...ate, targets: [] }, plan), DAY, plan.every!, plan.rest);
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
  // Sign up on each weekday with Mon, Wed and Fri chosen: today holds workout 1 on every tab, the days chosen stay as
  // they are, nothing is logged, and next week is back to the usual days.
  const signUp = { ...NEW_USER_PROFILE, programType: 'starter_6wk', habitAnchor: { preferredDays: ['Mon', 'Wed', 'Fri'] } } as UserProfile;
  const signUpPlan = resolveActivePlan(signUp);
  const firstWorkout = generatePlanWorkout(signUpPlan, 1);
  for (let i = 0; i < 7; i++) {
    const now = new Date(2026, 11, 14 + i, 9, 0).getTime();
    const todayStr = localDateString(new Date(now));
    const joined = { ...signUp, weekDayChanges: firstWorkoutWeekChanges(signUp, [], todayStr) };
    const strip = workoutWeekFor({ profile: joined, workouts: [], activeWorkout: { ...firstWorkout, date: todayStr }, plan: signUpPlan, exerciseCatalog: SEED_EXERCISES, now });
    const today = strip.find((d) => d.isToday)!;
    const chosen = ['Mon', 'Wed', 'Fri'].includes(today.label);
    assert(today.status === 'planned' && today.plannedSession?.programWorkoutNumber === 1 && isWorkoutTrainingDay(today), `Signing up on a ${today.label} opens on workout 1 on Workout, Nutrition and the coach`);
    assert(strip.filter((d) => !d.isToday && d.status === 'planned').every((d) => ['Mon', 'Wed', 'Fri'].includes(d.label)) && strip.every((d) => d.status !== 'trained' && !d.missed), `After a ${today.label} sign-up every other workout is on a day they chose, and nothing is logged or missed`);
    assert(joined.habitAnchor!.preferredDays!.join() === 'Mon,Wed,Fri' && (joined.weekDayChanges?.added ?? []).join() === (chosen ? '' : today.label), `A ${today.label} sign-up keeps the days chosen; today joins this week only when it isn't one of them`);
    assert(weekChangesFor(joined.weekDayChanges, localDateString(new Date(2026, 11, 21 + i))) === undefined, `The week after a ${today.label} sign-up is back to the usual days`);
    // Not today: logging a rest day moves the same workout to the next training day.
    const rested = workoutWeekFor({ profile: joined, workouts: [], activeWorkout: { ...firstWorkout, date: localDateString(new Date(2026, 11, 15 + i)) }, plan: signUpPlan, exerciseCatalog: SEED_EXERCISES, now });
    assert(!isWorkoutTrainingDay(rested.find((d) => d.isToday)!) && rested.find((d) => d.status === 'planned')?.plannedSession?.programWorkoutNumber === 1, `Logging a rest day on a ${today.label} sign-up keeps workout 1 next`);
  }
  const thursday = '2026-12-17';
  assert(firstWorkoutWeekChanges({ habitAnchor: { preferredDays: [] } }, [], thursday) === undefined, '"It varies" has no days to add to');
  assert(firstWorkoutWeekChanges(signUp, [{ ...firstWorkout, completed: true, date: thursday, completedAt: new Date(2026, 11, 17, 8).toISOString() }], thursday) === undefined, 'An imported log with a workout today adds nothing');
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
  assert(activityFromSteps(stepDays(9000)) === 'feet' && activityFromSteps(stepDays(4000)) === 'sitting' && activityFromSteps([]) === 'sitting', 'Logged steps say how active the day is');
  assert(activityFromSteps(stepDays(13000)) === 'physical' && activityFromSteps(stepDays(7000)) === 'sitting' && activityFromSteps(stepDays(7000), 'feet') === 'feet' && activityFromSteps(stepDays(6000), 'feet') === 'sitting', 'A few hundred steps either way never move the target back and forth');

  // ---- The target follows the athlete ----
  const followed = followGoal(empty, lean, DAY);
  assert(followed.targets[0].every.kcal === cut.numbers.kcal && Boolean(followed.targets[0].basis), 'With weight, height, age and sex the target sets itself');
  assert(followGoal(followed, { ...lean, weightKg: 80.6 }, '2026-03-10') === followed, 'Under 1 kg of change is water: the target stays');
  const lighter = followGoal(followed, { ...lean, weightKg: 78.5 }, '2026-03-10');
  assert(lighter.targets.length === 2 && (lighter.targets[1].every.kcal as number) < cut.numbers.kcal && buildFoodDay(lighter, DAY, 'training').nutrients.kcal.target === cut.numbers.kcal, 'A new weight gives a new target from that day, and earlier days keep theirs');
  assert(followGoal(followed, { ...lean, goal: 'Lean Bulk' }, DAY).targets[0].every.kcal === build.numbers.kcal, 'A new goal gives a new target');
  assert(followGoal(proteinOnly, lean, DAY).targets.slice(-1)[0].every.kcal === cut.numbers.kcal, 'Numbers typed before targets came only from the science are replaced by it');
  const referred = followGoal(followed, { ...lean, referred: true }, DAY);
  assert(followGoal(empty, { ...lean, referred: true }, DAY) === empty && Object.keys(referred.targets[0].every).length === 0 && workOutTarget({ ...lean, referred: true }) === 'referred', 'With an eating disorder or condition saved there are no figures, and the ones worked out before go');
  assert(followGoal(referred, lean, DAY).targets[0].every.kcal === cut.numbers.kcal && Object.keys(followGoal(proteinOnly, { ...lean, referred: true }, DAY).targets.slice(-1)[0].every).length === 0, 'The target returns if that is removed, and numbers typed before go too');
  const { heightCm: _height, ...noHeight } = lean;
  assert(followGoal(empty, noHeight, DAY) === empty && followGoal(empty, { ...lean, age: 16 }, DAY) === empty, 'Nothing is guessed for a missing detail');

  // ---- The plan brings the foods, the target the amounts ----
  const whole = parseMealPlan(`Target: 1,900 kcal, 200 g protein
Meal 1: Whey isolate 45 g (P40), Oats 80 g (F5 C50)
Meal 2: Chicken breast 180 g (P40), White rice 65 g (C50), Broccoli 150 g, Olive oil 1 tbsp (F15)
Meal 3: Lean beef 200 g (P40 F20), White rice 65 g (C50), Almond butter 20 g (F10)`);
  const onGoal = applyMealPlan(followed, whole);
  const sums = totalNumbers(onGoal.meals.flatMap((m) => m.suggestions).map((s) => ({ numbers: s.numbers ?? {} })));
  assert(onGoal.targets === followed.targets, "The plan's own target doesn't replace the one from weight and goal");
  assert(Math.abs(sums.proteinG.total - cut.numbers.proteinG) < 8 && Math.abs(sums.kcal.total - cut.numbers.kcal) < cut.numbers.kcal * 0.05, `The plan's foods are fitted to it (${sums.proteinG.total} g protein, ${sums.kcal.total} of ${cut.numbers.kcal} kcal)`);
  const names = (d: NutritionData) => d.meals.flatMap((m) => m.suggestions.map((s) => s.name)).join();
  assert(names(onGoal) === whole.meals.flatMap((m) => m.suggestions.map((s) => s.name)).join() && onGoal.meals[1].suggestions[2].amount === 150, 'The same foods, with the vegetables as the plan wrote them');
  const untargeted = applyMealPlan(empty, whole);
  assert(untargeted.targets.length === 0 && untargeted.meals === whole.meals, "With no target yet the plan's amounts stay as written, and its target is never used");
  assert(mealsGap(onGoal, 'training') === undefined, 'Nothing to fit once it fits');
  const big = followGoal(empty, { ...lean, goal: 'Lean Bulk', weightKg: 95, activity: 'physical' }, DAY);
  assert(applyMealPlan(big, whole).meals.flatMap((m) => m.suggestions).every((s) => s.foodId !== 'oats' || s.amount <= 150), 'No portion grows past two and a half usual ones');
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
  const cautious = (value: string) =>
    processAssistantMessage({
      userMessage: 'How many calories should I eat?', foodToday: said, foodTarget: targetSaid, activeWorkout: createTodaysActiveWorkout(), workouts: [], biometrics: generateSeedBiometrics(),
      profile: { ...SAMPLE_DEMO_PROFILE, athleteMemories: [{ id: 'm1', category: 'injury', value, createdAt: '2026-03-01' }] }, exerciseCatalog: SEED_EXERCISES, bodyweightEmaKg: 80, readinessState: 'Normal',
    } as unknown as AssistantProcessInput).then((r) => r.message.text);
  for (const value of ['I had an eating disorder', 'I have kidney disease']) assert(!/\d{3}/.test(await cautious(value)) && /dietitian/.test(await cautious(value)), `With "${value}" saved, the coach gives no calorie target from Nutrition either`);
  assert(/don't track food/.test(await ask('How many calories should I eat?')), 'Without Nutrition the coach still says it doesn\'t track food');
  assert(/doctor|physio/i.test(await ask('I have chest pain, how much protein do I have left today?', said)), 'A warning symptom still gets the safety reply first');

  // ---- Food said in a sentence ----
  const ctx: FoodRequestContext = { data: empty, hour: 9 };
  const cappuccino = readFoodRequest('I have a cappuccino with 300ml of whole milk every morning', ctx)!;
  const [cup] = cappuccino.foods;
  assert(cappuccino.days === 'every' && cappuccino.mealId === 'meal-breakfast' && cup.amount === 300 && !cup.assumed && Math.round(cup.numbers.kcal!) === 191 && Math.round(cup.numbers.proteinG!) === 10, `A cappuccino is its milk and its espresso (${JSON.stringify(cup)})`);
  const daily = applyFoodRequest(empty, cappuccino, DAY).data;
  const breakfastOn = (d: NutritionData, date: string) => buildFoodDay(d, date, 'rest').meals[0];
  assert(daily.entries.length === 0 && [DAY, '2026-04-02'].every((d) => breakfastOn(daily, d).toAdd.length === 1), 'It waits in Breakfast every day, and is not counted before it is had');
  assert(applyFoodRequest(daily, cappuccino, DAY).data.meals[0].suggestions.length === 1, 'Said twice, it is still one cappuccino');
  const had = applyFoodRequest(daily, readFoodRequest('I had my cappuccino', { data: daily, hour: 20 })!, DAY, breakfastOn(daily, DAY).toAdd).data;
  assert(had.entries.length === 1 && had.entries[0].mealId === 'meal-breakfast' && had.entries[0].amount === 300 && breakfastOn(had, DAY).toAdd.length === 0, 'Having it marks that one eaten, as it was set up, whatever the hour');
  assert(applyFoodRequest(had, readFoodRequest('Stop the cappuccino', { data: had, hour: 9 })!, DAY).data.entries.length === 1, 'Stopping it keeps what was logged');
  const saidIn = (m: string, onNutrition = false, hour = 13) => {
    const r = readFoodRequest(m, { data: empty, hour, onNutrition });
    return r ? `${r.mealId}${r.days ? `/${r.days}` : ''}${r.yesterday ? '/yesterday' : ''}: ${r.foods.map((f) => `${f.foodId ?? f.name} ${f.amount}${f.unit}`).join(', ')}${r.unknown.length ? ` ?${r.unknown.join()}` : ''}` : 'nothing';
  };
  for (const [m, want] of [
    ['I had 2 eggs and 2 slices of toast for breakfast', 'meal-breakfast: egg 2item, wholewheat-bread 80g'],
    ['I had 150g grilled chicken and 60g rice for lunch', 'meal-lunch: chicken-breast 150g, white-rice 60g'],
    ['Add 30g whey protein to my snack every training day', 'meal-snack/training: whey 30g'],
    ['I had a protein bar, 210 kcal, 20g protein, 22g carbs, 7g fat', 'meal-lunch: Protein bar 1item'],
    ['I had an oat latte', 'meal-lunch:  ?oat milk'],
    ['I had eggs last night', 'meal-dinner/yesterday: egg 2item'],
    ['I had 2 eggs and went to bed', 'meal-lunch: egg 2item'],
  ]) assert(saidIn(m) === want, `Reads "${m}" (${saidIn(m)})`);
  for (const m of ['Can I have a cappuccino every morning?', 'I want to eat more chicken', "I don't eat eggs", 'I have a nut allergy', 'I have eggs in the fridge', 'I have eggs', 'I ate 3 hours ago', 'I had pizza on Friday', 'Add 2 sets', 'I have dumbbells at home', 'I had a bad night', 'I have a wedding next week', 'Remove bench press', 'log 82 kg', 'I had 3 reps left']) {
    assert(saidIn(m) === 'nothing' && (/wedding|bad night/.test(m) || saidIn(m, true) === 'nothing'), `"${m}" logs nothing (${saidIn(m, true)})`);
  }
  assert(saidIn('2 eggs and toast', true) !== 'nothing' && saidIn('2 eggs and toast') === 'nothing', 'On Nutrition a food on its own is one to log');
  const milk = COMMON_FOODS.find((f) => f.id === 'whole-milk')!;
  assert(Math.round(numbersForMeasure(milk, 300, 'ml')!.kcal!) > Math.round(numbersForAmount(milk, 300).kcal!) && numbersForMeasure(chicken, 100, 'ml') === undefined, 'Millilitres are weighed, and only for foods that pour');

  // ---- Instead of a planned meal ----
  const fiveMeals = applyMealPlan(empty, parseMealPlan('Meal 1: Oats 80 g\nMeal 2: Chicken breast 180 g, White rice 60 g\nMeal 3: Cod 200 g\nMeal 4: Eggs 3\nMeal 5: Salmon 150 g'));
  const onPlan = (m: string, data = fiveMeals) => readFoodRequest(m, { data, hour: 14, onNutrition: true });
  const replaceSaid = (m: string, data = fiveMeals) => {
    const r = onPlan(m, data);
    return r ? `${r.action} ${r.replaces?.mealIds.join('+').replace(/meal-meal/g, 'meal') ?? '-'}${r.replaces?.food ? `(${r.replaces.food})` : ''}${r.days ? `/${r.days}` : ''}${r.yesterday ? '/yesterday' : ''}: ${r.foods.map((f) => `${f.name} ${['kcal', 'proteinG', 'carbsG', 'fatG'].map((k) => Math.round(f.numbers[k as 'kcal'] ?? -1)).join('/')}`).join(', ')}${r.unknown.length ? ` ?${r.unknown.join()}` : ''}` : 'nothing';
  };
  const SANDWICH = 'Sandwich 1050/50/95/50';
  for (const [m, want] of [
    ['Replace meals 2 and 3 with a 1,050 calories, 50g protein, 95g carbs and 50g fat sandwich', `log meal-2+meal-3: ${SANDWICH}`],
    ['replace meal 2 and meal 3 with a sandwich, 1050 kcal, 50 g protein, 95 g carbs, 50 g fat', `log meal-2+meal-3: ${SANDWICH}`],
    ['Can you swap meals 2 & 3 for a 1,050 calorie sandwich with 50g protein, 95g carbs and 50g fat?', `log meal-2+meal-3: ${SANDWICH}`],
    ['I had a 1,050 calorie sandwich with 50g protein, 95g carbs and 50g fat instead of meals 2 and 3', `log meal-2+meal-3: ${SANDWICH}`],
    ['Replace meals 2 to 4 with a sandwich, 50 g protein, 95 g carbs, 50 g fat', 'log meal-2+meal-3+meal-4: Sandwich 1030/50/95/50'],
    ['Replace lunch with 2 eggs', 'log meal-2: Egg, large 143/13/1/10'],
    ['Replace meal 3 with a sandwich', 'log meal-3:  ?sandwich'],
    ['Skip meal 3', 'remove meal-3: '],
    ['Remove meals 2 and 3', 'remove meal-2+meal-3: '],
    ['Replace bench press with squat', 'nothing'],
    ['Skip leg day', 'nothing'],
    ['Change my dinner time to 7', 'nothing'],
    ['Replace meal 3 with 2 eggs tomorrow', 'nothing'],
  ]) assert(replaceSaid(m) === want, `Reads "${m}" (${replaceSaid(m)})`);
  assert(/^log meal-2\(Chicken breast\): Cod/.test(replaceSaid('Swap the chicken for 200g cod')), `One food can be swapped (${replaceSaid('Swap the chicken for 200g cod')})`);
  assert(/\/every:/.test(replaceSaid('Replace meal 3 with 2 eggs from now on')) && /\/training:/.test(replaceSaid('Replace meal 3 with 2 eggs on training days')), 'A lasting change says its days');
  const swapped = applyFoodRequest(fiveMeals, onPlan('Replace meals 2 and 3 with a 1,050 calories, 50g protein, 95g carbs and 50g fat sandwich')!, DAY).data;
  const dayAfter = buildFoodDay(swapped, DAY, 'training');
  assert(dayAfter.nutrients.kcal.total === 1050 && dayAfter.meals[1].eaten.length === 1 && !dayAfter.meals[1].toAdd.length && !dayAfter.meals[2].toAdd.length && dayAfter.meals[3].toAdd.length === 1, 'The sandwich is counted once and neither meal still offers its food');
  assert(/Meal 1 is next/.test(describeFoodDay(dayAfter)) && buildFoodDay(swapped, '2026-04-02', 'training').meals[2].toAdd.length === 1, 'Every other day keeps the plan');
  assert(JSON.stringify(cleanNutrition(JSON.parse(JSON.stringify(swapped)))) === JSON.stringify(swapped), 'What was replaced survives a save and a backup');
  const undone = buildFoodDay(carryChange(swapped, swapped, fiveMeals), DAY, 'training');
  assert(undone.eatenCount === 0 && undone.meals[1].toAdd.length === 2 && undone.meals[2].toAdd.length === 1, 'Undo brings both meals back');
  const restOnly = applyFoodRequest(fiveMeals, onPlan('Replace meal 3 with 2 eggs on training days')!, DAY).data;
  assert(buildFoodDay(restOnly, DAY, 'rest').meals[2].toAdd.map((x) => x.name).join() === 'Cod' && buildFoodDay(restOnly, DAY, 'training').meals[2].toAdd.map((x) => x.name).join() === 'Egg, large', 'A change for training days leaves rest days alone');
  assert(readNutrientWords('protein 200 carbs 250 fat 70').carbsG === 250 && readNutrientWords('bar 210 kcal 20 g protein').kcal === 210, 'Figures are read whichever way round they are said');
  assert(describeUnreadFood('Move meal 3 to Friday', fiveMeals, true) !== undefined && describeUnreadFood('Change today to a lunch workout', fiveMeals, true) === undefined && describeUnreadFood('Swap bench for squat', fiveMeals, true) === undefined, 'A meal request that can\'t be read is answered about food; a workout one is left alone');

  // ---- Undo leaves what came after ----
  const laterFood = addEntry(had, { ...entry, id: 'since' });
  assert(carryChange(laterFood, had, daily).entries.map((e) => e.id).join() === 'since', 'Undoing one food keeps the food logged since');

  // ---- Asked on Nutrition ----
  const answer = (m: string, data = followed) => answerFoodQuestion(m, buildFoodDay(data, DAY, 'training'), data, inKg) ?? '';
  for (const [m, re] of [
    ['How are my calories worked out?', /At rest you burn about [\d,]+ calories a day, from your weight \(80 kg\).*Get Lean takes off 500/],
    ['Set my calories to 1500', /come from your weight, goal, workouts and steps/],
    ['What should I eat next?', /Ideas for protein: \d+ g from /],
    ['Can I have a cappuccino every morning?', /Cappuccino with 2% milk \(150 ml\): \d+ calories/],
    ["What's left today?", /left today/],
  ] as const) assert(re.test(answer(m)) && runReadAloudQaGate(answer(m)).passed, `"${m}" is answered from the app's own numbers (${answer(m)}) ${runReadAloudQaGate(answer(m)).violations.join('; ')}`);
  assert(['What should I eat before training?', 'What is my next workout?', 'Change my goal to build muscle'].every((m) => !answer(m)), 'Training questions asked on Nutrition go to the rest of the coach');

  const opening = (withholdFoodFigures: boolean) => buildCoachOpening({ profile: {}, place: { tab: 'nutrition' }, foodToday: 'You have 500 calories left today.', withholdFoodFigures } as unknown as Parameters<typeof buildCoachOpening>[0]);
  assert(/500/.test(opening(false).line) && !/\d/.test(opening(true).line) && !opening(true).hooks.some((h) => /eat next/i.test(h.text)), 'With a food risk the coach opens on Nutrition without figures or food ideas');

  // ---- Barcodes ----
  assert(readBarcodeNumber('5449000000996') === '5449000000996' && readBarcodeNumber('0 12345 67890 5') === '0012345678905' && readBarcodeNumber('5449000000995') === undefined && readBarcodeNumber('123') === undefined, 'A wrong last digit is never looked up');
  const drawn = (code: string, unit: number) => {
    const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
    const R = L.map((s) => [...s].map((c) => (c === '1' ? '0' : '1')).join(''));
    const G = R.map((s) => [...s].reverse().join(''));
    const sets = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
    const bars = `101${[...code.slice(1, 7)].map((d, i) => (sets[+code[0]][i] === 'L' ? L : G)[+d]).join('')}01010${[...code.slice(7)].map((d) => R[+d]).join('')}101`;
    const sharp = Array.from({ length: Math.round((bars.length + 24) * unit) }, (_, i) => (bars[Math.floor(i / unit - 12)] === '1' ? 40 : 215));
    return sharp.map((x, i) => ((sharp[i - 1] ?? x) + x + (sharp[i + 1] ?? x)) / 3 + (i / sharp.length) * 30);
  };
  for (const code of ['5449000000996', '3017620422003', '4006381333931']) assert([2.5, 3, 4.7].every((u) => decodeBarcodeLine(drawn(code, u)) === code && decodeBarcodeLine(drawn(code, u).reverse()) === code), `Reads ${code}, blurred, small and upside down`);
  assert(decodeBarcodeLine(Array.from({ length: 640 }, (_, i) => (i * 7919) % 255)) === undefined, 'A picture without a barcode reads as nothing');
  const bar = foodFromProduct('5000159407236', { product_name: 'Oat bar', brands: 'Acme,Other', serving_quantity: '45', nutriments: { 'energy-kj_100g': 1674, proteins_100g: '8', carbohydrates_100g: 60 } })!;
  assert(bar.name === 'Oat bar, Acme' && bar.usual === 45 && bar.numbers.kcal === 400 && bar.numbers.proteinG === 8 && bar.numbers.fatG === undefined, `A label's missing figure stays unknown (${JSON.stringify(bar)})`);
  assert(Object.keys(foodFromProduct('5000159407236', { product_name: 'Typo', nutriments: { proteins_100g: 80, carbohydrates_100g: 70 } })!.numbers).length === 0 && foodFromProduct('5000159407236', {}) === undefined, 'Numbers that cannot be true are dropped');
  assert(readBarcodeNumber('05000159407236') === '5000159407236', 'Every written form of a barcode is one number, so one product is one entry');

  // ---- The shared food list, from the phone's side ----
  const label = { name: 'Own brand yogurt', kind: 'protein', unit: 'g', per: 100, usual: 150, numbers: { kcal: 60, proteinG: 10, carbsG: 4, fatG: 0.2 } } as const;
  const asLabel = (change: object) => readLabelFood('4006381333931', { ...label, ...change });
  assert(asLabel({})?.id === 'barcode-4006381333931' && asLabel({ note: 'me', id: 'x' })!.numbers.fatG === 0.2 && !('note' in asLabel({ note: 'me' })!), 'A label is rebuilt from its own fields only');
  for (const [why, change] of [
    ['a missing figure', { numbers: { kcal: 60, proteinG: 10 } }], ['more macros than food', { numbers: { kcal: 60, proteinG: 80, carbsG: 40, fatG: 1 } }], ['kilojoules typed as calories', { numbers: { ...label.numbers, kcal: 1500 } }],
    ['a web address', { name: 'Visit www.example.com' }], ['an email', { name: 'me@example.com' }], ['a phone number', { name: 'Call 0123 456 7890' }], ['no name', { name: '12' }], ['an unknown unit', { unit: 'cup' }], ['no amount', { per: 0 }],
  ] as const) assert(asLabel(change) === undefined, `A label with ${why} isn't shared`);
  const asked: Array<{ url: string; init?: RequestInit }> = [];
  const list = (status: number, body: unknown) => (async (url: string, init?: RequestInit) => { asked.push({ url, init }); return { status, ok: status < 400, json: async () => body }; }) as unknown as typeof fetch;
  const listed = { ...asLabel({})!, name: 'Yogurt, first in the list' };
  const found = await lookUpBarcode('4006381333931', list(200, { status: 'found', food: listed, shared: true }));
  assert(found.status === 'found' && found.food.shared === true && asked[0].url === '/api/foods/barcode' && asked[0].init?.body === '{"code":"4006381333931"}' && asked[0].init?.credentials === 'omit', 'Only the number is sent');
  assert((await lookUpBarcode('5000159407236', list(200, { status: 'not_found' }))).status === 'not_found' && (await lookUpBarcode('5000159407236', list(502, {}))).status === 'offline' && (await lookUpBarcode('5000159407236', (() => Promise.reject(new Error('offline'))) as unknown as typeof fetch)).status === 'offline', 'Not found and no connection are told apart');
  const typed = { ...asLabel({})!, also: ['mine'] };
  const kept = await shareScannedFood(typed, list(200, { status: 'found', food: listed, shared: true }));
  assert(kept?.name === 'Yogurt, first in the list' && JSON.stringify(JSON.parse(String(asked[asked.length - 1].init?.body)).food) === JSON.stringify(label), "Typing a product someone already added gives back the list's entry, and only the label is sent");
  await shareScannedFood({ ...bar, numbers: { kcal: 400, proteinG: 8, carbsG: 60, fatG: 14 } }, list(200, { status: 'found', food: bar, shared: true }));
  assert(asked[asked.length - 1].init?.body === '{"code":"5000159407236"}', "A product from Open Food Facts is added by its number; the server reads the figures itself");
  assert((await shareScannedFood(typed, list(200, { status: 'found', food: typed, shared: false }))) === undefined, 'A food the list could not take is tried again on the next scan');
  const before = asked.length;
  assert((await lookUpBarcode('2000000000008', list(200, {}))).status === 'not_found' && asked.length === before, "A label a shop printed for itself isn't looked up: the number means another food elsewhere");
  assert(!isCompleteFood(bar) && (await shareScannedFood(bar, list(200, {}))) === undefined && (await shareScannedFood({ ...typed, shared: true }, list(200, {}))) === undefined && (await shareScannedFood({ ...typed, barcode: undefined }, list(200, {}))) === undefined && asked.length === before, 'A half-empty, already shared or unscanned food sends nothing');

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
