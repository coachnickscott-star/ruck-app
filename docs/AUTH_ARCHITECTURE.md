# Authentication architecture (mandatory account)

**Product decision (Dec 2026):** RugbyCoach.AI requires registration or sign-in on first install. Guest mode is **not** approved and has been removed (UI, code, strings, tests). Everything below is implemented on `feature/reliability-optimisation`.

## Principles
1. **Authentication is mandatory; the network is not.** Launching never waits for a request. The gate is decided from the locally stored session + the offline policy; the server is consulted afterwards, in the background.
2. **Offline ≠ unauthenticated ≠ expired.** Only a *definitive* server rejection ends a session. A timeout, airplane mode, DNS failure or a paused Supabase project (5xx/540) can never sign anyone out.
3. **Secrets live in secure storage.** Tokens are never written to `localStorage` on a device.
4. **Local data is never deleted by authentication events** (sign-out, expiry, session rejection). Only an explicit "erase data on this device" tick when deleting the account removes it.
5. **A live match is never interrupted** by the gate.

## Modules
| File | Responsibility |
|---|---|
| `www/js/session.js` | Secure session storage adapter (Keychain / Android Keystore), one-off migration of legacy plaintext sessions, and the **offline access policy** (`evaluate`). Pure & unit-tested. |
| `www/js/online.js` | Supabase auth calls (PKCE), error classification (`offline` / `unreachable` / `timeout` / `unavailable` / `invalid-credentials` / `unconfirmed` / `exists` / `rate-limit` / `weak` / `expired` / `session-invalid`), `verify()`, password reset, resend, deep-link handling, guaranteed local sign-out. |
| `www/js/storage.js` | Account record `rk3_account` = `{email, since, verifiedAt}` (no credentials), `rk3_last_email`, `eraseAll()`. |
| `www/js/app.js` | Gate UI/state machine (`initAuth`, `applyGateFromPolicy`, `verifyNow`, `endSession`, `authSubmit`, `handleDeepLink`, `recheckAuth`, sign-out, delete). |
| `www/index.html` | `#pg-auth` full-screen gate (no Back button): sign in, register, check-email, forgot, code, new password, verify. |

## Session storage
* **iOS / Android:** `@aparajita/capacitor-secure-storage` (MIT, free) → Keychain / Keystore. Items use *AfterFirstUnlock, this device only*: readable for background refresh, **excluded from backups, never synced**. The supabase-js `storage` option points at this adapter, so the access/refresh token and the PKCE verifier are all in the Keychain.
* The page does not bundle Capacitor's JS runtime, so plugins are reached via `Capacitor.Plugins.<Name>` (verified on device; `registerPlugin` does not exist there). Native calls take `{prefixedKey, data, sync, access}`.
* If the secure plugin is missing or a write fails on a device, the session is **memory-only** (user signs in again next launch) with a one-time toast. It is never silently downgraded to `localStorage`.
* Browser/dev: `localStorage` (no secure store exists).

## Offline access policy
| Situation | Result |
|---|---|
| No stored session | Gate: register (fresh install) or sign in (device with earlier data / email). |
| Session + server confirmed the account **≤ 30 days ago** (`verifiedAt`) | Full local access immediately, no network call blocking launch. Background `verify()`; success refreshes `verifiedAt`. If offline, a banner says so and counts remaining days. |
| Session but **> 30 days**, never verified, or device clock moved back > 1 day | "Confirm your account" screen: needs one successful server check. Retry button; Sign out. Nothing is deleted. |
| Server **definitively** rejects the session (`refresh_token_not_found`, `session_not_found`, `user_not_found`, 401/403 on the session call…) | Tokens wiped, gate on Sign in with "Your session has expired", e-mail pre-filled. |
| Offline / timeout / 5xx / paused project | Keep the session; stay within the policy above. |
| Session lost during a live match | Gate deferred until the match screen closes; banner explains. |

`verifiedAt` is refreshed on sign-in, successful `getUser()` and every `TOKEN_REFRESHED`. The window is `OFFLINE_GRACE_MS` in `session.js` (**product decision — 30 days proposed**).

**Honest scope:** the gate protects the *account and remote services*. Match data on the device is not encrypted by the app (it is protected by iOS data protection like any app). Someone with the unlocked phone can already read local storage; do not describe the gate as local-data protection.

## Flows
* **Register:** e-mail + password (≥ 8) + confirm → `signUp` with `emailRedirectTo = ai.rugbycoach.app://auth-callback`. With confirmation enabled there is no session: "Check your email" (resend, 30 s client cooldown; "use a different e-mail"). Confirm link → deep link → `exchangeCodeForSession` (PKCE) → signed in. Existing e-mail (empty `identities`) is reported.
* **Sign in:** validation, busy guard (double-tap safe), friendly errors, **Try again** only for retryable failures, `email_not_confirmed` explained.
* **Forgot password:** `resetPasswordForEmail` with the same redirect; always the generic "If an account exists…" (no account enumeration). Link → deep link → `PASSWORD_RECOVERY` → *new password* screen → `updateUser`. A flag (`rk3_recovery_pending`) forces that screen again if the app is killed before the password is saved (so a recovery session can't become a normal login). Alternative: **code entry** (`verifyOtp type=recovery`) — works if the reset e-mail template contains `{{ .Token }}`.
* **Token refresh:** supabase-js `autoRefreshToken`; on foreground `recheckAuth()` re-evaluates the policy and re-verifies if > 6 h since the last check; `online` event triggers `verifyNow()`.
* **Sign-out:** `signOut({scope:'local'})` then **always** wipes the three auth keys (supabase-js leaves the session in place if the server call fails — a real bug that would have kept an "offline sign-out" signed in). Teams/history/settings untouched. Works offline.
* **Delete account:** needs network (clear message otherwise). Calls the deployed `delete-user` Edge Function with the user's token (function source is not in this repo — see manual checks). Success → tokens wiped → registration. Failure keeps the user signed in. Checkbox *"Also erase my teams, match history and settings from this device"* (default off).

## Upgrade from the App Store build
* Legacy plaintext session (`sb-<ref>-auth-token` in localStorage) is **copied into the Keychain, read back, then removed**. If the secure write fails the legacy copy is kept for retry — never lost.
* An upgrading signed-in user is **not** forced to log in again: the 30-day offline window starts at upgrade.
* Teams, history, settings, fixtures and an in-progress match are migrated by the existing non-destructive storage migration (legacy keys are never deleted).
* A previous guest (data, no account) sees Sign in/Register once; data is device-local so it is intact afterwards. **Open product question:** if a *different* e-mail signs in on a device that holds another person's data, they see that data (device-local by design).

## Deep link
Custom scheme `ai.rugbycoach.app://auth-callback` (iOS `CFBundleURLTypes`, Android intent-filter; bundle ID unchanged). `handleAuthUrl` accepts **only** this scheme+host; PKCE means the code is useless without the verifier held in this device's Keychain. Each URL is processed once.

## Required Supabase dashboard settings (NOT changed by this branch)
1. Authentication → URL Configuration → **Redirect URLs**: add `ai.rugbycoach.app://auth-callback`. Until added, confirmation/reset e-mails fall back to the Site URL and the in-app link flow cannot complete (users can still confirm in a browser, then sign in; password reset needs the code path below).
2. (Optional but recommended) Reset-password e-mail template: include `{{ .Token }}` so the in-app code entry works even if the link opens in a browser.
3. Minimum password length: client enforces 8 for new passwords; sign-in accepts any length so existing 6-character passwords still work. Consider raising the server minimum.
4. Confirm the `delete-user` Edge Function is deployed and deletes the auth user (source is not in the repo).
