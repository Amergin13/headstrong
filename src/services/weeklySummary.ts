import { lighterBlockWeek } from '../engine/periodization';
import { bestSessionE1rmKg, estimatedMaxChange } from '../engine/e1rm';
import { buildPlanOverview, describePlanWeek, planWorkoutLabel } from '../engine/muscleBuildingProgram';
import { standardsAge } from '../engine/strengthStandards';
import { isPlanProgram, resolveActivePlan } from '../engine/trainingPlans';
import type { ActivityLog } from '../engine/activeDays';
import type { BiometricLog, ExerciseDefinition, UserProfile, WorkoutSession } from '../engine/types';
import { localDateOffset, localDateString, parseLocalDate, formatShortDate, weekStart } from '../utils/date';
import { formatSentenceCase, plural } from '../utils/typography';
import { WEEKLY_GOAL_ID } from './athleteGoals';
import { knowledgeGraphFor, type AthleteKnowledgeGraph } from '../engine/knowledgeGraph';
import { buildProgramWeeklyMuscleVolumes, weekMuscleZone, weeklyMuscleSummary } from './exerciseDetails';
import { buildMovementStandards, MOVEMENT_ORDER } from './movementStandards';
import { liftDaysOf, plannedDayLabel, upcomingTrainingDates, weekChangesFor } from './sessionSchedule';
import { plannedWeeklyMuscleSets, sessionPlanWeekSets } from './storage';
import { isLoggedWorkingSet } from '../engine/sets';
import { personalBestsIn } from './workoutFinish';

/**
 * The Week in review (H1-19): once a week, the week that just ended, each number from its own source so it matches
 * every other card. Weeks run Monday to Sunday, like the weekly workouts goal. One object feeds the Program card, the
 * Week in review screen and the coach, so they never disagree.
 *   1. Consistency: weeks in a row at the weekly goal, or how many of the week's workouts were done; hard sets logged
 *      and the change on the week before.
 *   2. Personal bests and new strength levels (the finish screen's rules), each lift's estimated max rise; in a week
 *      with none and a missed workout, the main lifts that kept their estimated max. Never a claim the log doesn't show.
 *   3. Over the weeks: hard sets each week of the block, the muscles on target (as the This week card judges them),
 *      the phase, and the weight pace when weighed.
 *   4. Next: the muscles below target and the next workout, by the Program page's phase name.
 * It shows from Sunday evening to Monday noon (`weeklySummaryWeek`); a week with no workouts gets a quiet card and no
 * notification (nativeReminders.ts).
 */

/** The summary shows from 6 PM on Sunday… */
export const WEEKLY_SUMMARY_FROM_HOUR = 18;
/** …until noon on Monday. */
export const WEEKLY_SUMMARY_UNTIL_HOUR = 12;
/** Its notification on the Android app: 6:30 PM on Sunday. */
export const WEEKLY_SUMMARY_NOTIFY_AT = { hour: 18, minute: 30 } as const;

export interface WeekRecord {
  /** A personal best set, a new strength level, an estimated max rise, or a main lift that kept its estimated max. */
  kind: 'best' | 'level' | 'rise' | 'kept';
  /** "Incline dumbbell press", "Chin-up". */
  name: string;
  /** The figure: "26 kg × 9", "Novice IV", "81.8 kg". */
  value: string;
  /** What it is: "Personal best", "New strength level", "Estimated max up 2.1 kg", "Estimated max kept". */
  detail: string;
}

export interface WeekTrendPoint {
  /** "This week", or the week's Monday ("Nov 30"). */
  label: string;
  hardSets: number;
  current: boolean;
}

export interface WeeklySummary {
  /** The Monday the summarised week starts on. */
  weekStart: string;
  /** "Week 3 in review", or "Week in review" off a plan week. */
  title: string;
  /** "Dec 7–13". */
  dates: string;
  /** "4 weeks in a row" when the weekly goal was hit, else "3 of 4 workouts done". */
  headline: string;
  /** The card's one line under the headline: "42 hard sets · 2 personal bests" (with the workouts under a streak headline). */
  cardLine: string;
  workoutsDone: number;
  workoutsPlanned: number;
  /** Completed working sets logged this week. */
  hardSets: number;
  /** Against the week before, when it had a workout. */
  hardSetsChange?: number;
  /** "9 of 11 muscles hit their weekly hard-set target." (or the lighter-week line). */
  musclesLine?: string;
  /** "Side shoulders and back were below target." */
  belowTargetLine?: string;
  records: WeekRecord[];
  /** The block so far, one point a week, when there are at least 2. */
  trend: WeekTrendPoint[];
  /** "Week 3 of 6: stack hard sets." */
  phaseLine?: string;
  /** The Main goal card's weight pace, after a weigh-in. */
  paceLine?: string;
  /** "Next: week 4, stack hard sets. Upper body A is next (Mon, Dec 14)." */
  next?: string;
}

