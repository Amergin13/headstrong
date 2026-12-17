# Play Console answers for Treise Open & Closed Testing

Worked out from the code (version 1.2.2, version code 16: active days, Health Connect, native Renpho scale & body-composition connection; Strava is switched off). If the code changes what leaves the phone, update this and `public/privacy.html` together.

## What actually leaves the phone

| Data | Where it goes | Stored off the phone? |
| --- | --- | --- |
| Workouts, sets, bodyweight, measurements, coach chats | Nowhere. Saved in the phone's browser storage only. | No |
| Fitbit / Whoop access token, then HRV, resting HR, sleep, steps, recovery, workout strain | Phone → Treise's Vercel functions (`api/fitbit`, `api/whoop`) → Fitbit / Whoop → back to the phone. Only if the athlete connects a wearable. | No (functions keep nothing; Vercel request logs hold IP addresses) |
| Google sign-in: name, email, photo | Comes from Google straight to the phone (Google Identity Services in the page). Never sent to Treise's servers. | No |
| Active days logged by hand | Nowhere. Saved on the phone. | No |
| Health Connect exercise sessions (type, title, start and end time) | Read on the phone by the Treise Android app and passed to the web app on the same phone. Never sent to a server. | No |
| Renpho scale readings (weight, body composition) & guest profile (height, age, sex, last weight) | Sent directly between the scale and the phone over Bluetooth; saved on the phone. Never sent to a server. | No |
| Food trial (off unless turned on for a phone with a private link): a scanned barcode's number, and a product's name and figures if typed from its label | Phone → Treise's Vercel function (`api/foods/barcode`) → Open Food Facts (number only, from the server) | Yes: the product, once, in the shared food list (Upstash). Nothing about the person |
| Optional coach model download | Phone downloads files from huggingface.co. Sends none of the athlete's data. | No |

## Data safety form

- **Does your app collect or share any of the required user data types?** Yes.
- **Is all of the user data collected by your app encrypted in transit?** Yes (HTTPS only).
- **Do you provide a way for users to request that their data is deleted?** Yes: in the app, Program → Settings → Data Backup & Privacy → Delete All Data.

Declare as **collected** (not shared):

- **Health and fitness → Health info** and **Fitness info** (HRV, resting heart rate, sleep, steps, recovery, workout strain, and workouts from Fitbit and Whoop: type, time, length, distance, average heart rate)
  - Processed ephemerally: **Yes**
  - Required or optional: **Optional** (only when a wearable is connected)
  - Purpose: **App functionality**

- **App activity → Other user-generated content** (a product's name and figures typed from its label, food trial only)
  - Processed ephemerally: **No**
  - Required or optional: **Optional**
  - Purpose: **App functionality**
  - Not linked to a person, so Delete All Data doesn't remove it; the privacy page says so and gives an address to ask for removal.

Do **not** declare:

- Workout logs, bodyweight and measurements: they never leave the device, so they aren't "collected" under Play's definition.
- Name, email and photo from Google sign-in: they stay on the device.
- Scale readings: they never leave the device.
- Location: not collected. `ACCESS_FINE_LOCATION` (Android 11 and lower only, `maxSdkVersion 30`) exists because Android requires it for any Bluetooth scan. On Android 12+ `BLUETOOTH_SCAN` is declared `neverForLocation`. If Play asks why: "Only to find and connect to the athlete's Renpho Bluetooth scale. Location is never read or stored."

**Shared with third parties:** No. Fitbit and Whoop are where the athlete's own data comes from, at their request. Play's guidance treats that as not sharing.

## Health apps declaration

- **Category:** Fitness (activity and training tracking). Not a medical device, no diagnosis.
- **Health Connect permissions:** `READ_EXERCISE` only. Purpose: count the athlete's workouts (rides, runs, walks, classes) as the plan's weekly active day. Read on the device, last 30 days, after the athlete allows it; never sent to a server. Not collected under the Data safety definition, because it doesn't leave the phone.
- **Limited Use:** the privacy policy states that use of Health Connect data follows the Health Connect Permissions policy, including Limited Use.
- **Privacy policy URL:** https://treise.vercel.app/privacy.html
- The policy includes the non-medical disclaimer (section 4).

## App content (other sections)

- **App access:** All functionality is available without special access (no login is required to use Treise; onboarding runs on-device, and Google sign-in / wearable connections are optional).
- **Ads:** No ads.
- **Content rating (IARC):** Complete questionnaire as a Utility / Fitness & Exercise app with no user-generated content, no violence, no gambling, and no location sharing. **Before Nutrition opens to others:** answer yes to user-generated content (people see product names that others typed), and have a way to report an entry.
- **Target audience:** 18+ (strength training loads; avoids the Families policy).
- **Account creation:** None in Treise's backend. Google sign-in only personalises the profile on the device, so no account deletion URL is needed. If Play asks anyway, give `https://treise.vercel.app/privacy.html`.
- **Government, financial, news, COVID-19:** No.
- **Data safety & Privacy policy URL:** `https://treise.vercel.app/privacy.html`

## Open testing track (`Testing → Open testing`)

1. In Play Console, go to **Test and release → Testing → Open testing** and click **Create new release**.
2. Upload **`app-release-bundle.aab`** (version `1.2.2`, version code `16`, built with `./gradlew bundleRelease`).
3. Under **Testers**, set your feedback channel (e.g. `privacy@treise.app`) and optionally set a maximum number of testers or leave unlimited.
4. Submit the release for Google Play review. Once approved, anyone can join via the public **Join on the Web** / **Join on Android** link or find the beta on Google Play.

## Closed testing track (`Testing → Closed testing`)

1. Testing → Closed testing → Create track (or use "Alpha").
2. Upload **`app-release-bundle.aab`** (version `1.2.2`, version code `16`). It includes the Health Connect bridge and the native scale connection, and needs Android 8 (API 26) or later.
3. Testers: add an email list, then share the opt-in link with testers.
4. A new personal developer account must run a closed test with at least 12 testers for 14 days before it can apply for full Production access.

## Still to check before inviting testers

- [ ] Forwarding set up for `privacy@treise.app`, and a test email arrives
- [ ] Whoop sign-in and sync on the Pixel
- [ ] Fitbit sign-in and sync on the Pixel
- [ ] AI coach answers on the Pixel (Download, then ask a question)
- [ ] Renpho scale on the Pixel, in the Play app: tap Pair and allow Nearby devices; step on the scale and tap it in the list; check "Scale connected"; weigh in and check it saves. Then force-stop the app, reopen it, tap Log weight: it should say "Listening for your scale" with no prompt, and stepping on should save.
- [ ] Fitbit / Pixel Watch: record a 20+ minute walk or ride on the watch, open Treise, and check it appears as the active day (and only once if Health Connect is on too)
- [ ] Health Connect: submit the declaration, install 1.2.0 from the testing track, turn it on in Activity apps, log a ride in Health Connect (or Google Fit / Samsung Health) and check it appears
