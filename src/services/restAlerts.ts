import { triggerHaptic } from '../utils/haptics';
import { formatSentenceCase } from '../utils/typography';
import { getAppBridgeVersion, isIosApp, onAppMessage, openAppScreen, sendAppMessage } from './healthConnectBridge';

/**
 * Reliable gym-floor rest alerts for locked or silent phones that NEVER permanently
 * interrupt background gym music (Spotify, YouTube Music, Apple Music).
 *
 * Design principles:
 * - Never mounts an `<audio>` / `<video>` element or grabs `navigator.mediaSession`,
 *   which would steal OS audio focus and leave gym music paused.
 * - Uses a short Web Audio oscillator chime (~380 ms total) at modest gain (0.18),
 *   ramped cleanly to zero and immediately suspended/closed so OS audio ducking releases.
 * - Combines multi-pulse vibration (`navigator.vibrate`) with Service Worker / Web
 *   Notifications (`tag: 'treise-rest-done'`) so alerts surface on lock screens.
 * - In the iPhone app the page stops when the phone locks, so the app itself holds the alert: it is scheduled
 *   when the rest starts (`scheduleNativeRestAlert`) and cancelled when the rest is skipped or seen.
 */

export const REST_CHIME_MUTE_STORAGE_KEY = 'treise_rest_chime_muted_v1';

export type RestNotificationStatus = 'unsupported' | 'default' | 'granted' | 'denied';

/** The iPhone app's alert for the rest under way; one at a time. */
export const REST_ALERT_ID = 'rest-done';

const hasNativeRestAlerts = () => isIosApp() && getAppBridgeVersion() >= 6;
let nativeStatus: RestNotificationStatus = 'default';

/** Reads whether the iPhone lets the app alert, and again when that changes. Returns a function that stops listening. */
export function watchRestNotificationStatus(onChange: (status: RestNotificationStatus) => void): () => void {
  if (!hasNativeRestAlerts()) return () => undefined;
  const off = onAppMessage((msg) => {
    if (msg?.type !== 'reminder-status') return;
    nativeStatus = msg.granted ? 'granted' : msg.denied ? 'denied' : 'default';
    onChange(nativeStatus);
  });
  sendAppMessage({ type: 'reminder-status' });
  return off;
}

const restDoneMessage = ({ exerciseName, nextLabel }: { exerciseName?: string; nextLabel?: string }) => {
  const exercise = exerciseName ? formatSentenceCase(exerciseName) : '';
  return {
    title: 'Rest complete — ready to lift',
    body: nextLabel
      ? `Next up: ${nextLabel}${exercise ? ` (${exercise})` : ''}`
      : exercise
      ? `Next set of ${exercise} is ready.`
      : 'Your rest timer is done.',
  };
};

/** iPhone app: alerts when the rest ends, even locked. iOS shows nothing unless allowed, or while Treise is open. */
export function scheduleNativeRestAlert(endsAt: number, next: { exerciseName?: string; nextLabel?: string }): () => void {
  if (!hasNativeRestAlerts() || endsAt <= Date.now()) return () => undefined;
  sendAppMessage({ type: 'reminder-set', id: REST_ALERT_ID, at: endsAt, ...restDoneMessage(next) });
  return () => sendAppMessage({ type: 'reminder-cancel', id: REST_ALERT_ID });
}

export function getRestNotificationStatus(): RestNotificationStatus {
  if (hasNativeRestAlerts()) return nativeStatus;
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  return Notification.permission as RestNotificationStatus;
}

export async function requestRestNotificationPermission(): Promise<RestNotificationStatus> {
  if (hasNativeRestAlerts()) {
    // The answer arrives through watchRestNotificationStatus, also when it is changed in iPhone Settings.
    openAppScreen('notifications');
    return nativeStatus;
  }
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  try {
    const result = await Notification.requestPermission();
    return result as RestNotificationStatus;
  } catch {
    return getRestNotificationStatus();
  }
}

export function isRestChimeMuted(): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    return localStorage.getItem(REST_CHIME_MUTE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setRestChimeMuted(muted: boolean): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(REST_CHIME_MUTE_STORAGE_KEY, muted ? '1' : '0');
  } catch {
    // Ignore private-mode storage errors
  }
}

/**
 * Multi-pulse haptic cue that cuts through pocket carry on silent phones.
 */
export function triggerRestDoneHaptics(): boolean {
  triggerHaptic('success');
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      return navigator.vibrate([220, 100, 220, 100, 320]);
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * Plays a short, pleasant two-tone Web Audio chime (~380 ms) and immediately closes the
 * AudioContext afterwards so mobile OSes do not hold audio focus or pause background music.
 */
export async function playGentleRestChime(muted: boolean = isRestChimeMuted()): Promise<boolean> {
  if (muted || typeof window === 'undefined') return false;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return false;

  let ctx: AudioContext | null = null;
  try {
    ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    const now = ctx.currentTime;
    const notes = [
      { freq: 880, start: 0, duration: 0.14 },
      { freq: 1174.66, start: 0.16, duration: 0.2 },
    ];
    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(note.freq, now + note.start);
      gain.gain.setValueAtTime(0.0001, now + note.start);
      gain.gain.exponentialRampToValueAtTime(0.18, now + note.start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + note.start + note.duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + note.start);
      osc.stop(now + note.start + note.duration + 0.02);
    }
    const closingCtx = ctx;
    setTimeout(() => {
      closingCtx.close().catch(() => {});
    }, 450);
    return true;
  } catch {
    if (ctx) {
      ctx.close().catch(() => {});
    }
    return false;
  }
}

/**
 * Delivers a lock-screen notification via the active Service Worker when permitted,
 * falling back to `new Notification` in standard browser tabs.
 */
export async function showLockScreenRestNotification(params: {
  exerciseName?: string;
  nextLabel?: string;
}): Promise<boolean> {
  // The iPhone app holds its own alert (scheduleNativeRestAlert).
  if (hasNativeRestAlerts() || getRestNotificationStatus() !== 'granted') return false;
  const { title, body } = restDoneMessage(params);

  const options: NotificationOptions & { vibrate?: number[]; renotify?: boolean } = {
    body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: 'treise-rest-done',
    renotify: true,
    silent: false,
    vibrate: [220, 100, 220, 100, 320],
  };

  try {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 1000)),
      ]);
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, options);
        return true;
      }
    }
  } catch {
    // Fall through to standard Notification constructor
  }

  try {
    new Notification(title, options);
    return true;
  } catch {
    return false;
  }
}

/** Fires the complete non-intrusive rest-complete alert bundle (haptic + gentle chime + lock-screen notification). */
export async function fireRestCompleteAlerts(params: {
  exerciseName?: string;
  nextLabel?: string;
  muted?: boolean;
}): Promise<{ haptics: boolean; chime: boolean; notification: boolean }> {
  const haptics = triggerRestDoneHaptics();
  const [chime, notification] = await Promise.all([
    playGentleRestChime(params.muted ?? isRestChimeMuted()),
    showLockScreenRestNotification({
      exerciseName: params.exerciseName,
      nextLabel: params.nextLabel,
    }),
  ]);
  return { haptics, chime, notification };
}
