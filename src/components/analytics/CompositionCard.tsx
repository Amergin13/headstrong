import type { GoalExpectationProfile } from '../../services/athleteGoals';
import React, { useEffect, useMemo, useState } from 'react';
import { BiometricLog, GoalPhase, WorkoutSession } from '../../engine/types';
import { formatShortDate } from '../../utils/date';
import { triggerHaptic } from '../../utils/haptics';
import { useUnits } from '../../utils/unitsContext';
import { formatLength } from '../../utils/units';
import { CoachSummaryText } from '../common/CoachSummaryText';
import { CardDrillInButton } from '../common/Header';
import { TrendChart } from '../common/TrendChart';
import { TimelineToggle } from './TimelineToggle';
import {
  buildCompositionOverview,
  cacheCompositionInsight,
  CompositionInsightSummary,
  CompositionRow,
  generateCompositionInsight,
  getCachedCompositionInsight,
} from '../../services/compositionOverview';
import { isOnDeviceModelReady } from '../../services/onDeviceModel';
import { ChartTimeline, DEFAULT_CHART_TIMELINE } from '../../services/progressSeries';

const round1 = (n: number) => Math.round(n * 10) / 10;
/** Height of each row's line: enough to read its shape beside the figure. */
const ROW_CHART_HEIGHT = 56;

