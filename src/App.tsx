import { CHOSEN_GOAL_ID, MAX_CUSTOM_GOALS, STEPS_GOAL_EXERCISE_ID, effectiveExperience, makeCustomGoal, ownGoalName, sessionsPerWeekTarget } from './services/athleteGoals';
import type { CoachPlace } from './services/coachContext';
import {
  CoachIntervention,
  clearPlanProgramOverrides,
  dismissCoachIntervention,
  removeProgramOverride,
} from './services/coachInterventions';
import React, { useState, useEffect, useMemo, useRef, useCallback, Suspense, lazy, type Dispatch, type SetStateAction } from 'react';
import type { StateChangeBy } from './engine/objectModel';
import {
  AssistantChatMessage,
  BiometricLog,
  CustomPlanId,
  EnvironmentOverlay,
  ExerciseDefinition,
  ExerciseProgressionState,
  ExerciseSession,
  GoalPhase,
  HomeEquipmentTag,
  LeverageUpgradeNudge,
  ProgramSplitType,
  TrainingLocation,
  UserProfile,
  WorkoutSession,
  WorkoutSet,
  AuthUser,
  CoachUndoSnapshot,
  getActiveWearableProvider,
} from './engine/types';
import {
  applyEnvironmentOverlayToSession,
  createOverlayForTrainingLocation,
  overlayToTrainingLocation,
  rebuildIsolatedProgressionStates,
  resolveActiveOverlay,
  updateExerciseProgressionStateDamped,
} from './engine/continuityEngine';
import { deletePastWorkoutFromHistory, updatePastWorkoutInHistory } from './services/workoutHistoryEdits';
import { resetFlashLiteConversation, setCloudCoachConsent } from './services/geminiFlashLite';
import { resetOnDeviceConversation } from './services/onDeviceModel';
import { calculateDailyReadiness, currentRecoveryLog } from './engine/readiness';
import { getLatestBodyweightEma } from './engine/ema';
import { computeTrainingStreak, evaluateSessionRecovery } from './engine/recovery';
import {
  calculateWeeklyMuscleVolume,
  clearAuthUser,
  exportAllUserDataJSON,
  importUserDataJSON,
  loadActiveWorkout,
  loadAuthUser,
  loadBiometrics,
  loadExercises,
  loadActivities,
  loadProfile,
  loadWorkouts,
  permanentlyEraseAllUserData,
  saveActiveWorkout,
  saveAuthUser,
  saveBiometrics,
  DATA_CHANGED_EVENT,
  SAVE_FAILED_EVENT,
  recoverFromIndexedDbMirror,
  requestPersistentStorage,
  saveExercises,
  saveActivities,
  saveProfile,
  saveWorkouts,
} from './services/storage';
import {
  cacheDriveSessionCredentials,
  clearDriveSessionCredentials,
  computeBackupContentHash,
  deleteEncryptedBackupFromDrive,
  getCachedDriveSessionCredentials,
  requestGoogleDriveBackupToken,
  restoreEncryptedDriveBackup,
  runEncryptedDriveBackup,
} from './services/encryptedBackup';
import {
  clearTelemetryData,
  markWorkoutStartedIfFirstSet,
  seedAlreadyStartedWorkout,
  setTelemetryOptOut,
  trackMetric,
  trackWorkoutCompletedMetrics,
} from './services/telemetry';
import { minimumImplementWeightKg } from './engine/progressionRules';
import {
  CompetitorCsvImportResult,
  mergeImportedWorkouts,
} from './services/competitorCsvImport';
import {
  adaptWorkoutSessionToLocation,
  generateSmartWorkoutSession,
  getFirstSplitDayForProgram,
  getNextSplitDay,
  SplitDayType,
} from './services/workoutGenerator';
import { WhoopWorkoutStrainSummary } from './services/whoopService';
import { clearAiGenerationCaches } from './services/aiGenerationCache';
import { formatSentenceCase } from './utils/typography';
import { clearKnowledgeGraphCache, buildAthleteKnowledgeGraph } from './engine/knowledgeGraph';
import { mergeWhoopWorkoutTelemetryLog } from './services/wearableSyncService';
import {
  generatePlanWorkout,
  getNextProgramWorkoutNumber,
  doFirstWorkoutNumbers,
  buildPlanOverview,
  getSessionPlanId,
  planWorkoutLabel,
} from './engine/muscleBuildingProgram';
import {
  isPlanProgram,
  resolveActivePlan,
  canUseMusclePlan,
  isCustomPlanId,
} from './engine/trainingPlans';
import {
  ParsedProgramImport,
  PHASE_1_BT_SHEET_MARKER,
  applySpreadsheetImportToState,
  ensureOwnerPhase1BtSeeded,
} from './services/spreadsheetProgramImport';
import { ActivityLog, activeDayDates } from './engine/activeDays';
import { useActivitySync } from './hooks/useActivitySync';
import { startStravaConnect } from './services/activitySources';
import { getAppBridgeVersion, isIosApp, onAppMessage, requestHealthConnectPermission } from './services/healthConnectBridge';
import {
  areNativeRemindersAvailable,
  buildStrengthLevelReminder,
  buildTopUpReminder,
  buildWeekReminder,
  buildWeekSummaryReminder,
  readReminderLog,
  syncTrainingReminders,
  WEEK_REMINDER_ID,
  WEEK_REMINDERS_CHANGED_EVENT,
  type PlannedReminder,
} from './services/nativeReminders';
import { needsFirstBackReplan, prepareSessionForAthlete, replanSessionForUnit } from './services/sessionPreparation';
import { completeWorkout, withWhoopTelemetry } from './services/workoutCompletion';
import { evaluateSetPersonalBest, loadActiveRest, planRestAfterSet, saveActiveRest, type ActiveRest } from './services/setCompletion';
import { Milestone } from './engine/milestones';
import { usePersistedState } from './hooks/usePersistedState';
import { useWearableSync } from './hooks/useWearableSync';
import { useLaunchLinks } from './hooks/useLaunchLinks';
import { useNutrition } from './hooks/useNutrition';
import { buildFoodDay, carryChange, currentTarget, describeFoodDay, followGoal, type NutritionData } from './engine/nutrition';
import { activityFromSteps, describeEnergyTarget, workOutTarget, type KnownBasis } from './engine/energyTargets';
import { averageRecentSteps } from './engine/wearableReadings';
import { firstWorkoutWeekChanges, isWorkoutTrainingDay, workoutWeekFor } from './services/sessionSchedule';
import { useDialogKeyboard } from './hooks/useDialogKeyboard';
import { UnitsProvider } from './utils/unitsContext';
import { HeightUnit, resolveHeightUnit, WeightUnit, formatPreciseWeight } from './utils/units';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { Header } from './components/common/Header';
import { NavigationBar, TabId } from './components/common/NavigationBar';
import { RestTimerModal } from './components/common/RestTimerModal';
import { Toast } from './components/common/Toast';
import { TrainTab } from './components/train/TrainTab';
import type {
  OnboardingModalProps,
  OnboardingStep,
} from './components/onboarding/OnboardingModal';
import { mergeDetectedActivities } from './engine/activeDays';
import { loadDismissedActivityIds } from './services/storage';
import { foodRiskAcross } from './engine/safetySignals';
import { localDateString } from './utils/date';

const ONBOARDING_LOCATION_STEP: OnboardingStep = 2;

// Secondary tabs and heavy modals load on demand, keeping the initial entry bundle lean.
import type { MeasurementEntry } from './components/analytics/WeightLogModal';
import { isDoneWorkingSet, isLoggedWorkingSet, setWeightKg, isWorkingSet } from './engine/sets';
const AnalyticsTab = lazy(() => import('./components/analytics/AnalyticsTab').then((m) => ({ default: m.AnalyticsTab })));
const ProgramTab = lazy(() => import('./components/program/ProgramTab').then((m) => ({ default: m.ProgramTab })));
const NutritionTab = lazy(() => import('./components/nutrition/NutritionTab').then((m) => ({ default: m.NutritionTab })));
const AICoachChatModal = lazy(() => import('./components/assistant/AICoachChatModal').then((m) => ({ default: m.AICoachChatModal })));
const OnboardingModal = lazy(() => import('./components/onboarding/OnboardingModal').then((m) => ({ default: m.OnboardingModal })));
const GoogleAuthModal = lazy(() => import('./components/auth/GoogleAuthModal').then((m) => ({ default: m.GoogleAuthModal })));
const WatchSyncModal = lazy(() => import('./components/program/WatchSyncModal').then((m) => ({ default: m.WatchSyncModal })));
const ImportProgramModal = lazy(() => import('./components/program/ImportProgramModal').then((m) => ({ default: m.ImportProgramModal })));
const LogActivityModal = lazy(() => import('./components/activity/LogActivityModal').then((m) => ({ default: m.LogActivityModal })));
const ActivityConnectionsModal = lazy(() => import('./components/activity/ActivityConnectionsModal').then((m) => ({ default: m.ActivityConnectionsModal })));
const LocalTestDrawer =
  import.meta.env.VITE_LOCAL_TEST_COPY === 'true'
    ? lazy(() => import('./localTest/LocalTestDrawer').then((m) => ({ default: m.LocalTestDrawer })))
    : null;

