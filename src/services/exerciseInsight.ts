/**
 * Per-exercise progress history and the strict 2-line dynamic summary shown on each exercise card.
 *
 * Follows `EXERCISE_BRIEF_BLUEPRINT` (`src/engine/contentStrategy.ts`):
 * - Line 1: Overall Progress Against Goals (plain trajectory verdict backed by concrete load/rep
 *   figures in kg/lb rounded to 0.1, or anchor-lift movement-pattern progression on a one-off swap;
 *   never a bare KPI label without its trend, never percentages).
 * - Line 2: Today's Session Action -> Goal Outcome (what today's load, rep range, or swap is doing
 *   and how that reaches the athlete's goal, without duplicating set/rep/weight/RIR table cells,
 *   tempo/rest/RIR execution cues, or weekly muscle set benchmarks).
 *
 * Progress is tracked as the best set's estimated one-rep max per session (RIR-adjusted Epley,
 * the app's E1RM formula). Built only from completed sets.
 */
import { EXERCISE_BRIEF_LINE_MAX_CHARS } from '../engine/contentStrategy';
import { round1 } from '../utils/units';
import { getBodyweightLoadRatio, isAssistedExercise, isTimedExercise, usesTwoDumbbells, bestSessionE1rmKg, estimatedMaxChange, ESTIMATED_MAX_STEADY_PCT } from '../engine/e1rm';
import { bodyweightOnDate } from '../engine/ema';
import { getWorkoutCompletedAt } from '../engine/recovery';
import { isPillarBenchmarkExercise } from '../engine/strengthStandards';
import {
  BiometricLog,
  ExerciseDefinition,
  ExerciseSession,
  GoalPhase,
  ReadinessState,
  StrengthPillar,
  WorkoutSession,
  WorkoutSet,
} from '../engine/types';
import { localDateString } from '../utils/date';
import { isWorkingSet, isWorkingSet as isWorking, isLoggedWorkingSet as done, setWeightKg as weightOf, isDoneWorkingSet, isExerciseComplete, setWeightKg } from '../engine/sets';

/**
 * Formats an exercise's prescribed rep range (e.g., "8–12 reps") when it spans a range.
 * Returns null for timed holds, form-failure sets, or fixed single-rep prescriptions.
 */
export function getExerciseRepRangeLabel(
  exercise: Pick<
    ExerciseSession,
    'minReps' | 'maxReps' | 'repTargetType' | 'durationSeconds' | 'durationMinutesRange' | 'exerciseId' | 'name'
  >
): string | null {
  if (isTimedExercise(exercise) || exercise.repTargetType === 'form_failure') return null;
  if (exercise.minReps > 0 && exercise.maxReps > 0 && exercise.minReps < exercise.maxReps) {
    return `${exercise.minReps}–${exercise.maxReps} reps`;
  }
  return null;
}

/** Strips percentage parentheticals (e.g. "Feet elevated (~70% BW)" -> "feet elevated") for clean 2-line briefs. */
export function cleanLeverageSetupCue(setupLabel?: string | null): string | undefined {
  if (!setupLabel) return undefined;
  const stripped = setupLabel
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/\s*·.*$/g, '')
    .replace(/[.!?]/g, '')
    .trim()
    .toLowerCase();
  if (!stripped || stripped === 'standard') return undefined;
  return stripped;
}

export interface AnchorLiftProgress {
  anchorName: string;
  sessions: number;
  firstE1rmKg: number;
  latestE1rmKg: number;
  deltaKg: number;
}

/**
 * What a set is for. Every set does one of three things, matched to the athlete's goal:
 * - grow: build muscle (Build Muscle).
 * - keep: hold on to muscle while losing fat (Get Lean).
 * - strength: get stronger (Stay Lean, and heavy sets of 6 reps or fewer on Build Muscle).
 */
export type SetIntent = 'grow' | 'keep' | 'strength';

/** Heavy sets at or under this many reps build strength more than size. */
export const STRENGTH_SET_MAX_REPS = 6;

export function setIntent(goalPhase: GoalPhase | undefined, maxReps = 0): SetIntent {
  if (goalPhase === 'Cut / Recomp') return 'keep';
  if (goalPhase === 'Maingain') return 'strength';
  return maxReps > 0 && maxReps <= STRENGTH_SET_MAX_REPS ? 'strength' : 'grow';
}

/** The set's intent in a few plain words, said once at the end of the card's second line. */
export function setIntentPhrase(intent: SetIntent, muscle?: string): string {
  if (intent === 'keep') return muscle ? `to keep muscle on your ${muscle} while you get lean` : 'to keep your muscle while you get lean';
  if (intent === 'strength') return muscle ? `to build strength in your ${muscle}` : 'to get stronger';
  return muscle ? `to grow your ${muscle}` : 'to build muscle';
}

export type SwapCalibrationMode =
  | 'ANCHOR_PRIOR'
  | 'EFFORT_ONLY'
  | 'SET_1_RECALIBRATED'
  | 'MACHINE_CALIBRATED'
  | 'BODYWEIGHT';

/** The first line that fits two lines on a phone (EXERCISE_BRIEF_LINE_MAX_CHARS); the last one otherwise. */
export function fitBriefLine(...candidates: string[]): string {
  return candidates.find((c) => c.length <= EXERCISE_BRIEF_LINE_MAX_CHARS) ?? candidates[candidates.length - 1];
}

/**
 * Single source of truth for swapped/replaced exercise 2-line briefs and AI note facts.
 * - Line 1 anchors to the replaced lift's empirical movement-pattern strength progress when logged,
 *   or states the swap baseline + opening-set calibration/setup context cleanly.
 * - Line 2 states what today's load & rep range do to advance the athlete's goal while protecting
 *   their saved progression — never vague idioms like "standing in for" or "covering".
 */
