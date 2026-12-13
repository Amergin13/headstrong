/**
 * Dynamic 2-line exercise card summary, written by the on-device model (Gemini Nano, or
 * the downloaded phone-GPU model) from facts in the athlete's history and session stimulus.
 *
 * Architectural invariants:
 * 1. Strict 2-Line Limit & Zero Section Headers:
 *    - Line 1: Historical Trajectory Anchor (validates long-term capability and identity).
 *    - Line 2: Session Stimulus Directive (frames the acute training goal).
 *    - Never prefix lines with labels like Progress:, Goal:, Summary:, or Focus:.
 * 2. Zero Table/Grid Duplication: never output target weight, target reps, target sets, or target RIR.
 * 3. No Movement Execution Cues: never output tempo/cadence, rest intervals, or RIR.
 * 4. Concrete Absolute Load Over Abstract Percentages: use Δkg/Δlb and e1RM rounded to 0.1, never %.
 * 5. No Macro Volume Leakage: never output weekly muscle set counts (e.g., 7 of 13–19 hard sets).
 */
import { round1 } from '../utils/units';
import { AthleteKnowledgeGraph } from '../engine/knowledgeGraph';
import { buildExerciseBriefContractPrompt, EXERCISE_BRIEF_LINE_MAX_CHARS, runReadAloudQaGate } from '../engine/contentStrategy';
import { isAssistedExercise, isTimedExercise, usesTwoDumbbells } from '../engine/e1rm';
import { getWorkoutCompletedAt } from '../engine/recovery';
import { ExerciseSession, GoalPhase, ReadinessState, WorkoutSession } from '../engine/types';
import { GOAL_DISPLAY_NAME } from '../utils/goalNames';
import {
  buildGoalDrivenLine1,
  buildGoalDrivenLine2,
  buildSwappedExerciseCopy,
  ExerciseInsight,
  setIntent,
  setIntentPhrase,
  getExerciseRepRangeLabel,
  resolveSwapCalibrationMode,
} from './exerciseInsight';
import { markPromptRejected, mismatchedWeightUnit, spelledNumberNotInFacts, wasPromptRejected } from './factChecks';
import { promptOnDeviceModel } from './onDeviceModel';
import {
  buildSummaryVoiceGuidelines,
  checkSummaryVoiceGuidelines,
  summaryClaimProblem,
  normalizeSummaryVoice,
} from './coachPersonalization';
import { coalesceAiGeneration, readCachedAiText, writeCachedAiText } from './aiGenerationCache';
import { isWorkingSet as isWorking, isLoggedWorkingSet as done, setWeightKg as weightOf } from '../engine/sets';

export interface ExerciseNoteInput {
  exercise: ExerciseSession;
  insight: ExerciseInsight;
  workouts: WorkoutSession[];
  readinessState: ReadinessState;
  knowledgeGraph: AthleteKnowledgeGraph;
  /** Catalog primary muscle, e.g. "Side Delts". */
  primaryMuscle?: string;
  /** Plain-English muscle, e.g. "side shoulders". */
  muscleLabel?: string;
  /** e.g. "Phase 1 (Building foundations), week 1 of 6". */
  programLabel?: string;
  /** Athlete's active goal phase (Build Muscle / Get Lean / Stay Lean). */
  goalPhase?: GoalPhase;
  /** Formats kilograms in the athlete's unit, e.g. "10 kg". */
  formatWeight: (kg: number) => string;
}

export interface ExerciseNoteFacts {
  exerciseId: string;
  /** The card's title; line 1 says "this exercise" rather than repeat it. */
  exerciseName?: string;
  /** Changes whenever any fact changes; used to cache the generated note. */
  key: string;
  /** False on a first-ever session for this movement (uses the zero-cost baseline fallback). */
  hasHistory: boolean;
  facts: string[];
  /** Strict 2-line summary built directly from the facts, shown until (or instead of) the model's. */
  fallback: string;
  /** [Line 1: Historical Trajectory Anchor, Line 2: Session Stimulus Directive]. */
  lines: [string, string];
  /** Line 2 is today's numbers from the set table (H1-19): a model note keeps it as written and rewrites line 1 only. */
  setTableLine2?: boolean;
}

export const EXERCISE_NOTE_SYSTEM_PROMPT =
  buildExerciseBriefContractPrompt() + buildSummaryVoiceGuidelines('exercise_brief');


