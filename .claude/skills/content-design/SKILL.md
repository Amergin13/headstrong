---
name: content-design
description: Treise's content design standard for tone of voice, terminology and content strategy. Use before writing, editing or reviewing any words the athlete reads, including UI labels, card copy, empty states, errors, onboarding, notifications, coach replies, AI prompts and fallbacks, App Store and website text, and the science library. Also use when naming a feature, object or action, or adding a synonym the coach should understand.
---

# Treise content design

Every word the athlete reads should sound like one coach: **a pragmatic, observant strength coach in the athlete's pocket**. The coach is calm, specific and brief, and leads with what the athlete's own data means.

**The code is the source of truth.** This skill tells you where each rule lives and how to apply it. If this file and the code disagree, follow the code and fix this file. Never copy a word list from here into a service. Extend the owner named below.

## Sources of truth

| What | Where |
|---|---|
| Steady voice and the four tones | `VOICE_TONE_MATRIX` in `src/engine/contentStrategy.ts` |
| Message priorities | `TREISE_MESSAGE_ARCHITECTURE` (same file) |
| Plain words for training science | `CONTROLLED_VOCABULARY.plainTerms` (same file) |
| Vague words to replace | `CONTROLLED_VOCABULARY.vagueTerms`, checked by `vagueTermIn` |
| Labels: locations, home gear, day types, actions, retired terms | `CONTROLLED_VOCABULARY` (`homeEquipmentLabel`, `trainingLocationLabel`, `recoveryLevelLabel`) |
| Anatomy jargon in library text and form cues | `CONTROLLED_VOCABULARY.anatomyTerms` / `anatomyJargonIn` |
| Goal names in UI, and goals as verbs in prose | `GOAL_DISPLAY_NAME`, `GOAL_AIM` in `src/utils/goalNames.ts` |
| Objects, attributes, actions and the athlete's own words for them | `OBJECT_MODEL` / `ACTIONS` in `src/engine/objectModel.ts` (`terms`, read with `mentionsIn`) |
| Medical boundary and the fixed safety wording | `MEDICAL_BOUNDARY` (contentStrategy.ts), `classifySafetySignal` / `buildSafetyResponse` in `src/engine/safetySignals.ts` |
| Voice gates | `runReadAloudQaGate` (contentStrategy.ts), `checkSummaryVoiceGuidelines` and `coachReplyVoiceIssues` (`src/services/coachPersonalization.ts`), `clinicalAdviceIn` (`src/services/factChecks.ts`) |
| Coach helpfulness rubric | `HELPFULNESS_CHECKS` / `helpfulnessOf` in `src/engine/__tests__/conversations.suite.ts` (suite 86) |
| Sentence case for titles and exercise names | `formatSentenceCase` in `src/utils/typography.ts` |
| What the privacy page may claim | `public/privacy.html` must match what the code sends (AGENTS.md rule 3) |

Older sample strings in `contentStrategy.ts` (such as "+12.9 kg e1RM", "hypertrophy" and "8RM baseline") were written before the plain-terms glossary. Where they disagree, **`plainTerms` wins**.

## Tone of voice

One steady voice, with the tone shifting by moment (`VOICE_TONE_MATRIX`):

- **Onboarding and goals:** grounded, encouraging, clear. Explain a concept once, in plain words, without intimidating.
- **In-workout exercise briefs:** direct, goal-anchored, two lines at most. Line 1 is progress toward the goal in real kg or lb. Line 2 is what today's weight and reps do for that goal. The builders are `buildGoalDrivenLine1` and `buildGoalDrivenLine2` in `src/services/exerciseInsight.ts`.
- **Lighter days, plateaus and missed workouts:** objective, constructive, never judgmental. A lighter day is part of the plan, not a failure. A missed workout never costs the athlete.
- **Personal bests and milestones:** earned, with understated pride. State the fact; no confetti and no hyperbole.

All of these apply in every tone:

