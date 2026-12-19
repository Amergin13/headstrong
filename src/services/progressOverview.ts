/**
 * The Progress page's overview, built only from logged data: the goals shown as rings and their
 * summary, personal bests, lifetime and recent training totals, and the lean weight and
 * measurement views. Every figure comes from the function the detail screens use, so the overview
 * and the drill-ins agree.
 */
import { formatSentenceCase, sentenceCaseNamesInProse, stripThousandsCommas } from '../utils/typography';

/** An exercise name inside a sentence, as the rest of the app writes it: "on barbell Romanian deadlift". */
const nameInProse = (name: string): string => sentenceCaseNamesInProse(`, ${name}`, [name]).slice(2);
import type { GoalExpectationProfile, PlanGoalStory } from './athleteGoals';
import { runReadAloudQaGate } from '../engine/contentStrategy';
import { bestSessionE1rmKg, isTimedExercise } from '../engine/e1rm';
import { bodyweightOnDate } from '../engine/ema';
import { getWorkoutCompletedAt } from '../engine/recovery';
import { calculateSessionTonnage } from '../engine/wci';
import { BiometricLog, WorkoutSession } from '../engine/types';
import { AthleteGoal, CHOSEN_GOAL_ID, WEEKLY_GOAL_ID, activeGoals, repsAt } from './athleteGoals';
import { promptOnDeviceModel } from './onDeviceModel';
import {
  buildSummaryVoiceGuidelines,
  checkSummaryVoiceGuidelines,
  summaryClaimProblem,
  normalizeSummaryVoice,
} from './coachPersonalization';
import { coalesceAiGeneration, readCachedAiText, writeCachedAiText } from './aiGenerationCache';
import { mislabelledFigure, mismatchedWeightUnit, markPromptRejected, spelledNumberNotInFacts, wasPromptRejected } from './factChecks';
import { ProgressChart } from './progressSeries';
import { STANDARD_TEST_EXERCISE } from './storage';
import { LIFT_SHORT_NAME, type MovementLevel } from './movementStandards';
import { formatShortDate, localDateString, DAY_MS, workoutDay } from '../utils/date';
import { isLoggedWorkingSet as done, setWeightKg as weightOf, isStrengthSet } from '../engine/sets';


// ---------------------------------------------------------------------------------------------
// Personal bests
// ---------------------------------------------------------------------------------------------

export interface PersonalBest {
  exerciseId: string;
  exerciseName: string;
  /** Heaviest working set logged (0 for bodyweight-only work). */
  weightKg: number;
  /** Reps in that set; for bodyweight-only work, the most reps in a set. */
  reps: number;
  isBodyweight: boolean;
  /** When that set was logged (YYYY-MM-DD). */
  date: string;
  /** Best estimated one-rep max on this exercise; 0 for bodyweight-only work without a logged weight. */
  e1rmKg: number;
  /** Heaviest completed single-rep (1RM) working set logged on this exercise, when tested/imported. */
  bestOneRepMaxKg?: number;
  /** Date when `bestOneRepMaxKg` was logged (YYYY-MM-DD). */
  bestOneRepMaxDate?: string;
  /** True when `e1rmKg` includes bodyweight (weighted calisthenics). */
  includesBodyweight?: boolean;
  sessions: number;
}

/**
 * Each exercise's personal best: its heaviest logged working set (most reps at that weight), or the
 * most reps in a set for bodyweight-only work. Timed work (planks, carries, conditioning) has none.
 */
export function buildPersonalBests(
  workouts: WorkoutSession[],
  bodyweightKg?: number,
  biometrics?: BiometricLog[]
): PersonalBest[] {
  const bests = new Map<string, PersonalBest>();
  const ordered = workouts.filter((w) => w.completed).sort((a, b) => getWorkoutCompletedAt(a) - getWorkoutCompletedAt(b));
  const bwOn = bodyweightOnDate(biometrics, bodyweightKg ?? 0);
  for (const w of ordered) {
    const sessionBw = bwOn(w.date);
    for (const ex of w.exercises) {
      if (isTimedExercise(ex)) continue;
      const sets = ex.sets.filter(isStrengthSet);
      if (!sets.length) continue;
      const isCalisthenic =
        ex.equipment === 'bodyweight' || ex.equipment === 'weighted_bodyweight' || Boolean(ex.isWeightedCalisthenic);
      const entry: PersonalBest = bests.get(ex.exerciseId) ?? {
        exerciseId: ex.exerciseId,
        exerciseName: ex.name,
        weightKg: 0,
        reps: 0,
        isBodyweight: true,
        date: w.date,
        e1rmKg: 0,
        ...(isCalisthenic ? { includesBodyweight: true } : {}),
        sessions: 0,
      };
      entry.sessions += 1;
      entry.exerciseName = ex.name;
      for (const s of sets) {
        const kg = weightOf(s);
        const reps = s.actualReps ?? 0;
        const setDate = workoutDay(w);
        if (kg > entry.weightKg || (kg === entry.weightKg && reps > entry.reps)) {
          entry.weightKg = kg;
          entry.reps = reps;
          entry.date = setDate;
        }
        if (reps === 1 && kg > 0 && kg > (entry.bestOneRepMaxKg ?? 0)) {
          entry.bestOneRepMaxKg = kg;
          entry.bestOneRepMaxDate = setDate;
        }
      }
      // The session's best estimated max, from the one calculation every exercise card uses. Bodyweight
      // movements count only once real bodyweight is known.
      if (!isCalisthenic || sessionBw > 0) {
        const e = bestSessionE1rmKg(ex, sessionBw);
        if (e > entry.e1rmKg) entry.e1rmKg = e;
      }
      entry.isBodyweight = entry.weightKg <= 0;
      bests.set(ex.exerciseId, entry);
    }
  }
  return [...bests.values()].sort((a, b) => b.weightKg - a.weightKg || b.reps - a.reps || a.exerciseName.localeCompare(b.exerciseName));
}

/**
 * Three bests for the card: the standard bench, squat and deadlift when the athlete has logged
 * them, then their heaviest other lifts. Never a combined total.
 */
