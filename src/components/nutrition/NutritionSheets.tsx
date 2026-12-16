import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDown, ArrowUp, Plus, Trash2, X } from 'lucide-react';
import {
  addEntry,
  allFoods,
  applyMealPlan,
  eatSuggestions,
  foodSwaps,
  formatAmount,
  isTargetTooLow,
  LOWEST_DAILY_KCAL,
  mainFigure,
  newNutritionId,
  NUTRIENT_KEYS,
  NUTRIENT_LABEL,
  NUTRIENT_UNIT,
  numbersForAmount,
  parseMealPlan,
  removeEntries,
  replaceEntry,
  scaleNumbers,
  scaleToWeight,
  searchFoods,
  setTarget,
  suggestionNumbers,
  totalNumbers,
  updateMeal,
  WEIGHT_CHANGE_WORTH_SCALING_KG,
  type Food,
  type FoodDay,
  type FoodEntry,
  type FoodKind,
  type FoodNumbers,
  type FoodUnit,
  type MealSuggestion,
  type NutrientKey,
  type NutritionData,
} from '../../engine/nutrition';
import { triggerHaptic } from '../../utils/haptics';
import { useUnits } from '../../utils/unitsContext';
import { HeaderActionButton } from '../common/Header';
import { ObjectRow, ObjectRowList, ToggleRow } from '../common/ObjectRow';
import { StatRow } from '../analytics/ProgressOverviewCards';

/** Nutrition's sheets: a meal, one food, the food list, a food typed from its label, and Adjust. The last one shows. */
export type AdjustSection = 'targets' | 'meals' | 'plan';
export type NutritionSheet =
  | { kind: 'meal'; mealId: string }
  | { kind: 'food'; mealId: string; entryId?: string; suggestionId?: string; foodId?: string }
  | { kind: 'pick'; mealId: string }
  | { kind: 'new-food'; mealId: string; name: string }
  | { kind: 'adjust'; section?: AdjustSection };

interface SheetsProps {
  sheets: NutritionSheet[];
  setSheets: React.Dispatch<React.SetStateAction<NutritionSheet[]>>;
  data: NutritionData;
  onChange: React.Dispatch<React.SetStateAction<NutritionData>>;
  day: FoodDay;
  today: string;
  bodyweightKg?: number;
  planText?: string;
  onPlanTextUsed: () => void;
}

const readNumber = (text: string): number | undefined => {
  const n = Number(text.replace(',', '.'));
  return text.trim() && Number.isFinite(n) && n >= 0 ? n : undefined;
};
const asText = (n?: number) => (n === undefined ? '' : String(n));

const Sheet: React.FC<{ title: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode }> = ({ title, onClose, children, footer }) =>
  createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="wk fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 backdrop-blur-sm"
      style={{ background: 'var(--color-bg-scrim)' }}
    >
      <div className="wk-card wk-sheet w-full max-w-lg max-h-[90vh] shadow-2xl flex flex-col overflow-hidden">
        <div className="wk-sheet-header">
          <div className="wk-card-header">
            <h3 className="wk-h1 min-w-0">{title}</h3>
            <HeaderActionButton icon={X} label="Close" onClick={onClose} />
          </div>
        </div>
        <div className="wk-sheet-body">{children}</div>
        {footer && (
          <div className="shrink-0 p-4 flex gap-3" style={{ borderTop: '1px solid var(--color-border-subtle)' }}>
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body
  );

const PrimaryButton: React.FC<{ onClick: () => void; disabled?: boolean; half?: boolean; children: React.ReactNode }> = ({ onClick, disabled, half, children }) => (
  <button
    type="button"
    disabled={disabled}
    onClick={onClick}
    className={`wk-button active:scale-[0.98] transition-transform ${half ? 'flex-1 w-auto' : ''}`}
    style={disabled ? undefined : { background: 'var(--color-action-primary-bg)', color: 'var(--color-action-primary-fg)' }}
  >
    {children}
  </button>
);

const NumberField: React.FC<{ label: string; unit: string; value: string; onChange: (v: string) => void }> = ({ label, unit, value, onChange }) => (
  <label className="flex flex-col gap-2 min-w-0">
    <span className="wk-meta-title">{label}</span>
    <span className="wk-input flex items-center justify-center gap-1 px-3 min-w-0">
      <input
        type="text"
        inputMode="decimal"
        value={value}
        placeholder="—"
        onChange={(e) => onChange(e.target.value)}
        aria-label={`${label}${unit ? ` in ${unit}` : ''}`}
        className="min-w-0 flex-1 bg-transparent text-right tabular-nums outline-none placeholder:text-[color:var(--color-text-muted)]"
      />
      <span className="wk-caption flex-1 text-left">{unit}</span>
    </span>
  </label>
);

type NumberDraft = Record<NutrientKey, string>;
const draftOf = (n?: FoodNumbers): NumberDraft => Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, asText(n?.[k])])) as NumberDraft;
const numbersOf = (d: NumberDraft, zeroIsBlank = false): FoodNumbers => {
  const out: FoodNumbers = {};
  for (const k of NUTRIENT_KEYS) {
    const n = readNumber(d[k]);
    if (n !== undefined && !(zeroIsBlank && n === 0)) out[k] = n;
  }
  return out;
};

