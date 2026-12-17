/**
 * App Store screenshots: renders the Local Test Lab's showcase athlete (six months of rising lifts, `buildShowcaseState`) at Apple's iPhone 6.9" size (1320×2868), as the
 * iOS app shows it (the `treiseHealth` handler is present, so `isIosApp()` is true, and the page starts under the
 * status bar as in WebViewController).
 *
 *   npm run store:screens
 *
 * Output: qa/store-screens/<nn>-<screen>.png (gitignored), opaque PNGs numbered in upload order. App Store Connect
 * scales them for smaller iPhones. Each file's size and missing alpha channel are checked before the run passes.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { launchBrowser } from './cdpBrowser.mjs';

const PORT = 5177;
const BASE_URL = `http://127.0.0.1:${PORT}`;

/** iPhone 6.9" in CSS px at 3x: 1320×2868. The iOS shell keeps the page below the status bar and draws its background there. */
const DEVICE = { width: 440, height: 956, scale: 3, statusBar: 62, homeIndicator: 34 };
const IMAGE = { width: DEVICE.width * DEVICE.scale, height: DEVICE.height * DEVICE.scale };

/** A question the coach answers from the athlete's own program and log, with no model. */
const COACH_QUESTION = 'Is my program working?';

/** Scrolls the card whose title is `title` to just below the status bar. */
const cardToTop = (title) => `(async () => {
  const want = ${JSON.stringify(title.toLowerCase())};
  // Cards above can still be settling, so aim twice.
  for (const wait of [600, 1200]) {
    const heading = [...document.querySelectorAll('main *')].filter((el) => el.children.length === 0 && el.textContent.trim().toLowerCase() === want && el.getClientRects().length && !el.closest('button, nav')).pop();
    if (!heading) throw new Error('No card called ' + want);
    window.scrollTo({ top: window.scrollY + heading.getBoundingClientRect().top - 40, behavior: 'instant' });
    await new Promise((r) => setTimeout(r, wait));
  }
})()`;

/** What each screenshot shows. `after` runs in the page once it has loaded. */
const SCREENS = [
  { file: '01-workout.png', scenario: 'showcase-strength', tab: 'train', day: 'Thu' },
  { file: '02-recovery.png', scenario: 'showcase-low-recovery', tab: 'train', day: 'Tue', hour: 18 },
  {
    file: '03-progress.png',
    scenario: 'showcase-strength',
    tab: 'analytics',
    day: 'Thu',
    // The whole Strength card, with Body starting below it.
    after: cardToTop('Strength'),
  },
  {
    file: '04-coach.png',
    scenario: 'showcase-strength',
    tab: 'train',
    day: 'Tue',
    after: `(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const button = (re) => [...document.querySelectorAll('button')].find((b) => re.test(b.getAttribute('aria-label') || b.textContent || ''));
      button(/Open Treise AI coach/i).click();
      await wait(1500);
      button(/^Not now$/)?.click();
      await wait(300);
      const box = [...document.querySelectorAll('textarea')].pop();
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(box, ${JSON.stringify(COACH_QUESTION)});
      box.dispatchEvent(new Event('input', { bubbles: true }));
      await wait(200);
      button(/^Send/i).click();
      await wait(3500);
      button(/expand/i)?.click();
      await wait(800);
      document.activeElement?.blur();
      // Start the thread at the athlete's question, not partway through the answer.
      const asked = [...document.querySelectorAll('div, p, span')].filter((el) => el.children.length === 0 && el.textContent.trim() === ${JSON.stringify(COACH_QUESTION)}).pop();
      let thread = asked.parentElement;
      while (thread && !(thread.scrollHeight > thread.clientHeight && /auto|scroll/.test(getComputedStyle(thread).overflowY))) thread = thread.parentElement;
      thread.scrollTop += asked.getBoundingClientRect().top - thread.getBoundingClientRect().top - 26;
      await wait(400);
    })()`,
  },
  // The week's workouts with their day, length and hard sets: three done, today's up next.
  { file: '05-program.png', scenario: 'showcase-strength', tab: 'program', day: 'Tue', after: cardToTop('This week') },
];

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function pngChunks(png) {
  const chunks = [];
  for (let at = PNG_SIGNATURE.length; at < png.length; ) {
    const length = png.readUInt32BE(at);
    chunks.push({ type: png.toString('latin1', at + 4, at + 8), data: png.subarray(at + 8, at + 8 + length) });
    at += length + 12;
  }
  return chunks;
}

/** Size and colour type; type 2 is RGB with no alpha channel (tRNS would add transparency). */
function pngInfo(png) {
  const chunks = pngChunks(png);
  const head = chunks[0].data;
  const colourType = head[9];
  return { width: head.readUInt32BE(0), height: head.readUInt32BE(4), colourType, opaque: colourType === 2 && !chunks.some((c) => c.type === 'tRNS') };
}

