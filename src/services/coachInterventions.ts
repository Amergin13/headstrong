import { DAY_MS } from '../utils/date';
import { isPrimaryLift } from '../engine/exerciseOrder';
import { ActivityLog } from '../engine/activeDays';
import { BlockPhase, BlockTimingKind, assessBlockTiming, liftTrend, LiftTrend } from '../engine/periodization';
import { calculateDailyReadiness, currentRecoveryLog } from '../engine/readiness';
import { bestSessionE1rmKg } from '../engine/e1rm';
import { AthleteKnowledgeGraph, knowledgeGraphFor } from '../engine/knowledgeGraph';
import { buildPlanOverview, describePlanWeek, isActiveSlot, planMainLiftIds, TrainingPlan } from '../engine/muscleBuildingProgram';
import { previewProgramOverrides } from '../engine/programOverrides';
import { standardsAge } from '../engine/strengthStandards';
import { isPlanProgram, resolveActivePlan } from '../engine/trainingPlans';
import {
  BiometricLog,
  DismissedCoachIntervention,
  ExerciseDefinition,
  ProgramExerciseOverride,
  ReadinessState,
  StrengthPillar,
  UserProfile,
  WorkoutSession,
  Gender,
} from '../engine/types';
import { plainMuscleName } from '../engine/recovery';
import { deriveContraindicationEdges, detectStalledExerciseIds } from './coachContextEnvelope';
import { MOVEMENT_NAME, buildMovementStandards } from './movementStandards';
import { MUSCLE_TO_VOLUME_KEY, muscleVolumeScale } from '../engine/hypertrophyVolume';
import { pickSafeReplacement } from './swapRecommendations';
import { canPerformExerciseInLocation } from '../engine/progression';
import { formatSentenceCase } from '../utils/typography';

/** An exercise as people say it at the start of a line ("Back squat", "Romanian deadlift"). */
const Lift = (name: string) => formatSentenceCase(name.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/^Barbell\s+/i, '').trim());
/** The same mid-sentence ("back squat"); proper nouns ("Romanian") and acronyms keep their capitals. */
const lift = (name: string) => {
  const plain = Lift(name);
  return /^(?:[A-Z]{2,}|Romanian|Bulgarian|Russian)\b/.test(plain) ? plain : `${plain.charAt(0).toLowerCase()}${plain.slice(1)}`;
};
/** The most extra sets a weekly hard-set suggestion adds to one exercise in each workout (H1-19). */
export const VOLUME_GAP_MAX_SET_DELTA = 2;
// A set change applies wherever the exercise is in the program: in both workouts, or in the one that has it.
const oneMoreSet = (name: string) => `One more set of ${lift(name)} each time you do it`;

/**
 * A suggestion's two lines (ds-suggestion). Line 1 is the change as an instruction, in a few words ("Start with
 * Romanian deadlift"). Line 2 is why, in one short sentence ("Train it first to balance your strength profile."),
 * and names any further change the suggestion makes, so Apply never does something the card didn't say.
 */
export const SUGGESTION_HEADLINE_MAX_CHARS = 64;
export const SUGGESTION_REASON_MAX_CHARS = 80;
export const changeHeadline = (c: ProposedProgramChange): string => {
  const target = lift(c.targetExerciseName ?? '');
  const replacement = lift(c.replacementExerciseName ?? '');
  switch (c.kind) {
    case 'prioritize_first':
      return `Start with ${target}`;
    case 'adjust_sets':
      return `Add a set of ${target}`;
    case 'swap_exercise':
      return `Swap ${target} for ${replacement}`;
    case 'add_exercise':
      return c.workoutFilter === 'upper_or_full' ? `Add ${replacement} to upper-body workouts` : `Add ${replacement}`;
    default:
      return c.humanSummary;
  }
};
/** Line 2 for a change made toward a goal ("balance your strength profile"): how the change helps, then the goal,
 * naming any further change the suggestion also makes. */
export const changeReason = (changes: ProposedProgramChange[], goal: string): string => {
  const [first, ...rest] = changes;
  const extras = rest
    .map((c) =>
      c.kind === 'adjust_sets' && c.targetExerciseId === first.targetExerciseId
        ? ', with one more set'
        : c.kind === 'adjust_sets'
          ? `, plus a set of ${lift(c.targetExerciseName ?? '')}`
          : c.kind === 'add_exercise'
            ? `, plus ${lift(c.replacementExerciseName ?? '')} on upper-body days`
            : ''
    )
    .join('');
  if (first.kind === 'prioritize_first') return `Train it first${extras}${extras ? ',' : ''} to ${goal}.`;
  const how =
    first.kind === 'adjust_sets'
      ? 'An extra set each time you do it'
      : first.kind === 'swap_exercise'
        ? 'Working one side at a time'
        : `${first.sets ?? 3} sets each`;
  return `${how}${extras}${extras ? ',' : ''} ${first.kind === 'add_exercise' ? 'help' : 'helps'} ${goal}.`;
};
const suggestionLines = (changes: ProposedProgramChange[], reason: string) => ({
  headline: changes.length > 0 ? changeHeadline(changes[0]) : '',
  reason,
});


/**
 * Block weeks where a flat lift counts as a plateau. In calibration and accumulation fatigue builds
 * as sets climb, so strength is expected to hold flat; the deload is light on purpose.
 */
export const PLATEAU_JUDGED_IN: BlockPhase[] = ['intensification'];

