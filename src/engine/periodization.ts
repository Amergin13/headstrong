/**
 * The training block every Treise plan follows: accumulation, then intensification, then
 * realisation. Week-by-week sets, reps in reserve, rep ranges and load rules are defined here once;
 * the starter plan, standard split sessions, plan copy and the coach all read them from here.
 *
 * Evidence (science register: `periodisation-block`, `periodisation-realisation`):
 * - Accumulation: weekly hard sets and effort rise across the block (Schoenfeld, Ogborn & Krieger,
 *   2017, weekly volume dose-response; Pelland et al., 2026; Refalo et al., 2023, proximity to failure).
 * - Intensification: heavier loads for slightly fewer reps, sets held. Periodised and non-periodised
 *   plans grow muscle similarly; a heavier phase gives a small strength advantage (Moesgaard et al.,
 *   2022; Grgic et al., 2017).
 * - Realisation: about half the sets at the same weights and easier effort, so fatigue drops while
 *   strength and muscle are kept (Bell et al., 2023, deloading Delphi consensus; Pritchard et al.,
 *   2015, tapering; Coleman et al., 2024).
 * Athletes see the industry phase names (BLOCK_PHASE_LABEL) with a one-line description of each
 * (BLOCK_PHASE_DESCRIPTION). New lifters with no data start with a calibration week (see `calibration`).
 */
import type { BlockPhase, GoalPhase, WorkoutSession } from './types';
import { isDoneWorkingSet, isWorkingSet } from './sets';
import { daysBetweenLocalDates } from '../utils/date';

export type { BlockPhase };

/** Phase names shown to athletes: the standard periodisation terms. */
export const BLOCK_PHASE_LABEL: Record<BlockPhase, string> = {
  calibration: 'Calibration',
  accumulation: 'Accumulation',
  intensification: 'Intensification',
  realisation: 'Realisation',
};

/** What each phase is for, in one or two sentences, shown with its name. */
export const BLOCK_PHASE_DESCRIPTION: Record<BlockPhase, string> = {
  calibration: 'Finding your starting weights. From week 2, your weights are set from what you log this week.',
  accumulation: 'Building training volume. Sets and effort rise week by week to drive muscle growth.',
  intensification:
    'Heavier loads for about 2 fewer reps with the same sets, so strength catches up with the muscle you have built.',
  realisation:
    'A deload. About half the sets at the same weights with easy effort, so fatigue clears and your strength shows before the next block.',
};

/** Each phase's intention in a few words: the Program page's plan line and phase context. */
export const BLOCK_PHASE_PURPOSE: Record<BlockPhase, string> = {
  calibration: 'finding your starting weights',
  accumulation: 'adding sets',
  intensification: 'going heavier',
  realisation: 'a lighter week',
};

/**
 * What each phase gives the athlete for their goal, for the Program phases and the coach: a few words
 * (the value, led with on screen) and one line on what the athlete does in it and why.
 * Matches GOAL_BLOCK_RULES (no extra volume when losing fat, never near failure when staying lean).
 */
