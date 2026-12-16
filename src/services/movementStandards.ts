import { BiometricLog, Gender, StrengthPillar, StrengthTier, SubDivision, WorkoutSession } from '../engine/types';
import { formatSentenceCase } from '../utils/typography';
import {
  POLIQUIN_CHIN_UP_TO_BENCH,
  POLIQUIN_CHIN_UP_TO_BENCH_FEMALE,
  PILLAR_STANDARD_SOURCE,
  StandardSource,
  allometricEquivalentAtReferenceBw,
  calculateAllometricScore,
  evaluateStrengthStandard,
  getPoliquinChinUpToBenchRatio,
} from '../engine/strengthStandards';
import { kilgoreAgeGroup } from '../engine/kilgoreStandards';
import { calculateBestPillarDetails, isTestedBest, STANDARD_LIFT_IDS } from './storage';
import { formatShortDate, localDateString, parseLocalDate, DAY_MS } from '../utils/date';
import { isUnilateralExercise } from '../engine/e1rm';
import { bodyweightOnDate } from '../engine/ema';
import { setWeightKg, isDoneWorkingSet } from '../engine/sets';

/**
 * Movement standards: each movement's level (Kilgore / Poliquin, see strengthStandards.ts), how it
 * changed over time, imbalances between movements and left/right differences.
 *
 * Sources:
 * - Kilgore L. Strength performance standards, ExRx.net (squat, deadlift, bench, press by sex,
 *   bodyweight and age group).
 * - Poliquin C. Achieving Structural Balance. T-Nation, 1999: supinated chin-up 81% of the
 *   close-grip bench 1RM (elite male athletes in upper-body sports).
 * - Grindem H et al. Br J Sports Med 2016;50:804–808 and the Delaware-Oslo return-to-sport
 *   criteria: a limb symmetry index of 90% or more. Used here as the line for flagging a weaker side.
 */

export const MOVEMENT_ORDER: StrengthPillar[] = ['Squat', 'Hinge', 'Horizontal Push', 'Vertical Push', 'Horizontal Pull', 'Vertical Pull'];

/** Each standard's card name: the movement, never a variation. */
export const STANDARD_CARD_NAME: Record<StrengthPillar, string> = {
  Squat: 'Squat',
  Hinge: 'Deadlift',
  'Horizontal Push': 'Bench press',
  'Vertical Push': 'Overhead press',
  'Vertical Pull': 'Chin-up',
  'Horizontal Pull': 'Row',
};

/** The lift each standard benchmarks (STANDARD_LIFT_IDS), by name. Rows have none. */
export const STANDARD_LIFT_NAME: Partial<Record<StrengthPillar, string>> = {
  Squat: 'Barbell back squat',
  Hinge: 'Conventional deadlift',
  'Horizontal Push': 'Barbell bench press',
  'Vertical Push': 'Barbell overhead press',
  'Vertical Pull': 'Chin-up',
};

export const MOVEMENT_NAME: Record<StrengthPillar, string> = {
  Squat: 'Squat',
  Hinge: 'Deadlift & hinge',
  'Horizontal Push': 'Bench & chest press',
  'Vertical Push': 'Overhead press',
  'Horizontal Pull': 'Rows',
  'Vertical Pull': 'Chin-ups & pull-ups',
};

const LEVELS: StrengthTier[] = ['Untrained', 'Novice', 'Intermediate', 'Advanced', 'Elite'];
const SUBS: SubDivision[] = ['I', 'II', 'III', 'IV'];

/** 0–19: tier × 4 + sub-division, so levels can be compared and averaged. */
export function levelStep(tier: StrengthTier, sub: SubDivision): number {
  return LEVELS.indexOf(tier) * 4 + SUBS.indexOf(sub);
}

