import { useEffect, useLayoutEffect } from 'react';

/** The athlete has asked their device for less movement: show end states straight away. */
export const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

/** Runs before the browser paints, so a starting position is never seen late. Quiet when rendered
 * on the server (the design system snapshot). */
export const useBeforePaint = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/** Content resizing or gliding to a new place: eases away and settles gently. Matches `.wk-fold`. */
export const SETTLE_MS = 600;
export const SETTLE_EASING = 'cubic-bezier(0.4, 0, 0.2, 1)';
