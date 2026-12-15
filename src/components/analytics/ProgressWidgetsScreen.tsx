import React, { useMemo, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { ExerciseDefinition, ProgressWidgetId, WorkoutSession } from '../../engine/types';
import { ObjectRowList, ToggleRow } from '../common/ObjectRow';
import {
  PROGRESS_WIDGETS,
  exerciseWidgetId,
  labelForProgressWidget,
  parseProgressWidgetId,
} from '../../services/progressWidgets';
import { triggerHaptic } from '../../utils/haptics';
import { isDoneWorkingSet } from '../../engine/sets';

type PickerTab = 'overview' | 'exercises';

interface ProgressWidgetsScreenProps {
  activeWidgets: ProgressWidgetId[];
  exerciseCatalog: ExerciseDefinition[];
  workouts: WorkoutSession[];
  whoopConfigured?: boolean;
  isDefault: boolean;
  onToggle: (id: ProgressWidgetId) => void;
  onReset: () => void;
  onAskCoach?: (prompt?: string) => void;
}

/**
 * Customise which cards and exercise progressions appear on Progress. Changes
 * save straight away and can be reset to defaults in one tap.
 */
export const ProgressWidgetsScreen: React.FC<ProgressWidgetsScreenProps> = ({
  activeWidgets,
  exerciseCatalog,
  workouts,
  whoopConfigured = false,
  isDefault,
  onToggle,
  onReset,
  onAskCoach,
}) => {
  const [tab, setTab] = useState<PickerTab>('overview');
  const [query, setQuery] = useState('');
  const activeSet = new Set(activeWidgets);

  const customPinned = useMemo(
    () => activeWidgets.filter((id) => parseProgressWidgetId(id).kind !== 'core'),
    [activeWidgets]
  );

  // Logged exercises sorted most-recent/most-trained first, then remaining catalog exercises alphabetically.
  const sortedExercises = useMemo(() => {
    const counts = new Map<string, number>();
    for (const w of workouts) {
      if (!w.completed) continue;
      for (const ex of w.exercises) {
        if (ex.sets.some((s) => isDoneWorkingSet(s))) {
          counts.set(ex.exerciseId, (counts.get(ex.exerciseId) ?? 0) + 1);
        }
      }
    }
    const q = query.trim().toLowerCase();
    return [...exerciseCatalog]
      .filter((ex) => {
        if (!q) return true;
        return (
          ex.name.toLowerCase().includes(q) ||
          ex.primaryMuscle.toLowerCase().includes(q) ||
          ex.pillar.toLowerCase().includes(q) ||
          (ex.implementLabel?.toLowerCase().includes(q) ?? false) ||
          (ex.category?.toLowerCase().includes(q) ?? false) ||
          (ex.aliases?.some((a) => a.toLowerCase().includes(q)) ?? false)
        );
      })
      .sort((a, b) => {
        const aPinned = activeSet.has(exerciseWidgetId(a.id)) ? 1 : 0;
        const bPinned = activeSet.has(exerciseWidgetId(b.id)) ? 1 : 0;
        if (aPinned !== bPinned) return bPinned - aPinned;
        const aCount = counts.get(a.id) ?? 0;
        const bCount = counts.get(b.id) ?? 0;
        if (aCount !== bCount) return bCount - aCount;
        return a.name.localeCompare(b.name);
      })
      .map((ex) => ({ ex, sessionsLogged: counts.get(ex.id) ?? 0 }));
  }, [exerciseCatalog, workouts, query, activeWidgets]);

  const overviewWidgets = PROGRESS_WIDGETS.filter((w) => !w.requiresWhoop || whoopConfigured);

  return (
    <>
      <section className="wk-card" aria-label="Progress widgets summary">
        <div className="wk-card-header">
          <h2 className="wk-title">Shown on Progress</h2>
          <span className="wk-pill shrink-0">{activeWidgets.length} active</span>
        </div>
        <p className="wk-body mt-2 max-w-prose">
          Choose the overview cards, and pin any exercise you want to follow.
        </p>
        {onAskCoach && (
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              onAskCoach();
            }}
            className="wk-btn-secondary w-full mt-3 min-h-[44px] inline-flex items-center justify-center gap-2"
          >
            <Sparkles
              className="w-4 h-4 shrink-0"
              style={{ color: 'var(--color-coach-accent)' }}
              strokeWidth={2.2}
              aria-hidden="true"
            />
            <span>Customize widgets with Treise</span>
          </button>
        )}
        {customPinned.length > 0 && (
          <div className="flex flex-wrap gap-2 mt-3">
            {customPinned.map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  onToggle(id);
                }}
                aria-label={`Remove ${labelForProgressWidget(id, exerciseCatalog)} from Progress`}
                className="wk-btn-secondary wk-tap"
                style={{
                  borderColor: 'var(--color-text-primary)',
                }}
              >
                {labelForProgressWidget(id, exerciseCatalog)} ×
              </button>
            ))}
          </div>
        )}
      </section>

      <div className="wk-segments grid grid-cols-2" role="tablist" aria-label="Widget categories">
        {(
          [
            ['overview', 'Overview'],
            ['exercises', 'Exercises'],
          ] as const
        ).map(([id, label]) => {
          const selected = tab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => {
                triggerHaptic('light');
                setTab(id);
              }}
              className={`wk-segment ${selected ? 'is-active' : ''}`}
            >
              {label}
            </button>
          );
        })}
      </div>

      {tab === 'overview' && (
        <>
          <section className="wk-card" aria-label="Overview cards">
            <div className="wk-card-header">
            <h2 className="wk-title">Overview cards</h2>
            </div>
            <ObjectRowList className="mt-3">
              {overviewWidgets.map((widget) => (
                <ToggleRow
                  key={widget.id}
                  title={widget.label}
                  description={widget.description}
                  tag={!widget.defaultEnabled ? 'Optional' : undefined}
                  checked={activeSet.has(widget.id)}
                  onToggle={() => onToggle(widget.id)}
                />
              ))}
            </ObjectRowList>
          </section>

        </>
      )}

      {tab === 'exercises' && (
        <section className="wk-card" aria-label="Exercise progression widgets">
          <div className="wk-card-header">
          <h2 className="wk-title">Exercise progressions</h2>
          </div>
          <p className="wk-caption mt-1">
            Track estimated max or reps over time for any specific lift.
          </p>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search exercises (e.g. bench, curl, squat)"
            aria-label="Search exercises to add"
            className="wk-field mt-3 text-left"
          />
          <ObjectRowList className="mt-2">
            {sortedExercises.length > 0 ? (
              sortedExercises.map(({ ex, sessionsLogged }) => {
                const wid = exerciseWidgetId(ex.id);
                const desc =
                  sessionsLogged > 0
                    ? `${sessionsLogged} ${sessionsLogged === 1 ? 'session' : 'sessions'} logged`
                    : `${ex.primaryMuscle} progression`;
                return (
                  <ToggleRow
                    key={ex.id}
                    title={ex.name}
                    description={desc}
                    tag={sessionsLogged > 0 ? 'Logged' : undefined}
                    checked={activeSet.has(wid)}
                    onToggle={() => onToggle(wid)}
                  />
                );
              })
            ) : (
              <li className="py-3">
                <p className="wk-body">No exercises match &quot;{query}&quot;.</p>
              </li>
            )}
          </ObjectRowList>
        </section>
      )}

      {!isDefault && (
        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            onReset();
          }}
          className="wk-btn-secondary w-full"
        >
          Reset to default widgets
        </button>
      )}
    </>
  );
};
