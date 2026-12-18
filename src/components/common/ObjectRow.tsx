import React from 'react';
import { Check, ChevronRight } from 'lucide-react';
import { triggerHaptic } from '../../utils/haptics';
import { formatSentenceCase } from '../../utils/typography';
import { useUnits } from '../../utils/unitsContext';
import { formatWorkoutDate } from '../../utils/date';
import { repsInTankLabel } from '../../engine/contentStrategy';
import { planWorkoutLabel } from '../../engine/muscleBuildingProgram';

/**
 * One row per object (ds-object-rows). Every object in OBJECT_MODEL draws its rows from the same
 * four slots in the same order, so an exercise or a workout reads the same on every screen:
 *   name (16/24 500) · one metadata line (12/16, parts joined with " · ") · one figure on the right
 *   (20/24 600 with a 12 px unit) · a chevron when the row opens something.
 * Status has three looks only: done is a mint tick, the current one is the only filled pill, and an
 * upcoming one is just its date in the metadata. Workout rows put the status on the right as a pill, in
 * place of the chevron. A row may carry one visual under its text (`below`). Rows are split by hairlines.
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
  /** The status as a pill on the right, in place of the chevron (the plan week's workouts). */
  statusTrailing?: boolean;
  /** A secondary row inside another (a set under its exercise): name in body ink. */
  nested?: boolean;
  /** A visual under the row's text, full width (sets per muscle: the zone scale). */
  below?: React.ReactNode;
  /** A second thing to do with the object, beside the row and in place of its chevron (add a meal's foods). */
  action?: React.ReactNode;
}

export const joinMeta = (parts: ObjectRowProps['meta']): string =>
  (parts ?? []).filter((p): p is string => typeof p === 'string' && p.trim().length > 0).join(' · ');

const StatusMark: React.FC<{ status: RowStatus; pill?: boolean }> = ({ status, pill }) =>
  status.kind === 'done' ? (
    <span className={`wk-row-done${pill ? ' is-pill wk-caption' : ''}`}>
      <Check className="w-4 h-4" strokeWidth={2.4} aria-hidden="true" />
      Done
    </span>
  ) : (
    <span className={`wk-row-current${pill ? ' wk-caption' : ''}`}>{status.label}</span>
  );

/** The row's figure: 20px for an object's own number; 16px under a nested row, so a set never outranks its exercise. */
export const RowFigureText: React.FC<{ figure: RowFigure; muted?: boolean; nested?: boolean }> = ({ figure, muted, nested }) => (
  <span
    className={`${nested ? 'wk-body tabular-nums' : 'wk-number'} shrink-0 whitespace-nowrap`}
    style={{ color: muted ? 'var(--color-text-muted)' : 'var(--color-text-primary)', maxWidth: 'none' }}
  >
    {figure.value}
    {figure.unit && <span className="wk-caption ml-1">{figure.unit}</span>}
    {figure.tail}
  </span>
);

export const ObjectRow: React.FC<ObjectRowProps> = ({ title, meta, status, figure, figureMuted, onOpen, ariaLabel, raised, nested, statusTrailing, below, action }) => {
  const metaStatus = statusTrailing ? undefined : status;
  const metaParts = (meta ?? []).filter((p): p is string => typeof p === 'string' && p.trim().length > 0);
  const metaText = joinMeta(metaParts);
  const body = (
    <>
      <span className="min-w-0 flex-1">
        <span className={`${nested ? 'wk-body' : 'wk-subhead'} block`}>{title}</span>
        {(metaStatus || metaText) && (
          <span className="wk-caption flex flex-wrap items-center gap-x-1 min-w-0">
            {metaStatus && <StatusMark status={metaStatus} />}
            {/* Each part stays on one line ("Estimated max 113.8 kg"); lines break only between parts. */}
            {metaParts.map((part, i) => (
              <React.Fragment key={`${i}-${part}`}>
                {(i > 0 || metaStatus) && <span aria-hidden="true">·</span>}
                <span className="whitespace-nowrap">{part}</span>
              </React.Fragment>
            ))}
          </span>
        )}
      </span>
      {figure && <RowFigureText figure={figure} muted={figureMuted} nested={nested} />}
      {statusTrailing && status && <StatusMark status={status} pill />}
      {/* Every row that opens shows the chevron; a Done pill stands in for it, an Up next pill sits beside it (H1-19). */}
      {onOpen && !action && !(statusTrailing && status?.kind === 'done') && <ChevronRight className="wk-chevron" strokeWidth={2} aria-hidden="true" />}
    </>
  );
  const row = (
    <>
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
    </>
  );
  return (
    <li className={[raised && 'is-raised', nested && 'is-nested'].filter(Boolean).join(' ') || undefined}>
      {action ? (
        <div className="flex items-center gap-3">
          <div className="flex-1 min-w-0">{row}</div>
          {action}
        </div>
      ) : (
        row
      )}
      {below}
    </li>
  );
};

