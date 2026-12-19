import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDown, ArrowUp, Camera, Plus, ScanBarcode, Trash2, X } from 'lucide-react';
import {
  addEntry,
  allFoods,
  applyMealPlan,
  currentTarget,
  eatSuggestions,
  foodSwaps,
  formatAmount,
  mainFigure,
  newNutritionId,
  NUTRIENT_KEYS,
  NUTRIENT_LABEL,
  NUTRIENT_UNIT,
  numbersForAmount,
  parseMealPlan,
  recentFoods,
  removeEntries,
  replaceEntry,
  scaleNumbers,
  searchFoods,
  setGoalTarget,
  suggestionNumbers,
  totalNumbers,
  updateMeal,
  type Food,
  type FoodDay,
  type FoodEntry,
  type FoodKind,
  type FoodNumbers,
  type FoodUnit,
  type MacroKey,
  type MealSuggestion,
  type NutrientKey,
  type NutritionData,
} from '../../engine/nutrition';
import {
  describeTargetPace,
  isComplete,
  LOWEST_DAILY_KCAL,
  missingDetails,
  workOutTarget,
  type KnownBasis,
  type NoTarget,
} from '../../engine/energyTargets';
import { MEDICAL_BOUNDARY } from '../../engine/contentStrategy';
import type { Gender } from '../../engine/types';
import { productFoodId, readBarcodeNumber } from '../../engine/productFood';
import { createFrameReader, lookUpBarcode, shareScannedFood } from '../../services/foodBarcode';
import { guessFoodPhoto, shrinkFoodPhoto, type FoodPhotoGuess } from '../../services/foodPhoto';
import { GOAL_DISPLAY_NAME } from '../../utils/goalNames';
import { triggerHaptic } from '../../utils/haptics';
import { useUnits } from '../../utils/unitsContext';
import { HeaderActionButton, PhotoInputButton } from '../common/Header';
import { ObjectRow, ObjectRowList, ToggleRow } from '../common/ObjectRow';
import { StatRow } from '../analytics/ProgressOverviewCards';

/** Nutrition's sheets: a meal, one food, the food list, the barcode scanner, a food photo, a food typed from its label, and Adjust. The last one shows. */
export type AdjustSection = 'targets' | 'meals' | 'plan';
export type NutritionSheet =
  | { kind: 'meal'; mealId: string }
  | { kind: 'food'; mealId: string; entryId?: string; suggestionId?: string; foodId?: string }
  | { kind: 'pick'; mealId: string }
  | { kind: 'scan'; mealId: string }
  /** A photo of the food (a small JPEG data URL): the model's best guess, checked by the athlete before anything is added. */
  | { kind: 'photo'; mealId: string; photo: string }
  | { kind: 'new-food'; mealId: string; name: string; barcode?: string }
  | { kind: 'adjust'; section?: AdjustSection };

export interface BodyDetails {
  heightCm?: number;
  ageYears?: number;
  sex?: Gender;
}

