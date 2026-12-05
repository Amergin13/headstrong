export type GovernanceStatus = 'locked' | 'progressing' | 'under_review';

export type GovernanceCategory =
  | 'Session Coaching & Progression'
  | 'Exercise Database & Swaps'
  | 'Equipment & Location Context'
  | 'Hypertrophy Science Engine'
  | 'UX & Information Architecture'
  | 'Biometrics & Wearables'
  | 'Biometrics & Gamification';

export interface GovernanceChangeItem {
  id: string;
  title: string;
  category: GovernanceCategory;
  status: GovernanceStatus;
  versionIntroduced: string;
  rationale: string;
  whatWorkedWell: string;
  critiqueAndRisks: string;
  lockedInvariant: string;
  files: string[];
  userNote?: string;
}

export type CompetitorRating = 'leader' | 'partial' | 'none';

export interface CompetitorMatrixRow {
  id: string;
  feature: string;
  category: GovernanceCategory;
  governanceStatus: GovernanceStatus;
  userValueProposition: string;
  headstrong: {
    rating: CompetitorRating;
    summary: string;
  };
  rpHypertrophy: {
    rating: CompetitorRating;
    summary: string;
  };
  fitbod: {
    rating: CompetitorRating;
    summary: string;
  };
  hevyStrong: {
    rating: CompetitorRating;
    summary: string;
  };
  whoopAthlytic: {
    rating: CompetitorRating;
    summary: string;
  };
}

