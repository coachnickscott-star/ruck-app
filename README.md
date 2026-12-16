# RugbyCoach.AI

Offline-first rugby match tracker for grassroots coaches: match clock, scoring, yellow-card timers, timeline, squads and history.
iOS app (`ai.rugbycoach.app`) built with **Capacitor 8 + plain HTML/CSS/JavaScript** — no framework, no bundler.

* **Quick Match needs no account** (time, score, share one match at a time; nothing is saved permanently). **A free account** (register or sign in) saves teams, squads, fixtures and history, per account on the device. After signing in once, everything works **offline** for up to 30 days at a time — launching never needs the network. Teams, squads and match history stay on the device. Club-name search is an optional online extra. See `docs/AUTH_ARCHITECTURE.md`.
* All teams, squads and match history live on the device (`localStorage`), with versioned schemas and in-app export/import.
* No advertising, no tracking, no AI/API keys in the client.

## Quick start

```bash
git clone https://github.com/coachnickscott-star/ruck-app && cd ruck-app
npm ci                 # installs Capacitor + test deps (node_modules is not committed)
npm test               # 82 automated tests, ~1 s
open www/index.html    # or: npx serve www   — the app runs in any modern browser
```
Node ≥ 22.22 is required for the tests (built-in `node:test` runner; jsdom 31 does not run on Node 20).

## Repository layout

```
www/                    Web app (this is what Capacitor ships)
  index.html            Markup + CSS (+ a few static inline handlers)
  js/util.js            HTML escaping, ids, formatting, URL validation, friendly errors
  js/engine.js          Match engine: clock, scoring, cards, undo, recovery   (pure, tested)
  js/storage.js         Versioned storage, migrations, export/import           (pure, tested)
  js/ics.js, squad.js   Fixture (.ics) and teamsheet parsing                   (pure, tested)
  js/session.js         Secure session storage (Keychain/Keystore) + offline access policy
  js/online.js          Supabase auth (PKCE, reset, resend, deep links) + optional club search (all failures contained)
  js/app.js             UI glue: DOM rendering, dialogs, lifecycle
  vendor/               Third-party libs, bundled locally: supabase-js 2.120.0 (loaded at start),
                        pdf.js + mammoth (lazy-loaded only when a teamsheet is imported)
ios/  android/          Native Capacitor projects
test/                   node:test unit tests + jsdom browser-level smoke tests
tools/perf.js           Startup-size and DOM-mutation measurement (optionally against a git ref)
docs/                   Audit, test report, release checklist, monetisation plan, backlog, privacy review
.github/workflows/ci.yml
```

## Architecture in five rules

1. **The engine has no timers and no DOM.** `RC.engine` is a state machine; every function receives `now`. The UI runs one 250 ms interval *only while the clock is running* purely to repaint. If iOS suspends JavaScript nothing is lost: elapsed time is `playedMs + (now − runStartedAt)`.
2. **Cumulative playing time ≠ displayed clock.** `playedMs` never resets; the display (count-up, count-down, second-half offset) is derived. Yellow cards expire on `playedMs`, so half-time and pauses never consume card time.
3. **Score is derived from events.** Undo / delete / conversion corrections cannot desynchronise score and timeline.
4. **Persist on every transition** (+5 s heartbeat + on hide). On launch `engine.recover()` decides whether the clock gap is trustworthy; if not, the coach chooses (continue / last saved / set manually).
5. **Nothing online is required.** `js/online.js` wraps Supabase; if the library or network is missing it returns friendly `{ok:false}` results and the app carries on.

Storage keys: `rk3_*` (current). Legacy `rk_*2` keys from older versions are read once and **never modified or deleted** by migrations. Corrupt values are copied to `rk_corrupt_*`.

## Development

| Task | Command |
|------|---------|
| Run tests | `npm test` |
| Syntax check modules | `npm run check` |
| Measure startup/DOM cost | `node tools/perf.js [git-ref]` |
| Sync web assets to native projects | `npx cap sync` |
| Open iOS project | `npx cap open ios` (needs full Xcode) |
| Regenerate icons | `node generate-icons.js` (needs `sharp`, installed as devDependency) |

Editing guidance: put logic in `www/js/*.js` modules with tests; keep `app.js` to DOM wiring; escape all dynamic values with `esc()` or use `textContent`; no network calls outside `online.js`/fixture import.

## Optional native plugins (not installed — decision pending)
The JS already *detects* these and uses them if present: `@capacitor-community/keep-awake` (reliable wake lock), `@capacitor/local-notifications` (yellow-card alerts while locked), `@capacitor/haptics`. They are not installed because native builds couldn't be verified here. See `docs/SPRINT_BACKLOG.md`.

## Releasing
See `docs/RELEASE_CHECKLIST.md`. This branch has **not** been merged, built natively or submitted.
