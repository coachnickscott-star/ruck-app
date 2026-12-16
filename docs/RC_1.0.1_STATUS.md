# Release candidate 1.0.1 — status and blockers
Prepared on Linux (no Xcode, no iPhone). **Nothing has been merged to main, no production DB migration applied, nothing submitted to Apple.**

## What the RC contains
* Access model (already implemented in `764014e`/`95b5d48`, reviewed and re-verified here): **Quick Match** (no account; temporary active/pending match only; four full-time choices; match preserved across registration, e-mail confirmation and restart) and **Touchline** (free account: per-account local history/teams/squads/fixtures, event editing, JSON backup, offline for ≤30 days after sign-in). Local data is isolated per account; legacy data is claimed once.
* All reliability/native/accessibility work from the previous sprint (keep-awake, haptics, yellow-card notifications, dark mode, focus management, event editing, recovery).
* **Cloud backup is shipped OFF** (`CONFIG.syncAvailable:false`); the code and the *unapplied* migration `supabase/migrations/20261217000000_cloud_backup.sql` are inert. Do not apply the migration for this release.
* Info.plist: added `ITSAppUsesNonExemptEncryption = NO` (you must confirm that declaration). Quick Match home card no longer implies cloud backup.
* Versions: 1.0.1 / iOS build 4 / Android 1.0.1 (2), enforced by `test/version.test.js`. Bundle ID unchanged.

## Verification (Linux, this session)
| Check | Result |
|---|---|
| `npm run check` | pass |
| `npm test` (jsdom/unit/integration, incl. Quick Match, shared-device isolation, auth, RLS/sync suites) | **258 / 258** |
| Playwright WebKit, 3 iPhone viewports, network mocked | **164 / 165** first run; the single failure (axe scan, large viewport, under 4-worker load) passed 16/16 in isolation — an intermittent timing flake; CI retries once. |
| GitHub CI on `95b5d48` (Node 22 + 24 + e2e) | green |
Final CI result for the RC commit is recorded in the final report.

## Your actions tonight (Mac), in order
Commit to archive: the head of `feature/reliability-optimisation` (shown in the final report; CI green). Cloud backup is OFF; do **not** apply the Supabase migration.
1. **Safety net (10 min):** export a JSON backup from the live app if it has one (the App Store build has none — use the encrypted Finder backup + screenshots of teams/history) — `UPGRADE_SAFETY_PROCEDURE.md` A–B. Never delete the app from your phone.
2. **Publish the new privacy policy** at the URL App Store Connect uses (blocker B1); read it once for contact address/wording.
3. **Supabase dashboard (20 min):** custom SMTP, Redirect URL `ai.rugbycoach.app://auth-callback`, min password 8, the two e-mail templates — `SUPABASE_DASHBOARD_AUTH_SETUP.md` §1–4. Create the **App Review demo user** with *Auto Confirm* (`APP_STORE_SUBMISSION_PACK_1.0.1.md`). Confirm `delete-user` exists (Edge Functions).
4. **Build:** `git fetch && git checkout feature/reliability-optimisation && npm ci && npm test && npx cap sync ios && npx cap open ios`; `git status` must stay clean — `XCODE_ARCHIVE_UPLOAD_CHECKLIST_1.0.1.md` §1–3.
5. **Xcode:** same signing Team as the live app, version 1.0.1, build 4 (raise only if App Store Connect already has ≥4), Product → Archive → Validate → Upload (§4). Read any privacy-manifest warning.
6. **TestFlight install over the live app** and run `ACCEPTANCE_CHECKLIST_1.0.1.md` (Gate 1 first). Any FAIL → stop.
7. **App Store Connect:** paste listing text, App Privacy (Email Address only; tracking No), review notes + demo credentials, attach build, **Manually release**. Submitting is your decision.

## Genuine blockers / decisions before submitting tonight
* **B1 — Privacy policy URL.** The App Store requires a live policy. The new `privacy.html` (no ads, accounts, Quick Match, deletion) exists only on this branch; the live one (GitHub Pages, presumably from `main`) is the old “Ruck/AdMob” text. You must publish the new page at the URL registered in App Store Connect (merging to main was forbidden, so I did not). Approve the wording first (`PRIVACY_REVIEW.md` open items: contact address, controller identity, region).
* **B2 — Registration e-mail delivery.** Supabase's default sender only delivers to your team and is capped at 2/hour; real coaches will not receive confirmation e-mails (probable cause of the original 1★ review). Custom SMTP + redirect URL `ai.rugbycoach.app://auth-callback` + templates per `SUPABASE_DASHBOARD_AUTH_SETUP.md` are needed. Quick Match works without it, so this limits registration, not submission — but the demo account must be created with *Auto Confirm* and reviewers cannot test registration end to end without it.
* **B3 — `delete-user` Edge Function** source is not in the repo; Apple requires working account deletion. Verify with a throw-away account (acceptance item 14).
* **B4 — Device testing.** Notifications on a locked phone, wake lock, haptics, Keychain across reboot, upgrade-in-place over the live build and VoiceOver are unverified until you test on the iPhone (`ACCEPTANCE_CHECKLIST_1.0.1.md`). TestFlight upload does not itself submit to review.
* **B5 — Xcode-only risks** (privacy manifest warnings, Package.swift drift) in `XCODE_ARCHIVE_UPLOAD_CHECKLIST_1.0.1.md`.
* Non-blocking: `npm audit` findings are dev tooling only (`SECURITY_CSP_AND_DEPENDENCIES.md`); CSP is not enforced.

## Security & privacy review summary
* No credentials in the bundle (CI guards for secrets/ad SDKs/guest strings/inline handlers). Session in Keychain; Quick Match collects nothing and sends nothing; the only network calls are Supabase auth and club search (typed text while online).
* Local data (teams, player names — possibly children) is unencrypted localStorage under iOS data protection, scoped per account; sign-out keeps it on the phone. Stated in the policy.
* App Privacy label: Email Address only (see submission pack). Do not declare User Content until cloud backup is enabled.

## Document index
`APP_STORE_SUBMISSION_PACK_1.0.1.md` (description, privacy answers, review notes, demo account) · `RELEASE_NOTES_1.0.1.md` · `XCODE_ARCHIVE_UPLOAD_CHECKLIST_1.0.1.md` · `ACCEPTANCE_CHECKLIST_1.0.1.md` · `UPGRADE_SAFETY_PROCEDURE.md` · `SUPABASE_DASHBOARD_AUTH_SETUP.md` · `RELEASE_CHECKLIST.md` · `PRIVACY_REVIEW.md`.
