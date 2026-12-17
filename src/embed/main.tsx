import './isolate';
import React, { useEffect, useRef, useState } from 'react';
import ReactDOM from 'react-dom/client';
import '../index.css';
import { CompositionCard } from '../components/analytics/CompositionCard';
import { StrengthOverviewCard } from '../components/analytics/ProgressOverviewCards';
import { AICoachChatModal } from '../components/assistant/AICoachChatModal';
import { ExerciseCard } from '../components/train/ExerciseCard';
import { ExerciseDetailModal } from '../components/train/ExerciseDetailModal';
import { buildShowcaseFixtures } from '../designSystem/showcaseFixtures';
import { MUSCLE_FRIENDLY_NAMES } from '../engine/recovery';
import { isWorkingSet } from '../engine/sets';
import { ExerciseSession, ReadinessState } from '../engine/types';
import { buildExerciseInsight, getPreviousWorkingSets, workoutsForExerciseCard } from '../services/exerciseInsight';
import { COACH_OFFERS } from '../services/coachPersonalization';
import { buildStrengthSummary, trophyCase } from '../services/progressOverview';
import { localDateOffset } from '../utils/date';
import { UnitsProvider } from '../utils/unitsContext';
import { ObjectRowList, WorkoutRow } from '../components/common/ObjectRow';
import { planWeekPlannedDays, planWeekWithout, WEEK_CHANGE_ILLUSTRATION } from '../components/program/ProgramPlanView';
import { ProgramAdaptationCarousel, type CarouselLead } from '../components/program/ProgramAdaptationCarousel';
import { WeeklyVolumeCard } from '../components/program/WeeklyVolumeCard';
import { activePlanWeekVolume } from '../services/storage';
import { formatSentenceCase } from '../utils/typography';
import { buildPlanOverview, buildPlanWeeks, generatePlanWorkout } from '../engine/muscleBuildingProgram';
import { getPlanById } from '../engine/trainingPlans';
import { UserProfile, WeekdayShort, WorkoutSession } from '../engine/types';
import { plannedWorkoutMinutes } from '../engine/sessionLength';
import { planWorkoutFacts } from '../services/workoutBriefing';
import { addDaysThisWeek, forecastPlanWeek, missedDaysLabel, weekChangesFor, workoutRowDayLabel } from '../services/sessionSchedule';
import { localDateString, parseLocalDate, weekStart, workoutDay } from '../utils/date';

/**
 * Marketing embeds: embed.html?card=<name> shows one real app card for the website to frame, so
 * the site can't drift from the app. Compose existing components only; never restyle or rewrite
 * a card here. Data is the design system's sample athlete.
 */

const fixtures = buildShowcaseFixtures('kg');
const nothing = () => undefined;
const formatEmbedWeight = (kg: number) => fixtures.fmt.weightPrecise?.(kg) ?? fixtures.fmt.weight(kg);

/** Today's exercise with nothing ticked yet, one step up from last time so finishing it moves the trend. */
function freshExercise(): ExerciseSession {
  const planned = fixtures.squatExercise;
  const last = getPreviousWorkingSets(planned.exerciseId, fixtures.workouts)[0];
  return {
    ...planned,
    sets: planned.sets.map((s) => ({
      ...s,
      completed: false,
      completedAt: undefined,
      actualWeightKg: undefined,
      actualReps: undefined,
      actualRir: undefined,
      ...(last && isWorkingSet(s) ? { targetWeightKg: last.weightKg + 2.5, targetReps: last.reps } : {}),
    })),
  };
}

/** Every control but `live` keeps its look but takes no clicks, typing or focus (embed.html
 * handles clicks; this handles typing and focus). */
function useOnlyResponds(ref: React.RefObject<HTMLElement>, live: string) {
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const lock = () =>
      root
        .querySelectorAll(`button:not(${live}), input, textarea, select, a`)
        .forEach((el) => el.setAttribute('inert', ''));
    lock();
    const observer = new MutationObserver(lock);
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [ref, live]);
}

