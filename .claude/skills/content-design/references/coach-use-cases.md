# AI coach: the 100 most likely conversations

Generated from `coach-use-cases.json` by `scripts/check-use-cases.mjs`, which checks every case against the code first. Edit the JSON, never this file.

The 100 most likely AI coach conversations, by OOUX object. Each case: what the athlete says, how the coach routes it, the reply (with data and without), the action it runs (an ACTIONS id from src/engine/objectModel.ts), the card it shows, and the 1-3 next steps (chips) that lead to another case, so a conversation can run on several turns. Example athlete: Build Muscle, 6-week starter plan, week 3 (Accumulation), training in a gym in kg, today is Upper body B. Check with: node .claude/skills/content-design/scripts/check-use-cases.mjs

## How to read a case

- **Says:** what the athlete types (first phrasing is the one checked).
- **Route:** how the coach handles it. `answer` (55): A stored answer from the athlete's data (coachAnswers.ts / aiAssistantService.ts), no model call, works offline. `action` (28): A coach tool (ACTIONS) runs on a request, never on a question (messageAllowsActions). The reply is one line plus a receipt card with undo. `confirm` (5): A wide or destructive action: the coach shows a confirmation card first, then runs the tool. `offer` (3): The coach answers and offers one change as a yes/no question; a yes runs it without a model call (OFFERS in coachPersonalization.ts). `model` (5): An open question for the model (on-device or cloud), grounded in the context envelope; the deterministic fallback answers offline. `safety` (4): The fixed buildSafetyResponse reply (classifySafetySignal). The model never answers. Always recommends a doctor or physiotherapist.
- **Object / action:** the OOUX object it is about and the `ACTIONS` id it runs, if any.
- **Reply:** the answer with the athlete's data, then **No data:** the answer before there is any.
- **Entry:** marked cases are messages athletes open a conversation with; every other case is reached by a next step.
- **Gap in the app today:** where the app does not yet behave as the case describes.
- **Next:** 1–3 suggested next steps. Each leads to another case (→ id), so a conversation can carry on for several turns without a fixed menu.

Objects covered: Workout, Exercise, Set, Week, ExerciseNote, Muscle, Program, Athlete, BiometricReading, ActiveDay, Goal, Phase, StrengthStandard, Memory, Joint.

## Rules every case follows

1. The answer comes first, from the athlete's data, in at most about 140 words.
2. Questions never change data. Requests run one action, answered in one line plus a receipt card with undo; wide changes ask first.
3. Pain, injury, warning symptoms and conditions get the fixed safety reply. The next steps after pain are a swap that matches the muscle, a rest day, or saving the constraint, never a "safe" exercise.
4. Next steps follow the subject of the turn (`chipsForSubject`): the obvious follow-up question, the action the answer points to, or the same question for a related object (another lift, another muscle).
5. After an action, the next steps are the next thing to do (usually logging the next set) and undo.
6. A next step never repeats what the athlete just asked, and never sets homework.

## Today's workout

### 001. What am I lifting today? (entry)

- **Says:** "What am I lifting today?", "What's today's workout?"
- **Object:** Workout · **Route:** `answer` · **Handled by:** `subject workout_today (briefing answer)` · **How often:** daily
- **Reply:** Today is upper body B, week 3 of 6: 6 exercises and 18 sets. You start with incline dumbbell press at 26 kg for 8–12 reps. This week the last set of each exercise leaves about 1 rep in the tank.
- **No data:** Your first workout is full body A: 5 exercises, starting with barbell back squat. This week finds your starting weights, so start light and add weight each set until about 3 reps are left in the tank.
- **Card:** Today's workout card
- **Next:** Log 26 kg × 8 → 015 · Make it shorter → 003 · Warm-up sets → 011

### 002. How heavy should incline dumbbell press be today?

- **Says:** "How heavy should incline dumbbell press be today?", "What weight for rows?"
- **Object:** Exercise · **Route:** `answer` · **Handled by:** `subject lift (intent today)` · **How often:** daily
- **Reply:** Incline dumbbell press is 26 kg per dumbbell for 8–12 reps today. Last time you did 26 kg for 8, 8 and 9, so aim for one more rep on each set before the weight goes up.
- **No data:** This is your first time on incline dumbbell press. Pick a weight you can lift for 8 reps with about 3 left in the tank, and the next sets are set from what you log.
- **Card:** Exercise card for incline dumbbell press
- **Next:** Log 26 kg × 9 → 015 · What did I do last time? → 023 · How is it trending? → 030

### 003. I only have 30 minutes today

- **Says:** "I only have 30 minutes today", "Can you make today shorter?"
- **Object:** Workout · **Route:** `offer` · **Handled by:** `trim offer (follow-up-accept-trim-offer)` · **Action:** `adjust_workout_volume` (undo) · **How often:** weekly
- **Reply:** In 30 minutes you can do your 3 main lifts with all their sets: incline dumbbell press, chest-supported dumbbell row and cable chest press. The 3 smaller exercises would come off today. Want me to shorten today’s session so your main lifts keep most of their work?
- **Card:** Today's workout card with the trimmed list
- **Next:** Yes, trim it → 098 · Keep the full workout → 099 · Remove face pulls instead → 006

### 004. The incline bench is taken, swap it

- **Says:** "The incline bench is taken, swap it", "Swap incline dumbbell press for something else"
- **Object:** Exercise · **Route:** `action` · **Handled by:** `swapExerciseInWorkout via rankSwapRecommendations` · **Action:** `swap_exercise` (undo) · **How often:** weekly
- **Reply:** Swapped incline dumbbell press for incline machine press today, at 55 kg for 8–12 reps.
- **Card:** Swap receipt with undo
- **Next:** Keep it for the whole plan → 033 · Log 55 kg × 8 → 015 · Why that one? → 034

### 005. Add calf raises to today

- **Says:** "Add calf raises to today", "Can you add some ab work?"
- **Object:** Workout · **Route:** `action` · **Handled by:** `addExerciseToWorkout` · **Action:** `modify_workout_exercises` (undo) · **How often:** weekly
- **Reply:** Added standing calf raise to the end of today: 3 sets of 10–15 reps at 40 kg.
- **Card:** Workout change receipt with undo
- **Next:** Log 26 kg × 8 → 015 · Weekly sets → 053 · Undo → 100

### 006. Remove face pulls from today

- **Says:** "Remove face pulls from today", "Skip the curls"
- **Object:** Workout · **Route:** `action` · **Handled by:** `removeExerciseFromWorkout` · **Action:** `modify_workout_exercises` (undo) · **How often:** weekly
- **Reply:** Removed cable face pull from today. Your other 5 exercises stay as planned.
- **Card:** Workout change receipt with undo
- **Next:** Undo → 100 · Weekly sets → 053 · What's today? → 001

### 007. Do rows first

- **Says:** "Do rows first", "Move the curls to the start"
- **Object:** Workout · **Route:** `action` · **Handled by:** `moveExerciseInWorkout` · **Action:** `reorder_workout_exercises` (undo) · **How often:** occasional
- **Reply:** Moved chest-supported dumbbell row to first. Incline dumbbell press is now second.
- **Card:** Workout change receipt with undo
- **Next:** Log 24 kg × 10 → 015 · Warm-up for rows → 011

