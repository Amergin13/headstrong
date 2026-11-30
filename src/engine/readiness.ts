import { BiometricLog, ReadinessState, WearableProvider, WorkoutSession } from './types';
import { isDoneWorkingSet } from './sets';
import { localDateString } from '../utils/date';

/** Daily readiness = 0.50 × HRV z − 0.30 × resting-HR z + 0.20 × sleep score (docs/EXERCISE_SCIENCE.md). */
export const READINESS_WEIGHTS = { hrv: 0.5, rhr: 0.3, sleep: 0.2 } as const;
/** Sleep score = (hours − 7.5) ÷ 1.5. */
export const SLEEP_REFERENCE_HOURS = 7.5;
export const SLEEP_SCALE_HOURS = 1.5;
/** Primed at a readiness score of +0.8 or more; Amber Shield at −0.8 or less. */
export const READINESS_Z_THRESHOLD = 0.8;
/** Amber Shield also triggers on HRV down more than 15%, resting HR up 4 bpm or more, or under 6 hours' sleep. */
export const AMBER_HRV_DROP_PCT = 15;
export const AMBER_RHR_RISE_BPM = 4;
export const AMBER_MIN_SLEEP_HOURS = 6;

/** Multi-day rolling window used to separate genuine recovery suppression from single-day wearable noise. */
export const MULTI_DAY_SUPPRESSION_WINDOW = 5;
/** Minimum suppressed days in the rolling window before flagging a sustained multi-day dip. */
export const MULTI_DAY_SUPPRESSION_MIN_DAYS = 4;

export type RecoveryTrendStatus = 'sustained_low' | 'single_day_dip' | 'steady' | 'primed';

export interface Set1RirConfirmation {
  status: 'pending' | 'confirmed_strong' | 'confirmed_manageable' | 'fatigue_confirmed';
  exerciseName?: string;
  actualRir?: number;
  targetRir?: number;
  message?: string;
}

export interface ReadinessEvaluation {
  state: ReadinessState;
  score: number; // Z-composite score
  zHrv: number;
  zRhr: number;
  sleepDeviation: number;
  hrvChangePercent: number;
  rhrDeltaBpm: number;
  sleepHours: number;
  reason: string;
  streakProtected: boolean;
  provider?: WearableProvider;
  readinessScore?: number; // 1-100 score for display
  scoreLabel?: string; // 'Recovery' vs 'Daily Readiness' vs 'Readiness'
  hasRecoveryData?: boolean; // false when nothing was measured today, so no score may be shown
  /** Multi-day trend filter distinguishing isolated single-day noise from sustained suppression. */
  trendStatus?: RecoveryTrendStatus;
  /** Number of suppressed recovery days in the last 5-day window (including today). */
  consecutiveLowDays?: number;
  /** 7-day rolling HRV percentage delta against the 14-day baseline. */
  rolling7dHrvChangePct?: number;
  /** True only for sustained multi-day suppression (never for isolated 1-day wearable dips). */
  recommendVolumeModulation?: boolean;
  /** Anti-nocebo guidance prompting the athlete to judge by warm-ups & Set 1 RIR on a single-day dip. */
  set1ConfirmationCue?: string;
}

/** Evaluates Set 1 working-set RIR in the active workout to confirm or override a morning wearable dip. */
export function evaluateSet1RirConfirmation(activeWorkout?: WorkoutSession | null): Set1RirConfirmation {
  if (!activeWorkout?.exercises?.length) return { status: 'pending' };
  for (const ex of activeWorkout.exercises) {
    const firstCompletedWorking = ex.sets.find(
      (s) => isDoneWorkingSet(s)
    );
    if (!firstCompletedWorking) continue;
    const targetRir = firstCompletedWorking.targetRir ?? 2;
    const actualRir = firstCompletedWorking.actualRir ?? targetRir;
    if (actualRir >= targetRir) {
      return {
        status: 'confirmed_strong',
        exerciseName: ex.name,
        actualRir,
        targetRir,
        message: 'Set 1 felt on target — proceed with your planned session.',
      };
    }
    if (actualRir <= targetRir - 2 || (actualRir === 0 && targetRir >= 2)) {
      return {
        status: 'fatigue_confirmed',
        exerciseName: ex.name,
        actualRir,
        targetRir,
        message:
          'Your first set felt harder than planned. You can drop 1 set per lift or stop with 2–3 reps in the tank.',
      };
    }
    return {
      status: 'confirmed_manageable',
      exerciseName: ex.name,
      actualRir,
      targetRir,
      message: 'Set 1 was solid — stay with your planned loads and watch effort on later sets.',
    };
  }
  return { status: 'pending' };
}

