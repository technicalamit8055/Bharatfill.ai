# Citizen app — Google Play release checklist

The first Play Store release of `apps/mobile` (the citizen app **BharatDoc**,
package `ai.bharatfill.citizen`). Status as of 2026-12-06.

The package name can never change after the first upload. The listing title and launcher name
can.

## 1. Done in the repo

| Item                   | Where                                                                                                                                                                                                                           |
| :--------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Launcher icon          | `apps/mobile/assets/app-icon/` from `scripts/generate-app-icons.mjs`: legacy icon, adaptive foreground/background, Android 13 themed (monochrome) icon, notification icon, 512 px store icon                                    |
| Release config         | `app.json`: `android.versionCode`, `adaptiveIcon`, `expo-notifications` plugin (icon + colour)                                                                                                                                  |
| Permissions Play flags | `app.json` `android.blockedPermissions`: `SYSTEM_ALERT_WINDOW`, legacy storage, `READ_MEDIA_*`, `RECORD_AUDIO`. Photos come through the system photo picker and files through the file picker, so no media permission is needed |
| Version codes          | `eas.json`: `appVersionSource: remote`, `production.autoIncrement`: every production build gets the next version code                                                                                                           |
| Build environments     | `eas.json` profiles read EAS environment variables (`development`, `preview`, `production`)                                                                                                                                     |
| Submit                 | `eas.json` `submit.production`: uploads to the **internal** track as a **draft**                                                                                                                                                |
| Privacy policy page    | `apps/web/app/legal/app-privacy` (en + hi), public                                                                                                                                                                              |
| Account deletion page  | `apps/web/app/legal/delete-account` (en + hi), public. Play requires a web page for apps with accounts                                                                                                                          |
| In-app disclosure      | Profile → About: "not a government app" line and a **Privacy policy** button (cloud builds; `lib/legal/links.ts`)                                                                                                               |
| 16 KB page size        | Checked on the 2026-12-03 release APK: all 32 arm64 native libraries have 16 KB-aligned load segments                                                                                                                           |

Rerun `node apps/mobile/scripts/generate-app-icons.mjs` if the logo changes. A local
`expo run:android` build picks up icons and blocked permissions only after `npx expo prebuild`
(then re-apply the CMake path fix for this PC).

## 2. Only the owner can do these (blockers)

1. **Legal review before publishing the privacy policy.** It states what the design docs say.
   Confirm or change, then update `apps/web/messages/{en,hi}.json` → `legal.appPrivacy`:
   - the server and an AI provider read every synced document (`VAULT_BRIDGE_DESIGN.md` §13, 11);
   - centres keep copies of synced documents (§18–19), and what happens to them on account deletion;
   - no age restriction (D11; DPDP §9 parental consent);
   - family members' documents stored on the phone;
   - Google ML Kit usage metrics (`CITIZEN_MOBILE_APP_SPEC.md` §8).
2. **Make the policy true before launch.** It promises account deletion within 24 hours and a
   24-month inactivity sweep, both run by `/api/jobs/run`. Schedule it in production. The sweep's
   30- and 7-day warnings also need to be built and sent.
3. **SMS sign-in.** DLT-registered SMS gateway on Supabase's Send SMS hook (D9). Until then a
   cloud build cannot sign anyone in. Sign-in can be skipped, so the rest of the app still works.
4. **`VAULT_MASTER_KEY`** provisioned in production and backed up.
5. **Deploy the web app** so `https://<your domain>/legal/app-privacy` and
   `/legal/delete-account` are live. Set `NEXT_PUBLIC_SUPPORT_EMAIL` to a real inbox: the pages
   show it as the data contact, and the deletion page promises to act on emails sent there.
6. **Play Console developer account.** A personal account opened after November 2023 must run a
   **closed test with at least 12 testers for 14 days in a row** before it can apply for
   production. An organisation account (needs a D-U-N-S number) skips this.
7. **Expo account and signing.** From `apps/mobile`:
   ```bash
   npx eas-cli login
   npx eas-cli init                      # writes extra.eas.projectId into app.json: commit it
   npx eas-cli credentials -p android    # let EAS create the upload keystore, then download a backup
   npx eas-cli env:create --environment production --name EXPO_PUBLIC_SUPABASE_URL --value <url> --visibility plaintext
   npx eas-cli env:create --environment production --name EXPO_PUBLIC_SUPABASE_ANON_KEY --value <key> --visibility plaintext
   npx eas-cli env:create --environment production --name EXPO_PUBLIC_BHARATFILL_API_URL --value https://<your domain> --visibility plaintext
   ```
   `apps/mobile/.env` is gitignored, so EAS cloud builds never see it. Without these three
   values a production build is the offline app: no sign-in, no sync, no scheme list, and no
   privacy-policy button.
