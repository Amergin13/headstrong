import type { BiometricLog, ExperienceLevel, Gender, GoalPhase } from './types';
import type { FoodNumbers } from './foodList';
import { GOAL_RATE } from '../services/progressSeries';
import { GOAL_DISPLAY_NAME } from '../utils/goalNames';
import { LOW_INTAKE_KCAL } from './safetySignals';
import { averageRecentSteps } from './wearableReadings';

/**
 * Daily calories, protein, carbs and fat for the athlete's weight and goal: what they burn, less or more what
 * moves their weight at the pace the goal already has (GOAL_RATE). An estimate, and never for someone under 18,
 * underweight and losing, or under LOWEST_DAILY_KCAL: those are for a doctor or registered dietitian.
 * Evidence for every constant: `energy-target` in scienceRegistry.ts.
 */

/** The athlete's day apart from workouts. */
export type DailyActivity = 'sitting' | 'feet' | 'physical';
/** Times resting calories (FAO/WHO/UNU: sedentary or light 1.40–1.69, active 1.70–1.99). Workouts are added on top. */
export const ACTIVITY_FACTOR: Record<DailyActivity, number> = { sitting: 1.4, feet: 1.6, physical: 1.8 };
/** Average daily steps from which a day counts as on your feet, and as physical (Tudor-Locke and Bassett, 2004). */
export const ON_FEET_STEPS = 7500;
export const PHYSICAL_STEPS = 12500;
/** How far the average must fall below a step before the day drops back, so a target doesn't flip from week to week. */
export const STEPS_MARGIN = 1000;
/** Calories a lifting session adds per kg of bodyweight: about an hour at 5 METs, less the 1 spent anyway. */
export const WORKOUT_KCAL_PER_KG = 4;
/** Energy in a kg of bodyweight gained or lost. */
export const KCAL_PER_KG_BODYWEIGHT = 7700;
/** The daily deficit to aim for; larger ones cost muscle. Kept inside the goal's own pace. */
export const FAT_LOSS_DEFICIT_KCAL = 500;
/** Grams of protein per kg of bodyweight a day. */
export const PROTEIN_G_PER_KG: Record<GoalPhase, number> = { 'Cut / Recomp': 2.2, Maingain: 2, 'Lean Bulk': 2 };
/** Protein follows lean mass, so weight beyond this BMI adds no more of it. */
export const PROTEIN_BMI_CAP = 30;
export const FAT_SHARE_OF_KCAL = 0.25;
export const FAT_MIN_G_PER_KG = 0.6;
/** Below this many calories a day a target is a matter for a doctor or registered dietitian, so it isn't saved. */
export const LOWEST_DAILY_KCAL = LOW_INTAKE_KCAL;
const UNDERWEIGHT_BMI = 18.5;
/** A weight change smaller than this is mostly water, so the target stays as it is. */
export const WEIGHT_CHANGE_FOR_NEW_TARGET_KG = 1;

/** What a target is worked out from. Saved with it, so it is only worked out again when one of these changes. */
export interface TargetBasis {
  goal: GoalPhase;
  weightKg: number;
  heightCm: number;
  age: number;
  sex: Gender;
  workoutsPerWeek: number;
  level: ExperienceLevel;
  activity: DailyActivity;
  /** An eating disorder or a condition that affects food is saved (foodRiskAcross): no figures, only a referral. */
  referred?: boolean;
}
/** The same, as far as the athlete has given it. */
export type KnownBasis = Pick<TargetBasis, 'goal' | 'workoutsPerWeek' | 'level' | 'activity'> & Partial<TargetBasis>;

export type MissingDetail = 'weightKg' | 'heightCm' | 'age' | 'sex';
export const missingDetails = (b: KnownBasis): MissingDetail[] => (['weightKg', 'heightCm', 'age', 'sex'] as const).filter((k) => !b[k]);
export const isComplete = (b: KnownBasis): b is TargetBasis => missingDetails(b).length === 0;

export interface EnergyTarget {
  restingKcal: number;
  /** What the athlete burns on an average day, workouts included. */
  burnKcal: number;
  /** Target minus burn: below zero to lose weight. */
  changeKcal: number;
  perWeekKg: number;
  numbers: FoodNumbers & { kcal: number; proteinG: number; carbsG: number; fatG: number };
}
export type NoTarget = 'referred' | 'under_18' | 'underweight' | 'too_low';

const toTen = (n: number) => Math.round(n / 10) * 10;

/** Resting calories from weight, height, age and sex (ten Haaf and Weijs, 2014, made for people who train). */
export const restingKcal = (b: Pick<TargetBasis, 'weightKg' | 'heightCm' | 'age' | 'sex'>): number =>
  11.936 * b.weightKg + 587.728 * (b.heightCm / 100) - 8.129 * b.age + (b.sex === 'male' ? 191.027 : 0) + 29.279;

/** Daily protein for a goal, in whole grams. The coach's protein answer uses it too. */
export function proteinTargetG(goal: GoalPhase, weightKg: number, heightCm?: number): number {
  const counted = heightCm ? Math.min(weightKg, PROTEIN_BMI_CAP * (heightCm / 100) ** 2) : weightKg;
  return Math.round(counted * (PROTEIN_G_PER_KG[goal] ?? PROTEIN_G_PER_KG.Maingain));
}

