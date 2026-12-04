import React, { useMemo, useRef, useState } from 'react';
import { Check, ChevronRight, CircleDashed, Clock, Minus, X } from 'lucide-react';
import { PageTopGradient } from '../common/PageTopGradient';
import { BiometricLog, ExerciseDefinition, ReadinessState, UserProfile, WorkoutSession } from '../../engine/types';
import { CoachIntervention, detectCoachInterventions } from '../../services/coachInterventions';
import { buildAthleteKnowledgeGraph } from '../../engine/knowledgeGraph';
import { resolveActivePlan } from '../../engine/trainingPlans';
import { activePlanWeekVolume, calculateWeeklyMuscleVolume } from '../../services/storage';
import {
  PlanWorkoutOverview,
  TrainingPlan,
  buildPlanOverview,
  buildPlanRoadmap,
  buildPlanWeeks,
} from '../../engine/muscleBuildingProgram';
import { buildPlanGoalStory } from '../../services/athleteGoals';
import { CoachSummaryText } from '../common/CoachSummaryText';
import { ActivityLog, describeActivity } from '../../engine/activeDays';
import { triggerHaptic } from '../../utils/haptics';
import { formatSentenceCase } from '../../utils/typography';
import { PastWorkoutModal } from './PastWorkoutModal';
import { WeeklyVolumeCard } from './WeeklyVolumeCard';
import { ProgramAdaptationCarousel } from './ProgramAdaptationCarousel';
import { ExerciseDetailModal } from '../train/ExerciseDetailModal';
import { buildInspectExerciseSession } from '../../services/exerciseDetails';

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

interface ProgramPlanViewProps {
  /** The athlete's plan: the goal-based starter plan, or the muscle plan on the owner's account. */
  trainingPlan: TrainingPlan;
  /** Active days, for plans with a weekly active day. */
  activities?: ActivityLog[];
  onLogActivity?: () => void;
  workouts: WorkoutSession[];
  biometrics: BiometricLog[];
  profile: UserProfile;
  exerciseCatalog: ExerciseDefinition[];
  readinessState: ReadinessState;
  bodyweightKg: number;
  /** Plan number of the workout already loaded on the Workout tab. */
  activeProgramWorkoutNumber?: number;
  onLaunchWorkoutNumber?: (workoutNumber: number) => void;
  onBackToWorkout?: () => void;
  /** Opens Treise coach with a pre-filled HITL program adaptation prompt. */
  onOpenCoachIntervention?: (prompt: string) => void;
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
}

/**
 * The Program page's job: the athlete's plan. What it's for, where they are (week, phase, what the
 * week asks for), this week's workouts, suggested and applied changes, then the whole plan phase by
 * phase and week by week. Today's workout lives on the Workout tab; results live on Progress.
 */
