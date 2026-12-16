/**
 * Everything the "Workout finished" screen shows, built from the logged sets, the plan and the
 * athlete's goals: the session report (volume, sets, personal bests), the goals this workout moved,
 * and a short written summary.
 *
 * The summary follows the content strategy's post-session rule: reinforce identity with concrete
 * milestones (+kg, reps), never hype or percentages, and never repeat the figures shown beside it
 * (volume and sets). The on-device model may write it from the same facts; its answer is shown only
 * if every number comes from the facts and it passes the read-aloud gate, otherwise the fact-based
 * text stays. Nothing leaves the device.
 */
import { listAnd, plural, sentenceCaseNamesInProse } from '../utils/typography';
import { ActivityLog } from '../engine/activeDays';
import { runReadAloudQaGate, supersetLabel } from '../engine/contentStrategy';
import { knowledgeGraphFor } from '../engine/knowledgeGraph';
import { BiometricLog, ExerciseDefinition, SessionContinuitySummary, UserProfile, WorkoutSession } from '../engine/types';
import { buildSessionContinuitySummary } from '../engine/continuityEngine';
import { standardsAge } from '../engine/strengthStandards';
import { AthleteGoal, CUSTOM_GOAL_PREFIX, GoalProgress, buildAthleteGoals, describeGoalStanding, goalsProgressedBy } from './athleteGoals';
import { promptOnDeviceModel } from './onDeviceModel';
import { mislabelledFigure, mismatchedWeightUnit, markPromptRejected, spelledNumberNotInFacts, wasPromptRejected } from './factChecks';
import { SessionProgressReport, buildSessionProgressReport } from './sessionReport';
import { calculateWeeklyMuscleVolume } from './storage';
import { ExerciseInsight, buildExerciseInsight } from './exerciseInsight';
import {
  buildSummaryVoiceGuidelines,
  checkSummaryVoiceGuidelines,
  summaryClaimProblem,
  normalizeSummaryVoice,
} from './coachPersonalization';
import { coalesceAiGeneration, readCachedAiText, writeCachedAiText } from './aiGenerationCache';
import { isLoggedWorkingSet as isDone, setWeightKg } from '../engine/sets';

export interface WorkoutFinishInput {
  profile: UserProfile;
  /** Saved workouts, without (or with an unfinished copy of) the one being finished. */
  workouts: WorkoutSession[];
  /** The workout being finished, with its sets as logged. */
  finished: WorkoutSession;
  activities?: ActivityLog[];
  biometrics: BiometricLog[];
  exerciseCatalog: ExerciseDefinition[];
  /** 7-day average bodyweight; omit when the athlete has never logged a weight. */
  bodyweightKg?: number;
  /** A calculated weight in the athlete's unit, to 0.1 (e.g. "63.3 kg"). */
  formatWeight: (kg: number) => string;
  now?: number;
}

/** A personal best set in this workout: the best of the sets celebrated as they were logged. */
export interface FinishPersonalBest {
  exerciseName: string;
  weightKg: number;
  reps: number;
  /** Bodyweight exercise with no added load: the best is a rep count. */
  isBodyweight: boolean;
}

export interface WorkoutFinish {
  report: SessionProgressReport;
  /** One per exercise, from the same sets the athlete saw celebrated during the workout. */
  personalBests: FinishPersonalBest[];
  /** Every goal after this workout (the knowledge graph's goals). */
  goals: AthleteGoal[];
  /** The goals this workout moved or reached. */
  goalProgress: GoalProgress[];
  /** Short card heading, e.g. "2 personal bests". */
  headline: string;
  /** What the model is given, and what its answer is checked against. */
  facts: string[];
  /** Summary built directly from the facts; shown until (or instead of) the model's. */
  fallback: string;
  /** Post-session continuity win-lever card shown when finishing under an overlay or home-gym re-entry. */
  continuity?: SessionContinuitySummary;
}

