/**
 * Worked examples of the load rules, computed by the real engine (H1-02). Suite 85 checks each
 * example against its expected answer, and the Project page shows the same examples in plain words,
 * so what the athlete is told and what the code does can never drift apart.
 *
 * Each example states the situation, what happened last time and what the engine prescribes today.
 */
import { WorkoutSet, ReadinessState, EquipmentType, ExerciseDefinition, ExerciseSession, WorkoutSession } from './types';
import { evaluateRepRangeDoubleProgression, lowRecoveryWeightKg } from './progressionRules';
import { calculateWarmupPrescription } from './warmup';
import { calibratedWeightKg, explainExerciseLoad, lighterWeekWeightKg } from './loadPersonalization';
import { findLastCompletedExerciseSession, prescribeExerciseSwap } from './progression';
import { SEED_EXERCISES } from '../services/seedData';
import { PROGRESSION_RULES } from './progressionRules';
import { blockRepRange, blockRir, blockSetCount } from './periodization';
import { LOW_RECOVERY_LOAD_PERCENT } from './recovery';
import { startingWeightForNewExercise } from '../services/sessionPreparation';
import { setWeightKg } from './sets';
import type { WeightUnit } from '../utils/units';
import { LB_PER_KG } from '../utils/units';

export type PrescriptionExampleArea = 'progression' | 'recovery' | 'block' | 'swap' | 'warmup';

export interface PrescriptionExample {
  id: string;
  area: PrescriptionExampleArea;
  /** The situation in plain words. */
  situation: string;
  /** What the athlete did last time, in plain words ("—" when not relevant). */
  lastTime: string;
  /** What the engine prescribes today, in plain words. */
  today: string;
  /** The science register rule this example demonstrates (`SCIENCE_RULES` id). */
  rule: string;
  /** Machine-checkable result: working weight (kg) and reps per set, warm-up sets, or a reason rule. */
  result: { weightKg?: number; reps?: number[]; warmups?: Array<{ weightKg: number; reps: number }>; rule?: string };
}

function sets(weightKg: number, reps: number[], rir: number, targetReps = reps[0]): WorkoutSet[] {
  return reps.map((r, i) => ({
    id: `ex-${i}`,
    setNumber: i + 1,
    targetWeightKg: weightKg,
    actualWeightKg: weightKg,
    targetReps: targetReps,
    actualReps: r,
    targetRir: 2,
    actualRir: rir,
    completed: true,
    setType: 'working',
  }));
}

function exampleWeight(kg: number, unit: WeightUnit = 'kg'): string {
  if (unit === 'lb') return `${Math.round(kg * LB_PER_KG * 10) / 10} lb`;
  return `${Math.round(kg * 100) / 100} kg`;
}

function progression(params: {
  id: string;
  situation: string;
  weightKg: number;
  reps: number[];
  rir: number;
  min: number;
  max: number;
  equipment?: EquipmentType;
  readiness?: ReadinessState;
  unit?: WeightUnit;
  rule?: string;
  area?: PrescriptionExampleArea;
  /** Last time's rep range when it differs from today's. */
  lastRange?: [number, number];
}): PrescriptionExample {
  const { weightKg, reps, rir, min, max, equipment = 'barbell', readiness = 'Normal', unit = 'kg' } = params;
  const r = evaluateRepRangeDoubleProgression({
    completedWorkingSets: sets(weightKg, reps, rir, min),
    sourcePrescribedSetCount: reps.length,
    targetSetCount: reps.length,
    minReps: min,
    maxReps: max,
    sourceMinReps: params.lastRange?.[0],
    sourceMaxReps: params.lastRange?.[1],
    targetRir: 2,
    currentWeightKg: weightKg,
    equipment,
    readinessState: readiness,
    unit,
  });
  const repsText = (rs: number[]) => (new Set(rs).size === 1 ? `${rs.length} × ${rs[0]}` : rs.join(', '));
  return {
    id: params.id,
    area: params.area ?? 'progression',
    situation: params.situation,
    lastTime: `${exampleWeight(weightKg, unit)}: ${repsText(reps)} reps, ${rir === 0 ? 'to failure' : `${rir} in the tank`} (range ${params.lastRange ? `${params.lastRange[0]}–${params.lastRange[1]}` : `${min}–${max}`})`,
    today: `${exampleWeight(r.nextWeightKg, unit)}: ${repsText(r.nextRepsBySet)} reps${params.lastRange ? ` (range ${min}–${max})` : ''}`,
    rule: params.rule ?? 'progression-double',
    result: { weightKg: r.nextWeightKg, reps: r.nextRepsBySet },
  };
}

