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
        onAddSet={nothing}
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
