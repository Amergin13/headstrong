/**
 * Progress per muscle, from the athlete's own workouts and measurements. Three measures, because no
 * single number captures muscle growth:
 *
 * 1. Stimulus: hard sets per week (within 3 reps of failure), full credit to the main muscle and half
 *    to muscles that help (Schoenfeld et al., 2017; Baz-Valle et al., 2022; Pelland et al., 2024),
 *    against the athlete's personal weekly target from the knowledge graph.
 * 2. Performance: a strength index (start = 100). Each exercise is compared only with itself, so
 *    different exercises can be combined: every week, the index moves by the weighted average change
 *    in each trained exercise's best estimated max since its previous week (a chain-linked index, so
 *    swapping or adding exercises doesn't jump it). Sets above 15 reps are left out because the
 *    estimate is unreliable there.
 * 3. Outcome: tape measurements for the muscle (arm, chest, thigh, calf, hips, shoulders), when the
 *    athlete has logged them.
 */
import { calculateE1RM, HARD_SET_MAX_RIR, isTimedExercise, bestSessionE1rmKg } from '../engine/e1rm';
import {
  calculateFractionalVolumeByEquipment,
  classifyTravelBridgeWeeks,
  EquipmentToolBucket,
} from '../engine/continuityEngine';
import { buildBodyweightEmaLookup } from '../engine/ema';
import { AthleteKnowledgeGraph } from '../engine/knowledgeGraph';
import { MUSCLE_FRIENDLY_NAMES, getWorkoutCompletedAt } from '../engine/recovery';
import { BiometricLog, ExerciseDefinition, MuscleGroup, WorkoutSession, WorkoutSet } from '../engine/types';
import { localDateString } from '../utils/date';
import { listAnd } from '../utils/typography';
import {
  ChartTimeline,
  getTimelineMeta,
  rebaseIndexSeries,
  timelineCutoffDate,
} from './progressSeries';
import { muscleSetsBetween, PlanWeekHistoryEntry } from './storage';
import { isWorkingSet as isWorking, setWeightKg } from '../engine/sets';

/** A dated value on a chart. */
export interface TrendPoint {
  date: string;
  value: number;
}

const DAY = 24 * 60 * 60 * 1000;
const MAX_STRENGTH_REPS = 15;

/** Muscles shown, in head-to-toe order, as knowledge-graph keys. */
const MUSCLES: { key: string; group: MuscleGroup }[] = [
  { key: 'Chest', group: 'Chest' },
  { key: 'Back', group: 'Back' },
  { key: 'SideDelts', group: 'Side Delts' },
  { key: 'RearDelts', group: 'Rear Delts' },
  { key: 'FrontDelts', group: 'Front Delts' },
  { key: 'Biceps', group: 'Biceps' },
  { key: 'Triceps', group: 'Triceps' },
  { key: 'Core', group: 'Core' },
  { key: 'Quads', group: 'Quads' },
  { key: 'Hamstrings', group: 'Hamstrings' },
  { key: 'Glutes', group: 'Glutes' },
  { key: 'Calves', group: 'Calves' },
];

/** Which muscles an exercise's main and helper muscles count towards (same as weekly sets). */
function muscleKeysFor(group: MuscleGroup): string[] {
  if (group === 'Shoulders') return ['FrontDelts'];
  return MUSCLES.filter((m) => m.group === group).map((m) => m.key);
}

type MeasureField = keyof BiometricLog;
const TAPE: Record<string, { label: string; fields: MeasureField[][] }> = {
  Chest: { label: 'Chest', fields: [['chestCm']] },
  Biceps: { label: 'Arm', fields: [['bicepLeftCm', 'bicepRightCm'], ['armCm']] },
  Triceps: { label: 'Arm', fields: [['bicepLeftCm', 'bicepRightCm'], ['armCm']] },
  Quads: { label: 'Thigh', fields: [['thighLeftCm', 'thighRightCm'], ['thighCm']] },
  Hamstrings: { label: 'Thigh', fields: [['thighLeftCm', 'thighRightCm'], ['thighCm']] },
  Calves: { label: 'Calf', fields: [['calfLeftCm', 'calfRightCm'], ['calfCm']] },
  Glutes: { label: 'Hips', fields: [['hipsCm']] },
  SideDelts: { label: 'Shoulders', fields: [['shouldersCm']] },
  RearDelts: { label: 'Shoulders', fields: [['shouldersCm']] },
};

