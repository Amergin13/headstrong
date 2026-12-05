/**
 * Chart series and plain-English summaries for the Progress tab. Every value comes from logged
 * workouts or measurements the athlete entered; one point shows that real starting value, and
 * charts with no points show an honest empty state instead of fabricated curves.
 */
import { bestSessionE1rmKg, HARD_SET_MAX_RIR } from '../engine/e1rm';
import { buildExerciseTrendModel, buildInspectExerciseSession, ExerciseSessionBestSet } from './exerciseDetails';
import { buildExerciseBridgeBands } from '../engine/continuityEngine';
import { buildBodyweightEmaLookup, calculateEmaSeries } from '../engine/ema';
import { getWorkoutCompletedAt } from '../engine/recovery';
import { isPillarBenchmarkExercise } from '../engine/strengthStandards';
import { BiometricLog, ExerciseDefinition, GoalPhase, StrengthPillar, UserProfile, WorkoutSession } from '../engine/types';
import { calculateWci } from '../engine/wci';
import { daysBetweenLocalDates, formatShortDate, localDateString, parseLocalDate } from '../utils/date';
import { isLoggedWorkingSet } from '../engine/sets';

export interface ProgressPoint {
  date: string; // YYYY-MM-DD
  value: number;
}

export type ChartTone = 'biometric' | 'strength' | 'body';
/** A change's verdict. Training data is never red: the wrong way is amber, with an arrow. */
export type DeltaPolarity = 'positive' | 'warning' | 'neutral';

export interface ChartHeadline {
  eyebrow: string;
  formatted: string;
  valueText: string;
  unitText?: string;
}

export interface ChartDeltaBadge {
  direction: 'up' | 'down' | 'flat';
  /** Said in full ("2.7 kg since Mar 3"), for screen readers. */
  text: string;
  /** What the flag shows: the amount alone ("2.7 kg") when the chart's own start is the comparison. */
  short?: string;
  polarity: DeltaPolarity;
}

export interface ChartTypicalRange {
  low: number;
  high: number;
  label: string;
}

export interface ChartWindowMeta {
  start: string;
  end: string;
  label: string;
  isDailyCalendar?: boolean;
  canStepBack: boolean;
  canStepForward: boolean;
  periodOffset: number;
}

export interface ProgressChart {
  id: string;
  title: string;
  category?: 'scale' | 'tape';
  chartTone?: ChartTone;
  /** Semantic direction preference for delta badges (false for RHR / body fat where down is favorable). */
  higherIsBetter?: boolean | 'neutral';
  /** Enables trailing 28-day personal baseline band (homeostatic daily biometrics only). */
  supportsTypicalRange?: boolean;
  /** Daily reading series (draws 7 calendar weekday/date slots in 1W mode). */
  isDailySeries?: boolean;
  /** Displays period mean in AVERAGE KPI mode rather than period endpoint. */
  useWindowAverage?: boolean;
  /** Main line, oldest first. */
  points: ProgressPoint[];
  /** Faint line underneath, e.g. daily weigh-ins under the 7-day average. */
  secondary?: ProgressPoint[];
  lastUpdated?: string;
  summary: string;
  /** Formats a value for axis labels, e.g. "81.2 kg". */
  format: (value: number) => string;
  headline?: ChartHeadline;
  delta?: ChartDeltaBadge;
  typicalRange?: ChartTypicalRange;
  windowRange?: ChartWindowMeta;
  /** Lightly shaded "Travel Bridge" date bands marking weeks where substitute tools kept volume moving. */
  bridgeBands?: { startDate: string; endDate: string; label?: string }[];
  /** An exercise's trend (from `buildExerciseTrendModel`): the window shows its metric, best set and last session. */
  exercise?: {
    metricTitle: string;
    /** The estimated max counts bodyweight (chin-ups, dips), noted under the figure. */
    includesBodyweight?: boolean;
    bestSets: ExerciseSessionBestSet[];
    formatLoad: (kg: number) => string;
    isAssisted?: boolean;
  };
  /** The KPI strip for the window (exercise charts): metric, best set, last session. */
  stats?: ChartStat[];
}

export interface ChartStat {
  label: string;
  value: string;
  unit?: string;
  note?: string;
}

export type ChartTimeline = '1W' | '1M' | '3M' | '1Y' | 'ALL';

export const DEFAULT_CHART_TIMELINE: ChartTimeline = '1Y';

export interface ChartTimelineOption {
  id: ChartTimeline;
  label: string;
  ariaLabel: string;
  days: number;
  weeks: number;
  windowText: string;
  periodNoun: string;
}

export const CHART_TIMELINES: readonly ChartTimelineOption[] = [
  { id: '1W', label: '1W', ariaLabel: 'Last week', days: 7, weeks: 1, windowText: 'the last week', periodNoun: 'week' },
  { id: '1M', label: '1M', ariaLabel: 'Last month', days: 30, weeks: 4, windowText: 'the last month', periodNoun: 'month' },
  { id: '3M', label: '3M', ariaLabel: 'Last quarter', days: 90, weeks: 13, windowText: 'the last 3 months', periodNoun: 'quarter' },
  { id: '1Y', label: '1Y', ariaLabel: 'Last year', days: 365, weeks: 52, windowText: 'the last year', periodNoun: 'year' },
  // Everything logged: no window to step through and no earlier period to compare with.
  { id: 'ALL', label: 'All', ariaLabel: 'All time', days: Infinity, weeks: Infinity, windowText: 'your whole history', periodNoun: 'history' },
];

/** True for the all-time range, which has no fixed length. */
export const isAllTime = (timeline: ChartTimeline): boolean => !Number.isFinite(getTimelineMeta(timeline).days);

export function getTimelineMeta(timeline: ChartTimeline): ChartTimelineOption {
  return CHART_TIMELINES.find((t) => t.id === timeline) ?? CHART_TIMELINES[3];
}

/** A timeline as a phrase for summaries: "Nothing logged in the last 30 days." */
export function timelineWindowLabel(timeline: ChartTimeline): string {
  return timeline === '1W'
    ? 'last 7 days'
    : timeline === '1M'
    ? 'last 30 days'
    : timeline === '3M'
    ? 'last 3 months'
    : timeline === '1Y'
    ? 'last year'
    : 'whole history';
}

