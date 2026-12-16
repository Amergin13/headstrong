import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus, SlidersHorizontal } from 'lucide-react';
import type { WeekDayChanges, WeekdayShort } from '../../engine/types';
import {
  activityOf,
  buildFoodDay,
  currentTarget,
  dayKindFor,
  describeIncomplete,
  eatSuggestions,
  formatAmount,
  mealsGap,
  NUTRIENT_LABEL,
  NUTRIENT_UNIT,
  removeEntries,
  usesDayKinds,
  type MealOnDay,
  type NutrientKey,
  type NutrientOnDay,
  type NutritionData,
} from '../../engine/nutrition';
import type { KnownBasis } from '../../engine/energyTargets';
import { GOAL_DISPLAY_NAME } from '../../utils/goalNames';
import { useUnits } from '../../utils/unitsContext';
import { isTrainingDate } from '../../services/sessionSchedule';
import { formatWorkoutDate, localDateOffset, localDateString, parseLocalDate } from '../../utils/date';
import { triggerHaptic } from '../../utils/haptics';
import { HeaderActionButton } from '../common/Header';
import { ObjectRow, ObjectRowList } from '../common/ObjectRow';
import { StatRow } from '../analytics/ProgressOverviewCards';
import { NutritionSheets, type BodyDetails, type NutritionSheet } from './NutritionSheets';

/**
 * Nutrition: the day's numbers, then its meals. One page whether the athlete has targets, a meal plan, both or
 * neither: each number shows its target only when there is one, and a meal offers its foods only when it has any.
 * Every figure comes from buildFoodDay (src/engine/nutrition.ts).
 */
interface NutritionTabProps {
  data: NutritionData;
  onChange: React.Dispatch<React.SetStateAction<NutritionData>>;
  trainingDays: WeekdayShort[];
  weekDayChanges?: WeekDayChanges;
  /** Local dates with a finished workout. */
  trainedDates: ReadonlySet<string>;
  /** What targets are worked out from, as far as the athlete has given it. */
  known: KnownBasis;
  /** Height, age or sex typed here belong to the profile. */
  onDetails: (details: BodyDetails) => void;
  /** A meal plan that arrived in the private link, to check before saving. */
  planText?: string;
  onPlanTextUsed: () => void;
}

const whole = (n: number) => Math.round(n).toLocaleString('en-US');

/** "1,240", "of 2,075"; "—" when nothing eaten says. */
const statFor = (n: NutrientOnDay, eatenCount: number) => ({
  label: NUTRIENT_LABEL[n.key],
  value: eatenCount > 0 && n.unknown === eatenCount ? '—' : whole(n.total),
  ...(n.key === 'kcal' ? {} : { unit: 'g' }),
  ...(n.target === undefined ? {} : { note: `of ${whole(n.target)}` }),
});