const NumberGrid: React.FC<{ draft: NumberDraft; onChange: (d: NumberDraft) => void }> = ({ draft, onChange }) => (
  <div className="grid grid-cols-2 gap-3">
    {NUTRIENT_KEYS.map((k) => (
      <NumberField key={k} label={NUTRIENT_LABEL[k]} unit={NUTRIENT_UNIT[k]} value={draft[k]} onChange={(v) => onChange({ ...draft, [k]: v })} />
    ))}
  </div>
);

const numbersRow = (numbers: FoodNumbers) =>
  (['kcal', 'proteinG', 'carbsG', 'fatG'] as NutrientKey[]).map((k) => ({
    label: NUTRIENT_LABEL[k],
    value: numbers[k] === undefined ? '—' : Math.round(numbers[k] as number).toLocaleString('en-US'),
    ...(k === 'kcal' ? {} : { unit: 'g' }),
  }));

export const NutritionSheets: React.FC<SheetsProps> = (props) => {
  const { sheets, setSheets, data, day } = props;
  const sheet = sheets[sheets.length - 1];
  const back = () => setSheets((s) => s.slice(0, -1));
  const open = (next: NutritionSheet) => setSheets((s) => [...s, next]);
  // Nutrition's page stays still behind a sheet.
  useEffect(() => {
    if (!sheet) return;
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = before;
    };
  }, [Boolean(sheet)]);

  if (!sheet) return null;
  if (sheet.kind === 'adjust') return <AdjustSheet {...props} section={sheet.section} onClose={back} />;
  const meal = day.meals.find((m) => m.meal.id === sheet.mealId);
  if (!meal) return null;
  const shared = { ...props, mealOnDay: meal, back, open };
  if (sheet.kind === 'meal') return <MealSheet {...shared} />;
  if (sheet.kind === 'pick') return <PickSheet {...shared} />;
  if (sheet.kind === 'new-food') return <NewFoodSheet {...shared} name={sheet.name} />;
  const entry = data.entries.find((e) => e.id === sheet.entryId);
  const suggestion = meal.meal.suggestions.find((s) => s.id === sheet.suggestionId);
  const food = allFoods(data).find((f) => f.id === sheet.foodId);
  if (!entry && !suggestion && !food) return null;
  return <FoodSheet key={`${sheet.entryId}-${sheet.suggestionId}-${sheet.foodId}`} {...shared} entry={entry} suggestion={suggestion} food={food} />;
};

type MealSheetProps = SheetsProps & { mealOnDay: FoodDay['meals'][number]; back: () => void; open: (s: NutritionSheet) => void };

