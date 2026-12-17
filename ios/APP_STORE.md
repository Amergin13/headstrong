# App Store Connect: what to enter

Everything here describes what the code does today (`public/privacy.html`, `PrivacyInfo.xcprivacy`).
Change it when the code changes.

## App information

- **Name:** Treise (decided 2026-12-05; the iPhone home screen shows the same name).
- **Subtitle (30 max):** Strength training that adapts
- **Category:** Health & Fitness
- **Privacy policy URL:** https://treise.vercel.app/privacy
- **Support URL:** https://treise.app/support (contact hello@treise.app; live once the website publishes it).
- **Age rating:** no objectionable content in any category → 4+. If the questionnaire asks, the app gives no medical treatment advice; pain and injury questions get a fixed reply that recommends a doctor or physiotherapist.

## Description

Treise plans your strength training and tells you what to lift today.

- A 6-week plan built from your goal (build muscle, lose fat, stay lean), training days and equipment, gym or home.
- Every set shows the weight, reps and reps in the tank, set from what you lifted before. Beat it and the next session moves up.
- Reads Apple Health (workouts, steps, sleep, heart rate variability, resting heart rate, weight, body fat). On a low-recovery day it offers a lighter session; you choose.
- Progress shows your estimated max for each lift, your weekly training goal, and bodyweight trends once you weigh in.
- A coach answers questions about your plan and lifts from your own data, swaps exercises, and logs sets. It asks before sending any question to Google's Gemini.
- No account needed. Your workouts stay on your iPhone; export a backup any time.

Treise is not a medical service. If something hurts, it tells you to see a doctor or physiotherapist.

**Keywords (100 max):** strength,workout,gym,lifting,hypertrophy,progressive overload,training plan,muscle,weights,log

## App privacy answers

- **Tracking:** No.
- **Data collected, not linked to identity, not used for tracking:**
  - Health & Fitness → Fitness (workouts sent to the coach when the athlete allows Gemini; anonymous product metrics).
  - Health & Fitness → Health (sleep, steps, recovery and body measurements, sent to the coach only when asked about them, after the athlete allows Gemini).
  - Usage Data → Product Interaction (anonymous product metrics; can be turned off in Settings).
  - User Content → Other User Content (food trial only: a product's name and figures typed from its label, added to the shared food list).
- Apple Health data is read on the device and never used for advertising.

## Review notes

> Treise is a strength-training planner. It needs no account: open it and choose a goal, or tap "See a demo with sample data" on the first screen to see a full plan with history.
>
> Native features: Settings → Wearable & recovery → Apple Health reads workouts, steps, sleep, HRV, resting heart rate, weight and body fat through HealthKit (read only). These set each day's suggested training: on a low-recovery day the Workout tab offers a lighter session. Backups export through the iOS share sheet.
>
> AI: on devices without an on-device model, the coach asks before any question goes to Google's Gemini (Allow / Not now), with a switch in Settings → Data backup & privacy. Without it, the coach answers from built-in rules on the device.
>
> Medical: questions about pain, injury or medical conditions get a fixed reply recommending a doctor or physiotherapist; the app does not diagnose or treat.

## Screenshots

`npm run store:screens` writes iPhone 6.9" (1320×2868) and 6.5" (1284×2778) screenshots to
`qa/store-screens/`: Workout, Program, Progress, the coach, and a low-recovery day. They use the
Local Test Lab sample athlete, the same data as the in-app demo.
