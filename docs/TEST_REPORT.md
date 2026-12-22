# Test report

Run date: 14 Dec 2026 (also green on GitHub Actions, Node 22) · Node v26.14 · macOS (Darwin 27.2) · jsdom 31.3 · `npm test`
Command: `node --test --test-force-exit test/`

## Automated results — **182 / 182 jsdom tests + 150 / 150 real-browser tests passing** (was 143 jsdom; 39 added this sprint)
Latest status for this branch is in the section “Sprint: native, editing, usability, e2e, security” at the end; the table below is the original per-suite description.

| Suite | Tests | Covers |
|-------|------:|--------|
| `test/engine.test.js` | 31 | start/pause/resume banking; idempotent start/pause (no duplicate runs); count-up & count-down; half-time; overtime; custom durations (+clamping); early and normal completion; device-clock-backwards; manual clock correction; **all scoring combinations**; deferred + corrected conversions; undo; event deletion; duplicate-tap (opId); legacy `ag` side; yellow cards (expiry, **across half-time in both directions**, pause, multiple simultaneous, no 2-card cap, duplicate rejection, custom length, expired-until-dismissed); recovery (paused / short gap / long gap × continue, last-seen, manual); history record |
| `test/storage.test.js` | 17 | legacy migration (teams, 30 matches, settings, account) with **legacy keys byte-identical afterwards**; idempotent migration; fresh install; no 30-match cap; duplicate-save protection; corrupt JSON quarantine; quota failure surfaced; legacy in-progress match → paused v2 state (+ cards); legacy half-time; finished legacy match not resurrected; export/import (no credentials, merge, no deletion); sign-out keeps data; active-match round-trip |
| `test/util.test.js` | 9 | HTML escaping with hostile input; id sanitising; unique ids; time format; fixture-URL validation (11 hostile URLs incl. 169.254.169.254, file:, javascript:); friendly errors; ICS parsing (folding, escapes, UTC vs floating); teamsheet parsing |
| `test/online.test.js` | 22 | library missing / `createClient` throwing; error **classification** (offline vs unreachable vs paused vs credentials vs expired link; retryable vs definitive); `verify()` keeps the session on thrown **and returned** network errors and wipes it only on definitive rejection; PKCE + secure-storage client options; sign-out wipes tokens even when the server call fails; redirect URL on sign-up / resend / reset; reset never enumerates accounts; deep-link whitelist (foreign/malformed URLs ignored, code exchange, recovery detection, expired-link errors); recovery code + password update; deletion wipes tokens only on success; club search |
| `test/smoke.test.js` | 17 | The **real `index.html` + scripts in jsdom with a fake clock**: fresh launch offline with no supabase; full offline flow (create team → start → score try+conv, pen goal → HT → 2nd half → FT → history); double Full-time saves once; undo / delete-with-confirm; **cancelling the leave dialog leaves the clock unchanged**; no duplicate intervals; multiple yellow cards across half-time with expiry flag; double-tap scorer; **kill & relaunch recovery (seamless, last-seen, continue, manual)**; migration from the published app's data; settings defaults persisted; **XSS** in team/player names and stored ids; **no ads / no AdMob / no overlay**; no CDN/CORS-proxy/Anthropic references; supabase present-but-unreachable; backup round-trip; wake-lock request/release |

CI: `.github/workflows/ci.yml` runs `npm ci`, a syntax check, the tests (Node 22 & 24) and a grep guard for secrets / ad SDKs. **It has not run on GitHub yet** — it runs on the first push.

## Baseline (before this work)
* `npm test` → `Error: no test specified` (exit 1). No tests existed.
* No build errors were observable: the app is static HTML. Native builds could not be run (no Xcode / Android SDK on this machine).

## Performance (measured with `tools/perf.js`, jsdom, 5 s of running clock with 2 yellow cards)

| Metric | Before (`489a2e7`) | After |
|--------|-------------------:|------:|
| JS/HTML/vendor bytes parsed at startup | 1,091 KB (pdf.js, pdf worker and mammoth always loaded) | 419 KB (PDF/DOCX libs lazy-loaded) |
| External requests needed to start | 2 (Google Fonts CSS, jsDelivr supabase) | **0** |
| DOM mutations / second while clock runs | 38.4 | 4.8 |
| Clock timer | 100 ms interval, always re-rendering | 250 ms interval, DOM touched only when the displayed second changes; stops when paused |

The jsdom numbers are relative indicators, not iPhone timings. Real-device launch time, memory and battery have **not** been measured.

## NOT verified by automation (a person must test on an iPhone)
See `docs/MANUAL_TEST_CHECKLIST.md`. In particular: screen lock / background timing on a real device, wake-lock behaviour in WKWebView, haptics, share sheet, keyboard and safe-area layout on small iPhones, outdoor readability, native build + install over the existing App Store version (data preservation), App Store review compliance.