export const WORKOUT_SUMMARY_SYSTEM_PROMPT =
  'You are the pragmatic, observant strength coach in the athlete\'s pocket right after a workout. ' +
  'Write two crisp sentences (under 200 characters total) speaking as "you", using only the facts given: first, the standout lift or milestone today; ' +
  'second, what this moved on their goals. Earned, understated pride—no hype, greetings, lists, or percentages. ' +
  'Do not mention total volume or number of sets. Never say how they felt or judge their effort. ' +
  'Keep each figure tied to what its fact measures (a gain across several workouts is not a gain today). Do not use any number not in the facts. ' +
  buildSummaryVoiceGuidelines('workout_summary');


/**
 * The workout's personal bests: for each exercise, the best of the sets that were celebrated when
 * they were logged (`celebratedSetIds`, set by the same rule as the in-workout message), so this
 * screen and those messages can never disagree.
 */
export function personalBestsIn(finished: WorkoutSession): FinishPersonalBest[] {
  const celebrated = new Set(finished.celebratedSetIds ?? []);
  const bests: FinishPersonalBest[] = [];
  for (const ex of finished.exercises) {
    const sets = ex.sets.filter((st) => celebrated.has(st.id) && st.completed && (st.actualReps ?? 0) > 0);
    if (!sets.length) continue;
    const weight = (st: (typeof sets)[number]) => setWeightKg(st);
    const best = sets.reduce((a, b) => (weight(b) > weight(a) || (weight(b) === weight(a) && (b.actualReps ?? 0) > (a.actualReps ?? 0)) ? b : a));
    bests.push({ exerciseName: ex.name, weightKg: weight(best), reps: best.actualReps ?? 0, isBodyweight: weight(best) <= 0 });
  }
  return bests;
}

/** The heaviest working set of an exercise the last time it was done, in kg; 0 when never. */
function lastTopWeightKg(exerciseId: string, before: WorkoutSession[]): number {
  const previous = [...before]
    .sort((x, y) => (x.completedAt || x.date).localeCompare(y.completedAt || y.date))
    .map((w) => w.exercises.find((e) => e.exerciseId === exerciseId && e.sets.some(isDone)))
    .filter((e): e is NonNullable<typeof e> => Boolean(e))
    .pop();
  return previous ? Math.max(...previous.sets.filter(isDone).map((s) => setWeightKg(s))) : 0;
}

/** Lifts whose heaviest set today beat the heaviest last time: the same test as each lift's own "moved up" line. */
function liftsHeavierThanLastTime(finished: WorkoutSession, before: WorkoutSession[]): string[] {
  return finished.exercises
    .filter((ex) => {
      const last = lastTopWeightKg(ex.exerciseId, before);
      return last > 0 && Math.max(0, ...ex.sets.filter(isDone).map((s) => setWeightKg(s))) > last + 0.01;
    })
    .map((ex) => ex.name);
}

function describeGoal(g: GoalProgress, formatWeight: (kg: number) => string): string {
  const standing = describeGoalStanding(g.goal, formatWeight);
  if (g.kind === 'process') return g.status === 'reached' ? `${g.title}: done, ${standing}` : `${g.title}: ${standing}`;
  if (g.goal.measure.type === 'target') {
    const m = g.goal.measure;
    const target = m.metric === 'weight' ? formatWeight(m.target) : `${m.target} reps`;
    return g.status === 'reached' ? `${m.exerciseName} reached ${target}` : `${m.exerciseName} is at ${standing}`;
  }
  const [movement, level] = g.title.split(': ');
  return g.status === 'reached' ? `${movement} reached ${level}` : `${movement} is at ${standing} for ${level}`;
}