/** The athlete's saved data, each part written only through commit(). */
type AppData = {
  profile: UserProfile;
  workouts: WorkoutSession[];
  biometrics: BiometricLog[];
  activities: ActivityLog[];
  activeWorkout: WorkoutSession;
};

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<TabId>('train');
  // Saved on every change.
  const [profile, setProfile] = usePersistedState<UserProfile>(loadProfile, saveProfile);
  const [biometrics, setBiometrics] = usePersistedState<BiometricLog[]>(loadBiometrics, saveBiometrics);
  const [workouts, setWorkouts] = usePersistedState<WorkoutSession[]>(loadWorkouts, saveWorkouts);
  const [activeWorkout, setActiveWorkout] = usePersistedState<WorkoutSession>(loadActiveWorkout, saveActiveWorkout);
  const [exercises, setExercises] = usePersistedState<ExerciseDefinition[]>(loadExercises, saveExercises);
  // Active days (rides, runs, walks, classes), kept apart from lifting workouts.
  const [activities, setActivities] = usePersistedState<ActivityLog[]>(loadActivities, saveActivities);
  // The one write path for saved data: every change names the declared action or event behind it
  // (ACTIONS, SCREEN_ACTIONS or SYSTEM_EVENTS in objectModel.ts). audit:duplicates fails on a setter
  // called anywhere else.
  const commit = useCallback(
    <K extends keyof AppData>(by: StateChangeBy, field: K, value: SetStateAction<AppData[K]>) => {
      const write = { profile: setProfile, workouts: setWorkouts, biometrics: setBiometrics, activities: setActivities, activeWorkout: setActiveWorkout }[field] as Dispatch<SetStateAction<AppData[K]>>;
      write(value);
    },
    [setProfile, setWorkouts, setBiometrics, setActivities, setActiveWorkout]
  );
  /** Setters for a hook that writes on behalf of one declared source (a wearable or activity sync). */
  const writersFor = useCallback(
    (by: StateChangeBy) => ({
      profile: (v: SetStateAction<UserProfile>) => commit(by, 'profile', v),
      workouts: (v: SetStateAction<WorkoutSession[]>) => commit(by, 'workouts', v),
      biometrics: (v: SetStateAction<BiometricLog[]>) => commit(by, 'biometrics', v),
      activities: (v: SetStateAction<ActivityLog[]>) => commit(by, 'activities', v),
    }),
    [commit]
  );

  // Modals & Floating Overlays
  // The rest between sets, by the time it ends, so it carries on behind the coach and after a reload.
  const [restTimer, setRestTimer] = useState<ActiveRest | null>(() => loadActiveRest());
  useEffect(() => saveActiveRest(restTimer), [restTimer]);
  // Minimised into the tabs for this rest only; the next rest opens at full size again.
  const [restMinimised, setRestMinimised] = useState(false);
  useEffect(() => setRestMinimised(false), [restTimer?.endsAt]);
  const [watchModalOpen, setWatchModalOpen] = useState(false);
  const [aiCoachOpen, setAiCoachOpen] = useState(false);
  const [coachMessages, setCoachMessages] = useState<AssistantChatMessage[]>([]);
  const [coachRevertedIds, setCoachRevertedIds] = useState<Record<string, boolean>>({});
  const [coachLaunchRequest, setCoachLaunchRequest] = useState<{
    prompt?: string;
    place?: CoachPlace;
    nonce: number;
  } | null>(null);
  const resetCoachSession = () => {
    setCoachMessages([]);
    setCoachRevertedIds({});
    setCoachLaunchRequest(null);
    resetOnDeviceConversation();
    resetFlashLiteConversation();
  };
  const openCoach = (place?: CoachPlace, prompt?: string) => {
    trackMetric('coach.opened', 1, {
      tab: place?.tab ?? activeTab,
      has_prefill: prompt ? 'true' : 'false',
    });
    setCoachLaunchRequest({ prompt, place, nonce: Date.now() });
    setAiCoachOpen(true);
  };
  const openCoachWithIntervention = (prompt: string, place?: CoachPlace) => {
    openCoach(place, prompt);
  };
  /** What is open on the Progress page (a goal, or one of its screens), for the coach's opening line. */
  const [progressContext, setProgressContext] = useState<Pick<CoachPlace, 'goalId' | 'detail'>>({});
  const [progressDetailRequest, setProgressDetailRequest] = useState<{
    detail?: string;
    goalId?: string;
    nonce: number;
  } | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authUser, setAuthUser] = useState<AuthUser | null>(loadAuthUser);
  const [onboardingOpen, setOnboardingOpen] = useState(!profile.onboardingCompleted);
  // Bumped by the "Log Weight" home-screen shortcut; the Progress tab opens its weigh-in form.
  const [logWeightRequest, setLogWeightRequest] = useState(0);
  // The Sunday reminder (?review=current) opens the Week in review on Program.
  const [weekInReviewRequest, setWeekInReviewRequest] = useState(0);
  const [logWaistRequest, setLogWaistRequest] = useState(0);
  const [logActivityOpen, setLogActivityOpen] = useState(false);
  const [activityAppsOpen, setActivityAppsOpen] = useState(false);
  const [competitorImportOpen, setCompetitorImportOpen] = useState(false);
  const [onboardingInitialStep, setOnboardingInitialStep] = useState<OnboardingStep>(1);
  const [deferredInstallPrompt, setDeferredInstallPrompt] = useState<any>(null);
  const [toast, setToast] = useState<{ title?: string; message: string; tag?: string; progress?: boolean } | null>(null);

  // Listen for PWA beforeinstallprompt event
  useEffect(() => {
    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredInstallPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    return () => window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
  }, []);

  // Handler: Google / Supabase Auth Success
  const handleAuthSuccess = (user: AuthUser) => {
    setAuthUser(user);
    saveAuthUser(user);
    commit('sign_in', 'profile', (prev) => {
      const updated: UserProfile = {
        ...prev,
        name: user.name && user.name !== 'Athlete' ? user.name : prev.name,
        email: user.email || prev.email,
        avatarUrl: user.avatarUrl || prev.avatarUrl,
        authUserId: user.id,
        authProvider: user.provider,
        lastLoginAt: new Date().toISOString(),
      };
      return updated;
    });
    setToast({ message: `Welcome, ${user.name || 'Athlete'}! Account connected.`,
      tag: 'Google Account',
    });
  };

  // Handler: Sign Out
  const handleSignOut = () => {
    clearAuthUser();
    setAuthUser(null);
    commit('sign_out', 'profile', (prev) => {
      const updated: UserProfile = {
        ...prev,
        email: undefined,
        avatarUrl: undefined,
        authUserId: undefined,
        authProvider: 'guest',
      };
      return updated;
    });
    setToast({ message: 'Signed out. Your workout history remains saved locally.',
      tag: 'Account',
    });
  };

  const notify = (message: string, tag: string) => setToast({ message, tag });

  const wearableWrites = useMemo(() => writersFor('wearable_sync'), [writersFor]);
  const { handleSyncCompleted, completeWearableConnection } = useWearableSync({
    profile,
    setProfile: wearableWrites.profile,
    workouts,
    setWorkouts: wearableWrites.workouts,
    setBiometrics: wearableWrites.biometrics,
    notify,
  });

  const activityWrites = useMemo(() => writersFor('activity_sync'), [writersFor]);
  const activitySync = useActivitySync({ profile, setProfile: activityWrites.profile, activities, setActivities: activityWrites.activities, setBiometrics: activityWrites.biometrics, workouts, notify });
  const activeDates = activeDayDates(activities);

  // Nutrition, on a phone that opened its private link (nutritionAccess.ts). Before useLaunchLinks, which clears the link.
  /** A food photo taken in the coach chat, on its way to Nutrition to be checked. */
  const [foodPhoto, setFoodPhoto] = useState<string | null>(null);
  const nutrition = useNutrition(authUser?.id, () => {
    setAiCoachOpen(false);
    setActiveTab('nutrition');
  });
  // Signed out, or on a phone without the link: the tab isn't there to be on.
  useEffect(() => {
    if (activeTab === 'nutrition' && !nutrition.visible) setActiveTab('train');
  }, [activeTab, nutrition.visible]);
  useLaunchLinks({
    onOpenTab: (tab) => {
      if (tab !== 'nutrition' || nutrition.visible) setActiveTab(tab);
    },
    onOpenCoach: () => setAiCoachOpen(true),
    onOpenWatchSync: () => setWatchModalOpen(true),
    onOpenLogWeight: () => setLogWeightRequest((n) => n + 1),
    onOpenWeekInReview: () => setWeekInReviewRequest((n) => n + 1),
    onOpenAuth: () => setAuthModalOpen(true),
    onAuthSuccess: handleAuthSuccess,
    onWearableOAuthFailed: (message) => notify(message, 'Not connected'),
    onWearableOAuthCode: (code, provider) => {
      completeWearableConnection(code, provider);
    },
    onStravaOAuthCode: (code, scope) => {
      activitySync.completeStravaConnection(code, scope);
    },
  });

  // Derived calculations
  const bodyweightEmaKg = getLatestBodyweightEma(biometrics, 80.0);
  const hasWeighIn = biometrics.some((b) => (b.bodyweightKg || 0) > 0);
  // The 80 kg fallback only seeds internal estimates (starting loads); it is never shown as the athlete's weight.
  // Zeros mean "no data" — never fabricate recovery metrics for athletes without a wearable.
  const latestBiometrics: BiometricLog = biometrics[biometrics.length - 1] || {
    date: localDateString(),
    bodyweightKg: bodyweightEmaKg,
    hrvRmssd: 0,
    restingHr: 0,
    sleepHours: 0,
    steps: 0,
    activeZoneMinutes: 0,
  };

  // Today's food in words for the coach, answered on the phone; undefined while Nutrition is hidden.
  const todayStr = localDateString();
  // Training or rest is the Workout tab's to say: Nutrition and the coach read the same week.
  const foodWeek = useMemo(
    () => (nutrition.visible ? workoutWeekFor({ profile, workouts, activeWorkout, plan: resolveActivePlan(profile), exerciseCatalog: exercises }) : []),
    [nutrition.visible, profile, workouts, activeWorkout, exercises, todayStr]
  );
  const isFoodTrainingDay = (date: string) => foodWeek.some((d) => d.date === date && isWorkoutTrainingDay(d, activeWorkout));
  const foodToday = nutrition.visible
    ? describeFoodDay(buildFoodDay(nutrition.data, todayStr, isFoodTrainingDay(todayStr) ? 'training' : 'rest'))
    : undefined;
  // What daily targets are worked out from: only a logged weight and details the athlete gave.
  const foodBasis: KnownBasis = {
    goal: profile.goalPhase,
    workoutsPerWeek: sessionsPerWeekTarget(profile).perWeek,
    level: effectiveExperience(profile, workouts),
    activity: activityFromSteps(biometrics, currentTarget(nutrition.data)?.basis?.activity),
    ...(hasWeighIn ? { weightKg: Math.round(bodyweightEmaKg * 10) / 10 } : {}),
    ...(profile.measuredHeightCm ? { heightCm: profile.measuredHeightCm } : {}),
    ...(profile.ageEntered ? { age: profile.age } : {}),
    ...(profile.sexEntered ? { sex: profile.gender } : {}),
    ...(foodRiskAcross((profile.athleteMemories ?? []).map((m) => m.value)) ? { referred: true } : {}),
  };
  const foodBasisKey = JSON.stringify(foodBasis);
  // The target follows the athlete's weight, goal, workouts and steps.
  useEffect(() => {
    if (nutrition.visible) nutrition.setData((d) => followGoal(d, JSON.parse(foodBasisKey) as KnownBasis, localDateString()));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nutrition.visible, nutrition.data.targets, foodBasisKey]);
  const foodTargetNow = nutrition.visible ? currentTarget(nutrition.data) : undefined;
  const workedTarget = foodTargetNow?.basis && workOutTarget(foodTargetNow.basis);
  const foodTarget =
    workedTarget && typeof workedTarget !== 'string'
      ? describeEnergyTarget(foodTargetNow!.basis!, workedTarget, (kg) => formatPreciseWeight(kg, profile.weightUnit || 'kg'))
      : undefined;

  const activeWearable = getActiveWearableProvider(profile);

  // Today's readiness only uses a reading from today or yesterday (engine/readiness.ts).
  const recoveryLog: BiometricLog = currentRecoveryLog(biometrics) ?? {
    date: localDateString(),
    bodyweightKg: 0,
    hrvRmssd: 0,
    restingHr: 0,
    sleepHours: 0,
    steps: 0,
    activeZoneMinutes: 0,
  };
  const readiness = calculateDailyReadiness(recoveryLog, biometrics, activeWearable);
  // Everyone is on a 6-week plan: the starter plan for their goal, or the muscle plan on the owner's account.
  const activePlan = resolveActivePlan(profile);
  useDialogKeyboard();

  // Android app (H1-19): keep the phone's reminder about this week up to date, so a missed training day brings the
  // suggestion for the day after. The app announces itself after load, so a hello re-runs it.
  const [appBridgeVersion, setAppBridgeVersion] = useState(() => getAppBridgeVersion());
  useEffect(
    () =>
      onAppMessage((msg) => {
        if (msg?.type === 'hello') window.setTimeout(() => setAppBridgeVersion(getAppBridgeVersion()), 0);
      }),
    []
  );
  // The Android app's reminders (nativeReminders.ts): the week, the Weekly summary, a strength level and a weekend
  // top-up, kept to 1 a day and 2 a week when they are set.
  const trainingReminders = useMemo((): PlannedReminder[] => {
    if (appBridgeVersion < 6) return [];
    const week = buildWeekReminder({ workouts, plan: activePlan, profile, exerciseCatalog: exercises });
    return [
      ...(week ? [{ ...week, id: WEEK_REMINDER_ID, path: '/' } as PlannedReminder] : []),
      buildWeekSummaryReminder({ workouts }),
      buildStrengthLevelReminder({ profile, workouts, biometrics, bodyweightKg: bodyweightEmaKg, log: readReminderLog() }),
      buildTopUpReminder({ profile, workouts, plan: activePlan, exerciseCatalog: exercises }),
    ].filter((r): r is PlannedReminder => Boolean(r));
    // activePlan comes from the profile, so the profile stands in for it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appBridgeVersion, workouts, profile, exercises, biometrics, bodyweightEmaKg]);
  const weekReminderKey = trainingReminders.map((r) => `${r.id}@${r.at}|${r.title}|${r.body}`).join(';') || 'none';
  const [weekRemindersToggled, setWeekRemindersToggled] = useState(0);
  useEffect(() => {
    const bump = () => setWeekRemindersToggled((n) => n + 1);
    window.addEventListener(WEEK_REMINDERS_CHANGED_EVENT, bump);
    return () => window.removeEventListener(WEEK_REMINDERS_CHANGED_EVENT, bump);
  }, []);
  useEffect(() => {
    if (areNativeRemindersAvailable()) syncTrainingReminders(trainingReminders);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appBridgeVersion, weekReminderKey, weekRemindersToggled]);

  // Saved workouts only, so every page (cards, Program, Progress, Athlete, knowledge graph) shows the same count.
  const weeklyVolume = useMemo(() => calculateWeeklyMuscleVolume(workouts, exercises), [workouts, exercises]);
  // One knowledge graph per data change, shared by every tab and the coach (each used to build its own).
  const knowledgeGraph = useMemo(
    () => buildAthleteKnowledgeGraph(workouts, biometrics, exercises, profile, weeklyVolume, activities),
    [workouts, biometrics, exercises, profile, weeklyVolume, activities]
  );

  /** Celebrates a personal best, strength level up or finished week. */
  const celebrate = (m: Milestone) => setToast({ title: m.title, message: m.description, tag: m.tag, progress: true });

  const weightUnit: WeightUnit = profile.weightUnit || 'kg';
  const heightUnit: HeightUnit = resolveHeightUnit(profile);

  /** Personalizes weights and snaps loads for every generated session. */
  const prepareSession = (
    session: WorkoutSession,
    opts: {
      isProgramPlan?: boolean;
      history?: WorkoutSession[];
      exerciseCatalog?: ExerciseDefinition[];
      overrides?: Partial<Pick<UserProfile, 'experienceLevel' | 'gender' | 'weightUnit'>> & { bodyweightKg?: number };
      /** Plan workouts are written for the gym; away from it they get the same movements with the gear at hand. */
      location?: TrainingLocation;
      homeEquipment?: HomeEquipmentTag[];
    } = {}
  ): WorkoutSession => {
    const location = opts.location ?? profile.activeLocation ?? 'gym';
    // Same swap as the one-tap place switch on the Workout tab, before weights are personalized.
    // Low recovery: nothing goes up (science register `recovery-low-day-load`); the workout is never
    // blocked, and the lighter weight stays a 1-tap opt-in on the Workout tab.
    const effectiveReadiness = readiness.state;
    const placed =
      opts.isProgramPlan && location !== 'gym'
        ? adaptWorkoutSessionToLocation(
            session,
            location,
            opts.homeEquipment ?? profile.homeEquipment ?? [],
            opts.exerciseCatalog ?? exercises,
            opts.history ?? workouts,
            effectiveReadiness,
            opts.overrides?.bodyweightKg ?? bodyweightEmaKg
          )
        : session;
    const prepared = prepareSessionForAthlete(placed, {
      history: opts.history ?? workouts,
      bodyweightKg: opts.overrides?.bodyweightKg ?? bodyweightEmaKg,
      readinessState: effectiveReadiness,
      gender: opts.overrides?.gender ?? profile.gender,
      experienceLevel: opts.overrides?.experienceLevel ?? profile.experienceLevel,
      unit: opts.overrides?.weightUnit || weightUnit,
      isProgramPlan: opts.isProgramPlan,
    });
    return { ...prepared, readinessState: readiness.state };
  };

  /** Gives loaded exercises that have no weight yet (or a sub-floor / bogus free-weight EFFORT_ONLY state) a personalized starting weight, while respecting EFFORT_ONLY machine/cable calibration. */
  const isWeightless = (ex: ExerciseSession) => {
    if (ex.equipment === 'bodyweight' && !ex.isWeightedCalisthenic) return false;
    if (ex.sets.some((s) => s.completed)) return false;
    const isFreeWeight = ex.equipment === 'barbell' || ex.equipment === 'dumbbell';
    const allowsFill = isFreeWeight || ex.calibrationSource !== 'EFFORT_ONLY';
    if (!allowsFill) return false;
    const working = ex.sets.filter(isWorkingSet);
    if (working.every((s) => (s.targetWeightKg ?? 0) <= 0)) return true;
    if (!ex.isWeightedCalisthenic && !ex.isAssisted) {
      const floorKg = minimumImplementWeightKg(ex, weightUnit);
      if (floorKg > 0 && working.some((s) => (s.targetWeightKg ?? 0) < floorKg - 0.05)) return true;
    }
    return false;
  };
  const fillWeightless = (session: WorkoutSession): WorkoutSession => {
    const weightless = session.exercises
      .filter(isWeightless)
      .map((ex) => ({
        ...ex,
        calibrationSource:
          ex.calibrationSource === 'EFFORT_ONLY' && (ex.equipment === 'barbell' || ex.equipment === 'dumbbell')
            ? ('ANCHOR_PRIOR' as const)
            : ex.calibrationSource,
        continuityRationaleKind:
          ex.continuityRationaleKind === 'EFFORT_ONLY' && (ex.equipment === 'barbell' || ex.equipment === 'dumbbell')
            ? undefined
            : ex.continuityRationaleKind,
        setupLabel:
          ex.setupLabel === 'Pick moderate' && (ex.equipment === 'barbell' || ex.equipment === 'dumbbell')
            ? undefined
            : ex.setupLabel,
        sets: ex.sets.map((s) =>
          isWorkingSet(s)
            ? {
                ...s,
                targetWeightKg: 0,
                actualWeightKg: 0,
                ...(s.calibrationSource === 'EFFORT_ONLY' && (ex.equipment === 'barbell' || ex.equipment === 'dumbbell')
                  ? { calibrationSource: 'ANCHOR_PRIOR' as const, setupLabel: null }
                  : {}),
              }
            : s
        ),
      }));
    if (weightless.length === 0) return session;
    const filled = prepareSession(
      { ...session, exercises: weightless },
      // Only fills in weights: 'gym' keeps the exercises exactly as they are.
      { isProgramPlan: Boolean(session.programWorkoutNumber), location: 'gym' }
    );
    const byId = new Map(filled.exercises.map((ex) => [ex.id, ex]));
    return { ...session, exercises: session.exercises.map((ex) => (isWeightless(ex) && byId.get(ex.id)) || ex) };
  };

  // Questions go to Google's Gemini only after the athlete allows it. Set during render (it only stores
  // a flag) so the first summaries, whose effects run before this component's, already see it.
  setCloudCoachConsent(profile.coachCloudConsent === 'granted');
  const inIosApp = isIosApp();

  // Saved workouts from older versions can hold loaded exercises with no weight (e.g. after a swap).
  // Fill only those exercises once on open, so already-personalized weights aren't scaled twice.
  const repairedWeightlessRef = useRef(false);
  useEffect(() => {
    if (repairedWeightlessRef.current) return;
    repairedWeightlessRef.current = true;
    if (activeWorkout.completed || !activeWorkout.exercises.some(isWeightless)) return;
    commit('repair_saved', 'activeWorkout', (prev) => fillWeightless(prev));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Switching kg/lb re-plans an unstarted session so its weights snap to real plates and dumbbells
  // in the new unit (not 26.5 lb converted from 12 kg).
  const unitRef = useRef(profile.weightUnit);
  useEffect(() => {
    if (unitRef.current === profile.weightUnit) return;
    unitRef.current = profile.weightUnit;
    if (activeWorkout.exercises.some((ex) => ex.sets.some((s) => s.completed))) return;
    commit('replan_for_unit', 'activeWorkout', (prev) => replanSessionForUnit(prev, profile.weightUnit || 'kg'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile.weightUnit]);

  // Sync athlete's telemetry opt-out preference, seed already-started workouts on mount, and track tab views.
  useEffect(() => {
    setTelemetryOptOut(Boolean(profile.telemetryOptOut));
  }, [profile.telemetryOptOut]);

  useEffect(() => {
    if (activeWorkout.exercises.some((ex) => ex.sets.some((s) => s.completed))) {
      seedAlreadyStartedWorkout(activeWorkout.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    trackMetric('navigation.tab_viewed', 1, { tab: activeTab });
  }, [activeTab]);

  // If the phone's storage is full, say so instead of losing data silently.
  useEffect(() => {
    const onSaveFailed = () =>
      setToast({
        title: "Couldn't save",
        message: "This phone's storage is full. Tap your profile icon (top right) → Data backup & privacy to export a backup, then free up some space.",
        tag: 'Storage full',
      });
    window.addEventListener(SAVE_FAILED_EVENT, onSaveFailed);
    return () => window.removeEventListener(SAVE_FAILED_EVENT, onSaveFailed);
  }, []);

  // Self-heal from the on-device IndexedDB mirror if localStorage was ever cleared by browser cache pressure.
  useEffect(() => {
    if (workouts.length > 0 || profile.onboardingCompleted) return;
    let cancelled = false;
    void recoverFromIndexedDbMirror().then((res) => {
      if (cancelled || !res.recovered) return;
      commit('restore_from_device_mirror', 'profile', loadProfile());
      commit('restore_from_device_mirror', 'workouts', loadWorkouts());
      commit('restore_from_device_mirror', 'biometrics', loadBiometrics());
      commit('restore_from_device_mirror', 'activeWorkout', loadActiveWorkout());
      setExercises(loadExercises());
      commit('restore_from_device_mirror', 'activities', loadActivities());
      nutrition.reload();
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Once there's history worth keeping, ask the browser not to clear it when space is low or the
  // app hasn't been opened for a while.
  const hasHistory = workouts.length > 0 || biometrics.length > 0;
  useEffect(() => {
    if (hasHistory) void requestPersistentStorage();
  }, [hasHistory]);

  // Opt-in automatic encrypted backup: whenever core local data changes and the athlete has an
  // active Google Drive backup session, debounce and upload an AES-256-GCM encrypted snapshot.
  const cloudBackupEnabled = Boolean(profile.cloudBackup?.enabled) && !inIosApp;
  const lastBackupHashRef = useRef(profile.cloudBackup?.lastBackupHash);
  lastBackupHashRef.current = profile.cloudBackup?.lastBackupHash;
  useEffect(() => {
    if (!cloudBackupEnabled || typeof window === 'undefined') return;
    let timer: number | undefined;
    const scheduleUpload = () => {
      if (timer !== undefined) window.clearTimeout(timer);
      timer = window.setTimeout(async () => {
        const creds = getCachedDriveSessionCredentials();
        if (!creds?.accessToken || !creds.passphrase) return;
        const rawJson = exportAllUserDataJSON();
        const hash = computeBackupContentHash(rawJson);
        if (hash === lastBackupHashRef.current) return;
        try {
          const result = await runEncryptedDriveBackup({
            rawJson,
            passphrase: creds.passphrase,
            accessToken: creds.accessToken,
          });
          commit('cloud_backup_status', 'profile', (prev) => ({
            ...prev,
            cloudBackup: {
              enabled: true,
              provider: 'google_drive',
              lastBackedUpAt: result.backedUpAt,
              lastBackupHash: result.contentHash,
              lastRestoredAt: prev.cloudBackup?.lastRestoredAt,
            },
          }));
        } catch (err) {
          console.warn('Automatic encrypted Google Drive backup skipped:', err);
        }
      }, 12_000);
    };
    window.addEventListener(DATA_CHANGED_EVENT, scheduleUpload);
    return () => {
      window.removeEventListener(DATA_CHANGED_EVENT, scheduleUpload);
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [cloudBackupEnabled, commit]);

  // The streak always follows the saved workouts and active days (after imports, demo loads,
  // deletions or a long break).
  const activeDatesKey = activeDates.join(',');
  useEffect(() => {
    const streak = computeTrainingStreak(workouts, Date.now(), activeDates);
    if (streak !== profile.streakDays) commit('streak_refresh', 'profile', (p) => ({ ...p, streakDays: streak }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workouts, activeDatesKey]);

  // Seed the owner's saved Phase 1 BT program and 2017 historical logs once on sign-in or launch.
  const importedSheetsKey = profile.importedSheetIds?.join(',') || '';
  useEffect(() => {
    if (!canUseMusclePlan(profile.email)) return;
    if (profile.importedSheetIds?.includes(PHASE_1_BT_SHEET_MARKER)) return;
    const seeded = ensureOwnerPhase1BtSeeded({
      profile,
      workouts,
      biometrics,
      exercises,
    });
    if (!seeded.didImport) return;
    const rebuiltStates = rebuildIsolatedProgressionStates(seeded.workouts, bodyweightEmaKg);
    commit('seed_owner_program', 'profile', { ...seeded.profile, exerciseProgressionStates: rebuiltStates });
    commit('seed_owner_program', 'workouts', seeded.workouts);
    commit('seed_owner_program', 'biometrics', seeded.biometrics);
    setExercises(seeded.exercises);
    clearAiGenerationCaches();
    clearKnowledgeGraphCache();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile.email, importedSheetsKey]);

  // On the 6-week plan, today's session must be the plan's next workout (with the athlete's own
  // weights). A fresh install or cleared session otherwise starts on a generic split day.
  // An unstarted session that isn't the plan's next workout is out of date (e.g. from an older save),
  // so the Workout page always matches the Program page.
  useEffect(() => {
    if (!isPlanProgram(profile.programType)) return;
    if (activeWorkout.exercises.some((ex) => ex.sets.some((s) => s.completed))) return;
    const next = getNextProgramWorkoutNumber(workouts, activePlan, profile.planCycleStarts, profile.planStartWorkouts);
    if (activeWorkout.programWorkoutNumber === next && getSessionPlanId(activeWorkout) === activePlan.id) return;
    // A workout the athlete chose to do first this week ("Do legs first", H1-19) stays until it is done.
    if (
      getSessionPlanId(activeWorkout) === activePlan.id &&
      activeWorkout.programWorkoutNumber !== undefined &&
      doFirstWorkoutNumbers(activePlan, buildPlanOverview(workouts, activePlan, [], profile.planCycleStarts, profile.planStartWorkouts)).includes(activeWorkout.programWorkoutNumber)
    )
      return;
    commit('sync_plan_workout', 'activeWorkout', prepareSession(generatePlanWorkout(activePlan, next), { isProgramPlan: true }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile.programType, activePlan.id, workouts, profile.planCycleStarts, profile.planStartWorkouts]);

  // When recovery changes before anything is logged, the unstarted session's weights are worked out
  // again for it (low recovery: nothing goes up; back to normal: planned progression returns). A session
  // the athlete already lightened by hand keeps their choice.
  useEffect(() => {
    if (!isPlanProgram(profile.programType) || !activeWorkout.programWorkoutNumber) return;
    if (activeWorkout.exercises.some((ex) => ex.sets.some((s) => s.completed))) return;
    if (activeWorkout.readinessState === readiness.state) return;
    commit('recovery_replan', 'activeWorkout', (prev) =>
      prev.recoveryModulation
        ? { ...prev, readinessState: readiness.state }
        : prepareSession(prev, { isProgramPlan: true, location: 'gym' })
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readiness.state, activeWorkout.programWorkoutNumber]);

  // A workout left waiting through a long break becomes the first workout back: last time's weights, one
  // set fewer (periodization.ts RETURN_AFTER_GAP_DAYS). Checked on opening, and when the app comes back on screen.
  const [openedOn, setOpenedOn] = useState(() => localDateString());
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') setOpenedOn(localDateString());
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);
  useEffect(() => {
    if (!isPlanProgram(profile.programType) || !activeWorkout.programWorkoutNumber) return;
    if (!needsFirstBackReplan(activeWorkout, workouts, openedOn)) return;
    commit('first_back_replan', 'activeWorkout', (prev) =>
      prepareSession({ ...prev, date: openedOn }, { isProgramPlan: true, location: prev.location })
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openedOn, activeWorkout.id, workouts]);

  // Auto-expire temporary environment overlays cleanly when opening a workout past expiresAtEpochMs
  // with zero confirmation modals, restoring master anchor exercises and clean Home-Gym re-entry cues.
  useEffect(() => {
    const check = resolveActiveOverlay(profile.activeEnvironmentOverlay, Date.now());
    if (!check.expired) return;
    commit('overlay_expired', 'profile', (prev) => ({
      ...prev,
      activeEnvironmentOverlay: null,
      activeLocation: 'gym',
    }));
    if (!activeWorkout.completed && !activeWorkout.exercises.some((ex) => ex.sets.some((s) => s.completed))) {
      const restored = applyEnvironmentOverlayToSession({
        session: activeWorkout,
        overlay: null,
        exerciseCatalog: exercises,
        historicalWorkouts: workouts,
        storedProgressionStates: profile.exerciseProgressionStates,
        userBodyweightKg: bodyweightEmaKg,
        unit: profile.weightUnit || 'kg',
      });
      commit('overlay_expired', 'activeWorkout', restored);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile.activeEnvironmentOverlay?.overlayId, profile.activeEnvironmentOverlay?.expiresAtEpochMs]);

  // Handler: a set was ticked off. Starts the labelled rest timer and celebrates a personal best once per set.
  const handleSetCompleted = (
    _exerciseName: string,
    _setNumber: number,
    completedSet?: WorkoutSet,
    exercise?: ExerciseSession,
    restMeta?: {
      recalibrationStatus?: string;
      leverageUpgradeNudge?: LeverageUpgradeNudge;
      onApplyLeverageUpgrade?: () => void;
    }
  ) => {
    if (!exercise || !completedSet) return;

    const currentLoc = activeWorkout.location || profile.activeLocation || 'gym';
    const isFirstEver = workouts.filter((w) => w.completed).length === 0;
    markWorkoutStartedIfFirstSet({
      workoutId: activeWorkout.id,
      programType: profile.programType,
      goalPhase: profile.goalPhase,
      location: currentLoc,
      readiness: readiness.state,
      isFirstEverWorkout: isFirstEver,
    });
    trackMetric('workout.set_completed', 1, {
      program_type: profile.programType,
      goal_phase: profile.goalPhase,
      location: currentLoc,
      set_type:
        !isWorkingSet(completedSet)
          ? 'warmup'
          : completedSet.setType ?? 'working',
    });

    const rest = planRestAfterSet(activeWorkout, exercise, completedSet.id);
    if (rest.seconds === 0) {
      setRestTimer(null);
    } else {
      const startedAt = Date.now();
      setRestTimer({ startedAt, endsAt: startedAt + rest.seconds * 1000, context: { ...rest.context, ...(restMeta ?? {}) } });
    }

    const best = evaluateSetPersonalBest(activeWorkout, workouts, exercise, completedSet, weightUnit);
    if (best) {
      trackMetric('workout.personal_best', 1, {
        program_type: profile.programType,
        goal_phase: profile.goalPhase,
        location: currentLoc,
        pillar: exercise.pillar,
      });
      commit('log_workout_set', 'activeWorkout', (prev) => ({
        ...prev,
        celebratedSetIds: [...(prev.celebratedSetIds || []), completedSet.id],
      }));
      celebrate(best);
    }
  };

  // Handler: Switch Split Day dynamically
  const handleSwitchSplitDay = (split: SplitDayType, navigateToTrain = false) => {
    const smartSession = generateSmartWorkoutSession(
      split,
      workouts,
      exercises,
      readiness.state,
      profile.mesocycleWeek || 1,
      profile.activeLocation || 'gym',
      profile.homeEquipment || ['bench', 'dumbbells', 'trx', 'pullup_bar'],
      profile.goalPhase,
      bodyweightEmaKg,
      profile.scheduledWeekLocations
    );
    commit('start_workout', 'activeWorkout', prepareSession(smartSession));
    if (navigateToTrain) {
      setActiveTab('train');
    }
  };

  // Handler: Apply AI Coach mutations (Equipment, Scheduled Location, Split, Workout, Biometrics, Activities)
  const handleApplyAssistantAction = (
    updatedProfile?: Partial<UserProfile>,
    updatedWorkout?: WorkoutSession,
    updatedBiometrics?: BiometricLog[],
    updatedActivities?: ActivityLog[],
    by: StateChangeBy = 'coach_change',
    updatedNutrition?: NutritionData
  ) => {
    if (updatedNutrition) nutrition.setData(updatedNutrition);
    if (updatedProfile?.goalPhase && !updatedWorkout) {
      handleUpdateGoalPhase(updatedProfile.goalPhase);
    }
    if (updatedProfile) {
      commit(by, 'profile', (prev) => ({ ...prev, ...updatedProfile }));
    }
    if (updatedBiometrics) {
      saveBiometrics(updatedBiometrics);
      commit(by, 'biometrics', updatedBiometrics);
    }
    if (updatedActivities) {
      saveActivities(updatedActivities);
      commit(by, 'activities', updatedActivities);
    }
    if (updatedWorkout) {
      commit(by, 'activeWorkout', fillWeightless(updatedWorkout));
    }
  };

  const handleUndoAssistantAction = (snapshot: CoachUndoSnapshot) => {
    if (snapshot.nutrition) {
      const { before, after } = snapshot.nutrition;
      nutrition.setData((now) => carryChange(now, after, before));
    }
    if (snapshot.previousProfile) {
      const prevSnap = snapshot.previousProfile;
      commit('undo', 'profile', (prev) => {
        const restoredProfile: UserProfile = {
          ...prev,
          ...prevSnap,
          ...('athleteMemories' in prevSnap ? { athleteMemories: prevSnap.athleteMemories } : {}),
          ...('planCycleStarts' in prevSnap ? { planCycleStarts: prevSnap.planCycleStarts } : {}),
          ...('planStartWorkouts' in prevSnap ? { planStartWorkouts: prevSnap.planStartWorkouts } : {}),
          ...('goalSettings' in prevSnap ? { goalSettings: prevSnap.goalSettings } : {}),
          ...('progressWidgets' in prevSnap ? { progressWidgets: prevSnap.progressWidgets } : {}),
          ...('workoutDisplay' in prevSnap ? { workoutDisplay: prevSnap.workoutDisplay } : {}),
          ...('programOverrides' in prevSnap ? { programOverrides: prevSnap.programOverrides } : {}),
          ...('dismissedInterventions' in prevSnap ? { dismissedInterventions: prevSnap.dismissedInterventions } : {}),
          ...('activeEnvironmentOverlay' in prevSnap
            ? { activeEnvironmentOverlay: prevSnap.activeEnvironmentOverlay }
            : {}),
        };
        saveProfile(restoredProfile);
        return restoredProfile;
      });
    }
    if (snapshot.previousWorkout) {
      saveActiveWorkout(snapshot.previousWorkout);
      commit('undo', 'activeWorkout', snapshot.previousWorkout);
    }
    if (snapshot.previousBiometrics) {
      saveBiometrics(snapshot.previousBiometrics);
      commit('undo', 'biometrics', snapshot.previousBiometrics);
    }
    if (snapshot.previousActivities) {
      saveActivities(snapshot.previousActivities);
      commit('undo', 'activities', snapshot.previousActivities);
    }
  };

  // Product-wide handler: Accept a suggested program adaptation immediately (persists overrides + syncs active workout)
  // The last accepted phase-timing change, so the Program page can undo it in one tap.
  const [phaseChangeUndo, setPhaseChangeUndo] = useState<CoachUndoSnapshot | null>(null);

  const handleAcceptIntervention = (intervention: CoachIntervention): void => {
    trackMetric('program.adaptation_responded', 1, {
      program_type: profile.programType,
      decision: 'accepted',
      kind: intervention.kind,
    });
    void import('./services/coachTools').then(({ applyCoachInterventionToState }) => {
      const result = applyCoachInterventionToState({
        intervention,
        profile,
        activeWorkout,
        workouts,
        biometrics,
        exerciseCatalog: exercises,
        bodyweightEmaKg,
        readinessState: readiness.state,
        trainingPlan: activePlan,
      });
      const nextProfile: UserProfile = { ...profile, ...result.updatedProfilePatch };
      saveProfile(nextProfile);
      commit('accept_suggestion', 'profile', nextProfile);
      if (intervention.blockMove) {
        setPhaseChangeUndo({
          label: intervention.title,
          previousProfile: result.previousProfileSnapshot,
          previousWorkout: result.previousActiveWorkout,
        });
      }
      if (result.updatedActiveWorkout) {
        const synced = fillWeightless(result.updatedActiveWorkout);
        saveActiveWorkout(synced);
        commit('accept_suggestion', 'activeWorkout', synced);
      }
    });
  };

  // Product-wide handler: Dismiss a suggested program adaptation permanently across all surfaces
  const handleDismissIntervention = (intervention: CoachIntervention): void => {
    trackMetric('program.adaptation_responded', 1, {
      program_type: profile.programType,
      decision: 'dismissed',
      kind: intervention.kind,
    });
    const planId = activePlan.id;
    const patch = dismissCoachIntervention(profile, intervention.id, planId);
    const nextProfile: UserProfile = { ...profile, ...patch };
    saveProfile(nextProfile);
    commit('dismiss_suggestion', 'profile', nextProfile);
  };

  // Rebuild an unstarted queued plan workout cleanly after removing or resetting program overrides
  const syncUnstartedPlanWorkoutAfterOverrideChange = (nextProfile: UserProfile) => {
    if (
      activeWorkout.completed ||
      !activeWorkout.programWorkoutNumber ||
      activeWorkout.exercises.some((ex) => ex.sets.some((s) => s.completed))
    ) {
      return;
    }
    const nextPlan = resolveActivePlan(nextProfile);
    if ((activeWorkout.planId ?? nextPlan.id) !== nextPlan.id) return;
    const rebuilt = prepareSession(
      generatePlanWorkout(nextPlan, activeWorkout.programWorkoutNumber),
      { isProgramPlan: true, location: activeWorkout.location || nextProfile.activeLocation }
    );
    const hydrated = fillWeightless({ ...rebuilt, date: activeWorkout.date });
    saveActiveWorkout(hydrated);
    commit('sync_plan_workout', 'activeWorkout', hydrated);
  };

  const handleRemoveProgramOverride = (overrideId: string) => {
    trackMetric('program.override_changed', 1, {
      program_type: profile.programType,
      action: 'removed',
    });
    const patch = removeProgramOverride(profile, overrideId);
    const nextProfile: UserProfile = { ...profile, ...patch };
    saveProfile(nextProfile);
    commit('remove_program_edit', 'profile', nextProfile);
    syncUnstartedPlanWorkoutAfterOverrideChange(nextProfile);
  };

  const handleClearProgramOverrides = (planId: string) => {
    trackMetric('program.override_changed', 1, {
      program_type: profile.programType,
      action: 'cleared',
    });
    const patch = clearPlanProgramOverrides(profile, planId);
    const nextProfile: UserProfile = { ...profile, ...patch };
    saveProfile(nextProfile);
    commit('clear_program_edits', 'profile', nextProfile);
    syncUnstartedPlanWorkoutAfterOverrideChange(nextProfile);
  };

  // Handler: Apply (or clear) a temporary Environment Overlay without mutating master program templates
  const handleApplyEnvironmentOverlay = (overlay: EnvironmentOverlay | null) => {
    const nowMs = Date.now();
    const resolved = resolveActiveOverlay(overlay, nowMs);
    const nextOverlay = resolved.active;
    const nextLocation = overlayToTrainingLocation(nextOverlay);

    commit('switch_location', 'profile', (prev) => ({
      ...prev,
      activeEnvironmentOverlay: nextOverlay,
      activeLocation: nextLocation,
    }));

    // When returning to Full Gym on a plan workout that was originally generated outside the gym
    // (no anchorExerciseId stored on slots), restore unstarted exercises from the master plan first.
    let baseSession = activeWorkout;
    if (
      !nextOverlay &&
      activeWorkout.programWorkoutNumber &&
      !activeWorkout.exercises.some((ex) => Boolean(ex.anchorExerciseId))
    ) {
      const rebuilt = prepareSession(generatePlanWorkout(activePlan, activeWorkout.programWorkoutNumber), {
        isProgramPlan: true,
        location: 'gym',
      });
      const startedIds = new Set(
        activeWorkout.exercises.filter((ex) => ex.sets.some((s) => s.completed)).map((ex) => ex.exerciseId)
      );
      baseSession = {
        ...activeWorkout,
        location: 'gym',
        exercises: activeWorkout.exercises.map((ex, idx) => {
          const planned = rebuilt.exercises[idx];
          return ex.sets.some((s) => s.completed) || !planned || startedIds.has(planned.exerciseId) ? ex : planned;
        }),
      };
    }

    const overlaid = applyEnvironmentOverlayToSession({
      session: baseSession,
      overlay: nextOverlay,
      exerciseCatalog: exercises,
      historicalWorkouts: workouts,
      storedProgressionStates: profile.exerciseProgressionStates,
      userBodyweightKg: bodyweightEmaKg,
      nowMs,
      unit: profile.weightUnit || 'kg',
    });
    commit('switch_location', 'activeWorkout', fillWeightless(overlaid));
  };

  // Handler: Switch Training Location ('gym' | 'home' | 'travel') in 1 tap from the 3-dots menu.
  // Persistent until changed back — Home uses equipment configured in onboarding or settings.
  const handleSwitchTrainingLocation = (location: TrainingLocation) => {
    const prevLoc = profile.activeLocation || 'gym';
    if (location !== prevLoc) {
      trackMetric('workout.location_switched', 1, {
        program_type: profile.programType,
        from_location: prevLoc,
        to_location: location,
      });
    }
    const homeInv = profile.equipmentInventories?.home;
    const overlay = createOverlayForTrainingLocation(
      location,
      profile.homeEquipment,
      Date.now(),
      location === 'home'
        ? {
            maxDumbbellKg: homeInv?.dumbbellMaxKg ?? null,
            dumbbellStepKg: homeInv?.dumbbellStepKg ?? null,
          }
        : undefined
    );
    handleApplyEnvironmentOverlay(overlay);
  };

  // Handler: Update athlete profile (and sync Home overlay if home gear/inventory changes while in Home mode)
  const handleUpdateProfile = (up: Partial<UserProfile>) => {
    if (up.telemetryOptOut !== undefined) {
      setTelemetryOptOut(Boolean(up.telemetryOptOut));
    }
    if (up.goalSettings !== undefined) {
      trackMetric('goal.custom_updated', 1, { action: 'updated', metric: 'custom' });
    }
    const nextHomeEquipment = up.homeEquipment ?? profile.homeEquipment;
    const nextHomeInv = up.equipmentInventories?.home ?? profile.equipmentInventories?.home;
    const updatedHomeSetup =
      (up.homeEquipment !== undefined || up.equipmentInventories !== undefined) &&
      profile.activeLocation === 'home';
    if (updatedHomeSetup) {
      const syncedOverlay = createOverlayForTrainingLocation('home', nextHomeEquipment, Date.now(), {
        maxDumbbellKg: nextHomeInv?.dumbbellMaxKg ?? null,
        dumbbellStepKg: nextHomeInv?.dumbbellStepKg ?? null,
      });
      commit('update_settings', 'profile', (p) => ({ ...p, ...up, activeEnvironmentOverlay: syncedOverlay }));
      commit('update_settings', 'activeWorkout', (prev) =>
        applyEnvironmentOverlayToSession({
          session: prev,
          overlay: syncedOverlay,
          exerciseCatalog: exercises,
          historicalWorkouts: workouts,
          storedProgressionStates: profile.exerciseProgressionStates,
          userBodyweightKg: bodyweightEmaKg,
          unit: profile.weightUnit || 'kg',
        })
      );
    } else {
      commit('update_settings', 'profile', (p) => ({ ...p, ...up }));
    }
  };

  // Handler: Save inline edits to a completed past workout & keep streak + isolated progression states in sync
  const handleUpdatePastWorkout = (updated: WorkoutSession) => {
    trackMetric('workout.past_edited', 1, { program_type: profile.programType });
    const result = updatePastWorkoutInHistory({
      workouts,
      updatedWorkout: updated,
      activities,
      defaultBodyweightKg: bodyweightEmaKg,
    });
    commit('edit_past_workout', 'workouts', result.nextWorkouts);
    commit('edit_past_workout', 'profile', (prev) => ({
      ...prev,
      streakDays: result.streakDays,
      lastWorkoutDate: result.lastWorkoutDate,
      exerciseProgressionStates: result.exerciseProgressionStates,
    }));
    clearAiGenerationCaches();
    clearKnowledgeGraphCache();
    setToast({
      tag: 'Saved',
      message: 'Workout updated. Strength trends and progression targets recalculated.',
    });
  };

  // Handler: Delete a completed past workout & recalculate streak + isolated progression states
  const handleDeletePastWorkout = (workoutId: string) => {
    trackMetric('workout.past_deleted', 1, { program_type: profile.programType });
    const result = deletePastWorkoutFromHistory({
      workouts,
      workoutId,
      activities,
      defaultBodyweightKg: bodyweightEmaKg,
    });
    commit('delete_past_workout', 'workouts', result.nextWorkouts);
    commit('delete_past_workout', 'profile', (prev) => ({
      ...prev,
      streakDays: result.streakDays,
      lastWorkoutDate: result.lastWorkoutDate,
      exerciseProgressionStates: result.exerciseProgressionStates,
    }));
    clearAiGenerationCaches();
    clearKnowledgeGraphCache();
    setToast({
      tag: 'Removed',
      message: 'Workout removed from history. Strength trends and streak updated.',
    });
  };

  // Handler: Complete Onboarding / Goals, Health Connect, Baseline Stats & Equipment Setup
  const handleCompleteOnboarding: OnboardingModalProps['onCompleteOnboarding'] = (setup) => {
    const athlete = setup.athlete;
    const startingBodyweight = athlete?.bodyweightKg && athlete.bodyweightKg > 0 ? athlete.bodyweightKg : undefined;
    const ownLiftDef = setup.ownGoal ? exercises.find((e) => e.id === setup.ownGoal!.exerciseId) : undefined;
    const ownGoalFromSetup = setup.ownGoal
      ? setup.ownGoal.metric === 'steps'
        ? makeCustomGoal(STEPS_GOAL_EXERCISE_ID, ownGoalName(STEPS_GOAL_EXERCISE_ID, 'Daily steps'), 'steps', setup.ownGoal.target, localDateString())
        : ownLiftDef
        ? makeCustomGoal(ownLiftDef.id, ownGoalName(ownLiftDef.id, ownLiftDef.name), setup.ownGoal.metric, setup.ownGoal.target, localDateString())
        : null
      : null;

    let nextProfile: UserProfile = {
      ...profile,
      goalPhase: setup.goalPhase,
      programType: setup.programType,
      activeLocation: setup.activeLocation,
      activeEnvironmentOverlay: createOverlayForTrainingLocation(
        setup.activeLocation,
        setup.homeEquipment,
        Date.now(),
        setup.activeLocation === 'home'
          ? {
              maxDumbbellKg: profile.equipmentInventories?.home?.dumbbellMaxKg ?? null,
              dumbbellStepKg: profile.equipmentInventories?.home?.dumbbellStepKg ?? null,
            }
          : undefined
      ),
      availableLocations: setup.availableLocations,
      homeEquipment: setup.homeEquipment,
      onboardingCompleted: true,
      ...(athlete
        ? {
            gender: athlete.gender,
            ...(athlete.sexEntered ? { sexEntered: true } : {}),
            ...(athlete.age && athlete.ageEntered ? { age: athlete.age, ageEntered: true } : {}),
            ...(athlete.measuredHeightCm ? { measuredHeightCm: athlete.measuredHeightCm, heightCm: athlete.measuredHeightCm } : {}),
            experienceLevel: athlete.experienceLevel,
            weightUnit: athlete.weightUnit,
            ...(athlete.heightUnit ? { heightUnit: athlete.heightUnit } : {}),
          }
        : {}),
      ...(setup.healthConnectConnected
        ? {
            healthConnectConnected: true,
            healthConnectActivities: true,
            wearableSource: profile.wearableSource ?? 'health_connect',
            healthConnectLastSync: new Date().toISOString(),
          }
        : {}),
      ...(setup.showRirTracking !== undefined
        ? {
            workoutDisplay: {
              ...(profile.workoutDisplay ?? {}),
              showRirTracking: setup.showRirTracking,
            },
          }
        : {}),
      ...(setup.habitAnchor !== undefined ? { habitAnchor: setup.habitAnchor } : {}),
      mesocycleWeek: profile.onboardingCompleted ? profile.mesocycleWeek : 1,
      // A goal of the athlete's own, set in onboarding, joins the plan's three.
      ...(ownGoalFromSetup ? { goalSettings: { ...profile.goalSettings, customGoals: [...(profile.goalSettings?.customGoals ?? []).filter((g) => g.id !== ownGoalFromSetup.id), ownGoalFromSetup].slice(-MAX_CUSTOM_GOALS) } } : {}),
    };
    let nextWorkouts: WorkoutSession[] = workouts;
    let nextBiometrics: BiometricLog[] = biometrics;
    let nextExercises: ExerciseDefinition[] = exercises;

    // Apply optional existing spreadsheet program + historical sets imported during onboarding.
    if (setup.importedSpreadsheet) {
      const mergedSheet = applySpreadsheetImportToState(
        {
          profile: nextProfile,
          workouts: nextWorkouts,
          biometrics: nextBiometrics,
          exercises: nextExercises,
        },
        setup.importedSpreadsheet.parsed,
        {
          activateProgram: setup.importedSpreadsheet.activateProgram,
          importHistory: setup.importedSpreadsheet.importHistory,
        }
      );
      nextProfile = mergedSheet.profile;
      nextWorkouts = mergedSheet.workouts;
      nextBiometrics = mergedSheet.biometrics;
      nextExercises = mergedSheet.exercises;
    }

    // Apply optional competitor CSV workout history (Hevy, Strong, FitNotes) imported during onboarding.
    if (setup.importedCompetitorHistory) {
      const { merged } = mergeImportedWorkouts(nextWorkouts, setup.importedCompetitorHistory.workouts);
      nextWorkouts = merged;
      if (setup.importedCompetitorHistory.addedExercises.length > 0) {
        const ids = new Set(nextExercises.map((e) => e.id));
        const fresh = setup.importedCompetitorHistory.addedExercises.filter((e) => !ids.has(e.id));
        if (fresh.length > 0) nextExercises = [...nextExercises, ...fresh];
      }
    }

    // Merge real historical biometrics from Health Connect AND/OR explicit manual baseline entries (never overwriting with 0).
    if ((setup.importedBiometrics && setup.importedBiometrics.length > 0) || setup.manualBaselineBiometric || startingBodyweight) {
      const todayStr = localDateString();
      const byDate = new Map<string, BiometricLog>();
      for (const item of nextBiometrics) byDate.set(item.date, { ...item });

      // 1. Merge real Health Connect history first (filling only missing/zero fields on existing days).
      for (const incoming of setup.importedBiometrics ?? []) {
        const existing = byDate.get(incoming.date);
        if (!existing) {
          byDate.set(incoming.date, { ...incoming });
        } else {
          byDate.set(incoming.date, {
            ...existing,
            bodyweightKg: existing.bodyweightKg > 0 ? existing.bodyweightKg : incoming.bodyweightKg,
            hrvRmssd: existing.hrvRmssd > 0 ? existing.hrvRmssd : incoming.hrvRmssd,
            restingHr: existing.restingHr > 0 ? existing.restingHr : incoming.restingHr,
            sleepHours: existing.sleepHours > 0 ? existing.sleepHours : incoming.sleepHours,
            steps: existing.steps > 0 ? existing.steps : incoming.steps,
            activeZoneMinutes: existing.activeZoneMinutes > 0 ? existing.activeZoneMinutes : incoming.activeZoneMinutes,
            vo2Max: (existing.vo2Max || 0) > 0 ? existing.vo2Max : incoming.vo2Max,
            bodyFatPct: existing.bodyFatPct && existing.bodyFatPct > 0 ? existing.bodyFatPct : incoming.bodyFatPct,
          });
        }
      }

      // 2. Apply explicit manual bodyweight onto today's record (only if the athlete actually entered one).
      const manual = setup.manualBaselineBiometric;
      const explicitTodayWeight = manual?.bodyweightKg ?? (!setup.importedBiometrics?.length ? startingBodyweight : undefined);
      if (explicitTodayWeight) {
        const existingToday = byDate.get(todayStr);
        if (existingToday) {
          byDate.set(todayStr, {
            ...existingToday,
            bodyweightKg: explicitTodayWeight,
          });
        } else {
          byDate.set(todayStr, {
            date: todayStr,
            bodyweightKg: explicitTodayWeight,
            hrvRmssd: 0,
            restingHr: 0,
            sleepHours: 0,
            steps: 0,
            activeZoneMinutes: 0,
            isManualEntry: true,
          });
        }
      }

      nextBiometrics = Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
    }

    if (nextWorkouts.length > workouts.length) {
      nextProfile = {
        ...nextProfile,
        exerciseProgressionStates: rebuildIsolatedProgressionStates(
          nextWorkouts,
          startingBodyweight ?? bodyweightEmaKg,
          nextProfile.exerciseProgressionStates
        ),
      };
    }

    // "Start my first workout" opens on a workout whatever day it is; editing setup later never moves the week.
    if (!profile.onboardingCompleted) nextProfile = { ...nextProfile, weekDayChanges: firstWorkoutWeekChanges(nextProfile, nextWorkouts) };

    commit('complete_onboarding', 'profile', nextProfile);
    if (nextWorkouts !== workouts) commit('complete_onboarding', 'workouts', nextWorkouts);
    if (nextBiometrics !== biometrics) commit('complete_onboarding', 'biometrics', nextBiometrics);
    if (nextExercises !== exercises) setExercises(nextExercises);

    // Merge recent workouts imported from Health Connect into active days cleanly.
    if (setup.importedActivities && setup.importedActivities.length > 0) {
      commit('complete_onboarding', 'activities', (prev) => mergeDetectedActivities(prev, setup.importedActivities!, loadDismissedActivityIds()).merged);
    }

    // Re-running setup (e.g. to edit equipment) must not throw away a workout in progress.
    const hasProgress = activeWorkout.exercises.some((ex) => ex.sets.some((st) => st.completed));
    // Editing from Settings stays in Settings; only finishing first-time setup goes to the workout.
    const isEditingSetup = Boolean(profile.onboardingCompleted);
    trackMetric('onboarding.completed', 1, {
      mode: isEditingSetup ? 'edit' : 'initial',
      program_type: nextProfile.programType || setup.programType,
      goal_phase: setup.goalPhase,
      location: setup.activeLocation,
      health_connected: Boolean(
        setup.healthConnectConnected || (setup.importedBiometrics && setup.importedBiometrics.length > 0)
      ),
      experience: athlete?.experienceLevel || profile.experienceLevel || 'intermediate',
    });
    if (setup.importedSpreadsheet) {
      trackMetric('onboarding.import_used', 1, { source: 'spreadsheet', surface: 'onboarding' });
    }
    if (setup.importedCompetitorHistory) {
      trackMetric('onboarding.import_used', 1, { source: 'competitor_csv', surface: 'onboarding' });
    }
    if (setup.importedBiometrics && setup.importedBiometrics.length > 0) {
      trackMetric('onboarding.import_used', 1, {
        source: activitySync.hcStatus.provider === 'apple_health' ? 'apple_health' : 'health_connect',
        surface: 'onboarding',
      });
    }
    if (isEditingSetup) setToast({ message: 'Where you train is saved.', tag: 'Saved' });
    if (isEditingSetup && hasProgress) return;

    // Quickest path to value: Generate Day 1 workout for the chosen (or imported) plan and take user to Workout tab
    const effectiveProgramType = nextProfile.programType || setup.programType;
    const starterSplit = getFirstSplitDayForProgram(effectiveProgramType);
    const isPlan = isPlanProgram(effectiveProgramType);
    const setupPlan = resolveActivePlan(nextProfile);
    const starterSession = isPlan
      ? generatePlanWorkout(setupPlan, getNextProgramWorkoutNumber(nextWorkouts, setupPlan, nextProfile.planCycleStarts, nextProfile.planStartWorkouts))
      : generateSmartWorkoutSession(
          starterSplit,
          nextWorkouts,
          nextExercises,
          readiness.state,
          profile.onboardingCompleted ? profile.mesocycleWeek || 1 : 1,
          setup.activeLocation,
          setup.homeEquipment,
          setup.goalPhase,
          startingBodyweight ?? bodyweightEmaKg
        );
    commit('complete_onboarding', 'activeWorkout', 
      prepareSession(starterSession, {
        isProgramPlan: isPlan,
        history: nextWorkouts,
        exerciseCatalog: nextExercises,
        location: setup.activeLocation,
        homeEquipment: setup.homeEquipment,
        overrides: athlete
          ? {
              experienceLevel: athlete.experienceLevel,
              gender: athlete.gender,
              weightUnit: athlete.weightUnit,
              bodyweightKg: startingBodyweight,
            }
          : undefined,
      })
    );
    const addedHistoricalCount = nextWorkouts.length - workouts.length;
    if (!isEditingSetup && (setup.importedSpreadsheet || addedHistoricalCount > 0)) {
      const planPart = setup.importedSpreadsheet?.parsed.savedPlan.name;
      setToast({
        tag: 'Imported',
        message:
          planPart && addedHistoricalCount > 0
            ? `Saved ${planPart} and imported ${addedHistoricalCount} past workouts. Week 1 starts from your numbers.`
            : planPart
            ? `Saved ${planPart}. Your first workout is ready.`
            : `Imported ${addedHistoricalCount} past workouts. Week 1 starts from your numbers, so there is no calibration week.`,
      });
    }
    if (!isEditingSetup) setActiveTab('train');
  };

  // Handler: Launch specific workout number from 6-Week Muscle Building Plan
  const handleLaunchWorkoutNumber = (workoutNum: number) => {
    const session = prepareSession(generatePlanWorkout(activePlan, workoutNum), {
      isProgramPlan: true,
    });
    commit('start_workout', 'activeWorkout', session);
    setActiveTab('train');
    // Doing a later workout first (H1-19): the earlier one stays next, so nothing is dropped.
    const next = getNextProgramWorkoutNumber(workouts, activePlan, profile.planCycleStarts, profile.planStartWorkouts);
    const nextTitle = activePlan.templates.find((t) => t.workoutNumber === next)?.title;
    setToast(
      next !== workoutNum && nextTitle
        ? {
            tag: 'Workout ready',
            message: `${formatSentenceCase(planWorkoutLabel(session.name))} first; ${formatSentenceCase(planWorkoutLabel(nextTitle))} stays next.`,
          }
        : { tag: 'Workout ready', message: `${formatSentenceCase(planWorkoutLabel(session.name))} is ready.` }
    );
  };

  // Handler: Switch Program Type (Standard Splits or 6-Week Muscle Building Plan)
  const handleUpdateProgram = (newProgramType: ProgramSplitType) => {
    if (newProgramType !== profile.programType) {
      trackMetric('program.changed', 1, {
        from_program: profile.programType || 'starter_6wk',
        to_program: newProgramType,
        goal_phase: profile.goalPhase || 'Lean Bulk',
        source: 'picker',
      });
    }
    commit('switch_program', 'profile', (prev) => ({ ...prev, programType: newProgramType }));
    if (isPlanProgram(newProgramType)) {
      // A started session is kept; the plan switch applies from the next workout.
      if (activeWorkout.exercises.some((ex) => ex.sets.some((s) => s.completed))) return;
      const plan = resolveActivePlan({ ...profile, programType: newProgramType });
      const session = generatePlanWorkout(plan, getNextProgramWorkoutNumber(workouts, plan, profile.planCycleStarts, profile.planStartWorkouts));
      commit('switch_program', 'activeWorkout', prepareSession(session, { isProgramPlan: true }));
    } else {
      const starterSplit = getFirstSplitDayForProgram(newProgramType);
      const session = generateSmartWorkoutSession(
        starterSplit,
        workouts,
        exercises,
        readiness.state,
        profile.mesocycleWeek || 1,
        profile.activeLocation || 'gym',
        profile.homeEquipment || ['bench', 'dumbbells', 'trx', 'pullup_bar'],
        profile.goalPhase,
        bodyweightEmaKg,
        profile.scheduledWeekLocations
      );
      commit('switch_program', 'activeWorkout', prepareSession(session));
    }
  };

  // Handler: Import a program and optional historical workouts/biometrics from a spreadsheet
  const handleImportSpreadsheetProgram = (
    parsed: ParsedProgramImport,
    opts: { activateProgram: boolean; importHistory: boolean }
  ) => {
    const merged = applySpreadsheetImportToState(
      { profile, workouts, biometrics, exercises },
      parsed,
      {
        activateProgram: opts.activateProgram,
        importHistory: opts.importHistory,
      }
    );
    const rebuiltStates = rebuildIsolatedProgressionStates(
      merged.workouts,
      bodyweightEmaKg,
      merged.profile.exerciseProgressionStates
    );
    const nextProfile: UserProfile = {
      ...merged.profile,
      exerciseProgressionStates: rebuiltStates,
    };
    commit('import_program', 'profile', nextProfile);
    commit('import_program', 'workouts', merged.workouts);
    commit('import_program', 'biometrics', merged.biometrics);
    setExercises(merged.exercises);
    clearAiGenerationCaches();
    clearKnowledgeGraphCache();

    if (
      opts.activateProgram &&
      !activeWorkout.exercises.some((ex) => ex.sets.some((s) => s.completed))
    ) {
      const nextPlan = resolveActivePlan(nextProfile);
      const nextNum = getNextProgramWorkoutNumber(merged.workouts, nextPlan, nextProfile.planCycleStarts, nextProfile.planStartWorkouts);
      commit('import_program', 'activeWorkout', 
        prepareSession(generatePlanWorkout(nextPlan, nextNum), {
          isProgramPlan: true,
          history: merged.workouts,
        })
      );
    }

    const addedWorkouts = merged.workouts.length - workouts.length;
    trackMetric('program.imported', 1, {
      activated: String(Boolean(opts.activateProgram)),
      with_history: String(addedWorkouts > 0),
    });
    setToast({
      tag: 'Program imported',
      message:
        addedWorkouts > 0
          ? `Saved ${parsed.savedPlan.name} (${parsed.savedPlan.templates.length} workouts) and added ${addedWorkouts} historical workouts.`
          : `Saved ${parsed.savedPlan.name} (${parsed.savedPlan.templates.length} workouts).`,
    });
  };

  // Handler: Remove a saved custom program (keeps all historical workouts intact)
  const handleDeleteCustomPlan = (planId: CustomPlanId) => {
    const fallbackType: ProgramSplitType =
      profile.programType === planId ? 'starter_6wk' : profile.programType || 'starter_6wk';
    if (profile.programType === planId) {
      trackMetric('program.changed', 1, {
        from_program: planId,
        to_program: fallbackType,
        goal_phase: profile.goalPhase || 'Lean Bulk',
        source: 'delete_custom',
      });
    }
    const nextProfile: UserProfile = {
      ...profile,
      customPlans: (profile.customPlans ?? []).filter((p) => p.id !== planId),
      programType: fallbackType,
    };
    commit('delete_custom_plan', 'profile', nextProfile);
    if (
      profile.programType === planId &&
      !activeWorkout.exercises.some((ex) => ex.sets.some((s) => s.completed))
    ) {
      const nextPlan = resolveActivePlan(nextProfile);
      commit('delete_custom_plan', 'activeWorkout', 
        prepareSession(
          generatePlanWorkout(nextPlan, getNextProgramWorkoutNumber(workouts, nextPlan, nextProfile.planCycleStarts, nextProfile.planStartWorkouts)),
          { isProgramPlan: true }
        )
      );
    }
  };


  // What to celebrate once the finish screen closes, and which saved workout a watch's readings belong to.
  const finishedRef = useRef<{ id: string; date: string; milestones: Milestone[] } | null>(null);

  // Handler: Complete the workout and advance the queue (see services/workoutCompletion.ts). Runs when
  // Finish is pressed, so a workout is saved even if the app closes on the finish screen.
  const handleFinishWorkout = () => {
    // A finished workout belongs to the new plan position, so a phase-timing change can't be undone after it.
    setPhaseChangeUndo(null);
    const result = completeWorkout({
      activeWorkout,
      history: workouts,
      profile,
      readiness,
      bodyweightKg: bodyweightEmaKg,
    });
    const { completedSession, nextHistory, nextMesocycleWeek } = result;
    const todayStr = completedSession.date;

    // Persist isolated per-exercise progression states (never merging dumbbell/bodyweight into barbell anchor)
    const nextProgressionStates: Record<string, ExerciseProgressionState> = {
      ...(profile.exerciseProgressionStates ?? {}),
    };
    const finishedAtMs = Date.now();
    for (const ex of completedSession.exercises) {
      const workingDone = ex.sets.filter(
        (s) => isLoggedWorkingSet(s)
      );
      if (workingDone.length === 0) continue;
      const topSet = workingDone.reduce((best, s) => {
        const w = setWeightKg(s);
        const bw = setWeightKg(best);
        return w > bw || (w === bw && (s.actualReps ?? 0) > (best.actualReps ?? 0)) ? s : best;
      });
      const prevState = nextProgressionStates[ex.exerciseId] ?? null;
      const isBw = ex.equipment === 'bodyweight' && !ex.isWeightedCalisthenic;
      const weightForState = isBw
        ? Math.max(1, bodyweightEmaKg * (ex.bodyweightLoadPct ?? 0.65))
        : setWeightKg(topSet);
      nextProgressionStates[ex.exerciseId] = updateExerciseProgressionStateDamped(
        prevState,
        {
          exerciseId: ex.exerciseId,
          weightKg: weightForState,
          reps: topSet.actualReps ?? topSet.targetReps ?? 0,
          rir: topSet.actualRir ?? topSet.targetRir ?? 2,
          loggedAtMs: finishedAtMs,
        },
        {
          isFirstAnchorCalibration:
            ex.calibrationSource === 'ANCHOR_PRIOR' || ex.calibrationSource === 'EFFORT_ONLY',
          storeWeightAsNull: isBw,
        }
      );
    }

    // Location persists as chosen until the athlete changes it back (no auto-revert on finish).
    const currentOverlayCheck = resolveActiveOverlay(profile.activeEnvironmentOverlay, finishedAtMs);
    const homeInv = profile.equipmentInventories?.home;
    const remainingOverlay =
      currentOverlayCheck.active ??
      createOverlayForTrainingLocation(
        profile.activeLocation || 'gym',
        profile.homeEquipment,
        finishedAtMs,
        profile.activeLocation === 'home'
          ? {
              maxDumbbellKg: homeInv?.dumbbellMaxKg ?? null,
              dumbbellStepKg: homeInv?.dumbbellStepKg ?? null,
            }
          : undefined
      );
    const nextActiveLocation = remainingOverlay
      ? overlayToTrainingLocation(remainingOverlay)
      : 'gym';

    commit('finish_workout', 'workouts', nextHistory);
    commit('finish_workout', 'profile', (prev) => ({
      ...prev,
      streakDays: computeTrainingStreak(nextHistory, finishedAtMs, activeDates),
      lastWorkoutDate: todayStr,
      mesocycleWeek: nextMesocycleWeek,
      activeEnvironmentOverlay: remainingOverlay,
      activeLocation: nextActiveLocation,
      exerciseProgressionStates: nextProgressionStates,
    }));

    const baseNextSession =
      isPlanProgram(profile.programType)
        ? prepareSession(
            generatePlanWorkout(activePlan, getNextProgramWorkoutNumber(nextHistory, activePlan, profile.planCycleStarts, profile.planStartWorkouts)),
            { isProgramPlan: true, location: 'gym', history: nextHistory }
          )
        : prepareSession(
            generateSmartWorkoutSession(
              getNextSplitDay(activeWorkout.splitDay, profile.programType),
              nextHistory,
              exercises,
              readiness.state,
              nextMesocycleWeek,
              'gym',
              profile.homeEquipment || [],
              profile.goalPhase,
              bodyweightEmaKg,
              profile.scheduledWeekLocations
            ),
            { history: nextHistory }
          );
    const nextSession =
      remainingOverlay || profile.activeEnvironmentOverlay
        ? applyEnvironmentOverlayToSession({
            session: baseNextSession,
            overlay: remainingOverlay,
            exerciseCatalog: exercises,
            historicalWorkouts: nextHistory,
            storedProgressionStates: nextProgressionStates,
            userBodyweightKg: bodyweightEmaKg,
            nowMs: finishedAtMs,
            unit: profile.weightUnit || 'kg',
          })
        : baseNextSession;
    commit('finish_workout', 'activeWorkout', nextSession);
    setRestTimer(null);
    setToast(null); // the last set's message must not cover the finish screen
    setActiveTab('train');
    if (typeof window !== 'undefined') window.scrollTo({ top: 0 });

    const { strengthMilestone, weekMilestone } = result;
    const completedSetsCount = completedSession.exercises.reduce(
      (acc, ex) => acc + ex.sets.filter((s) => s.completed).length,
      0
    );
    const completedExercisesCount = completedSession.exercises.filter((ex) =>
      ex.sets.some((s) => isDoneWorkingSet(s))
    ).length;
    const isBlockCompleted = Boolean(weekMilestone && /block complete/i.test(weekMilestone.title));
    const weekMatch = weekMilestone?.title.match(/week\s+(\d+)/i);
    const completedWeek = weekMatch ? Number(weekMatch[1]) : undefined;
    trackWorkoutCompletedMetrics({
      workoutId: activeWorkout.id,
      programType: profile.programType,
      goalPhase: profile.goalPhase,
      location: completedSession.location || profile.activeLocation || 'gym',
      readiness: readiness.state,
      isFirstEverWorkout: workouts.filter((w) => w.completed).length === 0,
      completedSetsCount,
      completedExercisesCount,
      durationMinutes: completedSession.durationMinutes,
      strengthMilestone,
      weekMilestone,
      completedWeek,
      isBlockCompleted,
    });
    finishedRef.current = {
      id: completedSession.id,
      date: completedSession.date,
      milestones: [strengthMilestone, weekMilestone].filter((m): m is Milestone => Boolean(m)),
    };
  };

  // Handler: the finish screen closed. Adds what a watch measured, then celebrates.
  const handleCloseFinish = (whoopTelemetry?: WhoopWorkoutStrainSummary) => {
    const finished = finishedRef.current;
    finishedRef.current = null;
    if (!finished) return;
    if (whoopTelemetry) {
      commit('finish_workout', 'biometrics', (prev) => mergeWhoopWorkoutTelemetryLog(prev, finished.date, whoopTelemetry));
      commit('finish_workout', 'workouts', (prev) =>
        prev.map((w) => (w.id === finished.id ? withWhoopTelemetry(w, whoopTelemetry) : w))
      );
    }
    finished.milestones.forEach((m, i) => setTimeout(() => celebrate(m), i * 2600));
  };

  // Handler: today's weight and body measurements
  const handleSaveMeasurements = (entry: MeasurementEntry) => {
    if (entry.heightCm) {
      commit('log_entry', 'profile', (prev) => ({ ...prev, measuredHeightCm: entry.heightCm, heightCm: entry.heightCm! }));
    }
    // Asked once on the weight form: these belong to the profile, not to the day's log.
    const { ageYears, sex, ...logFields } = entry;
    if (ageYears) commit('log_entry', 'profile', (prev) => ({ ...prev, age: ageYears, ageEntered: true }));
    if (sex) commit('log_entry', 'profile', (prev) => ({ ...prev, gender: sex, sexEntered: true }));
    const values = Object.fromEntries(Object.entries(logFields).filter(([, v]) => typeof v === 'number' && v > 0));
    if (Object.keys(values).length === 0) return;
    trackMetric('biometrics.logged', 1, {
      source: 'manual',
      has_tape: String(Object.keys(values).some((k) => k.endsWith('Cm'))),
      has_body_fat: String(typeof values.bodyFatPct === 'number' && values.bodyFatPct > 0),
    });
    const todayStr = localDateString();
    commit('log_entry', 'biometrics', (prev) => {
      const existingIndex = prev.findIndex((b) => b.date === todayStr);
      if (existingIndex >= 0) {
        return prev.map((b, idx) => (idx === existingIndex ? { ...b, ...values } : b));
      }
      // A new day's entry must not copy yesterday's recovery numbers.
      return [
        ...prev,
        {
          date: todayStr,
          bodyweightKg: 0,
          hrvRmssd: 0,
          restingHr: 0,
          sleepHours: 0,
          steps: 0,
          activeZoneMinutes: 0,
          ...values,
        },
      ];
    });
  };

  // Handler: Export JSON Backup (Google Play Data Portability)
  const handleExportData = () => {
    trackMetric('backup.executed', 1, { kind: 'json_export', outcome: 'success' });
    const json = exportAllUserDataJSON();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const todayStr = localDateString();
    a.href = url;
    a.download = `treise-backup-${todayStr}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  // Handler: Import JSON Backup
  const handleImportData = (rawJson: string) => {
    try {
      const restored = importUserDataJSON(rawJson);
      commit('import_backup', 'profile', restored.profile);
      commit('import_backup', 'biometrics', restored.biometrics);
      commit('import_backup', 'workouts', restored.workouts);
      commit('import_backup', 'activeWorkout', restored.activeWorkout);
      setExercises(restored.exercises);
      commit('import_backup', 'activities', restored.activities || []);
      if (restored.nutrition) nutrition.setData(restored.nutrition);
      trackMetric('backup.executed', 1, { kind: 'json_import', outcome: 'success' });
      setToast({ message: 'Workout and biometric backup restored successfully!',
        tag: 'Restored',
      });
    } catch (e) {
      trackMetric('backup.executed', 1, { kind: 'json_import', outcome: 'error' });
      setToast({ message: 'Could not restore backup: invalid JSON file.',
        tag: 'Import Error',
      });
    }
  };

  // Handler: 1-Click Training Data & Maxes Import (TrainHeroic .zip/CSV/JSON, Hevy, Strong, FitNotes, 1RM Sheet)
  const handleImportCompetitorHistory = (parsed: CompetitorCsvImportResult) => {
    trackMetric('onboarding.import_used', 1, {
      source: parsed.format,
      surface: 'settings',
    });
    const { merged, addedCount } = mergeImportedWorkouts(workouts, parsed.workouts);
    const rebuiltStates = rebuildIsolatedProgressionStates(
      merged,
      bodyweightEmaKg,
      profile.exerciseProgressionStates
    );
    commit('import_history', 'workouts', merged);
    commit('import_history', 'profile', (prev) => ({
      ...prev,
      exerciseProgressionStates: rebuiltStates,
    }));
    if (parsed.addedExercises.length > 0) {
      setExercises((prev) => {
        const ids = new Set(prev.map((e) => e.id));
        const fresh = parsed.addedExercises.filter((e) => !ids.has(e.id));
        return fresh.length > 0 ? [...prev, ...fresh] : prev;
      });
    }
    clearAiGenerationCaches();
    clearKnowledgeGraphCache();
    // Re-personalize an unstarted workout cleanly so newly imported history informs today's targets.
    if (addedCount > 0 && !activeWorkout.exercises.some((ex) => ex.sets.some((s) => s.completed))) {
      if (isPlanProgram(profile.programType) && activeWorkout.programWorkoutNumber) {
        const refreshed = prepareSession(
          generatePlanWorkout(activePlan, activeWorkout.programWorkoutNumber),
          { isProgramPlan: true, history: merged }
        );
        commit('import_history', 'activeWorkout', { ...refreshed, date: activeWorkout.date });
      }
    }
    const maxesPhrase =
      parsed.summary.documentedMaxesCount > 0
        ? ` • Documented maxes across ${parsed.summary.documentedMaxesCount} lift${
            parsed.summary.documentedMaxesCount === 1 ? '' : 's'
          }${
            parsed.summary.testedOneRepMaxCount > 0
              ? ` (${parsed.summary.testedOneRepMaxCount} best 1RMs)`
              : ''
          }.`
        : '.';
    setToast({
      tag: 'Training history imported',
      message:
        addedCount > 0
          ? `Imported ${addedCount} workout${addedCount === 1 ? '' : 's'} (${parsed.summary.totalSetsCount} sets)${maxesPhrase}`
          : 'All workouts and lift maxes from this file were already in your history.',
    });
  };

  // Handlers: Opt-In Client-Side Encrypted Google Drive Backup
  const handleEnableDriveBackup = async (passphrase: string) => {
    const token = await requestGoogleDriveBackupToken();
    cacheDriveSessionCredentials(token, passphrase);
    const rawJson = exportAllUserDataJSON();
    const res = await runEncryptedDriveBackup({
      rawJson,
      passphrase,
      accessToken: token.accessToken,
    });
    commit('set_cloud_backup', 'profile', (prev) => ({
      ...prev,
      cloudBackup: {
        enabled: true,
        provider: 'google_drive',
        lastBackedUpAt: res.backedUpAt,
        lastBackupHash: res.contentHash,
        lastRestoredAt: prev.cloudBackup?.lastRestoredAt,
      },
    }));
    trackMetric('backup.executed', 1, { kind: 'drive_enable', outcome: 'success' });
    setToast({
      title: 'Encrypted backup enabled',
      message: 'Your AES-256-GCM encrypted backup is saved in your private Google Drive app-data folder.',
      tag: 'Encrypted Backup',
    });
  };

  const handleRunDriveBackupNow = async (passphraseInput?: string) => {
    const cached = getCachedDriveSessionCredentials();
    const passphrase = passphraseInput || cached?.passphrase;
    if (!passphrase) {
      throw new Error('Enter your backup passphrase above to encrypt and upload now.');
    }
    const token = cached?.accessToken
      ? { accessToken: cached.accessToken, expiresAt: cached.expiresAt }
      : await requestGoogleDriveBackupToken(undefined, { prompt: '' }).catch(() =>
          requestGoogleDriveBackupToken(undefined, { prompt: 'consent' })
        );
    cacheDriveSessionCredentials(token, passphrase);
    const rawJson = exportAllUserDataJSON();
    const res = await runEncryptedDriveBackup({
      rawJson,
      passphrase,
      accessToken: token.accessToken,
    });
    commit('set_cloud_backup', 'profile', (prev) => ({
      ...prev,
      cloudBackup: {
        enabled: true,
        provider: 'google_drive',
        lastBackedUpAt: res.backedUpAt,
        lastBackupHash: res.contentHash,
        lastRestoredAt: prev.cloudBackup?.lastRestoredAt,
      },
    }));
    trackMetric('backup.executed', 1, { kind: 'drive_sync', outcome: 'success' });
    setToast({
      message: 'Encrypted backup updated in your private Google Drive app-data folder.',
      tag: 'Backup Synced',
    });
  };

  const handleRestoreDriveBackup = async (passphrase: string) => {
    const cached = getCachedDriveSessionCredentials();
    const token = cached?.accessToken
      ? { accessToken: cached.accessToken, expiresAt: cached.expiresAt }
      : await requestGoogleDriveBackupToken(undefined, { prompt: 'consent' });
    cacheDriveSessionCredentials(token, passphrase);
    const downloaded = await restoreEncryptedDriveBackup({
      passphrase,
      accessToken: token.accessToken,
    });
    if (!downloaded) {
      throw new Error('No encrypted Treise backup was found in your Google Drive app-data folder.');
    }
    const restored = importUserDataJSON(downloaded.rawJson);
    const restoredAt = new Date().toISOString();
    const nextProfile: UserProfile = {
      ...restored.profile,
      cloudBackup: {
        enabled: true,
        provider: 'google_drive',
        lastBackedUpAt: downloaded.metadata.modifiedTime || downloaded.envelope.createdAt,
        lastBackupHash: computeBackupContentHash(downloaded.rawJson),
        lastRestoredAt: restoredAt,
      },
    };
    commit('restore_cloud_backup', 'profile', nextProfile);
    commit('restore_cloud_backup', 'biometrics', restored.biometrics);
    commit('restore_cloud_backup', 'workouts', restored.workouts);
    commit('restore_cloud_backup', 'activeWorkout', restored.activeWorkout);
    setExercises(restored.exercises);
    commit('restore_cloud_backup', 'activities', restored.activities || []);
    if (restored.nutrition) nutrition.setData(restored.nutrition);
    trackMetric('backup.executed', 1, { kind: 'drive_restore', outcome: 'success' });
    setToast({
      title: 'Encrypted backup restored',
      message: `Restored ${restored.workouts.length} workouts and your body metrics from Google Drive.`,
      tag: 'Restored',
    });
  };

  const handleDisableDriveBackup = async (deleteRemote: boolean) => {
    const cached = getCachedDriveSessionCredentials();
    if (deleteRemote && cached?.accessToken) {
      await deleteEncryptedBackupFromDrive(cached.accessToken);
    }
    clearDriveSessionCredentials();
    commit('set_cloud_backup', 'profile', (prev) => ({
      ...prev,
      cloudBackup: undefined,
    }));
    setToast({
      message: 'Automatic encrypted Google Drive backup turned off. Local data stays on this device.',
      tag: 'Backup Off',
    });
  };

  // Handler: Permanently Delete All User Data (Google Play User Data Policy Compliance)
  const handleDeleteAllData = () => {
    clearTelemetryData(false);
    const wiped = permanentlyEraseAllUserData();
    commit('delete_all_data', 'profile', wiped.profile);
    commit('delete_all_data', 'biometrics', wiped.biometrics);
    commit('delete_all_data', 'workouts', wiped.workouts);
    commit('delete_all_data', 'activeWorkout', wiped.activeWorkout);
    setExercises(wiped.exercises);
    commit('delete_all_data', 'activities', []);
    nutrition.reset();
    resetCoachSession();
    clearAiGenerationCaches();
    clearKnowledgeGraphCache();
    // Start over like a fresh install, so no unpersonalised template workout is shown.
    setOnboardingInitialStep(1);
    setOnboardingOpen(true);
    setToast({ message: 'All personal workout and biometric data permanently erased from device.',
      tag: 'Data Erased',
    });
  };

  // Handler: Trigger Native PWA Install Prompt
  const handleTriggerInstallPwa = async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    setDeferredInstallPrompt(null);
  };

  // Handler: Shift Workout Date
  const handleShiftWorkout = () => {
    trackMetric('workout.rest_day_logged', 1, {
      program_type: profile.programType,
      goal_phase: profile.goalPhase,
      location: activeWorkout.location || profile.activeLocation || 'gym',
      readiness: readiness.state,
    });
    const today = new Date();
    const tomorrow = new Date(today);
    tomorrow.setDate(today.getDate() + 1);
    const tomorrowStr = localDateString(tomorrow);

    commit('log_rest_day', 'activeWorkout', (prev) => ({
      ...prev,
      date: tomorrowStr,
    }));
    setToast({
      message: `${activeWorkout.name} will be ready tomorrow. Missing a day doesn't set your program back.`,
      tag: 'Rest day',
    });
  };

  // Changing the goal (Settings or the Progress page) re-writes an unstarted workout to match it.
  const handleUpdateGoalPhase = (phase: GoalPhase) => {
              if (phase !== profile.goalPhase) {
                trackMetric('program.goal_changed', 1, {
                  from_goal: profile.goalPhase || 'Lean Bulk',
                  to_goal: phase,
                  program_type: profile.programType,
                });
              }
              commit('switch_goal_phase', 'profile', (p) => ({ ...p, goalPhase: phase }));
              // A session already under way keeps what's been logged.
              if (activeWorkout.exercises.some((ex) => ex.sets.some((s) => s.completed))) return;
              if (isPlanProgram(profile.programType)) {
                // The starter plan's sets and reps follow the goal; fixed plans don't change.
                const plan = resolveActivePlan({ ...profile, goalPhase: phase });
                if (plan.id === 'muscle_building_6wk' || isCustomPlanId(plan.id)) return;
                commit('switch_goal_phase', 'activeWorkout', 
                  prepareSession(generatePlanWorkout(plan, getNextProgramWorkoutNumber(workouts, plan, profile.planCycleStarts, profile.planStartWorkouts)), { isProgramPlan: true })
                );
                return;
              }
              const currentSplit = (activeWorkout.splitDay as SplitDayType) || 'Push';
              const recalibrated = generateSmartWorkoutSession(
                currentSplit,
                workouts,
                exercises,
                readiness.state,
                profile.mesocycleWeek || 1,
                profile.activeLocation || 'gym',
                profile.homeEquipment || ['bench', 'dumbbells', 'trx', 'pullup_bar'],
                phase,
                bodyweightEmaKg,
                profile.scheduledWeekLocations
              );
              commit('switch_goal_phase', 'activeWorkout', prepareSession(recalibrated));
            };

  return (
    <UnitsProvider unit={weightUnit} heightUnit={heightUnit}>
    <div className="wk min-h-screen flex flex-col font-sans relative">
      <div id="page-top-gradient-host" className="pointer-events-none" />
      {/* App Header */}
      <Header
        profile={profile}
        readinessState={readiness.state}
        onOpenWatchSync={() => setWatchModalOpen(true)}
        onOpenAuth={() => setAuthModalOpen(true)}
      />

      {/* Main Mobile Container */}
      <main className="flex-1 max-w-md mx-auto w-full px-4 pt-3 relative">
        <Suspense fallback={<div className="wk-card wk-body" role="status">Loading…</div>}>
        <ErrorBoundary key={activeTab} area={activeTab === 'train' ? 'Workout' : activeTab === 'analytics' ? 'Progress' : activeTab === 'program' ? 'Program' : activeTab === 'nutrition' ? 'Nutrition' : 'Treise'}>
        {activeTab === 'train' && (
          <TrainTab
            onAddCustomExercise={(newEx) => setExercises((prev) => [...prev, newEx])}
            onLaunchWorkoutNumber={handleLaunchWorkoutNumber}
            knowledgeGraph={knowledgeGraph}
            trainingPlan={activePlan}
            activeWorkout={activeWorkout}
            workouts={workouts}
            readiness={readiness}
            latestBiometrics={latestBiometrics}
            biometrics={biometrics}
            bodyweightEmaKg={bodyweightEmaKg}
            profile={profile}
            exerciseCatalog={exercises}
            onUpdateWorkout={(next, by) => commit(by, 'activeWorkout', next)}
            onSetCompleted={handleSetCompleted}
            onFinishWorkout={handleFinishWorkout}
            onCloseFinish={handleCloseFinish}
            resting={Boolean(restTimer)}
            restNextSetId={restTimer?.context?.nextSetId}
            onShiftWorkout={handleShiftWorkout}
            onSwitchLocation={handleSwitchTrainingLocation}
            onOpenProgram={() => {
              setActiveTab('program');
              window.scrollTo({ top: 0 });
            }}
            onUpdateProfile={handleUpdateProfile}
            activities={activities}
            onSwitchSplitDay={
              isPlanProgram(profile.programType)
                ? undefined
                : (split) => handleSwitchSplitDay(split)
            }
            onOpenCoachIntervention={({ prompt, exerciseId }) =>
              openCoachWithIntervention(prompt, {
                tab: 'train',
                ...(exerciseId ? { exerciseId } : {}),
              })
            }
            onOpenCoach={(opts) =>
              openCoach(
                {
                  tab: 'train',
                  ...(opts?.exerciseId ? { exerciseId: opts.exerciseId } : {}),
                },
                opts?.prompt
              )
            }
            onAcceptIntervention={handleAcceptIntervention}
            onDismissIntervention={handleDismissIntervention}
            onUpdatePastWorkout={handleUpdatePastWorkout}
            onDeletePastWorkout={handleDeletePastWorkout}
          />
        )}

        {activeTab === 'analytics' && (
          <AnalyticsTab
            knowledgeGraph={knowledgeGraph}
            workouts={workouts}
            biometrics={biometrics}
            profile={profile}
            bodyweightEmaKg={bodyweightEmaKg}
            latestBiometrics={latestBiometrics}
            exerciseCatalog={exercises}
            weeklyVolume={weeklyVolume}
            activities={activities}
            onUpdateProfile={handleUpdateProfile}
            onUpdateGoalPhase={handleUpdateGoalPhase}
            onContextChange={setProgressContext}
            onSaveMeasurements={handleSaveMeasurements}
            openLogWeightRequest={logWeightRequest}
            onLogWeightRequestHandled={() => setLogWeightRequest(0)}
            openLogWaistRequest={logWaistRequest}
            onLogWaistRequestHandled={() => setLogWaistRequest(0)}
            openDetailRequest={progressDetailRequest}
            onDetailRequestHandled={() => setProgressDetailRequest(null)}
            readinessState={readiness.state}
            onOpenCoachIntervention={({ prompt, detail }) =>
              openCoachWithIntervention(prompt, {
                tab: 'analytics',
                ...progressContext,
                ...(detail ? { detail } : {}),
              })
            }
            onOpenCoach={(opts) =>
              openCoach(
                {
                  tab: 'analytics',
                  ...progressContext,
                  ...(opts?.detail ? { detail: opts.detail } : {}),
                  ...(opts?.goalId ? { goalId: opts.goalId } : {}),
                },
                opts?.prompt
              )
            }
            onAcceptIntervention={handleAcceptIntervention}
            onDismissIntervention={handleDismissIntervention}
          />
        )}

        {activeTab === 'nutrition' && nutrition.visible && (
          <NutritionTab
            data={nutrition.data}
            onChange={nutrition.setData}
            week={foodWeek}
            isTrainingDay={isFoodTrainingDay}
            known={foodBasis}
            stepsPerDay={averageRecentSteps(biometrics, 14, undefined, 1) ?? undefined}
            onDetails={handleSaveMeasurements}
            planText={nutrition.planText}
            onPlanTextUsed={nutrition.clearPlanText}
            photo={foodPhoto ?? undefined}
            onPhotoUsed={() => setFoodPhoto(null)}
          />
        )}

        {activeTab === 'program' && (
          <ProgramTab
            weekInReviewRequest={weekInReviewRequest}
            onWeekInReviewOpened={() => setWeekInReviewRequest(0)}
            knowledgeGraph={knowledgeGraph}
            phaseChangeUndo={
              // Undo restores the workout from before the change, so it's offered only until a set is logged.
              phaseChangeUndo && !activeWorkout.exercises.some((ex) => ex.sets.some((s) => s.completed))
                ? {
                    label: phaseChangeUndo.label,
                    onUndo: () => {
                      handleUndoAssistantAction(phaseChangeUndo);
                      setPhaseChangeUndo(null);
                    },
                  }
                : undefined
            }
            trainingPlan={activePlan}
            profile={profile}
            workouts={workouts}
            biometrics={biometrics}
            readinessState={readiness.state}
            bodyweightKg={bodyweightEmaKg}
            exerciseCatalog={exercises}
            onUpdateProfile={handleUpdateProfile}
            onLaunchWorkoutNumber={handleLaunchWorkoutNumber}
            onUpdateProgram={handleUpdateProgram}
            onImportProgram={handleImportSpreadsheetProgram}
            onImportHistory={handleImportCompetitorHistory}
            onNotify={(t) => setToast(t)}
            onDeleteCustomPlan={handleDeleteCustomPlan}
            onChangeGoal={() => {
              setActiveTab('analytics');
              setProgressDetailRequest({ detail: 'goals', nonce: Date.now() });
              window.scrollTo({ top: 0 });
            }}
            onUpdatePastWorkout={handleUpdatePastWorkout}
            onDeletePastWorkout={handleDeletePastWorkout}
            activities={activities}
            onLogActivity={() => setLogActivityOpen(true)}
            activeProgramWorkoutNumber={activeWorkout.programWorkoutNumber}
            activeWorkoutInProgress={activeWorkout.exercises.some((ex) => ex.sets.some((st) => st.completed))}
            onBackToWorkout={() => {
              setActiveTab('train');
              window.scrollTo({ top: 0 });
            }}
            onOpenCoachIntervention={(prompt) =>
              openCoachWithIntervention(prompt, { tab: 'program' })
            }
            onAcceptIntervention={handleAcceptIntervention}
            onLogWeight={() => {
              setActiveTab('analytics');
              setLogWeightRequest((n) => n + 1);
            }}
            onLogWaist={() => {
              setActiveTab('analytics');
              setLogWaistRequest((n) => n + 1);
            }}
            onDismissIntervention={handleDismissIntervention}
            onPickTrainingDays={() => {
              setActiveTab('analytics');
              setProgressDetailRequest({ detail: 'goals', nonce: Date.now() });
            }}
            onOpenMainGoal={() => {
              setActiveTab('analytics');
              setProgressDetailRequest({ goalId: CHOSEN_GOAL_ID, nonce: Date.now() });
              window.scrollTo({ top: 0 });
            }}
            onRemoveProgramOverride={handleRemoveProgramOverride}
            onClearProgramOverrides={handleClearProgramOverrides}
          />
        )}
        </ErrorBoundary>
        </Suspense>
      </main>

      {logActivityOpen && (
        <Suspense fallback={null}>
          <LogActivityModal onLog={activitySync.logManualActivity} onClose={() => setLogActivityOpen(false)} />
        </Suspense>
      )}
      {activityAppsOpen && (
        <Suspense fallback={null}>
          <ActivityConnectionsModal
            profile={profile}
            hcStatus={activitySync.hcStatus}
            onConnectStrava={startStravaConnect}
            onDisconnectStrava={activitySync.disconnectStrava}
            onSetHealthConnect={(on) => commit('set_health_connect', 'profile', (p) => ({ ...p, healthConnectActivities: on }))}
            onRequestHealthConnectPermission={requestHealthConnectPermission}
            onOpenWatchSync={() => setWatchModalOpen(true)}
            onClose={() => setActivityAppsOpen(false)}
          />
        </Suspense>
      )}

      {/* AI Assistant Conversational Chat Modal */}
      {aiCoachOpen && (
        <Suspense fallback={null}>
        <AICoachChatModal
            knowledgeGraph={knowledgeGraph}
          profile={profile}
          activeWorkout={activeWorkout}
          workouts={workouts}
          biometrics={biometrics}
          exerciseCatalog={exercises}
          bodyweightEmaKg={bodyweightEmaKg}
          readinessState={readiness.state}
          weeklyVolume={weeklyVolume}
          activities={activities}
          foodToday={foodToday}
          foodTarget={foodTarget}
          nutrition={nutrition.visible ? { data: nutrition.data, kind: isFoodTrainingDay(todayStr) ? 'training' : 'rest' } : undefined}
          place={
            coachLaunchRequest?.place ?? {
              tab: activeTab === 'program' || activeTab === 'analytics' || activeTab === 'nutrition' ? activeTab : 'train',
              ...(activeTab === 'analytics' ? progressContext : {}),
            }
          }
          initialPrompt={coachLaunchRequest?.prompt}
          persistedMessages={coachMessages}
          onMessagesChange={setCoachMessages}
          persistedRevertedIds={coachRevertedIds}
          onRevertedIdsChange={setCoachRevertedIds}
          onClose={() => {
            setAiCoachOpen(false);
            setCoachLaunchRequest(null);
          }}
          onFoodPhoto={(photo) => {
            setAiCoachOpen(false);
            setCoachLaunchRequest(null);
            setFoodPhoto(photo);
            setActiveTab('nutrition');
          }}
          onSetCloudConsent={(allowed) => commit('set_coach_cloud', 'profile', (p) => ({ ...p, coachCloudConsent: allowed ? 'granted' : 'declined' }))}
          onApplyAction={handleApplyAssistantAction}
          onUndoAction={handleUndoAssistantAction}
          onNavigateTab={(tab, detail) => {
            setAiCoachOpen(false);
            setCoachLaunchRequest(null);
            setActiveTab(tab);
            if (tab === 'analytics' && (detail?.detail || detail?.goalId)) {
              setProgressDetailRequest({
                detail: detail.detail,
                goalId: detail.goalId,
                nonce: Date.now(),
              });
            }
            window.scrollTo({ top: 0 });
          }}
          onViewAllEquipment={() => {
            setAiCoachOpen(false);
            setCoachLaunchRequest(null);
            setOnboardingInitialStep(ONBOARDING_LOCATION_STEP);
            setOnboardingOpen(true);
          }}
        />
        </Suspense>
      )}

      {/* Onboarding & Equipment Context Setup Modal */}
      {onboardingOpen && (
        <Suspense fallback={null}>
          <OnboardingModal
            profile={profile}
            exerciseCatalog={exercises}
            initialStep={onboardingInitialStep}
            onCompleteOnboarding={handleCompleteOnboarding}
            onNotify={(t) => setToast(t)}
            onClose={() => {
              setOnboardingOpen(false);
              setOnboardingInitialStep(1);
            }}
          />
        </Suspense>
      )}

      {/* The rest's alerts and its "too light?" offer; the countdown itself is in the nav bar */}
      {restTimer && (
        <RestTimerModal
          key={`rest-${restTimer.endsAt}`}
          endsAt={restTimer.endsAt}
          context={restTimer.context}
          expanded={!restMinimised && !aiCoachOpen && activeTab === 'train'}
        />
      )}

      {/* User Profile, Google Sign In & Settings Modal */}
      {authModalOpen && !onboardingOpen && (
        <Suspense fallback={null}>
          <GoogleAuthModal
            currentUser={authUser}
            profile={profile}
            latestBiometrics={latestBiometrics}
            workouts={workouts}
            exerciseCatalog={exercises}
            bodyweightKg={bodyweightEmaKg}
            canInstallPwa={Boolean(deferredInstallPrompt)}
            onTriggerInstallPwa={handleTriggerInstallPwa}
            isOpen={authModalOpen && !onboardingOpen}
            onClose={() => setAuthModalOpen(false)}
            onAuthSuccess={handleAuthSuccess}
            onSignOut={handleSignOut}
            onUpdateProfile={handleUpdateProfile}
            onOpenWatchSync={() => setWatchModalOpen(true)}
            onOpenActivityApps={() => setActivityAppsOpen(true)}
            onExportData={handleExportData}
            onImportData={handleImportData}
            onOpenCompetitorImport={() => {
              setAuthModalOpen(false);
              setCompetitorImportOpen(true);
            }}
            onViewPersonalBests={() => {
              setAuthModalOpen(false);
              setActiveTab('analytics');
              setProgressDetailRequest({ detail: 'bests', nonce: Date.now() });
            }}
            // Google Drive needs Google's sign-in, which doesn't run inside the iOS app.
            onEnableDriveBackup={inIosApp ? undefined : handleEnableDriveBackup}
            onRunDriveBackupNow={inIosApp ? undefined : handleRunDriveBackupNow}
            onRestoreDriveBackup={inIosApp ? undefined : handleRestoreDriveBackup}
            onDisableDriveBackup={inIosApp ? undefined : handleDisableDriveBackup}
            onDeleteAllData={handleDeleteAllData}
          />
        </Suspense>
      )}

      {competitorImportOpen && (
        <Suspense fallback={null}>
          <ImportProgramModal
            exerciseCatalog={exercises}
            bodyweightKg={bodyweightEmaKg}
            initialMode="history"
            onImportHistory={handleImportCompetitorHistory}
            onNotify={(t) => setToast(t)}
            onClose={() => setCompetitorImportOpen(false)}
          />
        </Suspense>
      )}

      {/* Wearable & Recovery Sync Dialog Modal */}
      {watchModalOpen && (
        <Suspense fallback={null}>
          <WatchSyncModal
            profile={profile}
            latestBiometrics={latestBiometrics}
            hcStatus={activitySync.hcStatus}
            onSetHealthConnect={(on) => commit('set_health_connect', 'profile', (p) => ({ ...p, healthConnectActivities: on }))}
            onRequestHealthConnectPermission={requestHealthConnectPermission}
            onSyncCompleted={(log, provider) => {
              handleSyncCompleted(log, provider);
              setWatchModalOpen(false);
            }}
            onUpdateProfile={(up) => commit('update_settings', 'profile', (prev) => ({ ...prev, ...up }))}
            onClose={() => setWatchModalOpen(false)}
            isModal={true}
          />
        </Suspense>
      )}

      {toast && (
        <Toast
          subtitle={toast.title && toast.tag && !toast.title.includes(toast.tag) ? `${toast.tag} · ${toast.title}` : toast.title || toast.tag}
          message={toast.message}
          tone={toast.progress ? 'progress' : 'neutral'}
          onDismiss={() => setToast(null)}
        />
      )}

      {/* Bottom 4-tab navigation with dedicated chat; a running rest takes the tabs' place */}
      <NavigationBar
        activeTab={activeTab}
        onTabChange={(tab) => {
          if (tab === 'chat') {
            setCoachLaunchRequest(null);
            setAiCoachOpen((prev) => {
              if (!prev) {
                trackMetric('coach.opened', 1, { tab: activeTab, has_prefill: 'false' });
              }
              return !prev;
            });
          } else {
            setActiveTab(tab);
            setAiCoachOpen(false);
            setCoachLaunchRequest(null);
            window.scrollTo({ top: 0 });
          }
        }}
        isChatOpen={aiCoachOpen}
        showNutrition={nutrition.visible}
        onOpenAICoach={() => {
          setCoachLaunchRequest(null);
          setAiCoachOpen((prev) => !prev);
        }}
        rest={
          restTimer
            ? {
                endsAt: restTimer.endsAt,
                startedAt: restTimer.startedAt,
                context: restTimer.context,
                minimised: restMinimised,
                onMinimise: () => setRestMinimised(true),
                onExpand: () => setRestMinimised(false),
                onDismiss: () => setRestTimer(null),
                onShowNext: (exerciseId: string) => {
                  const card = document.getElementById(`exercise-${exerciseId}`);
                  if (!card) return;
                  // Below the workout bar that docks at the top once the page is scrolled.
                  const dock = document.querySelector<HTMLElement>('.wk-sticky-dock')?.offsetHeight ?? 0;
                  const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
                  window.scrollTo({ top: card.getBoundingClientRect().top + window.scrollY - dock - 12, behavior: still ? 'auto' : 'smooth' });
                },
              }
            : undefined
        }
      />

      {import.meta.env.VITE_LOCAL_TEST_COPY === 'true' && LocalTestDrawer && (
        <Suspense fallback={null}>
          <LocalTestDrawer
            profile={profile}
            biometrics={biometrics}
            workouts={workouts}
            activeWorkout={activeWorkout}
            activeTab={activeTab}
            activePlan={activePlan}
            nextWorkoutNumber={getNextProgramWorkoutNumber(workouts, activePlan, profile.planCycleStarts, profile.planStartWorkouts)}
            readinessState={readiness.state}
            bodyweightEmaKg={bodyweightEmaKg}
            recoveryReady={evaluateSessionRecovery(activeWorkout, workouts, exercises, Date.now(), readiness.state).isReady}
            streakDays={profile.streakDays || 0}
            onApplyScenario={(state) => {
              setAuthUser(null);
              commit('apply_test_scenario', 'profile', state.profile);
              commit('apply_test_scenario', 'biometrics', state.biometrics);
              commit('apply_test_scenario', 'workouts', state.workouts);
              commit('apply_test_scenario', 'activeWorkout', state.activeWorkout);
              setExercises(state.exercises);
              commit('apply_test_scenario', 'activities', state.activities);
              setOnboardingInitialStep(1);
              setOnboardingOpen(state.onboardingOpen);
              setAiCoachOpen(false);
              resetCoachSession();
    clearAiGenerationCaches();
    clearKnowledgeGraphCache();
              setActiveTab(state.activeTab);
              setToast({
                title: state.meta.title,
                message: state.meta.summary,
                tag: 'Test Scenario',
              });
              window.scrollTo({ top: 0 });
            }}
            onUpdateBiometrics={(next) => commit('log_entry', 'biometrics', next)}
            onUpdateProfile={(up) => commit('update_settings', 'profile', (prev) => ({ ...prev, ...up }))}
            onSwitchLocation={(loc) => handleSwitchTrainingLocation(loc)}
            onUpdateGoalPhase={(goal) => handleUpdateGoalPhase(goal)}
            onMarkAllActiveSetsDone={() => {
              const nowIso = new Date().toISOString();
              commit('mark_all_sets_done', 'activeWorkout', (prev) => ({
                ...prev,
                startedAt: prev.startedAt || new Date(Date.now() - 35 * 60 * 1000).toISOString(),
                exercises: prev.exercises.map((ex) => ({
                  ...ex,
                  sets: ex.sets.map((s) => ({
                    ...s,
                    completed: true,
                    completedAt: nowIso,
                    actualWeightKg: s.actualWeightKg || s.targetWeightKg,
                    actualReps: s.actualReps || s.targetReps,
                    actualRir: s.actualRir ?? s.targetRir ?? 2,
                  })),
                })),
              }));
            }}
            onNavigateTab={(tab) => {
              setActiveTab(tab);
              setAiCoachOpen(false);
              window.scrollTo({ top: 0 });
            }}
            onOpenCoach={() => setAiCoachOpen(true)}
            onOpenOnboarding={() => {
              setOnboardingInitialStep(1);
              setOnboardingOpen(true);
            }}
            onOpenWeightLog={() => {
              setActiveTab('analytics');
              setLogWeightRequest((n) => n + 1);
            }}
            onOpenWatchSync={() => setWatchModalOpen(true)}
            onOpenLogActivity={() => setLogActivityOpen(true)}
          />
        </Suspense>
      )}
    </div>
    </UnitsProvider>
  );
};

export default App;
