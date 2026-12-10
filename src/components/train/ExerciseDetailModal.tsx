import { formatLength } from '../../utils/units';
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ExternalLink, PlayCircle, Sparkles, X } from 'lucide-react';
import { InterventionActionBar } from '../common/Header';
import type { CoachIntervention } from '../../services/coachInterventions';
import {
  BiometricLog,
  ExerciseDefinition,
  ExerciseSession,
  GoalPhase,
  ProgressionPrescription,
  ReadinessState,
  WorkoutSession,
} from '../../engine/types';
import { isTimedExercise } from '../../engine/e1rm';
import { buildExerciseInsight, ExerciseInsight } from '../../services/exerciseInsight';
import {
  buildExerciseDetailModel,
  ExerciseLoggedSessionEntry,
} from '../../services/exerciseDetails';
import { formatSentenceCase } from '../../utils/typography';
import { triggerHaptic } from '../../utils/haptics';
import { useUnits } from '../../utils/unitsContext';
import { formatWorkoutDate } from '../../utils/date';
import { CoachSummaryText } from '../common/CoachSummaryText';
import { StatRow } from '../analytics/ProgressOverviewCards';
import { ProgressChartCard } from '../analytics/ProgressChartCard';
import { buildExerciseProgressChart } from '../../services/progressSeries';
import { HeaderActionButton } from '../common/Header';

export type ExerciseDetailTab = 'overview' | 'history';

/** The exercise itself, then its progress and sessions: the same two tabs from every entry point. */
const TABS: { id: ExerciseDetailTab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'history', label: 'History' },
];

export interface ExerciseDetailModalProps {
  exercise: ExerciseSession;
  exerciseDef?: ExerciseDefinition;
  exerciseCatalog?: ExerciseDefinition[];
  workouts?: WorkoutSession[];
  activeWorkout?: WorkoutSession;
  biometrics?: BiometricLog[];
  insight?: ExerciseInsight;
  bodyweightKg?: number;
  muscleLabel?: string;
  goalPhase?: GoalPhase;
  prescription?: ProgressionPrescription;
  readinessState?: ReadinessState;
  /** Opened from an exercise card in today's workout: adds the Today section with the target, tempo and warm-up. */
  fromWorkout?: boolean;
  /** Optional starting tab; defaults to Overview for a consistent view from every entry point. */
  initialTab?: ExerciseDetailTab;
  onAddSet?: (isWarmup?: boolean) => void;
  onOpenSwap?: () => void;
  onOpenPlateCalc?: (weightKg: number) => void;
  /** Contextual OOUX HITL intervention surfaced for this movement, when applicable. */
  intervention?: CoachIntervention;
  /** Directly accepts the surfaced intervention and persists changes across the product. */
  onAcceptIntervention?: (intervention: CoachIntervention) => void;
  /** Directly dismisses the surfaced intervention and persists dismissal across the product. */
  onDismissIntervention?: (intervention: CoachIntervention) => void;
  /** Launches Treise coach with a contextual HITL adaptation prompt for this movement. */
  onAskCoachToAdapt?: (prompt: string, exerciseId?: string) => void;
  /** Opens Treise coach focused on this exercise without auto-submitting a mutation. */
  onAskCoach?: (exerciseId: string) => void;
  onClose: () => void;
}