export const BLOCK_PHASE_GOAL_VALUE: Record<BlockPhase, Record<GoalPhase, { job: string; line: string; next: string }>> = {
  calibration: {
    'Lean Bulk': { job: 'Start at weights that fit you', line: 'Easier sets this week show what you can lift, so every weight from week 2 comes from your own numbers.', next: 'Find your starting weights.' },
    'Cut / Recomp': { job: 'Start at weights that fit you', line: 'Easier sets this week show what you can lift, so every weight from week 2 comes from your own numbers.', next: 'Find your starting weights.' },
    Maingain: { job: 'Start at weights that fit you', line: 'Easier sets this week show what you can lift, so every weight from week 2 comes from your own numbers.', next: 'Find your starting weights.' },
  },
  accumulation: {
    'Lean Bulk': {
      // Named for what drives it, not the goal (Main goal is "Build muscle"; user's Phases spec, H1-19).
      job: 'Stack hard sets',
      line: 'Weekly hard sets build up week by week to drive growth. Fatigue builds too, so lifts can feel flat.',
      next: 'Build weekly hard sets to drive muscle growth.',
    },
    'Cut / Recomp': {
      job: 'Get lean',
      line: 'Hard sets at heavy weights keep or build your muscle while you lose fat. No extra sets, so you can still recover.',
      next: 'Keep sets hard and heavy to protect muscle while you lose fat.',
    },
    Maingain: {
      job: 'Build muscle at a steady pace',
      line: 'Sets and effort go up each week, always with about 2 reps in the tank, so you grow without wearing yourself out.',
      next: 'Build muscle at a steady pace with about 2 reps in the tank.',
    },
  },
  intensification: {
    'Lean Bulk': { job: 'Turn muscle into strength', line: 'Heavier weights for about 2 fewer reps at the same set count, turning new muscle into strength.', next: 'Heavier weights for about 2 fewer reps, at the same sets.' },
    'Cut / Recomp': { job: 'Keep your strength', line: 'Heavier weights for about 2 fewer reps, so your lifts stay strong while you eat less.', next: 'Push heavier weights for fewer reps to keep your strength.' },
    Maingain: { job: 'Turn muscle into strength', line: 'Heavier weights for about 2 fewer reps at the same set count, turning new muscle into strength.', next: 'Heavier weights for about 2 fewer reps, at the same sets.' },
  },
  realisation: {
    'Lean Bulk': { job: 'See your new strength', line: 'Half the sets at easy effort so fatigue clears and your new strength shows in your lifts.', next: 'About half the sets at easy effort, so your new strength shows.' },
    'Cut / Recomp': { job: 'Recover and see your strength', line: 'About half the sets at easy effort. Tiredness clears, so you can see how much strength you kept.', next: 'Recover and see how much strength you kept.' },
    Maingain: { job: 'See your new strength', line: 'Half the sets at easy effort so fatigue clears and your new strength shows in your lifts.', next: 'About half the sets at easy effort, so your new strength shows.' },
  },
};

/** The phase whose flat lifts are expected (fatigue masks strength while volume climbs). */
export const STRENGTH_SHOWS_IN: BlockPhase = 'intensification';

export interface BlockWeekRule {
  week: number;
  phase: BlockPhase;
  /** The week's phase name (the industry term). */
  name: string;
  /**
   * Working sets for an exercise with `base` sets: one fewer, the base, the base plus the goal's
   * small-muscle bonus (isolation and small-muscle exercises only), or half (rounded, at least 1).
   */
  sets: 'base_minus_1' | 'base' | 'base_plus_small' | 'half';
  /** Reps in reserve on the last working set; earlier sets may sit up to `maxRir`. */
  finalRir: number;
  maxRir: number;
  /** Reps taken off both ends of every rep range (heavier weights for fewer reps). */
  repShift: number;
  /** 'progress': normal double progression. 'hold': same weights as the last normal week. */
  load: 'progress' | 'hold';
  /** One line for the week card, e.g. "Fewer sets · Leave about 3 reps in the tank". */
  rule: string;
  description: string;
}

