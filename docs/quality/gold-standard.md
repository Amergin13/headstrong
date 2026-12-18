# The gold standard

What each use case must do for the athlete, checked by using the real app at phone size. Written by `npm run qa:gold` from `scripts/qaGold.mjs`; change it there.

**97 of 97 met.**

## UC1: Start: onboarding to first workout

In under a minute a new athlete is looking at a first workout built from their own answers, with nothing invented.

**7 of 7 met**

| ID | What good looks like | Result |
|---|---|---|
| UC1.1 | In the iPhone app, Apple Health is the third step, and tapping Connect twice never skips it. | Met |
| UC1.2 | The first workout takes at most 8 taps, and every chosen answer shapes it. | Met |
| UC1.3 | A missed question says what is missing and keeps the answers already given. | Met |
| UC1.4 | Home with no kit gives only exercises that need no kit, each once. | Met |
| UC1.5 | Before anything is logged, no estimated max, level or trend is shown as if measured. | Met |
| UC1.6 | An athlete’s own spreadsheet becomes their program, at their own weights, after they confirm. | Met |
| UC1.7 | An imported workout log sets the first weights, so there is no calibration week. | Met |

## UC2: Train today: targets, logging, finish

Between sets, with one hand, the athlete sees the next set, logs it in one tap and never loses it.

**12 of 12 met**

| ID | What good looks like | Result |
|---|---|---|
| UC2.1 | Every set logs in one tap where it is drawn: nothing covers it or the Finish button, even while the rest timer runs. | Met |
| UC2.2 | A logged set survives closing the app, and one tap undoes it. | Met |
| UC2.3 | The finish screen’s sets and volume are exactly what was logged, and agree with each lift’s own line. | Met |
| UC2.4 | Finishing keeps the workout even if the app closes before Done is pressed. | Met |
| UC2.5 | Stopping part-way saves what was done and counts nothing else. | Met |
| UC2.6 | An exercise is never in the same workout twice, wherever the athlete trains. | Met |
| UC2.7 | An exercise added today starts at a weight from the athlete’s own lifts, logs like any other, and leaves the program alone. | Met |
| UC2.8 | “Last workout” opens the most recent one, and a number corrected there is corrected everywhere. | Met |
| UC2.9 | A note stays with its exercise: it is there after closing the app and the next time the exercise comes round. | Met |
| UC2.10 | Rest starts by itself after a set in place of the tabs (Treise stays), says what is next, keeps time while the app is closed, and shrinks to a ring in place of the Workout icon that opens it again, or leads back to the workout from another screen. | Met |
| UC2.11 | The next set's number is circled in the rest timer's blue, and tapping what is next in the rest timer scrolls the workout to it. | Met |
| UC2.12 | Any workout of the week can be done first; the one it replaces stays in the week. | Met |

## UC3: Next session: weights, reps and sets move correctly

What the athlete logs today is what their next targets are built from, and the card says why.

**5 of 5 met**

| ID | What good looks like | Result |
|---|---|---|
| UC3.1 | Reaching the top of the rep range raises the weight next time; “Prev” shows what was really lifted. | Met |
| UC3.2 | Falling short never raises the weight. | Met |
| UC3.3 | After a month off, nothing is heavier than last time and the program is where it was left. | Met |
| UC3.4 | The card’s target line matches the set table under it. | Met |
| UC3.5 | When the program moves to a new phase, the workout changes the way Program said it would. | Met |

## UC4: Swap and location: gym, home, travel

When the kit or the place changes, the workout still trains the same muscles, and going back loses nothing.

**4 of 4 met**

| ID | What good looks like | Result |
|---|---|---|
| UC4.1 | A swap for today changes today only. | Met |
| UC4.2 | A permanent swap is saved to the program, listed on Program, and one tap there puts the exercise back. | Met |
| UC4.3 | Home uses only the kit the athlete has, and Gym brings the original workout back exactly. | Met |
| UC4.4 | Changing place part-way keeps the sets already logged. | Met |

## UC5: Recovery and readiness

A bad night changes the advice, never the athlete’s freedom to train.

**5 of 5 met**

