# Security hardening: inline handlers, CSP investigation, dependency triage

## 1. Inline event handlers — done
All ~108 inline `onclick` / `onchange` / `onsubmit` attributes were replaced by `data-click` / `data-change` / `data-submit` (+ `data-args` JSON; tokens `$el`, `$value`, `$checked`, `$event`). A single delegated listener in `www/js/app.js` dispatches only names listed in the explicit `MARKUP_ACTIONS` registry, so markup (even stored text that somehow reached the DOM) cannot call arbitrary functions.
Guards: `test/handlers.test.js` (no `on*=` attribute anywhere; every action name is registered) and a CI grep step.

## 2. Content-Security-Policy — investigated, **NOT enforced**
The app now has no inline script and no inline handlers, so this policy raises **zero violations** through sign-in-gated home, match setup, scoring, yellow card, event editing and settings (`e2e/csp.spec.js`, WebKit, three viewports; a second test proves the policy really blocks an injected inline handler):

```
default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self';
connect-src 'self' https://nzjdyqugpapamxrfjara.supabase.co https://miojmtofhahqkdoabett.supabase.co;
base-uri 'none'; form-action 'none'; frame-ancestors 'none'
```
Why it is not in the release build:
* Not verified inside Capacitor's WKWebView (`capacitor://localhost`) or Android WebView (`https://localhost`). The test serves over `http://127.0.0.1` in desktop WebKit only. The Capacitor bridge, the custom URL scheme, plugin calls and deep links must be tried on a device/simulator.
* A `<meta>` CSP cannot be report-only, so a mistake would hard-break launch for every user.
* Other `connect-src` hosts may be needed by features the mocks do not exercise: club search, fixture (.ics) import from user-supplied URLs, `webcal://`, the lazily loaded PDF/DOCX libraries (blob/worker). Those flows must be checked before enforcement (`worker-src blob:` is likely).
* `style-src 'unsafe-inline'` is still required (inline `<style>` and `style=` attributes). Removing it means moving CSS to a file and replacing `style=` — backlog item 17.
**Recommended rollout:** add the meta tag in a TestFlight-only build, run `MANUAL_TEST_CHECKLIST.md` section H, and ship it only if there are no violations in Safari Web Inspector.

## 3. Dependency triage (`npm audit`, 9 findings: 2 moderate, 3 high, 4 critical)
None of the flagged packages is part of the shipped web bundle (`www/`). They are **build/dev tooling**:

| Package | Pulled in by | Exposure | Action |
|---|---|---|---|
| `tar` (many advisories, "critical") | `@capacitor/cli` (`cap sync`/`cap add`) | Only when extracting a malicious tar archive on the developer machine. The CLI extracts templates it downloads from Capacitor; the app never runs it. | Not exploitable in the app. Upgrade with the next Capacitor patch release. |
| `@xmldom/xmldom`, `cross-spawn`, `brace-expansion`, `glob`, `minimatch` | `@capacitor/cli` | Dev-machine only (ReDoS / path handling on local project files). | Same. |
| `@capacitor/android`, `@capacitor/ios` (flagged "critical") | transitive advisory via the CLI chain | These packages are the native project sources; no code from the flagged chain ships in the app. | Same. |
| `sharp` (high) | `generate-icons.js` only | Image decoding of our own icon source on a developer machine. | Optional: `sharp@0.35` is a semver-major bump; do it when icons are next regenerated. |

`npm audit fix` (non-breaking) would also upgrade `@capacitor/core|ios|android` 8.3 → 8.7.1. That changes the native layer and could not be verified without Xcode/Android Studio or a device, so it was **tried and reverted**. Recommended: do the Capacitor patch upgrade deliberately in its own commit, then `npx cap sync` and a device test. `npm audit --omit=dev` still lists the same CLI chain because Capacitor lists the CLI as a regular dependency.
The new Playwright and axe-core packages are `devDependencies` and are not installed for the app build.

## 4. Android note
The three native plugins merge these permissions into the Android manifest: `POST_NOTIFICATIONS`, `SCHEDULE_EXACT_ALARM`, `WAKE_LOCK`, `RECEIVE_BOOT_COMPLETED`. Review them against Google Play's policy (exact alarms are restricted) before any Play submission. iOS needs no extra Info.plist key for local notifications; the permission prompt is only shown after the user enables yellow-card alerts and reads the in-app explanation.
