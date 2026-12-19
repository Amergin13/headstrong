import { formatLength } from '../../utils/units';
import { StatRow } from '../analytics/ProgressOverviewCards';
import { ObjectRowList, SessionRow, LoggedSetRow } from '../common/ObjectRow';
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Clock, Dumbbell, ExternalLink, Gauge, Metronome, Play, PlayCircle, X } from 'lucide-react';
import {
  BiometricLog,
  ExerciseDefinition,
  ExerciseSession,
  Gender,
  GoalPhase,
  ProgressionPrescription,
  ReadinessState,
  WorkoutSession,
} from '../../engine/types';
import { isTimedExercise } from '../../engine/e1rm';
import { buildExerciseInsight, ExerciseInsight } from '../../services/exerciseInsight';
import {
  buildExerciseDetailModel,
} from '../../services/exerciseDetails';
import { formatSentenceCase, sentenceCaseNamesInProse } from '../../utils/typography';
import { triggerHaptic } from '../../utils/haptics';
import { prefersReducedMotion } from '../../utils/motion';
import { useUnits } from '../../utils/unitsContext';
import { formatWorkoutDate } from '../../utils/date';
import { ProgressChartCard } from '../analytics/ProgressChartCard';
import { buildExerciseProgressChart } from '../../services/progressSeries';
import { HeaderActionButton } from '../common/Header';
import { buildMovementStandards } from '../../services/movementStandards';
import { CoachSummaryText } from '../common/CoachSummaryText';

/** Today's figures read at a glance mid-set: a dumbbell for the weight, a gauge for effort, a clock for rest and
 * a metronome for the tempo code. */
