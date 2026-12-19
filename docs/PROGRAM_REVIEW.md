# Program and progression review

Written 2026-12-19, before going to market. It covers Treise's own programs, imported programs, and athletes who train 2, 3 or 4 days a week. Numbers come from the app's own code, run on its own plans: `npm run audit:programs` writes the volume tables to `docs/quality/program-audit.md`. The units of work it calls for are H1-21, H1-22 and H1-23 in `docs/RELEASE_PLAN.md`, plus one item in H1-08.

## The short answer

- **The 3-day and 4-day programs are sound for new lifters.** Every muscle lands inside the new-lifter weekly range, workouts take 45–60 minutes in full weeks, and the block (four building weeks, a heavy week, a deload) follows the evidence written in `starterPlan.ts`.
- **Progression is sound.** In a 13-week simulation the weight Treise sets kept pace with a lifter's true strength on every day count and for new and intermediate lifters (details below). Double progression, the heavy week's weight jump and the deload all behave as written.
- **2-day athletes are short-changed.** They get the 4-session program spread over 2 days: about 5–6 hard sets per muscle a week, below the new-lifter range for back, side and rear shoulders, and the "6-week" block takes them 9 calendar weeks.
- **Lifters who aren't new get a beginner's dose.** Everyone gets the same starter program. For an intermediate lifter it sits below the app's own weekly range on 9–10 muscles, and the app says so on the muscle screen ("On program… The usual range at your experience is 14–22").
- **After 6 weeks the same block starts again.** Weights carry over, but the exercises, sets and structure stay the same. Nothing moves a lifter on.
- **Imported programs keep their exercises but lose their method.** Effort and percentage columns (RPE, RIR, %1RM) aren't read, every set becomes "about 2 reps in the tank", one-week sheets repeat flat for 6 weeks with no deload, and nothing checks the sheet against the athlete's days or the weekly ranges.
- **Must fix before market (privacy):** the owner's own 2017 training spreadsheet, including bodyweight and body measurements, is in this public repository and in the JavaScript every visitor downloads (`PHASE_1_BT_SPREADSHEET_CSV` in `spreadsheetProgramImport.ts`). The owner-only 24-workout program is also in every visitor's download, although only one account can open it.

## How each number of days is served today

Onboarding asks "Which days can you train?" (2 or more, or "It varies"). `planTypeForTrainingDays` picks the program: 4 or more days get 4 upper/lower workouts, anything less gets 3 full-body workouts plus an active day. The queue lays lifting workouts onto the chosen days in order and skips the active day (`sessionSchedule.ts`), and a plan week ends when its workouts are done, not when the calendar week ends.

| Days | Program | Calendar weeks for the 6-week block | Typical week, new lifter | Typical week, intermediate lifter |
|---|---|---|---|---|
| 2 | 3 full-body + active day | 9 | Below range: side shoulders 4.5/6, rear shoulders 5.5/6, back 6/8 | Below on 11 muscles (chest 6/12, back 6/14, quads 6/12…) |
| 3 | 3 full-body + active day | 6 | All in range | Below on 10 muscles (back 9/14, chest 9/12, side shoulders 7/16…) |
| 4 | 4 upper/lower | 6 | All in range | Below on 10 muscles (calves 6/16, rear shoulders 6/14, biceps 7.5/12…) |
| 5 | 4 upper/lower | 5 | All in range; hamstrings up to 18 sets in one week | Below on 5 muscles |

### What athletes on each number of days need

**2 days.** Usually short on time: parents, shift workers, people coming back. They need every muscle trained in both workouts, a little more work per workout (3–4 sets on the big lifts, about 60 minutes), and honest copy: 2 days builds muscle more slowly, and it is still worth doing. The habit research behind the program (4 sessions a week) can still apply if 2 active days join the 2 workouts. Today they get the 3-day program spread thin: muscles trained only in workout B (rear shoulders, leg curl, biceps) come round about once every 10 days, and the program's "Week 3 of 6" lasts about a week and a half.

**3 days.** The program's home ground, and the best fit today. One thing to fix: the A B A / B A B pattern makes a muscle trained in only one workout swing between weeks. Rear shoulders get 4.5 sets in an A B A week and 11 in a B A B week, and biceps 7.5 and 12.5. The "This week" card compares each week with its own plan, so it isn't wrong, but the weekly dose a muscle actually gets is uneven.

**4 days.** Upper/lower suits this well: each muscle twice a week, shorter workouts (lower days 46–51 minutes). Calves (6 sets) and rear shoulders (6) are at the bottom of the new-lifter range, and core has 3.

**5 or more days.** They get the 4-workout program run faster: the 6-week block in 5 calendar weeks, the deload after about 4, two lower days in the same week, and hamstrings at 18 sets. A fifth day should be an active day or a lighter extra workout, not the next workout in the queue.

## Progression

Method: a simulated lifter followed each program for 13 calendar weeks, on 2, 3, 4 and 5 days, as a new lifter (getting 1% stronger a week) and as an intermediate lifter (0.25% a week). Every workout was prepared by the app's own `prepareSessionForAthlete`, and each set was logged as the reps the lifter could do at the planned reps in the tank. Planned weight as a share of the lifter's true one-rep max, at the start and end of the building weeks:

