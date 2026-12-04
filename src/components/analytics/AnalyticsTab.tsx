import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Scale, Ruler, ChevronRight, Search, SlidersHorizontal, Sparkles, Target } from 'lucide-react';
import { OverflowMenu, OverflowMenuItem } from '../common/Header';
import { PageTopGradient } from '../common/PageTopGradient';
import { CoachPlace } from '../../services/coachContext';
import { BiometricLog, BodyMeasurementSite, ExerciseDefinition, GoalPhase, ProgressWidgetId, ReadinessState, UserProfile, WorkoutSession, isWhoopConfigured } from '../../engine/types';
import { StrengthLevelsCard } from './StrengthLevelsCard';
import { BalanceCard } from './BalanceCard';
import { CoachIntervention, detectCoachInterventions } from '../../services/coachInterventions';
import { buildMovementStandards } from '../../services/movementStandards';
import { planWeekHistory } from '../../services/storage';
import { standardsAge } from '../../engine/strengthStandards';
import { buildBodyCompositionKnowledgeGraph, getExerciseBiomechanicalMeta } from '../../engine/knowledgeGraph';
import { LogModalMode, MeasurementEntry, WeightLogModal } from './WeightLogModal';
import { ProgressChartCard } from './ProgressChartCard';
import { MuscleProgressCard } from './MuscleProgressCard';
import { buildMuscleGroupsSummary, buildMuscleProgress } from '../../services/muscleProgress';
import { buildAthleteKnowledgeGraph } from '../../engine/knowledgeGraph';
import {
  averageRecentSteps,
  buildCompositionCharts,
  buildExerciseProgressChart,
  buildStepsChart,
  buildWhoopCharts,
  buildWhoopSnapshot,
  ChartTimeline,
  DEFAULT_CHART_TIMELINE,
  getTimelineMeta,
  ProgressChart,
  ProgressFormatters,
} from '../../services/progressSeries';
import { TimelineToggle } from './TimelineToggle';
import { stepsOnDate } from '../../services/athleteGoals';
import { BODY_MEASUREMENT_SITES } from '../../services/renphoBluetooth';
import { ActivityLog } from '../../engine/activeDays';
import {
  RECENT_DAYS,
  buildGoalCardSummaries,
  buildGoalRings,
  buildGoalsSummary,
  buildPersonalBests,
  buildStrengthSummary,
  buildTrainingTotals,
  measurementHighlights,
  trophyCase,
} from '../../services/progressOverview';
import { weightPace } from '../../services/progressSeries';
import { formatShortDate, parseLocalDate } from '../../utils/date';
import { formatSentenceCase } from '../../utils/typography';
import { DetailHeader, GoalsHero, OverviewCard, Sparkline, StatRow, StrengthOverviewCard, useGoalSummaryText } from './ProgressOverviewCards';
import { CoachSummaryText } from '../common/CoachSummaryText';
import { CompositionCard, useCompositionSummaryText } from './CompositionCard';
import { buildCompositionOverview, buildMeasurementsSummary } from '../../services/compositionOverview';
import { GoalDetailScreen } from './GoalDetailScreen';
import { GOAL_DISPLAY_NAME } from '../../utils/goalNames';
import { GoalSettingsScreen } from './GoalSettingsScreen';
import { ProgressWidgetsScreen } from './ProgressWidgetsScreen';
import { parseProgressWidgetId, resolveVisibleProgressWidgets, toggleProgressWidget } from '../../services/progressWidgets';
import { alignStrengthAndWeight, strengthIndexSeries } from '../../services/strengthTrend';
import { calculateEmaSeries, hasMeasuredBodyweight, latestBodyweightLog } from '../../engine/ema';
import { triggerHaptic } from '../../utils/haptics';
import '../../services/deviceModels';
import { useUnits } from '../../utils/unitsContext';
import { kgToUnit, formatLength } from '../../utils/units';
import { ExerciseDetailModal } from '../train/ExerciseDetailModal';
import { buildPlanOverview } from '../../engine/muscleBuildingProgram';
import { isPlanProgram, resolveActivePlan } from '../../engine/trainingPlans';
import { buildInspectExerciseSession } from '../../services/exerciseDetails';


const CHART_ID_TO_TAPE_SITE: Partial<Record<string, BodyMeasurementSite>> = {
  neck: 'neck',
  shoulders: 'shoulder',
  chest: 'chest',
  waist: 'waist',
  'waist-to-height': 'waist',
  hips: 'hip',
  'bicep-left': 'bicep_left',
  'bicep-right': 'bicep_right',
  'thigh-left': 'thigh_left',
  'thigh-right': 'thigh_right',
  'calf-left': 'calf_left',
  'calf-right': 'calf_right',
};

/** The overview, or one of the screens its cards open. */
type ProgressDetail = 'bests' | 'lifetime' | 'recent' | 'steps' | 'whoop' | 'weight' | 'measurements' | 'muscles' | 'standards' | 'goals' | 'widgets';

interface AnalyticsTabProps {
  workouts: WorkoutSession[];
  biometrics: BiometricLog[];
  profile: UserProfile;
  bodyweightEmaKg: number;
  latestBiometrics: BiometricLog;
  exerciseCatalog: ExerciseDefinition[];
  weeklyVolume: Record<string, number>;
  /** Active days (rides, runs…), which count toward the weekly sessions goal. */
  activities?: ActivityLog[];
  /** Saves a change to the athlete's goals. */
  onUpdateProfile: (update: Partial<UserProfile>) => void;
  /** Changes the main goal (Build Muscle, Lose Fat, Stay Lean), which also reshapes the plan. */
  onUpdateGoalPhase: (phase: GoalPhase) => void;
  /** Tells the app which goal or screen is open, so the coach can open with what is on screen. */
  onContextChange?: (context: { goalId?: string; detail?: ProgressDetail }) => void;
  onSaveMeasurements: (entry: MeasurementEntry) => void;
  /** Changes when the "Log Weight" shortcut is used; opens the weigh-in form. */
  openLogWeightRequest?: number;
  onLogWeightRequestHandled?: () => void;
  /** Bumped to open waist logging (from the Program page's goal card). */
  openLogWaistRequest?: number;
  onLogWaistRequestHandled?: () => void;
  /** Opens a specific Progress sub-view or goal detail (e.g. from Treise action cards). */
  openDetailRequest?: { detail?: string; goalId?: string; nonce: number } | null;
  onDetailRequestHandled?: () => void;
  /** Latest readiness classification, used for contextual HITL coach interventions. */
  readinessState?: ReadinessState;
  /** Opens Treise coach with a pre-filled HITL adaptation prompt. */
  onOpenCoachIntervention?: (opts: { prompt: string; detail?: ProgressDetail }) => void;
  /** Opens Treise coach in the given Progress context (optional pre-filled prompt). */
  onOpenCoach?: (opts?: { detail?: CoachPlace['detail']; goalId?: string; prompt?: string }) => void;
  /** Directly executes and persists an accepted adaptation suggestion across the entire product. */
  onAcceptIntervention?: (intervention: CoachIntervention) => void;
  /** Dismisses an adaptation suggestion and persists dismissal across the entire product. */
  onDismissIntervention?: (intervention: CoachIntervention) => void;
}

type CompositionView = 'weight' | 'measurements';

/** The Body screen's three segments, each its own detail so the coach knows which one is open. */
const BODY_SEGMENTS: { detail: ProgressDetail; label: string }[] = [
  { detail: 'weight', label: 'Composition' },
  { detail: 'measurements', label: 'Measurements' },
  { detail: 'muscles', label: 'Muscle groups' },
];


