/**
 * What a logged set means, decided once. Every screen, summary and AI fact reads sets through these,
 * so a rule such as "timed sets never count towards a max" changes in one place.
 */

/** The fields of a set these rules read (catalogue and imported sets share them). */
export interface SetShape {
  completed?: boolean;
  isWarmup?: boolean;
  setType?: string;
  actualReps?: number;
  targetReps?: number;
  actualWeightKg?: number;
  targetWeightKg?: number;
  actualDurationSeconds?: number;
  targetDurationSeconds?: number;
}

/** A working set (not a warm-up), whether or not it has been done. */
export function isWorkingSet(s: SetShape): boolean {
  return !s.isWarmup && s.setType !== 'warmup';
}

/** A working set marked done. */
export function isDoneWorkingSet(s: SetShape): boolean {
  return Boolean(s.completed) && isWorkingSet(s);
}

/** Every working set is ticked: the exercise is finished for today (warm-ups don't count). */
export function isExerciseComplete(sets: SetShape[]): boolean {
  const working = sets.filter(isWorkingSet);
  return working.length > 0 && working.every((s) => s.completed);
}

/** A working set marked done with at least one rep logged: the set every progress figure counts. */
export function isLoggedWorkingSet(s: SetShape): boolean {
  return isDoneWorkingSet(s) && (s.actualReps ?? 0) > 0;
}

/** A set measured in seconds (a hold or interval), which never counts towards a weight-based max. */
export function isTimedSet(s: SetShape): boolean {
  return Boolean(s.actualDurationSeconds || s.targetDurationSeconds);
}

/** The load used, in kg: what was logged, else what was planned, else 0. */
export function setWeightKg(s: SetShape): number {
  return s.actualWeightKg ?? s.targetWeightKg ?? 0;
}

/** Reps done, else planned, else 0. */
export function setRepCount(s: SetShape): number {
  return s.actualReps ?? s.targetReps ?? 0;
}

/**
 * A set that counts towards strength figures (estimated max, personal bests, imported maxes):
 * a logged working set that isn't timed. Every max and best-set builder filters with this.
 */
export function isStrengthSet(s: SetShape): boolean {
  return isLoggedWorkingSet(s) && !isTimedSet(s);
}