/** A list of object rows, split by hairlines; `endRule` closes it with one under the last row. */
export const ObjectRowList: React.FC<{ children: React.ReactNode; ariaLabel?: string; className?: string; endRule?: boolean }> = ({
  children,
  ariaLabel,
  className,
  endRule,
}) => (
  <ul className={`wk-object-rows ${endRule ? 'has-end-rule' : ''} ${className ?? ''}`.trim().replace(/\s+/g, ' ')} aria-label={ariaLabel}>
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
  /** A quiet note before the day ("Missed Wednesday"). */
  note?: string;
  /** The day it is planned for or was done: "Mon" this week, else "Thu, Dec 10". */
  day?: string;
  /** Workout time in minutes: logged once done, else the planned length. */
  minutes?: number;
  /** Hard sets planned, and how many were done once it is finished ("14/16 hard sets"). */
  hardSets?: { planned: number; done?: number };
  /** Anything that isn't a lifting workout (an active day): what it asks for. */
  detail?: string;
  onOpen?: () => void;
  ariaLabel?: string;
}

/** The Workout row: name · [day · length · hard sets], its status as a pill on the right (Up next in info blue, Done quiet with a
 * tick). Every row looks the same otherwise; Done stands in for the chevron, Up next keeps it beside the pill. */
export const WorkoutRow: React.FC<WorkoutRowProps> = ({ name, status, note, day, minutes, hardSets, detail, onOpen, ariaLabel }) => (
  <ObjectRow
    title={formatSentenceCase(name)}
    status={status === 'done' ? { kind: 'done' } : status === 'next' ? { kind: 'current', label: 'Up next' } : undefined}
    statusTrailing
    meta={[
      note,
      day,
      minutes && minutes > 0 ? `${Math.round(minutes)} min` : undefined,
      hardSets && (hardSets.done !== undefined ? `${hardSets.done}/${hardSets.planned} hard sets` : `${hardSets.planned} hard sets`),
      detail,
    ]}
    onOpen={onOpen}
    ariaLabel={ariaLabel}
  />
);

export interface LoggedSetRowProps {
  /** 1-based position in its exercise. */
  number: number;
  /** Per dumbbell for paired dumbbells, as logged. */
  weightKg: number;
  reps: number;
  rir?: number;
  durationSeconds?: number;
  /** Single-side work logged per side. */
  repsLeft?: number;
  repsRight?: number;
}


/** The Set row: "Set 2" · [reps in the tank] → load × reps. Nested under its exercise; it never opens. */
export const LoggedSetRow: React.FC<LoggedSetRowProps> = ({ number, weightKg, reps, rir, durationSeconds, repsLeft, repsRight }) => {
  const units = useUnits();
  const timed = Boolean(durationSeconds && durationSeconds > 0);
  const perSide = repsLeft !== undefined && repsRight !== undefined;
  const count = timed ? `${durationSeconds}s` : perSide ? `${repsLeft}/${repsRight}` : `${reps}`;
  const figure: RowFigure =
    weightKg > 0
      ? { value: units.format(weightKg, false), unit: units.unit, tail: ` × ${count}` }
      : timed
        ? { value: `${durationSeconds}`, unit: 's hold' }
        : perSide
          ? { value: count, unit: 'reps' }
          : { value: `${reps}`, unit: reps === 1 ? 'rep' : 'reps' };
  return (
    <ObjectRow
      nested
      title={`Set ${number}`}
      meta={[perSide ? 'Left / right' : undefined, rir !== undefined ? repsInTankLabel(rir) : undefined]}
      figure={figure}
    />
  );
};