export const BLOCK_WEEKS: BlockWeekRule[] = [
  {
    week: 1,
    phase: 'accumulation',
    name: 'Accumulation',
    sets: 'base_minus_1',
    finalRir: 3,
    maxRir: 3,
    repShift: 0,
    load: 'progress',
    rule: 'Fewer sets · Leave about 3 reps in the tank',
    description: 'A comfortable start: one set fewer per exercise and easier sets while you settle into the lifts.',
  },
  {
    week: 2,
    phase: 'accumulation',
    name: 'Accumulation',
    sets: 'base',
    finalRir: 2,
    maxRir: 2,
    repShift: 0,
    load: 'progress',
    rule: 'All planned sets · Leave about 2 reps in the tank',
    description: 'Every exercise at its full number of sets, leaving about 2 reps in the tank.',
  },
  {
    week: 3,
    phase: 'accumulation',
    name: 'Accumulation',
    sets: 'base',
    finalRir: 1,
    maxRir: 2,
    repShift: 0,
    load: 'progress',
    rule: 'All planned sets · Leave about 1 rep in the tank on the last set',
    description: 'Same sets, harder effort: the last set of each exercise leaves about 1 rep in the tank.',
  },
  {
    week: 4,
    phase: 'accumulation',
    name: 'Accumulation',
    sets: 'base_plus_small',
    finalRir: 1,
    maxRir: 2,
    repShift: 0,
    load: 'progress',
    rule: 'The most sets of the block · Leave about 1 rep in the tank on the last set',
    description: 'The most sets of the block, with an extra set on smaller muscles when your goal is building muscle.',
  },
  {
    week: 5,
    phase: 'intensification',
    name: 'Intensification',
    sets: 'base_plus_small',
    finalRir: 1,
    maxRir: 2,
    repShift: 2,
    load: 'progress',
    rule: 'Heavier weights for 2 fewer reps · Leave about 1 rep in the tank on the last set',
    description: 'The same sets with heavier loads for about 2 fewer reps, so strength catches up with the volume you have built.',
  },
  {
    week: 6,
    phase: 'realisation',
    name: 'Realisation',
    sets: 'half',
    finalRir: 3,
    maxRir: 4,
    repShift: 2,
    load: 'hold',
    rule: 'Half the sets at the same weights · Leave 3–4 reps in the tank',
    description: 'A deload: about half the sets at last week\'s weights, with easy effort, so fatigue drops before the next block.',
  },
];

export const BLOCK_LENGTH_WEEKS = BLOCK_WEEKS.length;

/** How each goal adjusts the block. */
export interface GoalBlockRules {
  /** Extra set on isolation and small-muscle exercises in the highest-volume weeks. */
  smallMuscleBonusSets: number;
  /** Never closer to failure than this on the last set. */
  minFinalRir: number;
}

export const GOAL_BLOCK_RULES: Record<GoalPhase, GoalBlockRules> = {
  // Build muscle: the full block, extra volume on small muscles at the peak.
  'Lean Bulk': { smallMuscleBonusSets: 1, minFinalRir: 1 },
  // Lose fat: keep the weights heavy and the sets hard, but no extra volume (Helms et al., 2014; Murphy & Koehler, 2022).
  'Cut / Recomp': { smallMuscleBonusSets: 0, minFinalRir: 1 },
  // Stay lean: steady volume, never closer than about 2 reps from failure.
  Maingain: { smallMuscleBonusSets: 0, minFinalRir: 2 },
};

/** Lowest bottom of a rep range after the heavier-week shift. */
export const MIN_SHIFTED_BOTTOM_REPS = 5;

/** The rule for a block week (clamped to 1–6). */
export function blockWeek(week: number): BlockWeekRule {
  const safeWeek = Number.isFinite(week) ? week : 1;
  const w = Math.min(BLOCK_LENGTH_WEEKS, Math.max(1, Math.round(safeWeek || 1)));
  return BLOCK_WEEKS[w - 1];
}

export function blockPhaseForWeek(week: number): BlockPhase {
  return blockWeek(week).phase;
}

/**
 * A block week with fewer sets on purpose: the comfortable start ('start', one set fewer) or the deload ('deload',
 * about half). Weekly hard sets reads these weeks as planned, never as muscles falling short.
 */
export function lighterBlockWeek(week: number): 'start' | 'deload' | undefined {
  const sets = blockWeek(week).sets;
  return sets === 'half' ? 'deload' : sets === 'base_minus_1' ? 'start' : undefined;
}

