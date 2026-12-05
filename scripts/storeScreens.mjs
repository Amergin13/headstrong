/**
 * App Store screenshots: renders the Local Test Lab's sample athlete at Apple's iPhone screenshot
 * sizes, as the iOS app shows it (the `treiseHealth` handler is present, so `isIosApp()` is true).
 *
 *   npm run store:screens
 *
 * Output: qa/store-screens/<size>/<n>-<screen>.png (gitignored). Upload the 6.9" set; App Store
 * Connect scales it for smaller iPhones, and the 6.5" set is there if it asks for one.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { launchBrowser } from './cdpBrowser.mjs';

const PORT = 5177;
const BASE_URL = `http://127.0.0.1:${PORT}`;

/** Apple's required iPhone sizes, in CSS px at 3x (6.9": 1320×2868; 6.5": 1284×2778). */
const SIZES = [
  { name: '6.9-inch', width: 440, height: 956 },
  { name: '6.5-inch', width: 428, height: 926 },
];

/** What each screenshot shows. `after` runs in the page once it has loaded. */
const SCREENS = [
  { id: '1-workout', scenario: 'mid-plan-normal', tab: 'train' },
  { id: '2-program', scenario: 'mid-plan-normal', tab: 'program' },
  { id: '3-progress', scenario: 'mid-plan-normal', tab: 'analytics' },
  {
    id: '4-coach',
    scenario: 'mid-plan-normal',
    tab: 'train',
    after: `(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const byText = (re) => [...document.querySelectorAll('button')].find((b) => re.test(b.getAttribute('aria-label') || b.textContent || ''));
      byText(/Open Treise AI coach/i)?.click();
      await wait(1500);
      byText(/^Not now$/)?.click();
      await wait(300);
      byText(/Today's briefing/i)?.click();
      await wait(2500);
      // Start the thread at the athlete's question, not partway through the answer.
      const asked = [...document.querySelectorAll('div, p, span')].filter((el) => /briefing for today/i.test(el.textContent || '') && el.children.length === 0).pop();
      asked?.scrollIntoView({ block: 'start' });
      await wait(400);
    })()`,
  },
  { id: '5-low-recovery', scenario: 'amber-shield', tab: 'train' },
];

async function waitForServer(url, timeoutMs = 30000) {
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

async function shoot(browser, size, screen, file) {
  const { send } = browser;
  const { browserContextId } = await send('Target.createBrowserContext');
  const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  try {
    await send('Emulation.setDeviceMetricsOverride', { width: size.width, height: size.height, deviceScaleFactor: 3, mobile: true }, sessionId);
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }, sessionId);
    await send('Page.enable', {}, sessionId);
    await send('Runtime.enable', {}, sessionId);
    // As the iOS shell registers it, so the page renders as the iOS app.
    await send('Page.addScriptToEvaluateOnNewDocument', { source: 'window.webkit = { messageHandlers: { treiseHealth: { postMessage() {} } } };' }, sessionId);
    await send('Page.navigate', { url: `${BASE_URL}/?scenario=${screen.scenario}&tab=${screen.tab}` }, sessionId);
    await new Promise((r) => setTimeout(r, 4000));
    // The Local Test Lab pill is a developer tool, not part of the app.
    await send('Runtime.evaluate', { expression: `document.querySelector('[aria-label="Open Local Test Lab"]')?.parentElement?.style.setProperty('display', 'none')` }, sessionId);
    if (screen.after) await send('Runtime.evaluate', { expression: screen.after, awaitPromise: true }, sessionId);
    const { data } = await send('Page.captureScreenshot', { format: 'png' }, sessionId);
    fs.writeFileSync(file, Buffer.from(data, 'base64'));
  } finally {
    await send('Target.closeTarget', { targetId }).catch(() => {});
    await send('Target.disposeBrowserContext', { browserContextId }).catch(() => {});
  }
}

const outRoot = path.resolve('qa', 'store-screens');
const server = spawn('npx', ['vite', '--port', String(PORT), '--host', '127.0.0.1', '--strictPort'], {
  env: { ...process.env, TREISE_LOCAL_TEST: '1', VITE_LOCAL_TEST_COPY: 'true' },
  stdio: 'ignore',
});
let browser;
try {
  await waitForServer(`${BASE_URL}/`);
  browser = await launchBrowser();
  for (const size of SIZES) {
    const dir = path.join(outRoot, size.name);
    fs.mkdirSync(dir, { recursive: true });
    for (const screen of SCREENS) {
      const file = path.join(dir, `${screen.id}.png`);
      await shoot(browser, size, screen, file);
      console.log(`✓ ${path.relative(process.cwd(), file)}`);
    }
  }
} finally {
  browser?.close();
  server.kill('SIGTERM');
}