export type CoachInterventionKind =
  | 'contraindication_conflict'
  | 'pull_push_imbalance'
  | 'unilateral_asymmetry'
  | 'strength_level_gap'
  | 'exercise_plateau'
  | 'volume_gap'
  | 'block_timing';

export interface ProposedProgramChange {
  kind: ProgramExerciseOverride['kind'];
  targetExerciseId?: string;
  targetExerciseName?: string;
  replacementExerciseId?: string;
  replacementExerciseName?: string;
  replacementPillar?: ExerciseDefinition['pillar'];
  replacementEquipment?: ExerciseDefinition['equipment'];
  replacementRepRange?: [number, number];
  replacementIsTimed?: boolean;
  replacementDurationSeconds?: number;
  sets?: number;
  setDelta?: number;
  workoutFilter?: string;
  reason?: string;
  humanSummary: string;
}

export interface CoachIntervention {
  id: string;
  kind: CoachInterventionKind;
  priority: 'high' | 'medium';
  surface: 'balance' | 'exercise' | 'program' | 'workout';
  badgeLabel: string;
  title: string;
  /** Line 1 of the suggestion card: the change as an instruction, in a few words (ds-suggestion). */
  headline: string;
  /** Line 2: why, in one short sentence. The full reasoning stays in rationale, for the coach. */
  reason: string;
  rationale: string;
  /** A weekly hard-set gap: sets short of the muscle's floor (ranks gaps, biggest first). */
  volumeGapSets?: number;
  ctaLabel: string;
  coachPrompt: string;
  exerciseId?: string;
  pillar?: StrengthPillar;
  remainingAffectedCount: number;
  totalAffectedCount: number;
  affectedTitles: string[];
  proposedChanges: ProposedProgramChange[];
  /** The athlete's sex, so the card's study shows someone like them (Suggestion's illustration). */
  athleteSex?: Gender;
  /** A change to the block's timing (periodization.ts assessBlockTiming): move the plan to a week. */
  blockMove?: { kind: BlockTimingKind; targetWeek: number; targetWorkoutNumber: number };
}

export interface DetectCoachInterventionsInput {
  profile: UserProfile;
  activeWorkout?: WorkoutSession;
  workouts: WorkoutSession[];
  biometrics: BiometricLog[];
  exerciseCatalog: ExerciseDefinition[];
  bodyweightEmaKg: number;
  readinessState: ReadinessState;
  weeklyVolume?: Record<string, number>;
  activities?: ActivityLog[];
  knowledgeGraph?: AthleteKnowledgeGraph;
  trainingPlan?: TrainingPlan;
  /** When true, includes suggestions the athlete previously dismissed (default: false). */
  includeDismissed?: boolean;
}

/** True when a deterministic intervention id was dismissed for this plan (or globally). */
export function isInterventionDismissed(
  dismissed: DismissedCoachIntervention[] | undefined,
  interventionId: string,
  planId: string
): boolean {
  if (!dismissed || dismissed.length === 0) return false;
  return dismissed.some((d) => d.id === interventionId && (!d.planId || d.planId === planId));
}

/**
 * Converts a suggested CoachIntervention into concrete persistent ProgramExerciseOverride objects
 * ready to save on UserProfile and apply across the active plan and queued workout.
 */
export function buildOverridesForIntervention(
  intervention: CoachIntervention,
  planId: TrainingPlan['id'],
  now: Date = new Date()
): ProgramExerciseOverride[] {
  const stamp = now.toISOString();
  const baseId = `ov-accept-${intervention.id}-${now.getTime()}`;
  return intervention.proposedChanges.map((c, idx) => ({
    id: `${baseId}-${idx}`,
    planId,
    kind: c.kind,
    targetExerciseId: c.targetExerciseId,
    targetExerciseName: c.targetExerciseName,
    replacementExerciseId: c.replacementExerciseId,
    replacementExerciseName: c.replacementExerciseName,
    replacementPillar: c.replacementPillar,
    replacementEquipment: c.replacementEquipment,
    replacementRepRange: c.replacementRepRange,
    replacementIsTimed: c.replacementIsTimed,
    replacementDurationSeconds: c.replacementDurationSeconds,
    sets: c.sets,
    setDelta: c.setDelta,
    workoutFilter: c.workoutFilter,
    reason: c.reason,
    createdAt: stamp,
  }));
}

/** Returns a profile patch that persists dismissing a suggestion for the active plan across all surfaces. */
export function dismissCoachIntervention(
  profile: Pick<UserProfile, 'dismissedInterventions'>,
  interventionId: string,
  planId: string,
  now: Date = new Date()
): Pick<UserProfile, 'dismissedInterventions'> {
  const existing = profile.dismissedInterventions ?? [];
  if (isInterventionDismissed(existing, interventionId, planId)) {
    return { dismissedInterventions: existing };
  }
  return {
    dismissedInterventions: [
      ...existing,
      {
        id: interventionId,
        planId,
        dismissedAt: now.toISOString(),
      },
    ],
  };
}

/** Removes a single accepted program override cleanly. */
export function removeProgramOverride(
  profile: Pick<UserProfile, 'programOverrides'>,
  overrideId: string
): Pick<UserProfile, 'programOverrides'> {
  const next = (profile.programOverrides ?? []).filter((ov) => ov.id !== overrideId);
  return {
    programOverrides: next.length > 0 ? next : undefined,
  };
}

/** Clears all accepted program overrides for the given plan while preserving overrides on other plans. */
export function clearPlanProgramOverrides(
  profile: Pick<UserProfile, 'programOverrides'>,
  planId: string
): Pick<UserProfile, 'programOverrides'> {
  const next = (profile.programOverrides ?? []).filter((ov) => ov.planId && ov.planId !== planId);
  return {
    programOverrides: next.length > 0 ? next : undefined,
  };
}