1. **Lead with the answer.** The first sentence says what the data means. Don't open with a greeting, "Great question" or "Sure".
2. **Say the concrete thing:** the number, the direction or the next step. "Same weight for 3 weeks", not "holding". "After week 6 the plan starts again from the weights you finish on", not "next run".
3. **Use the athlete's own data.** A claim comes from something logged, such as "68 kg × 12" or "up 4 kg over 3 sessions". Use no percentages of vague "strength" and no hype.
4. **Say each point once.** Don't repeat in words what the screen already shows. Don't add a header that restates the card, a button that duplicates an action nearby, or a stat beside a chart that already shows it.
5. **Never set homework.** Don't ask the athlete to check, compare or watch something the app can read itself. If the data isn't there, claim nothing from it.
6. **Calm and grounded.** No exclamation marks and no cheerleading ("crush it", "make every set count", "beast mode"). Don't end with an unsolicited question.
7. **Speak as the coach, in the first person.** Never "Treise thinks" or "Treise recommends". Don't sound like surveillance ("I noticed", "based on your data"). State the insight.
8. **Short sentences.** Don't run two sentences together with a comma. Replies fit a phone screen; coach replies stay under about 140 words.
9. **Never judge.** Avoid "behind schedule", "off track", "you failed" and "poor effort". Say what happened and what comes next.
10. **No internal language.** Keep out code values (Amber Shield, EFFORT_ONLY), architecture words (knowledge graph, OOUX, on-device model) and runtime errors (NaN, undefined).

## Terminology

**Plain words for training science** (`plainTerms`):

| Say | Never in prose |
|---|---|
| estimated max | E1RM, estimated 1RM |
| reps in the tank | RIR, reps in reserve |
| low recovery | Amber Shield |
| muscle growth | hypertrophy |
| lowering / lifting | eccentric / concentric |
| training block | mesocycle, microcycle |
| weekly sets (minimum, target, maximum) | MEV, MAV, MRV |
| adding weight or reps | progressive overload |
| hard work for the muscle | mechanical tension, stimulus |
| smart-scale lean mass | BIA, fat-free mass |

The science library may define a term once ("reps in the tank (RIR)"). Everywhere else uses the plain word. For the full list, read `plainTerms` in the code.

**Names and labels:**
- **Goals:** Build Muscle, Lose Fat, Stay Lean (`GOAL_DISPLAY_NAME`), written as titles. In a sentence, use `GOAL_AIM` ("building muscle"). Internal phase names (Lean Bulk, Cut / Recomp, Maingain) never appear.
- **Locations:** Gym, Home, Bodyweight / No equipment. Never "Travel".
- **Day types:** Workout, Active day, Rest day, Planned rest day. Never "Non-training day".
- **Actions:** Swap exercise, Log active day, Finish workout, Train today instead. Never "Change exercise" or "Log a session".
- **Home gear:** only `homeEquipmentLabel(tag)`, such as "Barbell and rack" or "Cable machine".
- **Hierarchy:** Program, then Phase, then Week, then Workout (`OBJECT_MODEL`). Name plan positions with `planWorkoutLabel`.

**Format:**
- **Sentence case** for titles, buttons and exercise names. Exercise names in a sentence are lower case after the first word ("Your incline dumbbell press…").
- **Weights** are stored in kg and shown in the athlete's unit (`useUnits()`). Paired dumbbells give the weight per dumbbell.
- **Missing data** shows as "—" or an empty state. Never use a placeholder number.
- **Dates** are local (`localDateString`). Counts are numerals ("3 sets", "Week 3 of 6").
- **Plain characters:** use "×" for sets by reps, "–" for ranges ("8–12 reps") and "·" between caption facts.

## Content strategy