| ID | What good looks like | Result |
|---|---|---|
| UC5.1 | Low recovery offers about 5% lighter in one tap and the planned weights back in one more. | Met |
| UC5.2 | Nothing blocks training on tired muscles: the first set logs straight away. | Met |
| UC5.3 | With no watch connected, no sleep, heart rate or readiness number is shown. | Met |
| UC5.4 | A rest day moves today’s workout on, says what happens next in plain words, and can be taken back. | Met |
| UC5.5 | Told “I’m training anyway”, the coach steps aside: the workout is there at the planned weights. | Met |

## UC6: Program: is it working, where am I, what changes

In one look: what this week holds, whether the program is working, and one change worth making.

**13 of 13 met**

| ID | What good looks like | Result |
|---|---|---|
| UC6.1 | The Main goal card says the principle of each goal, then its weight pace with one food step; Change goal is in the Program menu. | Met |
| UC6.2 | How fast weight is changing is the same number on Program, Progress, the goal page and Body. | Met |
| UC6.3 | Whether lifts are getting stronger has one answer on Progress and the goal page. | Met |
| UC6.4 | Accepting a suggestion changes the program once, says so, lists it, and one tap takes it out. | Met |
| UC6.5 | A missed workout waits for the next training day; nothing is dropped. | Met |
| UC6.6 | Changing program keeps the training history, and the old program’s place. | Met |
| UC6.7 | Finishing the last week starts the next round of the program at today’s weights, with every workout kept. | Met |
| UC6.8 | Restarting the program asks first, goes back to week 1 and keeps every logged workout. | Met |
| UC6.9 | The training days picked hold every workout, on Workout and Program alike. | Met |
| UC6.10 | A dismissed suggestion does not come back when the app is opened again. | Met |
| UC6.11 | Every change made to the program can be undone at once, and the program is as it was. | Met |
| UC6.12 | An exercise of the athlete’s own can be added from Add exercise when the search finds nothing, and trained like any other. | Met |
| UC6.13 | An imported program can be deleted after asking, and the built-in plan is still there. | Met |

## UC7: Progress: strength, body, insights

The athlete sees whether it is working, from their own logs, with each fact said once.

**10 of 10 met**

| ID | What good looks like | Result |
|---|---|---|
| UC7.1 | A weigh-in shows straight away, and logging again the same day corrects a mistake. | Met |
| UC7.2 | Strength works before anything is logged: Log weight saves and stays on Strength, Exercises lists every exercise, and a workout card shows no empty chart. | Met |
| UC7.3 | Every personal best is a set the athlete really logged. | Met |
| UC7.4 | A workout finished today counts towards this week at once. | Met |
| UC7.5 | Deleting a past workout asks first and takes it out of every total. | Met |
| UC7.6 | A new main goal changes the program and how progress is judged, under one name everywhere. | Met |
| UC7.7 | A goal of the athlete’s own starts from what they have logged, shows on Progress, and can be removed. | Met |
| UC7.8 | A measurement shows straight away, and a mistaken one can be taken off. | Met |
| UC7.9 | Progress shows the cards the athlete chose, and only those, after closing the app. | Met |
| UC7.10 | An exercise’s history is the sets the athlete logged, newest first, and its estimated max is worked out from them. | Met |

## UC8: Coach: questions, actions, safety

Ask anything and get a true, short answer from your own data; change nothing unless asked; send pain to a professional.

**11 of 11 met**

| ID | What good looks like | Result |
|---|---|---|
| UC8.1 | With no connection or model, questions are still answered from the athlete’s data, and change nothing. | Met |
| UC8.2 | An action does what was asked, says so, and Undo restores it. | Met |
| UC8.3 | Pain always gets a doctor or physiotherapist, never a diagnosis or a workaround. | Met |
| UC8.4 | Nothing is sent to Google until the athlete allows it, and Not now is respected. | Met |
| UC8.5 | Each change asked for in words is made exactly: add a set, add an exercise, log a set, make it shorter. | Met |
| UC8.6 | Typing “undo that” does what the Undo button does. | Met |
| UC8.7 | What it is asked to remember it keeps, lists when asked, and forgets when told. | Met |
| UC8.8 | A change to the whole plan is shown and agreed before it is made. | Met |
| UC8.9 | What it can’t do, it says, with where to do it; it never answers a different question. | Met |
| UC8.10 | Someone who says they are under 18 is never sent to lift as planned; chest pain and dizziness stop the workout. | Met |
| UC8.11 | Told what kit is at home, it keeps every part of it, with the heaviest dumbbell, and says only what changed. | Met |