export interface MovementLevel {
  pillar: StrengthPillar;
  name: string;
  source: StandardSource;
  logged: boolean;
  e1rmKg: number;
  /** Set on the standard lift itself, 5 reps or fewer; otherwise estimated from more reps. */
  tested: boolean;
  /** The card's name: the movement (Squat, Deadlift…). */
  standardName: string;
  /** The lift the standard benchmarks; undefined for rows, which have no standard. */
  standardLift?: string;
  /** The level comes from the next best lift in the movement because the standard lift isn't logged yet. */
  proxy?: boolean;
  /** The estimated max includes bodyweight (a chin-up or pull-up; not a lat pulldown standing in). */
  includesBodyweight?: boolean;
  /** The exercise the best came from, e.g. "DB Romanian Deadlift". */
  bestFrom?: string;
  /** Catalog exercise id of the lift the best came from (for canonical ExerciseDetailModal drill-in). */
  bestFromExerciseId?: string;
  tier?: StrengthTier;
  subDivision?: SubDivision;
  step?: number;
  /** % of the way to the next sub-level. */
  progress?: number;
  next?: string | null;
  /** The estimated max that reaches `next`, at today's bodyweight (bodyweight included for chin-ups). */
  nextKg?: number;
  /** Level when this movement was first logged, and that date (only when it has changed since). */
  firstLevel?: string;
  firstLoggedOn?: string;
  /** Mass-independent allometric strength index (E1RM / BW^b; b = 0.55 male, 0.50 female). */
  allometricScore?: number;
  /** Size-adjusted equivalent E1RM at reference bodyweight (82 kg male / 63 kg female). */
  allometricEquivalentKg?: number;
  /** Scientific caveat when a standard is adapted from a different population (e.g. Poliquin ratio for women). */
  caveat?: string;
}

export interface Imbalance {
  id: string;
  kind: 'pull-vs-push' | 'level-gap';
  /** Plain-English finding, built only from the athlete's numbers. */
  message: string;
  /** What to do about it. */
  advice: string;
  /** Optional methodological caveat surfaced alongside the finding. */
  caveat?: string;
  weaker: StrengthPillar;
  stronger: StrengthPillar;
}

export interface SideDifference {
  exerciseId: string;
  exerciseName: string;
  weakerSide: 'left' | 'right';
  /** Weaker side ÷ stronger side, %. */
  symmetryPct: number;
  sessions: number;
  lastLoggedOn: string;
}

export interface MovementStandardsReport {
  /** "men, 18–39": which table the levels use. */
  tableLabel: string;
  levels: MovementLevel[];
  imbalances: Imbalance[];
  sideDifferences: SideDifference[];
}

/** Short names for the main lifts, used by the levels chart, the level list and the strength insight. */
export const LIFT_SHORT_NAME: Record<string, string> = {
  Squat: 'Squat',
  Hinge: 'Deadlift',
  'Horizontal Push': 'Bench',
  'Vertical Push': 'Press',
  'Vertical Pull': 'Chin-up',
};

export const SYMMETRY_FLAG_PCT = 90;

export { isUnilateralExercise };
/** Poliquin's chin-up ratio is flagged when the athlete is more than 10% below it. */
/** A pull below 90% of its expected ratio to bench is flagged as behind (structural balance). */
export const RATIO_FLAG_FRACTION = 0.9;
/** Lifts this many sub-levels apart are flagged as a level gap. */
export const LEVEL_GAP_SUBLEVELS = 4;

