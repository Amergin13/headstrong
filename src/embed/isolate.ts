/**
 * Cuts the marketing embed (embed.html) off from everything real before any app code loads:
 * saved athlete data, on-device models, the API and telemetry. Only the coach card reaches the
 * cloud model. The embed only ever holds sample data.
 * Must stay the first import of src/embed/main.tsx.
 */

function memoryStorage(): Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    getItem: (key: string) => items.get(key) ?? null,
    key: (index: number) => Array.from(items.keys())[index] ?? null,
    removeItem: (key: string) => void items.delete(key),
    setItem: (key: string, value: string) => void items.set(key, String(value)),
  };
}

// No catch: if the browser refuses either swap, the embed stops here and shows nothing
// rather than running against real saved data.
for (const name of ['localStorage', 'sessionStorage'] as const) {
  Object.defineProperty(window, name, { configurable: true, value: memoryStorage() });
}

// No on-device model: every visitor gets the same text and the same cloud coach.
for (const name of ['LanguageModel', 'ai'] as const) {
  Object.defineProperty(window, name, { configurable: true, value: undefined });
}

// No API calls (token proxies, telemetry), except the coach card's own replies from the model.
const coachCard = new URLSearchParams(window.location.search).get('card') === 'coach';
const realFetch = window.fetch.bind(window);
window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input), window.location.href);
  const coachReply = coachCard && url.origin === window.location.origin && url.pathname === '/api/coach/generate';
  if (url.pathname.startsWith('/api/') && !coachReply) {
    return Promise.reject(new TypeError('The embed does not call this API.'));
  }
  return realFetch(input, init);
};
Object.defineProperty(navigator, 'sendBeacon', { configurable: true, value: () => false });

export {};