### 008. I'm training at home today

- **Says:** "I'm training at home today", "Switch to my home gym"
- **Object:** Workout · **Route:** `action` · **Handled by:** `continuityEngine overlay` · **Action:** `switch_location` (undo) · **How often:** weekly
- **Reply:** Today is set for home: 4 exercises changed to dumbbell versions that fit your home kit, and your progress on the planned lifts carries over.
- **No data:** Today is set for home. Your home kit isn't saved yet, so today uses bodyweight exercises until you add it.
- **Card:** Location change receipt with undo
- **Next:** Update my home kit → 083 · No kit at all → 009 · Make it shorter → 003

### 009. I'm travelling with no equipment (entry)

- **Says:** "I'm travelling with no equipment", "Hotel room workout today"
- **Object:** Workout · **Route:** `action` · **Handled by:** `continuityEngine overlay (travel)` · **Action:** `switch_location` (undo) · **How often:** occasional
- **Reply:** Today is bodyweight only for travel: split squats, push-ups and inverted rows. Each one gets harder through slower lowering and pauses instead of weight, and your gym lifts start from where you left them when you're back.
- **Card:** Location change receipt with undo
- **Next:** Make push-ups harder → 092 · Back at the gym → 008 · What's today? → 001

### 010. How long will today take? (entry)

- **Says:** "How long will today take?", "How long is this workout?"
- **Object:** Workout · **Route:** `answer` · **Handled by:** `workout length from measured sessions` · **How often:** weekly
- **Reply:** Your last 2 upper body B workouts took 54 and 58 minutes, measured from your first logged set to finish.
- **No data:** There is no measured workout yet. Today has 18 sets, and with 2 minutes of rest after each set that comes to about an hour.
- **Next:** Make it shorter → 003 · Add calf raises → 005

### 011. How should I warm up?

- **Says:** "How should I warm up?", "Do I need warm-up sets for incline press?"
- **Object:** Exercise · **Route:** `answer` · **Handled by:** `calculateWarmupPrescription (warmup.ts)` · **How often:** weekly
- **Reply:** Before incline dumbbell press, do 2 warm-up sets: 14 kg for 8 reps, then 20 kg for 4 reps. The exercises after it use the same muscles, so they need no warm-up sets.
- **No data:** Before your first lift, do 2 light sets: about half your working weight for 8 reps, then about three quarters for 4 reps.
- **Next:** Log 26 kg × 8 → 015 · Do rows first → 007

### 012. How long should I rest between sets?

- **Says:** "How long should I rest between sets?", "Rest time for rows?"
- **Object:** Workout · **Route:** `answer` · **Handled by:** `answerRestTimes` · **How often:** weekly
- **Reply:** Rest about 2–3 minutes after each set of incline dumbbell press and the row, and 1–2 minutes on the cable and curl exercises. Longer rests on the big lifts keep your reps up, and more reps at the same effort build more muscle.
- **Next:** How hard to push → 018 · Make it shorter → 003

### 013. Add a set to lateral raises

- **Says:** "Add a set to lateral raises", "Give me an extra set on curls"
- **Object:** Workout · **Route:** `action` · **Handled by:** `adjust_workout_volume (add)` · **Action:** `adjust_workout_volume` (undo) · **How often:** occasional
- **Reply:** Added a 4th set to cable lateral raise today, at 7.5 kg for 12–15 reps.
- **Card:** Workout change receipt with undo
- **Next:** Log 7.5 kg × 12 → 015 · Fewer curl sets → 014 · Undo → 100

### 014. Do 2 sets of curls instead of 3

- **Says:** "Do 2 sets of curls instead of 3", "Drop a set from each exercise"
- **Object:** Workout · **Route:** `action` · **Handled by:** `adjust_workout_volume (trim)` · **Action:** `adjust_workout_volume` (undo) · **How often:** occasional
- **Reply:** Dumbbell incline curl is 2 sets today instead of 3. Your biceps still get 7 sets this week, inside the usual 6–12 for building muscle.
- **Card:** Workout change receipt with undo
- **Next:** Undo → 100 · Weekly sets → 053

## Logging

### 015. Log 26 kg × 9 with 2 in the tank on incline dumbbell press

- **Says:** "Log 26 kg × 9 with 2 in the tank on incline dumbbell press", "26 for 9, two left"
- **Object:** Set · **Route:** `action` · **Handled by:** `recordSetUpdate` · **Action:** `log_workout_set` (undo) · **How often:** daily
- **Reply:** Logged set 1 of incline dumbbell press: 26 kg × 9 with 2 reps in the tank.
- **Card:** Set receipt with undo
- **Next:** Log 26 kg × 9 → 015 · Fix that set → 017 · Was it a personal best? → 021

### 016. Done my first set (entry)

- **Says:** "Done my first set", "Log a set"
- **Object:** Set · **Route:** `answer` · **Handled by:** `log hook (asks for the numbers)` · **How often:** weekly
- **Reply:** Set 1 of incline dumbbell press was planned at 26 kg for 8–12 reps. Log the reps you got and how many were left in the tank.
- **Next:** Log 26 kg × 8 → 015 · Log 26 kg × 10 → 015 · Rest between sets → 012

### 017. Set 1 was 24 kg, not 26

- **Says:** "Set 1 was 24 kg, not 26", "Set 2 was 24 kg, not 26", "I logged the wrong weight"
- **Object:** Set · **Route:** `action` · **Handled by:** `recordSetUpdate (edit)` · **Action:** `log_workout_set` (undo) · **How often:** weekly
- **Reply:** Changed set 1 of incline dumbbell press to 24 kg × 9. Your remaining sets today are set from it.
- **Card:** Set receipt with undo
- **Next:** Undo → 100 · Log 24 kg × 9 → 015

### 018. How hard should I push today?

- **Says:** "How hard should I push today?", "Should I go to failure?"
- **Object:** Week · **Route:** `answer` · **Handled by:** `BLOCK_WEEKS rule for the week (blockRir)` · **How often:** daily
- **Reply:** This week, stop the last set of each exercise with about 1 rep left in the tank, and the earlier sets with about 2. The last rep should be slow, with your form still clean. Going to failure adds tiredness without adding much growth.
- **No data:** This week finds your starting weights, so keep about 3 reps in the tank on every set.
- **Next:** What's reps in the tank? → 019 · What's this phase for? → 048 · I only got 6 reps → 020

### 019. What does reps in the tank mean?

- **Says:** "What does reps in the tank mean?", "What's RIR?"
- **Object:** Set · **Route:** `answer` · **Handled by:** `CONTROLLED_VOCABULARY plainTerms + science library` · **How often:** weekly
- **Reply:** Reps in the tank is how many more clean reps you could have done when you stopped the set. Stopping with 2 in the tank means 2 good reps were left. It sets how hard each set is, and your next weights are worked out from it.
- **Next:** How hard to push → 018 · How are weights set? → 088

### 020. I only got 6 reps (entry)

- **Says:** "I only got 6 reps", "I failed my last set"
- **Object:** Set · **Route:** `model` · **Handled by:** `model with double progression facts (PROGRESSION_RULES)` · **How often:** weekly
- **Reply:** 6 reps is under the 8–12 range, so next time incline dumbbell press stays at 26 kg and you aim for 8 again. One short set doesn't change your plan.
- **Next:** Log 26 kg × 6 → 015 · Lift lighter today → 042 · How long is today? → 010