/** Working sets this week for an exercise with `baseSets` sets. */
export function blockSetCount(
  baseSets: number,
  week: number,
  options: { smallMuscle?: boolean; goalPhase?: GoalPhase } = {}
): number {
  const rule = blockWeek(week);
  const goal = GOAL_BLOCK_RULES[options.goalPhase ?? 'Lean Bulk'] ?? GOAL_BLOCK_RULES['Lean Bulk'];
  const peak = baseSets + (options.smallMuscle ? goal.smallMuscleBonusSets : 0);
  switch (rule.sets) {
    case 'base_minus_1':
      return Math.max(2, baseSets - 1);
    case 'base':
      return baseSets;
    case 'base_plus_small':
      return peak;
    case 'half':
      return Math.max(1, Math.round(peak / 2));
  }
}

/** Reps in reserve this week: on the last working set, and the most on any set. */
export function blockRir(week: number, goalPhase: GoalPhase = 'Lean Bulk'): { finalRir: number; maxRir: number } {
  const rule = blockWeek(week);
  const goal = GOAL_BLOCK_RULES[goalPhase] ?? GOAL_BLOCK_RULES['Lean Bulk'];
  const finalRir = Math.max(rule.finalRir, goal.minFinalRir);
  return { finalRir, maxRir: Math.max(rule.maxRir, finalRir) };
}

/**
 * The briefing's first line: what this block week asks for and why, for the athlete's goal, in one
 * sentence. Built from BLOCK_WEEKS and blockRir (so a goal that never goes near failure is never
 * told "about 1 rep in the tank") and BLOCK_PHASE_GOAL_VALUE (the reason). A calibration week says
 * how starting weights are found instead.
 */
export function blockWeekLine(week: number, goalPhase: GoalPhase = 'Lean Bulk', calibrating = false): string {
  if (calibrating) return 'This week finds your starting weights, so from week 2 every weight comes from what you log.';
  const rule = blockWeek(week);
  const goal = GOAL_BLOCK_RULES[goalPhase] ? goalPhase : 'Lean Bulk';
  const { finalRir } = blockRir(rule.week, goal);
  const reps = (n: number) => `about ${n} ${n === 1 ? 'rep' : 'reps'} in the tank`;
  const job = BLOCK_PHASE_GOAL_VALUE.accumulation[goal].job;
  const toJob = `to ${job.charAt(0).toLowerCase()}${job.slice(1)}`;
  if (rule.phase === 'intensification') return BLOCK_PHASE_GOAL_VALUE.intensification[goal].line;
  if (rule.phase === 'realisation') return rule.description;
  if (rule.week === 1) return `A comfortable start: one set fewer on each exercise, leaving ${reps(finalRir)}, while you settle into the lifts.`;
  if (rule.week === 2) return `Every exercise gets its full sets, leaving ${reps(finalRir)}, ${toJob}.`;
  const lastWeekRir = blockRir(rule.week - 1, goal).finalRir;
  const extraSets = rule.sets === 'base_plus_small' && GOAL_BLOCK_RULES[goal].smallMuscleBonusSets > 0;
  if (extraSets) return `The most sets of the block, with an extra set on smaller muscles and ${reps(finalRir)} on the last set, ${toJob}.`;
  if (finalRir < lastWeekRir) return `Same sets, harder effort: the last set of each exercise leaves ${reps(finalRir)}, ${toJob}.`;
  return `Same sets and effort as last week, ${reps(finalRir)} on the last set, ${toJob}.`;
}

/** How each phase gets to its goal, in a few words after "Phase N" (the goal itself is the briefing's header). */
const BLOCK_PHASE_HOW: Record<Exclude<BlockPhase, 'calibration'>, Record<GoalPhase, string>> = {
  accumulation: {
    'Lean Bulk': 'adds sets and effort each week',
    Maingain: 'adds sets and effort each week',
    'Cut / Recomp': 'keeps your sets hard at heavy weights',
  },
  intensification: {
    'Lean Bulk': 'lifts heavier for fewer reps',
    Maingain: 'lifts heavier for fewer reps',
    'Cut / Recomp': 'lifts heavier for fewer reps',
  },
  realisation: {
    'Lean Bulk': 'halves your sets so tiredness clears',
    Maingain: 'halves your sets so tiredness clears',
    'Cut / Recomp': 'halves your sets so tiredness clears',
  },
};