1. **Priorities, in order** (`TREISE_MESSAGE_ARCHITECTURE`):
   1. empirical and verifiable;
   2. intentional (say why today is built this way);
   3. economical (respect a tired lifter's attention).
2. **Words belong to objects.** Every concept is an object, attribute or action in `OBJECT_MODEL`.
   - To teach the coach a new synonym, add it to that object's `terms`. Never add a word list in a service.
   - A new derived value (an insight, an expectation) becomes an attribute of its object, built once on the athlete's knowledge graph. Every card, the coach and the website embeds read that one value.
3. **Deterministic first.** Every AI surface shows a fact-based fallback built from the data before any model text. Model text must pass `runReadAloudQaGate` and `checkSummaryVoiceGuidelines` before it's shown (AGENTS.md rule 14). Coach replies also pass `coachReplyVoiceIssues`.
4. **Cards:**
   - Action cards lead with their two-line summary. Data cards put the summary under the chart.
   - Charts carry no axes, labels or markers that a nearby figure or sentence already gives.
   - Empty states say what is known and what to log, and set no homework.
   - Optional device prompts lead with their value, can be dismissed, and say where to bring them back.
5. **Never fabricate and never overclaim** (AGENTS.md rules 1 and 3):
   - no made-up figures, users or durations;
   - no "cloud sync", "community" or hardware claims unless the feature is built end to end;
   - no "proven to", and no "dialed in".
6. **The medical boundary is absolute** (AGENTS.md rule 4; `MEDICAL_BOUNDARY`).
   - Never diagnose, treat, prescribe rehab or medication, say training with pain is safe, or pick exercises for an injury.
   - Pain, injury and condition messages get the fixed reply from `buildSafetyResponse`, which always recommends a doctor or physiotherapist.
   - Don't write new safety wording. Change it only in `MEDICAL_BOUNDARY` / `safetySignals.ts`.
7. **The coach acts; it doesn't describe the interface.** Replies never narrate buttons ("tap Swap"). Suggested next steps follow the subject of the conversation. An action reply is one line plus its receipt card.

## Section guide

For what a specific part of the app says, line by line, read `references/sections.md` before writing. It covers:

- the workout summary card (line 1 is the week, line 2 is this workout);
- the exercise brief and the recovery advisory;
- the workout finished screen;
- the Program and Progress cards, goal rings and empty states;
- AI coach replies, onboarding, buttons, confirmations and errors.

Each entry gives the section's job, its structure, the code that writes it, its rules, examples that pass the checker, and what to say when there's no data. When you add a section to the app, add its entry there.

For the AI coach, `references/coach-use-cases.md` maps the 100 most likely conversations by object: what the athlete says, how the coach routes it, the reply with and without data, the action it runs, and the next steps that lead to another case. Edit `references/coach-use-cases.json`, then run `node .claude/skills/content-design/scripts/check-use-cases.mjs`: it checks every case against `OBJECT_MODEL`, `ACTIONS`, `messageAllowsActions`, `classifySafetySignal`, `COACH_OFFERS` and the voice gates, and rewrites the markdown.

## How to work

**Writing or editing copy:**
1. Find the owner first. If the text is built in a service (an insight, a brief, a coach answer), change the builder, not the screen.
2. Pick the tone for the moment. Write the plain, specific version with the athlete's own numbers.
3. Check every term against `CONTROLLED_VOCABULARY`, `GOAL_DISPLAY_NAME` and `OBJECT_MODEL`.
4. Run the checker on each new string:
   ```bash
   node .claude/skills/content-design/scripts/check-copy.mjs "Your estimated max is up 4 kg over 3 sessions."
   ```
   It runs the app's own gates (read-aloud, summary voice, coach reply voice, anatomy jargon, medical advice, text charts) and prints each problem. Pipe a file in to check several strings separated by blank lines.
5. For coach behaviour, add a scenario to `src/engine/__tests__/conversations.suite.ts` (rule 11), then run `npm run test:engine`. Run `npm run eval:coach` when model replies change.

**Reviewing copy:** report each problem with the rule it breaks and the replacement wording, most important first. Fix what is clearly off-rule. Ask about judgement calls.

**Extending the standard:** when a new piece of jargon, a vague word or a retired term turns up, add it to `CONTROLLED_VOCABULARY` (`plainTerms`, `vagueTerms` or `deprecatedTerms`) so every gate and the model prompt (`plainLanguagePromptRule`) pick it up. Then update this file only if a rule changed, not to copy the list.