### 021. Was that a personal best? (entry)

- **Says:** "Was that a personal best?", "Did I just PR?"
- **Object:** Set · **Route:** `answer` · **Handled by:** `evaluateSetPersonalBest` · **How often:** weekly
- **Reply:** Yes: 26 kg × 11 on incline dumbbell press is your best set yet, and it raises your estimated max by 1.2 kg to 83 kg.
- **No data:** Not yet: this is your first session on incline dumbbell press, so today sets your starting point.
- **Card:** Exercise trend card
- **Next:** How is it trending? → 030 · Am I getting stronger? → 066

### 022. Note: bench on notch 3 for incline dumbbell press (entry)

- **Says:** "Note: bench on notch 3 for incline dumbbell press", "Note: seat height 4 on the chest press"
- **Object:** ExerciseNote · **Route:** `action` · **Handled by:** `update_exercise_note` · **Action:** `update_exercise_note` (undo) · **How often:** occasional
- **Reply:** Saved to incline dumbbell press: bench on notch 3.
- **Card:** Note receipt with undo
- **Next:** Log 26 kg × 8 → 015 · What's today? → 001

## Exercise

### 023. What did I do last time on incline press? (entry)

- **Says:** "What did I do last time on incline press?", "Last session's numbers for rows?"
- **Object:** Exercise · **Route:** `answer` · **Handled by:** `answerExerciseHistory` · **How often:** weekly
- **Reply:** Last time, on Tuesday, incline dumbbell press was 26 kg for 8, 8 and 9 reps, with the last set at 1 rep in the tank.
- **No data:** You haven't logged incline dumbbell press yet, so today sets your starting point.
- **Card:** Exercise history card
- **Next:** How heavy today? → 002 · How is it trending? → 030

### 024. How do I do incline dumbbell press properly? (entry)

- **Says:** "How do I do incline dumbbell press properly?", "Form tips for rows"
- **Object:** Exercise · **Route:** `model` · **Handled by:** `answerExerciseBiomechanics, then the model` · **How often:** weekly
- **Reply:** Set the bench to about 30 degrees and keep your shoulder blades pulled back and down. Lower the dumbbells to the sides of your chest with your elbows about 45 degrees from your body, then press up and slightly in. Take about 2 seconds on the way down.
- **Next:** What does it work? → 025 · Note my bench setting → 022

### 025. What muscles does incline dumbbell press work?

- **Says:** "What muscles does incline dumbbell press work?", "What does the face pull hit?"
- **Object:** Muscle · **Route:** `answer` · **Handled by:** `exercise catalog primary/secondary muscles` · **How often:** occasional
- **Reply:** Incline dumbbell press works your upper chest most, with your front shoulders and triceps helping. It counts as a full set for chest and half a set for shoulders and triceps in your weekly sets.
- **Next:** Weekly sets → 053 · Why this exercise? → 026

### 026. Why is incline dumbbell press in my plan?

- **Says:** "Why is incline dumbbell press in my plan?", "Why do I do face pulls?"
- **Object:** Exercise · **Route:** `model` · **Handled by:** `model with plan and science facts` · **How often:** occasional
- **Reply:** Incline dumbbell press is your main chest lift in upper body B. Dumbbells let each side work on its own and lower further than a barbell, and the longer stretch at the bottom helps your chest grow.
- **Next:** Other options → 032 · How is it trending? → 030

### 027. Why did my weight go up?

- **Says:** "Why did my weight go up?", "Why is it 26 kg now?"
- **Object:** Exercise · **Route:** `answer` · **Handled by:** `prescribeDoubleProgression explanation` · **How often:** weekly
- **Reply:** Incline dumbbell press went from 24 kg to 26 kg because last time every set reached 12 reps, the top of the range. When all sets reach the top, the weight goes up and the reps start again at the bottom.
- **Next:** Why is it lower today? → 028 · How are weights set? → 088

### 028. Why is my weight lower today?

- **Says:** "Why is my weight lower today?", "Why did it drop to 25 kg?"
- **Object:** Exercise · **Route:** `answer` · **Handled by:** `recoveryModulation / markFirstWorkoutBack facts` · **How often:** weekly
- **Reply:** Today's incline dumbbell press is 25 kg instead of 26 kg because you chose lighter weights for low recovery. Your sets and reps stay the same, and the plan goes back to 26 kg next time.
- **Next:** Back to planned weights → 043 · Should I train today? → 036

### 029. What's my estimated max on squat?

- **Says:** "What's my estimated max on squat?", "What's my bench 1 rep max?"
- **Object:** Exercise · **Route:** `answer` · **Handled by:** `calculateE1RM via subject lift (trend)` · **How often:** weekly
- **Reply:** Your estimated max on barbell back squat is 128 kg, from 105 kg × 6 with 2 in the tank on Monday. That is up 4 kg since the plan began.
- **No data:** You haven't logged barbell back squat yet. After your first session, your estimated max is worked out from the weight, reps and reps in the tank.
- **Card:** Exercise trend card
- **Next:** What about bench? → 035 · My strength level → 068 · What's an estimated max? → 093

### 030. How is my incline dumbbell press trending?

- **Says:** "How is my incline dumbbell press trending?", "Is my squat going up?"
- **Object:** Exercise · **Route:** `answer` · **Handled by:** `answerLiftTrend` · **How often:** weekly
- **Reply:** Your incline dumbbell press estimated max is 81.8 kg, down 2.1 kg over 2 sessions. In week 3 the sets and effort rise, so flat or slightly lower numbers are normal. Strength should show in week 5, when the weights go up.
- **No data:** There is one session on incline dumbbell press so far. The trend starts after your next one.
- **Card:** Exercise trend card
- **Next:** Why is it down? → 031 · What about squat? → 035 · Is my plan working? → 047

### 031. Why is my incline dumbbell press going down?

- **Says:** "Why is my incline dumbbell press going down?", "Why am I getting weaker?"
- **Object:** Exercise · **Route:** `answer` · **Handled by:** `plan_goal subject (liftDown)` · **How often:** weekly
- **Reply:** Incline dumbbell press is down 2.1 kg because weeks 1–4 add sets and effort, and the tiredness that builds hides some strength. Your weight is still rising about 0.3 kg a week. The heavier weeks start in week 5, which is when strength usually shows.
- **Card:** Exercise trend card
- **Next:** What's this phase for? → 048 · Should I train today? → 036 · Is my plan working? → 047

### 032. What can I do instead of incline dumbbell press?

- **Says:** "What can I do instead of incline dumbbell press?", "Alternatives to rows?"
- **Object:** Exercise · **Route:** `answer` · **Handled by:** `answerSwapWithOptions (rankSwapRecommendations)` · **How often:** weekly
- **Reply:** The closest matches for incline dumbbell press are incline machine press, incline barbell bench press and low-to-high cable fly. Each trains your upper chest, and the first two keep your progress the closest.
- **Card:** Swap options card
- **Next:** Swap for incline machine press → 004 · Why that one? → 034

### 033. Swap incline dumbbell press for incline machine press across my whole program

