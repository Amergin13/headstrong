import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { CardDrillInButton } from '../common/Header';
import { TrendChart } from '../common/TrendChart';
import {
  ChartTimeline,
  DEFAULT_CHART_TIMELINE,
  DeltaPolarity,
  ProgressChart,
  filterChartByTimeline,
} from '../../services/progressSeries';
import { formatShortDate } from '../../utils/date';
import { CoachSummaryText } from '../common/CoachSummaryText';
import { StatRow } from './ProgressOverviewCards';
import { triggerHaptic } from '../../utils/haptics';
import { TimelineToggle } from './TimelineToggle';


function deltaBadgeStyle(polarity: DeltaPolarity): React.CSSProperties {
  switch (polarity) {
    case 'positive':
      return {
        background: 'var(--color-status-positive-soft)',
        color: 'var(--color-status-positive)',
      };
    case 'warning':
      return {
        background: 'var(--color-status-warning-soft)',
        color: 'var(--color-status-warning)',
      };
    case 'danger':
      return {
        background: 'var(--color-status-danger-soft)',
        color: 'var(--color-status-danger)',
      };
    default:
      return {
        background: 'var(--color-bg-surface-control)',
        color: 'var(--color-status-neutral)',
      };
  }
}

/** The one diagnostic card for a trend: title, time scope, the figure (or KPI strip for an
 * exercise), change badge and period stepper, a plain line, a hairline and a two-line summary.
 * The Progress tab, the exercise drill-in's History tab and the coach chat all show this card;
 * `embedded` drops the card chrome and title where the host already names the object. */
