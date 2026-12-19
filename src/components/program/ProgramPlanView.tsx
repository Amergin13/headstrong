import React, { useMemo, useRef, useState } from 'react';
import { Check, CircleDashed, Clock, Minus, X } from 'lucide-react';
import { PageTopGradient } from '../common/PageTopGradient';
import { BiometricLog, ExerciseDefinition, ReadinessState, UserProfile, WeekDayChanges, WeekdayShort, WorkoutSession } from '../../engine/types';
import { CoachIntervention, detectCoachInterventions } from '../../services/coachInterventions';
import { knowledgeGraphFor, AthleteKnowledgeGraph } from '../../engine/knowledgeGraph';
import { buildWeeklySummary, weeklySummaryWeek } from '../../services/weeklySummary';
import { WeekInReviewScreen } from './WeekInReviewScreen';
import { useUnits } from '../../utils/unitsContext';
import { resolveActivePlan } from '../../engine/trainingPlans';
import { activePlanWeekVolume, calculateWeeklyMuscleVolume, plannedWeeklyMuscleSets } from '../../services/storage';
import { planWorkoutFacts } from '../../services/workoutBriefing';
import {
  PlanWeekForecast,
  PlanWeekOverview,
  PlanWorkoutOverview,
  TrainingPlan,
  buildPlanOverview,
  doFirstWorkoutNumbers,
  workoutsLeftInOrder,
  buildPlanRoadmap,
  buildPlanWeeks,
} from '../../engine/muscleBuildingProgram';
import { buildPlanGoalStory } from '../../services/athleteGoals';
import { GOAL_TYPE_LABEL } from '../../services/progressOverview';
import { CoachSummaryText } from '../common/CoachSummaryText';
import { CardDrillInButton } from '../common/Header';
import { DetailHeader } from '../analytics/ProgressOverviewCards';
import { ActivityLog, describeActivity } from '../../engine/activeDays';
import { triggerHaptic } from '../../utils/haptics';
import { formatSentenceCase } from '../../utils/typography';
import { PastWorkoutModal } from './PastWorkoutModal';
import { ObjectRowList, WorkoutRow } from '../common/ObjectRow';
import { localDateString, weekStart, workoutDay } from '../../utils/date';
import {
  TRAINING_WEEKDAYS,
  addDaysThisWeek,
  cleanWeekDayChanges,
  datesForWorkoutsLeft,
  forecastPlanWeek,
  formatTrainingDays,
  missedDaysLabel,
  trainingDaysAnswered,
  liftDaysOf,
  upcomingDaysThisWeek,
  weekChangesFor,
  workoutRowDayLabel,
} from '../../services/sessionSchedule';
import { WeeklyVolumeCard, WeeklyVolumeDetail } from './WeeklyVolumeCard';
import { ProgramAdaptationCarousel, type CarouselLead } from './ProgramAdaptationCarousel';

import { ExerciseDetailModal } from '../train/ExerciseDetailModal';
import { buildInspectExerciseSession } from '../../services/exerciseDetails';
import { standardsAge } from '../../engine/strengthStandards';

/** The study on a suggestion to fit this week's workouts in (H1-19): the bronze brain, as on the Workout tab. */
export const WEEK_CHANGE_ILLUSTRATION = '/illustrations/suggestions/brain.jpg';

/**
 * Training days decide when (H1-19): each lifting workout left this week goes on the next training day, in plan
 * order; one that falls after Sunday has no date ("Next week": it waits, nothing is lost).
 */
export function planWeekPlannedDays(input: {
  week: PlanWeekOverview;
  workouts: WorkoutSession[];
  trainingDays: WeekdayShort[];
  todayStr: string;
  weekChanges?: WeekDayChanges;
  firstWorkoutNumber?: number;
}): Map<number, string | undefined> {
  const map = new Map<number, string | undefined>();
  if (input.trainingDays.length === 0) return map;
  const left = workoutsLeftInOrder(input.week.workouts, input.firstWorkoutNumber);
  const trainedToday = input.workouts.some((w) => w.completed && workoutDay(w) === input.todayStr);
  const dates = datesForWorkoutsLeft({ count: left.length, trainingDays: input.trainingDays, todayStr: input.todayStr, trainedToday, weekDayChanges: input.weekChanges });
  left.forEach((w, i) => map.set(w.workoutNumber, dates[i]));
  return map;
}

/** Short on days (H1-19): the workouts that don't fit this week and the sets they give each muscle (Weekly hard sets line 2). */
export function planWeekWithout(
  forecast: PlanWeekForecast | undefined,
  week: PlanWeekOverview,
  trainingPlan: TrainingPlan,
  exerciseCatalog: ExerciseDefinition[]
): { names: string[]; sets: Record<string, number> } | undefined {
  const numbers = forecast && !forecast.onTrack ? forecast.notFitting ?? [] : [];
  if (numbers.length === 0) return undefined;
  const rows = numbers.map((n) => week.workouts.find((w) => w.workoutNumber === n)).filter((w): w is NonNullable<typeof w> => Boolean(w));
  const templates = numbers.map((n) => trainingPlan.templates.find((t) => t.workoutNumber === n)).filter((t): t is NonNullable<typeof t> => Boolean(t));
  return { names: rows.map((w) => formatSentenceCase(w.label)), sets: plannedWeeklyMuscleSets(templates, exerciseCatalog) };
}

