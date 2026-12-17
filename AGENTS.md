# Treise Rules for Coding Agents

These rules apply to every tool that edits this repo (Claude, Gemini/Antigravity, or anything else). **Code is the source of truth:** this file points to code rather than restating it. If this file and the code disagree, fix this file. Work toward release is tracked in `docs/RELEASE_PLAN.md` (horizons, units of work, QA gate); read it before starting work. `docs/COHERENCE_PLAN.md` is the history behind it.

## 0. Non-Negotiables (override everything below)

These exist because earlier sessions broke them. A change that violates one is wrong.

1. **Never fabricate data or claims.** No fake users, leaderboards, heart rates, sleep, HRV, durations, simulated syncs, demo sign-ins, latency numbers, hardware badges or made-up scores. Missing data is stored as `0`/`undefined` and shown as "—" or an empty state. The app never shows the athlete sample data. Two exceptions: a chart for an exercise never logged shows a dimmed shape labelled "Example" (no numbers), and the website embed (`embed.html`) shows an example athlete's data to website visitors.
2. **Never put secrets in client code.** OAuth client secrets and API keys live only in Vercel env vars and are used only in `api/`. CI fails if `client_secret` appears in `dist/assets`.
3. **Never claim what isn't built.** No "cloud sync", "community", hardware or acceleration claims unless built end to end. `public/privacy.html` (and its copy `public/privacy/index.html`) must match exactly what the code sends; the coherence suite checks the cloud prompt.
4. **Safety beats engagement; Treise is never a medical practitioner.** Pain, injury, warning-symptom and medical-condition messages always get the fixed reply from `buildSafetyResponse`, which recommends a doctor or physiotherapist every time. What counts is decided only by `classifySafetySignal` in `src/engine/safetySignals.ts`; the model never answers these. No surface diagnoses, treats, prescribes rehab or medication, says training with pain or a condition is safe, or picks exercises for an injury (`MEDICAL_BOUNDARY` in `contentStrategy.ts`, enforced on model output by `clinicalAdviceIn`).
5. **Respect recovery (advisory, never blocking).** Local recovery (`src/engine/recovery.ts`) and Amber Shield readiness (`src/engine/readiness.ts`) are unified: while Amber Shield is active, recovery windows scale by `1.2x`. The Workout tab offers 1-tap opt-in modulation, never a blocking rest card.
6. **Weights come from the athlete.** Every generated session goes through `personalizeSessionLoads`. Never show template weights unscaled.
7. **Store kg, display the athlete's unit.** Use `useUnits()` for every weight shown or typed.
8. **Use local dates** (`localDateString`), never `toISOString().split('T')[0]`.
9. **One source per number:**
   - Weekly hard sets: on a plan, the plan week (`activePlanWeekVolume`: logged since the week began against `plannedWeeklyMuscleSets`; a finished workout's own week via `sessionPlanWeekSets`); off a plan, `calculateWeeklyMuscleVolume` over the last 7 days. Usual ranges from `getGoalAdaptedVolumeRange`. Program → Phase → Week → Workout is the hierarchy (`OBJECT_MODEL`).
   - Block week (sets, reps in reserve, rep shift, load rule): `BLOCK_WEEKS` in `src/engine/periodization.ts` (calibration for new lifters, accumulation, intensification, realisation); screens use `describePlanWeek`.
   - Estimated max: `calculateE1RM` with exercise id and movement type.
   - Plan position & names: `getNextProgramWorkoutNumber` / `buildPlanOverview` with `resolveActivePlan` (`planWorkoutLabel`).
   - Streak: `computeTrainingStreak` from saved workouts.
   - Workout time: planned, `sessionLength.ts`; done, first logged set to finish (or watch).
   - Bodyweight: shown only after a weigh-in (the `80 kg` fallback only seeds starting loads).
   - Goal names: `GOAL_DISPLAY_NAME`; internal phase names never appear in UI.
10. **Never lose saved data.** Immediate `usePersistedState` saves, cross-tab sync, `runStorageMigrations`, quota eviction + `SAVE_FAILED_EVENT` in `storage.ts`, and `requestPersistentStorage`. Never change the saved `UserProfile` shape without a migration and a backup round-trip test (`exportAllUserDataJSON` / `importUserDataJSON`).
11. **Run the checks before finishing:** `npm run test:engine` (includes suite 85 coherence checks and suite 86 scripted coach conversations), `npm run test:api` and `npx tsc --noEmit -p .`. Run `npm run audit:swaps` after any change to swaps, exercise data or load rules (suite 85 fails on a blocking swap in the built-in plans). Add a scenario to `src/engine/__tests__/conversations.suite.ts` for every coach bug you fix; `npm run eval:coach` replays them against the real model, scores how helpful each reply is and appends to `docs/quality/coach-eval-history.jsonl`. Update tests when behaviour intentionally changes; never weaken a test to hide a regression. Prefer behaviour tests over tests that search source text.
12. **Additive-first; never duplicate engines, context, guidelines, or cards.** Every domain has one owner in `CANONICAL_ARCHITECTURE_REGISTRY` (`src/engine/governance.ts`). Extend the owner; never write a second copy of a rule. When you introduce a canonical version, delete the old copies in the same change and list them as `retiredSymbols`. Owners declare `ownedSymbols` and `forbiddenPatterns` (inline copies of the rule); suite 85 fails if anything else declares or inlines them. Nothing is solo: every engine has a caller, every saved profile field a reader, every import a use (tsconfig noUnusedLocals). `npm run audit:duplicates` (in `npm run qa` and suite 85) fails on a same-name or same-body helper in two files, an unused export or a solo profile field; fix it by extending the owner, never by adding to its allowlist without a reason.
13. **Use existing Design System components; never introduce a new component without explicit user permission.** Tokens in `src/styles/tokens.css` and `src/styles/semanticTokens.ts` (no raw `#hex`/`rgba(...)` in `src/components/`; each hue has one job in `COLOUR_ROLES`: mint is progress only, selection is white, red never colours training data), `.wk-*` primitives and the 4-size × 4-weight × 3-ink type scale in `src/index.css`, specs in `TREISE_DESIGN_SYSTEM`. New files under `src/components/` must be added to `APPROVED_COMPONENT_FILES` with the user's permission. Run `npm run design-system:sync` after UI changes.
14. **Every AI feature and functionality must reference and validate against the canonical AI guidelines** in `AI_GUIDELINES_SOURCE_CONTEXT` (`src/engine/governance.ts`): render a deterministic fact-based fallback first, and pass `runReadAloudQaGate` and `checkSummaryVoiceGuidelines` before showing model text. All inference goes through `promptOnDeviceModel` (`src/services/onDeviceModel.ts`), which falls back to `src/services/geminiFlashLite.ts` → `/api/coach/generate`.

### Starting Point for All New Work (Mandatory Pre-Flight Protocol)

1. **One tool per branch.** Work on a branch named for the tool (`claude/…`, `gemini/…`). Never edit `main` while another tool is working.
2. **Read `docs/RELEASE_PLAN.md`**, work on one unit of work (branch and PR title name its ID), and tick it off in the same change.
3. **Find the owner** in `CANONICAL_ARCHITECTURE_REGISTRY` before editing; extend it rather than creating a file. Before writing a helper, search for its job (`grep` the formula or the words), not only its name: dates live in `src/utils/date.ts`, rounding and words in `src/utils/units.ts` / `typography.ts`, bodyweight on a date in `src/engine/ema.ts`, Epley in `src/engine/e1rm.ts`.
4. **UI work:** follow rule 13. **AI or copy work:** follow rule 14 and the `content-design` skill.
5. **Verify** with the checks in rule 11 (`npm run qa` runs them) and review `npm run qa:screens` and pass `npm run qa:gold` for the use cases you touched. Keep this file under 15,000 bytes by pointing to code.

### Canonical Architecture Registry

The registry is `CANONICAL_ARCHITECTURE_REGISTRY` in `src/engine/governance.ts`; read it there. Owners at a glance:

- Objects, relationships and actions (OOUX): `OBJECT_MODEL` / `ACTIONS` in `src/engine/objectModel.ts`. Every coach tool is an action; questions never run actions (`messageAllowsActions`). Saved data changes only through `commit` in `App.tsx`, naming an `ACTIONS`, `SCREEN_ACTIONS` or `SYSTEM_EVENTS` id (audit check 8).
- Safety wording and body parts: `src/engine/safetySignals.ts`
- What a logged set means: `src/engine/sets.ts` (`isWorkingSet`, `isStrengthSet`, `setWeightKg`)
- Shared labels and plain training words: `CONTROLLED_VOCABULARY` (`plainTerms`: say "estimated max", "reps in the tank", "low recovery", never E1RM, RIR or Amber Shield in prose) / `trainingLocationLabel` / `recoveryLevelLabel` in `src/engine/contentStrategy.ts`
- E1RM and load multipliers: `src/engine/e1rm.ts` (`bestSessionE1rmKg` for a session's best)
- Progression and load carry-over: `src/engine/progressionRules.ts`, `src/engine/progression.ts`, `src/engine/loadPersonalization.ts`
- Swap ranking: `rankSwapRecommendations` / `pickSafeReplacement` in `src/services/swapRecommendations.ts`, shown only by `src/components/train/ExerciseSwapModal.tsx`
- Performing workout actions (log a set, swap, add, remove, move): the shared function each action names in `performedBy`, in `src/services/sessionPreparation.ts`; the screen and the coach tool both call it
- Exercise names in messages: `findExerciseNamed` in `src/services/coachAnswers.ts`
- Cross-environment continuity: `src/engine/continuityEngine.ts`
- Weekly volume landmarks and muscle keys: `src/engine/hypertrophyVolume.ts` (`MUSCLE_TO_VOLUME_KEY`), `src/services/storage.ts`
- Training block (accumulation, intensification, realisation): `src/engine/periodization.ts`
- Recovery and readiness: `src/engine/recovery.ts`, `src/engine/readiness.ts`
- Steps and WHOOP readings: `src/engine/wearableReadings.ts`
- Dates, bodyweight on a date and small formatters: `src/utils/date.ts` (`workoutDay`, `weekStart`, `DAY_MS`), `src/engine/ema.ts` (`bodyweightOnDate`, `SEED_BODYWEIGHT_KG`), `src/utils/units.ts`, `src/utils/typography.ts`
- One knowledge graph per data change: built in `App.tsx` and passed to every tab and the coach
- Strength standards and balance: `src/engine/kilgoreStandards.ts`, `src/engine/strengthStandards.ts`, `src/services/movementStandards.ts`
- Knowledge graph and science library: `src/engine/knowledgeGraph.ts`. `App.tsx` builds the one graph; read derived facts (goals, `planGoalStory`, `bodyComposition`) from it, never rebuild them (`knowledgeGraphFor` is the fallback)
- AI guidelines and voice: `src/engine/contentStrategy.ts`, `src/services/coachPersonalization.ts`, `src/services/factChecks.ts`
- AI context and model transport: `src/services/coachContext.ts`, `src/services/coachContextEnvelope.ts`, `src/services/onDeviceModel.ts`, `src/services/deviceModels.ts`
- Coach actions (tools): `src/services/coachTools.ts`
- Coach routing: `coachRouteStage` (safety → request → declared question → model) and `COACH_INTENTS` in `src/services/coachIntents.ts` (overlaps declared, checked by suite 85)
- Exercise 2-line brief: `buildGoalDrivenLine1`, `buildGoalDrivenLine2`, `buildSwappedExerciseCopy` in `src/services/exerciseInsight.ts`
- Exercise drill-in: `src/components/train/ExerciseDetailModal.tsx` via `buildInspectExerciseSession` / `buildExerciseDetailModel` (`src/services/exerciseDetails.ts`), opened from every tab
- Trend charts and coach prose: `src/components/common/TrendChart.tsx` (`buildExerciseTrendSpec`), `src/components/common/CoachSummaryText.tsx`
- Product telemetry: `src/engine/telemetrySchema.ts`, `src/services/telemetry.ts`, `api/telemetry/ingest.ts`

## 1. Where the science lives

Formulas are defined once in code and explained to athletes by `EXERCISE_SCIENCE_KNOWLEDGE_BASE` (`src/engine/knowledgeGraph.ts`). Change the code, then the library entry. Every coefficient is a named constant listed in `SCIENCE_RULES` (`src/engine/scienceRegistry.ts`) with evidence and review status; run `npm run docs:science` to refresh `docs/EXERCISE_SCIENCE.md` (suite 85 fails if stale).

- RIR-adjusted E1RM, dumbbell (`1.18x`) and RDL (`1.20x`) multipliers, calisthenic bodyweight ratios: `src/engine/e1rm.ts`. Paired dumbbells log weight per dumbbell; totals use both.
- 7-day bodyweight EMA: `src/engine/ema.ts`. DOTS: `src/engine/dots.ts`.
- Strength standards (Kilgore tables, Poliquin chin-up ratio, sub-divisions, imbalances): `src/engine/kilgoreStandards.ts`, `src/engine/strengthStandards.ts`, `src/services/movementStandards.ts`.
- Readiness z-score and Amber Shield: `src/engine/readiness.ts`.
- Double progression steps and caps: `PROGRESSION_RULES` in `src/engine/progressionRules.ts`.
- Work capacity index: `src/engine/wci.ts`. Engine vitality: `src/engine/vitality.ts`.
- Volume landmarks (MV/MEV/MAV/MRV, recovery hours, synergist `0.5`): `HYPERTROPHY_VOLUME_LANDMARKS` in `src/engine/hypertrophyVolume.ts`.
- 6-week plans: `src/engine/trainingPlans.ts`, `src/engine/starterPlan.ts`, `src/engine/muscleBuildingProgram.ts`.

## 2. AI coach

- Transport: on-device Gemini Nano when Chrome exposes it, else the stateless `/api/coach/generate` proxy, else deterministic answers (`src/services/coachAnswers.ts`). Offline answers must keep working.
- The cloud prompt never carries the athlete's name, email, age, or own-words notes and memories; body composition and recovery vitals go only when asked. It must fit `COACH_SYSTEM_PROMPT_MAX_CHARS`.
- All plan, workout, profile, goal and logging changes run through deterministic tools in `src/services/coachTools.ts`, with confirmation for destructive actions and 1-tap undo.
- Five governed AI surfaces: `exerciseCoachNote.ts`, `workoutFinish.ts`, `progressOverview.ts`, `compositionOverview.ts`, `aiAssistantService.ts`.

## 3. App structure

- `embed.html?card=…` (`src/embed/main.tsx`) frames real app cards for the marketing website (repo `headstrong-ready`): example athlete only, cut off from storage and API by `src/embed/isolate.ts` (no API call at all; the coach card's demonstration is answered by the app's own commands). Compose existing components only.
- Four tabs (Nutrition, a fifth, shows only where `canSeeNutrition`): Workout (`TrainTab.tsx`), Program (`ProgramTab.tsx` / `ProgramPlanView.tsx`), AI Coach (`AICoachChatModal.tsx`), Progress (`AnalyticsTab.tsx`). No XP, levels or leaderboards.
- Android: native bridges `HealthConnectBridge.kt` and `ScaleBridge.kt`. Build releases only with `./gradlew bundleRelease`; never `bubblewrap build/update` (it deletes the bridges).

## 12. System Evaluation: Strengths, Weaknesses, Opportunities & Risks (SWOT)

The evaluation is `SYSTEM_SWOT_EVALUATION` in `src/engine/governanceBackground.ts` (background only; the binding rules are in `governance.ts`). The agreed plan for addressing it, and its progress, is `docs/RELEASE_PLAN.md`.