## UC9: Units and saved data

The athlete’s unit everywhere, and their training history never lost.

**8 of 8 met**

| ID | What good looks like | Result |
|---|---|---|
| UC9.1 | An athlete who uses lb never sees kg. | Met |
| UC9.2 | Switching to lb and back leaves every weight as it was. | Met |
| UC9.3 | A backup restores everything on a new phone. | Met |
| UC9.4 | Delete all data asks first, then leaves nothing. | Met |
| UC9.5 | With no connection the app opens, trains and saves. | Met |
| UC9.6 | With the app open twice, a set logged in one shows in the other and neither overwrites it. | Met |
| UC9.7 | A file that isn’t a backup changes nothing, and the app says so. | Met |
| UC9.8 | A setting keeps its choice after closing the app, and the workout follows it. | Met |

## UC10: Nutrition, on the phone it is unlocked for

One page for food, with a plan, only targets or neither; nobody else can tell it exists.

**9 of 9 met**

| ID | What good looks like | Result |
|---|---|---|
| UC10.1 | Without the private link there is no sign of Nutrition, and a wrong link changes nothing. | Met |
| UC10.2 | With no plan, a meal takes an eaten food, with the numbers as plain totals until there is a target, and no target can be typed. | Met |
| UC10.3 | Calories come from weight and goal, follow the goal when it changes, and the plan brings only the foods. | Met |
| UC10.4 | A pasted plan is checked first, then each meal shows its foods and macros and is marked done with the Done button a set uses, on a 360 px phone. | Met |
| UC10.5 | A barcode finds its product, then is remembered; only its number is sent, and a product nobody lists is added from its label, for everyone. | Met |
| UC10.6 | The coach opened on Nutrition talks about food, adds an everyday food from a sentence, and undoes it; nothing about it is sent. | Met |
| UC10.7 | Training and rest days are the Workout tab's: the same week shows on both, and Nutrition cannot change a day. | Met |
| UC10.8 | A wrong food or amount is corrected where it is shown, every total follows, and yesterday is left as it was. | Met |
| UC10.9 | Told a meal was replaced, the coach changes today only, counts the new food once, and can put it back. | Met |

## UC11: Pictures: the showcase athlete for the stores and website

A public picture shows the product at its best: a realistic log whose strength rises for six months, with every number worked out by the app.

**5 of 5 met**

| ID | What good looks like | Result |
|---|---|---|
| UC11.1 | The workout leads with the bench press, its estimated max up and its line rising. | Met |
| UC11.2 | A low day shows one calm offer to lift lighter, with the workout still there. | Met |
| UC11.3 | Progress says every main lift moved up a level, with new personal bests. | Met |
| UC11.4 | Asked “Is my program working?”, the coach says yes, then body weight, strength with its numbers, and what each phase ahead does. | Met |
| UC11.5 | Program shows a week nearly done: each workout with its day, length and hard sets. | Met |

## ALL: Every screen

Every control can be found, reached, named and left again.

**8 of 8 met**

| ID | What good looks like | Result |
|---|---|---|
| ALL.1 | Every button has a name and is at least 24 px, on every tab and main pop-up. | Met |
| ALL.2 | Escape (Android Back) closes every pop-up and returns to the same place. | Met |
| ALL.3 | The coach’s and app’s wording never uses a phrase the house style rules out. | Met |
| ALL.4 | All text can be read against what is behind it (4.5 to 1, or 3 to 1 for large text). | Met |
| ALL.5 | Nothing sits over the finish screen. | Met |
| ALL.6 | On the narrowest phone, or with the largest text, nothing is cut off and the page never scrolls sideways. | Met |
| ALL.7 | The end of every page can be read above the bar at the bottom, which steps back while scrolling down and returns on the way up. | Met |
| ALL.8 | With reduced motion on, nothing slides or bounces. | Met |