export function trophyCase(bests: PersonalBest[]): PersonalBest[] {
  const standardIds = [STANDARD_TEST_EXERCISE['Horizontal Push'], STANDARD_TEST_EXERCISE.Squat, STANDARD_TEST_EXERCISE.Hinge].filter(Boolean) as string[];
  const loaded = bests.filter((b) => !b.isBodyweight);
  const picked = standardIds.map((id) => loaded.find((b) => b.exerciseId === id)).filter((b): b is PersonalBest => Boolean(b));
  for (const b of loaded) {
    if (picked.length >= 3) break;
    if (!picked.includes(b)) picked.push(b);
  }
  for (const b of bests) {
    if (picked.length >= 3) break;
    if (!picked.includes(b)) picked.push(b);
  }
  return picked.slice(0, 3);
}

// ---------------------------------------------------------------------------------------------
// Lifetime and recent totals
// ---------------------------------------------------------------------------------------------

export const RECENT_DAYS = 30;

export interface TrainingTotals {
  /** Weight × reps over every completed working set (the same sum as each workout's volume). */
  volumeKg: number;
  reps: number;
  workouts: number;
}

/** Totals over all saved workouts, or only those finished in the last `days`. */
export function buildTrainingTotals(
  workouts: WorkoutSession[],
  days?: number,
  now = Date.now(),
  bodyweightKg: number = 0,
  biometrics?: BiometricLog[]
): TrainingTotals {
  const since = days ? now - days * DAY_MS : -Infinity;
  const bwLookup = bodyweightOnDate(biometrics, bodyweightKg);
  const totals: TrainingTotals = { volumeKg: 0, reps: 0, workouts: 0 };
  for (const w of workouts) {
    if (!w.completed || getWorkoutCompletedAt(w) < since) continue;
    totals.workouts += 1;
    totals.volumeKg += calculateSessionTonnage(w, bwLookup).tonnageKg;
    totals.reps += w.exercises.reduce(
      (n, ex) =>
        isTimedExercise(ex)
          ? n
          : n + ex.sets.filter(done).reduce((r, s) => r + (s.actualReps ?? 0), 0),
      0
    );
  }
  totals.volumeKg = Math.round(totals.volumeKg);
  return totals;
}

// ---------------------------------------------------------------------------------------------
// Goals: the three rings and their summary
// ---------------------------------------------------------------------------------------------

export type RingSegment = 'on' | 'off' | 'unknown';

export interface GoalRing {
  id: string;
  title: string;
  /** What the ring's centre shows: a count against its target ("3/4", "8/10"), never a percentage. */
  value: string;
  /** What the count is of, under the title: "reps at 80 kg", "5 weeks in a row". */
  caption: string;
  /** The goal's own count: sessions this week (or metric segments), one segment each ('unknown' = not measured yet). On the weekly goal it is the inner ring. */
  segments: RingSegment[];
  /** Weekly goal only, the middle ring: the last 4 weeks, one segment each. */
  weeks?: RingSegment[];
  /** Weekly goal only, the outer ring: the last 12 months, one segment each. */
  months?: RingSegment[];
  /** Nothing logged for this goal yet: the ring is drawn dimmed. */
  empty: boolean;
  detail: string;
}

/** A count drawn as segments reads well up to about this many; beyond it, segments stand for equal shares. */
const MAX_SEGMENTS = 20;
/** Habit-formation benchmark referenced in the goal detail copy. */
export const HABIT_WEEKS = 6;
/** Middle ring on the weekly goal: the 4 weeks in the month. */
export const MONTH_WEEKS = 4;
/** Outer ring on the weekly goal: the 12 months in the year. */
export const YEAR_MONTHS = 12;

function countSegments(current: number, target: number): RingSegment[] {
  const total = Math.max(1, Math.min(MAX_SEGMENTS, Math.round(target)));
  const raw = Math.round((current / Math.max(1, target)) * total);
  const filled = current >= target ? total : Math.max(0, Math.min(total - 1, raw));
  return Array.from({ length: total }, (_, i) => (i < filled ? 'on' : 'off'));
}

/** The strength level among the athlete's goals: the lift they follow, else the one nearest its next level. */
export function closestStrengthGoal(goals: AthleteGoal[]): AthleteGoal | undefined {
  return activeGoals(goals).find((g) => g.id.startsWith('strength-'));
}

const compactSteps = (steps: number): string => {
  if (steps <= 0) return '0';
  if (steps < 1000) return `${Math.round(steps)}`;
  return `${Math.round(steps / 100) / 10}k`.replace(/\.0k$/, 'k');
};

/** One goal as a ring: a count against its target in the centre, and what it counts beneath. */
function ringFor(goal: AthleteGoal, formatWeight: (kg: number) => string): GoalRing {
  const m = goal.measure;
  const base = { id: goal.id, title: goal.title, detail: goal.detail, empty: false };
  if (m.type === 'frequency') {
    const recentWeeks = m.weeks.slice(-MONTH_WEEKS);
    const recentMonths = m.months.slice(-YEAR_MONTHS);
    return {
      ...base,
      value: `${m.thisWeek}/${m.perWeek}`,
      caption: m.streakWeeks > 0 ? `${m.streakWeeks} ${m.streakWeeks === 1 ? 'week' : 'weeks'} in a row` : 'this week',
      segments: countSegments(m.thisWeek, m.perWeek),
      // Inside out, progress adds up: this week's days (count varies by goal), then 4 weeks, then 12 months.
      weeks: [
        ...Array.from({ length: MONTH_WEEKS - recentWeeks.length }, () => 'unknown' as RingSegment),
        ...recentWeeks.map((w): RingSegment => (w.hit ? 'on' : 'off')),
      ],
      months: [
        ...Array.from({ length: YEAR_MONTHS - recentMonths.length }, () => 'unknown' as RingSegment),
        ...recentMonths.map((mo): RingSegment => (mo.hit ? 'on' : 'off')),
      ],
    };
  }
  if (m.type === 'reps') {
    return { ...base, value: `${m.currentReps}/${m.targetReps}`, caption: `reps ${repsAt(m, formatWeight)}`, segments: countSegments(m.currentReps, m.targetReps) };
  }
  if (m.type === 'load') {
    const [value, unit] = formatWeight(Math.max(0, m.targetE1rmKg - m.e1rmKg)).split(' ');
    // Ten equal shares of the way from the level held to the level being chased.
    return { ...base, value, caption: `${unit ?? 'kg'} to go on your estimated max`, segments: countSegments(goal.achieved ? 10 : Math.min(9.4, goal.progressPct / 10), 10) };
  }
  if (m.type === 'target') {
    if (m.metric === 'steps') {
      return {
        ...base,
        value: `${compactSteps(m.best)}/${compactSteps(m.target)}`,
        caption: m.best > 0 ? 'steps today' : 'steps today, none yet',
        segments: countSegments(m.best >= m.target ? 10 : Math.min(9.4, (m.best / m.target) * 10), 10),
      };
    }
    const byWeight = m.metric === 'weight';
    const [targetValue, unit] = byWeight ? formatWeight(m.target).split(' ') : [`${m.target}`, 'reps'];
    return {
      ...base,
      value: `${byWeight ? formatWeight(m.best).split(' ')[0] : m.best}/${targetValue}`,
      caption: m.best > 0 ? `${byWeight ? unit ?? 'kg' : 'reps'}, your goal` : 'your goal, not logged yet',
      segments: byWeight ? countSegments(m.best >= m.target ? 10 : Math.min(9.4, (m.best / m.target) * 10), 10) : countSegments(m.best, m.target),
    };
  }
  return {
    ...base,
    value: m.signsMeasured > 0 ? `${m.signsMet}/${m.signs.length}` : '—',
    caption: m.signsMeasured > 0 ? 'signs showing' : 'nothing measured yet',
    segments: m.signs.map((sign): RingSegment => (sign.met === null ? 'unknown' : sign.met ? 'on' : 'off')),
    empty: m.signsMeasured === 0,
  };
}

