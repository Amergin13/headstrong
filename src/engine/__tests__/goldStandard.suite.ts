/**
 * 90. Faults found by using the app against the gold standard (scripts/qaGold.mjs), each kept out at its source:
 * changing place or unit and back loses nothing, a long break restarts gently, and what the app says about
 * strength and weight is true.
 */
import { NEW_USER_PROFILE, SEED_EXERCISES } from '../../services/seedData';
import { needsFirstBackReplan, prepareSessionForAthlete, replanSessionForUnit } from '../../services/sessionPreparation';
import { completeWorkout, withWhoopTelemetry } from '../../services/workoutCompletion';
import { buildMovementStandards } from '../../services/movementStandards';
import { buildWorkoutFinish } from '../../services/workoutFinish';
import { buildAthleteGoals } from '../../services/athleteGoals';
import { localDateString } from '../../utils/date';
import { applyEnvironmentOverlayToSession, createOverlayForTrainingLocation } from '../continuityEngine';
import { generatePlanWorkout } from '../muscleBuildingProgram';
import { buildExerciseInsight } from '../../services/exerciseInsight';
import { formatPreciseWeight } from '../../utils/units';
import { isUndoRequest } from '../../services/coachIntents';
import { loadActiveRest, saveActiveRest } from '../../services/setCompletion';
import { restDayLines } from '../recovery';
import { classifySafetySignal } from '../safetySignals';
import { getPlanById } from '../trainingPlans';
import type { BiometricLog, HomeEquipmentTag, PlanId, TrainingLocation, UserProfile, WorkoutSession } from '../types';

type AssertFn = (condition: boolean, message: string) => void;

const DAY = 86400000;
const PLANS: PlanId[] = ['starter_6wk', 'starter_4day', 'muscle_building_6wk'];
const view = (w: WorkoutSession) => JSON.stringify(w.exercises.map((e) => [e.name, e.minReps, e.maxReps, e.sets.map((s) => [s.targetWeightKg, s.targetReps, s.targetRir])]));