export function buildMovementStandards(input: {
  workouts: WorkoutSession[];
  biometrics: BiometricLog[];
  bodyweightKg: number;
  gender: Gender;
  age?: number;
}): MovementStandardsReport {
  const { workouts, biometrics, bodyweightKg, gender, age } = input;
  const bwOnDate = bodyweightOnDate(biometrics, bodyweightKg);
  // Each standard is benchmarked on its own lift (back squat, deadlift, bench press, overhead press, chin-up).
  // Until that lift is logged, the next best lift in the movement stands in for it (a dumbbell press for the
  // overhead press); once it is, other lifts are listed beside it but don't set the level.
  const direct = calculateBestPillarDetails(workouts, bodyweightKg, { bodyweightOnDate: bwOnDate, standardLiftOnly: true });
  const anyLift = calculateBestPillarDetails(workouts, bodyweightKg, { bodyweightOnDate: bwOnDate });
  const sexLabel = gender === 'female' ? 'women' : 'men';
  const tableLabel = `${sexLabel}, ${kilgoreAgeGroup(age).replace('-', '–')}`;

  const levels: MovementLevel[] = MOVEMENT_ORDER.map((pillar) => {
    const proxy = direct[pillar].e1rmKg <= 0 && anyLift[pillar].e1rmKg > 0 && Boolean(STANDARD_LIFT_IDS[pillar]);
    const b = proxy ? anyLift[pillar] : direct[pillar];
    const source = PILLAR_STANDARD_SOURCE[pillar];
    const base: MovementLevel = {
      pillar,
      name: MOVEMENT_NAME[pillar],
      source,
      logged: b.e1rmKg > 0,
      e1rmKg: b.e1rmKg,
      tested: isTestedBest(pillar, b),
      standardName: STANDARD_CARD_NAME[pillar],
      ...(STANDARD_LIFT_NAME[pillar] ? { standardLift: STANDARD_LIFT_NAME[pillar] } : {}),
      ...(proxy ? { proxy } : {}),
      ...(pillar === 'Vertical Pull' && /chin|pull-?up/i.test(b.exerciseName ?? '') ? { includesBodyweight: true } : {}),
      bestFrom: b.exerciseName,
      bestFromExerciseId: b.exerciseId,
    };
    if (!base.logged || source === 'none') return base;
    const std = evaluateStrengthStandard(pillar, b.e1rmKg, bodyweightKg, gender, age);
    const step = levelStep(std.tier, std.subDivision);
    const topped = std.tier === 'Elite' && std.subDivision === 'IV';
    const allometricScore = calculateAllometricScore(b.e1rmKg, bodyweightKg, gender);
    const allometricEquivalentKg = allometricEquivalentAtReferenceBw(b.e1rmKg, bodyweightKg, gender);
    const level: MovementLevel = {
      ...base,
      tier: std.tier,
      subDivision: std.subDivision,
      step,
      progress: std.percentageProgress,
      next: topped ? null : `${std.nextTier} ${std.nextSubDivision}`,
      ...(topped ? {} : { nextKg: std.targetRatio * bodyweightKg }),
      allometricScore,
      allometricEquivalentKg,
      ...(pillar === 'Vertical Pull' && gender === 'female'
        ? {
            caveat: `Approximate guideline: Poliquin's 81% chin-up-to-bench ratio was derived from male athletes, so Treise adjusts the female reference to ${Math.round(
              POLIQUIN_CHIN_UP_TO_BENCH_FEMALE * 100
            )}% of bench.`,
          }
        : {}),
    };

    // Over time: the level from the first week this movement was logged, at that week's bodyweight.
    const dated = workouts
      .filter((w) => w.completed && w.exercises.some((e) => e.pillar === pillar && (proxy || (STANDARD_LIFT_IDS[pillar]?.includes(e.exerciseId) ?? true))))
      .map((w) => w.completedAt || w.date)
      .filter(Boolean)
      .sort();
    if (dated.length) {
      const firstDay = dated[0].includes('T') ? localDateString(new Date(dated[0])) : dated[0].slice(0, 10);
      const weekLaterDate = localDateString(new Date(parseLocalDate(firstDay).getTime() + 7 * DAY_MS));
      const bwThen = bwOnDate(firstDay);
      const early = calculateBestPillarDetails(workouts, bwThen, { before: weekLaterDate, bodyweightOnDate: bwOnDate, standardLiftOnly: !proxy })[pillar];
      if (early.e1rmKg > 0) {
        const then = evaluateStrengthStandard(pillar, early.e1rmKg, bwThen, gender, age);
        // Only a rise: every reader says "up from". A level can also fall, when bodyweight rises faster than the lift.
        if (levelStep(then.tier, then.subDivision) < step) {
          level.firstLevel = `${then.tier} ${then.subDivision}`;
          level.firstLoggedOn = firstDay;
        }
      }
    }
    return level;
  });

  const byPillar = new Map(levels.map((l) => [l.pillar, l]));
  const imbalances: Imbalance[] = [];

  // Poliquin: chin-up (bodyweight included) vs bench press (81% for men; sex-adjusted ~105% caveated guideline for women).
  const bench = byPillar.get('Horizontal Push');
  const chin = byPillar.get('Vertical Pull');
  const targetChinRatio = getPoliquinChinUpToBenchRatio(gender);
  if (bench?.logged && chin?.logged && bench.e1rmKg > 0) {
    const ratio = chin.e1rmKg / bench.e1rmKg;
    if (ratio < targetChinRatio * RATIO_FLAG_FRACTION) {
      imbalances.push({
        id: 'pull-vs-push',
        kind: 'pull-vs-push',
        weaker: 'Vertical Pull',
        stronger: 'Horizontal Push',
        message: `Your chin-up max (with bodyweight) is ${Math.round(ratio * 100)}% of your bench. ${
          gender === 'female'
            ? `An approximate sex-adjusted target is about ${Math.round(targetChinRatio * 100)}% (Poliquin's original ${Math.round(
                POLIQUIN_CHIN_UP_TO_BENCH * 100
              )}% ratio was derived from male athletes).`
            : `Balanced lifters reach about ${Math.round(targetChinRatio * 100)}%.`
        }`,
        advice: 'Pulling is behind pushing. Keep chin-ups, assisted chin-ups, or pulldowns in every week and progress them steadily alongside your presses.',
        ...(gender === 'female'
          ? {
              caveat:
                "Poliquin's 1999 structural balance ratio was studied in male athletes; treat this female reference as a directional guideline.",
            }
          : {}),
      });
    }
  }

  // Level gaps between movements measured on the same standards (one full level or more).
  const ranked = levels.filter((l) => l.source === 'kilgore' && l.logged && l.step !== undefined);
  if (ranked.length >= 2) {
    const strongest = ranked.reduce((a, b) => ((b.step ?? 0) > (a.step ?? 0) ? b : a));
    for (const l of ranked) {
      if (l === strongest) continue;
      if ((strongest.step ?? 0) - (l.step ?? 0) >= LEVEL_GAP_SUBLEVELS) {
        imbalances.push({
          id: `gap-${l.pillar}`,
          kind: 'level-gap',
          weaker: l.pillar,
          stronger: strongest.pillar,
          message: `Your ${l.name.toLowerCase()} is a full level behind your ${strongest.name.toLowerCase()}: ${l.tier} ${l.subDivision} against ${strongest.tier} ${strongest.subDivision}.`,
          advice: l.tested
            ? `Give ${l.name.toLowerCase()} your freshest sets: train it first in the workout until the gap closes.`
            : `That's estimated from ${
                l.bestFrom ? formatSentenceCase(l.bestFrom.replace(/\s*\([^)]*\)\s*$/, '')) : 'a lighter lift'
              }, a lighter lift, so the real gap may be smaller. A few heavy sets of the standard lift will show where you are.`,
        });
      }
    }
  }

  return { tableLabel, levels, imbalances, sideDifferences: buildSideDifferences(workouts) };
}

