import type { AthleteKnowledgeGraph } from '../engine/knowledgeGraph';
/**
 * What the coach says first, and the suggestions under it, depending on where it was opened: in a
 * workout, on the Program page, on Progress, or on a goal. Built only from the athlete's plan and
 * log, with the same functions the pages use, so the opening line never disagrees with the screen.
 * Each suggestion either sends a message the coach answers from data, or starts one for the
 * athlete to finish ("Set a goal of …").
 */
import { ActivityLog } from '../engine/activeDays';
import { evaluateSessionRecovery, formatReadyTime, getWorkoutCompletedAt, MUSCLE_FRIENDLY_NAMES, LOW_RECOVERY_ADVICE_SHORT, LOW_RECOVERY_COACH_PROMPT, LOW_RECOVERY_OPTION_LABEL } from '../engine/recovery';
import { isTimedExercise, usesOneDumbbell } from '../engine/e1rm';
import { BiometricLog, ExerciseDefinition, ExerciseSession, ReadinessState, UserProfile, WorkoutSession, WorkoutSet, isWhoopConfigured } from '../engine/types';
import { calculateSessionTonnage } from '../engine/wci';
import { formatShortDate, formatWorkoutDate, localDateString } from '../utils/date';
import { GOAL_DISPLAY_NAME } from '../utils/goalNames';
import { WeightUnit, formatPreciseWeight, formatWeight } from '../utils/units';
import { AthleteGoal, CHOSEN_GOAL_ID, WEEKLY_GOAL_ID, buildAthleteGoals, buildActivePlanGoalStory, describeGoalStanding } from './athleteGoals';
import { planPosition } from './coachAnswers';
import { knowledgeGraphFor } from '../engine/knowledgeGraph';
import { closestStrengthGoal } from './progressOverview';
import { availableProgressWidgets, resolveVisibleProgressWidgets } from './progressWidgets';
import { BODY_MEASUREMENT_SITES } from './renphoBluetooth';
import { detectCoachInterventions } from './coachInterventions';
import { isWorkingSet as isWorking } from '../engine/sets';
import { describePlanWeek, planWorkoutLabel } from '../engine/muscleBuildingProgram';
import { formatSentenceCase, listAnd, sentenceCaseNamesInProse } from '../utils/typography';

/** Where the coach was opened. */
export interface CoachPlace {
  tab: 'train' | 'program' | 'analytics' | 'nutrition';
  /** On Progress: the goal whose detail is open, or the screen that is open. */
  goalId?: string;
  detail?:
    | 'bests'
    | 'lifetime'
    | 'recent'
    | 'steps'
    | 'whoop'
    | 'weight'
    | 'measurements'
    | 'muscles'
    | 'composition'
    | 'standards'
    | 'goals'
    | 'widgets';
  /** Optional exercise currently inspected (e.g. from ExerciseDetailModal). */
  exerciseId?: string;
}

/** Human-readable context pill label + tailored composer placeholder for the chat header & input. */
export function describeCoachPlace(
  place: CoachPlace | undefined,
  activeWorkout?: WorkoutSession,
  exerciseCatalog: ExerciseDefinition[] = []
): { label: string; placeholder: string } {
  if (!place || place.tab === 'train') {
    if (place?.exerciseId) {
      const ex =
        activeWorkout?.exercises.find((e) => e.exerciseId === place.exerciseId || e.id === place.exerciseId) ??
        exerciseCatalog.find((d) => d.id === place.exerciseId);
      const shortName = ex ? ex.name : 'Exercise';
      return {
        label: `Workout · ${shortName}`,
        placeholder: `Ask about ${shortName}, log a set, or swap…`,
      };
    }
    return {
      label: activeWorkout?.name ? `Workout · ${activeWorkout.name}` : 'Workout',
      placeholder: 'Log a set, swap an exercise, or ask why…',
    };
  }
  if (place.tab === 'program') {
    return {
      label: 'Program',
      placeholder: 'Swap across program, schedule a week, or rebalance…',
    };
  }
  if (place.tab === 'nutrition') {
    return { label: 'Nutrition', placeholder: 'Say what you ate, or ask what’s left…' };
  }
  if (place.goalId) {
    return {
      label: 'Progress · Goal',
      placeholder: 'Change this target, add a goal, or check pace…',
    };
  }
  const detailLabels: Record<NonNullable<CoachPlace['detail']>, { label: string; placeholder: string }> = {
    composition: { label: 'Progress · Composition', placeholder: 'Ask about fat vs lean mass, or log weight/BF%…' },
    measurements: { label: 'Progress · Measurements', placeholder: 'Log a tape site (e.g. "Log waist 82 cm") or check trends…' },
    muscles: { label: 'Progress · Muscle groups', placeholder: 'Ask how a muscle is progressing, or which needs more sets…' },
    weight: { label: 'Progress · Body Weight', placeholder: 'Log today’s weight or check your weekly trend…' },
    standards: { label: 'Progress · Strength', placeholder: 'Ask about strength tiers, balance, or rebalance plan…' },
    goals: { label: 'Progress · Goals', placeholder: 'Set a lift, steps, or weekly sessions goal…' },
    widgets: { label: 'Tracking cards', placeholder: 'Add or remove a tracking card…' },
    steps: { label: 'Progress · Steps', placeholder: 'Log steps, check your average, or set a target…' },
    whoop: { label: 'Progress · Recovery', placeholder: 'Ask about HRV, strain, or today’s readiness…' },
    bests: { label: 'Progress · Bests', placeholder: 'Ask about your best lifts or estimated maxes…' },
    recent: { label: 'Progress · Recent', placeholder: 'Ask about your last session, tonnage, or progression…' },
    lifetime: { label: 'Progress · Lifetime', placeholder: 'Ask about your total sessions, volume, or streak…' },
  };
  if (place.detail && detailLabels[place.detail]) {
    return detailLabels[place.detail];
  }
  return {
    label: 'Progress',
    placeholder: 'Ask about strength, composition, goals, or log data…',
  };
}