export interface SessionRowProps {
  /** YYYY-MM-DD, written "Thu, Dec 10". */
  date: string;
  workoutName?: string;
  /** The exercise's best estimated max that day, when the list is about one exercise. */
  e1rmKg?: number;
  durationMinutes?: number;
  onOpen?: () => void;
}

/** The Session row: a saved workout named by its date · [workout · estimated max · time]. */
export const SessionRow: React.FC<SessionRowProps> = ({ date, workoutName, e1rmKg, durationMinutes, onOpen }) => {
  const units = useUnits();
  const title = formatWorkoutDate(date);
  return (
    <ObjectRow
      title={title}
      meta={[
        workoutName ? formatSentenceCase(planWorkoutLabel(workoutName)) : undefined,
        e1rmKg && e1rmKg > 0 ? `Estimated max ${units.formatPrecise(e1rmKg)}` : undefined,
        durationMinutes && durationMinutes > 0 ? `${durationMinutes} min` : undefined,
      ]}
      onOpen={onOpen}
      ariaLabel={onOpen ? `Open the workout on ${title}` : undefined}
    />
  );
};

export interface ToggleRowProps {
  title: string;
  description?: string;
  tag?: string;
  checked: boolean;
  onToggle: () => void;
  role?: 'switch' | 'radio';
  ariaLabel?: string;
  disabled?: boolean;
}

/** Shared hairline-separated setting toggle/choice row used across Settings, Goals, Widgets, and Workout defaults. */
export const ToggleRow: React.FC<ToggleRowProps> = ({
  title,
  description,
  tag,
  checked,
  onToggle,
  role = 'switch',
  ariaLabel,
  disabled = false,
}) => (
  <li>
    <button
      type="button"
      role={role}
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => {
        triggerHaptic('light');
        onToggle();
      }}
      className="wk-object-row wk-hit disabled:opacity-45"
    >
      <span className="min-w-0 flex-1">
        <span className="flex items-center flex-wrap gap-2">
          <span className="wk-subhead">{title}</span>
          {tag && <span className="wk-pill">{tag}</span>}
        </span>
        {description && <span className="wk-caption block mt-1 max-w-prose">{description}</span>}
      </span>
      <span
        className="rounded-full flex items-center justify-center shrink-0 w-6 h-6"
        style={{
          background: checked ? 'var(--color-state-selected)' : 'transparent',
          border: checked ? 'none' : '1.5px solid var(--color-border-strong)',
        }}
        aria-hidden="true"
      >
        {checked && <Check className="w-3.5 h-3.5" style={{ color: 'var(--color-state-selected-fg)' }} strokeWidth={3} />}
      </span>
    </button>
  </li>
);

export interface SettingControlRowProps {
  label: string;
  htmlFor?: string;
  description?: string;
  descriptionId?: string;
  labelRole?: 'meta' | 'subhead';
  children: React.ReactNode;
}

/** Shared hairline-separated setting control row (inputs, segmented controls, steppers, permission buttons). */
export const SettingControlRow: React.FC<SettingControlRowProps> = ({
  label,
  htmlFor,
  description,
  descriptionId,
  labelRole = 'meta',
  children,
}) => (
  <li className="wk-object-row">
    <div className="min-w-0 flex-1">
      {htmlFor ? (
        <label htmlFor={htmlFor} className={labelRole === 'subhead' ? 'wk-subhead block' : 'wk-meta-title block'}>
          {label}
        </label>
      ) : (
        <span className={labelRole === 'subhead' ? 'wk-subhead block' : 'wk-meta-title block'}>{label}</span>
      )}
      {description && (
        <span id={descriptionId} className="wk-caption block mt-1 max-w-prose">
          {description}
        </span>
      )}
    </div>
    <div className="shrink-0 flex items-center gap-2">{children}</div>
  </li>
);
