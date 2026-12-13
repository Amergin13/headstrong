import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CHROME_PATH, launchBrowser, openPhonePage } from './cdpBrowser.mjs';

const PORT = 5175;
const BASE_URL = `http://127.0.0.1:${PORT}`;

async function waitForServer(url, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry until ready
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for local test server at ${url}`);
}

function assertProductionDistClean() {
  const distAssetsDir = path.resolve(process.cwd(), 'dist', 'assets');
  if (!fs.existsSync(distAssetsDir)) {
    console.log('ℹ️  dist/assets not built yet; skipping prod leakage check.');
    return;
  }
  const jsFiles = fs.readdirSync(distAssetsDir).filter((f) => f.endsWith('.js'));
  for (const f of jsFiles) {
    const content = fs.readFileSync(path.join(distAssetsDir, f), 'utf8');
    assert.ok(
      !content.includes('Treise Local Test Lab') && !content.includes('treise_local_active_scenario_v1'),
      `Production bundle ${f} must not contain local test harness code`
    );
  }
  console.log(`✓ Production dist/assets (${jsFiles.length} JS chunks) contains zero local test harness code`);
}

async function verifyLocalApiRoutes() {
  const getCoach = await fetch(`${BASE_URL}/api/coach/generate`);
  assert.equal(getCoach.status, 200, 'GET /api/coach/generate should return 200');
  const coachInfo = await getCoach.json();
  assert.equal(typeof coachInfo.configured, 'boolean');
  assert.ok(coachInfo.model, 'GET /api/coach/generate returns model');

  // The proxy answers the app only: a request without the app's origin is refused.
  const strangerCoach = await fetch(`${BASE_URL}/api/coach/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userPrompt: 'test' }),
  });
  assert.equal(strangerCoach.status, 403, 'POST /api/coach/generate without the app origin should return 403');
  const postCoach = await fetch(`${BASE_URL}/api/coach/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: new URL(BASE_URL).origin },
    body: JSON.stringify({ userPrompt: 'test' }),
  });
  assert.ok(
    coachInfo.configured ? postCoach.status === 200 : postCoach.status === 503,
    `POST /api/coach/generate returned unexpected status ${postCoach.status}`
  );

  for (const route of ['/api/whoop/token', '/api/strava/token']) {
    const r = await fetch(`${BASE_URL}${route}`);
    assert.equal(r.status, 200, `GET ${route} should return 200`);
    const body = await r.json();
    assert.equal(typeof body.configured, 'boolean', `GET ${route} should return configured flag`);
  }
  const deadFitbit = await fetch(`${BASE_URL}/api/fitbit/token`);
  assert.equal(deadFitbit.status, 404, 'Decommissioned GET /api/fitbit/token should return 404');
  console.log('✓ Local /api/* middleware routes executed cleanly (coach, whoop, strava; dead fitbit 404)');
}

function verifyAllScenariosInChrome() {
  if (!fs.existsSync(CHROME_PATH)) {
    console.log('ℹ️  Google Chrome not found; skipping headless DOM render checks.');
    return;
  }

  const expectations = [
    ['fresh-onboarding', ['Know exactly what to lift today', 'role="dialog"', 'Local Test Lab']],
    ['starter-day1-calibrated', ['Week 1: Start at weights that fit you', 'Barbell Back Squat', 'Open Local Test Lab']],
    ['mid-plan-normal', ['Upper', 'this week', 'Open Local Test Lab']],
    ['returning-cycle-2', ['Cycle 2', '6-week starter plan', 'Open Local Test Lab']],
    // Recovery news shows in the recovery advisory, the only place it appears before the first set (no briefing card, H1-19).
    ['recovery-gate-blocked', ['Muscles still recovering', 'Go lighter today']],
    ['amber-shield', ['aria-label="Recovery advisory"', 'Low recovery', 'Go lighter today', 'Open Local Test Lab'], ['Start workout']],
    // A good recovery day changes nothing, so no recovery card shows (H1-11: recovery is in context only).
    ['primed-progression', ['Barbell Back Squat'], ["You're ready to push it", 'Recovery advisory', 'Go lighter today']],
    ['today-finished', ['Completed', 'sets', 'Open Local Test Lab']],
    ['home-gym', ['Dumbbell', 'Open Local Test Lab']],
    ['travel-bodyweight', ['Push-Up', 'Open Local Test Lab']],
    ['imperial-lb', ['lb', 'Open Local Test Lab']],
    ['strength-imbalances-female', ['Strength', 'Chin-up', 'Open Local Test Lab']],
    ['active-days-wearables', ['Progress', 'Next level up', 'Open Local Test Lab']],
  ];

  const tmpProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'treise-e2e-'));
  try {
    for (const [id, tokens, absent = []] of expectations) {
      const url = `${BASE_URL}/?scenario=${encodeURIComponent(id)}`;
      const dom = execFileSync(
        CHROME_PATH,
        [
          '--headless=new',
          '--no-sandbox',
          '--disable-gpu',
          '--log-level=3',
          `--user-data-dir=${tmpProfile}`,
          '--window-size=412,915',
          '--virtual-time-budget=3500',
          '--dump-dom',
          url,
        ],
        { encoding: 'utf8', maxBuffer: 15 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }
      );
      assert.ok(!dom.includes('Something went wrong in'), `Scenario ${id} triggered an ErrorBoundary`);
      for (const token of tokens) {
        assert.ok(
          dom.toLowerCase().includes(token.toLowerCase()),
          `Scenario ${id} DOM missing expected text/attribute "${token}"`
        );
      }
      for (const token of absent) {
        assert.ok(!dom.toLowerCase().includes(token.toLowerCase()), `Scenario ${id} DOM shows "${token}", which should not appear`);
      }
      console.log(`✓ Scenario "${id}" rendered cleanly (${tokens.join(', ')}${absent.length ? `; not ${absent.join(', ')}` : ''})`);
    }
  } finally {
    fs.rmSync(tmpProfile, { recursive: true, force: true });
  }
}

/**
 * H1-02: the Workout tab shows exactly the engine's prescription. For each scenario, every set's
 * weight, reps and reps in reserve rendered on screen must equal what the load engine prescribed
 * (scripts/scenarioLoads.ts), so no screen can work out its own load.
 */
function verifyRenderedLoadsMatchEngine() {
  if (!fs.existsSync(CHROME_PATH)) {
    console.log('ℹ️  Google Chrome not found; skipping rendered-load checks.');
    return;
  }
  const ids = ['mid-plan-normal', 'primed-progression', 'returning-cycle-2', 'recovery-gate-blocked', 'amber-shield', 'active-days-wearables', 'home-gym', 'imperial-lb'];
  const engine = JSON.parse(
    execFileSync('npx', ['tsx', 'scripts/scenarioLoads.ts', ...ids], { encoding: 'utf8', maxBuffer: 5 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] })
  );
  const tmpProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'treise-loads-'));
  const attr = (tag, name) => new RegExp(`${name}="([^"]*)"`).exec(tag)?.[1];
  let exercises = 0;
  try {
    for (const id of ids) {
      const dom = execFileSync(
        CHROME_PATH,
        ['--headless=new', '--no-sandbox', '--disable-gpu', '--log-level=3', `--user-data-dir=${tmpProfile}`, '--window-size=412,915', '--virtual-time-budget=3500', '--dump-dom', `${BASE_URL}/?scenario=${id}&tab=train`],
        { encoding: 'utf8', maxBuffer: 15 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }
      );
      for (const [name, expected] of Object.entries(engine[id])) {
        // Screen-reader labels use the sentence-case exercise name, so match the name without case.
        const marker = `role="table" aria-label="${name.replace(/&/g, '&amp;').replace(/"/g, '&quot;')} sets"`.toLowerCase();
        const start = dom.toLowerCase().indexOf(marker);
        assert.ok(start >= 0, `Scenario ${id}: no set table for ${name}`);
        const next = dom.indexOf('role="table"', start + marker.length);
        const table = dom.slice(start, next > 0 ? next : undefined);
        const bySet = new Map();
        for (const tag of table.match(/<input[^>]*>/g) ?? []) {
          const label = attr(tag, 'aria-label') ?? '';
          const m = /^((?:Warm-up set|Set) \d+) (.*)$/.exec(label);
          if (!m) continue;
          const row = bySet.get(m[1]) ?? { w: 'BW' };
          const value = attr(tag, 'value') ?? '';
          if (/weight/i.test(m[2])) row.w = value || 'BW';
          else if (/repetitions|seconds/i.test(m[2])) row.r = value;
          else if (/reserve|in the tank/i.test(m[2])) row.i = value;
          bySet.set(m[1], row);
        }
        const shown = [...bySet.values()].map((r) => `${r.w}x${r.r}@${r.i}`);
        assert.deepEqual(shown, expected, `Scenario ${id}: ${name} shows ${shown.join(' ')} but the engine prescribed ${expected.join(' ')}`);
        exercises++;
      }
    }
  } finally {
    fs.rmSync(tmpProfile, { recursive: true, force: true });
  }
  console.log(`✓ Rendered weights, reps and reps in the tank equal the engine's on ${exercises} exercises across ${ids.length} scenarios`);
}

