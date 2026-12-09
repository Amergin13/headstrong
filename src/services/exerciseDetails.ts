/**
 * Pure domain builders for the Exercise Detail drill-in modal (`ExerciseDetailModal`)
 * and shared TrendChart specification used on both `ExerciseCard` and `ExerciseDetailModal`.
 *
 * All performance numbers come strictly from `workouts` and `buildExerciseInsight`
 * (zero fabricated metrics). Form guidance prefers `exercise.exerciseNotes` when supplied
 * by a program template and falls back cleanly to exercise-specific or movement-family cues.
 */
import type { DeltaPolarity } from './progressSeries';
import {
  calculateE1RM,
  getBodyweightLoadRatio,
  isAssistedExercise,
  isTimedExercise,
  usesOneDumbbell,
} from '../engine/e1rm';
import { getGoalAdaptedVolumeRange, HYPERTROPHY_VOLUME_LANDMARKS } from '../engine/hypertrophyVolume';
import { calculate5StepWarmupRamp } from '../engine/muscleBuildingProgram';
import { getMovementFamilyLabel, getMovementVectorId } from '../engine/progression';
import { LOW_RECOVERY_ADVICE_SHORT, MUSCLE_FRIENDLY_NAMES, getWorkoutCompletedAt } from '../engine/recovery';
import {
  BiometricLog,
  EquipmentType,
  ExerciseDefinition,
  ExerciseSession,
  ExperienceLevel,
  GoalPhase,
  IntensityProtocol,
  ProgressionPrescription,
  ReadinessState,
  ResistanceProfile,
  StrengthPillar,
  WorkoutSession,
} from '../engine/types';
import { bodyweightOnDate } from '../engine/ema';
import { buildExerciseInsight, ExerciseInsight } from './exerciseInsight';
import { calculateWeeklyMuscleVolumeBreakdown, PlanWeekVolume } from './storage';
import { isLoggedWorkingSet, isWorkingSet, setWeightKg } from '../engine/sets';
import { formatSentenceCase } from '../utils/typography';
import { MUSCLE_TO_VOLUME_KEY } from '../engine/hypertrophyVolume';

const EQUIPMENT_DISPLAY: Record<EquipmentType, string> = {
  barbell: 'Barbell',
  dumbbell: 'Dumbbells',
  cable: 'Cable',
  machine: 'Machine',
  bodyweight: 'Bodyweight',
  weighted_bodyweight: 'Weighted bodyweight',
};

const RESISTANCE_DISPLAY: Record<ResistanceProfile, string> = {
  lengthened: 'Hardest in the stretch',
  mid: 'Even through the range',
  shortened: 'Hardest at the squeeze',
};

const JOINT_DISPLAY: Record<string, string> = {
  shoulders: 'Shoulders',
  elbows: 'Elbows',
  wrists: 'Wrists',
  spine: 'Lower back',
  hips: 'Hips',
  knees: 'Knees',
};

/**
 * Concise, biomechanically accurate 3-step form fundamentals for core exercises
 * whose template omits multi-step `exerciseNotes`.
 */