const MealSheet: React.FC<MealSheetProps> = ({ mealOnDay, data, onChange, day, back, open }) => {
  const { meal, eaten, toAdd } = mealOnDay;
  const add = (suggestions: MealSuggestion[]) => {
    triggerHaptic('light');
    onChange((d) => eatSuggestions(d, day.date, meal, suggestions).data);
  };
  const totals = totalNumbers(eaten);
  const known: FoodNumbers = {};
  for (const k of NUTRIENT_KEYS) if (totals[k].unknown < eaten.length) known[k] = totals[k].total;
  return (
    <Sheet
      title={meal.name}
      onClose={back}
      footer={
        <PrimaryButton  onClick={() => open({ kind: 'pick', mealId: meal.id })}>
          Add food
        </PrimaryButton>
      }
    >
      {eaten.length > 0 && (
        <section aria-label="Eaten">
          <StatRow sentenceLabels flush fitContent stats={numbersRow(known)} />
          <ObjectRowList className="mt-3" ariaLabel="Eaten">
            {eaten.map((e) => (
              <ObjectRow key={e.id} title={e.name} meta={[formatAmount(e.amount, e.unit)]} figure={mainFigure(e.kind, e.numbers)} onOpen={() => open({ kind: 'food', mealId: meal.id, entryId: e.id })} />
            ))}
          </ObjectRowList>
        </section>
      )}
      {toAdd.length > 0 && (
        <section aria-labelledby="meal-suggested">
          <div className="flex items-center justify-between gap-3">
            <h4 id="meal-suggested" className="wk-subhead">{eaten.length ? 'Not added' : 'Suggested'}</h4>
            {toAdd.length > 1 && (
              <button type="button" className="wk-btn-secondary" onClick={() => add(toAdd)}>
                Add all
              </button>
            )}
          </div>
          <ObjectRowList ariaLabel="Suggested foods">
            {toAdd.map((s) => (
              <ObjectRow
                key={s.id}
                title={s.name}
                meta={[formatAmount(s.amount, s.unit)]}
                figure={mainFigure(s.kind, suggestionNumbers(s, data))}
                onOpen={() => open({ kind: 'food', mealId: meal.id, suggestionId: s.id })}
                action={<HeaderActionButton icon={Plus} label={`Add ${s.name}`} onClick={() => add([s])} />}
              />
            ))}
          </ObjectRowList>
        </section>
      )}
      {!eaten.length && !toAdd.length && <p className="wk-body">Nothing added yet.</p>}
    </Sheet>
  );
};

const per = (f: Food) => (f.unit === 'item' ? 'each' : `per ${f.per} ${f.unit}`);

const PickSheet: React.FC<MealSheetProps> = ({ mealOnDay, data, back, open }) => {
  const [query, setQuery] = useState('');
  const foods = useMemo(() => searchFoods(query, data), [query, data]);
  const mealId = mealOnDay.meal.id;
  return (
    <Sheet
      title={`Add to ${mealOnDay.meal.name}`}
      onClose={back}
      footer={
        <button type="button" className="wk-btn-secondary w-full" onClick={() => open({ kind: 'new-food', mealId, name: query.trim() })}>
          Type in a food from its label
        </button>
      }
    >
      <input type="search" className="wk-field" placeholder="Search foods" aria-label="Search foods" value={query} onChange={(e) => setQuery(e.target.value)} />
      {foods.length ? (
        <ObjectRowList ariaLabel="Foods">
          {foods.map((f) => (
            <ObjectRow
              key={f.id}
              title={f.name}
              meta={[f.kind !== 'greens' && f.kind !== 'other' && f.numbers.kcal !== undefined ? `${Math.round(f.numbers.kcal)} kcal ${per(f)}` : per(f)]}
              figure={mainFigure(f.kind, f.numbers)}
              onOpen={() => open({ kind: 'food', mealId, foodId: f.id })}
            />
          ))}
        </ObjectRowList>
      ) : (
        <p className="wk-body">No food called “{query.trim()}” yet. Type it in from its label and it's saved for next time.</p>
      )}
    </Sheet>
  );
};

