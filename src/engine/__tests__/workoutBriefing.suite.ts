/**
 * Suite 87. The workout briefing's two lines (content-design skill, "Workout summary card").
 * Line 1 (the week) must match the block week's rule for the athlete's goal; line 2 (this workout)
 * must pick the right case from the athlete's data, with and without a wearable, and never claim
 * more than the data shows or contradict the week's effort.
 */
import { blockWeekLine, blockPhaseBrief, blockPhaseNumber, BLOCK_PHASE_GOAL_VALUE, BLOCK_LENGTH_WEEKS } from '../periodization';
import { runReadAloudQaGate } from '../contentStrategy';
import { checkSummaryVoiceGuidelines } from '../../services/coachPersonalization';
import { buildWorkoutBriefingLine, describeChangesSinceLastTime, measuredWorkoutMinutes, planWorkoutFacts, typicalWorkoutMinutes, WorkoutBriefingInput } from '../../services/workoutBriefing';
import { SEED_EXERCISES, generateSeedWorkouts } from '../../services/seedData';
import { buildPlanOverview, generatePlanWorkout, isActiveSlot } from '../muscleBuildingProgram';
import { minutesAvailableIn, plannedWorkoutMinutes, SESSION_LENGTH, sessionMinutesLeft, trimSessionToMinutes } from '../sessionLength';
import { isPrimaryLift } from '../exerciseOrder';
import { generateSmartWorkoutSession } from '../../services/workoutGenerator';
import { isWorkingSet } from '../sets';
import { getPlanById } from '../trainingPlans';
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
  assert(calibration.case === 'calibration' && calibration.text === 'Today starts light and adds weight each set until about 3 reps are left in the tank.', `Calibration: start light, build to 3 reps in the tank (${calibration.text})`);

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
  assert(/with low recovery/.test(recoveringLow.text), `Recovering muscles plus a low score say both (${recoveringLow.text})`);

  const lowGate = { ...readyGate, advisoryStatus: 'systemic_low' } as SessionRecoveryGate;
  const dip = run({ gate: lowGate, readiness: { state: 'Amber Shield', hasRecoveryData: true, provider: 'whoop', trendStatus: 'single_day_dip' } });
  assert(dip.case === 'low_recovery' && /^Today keeps last time's weights; .*first set/.test(dip.text), `A one-day dip lets the first set decide (${dip.text})`);
  const sustained = run({ gate: lowGate, readiness: { state: 'Amber Shield', hasRecoveryData: true, provider: 'fitbit', trendStatus: 'sustained_low', consecutiveLowDays: 4 } });
  assert(sustained.case === 'low_recovery' && /4 days/.test(sustained.text) && /5% lighter/.test(sustained.text), `Several low days name the count and the lighter option (${sustained.text})`);

  const swappedEx = today.exercises[0];
  const swap = run({
    session: {
      ...today,
      exercises: [{ ...swappedEx, anchorExerciseId: 'ex-anchor', anchorExerciseName: 'Barbell Bench Press' }, ...today.exercises.slice(1)],
    },
  });
  assert(swap.case === 'changed' && /^Today swaps barbell bench press for .+; your barbell bench press progress carries over\.$/.test(swap.text), `A swap names the planned lift and says progress carries over (${swap.text})`);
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

  // A normal day: line 2 says what changed since the last time this workout was done, whatever the recovery data.
  const restOnly = run({});
  const normal = run({ readiness: { state: 'Normal', hasRecoveryData: true, provider: 'whoop' } });
  assert(restOnly.case === 'recovered' && restOnly.text === normal.text && !/recover/i.test(normal.text), `A normal day says what changed, not how recovered you are (${normal.text})`);
  assert(/^Today /.test(normal.text) && /last time|each lift|lifts? (?:heavier|lighter)|reps/.test(normal.text), `Line 2 says what today changes against last time (${normal.text})`);
  const second = run({ gate: { ...readyGate, trainedToday: true } as SessionRecoveryGate });
  assert(/^Today is your second workout/.test(second.text), `A second workout today says so (${second.text})`);
  for (const text of lines) {
    const issue = passesVoice(text);
    assert(!issue, `Workout line passes the voice gates: "${text}"${issue ? ` (${issue})` : ''}`);
    assert(!/fully recovered|go hard|push hard|all out|smash|crush/i.test(text), `Workout line makes no hype or unbacked claim: "${text}"`);
  }

  // The briefing: an eyebrow (week, measured time), line 1 the phase, line 2 what changed since last time.
  for (const goal of GOALS) {
    for (let w = 1; w <= BLOCK_LENGTH_WEEKS; w++) {
      const { header, line } = blockPhaseBrief(w, goal);
      assert(new RegExp(`^Phase ${blockPhaseNumber(w)} [a-z ]+\\.$`).test(line) && !passesVoice(line), `${goal} week ${w}: "Phase N [how]." (${line})`);
      assert(Object.values(BLOCK_PHASE_GOAL_VALUE).some((byGoal) => byGoal[goal].job === header), `${goal} week ${w}: the header is the Program page's phase goal (${header})`);
    }
  }
  assert(blockPhaseNumber(1) === 1 && blockPhaseNumber(4) === 1 && blockPhaseNumber(5) === 2 && blockPhaseNumber(6) === 3, 'Weeks 1–4 are phase 1, week 5 phase 2, week 6 phase 3');
  assert(JSON.stringify(blockPhaseBrief(3, 'Lean Bulk')) === JSON.stringify({ header: 'Stack hard sets', line: 'Phase 1 adds sets and effort each week.' }), JSON.stringify(blockPhaseBrief(3, 'Lean Bulk')));
  assert(blockPhaseBrief(5, 'Lean Bulk').line === 'Phase 2 lifts heavier for fewer reps.', blockPhaseBrief(5, 'Lean Bulk').line);
  assert(blockPhaseBrief(2, 'Lean Bulk', false, 2).line.startsWith('Phase 2 '), 'A plan can number its own phases');
  assert(blockPhaseBrief(1, 'Lean Bulk', true).line === 'Week 1 finds your starting weights from your own lifts.', blockPhaseBrief(1, 'Lean Bulk', true).line);
  const newPlan = run({ startsNewPlan: true });
  assert(newPlan.case === 'new_plan' && /^Today starts this program from your last program's lifts and [a-z]/.test(newPlan.text), `A new plan building on earlier lifts says so (${newPlan.text})`);

  // Line 2 from built sessions: sets against the last time this workout was done, weights from each card's decision.
  const seedHistory = generateSeedWorkouts();
  const last = [...seedHistory].reverse().find((w) => w.completed && w.name === today.name);
  assert(Boolean(last), 'The sample history has an earlier copy of the test workout, so the last-time checks run');
  if (last) {
    const sameAsLast = { ...today, id: 'briefing-same', exercises: last.exercises.map((ex) => ({ ...ex, sets: ex.sets.map((s) => ({ ...s, completed: false })) })) };
    const plusOne = {
      ...sameAsLast,
      exercises: sameAsLast.exercises.map((ex) => ({ ...ex, sets: [...ex.sets, { ...ex.sets[ex.sets.length - 1], id: `${ex.id}-extra` }] })),
    };
    const sameLine = describeChangesSinceLastTime(sameAsLast, seedHistory, 'Normal');
    const plusLine = describeChangesSinceLastTime(plusOne, seedHistory, 'Normal');
    assert(!/more set|fewer set/.test(sameLine), `Same sets as last time: no set change claimed (${sameLine})`);
    assert(/^Today adds a set to each lift[,.]/.test(plusLine), `One extra set everywhere says so once (${plusLine})`);
    // A low day keeps a planned set change in front of the recovery advice.
    const lowPlus = run({ session: plusOne, workouts: seedHistory, gate: lowGate, readiness: { state: 'Amber Shield', hasRecoveryData: true, provider: 'whoop', trendStatus: 'single_day_dip' } });
    assert(/^Today adds a set to each lift at last time's weights; go about 5% lighter/.test(lowPlus.text) && lowPlus.offersLighterWeight, `Low recovery keeps the extra set (${lowPlus.text})`);
    const lowSame = run({ session: sameAsLast, workouts: seedHistory, gate: lowGate, readiness: { state: 'Amber Shield', hasRecoveryData: true, provider: 'whoop', trendStatus: 'single_day_dip' } });
    assert(/^Today keeps last time's weights; /.test(lowSame.text), `Low recovery with no set change keeps the short line (${lowSame.text})`);
    const recoveringPlus = run({ session: plusOne, workouts: seedHistory, gate: recoveringGate });
    assert(/^Today adds a set to each lift, before your quads recover fully /.test(recoveringPlus.text), `Recovering muscles keep the extra set (${recoveringPlus.text})`);
  }
  for (const text of [restOnly.text, normal.text]) {
    assert(/^Today /.test(text), `Line 2 starts with Today (${text})`);
  }

  assert(typicalWorkoutMinutes(today, generateSeedWorkouts()) !== null && typicalWorkoutMinutes(today, []) === null && measuredWorkoutMinutes(today, []) === null, 'The eyebrow time is measured; none until a workout is timed');

  // Program's workout rows: length and hard sets, planned to come and logged once done.
  const rowPlan = getPlanById('starter_4day', 'Lean Bulk');
  const rowOf = (history: WorkoutSession[], n: number) => buildPlanOverview(history, rowPlan).workouts.find((w) => w.workoutNumber === n)!;
  const planned = rowPlan.templates.find((t) => t.workoutNumber === 1)!.exercises.reduce((n, e) => n + e.sets, 0);
  const first = generatePlanWorkout(rowPlan, 1);
  let logged = 0;
  const finished: WorkoutSession = {
    ...first,
    completed: true,
    durationMinutes: 47,
    completedAt: `${first.date}T18:30:00.000Z`,
    // Everything done but the last working set.
    exercises: first.exercises.map((e) => ({
      ...e,
      sets: e.sets.map((st) => (isWorkingSet(st) && ++logged < planned ? { ...st, completed: true, actualReps: st.targetReps, actualRir: 2 } : { ...st, completed: false })),
    })),
  };
  const toCome = planWorkoutFacts(rowOf([], 1), rowPlan);
  const plannedMinutes = plannedWorkoutMinutes(rowPlan.templates.find((t) => t.workoutNumber === 1)!.exercises);
  assert(toCome.minutes === plannedMinutes && toCome.hardSets.planned === planned && toCome.hardSets.done === undefined, `A workout to come shows its planned hard sets and length (${JSON.stringify(toCome)})`);
  const doneRow = planWorkoutFacts(rowOf([finished], 1), rowPlan);
  assert(doneRow.minutes === 47 && doneRow.hardSets.done === planned - 1 && doneRow.hardSets.planned === planned, `A finished workout shows its logged time and hard sets done of planned (${JSON.stringify(doneRow)})`);

  // Every full week of the built-in plans takes 45–60 minutes, for every goal; weeks 1 and 6 have fewer sets, so less time.
  for (const id of ['starter_2day', 'starter_6wk', 'starter_4day'] as const) {
    for (const goal of ['Lean Bulk', 'Cut / Recomp', 'Maingain'] as const) {
      const plan = getPlanById(id, goal);
      for (const t of plan.templates.filter((x) => !isActiveSlot(x))) {
        const minutes = plannedWorkoutMinutes(t.exercises);
        const where = `${id} ${goal} week ${t.week} ${t.title}: ${minutes} min`;
        if (t.week === 1 || t.week === 6) assert(minutes >= 30 && minutes <= SESSION_LENGTH.maxMinutes, `An easy week is shorter (${where})`);
        else assert(minutes >= SESSION_LENGTH.minMinutes && minutes <= SESSION_LENGTH.maxMinutes, `A full week takes 45–60 minutes (${where})`);
        const session = generatePlanWorkout(plan, t.workoutNumber);
        assert(sessionMinutesLeft(session) === minutes, `The Workout tab and Program agree on length (${where})`);

        // Cut to the time available: it fits, main lifts keep at least as much of their work, and nothing rests for zero alone.
        for (const available of [40, 30, 20]) {
          const cut = trimSessionToMinutes(session.exercises, available);
          const total = sessionMinutesLeft({ exercises: cut });
          assert(total <= available && total >= Math.min(minutes, available) - 6, `Cut to ${available} minutes it takes ${total} (${where})`);
          const setsOf = (list: typeof cut, primary: boolean) => list.filter((e) => isPrimaryLift(e) === primary).reduce((n, e) => n + e.sets.filter(isWorkingSet).length, 0);
          const share = (primary: boolean) => setsOf(cut, primary) / setsOf(session.exercises, primary);
          assert(share(true) >= share(false), `Main lifts keep the larger share of their sets at ${available} minutes (${where})`);
          assert(cut.every((e, i) => e.restSeconds !== 0 || cut[i + 1]?.orderCode?.[0] === e.orderCode?.[0]), `No exercise is left without rest (${where})`);
        }
      }
    }
  }
  for (const split of ['Push', 'Pull', 'Legs', 'Upper'] as const) {
    for (const week of [2, 3, 4, 5]) {
      const minutes = sessionMinutesLeft(generateSmartWorkoutSession(split, [], SEED_EXERCISES, 'Normal', week));
      assert(minutes >= SESSION_LENGTH.minMinutes && minutes <= SESSION_LENGTH.maxMinutes, `${split} day off a plan takes 45–60 minutes in week ${week} (${minutes})`);
    }
  }

  // Logged sets are never cut.
  const started = { ...first, exercises: first.exercises.map((e, i) => (i === first.exercises.length - 1 ? { ...e, sets: e.sets.map((st) => ({ ...st, completed: true })) } : e)) };
  const cutLate = trimSessionToMinutes(started.exercises, 10);
  const lastId = first.exercises[first.exercises.length - 1].id;
  assert(cutLate.find((e) => e.id === lastId)?.sets.length === first.exercises[first.exercises.length - 1].sets.length, 'Logged sets stay when a workout is cut');

  assert(
    minutesAvailableIn('i only have 30 minutes') === 30 && minutesAvailableIn('I have half an hour') === 30 && minutesAvailableIn('just 25 min today') === 25 && minutesAvailableIn('got an hour') === 60 && minutesAvailableIn('rest 3 minutes') === undefined,
    'The minutes available are read from the athlete\'s words'
  );
}
