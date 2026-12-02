/**
 * QA screen sweep: renders every Local Test Lab scenario on the Workout, Program and
 * Progress tabs at phone size and writes one contact sheet, grouped by the release use
 * cases (docs/RELEASE_PLAN.md, "Use cases"). Attach or eyeball it on every pull request.
 *
 *   npm run qa:screens            # all use cases
 *   npm run qa:screens -- UC4 UC5 # only the use cases a change touches
 *
 * Output: qa/screens/<branch>-<short sha>/index.html (gitignored).
 */
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gitState, writeQaStatus } from './qa.mjs';
import { launchBrowser } from './cdpBrowser.mjs';

const PORT = 5176;
const BASE_URL = `http://127.0.0.1:${PORT}`;
import { CHROME_PATH } from './cdpBrowser.mjs';
const TABS = [
  ['train', 'Workout'],
  ['program', 'Program'],
  ['analytics', 'Progress'],
];
const PARALLEL = 4;

/** The release use cases and the Local Test Lab scenarios that exercise them. Keep in step with docs/RELEASE_PLAN.md. */
const USE_CASES = [
  { id: 'UC1', title: 'Start: onboarding to first workout', scenarios: ['fresh-onboarding', 'starter-day1-calibrated'] },
  { id: 'UC2', title: 'Train today: targets, logging, finish', scenarios: ['mid-plan-normal', 'today-finished'] },
  { id: 'UC3', title: 'Next session: weights, reps and sets move correctly', scenarios: ['primed-progression', 'mid-plan-normal', 'returning-cycle-2'] },
  { id: 'UC4', title: 'Swap and location: gym, home, travel', scenarios: ['home-gym', 'travel-bodyweight'] },
  { id: 'UC5', title: 'Recovery and readiness', scenarios: ['recovery-gate-blocked', 'amber-shield', 'active-days-wearables'] },
  { id: 'UC6', title: 'Program: where am I, what changes', scenarios: ['mid-plan-normal', 'returning-cycle-2'] },
  { id: 'UC7', title: 'Progress: strength, body, insights', scenarios: ['strength-imbalances-female', 'mid-plan-normal'] },
  { id: 'UC8', title: 'Coach: questions, actions, safety', scenarios: ['mid-plan-normal'] },
  { id: 'UC9', title: 'Units and saved data', scenarios: ['imperial-lb'] },
];

function scenarioIdsInApp() {
  const src = fs.readFileSync(path.resolve('src/localTest/testScenarios.ts'), 'utf8');
  const list = src.slice(src.indexOf('export const SCENARIO_LIST'), src.indexOf('];', src.indexOf('export const SCENARIO_LIST')));
  return new Set([...list.matchAll(/id: '([a-z0-9-]+)'/g)].map((m) => m[1]));
}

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

/** Renders one URL as a 412px-wide phone (full page height) and reports what's wrong on it. */
async function shoot(browser, url, file) {
  const { send, listeners } = browser;
  const problems = [];
  // A fresh browser context per screen, so scenarios never share saved data.
  const { browserContextId } = await send('Target.createBrowserContext');
  const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const onEvent = (msg) => {
    if (msg.sessionId !== sessionId) return;
    if (msg.method === 'Runtime.exceptionThrown') {
      problems.push(`exception: ${msg.params.exceptionDetails.exception?.description?.split('\n')[0] ?? msg.params.exceptionDetails.text}`);
    } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      problems.push(`console error: ${msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 160)}`);
    }
  };
  listeners.add(onEvent);
  try {
    const metrics = { width: 412, height: 915, deviceScaleFactor: 2, mobile: true };
    await send('Emulation.setDeviceMetricsOverride', metrics, sessionId);
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }, sessionId);
    await send('Runtime.enable', {}, sessionId);
    await send('Page.enable', {}, sessionId);
    await send('Page.navigate', { url }, sessionId);
    await new Promise((r) => setTimeout(r, 3500));
    const { result } = await send(
      'Runtime.evaluate',
      {
        returnByValue: true,
        expression: `(() => {
          const vw = window.innerWidth;
          const wide = [...document.querySelectorAll('body *')]
            .filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.right > vw + 1 && getComputedStyle(el).position !== 'fixed'; })
            .filter((el) => !el.closest('[style*="overflow"], .overflow-x-auto, .overflow-x-scroll, .overflow-hidden, .overflow-x-hidden, .overflow-x-clip'))
            .slice(0, 3)
            .map((el) => el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\\s+/).slice(0, 2).join('.') : ''));
          return {
            scrollWidth: document.documentElement.scrollWidth,
            vw,
            height: Math.max(document.documentElement.scrollHeight, document.body.scrollHeight),
            crashed: document.body.innerText.includes('Something went wrong'),
            wide,
          };
        })()`,
      },
      sessionId
    );
    const page = result.value;
    if (page.crashed) problems.push('error screen ("Something went wrong")');
    if (page.scrollWidth > page.vw + 1) {
      problems.push(`page scrolls sideways (${page.scrollWidth}px wide on a ${page.vw}px phone${page.wide.length ? `; e.g. ${page.wide.join(', ')}` : ''})`);
    }
    const height = Math.min(Math.max(page.height, metrics.height), 6000);
    await send('Emulation.setDeviceMetricsOverride', { ...metrics, height }, sessionId);
    await new Promise((r) => setTimeout(r, 400));
    const { data } = await send('Page.captureScreenshot', { format: 'png' }, sessionId);
    fs.writeFileSync(file, Buffer.from(data, 'base64'));
  } catch (err) {
    problems.push(`could not render: ${err.message}`);
  } finally {
    listeners.delete(onEvent);
    await send('Target.closeTarget', { targetId }).catch(() => {});
    await send('Target.disposeBrowserContext', { browserContextId }).catch(() => {});
  }
  return problems;
}