export interface CoachHook {
  label: string;
  text: string;
  /** Puts the text in the message box for the athlete to finish, instead of sending it. */
  fill?: boolean;
  /** Opens the camera for a photo of food, instead of sending text. */
  photo?: boolean;
}

export interface CoachOpening {
  /** Which situation this is, e.g. 'workout-active', 'goal-weekly'. */
  id: string;
  /** Complete opening message shown by the coach when the chat opens. */
  line: string;
  /** High-likelihood contextual next-action hooks surfaced in the chat. */
  hooks: CoachHook[];
}

export interface CoachOpeningInput {
  place: CoachPlace;
  /** The app's graph, so the opening reads the same facts as the screens. */
  knowledgeGraph?: AthleteKnowledgeGraph;
  profile: UserProfile;
  activeWorkout: WorkoutSession;
  workouts: WorkoutSession[];
  activities?: ActivityLog[];
  biometrics: BiometricLog[];
  exerciseCatalog: ExerciseDefinition[];
  readinessState: ReadinessState;
  bodyweightEmaKg: number;
  /** Today's food in words (describeFoodDay), only where Nutrition shows. */
  foodToday?: string;
  now?: number;
}

const KIT_WORD: Record<string, string> = { barbell: 'barbell is', dumbbell: 'dumbbells are', cable: 'cables are', machine: 'machine is' };
const KIT_LABEL: Record<string, string> = { barbell: 'Barbell taken', dumbbell: 'Dumbbells taken', cable: 'Cables taken', machine: 'Machine taken' };

function composeCoachOpening(params: { id: string; context: string; hooks: CoachHook[] }): CoachOpening {
  const { id, context, hooks } = params;
  // Leads with what matters now; the next steps are the hooks under it, never a question listing them.
  const line = context.trim();
  // Names inside a sentence as people write them ("Why is my barbell bench press weight…").
  const caseNames = (text: string) => sentenceCaseNamesInProse(text, text.match(/\b(?:[A-Z][a-z]+(?:-[A-Z]?[a-z]+)?\s+){1,5}[A-Z][a-z()]+\)?(?!\s+—|\w)/g) ?? []);
  return {
    id,
    line: caseNames(line.charAt(0).toUpperCase() + line.slice(1)),
    hooks: hooks.slice(0, 3).map((h) => ({ ...h, text: caseNames(h.text) })),
  };
}