export const ProgramPlanView: React.FC<ProgramPlanViewProps> = ({
  trainingPlan,
  activities = [],
  onLogActivity,
  workouts,
  biometrics,
  profile,
  exerciseCatalog,
  readinessState,
  bodyweightKg,
  activeProgramWorkoutNumber,
  onLaunchWorkoutNumber,
  onBackToWorkout,
  onOpenCoachIntervention,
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
}) => {
  const plan = useMemo(
    () => buildPlanOverview(workouts, trainingPlan, activities, profile.planCycleStarts, profile.planStartWorkouts),
    [workouts, trainingPlan, activities, profile.planCycleStarts, profile.planStartWorkouts]
  );
  const TOTAL = trainingPlan.templates.length;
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
      buildAthleteKnowledgeGraph(
        workouts,
        biometrics,
        exerciseCatalog,
        profile,
        weeklyVolume,
        activities
      ),
    [workouts, biometrics, exerciseCatalog, profile, weeklyVolume, activities]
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
  const totalWeeks = planWeeks.length;
  // Program layer: is the plan getting the athlete to their goal, and the road there.
  const story = useMemo(
    () =>
      buildPlanGoalStory({
        profile,
        workouts,
        biometrics,
        activities,
        bodyweightKg,
        plan: trainingPlan,
        overview: plan,
        // The graph's Goal expectation, when this page shows the plan the graph measured.
        expectation: trainingPlan.id === resolveActivePlan(profile).id ? knowledgeGraph.goalExpectation : undefined,
      }),
    [profile, workouts, biometrics, activities, bodyweightKg, trainingPlan, plan, knowledgeGraph]
  );
  const roadmap = useMemo(() => buildPlanRoadmap(trainingPlan, plan, profile.goalPhase), [trainingPlan, plan, profile.goalPhase]);
  // Week layer: sets per muscle logged in this plan week against what the week prescribes.
  const planWeekVolume = useMemo(
    () => activePlanWeekVolume(profile, workouts, exerciseCatalog, activities),
    [profile, workouts, exerciseCatalog, activities]
  );
  // Workout layer: each workout's main lifts (the template's, or what was done).
  const mainLifts = (w: PlanWorkoutOverview): string => {
    const names = (w.session?.exercises ?? trainingPlan.templates.find((t) => t.workoutNumber === w.workoutNumber)?.exercises ?? []).map((ex) => ex.name);
    if (names.length === 0) return '';
    const first = formatSentenceCase(names[0].replace(/\s*\([^)]*\)\s*/g, ' ').trim());
    return names.length > 1 ? `${first} + ${names.length - 1} more` : first;
  };
  const [showAllSuggestions, setShowAllSuggestions] = useState(false);
  const [openPhases, setOpenPhases] = useState<number[]>([]);

  const openWorkout = (w: PlanWorkoutOverview) => {
    triggerHaptic('light');
    if (w.isActive) {
      if (w.status === 'due') onLogActivity?.();
      return;
    }
    if (w.status === 'done' && w.session) {
      setViewing(w);
    } else if (w.status === 'next') {
      if (activeProgramWorkoutNumber === w.workoutNumber && onBackToWorkout) onBackToWorkout();
      else onLaunchWorkoutNumber?.(w.workoutNumber);
    }
  };

  const rowStyle: React.CSSProperties = {
    minHeight: 56,
    borderRadius: 12,
    paddingLeft: 16,
    paddingRight: 16,
    paddingTop: 8,
    paddingBottom: 8,
    gap: 12,
  };

  /** One workout (or active day) in a week: what it is, how big, and its status. */
  const renderWorkoutRow = (w: PlanWorkoutOverview) => {
    const done = w.status === 'done';
    const isNext = w.status === 'next';
    const isDue = w.status === 'due' && Boolean(onLogActivity);
    const name = formatSentenceCase(w.label);
    const detail = w.isActive
      ? w.activity
        ? describeActivity(w.activity)
        : '20+ minutes of anything active'
      : mainLifts(w) || `${w.exerciseCount} exercises · ${w.setCount} sets`;
    const tappable = (done && !w.isActive) || isNext || isDue;
    const content = (
      <>
        <span className="min-w-0 flex-1">
          <span className="wk-subhead block truncate">{name}</span>
          <span className="wk-caption block truncate mt-1">{detail}</span>
        </span>
        {done && (
          <span className="wk-pill shrink-0 inline-flex items-center gap-1" style={{ color: 'var(--color-status-positive)' }}>
            <Check className="w-4 h-4" strokeWidth={2.4} aria-hidden="true" />
            Done
          </span>
        )}
        {isNext && (
          <span className="wk-pill shrink-0" style={{ color: 'var(--color-text-primary)' }}>
            Up next
          </span>
        )}
        {isDue && <span className="wk-pill shrink-0">Log it</span>}
        {tappable && (
          <ChevronRight className="wk-chevron shrink-0" style={{ color: 'var(--color-text-primary)' }} strokeWidth={2} aria-hidden="true" />
        )}
      </>
    );
    const background = isNext ? 'var(--color-action-secondary-bg)' : 'var(--wk-raised)';
    return (
      <li key={w.workoutNumber}>
        {tappable ? (
          <button
            type="button"
            onClick={() => openWorkout(w)}
            aria-label={
              isDue ? `${name}, this week. Log an active session` : done ? `${name}, completed. View workout` : `${name}, up next. Open workout`
            }
            className="wk-hit w-full flex items-center text-left"
            style={{ ...rowStyle, background, border: isNext ? '1px solid var(--color-border-strong)' : undefined }}
          >
            {content}
          </button>
        ) : (
          <div className="flex items-center" style={{ ...rowStyle, background }}>
            {content}
          </div>
        )}
      </li>
    );
  };

  const nextWorkout = currentWeek.workouts.find((w) => w.status === 'next' && !w.isActive);
  const SIGN_ICON = { met: Check, not_met: Minus, later: Clock, not_measured: CircleDashed } as const;

  return (
    <>
      <PageTopGradient markerRef={progressRef} fallbackRef={progressRef} deps={[isFirstRun]} />
      <header className="relative pt-2">
        <p className="wk-caption">
          {story.goalName} · Week {currentWeek.week} of {totalWeeks}
          {isFirstRun ? '' : ` · Run ${plan.cycleNumber}`}
        </p>
        <div className="relative flex items-center justify-start pr-12 mt-1">
          {/* Program layer: the plan the page is about; the caption says what it's for and where you are. */}
          <h1 className="wk-page-title">{formatSentenceCase(trainingPlan.name)}</h1>
          {headerAction}
        </div>
      </header>

      {/* 1. Is it working? (action card: header, two-line summary, the signs it is judged on, one action
          for a sign not yet measured). Lines and verdict from buildPlanGoalStory. */}
      <section ref={progressRef} aria-labelledby="plan-goal-title" className="wk-card mt-5 flex flex-col gap-3 text-left">
        <div className="wk-card-header">
          <h2 id="plan-goal-title" className="wk-title">
            Is it working?
          </h2>
          <span className="wk-pill shrink-0">{story.verdictLabel}</span>
        </div>
        <CoachSummaryText text={`${story.lines[0]}\n${story.lines[1]} ${story.expectation}`} splitBy="lines" swapKey={`${story.verdict}:${currentWeek.week}`} />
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

      {/* 2. The roadmap: each phase as the job it does for the goal (buildPlanRoadmap), the current one
          open with its weeks, this week's workouts and the one action. Tap another phase for its weeks. */}
      <section aria-labelledby="plan-roadmap-title" className="wk-card mt-4 flex flex-col gap-4 text-left">
        <div>
          <div className="wk-card-header">
            <h2 id="plan-roadmap-title" className="wk-title">
              Your roadmap
            </h2>
          </div>
          <p className="wk-caption mt-1">
            {plan.completedCount} of {TOTAL} workouts done
          </p>
        </div>
        <ol className="flex flex-col">
          {roadmap.map((step) => {
            const current = step.status === 'current';
            const open = current || openPhases.includes(step.phaseNumber);
            const weeks = planWeeks.filter((w) => w.phaseNumber === step.phaseNumber);
            const dotFilled = step.status !== 'upcoming';
            const when = current ? 'now' : step.status === 'done' ? 'done' : step.startsIn;
            const subline = step.blockPhase
              ? when
                ? `${when.charAt(0).toUpperCase()}${when.slice(1)}`
                : ''
              : `${step.name}${when ? ` · ${when}` : ''}`;
            const heading = (
              <>
                <span className="flex items-baseline justify-between gap-2">
                  <span className="wk-subhead">{step.job}</span>
                  <span className="wk-caption shrink-0">{step.span}</span>
                </span>
                {/* Block plans: the job above is the plain name, so the block's science name stays off screen. */}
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
                  <span className="flex-1" style={{ width: 1.5, marginTop: 4, background: 'var(--color-border-strong)' }} />
                </span>
                <div className="min-w-0 flex-1 pb-5">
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
                      aria-label={`${step.job}, ${step.span}${when ? `, ${when}` : ''}. ${open ? 'Hide' : 'Show'} its workouts`}
                      className="wk-hit w-full text-left"
                    >
                      {heading}
                    </button>
                  )}
                  <p className="wk-body mt-2">{step.line}</p>

                  {current && (
                    <div className="flex flex-col gap-3 mt-3">
                      {weeks.length > 1 && (
                        <div className="flex gap-1" role="img" aria-label={`Week ${currentWeek.week}, ${weeks.indexOf(currentWeek) + 1} of ${weeks.length} in this phase`}>
                          {weeks.map((w) => (
                            <span
                              key={w.week}
                              className="flex-1"
                              style={{
                                height: 6,
                                borderRadius: 3,
                                background:
                                  w.week < currentWeek.week || w.status === 'done'
                                    ? 'var(--color-status-positive)'
                                    : w.week === currentWeek.week
                                    ? 'var(--color-text-secondary)'
                                    : 'var(--color-border-strong)',
                              }}
                            />
                          ))}
                        </div>
                      )}
                      <p className="wk-caption">
                        Week {currentWeek.week}
                        {currentWeek.rule ? ` · ${currentWeek.rule}` : ''}
                      </p>
                      <ol className="flex flex-col gap-2">{currentWeek.workouts.map(renderWorkoutRow)}</ol>
                      {nextWorkout && (
                        <button
                          type="button"
                          onClick={() => openWorkout(nextWorkout)}
                          className="wk-button w-full active:scale-[0.98] transition-transform"
                          style={{ background: 'var(--color-action-primary-bg)', color: 'var(--color-action-primary-fg)' }}
                        >
                          Start {(() => { const n = formatSentenceCase(nextWorkout.label); return `${n.charAt(0).toLowerCase()}${n.slice(1)}`; })()}
                        </button>
                      )}
                      <WeeklyVolumeCard
                        embedded
                        workouts={workouts}
                        exerciseCatalog={exerciseCatalog}
                        goalPhase={profile.goalPhase}
                        experienceLevel={profile.experienceLevel}
                        planWeek={planWeekVolume && planWeekVolume.week === currentWeek.week ? planWeekVolume : undefined}
                      />
                    </div>
                  )}

                  {!current && open && (
                    <div className="flex flex-col gap-3 mt-3">
                      {weeks.map((w) => (
                        <div key={w.week} id={`plan-week-${w.week}`} className="flex flex-col gap-2 scroll-mt-20">
                          <p className="wk-caption">
                            Week {w.week}
                            {w.rule ? ` · ${w.rule}` : ''}
                          </p>
                          <ol className="flex flex-col gap-2">{w.workouts.map(renderWorkoutRow)}</ol>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </li>
            );
          })}
          <li className="flex gap-3">
            <span className="flex flex-col items-center shrink-0" style={{ width: 14 }} aria-hidden="true">
              <span style={{ width: 12, height: 12, marginTop: 5, borderRadius: 3, border: '1.5px dashed var(--color-text-secondary)' }} />
            </span>
            <div className="min-w-0 flex-1">
              <span className="wk-subhead block">Next run</span>
              <p className="wk-body mt-1">Starts from the weights you end on.</p>
            </div>
          </li>
        </ol>
      </section>

      {/* 3. Adjustments: the most important suggestion, the rest on request, then the changes accepted. */}
      {onAcceptIntervention && onDismissIntervention && coachInterventions.length > 0 && (
        <>
          <ProgramAdaptationCarousel
            interventions={showAllSuggestions ? coachInterventions : coachInterventions.slice(0, 1)}
            onAccept={onAcceptIntervention}
            onDismiss={onDismissIntervention}
            className="mt-4"
          />
          {coachInterventions.length > 1 && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setShowAllSuggestions((v) => !v);
              }}
              className="wk-meta-title min-h-[44px] w-full mt-1 inline-flex items-center justify-center"
              style={{ color: 'var(--color-text-secondary)' }}
            >
              {showAllSuggestions
                ? 'Show one suggestion'
                : `${coachInterventions.length - 1} more ${coachInterventions.length === 2 ? 'suggestion' : 'suggestions'}`}
            </button>
          )}
        </>
      )}

      {activeOverrides.length > 0 && (
        <section aria-labelledby="program-adaptations-title" className="wk-card mt-4 flex flex-col gap-3">
          <div className="wk-card-header">
            <div>
              <h2 id="program-adaptations-title" className="wk-h1">
                Changes to your plan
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
                    aria-label={`Remove adaptation: ${describeProgramOverride(ov, exerciseNameById)}`}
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
          exerciseDef={inspectedExercise.exerciseDef}
          exerciseCatalog={exerciseCatalog}
          workouts={workouts}
          biometrics={biometrics}
          bodyweightKg={bodyweightKg}
          goalPhase={profile.goalPhase}
          readinessState={readinessState}
          intervention={coachInterventions.find((i) => i.exerciseId === inspectedExercise.exercise.exerciseId)}
          onAcceptIntervention={onAcceptIntervention}
          onDismissIntervention={onDismissIntervention}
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
