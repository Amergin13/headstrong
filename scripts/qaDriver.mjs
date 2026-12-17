/**
 * Uses the app the way a person does, for scripts/qaGold.mjs: finds a control by the words on it, scrolls to
 * it and presses where it is drawn. A control that is missing, covered by something else or off the screen
 * fails, which `element.click()` would miss.
 */
import fs from 'node:fs';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const IN_PAGE = String.raw`(() => {
  if (window.__qa) return;
  const shown = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && s.opacity !== '0'; };
  const nameOf = (e) => {
    const by = e.getAttribute('aria-labelledby');
    const label = e.getAttribute('aria-label') || (by && by.split(' ').map((id) => document.getElementById(id)?.textContent ?? '').join(' ')) || '';
    const forLabel = e.labels && e.labels.length ? [...e.labels].map((l) => l.innerText).join(' ') : '';
    return [label, e.innerText || '', forLabel, e.getAttribute('placeholder') || ''].map((t) => t.replace(/\s+/g, ' ').trim().toLowerCase()).filter(Boolean);
  };
  const CONTROL = 'button, a[href], input, textarea, select, summary, label, [role="button"], [role="menuitem"], [role="menuitemradio"], [role="tab"], [role="switch"], [role="radio"], [role="checkbox"], [role="option"]';
  // The front-most open dialog, else the page.
  const scope = () => { const d = [...document.querySelectorAll('[role="dialog"], [role="menu"], dialog[open]')].filter(shown); return d.length ? d[d.length - 1] : document.body; };
  const find = (name, { within, nth = 0, anywhere = false } = {}) => {
    const want = name.toLowerCase();
    const root = within ? [...document.querySelectorAll(within)].filter(shown).pop() : anywhere ? document.body : scope();
    if (!root) return null;
    const all = [...root.querySelectorAll(CONTROL)].filter((e) => shown(e) || (e.matches('input[type=radio],input[type=checkbox]') && e.closest('label') && shown(e.closest('label'))));
    const hit = (test) => all.filter((e) => nameOf(e).some(test));
    const exact = hit((n) => n === want);
    const starts = hit((n) => n.startsWith(want));
    const list = exact.length ? exact : starts.length ? starts : hit((n) => n.includes(want));
    return list[nth] ?? null;
  };
  window.__qa = {
    shown, nameOf, scope, find,
    controls: (root = scope()) => [...root.querySelectorAll(CONTROL)].filter(shown).map((e) => e.tagName.toLowerCase() + ': ' + (nameOf(e)[0] ?? '(no name)').slice(0, 70) + (e.disabled ? ' [disabled]' : '')),
    async point(name, opts) {
      const e = find(name, opts);
      if (!e) return { missing: true, near: this.controls().slice(0, 60) };
      const el = e.matches('input[type=radio],input[type=checkbox]') && !shown(e) ? e.closest('label') : e;
      el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
      await new Promise((r) => setTimeout(r, 200));
      const r = el.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      const top = document.elementFromPoint(x, y);
      const ok = top && (top === el || el.contains(top) || top.contains(el) || top.closest('label')?.control === el);
      return { x, y, w: r.width, h: r.height, disabled: !!e.disabled || e.getAttribute('aria-disabled') === 'true', coveredBy: ok ? null : top ? top.tagName.toLowerCase() + '.' + String(top.className).slice(0, 60) : 'off screen' };
    },
    sets(name) {
      const t = [...document.querySelectorAll('[role="table"]')].find((e) => (e.getAttribute('aria-label') || '').toLowerCase() === (name + ' sets').toLowerCase());
      if (!t) return null;
      const rows = new Map();
      for (const i of t.querySelectorAll('input')) {
        const m = /^((?:Warm-up set|Set) \d+) (.*)$/.exec(i.getAttribute('aria-label') || '');
        if (!m) continue;
        const r = rows.get(m[1]) ?? { set: m[1], weight: 'BW' };
        if (/weight/i.test(m[2])) r.weight = i.value || i.placeholder || 'BW';
        else if (/repetitions|seconds/i.test(m[2])) r.reps = i.value || i.placeholder;
        else if (/reserve|in the tank/i.test(m[2])) r.rir = i.value || i.placeholder;
        rows.set(m[1], r);
      }
      return [...rows.values()];
    },
    tables: () => [...document.querySelectorAll('[role="table"]')].map((e) => (e.getAttribute('aria-label') || '').replace(/ sets$/, '')),
  };
})()`;

