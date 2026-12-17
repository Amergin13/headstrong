import { ActivityLog } from '../engine/activeDays';
import {
  CONTROLLED_VOCABULARY,
  COPE_DOMAIN_RELATIONSHIPS,
  COPE_PHYSIOLOGICAL_RELATIONSHIPS,
  CORE_CONCEPTS,
  CORE_OBJECT_DEFINITIONS,
  IA_PROGRESS_TAXONOMY,
  PRAGMATIC_VISIBILITY_MATRIX,
} from '../engine/contentStrategy';
import { getLatestBodyweightEma } from '../engine/ema';
import { calculateDailyReadiness, displayRecoveryScore, ReadinessEvaluation } from '../engine/readiness';
import { prescribeDoubleProgression } from '../engine/progression';
import { calculateSubTierQuest } from '../engine/strengthStandards';
import {
  AssistantChatMessage,
  AthleteMemoryFact,
  BiometricLog,
  ExerciseSession,
  UserProfile,
  WorkoutSession,
} from '../engine/types';
import { buildSafetyResponse, buildCoachSystemPrompt } from '../services/aiAssistantService';
import { buildAthleteGoals, makeCustomGoal } from '../services/athleteGoals';
import { buildCoachOpening, CoachOpening, CoachPlace } from '../services/coachContext';
import {
  buildContextEnvelope,
  OOUX_OBJECT_SCHEMAS,
  serializeContextEnvelopeForPrompt,
} from '../services/coachContextEnvelope';
import { COACH_TOOL_DECLARATIONS } from '../services/coachTools';
import { buildExerciseInsight } from '../services/exerciseInsight';
import { buildMovementStandards } from '../services/movementStandards';
import { buildMuscleProgress } from '../services/muscleProgress';
import { buildGoalCardSummaries, buildGoalRings, buildGoalsSummary, buildPersonalBests } from '../services/progressOverview';
import {
  buildCompositionCharts,
  buildStrengthCharts,
  buildWhoopCharts,
  ProgressFormatters,
} from '../services/progressSeries';
import {
  createTodaysActiveWorkout,
  generateSeedBiometrics,
  generateSeedWorkouts,
  SAMPLE_DEMO_PROFILE,
  SEED_EXERCISES,
} from '../services/seedData';
import { buildWeekStrip } from '../services/sessionSchedule';
import { calculateWeeklyMuscleVolume } from '../services/storage';
import { buildWorkoutFinish, buildCompletedExerciseSummaries } from '../services/workoutFinish';
import { knowledgeGraphFor, EXERCISE_SCIENCE_KNOWLEDGE_BASE } from '../engine/knowledgeGraph';
import { DAY_MS, localDateOffset, localDateString, parseLocalDate } from '../utils/date';
import { bodyFormatters, WeightUnit } from '../utils/units';
import { isWorkingSet, setWeightKg } from '../engine/sets';

const BENCH_ID = 'ex-bench-press';

/**
 * The sample athlete's two years before their current 6-week block (as if imported from another app):
 * each of the four weekly workouts once a week, every lift working up by adding reps, then weight,
 * from about 69% to 97% of where the block starts, so the History view, the Strength card's "first
 * logged" and the lifetime totals all tell one story. Loads round to the lift's own plates.
 */
