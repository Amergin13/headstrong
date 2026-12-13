/**
 * Body composition time-series and AI insight builder for the optional
 * `composition` Progress widget.
 *
 * Formulas match `buildCompositionCharts` and `buildBodyCompositionKnowledgeGraph`:
 * - Weight: logged scale weight (kg stored internally, formatted in the athlete's display unit)
 * - Body fat %: measured `bodyFatPct`
 * - Lean body mass (fat-free mass): measured `fatFreeMassKg`, or `weight * (1 - bodyFatPct / 100)`
 *
 * Zero fabricated points: unlogged series stay empty/undefined and are shown honestly.
 *
 * The insight leads with the answer: line 2 reads the waist and the lifts itself and says what the
 * change means. It never asks the athlete to go and check something.
 */
import { round1 } from '../utils/units';
import { runReadAloudQaGate } from '../engine/contentStrategy';
import { BiometricLog, GoalPhase, WorkoutSession } from '../engine/types';
import { GOAL_AIM, GOAL_DISPLAY_NAME } from '../utils/goalNames';
import { listAnd, stripThousandsCommas } from '../utils/typography';
import { daysBetweenLocalDates, formatShortDate, localDateString } from '../utils/date';
import { calculateEmaSeries } from '../engine/ema';
import { BIA_MIN_CHANGE, BIA_MIN_SPAN_DAYS } from '../engine/knowledgeGraph';
import { markPromptRejected, mismatchedWeightUnit, spelledNumberNotInFacts, wasPromptRejected } from './factChecks';
import { promptOnDeviceModel } from './onDeviceModel';
import type { BodyDirection } from './progressSeries';
import type { GoalExpectationProfile } from './athleteGoals';
import { BODY_GOAL_WANTS, ChartTimeline, timelineCutoffDate, timelineWindowLabel, weightPace } from './progressSeries';
import { strengthIndexSeries } from './strengthTrend';
import {
  buildSummaryVoiceGuidelines,
  checkSummaryVoiceGuidelines,
  summaryClaimProblem,
  normalizeSummaryVoice,
} from './coachPersonalization';
import { coalesceAiGeneration, readCachedAiText, writeCachedAiText } from './aiGenerationCache';


export interface CompositionPoint {
  date: string; // YYYY-MM-DD
  weightKg?: number;
  bodyFatPct?: number;
  leanMassKg?: number;
}

export interface CompositionMetricStat {
  latest?: number;
  first?: number;
  delta?: number;
  count: number;
}

/**
 * Which readings the athlete has in the window, which decides the rows and the summary:
 * - scale: weight with body fat % and lean mass from a smart scale (the most complete picture);
 * - weight_waist: weight and a tape waist, the waist standing in for fat (what most athletes have);
 * - weight_only: the scale weight alone;
 * - none: nothing to compare yet.
 */
export type CompositionCase = 'scale' | 'weight_waist' | 'weight_only' | 'none';

export type CompositionRowId = 'weight' | 'bodyFat' | 'leanMass' | 'waist';

/** One metric on the card: its smoothed line in the window, the latest figure and the change. */
export interface CompositionRow {
  id: CompositionRowId;
  label: 'Weight' | 'Body fat' | 'Lean mass' | 'Waist';
  unit: 'kg' | '%' | 'cm';
  points: { date: string; value: number }[];
  latest?: number;
  change?: number;
  direction: Direction;
  /** Moving clearly the way the goal wants, so its line is drawn in the accent. */
  onGoal: boolean;
}

export interface CompositionOverviewModel {
  timeline: ChartTimeline;
  allPoints: CompositionPoint[];
  points: CompositionPoint[];
  hasAllTimeData: boolean;
  weight: CompositionMetricStat;
  bodyFat: CompositionMetricStat;
  leanMass: CompositionMetricStat;
  /** Weight, then body fat and lean mass when a scale reports them, then waist when measured. */
  rows: CompositionRow[];
  dataCase: CompositionCase;
  /** Where the rows' changes start ("since Oct 22"). */
  since?: string;
  summary: CompositionInsightSummary;
}

export interface CompositionInsightSummary {
  facts: string[];
  fallback: string;
  sparse: boolean;
  systemPrompt: string;
}

export const COMPOSITION_SYSTEM_PROMPT =
  'You write a concise 2-line body composition insight for a strength training app card showing Weight, Body fat %, and Lean body mass over time. ' +
  'The card already shows each figure and its change, so never repeat them. Use only the facts given. ' +
  'Line 1: what the change is made of — muscle or fat — using lean mass and body fat when the facts give a real change, else the weight pace with the waist standing in for fat. ' +
  'Line 2: the answer — what that means for the athlete’s goal, using the waist and lift trends when listed. ' +
  'When the facts say the scale readings are within their error, say they show no real change yet. ' +
  'Never ask the athlete to check, compare, watch, monitor or read anything; you have already looked. ' +
  'Plain, grounded, non-judgmental coach voice—no headings, bullets, clichés, AI self-references, or ungiven numbers. Under 240 characters total. ' +
  buildSummaryVoiceGuidelines('composition_insight');