function isHistoricalDaySuppressed(
  log: BiometricLog,
  meanHrv: number,
  meanRhr: number,
  effectiveProvider: WearableProvider | null
): boolean {
  if (effectiveProvider === 'whoop' && typeof log.recoveryScore === 'number') {
    return log.recoveryScore < 34;
  }
  if (effectiveProvider === 'fitbit' && typeof log.fitbitReadinessScore === 'number') {
    return log.fitbitReadinessScore < 30;
  }
  const hrvDrop = log.hrvRmssd > 0 && meanHrv > 0 ? ((log.hrvRmssd - meanHrv) / meanHrv) * 100 < -AMBER_HRV_DROP_PCT : false;
  const rhrRise = log.restingHr > 0 && meanRhr > 0 ? log.restingHr - meanRhr >= AMBER_RHR_RISE_BPM : false;
  const lowSleep = log.sleepHours > 0 && log.sleepHours < AMBER_MIN_SLEEP_HOURS;
  return hrvDrop || rhrRise || lowSleep;
}

/**
 * Multi-day wearable trend filter (De Oliveira et al., 2019; 2024 resistance-training HRV reviews):
 * Separates an isolated 1-day morning dip (anti-nocebo: verify with warm-ups & Set 1 RIR)
 * from a sustained multi-day suppressed recovery trend (>= 4 of last 5 days or >= 3 days with
 * rolling 7-day HRV down >= 10%).
 */
export function evaluateRecoveryTrend(params: {
  todayLog: BiometricLog;
  providerHistory: BiometricLog[];
  meanHrv: number;
  meanRhr: number;
  effectiveProvider: WearableProvider | null;
  todayIsLow: boolean;
  todayIsPrimed?: boolean;
}): {
  trendStatus: RecoveryTrendStatus;
  consecutiveLowDays: number;
  rolling7dHrvChangePct?: number;
  recommendVolumeModulation: boolean;
  set1ConfirmationCue?: string;
} {
  const { todayLog, providerHistory, meanHrv, meanRhr, effectiveProvider, todayIsLow, todayIsPrimed } = params;

  // Rolling 7-day HRV percentage delta vs 14-day baseline
  const recent7 = [...providerHistory.slice(-6), todayLog].filter((l) => (l.hrvRmssd || 0) > 0);
  const rolling7dHrvChangePct =
    recent7.length >= 3 && meanHrv > 0
      ? Math.round((((recent7.reduce((sum, l) => sum + l.hrvRmssd, 0) / recent7.length) - meanHrv) / meanHrv) * 1000) /
        10
      : undefined;

  if (!todayIsLow) {
    return {
      trendStatus: todayIsPrimed ? 'primed' : 'steady',
      consecutiveLowDays: 0,
      rolling7dHrvChangePct,
      recommendVolumeModulation: false,
    };
  }

  const recentPrior = providerHistory.slice(-(MULTI_DAY_SUPPRESSION_WINDOW - 1));
  const priorSuppressedCount = recentPrior.filter((l) =>
    isHistoricalDaySuppressed(l, meanHrv, meanRhr, effectiveProvider)
  ).length;
  const totalSuppressedInWindow = 1 + priorSuppressedCount;

  const isSustained =
    totalSuppressedInWindow >= MULTI_DAY_SUPPRESSION_MIN_DAYS ||
    (totalSuppressedInWindow >= 3 && rolling7dHrvChangePct !== undefined && rolling7dHrvChangePct <= -10);

  if (isSustained) {
    return {
      trendStatus: 'sustained_low',
      consecutiveLowDays: totalSuppressedInWindow,
      rolling7dHrvChangePct,
      recommendVolumeModulation: true,
    };
  }

  return {
    trendStatus: 'single_day_dip',
    consecutiveLowDays: totalSuppressedInWindow,
    rolling7dHrvChangePct,
    recommendVolumeModulation: false,
    set1ConfirmationCue: 'One low day: see how your warm-ups and first set feel before changing anything.',
  };
}

/**
 * Calculates mean and sample standard deviation of an array of numbers
 */