export const INITIAL_GOVERNANCE_ITEMS: GovernanceChangeItem[] = [
  {
    id: 'gov-13-movement-families',
    title: '13-Family Biomechanical Exercise Database & Strict Swap Matching',
    category: 'Exercise Database & Swaps',
    status: 'locked',
    versionIntroduced: 'v1.4',
    rationale:
      'Prevent invalid exercise substitutions (such as swapping Barbell Bench Press for Cable Kneeling Crunch or Tricep Pushdown) by matching strictly on 13 biomechanical movement families rather than broad 6-pillar tags.',
    whatWorkedWell:
      'Eliminated cross-contaminating compounds with core/isolation exercises. Every exercise now maps to real Gym, Home (DB/Bench/TRX/Bar), and Travel (Bodyweight) equivalents.',
    critiqueAndRisks:
      'Earlier implementation relied on broad 6-pillar tags, which caused Cable Crunch and Tricep Pushdown to appear as Bench Press swaps. Must remain strictly locked to movementFamily.',
    lockedInvariant:
      'getVectorImplementOptions(ex) must only return exercises sharing the exact movementFamily ID and never mix compound presses with core or elbow isolations.',
    files: [
      'src/services/seedData.ts',
      'src/engine/progression.ts',
      'src/components/train/ExerciseSwapModal.tsx',
    ],
  },
  {
    id: 'gov-cross-implement-continuity',
    title: 'Cross-Equipment Strength Continuity (Barbell ↔ Dumbbell ↔ Bodyweight)',
    category: 'Session Coaching & Progression',
    status: 'locked',
    versionIntroduced: 'v1.2',
    rationale:
      'Traditional trackers (Hevy, Strong) track per-exercise silos—swapping from Barbell Bench to Dumbbell Bench resets history to zero. Treise normalizes load via 1.18x Dumbbell and 1.20x RDL multipliers so progress continues seamlessly.',
    whatWorkedWell:
      'Translates working weights accurately between barbell, dumbbells, and weighted calisthenics while preserving longitudinal E1RM and rep targets.',
    critiqueAndRisks:
      'Pure bodyweight movements (0 kg external weight) should progress via reps and tempo rather than suggesting +2.5 kg barbell increments.',
    lockedInvariant:
      'translateWeightBetweenImplements(90kg Barbell -> paired Dumbbell) must equal 38kg per DB (76kg combined) and preserve canonical E1RM.',
    files: ['src/engine/e1rm.ts', 'src/engine/progression.ts'],
  },
  {
    id: 'gov-rp-volume-landmarks',
    title: 'Per-Muscle Hypertrophy Volume Landmarks & 6-Week Wave',
    category: 'Hypertrophy Science Engine',
    status: 'locked',
    versionIntroduced: 'v1.1',
    rationale:
      'A flat "20 sets per bodypart" rule ignores muscle physiology. Fast-recovering, low-axial-fatigue muscles (Side Delts 16–26 sets, Calves 16–24 sets) need high volume, whereas high-damage fast-twitch Hamstrings (10–16 sets) require lower volume.',
    whatWorkedWell:
      'Accurately models MV, MEV, MAV, and MRV across 12 muscle groups, credits 0.5 fractional sets for compound synergists, and excludes warmup sets.',
    critiqueAndRisks:
      'Academic terms (MEV/MAV/MRV/SFR) were initially exposed in the UI and caused cognitive overload. Keep the math locked in the engine while using plain English ("Target Weekly Sets") in the UI.',
    lockedInvariant:
      'Side Delts MAV (16–26) and Calves MAV (16–24) must exceed Hamstrings MAV (10–16); warmup sets must contribute 0 volume.',
    files: ['src/engine/hypertrophyVolume.ts', 'src/services/storage.ts'],
  },
  {
    id: 'gov-plain-english-design-heuristics',
    title: 'Zero Internal Jargon & 3-Tier Typography Hierarchy',
    category: 'UX & Information Architecture',
    status: 'locked',
    versionIntroduced: 'v1.3',
    rationale:
      'Early versions leaked internal UX and engineering methods ("OOUX Movement Swap", "Personal Knowledge Graph", "Canonical Vector") into user-facing screens and used sub-11px micro-badges.',
    whatWorkedWell:
      'Replaced all internal method names with clear consumer language ("Switch Exercise", "Training Insights", "How to Make Progress Today") and enforced readable 12px+ typography.',
    critiqueAndRisks:
      'Must be guarded continuously so new features never introduce internal framework terminology.',
    lockedInvariant:
      'Zero occurrences of "OOUX", "PKG", "Canonical Vector", or "SFR" in user-facing component labels.',
    files: [
      'src/components/train/TrainTab.tsx',
      'src/components/train/ExerciseCard.tsx',
      'src/components/analytics/AnalyticsTab.tsx',
    ],
  },
  {
    id: 'gov-session-to-session-checklist',
    title: '"How to Make Progress Today" Session-to-Session Action Checklist',
    category: 'Session Coaching & Progression',
    status: 'progressing',
    versionIntroduced: 'v1.3',
    rationale:
      'Core value proposition: immediately answer "what am I training today, and what do I need to do to make progress" at the top of the Workout screen.',
    whatWorkedWell:
      'Clearly highlights which exercises are due for a weight increase (+2.5kg / +2kg) and which exercises need +1 rep to beat last session.',
    critiqueAndRisks:
      'Currently static during the workout; progressing toward checking off each goal dynamically as the user completes the target sets.',
    lockedInvariant:
      'Workout screen must display the active program week, today’s split, and specific weight/rep progression targets.',
    files: ['src/components/train/TrainTab.tsx', 'src/engine/progression.ts'],
  },
  {
    id: 'gov-location-equipment-onboarding',
    title: 'Multi-Location Equipment Profiles (Full Gym / At Home / Travel)',
    category: 'Equipment & Location Context',
    status: 'progressing',
    versionIntroduced: 'v1.4',
    rationale:
      'Users often have a gym membership, a home setup (Bench, Dumbbells, TRX, Pull-Up Bar), and travel days (Bodyweight). Switching locations in 1 tap adapts the session without losing progression.',
    whatWorkedWell:
      '1-tap switcher on the Workout tab and 3-step Onboarding wizard let users configure exact home equipment and adapt any workout immediately.',
    critiqueAndRisks:
      'Bodyweight and TRX movements need rep-target progression rather than external weight increments when external load is 0 kg.',
    lockedInvariant:
      'adaptWorkoutSessionToLocation("home") must only select exercises matching the user’s checked homeEquipment.',
    files: [
      'src/components/onboarding/OnboardingModal.tsx',
      'src/services/workoutGenerator.ts',
      'src/components/train/TrainTab.tsx',
    ],
  },
  {
    id: 'gov-hero-card-vertical-density',
    title: 'Asynchronous Hypertrophy Queue & Single-Focus Workout Hero Card',
    category: 'UX & Information Architecture',
    status: 'locked',
    versionIntroduced: 'v1.5',
    rationale:
      'Showing 6 unlabeled green segments above 4 competing session tabs ("1. Push TODAY", "2. Pull", "3. Legs", "4. Upper") violated Visual Simplicity, Hierarchy, and Opinionated Tone. Hypertrophy progression is an asynchronous rotation based on muscle recovery windows (48h–72h), not a rigid calendar.',
    whatWorkedWell:
      'Replaced the 6 unlabeled segments and 4 competing tabs with a single, opinionated "Up Next" session recommendation, muscle recovery window badge ("Chest & Synergists 100% Recovered"), and skipped-day continuity rationale.',
    critiqueAndRisks:
      'Never re-introduce unlabeled progress bars or competing multi-tab split switchers into the primary Workout hero view.',
    lockedInvariant:
      'getHypertrophyQueueRecommendation() must drive a single opinionated session header with muscle recovery hours (48h–72h) and zero calendar penalty when a day is skipped.',
    files: ['src/components/train/TrainTab.tsx', 'src/services/workoutGenerator.ts'],
  },
  {
    id: 'gov-single-entry-point-cohesion',
    title: 'Single Canonical Entry Point Per Job (1 Equipment Switcher, 1 Exercise Changer)',
    category: 'UX & Information Architecture',
    status: 'locked',
    versionIntroduced: 'v1.5',
    rationale:
      'Earlier iterations duplicated entry points across screens: ExerciseCard had both a "Switch Equipment" button and an inline "Equipment: [Barbell] [Dumbbell] [Dumbbell]..." carousel (which mapped alternative exercises to duplicate equipment labels), while TrainTab and ProgramTab duplicated onboarding, split switching, and Watch sync controls.',
    whatWorkedWell:
      'Eliminated the duplicate Equipment carousel on ExerciseCard, unified exercise swapping into a single "Change Exercise" button + modal, unified session equipment switching into a single 3-segment Location bar ("Full Gym | At Home | Travel"), and removed duplicate header/settings buttons.',
    critiqueAndRisks:
      'Every user job must have exactly 1 canonical UI entry point. Never add inline equipment carousels on ExerciseCard or duplicate Program tab controls inside the Workout tab.',
    lockedInvariant:
      '1 method for switching session equipment (Full Gym | At Home | Travel on TrainTab) and 1 method for changing an exercise ("Change Exercise" button -> ExerciseSwapModal).',
    files: [
      'src/components/train/ExerciseCard.tsx',
      'src/components/train/ExerciseSwapModal.tsx',
      'src/components/train/TrainTab.tsx',
      'src/components/program/ProgramTab.tsx',
      'src/components/common/Header.tsx',
    ],
  },
  {
    id: 'gov-wearable-readiness-autoregulation',
    title: 'Pixel Watch / Fitbit Z-Score Readiness & Recovery Shield',
    category: 'Biometrics & Wearables',
    status: 'progressing',
    versionIntroduced: 'v1.0',
    rationale:
      'Uses 14-day rolling HRV, RHR, and Sleep Z-scores to auto-regulate daily effort—holding weights steady and protecting streaks on poor-recovery days ("Amber Shield").',
    whatWorkedWell:
      'Prevents CNS burnout and streak anxiety when sleep or HRV drops, while flagging Primed days as good days to push.',
    critiqueAndRisks:
      'Readiness simulator pill was previously too prominent on the main screen; now tucked cleanly into a collapsible status bar.',
    lockedInvariant:
      'Amber Shield state (Z <= -0.8 or sleep < 6h) must hold weight static, shift target RIR to 2–3, and protect workout streaks.',
    files: ['src/engine/readiness.ts', 'src/components/train/TrainTab.tsx'],
  },
  {
    id: 'gov-onboarding-first-time-to-value',
    title: '4-Step Onboarding & Immediate First-Time-To-Value Delivery',
    category: 'UX & Information Architecture',
    status: 'locked',
    versionIntroduced: 'v1.6',
    rationale:
      'New users must be introduced to the app, understand how it works (Asynchronous Hypertrophy Queue & Double Progression), declare their primary goal, pick their program split, and configure their equipment before immediately landing on their Day 1 session.',
    whatWorkedWell:
      'Combines a 4-step wizard with smart defaults so users can complete onboarding in under 60 seconds and immediately see Day 1 loaded with target weights ready to train in 1 tap.',
    critiqueAndRisks:
      'Earlier iterations hid onboarding behind the Character tab and never introduced the app value proposition or allowed program split selection on first launch.',
    lockedInvariant:
      'New users without onboardingCompleted must see OnboardingModal on launch; completing onboarding must set programType, generate Day 1 workout, and navigate directly to the Workout tab.',
    files: [
      'src/components/onboarding/OnboardingModal.tsx',
      'src/App.tsx',
      'src/services/storage.ts',
    ],
  },
  {
    id: 'gov-19-design-heuristics-framework',
    title: 'Authoritative 19-Point Design Heuristics Governance Gate',
    category: 'UX & Information Architecture',
    status: 'locked',
    versionIntroduced: 'v1.6',
    rationale:
      'Codifies all 19 heuristics (6 Visual, 6 Content, 7 Interaction) from the product design standards into continuous CI and architectural reviews.',
    whatWorkedWell:
      'Enforces strict 12px font floor, zero forbidden jargon (OOUX, PKG, Canonical Vector, SFR, MEV/MRV), single-entry-point cohesion, and responsive touch targets >=44px.',
    critiqueAndRisks:
      'Prevent future feature additions or agent modifications from re-introducing duplicate buttons, micro-text, or calendar-bound day tabs.',
    lockedInvariant:
      'All UI code must pass Suite 16 and Suite 17 assertions: 12px font minimum floor, zero forbidden jargon, 1 equipment switcher, 1 exercise changer, and 19-point heuristics adherence.',
    files: [
      'PRODUCT_GOVERNANCE.md',
      'AGENTS.md',
      'src/engine/governance.ts',
      'src/engine/__tests__/verifyEngine.ts',
    ],
  },
  {
    id: 'gov-ia-master-template-and-prs',
    title: 'Information Architecture Master Template & Product Requirements Spec',
    category: 'UX & Information Architecture',
    status: 'locked',
    versionIntroduced: 'v1.7',
    rationale:
      'Customer needs dictate zero-guesswork progression and cross-environment continuity. The Interaction Design Master Template (INTERACTION_DESIGN_MASTER_TEMPLATE.md) and Product Requirements Spec (PRODUCT_REQUIREMENTS_SPEC.md) codify the exact page layouts, focal points, and section hierarchies.',
    whatWorkedWell:
      'Provides an immutable structural contract for the 4 primary tabs (Workout, Program, AI Coach, Progress) and all modal flows. Prevents regressions, duplicate controls, or calendar-bound day tabs.',
    critiqueAndRisks:
      'Sessions must not iterate on, rearrange, or redesign what has been agreed as complete and final.',
    lockedInvariant:
      'The 4 main tabs and their exact section hierarchies, 1-tap entry points, and 2-way view switchers are locked and final; all code must adhere to INTERACTION_DESIGN_MASTER_TEMPLATE.md.',
    files: [
      'PRODUCT_REQUIREMENTS_SPEC.md',
      'INTERACTION_DESIGN_MASTER_TEMPLATE.md',
      'AGENTS.md',
      'PRODUCT_GOVERNANCE.md',
      'src/components/train/TrainTab.tsx',
      'src/components/program/ProgramTab.tsx',
      'src/components/analytics/AnalyticsTab.tsx',
      'src/components/analytics/StrengthLevelsCard.tsx',
    ],
  },
  {
    id: 'gov-clean-slate-no-points',
    title: 'Clean Slate for New Users & No Points System',
    category: 'Biometrics & Gamification',
    status: 'locked',
    versionIntroduced: 'v1.8',
    rationale:
      'New lifters must never be seeded with dummy workouts or 42 days of someone else’s biometrics. XP, levels and divisions were removed: progress is shown by real training (personal bests, strength levels, the plan and the identity form), not points.',
    whatWorkedWell:
      'Clean NEW_USER_PROFILE starts with a 0 streak and a fresh starter workout. Personal bests, strength level ups and finished weeks are celebrated with a short message (src/engine/milestones.ts).',
    critiqueAndRisks:
      'Never re-introduce automatic dummy data generation in storage loaders, or points, levels or leaderboards.',
    lockedInvariant:
      'loadProfile() starts new users with no workouts and a 0 streak; there is no XP, level or division anywhere in the app.',
    files: [
      'src/engine/milestones.ts',
      'src/services/seedData.ts',
      'src/services/storage.ts',
      'src/App.tsx',
    ],
  },
  {
    id: 'gov-exercise-science-knowledge-base',
    title: 'Codified Exercise Science Knowledge Base & Zero-Hallucination AI Grounding',
    category: 'Hypertrophy Science Engine',
    status: 'locked',
    versionIntroduced: 'v1.9',
    rationale:
      'Athletes and the AI Coach require deterministic, peer-reviewed exercise science models to explain why weights, rep targets, stabilization multipliers (1.18x DB, 1.20x RDL), volume landmarks (Israetel), deficit scaling (85% volume cap, Helms 2014), and relative strength standards (DOTS polynomial) are calculated the way they are. Relying on ungrounded LLM inference risks hallucinations, inconsistent equations, or unscientific advice.',
    whatWorkedWell:
      'Codified 18 authoritative ScientificPrinciple models directly inside knowledgeGraph.ts. Grounded aiAssistantService.ts with queryExerciseScienceKnowledgeBase to provide exact LaTeX/KaTeX formulas, physiological rationale, and academic citations without hallucination. The library is coach-only (UI_EXPOSURE_TOPICS): the coach explains it; no screen lists it.',
    critiqueAndRisks:
      'Never allow the AI assistant to guess or approximate exercise science formulas when authoritative deterministic models exist.',
    lockedInvariant:
      'EXERCISE_SCIENCE_KNOWLEDGE_BASE must contain >= 18 verified principles; queryExerciseScienceKnowledgeBase must ground AI responses with exact formulas and academic citations.',
    files: [
      'src/engine/knowledgeGraph.ts',
      'src/services/aiAssistantService.ts',
      'src/components/assistant/AICoachChatModal.tsx',
    ],
  },
  {
    id: 'gov-content-strategy-cope',
    title: 'Core Content Strategy Quad, Message Architecture & COPE Domain Modeling',
    category: 'UX & Information Architecture',
    status: 'locked',
    versionIntroduced: 'v2.0',
    rationale:
      'Turns raw workout telemetry into structured, identity-affirming coaching across mobile and Pixel Watch interfaces by combining Halvorson’s Core Strategy Quad, Bloomstein’s Message Architecture, Eizans/Kissane Personal-Behavioral Context, Gricean Maxims, and Atherton/Hane Domain-Driven COPE Modeling.',
    whatWorkedWell:
      'Separates operational logging inputs from the 2-line exercise brief, enforces concrete physical increments (+12.9 kg e1RM) over abstract percentages, provides poka-yoke fat-finger weight validation in SetRow, and enforces Read-Aloud and ROT QA gates.',
    critiqueAndRisks:
      'Dynamic generators must never duplicate table mechanics (Weight, Reps, Sets, RIR) or weekly muscle volume bars inside the 2-line exercise brief, and must strip out generic cheerleading ("make every set count").',
    lockedInvariant:
      'All exercise summaries, COPE channel projections, and poka-yoke weight validations must pass runReadAloudQaGate() and runRotContentAudit() with zero table/volume duplication.',
    files: [
      'src/engine/contentStrategy.ts',
      'src/services/exerciseInsight.ts',
      'src/services/exerciseCoachNote.ts',
      'src/components/train/ExerciseCard.tsx',
      'src/components/train/SetRow.tsx',
    ],
  },
  {
    id: 'gov-single-engine-additive-architecture',
    title: 'Additive-First Architecture: Single Canonical Engine, AI Context/Guidelines & Shared UI Surfaces',
    category: 'UX & Information Architecture',
    status: 'locked',
    versionIntroduced: 'v2.1',
    rationale:
      'Prevents architectural drift, contradictory numbers, inconsistent AI tone, and diverging UI cards by requiring every change to extend the one canonical engine, AI guideline/context layer, or shared UI surface for its domain instead of creating parallel copies.',
    whatWorkedWell:
      'Consolidating Line 1/Line 2/swap exercise briefs onto shared builders in exerciseInsight.ts, extending existing contentStrategy.ts + coachPersonalization.ts rather than writing competing guideline files, and routing every exercise entry point across Workout, Program, and Progress into the one canonical ExerciseDetailModal.',
    critiqueAndRisks:
      'Without an explicit canonical registry and CI test gate, incremental features tend to spawn shadow engines, parallel AI prompt contracts, or duplicate exercise detail modals that silently diverge.',
    lockedInvariant:
      'Never duplicate an engine, AI guideline/context layer, or UI card/drill-in when a canonical owner exists in CANONICAL_ARCHITECTURE_REGISTRY. All enhancements must be additive to the registered canonical modules (enforced by AGENTS.md Rule #12 and engine suite 80).',
    files: [
      'AGENTS.md',
      'src/engine/governance.ts',
      'src/engine/contentStrategy.ts',
      'src/services/coachPersonalization.ts',
      'src/services/coachContextEnvelope.ts',
      'src/services/exerciseInsight.ts',
      'src/services/exerciseCoachNote.ts',
      'src/services/exerciseDetails.ts',
      'src/components/train/ExerciseDetailModal.tsx',
      'src/components/train/ExerciseSwapModal.tsx',
    ],
  },
];

