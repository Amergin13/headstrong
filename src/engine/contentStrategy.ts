/**
 * Treise Content Strategy & COPE (Create Once, Publish Everywhere) Domain Content Model
 *
 * Combines:
 * 1. Kristina Halvorson's Content Strategy Quad & Colleen Jones's Playing to Win Aspiration
 * 2. Daniel Eizans & Erin Kissane's Personal-Behavioral Context + Erika Hall / Paul Grice / Robin Lakoff Conversational Design
 * 3. Margot Bloomstein's Message Architecture & Kate Kiefer Lee's Voice/Tone Matrix
 * 4. Sara Wachter-Boettcher's Content Everywhere & Mike Atherton / Carrie Hane's Domain-Driven Content Modeling (OOUX)
 * 5. UI Microcopy, Action-Oriented Controls, Poka-Yoke Input Validation & Graceful Empty States
 * 6. Colleen Jones's Content Lifespiral Evaluation Matrix, Erika Hall's Read-Aloud QA Gate & ROT Audit
 */
import { ExerciseSession, HomeEquipmentTag, ReadinessState, StrengthPillar } from './types';
import { formatWeight, kgToUnit, roundDisplayWeight, WeightUnit } from '../utils/units';
import { isWorkingSet, setWeightKg } from './sets';
import { estimatedMaxChange } from './e1rm';
import { objectRelationships } from './objectModel';

// ============================================================================
// 1. Core Content Vision & Winning Aspiration
// ============================================================================

export type ContentStrategyQuadPillar = 'Substance' | 'Structure' | 'Workflow' | 'Governance';

export interface CoreContentVision {
  coreStrategyStatement: string;
  quadPillars: ContentStrategyQuadPillar[];
  winningAspiration: {
    achieve: string;
    be: string;
    do: string;
  };
}

export const CORE_CONTENT_VISION: CoreContentVision = {
  coreStrategyStatement:
    'Translate empirical training data into concise, identity-affirming coaching that guides athletes from effort to mastery.',
  quadPillars: ['Substance', 'Structure', 'Workflow', 'Governance'],
  winningAspiration: {
    achieve:
      'Drive long-term retention and habit formation by anchoring user motivation in measurable physical progression rather than fleeting willpower or gamified streaks.',
    be: 'The pragmatic, authoritative strength coach in the athlete’s pocket—delivering high-signal guidance that respects the physical and cognitive realities of the gym floor.',
    do: 'Separate operational logging data from narrative coaching through strict object-oriented content modeling, ensuring zero UI redundancy and effortless multi-device scalability across PWA, Android, and Pixel Watch.',
  },
};

// ============================================================================
// 2. User Context & Conversational Design Principles
// ============================================================================

export type WorkoutLifecyclePhaseId = 'pre_session' | 'intra_session' | 'post_session';

export type GriceanMaxim = 'Quantity' | 'Quality' | 'Relation' | 'Manner' | 'Politeness';

export interface WorkoutLifecycleContextSpec {
  id: WorkoutLifecyclePhaseId;
  phaseLabel: string;
  doing: string;
  feeling: string;
  learningCapacity: 'full' | 'constrained' | 'recovering';
  contentRole: string;
  griceanMaxims: GriceanMaxim[];
  executionRule: string;
}

export const WORKOUT_LIFECYCLE_CONTEXT_MATRIX: WorkoutLifecycleContextSpec[] = [
  {
    id: 'pre_session',
    phaseLabel: '1. Pre-Session (Planning & Onboarding)',
    doing: 'Stationary, normal heart rate, full screen attention.',
    feeling: 'Anticipatory, evaluating readiness and time constraints.',
    learningCapacity: 'full',
    contentRole: 'Orientation & Framing',
    griceanMaxims: ['Relation', 'Quality', 'Politeness'],
    executionRule:
      "Set clear expectations for the session's stimulus (e.g., hypertrophy vs. peak strength) and time commitment.",
  },
  {
    id: 'intra_session',
    phaseLabel: '2. Active Intra-Session (Between Sets)',
    doing: 'Elevated heart rate, physical fatigue, sweaty hands, glancing at mobile or watch screen.',
    feeling: 'Focused, low patience for friction.',
    learningCapacity: 'constrained',
    contentRole: 'Action & Manner',
    griceanMaxims: ['Quantity', 'Manner', 'Politeness'],
    executionRule:
      "Maximum brevity and zero ambiguity. Strip all conversational filler. Use the 2-line exercise brief to validate past progress and state today's stimulus without duplicating table inputs.",
  },
  {
    id: 'post_session',
    phaseLabel: '3. Post-Session (Reflection)',
    doing: 'Cooling down, cognitive bandwidth returning.',
    feeling: 'Accomplished or fatigued; seeking validation of effort.',
    learningCapacity: 'recovering',
    contentRole: 'Closure & Habit Loop',
    griceanMaxims: ['Quality', 'Relation'],
    executionRule:
      "Reinforce the athlete's identity. Highlight concrete milestones achieved (+kg added to e1RM or total volume accumulated) to close the habit reward loop.",
  },
];

// ============================================================================
// 3. Message Architecture & Voice/Tone Matrix
// ============================================================================

export interface MessageArchitecturePillar {
  priority: 1 | 2 | 3;
  id: 'empirical_verifiable' | 'intentional_disciplined' | 'economical_respectful';
  title: string;
  principle: string;
  examples: { allowed: string[]; banned: string[] };
}

export const TREISE_MESSAGE_ARCHITECTURE: MessageArchitecturePillar[] = [
  {
    priority: 1,
    id: 'empirical_verifiable',
    title: 'Empirical & Verifiable (Primary)',
    principle:
      'Ground every claim in the athlete’s actual logged history. Use concrete physical increments (+12.9 kg e1RM, 68 kg × 12), never hollow hype or abstract percentages.',
    examples: {
      allowed: ['+12.9 kg e1RM', '68 kg × 12'],
      banned: ['+19% strength', 'Unicorns high-fiving T-Rexes'],
    },
  },
  {
    priority: 2,
    id: 'intentional_disciplined',
    title: 'Intentional & Disciplined',
    principle:
      'Every set, rep, and RIR target has a physiological purpose. Explain why the session is structured this way (e.g., volume accumulation vs. peak load) so the athlete trains with discernment.',
    examples: {
      allowed: [
        'Today builds volume accumulation at your current load to expand hypertrophy capacity.',
        'Today increases the weight to drive progressive mechanical tension for hypertrophy.',
      ],
      banned: ['Just do 3 sets of 10.', 'Lift heavy today!'],
    },
  },
  {
    priority: 3,
    id: 'economical_respectful',
    title: 'Economical & Respectful',
    principle:
      'Respect the lifter’s depleted attention. Never repeat data in prose that is already visible in the UI, and strip out avoidably ugly words and generic cheerleading.',
    examples: {
      allowed: ['New 8RM baseline established.'],
      banned: ['Make every set count!', 'Today do 3 sets of 8 reps at 70 kg with 2 RIR.'],
    },
  },
];

export type LifecycleToneContext =
  | 'onboarding_and_goals'
  | 'in_workout_briefs'
  | 'deloads_plateaus_missed'
  | 'prs_and_milestones';

export interface ToneRule {
  context: LifecycleToneContext;
  label: string;
  toneAttributes: string[];
  directive: string;
  sampleCopy: string;
}

export const VOICE_TONE_MATRIX: {
  steadyVoice: string;
  tones: Record<LifecycleToneContext, ToneRule>;
} = {
  steadyVoice: 'The pragmatic, observant strength coach in the athlete’s pocket.',
  tones: {
    onboarding_and_goals: {
      context: 'onboarding_and_goals',
      label: 'Onboarding & Goal Setting',
      toneAttributes: ['Grounded', 'Encouraging', 'Clear'],
      directive: 'Avoids intimidation while establishing key concepts like auto-regulation and RIR.',
      sampleCopy: 'Establishing your baseline strength on this lift today.',
    },
    in_workout_briefs: {
      context: 'in_workout_briefs',
      label: 'In-Workout Exercise Briefs',
      toneAttributes: ['Direct', 'Goal-anchored', 'High-signal'],
      directive:
        'Two lines maximum: Line 1 shows overall progress against your goal with concrete kg/lb figures; Line 2 states what today’s load and rep range are doing to move your goal forward.',
      sampleCopy:
        'Your strength is rising—estimated max is up +12.9 kg over 4 sessions to 108.4 kg.\nKeeping the same weight for 8–12 reps stimulates muscle growth in your chest before the next jump.',
    },
    deloads_plateaus_missed: {
      context: 'deloads_plateaus_missed',
      label: 'Deloads, Plateaus, or Missed Lifts',
      toneAttributes: ['Objective', 'Constructive', 'Non-judgmental'],
      directive:
        'Frames deloads and auto-regulated load reductions as strategic recovery necessary for long-term adaptation—never as failure.',
      sampleCopy: 'Recovery is low, so today holds the weight steady to preserve muscle while managing fatigue.',
    },
    prs_and_milestones: {
      context: 'prs_and_milestones',
      label: 'PRs & Milestones',
      toneAttributes: ['Earned', 'Understated pride'],
      directive:
        'Celebrates the work with hard facts ("New 8RM baseline established"), avoiding infantile confetti or hyperbole.',
      sampleCopy: 'New 8RM baseline established.',
    },
  },
};