export function buildSwappedExerciseCopy(params: {
  anchorName: string;
  pillar?: StrengthPillar;
  muscleLabel?: string;
  repRange?: string | null;
  readinessState: ReadinessState;
  hasOwnHistory: boolean;
  isTimed?: boolean;
  calibrationMode?: SwapCalibrationMode;
  setupLabel?: string | null;
  goalPhase?: GoalPhase;
  anchorProgress?: AnchorLiftProgress | null;
  formatLoad?: (kg: number) => string;
}): { firstSessionLine1: string; line2: string; factLine1: string; factLine2: string } {
  const {
    anchorName,
    pillar,
    muscleLabel,
    repRange,
    readinessState,
    hasOwnHistory,
    isTimed,
    calibrationMode,
    setupLabel,
    goalPhase,
    anchorProgress,
    formatLoad = (kg) => `${round1(kg)} kg`,
  } = params;
  const muscle = muscleLabel ? muscleLabel.toLowerCase() : undefined;
  const setupCue = cleanLeverageSetupCue(setupLabel);
  const outcome = setIntentPhrase(setIntent(goalPhase), muscle);
  void pillar; // kept in the signature for callers; plain copy no longer names the pattern

  // Plain, consistent swap copy: what it replaces, the estimated max there, and what to do today.
  const reps = repRange ? ` (${repRange})` : '';
  const replaces = `Replaces ${anchorName} today${setupCue ? ` with ${setupCue}` : ''}`;
  const saved = ` Your ${anchorName} progress is saved.`;

  let firstSessionLine1: string;
  if (!hasOwnHistory && !isTimed && anchorProgress && anchorProgress.sessions >= 2 && anchorProgress.deltaKg > 0) {
    firstSessionLine1 = `${replaces}; your estimated max there is up ${formatLoad(anchorProgress.deltaKg)} to ${formatLoad(anchorProgress.latestE1rmKg)}.`;
  } else if (!hasOwnHistory && !isTimed && anchorProgress && anchorProgress.sessions >= 1) {
    firstSessionLine1 = `${replaces} (estimated max there: ${formatLoad(anchorProgress.latestE1rmKg)}).`;
  } else if (calibrationMode === 'EFFORT_ONLY') {
    firstSessionLine1 = `${replaces}; start with a moderate weight.`;
  } else if (calibrationMode === 'ANCHOR_PRIOR') {
    firstSessionLine1 = `${replaces}, starting from an estimated weight.`;
  } else {
    firstSessionLine1 = `${replaces}.`;
  }

  let line2: string;
  if (readinessState === 'Amber Shield') {
    line2 = isTimed ? 'Low recovery today: hold for the planned time.' : `Low recovery today: steady weight${reps}; go lighter if it feels heavy.`;
  } else if (isTimed) {
    line2 = 'Hold steady today to build core strength and endurance.';
  } else if (calibrationMode === 'SET_1_RECALIBRATED') {
    line2 = `Stay at the weight your first set showed${reps} ${outcome}.`;
  } else if (calibrationMode === 'MACHINE_CALIBRATED') {
    line2 = `Stay at the weight you found on this machine${reps} ${outcome}.`;
  } else if (!hasOwnHistory) {
    line2 =
      calibrationMode === 'BODYWEIGHT'
        ? `Do ${repRange ?? 'your reps'} with good form to set your next targets.`
        : calibrationMode === 'ANCHOR_PRIOR'
        ? `Start at the estimated weight${reps} and adjust after your first set.`
        : `Find a weight you can lift for ${repRange ?? 'your reps'} to set your next targets.`;
  } else {
    line2 = `Replaces ${anchorName} today${reps} ${outcome}.`;
  }
  const factLine1 = `${firstSessionLine1}${saved}`;
  // On the card each line fits two lines: the setup cue, then the numbers, give way to the plain swap.
  const plainReplaces = `Replaces ${anchorName} today`;
  const anchorFact =
    !hasOwnHistory && !isTimed && anchorProgress && anchorProgress.sessions >= 2 && anchorProgress.deltaKg > 0
      ? `estimated max up ${formatLoad(anchorProgress.deltaKg)} to ${formatLoad(anchorProgress.latestE1rmKg)}`
      : !hasOwnHistory && !isTimed && anchorProgress && anchorProgress.sessions >= 1
      ? `estimated max ${formatLoad(anchorProgress.latestE1rmKg)}`
      : undefined;
  firstSessionLine1 = fitBriefLine(
    firstSessionLine1,
    firstSessionLine1.replace(replaces, plainReplaces),
    ...(anchorFact ? [`Replaces ${anchorName} (${anchorFact}).`] : []),
    `${plainReplaces}.`,
    'Replaces another lift today.'
  );
  if (line2.length > EXERCISE_BRIEF_LINE_MAX_CHARS && muscle) {
    line2 = buildSwappedExerciseCopy({ ...params, muscleLabel: undefined }).line2;
  }
  line2 = fitBriefLine(line2, `${plainReplaces}${reps}.`, `${plainReplaces}.`);
  const factLine2 = line2;

  return { firstSessionLine1, line2, factLine1, factLine2 };
}

/** Line 1 on an exercise's first time (user's exercise card spec, H1-19): no baseline yet, today sets it. */
export const FIRST_TIME_LINE1 = "No baseline yet: today's sets give your starting point.";

/**
 * Single source of truth for non-swapped Line 1 (Overall Progress Against Goals),
 * shared identically by `buildExerciseInsight` and `buildExerciseNoteFacts`.
 * Also returns the matching empirical `factLine1` string for the on-device AI note prompt.
 */
export function buildGoalDrivenLine1(params: {
  exerciseName: string;
  metric: 'time' | 'reps' | 'added_kg' | 'e1rm';
  sessionCount: number;
  firstValue?: number;
  latestValue?: number;
  swappedFirstSessionLine1?: string;
  bwQualifier?: string;
  formatLoad?: (kg: number) => string;
}): { line1: string; factLine1: string } {
  const full = buildGoalDrivenLine1Unfitted(params);
  // A long bodyweight qualifier shortens, then gives way, when it would push line 1 past two lines (the fact
  // line keeps it in full).
  if (!params.bwQualifier || full.line1.length <= EXERCISE_BRIEF_LINE_MAX_CHARS) return full;
  const line1 = fitBriefLine(
    buildGoalDrivenLine1Unfitted({ ...params, bwQualifier: ' (with bodyweight)' }).line1,
    buildGoalDrivenLine1Unfitted({ ...params, bwQualifier: '' }).line1
  );
  return { line1, factLine1: full.factLine1 };
}