export type CanonicalArchitectureKind = 'engine' | 'ai_guideline_context' | 'ui_surface';

export interface CanonicalArchitectureEntry {
  id: string;
  domain: string;
  kind: CanonicalArchitectureKind;
  /** Repo-relative paths of the sole canonical owners for this domain. */
  canonicalFiles: string[];
  /** Shared UI entry points that must route into this canonical surface (for ui_surface entries). */
  requiredEntryPoints?: string[];
  /** Explicit additive-only rule enforced when changing this domain. */
  additiveRule: string;
  /**
   * Functions or constants only these canonical files may define. The coherence suite (85) fails if
   * any other source file declares one, so a second copy can't creep back in.
   */
  ownedSymbols?: string[];
  /** Names of removed duplicates that must never be declared again anywhere. */
  retiredSymbols?: string[];
  /** Regular expressions for inline copies of the rule; suite 85 fails if one appears outside the owner. */
  forbiddenPatterns?: string[];
}

/**
 * Single authoritative registry of canonical engines, AI guideline/context layers, and shared UI cards/modals.
 * Before creating any new engine, context builder, guideline module, or shared card, check this registry and
 * extend the existing canonical module instead (AGENTS.md Rule #12; verified by engine suite 80).
 */
export const CANONICAL_ARCHITECTURE_REGISTRY: CanonicalArchitectureEntry[] = [
  {
    id: 'canon-safety-signals',
    domain: 'Pain, Injury & Warning-Symptom Wording and Body Parts',
    kind: 'engine',
    canonicalFiles: ['src/engine/safetySignals.ts'],
    additiveRule: 'Decide what counts as urgent, pain or discomfort, and which body part text names, only in safetySignals.ts; the safety gate, note classifier, memory categories and contraindications call it.',
    ownedSymbols: ['classifySafetySignal', 'needsSafetyReply', 'reportsPainOrDiscomfort', 'detectBodyParts', 'exerciseStressesBodyPart', 'MEDICAL_TOPIC_PATTERNS'],
    retiredSymbols: ['URGENT_SYMPTOMS', 'PAIN_WORDS', 'CONTRAINDICATION_RULES', 'BODY_PART_EXERCISE_HINTS'],
  },
  {
    id: 'canon-set-rules',
    domain: 'What a Logged Set Means (Working, Done, Timed, Load)',
    kind: 'engine',
    canonicalFiles: ['src/engine/sets.ts'],
    additiveRule: 'Read warm-up, done, timed and load status of a set only through sets.ts; never write the checks inline.',
    ownedSymbols: ['isWorkingSet', 'isDoneWorkingSet', 'isLoggedWorkingSet', 'isTimedSet', 'isStrengthSet', 'setWeightKg', 'setRepCount'],
    retiredSymbols: ['isWorkingDone', 'isCompletedWorkingSet', 'getSetWeightKg'],
    forbiddenPatterns: [
      "\\.isWarmup\\s*&&|!\\s*\\w+\\.isWarmup|\\.isWarmup\\s*\\|\\|\\s*\\w+\\.setType",
      "setType\\s*!==\\s*'warmup'",
      "actualWeightKg\\s*\\?\\?\\s*\\w+\\.targetWeightKg",
      "actualDurationSeconds\\s*\\|\\|\\s*\\w+\\.targetDurationSeconds",
    ],
  },
  {
    id: 'canon-exercise-lookup',
    domain: 'Which Exercise a Message Names, and Which App Cards an Answer Shows',
    kind: 'engine',
    canonicalFiles: ['src/services/coachAnswers.ts'],
    additiveRule: 'Resolve exercise names in athlete text only with findExerciseNamed / exerciseNamedIn; add new aliases or movement words there. Which of the app\'s cards and charts a coach answer shows (weight, composition, tape, strength standard, exercise trend, muscle group) is decided only by coachVisualsFor; the chat draws them with the Progress components, never copies of them, and model text never draws one (drawsVisualInText in runReadAloudQaGate rejects text tables, bars and diagrams).',
    ownedSymbols: ['findExerciseNamed', 'EVERYDAY_LIFT_NAMES', 'exerciseNamedIn', 'coachVisualsFor', 'loggedLiftNamed', 'kitUnavailableIn', 'answerLiftTrend', 'answerTired'],
  },
  {
    id: 'canon-controlled-vocabulary',
    domain: 'Shared Labels (Locations, Day Types, Action Names, Plain Training Words)',
    kind: 'ai_guideline_context',
    canonicalFiles: ['src/engine/contentStrategy.ts'],
    additiveRule:
      'Take location, day-type and action labels from CONTROLLED_VOCABULARY (trainingLocationLabel, TRAINING_LOCATION_OPTIONS); never type them in a screen or prompt. Prose says the plain word in CONTROLLED_VOCABULARY.plainTerms ("estimated max", "reps in the tank", "low recovery", "muscle growth"); readiness states reach prose only through recoveryLevelLabel, and the model prompt gets the same words from plainLanguagePromptRule. runReadAloudQaGate rejects the jargon and the vague words in CONTROLLED_VOCABULARY.vagueTerms (state words such as hold and land, next run, roadmap; vagueTermIn), so model text that uses them falls back.',
    ownedSymbols: ['CONTROLLED_VOCABULARY', 'trainingLocationLabel', 'TRAINING_LOCATION_OPTIONS', 'recoveryLevelLabel', 'plainLanguagePromptRule', 'plainLanguageRewrite', 'anatomyJargonIn', 'vagueTermIn'],
    forbiddenPatterns: ["'Bodyweight / No equipment'"],
  },
  {
    id: 'canon-object-model',
    domain: 'Objects, Attributes, Relationships & Actions (OOUX)',
    kind: 'engine',
    canonicalFiles: ['src/engine/objectModel.ts'],
    additiveRule: 'Define objects, their relationships and every athlete-facing action once in OBJECT_MODEL / ACTIONS; every coach tool must be an ACTION, and questions never run actions (messageAllowsActions). What screens may show is each object\'s exposure plus UI_EXPOSURE_TOPICS: in-context insights sit on the object they change, coach-only topics (joint load, the science library) get no card or page, and the coach can read all of them. What athletes call each object, attribute and instance (synonyms such as "leaner" for body fat, "belly" for the waist tape, "put on weight" for bodyweight) is its `terms` in OBJECT_MODEL, and every message is read through mentionsIn; never write another word list for objects in a service.',
    ownedSymbols: ['OBJECT_MODEL', 'UI_EXPOSURE_TOPICS', 'ACTIONS', 'actionFor', 'messageAllowsActions', 'objectRelationships', 'schemaProblems', 'MEASURING_TERMS', 'CHANGE_TERMS', 'mentionsIn', 'termsPattern', 'readingTerms', 'readingCharts', 'TAPE_READINGS', 'COMPOSITION_READINGS'],
    retiredSymbols: ['KnowledgeGraphCard', 'RecoveryScoreCard', 'ReadinessBanner', 'MUSCLE_WORDS', 'TAPE_CHART_WORDS', 'TAPE_SITE_WORDS', 'siteMatchers'],
  },
  {
    id: 'canon-swap-action',
    domain: 'Performing Workout Actions (Log a Set, Swap, Add, Remove, Move: Screen and Coach Tool)',
    kind: 'engine',
    canonicalFiles: ['src/services/sessionPreparation.ts'],
    additiveRule: 'Every change to today\'s workout goes through one shared function named in the action\'s performedBy (ACTIONS): recordSetUpdate, swapExerciseInWorkout, addExerciseToWorkout, removeExerciseFromWorkout, moveExerciseInWorkout. The Workout tab and the coach tool both call it, so a tap and a typed request change the workout the same way.',
    ownedSymbols: ['swapExerciseInWorkout', 'buildSwappedSessionExercises', 'recordSetUpdate', 'newExerciseSession', 'addExerciseToWorkout', 'removeExerciseFromWorkout', 'moveExerciseInWorkout'],
    retiredSymbols: ['buildSwappedExerciseSession'],
  },
  {
    id: 'canon-e1rm',
    domain: 'E1RM, Equipment Multipliers & Calisthenic Load Scaling',
    kind: 'engine',
    canonicalFiles: ['src/engine/e1rm.ts'],
    additiveRule: 'Extend calculateE1RM and equipment helpers in src/engine/e1rm.ts; never re-implement E1RM (the Epley step is epleyOneRepMax) or dumbbell/RDL/assisted math elsewhere. A session\'s best estimate is bestSessionE1rmKg.',
    ownedSymbols: ['calculateE1RM', 'bestSessionE1rmKg', 'epleyOneRepMax', 'epleyRepCredit', 'epleyRepsAtLoad', 'epleyRepsToReach'],
    retiredSymbols: ['bestE1rm'],
    // Inline Epley (`w * (1 + (reps + rir) / 30)`) or its inverse anywhere but e1rm.ts.
    forbiddenPatterns: ['\\* \\(1 \\+ [^\\n\'`]*/ ?30\\b', '30 \\* \\(\\w+ / \\w+ - 1\\)', '(?:[Rr]eps|[Rr]ir|RIR)\\w*\\)? / 30\\b'],
  },
  {
    id: 'canon-dates',
    domain: 'Local Dates, Day Arithmetic & a Workout\'s Day',
    kind: 'engine',
    canonicalFiles: ['src/utils/date.ts'],
    additiveRule: 'Use src/utils/date.ts for every calendar rule: localDateString (never toISOString for a day), daysBetweenLocalDates, weekStart (Monday), workoutDay (the day a workout happened) and DAY_MS. Never write the milliseconds in a day or a Monday offset inline.',
    ownedSymbols: ['localDateString', 'localDateOffset', 'parseLocalDate', 'daysBetweenLocalDates', 'formatShortDate', 'formatWorkoutDate', 'DAY_MS', 'weekStart', 'workoutDay'],
    forbiddenPatterns: [
      '86_?400_?000|864e5|1000 \\* 60 \\* 60 \\* 24|24 \\* 60 \\* 60 \\* 1000|24 \\* 3600 \\* 1000',
      'getDay\\(\\) \\+ 6\\) % 7',
      'completedAt \\? localDateString\\(new Date\\(',
      'toISOString\\(\\)\\.(?:split\\(.T.\\)\\[0\\]|slice\\(0, ?10\\))',
    ],
  },
  {
    id: 'canon-format-helpers',
    domain: 'Number & Word Formatting Helpers, Serverless Request Helpers',
    kind: 'engine',
    canonicalFiles: ['src/utils/units.ts', 'src/utils/typography.ts', 'api/_lib/http.ts'],
    additiveRule: 'A weight typed with its unit (WEIGHT_WITH_UNIT), rounding (round1), counts with nouns (plural), thousands separators (stripThousandsCommas) and serverless body parsing (parseBody) each have one home; import them. npm run audit:duplicates finds any new same-name, same-body or same-pattern copy.',
    ownedSymbols: ['round1', 'plural', 'stripThousandsCommas', 'formatWeight', 'formatPreciseWeight', 'parseBody', 'getWhoopClientSecret', 'WEIGHT_WITH_UNIT', 'bodyFormatters'],
    forbiddenPatterns: ['\\(\\w+\\) => Math\\.round\\(\\w+ \\* 10\\) / 10;', '\\$\\{n === 1 \\? \'\' : \'s\'\\}'],
  },
  {
    id: 'canon-coach-intents',
    domain: 'Coach Routing (safety → request → declared question → model)',
    kind: 'engine',
    canonicalFiles: ['src/services/coachIntents.ts'],
    additiveRule: 'Every everyday coach question is a declared intent in COACH_INTENTS, in router order; answerEverydayQuestion only asks is(id). A new phrase or fixed routing bug adds a COACH_INTENT_CORPUS line; two intents may claim one phrase only through COACH_INTENT_OVERLAPS with the reason. Suite 85 checks all three. Every message passes coachRouteStage\'s four stages in order: safety, a request (isActionRequest, or an intent that acts), a declared question, then the model; the router never answers a question with a pattern that is not an intent here.',
    ownedSymbols: ['COACH_INTENTS', 'COACH_INTENT_OVERLAPS', 'COACH_INTENT_CORPUS', 'CONTEXT_ONLY_INTENTS', 'coachIntentMatches', 'coachIntentsIn', 'firstCoachIntent', 'coachRouteStage', 'isActionRequest', 'TIRED_RE', 'LIFT_TREND_RE', 'WHY_WEIGHT_RE'],
  },
  {
    id: 'canon-bodyweight',
    domain: 'Bodyweight on a Date & the Starting-Load Seed',
    kind: 'engine',
    canonicalFiles: ['src/engine/ema.ts'],
    additiveRule: 'Read what the athlete weighed on a day with bodyweightOnDate (weigh-ins are the only truth; none means 0, shown as "—"). The 80 kg seed is SEED_BODYWEIGHT_KG via seedBodyweightKg and only seeds starting loads; never write a bodyweight fallback literal.',
    ownedSymbols: ['bodyweightOnDate', 'seedBodyweightKg', 'SEED_BODYWEIGHT_KG', 'buildBodyweightEmaLookup', 'calculateEmaSeries', 'hasMeasuredBodyweight'],
    forbiddenPatterns: ['(?:[Bb]ody[Ww]eight\\w*|\\b[Bb]w\\w*)(?:: number)? *(?:=|\\|\\||\\?\\?) *80\\b', '[Bb](?:ody[Ww]eight|w)\\w* : 80\\b'],
  },
  {
    id: 'canon-progression-and-swaps',
    domain: 'Double Progression, Load Carry-Over & Swap Recommendations',
    kind: 'engine',
    canonicalFiles: [
      'src/engine/progressionRules.ts',
      'src/engine/progression.ts',
      'src/engine/loadPersonalization.ts',
    ],
    additiveRule: 'Extend PROGRESSION_RULES, evaluateRepRangeDoubleProgression, and personalizeSessionLoads here (swap ranking lives in services/swapRecommendations.ts rankSwapRecommendations); never create a second progression or swap-ranking engine. Lighter weights (low recovery, coach deload) go to the nearest loadable weight below through reduceWeightKg / lowRecoveryWeightKg.',
    ownedSymbols: ['reduceWeightKg', 'lowRecoveryWeightKg', 'LOW_RECOVERY_LOAD_FRACTION', 'LIGHTER_DAY_ANCHOR_WINDOW_DAYS', 'prescribeExerciseLoad', 'explainExerciseLoad', 'LoadDecision', 'carryLoggedSetForward', 'addSetToExercise'],
    forbiddenPatterns: ['snapLoadKg\\(Math\\.max\\(loadIncrementFor'],
  },
  {
    id: 'canon-warmups',
    domain: 'Warm-Up Sets (How Many, How Heavy, How Many Reps)',
    kind: 'engine',
    canonicalFiles: ['src/engine/warmup.ts'],
    additiveRule: 'Work out warm-up sets only in warmup.ts from today\'s working weight (calculateWarmupPrescription, warmupSetsForWorkingWeight, extraWarmupSet); never scale old warm-ups by a ratio or write warm-up percentages inline.',
    ownedSymbols: ['calculateWarmupPrescription', 'warmupSetsForWorkingWeight', 'extraWarmupSet', 'generateWarmupSets'],
    forbiddenPatterns: ['baseWeight \\* 0\\.6', 'targetWeightKg \\* ratio'],
  },
  {
    id: 'canon-continuity',
    domain: 'Cross-Environment Continuity (Gym / Home / Travel) & Anchor Bridging',
    kind: 'engine',
    canonicalFiles: ['src/engine/continuityEngine.ts'],
    additiveRule: 'Extend cross-environment bridging, leverage progressions, and gym re-entry detection in src/engine/continuityEngine.ts.',
  },
  {
    id: 'canon-hypertrophy-volume',
    domain: 'Weekly Hypertrophy Volume Landmarks & Fractional Set Accounting',
    kind: 'engine',
    canonicalFiles: ['src/engine/hypertrophyVolume.ts', 'src/services/storage.ts'],
    additiveRule: 'Compute weekly hard sets exclusively through muscleVolumeBreakdownOf and its windows: on a plan, the plan week (activePlanWeekVolume: logged since the week began, against plannedWeeklyMuscleSets; a finished workout\'s own week via sessionPlanWeekSets); off a plan, the last 7 days (calculateWeeklyMuscleVolume / calculateWeeklyMuscleVolumeBreakdown). Ranges from HYPERTROPHY_VOLUME_LANDMARKS; map a primary muscle to its volume key only with MUSCLE_TO_VOLUME_KEY.',
    ownedSymbols: ['HYPERTROPHY_VOLUME_LANDMARKS', 'MUSCLE_TO_VOLUME_KEY', 'calculateWeeklyMuscleVolume', 'getGoalAdaptedVolumeRange', 'plannedWeeklyMuscleSets', 'activePlanWeekVolume', 'muscleVolumeBreakdownOf', 'sessionPlanWeekSets'],
    retiredSymbols: ['MUSCLE_TO_GRAPH_KEY', 'PRIMARY_MUSCLE_TO_GRAPH_KEY'],
  },
  {
    id: 'canon-recovery-readiness',
    domain: 'Unified Local Muscle Recovery & Systemic Readiness (Amber Shield)',
    kind: 'engine',
    canonicalFiles: ['src/engine/recovery.ts', 'src/engine/readiness.ts'],
    additiveRule: 'Extend local recovery windows and readiness scoring in recovery.ts / readiness.ts; never compute separate recovery scores per tab. Low recovery limits the weight only (applyRecoveryModulation, opt-in); every surface words it with the LOW_RECOVERY_* sentences, never "drop a set" or "2–3 reps in the tank".',
    ownedSymbols: ['applyRecoveryModulation', 'LOW_RECOVERY_ADVICE_SHORT', 'LOW_RECOVERY_OPTION_SENTENCE', 'LOW_RECOVERY_DEFAULT_SENTENCE', 'LOW_RECOVERY_COACH_PROMPT'],
    forbiddenPatterns: ['2–3 reps in the tank', 'Drop 1 set per lift'],
  },
  {
    id: 'canon-strength-standards',
    domain: 'Published Strength Standards (Kilgore / Poliquin) & Unilateral Symmetry',
    kind: 'engine',
    canonicalFiles: [
      'src/engine/kilgoreStandards.ts',
      'src/engine/strengthStandards.ts',
      'src/services/movementStandards.ts',
    ],
    additiveRule: 'Extend authoritative standards and balance analysis here; never invent parallel strength tables.',
  },
  {
    id: 'canon-knowledge-graph',
    domain: 'Personal Knowledge Graph & Exercise Science Knowledge Base',
    kind: 'engine',
    canonicalFiles: ['src/engine/knowledgeGraph.ts'],
    additiveRule: 'Add science principles, joint load signals, and athlete insight nodes to knowledgeGraph.ts rather than creating a second graph. App.tsx builds the one graph; screens, the coach and its services read derived facts (goals, goalExpectation, bodyComposition) from it and use knowledgeGraphFor only when none was passed. audit:duplicates allows the builders only in the files it lists.',
    ownedSymbols: ['buildAthleteKnowledgeGraph', 'knowledgeGraphFor', 'buildBodyCompositionKnowledgeGraph'],
  },
  {
    id: 'canon-periodisation',
    domain: 'Training Block: Accumulation, Intensification, Realisation (Sets, RIR, Rep Shift, Load Rule per Week)',
    kind: 'engine',
    canonicalFiles: ['src/engine/periodization.ts'],
    additiveRule: 'Week-by-week sets, reps in reserve, rep-range shifts and load rules come only from BLOCK_WEEKS (blockSetCount, blockRir, blockRepRange, blockHoldsLoad); phase names and descriptions from BLOCK_PHASE_LABEL / BLOCK_PHASE_DESCRIPTION (industry terms: calibration, accumulation, intensification, realisation); calibration from isCalibrationWeek; timing changes from assessBlockTiming. Screens describe a plan week only through describePlanWeek. Never write a week table or phase name in a plan, screen or prompt.',
    ownedSymbols: ['BLOCK_WEEKS', 'RETURN_AFTER_GAP_DAYS', 'markFirstWorkoutBack', 'daysSinceLastWorkout', 'blockSetCount', 'blockRir', 'blockRepRange', 'GOAL_BLOCK_RULES', 'BLOCK_PHASE_LABEL', 'BLOCK_PHASE_DESCRIPTION', 'BLOCK_PHASE_PURPOSE', 'BLOCK_PHASE_GOAL_VALUE', 'STRENGTH_SHOWS_IN', 'isCalibrationWeek', 'assessBlockTiming', 'liftTrend'],
    retiredSymbols: ['getRecommendedSetsForWeek', 'MESO_WEEK_PHASE_NAMES', 'GOAL_PHASE3_SUMMARY'],
  },
  {
    id: 'canon-plan-goal-story',
    domain: 'Program Page: Is the Plan Getting the Athlete to Their Goal (Verdict, Phases, Main Lifts)',
    kind: 'engine',
    canonicalFiles: ['src/services/athleteGoals.ts', 'src/engine/muscleBuildingProgram.ts'],
    additiveRule: 'The Program verdict and its two lines come only from buildPlanGoalStory (the chosen goal\'s signs, weightPace, main-lift estimated max since the plan began); the phases as jobs for the goal only from buildPlanRoadmap with BLOCK_PHASE_GOAL_VALUE; main lifts only from planMainLiftIds. The Program page, the coach opening, answerPlanGoal and the coach context all read these; never word a verdict or a phase job anywhere else. What is realistic for a goal (weight, waist, body fat, main lifts over the plan\'s own length) and whether the athlete is tracking on it come only from buildGoalExpectationProfile (goalExpectations / checkGoalExpectation / describeGoalExpectation), the Goal object\'s `expectation` and `tracking` attributes, carried by the knowledge graph as `goalExpectation`. The Program verdict, the Main goal card, the Body card, the Strength card, the coach context and answerGoalExpectation all read that one value (the coach routes on the Goal\'s athlete terms via mentionsIn); never compute a goal range anywhere else.',
    ownedSymbols: ['buildPlanGoalStory', 'PLAN_GOAL_VERDICT_LABEL', 'buildPlanRoadmap', 'planMainLiftIds', 'planLiftChanges', 'goalExpectations', 'checkGoalExpectation', 'describeGoalExpectation', 'buildGoalExpectationProfile', 'buildActivePlanGoalStory'],
  },
  {
    id: 'canon-science-register',
    domain: 'Exercise Science Register for Expert Review (Evidence, Sources, Poliquin, Review Status)',
    kind: 'engine',
    canonicalFiles: ['src/engine/scienceRegistry.ts'],
    additiveRule: 'Every coefficient or threshold behind strength, load, volume, recovery, standards or swaps is a named constant at its owner and has a SCIENCE_RULES entry that imports it (never retypes it). Change the owner, update the entry, then run `npm run docs:science`; suite 85 fails if docs/EXERCISE_SCIENCE.md is stale. Athlete-facing explanations stay in EXERCISE_SCIENCE_KNOWLEDGE_BASE.',
    ownedSymbols: ['SCIENCE_RULES'],
  },
  {
    id: 'canon-ai-guidelines',
    domain: 'AI Content Strategy, Voice Matrix, Exercise Brief Blueprint & QA Gates',
    kind: 'ai_guideline_context',
    canonicalFiles: ['src/engine/contentStrategy.ts', 'src/services/coachPersonalization.ts'],
    additiveRule: 'Extend EXERCISE_BRIEF_BLUEPRINT, runReadAloudQaGate, buildSummaryVoiceGuidelines, and checkSummaryVoiceGuidelines additively; never create parallel or replacement AI guideline modules. The coach conversation standard (each turn\'s subject decides its next steps, follow-ups reuse the last question, replies never narrate buttons or set homework) lives in coachPersonalization.ts.',
    ownedSymbols: ['coachReplyVoiceIssues', 'resolveFollowUpQuestion', 'CoachTurnSubject', 'SUMMARY_CLAIM_RULES', 'summaryClaimProblem', 'soundsLikeSurveillance'],
    // The Program page's Plan momentum message and its sphere graphic were removed (they repeated This week).
    retiredSymbols: ['buildIdentityFacts', 'generateIdentityMessage', 'checkIdentityMessage', 'acceptIdentityMessage', 'IDENTITY_SYSTEM_PROMPT', 'IdentityForm'],
  },
  {
    id: 'canon-ai-context-and-runtime',
    domain: 'AI Coach Context Envelope & On-Device / Stateless Model Runtime',
    kind: 'ai_guideline_context',
    canonicalFiles: [
      'src/services/coachContext.ts',
      'src/services/coachContextEnvelope.ts',
      'src/services/onDeviceModel.ts',
      'src/services/deviceModels.ts',
      'src/services/aiAssistantService.ts',
    ],
    additiveRule: 'Add screen-entry hooks to coachContext.ts, add athlete/screen signals to coachContextEnvelope.ts, and route all inference through promptOnDeviceModel; never create a parallel context builder or LLM client.',
  },
  {
    id: 'canon-exercise-2line-brief',
    domain: 'Exercise 2-Line Brief (Line 1 Progress, Line 2 Action, One-Off Swap Copy)',
    kind: 'ai_guideline_context',
    canonicalFiles: ['src/services/exerciseInsight.ts', 'src/services/exerciseCoachNote.ts'],
    additiveRule: 'All exercise Line 1, Line 2, and swap brief builders live once in exerciseInsight.ts (buildGoalDrivenLine1, buildGoalDrivenLine2, buildSwappedExerciseCopy) and are reused by exerciseCoachNote.ts and workoutFinish.ts. What a set is for (grow, keep muscle while losing fat, build strength) comes only from setIntent / setIntentPhrase.',
    retiredSymbols: ['goalHypertrophyOutcome', 'goalGrowthNoun'],
  },
  {
    id: 'canon-exercise-detail-modal',
    domain: 'Canonical Exercise Drill-In Detail View',
    kind: 'ui_surface',
    canonicalFiles: ['src/components/train/ExerciseDetailModal.tsx', 'src/services/exerciseDetails.ts'],
    requiredEntryPoints: [
      'src/components/train/TrainTab.tsx',
      'src/components/train/ExerciseCard.tsx',
      'src/components/train/FinishedWorkoutCards.tsx',
      'src/components/program/ProgramPlanView.tsx',
      'src/components/program/ProgramTab.tsx',
      'src/components/program/PastWorkoutModal.tsx',
      'src/components/analytics/AnalyticsTab.tsx',
      'src/components/analytics/StrengthLevelsCard.tsx',
      'src/components/analytics/BalanceCard.tsx',
    ],
    additiveRule: 'Every exercise drill-in across Workout, Program, Progress, and Coach must open the single canonical ExerciseDetailModal via buildInspectExerciseSession / buildExerciseDetailModel; never build a second exercise detail modal or card.',
  },
  {
    id: 'canon-exercise-swap-modal',
    domain: 'Canonical Exercise Swap Sheet',
    kind: 'ui_surface',
    canonicalFiles: ['src/components/train/ExerciseSwapModal.tsx'],
    requiredEntryPoints: ['src/components/train/TrainTab.tsx', 'src/components/train/ExerciseDetailModal.tsx'],
    additiveRule: 'Every exercise swap flow must open ExerciseSwapModal backed by rankSwapRecommendations (services/swapRecommendations.ts); never duplicate swap lists or modals.',
  },
  {
    id: 'canon-swap-ranking',
    domain: 'Choosing Replacement Exercises (Modal, Coach Chat, Coach Tools, Program Safety Swaps)',
    kind: 'engine',
    canonicalFiles: ['src/services/swapRecommendations.ts'],
    additiveRule: 'Rank alternatives only with rankSwapRecommendations and pick a single replacement only with pickSafeReplacement; judge fit only with swapMovementFitIssues / swapPrescriptionFitIssues and cap starting loads with maxSwapStartWeightKg. getRelatedSwapAlternatives (progression.ts) only supplies candidates. Run npm run audit:swaps after any change.',
    ownedSymbols: ['rankSwapRecommendations', 'pickSafeReplacement', 'swapMovementFitIssues', 'swapPrescriptionFitIssues', 'maxSwapStartWeightKg', 'SWAP_MAX_SPINAL_INCREASE', 'SWAP_MAX_START_LOAD_RATIO', 'exerciseUsesKit'],
    retiredSymbols: ['findSafeReplacement', 'recommendExerciseSwaps'],
  },
  {
    id: 'canon-shared-charts-and-prose',
    domain: 'Canonical Trend Chart & Coach Prose Surface',
    kind: 'ui_surface',
    canonicalFiles: [
      'src/components/common/TrendChart.tsx',
      'src/components/common/CoachSummaryText.tsx',
      'src/components/train/ExerciseCard.tsx',
    ],
    additiveRule: 'Reuse TrendChart (+ buildExerciseTrendSpec), CoachSummaryText, and ExerciseCard across tabs rather than building lookalike card or chart clones.',
  },
  {
    id: 'canon-product-telemetry',
    domain: 'Product Usage Telemetry & Goals-Signals-Metrics (GSM) Pipeline',
    kind: 'engine',
    canonicalFiles: [
      'src/engine/telemetrySchema.ts',
      'src/services/telemetry.ts',
      'api/telemetry/ingest.ts',
    ],
    additiveRule: 'Define all product goals, signals, metric names, and PII-scrubbed tag allowlists once in telemetrySchema.ts, emit client events through telemetry.ts, and ingest server metrics through api/telemetry/ingest.ts (@vercel/functions metric()).',
  },
];

