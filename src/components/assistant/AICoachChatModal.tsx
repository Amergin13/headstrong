import { CoachPlace, buildCoachOpening, describeCoachPlace } from '../../services/coachContext';
import { formatSentenceCase } from '../../utils/typography';
import type { ActivityLog } from '../../engine/activeDays';
import { foodRiskAcross } from '../../engine/safetySignals';
import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import {
  AssistantChatMessage,
  BiometricLog,
  CoachVisual,
  CoachPendingConfirmation,
  CoachSuggestedAction,
  CoachUndoSnapshot,
  ExerciseDefinition,
  ReadinessState,
  UserProfile,
  WorkoutSession,
} from '../../engine/types';
import type { CoachToolName } from '../../engine/types';
import type { NutritionData } from '../../engine/nutrition';
import type { CoachNutrition } from '../../services/coachTools';
import {
  confirmAssistantPendingAction,
  processAssistantMessage,
} from '../../services/aiAssistantService';
import {
  CoachThreadMemory,
  createEmptyThreadMemory,
  readConfirmationReply,
} from '../../services/coachPersonalization';
import { isUndoRequest } from '../../services/coachIntents';
import { formatStateDiffText } from '../../services/coachTools';
import { getActiveModelTier, getOnDeviceModelStatus } from '../../services/onDeviceModel';
import { trackMetric } from '../../services/telemetry';
import {
  prepareOnDeviceModel,
  resetOnDeviceConversation,
  warmUpOnDeviceModel,
} from '../../services/onDeviceModel';

// Where Chrome doesn't expose Gemini Nano (e.g. Chrome on Android), the coach uses the
// stateless Gemini 2.5 Flash-Lite proxy (/api/coach/generate) with zero download required.
import '../../services/deviceModels';

import { triggerHaptic } from '../../utils/haptics';
import { SETTLE_EASING, SETTLE_MS, prefersReducedMotion } from '../../utils/motion';
import {
  Maximize2,
  Minimize2,
  X,
  Send,
  CheckCircle2,
  Dumbbell,
  ChevronRight,
  ChevronDown,
  FlaskConical,
  RotateCcw,
  AlertTriangle,
  Sparkles,
  RefreshCw,
  Camera,
} from 'lucide-react';
import { HeaderActionButton, PhotoInputButton } from '../common/Header';
import { shrinkFoodPhoto } from '../../services/foodPhoto';
import { MuscleProgressCard } from '../analytics/MuscleProgressCard';
import { ProgressChartCard } from '../analytics/ProgressChartCard';
import { StrengthLevelsCard } from '../analytics/StrengthLevelsCard';
import { hasMeasuredBodyweight } from '../../engine/ema';
import { knowledgeGraphFor, AthleteKnowledgeGraph } from '../../engine/knowledgeGraph';
import { standardsAge } from '../../engine/strengthStandards';
import { buildMovementStandards } from '../../services/movementStandards';
import { buildMuscleProgress } from '../../services/muscleProgress';
import { buildCompositionCharts, buildExerciseProgressChart, ProgressFormatters } from '../../services/progressSeries';
import { planWeekHistory } from '../../services/storage';
import { bodyFormatters } from '../../utils/units';
import { useUnits } from '../../utils/unitsContext';

interface AICoachChatModalProps {
  profile: UserProfile;
  activeWorkout: WorkoutSession;
  workouts: WorkoutSession[];
  biometrics: BiometricLog[];
  exerciseCatalog: ExerciseDefinition[];
  bodyweightEmaKg: number;
  readinessState: ReadinessState;
  weeklyVolume?: Record<string, number>;
  /** Logged active days, so the coach's plan position and streak match the app. */
  /** The athlete's knowledge graph, built once in App.tsx; the component builds its own only when rendered alone (embed, design system). */
  knowledgeGraph?: AthleteKnowledgeGraph;
  activities?: ActivityLog[];
  /** Today's food in words, only where Nutrition shows. */
  foodToday?: string;
  /** The daily calorie target in words, only where Nutrition shows. */
  foodTarget?: string;
  /** Food data the coach may log to, only where Nutrition shows. */
  nutrition?: CoachNutrition;
  /** A food photo from the camera button (Nutrition only): Nutrition opens it as a best guess to check. */
  onFoodPhoto?: (photo: string) => void;
  /** Where the coach was opened, so its first line and suggestions fit what is on screen. */
  place: CoachPlace;
  onClose: () => void;
  onApplyAction: (
    updatedProfile?: Partial<UserProfile>,
    updatedWorkout?: WorkoutSession,
    updatedBiometrics?: BiometricLog[],
    updatedActivities?: ActivityLog[],
    /** The coach tool (ACTIONS) that made the change. */
    by?: CoachToolName,
    updatedNutrition?: NutritionData
  ) => void;
  onUndoAction?: (snapshot: CoachUndoSnapshot) => void;
  /** The athlete's answer to "may questions go to Google's Gemini?" (App Store 5.1.2(i)); asked once. */
  onSetCloudConsent?: (allowed: boolean) => void;
  onNavigateTab?: (
    tab: 'train' | 'program' | 'analytics' | 'nutrition',
    detail?: AssistantChatMessage['navigateDetail']
  ) => void;
  onViewAllEquipment?: () => void;
  /** Optional lifted session messages so closing or deep-linking preserves thread & Undo. */
  persistedMessages?: AssistantChatMessage[];
  onMessagesChange?: React.Dispatch<React.SetStateAction<AssistantChatMessage[]>>;
  persistedRevertedIds?: Record<string, boolean>;
  onRevertedIdsChange?: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  /** Render inline inside a showcase container instead of a fixed viewport overlay. */
  embedded?: boolean;
  /** Explicit height when `embedded` is true. */
  embeddedHeight?: number | string;
  /** Pre-populated messages for static / Design System previews. */
  initialMessages?: AssistantChatMessage[];
  /** Show the typing/processing status indicator immediately. */
  initialPendingStatus?: string | null;
  /** Show the floating "New message" scroll pill immediately. */
  initialShowNewMsgPill?: boolean;
  /** Seeded composer value for previewing active typing state. */
  initialInputValue?: string;
  /** Optional contextual prompt to submit once automatically on launch (HITL intervention flow). */
  initialPrompt?: string;
}

/**
 * The cards and charts a coach answer points at, drawn from live data by the same components and
 * builders the Progress screens use (never a copy of their numbers).
 */
const CoachVisualCards: React.FC<{
  visuals: CoachVisual[];
  profile: UserProfile;
  workouts: WorkoutSession[];
  biometrics: BiometricLog[];
  exerciseCatalog: ExerciseDefinition[];
  bodyweightEmaKg: number;
  weeklyVolume?: Record<string, number>;
  activities?: ActivityLog[];
  knowledgeGraph?: AthleteKnowledgeGraph;
}> = ({ visuals, profile, workouts, biometrics, exerciseCatalog, bodyweightEmaKg, weeklyVolume = {}, activities = [], knowledgeGraph }) => {
  const units = useUnits();
  const bodyweightKg = hasMeasuredBodyweight(biometrics) ? bodyweightEmaKg : 0;
  const fmt: ProgressFormatters = useMemo(() => bodyFormatters(units.unit), [units]);
  const needs = (kind: CoachVisual['kind']) => visuals.some((v) => v.kind === kind);
  const bodyCharts = useMemo(
    () => (needs('body_chart') ? buildCompositionCharts({ biometrics, profile, fmt }) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [visuals, biometrics, profile, fmt]
  );
  const standards = useMemo(
    () =>
      needs('strength_standard') && bodyweightKg > 0
        ? buildMovementStandards({ workouts, biometrics, bodyweightKg, gender: profile.gender, age: standardsAge(profile) })
        : undefined,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [visuals, workouts, biometrics, bodyweightKg, profile]
  );
  const muscles = useMemo(
    () =>
      needs('muscle')
        ? buildMuscleProgress({
            workouts,
            exerciseCatalog,
            biometrics,
            knowledgeGraph: knowledgeGraphFor(knowledgeGraph, workouts, biometrics, exerciseCatalog, profile, weeklyVolume, activities),
            bodyweightKg,
            formatLength: fmt.length,
            planWeeks: planWeekHistory(profile, workouts, exerciseCatalog, activities),
          })
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [visuals, workouts, exerciseCatalog, biometrics, profile, weeklyVolume, activities, knowledgeGraph, bodyweightKg, fmt]
  );

  const cards = visuals.map((v, i) => {
    const key = `${v.kind}-${i}`;
    if (v.kind === 'body_chart') {
      const chart = bodyCharts.find((c) => c.id === v.chartId);
      return chart && chart.points.length > 0 ? <ProgressChartCard key={key} chart={chart} hideTimelineToggle /> : null;
    }
    if (v.kind === 'strength_standard') {
      if (!standards) return null;
      const shown = v.pillar ? standards.levels.find((l) => l.pillar === v.pillar) : undefined;
      if (v.pillar && !(shown?.logged && shown.source !== 'none')) return null;
      return <StrengthLevelsCard key={key} report={standards} pillars={v.pillar ? [v.pillar] : undefined} athleteSex={profile.gender} />;
    }
    if (v.kind === 'exercise_trend') {
      const def =
        exerciseCatalog.find((d) => d.id === v.exerciseId) ??
        workouts.flatMap((w) => w.exercises).find((e) => e.exerciseId === v.exerciseId);
      if (!def) return null;
      const chart = buildExerciseProgressChart({
        exercise: { id: v.exerciseId, name: def.name, equipment: def.equipment, isRdl: def.isRdl, isWeightedCalisthenic: def.isWeightedCalisthenic },
        workouts,
        bodyweightKg,
        biometrics,
        exerciseCatalog,
        fmt,
      });
      return chart.points.length > 0 ? <ProgressChartCard key={key} chart={chart} hideTimelineToggle /> : null;
    }
    const progress = muscles.find((m) => m.key === v.muscleKey);
    return progress ? (
      <MuscleProgressCard key={key} progress={progress} formatLength={fmt.length} formatWeight={(kg) => units.formatPrecise(kg)} />
    ) : null;
  });
  if (!cards.some(Boolean)) return null;
  return (
    <div data-coach-visuals="true" className="w-full flex flex-col gap-3 mt-3">
      {cards}
    </div>
  );
};

const WORD_REVEAL_INTERVAL_MS = 24;
/** Matches `.wk-chat-word`: the last words finish fading in before the reply's buttons unfold. */
const WORD_FADE_MS = 360;
/** The thread glides after new content on a spring that never overshoots (higher is quicker), and
 * keeps watching this long for content still unfolding. */
const FOLLOW_SPRING = 11;
const FOLLOW_WATCH_MS = 900;
const COMPOSER_MAX_HEIGHT_PX = 96;

function liveClockTime(): string {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/** Renders **bold** segments as <strong> (React text nodes only, never raw HTML). */
function renderBold(text: string): React.ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith('**') && part.endsWith('**') ? (
      <strong key={i} className="wk-subhead">
        {part.slice(2, -2)}
      </strong>
    ) : (
      <React.Fragment key={i}>{part}</React.Fragment>
    )
  );
}

