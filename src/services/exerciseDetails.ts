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
import { getGoalAdaptedVolumeRange, HYPERTROPHY_VOLUME_LANDMARKS, muscleVolumeScale, muscleVolumeZone, MuscleVolumeScale, MuscleVolumeZone } from '../engine/hypertrophyVolume';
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
/** A 4-digit tempo in words: "3110" → "Lower for 3 s, pause 1 s"; "31X0" → "Lower for 3 s, pause 1 s, lift fast".
 * The lift is named only when it is fast or slower than 1 s; a squeeze only when it is held. */
export function tempoInWords(tempo: string): string {
  const [lower, pause, lift, squeeze] = tempo.split('');
  const secs = (d: string) => (/x/i.test(d) ? 'fast' : `${d} s`);
  const parts = [
    lower !== '0' ? `lower for ${secs(lower)}` : null,
    pause !== '0' ? `pause ${secs(pause)}` : null,
    /x/i.test(lift) ? 'lift fast' : Number(lift) > 1 ? `lift for ${lift} s` : null,
    squeeze !== '0' ? `squeeze ${secs(squeeze)}` : null,
  ].filter((p): p is string => Boolean(p));
  const text = parts.join(', ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** A tempo as a figure: the 4-digit code itself ("3110", one digit per phase: lower, pause, lift, top; X = as fast
 * as you can), under a metronome icon; screen readers hear it in words ("Tempo: lower for 3 s, pause 1 s"). Like the
 * set table's RIR heading, the code is a compact figure, not prose. Tempo is a control cue only; it never feeds load
 * or progression. */
export function tempoAsFigure(tempo: string): { value: string; spoken: string } {
  return { value: tempo.toUpperCase(), spoken: `Tempo: ${tempoInWords(tempo).toLowerCase()}` };
}

/** Today's prescription: "3 sets of 8–12 reps" as the heading, then weight, effort, rest and tempo as figures
 * (the number leads, its unit follows in small type), each shown under an icon. */
export interface ExerciseTodayPlan {
  title: string;
  /** spoken: what a screen reader hears in place of the label, when the value alone is a code. */
  figures: { label: string; value: string; unit?: string; spoken?: string }[];
}

export interface FormMistake {
  mistake: string;
  fix: string;
}

const FORM_STEPS_BY_ID: Record<string, string[]> = {
  'ex-barbell-squat': [
    'Stand with feet shoulder-width apart, toes turned out a little, and brace your stomach before you go down.',
    'Sit down and back, knees following your toes, until your hips drop just below your knees.',
    'Push through the middle of your feet and stand up, chest and hips rising together.',
  ],
  'ex-leg-press': [
    'Put your feet shoulder-width apart on the platform and keep your lower back flat on the pad.',
    'Lower the platform slowly until your knees are well bent, without your hips lifting off the seat.',
    'Push through your heels and stop just before your knees lock.',
  ],
  'ex-bench-press': [
    'Pull your shoulder blades back and down into the bench and plant your feet.',
    'Lower the bar slowly to the bottom of your chest, elbows about 45° from your sides.',
    'Touch lightly, without bouncing, and press up and slightly back over your shoulders.',
  ],
  'ex-db-bench-press': [
    'Set the bench to about 30°, pull your shoulder blades back and down, and plant your feet.',
    'Lower the dumbbells to the sides of your upper chest, wrists over elbows, until you feel a stretch.',
    'Press up and slightly in, stopping just before the dumbbells touch.',
  ],
  'ex-flat-db-press': [
    'Lie flat, pull your shoulder blades back and down, and plant your feet.',
    'Lower the dumbbells to the sides of your chest over 2–3 seconds, until you feel a stretch.',
    'Press up, keeping your shoulders down on the bench.',
  ],
  'ex-lat-pulldown': [
    'Hold the bar a little wider than your shoulders and tuck your thighs under the pad.',
    'Pull your shoulders down first, then bring your elbows toward your hips until the bar reaches your upper chest.',
    'Let the bar back up slowly until your arms are straight.',
  ],
  'ex-weighted-pullup': [
    'Hang with straight arms, shoulders pulled away from your ears, and your stomach braced.',
    'Pull your elbows down and back until your chin is over the bar, without swinging your legs.',
    'Lower slowly all the way to straight arms on every rep.',
  ],
  'ex-chinup': [
    'Hang from the bar, palms facing you and hands shoulder-width apart, with your stomach braced.',
    'Pull your chest toward the bar, elbows coming down beside your ribs.',
    'Lower over 2–3 seconds until your arms are straight.',
  ],
  'ex-rdl': [
    'Stand tall with soft knees, the bar against your thighs and your back flat.',
    'Push your hips back, sliding the bar down your legs, until you feel a strong stretch in your hamstrings.',
    'Squeeze your glutes to bring your hips forward and stand tall, without leaning back.',
  ],
  'ex-deadlift': [
    'Stand with the bar over the middle of your feet, grip it, and flatten your back before you lift.',
    'Push the floor away with your legs, keeping the bar close to your shins and thighs.',
    'Stand fully upright, then push your hips back first to lower it.',
  ],
  'ex-db-rdl': [
    'Hold the dumbbells in front of your thighs with soft knees and your shoulders down.',
    'Push your hips back, keeping the weights close to your legs, until you feel a stretch in your hamstrings.',
    'Squeeze your glutes to stand back up tall.',
  ],
  'ex-db-lateral-raise': [
    'Stand with a slight lean forward, dumbbells in front of your thighs and elbows slightly bent.',
    'Raise your arms out to shoulder height, a little in front of your sides, leading with your elbows.',
    'Lower slowly, without swinging your body.',
  ],
  'ex-tricep-pushdown': [
    'Keep your upper arms against your sides and lean slightly toward the machine.',
    'Push the handle down until your arms are straight, keeping your shoulders still.',
    'Let the handle come back up until your elbows are well bent, without your elbows drifting out.',
  ],
  'ex-db-shoulder-press': [
    'Sit upright against the back pad, brace your stomach, and keep your wrists over your elbows.',
    'Lower the dumbbells until the handles are level with your chin, elbows slightly in front of you.',
    'Press straight up without shrugging your shoulders toward your ears.',
  ],
  'ex-ohp': [
    'Hold the bar just wider than your shoulders and squeeze your glutes and stomach.',
    'Move your head back slightly as the bar passes your face, then push it straight overhead.',
    'Lower slowly back to your upper chest.',
  ],
  'ex-cable-row': [
    'Sit tall with soft knees and straight arms, feeling a stretch across your upper back.',
    'Pull the handle to your belly button, squeezing your shoulder blades together without shrugging.',
    'Pause, then let your arms and shoulders reach forward slowly.',
  ],
  'ex-leg-curl': [
    'Line your knees up with the machine’s pivot and keep your hips pressed down.',
    'Curl the pad all the way in until your hamstrings are fully squeezed.',
    'Lower slowly, without letting the weights crash.',
  ],
  'ex-bicep-curl': [
    'Set the bench to about 45–60° and let your arms hang straight down.',
    'Curl the dumbbells up, keeping your elbows back and your shoulders still.',
    'Lower until your arms are straight, to stretch your biceps.',
  ],
  'ex-forearm-plank': [
    'Put your elbows under your shoulders, forearms parallel, and feet hip-width apart.',
    'Tuck your hips slightly, squeeze your glutes and brace your stomach so your lower back stays flat.',
    'Breathe steadily and keep your hips from sagging or lifting.',
  ],
  'ex-side-plank': [
    'Put your elbow under your shoulder, with your head, hips and ankles in one line.',
    'Lift your bottom hip off the floor by squeezing your side and glutes.',
    'Hold still, without twisting forward.',
  ],
  'ex-dead-hang': [
    'Hold the bar shoulder-width with straight arms and let your body hang while you keep breathing.',
    'Let your shoulders stretch, or pull them slightly down, whichever feels better.',
    'Step down gently rather than dropping when your grip tires.',
  ],
};

/**
 * The 2–3 mistakes people most often make on each movement family, each with its fix, for the
 * Form tab. Plain words only: say the body part and the move (content design skill).
 */
const FORM_MISTAKES_BY_FAMILY: Record<string, FormMistake[]> = {
  'vector-pillar-horizontal-push': [
    { mistake: 'Elbows flared out wide', fix: 'Keep them about 45° from your sides, like an arrow, not a T.' },
    { mistake: 'Shoulders rolling forward at the top', fix: 'Keep your shoulder blades pinned back on the bench for every rep.' },
    { mistake: 'Bouncing out of the bottom', fix: 'Pause for a moment at the stretch, then press.' },
  ],
  'vector-pillar-vertical-push': [
    { mistake: 'Leaning back to finish the rep', fix: 'Squeeze your glutes and keep your ribs down.' },
    { mistake: 'Pressing forward, not up', fix: 'Move your head back slightly so the weight travels straight up.' },
  ],
  'vector-pillar-horizontal-pull': [
    { mistake: 'Pulling with your arms only', fix: 'Lead with your elbows and drive them toward your hips.' },
    { mistake: 'Swinging your body to move the weight', fix: 'Keep your chest still; lighten the weight if you have to swing.' },
    { mistake: 'Cutting the stretch short', fix: 'Let your arms reach all the way forward before the next rep.' },
  ],
  'vector-pillar-vertical-pull': [
    { mistake: 'Shrugging your shoulders to your ears', fix: 'Pull your shoulders down first, then bend your elbows.' },
    { mistake: 'Leaning far back', fix: 'Stay nearly upright with your chest lifted toward the bar.' },
    { mistake: 'Half reps at the top', fix: 'Straighten your arms fully between reps.' },
  ],
  'vector-pillar-squat': [
    { mistake: 'Knees caving in', fix: 'Push your knees out in line with your toes as you stand.' },
    { mistake: 'Heels lifting', fix: 'Keep your weight over the middle of your foot.' },
    { mistake: 'Chest dropping out of the bottom', fix: 'Brace before each rep and drive your upper back up first.' },
  ],
  'vector-pillar-hinge': [
    { mistake: 'Rounding your lower back', fix: 'Stop the lowering where your back starts to round.' },
    { mistake: 'Squatting the weight down', fix: 'Push your hips back; your shins stay nearly upright.' },
    { mistake: 'Leaning back at the top', fix: 'Finish by squeezing your glutes, standing tall.' },
  ],
  'vector-iso-sidedelts': [
    { mistake: 'Shrugging the weight up', fix: 'Keep your shoulders down and lead with your elbows.' },
    { mistake: 'Swinging', fix: 'Use a weight you can lower slowly.' },
  ],
  'vector-iso-reardelts': [
    { mistake: 'Squeezing your shoulder blades together', fix: 'Keep them relaxed and move your arms out wide.' },
    { mistake: 'Pulling with your hands', fix: 'Lead with the backs of your elbows.' },
  ],
  'vector-iso-triceps': [
    { mistake: 'Elbows drifting forward', fix: 'Keep your upper arms still at your sides.' },
    { mistake: 'Stopping short of straight', fix: 'Straighten your arms fully on every rep.' },
  ],
  'vector-iso-biceps': [
    { mistake: 'Swinging your body', fix: 'Keep your elbows still and your back against the bench or wall.' },
    { mistake: 'Dropping the weight', fix: 'Take 2 seconds to lower it.' },
  ],
  'vector-iso-hamstrings': [
    { mistake: 'Hips lifting off the pad', fix: 'Press your hips down for the whole rep.' },
    { mistake: 'Rushing the lowering', fix: 'Take 2–3 seconds on the way back.' },
  ],
  'vector-iso-quads': [
    { mistake: 'Kicking the weight up', fix: 'Lift smoothly and pause at the top.' },
    { mistake: 'Short range at the bottom', fix: 'Let your knees bend all the way back before the next rep.' },
  ],
  'vector-iso-calves': [
    { mistake: 'Bouncing at the bottom', fix: 'Pause for a second at the deepest stretch.' },
    { mistake: 'Half reps', fix: 'Rise all the way onto the balls of your feet.' },
  ],
  'vector-iso-core': [
    { mistake: 'Hips sagging', fix: 'Squeeze your glutes and keep a straight line from head to heels.' },
    { mistake: 'Holding your breath', fix: 'Breathe slowly while you keep your stomach braced.' },
  ],
};

const FORM_STEPS_BY_FAMILY: Record<string, string[]> = {
  'vector-pillar-horizontal-push': [
    'Pull your shoulder blades back and down so your chest leads every rep.',
    'Lower over 2–3 seconds until you feel a stretch across your chest, elbows about 45° from your sides.',
    'Press up without your shoulders rolling forward or bouncing at the bottom.',
  ],
  'vector-pillar-vertical-push': [
    'Keep your wrists over your elbows and squeeze your glutes and stomach.',
    'Press overhead without leaning back or shrugging.',
    'Lower slowly back to chin height.',
  ],
  'vector-pillar-horizontal-pull': [
    'Start each rep with your arms straight and your shoulders reaching forward, without rounding your lower back.',
    'Pull your elbows back toward your hips rather than curling with your arms.',
    'Let the weight back slowly until you feel a stretch across your upper back.',
  ],
  'vector-pillar-vertical-pull': [
    'Start with straight arms overhead and your shoulders pulled away from your ears.',
    'Pull your elbows down to your sides, lifting your chest toward the bar or handle.',
    'Pause briefly, then let your arms go all the way back up.',
  ],
  'vector-pillar-squat': [
    'Keep your weight spread across your whole foot through every rep.',
    'Brace your stomach before you go down and let your knees follow your toes.',
    'Stand back up smoothly, keeping your chest at the same angle.',
  ],
  'vector-pillar-hinge': [
    'Brace your stomach and keep your back flat, then push your hips straight back.',
    'Go down until you feel a stretch in your hamstrings, without rounding your lower back.',
    'Squeeze your glutes to push your hips forward and stand tall.',
  ],
  'vector-iso-sidedelts': [
    'Keep your elbows slightly bent and raise the weights a little in front of your sides.',
    'Stop at shoulder height, without shrugging.',
    'Lower slowly all the way down.',
  ],
  'vector-iso-reardelts': [
    'Brace your stomach and keep your shoulders relaxed, so the backs of your shoulders do the work.',
    'Sweep your elbows out to the sides without resting at the bottom.',
    'Pause at the top and lower slowly.',
  ],
  'vector-iso-triceps': [
    'Keep your upper arms still, at your sides or overhead, without swinging.',
    'Straighten your elbows fully, then bend them well on the way back.',
  ],
  'vector-iso-biceps': [
    'Keep your upper arms at your sides without leaning back.',
    'Curl all the way up, then lower all the way to straight arms.',
  ],
  'vector-iso-hamstrings': [
    'Keep your hips pressed down so your lower back stays still.',
    'Bend your knees smoothly, then lower slowly back to almost straight.',
  ],
  'vector-iso-quads': [
    'Sit back into the seat before you start.',
    'Lower slowly all the way, rather than kicking the weight up.',
  ],
  'vector-iso-calves': [
    'Pause for 1–2 seconds at the bottom stretch on every rep, without bouncing.',
    'Rise high onto the balls of your feet and squeeze at the top.',
  ],
  'vector-iso-core': [
    'Brace your stomach before you move and keep your lower back from arching.',
    'Move or hold slowly, breathing steadily, without swinging.',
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
  /** What the week's sets do for the goal (muscleVolumeScale): too few, enough, the usual range, past it. */
  scale?: MuscleVolumeScale;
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
  /** Common mistakes for the movement, each with its fix (Form tab). */
  formMistakes: FormMistake[];
  formStepsSource: 'program' | 'library' | 'pattern';
  /** Today's prescription as four figures under the briefing: weight, reps in the tank, rest, tempo. */
  todayPlan: ExerciseTodayPlan | null;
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
        'Get set and brace your stomach before you lift.',
        'Lower over 2–3 seconds through a full, comfortable range.',
        'End the set when your form starts to slip, not after.',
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

  const hasTempoCode = Boolean(exercise.tempo && /^[\dXx]{4}$/.test(exercise.tempo));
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
    rirVal !== undefined ? `about ${rirVal} ${rirVal === 1 ? 'rep' : 'reps'} in the tank` : undefined,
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

  /** Today: the sets and reps head it; weight, effort, rest and tempo are the figures. */
  const buildTodayPlan = (): ExerciseTodayPlan => {
    const load = loadStr && !isBwZero ? formatWeight(firstWorking?.targetWeightKg ?? 0).match(/^([\d.,]+) (\S+)$/) : null;
    const rest = restLabel?.match(/^([\d.]+)\s*(.+)$/);
    const n = workingSets.length;
    const figures: ExerciseTodayPlan['figures'] = [];
    if (load) figures.push({ label: 'Weight', value: load[1], unit: isTwoDb ? `${load[2]} each` : load[2] });
    else if (isBwZero) figures.push({ label: 'Weight', value: 'Bodyweight' });
    // Shown under a gauge icon, so the unit carries the meaning: "2 in the tank".
    if (rirVal !== undefined) figures.push({ label: 'Effort', value: `${rirVal}`, unit: 'in the tank' });
    if (rest) figures.push({ label: 'Rest', value: rest[1], unit: rest[2] });
    if (hasTempoCode && exercise.tempo) figures.push({ label: 'Tempo', ...tempoAsFigure(exercise.tempo) });
    return {
      title: `${n} ${n === 1 ? 'set' : 'sets'} of ${repStr}`,
      figures,
    };
  };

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
    formMistakes: FORM_MISTAKES_BY_FAMILY[getMovementVectorId(exerciseDef ?? exercise)] ?? [],
    formStepsSource,
    todayPlan: workingSets.length > 0 ? buildTodayPlan() : null,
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
/** Sets as written: whole, or to one decimal when a helping muscle's half sets leave a half. */
export const formatMuscleSets = (n: number): string => (Number.isInteger(n) ? `${n}` : n.toFixed(1));

/** The sets a muscle's week is judged on: the plan's sets on a plan, else the sets logged in the last 7 days. */
export const weekMuscleSets = (m: ExerciseWeeklyMuscleVolume): number => m.planned ?? m.total;

/** The zone of a muscle's week (muscleVolumeZone), on the plan's sets or the logged ones. */
export function weekMuscleZone(m: ExerciseWeeklyMuscleVolume): MuscleVolumeZone {
  const scale = m.scale ?? { floor: m.targetMin, rangeMin: m.targetMin, rangeMax: m.targetMax, ceiling: m.targetMax, aim: 'grow' as const };
  return muscleVolumeZone(weekMuscleSets(m), scale);
}

/** The words for each zone of the scale, for the goal's aim (the key above the rows and each row's line). */
export function muscleZoneWords(aim: 'grow' | 'keep'): Record<MuscleVolumeZone, string> {
  return aim === 'keep'
    ? { too_few: 'Too few to keep muscle', enough: 'Enough to keep muscle', best: 'Keeps the most', beyond: 'More than most people need' }
    : { too_few: 'Too few to grow', enough: 'Enough to grow', best: 'Most growth', beyond: 'More than most people need' };
}

/** One muscle's line under its name: what the week's sets do, and how many it needs when too few. */
export function muscleZoneLine(m: ExerciseWeeklyMuscleVolume): string {
  const zone = weekMuscleZone(m);
  const aim = m.scale?.aim ?? 'grow';
  const words = muscleZoneWords(aim)[zone];
  if (zone === 'too_few') return `${words} · needs ${m.scale?.floor ?? m.targetMin}`;
  if (zone === 'beyond' && m.scale && weekMuscleSets(m) > m.scale.ceiling) return 'More than most people recover from';
  return words;
}

/**
 * Weekly hard sets, count first (the Program page's This week card, H1-19). Judged on the plan week's sets, done and
 * still to come (off a plan, the last 7 days). Line 1 leads with how many muscles are on track; line 2 names up to 3
 * that are light, or, with 4 or more, points to the muscle-by-muscle page (never "and N more"). When the week is short
 * on days (`without`), line 2 says instead what the workouts that don't fit would cost.
 */
export function weeklyMuscleSummary(
  muscles: ExerciseWeeklyMuscleVolume[],
  opts: {
    /** A week with fewer sets on purpose (lighterBlockWeek): the comfortable start or the deload. */
    lighterWeek?: 'start' | 'deload';
    /** The plan week's lifting workouts still to do (0 once the week is done). */
    workoutsLeft?: number;
    /** The workouts that don't fit this week: their names and the sets they give each muscle (plannedWeeklyMuscleSets). */
    without?: { names: string[]; sets: Record<string, number> };
  } = {}
): string[] {
  const onPlan = muscles.some((m) => m.planned !== undefined);
  const judged = onPlan ? muscles.filter((m) => (m.planned ?? 0) > 0) : muscles;
  const aim = judged.find((m) => m.scale)?.scale?.aim ?? 'grow';
  const keep = aim === 'keep';
  const target = keep ? 'muscle-keeping target' : 'growth target';
  const lower = (m: ExerciseWeeklyMuscleVolume) => m.muscleName.toLowerCase();
  // "Rear shoulders, hamstrings, and calves" (a series comma); a name is plural when it ends in s ("calves", not "chest").
  const series = (names: string[]) =>
    names.length <= 2 ? names.join(' and ') : `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]}`;
  const pluralNames = (names: string[]) => names.length > 1 || /s$/.test(names[0] ?? '');
  const capital = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
  const zones = judged.map((m) => ({ m, zone: weekMuscleZone(m) }));
  // Furthest below the floor first (sets short of it), so "led by" names the biggest gaps.
  const shortBy = (m: ExerciseWeeklyMuscleVolume) => (m.scale ? m.scale.floor - weekMuscleSets(m) : 0);
  const light = zones.filter((z) => z.zone === 'too_few').map((z) => z.m).sort((a, b) => shortBy(b) - shortBy(a));
  // Name every gap up to 3; with more, the count and the two biggest (the chevron opens the rest, never "Tap").
  const gapLine = (past: boolean) => {
    const names = light.map(lower);
    if (names.length <= 3) return `${capital(series(names))} ${pluralNames(names) ? (past ? 'were' : 'are') : past ? 'was' : 'is'} below target.`;
    return `${names.length} muscles ${past ? 'were' : 'are'} below target, led by ${names[0]} and ${names[1]}.`;
  };
  const total = judged.length;
  const on = total - light.length;
  const left = opts.workoutsLeft;
  const done = onPlan && left === 0;
  const allOf = total === 1 ? `your ${lower(judged[0])}` : `all ${total} muscles`;
  const workoutWord = (n: number) => `${n} remaining ${n === 1 ? 'workout' : 'workouts'}`;

  let lines: string[];
  if (onPlan && opts.lighterWeek === 'start') {
    lines = ['A comfortable first week: one set fewer on each exercise.', 'Sets go up in week 2, once you know your weights.'];
  } else if (onPlan && opts.lighterWeek) {
    lines = ['A lighter week: fewer hard sets on purpose.', 'Your body recovers before the next block.'];
  } else if (total === 0) {
    lines = ['No hard sets this week yet.', 'Each set you log counts towards its muscles.'];
  } else if (!onPlan) {
    const head = light.length === 0 ? `All ${total} muscles got enough hard sets to ${keep ? 'keep muscle' : 'grow'} in the last 7 days.` : `${on} of ${total} muscles got enough hard sets to ${keep ? 'keep muscle' : 'grow'} in the last 7 days.`;
    lines =
      light.length === 0
        ? [head]
        : [head, gapLine(true)];
  } else if (light.length === 0) {
    lines = done
      ? [`${total} of ${total} muscles hit their weekly hard-set target.`, `Every muscle got the hard sets it needs to ${keep ? 'keep its muscle' : 'grow'}.`]
      : left
      ? [`On track for ${allOf}.`, `Finish your ${workoutWord(left)} to hit every ${target}.`]
      : [`On track for ${allOf} this week.`];
  } else if (light.length <= 3) {
    lines = done
      ? [`${on} of ${total} muscles hit their weekly hard-set target.`, gapLine(true)]
      : [`On track for ${on} of ${total} muscles this week.`, gapLine(false)];
  } else {
    lines = done
      ? [`${on} of ${total} muscles hit their weekly hard-set target.`, gapLine(true)]
      : [`${on} of ${total} muscles ${on === 1 ? 'is' : 'are'} on track to hit ${on === 1 ? 'its' : 'their'} ${target} this week.`, gapLine(false)];
  }

  const without = opts.without;
  // A week with fewer sets on purpose isn't judged against the floor, so nothing it skips is a shortfall.
  if (!onPlan || opts.lighterWeek || !without || without.names.length === 0) return lines;
  const workouts = series(without.names);
  const setsWithout = (m: ExerciseWeeklyMuscleVolume) => Math.max(0, weekMuscleSets(m) - (without.sets[m.muscleKey] ?? 0));
  // Biggest shortfall first; up to 3 named, with more the count and the two biggest (never "and N other muscles").
  const dropping = zones
    .filter((z) => z.zone !== 'too_few' && z.m.scale)
    .filter((z) => muscleVolumeZone(setsWithout(z.m), z.m.scale!) === 'too_few')
    .map((z) => z.m)
    .sort((a, b) => b.scale!.floor - setsWithout(b) - (a.scale!.floor - setsWithout(a)))
    .map(lower);
  const enough = keep ? 'keep muscle' : 'grow';
  const costLine =
    dropping.length === 0
      ? `Even without ${workouts} this week, no muscle drops below its ${target}.`
      : dropping.length <= 3
        ? `Without ${workouts} this week, your ${series(dropping)} won't get enough hard sets to ${enough}.`
        : `Without ${workouts} this week, ${dropping.length} muscles won't get enough hard sets to ${enough}, led by ${dropping[0]} and ${dropping[1]}.`;
  return [lines[0], costLine];
}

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
      scale: muscleVolumeScale(graphKey, goalPhase, experienceLevel),
      ...(planWeek ? { planned: planWeek.plannedSets[graphKey] ?? 0 } : {}),
    };
  });
}