export interface WeeklySets {
  /** Last day of the window (the 7-day window, or the plan week). */
  date: string;
  /** On a plan: the plan week ("Week 3"). */
  label?: string;
  /** On a plan: the sets that plan week prescribes for the muscle. */
  planned?: number;
  sets: number;
  /** Tool-level breakdown across Barbell, Dumbbell, Bodyweight & Machine/Cable (sums to sets). */
  byTool?: Record<EquipmentToolBucket, number>;
}

export interface StrengthLift {
  exerciseId: string;
  name: string;
  /** Best estimated max per session, oldest first. */
  points: TrendPoint[];
}

export interface MuscleProgress {
  key: string;
  label: string;
  /** This week's hard sets: the plan week on a plan, otherwise the last 7 days (same as the knowledge graph). */
  weeklySets: number;
  /** On a plan: the sets this plan week prescribes for the muscle, and which week it is. */
  planWeek?: { planned: number; week: number };
  /** Personal weekly target from the knowledge graph, when it tracks this muscle. */
  target?: [number, number];
  /** Hard sets in each of the last 8 weeks, oldest first. */
  setsByWeek: WeeklySets[];
  /** Strength index per week the muscle was trained (100 = first week), oldest first. */
  strengthIndex: TrendPoint[];
  /** Travel Bridge windows where the muscle stayed trained via substitute tools while anchor lifts paused. */
  bridgeBands?: { startDate: string; endDate: string; label: string }[];
  /** Exercises whose main muscle this is (the lifts that show its strength). */
  exercises: string[];
  /**
   * Strength as the lifts that primarily train this muscle, each with its own estimated max per
   * session (most-trained first). Secondary muscles never count: a leg curl is not calf strength.
   */
  strengthLifts: StrengthLift[];
  /** Tape measurement for the muscle, when logged. */
  measurement?: { label: string; points: TrendPoint[] };
  lastTrained?: string;
  summary: string;
}



function measurementSeries(key: string, biometrics: BiometricLog[]): MuscleProgress['measurement'] {
  const tape = TAPE[key];
  if (!tape) return undefined;
  const points: TrendPoint[] = [];
  for (const b of [...biometrics].sort((a, c) => a.date.localeCompare(c.date))) {
    for (const group of tape.fields) {
      const values = group.map((f) => b[f]).filter((v): v is number => typeof v === 'number' && v > 0);
      if (values.length) {
        points.push({ date: b.date, value: Math.round((values.reduce((a, v) => a + v, 0) / values.length) * 10) / 10 });
        break;
      }
    }
  }
  return points.length ? { label: tape.label, points } : undefined;
}

/** "16/11" this year, "10/12/25" for another year (never a bare date that reads as the future). */
const fmtDate = (date: string, today: string = localDateString()) => {
  const [y, m, d] = date.split('-');
  return y === today.slice(0, 4) ? `${d}/${m}` : `${d}/${m}/${y.slice(2)}`;
};