## Known test limitations
* jsdom is not WebKit: layout, touch hit-targets, `visibilitychange` on real suspension and `Capacitor.Plugins.*` are simulated or absent.
* Timing tests use a fake `Date.now()`; they prove the arithmetic is suspension-proof, not that iOS delivers `visibilitychange` promptly.
* No Playwright / real-browser run (see backlog).

### Added for mandatory authentication
| Suite | Tests | Covers |
|-------|------:|--------|
| `test/session.test.js` | 11 | secure adapter writes **only** to the (strict) native plugin, this-device-only; failure ⇒ memory-only, never localStorage; native without plugin ⇒ memory-only; legacy plaintext session migration (idempotent, never lost on failure); offline-policy boundaries (30 days, never verified, clock moved back) |
| `test/auth.test.js` | 35 | real `index.html` + scripts in jsdom with a controllable Supabase fake and a fake native bridge: first-install gate (no guest UI anywhere); offline registration; validation; confirmation flow + resend + deep link; expired link; foreign deep links; wrong password / double-tap / service down / paused project; returning user offline (no network call blocks launch, banner, local features work); hanging server; >30 days offline; server-rejected session (data preserved); transient vs definitive errors; unexpected SIGNED_OUT; TOKEN_REFRESHED; live match never interrupted; foreground re-check; forgot-password (+ kill-before-save recovery), code reset; sign-out (offline, failed server call); deletion (offline, failure, success, erase-device); **upgrade** from App Store build (signed-in user, previous guest, rejected session); native secure-store only |
| `test/helpers.js` | – | shared jsdom harness, `makeNet`/`fakeLib`/`fakeCapacitor` (mirrors the real bridge: `Capacitor.Plugins.*`, strict `prefixedKey`) |

Mutation spot-checks (temporarily breaking the code and confirming tests fail): sign-out without token wipe, offline treated as expiry (both `getSession` and `getUser` paths), offline window ignored, native fallback to localStorage, gate ignoring a live match, PKCE disabled.

### Verified on the iPhone 17 simulator (iOS 27.2)
* Fresh install ⇒ “Create your account” gate; no way past it.
* Real Keychain round-trip through the app's own adapter: stored in the Keychain, **not** in localStorage, removed on request (throwaway self-test injected into the git-ignored build copy only, then removed).
* `ai.rugbycoach.app://` is recognised by iOS (“Open in RugbyCoach.AI?”).
* Not exercisable without human taps / a real mailbox: see `docs/MANUAL_TEST_CHECKLIST.md`.


## Sprint: native, editing, usability, e2e, security
Run on Linux, Node 22, jsdom + Playwright 1.63 WebKit. All network is mocked; no production account or Supabase project was touched.

### jsdom (`npm test`) — 182 / 182
New: `native.test.js` 16 (keep-awake, haptics, notification scheduling/cancel/permission with faked plugins), `edit.test.js` 13 (incl. a randomised score/stats invariant), `edit-ui.test.js` 8, `handlers.test.js` 2 (no inline handlers; every action registered), +1 regression in `smoke.test.js` (who-sheet left open after the kicker sheet).
Mutation spot-checks: removing the `phase==='running'` check or the `enabled` check in `syncCardAlerts` made `native.test.js` fail.

### Real browser (`npm run test:e2e`) — 150 / 150 (50 tests × 3 viewports)
WebKit, iPhone 15 profile at 375×667 (SE), 390×844 (standard), 430×932 (Pro Max). Mock backend in `e2e/fixtures.js`; any request to an unmocked host fails the test.
| Spec | Covers |
|---|---|
| `auth.spec.js` | gate with no guest path, sign-up/confirm, sign-in errors, offline returning user |
| `match.spec.js` | setup, try+conversion, penalty goal, undo, yellow cards, HT/FT, event edit (team, scorer, minute, conversion) with score/timeline/stats consistency, delete |
| `native.spec.js` | fake Capacitor bridge: wake lock acquire/release, haptics, permission explainer (never at launch), notification schedule/cancel on pause/resume/remove/finish |
| `session.spec.js` | kill & relaunch recovery, history open/delete, settings, JSON backup export/import |
| `usability.spec.js` | axe WCAG AA scan (light+dark), ≥44pt targets, no horizontal overflow, small-screen layout, ≥16px inputs, accidental-press protection, ghost-tap guard, focus trap/restore/Escape/inert, live-region announcements, dark mode |
| `csp.spec.js` | candidate CSP raises zero violations; proves it is enforced (not shipped) |

### Bugs found by this work and fixed
* **Pre-existing:** after choosing Penalty/Drop goal the “Who took the kick?” sheet stayed open (found by WebKit run; confirmed on the original code).
* **Pre-existing:** deleting the last match from History left the stale row in the DOM (`renderRecentMatches`).
* Match screen was not scrollable on small phones: the timeline was unreachable at 667pt height.
* Several tap targets <44pt; hidden sheets were in the tab order/accessibility tree; many unlabelled fields.

### NOT verified (needs Xcode / a physical device)
Real locked-phone notification delivery, WKWebView wake lock, real haptics, VoiceOver and Dynamic Type, outdoor sunlight legibility, pinch/focus zoom, Capacitor CSP compatibility, Android behaviour. See `MANUAL_TEST_CHECKLIST.md` D and H. Playwright WebKit is the same engine family but not WKWebView.