/**
 * Left/right differences from single-arm and single-leg sets logged per side. Uses the last 3
 * sessions of each exercise; flags a side under 90% of the other (limb symmetry index).
 */
export function buildSideDifferences(workouts: WorkoutSession[]): SideDifference[] {
  const perExercise = new Map<string, { name: string; sessions: { at: string; left: number; right: number }[] }>();
  for (const w of workouts) {
    if (!w.completed) continue;
    const at = w.completedAt || w.date;
    for (const ex of w.exercises) {
      let left = 0;
      let right = 0;
      for (const s of ex.sets) {
        if (!isDoneWorkingSet(s)) continue;
        if (!(s.actualRepsLeft && s.actualRepsLeft > 0 && s.actualRepsRight && s.actualRepsRight > 0)) continue;
        const kg = setWeightKg(s);
        // Same load both sides, so reps compare directly; weight scales the volume when it varies.
        left += s.actualRepsLeft * Math.max(1, kg);
        right += s.actualRepsRight * Math.max(1, kg);
      }
      if (!left || !right) continue;
      const entry = perExercise.get(ex.exerciseId) ?? { name: ex.name, sessions: [] };
      entry.sessions.push({ at, left, right });
      perExercise.set(ex.exerciseId, entry);
    }
  }
  const out: SideDifference[] = [];
  for (const [exerciseId, { name, sessions }] of perExercise) {
    const recent = sessions.sort((a, b) => a.at.localeCompare(b.at)).slice(-3);
    const left = recent.reduce((t, s) => t + s.left, 0);
    const right = recent.reduce((t, s) => t + s.right, 0);
    const pct = Math.round((Math.min(left, right) / Math.max(left, right)) * 100);
    if (pct < SYMMETRY_FLAG_PCT) {
      const lastAt = recent[recent.length - 1].at;
      out.push({
        exerciseId,
        exerciseName: name,
        weakerSide: left < right ? 'left' : 'right',
        symmetryPct: pct,
        sessions: recent.length,
        lastLoggedOn: lastAt.includes('T') ? localDateString(new Date(lastAt)) : lastAt.slice(0, 10),
      });
    }
  }
  return out;
}

