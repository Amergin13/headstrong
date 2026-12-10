# Section guide

What each part of the app says, in what order, and where its words come from. Every section follows the voice rules in `SKILL.md`. Each entry gives:

- **Job:** what the athlete needs from it.
- **Structure:** the parts in order.
- **Built by:** the code that writes it. Change the words there, not in the screen.
- **Rules**
- **Examples:** each one passes `scripts/check-copy.mjs`.
- **No data:** what to say when the data isn't there yet.

If a section's code doesn't follow its entry yet, the entry is the target. Note the gap in `docs/RELEASE_PLAN.md`.

---

## Workout tab

### Workout summary card (the briefing, before the first set)

**Job:** before lifting, say what this week is for and what that means for today's workout.

**Structure:**
1. **Header:** `Week {n}: {phase}`, such as "Week 3: Accumulation", from `describePlanWeek` (`label`). Use a colon, sentence case, and no plan name (the page caption already has it).
2. **Line 1, the week:** what changes this week and why, in one sentence. **Built by** `blockWeekLine` (`src/engine/periodization.ts`), read through `describePlanWeek(...).weekLine`. It must match the week's rule in `BLOCK_WEEKS` for the athlete's goal (`blockRir`, `GOAL_BLOCK_RULES`): staying lean never leaves only 1 rep in the tank, only building muscle gets the extra small-muscle set, and "harder effort" appears only when the reps in the tank drop.
3. **Line 2, this workout:** one sentence from the athlete's data. **Built by** `buildWorkoutBriefingLine` (`src/services/workoutBriefing.ts`). The first case that applies decides it:

| # | Case | When | Line 2 |
|---|---|---|---|
| 1 | Calibration | a new lifter's week 1 | Start light on each exercise and add weight each set until about 3 reps are left in the tank. |
| 2 | First workout back | 14 or more days off (`markFirstWorkoutBack`) | Your first workout in 18 days: weights stay at last time's with one set fewer, so you restart comfortably. |
| 3 | Lighter weights chosen | the athlete tapped Lighter weight today | You chose lighter weights today, with your usual sets and reps. |
| 4 | Muscles recovering | `evaluateSessionRecovery` is `recovering` (rest time; stretched 1.2× on a low-score day) | Your quads recover fully tomorrow at 6:00 PM, so you can lift about 5% lighter and keep your sets and reps. (Adds "and your recovery score is low today" with a wearable.) |
| 5 | Low recovery score | wearable only, `systemic_low` | One-day dip: Your recovery score dipped today: if your first set feels on target, keep your planned weights; if not, lift about 5% lighter. Several days: Your recovery score has been low for 4 days, so you can lift about 5% lighter and keep your sets and reps. |
| 6 | Changed exercises | a swap or location change with `anchorExerciseId` | Incline dumbbell press replaces barbell bench press today, and your progress on barbell bench press carries over. |
| 7 | First time | no earlier workout with this name | First time on this workout: its weights come from your other lifts, so adjust after the first set if it feels too light or heavy. |
| 8a | Recovered, wearable, high | score high, week leaves 2 or fewer reps in the tank | Your recovery score is high and your chest and back are recovered, so today is a good day to hit every planned rep. |
| 8b | Recovered, wearable, high, easy week | score high, week 1, deload or calibration (3+ reps in the tank) | Your recovery score is high today, and this week still leaves about 3 reps in the tank, so keep to your planned weights. |
| 8c | Recovered, wearable, normal | score normal | Your recovery score is normal and your chest and back are recovered, so today runs at your planned weights. |
| 8d | Recovered, no score | no wearable, or nothing synced today | Your chest and back have had their full rest since you last trained them, so today runs at your planned weights. |

4. **Options:** when line 2 is case 3, 4 or 5, the briefing carries Lighter weight today (or Back to planned weights) and, when there is one, Switch to a recovered workout. The recovery advisory card then waits until the workout starts. In any other case the recovery card shows as usual, so recovery news is never lost (a calibration week with sore legs shows both).
5. **Start workout.** No "First up" row: the first exercise card sits right below the briefing.

