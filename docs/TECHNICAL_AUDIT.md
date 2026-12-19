# Technical audit — RugbyCoach.AI

Baseline: `main` @ `489a2e7` (26 Apr 2026). Branch: `feature/reliability-optimisation`.
Every finding below was **verified by reading the code** (and, where marked ✔ test, reproduced or covered by an automated test). Static-analysis claims that could not be confirmed are listed at the end.

Severity: **P0** breaks the core product · **P1** correctness / security / privacy · **P2** quality.

## Update — mandatory authentication (Dec 2026)
New findings made while implementing it: (a) `Capacitor.registerPlugin` **does not exist on device** (the page does not bundle Capacitor's JS) — plugins are `Capacitor.Plugins.X`; a first implementation would have silently stored tokens in localStorage; (b) the secure-storage plugin's native parameter is `prefixedKey`, not `key`. Both were caught only by running on the iOS 27 simulator and are now covered by strict fakes and a fail-closed adapter. (c) supabase-js `signOut()` leaves the session in place when the server call fails.

## Verified findings

| # | Sev | Finding (baseline) | Resolution | Status |
|---|-----|--------------------|-----------|--------|
| 1 | P0 | `supabase.createClient(...)` ran at top level of the main script and the library was loaded from `cdn.jsdelivr.net` (`@2`, unpinned). Offline / CDN failure ⇒ `ReferenceError` ⇒ **the whole script died: blank, dead app**. | supabase-js 2.120.0 bundled in `www/vendor/`; online services created lazily in `js/online.js`, fully try/caught; app boots without them. ✔ test (`noSupabase` boots, no errors) | Fixed |
| 2 | P0 | `init()` awaited `supa.auth.getSession()` before showing anything and opened a **mandatory login page** if there was no saved email. A paused/unreachable Supabase project ⇒ users could not register (“Load failed” review). | **Authentication stays mandatory (product decision, Dec 2026 — guest mode rejected and removed)**, but launch no longer depends on the network: the gate is decided from the Keychain-stored session + a 30-day offline policy; the server is verified in the background; every failure is classified (offline / unreachable / paused / credentials) with a Try-again option. See `docs/AUTH_ARCHITECTURE.md`. ✔ tests | Fixed |
| 3 | P0 | Raw errors (“Load failed”) shown to the user. | `online.classify` maps network/timeout/paused/credential/confirmation/expired-link errors to plain English with a `retryable` flag; no message suggests guest use. ✔ test | Fixed |
| 4 | P0 | Sign-up with email confirmation enabled returned no session but the app set the user as signed in and closed the login page. | `signUp` returns `needsConfirmation`; UI tells the user to confirm by email; existing-email (empty `identities`) is detected. ✔ test | Fixed |
| 5 | P0 | Clock was `Date.now() - ts` with a 100 ms `setInterval`. `confirmLeave()` **paused** the clock while the dialog was open and `closeLeaveDlg()` resumed it from the frozen value ⇒ **every cancelled "Back" tap lost the time the dialog was open**. | Dialogs never touch the clock. ✔ test | Fixed |
| 6 | P0 | Elapsed time was only persisted on events, so a kill/crash/relaunch restored a stale clock; relaunch used `window.confirm`, resumed **paused** at a stale value, and lost running state. | Engine state (including `runStartedAt`, heartbeat `lastSeenAt`, cards) is persisted on every transition and every 5 s; recovery offers *continue / resume from last saved / set clock manually / discard* when the gap is > 15 s. ✔ test | Fixed |
| 7 | P0 | Count-down mode reset `ms` to 0 at the second half and event timestamps were half-relative (second-half events were indistinguishable from first-half events). | Events carry canonical match time (`ts`, always counts up), cumulative `played`, and `half`. Display clock is derived. ✔ test | Fixed |
| 8 | P0 | `showAdInterstitial()` fired after **every** scoring event with a forced 5-second overlay when no ad loaded; `interstitialAdDismissed` listeners were stacked on every call; banner + ATT prompt requested at launch. | All advertising code, overlay, CSS, plugin, `GADApplicationIdentifier`, `SKAdNetworkItems`, `NSUserTrackingUsageDescription` and Android `APPLICATION_ID` removed. Sharing is explicit. ✔ test | Fixed (native builds unverified — see risks) |
| 9 | P1 | Yellow cards expired on `S.ms`; in count-down mode `S.ms` resets at half-time, so cards were wrongly extended/shortened. Hard cap of 2 cards per team. Ticking re-rendered pills via `innerHTML` 10×/s. | Cards expire on cumulative **playing time** (`expiresAtPlayedMs`); unlimited simultaneous cards; expiry is flagged (red pulsing pill "back on" + haptic + toast) and dismissible; pills only rebuilt when the set changes. ✔ test (both directions, half-time, pause) | Fixed |
| 10 | P1 | Team-side identifiers: events/cards used `'for'`/`'against'`, UI code and docs used `'ag'`. Not a live bug in the baseline (mapping was consistent) but fragile. | Single vocabulary `for`/`against`; `normSide()` normalises legacy `ag`. ✔ test | Fixed |
| 11 | P1 | History silently truncated to 30 matches (`h.slice(0,30)`). | No truncation; de-duplicated by unique id. ✔ test | Fixed |
| 12 | P1 | Match finish could be saved repeatedly (`saveMatch()` had no guard; `endMatchEarly` was dead code). | `savedToHistory` flag + id-based dedupe in storage. ✔ test | Fixed |
| 13 | P1 | `deleteAccount()` removed `rk_user` while the app stores `rk_user2` ⇒ account email remained after deletion; sign-out also left the session on the device when the server call failed (supabase-js keeps it on network errors). | Account record in one key (`rk3_account`); sign-out/deletion **always** wipe tokens from secure storage even offline; deletion needs network, reports failure honestly and optionally erases device data. Match data is otherwise retained (device-local). ✔ test | Fixed |
| 14 | P1 | **Stored/DOM XSS**: team names, player names, kicker lists, fixture summaries/locations, club suggestions and IDs were interpolated into `innerHTML` and inline `onclick="…('${id}')"`. | All dynamic rendering escapes (`util.esc`) or uses `textContent`; dynamic lists use `data-act` + one delegated listener; ids sanitised. ✔ tests (hostile names & ids) | Fixed for all dynamic content. Static inline `onclick=` attributes remain (see Remaining) |
| 15 | P1 | Fixture import fell back to public CORS proxies (`allorigins.win`, `corsproxy.io`, `thingproxy`), sending the user's private calendar URL to third parties. | Proxies removed. https-only URL validation (no credentials, no private/loopback hosts), 15 s timeout, 2 MB cap; native HTTP via Capacitor's built-in `CapacitorHttp` when present; **offline fallback: import a downloaded `.ics` file** (the file input existed but its handler `handleFixtureFileUpload` was never defined). ✔ test | Fixed |
| 16 | P1 | Teamsheet extraction called `api.anthropic.com` straight from the client with **no `x-api-key` / `anthropic-version`** headers: it could never succeed and sent players' names to a third party. | Removed. The "↑ Upload" buttons were already `display:none` in the baseline and **remain hidden**. A deterministic local parser (`js/squad.js`, PDF/DOCX/TXT, libs lazy-loaded) is implemented and unit-tested but deliberately not exposed until it is checked against real club teamsheets (backlog #14). Manual entry unchanged. No key added. ✔ unit test | Fixed (AI path removed); local import built, UI entry point pending |
| 17 | P1 | Settings → Default Direction / Half Duration had **no event handlers**: the defaults were never saved. | Wired and persisted; used by New Match. ✔ test | Fixed |
| 18 | P1 | Club autocomplete interpolated user text into a PostgREST `.or()` filter (`%${norm}%`) — filter-syntax injection (`,` `)`). | Query restricted to `[A-Za-z0-9 '’.-]`, max 40 chars. ✔ test | Fixed |
| 19 | P1 | Corrupt JSON was swallowed (`catch(e){}`) and then overwritten by the next save; `setItem` quota errors were uncaught. | Corrupt values are quarantined to `rk_corrupt_*`; quota/write failures are returned and shown ("storage full — export a backup"). ✔ test | Fixed |
| 20 | P1 | Leaving a match (Back → Leave) **discarded it without saving** and text said "Progress will be lost". | Leave offers *Save to history & leave* / *Discard (confirmed)* / *Keep playing*. | Fixed |
| 21 | P2 | `node_modules/` (1,974 files) was committed despite being in `.gitignore`. | Untracked. `npm ci` restores. | Fixed |
| 22 | P2 | External Google Fonts `<link>` (leaks IP to Google, blocks offline first paint); `-apple-system` was already first in the stack. | Removed; system font stack. | Fixed |
| 23 | P2 | `package.json` `test` was a placeholder; `postinstall` ran `cap add` on every install. | Real test suite; `postinstall` removed (platforms are committed). | Fixed |
| 24 | P2 | `viewMatchTimeline()` overwrote live match globals with a history record. | Read-only viewer state; guarded while a match is open. | Fixed |
| 25 | P2 | Contrast: `--lbl3` ≈ 3.4 : 1 on the grey background; yellow-card pill text ≈ 3 : 1; back buttons ~28 px tall. | `--lbl3` .55→.72 alpha; pill text darkened; nav buttons, undo, dialog and player buttons ≥ 44 px. | Improved (outdoor/wet-hand testing still needed) |

## Static-analysis claims that did **not** hold
* "Team-side identifier inconsistency causes wrong pills" — the baseline mapped `'for'`/`'against'` consistently; hardened rather than fixed (#10).
* "Yellow-card limit is in the engine" — it was a UI `alert` only (#9).

## Not verifiable from this machine (documented, not assumed)
| Item | Why | What is needed |
|------|-----|---------------|
| Whether `main` equals the published App Store build | No App Store Connect access. `main` HEAD is 26 Apr 2026; Xcode project says `MARKETING_VERSION 1.0`, build `3`; in-app label says `1.3.0`. Five other remote branches exist (`develop` +1/−5, `claude/great-ramanujan-t6zp6r` +2, `claude/improve-try-logging-rpccr` +3, …) with unmerged work. | Owner to confirm the build number in App Store Connect → TestFlight/App Store and which branch it was archived from. |
| Supabase RLS policies and the deployed `delete-user` Edge Function | **Neither is in this repository.** The client only calls `POST /functions/v1/delete-user` with the user's access token. | Read-only dashboard/CLI access (SQL: `select * from pg_policies;`, function source via `supabase functions download delete-user`). See "Supabase review checklist" below. |
| Native iOS/Android builds | This Mac has Command Line Tools only (no Xcode, no Android SDK/Gradle). | Build in Xcode (see `RELEASE_CHECKLIST.md`). Config edits were limited to *removals* and regenerated by `npx cap sync`; the plist lints and the manifest parses. |
| `navigator.wakeLock` inside iOS WKWebView, local-notification delivery, haptics | Device behaviour. | `MANUAL_TEST_CHECKLIST.md`. |

## Supabase review checklist (for the owner/dev with access)
1. **Both projects:** `team_search_index` must allow `select` for `anon` and **no** insert/update/delete. RLS enabled on every table in `public`.
2. **Auth project:** because match data is local-only, no user table should be client-readable by other users. Check `auth.users` is not exposed through a view.
3. **`delete-user` function:** must (a) read the user from the *verified JWT*, never from the request body; (b) use the service-role key only inside the function (env secret); (c) delete only that user; (d) return non-2xx on failure. The client now surfaces failures instead of assuming success.
4. Email confirmation: confirm *Confirm email* is on, the redirect URL list is empty or correct, and rate limits are default. The client now handles the "confirm by email" state.
5. The `sb_publishable_…` keys in `www/js/online.js` are public by design; they are only safe if (1)–(2) hold. The GitHub repository is **public**, so treat both keys as published.

## Remaining (not fixed — see SPRINT_BACKLOG)
* ~~Static HTML uses 98 inline `onclick=`~~ — **resolved**: all inline handlers were replaced by a delegated, allow-listed dispatcher (see `SECURITY_CSP_AND_DEPENDENCIES.md`). `style-src 'unsafe-inline'` is still needed. A CSP is still **not enforced**: it has been tested in desktop WebKit and still needs a TestFlight check inside Capacitor's WKWebView (a wrong policy would blank the app).
* `www/index.html` still holds ~1,100 lines of markup and CSS; only logic was modularised (Phase 8 scope).
* `@capawesome-team/capacitor-android-foreground-service` is installed and declared in the manifest but never called by JS (Android only; not used on iOS).
* Public GitHub history contains the old AdMob app/unit IDs (not secrets, but identifiers).

## Addendum — free-version release preparation (December 2026)
* Branches consolidated: `feature/reliability-optimisation` fast-forwarded to `claude/dreamy-keller-lddh1y` (no divergence, nothing lost); feature branch is the single development branch.
* **Found and fixed:** (1) focus did not return to the tapped control after closing a sheet in WKWebView/Safari (taps do not focus buttons) and Tab trapping depended on native Tab order; (2) the event-edit sheet's native `<select>`s rendered 26 pt tall instead of ≥44 pt; (3) Settings showed "App Version 1.3.0" while the binary was 1.0; (4) iOS/Android/npm versions disagreed. All now covered by tests (`e2e/usability.spec.js`, `test/version.test.js`).
* New: independent Supabase health check (`docs/MONITORING.md`), backup procedure (`docs/BACKUP_PROCEDURE.md`), App Review risk assessment (`RELEASE_CHECKLIST.md` §5).
* Native build verified on Xcode 27.2 / iOS 27.2 simulator: 5/5 Capacitor plugins registered, UIScene manifest intact, auth gate shown on fresh install, no ad SDKs / tracking keys / ATT strings.
* Open: no app-level `PrivacyInfo.xcprivacy` (the Capacitor frameworks ship their own); confirm with a TestFlight upload that App Store Connect raises no "required reason API" warning.

## Addendum — access levels and cloud backup (17 Dec 2026)
* Sign-in is **mandatory** (18 Dec 2026 decision, Issue #3); the interim Quick Match path was removed. Permanent data is scoped per account on the device; a finished match with no account is held until saved or discarded (`AUTH_ARCHITECTURE.md`, `AUTH_AND_BACKUP_REVIEW.md`).
* New module `www/js/sync.js` and `supabase/migrations/20261217000000_cloud_backup.sql` (not applied; app flag `syncAvailable:false`). Critical review of the original proposal: `CLOUD_BACKUP_DESIGN.md`.
* Dev dependency added: `@electric-sql/pglite` (MIT, in-process Postgres for tests; not shipped).
* Risk register: local data is still not encrypted by the app; cloud backup is not end-to-end encrypted; names of junior players need the owner's decision; backup depends on Supabase free-tier availability (pause risk).