const BILATERAL_TO_UNILATERAL_FALLBACKS: Record<string, string[]> = {
  'ex-bench-press': ['ex-flat-db-press', 'ex-db-bench-press'],
  'ex-guillotine-press': ['ex-db-bench-press', 'ex-flat-db-press'],
  'ex-barbell-row': ['ex-single-arm-db-row', 'ex-chest-supported-db-row'],
  'ex-reverse-bb-row': ['ex-single-arm-db-row', 'ex-chest-supported-db-row'],
  'ex-barbell-squat': ['ex-bulgarian-split-squat', 'ex-db-step-up'],
  'ex-leg-press': ['ex-bulgarian-split-squat', 'ex-db-step-up'],
  'ex-rdl': ['ex-single-leg-db-rdl', 'ex-db-rdl'],
  'ex-deadlift': ['ex-single-leg-db-rdl', 'ex-db-rdl'],
  'ex-ohp': ['ex-arnold-press', 'ex-db-shoulder-press'],
};

function fitsEnvironment(def: ExerciseDefinition, profile: UserProfile): boolean {
  return canPerformExerciseInLocation(def, profile.activeLocation ?? 'gym', profile.homeEquipment ?? []);
}

function toCandidateOverrides(planId: TrainingPlan['id'], changes: ProposedProgramChange[]): ProgramExerciseOverride[] {
  const now = new Date().toISOString();
  return changes.map((c, idx) => ({
    id: `preview-${planId}-${idx}`,
    planId,
    kind: c.kind,
    targetExerciseId: c.targetExerciseId,
    targetExerciseName: c.targetExerciseName,
    replacementExerciseId: c.replacementExerciseId,
    replacementExerciseName: c.replacementExerciseName,
    replacementPillar: c.replacementPillar,
    replacementEquipment: c.replacementEquipment,
    replacementRepRange: c.replacementRepRange,
    replacementIsTimed: c.replacementIsTimed,
    replacementDurationSeconds: c.replacementDurationSeconds,
    sets: c.sets,
    setDelta: c.setDelta,
    workoutFilter: c.workoutFilter,
    reason: c.reason,
    createdAt: now,
  }));
}


/**
 * Computes deterministic, science-grounded human-in-the-loop (HITL) program interventions across
 * OOUX surfaces (Program, Balance, Exercise Detail, Coach Chat). Returns [] when there is no
 * real signal — zero fabricated recommendations or clutter.
 */