function buildGoalDrivenLine1Unfitted(params: Parameters<typeof buildGoalDrivenLine1>[0]): { line1: string; factLine1: string } {
  const {
    exerciseName,
    metric,
    sessionCount,
    firstValue,
    latestValue,
    swappedFirstSessionLine1,
    bwQualifier = '',
    formatLoad = (kg) => `${round1(kg)} kg`,
  } = params;
  // One plain sentence per state; the fact line says the same thing with the numbers spelled out.
  const sessions = `${sessionCount} sessions`;
  const say = (line1: string, factLine1 = line1) => ({ line1, factLine1 });

  if (metric === 'time') {
    if (sessionCount === 0) {
      return say(swappedFirstSessionLine1 ?? FIRST_TIME_LINE1, 'This is the first time you have logged this exercise.');
    }
    if (sessionCount === 1) {
      const startSec = firstValue && firstValue > 0 ? firstValue : undefined;
      return say(startSec ? `Your starting hold is ${startSec}s.` : 'Your starting hold is set.', `Logged 1 session on ${exerciseName}${startSec ? `, holding ${startSec}s` : ''}.`);
    }
    const topSec = latestValue && latestValue > 0 ? latestValue : undefined;
    return say(
      topSec ? `Your best hold is ${topSec}s over ${sessions}.` : `Your hold is building over ${sessions}.`,
      `Logged ${sessions} on ${exerciseName}${topSec ? `, best hold ${topSec}s` : ''}.`
    );
  }

  if (sessionCount === 0) {
    // The card names the exercise; line 2 says what today's sets are for (one dumbbell's weight, assistance).
    return say(swappedFirstSessionLine1 ?? FIRST_TIME_LINE1, 'This is the first time you have logged this exercise.');
  }

  if (metric === 'reps') {
    const first = firstValue ?? 0;
    if (sessionCount === 1) return say(`Your starting best set is ${first} per set.`, `Best set from your first session: ${first} per set.`);
    const last = latestValue ?? first;
    const delta = last - first;
    if (delta > 0) return say(`Your best set is up ${delta} over ${sessions}, to ${last} per set.`, `Best set has risen by ${delta} over ${sessions} (from ${first} to ${last} per set).`);
    if (delta < 0) return say(`Your best set is ${last} per set, down ${Math.abs(delta)} over ${sessions}.`, `Best set has dropped by ${Math.abs(delta)} over ${sessions} (from ${first} to ${last} per set).`);
    return say(`Your best set is steady at ${last} per set over ${sessions}.`, `Best set has stayed at ${last} per set over ${sessions}.`);
  }

  if (metric === 'added_kg') {
    const first = round1(firstValue ?? 0);
    if (sessionCount === 1) return say(`Your starting added weight is ${formatLoad(first)}.`, `Added weight from your first session: ${formatLoad(first)}.`);
    const last = round1(latestValue ?? first);
    const delta = round1(last - first);
    if (delta > 0) return say(`Your added weight is up ${formatLoad(delta)} over ${sessions}, to ${formatLoad(last)}.`, `Added weight has risen by ${formatLoad(delta)} over ${sessions} (from ${formatLoad(first)} to ${formatLoad(last)}).`);
    if (delta < 0) return say(`Your added weight is ${formatLoad(last)}, down ${formatLoad(Math.abs(delta))} over ${sessions}.`, `Added weight has dropped by ${formatLoad(Math.abs(delta))} over ${sessions} (from ${formatLoad(first)} to ${formatLoad(last)}).`);
    return say(`Your added weight is steady at ${formatLoad(last)} over ${sessions}.`, `Added weight has stayed at ${formatLoad(last)} over ${sessions}.`);
  }

  // Default: metric === 'e1rm' (said "estimated max" everywhere the athlete reads it). The figure first, then the
  // trend over every session shown; a move under ESTIMATED_MAX_STEADY_PCT reads as steady, like the trend line.
  const first = round1(firstValue ?? 0);
  const label = `Estimated max${bwQualifier}`;
  if (sessionCount === 1) return say(`Starting estimated max${bwQualifier}: ${formatLoad(first)}.`, `Estimated max${bwQualifier} from your first session: ${formatLoad(first)}.`);
  const last = round1(latestValue ?? first);
  const delta = round1(last - first);
  const change = estimatedMaxChange(first, last);
  if (change === 'up') return say(`${label}: ${formatLoad(last)} (up ${formatLoad(delta)} over ${sessions}).`, `Estimated max${bwQualifier} has risen by ${formatLoad(delta)} over ${sessions} (from ${formatLoad(first)} to ${formatLoad(last)}).`);
  if (change === 'down') return say(`${label}: ${formatLoad(last)} (down ${formatLoad(Math.abs(delta))} over ${sessions}).`, `Estimated max${bwQualifier} has dropped by ${formatLoad(Math.abs(delta))} over ${sessions} (from ${formatLoad(first)} to ${formatLoad(last)}).`);
  return say(`${label}: ${formatLoad(last)} (steady over ${sessions}).`, `Estimated max${bwQualifier} is steady at ${formatLoad(last)} over ${sessions} (within ${ESTIMATED_MAX_STEADY_PCT}% of ${formatLoad(first)}).`);
}

/**
 * Single source of truth for non-swapped Line 2 (Today's Session Action -> Goal Outcome),
 * shared identically by `buildExerciseInsight` and `buildExerciseNoteFacts`.
 */
export function buildGoalDrivenLine2(params: {
  readinessState: ReadinessState;
  isTimed: boolean;
  isIsometricTimed?: boolean;
  hasOwnHistory: boolean;
  isReentry: boolean;
  /** First workout back after a gap (markFirstWorkoutBack): same weight, one set fewer. */
  firstBackAfterDays?: number;
  metric: 'e1rm' | 'reps' | 'added_kg' | 'time';
  isAssisted: boolean;
  /** Paired dumbbells: the first time, line 2 asks for one dumbbell's weight. */
  isTwoDb?: boolean;
  repRange: string | null;
  muscleLabel?: string;
  goalPhase?: GoalPhase;
  plannedTop: number;
  prevTop: number;
  plannedReps: number;
  prevReps: number;
  maxReps: number;
  lastMaxReps?: number;
  /** Today's target reps in the tank and working sets, and last time's working sets (the set table's numbers). */
  targetRir?: number;
  plannedSetCount?: number;
  prevSetCount?: number;
  formatLoad?: (kg: number) => string;
}): { line2: string; factLine2: string; setTable?: boolean } {
  // Each line fits two lines on a phone: the muscle, then the rep range (the set table shows it), give way.
  const full = buildGoalDrivenLine2Unfitted(params);
  if (full.line2.length <= EXERCISE_BRIEF_LINE_MAX_CHARS) return full;
  const noMuscle = buildGoalDrivenLine2Unfitted({ ...params, muscleLabel: undefined });
  const line2 = fitBriefLine(noMuscle.line2, buildGoalDrivenLine2Unfitted({ ...params, muscleLabel: undefined, repRange: null }).line2);
  return { line2, factLine2: full.factLine2 };
}

