import React, { useRef, useState } from 'react';
import { SETTLE_EASING, SETTLE_MS, prefersReducedMotion, useBeforePaint } from '../../utils/motion';

interface CoachSummaryTextProps {
  /** Narrative text (newline-separated lines or multi-sentence summary). */
  text: string;
  /** Optional animation key override when swapping from fallback to model text. */
  swapKey?: string;
  /** Split mode: `'lines'` enforces newline lines (2-line card briefs); `'sentences'` splits Sentence 1 vs trailing sentences. */
  splitBy?: 'lines' | 'sentences';
  /** Writes the first line out letter by letter when it changes (the website's exercise card). */
  writeFirstLine?: boolean;
  className?: string;
}

/** How long a line takes to write: the same as the trend line's redraw (`wk-chart-play`). */
const WRITE_MS = 1100;

/** How many characters of `text` are written so far, or `undefined` once there is nothing to write. */
function useWrittenLength(text: string, write: boolean): number | undefined {
  const [progress, setProgress] = useState<{ text: string; length: number }>();
  useBeforePaint(() => {
    if (!write || prefersReducedMotion()) {
      setProgress(undefined);
      return;
    }
    let frame = 0;
    let start: number | undefined;
    const step = (now: number) => {
      start ??= now;
      const length = Math.min(text.length, Math.floor(((now - start) / WRITE_MS) * text.length));
      setProgress({ text, length });
      if (length < text.length) frame = requestAnimationFrame(step);
    };
    setProgress({ text, length: 0 });
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [text, write]);
  return progress?.text === text && progress.length < text.length ? progress.length : undefined;
}

/** Eases a block to its new height when its text changes, so nothing below it jumps. */
function useEasedHeight(text: string) {
  const ref = useRef<HTMLDivElement>(null);
  const previous = useRef<number>();
  useBeforePaint(() => {
    const el = ref.current;
    if (!el) return;
    const from = previous.current;
    const to = el.offsetHeight;
    previous.current = to;
    if (!from || from === to || !el.animate || prefersReducedMotion()) return;
    el.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: SETTLE_MS, easing: SETTLE_EASING });
  }, [text]);
  return ref;
}

function extractSummaryParts(text: string, splitBy: 'lines' | 'sentences'): string[] {
  const clean = text.trim();
  if (!clean) return [];
  if (splitBy === 'lines' || clean.includes('\n')) {
    return clean
      .split(/\n+/)
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, 2);
  }
  const sentences = clean
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (sentences.length <= 1) return [clean];
  return [sentences[0], sentences.slice(1).join(' ')];
}

/**
 * Shared Shift Nudge 2-tier typographic renderer for AI-written & fallback coaching summaries.
 * Both tiers share the 16px Body role (Rule of Four) and differentiate via weight (500 vs 400)
 * and semantic ink contrast (--color-text-primary vs --color-text-secondary) inside 45-60ch.
 */
export const CoachSummaryText: React.FC<CoachSummaryTextProps> = ({
  text,
  swapKey,
  splitBy = 'sentences',
  writeFirstLine = false,
  className = '',
}) => {
  const parts = extractSummaryParts(text, splitBy);
  const first = parts[0] ?? '';
  const second = parts[1];
  // A second line that is leaving stays on screen while it fades and folds away.
  const [lastSecond, setLastSecond] = useState(second);
  if (second && second !== lastSecond) setLastSecond(second);
  const shownSecond = second ?? lastSecond;
  const written = useWrittenLength(first, writeFirstLine);
  const firstRef = useEasedHeight(first);
  if (parts.length === 0) return null;

  return (
    <div
      className={`flex flex-col gap-1 text-left ${className}`.trim()}
      style={{
        maxWidth: '58ch',
      }}
      aria-live="polite"
    >
      <div ref={firstRef} className="overflow-hidden shrink-0">
        <p
          key={swapKey ?? first}
          className={`${writeFirstLine ? '' : 'wk-text-swap '}wk-subhead m-0`}
          style={{ color: 'var(--color-text-primary)' }}
        >
          {written === undefined ? (
            first
          ) : (
            <>
              <span className="sr-only">{first}</span>
              {/* The unwritten rest holds its place, so words never move between lines. */}
              <span aria-hidden="true" className="wk-writing">{first.slice(0, written)}</span>
              <span aria-hidden="true" className="opacity-0">{first.slice(written)}</span>
            </>
          )}
        </p>
      </div>
      {shownSecond && (
        <div className="wk-fold [--fold-gap:var(--space-1)]" data-open={Boolean(second)} aria-hidden={second ? undefined : true}>
          <div>
            <p
              key={swapKey ?? shownSecond}
              className="wk-text-swap wk-body m-0"
              style={{ color: 'var(--color-text-secondary)' }}
            >
              {shownSecond}
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
