import { experienceFromHistory } from '../../services/athleteGoals';
import { WeightUnit, resolveHeightUnit } from '../../utils/units';
import React, { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronLeft, FileSpreadsheet, History, Upload, X } from 'lucide-react';
import {
  BiometricLog,
  CustomGoal,
  ExerciseDefinition,
  ExperienceLevel,
  Gender,
  GoalPhase,
  HabitAnchor,
  WeekdayShort,
  HomeEquipmentTag,
  ProgramSplitType,
  TrainingLocation,
  UserProfile,
} from '../../engine/types';
import { DetectedActivity } from '../../engine/activeDays';
import { SEED_EXERCISES } from '../../services/seedData';
import { ParsedProgramImport } from '../../services/spreadsheetProgramImport';
import { CompetitorCsvImportResult } from '../../services/competitorCsvImport';
import { ImportModalMode, ImportProgramModal } from '../program/ImportProgramModal';
import { triggerHaptic } from '../../utils/haptics';
import { trackMetric } from '../../services/telemetry';
import {
  getHealthConnectStatus,
  HealthConnectStatus,
  onHealthConnectStatus,
  requestHealthConnectPermission,
  startHealthConnectBridge,
} from '../../services/healthConnectBridge';
import {
  formatOnboardingHealthSummary,
  importFromHealthConnectBridge,
  isIosPlatform,
  OnboardingHealthImportResult,
  resolveNativeHealthHubName,
} from '../../services/onboardingHealthImport';
import { HealthConnectIllustration, SessionsIllustration } from './OnboardingIllustrations';
import { CONTROLLED_VOCABULARY, HOME_EQUIPMENT_TAGS, homeEquipmentLabel } from '../../engine/contentStrategy';
import { HeaderActionButton } from '../common/Header';
import {
  FOUR_DAY_PLAN_FROM_DAYS,
  MIN_TRAINING_DAYS,
  TRAINING_WEEKDAYS,
  backToBackTrainingDays,
  formatTrainingDays,
  planTypeForTrainingDays,
  trainingDaysAnswered,
  trainingDaysOf,
} from '../../services/sessionSchedule';

/**
 * Onboarding in three screens, each led by what Treise does for the athlete:
 *   1. What Treise does + the goal (or import a plan or log, which skips screen 2).
 *   2. Your setup: where you usually train, home gear when Home is picked, and training age.
 *   3. Apple Health / Health Connect, only inside the iPhone and Android apps.
 * Body stats come from the health connection or later, where they are used; never typed here.
 */
export type OnboardingStep = 1 | 2 | 3;
/** Screens a new athlete sees: the health screen only inside the iPhone and Android apps. */
export const ONBOARDING_TOTAL_STEPS = 3;
/** Step index for the standalone "Where you train" editor opened from Settings/Program. */
export const ONBOARDING_LOCATION_STEP: OnboardingStep = 2;

export interface OnboardingModalProps {
  profile: UserProfile;
  /** Exercise catalog used by the onboarding program & history importer (defaults to built-in catalog). */
  exerciseCatalog?: ExerciseDefinition[];
  /** Pass ONBOARDING_LOCATION_STEP (2) to open straight on the setup screen (used to edit places and home gear later). */
  initialStep?: OnboardingStep;
  onCompleteOnboarding: (updated: {
    goalPhase: GoalPhase;
    programType: ProgramSplitType;
    activeLocation: TrainingLocation;
    availableLocations: TrainingLocation[];
    homeEquipment: HomeEquipmentTag[];
    athlete?: {
      gender: Gender;
      sexEntered?: boolean;
      age?: number;
      ageEntered?: boolean;
      measuredHeightCm?: number;
      experienceLevel: ExperienceLevel;
      weightUnit: WeightUnit;
      heightUnit?: 'cm' | 'ft_in';
      bodyweightKg?: number;
    };
    /** Optional manual bodyweight (no longer asked in onboarding; kept for the App's merge path). */
    manualBaselineBiometric?: {
      bodyweightKg?: number;
    };
    /** Optional existing spreadsheet program (plus optional historical sets) imported during onboarding. */
    importedSpreadsheet?: {
      parsed: ParsedProgramImport;
      activateProgram: boolean;
      importHistory: boolean;
    };
    /** Optional historical workout CSV (Hevy, Strong, FitNotes) imported during onboarding. */
    importedCompetitorHistory?: CompetitorCsvImportResult;
    /** True when the athlete connected Apple Health or Health Connect during onboarding. */
    healthConnectConnected?: boolean;
    /** Historical biometric/recovery/body/step logs imported from the health connection during onboarding. */
    importedBiometrics?: BiometricLog[];
    /** Recent workout/activity sessions imported from the health connection during onboarding. */
    importedActivities?: DetectedActivity[];
    /** Reps-in-the-tank column: on for anyone already lifting, off for new lifters. */
    showRirTracking?: boolean;
    /** Habit anchor: the training days picked on screen 2 (an empty list is "It varies"). */
    habitAnchor?: HabitAnchor;
    /** A goal of the athlete's own (set later on Progress; not asked here). */
    ownGoal?: { exerciseId: string; metric: CustomGoal['metric']; target: number };
  }) => void;
  onClose: () => void;
  onNotify?: (toast: { tag: string; message: string; title?: string }) => void;
  /** Render inline inside a Design System showcase specimen frame instead of a full-screen dialog. */
  inline?: boolean;
  /** Design-system specimens only: show the health screen outside the native apps. */
  forceHealthStep?: boolean;
}

