# App Store Connect: what to enter

Everything here describes what the code does today (`public/privacy.html`, `PrivacyInfo.xcprivacy`).
Change it when the code changes.

## App information

- **Name:** Treise (decided 2026-12-05; the iPhone home screen shows the same name).
- **Subtitle (30 max):** Strength training that adapts
- **Category:** Health & Fitness
- **Privacy policy URL:** https://treise.vercel.app/privacy
- **Support URL:** https://treise.app/support (contact hello@treise.app; live once the website publishes it).
- **Bundle ID:** `app.treise.ios` (registered; build 1 of 1.0.5 was uploaded 2026-12-14, so the next build is 2 or higher).
- **Age rating questionnaire:** Health or Wellness Topics: **Yes** (exercise recommendations). Medical or Treatment Information: **None** (pain, injury and condition questions get a fixed reply recommending a doctor or physiotherapist). Everything else: None or No, including Unrestricted Web Access, User-Generated Content, Messaging and Chat, Contests and Dating and Relationships (the coach is a training assistant, not a companion). Apple works this out as **9+**. The coach tells under-18s that Treise is made for adults, so choose the higher **18+** rating under "Override to Higher Age Rating".
- **Regulated medical device** (App Compliance; asked of every Health & Fitness app in the EU, UK and US): **No**. Treise has no FDA clearance or CE/UKCA mark, and doesn't diagnose, treat or monitor a condition.
- **EU trader status** (Business, Digital Services Act): required before the app can be in the EU App Store. A legal statement about you, so it is yours to make.
- **Price:** Free. No in-app purchases, no ads.

## Description

Treise plans your strength training and tells you what to lift today.

- A 6-week plan built from your goal (build muscle, lose fat, stay lean), training days and equipment, gym or home.
- Every set shows the weight and reps, set from what you lifted before. Beat it and the next session moves up.
- Reads Apple Health (workouts, steps, sleep, heart rate variability, resting heart rate, weight, body fat). On a low-recovery day it offers a lighter session; you choose.
- Alerts you when your rest is over, even with your iPhone locked, and suggests a day when a workout no longer fits your week.
- Progress shows your estimated max for each lift, your weekly training goal, and bodyweight trends once you weigh in.
- A coach answers questions about your plan and lifts from your own data, swaps exercises, and logs sets. It asks before sending any question to Google's Gemini.
- Works without a connection once it has opened the first time.
- No account needed. Your workouts stay on your iPhone; export a backup any time.

Treise is not a medical service. If something hurts, it tells you to see a doctor or physiotherapist.

**Keywords (100 max):** strength,workout,gym,lifting,hypertrophy,progressive overload,training plan,muscle,weights,log

## App privacy answers

- **Tracking:** No.
- **Data collected, not linked to identity, not used for tracking:**
  - Health & Fitness → Fitness (workouts sent to the coach when the athlete allows Gemini; anonymous product metrics).
  - Health & Fitness → Health (sent with a coach question only after the athlete allows Gemini: last night's sleep, average bodyweight and steps; recovery and body measurements when asked about them).
  - Usage Data → Product Interaction (anonymous product metrics; can be turned off in Settings).
- Apple Health data is read on the device and never used for advertising.

## Review notes

> Treise is a strength-training planner. It needs no account or sign-in: open it, choose a goal, training days and equipment, and the first 6-week plan is ready. Then: Workout → log a set (the rest timer starts) → Program (the whole plan) → Progress → Treise (the coach).
>
> Native features: Settings → Wearable & recovery → Apple Health reads workouts, steps, sleep, HRV, resting heart rate, weight and body fat through HealthKit (read only). These set each day's suggested training: on a low-recovery day the Workout tab offers a lighter session. Rest-timer alerts and training-week reminders are local notifications (Settings → Rest alerts on a locked screen, Training week reminders → Allow): finish a set, lock the iPhone, and the alert arrives when the rest ends. Sets and buttons use iPhone haptics. Backups export through the iOS share sheet. After the first launch the app opens and logs workouts with no connection.
>
> To see recovery: allow Apple Health (Settings → Wearable & recovery), with sleep and heart rate variability saved in the Health app for the last two weeks. A short night with low variability brings the lighter-session offer; without Health data the app plans from logged workouts alone.
>
> AI: on devices without an on-device model, the coach asks before any question goes to Google's Gemini (Allow / Not now), with a switch in Settings → Data backup & privacy. Without it, the coach answers from built-in rules on the device.
>
> Medical: questions about pain, injury or medical conditions get a fixed reply recommending a doctor or physiotherapist; the app does not diagnose or treat.

## Screenshots

`npm run store:screens` writes five iPhone 6.9" screenshots (1320×2868, opaque PNG; Apple scales them for smaller iPhones) to
`qa/store-screens/`, numbered in upload order: Workout, a low-recovery day, Progress, the coach and Program. They use the
Local Test Lab's showcase athlete (`buildShowcaseState`): a made-up but realistic six-month log, with every figure worked out by
the app. UC11 of the gold standard checks what each one shows.
