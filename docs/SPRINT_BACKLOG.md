# Sprint backlog (prioritised)

Legend: **P0** before next App Store release · **P1** next sprint · **P2** later. ☐ = not done.

## P0 — gates for release
1. ☐ **Device test of this branch**, esp. upgrade-over-live (`MANUAL_TEST_CHECKLIST.md` A, C). *Owner + me.*
2. ☐ **Confirm the live build's source commit** and reconcile unmerged branches (`develop`, `claude/*`).
3. ✅ **Native build** on Xcode 27.2 verified in the simulator (no ad SDKs / ATT); version 1.0.1 (4) consistent incl. in-app label (test-enforced). ☐ Archive + TestFlight upload still to do.
4. ☐ **Owner approves privacy wording**; update `privacy.html`, in-app text, App Store privacy answers.
5. ☐ **Supabase access review**: RLS, `delete-user` function, keep-alive so the free project cannot pause again.
6. ✅ CI runs on every push (Node 22/24 + WebKit e2e + Supabase health on change).
7. ☐ **Activate the daily Supabase health schedule** (needs the workflow on `main`; `MONITORING.md`) and enable failed-workflow notifications.
8. ☐ **App Review risk 5.1.1(v)** for mandatory registration: decide the justification / demo account (`RELEASE_CHECKLIST.md` §5).
9. ☐ **Verify `delete-user` Edge Function** deletes the auth user (throw-away account).
10. ☐ **Manual backup of both Supabase projects** per `BACKUP_PROCEDURE.md`.

## P1 — reliability & match-day polish
7. ◐ **Native plugins installed (Capacitor-8-compatible: keep-awake 8.0.1, local-notifications 8.3.1, haptics 8.0.2) and wired; logic is tested with faked plugins. STILL NEEDS a device test** (locked-phone notification delivery, wake lock, haptics — `MANUAL_TEST_CHECKLIST.md` D/H). Original note: **Install native plugins** and test on device: `@capacitor-community/keep-awake` (if WKWebView wake-lock proves unreliable), `@capacitor/local-notifications` (yellow-card expiry while locked — iOS cannot run JS in the background, so a *scheduled local notification* is the only way), `@capacitor/haptics`. JS hooks already exist (`scheduleCardAlerts`, `acquireWakeLock`, `notifyHaptic`). Needs notification-permission prompt wording and `NSUserNotificationsUsageDescription`-style copy review.
8. ✔ **Real-browser E2E** done: Playwright WebKit at 375×667, 390×844, 430×932, network mocked (`npm run test:e2e`, CI job `e2e`). Remaining: Playwright WebKit is not WKWebView, so device runs are still needed. Original: **Real-browser E2E** (Playwright WebKit) replacing jsdom for layout/touch checks and a screenshot pass on iPhone SE/13/15 Pro Max viewports.
9. ✔ **Dark mode (Auto/Light/Dark setting) + measured contrast** (axe WCAG AA, light and dark, 3 viewports). Outdoor sunlight legibility still needs a real-sun check. Original: **Dark-mode / outdoor contrast audit** with a measured tool (only the light-mode `--lbl3` and card pill colours were adjusted).
10. ◐ **Accessibility**: dialog focus moved/trapped/restored, background inert, Escape, live-region score announcements, labels, 44pt targets, pinch-zoom allowed — automated; VoiceOver and Dynamic Type on device still to do. Original: **Accessibility pass with VoiceOver**: ovl/dialog focus management (`role=dialog` added, but focus is not trapped/restored), live-region announcements for score changes, Dynamic Type.
11. ✔ **Edit event** (team, scorer/kicker, type, minute, conversion outcome; undo/delete kept; works for finished/history matches). Original: **Edit event** (change scorer/team/minute) — today you can delete & re-add, change a conversion result, and undo.
12. ☐ **Event-less score correction** ("set score to 12–7") if coaches want it; currently corrections go through events so score ≡ timeline.
13. ☐ History: "resume a finished match by mistake" (re-open from history) — risky for data integrity; design first.
14. ☐ Teamsheet import: **unhide the ↑ Upload buttons** (code is ready and unit-tested, UI entry is hidden as in the baseline) after testing against 5 real club PDFs/DOCX; paste-text box and a review screen; test against 5 real PDFs/DOCX from clubs (parser is heuristic).
15. ☐ Squad > 23 players / non-numeric shirt (sevens, subs) — current model is slots 1–23.

