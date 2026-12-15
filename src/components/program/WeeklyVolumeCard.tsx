import React, { useMemo } from 'react';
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
import { CoachSummaryText } from '../common/CoachSummaryText';
import { ObjectRow } from '../common/ObjectRow';
import { CardDrillInButton } from '../common/Header';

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
  /** Short on days (H1-19): the workouts that don't fit this week and the sets they give each muscle, for line 2. */
  without?: { names: string[]; sets: Record<string, number> };
  /** The plan week's lifting workouts still to do (0 once the week is done). */
  workoutsLeft?: number;
  className?: string;
}

interface WeeklyVolumeSummaryProps extends WeeklyVolumeCardProps {
  /** Opens the muscle-by-muscle page (a drill-in). */
  onOpen?: () => void;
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

/** The muscles shown: on a plan, those this week trains; off one, every muscle. Too few first, then most sets first. */
function useWeekMuscles({ workouts, exerciseCatalog, goalPhase = 'Lean Bulk', experienceLevel, planWeek }: WeeklyVolumeCardProps) {
  const allMuscles = useMemo(
    () => buildProgramWeeklyMuscleVolumes({ workouts, exerciseCatalog, goalPhase, experienceLevel, planWeek }),
    [workouts, exerciseCatalog, goalPhase, experienceLevel, planWeek]
  );
  return useMemo(() => {
    const shown = planWeek ? allMuscles.filter((m) => (m.planned ?? 0) > 0) : [...allMuscles];
    const short = (m: ExerciseWeeklyMuscleVolume) => (weekMuscleZone(m) === 'too_few' ? 0 : 1);
    return shown.sort((a, b) => short(a) - short(b) || weekMuscleSets(b) - weekMuscleSets(a));
  }, [allMuscles, planWeek]);
}

/**
 * Weekly hard sets, a section of the This week card (H1-11; named to match the Main goal card, H1-19). The point of the sets: enough of them each week is what
 * makes a muscle grow (or, losing fat, keeps it). Line 1 says which muscles get enough (weeklyMuscleSummary); line 2
 * shows only when the week is short on days: what the workouts that don't fit would cost. The arrow opens each muscle on its own page (WeeklyVolumeDetail).
 */
export const WeeklyVolumeCard: React.FC<WeeklyVolumeSummaryProps> = (props) => {
  const { planWeek, without, workoutsLeft, onOpen, className = '' } = props;
  const muscles = useWeekMuscles(props);
  const lines = weeklyMuscleSummary(muscles, { lighterWeek: planWeek?.blockPhase === 'realisation', without, workoutsLeft });
  return (
    <section
      aria-labelledby="program-weekly-volume-title"
      className={`flex flex-col gap-2 pt-4 border-t ${className}`.trim()}
      style={{ borderColor: 'var(--color-border-subtle)' }}
    >
      <div className="flex items-center justify-between gap-2">
        <h3 id="program-weekly-volume-title" className="wk-label">
          Weekly hard sets
        </h3>
        {onOpen && muscles.length > 0 && (
          <CardDrillInButton onClick={onOpen} label={`Weekly hard sets. Open each of the ${muscles.length} muscles`} />
        )}
      </div>
      <CoachSummaryText text={lines.join('\n')} splitBy="lines" swapKey={`muscles-${lines.join('-')}`} />
    </section>
  );
};

/**
 * The Weekly hard sets page: each muscle as a flat object row (name, what its sets do, the week's sets on the right)
 * with a scale under it (too few · enough · most growth) and a tick at the week's sets. Muscles with too few first.
 */
export const WeeklyVolumeDetail: React.FC<WeeklyVolumeCardProps> = (props) => {
  const { planWeek, without, workoutsLeft, className = '' } = props;
  const muscles = useWeekMuscles(props);
  const lines = weeklyMuscleSummary(muscles, { lighterWeek: planWeek?.blockPhase === 'realisation', without, workoutsLeft });
  const words = muscleZoneWords(muscles.find((m) => m.scale)?.scale?.aim ?? 'grow');
  const onPlan = Boolean(planWeek);
  return (
    <section aria-label="Weekly hard sets per muscle" className={`wk-card flex flex-col gap-2 ${className}`.trim()}>
      <CoachSummaryText text={lines.join('\n')} splitBy="lines" swapKey={`muscles-${lines.join('-')}`} />
      {muscles.length > 0 && (
        <>
          <p className="wk-zone-key wk-caption" aria-hidden="true">
            {KEY_ZONES.map((z) => (
              <span key={z} className="wk-zone-key-item">
                <span className={`wk-zone ${ZONE_CLASS[z]}`} />
                {z === 'too_few' ? 'Too few' : words[z]}
              </span>
            ))}
          </p>
          <ul className="wk-object-rows" aria-label="Weekly hard sets per muscle">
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
    </section>
  );
};