export function runGoldStandardSuite(assert: AssertFn) {
  console.log('\nSuite 90: Gold standard faults stay fixed');
  const profile: UserProfile = { ...NEW_USER_PROFILE, experienceLevel: 'intermediate', goalPhase: 'Lean Bulk' };
  const prepare = (w: WorkoutSession, history: WorkoutSession[] = [], unit: 'kg' | 'lb' = 'kg') =>
    prepareSessionForAthlete(w, { history, bodyweightKg: 80, readinessState: 'Normal', gender: 'male', experienceLevel: 'intermediate', unit, isProgramPlan: true });
  /** Finishes a workout `ago` days back, every set as planned plus `reps` and `kg`. */
  const done = (w: WorkoutSession, ago: number, reps = 0, kg = 0): WorkoutSession => {
    const at = new Date(Date.now() - ago * DAY);
    return {
      ...w, id: `${w.id}-${ago}`, completed: true, completedAt: at.toISOString(), date: localDateString(at), location: 'gym',
      exercises: w.exercises.map((e) => ({ ...e, sets: e.sets.map((s) => ({ ...s, completed: true, completedAt: at.toISOString(), actualReps: s.targetReps + reps, actualWeightKg: s.targetWeightKg > 0 ? s.targetWeightKg + kg : 0, actualRir: 2 })) })),
    };
  };

  // Changing place, over every workout of the first two weeks of every plan.
  const repeats: string[] = [];
  const changed: string[] = [];
  let checked = 0;
  for (const planId of PLANS) {
    const plan = getPlanById(planId, 'Lean Bulk');
    for (const t of plan.templates.filter((x) => x.week <= 2 && x.kind !== 'active')) {
      const gym = prepare(generatePlanWorkout(plan, t.workoutNumber));
      const go = (from: WorkoutSession, place: TrainingLocation, kit: HomeEquipmentTag[]) =>
        applyEnvironmentOverlayToSession({ session: from, overlay: createOverlayForTrainingLocation(place, kit), exerciseCatalog: SEED_EXERCISES, historicalWorkouts: [], userBodyweightKg: 80 });
      const home = go(gym, 'home', ['bench', 'dumbbells'] as HomeEquipmentTag[]);
      const travel = go(home, 'travel', []);
      for (const [where, w] of [['home', home], ['travel', travel]] as const) {
        checked += 1;
        const names = w.exercises.map((e) => e.exerciseId);
        if (new Set(names).size !== names.length) repeats.push(`${planId} ${t.workoutNumber} ${where}: ${names.filter((n, i) => names.indexOf(n) !== i).join(', ')}`);
      }
      if (view(go(home, 'gym', [])) !== view(gym) || view(go(travel, 'gym', [])) !== view(gym)) changed.push(`${planId} ${t.workoutNumber}`);
    }
  }
  assert(checked > 30 && repeats.length === 0, `Training at home or away never repeats an exercise (${repeats.slice(0, 4).join(' | ') || `${checked} workouts`})`);
  assert(changed.length === 0, `Going back to the gym restores the same exercises, weights, reps and sets (${changed.slice(0, 5).join(', ') || 'all'})`);

  // kg → lb → kg.
  const plan = getPlanById('starter_4day', 'Lean Bulk');
  const a = prepare(generatePlanWorkout(plan, 1));
  const inLb = replanSessionForUnit(a, 'lb');
  assert(view(inLb) !== view(a) && view(replanSessionForUnit(inLb, 'kg')) === view(a), 'Switching to lb rounds to lb plates, and back to kg restores every weight');
  const byHand = { ...inLb, exercises: inLb.exercises.map((e, i) => (i ? e : { ...e, sets: e.sets.map((s) => ({ ...s, targetWeightKg: 100, actualWeightKg: 100 })) })) };
  assert(replanSessionForUnit(byHand, 'kg').exercises[0].sets.every((s) => s.targetWeightKg === 100), 'A weight changed by hand after switching is the one kept');

  // A workout left waiting through a month off.
  const history = [done(a, 40), done(prepare(generatePlanWorkout(plan, 2)), 38)];
  const waiting = prepare({ ...generatePlanWorkout(plan, 5), date: localDateString(new Date(Date.now() - 36 * DAY)) }, history);
  const today = localDateString();
  assert(needsFirstBackReplan(waiting, history, today) && !needsFirstBackReplan(waiting, [done(a, 5)], today), 'A waiting workout is worked out again after a long break, and not after a short one');
  const back = prepare({ ...waiting, date: today }, history);
  const again = prepare(back, history);
  const count = (w: WorkoutSession) => w.exercises.map((e) => e.sets.filter((s) => !s.isWarmup).length).join();
  assert(count(back) !== count(waiting) && count(again) === count(back) && !needsFirstBackReplan(back, history, today), `The first workout back has one set fewer, once (${count(waiting)} → ${count(back)} → ${count(again)})`);

  // Strength levels: a level that fell because bodyweight rose is never called a rise.
  const bio = (kgThen: number, kgNow: number): BiometricLog[] =>
    Array.from({ length: 41 }, (_, i) => ({ date: localDateString(new Date(Date.now() - (40 - i) * DAY)), bodyweightKg: i < 20 ? kgThen : kgNow, hrvRmssd: 0, restingHr: 0, sleepHours: 0, steps: 0, activeZoneMinutes: 0 }));
  const levels = (w: WorkoutSession[], b: BiometricLog[], kg: number) => buildMovementStandards({ workouts: w, biometrics: b, bodyweightKg: kg, gender: 'male', age: 30 }).levels.filter((l) => l.firstLevel);
  const sameLifts = [done(a, 35), done(a, 2)];
  assert(levels(sameLifts, bio(70, 90), 90).length === 0, 'The same lifts at a higher bodyweight are not "up from" an earlier level');
  assert(levels([done(a, 35), done(a, 2, 0, 30)], bio(80, 80), 80).length > 0, 'A heavier lift at the same bodyweight still shows the level it came from');

  // The finish screen agrees with each lift, and the saved workout is complete without a watch.
  const finishOf = (kg: number, reps = -2) =>
    buildWorkoutFinish({ profile, workouts: [done(a, 7, 4)], finished: done(a, 0, reps, kg), biometrics: [], exerciseCatalog: SEED_EXERCISES, formatWeight: (x) => `${x} kg` });
  assert(/went up in weight today/.test(finishOf(2.5)?.fallback ?? '') && /No lift went up/.test(finishOf(0)?.fallback ?? ''), `The finish message names lifts that went up, and says when none did (${finishOf(2.5)?.fallback} / ${finishOf(0)?.fallback})`);
  const saved = completeWorkout({ activeWorkout: { ...done(a, 0), completed: false }, history: [], profile, readiness: { state: 'Normal', score: 0 }, bodyweightKg: 80 });
  const watched = withWhoopTelemetry(saved.completedSession, { workoutStrain: 12, avgHeartRate: 120, maxHeartRate: 160 } as Parameters<typeof withWhoopTelemetry>[1]);
  assert(saved.nextHistory.length === 1 && saved.completedSession.avgHeartRate === undefined && watched.whoopStrain === 12 && watched.hasMeasuredHeartRate === true && watched.durationMinutes === saved.completedSession.durationMinutes, 'A workout is saved without watch readings, which are added when they arrive');

  // The pace on the goal page is to 0.1 kg, like everywhere else.
  const rising = Array.from({ length: 29 }, (_, i) => ({ ...bio(80, 80)[0], date: localDateString(new Date(Date.now() - (28 - i) * DAY)), bodyweightKg: 80 + (i * 0.3) / 7 }));
  const main = buildAthleteGoals({ profile, workouts: sameLifts, biometrics: rising, bodyweightKg: 81, now: Date.now() });
  assert(/up 0\.3 kg a week/.test(JSON.stringify(main)), 'The goal page shows 0.3 kg a week as 0.3, not rounded to 0.5');

  // Rest days name the muscles in plain grammar ("your hamstrings are", "your chest is").
  const restLine = (exerciseId: string) => {
    const w = done(a, 0);
    const def = SEED_EXERCISES.find((d) => d.id === exerciseId)!;
    const only = { ...w, exercises: [{ ...w.exercises[0], exerciseId, name: def.name }] };
    return restDayLines([only], SEED_EXERCISES.map((d) => (d.id === exerciseId ? { ...d, secondaryMuscles: [] } : { ...d, secondaryMuscles: [] })), Date.now() + 3600000)[1];
  };
  const oneMuscle = SEED_EXERCISES.map((d) => restLine(d.id)).filter((t) => /^Your [a-z ]+ (?:is|are) still/.test(t) && !/,| and /.test(t.split(' still')[0]));
  const wrong = oneMuscle.filter((t) => /^Your [a-z ]*s is /.test(t) || /^Your [a-z ]*[^s ] are /.test(t));
  assert(oneMuscle.length > 5 && wrong.length === 0, `A rest day says "your hamstrings are", "your chest is" (${[...new Set(wrong)].join(' | ') || 'all right'})`);

  // The rest timer keeps its end time, and one that has ended isn't brought back.
  const kept = new Map<string, string>();
  const before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) } });
  saveActiveRest({ endsAt: 100_000, context: { exerciseName: 'Squat', nextLabel: 'set 2 of 3' } });
  const during = loadActiveRest(40_000);
  const after = loadActiveRest(100_000);
  saveActiveRest(null);
  const skipped = loadActiveRest(40_000);
  if (before) Object.defineProperty(globalThis, 'localStorage', before);
  else delete (globalThis as { localStorage?: unknown }).localStorage;
  assert(during?.endsAt === 100_000 && during.context?.nextLabel === 'set 2 of 3' && after === null && skipped === null, 'Rest carries on after the app is closed, and is gone once it ends or is skipped');

  // "Undo that" is the Undo button; a change that happens to say "back" is not.
  assert(
    ['Undo that', 'undo', 'Put it back', 'Can you undo that please?', 'Oops, undo the last change'].every(isUndoRequest) &&
      !['Switch back to the gym', 'Add a back exercise', 'Change my back day', 'Put back squat first', 'Change that'].some(isUndoRequest),
    `“Undo that” is read as undo, and nothing else is (${['Switch back to the gym', 'Add a back exercise', 'Change my back day', 'Put back squat first', 'Change that'].filter(isUndoRequest).join(', ') || 'none'})`
  );

  // Phones type ’: every warning symptom reads the same with it. Under 18 gets its own reply, and isn't a rep count.
  const level = (t: string) => classifySafetySignal(t).level;
  assert(level('I can\u2019t breathe') === 'urgent' && level("I can't breathe") === 'urgent', 'A warning symptom typed with a phone’s apostrophe still gets the stop reply');
  const young = ['I am 14, how much should I lift?', "I'm 15", 'I\u2019m 16 years old', 'my son is 12', 'my 13 year old daughter'];
  const notYoung = ["I'm 12 reps in", "I'm 18, what should I do?", 'I am 45', 'a 10 year old barbell', "I'm 14 weeks into my plan"];
  assert(young.every((t) => level(t) === 'young') && notYoung.every((t) => level(t) !== 'young') && level("I'm 15 and my chest hurts") === 'urgent', `Under 18 is read from what is said (missed: ${young.filter((t) => level(t) !== 'young').join(', ') || 'none'}; wrongly: ${notYoung.filter((t) => level(t) === 'young').join(', ') || 'none'})`);

  // A weight is rounded once, in the athlete's unit: 150 lb on the table is 150 lb in the line above it.
  const inPounds = { ...done(a, 0).exercises[0], sets: done(a, 0).exercises[0].sets.map((x) => ({ ...x, completed: false, targetWeightKg: 150 / 2.2046226218, targetReps: 10 })) };
  const lbLine = buildExerciseInsight(inPounds, [done(a, 0)], 'Normal', 80, 12, (kg) => formatPreciseWeight(kg, 'lb')).lines[1];
  assert(/\b150 lb\b/.test(lbLine), `A 150 lb target reads as 150 lb (${lbLine})`);
}