/** A reply as far as it is written, each word fading in once as it arrives. Words in the first
 * `alreadyShown` characters were on screen while it streamed, so they stay as they are. */
function renderArriving(text: string, alreadyShown = 0): React.ReactNode[] {
  const words: React.ReactNode[] = [];
  let at = 0;
  text.split('**').forEach((segment, i) => {
    if (i > 0) at += 2;
    for (const word of segment.match(/\s*\S+\s*|\s+/g) ?? []) {
      const strong = i % 2 === 1;
      const Word = strong ? 'strong' : 'span';
      const className = [at < alreadyShown ? '' : 'wk-chat-word', strong ? 'wk-subhead' : ''].join(' ').trim();
      words.push(
        <Word key={words.length} className={className || undefined}>
          {word}
        </Word>
      );
      at += word.length;
    }
  });
  return words;
}

/** Infers a compact native status pill while waiting on a tool action or Knowledge Graph lookup. */
function inferPendingStatus(message: string): string {
  const lower = message.toLowerCase();
  if (
    /\b(reset|restart|re-start|start\s+over)\b/.test(lower) &&
    /\b(program|plan|cycle|day\s*(?:\d+|one)|workout\s*\d+|week\s*\d+|beginning|scratch|over)\b/.test(lower)
  ) {
    return 'Resetting program…';
  }
  if (/\b(switch|change)\b.*\b(program|phase\s*1|muscle|starter|day|upper|lower|full\s*body)\b/.test(lower)) {
    return 'Switching program…';
  }
  if (
    /\b(rebalance|imbalance|asymmetry|symmetr|pull.*push|push.*pull|all sessions|whole program|every session|program-wide|permanently)\b/.test(
      lower
    )
  ) {
    return 'Reviewing program…';
  }
  if (/\b(log|record|save)\b.*\b(set|reps|kg|lb|weight|waist|bicep|thigh|calf|neck|chest|hip|body\s*fat|steps|min)\b/.test(lower)) {
    return 'Logging entry…';
  }
  if (/\b(forget|remember|memory|memories)\b/.test(lower)) {
    return 'Updating memory…';
  }
  if (/\b(units?|kg|lb|age|gender|hide|show)\b/.test(lower) && /\b(switch|change|set|use|hide|show)\b/.test(lower)) {
    return 'Updating settings…';
  }
  if (/\b(goal|target)\b/.test(lower) && /\b(set|change|update|make|add|remove)\b/.test(lower)) {
    return 'Updating goals…';
  }
  if (/\b(rest\s*day|can['’]?t\s*train|skip\s*today|shift|train\s+anyway|unlock)\b/.test(lower)) {
    return 'Updating schedule…';
  }
  if (/\b(bought|got|sold|remove|equipment|travel|away|home|gym|bodyweight|move|reorder|note|swap|replace)\b/.test(lower)) {
    return 'Updating workout…';
  }
  if (/\b(recovery|whoop|hrv|strain|sleep|joint|shoulder|knee|back|elbow|strength|level|steps|composition|tonnage)\b/.test(lower)) {
    return 'Reviewing your data…';
  }
  return 'Checking your program…';
}

export const AICoachChatModal: React.FC<AICoachChatModalProps> = ({
  profile,
  activeWorkout,
  workouts,
  biometrics,
  exerciseCatalog,
  bodyweightEmaKg,
  readinessState,
  weeklyVolume,
  activities,
  foodToday,
  foodTarget,
  nutrition,
  onFoodPhoto,
  knowledgeGraph,
  place,
  onClose,
  onApplyAction,
  onSetCloudConsent,
  onUndoAction,
  onNavigateTab,
  onViewAllEquipment,
  persistedMessages,
  onMessagesChange,
  persistedRevertedIds,
  onRevertedIdsChange,
  embedded = false,
  embeddedHeight,
  initialMessages,
  initialPendingStatus = null,
  initialShowNewMsgPill = false,
  initialInputValue = '',
  initialPrompt,
}) => {
  // A reason not to give food figures, saved or said in this chat: it changes the opening and the undo suggestion too.
  const withholdFoodFigures = useMemo(
    () => Boolean(foodRiskAcross([...(profile.athleteMemories ?? []).map((m) => m.value), ...(persistedMessages ?? []).filter((m) => m.sender === 'user').map((m) => m.text)])),
    [profile.athleteMemories, persistedMessages]
  );
  // The line and suggestions for the screen the coach was opened on, memoized so typing never recomputes KG/history.
  const opening = useMemo(
    () =>
      buildCoachOpening({
        place,
        profile,
        activeWorkout,
        workouts,
        activities,
        biometrics,
        exerciseCatalog,
        readinessState,
        bodyweightEmaKg,
        knowledgeGraph,
        foodToday,
        withholdFoodFigures,
      }),
    [place, profile, activeWorkout, workouts, activities, biometrics, exerciseCatalog, readinessState, bodyweightEmaKg, knowledgeGraph, foodToday, withholdFoodFigures]
  );

  const placeMeta = useMemo(
    () => describeCoachPlace(place, activeWorkout, exerciseCatalog),
    [place, activeWorkout, exerciseCatalog]
  );

  const [inputMessage, setInputMessage] = useState(initialInputValue);
  const [isProcessing, setIsProcessing] = useState(Boolean(initialPendingStatus));
  const [pendingStatus, setPendingStatus] = useState<string>(initialPendingStatus || 'Thinking…');
  const [localRevertedIds, setLocalRevertedIds] = useState<Record<string, boolean>>({});
  const [failedPromptsByMsgId, setFailedPromptsByMsgId] = useState<Record<string, string>>({});
  const [localMessages, setLocalMessages] = useState<AssistantChatMessage[]>(
    () =>
      initialMessages ?? [
        {
          id: 'msg-welcome',
          sender: 'assistant',
          text: opening.line,
          timestamp: liveClockTime(),
        },
      ]
  );

  const isControlledMessages = Boolean(!embedded && !initialMessages && persistedMessages && onMessagesChange);
  const messages = isControlledMessages
    ? persistedMessages!.length > 0
      ? persistedMessages!
      : [
          {
            id: 'msg-welcome',
            sender: 'assistant' as const,
            text: opening.line,
            timestamp: liveClockTime(),
          },
        ]
    : localMessages;
  const setMessages: React.Dispatch<React.SetStateAction<AssistantChatMessage[]>> = isControlledMessages
    ? onMessagesChange!
    : setLocalMessages;

  const revertedMessageIds =
    !embedded && persistedRevertedIds && onRevertedIdsChange ? persistedRevertedIds : localRevertedIds;
  const setRevertedMessageIds =
    !embedded && persistedRevertedIds && onRevertedIdsChange ? onRevertedIdsChange : setLocalRevertedIds;

  const [streamingText, setStreamingText] = useState<string | null>(null);
  const [revealing, setRevealing] = useState<{
    messageId: string;
    fullText: string;
    visibleText: string;
  } | null>(null);
  const [showNewMsgPill, setShowNewMsgPill] = useState(Boolean(initialShowNewMsgPill));

  /** A fly-up sheet for quick questions; expanded, it is a full-screen conversation. */
  const [expanded, setExpanded] = useState(false);
  const [closing, setClosing] = useState(false);
  const [viewportMetrics, setViewportMetrics] = useState<{
    height: number | null;
    keyboardOpen: boolean;
    /** iPhone slides the page up for the keyboard; the sheet follows, or it leaves the screen. */
    top: number;
  }>({ height: null, keyboardOpen: false, top: 0 });

  const threadRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const closeTimerRef = useRef<number | null>(null);
  const revealRafRef = useRef<number | null>(null);
  const autoScrollLockedRef = useRef(true);
  const touchStartYRef = useRef<number | null>(null);
  const latestStreamingRef = useRef<string | null>(null);
  const isMountedRef = useRef(true);
  const initialPromptHandledRef = useRef<string | undefined>(undefined);
  const followFrameRef = useRef<number | null>(null);
  const followUntilRef = useRef(0);
  const lastScrollTopRef = useRef(0);
  const hasOpenedRef = useRef(false);
  /** Messages already there when the sheet opened stay still; only new ones move in. */
  const openedWithIdsRef = useRef<Set<string>>();
  openedWithIdsRef.current ??= new Set(messages.map((m) => m.id));
  /** A reply that was already streaming on screen carries on where it is. */
  const streamedReplyRef = useRef<{ id: string; length: number }>();
  /** Suggestion rows that have been shown, so each can fold away when it is no longer the latest. */
  const shownHooksRef = useRef(new Map<string, CoachSuggestedAction[]>());
  const shownOpeningHooksRef = useRef(false);
  /** Thread-local ephemeral memory (style overrides, temporary constraints, name-use cap). Wiped on New Chat. */
  const threadMemoryRef = useRef<CoachThreadMemory>(createEmptyThreadMemory());

  const stopReveal = useCallback(() => {
    if (revealRafRef.current !== null) {
      cancelAnimationFrame(revealRafRef.current);
      revealRafRef.current = null;
    }
    setRevealing(null);
  }, []);

  /** Glides the thread after its newest content, including content still unfolding, until the
   * athlete scrolls up. A conversation that has just opened is placed at the bottom at once. */
  const scrollThreadToBottom = useCallback(() => {
    followUntilRef.current = performance.now() + FOLLOW_WATCH_MS;
    if (followFrameRef.current !== null) return;
    let position: number | undefined;
    let velocity = 0;
    let last: number | undefined;
    const step = (now: number) => {
      followFrameRef.current = null;
      const el = threadRef.current;
      if (!el || !autoScrollLockedRef.current) return;
      let arrived = true;
      if (!hasOpenedRef.current || prefersReducedMotion()) {
        hasOpenedRef.current = true;
        el.scrollTop = el.scrollHeight;
      } else {
        const target = el.scrollHeight - el.clientHeight;
        position ??= el.scrollTop;
        const elapsed = Math.min(64, now - (last ?? now - 16));
        last = now;
        // Small steps keep the spring smooth when frames are slow; it eases off as well as in.
        for (let left = elapsed / 1000; left > 0; left -= 0.008) {
          const h = Math.min(left, 0.008);
          velocity += (FOLLOW_SPRING * FOLLOW_SPRING * (target - position) - 2 * FOLLOW_SPRING * velocity) * h;
          position += velocity * h;
        }
        arrived = Math.abs(target - position) < 0.5 && Math.abs(velocity) < 8;
        if (arrived) {
          position = target;
          velocity = 0;
        }
        el.scrollTop = position;
      }
      if (!arrived || now < followUntilRef.current) followFrameRef.current = requestAnimationFrame(step);
    };
    followFrameRef.current = requestAnimationFrame(step);
  }, []);

  /** Call before the opening sheet changes size. It is only as tall as its content, which CSS
   * can't ease from or to; once a conversation has started, the sheet's CSS transition does it. */
  const easeSheetFromHere = () => {
    const sheet = sheetRef.current;
    if (!sheet || embedded || prefersReducedMotion()) return;
    const from = sheet.getBoundingClientRect().height;
    requestAnimationFrame(() => {
      const to = sheet.getBoundingClientRect().height;
      if (Math.abs(to - from) < 1) return;
      sheet.animate?.([{ height: `${from}px` }, { height: `${to}px` }], {
        duration: SETTLE_MS,
        easing: SETTLE_EASING,
      });
    });
  };

  const requestClose = useCallback(() => {
    if (closing) return;
    inputRef.current?.blur();
    stopReveal();
    if (embedded || prefersReducedMotion()) {
      onClose();
      return;
    }
    setClosing(true);
    closeTimerRef.current = window.setTimeout(onClose, 240);
  }, [closing, embedded, onClose, stopReveal]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
      if (revealRafRef.current !== null) cancelAnimationFrame(revealRafRef.current);
      if (followFrameRef.current !== null) cancelAnimationFrame(followFrameRef.current);
      followFrameRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (embedded) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') requestClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [embedded, requestClose]);

  // Track visualViewport height so opening Android/iOS soft keyboards resizes cleanly inside 100dvh.
  useEffect(() => {
    if (embedded || typeof window === 'undefined' || !window.visualViewport) return;
    const vv = window.visualViewport;
    const baselineHeight = Math.max(window.innerHeight, vv.height);
    let wasKeyboardOpen = false;

    const syncViewport = () => {
      const currentHeight = Math.round(vv.height);
      const keyboardOpen = baselineHeight - currentHeight > 120;
      const top = Math.max(0, Math.round(vv.offsetTop));
      setViewportMetrics((prev) =>
        prev.height === currentHeight && prev.keyboardOpen === keyboardOpen && prev.top === top
          ? prev
          : { height: currentHeight, keyboardOpen, top }
      );
      if (keyboardOpen && !wasKeyboardOpen && autoScrollLockedRef.current) {
        scrollThreadToBottom();
      }
      wasKeyboardOpen = keyboardOpen;
    };

    syncViewport();
    vv.addEventListener('resize', syncViewport);
    vv.addEventListener('scroll', syncViewport);
    return () => {
      vv.removeEventListener('resize', syncViewport);
      vv.removeEventListener('scroll', syncViewport);
    };
  }, [embedded, scrollThreadToBottom]);

  // Warm up on-device model when opened; keep welcome headline synced to current screen before conversation starts.
  useEffect(() => {
    if (embedded) return;
    warmUpOnDeviceModel().catch(() => undefined);
    // Only reset on-device conversation when unmounted WITHOUT lifted persistence.
    return () => {
      if (!isControlledMessages) {
        resetOnDeviceConversation();
      }
    };
  }, [embedded, isControlledMessages]);

  useEffect(() => {
    if (embedded || initialMessages) return;
    setMessages((prev) => {
      if (prev.length === 0) {
        return [{ id: 'msg-welcome', sender: 'assistant', text: opening.line, timestamp: liveClockTime() }];
      }
      if (prev.length === 1 && prev[0].id === 'msg-welcome' && prev[0].text !== opening.line) {
        return [{ ...prev[0], text: opening.line, timestamp: liveClockTime() }];
      }
      return prev;
    });
  }, [embedded, initialMessages, opening.line, setMessages]);

  // Asked once, only where no model runs on the device: may open questions go to Google's Gemini?
  const [modelOnDevice, setModelOnDevice] = useState<boolean | null>(null);
  useEffect(() => {
    if (!onSetCloudConsent || profile.coachCloudConsent) return;
    let live = true;
    getOnDeviceModelStatus()
      .then((status) => live && setModelOnDevice(status === 'available'))
      .catch(() => live && setModelOnDevice(false));
    return () => {
      live = false;
    };
  }, [onSetCloudConsent, profile.coachCloudConsent]);
  const askCloudConsent = Boolean(onSetCloudConsent) && !profile.coachCloudConsent && modelOnDevice === false;

  // Auto-grow multiline composer up to 4 lines cleanly.
  const resizeComposer = useCallback(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(el.scrollHeight, COMPOSER_MAX_HEIGHT_PX);
    el.style.height = `${Math.max(44, nextHeight)}px`;
  }, []);

  useEffect(() => {
    resizeComposer();
  }, [inputMessage, resizeComposer]);

  // Maintain auto-scroll inside thread when locked; offer "New message" pill if user scrolled up mid-stream.
  const prevLenRef = useRef(messages.length);
  useEffect(() => {
    const grew = messages.length > prevLenRef.current;
    prevLenRef.current = messages.length;
    // A static preview holds its place; one playing a request follows the reply as it is written.
    if (embedded && !grew && !initialPrompt) return;
    if (autoScrollLockedRef.current) {
      scrollThreadToBottom();
      setShowNewMsgPill(false);
    } else if (isProcessing || revealing !== null) {
      setShowNewMsgPill(true);
    }
  }, [embedded, initialPrompt, messages.length, streamingText, revealing?.visibleText, isProcessing, revealing, scrollThreadToBottom]);

  // Only text that reached the screen counts as already shown: a reply that arrives all at once
  // is still written out.
  useEffect(() => {
    latestStreamingRef.current = streamingText;
  }, [streamingText]);

  // Progressive 60fps word-by-word reveal for arriving assistant replies.
  const startProgressiveReveal = useCallback(
    (messageId: string, fullText: string, alreadyShownPrefix: string) => {
      if (revealRafRef.current !== null) {
        cancelAnimationFrame(revealRafRef.current);
        revealRafRef.current = null;
      }

      if (prefersReducedMotion() || !fullText) {
        setRevealing(null);
        return;
      }

      const tokens = fullText.match(/\S+\s*/g) ?? [fullText];
      if (tokens.length <= 2) {
        setRevealing(null);
        return;
      }

      let index = 0;
      if (alreadyShownPrefix && fullText.startsWith(alreadyShownPrefix)) {
        let len = 0;
        while (index < tokens.length && len + tokens[index].length <= alreadyShownPrefix.length) {
          len += tokens[index].length;
          index += 1;
        }
      }

      if (index === 0) {
        index = 1;
      }

      if (index >= tokens.length) {
        setRevealing(null);
        return;
      }

      const initialVisible = tokens.slice(0, index).join('');
      setRevealing({ messageId, fullText, visibleText: initialVisible });

      let lastTick = performance.now();
      let writtenAt: number | undefined;
      const step = (now: number) => {
        if (!isMountedRef.current) return;
        if (writtenAt !== undefined) {
          if (now - writtenAt < WORD_FADE_MS) {
            revealRafRef.current = requestAnimationFrame(step);
            return;
          }
          revealRafRef.current = null;
          setRevealing(null);
          return;
        }
        const elapsed = now - lastTick;
        if (elapsed + 1 >= WORD_REVEAL_INTERVAL_MS) {
          const wordsToAdvance = Math.max(1, Math.min(4, Math.floor((elapsed + 1) / WORD_REVEAL_INTERVAL_MS)));
          index = Math.min(tokens.length, index + wordsToAdvance);
          lastTick = now - (elapsed % WORD_REVEAL_INTERVAL_MS);

          if (index >= tokens.length) writtenAt = now;
          setRevealing({
            messageId,
            fullText,
            visibleText: tokens.slice(0, index).join(''),
          });
        }
        revealRafRef.current = requestAnimationFrame(step);
      };

      revealRafRef.current = requestAnimationFrame(step);
    },
    []
  );

  const handleThreadScroll = () => {
    const el = threadRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const atBottom = distanceFromBottom <= 28;
    // While the thread glides it trails new content, so only a move upwards counts as letting go.
    const movedUp = el.scrollTop < lastScrollTopRef.current - 1;
    lastScrollTopRef.current = el.scrollTop;
    if (atBottom) {
      autoScrollLockedRef.current = true;
      setShowNewMsgPill(false);
    } else if (movedUp) {
      autoScrollLockedRef.current = false;
      if (isProcessing || revealing !== null) setShowNewMsgPill(true);
    }
  };

  const releaseAutoScrollOnUserGesture = () => {
    const el = threadRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distanceFromBottom > 12 && followFrameRef.current === null) {
      autoScrollLockedRef.current = false;
    }
  };

  const activePendingMessage = useMemo(() => {
    const last = messages[messages.length - 1];
    if (last && last.sender === 'assistant' && last.pendingConfirmation?.status === 'pending') {
      return last;
    }
    return null;
  }, [messages]);

  const handleSendMessage = async (textToSend?: string) => {
    const text = (textToSend || inputMessage).trim();
    if (!text || isProcessing) return;

    // Natural-language confirmation / cancellation when a HITL confirmation card is active.
    if (activePendingMessage?.pendingConfirmation) {
      // Read by meaning ("yes please", "no thanks, keep it"); anything unclear is a new message.
      const reply = readConfirmationReply(text);
      if (reply === 'yes') {
        setInputMessage('');
        await handleConfirmPendingAction(activePendingMessage.id, activePendingMessage.pendingConfirmation);
        return;
      }
      if (reply === 'no') {
        setInputMessage('');
        handleCancelPendingAction(activePendingMessage.id, activePendingMessage.pendingConfirmation.tool_name);
        return;
      }
    }

    // "Undo that" does what the Undo button under the last change does.
    if (isUndoRequest(text) && onUndoAction) {
      const target = messages.find((m) => m.id === latestUndoableMessageId);
      setInputMessage('');
      setMessages((prev) => [...prev, { id: `user-${Date.now()}`, sender: 'user', text, timestamp: liveClockTime() }]);
      if (target?.undoSnapshot) handleUndoMutation(target.id, target.undoSnapshot);
      else
        setMessages((prev) => [
          ...prev,
          { id: `undo-none-${Date.now()}`, sender: 'assistant', text: "There's no change from this chat left to undo.", timestamp: liveClockTime() },
        ]);
      return;
    }

    stopReveal();
    triggerHaptic('light');
    if (messages.length <= 1) easeSheetFromHere();

    const userMsg: AssistantChatMessage = {
      id: `user-${Date.now()}`,
      sender: 'user',
      text,
      timestamp: liveClockTime(),
    };

    autoScrollLockedRef.current = true;
    setShowNewMsgPill(false);
    setPendingStatus(inferPendingStatus(text));
    setMessages((prev) => [...prev, userMsg]);
    setInputMessage('');
    setIsProcessing(true);
    latestStreamingRef.current = null;
    setStreamingText(null);
    scrollThreadToBottom();

    // On Pixel phones, quietly get the on-device model ready for future answers.
    prepareOnDeviceModel().catch(() => undefined);

    let failsafeTimer: number | null = null;
    try {
      const result = await Promise.race([
        processAssistantMessage({
          userMessage: text,
          knowledgeGraph,
          profile,
          activeWorkout,
          workouts,
          biometrics,
          exerciseCatalog,
          bodyweightEmaKg,
          readinessState,
          weeklyVolume,
          activities,
          foodToday,
          foodTarget,
          nutrition,
          place,
          routeName: place.tab,
          threadMemory: {
            ...threadMemoryRef.current,
            // Read from the messages too: closing the coach clears the thread memory but keeps the chat.
            foodRisk: threadMemoryRef.current.foodRisk ?? foodRiskAcross(messages.filter((m) => m.sender === 'user').map((m) => m.text)),
            pendingActionSummary: activePendingMessage?.pendingConfirmation?.summary || undefined,
          },
          onPartial: (textSoFar) => {
            if (!isMountedRef.current) return;
            setStreamingText(textSoFar || null);
          },
        }),
        new Promise<never>((_, reject) => {
          failsafeTimer = window.setTimeout(() => reject(new Error('Coach response timed out')), 26_000);
        }),
      ]);

      if (!isMountedRef.current) return;
      if (result.updatedThreadMemory) {
        threadMemoryRef.current = result.updatedThreadMemory;
      }
      const streamedPrefix: string = latestStreamingRef.current ?? '';
      latestStreamingRef.current = null;
      if (streamedPrefix) streamedReplyRef.current = { id: result.message.id, length: streamedPrefix.length };
      setStreamingText(null);
      setIsProcessing(false);
      setMessages((prev) => [...prev, result.message]);
      // In the same render as the message, so it is never seen whole before it is written.
      startProgressiveReveal(result.message.id, result.message.text, streamedPrefix);

      if (!embedded) {
        const tier = await getActiveModelTier();
        const transport =
          tier === 'local'
            ? 'on_device'
            : tier === 'cloud'
            ? 'cloud_flash_lite'
            : 'deterministic';
        const toolName = result.actionTaken?.type || result.message.pendingConfirmation?.tool_name;
        trackMetric('coach.message_processed', 1, {
          transport,
          answer_source: result.message.answerSource ?? 'fixed',
          has_action: String(Boolean(result.actionTaken)),
          ...(toolName ? { tool_name: toolName } : {}),
        });
        for (const reason of result.message.rejectedReasons ?? []) {
          trackMetric('coach.answer_rejected', 1, { transport, reason });
        }
      }

      if (
        result.updatedProfile ||
        result.updatedWorkout ||
        result.updatedBiometrics ||
        result.updatedActivities ||
        result.updatedNutrition
      ) {
        triggerHaptic('success');
        if (!embedded) {
          trackMetric('coach.action_applied', 1, {
            tool_name: result.actionTaken?.type || 'mutation',
          });
        }
        onApplyAction(
          result.updatedProfile,
          result.updatedWorkout,
          result.updatedBiometrics,
          result.updatedActivities,
          result.actionTaken?.toolName,
          result.updatedNutrition
        );
      }
    } catch (err) {
      console.error('Failed to process message with AI Coach:', err);
      if (!isMountedRef.current) return;
      latestStreamingRef.current = null;
      setStreamingText(null);
      setIsProcessing(false);
      const errId = `err-${Date.now()}`;
      setFailedPromptsByMsgId((prev) => ({ ...prev, [errId]: text }));
      const errorMsg: AssistantChatMessage = {
        id: errId,
        sender: 'assistant',
        text: "I ran into an error answering that and couldn't finish the reply. Tap Retry, rephrase it, or pick a quick check below.",
        timestamp: liveClockTime(),
        mutationStatus: 'error',
        suggestedActions: [
          { label: 'Today workout brief', prompt: 'What am I lifting today?' },
          { label: 'How am I doing?', prompt: 'How am I doing?' },
        ],
      };
      setMessages((prev) => [...prev, errorMsg]);
    } finally {
      if (failsafeTimer !== null) window.clearTimeout(failsafeTimer);
    }
  };

  const handleConfirmPendingAction = async (
    messageId: string,
    pending: CoachPendingConfirmation
  ) => {
    if (isProcessing) return;
    triggerHaptic('medium');
    setIsProcessing(true);
    setPendingStatus('Applying confirmed change…');
    try {
      const result = await confirmAssistantPendingAction(pending, {
        profile,
        activeWorkout,
        workouts,
        biometrics,
        exerciseCatalog,
        bodyweightEmaKg,
        readinessState,
        weeklyVolume,
        activities,
        place,
        routeName: place.tab,
      });
      if (!isMountedRef.current) return;
      setIsProcessing(false);
      const succeeded = result.message.mutationStatus === 'success';
      setMessages((prev) => [
        ...prev.map((m) =>
          m.id === messageId && m.pendingConfirmation && succeeded
            ? { ...m, pendingConfirmation: { ...m.pendingConfirmation, status: 'confirmed' as const } }
            : m
        ),
        result.message,
      ]);
      if (
        result.updatedProfile ||
        result.updatedWorkout ||
        result.updatedBiometrics ||
        result.updatedActivities ||
        result.updatedNutrition
      ) {
        triggerHaptic('success');
        if (!embedded) {
          trackMetric('coach.action_applied', 1, {
            tool_name: result.actionTaken?.type || 'confirmed_mutation',
          });
        }
        onApplyAction(
          result.updatedProfile,
          result.updatedWorkout,
          result.updatedBiometrics,
          result.updatedActivities,
          result.actionTaken?.toolName,
          result.updatedNutrition
        );
      }
      startProgressiveReveal(result.message.id, result.message.text, '');
    } catch (err) {
      console.error('Failed to confirm pending coach action:', err);
      if (!isMountedRef.current) return;
      setIsProcessing(false);
      // Keep the confirmation card pending so the athlete can tap Confirm again.
      setMessages((prev) => [
        ...prev,
        {
          id: `err-confirm-${Date.now()}`,
          sender: 'assistant',
          text: "I couldn't apply that confirmed change just now, so your program wasn't modified. Tap Confirm again to retry.",
          timestamp: liveClockTime(),
          mutationStatus: 'error',
        },
      ]);
      scrollThreadToBottom();
    }
  };

  const handleCancelPendingAction = (
    messageId: string,
    toolName?: CoachPendingConfirmation['tool_name']
  ) => {
    triggerHaptic('light');
    const cancelText =
      toolName === 'modify_program' || toolName === 'rebalance_program'
        ? 'Kept your current program unchanged.'
        : toolName === 'override_recovery_gate'
          ? 'Good call — respecting muscle recovery today. Your session stays queued until muscles recover.'
          : toolName === 'delete_athlete_memory'
            ? 'Kept your saved coaching memories untouched.'
            : 'Reset cancelled — your current program progress stays untouched.';
    setMessages((prev) => [
      ...prev.map((m) =>
        m.id === messageId && m.pendingConfirmation
          ? { ...m, pendingConfirmation: { ...m.pendingConfirmation, status: 'cancelled' as const } }
          : m
      ),
      {
        id: `cancel-${Date.now()}`,
        sender: 'assistant',
        text: cancelText,
        timestamp: liveClockTime(),
        suggestedActions: [
          { label: 'Today workout brief', prompt: 'What am I lifting today?' },
          { label: 'Should I train today?', prompt: 'Should I train today?' },
        ],
      },
    ]);
    scrollThreadToBottom();
  };

  const contextNoticeRef = useRef<string | null>(null);
  useEffect(() => {
    if (!initialPrompt || initialMessages) return;
    if (initialPromptHandledRef.current === initialPrompt) return;
    initialPromptHandledRef.current = initialPrompt;
    void handleSendMessage(initialPrompt);
  }, [initialPrompt, initialMessages]);

  // When opened from an explicit object trigger (ExerciseDetailModal, CompositionCard,
  // StrengthLevelsCard, GoalDetailScreen, etc.) or after switching tabs (Workout <-> Program <-> Progress)
  // while a prior conversation exists, append a fresh contextual coach greeting + high-likelihood next
  // action chips so prior history/Undo stay scrollable above and the new surface greets the athlete.
  useEffect(() => {
    if (embedded || initialMessages || initialPrompt) return;
    const isSpecificObjectTrigger = Boolean(place?.exerciseId || place?.detail || place?.goalId);
    const ctxKey = `${place?.tab || ''}:${place?.exerciseId || ''}:${place?.detail || ''}:${place?.goalId || ''}:${opening.id}`;
    if (contextNoticeRef.current === ctxKey) return;
    contextNoticeRef.current = ctxKey;
    if (messages.length <= 1 && messages[0]?.id === 'msg-welcome') return;
    const last = messages[messages.length - 1];
    if (last?.sender === 'assistant' && last.text === opening.line) return;
    const lastCtxMsg = [...messages]
      .reverse()
      .find((m) => m.id === 'msg-welcome' || m.id.startsWith('msg-ctx-'));
    if (!isSpecificObjectTrigger && lastCtxMsg?.text === opening.line) return;
    setMessages((prev) => [
      ...prev,
      {
        id: `msg-ctx-${opening.id}-${Date.now()}`,
        sender: 'assistant',
        text: opening.line,
        timestamp: liveClockTime(),
        suggestedActions: opening.hooks.slice(0, 4).map((h) => ({
          label: h.label,
          prompt: h.text,
          ...(h.fill ? { fill: true } : {}),
          ...(h.photo ? { photo: true } : {}),
        })),
      },
    ]);
    requestAnimationFrame(() => scrollThreadToBottom());
  }, [embedded, initialMessages, initialPrompt, place?.tab, place?.exerciseId, place?.detail, place?.goalId, opening.id]);

  const handleUndoMutation = (messageId: string, snapshot: CoachUndoSnapshot) => {
    if (revertedMessageIds[messageId] || !onUndoAction) return;
    triggerHaptic('medium');
    if (!embedded) {
      trackMetric('coach.action_undone', 1, {
        tool_name: snapshot.label || 'mutation',
      });
    }
    onUndoAction(snapshot);
    setRevertedMessageIds((prev) => ({ ...prev, [messageId]: true }));
    setMessages((prev) => [
      ...prev,
      {
        id: `undo-${Date.now()}`,
        sender: 'assistant',
        text: snapshot.nutrition ? `Undone: ${snapshot.label}.` : `Reverted "${snapshot.label}". Your previous workout and profile state are restored.`,
        timestamp: liveClockTime(),
        suggestedActions: snapshot.nutrition ? (withholdFoodFigures ? [] : [{ label: "What's left today?", prompt: "What's left today?" }]) : [
          { label: 'Today workout brief', prompt: 'What am I lifting today?' },
          { label: 'Where am I in my program?', prompt: 'Where am I in my program?' },
        ],
      },
    ]);
    scrollThreadToBottom();
  };

  // A photo's guess is calories and macros, so the chat offers no camera where food figures are withheld.
  const canTakePhoto = Boolean(nutrition && onFoodPhoto && !withholdFoodFigures);
  // Only show suggested actions from the LATEST assistant message so stale chips from earlier turns never linger.
  const latestSuggestedActions = useMemo(() => {
    const last = messages[messages.length - 1];
    if (last && last.sender === 'assistant' && last.suggestedActions?.length) {
      return last.suggestedActions.filter((a) => canTakePhoto || !a.photo).slice(0, 4);
    }
    return null;
  }, [messages, canTakePhoto]);

  // Skip already-reverted actions so undoing action #2 reveals Undo on action #1 cleanly.
  const latestUndoableMessageId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const item = messages[i];
      if (item.sender === 'assistant' && item.undoSnapshot && !revertedMessageIds[item.id]) {
        return item.id;
      }
    }
    return null;
  }, [messages, revertedMessageIds]);

  const quickPrompts = opening.hooks;
  const fillComposerWith = (text: string) => {
    triggerHaptic('light');
    setInputMessage(text);
    setTimeout(() => {
      const input = inputRef.current;
      if (!input) return;
      input.focus();
      input.setSelectionRange(text.length, text.length);
    }, 0);
  };
  // The camera a "Photo of food" suggestion opens; it shows only where a photo can be used.
  const photoInputRef = useRef<HTMLInputElement>(null);
  const takeFoodPhoto = (file: File) => void shrinkFoodPhoto(file).then(({ dataUrl }) => onFoodPhoto?.(dataUrl), () => undefined);
  const useHook = (hook: (typeof quickPrompts)[number]) => {
    if (hook.photo) {
      photoInputRef.current?.click();
      return;
    }
    if (!hook.fill) {
      handleSendMessage(hook.text);
      return;
    }
    fillComposerWith(hook.text);
  };
  const useSuggestedChip = (chip: CoachSuggestedAction) => {
    if (chip.photo) {
      photoInputRef.current?.click();
      return;
    }
    if (chip.fill) {
      fillComposerWith(chip.prompt);
      return;
    }
    handleSendMessage(chip.prompt);
  };

  const conversationStarted = messages.length > 1 || isProcessing || revealing !== null;

  const toggleExpanded = () => {
    if (!conversationStarted) easeSheetFromHere();
    setExpanded((v) => !v);
  };

  const actionCardLabel = (type?: NonNullable<AssistantChatMessage['actionApplied']>['type']): string => {
    switch (type) {
      case 'RESET_PROGRAM':
        return 'Program reset';
      case 'SWAP_EXERCISE':
        return 'Exercise swapped';
      case 'ADD_EXERCISE':
        return 'Exercise added';
      case 'REMOVE_EXERCISE':
        return 'Exercise removed';
      case 'ADJUST_WORKOUT_VOLUME':
        return 'Workout volume adjusted';
      case 'SAVE_ATHLETE_MEMORY':
        return 'Memory updated';
      case 'DELETE_ATHLETE_MEMORY':
        return 'Memory removed';
      case 'SWITCH_LOCATION':
        return 'Location switched';
      case 'SCHEDULE_LOCATION_WEEK':
        return 'Week scheduled';
      case 'SWITCH_PROGRAM_SPLIT':
        return 'Program updated';
      case 'MODIFY_PROGRAM':
        return 'Program adapted';
      case 'UPDATE_GOALS':
        return 'Goals updated';
      case 'UPDATE_PROGRESS_WIDGETS':
        return 'Progress updated';
      case 'SHIFT_WORKOUT':
        return 'Rest day logged';
      case 'UPDATE_EQUIPMENT':
        return 'Equipment updated';
      case 'SWITCH_GOAL_PHASE':
        return 'Goal updated';
      case 'LOG_BIOMETRIC':
        return 'Measurement logged';
      case 'DELETE_BIOMETRIC':
        return 'Measurement removed';
      case 'LOG_ACTIVE_DAY':
        return 'Activity logged';
      case 'LOG_WORKOUT_SET':
        return 'Set logged';
      case 'REORDER_WORKOUT':
        return 'Workout reordered';
      case 'UPDATE_EXERCISE_NOTE':
        return 'Note saved';
      case 'OVERRIDE_RECOVERY':
        return 'Workout unlocked';
      case 'UPDATE_PROFILE':
        return 'Profile updated';
      default:
        return 'Program updated';
    }
  };

  // Compute responsive viewport height using 100dvh capped by live visualViewport so keyboard never clips header or bar.
  const vvHeightPx = viewportMetrics.height;
  const sheetHeightStyle: React.CSSProperties = expanded
    ? {
        height: vvHeightPx ? `${vvHeightPx}px` : '100dvh',
        maxHeight: '100dvh',
      }
    : conversationStarted
      ? {
          height: vvHeightPx
            ? viewportMetrics.keyboardOpen
              ? `${Math.round(vvHeightPx * 0.96)}px`
              : `min(74dvh, ${Math.round(vvHeightPx * 0.88)}px, 640px)`
            : 'min(74dvh, 640px)',
          maxHeight: vvHeightPx ? `${Math.round(vvHeightPx * 0.96)}px` : '88dvh',
        }
      : {
          height: 'auto',
          maxHeight: vvHeightPx ? `${Math.round(vvHeightPx * 0.92)}px` : '88dvh',
        };

  const sheetInner = (
    <div
      ref={sheetRef}
      className={`${embedded ? 'relative w-full border flex flex-col overflow-hidden' : `${closing ? 'wk-sheet-down' : 'wk-sheet-up'} wk-chat-sheet relative w-full sm:max-w-md border-t flex flex-col overflow-clip`}`}
      style={{
        borderColor: 'var(--color-border-strong)',
        background: 'linear-gradient(180deg, var(--color-bg-surface) 0%, var(--color-bg-canvas) 180px)',
        borderTopLeftRadius: embedded ? 24 : expanded ? 0 : 24,
        borderTopRightRadius: embedded ? 24 : expanded ? 0 : 24,
        ...(embedded ? { borderBottomLeftRadius: 24, borderBottomRightRadius: 24 } : {}),
        boxShadow: 'inset 0 1px 0 var(--color-glass-rim), var(--shadow-sheet)',
        ...(embedded && embeddedHeight
          ? { height: embeddedHeight, maxHeight: embeddedHeight }
          : embedded
            ? {}
            : sheetHeightStyle),
      }}
    >
        {/* Header: safe-area top inset when full-screen, grab bar, Treise title, expand & close */}
        <div
          className="relative flex items-center justify-between shrink-0 px-4 pb-3"
          style={{
            paddingTop: expanded ? 'calc(20px + env(safe-area-inset-top, 0px))' : '20px',
          }}
        >
          <span
            aria-hidden="true"
            className="absolute left-1/2 -translate-x-1/2 rounded-full"
            style={{
              top: expanded ? 'calc(8px + env(safe-area-inset-top, 0px))' : '8px',
              width: 36,
              height: 4,
              background: 'var(--color-handle-bar)',
            }}
          />
          <div className="min-w-0 flex-1 pr-2">
            <h3
              id={embedded ? undefined : 'ai-coach-title'}
              className="wk-h1 flex items-center gap-2"
            >
              <span>
                Treise<span style={{ color: 'var(--color-coach-accent)' }}>.</span>
              </span>
              <svg viewBox="0 0 16 16" className="w-3.5 h-3.5 shrink-0" aria-hidden="true">
                <path
                  d="M7.5 1.5L8.75 5.25L12.5 6.5L8.75 7.75L7.5 11.5L6.25 7.75L2.5 6.5L6.25 5.25L7.5 1.5Z"
                  fill="var(--color-coach-accent)"
                />
                <path
                  d="M12.5 10.5L13.1 12.15L14.75 12.75L13.1 13.35L12.5 15L11.9 13.35L10.25 12.75L11.9 12.15L12.5 10.5Z"
                  fill="var(--color-text-primary)"
                />
              </svg>
            </h3>
            <p className="wk-caption mt-1 truncate">Private · not stored on server</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <HeaderActionButton
              icon={expanded ? Minimize2 : Maximize2}
              label={expanded ? 'Shrink Treise to a sheet' : 'Expand Treise to full screen'}
              aria-pressed={expanded}
              onClick={toggleExpanded}
            />
            <HeaderActionButton icon={X} label="Close Treise" onClick={() => requestClose()} />
          </div>
        </div>

        {/* Message Thread (wraps relative container so floating "New message" pill anchors cleanly) */}
        <div className={`relative ${expanded || conversationStarted ? 'flex-1' : ''} min-h-0 flex flex-col`}>
          <div
            ref={threadRef}
            onScroll={handleThreadScroll}
            onTouchStart={(e) => {
              touchStartYRef.current = e.touches[0]?.clientY ?? null;
              releaseAutoScrollOnUserGesture();
            }}
            onTouchMove={(e) => {
              const startY = touchStartYRef.current;
              const currentY = e.touches[0]?.clientY;
              if (startY !== null && currentY !== undefined) {
                if (currentY > startY + 6) {
                  autoScrollLockedRef.current = false;
                  if (isProcessing || revealing !== null) {
                    setShowNewMsgPill(true);
                  }
                }
                if (Math.abs(currentY - startY) > 8) {
                  inputRef.current?.blur();
                }
              }
            }}
            onWheel={(e) => {
              if (e.deltaY < 0) autoScrollLockedRef.current = false;
            }}
            onClick={(e) => {
              const target = e.target as HTMLElement;
              if (!target.closest('button') && !target.closest('[data-streaming-bubble="true"]')) {
                inputRef.current?.blur();
              }
            }}
            className="flex-1 min-h-0 overflow-y-auto no-scrollbar overscroll-contain flex flex-col px-4 pt-1 gap-3 transition-[padding] duration-300"
            style={{
              touchAction: 'pan-y',
              overflowAnchor: 'none',
              paddingBottom: showNewMsgPill ? 64 : 16,
            }}
          >
            {messages.map((msg, msgIdx) => {
              const isUser = msg.sender === 'user';
              const isBeingRevealed = revealing?.messageId === msg.id;
              const displayText = isBeingRevealed ? revealing.visibleText : msg.text;
              const isLatestAssistant = !isUser && msgIdx === messages.length - 1;
              const isNew = !openedWithIdsRef.current!.has(msg.id);
              const entrance = !isNew
                ? ''
                : isUser
                  ? 'wk-chat-rise'
                  : msg.id === streamedReplyRef.current?.id
                    ? ''
                    : 'wk-chat-grow';
              const showHooks =
                conversationStarted &&
                isLatestAssistant &&
                !isBeingRevealed &&
                !isProcessing &&
                Boolean(latestSuggestedActions?.length);
              if (showHooks) shownHooksRef.current.set(msg.id, latestSuggestedActions!.slice(0, 3));
              const hooks = shownHooksRef.current.get(msg.id);

              // Treise's greeting keeps its shape for the whole conversation; the 3 highest-likelihood
              // next actions under it fold away once something is asked.
              if (msg.id === 'msg-welcome') {
                const topOpeningHooks = quickPrompts.filter((h) => canTakePhoto || !h.photo).slice(0, 3);
                if (!conversationStarted) shownOpeningHooksRef.current = true;
                return (
                  <div key={msg.id} className="flex flex-col py-1 shrink-0">
                    <div
                      data-coach-greeting="true"
                      className="wk-card wk-body flex flex-col gap-2"
                      style={{ padding: '12px 16px' }}
                    >
                      {/* The sheet's header already says Treise; the greeting starts with what matters. */}
                      <p className="wk-subhead" style={{ color: 'var(--color-text-primary)' }}>
                        {renderBold(displayText)}
                      </p>
                    </div>
                    {topOpeningHooks.length > 0 && shownOpeningHooksRef.current && (
                      <div
                        data-coach-opening-hooks="true"
                        className="wk-fold wk-chat-fold"
                        data-open={!conversationStarted}
                        aria-hidden={conversationStarted ? true : undefined}
                      >
                        <div>
                          <div className="flex flex-col gap-2 pt-3">
                            <span className="wk-label">Suggested next actions</span>
                            <div className="flex flex-wrap gap-2">
                              {topOpeningHooks.map((q) => (
                                <button
                                  key={`welcome-hook-${q.label}`}
                                  type="button"
                                  onClick={() => useHook(q)}
                                  disabled={isProcessing}
                                  className="wk-meta-title min-h-[44px] rounded-full px-4 transition-all active:scale-95 disabled:opacity-50"
                                  style={{
                                    background: 'var(--wk-card)',
                                    color: 'var(--color-text-primary)',
                                    border: '1px solid var(--color-border-strong)',
                                  }}
                                >
                                  {q.label}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              }

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col shrink-0 ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div
                    data-streaming-bubble={isBeingRevealed ? 'true' : undefined}
                    onClick={
                      isBeingRevealed
                        ? () => {
                            triggerHaptic('light');
                            stopReveal();
                          }
                        : undefined
                    }
                    title={isBeingRevealed ? 'Tap to show full reply' : undefined}
                    className={`${isUser ? 'wk-subhead' : 'wk-card wk-body flex flex-col'} ${
                      isBeingRevealed ? 'cursor-pointer' : ''
                    } ${entrance}`}
                    style={
                      isUser
                        ? {
                            maxWidth: '82%',
                            background: 'var(--wk-raised)',
                            border: '1px solid var(--color-border-strong)',
                            borderRadius: 16,
                            padding: '12px 16px',
                          }
                        : {
                            maxWidth: '82%',
                            // A long reply takes its full width from the first word, so it only grows downwards.
                            ...(isBeingRevealed && revealing.fullText.length > 48 ? { width: '82%' } : {}),
                            padding: '12px 16px',
                            gap: 8,
                          }
                    }
                  >
                    {/* Saved to Athlete Memory pill */}
                    {!isUser && msg.memorySaved && (
                      <div
                        className="wk-meta-title inline-flex items-center self-start rounded-full gap-2 px-3 py-1"
                        style={{
                          background: 'var(--color-bg-surface-control)',
                          border: '1px solid var(--color-border-subtle)',
                          color: 'var(--color-text-secondary)',
                        }}
                      >
                        <Sparkles className="w-3 h-3 shrink-0" strokeWidth={2.2} style={{ color: 'var(--color-coach-accent)' }} />
                        <span>Saved to Athlete Memory</span>
                      </div>
                    )}

                    <p className="whitespace-pre-wrap">
                      {isBeingRevealed
                        ? renderArriving(
                            displayText,
                            msg.id === streamedReplyRef.current?.id ? streamedReplyRef.current.length : 0
                          )
                        : renderBold(displayText)}
                    </p>

                    {/* Everything under the reply's words unfolds once they are written. */}
                    {!isUser && !isBeingRevealed && (
                      <div className={isNew ? 'wk-chat-unfold' : undefined}>
                        <div className="flex flex-col gap-2">
                          {/* 1-tap Retry button when a send failed */}
                          {failedPromptsByMsgId[msg.id] && (
                            <button
                              type="button"
                              onClick={() => {
                                const retryText = failedPromptsByMsgId[msg.id];
                                setFailedPromptsByMsgId((prev) => {
                                  const next = { ...prev };
                                  delete next[msg.id];
                                  return next;
                                });
                                void handleSendMessage(retryText);
                              }}
                              disabled={isProcessing}
                              className="wk-btn-secondary wk-meta-title self-start min-h-[44px] px-4 gap-2 disabled:opacity-50"
                            >
                              <RefreshCw className="w-3.5 h-3.5 stroke-[2]" />
                              <span>Retry</span>
                            </button>
                          )}

                          {/* Human-in-the-loop Confirmation Card (Program adaptations & destructive actions) */}
                          {msg.pendingConfirmation && (() => {
                            const isProgramAdaptation =
                              msg.pendingConfirmation.tool_name === 'modify_program' ||
                              msg.pendingConfirmation.tool_name === 'rebalance_program';
                            const accentColor = isProgramAdaptation
                              ? 'var(--color-coach-accent)'
                              : 'var(--color-status-warning)';
                            const borderColor = isProgramAdaptation
                              ? 'var(--color-border-strong)'
                              : 'rgb(var(--color-status-warning-rgb) / 0.35)';
                            return (
                            <div
                              className="wk-raised flex flex-col gap-2"
                              style={{ borderColor }}
                            >
                              <div className="flex items-start gap-2">
                                {isProgramAdaptation ? (
                                  <Sparkles
                                    className="w-4 h-4 shrink-0 mt-1"
                                    style={{ color: accentColor }}
                                    strokeWidth={2.2}
                                  />
                                ) : (
                                  <AlertTriangle
                                    className="w-4 h-4 shrink-0 mt-1"
                                    style={{ color: accentColor }}
                                    strokeWidth={2.2}
                                  />
                                )}
                                <div className="min-w-0">
                                  <div className="wk-subhead" style={{ color: 'var(--color-text-primary)' }}>
                                    {msg.pendingConfirmation.title}
                                  </div>
                                  <p className="wk-body mt-1" style={{ color: 'var(--wk-muted)' }}>
                                    {msg.pendingConfirmation.warning}
                                  </p>
                                  {msg.stateDiff && (
                                    <div className="wk-subhead mt-1" style={{ color: 'var(--color-text-primary)' }}>
                                      {formatStateDiffText(msg.stateDiff)}
                                    </div>
                                  )}
                                </div>
                              </div>

                              {msg.pendingConfirmation.status === 'pending' ? (
                                <div
                                  className={
                                    msg.pendingConfirmation.confirm_label.length +
                                      msg.pendingConfirmation.cancel_label.length >
                                    22
                                      ? 'flex flex-col gap-2'
                                      : 'flex items-center gap-2'
                                  }
                                >
                                  <button
                                    type="button"
                                    onClick={() => handleConfirmPendingAction(msg.id, msg.pendingConfirmation!)}
                                    disabled={isProcessing}
                                    className="wk-button w-full flex-1 px-3 text-center disabled:opacity-50"
                                    style={{
                                      background: 'var(--color-action-primary-bg)',
                                      color: 'var(--color-action-primary-fg)',
                                    }}
                                  >
                                    {msg.pendingConfirmation.confirm_label}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleCancelPendingAction(msg.id, msg.pendingConfirmation!.tool_name)
                                    }
                                    disabled={isProcessing}
                                    className={
                                      msg.pendingConfirmation.confirm_label.length +
                                        msg.pendingConfirmation.cancel_label.length >
                                      22
                                        ? 'wk-btn-secondary w-full min-h-[44px] px-4 disabled:opacity-50'
                                        : 'wk-btn-secondary flex-none px-4 disabled:opacity-50'
                                    }
                                  >
                                    {msg.pendingConfirmation.cancel_label}
                                  </button>
                                </div>
                              ) : (
                                <div className="wk-label" style={{ color: 'var(--wk-muted)' }}>
                                  {msg.pendingConfirmation.status === 'confirmed' ? 'Confirmed' : 'Cancelled'}
                                </div>
                              )}
                            </div>
                            );
                          })()}

                          {/* Inline OOUX Mutation Receipt Card: what changed (and the new targets), then View and Undo on one row.
                              The reply above says why, so the card never repeats it. */}
                          {msg.actionApplied && (() => {
                            const diff = msg.stateDiff;
                            const isExercise = typeof diff?.new_state?.exercise_id === 'string';
                            const show = (v: unknown) => (typeof v === 'string' ? (isExercise ? formatSentenceCase(v) : v) : undefined);
                            const before = show(diff?.previous_state?.display);
                            const after = show(diff?.new_state?.display);
                            const detail = typeof diff?.new_state?.detail === 'string' ? diff.new_state.detail : undefined;
                            return (
                            <div className="wk-raised flex flex-col gap-2">
                              <div className="flex items-start gap-2">
                                <CheckCircle2
                                  className="w-4 h-4 shrink-0 mt-1"
                                  style={{ color: 'var(--wk-accent)' }}
                                  strokeWidth={2}
                                />
                                <div className="min-w-0 flex-1">
                                  <div className="wk-label">
                                    {diff?.label || actionCardLabel(msg.actionApplied.type)}
                                  </div>
                                  {before && after ? (
                                    <div className="wk-subhead mt-1" style={{ color: 'var(--color-text-primary)' }}>
                                      <span className="line-through" style={{ color: 'var(--wk-muted)' }}>{before}</span>
                                      <span aria-hidden="true">{' → '}</span>
                                      <span className="sr-only"> replaced by </span>
                                      <span>{after}</span>
                                    </div>
                                  ) : (
                                    <div className="wk-subhead mt-1" style={{ color: 'var(--color-text-primary)' }}>
                                      {diff ? formatStateDiffText(diff) : msg.actionApplied.summary}
                                    </div>
                                  )}
                                  {detail && (
                                    <div className="wk-body tabular-numbers mt-1" style={{ color: 'var(--wk-muted)' }}>
                                      {detail}
                                    </div>
                                  )}
                                </div>
                              </div>

                              {((msg.navigateTarget && onNavigateTab) || msg.actionApplied.type === 'UPDATE_EQUIPMENT' || (msg.undoSnapshot && onUndoAction)) && (
                                <div className="flex flex-wrap items-center gap-2">
                                  {msg.navigateTarget && onNavigateTab && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        triggerHaptic('light');
                                        onNavigateTab(msg.navigateTarget!, msg.navigateDetail);
                                      }}
                                      className="wk-meta-title min-h-[44px] inline-flex items-center gap-1"
                                      style={{ color: 'var(--color-text-secondary)' }}
                                    >
                                      <span>{formatSentenceCase(msg.navigateLabel || 'View')}</span>
                                      <ChevronRight className="w-4 h-4 stroke-[2] shrink-0" />
                                    </button>
                                  )}

                                  {msg.actionApplied.type === 'UPDATE_EQUIPMENT' && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        triggerHaptic('light');
                                        onViewAllEquipment?.();
                                      }}
                                      className="wk-meta-title min-h-[44px] inline-flex items-center gap-1"
                                      style={{ color: 'var(--color-text-secondary)' }}
                                    >
                                      <Dumbbell className="w-4 h-4 stroke-[2]" />
                                      <span>View all equipment</span>
                                      <ChevronRight className="w-4 h-4 stroke-[2]" />
                                    </button>
                                  )}
                                  {msg.undoSnapshot && onUndoAction && (
                                    <button
                                      type="button"
                                      disabled={Boolean(revertedMessageIds[msg.id]) || msg.id !== latestUndoableMessageId}
                                      onClick={() => handleUndoMutation(msg.id, msg.undoSnapshot!)}
                                      className="wk-btn-secondary ml-auto px-3 gap-2 whitespace-nowrap shrink-0 disabled:opacity-50"
                                    >
                                      <RotateCcw className="w-3.5 h-3.5 stroke-[2]" />
                                      <span>
                                        {revertedMessageIds[msg.id]
                                          ? 'Reverted'
                                          : msg.id !== latestUndoableMessageId
                                            ? 'Superseded'
                                            : 'Undo'}
                                      </span>
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                            );
                          })()}

                          {/* Scientific Principles & Academic Citations */}
                          {msg.scientificPrinciplesCited && msg.scientificPrinciplesCited.length > 0 && (
                            <div className="flex flex-col pt-1 gap-2">
                              <span
                                className="wk-label flex items-center gap-2"
                              >
                                <FlaskConical className="w-3.5 h-3.5 stroke-[2]" aria-hidden="true" />
                                <span>Scientific rationale</span>
                              </span>
                              <div className="flex flex-col gap-2">
                                {msg.scientificPrinciplesCited.map((sp) => (
                                  <div
                                    key={sp.id}
                                    className="wk-raised flex flex-col gap-2"
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="wk-subhead">{sp.title}</span>
                                      <span className="wk-pill shrink-0">{sp.topic}</span>
                                    </div>
                                    {/* The formula is in the reply itself; the card names the principle and its source. */}
                                    <div className="wk-caption italic">{sp.academicCitation}</div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          <div className="wk-caption">
                            <span>{msg.timestamp}</span>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* The app's own card or chart for what the answer is about, once its words are written. */}
                  {!isUser && !isBeingRevealed && msg.visuals && msg.visuals.length > 0 && (
                    <div className={`w-full ${isNew ? 'wk-chat-unfold' : ''}`}>
                      <CoachVisualCards
                        visuals={msg.visuals}
                        profile={profile}
                        workouts={workouts}
                        biometrics={biometrics}
                        exerciseCatalog={exerciseCatalog}
                        bodyweightEmaKg={bodyweightEmaKg}
                        weeklyVolume={weeklyVolume}
                        knowledgeGraph={knowledgeGraph}
                        activities={activities}
                      />
                    </div>
                  )}

                  {hooks && (
                    <div
                      data-coach-reply-hooks="true"
                      className={`wk-fold wk-chat-fold ${isNew ? 'wk-chat-unfold' : ''}`}
                      data-open={showHooks}
                      aria-hidden={showHooks ? undefined : true}
                    >
                      <div>
                        <div className="flex flex-col gap-2 pt-3">
                          <span className="wk-label">Suggested next actions</span>
                          <div className="flex flex-wrap gap-2">
                            {hooks.map((chip, chipIndex) => (
                              <button
                                key={`reply-hook-${chip.label}`}
                                type="button"
                                onClick={() => useSuggestedChip(chip)}
                                disabled={isProcessing || !showHooks}
                                className={`wk-meta-title min-h-[44px] rounded-full px-4 transition-all active:scale-95 disabled:opacity-50 ${
                                  isNew ? 'wk-chat-rise' : ''
                                }`}
                                style={{
                                  background: 'var(--wk-card)',
                                  color: 'var(--color-text-primary)',
                                  border: '1px solid var(--color-border-strong)',
                                  animationDelay: `${120 + chipIndex * 70}ms`,
                                }}
                              >
                                {chip.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {isUser && (
                    <span className="wk-caption mt-1 px-1">
                      {msg.timestamp}
                    </span>
                  )}
                </div>
              );
            })}

            {isProcessing && (
              <div className="flex items-start shrink-0 wk-chat-rise">
                {streamingText ? (
                  <div
                    data-streaming-bubble="true"
                    className="wk-card wk-body whitespace-pre-wrap wk-chat-grow"
                    style={{ width: '82%', padding: '12px 16px' }}
                    aria-live="polite"
                  >
                    {renderArriving(streamingText)}
                  </div>
                ) : (
                  <div
                    className="wk-card wk-body flex items-center gap-2"
                    style={{ maxWidth: '82%', padding: '12px 16px' }}
                    aria-live="polite"
                  >
                    <div className="flex items-center shrink-0 gap-2" aria-hidden="true">
                      <span
                        className="w-2 h-2 rounded-full wk-typing-dot"
                        style={{ background: 'var(--color-text-secondary)', animationDelay: '0ms' }}
                      />
                      <span
                        className="w-2 h-2 rounded-full wk-typing-dot"
                        style={{ background: 'var(--color-text-secondary)', animationDelay: '160ms' }}
                      />
                      <span
                        className="w-2 h-2 rounded-full wk-typing-dot"
                        style={{ background: 'var(--color-text-secondary)', animationDelay: '320ms' }}
                      />
                    </div>
                    <span className="wk-meta-title">{pendingStatus}</span>
                  </div>
                )}
              </div>
            )}
          </div>

          {showNewMsgPill && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                autoScrollLockedRef.current = true;
                setShowNewMsgPill(false);
                scrollThreadToBottom();
              }}
              aria-label="Scroll to new message"
              className="wk-chat-rise wk-meta-title absolute right-4 bottom-2 min-h-[44px] flex items-center rounded-full px-3 gap-1 shadow-lg transition-transform active:scale-95"
              style={{
                background: 'var(--wk-raised)',
                color: 'var(--color-text-primary)',
                border: '1px solid var(--color-border-strong)',
              }}
            >
              <ChevronDown className="w-4 h-4 stroke-[2.2]" />
              <span>New message</span>
            </button>
          )}
        </div>

        {/* Multiline Input Bar pinned cleanly above soft keyboard / gesture bar */}
        <div
          className="shrink-0 px-4 pt-1"
          style={{
            paddingBottom: viewportMetrics.keyboardOpen
              ? '12px'
              : 'calc(16px + env(safe-area-inset-bottom, 0px))',
          }}
        >
          {askCloudConsent && (
            <div className="wk-raised flex flex-col gap-2 mb-2" role="group" aria-labelledby="coach-cloud-consent-title">
              <div className="min-w-0">
                <div id="coach-cloud-consent-title" className="wk-subhead" style={{ color: 'var(--color-text-primary)' }}>
                  Answer with Google's Gemini?
                </div>
                <p className="wk-body mt-1" style={{ color: 'var(--wk-muted)' }}>
                  This device has no AI model of its own, so open questions would go to Google's Gemini with the
                  training facts they need: your program, workouts and lifts, last night's sleep, average bodyweight and
                  steps, and recovery or body measurements when you ask about them. Never your name, email or notes. Without it, I answer from your data with built-in answers.
                  You can change this in Settings.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    onSetCloudConsent?.(true);
                  }}
                  className="wk-button w-full flex-1 px-3 text-center"
                  style={{ background: 'var(--color-action-primary-bg)', color: 'var(--color-action-primary-fg)' }}
                >
                  Allow
                </button>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    onSetCloudConsent?.(false);
                  }}
                  className="wk-btn-secondary flex-none px-4"
                >
                  Not now
                </button>
              </div>
            </div>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSendMessage();
            }}
            className="wk-composer flex items-end rounded-3xl pl-4 pr-2 py-2 gap-2"
            style={{
              background: 'var(--wk-card)',
              border: '1px solid var(--color-border-strong)',
              boxShadow: 'inset 0 1px 0 var(--color-rim-highlight)',
            }}
          >
            {canTakePhoto && (
              <span className="-ml-2 self-center">
                <PhotoInputButton icon={Camera} label="Photo of food" onFile={takeFoodPhoto} />
              </span>
            )}
            {canTakePhoto && (
              <input
                ref={photoInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                aria-hidden="true"
                tabIndex={-1}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) takeFoodPhoto(file);
                }}
              />
            )}
            <textarea
              ref={inputRef}
              rows={1}
              value={inputMessage}
              onChange={(e) => setInputMessage(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSendMessage();
                }
              }}
              onFocus={() => {
                if (autoScrollLockedRef.current) scrollThreadToBottom();
              }}
              placeholder={placeMeta.placeholder}
              aria-label="Message your coach"
              enterKeyHint="send"
              readOnly={isProcessing}
              autoComplete="off"
              autoCorrect="off"
              className="wk-body flex-1 bg-transparent outline-none text-[color:var(--color-text-primary)] placeholder:text-[color:var(--color-text-muted)] min-h-[44px] py-3 resize-none overflow-y-auto no-scrollbar"
              style={{
                maxWidth: 'none',
                maxHeight: `${COMPOSER_MAX_HEIGHT_PX}px`,
              }}
            />

            <button
              type="submit"
              disabled={!inputMessage.trim() || isProcessing}
              onMouseDown={(e) => e.preventDefault()}
              aria-label="Send message"
              className="w-11 h-11 min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center transition-all active:scale-95 disabled:opacity-30 shrink-0"
              style={{
                background: 'var(--color-action-primary-bg)',
                color: 'var(--color-action-primary-fg)',
              }}
            >
              <Send className="w-4 h-4 stroke-[2.2]" />
            </button>
          </form>
        </div>
    </div>
  );

  if (embedded) {
    return <div className="wk relative w-full flex flex-col justify-end">{sheetInner}</div>;
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-coach-title"
      className={`wk fixed inset-0 z-50 flex flex-col justify-end sm:items-center ${
        closing ? 'pointer-events-none' : ''
      }`}
      style={{
        top: viewportMetrics.top,
        height: vvHeightPx ? `${vvHeightPx}px` : '100dvh',
      }}
    >
      {/* Tapping the page behind closes the sheet. */}
      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        onClick={requestClose}
        className={`wk-backdrop-in absolute inset-x-0 top-0 w-full cursor-default transition-[background-color,opacity] duration-300 ease-out ${
          closing ? 'opacity-0' : 'opacity-100'
        }`}
        // Taller than the space above the keyboard, so no undimmed page shows beside it.
        style={{ height: '100lvh', background: expanded ? 'var(--color-bg-scrim)' : 'rgb(var(--color-bg-canvas-rgb) / 0.5)' }}
      />
      {sheetInner}
    </div>
  );
};