/** Daily calories to add or take away so weight moves at the goal's pace. */
function goalChangeKcal(b: TargetBasis): number {
  const rate = GOAL_RATE[b.goal] ?? GOAL_RATE.Maingain;
  const daily = (pctPerWeek: number) => ((pctPerWeek / 100) * b.weightKg * KCAL_PER_KG_BODYWEIGHT) / 7;
  if (rate.max <= 0) return Math.max(daily(rate.min), Math.min(daily(rate.max), -FAT_LOSS_DEFICIT_KCAL));
  // Experienced lifters gain muscle slower, so they take the slow end of the pace; others its middle.
  if (rate.min >= 0) return daily(b.level === 'experienced' ? rate.min : (rate.min + rate.max) / 2);
  return 0;
}

export function workOutTarget(b: TargetBasis): EnergyTarget | NoTarget {
  if (b.referred) return 'referred';
  if (b.age < 18) return 'under_18';
  const losing = (GOAL_RATE[b.goal] ?? GOAL_RATE.Maingain).max <= 0;
  if (losing && b.weightKg / (b.heightCm / 100) ** 2 < UNDERWEIGHT_BMI) return 'underweight';
  const resting = restingKcal(b);
  const burn = toTen(resting * ACTIVITY_FACTOR[b.activity] + (b.workoutsPerWeek * WORKOUT_KCAL_PER_KG * b.weightKg) / 7);
  // Never under what the body uses at rest.
  const kcal = toTen(Math.max(burn + goalChangeKcal(b), resting));
  if (kcal < LOWEST_DAILY_KCAL) return 'too_low';
  const proteinG = proteinTargetG(b.goal, b.weightKg, b.heightCm);
  const fatG = Math.round(Math.max((kcal * FAT_SHARE_OF_KCAL) / 9, b.weightKg * FAT_MIN_G_PER_KG));
  const carbsG = Math.max(0, Math.round((kcal - proteinG * 4 - fatG * 9) / 4));
  const changeKcal = kcal - burn;
  return { restingKcal: toTen(resting), burnKcal: burn, changeKcal, perWeekKg: (changeKcal * 7) / KCAL_PER_KG_BODYWEIGHT, numbers: { kcal, proteinG, carbsG, fatG } };
}

/** Whether anything moved enough to work the target out again. */
export function basisChanged(before: TargetBasis, now: TargetBasis): boolean {
  if (Math.abs(before.weightKg - now.weightKg) >= WEIGHT_CHANGE_FOR_NEW_TARGET_KG) return true;
  if (Boolean(before.referred) !== Boolean(now.referred)) return true;
  return (['goal', 'heightCm', 'age', 'sex', 'workoutsPerWeek', 'level', 'activity'] as const).some((k) => before[k] !== now[k]);
}

/** The athlete's day apart from workouts, from the last two weeks of steps; sitting when there are none. `before` is the day the current target uses. */
export function activityFromSteps(biometrics: BiometricLog[], before?: DailyActivity): DailyActivity {
  const steps = averageRecentSteps(biometrics, 14, undefined, 1) ?? 0;
  const reaches = (level: DailyActivity, from: number) => {
    const isThere = before !== undefined && ACTIVITY_FACTOR[before] >= ACTIVITY_FACTOR[level];
    return steps >= (isThere ? from - STEPS_MARGIN : from);
  };
  return reaches('physical', PHYSICAL_STEPS) ? 'physical' : reaches('feet', ON_FEET_STEPS) ? 'feet' : 'sitting';
}

const kcalText = (n: number) => Math.round(Math.abs(n)).toLocaleString('en-US');

/** "About 0.5 kg a week down"; for the target's own page and the coach. */
export function describeTargetPace(t: EnergyTarget, formatWeight: (kg: number) => string): string {
  return Math.abs(t.perWeekKg) < 0.05 ? 'Your weight stays the same' : `About ${formatWeight(Math.abs(t.perWeekKg))} ${t.perWeekKg < 0 ? 'lost' : 'gained'} a week`;
}

/** The coach's answer to "how are my calories worked out?", in the order the sums are done. */
export function describeHowWorkedOut(b: TargetBasis, t: EnergyTarget, formatWeight: (kg: number) => string): string {
  const step = Math.abs(t.changeKcal) < 5 ? `${GOAL_DISPLAY_NAME[b.goal]} keeps you there` : `${GOAL_DISPLAY_NAME[b.goal]} ${t.changeKcal < 0 ? 'takes off' : 'adds'} ${kcalText(t.changeKcal)}`;
  return (
    `At rest you burn about ${kcalText(t.restingKcal)} calories a day, from your weight (${formatWeight(b.weightKg)}), height, age and sex. ` +
    `Your steps and ${b.workoutsPerWeek} workouts a week bring that to about ${kcalText(t.burnKcal)}. ` +
    `${step}, which makes ${kcalText(t.numbers.kcal)}. ${describeTargetPace(t, formatWeight)}. ` +
    `Protein is set for your weight (${t.numbers.proteinG} g), fat is ${t.numbers.fatG} g and carbs fill the rest. It changes by itself when your weight, goal, workouts or steps do.`
  );
}

/** The coach's answer to "how many calories should I eat?" */
export function describeEnergyTarget(b: TargetBasis, t: EnergyTarget, formatWeight: (kg: number) => string): string {
  const n = t.numbers;
  const against = Math.abs(t.changeKcal) < 5 ? 'about what you burn' : `${kcalText(t.changeKcal)} ${t.changeKcal < 0 ? 'less' : 'more'} than you burn`;
  return (
    `Aim for ${kcalText(n.kcal)} calories a day, with ${n.proteinG} g of protein, ${n.carbsG} g of carbs and ${n.fatG} g of fat. ` +
    `That's ${against}, for ${GOAL_DISPLAY_NAME[b.goal]} at ${formatWeight(b.weightKg)}. ${describeTargetPace(t, formatWeight)}. ` +
    "It's an estimate, so check it against your 7-day average weight after two or three weeks."
  );
}
