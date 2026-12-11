/**
 * Workout structure: primary lifts first, secondary lifts after.
 *
 * A primary lift is a compound movement that moves the most weight and needs the most skill: squat, bench press,
 * deadlift, overhead press, pull-up, rows, lunges and the like. A secondary lift is everything after them:
 * isolation work (curls, extensions, raises, flyes, pushdowns, calf raises), core work, carries and conditioning.
 * Every workout runs all of its primary lifts before any secondary lift, in every plan, every generated session
 * and after every change (adding, swapping, moving, or a suggestion from the coach). The screens show only the
 * order; the coach explains why (EXERCISE_SCIENCE_KNOWLEDGE_BASE, "Exercise order").
 */
import type { ExerciseDefinition } from './types';
import { SEED_EXERCISES } from '../services/seedData';

/** Names that mark a secondary lift when an exercise isn't in the catalog (an import or a custom lift). */
const SECONDARY_NAME = /\b(curls?|raises?|extensions?|fly|flys|flyes|flies|pushdowns?|push-downs?|kickbacks?|crunch(es)?|shrugs?|face pulls?|pullovers?|calf|planks?|carry|carries|farmers? walks?|abduction|adduction|sit-?ups?|leg raises?)\b/i;

const SEED_BY_ID = new Map(SEED_EXERCISES.map((d) => [d.id, d]));

export interface OrderableExercise {
  exerciseId?: string;
  name?: string;
  isIsolation?: boolean;
  isTimed?: boolean;
}

/** True for a primary (compound) lift; false for isolation, core, carries and conditioning. */
export function isPrimaryLift(ex: OrderableExercise, catalog?: ExerciseDefinition[]): boolean {
  const def = ex.exerciseId
    ? catalog?.find((d) => d.id === ex.exerciseId) ?? SEED_BY_ID.get(ex.exerciseId)
    : undefined;
  if (def) return !def.isIsolation && !def.isTimed && def.primaryMuscle !== 'Core';
  if (ex.isIsolation || ex.isTimed) return false;
  return !SECONDARY_NAME.test(ex.name ?? '');
}

/** True when no primary lift comes after a secondary one. */
export function followsPrimaryFirst(exercises: OrderableExercise[], catalog?: ExerciseDefinition[]): boolean {
  let seenSecondary = false;
  for (const ex of exercises) {
    const primary = isPrimaryLift(ex, catalog);
    if (primary && seenSecondary) return false;
    if (!primary) seenSecondary = true;
  }
  return true;
}

/**
 * Letter codes (A, B1, B2…) follow a new order: consecutive exercises that shared a letter stay a superset under
 * one letter, and letters run A, B, C down the list. Numbered and missing codes are left alone.
 */
function relabelLetters<T>(original: T[], reordered: T[], key: 'order' | 'orderCode'): T[] {
  const code = (e: T) => (e as Record<string, unknown>)[key];
  const lettered = (e: T) => typeof code(e) === 'string' && /^[A-Z]\d*$/.test(code(e) as string);
  if (!original.some(lettered)) return reordered;
  const letterOf = (e: T) => (code(e) as string).charAt(0);
  const out: T[] = [];
  let next = 0;
  let i = 0;
  while (i < reordered.length) {
    const ex = reordered[i];
    if (!lettered(ex)) {
      out.push(ex);
      i += 1;
      continue;
    }
    let j = i + 1;
    while (j < reordered.length && lettered(reordered[j]) && letterOf(reordered[j]) === letterOf(ex)) j += 1;
    const group = reordered.slice(i, j);
    const letter = String.fromCharCode(65 + next);
    next += 1;
    group.forEach((g, gi) => out.push({ ...g, [key]: group.length > 1 ? `${letter}${gi + 1}` : letter }));
    i = j;
  }
  return out;
}

/**
 * The same exercises with every primary lift before every secondary lift, otherwise in their own order. A list that
 * already follows the rule comes back unchanged (the same array), so authored order and superset codes survive.
 */
export function orderPrimaryLiftsFirst<T extends OrderableExercise>(
  exercises: T[],
  options: { catalog?: ExerciseDefinition[]; codeKey?: 'order' | 'orderCode' } = {}
): T[] {
  if (followsPrimaryFirst(exercises, options.catalog)) return exercises;
  const primary = exercises.filter((e) => isPrimaryLift(e, options.catalog));
  const secondary = exercises.filter((e) => !isPrimaryLift(e, options.catalog));
  const reordered = [...primary, ...secondary];
  return options.codeKey ? relabelLetters(exercises, reordered, options.codeKey) : reordered;
}

/**
 * Where a move can land without breaking the rule: a primary lift stays within the primary lifts and a secondary
 * lift within the secondary ones. Returns the nearest allowed index among the other exercises.
 */
export function allowedMoveIndex(
  exercises: OrderableExercise[],
  movingIndex: number,
  toIndex: number,
  catalog?: ExerciseDefinition[]
): number {
  const moving = exercises[movingIndex];
  if (!moving) return toIndex;
  const others = exercises.filter((_, i) => i !== movingIndex);
  const primaryCount = others.filter((e) => isPrimaryLift(e, catalog)).length;
  const clamped = Math.max(0, Math.min(others.length, toIndex));
  return isPrimaryLift(moving, catalog) ? Math.min(clamped, primaryCount) : Math.max(clamped, primaryCount);
}

/** A plan whose every workout template runs primary lifts first (the same plan object when all already do). */
export function withPrimaryLiftsFirst<P extends { templates: { exercises: (OrderableExercise & { order: string })[] }[] }>(plan: P): P {
  const templates = plan.templates;
  if (templates.every((t) => followsPrimaryFirst(t.exercises))) return plan;
  return {
    ...plan,
    templates: templates.map((t) => {
      const exercises = orderPrimaryLiftsFirst(t.exercises, { codeKey: 'order' });
      return exercises === t.exercises ? t : { ...t, exercises };
    }),
  };
}

/** A workout with primary lifts first (the same object when it already follows the rule). */
export function withPrimaryLiftsFirstSession<W extends { exercises: (OrderableExercise & { orderCode?: string })[] }>(
  workout: W,
  catalog?: ExerciseDefinition[]
): W {
  const exercises = orderPrimaryLiftsFirst(workout.exercises, { catalog, codeKey: 'orderCode' });
  return exercises === workout.exercises ? workout : { ...workout, exercises };
}

/** The coach's one-line reason, used when a request would put a secondary lift ahead of a primary one. */
export const PRIMARY_FIRST_REASON =
  'Main lifts like squats, presses, deadlifts, rows and pull-ups come first while you are fresh, because the lifts you do first gain the most strength. Smaller lifts like curls, raises and extensions build muscle just as well at the end.';