/**
 * Authoritative Design System source context that MUST be referenced at the starting point of any UI work.
 * All styling and layout work must use semantic tokens from `tokens.css` / `semanticTokens.ts`,
 * `.wk-*` primitives and the 4-Size (12/16/20/32px) × 4-Weight (400/500/600/700) × 3-Ink typography scale
 * from `src/index.css`, and component specs from `TREISE_DESIGN_SYSTEM` (`src/engine/knowledgeGraph.ts`)
 * rendered in `src/designSystem/DesignSystemApp.tsx` (`design-system.html`).
 */
export const DESIGN_SYSTEM_SOURCE_CONTEXT = {
  tokenFiles: ['src/styles/tokens.css', 'src/styles/semanticTokens.ts'],
  primitiveCssFile: 'src/index.css',
  specificationModule: 'src/engine/knowledgeGraph.ts',
  specificationExport: 'TREISE_DESIGN_SYSTEM',
  showcaseFiles: [
    'src/designSystem/DesignSystemApp.tsx',
    'src/designSystem/EndToEndFlowsBoard.tsx',
    'src/designSystem/endToEndFlowsModel.ts',
    'src/designSystem/showcaseFixtures.ts',
    'src/designSystem/tokenParser.ts',
    'design-system.html',
  ],
  syncCommand: 'npm run design-system:sync',
} as const;