export function buildMuscleProgress(input: {
  workouts: WorkoutSession[];
  exerciseCatalog: ExerciseDefinition[];
  biometrics: BiometricLog[];
  knowledgeGraph?: AthleteKnowledgeGraph;
  bodyweightKg: number;
  /** Formats centimetres in the athlete's unit. */
  formatLength?: (cm: number) => string;
  now?: number;
  weeks?: number;
  /** On a plan: week 1 to the current week of this run (storage.ts planWeekHistory); bars then read in plan weeks. */
  planWeeks?: PlanWeekHistoryEntry[];
}): MuscleProgress[] {
  const now = input.now ?? Date.now();
  const weeks = input.weeks ?? 8;
  const formatLength = input.formatLength ?? ((cm: number) => `${cm} cm`);
  const done = input.workouts.filter((w) => w.completed).sort((a, b) => getWorkoutCompletedAt(a) - getWorkoutCompletedAt(b));
  const catalog = new Map(input.exerciseCatalog.map((e) => [e.id, e]));
  const bwLookup = buildBodyweightEmaLookup(input.biometrics);
  const bwForDate = (date: string) => (input.biometrics.length > 0 ? bwLookup(date, 0) : input.bodyweightKg);

  // 7-day windows ending today, matching the weekly count used everywhere else.
  const windows = Array.from({ length: weeks }, (_, i) => {
    const end = now - (weeks - 1 - i) * 7 * DAY;
    return { from: localDateString(new Date(end - 7 * DAY)), to: localDateString(new Date(end)) };
  });
  const setsPerWindow = windows.map((w) => muscleSetsBetween(done, input.exerciseCatalog, w.from, w.to));
  const toolVolPerWindow = windows.map((w) =>
    calculateFractionalVolumeByEquipment(done, input.exerciseCatalog, {
      fromDate: w.from,
      toDate: w.to,
      maxRir: HARD_SET_MAX_RIR,
    })
  );

  // Plan weeks, with each week's sets split by tool, when on a plan.
  const planToolVol = input.planWeeks?.map((w) =>
    calculateFractionalVolumeByEquipment(w.sessions, input.exerciseCatalog, { maxRir: HARD_SET_MAX_RIR })
  );

  return MUSCLES.flatMap(({ key, group }) => {
    // Strength comes only from exercises whose main muscle this is (secondary muscles get sets, not strength).
    const weightOf = (exerciseId: string): number => {
      const def = catalog.get(exerciseId);
      if (!def) return 0;
      return muscleKeysFor(def.primaryMuscle).includes(key) ? 1 : 0;
    };

    // Each primary lift's best estimated max per session.
    const liftPoints = new Map<string, Map<string, number>>();
    for (const w of done) {
      const sessionBw = bwForDate(w.date);
      for (const ex of w.exercises) {
        if (weightOf(ex.exerciseId) === 0 || isTimedExercise(ex)) continue;
        const usesBw = ex.equipment === 'bodyweight' || ex.equipment === 'weighted_bodyweight' || Boolean(ex.isWeightedCalisthenic);
        if (usesBw && sessionBw <= 0) continue;
        const e = bestSessionE1rmKg(ex, sessionBw, { maxReps: MAX_STRENGTH_REPS });
        if (e <= 0) continue;
        const byDate = liftPoints.get(ex.exerciseId) ?? new Map<string, number>();
        byDate.set(w.date, Math.max(byDate.get(w.date) ?? 0, Math.round(e * 10) / 10));
        liftPoints.set(ex.exerciseId, byDate);
      }
    }
    const strengthLifts: StrengthLift[] = [...liftPoints.entries()]
      .map(([exerciseId, byDate]) => ({
        exerciseId,
        name: catalog.get(exerciseId)?.name ?? exerciseId,
        points: [...byDate.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([date, value]) => ({ date, value })),
      }))
      .sort((a, b) => b.points.length - a.points.length || a.name.localeCompare(b.name));

    // Strength index, chain-linked week to week (non-overlapping 7-day windows over all history).
    const firstAt = done.length ? getWorkoutCompletedAt(done[0]) : now;
    const windowCount = Math.max(1, Math.ceil((now - firstAt) / (7 * DAY)) + 1);
    const latest = new Map<string, number>();
    const used = new Map<string, number>();
    const strengthIndex: TrendPoint[] = [];
    let index = 100;
    let lastTrained: string | undefined;
    for (let i = windowCount - 1; i >= 0; i--) {
      const end = now - i * 7 * DAY;
      const start = end - 7 * DAY;
      const inWindow = done.filter((w) => {
        const t = getWorkoutCompletedAt(w);
        return t > start && t <= end;
      });
      const best = new Map<string, number>();
      let lastDate: string | undefined;
      for (const w of inWindow) {
        const sessionBw = bwForDate(w.date);
        for (const ex of w.exercises) {
          if (weightOf(ex.exerciseId) === 0 || isTimedExercise(ex)) continue;
          const usesBw =
            ex.equipment === 'bodyweight' || ex.equipment === 'weighted_bodyweight' || Boolean(ex.isWeightedCalisthenic);
          if (usesBw && sessionBw <= 0) continue;
          const e = bestSessionE1rmKg(ex, sessionBw, { maxReps: MAX_STRENGTH_REPS });
          if (e <= 0) continue;
          best.set(ex.exerciseId, Math.max(best.get(ex.exerciseId) ?? 0, e));
          lastDate = w.date;
        }
      }
      if (!best.size) continue;
      let weighted = 0;
      let weights = 0;
      for (const [id, e] of best) {
        const prev = latest.get(id);
        if (prev && prev > 0) {
          weighted += weightOf(id) * (e / prev);
          weights += weightOf(id);
        }
        latest.set(id, e);
        if (!used.has(id)) used.set(id, weightOf(id));
      }
      if (weights > 0) index = index * (weighted / weights);
      strengthIndex.push({ date: lastDate!, value: Math.round(index * 10) / 10 });
      lastTrained = lastDate;
    }

    // On a plan, history reads in plan weeks (logged against each week's plan); otherwise 7-day windows.
    const setsByWeek: WeeklySets[] = input.planWeeks
      ? input.planWeeks.map((w, i) => ({
          date: w.endDate,
          label: `Week ${w.week}`,
          planned: w.plannedSets[key] ?? 0,
          sets: w.loggedSets[key]?.total ?? 0,
          byTool: planToolVol?.[i]?.[key]?.byTool,
        }))
      : windows.map((w, i) => ({
          date: w.to,
          sets: setsPerWindow[i][key] ?? 0,
          byTool: toolVolPerWindow[i][key]?.byTool,
        }));
    // On a plan, "this week" is the plan week (knowledge graph, storage.ts activePlanWeekVolume), the
    // same figure as the Program page and the coach; the history bars stay 7-day windows.
    const kgProfile = input.knowledgeGraph?.muscleProfiles.find((m) => m.muscleKey === key);
    const weeklySets = kgProfile?.planWeek !== undefined ? kgProfile.weeklySets : setsByWeek[setsByWeek.length - 1]?.sets ?? 0;

    // Detect Travel Bridge weeks for the muscle's primary barbell anchor exercise
    const primaryBarbellAnchor = [...used.entries()]
      .filter(([, w]) => w >= 1)
      .map(([id]) => catalog.get(id))
      .find((def) => def && def.equipment === 'barbell');
    const bridgeBands = primaryBarbellAnchor
      ? classifyTravelBridgeWeeks({
          anchorExerciseId: primaryBarbellAnchor.id,
          workouts: done,
          exerciseCatalog: input.exerciseCatalog,
          weekWindows: windows.map((w) => ({ start: w.from, end: w.to })),
        })
          .filter((bw) => bw.status === 'BRIDGE_WEEK')
          .map((bw) => ({
            startDate: bw.weekStart,
            endDate: bw.weekEnd,
            label:
              bw.substituteExerciseNames.length > 0
                ? `Travel Bridge (${bw.substituteExerciseNames[0]})`
                : 'Travel Bridge',
          }))
      : [];
    const measurement = measurementSeries(key, input.biometrics);
    // Skip muscles with no real training: no strength data and under one set (stray helper credit).
    const totalSets = setsByWeek.reduce((a, w) => a + w.sets, 0);
    if (!strengthIndex.length && !strengthLifts.length && totalSets < 1 && !measurement) return [];

    const profile = input.knowledgeGraph?.muscleProfiles.find((m) => m.muscleKey === key);
    const target = profile?.personalizedMav;
    // One name per muscle everywhere (recovery.ts MUSCLE_FRIENDLY_NAMES), as on Program and in the coach.
    const label = MUSCLE_FRIENDLY_NAMES[group] ?? profile?.displayName ?? group;
    const exercises = [...used.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([id]) => catalog.get(id)?.name ?? id);

    const planWeek =
      kgProfile?.planWeek !== undefined && kgProfile.plannedSets !== undefined ? { planned: kgProfile.plannedSets, week: kgProfile.planWeek } : undefined;
    const summary = buildMuscleSummary(weeklySets, target, planWeek, strengthLifts, measurement, formatLength);

    return [
      {
        key,
        label,
        weeklySets,
        target,
        ...(planWeek ? { planWeek } : {}),
        setsByWeek,
        strengthIndex,
        ...(bridgeBands.length > 0 ? { bridgeBands } : {}),
        exercises,
        strengthLifts,
        measurement,
        lastTrained,
        summary,
      },
    ];
  });
}

