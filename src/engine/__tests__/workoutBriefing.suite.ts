/**
 * Suite 87. The workout briefing's two lines (content-design skill, "Workout summary card").
 * Line 1 (the week) must match the block week's rule for the athlete's goal; line 2 (this workout)
 * must pick the right case from the athlete's data, with and without a wearable, and never claim
 * more than the data shows or contradict the week's effort.
 */
import { blockWeekLine, BLOCK_LENGTH_WEEKS } from '../periodization';
import { runReadAloudQaGate } from '../contentStrategy';
import { checkSummaryVoiceGuidelines } from '../../services/coachPersonalization';
import { buildWorkoutBriefingLine, WorkoutBriefingInput } from '../../services/workoutBriefing';
import { SEED_EXERCISES, generateSeedWorkouts } from '../../services/seedData';
import type { GoalPhase, WorkoutSession } from '../types';
import type { SessionRecoveryGate } from '../recovery';

type AssertFn = (condition: boolean, message: string) => void;

const GOALS: GoalPhase[] = ['Lean Bulk', 'Cut / Recomp', 'Maingain'];

function passesVoice(text: string): string | null {
  const gate = runReadAloudQaGate(text);
  if (!gate.passed) return gate.violations.join('; ');
  return checkSummaryVoiceGuidelines(text);
}