const FORM_STEPS_BY_ID: Record<string, string[]> = {
  'ex-barbell-squat': [
    'Set feet shoulder-width with toes turned slightly out, brace your ribs down before descending.',
    'Sit hips down and back so knees track in line with toes until crease of hip passes top of thigh.',
    'Drive evenly through mid-foot and keep chest angled together with your hips back to lockout.',
  ],
  'ex-leg-press': [
    'Place feet around shoulder-width on the sled and press lower back and hips flat against the pad.',
    'Lower the sled smoothly until your knees are deeply bent, without lifting your tailbone off the seat.',
    'Press through heels and mid-foot to just shy of hard knee lockout.',
  ],
  'ex-bench-press': [
    'Set shoulder blades tucked back and down into the bench with feet planted firmly on the floor.',
    'Lower the bar under control to your lower sternum with forearms vertical and elbows ~45° from sides.',
    'Touch lightly without bouncing and press up and slightly back toward shoulder line.',
  ],
  'ex-db-bench-press': [
    'Set the bench at 20–30° incline, retract shoulder blades, and plant feet firmly.',
    'Lower the dumbbells outside your upper chest until you feel a clean stretch with wrists stacked over elbows.',
    'Press smoothly upward along a slight inward arc without clanking bells together.',
  ],
  'ex-flat-db-press': [
    'Pull shoulder blades down and together into the flat bench with feet planted solidly.',
    'Lower both dumbbells beside your mid-chest under 2–3s control until a full pec stretch.',
    'Press up while keeping your shoulders pinned to the bench.',
  ],
  'ex-lat-pulldown': [
    'Grip the bar just outside shoulder width and lock thighs snugly under the pad.',
    'Initiate by depressing shoulder blades down, then drive elbows toward your hips to bring bar to upper chest.',
    'Bring it back overhead slowly until your lats are fully stretched.',
  ],
  'ex-weighted-pullup': [
    'Start from a dead hang with shoulders active (pulled away from ears) and ribs braced.',
    'Drive elbows down and back until your chin clears the bar without swinging the legs.',
    'Lower under control all the way to full arm extension on every rep.',
  ],
  'ex-chinup': [
    'Take an underhand shoulder-width grip from a controlled hang with core braced.',
    'Pull chest toward the bar while driving elbows down beside your ribs.',
    'Lower steadily for 2–3 seconds down to straight arms.',
  ],
  'ex-rdl': [
    'Unlock knees slightly at the top, keep lats tight, and shave the bar smoothly down your thighs.',
    'Push hips straight back while keeping spine neutral until hamstrings hit peak tension around mid-shin.',
    'Drive hips forward powerfully with glutes without over-arching at lockout.',
  ],
  'ex-deadlift': [
    'Set bar over mid-foot, take the slack out of the bar, and flatten your back before lifting.',
    'Push the floor away smoothly with legs while keeping the bar tight against shins and thighs.',
    'Lock hips and knees together upright, then hinge back first before bending knees on the descent.',
  ],
  'ex-db-rdl': [
    'Hold dumbbells in front of thighs with shoulders packed down and a soft bend in the knees.',
    'Push your hips back with the weights close to your legs until you feel a deep stretch in your hamstrings.',
    'Squeeze glutes to bring hips back through to tall standing.',
  ],
  'ex-db-lateral-raise': [
    'Hinge slightly forward with dumbbells just ahead of thighs and elbows slightly bent.',
    'Raise your arms out to shoulder height, slightly forward of your sides (about 30°), leading with your elbows.',
    'Lower slowly without letting weights drop or torso heave.',
  ],
  'ex-tricep-pushdown': [
    'Pin upper arms comfortably beside your ribs with torso angled slightly toward the cable stack.',
    'Straighten your elbows fully while keeping your shoulders still.',
    'Control the handle up past 90° elbow bend for a full triceps stretch without elbows flaring.',
  ],
  'ex-db-shoulder-press': [
    'Set bench upright or high-incline, brace core against back pad, and keep wrists stacked over forearms.',
    'Lower dumbbells smoothly until handles reach ear/chin level with elbows slightly forward of torso.',
    'Drive straight overhead to smooth lockout without shrugging shoulders toward ears.',
  ],
  'ex-ohp': [
    'Grip just outside shoulder width, squeeze glutes and brace abs hard before pressing.',
    'Tuck chin slightly back as bar travels straight overhead, then push torso slightly under at lockout.',
    'Lower under control straight back to upper chest with elbows stacked underneath.',
  ],
  'ex-cable-row': [
    'Sit tall with knees softly bent, torso vertical, and arms fully extended into a clean mid-back stretch.',
    'Pull handle toward your navel while drawing shoulder blades smoothly together and keeping traps down.',
    'Hold briefly at the torso, then allow arms and shoulder blades to glide forward under control.',
  ],
  'ex-leg-curl': [
    'Align knee joint with machine pivot point and anchor hips down firmly against the seat.',
    'Curl smoothly through full range toward the seat until hamstrings contract hard.',
    'Lower slowly without letting the stack slam.',
  ],
  'ex-bicep-curl': [
    'Set bench to ~45–60° incline, let upper arms hang straight down perpendicular to the floor.',
    'Curl both dumbbells up while pinning elbows behind torso without swinging shoulders forward.',
    'Lower until your arms are straight to work the biceps in the stretch.',
  ],
  'ex-forearm-plank': [
    'Stack elbows directly under shoulders with forearms parallel and feet hip-width apart.',
    'Tuck pelvis slightly under, squeeze glutes and brace abs so lower back stays flat.',
    'Breathe steadily through tension without letting hips sag or pike upward.',
  ],
  'ex-side-plank': [
    'Stack elbow directly under bottom shoulder and align ears, hips, and ankles in one straight line.',
    'Lift your bottom hip off the floor by squeezing your side abs and glutes.',
    'Hold steady without torso twisting forward.',
  ],
  'ex-dead-hang': [
    'Grip the bar shoulder-width with straight arms and let your body stretch out while you keep breathing.',
    'Let your shoulders stretch, or pull them slightly down, whichever feels better.',
    'Step down gently rather than dropping off a fatigued grip.',
  ],
};

const FORM_STEPS_BY_FAMILY: Record<string, string[]> = {
  'vector-pillar-horizontal-push': [
    'Anchor shoulder blades down and back against the bench or floor so your chest leads every rep.',
    'Lower under 2–3s control until a clear stretch across the chest with elbows ~45° from torso.',
    'Press up without losing your shoulder position or bouncing out of the bottom.',
  ],
  'vector-pillar-vertical-push': [
    'Stack wrists over elbows, brace glutes and abs, and keep ribs tucked down.',
    'Press overhead without leaning back too far or shrugging.',
    'Lower slowly under control back to shoulder/chin level.',
  ],
  'vector-pillar-horizontal-pull': [
    'Start each rep by letting your shoulder blades move forward, without rounding your lower back.',
    'Lead with elbows back toward hips/ribs rather than curling excessively with biceps.',
    'Control the return back to full mid-back stretch.',
  ],
  'vector-pillar-vertical-pull': [
    'Begin from full overhead arm extension with shoulders pulled away from ears.',
    'Drive elbows down toward your sides while lifting chest slightly toward the bar/handle.',
    'Pause briefly at peak squeeze, then stretch all the way back overhead.',
  ],
  'vector-pillar-squat': [
    'Keep pressure spread evenly across heel, big toe, and little toe throughout the rep.',
    'Brace torso before descending and let knees track smoothly over toes to full comfortable depth.',
    'Stand smoothly out of the bottom while maintaining trunk angle.',
  ],
  'vector-pillar-hinge': [
    'Keep a flat spine and brace core before pushing hips straight backward.',
    'Feel the stretch in your hamstrings and glutes without rounding your lower back.',
    'Drive hips forward into standing lockout by squeezing glutes.',
  ],
  'vector-iso-sidedelts': [
    'Keep a soft bend in your elbows and raise the weights slightly forward of your sides.',
    'Stop near shoulder level rather than shrugging traps upward.',
    'Control the lowering phase all the way down.',
  ],
  'vector-iso-reardelts': [
    'Keep torso braced and shoulder blades relaxed so rear shoulders do the work instead of mid-traps.',
    'Sweep your elbows out to the sides without resting at the bottom.',
    'Pause briefly at full contraction and resist gravity on the return.',
  ],
  'vector-iso-triceps': [
    'Keep upper arms steady beside torso or overhead without swinging from the shoulders.',
    'Move strictly through elbow extension to full contraction, then flex deep on the return.',
  ],
  'vector-iso-biceps': [
    'Pin upper arms calmly at your sides without heaving torso backward.',
    'Curl all the way up smoothly and lower all the way down to straight arms.',
  ],
  'vector-iso-hamstrings': [
    'Keep your hips pressed down flat so your lower back stays still.',
    'Flex knees smoothly and control the slow return to near-full stretch.',
  ],
  'vector-iso-quads': [
    'Anchor back and hips into the seat pad before extending.',
    'Control the lowering phase deeply rather than kicking up with momentum.',
  ],
  'vector-iso-calves': [
    'Pause for 1–2 seconds in the full bottom stretch on every rep to remove Achilles bounce.',
    'Rise high onto the balls of your feet and squeeze briefly at the top.',
  ],
  'vector-iso-core': [
    'Brace ribs down toward pelvis before moving and avoid cranking the lower back.',
    'Control every rep or hold with steady breathing instead of momentum.',
  ],
};

