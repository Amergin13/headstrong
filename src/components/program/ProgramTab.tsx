import React, { useMemo, useState } from 'react';
import { Pencil, Plus } from 'lucide-react';
import {
  BiometricLog,
  CustomPlanId,
  ExerciseDefinition,
  ReadinessState,
  WorkoutSession,
  ProgramSplitType,
  UserProfile,
} from '../../engine/types';
import { ExerciseDetailModal } from '../train/ExerciseDetailModal';
import { buildInspectExerciseSession } from '../../services/exerciseDetails';
import { ProgramPlanView } from './ProgramPlanView';
import { ProgramHeaderMenu } from './ProgramHeaderMenu';
import { ProgramPickerModal } from './ProgramPickerModal';
import { ImportModalMode, ImportProgramModal } from './ImportProgramModal';
import { TrainingPlan } from '../../engine/muscleBuildingProgram';
import { canUseMusclePlan } from '../../engine/trainingPlans';
import { ParsedProgramImport } from '../../services/spreadsheetProgramImport';
import { CompetitorCsvImportResult } from '../../services/competitorCsvImport';
import { ActivityLog } from '../../engine/activeDays';
import { CustomExerciseModal } from './CustomExerciseModal';
import { CoachIntervention } from '../../services/coachInterventions';
import { isCustomExercise } from '../../services/workoutHistoryEdits';
import { formatSentenceCase } from '../../utils/typography';
import { triggerHaptic } from '../../utils/haptics';
import '../../services/deviceModels';

interface ProgramTabProps {
  profile: UserProfile;
  /** The athlete's 6-week plan (see resolveActivePlan). */
  trainingPlan: TrainingPlan;
  /** Active days (rides, runs, walks, classes) for the plan's weekly active day. */
  activities?: ActivityLog[];
  onLogActivity?: () => void;
  /** Completed and saved sessions, newest first. */
  workouts: WorkoutSession[];
  biometrics: BiometricLog[];
  readinessState: ReadinessState;
  bodyweightKg: number;
  exerciseCatalog: ExerciseDefinition[];
  onUpdateProfile: (updated: Partial<UserProfile>) => void;
  onLaunchWorkoutNumber?: (workoutNumber: number) => void;
  onUpdateProgram?: (program: ProgramSplitType) => void;
  onImportProgram?: (
    parsed: ParsedProgramImport,
    opts: { activateProgram: boolean; importHistory: boolean }
  ) => void;
  onImportHistory?: (parsed: CompetitorCsvImportResult) => void;
  onNotify?: (toast: { tag: string; message: string; title?: string }) => void;
  onDeleteCustomPlan?: (planId: CustomPlanId) => void;
  onAddCustomExercise: (newEx: ExerciseDefinition) => void;
  onUpdateCustomExercise?: (updatedEx: ExerciseDefinition) => void;
  onDeleteCustomExercise?: (exerciseId: string) => void;
  onUpdatePastWorkout?: (updated: WorkoutSession) => void;
  onDeletePastWorkout?: (workoutId: string) => void;
  activeProgramWorkoutNumber?: number;
  onBackToWorkout?: () => void;
  /** Opens Treise coach with a pre-filled HITL program adaptation prompt. */
  onOpenCoachIntervention?: (prompt: string) => void;
  /** Opens Treise coach in the Program context (optional pre-filled prompt). */
  onOpenCoach?: (prompt?: string) => void;
  /** Directly executes and persists an accepted adaptation suggestion across the entire product. */
  onAcceptIntervention?: (intervention: CoachIntervention) => void;
  /** Dismisses an adaptation suggestion and persists dismissal across the entire product. */
  onDismissIntervention?: (intervention: CoachIntervention) => void;
  /** Removes a single accepted program override cleanly. */
  onRemoveProgramOverride?: (overrideId: string) => void;
  /** Clears all accepted program overrides for the current plan. */
  onClearProgramOverrides?: (planId: string) => void;
  /** The last accepted phase-timing change, with one-tap undo. */
  phaseChangeUndo?: { label: string; onUndo: () => void };
}

