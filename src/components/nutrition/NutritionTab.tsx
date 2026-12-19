import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Info, Plus, ScanBarcode, SlidersHorizontal } from 'lucide-react';
import {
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
import { mealFor } from '../../engine/foodRequests';
import { shrinkFoodPhoto } from '../../services/foodPhoto';
import type { StripDay } from '../../services/sessionSchedule';
import { GOAL_DISPLAY_NAME } from '../../utils/goalNames';
import { useUnits } from '../../utils/unitsContext';
import { formatWorkoutDate, localDateOffset, localDateString } from '../../utils/date';
import { triggerHaptic } from '../../utils/haptics';
import { HeaderActionButton, OverflowMenu } from '../common/Header';
import { ObjectRow, ObjectRowList } from '../common/ObjectRow';
import { StatRow } from '../analytics/ProgressOverviewCards';
import { DoneButton } from '../train/SetRow';
import { WorkoutPageHeader } from '../train/WorkoutPageHeader';
import { MACRO_COLOUR, NutritionSheets, Segments, numbersRow, type BodyDetails, type NutritionSheet } from './NutritionSheets';

/**
 * Nutrition: the Workout tab's week, the day's calories, its macros, then its meals, each the same card as an exercise:
 * its name, its rows, then its figures beside the set table's Done button. One page whether the athlete has a meal plan
 * or not: a planned meal is marked done, and any other meal takes foods picked from the list. Whether a day is a training day comes from Workout.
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
  /** Average daily steps over the last two weeks, when any are logged. */
  stepsPerDay?: number;
  /** Height, age or sex typed here belong to the profile. */
  onDetails: (details: BodyDetails) => void;
  /** A meal plan that arrived in the private link, to check before saving. */
  planText?: string;
  onPlanTextUsed: () => void;
  /** A food photo taken in the coach chat: it opens on the meal for this time of day, to check before adding. */
  photo?: string;
  onPhotoUsed?: () => void;
}

const whole = (n: number) => Math.round(n).toLocaleString('en-US');
const percentOf = (part: number, all: number) => `${Math.min(100, (part / all) * 100)}%`;

const MACRO_VIEWS: Array<[MacroView, string]> = [['eaten', 'Eaten'], ['left', 'Left'], ['share', '%']];

/** Protein, carbs and fat for the day: grams eaten, grams left, or each one's share of the calories. */
const MacrosCard: React.FC<{ day: FoodDay; view: MacroView; onView: (v: MacroView) => void }> = ({ day, view: saved, onView }) => {
  const { nutrients, eatenCount } = day;
  const targets = Object.fromEntries(MACROS.map((k) => [k, nutrients[k].target])) as Partial<Record<MacroKey, number>>;
  // Nothing can be left without a target.
  const views = MACRO_VIEWS.filter(([v]) => v !== 'left' || MACROS.some((k) => targets[k]));
  const view = views.some(([v]) => v === saved) ? saved : 'eaten';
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
  const barOf = (k: MacroKey) => (view === 'share' ? `${shares[k]}%` : targets[k] ? percentOf(nutrients[k].total, targets[k] as number) : undefined);
  return (
    <section className="wk-card" aria-labelledby="nutrition-macros">
      <div className="flex items-center justify-between gap-3">
        <h2 id="nutrition-macros" className="wk-subhead">Macros</h2>
        <Segments label="Show macros as" labelHidden options={views} value={view} onSelect={onView} />
      </div>
      <StatRow
        sentenceLabels
        stats={MACROS.map((k) => ({
          label: NUTRIENT_LABEL[k],
          dot: MACRO_COLOUR[k],
          ...figure(k),
          flag: barOf(k) && (
            <div className="wk-bar mt-1" aria-hidden="true">
              <div style={{ width: barOf(k), background: MACRO_COLOUR[k] }} />
            </div>
          ),
        }))}
      />
      {nutrients.fibreG.target !== undefined && (
        <p className="wk-caption mt-3">{`Fibre ${whole(nutrients.fibreG.total)} of ${whole(nutrients.fibreG.target)} g`}</p>
      )}
    </section>
  );
};

