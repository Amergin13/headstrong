import React from 'react';
import { Check, ChevronRight } from 'lucide-react';
import { triggerHaptic } from '../../utils/haptics';
import { formatSentenceCase } from '../../utils/typography';
import { useUnits } from '../../utils/unitsContext';

/**
 * One row per object (ds-object-rows). Every object in OBJECT_MODEL draws its rows from the same
 * four slots in the same order, so an exercise or a workout reads the same on every screen:
 *   name (16/24 500) · one metadata line (12/16, parts joined with " · ") · one figure on the right
 *   (20/24 600 with a 12 px unit) · a chevron when the row opens something.
 * Status has three looks only: done is a mint tick, the current one is the only filled pill, and an
 * upcoming one is just its date in the metadata. Rows are split by hairlines; only the one the athlete
 * can start sits raised.
 */

export interface RowFigure {
  value: string;
  unit?: string;
  /** Text after the unit, at figure size: the " × 8" in "90 kg × 8". */
  tail?: string;
}

export type RowStatus = { kind: 'done' } | { kind: 'current'; label: 'Up next' | 'Now' };

export interface ObjectRowProps {
  title: string;
  /** Metadata parts, in the object's fixed order. Empty parts are dropped. */
  meta?: Array<string | false | null | undefined>;
  status?: RowStatus;
  figure?: RowFigure;
  /** Muted figure (no value yet: "—"). */
  figureMuted?: boolean;
  /** When given, the row is a button and shows a chevron. */
  onOpen?: () => void;
  ariaLabel?: string;
  /** The one row the athlete can start. */
  raised?: boolean;
  /** A secondary row inside another (a set under its exercise): name in body ink. */
  nested?: boolean;
}

export const joinMeta = (parts: ObjectRowProps['meta']): string =>
  (parts ?? []).filter((p): p is string => typeof p === 'string' && p.trim().length > 0).join(' · ');

const StatusMark: React.FC<{ status: RowStatus }> = ({ status }) =>
  status.kind === 'done' ? (
    <span className="wk-row-done">
      <Check className="w-4 h-4" strokeWidth={2.4} aria-hidden="true" />
      Done
    </span>
  ) : (
    <span className="wk-row-current">{status.label}</span>
  );

export const RowFigureText: React.FC<{ figure: RowFigure; muted?: boolean }> = ({ figure, muted }) => (
  <span className="wk-number shrink-0 whitespace-nowrap" style={muted ? { color: 'var(--color-text-muted)' } : undefined}>
    {figure.value}
    {figure.unit && <span className="wk-caption ml-1">{figure.unit}</span>}
    {figure.tail}
  </span>
);

export const ObjectRow: React.FC<ObjectRowProps> = ({ title, meta, status, figure, figureMuted, onOpen, ariaLabel, raised, nested }) => {
  const metaParts = (meta ?? []).filter((p): p is string => typeof p === 'string' && p.trim().length > 0);
  const metaText = joinMeta(metaParts);
  const body = (
    <>
      <span className="min-w-0 flex-1">
        <span className={`${nested ? 'wk-body' : 'wk-subhead'} block`}>{title}</span>
        {(status || metaText) && (
          <span className="wk-caption flex flex-wrap items-center gap-x-1 min-w-0">
            {status && <StatusMark status={status} />}
            {/* Each part stays on one line ("Estimated max 113.8 kg"); lines break only between parts. */}
            {metaParts.map((part, i) => (
              <React.Fragment key={`${i}-${part}`}>
                {(i > 0 || status) && <span aria-hidden="true">·</span>}
                <span className="whitespace-nowrap">{part}</span>
              </React.Fragment>
            ))}
          </span>
        )}
      </span>
      {figure && <RowFigureText figure={figure} muted={figureMuted} />}
      {onOpen && <ChevronRight className="wk-chevron" strokeWidth={2} aria-hidden="true" />}
    </>
  );
  return (
    <li className={raised ? 'is-raised' : undefined}>
      {onOpen ? (
        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            onOpen();
          }}
          aria-label={ariaLabel}
          className="wk-object-row wk-hit"
        >
          {body}
        </button>
      ) : (
        <div className="wk-object-row">{body}</div>
      )}
    </li>
  );
};

/** A list of object rows, split by hairlines. */
export const ObjectRowList: React.FC<{ children: React.ReactNode; ariaLabel?: string; className?: string }> = ({
  children,
  ariaLabel,
  className,
}) => (
  <ul className={`wk-object-rows ${className ?? ''}`.trim()} aria-label={ariaLabel}>
    {children}
  </ul>
);

/** "90 kg × 8" (or "12 reps" for bodyweight) as a row figure, in the athlete's unit. */
export const useSetFigure = () => {
  const units = useUnits();
  return (weightKg: number, reps: number, bodyweight = false): RowFigure =>
    bodyweight || weightKg <= 0
      ? { value: `${reps}`, unit: reps === 1 ? 'rep' : 'reps' }
      : { value: units.format(weightKg, false), unit: units.unit, tail: ` × ${reps}` };
};

export interface ExerciseRowProps {
  name: string;
  /**
   * The first metadata part: the day it was last done ("Dec 10"), or the plan's prescription
   * ("3 sets of 8–12 reps"). Leave it out when the card already says it.
   */
  context?: string;
  /** Estimated max, always the second metadata part. */
  e1rmKg?: number;
  /** The estimated max includes bodyweight (weighted calisthenics). */
  e1rmWithBodyweight?: boolean;
  /** Anything else this screen adds after the estimated max. */
  extra?: string;
  figure?: RowFigure;
  onOpen?: () => void;
}

/** The Exercise row: name · [context · Estimated max] → figure, chevron to its details. */
export const ExerciseRow: React.FC<ExerciseRowProps> = ({ name, context, e1rmKg, e1rmWithBodyweight, extra, figure, onOpen }) => {
  const units = useUnits();
  const title = formatSentenceCase(name);
  return (
    <ObjectRow
      title={title}
      meta={[context, e1rmKg && e1rmKg > 0 ? `Estimated max ${units.formatPrecise(e1rmKg)}${e1rmWithBodyweight ? ' with bodyweight' : ''}` : undefined, extra]}
      figure={figure}
      onOpen={onOpen}
      ariaLabel={onOpen ? `Open details for ${title}` : undefined}
    />
  );
};

export interface WorkoutRowProps {
  name: string;
  status: 'done' | 'next' | 'upcoming';
  /** "Thu, Dec 10" when known. */
  day?: string;
  /** What it holds: its main lifts, or "5 exercises · 18 sets". */
  detail?: string;
  onOpen?: () => void;
  ariaLabel?: string;
}

/** The Workout row: name · [status · day · detail], chevron when it opens. Raised only when it's next. */
export const WorkoutRow: React.FC<WorkoutRowProps> = ({ name, status, day, detail, onOpen, ariaLabel }) => (
  <ObjectRow
    title={formatSentenceCase(name)}
    status={status === 'done' ? { kind: 'done' } : status === 'next' ? { kind: 'current', label: 'Up next' } : undefined}
    meta={[day, detail]}
    raised={status === 'next'}
    onOpen={onOpen}
    ariaLabel={ariaLabel}
  />
);
