import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { registerSW } from 'virtual:pwa-register';
import { runStorageMigrations } from './services/storage';

// Upgrade saved data from older versions before the app reads it.
runStorageMigrations();

// Register PWA service worker with immediate auto-update on launch & foreground resume (skipped in local test copy).
if (import.meta.env.VITE_LOCAL_TEST_COPY !== 'true') {
  const updateSW = registerSW({
    immediate: true,
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      const checkForUpdate = () => {
        if (navigator.onLine) {
          void registration.update().catch(() => {});
        }
      };
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          checkForUpdate();
        }
      });
      window.addEventListener('online', checkForUpdate);
    },
    onNeedRefresh() {
      void updateSW(true);
    },
    onOfflineReady() {
      console.log('Treise is ready to work offline.');
    },
  });
}

// An open app (iPhone or Android) keeps the page it started with, and the iPhone app takes no service worker updates, so
// a release would wait until the app is closed. On return to the app, compare the live page's script with this
// one and reload if it changed. Everything is saved as it is typed (the running rest too), so nothing is lost; a
// field being typed in is left alone.
if (import.meta.env.PROD && import.meta.env.VITE_LOCAL_TEST_COPY !== 'true') {
  const currentScript = () =>
    [...document.querySelectorAll<HTMLScriptElement>('script[type="module"][src]')].map((s) => new URL(s.src, location.href).pathname).find((p) => p.startsWith('/assets/'));
  let lastCheck = 0;
  const reloadIfReleased = async () => {
    if (document.visibilityState !== 'visible' || !navigator.onLine || Date.now() - lastCheck < 60_000) return;
    lastCheck = Date.now();
    const running = currentScript();
    if (!running) return;
    try {
      const html = await (await fetch('/', { cache: 'no-store' })).text();
      const live = /<script[^>]+type="module"[^>]+src="([^"]+)"/.exec(html)?.[1];
      const typing = document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLTextAreaElement;
      if (live && live.startsWith('/assets/') && live !== running && !typing) location.reload();
    } catch {
      // Offline or the request failed: try again next time.
    }
  };
  document.addEventListener('visibilitychange', () => void reloadIfReleased());
  window.addEventListener('focus', () => void reloadIfReleased());
}

const mountApp = async () => {
  if (import.meta.env.VITE_LOCAL_TEST_COPY === 'true') {
    const { maybeApplyScenarioFromUrl } = await import('./localTest/testScenarios');
    maybeApplyScenarioFromUrl();
  }
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
};

void mountApp();