function lighter(id: string, situation: string, weightKg: number, equipment: EquipmentType, unit: WeightUnit = 'kg', isAssisted = false): PrescriptionExample {
  const kg = lowRecoveryWeightKg(weightKg, equipment, unit, { isAssisted });
  const held = Math.abs(kg - weightKg) < 1e-9;
  return {
    id,
    area: 'recovery',
    situation,
    lastTime: `Planned ${exampleWeight(weightKg, unit)}${isAssisted ? ' of assistance' : ''}`,
    today: held
      ? `${exampleWeight(kg, unit)} (holds: the next weight down is more than 10% lighter), same sets and reps`
      : `${exampleWeight(kg, unit)}${isAssisted ? ' of assistance' : ''}, same sets and reps`,
    rule: 'recovery-low-day-load',
    result: { weightKg: kg },
  };
}

function warmup(id: string, situation: string, name: string, equipment: EquipmentType, weightKg: number, first: boolean, isIsolation = false): PrescriptionExample {
  const rx = calculateWarmupPrescription({ name, equipment, isIsolation, exerciseId: id }, weightKg, first);
  return {
    id,
    area: 'warmup',
    situation,
    lastTime: `Working weight ${exampleWeight(weightKg)}`,
    today: rx.sets.length ? rx.sets.map((s) => `${exampleWeight(s.weightKg)} × ${s.reps}`).join(', then ') : 'No warm-up sets',
    rule: 'warmup-ramp',
    result: { warmups: rx.sets.map((s) => ({ weightKg: s.weightKg, reps: s.reps })) },
  };
}

const def = (id: string): ExerciseDefinition => {
  const d = SEED_EXERCISES.find((e) => e.id === id);
  if (!d) throw new Error(`Unknown example exercise ${id}`);
  return d;
};

function exerciseSession(id: string, weightKg: number, reps: number[], rir: number, done = true, range?: [number, number]): ExerciseSession {
  const d = def(id);
  const [min, max] = range ?? d.defaultRepRange;
  return {
    id: `es-${id}`,
    exerciseId: d.id,
    name: d.name,
    pillar: d.pillar,
    equipment: d.equipment,
    primaryMuscle: d.primaryMuscle,
    isWeightedCalisthenic: d.isWeightedCalisthenic,
    minReps: min,
    maxReps: max,
    sets: sets(weightKg, reps, rir, min).map((st) => ({ ...st, completed: done })),
  } as unknown as ExerciseSession;
}

function workout(date: string, exercises: ExerciseSession[], extra: Partial<WorkoutSession> = {}): WorkoutSession {
  return { id: `w-${date}`, name: 'Example', date, completedAt: `${date}T18:00:00`, completed: true, exercises, ...extra } as unknown as WorkoutSession;
}

function swap(params: {
  id: string;
  situation: string;
  fromId: string;
  toId: string;
  fromKg: number;
  fromReps: number[];
  history?: WorkoutSession[];
  readiness?: ReadinessState;
  location?: 'gym' | 'home' | 'travel';
}): PrescriptionExample {
  const source = exerciseSession(params.fromId, params.fromKg, params.fromReps, 2);
  const rx = prescribeExerciseSwap({
    sourceExercise: source,
    targetDef: def(params.toId),
    workouts: params.history ?? [workout('2026-11-20', [source])],
    readinessState: params.readiness ?? 'Normal',
    bodyweightEmaKg: 80,
    location: params.location ?? 'gym',
  });
  const to = def(params.toId).name;
  return {
    id: params.id,
    area: 'swap',
    situation: params.situation,
    lastTime: `${def(params.fromId).name}: ${exampleWeight(params.fromKg)} × ${params.fromReps[0]}`,
    today: rx.isPureBodyweight
      ? `${to}: bodyweight, ${rx.targetReps} reps (range ${rx.minReps}–${rx.maxReps}), ${rx.targetRir} in the tank`
      : `${to}: ${exampleWeight(rx.targetWeightKg)} × ${rx.targetReps} (range ${rx.minReps}–${rx.maxReps}), ${rx.targetRir} in the tank`,
    rule: 'swaps-starting-load',
    result: { weightKg: rx.targetWeightKg, reps: [rx.targetReps] },
  };
}

