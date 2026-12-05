import { formatShortDate } from '../../utils/date';
import React from 'react';
import { TrendChart } from '../common/TrendChart';
import { MuscleProgress, filterMuscleProgressByTimeline } from '../../services/muscleProgress';
import { ChartTimeline } from '../../services/progressSeries';

const dayMonth = (date: string) => formatShortDate(date);

/** Weekly hard sets as bars (stacked by tool when mixed across Barbell, Dumbbell, Bodyweight & Machine, in the slate ramp: tools carry no verdict), with the personal target shaded behind them. Mint marks only a week that met its target. */
const TOOL_SEGMENTS: { key: 'barbell' | 'dumbbell' | 'bodyweight' | 'machineCable'; label: string; color: string }[] = [
  { key: 'barbell', label: 'Barbell', color: 'var(--color-text-primary)' },
  { key: 'dumbbell', label: 'Dumbbell', color: 'var(--color-status-neutral)' },
  { key: 'bodyweight', label: 'Bodyweight', color: 'var(--color-action-secondary-bg)' },
  { key: 'machineCable', label: 'Machine / Cable', color: 'var(--color-border-strong)' },
];

const WeeklySetsBars: React.FC<{ progress: MuscleProgress }> = ({ progress }) => {
  const { setsByWeek } = progress;
  // On a plan the bars are plan weeks and each week's own planned sets is the mark; the usual range is in the summary.
  const planWeeks = setsByWeek.some((w) => w.planned !== undefined);
  const target = planWeeks ? undefined : progress.target;
  const top = Math.max(target ? target[1] * 1.15 : 0, ...setsByWeek.map((w) => Math.max(w.sets, (w.planned ?? 0) * 1.15)), 4);
  const pct = (v: number) => `${100 - (v / top) * 100}%`;
  const inBand = (v: number) => (target ? v >= target[0] && v <= target[1] : false);
  const barGap = setsByWeek.length > 24 ? 2 : setsByWeek.length > 10 ? 4 : 8;
  const windowLabel = setsByWeek.length === 1 ? 'this week' : `the last ${setsByWeek.length} weeks`;
  const label = planWeeks
    ? `Hard sets per plan week, logged of planned: ${setsByWeek.map((w) => `${w.label} ${w.sets} of ${w.planned}`).join(', ')}`
    : target
    ? `Hard sets per week for ${windowLabel}, against a target of ${target[0]} to ${target[1]}: ${setsByWeek.map((w) => w.sets).join(', ')}`
    : `Hard sets per week for ${windowLabel}: ${setsByWeek.map((w) => w.sets).join(', ')}`;

  const usedTools = TOOL_SEGMENTS.filter((seg) =>
    setsByWeek.some((w) => (w.byTool?.[seg.key] ?? 0) > 0)
  );
  const showStackedTools = usedTools.length >= 2;

  return (
    <div>
      <div
        className="relative w-full overflow-hidden wk-chart-play rounded-lg"
        style={{ height: 96, background: 'var(--color-bg-canvas)' }}
        role="img"
        aria-label={label}
      >
        {target && (
          <div
            className="absolute left-0 right-0"
            style={{
              top: pct(target[1]),
              bottom: `${(target[0] / top) * 100}%`,
              background: 'var(--color-border-subtle)',
              borderTop: '1px dashed var(--color-border-strong)',
              borderBottom: '1px dashed var(--color-border-strong)',
            }}
            aria-hidden="true"
          />
        )}
        <div
          className="absolute inset-0 grid items-end px-2 pt-2"
          style={{ gridTemplateColumns: `repeat(${Math.max(1, setsByWeek.length)}, 1fr)`, gap: barGap }}
          aria-hidden="true"
        >
          {setsByWeek.map((w, i) => {
            const totalHeightPct = Math.max(w.sets > 0 ? 3 : 0, (w.sets / top) * 100);
            // The week's planned sets, drawn as a mark across the bar's column.
            const plannedMark =
              w.planned !== undefined && w.planned > 0 ? (
                <div
                  className="absolute left-0 right-0"
                  style={{ bottom: `${(w.planned / top) * 100}%`, borderTop: '2px solid var(--color-text-secondary)' }}
                  aria-hidden="true"
                />
              ) : null;
            if (plannedMark) {
              const met = w.sets >= (w.planned ?? 0);
              return (
                <div key={w.date} className="relative h-full flex items-end">
                  <div
                    className="wk-chart-fade w-full"
                    style={{
                      height: `${totalHeightPct}%`,
                      borderRadius: '4px 4px 0 0',
                      background: met ? 'var(--wk-accent)' : i === setsByWeek.length - 1 ? 'var(--color-text-primary)' : 'var(--color-border-track)',
                      animationDelay: `${Math.min(i, 12) * 35}ms`,
                    }}
                  />
                  {plannedMark}
                </div>
              );
            }
            if (showStackedTools && w.byTool && w.sets > 0) {
              const toolSum =
                w.byTool.barbell + w.byTool.dumbbell + w.byTool.bodyweight + w.byTool.machineCable;
              const denom = toolSum > 0 ? toolSum : w.sets;
              return (
                <div
                  key={w.date}
                  className="wk-chart-fade flex flex-col-reverse overflow-hidden"
                  style={{
                    height: `${totalHeightPct}%`,
                    borderRadius: '4px 4px 0 0',
                    animationDelay: `${Math.min(i, 12) * 35}ms`,
                  }}
                >
                  {TOOL_SEGMENTS.map((seg) => {
                    const val = w.byTool?.[seg.key] ?? 0;
                    if (val <= 0) return null;
                    return (
                      <div
                        key={seg.key}
                        style={{
                          height: `${(val / denom) * 100}%`,
                          background: seg.color,
                        }}
                      />
                    );
                  })}
                </div>
              );
            }
            return (
              <div
                key={w.date}
                className="wk-chart-fade"
                style={{
                  height: `${totalHeightPct}%`,
                  borderRadius: '4px 4px 0 0',
                  background:
                    i === setsByWeek.length - 1
                      ? inBand(w.sets)
                        ? 'var(--wk-accent)'
                        : 'var(--color-text-primary)'
                      : 'var(--color-border-track)',
                  animationDelay: `${Math.min(i, 12) * 35}ms`,
                }}
              />
            );
          })}
        </div>
        {target && (
          <span
            className="wk-caption tabular-nums absolute right-2"
            style={{ top: `calc(${pct(target[1])} + 4px)` }}
            aria-hidden="true"
          >
            Target {target[0]}–{target[1]}
          </span>
        )}
      </div>
      <div className="wk-caption flex justify-between mt-2 tabular-nums" aria-hidden="true">
        <span>{setsByWeek.length > 0 ? setsByWeek[0].label ?? dayMonth(setsByWeek[0].date) : '—'}</span>
        <span>
          {planWeeks
            ? `${setsByWeek[setsByWeek.length - 1]?.label ?? 'This week'} · ${progress.weeklySets} of ${setsByWeek[setsByWeek.length - 1]?.planned ?? 0} planned`
            : `This week · ${progress.weeklySets} sets`}
        </span>
      </div>
      {planWeeks && <p className="wk-caption mt-1">The line on each week is what the plan sets for it.</p>}
      {!planWeeks && showStackedTools && (
        <div className="flex items-center flex-wrap gap-3 mt-2" aria-hidden="true">
          {usedTools.map((seg) => (
            <span key={seg.key} className="wk-caption inline-flex items-center gap-1">
              <span
                className="inline-block rounded-sm"
                style={{ width: 8, height: 8, background: seg.color }}
              />
              <span>{seg.label}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
};

/**
 * Progress for one muscle (Body → Muscle groups): its weekly hard sets (plan weeks), the strength of
 * the lift that trains it most, its tape measurement (size), and the insight under them. Every lift
 * on its own lives on Strength → Exercises, not here.
 */
export const MuscleProgressCard: React.FC<{
  progress: MuscleProgress;
  formatLength: (cm: number) => string;
  /** Formats kilograms in the athlete's unit (estimated max of each lift). */
  formatWeight?: (kg: number) => string;
  timeline?: ChartTimeline;
  id?: string;
}> = ({
  progress,
  formatLength,
  formatWeight = (kg) => `${kg} kg`,
  timeline,
  id,
}) => {
  const view = timeline ? filterMuscleProgressByTimeline(progress, timeline, formatLength) : progress;
  const mainLift = view.strengthLifts.find((l) => l.points.length >= 2) ?? view.strengthLifts[0];
  return (
    <section id={id} aria-label={view.label} className="wk-card scroll-mt-20">
      <div className="wk-card-header">
        <h2 className="wk-h1">{view.label}</h2>
      </div>
      <p className="wk-caption">
        {view.lastTrained ? `Last trained ${dayMonth(view.lastTrained)}` : 'Not trained yet'}
      </p>

      <h3 className="wk-subhead mt-5 mb-2">
        Weekly hard sets
      </h3>
      <WeeklySetsBars progress={view} />

      <h3 className="wk-subhead mt-5 mb-2">
        Strength{mainLift ? `: ${mainLift.name}` : ''}
      </h3>
      <TrendChart
        variant="minimal"
        scrub
        points={mainLift?.points ?? []}
        bridgeBands={view.bridgeBands}
        format={(v) => formatWeight(v)}
        height={200}
        emptyTitle="No strength data yet"
        emptyMessage={`Its strength appears after you log an exercise that mainly trains your ${view.label.toLowerCase()}.`}
        label={
          mainLift && mainLift.points.length >= 2
            ? `${mainLift.name} estimated max, ${formatWeight(mainLift.points[0].value)} to ${formatWeight(mainLift.points[mainLift.points.length - 1].value)}`
            : mainLift
            ? `${mainLift.name} estimated max ${formatWeight(mainLift.points[0].value)}; the trend appears after the next session.`
            : `No strength data yet for your ${view.label.toLowerCase()}.`
        }
      />
      {view.measurement && (
        <>
          <h3 className="wk-subhead mt-5 mb-2">
            {view.measurement.label} measurement
          </h3>
          <TrendChart
            variant="minimal"
            scrub
            points={view.measurement.points}
            format={formatLength}
            tone="body"
            height={200}
            emptyTitle="No measurements yet"
            emptyMessage={`Log ${view.measurement.label.toLowerCase()} measurements to track changes here.`}
            label={
              view.measurement.points.length > 0
                ? `${view.measurement.label} measurement: ${view.measurement.points.map((p) => formatLength(p.value)).join(', ')}`
                : `No measurements yet. ${view.measurement.label} measurements in this range appear here.`
            }
          />
        </>
      )}

      {/* Diagnostic card: the summary sits under the charts, after a hairline (ds-card-archetypes). */}
      <p className="wk-body mt-5 pt-4 border-t max-w-prose" style={{ borderColor: 'var(--color-border-subtle)' }}>
        {view.summary}
      </p>
    </section>
  );
};