/**
 * Locked inventory of approved component files in `src/components/`.
 * Rule (AGENTS.md #13): Never introduce a new component file in `src/components/` without explicit
 * user permission. All UI changes must compose or extend these existing design-system components.
 * Enforced by Engine Suite 80.
 */
export const APPROVED_COMPONENT_FILES: readonly string[] = [
  'src/components/activity/ActivityConnectionsModal.tsx',
  'src/components/activity/LogActivityModal.tsx',
  'src/components/analytics/AnalyticsTab.tsx',
  'src/components/analytics/BalanceCard.tsx',
  'src/components/analytics/CompositionCard.tsx',
  'src/components/analytics/GoalDetailScreen.tsx',
  'src/components/analytics/GoalSettingsScreen.tsx',
  'src/components/analytics/MuscleProgressCard.tsx',
  'src/components/analytics/ProgressChartCard.tsx',
  'src/components/analytics/ProgressOverviewCards.tsx',
  'src/components/analytics/ProgressWidgetsScreen.tsx',
  'src/components/analytics/StrengthLevelsCard.tsx',
  'src/components/analytics/TimelineToggle.tsx',
  'src/components/analytics/WeightLogModal.tsx',
  'src/components/assistant/AICoachChatModal.tsx',
  'src/components/auth/GoogleAuthModal.tsx',
  'src/components/auth/ProfileSettingsSections.tsx',
  'src/components/common/BiometricCircularGauge.tsx',
  'src/components/common/CoachSummaryText.tsx',
  'src/components/common/ErrorBoundary.tsx',
  'src/components/common/Header.tsx',
  'src/components/common/NavigationBar.tsx',
  'src/components/common/PageTopGradient.tsx',
  'src/components/common/RestTimerModal.tsx',
  'src/components/common/Toast.tsx',
  'src/components/common/TrendChart.tsx',
  'src/components/onboarding/OnboardingIllustrations.tsx',
  'src/components/onboarding/OnboardingModal.tsx',
  'src/components/program/CustomExerciseModal.tsx',
  'src/components/program/ImportProgramModal.tsx',
  'src/components/program/PastWorkoutModal.tsx',
  'src/components/program/ProgramAdaptationCarousel.tsx',
  'src/components/program/ProgramHeaderMenu.tsx',
  'src/components/program/ProgramPickerModal.tsx',
  'src/components/program/ProgramPlanView.tsx',
  'src/components/program/ProgramTab.tsx',
  'src/components/program/WatchSyncModal.tsx',
  'src/components/program/WeeklyVolumeCard.tsx',
  'src/components/train/ActiveDayCard.tsx',
  'src/components/train/ExerciseCard.tsx',
  'src/components/train/ExerciseDetailModal.tsx',
  'src/components/train/ExerciseFormClipPlayer.tsx',
  'src/components/train/ExerciseSwapModal.tsx',
  'src/components/train/FinishedWorkoutCards.tsx',
  'src/components/train/PlateCalculatorModal.tsx',
  'src/components/train/ProgramProgressCard.tsx',
  'src/components/train/SetRow.tsx',
  'src/components/train/TempoPacer.tsx',
  'src/components/train/TrainTab.tsx',
  'src/components/train/WorkoutFinishScreen.tsx',
  'src/components/train/WorkoutPageHeader.tsx',
  'src/components/train/useWorkoutSummaryText.ts',
] as const;