function workoutOpening(input: CoachOpeningInput, unit: WeightUnit): CoachOpening {
  const { activeWorkout, workouts, exerciseCatalog, place, readinessState } = input;
  const now = input.now ?? Date.now();
  const todayStr = localDateString(new Date(now));

  const formatSetTarget = (ex: ExerciseSession, set: WorkoutSet) => {
    if (isTimedExercise(ex)) {
      const secs = set.targetDurationSeconds ?? ex.durationSeconds ?? 45;
      return set.targetWeightKg > 0
        ? `${secs}s hold at ${formatWeight(set.targetWeightKg, unit)}${ex.equipment === 'dumbbell' && !usesOneDumbbell(ex) ? ' each' : ''}`
        : `${secs}s hold`;
    }
    return set.targetWeightKg > 0
      ? `${set.targetReps} reps at ${formatWeight(set.targetWeightKg, unit)}${ex.equipment === 'dumbbell' && !usesOneDumbbell(ex) ? ' each' : ''}`
      : `${set.targetReps} reps`;
  };

  if (place.exerciseId) {
    const target = activeWorkout.exercises.find((e) => e.exerciseId === place.exerciseId || e.id === place.exerciseId);
    if (target) {
      const workingEx = target.sets.filter(isWorking);
      const firstWorking = workingEx[0];
      const nextUnfinished = workingEx.find((s) => !s.completed) ?? firstWorking;
      const targetLine = firstWorking
        ? `${workingEx.length} sets × ${formatSetTarget(target, firstWorking)}`
        : `${target.sets.length} sets`;
      const prefilledSetLog =
        nextUnfinished && !isTimedExercise(target) && nextUnfinished.targetWeightKg > 0
          ? `Log ${formatWeight(nextUnfinished.targetWeightKg, unit)} × ${nextUnfinished.targetReps} with ${nextUnfinished.targetRir ?? 2} in the tank on ${target.name}`
          : `Log `;
      const hooks: CoachHook[] = [
        { label: 'How do I do it?', text: `How do I do the ${target.name.toLowerCase()}?` },
        { label: 'Why this weight?', text: `Why is my ${target.name.toLowerCase()} weight set to this?` },
        { label: 'Swap today only', text: `I want to swap ${target.name}` },
        { label: 'Swap in program', text: `Swap ${target.name} across my whole program` },
        { label: 'Log a set', text: prefilledSetLog, fill: true },
      ];
      const interventions = detectCoachInterventions({
        knowledgeGraph: input.knowledgeGraph,
        profile: input.profile,
        activeWorkout,
        workouts,
        biometrics: input.biometrics,
        exerciseCatalog,
        bodyweightEmaKg: input.bodyweightEmaKg,
        readinessState,
        activities: input.activities,
      });
      const matching = interventions.find((i) => i.exerciseId === target.exerciseId || i.pillar === target.pillar);
      if (matching) {
        hooks.unshift({ label: matching.ctaLabel, text: matching.coachPrompt });
      }
      return composeCoachOpening({
        id: 'workout-exercise',
        context: `${target.name} today: ${targetLine}.`,
        hooks,
      });
    }
  }

  const working = activeWorkout.exercises.flatMap((ex) => ex.sets.filter(isWorking));
  const done = working.filter((s) => s.completed).length;

  if (done > 0) {
    // In a session: the exercise the athlete is on.
    const current = activeWorkout.exercises.find((ex) => ex.sets.some((s) => isWorking(s) && !s.completed));
    if (!current) {
      return composeCoachOpening({
        id: 'workout-all-sets-done',
        context: `every set of ${activeWorkout.name} is ticked.`,
        hooks: [
          { label: 'Am I getting stronger?', text: 'Am I getting stronger?' },
          { label: "What's next?", text: "What's next?" },
          { label: 'Last session tonnage', text: 'What was my tonnage last workout?' },
          { label: "Log today's weight", text: 'Log weight ', fill: true },
        ],
      });
    }
    const nextSet = current.sets.find((s) => isWorking(s) && !s.completed)!;
    const prefilledActiveSet =
      !isTimedExercise(current) && nextSet.targetWeightKg > 0
        ? `Log ${formatWeight(nextSet.targetWeightKg, unit)} × ${nextSet.targetReps} with ${nextSet.targetRir ?? 2} in the tank on ${current.name}`
        : `Log `;
    const hooks: CoachHook[] = [{ label: 'Swap this exercise', text: `I want to swap ${current.name}` }];
    if (KIT_WORD[current.equipment]) hooks.push({ label: KIT_LABEL[current.equipment], text: `The ${KIT_WORD[current.equipment]} taken` });
    hooks.push(
      { label: 'Log this set', text: prefilledActiveSet, fill: true },
      { label: 'Short on time', text: "I'm short on time today" },
      { label: 'How do I do it?', text: `How do I do the ${current.name.toLowerCase()}?` },
      { label: 'Rest times', text: 'How long should I rest?' }
    );
    return composeCoachOpening({
      id: 'workout-active',
      context: `You're ${done} of ${working.length} sets into ${activeWorkout.name}. Next is ${current.name}: ${formatSetTarget(current, nextSet)}.`,
      hooks,
    });
  }

  // Rest day explicitly logged (queued workout moved to tomorrow or later)
  if (activeWorkout.date && activeWorkout.date > todayStr && !activeWorkout.completed) {
    return composeCoachOpening({
      id: 'workout-rest-day',
      context: `Rest day logged for today. ${activeWorkout.name} is queued for ${formatWorkoutDate(activeWorkout.date)} and your streak is protected.`,
      hooks: [
        { label: 'Can I do cardio?', text: 'Should I do cardio today?' },
        { label: 'Log an active day', text: 'Log 30 min ', fill: true },
        { label: "What's next?", text: "What's next?" },
        { label: 'How am I doing?', text: 'How am I doing?' },
      ],
    });
  }

  const gate = evaluateSessionRecovery(activeWorkout, workouts, exerciseCatalog, now, readinessState);
  const when = gate.readyAt ? formatReadyTime(gate.readyAt, now) : 'soon';
  if (gate.trainedToday) {
    const last = workouts.filter((w) => w.completed).sort((a, b) => getWorkoutCompletedAt(a) - getWorkoutCompletedAt(b)).pop();
    return composeCoachOpening({
      id: 'workout-finished',
      context: `${last?.name ?? "Today's workout"} is logged for today. ${activeWorkout.name} will be ready ${when}.`,
      hooks: [
        { label: 'How did today go?', text: 'What did I do last workout?' },
        { label: 'Last session tonnage', text: 'What was my tonnage last workout?' },
        { label: 'Am I getting stronger?', text: 'Am I getting stronger?' },
        { label: "What's next?", text: "What's next?" },
        { label: "Log today's weight", text: 'Log weight ', fill: true },
      ],
    });
  }
  if (!gate.isReady && !activeWorkout.recoveryOverride) {
    return composeCoachOpening({
      id: 'workout-resting',
      // Muscles recover, not workouts: the same muscles the Workout tab's advisory names.
      context: `${activeWorkout.name} works muscles still recovering from your last workout${
        gate.limitingMuscles.length > 0 ? ` (${listAnd(gate.limitingMuscles.slice(0, 2).map((m) => MUSCLE_FRIENDLY_NAMES[m.muscle].toLowerCase()))})` : ''
      }, with full recovery ${when}. You can still train today.`,
      hooks: [
        { label: 'Should I train today?', text: 'Should I train today?' },
        { label: 'Can I do cardio?', text: 'Should I do cardio today?' },
        { label: 'Log an active day', text: 'Log 30 min ', fill: true },
        { label: 'Train anyway', text: 'Train anyway today' },
      ],
    });
  }
  const first = activeWorkout.exercises[0];
  const kit = activeWorkout.exercises.map((ex) => ex.equipment).find((e) => KIT_WORD[e]);
  const isAmber = readinessState === 'Amber Shield';
  const highInterventions = detectCoachInterventions({
    knowledgeGraph: input.knowledgeGraph,
    profile: input.profile,
    activeWorkout,
    workouts,
    biometrics: input.biometrics,
    exerciseCatalog,
    bodyweightEmaKg: input.bodyweightEmaKg,
    readinessState,
    activities: input.activities,
  }).filter((i) => i.priority === 'high');

  const hooks: CoachHook[] = [];
  if (highInterventions[0]) {
    hooks.push({ label: highInterventions[0].ctaLabel, text: highInterventions[0].coachPrompt });
  }
  if (isAmber) {
    hooks.push({ label: 'Why recovery is low', text: 'How is my recovery today?' });
    hooks.push({ label: LOW_RECOVERY_OPTION_LABEL, text: LOW_RECOVERY_COACH_PROMPT });
    hooks.push({ label: 'Take a rest day', text: 'Take a rest day today' });
  } else {
    hooks.push({ label: "Today's briefing", text: "Give me a briefing for today's workout and targets" });
    hooks.push({ label: 'Short on time', text: "I'm short on time today" });
    if (kit) {
      hooks.push({
        label: `No ${kit === 'dumbbell' ? 'dumbbells' : kit === 'cable' ? 'cables' : kit} today`,
        text: `I don't have ${kit === 'dumbbell' ? 'dumbbells' : kit === 'cable' ? 'cables' : `a ${kit}`} today`,
      });
    } else {
      hooks.push({ label: 'Swap an exercise', text: 'I want to swap an exercise' });
    }
    hooks.push({ label: 'Warm-up', text: 'How should I warm up today?' });
  }
  // The name the Workout tab shows: "Push day", never the stored "Push Day — Chest, Shoulders & Triceps".
  const shownName = formatSentenceCase(planWorkoutLabel(activeWorkout.name.split(' — ')[0]));
  return composeCoachOpening({
    id: 'workout-ready',
    context: isAmber
      ? `${shownName} is ready, but recovery is low today. ${LOW_RECOVERY_ADVICE_SHORT}`
      : `${shownName} is ready: ${activeWorkout.exercises.length} exercises${first ? `, starting with ${first.name}` : ''}.`,
    hooks,
  });
}