export function calculateMeanAndStdDev(values: number[]): { mean: number; stdDev: number } {
  if (values.length === 0) return { mean: 0, stdDev: 1 };
  const mean = values.reduce((acc, v) => acc + v, 0) / values.length;
  if (values.length === 1) return { mean, stdDev: 1 };

  const variance =
    values.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / (values.length - 1);
  const stdDev = Math.max(0.001, Math.sqrt(variance)); // prevent divide by zero
  return { mean, stdDev };
}

/**
 * Calculates daily Readiness from Pixel Watch / Fitbit or Whoop telemetry against
 * an isolated 14-day rolling baseline for the active tracker:
 *
 * PIPELINE SEPARATION:
 * 1. Whoop Pipeline: Whoop Recovery Score (0-100%, Green >=67%, Yellow 34-66%, Red <34%)
 * 2. Pixel Watch / Fitbit Pipeline: Daily Readiness Score (1-100, High >=65, Target 30-64, Low <30)
 * 3. Health Connect / Standard: Section 2.1 Z-composite model (0.50*Z_HRV - 0.30*Z_RHR + 0.20*SleepNorm)
 *
 * BASELINE ISOLATION:
 * 14-day rolling baseline filters by active tracker to guarantee zero cross-contamination.
 */
/**
 * The one recovery score shown anywhere (recovery card, knowledge graph, coach): the wearable's own
 * score when it has one, otherwise today's readiness against the 14-day baseline. Null when nothing
 * was measured today, so no number is shown.
 */
export function displayRecoveryScore(readiness: ReadinessEvaluation, latest?: BiometricLog): number | null {
  if (readiness.hasRecoveryData === false) return null;
  const provider = readiness.provider || latest?.source;
  const providerScore =
    provider === 'whoop' ? latest?.recoveryScore : provider === 'fitbit' ? latest?.fitbitReadinessScore : undefined;
  return providerScore ?? readiness.readinessScore ?? Math.max(1, Math.min(99, Math.round(60 + readiness.score * 20)));
}