interface SheetsProps {
  sheets: NutritionSheet[];
  setSheets: React.Dispatch<React.SetStateAction<NutritionSheet[]>>;
  data: NutritionData;
  onChange: React.Dispatch<React.SetStateAction<NutritionData>>;
  day: FoodDay;
  today: string;
  known: KnownBasis;
  stepsPerDay?: number;
  onDetails: (details: BodyDetails) => void;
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

export const MACRO_COLOUR: Record<MacroKey, string> = {
  proteinG: 'var(--color-macro-protein)',
  carbsG: 'var(--color-macro-carbs)',
  fatG: 'var(--color-macro-fat)',
};

export const numbersRow = (numbers: FoodNumbers) =>
  (['kcal', 'proteinG', 'carbsG', 'fatG'] as NutrientKey[]).map((k) => ({
    label: NUTRIENT_LABEL[k],
    value: numbers[k] === undefined ? '—' : Math.round(numbers[k] as number).toLocaleString('en-US'),
    ...(k === 'kcal' ? {} : { unit: 'g', dot: MACRO_COLOUR[k as MacroKey] }),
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
  if (sheet.kind === 'new-food') return <NewFoodSheet {...shared} name={sheet.name} barcode={sheet.barcode} />;
  if (sheet.kind === 'scan') return <ScanSheet {...shared} />;
  if (sheet.kind === 'photo') return <PhotoSheet key={sheet.photo.slice(-32)} {...shared} photo={sheet.photo} />;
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
        <PrimaryButton onClick={() => open({ kind: 'pick', mealId: meal.id })}>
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

const PickSheet: React.FC<MealSheetProps> = ({ mealOnDay, data, onChange, day, back, open, setSheets }) => {
  const [query, setQuery] = useState('');
  // As it was when the list opened, so a food just added doesn't jump to the top under the athlete's thumb.
  const [listed] = useState(data);
  const [recent] = useState(() => recentFoods(data));
  const [added, setAdded] = useState<string[]>([]);
  const searching = query.trim().length > 0;
  const foods = useMemo(() => searchFoods(query, listed).filter((f) => searching || !recent.some((r) => r.key === f.id)), [query, listed, recent, searching]);
  const { meal } = mealOnDay;
  const log = (key: string, food: Pick<FoodEntry, 'name' | 'amount' | 'unit' | 'numbers' | 'foodId' | 'kind'>) => {
    onChange((d) => addEntry(d, { ...food, id: newNutritionId(), date: day.date, mealId: meal.id, mealName: meal.name }));
    setAdded((a) => [...a, key]);
  };
  const row = (key: string, food: Pick<FoodEntry, 'name' | 'amount' | 'unit' | 'numbers' | 'foodId' | 'kind'>) => {
    const times = added.filter((k) => k === key).length;
    return (
      <ObjectRow
        key={key}
        title={food.name}
        meta={[food.numbers.kcal !== undefined && `${Math.round(food.numbers.kcal)} kcal`, formatAmount(food.amount, food.unit), times > 0 && (times === 1 ? 'Added' : `Added ${times} times`)]}
        onOpen={food.foodId ? () => open({ kind: 'food', mealId: meal.id, foodId: food.foodId }) : undefined}
        action={<HeaderActionButton icon={Plus} label={`Add ${food.name}`} onClick={() => log(key, food)} />}
      />
    );
  };
  return (
    <Sheet
      title={meal.name}
      onClose={back}
      footer={
        <>
          <button type="button" className="wk-btn-secondary flex-1" onClick={() => open({ kind: 'new-food', mealId: meal.id, name: query.trim() })}>
            New food
          </button>
          {added.length > 0 && (
            <PrimaryButton half onClick={() => setSheets([])}>
              Done
            </PrimaryButton>
          )}
        </>
      }
    >
      <div className="flex items-center gap-2">
        <input type="search" className="wk-field min-w-0 flex-1" placeholder="Search foods" aria-label="Search foods" value={query} onChange={(e) => setQuery(e.target.value)} />
        <HeaderActionButton icon={ScanBarcode} label="Scan a barcode" onClick={() => open({ kind: 'scan', mealId: meal.id })} />
        <PhotoInputButton icon={Camera} label="Photo of food" onFile={(file) => void shrinkFoodPhoto(file).then(({ dataUrl }) => open({ kind: 'photo', mealId: meal.id, photo: dataUrl }), () => undefined)} />
      </div>
      {!searching && recent.length > 0 && (
        <section aria-labelledby="foods-recent">
          <h4 id="foods-recent" className="wk-subhead">Recent</h4>
          <ObjectRowList ariaLabel="Recent foods">{recent.map(({ key, ...food }) => row(key, food))}</ObjectRowList>
        </section>
      )}
      {foods.length ? (
        <section aria-label="Foods">
          {!searching && recent.length > 0 && <h4 className="wk-subhead">All foods</h4>}
          <ObjectRowList ariaLabel="Foods">
            {foods.map((f) => row(f.id, { name: f.name, amount: f.usual, unit: f.unit, numbers: numbersForAmount(f, f.usual), foodId: f.id, kind: f.kind }))}
          </ObjectRowList>
        </section>
      ) : (
        searching && <p className="wk-body">No food called “{query.trim()}” yet. Add it from its label with New food, and it's saved for next time.</p>
      )}
    </Sheet>
  );
};

type ScanState = 'starting' | 'scanning' | 'blocked' | 'no-camera' | 'looking' | 'not_found' | 'offline';

/** Adds a food saved here to the shared list, and keeps the list's entry: its first one is the one everybody has. */
function shareInBackground(food: Food, onChange: MealSheetProps['onChange']) {
  void shareScannedFood(food).then((listed) => {
    if (listed) onChange((d) => ({ ...d, foods: d.foods.map((f) => (f.id !== food.id ? f : f.id === listed.id ? listed : { ...f, shared: true })) }));
  });
}

/** The camera on a product's barcode, or the number typed. A product scanned before needs no connection. */
const ScanSheet: React.FC<MealSheetProps> = ({ mealOnDay, data, onChange, back, open, setSheets }) => {
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<ScanState>('starting');
  const [code, setCode] = useState<string>();
  const [typed, setTyped] = useState('');
  const [round, setRound] = useState(0);
  const foods = useRef(data);
  foods.current = data;
  const closed = useRef(false);
  useEffect(() => {
    closed.current = false;
    return () => { closed.current = true; };
  }, []);

  const lookUp = async (found: string) => {
    triggerHaptic('success');
    setCode(found);
    const show = (foodId: string) =>
      setSheets((s) => [...s.filter((x) => x.kind !== 'scan' && x.kind !== 'pick'), { kind: 'food', mealId: mealOnDay.meal.id, foodId }]);
    const saved = allFoods(foods.current).find((f) => f.barcode === found);
    if (saved) {
      shareInBackground(saved, onChange);
      return show(saved.id);
    }
    setState('looking');
    const result = await lookUpBarcode(found);
    if (closed.current) return;
    if (result.status !== 'found') return setState(result.status);
    onChange((d) => ({ ...d, foods: [result.food, ...d.foods.filter((f) => f.id !== result.food.id)] }));
    show(result.food.id);
  };

  useEffect(() => {
    // Below zero: a number was typed, so the camera isn't needed.
    if (round < 0) return;
    let stopped = false;
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('no camera');
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } });
        if (stopped || !video.current) return stop();
        video.current.srcObject = stream;
        await video.current.play();
        const read = await createFrameReader();
        if (stopped) return;
        setState('scanning');
        const next = async () => {
          const found = video.current ? await read(video.current) : undefined;
          if (stopped) return;
          if (found) {
            stop();
            void lookUp(found);
          } else timer = setTimeout(next, 120);
        };
        void next();
      } catch (problem) {
        if (stopped) return;
        stop();
        const name = problem instanceof DOMException ? problem.name : '';
        if (name === 'NotAllowedError' || name === 'SecurityError') return setState('blocked');
        // Another app can hold the camera for a moment, so it gets one more try by itself.
        if (round === 0 && navigator.mediaDevices) setTimeout(() => !closed.current && setRound((n) => (n === 0 ? 1 : n)), 600);
        else setState('no-camera');
      }
    })();
    return stop;
    // The camera starts once for each try; a lookup reads the latest foods itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [round]);

