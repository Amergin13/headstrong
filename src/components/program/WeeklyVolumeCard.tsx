import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { ExerciseDefinition, ExperienceLevel, GoalPhase, WorkoutSession } from '../../engine/types';
import type { MuscleVolumeZone } from '../../engine/hypertrophyVolume';
import {
  buildProgramWeeklyMuscleVolumes,
  ExerciseWeeklyMuscleVolume,
  formatMuscleSets,
  muscleZoneLine,
  muscleZoneWords,
  weeklyMuscleSummary,
  weekMuscleSets,
  weekMuscleZone,
} from '../../services/exerciseDetails';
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
   * The plan week (storage.ts activePlanWeekVolume). With it, each muscle is judged on the sets the week
   * prescribes, with the sets logged in this plan week as the fill.
   */
  planWeek?: PlanWeekVolume;
  className?: string;
}

const scalePosition = (v: number, max: number): string => `${Math.round((Math.max(0, Math.min(v, max)) / max) * 1000) / 10}%`;

/**
 * One muscle's week on its scale (muscleVolumeScale): too few · enough · the usual range · past it, with a tick at
 * the week's sets (the sets done so far are counted on the week card above).
 */
const MuscleSetScale: React.FC<{ muscle: ExerciseWeeklyMuscleVolume; label: string }> = ({ muscle, label }) => {
  const scale = muscle.scale;
  if (!scale) return null;
  const sets = weekMuscleSets(muscle);
  const max = Math.max(scale.ceiling, sets);
  return (
    <div className="wk-zone-scale" role="img" aria-label={label}>
      <span className="wk-zone is-too-few" style={{ width: scalePosition(scale.floor, max) }} />
      <span className="wk-zone is-enough" style={{ width: scalePosition(scale.rangeMin - scale.floor, max) }} />
      <span className="wk-zone is-best" style={{ width: scalePosition(scale.rangeMax - scale.rangeMin, max) }} />
      <span className="wk-zone is-beyond" />
      <span className="wk-zone-mark" style={{ left: scalePosition(sets, max) }} />
    </div>
  );
};

const KEY_ZONES: MuscleVolumeZone[] = ['too_few', 'enough', 'best'];
const ZONE_CLASS: Record<MuscleVolumeZone, string> = { too_few: 'is-too-few', enough: 'is-enough', best: 'is-best', beyond: 'is-beyond' };

/**
 * Sets per muscle, a section of the This week card (H1-11). The point of the sets: enough of them each week is what
 * makes a muscle grow (or, losing fat, keeps it). Two lines lead with the answer (weeklyMuscleSummary): how many
 * muscles get enough, and which get too few. Behind one disclosure, each muscle is a flat object row: name, what its
 * sets do, the week's sets on the right, and a scale under it (too few · enough · most growth) with a tick at the
 * week's sets. Muscles with too few come first.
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
  // On a plan: the muscles this week trains. Off one: every muscle. Too few first, then most sets first.
  const muscles = useMemo(() => {
    const shown = planWeek ? allMuscles.filter((m) => (m.planned ?? 0) > 0) : [...allMuscles];
    const short = (m: ExerciseWeeklyMuscleVolume) => (weekMuscleZone(m) === 'too_few' ? 0 : 1);
    return shown.sort((a, b) => short(a) - short(b) || weekMuscleSets(b) - weekMuscleSets(a));
  }, [allMuscles, planWeek]);
  const lines = weeklyMuscleSummary(muscles, { lighterWeek: planWeek?.blockPhase === 'realisation' });
  const words = muscleZoneWords(muscles.find((m) => m.scale)?.scale?.aim ?? 'grow');
  const onPlan = Boolean(planWeek);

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
            <>
              <p className="wk-zone-key wk-caption" aria-hidden="true">
                {KEY_ZONES.map((z) => (
                  <span key={z} className="wk-zone-key-item">
                    <span className={`wk-zone ${ZONE_CLASS[z]}`} />
                    {z === 'too_few' ? 'Too few' : words[z]}
                  </span>
                ))}
              </p>
              <ul className="wk-object-rows" aria-label="Sets per muscle this week">
                {muscles.map((m) => {
                  const sets = weekMuscleSets(m);
                  const line = muscleZoneLine(m);
                  const done = onPlan ? `, ${formatMuscleSets(m.total)} done` : '';
                  return (
                    <ObjectRow
                      key={m.muscleKey}
                      title={m.muscleName}
                      meta={[line]}
                      figure={{ value: formatMuscleSets(sets), unit: sets === 1 ? 'set' : 'sets' }}
                      below={
                        <MuscleSetScale
                          muscle={m}
                          label={`${m.muscleName}: ${formatMuscleSets(sets)} sets ${onPlan ? 'planned' : 'in the last 7 days'}${done}. ${line}.`}
                        />
                      }
                    />
                  );
                })}
              </ul>
            </>
          )}
        </div>
      )}
    </section>
  );
};