/** The Monday of the week the summary is about, while it shows (Sunday 6 PM to Monday noon); otherwise undefined. */
export function weeklySummaryWeek(now: Date = new Date()): string | undefined {
  const today = localDateString(now);
  if (now.getDay() === 0 && now.getHours() >= WEEKLY_SUMMARY_FROM_HOUR) return weekStart(today);
  if (now.getDay() === 1 && now.getHours() < WEEKLY_SUMMARY_UNTIL_HOUR) return weekStart(localDateOffset(-1, now));
  return undefined;
}

/** "Dec 7–13", or "Nov 30–Dec 6" across a month. */
function weekRange(start: string): string {
  const end = localDateOffset(6, parseLocalDate(start));
  const a = formatShortDate(start);
  const b = formatShortDate(end);
  return a.split(' ')[0] === b.split(' ')[0] ? `${a}–${b.split(' ')[1]}` : `${a}–${b}`;
}

const hardSetsIn = (ws: WorkoutSession[]): number =>
  ws.reduce((n, w) => n + w.exercises.reduce((m, ex) => m + ex.sets.filter((st) => isLoggedWorkingSet(st)).length, 0), 0);

/** How many weeks back the trend reaches (a 6-week plan's block). */
const TREND_WEEKS = 6;

export function buildWeeklySummary(input: {
  profile: UserProfile;
  workouts: WorkoutSession[];
  exerciseCatalog: ExerciseDefinition[];
  biometrics: BiometricLog[];
  activities?: ActivityLog[];
  /** 7-day average bodyweight (estimated max of bodyweight lifts; strength levels only after a weigh-in). */
  bodyweightKg: number;
  formatWeight: (kg: number) => string;
  /** The app's graph (its goals give the weekly workouts goal); built here when absent. */
  knowledgeGraph?: AthleteKnowledgeGraph;
  /** The week to summarise (its Monday); defaults to the one showing now. */
  week?: string;
  now?: Date;
}): WeeklySummary | undefined {
  const now = input.now ?? new Date();
  const ws = input.week ?? weeklySummaryWeek(now);
  if (!ws) return undefined;
  const { profile, workouts, exerciseCatalog, formatWeight } = input;
  if (!isPlanProgram(profile.programType)) return undefined;
  const plan = resolveActivePlan(profile);
  if (plan.templates.length === 0) return undefined;
  const weekOf = (monday: string) => {
    const end = localDateOffset(6, parseLocalDate(monday));
    return done.filter((w) => w.date >= monday && w.date <= end).sort((a, b) => a.date.localeCompare(b.date));
  };
  const done = workouts.filter((w) => w.completed);
  const inWeek = weekOf(ws);
  const before = done.filter((w) => w.date < ws);
  const planWeekOf = (w: WorkoutSession) =>
    w.planId === plan.id && w.programWorkoutNumber ? plan.templates.find((t) => t.workoutNumber === w.programWorkoutNumber)?.week : undefined;

  // 1. Consistency, from the weekly workouts goal (workouts and active days, Monday to Sunday). On Monday morning the
  // new week is unfinished, so the goal's run of weeks ends with the summarised one.
  const graph = knowledgeGraphFor(input.knowledgeGraph, workouts, input.biometrics, exerciseCatalog, profile, {}, input.activities ?? []);
  const weekly = graph.goals.find((g) => g.id === WEEKLY_GOAL_ID);
  const measure = weekly?.measure.type === 'frequency' ? weekly.measure : undefined;
  const perWeek = measure?.perWeek ?? plan.workoutsPerWeek;
  const sessions = measure?.weeks.find((w) => w.start === ws)?.sessions ?? inWeek.length;
  const streak = sessions >= perWeek ? measure?.streakWeeks ?? 0 : 0;
  // A run of weeks means every workout was done, so it needs no count beside it.
  const headline = streak >= 2 ? `${plural(streak, 'week')} in a row` : sessions === 0 ? 'No workouts this week' : `${sessions} of ${perWeek} workouts done`;
  const hardSets = hardSetsIn(inWeek);
  const lastWeek = weekOf(localDateOffset(-7, parseLocalDate(ws)));
  const hardSetsChange = lastWeek.length > 0 && inWeek.length > 0 ? hardSets - hardSetsIn(lastWeek) : undefined;

  // 2. Personal bests, new levels, estimated max rises; or the main lifts that kept their estimated max.
  const records = weekRecords({ inWeek, before, input, missed: perWeek - sessions, formatWeight });
  const bests = records.filter((r) => r.kind === 'best').length;
  const levels = records.filter((r) => r.kind === 'level').length;

  // 3. The muscles on target in the plan week of the week's last plan workout, judged as the This week card judges them.
  const lastPlanWorkout = [...inWeek].reverse().find((w) => planWeekOf(w) !== undefined);
  const planWeek = lastPlanWorkout ? sessionPlanWeekSets(lastPlanWorkout, workouts, exerciseCatalog) : undefined;
  let musclesLine: string | undefined;
  let belowTargetLine: string | undefined;
  let phaseLine: string | undefined;
  if (planWeek) {
    const phase = plan.phases.find((p) => planWeek.week >= p.weeks[0] && planWeek.week <= p.weeks[1]);
    const muscles = buildProgramWeeklyMuscleVolumes({
      workouts,
      exerciseCatalog,
      goalPhase: profile.goalPhase,
      experienceLevel: profile.experienceLevel,
      planWeek: {
        planName: plan.name,
        week: planWeek.week,
        blockPhase: phase?.blockPhase,
        lighterWeek: plan.followsBlock ? lighterBlockWeek(planWeek.week) : phase?.blockPhase === 'realisation' ? 'deload' : undefined,
        plannedSets: plannedWeeklyMuscleSets(plan.templates.filter((t) => t.week === planWeek.week), exerciseCatalog),
        loggedSets: planWeek.loggedSets,
        anchored: true,
      },
    }).filter((m) => (m.planned ?? 0) > 0);
    const lighter = plan.followsBlock ? lighterBlockWeek(planWeek.week) : phase?.blockPhase === 'realisation' ? 'deload' : undefined;
    const lines = weeklyMuscleSummary(muscles, { lighterWeek: lighter, workoutsLeft: 0 });
    musclesLine = lines[0];
    if (!lighter && muscles.some((m) => weekMuscleZone(m) === 'too_few')) belowTargetLine = lines[1];
    const wk = describePlanWeek(plan, planWeek.week, false, profile.goalPhase);
    const job = wk.job ?? wk.label;
    const totalWeeks = Math.max(...plan.templates.map((t) => t.week));
    phaseLine = `Week ${planWeek.week} of ${totalWeeks}: ${job.charAt(0).toLowerCase()}${job.slice(1)}.`;
  }

  // Hard sets each calendar week, back to a week without workouts (at most a 6-week block). Calendar weeks, like the
  // total above, so the bars and the dates in the title agree even when a workout moved to another week.
  const trend: WeekTrendPoint[] = [];
  for (let i = 0; i < TREND_WEEKS; i++) {
    const monday = localDateOffset(-7 * i, parseLocalDate(ws));
    const week = weekOf(monday);
    if (week.length === 0 && i > 0) break;
    trend.unshift({ label: i === 0 ? 'This week' : formatShortDate(monday), hardSets: hardSetsIn(week), current: i === 0 });
  }

  // 4. Next: the next plan workout's week, by the Program page's phase name, and when it is.
  let next: string | undefined;
  const overview = buildPlanOverview(workouts, plan, input.activities ?? [], profile.planCycleStarts, profile.planStartWorkouts);
  const template = plan.templates.find((t) => t.workoutNumber === overview.nextWorkoutNumber);
  if (template) {
    const wk = describePlanWeek(plan, template.week, overview.calibrating && template.week === 1, profile.goalPhase);
    const job = wk.job ?? wk.label;
    const todayStr = localDateString(now);
    const nextMonday = localDateOffset(7, parseLocalDate(ws));
    const from = todayStr > nextMonday ? todayStr : nextMonday;
    const date = upcomingTrainingDates(liftDaysOf(profile), from, 1, weekChangesFor(profile.weekDayChanges, from))[0];
    const name = formatSentenceCase(planWorkoutLabel(template.title));
    // Mid-sentence: "(tomorrow)", "(today)", but "(Mon, Dec 28)".
    const dayLabel = date ? plannedDayLabel(date, todayStr) : '';
    const when = date ? ` (${dayLabel === 'Today' || dayLabel === 'Tomorrow' ? dayLabel.toLowerCase() : dayLabel})` : '';
    // A plan week that wasn't finished carries on: its next workout comes before the next week's.
    next =
      planWeek && template.week === planWeek.week
        ? `Week ${template.week} carries on: ${name} is next${when}.`
        : `Next: week ${template.week}, ${job.charAt(0).toLowerCase()}${job.slice(1)}. ${name} is next${when}.`;
  }

  // The workouts count only when the headline doesn't already say it.
  const cardParts = [...(streak >= 2 ? [`${sessions} of ${perWeek} workouts`] : []), plural(hardSets, 'hard set')];
  if (bests > 0) cardParts.push(plural(bests, 'personal best'));
  else if (levels > 0) cardParts.push(levels === 1 ? '1 new strength level' : `${levels} new strength levels`);

  return {
    weekStart: ws,
    title: planWeek ? `Week ${planWeek.week} in review` : 'Week in review',
    dates: weekRange(ws),
    headline,
    cardLine: inWeek.length > 0 ? cardParts.join(' · ') : 'Your next workout is ready when you are.',
    workoutsDone: sessions,
    workoutsPlanned: perWeek,
    hardSets,
    hardSetsChange,
    musclesLine,
    belowTargetLine,
    records,
    trend: trend.length >= 2 ? trend : [],
    phaseLine,
    paceLine: input.biometrics.some((b) => (b.bodyweightKg || 0) > 0) ? graph.planGoalStory?.paceLine : undefined,
    next,
  };
}