async function runPool(jobs, size) {
  const results = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (next < jobs.length) {
        const job = jobs[next++];
        const problems = await job.run();
        results.push({ ...job, problems });
        process.stdout.write(problems.length ? 'x' : '.');
      }
    })
  );
  process.stdout.write('\n');
  return results;
}

function git(args) {
  try {
    return execFileSync('git', args, { encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
}

function contactSheet(useCases, label, results) {
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const problemsFor = (s, tab) => results.find((r) => r.scenario === s && r.tab === tab)?.problems ?? [];
  const total = results.filter((r) => r.problems.length).length;
  const rows = useCases
    .map(
      (uc) => `<section><h2>${uc.id} · ${esc(uc.title)}</h2>${uc.scenarios
        .map(
          (s) => `<div class="row"><h3>${s}</h3><div class="shots">${TABS.map(([tab, name]) => {
            const problems = problemsFor(s, tab);
            return `<figure${problems.length ? ' class="bad"' : ''}><a href="${s}__${tab}.png"><img loading="lazy" src="${s}__${tab}.png" alt="${s} ${name}"></a><figcaption>${name}${problems
              .map((p) => `<br><b>${esc(p)}</b>`)
              .join('')}</figcaption></figure>`;
          }).join('')}</div></div>`
        )
        .join('')}</section>`
    )
    .join('');
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>QA screens</title>
<style>body{font:14px/1.4 system-ui,sans-serif;margin:16px;background:#111;color:#eee}h1{font-size:20px}h2{font-size:16px;margin:32px 0 8px}h3{font-size:13px;font-weight:500;color:#aaa;margin:12px 0 6px}
.shots{display:flex;gap:12px;overflow-x:auto;align-items:flex-start}figure{margin:0;width:206px;flex:none}img{width:206px;border:1px solid #333;border-radius:8px;display:block}
figcaption{font-size:12px;color:#888;margin-top:4px}figure.bad img{border-color:#e5484d}b{color:#ff8589;font-weight:500}</style>
<h1>QA screens · ${esc(label)}</h1><p>${total ? `<b>${total} screen(s) flagged automatically.</b> ` : 'No automatic flags. '}Check every row for the use cases your change touches: right numbers, right words, nothing broken, clipped or duplicated. Tap a screen for full size.</p>${rows}`;
}

async function main() {
  if (!fs.existsSync(CHROME_PATH)) {
    console.error(`Google Chrome not found at ${CHROME_PATH}. Set CHROME_PATH.`);
    process.exit(1);
  }
  const wanted = process.argv.slice(2).map((a) => a.toUpperCase());
  const useCases = wanted.length ? USE_CASES.filter((uc) => wanted.includes(uc.id)) : USE_CASES;
  if (!useCases.length) {
    console.error(`No use cases match ${wanted.join(', ')}. Known: ${USE_CASES.map((u) => u.id).join(', ')}`);
    process.exit(1);
  }

  const known = scenarioIdsInApp();
  const missing = USE_CASES.flatMap((uc) => uc.scenarios).filter((s) => !known.has(s));
  if (missing.length) {
    console.error(`Use cases name scenarios the Local Test Lab doesn't have: ${[...new Set(missing)].join(', ')}`);
    process.exit(1);
  }

  const label = `${git(['rev-parse', '--abbrev-ref', 'HEAD'])}-${git(['rev-parse', '--short', 'HEAD'])}`;
  const outDir = path.resolve('qa', 'screens', label.replace(/[^\w.-]+/g, '-'));
  fs.mkdirSync(outDir, { recursive: true });

  const server = spawn('npx', ['vite', '--port', String(PORT), '--host', '127.0.0.1', '--strictPort'], {
    env: { ...process.env, TREISE_LOCAL_TEST: '1', VITE_LOCAL_TEST_COPY: 'true' },
    stdio: 'ignore',
  });
  let browser;
  try {
    await waitForServer(`${BASE_URL}/`);
    browser = await launchBrowser();
    // Warm the dev server so the first screenshots aren't of a cold module graph.
    await shoot(browser, `${BASE_URL}/?scenario=mid-plan-normal`, path.join(outDir, '.warmup.png'));
    fs.rmSync(path.join(outDir, '.warmup.png'), { force: true });

    const scenarios = [...new Set(useCases.flatMap((uc) => uc.scenarios))];
    const jobs = scenarios.flatMap((scenario) =>
      TABS.map(([tab]) => ({
        scenario,
        tab,
        run: () => shoot(browser, `${BASE_URL}/?scenario=${scenario}&tab=${tab}`, path.join(outDir, `${scenario}__${tab}.png`)),
      }))
    );
    console.log(`Rendering ${jobs.length} screens (${scenarios.length} scenarios × ${TABS.length} tabs)`);
    const results = await runPool(jobs, PARALLEL);
    fs.writeFileSync(path.join(outDir, 'index.html'), contactSheet(useCases, label, results));
    for (const r of results.filter((x) => x.problems.length)) {
      console.log(`✗ ${r.scenario} / ${r.tab}: ${r.problems.join('; ')}`);
    }
    writeQaStatus('screens', {
      at: new Date().toISOString(),
      ...gitState(),
      useCases: useCases.map((uc) => uc.id),
      screens: results.length,
      flagged: results.filter((r) => r.problems.length).map(({ scenario, tab, problems }) => ({ scenario, tab, problems })),
      sheet: path.relative(process.cwd(), path.join(outDir, 'index.html')),
    });
    console.log(`Contact sheet: ${path.join(outDir, 'index.html')}`);
    if (results.some((r) => r.problems.length)) process.exitCode = 1;
  } finally {
    browser?.close();
    server.kill('SIGTERM');
  }
}

await main();