  const typedCode = readBarcodeNumber(typed);
  const isCameraOn = state === 'starting' || state === 'scanning';
  const canType = isCameraOn || state === 'blocked' || state === 'no-camera';
  const again = () => {
    setState('starting');
    setCode(undefined);
    setTyped('');
    setRound((n) => Math.max(1, n + 1));
  };
  return (
    <Sheet title="Scan a barcode" onClose={back}>
      {isCameraOn && (
        <video ref={video} muted playsInline aria-label="Camera" className="w-full object-cover" style={{ aspectRatio: '4 / 3', borderRadius: 'var(--radius-control)', background: 'var(--color-bg-surface-raised)' }} />
      )}
      <p className="wk-body" role="status">
        {state === 'starting' && 'Starting the camera…'}
        {state === 'scanning' && 'Hold the barcode in the middle of the picture.'}
        {state === 'looking' && 'Finding the product…'}
        {state === 'blocked' && "Treise isn't allowed to use the camera. Allow it for this site in your browser's settings, or type the number under the barcode."}
        {state === 'no-camera' && "The camera didn't start. Close any other app that's using it and try again, or type the number under the barcode."}
        {state === 'not_found' && `No product found for ${code}. Add it once from its label, and the barcode finds it next time, for everyone.`}
        {state === 'offline' && "Couldn't reach the product list. Check your connection, then try again, or add the food from its label."}
      </p>
      {(state === 'not_found' || state === 'offline') && (
        <div className="flex gap-3">
          <button type="button" className="wk-btn-secondary flex-1" onClick={state === 'offline' && code ? () => void lookUp(code) : again}>
            {state === 'offline' ? 'Try again' : 'Scan again'}
          </button>
          <PrimaryButton half onClick={() => open({ kind: 'new-food', mealId: mealOnDay.meal.id, name: '', barcode: code })}>
            Add from label
          </PrimaryButton>
        </div>
      )}
      {(state === 'no-camera' || state === 'blocked') && (
        <button type="button" className="wk-btn-secondary w-full" onClick={again}>
          Try again
        </button>
      )}
      {canType && (
        <form className="flex items-end gap-3" onSubmit={(e) => { e.preventDefault(); if (typedCode) { setRound(-1); void lookUp(typedCode); } }}>
          <label className="flex flex-col gap-2 min-w-0 flex-1">
            <span className="wk-meta-title">Or type the number</span>
            <input type="text" inputMode="numeric" autoComplete="off" className="wk-field" value={typed} onChange={(e) => setTyped(e.target.value)} />
          </label>
          <button type="submit" className="wk-btn-secondary" disabled={!typedCode}>Find</button>
        </form>
      )}
      {typed.replace(/\D/g, '').length >= 12 && !typedCode && canType && <p className="wk-caption" role="status">That isn't a product barcode. Check each digit.</p>}
      <p className="wk-caption">Finds products in Treise's shared food list, then in Open Food Facts, a free public one. Only the barcode's number is sent; the picture stays on your phone.</p>
    </Sheet>
  );
};

const KIND_LABEL: Record<FoodKind, string> = { protein: 'Protein', carbs: 'Carbs', fat: 'Fat', greens: 'Veg', other: 'Other' };

type PhotoDraft = { key: string; name: string; grams: string; draft: NumberDraft };

/** The model's best guess at a food photo. Each food can be fixed or taken off; nothing is logged until Add. */
const PhotoSheet: React.FC<MealSheetProps & { photo: string }> = ({ mealOnDay, onChange, day, back, setSheets, photo }) => {
  const { meal } = mealOnDay;
  const [state, setState] = useState<FoodPhotoGuess['status'] | 'looking'>('looking');
  const [items, setItems] = useState<PhotoDraft[]>([]);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let live = true;
    setState('looking');
    void guessFoodPhoto(photo.slice(photo.indexOf(',') + 1)).then((guess) => {
      if (!live) return;
      if (guess.status === 'guessed') setItems(guess.items.map((it, i) => ({ key: `${tries}-${i}`, name: it.name, grams: String(it.grams), draft: draftOf(it.numbers) })));
      setState(guess.status);
    });
    return () => {
      live = false;
    };
  }, [photo, tries]);
  const change = (key: string, next: Partial<PhotoDraft>) => setItems((list) => list.map((it) => (it.key === key ? { ...it, ...next } : it)));
  // A new weight scales that food's numbers with it.
  const changeGrams = (it: PhotoDraft, text: string) => {
    const before = readNumber(it.grams);
    const after = readNumber(text);
    change(it.key, { grams: text, ...(before && after ? { draft: draftOf(scaleNumbers(numbersOf(it.draft), after / before)) } : {}) });
  };
  const ready = items.filter((it) => it.name.trim().length > 1 && readNumber(it.grams));
  const add = () => {
    if (!ready.length) return;
    triggerHaptic('medium');
    onChange((d) =>
      ready.reduce(
        (next, it) => addEntry(next, { id: newNutritionId(), date: day.date, mealId: meal.id, mealName: meal.name, name: it.name.trim(), amount: readNumber(it.grams) as number, unit: 'g', numbers: numbersOf(it.draft) }),
        d
      )
    );
    setSheets([{ kind: 'meal', mealId: meal.id }]);
  };
  return (
    <Sheet
      title="Food photo"
      onClose={back}
      footer={
        state === 'guessed' ? (
          <PrimaryButton disabled={!ready.length} onClick={add}>
            {`Add to ${meal.name}`}
          </PrimaryButton>
        ) : state === 'unavailable' ? (
          <button type="button" className="wk-btn-secondary w-full" onClick={() => setTries((t) => t + 1)}>
            Try again
          </button>
        ) : undefined
      }
    >
      <img src={photo} alt="Your food photo" className="w-full rounded-2xl object-cover" style={{ maxHeight: 200 }} />
      <p className="wk-body" aria-live="polite">
        {state === 'looking' && 'Looking at your food…'}
        {state === 'guessed' && (items.length ? 'A best guess from the photo. Check each food and fix anything that\'s off before you add it.' : 'Every food is off the list. Go back to search for the food instead.')}
        {state === 'no_food' && 'No food found in this photo. Take another, or go back and search for the food.'}
        {state === 'unavailable' &&
          "Treise couldn't read the photo. Photo guesses need a connection and the cloud coach turned on in Settings. You can also go back and search for the food."}
      </p>
      {state === 'guessed' &&
        items.map((it) => (
          <section key={it.key} aria-label={it.name || 'Food'} className="flex flex-col gap-3">
            <div className="flex items-end gap-2">
              <label className="flex flex-col gap-2 min-w-0 flex-1">
                <span className="wk-meta-title">Name</span>
                <input type="text" className="wk-field" value={it.name} onChange={(e) => change(it.key, { name: e.target.value })} />
              </label>
              <HeaderActionButton icon={Trash2} label={`Take ${it.name || 'this food'} off`} onClick={() => setItems((list) => list.filter((x) => x.key !== it.key))} />
            </div>
            <NumberField label="Amount" unit="g" value={it.grams} onChange={(v) => changeGrams(it, v)} />
            <NumberGrid draft={it.draft} onChange={(draft) => change(it.key, { draft })} />
          </section>
        ))}
    </Sheet>
  );
};