/** The order the app decides today's weight, reps and sets for each exercise, in plain words. */
export const LOAD_DECISION_ORDER: string[] = [
  '**Safety first.** Pain, injury or a medical condition gets the fixed reply recommending a doctor or physiotherapist. The app never picks exercises or weights around an injury.',
  "**Find last time.** The exercise's own last session, however long ago. A lighter week is never the starting point, and nor is a low-recovery day lifted lighter when a normal session came in the 28 days before it. Never done it: the most recent exercise with the same movement, converted. Never trained: a starting weight from body weight, experience and the program's template.",
  "**Apply the week of the block.** The week sets how many sets, how many reps in the tank and whether reps shift (table below). A new lifter's first week calibrates: the weight they settled on sets the next one.",
  `**Double progression.** Every set at the top of the range with reps in the tank: add one step (barbell ${PROGRESSION_RULES.barbellIncrementKg} kg, dumbbell ${PROGRESSION_RULES.dumbbellIncrementKg} kg per hand, machine ${PROGRESSION_RULES.otherIncrementKg} kg, or 5 lb) and go back to the bottom of the range. Inside the range: same weight, one more rep on up to two sets. Below the range: drop at least a step. Reached the top only by grinding to failure: hold. No jump is ever more than ${PROGRESSION_RULES.maxSessionIncreaseFraction * 100}% plus one step.`,
  `**Low recovery limits the weight, never sets or reps.** Nothing goes up: weight and reps hold at last time's (a weight still comes down if a set fell below the range). One optional tap lifts about ${LOW_RECOVERY_LOAD_PERCENT}% lighter, to the nearest weight you can load, keeping every set and rep. Low recovery several days running brings the lighter week forward; that is where sets drop.`,
  "**Swaps and location changes.** The new exercise's own last session wins when there is one. Otherwise the starting weight is converted from the exercise it replaces by estimated max and equipment (never heavier than that estimate), and with no kit it becomes a bodyweight version with reps set to match the effort. Low recovery never makes a swap heavier.",
  "**An exercise added by hand** starts from its own default weight scaled by what the athlete lifts on other exercises, on a program or not. Whatever weight the screen had is ignored.",
  "**Round to real weights** in the athlete's unit (plates, dumbbells, 5 lb steps), never above the target.",
  "**Warm-ups last,** worked out from the final working weight (examples below).",
  "**During the workout, the athlete's own sets lead.** After set 1, the remaining sets are re-aimed from what was actually lifted. After any later set, the sets still to do take the weight and reps just logged, and their reps in the tank never get easier. \"Add set\" repeats the last working set. \"Add warm-up set\" is worked out from the working weight and rounded to a weight you can load.",
];

