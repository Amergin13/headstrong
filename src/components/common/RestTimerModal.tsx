import React, { useState, useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { triggerHaptic } from '../../utils/haptics';
import type { RestTimerContext } from '../../services/setCompletion';
import { fireRestCompleteAlerts, isRestChimeMuted, scheduleNativeRestAlert } from '../../services/restAlerts';
import { HeaderActionButton } from './Header';
import { formatSentenceCase } from '../../utils/typography';

export type { RestTimerContext };

interface RestTimerModalProps {
  /** When the rest ends (clock time, ms). */
  endsAt: number;
  context?: RestTimerContext;
  /** The tab bar is on screen, so the timer sits above it; during a workout the tab bar is hidden. */
  aboveNav?: boolean;
  onDismiss: () => void;
}

/**
 * Rest timer between sets: the countdown, what comes next, and a close button. The rest length
 * is the program's (`planRestAfterSet`), so there is nothing to add, take away or pause; closing
 * it skips the rest. The chime and lock-screen alerts are set once in Settings. It is labelled
 * with the exercise and the next set so the athlete always knows what the countdown is for. It uses wall-clock time (`endsAt`) + visibility
 * resync + Service Worker lock-screen notifications + haptics + a brief Web Audio chime that
 * closes its AudioContext immediately so background gym music keeps playing uninterrupted.
 */
export const RestTimerModal: React.FC<RestTimerModalProps> = ({
  endsAt,
  context,
  aboveNav = true,
  onDismiss,
}) => {
  const [now, setNow] = useState(Date.now());
  const [leverageApplied, setLeverageApplied] = useState(false);
  const hasTriggeredDoneAlerts = useRef(false);

  const secondsRemaining = Math.max(0, Math.ceil((endsAt - now) / 1000));
  const isDone = secondsRemaining === 0;

  useEffect(() => {
    if (isDone) return;
    const interval = setInterval(() => setNow(Date.now()), 250);
    // An exact deadline timeout, and a resync as soon as the phone is unlocked.
    const remainingMs = Math.max(0, endsAt - Date.now());
    const deadlineTimer = setTimeout(() => setNow(Date.now()), remainingMs + 50);
    const onVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        setNow(Date.now());
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility);
    }
    return () => {
      clearInterval(interval);
      clearTimeout(deadlineTimer);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility);
      }
    };
  }, [isDone, endsAt]);

  // iPhone app: the page stops when the phone locks, so the app holds the alert; closing the timer cancels it.
  useEffect(
    () => scheduleNativeRestAlert(endsAt, { exerciseName: context?.exerciseName, nextLabel: context?.nextLabel }),
    [endsAt, context?.exerciseName, context?.nextLabel]
  );

  useEffect(() => {
    if (isDone && !hasTriggeredDoneAlerts.current) {
      hasTriggeredDoneAlerts.current = true;
      void fireRestCompleteAlerts({
        exerciseName: context?.exerciseName,
        nextLabel: context?.nextLabel,
        muted: isRestChimeMuted(),
      });
    }
  }, [isDone, context?.exerciseName, context?.nextLabel]);

  const formatTime = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  /** The next set names its exercise ("Bench press, set 2 of 3"); a next exercise names itself. */
  const nextText = context
    ? /^(set \d|next warm-up)/.test(context.nextLabel)
      ? `${formatSentenceCase(context.exerciseName)}, ${context.nextLabel}`
      : formatSentenceCase(context.nextLabel)
    : '';

  return (
    <aside
      aria-label="Rest timer"
      className="fixed left-3 right-3 z-40 max-w-md mx-auto"
      style={{ bottom: `calc(${aboveNav ? 96 : 16}px + env(safe-area-inset-bottom, 0px))` }}
    >
      <div
        className="wk-card transition-all duration-300 shadow-2xl"
        style={{
          border: '1px solid var(--color-border-subtle)',
          ...(isDone ? { outline: '2px solid var(--color-state-selected)' } : {}),
        }}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="wk-number" aria-live="off">
              {formatTime(secondsRemaining)}
            </div>
            {nextText && (
              <div className="wk-caption mt-1 truncate" aria-live="polite">
                Next: {nextText}
              </div>
            )}
          </div>
          <HeaderActionButton
            icon={X}
            label={isDone ? 'Close rest timer' : 'Skip rest'}
            onClick={() => {
              triggerHaptic('light');
              onDismiss();
            }}
          />
        </div>

        {context?.leverageUpgradeNudge && (
          <div
            className="mt-3 pt-3 flex flex-col gap-2 border-t"
            style={{ borderColor: 'var(--color-border-subtle)' }}
            aria-live="polite"
          >
            {leverageApplied ? (
              <span className="wk-caption" style={{ color: 'var(--wk-accent)' }}>
                Updated remaining sets to {context.leverageUpgradeNudge.suggestedName}.
              </span>
            ) : (
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="wk-caption" style={{ color: 'var(--color-text-secondary)' }}>
                  Too light?
                </span>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('medium');
                    context.onApplyLeverageUpgrade?.();
                    setLeverageApplied(true);
                  }}
                  className="wk-btn-secondary min-h-[44px] px-3 wk-meta-title"
                >
                  {context.leverageUpgradeNudge.chipLabel}
                </button>
              </div>
            )}
          </div>
        )}

        {context?.recalibrationStatus && !context.leverageUpgradeNudge && (
          <div
            className="mt-3 pt-2 border-t wk-caption"
            style={{
              borderColor: 'var(--color-border-subtle)',
              color: 'var(--color-text-secondary)',
            }}
            aria-live="polite"
          >
            {context.recalibrationStatus}
          </div>
        )}

      </div>
    </aside>
  );
};

