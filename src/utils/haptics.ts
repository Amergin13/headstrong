import { isIosApp, sendAppMessage } from '../services/healthConnectBridge';

/**
 * Tactile gym floor feedback: the Web Vibration API, or the iPhone app's own haptics (Safari has no vibration).
 */
export function triggerHaptic(type: 'light' | 'medium' | 'success' | 'warning' = 'light'): void {
  if (typeof window === 'undefined') return;
  if (isIosApp()) {
    sendAppMessage({ type: 'haptic', style: type });
    return;
  }
  if (!('vibrate' in navigator)) return;

  try {
    switch (type) {
      case 'light':
        navigator.vibrate(12);
        break;
      case 'medium':
        navigator.vibrate(25);
        break;
      case 'success':
        // Double pulse for set completion / PR
        navigator.vibrate([15, 40, 25]);
        break;
      case 'warning':
        // Triple pulse for Amber Shield / warning
        navigator.vibrate([30, 40, 30, 40, 50]);
        break;
    }
  } catch (e) {
    // Ignore environments where vibration is restricted
  }
}
