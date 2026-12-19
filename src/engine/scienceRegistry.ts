/**
 * The exercise science register: every rule the app uses to estimate strength, set weights, count
 * volume, judge recovery, compare lifts and choose swaps, with its live values (imported from the
 * code that uses them, so the register can't drift), its owner in code, how strong the evidence is,
 * its sources, how it relates to The Poliquin Principles, and whether a qualified reviewer has
 * checked it. `npm run docs:science` renders it to docs/EXERCISE_SCIENCE.md for review; suite 85
 * fails if that file is stale or an owner named here doesn't exist.
 */
import { DAY_MS } from '../utils/date';
import {
  DEFAULT_EPLEY_DENOMINATOR,
  EQUIPMENT_MULTIPLIERS,
  HARD_SET_MAX_RIR,
  HIGH_REP_RIR_DAMPEN_THRESHOLD,
  ESTIMATED_MAX_STEADY_PCT,
  MAX_E1RM_REPS_FROM_FAILURE,
  BODYWEIGHT_LOAD_RATIOS,
  UNILATERAL_LOAD_FRACTION,
} from './e1rm';
import { EMA_ALPHA } from './ema';
import { LOW_INTAKE_KCAL } from './safetySignals';
import { PROGRESSION_RULES, EQUIPMENT_JUMP_EXPANSION_THRESHOLD, LOW_RECOVERY_LOAD_FRACTION, LOW_RECOVERY_MAX_DROP_FRACTION } from './progressionRules';
import { WARMUP_PROTOCOL } from './warmup';
import { LIGHTER_DAY_ANCHOR_WINDOW_DAYS } from './progression';
import { FAT_LOSS_VOLUME_TRIM, HYPERTROPHY_VOLUME_LANDMARKS, PER_SESSION_MUSCLE_SET_CAP, getGoalAdaptedVolumeRange } from './hypertrophyVolume';
import { AMBER_SHIELD_RECOVERY_MULTIPLIER, MUSCLE_RECOVERY_HOURS, STREAK_MAX_REST_DAYS } from './recovery';
import {
  AMBER_HRV_DROP_PCT,
  AMBER_MIN_SLEEP_HOURS,
  AMBER_RHR_RISE_BPM,
  READINESS_WEIGHTS,
  READINESS_Z_THRESHOLD,
  RECOVERY_READING_MAX_AGE_DAYS,
  SLEEP_REFERENCE_HOURS,
  SLEEP_SCALE_HOURS,
} from './readiness';
import { POLIQUIN_CHIN_UP_TO_BENCH, POLIQUIN_CHIN_UP_TO_BENCH_FEMALE } from './strengthStandards';
import { BIA_MIN_CHANGE, BIA_MIN_SPAN_DAYS, JOINT_LOAD_POINTS, JOINT_LOAD_THRESHOLDS } from './knowledgeGraph';
import { COMPOSITION_SMOOTHING_DAYS, WAIST_CHANGE_CM, WEIGHT_STEADY_KG } from '../services/compositionOverview';
import { PLATEAU_JUDGED_IN } from '../services/coachInterventions';
import {
  EXPECTATION_DEFAULT_WEEKS,
  EXPECTATION_MIN_WEEKS_IN,
  FAT_SHARE_OF_LOSS,
  LEAN_GAIN_MUSCLE_SHARE_MAX,
  NEW_LIFTER_WEEKS,
  PLAN_LIFT_STEADY_KG,
  STRENGTH_EXPECTATION_SLACK_PCT,
  STRENGTH_GAIN_PCT_PER_WEEK,
  WAIST_CM_PER_KG_LOST,
} from '../services/athleteGoals';
import { GOAL_RATE } from '../services/progressSeries';
import {
  ACTIVITY_FACTOR,
  FAT_LOSS_DEFICIT_KCAL,
  FAT_MIN_G_PER_KG,
  FAT_SHARE_OF_KCAL,
  KCAL_PER_KG_BODYWEIGHT,
  LOWEST_DAILY_KCAL,
  ON_FEET_STEPS,
  PHYSICAL_STEPS,
  STEPS_MARGIN,
  PROTEIN_BMI_CAP,
  PROTEIN_G_PER_KG,
  WORKOUT_KCAL_PER_KG,
} from './energyTargets';
import { DEFAULT_ANCHOR_TRANSFER_RATIO, OWN_HISTORY_WINDOW_MS, UNILATERAL_ANCHOR_TRANSFER_RATIO } from './continuityEngine';
import { SESSION_LENGTH } from './sessionLength';
import { STARTER_BASE_SETS, STARTER_REP_RANGES, STARTER_HEAVY_WEEK_MAIN_REST_SECONDS, STARTER_REST_SECONDS, STARTER_SESSIONS_PER_WEEK, STARTER_WEEKS } from './starterPlan';
import {
  BLOCK_PHASE_LABEL,
  BLOCK_WEEKS,
  EARLY_REALISATION_FALLING_LIFTS_ALONE,
  EARLY_REALISATION_FALLING_LIFTS_WITH_LOW_RECOVERY,
  FALLING_E1RM_FRACTION,
  GOAL_BLOCK_RULES,
  MIN_SHIFTED_BOTTOM_REPS,
  MIN_TRACKED_MAIN_LIFTS,
  STRENGTH_SHOWS_IN,
  blockRir,
  blockSetCount,
  RETURN_AFTER_GAP_DAYS,
} from './periodization';
import { MULTI_DAY_SUPPRESSION_MIN_DAYS, MULTI_DAY_SUPPRESSION_WINDOW } from './readiness';
import { LEVEL_GAP_SUBLEVELS, RATIO_FLAG_FRACTION, SYMMETRY_FLAG_PCT } from '../services/movementStandards';
import {
  SPLIT_STANCE_FRONT_LEG_SHARE,
  STANDING_BODYWEIGHT_SHARE,
  SWAP_MAX_SPINAL_INCREASE,
  SWAP_MAX_START_LOAD_RATIO,
} from '../services/swapRecommendations';

/**
 * established: replicated research or a standard formula.
 * framework: a widely used coaching framework; sensible, but the exact numbers aren't measured per athlete.
 * product_estimate: Treise's own working estimate; needs a qualified reviewer before it is trusted.
 */
export type EvidenceLevel = 'established' | 'framework' | 'product_estimate';

/** How a rule relates to The Poliquin Principles (Poliquin, 1997). */
export type PoliquinRelation =
  /** Taken from Poliquin's work. */
  | 'from_poliquin'
  /** Same idea as Poliquin, still supported. */
  | 'aligned'
  /** Poliquin addressed this; later research changed the answer, and Treise follows the later research. */
  | 'updated_since'
  /** Not something the book covers. */
  | 'not_in_book';

export type ReviewStatus = 'unreviewed' | 'reviewed' | 'changes_requested';

export type ScienceArea =
  | 'Strength estimation'
  | 'Weights and progression'
  | 'Training volume'
  | 'Recovery and readiness'
  | 'Standards and balance'
  | 'Swaps and training anywhere'
  | 'Body composition'
  | 'Periodisation'
  | 'Plans'
  | 'Training-load metrics'
  | 'Safety boundary';

export interface ScienceRule {
  id: string;
  area: ScienceArea;
  /** The rule in plain English, as a reviewer would read it. */
  rule: string;
  /** Live values from the code. */
  values: Record<string, string | number>;
  /** Owning code, as `file#symbol` (suite 85 checks each symbol exists in that file). */
  code: string[];
  evidence: EvidenceLevel;
  sources: string[];
  poliquin: { relation: PoliquinRelation; note: string };
  review: { status: ReviewStatus; reviewer?: string; date?: string; notes?: string };
}

const unreviewed = { status: 'unreviewed' as const };
const round3 = (n: number) => Math.round(n * 1000) / 1000;

