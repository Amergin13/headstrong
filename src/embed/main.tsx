import './isolate';
import React, { useState } from 'react';
import ReactDOM from 'react-dom/client';
import '../index.css';
import { CompositionCard } from '../components/analytics/CompositionCard';
import { StrengthLevelsCard } from '../components/analytics/StrengthLevelsCard';
import { AICoachChatModal } from '../components/assistant/AICoachChatModal';
import { ImportProgramModal } from '../components/program/ImportProgramModal';
import { ExerciseCard } from '../components/train/ExerciseCard';
import { buildShowcaseFixtures } from '../designSystem/showcaseFixtures';
import { MUSCLE_FRIENDLY_NAMES } from '../engine/recovery';
import { setWeightKg } from '../engine/sets';
import { ReadinessState } from '../engine/types';
import { localDateOffset } from '../utils/date';
import { getPreviousWorkingSets } from '../services/exerciseInsight';
import { UnitsProvider } from '../utils/unitsContext';

/**
 * Marketing embeds: embed.html?card=<name> shows one real app card for the website to frame, so
 * the site can't drift from the app. Compose existing components only; never restyle or rewrite
 * a card here. Data is the design system's sample athlete and is labelled "Example data".
 */

const fixtures = buildShowcaseFixtures('kg');
const nothing = () => undefined;

const Workout: React.FC = () => {
  const [exercise, setExercise] = useState(fixtures.squatExercise);
  const def = fixtures.exerciseCatalog.find((d) => d.id === exercise.exerciseId);
  return (
    <ExerciseCard
      exerciseIndex={1}
      totalExercises={fixtures.activeWorkout.exercises.length}
      exercise={exercise}
      exerciseDef={def}
      workouts={fixtures.workouts}
      prescription={fixtures.prescription}
      quest={fixtures.quest}
      readinessState={'Normal' as ReadinessState}
      muscleLabel={def ? MUSCLE_FRIENDLY_NAMES[def.primaryMuscle] : undefined}
      previousSets={getPreviousWorkingSets(exercise.exerciseId, fixtures.workouts)}
      insight={fixtures.squatInsight}
      onUpdateSet={(setId, updated) =>
        setExercise((prev) => ({ ...prev, sets: prev.sets.map((s) => (s.id === setId ? { ...s, ...updated } : s)) }))
      }
      onCompleteSet={(setId) =>
        setExercise((prev) => ({
          ...prev,
          sets: prev.sets.map((s) =>
            s.id === setId
              ? {
                  ...s,
                  completed: !s.completed,
                  actualWeightKg: setWeightKg(s),
                  actualReps: s.actualReps ?? s.targetReps,
                  actualRir: s.actualRir ?? s.targetRir,
                }
              : s
          ),
        }))
      }
      onAddSet={nothing}
      onOpenDetail={nothing}
      onOpenSwap={nothing}
      onOpenPlateCalc={nothing}
    />
  );
};

const Coach: React.FC = () => (
  <AICoachChatModal
    embedded
    embeddedHeight="calc(100dvh - 48px)"
    // Asked live, so the reply is the app's own offline coach, not written for the website.
    initialPrompt="I only have 30 minutes today"
    profile={fixtures.profile}
    activeWorkout={fixtures.activeWorkout}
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
    onApplyAction={nothing}
  />
);

const CARDS: Record<string, { render: () => React.ReactNode; sample: boolean }> = {
  workout: { render: () => <Workout />, sample: true },
  strength: { render: () => <StrengthLevelsCard report={fixtures.movementReport} />, sample: true },
  body: {
    render: () => (
      <CompositionCard biometrics={fixtures.compositionBiometrics} goalPhase={fixtures.profile.goalPhase} />
    ),
    sample: true,
  },
  import: {
    render: () => (
      <ImportProgramModal initialMode="history" exerciseCatalog={fixtures.exerciseCatalog} onClose={nothing} />
    ),
    sample: false,
  },
  coach: { render: () => <Coach />, sample: true },
};

const card = CARDS[new URLSearchParams(window.location.search).get('card') ?? ''];

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <UnitsProvider unit="kg">
      {card ? (
        <main className="wk px-3 py-2">
          {card.sample && <p className="wk-caption pb-2 text-center">Example data</p>}
          {card.render()}
        </main>
      ) : (
        <p className="wk-body p-4">Unknown card. Use one of: {Object.keys(CARDS).join(', ')}.</p>
      )}
    </UnitsProvider>
  </React.StrictMode>
);