/** A phone with its own saved data. `seed` is localStorage to start from (as after an app update); `day` is how many days from now its clock starts. */
export async function openPhone(browser, url, { width = 375, height = 812, seed, settle = 3000, day = 0, textScale, reducedMotion, iphone, sharing } = {}) {
  const { send, listeners } = browser;
  const { browserContextId } = sharing ? { browserContextId: sharing } : await send('Target.createBrowserContext');
  const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const errors = [];
  const requests = [];
  const steps = [];
  let picture;
  const onEvent = (m) => {
    if (m.sessionId !== sessionId) return;
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description?.split('\n')[0] ?? m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 200));
    if (m.method === 'Network.requestWillBeSent') requests.push({ url: m.params.request.url, method: m.params.request.method, body: m.params.request.postData });
    if (m.method === 'Page.javascriptDialogOpening') {
      errors.push(`native dialog: ${m.params.message}`);
      void send('Page.handleJavaScriptDialog', { accept: true }, sessionId);
    }
  };
  listeners.add(onEvent);
  const cdp = (method, params = {}) => send(method, params, sessionId);
  await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true });
  if (reducedMotion) await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  // Larger text as Android's font size setting gives it to an installed web app.
  if (textScale) await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.setProperty('-webkit-text-size-adjust', '${textScale * 100}%', 'important'); })` });
  for (const domain of ['Runtime', 'Page', 'Network']) await cdp(`${domain}.enable`);
  // Treise's iPhone app: its Apple Health connection, which answers as iOS does until the athlete chooses in Apple's own sheet.
  if (iphone) {
    await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `window.__healthAsked = 0; window.webkit = { messageHandlers: { treiseHealth: { postMessage(raw) { const m = JSON.parse(raw); if (m.type === 'request-permission') window.__healthAsked += 1; if (m.type === 'status') setTimeout(() => window.__treiseReceiveNativeMessage?.(JSON.stringify({ type: 'status', version: 6, provider: 'apple_health', available: true, granted: false, stepsGranted: false, biometricsGranted: false, heightGranted: false })), 20); } } } };` });
  }
  if (seed) {
    await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `if (!localStorage.getItem('__qa_seeded')) { const s = ${JSON.stringify(seed)}; for (const k in s) localStorage.setItem(k, s[k]); localStorage.setItem('__qa_seeded', '1'); }` });
  }
  // The phone's clock: `phone.later(days)` reopens the app that many days on, with the same saved data.
  let dayOffset = 0;
  let clockScript;
  const setClock = async (days) => {
    dayOffset = days;
    if (clockScript) await cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier: clockScript });
    ({ identifier: clockScript } = await cdp('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => { const off = ${days} * 864e5; if (!off) return; const D = Date; const N = class extends D { constructor(...a) { if (a.length) super(...a); else super(D.now() + off); } static now() { return D.now() + off; } }; window.Date = N; })()`,
    }));
  };
  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  const q = async (expression) => {
    await evaluate(IN_PAGE);
    return evaluate(expression);
  };
  const phone = {
    errors, requests, evaluate, q, wait, cdp,
    /** What was done on this phone, in words, for the design system's Use cases page. */
    steps,
    /** Keeps this moment as the use case's picture; without one it is the last screen. */
    async keep() {
      picture = await phone.image();
    },
    picture: async () => picture ?? phone.image(),
    async image() {
      await evaluate(`document.querySelectorAll('[data-local-test-lab]').forEach((e) => { e.style.visibility = 'hidden'; })`); // not part of the app
      const { data } = await cdp('Page.captureScreenshot', { format: 'webp', quality: 55, clip: { x: 0, y: await evaluate('scrollY'), width, height, scale: 0.75 } });
      await evaluate(`document.querySelectorAll('[data-local-test-lab]').forEach((e) => { e.style.visibility = ''; })`);
      return Buffer.from(data, 'base64');
    },
    /** Controls pressed so far. */
    presses: 0,
    async goto(to, ms = settle) {
      await cdp('Page.navigate', { url: to });
      await wait(ms);
    },
    /** The date and time on the phone's clock. */
    now: () => new Date(Date.now() + dayOffset * 864e5),
    /** The same phone, `days` later: the app is closed and opened again on that day. */
    async later(days, to) {
      await setClock(dayOffset + days);
      steps.push(`Open the app ${days === 1 ? 'the next day' : `${days} days later`}`);
      await phone.goto(to ?? (await evaluate('location.href')));
    },
    /** Presses a control by its name, where it is drawn. */
    async press(name, opts = {}) {
      const p = await q(`window.__qa.point(${JSON.stringify(name)}, ${JSON.stringify(opts)})`);
      if (p.missing) throw new Error(`No control "${name}". On screen: ${p.near.join(' · ')}`);
      if (p.disabled) throw new Error(`"${name}" is disabled`);
      if (p.coveredBy) throw new Error(`"${name}" is covered by ${p.coveredBy}`);
      for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', clickCount: 1 });
      phone.presses += 1;
      if (!opts.quiet) steps.push(`Press “${name.replace(/[:,]\s*$/, '')}”${opts.within?.includes('sets"') ? ` on ${/aria-label="(.+) sets"/.exec(opts.within)?.[1].replace(/\\"/g, '"')}` : ''}`);
      await wait(opts.settle ?? 700);
      return p;
    },
    /** Selects an option, leaving it alone when it is already selected. */
    async choose(name, opts = {}) {
      const on = await q(`(() => { const e = window.__qa.find(${JSON.stringify(name)}, ${JSON.stringify(opts)}); return !!e && (e.checked === true || ['aria-pressed', 'aria-checked', 'aria-selected'].some((a) => e.getAttribute(a) === 'true')); })()`);
      if (!on) await phone.press(name, opts);
    },
    async has(name, opts = {}) {
      return q(`!!window.__qa.find(${JSON.stringify(name)}, ${JSON.stringify(opts)})`);
    },
    /** Types over what a field holds, key by key. */
    async type(name, text, opts = {}) {
      await phone.press(name, { ...opts, settle: 150, quiet: true });
      steps.push(`Type “${String(text).replace(/\n/g, ' / ')}” in “${name}”`);
      await q(`document.activeElement?.select?.()`);
      await cdp('Input.insertText', { text: String(text) });
      await wait(opts.settle ?? 300);
    },
    async key(key) {
      for (const type of ['keyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: key === 'Escape' ? 27 : key === 'Enter' ? 13 : key === 'Tab' ? 9 : 0, ...(key === 'Enter' && type === 'keyDown' ? { text: '\r' } : {}) });
      steps.push(key === 'Escape' ? 'Go back' : `Press ${key}`);
      await wait(400);
    },
    /** Puts a file in a file field, by the field's label. */
    async upload(label, name, text) {
      steps.push(`Choose the file “${name}”`);
      await evaluate(`(() => { const i = [...document.querySelectorAll('input[type=file]')].find((e) => (e.getAttribute('aria-label') || '') === ${JSON.stringify(label)}) ; if (!i) throw new Error('No file field ${label}'); const d = new DataTransfer(); d.items.add(new File([${JSON.stringify(text)}], ${JSON.stringify(name)})); i.files = d.files; i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      await wait(1200);
    },
    text: () => evaluate('document.body.innerText'),
    /** The front-most dialog's words, or the page's. */
    front: () => q('window.__qa.scope().innerText'),
    controls: () => q('window.__qa.controls()'),
    sets: (name) => q(`window.__qa.sets(${JSON.stringify(name)})`),
    tables: () => q('window.__qa.tables()'),
    saved: () => evaluate('Object.fromEntries(Object.entries(localStorage))'),
    async savedJson(key) {
      return JSON.parse((await evaluate(`localStorage.getItem(${JSON.stringify(key)})`)) ?? 'null');
    },
    async until(test, ms = 8000, what = 'the expected change') {
      const end = Date.now() + ms;
      for (;;) {
        const v = await test();
        if (v) return v;
        if (Date.now() > end) throw new Error(`Waited ${ms / 1000}s for ${what}`);
        await wait(200);
      }
    },
    async shot(file) {
      const { data } = await cdp('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(file, Buffer.from(data, 'base64'));
    },
    /** The app open a second time on the same phone, with the same saved data. */
    async sibling(to) {
      const other = await openPhone(browser, to, { width, height, settle, sharing: browserContextId });
      phone.siblings.push(other);
      return other;
    },
    siblings: [],
    async close() {
      listeners.delete(onEvent);
      await send('Target.disposeBrowserContext', { browserContextId }).catch(() => {});
    },
  };
  if (day) await setClock(day);
  if (url) await phone.goto(url);
  return phone;
}