const KIND_LABEL: Record<FoodKind, string> = { protein: 'Protein', carbs: 'Carbs', fat: 'Fat', greens: 'Veg', other: 'Other' };

const NewFoodSheet: React.FC<MealSheetProps & { name: string }> = ({ mealOnDay, onChange, back, setSheets, name: startName }) => {
  const [name, setName] = useState(startName);
  const [unit, setUnit] = useState<FoodUnit>('g');
  const [amount, setAmount] = useState('100');
  const [kind, setKind] = useState<FoodKind>('other');
  const [draft, setDraft] = useState(draftOf());
  const size = readNumber(amount);
  const ready = name.trim().length > 1 && Boolean(size);
  const save = () => {
    if (!ready) return;
    triggerHaptic('medium');
    const food: Food = { id: `own-${newNutritionId()}`, name: name.trim(), kind, unit, per: size as number, usual: size as number, numbers: numbersOf(draft) };
    onChange((d) => ({ ...d, foods: [food, ...d.foods] }));
    // On to how much of it was eaten, in place of this form and the search behind it.
    setSheets((s) => [...s.filter((x) => x.kind !== 'new-food' && x.kind !== 'pick'), { kind: 'food', mealId: mealOnDay.meal.id, foodId: food.id }]);
  };
  return (
    <Sheet
      title="New food"
      onClose={back}
      footer={
        <PrimaryButton disabled={!ready}  onClick={save}>
          Save food
        </PrimaryButton>
      }
    >
      <label className="flex flex-col gap-2">
        <span className="wk-meta-title">Name</span>
        <input type="text" className="wk-field" value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <Segments label="Measured in" options={[['g', 'Grams'], ['ml', 'Millilitres'], ['item', 'Items']]} value={unit} onSelect={(u) => { setUnit(u); setAmount(u === 'item' ? '1' : '100'); }} />
      <NumberField label="The label's numbers are for" unit={unit === 'item' ? 'items' : unit} value={amount} onChange={setAmount} />
      <NumberGrid draft={draft} onChange={setDraft} />
      <Segments label="Mostly" options={(Object.keys(KIND_LABEL) as FoodKind[]).map((k) => [k, KIND_LABEL[k]])} value={kind} onSelect={setKind} />
      <p className="wk-caption">Leave a number empty if the label doesn't give it.</p>
    </Sheet>
  );
};