function buildGoalDrivenLine2Unfitted(params: Parameters<typeof buildGoalDrivenLine2>[0]): { line2: string; factLine2: string; setTable?: boolean } {
  const {
    readinessState,
    isTimed,
    isIsometricTimed,
    hasOwnHistory,
    isReentry,
    firstBackAfterDays,
    metric,
    isAssisted,
    isTwoDb = false,
    repRange,
    muscleLabel,
    goalPhase,
    plannedTop,
    prevTop,
    plannedReps,
    prevReps,
    maxReps,
    lastMaxReps = 0,
    targetRir,
    plannedSetCount = 0,
    prevSetCount = 0,
    formatLoad,
  } = params;
  // One plain sentence: what to do today, the rep range in brackets, and what it is for (said once).
  const muscle = muscleLabel ? muscleLabel.toLowerCase() : undefined;
  const reps = repRange ? ` (${repRange})` : '';
  const outcome = setIntentPhrase(setIntent(goalPhase, maxReps), muscle);
  const say = (line: string) => ({ line2: line, factLine2: line });
  // Today's numbers from the set table: the model note keeps this line as written (checkExerciseNote).
  const sayTable = (line: string) => ({ line2: line, factLine2: line, setTable: true as const });

  if (readinessState === 'Amber Shield') {
    if (isTimed) return say('Low recovery today: hold for the planned time.');
    if (!hasOwnHistory) return say(`Low recovery today: start light${reps} to set your next targets.`);
    if (isReentry)
      return say(fitBriefLine(`Low recovery today: match your last gym weight${reps}; go lighter if it feels heavy.`, `Low recovery today: your last gym weight${reps}; go lighter if it feels heavy.`));
    if (metric === 'reps') return say(`Low recovery today: same reps as last time${reps}.`);
    return say(fitBriefLine(`Low recovery today: same weight as last time${reps}; go lighter if it feels heavy.`, `Low recovery today: last time's weight${reps}; go lighter if it feels heavy.`));
  }

  // A weighted lift with last time to compare (user's exercise card spec, H1-19): today's numbers from the set
  // table (weight, reps, reps in the tank) and an added set, not the muscle the card already names.
  const w = formatLoad && metric === 'e1rm' && !isAssisted && !isTimed && plannedTop > 0 && plannedReps > 0 ? formatLoad(plannedTop) : undefined;
  if (w && firstBackAfterDays !== undefined && hasOwnHistory) {
    return sayTable(`First workout back: ${w} for ${plannedReps} reps, with one set fewer.`);
  }
  if (w && hasOwnHistory && !isReentry && prevTop > 0) {
    const action =
      plannedTop > prevTop + 0.01
        ? `Step up to ${w} for ${plannedReps} reps`
        : plannedTop < prevTop - 0.01
        ? `Drop to ${w} for ${plannedReps} reps`
        : plannedReps > prevReps
        ? `Keep ${w} and aim for ${plannedReps} reps`
        : `Keep ${w} for ${plannedReps} reps`;
    const added = plannedSetCount - prevSetCount;
    const tank = targetRir !== undefined && targetRir >= 1 ? ` with ${targetRir} in the tank` : '';
    if (added > 0) {
      const more = `plus ${added} more hard ${added === 1 ? 'set' : 'sets'} than last time`;
      return sayTable(fitBriefLine(`${action}${tank}, ${more}.`, `${action}, ${more}.`));
    }
    return sayTable(fitBriefLine(`${action}${tank}${reps}.`, `${action}${tank}.`, `${action}${reps}.`));
  }

  if (firstBackAfterDays !== undefined && hasOwnHistory && !isTimed) {
    return say(`First workout back: ${metric === 'reps' ? 'same reps' : 'same weight'} as last time${reps}, with one set fewer.`);
  }

  if (isTimed) {
    return isIsometricTimed ? say('Hold steady today to build core strength and endurance.') : say('Steady work today to build your fitness.');
  }

  if (!hasOwnHistory) {
    // First time: find the starting point (the calibration idea in plain words), with no effort cue the set table already shows.
    if (metric === 'reps') return say(`Do ${repRange ?? 'your reps'} with good form to set your next targets.`);
    if (isAssisted)
      return say(fitBriefLine(`Find the assistance that lets you finish ${repRange ?? 'your reps'}; less assistance is harder.`, `Find the assistance that lets you finish ${repRange ?? 'your reps'}; less is harder.`));
    if (isTwoDb)
      return say(`Find a weight per dumbbell for ${repRange ?? 'your reps'} to set your next targets.`);
    return say(`Find a weight you can lift for ${repRange ?? 'your reps'} to set your next targets.`);
  }

  if (isReentry) return say(`Back at the gym: match your last gym weight${reps} before adding more.`);

  if (metric === 'reps') {
    return plannedReps > prevReps ? say(`Add a rep where you can${reps} ${outcome}.`) : say(`Same reps as last time${reps} ${outcome}.`);
  }

  if (isAssisted && plannedTop < prevTop - 0.01) return say(`Less assistance today${reps} to build pulling strength.`);

  if (plannedTop > prevTop + 0.01) {
    const fewerReps = plannedReps > 0 && prevReps > 0 && plannedReps < prevReps;
    const strengthShift = (maxReps > 0 && maxReps <= 6) || (lastMaxReps > 0 && maxReps > 0 && maxReps < lastMaxReps);
    // Heavier for fewer reps in a lower range (the heavier week, or a strength range) builds strength,
    // except while losing fat, where it keeps muscle.
    if (fewerReps && strengthShift) {
      return say(`Heavier for fewer reps${reps} ${setIntentPhrase(goalPhase === 'Cut / Recomp' ? 'keep' : 'strength', muscle)}.`);
    }
    if (fewerReps) return say(`Heavier for fewer reps${reps} ${outcome}.`);
    return say(`More weight today${reps} ${outcome}.`);
  }

  if (plannedTop < prevTop - 0.01) {
    return plannedReps > prevReps
      ? say(`Lighter weight for more reps${reps} ${outcome}.`)
      : say(`Lighter today${reps} to keep your form sharp.`);
  }

  if (plannedReps > prevReps) return say(`Same weight, add a rep where you can${reps} ${outcome}.`);

  return say(`Same weight as last time${reps} ${outcome}.`);
}