export function buildWorkoutFinish(input: WorkoutFinishInput): WorkoutFinish | null {
  const now = input.now ?? Date.now();
  const before = input.workouts.filter((w) => w.id !== input.finished.id && w.completed);
  const finished: WorkoutSession = {
    ...input.finished,
    completed: true,
    completedAt: input.finished.completedAt ?? new Date(now).toISOString(),
  };
  const after = [...before, finished];
  const hasWeighIn = input.biometrics.some((b) => (b.bodyweightKg || 0) > 0);
  const bodyweightKg = hasWeighIn ? input.bodyweightKg : undefined;

  // The graph of the history *with* this workout, before the app saves it (the app's own graph does not
  // have it yet), so the report reads the same derived facts the tabs will show once it is saved.
  const knowledgeGraph = knowledgeGraphFor(
    undefined,
    after,
    input.biometrics,
    input.exerciseCatalog,
    input.profile,
    calculateWeeklyMuscleVolume(after, input.exerciseCatalog),
    input.activities ?? []
  );
  const report = buildSessionProgressReport({
    workouts: after,
    exerciseCatalog: input.exerciseCatalog,
    knowledgeGraph,
    bodyweightKg,
    biometrics: input.biometrics,
    gender: input.profile.gender,
    age: standardsAge(input.profile),
    now,
  });
  if (!report) return null;

  const goalsInput = { profile: input.profile, activities: input.activities, biometrics: input.biometrics, bodyweightKg, now };
  const goalsBefore = buildAthleteGoals({ ...goalsInput, workouts: before });
  // Before and after are built the same way and at the same moment, so only the workout differs.
  const goals = buildAthleteGoals({ ...goalsInput, workouts: after });
  const goalProgress = goalsProgressedBy(goalsBefore, goals);

  const { firstTimeExercises } = report;
  const records = personalBestsIn(finished);
  const trainedCount = report.session.exerciseCount;
  const allNew = trainedCount > 0 && firstTimeExercises.length === trainedCount;
  // A goal the athlete set themselves leads when several are reached in one workout.
  const reachedOutcomes = goalProgress.filter((g) => g.kind === 'outcome' && g.status === 'reached');
  const outcomeReached = reachedOutcomes.find((g) => g.goal.id.startsWith(CUSTOM_GOAL_PREFIX)) ?? reachedOutcomes[0];
  const processGoal = goalProgress.find((g) => g.kind === 'process');

  const reachedLabel =
    outcomeReached?.goal.measure.type === 'target'
      ? outcomeReached.goal.measure.metric === 'weight'
        ? input.formatWeight(outcomeReached.goal.measure.target)
        : `${outcomeReached.goal.measure.target} reps`
      : outcomeReached?.title.split(': ')[1] ?? outcomeReached?.title;

  const headline = outcomeReached
    ? `${reachedLabel} reached`
    : records.length > 0
    ? plural(records.length, 'personal best')
    : processGoal?.status === 'reached'
    ? `${processGoal.goal.target} sessions this week`
    : allNew
    ? 'Starting point set'
    : 'Session logged';

  // The summary says what moved without restating the set figures on the cards beside it.
  const facts: string[] = [`Workout finished: ${report.session.name}.`];
  const sentences: string[] = [];
  if (records.length > 0) {
    const names = records.map((r) => r.exerciseName);
    facts.push(`Lifts that beat their previous best today (${records.length}): ${listAnd(names)}.`);
    const more = names.length - 2;
    sentences.push(
      names.length === 1
        ? `${names[0]} beat its previous best today.`
        : `${names.length} lifts beat their best: ${more > 0 ? `${names[0]}, ${names[1]} and ${more} more` : listAnd(names)}.`
    );
  } else if (allNew) {
    facts.push('Every exercise today was logged for the first time, so these sets are the starting point.');
    sentences.push('Every lift today sets your starting point, so next time you have targets to beat.');
  } else {
    const heavier = liftsHeavierThanLastTime(finished, before);
    if (heavier.length > 0) {
      facts.push(`Lifts that went up in weight today (${heavier.length}): ${listAnd(heavier)}.`);
      const more = heavier.length - 2;
      sentences.push(`${more > 0 ? `${heavier[0]}, ${heavier[1]} and ${more} more` : listAnd(heavier)} went up in weight today.`);
    } else {
      facts.push('No personal bests today, and no lift went up in weight.');
      sentences.push('No lift went up in weight today; your next targets come from the reps you logged.');
    }
  }
  // The longer view on one lift: its estimated max since the first session on it (concrete load).
  const climbing = [...report.trends]
    .map((t) => ({ ...t, gainKg: Math.round((t.latestE1rmKg - t.firstE1rmKg) * 10) / 10 }))
    .filter((t) => t.gainKg >= 0.1)
    .sort((x, y) => y.gainKg - x.gainKg)[0];
  const trendSentence = climbing
    ? `${climbing.exerciseName} estimated max${climbing.includesBodyweight ? ' (bodyweight + added weight)' : ''} climbed to ${input.formatWeight(climbing.latestE1rmKg)} (+${input.formatWeight(climbing.gainKg)} across ${climbing.sessions} sessions).`
    : '';
  if (trendSentence) facts.push(trendSentence);
  if (firstTimeExercises.length > 0 && !allNew) {
    facts.push(`Logged for the first time: ${listAnd(firstTimeExercises)}.`);
  }
  for (const g of goalProgress) facts.push(`Goal ${g.status}: ${describeGoal(g, input.formatWeight)}.`);
  const outcomes = goalProgress.filter((g) => g.kind === 'outcome');
  if (outcomes.length > 0) sentences.push(`${describeGoal(outcomeReached ?? outcomes[0], input.formatWeight)}.`);
  else if (trendSentence && sentences[0].length + trendSentence.length <= 210) sentences.push(trendSentence);
  if (processGoal) {
    sentences.push(
      processGoal.status === 'reached'
        ? `All ${processGoal.goal.target} workouts done this week.`
        : `${processGoal.goal.current} of ${processGoal.goal.target} workouts done this week.`
    );
  }

  const weeklyTargetsByMuscle: Record<string, { min: number; max: number }> = {};
  for (const mp of knowledgeGraph.muscleProfiles) {
    weeklyTargetsByMuscle[mp.muscleKey] = {
      min: mp.personalizedMav[0],
      max: mp.personalizedMav[1],
    };
  }
  const continuity = buildSessionContinuitySummary({
    session: finished,
    allWorkouts: after,
    exerciseCatalog: input.exerciseCatalog,
    weeklyTargetsByMuscle,
  });

  return { report, personalBests: records, goals, goalProgress, headline, facts, fallback: sentenceCaseNamesInProse(sentences.join(' '), finished.exercises.map((e) => e.name)), continuity };
}

