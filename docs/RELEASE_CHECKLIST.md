# Release checklist (native build & App Store)

> **1.0.1 release-candidate note (feature freeze):** for tonight use `docs/RC_1.0.1_STATUS.md` ("Your actions tonight") and `docs/XCODE_ARCHIVE_UPLOAD_CHECKLIST_1.0.1.md`. Where this older checklist disagrees (merge to `main` first; version "1.1.0"; the "1.3.0" in-app label; cloud backup "if enabled"), the newer documents win: archive from `feature/reliability-optimisation`, version **1.0.1 / build 4**, cloud backup **OFF**, no merge to `main`.


Nothing here has been done: no native build was possible on the machine that produced this branch (Command Line Tools only; no Xcode, no Android SDK), and no App Store submission has been made.

## 0. Before building
- [ ] Owner confirms which commit/branch the live App Store build (version 1.0 / build 3 in Xcode; "1.3.0" in-app label) was made from; compare with `main` (`489a2e7`). Merge anything wanted from `develop`, `claude/great-ramanujan-t6zp6r`, `claude/improve-try-logging-rpccr` consciously — they contain unmerged commits.
- [ ] Owner approves this branch → merge to `main` (not done).
- [ ] Complete `docs/MANUAL_TEST_CHECKLIST.md` on a device build (section A — upgrade over the live version — is the gate).
- [ ] Owner approves the privacy wording in `docs/PRIVACY_REVIEW.md`; publish the new `privacy.html` at the URL registered in App Store Connect.

## 1. Build (macOS with Xcode ≥ the version required by Capacitor 8 / current App Store rules)
```bash
git checkout main && git pull
npm ci
npm test
npx cap sync ios
npx cap open ios
```
- [ ] In Xcode: *Product → Clean Build Folder*, resolve Swift packages (CapApp-SPM now depends only on `capacitor-swift-pm 8.3.0`).
- [ ] Confirm the build **no longer links GoogleMobileAds** and `Info.plist` has no `GADApplicationIdentifier`, `SKAdNetworkItems` or `NSUserTrackingUsageDescription` (they were removed on this branch).
- [ ] Bump **MARKETING_VERSION** (e.g. 1.1.0) and **CURRENT_PROJECT_VERSION** (> 3, and greater than the live build). Update the "App Version" row in `www/index.html` Settings (currently `1.3.0`, which does not match Xcode).
- [ ] Bundle ID `ai.rugbycoach.app`, signing team and provisioning unchanged.
- [ ] Archive → Validate → upload to TestFlight. Install the **TestFlight build over the live App Store build** on a real phone and repeat checklist section A.

## 2. App Store Connect
- [ ] **App Privacy**: remove "Advertising Data / Device ID / Usage Data → used for third-party advertising / tracking". Remaining: Contact Info → Email (all users are registered), linked to the user, *not* used for tracking. **If cloud backup is enabled, also declare User Content (teams, squads and match records, which can include player names), linked to the user, for App Functionality.** Confirm after reading `docs/PRIVACY_REVIEW.md`.
- [ ] Remove the App Tracking Transparency declaration ("Does this app track users?" → No).
- [ ] Update the App Store description / what's new: **a free account is required; teams, squads, fixtures and history are saved to it, with free backup and restore**; works offline (30 days between online check-ins); undo; no ads.
- [ ] Reply to the negative review about registration failure once the fix is live.
- [ ] **Review notes: explain that an account is central** (saved teams/sheets, history, backup and restore; guideline 5.1.1(v)) **and include a working demo account** (e-mail + password, already confirmed) so the reviewer can see Touchline features. Create it by hand in Supabase; do not commit it.
- [ ] Release manually (not automatically) after TestFlight sign-off.

## 2b. Authentication prerequisites (blockers)
- [ ] Supabase → Authentication → URL Configuration → Redirect URLs contains `ai.rugbycoach.app://auth-callback` (not changed by this branch).
- [ ] Reset-password e-mail template includes `{{ .Token }}` (enables in-app code entry); confirmation e-mail works end to end on a real device.
- [ ] `delete-user` Edge Function deployed and verified (deletes the auth user).
- [ ] Offline window (30 days) approved by the owner; privacy text approved (`docs/PRIVACY_REVIEW.md`).
- [ ] Tested on a real iPhone: Keychain persistence across restarts / reboot; upgrade over the App Store build (`docs/MANUAL_TEST_CHECKLIST.md` §A–B).

## 3. Android (not published; optional)
- [ ] `cd android && ./gradlew assembleDebug` (needs JDK 17+ and Android SDK). AdMob meta-data and dependency were removed; `capacitor.settings.gradle` regenerated.
- [ ] Decide whether to keep `@capawesome-team/capacitor-android-foreground-service` (declared in the manifest, never called by JS).

## 4. Supabase (owner)
- [ ] Complete the "Supabase review checklist" in `docs/TECHNICAL_AUDIT.md` (RLS, `delete-user` function).
- [ ] Consider a keep-alive/health plan so a free-tier project is not auto-paused again (this caused the original registration failure). The app no longer depends on it for core use.

