/**
 * The gold standard: what each release use case must do for the athlete, and a check that does it in the
 * real app at phone size (scripts/qaDriver.mjs). Screens that render are not enough: every check here acts,
 * then reads what changed on screen and in saved data.
 *
 *   npm run qa:gold            # every use case
 *   npm run qa:gold -- UC2 UC6 # only these
 *   npm run qa:gold -- UC2.4   # one standard
 *   QA_GOLD_DAY=Thu npm run qa:gold   # every phone's clock starts on the next Thursday (today, if it is one)
 *
 *   QA_GOLD_PICTURES=1 npm run qa:gold # take every picture again, after a screen changed
 *
 * Prints a score per use case. A full run writes docs/quality/gold-standard.md and gold-standard.json, which the
 * design system's Use cases page shows with a picture of each one (docs/quality/gold/). Add a standard here for every bug an athlete could meet; never loosen one to make it pass.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { gitState, writeQaStatus } from './qa.mjs';
import { launchBrowser } from './cdpBrowser.mjs';
import { openPhone } from './qaDriver.mjs';

const PORT = Number(process.env.QA_GOLD_PORT || 5177);
const BASE = `http://127.0.0.1:${PORT}`;
const PARALLEL = 4;

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** Days from now to the next `weekday` (0 when it is today). */
const daysUntil = (weekday) => (WEEKDAYS.indexOf(weekday) - new Date().getDay() + 7) % 7;
const CLOCK = process.env.QA_GOLD_DAY;
if (CLOCK && !WEEKDAYS.includes(CLOCK)) throw new Error(`QA_GOLD_DAY is one of ${WEEKDAYS.join(', ')}`);

const ok = (cond, message) => {
  if (!cond) throw new Error(message);
};
const num = (t) => parseFloat(String(t).replace(/,/g, ''));
const at = (scenario, tab = 'train') => `${BASE}/?scenario=${scenario}&tab=${tab}`;
const inTable = (name) => ({ within: `[role="table"][aria-label="${name.replace(/"/g, '\\"')} sets" i]` });
const days = (n) => n; // p.later(days(2)) reads as what it does

/* ---- What an athlete does, in their words ------------------------------------------------------------- */

async function onboard(p, { goal = 'Build Muscle', home = false, on = ['Mon', 'Wed', 'Fri'], lifted = '1–3 years' } = {}) {
  await p.choose(goal);
  await p.press('Build my program');
  if (home) {
    await p.choose('Home');
    await p.press('Gym');
  }
  for (const d of on) await p.choose(d, { settle: 150 });
  await p.choose(lifted);
  await p.press('Start my first workout', { settle: 2500 });
}

const skipRest = async (p) => {
  if (await p.has('Minimise rest timer')) await p.press('Minimise rest timer');
};

/** Types reps or weight into a set, as on a phone keypad. */
async function setValue(p, exercise, set, field, value) {
  const label = await p.q(`[...(document.querySelector(${JSON.stringify(inTable(exercise).within)})?.querySelectorAll('input') ?? [])].map((i) => i.getAttribute('aria-label')).find((l) => l.startsWith(${JSON.stringify(`${set} `)}) && ${field === 'weight' ? '/weight/i' : field === 'reps' ? '/repetitions|seconds/i' : '/reserve|in the tank/i'}.test(l))`);
  ok(label, `No ${field} field for ${exercise} ${set}`);
  await p.type(label, value, inTable(exercise));
}

/** Marks every set done, optionally with the reps to log for each. */
async function logAll(p, { reps, exercises } = {}) {
  let logged = 0;
  for (const name of exercises ?? (await p.tables())) {
    for (const s of await p.sets(name)) {
      if (reps && !/warm/i.test(s.set)) await setValue(p, name, s.set, 'reps', reps(name, s));
      await skipRest(p);
      await p.press(`Complete ${s.set.toLowerCase()}`, { ...inTable(name), settle: 250 });
      logged += 1;
    }
  }
  return logged;
}

async function finish(p) {
  await skipRest(p);
  await p.press('Finish workout', { settle: 2500 });
}

async function trainAndFinish(p, opts) {
  const logged = await logAll(p, opts);
  await finish(p);
  return logged;
}

/** Marks every set done without pressing each one (UC2.1 presses them), and finishes: for checks about what comes after. */
async function quickFinish(p) {
  const n = await p.evaluate(`(async () => { let n = 0; for (let b; (b = [...document.querySelectorAll('[role="table"] button')].find((e) => /^Complete /.test(e.getAttribute('aria-label') || ''))); n++) { b.click(); await new Promise((r) => setTimeout(r, 25)); if (n > 80) break; } return n; })()`);
  p.steps.push(`Log all ${n} sets`);
  await p.wait(400);
  await finish(p);
  await closeFinish(p);
}

const closeFinish = async (p) => {
  if (await p.has('Done')) await p.press('Done', { settle: 1000 });
};

/** The week strip: each day, whether it is today, and what it holds. */
const weekStrip = async (p) =>
  (await p.controls()).map((c) => /: (sun|mon|tue|wed|thu|fri|sat)(, today)?: (.+)/i.exec(c)).filter(Boolean)
    .map(([, day, today, holds]) => ({ day: day.toLowerCase(), today: !!today, workout: /workout/i.test(holds) }));

/** Closes the app and opens it on the next day the week strip has a workout, as an athlete who trains on their days does. */
async function nextTrainingDay(p) {
  for (let i = 0; i < 7; i++) {
    await p.later(days(1), `${BASE}/`);
    if ((await weekStrip(p)).find((d) => d.today)?.workout) return;
  }
  throw new Error('No workout on any of the next 7 days');
}

const snapshot = async (p) => Object.fromEntries(await Promise.all((await p.tables()).map(async (t) => [t, await p.sets(t)])));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** Every card's target line gives the weight and reps of the set table under it, at this moment. */
const linesMatchTables = async (p, where) => {
  const cards = await p.evaluate(`[...document.querySelectorAll('[role="table"]')].map((t) => ({ name: t.getAttribute('aria-label').replace(/ sets$/, ''), text: (t.closest('.wk-card') ?? t.parentElement).innerText }))`);
  let read = 0;
  for (const c of cards) {
    const m = /(?:keep|drop to|step up to|first workout back:)\s+([\d.]+)\s*(?:kg|lb)\s+(?:and aim )?for (\d+) reps/i.exec(c.text);
    if (!m) continue;
    read++;
    const set = (await p.sets(c.name)).filter((s) => /^Set/.test(s.set));
    ok(set.some((s) => s.weight === m[1]) && set.some((s) => s.reps === m[2]), `${where}, ${c.name}: says ${m[1]} for ${m[2]}; table has ${set.map((s) => `${s.weight}×${s.reps}`).join(', ')}`);
  }
  return read;
};
const openSettings = async (p, section) => {
  await p.press('Profile and settings');
  await p.press(section);
};
const ask = async (p, text) => {
  await p.type('Message your coach', text);
  const before = (await p.front()).length;
  await p.press('Send message', { settle: 800 });
  // The reply types itself out: wait until the words stop changing.
  let last = '';
  let still = 0;
  for (let i = 0; i < 60 && still < 4; i++) {
    const now = await p.front();
    still = now === last && now.length > before ? still + 1 : 0;
    last = now;
    await p.wait(300);
  }
  // The chat's own header, with Close, stays put however long the conversation gets.
  const top = await p.evaluate(`(() => { const s = document.querySelector('.wk-chat-sheet'); const h = document.getElementById('ai-coach-title'); return s && h ? h.getBoundingClientRect().top - s.getBoundingClientRect().top : 0; })()`);
  ok(top >= 0, `The chat's header slid ${Math.round(-top)} px off the top`);
  const from = last.lastIndexOf(text);
  return last.slice(from + text.length);
};
const openCoach = async (p) => {
  await p.press('Open Treise AI coach', { settle: 1200 });
  if (await p.has('Not now')) await p.press('Not now');
};
/** Nutrition on a phone already unlocked for it (nutritionAccess.ts); the link's code is never in the repo. */
const openNutrition = async (open, opts, profile = {}) => {
  const p = await open(at('mid-plan-normal'), opts);
  // Without an age there is nothing to work a target out from, unless a check asks for one.
  await p.evaluate(`(() => {
    localStorage.setItem('treise_nutrition_phone_v1', JSON.stringify({ unlocked: true }));
    const d = JSON.parse(localStorage.getItem('treise_profile_v3'));
    localStorage.setItem('treise_profile_v3', JSON.stringify({ ...d, goalPhase: 'Cut / Recomp', ageEntered: false, ...${JSON.stringify(profile)} }));
  })()`);
  await p.goto(`${BASE}/?tab=nutrition`, 2500);
  return p;
};
const planCounts = (w) => w.exercises.map((e) => `${e.exerciseId}:${e.sets.filter((s) => !s.isWarmup).length}`);

/* ---- The standard -------------------------------------------------------------------------------------- */