/**
 * The snapshot rings, one for each of the athlete's 3 to 5 goals (`activeGoals`): sessions a week
 * (this week inside, then the last 4 weeks, then the last 12 months outside), a strength level, the chosen goal, then any goals
 * of their own. Before a strength level can be worked out, its place holds an empty ring that says
 * what to log, never a made-up figure.
 */
export function buildGoalRings(goals: AthleteGoal[], formatWeight: (kg: number) => string = (kg) => `${kg} kg`): GoalRing[] {
  const active = activeGoals(goals);
  const rings = active.map((g) => ringFor(g, formatWeight));
  if (!active.some((g) => g.id.startsWith('strength-'))) {
    rings.splice(Math.min(1, rings.length), 0, { id: 'strength-none', title: 'Next strength level', value: '—', caption: 'log your weight to start', segments: countSegments(0, 10), empty: true, detail: 'Log your weight and a standard lift to see this' });
  }
  return rings;
}

export interface GoalsSummary {
  facts: string[];
  /** Built directly from the facts; shown until (or instead of) the model's version. */
  fallback: string;
  /**
   * Nothing has been logged to summarise yet. The fact-based text is the whole message, and the
   * model is not asked: with nothing to report it fills the gap with judgments the facts don't support.
   */
  sparse: boolean;
  /** Optional prompt override when summarizing a single goal card instead of all goals together. */
  systemPrompt?: string;
}

/**
 * A goal card's hierarchy: the eyebrow is the goal's type, the title is the goal's name
 * ("Process goal" / "4 workouts a week", "Main goal" / "Build Muscle").
 */
export const GOAL_TYPE_LABEL = {
  process: 'Process goal',
  main: 'Main goal',
  strength: 'Strength goal',
  personal: 'Personal goal',
} as const;

export interface SingleGoalSummary extends GoalsSummary {
  goalId: string;
  /** The card's eyebrow: the goal's type (GOAL_TYPE_LABEL). The goal's name is the card's title. */
  categoryLabel: string;
  /** Concise 1-line visual context shown beneath the hero ring caption (never a percentage). */
  visContext?: string;
  /** Structured signal statuses for body outcome goals (clockwise across the 3 arcs). */
  signStatuses?: { label: string; state: 'on' | 'off' | 'unknown' }[];
  /** Loop decode labels for the 3 concentric weekly/monthly/yearly habit rings. */
  loopLabels?: string[];
}

export const GOALS_SUMMARY_SYSTEM_PROMPT =
  "You are the pragmatic, observant strength coach in the athlete's pocket. Synthesize into two crisp sentences (under 200 characters total) " +
  'speaking as "you", using only the facts given: first, weekly pace plus primary goal standing; second, the single clearest action that moves the closest goal forward. ' +
  'Never list every ring or repeat daily step counts one by one. No hype, greetings, lists, or technical jargon. Never praise, judge, or say how they felt. ' +
  'Do not use any number that is not in the facts. ' +
  buildSummaryVoiceGuidelines('goals_summary');

export const SINGLE_GOAL_SUMMARY_SYSTEM_PROMPT =
  "You are the pragmatic, observant strength coach in the athlete's pocket. In two concise sentences (under 200 characters total), speak as \"you\" " +
  'using only the facts for this single goal: first, what the logged figures show about current standing; second, the clearest next step to move this goal forward. ' +
  'No hype, greetings, lists, percentages, or technical jargon. Never praise, judge, or say how the athlete felt. Do not use any number that is not in the facts. ' +
  buildSummaryVoiceGuidelines('goals_summary');