export interface ExerciseLoggedSessionEntry {
  workoutId: string;
  workoutName: string;
  date: string;
  completedAtMs: number;
  bestE1rmKg: number;
  sets: {
    weightKg: number;
    reps: number;
    rir?: number;
    durationSeconds?: number;
    perSide?: boolean;
    repsLeft?: number;
    repsRight?: number;
  }[];
  athleteNote?: string;
}

export interface ExerciseWeeklyMuscleVolume {
  muscleKey: string;
  muscleName: string;
  total: number;
  direct: number;
  fractional: number;
  targetMin: number;
  targetMax: number;
  goalLabel: string;
  frequencyCue?: string;
  /** On a plan: the sets this plan week prescribes (total/direct/fractional are then logged in the plan week). */
  planned?: number;
}

export interface ExerciseDetailModel {
  title: string;
  primaryMuscle: string;
  secondaryMuscles: string[];
  movementPattern: string;
  equipmentLabel: string;
  resistanceLabel?: string;
  joints: string[];
  overviewText?: string;
  biomechanicalCue?: string;
  formSteps: string[];
  formStepsSource: 'program' | 'library' | 'pattern';
  hasTempoPacer: boolean;
  customTempoText: string | null;
  tempoBreakdown: string | null;
  restLabel: string | null;
  targetSummary: string;
  loadExplanation: string | null;
  readinessNote: string | null;
  intensityProtocol?: IntensityProtocol;
  warmupSteps: ReturnType<typeof calculate5StepWarmupRamp>;
  loggedSessions: ExerciseLoggedSessionEntry[];
  sessionCount: number;
  /** The figures at the top of the exercise screen, in the order the trend card shows them: the
   * latest estimated max, best set and last time (holds and unweighted work have no estimated max). A figure with nothing logged reads "—". */
  headlineStats: ExerciseHeadlineStat[];
  metricTitle: string;
}

export interface ExerciseHeadlineStat {
  id: 'last' | 'best_set' | 'estimated_max';
  label: 'Last' | 'Best set' | 'Estimated max';
  value: string;
  /** Reps in that set, or what the figure counts. */
  note?: string;
}

export interface ExerciseTrendSpec {
  points: { date: string; value: number; pointLabel?: string; detailLabel?: string }[];
  format: (v: number) => string;
  label: string;
  /** Optional calm single-line micro-header above the chart (used by Best set isolation trend graphs). */
  caption?: string;
  /** Optional right-aligned latest set summary paired with `caption`. */
  latestDisplay?: string;
  /**
   * The best-set line's verdict when the plotted value alone can't say it (a heavier weight for fewer
   * reps is progress): 'positive', 'warning' (lighter, or fewer reps at the same weight) or 'neutral'.
   * E1RM lines leave it to TrendChart, which compares the first and last points.
   */
  polarity?: DeltaPolarity;
  /** 'best_set_reps' | 'best_set_load' when built from bestSetHistory for isolation lifts. */
  mode?: 'e1rm' | 'reps' | 'added_kg' | 'time' | 'best_set_reps' | 'best_set_load';
  emptyTitle: string;
  emptyMessage: string;
}

export interface ExerciseTrendSpecOptions {
  isIsolation?: boolean;
  isTwoDumbbell?: boolean;
  /** Formats load in the athlete's display unit (e.g. "12 kg" or "25 lb"); falls back to formatPreciseWeight. */
  formatWeight?: (kg: number) => string;
}