export const NutritionTab: React.FC<NutritionTabProps> = ({ data, onChange, trainingDays, weekDayChanges, trainedDates, known, onDetails, planText, onPlanTextUsed }) => {
  const units = useUnits();
  const today = localDateString();
  const [date, setDate] = useState(today);
  const [sheets, setSheets] = useState<NutritionSheet[]>([]);
  const [undo, setUndo] = useState<{ label: string; revert: (d: NutritionData) => NutritionData } | null>(null);

  useEffect(() => {
    if (planText) setSheets([{ kind: 'adjust', section: 'plan' }]);
  }, [planText]);

  const kind = dayKindFor(data, date, { days: trainingDays, trainedDates, isTrainingDate, changes: weekDayChanges });
  const day = useMemo(() => buildFoodDay(data, date, kind), [data, date, kind]);
  const moveDay = (by: number) => {
    setUndo(null);
    setDate(localDateOffset(by, parseLocalDate(date)));
  };
  const dateLabel = date === today ? 'Today' : date === localDateOffset(-1) ? 'Yesterday' : formatWorkoutDate(date);

  // The number the day is led by: calories when they have a target, else protein; without either, all four share a row.
  const leadKey = (['kcal', 'proteinG'] as NutrientKey[]).find((k) => day.nutrients[k].target !== undefined);
  const lead = leadKey && day.nutrients[leadKey];
  const others = (['proteinG', 'kcal', 'carbsG', 'fatG', 'fibreG'] as NutrientKey[]).filter(
    (k) => k !== leadKey && (k !== 'fibreG' || day.nutrients.fibreG.target !== undefined)
  );
  const basis = currentTarget(data)?.basis;
  const gap = date === today ? mealsGap(data, kind) : undefined;
  const isSetUp = data.targets.length > 0 || data.meals.some((m) => m.suggestions.length > 0);
  const showNumbers = day.eatenCount > 0 || others.some((k) => day.nutrients[k].target !== undefined);

  const addSuggested = (m: MealOnDay) => {
    const result = eatSuggestions(data, date, m.meal, m.toAdd);
    onChange(result.data);
    setUndo({ label: `${m.meal.name} added`, revert: (d) => removeEntries(d, result.addedIds) });
  };

  const mealRow = (m: MealOnDay) => {
    const open = () => {
      setUndo(null);
      setSheets([{ kind: 'meal', mealId: m.meal.id }]);
    };
    // Each meal's figure is the one the day is led by.
    const figureKey: NutrientKey = leadKey ?? 'kcal';
    const known = m.eaten.filter((e) => e.numbers[figureKey] !== undefined);
    const eaten = known.reduce((n, e) => n + (e.numbers[figureKey] as number), 0);
    const foods = m.eaten.length ? m.eaten.map((e) => e.name) : m.toAdd.map((s) => `${s.name} ${formatAmount(s.amount, s.unit)}`);
    return (
      <ObjectRow
        key={m.meal.id}
        title={m.meal.name}
        meta={foods}
        figure={known.length ? { value: whole(eaten), unit: figureKey === 'kcal' ? 'kcal' : 'g protein' } : undefined}
        onOpen={open}
        ariaLabel={`${m.meal.name}: ${foods.length ? `${m.eaten.length ? 'eaten' : 'suggested'}, ${foods.join(', ')}` : 'nothing added'}`}
        action={
          m.eaten.length ? undefined : (
            <HeaderActionButton
              icon={Plus}
              label={m.toAdd.length ? `Add ${m.meal.name} as suggested` : `Add food to ${m.meal.name}`}
              onClick={() => (m.toAdd.length ? addSuggested(m) : setSheets([{ kind: 'pick', mealId: m.meal.id }]))}
            />
          )
        }
      />
    );
  };

  return (
    <div className="space-y-4 pb-32">
      <header className="relative pt-2">
        <div className="flex items-center justify-between gap-3">
          <h1 className="wk-page-title">Nutrition</h1>
          <HeaderActionButton icon={SlidersHorizontal} label="Adjust targets, meals and plan" onClick={() => setSheets([{ kind: 'adjust' }])} />
        </div>
      </header>

      <section className="wk-card" aria-labelledby="nutrition-day">
        <div className="wk-card-header">
          <div className="min-w-0">
            <h2 id="nutrition-day" className="wk-title">{dateLabel}</h2>
            {usesDayKinds(data) && (
              <button
                type="button"
                className="wk-caption wk-hit text-left underline underline-offset-2"
                aria-label={`${kind === 'training' ? 'Training day' : 'Rest day'}. Change to ${kind === 'training' ? 'rest day' : 'training day'}`}
                onClick={() => {
                  triggerHaptic('light');
                  onChange((d) => ({ ...d, dayKinds: { ...d.dayKinds, [date]: kind === 'training' ? 'rest' : 'training' } }));
                }}
              >
                {kind === 'training' ? 'Training day' : 'Rest day'}
              </button>
            )}
          </div>
          <div className="flex gap-3 shrink-0">
            <HeaderActionButton icon={ChevronLeft} label="Previous day" onClick={() => moveDay(-1)} />
            <HeaderActionButton
              icon={ChevronRight}
              label="Next day"
              disabled={date >= today}
              className={date >= today ? 'opacity-40' : ''}
              onClick={() => moveDay(1)}
            />
          </div>
        </div>

        {lead && (
          <div>
            <p className="flex items-baseline gap-2">
              <span className="wk-display">{(lead.left as number) > 0 ? `${whole(lead.left as number)} ${NUTRIENT_UNIT[lead.key]}` : `${whole(lead.total)} ${NUTRIENT_UNIT[lead.key]}`}</span>
              <span className="wk-body">
                {lead.key === 'kcal' ? ((lead.left as number) > 0 ? 'left' : 'eaten') : `${NUTRIENT_LABEL[lead.key].toLowerCase()} ${(lead.left as number) > 0 ? 'left' : 'eaten'}`}
              </span>
            </p>
            <div className="wk-bar mt-3" aria-hidden="true">
              <div style={{ width: `${Math.min(100, (lead.total / (lead.target as number)) * 100)}%` }} />
            </div>
            <p className="wk-caption mt-2">
              {`${whole(lead.total)} of ${whole(lead.target as number)} ${NUTRIENT_UNIT[lead.key]} eaten`}
              {basis && date === today && `, set for ${GOAL_DISPLAY_NAME[basis.goal]} at ${units.formatPrecise(basis.weightKg)}`}
            </p>
          </div>
        )}

        {showNumbers ? (
          <StatRow sentenceLabels fitContent={others.length > 3} stats={others.map((k) => statFor(day.nutrients[k], day.eatenCount))} />
        ) : (
          !lead && <p className="wk-body mt-4">{date === today ? 'Nothing added today.' : 'Nothing added this day.'}</p>
        )}

        {day.incompleteCount > 0 && <p className="wk-caption mt-3">{describeIncomplete(day.incompleteCount)}</p>}

        {!isSetUp && (
          <button type="button" className="wk-btn-secondary w-full mt-4" onClick={() => setSheets([{ kind: 'adjust' }])}>
            Set targets or add a meal plan
          </button>
        )}
      </section>

      <section className="wk-card" aria-labelledby="nutrition-meals">
        <div className="wk-card-header">
          <h2 id="nutrition-meals" className="wk-title">Meals</h2>
        </div>
        <div role="status">
          {undo && (
            <div className="wk-raised flex items-center justify-between gap-3">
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
          <div className="wk-raised flex items-center justify-between gap-3">
            <span className="wk-body">{`These foods come to ${whole(gap.kcal)} calories. Your target is ${whole(gap.target)}.`}</span>
            {gap.fitted && <button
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
            </button>}
          </div>
        )}
        {day.meals.length ? (
          <ObjectRowList ariaLabel="Meals">{day.meals.map(mealRow)}</ObjectRowList>
        ) : (
          <button type="button" className="wk-btn-secondary w-full" onClick={() => setSheets([{ kind: 'adjust', section: 'meals' }])}>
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