/** The Workout tab's exercise card where the only thing a visitor can do is tick sets. */
const Workout: React.FC = () => {
  const [exercise, setExercise] = useState(freshExercise);
  const ref = useRef<HTMLDivElement>(null);
  const def = fixtures.exerciseCatalog.find((d) => d.id === exercise.exerciseId);
  const muscleLabel = def ? MUSCLE_FRIENDLY_NAMES[def.primaryMuscle] : undefined;
  const history = workoutsForExerciseCard(fixtures.workouts, fixtures.activeWorkout, exercise);
  useOnlyResponds(ref, '[data-set-done]');

  return (
    <div ref={ref} className="embed-live-only">
      <ExerciseCard
        exerciseIndex={1}
        totalExercises={fixtures.activeWorkout.exercises.length}
        exercise={exercise}
        exerciseDef={def}
        exerciseCatalog={fixtures.exerciseCatalog}
        workouts={history}
        prescription={fixtures.prescription}
        quest={fixtures.quest}
        readinessState={'Normal' as ReadinessState}
        bodyweightKg={fixtures.bodyweightKg}
        muscleLabel={muscleLabel}
        previousSets={getPreviousWorkingSets(exercise.exerciseId, fixtures.workouts)}
        insight={buildExerciseInsight(
          exercise,
          history,
          'Normal' as ReadinessState,
          fixtures.bodyweightKg,
          12,
          formatEmbedWeight,
          fixtures.biometrics,
          muscleLabel,
          fixtures.profile.goalPhase
        )}
        showRir={false}
        writeProgressLine
        onUpdateSet={(setId, updated) =>
          setExercise((prev) => ({ ...prev, sets: prev.sets.map((s) => (s.id === setId ? { ...s, ...updated } : s)) }))
        }
        // SetRow has already ticked the set through onUpdateSet; the rest timer belongs to the app.
        onCompleteSet={nothing}
      />
    </div>
  );
};

const Strength: React.FC = () => {
  const report = fixtures.movementReport;
  const insight = buildStrengthSummary({
    levels: report.levels,
    personalBests: fixtures.personalBests,
    balanceNote: report.imbalances[0]?.message,
    formatWeight: formatEmbedWeight,
    expectation: fixtures.knowledgeGraph.goalExpectation,
  }).fallback;
  const ref = useRef<HTMLDivElement>(null);
  useOnlyResponds(ref, '[data-flip]');
  return (
    // The only thing a visitor can do here is turn a personal best over to its estimated max.
    <div ref={ref} className="embed-live-only">
      <StrengthOverviewCard
        onOpen={nothing}
        calibrating={false}
        hasBodyweight
        report={report}
        trophies={trophyCase(fixtures.personalBests)}
        insight={insight}
      />
    </div>
  );
};

/** The exercise's History view with two years of bench press behind it. */
const History: React.FC = () => {
  // Today's first exercise, the bench press, without its place in today's workout.
  const [exercise] = useState(() => ({ ...freshExercise(), orderCode: undefined }));
  const def = fixtures.exerciseCatalog.find((d) => d.id === exercise.exerciseId);
  return (
    <div className="embed-history">
      <ExerciseDetailModal
        initialTab="history"
        exercise={exercise}
        exerciseDef={def}
        exerciseCatalog={fixtures.exerciseCatalog}
        workouts={fixtures.benchHistory}
        bodyweightKg={fixtures.bodyweightKg}
        muscleLabel={def ? MUSCLE_FRIENDLY_NAMES[def.primaryMuscle] : undefined}
        goalPhase={fixtures.profile.goalPhase}
        readinessState={'Normal' as ReadinessState}
        onClose={nothing}
      />
    </div>
  );
};

/**
 * A week that changed, on the Program page: the sample athlete trains Monday, Wednesday, Saturday and Sunday on the
 * four-day plan, did every workout for 4 weeks, trained this Monday, missed Wednesday and can't make today (Thursday).
 * This week's rows, Weekly hard sets and the suggestion are Program's own (planWeekPlannedDays, planWeekWithout,
 * forecastPlanWeek); Accept adds the day, as on Program.
 */
const WEEK_DAYS: WeekdayShort[] = ['Mon', 'Wed', 'Sat', 'Sun'];
const WEEK_PLAN = getPlanById('starter_4day', fixtures.profile.goalPhase);
const monday = weekStart(localDateString());
const dayOfWeek = (offset: number) => {
  const d = parseLocalDate(monday);
  d.setDate(d.getDate() + offset);
  return localDateString(d);
};
const WEEK_TODAY = dayOfWeek(3);
const weekWorkouts: WorkoutSession[] = (() => {
  const done = (n: number, date: string): WorkoutSession => {
    const w = generatePlanWorkout(WEEK_PLAN, n);
    return {
      ...w,
      date,
      completed: true,
      durationMinutes: plannedWorkoutMinutes(WEEK_PLAN.templates.find((t) => t.workoutNumber === n)!.exercises),
      completedAt: new Date(`${date}T18:30:00`).toISOString(),
      exercises: w.exercises.map((e) => ({ ...e, sets: e.sets.map((st) => ({ ...st, completed: true, actualReps: st.targetReps })) })),
    };
  };
  const list: WorkoutSession[] = [];
  let n = 1;
  for (let week = 4; week >= 1; week--) for (const offset of [0, 2, 5, 6]) list.push(done(n++, dayOfWeek(offset - 7 * week)));
  list.push(done(n, dayOfWeek(0)));
  return list;
})();
const weekProfile: UserProfile = {
  ...fixtures.profile,
  programType: 'starter_4day',
  habitAnchor: { ...fixtures.profile.habitAnchor, preferredDays: WEEK_DAYS },
  weekDayChanges: { weekStart: monday, removed: ['Thu'] },
} as UserProfile;