export function buildExerciseTrendSpec(
  insight: ExerciseInsight | undefined,
  isTimed: boolean,
  formatPreciseWeight: (kg: number) => string,
  toLocalDate: (d: Date) => string,
  options?: ExerciseTrendSpecOptions
): ExerciseTrendSpec {
  const isIsolation = !isTimed && Boolean(options?.isIsolation ?? insight?.isIsolation);

  // Isolation / small-muscle lifts plot a single calm Best Set trend graph (never a noisy E1RM
  // and never a cluttered multi-tile table):
  // - Constant working weight (or bodyweight) -> clean rising Reps trend line at that weight.
  // - Changing working weights -> clean working-load trend line with compact "12×15" point labels
  //   so stepping up in weight never looks like a sawtooth regression.
  if (isIsolation) {
    const bestSets = (insight?.bestSetHistory ?? []).slice(-10);
    const fmtWt = options?.formatWeight ?? formatPreciseWeight;
    const dbSuffix = options?.isTwoDumbbell ? '/DB' : '';
    const stripUnit = (s: string) => s.replace(/\s+(kg|lb|lbs)$/i, '');
    const fmtFullSet = (w: number, r: number) =>
      w > 0 ? `${fmtWt(w)}${dbSuffix} × ${r}` : `${r} reps`;

    if (bestSets.length === 0) {
      return {
        points: [],
        format: (v) => `${Math.round(v)} reps`,
        label: 'No sessions logged yet. Your best set trend appears here after your first session.',
        caption: 'Best set',
        mode: 'best_set_reps',
        emptyTitle: 'No history yet',
        emptyMessage: 'Complete working sets to record your starting best set.',
      };
    }

    const uniqueWeights = new Set(bestSets.map((pt) => Math.round(pt.weightKg * 10) / 10));
    const allBodyweight = bestSets.every((pt) => pt.weightKg <= 0);
    const constantWeight = uniqueWeights.size === 1 && !allBodyweight;
    const first = bestSets[0];
    const last = bestSets[bestSets.length - 1];
    const latestDisplay = fmtFullSet(last.weightKg, last.reps);

    if (allBodyweight || constantWeight) {
      const wtLabel = constantWeight ? `${fmtWt(first.weightKg)}${dbSuffix}` : null;
      const caption = wtLabel ? `Best set · reps at ${wtLabel}` : 'Best set · reps';
      const polarity: DeltaPolarity =
        bestSets.length < 2 || last.reps === first.reps ? 'neutral' : last.reps > first.reps ? 'positive' : 'warning';
      const label =
        bestSets.length >= 2
          ? `Best set over your last ${bestSets.length} sessions${wtLabel ? ` at ${wtLabel}` : ''}: ${first.reps} reps to ${last.reps} reps`
          : `Starting best set: ${latestDisplay}. The trend line starts after your next session.`;
      return {
        points: bestSets.map((pt) => ({
          date: pt.date,
          value: pt.reps,
          pointLabel: String(pt.reps),
          detailLabel: fmtFullSet(pt.weightKg, pt.reps),
        })),
        format: (v) => `${Math.round(v)} reps`,
        label,
        caption,
        latestDisplay,
        polarity,
        mode: 'best_set_reps',
        emptyTitle: 'No history yet',
        emptyMessage: 'Complete working sets to record your starting best set.',
      };
    }

    const sameWeight = Math.abs(last.weightKg - first.weightKg) <= 0.05;
    const polarity: DeltaPolarity =
      bestSets.length < 2
        ? 'neutral'
        : last.weightKg > first.weightKg + 0.05 || (sameWeight && last.reps > first.reps)
        ? 'positive'
        : last.weightKg < first.weightKg - 0.05 || (sameWeight && last.reps < first.reps)
        ? 'warning'
        : 'neutral';
    const label =
      bestSets.length >= 2
        ? `Best set over your last ${bestSets.length} sessions: ${fmtFullSet(first.weightKg, first.reps)} to ${latestDisplay}`
        : `Starting best set: ${latestDisplay}. The trend line starts after your next session.`;

    return {
      points: bestSets.map((pt) => ({
        date: pt.date,
        value: pt.weightKg,
        pointLabel: `${stripUnit(fmtWt(pt.weightKg))}×${pt.reps}`,
        detailLabel: fmtFullSet(pt.weightKg, pt.reps),
      })),
      format: (v) => `${fmtWt(v)}${dbSuffix}`,
      label,
      caption: 'Best set · load & reps',
      latestDisplay,
      polarity,
      mode: 'best_set_load',
      emptyTitle: 'No history yet',
      emptyMessage: 'Complete working sets to record your starting best set.',
    };
  }

  const history = insight?.history ?? [];
  const fmtVal = (v: number) =>
    insight?.metric === 'time'
      ? `${Math.round(v)}s`
      : insight?.metric === 'reps'
      ? `${Math.round(v)} reps`
      : formatPreciseWeight(v);

  const metricName =
    insight?.metric === 'time'
      ? 'hold duration'
      : insight?.metric === 'reps'
      ? 'best set'
      : insight?.metric === 'added_kg'
      ? 'top added weight'
      : insight?.includesBodyweight
      ? 'estimated max (bodyweight + added weight)'
      : 'estimated max';

  const firstVal = history[0] ? fmtVal(history[0].value ?? history[0].e1rmKg) : '';
  const lastVal = history[history.length - 1]
    ? fmtVal(history[history.length - 1].value ?? history[history.length - 1].e1rmKg)
    : '';

  const label =
    history.length >= 2
      ? `${metricName.charAt(0).toUpperCase() + metricName.slice(1)} over your last ${history.length} sessions: ${firstVal} to ${lastVal}`
      : history.length === 1
      ? `Starting point: ${metricName} ${firstVal}. The trend line starts after your next session.`
      : `No sessions logged yet. Your ${metricName} for this exercise appears here after your first session.`;

  return {
    points: history.map((h) => ({
      date: toLocalDate(new Date(h.at)),
      value: h.value ?? h.e1rmKg,
    })),
    format: fmtVal,
    label,
    mode: insight?.metric ?? 'e1rm',
    emptyTitle: 'No history yet',
    emptyMessage: isTimed
      ? 'Finish your hold sets to set your starting hold time.'
      : 'Finish your working sets to set your starting estimated max.',
  };
}

function formatRestDuration(seconds?: number): string | null {
  if (!seconds || seconds <= 0) return null;
  if (seconds < 60) return `${seconds} s`;
  const mins = Math.floor(seconds / 60);
  const rem = seconds % 60;
  return rem > 0 ? `${mins} min ${rem} s` : `${mins} min`;
}

function formatTempoCode(tempo?: string): string | null {
  if (!tempo || !/^[\dXx]{4}$/.test(tempo)) return null;
  const [lower, pauseBottom, lift, pauseTop] = tempo.split('');
  const step = (ch: string) => (ch.toUpperCase() === 'X' ? 'explosive' : `${ch}s`);
  const parts = [
    `Lower ${step(lower)}`,
    pauseBottom !== '0' ? `Pause ${step(pauseBottom)}` : null,
    `Lift ${step(lift)}`,
    pauseTop !== '0' ? `Squeeze ${step(pauseTop)}` : null,
  ].filter(Boolean);
  return `${tempo} (${parts.join(' · ')})`;
}