export const SCIENCE_RULES: ScienceRule[] = [
  // ---------------------------------------------------------------------------
  {
    id: 'strength-e1rm',
    area: 'Strength estimation',
    rule: 'A set is turned into an estimated one-rep max with the Epley formula, counting reps in reserve as reps that could have been done: weight × (1 + (reps + RIR) ÷ 30). Only sets at 3 RIR or closer count; reps + RIR are capped at 15; RIR credit is halved above 12 reps; timed sets never count.',
    values: {
      'Epley divisor': DEFAULT_EPLEY_DENOMINATOR,
      'Max RIR that counts': HARD_SET_MAX_RIR,
      'Reps + RIR cap': MAX_E1RM_REPS_FROM_FAILURE,
      'RIR credit halved above (reps)': HIGH_REP_RIR_DAMPEN_THRESHOLD,
    },
    code: ['src/engine/e1rm.ts#calculateE1RM', 'src/engine/sets.ts#isStrengthSet'],
    evidence: 'established',
    sources: ['Epley (1985)', 'Zourdos et al. (2016), RIR-based RPE scale', 'Halperin et al. (2022), accuracy of predicted reps to failure'],
    poliquin: { relation: 'updated_since', note: 'Poliquin chose loads by rep target (a weight you can lift for the prescribed reps); reps-in-reserve scales came later and let loads follow day-to-day readiness.' },
    review: unreviewed,
  },
  {
    id: 'strength-e1rm-steady-band',
    area: 'Strength estimation',
    rule: 'An exercise\'s estimated max that has moved less than 3% from its first logged session reads as steady, on the exercise card\'s first line and its trend line (white, not amber). A rep or a rep in the tank either way moves it about that much, most of all on light dumbbells.',
    values: { 'Steady band (% of the first estimated max)': ESTIMATED_MAX_STEADY_PCT },
    code: ['src/engine/e1rm.ts#estimatedMaxChange', 'src/services/exerciseInsight.ts#buildGoalDrivenLine1', 'src/components/common/TrendChart.tsx#TrendChart'],
    evidence: 'framework',
    sources: ['Halperin et al. (2022): predicted reps to failure are often off by a rep or more', 'The band is a Treise estimate'],
    poliquin: { relation: 'not_in_book', note: '' },
    review: unreviewed,
  },
  {
    id: 'strength-dumbbell-multiplier',
    area: 'Strength estimation',
    rule: 'Paired dumbbells are logged per hand. For comparison with a barbell, the combined weight is multiplied by 1.18 (dumbbell bench is about 17% below barbell).',
    values: { 'Dumbbell multiplier': EQUIPMENT_MULTIPLIERS.DUMBBELL },
    code: ['src/engine/e1rm.ts#EQUIPMENT_MULTIPLIERS'],
    evidence: 'established',
    sources: ['Saeterbakken, van den Tillaar & Fimland (2011), J Sports Sci'],
    poliquin: { relation: 'not_in_book', note: '' },
    review: unreviewed,
  },
  {
    id: 'strength-rdl-multiplier',
    area: 'Strength estimation',
    rule: 'Romanian deadlift estimates are multiplied by 1.20 to compare with the conventional deadlift standard.',
    values: { 'RDL multiplier': EQUIPMENT_MULTIPLIERS.RDL },
    code: ['src/engine/e1rm.ts#EQUIPMENT_MULTIPLIERS'],
    evidence: 'product_estimate',
    sources: ['Coaching convention; no direct study of the RDL : deadlift ratio found'],
    poliquin: { relation: 'not_in_book', note: '' },
    review: unreviewed,
  },
  {
    id: 'strength-bodyweight-ratios',
    area: 'Strength estimation',
    rule: 'Bodyweight moves add a share of the athlete\'s 7-day average bodyweight to any external load: all of it for pull-ups, chin-ups and dips, 64% for push-ups. Assisted versions subtract the assistance (the effective load never goes below 5 kg).',
    values: {
      'Pull-up share': BODYWEIGHT_LOAD_RATIOS['ex-pullup'] ?? 1,
      'Push-up share': BODYWEIGHT_LOAD_RATIOS['ex-pushup'] ?? 0.64,
    },
    code: ['src/engine/e1rm.ts#BODYWEIGHT_LOAD_RATIOS', 'src/engine/e1rm.ts#getEffectiveBodyweightLoadKg'],
    evidence: 'established',
    sources: ['Ebben et al. (2011), push-up ground reaction forces (~64% of bodyweight)'],
    poliquin: { relation: 'not_in_book', note: '' },
    review: unreviewed,
  },
  {
    id: 'strength-unilateral-start',
    area: 'Strength estimation',
    rule: 'When starting a single-arm or single-leg version of a lift from the two-sided version, the starting weight begins from half. This only seeds starting weights; it never changes estimated maxes or strength levels.',
    values: { 'Unilateral starting fraction': UNILATERAL_LOAD_FRACTION },
    code: ['src/engine/e1rm.ts#UNILATERAL_LOAD_FRACTION'],
    evidence: 'product_estimate',
    sources: ['No published conversion found; deliberately conservative'],
    poliquin: { relation: 'not_in_book', note: '' },
    review: unreviewed,
  },
  // ---------------------------------------------------------------------------
  {
    id: 'progression-double',
    area: 'Weights and progression',
    rule: 'Double progression. Every working set at the top of the rep range with good effort (RIR 1+, or 0 on planned failure sets): add one step and return to the bottom of the range. Inside the range: same weight, add a rep to up to two sets. Below the range: drop at least one step. Jumps are capped at about 10% plus one step.',
    values: {
      'Barbell step (kg)': PROGRESSION_RULES.barbellIncrementKg,
      'Dumbbell step (kg per hand)': PROGRESSION_RULES.dumbbellIncrementKg,
      'Machine/cable step (kg)': PROGRESSION_RULES.otherIncrementKg,
      'Max session jump': `${PROGRESSION_RULES.maxSessionIncreaseFraction * 100}% + 1 step`,
      'Min RIR for progress': PROGRESSION_RULES.minRirForProgress,
    },
    code: ['src/engine/progressionRules.ts#PROGRESSION_RULES', 'src/engine/progressionRules.ts#evaluateRepRangeDoubleProgression'],
    evidence: 'established',
    sources: ['Progressive overload (ACSM position stand, 2009)', 'Double progression is a long-standing coaching method'],
    poliquin: { relation: 'aligned', note: 'Poliquin also progressed load once rep targets were met; he favoured frequent changes of rep range, which Treise does by phase rather than every few sessions.' },
    review: unreviewed,
  },
  {
    id: 'warmup-ramp',
    area: 'Weights and progression',
    rule: 'Warm-ups are worked out from today\'s working weight whenever it is set or changes. The first big lift for a muscle group gets two ramp sets when heavy (about half the working weight × 8, then about three-quarters × 4), or one set at about 60% × 6 when moderate. A second big lift for muscles already warm gets one set at about 60% × 5. Single-joint exercises, bodyweight exercises and light working weights get none; weighted pull-ups and dips get one set at bodyweight × 5. Every warm-up, including one the athlete adds, is rounded to a weight they can load in their own unit (kg or lb). Warm-ups never count as hard sets.',
    values: {
      'Heavy first lift': `${round3(WARMUP_PROTOCOL.firstRampFraction * 100)}% × ${WARMUP_PROTOCOL.firstRampReps}, ${round3(WARMUP_PROTOCOL.secondRampFraction * 100)}% × ${WARMUP_PROTOCOL.secondRampReps}`,
      'Moderate first lift / second lift': `${round3(WARMUP_PROTOCOL.singleFraction * 100)}% × ${WARMUP_PROTOCOL.singleRepsFirst} / × ${WARMUP_PROTOCOL.singleRepsSecond}`,
      'Heavy from (kg, barbell / dumbbell pair)': `${WARMUP_PROTOCOL.heavyKg} / ${WARMUP_PROTOCOL.heavyDumbbellKg}`,
      'No warm-up below (kg, barbell / dumbbell pair)': `${WARMUP_PROTOCOL.minKg} / ${WARMUP_PROTOCOL.minDumbbellKg}`,
    },
    code: ['src/engine/warmup.ts#calculateWarmupPrescription', 'src/engine/warmup.ts#warmupSetsForWorkingWeight'],
    evidence: 'framework',
    sources: [
      'Ribeiro et al. (2020), specific warm-up sets before resistance training',
      'McCrary et al. (2015), warm-up and performance (systematic review)',
      'Percentages and thresholds are Treise\'s choice within common coaching practice',
    ],
    poliquin: { relation: 'aligned', note: 'Poliquin also ramped with fewer, heavier warm-up sets on the first lift and little or none afterwards.' },
    review: unreviewed,
  },
  {
    id: 'progression-coarse-jumps',
    area: 'Weights and progression',
    rule: 'When the next available weight is a big jump (over 7.5%, common with dumbbells), the rep range is widened instead of forcing the jump.',
    values: { 'Big-jump threshold': `${EQUIPMENT_JUMP_EXPANSION_THRESHOLD * 100}%` },
    code: ['src/engine/progressionRules.ts#EQUIPMENT_JUMP_EXPANSION_THRESHOLD'],
    evidence: 'framework',
    sources: ['Coaching practice for fixed-increment equipment'],
    poliquin: { relation: 'not_in_book', note: '' },
    review: unreviewed,
  },
  {
    id: 'progression-personalized-start',
    area: 'Weights and progression',
    rule: 'Starting weights come from the athlete\'s own history first, then from strength ratios learned from their other lifts, then from onboarding answers. Template weights are never shown unscaled; a weight written in the athlete\'s own imported program is used as written.',
    values: {},
    code: ['src/engine/loadPersonalization.ts#personalizeSessionLoads'],
    evidence: 'framework',
    sources: ['Individualised load prescription'],
    poliquin: { relation: 'not_in_book', note: '' },
    review: unreviewed,
  },
  // ---------------------------------------------------------------------------
  {
    id: 'volume-hard-sets',
    area: 'Training volume',
    rule: `Weekly volume is counted in hard sets per muscle: completed working sets (warm-ups excluded) that end ${HARD_SET_MAX_RIR} or fewer reps in reserve (a set logged without a reps-in-reserve figure is treated as 2), 1 set for the main muscle and 0.5 for helper muscles. Sets left further from failure are logged but not counted: muscle growth rises as sets end closer to failure.`,
    values: { 'Helper muscle credit': 0.5, 'Most reps in reserve that count': HARD_SET_MAX_RIR },
    code: ['src/services/storage.ts#countHardSets', 'src/services/storage.ts#calculateWeeklyMuscleVolume', 'src/engine/hypertrophyVolume.ts#MUSCLE_TO_VOLUME_KEY'],
    evidence: 'framework',
    sources: [
      'Schoenfeld, Ogborn & Krieger (2017), weekly set dose-response',
      'Pelland et al. (2026), Sports Medicine: weekly volume and frequency meta-regressions; fractional set counting',
      'Robinson et al. (2024), Sports Medicine: hypertrophy improves as sets end closer to failure',
    ],
    poliquin: { relation: 'updated_since', note: 'Poliquin programmed volume per session (sets × reps, e.g. 10 × 10); counting weekly hard sets per muscle is the later, better-supported measure.' },
    review: unreviewed,
  },
  {
    id: 'volume-landmarks',
    area: 'Training volume',
    rule: 'Each muscle has weekly set landmarks: maintenance, minimum effective, the adaptive range, and roughly the most that can be recovered from. Goals adjust the range: building muscle uses the adaptive range; losing fat trims it by about 30% (never below maintenance), because recovery is lower in a deficit and heavy, hard sets rather than extra sets keep the muscle. The sets-per-muscle scale judges a week against them: below the minimum effective volume (maintenance volume while losing fat, and for new lifters) is too few, from there to the range is enough, the range gives the most, and past it extra sets mostly add fatigue.',
    values: Object.fromEntries(
      ['Chest', 'Back', 'Quads', 'Hamstrings', 'SideDelts', 'Biceps'].map((k) => {
        const l = HYPERTROPHY_VOLUME_LANDMARKS[k];
        const cut = getGoalAdaptedVolumeRange(k, 'Cut / Recomp');
        return [l?.displayName ?? k, l ? `MEV ${l.mev}, MAV ${l.mavMin}–${l.mavMax}, MRV ${l.mrv}; losing fat ${cut.minSets}–${cut.maxSets}` : '—'];
      })
    ),
    code: ['src/engine/hypertrophyVolume.ts#HYPERTROPHY_VOLUME_LANDMARKS', 'src/engine/hypertrophyVolume.ts#getGoalAdaptedVolumeRange', 'src/engine/hypertrophyVolume.ts#muscleVolumeScale'],
    evidence: 'framework',
    sources: ['Israetel, Hoffmann & Smith, Renaissance Periodization volume landmarks (MV/MEV/MAV/MRV)', 'Schoenfeld et al. (2017); Baz-Valle et al. (2022); Pelland et al. (2026) on weekly volume', `Losing fat: Helms et al. (2014); Murphy & Koehler (2022). The ${Math.round(FAT_LOSS_VOLUME_TRIM * 100)}% trim is a Treise estimate within the usual 25–35%`],
    poliquin: { relation: 'updated_since', note: 'The landmark framework is newer than the book; Poliquin\'s per-session volume prescriptions are replaced by weekly ranges per muscle.' },
    review: unreviewed,
  },
  {
    id: 'volume-session-cap',
    area: 'Training volume',
    rule: 'One muscle gets at most a set number of hard sets in one session, by goal; higher weekly targets are split across sessions. Past it, more sets in the same session add fatigue and cost performance more than they add growth, while how often a muscle is trained matters little once the weekly sets are equal. Built-in plans stay under the cap.',
    values: Object.fromEntries(Object.entries(PER_SESSION_MUSCLE_SET_CAP).map(([g, n]) => [g, `${n} sets per muscle per session`])),
    code: ['src/engine/hypertrophyVolume.ts#PER_SESSION_MUSCLE_SET_CAP'],
    evidence: 'product_estimate',
    sources: [
      'Pelland et al. (2026), Sports Medicine: frequency has little effect on growth once weekly volume is equal',
      'De Souza et al. (2026), Int J Sports Med: 21 sets in a session raised effort and cut performance more than 7 or 14; swelling cleared within 24 hours at every volume',
      'The cap values (12 building, 8 losing fat) are a Treise estimate',
    ],
    poliquin: { relation: 'not_in_book', note: '' },
    review: unreviewed,
  },
  {
    id: 'volume-experience-bands',
    area: 'Training volume',
    rule: 'Weekly-set targets scale with experience. New lifters: from maintenance volume (MV) to the bottom of the adaptive range (MAV), for every goal. Intermediate and experienced lifters: the goal-adjusted adaptive range. The starter plan must reach the new-lifter range for every muscle it trains, averaged over its two-week A/B rotation, and never exceed the maximum recoverable volume.',
    values: Object.fromEntries(
      ['Chest', 'Back', 'Quads', 'Hamstrings', 'SideDelts', 'Calves', 'RearDelts'].map((k) => {
        const l = HYPERTROPHY_VOLUME_LANDMARKS[k];
        return [l?.displayName ?? k, l ? `new ${l.mv}–${l.mavMin}; intermediate ${l.mavMin}–${l.mavMax}` : '—'];
      })
    ),
    code: ['src/engine/hypertrophyVolume.ts#getGoalAdaptedVolumeRange'],
    evidence: 'product_estimate',
    sources: ['Schoenfeld, Ogborn & Krieger (2017); Pelland et al. (2026): most growth comes from the first weekly sets', 'Using MV as the new-lifter floor is a Treise estimate'],
    poliquin: { relation: 'not_in_book', note: '' },
    review: { status: 'unreviewed', notes: 'Front shoulders: landmarks (MAV 4–8, MRV 12) look like direct work, but Treise credits pressing too, so normal pressing plans show 9–14 sets. Decide whether front-shoulder targets should count direct sets only.' },
  },
  {
    id: 'volume-plan-target',
    area: 'Training volume',
    rule: 'On a plan, the plan\'s sets for the current week are the target: weekly-volume advice says "on plan", "planned sets still to do", "more than your plan", "lighter week" or "not trained in your current plan", and only suggests adding sets when the athlete isn\'t on a plan. Planned sets are counted exactly like logged sets.',
    values: {},
    code: ['src/services/storage.ts#plannedWeeklyMuscleSets', 'src/services/storage.ts#activePlanWeekVolume', 'src/engine/knowledgeGraph.ts#buildAthleteKnowledgeGraph'],
    evidence: 'framework',
    sources: ['One source per number (AGENTS.md rule 9)'],
    poliquin: { relation: 'not_in_book', note: '' },
    review: unreviewed,
  },
  {
    id: 'volume-rep-ranges',
    area: 'Training volume',
    rule: 'Hypertrophy work uses moderate rep ranges taken close to failure (typically 6–15 for compounds, up to ~20 for isolation and bodyweight); muscle growth is similar across a wide range of loads when sets are near failure.',
    values: {},
    code: ['src/services/seedData.ts#SEED_EXERCISES'],
    evidence: 'established',
    sources: ['Schoenfeld et al. (2017), low- vs high-load meta-analysis', 'Lasevicius et al. (2018)'],
    poliquin: { relation: 'updated_since', note: 'Poliquin tied specific rep counts and time under tension to specific adaptations; later research shows growth is similar across wide rep ranges when effort is high.' },
    review: unreviewed,
  },
  // ---------------------------------------------------------------------------
  {
    id: 'recovery-muscle-windows',
    area: 'Recovery and readiness',
    rule: 'Each muscle has a typical recovery window after hard training, from about 24 hours (side delts, calves) to 72 hours (hamstrings). It is advice only and never blocks training.',
    values: Object.fromEntries(Object.entries(MUSCLE_RECOVERY_HOURS).slice(0, 6).map(([m, h]) => [m, `${h} h`])),
    code: ['src/engine/recovery.ts#MUSCLE_RECOVERY_HOURS'],
    evidence: 'framework',
    sources: ['Schoenfeld, Ogborn & Krieger (2016), training frequency', 'Coaching convention for recovery between sessions'],
    poliquin: { relation: 'aligned', note: 'Poliquin also scheduled body parts around recovery; Treise uses frequency research rather than fixed splits.' },
    review: unreviewed,
  },
  {
    id: 'recovery-readiness-score',
    area: 'Recovery and readiness',
    rule: 'Daily readiness combines HRV, resting heart rate and sleep, each compared with the athlete\'s own recent baseline: 0.50 × HRV z − 0.30 × resting HR z + 0.20 × (sleep − 7.5) ÷ 1.5. Primed at +0.8 or above; low recovery ("Amber Shield") at −0.8 or below.',
    values: {
      'HRV weight': READINESS_WEIGHTS.hrv,
      'Resting HR weight': READINESS_WEIGHTS.rhr,
      'Sleep weight': READINESS_WEIGHTS.sleep,
      'Sleep reference (h)': SLEEP_REFERENCE_HOURS,
      'Sleep scale (h)': SLEEP_SCALE_HOURS,
      'Primed / low threshold': `±${READINESS_Z_THRESHOLD}`,
    },
    code: ['src/engine/readiness.ts#calculateDailyReadiness', 'src/engine/readiness.ts#READINESS_WEIGHTS'],
    evidence: 'product_estimate',
    sources: ['Plews et al. (2013), HRV-guided training', 'Buchheit (2014), monitoring with HR and HRV', 'Weights are Treise\'s choice'],
    poliquin: { relation: 'not_in_book', note: 'Wearable recovery data postdates the book.' },
    review: unreviewed,
  },
  {
    id: 'recovery-amber-triggers',
    area: 'Recovery and readiness',
    rule: 'Low recovery also triggers on any one of: HRV down more than 15% from baseline, resting heart rate up 4 bpm or more, or under 6 hours\' sleep. What it changes in the workout is in recovery-low-day-load; it also stretches muscle recovery windows by 1.2×.',
    values: {
      'HRV drop (%)': AMBER_HRV_DROP_PCT,
      'Resting HR rise (bpm)': AMBER_RHR_RISE_BPM,
      'Minimum sleep (h)': AMBER_MIN_SLEEP_HOURS,
      'Recovery window scale': AMBER_SHIELD_RECOVERY_MULTIPLIER,
    },
    code: ['src/engine/readiness.ts#AMBER_HRV_DROP_PCT', 'src/engine/recovery.ts#AMBER_SHIELD_RECOVERY_MULTIPLIER'],
    evidence: 'product_estimate',
    sources: ['Thresholds are Treise\'s choice, informed by HRV-monitoring practice'],
    poliquin: { relation: 'not_in_book', note: '' },
    review: unreviewed,
  },
  {
    id: 'recovery-low-day-load',
    area: 'Recovery and readiness',
    rule: 'On a low-recovery day nothing goes up: the weight and rep targets stay at last time\'s, with the usual sets and reps in the tank. The athlete can opt in (1 tap, never forced) to lift about 5% lighter, to the nearest weight they can load; if the next weight down is more than 10% lighter (a light dumbbell), the weight stays the same; assisted moves get one more step of assistance. Sets and reps are never cut and effort targets never change on a low day: hard sets close to failure drive muscle growth across a wide range of loads, so a slightly lighter weight keeps the stimulus, while fewer sets or stopping further from failure would cut it. A session lifted lighter is not used as the starting point for the next one when a normal session of that exercise came within the previous 28 days. Repeated low recovery brings the lighter week forward (periodisation-responsive), and that is where sets drop.',
    values: {
      'Lighter option': `${round3((1 - LOW_RECOVERY_LOAD_FRACTION) * 100)}% off, nearest loadable weight`,
      'Largest drop before keeping the weight': `${round3(LOW_RECOVERY_MAX_DROP_FRACTION * 100)}%`,
      'Normal session that replaces a lighter one as anchor (days)': LIGHTER_DAY_ANCHOR_WINDOW_DAYS,
    },
    code: [
      'src/engine/progressionRules.ts#lowRecoveryWeightKg',
      'src/engine/recovery.ts#applyRecoveryModulation',
      'src/engine/progression.ts#findLastCompletedExerciseSession',
    ],
    evidence: 'framework',
    sources: [
      'Helms et al. (2016), RIR-based RPE scale for resistance training',
      'Greig et al. (2020), autoregulation in resistance training',
      'Schoenfeld et al. (2017), low- vs high-load training and hypertrophy (meta-analysis)',
      'Refalo et al. (2023), proximity to failure and hypertrophy (meta-analysis)',
      'Knowles et al. (2018), inadequate sleep and muscle strength',
      'Bell et al. (2023), deloading practices in strength and physique sports (Delphi consensus)',
      'The 5% figure is Treise\'s choice within the usual autoregulation range',
    ],
    poliquin: { relation: 'not_in_book', note: 'Wearable recovery data postdates the book.' },
    review: unreviewed,
  },
  {
    id: 'recovery-fresh-reading',
    area: 'Recovery and readiness',
    rule: 'Only a reading from today or yesterday (that carries recovery data) can set today\'s readiness.',
    values: { 'Max reading age (days)': RECOVERY_READING_MAX_AGE_DAYS },
    code: ['src/engine/readiness.ts#currentRecoveryLog'],
    evidence: 'framework',
    sources: ['Data freshness rule'],
    poliquin: { relation: 'not_in_book', note: '' },
    review: unreviewed,
  },
  // ---------------------------------------------------------------------------
  {
    id: 'standards-kilgore',
    area: 'Standards and balance',
    rule: 'Squat, deadlift, bench and overhead press are compared with published strength tables by sex, bodyweight class and age group, each level split into four sub-levels. A level is "tested" when the standard lift was done at 5 reps or fewer.',
    values: {},
    code: ['src/engine/kilgoreStandards.ts#KILGORE_STANDARDS', 'src/engine/strengthStandards.ts#getThresholds'],
    evidence: 'framework',
    sources: ['Kilgore, Rippetoe et al., strength standards tables (ExRx.net)'],
    poliquin: { relation: 'not_in_book', note: '' },
    review: unreviewed,
  },
  {
    id: 'standards-poliquin-ratio',
    area: 'Standards and balance',
    rule: 'Pulling balance: a chin-up estimated max below 90% of the expected ratio to bench is flagged as pulling behind pushing. Men: chin-up ≈ 81% of bench; women: a caveated ~105% guideline.',
    values: {
      'Chin-up : bench (men)': POLIQUIN_CHIN_UP_TO_BENCH,
      'Chin-up : bench (women, caveated)': POLIQUIN_CHIN_UP_TO_BENCH_FEMALE,
      'Flag below': `${RATIO_FLAG_FRACTION * 100}% of ratio`,
    },
    code: ['src/engine/strengthStandards.ts#POLIQUIN_CHIN_UP_TO_BENCH', 'src/services/movementStandards.ts#RATIO_FLAG_FRACTION'],
    evidence: 'framework',
    sources: ['Poliquin, "Achieving Structural Balance" (1999)', 'Not validated in peer-reviewed research; used as a coaching guideline'],
    poliquin: { relation: 'from_poliquin', note: 'Directly from Poliquin\'s structural balance ratios. Useful as a prompt to train pulling, not as a measured norm.' },
    review: unreviewed,
  },
  {
    id: 'standards-gaps-and-symmetry',
    area: 'Standards and balance',
    rule: 'Lifts four or more sub-levels apart are flagged as a level gap; a left/right difference below 90% over the last three sessions is flagged as an asymmetry.',
    values: { 'Level gap (sub-levels)': LEVEL_GAP_SUBLEVELS, 'Symmetry flag (%)': SYMMETRY_FLAG_PCT },
    code: ['src/services/movementStandards.ts#LEVEL_GAP_SUBLEVELS', 'src/services/movementStandards.ts#SYMMETRY_FLAG_PCT'],
    evidence: 'framework',
    sources: ['Grindem et al. (2016), limb symmetry index ≥ 90%'],
    poliquin: { relation: 'aligned', note: 'Same idea as structural balance: find and address weak links.' },
    review: unreviewed,
  },
  // ---------------------------------------------------------------------------
  {
    id: 'swaps-fit',
    area: 'Swaps and training anywhere',
    rule: 'A swap keeps the same main muscle and movement pattern first, matches compound or isolation, uses only kit available at the location, never adds more than 0.15 to the spinal-load index by default, and penalises loading an extra joint. If even the best option trains a different muscle it is labelled "Closest available" and the coach never picks it automatically.',
    values: { 'Max spinal-load increase': SWAP_MAX_SPINAL_INCREASE },
    code: ['src/services/swapRecommendations.ts#swapMovementFitIssues', 'src/services/swapRecommendations.ts#rankSwapRecommendations'],
    evidence: 'framework',
    sources: ['Exercise selection by movement pattern and target muscle (coaching practice)', 'Maeo et al. (2021, 2023) and Pedrosa et al. (2022) on muscle-length-specific loading'],
    poliquin: { relation: 'aligned', note: 'Poliquin varied exercises within a movement pattern; Treise varies by location and availability rather than on a fixed schedule.' },
    review: unreviewed,
  },
  {
    id: 'swaps-starting-load',
    area: 'Swaps and training anywhere',
    rule: 'The starting weight after a swap uses the athlete\'s own history for the new exercise (last 90 days) when it exists. Otherwise it is converted from today\'s lift with a transfer ratio, rounded down to real plates, and capped at 95% of today\'s estimate; machines and cables are calibrated on the first set instead of converted.',
    values: {
      'Own history window (days)': Math.round(OWN_HISTORY_WINDOW_MS / DAY_MS),
      'Default transfer ratio': DEFAULT_ANCHOR_TRANSFER_RATIO,
      'Single-arm/leg transfer ratio': UNILATERAL_ANCHOR_TRANSFER_RATIO,
      'Start cap (share of today)': SWAP_MAX_START_LOAD_RATIO,
    },
    code: [
      'src/engine/continuityEngine.ts#ANCHOR_TRANSFER_RATIOS',
      'src/services/swapRecommendations.ts#maxSwapStartWeightKg',
      'src/services/sessionPreparation.ts#swapExerciseInWorkout',
    ],
    evidence: 'product_estimate',
    sources: ['Saeterbakken et al. (2011) for dumbbell vs barbell', 'Other transfer ratios are Treise estimates; set-1 recalibration corrects them'],
    poliquin: { relation: 'not_in_book', note: '' },
    review: unreviewed,
  },
  {
    id: 'swaps-single-leg-bodyweight',
    area: 'Swaps and training anywhere',
    rule: 'Standing lower-body lifts are compared per working leg including bodyweight: about 85% of bodyweight sits above the legs, a split stance puts about 85% on the front leg, and a single-leg lift puts it all on one leg.',
    values: {
      'Bodyweight above the legs': round3(STANDING_BODYWEIGHT_SHARE),
      'Front-leg share (split stance)': round3(SPLIT_STANCE_FRONT_LEG_SHARE),
    },
    code: ['src/services/swapRecommendations.ts#STANDING_BODYWEIGHT_SHARE'],
    evidence: 'product_estimate',
    sources: ['Body segment parameters (Winter, Biomechanics and Motor Control of Human Movement)', 'Škarabot et al. (2016), bilateral deficit'],
    poliquin: { relation: 'not_in_book', note: '' },
    review: unreviewed,
  },
  // ---------------------------------------------------------------------------
  {
    id: 'body-weight-average',
    area: 'Body composition',
    rule: 'Bodyweight is shown as a 7-day exponential average (25% today, 75% the previous average) so daily water swings don\'t read as change. It is only shown after a real weigh-in.',
    values: { 'Today\'s weight share': EMA_ALPHA },
    code: ['src/engine/ema.ts#EMA_ALPHA'],
    evidence: 'established',
    sources: ['Exponential smoothing of noisy daily measurements'],
    poliquin: { relation: 'not_in_book', note: '' },
    review: unreviewed,
  },
  {
    id: 'body-scale-composition',
    area: 'Body composition',
    rule: 'Body fat and lean mass from a consumer scale only count as a trend over 12+ weeks and beyond ±2 kg / ±2%; waist and tape measurements alongside steady strength are the preferred signs.',
    values: { 'Minimum span (days)': BIA_MIN_SPAN_DAYS, 'Minimum change': BIA_MIN_CHANGE },
    code: ['src/engine/knowledgeGraph.ts#BIA_MIN_SPAN_DAYS'],
    evidence: 'established',
    sources: ['Siedler et al. (2023), consumer BIA accuracy'],
    poliquin: { relation: 'not_in_book', note: 'Poliquin\'s later BioSignature method linked skinfold sites to hormones; that link is not supported by research and Treise does not use it.' },
    review: unreviewed,
  },
  {
    id: 'composition-change',
    area: 'Body composition',
    rule: 'The composition card compares 7-day averages, not single readings. Weight counts as moving beyond ±0.5 kg of its 7-day average and the waist beyond ±1 cm (tape error). With no smart-scale body fat, the waist stands in for fat: weight up with the waist unchanged is little fat, both up is some fat, weight steady with the waist down is fat loss. The Measurements summary uses the same ±1 cm for every tape site.',
    values: { 'Weight steady band (kg)': WEIGHT_STEADY_KG, 'Tape steady band, any site (cm)': WAIST_CHANGE_CM, 'Smoothing (days)': COMPOSITION_SMOOTHING_DAYS },
    code: ['src/services/compositionOverview.ts#WEIGHT_STEADY_KG'],
    evidence: 'product_estimate',
    sources: ['Ross et al. (2020), waist circumference as a vital sign (IAS/ICCR consensus)', 'Siedler et al. (2023), consumer BIA accuracy'],
    poliquin: { relation: 'not_in_book', note: 'Poliquin tracked body fat by skinfolds; Treise uses the waist because a tape is what most athletes have.' },
    review: unreviewed,
  },
  {
    id: 'goal-weight-pace',
    area: 'Body composition',
    rule: 'Each goal has a weekly bodyweight pace, as a share of bodyweight, judged on the 7-day average over the last 2–4 weeks: Build Muscle gains 0.25–0.5% a week (faster adds mostly fat), Get Lean loses 0.5–1% a week (faster costs muscle and strength), Stay Lean stays within 0.25% a week. The Weight chart, the composition card, the Main goal and the Program page all read this one pace.',
    values: Object.fromEntries(Object.entries(GOAL_RATE).map(([phase, r]) => [`${phase} (% a week)`, `${r.min} to ${r.max}`])),
    code: ['src/services/progressSeries.ts#GOAL_RATE', 'src/services/progressSeries.ts#weightPace'],
    evidence: 'established',
    sources: [
      'Garthe et al. (2011): losing 0.7% of bodyweight a week kept and built lean mass; 1.4% a week did not',
      'Iraki et al. (2019): a lean gain of 0.25–0.5% of bodyweight a week',
      'Helms et al. (2014): 0.5–1% a week when losing fat',
    ],
    poliquin: { relation: 'not_in_book', note: '' },
    review: unreviewed,
  },
  {
    id: 'energy-target',
    area: 'Body composition',
    rule: 'On Nutrition (one phone only, H3-01), daily calories = what the athlete burns, less or more what moves their weight at the goal\'s own pace. Burn = resting calories (from weight, height, age and sex) × their day apart from workouts, plus their workouts. The day comes from the average steps of the last two weeks, and moves to a lower level only once it is 1,000 steps under it, so the target does not flicker. Nobody types a target or picks an activity level. Get Lean takes off 500 kcal a day, kept inside the 0.5–1% pace; Build Muscle adds the middle of its 0.25–0.5% pace, or the slow end for experienced lifters; Stay Lean matches the burn. Never under resting calories. Protein is 2.2 g per kg when losing fat and 2 g otherwise, fat a quarter of calories, carbs the rest. It is worked out again when the 7-day average moves by 1 kg or the goal, training or details change. No target under 18, with a saved eating disorder or condition that affects food, when underweight and losing, or under 1,200 kcal: those go to a doctor or registered dietitian. An equation is an estimate (about 8 in 10 people are within 10% at rest), so the weight trend is the check.',
    values: {
      'Steps a day: on feet / physical from': `${ON_FEET_STEPS} / ${PHYSICAL_STEPS}`,
      'Steps under a level before it drops': STEPS_MARGIN,
      'Day apart from workouts: sitting / on feet / physical': `× ${ACTIVITY_FACTOR.sitting} / ${ACTIVITY_FACTOR.feet} / ${ACTIVITY_FACTOR.physical}`,
      'A workout (kcal per kg)': WORKOUT_KCAL_PER_KG,
      'Energy in 1 kg of bodyweight (kcal)': KCAL_PER_KG_BODYWEIGHT,
      'Fat-loss deficit (kcal a day)': FAT_LOSS_DEFICIT_KCAL,
      'Protein (g per kg): Get Lean / others': `${PROTEIN_G_PER_KG['Cut / Recomp']} / ${PROTEIN_G_PER_KG.Maingain}`,
      'Bodyweight counted for protein up to BMI': PROTEIN_BMI_CAP,
      'Fat (share of calories)': FAT_SHARE_OF_KCAL,
      'Least fat (g per kg)': FAT_MIN_G_PER_KG,
      'Lowest target (kcal)': LOWEST_DAILY_KCAL,
    },
    code: ['src/engine/energyTargets.ts#workOutTarget', 'src/engine/energyTargets.ts#restingKcal', 'src/engine/energyTargets.ts#proteinTargetG'],
    evidence: 'established',
    sources: [
      'ten Haaf and Weijs (2014): resting calories in recreational athletes aged 18–35; the weight-based equation was within 10% for 83% of men and 76% of women, general equations for under half',
      'FAO/WHO/UNU (2004): activity levels, 1.40–1.69 sedentary or light and 1.70–1.99 active',
      'Tudor-Locke and Bassett (2004): under 7,500 steps a day is low activity, 7,500–12,499 somewhat active to active, 12,500 or more highly active',
      '2024 Adult Compendium of Physical Activities: lifting at 3.5–6 METs',
      'Murphy and Koehler (2022): a deficit near 500 kcal a day stops gains in lean mass; larger ones should be avoided to keep it',
      'Helms et al. (2014): losing 0.5–1% a week, with fat at 15–30% of calories',
      'Iraki et al. (2019): 10–20% over maintenance for a gain of 0.25–0.5% a week (less when advanced), protein 1.6–2.2 g/kg and fat 0.5–1.5 g/kg',
      'Morton et al. (2018): gains level off at 1.6 g/kg of protein (95% CI 1.0–2.2)',
      'Energy per kg, the workout figure and the BMI cap for protein are common working values, not measured for the athlete',
    ],
    poliquin: { relation: 'not_in_book', note: '' },
    review: unreviewed,
  },
  {
    id: 'goal-expectations-body',
    area: 'Body composition',
    rule: 'What is realistic for the goal over the plan\'s own length (any length, so imported plans fit; 6 weeks off a plan) follows from the weekly pace: bodyweight change = pace × weeks × the 7-day average. Losing fat: about 0.5–1 cm off the waist per kg lost, and 75–100% of the loss is fat, which gives body-fat points from a smart-scale reading. Building muscle: at most half of a lean gain is muscle. Progress is judged against the expected change pro-rated to the weeks done, from week 2, with the ±0.5 kg weight band either side for water and food: on track, ahead (faster than expected) or behind.',
    values: {
      'Waist per kg lost (cm)': `${WAIST_CM_PER_KG_LOST.min} to ${WAIST_CM_PER_KG_LOST.max}`,
      'Share of loss that is fat': `${FAT_SHARE_OF_LOSS.min} to ${FAT_SHARE_OF_LOSS.max}`,
      'Most of a lean gain that is muscle': LEAN_GAIN_MUSCLE_SHARE_MAX,
      'Span off a plan (weeks)': EXPECTATION_DEFAULT_WEEKS,
      'Weight judged from (weeks in)': EXPECTATION_MIN_WEEKS_IN,
    },
    code: ['src/services/athleteGoals.ts#goalExpectations', 'src/services/athleteGoals.ts#checkGoalExpectation', 'src/services/coachAnswers.ts#answerGoalExpectation'],
    evidence: 'product_estimate',
    sources: [
      'Garthe et al. (2011); Iraki et al. (2019): the paces the ranges come from',
      'Ross et al. (2020): waist circumference tracks visceral and total fat',
      'Waist per kg and fat share of loss are Treise estimates',
    ],
    poliquin: { relation: 'not_in_book', note: '' },
    review: { status: 'unreviewed', notes: 'Needs review (H1-07): waist per kg lost and fat share of loss.' },
  },
  {
    id: 'goal-expectations-strength',
    area: 'Weights and progression',
    rule: 'Main lifts\' estimated max can be expected to rise each week by training age: new lifters 1–2%, intermediate 0.5–1%, experienced 0.2–0.5%. Losing fat aims to hold the lifts (0 up to the lowest rate). A lifter who said they were new counts as intermediate once their logged or imported history spans 26 weeks. The average change in the plan\'s main lifts since the plan began is compared with the expected change pro-rated to the weeks done, within 1 percentage point either way; before the plan\'s heavier phase, lifts below the range are not called behind (fatigue is meant to hide strength while sets climb).',
    values: {
      ...Object.fromEntries(Object.entries(STRENGTH_GAIN_PCT_PER_WEEK).map(([level, r]) => [`${level} (% a week)`, `${r.min} to ${r.max}`])),
      'New lifter until (weeks of history)': NEW_LIFTER_WEEKS,
      'On-track slack (percentage points)': STRENGTH_EXPECTATION_SLACK_PCT,
    },
    code: ['src/services/athleteGoals.ts#STRENGTH_GAIN_PCT_PER_WEEK', 'src/services/athleteGoals.ts#effectiveExperience'],
    evidence: 'product_estimate',
    sources: [
      'Rhea et al. (2003), dose-response meta-analysis: untrained lifters gain strength fastest',
      'Kraemer & Ratamess (2004): the rate of strength gain falls with training age',
      'Weekly rates are Treise estimates',
    ],
    poliquin: { relation: 'not_in_book', note: '' },
    review: { status: 'unreviewed', notes: 'Needs review (H1-07): weekly strength rates by training age.' },
  },
  // ---------------------------------------------------------------------------
  {
    id: 'periodisation-block',
    area: 'Periodisation',
    rule: 'Every 6-week block runs accumulation (weeks 1–4: sets and effort rise), intensification (week 5: same sets, heavier loads for about 2 fewer reps) and realisation (week 6: a deload, about half the sets at the same weights, easy effort). The starter plan and standard split sessions both read the same table. Athletes see the industry phase names, each with a one-line description.',
    values: Object.fromEntries(
      BLOCK_WEEKS.map((w) => [
        `Week ${w.week} (${w.phase})`,
        `${blockSetCount(STARTER_BASE_SETS, w.week)}–${blockSetCount(STARTER_BASE_SETS, w.week, { smallMuscle: true })} sets for a 3-set exercise; last set ${blockRir(w.week).finalRir} RIR; ${w.repShift ? `reps −${w.repShift}` : 'base reps'}; load ${w.load}`,
      ])
    ),
    code: ['src/engine/periodization.ts#BLOCK_WEEKS', 'src/engine/periodization.ts#blockSetCount', 'src/services/workoutGenerator.ts#generateSmartWorkoutSession', 'src/engine/starterPlan.ts#buildStarterTemplates'],
    evidence: 'framework',
    sources: [
      'Schoenfeld, Ogborn & Krieger (2017); Pelland et al. (2026): weekly volume dose-response',
      'Refalo et al. (2023); Robinson et al. (2024): proximity to failure',
      'Moesgaard et al. (2022); Grgic et al. (2017): periodisation and hypertrophy',
      'Issurin (2010): block periodisation (accumulation, transmutation, realisation)',
    ],
    poliquin: { relation: 'aligned', note: 'Poliquin alternated accumulation and intensification. Treise keeps the same order but in one 6-week block with a realisation week, and progresses volume within accumulation.' },
    review: unreviewed,
  },
  {
    id: 'periodisation-calibration',
    area: 'Periodisation',
    rule: 'An athlete with no lifting data spends week 1 of a block-based plan calibrating: each exercise starts from a suggested weight, the athlete adds or removes weight set by set until a set ends with about 3 reps in reserve, and from then on every weight is converted from the last set they logged (Epley, to the new target reps and reps in reserve, rounded to real plates, within the usual jump cap). Anyone with earlier training data skips calibration, including data imported in onboarding or later (workout history from Hevy, Strong, FitNotes or TrainHeroic, a lift-maxes sheet, or a program spreadsheet with logged sets); week 1 then starts from those numbers.',
    values: { 'Calibration week': 1, 'Target reps in reserve': 3, 'Weight source from week 2': 'last logged calibration set' },
    code: ['src/engine/periodization.ts#isCalibrationWeek', 'src/services/sessionPreparation.ts#markCalibration', 'src/engine/loadPersonalization.ts#calibratedWeightKg', 'src/services/competitorCsvImport.ts#mergeImportedWorkouts'],
    evidence: 'framework',
    sources: [
      'Zourdos et al. (2016): reps-in-reserve ratings are less accurate in novices and close to failure, so calibration aims for about 3 in reserve',
      'Helms et al. (2018): load set from reps in reserve matches or beats percentage-based loading',
      'Treise choice: last logged set as the calibrated anchor',
    ],
    poliquin: { relation: 'not_in_book', note: '' },
    review: unreviewed,
  },
  {
    id: 'periodisation-return-after-gap',
    area: 'Periodisation',
    rule: 'A missed workout is never dropped or made up: the plan is a queue, so the next workout waits, and its sets count toward its plan week whenever it is done. After a gap of two weeks or more since the last workout, the first workout back keeps last time\'s weights (nothing goes up) with one working set fewer per exercise, never below one; the plan builds on from what the athlete logs. No streak or goal message mentions the gap.',
    values: { 'Gap before a gentle restart (days)': RETURN_AFTER_GAP_DAYS, 'Working sets on the first workout back': 'one fewer per exercise (at least 1)', 'Load on the first workout back': 'last time\'s' },
    code: ['src/engine/periodization.ts#markFirstWorkoutBack', 'src/engine/periodization.ts#daysSinceLastWorkout', 'src/engine/loadPersonalization.ts#explainExerciseLoad'],
    evidence: 'framework',
    sources: [
      'Bosquet et al. (2013): strength is largely kept for about 3 weeks without training',
      'Lally et al. (2010): a single missed session does not break habit formation',
      'Treise choice: one set fewer and no load increase on the first workout back',
    ],
    poliquin: { relation: 'not_in_book', note: '' },
    review: unreviewed,
  },
  {
    id: 'plan-goal-verdict',
    area: 'Periodisation',
    rule: 'The Program page judges the plan on the chosen goal\'s own signs (strength, weight pace, size). A strength sign that is not showing yet does not count against the plan before its heavier phase: fatigue builds while sets climb, so lifts are expected to stay flat or dip. Main lifts (the first exercise of each workout) moving less than the steady band since the plan began count as unchanged. Plateau swaps are judged only in the heavier phase and only rotate isolation exercises; compound lifts progress through the block.',
    values: {
      'Strength expected from': STRENGTH_SHOWS_IN,
      'Plateaus judged in': PLATEAU_JUDGED_IN.join(', '),
      'Main lift steady band (kg)': PLAN_LIFT_STEADY_KG,
    },
    code: ['src/services/athleteGoals.ts#buildPlanGoalStory', 'src/engine/muscleBuildingProgram.ts#buildPlanRoadmap', 'src/services/coachInterventions.ts#detectCoachInterventions'],
    evidence: 'framework',
    sources: [
      'Bell et al. (2023), deloading Delphi consensus: fatigue masks performance during high-volume phases',
      'Thresholds are Treise estimates',
    ],
    poliquin: { relation: 'not_in_book', note: '' },
    review: unreviewed,
  },
  {
    id: 'periodisation-responsive',
    area: 'Periodisation',
    rule: 'The 6-week calendar is the default, and three suggestions can change it (the athlete accepts or dismisses each, with one-tap undo). Start realisation early in weeks 3–5 when main lifts are falling and recovery has been low for several days, or when three or more main lifts are falling. Repeat accumulation week 4 once per run when every main lift is still rising and recovery is not low. Let a new lifter skip realisation when every main lift is still rising and recovery is not low. A lift is falling when its latest estimated max is under 97% of its best in the block, or below each of the two sessions before it.',
    values: {
      'Falling lifts (alone)': EARLY_REALISATION_FALLING_LIFTS_ALONE,
      'Falling lifts (with low recovery)': EARLY_REALISATION_FALLING_LIFTS_WITH_LOW_RECOVERY,
      'Falling threshold': `${FALLING_E1RM_FRACTION * 100}% of best`,
      'Main lifts needed for a trend': MIN_TRACKED_MAIN_LIFTS,
      'Low recovery (sustained)': `${MULTI_DAY_SUPPRESSION_MIN_DAYS} of ${MULTI_DAY_SUPPRESSION_WINDOW} days`,
      'Accumulation extensions per run': 1,
    },
    code: ['src/engine/periodization.ts#assessBlockTiming', 'src/engine/periodization.ts#liftTrend', 'src/services/coachInterventions.ts#blockTimingSuggestion', 'src/services/coachTools.ts#planPositionPatch'],
    evidence: 'framework',
    sources: [
      'Bell et al. (2023), deloading Delphi consensus: deload when performance and readiness decline',
      'Coleman et al. (2024): a scheduled deload did not add hypertrophy',
      'Thresholds are Treise estimates',
    ],
    poliquin: { relation: 'not_in_book', note: '' },
    review: unreviewed,
  },
  {
    id: 'periodisation-goals',
    area: 'Periodisation',
    rule: 'Goals adjust the block: building muscle adds one set to isolation and small-muscle exercises in weeks 4–5; losing fat and staying lean add none; staying lean never goes closer than 2 reps from failure. The heavier week never takes a rep range below 5 at the bottom.',
    values: {
      ...Object.fromEntries(Object.entries(GOAL_BLOCK_RULES).map(([g, r]) => [g, `+${r.smallMuscleBonusSets} small-muscle set; closest ${r.minFinalRir} RIR`])),
      'Lowest shifted bottom rep': MIN_SHIFTED_BOTTOM_REPS,
    },
    code: ['src/engine/periodization.ts#GOAL_BLOCK_RULES', 'src/engine/periodization.ts#blockRepRange'],
    evidence: 'framework',
    sources: ['Helms et al. (2014); Murphy & Koehler (2022): training while losing fat', 'Robinson et al. (2024): growth rises as sets end closer to failure, so effort stays high when sets drop'],
    poliquin: { relation: 'not_in_book', note: '' },
    review: unreviewed,
  },
  {
    id: 'periodisation-realisation',
    area: 'Periodisation',
    rule: `${BLOCK_PHASE_LABEL.realisation} (a deload) cuts sets, not load: each exercise keeps the heaviest weight from its last normal session, reps go to the bottom of the range, and sets leave 3–4 reps in reserve. Realisation sessions are never used as the starting point for the next weights, so the next block builds on week 5.`,
    values: { 'Sets': 'about half', 'Load': 'same as last week', 'Reps in reserve': '3–4' },
    code: ['src/engine/loadPersonalization.ts#lighterWeekWeightKg', 'src/engine/progression.ts#findLastCompletedExerciseSession'],
    evidence: 'framework',
    sources: ['Bell et al. (2023), deloading Delphi consensus', 'Pritchard et al. (2015), tapering', 'Coleman et al. (2024), a 1-week deload did not reduce hypertrophy'],
    poliquin: { relation: 'not_in_book', note: '' },
    review: unreviewed,
  },
  {
    id: 'plans-structure',
    area: 'Plans',
    rule: 'Plans are 6-week blocks of 4 sessions a week, following the training block (see Periodisation). Missed sessions wait; active days (20+ minutes) count towards the week but never towards lifting numbers. Rest gaps of up to 4 days keep a streak.',
    values: { 'Sessions per week': STARTER_SESSIONS_PER_WEEK, 'Weeks': STARTER_WEEKS, 'Max rest gap for streak (days)': STREAK_MAX_REST_DAYS },
    code: ['src/engine/starterPlan.ts#buildStarterPlan', 'src/engine/trainingPlans.ts#resolveActivePlan'],
    evidence: 'framework',
    sources: ['Kaushal & Rhodes (2015), exercise habit formation', 'Periodised volume progression (Renaissance Periodization)'],
    poliquin: { relation: 'updated_since', note: 'Poliquin changed programs every ~6 workouts; Treise keeps exercises stable within a 6-week block, which suits tracking progress.' },
    review: unreviewed,
  },
  {
    id: 'plans-rep-ranges',
    area: 'Plans',
    rule: 'Rep ranges are set by an exercise\'s role in a plan: the main lift of the day, other compounds, isolation, and small-muscle work. A plan\'s range always wins over the exercise library\'s default; the library default is used only outside a plan (standard split sessions, swaps). Losing fat uses heavier ranges on the big lifts.',
    values: Object.fromEntries(Object.entries(STARTER_REP_RANGES['Lean Bulk']).map(([role, reps]) => [`${role} (build muscle)`, reps])),
    code: ['src/engine/starterPlan.ts#STARTER_REP_RANGES', 'src/engine/muscleBuildingProgram.ts#generatePlanWorkout'],
    evidence: 'established',
    sources: ['Schoenfeld et al. (2017), similar growth across loads near failure', 'Lasevicius et al. (2018)', 'Moderate ranges for practicality and lower fatigue on big lifts'],
    poliquin: { relation: 'updated_since', note: 'Poliquin tied rep counts to fibre types and adaptations; Treise chooses ranges for practicality and progression, not fibre type.' },
    review: unreviewed,
  },
  {
    id: 'plans-muscle-plan',
    area: 'Plans',
    rule: 'The 6-week muscle plan is kept as written. Its phases are tagged as accumulation (paired high-volume work), intensification (fewer sets past failure) and accumulation again (density work); it has no lighter week. It gives hamstrings, calves and rear shoulders little or no direct work, and weekly-volume screens say so instead of flagging them.',
    values: {},
    code: ['src/engine/muscleBuildingProgram.ts#PROGRAM_PHASES', 'src/engine/muscleBuildingProgram.ts#MUSCLE_BUILDING_PLAN'],
    evidence: 'framework',
    sources: ['Program as published by its author'],
    poliquin: { relation: 'aligned', note: 'Follows Poliquin-style alternation of accumulation and intensification, with a density phase.' },
    review: unreviewed,
  },
  {
    id: 'plans-rest',
    area: 'Plans',
    rule: 'Rest between sets depends on the exercise\'s role: longest for the main lift of the day (longer again in the heavy week), shorter for isolation and small-muscle work. Full-body days group lifts for different muscles as supersets: one set of each, then rest.',
    values: { ...Object.fromEntries(Object.entries(STARTER_REST_SECONDS).map(([role, sec]) => [role, `${sec} s`])), 'main, heavy week': `${STARTER_HEAVY_WEEK_MAIN_REST_SECONDS} s` },
    code: ['src/engine/starterPlan.ts#STARTER_REST_SECONDS', 'src/engine/starterPlan.ts#STARTER_HEAVY_WEEK_MAIN_REST_SECONDS', 'src/engine/starterPlan.ts#FULL_BODY_GROUPS'],
    evidence: 'established',
    sources: ['Schoenfeld et al. (2016), 3 min vs 1 min rest in trained men', 'Singer et al. (2024), Bayesian meta-analysis of rest intervals and hypertrophy'],
    poliquin: { relation: 'updated_since', note: 'Poliquin paired hypertrophy work with short rests (often 60–90 s, e.g. German Volume Training). Later research favours about 2 minutes or more on compound lifts, which Treise uses; short rests remain fine for isolation work.' },
    review: unreviewed,
  },
  {
    id: 'plans-length',
    area: 'Plans',
    rule: 'Every full week\'s workout in the built-in plans takes 45 to 60 minutes: warm-up, each set\'s reps at their tempo, planned rest, and setting up each exercise. The first week and the realisation week have fewer sets, so they are shorter. With less time, smaller lifts lose sets first, then main lifts (down to two sets), then smaller lifts are left out.',
    values: {
      'full week': `${SESSION_LENGTH.minMinutes}–${SESSION_LENGTH.maxMinutes} min`,
      'warm-up': `${SESSION_LENGTH.warmupMinutes} min`,
      'one rep without a tempo': `${SESSION_LENGTH.secondsPerRep} s`,
      'next exercise set-up': `${SESSION_LENGTH.changeoverSeconds} s`,
      'rest when none is planned': `${SESSION_LENGTH.defaultRestSeconds.primary} s main, ${SESSION_LENGTH.defaultRestSeconds.secondary} s smaller`,
      'short on time, no minutes given': `${SESSION_LENGTH.shortMinutes} min`,
    },
    code: ['src/engine/sessionLength.ts#SESSION_LENGTH', 'src/engine/sessionLength.ts#trimSessionToMinutes'],
    evidence: 'framework',
    sources: ['Iversen et al. (2021), time-efficient strength training, Sports Medicine'],
    poliquin: { relation: 'aligned', note: 'Poliquin kept workouts to about an hour and used paired exercises to save time.' },
    review: unreviewed,
  },
  {
    id: 'execution-tempo',
    area: 'Plans',
    rule: 'Exercises can carry a 4-digit tempo: seconds lowering, pause at the bottom, lifting (X = as fast as possible), pause at the top, e.g. 3110. The exercise details show the code as a figure under a metronome icon ("3110"), read aloud in words. Tempo is a technique and control cue; it is not used to calculate load or progress.',
    values: {},
    code: ['src/services/exerciseDetails.ts#tempoAsFigure'],
    evidence: 'framework',
    sources: ['Schoenfeld, Ogborn & Krieger (2015), rep duration 0.5–8 s gives similar hypertrophy', 'Wilk, Zajac & Tufano (2021), tempo review'],
    poliquin: { relation: 'from_poliquin', note: 'The tempo notation is Poliquin\'s. Treise keeps it as a control cue but does not tie rep speed or time under tension to specific adaptations, which later research does not support.' },
    review: unreviewed,
  },
  {
    id: 'exercise-order',
    area: 'Plans',
    rule: 'Every workout runs its primary lifts (compound movements: squats, presses, deadlifts, rows, pull-ups, lunges) before any secondary lift (isolation work such as curls, extensions, raises and flyes, plus core, carries and conditioning). Plans, generated sessions, added and swapped exercises, moves and coach suggestions all keep that order; a secondary lift can be moved only among the secondary lifts. The screens show only the order; the coach explains it.',
    values: {},
    code: ['src/engine/exerciseOrder.ts#orderPrimaryLiftsFirst', 'src/engine/exerciseOrder.ts#allowedMoveIndex'],
    evidence: 'established',
    sources: ['Simão et al. (2012), exercise order in resistance training, Sports Medicine', 'Nunes et al. (2021), exercise order meta-analysis: strength gains favour lifts done first; hypertrophy similar either way'],
    poliquin: { relation: 'updated_since', note: 'Poliquin used pre-exhaustion at times (a small lift before a big one for the same muscle). Treise does not: the evidence does not show extra growth from it, and it costs load on the main lift.' },
    review: unreviewed,
  },
  // ---------------------------------------------------------------------------
  {
    id: 'load-joint-points',
    area: 'Training-load metrics',
    rule: 'Weekly joint load: each hard set adds points to the joints it involves (4.2 for a compound set, 2.4 for an isolation set, ×1.25 for sets to failure), shown out of 100 with "moderate" at 45 and "high" at 72. Training-load information only, never medical advice.',
    values: {
      'Compound set points': JOINT_LOAD_POINTS.compoundSet,
      'Isolation set points': JOINT_LOAD_POINTS.isolationSet,
      'Failure set weight': JOINT_LOAD_POINTS.failureSetWeight,
      'Moderate / high': `${JOINT_LOAD_THRESHOLDS.moderate} / ${JOINT_LOAD_THRESHOLDS.high}`,
    },
    code: ['src/engine/knowledgeGraph.ts#JOINT_LOAD_POINTS', 'src/engine/knowledgeGraph.ts#calculateWeightedJointSets'],
    evidence: 'product_estimate',
    sources: ['Treise estimate; joint links per exercise are inferred from names, not reviewed'],
    poliquin: { relation: 'not_in_book', note: '' },
    review: unreviewed,
  },
  {
    id: 'load-spinal-and-stretch',
    area: 'Training-load metrics',
    rule: 'Each exercise has a spinal-load index (0–1, e.g. back squat 0.85, leg press 0.35), a stimulus-to-fatigue score, and a resistance profile (loaded at long, mid or short muscle length). They inform swaps and the "full-stretch" share of weekly sets.',
    values: {},
    code: ['src/engine/knowledgeGraph.ts#getExerciseBiomechanicalMeta'],
    evidence: 'product_estimate',
    sources: ['Maeo et al. (2021, 2023); Pedrosa et al. (2022); Kassiano et al. (2023) on long-length training', 'Index values are Treise estimates'],
    poliquin: { relation: 'not_in_book', note: '' },
    review: unreviewed,
  },
  // ---------------------------------------------------------------------------
  {
    id: 'safety-medical-boundary',
    area: 'Safety boundary',
    rule: 'Treise is never a medical practitioner: it never diagnoses, prescribes treatment, rehab or medication, says training with pain or a condition is safe, or picks exercises for an injury. Any pain, injury or condition message gets a fixed reply recommending a doctor or physiotherapist. Signs of an eating disorder, going without food or eating very little get a fixed reply recommending a doctor or dietitian, and no food or weight figures follow in that conversation or once saved to memory; the same holds for a condition, pregnancy, breastfeeding or medicine that changes what to eat, and for losing weight under 18.',
    values: { 'Daily calories that trigger a referral (not a recommended minimum)': LOW_INTAKE_KCAL },
    code: ['src/engine/contentStrategy.ts#MEDICAL_BOUNDARY', 'src/engine/safetySignals.ts#classifySafetySignal', 'src/services/factChecks.ts#clinicalAdviceIn'],
    evidence: 'established',
    sources: ['Scope of practice for fitness professionals (e.g. ACSM, NSCA guidance)'],
    poliquin: { relation: 'not_in_book', note: 'Treise does not adopt the book\'s injury, supplement or hormonal advice.' },
    review: unreviewed,
  },
];
