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
2. **Line 1, the week:** what changes this week and why, in one sentence. It must match the week's real rule in `BLOCK_WEEKS` (`src/engine/periodization.ts`): sets, reps in the tank, rep shift and weights.
3. **Line 2, this workout:** one sentence personalised to today, from the athlete's data. The first match in this order decides it:
   1. **Calibration (week 1, new lifter):** how to find today's starting weights.
   2. **Recovery** (`evaluateSessionRecovery` in `src/engine/recovery.ts`; say it with `recoveryLevelLabel`):
      - recovered;
      - named muscles still recovering;
      - low recovery today.
   3. **Changed workout:** a swap, a new location or a lighter-weight choice already applied.
   4. **First time on this workout in the plan:** what to aim for on the first lift.
   5. **Otherwise:** the one target worth chasing today, from the first lift's prescription.
4. **Action:** Start workout.

**Rules:**
- Line 1 is about the week and line 2 is about today. Neither repeats the other, the header or the exercise list.
- Line 2 never contradicts line 1. In a week that leaves 3 reps in the tank, or in a deload, never say "push hard" or "go all out".
- Line 2 states only what the data shows. Say "recovered" only when `evaluateSessionRecovery` is ready and recovery isn't low. With no wearable, recovery comes from the muscles' rest since they were last trained, so say "your chest and back are recovered", not "you're fully recovered".
- Effort words come from the week's rule ("leave about 1 rep in the tank"), not from hype ("go hard", "smash it").

**Examples:**

| Header | Line 1 (the week) | Line 2 (this workout) |
|---|---|---|
| Week 1: Calibration | This week finds your starting weights, and from week 2 your weights are set from what you log. | Start light on each exercise and add weight until about 2 reps are left in the tank. |
| Week 2: Accumulation | Every exercise gets its full sets this week, leaving about 2 reps in the tank, to build muscle. | Your chest and back are recovered, so today runs at your planned weights. |
| Week 3: Accumulation | Same sets, harder effort: the last set of each exercise leaves about 1 rep in the tank. | Your legs are still recovering until tomorrow morning, so weights and reps stay at last time's. |
| Week 5: Intensification | Weights go up for about 2 fewer reps, so strength catches up with the muscle you have built. | Low recovery today: you can lift about 5% lighter and keep your sets and reps. |
| Week 6: Realisation | A deload: about half the sets at last week's weights, so tiredness drops before the next block. | Your incline dumbbell press is the first lift, at 26 kg for 9 reps. |

**No data:**
- With no plan, the header is the training block week.
- With no history on the first lift, use the calibration line.
- Never invent a recovery state.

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
