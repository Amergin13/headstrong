/**
 * How long a workout takes as planned, worked out once from its sets, reps and rest. Program's rows, the coach's
 * "how long" answer and the "I only have 30 minutes" trim all read it, so they always agree. A finished workout shows
 * its logged time instead (durationMinutes); this is never shown as something the athlete did.
 *
 * The built-in plans are written to take 45–60 minutes in every full week (SESSION_LENGTH, suite 87). The easy first
 * week and the realisation (deload) week have fewer sets on purpose, so they can be shorter.
 */
import type { ExerciseSession, WorkoutSession } from './types';
import type { ProgramExerciseTemplate } from './muscleBuildingProgram';
import { isWorkingSet } from './sets';
import { isPrimaryLift } from './exerciseOrder';

export const SESSION_LENGTH = {
  /** Every full week's workout in the built-in plans takes this long. */
  minMinutes: 45,
  maxMinutes: 60,
  /** Getting warm, and the lighter build-up sets on the first lifts. */
  warmupMinutes: 8,
  /** One rep when the plan gives no tempo (2 seconds down, 1 up). */
  secondsPerRep: 3,
  /** Setting up the next exercise. Paired exercises share one. */
  changeoverSeconds: 60,
  /** The length a workout is cut to when the athlete is short on time and doesn't say how long they have. */
  shortMinutes: 30,
  /** Rest when an exercise has none planned: a main lift, then a smaller one (the rest timer uses the same). */
  defaultRestSeconds: { primary: 150, secondary: 90 },
} as const;

type TimedExercise = {
  sets: number;
  workSeconds: number;
  restSeconds: number;
  pairedWithNext: boolean;
};

function tempoSeconds(tempo?: string): number {
  return tempo && /^\d{4}$/.test(tempo) ? [...tempo].reduce((n, d) => n + Number(d), 0) : SESSION_LENGTH.secondsPerRep;
}

/** One set's work: a hold's seconds, a timed block's shortest length, else the middle of the rep range at its tempo. */
function setWorkSeconds(ex: { tempo?: string; durationSeconds?: number; durationMinutesRange?: [number, number] }, reps: number): number {
  if (ex.durationMinutesRange) return ex.durationMinutesRange[0] * 60;
  return ex.durationSeconds ?? reps * tempoSeconds(ex.tempo);
}

function toMinutes(exercises: TimedExercise[], warmup: boolean): number {
  const working = exercises.filter((e) => e.sets > 0);
  if (working.length === 0) return 0;
  const seconds = working.reduce(
    (n, e) => n + e.sets * (e.workSeconds + e.restSeconds) + (e.pairedWithNext ? 0 : SESSION_LENGTH.changeoverSeconds),
    warmup ? SESSION_LENGTH.warmupMinutes * 60 : 0
  );
  return Math.round(seconds / 60);
}

const sharesLetter = (a?: string, b?: string): boolean =>
  Boolean(a && b && /^[A-Z]\d+$/.test(a) && /^[A-Z]\d+$/.test(b) && a[0] === b[0]);

/** Planned minutes for a plan's workout. */
export function plannedWorkoutMinutes(exercises: ProgramExerciseTemplate[]): number {
  return toMinutes(
    exercises.map((e, i) => {
      const reps = (e.reps.match(/\d+/g) ?? ['15']).map(Number);
      const pairedWithNext = sharesLetter(e.order, exercises[i + 1]?.order);
      return {
        sets: e.sets,
        workSeconds: setWorkSeconds(e, (reps[0] + reps[reps.length - 1]) / 2),
        restSeconds: pairedWithNext ? 0 : e.restSeconds,
        pairedWithNext,
      };
    }),
    true
  );
}

/** Planned minutes for today's workout: what is still to do, with the warm-up until the first set is logged. */
export function sessionMinutesLeft(session: Pick<WorkoutSession, 'exercises'>): number {
  const started = session.exercises.some((e) => e.sets.some((s) => s.completed));
  const left = session.exercises.map((e) => ({ ex: e, sets: e.sets.filter((s) => isWorkingSet(s) && !s.completed).length }));
  return toMinutes(
    left.map(({ ex, sets }, i) => {
      const paired = sharesLetter(ex.orderCode, left[i + 1]?.ex.orderCode);
      const pairedWithNext = paired && left[i + 1].sets > 0;
      const rest = SESSION_LENGTH.defaultRestSeconds[isPrimaryLift(ex) ? 'primary' : 'secondary'];
      return {
        sets,
        workSeconds: setWorkSeconds(ex, (ex.minReps + ex.maxReps) / 2),
        // A pair whose partner is gone rests like any other exercise.
        restSeconds: ex.restSeconds === 0 && pairedWithNext ? 0 : ex.restSeconds || rest,
        pairedWithNext,
      };
    }),
    !started
  );
}

