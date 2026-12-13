import { bestSessionE1rmKg, estimatedMaxChange } from '../engine/e1rm';
import { buildPlanOverview, describePlanWeek, planWorkoutLabel } from '../engine/muscleBuildingProgram';
import { standardsAge } from '../engine/strengthStandards';
import { isPlanProgram, resolveActivePlan } from '../engine/trainingPlans';
import type { ActivityLog } from '../engine/activeDays';
import type { BiometricLog, ExerciseDefinition, UserProfile, WorkoutSession } from '../engine/types';
import { localDateOffset, localDateString, parseLocalDate, formatShortDate, weekStart } from '../utils/date';
import { formatSentenceCase, plural, sentenceCaseNamesInProse } from '../utils/typography';
import { WEEKLY_GOAL_ID } from './athleteGoals';
import { knowledgeGraphFor, type AthleteKnowledgeGraph } from '../engine/knowledgeGraph';
import { buildProgramWeeklyMuscleVolumes, weeklyMuscleSummary } from './exerciseDetails';
import { buildMovementStandards, MOVEMENT_ORDER } from './movementStandards';
import { plannedDayLabel, trainingDaysOf, upcomingTrainingDates, weekChangesFor } from './sessionSchedule';
import { plannedWeeklyMuscleSets, sessionPlanWeekSets } from './storage';

/**
 * The Weekly summary (H1-19): once a week, the week that just ended in four parts, each from the number's own
 * source so it matches every other card. Weeks run Monday to Sunday, like the weekly workouts goal.
 *   1. Consistency: weeks in a row at the weekly goal, or how many of the week's workouts were done.
 *   2. Weekly hard sets: the plan week's muscles that hit their target (weeklyMuscleSummary, as the This week card).
 *   3. One strength result: a new strength level, else the biggest estimated max rise, else (a short week) a main
 *      lift that kept its estimated max. Nothing when none of these is true: never a claim the log doesn't show.
 *   4. Next: the next plan week by the Program page's phase name, and the workout that comes first.
 * It shows from Sunday evening to Monday noon (`weeklySummaryWeek`); a week with no workouts gets a quiet card and no
 * notification (nativeReminders.ts).
 */

/** The summary shows from 6 PM on Sunday… */
export const WEEKLY_SUMMARY_FROM_HOUR = 18;
/** …until noon on Monday. */
export const WEEKLY_SUMMARY_UNTIL_HOUR = 12;
/** Its notification on the Android app: 6:30 PM on Sunday. */
export const WEEKLY_SUMMARY_NOTIFY_AT = { hour: 18, minute: 30 } as const;

export interface WeeklySummary {
  /** The Monday the summarised week starts on. */
  weekStart: string;
  /** "Week 3 · Dec 7–13" (the plan week of the week's last workout), or just the dates. */
  eyebrow: string;
  /** "4 weeks in a row" when the weekly goal was hit, else "3 of 4 workouts done". */
  headline: string;
  /** At most two sentences: the weekly hard sets, then one strength result (or the muscles below target). */
  lines: string[];
  /** "Next: week 4, stack hard sets. Upper body A is next (Mon, Dec 14)." */
  next?: string;
  workoutsDone: number;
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

/** An exercise name inside a sentence, as the rest of the app writes it ("your incline dumbbell press"). */
const inProse = (name: string): string => sentenceCaseNamesInProse(`, ${formatSentenceCase(name)}`, [formatSentenceCase(name)]).slice(2);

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
  const we = localDateOffset(6, parseLocalDate(ws));
  const done = workouts.filter((w) => w.completed);
  const inWeek = done.filter((w) => w.date >= ws && w.date <= we).sort((a, b) => a.date.localeCompare(b.date));
  const before = done.filter((w) => w.date < ws);

  // 1. Consistency, from the weekly workouts goal (workouts and active days, Monday to Sunday). On Monday morning the
  // new week is unfinished, so the goal's run of weeks ends with the summarised one.
  const graph = knowledgeGraphFor(input.knowledgeGraph, workouts, input.biometrics, exerciseCatalog, profile, {}, input.activities ?? []);
  const weekly = graph.goals.find((g) => g.id === WEEKLY_GOAL_ID);
  const measure = weekly?.measure.type === 'frequency' ? weekly.measure : undefined;
  const perWeek = measure?.perWeek ?? plan.workoutsPerWeek;
  const sessions = measure?.weeks.find((w) => w.start === ws)?.sessions ?? inWeek.length;
  const hit = sessions >= perWeek;
  const streak = hit ? measure?.streakWeeks ?? 0 : 0;
  // A run of weeks means every workout was done, so it needs no count beside it.
  const headline = streak >= 2 ? `${plural(streak, 'week')} in a row` : sessions === 0 ? 'No workouts this week' : `${sessions} of ${perWeek} workouts done`;
  // Two lines, as every card's summary (CoachSummaryText): the weekly hard sets, then the strength result, or the
  // muscles below target when there is none.
  let muscleLines: string[] = [];