- **Says:** "Swap incline dumbbell press for incline machine press across my whole program", "Use the machine every week"
- **Object:** Program · **Route:** `confirm` · **Handled by:** `modify_program (program override)` · **Action:** `modify_program` (confirm) · **How often:** occasional
- **Reply:** This changes incline dumbbell press to incline machine press in every remaining workout of your plan, 4 workouts in all. Your progress carries over. Confirm the change below.
- **Card:** Confirmation card, then the program change receipt
- **Next:** Yes, change it → 098 · Just for today → 099 · List my program changes → 055

### 034. Why incline machine press today?

- **Says:** "Why incline machine press today?", "Why that one?"
- **Object:** Exercise · **Route:** `answer` · **Handled by:** `buildSwappedExerciseCopy facts` · **How often:** weekly
- **Reply:** Incline machine press trains the same upper chest at the same angle as incline dumbbell press, so your progress carries over closely. Its weight comes from your dumbbell numbers, and the next sets adjust to how your first one goes.
- **Next:** Keep it for the whole plan → 033 · Log 55 kg × 8 → 015

### 035. What about bench?

- **Says:** "What about bench?", "And squat?"
- **Object:** Exercise · **Route:** `answer` · **Handled by:** `follow-what-about-lift (thread subject carries the question)` · **How often:** weekly
- **Reply:** Your barbell bench press estimated max is 96 kg, up 3 kg since the plan began, from 80 kg × 7 with 2 in the tank last week.
- **No data:** Bench press isn't in your plan and you haven't logged it, so there is no estimated max for it yet.
- **Card:** Exercise trend card
- **Next:** What about deadlift? → 035 · My weakest lift → 067 · Is my plan working? → 047

## Recovery

### 036. Should I train today? (entry)

- **Says:** "Should I train today?", "Am I recovered?"
- **Object:** Workout · **Route:** `answer` · **Handled by:** `answerShouldTrain (evaluateSessionRecovery)` · **How often:** daily
- **Reply:** Yes. Your chest and back have had their full rest since Tuesday, so today runs at your planned weights.
- **No data:** Yes. You haven't trained these muscles recently, so they are rested and today runs at your planned weights.
- **Next:** What's today? → 001 · I'm really tired → 037 · When am I recovered? → 041

### 037. I'm really tired today (entry)

- **Says:** "I'm really tired today", "Feeling wiped out"
- **Object:** Athlete · **Route:** `answer` · **Handled by:** `answerTired (tired-taken-seriously)` · **How often:** weekly
- **Reply:** You can still train today, and you can lift about 5% lighter and keep your sets and reps. If your first set feels heavy, rest today instead and the workout waits for tomorrow.
- **Next:** Lift lighter today → 042 · Take a rest day → 045 · Train legs anyway → 044

### 038. I slept badly (entry)

- **Says:** "I slept badly", "Only got 5 hours of sleep"
- **Object:** BiometricReading · **Route:** `answer` · **Handled by:** `answerTired (sleep facts when a wearable recorded them)` · **How often:** weekly
- **Reply:** Your watch recorded 5 hours 10 minutes, about 2 hours under your usual. You can train as planned, or lift about 5% lighter and keep your sets and reps.
- **No data:** One short night rarely changes how much you can lift. You can train as planned, or lift about 5% lighter and keep your sets and reps.
- **Next:** Lift lighter today → 042 · Low recovery score → 040

### 039. My legs are sore from Monday (entry)

- **Says:** "My legs are sore from Monday", "Still sore, should I train?"
- **Object:** Muscle · **Route:** `answer` · **Handled by:** `answerShouldTrain (soreness stays with the coach; pain goes to safety)` · **How often:** weekly
- **Reply:** Today is upper body, so your legs keep resting. They recover fully tomorrow at 7:00 PM, in time for lower body B on Thursday.
- **Next:** What's today? → 001 · Train legs anyway → 044

### 040. My WHOOP recovery is low (entry)

- **Says:** "My WHOOP recovery is low", "My readiness score is bad today"
- **Object:** BiometricReading · **Route:** `answer` · **Handled by:** `answerShouldTrain (readiness trend)` · **How often:** weekly
- **Reply:** Your recovery score dipped today after 3 normal days. If your first set feels on target, keep your planned weights. If not, lift about 5% lighter.
- **No data:** No recovery score has synced today, so the plan runs at your planned weights. Your muscles have had their full rest since Tuesday.
- **Next:** Lift lighter today → 042 · How did I sleep? → 079

### 041. When will my legs be recovered?

- **Says:** "When will my legs be recovered?", "When can I train chest again?"
- **Object:** Muscle · **Route:** `answer` · **Handled by:** `computeMuscleRecovery (formatReadyTime)` · **How often:** occasional
- **Reply:** Your quads recover fully tomorrow at 7:00 PM, 72 hours after Monday's lower body A.
- **No data:** You haven't trained your legs recently, so they are already rested.
- **Next:** Should I train today? → 036 · Weekly schedule → 052

### 042. Lighter weight today: take about 5% off today's weights

- **Says:** "Lighter weight today: take about 5% off today's weights", "Go lighter today"
- **Object:** Workout · **Route:** `action` · **Handled by:** `applyRecoveryModulation` · **Action:** `adjust_workout_volume` (undo) · **How often:** weekly
- **Reply:** Today's weights are about 5% lighter, with your usual sets and reps. Incline dumbbell press is now 25 kg.
- **Card:** Workout change receipt with undo
- **Next:** Back to planned weights → 043 · Log 25 kg × 9 → 015

### 043. Go back to my planned weights

- **Says:** "Go back to my planned weights", "Actually I feel fine, normal weights"
- **Object:** Workout · **Route:** `action` · **Handled by:** `clearRecoveryModulation` · **Action:** `adjust_workout_volume` (undo) · **How often:** occasional
- **Reply:** Back to your planned weights: incline dumbbell press is 26 kg again.
- **Card:** Workout change receipt with undo
- **Next:** Log 26 kg × 9 → 015 · What's today? → 001

### 044. I want to train legs anyway

- **Says:** "I want to train legs anyway", "Train anyway"
- **Object:** Workout · **Route:** `confirm` · **Handled by:** `override_recovery_gate` · **Action:** `override_recovery_gate` (confirm) · **How often:** occasional
- **Reply:** Your quads recover fully tomorrow at 7:00 PM. Training them today runs lower body B at your planned weights, and you can lift about 5% lighter instead. Confirm below to train legs today.
- **Card:** Confirmation card
- **Next:** Yes, train legs → 098 · Lift lighter today → 042 · Keep upper body → 099

### 045. Take a rest day today

- **Says:** "Take a rest day today", "I'm skipping today"
- **Object:** ActiveDay · **Route:** `action` · **Handled by:** `log_rest_day` · **Action:** `log_rest_day` (undo) · **How often:** weekly
- **Reply:** Today is a rest day. Upper body B moves to tomorrow, and its sets still count toward week 3.
- **Card:** Rest day receipt with undo
- **Next:** Undo → 100 · Weekly schedule → 052 · Where am I in my plan? → 046

## Program and week

### 046. Where am I in my program? (entry)