/**
 * Screen copy passes the same checks as the coach's replies: every line of text on each use-case
 * scenario's Workout, Program and Progress tabs goes through runReadAloudQaGate and clinicalAdviceIn
 * (scripts/screenCopy.ts), so a vague word, internal jargon or medical advice on a screen fails here.
 */
function verifyScreenCopy() {
  if (!fs.existsSync(CHROME_PATH)) {
    console.log('ℹ️  Google Chrome not found; skipping screen copy checks.');
    return;
  }
  const ids = ['starter-day1-calibrated', 'mid-plan-normal', 'returning-cycle-2', 'recovery-gate-blocked', 'amber-shield', 'today-finished', 'home-gym', 'travel-bodyweight', 'imperial-lb', 'strength-imbalances-female', 'active-days-wearables'];
  const tabs = ['train', 'program', 'analytics'];
  const tmpProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'treise-copy-'));
  const screens = {};
  const decode = (t) => t.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  try {
    for (const id of ids) {
      for (const tab of tabs) {
        const dom = execFileSync(
          CHROME_PATH,
          ['--headless=new', '--no-sandbox', '--disable-gpu', '--log-level=3', `--user-data-dir=${tmpProfile}`, '--window-size=412,915', '--virtual-time-budget=3500', '--dump-dom', `${BASE_URL}/?scenario=${id}&tab=${tab}`],
          { encoding: 'utf8', maxBuffer: 15 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }
        );
        const text = decode(
          dom
            .replace(/<(script|style|svg|noscript)[\s\S]*?<\/\1>/gi, '')
            .replace(/<\/?(p|div|li|h[1-6]|button|section|header|footer|tr|td|th|label|ul|ol|br|article|aside|nav|dialog)\b[^>]*>/gi, '\n')
            .replace(/<[^>]+>/g, '')
        );
        screens[`${id} / ${tab}`] = text
          .split('\n')
          .map((l) => l.replace(/\s+/g, ' ').trim())
          .filter((l) => l.length > 2 && /[a-z]/i.test(l) && !/Local Test Lab|^Test: /.test(l)); // the dev-only test banner
      }
    }
  } finally {
    fs.rmSync(tmpProfile, { recursive: true, force: true });
  }
  const file = path.join(os.tmpdir(), `treise-screen-copy-${process.pid}.json`);
  fs.writeFileSync(file, JSON.stringify(screens));
  const found = JSON.parse(execFileSync('npx', ['tsx', 'scripts/screenCopy.ts', file], { encoding: 'utf8', maxBuffer: 5 * 1024 * 1024, stdio: ['ignore', 'pipe', 'inherit'] }));
  fs.rmSync(file, { force: true });
  const lines = Object.values(screens).reduce((n, l) => n + l.length, 0);
  const failures = Object.entries(found).flatMap(([screen, items]) => items.map((i) => `${screen}: "${i.line.slice(0, 90)}" (${i.problems.join('; ')})`));
  assert.equal(failures.length, 0, `Screen copy fails the copy checks:\n  ${failures.join('\n  ')}`);
  console.log(`✓ Screen copy: ${lines} lines on ${Object.keys(screens).length} screens pass the read-aloud, plain-word, vague-word and medical checks`);
}

