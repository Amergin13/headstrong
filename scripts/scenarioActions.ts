/**
 * What the load engine says the Workout tab must show after an athlete's in-workout actions, for
 * scripts/verifyLocalTestCopy.mjs to click through in Chrome and compare (H1-02: no screen computes
 * a load). Prints JSON:
 *   { [scenarioId]: { exercise, edit: { label, weight }, afterEdit: string[], afterAddSet: string[],
 *     afterAddWarmup: string[], added: { name, sets: string[] }, swap: { from, to, sets: string[] }, coachWeights: string[] } }
 * Sets are written "weight x reps @ reps in the tank", as scripts/scenarioLoads.ts does.
 */
import { buildScenarioState, type LocalScenarioId } from '../src/localTest/testScenarios';
import { addSetToExercise, carryLoggedSetForward } from '../src/engine/loadPersonalization';
import { isWorkingSet } from '../src/engine/sets';
import { ExerciseSession, WorkoutSet } from '../src/engine/types';
import { prepareAddedExercise, swapExerciseInWorkout } from '../src/services/sessionPreparation';
import { pickSafeReplacement } from '../src/services/swapRecommendations';
import { SEED_EXERCISES } from '../src/services/seedData';
import { formatWeight, LB_PER_KG } from '../src/utils/units';

/** Exercise the athlete adds in the check; it is in no built-in scenario's workout. */
export const ADDED_EXERCISE_NAME = 'Incline Barbell Bench Press';

const ids = process.argv.slice(2) as LocalScenarioId[];
const out: Record<string, unknown> = {};
for (const id of ids) {
  const st = buildScenarioState(id);
  const lb = st.profile.weightUnit === 'lb';
  const rs = id === 'amber-shield' ? 'Amber Shield' : id === 'primed-progression' ? 'Primed' : 'Normal';
  const show = (sets: WorkoutSet[]) =>
    sets.map((s) => {
      const kg = s.targetWeightKg;
      const shown = kg > 0 ? String(Math.round((lb ? kg * LB_PER_KG : kg) * 10) / 10) : 'BW';
      return `${shown}x${s.targetReps ?? s.targetDurationSeconds}@${s.targetRir}`;
    });

  // A loaded exercise with at least three working sets.
  const ex = st.activeWorkout.exercises.find(
    (e) => e.sets.filter(isWorkingSet).length >= 3 && e.sets.some((s) => s.targetWeightKg > 0)
  ) as ExerciseSession;
  const working = ex.sets.map((s, i) => (isWorkingSet(s) ? i : -1)).filter((i) => i >= 0);
  const editIdx = working[1]; // the second working set: set 1 has its own recalibration rule
  const editKg = ex.sets[editIdx].targetWeightKg + 5;
  const editShown = Math.round((lb ? editKg * LB_PER_KG : editKg) * 10) / 10;
  const toKg = lb ? editShown / LB_PER_KG : editShown;
  const logged = ex.sets.map((s, i) =>
    i === editIdx ? { ...s, targetWeightKg: toKg, actualWeightKg: toKg, completed: true } : s
  );
  const afterEdit = { ...ex, sets: carryLoggedSetForward(logged, editIdx) };
  const afterAddSet = addSetToExercise(afterEdit, false, 'added', lb ? 'lb' : 'kg');
  const afterAddWarmup = addSetToExercise(afterAddSet, true, 'warmup', lb ? 'lb' : 'kg');

  const def = SEED_EXERCISES.find((d) => d.name === ADDED_EXERCISE_NAME)!;
  const template = {
    id: 'added',
    exerciseId: def.id,
    name: def.name,
    pillar: def.pillar,
    equipment: def.equipment,
    primaryMuscle: def.primaryMuscle,
    minReps: def.defaultRepRange[0],
    maxReps: def.defaultRepRange[1],
    sets: [1, 2, 3].map((n) => ({ id: `a${n}`, setNumber: n, targetWeightKg: 0, targetReps: def.defaultRepRange[0], targetRir: n === 3 ? 1 : 2, completed: false, setType: 'working' })),
  } as unknown as ExerciseSession;
  const added = prepareAddedExercise(st.activeWorkout, template, {
    history: st.workouts,
    bodyweightKg: 80,
    readinessState: rs,
    gender: st.profile.gender,
    experienceLevel: st.profile.experienceLevel,
    unit: lb ? 'lb' : 'kg',
  });

  // The swap sheet's recommended replacement for the first loaded exercise, swapped for today.
  const day = st.activeWorkout;
  const target = day.exercises.find((e) => (e.sets.find(isWorkingSet)?.targetWeightKg ?? 0) > 0)!;
  const to = pickSafeReplacement({ current: target, exerciseCatalog: st.exercises, bodyweightEmaKg: 80, location: day.location ?? 'gym', homeEquipment: st.profile.homeEquipment ?? [], workouts: st.workouts, readinessState: rs, goalPhase: st.profile.goalPhase, unit: st.profile.weightUnit || 'kg', activeOverlay: st.profile.activeEnvironmentOverlay, storedProgressionStates: st.profile.exerciseProgressionStates, athleteMemories: st.profile.athleteMemories, avoidExerciseIds: day.exercises.map((e) => e.exerciseId) })!;
  const swapped = swapExerciseInWorkout({ workout: day, exerciseSessionId: target.id, newDef: to, workouts: st.workouts, exerciseCatalog: st.exercises, profile: st.profile, readinessState: rs, bodyweightEmaKg: 80, unit: lb ? 'lb' : 'kg', planId: 'default' })!;

  out[id] = {
    swap: { from: target.name, to: to.name, sets: show(swapped.replacement.sets) },
    // The coach's "why are my weights what they are today" names each loaded exercise's weight.
    coachWeights: day.exercises
      .map((e) => e.sets.find(isWorkingSet)?.targetWeightKg ?? 0)
      .filter((kg) => kg > 0)
      .map((kg) => formatWeight(kg, lb ? 'lb' : 'kg')),
    exercise: ex.name,
    edit: { label: 'Set 2', weight: String(editShown) }, // working sets are numbered on screen without warm-ups
    afterEdit: show(afterEdit.sets),
    afterAddSet: show(afterAddSet.sets),
    afterAddWarmup: show(afterAddWarmup.sets),
    added: { name: def.name, sets: show(added.sets) },
  };
}
process.stdout.write(JSON.stringify(out));