| Days | Lifter | Big lifts (bench, squat, pulldown) | Small lifts (lateral raise, curl, face pull) |
|---|---|---|---|
| 2 | new / intermediate | 0.76–0.78 → 0.72–0.75 / 0.77–0.79 → 0.75–0.76 | 0.65–0.68 → 0.59–0.66 / 0.66–0.69 → 0.65–0.68 |
| 3 | new / intermediate | 0.76–0.77 → 0.73–0.74 / 0.77–0.79 → 0.75 | 0.66–0.69 → 0.61–0.65 / 0.66–0.69 → 0.65–0.68 |
| 4 | new / intermediate | 0.77 → 0.75 / 0.79 → 0.75 | 0.65 → 0.61 / 0.66 → 0.65 |
| 5 | new / intermediate | 0.77 → 0.72 / 0.78 → 0.75 | 0.66 → 0.60 / 0.66 → 0.65 |

- The weight keeps pace with strength: within 0.05 of where it started, with the gap made up by reps, which is how double progression is meant to work.
- Small dumbbell and cable lifts move up by reps for longest, because one step is a big jump (a 4 kg dumbbell to 5 kg is 25%). The fastest-gaining new lifters reached 18 reps on lateral raises before the weight rose. That is within the 12–20 range and expected; no change needed.
- The heavy week raises the weight about 12% for about 4 fewer reps, and the deload keeps it. Both match `BLOCK_WEEKS`.
- The second run of the block starts from the weights the lifter reached, so strength carries over. The structure doesn't change (see below).

## Findings and what to do

Most severe first.

1. **Personal data and a private program ship to everyone.** The owner's 2017 spreadsheet (training log, bodyweight and body measurements) is a string in `spreadsheetProgramImport.ts`, bundled into the main JavaScript file. The owner-only program in `muscleBuildingProgram.ts` is bundled too, and only its menu entry is gated. If either came from a paid coach, distributing it may also break its licence. **Do:** remove both from the repository and the bundle. Let the owner import their own files on their own phone, as anyone else would, and keep the import tests on an invented sheet. Removing them from git history is a separate decision (H1-08).

2. **2 days a week has no program of its own.** **Do:** add a 2-day layout (two full-body workouts, every major muscle in both, 3–4 sets on the main lifts, 50–60 minutes), so a 6-week block takes 6 weeks. Say plainly in onboarding and on Program that 2 days builds more slowly. Count active days toward the weekly habit. (H1-21)

3. **5 or more days run the 4-day program early.** **Do:** cap lifting workouts at 4 a week; extra chosen days become active days or an optional short arms-and-shoulders workout, and the block stays 6 calendar weeks. (H1-21)

4. **Experience doesn't change the program.** **Do:** give intermediate and experienced lifters more weekly sets. The smallest change: base sets go from 3 to 4 on their main exercises, and an extra exercise for side shoulders, rear shoulders and calves, inside 60 minutes. Or write an intermediate layout. Either way, the program and the muscle screen then agree. (H1-22)

5. **The block never moves on.** **Do:** after a completed block, offer the next one: the same program with one more set on the muscles that fell short, or changed exercises for variety, or a move to the intermediate layout once the lifter's estimated maxes reach the intermediate standards (`kilgoreStandards.ts`). The coach and Program tell the athlete what changed and why. (H1-22)

6. **Full-body weeks are uneven.** **Do:** put a rear-shoulder and an arm exercise in both full-body workouts, or plan the weekly dose over an A + B pair, so each muscle gets about the same sets every week. (H1-21)

7. **Imported programs lose effort and percentage targets.** The parser reads sets, reps, weight, tempo and rest only. **Do:** read RPE, RIR and %1RM columns (RPE 8 = 2 reps in the tank; a percentage becomes a weight from the estimated max), keep them as the targets, and say which columns were used in the import summary. Remove the rule that gives an imported plan's "phase 2" 1 rep in the tank (`savedPlanToTrainingPlan`), because sheet phases mean different things. (H1-23)

8. **An imported program isn't fitted to the athlete's week.** Onboarding skips the days question when a program is imported, and a 5-workout sheet run on 3 days spreads each sheet week over 1.7 calendar weeks, without the athlete being told. **Do:** after importing, ask for days (or read them from the sheet) and say what follows: "Your program has 5 workouts a week. On 3 days, each of its weeks takes about 12 days." (H1-23)

9. **Imported programs are never checked.** Built-in programs are tested against the weekly ranges and the 45–60 minute rule; imports aren't. **Do:** after importing, show a short fit report from the same functions: muscles with no direct work, muscles below or far above range, workouts over 75 minutes. It informs and changes nothing. (H1-23)

10. **One-week sheets repeat flat for 6 weeks.** **Do:** ask once: "Follow it exactly" (today's behaviour) or "Add Treise's block" (easier week 1, a heavier week 5, a deload week 6, with the sheet's exercises and sets as the base). (H1-23)

## Decisions for you

- **2 days:** a 2-day layout (recommended), or keep the 3-day program on 2 days and say it takes 9 weeks.
- **Experience:** raise sets inside the starter program (smaller change, recommended for launch), or write a separate intermediate program.
- **After 6 weeks:** which next block to offer first. Recommended: the same program with sets added where the lifter fell short, because it reuses everything already built.
- **Imported one-week sheets:** whether "Add Treise's block" is offered at all.
- **The owner spreadsheet and program:** remove from the bundle now (recommended), and whether to rewrite git history.