/** The composition summary: the checked model text when it is ready, else the data-based lines. */
export function useCompositionSummaryText(summary: CompositionInsightSummary): string {
  const key = summary.facts.join('|');
  const [written, setWritten] = useState<string | null>(() => getCachedCompositionInsight(summary));

  useEffect(() => {
    const cached = getCachedCompositionInsight(summary);
    setWritten(cached);
    if (cached || summary.sparse) return;
    let cancelled = false;
    // Settle debounce prevents burning model calls while clicking rapidly across 1W / 1M / 3M / 1Y.
    const timer = setTimeout(() => {
      (async () => {
        if (cancelled || !(await isOnDeviceModelReady())) return;
        const answer = await generateCompositionInsight(summary);
        if (!answer || cancelled) return;
        cacheCompositionInsight(summary, answer);
        setWritten(answer);
      })().catch(() => undefined);
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return written ?? summary.fallback;
}

interface CompositionCardProps {
  /** Card title: "Body" on Progress (whole body, then by muscle). */
  title?: string;
  /** Label over the weight / lean mass / body fat part when the card holds more than composition ("Composition" inside Body). */
  sectionLabel?: string;
  biometrics: BiometricLog[];
  goalPhase: GoalPhase;
  onOpenLog?: () => void;
  /** Completed workouts, so the insight can say what the lifts did over the same weeks. */
  workouts?: WorkoutSession[];
  /** More of the composition story (e.g. waist and tape measurements), shown before the insight. */
  children?: React.ReactNode;
  /** What is realistic for the goal (the knowledge graph's `goalExpectation`). */
  expectation?: GoalExpectationProfile;
}

export const CompositionCard: React.FC<CompositionCardProps> = ({
  title = 'Composition',
  sectionLabel,
  biometrics,
  goalPhase,
  onOpenLog,
  workouts,
  children,
  expectation,
}) => {
  const units = useUnits();
  const [timeline, setTimeline] = useState<ChartTimeline>(DEFAULT_CHART_TIMELINE);
  const overview = useMemo(
    () =>
      buildCompositionOverview({
        biometrics,
        goalPhase,
        timeline,
        formatWeight: (kg) => units.format(kg),
        formatPreciseWeight: (kg) => units.formatPrecise(kg),
        formatLength: (cm) => formatLength(cm, units.unit),
        workouts,
        expectation,
      }),
    [biometrics, goalPhase, timeline, units, workouts, expectation]
  );

  const summaryText = useCompositionSummaryText(overview.summary);

  /** "83.3" and "kg", in the athlete's units. */
  const figure = (row: CompositionRow, value: number): { value: string; unit: string } => {
    if (row.unit === '%') return { value: `${round1(value)}`, unit: '%' };
    const text = row.unit === 'cm' ? formatLength(value, units.unit) : units.formatPrecise(value);
    const at = text.lastIndexOf(' ');
    return at > 0 ? { value: text.slice(0, at), unit: text.slice(at + 1) } : { value: text, unit: '' };
  };
  const changeText = (row: CompositionRow): string => {
    if (row.change === undefined) return 'First reading';
    if (Math.abs(row.change) < 0.05) return 'No change';
    const size = figure(row, Math.abs(row.change));
    return `${row.change > 0 ? 'Up' : 'Down'} ${size.value}${row.unit === '%' ? '%' : ` ${size.unit}`}`;
  };
  return (
    <section aria-label="Body composition over time" className="wk-card">
      <div className="wk-card-header">
        <h2 className="wk-h1 min-w-0">{title}</h2>
        {onOpenLog && (
          <CardDrillInButton
            onClick={onOpenLog}
            label="Open weight history, measurements and muscles"
          />
        )}
      </div>

      {sectionLabel && <span className="wk-label block">{sectionLabel}</span>}

      <TimelineToggle
        compact
        value={timeline}
        onChange={setTimeline}
        ariaLabel="Composition timeline"
      />

      {/* One row per metric: its figure and change, then its own line (smoothed, scaled to its own
          range, so a 1 kg change is as visible as a 1% one). The line is in the accent when it is moving
          the way the goal wants. */}
      {overview.rows.length > 0 ? (
        <>
          <ul className="mt-4 flex flex-col" aria-label="Composition by metric">
            {overview.rows.map((row, i) => {
              const latest = row.latest !== undefined ? figure(row, row.latest) : undefined;
              return (
                <li
                  key={row.id}
                  className={`grid items-center gap-4 py-3 ${i > 0 ? 'border-t' : ''}`}
                  style={{ gridTemplateColumns: 'minmax(0, 5fr) minmax(0, 7fr)', borderColor: 'var(--color-border-subtle)' }}
                >
                  <div className="min-w-0">
                    <div className="wk-meta-title">{row.label}</div>
                    <div className="flex items-baseline gap-1 mt-1">
                      <span className="wk-number tabular-nums">{latest?.value ?? '—'}</span>
                      {latest?.unit && <span className="wk-caption">{latest.unit}</span>}
                    </div>
                    <div className="wk-caption tabular-nums" style={{ color: 'var(--color-text-muted)' }}>
                      {changeText(row)}
                    </div>
                  </div>
                  <TrendChart
                    variant="minimal"
                    height={ROW_CHART_HEIGHT}
                    points={row.points}
                    format={(v) => {
                      const f = figure(row, v);
                      return row.unit === '%' ? `${f.value}%` : `${f.value} ${f.unit}`;
                    }}
                    positiveProgress={row.onGoal}
                    label={`${row.label}: ${changeText(row).toLowerCase()}${overview.since ? ` since ${formatShortDate(overview.since, 'auto')}` : ''}`}
                  />
                </li>
              );
            })}
          </ul>
          {overview.since && (
            <p className="wk-caption mt-1" style={{ color: 'var(--color-text-muted)' }}>
              Changes since {formatShortDate(overview.since, 'auto')}
            </p>
          )}
        </>
      ) : (
        !overview.hasAllTimeData && (
          <div
            className="wk-raised p-4 text-center space-y-2 border border-dashed mt-4"
            style={{ borderColor: 'var(--color-border-strong)' }}
          >
            <p className="wk-subhead">No composition logs yet</p>
            <p className="wk-caption max-w-prose mx-auto">
              Weight, body fat % and lean mass show here from your weigh-ins, with your waist when you measure it.
            </p>
            {onOpenLog && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    onOpenLog();
                  }}
                  className="wk-btn-secondary"
                >
                  Log weight
                </button>
              </div>
            )}
          </div>
        )
      )}

      {children}

      {/* Concise 2-line AI summary of body composition insight */}
      <div className="mt-4 pt-4 border-t" style={{ borderColor: 'var(--color-border-subtle)' }}>
        <CoachSummaryText
          text={summaryText}
          splitBy="lines"
          swapKey={`${timeline}:${summaryText}`}
        />
      </div>
    </section>
  );
};