/**
 * Authoritative AI guidelines, context builders, fact-checkers, and governed surfaces that MUST be
 * referenced by all AI features and functionality (AGENTS.md #14; enforced by Engine Suites 79 & 80).
 */
export const AI_GUIDELINES_SOURCE_CONTEXT = {
  guidelineModules: [
    'src/engine/contentStrategy.ts',
    'src/services/coachPersonalization.ts',
    'src/services/factChecks.ts',
  ],
  contextModules: [
    'src/services/coachContext.ts',
    'src/services/coachContextEnvelope.ts',
  ],
  sharedBriefModule: 'src/services/exerciseInsight.ts',
  transportModules: [
    'src/services/onDeviceModel.ts',
    'src/services/deviceModels.ts',
    'src/services/geminiFlashLite.ts',
    'api/coach/generate.ts',
  ],
  deterministicToolModules: [
    'src/services/coachTools.ts',
    'src/services/coachAnswers.ts',
    'src/services/coachInterventions.ts',
  ],
  governedAiSurfaces: [
    'src/services/exerciseCoachNote.ts',
    'src/services/workoutFinish.ts',
    'src/services/progressOverview.ts',
    'src/services/compositionOverview.ts',
    'src/services/aiAssistantService.ts',
  ],
} as const;

export interface SystemSwotEntry {
  id: string;
  title: string;
  summary: string;
  sourceFiles: string[];
  actionOrMitigation: string;
}

export interface SystemSwotEvaluation {
  strengths: SystemSwotEntry[];
  weaknesses: SystemSwotEntry[];
  opportunities: SystemSwotEntry[];
  risks: SystemSwotEntry[];
}

/**
 * Codified SWOT (Strengths, Weaknesses, Opportunities, Risks) evaluation of the current Treise system,
 * grounded in live engine, AI, design-system, and platform modules.
 */