/** The coach's copy of the Week in review: the same facts, one per line. */
export function weeklySummaryFacts(s: WeeklySummary): string[] {
  const change = s.hardSetsChange === undefined ? '' : ` (${s.hardSetsChange >= 0 ? '+' : '−'}${Math.abs(s.hardSetsChange)} on the week before)`;
  return [
    `${s.title}, ${s.dates}: ${s.headline}.`,
    `${s.workoutsDone} of ${s.workoutsPlanned} workouts, ${plural(s.hardSets, 'hard set')}${change}.`,
    ...(s.musclesLine ? [s.musclesLine] : []),
    ...(s.belowTargetLine ? [s.belowTargetLine] : []),
    ...s.records.map((r) => `${formatSentenceCase(r.name)}: ${r.detail.charAt(0).toLowerCase()}${r.detail.slice(1)}, ${r.value}.`),
    ...(s.trend.length ? [`Hard sets by week: ${s.trend.map((t) => `${t.label} ${t.hardSets}`).join(', ')}.`] : []),
    ...(s.phaseLine ? [s.phaseLine] : []),
    ...(s.paceLine ? [s.paceLine] : []),
    ...(s.next ? [s.next] : []),
  ];
}

/**
 * The week's records: each exercise's personal best set (the sets celebrated as they were logged, as on the finish
 * screen), each new strength level, and each estimated max rise on the last workout before the week. With none of
 * these and a workout missed, the main lifts that kept their estimated max.
 */