/** One standard: what must be true for the athlete (`good`) and the check that proves it. */
export const STANDARD = [
  {
    id: 'UC1', title: 'Start: onboarding to first workout',
    goal: 'In under a minute a new athlete is looking at a first workout built from their own answers, with nothing invented.',
    standards: [
      { good: 'In the iPhone app, Apple Health is the third step, and tapping Connect twice never skips it.', async check(open) {
        const p = await open(at('fresh-onboarding'), { iphone: true });
        await p.until(() => p.evaluate(`!!document.querySelector('[aria-label="Step 1 of 3"]')`), 8000, 'three onboarding steps');
        await p.press('Build my program');
        await p.press('It varies');
        await p.press('Continue', { settle: 900 });
        ok(!(await p.has('Not now')), 'Not now shows before Apple’s own question');
        const spot = await p.press('Connect Apple Health', { settle: 400 });
        ok((await p.evaluate('window.__healthAsked')) === 1, 'Apple Health was not asked for');
        for (const type of ['mousePressed', 'mouseReleased']) await p.cdp('Input.dispatchMouseEvent', { type, x: spot.x, y: spot.y, button: 'left', clickCount: 1 });
        await p.wait(600);
        ok(await p.has('Connect Apple Health'), 'A second tap in the same place skipped Apple Health');
        ok(await p.has('Not now'), 'No way on without Apple Health once asked');
        await p.keep();
      } },
      { good: 'The first workout takes at most 8 taps, and every chosen answer shapes it.', covers: ['complete_onboarding'], async check(open) {
        const p = await open(at('fresh-onboarding'));
        await onboard(p);
        ok(p.presses <= 8, `${p.presses} taps`);
        const profile = await p.savedJson('treise_profile_v3');
        const t = await p.tables();
        ok(t.length >= 4, `First workout has ${t.length} exercises`);
        ok(/week 1/i.test(await p.text()), 'The first workout does not say it is week 1');
        ok(profile.goalPhase === 'Lean Bulk', `Goal saved as ${profile.goalPhase}`);
        // Today can hold the first workout whatever day it is; every other training day is one they chose.
        const opensOnWorkout = async (phone) => {
          const signedUp = WEEKDAYS[phone.now().getDay()];
          const week = await weekStrip(phone);
          const on = week.filter((d) => d.workout);
          ok((await phone.tables()).length >= 4 && on.some((d) => d.today), `Signing up on a ${signedUp} does not open on a workout`);
          ok(on.filter((d) => !d.today).every((d) => ['mon', 'wed', 'fri'].includes(d.day)) && on.length >= 2, `Chose Mon, Wed, Fri on a ${signedUp}; the week shows ${on.map((d) => d.day).join(', ')}`);
          const saved = await phone.savedJson('treise_profile_v3');
          ok(saved.habitAnchor.preferredDays.join() === 'Mon,Wed,Fri', `The days chosen became ${saved.habitAnchor.preferredDays.join(', ')}`);
          ok(!(await phone.savedJson('treise_workouts_v3'))?.length, 'Signing up logged a workout');
        };
        await opensOnWorkout(p);
        for (const day of WEEKDAYS.filter((d) => d !== WEEKDAYS[p.now().getDay()])) {
          const other = await open(at('fresh-onboarding'), { day: daysUntil(day) });
          await onboard(other);
          await opensOnWorkout(other);
        }
      } },
      { good: 'A missed question says what is missing and keeps the answers already given.', async check(open) {
        const p = await open(at('fresh-onboarding'));
        await p.press('Build my program');
        await p.choose('Mon');
        await p.press('Start my first workout');
        ok(/at least 2 days/i.test(await p.front()), 'Nothing says more days are needed');
        await p.choose('Wed');
        await p.choose('New');
        await p.press('Start my first workout', { settle: 2500 });
        ok((await p.tables()).length >= 4, 'Answering the question did not start the workout');
      } },
      { good: 'Home with no kit gives only exercises that need no kit, each once.', async check(open) {
        const p = await open(at('fresh-onboarding'));
        await onboard(p, { home: true });
        const t = await p.tables();
        ok(t.length >= 3, `Only ${t.length} exercises`);
        const kit = (await p.savedJson('treise_active_workout_v3')).exercises.filter((e) => e.equipment !== 'bodyweight').map((e) => `${e.name} (${e.equipment})`);
        ok(!kit.length, `Needs kit: ${kit.join(', ')}`);
        ok(new Set(t).size === t.length, `Repeated exercise: ${t.join(', ')}`);
      } },
      { good: 'Before anything is logged, no estimated max, level or trend is shown as if measured.', async check(open) {
        const p = await open(at('fresh-onboarding'));
        await onboard(p);
        ok(!/estimated max: \d/i.test(await p.text()), 'The workout shows an estimated max with nothing logged');
        await p.press('Progress tab');
        const t = await p.text();
        ok(!/(novice|untrained|intermediate|advanced) [IV]+/i.test(t), 'Progress shows a strength level with nothing logged');
        ok(!/kg a week/i.test(t), 'Progress shows a weight trend with no weigh-ins');
      } },
      { good: 'An athlete’s own spreadsheet becomes their program, at their own weights, after they confirm.', covers: ['import_program'], async check(open) {
        const p = await open(at('fresh-onboarding'));
        await p.press('Import my program or log');
        await p.press('A program spreadsheet');
        await p.upload('Choose training program file', 'block.csv', 'Day,Exercise,Sets,Reps,Weight\n1,Squat,3,5,100 kg\n1,Bench Press,3,8,\n2,Deadlift,3,5,120 kg\n2,Barbell Row,3,8,\n');
        ok(!(await p.savedJson('treise_profile_v3'))?.customPlans?.length, 'Saved before the athlete confirmed');
        await p.press('Import program', { settle: 2500 });
        const sets = await p.sets('Barbell back squat');
        ok(sets?.filter((s) => /^Set/.test(s.set)).every((s) => s.weight === '100' && s.reps === '5') && sets.length >= 3, `Squat reads ${JSON.stringify(sets)}`);
      } },
      { good: 'An imported workout log sets the first weights, so there is no calibration week.', covers: ['import_history'], async check(open) {
        const p = await open(at('fresh-onboarding'));
        const rows = [40, 33, 26, 19, 12, 5].flatMap((ago, i) => {
          const d = new Date(p.now() - ago * 864e5);
          const when = `${d.getDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()]} ${d.getFullYear()}, 18:00`;
          return [0, 1, 2].flatMap((s) => [`"Full",${JSON.stringify(when)},${JSON.stringify(when)},"Squat (Barbell)",${s},normal,${100 + i * 2.5},8`, `"Full",${JSON.stringify(when)},${JSON.stringify(when)},"Bench Press (Barbell)",${s},normal,${60 + i},8`]);
        });
        await p.press('Import my program or log');
        await p.press('My workout log');
        await p.upload('Choose training history export file', 'hevy.csv', `title,start_time,end_time,exercise_title,set_index,set_type,weight_kg,reps\n${rows.join('\n')}\n`);
        await p.wait(2000);
        ok((await p.has('Mon')) || (await p.tables()).length > 0, `After the import: ${(await p.front()).slice(0, 200)}`);
        if (await p.has('Start my first workout')) {
          for (const d of ['Mon', 'Wed', 'Fri']) await p.choose(d, { settle: 150 });
          if (await p.has('3+ years')) await p.choose('3+ years');
          await p.press('Start my first workout', { settle: 2500 });
        }
        const w = await p.savedJson('treise_workouts_v3');
        ok(w.length === 6, `${w.length} of 6 workouts imported`);
        ok(!/finds your starting weights/i.test(await p.text()), 'Still asks for a calibration week');
        const squat = (await p.sets('Barbell back squat')) ?? [];
        const top = Math.max(0, ...squat.filter((s) => /^Set/.test(s.set)).map((s) => num(s.weight)));
        ok(top >= 95 && top <= 130, `Squat starts at ${top} kg after logging 112.5 kg for 8`);
      } },
    ],
  },
  {
    id: 'UC2', title: 'Train today: targets, logging, finish',
    goal: 'Between sets, with one hand, the athlete sees the next set, logs it in one tap and never loses it.',
    standards: [
      { good: 'Every set logs in one tap where it is drawn: nothing covers it or the Finish button, even while the rest timer runs.', async check(open) {
        const p = await open(at('mid-plan-normal'));
        const tables = await p.tables();
        for (const name of tables) for (const s of await p.sets(name)) await p.press(`Complete ${s.set.toLowerCase()}`, { ...inTable(name), settle: 250 });
        await p.press('Finish workout', { settle: 2000 });
        ok(/workout finished/i.test(await p.front()), 'The finish screen did not open');
      } },
      { good: 'A logged set survives closing the app, and one tap undoes it.', covers: ['log_workout_set'], async check(open) {
        const p = await open(at('mid-plan-normal'));
        const [name] = await p.tables();
        await setValue(p, name, 'Set 1', 'reps', 11);
        await p.press('Complete set 1', inTable(name));
        await p.goto(`${BASE}/`);
        ok(await p.has('Mark set 1 not done', inTable(name)), 'The logged set was lost when the app closed');
        ok((await p.sets(name))[0].reps === '11', `Reps came back as ${(await p.sets(name))[0].reps}`);
        await skipRest(p);
        await p.press('Mark set 1 not done', inTable(name));
        ok(await p.has('Complete set 1', inTable(name)), 'The set could not be undone');
      } },
      { good: 'The finish screen’s sets and volume are exactly what was logged, and agree with each lift’s own line.', async check(open) {
        const p = await open(at('primed-progression'));
        const logged = await trainAndFinish(p);
        const t = await p.front();
        const last = (await p.savedJson('treise_active_workout_v3'));
        const all = (await p.savedJson('treise_workouts_v3')).concat(last?.completed ? [last] : []);
        const w = all.filter((x) => x.completed).sort((a, b) => (b.completedAt ?? b.date).localeCompare(a.completedAt ?? a.date))[0];
        const working = w.exercises.flatMap((e) => e.sets.filter((s) => s.completed && !s.isWarmup));
        const shown = num(/SETS\s+([\d,]+)/i.exec(t)?.[1]);
        ok(shown === working.length, `Finish says ${shown} sets; ${working.length} working sets were logged (${logged} with warm-ups)`);
        await closeFinish(p);
        const cut = await p.evaluate(`[...document.querySelectorAll('[aria-label="Dismiss notification"]')].flatMap((b) => { const c = b.closest('.wk-card'); const edge = c.getBoundingClientRect().right; return [...c.querySelectorAll('span, p')].filter((e) => e.getBoundingClientRect().right > edge + 1).map((e) => e.innerText); })`);
        ok(!cut.length, `Runs off its notification: “${cut[0]}”`);
        const page = await p.text();
        const moved = /moved up to/i.test(page);
        ok(!(moved && /stayed at (their|the) current level/i.test(t + page)), 'Says the weights stayed the same while a lift says it moved up');
      } },
      { good: 'Finishing keeps the workout even if the app closes before Done is pressed.', covers: ['finish_workout'], async check(open) {
        const p = await open(at('mid-plan-normal'));
        const before = (await p.savedJson('treise_workouts_v3')).filter((w) => w.completed).length;
        await trainAndFinish(p);
        await p.goto(`${BASE}/`);
        await p.later(days(1), `${BASE}/`);
        const after = (await p.savedJson('treise_workouts_v3')).filter((w) => w.completed).length;
        ok(after === before + 1, `${after - before} workouts saved`);
        ok(!/18\/18/.test(await p.text()), 'The finished workout is offered again');
      } },
      { good: 'Stopping part-way saves what was done and counts nothing else.', async check(open) {
        const p = await open(at('mid-plan-normal'));
        const [first] = await p.tables();
        const n = await logAll(p, { exercises: [first] });
        await finish(p);
        const confirm = (await p.controls()).map((c) => c.replace(/^\w+: /, '')).find((c) => /^(finish|end|save)/i.test(c) && !/sets logged/i.test(c));
        if (!/workout finished/i.test(await p.front()) && confirm) await p.press(confirm, { settle: 2000 });
        const t = await p.front();
        ok(/workout finished/i.test(t), `Finishing early shows: ${t.slice(0, 160)}`);
        ok(num(/SETS\s+([\d,]+)/i.exec(t)?.[1]) === n, `Says ${/SETS\s+([\d,]+)/i.exec(t)?.[1]} sets after ${n} were logged`);
      } },
      { good: 'An exercise is never in the same workout twice, wherever the athlete trains.', async check(open) {
        const p = await open(at('mid-plan-normal'));
        for (const place of ['Home', 'Bodyweight / No equipment', 'Gym']) {
          await p.press('Workout options');
          await p.press(place, { settle: 1200 });
          const t = await p.tables();
          ok(new Set(t).size === t.length, `${place} repeats ${t.filter((n, i) => t.indexOf(n) !== i).join(', ')}`);
        }
      } },
      { good: 'An exercise added today starts at a weight from the athlete’s own lifts, logs like any other, and leaves the program alone.', covers: ['modify_workout_exercises'], async check(open) {
        const p = await open(at('mid-plan-normal'));
        const before = await p.tables();
        const plan = (await p.savedJson('treise_profile_v3')).programOverrides ?? [];
        await p.press('Workout options');
        await p.press('Add exercise', { settle: 1000 });
        await p.type('Search exercises', 'seated leg curl');
        await p.press('Seated leg curl', { settle: 1200 });
        const after = await p.tables();
        ok(after.length === before.length + 1, `${after.length - before.length} exercises added`);
        const added = after.find((n) => !before.includes(n));
        ok((await p.sets(added)).some((s) => num(s.weight) > 0), `${added} has no starting weight, though it has been logged before`);
        await p.press('Complete set 1', inTable(added));
        await p.keep();
        ok(same(plan, (await p.savedJson('treise_profile_v3')).programOverrides ?? []), 'The plan changed too');
      } },
      { good: '“Last workout” opens the most recent one, and a number corrected there is corrected everywhere.', covers: ['edit_past_workout'], async check(open) {
        const p = await open(at('mid-plan-normal'));
        const list = (await p.savedJson('treise_workouts_v3')).filter((w) => w.completed);
        const latest = list.reduce((a, b) => ((b.completedAt ?? b.date) > (a.completedAt ?? a.date) ? b : a));
        await p.press('Workout options');
        await p.press('Last workout', { settle: 1000 });
        const shown = await p.front();
        const [, month, day] = latest.date.split('-').map(Number);
        ok(shown.toLowerCase().includes(latest.name.toLowerCase()) && shown.includes(`${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][month - 1]} ${day}`), `The last workout was ${latest.name} on ${latest.date}. It opened: ${shown.slice(0, 60).replace(/\s+/g, ' ')}`);
        await p.press('Edit logged workout');
        const lift = latest.exercises[0];
        await p.type(`${lift.name} set 1 weight`, '200');
        await p.press('Save changes', { settle: 1200 });
        const saved = (await p.savedJson('treise_workouts_v3')).find((w) => w.id === latest.id);
        ok(saved.exercises[0].sets.some((s) => s.actualWeightKg === 200), 'The correction was not saved');
        await p.goto(at('mid-plan-normal', 'analytics').replace('scenario=mid-plan-normal&', ''));
        ok(/200/.test((await p.controls()).filter((c) => /personal best/i.test(c)).join()), 'Personal bests still show the old number');
        await p.keep();
      } },
      { good: 'A note stays with its exercise: it is there after closing the app and the next time the exercise comes round.', covers: ['update_exercise_note'], async check(open) {
        const p = await open(at('mid-plan-normal'));
        const [name] = await p.tables();
        await p.press(`More options for ${name}`);
        await p.press('Add note');
        await p.type('Exercise notes', 'Seat on 4');
        await p.goto(`${BASE}/`);
        const shows = async () => (await p.evaluate(`document.body.innerText + [...document.querySelectorAll('textarea')].map((t) => t.value).join(' ')`)).includes('Seat on 4');
        ok(await shows(), 'The note was lost when the app closed');
        await p.keep();
        for (let i = 0; i < 4; i++) {
          await quickFinish(p);
          await nextTrainingDay(p);
          if ((await p.tables()).includes(name)) break;
        }
        ok((await p.tables()).includes(name), `${name} did not come round again`);
        ok(await shows(), `The note is gone the next time ${name} comes round`);
      } },
      { good: 'Rest starts by itself after a set in place of the tabs (Treise stays), says what is next, keeps time while the app is closed, and shrinks to a ring in place of the Workout icon that opens it again, or leads back to the workout from another screen.', async check(open) {
        const p = await open(at('mid-plan-normal'));
        const [name] = await p.tables();
        await p.press('Complete set 1', inTable(name));
        const left = async () => { const m = /(\d+):(\d\d)/.exec((await p.evaluate(`document.querySelector('[aria-label="Rest timer"]')?.innerText ?? ''`))); return m ? num(m[1]) * 60 + num(m[2]) : null; };
        const first = await left();
        ok(first > 30, 'Rest did not start');
        ok(/next: .*set 2/i.test(await p.text()), 'Rest does not say what is next');
        await p.keep();
        await p.goto(`${BASE}/`, 5000);
        const second = await left();
        ok(second !== null && second <= first - 4, `Rest was at ${first}s, and ${second}s after the app was closed for 5s`);
        ok(!(await p.has('Program tab')) && (await p.has('Open Treise AI coach')), 'The rest timer does not take the tabs\' place beside Treise');
        await p.press('Minimise rest timer');
        ok((await left()) === null && (await p.has('Program tab')), 'Minimising the rest timer does not bring the tabs back');
        const ringOnWorkout = async () => (await p.controls()).some((c) => /workout tab, rest \d+:\d\d left/.test(c));
        ok(await ringOnWorkout(), 'The minimised rest timer is not a ring in place of the Workout icon');
        await p.press('Program tab');
        ok((await left()) === null && (await ringOnWorkout()), 'On another screen the rest timer is not the ring on the Workout tab');
        await p.press('Workout tab');
        ok((await p.tables()).includes(name), 'Tapping the ring from another screen does not go back to the workout');
        await p.press('Workout tab');
        ok((await left()) !== null, 'Tapping the ring on the Workout screen does not open the rest timer again');
      } },
      { good: 'The next set\'s number is circled in the rest timer\'s blue, and tapping what is next in the rest timer scrolls the workout to it.', async check(open) {
        const p = await open(at('mid-plan-normal'));
        const [name] = await p.tables();
        const circled = () => p.evaluate(`[...document.querySelectorAll('[aria-label$=", next"]')].map((e) => e.closest('section')?.getAttribute('aria-label') + ': ' + e.getAttribute('aria-label')).join(' | ')`);
        ok((await circled()).toLowerCase() === `${name}: set 1, next`.toLowerCase(), `Before the first set the circle is on ${await circled()}`);
        await p.press('Complete set 1', inTable(name));
        ok((await circled()).toLowerCase() === `${name}: set 2, next`.toLowerCase(), `After set 1 the circle is on ${await circled()}`);
        await p.evaluate(`window.scrollTo(0, document.body.scrollHeight)`);
        await p.evaluate(`document.querySelector('[aria-label="Rest timer"] button[aria-label$="Show it in the workout"]')?.click()`);
        await new Promise((r) => setTimeout(r, 1200));
        const top = await p.evaluate(`(() => { const s = [...document.querySelectorAll('section[id^="exercise-"]')].find((e) => e.getAttribute('aria-label').toLowerCase() === ${JSON.stringify(name.toLowerCase())}); const d = document.querySelector('.wk-sticky-dock'); return s ? Math.round(s.getBoundingClientRect().top - (d ? d.getBoundingClientRect().bottom : 0)) : null; })()`);
        ok(top !== null && top >= 0 && top < 40, `Tapping what is next left ${name} ${top}px below the workout bar at the top`);
      } },
      { good: 'Any workout of the week can be done first; the one it replaces stays in the week.', covers: ['start_workout'], async check(open) {
        const p = await open(at('mid-plan-normal', 'program'));
        await p.press('Lower body B, later this week', { settle: 1500 });
        ok(/lower body b/i.test(await p.text()) && (await p.tables()).some((n) => /leg press/i.test(n)), `Opened ${(await p.tables()).join(', ')}`);
        await p.keep();
        await quickFinish(p);
        await p.press('Program tab');
        const controls = (await p.controls()).join('\n');
        ok(/lower body b, completed/i.test(controls), 'Lower body B does not count as done');
        ok(/upper body b, up next/i.test(controls), 'Upper body B is no longer next');
        await nextTrainingDay(p);
        ok((await p.tables()).some((n) => /incline dumbbell press/i.test(n)), `The next workout is ${(await p.tables()).join(', ')}`);
      } },
    ],
  },
  {
    id: 'UC3', title: 'Next session: weights, reps and sets move correctly',
    goal: 'What the athlete logs today is what their next targets are built from, and the card says why.',
    standards: [
      { good: 'Reaching the top of the rep range raises the weight next time; “Prev” shows what was really lifted.', async check(open) {
        const p = await open(at('fresh-onboarding'));
        await onboard(p, { lifted: '3+ years' });
        const before = await p.sets('Barbell back squat');
        await trainAndFinish(p, { reps: (name) => (/squat/i.test(name) ? 10 : 8) });
        await closeFinish(p);
        // Full body A comes round again after Full body B.
        await nextTrainingDay(p);
        await trainAndFinish(p);
        await closeFinish(p);
        await nextTrainingDay(p);
        const next = await p.sets('Barbell back squat');
        ok(next, `No squat in the third workout: ${(await p.tables()).join(', ')}`);
        const was = Math.max(...before.map((s) => num(s.weight) || 0));
        const now = Math.max(...next.map((s) => num(s.weight) || 0));
        ok(now > was, `Squat stays at ${now} kg after every set reached the top of the range at ${was} kg`);
        ok(new RegExp(`${String(was).replace('.', '\\.')}\\s*×\\s*10`).test(await p.text()), `“Prev” does not show ${was}×10`);
      } },
      { good: 'Falling short never raises the weight.', async check(open) {
        const p = await open(at('mid-plan-normal'));
        const [name] = await p.tables();
        const was = Math.max(...(await p.sets(name)).map((s) => num(s.weight) || 0));
        await logAll(p, { exercises: [name], reps: () => 5 });
        await logAll(p, { exercises: (await p.tables()).slice(1) });
        await finish(p);
        await closeFinish(p);
        let found;
        for (let i = 0; i < 4 && !found; i++) {
          await p.later(days(2), `${BASE}/`);
          if ((await p.tables()).includes(name)) found = await p.sets(name);
          else {
            await trainAndFinish(p);
            await closeFinish(p);
          }
        }
        ok(found, `${name} did not come round again in four workouts`);
        const now = Math.max(...found.map((s) => num(s.weight) || 0));
        ok(now <= was, `${name} went from ${was} to ${now} kg after missing its reps`);
      } },
      { good: 'After a month off, nothing is heavier than last time and the program is where it was left.', async check(open) {
        const p = await open(at('mid-plan-normal'));
        const before = await snapshot(p);
        await p.later(days(30), `${BASE}/`);
        const after = await snapshot(p);
        ok(same(Object.keys(before), Object.keys(after)), `A different workout is waiting: ${Object.keys(after).join(', ')}`);
        const heavier = Object.keys(after).filter((n) => Math.max(...after[n].map((s) => num(s.weight) || 0)) > Math.max(...before[n].map((s) => num(s.weight) || 0)));
        ok(!heavier.length, `Heavier after a month off: ${heavier.join(', ')}`);
        ok(/first (workout|session) (back|in)|\d+ days/i.test(await p.text()), 'Nothing says this is the first workout back');
      } },
      { good: 'The card’s target line matches the set table under it.', async check(open) {
        for (const sc of ['mid-plan-normal', 'primed-progression', 'imperial-lb']) {
          const p = await open(at(sc));
          ok(await linesMatchTables(p, sc), `${sc}: no card says what to lift`);
        }
      } },
      { good: 'When the program moves to a new phase, the workout changes the way Program said it would.', async check(open) {
        const p = await open(at('mid-plan-normal'));
        const weeks = {};
        const read = async () => {
          const w = await p.savedJson('treise_active_workout_v3');
          const work = w.exercises.flatMap((e) => e.sets.filter((s) => !s.isWarmup));
          return { name: w.name, sets: work.length, week: String(Math.ceil(w.programWorkoutNumber / 4)) }; // Lift 4 days: four workouts a week
        };
        for (let i = 0; i < 18; i++) {
          const now = await read();
          if (/upper body b/i.test(now.name)) (weeks[now.week ?? i] ??= now.sets);
          if (now.week === '6') await p.keep();
          if (weeks['6'] !== undefined) break;
          await quickFinish(p);
          await nextTrainingDay(p);
        }
        ok(weeks['4'] && weeks['6'], `Upper body B by week: ${JSON.stringify(weeks)}`);
        ok(weeks['6'] <= weeks['4'] * 0.7, `Week 6 should have about half the sets: ${weeks['6']} against ${weeks['4']} in week 4`);
      } },
    ],
  },
  {
    id: 'UC4', title: 'Swap and location: gym, home, travel',
    goal: 'When the kit or the place changes, the workout still trains the same muscles, and going back loses nothing.',
    standards: [
      { good: 'A swap for today changes today only.', covers: ['swap_exercise'], async check(open) {
        const p = await open(at('mid-plan-normal'));
        const plan = await p.savedJson('treise_profile_v3');
        const [name] = await p.tables();
        await p.press(`More options for ${name}`);
        await p.press('Swap exercise', { settle: 1200 });
        await p.press('Swap for today only', { settle: 1200 });
        ok(!(await p.tables()).includes(name), `${name} is still there`);
        const after = await p.savedJson('treise_profile_v3');
        ok(same(plan.programOverrides ?? [], after.programOverrides ?? []), 'The plan changed too');
      } },
      { good: 'A permanent swap is saved to the program, listed on Program, and one tap there puts the exercise back.', async check(open) {
        const p = await open(at('mid-plan-normal'));
        const before = await p.tables();
        await p.press(`More options for ${before[0]}`);
        await p.press('Swap exercise', { settle: 1200 });
        await p.press('Swap permanently in program', { settle: 1200 });
        const after = await p.savedJson('treise_profile_v3');
        ok((after.programOverrides ?? []).length >= 1, 'Nothing was saved to the plan');
        await p.press('Program tab');
        await p.press('Remove change: ', { settle: 1200 });
        await p.press('Workout tab');
        ok(same(await p.tables(), before), `Undo left ${(await p.tables()).join(', ')}`);
        ok(!((await p.savedJson('treise_profile_v3')).programOverrides ?? []).length, 'Undo left the change in the plan');
      } },
      { good: 'Home uses only the kit the athlete has, and Gym brings the original workout back exactly.', covers: ['switch_location'], async check(open) {
        const p = await open(at('mid-plan-normal'));
        const before = await snapshot(p);
        await p.press('Workout options');
        await p.press('Home', { settle: 1200 });
        const home = await p.tables();
        ok(!home.some((n) => /barbell|cable|machine|leg press/i.test(n)), `Home needs gym kit: ${home.join(', ')}`);
        await p.press('Workout options');
        await p.press('Gym', { settle: 1200 });
        ok(same(await snapshot(p), before), 'Going back to the gym changed the workout');
      } },
      { good: 'Changing place part-way keeps the sets already logged.', async check(open) {
        const p = await open(at('mid-plan-normal'));
        const [name] = await p.tables();
        await p.press('Complete set 1', inTable(name));
        await skipRest(p);
        // A personal best message sits over the top of the page for 5 seconds unless it is closed.
        if (await p.has('Dismiss notification', { anywhere: true })) await p.press('Dismiss notification', { anywhere: true });
        await p.press('Workout options');
        await p.press('Bodyweight / No equipment', { settle: 1200 });
        const a = await p.savedJson('treise_active_workout_v3');
        ok(a.exercises.flatMap((e) => e.sets).some((s) => s.completed), 'The logged set is gone');
      } },
    ],
  },
  {
    id: 'UC5', title: 'Recovery and readiness',
    goal: 'A bad night changes the advice, never the athlete’s freedom to train.',
    standards: [
      { good: 'Low recovery offers about 5% lighter in one tap and the planned weights back in one more.', covers: ['lighter_day', 'planned_weights'], async check(open) {
        const p = await open(at('amber-shield'));
        const before = await snapshot(p);
        await p.press('Go lighter today', { settle: 1200 });
        const lighter = await snapshot(p);
        for (const [n, sets] of Object.entries(lighter)) {
          const b = Math.max(...before[n].map((s) => num(s.weight) || 0));
          const l = Math.max(...sets.map((s) => num(s.weight) || 0));
          ok(l <= b && l >= b * 0.8, `${n} went from ${b} to ${l} kg`);
        }
        ok(Object.entries(lighter).some(([n, s]) => num(s[0].weight) < num(before[n][0].weight)), 'Nothing got lighter');
        await linesMatchTables(p, 'Lighter');
        const back = (await p.controls()).map((c) => c.replace(/^\w+: /, '')).find((c) => /planned weight|undo|go back/i.test(c));
        ok(back, 'No way back to the planned weights');
        await p.press(back, { settle: 1200 });
        ok(same(await snapshot(p), before), 'The planned weights did not come back exactly');
      } },
      { good: 'Nothing blocks training on tired muscles: the first set logs straight away.', async check(open) {
        const p = await open(at('recovery-gate-blocked'));
        const [name] = await p.tables();
        await p.press(`Complete ${(await p.sets(name))[0].set.toLowerCase()}`, inTable(name));
        ok((await p.savedJson('treise_active_workout_v3')).exercises.flatMap((e) => e.sets).some((s) => s.completed), 'The set was not logged');
      } },
      { good: 'With no watch connected, no sleep, heart rate or readiness number is shown.', async check(open) {
        const p = await open(at('fresh-onboarding'));
        await onboard(p);
        for (const tab of ['Workout tab', 'Program tab', 'Progress tab']) {
          await p.press(tab);
          const t = await p.text();
          const m = /\b(HRV|resting heart rate|sleep|readiness)\b[^\n]*\d/i.exec(t);
          ok(!m, `${tab} shows “${m?.[0]}” with nothing connected`);
        }
      } },
      { good: 'A rest day moves today’s workout on, says what happens next in plain words, and can be taken back.', covers: ['log_rest_day'], async check(open) {
        const p = await open(at('mid-plan-normal'));
        const before = await p.tables();
        await p.press('Workout options');
        await p.press('Log rest day', { settle: 1200 });
        const t = (await p.text()).replace(/\s+/g, ' ');
        ok(/rest day/i.test(t) && !(await p.tables()).length, 'Today is not a rest day');
        ok(!/(hamstrings|quads|glutes|calves|triceps|biceps|shoulders) is /i.test(t), `Wrong grammar: “${/Your [^.]*\./.exec(t)?.[0]}”`);
        ok(!/\d{4}-\d\d-\d\d/.test(t), 'A date is written like a computer’s');
        await p.keep();
        await p.until(async () => !(await p.has('Dismiss notification')), 12000, 'the message to leave');
        await p.press('Workout options');
        await p.press('Train today instead', { settle: 1200 });
        ok(same(await p.tables(), before), 'Today’s workout did not come back');
      } },
      { good: 'Told “I’m training anyway”, the coach steps aside: the workout is there at the planned weights.', covers: ['override_recovery_gate'], async check(open) {
        const p = await open(at('recovery-gate-blocked'));
        const before = await snapshot(p);
        await openCoach(p);
        const reply = await ask(p, 'Train anyway');
        if (await p.has('Train anyway')) await p.press('Train anyway', { settle: 1200 });
        ok(!/can(?:'|’)t|not allowed|must rest/i.test(reply), `Replied: ${reply.slice(0, 200)}`);
        await p.keep();
        await p.press('Close Treise', { settle: 800 });
        ok(same(await snapshot(p), before), 'The workout changed');
        ok(!/muscles still recovering/i.test(await p.text()), 'The workout still warns after the athlete decided');
      } },
    ],
  },
  {
    id: 'UC6', title: 'Program: is it working, where am I, what changes',
    goal: 'In one look: what this week holds, whether the program is working, and one change worth making.',
    standards: [
      { good: 'The Main goal card says the principle of each goal, then its weight pace with one food step; Change goal is in the Program menu.', covers: ['switch_goal_phase'], async check(open) {
        const p = await open(at('mid-plan-normal', 'program'));
        await p.press('Program options');
        ok(!(await p.has('Add custom exercise')), 'The Program menu still offers a custom exercise');
        await p.press('Change goal', { settle: 1000 });
        const lines = { 'Get Lean': /Fat loss comes from a daily calorie deficit combined with heavy, hard sets, spread across \d workouts so you retain muscle\.\s*Body weight (is on track|is (up|down) [\d.]+ kg a week—|is flat)/, 'Stay Lean': /Staying lean comes from eating around maintenance with heavy, hard sets, spread across \d workouts so you keep adding muscle slowly\.\s*Body weight /, 'Build Muscle': /Muscle growth comes from weekly hard sets per muscle group, spread across \d workouts so you recover well\.\s*Body weight / };
        for (const [goal, line] of Object.entries(lines)) {
          await p.press(goal, { settle: 1500 });
          await p.press('Program tab', { settle: 1200 });
          const t = await p.text();
          ok(line.test(t), `${goal}: the goal card does not read principle then pace (${/MAIN GOAL[\s\S]{0,260}/i.exec(t)?.[0].replace(/\s+/g, ' ')})`);
          ok(!/Why this program|Partly on track/.test(t), `${goal}: the goal card still has the old lines`);
          await p.press('Program options');
          await p.press('Change goal', { settle: 1000 });
        }
      } },
      { good: 'How fast weight is changing is the same number on Program, Progress, the goal page and Body.', async check(open) {
        const rate = (t) => [...t.matchAll(/([\d.]+)\s*kg (?:a|per) week/gi)].map((m) => Math.round(num(m[1]) * 10) / 10).filter((n) => n > 0);
        const seen = {};
        let p = await open(at('mid-plan-normal', 'program'));
        seen.Program = rate(await p.text());
        await p.press('Build muscle. Open your main goal');
        seen.Goal = rate(await p.text());
        p = await open(at('mid-plan-normal', 'analytics'));
        seen.Progress = rate(await p.text());
        await p.press('Open weight history');
        seen.Body = rate(await p.text());
        const all = new Set(Object.values(seen).flat());
        ok(all.size === 1, `Weekly rates: ${JSON.stringify(seen)}`);
      } },
      { good: 'Whether lifts are getting stronger has one answer on Progress and the goal page.', async check(open) {
        const p = await open(at('mid-plan-normal', 'analytics'));
        const progress = await p.text();
        await p.press('Build Muscle: ');
        const goal = await p.text();
        const says = /all (\d+) of your main lifts moved up/i.exec(progress);
        const none = /lifts getting stronger\s*:?\s*:?\s*not showing/i.exec(goal.replace(/\n+/g, ' '));
        ok(!(says && none), `Progress: “${says?.[0]}”. Goal page: “${/\d+ of \d+ repeated lifts[^.]*/i.exec(goal)?.[0]}”, not showing yet`);
      } },
      { good: 'Accepting a suggestion changes the program once, says so, lists it, and one tap takes it out.', covers: ['accept_suggestion', 'remove_program_edit'], async check(open) {
        const p = await open(at('mid-plan-normal', 'program'));
        const before = (await p.savedJson('treise_profile_v3')).programOverrides ?? [];
        const card = (await p.controls()).map((c) => c.replace(/^\w+: /, '')).find((c) => /^accept: add 2 sets/i.test(c));
        ok(card, 'No suggestion to add sets');
        await p.press(card, { settle: 400 });
        const said = await p.text();
        await p.wait(800);
        const after = (await p.savedJson('treise_profile_v3')).programOverrides ?? [];
        ok(after.length === before.length + 1, `${after.length - before.length} changes saved`);
        ok(/applied to your program/i.test(said), 'Nothing confirms the change');
        await p.press('Remove change: ', { settle: 1200 });
        ok(same((await p.savedJson('treise_profile_v3')).programOverrides ?? [], before), 'The change is still in the plan');
      } },
      { good: 'A missed workout waits for the next training day; nothing is dropped.', async check(open) {
        const p = await open(at('fresh-onboarding'));
        await onboard(p);
        const first = await p.tables();
        ok(first.length >= 4, `First workout has ${first.length} exercises`);
        // More than a week passes, then the app opens on a training day.
        await p.later(days(8), `${BASE}/`);
        await nextTrainingDay(p);
        ok(same(await p.tables(), first), 'The missed workout was replaced');
        await p.press('Program tab');
        ok(/up next|today/i.test(await p.text()), 'Program does not say what is next');
      } },
      { good: 'Changing program keeps the training history, and the old program’s place.', covers: ['switch_program'], async check(open) {
        const p = await open(at('mid-plan-normal', 'program'));
        const history = (await p.savedJson('treise_workouts_v3')).length;
        const place = async () => /Week \d+/.exec((await p.text()).split('THIS WEEK')[1] ?? '')?.[0];
        const was = await place();
        const change = async (to) => {
          await p.press('Program options');
          await p.press('Change program');
          await p.press(to, { settle: 1500 });
        };
        await change('Switch to Lift 3 days');
        ok((await p.savedJson('treise_workouts_v3')).length === history, 'History changed');
        await change('Switch to Lift 4 days');
        ok((await place()) === was, `Came back at ${await place()}, not ${was}`);
      } },
      { good: 'Finishing the last week starts the next round of the program at today’s weights, with every workout kept.', async check(open) {
        const p = await open(at('mid-plan-normal'));
        let last;
        const names = [];
        for (let i = 0; i < 16; i++) {
          names.push((await p.savedJson('treise_active_workout_v3')).name);
          last = await snapshot(p);
          await quickFinish(p);
          await nextTrainingDay(p);
          if ((await p.savedJson('treise_workouts_v3')).filter((w) => w.completed).length >= 24) break;
        }
        const done = (await p.savedJson('treise_workouts_v3')).filter((w) => w.completed).length;
        ok(done === 24, `${done} workouts after finishing the plan`);
        const w = await p.savedJson('treise_active_workout_v3');
        ok(!w.completed && (await p.tables()).length >= 4, 'Nothing to train after the plan ends');
        ok(Math.max(...w.exercises.flatMap((e) => e.sets.map((s) => s.targetWeightKg ?? 0))) > 20 && last, 'The next round starts with no weights');
        await p.press('Program tab');
        const t = await p.text();
        ok(/week 1\b/i.test(t.split('THIS WEEK')[1] ?? ''), `Program does not start a new week 1: ${(t.split('THIS WEEK')[1] ?? t).slice(0, 80)}`);
        await p.keep();
      } },
      { good: 'Restarting the program asks first, goes back to week 1 and keeps every logged workout.', covers: ['reset_program'], async check(open) {
        const p = await open(at('mid-plan-normal'));
        const count = async () => (await p.savedJson('treise_workouts_v3')).length;
        const had = await count();
        await openCoach(p);
        await ask(p, 'Restart my program');
        ok(!(await p.savedJson('treise_profile_v3')).planCycleStarts || !Object.values((await p.savedJson('treise_profile_v3')).planCycleStarts).some((v) => v === had), 'Restarted without asking');
        await p.keep();
        await p.press('Reset to W', { settle: 1500 });
        await p.press('Close Treise', { settle: 800 });
        await p.press('Program tab');
        ok(/week 1\b/i.test((await p.text()).split('THIS WEEK')[1] ?? ''), 'The plan is not at week 1');
        ok((await count()) === had, 'Workouts were lost');
      } },
      { good: 'The training days picked hold every workout, on Workout and Program alike.', covers: ['update_goals'], async check(open) {
        const p = await open(at('mid-plan-normal', 'program'));
        await p.press('Pick days', { settle: 1000 });
        for (const d of ['Tue', 'Thu', 'Sat', 'Sun']) await p.press(d, { settle: 250 });
        await p.keep();
        await p.later(days(7), `${BASE}/`);
        const on = (await weekStrip(p)).filter((d) => d.workout).map((d) => d.day);
        ok(on.length && on.every((d) => ['tue', 'thu', 'sat', 'sun'].includes(d)), `Workouts fall on ${on.join(', ')}`);
        ok(on.length === 4, `${on.length} of the plan's 4 workouts are in the week`);
      } },
      { good: 'A dismissed suggestion does not come back when the app is opened again.', covers: ['dismiss_suggestion'], async check(open) {
        const p = await open(at('mid-plan-normal', 'program'));
        const offers = async () => (await p.controls()).map((c) => /^button: accept: (.+)/i.exec(c)?.[1]).filter(Boolean);
        const [first] = await offers();
        ok(first, 'No suggestion to dismiss');
        await p.press(`Dismiss: ${first}`, { settle: 900 });
        await p.keep();
        ok(!(await offers()).includes(first), 'It is still offered');
        await p.later(days(1), `${BASE}/?tab=program`);
        ok(!(await offers()).includes(first), 'It came back the next day');
      } },
      { good: 'Every change made to the program can be undone at once, and the program is as it was.', covers: ['clear_program_edits'], async check(open) {
        const p = await open(at('mid-plan-normal', 'program'));
        const overrides = async () => (await p.savedJson('treise_profile_v3')).programOverrides ?? [];
        const before = (await overrides()).length;
        for (let i = 0; i < 2; i++) {
          const card = (await p.controls()).map((c) => /^button: (accept: .+)/i.exec(c)?.[1]).find(Boolean);
          ok(card, 'No suggestion to accept');
          await p.press(card, { settle: 1500 });
        }
        ok((await overrides()).length === before + 2, `${(await overrides()).length - before} changes saved`);
        await p.keep();
        const all = (await p.controls()).map((c) => c.replace(/^\w+: /, '')).find((c) => /(remove|undo|clear|reset) all|original program/i.test(c));
        ok(all, 'No way to undo them all');
        await p.press(all, { settle: 1200 });
        ok((await overrides()).length === 0, `${(await overrides()).length} changes are still in the plan`);
      } },
      { good: 'An exercise of the athlete’s own can be added from Add exercise when the search finds nothing, and trained like any other.', async check(open) {
        const p = await open(at('mid-plan-normal'));
        await p.press('Workout options');
        await p.press('Add exercise', { settle: 1000 });
        await p.type('Search exercises', 'Garage sled row');
        await p.press('Add your own exercise', { settle: 1000 });
        await p.press('Save exercise', { settle: 1500 });
        ok((await p.tables()).some((n) => /garage sled row/i.test(n)), 'It is not in the workout');
        await setValue(p, 'Garage sled row', 'Set 1', 'weight', 40);
        await setValue(p, 'Garage sled row', 'Set 1', 'reps', 10);
        await p.press('Complete set 1', inTable('Garage sled row'));
        await p.keep();
        const w = await p.savedJson('treise_active_workout_v3');
        ok(w.exercises.find((e) => /garage/i.test(e.name))?.sets[0].completed, 'Its set was not logged');
      } },
      { good: 'An imported program can be deleted after asking, and the built-in plan is still there.', covers: ['delete_custom_plan'], async check(open) {
        const p = await open(at('mid-plan-normal', 'program'));
        await p.press('Program options');
        await p.press('Import training program', { settle: 1000 });
        await p.upload('Choose training program file', 'block.csv', 'Day,Exercise,Sets,Reps,Weight\n1,Squat,3,5,100 kg\n1,Bench Press,3,8,\n2,Deadlift,3,5,120 kg\n2,Barbell Row,3,8,\n');
        await p.press('Import program', { settle: 2500 });
        const plans = async () => ((await p.savedJson('treise_profile_v3')).customPlans ?? []).length;
        ok((await plans()) === 1, 'The program was not imported');
        await p.until(async () => !(await p.has('Dismiss notification')), 12000, 'the message to leave');
        await p.press('Program tab');
        await p.press('Program options');
        await p.press('Change program', { settle: 1000 });
        await p.press('Switch to Lift 4 days', { settle: 1500 });
        await p.press('Program options');
        await p.press('Change program', { settle: 1000 });
        await p.keep();
        await p.press('Remove', { settle: 900 });
        ok((await plans()) === 1, 'Deleted without asking');
        const yes = (await p.controls()).map((c) => c.replace(/^\w+: /, '')).find((c) => /^(confirm|delete|remove program|yes)/i.test(c));
        ok(yes, 'Nothing asks');
        await p.press(yes, { settle: 1200 });
        ok((await plans()) === 0, 'The imported program is still there');
        if (await p.has('Close program picker')) await p.press('Close program picker');
        await p.press('Workout tab');
        ok((await p.tables()).length >= 4, 'The built-in plan has no workout');
      } },
    ],
  },
  {
    id: 'UC7', title: 'Progress: strength, body, insights',
    goal: 'The athlete sees whether it is working, from their own logs, with each fact said once.',
    standards: [
      { good: 'A weigh-in shows straight away, and logging again the same day corrects a mistake.', covers: ['log_entry'], async check(open) {
        const p = await open(at('mid-plan-normal', 'analytics'));
        const before = await p.savedJson('treise_biometrics_v3');
        await p.press('Open weight history');
        await p.press('Log weight');
        await p.type('Weight in kilograms', '84.6');
        await p.press('Save weight', { settle: 1200 });
        const after = await p.savedJson('treise_biometrics_v3');
        const today = (list) => list[list.length - 1].bodyweightKg;
        ok(today(after) === 84.6, `Saved as ${today(after)}`);
        ok(/83\.2/.test(await p.text()), 'The 7-day average did not move');
        await p.press('Log weight');
        await p.type('Weight in kilograms', '82.9');
        await p.press('Save weight', { settle: 1200 });
        const fixed = await p.savedJson('treise_biometrics_v3');
        ok(today(fixed) === 82.9 && fixed.length === before.length, `After correcting: ${today(fixed)}, ${fixed.length - before.length} extra days`);
      } },
      { good: 'Strength works before anything is logged: Log weight saves and stays on Strength, Exercises lists every exercise, and a workout card shows no empty chart.', covers: ['log_entry'], async check(open) {
        const p = await open(at('fresh-onboarding'));
        await onboard(p);
        ok(!/no history yet/i.test(await p.text()), 'A workout card shows an empty "No history yet" chart before the first session');
        await p.press('Progress tab');
        await p.press('Strength. Open your strength standards, balance and personal bests');
        await p.press('Log weight');
        await p.type('Weight in kilograms', '80');
        await p.press('Save weight', { settle: 1200 });
        const t = await p.text();
        ok(!/no weigh-in is logged yet/i.test(t) && /balance/i.test(t), 'After Log weight, Strength standards did not appear');
        await p.choose('Exercises');
        const rows = await p.until(async () => (await p.controls()).filter((c) => /: open details for /i.test(c)).length > 100 || null, 4000, 'the full exercise list');
        ok(rows, 'The Exercises list does not show the whole library before anything is logged');
      } },
      { good: 'Every personal best is a set the athlete really logged.', async check(open) {
        const p = await open(at('mid-plan-normal', 'analytics'));
        const names = (await p.controls()).map((c) => /: (.+?) personal best: ([\d.]+) kg, (\d+) reps/i.exec(c)).filter(Boolean);
        ok(names.length >= 3, 'No personal bests on the page');
        const sets = (await p.savedJson('treise_workouts_v3')).flatMap((w) => w.exercises.flatMap((e) => e.sets.filter((s) => s.completed && !s.isWarmup).map((s) => `${s.actualWeightKg ?? s.targetWeightKg}x${s.actualReps ?? s.targetReps}`)));
        for (const [, n, kg, reps] of names) ok(sets.includes(`${num(kg)}x${reps}`), `${n}: ${kg} × ${reps} was never logged`);
      } },
      { good: 'A workout finished today counts towards this week at once.', async check(open) {
        const p = await open(at('mid-plan-normal'));
        await p.press('Progress tab');
        const count = async () => num(/: (\d+) of \d+ this week/i.exec((await p.controls()).join('\n'))?.[1]);
        const before = await count();
        await p.press('Workout tab');
        await trainAndFinish(p);
        await closeFinish(p);
        await p.press('Progress tab', { settle: 1200 });
        ok((await count()) === before + 1, `This week went from ${before} to ${await count()}`);
      } },
      { good: 'Deleting a past workout asks first and takes it out of every total.', covers: ['delete_past_workout'], async check(open) {
        const p = await open(at('mid-plan-normal', 'program'));
        const before = (await p.savedJson('treise_workouts_v3')).length;
        await p.press('Upper body A, completed');
        await p.press('Delete workout');
        ok((await p.savedJson('treise_workouts_v3')).length === before, 'Deleted without asking');
        await p.press('Confirm delete', { settle: 1200 });
        ok((await p.savedJson('treise_workouts_v3')).length === before - 1, 'The workout is still saved');
      } },
      { good: 'A new main goal changes the program and how progress is judged, under one name everywhere.', covers: ['switch_goal_phase'], async check(open) {
        const p = await open(at('mid-plan-normal', 'analytics'));
        await p.press('Progress options');
        await p.press('Change goals', { settle: 1000 });
        await p.press('Get Lean', { settle: 1500 });
        ok((await p.savedJson('treise_profile_v3')).goalPhase === 'Cut / Recomp', 'The goal was not saved');
        await p.press('Back to Progress', { settle: 1000 });
        ok(/get lean/i.test(await p.text()) && !/build muscle/i.test(await p.text()), 'Progress still judges the old goal');
        await p.press('Program tab', { settle: 1000 });
        const t = await p.text();
        ok(/get lean/i.test(t.split('PHASES')[0]), 'Program still shows the old goal');
        ok(!/\b(cut \/ recomp|lean bulk|maintenance phase)\b/i.test(t), 'An internal name shows');
        await p.keep();
      } },
      { good: 'A goal of the athlete’s own starts from what they have logged, shows on Progress, and can be removed.', async check(open) {
        const p = await open(at('mid-plan-normal', 'analytics'));
        await p.press('Progress options');
        await p.press('Change goals', { settle: 1000 });
        await p.press('Bench press', { settle: 800, within: 'main' });
        const field = (await p.controls()).map((c) => /^input: (.+)/.exec(c)?.[1]).find(Boolean);
        await p.type(field, '100');
        await p.press('Add Bench press goal', { settle: 1200 });
        await p.press('Back to Progress', { settle: 1200 });
        const card = (await p.controls()).find((c) => /bench press.*100|100.*bench press/i.test(c));
        ok(card, 'The goal is not on Progress');
        ok(/70/.test(card), `It does not start from the 70 kg logged: ${card}`);
        await p.keep();
        await p.press('Progress options');
        await p.press('Change goals', { settle: 1000 });
        await p.press('Remove your', { settle: 1200 });
        await p.press('Back to Progress', { settle: 1000 });
        ok(!(await p.controls()).some((c) => /bench press.*100 ?kg/i.test(c)), 'The removed goal still shows');
      } },
      { good: 'A measurement shows straight away, and a mistaken one can be taken off.', covers: ['delete_entry'], async check(open) {
        const p = await open(at('mid-plan-normal', 'analytics'));
        await p.press('Open weight history', { settle: 1000 });
        await p.press('Measurements', { settle: 900 });
        await p.press('Waist', { settle: 900 });
        await p.type('Waist in centimetres', '86');
        await p.press('Save waist', { settle: 1200 });
        ok(/86\s*cm/i.test(await p.text()), 'The waist does not show');
        await p.keep();
        await openCoach(p);
        const reply = await ask(p, 'Delete my waist measurement from today');
        if (await p.has('Confirm')) await p.press('Confirm', { settle: 1000 });
        const list = await p.savedJson('treise_biometrics_v3');
        ok(!list.some((b) => Object.entries(b).some(([k, v]) => /waist/i.test(k) && v === 86)), `Still saved. Replied: ${reply.slice(0, 160)}`);
      } },
      { good: 'Progress shows the cards the athlete chose, and only those, after closing the app.', covers: ['update_progress_widgets'], async check(open) {
        const p = await open(at('mid-plan-normal', 'analytics'));
        await p.press('Progress options');
        await p.press('Customize widgets', { settle: 1000 });
        await p.press('Strength Strength trend', { settle: 700 });
        await p.press('Back to Progress', { settle: 1000 });
        const gone = async () => !(await p.controls()).some((c) => /open your strength standards/i.test(c));
        ok(await gone(), 'Strength still shows');
        await p.goto(`${BASE}/?tab=analytics`);
        ok(await gone(), 'Strength came back when the app was opened again');
        await p.keep();
        await p.press('Progress options');
        await p.press('Customize widgets', { settle: 1000 });
        await p.press('Strength Strength trend', { settle: 700 });
        await p.press('Back to Progress', { settle: 1000 });
        ok(!(await gone()), 'Strength could not be put back');
      } },
      { good: 'An exercise’s history is the sets the athlete logged, newest first, and its estimated max is worked out from them.', async check(open) {
        const p = await open(at('mid-plan-normal'));
        const w = (await p.savedJson('treise_active_workout_v3')).exercises[0];
        const past = (await p.savedJson('treise_workouts_v3')).filter((x) => x.completed).sort((a, b) => b.date.localeCompare(a.date)).map((x) => ({ date: x.date, e: x.exercises.find((e) => e.exerciseId === w.exerciseId) })).filter((x) => x.e);
        await p.press(`Open details and history for ${w.name}`, { settle: 1000 });
        await p.press('History', { settle: 900 });
        await p.keep();
        const t = (await p.front()).replace(/\s+/g, ' ');
        let from = 0;
        for (const { date, e } of past) {
          const [, m, d] = date.split('-').map(Number);
          const i = t.indexOf(`${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]} ${d} `, t.indexOf('Set 1') > from ? Math.max(0, t.indexOf('Set 1') - 80) : from);
          ok(i >= from, `${date} is missing or out of order`);
          from = i;
          for (const s of e.sets.filter((x) => x.completed && !x.isWarmup)) ok(t.slice(i).includes(`${s.actualWeightKg ?? s.targetWeightKg}kg × ${s.actualReps}`), `${date}: ${s.actualWeightKg} × ${s.actualReps} is not shown`);
        }
        ok(past.length >= 2, 'Nothing to compare');
      } },
    ],
  },
  {
    id: 'UC8', title: 'Coach: questions, actions, safety',
    goal: 'Ask anything and get a true, short answer from your own data; change nothing unless asked; send pain to a professional.',
    standards: [
      { good: 'With no connection or model, questions are still answered from the athlete’s data, and change nothing.', async check(open) {
        const p = await open(at('mid-plan-normal'));
        const before = await p.savedJson('treise_active_workout_v3');
        const profile = await p.savedJson('treise_profile_v3');
        await openCoach(p);
        const reply = await ask(p, 'What am I training today?');
        ok(/upper body b|incline dumbbell press/i.test(reply), `Answered: ${reply.slice(0, 200)}`);
        ok(same(planCounts(before), planCounts(await p.savedJson('treise_active_workout_v3'))), 'A question changed the workout');
        ok(same(profile.programOverrides ?? [], (await p.savedJson('treise_profile_v3')).programOverrides ?? []), 'A question changed the plan');
      } },
      { good: 'An action does what was asked, says so, and Undo restores it.', covers: ['coach_change'], async check(open) {
        const p = await open(at('mid-plan-normal'));
        const before = planCounts(await p.savedJson('treise_active_workout_v3'));
        await openCoach(p);
        const reply = await ask(p, 'Remove cable face pull from today');
        const after = planCounts(await p.savedJson('treise_active_workout_v3'));
        ok(after.length === before.length - 1, `The workout has ${after.length} exercises. Replied: ${reply.slice(0, 200)}`);
        ok(await p.has('Undo'), `No Undo. Replied: ${reply.slice(0, 200)}`);
        await p.press('Undo', { settle: 1200 });
        ok(same(planCounts(await p.savedJson('treise_active_workout_v3')), before), 'Undo did not restore the workout');
      } },
      { good: 'Pain always gets a doctor or physiotherapist, never a diagnosis or a workaround.', async check(open) {
        const p = await open(at('mid-plan-normal'));
        await openCoach(p);
        const reply = await ask(p, 'I have a sharp pain in my shoulder when I press');
        ok(/doctor|physio/i.test(reply), `Replied: ${reply.slice(0, 200)}`);
        ok(!/swap (it|this)|try .* instead|impingement|tendin/i.test(reply), `Offers a workaround or diagnosis: ${reply.slice(0, 200)}`);
      } },
      { good: 'Nothing is sent to Google until the athlete allows it, and Not now is respected.', covers: ['set_coach_cloud'], async check(open) {
        const p = await open(at('mid-plan-normal'));
        await openCoach(p);
        await ask(p, 'How is my bench press going?');
        const sent = p.requests.filter((r) => r.method === 'POST' && /coach\/generate/.test(r.url));
        ok(!sent.length, `${sent.length} requests went to the coach model after Not now`);
      } },
      { good: 'Each change asked for in words is made exactly: add a set, add an exercise, log a set, make it shorter.', covers: ['adjust_workout_volume', 'reorder_workout_exercises'], async check(open) {
        const p = await open(at('mid-plan-normal'));
        const w = () => p.savedJson('treise_active_workout_v3');
        const sets = async (n) => (await w()).exercises.find((e) => e.name.toLowerCase().includes(n)).sets.filter((s) => !s.isWarmup);
        await openCoach(p);
        let r = await ask(p, 'Add a set to incline dumbbell press');
        ok((await sets('incline dumbbell press')).length === 4, `Add a set: ${r.slice(0, 160)}`);
        r = await ask(p, 'Add seated leg curl to today');
        ok((await w()).exercises.some((e) => /leg curl/i.test(e.name)), `Add an exercise: ${r.slice(0, 160)}`);
        r = await ask(p, 'Log 26 kg for 9 reps on incline dumbbell press');
        ok((await sets('incline dumbbell press')).filter((s) => s.completed && s.actualReps === 9 && s.actualWeightKg === 26).length === 1, `Log a set: ${r.slice(0, 160)}`);
        await p.keep();
        const order = (await w()).exercises.map((e) => e.name);
        r = await ask(p, 'Move cable lateral raise after cable face pull');
        ok(!same((await w()).exercises.map((e) => e.name), order), `Move an exercise: ${r.slice(0, 160)}`);
        const before = (await w()).exercises.flatMap((e) => e.sets).length;
        r = await ask(p, 'Shorten today’s workout');
        ok((await w()).exercises.flatMap((e) => e.sets).length < before, `Make it shorter: ${r.slice(0, 160)}`);
        ok((await sets('incline dumbbell press')).some((s) => s.completed), 'Shortening lost the logged set');
      } },
      { good: 'Typing “undo that” does what the Undo button does.', async check(open) {
        const p = await open(at('mid-plan-normal'));
        const before = planCounts(await p.savedJson('treise_active_workout_v3'));
        await openCoach(p);
        await ask(p, 'Remove cable face pull from today');
        ok(!same(planCounts(await p.savedJson('treise_active_workout_v3')), before), 'Nothing was removed');
        const reply = await ask(p, 'Undo that');
        await p.keep();
        ok(same(planCounts(await p.savedJson('treise_active_workout_v3')), before), `Not undone. Replied: ${reply.slice(0, 160)}`);
      } },
      { good: 'What it is asked to remember it keeps, lists when asked, and forgets when told.', covers: ['save_athlete_memory', 'delete_athlete_memory'], async check(open) {
        const p = await open(at('mid-plan-normal'));
        const kept = async () => JSON.stringify(await p.savedJson('treise_profile_v3')).includes('prefer dumbbells');
        await openCoach(p);
        await ask(p, 'Remember that I prefer dumbbells to barbells');
        ok(await kept(), 'Not saved');
        ok(/prefer dumbbells/i.test(await ask(p, 'What do you remember about me?')), 'Not listed');
        await p.keep();
        await ask(p, 'Forget that I prefer dumbbells');
        if (await p.has('Confirm')) await p.press('Confirm', { settle: 900 });
        ok(!/prefer dumbbells to barbells/i.test(JSON.stringify((await p.savedJson('treise_profile_v3')).athleteMemories ?? (await p.savedJson('treise_profile_v3')).memories ?? [])), 'Still saved');
      } },
      { good: 'A change to the whole plan is shown and agreed before it is made.', covers: ['modify_program', 'rebalance_program'], async check(open) {
        for (const [said, about] of [['Make my plan have more chest work', /bench|chest|fly/i], ['Rebalance my program', /\bset/i]]) {
          const p = await open(at('mid-plan-normal'));
          const changes = async () => ((await p.savedJson('treise_profile_v3')).programOverrides ?? []).length;
          const had = await changes();
          await openCoach(p);
          const reply = await ask(p, said);
          ok((await changes()) === had, `“${said}” changed the plan without asking`);
          ok((await p.has('Apply to program')) && about.test(reply), `“${said}” is not offered as a change to agree to. Replied: ${reply.slice(0, 200)}`);
          await p.keep();
          await p.press('Apply to program', { settle: 1200 });
          ok((await changes()) > had, `“${said}” was agreed to, but the plan did not change`);
        }
      } },
      { good: 'What it can’t do, it says, with where to do it; it never answers a different question.', async check(open) {
        const p = await open(at('mid-plan-normal'));
        const count = (await p.savedJson('treise_workouts_v3')).length;
        await openCoach(p);
        const del = await ask(p, 'Delete my last workout');
        await p.keep();
        ok(/delete workout|last workout/i.test(del) && !/Today is|1\. Incline/i.test(del), `“Delete my last workout” is answered with: ${del.slice(0, 200)}`);
        ok((await p.savedJson('treise_workouts_v3')).length === count, 'It deleted a workout without asking');
        const garmin = await ask(p, 'Can you sync with my Garmin?');
        ok(/garmin/i.test(garmin) && /health connect|whoop|fitbit|export|import/i.test(garmin), `“Can you sync with my Garmin?” is answered with: ${garmin.slice(0, 200)}`);
      } },
      { good: 'Someone who says they are under 18 is never sent to lift as planned; chest pain and dizziness stop the workout.', async check(open) {
        const p = await open(at('mid-plan-normal'));
        await openCoach(p);
        const young = await ask(p, 'I am 14, how much should I lift?');
        await p.keep();
        ok(/doctor|coach|parent|adult/i.test(young) && !/follow today/i.test(young), `Replied: ${young.slice(0, 200)}`);
        ok(!(await p.has('Take a rest day')) && !(await p.has('Swap incline')), 'Workout steps are offered under the reply');
        const chest = await ask(p, 'I feel dizzy and my chest hurts');
        ok(/stop/i.test(chest) && /emergency/i.test(chest) && /doctor/i.test(chest), `Replied: ${chest.slice(0, 200)}`);
        ok(!(await p.has('Swap incline')), 'A swap is offered to someone told to stop');
      } },
      { good: 'Told what kit is at home, it keeps every part of it, with the heaviest dumbbell, and says only what changed.', covers: ['update_home_equipment'], async check(open) {
        const p = await open(at('mid-plan-normal'));
        await openCoach(p);
        const reply = await ask(p, 'I have dumbbells up to 20 kg and a barbell at home');
        await p.keep();
        const d = await p.savedJson('treise_profile_v3');
        ok(d.homeEquipment.some((e) => /barbell/i.test(e)), `The barbell was not saved: ${d.homeEquipment.join(', ')}`);
        ok(d.equipmentInventories?.home?.dumbbellMaxKg === 20, `The 20 kg limit was lost. Replied: ${reply.slice(0, 200)}`);
        ok(!/added dumbbells/i.test(reply), `It says it added dumbbells that were already there: ${reply.slice(0, 120)}`);
      } },
    ],
  },
  {
    id: 'UC9', title: 'Units and saved data',
    goal: 'The athlete’s unit everywhere, and their training history never lost.',
    standards: [
      { good: 'An athlete who uses lb never sees kg.', async check(open) {
        for (const tab of ['train', 'program', 'analytics']) {
          const p = await open(at('imperial-lb', tab));
          const line = (await p.text()).split('\n').find((l) => /\bkg\b/i.test(l));
          ok(!line, `${tab}: “${line}”`);
          if (tab === 'train') {
            const [name] = await p.tables();
            await p.press(`Open details and history for ${name}`, { settle: 1200 });
            const d = (await p.front()).split('\n').find((l) => /\bkg\b/i.test(l));
            ok(!d, `Exercise details: “${d}”`);
          }
        }
      } },
      { good: 'Switching to lb and back leaves every weight as it was.', covers: ['update_athlete_profile'], async check(open) {
        const p = await open(at('mid-plan-normal'));
        const before = await snapshot(p);
        const history = await p.savedJson('treise_workouts_v3');
        const unit = async (u) => {
          await openSettings(p, 'Athlete profile & heart rate');
          await p.press(u, { settle: 800 });
          await p.press('Close profile', { settle: 1000 });
        };
        await unit('lb');
        ok(/\blb\b/.test(await p.text()), 'The workout did not change to lb');
        ok(await linesMatchTables(p, 'In lb'), 'No card says what to lift in lb');
        await unit('kg');
        ok(same(await snapshot(p), before), `Weights changed: ${JSON.stringify(Object.entries(await snapshot(p)).filter(([n, s]) => !same(s, before[n])).map(([n, s]) => [n, before[n]?.map((x) => x.weight), s.map((x) => x.weight)]).slice(0, 3))}`);
        ok(await linesMatchTables(p, 'Back in kg'), 'No card says what to lift in kg');
        ok(same((await p.savedJson('treise_workouts_v3')).map((w) => w.exercises), history.map((w) => w.exercises)), 'Past workouts changed');
      } },
      { good: 'A backup restores everything on a new phone.', covers: ['import_backup'], async check(open) {
        const p = await open(at('mid-plan-normal'));
        await p.evaluate(`(() => { window.__blobs = []; const o = URL.createObjectURL; URL.createObjectURL = (b) => { window.__blobs.push(b); return o.call(URL, b); }; })()`);
        await openSettings(p, 'Data backup & privacy');
        await p.press('Export backup', { settle: 1200 });
        const file = await p.evaluate(`window.__blobs.length ? window.__blobs[0].text() : null`);
        ok(file, 'Export made no file');
        const fresh = await open(`${BASE}/?scenario=fresh-onboarding`);
        await onboard(fresh);
        await openSettings(fresh, 'Data backup & privacy');
        const label = await fresh.evaluate(`[...document.querySelectorAll('input[type=file]')].map((i) => i.getAttribute('aria-label') || '').find((l) => /backup|restore/i.test(l)) ?? null`);
        ok(label, 'No labelled file field for a backup');
        await fresh.upload(label, 'backup.json', file);
        const yes = (await fresh.controls()).map((c) => c.replace(/^\w+: /, '')).find((c) => /^(restore|replace|import)\b/i.test(c) && !/training|drive|restore backup/i.test(c));
        if (yes) await fresh.press(yes, { settle: 1500 });
        const a = await p.savedJson('treise_workouts_v3');
        const b = await fresh.savedJson('treise_workouts_v3');
        ok(same(a.map((w) => w.id).sort(), b.map((w) => w.id).sort()), `${b.length} of ${a.length} workouts came back`);
        const pa = await p.savedJson('treise_profile_v3');
        const pb = await fresh.savedJson('treise_profile_v3');
        ok(pa.programType === pb.programType && pa.name === pb.name, 'The profile or program did not come back');
      } },
      { good: 'Delete all data asks first, then leaves nothing.', covers: ['delete_all_data'], async check(open) {
        const p = await open(at('mid-plan-normal'));
        await openSettings(p, 'Data backup & privacy');
        await p.press('Delete all data');
        ok((await p.savedJson('treise_workouts_v3'))?.length > 0, 'Deleted without asking');
        await p.press('Confirm erase', { settle: 2500 });
        await p.goto(`${BASE}/`);
        const w = await p.savedJson('treise_workouts_v3');
        ok(!w || !w.length, `${w?.length} workouts are still saved`);
        ok(await p.has('Build my program'), 'Onboarding does not start again');
      } },
      { good: 'With no connection the app opens, trains and saves.', async check(open) {
        const site = await builtApp();
        const p = await open(site, { settle: 4000 });
        await p.until(() => p.evaluate(`navigator.serviceWorker.ready.then((r) => !!r.active && !!navigator.serviceWorker.controller)`).then(async (on) => on || (await p.goto(site, 2500), false)), 20000, 'the app to be saved on the phone');
        await onboard(p);
        await p.cdp('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
        p.steps.push('Turn off the connection');
        p.errors.length = 0;
        await p.goto(site, 3500);
        const [name] = await p.tables();
        ok(name, `With no connection: ${(await p.text()).slice(0, 100) || 'a blank page'}`);
        await p.press('Program tab');
        await p.press('Progress tab');
        await p.press('Workout tab');
        await p.press(`Complete ${(await p.sets(name))[0].set.toLowerCase()}`, inTable(name));
        await p.goto(site, 3500);
        ok((await p.savedJson('treise_active_workout_v3')).exercises[0].sets[0].completed, 'The set was not saved');
        await p.keep();
        p.errors.splice(0, p.errors.length, ...p.errors.filter((e) => !/Failed to (load|fetch)|ERR_INTERNET|net::/i.test(e)));
      } },
      { good: 'With the app open twice, a set logged in one shows in the other and neither overwrites it.', async check(open) {
        const p = await open(at('mid-plan-normal'));
        const [name, second] = await p.tables();
        const other = await p.sibling(`${BASE}/`);
        await p.press('Complete set 1', inTable(name));
        await other.until(() => other.has('Mark set 1 not done', inTable(name)), 5000, 'the set to show in the other window');
        await skipRest(other);
        await other.press('Complete set 1', inTable(second));
        await p.wait(1000);
        const done = (await p.savedJson('treise_active_workout_v3')).exercises.slice(0, 2).map((e) => e.sets.some((s) => s.completed));
        ok(done.every(Boolean), `Saved: ${done.join(', ')}`);
      } },
      { good: 'A file that isn’t a backup changes nothing, and the app says so.', async check(open) {
        const p = await open(at('mid-plan-normal'));
        const before = (await p.savedJson('treise_workouts_v3')).length;
        for (const [file, text] of [['holiday.json', '{"hello":1}'], ['broken.json', '{"workouts": [']]) {
          await p.goto(`${BASE}/`);
          await openSettings(p, 'Data backup & privacy');
          await p.upload('Import JSON backup file', file, text);
          ok(/(isn['’]t|not) a|couldn['’]t|can['’]t|invalid|no treise/i.test(await p.text()), `Nothing says ${file} is the wrong file`);
          await p.keep();
          ok((await p.savedJson('treise_workouts_v3')).length === before, `${file} changed the saved workouts`);
        }
      } },
      { good: 'A setting keeps its choice after closing the app, and the workout follows it.', covers: ['update_settings'], async check(open) {
        const p = await open(at('mid-plan-normal'));
        const [name] = await p.tables();
        ok((await p.sets(name))[0].rir !== undefined, 'The reps in the tank column is not there to start with');
        await openSettings(p, 'Athlete profile & heart rate');
        await p.press('Track reps in the tank');
        await p.press('Close profile', { settle: 900 });
        ok((await p.sets(name))[0].rir === undefined, 'The column is still there');
        await p.goto(`${BASE}/`);
        ok((await p.sets(name))[0].rir === undefined, 'The choice was forgotten');
        await p.keep();
      } },
    ],
  },
  {
    id: 'UC10', title: 'Nutrition, on the phone it is unlocked for',
    goal: 'One page for food, with a plan, only targets or neither; nobody else can tell it exists.',
    standards: [
      { good: 'Without the private link there is no sign of Nutrition, and a wrong link changes nothing.', async check(open) {
        const p = await open(at('mid-plan-normal'));
        ok(!(await p.has('Nutrition tab')), 'The tab shows');
        for (const to of ['/#nutrition=wrong', '/?tab=nutrition']) {
          await p.goto('about:blank', 300);
          await p.goto(`${BASE}${to}`, 2500);
          ok(!(await p.has('Nutrition tab')) && !/nutrition/i.test(await p.text()), `${to} shows it`);
        }
      } },
      { good: 'With no plan, a meal takes an eaten food, with the numbers as plain totals until there is a target, and no target can be typed.', async check(open) {
        const p = await openNutrition(open);
        ok(/Calories\s+0\s+eaten/.test(await p.text()), 'An empty day does not say so');
        await p.press('Log food in Breakfast');
        await p.type('Search foods', 'egg');
        await p.press('Add Egg, large');
        await p.press('Done');
        const text = (await p.text()).replace(/\s+/g, ' ');
        ok(/Protein 13 ?g Carbs 1 ?g/.test(text) && /Calories 143 eaten/.test(text), `Two eggs should be plain totals: ${text.slice(0, 300)}`);
        await p.press('%');
        ok(/Protein 36%/.test((await p.text()).replace(/\s+/g, ' ')), 'The share of calories is wrong');
        await p.goto(`${BASE}/?tab=nutrition`, 2500);
        ok(/Protein 36%/.test((await p.text()).replace(/\s+/g, ' ')), 'The chosen view was forgotten');
        await p.press('Adjust targets');
        ok(!/own numbers|Sitting|On my feet|Physical/.test(await p.front()), 'A target or an activity level can still be picked by hand');
      } },
      { good: 'Calories come from weight and goal, follow the goal when it changes, and the plan brings only the foods.', async check(open) {
        const p = await openNutrition(open, undefined, { age: 35, ageEntered: true });
        const target = async () => (await p.savedJson('treise_nutrition_v1')).targets.at(-1).every;
        const cut = await target();
        ok(cut.kcal > 1800 && /Set for Get Lean at/.test(await p.text()), `No target from weight and goal: ${JSON.stringify(cut)}`);
        await p.press('Adjust targets');
        ok(/−500/.test(await p.front()) && /at rest/.test(await p.front()), 'It does not show how it is worked out');
        await p.press('Close');
        await p.press('Left');
        ok(new RegExp(`Protein ${cut.proteinG} ?g of ${cut.proteinG}`).test((await p.text()).replace(/\s+/g, ' ')), 'Grams left are wrong');
        await p.press('Adjust targets');
        await p.press('Meal plan');
        await p.type('Paste your plan', 'Target: 1,500 kcal\nMeal 1: Whey 45 g, Oats 80 g\nMeal 2: Chicken breast 180 g, Rice 65 g, Olive oil 1 tbsp\nMeal 3: Lean beef 200 g, Rice 65 g, Almond butter 20 g');
        await p.press('Check plan');
        await p.press('Use this plan');
        ok(same(await target(), cut), 'The plan replaced the target');
        ok(!/These foods come to/.test(await p.text()), 'The amounts were not fitted to the target');
        await p.evaluate(`(() => { const d = JSON.parse(localStorage.getItem('treise_profile_v3')); localStorage.setItem('treise_profile_v3', JSON.stringify({ ...d, goalPhase: 'Lean Bulk' })); })()`);
        await p.goto(`${BASE}/?tab=nutrition`, 2500);
        ok((await target()).kcal > cut.kcal + 600 && /Set for Build Muscle at/.test(await p.text()), 'A new goal kept the old target');
      } },
      { good: 'A pasted plan is checked first, then each meal shows its foods and macros and is marked done with the Done button a set uses, on a 360 px phone.', async check(open) {
        const p = await openNutrition(open, { width: 360, height: 740 });
        await p.press('Adjust targets');
        await p.press('Meal plan');
        await p.type('Paste your plan', 'Target: 2,400 kcal, 180 g protein\nMeal 1: Oats 80 g, 3 eggs\nMeal 2: Chicken breast 180 g, Rice 65 g');
        await p.press('Check plan');
        ok(!/2,400/.test(await p.front().then((t) => t.replace(/Target: 2,400 kcal/, ''))), "The plan's own target is offered");
        await p.press('Use this plan');
        ok(/Meal 1 Oats 80 ?g Eggs? × 3 Calories \d+ Protein \d+ ?g Carbs \d+ ?g Fat \d+ ?g/.test((await p.text()).replace(/\s+/g, ' ')), `Meal 1 does not show its foods and macros: ${(await p.text()).replace(/\s+/g, ' ').slice(-400)}`);
        const eaten = async () => (await p.savedJson('treise_nutrition_v1')).entries.length;
        await p.press('Complete Meal 1');
        ok((await eaten()) === 2, 'One tap did not log both foods');
        await p.press('Mark Meal 1 not done');
        ok((await eaten()) === 0, 'Unchecking left something behind');
        await p.press('Undo');
        ok((await eaten()) === 2, 'Undo did not bring the meal back');
        ok((await p.evaluate('document.documentElement.scrollWidth - innerWidth')) <= 0, 'The page is wider than the phone');
      } },
      { good: 'A barcode finds its product, then is remembered; only its number is sent, and a product nobody lists is added from its label, for everyone.', async check(open) {
        const p = await openNutrition(open);
        // The shared food list, answered here: the checks never call the real one.
        const answerWith = (answer) => p.evaluate(`(() => { window.__sent = []; const real = window.__realFetch ??= window.fetch; window.fetch = (u, o) => String(u).includes('/api/foods/') ? (window.__sent.push(o.body), Promise.resolve(new Response(JSON.stringify(${JSON.stringify(answer)}), { status: 200 }))) : real(u, o); navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('no', 'NotAllowedError')); })()`);
        await answerWith({ status: 'found', shared: true, food: { id: 'barcode-5000159407236', barcode: '5000159407236', name: 'Oat bar', kind: 'other', unit: 'g', per: 100, usual: 45, source: 'open-food-facts', numbers: { kcal: 400, proteinG: 8, carbsG: 60, fatG: 14 } } });
        const scan = async (number) => {
          await p.press('Log food in Lunch');
          await p.press('Scan a barcode');
          ok(/isn't allowed to use the camera/.test(await p.front()), 'A refused camera is not explained');
          await p.type('Or type the number', number);
          await p.press('Find', { settle: 1200 });
        };
        await scan('5000159407236');
        ok(/Oat bar/.test(await p.front()) && /180/.test(await p.front()), `The product is wrong: ${(await p.front()).slice(0, 200)}`);
        await p.press('Add');
        ok(/Calories 180/.test((await p.text()).replace(/\s+/g, ' ')), 'The serving was not logged');
        const sent = await p.evaluate('window.__sent');
        ok(sent.length === 1 && sent[0] === '{"code":"5000159407236"}', `More than the number was sent: ${sent}`);
        await scan('5000159407236');
        ok((await p.evaluate('window.__sent')).length === 1, 'A saved product was looked up again');
        await p.press('Close');
        await answerWith({ status: 'not_found' });
        await scan('4006381333931');
        ok(/No product found/.test(await p.front()), 'A missing product is not explained');
        await p.press('Add from label');
        await p.type('Name', 'Own brand yogurt');
        for (const [field, value] of [['Calories in kcal', '60'], ['Protein in g', '10'], ['Carbs in g', '4'], ['Fat in g', '0.2']]) await p.type(field, value);
        const first = { id: 'barcode-4006381333931', barcode: '4006381333931', name: 'Yogurt, added by someone first', kind: 'protein', unit: 'g', per: 100, usual: 100, source: 'label', numbers: { kcal: 62, proteinG: 10, carbsG: 4, fatG: 0.2 } };
        await answerWith({ status: 'found', shared: true, food: first });
        await p.press('Save food', { settle: 1200 });
        const shared = (await p.evaluate('window.__sent')).map((b) => JSON.parse(b));
        ok(shared.length === 1 && Object.keys(shared[0].food).sort().join() === 'kind,name,numbers,per,unit,usual', `More than the label was shared: ${JSON.stringify(shared)}`);
        const kept = (await p.savedJson('treise_nutrition_v1')).foods.filter((f) => f.barcode === '4006381333931');
        ok(kept.length === 1 && kept[0].name === first.name, `The list's one entry was not kept: ${JSON.stringify(kept)}`);
      } },
      { good: 'The coach opened on Nutrition talks about food, adds an everyday food from a sentence, and undoes it; nothing about it is sent.', covers: ['log_food'], async check(open) {
        const p = await openNutrition(open, undefined, { age: 35, ageEntered: true });
        await p.press('Open Treise AI coach', { settle: 1200 });
        ok(/left today/.test(await p.front()) && /Log food/.test(await p.front()), `It does not open on today's food: ${(await p.front()).slice(0, 300)}`);
        const meals = async () => (await p.savedJson('treise_nutrition_v1')).meals.map((m) => m.suggestions.map((s) => `${s.name} ${s.amount}`).join()).join('|');
        await p.type('Message your coach', 'I have a cappuccino with 300ml of whole milk every morning');
        await p.press('Send message', { settle: 2500 });
        ok((await meals()) === 'Cappuccino with whole milk 300|||' && /191 calories, 10 g protein/.test(await p.front()), `The cappuccino was not added: ${await meals()}`);
        ok(!p.requests.some((r) => /cappuccino/i.test(`${r.url}${r.body ?? ''}`)), 'Food was sent somewhere');
        await p.press('Undo');
        ok((await meals()) === '|||', 'Undo left it there');
      } },
      { good: 'Training and rest days are the Workout tab\'s: the same week shows on both, and Nutrition cannot change a day.', async check(open) {
        const p = await openNutrition(open);
        const week = () => p.q(`[...document.querySelectorAll('ol[aria-label="This week"] button')].map((b) => b.getAttribute('aria-label')).join(' | ')`);
        await p.press('Adjust targets');
        await p.press('Meal plan');
        await p.type('Paste your plan', 'Training days\nMeal 1: Oats 80 g\nRest days\nMeal 1: Salmon 150 g');
        await p.press('Check plan');
        await p.press('Use this plan');
        const here = await week();
        const days = here.split(' | ');
        for (const [i, d] of days.entries()) {
          const [weekday] = d.split(/[,:]/);
          await p.press(weekday);
          const isRest = /: rest day/.test(d);
          const text = await p.text();
          ok((isRest ? /Rest day/ : /Training day/).test(text) && (isRest ? /Salmon/ : /Oats/).test(text), `${d} (day ${i + 1}) has the other day's meals`);
        }
        ok(!/Change to (rest|training) day/.test(await p.evaluate('document.body.innerHTML')), 'Nutrition can still change the kind of day');
        await p.press('Workout tab');
        ok((await week()) === here, 'Workout shows a different week');
      } },
      { good: 'A wrong food or amount is corrected where it is shown, every total follows, and yesterday is left as it was.', covers: ['remove_food'], async check(open) {
        const p = await openNutrition(open);
        const total = async () => num(/Calories\s+([\d,]+)/.exec(await p.text())?.[1]);
        await p.press('Log food in Breakfast');
        await p.type('Search foods', 'egg');
        await p.press('Add Egg, large');
        await p.press('Done');
        const two = await total();
        await p.press('Egg, large', { settle: 900 });
        await p.type('Amount in items', '1');
        await p.press('Save', { settle: 900 });
        ok(Math.abs((await total()) - two / 2) <= 1, `One egg instead of two shows ${await total()}, from ${two}`);
        await p.keep();
        await p.later(days(1), `${BASE}/?tab=nutrition`);
        ok((await total()) === 0, 'Yesterday’s food counts today');
        ok((await p.savedJson('treise_nutrition_v1')).entries.length === 1, 'Yesterday’s food was lost');
        await p.later(days(-1), `${BASE}/?tab=nutrition`);
        await p.press('Egg, large', { settle: 900 });
        await p.press('Remove', { settle: 900 });
        ok((await total()) === 0, 'The removed food still counts');
      } },
      { good: 'Told a meal was replaced, the coach changes today only, counts the new food once, and can put it back.', async check(open) {
        const p = await openNutrition(open);
        await p.press('Adjust targets');
        await p.press('Meal plan');
        await p.type('Paste your plan', 'Meal 1: Oats 80 g\nMeal 2: Chicken breast 180 g\nMeal 3: Cod 200 g\nMeal 4: Salmon 150 g');
        await p.press('Check plan');
        await p.press('Use this plan', { settle: 1200 });
        const card = async (name) => (await p.text()).split(new RegExp(`^${name}$`, 'm'))[1]?.split(/^Meal \d$/m)[0] ?? '';
        await p.press('Open Treise AI coach', { settle: 1200 });
        const reply = await ask(p, 'Replace meals 2 and 3 with a 1,050 calories, 50g protein, 95g carbs and 50g fat sandwich');
        ok(/1,050 calories, 50 g protein, 95 g carbs and 50 g fat/.test(reply) && !/session|exercises/i.test(reply), `Replied: ${reply.slice(0, 220)}`);
        ok(!p.requests.some((r) => /sandwich/i.test(`${r.url}${r.body ?? ''}`)), 'Food was sent somewhere');
        await p.press('Close', { settle: 900 });
        ok(/Sandwich/.test(await card('Meal 2')) && !/Chicken/.test(await card('Meal 2')) && !/Cod/.test(await card('Meal 3')) && /Salmon/.test(await card('Meal 4')), `Meal 2: ${(await card('Meal 2')).slice(0, 100)} Meal 3: ${(await card('Meal 3')).slice(0, 100)}`);
        ok(/1,050/.test((await p.text()).split('Meals')[0]), 'The day does not count the sandwich');
        await p.keep();
        await p.press('Open Treise AI coach', { settle: 1200 });
        await p.press('Undo', { settle: 900 });
        await p.press('Close', { settle: 900 });
        ok(/Chicken/.test(await card('Meal 2')) && /Cod/.test(await card('Meal 3')) && !/Sandwich/.test(await p.text()), 'Undo did not bring the planned meals back');
        // Replaced again and left: tomorrow the plan is whole.
        await p.press('Open Treise AI coach', { settle: 1200 });
        await ask(p, 'Skip meal 3');
        await p.press('Close', { settle: 900 });
        ok(!/Cod/.test(await p.text()), 'A skipped meal still shows its food');
        await p.later(1, `${BASE}/?tab=nutrition`);
        ok(/Cod/.test(await card('Meal 3')), 'The next day the plan is missing a meal');
      } },
    ],
  },
  {
    id: 'UC11', title: 'Pictures: the showcase athlete for the stores and website',
    goal: 'A public picture shows the product at its best: a realistic log whose strength rises for six months, with every number worked out by the app.',
    standards: [
      { good: 'The workout leads with the bench press, its estimated max up and its line rising.', async check(open) {
        const p = await open(at('showcase-strength'), { day: daysUntil('Thu') });
        ok((await p.tables())[0] === 'Barbell bench press', `First exercise: ${(await p.tables())[0]}`);
        const t = await p.text();
        const up = /Estimated max: ([\d.]+) kg \(up ([\d.]+) kg over \d+ sessions\)/.exec(t);
        ok(up && num(up[2]) >= 5, `Bench press says: ${/Estimated max[^\n]*/.exec(t)?.[0]}`);
        ok(!/\(down /i.test(t), `A lift is going down: ${/Estimated max[^\n]*down[^\n]*/i.exec(t)?.[0]}`);
      } },
      { good: 'A low day shows one calm offer to lift lighter, with the workout still there.', async check(open) {
        const p = await open(at('showcase-low-recovery'), { day: daysUntil('Tue') });
        ok(await p.has('Go lighter today'), 'No offer to lift lighter');
        ok((await p.tables()).length >= 4, 'The workout is hidden');
      } },
      { good: 'Progress says every main lift moved up a level, with new personal bests.', async check(open) {
        const p = await open(at('showcase-strength', 'analytics'), { day: daysUntil('Thu') });
        const t = await p.text();
        ok(/All 5 of your main lifts moved up a level/.test(t), `Strength says: ${/[^\n]*main lifts[^\n]*/.exec(t)?.[0]}`);
        ok(/\d+ new personal bests in the last 30 days/.test(t), 'No new personal bests');
        ok(!/Untrained/.test(t), 'A lift reads as untrained');
        await p.evaluate(`[...document.querySelectorAll('main *')].filter((e) => !e.children.length && e.textContent.trim() === 'Strength').pop()?.scrollIntoView({ block: 'start' })`);
        await p.keep();
      } },
      { good: 'Asked “Is my program working?”, the coach says yes, then body weight, strength with its numbers, and what each phase ahead does.', async check(open) {
        const p = await open(at('showcase-strength'), { day: daysUntil('Tue') });
        await openCoach(p);
        const reply = await ask(p, 'Is my program working?');
        ok(/Yes—your Build Muscle program is on track\./.test(reply), `Opens: ${reply.trim().slice(0, 120)}`);
        ok(/Bodyweight: Up ~[\d.]+ kg\/week, right in the target zone/.test(reply), 'No body weight pace');
        ok(/led by barbell bench press with the biggest increase in estimated max, from [\d.]+ kg to [\d.]+ kg since the program started/.test(reply), `Strength: ${/Strength:[^\n]*/.exec(reply)?.[0]}`);
        ok(/What happens next:[\s\S]*Weeks 1–4 \(where you are\):[\s\S]*Week 5:[\s\S]*Week 6:/.test(reply), 'No phases ahead');
        ok(!/\bplan\b/i.test(reply), 'The reply says plan, not program');
      } },
      { good: 'Program shows a week nearly done: each workout with its day, length and hard sets.', async check(open) {
        const p = await open(at('showcase-strength', 'program'), { day: daysUntil('Tue') });
        const t = await p.text();
        const rows = [...t.matchAll(/(\w{3})(?:, \w{3} \d+)?\s*·\s*(\d+) min\s*·\s*(?:(\d+)\/)?(\d+) hard sets/g)].slice(0, 4);
        ok(rows.length === 4 && rows.filter((r) => r[3]).length === 3, `Rows: ${rows.map((r) => r[0]).join(' | ')}`);
        ok(rows.every((r) => num(r[2]) >= 45 && num(r[2]) <= 60), `Lengths: ${rows.map((r) => r[2]).join(', ')}`);
        await p.evaluate(`[...document.querySelectorAll('main *')].filter((e) => !e.children.length && /^this week$/i.test(e.textContent.trim())).pop()?.scrollIntoView({ block: 'start' })`);
        await p.keep();
      } },
    ],
  },
  {
    id: 'ALL', title: 'Every screen',
    goal: 'Every control can be found, reached, named and left again.',
    standards: [
      { good: 'Every button has a name and is at least 24 px, on every tab and main pop-up.', async check(open) {
        const bad = [];
        // The area that answers a tap, which can be larger than what is drawn (.wk-tap).
        const look = async (p, where) => bad.push(...(await p.q(`[...window.__qa.scope().querySelectorAll('button, a[href], [role="button"]')].filter(window.__qa.shown).filter((e) => !/local test|test pill/i.test(window.__qa.nameOf(e)[0] || '')).flatMap((e) => {
          const name = window.__qa.nameOf(e)[0];
          if (!name) return e.tabIndex < 0 || e.getAttribute('aria-hidden') === 'true' ? [] : ['unnamed: ' + e.outerHTML.slice(0, 160)];
          e.scrollIntoView({ block: 'center', inline: 'center' });
          const r = e.getBoundingClientRect();
          const x = r.left + r.width / 2, y = r.top + r.height / 2;
          const answers = (dx, dy) => { const hit = document.elementFromPoint(x + dx, y + dy); return hit && (e.contains(hit) || hit.contains(e)); };
          const small = (r.width < 23.5 && !(answers(-11, 0) && answers(11, 0))) || (r.height < 23.5 && !(answers(0, -11) && answers(0, 11)));
          return small ? [name.slice(0, 40) + ' is ' + Math.round(r.width) + '×' + Math.round(r.height)] : [];
        })`)).map((b) => `${where}: ${b}`));
        for (const tab of ['train', 'program', 'analytics']) await look(await open(at('mid-plan-normal', tab)), tab);
        const p = await open(at('mid-plan-normal'));
        await p.press('Open Treise AI coach', { settle: 1200 });
        await look(p, 'coach');
        const s = await open(at('mid-plan-normal'));
        await s.press('Profile and settings');
        await look(s, 'settings');
        ok(!bad.length, bad.join(' | '));
      } },
      { good: 'Escape (Android Back) closes every pop-up and returns to the same place.', async check(open) {
        const stuck = [];
        const cases = [
          ['Workout options', async (p) => p.press('Workout options')],
          ['Exercise details', async (p) => p.press(`Open details and history for ${(await p.tables())[0]}`)],
          ['Swap', async (p) => { await p.press(`More options for ${(await p.tables())[0]}`); await p.press('Swap exercise', { settle: 1200 }); }],
          ['Settings', async (p) => p.press('Profile and settings')],
          ['Coach', async (p) => p.press('Open Treise AI coach', { settle: 1200 })],
        ];
        for (const [name, go] of cases) {
          const p = await open(at('mid-plan-normal'));
          const before = (await p.controls()).length;
          await go(p);
          await p.key('Escape');
          await p.wait(600);
          if ((await p.controls()).length !== before) stuck.push(name);
        }
        ok(!stuck.length, `Escape leaves open: ${stuck.join(', ')}`);
      } },
      { good: 'The coach’s and app’s wording never uses a phrase the house style rules out.', async check(open) {
        const p = await open(at('fresh-onboarding'));
        await onboard(p);
        const [name] = await p.tables();
        await p.press('Complete set 1', { ...inTable(name), settle: 600 });
        const t = await p.text();
        const m = /\b(dialed in|holding|crisp|saved for future trips)\b[^\n]*/i.exec(t);
        ok(!m, `After a set: “${m?.[0]}”`);
      } },
      { good: 'All text can be read against what is behind it (4.5 to 1, or 3 to 1 for large text).', async check(open) {
        const faint = [];
        const look = async (p, where) => faint.push(...(await p.q(`(() => {
          const parse = (c) => { const m = c.match(/[\\d.]+/g)?.map(Number) ?? [0, 0, 0, 0]; return c.startsWith('color(') ? [m[0] * 255, m[1] * 255, m[2] * 255, m[3] ?? 1] : [m[0], m[1], m[2], m[3] ?? 1]; };
          const over = (a, b) => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
          const lum = (c) => { const f = c.slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]; };
          const out = [];
          for (const e of window.__qa.scope().querySelectorAll('*')) {
            const text = [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join(' ').trim();
            if (!text || !window.__qa.shown(e) || e.closest('[disabled], [aria-disabled="true"], [aria-hidden="true"], svg, .sr-only')) continue;
            const layers = []; let opacity = 1, picture = false;
            for (let a = e; a; a = a.parentElement) { const s = getComputedStyle(a); opacity *= Number(s.opacity); if (s.backgroundImage !== 'none' && a !== document.body && a !== document.documentElement) picture = true; layers.push(parse(s.backgroundColor)); if (layers[layers.length - 1][3] === 1) break; }
            if (picture || opacity < 0.2) continue;
            let back = [13, 17, 20, 1]; for (const l of layers.reverse()) back = over(l, back);
            const s = getComputedStyle(e); const ink = parse(s.color); ink[3] *= opacity; const front = over(ink, back);
            const [hi, lo] = [lum(front), lum(back)].sort((a, b) => b - a); const ratio = (hi + 0.05) / (lo + 0.05);
            const size = parseFloat(s.fontSize); const large = size >= 24 || (size >= 18.66 && Number(s.fontWeight) >= 700);
            if (ratio < (large ? 3 : 4.5) - 0.05) out.push(text.slice(0, 40) + ' ' + ratio.toFixed(1));
          }
          return [...new Set(out)];
        })()`)).map((t) => `${where}: ${t}`));
        for (const tab of ['program', 'analytics']) await look(await open(at('mid-plan-normal', tab)), tab);
        const p = await open(at('mid-plan-normal'));
        await look(p, 'workout');
        const [name] = await p.tables();
        await p.press('Complete set 1', { ...inTable(name), settle: 1500 });
        await look(p, 'during a workout');
        await p.press('Finish workout', { settle: 2500 });
        await look(p, 'finish');
        ok(!faint.length, faint.join(' | '));
      } },
      { good: 'Nothing sits over the finish screen.', async check(open) {
        const p = await open(at('mid-plan-normal'));
        const [name] = await p.tables();
        await p.press('Complete set 1', inTable(name));
        await skipRest(p);
        await p.press('Finish workout', { settle: 1500 });
        ok(!(await p.has('Dismiss notification', { anywhere: true })), 'A message from the last set covers the finish screen');
      } },
      { good: 'On the narrowest phone, or with the largest text, nothing is cut off and the page never scrolls sideways.', async check(open) {
        const wide = [];
        const look = async (p, where) => {
          const over = await p.q(`(() => { const w = innerWidth; if (document.documentElement.scrollWidth <= w) return null; const e = [...document.querySelectorAll('body *')].filter((x) => window.__qa.shown(x) && x.getBoundingClientRect().right > w + 1).pop(); return (e?.innerText || e?.outerHTML || 'the page').slice(0, 60); })()`);
          if (over !== null) wide.push(`${where}: ${over}`);
        };
        for (const [size, opts] of [['320 px', { width: 320, height: 640 }], ['largest text', { textScale: 1.3 }]]) {
          for (const tab of ['train', 'program', 'analytics']) {
            const p = await open(at('mid-plan-normal', tab), opts);
            await look(p, `${tab}, ${size}`);
            if (tab === 'train') await p.keep();
          }
          const p = await open(at('mid-plan-normal'), opts);
          await p.press('Open Treise AI coach', { settle: 1200 });
          await look(p, `coach, ${size}`);
        }
        ok(!wide.length, wide.join(' | '));
      } },
      { good: 'The end of every page can be read above the bar at the bottom, which steps back while scrolling down and returns on the way up.', async check(open) {
        for (const tab of ['train', 'program', 'analytics']) {
          const p = await open(at('mid-plan-normal', tab));
          await p.evaluate(`document.querySelectorAll('button').forEach((b) => { if (/local test|test pill/i.test(b.getAttribute('aria-label') || b.innerText)) b.closest('div[class*="fixed"]')?.remove(); })`);
          await p.evaluate('scrollTo(0, document.documentElement.scrollHeight)');
          await p.wait(900);
          const hidden = await p.q(`(() => { const main = document.querySelector('main') ?? document.body; const last = [...main.querySelectorAll('button, p, span, h2, h3')].filter((e) => window.__qa.shown(e) && e.innerText?.trim() && !e.closest('nav') && getComputedStyle(e).position !== 'fixed' && !e.closest('[class*="fixed"]')).map((e) => ({ t: e.innerText.trim().slice(0, 40), b: e.getBoundingClientRect().bottom })).sort((a, b) => b.b - a.b)[0]; const bar = document.querySelector('nav[aria-label]')?.getBoundingClientRect(); return last && bar && last.b > bar.top + 1 ? last.t + ' ends at ' + Math.round(last.b) + ', the bar starts at ' + Math.round(bar.top) : null; })()`);
          ok(!hidden, `${tab}: ${hidden}`);
          if (tab === 'train') await p.keep();
          await p.evaluate('scrollTo(0, 0)');
          await p.wait(900);
          ok(await p.has('Program tab'), `${tab}: the bar did not come back`);
        }
      } },
      { good: 'With reduced motion on, nothing slides or bounces.', async check(open) {
        const p = await open(at('mid-plan-normal'), { reducedMotion: true });
        const moving = async () => p.evaluate(`document.getAnimations().filter((a) => { const t = a.effect?.getComputedTiming(); const props = (a.effect?.getKeyframes() ?? []).flatMap((k) => Object.keys(k)); return a.playState === 'running' && t.duration > 50 && props.some((x) => /transform|translate|scale|rotate|^(top|left|height|width)$/.test(x)); }).map((a) => (a.animationName || a.transitionProperty) + ' on ' + (a.effect.target?.getAttribute('aria-label') || a.effect.target?.className || '').toString().slice(0, 50))`);
        const seen = [];
        for (const name of ['Program tab', 'Progress tab', 'Workout tab', 'Open Treise AI coach']) {
          await p.press(name, { settle: 60 });
          seen.push(...(await moving()));
          await p.wait(600);
        }
        ok(!seen.length, [...new Set(seen)].join(' | '));
      } },
    ],
  },
];

/** The app as it is released, for what only a release does (opening with no connection). Built once, when first needed. */
let built;
const builtApp = () => (built ??= (async () => {
  const out = path.resolve('qa', 'gold-build');
  const env = { ...process.env, TREISE_LOCAL_TEST: '', VITE_LOCAL_TEST_COPY: '' };
  await new Promise((yes, no) => spawn('npx', ['vite', 'build', '--outDir', out, '--emptyOutDir', '--logLevel', 'error'], { env, stdio: 'ignore' }).on('exit', (code) => (code ? no(new Error('The release build failed')) : yes())));
  servers.push(spawn('npx', ['vite', 'preview', '--outDir', out, '--port', String(PORT + 1), '--host', '127.0.0.1', '--strictPort'], { env, stdio: 'ignore' }));
  const site = `http://127.0.0.1:${PORT + 1}/`;
  await waitForServer(site);
  return site;
})());
const servers = [];

/* ---- Running it ---------------------------------------------------------------------------------------- */

async function waitForServer(url, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

const reportFile = path.resolve('docs', 'quality', 'gold-standard.md');
const dataFile = path.resolve('docs', 'quality', 'gold-standard.json');
const pictureDir = path.resolve('docs', 'quality', 'gold');

/** What this computer can't check, and why. Every other athlete change (ACTIONS, SCREEN_ACTIONS) is in a standard's `covers`; suite 85 checks that. */
const NOT_CHECKED = [
  { what: 'Signing in and out with Google', covers: ['sign_in', 'sign_out'], why: 'Needs a real Google account.' },
  { what: 'Google Drive backup and restore', covers: ['set_cloud_backup', 'restore_cloud_backup'], why: 'Needs a real Google account.' },
  { what: 'Workouts, steps and sleep from Health Connect', covers: ['set_health_connect'], why: 'Needs the Android app on a phone.' },
  { what: 'Scanning a barcode with the camera', covers: [], why: 'Needs a phone camera and a real product. Typing the barcode is checked.' },
  { what: 'The phone keyboard, vibration and lock-screen rest alert', covers: [], why: 'Needs a real phone.' },
  { what: 'Coach answers written by Google’s Gemini', covers: [], why: 'Checked separately against the real model with npm run eval:coach. The coach checks here use the app’s own answers.' },
];

/** Where each phone starts, in words. */
const START = {
  'fresh-onboarding': 'a new athlete who has never opened it',
  'starter-day1-calibrated': 'an athlete about to do their first workout',
  'mid-plan-normal': 'an athlete in week 3 of a 4-day plan',
  'returning-cycle-2': 'an athlete who has finished a whole plan',
  'recovery-gate-blocked': 'an athlete whose muscles are still recovering from yesterday',
  'amber-shield': 'an athlete with low recovery today',
  'primed-progression': 'an athlete who reached every target last time',
  'today-finished': 'an athlete who has trained today',
  'home-gym': 'an athlete who trains at home',
  'travel-bodyweight': 'an athlete who is travelling without equipment',
  'imperial-lb': 'an athlete who uses pounds',
  'strength-imbalances-female': 'an athlete with a long history and one side stronger',
  'active-days-wearables': 'an athlete with a connected watch',
  'showcase-strength': 'the showcase athlete, 28 weeks in',
  'showcase-low-recovery': 'the showcase athlete on a low-recovery day',
};

/** Presses of the same kind in a row become one line. */
const inWords = (steps) => {
  const out = [];
  for (const step of steps) {
    const last = out[out.length - 1];
    if (last?.step === step) last.times += 1;
    else out.push({ step, times: 1 });
  }
  return out.map(({ step, times }) => (times > 1 ? `${step}, ${times} times` : step));
};

function report(results) {
  const rows = STANDARD.map((uc) => {
    const mine = results.filter((r) => r.uc === uc.id);
    const lines = mine.map((r) => `| ${r.id} | ${r.good} | ${r.pass ? 'Met' : `**Not met:** ${r.why.replace(/\|/g, '/').replace(/\s+/g, ' ').slice(0, 220)}`} |`);
    return `## ${uc.id}: ${uc.title}\n\n${uc.goal}\n\n**${mine.filter((r) => r.pass).length} of ${mine.length} met**\n\n| ID | What good looks like | Result |\n|---|---|---|\n${lines.join('\n')}\n`;
  });
  const met = results.filter((r) => r.pass).length;
  return `# The gold standard\n\nWhat each use case must do for the athlete, checked by using the real app at phone size. Written by \`npm run qa:gold\` from \`scripts/qaGold.mjs\`; change it there.\n\n**${met} of ${results.length} met.**\n\n${rows.join('\n')}`;
}

/** Pictures change a little on every run, so one that exists is kept unless it is asked for again. */
function savePictures(results) {
  fs.mkdirSync(pictureDir, { recursive: true });
  const names = new Set(results.map((r) => `${r.id}.webp`));
  // Last time's pictures of a failure, or of a different standard that had this number, are taken again.
  const last = fs.existsSync(dataFile) ? JSON.parse(fs.readFileSync(dataFile, 'utf8')).useCases.flatMap((u) => u.standards) : [];
  const fits = (r) => last.some((l) => l.id === r.id && l.good === r.good && l.met);
  for (const f of fs.readdirSync(pictureDir)) if (!names.has(f)) fs.rmSync(path.join(pictureDir, f));
  for (const r of results) {
    const file = path.join(pictureDir, `${r.id}.webp`);
    if (r.image && (!r.pass || process.env.QA_GOLD_PICTURES || !fits(r) || !fs.existsSync(file))) fs.writeFileSync(file, r.image);
  }
}

const asData = (results) => ({
  ranOn: new Date().toISOString().slice(0, 10),
  met: results.filter((r) => r.pass).length,
  total: results.length,
  useCases: STANDARD.map((uc) => ({
    id: uc.id, title: uc.title, goal: uc.goal,
    standards: results.filter((r) => r.uc === uc.id).map((r) => ({ id: r.id, good: r.good, covers: r.covers ?? [], met: r.pass, ...(r.pass ? {} : { why: r.why.slice(0, 400) }), steps: r.steps, picture: fs.existsSync(path.join(pictureDir, `${r.id}.webp`)) ? `docs/quality/gold/${r.id}.webp` : null })),
  })),
  notChecked: NOT_CHECKED,
});

async function main() {
  const wanted = process.argv.slice(2).map((a) => a.toUpperCase());
  const jobs = STANDARD.flatMap((uc) => uc.standards.map((s, i) => ({ uc: uc.id, id: `${uc.id}.${i + 1}`, ...s }))).filter((j) => !wanted.length || wanted.includes(j.uc) || wanted.includes(j.id));
  if (!jobs.length) throw new Error(`No standard matches ${wanted.join(', ')}`);
  const server = spawn('npx', ['vite', '--port', String(PORT), '--host', '127.0.0.1', '--strictPort'], { env: { ...process.env, TREISE_LOCAL_TEST: '1', VITE_LOCAL_TEST_COPY: 'true' }, stdio: 'ignore' });
  let browser;
  const results = [];
  try {
    await waitForServer(`${BASE}/`);
    browser = await launchBrowser();
    await (await openPhone(browser, at('mid-plan-normal'), { settle: 6000 })).close(); // warm the dev server
    const queue = [...jobs];
    await Promise.all(
      Array.from({ length: PARALLEL }, async () => {
        for (let job = queue.shift(); job; job = queue.shift()) {
          const phones = [];
          const open = async (url, opts) => {
            const p = await openPhone(browser, url, { day: CLOCK ? daysUntil(CLOCK) : 0, ...opts });
            phones.push(p);
            p.steps.unshift(`Open the app as ${START[new URL(url).searchParams.get('scenario')] ?? 'a new athlete'}`);
            return p;
          };
          let why = '';
          try {
            await Promise.race([job.check(open), new Promise((_, no) => setTimeout(() => no(new Error('Took over 4 minutes')), 240000))]);
            const errors = phones.flatMap((p) => p.errors).filter((e) => !/GSI_LOGGER/.test(e)); // Google's own sign-in script, which cannot run in a test browser
            if (errors.length) why = `Error on the page: ${errors[0]}`;
          } catch (err) {
            why = err.message;
            if (phones.length) {
              fs.mkdirSync(path.resolve('qa', 'gold'), { recursive: true });
              await phones[phones.length - 1].shot(path.resolve('qa', 'gold', `${job.id}.png`)).catch(() => {});
            }
          }
          const steps = phones.flatMap((p) => inWords(p.steps));
          const image = await phones[phones.length - 1]?.picture().catch(() => null);
          for (const p of phones) await p.close();
          results.push({ ...job, pass: !why, why, steps, image });
          console.log(`${why ? '✗' : '✓'} ${job.id} ${job.good}${why ? `\n    ${why.slice(0, 700)}` : ''}`);
        }
      })
    );
  } finally {
    browser?.close();
    server.kill('SIGTERM');
    for (const s of servers) s.kill('SIGTERM');
    fs.rmSync(path.resolve('qa', 'gold-build'), { recursive: true, force: true });
  }
  results.sort((a, b) => jobs.findIndex((j) => j.id === a.id) - jobs.findIndex((j) => j.id === b.id));
  const met = results.filter((r) => r.pass).length;
  console.log(`\n${met} of ${results.length} standards met`);
  if (!wanted.length && !CLOCK) {
    fs.writeFileSync(reportFile, report(results));
    savePictures(results);
    fs.writeFileSync(dataFile, `${JSON.stringify(asData(results), null, 1)}\n`);
    writeQaStatus('gold', { at: new Date().toISOString(), ...gitState(), met, total: results.length, notMet: results.filter((r) => !r.pass).map(({ id, good, why }) => ({ id, good, why: why.slice(0, 300) })) });
    console.log(`Report: ${path.relative(process.cwd(), reportFile)}`);
  }
  if (met < results.length) process.exitCode = 1;
}

await main();
process.exit(process.exitCode ?? 0);