/** Resolves any active first-session or Set-1 recalibrated mode for a substituted lift. */
export function resolveSwapCalibrationMode(
  exercise: Pick<
    ExerciseSession,
    'continuityRationaleKind' | 'sets' | 'setupLabel' | 'equipment' | 'anchorExerciseId' | 'exerciseId'
  >
): SwapCalibrationMode | undefined {
  const working = exercise.sets.filter((s) => isWorkingSet(s));
  const set1 = working[0];
  const wasEffortOrPrior =
    exercise.continuityRationaleKind === 'EFFORT_ONLY' ||
    exercise.continuityRationaleKind === 'ANCHOR_PRIOR' ||
    working.some(
      (s) =>
        s.calibrationSource === 'EFFORT_ONLY' ||
        s.calibrationSource === 'ANCHOR_PRIOR' ||
        s.calibrationSource === 'SET_1_RECALIBRATED'
    );
  if (
    working.some((s) => s.calibrationSource === 'SET_1_RECALIBRATED') ||
    (wasEffortOrPrior &&
      Boolean(set1?.completed) &&
      ((set1?.actualWeightKg ?? set1?.targetWeightKg ?? 0) > 0))
  ) {
    return 'SET_1_RECALIBRATED';
  }
  if (
    exercise.continuityRationaleKind === 'EFFORT_ONLY' ||
    working.some((s) => !s.completed && s.calibrationSource === 'EFFORT_ONLY')
  ) {
    return 'EFFORT_ONLY';
  }
  if (exercise.continuityRationaleKind === 'BODYWEIGHT' || Boolean(exercise.setupLabel)) {
    return 'BODYWEIGHT';
  }
  if (
    exercise.continuityRationaleKind === 'ANCHOR_PRIOR' ||
    working.some((s) => !s.completed && (s.calibrationSource === 'ANCHOR_PRIOR' || s.isWeightEstimated))
  ) {
    return 'ANCHOR_PRIOR';
  }
  const isSwappedMachineOrCable =
    (exercise.equipment === 'machine' || exercise.equipment === 'cable') &&
    Boolean(exercise.anchorExerciseId && exercise.anchorExerciseId !== exercise.exerciseId);
  if (
    isSwappedMachineOrCable &&
    working.some((s) => (s.targetWeightKg ?? 0) > 0 && s.calibrationSource === 'OWN_HISTORY')
  ) {
    return 'MACHINE_CALIBRATED';
  }
  return undefined;
}

/**
 * True for isolation and small-muscle exercises (lateral raises, tricep pushdowns, curls, calves,
 * leg curls/extensions, crunches, face pulls, etc.) where a Best Set / reps-at-weight progression
 * view is more meaningful than an estimated 1RM sparkline.
 */
export function isIsolationOrSmallExercise(
  ex: {
    id?: string;
    exerciseId?: string;
    name?: string;
    isIsolation?: boolean;
    durationSeconds?: number;
    durationMinutesRange?: [number, number];
    repTargetType?: string;
  },
  exerciseDef?: Pick<ExerciseDefinition, 'isIsolation'>
): boolean {
  if (isTimedExercise(ex)) return false;
  if (ex.isIsolation || exerciseDef?.isIsolation) return true;
  const exerciseId = ex.exerciseId || ex.id || '';
  return !isPillarBenchmarkExercise({
    exerciseId,
    isIsolation: ex.isIsolation,
    durationSeconds: ex.durationSeconds,
    durationMinutesRange: ex.durationMinutesRange,
    repTargetType: ex.repTargetType,
  });
}

export interface BestSetSessionPoint {
  at: number;
  date: string;
  weightKg: number;
  reps: number;
  rir?: number;
}

export interface ExerciseInsight {
  /** What the chart points and trajectory line track: estimated 1RM (kg), reps (unloaded bodyweight), added weight (kg), or time. */
  metric: 'e1rm' | 'reps' | 'added_kg' | 'time';
  /** True when `e1rm` includes bodyweight (weighted calisthenics). */
  includesBodyweight?: boolean;
  /** True for isolation/small exercises that show a Best Set / reps-at-weight progression view instead of an E1RM sparkline. */
  isIsolation?: boolean;
  /** Best set per past session, oldest first (`value` is kg for load metrics or reps for `reps`). */
  history: { at: number; date: string; e1rmKg: number; value?: number }[];
  /** Best working set (highest weight, breaking ties by most reps) per past session, oldest first. */
  bestSetHistory?: BestSetSessionPoint[];
  /** Empirical E1RM progress of the replaced anchor lift when this exercise is a one-off swap. */
  anchorProgress?: AnchorLiftProgress;
  /** Strict 2-line summary (Line 1 + '\n' + Line 2) with zero section headers. */
  summary: string;
  /** [Line 1: Overall Progress Against Goals, Line 2: Today's Session Action -> Goal Outcome]. */
  lines: [string, string];
}

const durationOf = (ex: ExerciseSession, s: WorkoutSet) => {
  if (s.actualDurationSeconds && s.actualDurationSeconds > 0) return s.actualDurationSeconds;
  if (s.targetDurationSeconds && s.targetDurationSeconds > 0) return s.targetDurationSeconds;
  if ((s.actualReps ?? 0) > 5 && ex.repTargetType === 'duration') return s.actualReps as number;
  return ex.durationSeconds ?? 0;
};
const doneForExercise = (ex: ExerciseSession, s: WorkoutSet) =>
  done(s) || (s.completed && isWorking(s) && isTimedExercise(ex) && durationOf(ex, s) > 0);


function bestWorkingSet(ex: ExerciseSession): { weightKg: number; reps: number; rir?: number } | null {
  const completed = ex.sets.filter(done);
  if (completed.length === 0) return null;
  let best = completed[0];
  for (const s of completed.slice(1)) {
    const w = weightOf(s);
    const bw = weightOf(best);
    const r = s.actualReps ?? 0;
    const br = best.actualReps ?? 0;
    if (w > bw + 0.05 || (Math.abs(w - bw) <= 0.05 && r > br)) {
      best = s;
    }
  }
  return {
    weightKg: round1(weightOf(best)),
    reps: best.actualReps ?? 0,
    rir: best.actualRir ?? best.targetRir,
  };
}