function buildEarlierHistory(recent: WorkoutSession[], now: Date): WorkoutSession[] {
  const earliest = recent.map((w) => w.date).sort()[0];
  if (!earliest) return [];
  // The first workout of each kind in the block is the template for its earlier weeks.
  const templates = [...new Map(recent.map((w) => [w.name, w])).values()].slice(0, 4);
  const firstOf = new Map(templates.map((t) => [t.name, recent.find((w) => w.name === t.name)!]));
  const repsWithinStep = [7, 8, 8, 9, 9, 10, 10, 11];
  const steps = 11;
  const out: WorkoutSession[] = [];
  templates.forEach((template, k) => {
    const start = firstOf.get(template.name)!;
    const dates: string[] = [];
    for (let daysAgo = 734 - k * 2; localDateOffset(-daysAgo, now) < earliest; daysAgo -= 7) dates.push(localDateOffset(-daysAgo, now));
    dates.forEach((date, i) => {
      const step = Math.min(steps - 1, Math.floor((i / dates.length) * steps));
      const stepStart = Math.ceil((step * dates.length) / steps);
      const share = 0.686 + (step / (steps - 1)) * 0.285;
      const reps = repsWithinStep[Math.min(repsWithinStep.length - 1, i - stepStart)];
      out.push({
        ...start,
        id: `ds-earlier-${k}-${date}`,
        date,
        completedAt: `${date}T18:45:00`,
        readinessState: 'Normal',
        exercises: start.exercises.map((ex, e) => {
          const plate = ex.equipment === 'dumbbell' ? 1 : ex.equipment === 'barbell' ? 2.5 : 1.25;
          const top = Math.max(0, ...ex.sets.map((st) => setWeightKg(st)));
          const weightKg = Math.round((top * share) / plate) * plate;
          return {
            ...ex,
            id: `ds-earlier-ex-${k}-${e}-${date}`,
            sets: ex.sets.map((st, n) => ({
              ...st,
              id: `ds-earlier-${k}-${e}-${date}-${n}`,
              targetWeightKg: weightKg,
              actualWeightKg: weightKg,
              targetReps: reps,
              actualReps: n === ex.sets.length - 1 ? reps - 1 : reps,
              targetRir: 2,
              actualRir: 2,
              completed: true,
            })),
          };
        }),
      });
    });
  });
  return benchTwiceAWeekSpells(out).sort((x, y) => x.date.localeCompare(y.date));
}

/** Twice-a-week bench spells: every other quarter (3 blocks of 4 weeks) the push workout comes twice a week. */
const BENCH_SPELL_BLOCKS = 3;
/** How much faster the bench rises in a twice-a-week week than in a once-a-week week. */
const BENCH_TWICE_A_WEEK_PACE = 6;

/**
 * The bench press in the sample athlete's two earlier years, as their own history would teach it (learnedLiftPattern):
 * every other quarter they benched twice a week, and those were the months it rose fastest. The push workout gains a
 * second weekly session in those spells, and the bench climbs from the same start to the same end, faster in them.
 */
function benchTwiceAWeekSpells(history: WorkoutSession[]): WorkoutSession[] {
  const benchOf = (w: WorkoutSession) => w.exercises.find((e) => e.exerciseId === BENCH_ID);
  const push = history.filter((w) => benchOf(w)).sort((a, b) => a.date.localeCompare(b.date));
  if (push.length < 2) return history;
  const t0 = parseLocalDate(push[0].date).getTime();
  const blockOf = (date: string) => Math.floor((parseLocalDate(date).getTime() - t0) / DAY_MS / 28);
  const twice = (date: string) => Math.floor(blockOf(date) / BENCH_SPELL_BLOCKS) % 2 === 1;
  // A second push session 3 days after each one in a twice-a-week spell.
  const extra = push
    .filter((w) => twice(w.date))
    .map((w) => {
      const date = localDateOffset(3, parseLocalDate(w.date));
      return { ...w, id: `${w.id}-second`, date, completedAt: `${date}T18:45:00`, exercises: w.exercises.map((e) => ({ ...e, id: `${e.id}-second`, sets: e.sets.map((st) => ({ ...st, id: `${st.id}-second` })) })) };
    })
    .filter((w) => w.date < push[push.length - 1].date);
  const sessions = [...push, ...extra].sort((a, b) => a.date.localeCompare(b.date));
  // Where the bench is along its climb at each session: each week adds 1, or BENCH_TWICE_A_WEEK_PACE in a spell.
  const pace = sessions.map((w) => (twice(w.date) ? BENCH_TWICE_A_WEEK_PACE / 2 : 1));
  const climbed = pace.map((_, i) => pace.slice(0, i).reduce((a, b) => a + b, 0));
  const total = climbed[climbed.length - 1] || 1;
  const first = benchOf(push[0])!;
  const last = benchOf(push[push.length - 1])!;
  const weightOf = (e: ExerciseSession) => Math.max(0, ...e.sets.map((st) => setWeightKg(st)));
  const [fromKg, toKg] = [weightOf(first), weightOf(last)];
  // Reps climb at each weight (7 up to 10), then the weight goes up: the double progression the app prescribes.
  let atWeight = 0;
  let prevKg = -1;
  const rebuilt = new Map(
    sessions.map((w, i) => {
      const weightKg = Math.round((fromKg + ((toKg - fromKg) * climbed[i]) / total) / 2.5) * 2.5;
      atWeight = weightKg === prevKg ? atWeight + 1 : 0;
      prevKg = weightKg;
      const bench = benchOf(w)!;
      const r = Math.min(10, 7 + atWeight);
      return [
        w.id,
        {
          ...w,
          exercises: w.exercises.map((e) =>
            e !== bench
              ? e
              : {
                  ...e,
                  sets: e.sets.map((st, n) => ({ ...st, targetWeightKg: weightKg, actualWeightKg: weightKg, targetReps: r, actualReps: n === e.sets.length - 1 ? r - 1 : r })),
                }
          ),
        },
      ];
    })
  );
  return [...history.map((w) => rebuilt.get(w.id) ?? w), ...extra.map((w) => rebuilt.get(w.id)!)];
}