export function runWorkoutBriefingSuite(assert: AssertFn) {
  console.log('\n[Suite 87: Workout briefing — week line and workout line]');

  // ---- Line 1: the week ----
  for (const goal of GOALS) {
    for (let week = 1; week <= BLOCK_LENGTH_WEEKS; week++) {
      const text = blockWeekLine(week, goal);
      const issue = passesVoice(text);
      assert(!issue, `Week ${week} line for ${goal} passes the voice gates (${issue ?? text})`);
      if (week <= 4) {
        assert(!/weights? (?:go|goes) up|heavier/i.test(text), `Week ${week} (accumulation) never says weights rise for ${goal}`);
      }
    }
  }
  assert(!/1 rep in the tank/.test(blockWeekLine(3, 'Maingain')), 'Staying lean never leaves only 1 rep in the tank (GOAL_BLOCK_RULES)');
  assert(/extra set/.test(blockWeekLine(4, 'Lean Bulk')) && !/extra set/.test(blockWeekLine(4, 'Cut / Recomp')), 'Only building muscle adds the extra small-muscle set in week 4');
  assert(/harder effort/.test(blockWeekLine(3, 'Lean Bulk')) && !/harder effort/.test(blockWeekLine(3, 'Maingain')), 'Week 3 says "harder effort" only when the reps in the tank actually drop');
  assert(/^Heavier weights/.test(blockWeekLine(5, 'Cut / Recomp')), 'Week 5 says the weights go up');
  assert(/deload/i.test(blockWeekLine(6, 'Lean Bulk')), 'Week 6 says it is a deload');
  assert(/starting weights/.test(blockWeekLine(1, 'Lean Bulk', true)), 'A calibration week says it finds starting weights');

  // ---- Line 2: this workout ----
  const now = Date.now();
  const history = generateSeedWorkouts();
  const done = history.filter((w) => w.completed).sort((a, b) => b.date.localeCompare(a.date));
  const template = done.find((w) => w.exercises.length >= 2)!;
  const today: WorkoutSession = {
    ...template,
    id: 'briefing-today',
    completed: false,
    completedAt: undefined,
    blockPhase: undefined,
    recoveryModulation: undefined,
    exercises: template.exercises.map((ex) => ({
      ...ex,
      anchorExerciseId: undefined,
      firstBackAfterDays: undefined,
      sets: ex.sets.map((s) => ({ ...s, completed: false })),
    })),
  };
  const readyGate = {
    isReady: true,
    trainedToday: false,
    readyAt: null,
    recoveryPct: 100,
    targetMuscles: [],
    limitingMuscles: [],
    systemicMultiplier: 1,
    advisoryStatus: 'ready',
    advisoryMessage: '',
  } as unknown as SessionRecoveryGate;
  const noWearable = { state: 'Normal' as const, hasRecoveryData: false };
  const base: WorkoutBriefingInput = {
    session: today,
    workouts: history,
    exerciseCatalog: SEED_EXERCISES,
    readiness: noWearable,
    gate: readyGate,
    week: 2,
    goalPhase: 'Lean Bulk',
    calibrating: false,
    usualLocation: 'gym',
    now,
  };
  const lines: string[] = [];
  const run = (patch: Partial<WorkoutBriefingInput>) => {
    const l = buildWorkoutBriefingLine({ ...base, ...patch });
    lines.push(l.text);
    return l;
  };

  const calibration = run({ calibrating: true });
  assert(calibration.case === 'calibration' && /3 reps/.test(calibration.text), `Calibration: start light, about 3 reps in the tank (${calibration.text})`);

  const firstBack = run({ session: { ...today, exercises: today.exercises.map((ex) => ({ ...ex, firstBackAfterDays: 18 })) } });
  assert(firstBack.case === 'first_back' && /18 days/.test(firstBack.text), `First workout back names the gap (${firstBack.text})`);

  const lighter = run({ session: { ...today, recoveryModulation: { mode: 'lighter_load', appliedAt: new Date(now).toISOString() } } });
  assert(lighter.case === 'lighter_chosen' && lighter.offersLighterWeight, `Lighter weights already chosen, with the way back (${lighter.text})`);

  const recoveringGate = {
    ...readyGate,
    isReady: false,
    advisoryStatus: 'recovering',
    limitingMuscles: [{ muscle: 'Quads', recoveryPct: 70, readyAt: now + 20 * 3600 * 1000 }],
  } as SessionRecoveryGate;
  const recovering = run({ gate: recoveringGate });
  assert(recovering.case === 'recovering' && /quads/.test(recovering.text) && recovering.offersLighterWeight, `Muscles still recovering are named, with the lighter option (${recovering.text})`);
  assert(!/recovery score/.test(recovering.text), 'Without a wearable, a recovering line never mentions a recovery score');
  const recoveringLow = run({ gate: recoveringGate, readiness: { state: 'Amber Shield', hasRecoveryData: true, provider: 'whoop' } });
  assert(/recovery score is low/.test(recoveringLow.text), `Recovering muscles plus a low score say both (${recoveringLow.text})`);

  const lowGate = { ...readyGate, advisoryStatus: 'systemic_low' } as SessionRecoveryGate;
  const dip = run({ gate: lowGate, readiness: { state: 'Amber Shield', hasRecoveryData: true, provider: 'whoop', trendStatus: 'single_day_dip' } });
  assert(dip.case === 'low_recovery' && /first set/.test(dip.text), `A one-day dip lets the first set decide (${dip.text})`);
  const sustained = run({ gate: lowGate, readiness: { state: 'Amber Shield', hasRecoveryData: true, provider: 'fitbit', trendStatus: 'sustained_low', consecutiveLowDays: 4 } });
  assert(sustained.case === 'low_recovery' && /4 days/.test(sustained.text) && /5% lighter/.test(sustained.text), `Several low days name the count and the lighter option (${sustained.text})`);

  const swappedEx = today.exercises[0];
  const swap = run({
    session: {
      ...today,
      exercises: [{ ...swappedEx, anchorExerciseId: 'ex-anchor', anchorExerciseName: 'Barbell Bench Press' }, ...today.exercises.slice(1)],
    },
  });
  assert(swap.case === 'changed' && /bench press/.test(swap.text) && /carries over/.test(swap.text), `A swap names the planned lift and says progress carries over (${swap.text})`);
  const home = run({
    session: {
      ...today,
      location: 'home',
      exercises: today.exercises.map((ex) => ({ ...ex, anchorExerciseId: `${ex.exerciseId}-gym`, anchorExerciseName: 'Planned lift' })),
    },
  });
  assert(home.case === 'changed' && /for home/.test(home.text), `Exercises changed for home say where (${home.text})`);

  const firstTime = run({ session: { ...today, name: 'A workout never done before' } });
  assert(firstTime.case === 'first_time', `A workout never done before says so (${firstTime.text})`);

  const restOnly = run({});
  assert(restOnly.case === 'recovered' && /full rest/.test(restOnly.text) && !/recovery score/.test(restOnly.text), `No wearable: recovered from rest time only (${restOnly.text})`);
  const noSync = run({ readiness: { state: 'Normal', hasRecoveryData: false, provider: 'whoop' } });
  assert(noSync.text === restOnly.text, `Wearable connected, nothing synced today: the rest-time line, no invented score (${noSync.text})`);
  const normal = run({ readiness: { state: 'Normal', hasRecoveryData: true, provider: 'whoop' } });
  assert(/recovery score is normal/.test(normal.text), `Wearable, normal score (${normal.text})`);
  const primed = run({ readiness: { state: 'Primed', hasRecoveryData: true, provider: 'whoop' } });
  assert(/high/.test(primed.text) && /every planned rep/.test(primed.text), `Wearable, high score in a 2-rep week (${primed.text})`);
  const primedEasyWeek = run({ week: 1, readiness: { state: 'Primed', hasRecoveryData: true, provider: 'whoop' } });
  assert(/3 reps in the tank/.test(primedEasyWeek.text) && !/good day/.test(primedEasyWeek.text), `A high score never overrides an easy week's effort (${primedEasyWeek.text})`);
  const primedDeload = run({ week: 6, readiness: { state: 'Primed', hasRecoveryData: true, provider: 'whoop' } });
  assert(!/good day/.test(primedDeload.text), `A high score never overrides a deload (${primedDeload.text})`);

  for (const text of lines) {
    const issue = passesVoice(text);
    assert(!issue, `Workout line passes the voice gates: "${text}"${issue ? ` (${issue})` : ''}`);
    assert(!/fully recovered|go hard|push hard|all out|smash|crush/i.test(text), `Workout line makes no hype or unbacked claim: "${text}"`);
  }
}