export function buildExerciseDetailModel(params: {
  exercise: ExerciseSession;
  exerciseDef?: ExerciseDefinition;
  workouts?: WorkoutSession[];
  biometrics?: BiometricLog[];
  insight?: ExerciseInsight;
  bodyweightKg?: number;
  muscleLabel?: string;
  prescription?: ProgressionPrescription;
  readinessState?: ReadinessState;
  formatWeight: (kg: number) => string;
  formatPreciseWeight: (kg: number) => string;
}): ExerciseDetailModel {
  const {
    exercise,
    exerciseDef,
    workouts = [],
    biometrics,
    insight,
    bodyweightKg = 0,
    muscleLabel,
    prescription,
    readinessState = 'Normal',
    formatWeight,
    formatPreciseWeight,
  } = params;

  const timed = isTimedExercise(exercise);
  const workingSets = exercise.sets.filter(isWorkingSet);
  const firstWorking = workingSets[0] ?? exercise.sets[0];
  const currentWeight = firstWorking?.targetWeightKg ?? 20;

  const primaryMuscle =
    muscleLabel ??
    (exerciseDef?.primaryMuscle ? MUSCLE_FRIENDLY_NAMES[exerciseDef.primaryMuscle] : exercise.pillar);
  const secondaryMuscles = (exerciseDef?.secondaryMuscles ?? []).map(
    (m) => MUSCLE_FRIENDLY_NAMES[m] ?? m
  );
  const movementPattern = getMovementFamilyLabel(exerciseDef ?? exercise);
  const equipmentLabel = EQUIPMENT_DISPLAY[exercise.equipment] ?? exercise.equipment;
  const resProf = exerciseDef?.resistanceProfile ?? exercise.resistanceProfile;
  const resistanceLabel = resProf ? RESISTANCE_DISPLAY[resProf] : undefined;
  const joints = (exerciseDef?.primaryJoints ?? []).map((j) => JOINT_DISPLAY[j] ?? j);

  const hasProgramSteps = Boolean(exercise.exerciseNotes && exercise.exerciseNotes.length > 0);
  const idSteps = FORM_STEPS_BY_ID[exercise.exerciseId];
  const familySteps = FORM_STEPS_BY_FAMILY[getMovementVectorId(exerciseDef ?? exercise)];
  const formSteps = hasProgramSteps
    ? exercise.exerciseNotes!
    : idSteps ?? familySteps ?? [
        'Establish a stable stance or brace before lifting the weight.',
        'Lower under steady 2–3s control through full comfortable range of motion.',
        'Stop each set with clean technique rather than sacrificing form on the last rep.',
      ];
  const formStepsSource: 'program' | 'library' | 'pattern' = hasProgramSteps
    ? 'program'
    : idSteps
    ? 'library'
    : 'pattern';

  // Prefer the plain rationale on the catalog entry, falling back cleanly to plan notes when distinct.
  const overviewText =
    exerciseDef?.whyItWorks ||
    (!hasProgramSteps && exercise.notes ? exercise.notes : undefined);

  const hasTempoPacer = Boolean(exercise.tempo && /^[\dXx]{4}$/.test(exercise.tempo));
  const customTempoText = !hasTempoPacer && exercise.tempo ? exercise.tempo : null;
  const tempoBreakdown = formatTempoCode(exercise.tempo);
  const restLabel = formatRestDuration(exercise.restSeconds);

  // Today's target summary in the athlete's display unit
  const isBwZero =
    exercise.equipment === 'bodyweight' &&
    (!exercise.isWeightedCalisthenic || (firstWorking?.targetWeightKg ?? 0) === 0);
  const repStr = timed
    ? `${firstWorking?.targetDurationSeconds ?? exercise.durationSeconds ?? 45}s hold`
    : exercise.minReps === exercise.maxReps
    ? `${exercise.minReps} reps`
    : `${exercise.minReps}–${exercise.maxReps} reps`;
  const isTwoDb = exercise.equipment === 'dumbbell' && !usesOneDumbbell(exercise);
  const loadStr = isBwZero
    ? 'Bodyweight'
    : firstWorking && firstWorking.targetWeightKg > 0
    ? isTwoDb
      ? `${formatWeight(firstWorking.targetWeightKg)} each`
      : formatWeight(firstWorking.targetWeightKg)
    : undefined;
  const rirVal = firstWorking?.targetRir;
  const targetParts = [
    `${workingSets.length} ${workingSets.length === 1 ? 'working set' : 'working sets'}`,
    loadStr ? `${loadStr} × ${repStr}` : repStr,
    rirVal !== undefined ? `${rirVal} RIR` : undefined,
  ].filter(Boolean);
  const targetSummary = targetParts.join(' · ');

  const isAssisted = isAssistedExercise(exercise);
  const isCalisthenic =
    exercise.equipment === 'bodyweight' ||
    exercise.equipment === 'weighted_bodyweight' ||
    Boolean(exercise.isWeightedCalisthenic);
  const bwRatio = isCalisthenic ? getBodyweightLoadRatio(exercise.exerciseId, exercise.pillar) : 0;
  const countedBodyweightKg =
    !timed && isCalisthenic && bwRatio > 0 && bodyweightKg > 0
      ? Math.round(bodyweightKg * bwRatio * 10) / 10
      : 0;
  const hasAddedOrWeighted =
    Boolean(exercise.isWeightedCalisthenic) ||
    exercise.equipment === 'weighted_bodyweight' ||
    (firstWorking?.targetWeightKg ?? 0) > 0;

  let loadExplanation: string | null = null;
  if (!timed) {
    if (isAssisted) {
      loadExplanation =
        'Counterweight assistance reduces the load you lift—lower assistance weight means a harder set.';
    } else if (countedBodyweightKg > 0) {
      if (bwRatio >= 0.99) {
        loadExplanation = `Strength estimates include your ${formatWeight(bodyweightKg)} bodyweight${
          hasAddedOrWeighted ? ' plus any added weight' : ''
        }.`;
      } else {
        loadExplanation = `Strength estimates count roughly ${formatWeight(countedBodyweightKg)} of your ${formatWeight(bodyweightKg)} bodyweight as the working load.`;
      }
    }
  }

  const readinessNote =
    readinessState === 'Amber Shield'
      ? prescription?.reason || `Low recovery today: ${LOW_RECOVERY_ADVICE_SHORT}`
      : null;

  const warmupSteps = exercise.useWarmupProtocol ? calculate5StepWarmupRamp(currentWeight) : [];

  // Reverse-chronological completed workouts containing this exercise
  const bwOnDate = bodyweightOnDate(biometrics, bodyweightKg);

  const loggedSessions: ExerciseLoggedSessionEntry[] = workouts
    .filter((w) => w.completed)
    .map((w) => {
      const match = w.exercises.find(
        (e) =>
          e.exerciseId === exercise.exerciseId &&
          e.sets.some((s) => s.completed && isWorkingSet(s))
      );
      if (!match) return null;
      const doneSets = match.sets
        .filter((s) => s.completed && isWorkingSet(s))
        .map((s) => {
          const perSide =
            s.actualRepsLeft !== undefined &&
            s.actualRepsRight !== undefined &&
            (s.actualRepsLeft > 0 || s.actualRepsRight > 0);
          return {
            weightKg: setWeightKg(s),
            reps: s.actualReps ?? s.targetReps ?? 0,
            rir: s.actualRir,
            durationSeconds: s.actualDurationSeconds ?? s.targetDurationSeconds,
            perSide,
            repsLeft: s.actualRepsLeft,
            repsRight: s.actualRepsRight,
          };
        });
      const bw = bwOnDate(w.date);
      const bestE1rmKg = timed
        ? Math.max(...doneSets.map((s) => s.durationSeconds ?? 0), 0)
        : doneSets.reduce((best, s) => {
            if (s.reps <= 0 || s.durationSeconds) return best;
            const e1rm = calculateE1RM(
              s.weightKg,
              s.reps,
              s.rir ?? 2,
              match.equipment,
              match.isRdl,
              match.isWeightedCalisthenic,
              bw,
              match.exerciseId,
              match.pillar,
              match.name
            );
            return Math.max(best, e1rm);
          }, 0);
      return {
        workoutId: w.id,
        workoutName: w.name,
        date: w.date,
        completedAtMs: getWorkoutCompletedAt(w),
        bestE1rmKg,
        sets: doneSets,
        athleteNote: match.athleteNotes?.trim() || undefined,
      } as ExerciseLoggedSessionEntry;
    })
    .filter((x): x is ExerciseLoggedSessionEntry => Boolean(x))
    .sort((a, b) => b.completedAtMs - a.completedAtMs);

  // Full-history single-source insight, so the estimated max covers every session.
  const fullInsight =
    workouts.length > 0
      ? buildExerciseInsight(
          exercise,
          workouts,
          readinessState,
          bodyweightKg,
          Math.max(12, workouts.length),
          formatPreciseWeight,
          biometrics
        )
      : insight;
  const activeInsight = fullInsight ?? insight;
  const metricTitle =
    activeInsight?.metric === 'time'
      ? 'Hold duration'
      : activeInsight?.metric === 'reps'
      ? 'Best set reps'
      : activeInsight?.metric === 'added_kg'
      ? 'Added weight'
      : 'Estimated max';

  // The latest session's figure (the best of that day), as the trend card's KPI strip shows it.
  const historyByDate = activeInsight?.history ?? [];
  const latestDate = historyByDate.length > 0 ? historyByDate[historyByDate.length - 1].date : undefined;
  const latestVal = latestDate
    ? Math.max(...historyByDate.filter((h) => h.date === latestDate).map((h) => h.value ?? h.e1rmKg))
    : 0;

  // A best set is the heaviest (the least help, on assisted machines), then the most reps; a hold's
  // is the longest.
  type LoggedSet = ExerciseLoggedSessionEntry['sets'][number];
  const counts = (st: LoggedSet) => (timed ? (st.durationSeconds ?? 0) > 0 : !st.durationSeconds && st.reps > 0);
  const beats = (a: LoggedSet, b: LoggedSet) => {
    if (timed) return (a.durationSeconds ?? 0) > (b.durationSeconds ?? 0);
    const heavier = isAssisted ? b.weightKg - a.weightKg : a.weightKg - b.weightKg;
    return heavier > 0.05 || (Math.abs(heavier) <= 0.05 && a.reps > b.reps);
  };
  const bestOf = (sets: LoggedSet[]) =>
    sets.filter(counts).reduce<LoggedSet | undefined>((best, st) => (!best || beats(st, best) ? st : best), undefined);
  const setStat = (id: 'last' | 'best_set', st: LoggedSet | undefined): ExerciseHeadlineStat => {
    const label = id === 'last' ? 'Last' : 'Best set';
    if (!st) return { id, label, value: '—' };
    const load = st.weightKg > 0 ? formatPreciseWeight(st.weightKg) : undefined;
    const perDumbbell = load && isTwoDb ? 'per dumbbell' : undefined;
    const reps = `${st.reps} ${st.reps === 1 ? 'rep' : 'reps'}`;
    if (timed) return { id, label, value: `${st.durationSeconds}s`, ...(load ? { note: load } : {}) };
    if (!load) return { id, label, value: reps };
    return { id, label, value: load, note: [reps, perDumbbell].filter(Boolean).join(' · ') };
  };
  const lastSession = loggedSessions.find((session) => session.sets.some(counts));
  const hasEstimatedMax = !timed && (activeInsight?.metric ?? 'e1rm') === 'e1rm';
  const headlineStats: ExerciseHeadlineStat[] = [
    ...(hasEstimatedMax
      ? [
          {
            id: 'estimated_max' as const,
            label: 'Estimated max' as const,
            value: latestVal > 0 ? formatPreciseWeight(latestVal) : '—',
            ...(latestVal > 0 && activeInsight?.includesBodyweight ? { note: 'with bodyweight' } : {}),
          },
        ]
      : []),
    setStat('best_set', bestOf(loggedSessions.flatMap((session) => session.sets))),
    setStat('last', bestOf(lastSession?.sets ?? [])),
  ];

  return {
    title: exercise.name,
    primaryMuscle,
    secondaryMuscles,
    movementPattern,
    equipmentLabel,
    resistanceLabel,
    joints,
    overviewText,
    biomechanicalCue: exerciseDef?.biomechanicalCue,
    formSteps,
    formStepsSource,
    hasTempoPacer,
    customTempoText,
    tempoBreakdown,
    restLabel,
    targetSummary,
    loadExplanation,
    readinessNote,
    intensityProtocol: exercise.intensityProtocol,
    warmupSteps,
    loggedSessions,
    sessionCount: Math.max(loggedSessions.length, activeInsight?.history.length ?? 0),
    headlineStats,
    metricTitle,
  };
}