export const SYSTEM_SWOT_EVALUATION: SystemSwotEvaluation = {
  strengths: [
    {
      id: 'swot-s1-deterministic-exercise-science',
      title: 'Single-Source Deterministic Exercise Science & Load Continuity',
      summary:
        'All physiological and progression math—RIR-adjusted Epley E1RM with >12-rep halving and 1.18x DB / 1.20x RDL / calisthenic multipliers, rep-range Double Progression, Cross-Environment Continuity bridging, Israetel/Schoenfeld volume landmarks (with 0.5x synergist credit), unified local muscle recovery + Amber Shield readiness, and published Kilgore/Poliquin/Grindem standards—lives in single canonical modules pinned by 80 engine suites.',
      sourceFiles: [
        'src/engine/e1rm.ts',
        'src/engine/progressionRules.ts',
        'src/engine/progression.ts',
        'src/engine/continuityEngine.ts',
        'src/engine/hypertrophyVolume.ts',
        'src/engine/recovery.ts',
        'src/engine/readiness.ts',
        'src/engine/kilgoreStandards.ts',
      ],
      actionOrMitigation: 'Keep all formula updates strictly additive inside their canonical engine owner.',
    },
    {
      id: 'swot-s2-zero-hallucination-hybrid-ai',
      title: 'Zero-Hallucination Hybrid AI with Fact-Based Fallbacks & QA Gates',
      summary:
        'All 6 AI surfaces pair on-device Gemini Nano / stateless gemini-3.5-flash-lite inference with deterministic fact builders (buildGoalDrivenLine1/Line2, buildSwappedExerciseCopy), numeric/unit factChecks, runReadAloudQaGate, and checkSummaryVoiceGuidelines, while all 21 state mutations run deterministically through coachTools.ts with diff receipts, HITL confirmations, and 1-tap Undo.',
      sourceFiles: [
        'src/engine/contentStrategy.ts',
        'src/services/coachPersonalization.ts',
        'src/services/factChecks.ts',
        'src/services/exerciseInsight.ts',
        'src/services/exerciseCoachNote.ts',
        'src/services/aiAssistantService.ts',
        'src/services/coachTools.ts',
      ],
      actionOrMitigation: 'Require every new AI prompt or surface to import contentStrategy + coachPersonalization and provide a verified deterministic fallback.',
    },
    {
      id: 'swot-s3-shift-nudge-design-system-and-canonical-ui',
      title: 'Shift Nudge × Apple HIG Design System & Unified Canonical Drill-Ins',
      summary:
        'A locked 4-Size (12/16/20/32px) × 4-Weight (400/500/600/700-at-32px) × 3-Ink (1.00/0.78/0.60) typography scale, semantic CSS tokens, >=44px touch targets, invariant logging table headers (SET | PREV | WEIGHT | REPS | RIR | DONE), and single canonical ExerciseDetailModal / ExerciseSwapModal / TrendChart components prevent visual fragmentation.',
      sourceFiles: [
        'src/styles/tokens.css',
        'src/index.css',
        'src/engine/knowledgeGraph.ts',
        'src/designSystem/DesignSystemApp.tsx',
        'src/components/train/ExerciseDetailModal.tsx',
        'src/components/train/ExerciseSwapModal.tsx',
      ],
      actionOrMitigation: 'Enforce APPROVED_COMPONENT_FILES freeze and design-system:sync on every UI change.',
    },
    {
      id: 'swot-s4-local-first-resilience-and-privacy',
      title: 'Zero-Latency Local-First Persistence & Privacy-Preserving Architecture',
      summary:
        'Immediate usePersistedState saves, cross-tab storage synchronization, quota-overflow cache eviction + SAVE_FAILED_EVENT alerts, automatic v10 schema migrations, spreadsheet import, and stateless wearable/LLM proxies keep workout and biometric history exclusively on the athlete device.',
      sourceFiles: [
        'src/services/storage.ts',
        'src/hooks/usePersistedState.ts',
        'public/privacy.html',
      ],
      actionOrMitigation: 'Maintain Suite 36f persistence checks and bundle secret scans on every build.',
    },
  ],
  weaknesses: [
    {
      id: 'swot-w1-starting-context-truncation-and-doc-drift',
      title: 'Historical Starting-Point Rule Truncation & Legacy Doc Drift (Remediated)',
      summary:
        'AGENTS.md had grown to 99.3 KB, exceeding the ~23.8 KB agent rule injection window and truncating the bottom 76% of the file (where Design System and AI details sat), while secondary docs (CONTINUOUS_GOVERNANCE_GUIDE.md) retained outdated pre-Shift-Nudge and Bubblewrap references.',
      sourceFiles: [
        'AGENTS.md',
        'CONTINUOUS_GOVERNANCE_GUIDE.md',
        'PRODUCT_GOVERNANCE.md',
      ],
      actionOrMitigation: 'Keep AGENTS.md under the 23.5 KB untruncated ceiling with all starting-point rules in Section 0, enforced by Suite 80.',
    },
    {
      id: 'swot-w2-monolithic-orchestrator-files',
      title: 'High Line Counts in Core Orchestrator & Test Files',
      summary:
        'Core orchestrators (src/App.tsx, src/components/train/TrainTab.tsx, src/services/aiAssistantService.ts, src/engine/knowledgeGraph.ts, and src/engine/__tests__/verifyEngine.ts) have large line counts that increase context overhead when editing.',
      sourceFiles: [
        'src/App.tsx',
        'src/components/train/TrainTab.tsx',
        'src/services/aiAssistantService.ts',
        'src/engine/__tests__/verifyEngine.ts',
      ],
      actionOrMitigation: 'Use modular test suites (*.suite.ts) and pure service builders (exerciseDetails.ts, exerciseInsight.ts) rather than adding inline component logic.',
    },
    {
      id: 'swot-w3-single-device-localstorage-bound',
      title: 'Single-Device Browser Storage Without Automatic Off-Device Backup',
      summary:
        'Storing data solely in on-device localStorage protects privacy and works offline, but clearing site data or losing a phone without exporting a JSON backup loses history.',
      sourceFiles: ['src/services/storage.ts'],
      actionOrMitigation: 'Request persistent browser storage (navigator.storage.persist) after workouts and surface 1-tap JSON backup export in Settings.',
    },
    {
      id: 'swot-w4-uncalibrated-cable-and-machine-stacks',
      title: 'Cross-Gym Pulley & Lever Ratio Variance on First Machine Swap',
      summary:
        'Because commercial cable stacks and lever machines vary in pulley mechanical advantage (1:1 vs 2:1), first-time machine swaps use EFFORT_ONLY opening-set calibration rather than an exact kilogram conversion.',
      sourceFiles: ['src/engine/continuityEngine.ts', 'src/services/exerciseInsight.ts'],
      actionOrMitigation: 'State opening-set machine calibration clearly in Line 1/Line 2 and auto-recalibrate remaining sets after Set 1 RIR is logged.',
    },
  ],
  opportunities: [
    {
      id: 'swot-o1-encrypted-opt-in-backup',
      title: 'Zero-Knowledge Client-Side Encrypted Backup & Restore',
      summary:
        'Extend storage.ts export/import with optional client-side encrypted backup (e.g., passkey/passphrase-encrypted snapshot or Android Auto Backup) without storing plaintext health data on servers.',
      sourceFiles: ['src/services/storage.ts', 'src/components/auth/ProfileSettingsSections.tsx'],
      actionOrMitigation: 'Build additively on existing exportAllUserDataJSON / importUserDataJSON JSON schema (services/storage.ts).',
    },
    {
      id: 'swot-o2-google-health-web-oauth',
      title: 'Google Health API OAuth Proxy for Web-Only Fitbit/Pixel Users',
      summary:
        'Complement the native Android TWA HealthConnectBridge.kt by wiring the Google Health Web API proxy in api/ once Google Cloud credentials are provisioned, restoring direct web browser sync after the Nov 2026 legacy Fitbit Web API sunset.',
      sourceFiles: ['src/services/healthConnectBridge.ts', 'src/services/fitbitService.ts'],
      actionOrMitigation: 'Add server-side token exchange in api/ while keeping secrets strictly in Vercel environment variables.',
    },
    {
      id: 'swot-o3-block-over-block-mesocycle-comparison',
      title: 'Longitudinal 6-Week Cycle-Over-Cycle Progress Comparison',
      summary:
        'Leverage existing planStartWorkouts, buildExerciseInsight, and calculateWeeklyMuscleVolumeBreakdown to compare Cycle 1 vs Cycle 2 strength and volume gains inside existing ProgressChartCard and ExerciseDetailModal views.',
      sourceFiles: ['src/services/progressSeries.ts', 'src/services/exerciseDetails.ts'],
      actionOrMitigation: 'Reuse TrendChart and ProgressChartCard without introducing new chart components.',
    },
    {
      id: 'swot-o4-modular-suite-extraction',
      title: 'Continued Modularization of verifyEngine.ts & Service Hooks',
      summary:
        'Continue extracting domain test suites (*.suite.ts) and pure view-model helpers so verification remains fast, readable, and easy to audit.',
      sourceFiles: ['src/engine/__tests__/verifyEngine.ts'],
      actionOrMitigation: 'Keep all new regression checks in focused *.suite.ts modules imported by verifyEngine.ts.',
    },
  ],
  risks: [
    {
      id: 'swot-r1-llm-model-drift',
      title: 'Upstream Model Behavioral Drift (Gemini Flash-Lite & Chrome Gemini Nano)',
      summary:
        'Silent provider updates to gemini-3.5-flash-lite or Chrome Prompt API can shift tone, echo prompts, or invent numbers.',
      sourceFiles: [
        'src/services/onDeviceModel.ts',
        'src/services/geminiFlashLite.ts',
        'src/engine/contentStrategy.ts',
        'src/services/coachPersonalization.ts',
      ],
      actionOrMitigation: 'Strict pre-render gates (factChecks.ts, runReadAloudQaGate, checkSummaryVoiceGuidelines) reject non-compliant text and fall back to deterministic copy.',
    },
    {
      id: 'swot-r2-ui-and-engine-sprawl',
      title: 'Unapproved Component Creation or Shadow Engine Duplication',
      summary:
        'Without automated gates, future feature work risks creating duplicate drill-in modals, off-scale typography, or parallel progression/summary calculators.',
      sourceFiles: [
        'src/engine/governance.ts',
        'src/engine/__tests__/singleEngineAndCanonicalUi.suite.ts',
      ],
      actionOrMitigation: 'Enforce CANONICAL_ARCHITECTURE_REGISTRY, APPROVED_COMPONENT_FILES freeze, and Suites 47, 79, and 80 in CI.',
    },
    {
      id: 'swot-r3-android-twa-bridge-overwrite',
      title: 'Accidental Bubblewrap Regeneration Wiping Native Kotlin Bridges',
      summary:
        'Running bubblewrap update/build regenerates the Android wrapper and deletes custom HealthConnectBridge.kt and ScaleBridge.kt native code; ML Kit GenAI also blocks background webview inference.',
      sourceFiles: ['app/build.gradle', 'scripts/verifyPlayStoreReady.mjs'],
      actionOrMitigation: 'Build Android releases exclusively via ./gradlew bundleRelease and verify native bridge integrity with npm run verify:playstore.',
    },
    {
      id: 'swot-r4-wearable-api-outages',
      title: 'Third-Party Wearable OAuth / Rate-Limit Failures (Whoop / Google Health)',
      summary:
        'External wearable APIs can rate-limit, expire refresh tokens, or return partial telemetry on training days.',
      sourceFiles: ['api/whoop/biometrics.ts', 'src/services/whoopService.ts', 'src/engine/recovery.ts', 'src/engine/readiness.ts'],
      actionOrMitigation: 'Gracefully degrade to local muscle recovery windows (recovery.ts) and advisory readiness indicators so wearable outages never block a workout.',
    },
  ],
};

export interface DesignHeuristicRule {
  id: string;
  pillar: 'Visual Design' | 'Content Design' | 'Interaction Design';
  principle: string;
  rule: string;
}

export const CODIFIED_DESIGN_HEURISTICS: DesignHeuristicRule[] = [
  {
    id: 'vd-1',
    pillar: 'Visual Design',
    principle: 'Simplicity',
    rule: 'Achieve a clean aesthetic by stripping away non-essential elements (no unlabeled progress bars or competing session tabs).',
  },
  {
    id: 'vd-2',
    pillar: 'Visual Design',
    principle: 'Hierarchy',
    rule: 'Guide attention through size, color, and placement—1 primary focal point per screen.',
  },
  {
    id: 'vd-3',
    pillar: 'Visual Design',
    principle: 'Consistency',
    rule: 'Maintain uniform visual styles, 3-tier typography (min 12px), and 1.5px–2px stroke icons.',
  },
  {
    id: 'vd-4',
    pillar: 'Visual Design',
    principle: 'Negative Space',
    rule: 'Use generous padding and dark-glass contrast to prevent clutter and elevate Exercise #1 above the fold.',
  },
  {
    id: 'vd-5',
    pillar: 'Visual Design',
    principle: 'Emotional Resonance',
    rule: 'Each hue does one job so a screen reads at a glance (COLOUR_ROLES in src/styles/semanticTokens.ts): white acts and selects, mint is progress only, amber is the wrong way or take care, red is stop or error and never training data, blue is a device reading, copper is the coach\'s signature, the slate ramp is neutral data.',
  },
  {
    id: 'vd-6',
    pillar: 'Visual Design',
    principle: 'Context & Relevance',
    rule: 'Always surface only the context relevant to the active workout and available equipment.',
  },
  {
    id: 'cd-1',
    pillar: 'Content Design',
    principle: 'Clarity & Conciseness',
    rule: 'Use plain, direct consumer English so users immediately know what to train and what to lift.',
  },
  {
    id: 'cd-2',
    pillar: 'Content Design',
    principle: 'Scannability',
    rule: 'Structure session goals with concise bullet checklists and tabular monospace numbers.',
  },
  {
    id: 'cd-3',
    pillar: 'Content Design',
    principle: 'User-Centric Language',
    rule: 'Zero internal UX or academic jargon (never expose OOUX, PKG, Canonical Vector, or SFR).',
  },
  {
    id: 'cd-4',
    pillar: 'Content Design',
    principle: 'Consistent Tone & Voice',
    rule: 'Authoritative, encouraging coach voice grounded in exercise physiology.',
  },
  {
    id: 'cd-5',
    pillar: 'Content Design',
    principle: 'Contextual Help',
    rule: 'Deliver microcopy (e.g., muscle recovery hours, why an exercise swap works) right where decisions happen.',
  },
  {
    id: 'cd-6',
    pillar: 'Content Design',
    principle: 'Opinionated',
    rule: 'Tell the user exactly what session is Up Next and what weight/reps to hit—never dump a menu of competing workouts.',
  },
  {
    id: 'id-1',
    pillar: 'Interaction Design',
    principle: 'Intuitiveness',
    rule: 'Align interactions with existing mental models and single-tap gym-floor ergonomics.',
  },
  {
    id: 'id-2',
    pillar: 'Interaction Design',
    principle: 'Responsiveness & Feedback',
    rule: 'Provide immediate visual and haptic feedback on set completion, PRs, and equipment switches.',
  },
  {
    id: 'id-3',
    pillar: 'Interaction Design',
    principle: 'Forgiveness & Error Prevention',
    rule: 'Include undo toasts for set deletion, safe rest-day logging without calendar penalties, and biomechanical swap guardrails.',
  },
  {
    id: 'id-4',
    pillar: 'Interaction Design',
    principle: 'Efficiency',
    rule: 'Auto-propagate working weight/reps to subsequent sets and tuck secondary controls into a single drawer.',
  },
  {
    id: 'id-5',
    pillar: 'Interaction Design',
    principle: 'Accessibility',
    rule: 'Enforce >=44px touch targets, ARIA roles, and WCAG AA contrast.',
  },
  {
    id: 'id-6',
    pillar: 'Interaction Design',
    principle: 'Adaptability',
    rule: 'Adapt seamlessly to skipped days (Asynchronous Hypertrophy Queue) and changing locations (Gym, Home, Travel).',
  },
  {
    id: 'id-7',
    pillar: 'Interaction Design',
    principle: 'Progressive Disclosure',
    rule: 'Show only the Up Next session and progress checklist by default; reveal gear/split overrides on demand.',
  },
];