function goalOpening(goal: AthleteGoal, input: CoachOpeningInput, unit: WeightUnit): CoachOpening {
  const precise = (kg: number) => formatPreciseWeight(kg, unit);
  const standing = describeGoalStanding(goal, precise);
  const m = goal.measure;
  if (m.type === 'frequency') {
    const other = m.perWeek === 3 ? 4 : 3;
    const hooks: CoachHook[] = [
      { label: `Make it ${other} a week`, text: `Change my goal to ${other} times a week` },
      { label: 'What counts?', text: 'What counts as a session?' },
      { label: 'I missed a week', text: 'I missed a week, what now?' },
    ];
    if (!goal.fromPlan) hooks.push({ label: "Use my program's goals", text: "Use my program's goals" });
    return composeCoachOpening({
      id: 'goal-weekly',
      context: `${goal.title}: ${standing}${m.streakWeeks > 0 ? `, and ${m.streakWeeks} ${m.streakWeeks === 1 ? 'week' : 'weeks'} in a row` : ''}.`,
      hooks,
    });
  }
  if (m.type === 'body') {
    const direction =
      m.phase === 'Cut / Recomp'
        ? 'Am I losing weight?'
        : m.phase === 'Maingain'
          ? 'How is my body composition trending?'
          : 'Am I gaining weight?';
    return composeCoachOpening({
      id: 'goal-chosen',
      context: `${goal.title}: ${m.signsMeasured > 0 ? `${m.signsMet} of ${m.signsMeasured} measured signs are showing` : 'nothing is measured yet'}. ${m.nextStep || m.evidenceLabel}`,
      hooks: [
        { label: direction, text: direction },
        { label: 'How much protein?', text: 'How much protein do I need?' },
        { label: 'How many calories?', text: 'How many calories should I eat?' },
        { label: "Log today's weight", text: 'Log weight ', fill: true },
        { label: 'Change my goal', text: 'Change my goal to ', fill: true },
      ],
    });
  }
  if (m.type === 'target') {
    if (m.metric === 'steps') {
      const stepsInfo = knowledgeGraphFor(input.knowledgeGraph, input.workouts, input.biometrics, input.exerciseCatalog, input.profile, {}, input.activities).stepsSummary;
      return composeCoachOpening({
        id: 'goal-steps',
        context: `${goal.title}: ${stepsInfo.progressText}`,
        hooks: [
          { label: 'How can I improve my steps?', text: 'How can I increase my daily steps?' },
          { label: 'How are my steps trending?', text: 'How have my steps progressed over time?' },
          { label: 'Log steps today', text: 'Log ', fill: true },
          { label: 'Change step target', text: 'Set a goal of ', fill: true },
          { label: 'Remove step goal', text: 'Remove my steps goal' },
        ],
      });
    }
    const name = m.exerciseName.toLowerCase();
    return composeCoachOpening({
      id: 'goal-custom',
      context: `Your goal on ${m.exerciseName}: ${standing}.`,
      hooks: [
        { label: 'Change the target', text: `My goal on ${name} is `, fill: true },
        { label: 'How do I do it?', text: `How do I do the ${name}?` },
        { label: 'Remove this goal', text: `Remove my ${name} goal` },
      ],
    });
  }
  const name = m.exerciseName.toLowerCase();
  const hooks: CoachHook[] = [
    { label: 'How do I do it?', text: `How do I do the ${name}?` },
    { label: 'Set my own target', text: `My goal on ${name} is `, fill: true },
    { label: "What's my weakest lift?", text: "What's my weakest lift?" },
  ];
  if (!goal.featured && goal.pillar) hooks.push({ label: 'Follow this lift', text: `Follow my ${goal.title.split(': ')[0].toLowerCase().split(' & ')[0]} strength level` });
  return composeCoachOpening({
    id: 'goal-strength',
    context: `${goal.title}: ${standing} on ${m.exerciseName}.`,
    hooks,
  });
}

