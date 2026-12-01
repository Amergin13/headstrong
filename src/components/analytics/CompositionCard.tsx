import React, { useEffect, useId, useMemo, useState } from 'react';
import { BiometricLog, GoalPhase, WorkoutSession } from '../../engine/types';
import { parseLocalDate } from '../../utils/date';
import { triggerHaptic } from '../../utils/haptics';
import { useUnits } from '../../utils/unitsContext';
import { kgToUnit, formatLength } from '../../utils/units';
import { CoachSummaryText } from '../common/CoachSummaryText';
import { CardDrillInButton } from '../common/Header';
import { TimelineToggle } from './TimelineToggle';
import {
  buildCompositionOverview,
  cacheCompositionInsight,
  CompositionInsightSummary,
  generateCompositionInsight,
  getCachedCompositionInsight,
} from '../../services/compositionOverview';
import { isOnDeviceModelReady } from '../../services/onDeviceModel';
import { ChartTimeline, DEFAULT_CHART_TIMELINE } from '../../services/progressSeries';

const W = 1000;
const H = 360;
const PAD_TOP = 8;
const CHART_HEIGHT = 160;
/** Half the width of the column drawn for a single reading. */
const SINGLE_HALF_WIDTH = 40;

const round1 = (n: number) => Math.round(n * 10) / 10;