/** Focused coaching facts and deterministic summary for a single goal slide in the Progress carousel. */
export function buildSingleGoalSummary(
  goal: AthleteGoal | undefined,
  ring: GoalRing,
  formatWeight: (kg: number) => string,
  planStory?: PlanGoalStory
): SingleGoalSummary {
  if (!goal || ring.id === 'strength-none') {
    const facts = ['Strength levels compare your lifts with your bodyweight; no bodyweight has been logged yet.'];
    return {
      goalId: ring.id,
      categoryLabel: GOAL_TYPE_LABEL.strength,
      visContext: 'Kilgore & Poliquin levels',
      facts,
      fallback: 'Strength levels depend on your bodyweight. Log one weigh-in to see your targets.',
      sparse: true,
      systemPrompt: SINGLE_GOAL_SUMMARY_SYSTEM_PROMPT,
    };
  }

  const m = goal.measure;
  if (m.type === 'frequency') {
    const left = Math.max(0, m.perWeek - m.thisWeek);
    const facts = [
      `Goal: ${goal.title} (${m.thisWeek} of ${m.perWeek} workouts done this week${left > 0 ? `, ${left} to go` : ''}).`,
      `Run: ${m.streakWeeks} weeks in a row at target; ${HABIT_WEEKS} weeks in a row builds the habit.`,
    ];
    if (m.weeksTracked > 0) facts.push(`History: ${m.weeksHit} of the ${m.weeksTracked} weeks trained hit the ${m.perWeek}-workout target.`);
    facts.push('Each logged workout or 20-minute active day counts toward your week.');
    let fallback: string;
    const sparse = m.thisWeek === 0 && m.weeksTracked <= 1 && m.streakWeeks === 0;
    if (sparse) {
      fallback = `Log your first workout toward ${m.perWeek} a week. A 20-minute active day counts too.`;
    } else if (m.thisWeek >= m.perWeek) {
      fallback = `All ${m.perWeek} workouts done this week${m.streakWeeks >= 2 ? `, extending your run to ${m.streakWeeks} weeks in a row` : ''}. Any extra workout is a bonus; leave time to recover.`;
    } else {
      // What is left this week, then the run it extends, in plain sentences (no "(0 of 5 weeks hit)").
      const next = m.streakWeeks + 1;
      const run =
        m.streakWeeks > 0
          ? next >= HABIT_WEEKS
            ? `Doing that makes ${next} weeks in a row, the run that builds the habit.`
            : `Doing that makes ${next} weeks in a row; ${HABIT_WEEKS} in a row builds the habit.`
          : m.weeksHit > 0
          ? `You reached it in ${m.weeksHit} of the ${m.weeksTracked} weeks you trained; ${HABIT_WEEKS} in a row builds the habit.`
          : `Reaching it ${HABIT_WEEKS} weeks in a row builds the training habit.`;
      // A 20-minute active day counts toward the week, so a week whose lifting has moved on can still be reached.
      fallback = `You need ${left} more ${left === 1 ? 'workout or 20-minute active day' : 'workouts or 20-minute active days'} by Sunday to reach ${m.perWeek} this week. ${run}`;
    }
    return {
      goalId: goal.id,
      categoryLabel: GOAL_TYPE_LABEL.process,
      loopLabels: ['Inner: this week', 'Mid: 4 wks', 'Outer: 12 mos'],
      facts,
      fallback,
      sparse,
      systemPrompt: SINGLE_GOAL_SUMMARY_SYSTEM_PROMPT,
    };
  }

  if (m.type === 'reps') {
    const [movement] = goal.title.split(': ');
    const at = repsAt(m, formatWeight);
    const repDiff = Math.max(1, m.targetReps - m.currentReps);
    const pullNote = goal.pillar === 'Vertical Pull' ? ' (bodyweight + added weight)' : '';
    const facts = [
      `Goal: ${movement} reaches ${m.level} (currently ${m.currentLevel}).`,
      `Best set: ${m.currentReps} reps ${at} on ${nameInProse(m.exerciseName)}; ${m.targetReps} reps reaches ${m.level} (${repDiff} away).`,
      `Estimated max${pullNote}: ${formatWeight(m.e1rmKg)} of ${formatWeight(m.targetE1rmKg)}.`,
    ];
    return {
      goalId: goal.id,
      categoryLabel: GOAL_TYPE_LABEL.strength,
      visContext: `${m.currentLevel} → ${m.level}`,
      facts,
      fallback: `Hit ${m.targetReps} reps ${at} on ${nameInProse(m.exerciseName)} to reach ${m.level} (${repDiff} away from your ${m.currentReps}-rep best). Currently ${m.currentLevel} at a ${formatWeight(m.e1rmKg)} estimated max.`,
      sparse: false,
      systemPrompt: SINGLE_GOAL_SUMMARY_SYSTEM_PROMPT,
    };
  }

  if (m.type === 'load') {
    const [movement] = goal.title.split(': ');
    const gap = Math.max(0, Math.round((m.targetE1rmKg - m.e1rmKg) * 10) / 10);
    const pullNote = goal.pillar === 'Vertical Pull' ? ' (bodyweight + added weight)' : '';
    const facts = [
      `Goal: ${movement} reaches ${m.level} (currently ${m.currentLevel}).`,
      `Estimated max on ${nameInProse(m.exerciseName)}${pullNote}: ${formatWeight(m.e1rmKg)} of ${formatWeight(m.targetE1rmKg)} (${formatWeight(gap)} needed).`,
    ];
    return {
      goalId: goal.id,
      categoryLabel: GOAL_TYPE_LABEL.strength,
      visContext: `${m.currentLevel} → ${m.level}`,
      facts,
      fallback: `Build ${formatWeight(gap)} on your ${nameInProse(m.exerciseName)} estimated max to reach ${m.level} (${formatWeight(m.e1rmKg)} of ${formatWeight(m.targetE1rmKg)}). Currently ${m.currentLevel} at your bodyweight.`,
      sparse: false,
      systemPrompt: SINGLE_GOAL_SUMMARY_SYSTEM_PROMPT,
    };
  }

  if (m.type === 'target') {
    if (m.metric === 'steps') {
      const remaining = Math.max(0, m.target - m.best);
      const facts = [
        `Goal: ${m.target} steps a day.`,
        m.best > 0 ? `Steps today: ${m.best} steps (${remaining} remaining).` : 'No steps recorded today yet.',
      ];
      let fallback: string;
      const sparse = m.best <= 0;
      if (goal.achieved) {
        fallback = `Today's ${m.target.toLocaleString('en-US')}-step target is reached with ${m.best.toLocaleString('en-US')} steps logged. Daily walking supports recovery between lifting sessions.`;
      } else if (m.best > 0) {
        fallback = `${remaining.toLocaleString('en-US')} steps left today to reach ${m.target.toLocaleString('en-US')} (${m.best.toLocaleString('en-US')} logged). Steady walking adds daily output without lifting fatigue.`;
      } else {
        fallback = `No steps recorded today yet against your ${m.target.toLocaleString('en-US')}-step goal. Connect Health Connect or your watch to sync daily movement.`;
      }
      return {
        goalId: goal.id,
        categoryLabel: GOAL_TYPE_LABEL.personal,
        visContext: 'Updated daily from watch or Health Connect',
        facts,
        fallback,
        sparse,
        systemPrompt: SINGLE_GOAL_SUMMARY_SYSTEM_PROMPT,
      };
    }

    const byWeight = m.metric === 'weight';
    const gapVal = Math.max(0, Math.round((m.target - m.best) * 10) / 10);
    const goalText = byWeight ? formatWeight(m.target) : `${m.target} reps`;
    const bestText = byWeight ? formatWeight(m.best) : `${m.best} reps`;
    const gapText = byWeight ? formatWeight(gapVal) : `${gapVal} ${gapVal === 1 ? 'rep' : 'reps'}`;
    const facts = [
      `Goal: ${goalText} on ${nameInProse(m.exerciseName)}.`,
      m.best > 0 ? `Best logged set: ${bestText} (${gapText} short).` : 'It has not been logged yet.',
    ];
    let fallback: string;
    const sparse = m.best <= 0;
    if (goal.achieved) {
      fallback = `${formatSentenceCase(m.exerciseName)} reached your ${goalText} target (best set ${bestText}). Set a higher target when you are ready.`;
    } else if (m.best > 0) {
      fallback = `Best logged set is ${bestText}—${gapText} short of your ${goalText} goal on ${nameInProse(m.exerciseName)}. Add reps before you add weight.`;
    } else {
      fallback = `No sets logged yet on ${nameInProse(m.exerciseName)} toward your ${goalText} goal. Your first working set sets your starting point.`;
    }
    return {
      goalId: goal.id,
      categoryLabel: GOAL_TYPE_LABEL.personal,
      visContext: byWeight ? 'Heaviest logged working set' : 'Most reps in a single set',
      facts,
      fallback,
      sparse,
      systemPrompt: SINGLE_GOAL_SUMMARY_SYSTEM_PROMPT,
    };
  }

  // Chosen outcome goal ('Build Muscle', 'Get Lean', 'Stay Lean')
  // On a plan, the takeaway is the plan's own verdict and first line (buildPlanGoalStory, the Program goal card's
  // words: one window, the plan's main lifts, strength not held against the plan before it is meant to show),
  // then what is realistic. So the two goal cards never disagree.
  if (planStory) {
    const STATE = { met: 'on', not_met: 'off', later: 'unknown', not_measured: 'unknown' } as const;
    const lead = `${planStory.verdictLabel}. ${planStory.lines[0]}`;
    return {
      goalId: goal.id,
      categoryLabel: GOAL_TYPE_LABEL.main,
      signStatuses: planStory.signs.map((s) => ({ label: s.label, state: STATE[s.state] })),
      facts: [
        `${goal.title}, judged on the current program: ${planStory.verdictLabel}.`,
        ...planStory.facts,
        `What is realistic: ${m.expectation}`,
      ],
      fallback: [lead, m.expectation].filter(Boolean).join('\n'),
      sparse: planStory.verdict === 'too_early' && m.signsMeasured === 0,
      systemPrompt: SINGLE_GOAL_SUMMARY_SYSTEM_PROMPT,
    };
  }

  const signStatuses = m.signs.map((s) => ({
    label: s.id === 'strength' ? 'Strength' : s.id === 'weight' ? 'Weight' : 'Size',
    state: (s.met === true ? 'on' : s.met === false ? 'off' : 'unknown') as 'on' | 'off' | 'unknown',
  }));
  const facts: string[] = [
    `${goal.title}: ${m.signsMet} of ${m.signsMeasured} measured signs are showing.`,
    ...m.signs.map((s) => `${s.label}: ${s.met === true ? 'showing' : s.met === false ? 'not showing yet' : 'not measured yet'} (${s.detail}).`),
    `How it is measured: ${m.evidenceLabel}`,
    `What is realistic: ${m.expectation}`,
  ];
  if (m.nextStep) facts.push(`Next step: ${m.nextStep}`);

  const sparse = m.signsMeasured === 0;
  let fallback: string;
  if (sparse) {
    fallback = [`${goal.title} looks at three signs: stronger lifts, weight pace and body size.`, m.expectation, 'Repeat a lift and weigh in to start.'].filter(Boolean).join(' ');
  } else {
    // Whole sentences for what each measured sign shows (shown first, then not yet), at most two.
    const unmeasured = m.signs.find((s) => s.met === null);
    const said = [...m.signs.filter((s) => s.met === true), ...m.signs.filter((s) => s.met === false)]
      .map((s) => s.statement)
      .filter((t): t is string => Boolean(t))
      .slice(0, 2);
    const lead = said.length
      ? said.map((t) => `${t}.`).join(' ')
      : `${goal.title} tracks ${m.signsMeasured} measured sign so far.`;
    // What is realistic sets the measure for the signs above; a step only when there is one to take.
    const step = m.nextStep ? m.nextStep : unmeasured ? `Log ${unmeasured.label.toLowerCase()} to track all three signs.` : '';
    // The card holds three sentences: what the signs show, what is realistic, then a step if one fits.
    fallback = [lead, m.expectation, said.length < 2 ? step : ''].filter(Boolean).join(' ');
  }

  return {
    goalId: goal.id,
    categoryLabel: GOAL_TYPE_LABEL.main,
    signStatuses,
    facts,
    fallback,
    sparse,
    systemPrompt: SINGLE_GOAL_SUMMARY_SYSTEM_PROMPT,
  };
}