const WEEK_OVERVIEW = buildPlanOverview(weekWorkouts, WEEK_PLAN, [], undefined, undefined);
const WEEK = buildPlanWeeks(WEEK_PLAN, WEEK_OVERVIEW).find((w) => w.week === WEEK_OVERVIEW.activeWeek)!;

const Week: React.FC = () => {
  const [profile, setProfile] = useState(weekProfile);
  const ref = useRef<HTMLDivElement>(null);
  useOnlyResponds(ref, '[aria-label^="Accept"]');
  const week = WEEK;
  const changes = weekChangesFor(profile.weekDayChanges, WEEK_TODAY);
  const forecast = forecastPlanWeek({ week, plan: WEEK_PLAN, profile, exerciseCatalog: fixtures.exerciseCatalog, todayStr: WEEK_TODAY });
  // The suggestion the page opened with stays until accepted; Accept adds its days, as on Program.
  const [option] = useState(() => forecastPlanWeek({ week, plan: WEEK_PLAN, profile: weekProfile, exerciseCatalog: fixtures.exerciseCatalog, todayStr: WEEK_TODAY })?.options.find((o) => o.kind === 'add_day'));
  const applied = Boolean(changes?.added?.length);
  const planned = planWeekPlannedDays({ week, workouts: weekWorkouts, trainingDays: WEEK_DAYS, todayStr: WEEK_TODAY, weekChanges: changes });
  const missedNote = missedDaysLabel({ workouts: weekWorkouts, trainingDays: WEEK_DAYS, todayStr: WEEK_TODAY, weekDayChanges: changes });
  const left = week.workouts.filter((w) => !w.isActive && w.status !== 'done').length;
  const leads: CarouselLead[] =
    option?.days && !applied
      ? [
          {
            id: `week-${option.kind}`,
            title: option.headline,
            headline: option.headline,
            reason: option.reason,
            illustration: WEEK_CHANGE_ILLUSTRATION,
            onAccept: () =>
              setProfile((p) => ({
                ...p,
                weekDayChanges: addDaysThisWeek(changes, option.days as WeekdayShort[], WEEK_TODAY),
              })),
          },
        ]
      : [];
  return (
    <div ref={ref} className="embed-live-only flex flex-col">
      <section aria-labelledby="embed-week-title" className="wk-card flex flex-col gap-3 text-left">
        <div className="wk-card-header">
          <div className="min-w-0">
            <span className="wk-label block">This week</span>
            <h2 id="embed-week-title" className="wk-title mt-1">
              Week {week.week}
            </h2>
          </div>
        </div>
        <ObjectRowList ariaLabel="This week's workouts">
          {week.workouts
            .filter((w) => !w.isActive)
            .map((w) => {
              const done = w.status === 'done';
              const day = done && w.session ? workoutRowDayLabel(workoutDay(w.session), WEEK_TODAY) : planned.has(w.workoutNumber) ? workoutRowDayLabel(planned.get(w.workoutNumber), WEEK_TODAY) : undefined;
              return (
                <WorkoutRow
                  key={w.workoutNumber}
                  name={formatSentenceCase(w.label)}
                  status={done ? 'done' : w.status === 'next' ? 'next' : 'upcoming'}
                  note={w.status === 'next' ? missedNote : undefined}
                  day={day}
                  {...planWorkoutFacts(w, WEEK_PLAN)}
                />
              );
            })}
        </ObjectRowList>
        <WeeklyVolumeCard
          workouts={weekWorkouts}
          exerciseCatalog={fixtures.exerciseCatalog}
          goalPhase={profile.goalPhase}
          experienceLevel={profile.experienceLevel}
          planWeek={activePlanWeekVolume(profile, weekWorkouts, fixtures.exerciseCatalog)}
          without={planWeekWithout(forecast, week, WEEK_PLAN, fixtures.exerciseCatalog)}
          workoutsLeft={left}
        />
      </section>
      {leads.length > 0 && <ProgramAdaptationCarousel leads={leads} interventions={[]} onAccept={nothing} onDismiss={nothing} className="mt-4" />}
    </div>
  );
};