function computeAnchorLiftProgress(
  anchorExerciseId: string | undefined,
  anchorName: string | undefined,
  workouts: WorkoutSession[],
  bwForDate: (date: string) => number,
  maxSessions: number
): AnchorLiftProgress | undefined {
  if (!anchorExerciseId || !anchorName) return undefined;
  const anchorPast = workouts
    .filter((w) => w.completed)
    .map((w) => ({
      w,
      ex: w.exercises.find((e) => e.exerciseId === anchorExerciseId && e.sets.some(done)),
    }))
    .filter((x): x is { w: WorkoutSession; ex: ExerciseSession } => Boolean(x.ex))
    .sort((a, b) => getWorkoutCompletedAt(a.w) - getWorkoutCompletedAt(b.w))
    .slice(-maxSessions);
  const series = anchorPast
    .map(({ w, ex }) => round1(bestSessionE1rmKg(ex, bwForDate(w.date))))
    .filter((v) => v > 0);
  if (series.length === 0) return undefined;
  const firstE1rmKg = series[0];
  const latestE1rmKg = series[series.length - 1];
  return {
    anchorName,
    sessions: series.length,
    firstE1rmKg,
    latestE1rmKg,
    deltaKg: round1(latestE1rmKg - firstE1rmKg),
  };
}

/**
 * The history an exercise card on the Workout tab reads: once every working set is ticked, today's
 * work joins it, so the summary and trend line move straight away.
 */
export function workoutsForExerciseCard(
  workouts: WorkoutSession[],
  activeWorkout: WorkoutSession,
  exercise: ExerciseSession
): WorkoutSession[] {
  if (!isExerciseComplete(exercise.sets)) return workouts;
  return [
    ...workouts.filter((w) => w.id !== activeWorkout.id),
    { ...activeWorkout, completed: true, completedAt: new Date().toISOString(), exercises: [exercise] },
  ];
}