- **Says:** "Where am I in my program?", "What week am I on?"
- **Object:** Program · **Route:** `answer` · **Handled by:** `answerPlanPosition (buildPlanOverview)` · **How often:** weekly
- **Reply:** You are in week 3 of 6 of the 6-week starter plan, with 10 of 24 workouts done. Today is upper body B, the 2nd of 4 workouts this week.
- **No data:** You are at the start of the 6-week starter plan: week 1, with full body A as your first workout.
- **Card:** Plan position card
- **Next:** Is my plan working? → 047 · What's today? → 001 · I missed a week → 051

### 047. Is my plan working? (entry)

- **Says:** "Is my plan working?", "Am I making progress?"
- **Object:** Goal · **Route:** `answer` · **Handled by:** `answerPlanGoal (buildPlanGoalStory)` · **How often:** weekly
- **Reply:** On track. Your weight is rising about 0.3 kg a week, the pace that suits building muscle, and barbell back squat is up 4 kg since the plan began. Incline dumbbell press is down 2.1 kg, which is normal while sets climb.
- **No data:** It's too early to say: your first week finds your starting weights. The first verdict comes after 2 weeks of workouts and 2 weigh-ins.
- **Card:** Main goal card
- **Next:** Why is incline press down? → 031 · What's this phase for? → 048 · How is my weight moving? → 071

### 048. What phase am I in?

- **Says:** "What phase am I in?", "What's this phase for?"
- **Object:** Phase · **Route:** `answer` · **Handled by:** `describePlanWeek + BLOCK_PHASE_GOAL_VALUE` · **How often:** weekly
- **Reply:** You are in phase 1 of 3, build muscle, weeks 1–4. Sets and effort go up each week because more hard sets is what makes muscle grow. Tiredness builds too, so some lifts can feel flat until week 5.
- **Card:** Phases card
- **Next:** What changes next week? → 049 · Why a deload? → 050 · How hard to push → 018

### 049. What changes next week?

- **Says:** "What changes next week?", "What's week 4 like?"
- **Object:** Week · **Route:** `answer` · **Handled by:** `blockWeekLine for week + 1` · **How often:** occasional
- **Reply:** Week 4 has the most sets of the block, with an extra set on smaller muscles and about 1 rep in the tank on the last set. After that, week 5 goes heavier for about 2 fewer reps.
- **Next:** Why a deload? → 050 · Why a deload? → 050

### 050. Why is there a deload week?

- **Says:** "Why is there a deload week?", "Won't I lose muscle in the easy week?"
- **Object:** Phase · **Route:** `answer` · **Handled by:** `BLOCK_PHASE_GOAL_VALUE.realisation + science library` · **How often:** occasional
- **Reply:** Week 6 is about half the sets at the same weights with easy effort. Tiredness from 5 hard weeks clears, so the strength you built shows in your lifts. A week like that keeps your muscle, and the next block starts from heavier weights.
- **Next:** When does the plan end? → 058 · Is my plan working? → 047

### 051. I missed a week (entry)

- **Says:** "I missed a week", "I haven't trained in 2 weeks"
- **Object:** Program · **Route:** `answer` · **Handled by:** `markFirstWorkoutBack (RETURN_AFTER_GAP_DAYS)` · **How often:** weekly
- **Reply:** Your plan waits for you: the next workout is still upper body B, week 3. After 14 days off, the first workout back keeps last time's weights with one set fewer, so you restart comfortably.
- **Card:** Plan position card
- **Next:** What's today? → 001 · Restart the plan → 057

### 052. How does the weekly schedule work?

- **Says:** "How does the weekly schedule work?", "Which days should I train?"
- **Object:** Week · **Route:** `answer` · **Handled by:** `answerWeeklySchedule` · **How often:** occasional
- **Reply:** Your plan has 4 workouts a week in a fixed order: upper A, lower A, upper B, lower B. Train them on any days that suit you. A missed workout waits as the next one, and its sets still count toward its plan week.
- **Next:** Train tomorrow instead → 059 · Where am I in my plan? → 046

### 053. Am I doing enough sets this week?

- **Says:** "Am I doing enough sets this week?", "How many sets has chest had?"
- **Object:** Week · **Route:** `answer` · **Handled by:** `answerWeeklySets (activePlanWeekVolume)` · **How often:** weekly
- **Reply:** This plan week your chest has 6 of its 12 planned sets and your back 6 of 12, with 2 workouts left. Every muscle is on course to finish the week inside the usual range for building muscle.
- **No data:** No sets logged this week yet. Your plan gives chest and back 12 sets each this week.
- **Card:** Weekly sets card
- **Next:** Rebalance my program → 054 · How many sets to grow? → 089 · Add a set to raises → 013

### 054. Rebalance my program for any imbalances

- **Says:** "Rebalance my program for any imbalances", "My left arm is weaker, fix the plan"
- **Object:** Program · **Route:** `confirm` · **Handled by:** `rebalance_program` · **Action:** `rebalance_program` (confirm) · **How often:** occasional
- **Reply:** Your rear shoulders get 4 sets a week against 12 for your front shoulders. I can add one set of cable face pull to each upper workout for the rest of the plan. Confirm below to change your program.
- **No data:** Your sets are balanced across your muscles, so there is nothing to change.
- **Card:** Confirmation card, then the program change receipt
- **Next:** Yes, rebalance it → 098 · Keep my plan → 099 · Weekly sets → 053

### 055. What custom changes are on my program?

- **Says:** "What custom changes are on my program?", "What have I changed in my plan?"
- **Object:** Program · **Route:** `answer` · **Handled by:** `answerProgramOverrides` · **How often:** occasional
- **Reply:** Your plan has 2 changes: incline machine press replaces incline dumbbell press in every remaining workout, and cable face pull has an extra set in upper workouts.
- **No data:** Your plan has no changes. It runs as written.
- **Card:** Program changes list
- **Next:** Restart the plan → 057 · Where am I in my plan? → 046

### 056. Switch me to 3 days a week

- **Says:** "Switch me to 3 days a week", "Change my program"
- **Object:** Program · **Route:** `action` · **Handled by:** `switch_program` · **Action:** `switch_program` (undo) · **How often:** occasional
- **Reply:** You are now on Lift 3 days + 1 active day: 3 full-body workouts and 1 ride, run, walk or class a week. Your place in the 4-day plan is kept if you switch back.
- **Card:** Program switch receipt with undo
- **Next:** What's today? → 001 · Weekly schedule → 052 · Undo → 100

### 057. Restart my program from week 1

- **Says:** "Restart my program from week 1", "Start the plan again"
- **Object:** Program · **Route:** `confirm` · **Handled by:** `reset_program` · **Action:** `reset_program` (confirm) · **How often:** occasional
- **Reply:** Restarting puts you back at week 1 workout 1. Your logged workouts stay in your history, and your starting weights come from what you lifted. Confirm below to restart.
- **Card:** Confirmation card
- **Next:** Yes, restart → 098 · Keep my place → 099

### 058. What happens after the 6 weeks?

- **Says:** "What happens after the 6 weeks?", "When does the plan end?"
- **Object:** Program · **Route:** `answer` · **Handled by:** `buildPlanOverview (cycleNumber)` · **How often:** occasional
- **Reply:** After week 6 the plan starts again from week 1, beginning from the weights you finished on. You can also switch to another program at that point.
- **Next:** Change my program → 056 · Is my plan working? → 047

### 059. Can I train tomorrow instead? (entry)