export function detectCoachInterventions(input: DetectCoachInterventionsInput): CoachIntervention[] {
  const { profile, workouts, biometrics, exerciseCatalog, bodyweightEmaKg, weeklyVolume = {}, activities = [] } = input;
  const plan = input.trainingPlan ?? resolveActivePlan(profile);
  const kg = knowledgeGraphFor(input.knowledgeGraph, workouts, biometrics, exerciseCatalog, profile, weeklyVolume, activities);

  const hasBw = biometrics.some((b) => (b.bodyweightKg || 0) > 0);
  const planOverrides = (profile.programOverrides ?? []).filter(
    (ov) => !ov.planId || ov.planId === plan.id
  );
  const verticalPullIds = new Set(
    exerciseCatalog.filter((d) => d.pillar === 'Vertical Pull').map((d) => d.id)
  );
  const stdReport = buildMovementStandards({
    workouts,
    biometrics,
    bodyweightKg: bodyweightEmaKg,
    gender: profile.gender,
    age: standardsAge(profile),
  });

  const liftingTemplates = plan.templates.filter((t) => !isActiveSlot(t));
  const planExerciseIds = new Set(liftingTemplates.flatMap((t) => t.exercises.map((e) => e.exerciseId)));
  const contraEdges = deriveContraindicationEdges(profile.athleteMemories ?? [], exerciseCatalog, kg);
  const avoidIds = new Set(contraEdges.filter((e) => e.severity === 'avoid').map((e) => e.to_exercise_id));

  const interventions: CoachIntervention[] = [];

  const registerIfEffective = (item: Omit<CoachIntervention, 'remainingAffectedCount' | 'totalAffectedCount' | 'affectedTitles' | 'athleteSex'>) => {
    if (!input.includeDismissed && isInterventionDismissed(profile.dismissedInterventions, item.id, plan.id)) {
      return;
    }
    const preview = previewProgramOverrides(
      plan,
      toCandidateOverrides(plan.id, item.proposedChanges),
      workouts,
      profile.planCycleStarts
    );
    if (preview.totalAffectedCount === 0) return;
    interventions.push({
      ...item,
      athleteSex: profile.gender,
      remainingAffectedCount: preview.remainingAffectedCount,
      totalAffectedCount: preview.totalAffectedCount,
      affectedTitles: preview.affectedTitles,
    });
  };

  // 1. Saved injury/contraindication memory conflicting with upcoming program exercises
  for (const edge of contraEdges) {
    if (edge.severity !== 'avoid' || !planExerciseIds.has(edge.to_exercise_id)) continue;
    const def = exerciseCatalog.find((d) => d.id === edge.to_exercise_id);
    if (!def) continue;
    const replacement = pickSafeReplacement({
      current: def,
      exerciseCatalog,
      bodyweightEmaKg,
      location: profile.activeLocation ?? 'gym',
      homeEquipment: profile.homeEquipment ?? [],
      workouts,
      athleteMemories: profile.athleteMemories,
      goalPhase: profile.goalPhase,
      avoidExerciseIds: [...avoidIds],
    });
    if (!replacement) continue;
    registerIfEffective({
      // Line 2 never judges the injury: it repeats the athlete's own request and sends them to a professional.
      headline: `Swap ${lift(def.name)} for ${lift(replacement.name)}`,
      reason: "You asked to avoid it. Follow your doctor's or physio's advice.",
      id: `contra-${def.id}`,
      kind: 'contraindication_conflict',
      priority: 'high',
      surface: 'program',
      badgeLabel: 'You asked to avoid',
      title: `Swap ${lift(def.name)} in your program`,
      rationale: `You asked to avoid ${def.name} (${edge.reason}). ${replacement.name} trains the same ${plainMuscleName(def.primaryMuscle)}; I can't say what is safe for an injury, so follow your doctor's or physiotherapist's guidance.`,
      ctaLabel: `Swap ${def.name} in program`,
      coachPrompt: `Swap ${def.name} for ${replacement.name} across my whole program because of ${edge.reason.toLowerCase()}`,
      exerciseId: def.id,
      pillar: def.pillar,
      proposedChanges: [
        {
          kind: 'swap_exercise',
          targetExerciseId: def.id,
          targetExerciseName: def.name,
          replacementExerciseId: replacement.id,
          replacementExerciseName: replacement.name,
          replacementPillar: replacement.pillar,
          replacementEquipment: replacement.equipment,
          replacementRepRange: replacement.defaultRepRange,
          replacementIsTimed: replacement.isTimed,
          replacementDurationSeconds: replacement.defaultDurationSeconds,
          reason: edge.reason,
          humanSummary: `${Lift(def.name)} becomes ${lift(replacement.name)}`,
        },
      ],
    });
  }

  // 2. Poliquin Vertical Pull vs Bench imbalance
  const pullImb = stdReport.imbalances.find((i) => i.kind === 'pull-vs-push');
  const pullBalanceAlreadyAdapted = planOverrides.some(
    (ov) =>
      /pull/i.test(ov.reason || '') ||
      (ov.targetExerciseId &&
        verticalPullIds.has(ov.targetExerciseId) &&
        (ov.kind === 'adjust_sets' || ov.kind === 'prioritize_first')) ||
      (ov.replacementExerciseId &&
        verticalPullIds.has(ov.replacementExerciseId) &&
        ov.kind === 'add_exercise')
  );
  if (hasBw && pullImb && !pullBalanceAlreadyAdapted) {
    const pullPriorityTarget = liftingTemplates
      .flatMap((t) => t.exercises.slice(1))
      .find((e) => e.pillar === 'Vertical Pull' && isPrimaryLift(e));
    const latPulldownDef = exerciseCatalog.find((d) => d.id === 'ex-lat-pulldown');
    const chinupDef = exerciseCatalog.find((d) => d.id === 'ex-chinup');
    const bestPullDef =
      (latPulldownDef && fitsEnvironment(latPulldownDef, profile) && !avoidIds.has(latPulldownDef.id) ? latPulldownDef : undefined) ||
      (chinupDef && fitsEnvironment(chinupDef, profile) && !avoidIds.has(chinupDef.id) ? chinupDef : undefined) ||
      exerciseCatalog.find((d) => d.pillar === 'Vertical Pull' && fitsEnvironment(d, profile) && !avoidIds.has(d.id));

    const changes: ProposedProgramChange[] = [];
    if (pullPriorityTarget) {
      changes.push({
        kind: 'prioritize_first',
        targetExerciseId: pullPriorityTarget.exerciseId,
        targetExerciseName: pullPriorityTarget.name,
        reason: 'Poliquin pulling balance',
        humanSummary: `${Lift(pullPriorityTarget.name)} moves to the start of the workout`,
      });
      changes.push({
        kind: 'adjust_sets',
        targetExerciseId: pullPriorityTarget.exerciseId,
        targetExerciseName: pullPriorityTarget.name,
        setDelta: 1,
        reason: 'Poliquin pulling balance',
        humanSummary: oneMoreSet(pullPriorityTarget.name),
      });
    } else if (bestPullDef) {
      const existingPullInPlan = liftingTemplates
        .flatMap((t) => t.exercises)
        .find((e) => e.pillar === 'Vertical Pull');
      if (existingPullInPlan) {
        changes.push({
          kind: 'adjust_sets',
          targetExerciseId: existingPullInPlan.exerciseId,
          targetExerciseName: existingPullInPlan.name,
          setDelta: 1,
          reason: 'Poliquin pulling balance',
          humanSummary: oneMoreSet(existingPullInPlan.name),
        });
      }
      changes.push({
        kind: 'add_exercise',
        replacementExerciseId: bestPullDef.id,
        replacementExerciseName: bestPullDef.name,
        replacementPillar: bestPullDef.pillar,
        replacementEquipment: bestPullDef.equipment,
        replacementRepRange: bestPullDef.defaultRepRange,
        sets: 3,
        workoutFilter: 'upper_or_full',
        reason: 'Poliquin pulling balance',
        humanSummary: `${Lift(bestPullDef.name)}, 3 sets, added to your upper-body and full-body workouts`,
      });
    }

    if (changes.length > 0) {
      registerIfEffective({
        ...suggestionLines(changes, changeReason(changes, 'even out pulling and pressing')),
        id: 'imbalance-pull-vs-push',
        kind: 'pull_push_imbalance',
        priority: 'high',
        surface: 'balance',
        badgeLabel: 'Balance',
        title: 'Bring your pulling up to your pressing',
        rationale: `${pullImb.message} ${pullImb.advice}`,
        ctaLabel: 'Fix imbalance in program',
        coachPrompt: 'Rebalance my program for my pulling imbalance',
        pillar: 'Vertical Pull',
        proposedChanges: changes,
      });
    }
  }

  // 3. Left/Right unilateral asymmetry (< 90% LSI)
  for (const diff of stdReport.sideDifferences) {
    const loggedDef = exerciseCatalog.find((d) => d.id === diff.exerciseId);
    const targetPillar: StrengthPillar = loggedDef?.pillar ?? 'Horizontal Push';
    const matchingPlanEx = liftingTemplates
      .flatMap((t) => t.exercises)
      .find(
        (e) =>
          e.exerciseId === diff.exerciseId ||
          (e.pillar === targetPillar && Boolean(BILATERAL_TO_UNILATERAL_FALLBACKS[e.exerciseId]))
      );
    const symmetryAlreadyAdapted = planOverrides.some(
      (ov) =>
        /symmetry/i.test(ov.reason || '') &&
        (ov.targetExerciseId === (matchingPlanEx?.exerciseId ?? diff.exerciseId) ||
          ov.replacementExerciseId === (matchingPlanEx?.exerciseId ?? diff.exerciseId) ||
          ov.targetExerciseName === diff.exerciseName)
    );
    if (symmetryAlreadyAdapted) continue;
    const changes: ProposedProgramChange[] = [];
    if (matchingPlanEx && BILATERAL_TO_UNILATERAL_FALLBACKS[matchingPlanEx.exerciseId]) {
      const uniId = BILATERAL_TO_UNILATERAL_FALLBACKS[matchingPlanEx.exerciseId].find((candId) => {
        const candDef = exerciseCatalog.find((d) => d.id === candId);
        return candDef && !avoidIds.has(candDef.id) && fitsEnvironment(candDef, profile);
      });
      const uniDef = uniId ? exerciseCatalog.find((d) => d.id === uniId) : undefined;
      if (uniDef) {
        changes.push({
          kind: 'swap_exercise',
          targetExerciseId: matchingPlanEx.exerciseId,
          targetExerciseName: matchingPlanEx.name,
          replacementExerciseId: uniDef.id,
          replacementExerciseName: uniDef.name,
          replacementPillar: uniDef.pillar,
          replacementEquipment: uniDef.equipment,
          replacementRepRange: uniDef.defaultRepRange,
          reason: `${diff.weakerSide}-side ${diff.symmetryPct}% symmetry`,
          humanSummary: `${Lift(matchingPlanEx.name)} becomes ${lift(uniDef.name)}, so your ${diff.weakerSide} side sets the reps`,
        });
      }
    } else if (matchingPlanEx) {
      changes.push({
        kind: 'prioritize_first',
        targetExerciseId: matchingPlanEx.exerciseId,
        targetExerciseName: matchingPlanEx.name,
        reason: `${diff.weakerSide}-side symmetry (${diff.symmetryPct}%)`,
        humanSummary: `${Lift(matchingPlanEx.name)} moves earlier, so your ${diff.weakerSide} side works while you're fresh`,
      });
    }

    if (changes.length > 0) {
      registerIfEffective({
        ...suggestionLines(changes, changeReason(changes, `bring your ${diff.weakerSide} side up`)),
        id: `symmetry-${diff.exerciseId}`,
        kind: 'unilateral_asymmetry',
        priority: 'medium',
        surface: 'balance',
        badgeLabel: 'Left and right',
        title: `Bring your ${diff.weakerSide} side up`,
        rationale: `On the ${lift(diff.exerciseName)}, your ${diff.weakerSide} side lifts ${diff.symmetryPct}% of what your ${diff.weakerSide === 'left' ? 'right' : 'left'} side does. Working one side at a time, weaker side first, lets it catch up.`,
        ctaLabel: 'Even out sides in program',
        coachPrompt: `Adapt my program to even out my ${diff.weakerSide}-side ${diff.exerciseName} asymmetry`,
        exerciseId: matchingPlanEx?.exerciseId ?? diff.exerciseId,
        pillar: targetPillar,
        proposedChanges: changes,
      });
    }
  }

  // 4. Kilgore full-level gap between movements
  for (const gap of stdReport.imbalances.filter((i) => i.kind === 'level-gap')) {
    // Only a primary lift moves to the start; a secondary lift never goes ahead of one (exerciseOrder.ts).
    const laterInWorkout = liftingTemplates
      .flatMap((t) => t.exercises.slice(1))
      .find((e) => e.pillar === gap.weaker && isPrimaryLift(e));
    // A strength gap closes on the movement's main lift (a Romanian deadlift for the hinge), not an isolation
    // exercise that shares its pillar (a leg curl): more sets go to the main lift wherever the program has one.
    const inPillar = liftingTemplates.flatMap((t) => t.exercises).filter((e) => e.pillar === gap.weaker);
    const anyInPillar = laterInWorkout ?? inPillar.find((e) => isPrimaryLift(e)) ?? inPillar[0];
    if (!anyInPillar) continue;
    const gapAlreadyAdapted = planOverrides.some(
      (ov) =>
        (/strength gap|behind/i.test(ov.reason || '') || ov.kind === 'adjust_sets' || ov.kind === 'prioritize_first') &&
        (ov.targetExerciseId === anyInPillar.exerciseId || ov.replacementExerciseId === anyInPillar.exerciseId)
    );
    if (gapAlreadyAdapted) continue;
    const changes: ProposedProgramChange[] = [];
    if (laterInWorkout) {
      changes.push({
        kind: 'prioritize_first',
        targetExerciseId: laterInWorkout.exerciseId,
        targetExerciseName: laterInWorkout.name,
        reason: `${MOVEMENT_NAME[gap.weaker]} behind ${MOVEMENT_NAME[gap.stronger].toLowerCase()}`,
        humanSummary: `${Lift(laterInWorkout.name)} moves to the start of the workout`,
      });
    } else {
      changes.push({
        kind: 'adjust_sets',
        targetExerciseId: anyInPillar.exerciseId,
        targetExerciseName: anyInPillar.name,
        setDelta: 1,
        reason: `Close ${MOVEMENT_NAME[gap.weaker].toLowerCase()} strength gap`,
        humanSummary: oneMoreSet(anyInPillar.name),
      });
    }
    registerIfEffective({
      ...suggestionLines(changes, changeReason(changes, 'balance your strength profile')),
      id: `gap-${gap.weaker}`,
      kind: 'strength_level_gap',
      priority: 'medium',
      surface: 'balance',
      badgeLabel: 'Balance',
      title: `Bring up your ${MOVEMENT_NAME[gap.weaker].toLowerCase()}`,
      // Plain words for the card (the level names and sources stay on the Progress Balance card).
      rationale: `Your ${MOVEMENT_NAME[gap.weaker].toLowerCase()} is a full level behind your ${MOVEMENT_NAME[gap.stronger].toLowerCase()}${
        /estimated from/i.test(gap.message) ? ', going by a lighter lift, so the real gap may be smaller' : ''
      }. ${laterInWorkout ? "Training it first, while you're fresh, gives it your best sets." : `One more set of ${lift(anyInPillar.name)} each time you do it helps it catch up.`}`,
      ctaLabel: `Prioritize ${MOVEMENT_NAME[gap.weaker].split(' ')[0]} in program`,
      coachPrompt: `Adjust my program to bring up my ${MOVEMENT_NAME[gap.weaker].toLowerCase()} strength gap`,
      exerciseId: anyInPillar.exerciseId,
      pillar: gap.weaker,
      proposedChanges: changes,
    });
  }

  // 5. Plateaued exercises scheduled in the active program (3+ flat sessions). On the shared block,
  // only where a plateau means something (PLATEAU_JUDGED_IN): flat lifts are expected while volume
  // climbs, during calibration and in the deload. Only accessories rotate (compound lifts are how the
  // plan measures progress), and no swap lands on, or replaces, another swap's exercise.
  const plateauOverview = plan.followsBlock
    ? buildPlanOverview(workouts, plan, activities, profile.planCycleStarts, profile.planStartWorkouts)
    : undefined;
  const plateauWeekPhase = plateauOverview
    ? describePlanWeek(plan, plateauOverview.activeWeek, plateauOverview.calibrating).blockPhase
    : undefined;
  const judgePlateaus = !plateauWeekPhase || PLATEAU_JUDGED_IN.includes(plateauWeekPhase);
  const stalledIds = judgePlateaus ? detectStalledExerciseIds(workouts, biometrics) : new Set<string>();
  const swappedIds = new Set<string>();
  for (const stalledId of stalledIds) {
    if (!planExerciseIds.has(stalledId) || swappedIds.has(stalledId)) continue;
    const def = exerciseCatalog.find((d) => d.id === stalledId);
    // Only accessories rotate: compound lifts progress through the block and are never swapped mid-plan.
    if (!def || !def.isIsolation) continue;
    const freshVariation = pickSafeReplacement({
      current: def,
      exerciseCatalog,
      bodyweightEmaKg,
      location: profile.activeLocation ?? 'gym',
      homeEquipment: profile.homeEquipment ?? [],
      workouts,
      athleteMemories: profile.athleteMemories,
      goalPhase: profile.goalPhase,
      avoidExerciseIds: [...avoidIds],
    });
    if (!freshVariation || swappedIds.has(freshVariation.id) || stalledIds.has(freshVariation.id)) continue;
    swappedIds.add(def.id);
    swappedIds.add(freshVariation.id);
    registerIfEffective({
      headline: `Swap ${lift(def.name)} for ${lift(freshVariation.name)}`,
      reason: `Your ${lift(def.name)} has been flat for 3 workouts.`,
      id: `plateau-${def.id}`,
      kind: 'exercise_plateau',
      priority: 'medium',
      surface: 'exercise',
      badgeLabel: 'Stalled lift',
      title: `Freshen up your ${lift(def.name)}`,
      rationale: `Your ${lift(def.name)} has been flat for your last 3 sessions. Switching to ${lift(freshVariation.name)} for the rest of the program gives your ${plainMuscleName(def.primaryMuscle)} something new to adapt to.`,
      ctaLabel: `Rotate ${def.name} in program`,
      coachPrompt: `Swap stalled ${def.name} for ${freshVariation.name} across my whole program`,
      exerciseId: def.id,
      pillar: def.pillar,
      proposedChanges: [
        {
          kind: 'swap_exercise',
          targetExerciseId: def.id,
          targetExerciseName: def.name,
          replacementExerciseId: freshVariation.id,
          replacementExerciseName: freshVariation.name,
          replacementPillar: freshVariation.pillar,
          replacementEquipment: freshVariation.equipment,
          replacementRepRange: freshVariation.defaultRepRange,
          reason: 'break 3-session plateau',
          humanSummary: `${Lift(def.name)} becomes ${lift(freshVariation.name)} for the rest of the program`,
        },
      ],
    });
  }

  // 6. Muscles below their weekly hard-set floor (only once the athlete has >= 3 recent completed sessions). The same
  // floor as the This week card (muscleVolumeScale), biggest gap first, up to 3 (H1-19): each adds enough sets to the
  // plan week to cross the floor, at most VOLUME_GAP_MAX_SET_DELTA more per workout, or says honestly how far it gets.
  const cutoff14d = Date.now() - 14 * DAY_MS;
  const recentCompletedCount = workouts.filter(
    (w) => w.completed && new Date(w.completedAt || w.date).getTime() >= cutoff14d
  ).length;
  if (recentCompletedCount >= 3) {
    const phase = profile.goalPhase || 'Lean Bulk';
    const weekSets = (m: (typeof kg.muscleProfiles)[number]) => m.plannedSets ?? m.weeklySets;
    const gaps = kg.muscleProfiles
      .filter((m) => m.volumeStatus !== 'lighter_week')
      .map((m) => ({ m, scale: muscleVolumeScale(m.muscleKey, phase, profile.experienceLevel) }))
      .filter(({ m, scale }) => weekSets(m) < scale.floor)
      .sort((a, b) => b.scale.floor - weekSets(b.m) - (a.scale.floor - weekSets(a.m)));
    const usedExercises = new Set<string>();
    let gapRank = 0;
    for (const { m: lowMuscle, scale } of gaps) {
      if (gapRank >= 3) break;
      const weekNumbers = [...new Set(liftingTemplates.map((t) => t.week))].sort((x, y) => x - y);
      const week = lowMuscle.planWeek ?? (weekNumbers.includes(2) ? 2 : weekNumbers[0]);
      const weekTemplates = liftingTemplates.filter((t) => t.week === week);
      const trains = (exerciseId: string) => {
        const def = exerciseCatalog.find((d) => d.id === exerciseId);
        return Boolean(def?.primaryMuscle && MUSCLE_TO_VOLUME_KEY[def.primaryMuscle] === lowMuscle.muscleKey);
      };
      const planMatch = weekTemplates.flatMap((t) => t.exercises).find((e) => trains(e.exerciseId) && !usedExercises.has(e.exerciseId));
      if (!planMatch) continue;
      const volumeAlreadyAdapted = planOverrides.some(
        (ov) => ov.targetExerciseId === planMatch.exerciseId && ov.kind === 'adjust_sets' && (ov.setDelta ?? 0) > 0
      );
      if (volumeAlreadyAdapted) continue;
      const sets = weekSets(lowMuscle);
      const workoutsWithIt = Math.max(1, weekTemplates.filter((t) => t.exercises.some((e) => e.exerciseId === planMatch.exerciseId)).length);
      const setDelta = Math.min(VOLUME_GAP_MAX_SET_DELTA, Math.ceil((scale.floor - sets) / workoutsWithIt));
      const added = setDelta * workoutsWithIt;
      const after = sets + added;
      const muscle = lowMuscle.displayName.toLowerCase();
      const they = /s$/.test(muscle) ? 'they' : 'it';
      const their = /s$/.test(muscle) ? 'their' : 'its';
      const zoneWord = scale.aim === 'keep' ? 'muscle-keeping range' : 'growth range';
      const reason =
        after >= scale.floor
          ? `Moves ${muscle} from ${sets} to ${after} weekly hard sets, into ${their} ${zoneWord}.`
          : `Brings ${muscle} from ${sets} to ${after} weekly hard sets, toward the ${scale.floor} ${they} need${they === 'it' ? 's' : ''}.`;
      const perWorkout = setDelta === 1 ? oneMoreSet(planMatch.name) : `${setDelta} more sets of ${lift(planMatch.name)} each time you do it`;
      const before = interventions.length;
      registerIfEffective({
        headline: added === 1 ? `Add a set of ${lift(planMatch.name)}` : `Add ${added} sets of ${lift(planMatch.name)}`,
        reason,
        id: `volume-${lowMuscle.muscleKey}`,
        kind: 'volume_gap',
        priority: 'high',
        surface: 'program',
        badgeLabel: 'Weekly sets',
        title: `Give your ${muscle} more work`,
        rationale: `${sets} hard sets a week, below the ${scale.floor} that ${scale.aim === 'keep' ? 'keeps' : 'builds'} muscle; ${perWorkout.charAt(0).toLowerCase()}${perWorkout.slice(1)} makes ${after}.`,
        ctaLabel: `Add ${muscle} volume in program`,
        coachPrompt: `Adjust my program to add ${setDelta === 1 ? 'a working set' : `${setDelta} working sets`} on ${planMatch.name} across all sessions`,
        exerciseId: planMatch.exerciseId,
        pillar: planMatch.pillar,
        volumeGapSets: scale.floor - sets,
        proposedChanges: [
          {
            kind: 'adjust_sets',
            targetExerciseId: planMatch.exerciseId,
            targetExerciseName: planMatch.name,
            setDelta,
            reason: `raise ${muscle} weekly sets to the minimum that ${scale.aim === 'keep' ? 'keeps' : 'builds'} muscle`,
            humanSummary: perWorkout,
          },
        ],
      });
      if (interventions.length > before) {
        usedExercises.add(planMatch.exerciseId);
        gapRank++;
      }
    }
  }

  // Phase timing (periodization.ts assessBlockTiming): move realisation earlier, repeat an
  // accumulation week, or let a progressing new lifter skip realisation. Only on block-based plans.
  const timing = blockTimingSuggestion({ profile, workouts, biometrics, activities, plan, bodyweightEmaKg });
  if (timing && (input.includeDismissed || !isInterventionDismissed(profile.dismissedInterventions, timing.id, plan.id))) {
    interventions.push(timing);
  }

  // Avoid-requests first (safety), then the weekly hard-set gaps, biggest first, so suggestion 1 of N closes the
  // largest gap the This week card names; then the rest by priority and reach.
  const rank = (i: CoachIntervention) => (i.kind === 'contraindication_conflict' ? 0 : i.kind === 'volume_gap' ? 1 : 2);
  return interventions.sort((a, b) => {
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
    if (a.kind === 'volume_gap' && b.kind === 'volume_gap') return (b.volumeGapSets ?? 0) - (a.volumeGapSets ?? 0);
    if (a.priority !== b.priority) return a.priority === 'high' ? -1 : 1;
    return b.remainingAffectedCount - a.remainingAffectedCount;
  });
}