## P2 — structure & performance
16. ◐ Inline handlers **removed** (registry-dispatched). CSP **investigated, not enforced** — see `SECURITY_CSP_AND_DEPENDENCIES.md`; enforcement needs a WKWebView test.
17. ☐ Split `index.html` CSS into `styles.css` and the markup of overlays into templates; move `app.js` rendering into `ui-*.js` modules (match, setup, settings).
18. ☐ IndexedDB: **not needed now** — localStorage holds ~5 MB; a match is a few KB (estimate, not measured on device); export + quota warnings exist. Revisit when branded-scorecard images or season analytics need blob storage (see monetisation).
19. ☐ Lazy-load `vendor/supabase.js` (222 KB): **no longer an option** — authentication is mandatory and needed at launch for the gate/verification.
20. ☐ Android: decide support; remove or use the unused foreground-service plugin; build in Android Studio.
21. ✔ `npm audit` triaged: all dev/build-tooling, none in the shipped bundle (`SECURITY_CSP_AND_DEPENDENCIES.md`). Open: deliberate Capacitor 8.3→8.7 upgrade with device test.

## Product / growth
22. ☐ Monetisation sprint using `MONETISATION_PLAN.md`.
23. ☐ Distribution: only 32 downloads in six months. App Store listing/ASO (screenshots without ads, keywords: "rugby timer", "yellow card timer", "rugby scorer"), 2–3 club WhatsApp/Facebook-group posts, a short "how coaches use it" video. Cheapest lever, £0.

## Decisions awaiting the owner
* **D1** Merge `feature/reliability-optimisation` into `main`? (no merge was done)
* **D2** Privacy wording & single contact address (`PRIVACY_REVIEW.md`).
* **D3** Native plugins: installed as approved; accept after device test.
* **D8** Pinch-zoom is now allowed (viewport no longer has `user-scalable=no`) for accessibility. Accept?
* **D9** Enforce a CSP in a TestFlight build first?
* **D4** Legacy in-progress matches restore *paused* (clock value saved at last event). Accept?
* **D5** Recovery threshold: ask the coach when the app was away > 15 s with the clock running (adjustable constant `RECOVERY_GAP_MS`).
* **D6** Keep JSON backup free (recommended) or make it premium.
* **D7** Keep Android in scope?
* **D10** 30-day offline window (`AUTH_ARCHITECTURE.md`).
* **D11** Capacitor 8.3 → 8.7 patch upgrade (clears dev-tool advisories): do it in its own commit with a simulator + device pass? (Recommended after 1.0.1.)
* **D12** Add the notification/keep-awake/haptics sentences to the privacy policy (`PRIVACY_REVIEW.md` addendum).
* **D13** Activate the health check on `main` (cherry-pick two files, no app change).
* **D14** Confirm 1.0.1 / build 4 / Android code 2 exceed the uploaded versions.

## Owner decisions recorded (16 Dec 2026)
Approved: monitoring workflow on `main` (done, 3 files only, commit 3095205); 30-day offline window; mandatory authentication retained for now; Capacitor upgrade deferred; pinch-to-zoom retained; JSON backup stays free; iOS first, Android distribution deferred; version 1.0.1 / build 4 subject to checking uploaded builds; **no** merge of the feature branch into `main`; **no** App Store submission.
Open follow-ups: choose SMTP provider + sender domain (`SUPABASE_DASHBOARD_AUTH_SETUP.md`); decide on cloud sync (`CLOUD_SYNC_PROPOSAL.md`); confirm uploaded build numbers; follow `UPGRADE_SAFETY_PROCEDURE.md` before installing on the phone.

