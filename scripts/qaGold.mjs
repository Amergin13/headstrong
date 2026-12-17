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
 * Prints a score per use case and writes docs/quality/gold-standard.md, which is this file's STANDARD as a
 * table. Add a standard here for every bug an athlete could meet; never loosen one to make it pass.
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
  await p.press('Build my plan');
  if (home) {
    await p.choose('Home');
    await p.press('Gym');
  }
  for (const d of on) await p.choose(d, { settle: 150 });
  await p.choose(lifted);
  await p.press('Start my first workout', { settle: 2500 });
}

const skipRest = async (p) => {
  if (await p.has('Skip rest')) await p.press('Skip rest');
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
      { good: 'The first workout takes at most 8 taps, and every chosen answer shapes it.', async check(open) {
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
        await p.press('Build my plan');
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
      { good: 'An athlete’s own spreadsheet becomes their program, at their own weights, after they confirm.', async check(open) {
        const p = await open(at('fresh-onboarding'));
        await p.press('Import my plan or log');
        await p.press('A plan spreadsheet');
        await p.upload('Choose training program file', 'block.csv', 'Day,Exercise,Sets,Reps,Weight\n1,Squat,3,5,100 kg\n1,Bench Press,3,8,\n2,Deadlift,3,5,120 kg\n2,Barbell Row,3,8,\n');
        ok(!(await p.savedJson('treise_profile_v3'))?.customPlans?.length, 'Saved before the athlete confirmed');
        await p.press('Import program', { settle: 2500 });
        const sets = await p.sets('Barbell back squat');
        ok(sets?.filter((s) => /^Set/.test(s.set)).every((s) => s.weight === '100' && s.reps === '5') && sets.length >= 3, `Squat reads ${JSON.stringify(sets)}`);
      } },
      { good: 'An imported workout log sets the first weights, so there is no calibration week.', async check(open) {
        const p = await open(at('fresh-onboarding'));
        const rows = [40, 33, 26, 19, 12, 5].flatMap((ago, i) => {
          const d = new Date(p.now() - ago * 864e5);
          const when = `${d.getDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()]} ${d.getFullYear()}, 18:00`;
          return [0, 1, 2].flatMap((s) => [`"Full",${JSON.stringify(when)},${JSON.stringify(when)},"Squat (Barbell)",${s},normal,${100 + i * 2.5},8`, `"Full",${JSON.stringify(when)},${JSON.stringify(when)},"Bench Press (Barbell)",${s},normal,${60 + i},8`]);
        });
        await p.press('Import my plan or log');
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
      { good: 'A logged set survives closing the app, and one tap undoes it.', async check(open) {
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
        const page = await p.text();
        const moved = /moved up to/i.test(page);
        ok(!(moved && /stayed at (their|the) current level/i.test(t + page)), 'Says the weights stayed the same while a lift says it moved up');
      } },
      { good: 'Finishing keeps the workout even if the app closes before Done is pressed.', async check(open) {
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
      { good: 'After a month off, nothing is heavier than last time and the plan is where it was left.', async check(open) {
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
          const cards = await p.evaluate(`[...document.querySelectorAll('[role="table"]')].map((t) => ({ name: t.getAttribute('aria-label').replace(/ sets$/, ''), text: (t.closest('.wk-card') ?? t.parentElement).innerText }))`);
          for (const c of cards) {
            const m = /(?:keep|lift|move up to|go to)\s+([\d.]+)\s*(?:kg|lb)[^.]*?aim for (\d+) reps/i.exec(c.text);
            if (!m) continue;
            const set = (await p.sets(c.name)).filter((s) => /^Set/.test(s.set));
            ok(set.some((s) => s.weight === m[1]) && set.some((s) => s.reps === m[2]), `${sc}, ${c.name}: says ${m[1]} for ${m[2]}; table has ${set.map((s) => `${s.weight}×${s.reps}`).join(', ')}`);
          }
        }
      } },
    ],
  },
  {
    id: 'UC4', title: 'Swap and location: gym, home, travel',
    goal: 'When the kit or the place changes, the workout still trains the same muscles, and going back loses nothing.',
    standards: [
      { good: 'A swap for today changes today only.', async check(open) {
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
      { good: 'A permanent swap is saved to the plan, listed on Program, and one tap there puts the exercise back.', async check(open) {
        const p = await open(at('mid-plan-normal'));
        const before = await p.tables();
        await p.press(`More options for ${before[0]}`);
        await p.press('Swap exercise', { settle: 1200 });
        await p.press('Swap permanently in plan', { settle: 1200 });
        const after = await p.savedJson('treise_profile_v3');
        ok((after.programOverrides ?? []).length >= 1, 'Nothing was saved to the plan');
        await p.press('Program tab');
        await p.press('Remove change: ', { settle: 1200 });
        await p.press('Workout tab');
        ok(same(await p.tables(), before), `Undo left ${(await p.tables()).join(', ')}`);
        ok(!((await p.savedJson('treise_profile_v3')).programOverrides ?? []).length, 'Undo left the change in the plan');
      } },
      { good: 'Home uses only the kit the athlete has, and Gym brings the original workout back exactly.', async check(open) {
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
      { good: 'Low recovery offers about 5% lighter in one tap and the planned weights back in one more.', async check(open) {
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
    ],
  },
  {
    id: 'UC6', title: 'Program: is it working, where am I, what changes',
    goal: 'In one look: what this week holds, whether the plan is working, and one change worth making.',
    standards: [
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
      { good: 'Accepting a suggestion changes the plan once, says so, lists it, and one tap takes it out.', async check(open) {
        const p = await open(at('mid-plan-normal', 'program'));
        const before = (await p.savedJson('treise_profile_v3')).programOverrides ?? [];
        const card = (await p.controls()).map((c) => c.replace(/^\w+: /, '')).find((c) => /^accept: add 2 sets/i.test(c));
        ok(card, 'No suggestion to add sets');
        await p.press(card, { settle: 400 });
        const said = await p.text();
        await p.wait(800);
        const after = (await p.savedJson('treise_profile_v3')).programOverrides ?? [];
        ok(after.length === before.length + 1, `${after.length - before.length} changes saved`);
        ok(/applied to your plan/i.test(said), 'Nothing confirms the change');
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
      { good: 'Changing program keeps the training history, and the old program’s place.', async check(open) {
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
    ],
  },
  {
    id: 'UC7', title: 'Progress: strength, body, insights',
    goal: 'The athlete sees whether it is working, from their own logs, with each fact said once.',
    standards: [
      { good: 'A weigh-in shows straight away, and logging again the same day corrects a mistake.', async check(open) {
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
      { good: 'Deleting a past workout asks first and takes it out of every total.', async check(open) {
        const p = await open(at('mid-plan-normal', 'program'));
        const before = (await p.savedJson('treise_workouts_v3')).length;
        await p.press('Upper body A, completed');
        await p.press('Delete workout');
        ok((await p.savedJson('treise_workouts_v3')).length === before, 'Deleted without asking');
        await p.press('Confirm delete', { settle: 1200 });
        ok((await p.savedJson('treise_workouts_v3')).length === before - 1, 'The workout is still saved');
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
      { good: 'An action does what was asked, says so, and Undo restores it.', async check(open) {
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
      { good: 'Nothing is sent to Google until the athlete allows it, and Not now is respected.', async check(open) {
        const p = await open(at('mid-plan-normal'));
        await openCoach(p);
        await ask(p, 'How is my bench press going?');
        const sent = p.requests.filter((r) => r.method === 'POST' && /coach\/generate/.test(r.url));
        ok(!sent.length, `${sent.length} requests went to the coach model after Not now`);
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
      { good: 'Switching to lb and back leaves every weight as it was.', async check(open) {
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
        await unit('kg');
        ok(same(await snapshot(p), before), `Weights changed: ${JSON.stringify(Object.entries(await snapshot(p)).filter(([n, s]) => !same(s, before[n])).map(([n, s]) => [n, before[n]?.map((x) => x.weight), s.map((x) => x.weight)]).slice(0, 3))}`);
        ok(same((await p.savedJson('treise_workouts_v3')).map((w) => w.exercises), history.map((w) => w.exercises)), 'Past workouts changed');
      } },
      { good: 'A backup restores everything on a new phone.', async check(open) {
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
      { good: 'Delete all data asks first, then leaves nothing.', async check(open) {
        const p = await open(at('mid-plan-normal'));
        await openSettings(p, 'Data backup & privacy');
        await p.press('Delete all data');
        ok((await p.savedJson('treise_workouts_v3'))?.length > 0, 'Deleted without asking');
        await p.press('Confirm erase', { settle: 2500 });
        await p.goto(`${BASE}/`);
        const w = await p.savedJson('treise_workouts_v3');
        ok(!w || !w.length, `${w?.length} workouts are still saved`);
        ok(await p.has('Build my plan'), 'Onboarding does not start again');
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
      { good: 'The coach opened on Nutrition talks about food, adds an everyday food from a sentence, and undoes it; nothing about it is sent.', async check(open) {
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
    ],
  },
];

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

function report(results) {
  const rows = STANDARD.map((uc) => {
    const mine = results.filter((r) => r.uc === uc.id);
    const lines = mine.map((r) => `| ${r.id} | ${r.good} | ${r.pass ? 'Met' : `**Not met:** ${r.why.replace(/\|/g, '/').replace(/\s+/g, ' ').slice(0, 220)}`} |`);
    return `## ${uc.id}: ${uc.title}\n\n${uc.goal}\n\n**${mine.filter((r) => r.pass).length} of ${mine.length} met**\n\n| ID | What good looks like | Result |\n|---|---|---|\n${lines.join('\n')}\n`;
  });
  const met = results.filter((r) => r.pass).length;
  return `# The gold standard\n\nWhat each use case must do for the athlete, checked by using the real app at phone size. Written by \`npm run qa:gold\` from \`scripts/qaGold.mjs\`; change it there.\n\n**${met} of ${results.length} met.**\n\n${rows.join('\n')}`;
}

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
          for (const p of phones) await p.close();
          results.push({ ...job, pass: !why, why });
          console.log(`${why ? '✗' : '✓'} ${job.id} ${job.good}${why ? `\n    ${why.slice(0, 700)}` : ''}`);
        }
      })
    );
  } finally {
    browser?.close();
    server.kill('SIGTERM');
  }
  results.sort((a, b) => jobs.findIndex((j) => j.id === a.id) - jobs.findIndex((j) => j.id === b.id));
  const met = results.filter((r) => r.pass).length;
  console.log(`\n${met} of ${results.length} standards met`);
  if (!wanted.length && !CLOCK) {
    fs.writeFileSync(reportFile, report(results));
    writeQaStatus('gold', { at: new Date().toISOString(), ...gitState(), met, total: results.length, notMet: results.filter((r) => !r.pass).map(({ id, good, why }) => ({ id, good, why: why.slice(0, 300) })) });
    console.log(`Report: ${path.relative(process.cwd(), reportFile)}`);
  }
  if (met < results.length) process.exitCode = 1;
}

await main();
process.exit(process.exitCode ?? 0);
