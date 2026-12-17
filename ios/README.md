# Treise for iPhone

A native shell around the web app at https://treise.vercel.app, with Apple Health (HealthKit) read
through `HealthKitBridge.swift`. The web app is the same one Android and the browser run.

| File | What it does |
|---|---|
| `Treise/AppDelegate.swift` | Opens one full-screen `WebViewController`. |
| `Treise/WebViewController.swift` | The web view: persistent on-device data, the `treiseHealth` handler registered before the page loads, other sites in Safari, backup exports through the share sheet, a message with Try again when the first load has no connection. |
| `Treise/HealthKitBridge.swift` | Read-only HealthKit bridge speaking the same messages as Android's Health Connect bridge (`src/services/healthConnectBridge.ts`). |
| `Treise/NotificationBridge.swift` | Rest-timer alerts, training reminders and haptics: local, scheduled by the page (`restAlerts.ts`, `nativeReminders.ts`), same messages as Android's `ReminderBridge.kt`. |
| `Treise/Info.plist` | Health permission text, launch screen, portrait, dark, `WKAppBoundDomains` (service worker, so it reopens offline). |
| `Treise/Treise.entitlements` | HealthKit. |
| `Treise/PrivacyInfo.xcprivacy` | Privacy manifest; matches `public/privacy.html`. |
| `Treise/Assets.xcassets` | App icon (1024 px, the `public/pwa-512x512.png` design redrawn at full size) and the launch colour. |
| `Treise.xcodeproj` | The Xcode project (one target; the `Treise` folder is synced, so new files join it). |

## What the web app does differently inside this shell

`isIosApp()` (`src/services/healthConnectBridge.ts`) is true when the `treiseHealth` handler exists:

- No Google sign-in and no Google Drive backup: Google blocks its sign-in inside embedded web views,
  and App Store 4.8 would ask for Sign in with Apple beside it. Treise needs no account; workouts stay
  on the iPhone, with Export backup / Import in Settings.
- Nutrition (a private trial) never shows: the App Store allows no hidden features (2.3.1).
- The coach asks once before any question goes to Google's Gemini (App Store 5.1.2(i)); this applies
  on every platform without an on-device model (`coachCloudConsent`, Settings → Data backup & privacy).

## To release (needs a Mac with Xcode and an Apple Developer account)

1. Open `ios/Treise.xcodeproj` in Xcode. It builds as is for the simulator and, unsigned, for a device.
2. Set your team in Xcode (Signing & Capabilities), and confirm the bundle ID
   (`app.treise.ios`, registered with the HealthKit capability). Raise `CURRENT_PROJECT_VERSION` for every upload.
   Archive from an up-to-date `main`: build 1 was archived from older files that listed `WKAppBoundDomains` without
   `limitsNavigationsToAppBoundDomains`, so iOS hid Apple Health from the page and onboarding had no health step.
3. Build and run on a simulator and an iPhone: Workout, Program, Progress, the coach (the permission
   card appears once), Settings → Apple Health connect and sync, Export backup (share sheet), and a
   WHOOP connect that returns to the app.
4. App Store Connect: app record, privacy answers (Fitness, Health, Product interaction; not linked,
   no tracking; see `PrivacyInfo.xcprivacy`), age rating, support URL, privacy policy URL
   (`https://treise.vercel.app/privacy`), iPhone 6.9" screenshots (`npm run store:screens`).
   The text, privacy answers and review notes to paste are in `APP_STORE.md`.
5. Review notes: say the app reads Apple Health natively (workouts, steps, sleep, HRV, resting heart
   rate, weight, body fat) to set each day's training, works without an account, and asks before using
   Google's Gemini. Apple rejects apps that only wrap a website (4.2), so the Health sync is the point
   to show.
