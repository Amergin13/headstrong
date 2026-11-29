/**
 * Swap audit: every library exercise, at the gym, at home and with bodyweight only, checked
 * against the swap fit rules in services/swapRecommendations.ts (the same rules the ranking and
 * the swap action use). Used by suite 85 (the priority cases must have no blocking issue) and by
 * scripts/swapAudit.ts (writes the full report for a person to review).
 */
import { getPlanById } from '../trainingPlans';
import { buildStarterPlan } from '../starterPlan';
import { generatePlanWorkout } from '../muscleBuildingProgram';
import { getExerciseBiomechanicalMeta } from '../knowledgeGraph';
import { isTimedExercise } from '../e1rm';
import { isWorkingSet } from '../sets';
import { ExerciseDefinition, ExerciseSession, HomeEquipmentTag, TrainingLocation, WorkoutSession } from '../types';
import { SAMPLE_DEMO_PROFILE, SEED_EXERCISES, generateSeedWorkouts } from '../../services/seedData';
import { prepareSessionForAthlete, swapExerciseInWorkout } from '../../services/sessionPreparation';
import {
  SwapFitIssue,
  rankSwapRecommendations,
  swapMovementFitIssues,
  swapPrescriptionFitIssues,
} from '../../services/swapRecommendations';

export const AUDIT_LOCATIONS: TrainingLocation[] = ['gym', 'home', 'travel'];
/** A typical home setup for the audit (Settings lets athletes choose their own). */
export const AUDIT_HOME_KIT: HomeEquipmentTag[] = ['dumbbells', 'bench', 'pullup_bar', 'bands'];
const BODYWEIGHT_KG = 82;

export interface SwapAuditRow {
  exerciseId: string;
  exerciseName: string;
  location: TrainingLocation;
  /** Uses across the built-in 6-week plans (higher = more athletes see this swap). */
  planUses: number;
  /** High when a wrong swap could hurt: heavy spinal load or a loaded compound. */
  risk: 'high' | 'normal';
  startWeightKg: number;
  startReps: number;
  pickId?: string;
  pickName?: string;
  pickWeightKg?: number;
  pickReps?: number;
  pickHoldSeconds?: number;
  calibration?: string;
  usedOwnHistory?: boolean;
  issues: SwapFitIssue[];
  /** Missing library data that makes this exercise less swap-ready. */
  readiness: string[];
}

/** How often each exercise appears across the built-in plans. */
export function planUsage(): Map<string, number> {
  const uses = new Map<string, number>();
  const plans = [
    buildStarterPlan('Lean Bulk', 'lift3_active1'),
    buildStarterPlan('Lean Bulk', 'lift4'),
    getPlanById('muscle_building_6wk'),
  ];
  for (const plan of plans) for (const t of plan.templates) for (const e of t.exercises) uses.set(e.exerciseId, (uses.get(e.exerciseId) ?? 0) + 1);
  return uses;
}

/** Library data a swap depends on. */
export function readinessGaps(def: ExerciseDefinition): string[] {
  const gaps: string[] = [];
  if (!def.defaultRepRange || def.defaultRepRange[0] <= 0 || def.defaultRepRange[1] < def.defaultRepRange[0]) gaps.push('rep range');
  if (!def.primaryMuscle) gaps.push('primary muscle');
  if (!def.movementFamily) gaps.push('movement family');
  if (!def.whyItWorks) gaps.push('why it works');
  if (!def.primaryJoints?.length) gaps.push('joints (inferred, not reviewed)');
  if (isTimedExercise(def) && !def.defaultDurationSeconds) gaps.push('hold time');
  return gaps;
}

function sourceSession(def: ExerciseDefinition, history: WorkoutSession[]): WorkoutSession {
  const timed = isTimedExercise(def);
  const ex: ExerciseSession = {
    id: `audit-${def.id}`,
    exerciseId: def.id,
    name: def.name,
    pillar: def.pillar,
    equipment: def.equipment,
    isRdl: def.isRdl,
    isWeightedCalisthenic: def.isWeightedCalisthenic,
    isAssisted: def.isAssisted,
    minReps: def.defaultRepRange[0],
    maxReps: def.defaultRepRange[1],
    ...(timed ? { repTargetType: 'duration' as const, durationSeconds: def.defaultDurationSeconds ?? 45 } : {}),
    sets: [0, 1, 2].map((i) => ({
      id: `audit-${def.id}-${i}`,
      setNumber: i + 1,
      setType: 'working' as const,
      targetWeightKg: 0,
      actualWeightKg: 0,
      targetReps: def.defaultRepRange[0],
      actualReps: def.defaultRepRange[0],
      targetRir: 2,
      actualRir: 2,
      ...(timed ? { targetDurationSeconds: def.defaultDurationSeconds ?? 45 } : {}),
      completed: false,
    })),
  } as ExerciseSession;
  const workout = {
    id: `audit-w-${def.id}`,
    date: '2026-11-29',
    name: 'Audit',
    splitDay: 'Audit',
    location: 'gym',
    readinessState: 'Normal',
    completed: false,
    exercises: [ex],
  } as unknown as WorkoutSession;
  return prepareSessionForAthlete(workout, {
    history,
    bodyweightKg: BODYWEIGHT_KG,
    readinessState: 'Normal',
    gender: 'male',
    experienceLevel: 'intermediate',
    unit: 'kg',
    isProgramPlan: true,
  });
}