/** A common request, played once the coach is on screen: short on time, then taking up the offer. */
const COACH_REQUEST = 'I only have 30 minutes today';
const COACH_FOLLOW_UP = 'Yes, trim it';
/** The coach's offer to trim; once the first reply shows it, the visitor's "yes" follows. */
const COACH_OFFER = COACH_OFFERS.trim_sets;
const GREETING_PAUSE_MS = 1200;
const READING_PAUSE_MS = 3500;

/**
 * A demonstration of the coach, not a chat: the visitor watches one real exchange about the sample
 * athlete, answered by the app's own answers and commands (no model call: isolate.ts blocks the API).
 */
const Coach: React.FC = () => {
  const [profile, setProfile] = useState(fixtures.profile);
  const [activeWorkout, setActiveWorkout] = useState(fixtures.activeWorkout);
  const [request, setRequest] = useState<string>();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Watch only: nothing in the card takes typing, clicks or focus.
    el.setAttribute('inert', '');
    const timers: number[] = [];
    let replies: MutationObserver | undefined;
    // Ask only when a visitor can see the card, so page loads alone never run the coach.
    const onScreen = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        onScreen.disconnect();
        replies = new MutationObserver(() => {
          if (!el.textContent?.includes(COACH_OFFER)) return;
          replies?.disconnect();
          timers.push(window.setTimeout(() => setRequest(COACH_FOLLOW_UP), READING_PAUSE_MS));
        });
        replies.observe(el, { childList: true, subtree: true, characterData: true });
        timers.push(window.setTimeout(() => setRequest(COACH_REQUEST), GREETING_PAUSE_MS));
      },
      { threshold: 0.6 }
    );
    onScreen.observe(el);
    return () => {
      onScreen.disconnect();
      replies?.disconnect();
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, []);

  return (
    <div ref={ref}>
      <AICoachChatModal
        embedded
        embeddedHeight={COACH_HEIGHT}
        initialPrompt={request}
        profile={profile}
        activeWorkout={activeWorkout}
        // Nothing from the last few days, so the coach opens on today's workout, not a recovery check.
        workouts={fixtures.workouts.filter((w) => w.date <= localDateOffset(-4))}
        biometrics={fixtures.biometrics}
        exerciseCatalog={fixtures.exerciseCatalog}
        bodyweightEmaKg={fixtures.bodyweightKg}
        readinessState={'Primed' as ReadinessState}
        weeklyVolume={fixtures.weeklyVolume}
        activities={fixtures.activitiesRecent}
        place={{ tab: 'train' }}
        onClose={nothing}
        onApplyAction={(nextProfile, nextWorkout) => {
          if (nextProfile) setProfile((prev) => ({ ...prev, ...nextProfile }));
          if (nextWorkout) setActiveWorkout(nextWorkout);
        }}
      />
    </div>
  );
};

const COACH_HEIGHT = 640;

const CARDS: Record<string, () => React.ReactNode> = {
  workout: () => <Workout />,
  strength: () => <Strength />,
  body: () => (
    <CompositionCard
      biometrics={fixtures.compositionBiometrics}
      goalPhase={fixtures.profile.goalPhase}
      workouts={fixtures.workouts}
      expectation={fixtures.knowledgeGraph.goalExpectation}
    />
  ),
  history: () => <History />,
  // The name the website used before the history view replaced the import card.
  import: () => <History />,
  coach: () => <Coach />,
  week: () => <Week />,
};

const cardName = new URLSearchParams(window.location.search).get('card') ?? '';
const card = CARDS[cardName];
const root = document.getElementById('root')!;

// Tell the website how tall the card is, so the frame fits it as it changes (and when it asks).
// (The history view overlays the page, measures 0 here, and keeps the height the website gave it.)
const reportHeight = () =>
  window.parent.postMessage(
    { type: 'treise-embed-height', card: cardName, height: Math.ceil(root.getBoundingClientRect().height) },
    '*'
  );
new ResizeObserver(reportHeight).observe(root);
window.addEventListener('message', (event) => {
  if (event.data?.type === 'treise-embed-measure') reportHeight();
});

ReactDOM.createRoot(root).render(
  <React.StrictMode>
    <UnitsProvider unit="kg">
      {card ? (
        // flow-root keeps the card's margins inside the measured height.
        <main className="wk flow-root">{card()}</main>
      ) : (
        <p className="wk-body p-4">Unknown card. Use one of: {Object.keys(CARDS).join(', ')}.</p>
      )}
    </UnitsProvider>
  </React.StrictMode>
);