const NewFoodSheet: React.FC<MealSheetProps & { name: string; barcode?: string }> = ({ mealOnDay, onChange, back, setSheets, name: startName, barcode }) => {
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
    const food: Food = {
      id: barcode ? productFoodId(barcode) : `own-${newNutritionId()}`, name: name.trim(), kind, unit, per: size as number, usual: size as number, numbers: numbersOf(draft),
      ...(barcode ? { barcode, source: 'label' as const } : {}),
    };
    onChange((d) => ({ ...d, foods: [food, ...d.foods.filter((f) => f.id !== food.id)] }));
    if (barcode) shareInBackground(food, onChange);
    // On to how much of it was eaten, in place of this form and the search behind it.
    setSheets((s) => [...s.filter((x) => x.kind !== 'new-food' && x.kind !== 'pick' && x.kind !== 'scan'), { kind: 'food', mealId: mealOnDay.meal.id, foodId: food.id }]);
  };
  return (
    <Sheet
      title="New food"
      onClose={back}
      footer={
        <PrimaryButton disabled={!ready} onClick={save}>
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
      {barcode && <p className="wk-caption">With its calories, protein, carbs and fat, this is added to the shared food list for everyone who scans it. Nothing about you is sent with it.</p>}
    </Sheet>
  );
};