function buildSegmentedPath(
  pts: { x: number; y: number }[],
  curve = true
): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) return '';
  if (!curve || pts.length < 3) {
    return pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  }
  // Smooth monotone-friendly Catmull-Rom spline keeping segments gentle.
  let d = `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
  }
  return d;
}

function useCompositionSummaryText(summary: CompositionInsightSummary): string {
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
}

export const CompositionCard: React.FC<CompositionCardProps> = ({
  title = 'Composition',
  sectionLabel,
  biometrics,
  goalPhase,
  onOpenLog,
  workouts,
  children,
}) => {
  const units = useUnits();
  const [timeline, setTimeline] = useState<ChartTimeline>(DEFAULT_CHART_TIMELINE);
  const clipId = useId();
  const leanFillId = useId();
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
      }),
    [biometrics, goalPhase, timeline, units, workouts]
  );

  const summaryText = useCompositionSummaryText(overview.summary);
  const points = overview.points;

  // Two stacked areas from zero: lean mass, then body fat on top, up to bodyweight. Zero is the
  // baseline so each band's height is its real share.
  const t0 = points[0] ? parseLocalDate(points[0].date).getTime() : 0;
  const t1 = points[points.length - 1] ? parseLocalDate(points[points.length - 1].date).getTime() : 0;
  const xOfDate = (date: string, index: number) => {
    if (t1 <= t0) return (index / Math.max(1, points.length - 1)) * W;
    return ((parseLocalDate(date).getTime() - t0) / (t1 - t0)) * W;
  };
  const top = Math.max(0, ...points.map((p) => Math.max(p.weightKg ?? 0, p.leanMassKg ?? 0)));
  const series = (pick: (p: (typeof points)[number]) => number | undefined) => {
    const pts = points.flatMap((p, index) => {
      const kg = pick(p);
      if (kg === undefined) return [];
      return [{ x: xOfDate(p.date, index), y: H - (kg / Math.max(1, top)) * (H - PAD_TOP) }];
    });
    // One reading is a column, not a trend.
    const drawn =
      points.length === 1
        ? pts.flatMap((pt) => [
            { x: W / 2 - SINGLE_HALF_WIDTH, y: pt.y },
            { x: W / 2 + SINGLE_HALF_WIDTH, y: pt.y },
          ])
        : pts;
    if (drawn.length < 2) return undefined;
    const line = buildSegmentedPath(drawn, points.length > 1);
    const left = drawn[0].x;
    const right = drawn[drawn.length - 1].x;
    return { line, area: `${line} L${right.toFixed(1)},${H} L${left.toFixed(1)},${H} Z`, left, right };
  };
  const weightSeries = series((p) => p.weightKg);
  const leanSeries = series((p) => p.leanMassKg);

  const formatDelta = (delta: number | undefined, mode: 'weight' | 'pct') => {
    if (delta === undefined) return undefined;
    if (Math.abs(delta) < 0.05) return '0';
    if (mode === 'pct') return `${delta > 0 ? '+' : '-'}${round1(Math.abs(delta))}%`;
    return `${delta > 0 ? '+' : '-'}${units.formatPrecise(Math.abs(delta))}`;
  };

  const kpis = [
    {
      label: 'Weight',
      color: 'var(--color-text-primary)',
      value:
        overview.weight.latest !== undefined ? units.formatPrecise(overview.weight.latest) : '—',
      delta: formatDelta(overview.weight.delta, 'weight'),
    },
    {
      label: 'Lean mass',
      color: 'var(--color-accent-primary)',
      value:
        overview.leanMass.latest !== undefined ? units.formatPrecise(overview.leanMass.latest) : '—',
      delta: formatDelta(overview.leanMass.delta, 'weight'),
    },
    {
      label: 'Body fat',
      color: 'var(--color-data-telemetry)',
      value:
        overview.bodyFat.latest !== undefined ? `${round1(overview.bodyFat.latest)}%` : '—',
      delta: formatDelta(overview.bodyFat.delta, 'pct'),
    },
  ];

  return (
    <section aria-label="Body composition over time" className="wk-card">
      <div className="flex items-center justify-between gap-2">
        <h2 className="wk-h1 min-w-0">{title}</h2>
        {onOpenLog && (
          <CardDrillInButton
            onClick={onOpenLog}
            label="Open weight history, measurements and muscles"
          />
        )}
      </div>

      {sectionLabel && <span className="wk-label block mt-3">{sectionLabel}</span>}

      <TimelineToggle
        compact
        value={timeline}
        onChange={setTimeline}
        ariaLabel="Composition timeline"
      />

      {/* 3-metric legend & current values */}
      <dl className="grid grid-cols-3 gap-2 mt-4">
        {kpis.map((item) => (
          <div key={item.label} className="min-w-0">
            <dt className="wk-label flex items-center gap-2">
              <span
                aria-hidden="true"
                className="w-2 h-2 rounded-full shrink-0"
                style={{ background: item.color }}
              />
              <span className="truncate">{item.label}</span>
            </dt>
            <dd
              className="wk-number whitespace-nowrap mt-1"
              style={{ color: 'var(--color-text-primary)' }}
            >
              {item.value}
            </dd>
            {item.delta && (
              <div className="wk-caption tabular-nums" style={{ color: 'var(--color-text-muted)' }}>
                {item.delta}
              </div>
            )}
          </div>
        ))}
      </dl>

      {/* Stacked area chart (the figures above are its legend), or a clean empty state */}
      <div className="mt-4">
        {points.length === 0 ? (
          <div
            className="wk-raised p-4 text-center space-y-2 border border-dashed"
            style={{ borderColor: 'var(--color-border-strong)' }}
          >
            <p className="wk-subhead">
              {overview.hasAllTimeData ? 'No readings in this window' : 'No composition logs yet'}
            </p>
            <p className="wk-caption max-w-prose mx-auto">
              {overview.hasAllTimeData
                ? 'Choose a wider timeframe or log today’s weigh-in.'
                : 'Log morning weight and body fat % to see how lean mass and body fat make up your weight.'}
            </p>
            {onOpenLog && !overview.hasAllTimeData && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    onOpenLog();
                  }}
                  className="wk-btn-secondary"
                >
                  Log weight &amp; body fat
                </button>
              </div>
            )}
          </div>
        ) : (
          (weightSeries || leanSeries) && (
            <svg
              viewBox={`0 0 ${W} ${H}`}
              preserveAspectRatio="none"
              role="img"
              aria-label={`Body composition chart: lean mass with body fat stacked on top, adding up to bodyweight, over ${points.length} ${points.length === 1 ? 'check-in' : 'check-ins'}`}
              className="block w-full rounded-b-lg"
              style={{ height: CHART_HEIGHT }}
            >
              {/* Lean mass fades towards zero, so the tall base never reads as a solid block. */}
              <linearGradient id={leanFillId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--color-accent-primary)" stopOpacity="0.4" />
                <stop offset="100%" stopColor="var(--color-accent-primary)" stopOpacity="0.04" />
              </linearGradient>
              {/* Bodyweight; where lean mass is known, everything above it is body fat. */}
              {weightSeries && (
                <path d={weightSeries.area} fill="var(--color-text-primary)" fillOpacity={0.08} />
              )}
              {weightSeries && leanSeries && (
                <>
                  <clipPath id={clipId}>
                    <rect x={leanSeries.left} y={0} width={leanSeries.right - leanSeries.left} height={H} />
                  </clipPath>
                  <path
                    data-layer="body-fat"
                    d={weightSeries.area}
                    clipPath={`url(#${clipId})`}
                    fill="var(--color-data-telemetry)"
                    fillOpacity={0.4}
                  />
                </>
              )}
              {leanSeries && (
                <>
                  {/* Cleared first, so the two bands never mix colours. */}
                  <path d={leanSeries.area} fill="var(--color-bg-surface)" />
                  <path data-layer="lean-mass" d={leanSeries.area} fill={`url(#${leanFillId})`} />
                </>
              )}
              {[
                { key: 'lean', path: leanSeries?.line, colour: 'var(--color-accent-primary)' },
                { key: 'weight', path: weightSeries?.line, colour: 'var(--color-text-primary)' },
              ].map(
                (edge) =>
                  edge.path && (
                    <path
                      key={edge.key}
                      d={edge.path}
                      fill="none"
                      stroke={edge.colour}
                      strokeWidth={2}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      vectorEffect="non-scaling-stroke"
                    />
                  )
              )}
            </svg>
          )
        )}
      </div>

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