**Rules:**
- Line 1 is about the week and line 2 is about today. Neither repeats the other, the header or the exercise list (no sets × reps × weight in prose: the exercise cards show them).
- Line 2 never contradicts line 1. A high recovery score never overrides a week that leaves 3 or more reps in the tank, or a deload. Never "push hard", "go hard" or "go all out".
- Line 2 states only what the data shows. "Recovered" only when `evaluateSessionRecovery` is ready. A recovery score is mentioned only when a wearable measured one today; without one, say the claim rests on rest time ("have had their full rest since you last trained them"), never "you're fully recovered".
- Low recovery is worded with the `LOW_RECOVERY_*` sentences in `src/engine/recovery.ts` (about 5% lighter, same sets and reps), never "drop a set".
- Suite 87 (`src/engine/__tests__/workoutBriefing.suite.ts`) checks every case and runs each line through the voice gates.

**Examples (line 1):**

| Header | Line 1, building muscle | Line 1, staying lean |
|---|---|---|
| Week 1: Calibration | This week finds your starting weights, so from week 2 every weight comes from what you log. | (same) |
| Week 2: Accumulation | Every exercise gets its full sets, leaving about 2 reps in the tank, to build muscle. | …to build muscle at a steady pace. |
| Week 3: Accumulation | Same sets, harder effort: the last set of each exercise leaves about 1 rep in the tank, to build muscle. | Same sets and effort as last week, about 2 reps in the tank on the last set, to build muscle at a steady pace. |
| Week 4: Accumulation | The most sets of the block, with an extra set on smaller muscles and about 1 rep in the tank on the last set, to build muscle. | Same sets and effort as last week… |
| Week 5: Intensification | Heavier weights for about 2 fewer reps, with the same sets, so the muscle you built lifts more. | (same) |
| Week 6: Realisation | A deload: about half the sets at last week's weights, with easy effort, so fatigue drops before the next block. | (same) |

**No data:**
- With no plan, the header and line 1 come from the training block week.
- With no history on the workout's muscles, the first-time line says the next sets follow what the athlete logs.
- Never invent a recovery state or a score.

### Exercise brief (two lines on each exercise card)

**Job:** show how this lift is going against the goal, and what today's sets do for it.

**Structure:**
1. **Line 1:** progress toward the goal in the athlete's unit ("Your estimated max is up 4 kg over 3 sessions").
2. **Line 2:** what today's weight and reps do for the goal ("Same weight, add a rep where you can (8–12 reps) to grow your chest").

**Built by:** `buildGoalDrivenLine1` / `buildGoalDrivenLine2`, or `buildSwappedExerciseCopy` after a swap (`src/services/exerciseInsight.ts`).

**Rules:**
- Two lines at most, each one sentence.
- A swapped lift says what it replaces and how the athlete's progress carries over. Never "standing in for" or "covering".
- The set table already shows the numbers, so don't list sets × reps × weight in prose.

**No data:** "First time on {exercise}: this sets your starting point." Then line 2 says how to find a weight for the rep range.

### Recovery advisory

**Job:** say when recovery changes today's workout and offer the optional lighter weight. It never blocks the workout (AGENTS.md rule 5).

**Structure:**
1. **Title:** "Muscles still recovering", "Low recovery today" or "One low day".
2. **One sentence:** the `advisoryMessage` from `evaluateSessionRecovery`.
3. **"Optional today" choice:** `LOW_RECOVERY_OPTION_LABEL`.

**Rules:**
- Shown only when recovery changes today. No score and no per-muscle bars.
- Low recovery is part of the plan, not a failure.
- Once the briefing card holds line 2, the advisory's sentence is that line, not a second card saying the same thing.

### Workout finished

**Job:** mark what the workout achieved, and what it moved on the athlete's goals.

**Structure:**
1. **Headline:** the one outcome ("2 personal bests", "Build Muscle reached", "3 sessions this week"), from `buildWorkoutFinish` (`src/services/workoutFinish.ts`).
2. **Summary, two sentences:** the standout lift or milestone today, then what this moved on their goals.
3. The session report, the goals moved and the exercise cards follow.

**Rules:**
- Earned, understated pride. Never mention total volume or set counts (the report beside it shows them).
- Every number comes from the facts.
- Never say how the athlete felt or judge their effort.
- A gain across several workouts is never described as a gain today.