function weekRecords(args: {
  inWeek: WorkoutSession[];
  before: WorkoutSession[];
  input: { profile: UserProfile; biometrics: BiometricLog[]; bodyweightKg: number };
  missed: number;
  formatWeight: (kg: number) => string;
}): WeekRecord[] {
  const { inWeek, before, input, formatWeight } = args;
  if (inWeek.length === 0) return [];
  const bw = input.bodyweightKg;
  const round = (kg: number) => Math.round(kg * 10) / 10;
  const records: WeekRecord[] = [];

  // Personal bests: each exercise's best celebrated set across the week.
  const bests = new Map<string, { weightKg: number; reps: number; isBodyweight: boolean }>();
  for (const w of inWeek) {
    for (const pb of personalBestsIn(w)) {
      const seen = bests.get(pb.exerciseName);
      if (!seen || pb.weightKg > seen.weightKg || (pb.weightKg === seen.weightKg && pb.reps > seen.reps)) bests.set(pb.exerciseName, pb);
    }
  }
  for (const [name, pb] of bests)
    records.push({ kind: 'best', name, value: pb.isBodyweight ? plural(pb.reps, 'rep') : `${formatWeight(pb.weightKg)} × ${pb.reps}`, detail: 'Personal best' });

  for (const up of strengthLevelUps({ before, added: inWeek, profile: input.profile, biometrics: input.biometrics, bodyweightKg: bw })) {
    records.push({ kind: 'level', name: up.movement, value: up.level, detail: 'New strength level' });
  }

  // Each exercise's best estimated max this week against its last workout before it.
  const main = new Set<string>(MOVEMENT_ORDER);
  const changes: Array<{ name: string; was: number; now: number; main: boolean }> = [];
  for (const w of inWeek) {
    for (const ex of w.exercises) {
      const nowBest = bestSessionE1rmKg(ex, bw);
      if (!(nowBest > 0)) continue;
      const last = before.filter((b) => b.exercises.some((e) => e.exerciseId === ex.exerciseId)).sort((a, b) => b.date.localeCompare(a.date))[0];
      const lastEx = last?.exercises.find((e) => e.exerciseId === ex.exerciseId);
      const was = lastEx ? bestSessionE1rmKg(lastEx, bw) : 0;
      if (!(was > 0)) continue;
      const seen = changes.find((c) => c.name === ex.name);
      if (seen) seen.now = Math.max(seen.now, nowBest);
      else changes.push({ name: ex.name, was, now: nowBest, main: main.has(ex.pillar ?? '') });
    }
  }
  const rises = changes.filter((c) => estimatedMaxChange(c.was, c.now) === 'up').sort((a, b) => b.now - b.was - (a.now - a.was));
  for (const r of rises.slice(0, 3)) records.push({ kind: 'rise', name: r.name, value: formatWeight(round(r.now)), detail: `Estimated max up ${formatWeight(round(r.now - r.was))}` });

  if (records.length === 0 && args.missed > 0) {
    const kept = changes.filter((c) => c.main && estimatedMaxChange(c.was, c.now) === 'steady').sort((a, b) => b.now - a.now).slice(0, 3);
    for (const k of kept) records.push({ kind: 'kept', name: k.name, value: formatWeight(round(k.now)), detail: 'Estimated max kept' });
  }
  return records;
}