export function buildShowcaseFixtures(unit: WeightUnit = 'kg') {
  const now = new Date();
  const today = localDateString(now);

  const profile: UserProfile = {
    ...SAMPLE_DEMO_PROFILE,
    name: 'Sam',
    weightUnit: unit,
    streakDays: 9,
    whoopConnected: true,
    goalSettings: {
      strengthFocus: 'Horizontal Push',
      customGoals: [
        makeCustomGoal('ex-bench-press', 'Barbell Bench Press', 'weight', 100, localDateOffset(-21, now))!,
      ].filter(Boolean),
    },
  };

  const fmt: ProgressFormatters = bodyFormatters(unit);

  const baseBiometrics = generateSeedBiometrics();
  const biometrics: BiometricLog[] = baseBiometrics.map((b, i) => ({
    ...b,
    source: 'whoop',
    recoveryScore: i === baseBiometrics.length - 1 ? 84 : 62 + ((i * 7) % 29),
    strain: Number((10.4 + ((i * 3) % 6) * 0.7).toFixed(1)),
  }));

  const block: WorkoutSession[] = generateSeedWorkouts().map((w, idx) => ({
    ...w,
    whoopStrain: idx % 2 === 0 ? 12.6 : 10.9,
    avgHeartRate: 134,
    maxHeartRate: 168,
  }));
  // One athlete everywhere: two years of training before the current block, the block itself last.
  const workouts: WorkoutSession[] = [...buildEarlierHistory(block, now), ...block];

  const activeWorkout = createTodaysActiveWorkout();
  const squatExercise: ExerciseSession = {
    ...activeWorkout.exercises[0],
    orderCode: 'A1',
    tempo: '3110',
    useWarmupProtocol: true,
    sets: activeWorkout.exercises[0].sets.map((s, idx) =>
      idx === 0 || idx === 1
        ? {
            ...s,
            completed: true,
            actualWeightKg: s.targetWeightKg,
            actualReps: s.targetReps,
            actualRir: s.targetRir ?? 2,
          }
        : s
    ),
  };

  const emptyHistoryExercise: ExerciseSession = {
    ...activeWorkout.exercises[2],
    id: 'ds-empty-chart-ex',
    exerciseId: 'ex-overhead-cable-extension-demo',
    name: 'Overhead Cable Tricep Extension',
    orderCode: 'B1',
    sets: [
      { id: 'ds-e-1', setNumber: 1, targetWeightKg: 25, targetReps: 12, targetRir: 2, completed: false, setType: 'working' },
      { id: 'ds-e-2', setNumber: 2, targetWeightKg: 25, targetReps: 12, targetRir: 2, completed: false, setType: 'working' },
    ],
  };

  /**
   * Fourteen months of weigh-ins with body fat and a weekly waist, so every time range on the
   * composition card differs: a slow lean gain for Build Muscle (about half of it lean mass, the
   * waist holding within 1 cm) that runs into the athlete's own weigh-ins for the current block, so
   * the Body card, the goal and the plan read the same weight.
   */
  const compositionDays = 425;
  const blockWeights = new Map(biometrics.filter((b) => (b.bodyweightKg || 0) > 0).map((b) => [b.date, b.bodyweightKg]));
  const blockStartKg = biometrics.find((b) => (b.bodyweightKg || 0) > 0)?.bodyweightKg ?? 81.6;
  const startKg = blockStartKg - 4;
  const compositionBiometrics: BiometricLog[] = Array.from({ length: Math.floor(compositionDays / 2) + 1 }, (_, i) => {
    const daysAgo = compositionDays - 1 - i * 2;
    const date = localDateOffset(-daysAgo, now);
    const progress = 1 - daysAgo / compositionDays;
    const wobble = Math.sin(i * 0.9) * 0.3 + Math.sin(i * 0.23) * 0.2;
    // Before the block: from 4 kg lighter, rising slowly to where the block starts.
    const earlier = blockStartKg - 4 * (1 - Math.min(1, progress / 0.9)) + wobble;
    const weightKg = blockWeights.get(date) ?? earlier;
    // Body fat follows the weight: about a third of every kilo gained is fat, so little of the gain is fat and the waist holds.
    const fatKg = startKg * 0.155 + (weightKg - startKg) * 0.35;
    return {
      ...biometrics[biometrics.length - 1],
      date,
      bodyweightKg: Number(weightKg.toFixed(1)),
      bodyFatPct: Number(((fatKg / weightKg) * 100).toFixed(1)),
      waistCm: daysAgo % 8 === 0 ? Number((83.6 + 0.6 * progress + wobble * 0.15).toFixed(1)) : undefined,
    };
  });

  const benchHistory = workouts.filter((w) => w.exercises.some((e) => e.exerciseId === BENCH_ID));

  const latestBio = biometrics[biometrics.length - 1];
  const bodyweightKg = getLatestBodyweightEma(biometrics) || 81.5;

  const greenReadiness = calculateDailyReadiness(latestBio, biometrics.slice(0, -1), 'whoop');
  const amberBio: BiometricLog = {
    ...latestBio,
    recoveryScore: 49,
    hrvRmssd: Math.max(28, Math.round(latestBio.hrvRmssd * 0.72)),
    restingHr: latestBio.restingHr + 5,
    sleepHours: 5.8,
  };
  const amberReadiness: ReadinessEvaluation = {
    ...greenReadiness,
    state: 'Amber Shield',
    score: -1.1,
    readinessScore: 49,
    streakProtected: true,
    reason: 'HRV dipped below your 14-day baseline after 5.8 h sleep. Weights stay at last time’s today so you can recover.',
  };
  const lowBio: BiometricLog = {
    ...latestBio,
    recoveryScore: 26,
  };
  const lowReadiness: ReadinessEvaluation = {
    ...greenReadiness,
    state: 'Amber Shield',
    score: -1.6,
    readinessScore: 26,
    streakProtected: true,
    reason: 'Overnight recovery is in the red zone (26%). Weights and reps hold at last time\'s; lift about 5% lighter if it feels heavy.',
  };

  const prescription = prescribeDoubleProgression(
    squatExercise,
    greenReadiness.state,
    workouts,
    bodyweightKg,
    profile.goalPhase
  );
  const quest = calculateSubTierQuest(
    squatExercise.pillar,
    125,
    bodyweightKg,
    squatExercise.sets.find(isWorkingSet)?.targetWeightKg ?? 92.5,
    8,
    squatExercise.equipment
  );

  const squatInsight = buildExerciseInsight(
    squatExercise,
    workouts,
    greenReadiness.state,
    bodyweightKg,
    12,
    (kg) => fmt.weightPrecise?.(kg) ?? fmt.weight(kg),
    biometrics
  );
  const emptyInsight = buildExerciseInsight(
    emptyHistoryExercise,
    [],
    greenReadiness.state,
    bodyweightKg,
    12,
    (kg) => fmt.weightPrecise?.(kg) ?? fmt.weight(kg),
    biometrics
  );

  const activitiesRecent: ActivityLog[] = [
    {
      id: 'ds-act-1',
      date: localDateOffset(-2, now),
      startedAt: `${localDateOffset(-2, now)}T07:30:00`,
      type: 'run',
      minutes: 34,
      distanceKm: 6.2,
      avgHeartRate: 146,
      source: 'strava',
      externalId: '987654321',
    },
    {
      id: 'ds-act-2',
      date: localDateOffset(-5, now),
      startedAt: `${localDateOffset(-5, now)}T12:15:00`,
      type: 'walk',
      minutes: 28,
      source: 'manual',
    },
  ];

  const weekStripDays = buildWeekStrip({
    workouts,
    nextSession: activeWorkout,
    programType: profile.programType,
    exerciseCatalog: SEED_EXERCISES,
    now: now.getTime(),
  });

  const finishedSample: WorkoutSession = {
    ...workouts[workouts.length - 1],
    date: today,
    completed: true,
    completedAt: now.toISOString(),
    durationMinutes: 46,
    whoopStrain: 13.4,
    avgHeartRate: 138,
    maxHeartRate: 171,
  };
  const finishReport = buildWorkoutFinish({
    profile,
    workouts: workouts.slice(0, -1),
    finished: finishedSample,
    activities: activitiesRecent,
    biometrics,
    exerciseCatalog: SEED_EXERCISES,
    bodyweightKg,
    formatWeight: (kg) => fmt.weightPrecise?.(kg) ?? fmt.weight(kg),
    now: now.getTime(),
  });
  const completedSummaries = buildCompletedExerciseSummaries({
    finished: finishedSample,
    workouts: workouts.slice(0, -1),
    bodyweightKg,
    biometrics,
    formatWeight: (kg) => fmt.weightPrecise?.(kg) ?? fmt.weight(kg),
  });

  const movementReport = buildMovementStandards({
    workouts,
    biometrics,
    bodyweightKg,
    gender: profile.gender,
    age: profile.age,
  });

  const weeklyVolume = calculateWeeklyMuscleVolume(workouts, SEED_EXERCISES, activeWorkout, now);
  const kgGraph = knowledgeGraphFor(undefined, workouts, biometrics, SEED_EXERCISES, profile, weeklyVolume);
  const muscleProgressList = buildMuscleProgress({
    workouts,
    biometrics,
    exerciseCatalog: SEED_EXERCISES,
    knowledgeGraph: kgGraph,
    bodyweightKg,
    formatLength: fmt.length,
    now: now.getTime(),
    weeks: 8,
  });

  const goals = buildAthleteGoals({
    profile,
    workouts,
    biometrics,
    activities: activitiesRecent,
    bodyweightKg,
    now: now.getTime(),
  });
  const goalRings = buildGoalRings(goals, (kg) => fmt.weightPrecise?.(kg) ?? fmt.weight(kg));
  const goalsSummary = buildGoalsSummary(goals, (kg) => fmt.weightPrecise?.(kg) ?? fmt.weight(kg));
  const goalCardSummaries = buildGoalCardSummaries(goals, goalRings, (kg) => fmt.weightPrecise?.(kg) ?? fmt.weight(kg));
  const personalBests = buildPersonalBests(workouts, bodyweightKg, biometrics);

  const strengthCharts = buildStrengthCharts({
    workouts,
    profile,
    bodyweightKg,
    biometrics,
    fmt,
  });
  const compCharts = buildCompositionCharts({ biometrics, profile, fmt, now });
  const whoopCharts = buildWhoopCharts({ biometrics, workouts });

  const doubleProgPrinciple =
    EXERCISE_SCIENCE_KNOWLEDGE_BASE.find((sp) => sp.id === 'sp-double-progression') ??
    EXERCISE_SCIENCE_KNOWLEDGE_BASE[0];

  const greenRecoveryPct = displayRecoveryScore(greenReadiness, latestBio) ?? 84;
  const coachRichMessages: AssistantChatMessage[] = [
    {
      id: 'ds-coach-welcome',
      sender: 'assistant',
      text: `You are up for **${activeWorkout.name}**. Recovery sits at ${greenRecoveryPct}% — full loads hold cleanly.`,
      timestamp: '09:40',
    },
    {
      id: 'ds-coach-u1',
      sender: 'user',
      text: 'Swap squats for leg press today and note my right knee prefers moderate depth.',
      timestamp: '09:41',
    },
    {
      id: 'ds-coach-a1',
      sender: 'assistant',
      text: 'Swapped Barbell back squat for **Leg press** in today’s session and saved your right-knee depth preference.',
      timestamp: '09:41',
      memorySaved: {
        id: 'ds-mem-knee',
        category: 'preference',
        value: 'Right knee prefers moderate flexion depth on heavy quad patterns',
        createdAt: today,
        source: 'coach',
      },
      actionApplied: {
        type: 'SWAP_EXERCISE',
        summary: 'Swapped Barbell back squat to Leg press',
        toolName: 'swap_exercise',
        mutationStatus: 'success',
      },
      stateDiff: {
        object_type: 'Exercise',
        object_id: squatExercise.id,
        label: 'Exercise swapped',
        previous_state: { display: 'Barbell back squat' },
        new_state: { display: 'Leg press' },
      },
      navigateTarget: 'train',
      navigateLabel: 'View workout',
      undoSnapshot: {
        label: 'Swap Barbell back squat -> Leg press',
        previousWorkout: activeWorkout,
      },
      scientificPrinciplesCited: [doubleProgPrinciple],
    },
    {
      id: 'ds-coach-u2',
      sender: 'user',
      text: 'Actually start my program over from Week 1 Day 1.',
      timestamp: '09:42',
    },
    {
      id: 'ds-coach-a2',
      sender: 'assistant',
      text: 'Confirm before resetting your active program block position.',
      timestamp: '09:42',
      stateDiff: {
        object_type: 'Program',
        object_id: 'muscle_building_6wk',
        label: 'Program position',
        previous_state: { display: 'Workout 9 of 24' },
        new_state: { display: 'Workout 1 of 24' },
      },
      pendingConfirmation: {
        tool_name: 'reset_program',
        args: {},
        title: 'Reset program to Day 1',
        summary: 'Start Muscle Building Program over at Workout 1.',
        warning: 'Completed workouts stay in History and Progress, while the active block starts at Day 1.',
        confirm_label: 'Reset to Day 1',
        cancel_label: 'Keep progress',
        status: 'pending',
      },
      suggestedActions: [
        { label: 'Why leg press load?', prompt: 'Why did leg press start at this weight?' },
        { label: 'Check knee recovery', prompt: 'How is recovery today?' },
        { label: 'Short on time', prompt: 'I only have 30 minutes today' },
      ],
    },
  ];

  const coachStreamingMessages: AssistantChatMessage[] = [
    {
      id: 'ds-stream-welcome',
      sender: 'assistant',
      text: 'Ready when you are. Ask about today’s loads, swaps, or recovery.',
      timestamp: '09:40',
    },
    {
      id: 'ds-stream-u1',
      sender: 'user',
      text: 'Lower set count on pressing today — short on time.',
      timestamp: '09:43',
    },
  ];

  // Live Knowledge Graph, OOUX ContextEnvelope & Coach Opening Matrix fixtures
  const aiMemories: AthleteMemoryFact[] = [
    {
      id: 'ds-mem-knee',
      category: 'preference',
      value: 'Right knee prefers moderate flexion depth; avoid barbell back squat when fatigued',
      createdAt: today,
      source: 'coach',
      relatedExerciseIds: ['ex-barbell-squat'],
    },
    {
      id: 'ds-mem-shoulder',
      category: 'injury',
      value: 'Right shoulder impingement sensitivity on steep overhead angles',
      createdAt: today,
      source: 'coach',
    },
    {
      id: 'ds-mem-schedule',
      category: 'schedule',
      value: 'Trains 4 days per week with 45 minute weekday cap',
      createdAt: today,
      source: 'coach',
    },
  ];
  const aiProfile: UserProfile = {
    ...profile,
    athleteMemories: aiMemories,
  };
  const activeSessionMidSet: WorkoutSession = {
    ...activeWorkout,
    exercises: [squatExercise, ...activeWorkout.exercises.slice(1)],
  };
  const aiEnvelope = buildContextEnvelope({
    profile: aiProfile,
    activeWorkout: activeSessionMidSet,
    workouts,
    biometrics,
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: bodyweightKg,
    readinessState: greenReadiness.state,
    weeklyVolume,
    activities: activitiesRecent,
    place: { tab: 'train' },
    routeName: 'train',
    knowledgeGraph: kgGraph,
  });
  const serializedEnvelope = serializeContextEnvelopeForPrompt(aiEnvelope);
  const coachSystemPromptSample = buildCoachSystemPrompt({
    userMessage: 'Should I swap squats today?',
    profile: aiProfile,
    activeWorkout: activeSessionMidSet,
    workouts,
    biometrics,
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: bodyweightKg,
    readinessState: greenReadiness.state,
    weeklyVolume,
    activities: activitiesRecent,
    place: { tab: 'train' },
  });

  const openingConfigs: Array<{ routeLabel: string; place: CoachPlace; session?: WorkoutSession }> = [
    {
      routeLabel: '/train · Mid-Workout',
      place: { tab: 'train' },
      session: activeSessionMidSet,
    },
    {
      routeLabel: '/program · Block Program',
      place: { tab: 'program' },
      session: activeWorkout,
    },
    {
      routeLabel: '/progress/standards · Strength Levels',
      place: { tab: 'analytics', detail: 'standards' },
      session: activeWorkout,
    },
    {
      routeLabel: '/progress/whoop · Recovery & Sleep',
      place: { tab: 'analytics', detail: 'whoop' },
      session: activeWorkout,
    },
    {
      routeLabel: `/progress/goals/${goals[0]?.id ?? 'weekly'} · Goal Focus`,
      place: { tab: 'analytics', goalId: goals[0]?.id },
      session: activeWorkout,
    },
  ];
  const openingContexts: Array<{ routeLabel: string; place: CoachPlace; session?: WorkoutSession; opening: CoachOpening }> =
    openingConfigs.map((entry) => ({
      ...entry,
      opening: buildCoachOpening({
        place: entry.place,
        profile: aiProfile,
        activeWorkout: entry.session ?? activeWorkout,
        workouts,
        activities: activitiesRecent,
        biometrics,
        exerciseCatalog: SEED_EXERCISES,
        readinessState: greenReadiness.state,
        bodyweightEmaKg: bodyweightKg,
        now: now.getTime(),
      }),
    }));

  const safetyResponses = {
    urgent: buildSafetyResponse('I feel chest pain and dizziness during warmups', activeSessionMidSet) || '',
    jointPain: buildSafetyResponse('I have sharp knee pain when squatting down', activeSessionMidSet) || '',
  };

  const onboardingNewProfile: UserProfile = {
    ...profile,
    name: 'Athlete',
    onboardingCompleted: false,
    programType: 'starter_6wk',
    goalPhase: 'Lean Bulk',
    activeLocation: 'gym',
    homeEquipment: [],
  };

  const onboardingReturningProfile: UserProfile = {
    ...profile,
    onboardingCompleted: true,
    activeLocation: 'home',
    homeEquipment: ['dumbbells', 'pullup_bar', 'bench'],
  };

  return {
    benchHistory,
    compositionBiometrics,
    /** The sample athlete's knowledge graph: what related cards read by default (e.g. the Goal's expectation). */
    knowledgeGraph: kgGraph,
    today,
    profile,
    onboardingNewProfile,
    onboardingReturningProfile,
    fmt,
    biometrics,
    latestBio,
    amberBio,
    lowBio,
    bodyweightKg,
    workouts,
    activeWorkout,
    squatExercise,
    emptyHistoryExercise,
    squatInsight,
    emptyInsight,
    prescription,
    quest,
    greenReadiness,
    amberReadiness,
    lowReadiness,
    activitiesRecent,
    weekStripDays,
    finishReport,
    completedSummaries,
    movementReport,
    weeklyVolume,
    kgGraph,
    muscleProgressSample: muscleProgressList[0],
    goals,
    goalRings,
    goalsSummary,
    goalCardSummaries,
    personalBests,
    strengthCharts,
    compCharts,
    whoopCharts,
    coachRichMessages,
    coachStreamingMessages,
    exerciseCatalog: SEED_EXERCISES,
    aiEnvelope,
    serializedEnvelope,
    coachSystemPromptSample,
    openingContexts,
    safetyResponses,
    oouxSchemas: OOUX_OBJECT_SCHEMAS,
    toolDeclarations: COACH_TOOL_DECLARATIONS,
    copeDomainRelationships: COPE_DOMAIN_RELATIONSHIPS,
    copePhysiologicalRelationships: COPE_PHYSIOLOGICAL_RELATIONSHIPS,
    controlledVocabulary: CONTROLLED_VOCABULARY,
    coreConcepts: CORE_CONCEPTS,
    coreObjectDefinitions: CORE_OBJECT_DEFINITIONS,
    iaProgressTaxonomy: IA_PROGRESS_TAXONOMY,
    pragmaticVisibilityMatrix: PRAGMATIC_VISIBILITY_MATRIX,
  };
}
