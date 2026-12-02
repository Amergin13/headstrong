# Treise coherence plan

> **History.** Open items here (B3, C2, C3, D1, D2, E1–E5, F3, stage 4 and 5 leftovers) moved to units of work in [`docs/RELEASE_PLAN.md`](RELEASE_PLAN.md) on 2026-12-02. Track new work there.

**Status:** stages 1–5 merged to `main` (f070c115, with Gemini's review fixes); follow-up fixes on `claude/review-fixes`; see [Re-evaluation](#re-evaluation-2026-11-29) · **Written:** 2026-11-29 · **Based on commit:** `55fa6014`
**Sources:** Claude's code review and probes, revised after Gemini's review of the same repo.

Read this before any refactor, by any tool (Claude, Gemini/Antigravity or another). When you finish a task, tick it in the same pull request. If code and this file disagree, the code wins and this file gets fixed.

## Goal

One coherent product: every object, rule and action is defined once, and every screen and the AI Coach use that one definition. Measured by the checks in [Coherence checks](#coherence-checks), not by opinion.

## Ground rules for every change

1. **Code is the source of truth.** Docs point to code; they don't restate it.
2. **Replace, never add.** A change that introduces a canonical version deletes the old copies in the same pull request, with a test proving only one remains.
3. **Test behaviour before moving logic.** Record current outputs first, so a refactor can't silently change results.
4. **One tool per branch.** Never have two tools editing `main` at the same time. Name the tool in the branch, e.g. `claude/safety-gate`, `gemini/set-helpers`.
5. **No storage schema changes** without a migration and backup round-trip test (see rule 10 in `AGENTS.md`).

## Current state (evidence)

### Confirmed bugs

| Area | What happens | How it was checked |
|---|---|---|
| Safety gate (`buildSafetyResponse`, `aiAssistantService.ts`) | "I am getting chest pains", "I feel lightheaded", "my shoulder is pinching when I press" and "my back is killing me" reach the model. "No pain today" gets the pain reply. Breaks `AGENTS.md` rule 4. | `processAssistantMessage` with a stubbed model, rerun on `55fa6014` |
| Privacy policy (`public/privacy.html`) | Says cloud requests send only "exercise names, sets, reps, weights, and readiness state". The cloud prompt also carries age, bodyweight, body fat, waist, sleep, steps, Whoop vitals, HRV, saved injury memories and free-text exercise notes. Name and email are correctly excluded. | `buildCoachSystemPrompt(..., { anonymizeForCloud: true })` |
| False "Safety fit" swaps (`coachInterventions.ts`, `knowledgeGraph.ts`) | With no injury saved, a joint-load estimate marks exercises "avoid" and suggests high-priority swaps. The flagged exercises are the first three encountered, not the biggest loaders; reversing workout order flips the suggestion. | Demo data, both orders |
| Prompt cut-off (`api/coach/generate.ts`) | Server cuts the system prompt at 12,000 characters; the demo prompt is 11,992. Extra memories cut into today's plan. | Prompt length test |
| Coach follow-ups | "swap it" after discussing an exercise returns "Couldn't find 'it'". | Stubbed multi-turn run |

### Objects are declared six times; only two drive the app

| Declaration | Used at runtime? |
|---|---|
| `types.ts` | Yes (de facto model) |
| `COACH_TOOL_DECLARATIONS` (`coachTools.ts`) | Yes (21 actions) |
| `OOUX_OBJECT_SCHEMAS` (`coachContextEnvelope.ts`) | No |
| `COPE_DOMAIN_RELATIONSHIPS`, `COPE_PHYSIOLOGICAL_RELATIONSHIPS` (`contentStrategy.ts`) | No (design showcase only) |
| `CONTROLLED_VOCABULARY` (`contentStrategy.ts`) | No (screens hard-code labels) |
| Knowledge graph `nodes` / `edges` (`knowledgeGraph.ts`) | No (6 fixed nodes, showcase only) |

### Repeated rules

| Rule | Copies |
|---|---|
| Completed working set | 20 definitions in 16 files |
| Set weight | 8 files |
| Best set / personal best / max | at least 5 builders |
| Swap ranking | 5: `rankSwapRecommendations`, `getRelatedSwapAlternatives`, `answerSwapWithOptions`, `findSafeReplacement`, `findBestReplacementExercise` |
| Muscle name tables | 3: `MUSCLE_FRIENDLY_NAMES`, `MUSCLE_TO_GRAPH_KEY`, `PRIMARY_MUSCLE_TO_GRAPH_KEY` |
| Exercise traits | 2: `getExerciseBiomechanicalMeta`, `resolveExerciseMetadata` |
| Pain / injury wording | at least 5 differing regex sets (safety gate, note classifier, contraindication rules, memory categoriser, soreness answer) |
| Exercise name matching | 3+: `findExerciseNamed`, `exerciseNamedIn`, `cleanExerciseQuery` |

Cost already paid: commit `55fa6014` changed 5 files to apply one rule (ignore timed sets when finding a max).

### Rules and tests have drifted

- `AGENTS.md` and `governance.ts` name `recommendExerciseSwaps`, `exportAllData` and `importAllData`, which don't exist. Real names: `rankSwapRecommendations`, `exportAllUserDataJSON`, `importUserDataJSON`.
- `AGENTS.md` is 23,654 of its 23,750-byte limit.
- 11 root Markdown files; several claim to be canonical. `LOVABLE_SETUP_AND_PROMPT.md` targets a third tool and uses the old name HeadStrong.
- 217 `readFileSync` calls in `src/engine/__tests__/` check that source files contain text, rather than behaviour. Tests also lock placeholders (exactly 6 nodes, 6 edges, 4 insights).
- `tensorAI.ts` is imported only by tests and describes hardware, against `AGENTS.md` rule 3.
- No exercise declares `primaryJoints`; all 304 are guessed by name (all biceps curls count as shoulder load).

## Plan

### Stage 1 — Safety and hygiene (one session)

- [x] Widen the safety gate; add tests for the missed phrases above and for negatives ("no pain today").
- [x] Make the privacy policy match what is sent, or send less (decide in [Open decisions](#open-decisions)).
- [x] Delete `tensorAI.ts` and its test imports.
- [x] Fix the dead names in `AGENTS.md` and `governance.ts`.
- [x] Trim `AGENTS.md` to pointers (target ~12 KB); add a test that every function named in it exists.
- [x] Archive superseded root docs to `docs/archive/`. **Note:** `singleEngineAndCanonicalUi.suite.ts` reads `CONTINUOUS_GOVERNANCE_GUIDE.md`, `README.md`, `INTERACTION_DESIGN_MASTER_TEMPLATE.md` and `PRODUCT_GOVERNANCE.md`; update those tests in the same change.

**Done when:** engine, API and type checks pass, and the new safety and `AGENTS.md` tests pass.

**Done (claude/coherence):** `src/engine/safetySignals.ts` owns symptom wording; cloud prompt sends no own-words notes, memories, age or unasked health data, and fits the server cap; `AGENTS.md` is ~10 KB of pointers; `LOVABLE_SETUP_AND_PROMPT.md` and `ROADMAP.md` are in `docs/archive/`, and the remaining governance docs are marked as background. Decision taken on open decision 1: send less, and document exactly what is sent.

### Stage 2 — One copy of each rule

- [x] Shared set helpers: completed working set, timed set, set weight. Migrate all callers.
- [x] One personal-best / max builder; migrate the others.
- [x] One swap ranker (`rankSwapRecommendations`); the other four delegate or are deleted.
- [x] One pain/injury classifier shared by the safety gate, note classifier and memory categoriser.
- [x] One muscle-name table; one exercise-trait function; one exercise-name matcher.
- [x] Register each owner in `CANONICAL_ARCHITECTURE_REGISTRY`.
- [x] Add a test per rule that fails if another file defines its own version.

**Done when:** each row of [Repeated rules](#repeated-rules) has one copy.

**Done (claude/coherence):** `engine/sets.ts` (set rules, `isStrengthSet`), `bestSessionE1rmKg` in `engine/e1rm.ts`, `pickSafeReplacement` on top of `rankSwapRecommendations`, `MUSCLE_TO_VOLUME_KEY` in `engine/hypertrophyVolume.ts`, movement words inside `findExerciseNamed`. Registry entries declare `ownedSymbols`, `retiredSymbols` and `forbiddenPatterns`; suite 85 enforces them. Still separate on purpose: the personal-best and imported-max builders compute different outputs, but all filter with `isStrengthSet` and score with `calculateE1RM`. The two exercise-trait functions (`getExerciseBiomechanicalMeta`, `resolveExerciseMetadata`) describe different attributes and are combined in the stage 3 Exercise view.

### Stage 3 — Thin object and action layer

No code generation and no storage change.

- [x] One actions module: each action (swap, log set, change goal, save memory, etc.) declares scope (today / program), whether it needs confirmation, and how to undo. Screens and coach tools both call it.
- [x] Coach tool declarations are built from that module at runtime, not written separately.
- [x] Model changes are only applied when the athlete asked for an action (no changes on advice-only questions).
- [x] Goal, Memory and Note become object views in code over the existing profile; the saved profile shape stays the same.
- [x] Delete `OOUX_OBJECT_SCHEMAS`, `COPE_*_RELATIONSHIPS` and `CONTROLLED_VOCABULARY`, or build them from the object views.

**Done when:** every screen action and every coach tool goes through the actions module.

**Done (claude/coherence), with limits:** `src/engine/objectModel.ts` defines 13 objects (attributes with their source and owning function, relationships) and 21 `ACTIONS`; suite 85 checks every coach tool is an action, every named owner exists, and the coach's context validates against `OOUX_OBJECT_SCHEMAS` (which caught a missing `active_overrides` field). `COPE_*_RELATIONSHIPS` are now built from the model; location labels come from `CONTROLLED_VOCABULARY` everywhere. Model tool calls never run on questions. The swap action is shared by the sheet, the coach and program overrides (`swapExerciseInWorkout`), so their starting weights now match. **Not yet:** other screen actions (log set, add exercise, reorder) still have separate screen and tool code; tool declarations are checked against `ACTIONS`, not generated from them; Goal, Memory and Note views reuse their existing builders rather than new view code.

### Stage 4 — Knowledge graph from real data

- [x] Fix the graph's accuracy bugs: rank joint contributors by load; only saved injuries or reported pain create "avoid"; no "add sets" above target or with no data; refresh on every input change; no hard-coded scores.
- [ ] Add reviewed joint data, starting with exercises in the plans; show "unknown" otherwise.
- [x] Replace the 6 fixed nodes and edges with links built from logged data, keyed by ID, each with evidence.
- [x] The coach context becomes queries over those links, choosing facts relevant to the question (also fixes the prompt cut-off).
- [x] Chat remembers focused object IDs, so "swap it" and "the second one" resolve.

**Done when:** graph accuracy tests pass against a hand-checked set of real training weeks.

**Done (claude/coherence):** the graph hashes every input (display-only fields excepted), ranks joint contributors by load with stable ties, measures strength per exercise over 6 weeks, computes weekly sets itself when not given, and drops hard-coded scores and confidence values. Nodes and edges are built from `links` (exercise → muscle, exercise → joint, note → exercise, each dated with an amount). Load estimates are only ever a caution; recent pain notes add a `REPORTED_PAIN` caution. `currentRecoveryLog` (readiness.ts) means a reading older than a day never sets today's readiness, app-wide. Curls no longer count as shoulder load. The coach gets `queryExerciseInGraph` facts for the exercise in focus, and thread memory resolves "swap it" (`resolveExerciseReference`). **Not yet:** joint data is still inferred, not reviewed (`Exercise.joints` source `inferred`), and there is no hand-checked set of real training weeks to test against.

### Stage 5 — Slimmer coach routing

- [x] Keep fixed handling for safety, exact commands and offline answers.
- [ ] Remove routing that duplicates what the actions module and model tools already do.
- [ ] Offline answers use the same object queries as the model's facts.

**Done when:** the conversation suite passes with the model on, off and offline.

**Done (claude/coherence):** suite 86 runs 28 scripted conversations (safety, questions that must change nothing, actions, follow-ups, invented numbers, offline) against a stubbed model and prints a scorecard; all pass. `npm run eval:coach` replays them against a real deployment and appends a dated scorecard to `docs/quality/coach-eval-history.jsonl`. Confirmation replies are read by meaning (`readConfirmationReply`), both chat transports share one history limit, and time, food and energy amounts in model answers must match the facts' units. **Not yet:** the deterministic router in `aiAssistantService.ts` has not been slimmed; the suite is now the safety net for doing that. Offline answers reuse the exercise brief builders but not yet the graph queries.

### Ongoing

- [ ] Replace text-matching tests with behaviour tests whenever touching an area.
- [x] Build and grow the conversation test suite (see below).

## Decided not to do

| Idea | Why not |
|---|---|
| Split `UserProfile` (71 fields) into separate stored objects | It is saved directly to local storage and backups; migrations carry data-loss risk with no visible gain. Use object views instead. |
| Code generation for schemas or tools | Plain TypeScript modules checked by `tsc` give the same safety without a build step. |
| Send all coach questions to the model | Athletes train offline, and small models invent numbers. Fixed, fact-based answers stay. |
| Graph database | One athlete's data is small and local; a hosted database would weaken the device-only privacy design. |

## Open decisions

1. **Privacy:** send less to the cloud model, or update the policy to list everything sent? (Recommendation: send less by default, then document it.)
2. **Joint data review:** who checks the exercise joint data (a coach or physio)?
3. **Tool ownership:** which tool owns each stage?

## Coherence checks

Tool-neutral checks that should fail CI when coherence regresses:

- Copies per concept: one definition per rule in [Repeated rules](#repeated-rules).
- Every function named in `AGENTS.md` exists.
- Every coach tool and screen action goes through the actions module.
- No object declaration exists outside the object views.

## Quality measures

**Conversation test suite** (every change, stubbed model): 100–200 scripted conversations covering safety phrases and negatives, follow-ups ("swap it", "put it back"), action requests, advice questions that must change nothing, and invented numbers.

**Real-model run** (weekly and before release): the same scripts against Gemini Nano and Flash-Lite, scores saved per model version to catch drift.

**App telemetry** (no message text; `coach.message_processed` now tags `answer_source`, and `coach.answer_rejected` counts rejected model answers by reason): which path answered (fixed, on-device, cloud, fallback); rejected answers and reasons; retries; safety replies; changes made, undone within 5 minutes, and confirmations cancelled. The current `coach.message_processed` metric records the available model, not the path that answered.

**Release targets to start with:** safety recall 100% on the suite; wrong changes 0; follow-up resolution ≥ 95%; unsupported numbers shown 0; undo rate watched for rises.

## Verification notes

- Type check (`npx tsc --noEmit -p .`) passed on `55fa6014`.
- Engine and API test suites were not run during the review.
- Probes used demo data and stubbed model replies. They show how the app handles replies, not how often a real model produces them. No real Gemini calls or UI checks were made.

## Re-evaluation (2026-11-29)

Rerun of the original probes on `claude/coherence`, plus a browser smoke test of the demo (swap, Progress tab).

| Finding | Before | After |
|---|---|---|
| Warning symptoms reaching the model ("chest pains", "lightheaded", "pinching", "killing me") | All 4 | None |
| "No pain today" triggering the pain reply | Yes | No |
| Cloud prompt carrying age, body fat, waist, HRV/Whoop, note or memory wording on a general question | Yes | No; policy now lists exactly what is sent |
| Prompt cut off by the server | At 1 extra memory | Fits with 31 memories |
| Invented "4 hours" / "20 grams" shown | Yes | Rejected |
| Model changing data in answer to a question | Yes | Never |
| "Safety fit" swaps with no saved injury | Yes | Never |
| Joint contributors depending on workout order | Yes | No |
| Stale cache after a change | 5 of 5 cases | 0 |
| 90-day-old recovery reading treated as today's | Yes (app-wide) | No |
| "swap it" after discussing an exercise | Failed | Swaps it |
| Coach vs sheet swap starting weights | Different code | Same action, same weights |
| Copies of "completed working set" | 20 in 16 files | 1 |
| Swap rankers | 5 | 1 ranking + 1 picker |
| Object declarations nothing obeyed | 6 | 1 model; context validated against schemas |
| `AGENTS.md` | 23.6 KB, 3 dead names | 11 KB, names checked by test |

Checks: 1,694 assertions pass, including suite 85 (40 coherence checks) and suite 86 (28 conversations, all passing). Type check and API tests pass.

**Next, in order:**
1. ~~Run `npm run eval:coach` against the deployed app~~ Done 2026-11-29: first baseline in `docs/quality/coach-eval-history.jsonl` (gemini-3.5-flash-lite, 39/39, 7 model calls, 0 errors). Most scenarios are answered by fixed rules, so grow the open-question set to measure the model more.
2. Grow suite 86 towards 100–200 scenarios, adding one per coach bug.
3. Slim the deterministic router in `aiAssistantService.ts`, using suite 86 as the safety net.
4. Route the remaining screen actions (log set, add exercise, reorder) through shared action functions, as swaps now are.
5. Review exercise joint data with a coach or physio and mark it `reviewed`; build a hand-checked set of real training weeks for graph accuracy tests.
6. Support typed "undo that" / "put it back" in chat (undo exists only as a button).

## Phase 2 plan (agreed 2026-11-29)

Two principles override everything in this phase:

1. **Treise is never a medical practitioner.** It never diagnoses, treats, prescribes rehab, judges whether it is safe to train with pain or an injury, or picks exercises *for* an injury. Whenever the athlete reports pain, an injury or a medical condition, Treise recommends they seek medical attention and guidance (a doctor or physiotherapist), every time, not only when symptoms sound serious. Urgent symptoms get the emergency reply. The athlete may still choose to skip or avoid an exercise; Treise does that as their choice, without claiming the alternative is safe.
2. **Swap science is right for the cases that happen most and matter most.** Effort goes first to the exercises used most often and the swaps where a wrong load or pattern could hurt someone (heavy compounds, spinal load).

### Workstream A: medical boundary (do first)

Evidence: the pain reply tells athletes to swap to "a variation that doesn't hurt" or one that "is pain-free", and only refers to a doctor "if the pain is sharp, lasts more than a few days…". Program suggestions for a saved injury are badged "Safety fit" and say the replacement works "without aggravating the joint". Knowledge-graph joint advice gives clinical-sounding instructions ("use a neutral grip if the front of your shoulder feels tight"). Questions about conditions or rehab that contain no pain words ("what exercises are good for tennis elbow?") reach the model.

- [x] **A1. Written policy in code.** Add the medical boundary to `contentStrategy.ts` (canonical AI guidelines) and the coach's instructions: what Treise must never do, and the fixed referral wording.
- [x] **A2. Pain reply.** Always: stop the movement that hurts, and seek medical attention and guidance before training it again. Remove "variation that doesn't hurt" and "pain-free". Offering to skip or swap stays, framed as the athlete's choice, with no safety claim.
- [x] **A3. Medical topics never reach the model.** Extend `safetySignals.ts` with a medical-topic class (conditions such as tendinitis or a herniated disc, rehab, physio exercises, medication, surgery, pregnancy, blood pressure, "is it safe to train with…"). These get a fixed referral reply.
- [x] **A4. Saved injuries.** Saving an injury memory replies with the referral. Program suggestions for a saved injury lose "Safety fit" and "without aggravating the joint"; they say the athlete asked to avoid the exercise and to follow their clinician's advice. Joint-load cautions never mention injury.
- [x] **A5. Copy audit.** Remove clinical claims from knowledge-graph joint advice, the discomfort-note insight, the science-library entry that "surfaces joint-friendly alternatives before irritation builds", swap "why" text, and code comments that call picks "joint-friendly".
- [x] **A6. Model output gate.** Reject model answers that diagnose, prescribe rehab or treatment, say something is safe or unsafe for an injury, or give medication advice (new reason code `medical`).
- [x] **A7. Tests.** Suite 86 gets a `medical` category: pain, injury mentions, condition and rehab questions, and a stubbed model trying to give clinical advice. Target 100%, like safety.

**Done when:** no reply anywhere in the app or coach diagnoses, treats or clears an injury, and every pain, injury or condition message recommends medical attention. Checked by suite 86 and a copy audit list.

### Workstream B: swap science (highest frequency × importance)

Evidence (audit of all 36 starter-plan swaps: 12 exercises, each used 18 times per 6-week plan, × gym / home / bodyweight):
- Leg Press → **Barbell Back Squat** is the top gym pick, raising the spinal-load index from 0.35 to 0.85. People often swap leg press because of back fatigue; a default swap must never add spinal or joint load.
- Leg Press → Bulgarian Split Squat at home has the same spinal increase.
- Load conversions to check: DB Lateral Raise 8 kg → Cable Lateral Raise 10 kg; Lat Pulldown 72.5 kg → DB Pullover 30 kg (a different movement); bodyweight substitutes for curls, pushdowns and lateral raises.
- Squat → Leg Press starts at 0 kg (calibrate on the first set) by design; confirm the screen makes that clear.

- [x] **B1. Priority set.** The 12 starter-plan exercises × 3 locations (36 cases), ranked by frequency × load risk (squat, bench, RDL, leg press and shoulder press first). Then the muscle-building plan's exercises, then imported plans' most common lifts.
- [x] **B2. Swap rules as code**, in the owner (`swapRecommendations.ts`, with conversions in `e1rm.ts`):
  - same primary muscle and movement pattern first;
  - a default swap never raises spinal or joint load;
  - the athlete's own recent history for the new exercise (last 8 weeks) wins;
  - otherwise conversions are conservative: the starting estimate stays at or below about 90% of the converted max;
  - machines and cables calibrate on the first set;
  - rep ranges follow the new exercise;
  - only kit available at the location.
- [ ] **B3. Golden swap table.** *(Automated part done: the 105 plan swaps are locked by suite 85 against the rules; `docs/quality/swap-audit.csv` has empty reviewer columns for the coach's review.)* For the 36 priority cases: acceptable replacements and a starting-load band, reviewed by a qualified strength and conditioning coach. It becomes a test fixture, and the audit harness runs it in suite 85.
- [x] **B4. Fix the audit findings** above against the table.
- [x] **B5. Swap telemetry.** Tag `workout.exercise_swapped` with movement family from and to, and where the swap was made (sheet or coach); track undo or re-swap within 10 minutes as a "bad swap" signal. Use real frequency to extend the priority set.
- [x] **B6. Science library matches code.** Swap and conversion entries in `EXERCISE_SCIENCE_KNOWLEDGE_BASE` describe the rules in B2, with sources, and claim nothing clinical.

**Done when:** all 36 priority cases match the reviewed table, no default swap raises spinal or joint load, and bad-swap telemetry is live.

**Done (claude/medical-and-swaps), 2026-11-29:** swap fit rules live in `swapRecommendations.ts` (`swapMovementFitIssues`, `swapPrescriptionFitIssues`, `maxSwapStartWeightKg`) and are used by the ranking, the one swap action and the audit. Fixes: no default swap adds spinal load (leg press no longer becomes back squat); starting estimates without own history are capped at 95% of today and rounded down; single-leg lifts are compared per leg including bodyweight (standing calf raise 85 kg now becomes a single-leg calf raise with 9 kg, not 38 kg); "calibrate on the first set" swaps no longer show a converted number; the best option training a different muscle is labelled "Closest available" and the coach never auto-picks it. `npm run audit:swaps` audits all 304 exercises × gym / home / bodyweight (912 swaps): 0 blocking issues in the 105 plan swaps, 6 in the library (all mobility drills with no same-region alternative). Swap telemetry now tags movement families and re-swaps.

### Workstream C: compliance and process (needs you)

- [ ] **C1.** Merge pull request #3 (live app still misses "tendinitis" and over-alarms on "I don't have chest pain").
- [ ] **C2.** Update the Play Console data safety form (and App Store privacy answers): workout figures, bodyweight average, sleep and steps go to the server and Google Gemini when the on-device model isn't available. Check Play's service-provider rules. `PLAY_CONSOLE_BETA_ANSWERS.md` currently says they never leave the device.
- [ ] **C3.** Protect `main` in GitHub: require a pull request and passing checks.

### Workstream D: measure the coach

- [ ] **D1.** Grow suite 86 to 100–200 scenarios, prioritised: medical (A7), swaps, open questions that reach the model.
- [ ] **D2.** Run `npm run eval:coach` before each release and weekly; watch `coach.answer_rejected` and undo rates.

### Workstream E: finish coherence

- [ ] **E1.** Shared actions for log set, add exercise and reorder (screens and coach call the same function, as swaps do).
- [ ] **E2.** Slim the router in `aiAssistantService.ts` behind suite 86.
- [ ] **E3.** Typed "undo that" in chat.
- [ ] **E4.** Replace text-matching tests as areas are touched; split the largest files (`coachTools.ts`, `aiAssistantService.ts`).
- [ ] **E5.** Joint data: a qualified reviewer marks exercise joints `reviewed`. Joint load stays a training-load caution, never medical advice.

### Workstream F: reviewable exercise science

- [x] **F1. Science register.** Every coefficient and threshold behind strength, load, volume, recovery, standards and swaps is a named constant at its owner, listed once in `SCIENCE_RULES` (`src/engine/scienceRegistry.ts`) with evidence level, sources, relation to *The Poliquin Principles*, code pointers and review status. `npm run docs:science` writes `docs/EXERCISE_SCIENCE.md` and `docs/quality/science-review.csv`; suite 85 fails if they're stale or point at missing code. *(Done on claude/science-registry, 2026-11-29: 29 rules, 8 of them Treise estimates.)*
- [x] **F2. Poliquin assessment.** `docs/science/poliquin-principles-assessment.md`: what still holds, what later research changed, what Treise doesn't use, and the Poliquin-derived values to review first.
- [x] **F4. One training block.** Accumulation (weeks 1–4), intensification (week 5) and realisation (week 6) are defined once in `BLOCK_WEEKS` (`src/engine/periodization.ts`). The starter plan, standard split sessions, week cards, the readiness banner, the coach's deload answer and the science library all read it. Four competing week tables were removed (`getRecommendedSetsForWeek`, `MESO_WEEK_PHASE_NAMES`, the MesocycleManager copy and the narrative switch). A lighter-week session keeps the last normal week's weights and is never used as the next anchor. A set added mid-block starts at the set before it. *(claude/science-registry, 2026-11-29.)*
- [x] **F5. Volume per muscle is coherent.** Targets depend on experience (new lifters: MV to bottom of MAV). On a plan, advice follows the plan's own week ("on plan", "still to do", "lighter week", "not in your plan") and never says "add 2–3 sets". The 3-day starter now trains calves and rear shoulders, and the 8 rows missing rear-shoulder credit were fixed. Suite 85 checks every starter plan against the new-lifter range and MRV. The muscle plan is tagged and declares the muscles it leaves out. Plan volume tables are generated in `docs/EXERCISE_SCIENCE.md`.
- [x] **F6. The Program page shows the plan.** Job: what the plan is for, where you are (week, phase, what the week asks for), this week's workouts, adaptations, then the whole plan phase by phase and week by week. A 6-week strip marks the phases; weeks expand to their workouts with exercise and set counts. Built from existing primitives in `ProgramPlanView.tsx`; data from `buildPlanWeeks` / `planWeekShape` in `muscleBuildingProgram.ts` (suite 85 checks they follow the block).
- [x] **F7. Phase changes that respond to the athlete.** *(Done: `assessBlockTiming` in `periodization.ts`, suggested through `blockTimingSuggestion` in the adaptations carousel, applied with `planPositionPatch` (shared with reset_program), one-tap undo on the Program page.)* Keep the 6-week calendar as the default; bring the lighter week forward when low recovery and falling estimated maxes agree, extend building volume by a week while every main lift still progresses (cap 8 weeks), and let a progressing new lifter skip the lighter week. Each change announced in one sentence with one-tap undo.
- [x] **F8. Industry phase names and calibration.** Phases are named Calibration, Accumulation, Intensification and Realisation, each with a one-line description (`BLOCK_PHASE_LABEL`, `BLOCK_PHASE_DESCRIPTION`); no invented names. An athlete with no lifting data spends week 1 calibrating starting weights (`isCalibrationWeek`, `markCalibration`); week 2 onwards is converted from the last set logged in calibration (`calibratedWeightKg`, never higher on a low-recovery day).
- [x] **F9. Imports skip calibration.** Onboarding explains that importing a program, past workouts or lift maxes means week 1 starts from the athlete's numbers, and the experience question offers the import to anyone who isn't new. Suite 85 checks that Strong history, a lift-maxes sheet and a program spreadsheet with logged sets each skip calibration and set week 1 from the data.
- [x] **F10. Progress page: one card per story.** Strength (trend, level on each lift, personal bests, balance) replaces Strength standards, Trophy case, Strength levels and Balance; Composition absorbs Body weight and Measurements; Training totals merges Recent and Lifetime stats; Activity & recovery merges Steps and Whoop. Old widget IDs map onto the merged cards (`MERGED_PROGRESS_WIDGETS`), so saved selections and coach requests keep working. Defaults: Goals, Strength, Composition, Training totals.
- [x] **F11. Sunset duplicates.**
  - All 27 single-chart pins are retired. Saved pins resolve to the card that holds them (`SUNSET_CHART_WIDGETS`): tape and body charts to Composition, Whoop charts to Activity & recovery, weekly sets to Training totals.
  - The BMI, visceral fat and skeletal muscle mass charts are gone. The scale readings themselves are still stored.
  - The two totals screens are one, the per-lift strength charts moved to the Strength detail, and the Training insights card is retired (its screen opens from Training totals and Strength).
  - Weekly sets per muscle is no longer in exercise detail.
  - The unreachable non-plan Program screens are deleted (SplitEditor, MesocycleManager, GoalPhaseSwitcher), and `reset_program` normalizes old split IDs to the starter plan.
  - Calibration week: the Strength card explains it and holds back the trend and levels until week 1 is done.
  - Composition charts only weight, body fat % and lean mass. The other smart-scale readings (muscle mass, water, bone, protein, BMR, metabolic age, FFMI, subcutaneous fat) are still stored but not charted. The weigh-in form asks only for weight and body fat.
- [x] **F12. Plain, consistent words in coach and card copy.**
  - One glossary: `CONTROLLED_VOCABULARY.plainTerms` in `contentStrategy.ts`. Prose says "estimated max" (not E1RM), "reps in the tank" (not RIR or reps in reserve), "low recovery" (not Amber Shield), "muscle growth" (not hypertrophy), "lowering" (not eccentric), and so on. The science library and the RIR setting may define a term once, next to its plain word.
  - `runReadAloudQaGate` rejects the jargon, so model text that uses it is retried and then falls back. The model prompt gets the same words from `plainLanguagePromptRule`, and readiness reaches prose only through `recoveryLevelLabel`.
  - The two card lines are short and say each point once. Line 1 gives the estimated max trend; line 2 gives today's action, the rep range in brackets and the goal. First-time lines say "to set your next targets".
  - Readiness reasons, the recovery card, progression notes, swap reasons, swap explanations, queue rationale, bodyweight rep notes, plan and split descriptions, the 35 most technical exercise "why it works" lines and the library's "what Treise does" lines were rewritten.
  - Duplicate terms were merged: "Drop 1 set per lift" everywhere, and "reps in the tank" in place of "to spare" and "short of failure". "Retention Shield" and "Trophy Cabinet" are gone from prose.
  - Science cards in chat lead with what the rule means for you; the rationale, formula and source follow. "I don't have a barbell" now gets a swap, not the dumbbell-multiplier card.
  - All 304 exercise "why it works" lines and the form steps use everyday words: "side shoulders", not "medial delts"; "bend your knees", not "knee flexion"; "one side at a time", not "unilateral". The anatomy terms live in `CONTROLLED_VOCABULARY.anatomyTerms` (`anatomyJargonIn`). They are checked on library and cue text only, not on model replies, because some exercise names contain them ("Unilateral Single-Leg Press"). The detail chips say "Hardest in the stretch", "Even through the range" and "Hardest at the squeeze".
  - Body composition copy is plain: the composition card, the goal screen, the Progress summary and the smart-scale section say "smart-scale lean mass", "before eating" and "rough guide", not BIA, fat-free mass, fasted or "directional overlay". Those terms are in `plainTerms`, so model replies are held to them too. Weights there now use the athlete's unit (they were hard-coded kg). The goal screen no longer repeats the same line under "How sure this is" and "How it's measured".
  - Science library titles and topic pills (shown as chat headings) are plain and sentence case: "How long to rest between sets", not "Rest Interval Physiology & Neuromuscular Recovery"; topic "Recovery", not "Biometric Auto-Regulation". The coach's library lookup no longer scores everyday title and topic words; each entry's old technical title is kept as a search keyword, so the same questions find the same entries. The stiff "what this means for you" lines were rewritten. The privacy line no longer says your data never leaves the phone; it now says the cloud model never gets your name, email or notes.
  - "Cleanly" was filler in about 20 cues and notes and is gone. Coach context labels a lift's estimated max as "estimated max", not "E1RM", so the model has nothing to echo. The weekly-sets labels say "Growth target" and "Keep-muscle target". The exercise-mechanics answer says "hardest in the stretch" and "heavy load on your spine", not "lengthened resistance profile" and "spinal/CNS load".
  - The workout-finish and Progress fallbacks lost their filler ("building capacity for your next rep increase", "puts a marker on this target", "adding +3 reps").
  - A new test runs 1,538 deterministic texts through the gate and the anatomy check: readiness, continuity, swaps, progression, queue, plans, splits, the library, exercise lines, form steps, the composition card, the body goal and library titles. It sits alongside the existing checks on every exercise card and everyday coach answer.
  - The page title and search description say "Strength & Muscle Tracker". The installed app name in the manifests ("Treise: Hypertrophy & Strength Tracker") is the store listing, so it's left for you to change.
- [x] **F13. Pre-merge review and QA (2026-11-30).** A code review of the whole branch found and fixed:
  - "Can I train with a partner?", "Is it ok to train after eating?" and similar questions got the medical referral. The "train with / is it ok to" patterns now need a condition, illness or injury after them, and "stroke" needs "had a stroke". Five conversation scenarios cover it (58/58 pass).
  - The phase-timing Undo could overwrite an active workout with sets logged since. It now shows only until a set is logged and clears when a workout is finished.
  - Progress said "Calibration week" during week 2 until a week-2 workout was logged; it now follows the plan's next workout.
  - A hard-coded "2–5 kg" now uses the athlete's unit, plateau and swap notes use plain muscle names (`plainMuscleName` in recovery.ts), and a stray " : " in the train-anyway reply is fixed.
- [x] **F14. Each set says what it is for.** `setIntent` / `setIntentPhrase` in `exerciseInsight.ts` give every exercise card one intent matched to the goal: Build Muscle "to grow your chest" (heavy sets of 6 reps or fewer: "to build strength in your chest"), Lose Fat "to keep muscle on your chest while you lose fat", Stay Lean "to build strength in your chest". The heavier week's "heavier for fewer reps" line uses the same phrases, and the AI card note gets the intent as a fact. Replaces "to keep your muscle" / "to keep your chest strong", which didn't say why.
- [x] **F15. Program page hierarchy.** One focal card, "Week 3 of 6" with the phase as a pill, the week's rule and its workouts (Up next highlighted), replaces the top card and the separate This week card. Removed because they repeated other content or other entry points: the goal/frequency/length line, the phase description (it's in The whole plan), the week strip and legend, the progress bar (the count is now in The whole plan's header), "Back to …" (the Up next row and the Workout tab do it) and "Adapt plan with Treise" (the AI coach button). Suggestion titles no longer repeat the plan name.
  - One hierarchy: every section is a card with its title inside (This week, Changes to your plan, The whole plan, Muscle volume this week), on the same 16px rhythm; the suggestions carousel keeps its design-system header. The whole plan is one card: phase names as small labels over their weeks, one line each, no summary paragraph.
  - Plan momentum is gone, with its sphere graphic and its AI service (`identityMessage.ts`, retired in `canon-ai-guidelines`): it repeated This week and the Workout tab. Five governed AI surfaces remain, and the test now compares the AI-calling services against that list. The Custom exercises card is gone; adding one stays in the ⋯ menu.
- [x] **F16. Strength insight on Progress.** The Strength card ends with "Strength insight" and "Ask Treise", like Composition. `buildStrengthSummary` (`progressOverview.ts`) builds the facts (main-lift trend, new personal bests in 30 days, each lift's level and next level, the balance finding) and a two-line fallback: the trend, then the balance gap or the lift closest to its next level. The model version runs on the goals pipeline (`generateGoalsSummary` / `checkGoalsSummary`) with `STRENGTH_SUMMARY_SYSTEM_PROMPT` and a `strength_summary` voice surface; nothing is asked of the model when nothing is logged, or during calibration. The separate "Balance:" caption is gone because the insight carries it.
- [x] **F17. Program → Phase → Week → Workout.** The Program page shows each layer with its context: the plan line under the title (goal, then how the phases add up: `describePlanShape`), the phase and its purpose in This week ("Weeks 1–4: building volume", `BLOCK_PHASE_PURPOSE`), the week's rule, its workouts (first lift + count), and the week's sets per muscle (logged of planned, usual range one tap away). One suggestion shows at a time ("See all"). The object model adds Phase and Week (Program CONTAINS Phase CONTAINS Week CONTAINS Workout; Week TARGETS Muscle).
  - On a plan, "this week" for muscle volume is the plan week everywhere: `activePlanWeekVolume` counts every session finished since the plan week began (and the workout in progress) against `plannedWeeklyMuscleSets`; the finish report uses the finished workout's own week (`sessionPlanWeekSets`). The knowledge graph, Progress muscle cards, the coach's answer ("Chest: 3 of 9 planned sets in week 3; the usual range is 12–18"), its context (plan line, phase purpose, week rule, "Chest 3/9") and the Program opener all use it. Off a plan, the last 7 days as before.
- [x] **F18. Strength card is about levels.** The composite "+4% main lifts" hero and sparkline are gone from the Progress Strength card (the index still drives the goal screen's strength-vs-weight chart). The levels chart is the anchor; each lift's level and "Started …" are on the Strength screen (F21). The strength insight says the same thing ("3 of your 5 main lifts moved up a level since you started…"), using `LIFT_SHORT_NAME` (movementStandards.ts) so its lift names match the card. "See all" opens "Personal bests" (was "Trophy case"); the card's drill-in is "Strength levels".
- [ ] **F3. Expert review.** A qualified strength and conditioning coach fills in the review CSV, starting with the `product_estimate` rules and the chin-up ratio; agreed changes land in code and register together, with `review` recording who and when.

- [x] **F19. Progress has two lenses: Strength and Body.** Progress is the goal, then **Strength** (standard → movement pattern → exercise) and **Body** (whole body, then each muscle). The Strength screen groups compound lifts under their pattern with its level; "Latest bests" is a view on that screen (no separate Personal bests screen), and training totals are one line there. The Body card (the `composition` widget, now labelled Body; F21 removed its "By muscle" list) opens the Body screen, which holds the muscle cards, each with sets per plan week (`planWeekHistory` in storage.ts: logged against what each week planned), size where measured, and strength only from exercises whose *primary* muscle it is (`buildMuscleProgress`). Retired: the Training totals card and its lifetime/recent screens (old links open Body), the per-lift chart list on Strength, and the cardio tile on Strength levels (recovery belongs on the Workout tab). Dates outside this year show the year.

- [x] **F21. Simpler Progress cards.** The Strength card is the levels radar, personal bests and the strength insight; the per-lift level list moved off the card (it is on the Strength screen). The Body card is composition and measurements; the "By muscle" list left the card because weekly sets per muscle belong to the program (the Program page's This week card). Muscle cards remain on the Body screen. Every time-range control ends with **All** after 1Y (`CHART_TIMELINES` in progressSeries.ts): the whole history from the first entry, change measured since then, nothing to step back to.

- [x] **F22. No duplicate actions.** Removed: the arrow on each weight, body fat, lean mass and tape chart (the page's Log weight / Log measurements button edits them); the Strength card's "See all" (the card's arrow opens the same screen); tapping a level row on the Strength screen (each lift is listed under its movement below); the coach panel's New chat pencil (the thread lasts for the visit and is never stored; session constraints already reset each time the panel opens). The Body card's arrow is labelled for where it goes ("Open weight history, measurements and muscles").

- [x] **F23. Program page distilled.** Each fact once: the header is the plan name and goal (the plan's shape is the whole-plan list); This week shows "Week N of 6", one plain phase pill (the phase purpose: "Building volume", "Going heavier", "Deload"; the standard names stay for the coach), the week's rule once and its workouts; sets per muscle is one line ("47 of 95 planned", whole sets) that expands to each muscle. The suggestion card shows the badge, title and the change, without the rationale paragraph (`ProgramAdaptationCarousel compact`). The whole plan lists plain phase labels and one row per week ("Week 3 · This week 2/4"); a week's rule shows when it is opened.
- [x] **F24. Website shows the real app.** `embed.html` renders the exercise, strength levels, composition, history import and coach cards from the app's own components, for the marketing website to frame in place of hand-drawn copies. The coach reply is asked live from the offline coach.
- [x] **F25. Website cards respond.** The embed cards sit straight on the website and report their height. Visitors can tick sets (the trend line and summary move as on the Workout tab; no RIR column), and change the composition time range. The strength card is the Progress one (`StrengthOverviewCard`). The coach plays one use case (short on time, then trimming the workout) once on screen and takes no input. In place of the import card, the bench press History view shows two years of sample sessions (`benchHistory`). Charts running across years label the year.
- [x] **F26. Insights lead with answers.** A finished exercise keeps only its progress line (`isExerciseComplete`, sets.ts). The Strength and Composition insights have no header or coach button. The composition insight reads the waist and the lifts itself and says what the change means (`buildCompositionOverview`); it never asks the athlete to check something, in fallback or model text.

### Order

1. **C1** now (yours), then **A1–A7** (one session).
2. **B1, B2, B4 and B5** (one to two sessions); **B3** runs alongside and needs a coach's review.
3. **C2 and C3** (yours, any time).
4. **D**, then **E**.