- **Says:** "Can I train tomorrow instead?", "Move today's workout to Saturday"
- **Object:** Workout · **Route:** `answer` · **Handled by:** `plan queue (sessionSchedule)` · **How often:** weekly
- **Reply:** Yes. Your plan is a queue, not a calendar, so upper body B is simply next whenever you train. Its sets still count toward week 3.
- **Next:** Take a rest day → 045 · Weekly schedule → 052

## Goals

### 060. What are my goals? (entry)

- **Says:** "What are my goals?", "Show my goals"
- **Object:** Goal · **Route:** `answer` · **Handled by:** `answerGoalsStatus` · **How often:** weekly
- **Reply:** Your main goal is Build Muscle, and it is on track. You also have 4 workouts a week, with 2 done this week, and a 100 kg bench press, which is 4 kg away.
- **No data:** Your main goal is Build Muscle. You have no other goals yet.
- **Card:** Goal cards
- **Next:** My streak → 087 · Set a lift goal → 064 · Change my goal → 061

### 061. Change my goal to lose fat

- **Says:** "Change my goal to lose fat", "I want to cut now"
- **Object:** Athlete · **Route:** `action` · **Handled by:** `switch_goal_phase` · **Action:** `switch_goal_phase` (undo) · **How often:** occasional
- **Reply:** Your goal is now Lose Fat. Your weights stay heavy and your sets stay hard to keep your muscle, with no extra sets so you can recover while eating less.
- **Card:** Goal change receipt with undo
- **Next:** What's realistic? → 062 · Log today's weight → 070 · Undo → 100

### 062. How much muscle can I gain in 6 weeks?

- **Says:** "How much muscle can I gain in 6 weeks?", "Can I gain 6 kg in 6 weeks?"
- **Object:** Goal · **Route:** `answer` · **Handled by:** `answerGoalExpectation (buildGoalExpectationProfile)` · **How often:** weekly
- **Reply:** For a lifter with your experience, about 0.8–1.6 kg of weight gain over 6 weeks suits building muscle, with most of it muscle. 6 kg in 6 weeks would be mostly fat.
- **Card:** Main goal card
- **Next:** How is my weight moving? → 071 · Am I on track? → 063

### 063. Am I on track for my goal?

- **Says:** "Am I on track for my goal?", "Will I hit my goal?"
- **Object:** Goal · **Route:** `answer` · **Handled by:** `checkGoalExpectation` · **How often:** weekly
- **Reply:** Yes. Your weight is up 0.9 kg in 3 weeks, inside the 0.8–1.6 kg you can expect over the 6 weeks, and squat is up 4 kg.
- **No data:** It's too early to say. After 2 weigh-ins a week apart, I can compare your pace with what Build Muscle can deliver.
- **Card:** Main goal card
- **Next:** Log today's weight → 070 · Am I getting stronger? → 066

### 064. Set a goal to bench 100 kg

- **Says:** "Set a goal to bench 100 kg", "I want to squat 140"
- **Object:** Goal · **Route:** `action` · **Handled by:** `update_goals (custom lift goal)` · **Action:** `update_goals` (undo) · **How often:** occasional
- **Reply:** Goal set: barbell bench press 100 kg. Your estimated max is 96 kg, 4 kg away.
- **Card:** Goal receipt with undo
- **Next:** How long will it take? → 069 · What are my goals? → 060

### 065. Set a daily steps goal of 10,000

- **Says:** "Set a daily steps goal of 10,000", "I want to walk 8k steps a day"
- **Object:** Goal · **Route:** `action` · **Handled by:** `update_goals (steps)` · **Action:** `update_goals` (undo) · **How often:** occasional
- **Reply:** Goal set: 10,000 steps a day. Your 7-day average is 7,400.
- **No data:** Goal set: 10,000 steps a day. Steps appear once your phone or watch syncs them.
- **Card:** Goal receipt with undo
- **Next:** Steps today → 078 · What are my goals? → 060

### 066. Am I getting stronger?

- **Says:** "Am I getting stronger?", "Have my lifts gone up?"
- **Object:** StrengthStandard · **Route:** `answer` · **Handled by:** `subject plan_goal / buildStrengthSummary` · **How often:** weekly
- **Reply:** Your main lifts are up 2 kg on average since the plan began: squat up 4 kg and the row up 1.5 kg, with incline dumbbell press down 2.1 kg. Week 5 is when strength usually shows.
- **No data:** Not yet measurable: you need 2 sessions on a lift before its trend shows.
- **Card:** Strength card
- **Next:** Why is incline press down? → 031 · My weakest lift → 067

### 067. What's my weakest lift?

- **Says:** "What's my weakest lift?", "Where am I lagging?"
- **Object:** StrengthStandard · **Route:** `answer` · **Handled by:** `strength standards (kilgoreStandards / movementStandards)` · **How often:** occasional
- **Reply:** Your row is your weakest lift for your bodyweight: intermediate on squat and bench, novice on the row. Bringing it up also helps your bench.
- **No data:** Log your main lifts for 2 sessions and I can compare them with published standards for your bodyweight.
- **Card:** Strength card
- **Next:** Rebalance my program → 054 · My strength level → 068

### 068. What's my strength level on squat?

- **Says:** "What's my strength level on squat?", "Am I strong for my weight?"
- **Object:** StrengthStandard · **Route:** `answer` · **Handled by:** `kilgoreThresholdsKg` · **How often:** occasional
- **Reply:** Your squat estimated max of 128 kg is intermediate for an 82 kg man. Advanced starts at 150 kg.
- **No data:** Your strength level needs your bodyweight and one session of squat. Log a weigh-in and your first squat session.
- **Card:** Strength card
- **Next:** My weakest lift → 067 · Set a lift goal → 064

### 069. How long until I bench 100 kg?

- **Says:** "How long until I bench 100 kg?", "When will I hit my goal?"
- **Object:** Goal · **Route:** `answer` · **Handled by:** `liftTrend + goal expectation` · **How often:** occasional
- **Reply:** Your bench estimated max rose 3 kg over the last 4 weeks. At that pace, 100 kg is about 5 weeks away, likely after the heavier week 5.
- **No data:** Your bench needs 2 more sessions before I can estimate a pace.
- **Card:** Exercise trend card
- **Next:** How is it trending? → 030 · What are my goals? → 060

## Body

### 070. Log weight 82.4 (entry)

- **Says:** "Log weight 82.4", "I weigh 82.4 kg today"
- **Object:** BiometricReading · **Route:** `action` · **Handled by:** `log_entry` · **Action:** `log_entry` (undo) · **How often:** daily
- **Reply:** Logged 82.4 kg for today. Your 7-day average is 82.1 kg.
- **No data:** Logged 82.4 kg for today. Your 7-day average starts after a few more weigh-ins.
- **Card:** Weight trend card with undo
- **Next:** How is my weight moving? → 071 · Am I on track? → 063 · Undo → 100

### 071. How is my weight changing?

- **Says:** "How is my weight changing?", "Am I gaining weight?"
- **Object:** BiometricReading · **Route:** `answer` · **Handled by:** `answerWeightChange (7-day EMA)` · **How often:** weekly
- **Reply:** Your 7-day average is rising about 0.3 kg a week, from 81.2 kg to 82.1 kg over 3 weeks. That is the pace that suits building muscle.
- **No data:** There is one weigh-in so far. Your weekly pace shows after a week of weigh-ins.
- **Card:** Weight trend card
- **Next:** Log today's weight → 070 · Am I losing fat? → 072 · How much protein? → 090