export const NutritionTab: React.FC<NutritionTabProps> = ({ data, onChange, week, isTrainingDay, known, stepsPerDay, onDetails, planText, onPlanTextUsed, photo, onPhotoUsed }) => {
  const units = useUnits();
  const today = localDateString();
  const [date, setDate] = useState(today);
  const [sheets, setSheets] = useState<NutritionSheet[]>([]);
  /** The meal just marked done, whose tick plays its animation. */
  const [celebrated, setCelebrated] = useState<string>();
  const [undo, setUndo] = useState<{ label: string; revert: (d: NutritionData) => NutritionData } | null>(null);

  useEffect(() => {
    if (planText) setSheets([{ kind: 'adjust', section: 'plan' }]);
  }, [planText]);

  useEffect(() => {
    if (!photo) return;
    const meal = mealFor('', data.meals, new Date().getHours()) ?? data.meals[0];
    setDate(today);
    if (meal) setSheets([{ kind: 'photo', mealId: meal.id, photo }]);
    onPhotoUsed?.();
  }, [photo]);

  // The meal a photo taken from a meal's menu goes to.
  const photoMeal = useRef<string>();
  const photoInput = useRef<HTMLInputElement>(null);

  const kind = isTrainingDay(date) ? 'training' : 'rest';
  const day = useMemo(() => buildFoodDay(data, date, kind), [data, date, kind]);
  const isAhead = date > today;
  const title = date === today ? 'Today' : date === localDateOffset(-1) ? 'Yesterday' : date === localDateOffset(1) ? 'Tomorrow' : formatWorkoutDate(date);

  const kcal = day.nutrients.kcal;
  const basis = currentTarget(data)?.basis;
  const gap = date === today ? mealsGap(data, kind) : undefined;
  const caption = [
    usesDayKinds(data) && (kind === 'training' ? 'Training day' : 'Rest day'),
    kcal.target !== undefined && basis && date === today && `Set for ${GOAL_DISPLAY_NAME[basis.goal]} at ${units.formatPrecise(basis.weightKg)}`,
  ].filter(Boolean);

  const toggleMeal = (m: MealOnDay, isDone: boolean) => {
    setUndo(null);
    triggerHaptic(isDone ? 'light' : 'success');
    setCelebrated(isDone ? undefined : `${date}:${m.meal.id}`);
    if (!isDone) {
      onChange((d) => eatSuggestions(d, date, m.meal, m.toAdd).data);
      return;
    }
    const before = data.entries;
    onChange((d) => uneatSuggestions(d, m));
    setUndo({ label: `${m.meal.name} marked not done`, revert: (d) => ({ ...d, entries: before }) });
  };

  const mealCard = (m: MealOnDay) => {
    const s = summarizeMeal(m, data);
    const { name, id } = m.meal;
    const open = (sheet: NutritionSheet) => {
      setUndo(null);
      setSheets([sheet]);
    };
    const logFood = () => {
      triggerHaptic('light');
      open({ kind: 'pick', mealId: id });
    };
    return (
      <section key={id} aria-label={name} className="wk-card">
        <div className="wk-card-header">
          <h3 className="wk-h1 min-w-0">
            {isAhead ? name : (
              <button type="button" className="text-left" aria-label={`Open ${name}`} onClick={() => { triggerHaptic('light'); open({ kind: 'meal', mealId: id }); }}>
                {name}
              </button>
            )}
          </h3>
          {!isAhead && (
            <OverflowMenu
              triggerAriaLabel={`More options for ${name}`}
              menuAriaLabel={`${name} options`}
              items={[
                { id: 'details', label: 'Meal details', icon: <Info className="w-4 h-4 stroke-[2]" aria-hidden="true" />, onSelect: () => open({ kind: 'meal', mealId: id }) },
                { id: 'log', label: 'Log food', icon: <Plus className="w-4 h-4 stroke-[2]" aria-hidden="true" />, onSelect: () => open({ kind: 'pick', mealId: id }) },
                { id: 'scan', label: 'Scan a barcode', icon: <ScanBarcode className="w-4 h-4 stroke-[2]" aria-hidden="true" />, onSelect: () => open({ kind: 'scan', mealId: id }) },
                {
                  id: 'photo',
                  label: 'Photo of food',
                  icon: <Camera className="w-4 h-4 stroke-[2]" aria-hidden="true" />,
                  onSelect: () => {
                    photoMeal.current = id;
                    photoInput.current?.click();
                  },
                },
              ]}
            />
          )}
        </div>
        {s.items.length > 0 && (
          <>
            <ObjectRowList ariaLabel={`${name} foods`}>
              {s.items.map((i) => (
                <ObjectRow
                  key={i.id}
                  nested
                  title={i.name}
                  // Part eaten: the eaten ones say so. Once all are, the Done button says it for the meal.
                  status={m.toAdd.length > 0 && m.eaten.some((e) => e.id === i.id) ? { kind: 'done' } : undefined}
                  figure={i.unit === 'item' ? { value: formatAmount(i.amount, i.unit) } : { value: String(i.amount), unit: i.unit }}
                  onOpen={isAhead ? undefined : () => open({ kind: 'food', mealId: id, ...(m.eaten.some((e) => e.id === i.id) ? { entryId: i.id } : { suggestionId: i.id }) })}
                />
              ))}
            </ObjectRowList>
            <div className="flex items-end gap-4 mt-4">
              <div className="min-w-0 flex-1">
                <StatRow sentenceLabels flush fitContent stats={numbersRow(s.numbers)} />
              </div>
              {s.isPlanned && !isAhead && (
                <div className="shrink-0">
                  <DoneButton
                    done={s.isDone}
                    celebrating={celebrated === `${date}:${id}`}
                    label={s.isDone ? `Mark ${name} not done` : `Complete ${name}`}
                    title={s.isDone ? `${name} done` : `Mark ${name} done`}
                    onClick={() => toggleMeal(m, s.isDone)}
                  />
                </div>
              )}
            </div>
            {s.missing.length > 0 && <p className="wk-caption mt-3">{`Numbers missing: ${s.missing.join(', ')}`}</p>}
          </>
        )}
        {!s.isPlanned && !isAhead && (
          <button type="button" className={`wk-btn-secondary w-full${s.items.length ? ' mt-4' : ''}`} aria-label={`Log food in ${name}`} onClick={logFood}>
            Log food
          </button>
        )}
      </section>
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
          {kcal.target === undefined && (
            <button type="button" className="wk-btn-secondary w-full mt-4" onClick={() => setSheets([{ kind: 'adjust' }])}>
              Work out my calories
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
          <div className="flex flex-col gap-3 mt-3">{day.meals.map(mealCard)}</div>
        ) : (
          <button type="button" className="wk-btn-secondary w-full mt-3" onClick={() => setSheets([{ kind: 'adjust', section: 'meals' }])}>
            Add a meal
          </button>
        )}
      </section>

      <input
        ref={photoInput}
        type="file"
        accept="image/*"
        hidden
        aria-hidden="true"
        tabIndex={-1}
        onChange={(e) => {
          const file = e.target.files?.[0];
          const mealId = photoMeal.current;
          e.target.value = '';
          if (file && mealId) void shrinkFoodPhoto(file).then(({ dataUrl }) => setSheets([{ kind: 'photo', mealId, photo: dataUrl }]), () => undefined);
        }}
      />
      <NutritionSheets
        sheets={sheets}
        setSheets={setSheets}
        data={data}
        onChange={onChange}
        day={day}
        today={today}
        known={known}
        stepsPerDay={stepsPerDay}
        onDetails={onDetails}
        planText={planText}
        onPlanTextUsed={onPlanTextUsed}
      />
    </div>
  );
};
