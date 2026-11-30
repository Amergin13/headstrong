import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { ExerciseDefinition, ExperienceLevel, GoalPhase, WorkoutSession } from '../../engine/types';
import { buildProgramWeeklyMuscleVolumes, ExerciseWeeklyMuscleVolume } from '../../services/exerciseDetails';
import { PlanWeekVolume } from '../../services/storage';
import { GOAL_DISPLAY_NAME } from '../../utils/goalNames';
import { triggerHaptic } from '../../utils/haptics';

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
  /** Render as a section inside another card (the Program page's This week card), not a card of its own. */
  embedded?: boolean;
  className?: string;
}

const DEFAULT_EMPTY_KEYS = new Set(['Chest', 'Back', 'Quads', 'Hamstrings']);
/** Muscles shown before "Show all" in the plan-week view. */
const PLAN_WEEK_VISIBLE = 5;

export const WeeklyVolumeCard: React.FC<WeeklyVolumeCardProps> = ({
  workouts,
  exerciseCatalog,
  goalPhase = 'Lean Bulk',
  experienceLevel,
  planWeek,
  embedded = false,
  className = '',
}) => {
  const [cardOpen, setCardOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [expandedKey, setExpandedKey] = useState<string | null>(null);

  const allMuscles = useMemo(
    () => buildProgramWeeklyMuscleVolumes({ workouts, exerciseCatalog, goalPhase, experienceLevel, planWeek }),
    [workouts, exerciseCatalog, goalPhase, experienceLevel, planWeek]
  );

  const trainedMuscles = useMemo(
    () => allMuscles.filter((m) => m.total > 0).sort((a, b) => b.total - a.total),
    [allMuscles]
  );
  // On a plan: the muscles this week trains, most planned sets first.
  const plannedMuscles = useMemo(
    () => allMuscles.filter((m) => (m.planned ?? 0) > 0 || m.total > 0).sort((a, b) => (b.planned ?? 0) - (a.planned ?? 0) || b.total - a.total),
    [allMuscles]
  );

  const visibleMuscles: ExerciseWeeklyMuscleVolume[] = useMemo(() => {
    if (showAll) return planWeek ? plannedMuscles : allMuscles;
    if (planWeek) return plannedMuscles.slice(0, PLAN_WEEK_VISIBLE);
    if (trainedMuscles.length > 0) return trainedMuscles.slice(0, 6);
    return allMuscles.filter((m) => DEFAULT_EMPTY_KEYS.has(m.muscleKey));
  }, [showAll, planWeek, plannedMuscles, allMuscles, trainedMuscles]);

  const listLength = planWeek ? plannedMuscles.length : allMuscles.length;
  const hiddenCount = listLength - visibleMuscles.length;
  const goalName = GOAL_DISPLAY_NAME[goalPhase] ?? 'Build Muscle';
  const lighterWeek = planWeek?.blockPhase === 'realisation';
  const summarySubtitle = planWeek
    ? `Week ${planWeek.week}: sets logged of the sets planned`
    : trainedMuscles.length > 0
    ? `${goalName} · ${trainedMuscles.length}/${allMuscles.length} muscles trained in the last 7 days`
    : `${goalName} · hard sets in the last 7 days`;

  const rows = (
    <>
      {lighterWeek && <p className="wk-caption">A deload week: fewer sets on purpose. Back to normal next week.</p>}
      <ul className="flex flex-col gap-2">
        {visibleMuscles.map((item) => {
          const isExpanded = expandedKey === item.muscleKey;
          const planned = item.planned;
          const target = planned !== undefined ? Math.max(1, planned) : Math.max(1, item.targetMax);
          const pct = Math.min(100, Math.round((item.total / target) * 100));
          const onTarget = planned !== undefined ? planned > 0 && item.total >= planned : item.total >= item.targetMin && item.total <= item.targetMax;
          const figure = planned !== undefined ? `${item.total} of ${planned}` : `${item.total} of ${item.targetMin}–${item.targetMax}`;
          const spoken =
            planned !== undefined
              ? `${item.muscleName}: ${item.total} of ${planned} planned sets this week. Tap for the usual range.`
              : `${item.muscleName}: ${item.total} of ${item.targetMin} to ${item.targetMax} hard sets in the last 7 days. Tap for the breakdown.`;
          return (
            <li key={item.muscleKey}>
              <button
                type="button"
                aria-expanded={isExpanded}
                aria-label={spoken}
                onClick={() => {
                  triggerHaptic('light');
                  setExpandedKey((prev) => (prev === item.muscleKey ? null : item.muscleKey));
                }}
                className="w-full text-left rounded-xl px-3 py-2 border min-h-[44px] flex flex-col justify-center gap-2 transition-colors"
                style={{
                  background: 'var(--wk-raised)',
                  borderColor: onTarget ? 'rgb(var(--color-accent-primary-rgb) / 0.35)' : 'var(--color-border-subtle)',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="wk-subhead" style={{ color: 'var(--color-text-primary)' }}>
                    {item.muscleName}
                  </span>
                  <span
                    className="wk-meta-title tabular-nums"
                    style={{ color: onTarget ? 'var(--color-status-positive)' : 'var(--color-text-primary)' }}
                  >
                    {figure}
                  </span>
                </div>
                <div className="wk-bar" aria-hidden="true">
                  <div style={{ width: `${pct}%` }} />
                </div>
                {isExpanded && (
                  <div className="flex flex-col gap-1 pt-2 border-t" style={{ borderColor: 'var(--color-border-subtle)' }}>
                    <span className="wk-caption tabular-nums" style={{ color: 'var(--color-text-primary)' }}>
                      {item.direct} direct + {item.fractional} from exercises where it helps (they count half)
                    </span>
                    <span className="wk-caption" style={{ color: 'var(--wk-muted)' }}>
                      Usual range for {goalName}: {item.targetMin}–{item.targetMax} sets a week
                    </span>
                  </div>
                )}
              </button>
            </li>
          );
        })}
      </ul>

      {(hiddenCount > 0 || showAll) && (
        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            setShowAll((prev) => !prev);
          }}
          className="wk-btn-secondary w-full min-h-[44px] inline-flex items-center justify-center gap-2"
        >
          {showAll ? (
            <>
              <span>Show fewer muscles</span>
              <ChevronUp className="w-4 h-4" aria-hidden="true" />
            </>
          ) : (
            <>
              <span>Show all {listLength} muscles</span>
              <ChevronDown className="w-4 h-4" aria-hidden="true" />
            </>
          )}
        </button>
      )}
    </>
  );

  // Inside the This week card: one line for the week's sets (logged of planned), each muscle one tap away.
  if (embedded) {
    // Whole sets in the summary (helping muscles count half, so the per-muscle rows can show halves).
    const fmtSets = (n: number) => `${Math.round(n)}`;
    const loggedTotal = planWeek
      ? plannedMuscles.reduce((t, m) => t + m.total, 0)
      : trainedMuscles.reduce((t, m) => t + m.total, 0);
    const plannedTotal = planWeek ? plannedMuscles.reduce((t, m) => t + (m.planned ?? 0), 0) : 0;
    const figure = planWeek ? `${fmtSets(loggedTotal)} of ${fmtSets(plannedTotal)}` : `${trainedMuscles.length} muscles`;
    const pct = planWeek && plannedTotal > 0 ? Math.min(100, Math.round((loggedTotal / plannedTotal) * 100)) : 0;
    return (
      <section aria-labelledby="program-weekly-volume-title" className={`flex flex-col gap-3 pt-4 border-t ${className}`.trim()} style={{ borderColor: 'var(--color-border-subtle)' }}>
        <button
          type="button"
          aria-expanded={cardOpen}
          aria-label={
            planWeek
              ? `Sets per muscle: ${fmtSets(loggedTotal)} of ${fmtSets(plannedTotal)} planned sets this week. ${cardOpen ? 'Hide' : 'Show'} each muscle`
              : `Sets per muscle: ${trainedMuscles.length} muscles trained in the last 7 days. ${cardOpen ? 'Hide' : 'Show'} each muscle`
          }
          onClick={() => {
            triggerHaptic('light');
            setCardOpen((prev) => !prev);
          }}
          className="w-full text-left flex items-center min-h-[44px]"
        >
          <span className="flex items-center justify-between gap-2 w-full">
            <span id="program-weekly-volume-title" className="wk-label">
              Sets per muscle
            </span>
            <span className="flex items-center gap-2 shrink-0">
              <span className="wk-meta-title tabular-nums" style={{ color: 'var(--color-text-primary)' }}>
                {figure}
              </span>
              <span className="wk-caption">{planWeek ? 'planned' : 'last 7 days'}</span>
              {cardOpen ? (
                <ChevronUp className="w-4 h-4" style={{ color: 'var(--color-text-secondary)' }} aria-hidden="true" />
              ) : (
                <ChevronDown className="w-4 h-4" style={{ color: 'var(--color-text-secondary)' }} aria-hidden="true" />
              )}
            </span>
          </span>
        </button>
        {planWeek && (
          <div className="wk-bar -mt-2" aria-hidden="true">
            <div style={{ width: `${pct}%` }} />
          </div>
        )}
        {cardOpen && rows}
      </section>
    );
  }

  return (
    <section aria-labelledby="program-weekly-volume-title" className={`wk-card flex flex-col gap-3 ${className}`.trim()}>
      <button
        type="button"
        aria-expanded={cardOpen}
        onClick={() => {
          triggerHaptic('light');
          setCardOpen((prev) => !prev);
        }}
        className="w-full text-left flex items-center justify-between gap-3 min-h-[44px]"
      >
        <div className="min-w-0">
          <h2 id="program-weekly-volume-title" className="wk-h1">
            Sets per muscle
          </h2>
          <p className="wk-caption mt-1">{summarySubtitle}</p>
        </div>
        {cardOpen ? (
          <ChevronUp className="w-5 h-5 shrink-0" style={{ color: 'var(--color-text-secondary)' }} aria-hidden="true" />
        ) : (
          <ChevronDown className="w-5 h-5 shrink-0" style={{ color: 'var(--color-text-secondary)' }} aria-hidden="true" />
        )}
      </button>
      {cardOpen && rows}
    </section>
  );
};
