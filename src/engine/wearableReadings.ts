/**
 * Readings from wearables and the scale, worked out once: what counts as a day's steps, the 7-day
 * average, and the latest WHOOP values. The Progress cards, the knowledge graph (and through it the
 * coach and the model's facts) all read these, so a card and the coach never give two numbers.
 */
import { BiometricLog, WorkoutSession } from './types';
import { round1 } from '../utils/units';
import { DAY_MS, localDateString, parseLocalDate } from '../utils/date';

export interface DayReading {
  date: string; // YYYY-MM-DD
  value: number;
}

/** One reading per day (the last logged that day), oldest first, for any measured field. */
export const readingsByDay = (logs: BiometricLog[], pick: (l: BiometricLog) => number | undefined): DayReading[] => {
  const byDate = new Map<string, number>();
  for (const l of logs) {
    const v = pick(l) ?? 0;
    if (v > 0 && l.date) byDate.set(l.date, v);
  }
  return [...byDate.entries()]
    .map(([date, value]) => ({ date, value }))
    .sort((a, b) => a.date.localeCompare(b.date));
};

/**
 * A day's steps: the highest count synced or logged that day (step counts only grow through a day, and
 * a second sync must not count twice), up to today, oldest first.
 */
export function dailySteps(biometrics: BiometricLog[], today: string = localDateString()): Array<{ date: string; steps: number }> {
  const byDate = new Map<string, number>();
  for (const b of biometrics) {
    if ((b.steps || 0) > 0 && b.date && b.date <= today) byDate.set(b.date, Math.max(byDate.get(b.date) ?? 0, Math.round(b.steps)));
  }
  return [...byDate.entries()].map(([date, steps]) => ({ date, steps })).sort((a, b) => a.date.localeCompare(b.date));
}

/** Steps on one day (0 when none are logged). */
export function stepsOnDate(biometrics: BiometricLog[], date: string = localDateString()): number {
  return dailySteps(biometrics, date).find((d) => d.date === date)?.steps ?? 0;
}

/** Logged days of steps in the `days` calendar days ending `today`. */
export function recentStepDays(biometrics: BiometricLog[], days = 7, today: string = localDateString(), skipDays = 0): Array<{ date: string; steps: number }> {
  const end = parseLocalDate(today).getTime() - skipDays * DAY_MS;
  const start = end - (days - 1) * DAY_MS;
  return dailySteps(biometrics, today).filter((d) => {
    const ms = parseLocalDate(d.date).getTime();
    return ms >= start && ms <= end;
  });
}