/** Local YYYY-MM-DD cutoff (inclusive) for a timeline ending on `today`. */
export function timelineCutoffDate(timeline: ChartTimeline, today = localDateString()): string {
  const meta = getTimelineMeta(timeline);
  if (!Number.isFinite(meta.days)) return '0000-01-01';
  const start = parseLocalDate(today);
  start.setDate(start.getDate() - (meta.days - 1));
  return localDateString(start);
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatWindowRangeLabel(start: string, end: string): string {
  const s = parseLocalDate(start);
  const e = parseLocalDate(end);
  const yr = e.getFullYear();
  if (s.getFullYear() !== e.getFullYear()) {
    return `${MONTH_SHORT[s.getMonth()]} ${s.getDate()}, ${s.getFullYear()} – ${MONTH_SHORT[e.getMonth()]} ${e.getDate()}, ${yr}`;
  }
  return `${MONTH_SHORT[s.getMonth()]} ${s.getDate()} – ${MONTH_SHORT[e.getMonth()]} ${e.getDate()}, ${yr}`;
}

export function splitFormattedValueUnit(formatted: string): { valueText: string; unitText?: string } {
  const pctMatch = /^(-?[\d,.]+)\s*(%)$/.exec(formatted.trim());
  if (pctMatch) return { valueText: pctMatch[1], unitText: pctMatch[2] };
  const wordMatch = /^(-?[\d,.]+)\s+(.+)$/.exec(formatted.trim());
  if (wordMatch) return { valueText: wordMatch[1], unitText: wordMatch[2] };
  const suffixMatch = /^(-?[\d,.]+)([a-zA-Z]+)$/.exec(formatted.trim());
  if (suffixMatch) return { valueText: suffixMatch[1], unitText: suffixMatch[2] };
  return { valueText: formatted.trim() };
}

/** Trailing 28-day personal baseline band for homeostatic biometrics (requires >= 7 logged points). */
export function computeTypicalRange(
  allPoints: ProgressPoint[],
  endDate: string,
  useInteger: boolean
): ChartTypicalRange | undefined {
  if (allPoints.length < 7) return undefined;
  const endMs = parseLocalDate(endDate).getTime();
  const cutoff28 = endMs - 27 * 24 * 60 * 60 * 1000;
  const trailing = allPoints.filter((p) => {
    const t = parseLocalDate(p.date).getTime();
    return t <= endMs && t >= cutoff28;
  });
  const sample = trailing.length >= 7 ? trailing : allPoints.filter((p) => p.date <= endDate);
  if (sample.length < 7) return undefined;

  const mean = sample.reduce((sum, p) => sum + p.value, 0) / sample.length;
  const variance = sample.reduce((sum, p) => sum + (p.value - mean) ** 2, 0) / sample.length;
  const sd = Math.sqrt(variance);
  const spread = Math.max(useInteger ? 1 : 0.2, sd * 0.65);
  const round = (v: number) => (useInteger ? Math.round(v) : Math.round(v * 10) / 10);
  const low = Math.max(0, round(mean - spread));
  const high = Math.max(low + (useInteger ? 1 : 0.2), round(mean + spread));
  return { low, high, label: 'Typical range' };
}

function inferChartConfig(chart: ProgressChart) {
  const isWhoop = chart.id.startsWith('whoop-');
  const isSteps = chart.id === 'steps';
  const chartTone: ChartTone =
    chart.chartTone ?? (isWhoop || isSteps ? 'biometric' : chart.category ? 'body' : 'strength');
  const supportsTypicalRange =
    chart.supportsTypicalRange ??
    (chart.id === 'whoop-rhr' ||
      chart.id === 'whoop-hrv' ||
      chart.id === 'whoop-sleep' ||
      chart.id === 'whoop-recovery' ||
      chart.id === 'whoop-strain' ||
      chart.id === 'whoop-workout-strain');
  const isDailySeries = chart.isDailySeries ?? (isWhoop && chart.id !== 'whoop-workout-strain' || isSteps || chart.id === 'bodyweight');
  const useWindowAverage = chart.useWindowAverage ?? (isWhoop || isSteps);
  const higherIsBetter: boolean | 'neutral' =
    chart.higherIsBetter ??
    (chart.id === 'whoop-rhr'
      ? false
      : chartTone === 'strength' || chart.id === 'whoop-hrv' || chart.id === 'whoop-recovery' || chart.id === 'whoop-sleep' || chart.id === 'steps'
      ? true
      : 'neutral');
  const useInteger =
    chart.id === 'whoop-rhr' ||
    chart.id === 'whoop-hrv' ||
    chart.id === 'whoop-recovery' ||
    chart.id === 'steps' ||
    chart.id === 'weekly-sets' ||
    chart.id === 'work-capacity';
  return { chartTone, supportsTypicalRange, isDailySeries, useWindowAverage, higherIsBetter, useInteger };
}

function buildDeltaBadge(
  currentVal: number,
  priorVal: number,
  chart: ProgressChart,
  meta: ChartTimelineOption,
  usePercent: boolean,
  higherIsBetter: boolean | 'neutral',
  comparisonLabel?: string,
  /** The comparison is the start of the plotted line, so the flag can show the amount alone. */
  fromChartStart = false
): ChartDeltaBadge {
  const diff = currentVal - priorVal;
  const pctChange = Math.abs(priorVal) > 1e-9 ? Math.round((Math.abs(diff) / Math.abs(priorVal)) * 100) : 0;
  const flat = Math.abs(diff) < 1e-4 || (usePercent && pctChange === 0);
  const direction: 'up' | 'down' | 'flat' = flat ? 'flat' : diff > 0 ? 'up' : 'down';

  let polarity: DeltaPolarity = 'neutral';
  if (!flat && higherIsBetter !== 'neutral') {
    const favorable = (diff > 0 && higherIsBetter === true) || (diff < 0 && higherIsBetter === false);
    polarity = favorable ? 'positive' : 'warning';
  }

  let amountText: string;
  if (usePercent) {
    amountText = `${pctChange}%`;
  } else {
    const formattedAbs = chart.format(Math.abs(diff));
    const { valueText, unitText } = splitFormattedValueUnit(formattedAbs);
    amountText = unitText ? `${valueText} ${unitText}` : valueText;
  }

  const suffix = comparisonLabel ?? `vs the previous ${meta.periodNoun}`;
  return {
    direction,
    text: flat ? `0% ${suffix}` : `${amountText} ${suffix}`,
    ...(fromChartStart ? { short: flat ? 'No change' : amountText } : {}),
    polarity,
  };
}

/** How often entries came, which the line doesn't show: "about once a week", "about every 3 days". */
function cadenceText(points: ProgressPoint[]): string {
  if (points.length < 2) return '';
  const span = (parseLocalDate(points[points.length - 1].date).getTime() - parseLocalDate(points[0].date).getTime()) / 86_400_000;
  const gap = span / (points.length - 1);
  if (gap < 1.5) return 'about daily';
  if (gap < 6) return `about every ${Math.round(gap)} days`;
  if (gap < 9) return 'about once a week';
  if (gap < 28) return `about every ${Math.round(gap / 7)} weeks`;
  return `about every ${Math.round(gap / 30)} ${Math.round(gap / 30) === 1 ? 'month' : 'months'}`;
}

/** Learned patterns compare blocks of this many days (about a month of training). */
export const LIFT_PATTERN_BLOCK_DAYS = 28;
/** A pattern is only stated when each side of the comparison has at least this many blocks. */
export const LIFT_PATTERN_MIN_BLOCKS = 2;

interface LiftBlock {
  perWeek: number;
  reps?: number;
  gain: number;
}

/** How the lift was trained in each complete block, and how far its best moved from the block before. */
function liftBlocks(chart: ProgressChart, today: string): LiftBlock[] {
  const pts = chart.points;
  if (pts.length < 6) return [];
  const day = 86_400_000;
  const t0 = parseLocalDate(pts[0].date).getTime();
  const todayMs = parseLocalDate(today).getTime();
  const indexOf = (date: string) => Math.floor((parseLocalDate(date).getTime() - t0) / day / LIFT_PATTERN_BLOCK_DAYS);
  const groups = new Map<number, ProgressPoint[]>();
  for (const p of pts) {
    const i = indexOf(p.date);
    groups.set(i, [...(groups.get(i) ?? []), p]);
  }
  const loadBased = (chart.exercise?.metricTitle ?? 'Estimated max') === 'Estimated max';
  const blocks: LiftBlock[] = [];
  let prevBest: number | undefined;
  const last = Math.max(...groups.keys());
  for (let i = 0; i <= last; i++) {
    const g = groups.get(i);
    // A block still under way would undercount its sessions.
    if (t0 + (i + 1) * LIFT_PATTERN_BLOCK_DAYS * day > todayMs + day) break;
    if (!g?.length) continue;
    const best = Math.max(...g.map((p) => p.value));
    const dates = new Set(g.map((p) => p.date));
    const reps = (chart.exercise?.bestSets ?? [])
      .filter((b) => dates.has(b.date) && b.weightKg > 0 && !(b.durationSeconds ?? 0))
      .map((b) => b.reps)
      .sort((a, b) => a - b);
    if (prevBest !== undefined) {
      blocks.push({
        perWeek: g.length / (LIFT_PATTERN_BLOCK_DAYS / 7),
        ...(loadBased && reps.length ? { reps: reps[Math.floor(reps.length / 2)] } : {}),
        gain: best - prevBest,
      });
    }
    prevBest = best;
  }
  return blocks;
}

const frequencyGroup = (perWeek: number) => (perWeek < 1.5 ? 'once a week' : perWeek < 2.5 ? 'twice a week' : 'three or more times a week');
const repGroup = (reps: number) => (reps <= 6 ? '6 or fewer reps' : reps <= 12 ? '7 to 12 reps' : 'more than 12 reps');

export interface LiftPattern {
  kind: 'frequency' | 'reps';
  best: { label: string; gain: number };
  other: { label: string; gain: number };
  /** How the lift has been trained in the latest complete block. */
  current?: string;
}

/**
 * What the athlete's own history says moved this lift most: how often it was trained, or the reps of
 * its best sets, in the blocks where its best rose fastest. Stated only when both sides of the
 * comparison have enough blocks and the gap is real; otherwise undefined (never a guess).
 */
export function learnedLiftPattern(chart: ProgressChart, today: string = localDateString()): LiftPattern | undefined {
  const blocks = liftBlocks(chart, today);
  if (blocks.length < LIFT_PATTERN_MIN_BLOCKS * 2) return undefined;
  const latest = chart.points[chart.points.length - 1]?.value ?? 0;
  const minGap = Math.max(latest * 0.005, 0.25);
  const compare = (kind: LiftPattern['kind'], groupOf: (b: LiftBlock) => string | undefined): (LiftPattern & { gap: number }) | undefined => {
    const byGroup = new Map<string, number[]>();
    for (const b of blocks) {
      const g = groupOf(b);
      if (g) byGroup.set(g, [...(byGroup.get(g) ?? []), b.gain]);
    }
    const groups = [...byGroup.entries()]
      .filter(([, gains]) => gains.length >= LIFT_PATTERN_MIN_BLOCKS)
      .map(([label, gains]) => ({ label, gain: gains.reduce((a, b) => a + b, 0) / gains.length }))
      .sort((a, b) => b.gain - a.gain);
    if (groups.length < 2) return undefined;
    const best = groups[0];
    const other = groups[groups.length - 1];
    const gap = best.gain - other.gain;
    if (best.gain < minGap || gap < minGap) return undefined;
    const lastBlock = blocks[blocks.length - 1];
    return { kind, best, other, current: groupOf(lastBlock), gap };
  };
  const options = [compare('frequency', (b) => frequencyGroup(b.perWeek)), compare('reps', (b) => (b.reps ? repGroup(b.reps) : undefined))]
    .filter((o): o is LiftPattern & { gap: number } => Boolean(o))
    .sort((a, b) => b.gap - a.gap);
  if (!options.length) return undefined;
  const { gap: _gap, ...pattern } = options[0];
  void _gap;
  return pattern;
}

/**
 * The exercise trend in the athlete's terms: first what their own history says moves this lift most
 * (learnedLiftPattern), then how they are training it now against that, or the best so far. Without
 * enough history for a pattern, the pace of change and the best so far. The change and its start
 * date are the badge's, so they are not said again here.
 */
export function exerciseWindowSummary(chart: ProgressChart, points: ProgressPoint[]): string {
  const metricTitle = chart.exercise?.metricTitle ?? 'Estimated max';
  const what = metricTitle === 'Best set reps' ? 'Your best set' : `Your ${metricTitle.toLowerCase()}`;
  const last = points[points.length - 1];
  const best = chart.points.reduce((b, p) => (p.value > b.value ? p : b), chart.points[0] ?? last);
  const sameYear = best.date.slice(0, 4) === localDateString().slice(0, 4);
  const bestLine =
    best.value > last.value + 0.05
      ? `${metricTitle === 'Best set reps' ? 'Your best set is' : `Your best ${metricTitle.toLowerCase()} is`} ${chart.format(best.value)}, from ${formatShortDate(best.date, !sameYear)}.`
      : points.length >= 2 || chart.points.length >= 2
      ? 'This is your best yet.'
      : '';

  const pattern = learnedLiftPattern(chart);
  if (pattern && points.length >= 2) {
    const how = pattern.kind === 'frequency' ? `you trained it ${pattern.best.label}` : `your best sets were ${pattern.best.label}`;
    const otherHow = pattern.kind === 'frequency' ? `at ${pattern.other.label}` : `at ${pattern.other.label}`;
    const against =
      pattern.other.gain > 0.05
        ? `against ${chart.format(pattern.other.gain)} ${otherHow}`
        : `while it stayed flat or slipped ${otherHow}`;
    const line1 = `${what} rose fastest when ${how}: about ${chart.format(pattern.best.gain)} every 4 weeks, ${against}.`;
    const line2 =
      pattern.current === pattern.best.label
        ? `That is how you have trained it lately. ${bestLine}`.trim()
        : pattern.current
        ? `${pattern.kind === 'frequency' ? `Lately you have trained it ${pattern.current}.` : `Lately your best sets have been ${pattern.current}.`} ${bestLine}`.trim()
        : bestLine;
    return line2 ? `${line1}\n${line2}` : line1;
  }

  const first = points[0];
  const spanDays = points.length >= 2 ? (parseLocalDate(last.date).getTime() - parseLocalDate(first.date).getTime()) / 86_400_000 : 0;
  let line1: string;
  if (points.length === 1) {
    line1 = `One session in this period, on ${shortDate(last.date)}.`;
  } else if (spanDays >= LIFT_PATTERN_BLOCK_DAYS) {
    const per4Weeks = ((last.value - first.value) / spanDays) * LIFT_PATTERN_BLOCK_DAYS;
    const minMove = Math.max(last.value * 0.005, 0.25);
    line1 =
      Math.abs(per4Weeks) < minMove
        ? `${what} has stayed near ${chart.format(last.value)} across ${points.length} sessions, ${cadenceText(points)}.`
        : `${what} has ${per4Weeks > 0 ? 'risen' : 'fallen'} about ${chart.format(Math.abs(per4Weeks))} every 4 weeks across ${points.length} sessions, ${cadenceText(points)}.`;
  } else {
    line1 = `${points.length} sessions, ${cadenceText(points)}.`;
  }
  return bestLine ? `${line1}\n${bestLine}` : line1;
}

/** The KPI strip for an exercise in a window: its metric (keys the line), best set and last session. */
function exerciseWindowStats(chart: ProgressChart, points: ProgressPoint[], start: string, end: string): ChartStat[] {
  const ex = chart.exercise!;
  const split = (formatted: string) => {
    const { valueText, unitText } = splitFormattedValueUnit(formatted);
    return unitText ? { value: valueText, unit: unitText } : { value: valueText };
  };
  const setFigure = (label: string, st: ExerciseSessionBestSet | undefined): ChartStat => {
    if (!st) return { label, value: '—', note: '\u00a0' };
    if ((st.durationSeconds ?? 0) > 0) return { label, value: `${st.durationSeconds}`, unit: 's', note: st.weightKg > 0 ? ex.formatLoad(st.weightKg) : '\u00a0' };
    if (st.weightKg <= 0) return { label, value: `${st.reps}`, unit: st.reps === 1 ? 'rep' : 'reps', note: '\u00a0' };
    return { label, ...split(ex.formatLoad(st.weightKg)), note: `${st.reps} ${st.reps === 1 ? 'rep' : 'reps'}` };
  };
  const inWindow = ex.bestSets.filter((b) => b.date >= start && b.date <= end);
  const beats = (a: ExerciseSessionBestSet, b: ExerciseSessionBestSet) => {
    if ((a.durationSeconds ?? 0) > 0 || (b.durationSeconds ?? 0) > 0) return (a.durationSeconds ?? 0) > (b.durationSeconds ?? 0);
    const heavier = ex.isAssisted ? b.weightKg - a.weightKg : a.weightKg - b.weightKg;
    return heavier > 0.05 || (Math.abs(heavier) <= 0.05 && a.reps > b.reps);
  };
  const bestSet = inWindow.reduce<ExerciseSessionBestSet | undefined>((b, st) => (!b || beats(st, b) ? st : b), undefined);
  const latest = points[points.length - 1];
  return [
    latest
      ? { label: ex.metricTitle, ...split(chart.format(latest.value)), note: ex.includesBodyweight ? 'with bodyweight' : '\u00a0' }
      : { label: ex.metricTitle, value: '—', note: '\u00a0' },
    setFigure('Best set', bestSet),
    setFigure('Last', inWindow[inWindow.length - 1]),
  ];
}

/** Filters a ProgressChart to the chosen timeline + periodOffset, enriching KPI headline, delta pill, typical range, and window summary. */
export function filterChartByTimeline(
  chart: ProgressChart,
  timeline: ChartTimeline,
  today = localDateString(),
  periodOffset = 0,
): ProgressChart {
  const meta = getTimelineMeta(timeline);
  const allTime = !Number.isFinite(meta.days);
  const safeOffset = allTime ? 0 : Math.max(0, Math.floor(periodOffset));
  let start: string;
  let end: string;
  let priorStart = '';
  let priorEnd = '';
  if (allTime) {
    // From the first entry to today; nothing earlier to compare with.
    const dates = [...chart.points, ...(chart.secondary ?? [])].map((p) => p.date).sort();
    end = today;
    start = dates[0] && dates[0] < today ? dates[0] : today;
  } else {
    const endObj = parseLocalDate(today);
    endObj.setDate(endObj.getDate() - safeOffset * meta.days);
    end = localDateString(endObj);
    const startObj = parseLocalDate(end);
    startObj.setDate(startObj.getDate() - (meta.days - 1));
    start = localDateString(startObj);

    const priorEndObj = parseLocalDate(start);
    priorEndObj.setDate(priorEndObj.getDate() - 1);
    priorEnd = localDateString(priorEndObj);
    const priorStartObj = parseLocalDate(priorEnd);
    priorStartObj.setDate(priorStartObj.getDate() - (meta.days - 1));
    priorStart = localDateString(priorStartObj);
  }

  const points = chart.points.filter((p) => p.date >= start && p.date <= end);
  const priorPoints = allTime ? [] : chart.points.filter((p) => p.date >= priorStart && p.date <= priorEnd);
  const secondary = chart.secondary?.filter((p) => p.date >= start && p.date <= end);
  const visibleBridgeBands = chart.bridgeBands?.filter((b) => b.endDate >= start && b.startDate <= end);

  const { chartTone, supportsTypicalRange, isDailySeries, useWindowAverage, higherIsBetter, useInteger } = inferChartConfig(chart);
  const typicalRange = supportsTypicalRange ? computeTypicalRange(chart.points, end, useInteger) : undefined;

  const hasEarlierData = chart.points.some((p) => p.date < start);
  const windowRange: ChartWindowMeta = {
    start,
    end,
    label: formatWindowRangeLabel(start, end),
    isDailyCalendar: timeline === '1W' && isDailySeries,
    canStepBack: hasEarlierData,
    canStepForward: safeOffset > 0,
    periodOffset: safeOffset,
  };

  let headline: ChartHeadline | undefined;
  let delta: ChartDeltaBadge | undefined;
  if (points.length > 0) {
    const windowAvg = points.reduce((sum, p) => sum + p.value, 0) / points.length;
    const latestPoint = points[points.length - 1];
    const headlineVal = useWindowAverage ? windowAvg : latestPoint.value;
    const formatted = chart.format(useInteger ? Math.round(headlineVal) : Math.round(headlineVal * 10) / 10);
    const { valueText, unitText } = splitFormattedValueUnit(formatted);
    const eyebrow = useWindowAverage
      ? 'Average'
      : chart.id === 'bodyweight'
      ? '7-day average'
      : chart.exercise
      ? chart.exercise.metricTitle
      : chartTone === 'strength' && chart.id !== 'weekly-sets' && chart.id !== 'work-capacity'
      ? 'Estimated max'
      : 'Latest';
    headline = { eyebrow, formatted, valueText, unitText };

    // An average is compared with the period before; a reading with the start of what the chart
    // shows, so the badge always moves the way the line does.
    const earlier = chart.points.filter((p) => p.date < start);
    if (useWindowAverage && priorPoints.length > 0) {
      const priorVal = priorPoints.reduce((sum, p) => sum + p.value, 0) / priorPoints.length;
      delta = buildDeltaBadge(headlineVal, priorVal, chart, meta, true, higherIsBetter);
    } else if (!useWindowAverage && points.length >= 2) {
      delta = buildDeltaBadge(latestPoint.value, points[0].value, chart, meta, false, higherIsBetter, `since ${shortDate(points[0].date)}`, true);
    } else if (!useWindowAverage && earlier.length > 0) {
      const prev = earlier[earlier.length - 1];
      delta = buildDeltaBadge(latestPoint.value, prev.value, chart, meta, false, higherIsBetter, `since ${shortDate(prev.date)}`);
    }
  }

  const unchangedAtPresent =
    safeOffset === 0 &&
    points.length === chart.points.length &&
    (!chart.secondary || (secondary?.length ?? 0) === chart.secondary.length);

  if (chart.points.length === 0) {
    return {
      ...chart,
      chartTone,
      windowRange,
      typicalRange,
    };
  }

  let summary: string;
  if (unchangedAtPresent && !(supportsTypicalRange && typicalRange && timeline === '1W')) {
    summary = chart.summary;
  } else if (points.length === 0) {
    const before = chart.points.filter((p) => p.date < start);
    const lastBefore = before[before.length - 1];
    const noun = chart.exercise ? 'sessions' : 'entries';
    summary =
      (safeOffset === 0 ? `No ${noun} in ${meta.windowText}.` : `No ${noun} between ${shortDate(start)} and ${shortDate(end)}.`) +
      (lastBefore ? ` The last was on ${formatShortDate(lastBefore.date, true)}.` : '');
  } else if (chart.exercise) {
    summary = exerciseWindowSummary(chart, points);
  } else if (supportsTypicalRange && typicalRange && useWindowAverage) {
    const windowAvg = points.reduce((sum, p) => sum + p.value, 0) / points.length;
    const roundedAvg = useInteger ? Math.round(windowAvg) : Math.round(windowAvg * 10) / 10;
    const position =
      roundedAvg < typicalRange.low
        ? 'below'
        : roundedAvg > typicalRange.high
        ? 'above'
        : 'within';
    const rangeLowTxt = splitFormattedValueUnit(chart.format(typicalRange.low)).valueText;
    const rangeHighTxt = splitFormattedValueUnit(chart.format(typicalRange.high)).valueText;
    const period = allTime ? 'across your whole history' : `during this ${meta.days}-day period`;
    summary = `Your average ${chart.title.toLowerCase()} ${period} (${chart.format(roundedAvg)}) was ${position} its typical range (${rangeLowTxt}–${rangeHighTxt}).`;
  } else if (points.length === 1) {
    summary = `One entry in this period, on ${shortDate(points[0].date)}.`;
  } else {
    const first = points[0];
    const last = points[points.length - 1];
    summary =
      Math.abs(last.value - first.value) < 1e-9
        ? `Unchanged across ${points.length} entries.`
        : `${points.length} entries, ${cadenceText(points)}.`;
  }

  return {
    ...chart,
    chartTone,
    points,
    secondary,
    bridgeBands: visibleBridgeBands,
    summary,
    headline,
    delta,
    typicalRange,
    windowRange,
    ...(chart.exercise ? { stats: exerciseWindowStats(chart, points, start, end) } : {}),
  };
}

/** Rebases a time-ordered index series so the first point inside a window starts at 100. */
export function rebaseIndexSeries(points: ProgressPoint[]): ProgressPoint[] {
  if (points.length < 2) return [];
  const base = points[0].value;
  if (!Number.isFinite(base) || base <= 0) return [];
  return points.map((p) => ({
    date: p.date,
    value: round1((p.value / base) * 100),
  }));
}

export interface ProgressFormatters {
  weight: (kg: number) => string;
  /** Small changes such as weekly pace, e.g. "0.25 kg". Falls back to weight. */
  weightPrecise?: (kg: number) => string;
  length: (cm: number) => string;
}

const shortDate = (date: string) => formatShortDate(date);
const round1 = (v: number) => Math.round(v * 10) / 10;

/** "now X, up Y since 13/10 (4 measurements)" for any measured series. */
function changeSummary(label: string, points: ProgressPoint[], format: (v: number) => string, delta: (v: number) => string): string {
  if (points.length === 0) return '';
  const last = points[points.length - 1];
  if (points.length === 1) return `${label} starts at ${format(last.value)}, measured ${shortDate(last.date)}.`;
  const first = points[0];
  const diff = last.value - first.value;
  const direction = Math.abs(diff) < 1e-9 ? 'unchanged' : diff > 0 ? `up ${delta(diff)}` : `down ${delta(-diff)}`;
  return `${label} is ${format(last.value)}, ${direction} since ${shortDate(first.date)} across ${points.length} measurements.`;
}

const measured = (logs: BiometricLog[], pick: (l: BiometricLog) => number | undefined): ProgressPoint[] => {
  const byDate = new Map<string, number>();
  for (const l of logs) {
    const v = pick(l) ?? 0;
    if (v > 0 && l.date) byDate.set(l.date, v);
  }
  return [...byDate.entries()]
    .map(([date, value]) => ({ date, value }))
    .sort((a, b) => a.date.localeCompare(b.date));
};

/** Healthy weekly rate of weight change for each goal, as % of bodyweight (Helms et al.; Iraki et al., 2019). */
/** Weekly weight change each goal aims for, as % of bodyweight (the Weight chart and the composition card). */
export const GOAL_RATE: Record<GoalPhase, { min: number; max: number; label: string }> = {
  'Lean Bulk': { min: 0.25, max: 0.5, label: 'Build Muscle (gaining 0.25–0.5% a week)' },
  'Cut / Recomp': { min: -1, max: -0.5, label: 'Lose Fat (losing 0.5–1% a week)' },
  Maingain: { min: -0.25, max: 0.25, label: 'Stay Lean (within 0.25% a week)' },
};

export type BodyDirection = 'up' | 'down' | 'steady';

/** Which way each body measure should move for the goal; the first is the target. */
export const BODY_GOAL_WANTS: Record<GoalPhase, Record<'weight' | 'bodyFat' | 'leanMass' | 'waist', BodyDirection[]>> = {
  'Lean Bulk': { weight: ['up'], bodyFat: ['down', 'steady'], leanMass: ['up'], waist: ['down', 'steady'] },
  'Cut / Recomp': { weight: ['down'], bodyFat: ['down'], leanMass: ['up', 'steady'], waist: ['down'] },
  Maingain: { weight: ['steady'], bodyFat: ['down', 'steady'], leanMass: ['up', 'steady'], waist: ['down', 'steady'] },
};

/**
 * The badge's polarity for a body measure, from the goal: weight rising is progress on Build Muscle
 * and the wrong way on Lose Fat. Steady-wanted measures stay neutral, as do body fat and lean mass,
 * whose scale changes only count over 12+ weeks (`composition-change`).
 */
export function bodyHigherIsBetter(metric: 'weight' | 'waist', goalPhase: GoalPhase | undefined): boolean | 'neutral' {
  const wants = (BODY_GOAL_WANTS[goalPhase ?? 'Maingain'] ?? BODY_GOAL_WANTS.Maingain)[metric];
  if (wants.includes('up') && !wants.includes('down')) return true;
  if (wants.includes('down') && !wants.includes('up')) return wants.includes('steady') && metric === 'weight' ? 'neutral' : false;
  return 'neutral';
}

export interface WeightPace {
  /** The latest 7-day average. */
  averageKg: number;
  perWeekKg: number;
  /** Weekly change as a share of bodyweight. */
  perWeekPct: number;
  direction: 'gaining' | 'losing' | 'steady';
  /** Against the pace that suits the athlete's goal. */
  pace: 'on' | 'faster' | 'slower';
  /** Moving against the goal (gaining while losing fat, losing while building muscle). */
  wrongWay: boolean;
  goalLabel: string;
}

/**
 * Weekly weight pace from the 7-day average over the last 2–4 weeks, against the athlete's goal.
 * Null until there is a week of weigh-ins (a pace from less is water, food and timing).
 */
export function weightPace(biometrics: BiometricLog[], goalPhase: GoalPhase | undefined): WeightPace | null {
  const points = calculateEmaSeries(biometrics).map((e) => ({ date: e.date, value: e.ema }));
  if (points.length < 2) return null;
  const last = points[points.length - 1];
  if (daysBetweenLocalDates(points[0].date, last.date) < 7) return null;
  const ref = [...points].reverse().find((p) => daysBetweenLocalDates(p.date, last.date) >= 14) ?? points[0];
  const days = Math.max(1, daysBetweenLocalDates(ref.date, last.date));
  const perWeekKg = ((last.value - ref.value) / days) * 7;
  const perWeekPct = (perWeekKg / last.value) * 100;
  const goal = GOAL_RATE[goalPhase ?? 'Maingain'] ?? GOAL_RATE.Maingain;
  return {
    averageKg: last.value,
    perWeekKg,
    perWeekPct,
    direction: Math.abs(perWeekKg) < 0.05 ? 'steady' : perWeekKg > 0 ? 'gaining' : 'losing',
    // Faster means further the goal's way: above the range when gaining, below it when losing.
    pace:
      perWeekPct >= goal.min && perWeekPct <= goal.max
        ? 'on'
        : (goal.min >= 0 ? perWeekPct > goal.max : goal.max <= 0 ? perWeekPct < goal.min : Math.abs(perWeekPct) > goal.max)
        ? 'faster'
        : 'slower',
    wrongWay: Math.abs(perWeekKg) >= 0.05 && ((goal.min > 0 && perWeekKg < 0) || (goal.max < 0 && perWeekKg > 0)),
    goalLabel: goal.label,
  };
}

export function buildCompositionCharts(input: {
  biometrics: BiometricLog[];
  profile: UserProfile;
  fmt: ProgressFormatters;
  now?: Date;
}): ProgressChart[] {
  const { biometrics, profile, fmt } = input;
  const charts: ProgressChart[] = [];
  const pct = (v: number) => `${round1(v)}%`;
  const heightM = profile.measuredHeightCm ? profile.measuredHeightCm / 100 : 0;

  // 1. Weight: 7-day average with daily weigh-ins underneath.
  const ema = calculateEmaSeries(biometrics);
  const emaPoints = ema.map((e) => ({ date: e.date, value: e.ema }));
  let weightSummary = 'Log your weight each morning, after the toilet and before eating, to start this chart.';
  if (emaPoints.length === 1) {
    weightSummary = `Your first weigh-in is ${fmt.weight(emaPoints[0].value)}, on ${shortDate(emaPoints[0].date)}.`;
  } else if (emaPoints.length >= 2 && daysBetweenLocalDates(emaPoints[0].date, emaPoints[emaPoints.length - 1].date) < 7) {
    // A weekly pace from less than a week of weigh-ins is noise (water, food, timing).
    const last = emaPoints[emaPoints.length - 1];
    weightSummary = `Your 7-day average is ${fmt.weight(last.value)}, from ${emaPoints.length} weigh-ins over less than a week.`;
  } else if (emaPoints.length >= 2) {
    const pace = weightPace(biometrics, profile.goalPhase)!;
    // The figure is the card's headline; the summary says the pace and what it means for the goal.
    const direction =
      pace.direction === 'steady' ? 'No change' : `${pace.perWeekKg > 0 ? 'Up' : 'Down'} ${(fmt.weightPrecise ?? fmt.weight)(Math.abs(pace.perWeekKg))} a week`;
    weightSummary =
      `${direction}, ${round1(Math.abs(pace.perWeekPct))}% of your weight.\n` +
      (pace.pace === 'on' ? `That's on pace for ${pace.goalLabel}.` : pace.pace === 'faster' ? `That's faster than ${pace.goalLabel}.` : `That's slower than ${pace.goalLabel}.`);
  }
  charts.push({
    id: 'bodyweight',
    title: 'Weight',
    category: 'scale',
    points: emaPoints,
    secondary: ema.map((e) => ({ date: e.date, value: e.weight })),
    lastUpdated: emaPoints[emaPoints.length - 1]?.date,
    summary: weightSummary,
    format: fmt.weight,
    higherIsBetter: bodyHigherIsBetter('weight', profile.goalPhase),
  });

  // 2. Body fat percentage (BMI, visceral fat and skeletal muscle mass were sunset: BMI adds nothing to
  // weight for lifters, consumer scales estimate visceral fat poorly, and skeletal muscle repeats lean mass.)
  const bodyFat = measured(biometrics, (l) => l.bodyFatPct);
  charts.push({
    id: 'body-fat',
    title: 'Body fat',
    category: 'scale',
    points: bodyFat,
    lastUpdated: bodyFat[bodyFat.length - 1]?.date,
    summary:
      changeSummary('Body fat', bodyFat, pct, (d) => `${round1(d)} ${round1(d) === 1 ? 'point' : 'points'}`) ||
      'Log your body fat from a smart scale, calipers or a scan to start this chart. Use the same method each time.',
    format: pct,
  });

  // 4. Fat free mass (Lean mass)
  const lean = biometrics
    .filter((l) => (l.fatFreeMassKg ?? 0) > 0 || ((l.bodyFatPct ?? 0) > 0 && l.bodyweightKg > 0))
    .map((l) => ({
      date: l.date,
      value:
        (l.fatFreeMassKg ?? 0) > 0
          ? round1(l.fatFreeMassKg as number)
          : round1(l.bodyweightKg * (1 - (l.bodyFatPct as number) / 100)),
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
  charts.push({
    id: 'lean-mass',
    title: 'Lean mass',
    category: 'scale',
    points: lean,
    lastUpdated: lean[lean.length - 1]?.date,
    summary:
      changeSummary('Lean mass (everything but fat)', lean, fmt.weight, fmt.weight) ||
      "Log your weight and body fat on the same day, or step onto your scale, to see your lean mass: everything that isn't fat.",
    format: fmt.weight,
  });

  // Composition is charted as three numbers: weight, body fat % and lean mass. Other readings a
  // smart scale reports (muscle mass, water, bone, protein, BMR, metabolic age, FFMI, subcutaneous
  // fat) repeat these or are weak consumer-scale estimates, so they are stored but not charted.

  // Tape measure sites (in RENPHO order: neck, shoulder, chest, waist at the navel, hip, bicep left/right, thigh left/right, calf left/right)
  const neck = measured(biometrics, (l) => l.neckCm);
  charts.push({
    id: 'neck',
    title: 'Neck',
    category: 'tape',
    points: neck,
    lastUpdated: neck[neck.length - 1]?.date,
    summary:
      changeSummary('Your neck', neck, fmt.length, fmt.length) ||
      'Measure just below the larynx with your shoulders relaxed to track neck circumference over time.',
    format: fmt.length,
  });

  const shoulders = measured(biometrics, (l) => l.shouldersCm);
  charts.push({
    id: 'shoulders',
    title: 'Shoulder',
    category: 'tape',
    points: shoulders,
    lastUpdated: shoulders[shoulders.length - 1]?.date,
    summary:
      changeSummary('Your shoulders', shoulders, fmt.length, fmt.length) ||
      'Measure around the widest point of both deltoids, relaxed, to track shoulder width over time.',
    format: fmt.length,
  });

  const chest = measured(biometrics, (l) => l.chestCm);
  charts.push({
    id: 'chest',
    title: 'Chest',
    category: 'tape',
    points: chest,
    lastUpdated: chest[chest.length - 1]?.date,
    summary: changeSummary('Your chest', chest, fmt.length, fmt.length) || 'Measure around the fullest part of your chest, relaxed, to track upper-body growth.',
    format: fmt.length,
  });

  const waist = measured(biometrics, (l) => l.waistCm);
  charts.push({
    id: 'waist',
    title: 'Waist',
    category: 'tape',
    points: waist,
    lastUpdated: waist[waist.length - 1]?.date,
    summary:
      changeSummary('Your waist', waist, fmt.length, fmt.length) ||
      "Measure your waist at the narrowest part of your torso, relaxed, after breathing out. A shrinking waist with steady weight means you're losing fat and building muscle.",
    format: fmt.length,
  higherIsBetter: bodyHigherIsBetter('waist', profile.goalPhase),
  });

  const whtr = heightM > 0 ? waist.map((p) => ({ date: p.date, value: Math.round((p.value / (heightM * 100)) * 100) / 100 })) : [];
  const lastWhtr = whtr[whtr.length - 1]?.value;
  charts.push({
    id: 'waist-to-height',
    title: 'Waist-to-height',
    category: 'tape',
    points: whtr,
    lastUpdated: whtr[whtr.length - 1]?.date,
    summary: !heightM
      ? 'Add your height when you log measurements to see your waist-to-height ratio. Under 0.5 is the healthy range.'
      : whtr.length === 0
      ? 'Log your waist to see your waist-to-height ratio. Under 0.5 is the healthy range.'
      : `Your waist is ${lastWhtr} of your height. ${lastWhtr !== undefined && lastWhtr < 0.5 ? "That's in the healthy range (under 0.5)." : 'The healthy range is under 0.5.'}`,
    format: (v) => v.toFixed(2),
  });

  const hips = measured(biometrics, (l) => l.hipsCm);
  charts.push({
    id: 'hips',
    title: 'Hip',
    category: 'tape',
    points: hips,
    lastUpdated: hips[hips.length - 1]?.date,
    summary:
      changeSummary('Your hips', hips, fmt.length, fmt.length) ||
      'Measure around the fullest part of your hips and glutes with your feet together to track lower-body changes.',
    format: fmt.length,
  });

  const bicepLeft = measured(biometrics, (l) => l.bicepLeftCm);
  charts.push({
    id: 'bicep-left',
    title: 'Bicep left',
    category: 'tape',
    points: bicepLeft,
    lastUpdated: bicepLeft[bicepLeft.length - 1]?.date,
    summary:
      changeSummary('Your left bicep', bicepLeft, fmt.length, fmt.length) ||
      'Measure around the peak of your flexed left bicep to track left upper-arm growth and left-right symmetry.',
    format: fmt.length,
  });

  const bicepRight = measured(biometrics, (l) => l.bicepRightCm ?? l.armCm);
  charts.push({
    id: 'bicep-right',
    title: 'Bicep right',
    category: 'tape',
    points: bicepRight,
    lastUpdated: bicepRight[bicepRight.length - 1]?.date,
    summary:
      changeSummary('Your right bicep', bicepRight, fmt.length, fmt.length) ||
      'Measure around the peak of your flexed right bicep to track right upper-arm growth and left-right symmetry.',
    format: fmt.length,
  });

  const thighLeft = measured(biometrics, (l) => l.thighLeftCm);
  charts.push({
    id: 'thigh-left',
    title: 'Thigh left',
    category: 'tape',
    points: thighLeft,
    lastUpdated: thighLeft[thighLeft.length - 1]?.date,
    summary:
      changeSummary('Your left thigh', thighLeft, fmt.length, fmt.length) ||
      'Measure midway between your left hip crease and kneecap while standing to track left quad and hamstring growth.',
    format: fmt.length,
  });

  const thighRight = measured(biometrics, (l) => l.thighRightCm ?? l.thighCm);
  charts.push({
    id: 'thigh-right',
    title: 'Thigh right',
    category: 'tape',
    points: thighRight,
    lastUpdated: thighRight[thighRight.length - 1]?.date,
    summary:
      changeSummary('Your right thigh', thighRight, fmt.length, fmt.length) ||
      'Measure midway between your right hip crease and kneecap while standing to track right quad and hamstring growth.',
    format: fmt.length,
  });

  const calfLeft = measured(biometrics, (l) => l.calfLeftCm);
  charts.push({
    id: 'calf-left',
    title: 'Calf left',
    category: 'tape',
    points: calfLeft,
    lastUpdated: calfLeft[calfLeft.length - 1]?.date,
    summary:
      changeSummary('Your left calf', calfLeft, fmt.length, fmt.length) ||
      'Measure around the widest point of your left calf while standing.',
    format: fmt.length,
  });

  const calfRight = measured(biometrics, (l) => l.calfRightCm ?? l.calfCm);
  charts.push({
    id: 'calf-right',
    title: 'Calf right',
    category: 'tape',
    points: calfRight,
    lastUpdated: calfRight[calfRight.length - 1]?.date,
    summary:
      changeSummary('Your right calf', calfRight, fmt.length, fmt.length) ||
      'Measure around the widest point of your right calf while standing.',
    format: fmt.length,
  });

  return charts;
}

const PILLARS: { pillar: StrengthPillar; title: string }[] = [
  { pillar: 'Squat', title: 'Squat strength' },
  { pillar: 'Hinge', title: 'Hip hinge strength' },
  { pillar: 'Horizontal Push', title: 'Pressing strength' },
  { pillar: 'Vertical Push', title: 'Overhead pressing strength' },
  { pillar: 'Horizontal Pull', title: 'Rowing strength' },
  { pillar: 'Vertical Pull', title: 'Pulling strength' },
];

/** Monday of the week containing a date. */
function weekStart(date: string): string {
  const d = parseLocalDate(date);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return localDateString(d);
}

export function buildStrengthCharts(input: {
  workouts: WorkoutSession[];
  profile: UserProfile;
  bodyweightKg: number;
  biometrics?: BiometricLog[];
  fmt: ProgressFormatters;
}): ProgressChart[] {
  const { profile, bodyweightKg, biometrics, fmt } = input;
  const emaLookup = biometrics ? buildBodyweightEmaLookup(biometrics) : undefined;
  const done = input.workouts.filter((w) => w.completed).sort((a, b) => getWorkoutCompletedAt(a) - getWorkoutCompletedAt(b));
  const charts: ProgressChart[] = [];

  // Estimated max per movement pattern (best benchmark lift each session).
  for (const { pillar, title } of PILLARS) {
    const byDate = new Map<string, number>();
    let usedBodyweight = false;
    for (const w of done) {
      const sessionBw = emaLookup ? emaLookup(w.date, 0) : bodyweightKg;
      for (const ex of w.exercises) {
        if (ex.pillar !== pillar || !isPillarBenchmarkExercise(ex)) continue;
        const usesBw =
          ex.equipment === 'bodyweight' || ex.equipment === 'weighted_bodyweight' || Boolean(ex.isWeightedCalisthenic);
        if (usesBw && sessionBw <= 0) continue;
        // The same per-session estimated max every exercise trend uses.
        const e1rm = Math.round(bestSessionE1rmKg(ex, sessionBw) * 10) / 10;
        if (e1rm > (byDate.get(w.date) ?? 0)) {
          byDate.set(w.date, e1rm);
          if (usesBw) usedBodyweight = true;
        }
      }
    }
    const points = [...byDate.entries()].map(([date, value]) => ({ date, value })).sort((a, b) => a.date.localeCompare(b.date));
    if (points.length === 0) continue;
    const last = points[points.length - 1];
    const first = points[0];
    const change = first.value > 0 ? Math.round(((last.value - first.value) / first.value) * 1000) / 10 : 0;
    const maxLabel = usedBodyweight ? 'estimated max (bodyweight + added weight)' : 'estimated max';
    charts.push({
      id: `strength-${pillar}`,
      title,
      points,
      lastUpdated: last.date,
      summary:
        points.length === 1
          ? `Your ${maxLabel} is ${fmt.weight(last.value)}. This is your starting point.`
          : change === 0
          ? `Your ${maxLabel} is ${fmt.weight(last.value)}, unchanged since ${shortDate(first.date)} across ${points.length} sessions.`
          : `Your ${maxLabel} is ${fmt.weight(last.value)}, ${change > 0 ? 'up' : 'down'} ${Math.abs(change)}% since ${shortDate(first.date)} across ${points.length} sessions.`,
      format: fmt.weight,
    });
  }

  // Weekly hard sets: completed working sets within HARD_SET_MAX_RIR (3) reps of failure (Schoenfeld et al., 2017; matches countHardSets).
  const weekly = new Map<string, number>();
  for (const w of done) {
    const sets = w.exercises.reduce((n, ex) => n + ex.sets.filter((s) => isLoggedWorkingSet(s) && (s.actualRir ?? s.targetRir ?? 2) <= HARD_SET_MAX_RIR).length, 0);
    weekly.set(weekStart(w.date), (weekly.get(weekStart(w.date)) ?? 0) + sets);
  }
  const weeklyPoints = [...weekly.entries()].map(([date, value]) => ({ date, value })).sort((a, b) => a.date.localeCompare(b.date));
  const lastWeek = weeklyPoints[weeklyPoints.length - 1];
  charts.push({
    id: 'weekly-sets',
    title: 'Weekly hard sets',
    points: weeklyPoints,
    lastUpdated: lastWeek?.date,
    summary: !lastWeek
      ? 'Finish a workout to start tracking how many hard sets you do each week, the main driver of muscle growth.'
      : `${lastWeek.value} hard sets in the week of ${shortDate(lastWeek.date)}. Your plan raises this gradually, then eases off so you can recover.`,
    format: (v) => `${Math.round(v)}`,
  });

  // Work capacity: only sessions with measured heart rate.
  const restHr = profile.restingHrBaseline;
  const maxHr = profile.maxHr;
  const wci = done
    .filter((w) => w.hasMeasuredHeartRate && (w.avgHeartRate ?? 0) > 0 && (w.durationMinutes ?? 0) > 0)
    .map((w) => ({ date: w.date, value: Math.round(calculateWci(w, restHr, maxHr)) }))
    .filter((p) => Number.isFinite(p.value) && p.value > 0);
  if (wci.length > 0) {
    charts.push({
      id: 'work-capacity',
      title: 'Work capacity',
      points: wci,
      lastUpdated: wci[wci.length - 1].date,
      summary: changeSummary('Work done per heartbeat effort', wci, (v) => `${v}`, (d) => `${Math.round(d)}`),
      format: (v) => `${Math.round(v)}`,
    });
  }
  return charts;
}

/**
 * An exercise's Progress chart, from the same model the drill-in History tab, the coach and the
 * workout card read (`buildExerciseTrendModel`): estimated max for loaded and bodyweight lifts,
 * seconds for holds, best reps or added weight when body weight is unknown.
 */
export function buildExerciseProgressChart(input: {
  exercise: Pick<ExerciseDefinition, 'id' | 'name' | 'equipment' | 'isRdl' | 'isWeightedCalisthenic'> &
    Partial<Pick<ExerciseDefinition, 'pillar' | 'isTimed' | 'defaultDurationSeconds' | 'isAssisted' | 'isIsolation'>>;
  workouts: WorkoutSession[];
  bodyweightKg: number;
  biometrics?: BiometricLog[];
  exerciseCatalog?: ExerciseDefinition[];
  fmt: ProgressFormatters;
}): ProgressChart {
  const { exercise, workouts, bodyweightKg, biometrics, exerciseCatalog = [], fmt } = input;
  const done = workouts.filter((w) => w.completed).sort((a, b) => getWorkoutCompletedAt(a) - getWorkoutCompletedAt(b));
  const inspected = buildInspectExerciseSession({
    exerciseId: exercise.id,
    exerciseCatalog: exerciseCatalog.some((e) => e.id === exercise.id) ? exerciseCatalog : [...exerciseCatalog, exercise as ExerciseDefinition],
    workouts: done,
    fallbackName: exercise.name,
  });
  const session = inspected?.exercise ?? {
    id: `inspect-${exercise.id}`,
    exerciseId: exercise.id,
    name: exercise.name,
    pillar: exercise.pillar ?? 'Horizontal Push',
    equipment: exercise.equipment,
    minReps: 8,
    maxReps: 12,
    isRdl: exercise.isRdl,
    isWeightedCalisthenic: exercise.isWeightedCalisthenic,
    sets: [],
  };
  const model = buildExerciseTrendModel({
    exercise: session,
    workouts: done,
    bodyweightKg,
    biometrics,
    formatWeight: fmt.weightPrecise ?? fmt.weight,
  });
  const bridgeBands = buildExerciseBridgeBands(exercise.id, done, exerciseCatalog);
  const chart: ProgressChart = {
    id: exercise.id,
    title: model.title,
    points: model.points,
    ...(bridgeBands.length > 0 ? { bridgeBands } : {}),
    lastUpdated: model.points[model.points.length - 1]?.date,
    summary: '',
    format: model.format,
    higherIsBetter: true,
    exercise: {
      metricTitle: model.metricTitle,
      bestSets: model.bestSets,
      formatLoad: fmt.weightPrecise ?? fmt.weight,
      ...(model.isAssisted ? { isAssisted: true } : {}),
      ...(model.includesBodyweight ? { includesBodyweight: true } : {}),
    },
  };
  chart.summary =
    model.points.length === 0
      ? `No sessions of ${model.title.toLowerCase()} logged yet. Your ${model.metricTitle.toLowerCase()} appears here after your first one.`
      : exerciseWindowSummary(chart, model.points);
  return chart;
}

/** Average daily step count across logged days in the last `days` calendar days (or all logged if within window). */
export function averageRecentSteps(biometrics: BiometricLog[], days = 7, today: string = localDateString()): number | null {
  const cutoffMs = parseLocalDate(today).getTime() - (days - 1) * 24 * 60 * 60 * 1000;
  const recent = biometrics.filter((b) => (b.steps || 0) > 0 && parseLocalDate(b.date).getTime() >= cutoffMs && b.date <= today);
  if (!recent.length) return null;
  const total = recent.reduce((sum, b) => sum + b.steps, 0);
  return Math.round(total / recent.length);
}

/** Daily steps progression chart built strictly from recorded biometric step entries. */
export function buildStepsChart(biometrics: BiometricLog[], today: string = localDateString()): ProgressChart {
  const points = measured(biometrics, (l) => l.steps);
  const last = points[points.length - 1];
  const avg7 = averageRecentSteps(biometrics, 7, today);
  const formatSteps = (v: number) => `${Math.round(v).toLocaleString()} steps`;
  return {
    id: 'steps',
    title: 'Daily steps',
    points,
    lastUpdated: last?.date,
    summary:
      points.length === 0
        ? 'No step counts recorded yet. Connect Health Connect in Settings or sync your watch to see your daily steps.'
        : points.length === 1
        ? `${Math.round(last.value).toLocaleString()} steps recorded on ${shortDate(last.date)}.`
        : `${Math.round(last.value).toLocaleString()} steps on ${shortDate(last.date)}${avg7 !== null ? ` • 7-day average ${avg7.toLocaleString()} steps` : ''}.`,
    format: formatSteps,
  };
}

export interface WhoopSnapshot {
  recoveryScore?: number;
  recoveryDate?: string;
  dayStrain?: number;
  dayStrainDate?: string;
  workoutStrain?: number;
  workoutStrainDate?: string;
  hrvRmssd?: number;
  restingHr?: number;
  sleepHours?: number;
  sleepPerformance?: number;
  sleepEfficiency?: number;
  respiratoryRate?: number;
  spo2?: number;
  skinTemp?: number;
  latestDate?: string;
}

function workoutStrainPoints(biometrics: BiometricLog[], workouts: WorkoutSession[]): ProgressPoint[] {
  const byDate = new Map<string, number>();
  for (const l of biometrics) {
    if (typeof l.workoutStrain === 'number' && l.workoutStrain > 0 && l.date) {
      byDate.set(l.date, Math.max(byDate.get(l.date) ?? 0, round1(l.workoutStrain)));
    }
  }
  for (const w of workouts) {
    if (!w.completed || typeof w.whoopStrain !== 'number' || w.whoopStrain <= 0 || !w.date) continue;
    byDate.set(w.date, Math.max(byDate.get(w.date) ?? 0, round1(w.whoopStrain)));
  }
  return [...byDate.entries()]
    .map(([date, value]) => ({ date, value }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** Latest real Whoop measurements (shared by the Progress card and Whoop detail screen). */
export function buildWhoopSnapshot(biometrics: BiometricLog[], workouts: WorkoutSession[]): WhoopSnapshot {
  const recoveryPts = measured(biometrics, (l) => (typeof l.recoveryScore === 'number' && l.recoveryScore > 0 ? l.recoveryScore : undefined));
  const strainPts = measured(biometrics, (l) => (typeof l.strain === 'number' && l.strain > 0 ? round1(l.strain) : undefined));
  const wStrainPts = workoutStrainPoints(biometrics, workouts);
  const hrvPts = measured(biometrics, (l) => l.hrvRmssd);
  const rhrPts = measured(biometrics, (l) => l.restingHr);
  const sleepPts = measured(biometrics, (l) => (l.sleepHours > 0 ? round1(l.sleepHours) : undefined));
  const sleepPerfPts = measured(biometrics, (l) => (typeof l.sleepPerformance === 'number' && l.sleepPerformance > 0 ? l.sleepPerformance : undefined));
  const sleepEffPts = measured(biometrics, (l) => (typeof l.sleepEfficiency === 'number' && l.sleepEfficiency > 0 ? l.sleepEfficiency : undefined));
  const respPts = measured(biometrics, (l) => (typeof l.respiratoryRate === 'number' && l.respiratoryRate > 0 ? round1(l.respiratoryRate) : undefined));
  const spo2Pts = measured(biometrics, (l) => (typeof l.spo2 === 'number' && l.spo2 > 0 ? round1(l.spo2) : undefined));
  const skinPts = measured(biometrics, (l) => (typeof l.skinTemp === 'number' && l.skinTemp > 0 ? round1(l.skinTemp) : undefined));

  const lastOf = (pts: ProgressPoint[]) => (pts.length > 0 ? pts[pts.length - 1] : undefined);
  const rec = lastOf(recoveryPts);
  const day = lastOf(strainPts);
  const work = lastOf(wStrainPts);
  const allDates = [rec?.date, day?.date, work?.date, lastOf(hrvPts)?.date, lastOf(rhrPts)?.date, lastOf(sleepPts)?.date].filter(
    (d): d is string => Boolean(d)
  );
  allDates.sort();

  return {
    recoveryScore: rec !== undefined ? Math.round(rec.value) : undefined,
    recoveryDate: rec?.date,
    dayStrain: day?.value,
    dayStrainDate: day?.date,
    workoutStrain: work?.value,
    workoutStrainDate: work?.date,
    hrvRmssd: lastOf(hrvPts)?.value !== undefined ? Math.round(lastOf(hrvPts)!.value) : undefined,
    restingHr: lastOf(rhrPts)?.value !== undefined ? Math.round(lastOf(rhrPts)!.value) : undefined,
    sleepHours: lastOf(sleepPts)?.value,
    sleepPerformance: lastOf(sleepPerfPts)?.value !== undefined ? Math.round(lastOf(sleepPerfPts)!.value) : undefined,
    sleepEfficiency: lastOf(sleepEffPts)?.value !== undefined ? Math.round(lastOf(sleepEffPts)!.value) : undefined,
    respiratoryRate: lastOf(respPts)?.value,
    spo2: lastOf(spo2Pts)?.value,
    skinTemp: lastOf(skinPts)?.value,
    latestDate: allDates.length > 0 ? allDates[allDates.length - 1] : undefined,
  };
}

/** Optional Whoop metric trend charts built strictly from synced Whoop biometrics and workouts. */
export function buildWhoopCharts(input: { biometrics: BiometricLog[]; workouts: WorkoutSession[] }): ProgressChart[] {
  const { biometrics, workouts } = input;
  const pct = (v: number) => `${Math.round(v)}%`;
  const strainFmt = (v: number) => `${round1(v)}`;
  const hrvFmt = (v: number) => `${Math.round(v)} ms`;
  const rhrFmt = (v: number) => `${Math.round(v)} bpm`;
  const sleepFmt = (v: number) => `${round1(v)} h`;

  const recovery = measured(biometrics, (l) => (typeof l.recoveryScore === 'number' && l.recoveryScore > 0 ? Math.round(l.recoveryScore) : undefined));
  const dayStrain = measured(biometrics, (l) => (typeof l.strain === 'number' && l.strain > 0 ? round1(l.strain) : undefined));
  const workStrain = workoutStrainPoints(biometrics, workouts);
  const hrv = measured(biometrics, (l) => (l.hrvRmssd > 0 ? Math.round(l.hrvRmssd) : undefined));
  const rhr = measured(biometrics, (l) => (l.restingHr > 0 ? Math.round(l.restingHr) : undefined));
  const sleep = measured(biometrics, (l) => (l.sleepHours > 0 ? round1(l.sleepHours) : undefined));

  return [
    {
      id: 'whoop-recovery',
      title: 'Whoop recovery',
      points: recovery,
      lastUpdated: recovery[recovery.length - 1]?.date,
      summary:
        changeSummary('Recovery score', recovery, pct, (d) => `${Math.round(d)} ${Math.round(d) === 1 ? 'point' : 'points'}`) ||
        'Sync your Whoop to track overnight recovery percentage over time.',
      format: pct,
    },
    {
      id: 'whoop-strain',
      title: 'Whoop day strain',
      points: dayStrain,
      lastUpdated: dayStrain[dayStrain.length - 1]?.date,
      summary:
        changeSummary('Day strain', dayStrain, strainFmt, strainFmt) ||
        'Sync your Whoop to track daily cardiovascular strain (0–21) over time.',
      format: strainFmt,
    },
    {
      id: 'whoop-workout-strain',
      title: 'Whoop workout strain',
      points: workStrain,
      lastUpdated: workStrain[workStrain.length - 1]?.date,
      summary:
        changeSummary('Workout strain', workStrain, strainFmt, strainFmt) ||
        'Finish a training session with Whoop connected to track session strain over time.',
      format: strainFmt,
    },
    {
      id: 'whoop-hrv',
      title: 'Whoop HRV',
      points: hrv,
      lastUpdated: hrv[hrv.length - 1]?.date,
      summary:
        changeSummary('HRV (RMSSD)', hrv, hrvFmt, hrvFmt) ||
        'Sync your Whoop to track overnight heart rate variability over time.',
      format: hrvFmt,
    },
    {
      id: 'whoop-rhr',
      title: 'Whoop resting HR',
      points: rhr,
      lastUpdated: rhr[rhr.length - 1]?.date,
      summary:
        changeSummary('Resting heart rate', rhr, rhrFmt, rhrFmt) ||
        'Sync your Whoop to track resting heart rate over time.',
      format: rhrFmt,
    },
    {
      id: 'whoop-sleep',
      title: 'Whoop sleep',
      points: sleep,
      lastUpdated: sleep[sleep.length - 1]?.date,
      summary:
        changeSummary('Sleep duration', sleep, sleepFmt, sleepFmt) ||
        'Sync your Whoop to track nightly sleep duration over time.',
      format: sleepFmt,
    },
  ];
}
