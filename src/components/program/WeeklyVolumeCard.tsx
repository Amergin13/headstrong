import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { ExerciseDefinition, ExperienceLevel, GoalPhase, WorkoutSession } from '../../engine/types';
import { buildProgramWeeklyMuscleVolumes, formatMuscleSets, weeklyMuscleSummary } from '../../services/exerciseDetails';
import { PlanWeekVolume } from '../../services/storage';
import { triggerHaptic } from '../../utils/haptics';
import { CoachSummaryText } from '../common/CoachSummaryText';
import { ObjectRow } from '../common/ObjectRow';

interface WeeklyVolumeCardProps {
  workouts: WorkoutSession[];
  exerciseCatalog: ExerciseDefinition[];
  goalPhase?: GoalPhase;
  /** Weekly-set targets scale with training experience (hypertrophyVolume.ts). */
  experienceLevel?: ExperienceLevel;
  /**
   * The plan week (storage.ts activePlanWeekVolume). With it, each muscle shows the sets logged in
   * this plan week against the sets the week prescribes; the usual range for the goal is context.
   */
  planWeek?: PlanWeekVolume;
  className?: string;
}

/**
 * Sets per muscle, a section of the This week card (H1-11). Two lines lead with the answer (does each muscle get
 * its usual range, and which has the most sets to go: weeklyMuscleSummary); the muscles sit behind one disclosure
 * as flat object rows, the same as every list in the app: name · usual range · direct and helping sets, with
 * "logged of planned" on the right and a tick once done. Helping muscles get half credit (fractional counting).
 */
export const WeeklyVolumeCard: React.FC<WeeklyVolumeCardProps> = ({
  workouts,
  exerciseCatalog,
  goalPhase = 'Lean Bulk',
  experienceLevel,
  planWeek,
  className = '',
}) => {
  const [open, setOpen] = useState(false);
  const allMuscles = useMemo(
    () => buildProgramWeeklyMuscleVolumes({ workouts, exerciseCatalog, goalPhase, experienceLevel, planWeek }),
    [workouts, exerciseCatalog, goalPhase, experienceLevel, planWeek]
  );
  // On a plan: the muscles this week trains, most planned sets first. Off one: every muscle, most sets first.
  const muscles = useMemo(
    () =>
      planWeek
        ? allMuscles
            .filter((m) => (m.planned ?? 0) > 0 || m.total > 0)
            .sort((a, b) => (b.planned ?? 0) - (a.planned ?? 0) || b.total - a.total)
        : [...allMuscles].sort((a, b) => b.total - a.total),
    [allMuscles, planWeek]
  );
  const lines = weeklyMuscleSummary(muscles, { lighterWeek: planWeek?.blockPhase === 'realisation' });

  return (
    <section
      aria-labelledby="program-weekly-volume-title"
      className={`flex flex-col gap-2 pt-4 border-t ${className}`.trim()}
      style={{ borderColor: 'var(--color-border-subtle)' }}
    >
      <h3 id="program-weekly-volume-title" className="wk-label">
        Sets per muscle
      </h3>
      <CoachSummaryText text={lines.join('\n')} splitBy="lines" swapKey={`muscles-${lines[0]}-${lines[1]}`} />
      {muscles.length > 0 && (
        <div className="mt-1 pt-1 border-t" style={{ borderColor: 'var(--color-border-subtle)' }}>
          <button
            type="button"
            aria-expanded={open}
            aria-label={`${muscles.length} muscles. ${open ? 'Hide' : 'Show'} each muscle's sets`}
            onClick={() => {
              triggerHaptic('light');
              setOpen((o) => !o);
            }}
            className="w-full text-left flex items-center justify-between gap-2 min-h-[44px]"
          >
            <span className="wk-label">Muscles</span>
            <span className="flex items-center gap-2 shrink-0">
              <span className="wk-meta-title tabular-nums" style={{ color: 'var(--color-text-primary)' }}>
                {muscles.length}
              </span>
              {open ? (
                <ChevronUp className="w-4 h-4" style={{ color: 'var(--color-text-secondary)' }} aria-hidden="true" />
              ) : (
                <ChevronDown className="w-4 h-4" style={{ color: 'var(--color-text-secondary)' }} aria-hidden="true" />
              )}
            </span>
          </button>
          {open && (
            <ul className="wk-object-rows" aria-label="Sets per muscle this week">
              {muscles.map((m) => {
                const done = m.planned !== undefined && m.planned > 0 && m.total >= m.planned;
                return (
                  <ObjectRow
                    key={m.muscleKey}
                    title={m.muscleName}
                    status={done ? { kind: 'done' } : undefined}
                    meta={[
                      m.planned !== undefined ? `Usual ${m.targetMin}–${m.targetMax}` : undefined,
                      // A muscle that helps in another lift gets half credit for its sets.
                      m.fractional > 0
                        ? m.direct > 0
                          ? `${formatMuscleSets(m.direct)} direct + ${formatMuscleSets(m.fractional)} half credit`
                          : 'All half credit'
                        : undefined,
                    ]}
                    figure={{
                      value: formatMuscleSets(m.total),
                      tail: m.planned !== undefined ? ` of ${m.planned}` : ` of ${m.targetMin}–${m.targetMax}`,
                    }}
                  />
                );
              })}
            </ul>
          )}
        </div>
      )}
    </section>
  );
};