export function Segments<T extends string>({ label, labelHidden, options, value, onSelect }: { label: string; labelHidden?: boolean; options: Array<[T, string]>; value: T; onSelect: (v: T) => void }) {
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
    // Back to the meal, past the food list or scanner it was picked from.
    setSheets((s) => s.slice(0, -1).filter((x) => x.kind !== 'pick' && x.kind !== 'scan'));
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
          <PrimaryButton half disabled={!amount} onClick={save}>
            {entry ? 'Save' : 'Add'}
          </PrimaryButton>
        </>
      }
    >
      <div ref={body}>
        <NumberField label="Amount" unit={base.unit === 'item' ? 'items' : base.unit} value={amountText} onChange={setAmountText} />
      </div>
      <StatRow sentenceLabels flush fitContent stats={numbersRow(numbers)} />
      {base.foodId?.startsWith('barcode-') && (
        <p className="wk-caption">{data.foods.find((f) => f.id === base.foodId)?.source === 'label' ? 'Typed from its label.' : 'From Open Food Facts.'} Check the numbers against the label.</p>
      )}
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

const NO_TARGET: Record<NoTarget, string> = {
  referred: MEDICAL_BOUNDARY.foodCautionReply,
  under_18: "Treise doesn't set calorie targets under 18. Please ask a doctor or registered dietitian.",
  underweight: "Your weight is already low for your height, so Treise won't set a target to lose more. Please talk to a doctor or registered dietitian.",
  too_low: `This comes out under ${LOWEST_DAILY_KCAL.toLocaleString('en-US')} calories a day, so Treise won't set it. Please talk to a doctor or registered dietitian.`,
};

