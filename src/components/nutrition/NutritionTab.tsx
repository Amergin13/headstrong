import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, Check, SlidersHorizontal } from 'lucide-react';
import {
  activityOf,
  buildFoodDay,
  currentTarget,
  describeIncomplete,
  eatSuggestions,
  formatAmount,
  MACROS,
  macroShares,
  mealsGap,
  NUTRIENT_LABEL,
  summarizeMeal,
  uneatSuggestions,
  usesDayKinds,
  type FoodDay,
  type MacroKey,
  type MacroView,
  type MealOnDay,
  type NutritionData,
} from '../../engine/nutrition';
import type { KnownBasis } from '../../engine/energyTargets';
import type { StripDay } from '../../services/sessionSchedule';
import { GOAL_DISPLAY_NAME } from '../../utils/goalNames';
import { useUnits } from '../../utils/unitsContext';
import { formatWorkoutDate, localDateOffset, localDateString } from '../../utils/date';
import { triggerHaptic } from '../../utils/haptics';
import { HeaderActionButton } from '../common/Header';
import { ObjectRow, ObjectRowList } from '../common/ObjectRow';
import { WorkoutPageHeader } from '../train/WorkoutPageHeader';
import { NutritionSheets, type BodyDetails, type NutritionSheet } from './NutritionSheets';

/**
 * Nutrition: the Workout tab's week, the day's calories, its macros, then its meals. One page whether the athlete has
 * targets, a meal plan, both or neither: a number shows its target only when there is one, a planned meal is checked
 * off, and any other meal takes foods picked from the list. Whether a day is a training day comes from Workout.
 * Every figure comes from src/engine/nutrition.ts.
 */
interface NutritionTabProps {
  data: NutritionData;
  onChange: React.Dispatch<React.SetStateAction<NutritionData>>;
  /** The Workout tab's week (workoutWeekFor). */
  week: StripDay[];
  isTrainingDay: (date: string) => boolean;
  /** What targets are worked out from, as far as the athlete has given it. */
  known: KnownBasis;
  /** Height, age or sex typed here belong to the profile. */
  onDetails: (details: BodyDetails) => void;
  /** A meal plan that arrived in the private link, to check before saving. */
  planText?: string;
  onPlanTextUsed: () => void;
}

const whole = (n: number) => Math.round(n).toLocaleString('en-US');
const percentOf = (part: number, all: number) => `${Math.min(100, (part / all) * 100)}%`;

const MACRO_COLOUR: Record<MacroKey, string> = {
  proteinG: 'var(--color-macro-protein)',
  carbsG: 'var(--color-macro-carbs)',
  fatG: 'var(--color-macro-fat)',
};
const MACRO_VIEW_TITLE: Record<MacroView, string> = { eaten: 'Macros eaten', left: 'Macros left', share: 'Share of calories' };

const MacroDot: React.FC<{ macro: MacroKey }> = ({ macro }) => (
  <span className="w-2 h-2 rounded-full shrink-0" style={{ background: MACRO_COLOUR[macro] }} aria-hidden="true" />
);

/** Protein, carbs and fat for the day, in one of three views the button steps through. */
const MacrosCard: React.FC<{ day: FoodDay; view: MacroView; onView: (v: MacroView) => void }> = ({ day, view: saved, onView }) => {
  const { nutrients, eatenCount } = day;
  const targets = Object.fromEntries(MACROS.map((k) => [k, nutrients[k].target])) as Partial<Record<MacroKey, number>>;
  const views: MacroView[] = MACROS.some((k) => targets[k]) ? ['eaten', 'left', 'share'] : ['eaten', 'share'];
  const view = views.includes(saved) ? saved : 'eaten';
  const next = views[(views.indexOf(view) + 1) % views.length];
  const shares = macroShares(Object.fromEntries(MACROS.map((k) => [k, nutrients[k].total])));
  const targetShares = MACROS.every((k) => targets[k]) ? macroShares(targets) : undefined;
  const figure = (k: MacroKey): { value: string; unit?: string; note?: string } => {
    const n = nutrients[k];
    // Nothing eaten says how much of this it has: unknown, never zero.
    const unknown = eatenCount > 0 && n.unknown === eatenCount;
    if (view === 'share') return { value: unknown ? '—' : `${shares[k]}%`, note: targetShares && `target ${targetShares[k]}%` };
    if (view === 'left') return n.left === undefined ? { value: '—' } : { value: whole(Math.abs(n.left)), unit: 'g', note: n.left < 0 ? 'over' : `of ${whole(n.target as number)}` };
    return { value: unknown ? '—' : whole(n.total), unit: 'g', note: n.target === undefined ? undefined : `of ${whole(n.target)}` };
  };
  return (
    <section className="wk-card" aria-labelledby="nutrition-macros">
      <div className="wk-card-header">
        <h2 id="nutrition-macros" className="wk-subhead" aria-live="polite">{MACRO_VIEW_TITLE[view]}</h2>
        <HeaderActionButton icon={ArrowLeftRight} label={`Show ${MACRO_VIEW_TITLE[next].toLowerCase()}`} onClick={() => onView(next)} />
      </div>
      <dl className="grid grid-cols-3 gap-3 mt-3">
        {MACROS.map((k) => {
          const f = figure(k);
          return (
            <div key={k} className="min-w-0">
              <dt className="wk-meta-title flex items-center gap-2">
                <MacroDot macro={k} />
                {NUTRIENT_LABEL[k]}
              </dt>
              <dd className="mt-1">
                <span className="wk-number">{f.value}</span>
                {f.unit && <span className="wk-caption">{` ${f.unit}`}</span>}
                {f.note && <span className="wk-caption block">{f.note}</span>}
                {view !== 'share' && targets[k] !== undefined && (
                  <div className="wk-bar mt-2" aria-hidden="true">
                    <div style={{ width: percentOf(nutrients[k].total, targets[k] as number), background: MACRO_COLOUR[k] }} />
                  </div>
                )}
              </dd>
            </div>
          );
        })}
      </dl>
      {view === 'share' && (
        <div className="wk-bar mt-3 flex gap-[2px]" aria-hidden="true">
          {MACROS.filter((k) => shares[k] > 0).map((k) => (
            <div key={k} style={{ width: `${shares[k]}%`, background: MACRO_COLOUR[k] }} />
          ))}
        </div>
      )}
      {nutrients.fibreG.target !== undefined && (
        <p className="wk-caption mt-3">{`Fibre ${whole(nutrients.fibreG.total)} of ${whole(nutrients.fibreG.target)} g`}</p>
      )}
    </section>
  );
};