**Example:** "Your incline dumbbell press reached 26 kg for 10 reps, one more than last week. Your chest is now at 12 of its 14 sets for the week."

**No data:** "First workout logged. These weights are your starting point for next week."

---

## Program tab

The page runs in this order: Main goal, then Phases, then This week, then Adjustments.

- **Main goal card:** the goal name from `GOAL_DISPLAY_NAME`, then what is realistic over the plan (`buildGoalExpectationProfile`), then on track, ahead or behind in plain words. Never "behind schedule": say what the numbers show and what the next week does.
- **Phase cards:** the phase name, then one sentence on its job for the athlete's goal (`BLOCK_PHASE_DESCRIPTION`, tailored by `buildPlanOverview`). The current phase leads.
- **This week:** the week's rule (`describePlanWeek().rule`), then the weekly sets per muscle (`activePlanWeekVolume`). Don't repeat the phase sentence.
- **Adjustments:** each suggestion says what changes and why, in one line, with accept or dismiss and undo.

---

## Progress tab

### Goal cards and rings

**Structure:**
- **Title:** the goal's name.
- **Centre value:** a count against its target ("2/4").
- **Caption:** what the count measures ("this week", "reps at 20 kg", "kg to go on your estimated max"), from `buildGoalRings` (`src/services/progressOverview.ts`).

**Rules:**
- One number per ring, and the caption says what it counts.
- Never a percentage of strength.

**No data:** a dash and a caption saying what to log ("log your weight to start"). Never a zero that looks like a result. The empty-state illustrations are tracked in H1-18.

### Strength card

**Structure:**
1. The insight sentence: the answer first, then the levels on each main lift.
2. Personal bests.
3. Balance.

**No data:** "No squat, deadlift, bench press, overhead press or chin-up logged yet, so no lift has a standard to compare with." Or, with no weigh-in: "Strength standards compare what you lift with your bodyweight, and no weigh-in is logged yet."

### Body card

**Structure:** the chart, then the summary under it (a data card), then measurements.

**Rules:**
- The summary says what the weight, waist and lean-mass lines mean together for the goal, with numbers.
- Changes smaller than tape-measure error count as no change.
- No axes or labels that repeat the figures.

**No data:** "No composition logs yet." The waist prompt says what to measure and how, without setting homework.

---

## AI coach

**Structure:**
1. The answer in the first sentence.
2. At most about 140 words.
3. App cards for charts (`coachVisualsFor`).
4. Suggested next steps that follow the subject of the conversation.

**Rules:**
- An action reply is one line plus its receipt card, with undo.
- Never narrate buttons, set homework, or end with "ask me…".
- Pain, injury and medical questions get the fixed `buildSafetyResponse` reply, which always recommends a doctor or physiotherapist.

**Graded by:** `helpfulnessOf` (suite 86). Add a scenario to `conversations.suite.ts` for every fix.

**The 100 conversations:** `coach-use-cases.md` (from `coach-use-cases.json`, checked by `scripts/check-use-cases.mjs`). Write a new reply or chip against the case it belongs to, and keep its next steps leading to a case that exists. A case with a "Gap in the app today" is a coach bug to fix with a suite 86 scenario.

---

## Onboarding

**Structure, per screen:**
1. A centred illustration (Forged Bronze, H1-18).
2. Title.
3. One line on why this step matters.
4. The inputs.
5. A primary action, or a primary and a secondary action.

**Rules:**
- Ask only for what the plan needs now, and never for something already captured (an import, Health).
- Screen 1 fits a 375×812 phone without scrolling.

---

## Shared patterns

- **Buttons:** a verb and its object, in sentence case ("Start workout", "Swap exercise", "Log active day"). Use the labels in `CONTROLLED_VOCABULARY.actions`.
- **Empty states:** say what is known, then what logging will show. Never a placeholder number, and never "check back later".
- **Confirmations:** what changed, plus Undo ("Swapped to dumbbell row. Undo").
- **Errors:** what happened and what the athlete can do, in plain words. Never a code, "NaN" or "something went wrong" alone.
- **Optional cards** (smart scale, tape): lead with the value, can be dismissed, and on dismiss say where to bring them back.
