/**
 * The binding rules for code in this repository, each checked by suite 85 or audit:duplicates:
 * CANONICAL_ARCHITECTURE_REGISTRY (one owner per domain, its owned and retired symbols and forbidden
 * patterns), APPROVED_COMPONENT_FILES, and the design-system and AI-guideline contexts. The background
 * that explains them (change ledger, SWOT, heuristics, competitor matrix) is governanceBackground.ts.
 */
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
    domain: 'Pain, Injury, Eating & Warning-Symptom Wording and Body Parts',
    kind: 'engine',
    canonicalFiles: ['src/engine/safetySignals.ts'],
    additiveRule: 'Decide what counts as urgent, pain, discomfort or a food risk (an eating disorder, going without food, a condition that changes what to eat), and which body part text names, only in safetySignals.ts; a food risk holds for the rest of the conversation and from saved memories; food can still be logged then, with no figures. The safety gate, note classifier, memory categories and contraindications call it.',
    ownedSymbols: ['classifySafetySignal', 'needsSafetyReply', 'reportsPainOrDiscomfort', 'detectBodyParts', 'exerciseStressesBodyPart', 'MEDICAL_TOPIC_PATTERNS', 'LOW_INTAKE_KCAL', 'asksAboutFoodOrWeight', 'foodRiskAcross', 'withoutFoodOrWeightFigures'],
    retiredSymbols: ['URGENT_SYMPTOMS', 'PAIN_WORDS', 'CONTRAINDICATION_RULES', 'BODY_PART_EXERCISE_HINTS'],
  },
  {
    id: 'canon-nutrition',
    domain: 'Food Eaten, Targets, Meals and Who Sees Them',
    kind: 'engine',
    canonicalFiles: ['src/engine/nutrition.ts', 'src/engine/energyTargets.ts', 'src/engine/foodList.ts', 'src/engine/foodRequests.ts', 'src/engine/productFood.ts', 'src/services/foodBarcode.ts', 'src/services/foodPhoto.ts', 'src/services/nutritionAccess.ts', 'api/foods/barcode.ts', 'api/_lib/foodStore.ts'],
    additiveRule: 'Work out a food day, a swap, meals fitted to a target or a pasted plan only in nutrition.ts; work out calories and protein from weight and goal only in energyTargets.ts, at the goal\'s own pace (GOAL_RATE); targets come only from there, never typed or taken from a plan; read food said in a sentence, and answer food questions, only in foodRequests.ts, on the phone (PHONE_ONLY_TOOLS); read and look up a barcode only in foodBarcode.ts; guess a food photo only in foodPhoto.ts, as a best guess the athlete checks before anything is added; check a product only in productFood.ts, on the phone and the server alike; add to the shared food list only through api/foods/barcode.ts, once per barcode and with nothing about the person; add foods only to foodList.ts with their USDA record; take training or rest only from the Workout week (isWorkoutTrainingDay); ask canSeeNutrition before showing anything about Nutrition. An unknown figure is never zero. No target under 18, when underweight and losing, or under LOWEST_DAILY_KCAL.',
    ownedSymbols: ['buildFoodDay', 'summarizeMeal', 'macroShares', 'recentFoods', 'foodSwaps', 'parseMealPlan', 'fitMeals', 'followGoal', 'workOutTarget', 'restingKcal', 'proteinTargetG', 'describeFoodDay', 'COMMON_FOODS', 'readFoodRequest', 'applyFoodRequest', 'answerFoodQuestion', 'lookUpBarcode', 'shareScannedFood', 'decodeBarcodeLine', 'foodFromProduct', 'readLabelFood', 'canSeeNutrition', 'isNutritionCode'],
    retiredSymbols: ['dayKindFor', 'activityOf', 'planTargetIsChoice', 'isTargetTooLow'],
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
    ownedSymbols: ['CONTROLLED_VOCABULARY', 'planForProgramIn', 'repsInTankLabel', 'trainingLocationLabel', 'TRAINING_LOCATION_OPTIONS', 'recoveryLevelLabel', 'plainLanguagePromptRule', 'plainLanguageRewrite', 'anatomyJargonIn', 'vagueTermIn'],
    forbiddenPatterns: ["'Bodyweight / No equipment'"],
  },
  {
    id: 'canon-object-model',
    domain: 'Objects, Attributes, Relationships & Actions (OOUX)',
    kind: 'engine',
    canonicalFiles: ['src/engine/objectModel.ts'],
    additiveRule: 'Define objects, their relationships and every athlete-facing action once in OBJECT_MODEL / ACTIONS; every coach tool must be an ACTION, and questions never run actions (messageAllowsActions). What screens may show is each object\'s exposure plus UI_EXPOSURE_TOPICS: in-context insights sit on the object they change, coach-only topics (joint load, the science library) get no card or page, and the coach can read all of them. What athletes call each object, attribute and instance (synonyms such as "leaner" for body fat, "belly" for the waist tape, "put on weight" for bodyweight) is its `terms` in OBJECT_MODEL, and every message is read through mentionsIn; never write another word list for objects in a service.',
    ownedSymbols: ['OBJECT_MODEL', 'UI_EXPOSURE_TOPICS', 'ACTIONS', 'SCREEN_ACTIONS', 'SYSTEM_EVENTS', 'actionFor', 'messageAllowsActions', 'objectRelationships', 'schemaProblems', 'MEASURING_TERMS', 'CHANGE_TERMS', 'AVAILABILITY_TERMS', 'RELATIVE_DAY_TERMS', 'mentionsIn', 'termsPattern', 'readingTerms', 'readingCharts', 'TAPE_READINGS', 'COMPOSITION_READINGS'],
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
    ownedSymbols: ['HYPERTROPHY_VOLUME_LANDMARKS', 'MUSCLE_TO_VOLUME_KEY', 'calculateWeeklyMuscleVolume', 'getGoalAdaptedVolumeRange', 'plannedWeeklyMuscleSets', 'activePlanWeekVolume', 'muscleVolumeBreakdownOf', 'sessionPlanWeekSets', 'muscleVolumeScale', 'muscleVolumeZone'],
    retiredSymbols: ['MUSCLE_TO_GRAPH_KEY', 'PRIMARY_MUSCLE_TO_GRAPH_KEY', 'evaluateVolumeStatus'],
  },
  {
    id: 'canon-recovery-readiness',
    domain: 'Unified Local Muscle Recovery & Systemic Readiness (Amber Shield)',
    kind: 'engine',
    canonicalFiles: ['src/engine/recovery.ts', 'src/engine/readiness.ts'],
    additiveRule: 'Extend local recovery windows and readiness scoring in recovery.ts / readiness.ts; never compute separate recovery scores per tab. Low recovery limits the weight only (applyRecoveryModulation, opt-in); every surface words it with the LOW_RECOVERY_* sentences, never "drop a set" or "2–3 reps in the tank".',
    ownedSymbols: ['applyRecoveryModulation', 'LOW_RECOVERY_ADVICE_SHORT', 'LOW_RECOVERY_OPTION_SENTENCE', 'LOW_RECOVERY_DEFAULT_SENTENCE', 'LOW_RECOVERY_COACH_PROMPT', 'restDayLines'],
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
    additiveRule: 'Add science principles, joint load signals, and athlete insight nodes to knowledgeGraph.ts rather than creating a second graph. App.tsx builds the one graph; screens, the coach and its services read derived facts (goals, goalExpectation, bodyComposition, planGoalStory, stepsSummary, whoopSummary) from it and use knowledgeGraphFor only when none was passed. audit:duplicates allows the builders only in the files it lists.',
    ownedSymbols: ['buildAthleteKnowledgeGraph', 'knowledgeGraphFor', 'buildBodyCompositionKnowledgeGraph'],
  },
  {
    id: 'canon-wearable-readings',
    domain: 'Wearable and Scale Readings: Daily Steps, 7-Day Average, Latest WHOOP Values',
    kind: 'engine',
    canonicalFiles: ['src/engine/wearableReadings.ts'],
    additiveRule: 'A day\'s steps are its highest count up to today (dailySteps); averages, the steps chart, the graph\'s stepsSummary (numbers, the model\'s fact and the coach\'s progress and improve sentences) and the latest WHOOP values with the coach\'s sentence (whoopSummary) are built only here. The Progress cards, the coach\'s answers and openings and the model\'s facts read them from the graph; never count steps or pick a latest WHOOP reading anywhere else.',
    ownedSymbols: ['readingsByDay', 'dailySteps', 'stepsOnDate', 'recentStepDays', 'averageRecentSteps', 'workoutStrainPoints', 'buildWhoopSnapshot', 'buildStepsSummary', 'buildWhoopSummary'],
    retiredSymbols: ['buildStepsCoachingSummary', 'StepsCoachingSummary', 'buildWhoopCoachingSummary'],
  },
  {
    id: 'canon-periodisation',
    domain: 'Training Block: Accumulation, Intensification, Realisation (Sets, RIR, Rep Shift, Load Rule per Week)',
    kind: 'engine',
    canonicalFiles: ['src/engine/periodization.ts'],
    additiveRule: 'Week-by-week sets, reps in reserve, rep-range shifts and load rules come only from BLOCK_WEEKS (blockSetCount, blockRir, blockRepRange, blockHoldsLoad); phase names and descriptions from BLOCK_PHASE_LABEL / BLOCK_PHASE_DESCRIPTION (industry terms: calibration, accumulation, intensification, realisation); calibration from isCalibrationWeek; timing changes from assessBlockTiming. Screens describe a plan week only through describePlanWeek. Never write a week table or phase name in a plan, screen or prompt.',
    ownedSymbols: ['BLOCK_WEEKS', 'RETURN_AFTER_GAP_DAYS', 'markFirstWorkoutBack', 'daysSinceLastWorkout', 'blockSetCount', 'blockRir', 'blockRepRange', 'GOAL_BLOCK_RULES', 'BLOCK_PHASE_LABEL', 'BLOCK_PHASE_DESCRIPTION', 'BLOCK_PHASE_PURPOSE', 'BLOCK_PHASE_GOAL_VALUE', 'blockWeekLine', 'STRENGTH_SHOWS_IN', 'isCalibrationWeek', 'assessBlockTiming', 'liftTrend'],
    retiredSymbols: ['getRecommendedSetsForWeek', 'MESO_WEEK_PHASE_NAMES', 'GOAL_PHASE3_SUMMARY'],
  },
  {
    id: 'canon-workout-briefing',
    domain: 'Workout Briefing: Week Line and Workout Line Before the First Set',
    kind: 'engine',
    canonicalFiles: ['src/services/workoutBriefing.ts'],
    additiveRule: 'The Workout tab shows no briefing card (removed in H1-19 as bloat: the exercise list leads, logging a set starts the workout, recovery news shows in the recovery advisory); these builders stay for the coach and any future surface. The briefing reads like an exercise card: a `.wk-label` eyebrow (`Week {n} of {total}`, plus typicalWorkoutMinutes when a workout has been timed; never estimated) over a `.wk-h1` header, the phase goal (blockPhaseBrief: BLOCK_PHASE_GOAL_VALUE job, the Program page\'s own words) and two lines drawn by CoachSummaryText, with no image (white, then paler). Line 1 is `Phase N [how the phase gets there].` (blockPhaseBrief; a new lifter\'s first week says it finds starting weights; a plan that does not follow the block shows its own phase summary). Line 2 always starts with "Today" and comes only from buildWorkoutBriefingLine: the one thing that changes today, else what changes since the last time this workout was done (describeChangesSinceLastTime: sets against that workout, weights from each card\'s explainExerciseLoad, one lift named, more counted). buildWorkoutBriefingLine picks one case in a fixed order (calibration, first workout back, lighter weights chosen, muscles recovering, low recovery, changed exercises, first week of a new plan building on earlier lifts, first time, second workout today, otherwise the changes since last time). Low-recovery wording uses the LOW_RECOVERY_* sentences; never let a high score override a week that leaves 3 or more reps in the tank.',
    ownedSymbols: ['buildWorkoutBriefingLine', 'describeChangesSinceLastTime', 'typicalWorkoutMinutes', 'measuredWorkoutMinutes', 'planWorkoutFacts'],
    retiredSymbols: ['briefingIllustration', 'CARD_BACKDROP_ILLUSTRATION_STYLE'],
  },
  {
    id: 'canon-plan-goal-story',
    domain: 'Program Page: Is the Plan Getting the Athlete to Their Goal (Verdict, Phases, Main Lifts)',
    kind: 'engine',
    canonicalFiles: ['src/services/athleteGoals.ts', 'src/engine/muscleBuildingProgram.ts'],
    additiveRule: 'The Progress goal takeaway for the chosen goal leads with the same verdict and line 1 (buildGoalCardSummaries with planGoalStory), then what is realistic, so the two goal cards never disagree. The Program verdict and its two lines come only from buildPlanGoalStory (the chosen goal\'s signs, weightPace, main-lift estimated max since the plan began); the phases as jobs for the goal only from buildPlanRoadmap with BLOCK_PHASE_GOAL_VALUE; main lifts only from planMainLiftIds. The Program page, the coach opening, answerPlanGoal and the coach context all read these; never word a verdict or a phase job anywhere else. What is realistic for a goal (weight, waist, body fat, main lifts over the plan\'s own length) and whether the athlete is tracking on it come only from buildGoalExpectationProfile (goalExpectations / checkGoalExpectation / describeGoalExpectation), the Goal object\'s `expectation` and `tracking` attributes, carried by the knowledge graph as `goalExpectation`. The Program verdict, the Main goal card, the Body card, the Strength card, the coach context and answerGoalExpectation all read that one value (the coach routes on the Goal\'s athlete terms via mentionsIn); never compute a goal range anywhere else.',
    ownedSymbols: ['planWeekForecast', 'doFirstWorkoutNumbers', 'workoutsLeftInOrder', 'buildPlanGoalStory', 'PLAN_GOAL_VERDICT_LABEL', 'buildPlanRoadmap', 'planMainLiftIds', 'planLiftChanges', 'goalExpectations', 'checkGoalExpectation', 'describeGoalExpectation', 'buildGoalExpectationProfile', 'buildActivePlanGoalStory'],
    retiredSymbols: ['planWeekCarryOver'],
  },
  {
    id: 'canon-week-in-review',
    domain: 'Week in Review and Training Reminders (the Weekly Summary, Android Notifications)',
    kind: 'engine',
    canonicalFiles: ['src/services/weeklySummary.ts', 'src/services/nativeReminders.ts', 'src/components/program/WeekInReviewScreen.tsx'],
    additiveRule: 'Once a week, Sunday 6 PM to Monday noon, a compact card on Program opens the Week in review screen (WeekInReviewScreen); one object (buildWeeklySummary) feeds the card, the screen and the coach (weeklySummaryFacts): the weekly workouts goal (weeks in a row or workouts done), hard sets logged and the change on last week, personal bests (personalBestsIn) and new strength levels (strengthLevelUps), estimated max rises or, in a short week, the kept ones, hard sets each week of the block, the muscles on target as the This week card judges them (weeklyMuscleSummary), the phase and weight pace, and the next plan workout by the Program page\'s phase name. Notifications only on the Android app, worked out on the phone: the week (buildWeekReminder), the week in review (buildWeekSummaryReminder, never after a week with no workouts), a strength level (buildStrengthLevelReminder, once in 14 days) and a weekend top-up for a small muscle with no hard sets (buildTopUpReminder); planReminders keeps 1 a day and 2 a week. Never about a missed day or a streak.',
    ownedSymbols: ['buildWeeklySummary', 'weeklySummaryWeek', 'weeklySummaryFacts', 'strengthLevelUps', 'strengthLevelUp', 'WeekInReviewScreen', 'WEEKLY_SUMMARY_NOTIFY_AT', 'buildWeekReminder', 'buildWeekSummaryReminder', 'buildTopUpReminder', 'buildStrengthLevelReminder', 'planReminders', 'syncTrainingReminders', 'REMINDERS_PER_DAY', 'REMINDERS_PER_WEEK'],
    retiredSymbols: ['syncWeekReminder'],
  },
  {
    id: 'canon-training-schedule',
    domain: 'When Workouts Happen: Training Days, the Plan Queue and the Week Strip',
    kind: 'engine',
    canonicalFiles: ['src/services/sessionSchedule.ts'],
    additiveRule: 'Training days decide WHEN, the plan queue decides WHAT comes next, recovery only checks (H1-19): recoveryClashOn flags a planned day whose most-trained muscles won\'t have recovered by the end of that day (counting the workouts planned before it), names the next plan workout this week that has, and the Workout tab offers it to do first on the day; nothing moves on its own. The athlete\'s days are `habitAnchor.preferredDays` (undefined = never asked, [] = "It varies") read only through trainingDaysOf / trainingDaysAnswered. Dates are derived, never stored per workout: the Workout strip (buildWeekStrip), Program > This week (datesForWorkoutsLeft, plannedDayLabel), Goal settings, onboarding and the coach tool all use these. A passed training day without a workout is shown quietly (missed), never red or "behind"; the workout is still next, and its Program row says which day was missed (missedDaysLabel) unless another day made it up. A new athlete\'s plan follows the number of days (planTypeForTrainingDays) and the weekly sessions goal is that number (sessionsPerWeekTarget). Signing up opens on a workout whatever day it is: firstWorkoutWeekChanges adds today for that week only, never to the days chosen. Never place workouts on dates anywhere else.',
    ownedSymbols: ['workoutWeekFor', 'isWorkoutTrainingDay', 'buildWeekStrip', 'recoveryClashOn', 'recoveryClashLines', 'TRAINING_WEEKDAYS', 'MIN_TRAINING_DAYS', 'FOUR_DAY_PLAN_FROM_DAYS', 'trainingDaysOf', 'trainingDaysAnswered', 'planTypeForTrainingDays', 'formatTrainingDays', 'backToBackTrainingDays', 'weekdaysNamedIn', 'upcomingTrainingDates', 'datesForWorkoutsLeft', 'plannedDayLabel', 'missedDaysLabel', 'nextTrainingDateFrom', 'weekdayOf', 'cleanWeekDayChanges', 'weekChangesFor', 'addDaysThisWeek', 'firstWorkoutWeekChanges', 'isTrainingDate', 'trainingDaysThisWeek', 'forecastPlanWeek', 'upcomingDaysThisWeek'],
    retiredSymbols: [],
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
    ownedSymbols: ['coachReplyVoiceIssues', 'resolveFollowUpQuestion', 'resolveDayScopeFollowUp', 'dayChangePrompt', 'CoachTurnSubject', 'SUMMARY_CLAIM_RULES', 'summaryClaimProblem', 'soundsLikeSurveillance'],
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
    id: 'canon-object-rows',
    domain: 'One Row per Object (Exercise, Workout, Session, Set; then Muscle, Phase, Body part)',
    kind: 'ui_surface',
    canonicalFiles: ['src/components/common/ObjectRow.tsx'],
    additiveRule:
      'Draw every list row of an OBJECT_MODEL object with ObjectRow or its object wrapper (ExerciseRow, WorkoutRow): name, one metadata line in the object\'s fixed order joined with " · ", one figure on the right, a chevron when it opens. Statuses: done tick, the one filled pill for the current one, upcoming as its date. Spec: ds-object-rows.',
    ownedSymbols: ['ObjectRow', 'ObjectRowList', 'ExerciseRow', 'WorkoutRow', 'SessionRow', 'LoggedSetRow', 'joinMeta', 'useSetFigure'],
  },
  {
    id: 'canon-suggestion',
    domain: 'Coach Suggestion Archetype (Program, Balance, exercise details)',
    kind: 'ui_surface',
    canonicalFiles: ['src/components/common/Header.tsx'],
    additiveRule:
      'Show every coach suggestion with Suggestion, fed by suggestionChange: two lines from the intervention (headline: the change as an instruction in a few words; reason: why in one short sentence that names any further change, built by changeHeadline / changeReason in coachInterventions.ts), an X to dismiss and a small secondary Accept. Never a primary button, badge, metadata line, pills, sparkles or nested boxes. Spec: ds-suggestion.',
    ownedSymbols: ['Suggestion', 'suggestionChange'],
    retiredSymbols: ['InterventionActionBar'],
  },
  {
    id: 'canon-exercise-identity',
    domain: 'One Name per Exercise: Catalog Names, Aliases and Merged Duplicates',
    kind: 'engine',
    canonicalFiles: ['src/services/seedData.ts', 'src/services/storage.ts'],
    additiveRule: 'Every exercise has one catalog entry with its full name (equipment spelled out: "Barbell Bench Press", never "BB Bench" or "DB Press"); shorthand and other spellings are aliases on that entry. A name from an import, a sheet or a message is matched with findCatalogExerciseByName (gym shorthand spelled out by expandExerciseAbbreviations) before anything new is created, and a variant (deficit, deadstop, seated) is its own exercise. A duplicate is retired by adding it to EXERCISE_ID_MERGES; consolidateExerciseRefs moves saved history across (storage v12, backup import). Suite 85 fails on a shared name, a shorthand name or a retired id still in the catalog.',
    ownedSymbols: ['EXERCISE_ID_MERGES', 'expandExerciseAbbreviations', 'findCatalogExerciseByName', 'buildExerciseRemap', 'consolidateExerciseRefs', 'consolidateSavedExercises', 'migrateConsolidateExerciseNames'],
    retiredSymbols: [],
  },
  {
    id: 'canon-session-length',
    domain: 'Workout Length: Planned Minutes and Cutting a Workout to the Time Available',
    kind: 'engine',
    canonicalFiles: ['src/engine/sessionLength.ts'],
    additiveRule: 'Planned minutes come only from plannedWorkoutMinutes (a plan workout) and sessionMinutesLeft (today). Built-in plans take SESSION_LENGTH.minMinutes to maxMinutes in weeks 2 to 5 for every goal; week 1 and the realisation week may be shorter. To fit, pair lifts for different muscles before cutting a set. Every short-on-time change (coach command, accepted offer, time-limited setup) goes through trimSessionToMinutes. A finished workout shows its logged time, never this.',
    ownedSymbols: ['SESSION_LENGTH', 'plannedWorkoutMinutes', 'sessionMinutesLeft', 'minutesAvailableIn', 'repairPairs', 'trimSessionToMinutes'],
    retiredSymbols: [],
  },
  {
    id: 'canon-exercise-order',
    domain: 'Workout Structure: Primary Lifts First, Secondary Lifts After',
    kind: 'engine',
    canonicalFiles: ['src/engine/exerciseOrder.ts'],
    additiveRule: 'Every workout runs its primary lifts (compound: squats, presses, deadlifts, rows, pull-ups, lunges) before any secondary lift (isolation, core, carries, conditioning); isPrimaryLift decides which is which from the catalog. Plans pass through withPrimaryLiftsFirst (applyProgramOverridesToPlan and generatePlanWorkout), sessions through withPrimaryLiftsFirstSession (prepareSessionForAthlete and generateSmartWorkoutSession), and adding, swapping, moving and "do it first" suggestions keep the order (orderPrimaryLiftsFirst, allowedMoveIndex). The screens show only the order; the coach explains it with PRIMARY_FIRST_REASON and the "Exercise order" library entry. Suite 85 fails if any plan, generated session or edit breaks the order.',
    ownedSymbols: ['isPrimaryLift', 'followsPrimaryFirst', 'orderPrimaryLiftsFirst', 'allowedMoveIndex', 'withPrimaryLiftsFirst', 'withPrimaryLiftsFirstSession', 'PRIMARY_FIRST_REASON'],
    retiredSymbols: [],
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
  'src/components/common/ObjectRow.tsx',
  'src/components/common/PageTopGradient.tsx',
  'src/components/common/RestTimerModal.tsx',
  'src/components/common/Toast.tsx',
  'src/components/common/TrendChart.tsx',
  'src/components/nutrition/NutritionSheets.tsx',
  'src/components/nutrition/NutritionTab.tsx',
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
  'src/components/program/WeekInReviewScreen.tsx',
  'src/components/program/WeeklyVolumeCard.tsx',
  'src/components/train/ActiveDayCard.tsx',
  'src/components/train/ExerciseCard.tsx',
  'src/components/train/ExerciseDetailModal.tsx',
  'src/components/train/ExerciseSwapModal.tsx',
  'src/components/train/FinishedWorkoutCards.tsx',
  'src/components/train/PlateCalculatorModal.tsx',
  'src/components/train/ProgramProgressCard.tsx',
  'src/components/train/SetRow.tsx',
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
    'src/services/foodPhoto.ts',
  ],
} as const;