### Dependencies
`npm audit`: 9 findings, all build tooling (Capacitor CLI chain, `sharp`); none shipped. Triage in `docs/SECURITY_CSP_AND_DEPENDENCIES.md`.

## Free-version release preparation (December 2026) — results
**Automated:** jsdom/node `npm test` **191 / 191** (182 + 7 health-check + 2 version). Playwright WebKit **150 / 150** on both Linux CI *and* macOS WebKit locally (it was 129/150 on macOS before the fixes below: the failures were real WKWebView/Safari behaviours, not only test noise).
**CI:** `CI` (Node 22, Node 24, e2e) and `Supabase health` green on `6ab59d3`; rerun on the final commit (see report).
**Supabase health:** run once against both live projects from this Mac and once on a GitHub runner: both `healthy` (HTTP 200).

### Found by this pass and fixed
| Finding | Cause | Fix / test |
|---|---|---|
| Focus not returned to the control that opened a sheet | WKWebView/Safari do not focus a tapped button, so `activeElement` was `<body>` | `a11y.js` remembers the activated control; `usability.spec` |
| Tab trap leaked out of dialogs | relied on native Tab order (WebKit skips buttons) | explicit cycling |
| Edit-sheet selects 26 pt tall | native select ignored `min-height` | `select.ed-in{appearance:none}` + chevron |
| Settings "App Version 1.3.0" | stale literal | 1.0.1, `test/version.test.js` |
| iOS 1.0(3) / Android 1.0(1) / npm 1.0.0 disagreed | manual drift | all 1.0.1; test-enforced |
| e2e fragile on macOS | ghost-tap guard race; `canShare` takes the share-sheet path; canvas colour on `<html>` | tests wait/force the fallback/read root colour |
`playwright.config.js` keeps `retries: 1` in CI, which can mask a flaky test; consider 0 once stable.

### Native — verified on the iPhone 17 simulator (iOS 27.2, Xcode 27.2, unsigned Debug build)
* Clean build with `CODE_SIGNING_ALLOWED=NO`; `cap sync` finds 5 plugins; **all 5 registered** (`packageClassList` + symbols in the binary): SecureStorage, KeepAwake, App, Haptics, LocalNotifications.
* Launch → sign-in/registration gate on a fresh install, no black screen; `UISceneDelegateClassName = App.SceneDelegate` intact; no Capacitor faults in the log (only simulator cfprefs/UID noise).
* Built Info.plist: 1.0.1 (4), `ai.rugbycoach.app`; **no** tracking, SKAdNetwork, AdMob or ATT keys; no ad frameworks (only Capacitor, Cordova).
* iOS recognises `ai.rugbycoach.app://` (system "Open in RugbyCoach.AI?" prompt). Earlier: real Keychain write/read-back.
* Gotcha: a corrupt SwiftPM binary cache in an old derived-data folder gave "no XCFramework found"; a fresh derived-data path fixed it (not a code issue).

### NOT verifiable here — simulator limits or needs a person (no UI-driving tool available)
Tapping through flows in the simulator; the notification permission prompt and delivery while locked (simulator cannot lock/clock-skip realistically); real haptics; screen-wake behaviour; backgrounding mid-match and kill/relaunch recovery in the native shell (covered by jsdom/WebKit tests but not natively); e-mail links; Android build; CSP inside WKWebView; share sheet / WhatsApp hand-off; Files export. All listed in `MANUAL_TEST_CHECKLIST.md` §I.