const BLOCK_TIMING_TITLE: Record<BlockTimingKind, string> = {
  early_realisation: 'Take the lighter week now',
  extend_accumulation: 'Repeat week 4 before going heavier',
  skip_realisation: 'Skip the lighter week and start again at week 1',
};

const BLOCK_TIMING_HEADLINE: Record<BlockTimingKind, string> = {
  early_realisation: 'Take the lighter week now',
  extend_accumulation: 'Repeat week 4',
  skip_realisation: 'Skip the lighter week',
};

const BLOCK_TIMING_EFFECT: Record<BlockTimingKind, string> = {
  early_realisation: 'Your next workouts become week 6: about half the sets at the same weights, with easy effort.',
  extend_accumulation: 'Your next workouts repeat week 4 before the heavier week starts.',
  skip_realisation: 'The program starts again at week 1, with weights set from your latest numbers.',
};

/** The block-timing suggestion for the athlete's plan right now, if any. */
export function blockTimingSuggestion(input: {
  profile: UserProfile;
  workouts: WorkoutSession[];
  biometrics: BiometricLog[];
  activities?: ActivityLog[];
  plan: TrainingPlan;
  bodyweightEmaKg: number;
}): CoachIntervention | null {
  const { profile, workouts, biometrics, plan, bodyweightEmaKg } = input;
  if (!plan.followsBlock || !isPlanProgram(profile.programType)) return null;
  const overview = buildPlanOverview(workouts, plan, input.activities ?? [], profile.planCycleStarts, profile.planStartWorkouts);
  if (overview.calibrating && overview.activeWeek === 1) return null;
  const firstLiftOfWeek = (week: number) =>
    plan.templates.find((t) => t.week === week && !isActiveSlot(t))?.workoutNumber ?? 1;

  const mainLiftIds = planMainLiftIds(plan);
  const counted = workouts
    .filter((w) => w.completed && w.planId === plan.id && w.blockPhase !== 'calibration' && w.blockPhase !== 'realisation')
    .sort((a, b) => (a.completedAt || a.date).localeCompare(b.completedAt || b.date));
  const mainLiftTrends = mainLiftIds
    .map((id) =>
      liftTrend(
        counted
          .map((w) => w.exercises.find((ex) => ex.exerciseId === id))
          .filter((ex): ex is WorkoutSession['exercises'][number] => Boolean(ex))
          .map((ex) => bestSessionE1rmKg(ex, bodyweightEmaKg))
          .slice(-4)
      )
    )
    .filter((t): t is LiftTrend => t !== undefined);

  const log = currentRecoveryLog(biometrics);
  const sustainedLowRecovery = log ? calculateDailyReadiness(log, biometrics, profile.wearableSource ?? null).trendStatus === 'sustained_low' : false;
  const move = assessBlockTiming({
    activeWeek: overview.activeWeek,
    activeWeekStarted: overview.workouts.some((w) => w.week === overview.activeWeek && w.status === 'done' && !w.isActive),
    sustainedLowRecovery,
    mainLiftTrends,
    alreadyExtended: profile.planStartWorkouts?.[plan.id] === firstLiftOfWeek(4),
    newLifter: profile.experienceLevel === 'new' || workouts.some((w) => w.planId === plan.id && w.blockPhase === 'calibration'),
  });
  if (!move) return null;
  const targetWorkoutNumber = firstLiftOfWeek(move.targetWeek);
  const sessions = plan.templates.filter((t) => t.week === move.targetWeek && !isActiveSlot(t)).length;
  return {
    id: `block-${move.kind}-${profile.planCycleStarts?.[plan.id] ?? 'first-run'}-w${overview.activeWeek}`,
    kind: 'block_timing',
    priority: move.kind === 'early_realisation' ? 'high' : 'medium',
    surface: 'program',
    badgeLabel: 'Timing',
    title: BLOCK_TIMING_TITLE[move.kind],
    headline: BLOCK_TIMING_HEADLINE[move.kind],
    reason: move.brief,
    rationale: `${move.reason} ${BLOCK_TIMING_EFFECT[move.kind]}`,
    ctaLabel: 'Accept',
    coachPrompt: `Move my program to week ${move.targetWeek}`,
    athleteSex: profile.gender,
    remainingAffectedCount: sessions,
    totalAffectedCount: sessions,
    affectedTitles: [],
    proposedChanges: [],
    blockMove: { kind: move.kind, targetWeek: move.targetWeek, targetWorkoutNumber },
  };
}