function buildMuscleSummary(
  weeklySets: number,
  target: [number, number] | undefined,
  planWeek: { planned: number; week: number } | undefined,
  strengthLifts: StrengthLift[],
  measurement: MuscleProgress['measurement'] | undefined,
  formatLength: (cm: number) => string,
): string {
  const parts: string[] = [];
  const setsText = Number.isInteger(weeklySets) ? `${weeklySets}` : weeklySets.toFixed(1);
  if (planWeek && planWeek.planned > 0) {
    parts.push(`${setsText} of ${planWeek.planned} planned sets in week ${planWeek.week}${target ? `; the usual range is ${target[0]}–${target[1]}` : ''}.`);
  } else if (target) {
    const status = weeklySets < target[0] ? 'below' : weeklySets > target[1] ? 'above' : 'within';
    parts.push(`${setsText} hard sets this week, ${status} your ${target[0]}–${target[1]} target.`);
  } else {
    parts.push(`${setsText} hard sets this week.`);
  }
  // Strength: the main lift that trains it (most sessions), in its own terms.
  const main = strengthLifts.find((l) => l.points.length >= 2) ?? strengthLifts[0];
  if (main && main.points.length >= 2) {
    const first = main.points[0];
    const last = main.points[main.points.length - 1];
    const change = first.value > 0 ? Math.round((last.value / first.value - 1) * 100) : 0;
    parts.push(
      change === 0
        ? `${main.name} has held steady since ${fmtDate(first.date)}.`
        : `${main.name} is ${change > 0 ? 'up' : 'down'} ${Math.abs(change)}% since ${fmtDate(first.date)}.`
    );
  } else if (main) {
    parts.push(`${main.name} is logged once; its trend appears after the next session.`);
  }
  if (measurement && measurement.points.length >= 2) {
    const first = measurement.points[0].value;
    const last = measurement.points[measurement.points.length - 1].value;
    const diff = Math.round((last - first) * 10) / 10;
    parts.push(
      diff === 0
        ? `${measurement.label} measurement unchanged at ${formatLength(last)}.`
        : `${measurement.label} measurement ${diff > 0 ? 'up' : 'down'} ${formatLength(Math.abs(diff))}.`
    );
  }
  return parts.join(' ');
}

