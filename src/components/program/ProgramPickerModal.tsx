import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { CustomPlanId, PlanId, ProgramSplitType, SavedTrainingPlan } from '../../engine/types';
import { triggerHaptic } from '../../utils/haptics';
import { formatSentenceCase } from '../../utils/typography';
import { getPlanById } from '../../engine/trainingPlans';
import { HeaderActionButton } from '../common/Header';

interface ProgramPickerModalProps {
  programType: ProgramSplitType;
  /** Show the 24-workout muscle plan (owner's account only). */
  includeMusclePlan?: boolean;
  /** User-imported or saved custom programs. */
  customPlans?: SavedTrainingPlan[];
  onChangeProgram?: (program: ProgramSplitType) => void;
  onDeleteCustomPlan?: (planId: CustomPlanId) => void;
  onClose: () => void;
}

/** Built-in Treise plans. Everyone: the two starter layouts. The owner's account: the muscle plan too. */
const PLAN_OPTIONS: { id: ProgramSplitType; title: string; frequency: string; detail: string; ownerOnly?: boolean }[] = [
  {
    id: 'starter_2day',
    title: 'Lift 2 days',
    frequency: '2 full-body workouts a week',
    detail: 'Every muscle in both workouts, so each is trained twice a week.',
  },
  {
    id: 'starter_6wk',
    title: 'Lift 3 days + 1 active day',
    frequency: '3 full-body workouts and 1 ride, run, walk or class a week',
    detail: 'Every major muscle in each workout, plus a day of anything active.',
  },
  {
    id: 'starter_4day',
    title: 'Lift 4 days',
    frequency: '4 shorter upper and lower body workouts a week',
    detail: 'The same weekly sets for each muscle, spread over 4 shorter workouts.',
  },
  {
    id: 'muscle_building_6wk',
    title: '6-week muscle program',
    frequency: '4 workouts a week • 24 workouts',
    detail: 'Supersets, then rest-pause and drop sets, then giant sets, with a weekly leg day.',
    ownerOnly: true,
  },
];

/** Lets the athlete change between Treise plans and any imported spreadsheet programs. */
export const ProgramPickerModal: React.FC<ProgramPickerModalProps> = ({
  programType,
  includeMusclePlan = false,
  customPlans = [],
  onChangeProgram,
  onDeleteCustomPlan,
  onClose,
}) => {
  /** The imported program being removed: it can't be brought back, so it is asked first. */
  const [confirmingRemove, setConfirmingRemove] = useState<string | null>(null);
  const customOptions = customPlans.map((p) => ({
    id: p.id as ProgramSplitType,
    customId: p.id,
    title: p.name,
    frequency: `${p.workoutsPerWeek} workouts a week • ${p.templates.length} workouts`,
    detail:
      p.phases.length > 0
        ? `${p.phases.map((ph) => ph.name).join(' · ')}. Imported from spreadsheet.`
        : p.subtitle || 'Saved custom program.',
    sessionCount: p.templates.length,
    isCustom: true,
  }));

  const builtInOptions = PLAN_OPTIONS.filter(
    (opt) => includeMusclePlan || !opt.ownerOnly || programType === opt.id
  ).map((opt) => ({
    ...opt,
    // The program's own length (12 workouts on 2 days, 24 on 3 or 4), never a fixed number.
    sessionCount: getPlanById(opt.id as PlanId).templates.length,
    isCustom: false,
    customId: undefined as CustomPlanId | undefined,
  }));

  const allOptions = [...customOptions, ...builtInOptions];

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Change program"
      className="wk fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm"
      style={{ background: 'var(--color-bg-scrim)' }}
    >
      <div className="wk-card wk-sheet w-full max-w-lg max-h-[90vh] shadow-2xl flex flex-col overflow-hidden">
        <div className="wk-sheet-header">
          <div className="wk-card-header">
            <h3 className="wk-h1 min-w-0">Change program</h3>
            <HeaderActionButton icon={X} label="Close program picker" onClick={() => onClose()} />
          </div>
        </div>
        <div className="wk-sheet-body">
          <p className="wk-body">Each program keeps its own place. Your training history always stays with you.</p>

        <div className="flex flex-col gap-3">
          {allOptions.map((opt) => {
            const isCurrent = programType === opt.id;
            return (
              <div
                key={opt.id}
                className="pt-3"
                style={{ borderTop: '1px solid var(--color-border-subtle)' }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="wk-subhead">
                      {formatSentenceCase(opt.title)}
                    </div>
                    <p className="wk-caption mt-1">
                      {opt.frequency}
                    </p>
                  </div>
                  <span
                    className="wk-pill shrink-0"
                    style={
                      isCurrent
                        ? {
                            background: 'var(--color-state-selected-soft)',
                            color: 'var(--color-text-primary)',
                            borderColor: 'var(--color-state-selected)',
                          }
                        : undefined
                    }
                  >
                    {isCurrent ? 'Current' : `${opt.sessionCount} workouts`}
                  </span>
                </div>

                <p className="wk-body mt-2 max-w-prose">
                  {opt.detail}
                </p>

                <div className="flex flex-wrap items-center gap-2 mt-3">
                  {!isCurrent && onChangeProgram && (
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('medium');
                        onChangeProgram(opt.id);
                        onClose();
                      }}
                      className="wk-button flex-1"
                      style={{
                        background: 'var(--color-action-primary-bg)',
                        color: 'var(--color-action-primary-fg)',
                      }}
                    >
                      Switch to {opt.title}
                    </button>
                  )}
                  {opt.isCustom && opt.customId && !isCurrent && onDeleteCustomPlan && confirmingRemove !== opt.customId && (
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        setConfirmingRemove(opt.customId!);
                      }}
                      className="wk-btn-secondary"
                    >
                      Remove
                    </button>
                  )}
                </div>
                {opt.isCustom && opt.customId && confirmingRemove === opt.customId && onDeleteCustomPlan && (
                  <div className="mt-3 flex flex-col gap-3">
                    <p className="wk-caption" style={{ color: 'var(--color-text-primary)' }}>
                      Remove {opt.title}? You would need its file to import it again. Workouts you logged stay.
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <button type="button" onClick={() => setConfirmingRemove(null)} className="wk-btn-secondary w-full justify-center">
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic('medium');
                          onDeleteCustomPlan(opt.customId!);
                          setConfirmingRemove(null);
                        }}
                        className="wk-button w-full"
                        style={{ background: 'var(--color-action-destructive-bg)', color: 'var(--color-action-destructive-fg)' }}
                      >
                        Remove program
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