/**
 * Builds a consistent ExerciseSession + catalog definition for inspecting any exercise
 * from non-workout entry points (Progress, Past Workouts, Split Editor) using the exact
 * same canonical ExerciseDetailModal view.
 */
/** What an exercise's trend is measured in, in the plain words every surface uses. */
export const EXERCISE_METRIC_TITLE: Record<ExerciseInsight['metric'], string> = {
  e1rm: 'Estimated max',
  reps: 'Best set reps',
  added_kg: 'Added weight',
  time: 'Hold duration',
};

/** One session's best working set: the heaviest (the least help on assisted machines), then the most reps. */
export interface ExerciseSessionBestSet {
  date: string;
  weightKg: number;
  reps: number;
  durationSeconds?: number;
}

/**
 * The one model behind every exercise trend: the Progress card, the drill-in History tab, the coach's
 * chart and the workout card's line all read this, so the estimated max, best set and last session
 * are the same numbers everywhere. Points come from `buildExerciseInsight` over the whole history
 * (`bestSessionE1rmKg` per session, the body weight of the day), one per day.
 */
export interface ExerciseTrendModel {
  exerciseId: string;
  /** Sentence case, as on the workout card ("Barbell bench press"). */
  title: string;
  metric: ExerciseInsight['metric'];
  metricTitle: string;
  includesBodyweight?: boolean;
  isAssisted?: boolean;
  points: { date: string; value: number }[];
  bestSets: ExerciseSessionBestSet[];
  format: (value: number) => string;
}