export function buildExerciseInsight(
  exercise: ExerciseSession,
  workouts: WorkoutSession[],
  readinessState: ReadinessState,
  bodyweightKg = 0,
  maxSessions = 12,
  formatLoad: (kg: number) => string = (kg) => `${round1(kg)} kg`,
  biometrics?: BiometricLog[],
  muscleLabel?: string,
  goalPhase?: GoalPhase
): ExerciseInsight {
  const past = workouts
    .filter((w) => w.completed)
    .map((w) => ({ w, ex: w.exercises.find((e) => e.exerciseId === exercise.exerciseId && e.sets.some((s) => doneForExercise(e, s))) }))
    .filter((x): x is { w: WorkoutSession; ex: ExerciseSession } => Boolean(x.ex))
    .sort((a, b) => getWorkoutCompletedAt(a.w) - getWorkoutCompletedAt(b.w))
    .slice(-maxSessions);
  const bwForDate = bodyweightOnDate(biometrics, bodyweightKg);
  const isCalisthenic =
    exercise.equipment === 'bodyweight' ||
    exercise.equipment === 'weighted_bodyweight' ||
    Boolean(exercise.isWeightedCalisthenic);
  const hasAddedLoad =
    past.some(({ ex }) => ex.sets.filter(done).some((s) => weightOf(s) > 0)) ||
    exercise.sets.filter(isWorking).some((s) => (s.targetWeightKg ?? 0) > 0);

  // The formatter rounds once, in the athlete's unit: rounding kilograms first turned 150 lb into 149.9.
  const load = formatLoad;
  const plannedSet = exercise.sets.find(isWorking);
  const isIsolation = isIsolationOrSmallExercise(exercise);
  const bestSetHistory: BestSetSessionPoint[] = past
    .map(({ w, ex }): BestSetSessionPoint | null => {
      const best = bestWorkingSet(ex);
      if (!best) return null;
      return {
        at: getWorkoutCompletedAt(w),
        date: w.date,
        weightKg: best.weightKg,
        reps: best.reps,
        rir: best.rir,
      };
    })
    .filter((pt): pt is BestSetSessionPoint => pt !== null);

  const bridgedAnchor =
    exercise.anchorExerciseId &&
    exercise.anchorExerciseId !== exercise.exerciseId &&
    exercise.anchorExerciseName
      ? exercise.anchorExerciseName.replace(/[.!?]/g, '').trim()
      : undefined;
  const anchorProgress = bridgedAnchor
    ? computeAnchorLiftProgress(exercise.anchorExerciseId, bridgedAnchor, workouts, bwForDate, maxSessions)
    : undefined;
  const isReentry = Boolean(exercise.isBridgeReentry);
  const swapCalibrationMode = bridgedAnchor ? resolveSwapCalibrationMode(exercise) : undefined;
  const isTwoDb = usesTwoDumbbells(exercise);

  // Timed holds and intervals are measured in hold seconds (or duration), not reps or E1RM.
  if (isTimedExercise(exercise)) {
    const history = past
      .map(({ w, ex }) => {
        const bestSec = ex.sets
          .filter((s) => s.completed && isWorking(s))
          .reduce((m, s) => Math.max(m, durationOf(ex, s)), 0);
        return { at: getWorkoutCompletedAt(w), date: w.date, e1rmKg: bestSec, value: bestSec };
      })
      .filter((h) => h.value > 0);

    const swappedTimed = bridgedAnchor
      ? buildSwappedExerciseCopy({
          anchorName: bridgedAnchor,
          pillar: exercise.pillar,
          muscleLabel,
          repRange: null,
          readinessState,
          hasOwnHistory: history.length > 0,
          isTimed: true,
          goalPhase,
          formatLoad: load,
        })
      : null;

    const { line1 } = buildGoalDrivenLine1({
      exerciseName: exercise.name,
      metric: 'time',
      sessionCount: history.length,
      firstValue: history[0]?.value,
      latestValue: history[history.length - 1]?.value,
      swappedFirstSessionLine1: swappedTimed?.firstSessionLine1,
    });
    const line2 = swappedTimed
      ? swappedTimed.line2
      : buildGoalDrivenLine2({
          readinessState,
          isTimed: true,
          isIsometricTimed: Boolean(exercise.durationSeconds || isTimedExercise(exercise)),
          hasOwnHistory: history.length > 0,
          isReentry,
          firstBackAfterDays: exercise.firstBackAfterDays,
          metric: 'time',
          isAssisted: false,
          repRange: null,
          muscleLabel,
          goalPhase,
          plannedTop: 0,
          prevTop: 0,
          plannedReps: 0,
          prevReps: 0,
          maxReps: 0,
        }).line2;
    return { metric: 'time', history, lines: [line1, line2], summary: `${line1}\n${line2}` };
  }

  const isAssisted = isAssistedExercise(exercise);
  const repRange = getExerciseRepRangeLabel(exercise);
  const bwRatio = isCalisthenic ? getBodyweightLoadRatio(exercise.exerciseId, exercise.pillar) : 0;
  const hasRealPastBw = past.length > 0 && past.every(({ w }) => bwForDate(w.date) > 0);
  const currentSessionBw = bwForDate(localDateString());
  const canCountBodyweight =
    isCalisthenic && bwRatio > 0 && (past.length > 0 ? hasRealPastBw : currentSessionBw > 0);

  // Unloaded bodyweight exercises (or bands/zero-BW moves) track best set reps ONLY when bodyweight is not logged or ratio is 0.
  if (isCalisthenic && !hasAddedLoad && !canCountBodyweight) {
    const history = past
      .map(({ w, ex }) => {
        const bestReps = ex.sets.filter(done).reduce((m, s) => Math.max(m, s.actualReps ?? 0), 0);
        return { at: getWorkoutCompletedAt(w), date: w.date, e1rmKg: bestReps, value: bestReps };
      })
      .filter((h) => h.value > 0);

    const hasHistory = past.length > 0 && history.length > 0;
    const swappedBw = bridgedAnchor
      ? buildSwappedExerciseCopy({
          anchorName: bridgedAnchor,
          pillar: exercise.pillar,
          muscleLabel,
          repRange,
          readinessState,
          hasOwnHistory: hasHistory,
          calibrationMode: swapCalibrationMode,
          setupLabel: exercise.setupLabel,
          goalPhase,
          anchorProgress,
          formatLoad: load,
        })
      : null;

    if (!hasHistory) {
      const { line1 } = buildGoalDrivenLine1({
        exerciseName: exercise.name,
        metric: 'reps',
        sessionCount: 0,
        swappedFirstSessionLine1: swappedBw?.firstSessionLine1,
      });
      const line2 = swappedBw
        ? swappedBw.line2
        : buildGoalDrivenLine2({
            readinessState,
            isTimed: false,
            hasOwnHistory: false,
            isReentry,
            firstBackAfterDays: exercise.firstBackAfterDays,
            metric: 'reps',
            isAssisted,
            repRange,
            muscleLabel,
            goalPhase,
            plannedTop: 0,
            prevTop: 0,
            plannedReps: plannedSet?.targetReps ?? 0,
            prevReps: 0,
            maxReps: exercise.maxReps,
          }).line2;
      return {
        metric: 'reps',
        history,
        ...(anchorProgress ? { anchorProgress } : {}),
        lines: [line1, line2],
        summary: `${line1}\n${line2}`,
      };
    }

    const { line1 } = buildGoalDrivenLine1({
      exerciseName: exercise.name,
      metric: 'reps',
      sessionCount: history.length,
      firstValue: history[0].value,
      latestValue: history[history.length - 1].value,
    });

    const lastEx = past[past.length - 1].ex;
    const prevReps = lastEx.sets.filter(done).reduce((m, s) => Math.max(m, s.actualReps ?? 0), 0);
    const plannedReps = plannedSet?.targetReps ?? 0;
    const line2 = swappedBw
      ? swappedBw.line2
      : buildGoalDrivenLine2({
          readinessState,
          isTimed: false,
          hasOwnHistory: true,
          isReentry,
          firstBackAfterDays: exercise.firstBackAfterDays,
          metric: 'reps',
          isAssisted,
          repRange,
          muscleLabel,
          goalPhase,
          plannedTop: 0,
          prevTop: 0,
          plannedReps,
          prevReps,
          maxReps: exercise.maxReps,
          lastMaxReps: lastEx.maxReps,
        }).line2;
    return {
      metric: 'reps',
      history,
      ...(anchorProgress ? { anchorProgress } : {}),
      lines: [line1, line2],
      summary: `${line1}\n${line2}`,
    };
  }

  // Calisthenic exercise with added external weight, when any past session lacks a real bodyweight: track added load instead of guessing 80 kg or showing an artificial +80 kg jump.
  const hasRealBw = canCountBodyweight;
  if (isCalisthenic && !hasRealBw) {
    const history = past
      .map(({ w, ex }) => {
        const bestAdded = ex.sets.filter(done).reduce((m, s) => Math.max(m, weightOf(s)), 0);
        return { at: getWorkoutCompletedAt(w), date: w.date, e1rmKg: round1(bestAdded), value: round1(bestAdded) };
      })
      .filter((h) => h.value > 0);
    const hasHistory = past.length > 0 && history.length > 0;
    const swappedAdded = bridgedAnchor
      ? buildSwappedExerciseCopy({
          anchorName: bridgedAnchor,
          pillar: exercise.pillar,
          muscleLabel,
          repRange,
          readinessState,
          hasOwnHistory: hasHistory,
          calibrationMode: swapCalibrationMode,
          setupLabel: exercise.setupLabel,
          goalPhase,
          anchorProgress,
          formatLoad: load,
        })
      : null;
    if (!hasHistory) {
      const { line1 } = buildGoalDrivenLine1({
        exerciseName: exercise.name,
        metric: 'added_kg',
        sessionCount: 0,
        swappedFirstSessionLine1: swappedAdded?.firstSessionLine1,
        formatLoad: load,
      });
      const line2 = swappedAdded
        ? swappedAdded.line2
        : buildGoalDrivenLine2({
            readinessState,
            isTimed: false,
            hasOwnHistory: false,
            isReentry,
            firstBackAfterDays: exercise.firstBackAfterDays,
            metric: 'added_kg',
            isAssisted,
            repRange,
            muscleLabel,
            goalPhase,
            plannedTop: plannedSet?.targetWeightKg ?? 0,
            prevTop: 0,
            plannedReps: plannedSet?.targetReps ?? 0,
            prevReps: 0,
            maxReps: exercise.maxReps,
          }).line2;
      return {
        metric: 'added_kg',
        history,
        ...(anchorProgress ? { anchorProgress } : {}),
        lines: [line1, line2],
        summary: `${line1}\n${line2}`,
      };
    }
    const { line1 } = buildGoalDrivenLine1({
      exerciseName: exercise.name,
      metric: 'added_kg',
      sessionCount: history.length,
      firstValue: history[0].value,
      latestValue: history[history.length - 1].value,
      formatLoad: load,
    });
    const lastEx = past[past.length - 1].ex;
    const lastSets = lastEx.sets.filter(done);
    const prevTop = lastSets.reduce((m, s) => Math.max(m, weightOf(s)), 0);
    const prevReps = lastSets.reduce((m, s) => Math.max(m, s.actualReps ?? 0), 0);
    const plannedTop = plannedSet?.targetWeightKg ?? 0;
    const plannedReps = plannedSet?.targetReps ?? 0;
    const line2 = swappedAdded
      ? swappedAdded.line2
      : buildGoalDrivenLine2({
          readinessState,
          isTimed: false,
          hasOwnHistory: true,
          isReentry,
          firstBackAfterDays: exercise.firstBackAfterDays,
          metric: 'added_kg',
          isAssisted,
          repRange,
          muscleLabel,
          goalPhase,
          plannedTop,
          prevTop,
          plannedReps,
          prevReps,
          maxReps: exercise.maxReps,
          lastMaxReps: lastEx.maxReps,
        }).line2;
    return {
      metric: 'added_kg',
      history,
      ...(anchorProgress ? { anchorProgress } : {}),
      lines: [line1, line2],
      summary: `${line1}\n${line2}`,
    };
  }

  const history = past
    .map(({ w, ex }) => {
      const e1rm = round1(bestSessionE1rmKg(ex, bwForDate(w.date)));
      return { at: getWorkoutCompletedAt(w), date: w.date, e1rmKg: e1rm, value: e1rm };
    })
    .filter((h) => h.e1rmKg > 0);

  const hasHistory = past.length > 0 && history.length > 0;
  const swappedMain = bridgedAnchor
    ? buildSwappedExerciseCopy({
        anchorName: bridgedAnchor,
        pillar: exercise.pillar,
        muscleLabel,
        repRange,
        readinessState,
        hasOwnHistory: hasHistory,
        calibrationMode: swapCalibrationMode,
        setupLabel: exercise.setupLabel,
        goalPhase,
        anchorProgress,
        formatLoad: load,
      })
    : null;

  const isPureBodyweight =
    isCalisthenic && !isAssisted && exercise.equipment === 'bodyweight' && !exercise.isWeightedCalisthenic && !hasAddedLoad;

  if (!hasHistory) {
    const { line1 } = buildGoalDrivenLine1({
      exerciseName: exercise.name,
      metric: 'e1rm',
      sessionCount: 0,
      swappedFirstSessionLine1: swappedMain?.firstSessionLine1,
      formatLoad: load,
    });
    const line2 = swappedMain
      ? swappedMain.line2
      : buildGoalDrivenLine2({
          readinessState,
          isTimed: false,
          hasOwnHistory: false,
          isReentry,
          firstBackAfterDays: exercise.firstBackAfterDays,
          metric: 'e1rm',
          isAssisted,
          isTwoDb,
          repRange,
          muscleLabel,
          goalPhase,
          plannedTop: plannedSet?.targetWeightKg ?? 0,
          prevTop: 0,
          plannedReps: plannedSet?.targetReps ?? 0,
          prevReps: 0,
          maxReps: exercise.maxReps,
        }).line2;
    return {
      metric: 'e1rm',
      includesBodyweight: isCalisthenic,
      isIsolation,
      history,
      bestSetHistory,
      ...(anchorProgress ? { anchorProgress } : {}),
      lines: [line1, line2],
      summary: `${line1}\n${line2}`,
    };
  }

  const bwQualifier = isAssisted
    ? ''
    : isPureBodyweight
    ? ' (including bodyweight)'
    : isCalisthenic
    ? ' (bodyweight + added weight)'
    : '';
  const { line1 } = buildGoalDrivenLine1({
    exerciseName: exercise.name,
    metric: 'e1rm',
    sessionCount: history.length,
    firstValue: history[0].e1rmKg,
    latestValue: history[history.length - 1].e1rmKg,
    bwQualifier,
    formatLoad: load,
  });

  const lastEx = past[past.length - 1].ex;
  const lastSets = lastEx.sets.filter(done);
  const prevTop = lastSets.reduce((m, s) => Math.max(m, weightOf(s)), 0);
  const prevReps = lastSets.reduce((m, s) => Math.max(m, s.actualReps ?? 0), 0);
  const plannedTop = plannedSet?.targetWeightKg ?? 0;
  const plannedReps = plannedSet?.targetReps ?? 0;

  const line2 = swappedMain
    ? swappedMain.line2
    : buildGoalDrivenLine2({
        readinessState,
        isTimed: false,
        hasOwnHistory: true,
        isReentry,
        firstBackAfterDays: exercise.firstBackAfterDays,
        metric: 'e1rm',
        isAssisted,
        repRange,
        muscleLabel,
        goalPhase,
        plannedTop,
        prevTop,
        plannedReps,
        prevReps,
        maxReps: exercise.maxReps,
        lastMaxReps: lastEx.maxReps,
        targetRir: plannedSet?.targetRir,
        plannedSetCount: exercise.sets.filter(isWorking).length,
        prevSetCount: lastEx.sets.filter((st) => done(st) && isWorking(st)).length,
        formatLoad: load,
      }).line2;

  return {
    metric: 'e1rm',
    includesBodyweight: isCalisthenic,
    isIsolation,
    history,
    bestSetHistory,
    ...(anchorProgress ? { anchorProgress } : {}),
    lines: [line1, line2],
    summary: `${line1}\n${line2}`,
  };
}

/** One set from last time, shown in the PREV column. */
export interface PreviousSet {
  weightKg: number;
  reps: number;
  durationSeconds?: number;
}

/** Working sets from the last completed session of this exact exercise (newest first by finish time). */
export function getPreviousWorkingSets(exerciseId: string, workouts: WorkoutSession[]): PreviousSet[] {
  const ordered = workouts
    .filter((w) => w.completed)
    .sort((a, b) => (b.completedAt || b.date).localeCompare(a.completedAt || a.date));
  for (const w of ordered) {
    const ex = w.exercises.find((e) => e.exerciseId === exerciseId);
    const doneSets = ex?.sets.filter((st) => isDoneWorkingSet(st)) || [];
    if (doneSets.length > 0 && ex) {
      const timed = isTimedExercise(ex);
      return doneSets.map((st) => ({
        weightKg: setWeightKg(st),
        reps: st.actualReps ?? st.targetReps,
        ...(timed
          ? {
              durationSeconds:
                st.actualDurationSeconds ??
                st.targetDurationSeconds ??
                ((st.actualReps ?? 0) > 5 && ex.repTargetType === 'duration' ? st.actualReps : ex.durationSeconds),
            }
          : {}),
      }));
    }
  }
  return [];
}