function describeProgramOverride(
  ov: NonNullable<UserProfile['programOverrides']>[number],
  exerciseNameById: Map<string, string>
): string {
  const target =
    ov.targetExerciseName ||
    (ov.targetExerciseId ? exerciseNameById.get(ov.targetExerciseId) : undefined) ||
    ov.targetExerciseId ||
    'Exercise';
  const replacement =
    ov.replacementExerciseName ||
    (ov.replacementExerciseId ? exerciseNameById.get(ov.replacementExerciseId) : undefined) ||
    ov.replacementExerciseId;
  const scope = ov.workoutFilter ? ` (${ov.workoutFilter})` : '';
  switch (ov.kind) {
    case 'swap_exercise':
      return `${target} → ${replacement ?? 'replacement'}${scope}`;
    case 'add_exercise':
      return `Added ${replacement ?? target}${ov.sets ? ` (${ov.sets} sets)` : ''}${scope}`;
    case 'remove_exercise':
      return `Removed ${target}${scope}`;
    case 'adjust_sets':
      if (ov.sets !== undefined) return `${target}: ${ov.sets} working sets${scope}`;
      return `${target}: ${(ov.setDelta ?? 0) >= 0 ? `+${ov.setDelta ?? 0}` : ov.setDelta} sets${scope}`;
    case 'prioritize_first':
      return `Prioritized ${target} first${scope}`;
    default:
      return `${target}${scope}`;
  }
}

/** The Monday of the last Week in review the athlete kept the plan on (this device only). */
const WEEK_IN_REVIEW_SEEN_KEY = 'treise_week_in_review_seen_v1';

interface ProgramPlanViewProps {
  /** The athlete's plan: the goal-based starter plan, or the muscle plan on the owner's account. */
  trainingPlan: TrainingPlan;
  /** Active days, for plans with a weekly active day. */
  activities?: ActivityLog[];
  /** The athlete's knowledge graph, built once in App.tsx; the component builds its own only when rendered alone (embed, design system). */
  knowledgeGraph?: AthleteKnowledgeGraph;
  onLogActivity?: () => void;
  workouts: WorkoutSession[];
  biometrics: BiometricLog[];
  profile: UserProfile;
  exerciseCatalog: ExerciseDefinition[];
  readinessState: ReadinessState;
  bodyweightKg: number;
  /** Plan number of the workout already loaded on the Workout tab. */
  activeProgramWorkoutNumber?: number;
  /** True once a set is logged in the workout on the Workout tab (another workout can't replace it). */
  activeWorkoutInProgress?: boolean;
  onLaunchWorkoutNumber?: (workoutNumber: number) => void;
  onBackToWorkout?: () => void;
  /** Opens Treise coach with a pre-filled HITL program adaptation prompt. */
  onOpenCoachIntervention?: (prompt: string) => void;
  /** Goes up when the Sunday reminder opens the app (?review=current): opens the Week in review. */
  weekInReviewRequest?: number;
  /** Clears the request once the screen opened, so a later visit to Program doesn't open it again. */
  onWeekInReviewOpened?: () => void;
  /** Directly executes and persists an accepted adaptation suggestion across the entire product. */
  onAcceptIntervention?: (intervention: CoachIntervention) => void;
  /** Dismisses an adaptation suggestion and persists dismissal across the entire product. */
  onDismissIntervention?: (intervention: CoachIntervention) => void;
  /** Removes a single accepted program override cleanly. */
  onRemoveProgramOverride?: (overrideId: string) => void;
  /** Clears all accepted program overrides for the current plan. */
  onClearProgramOverrides?: (planId: string) => void;
  /** Saves inline edits to a completed past workout. */
  onUpdatePastWorkout?: (updated: WorkoutSession) => void;
  /** Deletes a completed past workout from history. */
  onDeletePastWorkout?: (workoutId: string) => void;
  /** The last accepted phase-timing change, with one-tap undo. */
  phaseChangeUndo?: { label: string; onUndo: () => void };
  headerAction?: React.ReactNode;
  /** Opens weight logging (a goal sign not measured yet). */
  onLogWeight?: () => void;
  /** Opens waist logging (the size sign, when not measured yet). */
  onLogWaist?: () => void;
  /** Opens the training-day picker (Goal settings), from the one-time "Pick your training days" card. */
  onPickTrainingDays?: () => void;
  /** Saves the athlete's training days; an empty list is "It varies" (the card's X). */
  onSetTrainingDays?: (days: WeekdayShort[]) => void;
  /** Saves this week's changes to the training days (a day added, days the athlete can't make, dismissed). */
  onSetWeekDayChanges?: (changes: WeekDayChanges | undefined) => void;
  /** Opens the main goal's drill-in (Progress > main goal). */
  onOpenMainGoal?: () => void;
}

/**
 * The Program page's job: the athlete's plan. What it's for, where they are (week, phase, what the
 * week asks for), this week's workouts, suggested and applied changes, then the whole plan phase by
 * phase and week by week. Today's workout lives on the Workout tab; results live on Progress.
 */