const DETAIL_TITLE: Record<ProgressDetail, string> = {
  bests: 'Personal bests',
  lifetime: 'Lifetime stats',
  recent: 'Recent stats',
  steps: 'Steps',
  whoop: 'Whoop metrics',
  weight: 'Body',
  measurements: 'Body',
  muscles: 'Body',
  standards: 'Strength',
  goals: 'Change goals',
  widgets: 'Customize widgets',
};

/** A lift's name without its kit, for the three-across card: "Barbell Bench Press" → "Bench Press". */

/** "Jun 7", with the year when it isn't this one: the app's one short date. */
const shortDate = (date: string) => formatShortDate(date, 'auto');

export const AnalyticsTab: React.FC<AnalyticsTabProps> = ({
  workouts,
  biometrics,
  profile,
  bodyweightEmaKg,
  latestBiometrics,
  exerciseCatalog,
  weeklyVolume,
  activities = [],
  onUpdateProfile,
  onUpdateGoalPhase,
  onContextChange,
  onSaveMeasurements,
  openLogWeightRequest = 0,
  onLogWeightRequestHandled,
  openLogWaistRequest = 0,
  onLogWaistRequestHandled,
  openDetailRequest = null,
  onDetailRequestHandled,
  readinessState = 'Normal',
  onOpenCoachIntervention,
  onOpenCoach,
  onAcceptIntervention,
  onDismissIntervention,
}) => {
  const [detail, setDetail] = useState<ProgressDetail | null>(null);
  const [detailTimeline, setDetailTimeline] = useState<ChartTimeline>(DEFAULT_CHART_TIMELINE);
  /** The goal whose detail is open (a ring was tapped). */
  const [openGoalId, setOpenGoalId] = useState<string | null>(null);
  const compositionView: CompositionView = detail === 'measurements' ? 'measurements' : 'weight';
  const [showLogModal, setShowLogModal] = useState(false);
  const [logModalMode, setLogModalMode] = useState<LogModalMode>('weight');
  const [logModalSite, setLogModalSite] = useState<BodyMeasurementSite | undefined>(undefined);
  const [showUnloggedScaleCharts, setShowUnloggedScaleCharts] = useState(false);
  const [showLimbSitesList, setShowLimbSitesList] = useState(false);
  const units = useUnits();
  const latestWeighIn = latestBodyweightLog(biometrics);
  const hasBodyweight = hasMeasuredBodyweight(biometrics);
  const whoopConfigured = isWhoopConfigured(profile);
  const activeWidgets = useMemo(
    () => resolveVisibleProgressWidgets(profile.progressWidgets, profile),
    [profile.progressWidgets, profile.whoopConnected, profile.wearableSource]
  );
  const hasWidget = (id: ProgressWidgetId) => activeWidgets.includes(id);

  const fmt: ProgressFormatters = useMemo(
    () => ({
      // Exact values (not rounded to plate steps) so small body changes show.
      weight: (kg) => `${Math.round(kgToUnit(kg, units.unit) * 10) / 10} ${units.unit}`,
      weightPrecise: (kg) => `${Math.round(kgToUnit(kg, units.unit) * 100) / 100} ${units.unit}`,
      length: (cm) => formatLength(cm, units.unit),
    }),
    [units]
  );
  const movementStandards = useMemo(
    () =>
      buildMovementStandards({
        workouts,
        biometrics,
        bodyweightKg: bodyweightEmaKg,
        gender: profile.gender,
        age: standardsAge(profile),
      }),
    [workouts, biometrics, bodyweightEmaKg, profile]
  );
  const compositionCharts = useMemo(() => buildCompositionCharts({ biometrics, profile, fmt }), [biometrics, profile, fmt]);
  const knowledgeGraph = useMemo(
    () => buildAthleteKnowledgeGraph(workouts, biometrics, exerciseCatalog, profile, weeklyVolume, activities),
    [workouts, biometrics, exerciseCatalog, profile, weeklyVolume, activities]
  );
  const coachInterventions = useMemo(
    () =>
      detectCoachInterventions({
        profile,
        workouts,
        biometrics,
        exerciseCatalog,
        bodyweightEmaKg: hasBodyweight ? bodyweightEmaKg : 0,
        readinessState,
        weeklyVolume,
        activities,
        knowledgeGraph,
      }),
    [profile, workouts, biometrics, exerciseCatalog, hasBodyweight, bodyweightEmaKg, readinessState, weeklyVolume, activities, knowledgeGraph]
  );
  const balanceIntervention = coachInterventions.find(
    (i) => i.surface === 'balance' || i.kind === 'pull_push_imbalance' || i.kind === 'unilateral_asymmetry' || i.kind === 'strength_level_gap'
  );
  const balanceAdaptationApplied = Boolean(!balanceIntervention && (profile.programOverrides?.length ?? 0) > 0);
  const balanceAdaptationDismissed = Boolean(
    !balanceIntervention &&
      (profile.dismissedInterventions ?? []).some(
        (d) => d.id.startsWith('imbalance-') || d.id.startsWith('symmetry-') || d.id.startsWith('gap-')
      )
  );
  const timelineMeta = useMemo(() => getTimelineMeta(detailTimeline), [detailTimeline]);
  const muscleProgress = useMemo(() => {
    return buildMuscleProgress({
      workouts,
      exerciseCatalog,
      biometrics,
      knowledgeGraph,
      bodyweightKg: hasBodyweight ? bodyweightEmaKg : 0,
      formatLength: fmt.length,
      // All time: one bar per week since the first workout.
      weeks: Number.isFinite(timelineMeta.weeks)
        ? timelineMeta.weeks
        : Math.max(1, Math.ceil((Date.now() - Math.min(Date.now(), ...workouts.map((w) => parseLocalDate(w.date).getTime()))) / (7 * 24 * 60 * 60 * 1000))),
      // On a plan, muscle history reads in plan weeks (Program → Phase → Week).
      planWeeks: planWeekHistory(profile, workouts, exerciseCatalog, activities),
    });
  }, [workouts, exerciseCatalog, biometrics, knowledgeGraph, hasBodyweight, bodyweightEmaKg, fmt, timelineMeta.weeks, profile, activities]);
  const bodyComposition = useMemo(
    () => buildBodyCompositionKnowledgeGraph(biometrics, profile, fmt),
    [biometrics, profile, fmt]
  );
  const visibleCompositionCharts = useMemo(
    () =>
      compositionCharts
        .filter((c) => c.category === (compositionView === 'weight' ? 'scale' : 'tape'))
        // Waist leads the measurements: it says the most about fitness.
        .map((c, i) => ({ c, rank: c.id === 'waist' ? -2 : c.id === 'waist-to-height' ? -1 : i }))
        .sort((x, y) => x.rank - y.rank)
        .map(({ c }) => c),
    [compositionCharts, compositionView]
  );

  // The Body screen's summary card: what the charts or cards below show, in words (one per segment).
  const compositionDetailOverview = useMemo(
    () =>
      buildCompositionOverview({
        biometrics,
        goalPhase: profile.goalPhase,
        timeline: detailTimeline,
        formatWeight: (kg) => units.format(kg),
        formatPreciseWeight: (kg) => units.formatPrecise(kg),
        formatLength: fmt.length,
        workouts,
        expectation: knowledgeGraph.goalExpectation,
      }),
    [biometrics, profile.goalPhase, detailTimeline, units, fmt, workouts, knowledgeGraph]
  );
  const compositionDetailSummary = useCompositionSummaryText(compositionDetailOverview.summary);
  const measurementsSummary = useMemo(
    () =>
      buildMeasurementsSummary({
        charts: compositionCharts.filter((c) => c.category === 'tape'),
        symmetry: bodyComposition.bilateralSymmetry,
        goalPhase: profile.goalPhase,
        timeline: detailTimeline,
        formatLength: fmt.length,
      }),
    [compositionCharts, bodyComposition, profile.goalPhase, detailTimeline, fmt]
  );
  const muscleGroupsSummary = useMemo(() => buildMuscleGroupsSummary(muscleProgress), [muscleProgress]);

  // The overview: goals, personal bests, totals, and the lean weight and measurement views.
  const goalRings = useMemo(() => buildGoalRings(knowledgeGraph.goals, (kg) => units.format(kg)), [knowledgeGraph, units]);
  const openGoal = openGoalId ? knowledgeGraph.goals.find((g) => g.id === openGoalId) : undefined;
  // Strength and bodyweight on one scale (both start at 100), for the chosen goal's chart.
  const { strength: strengthIndex, weight: weightIndex } = useMemo(
    () => alignStrengthAndWeight(strengthIndexSeries(workouts, hasBodyweight ? bodyweightEmaKg : 0, biometrics), calculateEmaSeries(biometrics)),
    [workouts, biometrics, hasBodyweight, bodyweightEmaKg]
  );
  const goalsSummary = useMemo(() => buildGoalsSummary(knowledgeGraph.goals, (kg) => units.formatPrecise(kg)), [knowledgeGraph, units]);
  const goalCardSummaries = useMemo(
    () => buildGoalCardSummaries(knowledgeGraph.goals, goalRings, (kg) => units.formatPrecise(kg)),
    [knowledgeGraph, goalRings, units]
  );
  const personalBests = useMemo(
    () => buildPersonalBests(workouts, hasBodyweight ? bodyweightEmaKg : 0, biometrics),
    [workouts, hasBodyweight, bodyweightEmaKg, biometrics]
  );
  const trophies = useMemo(() => trophyCase(personalBests), [personalBests]);
  const bwForTotals = hasBodyweight ? bodyweightEmaKg : 0;
  const lifetime = useMemo(() => buildTrainingTotals(workouts, undefined, undefined, bwForTotals, biometrics), [workouts, bwForTotals, biometrics]);
  const recent = useMemo(() => buildTrainingTotals(workouts, RECENT_DAYS, undefined, bwForTotals, biometrics), [workouts, bwForTotals, biometrics]);
  const recentWindow = useMemo(
    () => buildTrainingTotals(workouts, timelineMeta.days, undefined, bwForTotals, biometrics),
    [workouts, timelineMeta.days, bwForTotals, biometrics]
  );
  const pace = useMemo(() => weightPace(biometrics, profile.goalPhase), [biometrics, profile.goalPhase]);
  const weightChart = compositionCharts.find((c) => c.id === 'bodyweight');
  const stepsChart = useMemo(() => buildStepsChart(biometrics), [biometrics]);
  const whoopCharts = useMemo(
    () => (whoopConfigured ? buildWhoopCharts({ biometrics, workouts }) : []),
    [whoopConfigured, biometrics, workouts]
  );
  const whoopSnapshot = useMemo(
    () => (whoopConfigured ? buildWhoopSnapshot(biometrics, workouts) : {}),
    [whoopConfigured, biometrics, workouts]
  );
  const whoopRecoveryChart = whoopCharts.find((c) => c.id === 'whoop-recovery');
  const todaySteps = stepsOnDate(biometrics);
  const avgSteps7d = useMemo(() => averageRecentSteps(biometrics, 7), [biometrics]);
  const latestStepsEntry = stepsChart.points[stepsChart.points.length - 1];
  const stepsGoal = profile.goalSettings?.customGoals?.find((g) => g.metric === 'steps');
  // Waist sits in the composition rows (it stands in for fat), so Measurements shows the other sites.
  const waistLogged = useMemo(() => biometrics.some((b) => (b.waistCm ?? 0) > 0), [biometrics]);
  const tapeHighlights = useMemo(
    () => measurementHighlights(compositionCharts.filter((c) => c.id !== 'waist'), 3),
    [compositionCharts]
  );
  const bestValue = (b: (typeof personalBests)[number]) =>
    b.isBodyweight ? { value: `${b.reps}`, unit: 'reps' } : { value: units.format(b.weightKg, false), unit: `${units.unit} × ${b.reps}` };
  const whole = (kg: number) => Math.round(units.toDisplay(kg)).toLocaleString();
  // A new lifter's calibration week (periodization.ts): weights are deliberately easy while they find
  // their starting loads, so the strength trend and levels wait until it is over.
  // Only while the next workout is still in week 1: once the week is done, week 2 is set from it.
  const calibrating = useMemo(() => {
    if (!isPlanProgram(profile.programType)) return false;
    const overview = buildPlanOverview(workouts, resolveActivePlan(profile), activities, profile.planCycleStarts, profile.planStartWorkouts);
    return overview.calibrating && overview.activeWeek === 1;
  }, [profile, workouts, activities]);
  // The first balance finding (pulling vs pushing, a level gap, or a left/right difference), if any.
  const balanceNote =
    movementStandards.imbalances[0]?.message ??
    (movementStandards.sideDifferences[0]
      ? `${formatSentenceCase(movementStandards.sideDifferences[0].exerciseName)}: your ${movementStandards.sideDifferences[0].weakerSide} side is at ${movementStandards.sideDifferences[0].symmetryPct}% of the other.`
      : undefined);
  // Strength insight: how the main lifts are moving and one next step (governed summary pipeline).
  const strengthSummary = useMemo(
    () =>
      buildStrengthSummary({
        levels: hasBodyweight ? movementStandards.levels : [],
        personalBests,
        balanceNote,
        formatWeight: (kg) => units.formatPrecise(kg),
        expectation: knowledgeGraph.goalExpectation,
      }),
    [hasBodyweight, movementStandards, personalBests, balanceNote, units, knowledgeGraph]
  );
  const strengthInsight = useGoalSummaryText(strengthSummary, !calibrating && hasWidget('strength-standards'));

  const openLogWeight = () => {
    setOpenGoalId(null);
    setDetail('weight');
    setLogModalMode('weight');
    setShowLogModal(true);
  };

  useEffect(() => {
    if (openLogWeightRequest > 0) {
      openLogWeight();
      onLogWeightRequestHandled?.();
    }
  }, [openLogWeightRequest]);

  useEffect(() => {
    if (!openDetailRequest || openDetailRequest.nonce <= 0) return;
    const validDetails: ProgressDetail[] = [
      'bests',
      'lifetime',
      'recent',
      'steps',
      'whoop',
      'weight',
      'measurements',
      'muscles',
      'standards',
      'goals',
      'widgets',
    ];
    if (openDetailRequest.goalId) {
      setDetail(null);
      setOpenGoalId(openDetailRequest.goalId);
    } else if (
      openDetailRequest.detail &&
      validDetails.includes(openDetailRequest.detail as ProgressDetail)
    ) {
      setOpenGoalId(null);
      setDetail(openDetailRequest.detail as ProgressDetail);
    } else if (openDetailRequest.detail === 'composition' || openDetailRequest.detail === 'overview') {
      setOpenGoalId(null);
      setDetail(null);
    }
    onDetailRequestHandled?.();
  }, [openDetailRequest]);

  useEffect(() => {
    onContextChange?.({ goalId: openGoalId ?? undefined, detail: openGoalId ? undefined : detail ?? undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail, openGoalId]);
  // Leaving the Progress page clears it.
  useEffect(() => () => onContextChange?.({}), []); // eslint-disable-line react-hooks/exhaustive-deps

  // Each screen opens at its top, not where the last one was scrolled to.
  useEffect(() => {
    setDetailTimeline(DEFAULT_CHART_TIMELINE);
    setShowUnloggedScaleCharts(false);
    setShowLimbSitesList(false);
    if (typeof window !== 'undefined') window.scrollTo(0, 0);
  }, [detail, openGoalId]);

  const openLogMeasurements = (site?: BodyMeasurementSite) => {
    setOpenGoalId(null);
    setDetail('measurements');
    setLogModalMode('measurements');
    setLogModalSite(site);
    setShowLogModal(true);
  };

  useEffect(() => {
    if (openLogWaistRequest > 0) {
      openLogMeasurements('waist');
      onLogWaistRequestHandled?.();
    }
  }, [openLogWaistRequest]);

  const measuredSymmetryPairs = bodyComposition.bilateralSymmetry.filter(
    (p) => p.status !== 'insufficient_data'
  );

  const handleSaveAndShowComposition = (entry: MeasurementEntry) => {
    onSaveMeasurements(entry);
    setDetail(logModalMode === 'weight' ? 'weight' : 'measurements');
  };

  const logWeightPrompt = (
    <div className="wk-card">
      <div className="wk-card-header">
      <h2 className="wk-h1">Strength standards</h2>
      </div>
      <p className="wk-body mt-3 max-w-prose">
        Strength standards compare what you lift with your bodyweight, and no weigh-in is logged yet.
      </p>
      <button
        type="button"
        onClick={() => {
          triggerHaptic('light');
          openLogWeight();
        }}
        className="wk-button mt-4 active:scale-[0.98] transition-transform"
        style={{ background: 'var(--color-action-primary-bg)', color: 'var(--color-action-primary-fg)' }}
      >
        Log weight
      </button>
    </div>
  );

  const [inspectedExerciseId, setInspectedExerciseId] = useState<string | null>(null);
  const [bestsSearchQuery, setBestsSearchQuery] = useState('');
  // Strength screen: strength standards with the exercises in each movement, or every exercise by its latest best.
  const [strengthView, setStrengthView] = useState<'standards' | 'exercises'>('standards');
  // Older entry points: personal bests now live on the Strength screen, muscles on the Body screen.
  useEffect(() => {
    if (detail === 'bests') {
      setStrengthView('exercises');
      setDetail('standards');
    } else if (detail === 'lifetime' || detail === 'recent') {
      setDetail('weight');
    }
  }, [detail]);
  const catalogById = useMemo(() => new Map(exerciseCatalog.map((d) => [d.id, d])), [exerciseCatalog]);

  /** One personal best: the exercise, when, its best 1RM or estimated max, and its heaviest set. Opens the lift. */
  const renderBestRow = (b: (typeof personalBests)[number]) => {
    const shown = bestValue(b);
    const hasTested1Rm = b.bestOneRepMaxKg !== undefined && b.bestOneRepMaxKg > 0;
    const showSeparateEst = b.e1rmKg > 0 && (!hasTested1Rm || b.e1rmKg > (b.bestOneRepMaxKg ?? 0) + 0.2);
    return (
      <li key={b.exerciseId} className="border-t" style={{ borderColor: 'var(--color-border-subtle)' }}>
        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            setInspectedExerciseId(b.exerciseId);
          }}
          aria-label={`Open details for ${formatSentenceCase(b.exerciseName)}`}
          className="w-full text-left flex items-center justify-between gap-3 py-3 min-h-[44px]"
        >
          <div className="min-w-0">
            <p className="wk-subhead">{formatSentenceCase(b.exerciseName)}</p>
            <p className="wk-caption mt-1">
              {shortDate(b.date)}
              {hasTested1Rm ? ` • best 1RM ${units.formatPrecise(b.bestOneRepMaxKg!)}` : ''}
              {showSeparateEst ? ` • estimated max ${units.formatPrecise(b.e1rmKg)}${b.includesBodyweight ? ' with bodyweight' : ''}` : ''}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <p className="wk-subhead tabular-nums text-right" style={{ color: 'var(--color-text-primary)' }}>
              {shown.value}
              <span className="wk-caption ml-1">{shown.unit}</span>
            </p>
            <ChevronRight className="wk-chevron" strokeWidth={2} aria-hidden="true" />
          </div>
        </button>
      </li>
    );
  };
  const cardsTopRef = useRef<HTMLDivElement>(null);

  const inspectedExercise = useMemo(() => {
    if (!inspectedExerciseId) return null;
    return buildInspectExerciseSession({
      exerciseId: inspectedExerciseId,
      exerciseCatalog,
      workouts,
    });
  }, [inspectedExerciseId, exerciseCatalog, workouts]);

  const detailScreen = detail && (
    <>
      <DetailHeader title={DETAIL_TITLE[detail]} onBack={() => setDetail(null)} />
      <div ref={cardsTopRef} className="flex flex-col gap-3 mt-4">
        {detail === 'steps' && (
          <>
            <section className="wk-card" aria-label="Daily step summary">
              <div className="wk-card-header">
              <h2 className="wk-title">Daily steps</h2>
              </div>
              <StatRow
                stats={[
                  {
                    label: todaySteps > 0 ? 'Today' : latestStepsEntry ? shortDate(latestStepsEntry.date) : 'Today',
                    value: (todaySteps > 0 ? todaySteps : latestStepsEntry?.value ?? 0) > 0
                      ? Math.round(todaySteps > 0 ? todaySteps : latestStepsEntry!.value).toLocaleString()
                      : '—',
                  },
                  {
                    label: '7-day avg',
                    value: avgSteps7d !== null ? avgSteps7d.toLocaleString() : '—',
                  },
                  {
                    label: 'Goal',
                    value: stepsGoal ? stepsGoal.target.toLocaleString() : '—',
                  },
                ]}
              />
              {stepsGoal && (
                <div
                  className="wk-bar mt-3"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={stepsGoal.target}
                  aria-valuenow={todaySteps}
                  aria-label={`${todaySteps.toLocaleString()} of ${stepsGoal.target.toLocaleString()} steps today`}
                >
                  <div style={{ width: `${Math.min(100, (todaySteps / stepsGoal.target) * 100)}%` }} />
                </div>
              )}
              <p className="wk-body mt-3 max-w-prose">
                {stepsChart.summary}
              </p>
            </section>
            <ProgressChartCard chart={stepsChart} />
            {stepsChart.points.length > 0 && (
              <section className="wk-card" aria-label="Recent daily step counts">
                <div className="wk-card-header">
                <h2 className="wk-title">Recent days</h2>
                </div>
                <ul className="flex flex-col mt-3">
                  {[...stepsChart.points].reverse().slice(0, 14).map((pt) => (
                    <li
                      key={pt.date}
                      className="flex items-center justify-between gap-3 py-3 border-t"
                      style={{ borderColor: 'var(--color-border-subtle)' }}
                    >
                      <span className="wk-body">{shortDate(pt.date)}</span>
                      <span className="wk-subhead tabular-nums" style={{ color: 'var(--color-text-primary)' }}>
                        {Math.round(pt.value).toLocaleString()}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}

        {detail === 'whoop' && whoopConfigured && (
          <>
            <section className="wk-card" aria-label="Whoop metrics summary">
              <div className="wk-card-header">
                <h2 className="wk-title">Latest Whoop metrics</h2>
                {whoopSnapshot.latestDate && <span className="wk-pill">{shortDate(whoopSnapshot.latestDate)}</span>}
              </div>
              <StatRow
                stats={[
                  {
                    label: 'Recovery',
                    value: whoopSnapshot.recoveryScore !== undefined ? `${Math.round(whoopSnapshot.recoveryScore)}%` : '—',
                  },
                  {
                    label: 'Day strain',
                    value: whoopSnapshot.dayStrain !== undefined ? whoopSnapshot.dayStrain.toFixed(1) : '—',
                  },
                  {
                    label: 'Workout strain',
                    value: whoopSnapshot.workoutStrain !== undefined ? whoopSnapshot.workoutStrain.toFixed(1) : '—',
                  },
                ]}
              />
              <StatRow
                stats={[
                  {
                    label: 'HRV (RMSSD)',
                    value: whoopSnapshot.hrvRmssd !== undefined ? `${Math.round(whoopSnapshot.hrvRmssd)}` : '—',
                    unit: whoopSnapshot.hrvRmssd !== undefined ? 'ms' : undefined,
                  },
                  {
                    label: 'Resting HR',
                    value: whoopSnapshot.restingHr !== undefined ? `${Math.round(whoopSnapshot.restingHr)}` : '—',
                    unit: whoopSnapshot.restingHr !== undefined ? 'bpm' : undefined,
                  },
                  {
                    label: 'Sleep',
                    value: whoopSnapshot.sleepHours !== undefined ? whoopSnapshot.sleepHours.toFixed(1) : '—',
                    unit: whoopSnapshot.sleepHours !== undefined ? 'h' : undefined,
                  },
                ]}
              />
              {(whoopSnapshot.sleepPerformance !== undefined ||
                whoopSnapshot.sleepEfficiency !== undefined ||
                whoopSnapshot.respiratoryRate !== undefined ||
                whoopSnapshot.spo2 !== undefined ||
                whoopSnapshot.skinTemp !== undefined) && (
                <div className="flex flex-wrap gap-2 mt-4">
                  {whoopSnapshot.sleepPerformance !== undefined && (
                    <span className="wk-pill">
                      Sleep perf {Math.round(whoopSnapshot.sleepPerformance)}%
                    </span>
                  )}
                  {whoopSnapshot.sleepEfficiency !== undefined && (
                    <span className="wk-pill">
                      Efficiency {Math.round(whoopSnapshot.sleepEfficiency)}%
                    </span>
                  )}
                  {whoopSnapshot.respiratoryRate !== undefined && (
                    <span className="wk-pill">
                      Resp rate {whoopSnapshot.respiratoryRate.toFixed(1)} brpm
                    </span>
                  )}
                  {whoopSnapshot.spo2 !== undefined && (
                    <span className="wk-pill">
                      SpO2 {whoopSnapshot.spo2.toFixed(1)}%
                    </span>
                  )}
                  {whoopSnapshot.skinTemp !== undefined && (
                    <span className="wk-pill">
                      Skin temp {whoopSnapshot.skinTemp.toFixed(1)} °C
                    </span>
                  )}
                </div>
              )}
            </section>
            <TimelineToggle
              value={detailTimeline}
              onChange={setDetailTimeline}
              ariaLabel="Whoop charts timeline"
            />
            {whoopCharts.map((chart) => (
              <ProgressChartCard key={chart.id} chart={chart} timeline={detailTimeline} hideTimelineToggle />
            ))}
          </>
        )}

        {detail === 'goals' && (
          <GoalSettingsScreen
            profile={profile}
            goals={knowledgeGraph.goals}
            onUpdateProfile={onUpdateProfile}
            onUpdateGoalPhase={onUpdateGoalPhase}
            onAskCoach={
              onOpenCoach
                ? (prompt) => onOpenCoach({ detail: 'goals', prompt })
                : undefined
            }
          />
        )}

        {detail === 'widgets' && (
          <ProgressWidgetsScreen
            activeWidgets={activeWidgets}
            exerciseCatalog={exerciseCatalog}
            workouts={workouts}
            whoopConfigured={whoopConfigured}
            isDefault={profile.progressWidgets === undefined}
            onToggle={(id) => onUpdateProfile({ progressWidgets: toggleProgressWidget(profile.progressWidgets, id) })}
            onReset={() => onUpdateProfile({ progressWidgets: undefined })}
            onAskCoach={
              onOpenCoach
                ? (prompt) => onOpenCoach({ detail: 'widgets', prompt })
                : undefined
            }
          />
        )}


        {detail === 'standards' && (
          <>
            {/* Strength: standards (each movement against its strength standard, with the exercises in it) or every exercise by its latest best. */}
            <div className="wk-segments grid-cols-2" role="tablist" aria-label="Strength view">
              {(['standards', 'exercises'] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  role="tab"
                  aria-selected={strengthView === v}
                  onClick={() => {
                    triggerHaptic('light');
                    setStrengthView(v);
                  }}
                  className={`wk-segment ${strengthView === v ? 'is-active' : ''}`}
                >
                  {v === 'standards' ? 'Standards' : 'Exercises'}
                </button>
              ))}
            </div>
            {strengthView === 'standards' ? (
              hasBodyweight ? (
                <>
                  <StrengthLevelsCard
                    report={movementStandards}
                    exercisesFor={(pillar) => {
                      const lifts = personalBests
                        .filter((b) => {
                          const def = catalogById.get(b.exerciseId);
                          return def?.pillar === pillar && !getExerciseBiomechanicalMeta(def).isIsolation && b.e1rmKg > 0;
                        })
                        .sort((a, b) => b.e1rmKg - a.e1rmKg);
                      return lifts.length > 0 ? lifts.map(renderBestRow) : null;
                    }}
                    insight={calibrating ? undefined : strengthInsight}
                  />
                  <BalanceCard
                    report={movementStandards}
                    intervention={balanceIntervention}
                    adaptationApplied={balanceAdaptationApplied}
                    adaptationDismissed={balanceAdaptationDismissed}
                    onAcceptIntervention={onAcceptIntervention}
                    onDismissIntervention={onDismissIntervention}
                    onSelectExercise={(id) => setInspectedExerciseId(id)}
                    onFixImbalanceWithCoach={
                      onOpenCoachIntervention
                        ? (prompt) => onOpenCoachIntervention({ prompt, detail: 'standards' })
                        : undefined
                    }
                  />
                  <p className="wk-caption max-w-prose">Single-muscle exercises such as curls and raises are under Exercises.</p>
                </>
              ) : (
                logWeightPrompt
              )
            ) : (
              <>
                {personalBests.length > 0 ? (
                <section className="wk-card" aria-label="Personal bests">
                  <p className="wk-body max-w-prose">Your heaviest logged set, best 1-rep max and estimated max on each exercise, A to Z.</p>
                  {personalBests.length > 6 && (
                    <div className="relative mt-3">
                      <Search
                        className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                        style={{ color: 'var(--color-text-muted)' }}
                        aria-hidden="true"
                      />
                      <input
                        id="strength-bests-search"
                        type="search"
                        value={bestsSearchQuery}
                        onChange={(e) => setBestsSearchQuery(e.target.value)}
                        placeholder="Search exercises…"
                        aria-label="Search personal bests by exercise"
                        className="wk-field w-full pl-10"
                      />
                    </div>
                  )}
                  <ul className="flex flex-col mt-3">
                    {[...personalBests]
                      .filter((b) => {
                        const q = bestsSearchQuery.trim().toLowerCase();
                        return !q || b.exerciseName.toLowerCase().includes(q);
                      })
                      .sort((a, b) => a.exerciseName.localeCompare(b.exerciseName, undefined, { sensitivity: 'base' }))
                      .map(renderBestRow)}
                  </ul>
                </section>
              ) : (
                <div className="wk-card">
                  <p className="wk-body">Finish a workout and your best set on each lift appears here.</p>
                </div>
              )}
                <p className="wk-caption max-w-prose">
                Last {RECENT_DAYS} days: {recent.workouts.toLocaleString()} workouts, {recent.reps.toLocaleString()} reps, {whole(recent.volumeKg)} {units.unit} lifted. All time:{' '}
                {lifetime.workouts.toLocaleString()} workouts.
              </p>
              </>
            )}
          </>
        )}

        {(detail === 'weight' || detail === 'measurements' || detail === 'muscles') && (() => {
          const isWeight = compositionView === 'weight';
          const primaryCharts = isWeight
            ? visibleCompositionCharts.filter((c) => c.id === 'bodyweight' || c.points.length > 0)
            : visibleCompositionCharts.filter((c) => c.points.length > 0);
          const unloggedScaleCharts = isWeight
            ? visibleCompositionCharts.filter((c) => c.id !== 'bodyweight' && c.points.length === 0)
            : [];
          const loggedSiteIds = new Set(
            primaryCharts
              .map((c) => CHART_ID_TO_TAPE_SITE[c.id])
              .filter((id): id is BodyMeasurementSite => Boolean(id))
          );
          const unmeasuredSites = !isWeight
            ? BODY_MEASUREMENT_SITES.filter((s) => !loggedSiteIds.has(s.id))
            : [];
          const primaryUnmeasuredSites = unmeasuredSites.filter((s) => s.primary);
          const limbUnmeasuredSites = unmeasuredSites.filter((s) => !s.primary);

          return (
            <>
              {/* Body: Composition (weight and scale metrics), Measurements (tape) or Muscle groups. */}
              <div className="wk-segments grid-cols-3" role="tablist" aria-label="Body view">
                {BODY_SEGMENTS.map((v) => (
                  <button
                    key={v.detail}
                    type="button"
                    role="tab"
                    aria-selected={detail === v.detail}
                    onClick={() => {
                      triggerHaptic('light');
                      setDetail(v.detail);
                    }}
                    className={`wk-segment whitespace-nowrap ${detail === v.detail ? 'is-active' : ''}`}
                  >
                    {v.label}
                  </button>
                ))}
              </div>
              {/* The time scope sits above everything it changes, the summary card included. */}
              {detail !== 'muscles' && primaryCharts.length > 0 && (
                <TimelineToggle
                  value={detailTimeline}
                  onChange={setDetailTimeline}
                  ariaLabel={isWeight ? 'Body weight charts timeline' : 'Body measurements charts timeline'}
                />
              )}

              {/* Summary card (action card: header, two-line summary, then the one action): what the
                  charts or cards below show, in words, so the athlete never has to read them to find out. */}
              <section className="wk-card" aria-label={`${BODY_SEGMENTS.find((v) => v.detail === detail)?.label ?? 'Body'} summary`}>
                <div className="wk-card-header">
                  <h2 className="wk-title">{BODY_SEGMENTS.find((v) => v.detail === detail)?.label}</h2>
                </div>
                <CoachSummaryText
                  text={detail === 'muscles' ? muscleGroupsSummary : isWeight ? compositionDetailSummary : measurementsSummary}
                  splitBy="lines"
                  swapKey={`${detail}:${detailTimeline}`}
                />
                {detail !== 'muscles' && (
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      if (isWeight) openLogWeight();
                      else openLogMeasurements();
                    }}
                    className="wk-button gap-2 w-full mt-4 active:scale-[0.98] transition-transform"
                    style={{ background: 'var(--color-action-primary-bg)', color: 'var(--color-action-primary-fg)' }}
                  >
                    {isWeight ? <Scale className="w-4 h-4 stroke-[2]" /> : <Ruler className="w-4 h-4 stroke-[2]" />}
                    <span>{isWeight ? 'Log weight' : 'Log measurements'}</span>
                  </button>
                )}
              </section>

              {detail === 'muscles' ? (
                /* Muscle groups: each muscle's hard sets (plan weeks), strength, size and what it means. */
                muscleProgress.length > 0 &&
                  muscleProgress.map((m) => (
                    <MuscleProgressCard
                      key={m.key}
                      id={`muscle-${m.key}`}
                      progress={m}
                      formatLength={fmt.length}
                      formatWeight={(kg) => units.formatPrecise(kg)}
                    />
                  ))
              ) : (
              <>
              {!isWeight && measuredSymmetryPairs.length > 0 && (
                <div className="wk-card space-y-3">
                  <div className="wk-card-header">
                  <h2 className="wk-title">Symmetry</h2>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                    {measuredSymmetryPairs.map((pair) => (
                      <div key={pair.id} className="wk-raised">
                        <span className="block wk-meta-title">{pair.label}</span>
                        <span className="block wk-subhead tabular-nums mt-1" style={{ color: 'var(--color-text-primary)' }}>
                          L {fmt.length(pair.leftCm!)} · R {fmt.length(pair.rightCm!)}
                        </span>
                        <span
                          className="block wk-meta-title mt-1 tabular-nums"
                          style={{ color: pair.status === 'balanced' ? 'var(--wk-accent)' : 'var(--color-status-warning)' }}
                        >
                          {pair.status === 'balanced'
                            ? 'Balanced'
                            : `${pair.dominantSide === 'right' ? 'Right' : 'Left'} +${fmt.length(Math.abs(pair.diffCm ?? 0))}`}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {primaryCharts.length > 0 && (
                <>
                  {primaryCharts.map((chart) => (
                    <ProgressChartCard
                      key={chart.id}
                      chart={chart}
                      timeline={detailTimeline}
                      hideTimelineToggle
                    />
                  ))}
                </>
              )}

              {isWeight && unloggedScaleCharts.length > 0 && (
                <>
                  <button
                    type="button"
                    aria-expanded={showUnloggedScaleCharts}
                    onClick={() => {
                      triggerHaptic('light');
                      setShowUnloggedScaleCharts((v) => !v);
                    }}
                    className="wk-btn-secondary w-full"
                  >
                    {showUnloggedScaleCharts
                      ? 'Hide unmeasured scale metrics'
                      : `More scale metrics (${unloggedScaleCharts.length} not logged)`}
                  </button>
                  {showUnloggedScaleCharts &&
                    unloggedScaleCharts.map((chart) => (
                      <ProgressChartCard
                        key={chart.id}
                        chart={chart}
                        timeline={detailTimeline}
                        hideTimelineToggle
                        />
                    ))}
                </>
              )}

              {!isWeight && unmeasuredSites.length > 0 && (
                <section aria-label="Body measurement sites" className="wk-card space-y-2">
                  <div className="wk-card-header">
                    <h2 className="wk-title">
                      {primaryCharts.length > 0 ? 'Add another site' : 'Measure a body part'}
                    </h2>
                    <span className="wk-caption">Tap one to log</span>
                  </div>
                  <ul className="flex flex-col">
                    {primaryUnmeasuredSites.map((site, idx) => (
                      <li
                        key={site.id}
                        style={idx > 0 ? { borderTop: '1px solid var(--color-border-subtle)' } : undefined}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic('light');
                            openLogMeasurements(site.id);
                          }}
                          className="w-full text-left flex items-center justify-between gap-3 py-3 min-h-[44px]"
                        >
                          <span className="min-w-0">
                            <span className="wk-subhead block">{site.label}</span>
                            <span className="wk-caption block mt-1">{site.hint}</span>
                          </span>
                          <ChevronRight className="wk-chevron shrink-0" strokeWidth={2} aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                  {limbUnmeasuredSites.length > 0 && (
                    <>
                      <button
                        type="button"
                        aria-expanded={showLimbSitesList}
                        onClick={() => {
                          triggerHaptic('light');
                          setShowLimbSitesList((v) => !v);
                        }}
                        className="wk-btn-secondary w-full"
                      >
                        {showLimbSitesList
                          ? 'Hide arms & legs'
                          : `Arms & legs (${limbUnmeasuredSites.length} sites)`}
                      </button>
                      {showLimbSitesList && (
                        <ul className="flex flex-col pt-1">
                          {limbUnmeasuredSites.map((site, idx) => (
                            <li
                              key={site.id}
                              style={idx > 0 ? { borderTop: '1px solid var(--color-border-subtle)' } : undefined}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  triggerHaptic('light');
                                  openLogMeasurements(site.id);
                                }}
                                className="w-full text-left flex items-center justify-between gap-3 py-3 min-h-[44px]"
                              >
                                <span className="min-w-0">
                                  <span className="wk-subhead block">{site.label}</span>
                                  <span className="wk-caption block mt-1">{site.hint}</span>
                                </span>
                                <ChevronRight className="wk-chevron shrink-0" strokeWidth={2} aria-hidden="true" />
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </>
                  )}
                </section>
              )}
              </>
              )}
            </>
          );
        })()}
      </div>
    </>
  );

  const progressMenuItems: OverflowMenuItem[] = [
    {
      id: 'goals',
      label: 'Change goals',
      icon: <Target className="w-4 h-4 stroke-[2]" aria-hidden="true" />,
      onSelect: () => {
        triggerHaptic('light');
        setDetail('goals');
      },
    },
    {
      id: 'widgets',
      label: 'Customize widgets',
      trailing: `${activeWidgets.length} active`,
      icon: <SlidersHorizontal className="w-4 h-4 stroke-[2]" aria-hidden="true" />,
      onSelect: () => {
        triggerHaptic('light');
        setDetail('widgets');
      },
    },
  ];

  const overview = (
    <>
      <header className="relative pt-2">
        <p className="wk-caption">Your progress</p>
        <div className="flex items-center justify-between gap-3 mt-1">
          {/* The goal the progress is toward. */}
          <h1 className="wk-page-title">{GOAL_DISPLAY_NAME[profile.goalPhase || 'Lean Bulk']}</h1>
          <OverflowMenu
            triggerAriaLabel="Progress options: change goals and customize widgets"
            menuAriaLabel="Progress options"
            items={progressMenuItems}
          />
        </div>
      </header>

      {hasWidget('goals') && (
        <GoalsHero
          rings={goalRings}
          summary={goalsSummary}
          goals={knowledgeGraph.goals}
          cardSummaries={goalCardSummaries}
          onOpenGoal={(id) => {
            if (id.startsWith('strength-none')) {
              openLogWeight();
              return;
            }
            setOpenGoalId(id);
          }}
        />
      )}

      <div
        ref={cardsTopRef}
        className={`flex flex-col gap-3 ${hasWidget('goals') ? 'mt-4' : 'mt-5'}`}
      >
        {/* One card per progress story. Strength: trend, level on each lift, personal bests, balance. */}
        {hasWidget('strength-standards') && (
          <StrengthOverviewCard
            onOpen={() => setDetail('standards')}
            calibrating={calibrating}
            hasBodyweight={hasBodyweight}
            report={movementStandards}
            trophies={trophies}
            insight={strengthInsight}
          />
        )}

        {/* Composition: weight, body fat and lean mass, with waist as the size story. */}
        {hasWidget('composition') && (
          <CompositionCard
            title="Body"
            sectionLabel="Composition"
            biometrics={biometrics}
            goalPhase={profile.goalPhase}
            onOpenLog={() => setDetail('weight')}
            workouts={workouts}
            expectation={knowledgeGraph.goalExpectation}
          >
            <div className="mt-4 pt-4 border-t" style={{ borderColor: 'var(--color-border-subtle)' }}>
              <div className="flex items-center justify-between gap-2">
                <span className="wk-label">Measurements</span>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    setDetail('measurements');
                  }}
                  className="wk-meta-title min-h-[44px] px-2 -my-2 -mr-2"
                  style={{ color: 'var(--color-text-secondary)' }}
                >
                  {tapeHighlights.length > 0 ? 'See all' : 'Add'}
                </button>
              </div>
              {tapeHighlights.length > 0 ? (
                <StatRow
                  stats={tapeHighlights.map((m) => {
                    const [value, unit] = fmt.length(m.value).split(' ');
                    return {
                      label: m.label,
                      value,
                      unit,
                      note: m.change === undefined || m.change === 0 ? (m.change === 0 ? 'No change' : 'First reading') : `${m.change > 0 ? 'Up' : 'Down'} ${fmt.length(Math.abs(m.change))}`,
                    };
                  })}
                />
              ) : waistLogged ? null : (
                <p className="wk-caption mt-1 max-w-prose">
                  Add your waist to see size alongside weight: measure at the navel, first thing in the morning.
                </p>
              )}
            </div>
          </CompositionCard>
        )}

        {/* Activity & recovery: steps, plus Whoop when connected. */}
        {hasWidget('steps') && (
          <OverviewCard title="Activity & recovery" opens="daily steps history" onOpen={() => setDetail('steps')}>
            {latestStepsEntry || todaySteps > 0 ? (
              <div className="flex items-end justify-between gap-3 mt-4">
                <div className="min-w-0">
                  <p className="wk-caption">
                    Steps {todaySteps > 0 ? 'today' : `(${shortDate(latestStepsEntry!.date)})`}
                  </p>
                  <p className="wk-display mt-1">
                    {Math.round(todaySteps > 0 ? todaySteps : latestStepsEntry!.value).toLocaleString()}
                  </p>
                  {avgSteps7d !== null && (
                    <p className="wk-caption mt-2 tabular-nums">
                      7-day avg {avgSteps7d.toLocaleString()}
                    </p>
                  )}
                  {stepsGoal && (
                    <span
                      className="wk-pill mt-2 tabular-nums"
                      style={{
                        background: todaySteps >= stepsGoal.target ? 'var(--color-status-positive-soft)' : 'var(--wk-pill)',
                        color: todaySteps >= stepsGoal.target ? 'var(--wk-accent)' : 'var(--color-status-neutral)',
                      }}
                    >
                      {todaySteps >= stepsGoal.target
                        ? `Goal met (${stepsGoal.target.toLocaleString()})`
                        : `${todaySteps.toLocaleString()} / ${stepsGoal.target.toLocaleString()} goal`}
                    </span>
                  )}
                </div>
                {stepsChart.points.length >= 2 && (
                  <Sparkline
                    points={stepsChart.points}
                    tone="telemetry"
                    positiveProgress={Boolean(stepsGoal && todaySteps >= stepsGoal.target)}
                    label={`Daily steps from ${Math.round(stepsChart.points[0].value).toLocaleString()} to ${Math.round(stepsChart.points[stepsChart.points.length - 1].value).toLocaleString()}`}
                  />
                )}
              </div>
            ) : (
              <p className="wk-body mt-3 max-w-prose">{stepsChart.summary}</p>
            )}
            {whoopConfigured && (
              <div className="mt-4 pt-4 border-t" style={{ borderColor: 'var(--color-border-subtle)' }}>
                <div className="flex items-center justify-between gap-2">
                  <span className="wk-label">Whoop</span>
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      setDetail('whoop');
                    }}
                    className="wk-meta-title min-h-[44px] px-2 -my-2 -mr-2"
                    style={{ color: 'var(--color-text-secondary)' }}
                  >
                    See all
                  </button>
                </div>
                <StatRow
                  stats={[
                    { label: 'Recovery', value: whoopSnapshot.recoveryScore !== undefined ? `${Math.round(whoopSnapshot.recoveryScore)}%` : '—' },
                    { label: 'Day strain', value: whoopSnapshot.dayStrain !== undefined ? whoopSnapshot.dayStrain.toFixed(1) : '—' },
                    { label: 'Sleep', value: whoopSnapshot.sleepHours !== undefined ? whoopSnapshot.sleepHours.toFixed(1) : '—', unit: whoopSnapshot.sleepHours !== undefined ? 'h' : undefined },
                  ]}
                />
              </div>
            )}
          </OverviewCard>
        )}

        {activeWidgets.map((wid) => {
          const parsed = parseProgressWidgetId(wid);
          if (parsed.kind === 'exercise') {
            const def = exerciseCatalog.find((e) => e.id === parsed.exerciseId);
            const histEx = def
              ? undefined
              : workouts.flatMap((w) => w.exercises).find((e) => e.exerciseId === parsed.exerciseId);
            const exDef = def
              ? {
                  id: def.id,
                  name: def.name,
                  equipment: def.equipment,
                  isRdl: def.isRdl,
                  isWeightedCalisthenic: def.isWeightedCalisthenic,
                }
              : histEx
              ? {
                  id: histEx.exerciseId,
                  name: histEx.name,
                  equipment: histEx.equipment,
                  isRdl: histEx.isRdl,
                  isWeightedCalisthenic: histEx.isWeightedCalisthenic,
                }
              : null;
            if (!exDef) return null;
            const chart = buildExerciseProgressChart({
              exercise: exDef,
              workouts,
              bodyweightKg: hasBodyweight ? bodyweightEmaKg : 0,
              biometrics,
              exerciseCatalog,
              fmt,
            });
            return (
              <ProgressChartCard
                key={wid}
                chart={chart}
                onOpen={() => setInspectedExerciseId(exDef.id)}
                openLabel={`Open details for ${formatSentenceCase(exDef.name)}`}
              />
            );
          }
          return null;
        })}

        {activeWidgets.length === 0 && (
          <section className="wk-card" aria-label="No widgets selected">
            <div className="wk-card-header">
            <h2 className="wk-h1">Progress widgets hidden</h2>
            </div>
            <p className="wk-body mt-2 max-w-prose">
              Choose what you want to track here, or let Treise pin the widgets you care about.
            </p>
            <div className="flex flex-col gap-2 mt-4">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setDetail('widgets');
                }}
                className="wk-btn-secondary w-full justify-center min-h-[48px]"
              >
                Customize widgets
              </button>
              {onOpenCoach && (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    onOpenCoach({ detail: 'widgets' });
                  }}
                  className="wk-btn-secondary w-full min-h-[48px] inline-flex items-center justify-center gap-2"
                >
                  <Sparkles
                    className="w-4 h-4 shrink-0"
                    style={{ color: 'var(--color-coach-accent)' }}
                    strokeWidth={2.2}
                    aria-hidden="true"
                  />
                  <span>Ask Treise to set up Progress</span>
                </button>
              )}
            </div>
          </section>
        )}
      </div>
    </>
  );

  const goalScreen = openGoal && (
    <>
      <DetailHeader title={openGoal.title} onBack={() => setOpenGoalId(null)} />
      <div ref={cardsTopRef} className="flex flex-col gap-3 mt-4">
        <GoalDetailScreen
          goal={openGoal}
          goals={knowledgeGraph.goals}
          strengthIndex={strengthIndex}
          weightIndex={weightIndex}
          supporting={compositionCharts.filter((c) => (c.id === 'lean-mass' || c.id === 'waist') && c.points.length > 0)}
          onOpenGoal={setOpenGoalId}
          onLogWeight={openLogWeight}
          onLogMeasurements={() => openLogMeasurements('waist')}
          onAskCoach={
            onOpenCoach
              ? (prompt) => onOpenCoach({ goalId: openGoal.id, prompt })
              : undefined
          }
        />
        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            setOpenGoalId(null);
            setDetail('goals');
          }}
          className="wk-btn-secondary w-full justify-center min-h-[48px]"
        >
          Change goals
        </button>
      </div>
    </>
  );

  return (
    <div className="wk -mx-4 px-4 pb-28">
      <PageTopGradient markerRef={cardsTopRef} deps={[detail, openGoalId, workouts.length, activeWidgets.join(',')]} />
      {goalScreen || detailScreen || overview}

      {showLogModal && (
        <WeightLogModal
          currentWeight={latestWeighIn?.bodyweightKg ?? 0}
          currentEma={bodyweightEmaKg}
          biometrics={biometrics}
          initialMode={logModalMode}
          initialSite={logModalSite}
          heightCm={
            profile.measuredHeightCm ??
            [...biometrics].reverse().find((b) => typeof b.heightCm === 'number' && b.heightCm > 0)?.heightCm
          }
          athleteAge={profile.ageEntered ? profile.age : undefined}
          athleteGender={profile.sexEntered ? profile.gender : undefined}
          showScaleCard={profile.workoutDisplay?.showScaleCard !== false}
          showTapeCard={profile.workoutDisplay?.showTapeCard !== false}
          onHideDeviceCard={(kind) =>
            onUpdateProfile({
              workoutDisplay: {
                ...(profile.workoutDisplay ?? {}),
                [kind === 'scale' ? 'showScaleCard' : 'showTapeCard']: false,
              },
            })
          }
          onSave={handleSaveAndShowComposition}
          onAutoCapture={handleSaveAndShowComposition}
          onClose={() => setShowLogModal(false)}
        />
      )}

      {inspectedExercise && (
        <ExerciseDetailModal
          exercise={inspectedExercise.exercise}
          exerciseDef={inspectedExercise.exerciseDef}
          exerciseCatalog={exerciseCatalog}
          workouts={workouts}
          biometrics={biometrics}
          bodyweightKg={hasBodyweight ? bodyweightEmaKg : 0}
          goalPhase={profile.goalPhase}
          readinessState={readinessState}
          intervention={coachInterventions.find((i) => i.exerciseId === inspectedExercise.exercise.exerciseId)}
          onAcceptIntervention={onAcceptIntervention}
          onDismissIntervention={onDismissIntervention}
          onAskCoach={
            onOpenCoach
              ? (exId) =>
                  onOpenCoach({
                    detail: detail ?? undefined,
                    prompt: `Review my progress and form cues for ${formatSentenceCase(inspectedExercise.exercise.name)}`,
                    ...(exId ? {} : {}),
                  })
              : undefined
          }
          onClose={() => setInspectedExerciseId(null)}
        />
      )}
    </div>
  );
};
