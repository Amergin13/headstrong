# The gold standard

What each use case must do for the athlete, checked by using the real app at phone size. Written by `npm run qa:gold` from `scripts/qaGold.mjs`; change it there.

**52 of 52 met.**

## UC1: Start: onboarding to first workout

In under a minute a new athlete is looking at a first workout built from their own answers, with nothing invented.

**6 of 6 met**

| ID | What good looks like | Result |
|---|---|---|
| UC1.1 | The first workout takes at most 8 taps, and every chosen answer shapes it. | Met |
| UC1.2 | A missed question says what is missing and keeps the answers already given. | Met |
| UC1.3 | Home with no kit gives only exercises that need no kit, each once. | Met |
| UC1.4 | Before anything is logged, no estimated max, level or trend is shown as if measured. | Met |
| UC1.5 | An athlete’s own spreadsheet becomes their program, at their own weights, after they confirm. | Met |
| UC1.6 | An imported workout log sets the first weights, so there is no calibration week. | Met |

## UC2: Train today: targets, logging, finish

Between sets, with one hand, the athlete sees the next set, logs it in one tap and never loses it.

**6 of 6 met**

| ID | What good looks like | Result |
|---|---|---|
| UC2.1 | Every set logs in one tap where it is drawn: nothing covers it or the Finish button, even while the rest timer runs. | Met |
| UC2.2 | A logged set survives closing the app, and one tap undoes it. | Met |
| UC2.3 | The finish screen’s sets and volume are exactly what was logged, and agree with each lift’s own line. | Met |
| UC2.4 | Finishing keeps the workout even if the app closes before Done is pressed. | Met |
| UC2.5 | Stopping part-way saves what was done and counts nothing else. | Met |
| UC2.6 | An exercise is never in the same workout twice, wherever the athlete trains. | Met |

## UC3: Next session: weights, reps and sets move correctly

What the athlete logs today is what their next targets are built from, and the card says why.

**4 of 4 met**

| ID | What good looks like | Result |
|---|---|---|
| UC3.1 | Reaching the top of the rep range raises the weight next time; “Prev” shows what was really lifted. | Met |
| UC3.2 | Falling short never raises the weight. | Met |
| UC3.3 | After a month off, nothing is heavier than last time and the plan is where it was left. | Met |
| UC3.4 | The card’s target line matches the set table under it. | Met |

## UC4: Swap and location: gym, home, travel

When the kit or the place changes, the workout still trains the same muscles, and going back loses nothing.

**4 of 4 met**

| ID | What good looks like | Result |
|---|---|---|
| UC4.1 | A swap for today changes today only. | Met |
| UC4.2 | A permanent swap is saved to the plan, listed on Program, and one tap there puts the exercise back. | Met |
| UC4.3 | Home uses only the kit the athlete has, and Gym brings the original workout back exactly. | Met |
| UC4.4 | Changing place part-way keeps the sets already logged. | Met |

## UC5: Recovery and readiness

A bad night changes the advice, never the athlete’s freedom to train.

**3 of 3 met**

| ID | What good looks like | Result |
|---|---|---|
| UC5.1 | Low recovery offers about 5% lighter in one tap and the planned weights back in one more. | Met |
| UC5.2 | Nothing blocks training on tired muscles: the first set logs straight away. | Met |
| UC5.3 | With no watch connected, no sleep, heart rate or readiness number is shown. | Met |

## UC6: Program: is it working, where am I, what changes

In one look: what this week holds, whether the plan is working, and one change worth making.

**5 of 5 met**

| ID | What good looks like | Result |
|---|---|---|
| UC6.1 | How fast weight is changing is the same number on Program, Progress, the goal page and Body. | Met |
| UC6.2 | Whether lifts are getting stronger has one answer on Progress and the goal page. | Met |
| UC6.3 | Accepting a suggestion changes the plan once, says so, lists it, and one tap takes it out. | Met |
| UC6.4 | A missed workout waits for the next training day; nothing is dropped. | Met |
| UC6.5 | Changing program keeps the training history, and the old program’s place. | Met |

## UC7: Progress: strength, body, insights

The athlete sees whether it is working, from their own logs, with each fact said once.

**4 of 4 met**

| ID | What good looks like | Result |
|---|---|---|
| UC7.1 | A weigh-in shows straight away, and logging again the same day corrects a mistake. | Met |
| UC7.2 | Every personal best is a set the athlete really logged. | Met |
| UC7.3 | A workout finished today counts towards this week at once. | Met |
| UC7.4 | Deleting a past workout asks first and takes it out of every total. | Met |

## UC8: Coach: questions, actions, safety

Ask anything and get a true, short answer from your own data; change nothing unless asked; send pain to a professional.

**4 of 4 met**

| ID | What good looks like | Result |
|---|---|---|
| UC8.1 | With no connection or model, questions are still answered from the athlete’s data, and change nothing. | Met |
| UC8.2 | An action does what was asked, says so, and Undo restores it. | Met |
| UC8.3 | Pain always gets a doctor or physiotherapist, never a diagnosis or a workaround. | Met |
| UC8.4 | Nothing is sent to Google until the athlete allows it, and Not now is respected. | Met |

## UC9: Units and saved data

The athlete’s unit everywhere, and their training history never lost.

**4 of 4 met**

| ID | What good looks like | Result |
|---|---|---|
| UC9.1 | An athlete who uses lb never sees kg. | Met |
| UC9.2 | Switching to lb and back leaves every weight as it was. | Met |
| UC9.3 | A backup restores everything on a new phone. | Met |
| UC9.4 | Delete all data asks first, then leaves nothing. | Met |

## UC10: Nutrition, on the phone it is unlocked for

One page for food, with a plan, only targets or neither; nobody else can tell it exists.

**7 of 7 met**

| ID | What good looks like | Result |
|---|---|---|
| UC10.1 | Without the private link there is no sign of Nutrition, and a wrong link changes nothing. | Met |
| UC10.2 | With no plan, a meal takes an eaten food, with the numbers as plain totals until there is a target, and no target can be typed. | Met |
| UC10.3 | Calories come from weight and goal, follow the goal when it changes, and the plan brings only the foods. | Met |
| UC10.4 | A pasted plan is checked first, then each meal shows its foods and macros and is marked done with the Done button a set uses, on a 360 px phone. | Met |
| UC10.5 | A barcode finds its product, then is remembered; only its number is sent, and a product nobody lists is added from its label, for everyone. | Met |
| UC10.6 | The coach opened on Nutrition talks about food, adds an everyday food from a sentence, and undoes it; nothing about it is sent. | Met |
| UC10.7 | Training and rest days are the Workout tab's: the same week shows on both, and Nutrition cannot change a day. | Met |

## ALL: Every screen

Every control can be found, reached, named and left again.

**5 of 5 met**

| ID | What good looks like | Result |
|---|---|---|
| ALL.1 | Every button has a name and is at least 24 px, on every tab and main pop-up. | Met |
| ALL.2 | Escape (Android Back) closes every pop-up and returns to the same place. | Met |
| ALL.3 | The coach’s and app’s wording never uses a phrase the house style rules out. | Met |
| ALL.4 | All text can be read against what is behind it (4.5 to 1, or 3 to 1 for large text). | Met |
| ALL.5 | Nothing sits over the finish screen. | Met |