/** Calories and macros from weight and goal, and how they're worked out. */
const TargetsSection: React.FC<SheetsProps & { onClose: () => void }> = ({ known, stepsPerDay, onChange, onDetails, today, onClose }) => {
  const units = useUnits();
  const [asked] = useState(() => missingDetails(known));
  const [height, setHeight] = useState('');
  const [age, setAge] = useState('');
  const [sex, setSex] = useState<Gender>();
  const inRange = (text: string, min: number, max: number) => {
    const n = readNumber(text);
    return n !== undefined && n >= min && n <= max ? Math.round(n) : undefined;
  };
  const typed: BodyDetails = {
    ...(asked.includes('heightCm') ? { heightCm: inRange(height, 100, 250) } : {}),
    ...(asked.includes('age') ? { ageYears: inRange(age, 10, 100) } : {}),
    ...(asked.includes('sex') ? { sex } : {}),
  };
  const basis: KnownBasis = { ...known, heightCm: known.heightCm ?? typed.heightCm, age: known.age ?? typed.ageYears, sex: known.sex ?? typed.sex };
  const worked = isComplete(basis) ? workOutTarget(basis) : undefined;
  if (known.referred) return <p className="wk-body">{NO_TARGET.referred}</p>;
  if (asked.includes('weightKg')) {
    return <p className="wk-body">Log your weight on Progress first. Your calories are worked out from your weight and goal.</p>;
  }
  return (
    <>
      {asked.length > 0 && (
        <>
          <p className="wk-body">Your calories depend on these too.</p>
          {(asked.includes('heightCm') || asked.includes('age')) && (
            <div className="grid grid-cols-2 gap-3">
              {asked.includes('heightCm') && <NumberField label="Height" unit="cm" value={height} onChange={setHeight} />}
              {asked.includes('age') && <NumberField label="Age" unit="years" value={age} onChange={setAge} />}
            </div>
          )}
          {asked.includes('sex') && <Segments label="Sex" options={[['male', 'Male'], ['female', 'Female']]} value={sex as Gender} onSelect={setSex} />}
        </>
      )}
      {typeof worked === 'string' && <p className="wk-body" role="alert">{NO_TARGET[worked]}</p>}
      {worked && typeof worked !== 'string' && (
        <>
          <StatRow sentenceLabels flush fitContent stats={numbersRow(worked.numbers)} />
          <ObjectRowList ariaLabel="How it's worked out">
            <ObjectRow
              title="You burn about"
              meta={[`${worked.restingKcal.toLocaleString('en-US')} at rest`, `${known.workoutsPerWeek} workouts a week`, stepsPerDay ? `${Math.round(stepsPerDay).toLocaleString('en-US')} steps a day` : 'no steps logged']}
              figure={{ value: worked.burnKcal.toLocaleString('en-US'), unit: 'kcal' }}
            />
            <ObjectRow
              title={`${GOAL_DISPLAY_NAME[known.goal]} at ${units.formatPrecise(basis.weightKg as number)}`}
              meta={[describeTargetPace(worked, units.formatPrecise)]}
              figure={worked.changeKcal ? { value: `${worked.changeKcal < 0 ? '−' : '+'}${Math.abs(worked.changeKcal).toLocaleString('en-US')}`, unit: 'kcal' } : undefined}
            />
          </ObjectRowList>
        </>
      )}
      <p className="wk-caption">
        This is an estimate. It changes with your weight, goal, workouts and steps. If you're pregnant, or have a health condition or a history of disordered eating, follow your doctor's or dietitian's numbers instead.
      </p>
      {asked.length > 0 && (
        <PrimaryButton
          disabled={!worked || typeof worked === 'string'}
          onClick={() => {
            if (!isComplete(basis)) return;
            triggerHaptic('medium');
            onDetails(typed);
            onChange((d) => setGoalTarget(d, basis, today));
            onClose();
          }}
        >
          Use these targets
        </PrimaryButton>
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

const PlanSection: React.FC<SheetsProps & { onClose: () => void }> = ({ data, known, onChange, planText, onPlanTextUsed, onClose }) => {
  const [text, setText] = useState(planText ?? '');
  const [plan, setPlan] = useState(() => (planText ? parseMealPlan(planText) : undefined));
  const replaces = data.meals.some((m) => m.suggestions.length);
  // The plan brings the foods; the athlete's own target sets the amounts.
  const result = plan && applyMealPlan(data, plan);
  const meals = plan && result && plan.meals.length ? result.meals : [];
  const fitted = Boolean(plan && meals.some((m, i) => m !== plan.meals[i] && m.suggestions.some((x, k) => x !== plan.meals[i].suggestions[k])));
  const mine = currentTarget(data)?.every;
  const useful = Boolean(plan?.meals.length);
  if (!plan) {
    return (
      <>
        <label className="flex flex-col gap-2">
          <span className="wk-meta-title">Paste your plan</span>
          <textarea
            className="wk-textarea"
            rows={9}
            value={text}
            placeholder={'Training days\nMeal 1: Oats 80 g, Eggs 3\nMeal 2: Chicken breast 180 g, Rice 70 g\n\nRest days\nMeal 1: …'}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        <p className="wk-caption">Any number of meals works. Leave out “Training days” and “Rest days” if every day is the same. Calories and macros come from your weight and goal, not the plan.</p>
        <PrimaryButton disabled={!text.trim()} onClick={() => setPlan(parseMealPlan(text))}>
          Check plan
        </PrimaryButton>
      </>
    );
  }
  const kinds = (['every', 'training', 'rest'] as const).filter((k) => meals.some((m) => m.suggestions.some((s) => s.days === k)));
  const targetLine = (n: FoodNumbers) =>
    NUTRIENT_KEYS.filter((k) => n[k] !== undefined).map((k) => (k === 'kcal' ? `${(n[k] as number).toLocaleString('en-US')} kcal` : `${n[k]} g ${NUTRIENT_LABEL[k].toLowerCase()}`));
  return (
    <>
      {!useful && <p className="wk-body">No meals found. Put each meal on its own line, like “Meal 1: Oats 80 g, Eggs 3”.</p>}
      {mine && Object.keys(mine).length > 0 && useful && (
        <ObjectRowList ariaLabel="Targets">
          <ObjectRow title="Your target" meta={targetLine(mine)} />
        </ObjectRowList>
      )}
      {useful && !mine && missingDetails(known).length > 0 && (
        <p className="wk-body">Add your details under Targets, and Treise fits these amounts to your weight and goal.</p>
      )}
      {fitted && <p className="wk-body">The plan's foods, in amounts that fit your target.</p>}
      {kinds.map((k) => (
        <section key={k} aria-label={DAYS_LABEL[k]}>
          <h4 className="wk-subhead">{DAYS_LABEL[k]}</h4>
          <ObjectRowList>
            {meals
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
      {useful && replaces && <p className="wk-caption">This replaces your meals and what they suggest. Food you've logged stays.</p>}
      <div className="flex gap-3">
        <button type="button" className="wk-btn-secondary flex-1" onClick={() => setPlan(undefined)}>
          Edit text
        </button>
        {useful && (
          <PrimaryButton
            half
            onClick={() => {
              triggerHaptic('medium');
              onChange((d) => applyMealPlan(d, plan));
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