export interface ExerciseBriefBlueprint {
  version: string;
  structure: string;
  line1: {
    role: string;
    purpose: string;
    examples: readonly string[];
  };
  line2: {
    role: string;
    purpose: string;
    examples: readonly string[];
  };
  invariants: readonly string[];
}

/**
 * Codified 2-Line Exercise Summary Contract shared across deterministic briefs (`exerciseInsight.ts`),
 * live AI generation (`exerciseCoachNote.ts`), AI Coach exercise answers, and Design System governance.
 *
 * Line 1 = Overall progress against the athlete's goals (plain trajectory verdict + concrete metric).
 * Line 2 = What today's load, rep range, or swap does to move the athlete's goal forward.
 */
export const EXERCISE_BRIEF_BLUEPRINT: ExerciseBriefBlueprint = {
  version: '2.0',
  structure:
    'Strict 2 lines separated by a newline (1 sentence per line, under 220 characters total, zero headers or label prefixes).',
  line1: {
    role: 'Overall Progress Against Goals',
    purpose:
      'The estimated max first, then its trend over every session shown, in brackets (user\'s exercise card spec, H1-19). A move under ESTIMATED_MAX_STEADY_PCT of the first session reads as steady, matching the trend line, so a rep either way on a light dumbbell never reads as a loss. Never percentages. For a one-off swap with no own history, anchor to the replaced lift\'s real movement-pattern strength progression when logged; with no history at all, say there is no baseline yet.',
    examples: [
      'Estimated max: 81.8 kg (up 11.5 kg over 10 sessions).',
      'Estimated max: 29.7 kg (steady over 2 sessions).',
      'Estimated max: 78 kg (down 4.1 kg over 4 sessions).',
      "No baseline yet: today's sets give your starting point.",
    ],
  },
  line2: {
    role: 'Today’s Session Action',
    purpose:
      'For a weighted lift with last time to compare: today\'s numbers from the set table (keep, step up to or drop to the weight, for the reps, with the reps in the tank) and an added hard set when today has more than last time. The muscle is not named; the card already shows what the exercise trains. Other cases (first time, low recovery, back at the gym, bodyweight, assisted, timed) say what to do today in plain words.',
    examples: [
      'Keep 26 kg and aim for 9 reps with 2 in the tank (8–12 reps).',
      'Step up to 28 kg for 8 reps with 2 in the tank (8–12 reps).',
      'Keep 26 kg for 9 reps with 2 in the tank, plus 1 more hard set than last time.',
      'First workout back: 26 kg for 9 reps, with one set fewer.',
    ],
  },
  invariants: [
    'Strict 2 lines, 1 sentence per line, zero label prefixes (Progress:, Goal:, Summary:, Focus:).',
    'Concrete kg/lb/rep metrics only — zero percentages (%) and zero invented numbers.',
    'Line 1 never repeats the set table. Line 2 repeats today\'s weight, reps and reps in the tank exactly as the set table shows them (a model note keeps the deterministic line 2 as written); never tempo, rest times or weekly hard-set counts.',
    'Never use vague swap idioms ("standing in for", "covering <lift>") or internal engineering jargon.',
    'All changing session context (one-off swaps, gym re-entry, bodyweight leverage setup, opening-set calibration, per-dumbbell / assisted weight cues) belongs in these 2 lines — never by mutating table column headers.',
  ],
};

/** Builds the canonical system-prompt specification directly from `EXERCISE_BRIEF_BLUEPRINT`. */
/**
 * Each of an exercise card's two lines fits two lines on a 360px phone (H1-05): about 38 characters a line
 * in the card's type. Deterministic lines are written to fit; a model note with a longer line is refused.
 */
export const EXERCISE_BRIEF_LINE_MAX_CHARS = 76;

export function buildExerciseBriefContractPrompt(): string {
  return (
    "You write a strict 2-line coaching summary for one exercise in today's workout. Use only the facts given. " +
    `Output exactly two short, scannable lines separated by a newline (under 220 characters total, roughly 10–18 words per line), each line ${EXERCISE_BRIEF_LINE_MAX_CHARS} characters or fewer so it fits two lines on a phone, speaking directly to the athlete as "you", with one sentence per line and zero section headers or prefixes (never write Progress:, Goal:, Summary:, Focus:, or bare label dumps like "Estimated max: 100 kg"). ` +
    'The card already shows the exercise name, so never name the exercise itself; say "this exercise" (e.g., "No baseline yet: today\'s sets give your starting point."). ' +
    'Line 1 shows overall progress against the athlete\'s goals: lead with the plain-English trajectory verdict backed by the exact load, estimated max, or rep figures from the facts (never percentages; e.g., "Estimated max: 108.4 kg (up 12.9 kg over 4 sessions)."). ' +
    'For a one-off swap with anchor-lift history in the facts, anchor Line 1 to that real movement-pattern strength progression (e.g., "Your push strength is rising—Barbell Bench Press estimated max is up +12.5 kg to 105 kg."). ' +
    "Line 2 tells the athlete what they are doing today and how it reaches their goal, weaving in the exact target rep range if given in the facts (e.g., \"Keeping the same weight for 8–12 reps stimulates muscle growth in your chest before the next jump.\", \"Increasing the weight with fewer reps for 5–8 reps builds overall strength.\", or for a swap \"Today's estimated load for 8–12 reps stimulates muscle growth in your chest based on your push progression.\"). " +
    'Include any session-specific context from the facts (replacing another lift, returning to the gym, a bodyweight leverage setup, or calibrating load on your opening set) cleanly in these two lines—never use vague idioms like "standing in for" or "covering". ' +
    'Never mention target weight, single-set rep counts, target sets, RIR, reps in reserve, tempo, rest times, or weekly muscle set counts. ' +
    'When the facts give an estimated 1RM or estimated max, call it an estimated max; when they give added weight or reps, state those plainly, and do not invent how individual past sets felt or went. ' +
    'Do not use any number that is not in the facts. '
  );
}

// ============================================================================
// 4. Domain & Structured Content Model (COPE Architecture)
// ============================================================================

// The object model lives in engine/objectModel.ts; these are views of it kept for existing callers.
export type CopeCoreObject =
  | 'Athlete'
  | 'Program'
  | 'Workout'
  | 'Exercise'
  | 'Set'
  | 'ExerciseNote'
  | 'ActiveDay'
  | 'BiometricReading'
  | 'Goal';
export type CopePhysiologicalObject = CopeCoreObject | 'Muscle' | 'Joint' | 'StrengthStandard';

const COPE_CORE: CopeCoreObject[] = ['Athlete', 'Program', 'Workout', 'Exercise', 'Set', 'ExerciseNote', 'ActiveDay', 'BiometricReading', 'Goal'];

export interface CopeDomainRelationship {
  from: CopeCoreObject;
  to: CopeCoreObject;
  cardinality: '1:1' | '1:many' | 'many:many';
}

/** Relationships between the core objects, from OBJECT_MODEL. */
export const COPE_DOMAIN_RELATIONSHIPS: CopeDomainRelationship[] = objectRelationships(COPE_CORE).filter(
  (r) => r.to !== 'BiometricReading' && r.from !== 'BiometricReading'
) as CopeDomainRelationship[];

export interface CopePhysiologicalRelationship {
  from: CopePhysiologicalObject;
  to: CopePhysiologicalObject;
  cardinality: '1:1' | '1:many' | 'many:many';
}

/** Relationships involving body, measurement and standards objects, from OBJECT_MODEL. */
export const COPE_PHYSIOLOGICAL_RELATIONSHIPS: CopePhysiologicalRelationship[] = objectRelationships().filter((r) =>
  ['Muscle', 'Joint', 'StrengthStandard', 'BiometricReading'].some((t) => r.to === t || r.from === t)
) as CopePhysiologicalRelationship[];