## Account-first, per-account data and cloud backup (18 Dec 2026) — results
**257 / 257 jsdom tests and 159 / 159 real-browser (WebKit) tests pass** on `feature/reliability-optimisation` (`npm test`, `npx playwright test`). The 17 Dec Quick Match tests were removed or rewritten for the mandatory-account decision (Issue #3).

| Requirement | Evidence |
|---|---|
| Fresh install is gated; the gate cannot be skipped; no guest markup anywhere | `access` "fresh installation…", "the gate offers no way to skip", `auth` "first install…", "screens behind the gate are hidden", e2e `auth.spec` "fresh install…" |
| Signed out: no permanent read or write possible | `access` "signed out, the account-only data is unreachable", `storage` "no account scope…" |
| Previously authenticated user records a whole match offline, saved to history | `access` "PREVIOUSLY AUTHENTICATED…", `auth` offline-window tests ×6, e2e "returning coach who is offline" |
| First-time user offline: clear message, nothing lost | `access` "fresh installation…", `auth` "first install while offline", e2e "first-time user with no network" |
| Held / unsaved match never destroyed (restart, failed sign-in, "not now"), saved only on explicit Save, discarded only after confirmation | `access` "a finished match held by a pre-release build…", "only discarded after an explicit, confirmed choice", "a session lost at full time…" |
| Live match from a pre-release build: not opened behind the gate, adopted by the account that signs in | `access` "a live match left by a pre-release build…" |
| Existing authenticated users upgrading; former no-account users offered their data | `access` "EXISTING AUTHENTICATED USERS UPGRADING", `auth` "UPGRADE …" ×4 |
| Sign-out / delete account return to the gate and keep data | `auth` sign-out and delete tests, e2e "sign out returns to the sign-in gate…" |
| Shared device isolation; legacy pool claimed once | `access` "SHARED DEVICE" ×2, "device pool claimed once", `storage` "accounts are isolated…" |
| Registration validation, confirmation, resend cooldown, deep links, password reset (link and code), expired links | `auth` (36 tests, fake auth client), e2e "register…" |
| Staging smoke script logic (passes on the real migration; fails on broken isolation or open writes; refuses production) | `staging-smoke` ×3 |
| Offline saving and later synchronisation | `cloud-app` "OFFLINE saving then later synchronisation", `sync` "OFFLINE saving…" |
| Cloud restoration on a new device | `cloud-app` "CLOUD RESTORATION ON A NEW DEVICE", `sync` "first backup … NEW device restores all of it" |
| RLS isolation between two test users | `rls` "ISOLATION", "anonymous…", "NO direct write access", "unauthenticated JWT" |
| Account deletion | `rls` "ACCOUNT DELETION … cascades", `cloud-app` "ACCOUNT DELETION with cloud backup" (cloud erased first; failure keeps the account), `auth` delete tests |
| Cloud data removal | `cloud-app` / `sync` "Delete my cloud data … epoch" |
| Stale devices resurrect deleted records / overwrite newer data | `rls` "TOMBSTONES", "optimistic concurrency"; `sync` "STALE DEVICE …", "concurrent edits", "delete-here vs edit-elsewhere" |

### Mutation checks (each deliberately broken and confirmed caught)
SQL: RLS `using (true)`, direct-write grant, revivable tombstones, stale revisions overwrite, no cascade. Sync client: archive removed, deletes never pushed, names ignored, base hash from current local (in-flight edit lost), remote deletes ignored. Storage/app: guest history write, unscoped history, pending cleared before the save is verified, claimed pool re-claimable, erase touching other accounts, "save intent" ignored, other account's live match offered, echo `SIGNED_OUT` ending the next session. Survivors that were redundant defence-in-depth (client epoch check; claim verification beyond the quota error) are noted in the test files.

### Real bugs these tests found (all fixed)
1. A late `SIGNED_OUT` event from the library's own sign-out ended the **next** account's session (shared-device test).
2. User ids containing `_` were rewritten by the key sanitiser, so the app's scope and the store's scope could disagree.
3. A session that ended during a live match would have saved the match as an unsaved match instead of to its account.
4. A failed offline sync did not report how many changes were waiting.
5. Backup was blocked while the full-time screen was open, delaying the backup of a match that had just been saved.
6. The full-time buttons (View Stats/Timeline) were 39 pt tall (< 44 pt); nothing had measured that screen.

### Native (iPhone 17 simulator, iOS 27.2, Xcode 27.2, unsigned Debug)
Builds; 5/5 plugins registered; (17 Dec; superseded) fresh install opened on the Quick Match home. The account-first build has **not** been re-run natively. **Not verifiable here:** tapping through flows, e-mail links, force-quit recovery natively, backup on two real devices (§J of the manual checklist).

### Honest limits
PGlite is single-connection (no true concurrent transactions; ordering safety relies on the row lock); PostgREST request limits and JWT plumbing are not exercised; the app-level backup tests use a fake auth client in front of the real SQL. Run the migration on a local Supabase before production.

### 18 Dec additions
* New suite `test/staging-smoke.test.js` (3). `scripts/staging-smoke.js` is proven against real Postgres through a fake HTTP layer; it has **not** been run against any Supabase project.
* `test/auth.test.js` rewritten for the mandatory gate (36); `test/quick.test.js` became `test/access.test.js` (13); `e2e/quick.spec.js` removed; `e2e/auth.spec.js` rewritten.
* **Not verified:** native build of this commit, real e-mail delivery, `delete-user`, a live Supabase staging run, real-iPhone behaviour (see `MANUAL_TEST_CHECKLIST.md` §J and `AUTH_AND_BACKUP_REVIEW.md`).

## Sprint 2 results (19 Dec 2026): clubs, teams, team sheets
**289 / 289 jsdom/unit tests and 171 / 171 real-browser (WebKit, 3 iPhone sizes) tests pass.** New: `teams.test.js` (14), `teams-app.test.js` (14), `cloud-app` (+1), `rls` (+2), `auth` (+1 deletion default), `staging-smoke` (14 checks), `e2e/teams.spec.js` (4 × 3).
| Requirement | Evidence |
|---|---|
| Repeated match preparation with a default team and latest sheet | `teams-app` "REPEATED MATCH PREPARATION", "most recently used sheet…", e2e "a returning coach…" |
| Historical sheets independent of later changes | `teams` "a finished match keeps its OWN copy…", `teams-app` "HISTORICAL SHEETS ARE INDEPENDENT" |
| Sheets: load / duplicate / edit / save / delete; limit 20 | `teams` ×3, `teams-app` "sheets can be loaded, duplicated and deleted…" |
| Previous opponents; club suggestions offline; online results cached | `teams` "club suggestions work OFFLINE", `teams-app` "PREVIOUS OPPONENTS", "OFFLINE…", "online results are cached…", e2e "club suggestions…while offline" |
| Account isolation | `teams-app` "ACCOUNT ISOLATION" (clubs, teams, sheets, default, opponents, suggestions, export) |
| Legacy compatibility | `teams` "LEGACY COMPATIBILITY", `teams-app` "LEGACY DATA" (published-app teams, legacy keys byte-identical) |
| Import review and parser audit | `teams` parser + review tests, `teams-app` "IMPORT REVIEW" ×2, e2e "import from a file shows a review screen first" |
| Cloud backup of the new fields; names OFF strips sheets; 5 MB; epoch required | `cloud-app` "CLUB, DEFAULT TEAM AND TEAM SHEETS…", `teams` "cloud backup with player names OFF…", `rls` "EPOCH IS REQUIRED", "5 MB PER USER", `staging-smoke` |
| Deletion erases local data by default, export first | `auth` "delete account: the dialog offers an export first and ERASES…" |
| XSS in club/team/sheet/opponent names | `teams-app` "XSS" |
| Accessibility / 44 pt targets of the new screens | e2e "accessibility and 44pt targets…" (also fixed pre-existing 33 px team-editor inputs and 16 px text buttons) |
Not verified: real club PDFs/Word files, a live club directory (the public key returned 0 rows), native build, real iPhone.

## Six-digit verification (19 Dec 2026)
**305 / 305 jsdom/unit tests and 183 / 183 real-browser tests pass.** New `test/verify-code.test.js` (16) + e2e (4 × 3 viewports + accessibility of the code screens). Covers: code screen attributes and focus; auto-submit at six digits (exactly one `verifyOtp`, type `signup`); paste/autofill with spaces, dashes and text; wrong, expired, used and replaced codes; resend cooldown, old-code invalidation, rate limit, offline; **code entered on a different device**; app closed after registering; deep link as the alternative; unconfirmed sign-in; legacy data / held match still offered after a code sign-in; password reset code flow, unknown address, resend, link alternative. Not verified: iOS autofill suggestion from Gmail (needs a real device), real e-mail delivery of the new template (needs the dashboard change).

## Live-match visual refinements (19 Dec 2026)
Three small changes, no redesign: (1) "Tap ▶ to begin" removed; the blue play button has a soft pulsing halo only before kick-off (`#mainBtn.ready`, 2.6 s, keeps the button's existing shadow; stops the instant the match starts; `prefers-reduced-motion` gets a static ring and no animation); duration stays as "35 min halves". (2) Undo uses a monochrome SVG curved arrow (decorative, `aria-hidden`) with the contextual text ("Undo: Try by #4"). (3) One status under the clock: `1st half` / `2nd half` / `Paused · 1st half` / `Half time` / `Full time`; the separate half label is gone. **307 / 307 unit and 192 / 192 WebKit tests pass** (new: 2 jsdom + 3 × 3 e2e incl. reduced motion). Not verified on a real iPhone (animation smoothness).

## Full-time screen buttons (19 Dec 2026)
"New Match" is now **Home**. The four buttons (Share result, View Stats, View Timeline, Home) sit in a flex column with a uniform 8 px gap (measured in WebKit) and are ≥ 44 pt. Home first confirms the finished match is saved (it is already saved at full time; if storage was full it retries, and if that still fails it stays on the screen with a message and keeps the match). Another match starts from the Home card. 309 / 309 unit and 195 / 195 WebKit tests pass.

## Cloud backup release validation, round 2 (18 Dec 2026) — full local Supabase stack in Docker, genuine Auth
Environment: `supabase start` (CLI 3.7.0, Docker 29.10): real GoTrue v2.199.0, Kong gateway, PostgREST, Postgres, Mailpit; migration applied by the CLI and again by `supabase db reset`; e-mail confirmation required, OTP length 6, the two production e-mail templates. No hosted project was contacted. This **supersedes** round 1 below for Auth/gateway evidence.
| Check | Result |
|---|---|
| Migration from scratch (`supabase db reset`) | applied cleanly; post-flight 11/11 structural rows true (the 12th, "tables are empty", is false only after the smoke run has written rows) |
| `scripts/staging-smoke.js` through the real gateway and real GoTrue sessions | **14 / 14 PASS** |
| `test/staging-live.test.js` (11): backup/restore, isolation, offline, conflicts, deletion, names off, restart, direct-write refusal, rehearsal, kill switch, full rollback — on genuine Auth | **11 / 11 pass** |
| `test/auth-real.test.js` (4, new): registration by six-digit code, wrong / replaced code, unconfirmed sign-in, reset by code, no enumeration — real e-mails | **4 / 4 pass** |
| Repeatability: the 15 live tests, three consecutive runs | 15 / 15 each time |
| Full regression | **325 / 325** unit + integration (0 skipped) · **195 / 195** WebKit |
**Product bugs found this round: none.** (Two test-expectation mistakes of mine were corrected: the unconfirmed sign-in goes to the code screen by design, and the resend handler is `resendConfirm`.)
**Setup finding:** the CLI's default local confirmation e-mail has no code (link only). The app needs `{{ .Token }}` in the template — the same requirement as production; the local config now carries the production templates, which also makes `SUPABASE_DASHBOARD_AUTH_SETUP.md` §4 testable.
**Still not proven:** production's own dashboard configuration and SMTP delivery, the `delete-user` Edge Function (source not in repo), the club directory table, real iPhone / TestFlight.

## Round 1 (19 Dec 2026) — local staging without Docker (superseded)
Environment: local throw-away stack (real PostgreSQL 17 + real PostgREST 16 with Supabase's role names, default privileges and `auth.uid()`; gateway/sign-in stand-in). Option C in `CLOUD_BACKUP_STAGING_RUNBOOK.md`.
| Check | Result |
|---|---|
| Real migration applied, pre-flight / post-flight SQL | pre-flight 6/6 true on a clean schema; post-flight 12/12 true; re-apply keeps data |
| `scripts/staging-smoke.js` | **14 / 14 PASS** (repeatable); breaking RLS or adding a direct-write policy makes it FAIL |
| Backup and restore: club, default team, team sheets, match history across two installs | pass |
| Account isolation (same ids, different accounts; each token reads only its rows) | pass |
| Offline queue → reconnect → other install receives | pass |
| Conflicts: cloud wins, other version kept and restorable | pass |
| Data deletion: cloud emptied for that account only; other install stops, no silent re-upload | pass |
| Player names OFF: no names in the database | pass |
| Restart keeps session, settings and data | pass |
| Kill switch (revoke execute) → clear message, nothing lost, resumes on enable | pass (after fix below) |
| Full rollback → apps degrade gracefully; re-apply → apps pause and ask, one tap restores | pass |
**Fixed:** with backup switched off server-side the app showed a raw database message ("permission denied for function sync_pull"); now "Cloud backup is not available right now" (`online.js`, `online.test.js`).
**Totals:** 321 / 321 unit + integration (incl. 11 live-stack tests; they skip cleanly when no stack is running, as in CI), 195 / 195 WebKit. **Not proven:** Supabase's hosted gateway, real GoTrue / e-mail, hosted PostgREST reload behaviour, real iPhone. See `CLOUD_BACKUP_PRODUCTION_PLAN.md` §7.

## Launch flash and Settings spacing (19 Dec 2026)
**Finding (reproduced, WebKit, every rendered frame sampled from document start, script load and Keychain read slowed to phone-like latency):** (1) on a fresh or signed-out launch the empty app chrome (Home) was painted for ~60 frames before the sign-in gate; (2) with the offline window expired and a slow Keychain read, a saved team name was **visible to the user for 210 frames** before the verification gate took over. With a fast read (browser localStorage) no saved data was exposed. Offline-in-window launches were never wrong.
**Fix:** `body.launching` (set in the HTML) hides the app, all pages and the gate behind a cover showing the in-app RugbyCoach.AI wordmark on the same white as the native launch screen; `applyGateFromPolicy` lifts it only after the sign-in decision has been applied; if the state cannot be determined (error, or 8 s) the app **fails closed** to the sign-in gate (data stays on the phone, hidden). Offline access for signed-in coaches is unchanged.
**Tests:** `e2e/launch.spec.js` (8 tests x 3 iPhone sizes): fresh, signed-out with saved data, signed-in online, offline in window, offline expired, native slow Keychain (signed in and expired), fail-closed. Old code: 7 of 8 fail; new code: 24/24.
**Settings:** Email / Status rows now have a clear gap and right-aligned, wrapping values (`.row.kv`). Checked at 375 px with a 34-character address.
**Totals (flag OFF, as shipped):** 310 + 15 live-stack skipped unit/integration, 219 / 219 WebKit (3 runs). **Not changed (owner decision):** the native launch image is the generic Capacitor placeholder; the unused `splash.png` in the repo root still says "Ruck".

## Backup flag configurations, branded launch image (19 Dec 2026)
**Why the suite broke with the debug flag on (investigated):** (1) the unit test "production default: cloud backup is OFF" booted the app with "no sync flag", i.e. it silently relied on the *source* default; in a debug tree (`syncAvailable: true`) the app was ON and the assertion correctly failed. (2) The browser tests hung because, with backup on, the first sign-in shows the backup consent dialog, which makes the rest of the page inert, so every later tap waited forever (27 min, 75 of 219 passed). Neither was a product bug.
**Fix (assertions unchanged, consent not bypassed):**
* Unit/integration: `test/helpers.js` pins the flag on every boot (off unless the test asks for on). One dedicated guard, `test/backup-flag.test.js`, checks the **source default** — it expects `false` (so an accidentally committed flag fails CI) unless run as `RC_EXPECT_BACKUP=1` (`npm run test:backup-tree`) in a backup-enabled debug tree.
* Browser: `RC_E2E_BACKUP=off|on` (default off) pins the served `online.js` (`e2e/fixtures.js`), so results do not depend on the working tree. In **on** mode `openHome` asserts the real consent prompt appears with player names **unticked**, then declines it with a real tap ("Not now"); the dedicated consent test resets to a genuine first run first. `e2e/backup-config.spec.js` asserts each configuration's contract (off: no prompt, no section, no backup call; on: asked once, declining keeps all local, re-offerable, names default off, nothing uploaded). `npm run test:e2e:backup-off` / `:backup-on`; CI runs both.
**Native launch image:** the generic Capacitor placeholder is replaced by the RugbyCoach.AI wordmark and tagline on white (dark variant on the dark card colour), rendered from the same markup/CSS as the in-app launch cover and scaled to the same on-screen size (iPhone 17 reference), so native launch screen -> cover -> gate is one continuous screen. The unused legacy "Ruck" `splash.png` / `assets/splash.png` were replaced; no "Ruck" text remains in the app or its assets (Android splash resources are untouched and not shipped).
**Results (Docker Supabase stack up, so all 15 live tests ran):** debug tree (flag on) `RC_EXPECT_BACKUP=1`: 326 / 326, 0 skipped; browser 222 / 222 backup-off and 222 / 222 backup-on. Shipped-default tree (flag off): 326 / 326, 0 skipped; browser 222 / 222 and 222 / 222.

## Native sign-in persistence (19 Dec 2026)
Cause: unsigned simulator builds -> Keychain writes refused (OSStatus -34018, errSecMissingEntitlement). Fixed by building ad-hoc signed (`npm run ios:sim:build`, verified by `scripts/verify-ios-sim-build.js`); adapter now records a leak-free diagnostic. New tests: `test/session.test.js` +4, `test/ios-signing.test.js` 5. Results (debug tree, `RC_EXPECT_BACKUP=1`, Docker stack down so 15 live tests skipped): 335 tests, 320 pass, 0 fail; browser 222/222 backup-off and 222/222 backup-on. Native: synthetic session survived force quit, simulator reboot and offline relaunch on the signed build. Full write-up: `NATIVE_AUTH_PERSISTENCE.md`.

---

## 1.0.2 build 7 — match-day scoring (22 Dec 2026)

Branch `feature/free-tier-match-day-ux`, baseline checkpoint tag `checkpoint/1.0.2-build-6` (commit `8e0ad2b`).

| Suite | Result |
|---|---|
| JavaScript syntax (`node --check`, every `www/js/*.js`) | pass |
| Unit + jsdom (`npm test`) incl. 20 engine workflow tests (`scoring-flow`) and 11 UI-level scenario tests (`scoring-ui`) | **380 / 380 pass, 0 skipped** (with the local Docker Supabase stack running; 365 pass + 15 skipped without it) |
| Same, backup-enabled source tree (`npm run test:backup-tree`) | **380 / 380 pass** |
| Live local Docker Supabase (15 tests: real Auth, backup, isolation, offline sync, deletion, rollback) | pass; stack stopped and its env file removed afterwards |
| Playwright WebKit, iPhone SE 375×667 · 390×844 · Pro Max 430×932, light + dark, axe WCAG AA, 44 pt target scan | **261 / 261 pass** with backup ON and 261 / 261 with backup OFF |
| iOS Simulator build (`scripts/build-ios-sim.sh`: app + Live Activity extension) | builds; signed; verified |
| Signed Release archive (`RugbyCoachAI-1.0.2-b7.xcarchive`) | succeeds; both targets **1.0.2 (7)**, team `5JQZM2VX8T`, signature valid, Keychain access group in the profile |
| Native smoke launch on an iPhone 17e simulator | launches to the sign-in gate |

### Scenarios A–Z

| | Covered by |
|---|---|
| A home try + scorer + successful conversion · B missed · C no attempt · D penalty try | `scoring-flow`, `scoring-ui`, `match-day.spec` |
| E opposition try + conversion · F opposition penalty try · G penalty / drop goals both teams | `scoring-flow`, `match-day.spec` (1-tap counts) |
| H/I/J lock after try / scorer / result | `match-day.spec` (3 viewports) |
| K unlock after the deadline · L pause during countdown · M long pause | `match-day.spec`, `scoring-flow` |
| N force-quit and restore · deliberate set-aside not reopened | `match-day.spec`, `scoring-ui` |
| O late-entered score (no fresh countdown) · P undo converted try | `scoring-flow`, `match-day.spec`, `match-day.test` |
| Q two quick scores / double tap · R multiple outstanding · S simultaneous yellow cards | `scoring-ui`, `match-day.spec` |
| T half-time unresolved · U full-time incomplete | `scoring-ui` |
| V entire match offline | all jsdom/e2e match tests run with no network; `offline:` smoke test |
| W Lock Screen then in-app correction · X repeated taps / duplicate prevention | `scoring-ui` (+ native logic by inspection) |
| Y upgrade from an older build | `scoring-ui` (history byte-identical; Build 6 live match restored) |
| Z haptics and notifications disabled | `scoring-ui`, `native.test` |

### Superseded tests (changed on purpose, not weakened)

The scoring overlays (`ovl-who` for scorers, `ovl-conv`, `ovl-kicker`, the `#scoreTask` button, `beginScore` / `resolveConv`) were replaced by the inline panel and outstanding strip, so tests that drove them now drive the panel through real clicks (helpers `scoreTry`, `penTry`, `kick` in `test/helpers.js` and `ui.tryScore` in `e2e/fixtures.js`). Every original assertion about scores, timeline, history, recovery and XSS-safety is kept. Behaviour that changed deliberately: the every-10-seconds reminder test became the escalating 20/40/55/60 s test (the old pattern is kept and has its own test); a second tap on **+ Try** is now ignored because the panel replaces the buttons; opposition tries no longer ask for a scorer by default (the opposite is tested with the setting on); the 60 s window is playing time, not wall-clock.

### Defects found by this testing and fixed

* The temporary UNDO bar was visible but **untappable** (the accessibility layer made it `inert` under the match page). Found by the real-browser click, not by the visibility check.
* "Successful" button colour failed WCAG AA contrast (axe).
* On an iPhone SE the *Skip* / *Return* actions fell below the fold and under the undo bar.
* Several font shorthands were invalid and rendered the wrong weight.
* A Lock Screen *Later* left the in-app panel open.

### Not verified by automation (needs a physical iPhone)

Haptic strength and feel; locked-phone notification delivery and sound; the Live Activity and Dynamic Island appearance and taps; the Lock Screen countdown; VoiceOver with a real screen reader; behaviour under Focus, Silent mode and Low Power Mode. See `docs/MATCH_DAY_1.0.2.md` for the device script.

## 1.0.2 Build 9 — final free-tier match-day pass (22 Dec 2026)

| Suite | Result |
|---|---|
| Unit / jsdom (`npm test`, no local stack) | **396 passed, 0 failed, 15 skipped** (411) |
| Unit with the throw-away local staging stack running (`scripts/local-staging/start.sh`, stopped afterwards; nothing hosted touched) | **407 passed, 0 failed, 4 skipped** |
| Real WebKit end-to-end, iPhone SE 375×667, standard 390×844, Pro Max 430×932, light and dark, incl. axe WCAG AA and 44 pt target checks | **300 passed, 0 failed, 6 skipped** (the 6 are the opt-in before/after capture spec) |
| `npm run check` (syntax) | pass |
| Native: Debug simulator build, signature/entitlement check, Release archive signed with the Apple Development certificate | pass (see BUILD_9_REPORT.md) |

**Skipped / blocked, honestly:** 4 tests in `test/auth-real.test.js` need a full `supabase start` auth stack (registration, confirmation, reset and enumeration with a real mail service); only the lightweight cloud-backup staging stack exists here. The auth flows are covered by the mocked suites and were not changed. No physical-device run was possible (haptics, Live Activity, Dynamic Island, lock-screen actions, real call/lock interruptions): see the Build 9 device checks in MATCH_DAY_1.0.2.md.

**Superseded assertions replaced (not weakened):** permanent Undo strip (`#undoBtn`), opposition scorer bypass and the "Record opposition players" setting, the old Try/Penalty goal/Drop goal buttons, Log missed score / Review scores buttons, the separate "Unknown scorer/kicker" button (now one *Unknown* cell in the grid) and name-bearing player buttons. Each now has a test of the new behaviour (`test/build9.test.js`, `e2e/build9.spec.js`, `e2e/final-review.spec.js`, plus the updated match-day/usability/native specs).

**New behaviour covered:** tappable clock (running, paused, cancel, save, with a yellow card, during a pending conversion, no reset); +5/+3 labels only; number-only 5-column grid with Other/Unknown once; scorer correction without restart; opposition without a team sheet (try, conversion, kicker, penalty goal, drop goal, penalty try) surviving reload and history; +3 chooser (cancel awards nothing, event time = first tap, double taps, ghost tap, designated/auto/changed kicker, drop goal never auto-assigned, undo of each type, interrupted kicker recovery for both teams, separate stats); timeline Edit sheet (add, review, undo with event name, outstanding count, no zero badge, chronological order); Undo notice never covers the grid on SE with a yellow card; Undo notice steps aside for sheets; Upgrade-from-older-build test (Y) unchanged and passing.

### Bugs found by the visual review and fixed in this pass
1. The temporary Undo notice covered the bottom row (21, 22, 23, Other, Unknown) of the number grid on an iPhone SE. Fixed: tighter panel, compact notice while a panel is open, test added.
2. The Undo notice covered **Cancel** in the Timeline Edit sheet. Fixed: it steps aside while any sheet or dialog is open, test added.
3. A clock correction could expire or extend a pending conversion window (engine). Fixed and tested.