function hash(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

export function buildExerciseNoteFacts(input: ExerciseNoteInput): ExerciseNoteFacts {
  const { exercise, insight, workouts, readinessState, knowledgeGraph, formatWeight } = input;
  const facts: string[] = [];
  const muscle = input.muscleLabel ? input.muscleLabel.toLowerCase() : undefined;
  const load = (kg: number) => formatWeight(round1(kg));

  facts.push(`Exercise: ${exercise.name}${muscle ? ` (trains your ${muscle})` : ''}.`);
  if (input.goalPhase) {
    facts.push(`Athlete goal: ${GOAL_DISPLAY_NAME[input.goalPhase]}.`);
  }
  // What the sets are for (grow, keep muscle while losing fat, or build strength), so the note states
  // the same intent as the card.
  facts.push(`Today's sets are for: ${setIntentPhrase(setIntent(input.goalPhase, exercise.maxReps), muscle).replace(/^to /, '')}.`);

  // History on this exact exercise.
  const completedSessions = workouts
    .filter((w) => w.completed)
    .sort((a, b) => getWorkoutCompletedAt(b) - getWorkoutCompletedAt(a))
    .map((w) => w.exercises.find((e) => e.exerciseId === exercise.exerciseId && e.sets.some(done)))
    .filter((e): e is ExerciseSession => Boolean(e));
  const lastSession = completedSessions[0];
  const timedWork = Boolean(exercise.durationSeconds || exercise.durationMinutesRange || isTimedExercise(exercise));
  const isAssisted = isAssistedExercise(exercise);
  const isCalisthenic =
    exercise.equipment === 'bodyweight' ||
    exercise.equipment === 'weighted_bodyweight' ||
    Boolean(exercise.isWeightedCalisthenic);
  const hasAddedLoad =
    completedSessions.some((ex) => ex.sets.filter(done).some((s) => weightOf(s) > 0)) ||
    exercise.sets.filter(isWorking).some((s) => (s.targetWeightKg ?? 0) > 0);
  const isPureBodyweight =
    isCalisthenic && !isAssisted && exercise.equipment === 'bodyweight' && !exercise.isWeightedCalisthenic && !hasAddedLoad;
  const bwFactsQualifier = isAssisted
    ? ''
    : insight.includesBodyweight
    ? isPureBodyweight
      ? ' (including bodyweight)'
      : ' (bodyweight + added weight)'
    : '';
  const repRange = getExerciseRepRangeLabel(exercise);
  const bridgedAnchor =
    exercise.anchorExerciseId &&
    exercise.anchorExerciseId !== exercise.exerciseId &&
    exercise.anchorExerciseName
      ? exercise.anchorExerciseName.replace(/[.!?]/g, '').trim()
      : undefined;
  const isReentry = Boolean(exercise.isBridgeReentry);
  const isTwoDb = usesTwoDumbbells(exercise);
  const hasOwnHistory = timedWork ? completedSessions.length > 0 : Boolean(lastSession && insight.history.length > 0);
  const swapCalibrationMode = bridgedAnchor ? resolveSwapCalibrationMode(exercise) : undefined;
  const swappedCopy = bridgedAnchor
    ? buildSwappedExerciseCopy({
        anchorName: bridgedAnchor,
        pillar: exercise.pillar,
        muscleLabel: input.muscleLabel,
        repRange,
        readinessState,
        hasOwnHistory,
        isTimed: timedWork,
        calibrationMode: swapCalibrationMode,
        setupLabel: exercise.setupLabel,
        goalPhase: input.goalPhase,
        anchorProgress: insight.anchorProgress,
        formatLoad: load,
      })
    : null;

  if (swappedCopy) {
    facts.push(swappedCopy.factLine1);
  } else if (isReentry) {
    facts.push('Returning to this gym lift after away sessions; previous logged sets reflect your last gym session.');
  }
  if (isTwoDb && !hasOwnHistory) {
    facts.push('Weight is logged per dumbbell.');
  } else if (isAssisted && !hasOwnHistory) {
    facts.push('Weight is counterweight assistance (less assistance is harder).');
  }

  // Line 1: Overall Progress Against Goals (shared single source of truth with `buildExerciseInsight`).
  const val = (h: (typeof insight.history)[number]) => h.value ?? h.e1rmKg;
  const line1Metric: 'time' | 'reps' | 'added_kg' | 'e1rm' = timedWork ? 'time' : insight.metric;
  const line1SessionCount = timedWork
    ? completedSessions.length
    : !lastSession || insight.history.length === 0
    ? 0
    : insight.history.length;
  const goalLine1 = buildGoalDrivenLine1({
    exerciseName: exercise.name,
    metric: line1Metric,
    sessionCount: line1SessionCount,
    firstValue: insight.history[0]
      ? line1Metric === 'e1rm'
        ? insight.history[0].e1rmKg
        : val(insight.history[0])
      : undefined,
    latestValue:
      insight.history.length > 0
        ? line1Metric === 'e1rm'
          ? insight.history[insight.history.length - 1].e1rmKg
          : val(insight.history[insight.history.length - 1])
        : undefined,
    swappedFirstSessionLine1: swappedCopy?.firstSessionLine1,
    bwQualifier: bwFactsQualifier,
    formatLoad: load,
  });
  facts.push(goalLine1.factLine1);
  const line1 = goalLine1.line1;

  // Line 2: Today's Session Action -> Goal Outcome (shared single source of truth with `buildExerciseInsight`).
  const working = exercise.sets.filter(isWorking);
  const planned = working[0];
  const joint = knowledgeGraph.joints.find((j) => j.status !== 'Optimal' && j.topContributors.includes(exercise.name));

  if (repRange) {
    facts.push(`Target rep range: ${repRange}.`);
  }

  let line2: string;
  let setTableLine2 = false;
  if (swappedCopy) {
    facts.push(swappedCopy.factLine2);
    line2 = swappedCopy.line2;
  } else {
    const prevSets = lastSession ? lastSession.sets.filter(done) : [];
    const prevTop = prevSets.reduce((m, s) => Math.max(m, weightOf(s)), 0);
    const prevReps = prevSets.reduce((m, s) => Math.max(m, s.actualReps ?? 0), 0);
    const goalLine2 = buildGoalDrivenLine2({
      readinessState,
      isTimed: timedWork,
      isIsometricTimed: Boolean(exercise.durationSeconds || isTimedExercise(exercise)),
      hasOwnHistory: Boolean(lastSession && planned && (timedWork ? completedSessions.length > 0 : insight.history.length > 0)),
      isReentry,
      firstBackAfterDays: exercise.firstBackAfterDays,
      metric: insight.metric,
      isAssisted,
      isTwoDb,
      repRange,
      muscleLabel: input.muscleLabel,
      goalPhase: input.goalPhase,
      plannedTop: planned?.targetWeightKg ?? 0,
      prevTop,
      plannedReps: planned?.targetReps ?? 0,
      prevReps,
      maxReps: exercise.maxReps,
      lastMaxReps: lastSession?.maxReps ?? 0,
      targetRir: planned?.targetRir,
      plannedSetCount: working.length,
      prevSetCount: prevSets.filter(isWorking).length,
      formatLoad: load,
    });
    facts.push(goalLine2.factLine2);
    line2 = goalLine2.line2;
    setTableLine2 = Boolean(goalLine2.setTable);
  }

  if (exercise.intensityProtocol) facts.push(`Technique today: ${exercise.intensityProtocol.name}.`);
  if (readinessState === 'Primed') facts.push('Recovery today is high.');
  else if (readinessState === 'Normal') facts.push('Recovery today is normal.');
  if (joint) facts.push(`${joint.joint} load this week: ${joint.status.toLowerCase()}, partly from this exercise.`);
  if (input.programLabel) facts.push(`Program context: ${input.programLabel}.`);

  const hasHistory = timedWork
    ? completedSessions.length > 0
    : Boolean((lastSession && insight.history.length > 0) || insight.anchorProgress);
  const lines: [string, string] = [line1, line2];
  return {
    exerciseId: exercise.id,
    exerciseName: exercise.name,
    key: hash(`${EXERCISE_NOTE_SYSTEM_PROMPT}\n${facts.join('\n')}`),
    hasHistory,
    facts,
    lines,
    fallback: `${line1}\n${line2}`,
    ...(setTableLine2 ? { setTableLine2: true } : {}),
  };
}

export function buildExerciseNotePrompt(facts: ExerciseNoteFacts): string {
  return `Facts:\n${facts.facts.map((f) => `- ${f}`).join('\n')}\n\nWrite the 2-line summary.`;
}

const NUMBER = /\d+(?:\.\d+)?/g;

/**
 * Validates a model note against all 5 Hard Architectural Rules, returning the cleaned note or a
 * plain-English problem description for a retry.
 */
export function checkExerciseNote(
  answer: string | null,
  facts: ExerciseNoteFacts
): { text: string; problem?: undefined } | { text?: undefined; problem: string } {
  if (!answer) return { problem: 'it was empty' };
  const rawCleaned = answer
    .replace(/[*#_`]/g, '')
    .replace(/^\s*(?:coaching\s+note|note)\s*:\s*/i, '')
    .replace(/^["']|["']$/g, '')
    .trim();
  const cleaned = normalizeSummaryVoice(rawCleaned, {
    preserveNewlines: true,
    prefixPattern: /^\s*(?:coaching\s+note|note)\s*:\s*/i,
  });
  if (cleaned.length < 30 || cleaned.length > 240) {
    return { problem: 'it must be two concise sentences under 240 characters' };
  }

  // Rule 1: Zero section headers or line prefixes (e.g., Progress:, Goal:, Summary:, Focus:, Line 1:).
  if (
    /(?:^|\n|\b)(?:progress|goal|summary|focus|line\s*\d+|history|trajectory|stimulus|directive|anchor|today's\s+goal|session\s+goal)\s*:/i.test(
      cleaned
    )
  ) {
    return { problem: 'it included a section header or label like Progress: or Goal:' };
  }

  // Split into lines (if newline-delimited) or sentences (if two sentences on a single line).
  const rawLines = cleaned.includes('\n')
    ? cleaned
        .split(/\n+/)
        .map((l) => l.replace(/\s+/g, ' ').trim())
        .filter(Boolean)
    : cleaned
        .split(/(?<=[.!?])\s+/)
        .map((s) => s.replace(/\s+/g, ' ').trim())
        .filter(Boolean);

  // Rule 1: Strict 2-line limit (exactly 2 lines, 1 sentence per line).
  if (rawLines.length !== 2) {
    return { problem: 'it must be exactly 2 lines separated by a newline, with one sentence per line' };
  }
  for (const line of rawLines) {
    const sentenceCount = (line.match(/[.!?](\s|$)/g) || []).length;
    if (sentenceCount !== 1) {
      return { problem: 'each of the 2 lines must have exactly one sentence' };
    }
    if (/^(?:progress|goal|summary|focus|line\s*\d+|history|trajectory|stimulus|directive|note)\s*[:\-–—]/i.test(line)) {
      return { problem: 'a line began with a label prefix' };
    }
    if (line.length > EXERCISE_BRIEF_LINE_MAX_CHARS) {
      return { problem: `each line must be ${EXERCISE_BRIEF_LINE_MAX_CHARS} characters or fewer, so it fits two lines on a phone` };
    }
  }
  if (facts.exerciseName && rawLines[0].toLowerCase().includes(facts.exerciseName.toLowerCase())) {
    return { problem: 'line 1 named the exercise; the card already shows its name, so say "this exercise"' };
  }

  // Line 2 from the set table (H1-19) is kept as written, so only line 1 is held to the no-table rules below.
  if (facts.setTableLine2) rawLines[1] = facts.lines[1];
  const text = `${rawLines[0]}\n${rawLines[1]}`;
  const tableText = facts.setTableLine2 ? rawLines[0] : text;

  const claimProblem = summaryClaimProblem(text, ['self_reference']);
  if (claimProblem) return { problem: claimProblem };

  // Rule 2: Zero Table/Grid Duplication (no set counts, single-set rep counts, weight×rep notation, or target weight/sets/RIR).
  // Allow the exact prescribed rep range (e.g., "8–12 reps") when it appears in the facts so it can live naturally in Line 2 instead of a badge.
  if (/\b\d+\s*(?:working\s+|hard\s+|warmup\s+|warm-up\s+)?sets?\b/i.test(tableText)) {
    return { problem: 'it mentioned a number of sets' };
  }
  if (/\bsets?\s+of\s+\d+/i.test(tableText)) {
    return { problem: 'it mentioned sets and reps' };
  }
  const repRangeFact = facts.facts
    .map((f) => f.match(/Target rep range:\s*(\d+)\s*[–-]\s*(\d+)\s*reps/i))
    .find(Boolean);
  const textWithoutAllowedRepRange = repRangeFact
    ? tableText.replace(
        new RegExp(`\\b${repRangeFact[1]}\\s*[–-]\\s*${repRangeFact[2]}\\s*(?:reps?|rep\\s+range)\\b`, 'gi'),
        ''
      )
    : tableText;
  if (/\b\d+(?:\s*[–-]\s*\d+)?\s*reps?\b/i.test(textWithoutAllowedRepRange)) {
    return { problem: 'it mentioned a number of reps' };
  }
  if (/\b\d+(?:\.\d+)?\s*(?:kg|lbs?)?\s*[x×]\s*\d+/i.test(tableText)) {
    return { problem: 'it used weight×rep notation' };
  }
  if (/\btarget\s+(?:weight|load|reps?|sets?|rir)\b/i.test(tableText)) {
    return { problem: 'it mentioned target weight, reps, sets, or RIR' };
  }
  // Line 2 is the Session Stimulus Directive and must never output operational target weights.
  if (!facts.setTableLine2 && /\b\d+(?:\.\d+)?\s*(?:kg|lbs?)\b/i.test(rawLines[1])) {
    return { problem: 'Line 2 included a weight in kg/lb; keep weights only in Line 1' };
  }

  // Rule 3: No Movement Execution Cues (no tempo/cadence, rest intervals, or proximity to failure / RIR).
  if (/\b(?:tempo|cadence|eccentric|concentric)\b/i.test(tableText)) {
    return { problem: 'it mentioned tempo or cadence' };
  }
  if (/\b\d+\s*(?:s|sec|seconds?)\b/i.test(tableText)) {
    return { problem: 'it mentioned seconds' };
  }
  if (/\b(?:rest\s+interval|rest\s+\d+|\d+\s*(?:min|minutes?)\s+(?:of\s+)?rest)\b/i.test(tableText)) {
    return { problem: 'it mentioned rest time' };
  }
  if (/\b(?:rir|reps?\s+(?:in\s+reserve|in\s+the\s+tank|to\s+spare|left|shy\s+of\s+failure)|proximity\s+to\s+failure|to\s+failure)\b/i.test(tableText)) {
    return { problem: 'it mentioned RIR or failure' };
  }

  // Rule 4: Concrete Absolute Load Over Abstract Percentages (ban % and percent/percentage).
  if (/\d+(?:\.\d+)?\s*%|\bpercent(?:age)?\b/i.test(text)) {
    return { problem: 'it used a percentage; use only exact kg/lb figures from the facts' };
  }

  // Rule 5: No Macro Volume Leakage (ban weekly muscle set counts/benchmarks).
  if (
    /\b(?:hard\s+sets?|weekly\s+(?:sets?|volume|target)|sets?\s+this\s+week|this\s+week's\s+(?:sets?|target|volume)|\d+\s+of\s+\d+\s*[–-]\s*\d+)\b/i.test(
      tableText
    )
  ) {
    return { problem: 'it mentioned weekly sets or hard sets' };
  }

  const allFacts = facts.facts.join(' ');
  const allowed = new Set(allFacts.match(NUMBER) || []);
  const used = text.match(NUMBER) || [];
  const strange = used.find((n) => !allowed.has(n));
  if (strange) return { problem: `it used the number ${strange}, which is not in the facts` };
  const spelled = spelledNumberNotInFacts(text, facts.facts);
  if (spelled) return { problem: `it used the number "${spelled}", which is not in the facts` };
  const wrongUnit = mismatchedWeightUnit(text, facts.facts);
  if (wrongUnit) return { problem: `it used the weight unit "${wrongUnit}", which does not match the facts` };

  // When historical load figures exist in the facts, Line 1 must anchor on a concrete load metric (kg/lb).
  if (/\b\d+(?:\.\d+)?\s*(?:kg|lbs?)\b/i.test(allFacts) && !/\b\d+(?:\.\d+)?\s*(?:kg|lbs?)\b/i.test(rawLines[0])) {
    return { problem: 'Line 1 must include the exact estimated max kg/lb figure from the facts' };
  }

  // Line 1 is never a bare KPI label dump: "Estimated max: 81.8 kg (up 11.5 kg over 10 sessions)." carries its trend
  // (the card's own form, H1-19); "Estimated max: 81.8 kg." does not.
  if (
    /^(?:estimated\s+max|baseline\s+estimated\s+max|best\s+set|added\s+weight)[^:]*:/i.test(rawLines[0]) &&
    !/\((?:up|down|steady)\b[^)]*\bover \d+ sessions\)\.$/i.test(rawLines[0])
  ) {
    return { problem: 'Line 1 used a bare KPI label; write a plain-English progress sentence anchored to the exact figure instead' };
  }

  // A first-ever session has no history to talk about (unless grounded in an anchor lift's real logged history).
  if (
    /first time you have logged/i.test(allFacts) &&
    !/Anchor lift /i.test(allFacts) &&
    /\b(last time|last session|previous|before|once|again|progress|improv\w*|increas\w*|risen|up \+?\d|consistent\w*|building strength|stronger|so far)\b/i.test(
      text
    )
  ) {
    return { problem: 'this is a first-ever session, so do not claim prior history' };
  }

  // Errors the real on-device model made when rewording these facts. Every load figure in the
  // facts is an estimated max, so it must be called an estimate and never a weight that was lifted,
  // and the facts never describe the last session.
  if (/\byou (lifted|pressed|rowed|pulled|curled|squatted|benched|hit|moved)\b/i.test(text)) {
    return { problem: 'it treated an estimated max as a weight lifted' };
  }
  if (/\b(last|previous|prior) (session|workout|time)\b/i.test(text) && !/\b(last|previous) (session|workout|time)\b/i.test(allFacts)) {
    return { problem: 'it mentioned a previous session not described in the facts' };
  }
  if (/\b(kg|lbs?)\b/i.test(rawLines[0]) && /estimated/i.test(allFacts) && !/\bestimat/i.test(rawLines[0])) {
    return { problem: 'Line 1 gave the load without calling it an estimated max' };
  }

  // No praise the facts don't show, and must pass the Read-Aloud QA Gate (no hollow cheerleading or error leaks).
  if (/\b(consistent\w*|dedicat\w*|never miss\w*)\b/i.test(text)) {
    return { problem: 'it praised consistency not shown in the facts' };
  }
  const qa = runReadAloudQaGate(text);
  if (!qa.passed) {
    return { problem: `it failed the coaching voice gate (${(qa.violations[0] || 'hype, cliché, or judgmental wording').toLowerCase()})` };
  }
  const voiceProblem = checkSummaryVoiceGuidelines(text);
  if (voiceProblem) {
    return { problem: voiceProblem };
  }

  // Line 2 carries today's weight, reps and reps in the tank from the set table, which a model line may not
  // repeat: the model's line 1, then that line as written.
  return { text };
}

/**
 * Cleans a model answer and accepts it only if it obeys all 5 Hard Architectural Rules.
 * Returns null to use the deterministic 2-line fallback.
 */
export function acceptExerciseNote(answer: string | null, facts: ExerciseNoteFacts): string | null {
  const checked = checkExerciseNote(answer, facts);
  return checked.problem !== undefined ? null : checked.text;
}

/** Asks the on-device model for the note. Null when no model is ready or its answer fails the checks. */
export async function generateExerciseNote(
  facts: ExerciseNoteFacts,
  prompt: typeof promptOnDeviceModel = promptOnDeviceModel,
  attempts = 2
): Promise<string | null> {
  const isLive = prompt === promptOnDeviceModel;
  const rejectKey = `note:${facts.key}`;
  if (isLive) {
    const cached = acceptExerciseNote(getCachedExerciseNote(facts.key) ?? null, facts);
    if (cached) return cached;
    if (wasPromptRejected(rejectKey)) return null;
  }

  const run = async (): Promise<string | null> => {
    let problem: string | undefined;
    let sawModelAnswer = false;
    // A model that throws is the same as no model: the fact-based text stays.
    try {
      for (let i = 0; i < attempts; i++) {
        const request = problem
          ? `${buildExerciseNotePrompt(facts)}\n(Your last 2-line summary could not be used because ${problem}. Write it again.)`
          : buildExerciseNotePrompt(facts);
        const answer = await prompt(EXERCISE_NOTE_SYSTEM_PROMPT, request, {
          stateless: true,
          maxTokens: 110,
          timeoutMs: 45_000,
        });
        if (answer === null) return null; // no model, or it failed: don't retry or poison cache
        sawModelAnswer = true;
        const checked = checkExerciseNote(answer, facts);
        if (checked.problem === undefined) return checked.text;
        problem = checked.problem;
      }
      if (isLive && sawModelAnswer) {
        markPromptRejected(rejectKey);
      }
    } catch {
      return null;
    }
    return null;
  };

  if (isLive) {
    return coalesceAiGeneration(rejectKey, run, (text) => cacheExerciseNote(facts.key, text));
  }
  return run();
}

// Generated notes are kept on the device, keyed by their facts, so each is written once.
const CACHE_KEY = 'treise_exercise_notes_v2';
const MAX_CACHED = 80;

export function getCachedExerciseNote(key: string): string | undefined {
  return readCachedAiText(CACHE_KEY, key);
}

export function cacheExerciseNote(key: string, note: string): void {
  writeCachedAiText(CACHE_KEY, key, note, MAX_CACHED);
}