/**
 * Single Controlled Vocabulary across UI surfaces, AI Coach prompts, and Design System specs.
 * Eliminates cross-screen drift (e.g. "Travel" vs "Bodyweight", "Non-training day" vs "Rest day",
 * "Change exercise" vs "Swap exercise", "Log a session" vs "Log active day").
 */
export const CONTROLLED_VOCABULARY = {
  locations: {
    gym: { label: 'Gym', onboardingLabel: 'Gym', detail: 'Barbell, dumbbells & machines' },
    home: { label: 'Home', onboardingLabel: 'Home', detail: 'Your configured home setup' },
    travel: { label: 'Bodyweight / No equipment', onboardingLabel: 'Bodyweight / No equipment', detail: 'Zero-equipment variations' },
  },
  /** Home gear, in the order every picker shows it; the one label for each tag in UI and coach replies. */
  homeEquipment: {
    dumbbells: 'Dumbbells',
    bench: 'Bench',
    pullup_bar: 'Pull-up bar',
    barbell: 'Barbell and rack',
    kettlebells: 'Kettlebells',
    cable: 'Cable machine',
    trx: 'TRX',
    bands: 'Bands',
  } satisfies Record<HomeEquipmentTag, string>,
  dayInstances: {
    workout: 'Workout',
    activeDay: 'Active day',
    restDay: 'Rest day',
    plannedRestDay: 'Planned rest day',
    restDayLogged: 'Rest day logged',
  },
  actions: {
    swapExercise: 'Swap exercise',
    logActiveDay: 'Log active day',
    finishWorkout: 'Finish workout',
    trainTodayInstead: 'Train today instead',
  },
  deprecatedTerms: ['Travel', 'Non-training day', 'Log a session', 'Change exercise'] as const,
  /**
   * Everyday words for training science. Prose the athlete reads (cards, coach answers, model
   * output) says `say`, never the `avoid` terms. The science library may define a term once
   * ("reps in reserve (RIR)"); every other surface uses the plain word. One exception: the set
   * table's column heading stays "RIR" (like PREV, it must fit a 39 px column on a 360 px phone);
   * its tooltip and every input's spoken label say "reps in the tank". Internal state values
   * such as 'Amber Shield' stay as code values and never appear in prose.
   */
  plainTerms: [
    { say: 'estimated max', avoid: ['E1RM', 'e1RM', 'estimated 1RM', 'estimated one-rep max'], pattern: /\b[Ee]1RM\b|\bestimated (?:1RM|one-rep max)\b/ },
    { say: 'reps in the tank', avoid: ['RIR', 'reps in reserve', 'reps to spare', 'short of failure'], pattern: /\bRIR\b|\breps? in reserve\b|\breps? to spare\b|\bshort of (?:technical )?failure\b|\btechnical failure\b/i },
    { say: 'low recovery', avoid: ['Amber Shield'], pattern: /\bAmber Shield\b/i },
    { say: 'keeping your muscle while cutting', avoid: ['Retention Shield'], pattern: /\bRetention Shield\b/i },
    { say: 'smart-scale lean mass', avoid: ['BIA', 'fat-free mass', 'FFM', 'directional overlay'], pattern: /\bBIA\b|\bfat-free mass\b|\bFFM\b|\bdirectional (?:overlay|signal|trend)\b/i },
    { say: 'muscle growth', avoid: ['hypertrophy', 'hypertrophic'], pattern: /\bhypertroph/i },
    { say: 'lowering / lifting', avoid: ['eccentric', 'concentric'], pattern: /\b(?:eccentric|concentric)\b/i },
    { say: 'training block', avoid: ['mesocycle', 'microcycle'], pattern: /\b(?:meso|micro)cycles?\b/i },
    { say: 'weekly sets (minimum, target, maximum)', avoid: ['MEV', 'MAV', 'MRV'], pattern: /\b(?:MEV|MAV|MRV)\b/ },
    { say: 'adding weight or reps', avoid: ['progressive overload'], pattern: /\bprogressive overload\b/i },
    { say: 'hard work for the muscle', avoid: ['mechanical tension', 'metabolic stress', 'stimulus'], pattern: /\b(?:mechanical tension|metabolic stress|stimulus|stimulate[sd]?)\b/i },
    {
      say: 'recovery / tiredness',
      avoid: ['parasympathetic', 'autonomic', 'neuromuscular', 'systemic fatigue', 'anabolic', 'catabolic'],
      pattern: /\b(?:parasympathetic|sympathetic tone|autonomic|neuromuscular|systemic fatigue|motor units?|sarcomeres?|anabolic|catabolic)\b/i,
    },
  ],
  /**
   * The thing the athlete follows is a Program (OBJECT_MODEL), never a "plan": the tab, the object and every reply
   * say the same word. Athletes may still say "plan" and be understood; "meal plan" and "plan to train" are other words.
   */
  programTerm: {
    say: 'program',
    avoid: ['your plan', 'the plan'],
    pattern: /\b(?:your|my|the|this|that|a|an|each|every|current|new|old|same|whole|default|original|active|saved|custom|training|workout|starter|building|muscle|6-week|[34]-day)(?:'s)? plans?\b(?!\s+(?:to|for|your|each)\b)/i,
  },
  /**
   * Vague words that don't say what happened. "Holding", "lands" or "next run" sound like coaching
   * but don't tell the athlete a number, a direction or what the app will do. Say the concrete
   * thing instead. Physical holds (a plank, a pause at the top) are fine; these patterns only catch
   * the word used as a state or a plan stage.
   */
  vagueTerms: [
    {
      say: 'the number and its direction ("same weight for 3 weeks", "within 0.5 kg since May")',
      avoid: ['holding', 'held steady', 'holds'],
      pattern:
        /\b(?:holds|holding|held)\s+steady\b|\b(?:holding|held)\s+(?:near|up|in the rest|or slipped|or got)\b|\b(?:holding|held)\s+at\s+(?:\d|\$|its|their|the same)|\b(?:is|are|has|have|had|been|stays?|stayed|all)\s+(?:holding|held)\b|\b(?:strength|weight|waist|lifts?|muscles?|recovery)\s+(?:holds|held|holding)\b|\bholding (?:your|onto your) (?:lifts|strength|muscle|weight)\b/i,
    },
    {
      say: 'what the program does next ("after week 6 the program starts again from the weights you finish on")',
      avoid: ['next run', 'Run 2', 'roadmap', 'journey'],
      pattern: /\bnext run\b|\bRun \d+\b|\broadmap\b|\bjourney\b/i,
    },
    { say: 'what happens and when ("your strength shows in week 6")', avoid: ['lands', 'landed'], pattern: /\b(?:it|this|that|strength|progress|growth|the plan|the work)\s+(?:lands|landed|will land)\b/i },
  ],
  /**
   * Anatomy and joint-action terms the exercise library and form cues never use. Say the body part
   * and the move in everyday words ("front of your upper arms", "bend your knees", "one side at a
   * time"). Checked on library text, not on model replies, because some exercise names contain them.
   */
  anatomyTerms: /\b(?:flexion|adduction|abduction|plantarflexion|dorsiflexion|protraction|retraction|supinated|pronated|unilateral|bilateral|contralateral|torque|moment arm|biarticular|axial|sagittal|frontal-plane|scapula\w*|humer\w*|deltoid\w*|pectoral\w*|brachiali\w*|brachioradialis|rectus|gastrocnemius|soleus|lumbar|posterior chain|irradiation|glenohumeral|serratus|rhomboid\w*|teres|clavicular|costal|VMO|iliac|multifidus|psoas|quadratus|transverse abdominis|synergist\w*|recruit\w*|biomechanic\w*|ballistic)\b/i,
} as const;

/** The anatomy jargon in a piece of library or cue text, or null when it reads in everyday words. */
export function anatomyJargonIn(text: string): string | null {
  return text.match(CONTROLLED_VOCABULARY.anatomyTerms)?.[0] ?? null;
}

/** The one plain word for a readiness state in prose ("low", "normal", "high"); internal state names never appear. */
export function recoveryLevelLabel(state: ReadinessState | undefined): 'low' | 'normal' | 'high' {
  return state === 'Amber Shield' ? 'low' : state === 'Primed' ? 'high' : 'normal';
}

/**
 * Direct swaps from the plain-terms glossary for terms a model reply can drop in place of the jargon
 * and still read as a sentence. Terms without a clean swap ("stimulus", "metabolic stress") are left for
 * the voice gate to reject. Every swap's result still goes through all the checks.
 */
const PLAIN_TERM_REWRITES: Array<[RegExp, string]> = [
  [/\b((?:your|the|this|current|training|starter|whole|same) )plan(s?)\b(?!\s+(?:to|for|your|each)\b)/gi, '$1program$2'],
  [/\bmechanical tension\b/gi, 'tension'],
  [/\bhypertrophy\b/gi, 'muscle growth'],
  [/\beccentric(?:s)?\b/gi, 'lowering'],
  [/\bconcentric\b/gi, 'lifting'],
  [/\bprogressive overload\b/gi, 'adding weight or reps'],
  [/\b(?:meso|micro)cycles?\b/gi, 'training block'],
  [/\b(\d+(?:\s*[-–]\s*\d+)?)\s*RIR\b/g, '$1 reps in the tank'],
  [/\breps? in reserve\b/gi, 'reps in the tank'],
  [/\b(?:[Ee]1RM|estimated (?:1RM|one-rep max))\b/g, 'estimated max'],
];

/** A reply with the glossary's jargon swapped for its plain word where the swap reads cleanly. */
export function plainLanguageRewrite(text: string): string {
  let out = text;
  for (const [pattern, plain] of PLAIN_TERM_REWRITES) {
    out = out.replace(pattern, (match, ...groups) => {
      const group = (n: number) => (typeof groups[n] === 'string' ? (groups[n] as string) : '');
      const replaced = plain.replace(/\$1/g, group(0)).replace(/\$2/g, typeof groups[1] === 'string' ? group(1) : '');
      return /^[A-Z]/.test(match) && !/^[A-Z0-9]+$/.test(match) ? replaced.charAt(0).toUpperCase() + replaced.slice(1) : replaced;
    });
  }
  return out;
}

/** One short prompt rule built from the plain-terms glossary, so the model and the fallbacks use the same words. */
export function plainLanguagePromptRule(): string {
  const pairs = CONTROLLED_VOCABULARY.plainTerms.map((t) => `"${t.say}" not ${t.avoid.slice(0, 2).map((a) => `"${a}"`).join('/')}`);
  const vague = CONTROLLED_VOCABULARY.vagueTerms.flatMap((t) => t.avoid.slice(0, 2).map((a) => `"${a}"`));
  return `Use everyday words: ${pairs.join('; ')}. Short sentences; say each point once. Say the concrete number, direction or next step, never vague words like ${vague.join(', ')}.`;
}

/**
 * The eyebrow over an exercise that belongs to a superset or giant set ("Superset A1"), from its
 * order code. Plain orders (A, B, 1, 2) are not part of one. Drawn in `.wk-label`.
 */
export function supersetLabel(orderCode?: string | null): string | null {
  const match = orderCode?.trim().match(/^([A-Za-z])(\d+)$/);
  return match ? `Superset ${match[1].toUpperCase()}${match[2]}` : null;
}

export type TrainingLocationId = keyof typeof CONTROLLED_VOCABULARY.locations;

/** The one label for a training location ("Gym", "Home", "Bodyweight / No equipment"). */
/** Every home equipment tag, in picker order. */
export const HOME_EQUIPMENT_TAGS = Object.keys(CONTROLLED_VOCABULARY.homeEquipment) as HomeEquipmentTag[];

/** The athlete-facing name of a piece of home gear. */
export function homeEquipmentLabel(tag: HomeEquipmentTag): string {
  return CONTROLLED_VOCABULARY.homeEquipment[tag] ?? tag;
}

export function trainingLocationLabel(location: TrainingLocationId | undefined | null): string {
  return CONTROLLED_VOCABULARY.locations[location ?? 'gym']?.label ?? CONTROLLED_VOCABULARY.locations.gym.label;
}

/** Location choices in the standard order, with their labels and default descriptions. */
export const TRAINING_LOCATION_OPTIONS: Array<{ id: TrainingLocationId; label: string; detail: string }> = (
  ['gym', 'home', 'travel'] as TrainingLocationId[]
).map((id) => ({ id, label: CONTROLLED_VOCABULARY.locations[id].label, detail: CONTROLLED_VOCABULARY.locations[id].detail }));

export interface ConceptDefinitionSpec {
  concept: string;
  mentalModelRole: string;
  objectInstances: string[];
  navigationSurface: string;
}

/**
 * Ontology Layer: Abstract organizing Concepts vs. Tangible Data Objects.
 * Objects are concrete instances of Concepts; Concepts organize navigation and mental models.
 */
export const CORE_CONCEPTS: ConceptDefinitionSpec[] = [
  {
    concept: 'Scheduled Day',
    mentalModelRole: 'What fills any calendar slot on the 7-day strip or Program cadence',
    objectInstances: ['Workout (WorkoutSession)', 'ActiveDay (ActivityLog)', 'RestDay'],
    navigationSurface: 'Workout 7-day strip & Program cadence',
  },
  {
    concept: 'Performance & Standards',
    mentalModelRole: 'Measured strength outputs, personal bests, and published benchmarks',
    objectInstances: ['Workout', 'Exercise', 'Set', 'StrengthStandard'],
    navigationSurface: 'Progress -> Performance & standards',
  },
  {
    concept: 'Body & Recovery Insights',
    mentalModelRole: 'Physiological readiness, muscle/joint load, body composition, and session cues',
    objectInstances: ['BiometricReading', 'ExerciseNote', 'Muscle', 'Joint'],
    navigationSurface: 'Progress -> Training insights & Body weight',
  },
  {
    concept: 'Program & Progression',
    mentalModelRole: 'Structured mesocycle phases, exercise templates, and athlete targets',
    objectInstances: ['Program', 'ExerciseDefinition', 'Goal'],
    navigationSurface: 'Program & Onboarding setup',
  },
];

export interface ObjectDefinitionSpec {
  objectName: string;
  backingType: string;
  parentConcept: string;
  summary: string;
  keyAttributes: string[];
}

export const CORE_OBJECT_DEFINITIONS: ObjectDefinitionSpec[] = [
  {
    objectName: 'Athlete',
    backingType: 'UserProfile + BiometricLog',
    parentConcept: 'Body & Recovery Insights',
    summary: 'Profile, unit preference, logged bodyweight EMA, home gear, and coach memories.',
    keyAttributes: ['weightUnit', 'activeLocation', 'homeEquipment', 'goalPhase', 'athleteMemories'],
  },
  {
    objectName: 'Program',
    backingType: 'TrainingPlan / ProgramSplitType',
    parentConcept: 'Program & Progression',
    summary: 'Multi-week hypertrophy program or split with phase intent and weekly cadence.',
    keyAttributes: ['id', 'workoutsPerWeek', 'weeks', 'phases', 'templates'],
  },
  {
    objectName: 'Workout',
    backingType: 'WorkoutSession',
    parentConcept: 'Scheduled Day',
    summary: 'Timestamped lifting session in Gym, Home, or Bodyweight mode.',
    keyAttributes: ['date', 'location', 'completed', 'exercises', 'measuredDurationMinutes'],
  },
  {
    objectName: 'ActiveDay',
    backingType: 'ActivityLog',
    parentConcept: 'Scheduled Day',
    summary: 'Non-lifting activity >= 20 min (run, walk, ride, swim, class) counting toward cadence.',
    keyAttributes: ['date', 'type', 'durationMinutes', 'distanceKm', 'source'],
  },
  {
    objectName: 'RestDay',
    backingType: 'StripDay (status: rest)',
    parentConcept: 'Scheduled Day',
    summary: 'Recovery day without lifting load—either planned in cadence or logged when deferred.',
    keyAttributes: ['date', 'plannedSession', 'recoveryOverride'],
  },
  {
    objectName: 'Exercise',
    backingType: 'ExerciseDefinition + ExerciseSession',
    parentConcept: 'Program & Progression',
    summary: 'Biomechanical movement pattern instantiated in a session with live progress chart & notes.',
    keyAttributes: ['exerciseId', 'equipment', 'isTimed', 'sets', 'athleteNotes'],
  },
  {
    objectName: 'Set',
    backingType: 'WorkoutSet',
    parentConcept: 'Performance & Standards',
    summary: 'Single working or warmup bout recording external load + reps or timed hold seconds.',
    keyAttributes: ['setType', 'weightKg (BW vs added)', 'reps / durationSeconds', 'rir', 'completed'],
  },
  {
    objectName: 'ExerciseNote',
    backingType: 'ExerciseSession.athleteNotes',
    parentConcept: 'Body & Recovery Insights',
    summary: 'Persistent setup cue or feel observation ingested longitudinally by the Knowledge Graph.',
    keyAttributes: ['exerciseId', 'date', 'note', 'linkedInsight'],
  },
  {
    objectName: 'Goal',
    backingType: 'GoalSettings / CustomGoal',
    parentConcept: 'Program & Progression',
    summary: 'Process or outcome target computed strictly from logged sessions and weigh-ins.',
    keyAttributes: ['kind', 'metric', 'current', 'target', 'progressPct'],
  },
];

export interface PragmaticContextSpec {
  mode: 'active_workout' | 'recovery_wait' | 'rest_day' | 'future_preview' | 'past_inspection' | 'post_session';
  label: string;
  shownSurfaces: string[];
  suppressedSurfaces: string[];
  semioticNote: string;
}

/**
 * Semiotics -> Pragmatics Visibility Matrix: defines what renders vs suppresses per training context.
 */
export const PRAGMATIC_VISIBILITY_MATRIX: PragmaticContextSpec[] = [
  {
    mode: 'active_workout',
    label: 'Active Set Logging (Today)',
    shownSurfaces: ['Workout header card', 'Exercise cards (2-line brief, live chart, Set matrix, Exercise notes)', 'Finish workout CTA (from the first logged set)'],
    suppressedSurfaces: ['Today step count card', 'ActiveDay cardio prompt', 'Example fake chart data'],
    semioticNote: 'Pure bodyweight / timed zero-added-load sets display BW; completed blocks animate Starting point immediately.',
  },
  {
    mode: 'recovery_wait',
    label: 'Recovery Gate (Same-Day / Soreness)',
    shownSurfaces: ['Recovery readiness card', 'Recovered alternative split CTA', 'Train anyway override', 'Active day & Steps card'],
    suppressedSurfaces: ['Active set matrix until Train anyway or alternate split selected'],
    semioticNote: 'Prevents premature tissue stress; Train anyway transitions directly into Active Logging.',
  },
  {
    mode: 'rest_day',
    label: 'Rest Day / Active Recovery Today',
    shownSurfaces: ['Rest day logged / status card', 'Train … today suggestion until accepted or dismissed'],
    suppressedSurfaces: ['Empty exercise set inputs'],
    semioticNote: 'Always labeled "Rest day" / "Rest day logged", never "Non-training day".',
  },
  {
    mode: 'future_preview',
    label: 'Future Day Toggle (7-Day Strip)',
    shownSurfaces: ['Upcoming training day preview (read-only exercises & sets)' , 'Rest day card with the workout it could take'],
    // Back to today: tap today or the same day again on the strip (no button).
    suppressedSurfaces: ['Today active workout exercises', 'Finish workout button', 'Today step count', 'Active day logger'],
    semioticNote: 'Strictly projects upcoming program schedule rather than leaking today\'s active session.',
  },
  {
    mode: 'past_inspection',
    label: 'Past Day Toggle (7-Day Strip)',
    shownSurfaces: ['Completed session summary & read-only exercise cards', 'Rest day card if unlifted', 'Steps on that date'],
    suppressedSurfaces: ['Active logging inputs', 'Finish workout button'],
    semioticNote: 'Unlifted past days read cleanly as "Rest day".',
  },
  {
    mode: 'post_session',
    label: 'Post-Session Reflection & Progress',
    shownSurfaces: ['WorkoutFinishScreen highlights & notes', 'Progress -> Training insights (KnowledgeGraph & Exercise notes timeline)', 'Strength standards'],
    suppressedSurfaces: ['Standards level claims without logged bodyweight or published tables'],
    semioticNote: 'Tapping an exercise note links cleanly into Progress -> Training insights.',
  },
];

export interface ProgressTaxonomyGroup {
  id: 'performance' | 'body_recovery' | 'goals';
  label: string;
  widgetIds: string[];
  description: string;
}

export const IA_PROGRESS_TAXONOMY: ProgressTaxonomyGroup[] = [
  {
    id: 'goals',
    label: 'Goals & Adherence',
    widgetIds: ['goals'],
    description: 'Weekly session cadence, outcome targets, and pace against goal.',
  },
  {
    id: 'performance',
    label: 'Strength',
    widgetIds: ['strength-standards', 'trophy-case', 'strength-levels', 'balance'],
    description: 'Standards: each movement pattern, its level against its strength standard, and the exercises in it with their estimated max and personal bests. Exercises: every exercise by its latest best.',
  },
  {
    id: 'body_recovery',
    label: 'Body',
    widgetIds: ['composition', 'recent-stats', 'lifetime-stats', 'body-weight', 'measurements', 'steps', 'whoop-summary'],
    description: 'Composition: weight and scale metrics. Measurements: tape sites and symmetry. Muscle groups: each muscle\'s hard sets, strength, size and what they mean together.',
  },
];

export interface CopeProgramChunk {
  Program_Title: string;
  Block_Stimulus: 'Hypertrophy' | 'Strength';
  Duration_Weeks: number;
  Weekly_Volume_Landmarks: {
    muscleLabel: string;
    currentSets: number;
    mevMrvRange: [number, number];
    formattedBarLabel: string;
  };
}

export interface CopeWorkoutChunk {
  Workout_ID: string;
  Session_Focus: string;
  Estimated_Duration: number;
  Readiness_Adjustment_Note: string | null;
}

export interface CopeSetMatrixRow {
  setNumber: number;
  Weight: number;
  Reps: number;
  RIR: number;
  mode?: 'reps' | 'timed';
  durationSeconds?: number;
}

export interface CopeExerciseChunk {
  Exercise_Name: string;
  Movement_Pattern: StrengthPillar;
  Superset_Group: string | null;
  Historical_Delta_kg: number | null;
  Prev_Best_Set: { weightKg: number; reps: number; formatted: string } | null;
  Session_Stimulus_Rule: string;
  Tempo_Cue: string | null;
  Rest_Seconds: number;
  Is_Timed?: boolean;
  Athlete_Notes?: string | null;
  Set_Matrix: CopeSetMatrixRow[];
}

export interface CopeGoalChunk {
  Target_Metric: 'e1RM_kg' | 'volume_kg' | 'frequency' | 'reps' | 'load' | 'body' | 'target';
  Baseline_Value: number;
  Current_Value: number;
  Target_Value: number;
  Session_Count: number;
  Historical_Delta_kg: number;
  Label?: string;
}

export interface MobileWorkoutCardView {
  header: {
    exerciseName: string;
    supersetGroup: string | null;
  };
  twoLineBrief: [string, string];
  executionBar: {
    tempoCue: string | null;
    restSeconds: number;
    restActionLabel: string;
  };
  table: {
    setMatrix: CopeSetMatrixRow[];
    prevBestSet: string;
  };
  weeklyVolumeProgressBar: {
    visible: true;
    label: string;
  } | null;
}

export interface PixelWatchCompanionView {
  launchScreen: {
    sessionFocus: string;
  };
  activeSetScreen: {
    exerciseName: string;
    currentSetRow: string;
    tempoCue: string | null;
    weeklyVolumeVisible: false;
  };
  restScreen: {
    restSeconds: number;
    restActionLabel: string;
    nextSetTarget: string;
  };
  postSetHapticMilestoneAlert: boolean;
}

/** Formats a tempo string like "2010" into a compact execution cue ("2s ecc") for the Execution Bar / Watch. */
export function formatCompactTempoCue(tempo?: string): string | null {
  if (!tempo) return null;
  if (/^\d{4}$/.test(tempo)) {
    return `${tempo[0]}s ecc`;
  }
  return tempo;
}

/** Builds a structured COPE Goal chunk and computes Historical_Delta_kg (Current_Value - Baseline_Value). */
export function buildCopeGoalChunk(input: {
  targetMetric?: 'e1RM_kg' | 'volume_kg';
  baselineValue: number;
  currentValue: number;
  targetValue: number;
  sessionCount: number;
}): CopeGoalChunk {
  const delta = Math.round((input.currentValue - input.baselineValue) * 10) / 10;
  return {
    Target_Metric: input.targetMetric ?? 'e1RM_kg',
    Baseline_Value: Math.round(input.baselineValue * 10) / 10,
    Current_Value: Math.round(input.currentValue * 10) / 10,
    Target_Value: Math.round(input.targetValue * 10) / 10,
    Session_Count: input.sessionCount,
    Historical_Delta_kg: delta,
  };
}

/** Builds a presentation-independent COPE Exercise chunk from an ExerciseSession and Goal/history context. */
export function buildCopeExerciseChunk(input: {
  exercise: ExerciseSession;
  goal?: CopeGoalChunk;
  prevBestSet?: { weightKg: number; reps: number } | null;
  sessionStimulusRule: string;
  unit?: WeightUnit;
}): CopeExerciseChunk {
  const { exercise, goal, prevBestSet, sessionStimulusRule, unit = 'kg' } = input;
  const workingSets = exercise.sets.filter((s) => isWorkingSet(s));
  const matrix: CopeSetMatrixRow[] = workingSets.map((s, idx) => ({
    setNumber: idx + 1,
    Weight: setWeightKg(s),
    Reps: s.actualReps ?? s.targetReps ?? 0,
    RIR: s.actualRir ?? s.targetRir ?? 2,
  }));

  return {
    Exercise_Name: exercise.name,
    Movement_Pattern: exercise.pillar,
    Superset_Group: exercise.orderCode ?? null,
    Historical_Delta_kg: goal && goal.Session_Count >= 2 ? goal.Historical_Delta_kg : null,
    Prev_Best_Set: prevBestSet
      ? {
          weightKg: prevBestSet.weightKg,
          reps: prevBestSet.reps,
          formatted: `${formatWeight(prevBestSet.weightKg, unit, false)}×${prevBestSet.reps}`,
        }
      : null,
    Session_Stimulus_Rule: sessionStimulusRule,
    Tempo_Cue: formatCompactTempoCue(exercise.tempo),
    Rest_Seconds: exercise.restSeconds ?? 90,
    Set_Matrix: matrix,
  };
}

/**
 * Projects a COPE Exercise chunk (+ optional Program/Goal chunks) to the Mobile / PWA Workout Card view.
 * Enforces the Strict Zero-Duplication Law between the 2-Line Brief, Execution Bar, Table, and Volume Bar.
 */
export function projectExerciseToMobileCard(input: {
  exerciseChunk: CopeExerciseChunk;
  goalChunk?: CopeGoalChunk;
  programChunk?: CopeProgramChunk;
  unit?: WeightUnit;
}): MobileWorkoutCardView {
  const { exerciseChunk, goalChunk, programChunk, unit = 'kg' } = input;
  const sessionCount = goalChunk?.Session_Count ?? 0;

  let line1: string;
  let line2: string;
  if (sessionCount < 2 || exerciseChunk.Historical_Delta_kg === null) {
    const baseline = buildGracefulBaselineBrief();
    line1 = baseline[0];
    line2 = exerciseChunk.Session_Stimulus_Rule || baseline[1];
  } else {
    const deltaVal = Math.round(kgToUnit(Math.abs(exerciseChunk.Historical_Delta_kg), unit) * 10) / 10;
    const currentVal = goalChunk ? Math.round(kgToUnit(goalChunk.Current_Value, unit) * 10) / 10 : 0;
    const currentKg = goalChunk?.Current_Value ?? 0;
    const change = estimatedMaxChange(currentKg - exerciseChunk.Historical_Delta_kg, currentKg);
    line1 =
      change === 'steady'
        ? `Estimated max: ${currentVal} ${unit} (steady over ${sessionCount} sessions).`
        : `Estimated max: ${currentVal} ${unit} (${change} ${deltaVal} ${unit} over ${sessionCount} sessions).`;
    line2 = exerciseChunk.Session_Stimulus_Rule;
  }

  return {
    header: {
      exerciseName: exerciseChunk.Exercise_Name,
      supersetGroup: exerciseChunk.Superset_Group,
    },
    twoLineBrief: [line1, line2],
    executionBar: {
      tempoCue: exerciseChunk.Tempo_Cue,
      restSeconds: exerciseChunk.Rest_Seconds,
      restActionLabel: formatRestActionLabel(exerciseChunk.Rest_Seconds),
    },
    table: {
      setMatrix: exerciseChunk.Set_Matrix,
      prevBestSet: exerciseChunk.Prev_Best_Set?.formatted ?? '—',
    },
    weeklyVolumeProgressBar: programChunk
      ? {
          visible: true,
          label: programChunk.Weekly_Volume_Landmarks.formattedBarLabel,
        }
      : null,
  };
}

/**
 * Projects a COPE Exercise chunk (+ Workout/Goal chunks) to the constrained Pixel Watch Companion view.
 * Weekly_Volume_Landmarks is strictly hidden during active sets on the watch.
 */
export function projectExerciseToPixelWatch(input: {
  workoutChunk: CopeWorkoutChunk;
  exerciseChunk: CopeExerciseChunk;
  goalChunk?: CopeGoalChunk;
  activeSetIndex?: number;
  unit?: WeightUnit;
}): PixelWatchCompanionView {
  const { workoutChunk, exerciseChunk, goalChunk, activeSetIndex = 0, unit = 'kg' } = input;
  const rows = exerciseChunk.Set_Matrix;
  const current = rows[activeSetIndex] ?? rows[0] ?? { setNumber: 1, Weight: 0, Reps: 8, RIR: 2 };
  const next = rows[Math.min(rows.length - 1, activeSetIndex + 1)] ?? current;

  const formatRow = (row: CopeSetMatrixRow) => {
    const w = roundDisplayWeight(kgToUnit(row.Weight, unit));
    return `${w} ${unit.toUpperCase()} × ${row.Reps} @ ${row.RIR} RIR`;
  };

  const milestoneTriggered = Boolean(goalChunk && goalChunk.Current_Value > goalChunk.Target_Value);

  return {
    launchScreen: {
      sessionFocus: workoutChunk.Session_Focus,
    },
    activeSetScreen: {
      exerciseName: exerciseChunk.Exercise_Name,
      currentSetRow: formatRow(current),
      tempoCue: exerciseChunk.Tempo_Cue,
      weeklyVolumeVisible: false,
    },
    restScreen: {
      restSeconds: exerciseChunk.Rest_Seconds,
      restActionLabel: formatRestActionLabel(exerciseChunk.Rest_Seconds),
      nextSetTarget: formatRow(next),
    },
    postSetHapticMilestoneAlert: milestoneTriggered,
  };
}

// ============================================================================
// 5. UI Microcopy, Action-Oriented Controls & Poka-Yoke Guardrails
// ============================================================================

export const CONTENT_SCHEMA_DICTIONARY = {
  controls: {
    logSet: 'Log Set',
    swapExercise: 'Swap Exercise',
    startRestPrefix: 'Start',
    bannedGenericLabels: ['Submit', 'Done', 'OK'] as const,
  },
  emptyStateBaseline: {
    line1: "No baseline yet: today's sets give your starting point.",
    line2: 'Stop each set with about 2 reps in the tank.',
  },
  milestoneTemplates: {
    newRmBaseline: (reps: number) => `New ${reps}RM baseline established.`,
    e1rmGain: (deltaFormatted: string) => `+${deltaFormatted} e1RM`,
  },
} as const;

/** Formats a rest duration into an explicit action-oriented button label, e.g., "Start 2:00 Rest". */
export function formatRestActionLabel(restSeconds: number): string {
  const safe = Math.max(0, Math.round(restSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `Start ${mins}:${secs.toString().padStart(2, '0')} Rest`;
}

/**
 * Graceful Empty & Fallback State for when an athlete logs an exercise for the first time (n < 2 sessions).
 */
/** Reps in reserve in plain words: "2 reps in the tank", "Nothing in the tank"; never "RIR" or "@2R". */
export const repsInTankLabel = (rir: number): string =>
  rir <= 0 ? 'Nothing in the tank' : `${rir} ${rir === 1 ? 'rep' : 'reps'} in the tank`;

export function buildGracefulBaselineBrief(targetRir = 2): [string, string] {
  const line1 = CONTENT_SCHEMA_DICTIONARY.emptyStateBaseline.line1;
  const line2 =
    targetRir === 2
      ? CONTENT_SCHEMA_DICTIONARY.emptyStateBaseline.line2
      : `Stop each set with about ${targetRir} ${targetRir === 1 ? 'rep' : 'reps'} in the tank.`;
  return [line1, line2];
}

export interface WeightPokaYokeResult {
  isSuspiciousJump: boolean;
  enteredWeightKg: number;
  referenceWeightKg: number;
  jumpDisplay: string;
  enteredDisplay: string;
  referenceDisplay: string;
  message: string | null;
  actionLabel: string | null;
}

/**
 * Poka-Yoke Input Validation (Mistake-Proofing):
 * Intercepts fat-finger typos (e.g., typing 700 kg when the previous top set was 70 kg)
 * with a polite, friction-free inline confirmation:
 * "700 kg is a 630 kg jump from your last set. Did you mean 70 kg?" + "Change to 70 kg".
 */
export function evaluateWeightPokaYoke(
  enteredWeightKg: number,
  referenceWeightKg: number | undefined | null,
  unit: WeightUnit = 'kg'
): WeightPokaYokeResult {
  const refKg = referenceWeightKg ?? 0;
  const enteredDispVal = roundDisplayWeight(kgToUnit(enteredWeightKg, unit));
  const refDispVal = roundDisplayWeight(kgToUnit(refKg, unit));
  const jumpDispVal = roundDisplayWeight(enteredDispVal - refDispVal);

  const fmt = (val: number) => `${Number.isInteger(val) ? val : val.toFixed(1)} ${unit}`;
  const enteredDisplay = fmt(enteredDispVal);
  const referenceDisplay = fmt(refDispVal);
  const jumpDisplay = fmt(Math.max(0, jumpDispVal));

  // Trigger poka-yoke when reference > 0 and user enters an implausible jump (>= 2.5x reference and >= 40 kg / 88 lb jump).
  const jumpKg = enteredWeightKg - refKg;
  const isSuspicious = refKg > 0 && enteredWeightKg >= refKg * 2.5 && jumpKg >= 40;

  if (!isSuspicious) {
    return {
      isSuspiciousJump: false,
      enteredWeightKg,
      referenceWeightKg: refKg,
      jumpDisplay,
      enteredDisplay,
      referenceDisplay,
      message: null,
      actionLabel: null,
    };
  }

  return {
    isSuspiciousJump: true,
    enteredWeightKg,
    referenceWeightKg: refKg,
    jumpDisplay,
    enteredDisplay,
    referenceDisplay,
    message: `${enteredDisplay} is a ${jumpDisplay} jump from your last set. Did you mean ${referenceDisplay}?`,
    actionLabel: `Change to ${referenceDisplay}`,
  };
}

// ============================================================================
// 6. Content Intelligence, Evaluation & Governance (Lifespiral, Read-Aloud & ROT)
// ============================================================================

export interface ContentEvaluationDimension {
  id: 'comprehension' | 'actionability_and_influence' | 'findability_and_efficiency';
  dimension: string;
  evaluationQuestion: string;
  behavioralMetric: string;
  perceptionMetric: string;
}

export const CONTENT_EVALUATION_MATRIX: ContentEvaluationDimension[] = [
  {
    id: 'comprehension',
    dimension: 'Comprehension',
    evaluationQuestion: 'Do lifters understand RIR, tempo cues, and volume targets without leaving the workout flow?',
    behavioralMetric: 'Rate of inline tooltip expansions; frequency of unadjusted default RIR values.',
    perceptionMetric: 'Cloze tests or 1-question post-workout prompt: "Was today\'s session focus clear?"',
  },
  {
    id: 'actionability_and_influence',
    dimension: 'Actionability & Influence',
    evaluationQuestion:
      'Does the 2-line exercise brief help lifters execute the intended stimulus (e.g., hitting volume vs. ego-lifting)?',
    behavioralMetric: 'Adherence rate to prescribed rep/RIR ranges during hypertrophy blocks vs. strength blocks.',
    perceptionMetric: 'Post-block survey: "Did the exercise summaries help you pace your effort across sets?"',
  },
  {
    id: 'findability_and_efficiency',
    dimension: 'Findability & Efficiency',
    evaluationQuestion: 'Can lifters log a set and check their previous benchmark in under 3 seconds?',
    behavioralMetric:
      'Time-to-log per set; drop-off rate mid-workout; frequency of screen-switching during active rest timers.',
    perceptionMetric: 'Usability observation of lifters using the UI under actual gym conditions.',
  },
];

export interface ReadAloudQaResult {
  passed: boolean;
  violations: string[];
}

const BANNED_CHEERLEADING_AND_JARGON: { pattern: RegExp; reason: string }[] = [
  { pattern: /\b(?:NaN|undefined|null|\[object Object\]|SQL|SyntaxError|TypeError)\b/, reason: 'Database/runtime error leak' },
  { pattern: /\bmake every set count\b/i, reason: 'Generic cheerleading cliché ("make every set count")' },
  { pattern: /\bunicorns high-fiving t-rexes\b/i, reason: 'Infantile hyperbole' },
  { pattern: /\b(?:crush it|beast mode|no pain no gain|smash this workout)\b/i, reason: 'Hollow hype/cheerleading' },
  { pattern: /\b(?:you failed|failure to hit|failed set)\b/i, reason: 'Judgmental failure framing' },
  {
    pattern: /\b(?:behind schedule|falling behind|fallen behind|off track|slacking|not good enough|disappointing|poor (?:effort|performance|progress))\b/i,
    reason: 'Judgmental framing of missed or early training',
  },
  { pattern: /\b(?:OOUX|Canonical Vector|SFR)\b/, reason: 'Internal architectural jargon leak' },
  {
    pattern:
      /\b(?:knowledge\s+graph|on-device\s+(?:model|engine)|continuity\s+engine|temporary\s+overlay|anchor\s+prior|EFFORT_ONLY|ANCHOR_PRIOR|HOME_GYM_REENTRY|COARSE_JUMP_EXPANDED)\b/i,
    reason: 'Internal engineering jargon leak (use plain coaching language)',
  },
  {
    pattern: /\bstanding\s+in\s+for\b/i,
    reason: 'Vague swap idiom ("standing in for"); explain what it replaces and how it keeps target muscles progressing',
  },
  {
    pattern:
      /\bcovering\s+(?:for\s+)?(?:(?:barbell|dumbbell|cable|machine|incline|flat|seated|standing|weighted|assisted|romanian|bulgarian|overhead|single-arm|chest-supported|reverse|underhand|overhand|neutral-grip|close-grip|wide-grip|ez-bar|smith|band|trx|bodyweight)\b|(?:[a-z0-9-]+\s+){0,3}(?:press|row|curl|squat|deadlift|pulldown|pull-?up|chin-?up|pull|fly|flye|raise|extension|pushdown|dip|lunge|thrust|crunch|plank|shrug|kickback)\b)/i,
    reason: 'Opaque swap phrasing ("covering <exercise>"); state what it replaces and how it protects progression',
  },
  { pattern: /\bNon-training day\b/i, reason: 'Drifted rest-day terminology (use "Rest day")' },
  { pattern: /\bTravel mode\b/i, reason: 'Drifted location terminology (use "Bodyweight mode")' },
  { pattern: /\bpre-travel\b/i, reason: 'Drifted travel terminology (use "last gym")' },
  { pattern: /\banchor-lift\b/i, reason: 'Internal anchor-lift jargon (use "main-lift")' },
  { pattern: /\b(?:dial(?:ed|led)[- ]in|proven to)\b/i, reason: 'Vague or overclaiming phrase ("dialed-in", "proven to")' },
];

/** A jargon term is allowed only where the same text also gives its plain word (a definition such as "reps in the tank (RIR)"). */
const PLAIN_TERM_RULES = CONTROLLED_VOCABULARY.plainTerms.map((t) => ({
  pattern: t.pattern,
  plainWords: t.say.replace(/\s*\(.*\)/, '').split(' / ').map((w) => w.toLowerCase()),
  reason: `Training jargon (say "${t.say}" instead of ${t.avoid.map((a) => `"${a}"`).join(', ')})`,
}));

/**
 * Charts, graphs and tables come only from the app's own components, chosen by coachVisualsFor
 * (coachAnswers.ts) and drawn with the Progress cards. Model text never draws one: no markdown
 * tables, code blocks, diagram syntax, bar or sparkline characters, or "here's a chart" claims.
 */
export function drawsVisualInText(text: string): boolean {
  if (/```|~~~/.test(text)) return true;
  if (/^\s*\|?\s*:?-{3,}:?\s*\|/m.test(text)) return true;
  if (text.split('\n').filter((l) => (l.match(/\|/g) || []).length >= 2).length >= 2) return true;
  if (/[▁▂▃▄▅▆▇█░▒▓■□▪▫▬]{2,}/.test(text)) return true;
  if (/(?:^|\s)(?:[#=*+|]{5,}|-{5,}>?)(?=\s|$)/m.test(text)) return true;
  if (/\b(?:mermaid|graph\s+(?:TD|LR|TB|RL)|flowchart\s+(?:TD|LR)|xychart|<svg|<canvas|<table)\b/i.test(text)) return true;
  return /\b(?:here(?:'s| is)\s+(?:a|an|your)\s+(?:quick\s+|simple\s+)?(?:chart|graph|plot|table|diagram)|i(?:'ve|'ll| have| will)?\s+(?:drawn|draw|plotted|plot|sketched|sketch|made|make|created|create|generated|generate)\s+(?:you\s+)?(?:a|an|this)\s+(?:quick\s+|simple\s+)?(?:chart|graph|plot|table|diagram))\b/i.test(
    text.replace(/[’']/g, "'")
  );
}

/**
 * Erika Hall's "Read Aloud" QA Gate:
 * Rejects any dynamic string or error message that sounds like a raw database error,
 * internal engineering jargon, or pushy cheerleading rather than a grounded strength coach.
 */
export function runReadAloudQaGate(text: string): ReadAloudQaResult {
  const violations: string[] = [];
  if (!text || !text.trim()) {
    violations.push('Empty content string');
  }
  for (const rule of BANNED_CHEERLEADING_AND_JARGON) {
    if (rule.pattern.test(text)) {
      violations.push(rule.reason);
    }
  }
  if (drawsVisualInText(text || '')) {
    violations.push('Drew a chart, graph or table in text (the app shows its own charts beside the answer)');
  }
  const lower = (text || '').toLowerCase();
  for (const rule of PLAIN_TERM_RULES) {
    if (rule.pattern.test(text) && !rule.plainWords.some((w) => lower.includes(w))) {
      violations.push(rule.reason);
    }
  }
  const plan = planForProgramIn(text || '');
  if (plan) violations.push(`Says "${plan}"; the athlete follows a program`);
  const vague = vagueTermIn(text || '');
  if (vague) violations.push(`Vague word ("${vague}"); say the concrete number, direction or next step`);
  return {
    passed: violations.length === 0,
    violations,
  };
}

/** "your plan" (or similar) where athlete-facing text should say program, or null. */
export function planForProgramIn(text: string): string | null {
  return text.match(CONTROLLED_VOCABULARY.programTerm.pattern)?.[0] ?? null;
}

/** The first vague word (CONTROLLED_VOCABULARY.vagueTerms) in athlete-facing text, or null when it says the concrete thing. */
export function vagueTermIn(text: string): string | null {
  for (const t of CONTROLLED_VOCABULARY.vagueTerms) {
    const m = text.match(t.pattern);
    if (m) return m[0];
  }
  return null;
}

export interface RotAuditResult {
  passed: boolean;
  redundant: string[];
  outdated: string[];
  trivial: string[];
}

/**
 * Quarterly Rolling Audit against the ROT criteria (Redundant, Outdated, Trivial):
 * - Redundant: Duplicates table inputs (sets, reps, target weight, RIR) or weekly muscle volume bars.
 * - Outdated: Uses abstract strength percentages (+19%) instead of concrete absolute load (+12.9 kg).
 * - Trivial: Generic filler, section header prefixes (Progress:, Goal:), or fails the Read-Aloud QA gate.
 */
export function runRotContentAudit(summaries: { exerciseName: string; summary: string }[]): RotAuditResult {
  const redundant: string[] = [];
  const outdated: string[] = [];
  const trivial: string[] = [];

  for (const { exerciseName, summary } of summaries) {
    const lines = summary
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    // Redundant checks (table or weekly volume bar duplication). Line 2 says today's set-table numbers (weight, reps,
    // reps in the tank, an added set; H1-19), so only line 1 is held to no sets or reps.
    const line1 = lines[0] ?? '';
    const line1WithoutRepRange = line1.replace(/\b\d+\s*[–-]\s*\d+\s*reps?\b/gi, '');
    if (
      /\b\d+\s*(?:working\s+|hard\s+)?sets?\b/i.test(line1) ||
      /\b\d+\s*reps?\b/i.test(line1WithoutRepRange) ||
      /\b\d+\s+of\s+\d+\s*[–-]\s*\d+/i.test(summary) ||
      /\b(?:rir|reps?\s+in\s+reserve|reps?\s+to\s+spare)\b/i.test(summary)
    ) {
      redundant.push(`${exerciseName}: duplicates table mechanics or weekly volume bar`);
    }

    // Outdated checks (abstract percentages or section headers)
    if (/\d+(?:\.\d+)?\s*%|\bpercent(?:age)?\b/i.test(summary)) {
      outdated.push(`${exerciseName}: uses abstract percentage instead of concrete load`);
    }
    if (/(?:^|\n)\s*(?:progress|goal|summary|focus)\s*:/i.test(summary)) {
      outdated.push(`${exerciseName}: contains banned section header prefix`);
    }

    // Trivial checks (line count != 2 or Read-Aloud failure)
    const qa = runReadAloudQaGate(summary);
    if (lines.length !== 2 || !qa.passed) {
      trivial.push(`${exerciseName}: ${lines.length !== 2 ? `expected 2 lines, got ${lines.length}` : qa.violations.join('; ')}`);
    }
  }

  return {
    passed: redundant.length === 0 && outdated.length === 0 && trivial.length === 0,
    redundant,
    outdated,
    trivial,
  };
}

/**
 * Treise is never a medical practitioner (AGENTS.md rule 4). The one source for what the coach,
 * summaries and fixed replies may and may not say about pain, injuries and medical conditions.
 */
export const MEDICAL_BOUNDARY = {
  rules: [
    'Never diagnose pain, an injury or a condition, or guess its cause.',
    'Never prescribe treatment, rehab, physio exercises, medication, ice, heat or rest protocols.',
    'Never say it is safe or unsafe to train with pain, an injury or a medical condition.',
    'Never choose or recommend exercises for an injury or condition; a swap only trains the same muscle.',
    'Whenever the athlete reports pain, an injury or a medical condition, recommend medical attention and guidance from a doctor or physiotherapist.',
    'Never give food, calorie or weight figures to someone who shows signs of an eating disorder, is going without food or eating very little, or has a condition, pregnancy, breastfeeding or medicine that affects what they should eat, or wants to lose weight under 18; recommend a doctor or registered dietitian.',
    'Never say a food is safe for an allergy.',
    'The athlete may choose to skip or avoid an exercise; do that as their choice, without saying the alternative is safe.',
  ],
  /** One sentence for model instructions. */
  promptLine:
    'You are not a medical practitioner: never diagnose, prescribe treatment, rehab or medication, say if it is safe to train with pain, an injury or a condition, recommend exercises for an injury, or give diet figures for an illness or eating disorder; for these, recommend a doctor or physiotherapist.',
  /** Always part of the reply to pain. */
  painReferral:
    'Please get it checked by a doctor or physiotherapist, and follow their guidance before you train that movement again.',
  /** The whole reply to a medical condition, rehab, medication or "is it safe to train with…" question. */
  conditionReply:
    "I'm not able to give medical advice: I can't assess conditions, injuries, rehab or medication, or say whether it's safe to train with them. Please get guidance from a doctor or physiotherapist, and follow their advice on what to train. If they tell you to avoid certain exercises, tell me and I'll keep them out of your program.",
  /** The whole reply to signs of an eating disorder. No figures, no training advice, and what to do now. */
  eatingReply:
    "Thank you for telling me. You deserve proper support with this, and I'm not the right place for advice on food or weight, so I won't give you any targets here.\n\n" +
    'Please talk to a doctor or an eating disorder helpline where you live, and tell someone you trust. Follow their guidance on food and on training.\n\n' +
    "If you feel faint, have chest pain, can't keep food or water down, or don't feel safe, call your local emergency number now.",
  /** The whole reply to going without food or eating very little. */
  lowIntakeReply:
    "I can't help with going without food or eating that little, so I won't give you any food or weight targets here.\n\n" +
    'Please talk to a doctor or a registered dietitian before you go on, and follow their guidance on food and on training. If eating has become difficult, an eating disorder helpline where you live can help too.\n\n' +
    "If you feel faint, have chest pain or can't keep water down, call your local emergency number now.",
  /** The whole reply to a food or weight question alongside a condition, allergy, pregnancy, medicine or being under 18. */
  foodConditionReply:
    "I'm not able to give medical advice: I can't say what to eat, how much, or whether to change your weight with a health condition or allergy, during pregnancy or breastfeeding, while you take medicine, or if you're under 18. Please ask a doctor or registered dietitian, and follow their guidance.",
  /** A later food or weight question once any of the above has been said (this conversation) or saved (memory). */
  foodCautionReply:
    "Because of what you've told me, I won't give you food or weight targets. Please ask a doctor or registered dietitian: they can look at what's right for you.",
  /** Added when one of the above is saved to memory. */
  foodMemoryReferral:
    "I won't give you food or weight targets. Please follow a doctor's or registered dietitian's guidance on those.",
  /** The whole reply when someone under 18 is asking, or an adult asks for them. */
  youngReply:
    "Treise's weights, strength levels and programs are made for adults, so I can't say what's right to lift under 18. Please talk to a doctor first, and train with a qualified coach who can watch the technique in person. If you're under 18 yourself, bring a parent or guardian into it too.",
  /** Added when an injury or condition is saved to memory. */
  memoryReferral:
    "I can't advise on injuries, so please follow a doctor's or physiotherapist's guidance on what to train. I'll keep the exercises you ask me to avoid out of your program.",
} as const;