export function calculateDailyReadiness(
  todayLog: BiometricLog,
  historyLogs: BiometricLog[], // past logs up to 14 days
  activeProvider?: WearableProvider | null
): ReadinessEvaluation {
  // Determine effective tracker
  const effectiveProvider: WearableProvider | null =
    activeProvider ??
    todayLog.source ??
    (typeof todayLog.recoveryScore === 'number'
      ? 'whoop'
      : typeof todayLog.fitbitReadinessScore === 'number'
      ? 'fitbit'
      : null);

  // No recovery data today (no wearable, or only a manual weigh-in): stay at the normal plan.
  // Never invent HRV / resting heart rate values.
  const hasCoreMetrics = (l: BiometricLog) => (l.hrvRmssd || 0) > 0 && (l.restingHr || 0) > 0;
  const hasProviderScore =
    typeof todayLog.recoveryScore === 'number' || typeof todayLog.fitbitReadinessScore === 'number';
  if (!hasCoreMetrics(todayLog) && !hasProviderScore) {
    return {
      state: 'Normal',
      score: 0,
      zHrv: 0,
      zRhr: 0,
      sleepDeviation: 0,
      hrvChangePercent: 0,
      rhrDeltaBpm: 0,
      sleepHours: todayLog.sleepHours || 0,
      reason: 'No recovery data today. Your plan runs at normal effort.',
      streakProtected: false,
      provider: effectiveProvider ?? undefined,
      hasRecoveryData: false,
    };
  }

  // Filter history logs strictly by active provider to guarantee zero cross-contamination
  const providerHistory = historyLogs.filter((l) => {
    if (!hasCoreMetrics(l)) return false;
    if (l.date === todayLog.date) return false;
    if (effectiveProvider === 'whoop') {
      return l.source === 'whoop' || (!l.source && l.recoveryScore !== undefined && l.fitbitReadinessScore === undefined);
    }
    if (effectiveProvider === 'fitbit') {
      return l.source === 'fitbit' || (!l.source && l.fitbitReadinessScore !== undefined) || (!l.source && l.recoveryScore === undefined);
    }
    if (effectiveProvider === 'health_connect') {
      return l.source === 'health_connect' || (!l.source && l.recoveryScore === undefined && l.fitbitReadinessScore === undefined);
    }
    return true;
  });

  const past14 = providerHistory.slice(-14);

  let meanHrv = 55;
  let stdDevHrv = 8;
  let lnMeanHrv = Math.log(55);
  let lnStdDevHrv = 0.15;
  let meanRhr = 58;
  let stdDevRhr = 3;

  if (past14.length >= 3) {
    const hrvStats = calculateMeanAndStdDev(past14.map((l) => l.hrvRmssd));
    meanHrv = hrvStats.mean;
    stdDevHrv = hrvStats.stdDev;
    // HRV is log-normally distributed, so the z-score uses ln(rMSSD) (Plews et al., 2013).
    const lnStats = calculateMeanAndStdDev(past14.map((l) => Math.log(Math.max(1, l.hrvRmssd))));
    lnMeanHrv = lnStats.mean;
    lnStdDevHrv = lnStats.stdDev;

    const rhrStats = calculateMeanAndStdDev(past14.map((l) => l.restingHr));
    meanRhr = rhrStats.mean;
    stdDevRhr = rhrStats.stdDev;
  }

  const hrvVal = todayLog.hrvRmssd || 0;
  const rhrVal = todayLog.restingHr || 0;
  const sleepVal = todayLog.sleepHours || 0;

  const zHrv = hrvVal > 0 ? (Math.log(Math.max(1, hrvVal)) - lnMeanHrv) / lnStdDevHrv : 0;
  const zRhr = rhrVal > 0 ? (rhrVal - meanRhr) / stdDevRhr : 0;
  const sleepNorm = sleepVal > 0 ? (sleepVal - SLEEP_REFERENCE_HOURS) / SLEEP_SCALE_HOURS : 0;

  const score = READINESS_WEIGHTS.hrv * zHrv - READINESS_WEIGHTS.rhr * zRhr + READINESS_WEIGHTS.sleep * sleepNorm;
  const roundedScore = Math.round(score * 100) / 100;
  const roundedZHrv = Math.round(zHrv * 100) / 100;
  const roundedZRhr = Math.round(zRhr * 100) / 100;
  const roundedSleep = Math.round(sleepNorm * 100) / 100;

  // Percentage change in HRV vs baseline (only when measured today):
  const hrvChangePercent = hrvVal > 0 && meanHrv > 0 ? ((hrvVal - meanHrv) / meanHrv) * 100 : 0;
  const rhrDeltaBpm = rhrVal > 0 ? rhrVal - meanRhr : 0;

  // Acute physiological strain flags (only when that metric was actually measured today):
  const isHrvDepressed = hrvVal > 0 && hrvChangePercent < -AMBER_HRV_DROP_PCT;
  const isRhrElevated = rhrVal > 0 && rhrDeltaBpm >= AMBER_RHR_RISE_BPM;
  const isSleepDeprived = sleepVal > 0 && sleepVal < AMBER_MIN_SLEEP_HOURS;

  // =========================================================================
  // PIPELINE 1: WHOOP RECOVERY PIPELINE (0 - 100%)
  // Green >= 67%, Yellow 34 - 66%, Red < 34%
  // =========================================================================
  if (effectiveProvider === 'whoop' || (typeof todayLog.recoveryScore === 'number' && !isNaN(todayLog.recoveryScore))) {
    const recScore = todayLog.recoveryScore ?? Math.max(1, Math.min(100, Math.round(55 + 20 * score)));

    if (recScore >= 67) {
      const mappedZ = Math.round((0.8 + ((recScore - 67) / 33) * 0.7) * 100) / 100;
      const trend = evaluateRecoveryTrend({
        todayLog,
        providerHistory,
        meanHrv,
        meanRhr,
        effectiveProvider: 'whoop',
        todayIsLow: false,
        todayIsPrimed: true,
      });
      return {
        state: 'Primed',
        score: mappedZ,
        zHrv: roundedZHrv,
        zRhr: roundedZRhr,
        sleepDeviation: roundedSleep,
        hrvChangePercent: Math.round(hrvChangePercent * 10) / 10,
        rhrDeltaBpm: Math.round(rhrDeltaBpm * 10) / 10,
        sleepHours: sleepVal,
        reason: `Recovery is high (${recScore}%, green). A good day to push for a new best.`,
        streakProtected: false,
        provider: 'whoop',
        readinessScore: recScore,
        scoreLabel: 'Recovery',
        ...trend,
      };
    }

    if (recScore >= 34) {
      const mappedZ = Math.round((((recScore - 34) / 33) * 1.4 - 0.7) * 100) / 100;
      const trend = evaluateRecoveryTrend({
        todayLog,
        providerHistory,
        meanHrv,
        meanRhr,
        effectiveProvider: 'whoop',
        todayIsLow: false,
      });
      return {
        state: 'Normal',
        score: mappedZ,
        zHrv: roundedZHrv,
        zRhr: roundedZRhr,
        sleepDeviation: roundedSleep,
        hrvChangePercent: Math.round(hrvChangePercent * 10) / 10,
        rhrDeltaBpm: Math.round(rhrDeltaBpm * 10) / 10,
        sleepHours: sleepVal,
        reason: `Recovery is steady (${recScore}%, yellow). Train as planned.`,
        streakProtected: false,
        provider: 'whoop',
        readinessScore: recScore,
        scoreLabel: 'Recovery',
        ...trend,
      };
    }

    // Red zone (< 34%): multi-day trend filter distinguishes isolated single-day noise vs sustained suppression
    const whoopLowTrend = evaluateRecoveryTrend({
      todayLog,
      providerHistory,
      meanHrv,
      meanRhr,
      effectiveProvider: 'whoop',
      todayIsLow: true,
    });
    return {
      state: 'Amber Shield',
      score: -1.0,
      zHrv: roundedZHrv,
      zRhr: roundedZRhr,
      sleepDeviation: roundedSleep,
      hrvChangePercent: Math.round(hrvChangePercent * 10) / 10,
      rhrDeltaBpm: Math.round(rhrDeltaBpm * 10) / 10,
      sleepHours: sleepVal,
      reason:
        whoopLowTrend.trendStatus === 'sustained_low'
          ? `Recovery has been low for ${whoopLowTrend.consecutiveLowDays} days (${recScore}%). Your workout is ready: you can drop 1 set per lift or stop with 2–3 reps in the tank.`
          : `One low reading (${recScore}%). That rarely affects strength: see how your warm-ups feel before changing anything.`,
      streakProtected: true,
      provider: 'whoop',
      readinessScore: recScore,
      scoreLabel: 'Recovery',
      ...whoopLowTrend,
    };
  }

  // =========================================================================
  // PIPELINE 2: PIXEL WATCH / FITBIT DAILY READINESS PIPELINE (1 - 100)
  // High Readiness >= 65, Target Readiness 30 - 64, Low Readiness < 30
  // =========================================================================
  if (
    effectiveProvider === 'fitbit' ||
    typeof todayLog.fitbitReadinessScore === 'number' ||
    (todayLog.source === 'fitbit' && typeof todayLog.readinessScore === 'number')
  ) {
    const drs =
      todayLog.fitbitReadinessScore ??
      todayLog.readinessScore ??
      Math.max(1, Math.min(100, Math.round(55 + 20 * score)));

    // High Readiness (>= 65) -> Primed
    if (drs >= 65) {
      const mappedZ = Math.round((0.8 + ((drs - 65) / 35) * 0.7) * 100) / 100;
      const trend = evaluateRecoveryTrend({
        todayLog,
        providerHistory,
        meanHrv,
        meanRhr,
        effectiveProvider: 'fitbit',
        todayIsLow: false,
        todayIsPrimed: true,
      });
      return {
        state: 'Primed',
        score: mappedZ,
        zHrv: roundedZHrv,
        zRhr: roundedZRhr,
        sleepDeviation: roundedSleep,
        hrvChangePercent: Math.round(hrvChangePercent * 10) / 10,
        rhrDeltaBpm: Math.round(rhrDeltaBpm * 10) / 10,
        sleepHours: sleepVal,
        reason: `Readiness is high (${drs}). A good day to push for a new best.`,
        streakProtected: false,
        provider: 'fitbit',
        readinessScore: drs,
        scoreLabel: 'Daily Readiness',
        ...trend,
      };
    }

    // Target Readiness (30 - 64) -> Normal unless acute physiological strain triggers Amber Shield
    if (drs >= 30) {
      if (isHrvDepressed || isRhrElevated || isSleepDeprived) {
        const triggers: string[] = [];
        if (isHrvDepressed) triggers.push(`HRV down ${Math.abs(Math.round(hrvChangePercent))}%`);
        if (isRhrElevated) triggers.push(`resting pulse +${Math.round(rhrDeltaBpm * 10) / 10} bpm`);
        if (isSleepDeprived) triggers.push(`${todayLog.sleepHours}h sleep`);
        const strainTrend = evaluateRecoveryTrend({
          todayLog,
          providerHistory,
          meanHrv,
          meanRhr,
          effectiveProvider: 'fitbit',
          todayIsLow: true,
        });

        return {
          state: 'Amber Shield',
          score: -1.0,
          zHrv: roundedZHrv,
          zRhr: roundedZRhr,
          sleepDeviation: roundedSleep,
          hrvChangePercent: Math.round(hrvChangePercent * 10) / 10,
          rhrDeltaBpm: Math.round(rhrDeltaBpm * 10) / 10,
          sleepHours: sleepVal,
          reason:
            strainTrend.trendStatus === 'sustained_low'
              ? `Recovery has been low for ${strainTrend.consecutiveLowDays} days (${triggers.join(', ')}). Your workout is ready: you can drop 1 set per lift or stop with 2–3 reps in the tank.`
              : `One low reading (${triggers.join(', ')}). See how your warm-ups feel before changing anything.`,
          streakProtected: true,
          provider: 'fitbit',
          readinessScore: drs,
          scoreLabel: 'Daily Readiness',
          ...strainTrend,
        };
      }

      const mappedZ = Math.round((((drs - 30) / 34) * 1.4 - 0.7) * 100) / 100;
      const steadyTrend = evaluateRecoveryTrend({
        todayLog,
        providerHistory,
        meanHrv,
        meanRhr,
        effectiveProvider: 'fitbit',
        todayIsLow: false,
      });
      return {
        state: 'Normal',
        score: mappedZ,
        zHrv: roundedZHrv,
        zRhr: roundedZRhr,
        sleepDeviation: roundedSleep,
        hrvChangePercent: Math.round(hrvChangePercent * 10) / 10,
        rhrDeltaBpm: Math.round(rhrDeltaBpm * 10) / 10,
        sleepHours: sleepVal,
        reason: `Readiness is normal (${drs}). Train as planned.`,
        streakProtected: false,
        provider: 'fitbit',
        readinessScore: drs,
        scoreLabel: 'Daily Readiness',
        ...steadyTrend,
      };
    }

    // Low Readiness (< 30) -> Amber Shield advisory with multi-day trend filtering
    const fitbitLowTrend = evaluateRecoveryTrend({
      todayLog,
      providerHistory,
      meanHrv,
      meanRhr,
      effectiveProvider: 'fitbit',
      todayIsLow: true,
    });
    return {
      state: 'Amber Shield',
      score: -1.0,
      zHrv: roundedZHrv,
      zRhr: roundedZRhr,
      sleepDeviation: roundedSleep,
      hrvChangePercent: Math.round(hrvChangePercent * 10) / 10,
      rhrDeltaBpm: Math.round(rhrDeltaBpm * 10) / 10,
      sleepHours: sleepVal,
      reason:
        fitbitLowTrend.trendStatus === 'sustained_low'
          ? `Readiness has been low for ${fitbitLowTrend.consecutiveLowDays} days (${drs}). Your workout is ready: you can drop 1 set per lift or stop with 2–3 reps in the tank.`
          : `One low reading (${drs}). See how your warm-ups feel before changing anything.`,
      streakProtected: true,
      provider: 'fitbit',
      readinessScore: drs,
      scoreLabel: 'Daily Readiness',
      ...fitbitLowTrend,
    };
  }

  // =========================================================================
  // PIPELINE 3: HEALTH CONNECT / SECTION 2.1 STATISTICAL Z-SCORE BASELINE
  // Primed (Z >= +0.8), Normal (-0.8 < Z < +0.8), Amber Shield (Z <= -0.8 or acute drops)
  // =========================================================================
  const isAmberShield = isHrvDepressed || isRhrElevated || isSleepDeprived || score <= -READINESS_Z_THRESHOLD;

  if (isAmberShield) {
    const triggers = [];
    if (isHrvDepressed) triggers.push(`heart rate recovery down ${Math.abs(Math.round(hrvChangePercent))}%`);
    if (isRhrElevated) triggers.push(`resting pulse +${Math.round(rhrDeltaBpm * 10) / 10} bpm`);
    if (isSleepDeprived) triggers.push(`${todayLog.sleepHours}h sleep`);
    if (triggers.length === 0) triggers.push(`lower recovery score`);
    const hcLowTrend = evaluateRecoveryTrend({
      todayLog,
      providerHistory,
      meanHrv,
      meanRhr,
      effectiveProvider,
      todayIsLow: true,
    });

    return {
      state: 'Amber Shield',
      score: roundedScore,
      zHrv: roundedZHrv,
      zRhr: roundedZRhr,
      sleepDeviation: roundedSleep,
      hrvChangePercent: Math.round(hrvChangePercent * 10) / 10,
      rhrDeltaBpm: Math.round(rhrDeltaBpm * 10) / 10,
      sleepHours: sleepVal,
      reason:
        hcLowTrend.trendStatus === 'sustained_low'
          ? `Recovery has been low for ${hcLowTrend.consecutiveLowDays} days (${triggers.join(', ')}). Your workout is ready: you can drop 1 set per lift or stop with 2–3 reps in the tank.`
          : `One low reading (${triggers.join(', ')}). See how your warm-ups feel before changing anything.`,
      streakProtected: true,
      provider: effectiveProvider || undefined,
      readinessScore: Math.max(1, Math.min(100, Math.round(55 + 20 * score))),
      scoreLabel: 'Readiness',
      ...hcLowTrend,
    };
  }

  if (score >= READINESS_Z_THRESHOLD) {
    const trend = evaluateRecoveryTrend({
      todayLog,
      providerHistory,
      meanHrv,
      meanRhr,
      effectiveProvider,
      todayIsLow: false,
      todayIsPrimed: true,
    });
    return {
      state: 'Primed',
      score: roundedScore,
      zHrv: roundedZHrv,
      zRhr: roundedZRhr,
      sleepDeviation: roundedSleep,
      hrvChangePercent: Math.round(hrvChangePercent * 10) / 10,
      rhrDeltaBpm: Math.round(rhrDeltaBpm * 10) / 10,
      sleepHours: sleepVal,
      reason: 'Good sleep and heart rate. A good day to push for a new best.',
      streakProtected: false,
      provider: effectiveProvider || undefined,
      readinessScore: Math.max(1, Math.min(100, Math.round(55 + 20 * score))),
      scoreLabel: 'Readiness',
      ...trend,
    };
  }

  const steadyTrend = evaluateRecoveryTrend({
    todayLog,
    providerHistory,
    meanHrv,
    meanRhr,
    effectiveProvider,
    todayIsLow: false,
  });
  return {
    state: 'Normal',
    score: roundedScore,
    zHrv: roundedZHrv,
    zRhr: roundedZRhr,
    sleepDeviation: roundedSleep,
    hrvChangePercent: Math.round(hrvChangePercent * 10) / 10,
    rhrDeltaBpm: Math.round(rhrDeltaBpm * 10) / 10,
    sleepHours: todayLog.sleepHours,
    reason: 'Recovery is on track. Train as planned.',
    streakProtected: false,
    provider: effectiveProvider || undefined,
    readinessScore: Math.max(1, Math.min(100, Math.round(55 + 20 * score))),
    scoreLabel: 'Readiness',
    ...steadyTrend,
  };
}


/** A recovery reading older than this many days is not used for today's readiness. */
export const RECOVERY_READING_MAX_AGE_DAYS = 1;

/**
 * The reading today's readiness is judged from: the newest one dated today or yesterday (overnight
 * syncs land a day early). Undefined when the newest reading is older, so a weeks-old Whoop score
 * never says "good day to push".
 */
export function currentRecoveryLog(biometrics: BiometricLog[], now: Date = new Date()): BiometricLog | undefined {
  if (biometrics.length === 0) return undefined;
  const cutoff = new Date(now.getTime());
  cutoff.setDate(cutoff.getDate() - RECOVERY_READING_MAX_AGE_DAYS);
  const cutoffStr = localDateString(cutoff);
  const recent = biometrics
    .filter((b) => b.date >= cutoffStr)
    .sort((a, b) => a.date.localeCompare(b.date));
  if (recent.length === 0) return undefined;
  const withRecovery = recent.filter(
    (b) => b.hrvRmssd > 0 || b.restingHr > 0 || b.sleepHours > 0 || b.recoveryScore !== undefined
  );
  return withRecovery.length > 0 ? withRecovery[withRecovery.length - 1] : recent[recent.length - 1];
}