/** The screenshot's pixels as 8-bit RGB rows, any transparency flattened onto the background. */
function opaqueRows(png, background) {
  const { width, height, colourType } = pngInfo(png);
  const channels = { 2: 3, 6: 4 }[colourType];
  if (!channels) throw new Error(`Unexpected PNG colour type ${colourType}`);
  const raw = zlib.inflateSync(Buffer.concat(pngChunks(png).filter((c) => c.type === 'IDAT').map((c) => c.data)));
  const stride = width * channels;
  let previous = Buffer.alloc(stride);
  const rows = [];
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? line[x - channels] : 0;
      const b = previous[x];
      const c = x >= channels ? previous[x - channels] : 0;
      const p = a + b - c;
      const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
      line[x] += [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filter];
    }
    previous = line;
    const rgb = Buffer.alloc(width * 3);
    for (let x = 0; x < width; x++) {
      const alpha = channels === 4 ? line[x * 4 + 3] / 255 : 1;
      for (let k = 0; k < 3; k++) rgb[x * 3 + k] = Math.round(line[x * channels + k] * alpha + background[k] * (1 - alpha));
    }
    rows.push(rgb);
  }
  return rows;
}

function encodeRgbPng(rows) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(zlib.crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(rows[0].length / 3, 0);
  head.writeUInt32BE(rows.length, 4);
  head.set([8, 2, 0, 0, 0], 8);
  const pixels = Buffer.concat(rows.flatMap((row) => [Buffer.from([0]), row]));
  return Buffer.concat([PNG_SIGNATURE, chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(pixels, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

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

async function shoot(browser, screen, file) {
  const { send } = browser;
  const { browserContextId } = await send('Target.createBrowserContext');
  const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  try {
    await send('Emulation.setDeviceMetricsOverride', { width: DEVICE.width, height: DEVICE.height - DEVICE.statusBar, deviceScaleFactor: DEVICE.scale, mobile: true }, sessionId);
    await send('Emulation.setSafeAreaInsetsOverride', { insets: { bottom: DEVICE.homeIndicator } }, sessionId);
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }, sessionId);
    await send('Page.enable', {}, sessionId);
    await send('Runtime.enable', {}, sessionId);
    // The showcase athlete trains Mon, Tue, Thu and Fri: each picture is taken at 9:41 (or `hour`) on the last `day` there was.
    const at = new Date();
    at.setDate(at.getDate() - ((at.getDay() - WEEKDAYS.indexOf(screen.day) + 7) % 7));
    at.setHours(screen.hour ?? 9, 41, 0, 0);
    if (at.getTime() > Date.now()) at.setDate(at.getDate() - 7);
    const off = at.getTime() - Date.now();
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => { const off = ${off}; const D = Date; window.Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(D.now() + off); } static now() { return D.now() + off; } }; })()` }, sessionId);
    // As the iOS shell registers it, so the page renders as the iOS app.
    await send('Page.addScriptToEvaluateOnNewDocument', { source: 'window.webkit = { messageHandlers: { treiseHealth: { postMessage() {} } } };' }, sessionId);
    await send('Page.navigate', { url: `${BASE_URL}/?scenario=${screen.scenario}&tab=${screen.tab}` }, sessionId);
    await new Promise((r) => setTimeout(r, 4000));
    // The Local Test Lab pill is a developer tool, not part of the app.
    await send('Runtime.evaluate', { expression: `document.querySelector('[aria-label="Open Local Test Lab"]')?.parentElement?.style.setProperty('display', 'none')` }, sessionId);
    const evaluate = async (expression) => {
      const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId);
      if (exceptionDetails) throw new Error(`${screen.file}: ${exceptionDetails.exception?.description ?? exceptionDetails.text}`);
      return result.value;
    };
    if (screen.after) await evaluate(screen.after);
    const page = await evaluate(`({ background: getComputedStyle(document.body).backgroundColor.match(/\\d+/g).slice(0, 3).map(Number), text: document.body.innerText })`);
    // Nothing personal, no developer tools and no error screen in a public picture.
    const unwanted = /[\w.+-]+@[\w-]+\.\w+|Something went wrong|Test Lab|^Test:/m.exec(page.text);
    if (unwanted) throw new Error(`${screen.file} shows "${unwanted[0]}"`);
    const { data } = await send('Page.captureScreenshot', { format: 'png' }, sessionId);
    const statusBar = Buffer.alloc(IMAGE.width * 3, Buffer.from(page.background));
    const rows = [...Array(DEVICE.statusBar * DEVICE.scale).fill(statusBar), ...opaqueRows(Buffer.from(data, 'base64'), page.background)];
    fs.writeFileSync(file, encodeRgbPng(rows));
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
  fs.mkdirSync(outRoot, { recursive: true });
  for (const screen of SCREENS) {
    const file = path.join(outRoot, screen.file);
    await shoot(browser, screen, file);
    const { width, height, opaque } = pngInfo(fs.readFileSync(file));
    const ok = width === IMAGE.width && height === IMAGE.height && opaque;
    if (!ok) process.exitCode = 1;
    console.log(`${ok ? '✓' : '✗'} ${path.relative(process.cwd(), file)}  ${width}×${height}  ${opaque ? 'no alpha' : 'HAS ALPHA'}  ${(fs.statSync(file).size / 1024).toFixed(0)} KB`);
  }
} finally {
  browser?.close();
  server.kill('SIGTERM');
}