/** Builds per-slide coaching summaries aligned 1:1 with `buildGoalRings`. */
export function buildGoalCardSummaries(
  goals: AthleteGoal[],
  rings: GoalRing[],
  formatWeight: (kg: number) => string = (kg) => `${kg} kg`,
  /** The active plan's verdict (AthleteKnowledgeGraph.planGoalStory): the chosen goal's takeaway reads it. */
  planStory?: PlanGoalStory
): SingleGoalSummary[] {
  const byId = new Map(activeGoals(goals).map((g) => [g.id, g]));
  return rings.map((ring) =>
    buildSingleGoalSummary(byId.get(ring.id), ring, formatWeight, ring.id === CHOSEN_GOAL_ID ? planStory : undefined)
  );
}

/** Where the goals stand, synthesized cleanly rather than narrating every ring. */
export function buildGoalsSummary(goals: AthleteGoal[], formatWeight: (kg: number) => string): GoalsSummary {
  const facts: string[] = [];
  const weekly = goals.find((g) => g.id === WEEKLY_GOAL_ID);
  const frequency = weekly?.measure.type === 'frequency' ? weekly.measure : undefined;
  let weeklyLead = '';
  if (weekly && frequency) {
    const left = frequency.perWeek - frequency.thisWeek;
    facts.push(
      `${weekly.title}: ${frequency.thisWeek} of ${frequency.perWeek} workouts done this week${frequency.thisWeek > 0 && left > 0 ? `, ${left} to go` : ''}.`
    );
    if (frequency.streakWeeks > 0) facts.push(`Weeks in a row at ${frequency.perWeek} workouts: ${frequency.streakWeeks}.`);
    const streakClause =
      frequency.streakWeeks > 0
        ? ` (${frequency.streakWeeks} ${frequency.streakWeeks === 1 ? 'week' : 'weeks'} running)`
        : '';
    weeklyLead =
      frequency.thisWeek >= frequency.perWeek
        ? `All ${frequency.perWeek} workouts done this week${streakClause}`
        : frequency.thisWeek === 0
        ? `This week's ${frequency.perWeek} workouts are ahead`
        : `${frequency.thisWeek} of ${frequency.perWeek} workouts done this week`;
  }

  const chosen = goals.find((g) => g.id === CHOSEN_GOAL_ID);
  const body = chosen?.measure.type === 'body' ? chosen.measure : undefined;
  let chosenClause = '';
  if (chosen && body) {
    if (body.signsMeasured > 0) {
      const showing = body.signs.filter((sign) => sign.met === true).map((sign) => sign.label.toLowerCase());
      const missing = body.signs.filter((sign) => sign.met === false).map((sign) => sign.label.toLowerCase());
      facts.push(`${chosen.title}: ${body.signsMet} of ${body.signsMeasured} measured signs are showing${showing.length ? ` (${showing.join('; ')})` : ''}.`);
      if (missing.length) facts.push(`${chosen.title}, not showing yet: ${missing.join('; ')}.`);
      facts.push(`How ${chosen.title} is judged: ${body.evidenceLabel}`);
      chosenClause = `${chosen.title} shows ${body.signsMet} of ${body.signsMeasured} ${body.signsMeasured === 1 ? 'sign' : 'signs'}`;
    } else {
      facts.push(`${chosen.title}: nothing has been measured for it yet.`);
      chosenClause = `${chosen.title} tracks once lifts repeat and weigh-ins start`;
    }
  }

  let leadSentence = '';
  if (weeklyLead && chosenClause) leadSentence = `${weeklyLead}; ${chosenClause}.`;
  else if (weeklyLead) leadSentence = `${weeklyLead}.`;
  else if (chosenClause) leadSentence = `${chosenClause}.`;

  let actionSentence = '';
  const strength = closestStrengthGoal(goals);
  let strengthAction = '';
  if (strength && strength.measure.type === 'reps') {
    const m = strength.measure;
    const [movement] = strength.title.split(': ');
    const at = repsAt(m, formatWeight);
    facts.push(`Closest strength level: ${movement} reaches ${m.level} with ${m.targetReps} reps ${at} on ${nameInProse(m.exerciseName)}; the best so far is ${m.currentReps} reps.`);
    strengthAction = `${movement}: ${m.targetReps} reps ${at} reaches ${m.level} (best ${m.currentReps}).`;
  } else if (strength && strength.measure.type === 'load') {
    const m = strength.measure;
    const [movement] = strength.title.split(': ');
    const gap = Math.max(0, Math.round((m.targetE1rmKg - m.e1rmKg) * 10) / 10);
    facts.push(`Closest strength level: ${movement} needs ${formatWeight(gap)} more on its estimated max (${formatWeight(m.e1rmKg)} of ${formatWeight(m.targetE1rmKg)}) to reach ${m.level}.`);
    strengthAction = `${movement}: ${formatWeight(gap)} more estimated max reaches ${m.level}.`;
  } else {
    facts.push('Strength levels need a logged bodyweight and a logged standard lift; neither is available yet.');
  }

  let ownAchievedAction = '';
  let ownLiftAction = '';
  for (const own of activeGoals(goals).filter((g) => g.measure.type === 'target')) {
    const m = own.measure as Extract<AthleteGoal['measure'], { type: 'target' }>;
    if (m.metric === 'steps') {
      facts.push(
        `Your own goal: ${m.target} steps a day. ${m.best > 0 ? `Steps today: ${m.best} steps.` : 'No steps recorded today yet.'}`
      );
      if (own.achieved && !ownAchievedAction) {
        ownAchievedAction = `Daily ${m.target}-step goal reached today.`;
      }
      continue;
    }
    const goalText = m.metric === 'weight' ? formatWeight(m.target) : `${m.target} reps`;
    const bestText = m.metric === 'weight' ? formatWeight(m.best) : `${m.best} reps`;
    facts.push(`Your own goal: ${goalText} on ${nameInProse(m.exerciseName)}. ${m.best > 0 ? `Best so far: ${bestText}.` : 'It has not been logged yet.'}`);
    if (own.achieved && !ownAchievedAction) {
      ownAchievedAction = `Goal reached: ${goalText} on ${nameInProse(m.exerciseName)}.`;
    } else if (!ownLiftAction) {
      ownLiftAction =
        m.best > 0
          ? `${formatSentenceCase(m.exerciseName)}: ${goalText} goal (best ${bestText}).`
          : `${formatSentenceCase(m.exerciseName)}: log a set to start toward ${goalText}.`;
    }
  }

  if (ownAchievedAction) actionSentence = ownAchievedAction;
  else if (strengthAction) actionSentence = strengthAction;
  else if (ownLiftAction) actionSentence = ownLiftAction;
  else if (body?.nextStep) actionSentence = body.nextStep;
  else if (!strength) actionSentence = 'Log your weight to see your strength level targets.';

  const sentences = [leadSentence, actionSentence].filter(Boolean);
  const hasActiveOwnProgress = activeGoals(goals).some(
    (g) => g.measure.type === 'target' && (g.achieved || (g.measure as Extract<AthleteGoal['measure'], { type: 'target' }>).best > 0)
  );
  const sparse =
    (frequency?.thisWeek ?? 0) === 0 &&
    (frequency?.streakWeeks ?? 0) === 0 &&
    (body?.signsMeasured ?? 0) === 0 &&
    !strength &&
    !hasActiveOwnProgress;
  return { facts, fallback: sentences.join(' '), sparse };
}

