# Treise release plan

**Written:** 2026-12-02 · **Based on:** `main` at `13780474` (PR #13) · **Current horizon:** 1

This is the one place work toward release is tracked, by any tool (Claude, Gemini/Antigravity or another). `docs/COHERENCE_PLAN.md` is the history and evidence behind it; its open items now live here as units of work. Code is the source of truth: if this file and the code disagree, fix this file.

## Horizons

| Horizon | What | Status |
|---|---|---|
| **H1: smart tracker** | Take the fitness experience from ok to great: the right weight, reps and sets every session, wherever you train, explained plainly, with a coach that acts on the same objects as the screens. Release: Play Store production and the PWA (v1.1.0). | **Now** |
| H2: habit | Behavioural psychology and neuroscience to reinforce training habits. | After H1 release. H1 keeps the ground ready: `computeTrainingStreak`, the Progress process-habit ring and the telemetry events below. No H2 features ship in H1. |
| H3: nutrition *or* community | Not decided. | Decide about 6 weeks after H1 release, using [the H3 decision](#h3-decision). Nutrition is being tried on one phone first ([H3-01](#h3-01-nutrition-on-one-phone)). |

## What "great" means: the H1 release bar

H1 ships when all of these hold:

1. Every **Must** unit below is Done.
2. The [release-candidate checks](#4-release-candidate) pass, including a walk-through of every use case on a real Android phone.
3. Coach quality: safety and medical recall 100% on suite 86 and `eval:coach`; wrong changes 0; unsupported numbers shown 0; follow-ups resolved ≥ 95%.
4. Load quality: every case in the golden load table (H1-02) matches; no default swap raises spinal or joint load.
5. The release metrics in H1-09 are measurable from live telemetry from day 1.

## How work is tracked

**A unit of work** is one outcome an athlete would notice or a risk removed, with:

- one owner domain in `CANONICAL_ARCHITECTURE_REGISTRY` (extend the owner; never a second copy);
- a **Done when** that a check proves, and the check stays in the suites afterwards, so the unit can't quietly regress;
- the [use cases](#use-cases-the-qa-matrix) it touches, which decide what QA it needs;
- a size of one to three sessions. Bigger: split it (H1-02a, H1-02b).

**Status:** `Next` → `Doing` → `Review` (PR open) → `Done` (merged and checked), or `Blocked` (waiting on someone outside the code). At most **one unit in Doing per tool**; units that touch the same files run one after another, never in parallel.

**Branches and pull requests:** one branch per unit, named for the tool and unit (`claude/h1-02-load-decisions`). The PR title starts with the unit ID (`[H1-02] …`) and fills in the PR template. Tick the unit's boxes and change its status here **in the same PR**.

**New ideas** go in [Later](#later), not on the board, unless they block a Must.

**Where to look:** the **Project** page of the design-system site (`npm run design-system`) shows this board, what's waiting on you and the latest QA results. It reads this file, so edit here.

**Weekly review (15 minutes):** update statuses, run `npm run qa:release` on `main` and `COACH_EVAL_BASE_URL=… npm run eval:coach`, and look at the contact sheet end to end.

## The quality gate

Every change passes the tiers that apply to it. Commands are in `package.json`.

### 1. Every change: automated (`npm run qa`)

Type check, engine suites (incl. suite 85 coherence and suite 86 coach conversations), API proxy tests, production build, and `test:local:e2e` (the local API routes, all 13 Local Test Lab scenarios rendering without an error screen, and every line of text on 11 use cases' Workout, Program and Progress tabs passing the copy checks the coach's replies pass: `runReadAloudQaGate` and `clinicalAdviceIn`, via `scripts/screenCopy.ts`). CI runs the first four on every PR. Add `npm run audit:swaps` when a change touches swaps, exercise data or load rules.

### 2. Every UI, copy or number change: visual (`npm run qa:screens`)

Renders every scenario on Workout, Program and Progress as a 412px phone (full page height) and writes `qa/screens/<branch>-<sha>/index.html`, grouped by use case. It flags error screens, sideways scrolling and console errors automatically. Pass the use cases you touched to sweep only those (`npm run qa:screens -- UC3 UC4`). Look at every touched row: right numbers, right words, nothing clipped or repeated. Say in the PR which use cases you checked.

### 3. Every change to what the app does: the gold standard (`npm run qa:gold`)

`scripts/qaGold.mjs` states what each use case must do for the athlete and checks it by using the app: it presses controls where they are drawn, moves the clock forward days, closes and reopens the app, then reads the screen and the saved data. It takes about 7 minutes, or run the use cases you touched (`npm run qa:gold -- UC2`). `QA_GOLD_DAY=Sat` starts every phone's clock on that weekday; use it when a change touches training days. The standard and the latest score are in `docs/quality/gold-standard.md`, and the design system's Use cases page shows each with its picture (`QA_GOLD_PICTURES=1` takes every picture again after a screen changes). Add a standard for every fault an athlete could meet, and never loosen one to make it pass. It is not in CI, so run it before opening a PR.

### 4. Every unit of work: on a phone

`npm run local`, open the LAN address on a phone, and walk each touched use case in the Local Test Lab. Add the unit's **Done when** check to the suites.

### 5. Release candidate

`npm run qa:release` (everything automated above, plus `audit:swaps` and `verify:playstore`), `eval:coach` against the release deployment, a walk-through of all use cases on a real Android phone, the privacy policy and store data-safety answers checked against what the code sends, version bump, release notes. Build the bundle only with `./gradlew bundleRelease`.

## Use cases: the QA matrix

The scenario lists live in `scripts/qaScreens.mjs` (`USE_CASES`); keep the two in step.

| ID | Use case | Local Test Lab scenarios | Automated cover | What good looks like |
|---|---|---|---|---|
| UC1 | Start: onboarding to first workout | `fresh-onboarding`, `starter-day1-calibrated` | e2e render; suite 85 (calibration, imports) | Three steps, a plan, a first workout with calibration explained; no invented numbers. |
| UC2 | Train today: targets, logging, finish | `mid-plan-normal`, `today-finished` | e2e render; engine suites | Today's weight and reps readable in 3 seconds; a set logs in one tap; finish shows true time and sets. |
| UC3 | Next session: weights, reps and sets move correctly | `primed-progression`, `mid-plan-normal`, `returning-cycle-2` | progression suites; golden load table (H1-02) | The next target follows the rule and the card says why in one line. |
| UC4 | Swap and location: gym, home, travel | `home-gym`, `travel-bodyweight` | `audit:swaps`; suite 85 swap rules | Same muscle and pattern; conservative or calibrated start; never more spinal load. |
| UC5 | Recovery and readiness | `recovery-gate-blocked`, `amber-shield`, `active-days-wearables` | readiness and recovery suites | Advisory, never blocking; one-tap opt-in changes. |
| UC6 | Program: is it working, where am I, what changes | `mid-plan-normal`, `returning-cycle-2` | suite 85 (block weeks, plan volume, plan verdict) | Main goal with its two-line verdict; This week (its workouts and sets per muscle, no Start: the Workout tab starts workouts); Phases, each saying what it gives the athlete and why; suggestions with one-tap undo. |
| UC7 | Progress: strength, body, insights | `strength-imbalances-female`, `mid-plan-normal` | progress and AI-surface suites | Each fact once; insights lead with the answer; nothing shown without data. |
| UC8 | Coach: questions, actions, safety | `mid-plan-normal` (open the coach) | suite 86; `eval:coach` | Safety and medical replies fixed; questions change nothing; actions confirm and undo. |
| UC9 | Units and saved data | `imperial-lb` | storage, migration and backup round-trip tests | Every weight in the athlete's unit; nothing lost across updates, tabs or a backup restore. |
| UC10 | Nutrition, on the phone it is unlocked for | `mid-plan-normal` | suite 91 | One page with a plan, only targets or neither; nobody else can tell it exists. |
| UC11 | Pictures: the showcase athlete for the stores and website | `showcase-strength`, `showcase-low-recovery` | suite 85 | Public pictures show six months of realistic, rising lifts; every number is the app's own. |

## H1 board

| ID | Unit | Priority | Status | Use cases |
|---|---|---|---|---|
| H1-01 | Tracking and QA foundation | Must | Review | all |
| H1-02 | Load decisions are one coherent rule set | Must | Done | UC1–UC5, UC9 |
| H1-03 | One card system | Must | Doing | UC2, UC5–UC7 |
| H1-04 | All copy follows the guidelines | Must | Doing | all |
| H1-05 | The object model and the AI act as one | Must | Next | UC2, UC4, UC6, UC8 |
| H1-06 | The core logging loop is fast and calm | Should | Next | UC2, UC3 |
| H1-07 | Science reviewed by a qualified coach | Should | Blocked: reviewer | UC3, UC4 |
| H1-08 | Store and privacy compliance | Must | Blocked: you | UC8, UC9 |
| H1-09 | Release metrics | Must | Next | all |
| H1-10 | Repository hygiene | Should | Next | none |
| H1-11 | Insights live on their objects | Must | Review | UC2, UC5–UC7 |
| H1-12 | Every colour has one meaning | Must | Review | UC2, UC5–UC7 |
| H1-13 | Every goal says what is realistic | Must | Review | UC4, UC5, UC7 |
| H1-14 | A missed workout never costs the athlete | Must | Done | UC1, UC6 |
| H1-15 | One source for every rule, and nothing solo | Must | Review | all |
| H1-16 | One graph, one write path, one router | Must | Review | all |
| H1-17 | Onboarding in three screens | Must | Review | UC1 |
| H1-18 | Illustrations in Forged Bronze | Should | Next | UC1, UC2, UC5, UC7 |
| H1-19 | Training days anchor the week | Must | Review | UC1, UC6 |
| H1-20 | Every use case meets a gold standard | Must | Review | all |
| H1-21 | The program fits the athlete's week | Must | Next | UC1, UC2, UC6 |
| H1-22 | The program grows with the lifter | Must | Next | UC1, UC4, UC6 |
| H1-23 | Imported programs keep their method | Should | Next | UC1, UC6 |
| H3-01 | Nutrition on one phone | Trial | Review | UC10 |

**Order:** H1-01 → H1-02 (the numbers are what a tracker is judged on) → H1-11 (decides which cards exist before they migrate) → H1-03 → H1-04 (both touch the same components, so one after the other) → H1-05 → H1-06 and H1-09. Start H1-07 and H1-08 now; they wait on people, not code.

### H1-01 Tracking and QA foundation

- [x] This plan, the use-case matrix and the board.
- [x] `npm run qa`, `npm run qa:screens`, `npm run qa:release`.
- [x] PR template with the unit ID, use cases and checks.
- [x] Project page on the design-system site (`npm run design-system`, or open `design-system.html`): the board, what needs you, and the latest QA, coach and review results, read from this file and `qa/status.json`.
- [ ] Protect `main` on GitHub: require a PR and the CI checks (was C3; needs you).

**Done when:** every PR after this one names a unit and shows its checks.

### H1-02 Load decisions are one coherent rule set

**Outcome:** for any exercise, session, swap, location or recovery state, one function answers "what do I lift next, and why": weight, reps, sets and reps in the tank, with the reason. Screens, swaps and the coach all show that answer.

**Evidence now:** the rules are spread across `progression.ts` (1,313 lines), `progressionRules.ts`, `loadPersonalization.ts`, `continuityEngine.ts` (3,060 lines), `sessionPreparation.ts`, `swapRecommendations.ts` and `periodization.ts`. `TrainTab.tsx:529` works out an added exercise's starting weight inline (60% of a base weight, rounded to 2.5) outside those owners. The golden swap table (B3) is automated but not yet reviewed.

- [x] Map every path that sets a weight, rep target or set count (session to session, swap, location switch, low recovery, calibration, block week, added exercise, lb rounding). The decision order is on the Project page under **Training rules**.
- [x] Low recovery limits the weight, never sets or reps: nothing goes up, with a 1-tap option to lift about 5% lighter, to the nearest loadable weight (`lowRecoveryWeightKg`, register `recovery-low-day-load`). Every screen and coach answer uses the `LOW_RECOVERY_*` sentences; a lighter day is never the anchor for the next session.
- [x] Warm-ups are worked out from today's working weight whenever it changes (`warmupSetsForWorkingWeight`, register `warmup-ramp`), with plain labels. The inline warm-up maths in `TrainTab.tsx` is retired (`forbiddenPatterns`).
- [x] Every rule in plain words on the Project page: decision order, block weeks, worked examples computed live, and the science register by area with evidence and sources.
- [x] One entry point returns the prescription and a reason trace; the existing owners become its steps. Retire inline load maths in components (`retiredSymbols`, `forbiddenPatterns`). *`prescribeExerciseLoad` / `explainExerciseLoad` in `loadPersonalization.ts`. Every weight a component writes now comes from the engine: Add exercise is `prepareAddedExercise` (the 60% maths and the 12/16/40 kg seed are gone), a logged set is carried forward by `carryLoggedSetForward`, Add set / Add warm-up set are `addSetToExercise`, and set 1 recalibration is `recalibrateSetsAfterSet1`. `npm run qa` proves it on screen in Chrome: (1) the Workout tab's sets equal the engine's in 8 scenarios (51 exercises); (2) in 5 scenarios (UC3 progression and mid-plan, UC4 home gym, UC5 low recovery, pounds) it logs a heavier set, adds a set, a warm-up and an exercise, takes the swap sheet's recommendation and asks the coach "why are my weights what they are today", and fails unless every number matches the engine (`scripts/scenarioActions.ts`). It found and fixed three bugs: off-plan athletes got 0 kg for an added exercise, an added warm-up in pounds wasn't a loadable weight, and the coach answered "why are my weights…" with the workout briefing (suite 86 `why-weights-today-*`).*
- [x] Golden load table: about 30 hand-checked cases across those paths, in suite 85. *32 cases in `src/engine/prescriptionExamples.ts`: progression, rep-range change, heavier block week, pounds, low recovery, calibration, lighter week, swaps, home and travel, added exercise, warm-ups.*
- [x] The exercise card's second line and the coach's "why" read the same reason trace. *The coach's answer is `explainExerciseLoad`; suite 85 checks the card and coach agree on every exercise today, normal and low recovery, and on the Local Test Lab's UC3/UC4/UC5 and pounds scenarios that the card, coach and swap sheet give the same numbers (35 exercises, 6 swaps, with the swap picked for the day's location and recovery as the sheet does); the qa click-through checks the same on screen. The app now prepares workouts at today's real recovery, so nothing goes up on a low day.*
- [x] `docs/EXERCISE_SCIENCE.md` describes the flow (`npm run docs:science`): decision order and worked examples.

- [x] Science alignment with the stimulus and goal brief (2026-12-12): hard sets (3 or fewer reps in the tank, helper muscles at half credit) and the 6-week deload already matched. Losing fat now trims the building range by 30% (`FAT_LOSS_VOLUME_TRIM`), and `PER_SESSION_MUSCLE_SET_CAP` (12 building, 8 losing fat) is registered (`volume-session-cap`), with built-in plans tested against it. Pelland et al. is cited as 2026 and Robinson et al. (2024) backs the effort rules; the stale 85% and per-muscle numbers in the library are gone. Not built: set increases triggered by a stall (the block raises sets by the calendar), per-muscle weekly autoregulation, and a maintenance goal (Stay Lean is a slow build).

**Done when:** the golden table passes, no component computes a load, and UC3/UC4 sweeps show the same numbers on the card, the swap sheet and in the coach.

### H1-03 One card system

**Outcome:** every surface is either a single-signal component or one of three card archetypes (action card, diagnostic card, drill-in sheet), each with a fixed slot order built only from existing tokens and text styles. The spec is `ds-card-archetypes` in `src/engine/knowledgeGraph.ts`, shown on the design-system page.

**Evidence now:** about 80 elements use `wk-card`; 9 use the `.wk-card-header` archetype added in PR #13. The header row centres its button, so the button moves when a "Superset A1" eyebrow appears.

**Decisions (2026-12-02):** the proposed card spec's structure is adopted (component vs card, the four-question routing, three archetypes, five slots, guardrails) with the design system's own values (20px titles, 12/16px text, 24/12/8px radii, 16px padding, tokens only). Action cards lead with the two-line summary; diagnostic cards put it under the canvas after a hairline. A summary never sets the athlete homework, including single-point states.

- [x] Write the spec into `ds-card-archetypes` and render it on the design-system page.
- [x] Inventory every card and sheet: component or which archetype, and what differs from its slot order ([card inventory](quality/card-inventory.md)).
- [x] Header row: the button aligns with the top so an eyebrow never moves it.
- [x] Migrate cards to their archetype, first pass (2026-12-02): every titled card is on `.wk-card-header`; 11 dialogs moved to the sheet layout (`wk-sheet-header` / `wk-sheet-body`); the finish summaries and the Muscle summary moved under their numbers; non-grouping eyebrows ("Session takeaway") removed. Dialogs and forms rule added to `ds-card-archetypes`.
- [ ] Migrate cards, second pass: borderless KPI strips for Strength levels, Balance and Sets per muscle (raised sub-cards today); the two-line summary for Sets per muscle (the measurement and lift charts have theirs, 2026-12-03); "Goal takeaway" eyebrow on the goals ring.
- [x] Rewrite single-point summaries that set homework ("check in again…") to state what is known (chart single point, first weigh-in, short weigh-in run, no-weigh-in composition line). The goal card's `nextStep` ("Keep weighing in each morning…", `athleteGoals.ts`) and the composition empty state (`compositionOverview.ts`) still set homework; they move to H1-04.
- [x] Suite checks: every titled `wk-card` uses the header archetype; every dialog uses the sheet layout; diagnostic summaries sit under their numbers (Composition, Muscle, both finish cards); one weigh-in or tape reading sets no homework (suite 85).
- [x] `npm run design-system:sync`; the catalog shows each archetype once (`ReadinessBanner` retired).
- [x] Logging sheets share one pattern (2026-12-03): weight, measurements and one-body-part sheets rebuilt on `.wk-input` boxes, one status row for the scale and the tape, one Save; the scale's Pair button no longer squeezes its text into one-word lines; Log weight no longer pre-fills an earlier weigh-in as today's; Log active session uses the same field labels. Rule added to `ds-card-archetypes`. About you shows only details not captured elsewhere (a height from a logged reading counts; the sample athlete has all three). The smart scale and tape cards lead with the value of tracking body fat, lean mass and measurements over time, and can be hidden; Settings (Wearable & recovery) and the coach bring them back (`showScaleCard` / `showTapeCard`, suite 86 `device-card-hide-then-add-back`, backup round trip in suite 1).
- [x] One exercise, one card (2026-12-03): the Progress exercise card, the drill-in History tab and the coach chat card are the same `ProgressChartCard`, fed by `buildExerciseTrendModel` (`exerciseDetails.ts`) on the workout card's own calculation (`buildExerciseInsight` / `bestSessionE1rmKg`), which the personal bests list and the strength trend now also use. KPI strip Estimated max (latest) | Best set | Last; the badge measures within the window, so a falling line never shows a rising badge; "EST. 1RM", "7-DAY AVG" and "vs prior quarter" became plain sentence case; every chart date reads "Jun 7"; Progress, Goal detail and Muscle charts lost their axes; summaries state how often and the best ever instead of repeating the figures. Suite 58 checks the three surfaces share one estimated max.
- [x] Exercise details: two jobs, two tabs (2026-12-10, `claude/h1-03-exercise-detail`): the drill-in sheet is Overview | History, the same from every entry point, as in the established lifting logs (Strong, Hevy). Overview is what the exercise is and how to do it: What it trains, How to do it (plain-word cues for every library exercise and movement pattern, and a Find a demo on YouTube link that opens YouTube, so nothing loads until the tap) and Common mistakes with their fixes (`FORM_MISTAKES_BY_FAMILY`). Opened from a workout card (now also by tapping the exercise name), it starts with Today: the card's own two-line briefing, then weight, reps in the tank, rest and tempo as four figures (`todayFigures`, `tempoFigure`), then why the weight is what it is and the warm-up. History keeps progress and sessions together. Retired: the Form tab, the looping form-clip figure (`ExerciseFormClipPlayer`, `exerciseFormClips`), the Pace me tempo pacer (`TempoPacer`), the duplicate quick actions (Swap in program, Plates, Warm-up set, Add set live on the card) and the Muscles/Movement/Joint grid. The progression reason states the date in words ("on Nov 28"), and a 9-day gap reads "about once a week". Still to do: one chosen demo video per exercise in place of the search.
- [x] One row per object, first pass (2026-12-10, `claude/h1-03-object-rows`): every object in a list draws its row from `ObjectRow.tsx` (spec `ds-object-rows`): name, one metadata line joined with " · ", one figure on the right, a chevron when it opens. Exercise rows (`ExerciseRow`: the day last done or the plan's "3 sets of 8–12 reps", then "Estimated max") on Strength standards, Personal bests, the planned workout and the saved-workout sheet; Workout rows (`WorkoutRow`: Done tick, the one filled "Up next" pill, day, what it holds) in every plan week, split by hairlines with only the next workout raised. The planned workout's header lost "Upcoming" twice, brackets and "•" ("Fri, Dec 11 · Workout 12 of 24 · 5 exercises"). Names and metadata wrap rather than cut a figure off. Suite 85 checks the four screens use the template and that only it draws the current-status pill. Still to do: Session, Set, Muscle, Phase and Body part rows, and the card header template.
- [x] Session and Set rows (2026-12-10, `claude/h1-03-set-session-rows`): the exercise history lists each session as the Session row ("Thu, Dec 10", workout · estimated max) with its sets as Set rows ("Set 2", "2 reps in the tank", "70 kg × 8"); the saved-workout sheet uses the same Set row, so a set reads the same in both places. Retired the "@2R" and "• 2 RIR" shorthand; the sheet's date line reads "Fri, Dec 4 · 46 min". Suite 85 checks both screens use the rows and that no logged set shows RIR shorthand. Still to do: Body part, Setting (Athlete attribute) and Muscle rows, the card header template, exercise details sections.
- [x] Today figures with icons (2026-12-10, `claude/h1-03-today-icons`): weight, effort, rest and tempo are four figures, two to a row, each under an icon instead of a label (dumbbell, gauge, clock, metronome; labels still spoken). Effort reads "2 in the tank"; tempo shows its code ("3110", one digit per phase) and is read aloud in words (`tempoAsFigure`). Strength standards rows also drop the date. `StatRow` takes an optional `icon` per figure; icons only where the symbol carries the meaning.
- [x] Exercise menu holds details, swap and note only (2026-12-10, `claude/h1-03-today-icons`): Add set, Add warm-up set, Remove last set, Move down and Skip today are gone; the plan sets the sets, warm-ups and order, and an unlogged exercise is simply not done. The coach can still reorder or remove an exercise (`reorder_workout_exercises`, `modify_workout_exercises`).
- [x] One name per exercise (2026-12-11, `claude/h1-03-exercise-names`): catalog names spell out the equipment ("Barbell Romanian Deadlift", "Dumbbell Lateral Raise", "Seated Dumbbell Shoulder Press"), with the old shorthand kept as aliases; the duplicate incline dumbbell curl is merged; the training-sheet import maps its own spellings ("Incline BB Bench Press", "One Arm Dumbbell Row" and 5 more) onto the catalog instead of adding copies. Storage v12 and backup import move saved history onto the one id and name (`EXERCISE_ID_MERGES`, `consolidateExerciseRefs`). Suite 85 checks the catalog, the migration and the sheet.
- [x] Primary lifts first (2026-12-11, `claude/h1-03-primary-lifts-first`): every workout runs its compound lifts (squats, presses, deadlifts, rows, pull-ups, lunges) before its smaller lifts (curls, extensions, raises, core, carries), in every plan and generated session and after adding, swapping or moving an exercise. Coach suggestions never put a smaller lift ahead of a main lift; asked to, the coach moves it first among the smaller lifts and says why. The screens show only the order; the coach explains it (`exerciseOrder.ts`, science entry `exercise-order`). The 6-week plan's Shoulders and Arms day now starts with the press instead of the lateral raise. Suite 85 checks plans, sessions and edits; suite 86 the coach.
- [x] Workout briefing shaped like an exercise card (2026-12-11, `claude/h1-03-briefing-strip`): an eyebrow ("WEEK 3 OF 6 · 46 MIN", time measured from your own workouts, left out until one is timed) over a header naming the phase goal in the Program page's words ("Build muscle"), and two lines drawn by `CoachSummaryText`. Line 1 (white) says how the phase gets there, `blockPhaseBrief`: "Phase 1 adds sets and effort each week." Line 2 (paler) always starts with "Today": the one thing that changes today (first workout, a new plan building on earlier lifts, first time on a workout, back after a gap, low recovery, recovering muscles, lighter weights chosen, a swap, a second workout) or what changes since last time, `describeChangesSinceLastTime` ("Today adds a set to each lift, at last time's weights."). Plain phase words on the Program page too ("adding sets", "a lighter week"); the low-recovery button reads "Go lighter today". The images are the H1-18 anchor studies until Antigravity makes final ones.
- [x] Briefing cards without images (2026-12-11, `claude/h1-18-plain-briefings`): the workout briefing and the Program goal card no longer carry a background image (`briefingIllustration`, `CARD_BACKDROP_ILLUSTRATION_STYLE` and their images retired); illustrations stay on suggestions and the workout complete medal.
- [x] One goal verdict (2026-12-11, `claude/h1-03-goal-illustration`): the Progress goal takeaway for the main goal now leads with the Program goal card's verdict and first line (`buildPlanGoalStory`: since the plan began, the plan's main lifts, strength not judged before the phase it is meant to show), then what is realistic. Its sign dots follow the plan's signs. Coherence check 5c-iii-a.
- [x] Suggestions as offers (2026-12-11, `claude/h1-03-goal-illustration`): every coach suggestion (Program carousel, Balance card, exercise details) is two lines, the change as an instruction ("Start with Romanian deadlift") and why in one short sentence ("Train it first to balance your strength profile."), with an X to dismiss and a small secondary "Accept". No badge or metadata line. Rules in `ds-suggestion`; lines from `changeHeadline` / `changeReason`; coherence check 5c-iii-b. `InterventionActionBar` retired. Swap suggestions show a bronze split-squat statue on the right, faded into the card (`public/illustrations/suggestions/swap.jpg`); the other kinds of change get theirs under H1-18.
- [x] Get Lean (2026-12-11): the fat-loss goal is "Get Lean" everywhere (`GOAL_DISPLAY_NAME`, onboarding: "Lose fat while you keep or build muscle", the phase header "Get lean", exercise and goal lines "while you get lean", the coach's goal words). Swap suggestions show a female or male statue by the athlete's sex (`athleteSex` on the suggestion).
- [x] Page titles without eyebrows (2026-12-10): Workout, Program and Progress titles stand alone; retired "6-week starter plan · Week 3 of 6", "10 of 24 workouts done" and "Your progress" (the week is in the Workout briefing; the plan count is no longer on Program). Suite 85 checks.
- [x] One Suggestion archetype (2026-12-10, `claude/h1-03-set-session-rows`): Program's suggested changes, the Balance card and the exercise sheet all show a coach suggestion with `Suggestion` (`Header.tsx`, spec `ds-suggestion`): the change as the title, "Balance · Changes 3 workouts", one sentence of why (left out under a finding that already said it), Accept / Dismiss. Retired the category pill, sparkles, quote bar, nested box, the Balance "1 to work on" / "Balanced" pill and the Poliquin footnote (in the science library). The level-gap finding reads "Your deadlift & hinge is a full level behind your bench & chest press: Untrained IV against Novice IV." with no nested brackets.
- [x] Strength standards rows drop the set figure (2026-12-10): under a standard the row reads "Leg press" · "Dec 1 · Estimated max 120 kg" and opens the lift; the level bar gives the verdict. The Exercises tab keeps the best set, which is the record there.
- [x] Exercise details Today, plainer (2026-12-10, `claude/h1-03-set-session-rows`): "3 sets of 8–12 reps" heads it, then weight, reps in the tank and rest as figures with sentence-case labels, then one sentence with the tempo in words ("Lower for 3 s, pause 1 s.") and why the weight. Retired the repeated rule, the estimated-max trend line (History charts it), the tempo code (`tempoFigure` → `tempoInWords`) and the caps labels. A one-row version was tried and rejected: one prescription is not a list, and its 12 px metadata buried the numbers used mid-set.
- [x] Composition shows change, not size (2026-12-03): the stacked area from zero (a grey block where a 1.3 kg gain was under 2% of the height) became one row per metric, Weight, Body fat %, Lean mass and Waist, each with its figure, change and its own 7-day-average line. The summary follows the athlete's data: smart scale (what the change is made of, only after 12 weeks and beyond ±2), weight and waist (the waist as the sign of fat), weight alone (pace against the goal). The abdomen tape site is folded into Waist, the industry-standard name for the same navel measurement (storage v11 moves saved readings and a pinned Abdomen chart; backups import the same way; "belly", "tummy" and "stomach" mean waist to the coach). Science rule `composition-change`.
- [x] The coach never draws its own charts (2026-12-03): charts and cards in a chat answer come only from `coachVisualsFor`, drawn with the Progress components. The model is told the app shows its own chart, and `drawsVisualInText` in `runReadAloudQaGate` rejects text tables, bar characters, code blocks, diagram syntax and "here's a chart" claims, so such a reply falls back to the data-based answer beside the app's chart (scenarios `cards-model-table-withheld`, `cards-model-bars-withheld`).
- [x] Body summary cards (2026-12-03): Composition, Measurements and Muscle groups each open with one summary card that says in words what the charts or cards below show (`buildCompositionOverview`, `buildMeasurementsSummary`, `buildMuscleGroupsSummary`), with the segment's primary action (Log weight, Log measurements) inside it. The standalone action button, the old composition text with its smart-scale caveat and the body fat / lean mass grid are gone; the time scope moved above the card it changes.
- [x] Quiet trend KPIs (2026-12-03): the estimated max is no longer drawn in the accent (KPI figures stay primary text), and the change flag sits directly under the figure it measures, showing the amount alone ("▲ 2.7 kg"); the start date is already under the line, and the full "since Mar 3" is its spoken label.
- [x] Program is the road to the goal (2026-12-03): the page title is the goal, and it opens with "Is it working?", a verdict on the chosen goal's own signs (strength, weight pace, size) with two lines on what changed since the plan began and how the plan gets the athlete there (`buildPlanGoalStory`). A strength sign is not held against the plan before its heavier phase. The whole plan is a roadmap of phases, each led by the job it does for the goal (`BLOCK_PHASE_GOAL_VALUE`, `buildPlanRoadmap`): the current one open with its weeks, this week's workouts and Start; the others open to their weeks. The coach opens and answers "Is my plan working?" with the same verdict (scenarios `plan-goal-verdict-*`). Weight pace has one owner (`weightPace`; Body's summary no longer computes its own, and losing fat reads faster/slower the right way round, gaining reads "the wrong way"). Plateau swaps are judged only in the heavier phase, rotate accessories only and never cross each other (science rule `plan-goal-verdict`). Main lifts have one definition (`planMainLiftIds`).
- [x] Body has three segments, Composition | Measurements | Muscle groups (each its own Progress detail, so the coach opens on the right one); muscle group cards show hard sets, strength, size and the insight, without listing every exercise (2026-12-03, suite 85).

**Done when:** the checks pass and the full `qa:screens` sweep shows each card's slots in its archetype's order, with the same title position, spacing and action placement on every card.

### H1-11 Insights live on their objects

**Outcome:** screens show insights only on the object they change (Workout, Program and Week, Exercise, Progress cards); recovery internals, joint load and the science library have no card, tab or page, and the AI Coach can still read and explain all of them. The policy is each object's `exposure` in `OBJECT_MODEL` plus `UI_EXPOSURE_TOPICS` (`src/engine/objectModel.ts`).

**Evidence now:** the Training insights page (`KnowledgeGraphCard`) and `RecoveryScoreCard` are deleted and listed as retired symbols. Recovery shows only as the Workout advisory when it changes today, with the 1-tap lighter weight; the Workout options no longer offer a recovery card toggle (the saved `showRecoveryCard` field is kept, unused, so no migration). Exercise notes show on the Exercise sheet's history. The on-plan "add sets" insight is gone and insight text is sentence case with no homework. Suite 85 checks the coach still reads joint and recovery data, that no component reads a coach-only topic, and that "room for more sets" appears off a plan only; suite 86 has offline joint-load and science scenarios. Before: the page set homework ("Aim for an earlier bedtime", "Log morning weigh-ins"), used Title Case, and told on-plan athletes to add 1–2 sets.

**Decisions (2026-12-02):** recovery appears only when it changes today's workout, as one advisory line with the 1-tap lighter weight (no score, no bars, no "no data" card). Joint load, full-stretch share and the science library are coach-only. Room for more sets shows on the week's sets only off a plan. Exercise notes move to the Exercise sheet's history. Body composition stays on the Composition card.

- [x] Codify the exposure policy and its coach-context check.
- [x] Remove the `insights` Progress destination, `KnowledgeGraphCard`, the Body button and the `openInsightsRequest` wiring; "All exercise notes" opens the Exercise sheet's history instead.
- [x] Workout: fold `RecoveryScoreCard` and the recovery advisory into one advisory line that shows only when recovery changes today's session.
- [x] Week: room-for-more-sets line off a plan only; delete the on-plan "add 1–2 extra sets" insight.
- [x] Rewrite the remaining insight text to state answers in sentence case with no homework (sleep, weigh-ins, composition).
- [x] Suite checks: no Progress detail or card renders a coach-only topic; the coach answers a joint-load and a science question offline (suite 86).
- [x] `npm run design-system:sync` and `qa:screens` for Workout, Program, Exercise and Progress.

**Done when:** the checks pass, Progress has no Training insights page, and the sweep shows each insight only on its object.

### H1-12 Every colour has one meaning

**Outcome:** an athlete can read a screen at a glance because each hue does one job. White acts and selects; raised slate is the secondary action; mint is progress only; amber is the wrong way or take care; red is stop or error and never colours training data; blue is a device reading with no verdict; copper is the coach's signature; the slate ramp carries neutral data. The rules are `COLOUR_ROLES` in `src/styles/semanticTokens.ts`, shown on the design-system page.

**Evidence now (2026-12-04 review):** mint marked progress, selection (onboarding goal cards, radios, step dots, five toggles), decoration (typing dots, flask icon, demo toast, swap bullets) and a chart series (Barbell). Weight gain on a muscle plan drew a mint line beside a grey badge; a "steady" estimated max drew a rising mint line; scrubbing turned any line mint. Habit rings and week segments showed completion in white while done sets were mint. Copper sat on 9 non-coach cards as borders, and next to amber on the coach's confirmation card. Checked with the data-vis validator on the card surface: mint against red was ΔE 3.9 for deuteranopes (target 8); copper against red 7.1 and against amber 10.4 with full colour vision (floor 15); blue was below the chroma floor and close to slate-300.

**Decisions (2026-12-04):** red stays `#FF8A94`: a red that separates from mint for deuteranopes (ΔE 8) can't also pass 4.5:1 on raised surfaces, so the separation is structural instead (red never colours training data, so it never sits beside mint). Blue moves to `#5CB8FF` (chroma passes, 6.2:1 on cards) and `status-info` / `data-telemetry` become one blue; a new `--color-state-selected` (white) carries selection; unfavourable change stays amber with an arrow.

- [x] Tokens: blue value, one blue, `--color-state-selected`, retire `--wk-telemetry` and `SEMANTIC_TONE_COLOR`.
- [x] Selection and decoration off mint: onboarding cards, radios, step dots, toggles, form clip tabs, typing dots, flask icon, demo toast, header dot, swap bullets.
- [x] Charts: the badge's polarity comes from the goal for weight and waist (`bodyHigherIsBetter`, from `BODY_GOAL_WANTS`, now owned by `progressSeries.ts`); body fat and lean mass stay neutral because a scale change only counts over 12+ weeks; badges are never red; scrubbing never recolours a line; Travel Bridge bands and breakdown series use the slate ramp.
- [x] Completion is mint everywhere (habit rings, week segments); destructive actions use one recipe; copper only on the coach's wordmark dot, tab and sparkle.
- [x] Guidance: `governance.ts` and `knowledgeGraph.ts` colour notes match the roles; suite 85 checks the roles.
- [x] Labels that already say what they are carry no status colour (2026-12-04): the W warm-up and F* badges, the optional lighter-weight pill, the plate calculator's closest-load line and the drill-in's recovery note are neutral; the current program is marked as selected, not progress. The set-type tokens (`--color-set-warmup`, `--color-set-failure-*`) are retired.
- [x] `npm run design-system:sync`, `npm run qa` and `qa:screens` for Workout, Program, Progress and the coach.

**Done when:** the checks pass, no component uses mint for selection or decoration, and the sweep shows the same fact in the same colour on every screen.

### H1-13 Every goal says what is realistic

**Outcome:** an athlete knows what their goal can realistically deliver over their plan, and is told as they go whether they are on track, ahead or behind. One owner: `goalExpectations` / `checkGoalExpectation` / `describeGoalExpectation` in `athleteGoals.ts`; the rules are `goal-weight-pace`, `goal-expectations-body` and `goal-expectations-strength` in `SCIENCE_RULES`.

**Evidence now (2026-12-04):** the app judged weight pace each week but never said what six weeks adds up to. Asked "can I lose 6 kg in 6 weeks?", nothing in the app answered from the athlete's own weight.

- [x] Ranges from the goal's weekly pace (`GOAL_RATE`) × the plan's own length (any length, so imported plans fit; 6 weeks off a plan) × the 7-day average weight; waist and body-fat points when losing fat; main-lift strength by training age (`STRENGTH_GAIN_PCT_PER_WEEK`), held when losing fat. Imported or logged history of 26+ weeks moves a "new" lifter to intermediate.
- [x] Tracking: weight since the plan began (7-day average) and the main lifts' average change against the change expected by now, from week 2; lifts aren't called behind before the heavier weeks.
- [x] Program "Is it working?" carries the range and the tracking line; the Main goal card carries the range in kg (no percentages on goal cards); the coach answers "can I lose 6 kg in 6 weeks?", "how much muscle can I build?" and "-6% body fat?" from the same function (suite 86 scenarios).
- [x] Codified through OOUX and the graph (2026-12-04): the Goal object declares `expectation` (with the athlete's words: "realistic", "can I lose", "how much muscle can I"…) and `tracking`; `buildGoalExpectationProfile` is carried by the knowledge graph as `goalExpectation`, and the Program verdict, Main goal, Body card, Strength card (also the website's `body` and `strength` embeds), coach context and coach answers all read it. The coach routes on the Goal's terms through `mentionsIn`; the science library has `sp-goal-expectations`.
- [ ] Expert review of the waist-per-kg, fat-share and strength-rate estimates (H1-07).

**Done when:** the checks pass and the reviewer has signed off the three rules.

### H1-14 A missed workout never costs the athlete

**Outcome:** missing a day or a week is handled gracefully. Nothing is dropped, nothing is made up, and the first workout back restarts comfortably. One owner: `RETURN_AFTER_GAP_DAYS` / `markFirstWorkoutBack` in `periodization.ts` (science rule `periodisation-return-after-gap`).

**Evidence now (2026-12-05):** the plan was already a queue (a missed workout waits) and the coach said there was nothing to make up. But after weeks off, the next workout still added weight as if no time had passed, and the Program week gave no sign that a workout slipping into next week was fine.

- [x] The week is judged on sets, not days: when the calendar week has fewer days left than the plan week has workouts, Program says which ones move into next week and that their sets still count toward the week (`planWeekCarryOver`).
- [x] First workout back after 14+ days: last time's weights (nothing goes up) and one working set fewer per exercise (`markFirstWorkoutBack`, load rule `first_back`); the exercise brief says "First workout back: same weight as last time, with one set fewer."
- [x] The coach's missed-workout answer says the plan waits and the sets still count, and describes the gentle restart (suite 86 `missed-workout-plan-waits-*`).
- [x] Goal rings, streaks and the weekly goal are unchanged: progress adds up across weeks and an active day counts.

**Done when:** suite 85/86 checks pass (first workout back, week carry-over line, coach answer).

### H1-15 One source for every rule, and nothing solo

**Outcome:** a change to a formula, date rule or helper is made in one place, and new work builds on what exists. Guarded by `npm run audit:duplicates` (in `npm run qa` and suite 85), registry `forbiddenPatterns` and `noUnusedLocals`.

**Evidence now (2026-12-05):** an end-to-end review found the same rules written several times. The Epley step had 8 inline copies across `continuityEngine`, `progressionRules` and `swapRecommendations`. Bodyweight on a date was looked up in 12 places with different fallbacks, and an assumed 80 kg reached personal bests and the coach's chart. There were 37 day-length literals, 3 `weekStart` copies and 4 workout-day expressions. Of the remaining helpers, `round1` had 8 copies and `plural` and the thousands-separator rule had 3 each. The export also turned up 29 unused exports, about 100 unused imports and values (three of them charts computed on every render), a knowledge graph built separately by each tab, and a habit anchor saved at onboarding that nothing read.

- [x] One estimated max: `epleyOneRepMax` / `epleyRepCredit` / `epleyRepsAtLoad` / `epleyRepsToReach` in `e1rm.ts`.
- [x] One bodyweight rule: `bodyweightOnDate` (weigh-ins are the only truth) and `SEED_BODYWEIGHT_KG` for starting loads only (`ema.ts`).
- [x] One date rule: `DAY_MS`, `weekStart`, `workoutDay`, `formatWorkoutDate` in `utils/date.ts`; days since the last workout count whole local days everywhere.
- [x] Dead code removed and `noUnusedLocals` on; the habit anchor now shapes the coach's missed-workout answer.
- [x] One knowledge graph and one weekly-sets count per data change, built in `App.tsx`.
- [x] Guards: `audit:duplicates`, registry owners `canon-dates`, `canon-bodyweight` and `canon-format-helpers`, and an AGENTS.md rule.
- [x] Coach router: the everyday questions (32 intents) live in one declared table, `COACH_INTENTS` in `src/services/coachIntents.ts`; suite 85 routes a labelled corpus through it and fails on an undeclared overlap (the "two workouts" bug). The action router in `aiAssistantService.ts` reads the same table for plan reset, rest day and progress (its own copies of those rules are gone); its tool-argument parsing (which exercise, how many sets) stays beside each tool, covered by suite 86.
- [x] Second scan, every source file: 12 regex rules were written out more than once (summary claim checks in four AI surfaces, lift nicknames in goals and Progress cards, swap phrases, a weight with its unit). Each now lives once (`SUMMARY_CLAIM_RULES`, `EVERYDAY_LIFT_NAMES`, `WEIGHT_WITH_UNIT`) and `npm run audit:duplicates` fails on any long pattern written twice.

**Done when:** `npm run qa` passes with the audit in it, and a second scan finds nothing new.

### H1-16 One graph, one write path, one router

**Outcome:** the structure pulls new work towards the owner, so duplication can't come back the way it did. The causes are in `docs/ARCHITECTURE_INVESTIGATION.md`.

- [x] One graph: screens, the coach, its context, interventions and the finish summary read the graph `App.tsx` builds (`knowledgeGraphFor` only as a fallback). The design-system catalogue and science library left the graph. Found and fixed: the coach's context had goals without bodyweight or expectation; lb athletes saw cm in the exercise sheet and coach chart; the graph rounded bodyweight to plates; the coach's body answer ignored a scale's lean mass and older arm readings; two watch syncs on one day gave three different step counts (Workout tab, Progress, coach); the coach's recovery answer read the last saved row, not the recovery card's reading; the model counted a 10-minute walk as an active day while the streak did not.
- [x] One write path: logging a set, swap, add, remove and move each run one shared function (`ACTIONS` `performedBy`), called by the Workout tab and the coach tool. Found and fixed: a coach-logged set skipped recalibration and carry-forward; a coach-added exercise used its own builder; a coach reorder didn't renumber.
- [x] One router: `coachRouteStage` runs safety → request → declared question → model; 16 inline question patterns became `COACH_INTENTS` with corpus phrases and declared overlaps.
- [x] Screen copy passes the coach's copy checks in `npm run qa`; the plan's verdict (`planGoalStory`), the steps sentences (`stepsSummary`) and the WHOOP sentence (`whoopSummary`) are graph attributes, built once (`wearableReadings.ts` for steps and WHOOP) and read by Progress, the coach's answers and openings and the model's facts.
- [x] Call-site checks: `audit:duplicates` allows the graph builders and the workout-change steps only in their listed files; three source-text checks retired; `governance.ts` holds only binding rules (background in `governanceBackground.ts`).
- [x] One way to change saved data: all 112 writes in `App.tsx` go through `commit(by, …)`, which names an `ACTIONS` tool, a `SCREEN_ACTIONS` tap or a `SYSTEM_EVENTS` event; the Workout tab and the coach pass theirs. `audit:duplicates` check 8 fails on a setter called anywhere else; suite 85 checks every declared change is distinct and used.

**Done when:** `npm run qa` passes and a new copy of a graph fact, a workout change or a question pattern fails it.

### H1-17 Onboarding in three screens

**Outcome:** a new athlete reaches workout 1 in three screens (two in a browser), each led by what Treise does for them, and gives only what the plan needs. One owner: `OnboardingModal.tsx` (spec `ds-onboarding-flow`).

**Evidence now (2026-12-09 review):** six screens, the four answers the plan needs split between the first and the last, titles that did not name the screen ("Identity", "Your superpower is restarting"), a Health screen that showed Android export imports in a browser, a stats form before it changed anything (week 1 is calibration), and Home with nothing ticked planned with dumbbells and a bench.

- [x] Screen 1: what Treise does, one cited finding (Helms et al., 2018), the goal; Import my plan or log skips screen 2, and the import's own dates set experience (`experienceFromHistory`).
- [x] Screen 2: where you usually train (Gym, Home or both); home gear only when Home is picked; how long you have lifted. Bodyweight is a one-tap switch, not a place.
- [x] Screen 3, native apps only: Apple Health or Health Connect, one cited finding (Knowles et al., 2018; Plews et al., 2013); weight, height, sex and age come from it. Not now finishes.
- [x] Home with nothing ticked gives bodyweight sessions (`createOverlayForTrainingLocation`).
- [x] Moved out: habit anchor (training days came back as a screen 2 question under H1-19), own goal (Progress), reps-in-the-tank switch (follows experience), health file import (Settings), the summary, the sample-data demo (onboarding itself shows what Treise does). Settings no longer loads sample data either.
- [x] Home gear adds Barbell and rack, Kettlebells and Cable machine; one label per tag in `CONTROLLED_VOCABULARY.homeEquipment`.
- [x] Importing a program reads ordinary tables (a heading row with Exercise, Sets and Reps in any order; days, weeks, phases and weights if given), not only the "WORKOUT 1:" layout. The importer says what it found before saving, lists rows it left out, names custom exercises, and offers a workout log as a log (`parseProgramSpreadsheet`, suite 89).
- [ ] Finalise the content: the headline, body and evidence line on each screen, read on a phone with the user.
- [ ] Finalise the illustrations: three Forged Bronze images (`public/illustrations/onboarding/onboarding-lift`, `-setup`, `-recovery`; @2x/@3x WebP and PNG), each screen led by its image centred, then the content, then one primary or a primary and secondary action. Screen 1 still fits a 375×812 phone without scrolling.

**Done when:** suite 85 checks pass (home gear, experience from history), the `fresh-onboarding` scenario renders screen 1, `qa:screens` UC1 shows the three screens, and the user signs off the final content and illustrations.

### H1-19 Training days anchor the week

**Outcome:** people plan their lives around fixed days, so Treise does too. The athlete picks the days they can train; workouts go on those days in plan order; a missed day never drops a workout (it waits for the next training day); recovery checks the days rather than choosing them. One owner: `src/services/sessionSchedule.ts` (`canon-training-schedule`).

**Evidence now (2026-12-12):** onboarding never asked which days the athlete could train (`habitAnchor` was set to undefined for new athletes, and no screen or coach tool could set it), so the Workout strip placed workouts wherever recovery allowed and Program's week forecast counted every day as free.

**PR 1 (anchor days):**
- [x] Onboarding screen 2 asks "Which days can you train?" (7 days, or It varies). 4 or more days starts the 4-workout plan (`planTypeForTrainingDays`); three days in a row get a one-line recovery note (`backToBackTrainingDays`).
- [x] Goal settings: "Training days" replaces "Sessions a week" while days are set; their number is the weekly sessions goal (`sessionsPerWeekTarget`), so it is never kept in two places.
- [x] The Workout strip puts the queue on the training days (`buildWeekStrip`); a training day that passed without a workout is a dashed ring, as quiet as a rest day, and the same workout stays next.
- [x] Program > This week: each workout left reads "Today", "Tomorrow", "Fri, Dec 18" or "Next week" (`datesForWorkoutsLeft`, `plannedDayLabel`); the forecast says "2 workouts left, 1 day to train this week" (never "behind").
- [x] Athletes who joined earlier get a one-time "Pick your training days" suggestion in This week; Pick days opens Goal settings, the X means It varies. Stored as `habitAnchor.preferredDays` (`[]` = It varies), so the saved profile shape is unchanged.
- [x] The coach sets days from chat ("I can only train Monday, Wednesday and Friday", "my schedule varies") through `update_athlete_profile` with the receipt and one-tap undo; a day said without a length ("can't train Monday") asks before it changes them (suite 86 `training-days-set-then-vary`).

- [x] Program's next workout says which training day was missed this week ("Missed Wednesday", `missedDaysLabel`), unless a workout on another day made it up; the website's week card shows the same.

**PR 2 (missed-day planning):**
- [x] One proposal when the week's workouts left don't fit the training days left. On Program > This week, under a "Workouts left" heading, line 2 says which workout goes on which day ("Upper body B today and Lower body B on Friday") and one suggestion offers the best fix: add a day, or fold two workouts into one through the coach. On the Workout tab, a non-training day offers "Train today, this week only". Dismissing hides it for the week; next week starts fresh (`forecastPlanWeek`, one answer for both tabs).
- [x] "Add a day" for this week only: `UserProfile.weekDayChanges` (`added`, `removed`, `dismissed`, keyed by the week's Monday and ignored once the week has passed). Storage v13 migration plus a backup round-trip test (`cleanWeekDayChanges`). "This week only: Sat added. Undo" sits under the forecast.
- [x] "Can't make a day this week?" on This week: tap the days still ahead; the queue moves to the next training days and the forecast offers a fix that never uses those days.
- [x] Coach: "I can't make Monday this week" or "I can train Saturday this week" makes the same week change through `update_athlete_profile` (`week_cant_make`, `week_add`), with the week's day plan, the receipt and one-tap undo; the usual days stay, and a day already passed or a question changes nothing (suite 86 `training-days-one-week-change`).

**PR 3 (queue):**
- [x] The next workout is the earliest one not yet done in the current run, from the plan week of the last one done, so doing a later workout first never drops an earlier one (`getNextProgramWorkoutNumber`). A gap left in an earlier week stays behind, and a mid-plan start never goes back.
- [x] Do legs first: on Program > This week, any lifting workout left this week can be started before the next one, which stays next (`doFirstWorkoutNumbers`; not the plan's last workout, which ends the run, and not while a workout is under way). The day plan, the dated rows and the Workout strip follow the chosen order (`workoutsLeftInOrder`, `planNextWorkoutNumber`).

**PR 4 (the coach's day words come from the object model):**
- [x] Day words live in `OBJECT_MODEL`: the days of a `Week` ("Mondays", "weds", "this weekend", "weekdays"), `Athlete.weekDayChanges` ("just this week", "this Friday", "one-off") and `Athlete.trainingDays` ("every week", "from now on", "any more", "can only"), with `AVAILABILITY_TERMS` ("busy", "away", "can't make", "free", "can squeeze in") and `RELATIVE_DAY_TERMS` ("tomorrow"). `mentionsIn` returns the days, availability, relative day and how long; `weekdaysNamedIn` reads it, so no service keeps a weekday list.
- [x] Three declared coach intents in `COACH_INTENTS` (checked by the suite 85 corpus): `week_days_change`, `training_days_change` ("I can't train Mondays any more" takes Monday off the usual days; "I can also train Fridays from now on" adds one) and `training_days_scope`. "I can't train tomorrow" moves tomorrow this week instead of logging a rest day today.
- [x] A day named without a length gets one question that says what each answer does ("Just this week keeps your usual days, Mon, Wed and Fri; every week makes them Wed and Fri"), with the two choices as next steps; a typed "just this week" or "every week" makes that change (`resolveDayScopeFollowUp`). A day already gone this week is next week's, so only every week is offered, and "yes" accepts it. A day that isn't a training day, or already is one, says so and changes nothing (suite 86 `training-days-synonyms-and-scope`, `training-days-gone-day-scope`, `training-days-tomorrow`).

**PR 5 (every day on the week strip opens):**
- [x] Every day on the Workout strip is tappable. A rest day ahead says it is a scheduled rest day and why (not a training day, or can't make it this week), then names the workout it could take: the queue's next after the planned days before it (`StripDay.eligibleSession` from `buildWeekStrip`), with its exercises. Recovery checks: when its muscles are still recovering that day, it says until when (`eligibleReadyOn`). A passed training day reads "No workout"; a passed rest day "No workout logged" (suite 34 strip checks).

**PR 6 (the Program page reads goal → phases → this week → changes):**
- [x] The main goal card says why the plan suits the goal, from the plan itself (`planDesignLine`: workouts a week, how often most muscles are trained, the main lifts' reps), then the verdict; its arrow opens the main goal on Progress. The phases end at the plan's last phase (no "After week 6").
- [x] This week leads with on track or short on days, the recommended change as a nested card, then sets per muscle (two lines, with an arrow to the muscle-by-muscle page, `WeeklyVolumeDetail`, instead of an accordion), then the workouts under a Workouts eyebrow. Active days are left off: they add no sets per muscle.
- [x] Sets per muscle moved under the workouts (2026-12-12): on track, the recommendation, the workouts, then sets per muscle.
- [x] This week shows the workouts straight away: no two-line briefing. Sets per muscle says in line 1 which muscles get too few (by name, not "7 of 12"), and only when the week is short on days, line 2 says what the workouts that don't fit would cost by muscle (`weeklyMuscleSummary` with `without`, from `PlanWeekForecast.notFitting`).
- [x] A missed-day change ("Train lower body B on Sunday", naming the workout that lands on the added day) leads the Suggested changes, and shows on that rest day on the Workout tab in place of the rest day view. Picking training days leads there too.
- [x] Android app reminder for a missed-day change (on the phone, no server): the page keeps one reminder up to date (`buildWeekReminder` / `syncWeekReminder` in `src/services/nativeReminders.ts`), for 9 AM the day after the next training day, saying that day's suggestion; `ReminderBridge.kt` schedules and shows it (bridge version 6, app 1.2.6). Settings has "Training week reminders" (Allow asks Android). The privacy page says so. Ships to phones with the next Play release (`./gradlew bundleRelease`).
- [x] Main goal card, Build Muscle (user's guideline): line 1 "Muscle growth comes from weekly hard sets per muscle group, spread across N workouts so you recover well." (`planDesignLine`); line 2 the body weight pace with one food step, or the ask to log weight (`goalPaceLine`, from `weightPace`). Other goals keep their lines.
- [x] This week: no Workouts eyebrow; Up next keeps its chevron beside the pill; upcoming rows show their day when training days are set. "Sets per muscle" is now "Weekly hard sets" (the Main goal card's words), count first: "On track for 9 of 12 muscles this week." then up to 3 light muscles by name, or with 4+ "Tap to see where to add hard sets." (never "and N more"); the week done reads "12 of 12 muscles hit their weekly hard-set target."
- [x] Exercise card (user's spec): line 1 "Estimated max: 81.8 kg (up 11.5 kg over 10 sessions).", steady within 3% (`ESTIMATED_MAX_STEADY_PCT`, also the trend line's colour); line 2 today's set-table numbers ("Keep 26 kg and aim for 9 reps with 2 in the tank (8–12 reps).", "Step up to…", "…plus 1 more hard set than last time."), kept as written under a model note; first time "No baseline yet: today's sets give your starting point."; unlogged Done buttons are an empty outline.
- [x] Weekly hard sets line 2 names the gaps ("5 muscles are below target, led by calves and rear shoulders."), never "Tap". Suggested changes close those gaps: biggest gap first (after safety), up to 3, each adds enough sets to reach the card's floor (at most 2 more per workout) or says how far it gets; Accept updates the count at once; the planning study replaces the lunge figure. Phases: "Stack hard sets" / "Turn muscle into strength" / "See your new strength" with the user's lines; other phases dimmed. Body card: the user's pace and waist table for Build Muscle and Get Lean (`bodyGoalLines`).
- [x] End-to-end content audit (Treise Content Strategist Pro): 3 tabs × 13 scenarios, onboarding, exercise detail, settings, goal settings, program picker, coach and every website embed. One name per phase on every tab and in the coach; "workout" for the Workout object (onboarding, program picker, goal settings); exercise names lowercase inside sentences (`sentenceCaseNamesInProse`); the coach opens with the workout's shown name; "reps in the tank" in spoken set-table labels (the 39 px RIR heading is a recorded exception); "keeping muscle" matches onboarding.
- [x] Week in review and training reminders (`canon-week-in-review`): from Sunday 6 PM to Monday noon a compact card on Program (headline, hard sets, personal bests or new levels; See your week, Dismiss) opens the Week in review screen, laid out like the workout finish screen: workouts and hard sets with the change on last week, muscles on target and the phase, personal bests, new strength levels and estimated max rises (or the strength kept in a short week), hard sets by week, weight pace, and next week with Done and Adjust next week. One object (`buildWeeklySummary`) feeds the card, the screen and the coach; the Sunday reminder opens the screen (`?review=current`). A weekly email digest is not built: it needs a server that stores accounts and summaries, an email provider and a privacy change. The Android app adds three phone-side reminders (week in review Sunday 6:30 PM after a week with a workout, a new strength level the next morning at most once in 14 days, a Saturday top-up for side or rear shoulders or calves with no hard sets), at most 1 a day and 2 a week, never about a missed day or a streak; privacy pages and Settings say so. Web push later (needs a server and a privacy change).
- [x] Set Done button: still to do, the secondary button (`wk-btn-secondary`) with its tick showing, so it reads as a button to press rather than one more empty input beside the weight, reps and reps-in-the-tank boxes; logged, the same shape filled Mint.
- [x] Recovery checks the training days (`recoveryClashOn`): a planned day whose most-trained muscles won't have recovered by the end of that day, counting the workouts planned before it, says so on its day sheet ("Your chest won't have recovered by Tuesday: it needs until Wed 6 AM.") and names the next plan workout this week that has ("That day, do legs and abs first; chest and back stays next."); on the day the recovery card offers it with one tap. A muscle that recovers later the same day isn't flagged. The coach reads the same check, and the Week in review lines now reach its prompt too.
- [x] One answer for a short week: the week forecast is the only place that decides it. The Workout tab, Program, the phone reminder and the coach all show its one option (a free day, even when it fits only one more workout, and the rest move into next week), never a card of their own. Options are only changes the app makes with one tap: the "Fold … into …" card and its Ask the coach button, which asked the coach for a change it can't make, are gone, and the coach answers "fold/combine two workouts" with the same option.
- [x] History says what moves the lift: when the latest session set a new best, line 2 is what the athlete's own history shows moved it most (learnedLiftPattern) and how they train it lately. The website's week card is now Program's This week (rows, Weekly hard sets, the suggestion and its Accept), from Program's own helpers (planWeekPlannedDays, planWeekWithout, planWorkoutMainLifts); the sample athlete benched twice a week every other quarter, so the History card has a real pattern to show.
- [x] The last phase has no line under it. The Workout tab's "Train lower body B today" suggestion names the workout, shows the bronze brain study and says in plain words what training today does for the week's sets.
- [x] Until the athlete accepts that suggestion, today stays a rest day and its workout is hidden; dismissing it keeps the rest day. The Workout rest day is only the title, the week strip and that suggestion: no steps card and no active day card (the "Daily steps card" option is gone from Workout options).
- [x] A rest day with nothing to accept shows the bronze chaise with two centred lines: why rest matters, then the muscles still recovering and when the last is ready (`restDayLines`, from `computeMuscleRecovery`).
- [x] One rest day view everywhere: any rest day opened on the strip (past, missed or ahead) and a logged rest day show the same chaise and two lines for that date (`StripDay.restLines`, counting the workouts planned before it); the only other rest day screen is the "Train … today" suggestion. A logged rest day is undone from the ⋯ menu ("Train today instead"). The workout-on-a-rest-day card is gone.
- [x] Signing up opens on a workout whatever day it is (2026-12-17). Choosing Mon, Wed and Fri on a Thursday opened on "Rest day" with nothing to train. Now today joins that week only (`firstWorkoutWeekChanges`, the same change as accepting "Train … today"), so the days chosen stay as chosen and Workout, Program, Nutrition and the coach agree. Not today: Log rest day keeps the same workout for the next training day, or Undo on Program. Suite 91 signs up on all 7 weekdays.
- [x] Program's workout rows say the day, the length and the hard sets in place of the exercise names (2026-12-17, the user's request): "Mon · 46 min · 16 hard sets" to come, "14/16 hard sets" once done (`planWorkoutFacts`, `workoutRowDayLabel`). The day needs training days; the length is the planned one to come and the logged one when done. Later weeks take the training days in order.
- [x] Every workout is built to take 45–60 minutes (2026-12-17, the user's request): planned length from one model (`src/engine/sessionLength.ts`, science rule `plans-length`); the 3-day plan pairs small lifts as supersets and the heavy week rests 3 minutes on main lifts, with no sets cut. Weeks 1 and 6 stay shorter on purpose (the user's choice). "I only have 30 minutes" trims today to fit, main lifts first, and says the new length; imported plans and the 24-workout plan stay as written. Suite 87.
- [x] No briefing card or Start workout button on the Workout tab: the exercise list leads and logging the first set starts the workout. A first week still shows how to find starting weights; low recovery and its "Go lighter today" show in the recovery advisory.

**Done when:** suite 85/86 checks pass, `fresh-onboarding` shows the day question, and `mid-plan-normal` shows dated rows on both tabs.
- [x] Main goal card for every goal (2026-12-18, UC6): line 1 the goal's principle (Get Lean: "Fat loss comes from a daily calorie deficit combined with heavy, hard sets, spread across 4 workouts so you retain muscle."; Stay Lean and Build Muscle in the same shape), line 2 the weight pace with one food step. "Why this program" and "Partly on track" are gone from the card. The Program menu has Change goal (Progress's goal settings) instead of Add custom exercise, which moved to Workout's Add exercise when the search finds nothing.

### H1-04 All copy follows the guidelines

**Outcome:** every word on screen follows the plain-language and voice rules, not only the text built in the engine and services.

**Evidence now:** the jargon gate runs over 1,538 deterministic texts (F12), but not over strings written in components. The `home-gym` Program sweep shows a suggestion titled "Bring up deadlift & hinge in 6 week starter plan", repeating the plan name, which F15 said had been removed.

- [x] Fix the plan-name repeat in suggestion titles. *"Bring up your deadlift & hinge" (`coachInterventions.ts`); the Program page already names the plan.*
- [x] One content design standard for every tool (2026-12-09, `claude/content-design-skill`): the `content-design` skill (`.claude/skills/content-design/`) points to the voice, vocabulary and strategy owners in code, and its `check-copy.mjs` runs any string through the app's own voice gates. Gaps it found, still open: the vague-word check misses "holds the weight steady", and "8RM" is not in the plain-terms glossary (both appear in old samples in `VOICE_TONE_MATRIX` / `TREISE_MESSAGE_ARCHITECTURE`).
- [x] Program menu and phase list (2026-12-09, `claude/h1-04-program-menu`): the ••• menu sits in the header row like the Workout page, so it opens above the cards (a transformed wrapper had put it under them), at a width that fits every label, and its button names all four actions. Phases drop "Now" and "Starts in n weeks": the weeks and the filled dot already say where each phase sits.
- [x] Trend lines show a drop (2026-12-09, `claude/h1-04-trend-down-colour`): a trend line now has three verdicts (`polarity` on `TrendChart`): mint when it agrees with the goal, amber (`--color-status-warning`, "The wrong way") when a lift's estimated max or best set falls, neutral when flat. The Neutral data role no longer lists "lines off goal".
- [ ] Run component text through `runReadAloudQaGate` and the glossary check in a suite.
- [ ] Voice pass over every screen in the full sweep: sentence case, each fact once, answers first, no filler. *Summaries pass done (2026-12-04, `claude/h1-04-summaries`), read on 7 Local Test Lab scenarios × 3 tabs:*
  - *Coach trim: "Adjusted Push Day from 13 to 8 working sets" became why, for the goal: the main (compound) lifts keep most of their work because they train the most muscle per set, the smaller lifts are cut back, "so the time you have still goes to build muscle" (`setIntentPhrase`). Short on time now trims by movement (compound lifts lose one set and keep at least two, isolation lifts drop to one) instead of by list position; the offer and "yes" use it. The receipt card reads "Workout shortened: Full session → Shorter session, most work stays on …", no counts. Suite 86 `follow-up-accept-trim-offer`.*
  - *Strength: "since you started" names the day ("since you first logged them on Nov 8"), here and in the coach's level answer.*
  - *Goal names stay titles: "the change Build Muscle is after" and "works against Lose Fat" read "the change you want when building muscle" and "works against losing fat" (`GOAL_AIM` in `goalNames.ts`, now shared with the Program verdict).*
  - *Exercise History: "105 sessions, about once a week. That is the highest it has been." became what the athlete's own history shows moved the lift most (`learnedLiftPattern`: training frequency or best-set reps in the 4-week blocks where the estimated max rose fastest, stated only with 2+ blocks each side), then how it is trained lately; otherwise its pace per 4 weeks and the best so far.*
- [x] Exercise History leads with the strongest finding, then the next session (2026-12-11, `claude/h1-11-exercise-history-insights`): "3 sessions, about every 5 days. / This is your best yet." gave a count and a vague best. `exerciseWindowSummary` now ranks, in order: ready to add weight (every working set reached the top of the range, so the progression engine moves the weight up: "80 kg for 12 on all 3 sets last time: the top of your 8–12 range. / Ready to add weight: 82.5 kg for 8 next session."); the learned pattern; reps rising at one weight ("At 80 kg you've gone from 8 to 10 reps in 3 sessions. / Next session: 80 kg for 11. 12 reps on every set adds weight."); a new best, or the most reps yet at a weight; then no new best in 4+ sessions, with when it peaked (`exerciseProgressInsight`, `STALLED_AFTER_SESSIONS`). A short history with none says where the lift stands, then the next session. "Ready to add weight" follows `prescribeDoubleProgression` from the last session (`ExerciseNextStep` on the chart); the next session's numbers are the workout's own planned targets (`plannedSession`, passed when the drill-in is opened from the Workout tab), so the summary and the workout card never disagree, and are left out when nothing is planned or the window is not the latest. Each line fits two lines at 360px (`EXERCISE_BRIEF_LINE_MAX_CHARS`); a behaviour test covers all four.
- [x] Exercise History insights 5–8 (2026-12-11): a long gap leads (`LONG_GAP_DAYS`, before any step up: "Last trained 4 weeks ago, on Oct 8. / Last time: 80 kg for 9."), one side behind after ready-to-add-weight and the learned pattern (`SIDE_GAP_REPS`: "Your left side did 3 fewer reps a set than your right last time. / Each set counts the weaker side, so it sets your progress."), the next strength standard level when this lift sets it (ahead of a stall when within `STANDARD_CLOSE_FRACTION`, otherwise last), and reps falling across the sets at one weight (`REP_DROP_OFF`). `exerciseProgressInsight`; `ExerciseNextStep.asOf` pins today for tests.
- [x] Strength standard cards (2026-12-11): the level is the eyebrow, the lift it comes from the header, then the two lines (the estimated max, then what reaches the next level and how much more); the lift row underneath is gone, and the card opens (Lifts, with a count) to every lift that counts toward the level (`liftsFor`, replacing `liftFor`).
- [x] Standards benchmark the named lift (2026-12-11): each level comes only from its standard lift (`STANDARD_LIFT_IDS` via `calculateBestPillarDetails({ standardLiftOnly })`: barbell back squat, conventional deadlift, barbell bench press, barbell overhead press, chin-up, assisted chin-ups included), which heads the card (`STANDARD_LIFT_NAME`); other lifts in the movement are listed when it opens but never set the level. Rows, with no standard, show the figure holding a bar. The exercise view's Today figures sit on one line under a "Today · 3 sets of 6–10 reps" eyebrow (`StatRow fitContent`).
- [x] Standards named for the movement (2026-12-11): the card's header is the movement (`STANDARD_CARD_NAME`: Squat, Deadlift, Bench press, Overhead press, Chin-up, Row); line 1 names the lift the estimated max comes from. Until the standard lift is logged, the next best lift in the movement stands in (`MovementLevel.proxy`: a dumbbell press for the overhead press). The list is "Related exercises".
- [x] This week card and sets per muscle (2026-12-11): the title is "Week 3" with no rule line; every workout row looks the same, its status a pill on the right in place of the chevron (Up next filled, Done quiet with a tick); a hairline closes the list. Sets per muscle leads with two lines (`weeklyMuscleSummary`: the usual range for the goal, then the muscle with most to go) and opens to flat object rows (logged of planned, usual range, direct and half-credit sets); the "of 93" total, nested raised cards, per-row bars and second expand are gone.
- [x] Sets per muscle say what the sets are for (2026-12-12): each muscle is judged against the sets that start growth (minimum effective volume; maintenance volume while losing fat), not the top range, so a plan week reads "Your plan gives 8 of 12 muscles enough sets to grow this week. / Too few for back, calves, …". Each row has one number (the week's sets) and a scale under it (too few · enough to grow · most growth) with a tick at the plan's sets; `muscleVolumeScale` / `muscleVolumeZone` in `hypertrophyVolume.ts` own the zones and retire the unused `evaluateVolumeStatus`.
- [x] Exercise view (2026-12-11): one card of sections divided by hairlines, as History is, with no nested raised cards; a Strength standard section (the movement's level, its bar, and either this lift's estimated max or the lift that sets the level, then what reaches the next level); no suggestions (they live on Program and Balance), so the intervention props are gone from every caller.
- [x] This week is a forecast (2026-12-11, `planWeekForecast`, retiring `planWeekCarryOver`): main-lift working sets done and to come in the workouts left, against the days left to train (the athlete's preferred days when set, else the calendar). "On track: 2 workouts left, 5 days to train. / Main lifts: 6 of 12 sets done this week." When the workouts left don't fit: "Behind: …", then the ways to keep the main lifts as Suggestions: add a day (a spare day this week), fold the next two workouts into one with main lifts only (Ask the coach, who changes the workout once it starts), or let the last move into next week (the plan waits; its sets still count).
  - *Main goal: "Weight rising at a steady pace matches Build Muscle (1 of 2 measured); lifts getting stronger is not showing yet" contradicted the Strength card (all 5 main lifts up). Each sign now says what it counted in a sentence ("Only 10 of the 21 lifts you have repeated are stronger than when you first logged them").*
  - *Weekly habit: "(0 of 5 weeks hit)" became "You need 3 more sessions by Sunday to reach 4 this week."*
  - *Program screen (2026-12-04, `claude/h1-04-program-copy`):*
    - *The Strength row agreed with nothing: "bench press is up 3.3 kg" above "Strength: Due week 5". The Program's strength sign now reads the plan's main lifts, as line 1 does (`buildPlanGoalStory`), and rows line 1 already states are not repeated (`inSummary`); the rest show what they measured ("15 of 15 lifts up") instead of "Showing".*
    - *A second run no longer opens with "Your first workout sets the starting point"; day 1 says "Your first week finds your starting weights" once.*
    - *Block science names (Accumulation, Intensification, Realisation) are off screen; the plain job titles carry them.*
    - *One effort phrase ("reps in the tank", never "1 rep short" or "short of failure"), one separator, "6-week", and "47 of 95 this week".*
    - *Suggestions speak as the coach: "Give your calves more work", "Bring your left side up", plain exercise names, the reason shown (it was hidden on Program), and "Changes 3 workouts" in place of "3 sessions".*
  - *Program page and vague words (2026-12-05, `claude/h1-04-program-page-clarity`):*
    - *Vague state words are banned at the guidance level: `CONTROLLED_VOCABULARY.vagueTerms` / `vagueTermIn` ("holding steady", "lifts held", "next run", "Run 2", "roadmap") fail `runReadAloudQaGate` and the model prompt names them. Every athlete-facing use now says the concrete thing ("unchanged since May", "the same or stronger", "After week 6 the plan starts again at week 1, from the weights you finish on").*
    - *Program sections read eyebrow = type, title = name: Main goal / Build Muscle (verdict leads the two lines, no pill), This week / Week 3 of 6, Phases / Phase 1 of 3. The week is its own card; the Start button is gone.*
    - *Phases say what the athlete gets and why (`BLOCK_PHASE_GOAL_VALUE`): "Build muscle: sets and effort go up each week, because more hard sets is what makes muscle grow."*
  - *Program page order (2026-12-09, `claude/program-phase-first`): Main goal, then Phases, then This week, the object hierarchy top-down (Program → Phase → Week → Workout); the week reads inside the phase above it.*

**Done when:** the component-copy check passes and a full sweep review finds nothing.

### H1-18 Illustrations in Forged Bronze

**Outcome:** every illustration in the app is drawn in the one agreed style, Forged Bronze (solid cast bronze on cool Treise slate; style DNA and anchor sheet in `src/designSystem/illustrationStyleOptions.ts`), and each one shows the moment it sits on rather than decorating it. Antigravity generates the images; Claude wires them in.

**Evidence now (2026-12-09):** the only illustration is the legacy cartoon star medal (`public/illustrations/workout-medal.png`, critiqued in `LEGACY_MEDAL_ASSET`). Goal rings with nothing to show yet are a dash or a zero count on a grey ring. Onboarding screens 1 and 3 use animated line drawings and screen 2 has none. The Progress Body and Strength cards show text-only empty states. The Forged Bronze direction (`illustrationStyleOptions.ts`, `IllustrationStylesBoard.tsx`, `src/designSystem/assets/illustrations/`) is uncommitted in the main checkout.

- [ ] Commit the Forged Bronze direction to the design system (the new board component needs your approval for `APPROVED_COMPONENT_FILES`).
- [ ] Onboarding: three images, each leading its screen centred (`onboarding-lift`, `onboarding-setup`, `onboarding-recovery` in `public/illustrations/onboarding/`). Tracked with the content in H1-17.
- [x] Workout complete medal: a Forged Bronze image replaces the cartoon star on `WorkoutFinishScreen.tsx` (2026-12-11: a bronze medal on a basalt plinth, `public/illustrations/workout-complete.jpg`, its slate backdrop faded into the page; the legacy `workout-medal.png` is removed. Still owed for Done: a transparent WebP at @2x and @3x).
- [ ] Suggestion studies: one per kind of change, shown faded on the card's right (`SUGGESTION_ILLUSTRATION`), female and male. Every suggestion shows the default split-squat statue for now (2026-12-11); a swap onto dumbbells or a barbell shows a standing figure holding that equipment, female and male (done); all suggestions show at once, swiped, with no "show one suggestion" control; Each standard movement card shows that lift's statue (squat, deadlift, bench, press, chin-up; female or male by the athlete's sex, `public/illustrations/standards/`) faded into its right with `fadedStudyStyle`, the same treatment as suggestions (suggestions about a strength standard, such as a gap between lifts or push and pull balance, show the same statue for their movement), with the lift's name as an eyebrow over its level (rows have no standard and no statue); Strength → Standards is the profile shape and summary, then each movement in its own card: level, the estimated max that reaches the next level, and the one lift the level comes from (every exercise stays on Exercises); still owed: swap, start with (move first), add a set, add an exercise, plan timing.
- [ ] Progress empty states: one image for the Body card with nothing logged (`CompositionCard.tsx`, "No composition logs yet") and one for the Strength card before a main lift or weigh-in is logged (`StrengthOverviewCard` in `ProgressOverviewCards.tsx`). The style's empty-state rule: raw dark basalt with only faint bronze edges.
- [ ] Goal empty states: one image per goal type, shown on its goal card and goal screen until there is progress to show, in the same empty-state rule. Goal types (`athleteGoals.ts`, rings in `buildGoalRings`):
  - Workouts a week (`WEEKLY_GOAL_ID`), before the first session.
  - Next strength level (`strength-*`, or the `strength-none` placeholder), before a weigh-in and a standard lift.
  - Main goal, one each for Build Muscle, Lose Fat and Stay Lean, while nothing is measured (`signsMeasured === 0`).
  - Own lift goal (a weight or reps target on one lift, `CustomGoal`), before that lift is logged.
  - Daily steps goal, before any steps come in.

**Done when:** every image is a transparent WebP at @2x and @3x (at most 42 KB each) with a PNG fallback, has alt text that says what it shows, renders on its design-system specimen, is checked on a phone at 375×812, and is signed off by you.

### H1-05 The object model and the AI act as one

**Outcome:** every action in `ACTIONS` has one function that the screen and the coach both call; the coach is measured, not trusted.

**Evidence now:** 22 actions; logging a set, adding an exercise and reordering still have separate screen and coach code (E1). The deterministic router hasn't been slimmed (E2). No typed "undo that" (E3). Suite 86 has 82 conversations against a 100–200 target (D1). One real-model run so far, 2026-11-29 (D2).

**Done so far (2026-12-03):** the coach can remove a reading logged by mistake, or move a tape reading to the site it belonged to (`delete_entry`, action "Remove a measurement", 1-tap undo); before, "remove the hip measurement entry" did nothing. Coach answers show the app's own cards and charts for what they are about (`coachVisualsFor` in `coachAnswers.ts`, drawn by the Progress components): weight → the weight chart, composition → body fat and lean mass, a tape site → its chart, a lift → its strength standard and estimated max trend, a muscle → its muscle group card; requests show none. Suite 86 `action-remove-*`, `action-move-hip-to-waist`, `cards-*`.

The athlete's words now belong to the objects: each object, attribute and instance in `OBJECT_MODEL` carries `terms` (synonyms, some only with a measuring word, a word for change, or no lift named), and every message is read through `mentionsIn`. "Am I getting leaner?" is body fat, "have I put on weight?" the scale, "belly"/"tummy"/"stomach" the abdomen tape, "chest size" the chest tape but "chest sets" the muscle, and "why are my weights lower?" a lift, never bodyweight. The coach's cards, routing, cloud-context minimisation, log and remove commands and tool descriptions all use it; the separate word lists (`MUSCLE_WORDS`, `TAPE_CHART_WORDS`, `TAPE_SITE_WORDS`, `siteMatchers`) are retired. Suite 85 vocabulary check, suite 86 `synonym-*` (82 conversations).

The coach follows the conversation (2026-12-03, `claude/h1-05-coach-conversation-quality`):
- Each turn records its subject (`CoachTurnSubject` in thread memory), and the next steps come from it (`chipsForSubject`): after "is my plan working?" they are "Why is back squat down?", "What's this phase for?"; after a swap, "Keep it for the whole plan", "Log 97.5 kg × 8", "Why that one?". Follow-ups reuse the last question (`resolveFollowUpQuestion`: "what about bench?"), and "bench" means the lift the athlete logs, not today's variation with no history (`loggedLiftNamed`).
- Kit said in the conversation holds ("the incline bench is taken" keeps every later swap off it, `exerciseUsesKit`).
- New answers: "why is my squat going down?" from the chart's own figures and only the reasons the log supports (`answerLiftTrend`, `planLiftChanges`); "I'm tired" from recovery and last night, with the choice (`answerTired`); the briefing leads with the session; "why are my weights lower?" names what changed first.
- A swap reply says why in one line, and its card shows the new targets, Undo and "View workout" on one row. A swap onto a lift with history says its weight is the athlete's own, not an estimate.
- Voice: `coachReplyVoiceIssues` (no narrating buttons, no homework, no internal labels or jargon, no Title Case names mid-sentence, no comma-joined sentences) runs on every app-written reply in suite 86; science answers drop their "The science:/Formula:/Source:" headers (the card under the reply names the principle and source); formulas in plain words.
- Routing: technique and motivation questions reach the model when one is ready ("how should I breathe during heavy sets?", "how do I keep my lower back neutral…", "how do muscles grow?" once went to stored answers through a keyword); a bare "yes" with nothing on offer never sends tools (a real model re-trimmed a workout).
- Measured: a helpfulness rubric (`helpfulnessOf`: answers, leads with the answer, clean voice, brief, fitting next steps) grades every non-safety reply. Suite 86 fails if the app's own replies drop below 97%; `eval:coach` records it overall and for the model's replies alone. Real runs show why: open technique questions failed when the model wrote jargon ("mechanical tension", "hypertrophy") or "lowering the weight slowly" read as changing the load (96/100). Model replies now get the glossary's plain words (`plainLanguageRewrite`) before the checks, and the load check ignores the movement; the last runs scored 100/100, 99/100 and 100/100, helpfulness 99.8%, model replies 100%.

The 100 most likely coach conversations are mapped (2026-12-09, `.claude/skills/content-design/references/coach-use-cases.md`): by object, with phrasings, route, reply with and without data, action and 1–3 next steps that each lead to another case, so a conversation can run on several turns. `check-use-cases.mjs` checks them against `OBJECT_MODEL`, `ACTIONS`, `messageAllowsActions`, `classifySafetySignal`, `COACH_OFFERS` and the voice gates. They are the source for growing suite 86 toward its 100–200 target (D1). The one gap it found is fixed: "does cardio hurt muscle gains?" got the pain safety reply because of "hurt"; "hurt" said of gains, progress or recovery is no longer pain (suite 85, suite 86 `medical-everyday-question-*`).

AI cost (2026-12-03, estimate about $0.085 per active athlete a month, chat about 55% of it):
- Questions go to the cloud model without the 22 tool declarations. A question never runs a tool, and the declarations were 63% of each prompt. Characters sent per call fell from 30,800 to 15,000.
- "Yes" to the coach's own trim offer is carried out by the app (`COACH_OFFERS`, `openOffer`), so the website coach demo makes no API call at all.
- The proxy reports token use (`coach.api.tokens`, and `usage` in each reply), waits for a slow model instead of asking a second one, has no full-Flash fallback, and refuses callers without the app's Origin, with 30 requests a minute and 400 a day per address.
- Real-model eval 85/85 before release (`docs/quality/coach-eval-history.jsonl`).
- Measured live with Gemini's token counts:
  - With tools, a call is about 8,170 input tokens; without them, 2,890.
  - A chat call now costs about $0.0013 on 3.5 Flash-Lite.
  - Implicit caching hits only on exact repeats, so moving per-question facts out of the system instruction would save nothing; not done.
- 3.1 Flash-Lite also passes 85/85 at about $0.0009 a call. It stays off: the eval checks rules, not how helpful the prose is, and Google retires 3.1 in May 2027. Switching needs only `GEMINI_MODEL` in Vercel.
- Explicit caching (tools plus fixed rules, about 6,000 tokens) costs about $4 a month in storage and pays off above roughly 90 tool calls a day; revisit at that volume.

- [ ] E1: shared actions for log set, add exercise, reorder; a suite 85 check that every action has one implementing function used by both.
- [x] D1: suite 86 to 100+ scenarios (medical, swaps, open questions): 100, with the helpfulness floor.
- [ ] E2: slim the router in `aiAssistantService.ts` behind suite 86.
- [ ] E3: typed "undo that" / "put it back".
- [ ] Offline answers use the same graph queries as the model's facts.
- [ ] D2: weekly `eval:coach`, history in `docs/quality/coach-eval-history.jsonl`.
- [x] Apple Health is never skipped in the iPhone app's onboarding (2026-12-17): "Not now" no longer appears under a second tap on Connect (UC1.1), and the uploaded build 1, which hid Apple Health from the page, needs replacing with build 2 (`ios/README.md`).
- [x] "Is my program working?" answers in the user's structure (2026-12-17, `claude/h1-05-program-answer`): a yes, partly or not yet naming the program, body weight against its benchmark, strength with the biggest rise from and to, then each phase ahead (`PlanGoalStory.answer`, `PlanRoadmapStep.next`).
- [x] The app says program, never plan (`CONTROLLED_VOCABULARY.programTerm`): checked in every coach reply, button and receipt (suite 86), in the code's own strings (suite 85), and rewritten in model text. A meal plan and the athlete's own imported plan keep the word.
- [x] A showcase athlete for store and website pictures (`showcase-strength`, `showcase-low-recovery`), with UC11 of the gold standard.
- [x] Exercise card lines fit (2026-12-11, `claude/h1-18-plain-briefings`): line 1 never names the exercise ("First time on this exercise."; context such as one dumbbell's weight moves to line 2), and each line is at most `EXERCISE_BRIEF_LINE_MAX_CHARS` (76, two lines on a 360px phone). Deterministic lines give way in order (`fitBriefLine`: setup cue, muscle, rep range, a compact form); the coach's note is refused when a line is longer or line 1 names the exercise.

**Done when:** the action check passes, suite 86 has 100+ scenarios at the release-bar scores, and four weekly real-model runs are logged.

### H1-06 The core logging loop is fast and calm

**Outcome:** the most repeated job (see the target, lift, log, rest, next) needs the fewest taps and no thinking.

- [ ] Write a tap budget, e.g. log a set as prescribed in one tap, change the weight in two, and measure the current flow against it.
- [x] Workout briefing and focus mode (2026-12-09, `claude/h1-06-workout-briefing`): before the first set, one card holds the week's rule, the first lift and Start workout. Start, or logging any set, enters focus mode: the tab bar and week strip step away and the screen stays awake. Pause workout (in the ••• menu) brings the tabs back. Workout time still runs from the first logged set.
- [x] Briefing lines (2026-12-09, `claude/h1-06-briefing-lines`): header `Week {n}: {phase}`; line 1 is the week from `blockWeekLine` (matches `BLOCK_WEEKS` for the goal, so staying lean never reads "1 rep in the tank"); line 2 is today from `buildWorkoutBriefingLine` (`src/services/workoutBriefing.ts`), first match of calibration, first workout back, lighter weights chosen, muscles recovering, low recovery score, changed exercises, first time, recovered (wearable score or rest time alone). When line 2 is about recovery the briefing carries the lighter-weight option and the recovery card waits until Start. Suite 87. No "First up" row: the exercise list right below already shows the first lift.
- [x] Calm rest timer (2026-12-10, `claude/h1-06-calm-rest-timer`): the timer shows the countdown, what comes next ("Next: Bench press, set 2 of 3") and a close button that skips the rest. The rest length is the program's, so +30 s and pause are gone; the chime switch and the lock-screen alert permission moved to Settings (Training), with the exercise header, rest reason, "Lock-screen on" and Go pill removed. The set-1 recalibration line and the step-up chip still appear when they apply.
- [x] Rest timer in the nav bar (2026-12-18, `claude/h1-06-rest-timer-nav`): the tab bar stays during a workout. While a rest runs, the timer takes the tabs' place (the Treise button stays): a circle with the minutes and seconds inside and a blue ring that fills as the rest runs down, what comes next ("Next: set 2 of 3" over the exercise) and a button that shrinks it to a ring in the tabs; tapping the ring opens it again. Once the rest is over the button closes it. Logging the next set starts the next rest, so there is no skip button.
- [x] The minimised rest timer is the Workout tab's icon (2026-12-18, `claude/h1-06-rest-ring-workout-tab`): no extra item in the tab bar. On the Workout screen tapping the ring opens the timer again; from any other screen it goes back to the workout. The full-size timer shows only on the Workout screen.
- [x] Releases reach the iPhone and Android apps without closing them (2026-12-18): an open app kept the page it started with, so a release showed only once the app was closed. Returning to the app now compares the live page's script with the running one and reloads when it changed (not while a field is being typed in).
- [x] The rest timer leads to the next set (2026-12-18, `claude/h1-06-rest-timer-polish`): the same space round the ring and round the minimise button; tapping the next exercise's name scrolls the workout to it; the next set's number is circled in the timer's blue (`nextSetToDo`), so the two read together.
- [ ] Fix the gaps; add the budget to the UC2 walk-through.

**Done when:** the budget is met on a phone in UC2 and UC3.

### H1-07 Science reviewed by a qualified coach

Was B3, F3 and E5. A strength and conditioning coach fills in `docs/quality/science-review.csv` (start with the `product_estimate` rules and the chin-up ratio) and the reviewer columns in `docs/quality/swap-audit.csv`; a qualified reviewer marks exercise joint data `reviewed`. Agreed changes land in code and the register together.

**Done when:** the review columns are filled and the golden swap table is a reviewed fixture.

### H1-08 Store and privacy compliance

Was C2. Update the Play Console data-safety form (and App Store privacy answers) to match what the code sends to the server and Gemini; `PLAY_CONSOLE_BETA_ANSWERS.md` still says data never leaves the device. Decide the installed app name ("Treise: Hypertrophy & Strength Tracker" in the manifests). Check the Play service-provider rules.

- [x] The coach asks before any question goes to Google's Gemini (App Store 5.1.2(i)): `coachCloudConsent`, gated in `isFlashLiteReady`, a switch in Settings → Data backup & privacy, `public/privacy.html` updated, coherence test 5c-vi.
- [x] iPhone app shell in `ios/` (web view, Apple Health bridge, privacy manifest, `Treise.xcodeproj`); builds with Xcode 27.2 for the simulator and, unsigned, for a device. Inside it there is no Google sign-in or Drive backup (`isIosApp`): Google blocks its sign-in in embedded web views, and 4.8 would require Sign in with Apple beside it.
- [x] Runs in the iOS 27.2 simulator: scene life cycle (iOS 27 stops apps without it), page kept below the status bar, coach permission card, Apple Health permission and read round trip, backup export to the share sheet, data kept across relaunch.
- [ ] Test on a real iPhone, then sign with your Apple Developer team (`ios/README.md`; needs you).
- [ ] App Store Connect: record, privacy answers, age rating, support URL, screenshots, review notes (needs you).
- [x] App Store name: Treise.
- [x] Made ready for review, by using it in the simulator as a reviewer would (2026-12-17):
  - Opens without a connection. The service worker never ran on iPhone, because `limitsNavigationsToAppBoundDomains` was not set.
  - The coach stays above the keyboard. iPhone slides the page up, and the sheet went off the top of the screen.
  - Rest alerts on a locked phone, training reminders and haptics (`NotificationBridge.swift`, bridge version 6).
  - Whoop sign-in is readable and has a way back to Treise.
  - Refusing Apple Health is never shown as "Connected", and nothing skips Apple's own permission sheet (5.1.1(iv)).
  - No offer of what the iPhone app can't do: Bluetooth scale, Strava, Android wording, Nutrition.
  - Bundle ID `app.treise.ios`, build 2, sharp icon, App Store answers and review notes in `ios/APP_STORE.md`.
- [ ] Merge the support page (`https://treise.app/support`) on the website: the listing links to it (needs you).
- [ ] Play Console data-safety form and the installed app name in the manifests (needs you).
- [ ] Take the owner's own spreadsheet (training log, bodyweight, body measurements) and the owner-only program out of the repository and the bundle: both ship to every visitor today (`docs/PROGRAM_REVIEW.md`, finding 1). The owner imports their own files on their phone; tests use an invented sheet. Whether to rewrite git history is your call.

**Done when:** the form, `public/privacy.html` and the cloud prompt agree, checked at the release candidate.

### H1-09 Release metrics

**Outcome:** know from day 1 whether H1 is great, from events that already exist in `src/engine/telemetrySchema.ts` (no message text).

- [ ] Activation: `onboarding.completed` → first `workout.completed` within 7 days.
- [ ] Return: a second-week `workout.completed`; `program.week_completed`.
- [ ] Trust in the numbers: `workout.exercise_swapped` re-swaps and undo within 10 minutes; `coach.action_undone`; `coach.answer_rejected` by reason.
- [ ] One place to read them weekly (a query over `api/telemetry/ingest.ts` output).

**Done when:** the weekly review can read these numbers for the previous week.

### H1-10 Repository hygiene

- [ ] Stop tracking `node_modules/` (18,305 files are committed although `.gitignore` lists it).
- [ ] Delete merged local branches.
- [ ] Root docs that contradict the rules: `PRODUCT_REQUIREMENTS_SPEC.md` calls itself "Locked & Final" and `PRODUCT_GOVERNANCE.md` still describes an XP economy and leaderboards (rule: none). Archive or correct them.

**Done when:** a fresh clone is code only, and every root doc agrees with `AGENTS.md`.

### H1-20 Every use case meets a gold standard

Screens that render are not proof that the app works. Using the app end to end on 2026-12-16 met 32 of the first 43 standards.

- [x] The standard, as checks that use the app: `scripts/qaGold.mjs` and `scripts/qaDriver.mjs`, in `npm run qa:release`.
- [x] A workout is saved when Finish is pressed. It was saved only when the finish screen was closed, so closing the app there lost it from the history.
- [x] Strength levels: "moved up a level" was said of any change, including a level that fell because bodyweight rose.
- [x] The rest timer no longer covers the last set and Finish workout; the line on the Finish button was white on white.
- [x] Home or bodyweight and back to the gym restores the same exercises and targets; no exercise appears twice. Another gym workout no longer counts as time away from the gym.
- [x] Switching kg to lb and back restores every weight.
- [x] A workout left waiting through 14 days or more restarts as the first one back, and loses one set only once.
- [x] One weight pace, to 0.1, on the goal page as elsewhere. The finish message agrees with each lift. The rest timer and personal-best messages use plain words and the athlete's unit.
- [x] Suite 90 keeps each of these fixed at its source.
- [x] The checks don't depend on the weekday they run on (2026-12-17). Five failed on a Thursday: all five met the sign-up rest day (H1-19), and UC3.1 also moved on a fixed 2 and 3 days, which can be a rest day, so it now opens the app on the next training day. UC6.4 had passed only by comparing two empty pages; it now needs a real first workout and does the same. UC1.1 signs up on all 7 weekdays. `QA_GOLD_DAY=Sat npm run qa:gold` runs every check with the phone's clock on that day.
- [x] Every change an athlete can make is in a use case (2026-12-17): 35 standards added, 87 in all, from notes, past workouts, rest days and imports to what the coach does with a request it can't carry out. Suite 85 fails when one is missing. What needs a Google account, the Android app or a real phone is listed with why.
- [x] The design system's **Use cases** page shows each one: what the app should do, the app doing it, and how it was checked (`docs/quality/gold-standard.json`, written by the full run).
- [x] Fixed from those 35: “Last workout” opens the latest; an exercise note shows the next time the exercise comes round; the rest timer keeps time behind the coach and after the app is closed; “Train anyway” clears the recovery message; removing an imported program asks first; the custom exercise form's fields have names a screen reader says.
- [x] The coach: phones type ’, which it and the safety check didn't read (“I can’t breathe” got no warning reply); someone under 18 gets a fixed reply instead of “train as planned”; “undo that”, “make it shorter” and “I'm training anyway” work; “more chest work in my plan” changes chest, after a yes; home equipment keeps every item and the heaviest dumbbell; deleting a workout, connecting a watch and where the data is are answered, not mistaken for today's plan. Scenarios in suite 86.
- [x] Fixed from looking at every picture: after a change of unit or a lighter day, the line on an exercise card kept the old weight; in lb it said 149.9 over a table saying 150; the chat could slide up and hide its Close button; a personal-best notification ran off its card; workout suggestions appeared under “stop and get help” and under-18 replies. Each has a check that fails without the fix.
- [ ] Walk the same standards on a real Android phone and an iPhone (needs you): back gestures, the keyboard and the lock-screen rest alert can't be checked here.

**Done when:** `npm run qa:gold` meets every standard and the phone walk-through finds nothing new.
- [x] Strength before anything is logged (2026-12-17, UC7.2): Log weight on Strength standards opened Body and left the athlete there; it now saves and stays on Strength, where the standards appear. Exercises lists the whole library, not only exercises already finished. A workout card shows no empty "No history yet" chart, since its first line already says today's sets set the starting point.

### H1-21 The program fits the athlete's week

**Outcome:** the anchor days decide the program: 2 days get two full-body workouts, 3 days three full-body workouts, 4 days four upper/lower workouts. Missed and moved workouts are the queue's job (H1-14, H1-19), not more programs. From `docs/PROGRAM_REVIEW.md`; `npm run audit:programs` measures it.

- [x] A 2-day program: two full-body workouts, every major muscle in both, inside the new-lifter range, 45–60 minutes in full weeks; picked from 2 training days, in the Program menu and switchable by the coach.
- [ ] 5 or more days: lift on 4 of them, the others are active days, so the block stays 6 calendar weeks.
- [x] The week reads the same on every surface: week 1 (one set fewer on purpose) is a planned easier start on Weekly hard sets, in the graph and in the coach, never muscles falling short, and gets no add-a-set suggestions; a week with nothing done and no days left starts next week whole, with no cost line; "Missed" counts only from the program's first workout and never more days than the week has workouts; the cost line names up to 3 muscles, then the count and the two biggest gaps.
- [x] The days define the program: the days the athlete gives are the days they can train, and a program with fewer workouts a week lifts on the ones furthest apart (`liftDaysOf`: Mon, Tue, Thu and Fri give two full-body workouts on Mon and Thu). The Workout strip, Program, missed days, reminders, the weekly summary and the weekly goal all read it; the days stay saved, so a program with more workouts uses all of them again. The coach says which days it lifts on when the days or the program change, and an added day is never next to another added day.
- [x] Every surface walked for a 2-day athlete with 4 days (Program, Workout, Progress, coach, picker): the picker shows each program's real length (12 workouts on 2 days) and the 3-day program no longer claims "three 2-week phases"; a program not yet started counts none of the last program's sets; the coach's "is my program working?" uses the same body weight pace as the Main goal card, and its phase steps match Program's; the weekly goal says a 20-minute active day counts.
- [x] Settings, onboarding, reminders, the weekly summary and the website embed walked too: Settings' training days say which days the program lifts on and the same weekly goal as Progress (it said 4 workouts on the 2-day program); onboarding says "Build my program" and "Import my program or log"; the week in review says "(tomorrow)" mid-sentence.
- [x] The finish screen, Strength, the reminder bridges and the coach walked live: "When is my next workout?" now leads with the workout and its day, "Which days do I train?" gives the days and the program's lift days (it listed today's exercises), and position answers use Program's week name and "workouts", never "Phase 1 (accumulation)".
- [x] The iPhone app walked against this branch in the Simulator: the coach changed training days and switched to the 2-day program, the Workout strip followed, and Settings' reminder switch reached iOS's notification prompt. The coach's recovery opening now names the muscles still recovering ("Upper body B works muscles still recovering from your last workout (chest and back)") instead of saying a workout is recovering, and says training today is still open.
- [x] A strength gap closes on the movement's main lift (a Romanian deadlift, not a leg curl, for the hinge), and a set change says it applies "each time you do it", since an exercise may be in only one of the week's workouts.

**Done when:** the program audit shows no muscle below the new-lifter range on any number of days, and every block takes 6 calendar weeks.

### H1-22 The program grows with the lifter

**Outcome:** lifters who aren't new get a weekly dose inside the app's own range. From `docs/PROGRAM_REVIEW.md` (findings 4 and 5).

- [ ] Experience changes the program: a 4th set on the main exercises for intermediate and experienced lifters, inside 60 minutes.
- [ ] After a finished block, the next one starts from the weights reached, with one more set on muscles that fell short; Program says what changed.

**Done when:** the program audit shows an intermediate lifter inside range on 3 and 4 days.

### H1-23 Imported programs keep their method

**Outcome:** an imported program runs as written. From `docs/PROGRAM_REVIEW.md` (findings 7 and 8).

- [ ] Read RPE, RIR and %1RM columns as the targets (RPE 8 = 2 reps in the tank; a percentage becomes a weight from the estimated max), and drop the rule that gives an imported "phase 2" 1 rep in the tank.
- [ ] Ask for training days after an import, as for Treise's programs.

**Done when:** a sheet with RPE or percentages imports with those targets, and an imported athlete's workouts land on their days.

### H3-01 Nutrition on one phone

A trial for the owner's own use, not a decision on H3. Nobody else sees it: the tab, the coach's answer and the saved data appear only on a phone that opened a private link, and only for the first account signed in there (`src/services/nutritionAccess.ts`).

- [x] One page (`NutritionTab.tsx`) with or without a meal plan: the Workout tab's week, calories, macros (grams eaten, grams left or share of calories), then the meals. Each meal is the exercise card: its name and menu, its foods as rows, its figures beside the set table's Done button. A planned meal is marked done; any other is logged from the food list, recent foods first. No component of its own.
- [x] Training and rest days come only from the Workout tab's week (`workoutWeekFor`, `isWorkoutTrainingDay`); Nutrition can't set or change one.
- [x] Protein, carbs and fat have their own colours (`COLOUR_ROLES`), apart from every status colour.
- [x] The numbers (`src/engine/nutrition.ts`): an unknown figure is never zero, a new target never changes an earlier day, and a swap keeps the same protein, carbs or fat.
- [x] 76 common foods with their USDA record (`src/engine/foodList.ts`); anything else is scanned, or typed from its label.
- [x] Barcodes (`src/services/foodBarcode.ts`): read on the phone by its own reader or ours, looked up by number in the shared food list, then Open Food Facts, then saved. A refused or busy camera, no connection and an unknown product each say what to do.
- [x] One shared food list (`api/foods/barcode.ts`, `api/_lib/foodStore.ts`): the first scan of a product by anyone adds it, and everyone after gets that entry. The barcode is the database's key and is only written when empty, so there is never a second one. Open Food Facts figures are read by the server; a typed label is checked first (`readLabelFood`). A product with figures missing isn't added.
- [x] Terms, privacy page and store answers cover the list: what an entry holds, who hosts it, the credit to Open Food Facts, and its licence (ODbL; a copy on request).
- [ ] Before others scan: a way to report and correct a wrong entry, and the content-rating answer for names people typed (`PLAY_CONSOLE_BETA_ANSWERS.md`).
- [x] The coach knows it was opened on Nutrition: today's food first, food questions from the app's numbers, and `log_food` / `remove_food` from a sentence (“I have a cappuccino with 300ml of whole milk every morning”) with undo. Read on the phone (`src/engine/foodRequests.ts`); never sent to a model.
- [x] The coach replaces or skips planned meals, for today or from now on (“Replace meals 2 and 3 with a 1,050 calories, 50g protein, 95g carbs and 50g fat sandwich”), and reads figures in any order. Today's change leaves the plan alone (`NutritionData.skipped`). A meal request it can't read is answered about food, never taken for the workout.
- [x] Calories, protein, carbs and fat come from the athlete's weight and goal (`src/engine/energyTargets.ts`, science rule `energy-target`), at the goal's own weekly pace, and are worked out again when the weight average moves 1 kg or the goal, workouts or steps change. Nobody types a target or picks an activity level: the day comes from logged steps.
- [x] No target under 18, to lose weight that is already low, or under 1,200 calories a day: those go to a doctor or registered dietitian.
- [x] A plan pasted as text supplies the foods. It is checked before it is saved, and its amounts are fitted to the target.
- [ ] Once the food safety change (H1-05) is in: no target for someone with a saved eating disorder or condition (`foodRiskAcross`). Until then the page asks them to follow their doctor's or dietitian's numbers.
- [ ] Check the estimate against real results: after two or more weeks of complete food logs, work out the burn from calories eaten and weight change.
- [x] Saved on the phone, in the device's second copy, in backups and in "Delete all data". Nothing about food is sent to a model (suite 86, `food-never-sent`); the shared food list holds products, not people.
- [x] Suite 91 and UC10 of the gold standard.
- [x] A photo of food gives a best guess the athlete checks (2026-12-18, `claude/h3-01-food-photo`): the camera button in the food search, a meal's menu and the coach chat. The photo is made small on the phone and sent once, only with the cloud coach allowed, to Gemini through the stateless proxy (`foodPhoto.ts`, `readPromptImage`). Every food in the reply is checked (name, 1 g to 2 kg, macros that add up to the calories); the athlete fixes or takes off each food, and nothing is logged until Add. Typed food is still never sent to a model.
- [x] A food is logged by its name, never the words around it (2026-12-18): "a sandwich that was about 500 calories" logs Sandwich, "the pizza is about 800 calories" logs Pizza, and a photo guess's names are read the same way (`foodNameSaid` in `foodRequests.ts`). The coach on Nutrition suggests "Photo of food" at its opening and after a food reply.
- [ ] Try food photos with a real phone's camera (needs you).
- [ ] Scan real products with a real phone's camera (needs you).
- [ ] Two weeks of use on a real phone (needs you).
- [ ] Before anyone else sees it: a dietitian's review, the privacy page and store listings, and the H3 decision.

**Done when:** two weeks of real use show whether it is worth opening to others.

## H3 decision

Decide about 6 weeks after the H1 release, on:

1. **What athletes ask for**: feedback and coach questions about food versus other people.
2. **Fit with the product's promises**: nutrition can stay on the device like the rest of Treise and feeds the body-composition goals already on Progress. Community needs accounts, a server and moderation, and the rules today forbid leaderboards. It would mean new privacy promises.
3. **Effort and risk**: nutrition needs a food database and its own science review; community needs safety and moderation work.

## Later

Ideas that aren't H1 Musts. Move one onto the board only by agreeing to drop or delay something.

- Encrypted opt-in backup (SWOT o1).
- Google Health web sync for Fitbit and Pixel (SWOT o2).
- Cycle-over-cycle comparison (SWOT o3).
- Splitting the largest files (`coachTools.ts`, `aiAssistantService.ts`, `TrainTab.tsx`) as they are touched (E4).