export function buildExerciseTrendModel(params: {
  exercise: ExerciseSession;
  workouts: WorkoutSession[];
  bodyweightKg: number;
  biometrics?: BiometricLog[];
  readinessState?: ReadinessState;
  formatWeight: (kg: number) => string;
}): ExerciseTrendModel {
  const { exercise, workouts, bodyweightKg, biometrics, formatWeight } = params;
  const insight = buildExerciseInsight(
    exercise,
    workouts,
    params.readinessState ?? 'Normal',
    bodyweightKg,
    Number.MAX_SAFE_INTEGER,
    formatWeight,
    biometrics
  );
  const byDate = new Map<string, number>();
  for (const h of insight.history) {
    const v = h.value ?? h.e1rmKg;
    if (v > 0 && v > (byDate.get(h.date) ?? 0)) byDate.set(h.date, v);
  }
  const points = [...byDate.entries()].map(([date, value]) => ({ date, value })).sort((a, b) => a.date.localeCompare(b.date));

  const isAssisted = Boolean(exercise.isAssisted);
  const beats = (a: ExerciseSessionBestSet, b: ExerciseSessionBestSet) => {
    if ((a.durationSeconds ?? 0) > 0 || (b.durationSeconds ?? 0) > 0) return (a.durationSeconds ?? 0) > (b.durationSeconds ?? 0);
    const heavier = isAssisted ? b.weightKg - a.weightKg : a.weightKg - b.weightKg;
    return heavier > 0.05 || (Math.abs(heavier) <= 0.05 && a.reps > b.reps);
  };
  const bestByDate = new Map<string, ExerciseSessionBestSet>();
  for (const w of workouts) {
    if (!w.completed) continue;
    for (const ex of w.exercises) {
      if (ex.exerciseId !== exercise.exerciseId) continue;
      for (const st of ex.sets) {
        if (!isLoggedWorkingSet(st) && !(st.completed && (st.actualDurationSeconds ?? 0) > 0)) continue;
        const cand: ExerciseSessionBestSet = {
          date: w.date,
          weightKg: Math.round(setWeightKg(st) * 10) / 10,
          reps: st.actualReps ?? 0,
          ...(st.actualDurationSeconds ? { durationSeconds: st.actualDurationSeconds } : {}),
        };
        const cur = bestByDate.get(w.date);
        if (!cur || beats(cand, cur)) bestByDate.set(w.date, cand);
      }
    }
  }
  const bestSets = [...bestByDate.values()].sort((a, b) => a.date.localeCompare(b.date));

  const format =
    insight.metric === 'time'
      ? (v: number) => `${Math.round(v)}s`
      : insight.metric === 'reps'
      ? (v: number) => `${Math.round(v)} reps`
      : formatWeight;

  return {
    exerciseId: exercise.exerciseId,
    title: formatSentenceCase(exercise.name),
    metric: insight.metric,
    metricTitle: EXERCISE_METRIC_TITLE[insight.metric],
    ...(insight.includesBodyweight ? { includesBodyweight: true } : {}),
    ...(isAssisted ? { isAssisted } : {}),
    points,
    bestSets,
    format,
  };
}

export function buildInspectExerciseSession(params: {
  exerciseId: string;
  exerciseCatalog: ExerciseDefinition[];
  workouts: WorkoutSession[];
  fallbackName?: string;
}): { exercise: ExerciseSession; exerciseDef?: ExerciseDefinition } | null {
  const { exerciseId, exerciseCatalog, workouts, fallbackName } = params;
  const def = exerciseCatalog.find((e) => e.id === exerciseId);
  const latestLogged = workouts
    .filter((w) => w.completed)
    .sort((a, b) => getWorkoutCompletedAt(b) - getWorkoutCompletedAt(a))
    .flatMap((w) => w.exercises)
    .find((e) => e.exerciseId === exerciseId);

  if (!def && !latestLogged) return null;

  const exercise: ExerciseSession = {
    id: latestLogged?.id ?? `inspect-${exerciseId}`,
    exerciseId,
    name: def?.name ?? latestLogged?.name ?? fallbackName ?? exerciseId,
    pillar: def?.pillar ?? latestLogged?.pillar ?? 'Horizontal Push',
    equipment: def?.equipment ?? latestLogged?.equipment ?? 'barbell',
    minReps: def?.defaultRepRange?.[0] ?? latestLogged?.minReps ?? 8,
    maxReps: def?.defaultRepRange?.[1] ?? latestLogged?.maxReps ?? 12,
    isRdl: def?.isRdl ?? latestLogged?.isRdl,
    isWeightedCalisthenic: def?.isWeightedCalisthenic ?? latestLogged?.isWeightedCalisthenic,
    isAssisted: def?.isAssisted ?? latestLogged?.isAssisted,
    isIsolation: def?.isIsolation ?? latestLogged?.isIsolation,
    resistanceProfile: def?.resistanceProfile ?? latestLogged?.resistanceProfile,
    tempo: latestLogged?.tempo,
    restSeconds: latestLogged?.restSeconds,
    durationSeconds: latestLogged?.durationSeconds,
    repTargetType: latestLogged?.repTargetType,
    exerciseNotes: latestLogged?.exerciseNotes,
    notes: latestLogged?.notes,
    sets: [],
  };

  return { exercise, exerciseDef: def };
}