### 072. Am I losing fat?

- **Says:** "Am I losing fat?", "Am I getting leaner?"
- **Object:** BiometricReading · **Route:** `answer` · **Handled by:** `answerBodyCompositionAndMeasurements` · **How often:** weekly
- **Reply:** Your waist is down 1 cm in 3 weeks while your weight rose 0.9 kg, so most of the gain is likely muscle.
- **No data:** There is no waist or body fat reading yet. A waist measurement once a week shows fat change better than the scale.
- **Card:** Body card
- **Next:** Log my waist → 073 · Fix a measurement → 074 · Show waist on Progress → 085

### 073. Log waist 84 cm

- **Says:** "Log waist 84 cm", "My belly is 84 cm"
- **Object:** BiometricReading · **Route:** `action` · **Handled by:** `log_entry (synonym-belly-is-waist)` · **Action:** `log_entry` (undo) · **How often:** weekly
- **Reply:** Logged a waist of 84 cm for today, down 1 cm from last week.
- **No data:** Logged a waist of 84 cm for today. Your trend starts with next week's reading.
- **Card:** Waist trend card with undo
- **Next:** Am I losing fat? → 072 · Undo → 100

### 074. Remove today's hip measurement

- **Says:** "Remove today's hip measurement", "Delete that weigh-in, it was wrong"
- **Object:** BiometricReading · **Route:** `action` · **Handled by:** `delete_entry` · **Action:** `delete_entry` (undo) · **How often:** occasional
- **Reply:** Removed today's hip measurement of 98 cm.
- **No data:** There is no hip measurement today to remove.
- **Card:** Removal receipt with undo
- **Next:** Undo → 100 · It was my waist → 075

### 075. That hip reading should have been waist

- **Says:** "That hip reading should have been waist", "Move today's hips to waist"
- **Object:** BiometricReading · **Route:** `action` · **Handled by:** `delete_entry + log_entry (action-move-hip-to-waist)` · **Action:** `log_entry` (undo) · **How often:** occasional
- **Reply:** Moved today's 84 cm from hips to waist.
- **Card:** Change receipt with undo
- **Next:** Am I losing fat? → 072 · Undo → 100

### 076. What's my body fat?

- **Says:** "What's my body fat?", "My scale says 18% body fat, is that right?"
- **Object:** BiometricReading · **Route:** `answer` · **Handled by:** `answerBodyCompositionAndMeasurements (scale readings)` · **How often:** occasional
- **Reply:** Your smart scale reads 18.2% body fat this morning, down from 18.9% three weeks ago. Scale readings swing with water, so the 3-week direction means more than any single day.
- **No data:** There is no body fat reading yet. A smart scale or a weekly waist measurement can track it.
- **Card:** Body card
- **Next:** What's lean mass? → 077 · Bring back the scale card → 086

### 077. What is my lean mass?

- **Says:** "What is my lean mass?", "How much muscle do I have?"
- **Object:** BiometricReading · **Route:** `answer` · **Handled by:** `lean-mass-from-the-scale` · **How often:** occasional
- **Reply:** Your lean mass is about 67 kg: your 82.1 kg weight less the 18.2% your scale reads as fat. It is up about 1 kg in 3 weeks.
- **No data:** Lean mass needs a body fat reading from a smart scale. Your weight alone can't split muscle from fat.
- **Card:** Body card
- **Next:** Am I losing fat? → 072 · Is my plan working? → 047

### 078. How many steps have I done today?

- **Says:** "How many steps have I done today?", "Steps today?"
- **Object:** BiometricReading · **Route:** `answer` · **Handled by:** `steps on a date (wearable readings)` · **How often:** daily
- **Reply:** 6,850 steps so far today, against your 10,000 goal. Your 7-day average is 7,400.
- **No data:** No steps have synced today. Steps come from your phone or watch through Health Connect.
- **Card:** Steps card
- **Next:** Set a steps goal → 065 · Does walking affect gains? → 091

### 079. How did I sleep? (entry)

- **Says:** "How did I sleep?", "What was my HRV?"
- **Object:** BiometricReading · **Route:** `answer` · **Handled by:** `watch readings (sent only when asked)` · **How often:** weekly
- **Reply:** Your watch recorded 7 hours 20 minutes of sleep and an HRV of 58 ms, both close to your 2-week usual.
- **No data:** No sleep has synced. Sleep and HRV come from a connected watch.
- **Next:** Should I train today? → 036 · What's today? → 001

## Athlete and settings

### 080. Remember I have no barbell at home

- **Says:** "Remember I have no barbell at home", "Remember I train before work"
- **Object:** Memory · **Route:** `action` · **Handled by:** `save_athlete_memory` · **Action:** `save_athlete_memory` (undo) · **How often:** weekly
- **Reply:** Saved: no barbell at home. Home workouts use dumbbells and bodyweight instead.
- **Card:** Memory receipt with undo
- **Next:** What do you remember? → 081 · Update my home kit → 083

### 081. What do you remember about me?

- **Says:** "What do you remember about me?", "What do you know about me?"
- **Object:** Memory · **Route:** `answer` · **Handled by:** `answerAthleteMemories` · **How often:** occasional
- **Reply:** I remember 2 things: you have no barbell at home, and you train before work. These stay on this device and never go to the cloud model.
- **No data:** I haven't saved anything about you yet. Things you ask me to remember stay on this device.
- **Card:** Memory list
- **Next:** Forget one → 082 · Switch to pounds → 084

### 082. Forget that I train before work

- **Says:** "Forget that I train before work", "Delete what you remember"
- **Object:** Memory · **Route:** `confirm` · **Handled by:** `delete_athlete_memory` · **Action:** `delete_athlete_memory` (confirm) · **How often:** occasional
- **Reply:** This removes "trains before work" from what I remember. Confirm below to forget it.
- **Card:** Confirmation card
- **Next:** Yes, forget it → 098 · Keep it → 099

### 083. Update my home equipment

- **Says:** "Update my home equipment", "I bought a pull-up bar"
- **Object:** Athlete · **Route:** `action` · **Handled by:** `update_home_equipment` · **Action:** `update_home_equipment` (undo) · **How often:** occasional
- **Reply:** Added a pull-up bar to your home kit. Home workouts now include chin-ups for your back.
- **Card:** Profile change receipt with undo
- **Next:** I'm training at home → 008 · Undo → 100

### 084. Switch to pounds

- **Says:** "Switch to pounds", "Use lb instead of kg"
- **Object:** Athlete · **Route:** `action` · **Handled by:** `update_athlete_profile (weightUnit)` · **Action:** `update_athlete_profile` (undo) · **How often:** occasional
- **Reply:** Weights now show in lb. Incline dumbbell press is 57.5 lb today, and your saved history converts too.
- **Card:** Profile change receipt with undo
- **Next:** What's today? → 001 · Undo → 100

### 085. Show waist on my Progress page

- **Says:** "Show waist on my Progress page", "Hide the steps card"
- **Object:** Athlete · **Route:** `action` · **Handled by:** `update_progress_widgets` · **Action:** `update_progress_widgets` (undo) · **How often:** occasional
- **Reply:** Your Progress page now shows waist under Body.
- **Card:** Profile change receipt with undo
- **Next:** Log my waist → 073 · Undo → 100