function extractPoint(log: BiometricLog): CompositionPoint | null {
  const weightKg = log.bodyweightKg > 0 ? round1(log.bodyweightKg) : undefined;
  const bodyFatPct =
    log.bodyFatPct && log.bodyFatPct > 0 && log.bodyFatPct < 70
      ? round1(log.bodyFatPct)
      : undefined;
  const leanMassKg =
    log.fatFreeMassKg && log.fatFreeMassKg > 0
      ? round1(log.fatFreeMassKg)
      : weightKg !== undefined && bodyFatPct !== undefined
      ? round1(weightKg * (1 - bodyFatPct / 100))
      : undefined;

  if (weightKg === undefined && bodyFatPct === undefined && leanMassKg === undefined) {
    return null;
  }
  return { date: log.date, weightKg, bodyFatPct, leanMassKg };
}

function summarizeMetric(
  points: CompositionPoint[],
  pick: (p: CompositionPoint) => number | undefined
): CompositionMetricStat {
  const values = points.map(pick).filter((v): v is number => v !== undefined);
  if (values.length === 0) return { count: 0 };
  const first = values[0];
  const latest = values[values.length - 1];
  const delta = values.length >= 2 ? round1(latest - first) : undefined;
  return { first, latest, delta, count: values.length };
}

function signedPrecise(delta: number, formatWeight: (kg: number) => string): string {
  const abs = formatWeight(Math.abs(delta));
  if (Math.abs(delta) < 0.05) return `no change (${abs})`;
  return `${delta > 0 ? '+' : '-'}${abs}`;
}

function signedPctPoints(delta: number): string {
  const abs = `${round1(Math.abs(delta))}%`;
  if (Math.abs(delta) < 0.05) return '0%';
  return `${delta > 0 ? '+' : '-'}${abs}`;
}

/** Smaller tape changes than this (the waist or any other site) are within tape-measure error. */
export const WAIST_CHANGE_CM = 1;
/** Smaller changes in the 7-day average weight than this are day-to-day water and food, not a trend. */
export const WEIGHT_STEADY_KG = 0.5;
/** Body fat and lean mass are averaged over this many days, as weight is, so one odd scale reading doesn't steer the line. */
export const COMPOSITION_SMOOTHING_DAYS = 7;


/** Each reading averaged with the readings in the days before it (a trailing mean). */
function trailingMean(points: { date: string; value: number }[], days = COMPOSITION_SMOOTHING_DAYS) {
  return points.map((p, i) => {
    const near = points.slice(0, i + 1).filter((q) => daysBetweenLocalDates(q.date, p.date) < days);
    return { date: p.date, value: round1(near.reduce((t, q) => t + q.value, 0) / near.length) };
  });
}
/** The strength index must move this far, across at least this many trained weeks, to count as a trend. */
const LIFT_CHANGE_RATIO = 0.02;
const LIFT_TREND_MIN_WEEKS = 3;

export type { BodyDirection as Direction } from './progressSeries';
type Direction = BodyDirection;
const direction = (change: number, threshold: number): Direction =>
  change >= threshold ? 'up' : change <= -threshold ? 'down' : 'steady';