function Segments<T extends string>({ label, labelHidden, options, value, onSelect }: { label: string; labelHidden?: boolean; options: Array<[T, string]>; value: T; onSelect: (v: T) => void }) {
  return (
    <div className="flex flex-col gap-2">
      {!labelHidden && <span className="wk-meta-title">{label}</span>}
      <div role="group" aria-label={label} className="wk-segments" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
        {options.map(([id, text]) => (
          <button key={id} type="button" aria-pressed={value === id} className="wk-segment px-1" onClick={() => { triggerHaptic('light'); onSelect(id); }}>
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

const FoodSheet: React.FC<MealSheetProps & { entry?: FoodEntry; suggestion?: MealSuggestion; food?: Food }> = ({ mealOnDay, data, onChange, day, back, entry, suggestion, food, setSheets }) => {
  const { meal } = mealOnDay;
  type Draft = Pick<FoodEntry, 'name' | 'amount' | 'unit' | 'numbers' | 'foodId' | 'kind'>;
  const start: Draft = entry
    ? { name: entry.name, amount: entry.amount, unit: entry.unit, numbers: entry.numbers, foodId: entry.foodId, kind: entry.kind }
    : suggestion
      ? { name: suggestion.name, amount: suggestion.amount, unit: suggestion.unit, numbers: suggestionNumbers(suggestion, data), foodId: suggestion.foodId, kind: suggestion.kind }
      : { name: food!.name, amount: food!.usual, unit: food!.unit, numbers: numbersForAmount(food!, food!.usual), foodId: food!.id, kind: food!.kind };
  // What the amount is worked out from; a swap replaces it.
  const [base, setBase] = useState(start);
  const [amountText, setAmountText] = useState(asText(start.amount));
  const offeredBy = suggestion ?? meal.suggestions.find((s) => s.id === entry?.suggestionId);
  const [everyTime, setEveryTime] = useState(false);
  const [showSwaps, setShowSwaps] = useState(false);
  const amount = readNumber(amountText);
  const numbers = amount ? scaleNumbers(base.numbers, amount / base.amount) : base.numbers;
  const changed = base !== start || amount !== start.amount;
  const swaps = foodSwaps({ ...base, numbers: base.numbers }, data);
  const body = useRef<HTMLDivElement>(null);

  const finish = () => {
    triggerHaptic('medium');
    // Back to the meal, past the food list it was picked from.
    setSheets((s) => s.slice(0, -1).filter((x) => x.kind !== 'pick'));
  };
  const save = () => {
    if (!amount) return;
    const now = { name: base.name, amount, unit: base.unit, ...(base.foodId ? { foodId: base.foodId } : {}), ...(base.kind ? { kind: base.kind } : {}) };
    onChange((d) => {
      let next = d;
      let suggestionId = offeredBy?.id;
      if (everyTime) {
        suggestionId = offeredBy?.id ?? newNutritionId();
        const keeps: MealSuggestion = { ...now, id: suggestionId, days: offeredBy?.days ?? 'every', numbers };
        next = updateMeal(next, meal.id, (m) => ({ ...m, suggestions: offeredBy ? m.suggestions.map((s) => (s.id === keeps.id ? keeps : s)) : [...m.suggestions, keeps] }));
      }
      const eaten: FoodEntry = { ...now, id: entry?.id ?? newNutritionId(), date: day.date, mealId: meal.id, mealName: meal.name, numbers, ...(suggestionId ? { suggestionId } : {}) };
      return entry ? replaceEntry(next, eaten) : addEntry(next, eaten);
    });
    finish();
  };
  const remove = () => {
    onChange((d) => (entry ? removeEntries(d, [entry.id]) : updateMeal(d, meal.id, (m) => ({ ...m, suggestions: m.suggestions.filter((s) => s.id !== suggestion?.id) }))));
    finish();
  };

  return (
    <Sheet
      title={base.name}
      onClose={back}
      footer={
        <>
          {(entry || suggestion) && (
            <button type="button" className="wk-btn-secondary flex-1" onClick={remove}>
              {entry ? 'Remove' : 'Stop suggesting'}
            </button>
          )}
          <PrimaryButton half disabled={!amount}  onClick={save}>
            {entry ? 'Save' : 'Add'}
          </PrimaryButton>
        </>
      }
    >
      <div ref={body}>
        <NumberField label="Amount" unit={base.unit === 'item' ? 'items' : base.unit} value={amountText} onChange={setAmountText} />
      </div>
      <StatRow sentenceLabels flush fitContent stats={numbersRow(numbers)} />
      {(!offeredBy || changed) && (
        <ul className="wk-object-rows">
          <ToggleRow
            title="Every time"
            description={offeredBy ? `Use this in ${meal.name} from now on` : `Suggest this in ${meal.name} every day`}
            checked={everyTime}
            onToggle={() => setEveryTime((v) => !v)}
          />
        </ul>
      )}
      {swaps.length > 0 && !showSwaps && (
        <button type="button" className="wk-btn-secondary w-full" onClick={() => setShowSwaps(true)}>
          Swap for another food
        </button>
      )}
      {showSwaps && (
        <section aria-labelledby="food-swaps">
          <h4 id="food-swaps" className="wk-subhead">
            {base.kind === 'greens' ? 'Swap for' : `Same ${NUTRIENT_LABEL[base.kind === 'protein' ? 'proteinG' : base.kind === 'fat' ? 'fatG' : 'carbsG'].toLowerCase()} from`}
          </h4>
          <ObjectRowList ariaLabel="Swaps">
            {swaps.map((s) => (
              <ObjectRow
                key={s.food.id}
                title={s.food.name}
                meta={[s.numbers.kcal !== undefined && `${Math.round(s.numbers.kcal)} kcal`]}
                figure={s.food.unit === 'item' ? { value: String(s.amount) } : { value: String(s.amount), unit: s.food.unit }}
                onOpen={() => {
                  setBase({ name: s.food.name, amount: s.amount, unit: s.food.unit, numbers: s.numbers, foodId: s.food.id, kind: s.food.kind });
                  setAmountText(String(s.amount));
                  setShowSwaps(false);
                  body.current?.scrollIntoView({ block: 'center' });
                }}
              />
            ))}
          </ObjectRowList>
        </section>
      )}
    </Sheet>
  );
};

/* ---- Adjust ---- */

const AdjustSheet: React.FC<SheetsProps & { section?: AdjustSection; onClose: () => void }> = (props) => {
  const [section, setSection] = useState<AdjustSection>(props.section ?? 'targets');
  return (
    <Sheet title="Adjust" onClose={() => { if (props.planText) props.onPlanTextUsed(); props.onClose(); }}>
      <Segments label="What to adjust" labelHidden options={[['targets', 'Targets'], ['meals', 'Meals'], ['plan', 'Meal plan']]} value={section} onSelect={setSection} />
      {section === 'targets' && <TargetsSection {...props} />}
      {section === 'meals' && <MealsSection {...props} />}
      {section === 'plan' && <PlanSection {...props} />}
    </Sheet>
  );
};

const LowTargetNote: React.FC = () => (
  <p className="wk-body" role="alert">
    Treise doesn't save targets under {LOWEST_DAILY_KCAL.toLocaleString('en-US')} calories a day. Please talk to a doctor or registered dietitian before eating that little.
  </p>
);

const TargetsSection: React.FC<SheetsProps & { onClose: () => void }> = ({ data, onChange, today, bodyweightKg, onClose }) => {
  const units = useUnits();
  const current = data.targets[data.targets.length - 1];
  const [every, setEvery] = useState(draftOf(current?.every));
  const [split, setSplit] = useState(Boolean(current?.rest));
  const [rest, setRest] = useState(draftOf(current?.rest));
  const [weight, setWeight] = useState(data.writtenForKg ? String(units.toDisplayPrecise(data.writtenForKg)) : '');
  const everyNumbers = numbersOf(every, true);
  const restNumbers = numbersOf(rest, true);
  const tooLow = isTargetTooLow(everyNumbers) || (split && isTargetTooLow(restNumbers));
  const scaled = bodyweightKg && data.writtenForKg && Math.abs(bodyweightKg - data.writtenForKg) >= WEIGHT_CHANGE_WORTH_SCALING_KG ? scaleToWeight(data, bodyweightKg, today) : undefined;
  const scaledTarget = scaled?.targets[scaled.targets.length - 1];
  const scaledTooLow = Boolean(scaledTarget && (isTargetTooLow(scaledTarget.every) || (scaledTarget.rest && isTargetTooLow(scaledTarget.rest))));
  const save = () => {
    if (tooLow) return;
    triggerHaptic('medium');
    const typedWeight = readNumber(weight);
    onChange((d) => {
      const { writtenForKg: _before, ...others } = d;
      // Unchanged text keeps the exact weight saved; a round trip through pounds would shift it.
      const sameWeight = d.writtenForKg && typedWeight === units.toDisplayPrecise(d.writtenForKg);
      const kg = sameWeight ? d.writtenForKg : typedWeight ? Math.round(units.fromDisplay(typedWeight) * 10) / 10 : undefined;
      return setTarget({ ...others, ...(kg ? { writtenForKg: kg } : {}) }, today, everyNumbers, split ? restNumbers : undefined);
    });
    onClose();
  };
  return (
    <>
      {split && <h4 className="wk-subhead">Training days</h4>}
      <NumberGrid draft={every} onChange={setEvery} />
      <ul className="wk-object-rows">
        <ToggleRow title="Different on rest days" checked={split} onToggle={() => { if (!split && !Object.keys(restNumbers).length) setRest(every); setSplit(!split); }} />
      </ul>
      {split && (
        <>
          <h4 className="wk-subhead">Rest days</h4>
          <NumberGrid draft={rest} onChange={setRest} />
        </>
      )}
      <NumberField label="Bodyweight these are for" unit={units.unit} value={weight} onChange={setWeight} />
      <p className="wk-caption">Fill in only what you follow. The rest stays a plain total.</p>
      {tooLow && <LowTargetNote />}
      <PrimaryButton disabled={tooLow}  onClick={save}>
        Save targets
      </PrimaryButton>
      {scaled && !scaledTooLow && data.writtenForKg && bodyweightKg && (
        <section className="wk-raised flex flex-col gap-3" aria-label="Adjust to your weight">
          <p className="wk-body">
            These are for {units.formatPrecise(data.writtenForKg)}. You're {units.formatPrecise(bodyweightKg)} now.
            {scaledTarget?.every.proteinG !== undefined && current?.every.proteinG !== undefined && ` Scaled, protein goes from ${current.every.proteinG} to ${scaledTarget.every.proteinG} g`}
            {scaledTarget?.every.kcal !== undefined && current?.every.kcal !== undefined && `${scaledTarget?.every.proteinG !== undefined ? ' and calories' : ' Scaled, calories go'} from ${current.every.kcal.toLocaleString('en-US')} to ${scaledTarget.every.kcal.toLocaleString('en-US')}`}
            {scaledTarget?.every.proteinG !== undefined || scaledTarget?.every.kcal !== undefined ? '.' : ''}
          </p>
          <button type="button" className="wk-btn-secondary w-full" onClick={() => { triggerHaptic('medium'); onChange(scaled); onClose(); }}>
            Scale targets and amounts
          </button>
        </section>
      )}
    </>
  );
};

const MealsSection: React.FC<SheetsProps> = ({ data, onChange }) => {
  const move = (from: number, by: number) =>
    onChange((d) => {
      const meals = [...d.meals];
      const [m] = meals.splice(from, 1);
      meals.splice(from + by, 0, m);
      return { ...d, meals };
    });
  return (
    <>
      <ul className="flex flex-col gap-3">
        {data.meals.map((m, i) => (
          <li key={m.id} className="flex items-center gap-3">
            <input type="text" className="wk-field min-w-0 flex-1" aria-label={`Name of meal ${i + 1}`} value={m.name} onChange={(e) => onChange((d) => updateMeal(d, m.id, (x) => ({ ...x, name: e.target.value })))} />
            <HeaderActionButton icon={ArrowUp} label={`Move ${m.name} up`} disabled={i === 0} className={i === 0 ? 'opacity-40' : ''} onClick={() => move(i, -1)} />
            <HeaderActionButton icon={ArrowDown} label={`Move ${m.name} down`} disabled={i === data.meals.length - 1} className={i === data.meals.length - 1 ? 'opacity-40' : ''} onClick={() => move(i, 1)} />
            <HeaderActionButton icon={Trash2} label={`Remove ${m.name}`} onClick={() => onChange((d) => ({ ...d, meals: d.meals.filter((x) => x.id !== m.id) }))} />
          </li>
        ))}
      </ul>
      <button type="button" className="wk-btn-secondary w-full" onClick={() => onChange((d) => ({ ...d, meals: [...d.meals, { id: newNutritionId(), name: `Meal ${d.meals.length + 1}`, suggestions: [] }] }))}>
        Add a meal
      </button>
      <p className="wk-caption">Removing a meal keeps the food you already logged in it.</p>
    </>
  );
};

const DAYS_LABEL = { every: 'Every day', training: 'Training days', rest: 'Rest days' } as const;

const PlanSection: React.FC<SheetsProps & { onClose: () => void }> = ({ data, onChange, today, planText, onPlanTextUsed, onClose }) => {
  const [text, setText] = useState(planText ?? '');
  const [plan, setPlan] = useState(() => (planText ? parseMealPlan(planText) : undefined));
  const replaces = data.meals.some((m) => m.suggestions.length);
  const tooLow = Boolean(plan && ((plan.every && isTargetTooLow(plan.every)) || (plan.rest && isTargetTooLow(plan.rest))));
  const useful = Boolean(plan && (plan.meals.length || plan.every));
  if (!plan) {
    return (
      <>
        <label className="flex flex-col gap-2">
          <span className="wk-meta-title">Paste your plan</span>
          <textarea
            className="wk-textarea"
            rows={9}
            value={text}
            placeholder={'Training days\nTarget: 2,400 kcal, 180 g protein\nMeal 1: Oats 80 g, Eggs 3\nMeal 2: Chicken breast 180 g, Rice 70 g\n\nRest days\nMeal 1: …'}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        <p className="wk-caption">Any number of meals works. Leave out “Training days” and “Rest days” if every day is the same.</p>
        <PrimaryButton disabled={!text.trim()}  onClick={() => setPlan(parseMealPlan(text))}>
          Check plan
        </PrimaryButton>
      </>
    );
  }
  const kinds = (['every', 'training', 'rest'] as const).filter((k) => plan.meals.some((m) => m.suggestions.some((s) => s.days === k)));
  const targetLine = (n: FoodNumbers) =>
    NUTRIENT_KEYS.filter((k) => n[k] !== undefined).map((k) => (k === 'kcal' ? `${(n[k] as number).toLocaleString('en-US')} kcal` : `${n[k]} g ${NUTRIENT_LABEL[k].toLowerCase()}`));
  return (
    <>
      {!useful && <p className="wk-body">No meals or targets found. Put each meal on its own line, like “Meal 1: Oats 80 g, Eggs 3”.</p>}
      {plan.every && <ObjectRowList ariaLabel="Targets">
        <ObjectRow title={plan.rest ? 'Training day target' : 'Daily target'} meta={targetLine(plan.every)} />
        {plan.rest && <ObjectRow title="Rest day target" meta={targetLine(plan.rest)} />}
      </ObjectRowList>}
      {kinds.map((k) => (
        <section key={k} aria-label={DAYS_LABEL[k]}>
          <h4 className="wk-subhead">{DAYS_LABEL[k]}</h4>
          <ObjectRowList>
            {plan.meals
              .map((m) => ({ ...m, suggestions: m.suggestions.filter((s) => s.days === k) }))
              .filter((m) => m.suggestions.length)
              .map((m) => (
                <ObjectRow key={m.id} title={m.name} meta={m.suggestions.map((s) => `${s.name} ${formatAmount(s.amount, s.unit)}`)} figure={proteinOf(m.suggestions, data)} />
              ))}
          </ObjectRowList>
        </section>
      ))}
      {plan.unread.length > 0 && (
        <section className="wk-raised" aria-label="Not read">
          <p className="wk-body">Couldn't read, so left out:</p>
          {plan.unread.map((u) => (
            <p key={u} className="wk-caption mt-1">{u}</p>
          ))}
        </section>
      )}
      {tooLow && <LowTargetNote />}
      {useful && replaces && plan.meals.length > 0 && <p className="wk-caption">This replaces your meals and what they suggest. Food you've logged stays.</p>}
      <div className="flex gap-3">
        <button type="button" className="wk-btn-secondary flex-1" onClick={() => setPlan(undefined)}>
          Edit text
        </button>
        {useful && (
          <PrimaryButton
            half
            disabled={tooLow}
            
            onClick={() => {
              triggerHaptic('medium');
              onChange((d) => applyMealPlan(d, plan, today));
              onPlanTextUsed();
              onClose();
            }}
          >
            Use this plan
          </PrimaryButton>
        )}
      </div>
    </>
  );
};

function proteinOf(suggestions: MealSuggestion[], data: NutritionData) {
  const all = suggestions.map((s) => suggestionNumbers(s, data)).filter((n) => n.proteinG !== undefined);
  return all.length ? { value: String(Math.round(all.reduce((n, x) => n + (x.proteinG as number), 0))), unit: 'g protein' } : undefined;
}