/** In-page helpers for the click-through check: read a set table, click, type like a person. */
const PAGE_HELPERS = String.raw`window.__q = {
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  read(name) {
    const t = [...document.querySelectorAll('[role="table"]')].find((e) => (e.getAttribute('aria-label') || '').toLowerCase() === (name + ' sets').toLowerCase());
    if (!t) return null;
    const rows = new Map();
    for (const i of t.querySelectorAll('input')) {
      const m = /^((?:Warm-up set|Set) \d+) (.*)$/.exec(i.getAttribute('aria-label') || '');
      if (!m) continue;
      const r = rows.get(m[1]) ?? { w: 'BW' };
      if (/weight/i.test(m[2])) r.w = i.value || 'BW';
      else if (/repetitions|seconds/i.test(m[2])) r.r = i.value;
      else if (/reserve|in the tank/i.test(m[2])) r.i = i.value;
      rows.set(m[1], r);
    }
    return [...rows.values()].map((r) => r.w + 'x' + r.r + '@' + r.i);
  },
  find(text) {
    const leaf = [...document.querySelectorAll('button, [role="menuitem"], span, div')].find(
      (e) => (e.getAttribute('aria-label') || '').toLowerCase().startsWith(text.toLowerCase()) || (e.children.length === 0 && e.textContent.trim() === text)
    );
    return leaf ? leaf.closest('button, [role="menuitem"]') ?? leaf : null;
  },
  async click(text) {
    const el = this.find(text);
    if (!el) throw new Error('No control "' + text + '"');
    el.scrollIntoView({ block: 'center' });
    el.click();
    await this.sleep(400);
  },
  async type(input, value) {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await this.sleep(300);
  },
};`;