/** The minutes an athlete says they have ("I only have 30 minutes", "half an hour"), or undefined. */
export function minutesAvailableIn(text: string): number | undefined {
  const t = text.toLowerCase();
  const m = /\b(\d{1,3})\s*-?\s*(?:min(?:ute)?s?|m)\b/.exec(t);
  if (m) {
    const n = Number(m[1]);
    return n >= 10 && n <= 120 ? n : undefined;
  }
  if (/\bhalf (?:an? )?hour\b/.test(t)) return 30;
  if (/\b(?:an|one|1) hour\b/.test(t)) return 60;
  return undefined;
}

/**
 * Exercises whose pair partner has gone get their own rest and letter back, so nobody is sent straight into the next
 * set with no rest.
 */
export function repairPairs(exercises: ExerciseSession[]): ExerciseSession[] {
  let changed = false;
  const next = exercises.map((e, i) => {
    if (!/^[A-Z]\d+$/.test(e.orderCode ?? '')) return e;
    const before = sharesLetter(exercises[i - 1]?.orderCode, e.orderCode);
    const after = sharesLetter(e.orderCode, exercises[i + 1]?.orderCode);
    if (after || (before && e.restSeconds !== 0)) return e;
    changed = true;
    return {
      ...e,
      ...(before ? {} : { orderCode: e.orderCode!.charAt(0) }),
      restSeconds: e.restSeconds || SESSION_LENGTH.defaultRestSeconds[isPrimaryLift(e) ? 'primary' : 'secondary'],
    };
  });
  return changed ? next : exercises;
}

/**
 * Today's workout cut to fit the minutes the athlete has, taking away as little as possible. Smaller lifts give up
 * sets first (down to one), then the main lifts (down to two), then smaller lifts go, last in the list first; only a
 * very short visit takes a main lift to one set or drops one. Logged sets always stay. `keepEveryExercise` cuts sets
 * only, for a temporary setup that has to put the full workout back afterwards.
 */
export function trimSessionToMinutes(
  exercises: ExerciseSession[],
  minutes: number,
  { keepEveryExercise = false }: { keepEveryExercise?: boolean } = {}
): ExerciseSession[] {
  let list = exercises;
  const pending = (e: ExerciseSession) => e.sets.filter((s) => isWorkingSet(s) && !s.completed);
  const total = (e: ExerciseSession) => e.sets.filter(isWorkingSet).length;
  const logged = (e: ExerciseSession) => e.sets.some((s) => s.completed);
  const fits = () => sessionMinutesLeft({ exercises: list }) <= minutes;
  const lastWhere = (test: (e: ExerciseSession) => boolean) => {
    // The lift with the most sets gives one up first; on a tie, the later one.
    let pick = -1;
    list.forEach((e, i) => {
      if (test(e) && (pick < 0 || total(e) >= total(list[pick]))) pick = i;
    });
    return pick;
  };
  const dropSet = (i: number) => {
    const last = pending(list[i]).slice(-1)[0];
    list = list.map((e, j) => (j === i ? { ...e, sets: e.sets.filter((s) => s !== last).map((s, k) => ({ ...s, setNumber: k + 1 })) } : e));
  };
  const dropExercise = (i: number) => {
    list = repairPairs(list.filter((_, j) => j !== i));
  };
  const steps: Array<() => boolean> = [
    () => { const i = lastWhere((e) => !isPrimaryLift(e) && pending(e).length > 0 && total(e) > 1); if (i >= 0) dropSet(i); return i >= 0; },
    () => { const i = lastWhere((e) => isPrimaryLift(e) && pending(e).length > 0 && total(e) > 2); if (i >= 0) dropSet(i); return i >= 0; },
    () => { const i = list.map((e) => !isPrimaryLift(e) && !logged(e)).lastIndexOf(true); if (!keepEveryExercise && i >= 0 && list.length > 1) { dropExercise(i); return true; } return false; },
    () => { const i = lastWhere((e) => isPrimaryLift(e) && pending(e).length > 0 && total(e) > 1); if (i >= 0) dropSet(i); return i >= 0; },
    () => { const i = list.map((e) => !logged(e)).lastIndexOf(true); if (!keepEveryExercise && i >= 0 && list.length > 1) { dropExercise(i); return true; } return false; },
  ];
  for (const step of steps) while (!fits() && step());
  return list;
}