/** Waist change across the window, from two or more days with a tape measurement. */
function waistTrend(biometrics: BiometricLog[], cutoff: string) {
  const logs = biometrics
    .filter((b) => b.date >= cutoff && (b.waistCm ?? 0) > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
  if (logs.length < 2 || logs[0].date === logs[logs.length - 1].date) return undefined;
  const first = logs[0].waistCm!;
  const latest = logs[logs.length - 1].waistCm!;
  const change = round1(latest - first);
  return { first, latest, change, direction: direction(change, WAIST_CHANGE_CM) };
}

/** Which way the athlete's strength went across the window. */
function strengthDirection(
  workouts: WorkoutSession[],
  cutoff: string,
  bodyweightKg: number,
  biometrics: BiometricLog[]
): Direction | undefined {
  const series = strengthIndexSeries(
    workouts.filter((w) => w.completed && w.date >= cutoff),
    bodyweightKg,
    biometrics
  );
  if (series.length < LIFT_TREND_MIN_WEEKS) return undefined;
  return direction(series[series.length - 1].value / series[0].value - 1, LIFT_CHANGE_RATIO);
}

/**
 * The Body card's two lines for Build Muscle and Get Lean (user's table, H1-19), or undefined for the other cases
 * (Stay Lean, losing weight on Build Muscle), which keep the general lines.
 */
export function bodyGoalLines(input: {
  goalPhase: GoalPhase;
  pace: 'on' | 'faster' | 'slower';
  perWeekKg: number;
  /** The Goal's realistic change (describeGoalExpectation 'short'). */
  expectation?: string;
  waist?: { latest: number; change: number; direction: Direction };
  weightUp: boolean;
  formatPreciseWeight: (kg: number) => string;
  formatLength: (cm: number) => string;
}): [string, string] | undefined {
  const { goalPhase, pace, perWeekKg, expectation, waist, weightUp, formatPreciseWeight, formatLength } = input;
  const kg = formatPreciseWeight(Math.abs(round1(perWeekKg)));
  const withExpectation = (line: string) => (expectation ? `${line} ${expectation}` : line);
  if (goalPhase === 'Lean Bulk' && perWeekKg > 0) {
    const line1 =
      pace === 'on'
        ? withExpectation(`You're gaining about ${kg} a week—right on pace for building muscle.`)
        : pace === 'faster'
        ? `Weight is up ${kg} a week—a bit fast for lean muscle gain. Easing daily intake slightly keeps extra fat gain in check.`
        : `Weight is up ${kg} a week—a bit slow for building muscle. A small bump in daily food will support growth.`;
    const line2 = !waist
      ? pace === 'faster'
        ? 'Check your waist alongside weight to see if pace is adding midsection size.'
        : 'Log your waist every couple of weeks to confirm gains stay lean.'
      : waist.direction === 'steady' && weightUp
      ? `Waist is steady at ${formatLength(waist.latest)}—a strong sign your weight gain is mostly muscle.`
      : waist.direction === 'down'
      ? `Waist is down ${formatLength(Math.abs(waist.change))}—your gain is muscle with fat coming off.`
      : waist.direction === 'up'
      ? `Waist is up ${formatLength(Math.abs(waist.change))}—some of the gain is fat${pace === 'faster' ? ', so easing intake helps' : ', which is normal when building muscle'}.`
      : `Waist is steady at ${formatLength(waist.latest)}.`;
    return [line1, line2];
  }
  if (goalPhase === 'Cut / Recomp' && perWeekKg < 0) {
    const line1 =
      pace === 'on'
        ? withExpectation(`You're losing about ${kg} a week—right on pace to drop fat while keeping muscle.`)
        : pace === 'faster'
        ? `Weight is down ${kg} a week—a bit fast to keep all your muscle. Eating slightly more protects your lifts.`
        : `Weight is down ${kg} a week—a bit slow for getting lean. A small cut in daily food will speed it up.`;
    const line2 = !waist
      ? 'Log your waist every couple of weeks to confirm the loss is fat.'
      : waist.direction === 'down'
      ? `Waist is down ${formatLength(Math.abs(waist.change))}—confirming fat loss even when scale weight fluctuates.`
      : waist.direction === 'steady'
      ? `Waist is steady at ${formatLength(waist.latest)}, so some of the loss may be water rather than fat.`
      : `Waist is up ${formatLength(Math.abs(waist.change))}, which is usually bloating or the tape in a different place.`;
    return [line1, line2];
  }
  return undefined;
}

export function buildCompositionOverview(input: {
  biometrics: BiometricLog[];
  goalPhase: GoalPhase;
  timeline: ChartTimeline;
  formatWeight: (kg: number) => string;
  formatPreciseWeight?: (kg: number) => string;
  formatLength?: (cm: number) => string;
  /** Completed workouts; without them the insight says nothing about the lifts. */
  workouts?: WorkoutSession[];
  today?: string;
  /** What is realistic for the goal (the knowledge graph's `goalExpectation`). */
  expectation?: Pick<GoalExpectationProfile, 'short' | 'facts'>;
}): CompositionOverviewModel {
  const {
    biometrics,
    goalPhase,
    timeline,
    formatWeight,
    formatPreciseWeight = formatWeight,
    formatLength = (cm: number) => `${round1(cm)} cm`,
    workouts = [],
    today = localDateString(),
  } = input;

  // Merge chronological entries by local date (latest sample on a given date wins per field).
  const byDate = new Map<string, CompositionPoint>();
  const sorted = [...biometrics].sort((a, b) => a.date.localeCompare(b.date));
  for (const b of sorted) {
    const pt = extractPoint(b);
    if (!pt) continue;
    const prev = byDate.get(pt.date);
    byDate.set(pt.date, {
      date: pt.date,
      weightKg: pt.weightKg ?? prev?.weightKg,
      bodyFatPct: pt.bodyFatPct ?? prev?.bodyFatPct,
      leanMassKg: pt.leanMassKg ?? prev?.leanMassKg,
    });
  }

  const allPoints = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  const cutoff = timelineCutoffDate(timeline, today);
  const points = allPoints.filter((p) => p.date >= cutoff);

  // Every row is smoothed the same way before it is compared: weight is the 7-day average the Weight
  // chart shows; body fat and lean mass a 7-day mean of the scale's readings; waist is the tape as read.
  const seriesOf = (pick: (p: CompositionPoint) => number | undefined) =>
    allPoints.flatMap((p) => {
      const v = pick(p);
      return v === undefined ? [] : [{ date: p.date, value: v }];
    });
  const inWindow = (pts: { date: string; value: number }[]) => pts.filter((p) => p.date >= cutoff);
  const weightLine = inWindow(calculateEmaSeries(biometrics).map((e) => ({ date: e.date, value: round1(e.ema) })));
  const bodyFatLine = inWindow(trailingMean(seriesOf((p) => p.bodyFatPct)));
  const leanLine = inWindow(trailingMean(seriesOf((p) => p.leanMassKg)));
  const waistByDate = new Map<string, number>();
  for (const b of [...biometrics].sort((a, b) => a.date.localeCompare(b.date))) {
    if ((b.waistCm ?? 0) > 0) waistByDate.set(b.date, round1(b.waistCm!));
  }
  const waistLine = inWindow([...waistByDate.entries()].map(([date, value]) => ({ date, value })));

  const statOf = (pts: { date: string; value: number }[]): CompositionMetricStat =>
    summarizeMetric(pts.map((p) => ({ date: p.date, weightKg: p.value })), (p) => p.weightKg);
  const weight = statOf(weightLine);
  const bodyFat = statOf(bodyFatLine);
  const leanMass = statOf(leanLine);

  // Scale body fat and lean mass only count as a change over 12+ weeks and beyond ±2 (BIA_MIN_*).
  const scaleSpanDays =
    leanLine.length >= 2 ? daysBetweenLocalDates(leanLine[0].date, leanLine[leanLine.length - 1].date) : 0;
  const scaleEstablished = scaleSpanDays >= BIA_MIN_SPAN_DAYS;
  const rowOf = (
    id: CompositionRowId,
    label: CompositionRow['label'],
    unit: CompositionRow['unit'],
    pts: { date: string; value: number }[],
    threshold: number
  ): CompositionRow => {
    const stat = statOf(pts);
    const scaleRow = id === 'bodyFat' || id === 'leanMass';
    const dir: Direction =
      stat.delta === undefined || (scaleRow && !scaleEstablished) ? 'steady' : direction(stat.delta, threshold);
    const wants = BODY_GOAL_WANTS[goalPhase] ?? BODY_GOAL_WANTS.Maingain;
    return {
      id,
      label,
      unit,
      points: pts,
      latest: stat.latest,
      change: stat.delta,
      direction: dir,
      onGoal: pts.length >= 2 && (dir === 'steady' ? wants[id][0] === 'steady' : wants[id].includes(dir)),
    };
  };
  const rows: CompositionRow[] = [
    rowOf('weight', 'Weight', 'kg', weightLine, WEIGHT_STEADY_KG),
    ...(bodyFatLine.length > 0 ? [rowOf('bodyFat', 'Body fat', '%', bodyFatLine, BIA_MIN_CHANGE)] : []),
    ...(leanLine.length > 0 ? [rowOf('leanMass', 'Lean mass', 'kg', leanLine, BIA_MIN_CHANGE)] : []),
    ...(waistLine.length > 0 ? [rowOf('waist', 'Waist', 'cm', waistLine, WAIST_CHANGE_CM)] : []),
  ].filter((r) => r.id !== 'weight' || weightLine.length > 0);
  const dataCase: CompositionCase =
    weightLine.length < 2 && leanLine.length < 2 && waistLine.length < 2
      ? 'none'
      : bodyFatLine.length >= 2 && leanLine.length >= 2
      ? 'scale'
      : waistLine.length >= 2
      ? 'weight_waist'
      : 'weight_only';
  const since = rows.map((r) => r.points[0]?.date).filter(Boolean).sort()[0];

  const goalLabel = GOAL_DISPLAY_NAME[goalPhase] ?? 'Build Muscle';
  const goalAim = GOAL_AIM[goalPhase] ?? 'building muscle';
  const windowLabel = timelineWindowLabel(timeline);

  const facts: string[] = [
    `Goal: ${goalLabel}.`,
    `Window: ${windowLabel} (${points.length} ${points.length === 1 ? 'check-in' : 'check-ins'}).`,
  ];

  if (weight.latest !== undefined) {
    if (weight.first !== undefined && weight.delta !== undefined) {
      facts.push(
        `Weight: ${formatPreciseWeight(weight.first)} to ${formatPreciseWeight(weight.latest)} (${signedPrecise(weight.delta, formatPreciseWeight)}).`
      );
    } else {
      facts.push(`Weight: ${formatPreciseWeight(weight.latest)}.`);
    }
  }
  if (leanMass.latest !== undefined) {
    if (leanMass.first !== undefined && leanMass.delta !== undefined) {
      facts.push(
        `Lean body mass: ${formatPreciseWeight(leanMass.first)} to ${formatPreciseWeight(leanMass.latest)} (${signedPrecise(leanMass.delta, formatPreciseWeight)}).`
      );
    } else {
      facts.push(`Lean body mass: ${formatPreciseWeight(leanMass.latest)}.`);
    }
  }
  if (bodyFat.latest !== undefined) {
    if (bodyFat.first !== undefined && bodyFat.delta !== undefined) {
      facts.push(
        `Body fat: ${round1(bodyFat.first)}% to ${round1(bodyFat.latest)}% (${signedPctPoints(bodyFat.delta)}, ${round1(Math.abs(bodyFat.delta))} points).`
      );
    } else {
      facts.push(`Body fat: ${round1(bodyFat.latest)}%.`);
    }
  }

  const waist = waistTrend(biometrics, cutoff);
  const lifts = strengthDirection(workouts, cutoff, weight.latest ?? 0, biometrics);
  const waistChange = waist ? formatLength(Math.abs(waist.change)) : '';
  const liftPhrase = !lifts
    ? ''
    : lifts === 'up'
    ? 'your lifts are going up'
    : lifts === 'down'
    ? 'your lifts are slipping'
    : 'your lifts are the same';
  if (waist) {
    facts.push(
      `Waist: ${formatLength(waist.first)} to ${formatLength(waist.latest)}; ${
        waist.direction === 'steady' ? 'holding' : `${waist.direction} ${waistChange}`
      }.`
    );
  }
  if (liftPhrase) facts.push(`Lifts over the same window: ${liftPhrase}.`);

  const waistDown = waist?.direction === 'down';
  const waistUp = waist?.direction === 'up';
  const liftsUp = lifts === 'up';
  const liftsDown = lifts === 'down';

  let fallback: string;
  let sparse = false;

  // Weekly pace: the one current pace (weightPace, last 2–4 weeks of the 7-day average), the same
  // figure the goal check and the Program page use.
  const currentPace = weightPace(biometrics, goalPhase);
  const perWeekKg = currentPace?.perWeekKg;
  const pace = currentPace?.pace;
  const weightDir = rows.find((r) => r.id === 'weight')?.direction ?? 'steady';
  const weightMove =
    weightDir === 'steady' || perWeekKg === undefined || currentPace?.direction === 'steady' || (currentPace?.direction === 'gaining') !== (weightDir === 'up')
      ? weightDir === 'up'
        ? 'Your weight is up'
        : weightDir === 'down'
        ? 'Your weight is down'
        : 'Your weight is staying the same'
      : `You're ${currentPace?.direction === 'losing' ? 'losing' : 'gaining'} about ${formatPreciseWeight(Math.abs(perWeekKg))} a week`;
  const paceText =
    pace === 'on'
      ? `, on pace for ${goalAim}`
      : pace === 'faster'
      ? `, faster than suits ${goalAim}`
      : currentPace?.wrongWay
      ? `, the wrong way for ${goalAim}`
      : pace === 'slower' && !(goalPhase === 'Maingain' && weightDir === 'steady')
      ? `, slower than suits ${goalAim}`
      : '';
  if (perWeekKg !== undefined) facts.push(`Weight pace: ${weightMove.replace("You're", 'the athlete is')}${paceText}.`);
  facts.push(
    dataCase === 'scale'
      ? scaleEstablished
        ? 'Scale body fat and lean mass span 12 weeks or more, so changes beyond 2 kg or 2 points are real.'
        : 'Scale body fat and lean mass span under 12 weeks, so they are within the scale’s error and show no real change yet.'
      : dataCase === 'weight_waist'
      ? 'No scale body fat: the waist stands in for fat.'
      : 'Only weight is logged: it cannot tell muscle from fat.'
  );
  const lastBefore = allPoints.filter((p) => p.date < cutoff).pop();
  const lead = `${weightMove}${paceText}`;

  /** What a waist move means next to the weight, when there is no trustworthy scale fat reading. */
  const waistMeaning = (): string => {
    const w = waist?.direction ?? 'steady';
    if (weightDir === 'up') {
      if (w === 'down') return 'Your waist is shrinking as you gain, so this is muscle with fat coming off.';
      if (w === 'steady') return liftsUp ? 'Your waist is the same and your lifts are going up, so little of the gain is fat.' : 'Your waist is the same, so little of the gain is fat.';
      return goalPhase === 'Lean Bulk' && pace !== 'faster'
        ? 'Your waist is growing too, so some of the gain is fat, which is normal when building muscle.'
        : 'Your waist is growing too, so some of the gain is fat.';
    }
    if (weightDir === 'down') {
      if (w === 'down') return liftsDown ? 'Your waist is shrinking, so it is mostly fat, though your lifts are slipping.' : "Your waist is shrinking with it, so the weight you're losing is mostly fat.";
      if (w === 'steady') return liftsDown ? 'Your waist is the same and your lifts are slipping, so some of the loss is likely muscle.' : 'Your waist is the same, so much of the loss is likely water rather than fat.';
      return 'Your waist is up as your weight falls, which is usually bloating or the tape sitting in a different place.';
    }
    if (w === 'down') return "Your waist is shrinking at the same weight, so you're losing fat and keeping muscle.";
    if (w === 'up') return 'Your waist is growing at the same weight, so fat is creeping up.';
    return liftsUp ? "Your waist is the same and your lifts are going up, so you're getting stronger at the same size." : 'Your waist is the same too, so nothing has really changed.';
  };

  if (allPoints.length === 0) {
    sparse = true;
    fallback = 'No weight logged yet.\nWeight, body fat and lean mass appear here from your weigh-ins.';
  } else if (points.length === 0 && waistLine.length === 0) {
    sparse = true;
    fallback =
      `Nothing logged in the ${windowLabel}.` + (lastBefore ? `\nYour last weigh-in was on ${formatShortDate(lastBefore.date, 'auto')}.` : '');
  } else if (dataCase === 'none') {
    sparse = true;
    fallback = `Your starting point, from ${formatShortDate(rows[0]?.points[0]?.date ?? points[0].date, 'auto')}.\nThe change shows from your next weigh-in.`;
  } else if (dataCase === 'scale' && scaleEstablished && leanMass.delta !== undefined && bodyFat.delta !== undefined) {
    // A real scale reading: what the weight change is made of.
    const wDelta = weight.delta ?? 0;
    const lDelta = leanMass.delta;
    const fatDelta =
      weightLine.length >= 2 && bodyFatLine.length >= 2
        ? (weight.latest! * bodyFat.latest!) / 100 - (weight.first! * bodyFat.first!) / 100
        : 0;
    const leanDir = direction(lDelta, BIA_MIN_CHANGE);
    const fatDir = direction(bodyFat.delta, BIA_MIN_CHANGE);
    let line1: string;
    let good: boolean;
    if (weightDir === 'up') {
      const leanShare = wDelta > 0 ? lDelta / wDelta : 0;
      line1 =
        leanShare >= 0.6
          ? "Most of the weight you've gained is lean mass."
          : leanShare >= 0.3
          ? "The weight you've gained is part lean mass, part fat."
          : "Most of the weight you've gained is fat.";
      good = leanShare >= 0.5;
    } else if (weightDir === 'down') {
      const fatShare = wDelta < 0 ? fatDelta / wDelta : 0;
      line1 =
        fatShare >= 0.6
          ? "Most of the weight you've lost is fat."
          : fatShare >= 0.3
          ? "The weight you've lost is part fat, part lean mass."
          : "Most of the weight you've lost is lean mass, not fat.";
      good = fatShare >= 0.6;
    } else {
      line1 =
        fatDir === 'down' && leanDir === 'up'
          ? 'Body fat is falling and lean mass rising at the same weight.'
          : fatDir === 'down'
          ? 'Body fat is falling at the same weight.'
          : fatDir === 'up'
          ? 'Body fat is rising at the same weight.'
          : leanDir === 'up'
          ? 'Lean mass is rising at the same weight.'
          : leanDir === 'down'
          ? 'Lean mass is falling at the same weight.'
          : 'Weight, body fat and lean mass are all unchanged.';
      good = fatDir !== 'up' && leanDir !== 'down';
    }
    const waistDisagrees = (fatDir === 'down' && waistUp) || (fatDir === 'up' && waistDown);
    // The waist and the lifts, when they agree with the scale, are the proof; they lead the answer.
    const proof = [
      waist && !waistDisagrees ? (waistDown ? 'your waist down' : waistUp ? 'your waist up' : 'your waist unchanged') : '',
      liftsUp ? 'your lifts going up' : '',
    ].filter(Boolean);
    const withProof = (sentence: string) =>
      proof.length ? `With ${proof.join(' and ')}, ${sentence.charAt(0).toLowerCase()}${sentence.slice(1)}` : sentence;
    const line2 = waistDisagrees
      ? `Your waist points the other way, so take the scale's fat reading with caution.`
      : liftsDown && weightDir === 'down'
      ? 'Your lifts are slipping too, so some of it is likely muscle.'
      : good
      ? withProof(
          goalPhase === 'Maingain'
            ? `That keeps you on track for ${goalAim}.`
            : `That's the ${goalPhase === 'Lean Bulk' && weightDir === 'up' ? 'gain' : 'change'} you want when ${goalAim}.`
        )
      : goalPhase === 'Lean Bulk'
      ? 'A smaller surplus would keep more of the gain lean.'
      : goalPhase === 'Cut / Recomp'
      ? 'Losing lean mass suggests the deficit is steep.'
      : `Rising body fat works against ${goalAim}.`;
    fallback = `${line1}\n${line2}`;
  } else if (dataCase === 'scale') {
    // Scale readings not yet trustworthy: the weight and, when measured, the waist carry the story.
    fallback =
      `${lead}.\n` +
      (waist
        ? waistMeaning()
        : scaleEstablished
        ? "The scale's body fat and lean mass are still within their 2% error, so they show no real change yet."
        : "The scale's body fat and lean mass need 12 weeks to show a real change, so for now the weight is the guide.");
  } else if (dataCase === 'weight_waist') {
    fallback = `${lead}.\n${waistMeaning()}`;
  } else {
    fallback =
      `${lead}.\n` +
      (liftsUp
        ? 'Your lifts are going up too, though weight alone cannot show how much is muscle.'
        : liftsDown
        ? 'Your lifts are slipping, and weight alone cannot show whether that is muscle or fat.'
        : weightDir === 'steady'
        ? 'A steady weight can still hide fat lost and muscle gained; your waist is the usual guide.'
        : 'Weight alone cannot show whether the change is muscle or fat; your waist is the usual guide.');
  }

  // Build Muscle and Get Lean, read from the weight and the waist (user's Body card table, H1-19): line 1 the pace
  // and, on pace, what is realistic; line 2 what the waist says, or the ask to log it. A trustworthy scale reading
  // (12+ weeks) keeps its own lines above.
  const goalLines = !sparse && currentPace && perWeekKg !== undefined && !(dataCase === 'scale' && scaleEstablished)
    ? bodyGoalLines({
        goalPhase,
        pace: currentPace.pace,
        perWeekKg,
        expectation: input.expectation?.short,
        waist,
        weightUp: weightDir === 'up',
        formatPreciseWeight,
        formatLength,
      })
    : undefined;
  // Scale readings under 12 weeks with no waist: the scale's own caveat stays as line 2.
  if (goalLines && dataCase === 'scale' && !waist) goalLines[1] = fallback.split('\n')[1] ?? goalLines[1];
  if (goalLines) fallback = goalLines.join('\n');

  // What is realistic for the goal, in kg, after the weight's pace (the Goal object's expectation).
  if (input.expectation) {
    facts.push(...input.expectation.facts);
    // Only after a line about the weight's pace; a scale reading of what the change is made of stands alone.
    if (!goalLines && !sparse && currentPace && input.expectation.short && fallback.startsWith(lead)) {
      const [first, ...rest] = fallback.split('\n');
      fallback = [`${first} ${input.expectation.short}`, ...rest].join('\n');
    }
  }

  return {
    timeline,
    allPoints,
    points,
    hasAllTimeData: allPoints.length > 0,
    weight,
    bodyFat,
    leanMass,
    rows,
    dataCase,
    since,
    summary: {
      facts,
      fallback,
      sparse,
      systemPrompt: COMPOSITION_SYSTEM_PROMPT,
    },
  };
}

const NUMBER = /\d+(?:\.\d+)?/g;

export function checkCompositionInsight(
  answer: string | null,
  summary: Pick<CompositionInsightSummary, 'facts'>
): { text: string; problem?: undefined } | { text?: undefined; problem: string } {
  if (!answer) return { problem: 'it was empty' };
  const text = normalizeSummaryVoice(answer, {
    preserveNewlines: true,
    prefixPattern: /^\s*(summary|insight|composition insight)\s*:\s*/i,
  });

  if (text.length < 36) return { problem: 'it was too short' };
  if (text.length > 260) return { problem: 'it exceeded 260 characters; keep it to two brief lines' };
  if ((text.match(/[.!?](\s|$)/g) || []).length > 3) return { problem: 'it used more than two sentences' };
  const selfProblem = summaryClaimProblem(text, ['self_reference']);
  if (selfProblem) return { problem: selfProblem };
  const qa = runReadAloudQaGate(text);
  if (!qa.passed) {
    return { problem: `it failed the coaching voice gate (${(qa.violations[0] || 'hype, clichés, or judgmental wording').toLowerCase()})` };
  }
  const voiceProblem = checkSummaryVoiceGuidelines(text);
  if (voiceProblem) {
    return { problem: voiceProblem };
  }
  const claimProblem = summaryClaimProblem(text, ['felt', 'hype', 'cannot_assess']);
  if (claimProblem) return { problem: claimProblem };
  if (/\b(check|compare|monitor|keep an eye|watch|read)\b/i.test(text)) {
    return { problem: 'it asked the athlete to check something instead of giving the answer' };
  }

  const allowed = new Set(stripThousandsCommas(summary.facts.join(' ')).match(NUMBER) || []);
  const strange = (stripThousandsCommas(text).match(NUMBER) || []).find((n) => !allowed.has(n));
  if (strange) return { problem: `it invented the number ${strange}, which is not in the facts` };

  const spelled = spelledNumberNotInFacts(text, summary.facts);
  if (spelled) return { problem: `it spelled out "${spelled}", which is not in the facts` };

  const wrongUnit = mismatchedWeightUnit(text, summary.facts);
  if (wrongUnit) return { problem: `it used ${wrongUnit}, which does not match the facts' weight unit` };

  return { text };
}

const COMPOSITION_CACHE_KEY = 'treise_composition_insight_v1';

function compositionHash(summary: Pick<CompositionInsightSummary, 'facts' | 'systemPrompt'>): string {
  const raw = `${summary.systemPrompt}\n${summary.facts.join('\n')}`;
  let h = 5381;
  for (let i = 0; i < raw.length; i++) h = ((h << 5) + h + raw.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

export function getCachedCompositionInsight(
  summary: Pick<CompositionInsightSummary, 'facts' | 'systemPrompt'>
): string | null {
  const hit = readCachedAiText(COMPOSITION_CACHE_KEY, compositionHash(summary));
  const checked = typeof hit === 'string' ? checkCompositionInsight(hit, summary) : null;
  return checked && checked.problem === undefined ? checked.text : null;
}

export function cacheCompositionInsight(
  summary: Pick<CompositionInsightSummary, 'facts' | 'systemPrompt'>,
  text: string
): void {
  writeCachedAiText(COMPOSITION_CACHE_KEY, compositionHash(summary), text, 12);
}

export async function generateCompositionInsight(
  summary: CompositionInsightSummary,
  prompt: typeof promptOnDeviceModel = promptOnDeviceModel,
  attempts = 2
): Promise<string | null> {
  if (summary.sparse) return null;
  const isLive = prompt === promptOnDeviceModel;
  const rejectKey = `composition:${compositionHash(summary)}`;
  if (isLive) {
    const cached = getCachedCompositionInsight(summary);
    if (cached) return cached;
    if (wasPromptRejected(rejectKey)) return null;
  }

  const run = async (): Promise<string | null> => {
    let problem: string | undefined;
    let sawModelAnswer = false;
    const base = `Facts:\n${summary.facts.map((f) => `- ${f}`).join('\n')}\n\nWrite the 2-line insight.`;

    try {
      for (let i = 0; i < attempts; i++) {
        const request = problem
          ? `${base}\n(Your previous draft failed because ${problem}. Rewrite it cleanly.)`
          : base;
        const answer = await prompt(summary.systemPrompt, request, {
          stateless: true,
          maxTokens: 110,
          timeoutMs: 30_000,
        });
        if (answer === null) return null;
        sawModelAnswer = true;
        const checked = checkCompositionInsight(answer, summary);
        if (checked.problem === undefined) return checked.text;
        problem = checked.problem;
      }
      if (isLive && sawModelAnswer) markPromptRejected(rejectKey);
    } catch {
      return null;
    }
    return null;
  };

  if (isLive) {
    return coalesceAiGeneration(rejectKey, run, (text) => cacheCompositionInsight(summary, text));
  }
  return run();
}


// Measurements overview (the Body screen's Measurements segment)
// ---------------------------------------------------------------------------------------------

/** Tape sites by what they mostly show: muscle (bigger is growth) or fat (bigger is fat). */
const MUSCLE_TAPE_SITES = new Set(['neck', 'shoulders', 'chest', 'bicep-left', 'bicep-right', 'thigh-left', 'thigh-right', 'calf-left', 'calf-right']);
const FAT_TAPE_SITES = new Set(['waist', 'hips']);
const TAPE_SITE_NAME: Record<string, string> = {
  neck: 'neck',
  shoulders: 'shoulders',
  chest: 'chest',
  waist: 'waist',
  hips: 'hips',
  'bicep-left': 'left arm',
  'bicep-right': 'right arm',
  'thigh-left': 'left thigh',
  'thigh-right': 'right thigh',
  'calf-left': 'left calf',
  'calf-right': 'right calf',
};
const PLURAL_SITES = new Set(['shoulders', 'hips']);
const PAIR_NAME: Record<string, string> = { bicep: 'arm', thigh: 'thigh', calf: 'calf' };

/**
 * Two lines that say what the tape measurements below show, so the athlete doesn't have to read each
 * chart: line 1 is what changed (changes under WAIST_CHANGE_CM are tape error), line 2 what it means
 * for the goal, or the left/right balance when nothing has moved. Facts only; no homework.
 */
export function buildMeasurementsSummary(input: {
  /** Tape charts (progressSeries ids), all time. */
  charts: { id: string; points: { date: string; value: number }[] }[];
  /** Left/right pairs from the body composition graph. */
  symmetry: { id: string; status: string; dominantSide?: string; diffCm?: number }[];
  goalPhase: GoalPhase;
  timeline: ChartTimeline;
  formatLength: (cm: number) => string;
  today?: string;
}): string {
  const cutoff = timelineCutoffDate(input.timeline, input.today);
  const sites = input.charts
    .filter((c) => TAPE_SITE_NAME[c.id] && c.points.length > 0)
    .map((c) => ({ id: c.id, all: c.points, points: c.points.filter((p) => p.date >= cutoff) }));
  if (!sites.length) return 'No measurements yet.\nEach site you measure shows here with its change, and left and right side by side.';
  const inWindow = sites.filter((s) => s.points.length > 0);
  if (!inWindow.length) {
    const last = sites.flatMap((s) => s.all).reduce((a, p) => (p.date > a ? p.date : a), '');
    return `Nothing measured in the ${timelineWindowLabel(input.timeline)}.\nYour last measurement was on ${formatShortDate(last, 'auto')}.`;
  }
  const since = inWindow.map((s) => s.points[0].date).reduce((a, d) => (d < a ? d : a));
  const changes = inWindow
    .filter((s) => s.points.length >= 2)
    .map((s) => ({ id: s.id, change: Math.round((s.points[s.points.length - 1].value - s.points[0].value) * 10) / 10 }));
  const moved = changes.filter((c) => Math.abs(c.change) >= WAIST_CHANGE_CM).sort((a, b) => Math.abs(b.change) - Math.abs(a.change));

  let line1: string;
  if (moved.length) {
    const phrases = moved.slice(0, 3).map((c, i) => {
      const name = TAPE_SITE_NAME[c.id];
      const verb = i === 0 ? (PLURAL_SITES.has(c.id) ? ' are' : ' is') : '';
      return `your ${name}${verb} ${c.change > 0 ? 'up' : 'down'} ${input.formatLength(Math.abs(c.change))}`;
    });
    const text = listAnd(phrases);
    line1 = `${text.charAt(0).toUpperCase()}${text.slice(1)} since ${formatShortDate(since, 'auto')}.`;
  } else if (changes.length) {
    line1 = `Every site is within ${input.formatLength(WAIST_CHANGE_CM)} of ${formatShortDate(since, 'auto')}, inside the tape's error.`;
  } else {
    line1 = `Your starting point: ${inWindow.length} ${inWindow.length === 1 ? 'site' : 'sites'} measured, from ${formatShortDate(since, 'auto')}.`;
  }

  const grew = moved.some((c) => MUSCLE_TAPE_SITES.has(c.id) && c.change > 0);
  const muscleDown = moved.some((c) => MUSCLE_TAPE_SITES.has(c.id) && c.change < 0);
  const fatUp = moved.some((c) => FAT_TAPE_SITES.has(c.id) && c.change > 0);
  const fatDown = moved.some((c) => FAT_TAPE_SITES.has(c.id) && c.change < 0);
  const goal = GOAL_AIM[input.goalPhase] ?? 'your goal';
  let line2: string | undefined;
  if (input.goalPhase === 'Lean Bulk') {
    if (grew && fatUp) line2 = 'Your waist or hips are growing too, so part of the gain is fat.';
    else if (grew && fatDown) line2 = 'Bigger muscles with a smaller waist is muscle gained as fat comes off.';
    else if (grew) line2 = 'Bigger muscles with a steady waist means the gain is lean muscle.';
    else if (fatUp) line2 = 'Your waist is growing while your muscles hold, which points to fat rather than muscle.';
    else if (muscleDown) line2 = `Smaller muscle measurements work against ${goal}.`;
  } else if (input.goalPhase === 'Cut / Recomp') {
    if (fatDown && muscleDown) line2 = 'Your muscles are shrinking too, which suggests the deficit is steep.';
    else if (fatDown) line2 = 'A smaller waist with your muscle measurements unchanged means the weight coming off is fat.';
    else if (fatUp) line2 = `A growing waist works against ${goal}.`;
    else if (grew) line2 = 'Your muscles are growing while you cut, which is muscle gained.';
  } else {
    if (fatUp) line2 = `A growing waist works against ${goal}.`;
    else if (grew) line2 = `Muscle growing with ${fatDown ? 'a smaller' : 'a steady'} waist is what ${goal} looks like.`;
    else if (fatDown) line2 = 'A smaller waist with your muscle measurements unchanged is fat coming off.';
  }
  if (!line2) {
    const uneven = input.symmetry
      .filter((p) => (p.status === 'mild_asymmetry' || p.status === 'notable_asymmetry') && p.diffCm !== undefined)
      .sort((a, b) => Math.abs(b.diffCm!) - Math.abs(a.diffCm!))[0];
    const balanced = input.symmetry.filter((p) => p.status === 'balanced');
    if (uneven) {
      const part = PAIR_NAME[uneven.id] ?? uneven.id;
      const big = uneven.dominantSide === 'left' ? 'left' : 'right';
      line2 = `Your ${big} ${part} is ${input.formatLength(Math.abs(uneven.diffCm!))} bigger than your ${big === 'left' ? 'right' : 'left'}.`;
    } else if (balanced.length) {
      line2 = `Your left and right ${listAnd(balanced.map((p) => `${PAIR_NAME[p.id] ?? p.id}s`))} are evenly matched.`;
    } else if (moved.length || changes.length) {
      line2 = 'Muscle sites growing with a steady waist would mean lean gain.';
    } else {
      line2 = 'Each site below shows its change from this reading on.';
    }
  }
  return `${line1}\n${line2}`;
}
