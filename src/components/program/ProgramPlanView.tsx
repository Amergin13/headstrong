import React, { useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronRight, X } from 'lucide-react';
import { PageTopGradient } from '../common/PageTopGradient';
import { BiometricLog, ExerciseDefinition, ReadinessState, UserProfile, WorkoutSession } from '../../engine/types';
import { CoachIntervention, detectCoachInterventions } from '../../services/coachInterventions';
import { buildAthleteKnowledgeGraph } from '../../engine/knowledgeGraph';
import { activePlanWeekVolume, calculateWeeklyMuscleVolume } from '../../services/storage';
import { GOAL_DISPLAY_NAME } from '../../utils/goalNames';
import {
  PlanWorkoutOverview,
  TrainingPlan,
  buildPlanOverview,
  buildPlanWeeks,
  describePlanShape,
  describePlanWeek,
} from '../../engine/muscleBuildingProgram';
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
  // Program layer: the goal and how the phases add up to it.
  // Program layer: the goal (the phases are listed in The whole plan, so the shape is not repeated here).
  const planShape = describePlanShape(trainingPlan);
  const planLine = trainingPlan.followsBlock && profile.goalPhase
    ? GOAL_DISPLAY_NAME[profile.goalPhase]
    : `${planShape.charAt(0).toUpperCase()}${planShape.slice(1)}.`;
  // Phase layer, in plain words: "Building volume", "Going heavier", "Deload" (the purpose, not the industry term).
  const plainPhase = (d: { blockPhase?: string; purpose?: string }, label: string): string => {
    const purpose = d.blockPhase ? d.purpose : undefined;
    if (!purpose) return label;
    const p = purpose.replace(/^a /, '');
    return `${p.charAt(0).toUpperCase()}${p.slice(1)}`;
  };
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
  const [openWeeks, setOpenWeeks] = useState<number[]>([]);

  const toggleWeek = (week: number) => {
    triggerHaptic('light');
    setOpenWeeks((open) => (open.includes(week) ? open.filter((w) => w !== week) : [...open, week]));
  };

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

  return (
    <>
      <PageTopGradient markerRef={progressRef} fallbackRef={progressRef} deps={[isFirstRun]} />
      <header className="relative pt-2">
        <div className="relative flex items-center justify-start pr-12">
          <h1 className="wk-page-title">{formatSentenceCase(trainingPlan.name)}</h1>
          {headerAction}
        </div>
        {/* Program layer: the goal and how the phases serve it. */}
        <p className="wk-body mt-2 max-w-prose">{planLine}</p>
      </header>

      {/* 1. This week (focal): its phase and what the phase is for, what the week asks, its workouts
          (Up next is the focal row), and the sets per muscle the week adds up to. */}
      <section ref={progressRef} aria-labelledby="plan-now-title" className="wk-card mt-5 flex flex-col gap-3 text-left">
        <div>
          <div className="wk-card-header">
            <h2 id="plan-now-title" className="wk-h1">
              Week {currentWeek.week} of {totalWeeks}
            </h2>
            <span className="wk-pill shrink-0">{plainPhase(currentWeek, currentWeek.phaseLabel)}</span>
          </div>
          {currentWeek.rule && <p className="wk-body mt-1">{currentWeek.rule}</p>}
        </div>
        <ol className="flex flex-col gap-2">{currentWeek.workouts.map(renderWorkoutRow)}</ol>
        <WeeklyVolumeCard
          embedded
          workouts={workouts}
          exerciseCatalog={exerciseCatalog}
          goalPhase={profile.goalPhase}
          experienceLevel={profile.experienceLevel}
          planWeek={planWeekVolume && planWeekVolume.week === currentWeek.week ? planWeekVolume : undefined}
        />
      </section>

      {/* 2. Suggested and applied changes to the plan (a phase-timing change can be undone in one tap). */}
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

      {onAcceptIntervention && onDismissIntervention && (
        <>
          {/* One suggestion at a time (the most important); the rest on request. */}
          <ProgramAdaptationCarousel
            interventions={showAllSuggestions ? coachInterventions : coachInterventions.slice(0, 1)}
            onAccept={onAcceptIntervention}
            onDismiss={onDismissIntervention}
            compact
            className="mt-4"
          />
          {coachInterventions.length > 1 && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setShowAllSuggestions((v) => !v);
              }}
              className="wk-btn-secondary w-full mt-3 min-h-[44px]"
            >
              {showAllSuggestions ? 'Show one suggestion' : `See all ${coachInterventions.length} suggestions`}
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

      {/* 3. The whole plan, in one card: each phase as a label over its weeks (tap a week for its workouts). */}
      <section aria-labelledby="plan-all-weeks-title" className="wk-card mt-4 flex flex-col gap-4 text-left">
        <div>
          <div className="wk-card-header">
          <h2 id="plan-all-weeks-title" className="wk-h1">
            The whole plan
          </h2>
          </div>
          <p className="wk-caption mt-1">
            {plan.completedCount} of {TOTAL} workouts done{isFirstRun ? '' : ` · Run ${plan.cycleNumber}`}
          </p>
        </div>
        {trainingPlan.phases.map((phase) => {
          const weeks = planWeeks.filter((w) => w.phaseNumber === phase.phaseNumber);
          if (weeks.length === 0) return null;
          // The phase's own name and purpose (its last week is never a calibration week).
          const described = describePlanWeek(trainingPlan, phase.weeks[1]);
          const multiWeek = phase.weeks[0] !== phase.weeks[1];
          const span = multiWeek ? `Weeks ${phase.weeks[0]}–${phase.weeks[1]}` : `Week ${phase.weeks[0]}`;
          return (
            <div key={phase.phaseNumber} className="flex flex-col gap-2">
              <div>
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="wk-label">{plainPhase(described, described.label)}</h3>
                  <span className="wk-caption shrink-0">{span}</span>
                </div>
              </div>
              <ol className="flex flex-col gap-2">
                {weeks.map((w) => {
                  const isOpen = openWeeks.includes(w.week);
                  const isCurrent = w.week === currentWeek.week;
                  return (
                    <li key={w.week} id={`plan-week-${w.week}`} className="scroll-mt-20">
                      <button
                        type="button"
                        onClick={() => toggleWeek(w.week)}
                        aria-expanded={isOpen}
                        aria-label={`Week ${w.week}, ${plainPhase(w, w.phaseLabel)}${isCurrent ? ', this week' : w.status === 'done' ? ', done' : ''}: ${w.doneCount} of ${w.total} done`}
                        className="wk-raised wk-hit w-full flex items-center gap-3 text-left"
                        style={{ minHeight: 48, border: isCurrent ? '1px solid var(--color-border-strong)' : undefined }}
                      >
                        <span className="min-w-0 flex-1 flex items-baseline gap-2">
                          <span className="wk-subhead">
                            Week {w.week}
                            {w.phaseLabel !== described.label ? `: ${plainPhase(w, w.phaseLabel)}` : ''}
                          </span>
                          {isCurrent && <span className="wk-caption">This week</span>}
                        </span>
                        {/* The current week is marked by its border (and announced in its label). */}
                        {!isCurrent && w.status === 'done' ? (
                          <Check className="w-4 h-4 shrink-0" strokeWidth={2.4} style={{ color: 'var(--color-status-positive)' }} aria-label="Done" />
                        ) : null}
                        <span className="wk-caption shrink-0 tabular-nums">
                          {w.doneCount}/{w.total}
                        </span>
                        <ChevronDown
                          className="w-4 h-4 shrink-0 transition-transform"
                          style={{ color: 'var(--color-text-secondary)', transform: isOpen ? 'rotate(180deg)' : undefined }}
                          aria-hidden="true"
                        />
                      </button>
                      {isOpen && (
                        <div className="flex flex-col gap-2 mt-2 pl-2">
                          {w.rule && <p className="wk-caption">{w.rule}</p>}
                          <ol className="flex flex-col gap-2">{w.workouts.map(renderWorkoutRow)}</ol>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ol>
            </div>
          );
        })}
      </section>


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