/** Audits one exercise at one location. */
export function auditSwap(def: ExerciseDefinition, location: TrainingLocation, history: WorkoutSession[], uses: Map<string, number>): SwapAuditRow {
  const workout = sourceSession(def, history);
  const source = workout.exercises[0];
  const first = source.sets.find((st) => isWorkingSet(st));
  const meta = getExerciseBiomechanicalMeta(def);
  const row: SwapAuditRow = {
    exerciseId: def.id,
    exerciseName: def.name,
    location,
    planUses: uses.get(def.id) ?? 0,
    risk: meta.axialLoadIndex >= 0.5 || (!meta.isIsolation && (def.equipment === 'barbell' || def.equipment === 'machine')) ? 'high' : 'normal',
    startWeightKg: first?.targetWeightKg ?? 0,
    startReps: first?.targetReps ?? 0,
    issues: [],
    readiness: readinessGaps(def),
  };
  const homeEquipment = location === 'home' ? AUDIT_HOME_KIT : [];
  const ranked = rankSwapRecommendations({
    currentExercise: source,
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: BODYWEIGHT_KG,
    location,
    homeEquipment,
    workouts: history,
  });
  const pick = ranked.allRanked.find((r) => !r.isContraindicated)?.exercise;
  if (!pick) {
    row.issues.push({ code: 'no_equipment', severity: 'block', detail: 'no replacement available at this location' });
    return row;
  }
  const swapped = swapExerciseInWorkout({
    workout: { ...workout, location },
    exerciseSessionId: source.id,
    newDef: pick,
    workouts: history,
    exerciseCatalog: SEED_EXERCISES,
    profile: { ...SAMPLE_DEMO_PROFILE, activeLocation: location, homeEquipment },
    readinessState: 'Normal',
    bodyweightEmaKg: BODYWEIGHT_KG,
    unit: 'kg',
    planId: 'audit',
  });
  const replacement = swapped?.replacement;
  const dst = replacement?.sets.find((st) => isWorkingSet(st));
  const usedOwnHistory = Boolean(swapped && (swapped.rx.usedOwnHistory || swapped.continuity.prescription.calibrationSource === 'OWN_HISTORY'));
  Object.assign(row, {
    pickId: pick.id,
    pickName: pick.name,
    pickWeightKg: dst?.targetWeightKg,
    pickReps: dst?.targetReps,
    pickHoldSeconds: dst?.targetDurationSeconds,
    calibration: replacement?.calibrationSource ?? (swapped?.rx.usedOwnHistory ? 'OWN_HISTORY' : undefined),
    usedOwnHistory,
  });
  row.issues.push(...swapMovementFitIssues(def, pick, location, homeEquipment));
  if (replacement) {
    row.issues.push(...swapPrescriptionFitIssues({ source, replacement, candidate: pick, usedOwnHistory, bodyweightKg: BODYWEIGHT_KG }));
  }
  return row;
}

/** Audits the whole library (or a subset) at every location. */
export function auditAllSwaps(defs: ExerciseDefinition[] = SEED_EXERCISES): SwapAuditRow[] {
  const history = generateSeedWorkouts();
  const uses = planUsage();
  const rows: SwapAuditRow[] = [];
  for (const def of defs) for (const location of AUDIT_LOCATIONS) rows.push(auditSwap(def, location, history, uses));
  return rows;
}

/** The cases that matter most: exercises in the built-in plans, highest use and risk first. */
export function priorityRows(rows: SwapAuditRow[]): SwapAuditRow[] {
  return rows
    .filter((r) => r.planUses > 0)
    .sort((a, b) => Number(b.risk === 'high') - Number(a.risk === 'high') || b.planUses - a.planUses || a.exerciseName.localeCompare(b.exerciseName));
}