const GRAPH_KEY_TO_DISPLAY_NAME: Record<string, string> = {
  Chest: 'Chest',
  Back: 'Back',
  Quads: 'Quads',
  Hamstrings: 'Hamstrings',
  Glutes: 'Glutes',
  SideDelts: 'Side shoulders',
  RearDelts: 'Rear shoulders',
  FrontDelts: 'Front shoulders',
  Biceps: 'Biceps',
  Triceps: 'Triceps',
  Calves: 'Calves',
  Core: 'Core',
};

const PROGRAM_VOLUME_MUSCLE_ORDER = [
  'Chest',
  'Back',
  'Quads',
  'Hamstrings',
  'Glutes',
  'SideDelts',
  'RearDelts',
  'FrontDelts',
  'Biceps',
  'Triceps',
  'Calves',
  'Core',
] as const;

export function resolvePrimaryMuscleGraphKey(
  exerciseDef?: Pick<ExerciseDefinition, 'primaryMuscle'>,
  pillar?: StrengthPillar
): string | undefined {
  if (exerciseDef?.primaryMuscle && exerciseDef.primaryMuscle in MUSCLE_TO_VOLUME_KEY) {
    return MUSCLE_TO_VOLUME_KEY[exerciseDef.primaryMuscle];
  }
  switch (pillar) {
    case 'Horizontal Push':
      return 'Chest';
    case 'Vertical Push':
      return 'FrontDelts';
    case 'Horizontal Pull':
    case 'Vertical Pull':
      return 'Back';
    case 'Squat':
      return 'Quads';
    case 'Hinge':
      return 'Hamstrings';
    default:
      return undefined;
  }
}

/**
 * Single-source weekly muscle volume summary for one exercise's primary muscle,
 * used inside ExerciseDetailModal across every entry point (Workout, Program, Progress).
 */
export function buildExerciseWeeklyVolume(params: {
  exercise: Pick<ExerciseSession, 'pillar'>;
  exerciseDef?: Pick<ExerciseDefinition, 'primaryMuscle'>;
  workouts: WorkoutSession[];
  activeWorkout?: WorkoutSession;
  exerciseCatalog?: ExerciseDefinition[];
  goalPhase?: GoalPhase;
  experienceLevel?: ExperienceLevel;
  now?: Date;
}): ExerciseWeeklyMuscleVolume | undefined {
  const { exercise, exerciseDef, workouts, activeWorkout, exerciseCatalog = [], goalPhase = 'Lean Bulk', experienceLevel, now } = params;
  const graphKey = resolvePrimaryMuscleGraphKey(exerciseDef, exercise.pillar);
  if (!graphKey || !(graphKey in HYPERTROPHY_VOLUME_LANDMARKS)) return undefined;

  const breakdownMap = calculateWeeklyMuscleVolumeBreakdown(workouts, exerciseCatalog, activeWorkout, now);
  const entry = breakdownMap[graphKey] ?? { total: 0, direct: 0, fractional: 0 };
  const range = getGoalAdaptedVolumeRange(graphKey, goalPhase, experienceLevel);
  const muscleName =
    (exerciseDef?.primaryMuscle && MUSCLE_FRIENDLY_NAMES[exerciseDef.primaryMuscle]) ||
    GRAPH_KEY_TO_DISPLAY_NAME[graphKey] ||
    HYPERTROPHY_VOLUME_LANDMARKS[graphKey]?.displayName ||
    graphKey;

  return {
    muscleKey: graphKey,
    muscleName,
    total: entry.total,
    direct: entry.direct,
    fractional: entry.fractional,
    targetMin: range.minSets,
    targetMax: range.maxSets,
    goalLabel: range.goalLabel,
    frequencyCue: range.frequencyCue,
  };
}

/**
 * Single-source weekly muscle volume breakdown for the Program tab (saved workouts only,
 * matching Knowledge Graph & Progress weekly volume).
 */
export function buildProgramWeeklyMuscleVolumes(params: {
  workouts: WorkoutSession[];
  exerciseCatalog: ExerciseDefinition[];
  goalPhase?: GoalPhase;
  experienceLevel?: ExperienceLevel;
  now?: Date;
  /** The plan week (storage.ts activePlanWeekVolume): logged sets come from its workouts, against its planned sets. */
  planWeek?: PlanWeekVolume;
}): ExerciseWeeklyMuscleVolume[] {
  const { workouts, exerciseCatalog, goalPhase = 'Lean Bulk', experienceLevel, now, planWeek } = params;
  const breakdownMap = planWeek?.loggedSets ?? calculateWeeklyMuscleVolumeBreakdown(workouts, exerciseCatalog, undefined, now);
  return PROGRAM_VOLUME_MUSCLE_ORDER.map((graphKey) => {
    const entry = breakdownMap[graphKey] ?? { total: 0, direct: 0, fractional: 0 };
    const range = getGoalAdaptedVolumeRange(graphKey, goalPhase, experienceLevel);
    return {
      muscleKey: graphKey,
      muscleName: GRAPH_KEY_TO_DISPLAY_NAME[graphKey] || HYPERTROPHY_VOLUME_LANDMARKS[graphKey]?.displayName || graphKey,
      total: entry.total,
      direct: entry.direct,
      fractional: entry.fractional,
      targetMin: range.minSets,
      targetMax: range.maxSets,
      goalLabel: range.goalLabel,
      frequencyCue: range.frequencyCue,
      ...(planWeek ? { planned: planWeek.plannedSets[graphKey] ?? 0 } : {}),
    };
  });
}
