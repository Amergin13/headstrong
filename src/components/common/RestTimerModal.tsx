import React, { useState, useEffect, useRef } from 'react';
import { Minimize2, X } from 'lucide-react';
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
  /** The timer is in the nav bar at full size, so its "too light?" offer shows above the nav. */
  expanded?: boolean;
}

/** Seconds left in the rest, ticking on the wall clock and resyncing as soon as the phone is unlocked. */
export function useRestSecondsLeft(endsAt: number): number {
  const [now, setNow] = useState(Date.now());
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
  return secondsRemaining;
}

export const formatRestTime = (secs: number) => {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
};

/**
 * The countdown circle: minutes and seconds inside, and a blue ring that fills as the rest runs down
 * (`--color-status-info`, the neutral notice blue). Full when the rest is over.
 */
export const RestTimerRing: React.FC<{ endsAt: number; startedAt?: number; size: number }> = ({ endsAt, startedAt, size }) => {
  const secondsRemaining = useRestSecondsLeft(endsAt);
  // A rest saved before the start time was kept counts from when it was reopened.
  const [fallbackStart] = useState(() => Date.now());
  const total = Math.max(1, endsAt - (startedAt ?? Math.min(fallbackStart, endsAt - 1000)));
  const elapsed = Math.min(1, Math.max(0, 1 - (secondsRemaining * 1000) / total));
  const stroke = 3;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <span className="relative shrink-0 inline-flex items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true" className="absolute inset-0 -rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--color-border-strong)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--color-status-info)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - elapsed)}
          style={{ transition: 'stroke-dashoffset 250ms linear' }}
        />
      </svg>
      <span className="wk-meta-title relative" style={{ color: 'var(--color-text-primary)', fontVariantNumeric: 'tabular-nums' }}>
        {formatRestTime(secondsRemaining)}
      </span>
    </span>
  );
};

/**
 * The rest timer at full size, in place of the tabs (the Treise button stays): the countdown circle, what
 * comes next, and a button that shrinks it into the Workout tab. Once the rest is over the button closes it.
 */
export const RestTimerNavPanel: React.FC<{
  endsAt: number;
  startedAt?: number;
  context?: RestTimerContext;
  height: number;
  onMinimise: () => void;
  onDismiss: () => void;
  /** Scrolls the workout to the exercise named in the timer. */
  onShowNext?: (exerciseId: string) => void;
}> = ({ endsAt, startedAt, context, height, onMinimise, onDismiss, onShowNext }) => {
  const isDone = useRestSecondsLeft(endsAt) === 0;
  // The next set of the same exercise: "Next: set 2 of 3" over the exercise; a new exercise: "Next exercise" over its name.
  const sameExercise = Boolean(context && /^(set \d|next warm-up)/.test(context.nextLabel));
  const step = sameExercise && context ? context.nextLabel : 'next exercise';
  const name = context ? formatSentenceCase(sameExercise ? context.exerciseName : context.nextLabel) : 'Your next set';
  const caption = isDone ? 'Rest over' : sameExercise ? `Next: ${step}` : context ? 'Next exercise' : 'Resting';
  const ringSize = height - 14;
  // The same space round the ring (left, top, bottom) and round the button's face (right, top, bottom);
  // the button is 44 wide with a -4 margin, so its 36 face sits exactly the padding from the edge.
  const inner = height - 2;
  const nextExerciseId = context?.nextExerciseId;
  const lines = (
    <>
      <span className="block wk-caption truncate">{caption}</span>
      <span className="block wk-meta-title truncate" style={{ color: 'var(--color-text-primary)' }}>
        {name}
      </span>
    </>
  );
  return (
    <section
      aria-label="Rest timer"
      className="flex-1 min-w-0 flex items-center gap-3 rounded-full backdrop-blur-2xl"
      style={{
        height: `${height}px`,
        paddingLeft: `${(inner - ringSize) / 2}px`,
        paddingRight: `${(inner - 36) / 2}px`,
        transition: 'height 300ms cubic-bezier(0.22, 1, 0.36, 1)',
        background: 'linear-gradient(180deg, rgb(var(--color-bg-surface-rgb) / 0.92) 0%, rgb(var(--color-bg-canvas-rgb) / 0.96) 100%)',
        border: '1px solid var(--color-border-strong)',
        boxShadow: 'inset 0 1px 0 var(--color-glass-rim), var(--shadow-floating-bar)',
      }}
    >
      <RestTimerRing endsAt={endsAt} startedAt={startedAt} size={ringSize} />
      {nextExerciseId && onShowNext ? (
        <button
          type="button"
          className="wk-tap flex-1 min-w-0 self-stretch flex flex-col justify-center text-left"
          aria-live="polite"
          aria-label={`${caption}: ${name}. Show it in the workout`}
          onClick={() => {
            triggerHaptic('light');
            onShowNext(nextExerciseId);
          }}
        >
          {lines}
        </button>
      ) : (
        <div className="flex-1 min-w-0" aria-live="polite">
          {lines}
        </div>
      )}
      {isDone ? (
        <HeaderActionButton icon={X} label="Close rest timer" onClick={onDismiss} />
      ) : (
        <HeaderActionButton icon={Minimize2} label="Minimise rest timer" onClick={onMinimise} />
      )}
    </section>
  );
};

/**
 * Rest between sets. The rest length is the program's (`planRestAfterSet`), so there is nothing to add, take
 * away or pause; logging the next set starts the next rest. The countdown itself is in the nav bar
 * (`RestTimerNavPanel`, or `RestTimerRing` as the Workout tab's icon once minimised); this part stays mounted for the whole
 * rest so its alerts fire once: wall-clock time (`endsAt`) + Service Worker lock-screen notifications + haptics
 * + a brief Web Audio chime that closes its AudioContext immediately so background gym music keeps playing. The
 * chime and lock-screen alerts are set once in Settings. It also holds the "too light?" offer above the nav.
 */
export const RestTimerModal: React.FC<RestTimerModalProps> = ({ endsAt, context, expanded = true }) => {
  const [leverageApplied, setLeverageApplied] = useState(false);
  const hasTriggeredDoneAlerts = useRef(false);
  const isDone = useRestSecondsLeft(endsAt) === 0;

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

  const showNudge = Boolean(context?.leverageUpgradeNudge);
  const showStatus = Boolean(context?.recalibrationStatus) && !showNudge;
  if (!expanded || (!showNudge && !showStatus)) return null;

  return (
    <aside
      aria-label="Rest note"
      className="fixed left-3 right-3 z-40 max-w-md mx-auto"
      style={{ bottom: 'calc(96px + env(safe-area-inset-bottom, 0px))' }}
    >
      <div className="wk-card shadow-2xl" style={{ border: '1px solid var(--color-border-subtle)' }}>
        {context?.leverageUpgradeNudge && (
          <div className="flex flex-col gap-2" aria-live="polite">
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

        {showStatus && (
          <div className="wk-caption" style={{ color: 'var(--color-text-secondary)' }} aria-live="polite">
            {context?.recalibrationStatus}
          </div>
        )}
      </div>
    </aside>
  );
};