/** Which phase of the block a week falls in, counted from 1 (weeks 1–4 are phase 1 in the 6-week block). */
export function blockPhaseNumber(week: number): number {
  const phases: BlockPhase[] = [];
  for (const w of BLOCK_WEEKS.slice(0, blockWeek(week).week)) if (phases[phases.length - 1] !== w.phase) phases.push(w.phase);
  return phases.length;
}

/**
 * The briefing's header and first line for a block week: the header is the phase's goal (BLOCK_PHASE_GOAL_VALUE, the
 * Program page's own words) and the line says how the phase gets there ("Phase 1 adds sets and effort each week.").
 * A new lifter's first week is about finding starting weights instead.
 */
export function blockPhaseBrief(
  week: number,
  goalPhase: GoalPhase = 'Lean Bulk',
  calibrating = false,
  phaseNumber = blockPhaseNumber(week)
): { header: string; line: string } {
  if (calibrating) {
    return { header: BLOCK_PHASE_GOAL_VALUE.calibration[goalPhase].job, line: 'Week 1 finds your starting weights from your own lifts.' };
  }
  const phase = blockWeek(week).phase as Exclude<BlockPhase, 'calibration'>;
  return { header: BLOCK_PHASE_GOAL_VALUE[phase][goalPhase].job, line: `Phase ${phaseNumber} ${BLOCK_PHASE_HOW[phase][goalPhase]}.` };
}


/** A rep range shifted for the week (heavier and realisation weeks take ~2 reps off). */
export function blockRepRange(range: [number, number], week: number): [number, number] {
  const shift = blockWeek(week).repShift;
  if (shift <= 0) return range;
  const bottom = Math.max(Math.min(range[0], MIN_SHIFTED_BOTTOM_REPS), range[0] - shift);
  const top = Math.max(bottom + 2, range[1] - shift);
  return [bottom, top];
}

/** "8-12" shifted for the week; ranges that aren't "a-b" are returned unchanged. */
export function blockRepRangeText(reps: string, week: number): string {
  const m = /^(\d+)\s*[-–]\s*(\d+)$/.exec(reps);
  if (!m) return reps;
  const [a, b] = blockRepRange([parseInt(m[1], 10), parseInt(m[2], 10)], week);
  return `${a}-${b}`;
}

/** True for a week whose weights stay where the last normal week left them. */
export function blockHoldsLoad(week: number): boolean {
  return blockWeek(week).load === 'hold';
}

/** What a calibration week asks for, in one line. */
export const CALIBRATION_RULE = 'Start light · Add weight each set until about 3 reps are left in the tank';

/**
 * Calibration (science register `periodisation-calibration`): an athlete with no lifting data spends
 * week 1 of a block-based plan finding starting weights, and week 2 onwards is set from what they log.
 * True while every lifting session the athlete has logged is a week-1 session of this plan (so it
 * stays true for the whole first week, and is false for anyone with earlier training data).
 */
export function isCalibrationWeek(
  history: WorkoutSession[],
  plan: { id: string; workoutsPerWeek: number; followsBlock?: boolean }
): boolean {
  if (!plan.followsBlock) return false;
  return history
    .filter((w) => w.completed && w.exercises.some((ex) => ex.sets.some((s) => isDoneWorkingSet(s))))
    .every((w) => w.planId === plan.id && (w.programWorkoutNumber ?? Infinity) <= plan.workoutsPerWeek);
}