/** Every worked example, in the order the Project page shows them. */
export function buildPrescriptionExamples(): PrescriptionExample[] {
  const lastNormalWeek = {
    id: 'ex',
    exerciseId: 'barbell_bench_press',
    name: 'Bench press',
    sets: [...sets(100, [8, 8, 8], 2)],
  } as unknown as Parameters<typeof lighterWeekWeightKg>[0];
  const lighterWeekKg = lighterWeekWeightKg(lastNormalWeek) ?? 0;
  return [
    progression({ id: 'top-of-range', situation: 'Every set reached the top of the range with reps in the tank', weightKg: 100, reps: [12, 12, 12], rir: 2, min: 8, max: 12 }),
    progression({ id: 'inside-range', situation: 'Inside the range: build reps before weight', weightKg: 100, reps: [10, 9, 8], rir: 2, min: 8, max: 12 }),
    progression({ id: 'below-range', situation: 'A set fell below the bottom of the range', weightKg: 100, reps: [8, 7, 6], rir: 1, min: 8, max: 12 }),
    progression({ id: 'ground-out', situation: 'Top of the range, but ground out to failure', weightKg: 100, reps: [12, 12, 12], rir: 0, min: 8, max: 12 }),
    progression({ id: 'dumbbell-step', situation: 'Dumbbells go up by the smallest dumbbell step', weightKg: 20, reps: [12, 12, 12], rir: 2, min: 8, max: 12, equipment: 'dumbbell' }),
    progression({ id: 'pounds', situation: 'Athlete trains in pounds: steps are 5 lb', weightKg: 100 / LB_PER_KG * 2.25, reps: [8, 8, 8], rir: 2, min: 6, max: 8, unit: 'lb' }),
    progression({ id: 'low-day-hold', situation: 'Low recovery today, even though last time earned an increase', weightKg: 100, reps: [12, 12, 12], rir: 2, min: 8, max: 12, readiness: 'Amber Shield', rule: 'recovery-low-day-load', area: 'recovery' }),
    lighter('low-day-lighter-barbell', 'Low recovery, athlete taps "Lighter weight today" (barbell)', 100, 'barbell'),
    lighter('low-day-lighter-dumbbell', 'Low recovery, lighter option on 12 kg dumbbells', 12, 'dumbbell'),
    lighter('low-day-lighter-dumbbell-26', 'Low recovery, lighter option on 26 kg dumbbells', 26, 'dumbbell'),
    lighter('low-day-light-dumbbell-holds', 'Low recovery, lighter option on 8 kg dumbbells', 8, 'dumbbell'),
    lighter('low-day-pounds', 'Low recovery, lighter option in pounds', 225 / LB_PER_KG, 'barbell', 'lb'),
    lighter('low-day-assisted', 'Low recovery on an assisted pull-up: more assistance', 30, 'machine', 'kg', true),
    {
      id: 'lighter-week',
      area: 'block',
      situation: 'The lighter week (realisation) after a normal week',
      lastTime: 'Last normal week: 100 kg, 3 × 8',
      today: `${exampleWeight(lighterWeekKg)}, about half the sets, bottom of the range, easy effort`,
      rule: 'periodisation-realisation',
      result: { weightKg: lighterWeekKg },
    },
    progression({ id: 'range-change', situation: 'The rep range drops from 8–12 to 6–8 (a new phase)', weightKg: 100, reps: [10, 10, 10], rir: 2, min: 6, max: 8, lastRange: [8, 12] }),
    progression({ id: 'low-day-below-range', situation: 'Low recovery after a set fell short: the weight still comes down', weightKg: 100, reps: [8, 7, 6], rir: 1, min: 8, max: 12, readiness: 'Amber Shield', rule: 'recovery-low-day-load', area: 'recovery' }),
    (() => {
      const [min, max] = blockRepRange([8, 12], 5);
      const setCount = blockSetCount(3, 5);
      const { finalRir } = blockRir(5);
      const r = evaluateRepRangeDoubleProgression({
        completedWorkingSets: sets(100, [10, 10, 10], 2, 8),
        sourcePrescribedSetCount: 3,
        targetSetCount: setCount,
        minReps: min,
        maxReps: max,
        sourceMinReps: 8,
        sourceMaxReps: 12,
        targetRir: finalRir,
        currentWeightKg: 100,
        equipment: 'barbell',
        readinessState: 'Normal',
      });
      return {
        id: 'block-heavier-week',
        area: 'block' as const,
        situation: 'Into the heavier week (intensification): reps shift down, weight goes up to match',
        lastTime: '100 kg: 3 × 10, 2 in the tank (range 8–12)',
        today: `${exampleWeight(r.nextWeightKg)}: ${setCount} × ${r.nextRepsBySet[0]} (range ${min}–${max}), ${finalRir} in the tank`,
        rule: 'periodisation-block',
        result: { weightKg: r.nextWeightKg, reps: r.nextRepsBySet },
      };
    })(),
    (() => {
      const prev = exerciseSession('ex-bench-press', 60, [10, 10], 3);
      const today = exerciseSession('ex-bench-press', 60, [8, 8, 8], 2, false);
      const kg = calibratedWeightKg(today, prev, 'kg') ?? 0;
      return {
        id: 'calibration',
        area: 'block' as const,
        situation: "A new lifter's first week: the weight they settled on sets the next",
        lastTime: 'Settled on 60 kg × 10 with 3 in the tank',
        today: `${exampleWeight(kg)} × 8 with 2 in the tank (matched by estimated max)`,
        rule: 'periodisation-calibration',
        result: { weightKg: kg },
      };
    })(),
    (() => {
      const prev = exerciseSession('ex-bench-press', 60, [10, 10], 3);
      const today = exerciseSession('ex-bench-press', 60, [8, 8, 8], 2, false);
      const kg = calibratedWeightKg(today, prev, 'kg', 'Amber Shield') ?? 0;
      return {
        id: 'calibration-low-day',
        area: 'recovery' as const,
        situation: 'First-week calibration on a low-recovery day',
        lastTime: 'Settled on 60 kg × 10 with 3 in the tank',
        today: `${exampleWeight(kg)} (never above last time on a low day)`,
        rule: 'recovery-low-day-load',
        result: { weightKg: kg },
      };
    })(),
    (() => {
      const normal = workout('2026-11-10', [exerciseSession('ex-bench-press', 100, [10, 10, 10], 2)]);
      const lighterDay = workout('2026-11-17', [exerciseSession('ex-bench-press', 95, [10, 10, 10], 2)], { recoveryModulation: { mode: 'lighter_load', appliedAt: '2026-11-17T17:00:00', originalSetsByExerciseId: {} } } as Partial<WorkoutSession>);
      const anchor = findLastCompletedExerciseSession('ex-bench-press', [lighterDay, normal]);
      const kg = anchor ? Math.max(...anchor.session.sets.map((st) => setWeightKg(st))) : 0;
      return {
        id: 'lighter-day-anchor',
        area: 'recovery' as const,
        situation: 'The session after a lighter low-recovery day',
        lastTime: 'Last week 100 kg × 10; then a lighter day at 95 kg × 10',
        today: `Builds on ${exampleWeight(kg)} (the lighter day is skipped as the starting point)`,
        rule: 'recovery-low-day-load',
        result: { weightKg: kg },
      };
    })(),
    (() => {
      const today = exerciseSession('ex-bench-press', 100, [12, 12, 12], 2, false);
      const history = [workout('2026-11-20', [exerciseSession('ex-bench-press', 100, [12, 12, 12], 2)])];
      const d = explainExerciseLoad(today, history, 'Amber Shield', 'kg');
      return {
        id: 'reason-low-day',
        area: 'recovery' as const,
        situation: 'What the coach says when asked "why this weight?" on a low day',
        lastTime: '100 kg × 12, 12, 12',
        today: d?.reason ?? '—',
        rule: 'recovery-low-day-load',
        result: { rule: d?.rule },
      };
    })(),
    (() => {
      const history = [workout('2026-11-20', [exerciseSession('ex-bench-press', 100, [8, 8, 8], 2)])];
      const added = exerciseSession('ex-incline-barbell-bench', 0, [8, 8, 8], 2, false);
      const kg =
        startingWeightForNewExercise(workout('2026-11-24', [], { completed: false } as Partial<WorkoutSession>), added, {
          history,
          bodyweightKg: 80,
          readinessState: 'Normal',
          experienceLevel: 'intermediate',
          unit: 'kg',
        }) ?? 0;
      return {
        id: 'added-exercise',
        area: 'progression' as const,
        situation: 'An exercise added by hand, never done before',
        lastTime: 'Bench press 100 kg × 8 (no incline history)',
        today: `Incline bench: ${exampleWeight(kg)}, from its own starting weight scaled by what you lift on other exercises`,
        rule: 'progression-personalized-start',
        result: { weightKg: kg },
      };
    })(),
    swap({ id: 'swap-barbell-to-dumbbell', situation: 'Swap barbell bench for dumbbells, never done before', fromId: 'ex-bench-press', toId: 'ex-flat-db-press', fromKg: 100, fromReps: [8, 8, 8] }),
    swap({ id: 'swap-own-history', situation: 'Swap to an exercise with its own history: its own last session wins', fromId: 'ex-bench-press', toId: 'ex-flat-db-press', fromKg: 100, fromReps: [8, 8, 8], history: [workout('2026-11-20', [exerciseSession('ex-bench-press', 100, [8, 8, 8], 2)]), workout('2026-10-01', [exerciseSession('ex-flat-db-press', 30, [10, 10, 10], 2)])] }),
    swap({ id: 'swap-low-day', situation: 'The same swap on a low-recovery day', fromId: 'ex-bench-press', toId: 'ex-flat-db-press', fromKg: 100, fromReps: [8, 8, 8], readiness: 'Amber Shield' }),
    swap({ id: 'swap-travel', situation: 'Travelling with no kit: bench press becomes push-ups', fromId: 'ex-bench-press', toId: 'ex-pushup', fromKg: 100, fromReps: [8, 8, 8], location: 'travel' }),
    swap({ id: 'swap-home-squat', situation: 'Training at home: back squat becomes a dumbbell goblet squat', fromId: 'ex-barbell-squat', toId: 'ex-goblet-squat', fromKg: 100, fromReps: [8, 8, 8], location: 'home' }),
    warmup('warmup-first-heavy', 'First big lift for these muscles, heavy', 'Barbell Back Squat', 'barbell', 100, true),
    warmup('warmup-first-moderate', 'First big lift for these muscles, moderate weight', 'Barbell Back Squat', 'barbell', 35, true),
    warmup('warmup-second-compound', 'A second big lift for muscles already warm', 'Incline Dumbbell Press', 'dumbbell', 24, false),
    warmup('warmup-isolation', 'Single-joint exercise', 'Dumbbell Lateral Raise', 'dumbbell', 10, false, true),
    warmup('warmup-light', 'Light working weight', 'Barbell Row', 'barbell', 20, true),
  ];
}