/** Average daily steps over the logged days in the last `days` calendar days, or null with none. */
export function averageRecentSteps(biometrics: BiometricLog[], days = 7, today: string = localDateString(), skipDays = 0): number | null {
  const recent = recentStepDays(biometrics, days, today, skipDays);
  return recent.length ? Math.round(recent.reduce((sum, d) => sum + d.steps, 0) / recent.length) : null;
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

export function workoutStrainPoints(biometrics: BiometricLog[], workouts: WorkoutSession[]): DayReading[] {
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
  const recoveryPts = readingsByDay(biometrics, (l) => (typeof l.recoveryScore === 'number' && l.recoveryScore > 0 ? l.recoveryScore : undefined));
  const strainPts = readingsByDay(biometrics, (l) => (typeof l.strain === 'number' && l.strain > 0 ? round1(l.strain) : undefined));
  const wStrainPts = workoutStrainPoints(biometrics, workouts);
  const hrvPts = readingsByDay(biometrics, (l) => l.hrvRmssd);
  const rhrPts = readingsByDay(biometrics, (l) => l.restingHr);
  const sleepPts = readingsByDay(biometrics, (l) => (l.sleepHours > 0 ? round1(l.sleepHours) : undefined));
  const sleepPerfPts = readingsByDay(biometrics, (l) => (typeof l.sleepPerformance === 'number' && l.sleepPerformance > 0 ? l.sleepPerformance : undefined));
  const sleepEffPts = readingsByDay(biometrics, (l) => (typeof l.sleepEfficiency === 'number' && l.sleepEfficiency > 0 ? l.sleepEfficiency : undefined));
  const respPts = readingsByDay(biometrics, (l) => (typeof l.respiratoryRate === 'number' && l.respiratoryRate > 0 ? round1(l.respiratoryRate) : undefined));
  const spo2Pts = readingsByDay(biometrics, (l) => (typeof l.spo2 === 'number' && l.spo2 > 0 ? round1(l.spo2) : undefined));
  const skinPts = readingsByDay(biometrics, (l) => (typeof l.skinTemp === 'number' && l.skinTemp > 0 ? round1(l.skinTemp) : undefined));

  const lastOf = (pts: DayReading[]) => (pts.length > 0 ? pts[pts.length - 1] : undefined);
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

/**
 * Steps as one graph attribute: the numbers, a short fact for the model and the sentences the coach
 * says (progress, then how to raise it). The Progress card, the coach's answers and openings, and the
 * model's facts all read this, so none of them counts a day twice or gives a different average.
 */
export interface StepsSummary {
  todaySteps?: number;
  latestSteps?: number;
  latestStepsDate?: string;
  avg7d?: number;
  /** Days with steps in the last 7 days (the 7-day average's base). */
  days7d: number;
  previous7dAvg?: number;
  avg14d?: number;
  loggedDays: number;
  goalTarget?: number;
  trend: 'up' | 'down' | 'flat' | 'insufficient_data';
  /** A compact fact line for the model. */
  summary: string;
  /** Where the athlete's steps stand, in the coach's words. */
  progressText: string;
  /** How to raise them without hurting lifting recovery. */
  improveText: string;
}

export function buildStepsSummary(biometrics: BiometricLog[], goalTarget: number | undefined, today: string = localDateString()): StepsSummary {
  const entries = dailySteps(biometrics, today);
  const last7 = recentStepDays(biometrics, 7, today);
  const avg7d = averageRecentSteps(biometrics, 7, today) ?? undefined;
  const previous7dAvg = averageRecentSteps(biometrics, 7, today, 7) ?? undefined;
  const avg14d = averageRecentSteps(biometrics, 14, today) ?? undefined;
  const todayEntry = entries.find((e) => e.date === today);
  const todaySteps = todayEntry?.steps;
  const latest = entries[entries.length - 1];
  const first = entries[0];
  const n = (v: number) => v.toLocaleString();

  let trend: StepsSummary['trend'] = 'insufficient_data';
  if (avg7d !== undefined && previous7dAvg !== undefined && previous7dAvg > 0) {
    const pct = (avg7d - previous7dAvg) / previous7dAvg;
    trend = pct >= 0.05 ? 'up' : pct <= -0.05 ? 'down' : 'flat';
  } else if (entries.length >= 2) {
    const pct = first.steps > 0 ? (latest.steps - first.steps) / first.steps : 0;
    trend = pct >= 0.05 ? 'up' : pct <= -0.05 ? 'down' : 'flat';
  }

  const summary =
    entries.length === 0
      ? goalTarget
        ? `No step counts recorded yet toward your ${n(goalTarget)} daily step goal.`
        : 'No step counts recorded yet.'
      : entries.length === 1
      ? `${n(latest.steps)} steps recorded on ${latest.date}${goalTarget ? ` (goal ${n(goalTarget)})` : ''}.`
      : [
          todaySteps !== undefined ? `${n(todaySteps)} steps today` : `Latest ${n(latest.steps)} steps on ${latest.date}`,
          avg7d !== undefined ? `7-day avg ${n(avg7d)}` : undefined,
          previous7dAvg !== undefined ? `prior 7-day avg ${n(previous7dAvg)}` : undefined,
          goalTarget ? `goal ${n(goalTarget)}` : undefined,
        ]
          .filter(Boolean)
          .join(', ') + '.';

  const connect = 'Connect Health Connect in Profile → Settings → Activity apps or sync your watch to track daily steps.';
  let progressText: string;
  if (entries.length === 0) {
    progressText = goalTarget ? `No steps are recorded yet toward your ${n(goalTarget)} daily step goal. ${connect}` : `No steps are recorded yet. ${connect}`;
  } else if (entries.length === 1) {
    const when = latest.date === today ? 'today' : `on ${latest.date}`;
    progressText = `So far you have ${n(latest.steps)} steps logged ${when}${goalTarget ? ` toward your ${n(goalTarget)} daily goal` : ''}. Keep syncing for a few days to build a 7-day average.`;
  } else {
    const currentLine = todaySteps !== undefined ? `You have ${n(todaySteps)} steps today` : `Your latest logged day was ${n(latest.steps)} steps (${latest.date})`;
    const avgClause = avg7d !== undefined ? `, and your 7-day average is ${n(avg7d)} steps/day across ${last7.length} logged ${last7.length === 1 ? 'day' : 'days'}` : '';
    let trendClause = '';
    if (avg7d !== undefined && previous7dAvg !== undefined) {
      const diff = avg7d - previous7dAvg;
      trendClause =
        Math.abs(diff) < 250
          ? ` (steady vs ${n(previous7dAvg)} the week before)`
          : ` (${diff > 0 ? 'up' : 'down'} ${n(Math.abs(diff))} from ${n(previous7dAvg)} the week before)`;
    } else {
      const diff = latest.steps - first.steps;
      if (Math.abs(diff) >= 250) trendClause = `, ${diff > 0 ? 'up' : 'down'} ${n(Math.abs(diff))} steps since ${first.date}`;
    }
    let goalClause = '.';
    if (goalTarget) {
      const remaining = goalTarget - (avg7d ?? todaySteps ?? 0);
      goalClause =
        remaining <= 0
          ? ` — right on track for your ${n(goalTarget)} daily goal.`
          : ` — about ${n(remaining)} steps/day shy of your ${n(goalTarget)} daily goal.`;
    }
    progressText = `${currentLine}${avgClause}${trendClause}${goalClause}`;
  }

  let improveText: string;
  if (goalTarget && avg7d !== undefined && avg7d < goalTarget) {
    const gap = goalTarget - avg7d;
    const walks = Math.max(1, Math.round(gap / 1000));
    improveText = `To close the ~${n(gap)}-step gap consistently, add ${walks === 1 ? 'one 10-minute walk (~1,000 steps)' : `${Math.min(walks, 3)} short 10-minute walks`} anchored to meals or a 5-minute warm-up walk before lifting. Easy walking raises daily output without hurting leg recovery.`;
  } else if (avg7d !== undefined) {
    improveText = 'To nudge your average up without burning out your legs for squats or deadlifts, aim for +1,000 steps/day for two weeks (a single 10-minute brisk walk after dinner adds roughly 1,000 steps) and park or take calls on foot.';
  } else {
    improveText = 'Start by syncing Health Connect or your watch so I can track your baseline, then anchor a 10-minute walk (~1,000 steps) after one meal each day.';
  }

  return {
    todaySteps,
    latestSteps: latest?.steps,
    latestStepsDate: latest?.date,
    avg7d,
    days7d: last7.length,
    previous7dAvg,
    avg14d,
    loggedDays: entries.length,
    goalTarget,
    trend,
    summary,
    progressText,
    improveText,
  };
}

/** WHOOP as one graph attribute: the latest readings (the Progress card's) and the coach's sentence about them. */
export interface WhoopSummary extends WhoopSnapshot {
  configured: boolean;
  coachingText: string;
}

export function buildWhoopSummary(configured: boolean, biometrics: BiometricLog[], workouts: WorkoutSession[]): WhoopSummary {
  const snap = buildWhoopSnapshot(biometrics, workouts);
  if (!configured) {
    return { configured, ...snap, coachingText: 'Whoop is not connected yet. Connect Whoop or import a Whoop export in Watch & telemetry to see recovery, strain, HRV and sleep here.' };
  }
  const parts: string[] = [];
  if (snap.recoveryScore !== undefined) parts.push(`Recovery ${snap.recoveryScore}%`);
  if (snap.dayStrain !== undefined) parts.push(`Day strain ${snap.dayStrain.toFixed(1)}`);
  if (snap.workoutStrain !== undefined) parts.push(`Latest workout strain ${snap.workoutStrain.toFixed(1)}`);
  if (snap.hrvRmssd !== undefined) parts.push(`HRV ${snap.hrvRmssd} ms`);
  if (snap.restingHr !== undefined) parts.push(`Resting HR ${snap.restingHr} bpm`);
  if (snap.sleepHours !== undefined) parts.push(`Sleep ${snap.sleepHours.toFixed(1)} h`);
  const coachingText = parts.length
    ? `Your latest Whoop telemetry${snap.latestDate ? ` (latest ${snap.latestDate})` : ''}: ${parts.join(' · ')}. I use your recovery, HRV, resting heart rate and sleep to decide whether to push or hold back today.`
    : 'Whoop is set up, but no synced recovery, strain or sleep readings are saved yet. Run a sync or import your Whoop CSV in Watch & telemetry.';
  return { configured, ...snap, coachingText };
}