/** The goal shapes the plan's sets, reps and effort (see starterPlan.ts). Names match GOAL_DISPLAY_NAME. */
const GOALS: { id: GoalPhase; label: string; detail: string }[] = [
  { id: 'Lean Bulk', label: 'Build Muscle', detail: 'Add size and strength' },
  { id: 'Cut / Recomp', label: 'Get Lean', detail: 'Lose fat while you keep or build muscle' },
  { id: 'Maingain', label: 'Stay Lean', detail: 'Get stronger at the weight you are' },
];

/** Where an athlete usually trains. Bodyweight is not a place: it is what Home means with no gear, and a one-tap switch on any day. */
type UsualPlace = 'gym' | 'home';
const USUAL_PLACES: { id: UsualPlace; label: string }[] = [
  { id: 'gym', label: CONTROLLED_VOCABULARY.locations.gym.label },
  { id: 'home', label: CONTROLLED_VOCABULARY.locations.home.label },
];

const HOME_EQUIPMENT_OPTIONS: { id: HomeEquipmentTag; label: string }[] = HOME_EQUIPMENT_TAGS.map((id) => ({
  id,
  label: homeEquipmentLabel(id),
}));

const EXPERIENCE_CHOICES: { id: ExperienceLevel; label: string }[] = [
  { id: 'new', label: 'New' },
  { id: 'intermediate', label: '1–3 years' },
  { id: 'experienced', label: '3+ years' },
];

/** Pounds where gyms use them; everyone else starts in kilograms (changeable in Settings). */
const defaultUnit = (): WeightUnit => {
  if (typeof navigator === 'undefined') return 'kg';
  return /^en-(US|LR)$|^my\b/i.test(navigator.language || '') ? 'lb' : 'kg';
};

const focusRingClass =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-text-primary)]';

/** A selectable row or tile: a white ring when chosen (mint means progress, not selection). */
const choiceStyle = (selected: boolean): React.CSSProperties => ({
  background: selected ? 'var(--color-state-selected-soft)' : 'var(--wk-card)',
  border: `1px solid ${selected ? 'var(--color-state-selected)' : 'var(--color-border-subtle)'}`,
  borderRadius: 12,
  minHeight: 44,
  transition: 'background 150ms, border-color 150ms',
});

const pillStyle = (selected: boolean): React.CSSProperties => ({
  ...choiceStyle(selected),
  borderRadius: 999,
  padding: '0 16px',
  gap: 8,
  color: selected ? 'var(--color-text-primary)' : 'var(--color-text-secondary)',
});

/** Usual places from a saved profile: its gym/home places, else today's place, else the gym. */
const initialPlaces = (profile: UserProfile, returning: boolean): UsualPlace[] => {
  if (!returning) return ['gym'];
  const saved = (profile.availableLocations ?? []).filter((l): l is UsualPlace => l === 'gym' || l === 'home');
  if (saved.length > 0) return saved;
  const active = profile.activeLocation;
  return active === 'gym' || active === 'home' ? [active] : ['gym'];
};