/**
 * H1-02: the Workout tab's in-workout actions are wired to the load engine. In Chrome, for each
 * scenario: log the second working set at 5 kg (or the lb equivalent) more, add a set, add a
 * warm-up, then add an exercise from the Add exercise sheet. After each step the set table must
 * equal what the engine gives for the same actions (scripts/scenarioActions.ts).
 */
async function verifyWorkoutActionsMatchEngine() {
  if (!fs.existsSync(CHROME_PATH)) {
    console.log('ℹ️  Google Chrome not found; skipping click-through checks.');
    return;
  }
  const ids = ['primed-progression', 'mid-plan-normal', 'amber-shield', 'imperial-lb', 'home-gym'];
  const engine = JSON.parse(
    execFileSync('npx', ['tsx', 'scripts/scenarioActions.ts', ...ids], { encoding: 'utf8', maxBuffer: 5 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] })
  );
  const browser = await launchBrowser();
  try {
    for (const id of ids) {
      const want = engine[id];
      const page = await openPhonePage(browser, `${BASE_URL}/?scenario=${id}&tab=train`);
      try {
        await page.evaluate(PAGE_HELPERS);
        const name = JSON.stringify(want.exercise);
        const step = async (label, script, expected) => {
          const shown = await page.evaluate(`(async () => { const q = window.__q; ${script}; await q.sleep(500); return q.read(${name}); })()`);
          assert.deepEqual(shown, expected, `Scenario ${id}, ${label}: screen shows ${JSON.stringify(shown)} but the engine gives ${JSON.stringify(expected)}`);
        };
        await step(
          `${want.edit.label} logged at ${want.edit.weight}`,
          `const w = [...([...document.querySelectorAll('[role="table"]')].find((e) => (e.getAttribute('aria-label') || '').toLowerCase() === (${name} + ' sets').toLowerCase())?.querySelectorAll('input') ?? [])].find((i) => (i.getAttribute('aria-label') || '').startsWith(${JSON.stringify(want.edit.label + ' ')}) && /weight/i.test(i.getAttribute('aria-label')));
           if (!w) throw new Error('No weight input for ${want.edit.label}');
           await q.type(w, ${JSON.stringify(want.edit.weight)});
           await q.click(${JSON.stringify('Complete ' + want.edit.label.toLowerCase())})`,
          want.afterEdit
        );
        const added = await page.evaluate(`(async () => {
          const q = window.__q;
          await q.click('Workout options');
          await q.click('Add exercise');
          await q.type(document.querySelector('input[type="search"]'), 'incline');
          const pick = [...document.querySelectorAll('button')].find((b) => b.textContent.toLowerCase().startsWith(${JSON.stringify(want.added.name.toLowerCase())}));
          if (!pick) throw new Error('Add exercise sheet has no ${want.added.name}');
          pick.click();
          await q.sleep(800);
          return q.read(${JSON.stringify(want.added.name)});
        })()`);
        assert.deepEqual(added, want.added.sets, `Scenario ${id}, Add exercise: screen shows ${JSON.stringify(added)} but the engine gives ${JSON.stringify(want.added.sets)}`);
      } finally {
        await page.close();
      }
      // Swap sheet: the recommended replacement, swapped for today, shows the engine's swap.
      const swapPage = await openPhonePage(browser, `${BASE_URL}/?scenario=${id}&tab=train`);
      try {
        await swapPage.evaluate(PAGE_HELPERS);
        const swap = await swapPage.evaluate(`(async () => {
          const q = window.__q;
          await q.click('More options for ' + ${JSON.stringify(want.swap.from)});
          await q.click('Swap exercise');
          await q.sleep(600);
          const rec = document.querySelector('section[aria-label="Recommended swap"]');
          if (!rec) throw new Error('Swap sheet shows no recommended swap');
          const recommended = rec.textContent;
          const today = [...rec.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Swap for today only');
          if (!today) throw new Error('Recommended swap has no "Swap for today only"');
          today.click();
          await q.sleep(800);
          return { recommended, sets: q.read(${JSON.stringify(want.swap.to)}) };
        })()`);
        assert.ok(
          swap.recommended.toLowerCase().includes(want.swap.to.toLowerCase()),
          `Scenario ${id}: the swap sheet recommends something other than the engine's ${want.swap.to}`
        );
        assert.deepEqual(swap.sets, want.swap.sets, `Scenario ${id}, swap ${want.swap.from} → ${want.swap.to}: screen shows ${JSON.stringify(swap.sets)} but the engine gives ${JSON.stringify(want.swap.sets)}`);
      } finally {
        await swapPage.close();
      }
      // Coach: "why are my weights what they are today" names the weights the Workout tab shows.
      const coachPage = await openPhonePage(browser, `${BASE_URL}/?scenario=${id}&tab=train`);
      try {
        await coachPage.evaluate(PAGE_HELPERS);
        const reply = await coachPage.evaluate(`(async () => {
          const q = window.__q;
          await q.click('Open Treise AI coach');
          await q.sleep(800);
          const box = document.querySelector('[aria-label="Message your coach"]');
          if (!box) throw new Error('No coach message box');
          const proto = box.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
          Object.getOwnPropertyDescriptor(proto, 'value').set.call(box, 'why are my weights what they are today');
          box.dispatchEvent(new Event('input', { bubbles: true }));
          await q.sleep(300);
          await q.click('Send message');
          // The reply streams in: read from the question onwards until every weight has appeared.
          const reply = () => {
            const t = [...document.querySelectorAll('[role="dialog"]')].map((d) => d.innerText).join(' ');
            const at = t.lastIndexOf('why are my weights what they are today');
            return at < 0 ? '' : t.slice(at);
          };
          const want = ${JSON.stringify(want.coachWeights)};
          for (let i = 0; i < 240 && !want.every((w) => reply().includes(w)); i++) await q.sleep(250);
          return reply();
        })()`);
        const missing = want.coachWeights.filter((w) => !reply.includes(w));
        assert.equal(missing.length, 0, `Scenario ${id}: the coach's "why are my weights" answer doesn't name ${missing.join(', ')} shown on the Workout tab`);
      } finally {
        await coachPage.close();
      }
      console.log(`✓ Scenario "${id}": logging a heavier set, Add exercise, the swap sheet and the coach show the engine's numbers`);
    }
  } finally {
    browser.close();
  }
}

async function main() {
  assertProductionDistClean();

  const child = spawn(
    'npx',
    ['vite', '--port', String(PORT), '--host', '127.0.0.1'],
    {
      env: {
        ...process.env,
        TREISE_LOCAL_TEST: '1',
        VITE_LOCAL_TEST_COPY: 'true',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );

  let serverLogs = '';
  child.stdout?.on('data', (d) => {
    serverLogs += d.toString();
  });
  child.stderr?.on('data', (d) => {
    serverLogs += d.toString();
  });

  try {
    await waitForServer(`${BASE_URL}/`);
    await verifyLocalApiRoutes();
    verifyAllScenariosInChrome();
    verifyRenderedLoadsMatchEngine();
    verifyScreenCopy();
    await verifyWorkoutActionsMatchEngine();
    console.log('\nALL LOCAL TEST COPY API & 13 USE-CASE RENDER CHECKS PASSED!');
  } catch (err) {
    console.error('\nLocal test copy verification failed:', err);
    if (serverLogs.trim()) {
      console.error('--- Server logs ---\n' + serverLogs.slice(-2000));
    }
    process.exitCode = 1;
  } finally {
    child.kill('SIGTERM');
  }
}

await main();