  // 2. Weekly hard sets: the plan week of the week's last plan workout, judged as the This week card judges it.
  const lastPlanWorkout = [...inWeek].reverse().find((w) => w.planId === plan.id && w.programWorkoutNumber);
  const planWeek = lastPlanWorkout ? sessionPlanWeekSets(lastPlanWorkout, workouts, exerciseCatalog) : undefined;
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
        plannedSets: plannedWeeklyMuscleSets(plan.templates.filter((t) => t.week === planWeek.week), exerciseCatalog),
        loggedSets: planWeek.loggedSets,
        anchored: true,
      },
    }).filter((m) => (m.planned ?? 0) > 0);
    muscleLines = weeklyMuscleSummary(muscles, { lighterWeek: phase?.blockPhase === 'realisation', workoutsLeft: 0 });
  }

  // 3. One strength result.
  const strength = strengthResult({ inWeek, before, workouts, input, perWeek, sessions, formatWeight });
  const lines = (strength ? [muscleLines[0], strength] : muscleLines).filter((l): l is string => Boolean(l)).slice(0, 2);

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
    const date = upcomingTrainingDates(trainingDaysOf(profile.habitAnchor), from, 1, weekChangesFor(profile.weekDayChanges, from))[0];
    const name = formatSentenceCase(planWorkoutLabel(template.title));
    const when = date ? ` (${plannedDayLabel(date, todayStr)})` : '';
    // A plan week that wasn't finished carries on: its next workout comes before the next week's.
    next =
      planWeek && template.week === planWeek.week
        ? `Week ${template.week} carries on: ${name} is next${when}.`
        : `Next: week ${template.week}, ${job.charAt(0).toLowerCase()}${job.slice(1)}. ${name} is next${when}.`;
  }

  return {
    weekStart: ws,
    eyebrow: planWeek ? `Week ${planWeek.week} · ${weekRange(ws)}` : weekRange(ws),
    headline,
    lines,
    next,
    workoutsDone: inWeek.length,
  };
}

/** A new strength level this week; else the biggest estimated max rise on last time; else, in a short week, a main lift that kept its estimated max. */
function strengthResult(args: {
  inWeek: WorkoutSession[];
  before: WorkoutSession[];
  workouts: WorkoutSession[];
  input: { profile: UserProfile; biometrics: BiometricLog[]; bodyweightKg: number };
  perWeek: number;
  sessions: number;
  formatWeight: (kg: number) => string;
}): string | undefined {
  const { inWeek, before, input, formatWeight } = args;
  if (inWeek.length === 0) return undefined;
  const bw = input.bodyweightKg;

  // A new strength level: the standards with this week's workouts against those without.
  const up = strengthLevelUp({ before, added: inWeek, profile: input.profile, biometrics: input.biometrics, bodyweightKg: bw });
  if (up) return `${up.movement} reached ${up.level}.`;

  // Each exercise's best this week against its last workout before it.
  const main = new Set<string>(MOVEMENT_ORDER);
  const changes: Array<{ name: string; was: number; now: number; main: boolean }> = [];
  for (const w of inWeek) {
    for (const ex of w.exercises) {
      const nowBest = bestSessionE1rmKg(ex, bw);
      if (!(nowBest > 0)) continue;
      const last = [...args.before]
        .filter((b) => b.exercises.some((e) => e.exerciseId === ex.exerciseId))
        .sort((a, b) => b.date.localeCompare(a.date))[0];
      const lastEx = last?.exercises.find((e) => e.exerciseId === ex.exerciseId);
      const was = lastEx ? bestSessionE1rmKg(lastEx, bw) : 0;
      if (!(was > 0)) continue;
      const seen = changes.find((c) => c.name === ex.name);
      if (seen) seen.now = Math.max(seen.now, nowBest);
      else changes.push({ name: ex.name, was, now: nowBest, main: main.has(ex.pillar ?? '') });
    }
  }
  const rises = changes.filter((c) => estimatedMaxChange(c.was, c.now) === 'up').sort((a, b) => Number(b.main) - Number(a.main) || b.now - b.was - (a.now - a.was));
  if (rises[0]) {
    const r = rises[0];
    return `Your ${inProse(r.name)} estimated max went up ${formatWeight(Math.round((r.now - r.was) * 10) / 10)} to ${formatWeight(Math.round(r.now * 10) / 10)}.`;
  }
  const missed = args.perWeek - args.sessions;
  if (missed > 0) {
    const kept = changes.filter((c) => c.main && estimatedMaxChange(c.was, c.now) === 'steady').sort((a, b) => b.now - a.now)[0];
    if (kept) return `With ${plural(missed, 'workout')} missed, your ${inProse(kept.name)} estimated max is still ${formatWeight(Math.round(kept.now * 10) / 10)}.`;
  }
  return undefined;
}

/**
 * A main lift that moved up a strength level with the `added` workouts ("Chin-up", "Novice IV"): the standards with
 * them against those without. Levels compare bodyweight, so none before a weigh-in. The summary and the strength
 * level notification (nativeReminders.ts) both use it.
 */
export function strengthLevelUp(input: {
  before: WorkoutSession[];
  added: WorkoutSession[];
  profile: Pick<UserProfile, 'gender' | 'age' | 'ageEntered'>;
  biometrics: BiometricLog[];
  bodyweightKg: number;
}): { movement: string; level: string } | undefined {
  if (input.added.length === 0 || !input.biometrics.some((b) => (b.bodyweightKg || 0) > 0)) return undefined;
  const report = (ws: WorkoutSession[]) =>
    buildMovementStandards({ workouts: ws, biometrics: input.biometrics, bodyweightKg: input.bodyweightKg, gender: input.profile.gender, age: standardsAge(input.profile) });
  const was = report(input.before);
  const now = report([...input.before, ...input.added]);
  const up = now.levels.find((l) => {
    const old = was.levels.find((o) => o.pillar === l.pillar);
    return l.logged && l.step !== undefined && old?.logged && old.step !== undefined && l.step > old.step && l.tier && l.subDivision;
  });
  return up ? { movement: up.standardName, level: `${up.tier} ${up.subDivision}` } : undefined;
}
