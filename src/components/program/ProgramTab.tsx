import { AthleteKnowledgeGraph } from '../../engine/knowledgeGraph';
import React, { useState } from 'react';
import {
  BiometricLog,
  CustomPlanId,
  ExerciseDefinition,
  ReadinessState,
  WorkoutSession,
  ProgramSplitType,
  UserProfile,
} from '../../engine/types';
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
import '../../services/deviceModels';

interface ProgramTabProps {
  profile: UserProfile;
  /** The athlete's 6-week plan (see resolveActivePlan). */
  trainingPlan: TrainingPlan;
  /** Active days (rides, runs, walks, classes) for the plan's weekly active day. */
  activities?: ActivityLog[];
  /** The athlete's knowledge graph, built once in App.tsx; the component builds its own only when rendered alone (embed, design system). */
  knowledgeGraph?: AthleteKnowledgeGraph;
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
  onUpdatePastWorkout?: (updated: WorkoutSession) => void;
  onDeletePastWorkout?: (workoutId: string) => void;
  activeProgramWorkoutNumber?: number;
  /** True once a set is logged in the workout on the Workout tab (another workout can't replace it). */
  activeWorkoutInProgress?: boolean;
  onBackToWorkout?: () => void;
  /** Opens Treise coach with a pre-filled HITL program adaptation prompt. */
  onOpenCoachIntervention?: (prompt: string) => void;
  /** Goes up when the Sunday reminder opens the Week in review. */
  weekInReviewRequest?: number;
  onWeekInReviewOpened?: () => void;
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
  /** Opens weight logging on Progress (a goal sign not measured yet). */
  onLogWeight?: () => void;
  /** Opens waist logging on Progress. */
  onLogWaist?: () => void;
  /** Opens the training-day picker (Goal settings on Progress). */
  onPickTrainingDays?: () => void;
  /** Opens the main goal's drill-in on Progress. */
  onOpenMainGoal?: () => void;
}

export const ProgramTab: React.FC<ProgramTabProps> = ({
  profile,
  trainingPlan,
  activities = [],
  knowledgeGraph,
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
  onUpdatePastWorkout,
  onDeletePastWorkout,
  activeProgramWorkoutNumber,
  activeWorkoutInProgress,
  onBackToWorkout,
  onOpenCoachIntervention,
  weekInReviewRequest,
  onWeekInReviewOpened,
  onAcceptIntervention,
  onDismissIntervention,
  onRemoveProgramOverride,
  onClearProgramOverrides,
  phaseChangeUndo,
  onLogWeight,
  onLogWaist,
  onPickTrainingDays,
  onOpenMainGoal,
}) => {
  const [showCreateExercise, setShowCreateExercise] = useState(false);
  const [showProgramPicker, setShowProgramPicker] = useState(false);
  const [importModalMode, setImportModalMode] = useState<ImportModalMode | null>(null);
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
      onOpenCreateExercise={() => setShowCreateExercise(true)}
    />
  );

  return (
    <div className="wk -mx-4 px-4 pb-28">
      {/* Every athlete is on a plan (older split programs move to the starter plan on load). */}
      <ProgramPlanView
          knowledgeGraph={knowledgeGraph}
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
          activeWorkoutInProgress={activeWorkoutInProgress}
          onLaunchWorkoutNumber={onLaunchWorkoutNumber}
          onBackToWorkout={onBackToWorkout}
          onOpenCoachIntervention={onOpenCoachIntervention}
          weekInReviewRequest={weekInReviewRequest}
          onWeekInReviewOpened={onWeekInReviewOpened}
          onAcceptIntervention={onAcceptIntervention}
          onDismissIntervention={onDismissIntervention}
          onRemoveProgramOverride={onRemoveProgramOverride}
          onClearProgramOverrides={onClearProgramOverrides}
          phaseChangeUndo={phaseChangeUndo}
          onUpdatePastWorkout={onUpdatePastWorkout}
          onDeletePastWorkout={onDeletePastWorkout}
          headerAction={headerMenu}
          onLogWeight={onLogWeight}
          onLogWaist={onLogWaist}
          onPickTrainingDays={onPickTrainingDays}
          onOpenMainGoal={onOpenMainGoal}
          onSetTrainingDays={(days) => onUpdateProfile({ habitAnchor: { ...profile.habitAnchor, preferredDays: days } })}
          onSetWeekDayChanges={(changes) => onUpdateProfile({ weekDayChanges: changes })}
        />
      {/* Add a custom exercise (from the header menu). */}
      {showCreateExercise && (
        <CustomExerciseModal onAddExercise={onAddCustomExercise} onClose={() => setShowCreateExercise(false)} />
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

    </div>
  );
};