/** Filters a MuscleProgress card's series and summary to the chosen timeline without fabricating data. */
export function filterMuscleProgressByTimeline(
  progress: MuscleProgress,
  timeline: ChartTimeline,
  formatLength: (cm: number) => string,
  today = localDateString(),
): MuscleProgress {
  const cutoff = timelineCutoffDate(timeline, today);
  const meta = getTimelineMeta(timeline);
  const setsByWeek = progress.setsByWeek.slice(-meta.weeks);
  const rawStrength = progress.strengthIndex.filter((p) => p.date >= cutoff);
  const strengthIndex =
    rawStrength.length >= 2
      ? rebaseIndexSeries(rawStrength)
      : rawStrength.length === 1
      ? [{ date: rawStrength[0].date, value: 100 }]
      : [];
  const measurement = progress.measurement
    ? {
        ...progress.measurement,
        points: progress.measurement.points.filter((p) => p.date >= cutoff),
      }
    : undefined;

  const bridgeBands = progress.bridgeBands?.filter((b) => b.endDate >= cutoff);
  const strengthLifts = progress.strengthLifts
    .map((l) => ({ ...l, points: l.points.filter((p) => p.date >= cutoff) }))
    .filter((l) => l.points.length > 0);

  return {
    ...progress,
    setsByWeek,
    strengthIndex,
    ...(bridgeBands && bridgeBands.length > 0 ? { bridgeBands } : { bridgeBands: undefined }),
    measurement,
    strengthLifts,
    summary: buildMuscleSummary(progress.weeklySets, progress.target, progress.planWeek, strengthLifts, measurement, formatLength),
  };
}

/** Muscle names that take "is"/"has" ("your chest has"); the rest are plural ("your calves have"). */
const SINGULAR_MUSCLES = new Set(['Chest', 'Back', 'Core']);

/** Whole-percent change in a muscle's main lift (the same lift and rounding as its card), if it has a trend. */
export function mainLiftChangePct(m: MuscleProgress): number | undefined {
  const main = m.strengthLifts.find((l) => l.points.length >= 2);
  if (!main) return undefined;
  const first = main.points[0].value;
  const last = main.points[main.points.length - 1].value;
  return first > 0 ? Math.round((last / first - 1) * 100) : undefined;
}