// ---------------------------------------------------------------------------------------------
// Strength insight: the Strength card's two lines (the trend, then one next step), on the same
// governed pipeline as the goal summaries (generateGoalsSummary / checkGoalsSummary, own prompt).
// ---------------------------------------------------------------------------------------------

export const STRENGTH_SUMMARY_SYSTEM_PROMPT =
  "You are the pragmatic, observant strength coach in the athlete's pocket. In two concise sentences (under 200 characters total), speak as \"you\" " +
  'using only the facts: first, how the levels on the main lifts have moved and any new personal bests; second, the single clearest next step (the balance gap if there is one, otherwise the lift closest to its next level). ' +
  'No hype, greetings, lists, or technical jargon. Never praise, judge, or say how the athlete felt. Do not use any number that is not in the facts. ' +
  buildSummaryVoiceGuidelines('strength_summary');

/** Days counted as "recent" for new personal bests in the strength insight. */
export const STRENGTH_RECENT_PB_DAYS = 30;

export function buildStrengthSummary(input: {
  /** Each main lift's level (movementStandards.ts); `firstLevel` is set when it has moved up since first logged. */
  levels: MovementLevel[];
  personalBests: PersonalBest[];
  /** The first balance finding (pulling vs pushing, a level gap, or left/right), as shown on the card. */
  balanceNote?: string;
  formatWeight: (kg: number) => string;
  today?: string;
  /** What is realistic for the main lifts over the plan, and the tracking (the knowledge graph's `goalExpectation`). */
  expectation?: Pick<GoalExpectationProfile, 'liftsShort' | 'checks'>;
}): GoalsSummary {
  const { levels, personalBests, balanceNote, formatWeight } = input;
  const today = input.today ?? localDateString();
  const facts: string[] = [];

  // Each main lift's level, and how far it has moved since it was first logged (the card's list).
  const logged = levels.filter((l) => l.logged && l.tier);
  for (const l of logged) {
    facts.push(
      `${LIFT_SHORT_NAME[l.pillar] ?? l.name}: ${l.tier} ${l.subDivision}${l.firstLevel ? `, up from ${l.firstLevel} when first logged${l.firstLoggedOn ? ` on ${formatShortDate(l.firstLoggedOn, 'auto')}` : ''}` : ''}${l.next ? `; next level ${l.next}` : ''}.`
    );
  }
  const movedUp = logged.filter((l) => l.firstLevel);

  const cutoff = new Date(`${today}T12:00:00`);
  cutoff.setDate(cutoff.getDate() - STRENGTH_RECENT_PB_DAYS);
  const cutoffIso = localDateString(cutoff);
  const recentPbs = personalBests.filter((b) => b.date >= cutoffIso).sort((a, b) => b.date.localeCompare(a.date));
  if (recentPbs.length > 0) {
    const top = recentPbs[0];
    const set = top.isBodyweight ? `${top.reps} reps` : `${formatWeight(top.weightKg)} × ${top.reps}`;
    facts.push(`New personal bests in the last ${STRENGTH_RECENT_PB_DAYS} days: ${recentPbs.length} (latest: ${top.exerciseName}, ${set}).`);
  }
  // The lift closest to its next level (furthest through its current sub-level).
  const closest = logged
    .filter((l) => l.next && typeof l.progress === 'number')
    .sort((a, b) => (b.progress ?? 0) - (a.progress ?? 0))[0];
  if (balanceNote) facts.push(`Balance: ${balanceNote}`);

  const sparse = logged.length === 0 && recentPbs.length === 0;
  const pbClause =
    recentPbs.length > 0 ? `${recentPbs.length} new personal best${recentPbs.length === 1 ? '' : 's'} in the last ${STRENGTH_RECENT_PB_DAYS} days` : '';
  const liftWord = (n: number) =>
    n === logged.length ? (n === 1 ? 'Your main lift' : `All ${n} of your main lifts`) : `${n} of your ${logged.length} main lifts`;
  // A concrete start point, not "since you started": the earliest day those lifts were first logged.
  const firstDay = movedUp.map((l) => l.firstLoggedOn).filter((d): d is string => Boolean(d)).sort()[0];
  const them = movedUp.length === 1 ? 'it' : 'them';
  const sinceFirstLogged = firstDay ? `since you first logged ${them} on ${formatShortDate(firstDay, 'auto')}` : `since you first logged ${them}`;
  const trend =
    movedUp.length > 0
      ? `${liftWord(movedUp.length)} moved up a level ${sinceFirstLogged}${pbClause ? `, with ${pbClause}` : ''}.`
      : pbClause
      ? `${pbClause.charAt(0).toUpperCase()}${pbClause.slice(1)}, the latest on ${recentPbs[0].exerciseName}.`
      : logged.length > 0
      ? `Your level is set on ${logged.length} of your main lifts.`
      : 'Log a squat, deadlift, bench press, overhead press or chin-up to see your level on each lift.';
  // The Goal's expectation for the main lifts: how they track against what is realistic for this plan.
  const liftCheck = input.expectation?.checks.find((c) => c.id === 'strength' && c.clause);
  if (input.expectation) {
    facts.push(input.expectation.liftsShort);
    if (liftCheck) facts.push(`Main lifts since the program began: ${liftCheck.clause}.`);
  }
  const next = balanceNote
    ? balanceNote
    : liftCheck
    ? `${liftCheck.clause.charAt(0).toUpperCase()}${liftCheck.clause.slice(1)} for this program.`
    : closest
    ? `Next level up: ${closest.next} on your ${(LIFT_SHORT_NAME[closest.pillar] ?? closest.name).toLowerCase()}; keep adding reps or weight there.`
    : sparse
    ? 'Each finished workout adds to your level on each lift.'
    : input.expectation?.liftsShort ?? 'Keep adding reps or weight on your main lifts.';

  return { facts, fallback: `${trend}\n${next}`, sparse, systemPrompt: STRENGTH_SUMMARY_SYSTEM_PROMPT };
}