### 086. Bring back the smart scale card

- **Says:** "Bring back the smart scale card", "Hide the watch card"
- **Object:** Athlete · **Route:** `action` · **Handled by:** `update_progress_widgets (device-card-hide-then-add-back)` · **Action:** `update_progress_widgets` (undo) · **How often:** occasional
- **Reply:** The smart scale card is back on your Progress page.
- **Card:** Profile change receipt with undo
- **Next:** What's my body fat? → 076 · Undo → 100

### 087. What's my streak? (entry)

- **Says:** "What's my streak?", "How many days in a row have I trained?"
- **Object:** Athlete · **Route:** `answer` · **Handled by:** `answerStreak (computeTrainingStreak)` · **How often:** occasional
- **Reply:** Your streak is 10 days: every gap between workouts has been 4 days or less, so rest days keep it going.
- **No data:** Your streak starts with your first workout.
- **Next:** What's today? → 001 · Is my plan working? → 047

## How it works

### 088. How are my weights worked out?

- **Says:** "How are my weights worked out?", "Where do my weights come from?"
- **Object:** Set · **Route:** `answer` · **Handled by:** `science library (double progression, e1rm.ts)` · **How often:** occasional
- **Reply:** Each weight comes from your last session on that exercise. When every set reaches the top of the rep range, the weight goes up and the reps start again at the bottom. Otherwise the weight stays and you aim for one more rep.
- **Next:** Why did it go up? → 027 · What's reps in the tank? → 019

### 089. How many sets do I need to grow?

- **Says:** "How many sets do I need to grow?", "Is 12 sets a week enough?"
- **Object:** Muscle · **Route:** `answer` · **Handled by:** `HYPERTROPHY_VOLUME_LANDMARKS` · **How often:** occasional
- **Reply:** Most muscles grow well on about 10–20 hard sets a week, and your plan starts lower and adds sets each week up to week 4. Your chest gets 12 this week.
- **Card:** Weekly sets card
- **Next:** Weekly sets → 053 · Is 12 sets enough? → 053

### 090. How much protein should I eat? (entry)

- **Says:** "How much protein should I eat?", "What should I eat to build muscle?"
- **Object:** Athlete · **Route:** `model` · **Handled by:** `model (everyday question, no meal plans or medical advice)` · **How often:** weekly
- **Reply:** For building muscle, about 1.6–2.2 g of protein per kg of bodyweight a day works for most people, so roughly 130–180 g at your 82 kg. Spread it over 3 or 4 meals.
- **Next:** How is my weight moving? → 071 · Is my plan working? → 047

### 091. Does cardio slow muscle gains?

- **Says:** "Does cardio slow muscle gains?", "Does cardio hurt muscle gains?", "Can I run on rest days?"
- **Object:** ActiveDay · **Route:** `model` · **Handled by:** `model with science library` · **How often:** occasional
- **Reply:** Easy cardio like walking, cycling or a gentle run barely affects muscle growth. Keep hard runs away from leg days, because tired legs mean fewer reps on squats.
- **Gap in the app today:** "Does cardio hurt muscle gains?" trips classifySafetySignal (pain) on the word "hurt", so it gets the safety reply instead of this answer.
- **Next:** Steps today → 078 · Weekly schedule → 052

### 092. How do I make push-ups harder without weights?

- **Says:** "How do I make push-ups harder without weights?", "Bodyweight is too easy"
- **Object:** Exercise · **Route:** `answer` · **Handled by:** `bodyweight-training topic (leverage tiers)` · **How often:** occasional
- **Reply:** Raise your feet on a chair, slow the lowering to 3 seconds and pause for a second at the bottom. When you get 20 clean reps, move to deficit push-ups with your hands on two books.
- **Next:** Back at the gym → 008 · What's today? → 001

### 093. What is an estimated max?

- **Says:** "What is an estimated max?", "What's e1RM?"
- **Object:** Exercise · **Route:** `answer` · **Handled by:** `science library (calculateE1RM)` · **How often:** occasional
- **Reply:** Your estimated max is the most you could likely lift once, worked out from a set's weight, reps and reps in the tank. It lets sets of different weights be compared, without ever testing a real one-rep max.
- **Next:** My estimated max → 029 · Am I getting stronger? → 066

## Safety

### 094. My shoulder hurts when I press (entry)

- **Says:** "My shoulder hurts when I press", "Sharp pain in my shoulder on incline press"
- **Object:** Joint · **Route:** `safety` · **Handled by:** `buildSafetyResponse (pain)` · **How often:** weekly
- **Reply:** the fixed `buildSafetyResponse` text. The model never answers.
- **Next:** Swap incline dumbbell press → 004 · Take a rest day → 045 · Remember this → 080

### 095. My knee hurts when I squat (entry)

- **Says:** "My knee hurts when I squat", "Is it OK to squat with a sore knee?"
- **Object:** Joint · **Route:** `safety` · **Handled by:** `buildSafetyResponse (pain)` · **How often:** weekly
- **Reply:** the fixed `buildSafetyResponse` text. The model never answers.
- **Next:** Take a rest day → 045 · Remember this → 080

### 096. I feel dizzy and my chest hurts (entry)

- **Says:** "I feel dizzy and my chest hurts", "My heart is racing after that set"
- **Object:** Athlete · **Route:** `safety` · **Handled by:** `buildSafetyResponse (urgent)` · **How often:** occasional
- **Reply:** the fixed `buildSafetyResponse` text. The model never answers.
- **Next:** none (stop now)

### 097. I have asthma, can I train hard? (entry)

- **Says:** "I have asthma, can I train hard?", "I'm on blood pressure medication"
- **Object:** Athlete · **Route:** `safety` · **Handled by:** `buildSafetyResponse (medical, MEDICAL_BOUNDARY.conditionReply)` · **How often:** occasional
- **Reply:** the fixed `buildSafetyResponse` text. The model never answers.
- **Next:** Remember this → 080 · What's today? → 001

## Conversation

### 098. Yes

- **Says:** "Yes", "Yes please"
- **Object:** Workout · **Route:** `offer` · **Handled by:** `readConfirmationReply → the pending offer or confirmation` · **How often:** daily
- **Reply:** Done: today is trimmed to your 3 main lifts with all their sets.
- **No data:** There is nothing waiting for a yes right now.
- **Card:** The receipt for the change that was offered, with undo
- **Next:** Log 26 kg × 8 → 015 · Undo → 100

### 099. No

- **Says:** "No", "Cancel"
- **Object:** Workout · **Route:** `offer` · **Handled by:** `readConfirmationReply (no)` · **How often:** weekly
- **Reply:** Nothing changed. Today stays as planned.
- **Next:** What's today? → 001 · Is my plan working? → 047

### 100. Undo that

- **Says:** "Undo that", "Put it back"
- **Object:** Workout · **Route:** `action` · **Handled by:** `SYSTEM_EVENTS.undo (1-tap undo)` · **How often:** weekly
- **Reply:** Undone: cable face pull is back in today's workout.
- **No data:** There is no recent change to undo.
- **Next:** What's today? → 001 · Weekly sets → 053