/** The coach's first line and suggestions for where it was opened. */
export function buildCoachOpening(input: CoachOpeningInput): CoachOpening {
  const { place, profile, workouts, biometrics } = input;
  const unit: WeightUnit = profile.weightUnit || 'kg';
  if (place.tab === 'train') return workoutOpening(input, unit);
  if (place.tab === 'nutrition') {
    return composeCoachOpening({
      id: 'nutrition',
      context: input.foodToday ?? "Tell me what you ate and I'll log it.",
      hooks: [
        { label: 'Log food', text: 'I had ', fill: true },
        { label: 'Photo of food', text: 'Photo of food', photo: true },
        { label: 'What should I eat next?', text: 'What should I eat next?' },
        { label: 'Add an everyday food', text: 'Every morning I have ', fill: true },
      ],
    });
  }

  if (place.tab === 'program') {
    const p = planPosition(profile, workouts, input.activities ?? []);
    const interventions = detectCoachInterventions({
      knowledgeGraph: input.knowledgeGraph,
      profile,
      activeWorkout: input.activeWorkout,
      workouts,
      biometrics,
      exerciseCatalog: input.exerciseCatalog,
      bodyweightEmaKg: input.bodyweightEmaKg,
      readinessState: input.readinessState,
      activities: input.activities,
      trainingPlan: p.plan,
    });
    const topIntervention = interventions[0];
    const activeEditCount = (profile.programOverrides ?? []).filter((o) => o.planId === p.plan.id).length;
    const baseHooks: CoachHook[] = [
      ...(topIntervention ? [{ label: topIntervention.ctaLabel, text: topIntervention.coachPrompt }] : []),
      { label: 'What is this phase for?', text: 'What phase am I in?' },
      { label: "I'm away next week", text: "I'll be away travelling next week" },
      ...(activeEditCount > 0
        ? [
            { label: 'List custom edits', text: 'What custom changes are on my program?' },
            { label: 'Reset program edits', text: 'Clear my program customizations' },
          ]
        : [
            { label: 'Weekly schedule', text: 'How does the weekly schedule work?' },
            { label: 'Change my goal', text: 'Change my goal to ', fill: true },
          ]),
    ];
    return composeCoachOpening({
      id: 'program',
      context: (() => {
        const wk = describePlanWeek(p.plan, p.week, p.overview.calibrating, profile.goalPhase);
        // The phase by the name the Program page shows ("stack hard sets"), never the periodisation term.
        const phase = wk.job ? ` (${wk.job.charAt(0).toLowerCase()}${wk.job.slice(1)})` : wk.purpose ? ` (${wk.label.toLowerCase()}: ${wk.purpose})` : '';
        // Lead with the answer the Program page leads with: is the plan getting you to your goal.
        const story = p.plan.followsBlock
          ? (input.knowledgeGraph?.planGoalStory ?? buildActivePlanGoalStory({ profile, workouts, biometrics, activities: input.activities, bodyweightKg: input.bodyweightEmaKg }))
          : undefined;
        const verdict = story && story.verdict !== 'too_early' ? `${story.goalName}: ${story.verdictLabel.toLowerCase()}. ` : '';
        return `${verdict}You're in week ${p.week} of ${p.totalWeeks}${phase} of your ${p.plan.name.toLowerCase()}: ${p.overview.completedCount} of ${p.total} sessions done${
          p.nextLabel ? `, next is ${formatSentenceCase(p.nextLabel)}` : ''
        }${activeEditCount > 0 ? ` (${activeEditCount} change${activeEditCount === 1 ? '' : 's'} to your program)` : ''}.`;
      })(),
      hooks: baseHooks,
    });
  }

  const hasWeighIn = biometrics.some((b) => (b.bodyweightKg || 0) > 0);
  // The app's graph carries the goals the screens show; without one (tests, the embed) they are built here the same way.
  const goals = input.knowledgeGraph?.goals ?? buildAthleteGoals({ profile, workouts, activities: input.activities, biometrics, bodyweightKg: hasWeighIn ? input.bodyweightEmaKg : undefined, now: input.now });
  const open = place.goalId ? goals.find((g) => g.id === place.goalId) : undefined;
  if (open) return goalOpening(open, input, unit);

  const weekly = goals.find((g) => g.id === WEEKLY_GOAL_ID);
  const chosen = goals.find((g) => g.id === CHOSEN_GOAL_ID);
  const strength = closestStrengthGoal(goals);
  const precise = (kg: number) => formatPreciseWeight(kg, unit);
  const ownGoal: CoachHook = { label: 'Set my own goal', text: 'Set a goal of ', fill: true };

  if (place.detail === 'widgets') {
    const visibleWidgets = resolveVisibleProgressWidgets(profile.progressWidgets, profile);
    const activeCount = visibleWidgets.length;
    const totalAvailable = availableProgressWidgets(profile).length;
    const hooks: CoachHook[] = [{ label: 'What widgets can I add?', text: 'What widgets can I add to progress?' }];
    if (!visibleWidgets.includes('composition')) {
      hooks.push({ label: 'Add Body card', text: 'Add body widget to progress' });
    } else if (!visibleWidgets.includes('balance')) {
      hooks.push({ label: 'Add balance widget', text: 'Add balance widget to progress' });
    }
    if (isWhoopConfigured(profile) && !visibleWidgets.includes('whoop-summary')) {
      hooks.push({ label: 'Add Whoop widget', text: 'Add whoop metrics to progress' });
    }
    hooks.push({ label: 'Reset to default', text: 'Reset my progress widgets' });
    return composeCoachOpening({
      id: 'progress-widgets',
      context: `You have ${activeCount} of ${totalAvailable} tracking cards turned on.`,
      hooks,
    });
  }
  if (place.detail === 'steps') {
    const stepsInfo = knowledgeGraphFor(input.knowledgeGraph, workouts, biometrics, input.exerciseCatalog, profile, {}, input.activities).stepsSummary;
    return composeCoachOpening({
      id: 'progress-steps',
      context: stepsInfo.progressText,
      hooks: [
        { label: 'How can I improve my steps?', text: 'How can I increase my daily steps?' },
        { label: 'Log steps today', text: 'Log ', fill: true },
        { label: 'Do steps count as workouts?', text: 'Do steps count toward workouts?' },
        ...(stepsInfo.goalTarget ? [] : [{ label: 'Set a step goal', text: 'Set a goal of 8000 daily steps' }]),
      ],
    });
  }
  if (place.detail === 'whoop') {
    const visibleWidgets = resolveVisibleProgressWidgets(profile.progressWidgets, profile);
    const hooks: CoachHook[] = [
      { label: 'Should I train today?', text: 'Should I train today?' },
      { label: 'How is readiness calculated?', text: 'How is my readiness score calculated?' },
      { label: 'How can I improve recovery?', text: 'How can I improve my Whoop recovery?' },
    ];
    if (!visibleWidgets.includes('whoop-summary')) {
      hooks.push({ label: 'Add Whoop widget', text: 'Add whoop metrics to progress' });
    }
    return composeCoachOpening({
      id: 'progress-whoop',
      context: knowledgeGraphFor(input.knowledgeGraph, workouts, biometrics, input.exerciseCatalog, profile, {}, input.activities).whoopSummary.coachingText,
      hooks,
    });
  }
  if (place.detail === 'goals') {
    const customised = Boolean(profile.goalSettings);
    const currentPerWeek = profile.goalSettings?.sessionsPerWeek ?? planPosition(profile, workouts, input.activities ?? []).plan.workoutsPerWeek;
    const altPerWeek = currentPerWeek === 3 ? 4 : 3;
    const followLift =
      profile.goalSettings?.strengthFocus === 'Horizontal Push'
        ? { label: 'Follow my squat', text: 'Follow my squat strength level' }
        : { label: 'Follow my bench', text: 'Follow my bench press strength level' };
    const hooks: CoachHook[] = [
      ownGoal,
      { label: `${altPerWeek} workouts a week`, text: `Change my goal to ${altPerWeek} times a week` },
      followLift,
      { label: 'What are my goals?', text: 'What are my goals?' },
    ];
    if (customised) hooks.push({ label: "Use my program's goals", text: "Use my program's goals" });
    return composeCoachOpening({
      id: 'goals-settings',
      context: `Tell me a goal and I'll set it right here, like "12 chin-ups" or "100 kg bench press". Your program's goals are the defaults${customised ? ', and you can go back to them any time' : ''}.`,
      hooks,
    });
  }
  if (place.detail === 'composition') {
    const sortedBio = [...biometrics].sort((a, b) => a.date.localeCompare(b.date));
    const latestComp = [...sortedBio].reverse().find((b) => (b.bodyweightKg || 0) > 0 && typeof b.bodyFatPct === 'number' && b.bodyFatPct > 0);
    const compLine = latestComp
      ? `Latest composition: ${precise(latestComp.bodyweightKg)} at ${latestComp.bodyFatPct}% body fat (${precise(Math.round(latestComp.bodyweightKg * (1 - latestComp.bodyFatPct! / 100) * 10) / 10)} lean mass).`
      : hasWeighIn
        ? `Your 7-day average weight is ${precise(input.bodyweightEmaKg)}. Log a body fat % reading to track lean body mass alongside weight.`
        : 'Log your weight and body fat % to track weight, body fat, and lean body mass together.';
    return composeCoachOpening({
      id: 'progress-composition',
      context: compLine,
      hooks: [
        { label: 'Composition trend', text: 'How is my body composition trending?' },
        { label: 'Log weight', text: `Log weight `, fill: true },
        { label: 'Log body fat %', text: 'Log body fat ', fill: true },
        { label: 'How does recomp work?', text: 'Why is scale weight flat during body recomposition?' },
      ],
    });
  }
  if (place.detail === 'measurements') {
    const sortedBio = [...biometrics].sort((a, b) => a.date.localeCompare(b.date));
    const loggedSites = BODY_MEASUREMENT_SITES.filter((site) =>
      sortedBio.some((b) => typeof b[site.field] === 'number' && (b[site.field] as number) > 0)
    );
    const latestWaist = [...sortedBio].reverse().find((b) => typeof b.waistCm === 'number' && b.waistCm > 0)?.waistCm;
    const fmtLen = (cm: number) => (unit === 'lb' ? `${Math.round((cm / 2.54) * 10) / 10} in` : `${cm} cm`);
    return composeCoachOpening({
      id: 'progress-measurements',
      context:
        loggedSites.length > 0
          ? `You've tracked ${loggedSites.length} of 12 body tape sites${latestWaist ? ` (latest waist ${fmtLen(latestWaist)})` : ''}.`
          : 'You can track any of the 11 tape measurement sites (waist, chest, neck, arms, thighs, calves) right here or in the form.',
      hooks: [
        { label: 'Show my measurements', text: 'What are my latest body measurements?' },
        { label: 'Log waist', text: 'Log waist ', fill: true },
        { label: 'Remove a reading', text: 'Remove my latest ', fill: true },
      ],
    });
  }
  if (place.detail === 'muscles') {
    return composeCoachOpening({
      id: 'progress-muscles',
      context: 'Each one shows its hard sets, the strength of the lift that trains it most, and its size when you have measured it.',
      hooks: [
        { label: 'Which muscle needs more sets?', text: 'Which muscle needs more sets this week?' },
        { label: 'How is my chest progressing?', text: 'How is my chest progressing?' },
        { label: 'Am I getting stronger?', text: 'Am I getting stronger?' },
      ],
    });
  }
  if (place.detail === 'weight') {
    const direction =
      profile.goalPhase === 'Cut / Recomp'
        ? 'Am I losing weight?'
        : profile.goalPhase === 'Maingain'
          ? 'How is my body composition trending?'
          : 'Am I gaining weight?';
    return composeCoachOpening({
      id: 'progress-weight',
      context: hasWeighIn
        ? `Your 7-day average is ${precise(input.bodyweightEmaKg)}. For ${GOAL_DISPLAY_NAME[profile.goalPhase || 'Lean Bulk']}, I can tell you which way it's moving.`
        : "You haven't logged a weigh-in yet, so log your weight here and I can track how it moves against your goal.",
      hooks: [
        { label: direction, text: direction },
        { label: 'Log weight', text: 'Log weight ', fill: true },
        { label: 'How much protein?', text: 'How much protein do I need?' },
        { label: 'How does the 7-day average work?', text: 'How is my 7-day bodyweight average calculated?' },
      ],
    });
  }
  if (place.detail === 'standards') {
    const balInterventions = detectCoachInterventions({
      knowledgeGraph: input.knowledgeGraph,
      profile,
      activeWorkout: input.activeWorkout,
      workouts,
      biometrics,
      exerciseCatalog: input.exerciseCatalog,
      bodyweightEmaKg: input.bodyweightEmaKg,
      readinessState: input.readinessState,
      activities: input.activities,
    }).filter((it) => it.kind === 'pull_push_imbalance' || it.kind === 'unilateral_asymmetry' || it.kind === 'strength_level_gap');
    const topBal = balInterventions[0];
    return composeCoachOpening({
      id: 'progress-standards',
      context: topBal
        ? `${topBal.title}: ${topBal.rationale}`
        : strength
        ? `Your closest strength level is ${strength.title}: ${describeGoalStanding(strength, precise)}.`
        : 'Strength levels compare your lifts with your bodyweight — log your weight to see where each lift stands.',
      hooks: [
        ...(topBal ? [{ label: topBal.ctaLabel, text: topBal.coachPrompt }] : []),
        { label: "What's my weakest lift?", text: "What's my weakest lift?" },
        { label: 'How are levels worked out?', text: 'How are strength levels worked out?' },
        ownGoal,
      ],
    });
  }
  if (place.detail === 'recent') {
    const completed = workouts
      .filter((w) => w.completed)
      .sort((a, b) => getWorkoutCompletedAt(a) - getWorkoutCompletedAt(b));
    const last = completed[completed.length - 1];
    const lastTonnage = last ? calculateSessionTonnage(last, hasWeighIn ? input.bodyweightEmaKg : 0).tonnageKg : 0;
    return composeCoachOpening({
      id: 'progress-recent',
      context: last
        ? `Your last session was ${last.name} on ${formatShortDate(last.date, 'auto')}${lastTonnage > 0 ? `, ${formatWeight(lastTonnage, unit)} lifted in all` : ''}.`
        : 'Once you finish your first workout, your recent sessions and set history will appear here.',
      hooks: [
        { label: 'Last workout recap', text: 'What did I do last workout?' },
        { label: 'Last session tonnage', text: 'What was my tonnage last workout?' },
        { label: 'Am I getting stronger?', text: 'Am I getting stronger?' },
      ],
    });
  }
  if (place.detail === 'bests') {
    const completedCount = workouts.filter((w) => w.completed).length;
    return composeCoachOpening({
      id: 'progress-bests',
      context:
        completedCount > 0
          ? `You have ${completedCount} finished workout${completedCount === 1 ? '' : 's'} with personal bests on the Strength card.`
          : 'Complete your first workout to start logging personal bests and estimated maxes.',
      hooks: [
        { label: 'My strength levels', text: 'What are my strength standards?' },
        { label: 'How is my max estimated?', text: 'How is my estimated max worked out?' },
        { label: 'Am I getting stronger?', text: 'Am I getting stronger?' },
        ownGoal,
      ],
    });
  }
  if (place.detail === 'lifetime') {
    const completedCount = workouts.filter((w) => w.completed).length;
    return composeCoachOpening({
      id: 'progress-lifetime',
      context: `You've logged ${completedCount} finished workout${completedCount === 1 ? '' : 's'} in total.`,
      hooks: [
        { label: 'My training streak', text: 'What is my training streak?' },
        { label: 'How am I doing?', text: 'How am I doing?' },
        { label: 'Am I getting stronger?', text: 'Am I getting stronger?' },
      ],
    });
  }
  const standingSummary =
    `${weekly ? `${describeGoalStanding(weekly, precise)}. ` : ''}${chosen && chosen.measure.type === 'body' && chosen.measure.signsMeasured > 0 ? `${chosen.title}: ${chosen.measure.signsMet} of ${chosen.measure.signsMeasured} measured signs showing.` : ''}`.trim() ||
    'Your goals fill in as you train.';
  return composeCoachOpening({
    id: 'progress',
    context: standingSummary,
    hooks: [
      { label: 'How am I doing?', text: 'How am I doing?' },
      { label: 'Am I getting stronger?', text: 'Am I getting stronger?' },
      { label: "What's my weakest lift?", text: "What's my weakest lift?" },
      ownGoal,
      { label: "Log today's weight", text: 'Log weight ', fill: true },
    ],
  });
}