const TODAY_FIGURE_ICONS: Record<string, typeof Dumbbell | undefined> = {
  Weight: Dumbbell,
  Effort: Gauge,
  Rest: Clock,
  Tempo: Metronome,
};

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
  onOpenSwap?: () => void;
  onOpenPlateCalc?: (weightKg: number) => void;
  /** The athlete's sex and age (`standardsAge`), for the strength standard of this lift's movement. */
  athleteSex?: Gender;
  athleteAge?: number;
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
  athleteSex,
  athleteAge,
  onClose,
}) => {
  const units = useUnits();
  const uid = useId();
  const pressedBackdrop = useRef(false);
  const scrollBodyRef = useRef<HTMLDivElement>(null);
  const [activeTab, setActiveTab] = useState<ExerciseDetailTab>(initialTab);
  const isTimed = isTimedExercise(exercise);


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


  // The strength standard of this lift's movement (H1-11), when it has one and it is logged.
  const standard = useMemo(() => {
    const pillar = exerciseDef?.pillar ?? exercise.pillar;
    if (!athleteSex || bodyweightKg <= 0 || !pillar) return undefined;
    const level = buildMovementStandards({ workouts, biometrics: biometrics ?? [], bodyweightKg, gender: athleteSex, age: athleteAge }).levels.find(
      (l) => l.pillar === pillar
    );
    return level && level.source !== 'none' && level.logged && level.tier ? level : undefined;
  }, [exerciseDef, exercise.pillar, athleteSex, athleteAge, bodyweightKg, workouts, biometrics]);
  const setsTheStandard = standard?.bestFromExerciseId === exercise.exerciseId;

  // The form video plays by itself, silently, unless the athlete asks for less motion or less data; a tap pauses it.
  // When it can't load (offline, say) the YouTube link takes its place.
  const demoRef = useRef<HTMLVideoElement>(null);
  const [demoPlaying, setDemoPlaying] = useState(true);
  const [demoFailed, setDemoFailed] = useState(false);
  const demo = demoFailed ? undefined : detail.formDemo;
  const demoSrc = demo?.videoSrc;
  useEffect(() => {
    setDemoFailed(false);
  }, [exercise.exerciseId]);
  useEffect(() => {
    const video = demoRef.current;
    if (!video || activeTab !== 'overview') return;
    const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;
    if (prefersReducedMotion() || saveData) {
      setDemoPlaying(false);
      return;
    }
    setDemoPlaying(true);
    // The browser can refuse (iPhone Low Power Mode): then it waits for a tap.
    video.play().catch(() => setDemoPlaying(!video.paused));
  }, [demoSrc, activeTab]);
  const toggleDemo = () => {
    const video = demoRef.current;
    if (!video) return;
    triggerHaptic('light');
    if (video.paused) void video.play().catch(() => setDemoPlaying(false));
    else video.pause();
  };

  const hairline = { borderColor: 'var(--color-border-subtle)' };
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
        ...(fromWorkout ? { plannedSession: exercise } : {}),
        ...(standard && setsTheStandard
          ? { standard: { level: `${standard.tier} ${standard.subDivision}`, ...(standard.next && standard.nextKg ? { next: standard.next, nextKg: standard.nextKg } : {}) } }
          : {}),
      }),
    [exerciseDef, exercise, workouts, bodyweightKg, biometrics, exerciseCatalog, units, fromWorkout, standard, setsTheStandard]
  );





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
              className="flex flex-col gap-4 [&>section+section]:border-t [&>section+section]:pt-4"
              style={{ borderColor: 'var(--color-border-subtle)' }}
            >

              {/* The lift itself first, for an exercise with its own form video. */}
              {demo && (
                <button
                  type="button"
                  onClick={toggleDemo}
                  aria-label={`${demoPlaying ? 'Pause' : 'Play'} the ${formatSentenceCase(exercise.name).toLowerCase()} video`}
                  className="relative block w-full aspect-video overflow-hidden shrink-0"
                  style={{ borderRadius: 'var(--radius-control)', background: 'var(--color-bg-scrim)' }}
                >
                  <video
                    ref={demoRef}
                    src={demo.videoSrc}
                    poster={demo.posterSrc}
                    muted
                    loop
                    playsInline
                    disablePictureInPicture
                    preload="metadata"
                    aria-hidden="true"
                    tabIndex={-1}
                    className="w-full h-full object-cover"
                    onPlay={() => setDemoPlaying(true)}
                    onPause={() => setDemoPlaying(false)}
                    onError={() => setDemoFailed(true)}
                  />
                  {!demoPlaying && (
                    <span className="absolute inset-0 flex items-center justify-center" aria-hidden="true">
                      <span
                        className="w-12 h-12 rounded-full inline-flex items-center justify-center"
                        style={{ background: 'var(--color-bg-scrim)', color: 'var(--color-text-primary)' }}
                      >
                        <Play className="w-5 h-5 fill-current" />
                      </span>
                    </span>
                  )}
                </button>
              )}

              {/* Today: only from a workout card. The sets and reps are the eyebrow; weight, reps in the tank, rest and
                  tempo are figures on one line to read mid-set; then one sentence on why the weight. The estimated max's
                  trend is History's job, so it isn't repeated here. */}
              {fromWorkout && detail.todayPlan && (
                <section aria-label="Today" className="flex flex-col gap-4" style={hairline}>
                  {/* The sets and reps are the eyebrow, so the figures lead the section. */}
                  <span className="wk-label">{`Today · ${detail.todayPlan.title}`}</span>
                  {/* Up to four figures on one line. */}
                  {detail.todayPlan.figures.length > 0 && (
                    <StatRow
                      flush
                      sentenceLabels
                      fitContent
                      stats={detail.todayPlan.figures.slice(0, 4).map((f) => ({ ...f, label: f.spoken ?? f.label, icon: TODAY_FIGURE_ICONS[f.label] }))}
                    />
                  )}
                  {[
                    prescription?.reason || resolvedInsight?.lines?.[1],
                    detail.readinessNote,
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

              {/* Strength standard: this lift's movement level, as on Progress → Strength. When this lift sets the level,
                  its estimated max and what reaches the next; otherwise the lift that sets it. */}
              {standard && (
                <section aria-label="Strength standard" className="flex flex-col gap-2" style={hairline}>
                  <span className="wk-label">{`${standard.standardName} standard`}</span>
                  <h3 className="wk-title">{`${standard.tier} ${standard.subDivision}`}</h3>
                  <div className="wk-bar mt-1" aria-hidden="true">
                    <div style={{ width: `${standard.next ? standard.progress ?? 0 : 100}%` }} />
                  </div>
                  <CoachSummaryText
                    splitBy="lines"
                    text={[
                      setsTheStandard
                        ? `Estimated max ${units.formatPrecise(standard.e1rmKg)}${standard.includesBodyweight ? ' with bodyweight' : ''}.`
                        : `Your level comes from ${standard.bestFrom ? sentenceCaseNamesInProse(`, ${standard.bestFrom}`, [standard.bestFrom]).slice(2) : 'another lift'}.`,
                      standard.next && standard.nextKg
                        ? `${units.format(standard.nextKg)}${setsTheStandard ? '' : ' on that lift'} reaches ${standard.next}, ${units.formatPrecise(Math.max(0, standard.nextKg - standard.e1rmKg))} more.`
                        : 'Top of the standard.',
                    ].join('\n')}
                  />
                </section>
              )}

              {/* What it trains: the muscles in one line, then why this exercise. */}
              <section aria-label="What it trains" className="flex flex-col gap-2" style={hairline}>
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
              <section aria-label="How to do it" className="flex flex-col gap-3" style={hairline}>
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
                {/* Without a form video of its own: a demo on YouTube, opened in YouTube itself, so nothing loads or is
                    sent until the athlete taps. */}
                {!demo && (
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
                )}
              </section>
              {/* Common mistakes: what people get wrong on this movement, each with its fix. */}
              {detail.formMistakes.length > 0 && (
                <section aria-label="Common mistakes" className="flex flex-col gap-3" style={hairline}>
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
                  {/* Each session is the Session row, its sets the Set row (ObjectRow.tsx): the same rows
                      the saved-workout sheet shows. */}
                  {detail.loggedSessions.slice(0, 8).map((entry) => (
                    <section
                      key={entry.workoutId}
                      aria-label={`${formatWorkoutDate(entry.date)} session`}
                      className="border-t pb-2"
                      style={{ borderColor: 'var(--color-border-subtle)' }}
                    >
                      <ObjectRowList>
                        <SessionRow
                          date={entry.date}
                          workoutName={entry.workoutName}
                          e1rmKg={isTimed ? undefined : entry.bestE1rmKg}
                        />
                        {entry.sets.map((st, idx) => (
                          <LoggedSetRow
                            key={idx}
                            number={idx + 1}
                            weightKg={st.weightKg}
                            reps={st.reps}
                            rir={st.rir}
                            durationSeconds={st.durationSeconds}
                            repsLeft={st.perSide ? st.repsLeft : undefined}
                            repsRight={st.perSide ? st.repsRight : undefined}
                          />
                        ))}
                      </ObjectRowList>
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