## 5. App Review: account registration (read before submitting 1.0.1)
**Status after the 18 Dec 2026 decision (Issue #3): the 5.1.1(v) risk is back and accepted.** Sign-in is mandatory, so a reviewer may ask for guest access. Our position: the account is central (saved teams/squads/fixtures and history per account, restore, JSON backup, and free cloud backup once enabled). Mitigations: review notes that say so, a working confirmed demo account, and *Sign-in required* ticked in App Store Connect. Do **not** silently reintroduce guest mode; if Apple insists it is an owner decision. The bullets below remain relevant. The older concern text follows for the record.
* **Guideline 5.1.1(v)** (account-based apps): Apple asks that apps which do not include significant account-based features let people use them without logging in. Today the account protects only **club search, password recovery and the future premium tier**; teams, matches and history are stored locally. **This is the main rejection risk.** Mitigations, in order of strength: (a) explain in the *App Review notes* what the account is for (cloud club directory, identity for the Pro tier, device-independent sign-in) and that offline use is supported after sign-in; (b) ship a visible account-based benefit in 1.0.1 or state the roadmap; (c) fall back to an optional account (the owner has decided against this).
* **Account deletion (5.1.1(v)):** in-app deletion exists (Settings). It depends on the `delete-user` Edge Function actually deleting the auth user. **Verify against the real project with a throw-away account** (checklist B) before submitting.
* **Demo account:** provide working credentials in App Review notes (a confirmed e-mail account; reviewers cannot receive your e-mails). Keep it alive; do not let the Supabase project pause.
* **Sign in with Apple** is only required when the app offers third-party/social sign-in. E-mail+password for your own account does not trigger it.
* **Privacy:** App Privacy "nutrition label" must declare *Contact Info → Email Address*, linked to the user, used for App Functionality (no tracking). No ATT prompt is needed: there is no tracking and no advertising SDK (verified in the built app).
* **Password reset/e-mail links** use the `ai.rugbycoach.app://auth-callback` scheme; the redirect URL must be allow-listed in Supabase or links will not return to the app.
* **Privacy policy URL** must be live and match the app (see `PRIVACY_REVIEW.md`).
* **Third-party share links** (WhatsApp / Facebook / X) are user-initiated and open outside the app; no SDKs.

## 6. Version & build numbers (1.0.1)
Consistent and enforced by `test/version.test.js`: npm 1.0.1, iOS MARKETING_VERSION 1.0.1 / build 4, Android 1.0.1 / code 2.
**Confirm** these exceed the latest uploaded values in App Store Connect and Play Console.

## 7. Mandatory account & cloud backup release blockers (18 Dec 2026)
- [ ] **Decision:** apply `supabase/migrations/20261217000000_cloud_backup.sql` to the *authentication* project (not applied; needs your approval). Until then the app ships with backup OFF (`syncAvailable:false`) and everything else works.
- [ ] If backup ships ON: privacy policy + in-app text published *at the same time*; App Privacy label updated (User Content); ICO registration decided; Supabase region claim verified.
- [ ] Two-device TestFlight test of backup/restore/conflict/delete (`MANUAL_TEST_CHECKLIST.md` §J).
- [ ] Account-first + upgrade checks on a real iPhone (§J): fresh-install gate, offline match for a signed-in coach, register with a real confirmation e-mail, sign-out/in, force-quit recovery, upgrade over the App Store build (signed-in user *and* a former no-account user).
- [ ] **Staging proof of cloud backup** (`CLOUD_BACKUP_STAGING_RUNBOOK.md`): 14 × PASS from `scripts/staging-smoke.js`. Production migration needs separate written approval.
- [ ] **Registration blockers** (`SUPABASE_DASHBOARD_AUTH_SETUP.md`): custom SMTP, redirect URL, templates, real signup/confirm/reset on a phone, `delete-user` verified (`AUTH_AND_BACKUP_REVIEW.md` §4).
- [ ] Registration e-mail delivery works for non-team addresses (custom SMTP) — still the top registration blocker (`SUPABASE_DASHBOARD_AUTH_SETUP.md`).

## 8. Sprint 2 additions (19 Dec 2026): clubs, default team, team sheets
- [ ] `docs/MANUAL_TEST_CHECKLIST.md` §K on a real iPhone (especially real team-sheet imports and the upgrade check).
- [ ] **Club directory (Nick):** the club search project returned 0 rows / no exposed tables to its public key — check `team_search_index` contents and RLS (`TEAM_MANAGEMENT.md`). Not a release blocker (manual entry and local suggestions work) but autocomplete from the directory will be empty until fixed.
- [ ] Review the privacy wording about account deletion erasing local data by default (`AUTH_AND_BACKUP_REVIEW.md` §5).
- [ ] Cloud backup stays OFF in production: staging smoke now expects **14 PASS** (epoch required, 5 MB cap) — `CLOUD_BACKUP_STAGING_RUNBOOK.md`.

## 9. Cloud backup release validation (19 Dec 2026)
- [x] Local staging stack built and the real migration applied (no hosted project touched); 14 / 14 smoke checks; live two-install tests (backup/restore, isolation, offline, conflicts, deletion, names off); rollback rehearsed — `TEST_REPORT.md`, `CLOUD_BACKUP_PRODUCTION_PLAN.md` §2.
- [ ] **Owner approval of `CLOUD_BACKUP_PRODUCTION_PLAN.md`** (§8) — nothing is applied to production until then.
- [ ] `delete-user` verified; privacy wording + App Privacy (*User Content*) for the backup-enabled build.
- [x] 14 smoke checks + live tests + genuine-Auth tests on the full local Supabase stack in Docker (18 Dec 2026).
- [ ] Optional: 14 smoke checks once on a hosted throw-away project (option B) — adds only the hosted platform and your SMTP.
- [ ] **Production dashboard matches the tested local Auth settings** (e-mail confirmation on, OTP length 6, both templates with `{{ .Token }}`, redirect `ai.rugbycoach.app://auth-callback`) — `SUPABASE_DASHBOARD_AUTH_SETUP.md`.
- [ ] Production: pre-flight → apply → post-flight → manual test (plan §4), then a separate build with `syncAvailable: true` (separate approval; TestFlight first).
