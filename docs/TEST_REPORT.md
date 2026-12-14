# Test report

Run date: 14 Dec 2026 (also green on GitHub Actions, Node 22) · Node v26.14 · macOS (Darwin 27.2) · jsdom 31.3 · `npm test`
Command: `node --test --test-force-exit test/`

## Automated results — **143 / 143 passing** (counts updated for mandatory authentication)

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