export const NutritionTab: React.FC<NutritionTabProps> = ({ data, onChange, week, isTrainingDay, known, onDetails, planText, onPlanTextUsed }) => {
  const units = useUnits();
  const today = localDateString();
  const [date, setDate] = useState(today);
  const [sheets, setSheets] = useState<NutritionSheet[]>([]);
  const [undo, setUndo] = useState<{ label: string; revert: (d: NutritionData) => NutritionData } | null>(null);

  useEffect(() => {
    if (planText) setSheets([{ kind: 'adjust', section: 'plan' }]);
  }, [planText]);

  const kind = isTrainingDay(date) ? 'training' : 'rest';
  const day = useMemo(() => buildFoodDay(data, date, kind), [data, date, kind]);
  const isAhead = date > today;
  const title = date === today ? 'Today' : date === localDateOffset(-1) ? 'Yesterday' : date === localDateOffset(1) ? 'Tomorrow' : formatWorkoutDate(date);

  const kcal = day.nutrients.kcal;
  const basis = currentTarget(data)?.basis;
  const gap = date === today ? mealsGap(data, kind) : undefined;
  const isSetUp = data.targets.length > 0 || data.meals.some((m) => m.suggestions.length > 0);
  const caption = [
    usesDayKinds(data) && (kind === 'training' ? 'Training day' : 'Rest day'),
    kcal.target !== undefined && basis && date === today && `Set for ${GOAL_DISPLAY_NAME[basis.goal]} at ${units.formatPrecise(basis.weightKg)}`,
  ].filter(Boolean);

  const toggleMeal = (m: MealOnDay, isDone: boolean) => {
    setUndo(null);
    if (!isDone) {
      onChange((d) => eatSuggestions(d, date, m.meal, m.toAdd).data);
      return;
    }
    const before = data.entries;
    onChange((d) => uneatSuggestions(d, m));
    setUndo({ label: `${m.meal.name} unchecked`, revert: (d) => ({ ...d, entries: before }) });
  };

  const mealCard = (m: MealOnDay) => {
    const s = summarizeMeal(m, data);
    // An amount never breaks across lines ("150 g").
    const foods = s.items.map((i) => `${i.name} ${formatAmount(i.amount, i.unit)}`.replace(/ (\d+ g|\d+ ml|× \d+)$/, (t) => t.replace(/ /g, '\u00a0')));
    const name = m.meal.name;
    const pick = () => setSheets([{ kind: 'pick', mealId: m.meal.id }]);
    return (
      <li key={m.meal.id} className="wk-card" style={{ paddingBlock: 'var(--space-1)' }}>
        <ObjectRowList>
          <ObjectRow
            title={name}
            figure={s.numbers.kcal === undefined ? undefined : { value: whole(s.numbers.kcal), unit: 'kcal' }}
            onOpen={isAhead ? undefined : () => {
              setUndo(null);
              setSheets([{ kind: 'meal', mealId: m.meal.id }]);
            }}
            ariaLabel={`Open ${name}: ${foods.length ? foods.join(', ') : 'nothing logged'}`}
            action={
              isAhead ? undefined : s.isPlanned ? (
                <HeaderActionButton
                  icon={Check}
                  label={s.isDone ? `${name} eaten` : `Mark ${name} as eaten`}
                  aria-pressed={s.isDone}
                  className="is-check"
                  onClick={() => toggleMeal(m, s.isDone)}
                />
              ) : (
                <button type="button" className="wk-btn-secondary shrink-0" aria-label={`Log ${name}`} onClick={() => { triggerHaptic('light'); pick(); }}>
                  Log
                </button>
              )
            }
            below={
              s.items.length > 0 && (
                <div className="pb-3 flex flex-col gap-2">
                  <p className="wk-caption">{foods.join(' · ')}</p>
                  <p className="wk-caption flex flex-wrap gap-x-4 gap-y-1">
                    {MACROS.map((k) => (
                      <span key={k} className="flex items-center gap-2 whitespace-nowrap">
                        <MacroDot macro={k} />
                        {`${NUTRIENT_LABEL[k]} ${s.numbers[k] === undefined ? '—' : `${whole(s.numbers[k] as number)} g`}`}
                      </span>
                    ))}
                  </p>
                  {s.missing.length > 0 && <p className="wk-caption">{`Numbers missing: ${s.missing.join(', ')}`}</p>}
                </div>
              )
            }
          />
        </ObjectRowList>
      </li>
    );
  };

  return (
    <div className="pb-32">
      <WorkoutPageHeader
        title={title}
        days={week}
        selectedDate={date === today ? null : date}
        onSelectDay={(d) => {
          setUndo(null);
          setDate(d.date === date ? today : d.date);
        }}
        action={<HeaderActionButton icon={SlidersHorizontal} label="Adjust targets, meals and plan" onClick={() => setSheets([{ kind: 'adjust' }])} />}
      />

      <div className="flex flex-col gap-3 mt-6">
        <section className="wk-card" aria-labelledby="nutrition-calories">
          <h2 id="nutrition-calories" className="wk-subhead">Calories</h2>
          <div className="flex items-baseline justify-between gap-3 mt-1">
            <p>
              <span className="wk-display">{day.eatenCount > 0 && kcal.unknown === day.eatenCount ? '—' : whole(kcal.total)}</span>
              {kcal.target === undefined ? <span className="wk-body"> eaten</span> : <span className="wk-body">{` / ${whole(kcal.target)}`}</span>}
            </p>
            {kcal.left !== undefined && (
              <p className="whitespace-nowrap">
                <span className="wk-number">{whole(Math.abs(kcal.left))}</span>
                <span className="wk-body">{kcal.left < 0 ? ' over' : ' left'}</span>
              </p>
            )}
          </div>
          {kcal.target !== undefined && (
            <div className="wk-bar mt-3" aria-hidden="true">
              <div style={{ width: percentOf(kcal.total, kcal.target) }} />
            </div>
          )}
          {caption.length > 0 && <p className="wk-caption mt-3">{caption.join(' · ')}</p>}
          {day.incompleteCount > 0 && <p className="wk-caption mt-2">{describeIncomplete(day.incompleteCount)}</p>}
          {!isSetUp && (
            <button type="button" className="wk-btn-secondary w-full mt-4" onClick={() => setSheets([{ kind: 'adjust' }])}>
              Set targets or add a meal plan
            </button>
          )}
        </section>

        <MacrosCard day={day} view={data.macroView ?? 'eaten'} onView={(macroView) => onChange((d) => ({ ...d, macroView }))} />
      </div>

      <section className="mt-8" aria-labelledby="nutrition-meals">
        <h2 id="nutrition-meals" className="wk-title">Meals</h2>
        <div role="status">
          {undo && (
            <div className="wk-card flex items-center justify-between gap-3 mt-3">
              <span className="wk-body">{undo.label}</span>
              <button
                type="button"
                className="wk-btn-secondary"
                onClick={() => {
                  triggerHaptic('light');
                  onChange(undo.revert);
                  setUndo(null);
                }}
              >
                Undo
              </button>
            </div>
          )}
        </div>
        {gap && (
          <div className="wk-card flex items-center justify-between gap-3 mt-3">
            <span className="wk-body">{`These foods come to ${whole(gap.kcal)} calories. Your target is ${whole(gap.target)}.`}</span>
            {gap.fitted && (
              <button
                type="button"
                className="wk-btn-secondary shrink-0"
                onClick={() => {
                  triggerHaptic('medium');
                  const before = data.meals;
                  onChange((d) => ({ ...d, meals: gap.fitted as typeof before }));
                  setUndo({ label: 'Amounts fitted to your target', revert: (d) => ({ ...d, meals: before }) });
                }}
              >
                Fit amounts
              </button>
            )}
          </div>
        )}
        {day.meals.length ? (
          <ul className="flex flex-col gap-3 mt-3" aria-label="Meals">{day.meals.map(mealCard)}</ul>
        ) : (
          <button type="button" className="wk-btn-secondary w-full mt-3" onClick={() => setSheets([{ kind: 'adjust', section: 'meals' }])}>
            Add a meal
          </button>
        )}
      </section>

      <NutritionSheets
        sheets={sheets}
        setSheets={setSheets}
        data={data}
        onChange={onChange}
        day={day}
        today={today}
        known={{ ...known, activity: activityOf(data, known.activity) }}
        onDetails={onDetails}
        planText={planText}
        onPlanTextUsed={onPlanTextUsed}
      />
    </div>
  );
};