export const ProgramPlanView: React.FC<ProgramPlanViewProps> = ({
  trainingPlan,
  activities = [],
  knowledgeGraph: knowledgeGraphProp,
  onLogActivity,
  workouts,
  biometrics,
  profile,
  exerciseCatalog,
  readinessState,
  bodyweightKg,
  activeProgramWorkoutNumber,
  activeWorkoutInProgress,
  onLaunchWorkoutNumber,
  onBackToWorkout,
  onOpenCoachIntervention,
  weekInReviewRequest = 0,
  onWeekInReviewOpened,
  onAcceptIntervention,
  onDismissIntervention,
  onRemoveProgramOverride,
  onClearProgramOverrides,
  onUpdatePastWorkout,
  onDeletePastWorkout,
  phaseChangeUndo,
  headerAction,
  onLogWeight,
  onLogWaist,
  onPickTrainingDays,
  onSetTrainingDays,
  onSetWeekDayChanges,
  onOpenMainGoal,
}) => {
  const plan = useMemo(
    () => buildPlanOverview(workouts, trainingPlan, activities, profile.planCycleStarts, profile.planStartWorkouts),
    [workouts, trainingPlan, activities, profile.planCycleStarts, profile.planStartWorkouts]
  );
  const [viewing, setViewing] = useState<PlanWorkoutOverview | null>(null);
  const [inspectedExerciseId, setInspectedExerciseId] = useState<string | null>(null);
  const inspectedExercise = useMemo(() => {
    if (!inspectedExerciseId) return null;
    return buildInspectExerciseSession({
      exerciseId: inspectedExerciseId,
      exerciseCatalog,
      workouts,
    });
  }, [inspectedExerciseId, exerciseCatalog, workouts]);
  const isFirstRun = plan.cycleNumber === 1;
  const exerciseNameById = useMemo(
    () => new Map(exerciseCatalog.map((ex) => [ex.id, ex.name])),
    [exerciseCatalog]
  );
  const activeOverrides = useMemo(
    () =>
      (profile.programOverrides ?? []).filter(
        (ov) => !ov.planId || ov.planId === trainingPlan.id
      ),
    [profile.programOverrides, trainingPlan.id]
  );
  const weeklyVolume = useMemo(
    () => calculateWeeklyMuscleVolume(workouts, exerciseCatalog),
    [workouts, exerciseCatalog]
  );
  const knowledgeGraph = useMemo(
    () =>
      knowledgeGraphFor(knowledgeGraphProp, workouts, biometrics, exerciseCatalog, profile, weeklyVolume, activities),
    [knowledgeGraphProp, workouts, biometrics, exerciseCatalog, profile, weeklyVolume, activities]
  );
  const coachInterventions = useMemo(
    () =>
      detectCoachInterventions({
        profile,
        workouts,
        biometrics,
        exerciseCatalog,
        bodyweightEmaKg: bodyweightKg,
        readinessState,
        weeklyVolume,
        activities,
        knowledgeGraph,
        trainingPlan,
      }),
    [profile, workouts, biometrics, exerciseCatalog, bodyweightKg, readinessState, weeklyVolume, activities, knowledgeGraph, trainingPlan]
  );


  // Page background: canvas top tint fading to canvas base where the plan card starts.
  const progressRef = useRef<HTMLElement>(null);

  // The plan week by week (phase, what the week asks for, where the athlete is).
  const planWeeks = useMemo(() => buildPlanWeeks(trainingPlan, plan), [trainingPlan, plan]);
  const currentWeek =
    planWeeks.find((w) => w.week === plan.activeWeek) ?? planWeeks.find((w) => w.status === 'current') ?? planWeeks[0];
  // Program layer: is the plan getting the athlete to their goal, and the road there.
  const story = useMemo(
    () =>
      // The graph's verdict for the active plan (the one the coach gives); worked out here only for another plan.
      trainingPlan.id === resolveActivePlan(profile).id
        ? knowledgeGraph.planGoalStory
        : buildPlanGoalStory({ profile, workouts, biometrics, activities, bodyweightKg, plan: trainingPlan, overview: plan, exerciseCatalog }),
    [profile, workouts, biometrics, activities, bodyweightKg, trainingPlan, plan, knowledgeGraph, exerciseCatalog]
  );

  // The Week in review (weeklySummary.ts): Sunday 6 PM to Monday noon, until the athlete keeps the plan.
  const units = useUnits();
  const [summarySeen, setSummarySeen] = useState(() => {
    try {
      return localStorage.getItem(WEEK_IN_REVIEW_SEEN_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const summaryWeek = weeklySummaryWeek();
  const weekReview = useMemo(
    () =>
      summaryWeek
        ? buildWeeklySummary({ profile, workouts, exerciseCatalog, biometrics, activities, bodyweightKg, knowledgeGraph, formatWeight: units.formatPrecise, week: summaryWeek })
        : undefined,
    [summaryWeek, profile, workouts, exerciseCatalog, biometrics, activities, bodyweightKg, knowledgeGraph, units]
  );
  // The card shows until dismissed; the screen still opens from the reminder after that.
  const weekInReview = weekReview && weekReview.weekStart !== summarySeen ? weekReview : undefined;
  const [reviewOpen, setReviewOpen] = useState(false);
  React.useEffect(() => {
    if (weekInReviewRequest <= 0) return;
    if (weekReview) setReviewOpen(true);
    onWeekInReviewOpened?.();
    // Only a new request opens it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weekInReviewRequest]);
  const dismissReview = () => {
    if (!weekReview) return;
    try {
      localStorage.setItem(WEEK_IN_REVIEW_SEEN_KEY, weekReview.weekStart);
    } catch {
      // Private mode: hidden for this visit.
    }
    setSummarySeen(weekReview.weekStart);
  };
  // Phase layer: what each phase does for the goal and why.
  const roadmap = useMemo(() => buildPlanRoadmap(trainingPlan, plan, profile.goalPhase), [trainingPlan, plan, profile.goalPhase]);
  // Week layer: sets per muscle logged in this plan week against what the week prescribes.
  const planWeekVolume = useMemo(
    () => activePlanWeekVolume(profile, workouts, exerciseCatalog, activities),
    [profile, workouts, exerciseCatalog, activities]
  );
  const [openPhases, setOpenPhases] = useState<number[]>([]);
  // Do legs first (H1-19): any lifting workout left this week can go before the next one, which stays next.
  // Not while another workout is under way on the Workout tab, so nothing logged is replaced.
  const doFirst = useMemo(
    () => (activeWorkoutInProgress || !onLaunchWorkoutNumber ? [] : doFirstWorkoutNumbers(trainingPlan, plan)),
    [activeWorkoutInProgress, onLaunchWorkoutNumber, trainingPlan, plan]
  );

  const openWorkout = (w: PlanWorkoutOverview) => {
    if (w.isActive) {
      if (w.status === 'due') onLogActivity?.();
      return;
    }
    if (w.status === 'done' && w.session) {
      setViewing(w);
    } else if (w.status === 'next' || doFirst.includes(w.workoutNumber)) {
      if (activeProgramWorkoutNumber === w.workoutNumber && onBackToWorkout) onBackToWorkout();
      else onLaunchWorkoutNumber?.(w.workoutNumber);
    }
  };

  // Training days decide when (H1-19): each lifting workout left this week goes on the next training day, in
  // plan order; one that falls after Sunday reads "Next week" (it waits, nothing is lost).
  const todayStr = localDateString();
  const trainingDays = liftDaysOf(profile);
  const weekChanges = weekChangesFor(profile.weekDayChanges, todayStr);
  const plannedDays = useMemo(
    () => planWeekPlannedDays({ week: currentWeek, workouts, trainingDays, todayStr, weekChanges, firstWorkoutNumber: activeProgramWorkoutNumber }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [currentWeek, workouts, todayStr, trainingDays.join(','), weekChanges, activeProgramWorkoutNumber]
  );
  // Missed counts from this program's first workout, and never more days than the week has workouts left.
  const programStart = useMemo(() => {
    const dates = plan.workouts.flatMap((w) => (w.session ? [workoutDay(w.session)] : [])).sort();
    return dates[0] ?? null;
  }, [plan]);
  const missedNote = missedDaysLabel({
    workouts,
    trainingDays,
    todayStr,
    weekDayChanges: weekChanges,
    programStart,
    workoutsLeft: currentWeek.workouts.filter((w) => !w.isActive && w.status !== 'done').length,
  });
  // Asked once of athletes who joined before training days were part of onboarding; the X means "It varies".
  const askTrainingDays = Boolean(profile.onboardingCompleted) && !trainingDaysAnswered(profile.habitAnchor) && Boolean(onPickTrainingDays && onSetTrainingDays);

  /** One workout (or active day) in a week, as the Workout row (ObjectRow.tsx): status · day · length · hard sets. */
  const renderWorkoutRow = (w: PlanWorkoutOverview) => {
    const done = w.status === 'done';
    const isNext = w.status === 'next';
    const isDue = w.status === 'due' && Boolean(onLogActivity);
    const name = formatSentenceCase(w.label);
    const detail = w.isActive
      ? w.activity
        ? describeActivity(w.activity)
        : '20+ minutes of anything active'
      : undefined;
    const canDoFirst = doFirst.includes(w.workoutNumber);
    const tappable = (done && !w.isActive) || isNext || isDue || canDoFirst;
    const doneDay = w.session ? workoutDay(w.session) : w.activity?.date;
    const plannedDay = !done && plannedDays.has(w.workoutNumber) ? plannedDays.get(w.workoutNumber) : null;
    // A later week's workouts take the training days in order, when there is a day for each.
    const weekLifts = w.week > currentWeek.week && !w.isActive ? plan.workouts.filter((x) => x.week === w.week && !x.isActive) : [];
    const laterDay = weekLifts.length > 0 && weekLifts.length <= trainingDays.length ? trainingDays[weekLifts.indexOf(w)] : undefined;
    return (
      <WorkoutRow
        key={w.workoutNumber}
        name={name}
        status={done ? 'done' : isNext ? 'next' : 'upcoming'}
        note={isNext ? missedNote : undefined}
        day={done && doneDay ? workoutRowDayLabel(doneDay, todayStr) : plannedDay !== null ? workoutRowDayLabel(plannedDay, todayStr) : laterDay}
        {...(w.isActive ? {} : planWorkoutFacts(w, trainingPlan))}
        detail={detail}
        onOpen={tappable ? () => openWorkout(w) : undefined}
        ariaLabel={
          isDue
            ? `${name}, this week. Log an active session`
            : done
            ? `${name}, completed. View workout`
            : canDoFirst
            ? activeProgramWorkoutNumber === w.workoutNumber
              ? `${name}, doing this first. Open workout`
              : `${name}, ${plannedDay !== null && workoutRowDayLabel(plannedDay, todayStr) === 'Next week' ? 'next week' : 'later this week'}. Do it first`
            : `${name}, up next. Open workout`
        }
      />
    );
  };

  const currentStep = roadmap.find((step) => step.status === 'current');
  // Is the week on track: main-lift sets done and to come against the days left, and the ways to catch up.
  const weekForecast = useMemo(
    () => forecastPlanWeek({ week: currentWeek, plan: trainingPlan, profile, exerciseCatalog, todayStr, firstWorkoutNumber: activeProgramWorkoutNumber }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [currentWeek, trainingPlan, exerciseCatalog, profile.habitAnchor, profile.weekDayChanges, todayStr, activeProgramWorkoutNumber]
  );
  // One proposal at a time (H1-19): the day to add, as the Workout tab offers it, until applied or dismissed for the week.
  // Nothing else is proposed: letting a workout move into next week needs no change (Weekly hard sets says what it costs).
  const proposal =
    weekForecast && !weekForecast.onTrack && !weekChanges?.dismissed && onSetWeekDayChanges
      ? weekForecast.options.find((o) => o.kind === 'add_day')
      : undefined;
  const [cantMakeOpen, setCantMakeOpen] = useState(false);
  // Weekly hard sets opens as its own page (a drill-in, not an accordion).
  const [volumeOpen, setVolumeOpen] = useState(false);
  const weekVolume = planWeekVolume && planWeekVolume.week === currentWeek.week ? planWeekVolume : undefined;
  const weekWorkoutsLeft = currentWeek.workouts.filter((w) => !w.isActive && w.status !== 'done').length;
  const setWeekChanges = (next: Omit<WeekDayChanges, 'weekStart'>) =>
    onSetWeekDayChanges?.(cleanWeekDayChanges({ ...next, weekStart: weekStart(todayStr) }));
  // Short on days (H1-19): the workouts that don't fit this week and the sets they give each muscle (Weekly hard sets line 2).
  const weekWithout = useMemo(
    () => planWeekWithout(weekForecast, currentWeek, trainingPlan, exerciseCatalog),
    [weekForecast, currentWeek, trainingPlan, exerciseCatalog]
  );
  // This week's suggestions lead the Suggested changes (H1-19): pick training days, or fit the week's workouts in.
  const weekLeads: CarouselLead[] = [
    ...(askTrainingDays
      ? [
          {
            id: 'week-pick-days',
            title: 'Pick your training days',
            headline: 'Pick your training days',
            reason: 'Your workouts go on them in program order, and the week plans around them.',
            onDismiss: () => onSetTrainingDays?.([]),
            secondaryAction: (
              <button
                type="button"
                className="wk-btn-secondary self-start normal-case min-h-[44px] active:scale-95 transition-transform"
                onClick={() => {
                  triggerHaptic('light');
                  onPickTrainingDays?.();
                }}
              >
                Pick days
              </button>
            ),
          },
        ]
      : []),
    ...(proposal
      ? [
          {
            id: `week-${proposal.kind}`,
            title: proposal.headline,
            headline: proposal.headline,
            reason: proposal.reason,
            illustration: WEEK_CHANGE_ILLUSTRATION,
            onAccept:
              proposal.kind === 'add_day' && proposal.days
                ? () => {
                    triggerHaptic('success');
                    onSetWeekDayChanges?.(addDaysThisWeek(weekChanges, proposal.days as WeekdayShort[], todayStr));
                  }
                : undefined,
            onDismiss: () => setWeekChanges({ ...weekChanges, dismissed: true }),
          },
        ]
      : []),
  ];
  // Training days still ahead this week (from today, or tomorrow once today is trained), for "Can't make a day?".
  const daysAheadThisWeek = useMemo(() => {
    if (trainingDays.length === 0) return [] as WeekdayShort[];
    const trainedToday = workouts.some((w) => w.completed && workoutDay(w) === todayStr);
    return upcomingDaysThisWeek(todayStr, trainedToday).filter((wd) => trainingDays.includes(wd) || weekChanges?.added?.includes(wd));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trainingDays.join(','), weekChanges, workouts, todayStr]);
  const changedThisWeek = Boolean(weekChanges?.added?.length || weekChanges?.removed?.length);
  const describeChanges = () =>
    [
      weekChanges?.added?.length ? `${formatTrainingDays(weekChanges.added)} added` : '',
      weekChanges?.removed?.length ? `can't make ${formatTrainingDays(weekChanges.removed)}` : '',
    ]
      .filter(Boolean)
      .join('; ');
  const SIGN_ICON = { met: Check, not_met: Minus, later: Clock, not_measured: CircleDashed } as const;

  if (volumeOpen) {
    return (
      <>
        <DetailHeader title="Weekly hard sets" backLabel="Back to Program" onBack={() => setVolumeOpen(false)} />
        <WeeklyVolumeDetail
          className="mt-4"
          workouts={workouts}
          exerciseCatalog={exerciseCatalog}
          goalPhase={profile.goalPhase}
          experienceLevel={profile.experienceLevel}
          planWeek={weekVolume}
          without={weekWithout}
          workoutsLeft={weekWorkoutsLeft}
        />
      </>
    );
  }

  return (
    <>
      <PageTopGradient markerRef={progressRef} fallbackRef={progressRef} deps={[isFirstRun]} />
      <header className="relative pt-2">
        <div className="flex items-center justify-between gap-3">
          {/* Program layer: the plan the page is about. Page titles carry no eyebrow. */}
          <h1 className="wk-page-title">{formatSentenceCase(trainingPlan.name)}</h1>
          {headerAction}
        </div>
      </header>

      {/* 0. Week in review, Sunday evening to Monday noon: the week in one line, opening the full review (buildWeeklySummary). */}
      {weekInReview && (
        <section aria-labelledby="week-in-review-title" className="wk-card mt-5 flex flex-col gap-3 text-left">
          <div className="wk-card-header">
            <div className="min-w-0">
              <span className="wk-label block">
                {weekInReview.title} · {weekInReview.dates}
              </span>
              <h2 id="week-in-review-title" className="wk-title mt-1">
                {weekInReview.headline}
              </h2>
            </div>
          </div>
          <p className="wk-body" style={{ color: 'var(--color-text-secondary)' }}>
            {weekInReview.cardLine}
          </p>
          <div className="flex items-stretch gap-3">
            {weekInReview.workoutsDone > 0 && (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setReviewOpen(true);
                }}
                className="wk-button flex-1 px-3 text-center"
                style={{ background: 'var(--color-action-primary-bg)', color: 'var(--color-action-primary-fg)' }}
              >
                See your week
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                dismissReview();
              }}
              className="wk-btn-secondary flex-1 min-h-[48px] px-3 justify-center"
            >
              Dismiss
            </button>
          </div>
        </section>
      )}
      {reviewOpen && weekReview && (
        <WeekInReviewScreen
          summary={weekReview}
          onDone={() => {
            setReviewOpen(false);
            dismissReview();
          }}
          onAdjustNextWeek={
            onOpenCoachIntervention
              ? () => {
                  setReviewOpen(false);
                  onOpenCoachIntervention("I'd like to adjust next week's training.");
                }
              : undefined
          }
        />
      )}

      {/* 1. The goal (eyebrow = object type, title = its name), then the two-line verdict from
          buildPlanGoalStory, the signs it is judged on and one action for a sign not yet measured. */}
      <section ref={progressRef} aria-labelledby="plan-goal-title" className={`wk-card ${weekInReview ? 'mt-4' : 'mt-5'} flex flex-col gap-3 text-left`}>
        <div className="wk-card-header">
          <div className="min-w-0">
            <span className="wk-label block">{GOAL_TYPE_LABEL.main}</span>
            <h2 id="plan-goal-title" className="wk-title mt-1">
              {story.goalName}
            </h2>
          </div>
          {onOpenMainGoal && <CardDrillInButton onClick={onOpenMainGoal} label={`${story.goalName}. Open your main goal`} />}
        </div>
        {/* Two lines: why the plan's design suits the goal, then the verdict. The rest lives in the goal's drill-in. */}
        <CoachSummaryText text={`${story.design}\n${story.paceLine}`} splitBy="lines" swapKey={`${story.verdict}:${currentWeek.week}`} />
        {/* Only the signs the two lines above don't already state (e.g. size, or one still to measure). */}
        {story.signs.some((sign) => !sign.inSummary) && (
        <ul className="flex flex-col pt-1 border-t" style={{ borderColor: 'var(--color-border-subtle)' }} aria-label="What the goal is judged on">
          {story.signs.filter((sign) => !sign.inSummary).map((sign) => {
            const Icon = SIGN_ICON[sign.state];
            const logAction =
              sign.state === 'not_measured' ? (sign.id === 'weight' ? onLogWeight : sign.id === 'size' ? onLogWaist : undefined) : undefined;
            // What the sign actually shows ("13 of 15 lifts up", "Waist −2 cm"), not "Showing".
            const status =
              sign.state === 'met' || sign.state === 'not_met'
                ? sign.text
                : sign.state === 'later'
                ? `Judged from week ${sign.dueWeek}`
                : 'Not measured';
            return (
              <li key={sign.id} className="flex items-center justify-between gap-3" style={{ minHeight: 44 }} title={sign.text}>
                <span className="wk-subhead inline-flex items-center gap-2">
                  <Icon
                    className="w-4 h-4 shrink-0"
                    strokeWidth={2.2}
                    aria-hidden="true"
                    style={{ color: sign.state === 'met' ? 'var(--color-status-positive)' : 'var(--color-text-secondary)' }}
                  />
                  {sign.label}
                </span>
                {logAction ? (
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      logAction();
                    }}
                    className="wk-meta-title min-h-[44px] px-2 -mr-2 inline-flex items-center shrink-0 underline underline-offset-4"
                    style={{ color: 'var(--color-text-primary)' }}
                  >
                    {sign.id === 'weight' ? 'Log weight' : 'Log waist'}
                  </button>
                ) : (
                  <span className="wk-caption shrink-0" aria-label={`${sign.label}: ${status}. ${sign.text}`}>
                    {status}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
        )}
      </section>

      {phaseChangeUndo && (
        <section aria-label="Phase change applied" className="wk-card mt-4 flex items-center justify-between gap-3 text-left">
          <p className="wk-body min-w-0" style={{ color: 'var(--color-text-primary)' }}>
            Applied: {formatSentenceCase(phaseChangeUndo.label)}
          </p>
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              phaseChangeUndo.onUndo();
            }}
            className="wk-btn-secondary shrink-0 min-h-[44px]"
          >
            Undo
          </button>
        </section>
      )}

      {/* 2. Phases (Program → Phase → Week → Workout): each phase as what it gives the athlete and why (buildPlanRoadmap); the title says
          where they are. Tap another phase for its weeks. */}
      <section aria-labelledby="plan-phases-title" className="wk-card mt-4 flex flex-col gap-4 text-left">
        <div className="wk-card-header">
          <div className="min-w-0">
            <span className="wk-label block">Phases</span>
            <h2 id="plan-phases-title" className="wk-title mt-1">
              {currentStep ? `Phase ${roadmap.indexOf(currentStep) + 1} of ${roadmap.length}` : `${roadmap.length} phases`}
            </h2>
          </div>
        </div>
        <ol className="flex flex-col">
          {roadmap.map((step) => {
            const current = step.status === 'current';
            const isLast = step === roadmap[roadmap.length - 1];
            const open = current || openPhases.includes(step.phaseNumber);
            const weeks = planWeeks.filter((w) => w.phaseNumber === step.phaseNumber);
            const dotFilled = step.status !== 'upcoming';
            // The weeks on the right and the filled dot already say where each phase sits, so no "Now" or
            // "Starts in 4 weeks". Block plans: the job is the plain name, so the science name stays off screen.
            const subline = step.blockPhase ? '' : step.name;
            const heading = (
              <>
                <span className="flex items-baseline justify-between gap-2">
                  <span className="wk-subhead">{step.job}</span>
                  <span className="wk-caption shrink-0">{step.span}</span>
                </span>
                {subline && <span className="wk-caption block mt-1">{subline}</span>}
              </>
            );
            return (
              <li key={step.phaseNumber} className="flex gap-3">
                <span className="flex flex-col items-center shrink-0" style={{ width: 14 }} aria-hidden="true">
                  <span
                    style={{
                      width: 12,
                      height: 12,
                      marginTop: 5,
                      borderRadius: 999,
                      background: dotFilled ? 'var(--color-text-primary)' : 'transparent',
                      border: `1.5px solid ${dotFilled ? 'var(--color-text-primary)' : 'var(--color-text-secondary)'}`,
                    }}
                  />
                  {/* The line joins a phase to the next; the last phase has none. */}
                  {!isLast && <span className="flex-1" style={{ width: 1.5, marginTop: 4, background: 'var(--color-border-strong)' }} />}
                </span>
                <div className={`min-w-0 flex-1 ${isLast ? '' : 'pb-5'}`}>
                  {current ? (
                    <div>{heading}</div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        setOpenPhases((o) => (o.includes(step.phaseNumber) ? o.filter((n) => n !== step.phaseNumber) : [...o, step.phaseNumber]));
                      }}
                      aria-expanded={open}
                      aria-label={`${step.job}, ${step.span}${step.status === 'done' ? ', done' : ''}. ${open ? 'Hide' : 'Show'} its workouts`}
                      className="wk-hit w-full text-left"
                    >
                      {heading}
                    </button>
                  )}
                  {/* The phase you're in reads at full strength; the others step back, so the eye lands on now. */}
                  <p className="wk-body mt-2" style={current ? undefined : { color: 'var(--wk-muted)' }}>{step.line}</p>

                  {!current && open && (
                    <div className="flex flex-col gap-3 mt-3">
                      {weeks.map((w) => (
                        <div key={w.week} id={`plan-week-${w.week}`} className="flex flex-col gap-2 scroll-mt-20">
                          <p className="wk-caption">
                            Week {w.week}
                            {w.rule ? ` · ${w.rule}` : ''}
                          </p>
                          <ObjectRowList>{w.workouts.map(renderWorkoutRow)}</ObjectRowList>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      {/* 3. This week (H1-19 hierarchy): is the week on track, the recommended change as a nested card, the workouts,
          then the sets per muscle they give (a drill-in). Active days stay off: they add no sets per muscle. No start
          button; the Workout tab starts workouts. */}
      <section aria-labelledby="plan-week-title" className="wk-card mt-4 flex flex-col gap-3 text-left">
        <div className="wk-card-header">
          <div className="min-w-0">
            <span className="wk-label block">This week</span>
            <h2 id="plan-week-title" className="wk-title mt-1">
              Week {currentWeek.week}
            </h2>
          </div>
        </div>
        <div className="flex flex-col">
          <ObjectRowList ariaLabel="This week's workouts">{currentWeek.workouts.filter((w) => !w.isActive).map(renderWorkoutRow)}</ObjectRowList>
        {onSetWeekDayChanges && changedThisWeek && (
          <p className="wk-caption flex flex-wrap items-center gap-x-2">
            <span>This week only: {describeChanges()}.</span>
            <button
              type="button"
              className="wk-meta-title min-h-[44px] underline"
              style={{ color: 'var(--color-text-secondary)' }}
              onClick={() => {
                triggerHaptic('light');
                onSetWeekDayChanges(undefined);
              }}
            >
              Undo
            </button>
          </p>
        )}
            {onSetWeekDayChanges && daysAheadThisWeek.length + (weekChanges?.removed?.length ?? 0) > 0 && (
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  aria-expanded={cantMakeOpen}
                  className="wk-meta-title self-start min-h-[44px] underline"
                  style={{ color: 'var(--color-text-secondary)' }}
                  onClick={() => {
                    triggerHaptic('light');
                    setCantMakeOpen((v) => !v);
                  }}
                >
                  Can&apos;t make a day this week?
                </button>
                {cantMakeOpen && (
                  <div role="group" aria-label="Days you can't make this week" className="flex flex-wrap gap-2">
                    {TRAINING_WEEKDAYS.filter((d) => daysAheadThisWeek.includes(d) || weekChanges?.removed?.includes(d)).map((d) => {
                      const off = Boolean(weekChanges?.removed?.includes(d));
                      return (
                        <button
                          key={d}
                          type="button"
                          aria-pressed={off}
                          className="wk-subhead min-h-[44px] px-4 rounded-full"
                          style={{
                            background: off ? 'var(--color-state-selected-soft)' : 'var(--wk-raised)',
                            border: `1px solid ${off ? 'var(--color-state-selected)' : 'var(--color-border-subtle)'}`,
                            color: 'var(--color-text-primary)',
                          }}
                          onClick={() => {
                            triggerHaptic('light');
                            const removed = off ? (weekChanges?.removed ?? []).filter((x) => x !== d) : [...(weekChanges?.removed ?? []), d];
                            setWeekChanges({ ...weekChanges, removed, added: (weekChanges?.added ?? []).filter((x) => x !== d), dismissed: undefined });
                          }}
                        >
                          {off ? `Not ${d}` : d}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
        </div>
        <WeeklyVolumeCard
          workouts={workouts}
          exerciseCatalog={exerciseCatalog}
          goalPhase={profile.goalPhase}
          experienceLevel={profile.experienceLevel}
          planWeek={weekVolume}
          without={weekWithout}
          workoutsLeft={weekWorkoutsLeft}
          onOpen={() => {
            triggerHaptic('light');
            setVolumeOpen(true);
            window.scrollTo({ top: 0 });
          }}
        />
      </section>

      {/* 4. Adjustments: every suggestion, most important first (swiped when there is more than one), then the
          changes accepted. */}
      {(weekLeads.length > 0 || (onAcceptIntervention && onDismissIntervention && coachInterventions.length > 0)) && (
        <ProgramAdaptationCarousel
          leads={weekLeads}
          interventions={onAcceptIntervention && onDismissIntervention ? coachInterventions : []}
          onAccept={(i) => onAcceptIntervention?.(i)}
          onDismiss={(i) => onDismissIntervention?.(i)}
          className="mt-4"
        />
      )}

      {activeOverrides.length > 0 && (
        <section aria-labelledby="program-adaptations-title" className="wk-card mt-4 flex flex-col gap-3">
          <div className="wk-card-header">
            <div>
              <h2 id="program-adaptations-title" className="wk-h1">
                Changes to your program
              </h2>
              <p className="wk-caption mt-1">
                {activeOverrides.length} {activeOverrides.length === 1 ? 'change' : 'changes'} you accepted
              </p>
            </div>
            {(onClearProgramOverrides || onOpenCoachIntervention) && (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  if (onClearProgramOverrides) {
                    onClearProgramOverrides(trainingPlan.id);
                  } else {
                    onOpenCoachIntervention?.('Clear my program customizations');
                  }
                }}
                className="wk-meta-title min-h-[44px] px-2 -my-2 inline-flex items-center shrink-0"
                style={{ color: 'var(--color-text-secondary)' }}
              >
                Reset all
              </button>
            )}
          </div>

          <ul className="flex flex-col">
            {activeOverrides.map((ov, idx) => (
              <li
                key={ov.id}
                className={`flex items-center justify-between gap-2 ${idx > 0 ? 'pt-3 mt-3 border-t' : ''}`}
                style={idx > 0 ? { borderColor: 'var(--color-border-subtle)' } : undefined}
              >
                <div className="min-w-0">
                  <div className="wk-body" style={{ color: 'var(--color-text-primary)' }}>
                    {describeProgramOverride(ov, exerciseNameById)}
                  </div>
                  {ov.reason && <p className="wk-caption mt-1">{ov.reason}</p>}
                </div>
                {onRemoveProgramOverride && (
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      onRemoveProgramOverride(ov.id);
                    }}
                    aria-label={`Remove change: ${describeProgramOverride(ov, exerciseNameById)}`}
                    className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center shrink-0"
                    style={{ color: 'var(--color-text-secondary)' }}
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {viewing?.session && (
        <PastWorkoutModal
          workoutNumber={viewing.workoutNumber}
          title={viewing.label}
          session={workouts.find((w) => w.id === viewing.session!.id) ?? viewing.session}
          onSelectExercise={(ex) => setInspectedExerciseId(ex.exerciseId)}
          onSaveWorkout={onUpdatePastWorkout}
          onDeleteWorkout={onDeletePastWorkout}
          onClose={() => setViewing(null)}
        />
      )}

      {inspectedExercise && (
        <ExerciseDetailModal
          exercise={inspectedExercise.exercise}
          athleteSex={profile.gender}
          athleteAge={standardsAge(profile)}
          exerciseDef={inspectedExercise.exerciseDef}
          exerciseCatalog={exerciseCatalog}
          workouts={workouts}
          biometrics={biometrics}
          bodyweightKg={bodyweightKg}
          goalPhase={profile.goalPhase}
          readinessState={readinessState}
          onAskCoach={
            onOpenCoachIntervention
              ? () =>
                  onOpenCoachIntervention(
                    `Review my progress and form cues for ${formatSentenceCase(inspectedExercise.exercise.name)}`
                  )
              : undefined
          }
          onClose={() => setInspectedExerciseId(null)}
        />
      )}
    </>
  );
};