const NUMBER = /\d+(?:\.\d+)?/g;

/** The cleaned summary, or why it can't be shown (in words the model can act on in a second try). */
export function checkGoalsSummary(answer: string | null, summary: Pick<GoalsSummary, 'facts'>): { text: string; problem?: undefined } | { text?: undefined; problem: string } {
  if (!answer) return { problem: 'it was empty' };
  const text = normalizeSummaryVoice(answer, {
    prefixPattern: /^\s*(summary|message|note)\s*:\s*/i,
  });
  if (text.length < 40) return { problem: 'it was too short' };
  if (text.length > 250) return { problem: 'it was too long; write two concise sentences under 250 characters' };
  if ((text.match(/[.!?](\s|$)/g) || []).length > 3) return { problem: 'it had too many sentences; write two' };
  const selfProblem = summaryClaimProblem(text, ['self_reference']);
  if (selfProblem) return { problem: selfProblem };
  const qa = runReadAloudQaGate(text);
  if (!qa.passed) {
    return { problem: `it failed the coaching voice gate (${(qa.violations[0] || 'hype, cliché, or judgmental wording').toLowerCase()})` };
  }
  const voiceProblem = checkSummaryVoiceGuidelines(text);
  if (voiceProblem) return { problem: voiceProblem };
  const claimProblem = summaryClaimProblem(text, ['felt', 'hype', 'unearned_praise', 'cannot_assess']);
  if (claimProblem) return { problem: claimProblem };
  const allowed = new Set(stripThousandsCommas(summary.facts.join(' ')).match(NUMBER) || []);
  const strange = (stripThousandsCommas(text).match(NUMBER) || []).find((n) => !allowed.has(n));
  if (strange) return { problem: `it used the number ${strange}, which is not in the facts` };
  const spelled = spelledNumberNotInFacts(text, summary.facts);
  if (spelled) return { problem: `it used the number "${spelled}", which is not in the facts` };
  const wrongUnit = mismatchedWeightUnit(text, summary.facts);
  if (wrongUnit) return { problem: `it used the weight unit "${wrongUnit}", which does not match the facts` };
  const mislabelled = mislabelledFigure(text, summary.facts);
  if (mislabelled) return { problem: `it said "${mislabelled}", but the facts count that figure in something else` };
  return { text };
}