/**
 * The main lifts that moved up a strength level with the `added` workouts ("Chin-up", "Novice IV"): the standards
 * with them against those without. Levels compare bodyweight, so none before a weigh-in. The Week in review and the
 * strength level notification (nativeReminders.ts, via strengthLevelUp) both use it.
 */
export function strengthLevelUps(input: {
  before: WorkoutSession[];
  added: WorkoutSession[];
  profile: Pick<UserProfile, 'gender' | 'age' | 'ageEntered'>;
  biometrics: BiometricLog[];
  bodyweightKg: number;
}): Array<{ movement: string; level: string }> {
  if (input.added.length === 0 || !input.biometrics.some((b) => (b.bodyweightKg || 0) > 0)) return [];
  const report = (ws: WorkoutSession[]) =>
    buildMovementStandards({ workouts: ws, biometrics: input.biometrics, bodyweightKg: input.bodyweightKg, gender: input.profile.gender, age: standardsAge(input.profile) });
  const was = report(input.before);
  const now = report([...input.before, ...input.added]);
  return now.levels
    .filter((l) => {
      const old = was.levels.find((o) => o.pillar === l.pillar);
      return l.logged && l.step !== undefined && old?.logged && old.step !== undefined && l.step > old.step && l.tier && l.subDivision;
    })
    .map((l) => ({ movement: l.standardName, level: `${l.tier} ${l.subDivision}` }));
}

/** The first of strengthLevelUps: one strength level notification at a time. */
export function strengthLevelUp(input: Parameters<typeof strengthLevelUps>[0]): { movement: string; level: string } | undefined {
  return strengthLevelUps(input)[0];
}