export const OnboardingModal: React.FC<OnboardingModalProps> = ({
  profile,
  exerciseCatalog = SEED_EXERCISES,
  initialStep = 1,
  onCompleteOnboarding,
  onClose,
  onNotify,
  inline = false,
  forceHealthStep = false,
}) => {
  const uid = useId();
  const titleId = inline ? `${uid}-onboarding-title` : 'onboarding-title';
  const placesErrorId = `${uid}-places-error`;
  const daysErrorId = `${uid}-days-error`;
  const returning = !!profile.onboardingCompleted;
  // Opened from Settings to change places or gear: just the setup screen, no introduction.
  const editing = returning && initialStep === ONBOARDING_LOCATION_STEP;
  const [step, setStep] = useState<OnboardingStep>(initialStep);
  const [goal, setGoal] = useState<GoalPhase>(profile.goalPhase || 'Lean Bulk');
  const [places, setPlaces] = useState<UsualPlace[]>(() => initialPlaces(profile, returning));
  const [placesError, setPlacesError] = useState(false);
  // Nothing ticked for new athletes: we never assume gear they may not own (nothing means bodyweight).
  const [homeEquipment, setHomeEquipment] = useState<HomeEquipmentTag[]>(returning ? profile.homeEquipment || [] : []);
  // Training days (H1-19): undefined until answered; an empty list is "It varies".
  const [trainingDays, setTrainingDays] = useState<WeekdayShort[] | undefined>(() =>
    returning && trainingDaysAnswered(profile.habitAnchor) ? trainingDaysOf(profile.habitAnchor) : undefined
  );
  const [daysError, setDaysError] = useState(false);
  const [experienceLevel, setExperienceLevel] = useState<ExperienceLevel>(
    returning ? profile.experienceLevel || 'intermediate' : 'new'
  );

  // Screen 1: import a plan or log instead of building one (skips screen 2).
  const [showImportChoices, setShowImportChoices] = useState(false);
  const [importModalMode, setImportModalMode] = useState<ImportModalMode | null>(null);
  const [importedSpreadsheet, setImportedSpreadsheet] = useState<{
    parsed: ParsedProgramImport;
    activateProgram: boolean;
    importHistory: boolean;
  } | null>(null);
  const [importedCompetitorHistory, setImportedCompetitorHistory] = useState<CompetitorCsvImportResult | null>(null);

  // Screen 3: Apple Health / Health Connect, inside the native apps only.
  const [hcStatus, setHcStatus] = useState<HealthConnectStatus>(() => getHealthConnectStatus());
  const isIosHealth = hcStatus.provider === 'apple_health' || isIosPlatform();
  const healthHubName = resolveNativeHealthHubName(isIosHealth);
  const hasHealthStep = (hcStatus.bridge && hcStatus.available !== false) || forceHealthStep;
  const hcHasAnyPermission = Boolean(hcStatus.granted || hcStatus.stepsGranted || hcStatus.biometricsGranted);
  const [hcSyncing, setHcSyncing] = useState(false);
  const [hcError, setHcError] = useState<string | null>(null);
  const [healthImport, setHealthImport] = useState<OnboardingHealthImportResult | null>(null);
  const autoPullAttemptedRef = useRef(false);

  const weightUnit: WeightUnit = returning ? profile.weightUnit || 'kg' : defaultUnit();
  const heightUnit = returning ? resolveHeightUnit(profile) : weightUnit === 'lb' ? 'ft_in' : 'cm';
  const totalSteps = hasHealthStep ? 3 : 2;

  const headingRef = useRef<HTMLHeadingElement>(null);
  const startedAtRef = useRef<number>(Date.now());

  useEffect(() => {
    if (inline) return;
    startedAtRef.current = Date.now();
    trackMetric('onboarding.started', 1, { mode: editing ? 'edit' : 'initial' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inline]);

  useEffect(() => {
    if (inline) return;
    trackMetric('onboarding.step_viewed', 1, { step: String(step), mode: editing ? 'edit' : 'initial' });
  }, [inline, step, editing]);

  // Live Apple Health / Health Connect bridge status (no-op in a browser).
  useEffect(() => {
    if (inline) return;
    startHealthConnectBridge();
    return onHealthConnectStatus(setHcStatus);
  }, [inline]);

  // Move focus to the new screen's heading so screen readers announce it (not in inline specimens).
  useEffect(() => {
    if (!inline) headingRef.current?.focus({ preventScroll: true });
  }, [inline, step]);

  // Escape closes the returning setup editor.
  useEffect(() => {
    if (inline || !returning) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [inline, onClose, returning]);

  const pullFromHealthNow = async () => {
    setHcSyncing(true);
    setHcError(null);
    try {
      setHealthImport(await importFromHealthConnectBridge());
      triggerHaptic('success');
    } catch {
      setHcError(`Couldn't read ${healthHubName} right now. Connect it later in Settings → Wearable & recovery.`);
    } finally {
      setHcSyncing(false);
    }
  };

  // Back from the system permission sheet with access granted: read the history once.
  useEffect(() => {
    if (inline || editing || step !== 3) return;
    if (hcStatus.bridge && hcHasAnyPermission && !healthImport && !hcSyncing && !autoPullAttemptedRef.current) {
      autoPullAttemptedRef.current = true;
      void pullFromHealthNow();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inline, editing, step, hcStatus.bridge, hcHasAnyPermission]);

  const goTo = (next: OnboardingStep) => {
    triggerHaptic('light');
    setStep(next);
  };

  const hasImport = Boolean(importedSpreadsheet || importedCompetitorHistory);
  const importedDates = [
    ...(importedSpreadsheet?.importHistory ? importedSpreadsheet.parsed.historicalWorkouts.map((w) => w.date) : []),
    ...(importedCompetitorHistory ? importedCompetitorHistory.workouts.map((w) => w.date) : []),
  ];
  // An import answers "how long have you lifted?" from its own dates; a plan alone means already training.
  const resolvedExperience: ExperienceLevel = editing
    ? profile.experienceLevel || experienceLevel
    : hasImport
    ? importedDates.length > 0
      ? experienceFromHistory(importedDates)
      : 'intermediate'
    : experienceLevel;

  const finish = () => {
    triggerHaptic('success');
    if (!inline && !editing) {
      const elapsedSec = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000));
      trackMetric('onboarding.duration_sec', elapsedSec, {
        mode: 'initial',
        health_connected: String(Boolean(healthImport)),
      });
    }
    // Usual places, then bodyweight: everyone can switch a session to bodyweight on any day.
    const usual: TrainingLocation[] = places.length > 0 ? places : ['gym'];
    const availableLocations: TrainingLocation[] = [...usual, 'travel'];
    const current = profile.activeLocation;
    const activeLocation: TrainingLocation =
      editing && current && (current === 'travel' || usual.includes(current)) ? current : usual.includes('gym') ? 'gym' : 'home';
    // Gear is kept only when Home is a usual place; nothing ticked means bodyweight at home.
    const resolvedHomeEquipment = usual.includes('home') ? homeEquipment : editing ? profile.homeEquipment || [] : [];

    onCompleteOnboarding({
      goalPhase: editing ? profile.goalPhase || goal : goal,
      // A new athlete's plan follows their training days: 4 or more days, the 4-workout plan.
      programType: returning && profile.programType ? profile.programType : planTypeForTrainingDays(trainingDays?.length ?? 0),
      activeLocation,
      availableLocations,
      homeEquipment: resolvedHomeEquipment,
      athlete: {
        gender: healthImport?.gender ?? profile.gender,
        ...(healthImport?.gender ? { sexEntered: true } : {}),
        ...(healthImport?.age ? { age: healthImport.age, ageEntered: true } : {}),
        ...(healthImport?.latestHeightCm ? { measuredHeightCm: healthImport.latestHeightCm } : {}),
        experienceLevel: resolvedExperience,
        weightUnit,
        heightUnit,
        ...(healthImport?.latestBodyweightKg ? { bodyweightKg: healthImport.latestBodyweightKg } : {}),
      },
      ...(healthImport ? { healthConnectConnected: true } : {}),
      ...(healthImport && healthImport.biometrics.length > 0 ? { importedBiometrics: healthImport.biometrics } : {}),
      ...(healthImport && healthImport.activities.length > 0 ? { importedActivities: healthImport.activities } : {}),
      ...(importedSpreadsheet ? { importedSpreadsheet } : {}),
      ...(importedCompetitorHistory ? { importedCompetitorHistory } : {}),
      showRirTracking: editing ? profile.workoutDisplay?.showRirTracking : resolvedExperience !== 'new',
      // Skipped (an imported plan skips screen 2): left unanswered, so Program asks once later.
      habitAnchor: trainingDays !== undefined ? { ...(returning ? profile.habitAnchor : {}), preferredDays: trainingDays } : returning ? profile.habitAnchor : undefined,
    });
    onClose();
    if (!inline) window.scrollTo({ top: 0 });
  };

  // A plan or log imported on screen 1 skips setup: on to the health screen, or done. (The importer
  // closes before it hands the file over, so this follows the import itself, not the importer.)
  useEffect(() => {
    if (inline || editing || step !== 1 || !hasImport) return;
    if (hasHealthStep) goTo(3);
    else finish();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [importedSpreadsheet, importedCompetitorHistory]);

  const continueFromSetup = () => {
    if (places.length === 0) {
      triggerHaptic('warning');
      setPlacesError(true);
      return;
    }
    if (trainingDays === undefined || (trainingDays.length > 0 && trainingDays.length < MIN_TRAINING_DAYS)) {
      triggerHaptic('warning');
      setDaysError(true);
      return;
    }
    if (editing || !hasHealthStep) finish();
    else goTo(3);
  };

  const goBack = () => {
    if (step === 3 && hasImport) {
      // Back to screen 1 drops the import, so the athlete can choose again.
      setImportedSpreadsheet(null);
      setImportedCompetitorHistory(null);
      goTo(1);
      return;
    }
    goTo((step - 1) as OnboardingStep);
  };

  const toggleTrainingDay = (d: WeekdayShort) => {
    triggerHaptic('light');
    setDaysError(false);
    setTrainingDays((prev) => TRAINING_WEEKDAYS.filter((x) => (x === d ? !prev?.includes(d) : Boolean(prev?.includes(x)))));
  };
  const backToBack = trainingDays ? backToBackTrainingDays(trainingDays) : null;
  const trainingDaysCaption =
    trainingDays === undefined
      ? 'Your workouts go on these days, in plan order.'
      : trainingDays.length === 0
        ? 'Each workout goes on the first day your muscles have recovered.'
        : backToBack
          ? `${formatTrainingDays(backToBack, true)} are in a row, so some muscles won't have recovered. A day off between them helps.`
          : editing || trainingDays.length < MIN_TRAINING_DAYS
            ? 'Your workouts go on these days, in plan order.'
            : trainingDays.length >= FOUR_DAY_PLAN_FROM_DAYS
              ? `${trainingDays.length} days: a plan with 4 workouts a week.`
              : `${trainingDays.length} days: a plan with 3 workouts a week. A missed day never drops a workout; it waits for the next one.`;

  const togglePlace = (id: UsualPlace) => {
    triggerHaptic('light');
    setPlacesError(false);
    setPlaces((prev) => (prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id].sort((a, b) => (a === 'gym' ? -1 : b === 'gym' ? 1 : 0))));
  };

  const healthSummary = healthImport ? formatOnboardingHealthSummary(healthImport, weightUnit, heightUnit) : null;
  const HeadingTag = inline ? 'h4' : 'h1';

  const heading = (text: string, className = 'wk-page-title') => (
    <HeadingTag id={titleId} ref={headingRef} tabIndex={inline ? undefined : -1} className={`${className} outline-none mt-3`}>
      {text}
    </HeadingTag>
  );

  const evidence = (text: string) => (
    <p className="wk-caption mt-2" style={{ color: 'var(--color-text-muted)' }}>
      {text}
    </p>
  );

  const primaryButton = (label: string, onClick: () => void, disabled = false) => (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`wk-button w-full active:scale-[0.98] transition-transform disabled:opacity-60 ${focusRingClass}`}
      style={{ background: 'var(--color-action-primary-bg)', color: 'var(--color-action-primary-fg)' }}
    >
      {label}
    </button>
  );

  const quietButton = (label: string, onClick: () => void) => (
    <button
      type="button"
      onClick={onClick}
      className={`wk-subhead w-full transition-colors rounded-xl ${focusRingClass}`}
      style={{ minHeight: 44, marginTop: 4, color: 'var(--color-text-muted)' }}
    >
      {label}
    </button>
  );

  const importRow = (mode: ImportModalMode, Icon: typeof FileSpreadsheet, title: string, detail: string) => (
    <button
      type="button"
      onClick={() => {
        triggerHaptic('light');
        setImportModalMode(mode);
      }}
      className={`wk-btn-secondary w-full justify-between px-4 py-3 text-left ${focusRingClass}`}
      style={{ minHeight: 56 }}
    >
      <span className="flex items-center gap-3 min-w-0">
        <Icon className="w-5 h-5 shrink-0" style={{ color: 'var(--color-text-secondary)' }} aria-hidden="true" />
        <span className="min-w-0">
          <span className="wk-subhead block">{title}</span>
          <span className="wk-caption block mt-1">{detail}</span>
        </span>
      </span>
    </button>
  );

  const screenOne = (
    <>
      <div style={{ height: 80, marginTop: 4 }}>
        <SessionsIllustration weeks={6} perWeek={4} />
      </div>
      {heading('Know exactly what to lift today')}
      <p className="wk-body mt-2">
        Every set shows the weight, reps and reps in the tank, worked out from what you last lifted. Beat it, and the next session goes up.
      </p>
      {evidence('Setting weights from reps in the tank matched or beat fixed-percentage programs (Helms et al., 2018).')}
      <fieldset style={{ marginTop: 20 }}>
        <legend className="wk-meta-title mb-2" style={{ color: 'var(--color-text-muted)' }}>
          Your goal
        </legend>
        <div className="flex flex-col" style={{ gap: 8 }}>
          {GOALS.map((g) => (
            <button
              key={g.id}
              type="button"
              aria-pressed={goal === g.id}
              onClick={() => {
                triggerHaptic('light');
                setGoal(g.id);
              }}
              className={`w-full text-left flex items-center ${focusRingClass}`}
              style={{ ...choiceStyle(goal === g.id), padding: '12px 16px', gap: 12 }}
            >
              <span className="flex-1">
                <span className="wk-subhead block">{g.label}</span>
                <span className="wk-caption block mt-1">{g.detail}</span>
              </span>
              <RadioDot selected={goal === g.id} />
            </button>
          ))}
        </div>
      </fieldset>
    </>
  );

  const screenOneFooter = (
    <>
      {primaryButton('Build my plan', () => goTo(2))}
      <button
        type="button"
        aria-expanded={showImportChoices}
        onClick={() => {
          triggerHaptic('light');
          setShowImportChoices((v) => !v);
        }}
        className={`wk-btn-secondary w-full mt-2 ${focusRingClass}`}
      >
        <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>Import my plan or log</span>
      </button>
      {showImportChoices && (
        <div className="flex flex-col gap-2 mt-2">
          {importRow('spreadsheet', FileSpreadsheet, 'A plan spreadsheet', 'CSV or TSV, with any sets you logged')}
          {importRow('history', History, 'My workout log', 'Hevy, Strong, FitNotes, TrainHeroic or a lift-maxes sheet')}
          <p className="wk-caption">Your first week starts from your own numbers.</p>
        </div>
      )}
    </>
  );

  const screenTwo = (
    <>
      {heading(editing ? 'Where you train' : 'Your setup', editing ? 'wk-h1' : 'wk-page-title')}
      {!editing && <p className="wk-body mt-2">Every session is built from the kit you have where you train.</p>}
      <fieldset style={{ marginTop: 20 }} aria-describedby={placesError ? placesErrorId : undefined}>
        <legend className="wk-meta-title mb-2" style={{ color: 'var(--color-text-muted)' }}>
          Where do you usually train?
        </legend>
        <div className="flex flex-wrap" style={{ gap: 8 }}>
          {USUAL_PLACES.map((p) => {
            const on = places.includes(p.id);
            return (
              <button
                key={p.id}
                type="button"
                aria-pressed={on}
                onClick={() => togglePlace(p.id)}
                className={`wk-subhead flex items-center ${focusRingClass}`}
                style={pillStyle(on)}
              >
                {on && <Check className="w-4 h-4 stroke-[2]" style={{ color: 'var(--color-text-primary)' }} aria-hidden="true" />}
                {p.label}
              </button>
            );
          })}
        </div>
        {placesError ? (
          <p id={placesErrorId} role="alert" className="wk-caption mt-2" style={{ color: 'var(--color-status-danger)' }}>
            Pick the gym, home or both.
          </p>
        ) : (
          <p className="wk-caption mt-2">Can't get there one day? Switch that session to bodyweight in one tap.</p>
        )}
      </fieldset>

      {places.includes('home') && (
        <fieldset style={{ marginTop: 20 }}>
          <legend className="wk-meta-title mb-2" style={{ color: 'var(--color-text-muted)' }}>
            What do you have at home?
          </legend>
          <div className="flex flex-wrap" style={{ gap: 8 }}>
            {HOME_EQUIPMENT_OPTIONS.map((eq) => {
              const on = homeEquipment.includes(eq.id);
              return (
                <button
                  key={eq.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => {
                    triggerHaptic('light');
                    setHomeEquipment((prev) => (on ? prev.filter((t) => t !== eq.id) : [...prev, eq.id]));
                  }}
                  className={`wk-subhead flex items-center ${focusRingClass}`}
                  style={pillStyle(on)}
                >
                  {on && <Check className="w-4 h-4 stroke-[2]" style={{ color: 'var(--color-text-primary)' }} aria-hidden="true" />}
                  {eq.label}
                </button>
              );
            })}
          </div>
          <p className="wk-caption mt-2">
            {homeEquipment.length === 0 ? 'Nothing ticked: home sessions use your bodyweight.' : 'Home sessions use only what you ticked.'}
          </p>
        </fieldset>
      )}

      <fieldset style={{ marginTop: 20 }} aria-describedby={daysError ? daysErrorId : undefined}>
        <legend className="wk-meta-title mb-2" style={{ color: 'var(--color-text-muted)' }}>
          Which days can you train?
        </legend>
        <div className="grid grid-cols-7" style={{ gap: 6 }}>
          {TRAINING_WEEKDAYS.map((d) => {
            const on = Boolean(trainingDays?.includes(d));
            return (
              <button
                key={d}
                type="button"
                aria-pressed={on}
                onClick={() => toggleTrainingDay(d)}
                className={`wk-subhead flex items-center justify-center ${focusRingClass}`}
                style={{ ...choiceStyle(on), padding: 0 }}
              >
                {d}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          aria-pressed={trainingDays !== undefined && trainingDays.length === 0}
          onClick={() => {
            triggerHaptic('light');
            setDaysError(false);
            setTrainingDays([]);
          }}
          className={`wk-subhead flex items-center justify-center w-full mt-2 ${focusRingClass}`}
          style={choiceStyle(trainingDays !== undefined && trainingDays.length === 0)}
        >
          It varies
        </button>
        {daysError ? (
          <p id={daysErrorId} role="alert" className="wk-caption mt-2" style={{ color: 'var(--color-status-danger)' }}>
            Pick at least {MIN_TRAINING_DAYS} days, or It varies.
          </p>
        ) : (
          <p className="wk-caption mt-2">{trainingDaysCaption}</p>
        )}
      </fieldset>

      {!editing && (
        <fieldset style={{ marginTop: 20 }}>
          <legend className="wk-meta-title mb-2" style={{ color: 'var(--color-text-muted)' }}>
            How long have you lifted?
          </legend>
          <div className="grid grid-cols-3" style={{ gap: 8 }}>
            {EXPERIENCE_CHOICES.map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={experienceLevel === opt.id}
                onClick={() => {
                  triggerHaptic('light');
                  setExperienceLevel(opt.id);
                }}
                className={`wk-subhead flex items-center justify-center ${focusRingClass}`}
                style={{ ...choiceStyle(experienceLevel === opt.id), padding: '0 8px' }}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <p className="wk-caption mt-2">
            {experienceLevel === 'new'
              ? 'Week 1 finds your starting weights. From week 2, every weight is set from what you lifted.'
              : 'Week 1 finds your starting weights, and each set shows the reps you had left in the tank.'}
          </p>
        </fieldset>
      )}
    </>
  );

  const screenThree = (
    <>
      <div style={{ height: 80, marginTop: 4 }}>
        <HealthConnectIllustration />
      </div>
      {heading('Train to how you recovered')}
      <p className="wk-body mt-2">
        Treise reads your sleep, resting heart rate and HRV. On a low-recovery day it offers a lighter session, and you choose. Your weight, height and age come in too, so you never type them.
      </p>
      {evidence("Short sleep lowers strength on big lifts (Knowles et al., 2018). Overnight HRV tracks how you've recovered from training (Plews et al., 2013).")}
      <p className="wk-caption mt-3">Read only. Stays on your phone.</p>
      {healthImport && healthSummary && (
        <div role="status" className="wk-raised flex items-start gap-2 mt-4">
          <Check className="w-4 h-4 shrink-0 mt-1" style={{ color: 'var(--wk-accent)' }} strokeWidth={2.4} aria-hidden="true" />
          <div className="min-w-0">
            <span className="wk-label block">Connected</span>
            <p className="wk-caption mt-1" style={{ color: 'var(--color-text-primary)' }}>
              {healthSummary}
            </p>
          </div>
        </div>
      )}
      {hcError && (
        <p role="alert" className="wk-caption mt-3" style={{ color: 'var(--color-status-danger)' }}>
          {hcError}
        </p>
      )}
    </>
  );

  const healthReady = Boolean(healthImport) || (hcHasAnyPermission && !hcSyncing && autoPullAttemptedRef.current);
  const screenThreeFooter = (
    <>
      {healthReady
        ? primaryButton('Start my first workout', finish)
        : primaryButton(hcSyncing ? `Reading ${healthHubName}…` : `Connect ${healthHubName}`, () => {
            triggerHaptic('light');
            setHcError(null);
            if (hcHasAnyPermission) void pullFromHealthNow();
            else requestHealthConnectPermission();
          }, hcSyncing)}
      {!healthReady && quietButton('Not now', finish)}
    </>
  );

  const screenTwoFooter = primaryButton(
    editing ? 'Save changes' : hasHealthStep ? 'Continue' : 'Start my first workout',
    continueFromSetup
  );

  const showBack = !editing && step > 1;
  const bodyContent = (
    <div
      className="mx-auto flex flex-col"
      style={inline ? { padding: '0 4px' } : { maxWidth: 448, minHeight: '100%', padding: 'max(12px, env(safe-area-inset-top)) 16px 0' }}
    >
      {/* Back · progress · close */}
      <div className="flex items-center justify-between" style={{ height: 52 }}>
        <div style={{ width: 88 }}>
          {showBack && <HeaderActionButton icon={ChevronLeft} label="Back" onClick={goBack} className="-ml-2" />}
        </div>
        <div
          className={`flex items-center ${editing ? 'invisible' : ''}`}
          style={{ gap: 8 }}
          role="progressbar"
          aria-valuemin={1}
          aria-valuemax={totalSteps}
          aria-valuenow={step}
          aria-label={`Step ${step} of ${totalSteps}`}
        >
          {Array.from({ length: totalSteps }, (_, i) => i + 1).map((s) => (
            <span
              key={s}
              aria-hidden="true"
              style={{
                width: s === step ? 24 : 8,
                height: 8,
                borderRadius: 4,
                background: s <= step ? 'var(--color-state-selected)' : 'var(--color-border-strong)',
                transition: 'width 250ms, background 250ms',
              }}
            />
          ))}
        </div>
        <div className="flex justify-end" style={{ width: 88 }}>
          {returning && <HeaderActionButton icon={X} label="Close" onClick={() => onClose()} />}
        </div>
      </div>

      <div key={step} className="ob-enter flex flex-col flex-1">
        {step === 1 && !editing && screenOne}
        {step === 2 && screenTwo}
        {step === 3 && !editing && screenThree}

        <div className="flex-1" style={{ minHeight: 8 }} />
        <div
          className={inline ? 'pt-2 pb-2' : 'sticky bottom-0'}
          style={inline ? undefined : { padding: '16px 0 max(16px, env(safe-area-inset-bottom))', background: 'var(--color-bg-canvas)' }}
        >
          {step === 1 && !editing && screenOneFooter}
          {step === 2 && screenTwoFooter}
          {step === 3 && !editing && screenThreeFooter}
        </div>
      </div>

      {importModalMode !== null && (
        <ImportProgramModal
          exerciseCatalog={exerciseCatalog}
          initialMode={importModalMode}
          onNotify={onNotify}
          onImport={(parsed, opts) => {
            setImportedSpreadsheet({ parsed, activateProgram: opts.activateProgram, importHistory: opts.importHistory });
            onNotify?.({
              tag: 'Plan imported',
              message: `${parsed.savedPlan.name}: ${parsed.savedPlan.templates.length} workouts.`,
            });
          }}
          onImportHistory={(parsed) => {
            setImportedCompetitorHistory(parsed);
            onNotify?.({
              tag: 'Workout log imported',
              message: `${parsed.summary.workoutsCount} workout${parsed.summary.workoutsCount === 1 ? '' : 's'} and ${parsed.summary.documentedMaxesCount} lift maxes.`,
            });
          }}
          onClose={() => setImportModalMode(null)}
        />
      )}
    </div>
  );

  if (inline) {
    return (
      <div
        className="wk w-full rounded-[var(--radius-card)] overflow-hidden"
        style={{
          backgroundColor: 'var(--color-bg-canvas)',
          backgroundImage: 'linear-gradient(180deg, rgb(var(--color-bg-surface-rgb) / 0.28) 0%, transparent 70%)',
        }}
      >
        {bodyContent}
      </div>
    );
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="wk fixed inset-0 z-50 overflow-y-auto"
      style={{
        backgroundColor: 'var(--color-bg-canvas)',
        backgroundImage: 'linear-gradient(180deg, rgb(var(--color-bg-surface-rgb) / 0.28) 0%, transparent 70%)',
      }}
    >
      {bodyContent}
    </div>
  );
};

const RadioDot: React.FC<{ selected: boolean }> = ({ selected }) => (
  <span
    aria-hidden="true"
    className="shrink-0 rounded-full flex items-center justify-center"
    style={{
      width: 24,
      height: 24,
      border: `2px solid ${selected ? 'var(--color-state-selected)' : 'var(--color-border-strong)'}`,
    }}
  >
    {selected && <span className="rounded-full" style={{ width: 12, height: 12, background: 'var(--color-state-selected)' }} />}
  </span>
);