8. **Device passes** from `docs/ROADMAP.md` (citizen app, "On a device") and
   `docs/QA_CHECKLIST.md` Scenario 12, on a release build with fake documents only.

## 3. Build and upload

```bash
cd apps/mobile
npx eas-cli build -p android --profile production    # .aab, version code bumped by EAS
npx eas-cli submit -p android --profile production   # draft on the internal track
```

The first upload to a new app must be done by hand in Play Console (Test and release →
Internal testing → Create release, upload the `.aab`). `eas submit` works after that, using a
Google Cloud service-account key added with `eas credentials`.

Then: internal testing → closed testing (12+ testers, 14 days, for a personal account) →
production.

## 4. Play Console forms (drafts)

**App access.** Most of the app works without signing in. For the review, add a Supabase test
phone number with a fixed code (Supabase → Authentication → Phone → test numbers) and give it in
App access with these steps: Profile → tap the account card → enter the number → enter the code.

**Ads:** No. **Category:** Productivity. **Target audience:** 18 and over (keeps the app out of
the Families policy; legal still owes a view on D11). **Government apps:** the app is not a
government app and does not act for one.

**Content rating:** the IARC questionnaire. No violence, sexual content, gambling, user chat or
location sharing, so it should rate Everyone / 3+.

**Data safety (draft, for legal review).** "Collected" means it leaves the phone; data handled
only on the phone (ML Kit text reading, Opportunities details, app lock) is not declared.

| Data type                | Collected                              | Shared                                                  | Required?               | Purpose                               |
| :----------------------- | :------------------------------------- | :------------------------------------------------------ | :---------------------- | :------------------------------------ |
| Name                     | Yes                                    | With centres the user approves                          | Optional (sign-in only) | App functionality                     |
| Phone number             | Yes                                    | With centres the user approves                          | Optional (sign-in only) | App functionality, account management |
| Files and docs           | Yes (synced form documents)            | With centres the user approves; read by an AI processor | Optional (sign-in only) | App functionality                     |
| App info and performance | Yes (Google ML Kit, via Play services) | No                                                      | Required                | Analytics (Google's)                  |

Also answer: data encrypted in transit, **yes**; users can request deletion, **yes** (link
`/legal/delete-account`). Copy the exact ML Kit categories from Google's ML Kit "data
disclosure" page. Under Play's definitions, transfers to service providers, and transfers the
user starts (approving a centre), may not count as "sharing". Legal decides.

**Store listing, English**

- Title (≤ 30): `BharatDoc: Document Scanner`
- Short description (≤ 80): `Scan, keep and safely share your documents for government forms.`
- Full description:

  > Scan your Aadhaar, PAN, certificates and marksheets with your phone camera, or add a PDF
  > or photo. BharatDoc straightens and cleans each page, keeps it encrypted on your phone, and
  > makes passport photos, signatures and ID cards at the sizes forms ask for.
  >
  > • Scan many pages into one PDF, with crop, rotate and colour filters
  > • Encrypted vault with folders, search and expiry reminders
  > • App lock with fingerprint, face or PIN
  > • Safe Share: send a copy stamped with its purpose, Aadhaar number covered
  > • Opportunities: exams and schemes that may suit you, with links to the official portal
  > • Optional sign-in to share your documents with a cyber cafe or Common Service Centre you approve
  >
  > BharatDoc is a private app made by Bharatfill. It is not a government app and is not affiliated with any
  > government department. It never applies, submits a form or pays for you. Each scheme links
  > to its official government portal, which is the source of its information.

**Store listing, Hindi:** add it as a translation in Play Console.

- Title: `BharatDoc: डॉक्यूमेंट स्कैनर`
- Short description: `सरकारी फ़ॉर्म के लिए अपने दस्तावेज़ स्कैन करें, सुरक्षित रखें और शेयर करें।`
- Full description: translate the English text above. Keep the not-a-government-app paragraph
  word for word in meaning.

**Graphics still needed** (owner, or ask for them to be made):

- App icon 512 × 512: `apps/mobile/assets/app-icon/store-icon-512.png` (done)
- Feature graphic 1024 × 500 (no text over 30 % of it)
- 2–8 phone screenshots from a release build with **fake documents only**
- No Indian flag, national emblem or government logos in the icon, feature graphic or
  screenshots. Play treats them as implying government affiliation (Misrepresentation policy).
  The sign-in artwork uses a flag and a tricolour skyline, so leave those screens out of the
  screenshots.

## 5. Name

The app is **BharatDoc** (product owner, 2026-12-06): launcher name, Play title and in-app copy.
The company behind it, and the operator product, stay **Bharatfill**: the privacy policy says the
app is "made by Bharatfill", and the sign-up consent names Bharatfill as the one keeping the data.
Package `ai.bharatfill.citizen`, URL scheme `bharatfill` and the EAS slug are internal and unchanged.