/**
 * First workout back (science register `periodisation-return-after-gap`). A missed workout is never
 * dropped: the plan is a queue, so the next workout waits and its sets still count toward its plan
 * week. After a gap of this many days, the first workout back keeps last time's weights (nothing
 * goes up) with one working set fewer per exercise, so it restarts comfortably; the plan builds on
 * from what the athlete logs. Strength is largely kept for about three weeks off (Bosquet et al., 2013).
 */
export const RETURN_AFTER_GAP_DAYS = 14;

/** Whole days from the athlete's last finished workout to `date` (YYYY-MM-DD), or undefined with none before it. */
export function daysSinceLastWorkout(history: WorkoutSession[], date: string): number | undefined {
  const last = history
    .filter((w) => w.completed && w.date < date && w.exercises.some((ex) => ex.sets.some((s) => isDoneWorkingSet(s))))
    .map((w) => w.date)
    .sort()
    .pop();
  if (!last) return undefined;
  return daysBetweenLocalDates(last, date);
}

/**
 * Marks a session as the first workout back after a gap: each exercise not yet started loses its
 * last working set (never below one) and carries `firstBackAfterDays`, which the load engine reads
 * to keep last time's weight. Sessions after a shorter gap are returned unchanged.
 */
export function markFirstWorkoutBack(session: WorkoutSession, history: WorkoutSession[]): WorkoutSession {
  if (session.blockPhase === 'calibration' || session.completed) return session;
  const gap = daysSinceLastWorkout(history, session.date);
  if (gap === undefined || gap < RETURN_AFTER_GAP_DAYS) return session;
  return {
    ...session,
    exercises: session.exercises.map((ex) => {
      // Once only: re-planning the same workout must not take another set away.
      if (ex.firstBackAfterDays !== undefined || ex.sets.some((s) => s.completed)) return ex;
      const working = ex.sets.filter(isWorkingSet);
      const drop = working.length > 1 ? working[working.length - 1] : undefined;
      const sets = drop ? ex.sets.filter((s) => s !== drop).map((s, i) => ({ ...s, setNumber: i + 1 })) : ex.sets;
      return { ...ex, sets, firstBackAfterDays: gap };
    }),
  };
}

// ---------------------------------------------------------------------------------------------
// Responsive phase timing (science register `periodisation-responsive`). The 6-week calendar is the
// default; these rules only suggest a change (the athlete accepts or dismisses it, with undo).

/** Main lifts falling that alone justify starting realisation early (no wearable needed). */
export const EARLY_REALISATION_FALLING_LIFTS_ALONE = 3;
/** Main lifts falling that justify realisation early when recovery is also low for several days. */
export const EARLY_REALISATION_FALLING_LIFTS_WITH_LOW_RECOVERY = 2;
/** A main lift counts as falling when its latest session's estimated max is this far below its best in the block. */
export const FALLING_E1RM_FRACTION = 0.97;
/** Main lifts that must have data before rising or falling trends are trusted. */
export const MIN_TRACKED_MAIN_LIFTS = 2;

export type LiftTrend = 'rising' | 'flat' | 'falling';

/**
 * A main lift's trend across its sessions in this block (estimated max per session, oldest first):
 * falling when the latest is under 97% of the best so far or below each of the two before it;
 * rising when the latest beats the first; flat otherwise. Fewer than 2 sessions: no trend.
 */
export function liftTrend(e1rmsOldestFirst: number[]): LiftTrend | undefined {
  const xs = e1rmsOldestFirst.filter((x) => x > 0);
  if (xs.length < 2) return undefined;
  const last = xs[xs.length - 1];
  const earlier = xs.slice(0, -1);
  const twoDrops = xs.length >= 3 && last < xs[xs.length - 2] && xs[xs.length - 2] < xs[xs.length - 3];
  if (last < Math.max(...earlier) * FALLING_E1RM_FRACTION || twoDrops) return 'falling';
  if (last > xs[0]) return 'rising';
  return 'flat';
}