## Update 17 Dec 2026 — access levels and cloud backup
Decided: **Quick Match** (no account) · **Touchline** (free account, saved data) · **Pro Coach** (future). Cloud backup **Phase 1 approved** (implemented locally, not applied). Done on `feature/reliability-optimisation`: Quick Match flows, per-account local data, pending-save across registration/confirmation, device-pool claim, backup engine + migration + tests, docs.
New open items:
20. ☐ **Approve + apply** the cloud-backup migration to the authentication project (separate approval; run on a local Supabase first).
21. ☐ **Privacy:** approve the drafted text (`PRIVACY_REVIEW.md` addendum), default for player names (now OFF), ICO fee, App Store label (User Content), single contact address, region claim.
22. ☐ Real-iPhone pass of `MANUAL_TEST_CHECKLIST.md` §J (Quick Match, shared device, upgrade ×2, backup on two devices).
23. ☐ Custom SMTP + redirect URL + templates (`SUPABASE_DASHBOARD_AUTH_SETUP.md`) — still the top registration blocker.
24. ☐ Phase 2 (later): multi-device live sync of fixtures, true two-connection concurrency test on a local Supabase.
Decision **D15**: default for "Also back up player names" (OFF now). **D16**: withdrawn (Quick Match removed).

## Update 18 Dec 2026 — account-first release (Issue #3)
Decided: sign-in is **mandatory**, no guest/Quick Match; every feature free incl. cloud backup/restore and JSON export; Pro is a later branch. Done on `feature/reliability-optimisation`: gate cannot be dismissed, Quick Match removed, held/live matches adopted safely, sign-out/delete return to the gate, tests and docs updated, staging smoke script (`CLOUD_BACKUP_STAGING_RUNBOOK.md`).
Nick's next steps, in order:
25. ☐ **Custom SMTP + redirect URL + templates + min password 8** (`SUPABASE_DASHBOARD_AUTH_SETUP.md`), then a real signup → confirm → reset on a phone. *Nothing else matters until this works.*
26. ☐ **Verify `delete-user`** (`AUTH_AND_BACKUP_REVIEW.md` §4) with a throw-away account.
27. ☐ **Create a staging Supabase** (local `supabase start`, or a throw-away project), apply the migration there, run `node scripts/staging-smoke.js` (14 PASS) — `CLOUD_BACKUP_STAGING_RUNBOOK.md`.
28. ☐ Decide: (per-user cap now 5 MB — done 19 Dec), App Store review account + notes for mandatory login (5.1.1(v)), privacy wording and contact address, default for player names (OFF).
29. ☐ Real-iPhone pass of §J; TestFlight; upgrade over the App Store build.
30. ☐ **Production migration and flipping `syncAvailable`: NOT authorised.** Needs your explicit approval after 25–29.
Still open from Issue #3 (not in this change): club/team autofill UX and reusable team sheets (P0 list), Pro set pieces (P1).

## Update 19 Dec 2026 — feature freeze; cloud backup validated locally
Feature development is frozen (owner approved the free version's functionality and design). Done: local staging stack + 14/14 smoke + live two-install validation + rehearsed rollback; production plan written (`CLOUD_BACKUP_PRODUCTION_PLAN.md`). Item 27 (staging) is **done locally**; a hosted throw-away project is still recommended. Still the owner's: items 25 (SMTP — done 19 Dec by owner), 26 (`delete-user`), 28 (privacy/App Review decisions), 29 (iPhone/TestFlight), 30 (**production migration approval**).

## Update 18 Dec 2026 — validation repeated on the full local Supabase stack (Docker, genuine Auth)
`supabase start` (real GoTrue, gateway, PostgREST, Mailpit); migration re-applied from scratch; 14/14 smoke; 11 live two-install tests + 4 new genuine-Auth tests (six-digit registration, reset, no enumeration) pass, 3 repeat runs; 325/325 unit+integration, 195/195 browser. No product bugs found. Remaining blockers are owner-side only: `docs/CLOUD_BACKUP_PRODUCTION_PLAN.md` approval, production dashboard check, `delete-user` function, privacy wording, real-iPhone pass.