/**
 * The coach's answer to "what's my level / am I balanced / is one side weaker", built only from
 * the report (never by the model, which can misread numbers).
 */
export function buildStandardsAnswer(report: MovementStandardsReport, hasBodyweight: boolean): string {
  const logged = report.levels.filter((l) => l.logged && l.source !== 'none' && l.tier);
  const parts: string[] = [];
  if (!hasBodyweight) {
    parts.push('Strength levels compare what you lift with your bodyweight, so log your weight first (Progress → Body weight).');
  } else if (!logged.length) {
    parts.push('Finish a workout with a squat, deadlift, bench, overhead press or chin-up and I can tell you your level on each.');
  } else {
    parts.push(`Your levels (compared with ${report.tableLabel} at your bodyweight):`);
    for (const l of logged) {
      const since = l.firstLevel ? `, up from ${l.firstLevel} when first logged${l.firstLoggedOn ? ` on ${formatShortDate(l.firstLoggedOn, 'auto')}` : ''}` : '';
      const caveatNote = l.caveat ? ` (${l.caveat})` : '';
      parts.push(`• ${l.name}: ${l.tier} ${l.subDivision} (${l.tested ? 'tested' : `estimated${l.bestFrom ? ` from ${l.bestFrom}` : ''}`})${since}.${l.next ? ` Next: ${l.next}.` : ''}${caveatNote}`);
    }
  }
  if (report.imbalances.length || report.sideDifferences.length) {
    parts.push('', 'What to work on:');
    for (const i of report.imbalances) parts.push(`• ${i.message} ${i.advice}`);
    for (const d of report.sideDifferences) {
      parts.push(
        `• ${d.exerciseName}: your ${d.weakerSide} side is doing ${d.symmetryPct}% of the other. Start each set with your ${d.weakerSide} side and match its reps on the other side.`
      );
    }
  } else if (hasBodyweight && logged.length >= 2) {
    parts.push('', 'No imbalances: your lifts are in proportion with each other.');
  }
  parts.push('', 'Levels use Dr Lon Kilgore\'s strength standards; pulling against pressing uses Charles Poliquin\'s ratios. Log single-arm and single-leg sets with "Log each side" to check left against right.');
  return parts.join('\n');
}