export function buildWorkoutSummaryPrompt(finish: Pick<WorkoutFinish, 'facts'>): string {
  return `Facts:\n${finish.facts.map((f) => `- ${f}`).join('\n')}\n\nWrite the summary.`;
}

const NUMBER = /\d+(?:\.\d+)?/g;

/** The cleaned summary, or why it can't be shown (in words the model can act on in a second try). */
export function checkWorkoutSummary(
  answer: string | null,
  finish: Pick<WorkoutFinish, 'facts'>
): { text: string; problem?: undefined } | { text?: undefined; problem: string } {
  if (!answer) return { problem: 'it was empty' };
  const text = normalizeSummaryVoice(answer, {
    prefixPattern: /^\s*(summary|message|note)\s*:\s*/i,
  });
  if (text.length < 40) return { problem: 'it was too short' };
  if (text.length > 240) return { problem: 'it was too long; write two crisp sentences under 240 characters' };
  if ((text.match(/[.!?](\s|$)/g) || []).length > 3) return { problem: 'it had too many sentences; write two' };
  const selfProblem = summaryClaimProblem(text, ['self_reference']);
  if (selfProblem) return { problem: selfProblem };
  const qa = runReadAloudQaGate(text);
  if (!qa.passed) {
    return { problem: `it failed the coaching voice gate (${(qa.violations[0] || 'hype, cliché, or judgmental wording').toLowerCase()})` };
  }
  const voiceProblem = checkSummaryVoiceGuidelines(text);
  if (voiceProblem) return { problem: voiceProblem };
  if (/\d\s*%|\bpercent/i.test(text)) return { problem: 'it used a percentage; use the figures as given' };
  const feltProblem = summaryClaimProblem(text, ['felt']);
  if (feltProblem) return { problem: feltProblem };
  if (/\b(volume|tonnage|\d+\s+(working\s+|hard\s+)?sets?)\b/i.test(text)) return { problem: 'it mentioned volume or a number of sets, which are shown beside it' };
  const allFacts = finish.facts.join(' ');
  // A gain measured across several sessions must not be reported as today's gain.
  const acrossSessions = /up \+(\d+(?:\.\d+)?) [a-z]+ across \d+ sessions/.exec(allFacts)?.[1];
  if (acrossSessions) {
    const sentence = text.split(/(?<=[.!?])\s+/).find((part) => part.includes(acrossSessions) && /\b(today|this session|this workout)\b/i.test(part) && !/\bacross\b|\bsessions\b|\bsince\b|\bover\b/i.test(part));
    if (sentence) return { problem: `it said the ${acrossSessions} gain happened today, but it is across several sessions` };
  }
  // Errors the real on-device model made when rewording these facts.
  // The facts never compare today with the session before it.
  if (/\b(previous|last|prior) (session|workout|measurement|time|week)\b/i.test(text)) return { problem: 'it compared today with the previous session, which the facts do not do' };
  // Only a goal the facts mark as reached may be called met.
  if (!/Goal reached/.test(allFacts) && /\b(fulfil\w*|meets?|met|achiev\w*|maintain\w*|hit\w*|secur\w*|ensur\w*)\b[^.!?]*\b(target|goal|schedule|frequency|plan|week)\b|\b(target|goal|schedule|frequency)\b[^.!?]*\b(is|was|been) (met|reached|achieved|fulfilled|maintained)\b/i.test(text)) {
    return { problem: 'it said a goal or the week was met, but the facts only show progress toward it' };
  }
  // An estimated max is an estimate, not a weight lifted today.
  const estimate = /estimated max is now (\d+(?:\.\d+)?)/.exec(allFacts)?.[1];
  if (estimate) {
    const loose = text.split(/(?<=[.!?])\s+/).find((part) => part.includes(estimate) && !/\bestimat/i.test(part));
    if (loose) return { problem: `it gave ${estimate} without saying it is an estimated max` };
  }
  const allowed = new Set(allFacts.match(NUMBER) || []);
  const strange = (text.match(NUMBER) || []).find((n) => !allowed.has(n));
  if (strange) return { problem: `it used the number ${strange}, which is not in the facts` };
  const spelled = spelledNumberNotInFacts(text, finish.facts);
  if (spelled) return { problem: `it used the number "${spelled}", which is not in the facts` };
  const wrongUnit = mismatchedWeightUnit(text, finish.facts);
  if (wrongUnit) return { problem: `it used the weight unit "${wrongUnit}", which does not match the facts` };
  const mislabelled = mislabelledFigure(text, finish.facts);
  if (mislabelled) return { problem: `it said "${mislabelled}", but the facts count that figure in something else` };
  if (/\b(personal best|PR|record)s?\b/i.test(text) && !/beat their previous best|personal bests?/i.test(allFacts)) return { problem: 'it mentioned a personal best the facts do not show' };
  const claimProblem = summaryClaimProblem(text, ['hype', 'unearned_praise']);
  if (claimProblem) return { problem: claimProblem };
  return { text };
}

