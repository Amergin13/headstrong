# Why Treise keeps producing duplication: an architecture investigation

Investigated 2026-12-05 on `main` at `5e1af8da` (after PR #40). This explains the cause; it changes no code.
Every number below was measured from the repository on that commit.

## The short answer

Treise describes its concepts (objects, derived facts, actions, words) in **layers that point at the code**,
but the code that runs is **organised by screen and by message**. So each new feature works out what it
needs where it is written, and the rules catch the drift afterwards. The duplicates found in H1-15 were
symptoms of this. The checks added since then stop *identical* copies. They cannot stop the main
remaining cause: two places working out the same meaning in different words.

Five structural causes and one process cause explain nearly every issue in the release plan's history.

---

## 1. Three object models, and the one that runs isn't OOUX

| Model | Where | What it drives |
|---|---|---|
| TypeScript types | `src/engine/types.ts` | Everything that runs: storage, screens, engines |
| OOUX `OBJECT_MODEL` + `ACTIONS` | `src/engine/objectModel.ts` (745 lines, 15 objects) | Coach message parsing (`mentionsIn`), coach context, tests |
| Graph vocabulary | `src/engine/knowledgeGraph.ts` (`KgNodeCategory`: athlete, muscle, joint, biometric, pillar) | The graph's nodes and edges |

- `OBJECT_MODEL` is imported by **6** non-test files (governance, contentStrategy, coachTools, coachAnswers,
  aiAssistantService, a design-system page). **No screen and no storage code imports it.**
- Its attributes name their owner as a **string** (`calculatedBy: 'getLatestBodyweightEma'`). Suite 85
  checks that the name exists. It doesn't check that screens use it.
- So OOUX is a **map of the app**, checked by tests, rather than the structure the app is built from. A
  new card reads `UserProfile` and calls an engine directly, without passing through the object it shows.

**Effect:** "what a Goal is" or "what a Set counts as" can be worked out wherever someone needs it. The
coherence plan counted 20 definitions of a completed set in 16 files; H1-15 found 12 more copies of rules.

## 2. The "knowledge graph" is a bag of derived results, built in 11 places

`AthleteKnowledgeGraph` has 18 top-level fields. How many non-test files read each through the graph:

| Field | Files | Field | Files |
|---|---|---|---|
| `nodes` | 1 | `muscleProfiles` | 6 |
| `edges` | 2 | `goalExpectation` | 5 |
| `links` | 1 | `joints`, `goals` | 3 each |
| `scientificKnowledgeBase` | **0** | `designSystem` | **0** |

- The node/edge graph is barely read. The value is in the flat summaries.
- Two fields are never read through the graph: the exercise-science library and the design-system catalogue
  (`TREISE_DESIGN_SYSTEM`, ~700 lines inside `knowledgeGraph.ts`). Both are still attached to every build.
- **`buildAthleteKnowledgeGraph` is called in 11 files.** App.tsx builds one, memoised, and passes it to the
  tabs. But these build their own:
  - `aiAssistantService` (twice);
  - `workoutFinish`, `coachInterventions`, `coachContextEnvelope`;
  - the components' fallbacks.

  Each passes its own arguments, and the optional ones default to empty (`weeklyVolume = {}`,
  `activities ?? []`). A cache keyed on the inputs makes rebuilding cheap. It doesn't make the results agree.
- Callers also go **around** the graph. `answerGoalExpectation` (`coachAnswers.ts:191`) calls
  `buildGoalExpectationProfile` directly, even though the graph already carries `goalExpectation`, and
  works out bodyweight separately. Today the inputs match, so the Program page and the coach agree. That
  holds **by convention, not by construction**: one changed argument and they disagree. This is the drift
  that rule 9 ("one source per number") keeps having to repair.

**Effect:** the same sum can be worked out from slightly different inputs in several places. The fixes so far
are new rules ("weekly sets come from X") instead of one place that holds those numbers.

## 3. Two ways to change data

- **Coach:** 22 declared `ACTIONS` (`objectModel.ts`) match the 22 `COACH_TOOL_DECLARATIONS`, and a test checks they match.
- **Screens:** change state directly. App.tsx alone has **102** direct state writes (`setProfile`,
  `setWorkouts` and so on). Only App.tsx calls `executeCoachToolCall`.
- Example, logging a set:
  - the Workout tab uses `addSetToExercise` (`TrainTab.tsx:491`);
  - the coach's `executeLogWorkoutSet` (`coachTools.ts:4052`) builds its own completed set.

  Swap was the same until its starting weights disagreed. Then `swapExerciseInWorkout` became the shared path.
- The coherence plan's Stage 3 named this ("screen actions still have separate screen and tool code")
  and it is still open.

**Effect:** every action can behave differently depending on whether the athlete tapped or typed it.

## 4. One very long coach router, where branch order is behaviour

- `processAssistantMessage` (`aiAssistantService.ts`) is about **2,700 lines with 53 top-level `else if`
  branches**. Which branch answers depends on its position. That is how "I missed two workouts" was once
  answered as "two workouts a day".
- There are two ways to produce an answer:
  - 21 hand-written `answer*` functions (`coachAnswers.ts`) call engines directly;
  - the model's facts come from the context envelope over the graph.

  So an offline answer and a model answer can work from different numbers. The coherence plan's Stage 5
  ("offline answers use the same object queries as the model's facts") is still open.
- H1-15 moved the everyday questions into `COACH_INTENTS` and checks overlaps. Action requests still
  pick their exercise, set count and so on inside the long function.

**Effect:** a new phrase or fix is easiest to add as another branch in a 4,000-line file. Any branch can
shadow another, and only the scripted conversations notice.

## 5. Copy is written where the numbers are worked out, and the copy checks only see the AI

- About **2,580 athlete-facing sentences sit in 83 source files**. The biggest holders are
  `coachTools` (299), `knowledgeGraph` (237), `exerciseDetails` (114) and `coachAnswers` (110). Most sit
  next to the calculation that fills them in.
- The copy checks (`runReadAloudQaGate`, which includes the vague-word check `vagueTermIn`, plus
  `checkSummaryVoiceGuidelines` and `clinicalAdviceIn`) run on **model output** and a few fallbacks.
  **Nothing passes the fixed text on the screens through them.** `npm run qa:screens` renders the
  screens, but a person has to read them.

**Effect:** each copy rule (no vague words, plain terms, no jargon, one meaning per colour) gets fixed one
screen at a time, in separate units of work (H1-04, H1-05, H1-12), and comes back on the next new screen.

## 6. The rules are added after the drift, mostly as prose and name matching

- `AGENTS.md` changed in **74 of 323 commits** (23%). In four weeks it grew from 16 KB (32 rules) to **79 KB
  (75 rules)**, then was cut to 11 KB on 2026-11-29. It's now 14 KB.
- The registry records **29 owners, 148 owned symbols, 31 retired copies and 15 forbidden patterns**.
  Every retired copy is a duplicate that was found after it shipped.
- Enforcement matches names and text:
  - `ownedSymbols`, `forbiddenPatterns`, `audit:duplicates`;
  - **234 tests that read source files as text**, up from 217 when the coherence plan asked for behaviour tests.

  That catches a second `calculateE1RM`. It doesn't catch a second way to *get* an estimated max
  (cause 2), or an action done two ways (cause 3).
- `governance.ts` (1,387 lines) mixes the registry with a SWOT, a competitor matrix and design heuristics,
  so the rules that bind code are hard to tell apart from the commentary.

## 7. Process: many sessions, each fixing what it can see

- Work arrives as units of work done by separate agent sessions (Claude, Gemini) with no shared memory.
  Each one fixes the symptom in the file it has open.
- In a 2,700-line function or a 3,400-line graph file, the easiest change is a local regex or a local
  calculation. The registry only helps if the session reads it first (pre-flight step 3).
- Nothing in the structure pulls work towards the owner. The tests push work away from a copy only
  after it exists.

---

## How OOUX, the graph and the AI should fit (and where they don't today)

```
Intended                                       Today
─────────                                      ─────
types + storage (logged facts)                 types + storage
        │                                              │
OOUX objects ── the one vocabulary             screens ─┬─ call engines directly
        │                                               ├─ build their own graph (fallbacks)
graph = objects + derived attributes           coach ───┼─ 53-branch router → answer* → engines
        │                                               └─ model ← envelope ← graph (rebuilt)
screens · coach answers · model facts          OOUX ── describes all of the above; drives the coach's parsing
        │
ACTIONS ── the one way to change anything      screens: direct setters │ coach: ACTIONS
```

The parts exist. Today they sit **beside** the code paths rather than **under** them.

## What would remove the causes (building on what exists, in order)

1. **The graph becomes the only place screens and the coach read results from** (causes 1, 2).
   - Pass the App-built graph into `processAssistantMessage`, `workoutFinish`, `coachInterventions` and the envelope.
   - Delete the other `buildAthleteKnowledgeGraph` calls.
   - Move `designSystem` and `scientificKnowledgeBase` off the graph.
   - Read `goalExpectation`, weekly sets and bodyweight from it, never rebuild them.
   - Add an audit check that only App.tsx, the embed and fixtures build a graph, and that no file outside the
     graph calls the builders the graph already wraps.
2. **`ACTIONS` become the only way to change data** (cause 3).
   - Screens call the same action functions the coach tools call.
   - Start with logging a set (`addSetToExercise`), then add exercise and reorder, as Stage 3 planned.
   - Audit check: no direct `setWorkouts`/`setProfile` outside the action layer.
3. **The router becomes four stages** (cause 4): safety → declared action intent → declared question
   intent → model. Offline answers read the same graph facts as the model.
4. **Screen copy goes through the same checks** (cause 5).
   - `qa:screens` scenarios pass every rendered string through `runReadAloudQaGate`, so a vague word on a
     screen fails CI like it does in a model reply.
   - Derived sentences become attributes on graph objects, as already decided ("derived content is an
     object attribute on the graph"), not literals next to the calculation.
5. **Rules become checks on where things are called, not on names** (cause 6).
   - Allowlists of who may call each builder; retire source-text tests as behaviour tests replace them.
   - Split `governance.ts` into the binding registry and the background documents.

Steps 1 and 2 remove most of the remaining duplication risk; the other three keep it from coming back.

---

## What was done (2026-12-05, `claude/architecture-investigation`)

Each recommendation, what changed, and the check that now fails if it drifts back:

| # | Recommendation | Change | Check |
|---|---|---|---|
| 1 | One graph | Every screen and coach service reads the graph `App.tsx` builds; `knowledgeGraphFor` is the only fallback. `designSystem` and `scientificKnowledgeBase` left the graph. The coach's goals, expectation, plan verdict, body answer, steps, WHOOP and recovery-strain answers read graph attributes; steps and WHOOP readings are built once in `wearableReadings.ts`. | `audit:duplicates` check 6 (who may call each builder); suite 85: given the app's graph the coach builds none; the plan verdict, body answer, steps and WHOOP match the graph |
| 2 | One write path | Log a set, swap, add, remove and move each run one function in `sessionPreparation.ts`, named by the action's `performedBy` and called by the Workout tab and the coach tool. Every write to saved data (all 112 in `App.tsx`) goes through `commit(by, …)`, naming an `ACTIONS`, `SCREEN_ACTIONS` or `SYSTEM_EVENTS` id. | `audit:duplicates` checks 7 and 8; suite 85: coach and screen give the same workout on 3 use cases, every declared change is distinct and used; suite 86 `log-set-moves-the-rest` |
| 3 | Four-stage router | `coachRouteStage`: safety → request → declared question → model. 16 inline question patterns became `COACH_INTENTS` with corpus phrases and 5 newly declared overlaps (one surfaced a real precedence: "I slept badly" gets the tired reply). Offline answers that worked out steps, WHOOP values, last night's readings or strain themselves now read the graph's attributes or the recovery card's reading (`currentRecoveryLog`), the same facts the model gets. The joint answer reads `kg.joints`; plan position and streak answers use `planPosition` and `computeTrainingStreak`, as the model's context does; the model's active-days fact now counts days by the streak's rule (`activeDaysLast7d`). | suite 85: every corpus phrase reaches its intent, no question changes data |
| 4 | Screen copy through the copy checks | `npm run qa` runs every rendered line of 11 use cases × 3 tabs (about 1,500 lines) through `runReadAloudQaGate` and `clinicalAdviceIn`. The plan verdict (`planGoalStory`), the steps sentences (`stepsSummary.progressText`, `improveText`) and the WHOOP sentence (`whoopSummary.coachingText`) became graph attributes; `buildStepsCoachingSummary` and `buildWhoopCoachingSummary` are retired. | `test:local:e2e` (`scripts/screenCopy.ts`) |
| 5 | Call-site checks, governance split | Builder and write-step allowlists; three source-text checks retired; `governance.ts` (445 lines) keeps only the binding rules, `governanceBackground.ts` the ledger, SWOT, heuristics and competitor matrix. | `audit:duplicates`; suite 85 registry checks |

Real divergences found while doing it: the coach's context had goals without bodyweight or expectation; lb athletes saw cm in the exercise sheet and coach chart; the graph rounded bodyweight to plate sizes; a coach-logged set skipped recalibration and carry-forward and rounded a typed lb weight; a coach-added exercise and a coach reorder used their own code; the coach's body answer ignored a scale's own lean mass and older arm readings; with two watch syncs on one day the Workout tab took the later count and the Progress average counted the day twice, while the coach took the day's highest; the coach's recovery answer read the last saved row, so a month-old HRV could be called today's and a later steps-only sync hid the day's strain. The model was told every logged activity was an active day, so a 10-minute walk counted there but not in the streak; and the joint answer reordered the shared graph's joints.

Every change to saved data now names the declared action or event behind it. What stays deliberately outside: the website embed's in-memory example athlete, and the wearable and activity sync hooks, which write only through writers bound to their declared event.