export interface BlockTimingInput {
  /** The plan week the next workout belongs to. */
  activeWeek: number;
  /** True once a session of the active week is done. */
  activeWeekStarted: boolean;
  /** Recovery readings low for several days (readiness.ts evaluateRecoveryTrend 'sustained_low'). */
  sustainedLowRecovery: boolean;
  /** Trend of each main lift with enough data. */
  mainLiftTrends: LiftTrend[];
  /** This run already repeated an accumulation week. */
  alreadyExtended: boolean;
  /** The athlete is new to lifting (experience 'new', or calibrated at the start of this plan). */
  newLifter: boolean;
}

export type BlockTimingKind = 'early_realisation' | 'extend_accumulation' | 'skip_realisation';

export interface BlockTimingMove {
  kind: BlockTimingKind;
  /** The week to move to (1 = the start of the next block). */
  targetWeek: number;
  /** Why, in one sentence for the athlete. */
  reason: string;
  /** The same reason in a few words, for a suggestion's second line (ds-suggestion). */
  brief: string;
}

/**
 * Whether the block's timing should change, and how. At most one suggestion:
 * - Realisation early (weeks 3–5): main lifts falling and recovery low for several days, or three
 *   or more main lifts falling (Bell et al., 2023: deload when performance and readiness drop).
 * - One more accumulation week (before week 5 starts, once per run): every tracked main lift still
 *   rising and recovery not low.
 * - Skip realisation (before week 6 starts, new lifters only): every tracked main lift rising and
 *   recovery not low; a deload adds little for them then (Coleman et al., 2024).
 */
export function assessBlockTiming(input: BlockTimingInput): BlockTimingMove | null {
  const tracked = input.mainLiftTrends;
  const falling = tracked.filter((t) => t === 'falling').length;
  const allRising = tracked.length >= MIN_TRACKED_MAIN_LIFTS && tracked.every((t) => t === 'rising');
  const realisationWeek = BLOCK_WEEKS.find((w) => w.phase === 'realisation')?.week ?? BLOCK_LENGTH_WEEKS;
  const intensificationWeek = BLOCK_WEEKS.find((w) => w.phase === 'intensification')?.week ?? realisationWeek - 1;

  if (input.activeWeek >= 3 && input.activeWeek < realisationWeek) {
    const lowAndFalling = input.sustainedLowRecovery && falling >= EARLY_REALISATION_FALLING_LIFTS_WITH_LOW_RECOVERY;
    if (lowAndFalling || falling >= EARLY_REALISATION_FALLING_LIFTS_ALONE) {
      return {
        kind: 'early_realisation',
        targetWeek: realisationWeek,
        reason: lowAndFalling
          ? `${falling} main lifts have dropped and your recovery readings have been low for several days, so a deload now should help more than pushing on.`
          : `${falling} main lifts have dropped across recent sessions, so a deload now should help more than pushing on.`,
        brief: lowAndFalling
          ? `${falling} main lifts have dropped and your recovery is low.`
          : `${falling} main lifts have dropped over your last few workouts.`,
      };
    }
  }
  if (input.activeWeek === intensificationWeek && !input.activeWeekStarted && !input.alreadyExtended && allRising && !input.sustainedLowRecovery) {
    return {
      kind: 'extend_accumulation',
      targetWeek: intensificationWeek - 1,
      reason: 'Every main lift is still rising and your recovery is normal, so one more week of accumulation should build more before intensification.',
      brief: 'Every main lift is still rising, so build for one more week.',
    };
  }
  if (input.activeWeek === realisationWeek && !input.activeWeekStarted && input.newLifter && allRising && !input.sustainedLowRecovery) {
    return {
      kind: 'skip_realisation',
      targetWeek: 1,
      reason: 'You are new to lifting, every main lift is still rising and your recovery is normal, so you can skip the deload and start the next block.',
      brief: 'Every main lift is still rising, so start again at week 1.',
    };
  }
  return null;
}