/**
 * Whether the on-device / Flash model is asked to phrase the workout summary from checked facts.
 * The deterministic fact-based fallback stays immediately ready if no model responds or a reply
 * fails the numeric/factual checks.
 */
export const WORKOUT_SUMMARY_USES_MODEL = true;

/** Asks the on-device model for the summary. Null when no model is ready or its answers fail the checks. */
export async function generateWorkoutSummary(
  finish: Pick<WorkoutFinish, 'facts'>,
  prompt: typeof promptOnDeviceModel = promptOnDeviceModel,
  attempts = 2
): Promise<string | null> {
  const isLive = prompt === promptOnDeviceModel;
  if (!WORKOUT_SUMMARY_USES_MODEL && isLive) return null;
  const key = summaryKey(finish);
  const rejectKey = `workout:${key}`;
  if (isLive) {
    const cached = getCachedWorkoutSummary(finish);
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
          ? `${buildWorkoutSummaryPrompt(finish)}\n(Your last summary could not be used because ${problem}. Write it again.)`
          : buildWorkoutSummaryPrompt(finish);
        const answer = await prompt(WORKOUT_SUMMARY_SYSTEM_PROMPT, request, { stateless: true, maxTokens: 120, timeoutMs: 30_000 });
        if (answer === null) return null;
        sawModelAnswer = true;
        const checked = checkWorkoutSummary(answer, finish);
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
    return coalesceAiGeneration(rejectKey, run, (text) => cacheWorkoutSummary(finish, text));
  }
  return run();
}

