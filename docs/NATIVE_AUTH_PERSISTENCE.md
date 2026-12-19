# Native sign-in persistence (Keychain) — root cause, fix, how to verify
Investigated 19 Dec 2026 on the iOS 27.2 simulator (iPhone 17). Local only; no production contact.

## Symptom
After signing in on a simulator build the coach saw "Could not save your sign-in securely on this device. You may need to sign in again next time." The app worked until it was closed, then asked for sign-in again. (Cloud restore, sheets, history and the player-name exclusion all worked: they do not depend on the Keychain.)

## Exact cause
Native diagnostics (a throw-away copy of the app calling the real SecureStorage plugin with a dummy value, logging only the error code and message; no credentials, tokens or user data):
| Call | Unsigned simulator build | Ad-hoc signed simulator build |
|---|---|---|
| plugin registered, reachable | yes | yes |
| `internalSetItem` | **fails: `osError`, "An OS error occurred (-34018)"** | OK |
| `internalGetItem` | OK (nothing found) | OK, value round-trips |
| `internalRemoveItem` | **fails (-34018)** | OK |
**OSStatus −34018 = `errSecMissingEntitlement`.** The debug builds made for the simulators used `CODE_SIGNING_ALLOWED=NO`. `codesign` showed the binary as *linker-signed only*, identifier `App` (not `ai.rugbycoach.app`) and no embedded entitlements, so it has no `application-identifier` and therefore no Keychain access group: **every Keychain write is refused**. The adapter then (correctly) kept the session in memory only, warned the coach, and did not fall back to plain storage. So the warning was telling the truth; the build was wrong, not the plugin, its registration (`Package.swift` links it, the bridge exposes `Capacitor.Plugins.SecureStorage`) or `session.js`.
Ruled out: plugin not registered (it is); wrong `access` option (same -34018 with none); Keychain accessibility class; the adapter logic (unit-tested against a plugin that fails exactly like this).
**Scope:** only unsigned simulator/debug builds. App Store / TestFlight builds are signed with the team's identity and provisioning profile, which supplies `application-identifier` automatically; **not verifiable on this Mac without the signing identity, so the real-iPhone/TestFlight sign-in persistence check stays on the acceptance checklist** (items 4, 11, plus Gate 2).

## Fix
1. **Build properly signed:** `npm run ios:sim:build` (= `scripts/build-ios-sim.sh`) builds Debug for the simulator with ad-hoc signing (`CODE_SIGN_IDENTITY="-"`, signing on) and then runs `scripts/verify-ios-sim-build.js`, which **refuses an app that is unsigned, linker-signed only, or has no entitlements**. Never build with code signing switched off.
2. **Diagnostics without leaking:** `session.js` now records the failing operation, the plugin's short error code and the numeric OS status (`adapter.diagnostics()`), and `app.js` logs them (`[auth] secure storage unavailable: secure-write-failed op=write code=osError osStatus=-34018`). Keys, values and the plugin's free-text message are never recorded (tested with a hostile error message).
3. **Unchanged on purpose:** the coach-facing warning is still shown, once, and a failed Keychain still means memory-only: there is no localStorage fallback (tested: localStorage stays empty, a legacy plaintext session is kept rather than deleted).

## Verification (signed build, simulator, offline)
Harness (throw-away copy, never committed): the signed app pointed at a dead local port (so genuinely offline, never contacting production), a **synthetic** session written through the real plugin, then reloaded:
* first launch: straight to Home with the saved team; "Offline mode … 30 days of offline use left"; **no warning**;
* **force quit and reopen** (boot count 2): Keychain session present, straight to Home;
* **simulator shutdown / boot (reboot)**, reopen (boot count 3): Keychain session present, straight to Home;
* **no network** throughout: no sign-in prompt (30-day offline policy).
Both existing simulators (original, and "RugbyCoach Restore Test") were reinstalled in place with the signed build; file counts and the three localStorage databases are unchanged. **Because the old build could never persist a session, each simulator needs one fresh sign-in; after that it persists.**

## Regression coverage
`test/session.test.js` (4 new): Keychain refusing writes (-34018) → one warning, safe diagnostic, memory only, localStorage untouched, no secret in the log; hostile error text cannot leak; healthy Keychain → no warning; legacy session kept when the Keychain refuses. `test/ios-signing.test.js` (5): verifier accepts the real signed outputs and rejects the real unsigned outputs; no committed script or npm command builds unsigned; the build script signs and verifies.
**Not automated (needs a device/simulator):** the end-to-end sign-in → force quit → reboot → offline relaunch check above. Repeat it after any change to signing, entitlements or the plugin, and on the first TestFlight build with a real account.