export const ExerciseDetailModal: React.FC<ExerciseDetailModalProps> = ({
  exercise,
  exerciseDef,
  exerciseCatalog,
  workouts = [],
  biometrics,
  insight,
  bodyweightKg = 0,
  muscleLabel,
  goalPhase = 'Lean Bulk',
  prescription,
  readinessState = 'Normal',
  fromWorkout = false,
  initialTab = 'overview',
  intervention,
  onAcceptIntervention,
  onDismissIntervention,
  onAskCoachToAdapt,
  onClose,
}) => {
  const units = useUnits();
  const uid = useId();
  const pressedBackdrop = useRef(false);
  const scrollBodyRef = useRef<HTMLDivElement>(null);
  const [activeTab, setActiveTab] = useState<ExerciseDetailTab>(initialTab);
  const [resolvingIntervention, setResolvingIntervention] = useState<{
    item: CoachIntervention;
    phase: 'accepted' | 'exiting' | 'dismissing';
  } | null>(null);
  const interventionTimersRef = useRef<number[]>([]);
  const isTimed = isTimedExercise(exercise);

  useEffect(() => {
    return () => {
      interventionTimersRef.current.forEach((id) => window.clearTimeout(id));
      interventionTimersRef.current = [];
    };
  }, []);

  const scheduleIntervention = (fn: () => void, ms: number) => {
    const id = window.setTimeout(fn, ms);
    interventionTimersRef.current.push(id);
  };

  const displayIntervention = resolvingIntervention?.item ?? intervention;
  const isInterventionAccepted =
    resolvingIntervention?.phase === 'accepted' || resolvingIntervention?.phase === 'exiting';
  const isInterventionFading =
    resolvingIntervention?.phase === 'exiting' || resolvingIntervention?.phase === 'dismissing';

  const handleAcceptDetailIntervention = (item: CoachIntervention) => {
    if (resolvingIntervention || !onAcceptIntervention) return;
    triggerHaptic('success');
    setResolvingIntervention({ item, phase: 'accepted' });
    onAcceptIntervention(item);
    scheduleIntervention(
      () => setResolvingIntervention((prev) => (prev ? { ...prev, phase: 'exiting' } : null)),
      900
    );
    scheduleIntervention(() => setResolvingIntervention(null), 1120);
  };

  const handleDismissDetailIntervention = (item: CoachIntervention) => {
    if (resolvingIntervention || !onDismissIntervention) return;
    triggerHaptic('light');
    setResolvingIntervention({ item, phase: 'dismissing' });
    onDismissIntervention(item);
    scheduleIntervention(() => setResolvingIntervention(null), 180);
  };

  useEffect(() => {
    setActiveTab(initialTab);
  }, [exercise.exerciseId, initialTab]);

  useEffect(() => {
    scrollBodyRef.current?.scrollTo({ top: 0 });
  }, [activeTab]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        triggerHaptic('light');
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);


  const resolvedInsight = useMemo(() => {
    if (insight) return insight;
    return buildExerciseInsight(
      exercise,
      workouts,
      readinessState,
      bodyweightKg,
      Math.max(12, workouts.length),
      (kg) => units.formatPrecise(kg),
      biometrics,
      muscleLabel,
      goalPhase
    );
  }, [insight, exercise, workouts, readinessState, bodyweightKg, units, biometrics, muscleLabel, goalPhase]);

  const detail = useMemo(
    () =>
      buildExerciseDetailModel({
        exercise,
        exerciseDef,
        workouts,
        biometrics,
        insight: resolvedInsight,
        bodyweightKg,
        muscleLabel,
        prescription,
        readinessState,
        formatWeight: (kg) => units.format(kg),
        formatPreciseWeight: (kg) => units.formatPrecise(kg),
      }),
    [
      exercise,
      exerciseDef,
      workouts,
      biometrics,
      resolvedInsight,
      bodyweightKg,
      muscleLabel,
      prescription,
      readinessState,
      units,
    ]
  );


  const historyChart = useMemo(
    () =>
      buildExerciseProgressChart({
        exercise: exerciseDef ?? {
          id: exercise.exerciseId,
          name: exercise.name,
          equipment: exercise.equipment,
          isRdl: exercise.isRdl,
          isWeightedCalisthenic: exercise.isWeightedCalisthenic,
        },
        workouts,
        bodyweightKg,
        biometrics,
        exerciseCatalog,
        fmt: { weight: (kg) => units.format(kg), weightPrecise: (kg) => units.formatPrecise(kg), length: (cm) => formatLength(cm, units.unit) },
      }),
    [exerciseDef, exercise, workouts, bodyweightKg, biometrics, exerciseCatalog, units]
  );



  /** One set's load and reps, the numbers in primary ink and the units and × muted. */
  const setLoad = (st: ExerciseLoggedSessionEntry['sets'][number]) => {
    const muted = { color: 'var(--color-text-muted)' };
    const reps =
      st.durationSeconds && st.durationSeconds > 0
        ? `${st.durationSeconds}s`
        : st.perSide && st.repsLeft !== undefined && st.repsRight !== undefined
        ? `${st.repsLeft}/${st.repsRight}`
        : `${st.reps}`;
    if (st.weightKg > 0) {
      return (
        <>
          {units.format(st.weightKg, false)}
          <span style={muted}> {units.unit} × </span>
          {reps}
        </>
      );
    }
    const countsReps = !(st.durationSeconds && st.durationSeconds > 0) && !st.perSide;
    return (
      <>
        {reps}
        {countsReps && <span style={muted}> reps</span>}
      </>
    );
  };

  const secondaryButton =
    'wk-btn-secondary justify-center normal-case min-h-[44px] active:scale-95 transition-transform';


  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const nextIdx = e.key === 'ArrowRight' ? (idx + 1) % TABS.length : (idx - 1 + TABS.length) % TABS.length;
    triggerHaptic('light');
    setActiveTab(TABS[nextIdx].id);
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${formatSentenceCase(exercise.name)} details, form and history`}
      className="wk fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 backdrop-blur-md"
      style={{ background: 'var(--color-bg-scrim)' }}
      onPointerDown={(e) => {
        pressedBackdrop.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (pressedBackdrop.current && e.target === e.currentTarget) {
          triggerHaptic('light');
          onClose();
        }
      }}
    >
      <div className="wk-card wk-sheet w-full max-w-lg max-h-[88vh] shadow-2xl flex flex-col overflow-hidden">
        {/* Persistent Header + 3-Tab Segmented Navigation */}
        <div className="wk-sheet-header">
          <div className="wk-card-header">
            <h2 className="wk-h1 min-w-0">{formatSentenceCase(detail.title)}</h2>
            <HeaderActionButton icon={X} label={`Close details for ${exercise.name}`} onClick={onClose} />
          </div>

          <div
            role="tablist"
            aria-label="Exercise sections"
            className="wk-segments grid-cols-2"
          >
            {TABS.map((tab, idx) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  id={`${uid}-tab-${tab.id}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls={`${uid}-panel-${tab.id}`}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => {
                    triggerHaptic('light');
                    setActiveTab(tab.id);
                  }}
                  onKeyDown={(e) => handleTabKeyDown(e, idx)}
                  className={`wk-segment ${selected ? 'is-active' : ''}`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Tab Panel Scroll Body */}
        <div ref={scrollBodyRef} className="wk-sheet-body">
          {/* TAB 1: OVERVIEW — today's context (from a workout card only), what it trains, how to do it, common mistakes */}
          {activeTab === 'overview' && (
            <div
              id={`${uid}-panel-overview`}
              role="tabpanel"
              aria-labelledby={`${uid}-tab-overview`}
              className="flex flex-col gap-4"
            >
              {displayIntervention && (onAcceptIntervention || onAskCoachToAdapt) && (
                <section
                  aria-label="Suggested coaching adjustment"
                  className={`wk-raised flex flex-col gap-3 border transition-all duration-200 ${
                    isInterventionFading ? 'opacity-0 scale-[0.98]' : 'opacity-100 scale-100'
                  }`}
                  style={{
                    borderColor: isInterventionAccepted
                      ? 'rgb(var(--color-accent-primary-rgb) / 0.5)'
                      : 'var(--color-border-strong)',
                  }}
                >
                  <div className="flex items-start gap-2">
                    <Sparkles
                      className="w-4 h-4 shrink-0 mt-1"
                      style={{
                        color: isInterventionAccepted ? 'var(--wk-accent)' : 'var(--color-coach-accent)',
                      }}
                      strokeWidth={2.2}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <div
                        className="wk-subhead"
                        style={{ color: 'var(--color-text-primary)' }}
                      >
                        {formatSentenceCase(displayIntervention.title)}
                      </div>
                      <p className="wk-caption mt-1 max-w-prose">
                        {displayIntervention.rationale}
                      </p>
                    </div>
                  </div>
                  {onAcceptIntervention && onDismissIntervention ? (
                    <InterventionActionBar
                      applied={isInterventionAccepted}
                      onAccept={() => handleAcceptDetailIntervention(displayIntervention)}
                      onDismiss={() => handleDismissDetailIntervention(displayIntervention)}
                      disabled={Boolean(resolvingIntervention)}
                      acceptLabel="Accept"
                      dismissLabel="Dismiss"
                      appliedLabel="Applied to your plan"
                    />
                  ) : (
                    onAskCoachToAdapt && (
                      <button
                        type="button"
                        className={secondaryButton}
                        onClick={() => {
                          triggerHaptic('light');
                          onClose();
                          onAskCoachToAdapt(displayIntervention.coachPrompt, exercise.exerciseId);
                        }}
                      >
                        <Sparkles
                          className="w-4 h-4 shrink-0"
                          style={{ color: 'var(--color-coach-accent)' }}
                          strokeWidth={2.2}
                          aria-hidden="true"
                        />
                        <span>{displayIntervention.ctaLabel}</span>
                      </button>
                    )
                  )}
                </section>
              )}

              {/* The same card as the Progress tab and the coach chat, from the same numbers; here it opens on everything logged. */}
              {/* Today: only from a workout card. The card's own two-line briefing, then today's four figures (weight,
                  reps in the tank, rest, tempo), then why the weight and the warm-up in plain sentences. */}
              {fromWorkout && detail.todayFigures.length > 0 && (
                <section aria-label="Today" className="wk-raised flex flex-col gap-4">
                  <span className="wk-label">Today</span>
                  {resolvedInsight?.summary && <CoachSummaryText text={resolvedInsight.summary} splitBy="lines" />}
                  {/* The four numbers to lift by, two to a row, in the same figure style as the History chart. */}
                  <div className="flex flex-col gap-4">
                    {[detail.todayFigures.slice(0, 2), detail.todayFigures.slice(2, 4)]
                      .filter((row) => row.length > 0)
                      .map((row) => (
                        <StatRow key={row[0].label} flush stats={row} />
                      ))}
                  </div>
                  {[prescription?.reason, detail.readinessNote,
                    detail.intensityProtocol ? `${detail.intensityProtocol.name}: ${detail.intensityProtocol.instruction}` : '',
                    detail.warmupSteps.length > 0
                      ? `Warm up with ${detail.warmupSteps.map((st) => `${units.format(st.targetWeightKg)} × ${st.reps}`).join(', ')}.`
                      : '',
                  ]
                    .filter(Boolean)
                    .map((line) => (
                      <p key={line} className="wk-body max-w-prose" style={{ color: 'var(--color-text-secondary)' }}>
                        {line}
                      </p>
                    ))}
                </section>
              )}

              {/* What it trains: the muscles in one line, then why this exercise. */}
              <section aria-label="What it trains" className="wk-raised flex flex-col gap-2">
                <span className="wk-label">What it trains</span>
                <p className="wk-body" style={{ color: 'var(--color-text-primary)' }}>
                  {detail.primaryMuscle}
                  {detail.secondaryMuscles.length > 0 && (
                    <span style={{ color: 'var(--color-text-secondary)' }}>
                      {`, with your ${detail.secondaryMuscles.map((m) => m.toLowerCase()).join(' and ')} helping`}
                    </span>
                  )}
                </p>
                {detail.overviewText && (
                  <p className="wk-body max-w-prose" style={{ color: 'var(--color-text-secondary)' }}>
                    {detail.overviewText}
                  </p>
                )}
                {detail.loadExplanation && (
                  <p className="wk-caption max-w-prose" style={{ color: 'var(--color-text-secondary)' }}>
                    {detail.loadExplanation}
                  </p>
                )}
              </section>

              {/* How to do it: the cues, numbered, in plain words. */}
              <section aria-label="How to do it" className="wk-raised flex flex-col gap-3">
                <span className="wk-label">How to do it</span>
                <ol className="flex flex-col gap-3">
                  {detail.formSteps.map((step, idx) => (
                    <li key={idx} className="wk-body flex items-start gap-3">
                      <span
                        aria-hidden="true"
                        className="w-6 h-6 rounded-full inline-flex items-center justify-center shrink-0 tabular-nums wk-caption"
                        style={{
                          background: 'var(--wk-card)',
                          border: '1px solid var(--color-border-subtle)',
                          color: 'var(--color-text-secondary)',
                          marginTop: 2,
                        }}
                      >
                        {idx + 1}
                      </span>
                      <span className="max-w-prose" style={{ color: 'var(--color-text-primary)' }}>
                        {step}
                      </span>
                    </li>
                  ))}
                </ol>
                {/* A demo on YouTube, opened in YouTube itself: nothing loads or is sent until the athlete taps.
                    A search for now; one chosen video per exercise replaces it once the videos are picked. */}
                <a
                  href={`https://www.youtube.com/results?search_query=${encodeURIComponent(`${exercise.name} form`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="wk-btn-secondary justify-center normal-case min-h-[44px] active:scale-95 transition-transform"
                  onClick={() => triggerHaptic('light')}
                >
                  <PlayCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Find a demo on YouTube</span>
                  <ExternalLink className="w-4 h-4 shrink-0" style={{ color: 'var(--color-text-muted)' }} aria-hidden="true" />
                </a>
              </section>
              {/* Common mistakes: what people get wrong on this movement, each with its fix. */}
              {detail.formMistakes.length > 0 && (
                <section aria-label="Common mistakes" className="wk-raised flex flex-col gap-3">
                  <span className="wk-label">Common mistakes</span>
                  <ul className="flex flex-col gap-3">
                    {detail.formMistakes.map((m) => (
                      <li key={m.mistake} className="flex flex-col gap-1">
                        <span className="wk-body" style={{ color: 'var(--color-text-primary)' }}>
                          {m.mistake}
                        </span>
                        <span className="wk-caption max-w-prose" style={{ color: 'var(--color-text-secondary)' }}>
                          {m.fix}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          )}

          {/* TAB 2: HISTORY — progress over time, then every logged session */}
          {activeTab === 'history' && (
            <div
              id={`${uid}-panel-history`}
              role="tabpanel"
              aria-labelledby={`${uid}-tab-history`}
              className="flex flex-col gap-4"
            >
              <ProgressChartCard embedded defaultTimeline="ALL" chart={historyChart} />

              {detail.loggedSessions.length === 0 ? (
                <p className="wk-body">
                  No completed sessions logged for {formatSentenceCase(exercise.name)} yet. Finished working sets will appear here.
                </p>
              ) : (
                <div className="flex flex-col">
                  {detail.loggedSessions.slice(0, 8).map((entry) => (
                    <section
                      key={entry.workoutId}
                      aria-label={`${formatWorkoutDate(entry.date)} session`}
                      className="border-t py-4 flex flex-col gap-2"
                      style={{ borderColor: 'var(--color-border-subtle)' }}
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <h3 className="wk-subhead">{formatWorkoutDate(entry.date)}</h3>
                        {entry.bestE1rmKg > 0 && (
                          <span className="wk-caption tabular-nums" style={{ color: 'var(--color-text-muted)' }}>
                            {isTimed
                              ? `${Math.round(entry.bestE1rmKg)}s top`
                              : `${units.formatPrecise(entry.bestE1rmKg)} estimated max`}
                          </span>
                        )}
                      </div>
                      {/* One row per set, in the same columns as the workout logger: set, load × reps, reps in the tank. */}
                      <ol className="flex flex-col">
                        {entry.sets.map((st, idx) => (
                          <li
                            key={idx}
                            className="grid items-baseline gap-3 py-1 tabular-nums"
                            style={{ gridTemplateColumns: '24px minmax(0, 1fr) auto' }}
                          >
                            <span className="wk-caption" style={{ color: 'var(--color-text-muted)' }}>
                              {idx + 1}
                            </span>
                            <span className="wk-body" style={{ color: 'var(--color-text-primary)', maxWidth: 'none' }}>
                              {setLoad(st)}
                            </span>
                            <span
                              className="wk-caption text-right"
                              style={{ color: 'var(--color-text-muted)' }}
                              title={st.rir !== undefined ? `${st.rir} reps in the tank` : undefined}
                            >
                              {st.rir !== undefined ? `@${st.rir}R` : ''}
                            </span>
                          </li>
                        ))}
                      </ol>
                      {entry.athleteNote && (
                        <p className="wk-caption" style={{ color: 'var(--color-text-secondary)' }}>
                          &ldquo;{entry.athleteNote}&rdquo;
                        </p>
                      )}
                    </section>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};