/**
 * Two lines that say what the muscle group cards below show, so the athlete doesn't have to read
 * each one: line 1 is this week's sets across muscles (plan week, else the usual range), line 2
 * which muscles are getting stronger or slipping, from each muscle's main lift. Facts only.
 */
export function buildMuscleGroupsSummary(muscles: MuscleProgress[]): string {
  if (!muscles.length) return 'No workout finished yet.\nEach muscle shows its weekly hard sets, strength and size from your first workout.';
  const name = (m: MuscleProgress) => m.label.toLowerCase();
  const verb = (list: MuscleProgress[], singular: string, plural: string) =>
    list.length === 1 && SINGULAR_MUSCLES.has(list[0].key) ? singular : plural;

  let line1: string;
  const onPlan = muscles.filter((m) => m.planWeek && m.planWeek.planned > 0);
  const tracked = muscles.filter((m) => m.target);
  if (onPlan.length) {
    const week = onPlan[0].planWeek!.week;
    const left = onPlan
      .filter((m) => m.weeklySets < m.planWeek!.planned)
      .sort((a, b) => b.planWeek!.planned - b.weeklySets - (a.planWeek!.planned - a.weeklySets));
    if (!left.length) line1 = `Every muscle has had its planned sets for week ${week}.`;
    else {
      const most = left.slice(0, 2);
      const reached = onPlan.length - left.length;
      line1 = `${reached} of ${onPlan.length} muscles ${reached === 1 ? 'has had its' : 'have had their'} planned sets for week ${week}; your ${listAnd(most.map(name))} ${verb(most, 'has', 'have')} the most to go.`;
    }
  } else if (tracked.length) {
    const below = tracked
      .filter((m) => m.weeklySets < m.target![0])
      .sort((a, b) => b.target![0] - b.weeklySets - (a.target![0] - a.weeklySets));
    const inRange = tracked.filter((m) => m.weeklySets >= m.target![0] && m.weeklySets <= m.target![1]);
    if (!below.length) line1 = `Every muscle is at or above its usual weekly sets.`;
    else {
      const most = below.slice(0, 2);
      line1 = `${inRange.length} of ${tracked.length} muscles ${inRange.length === 1 ? 'is in its' : 'are in their'} usual weekly range; your ${listAnd(most.map(name))} ${verb(most, 'is', 'are')} furthest below.`;
    }
  } else {
    const top = [...muscles].sort((a, b) => b.weeklySets - a.weeklySets).filter((m) => m.weeklySets > 0).slice(0, 3);
    line1 = top.length
      ? `Your ${listAnd(top.map(name))} got the most hard sets this week.`
      : 'No hard sets logged this week.';
  }

  const withTrend = muscles.map((m) => ({ m, pct: mainLiftChangePct(m) })).filter((x): x is { m: MuscleProgress; pct: number } => x.pct !== undefined);
  const rising = withTrend.filter((x) => x.pct > 0).sort((a, b) => b.pct - a.pct).map((x) => x.m);
  const slipping = withTrend.filter((x) => x.pct < 0).sort((a, b) => a.pct - b.pct).map((x) => x.m);
  let line2: string;
  if (!withTrend.length) line2 = 'Your first sessions set each muscle\'s starting strength.';
  else if (rising.length && slipping.length)
    line2 = `Strength is rising in your ${listAnd(rising.slice(0, 3).map(name))}, and slipping in your ${listAnd(slipping.slice(0, 2).map(name))}.`;
  else if (rising.length)
    line2 = rising.length === withTrend.length && rising.length > 3
      ? 'Strength is rising in every muscle you have trained more than once.'
      : `Strength is rising in your ${listAnd(rising.slice(0, 3).map(name))}${withTrend.length > rising.length ? ', and holding in the rest' : ''}.`;
  else if (slipping.length)
    line2 = `Strength is slipping in your ${listAnd(slipping.slice(0, 3).map(name))}${withTrend.length > slipping.length ? ', and holding in the rest' : ''}.`;
  else line2 = 'Strength is holding steady in every muscle with a trend.';
  return `${line1}\n${line2}`;
}