// A written summary is kept on the device, keyed by its facts, so the finish screen and the
// Workout tab show the same words and the model writes each one once.
const SUMMARY_CACHE_KEY = 'treise_workout_summary_v1';
const MAX_CACHED_SUMMARIES = 8;

function summaryKey(finish: Pick<WorkoutFinish, 'facts'>): string {
  const text = `${WORKOUT_SUMMARY_SYSTEM_PROMPT}\n${finish.facts.join('\n')}`;
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/** The written summary saved for these facts, if it still passes the checks. */
export function getCachedWorkoutSummary(finish: Pick<WorkoutFinish, 'facts'>): string | null {
  const hit = readCachedAiText(SUMMARY_CACHE_KEY, summaryKey(finish));
  const checked = typeof hit === 'string' ? checkWorkoutSummary(hit, finish) : null;
  return checked && checked.problem === undefined ? checked.text : null;
}

export function cacheWorkoutSummary(finish: Pick<WorkoutFinish, 'facts'>, summary: string): void {
  writeCachedAiText(SUMMARY_CACHE_KEY, summaryKey(finish), summary, MAX_CACHED_SUMMARIES);
}

/** One exercise from a finished workout, as the Workout tab shows it afterwards. */
export interface CompletedExerciseSummary {
  /** The exercise's id within the session (unique on the page). */
  id: string;
  /** Catalog exercise id (for canonical ExerciseDetailModal drill-in). */
  exerciseId: string;
  exerciseName: string;
  /** The superset eyebrow, e.g. "Superset A1", when the exercise is part of one. */
  superset?: string;
  isPersonalBest: boolean;
  /** Athlete session note logged on this exercise block, if any. */
  athleteNotes?: string;
  /** [where this lift now stands, what today's session did]. */
  lines: [string, string];
  /** Estimated max per session, oldest first, ending with today's. Empty for timed work. */
  history: ExerciseInsight['history'];
  /** Planks, carries and conditioning have no estimated max to chart. */
  timed: boolean;
}

/**
 * A written summary and progress history for each exercise done in a finished workout.
 * Line 1 is the same trajectory sentence the exercise card uses, now including today. Line 2 says
 * what today did against the previous session, in concrete load, never a percentage.
 */
export function buildCompletedExerciseSummaries(input: {
  finished: WorkoutSession;
  /** Saved workouts including the finished one. */
  workouts: WorkoutSession[];
  bodyweightKg?: number;
  biometrics?: BiometricLog[];
  formatWeight: (kg: number) => string;
}): CompletedExerciseSummary[] {
  const { finished, formatWeight } = input;
  const bests = new Set(personalBestsIn(finished).map((b) => b.exerciseName));
  const summaries: CompletedExerciseSummary[] = [];
  finished.exercises.forEach((ex, index) => {
    const sets = ex.sets.filter(isDone);
    if (!sets.length) return;
    const timed = Boolean(ex.durationSeconds || ex.durationMinutesRange);
    const insight = buildExerciseInsight(ex, input.workouts, 'Normal', input.bodyweightKg ?? 0, 12, formatWeight, input.biometrics);
    const history = insight.history;
    const weight = (st: (typeof sets)[number]) => setWeightKg(st);
    const secOf = (st: (typeof sets)[number]) =>
      st.actualDurationSeconds ??
      st.targetDurationSeconds ??
      ((st.actualReps ?? 0) > 5 && ex.repTargetType === 'duration' ? st.actualReps ?? 0 : ex.durationSeconds ?? 0);
    const top = sets.reduce((a, b) => (weight(b) > weight(a) || (weight(b) === weight(a) && (b.actualReps ?? 0) > (a.actualReps ?? 0)) ? b : a));
    const bestSec = timed ? sets.reduce((m, s) => Math.max(m, secOf(s)), 0) : 0;
    const topSet = timed
      ? `${bestSec > 0 ? `${bestSec}s` : ex.tempo || 'Timed'}`
      : weight(top) > 0
      ? `${formatWeight(weight(top))} × ${top.actualReps}`
      : `${top.actualReps} reps`;
    const isPersonalBest = bests.has(ex.name);

    let line2: string;
    if (timed) {
      line2 = `Today's ${sets.length === 1 ? 'round is' : `${sets.length} rounds are`} logged and count toward your work capacity.`;
    } else if (history.length <= 1) {
      line2 = `Your starting point is ${topSet}; the next session has something to beat.`;
    } else {
      const val = (h: ExerciseInsight['history'][number]) => h.value ?? h.e1rmKg;
      const change = Math.round((val(history[history.length - 1]) - val(history[history.length - 2])) * 10) / 10;
      // The heaviest working set the last time this exercise was done.
      const previousTop = lastTopWeightKg(ex.exerciseId, input.workouts.filter((w) => w.completed && w.id !== finished.id));
      if (insight.metric === 'reps') {
        const repWord = Math.abs(change) === 1 ? 'rep' : 'reps';
        if (isPersonalBest) {
          line2 =
            change > 0
              ? `Today set a new best at ${topSet}, adding ${change} ${repWord} since last session.`
              : `Today set a new best at ${topSet}.`;
        } else if (change > 0) {
          line2 = `Today added ${change} ${repWord} since last session, with a top set of ${topSet}.`;
        } else if (change < 0) {
          line2 = `Today's top set was ${topSet}, under last session; your next targets are set from what you logged.`;
        } else {
          line2 = `Today matched last session with a top set of ${topSet}.`;
        }
      } else if (insight.metric === 'added_kg') {
        if (isPersonalBest) {
          line2 =
            change > 0
              ? `Today set a new best at ${topSet}, adding ${formatWeight(change)} to your top added weight since last session.`
              : `Today set a new best at ${topSet}.`;
        } else if (change > 0) {
          line2 = `Today added ${formatWeight(change)} to your top added weight since last session, with a top set of ${topSet}.`;
        } else if (change < 0) {
          line2 = `Today's top set was ${topSet}, under last session; your next targets are set from what you logged.`;
        } else {
          line2 = `Today matched last session with a top set of ${topSet}.`;
        }
      } else {
        const bwTag = insight.includesBodyweight ? ' (bodyweight + added weight)' : '';
        if (isPersonalBest) {
          line2 =
            change > 0
              ? `Today set a new best at ${topSet}, adding ${formatWeight(change)} to your estimated max${bwTag} since last session.`
              : `Today set a new best at ${topSet}.`;
        } else if (previousTop > 0 && weight(top) > previousTop + 0.01) {
          // A heavier weight starts again at the bottom of the rep range: that is the plan working.
          line2 = `Today moved up to ${formatWeight(weight(top))} for ${top.actualReps} reps; the reps build back up from here.`;
        } else if (change > 0) {
          line2 = `Today added ${formatWeight(change)} to your estimated max${bwTag} since last session, with a top set of ${topSet}.`;
        } else if (change < 0) {
          line2 = `Today's top set was ${topSet}, under last session; your next targets are set from what you logged.`;
        } else {
          line2 = `Today matched last session with a top set of ${topSet}.`;
        }
      }
    }
    summaries.push({
      id: ex.id,
      exerciseId: ex.exerciseId,
      exerciseName: ex.name,
      ...(supersetLabel(ex.orderCode) ? { superset: supersetLabel(ex.orderCode)! } : {}),
      isPersonalBest,
      ...(ex.athleteNotes?.trim() ? { athleteNotes: ex.athleteNotes.trim() } : {}),
      lines: [insight.lines[0], line2],
      history,
      timed,
    });
  });
  return summaries;
}