export const COMPETITOR_COMPARISON_MATRIX: CompetitorMatrixRow[] = [
  {
    id: 'cmp-session-guidance',
    feature: 'Session-to-Session Actionable Targets ("What to Lift Today")',
    category: 'Session Coaching & Progression',
    governanceStatus: 'locked',
    userValueProposition:
      'Tells you the exact weight and reps needed on every set today to beat last session.',
    headstrong: {
      rating: 'leader',
      summary:
        'Explicit "How to Make Progress Today" checklist + per-exercise Double Progression (+1 rep or +2.5kg/+2kg).',
    },
    rpHypertrophy: {
      rating: 'leader',
      summary: 'Prescribes weight/rep targets based on post-set RIR & pump ratings ($35/mo).',
    },
    fitbod: {
      rating: 'partial',
      summary: 'Generates weights algorithmically, but often fluctuates unpredictably session to session.',
    },
    hevyStrong: {
      rating: 'none',
      summary: 'Passive digital notebook—shows last time’s numbers, but never tells you what to aim for today.',
    },
    whoopAthlytic: {
      rating: 'none',
      summary: 'Tracks cardiovascular strain and recovery only; no set/rep progression.',
    },
  },
  {
    id: 'cmp-cross-implement',
    feature: 'Cross-Equipment Progress Continuity (Barbell ↔ Dumbbell ↔ TRX/BW)',
    category: 'Session Coaching & Progression',
    governanceStatus: 'locked',
    userValueProposition:
      'Swapping a Barbell Bench Press for Dumbbells or TRX keeps your strength curve and targets unified.',
    headstrong: {
      rating: 'leader',
      summary:
        'Unified 13-family movement vectors with 1.18x DB & 1.20x RDL biomechanical load conversion.',
    },
    rpHypertrophy: {
      rating: 'none',
      summary: 'Swapping an exercise mid-mesocycle resets weight/rep history for the new movement.',
    },
    fitbod: {
      rating: 'partial',
      summary: 'Estimates starting weights from general muscle strength, but tracks history per exercise.',
    },
    hevyStrong: {
      rating: 'none',
      summary: 'Strict per-exercise silos—switching equipment breaks your progress chart.',
    },
    whoopAthlytic: {
      rating: 'none',
      summary: 'No exercise progression tracking.',
    },
  },
  {
    id: 'cmp-location-switching',
    feature: '1-Tap Gym ↔ Home (DB, Bench, TRX, Bar) ↔ Travel (Bodyweight) Adaptation',
    category: 'Equipment & Location Context',
    governanceStatus: 'progressing',
    userValueProposition:
      'Can’t make the gym? Tap "At Home" or "Travel" to convert today’s workout to your available gear.',
    headstrong: {
      rating: 'leader',
      summary:
        '1-tap location bar converts today’s entire session to matched Home (DB/Bench/TRX/Bar) or Travel movements.',
    },
    rpHypertrophy: {
      rating: 'none',
      summary: 'Requires manually rebuilding a separate mesocycle template for home or travel.',
    },
    fitbod: {
      rating: 'leader',
      summary: 'Supports multiple gym profiles, though swaps sometimes alter the intended split structure.',
    },
    hevyStrong: {
      rating: 'none',
      summary: 'Requires manually swapping every exercise one by one or maintaining duplicate routines.',
    },
    whoopAthlytic: {
      rating: 'none',
      summary: 'Not applicable.',
    },
  },
  {
    id: 'cmp-biomechanical-swaps',
    feature: 'Biomechanical Movement Family Swap Guardrails',
    category: 'Exercise Database & Swaps',
    governanceStatus: 'locked',
    userValueProposition:
      'Guarantees a Chest Press only swaps with real Chest Press alternatives (never crunches or pushdowns).',
    headstrong: {
      rating: 'leader',
      summary:
        '13 movement families with plain-English "Why It Works" rationale and location filter pills.',
    },
    rpHypertrophy: {
      rating: 'leader',
      summary: 'Curated muscle-group exercise slots per mesocycle.',
    },
    fitbod: {
      rating: 'partial',
      summary: 'Sometimes suggests mismatched accessory movements when filtering by broad muscle group.',
    },
    hevyStrong: {
      rating: 'partial',
      summary: 'Filters by broad muscle group (e.g., "Chest" mixes compound presses and flyes).',
    },
    whoopAthlytic: {
      rating: 'none',
      summary: 'Not applicable.',
    },
  },
  {
    id: 'cmp-volume-landmarks',
    feature: 'Muscle-Specific Hypertrophy Volume Landmarks (Delts/Calves vs. Hams)',
    category: 'Hypertrophy Science Engine',
    governanceStatus: 'locked',
    userValueProposition:
      'Prescribes 16–26 weekly sets for fast-recovering Side Delts/Calves and 10–16 sets for high-fatigue Hamstrings.',
    headstrong: {
      rating: 'leader',
      summary:
        'Built-in Israetel/Schoenfeld MV/MEV/MAV/MRV landmarks across 12 muscles + 0.5x compound synergist credit.',
    },
    rpHypertrophy: {
      rating: 'leader',
      summary: 'Pioneered MEV-to-MRV volume progression, though synergist sets are not always explicitly totaled.',
    },
    fitbod: {
      rating: 'none',
      summary: 'Uses opaque muscle recovery percentages rather than evidence-based weekly set landmarks.',
    },
    hevyStrong: {
      rating: 'partial',
      summary: 'Counts weekly sets per muscle, but uses generic flat targets without recovery landmarks.',
    },
    whoopAthlytic: {
      rating: 'none',
      summary: 'No hypertrophy set volume tracking.',
    },
  },
  {
    id: 'cmp-wearable-autoregulation',
    feature: 'Wearable Sleep/HRV Auto-Regulation & Streak Protection',
    category: 'Biometrics & Wearables',
    governanceStatus: 'progressing',
    userValueProposition:
      'Automatically holds weights steady and protects your streak when sleep or HRV drops.',
    headstrong: {
      rating: 'leader',
      summary:
        '14-day HRV/RHR/Sleep Z-score triggers Recovery Shield (holds load, 2–3 RIR, streak safe) or a Primed day to push.',
    },
    rpHypertrophy: {
      rating: 'partial',
      summary: 'Relies on manual subjective soreness/recovery questions rather than automatic wearable sync.',
    },
    fitbod: {
      rating: 'partial',
      summary: 'Syncs Apple Health calories/workouts, but does not auto-regulate RIR or protect streaks from HRV.',
    },
    hevyStrong: {
      rating: 'none',
      summary: 'No biometric readiness or auto-regulation.',
    },
    whoopAthlytic: {
      rating: 'leader',
      summary: 'Best-in-class HRV/Sleep recovery scoring, but disconnected from gym weight/rep prescriptions.',
    },
  },
  {
    id: 'cmp-strength-standards',
    feature: 'Bodyweight-Adjusted Strength Standards (DOTS & 6-Pillar Radar)',
    category: 'Hypertrophy Science Engine',
    governanceStatus: 'locked',
    userValueProposition:
      'Benchmarks your Squat, Hinge, Push, Pull, and Cardio Engine against international bodyweight ratios.',
    headstrong: {
      rating: 'leader',
      summary:
        'Official DOTS polynomial + 7-day EMA bodyweight + exact reps needed at current weight to rank up.',
    },
    rpHypertrophy: {
      rating: 'none',
      summary: 'Focuses strictly on hypertrophy mesocycles; no relative strength standards or DOTS.',
    },
    fitbod: {
      rating: 'partial',
      summary: 'Shows proprietary muscle strength scores, not official powerlifting/bodyweight standards.',
    },
    hevyStrong: {
      rating: 'partial',
      summary: 'Shows basic 1RM estimates per lift without DOTS or 7-day bodyweight EMA smoothing.',
    },
    whoopAthlytic: {
      rating: 'partial',
      summary: 'Tracks VO2Max and RHR only.',
    },
  },
];

const GOVERNANCE_STORAGE_KEY = 'treise_governance_v1';
const LEGACY_GOVERNANCE_STORAGE_KEY = 'headstrong_governance_v1';

export function loadGovernanceItems(): GovernanceChangeItem[] {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw =
        localStorage.getItem(GOVERNANCE_STORAGE_KEY) ||
        localStorage.getItem(LEGACY_GOVERNANCE_STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as GovernanceChangeItem[];
        const savedMap = new Map(saved.map((item) => [item.id, item]));
        return INITIAL_GOVERNANCE_ITEMS.map((init) => {
          const override = savedMap.get(init.id);
          return override
            ? {
                ...init,
                status: override.status,
                userNote: override.userNote,
              }
            : init;
        });
      }
    }
  } catch (e) {
    console.error('Failed to load governance state:', e);
  }
  return INITIAL_GOVERNANCE_ITEMS;
}

export function saveGovernanceItems(items: GovernanceChangeItem[]): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(GOVERNANCE_STORAGE_KEY, JSON.stringify(items));
    }
  } catch (e) {
    console.error('Failed to save governance state:', e);
  }
}