/** Asks the on-device model for the goals summary. Null when no model is ready or its answers fail the checks. */
export async function generateGoalsSummary(
  summary: Pick<GoalsSummary, 'facts' | 'systemPrompt'> & Partial<Pick<GoalsSummary, 'sparse'>>,
  prompt: typeof promptOnDeviceModel = promptOnDeviceModel,
  attempts = 2
): Promise<string | null> {
  if (summary.sparse) return null;
  const isLive = prompt === promptOnDeviceModel;
  const rejectKey = `goals:${goalsKey(summary)}`;
  if (isLive) {
    const cached = getCachedGoalsSummary(summary);
    if (cached) return cached;
    if (wasPromptRejected(rejectKey)) return null;
  }

  const run = async (): Promise<string | null> => {
    let problem: string | undefined;
    let sawModelAnswer = false;
    const systemPrompt = summary.systemPrompt ?? GOALS_SUMMARY_SYSTEM_PROMPT;
    const base = `Facts:\n${summary.facts.map((f) => `- ${f}`).join('\n')}\n\nWrite the summary.`;
    // A model that throws is the same as no model: the fact-based text stays.
    try {
      for (let i = 0; i < attempts; i++) {
        const request = problem ? `${base}\n(Your last summary could not be used because ${problem}. Write it again.)` : base;
        const answer = await prompt(systemPrompt, request, { stateless: true, maxTokens: 120, timeoutMs: 30_000 });
        if (answer === null) return null;
        sawModelAnswer = true;
        const checked = checkGoalsSummary(answer, summary);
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
    return coalesceAiGeneration(rejectKey, run, (text) => cacheGoalsSummary(summary, text));
  }
  return run();
}

const GOALS_CACHE_KEY = 'treise_goals_summary_v1';

function goalsKey(summary: Pick<GoalsSummary, 'facts' | 'systemPrompt'>): string {
  const systemPrompt = summary.systemPrompt ?? GOALS_SUMMARY_SYSTEM_PROMPT;
  const text = `${systemPrompt}\n${summary.facts.join('\n')}`;
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/** The written summary saved for these facts, if it still passes the checks. */
export function getCachedGoalsSummary(summary: Pick<GoalsSummary, 'facts' | 'systemPrompt'>): string | null {
  const hit = readCachedAiText(GOALS_CACHE_KEY, goalsKey(summary));
  const checked = typeof hit === 'string' ? checkGoalsSummary(hit, summary) : null;
  return checked && checked.problem === undefined ? checked.text : null;
}

export function cacheGoalsSummary(summary: Pick<GoalsSummary, 'facts' | 'systemPrompt'>, text: string): void {
  writeCachedAiText(GOALS_CACHE_KEY, goalsKey(summary), text, 16);
}

// ---------------------------------------------------------------------------------------------
// Lean measurement view
// ---------------------------------------------------------------------------------------------

export interface MeasurementHighlight {
  id: string;
  label: string;
  /** Latest reading. */
  value: number;
  /** Change since the first reading; undefined with only one. */
  change?: number;
  date: string;
}

/** Waist first (the measurement that says most about fitness), then chest, arms, hips and thighs. */
const MEASUREMENT_ORDER: { ids: string[]; label: string }[] = [
  { ids: ['waist'], label: 'Waist' },
  { ids: ['chest'], label: 'Chest' },
  { ids: ['bicep-right', 'bicep-left'], label: 'Arm' },
  { ids: ['hips'], label: 'Hips' },
  { ids: ['thigh-right', 'thigh-left'], label: 'Thigh' },
];

/** Up to `max` tape measurements for the overview card, waist always first when it has been logged. */
export function measurementHighlights(charts: ProgressChart[], max = 3): MeasurementHighlight[] {
  const highlights: MeasurementHighlight[] = [];
  for (const site of MEASUREMENT_ORDER) {
    const chart = site.ids.map((id) => charts.find((c) => c.id === id && c.points.length > 0)).find(Boolean);
    if (!chart) continue;
    const last = chart.points[chart.points.length - 1];
    highlights.push({
      id: chart.id,
      label: site.label,
      value: last.value,
      change: chart.points.length >= 2 ? Math.round((last.value - chart.points[0].value) * 10) / 10 : undefined,
      date: last.date,
    });
    if (highlights.length >= max) break;
  }
  return highlights;
}