export const ProgressChartCard: React.FC<{
  chart: ProgressChart;
  onOpen?: () => void;
  openLabel?: string;
  timeline?: ChartTimeline;
  onTimelineChange?: (timeline: ChartTimeline) => void;
  hideTimelineToggle?: boolean;
  embedded?: boolean;
  defaultTimeline?: ChartTimeline;
}> = ({ chart, onOpen, openLabel, timeline, onTimelineChange, hideTimelineToggle = false, embedded = false, defaultTimeline }) => {
  const [localTimeline, setLocalTimeline] = useState<ChartTimeline>(defaultTimeline ?? DEFAULT_CHART_TIMELINE);
  const [periodOffset, setPeriodOffset] = useState(0);
  const activeTimeline = timeline ?? localTimeline;
  const handleTimelineChange = onTimelineChange ?? setLocalTimeline;

  useEffect(() => {
    setPeriodOffset(0);
  }, [activeTimeline, chart.id]);

  const visibleChart = filterChartByTimeline(chart, activeTimeline, undefined, periodOffset);
  const hasHistory = chart.points.length > 0;
  const delta = visibleChart.delta;
  const windowRange = visibleChart.windowRange;
  // The stepper shows only when there is somewhere to go: an earlier period with data, or back to now.
  const showStepper = Boolean(windowRange && hasHistory && (windowRange.canStepBack || windowRange.canStepForward));
  const deltaGlyph = delta?.direction === 'up' ? '▲' : delta?.direction === 'down' ? '▼' : '•';
  // The change flag sits right under the figure it measures: the headline, or the exercise's estimated max.
  const deltaFlag = delta ? (
    <span className="wk-pill gap-1 tabular-numbers" style={deltaBadgeStyle(delta.polarity)} aria-label={delta.text} title={delta.text}>
      <span aria-hidden="true">{deltaGlyph}</span>
      <span aria-hidden="true">{delta.short ?? delta.text}</span>
    </span>
  ) : null;

  return (
    <section aria-label={chart.title} className={embedded ? undefined : 'wk-card'}>
      {!embedded && (
      <div className="wk-card-header">
        <h2 className="wk-h1 min-w-0">
          {chart.title}
        </h2>
        {onOpen && (
          <CardDrillInButton
            onClick={onOpen}
            label={openLabel ?? `Update ${chart.title.toLowerCase()}`}
          />
        )}
      </div>
      )}

      {!hideTimelineToggle && (
        <TimelineToggle
          compact
          value={activeTimeline}
          onChange={handleTimelineChange}
          ariaLabel={`${chart.title} timeline`}
        />
      )}

      {visibleChart.stats ? (
        <StatRow stats={visibleChart.stats.map((st, i) => (i === 0 && deltaFlag ? { ...st, flag: deltaFlag } : st))} sentenceLabels />
      ) : visibleChart.headline ? (
        <div className="mt-4">
          <div className="wk-meta-title">
            {visibleChart.headline.eyebrow}
          </div>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="wk-display">
              {visibleChart.headline.valueText}
            </span>
            {visibleChart.headline.unitText && (
              <span className="wk-caption">
                {visibleChart.headline.unitText}
              </span>
            )}
          </div>
          {deltaFlag && <div className="mt-2">{deltaFlag}</div>}
        </div>
      ) : (
        <p className="wk-caption mt-3">
          {chart.lastUpdated ? `Last updated ${formatShortDate(chart.lastUpdated, true)}` : 'No data yet'}
        </p>
      )}

      {showStepper && (
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 mt-2">

          {showStepper && windowRange && (
            <div className="flex items-center ml-auto">
              <button
                type="button"
                disabled={!windowRange.canStepBack}
                onClick={() => {
                  triggerHaptic('light');
                  setPeriodOffset((prev) => prev + 1);
                }}
                aria-label={`Previous ${activeTimeline} window for ${chart.title}`}
                className="flex items-center justify-center transition-opacity"
                style={{
                  minWidth: 44,
                  minHeight: 44,
                  color: 'var(--color-text-secondary)',
                  opacity: windowRange.canStepBack ? 1 : 0.3,
                  cursor: windowRange.canStepBack ? 'pointer' : 'default',
                }}
              >
                <ChevronLeft size={16} strokeWidth={2.25} aria-hidden="true" />
              </button>
              <span
                className="wk-meta-title whitespace-nowrap tabular-nums"
              >
                {windowRange.label}
              </span>
              <button
                type="button"
                disabled={!windowRange.canStepForward}
                onClick={() => {
                  triggerHaptic('light');
                  setPeriodOffset((prev) => Math.max(0, prev - 1));
                }}
                aria-label={`Next ${activeTimeline} window for ${chart.title}`}
                className="flex items-center justify-center transition-opacity"
                style={{
                  minWidth: 44,
                  minHeight: 44,
                  marginRight: -8,
                  color: 'var(--color-text-secondary)',
                  opacity: windowRange.canStepForward ? 1 : 0.3,
                  cursor: windowRange.canStepForward ? 'pointer' : 'default',
                }}
              >
                <ChevronRight size={16} strokeWidth={2.25} aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      )}

      <div className="mt-4">
        <TrendChart
          points={visibleChart.points}
          secondary={visibleChart.secondary}
          format={visibleChart.format}
          tone={visibleChart.chartTone}
          positiveProgress={delta ? delta.polarity === 'positive' : undefined}
          typicalRange={visibleChart.typicalRange}
          windowRange={visibleChart.windowRange}
          bridgeBands={visibleChart.bridgeBands}
          variant="minimal"
          scrub
          emptyTitle="No data yet"
          emptyMessage={`Log ${chart.title.toLowerCase()} to start building this trend.`}
          label={
            visibleChart.points.length >= 2
              ? `${chart.title} from ${visibleChart.format(visibleChart.points[0].value)} to ${visibleChart.format(visibleChart.points[visibleChart.points.length - 1].value)}`
              : visibleChart.points.length === 1
              ? `${chart.title}: starting point ${visibleChart.format(visibleChart.points[0].value)}. The trend line starts after your next one.`
              : `No data yet. ${chart.title} appears here after your first entry.`
          }
        />
      </div>

      {visibleChart.summary && (
        <div className="mt-5 pt-4 border-t" style={{ borderColor: 'var(--color-border-subtle)' }}>
          <CoachSummaryText text={visibleChart.summary} splitBy="lines" />
        </div>
      )}
    </section>
  );
};