export const ProgramTab: React.FC<ProgramTabProps> = ({
  profile,
  trainingPlan,
  activities = [],
  onLogActivity,
  workouts,
  biometrics,
  readinessState,
  bodyweightKg,
  exerciseCatalog,
  onUpdateProfile,
  onLaunchWorkoutNumber,
  onUpdateProgram,
  onImportProgram,
  onImportHistory,
  onNotify,
  onDeleteCustomPlan,
  onAddCustomExercise,
  onUpdateCustomExercise,
  onDeleteCustomExercise,
  onUpdatePastWorkout,
  onDeletePastWorkout,
  activeProgramWorkoutNumber,
  onBackToWorkout,
  onOpenCoachIntervention,
  onOpenCoach,
  onAcceptIntervention,
  onDismissIntervention,
  onRemoveProgramOverride,
  onClearProgramOverrides,
  phaseChangeUndo,
}) => {
  const [showCreateExercise, setShowCreateExercise] = useState(false);
  const [editingCustomExercise, setEditingCustomExercise] = useState<ExerciseDefinition | null>(null);
  const [showProgramPicker, setShowProgramPicker] = useState(false);
  const [importModalMode, setImportModalMode] = useState<ImportModalMode | null>(null);
  const [inspectedExerciseId, setInspectedExerciseId] = useState<string | null>(null);
  const customExercises = useMemo(
    () => exerciseCatalog.filter((ex) => isCustomExercise(ex)),
    [exerciseCatalog]
  );
  const inspectedExercise = useMemo(() => {
    if (!inspectedExerciseId) return null;
    return buildInspectExerciseSession({
      exerciseId: inspectedExerciseId,
      exerciseCatalog,
      workouts,
    });
  }, [inspectedExerciseId, exerciseCatalog, workouts]);
  const changeProgram = (newProg: ProgramSplitType) => {
    if (onUpdateProgram) {
      onUpdateProgram(newProg);
    } else {
      onUpdateProfile({ programType: newProg });
    }
  };

  const headerMenu = (
    <ProgramHeaderMenu
      onOpenImportSpreadsheet={() => setImportModalMode('spreadsheet')}
      onOpenImportHistory={onImportHistory ? () => setImportModalMode('history') : undefined}
      onOpenChangeProgram={() => setShowProgramPicker(true)}
      onOpenCreateExercise={() => {
        setEditingCustomExercise(null);
        setShowCreateExercise(true);
      }}
    />
  );

  return (
    <div className="wk -mx-4 px-4 pb-28">
      {/* Every athlete is on a plan (older split programs move to the starter plan on load). */}
      <ProgramPlanView
          trainingPlan={trainingPlan}
          activities={activities}
          onLogActivity={onLogActivity}
          workouts={workouts}
          biometrics={biometrics}
          profile={profile}
          exerciseCatalog={exerciseCatalog}
          readinessState={readinessState}
          bodyweightKg={bodyweightKg}
          activeProgramWorkoutNumber={activeProgramWorkoutNumber}
          onLaunchWorkoutNumber={onLaunchWorkoutNumber}
          onBackToWorkout={onBackToWorkout}
          onOpenCoachIntervention={onOpenCoachIntervention}
          onOpenCoach={onOpenCoach}
          onAcceptIntervention={onAcceptIntervention}
          onDismissIntervention={onDismissIntervention}
          onRemoveProgramOverride={onRemoveProgramOverride}
          onClearProgramOverrides={onClearProgramOverrides}
          phaseChangeUndo={phaseChangeUndo}
          onUpdatePastWorkout={onUpdatePastWorkout}
          onDeletePastWorkout={onDeletePastWorkout}
          headerAction={headerMenu}
        />
      {customExercises.length > 0 && (
        <section
          aria-label="Custom exercises"
          className="wk-card flex flex-col gap-3 mt-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="wk-h1">Custom exercises</h2>
              <p className="wk-caption mt-1">
                {customExercises.length} {customExercises.length === 1 ? 'exercise' : 'exercises'} added by you
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setEditingCustomExercise(null);
                setShowCreateExercise(true);
              }}
              className="wk-btn-secondary min-h-[44px] inline-flex items-center gap-1 shrink-0"
            >
              <Plus className="w-4 h-4 stroke-[2]" aria-hidden="true" />
              <span>New</span>
            </button>
          </div>
          <ul className="flex flex-col gap-2">
            {customExercises.map((ex) => (
              <li
                key={ex.id}
                className="wk-raised flex items-center justify-between gap-2"
              >
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    setInspectedExerciseId(ex.id);
                  }}
                  aria-label={`Open details for ${formatSentenceCase(ex.name)}`}
                  className="min-w-0 flex-1 min-h-[44px] text-left"
                >
                  <div className="wk-subhead truncate">{formatSentenceCase(ex.name)}</div>
                  <div className="wk-caption mt-1">
                    {ex.primaryMuscle} • {ex.equipment.replace('_', ' ')} • {ex.defaultRepRange[0]}–{ex.defaultRepRange[1]} reps
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    setEditingCustomExercise(ex);
                    setShowCreateExercise(true);
                  }}
                  aria-label={`Edit ${formatSentenceCase(ex.name)}`}
                  className="wk-btn-secondary min-h-[44px] px-3 inline-flex items-center gap-1 shrink-0"
                >
                  <Pencil className="w-4 h-4 stroke-[2]" aria-hidden="true" />
                  <span>Edit</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Custom Exercise Modal (Add / Edit / Delete) */}
      {showCreateExercise && (
        <CustomExerciseModal
          existingExercise={editingCustomExercise ?? undefined}
          onAddExercise={onAddCustomExercise}
          onUpdateExercise={onUpdateCustomExercise}
          onDeleteExercise={onDeleteCustomExercise}
          onClose={() => {
            setShowCreateExercise(false);
            setEditingCustomExercise(null);
          }}
        />
      )}

      {/* Switch Program Modal */}
      {showProgramPicker && (
        <ProgramPickerModal
          programType={profile.programType || 'starter_6wk'}
          includeMusclePlan={canUseMusclePlan(profile.email) || profile.programType === 'muscle_building_6wk'}
          customPlans={profile.customPlans}
          onChangeProgram={changeProgram}
          onDeleteCustomPlan={onDeleteCustomPlan}
          onClose={() => setShowProgramPicker(false)}
        />
      )}

      {/* Import Training Program / Import Training History Modal */}
      {importModalMode !== null && (onImportProgram || onImportHistory) && (
        <ImportProgramModal
          exerciseCatalog={exerciseCatalog}
          bodyweightKg={bodyweightKg}
          initialMode={importModalMode}
          onImport={onImportProgram}
          onImportHistory={onImportHistory}
          onNotify={onNotify}
          onClose={() => setImportModalMode(null)}
        />
      )}

      {inspectedExercise && (
        <ExerciseDetailModal
          exercise={inspectedExercise.exercise}
          exerciseDef={inspectedExercise.exerciseDef}
          exerciseCatalog={exerciseCatalog}
          workouts={workouts}
          biometrics={biometrics}
          bodyweightKg={bodyweightKg}
          goalPhase={profile.goalPhase}
          readinessState={readinessState}
          onAcceptIntervention={onAcceptIntervention}
          onDismissIntervention={onDismissIntervention}
          onAskCoach={
            onOpenCoachIntervention
              ? () =>
                  onOpenCoachIntervention(
                    `Review my progress and form cues for ${inspectedExercise.exercise.name}`
                  )
              : undefined
          }
          onClose={() => setInspectedExerciseId(null)}
        />
      )}
    </div>
  );
};
