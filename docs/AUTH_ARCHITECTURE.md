# Account and authentication architecture

**Product decision (18 Dec 2026, Issue #3 — supersedes the 17 Dec "Quick Match" decision):** every user registers or signs in before using the app. There is **no anonymous / guest / Quick Match path**. All current features are free. Cloud backup and restore are free (and still switched off until the owner approves the production migration — see `CLOUD_BACKUP_STAGING_RUNBOOK.md`). Premium (Pro Coach) is out of scope for this release.

| Who | Can do |
|---|---|
| **Signed out** (no session, or the server definitively rejected it) | Only the registration / sign-in gate. It cannot be dismissed; the screens behind it are hidden from focus and VoiceOver. |
| **Signed in** (session confirmed with the server within 30 days) | Everything, **online or offline**: timer, scoring, cards, teams, squads, fixtures, history, sharing, JSON export/import. Launch never needs the network. |
| **Signed in, not confirmed for >30 days** | "Confirm your account": one online check needed. Nothing is deleted. |

## Principles
1. **The network is never required to launch or to track a match for a previously signed-in coach.** The gate decision comes from the stored session and the offline policy; the server is consulted afterwards in the background.
2. **Offline ≠ unauthenticated ≠ expired.** Only a *definitive* server rejection ends a session. Timeouts, airplane mode, paused projects and 5xx never sign anyone out.
3. **A first-time user must be online once** (to register and confirm the e-mail). That is inherent to mandatory registration; the gate says so in plain words.
4. **Secrets live in secure storage.** Tokens are in the Keychain / Keystore on a device, never `localStorage`.
5. **Local data is never deleted by an authentication event** (sign-out, expiry, rejection). Account deletion erases that account's local data by default (the user is offered a backup file first and may untick the option). It is only **hidden** from anyone who is not the owning account.
6. **A live match is never interrupted** (the gate and any account switch wait until the match closes) **and is saved to the account it was played under.**
7. **A match is never lost between "play" and "saved".** If no account exists when a match ends (session lost mid-match) or a pre-release build left one, it is held in one *pending save* slot until an account saves it or the user explicitly discards it.

## Where data lives (storage.js)
| Key | Contents | Who can read it in the app |
|---|---|---|
| `rk3u_<userId>_teams / _hist / _fixtures / _fixtures_url / _sync / _conflicts` | That account's permanent data and backup bookkeeping | Only that account, only while signed in (the store has a *scope*; with no scope every permanent read returns empty and every write is refused) |
| `rk3_match` | The live match (crash recovery); carries `owner` | The owner. A match owned by another account is left untouched. A match with **no owner** (left by a pre-release build) is not opened behind the gate and is **adopted by the first account that signs in** |
| `rk3_pending_save` | ONE finished match waiting for an account | Offered to whichever account signs in: asked "Save your unsaved match?"; if declined it stays as an *Unsaved match* card on that account's home (Save / Share / Discard) |
| `rk3_teams / rk3_hist / rk3_fixtures`, `rk_*` | The **device pool**: data from earlier versions (never deleted) | Nobody until an account **claims** it (copy, once) |
| `rk3_account` | `{email, since, verifiedAt, uid}` (no credentials) | n/a |
| `rk3_settings` | Device preferences | Device-wide; a subset is backed up per account when backup is on |

**Honest scope.** Scoping is application-level isolation. Local data is **not encrypted by the app** (it relies on the iPhone passcode and iOS data protection). Do not describe it as encryption.

## Access state machine
```
launch ──► read cached session (no network)
            ├─ none ─────────────────────────────► GATE (registration; sign-in if this phone has signed in before)
            ├─ session ≤30 days since server confirmed ► SIGNED IN (scope = user id; background verify)
            ├─ session older / never verified / clock moved back ► "Confirm your account" (needs one online check)
            └─ server rejects (definitive) ──────► tokens wiped → GATE with "session expired"; saved data kept & hidden
sign in / register / confirm link ─► SIGNED IN → claim old data? → handle unsaved match → offer cloud backup
sign out ─► GATE (sign-in)           data stays on the phone and returns on sign-in
delete account ─► GATE (register)    export offered; cloud data erased first; this account's local data erased (default) or, if the user unticks, kept in the claimable pool
```

## Upgrading from the App Store build / earlier builds
| Situation | Behaviour |
|---|---|
| Signed-in user (plaintext session from the published app) | Session moved to the Keychain, read back, then the plaintext copy removed. Straight to home. Device data **silently claimed** by their account (same e-mail). 30-day window starts at upgrade. Nothing deleted. |
| Former no-account user, or a different e-mail | Gate first (registration/sign-in). After signing in: "Add saved data to this account?" (counts shown). Yes → copied; No → stays hidden and is asked again next launch. Legacy keys are never modified or deleted. |
| Live match in progress at upgrade | Restored for the account that signs in (owner adopted). |
| Finished-but-unsaved match from a pre-release build | Held; offered to the account that signs in; kept until saved or explicitly discarded. |
| Pool already claimed | Never offered to a second account. |

## Shared devices
Switching accounts swaps the scope: B sees none of A's teams, history or fixtures, and A's data is intact when A returns. A's live match is not offered to B. Account B's cloud backup is a separate state (own consent, own cursor); A's data is never uploaded as B's (tested).

## Modules
| File | Responsibility |
|---|---|
| `www/js/session.js` | Secure session adapter (Keychain / Keystore), legacy plaintext-session migration, **offline access policy** (`evaluate`, 30 days). |
| `www/js/online.js` | Supabase auth (PKCE), error classification, `verify()`, reset, resend, deep links, guaranteed local sign-out, `deleteAccount({wipeCloud})`, `syncTransport`. |
| `www/js/storage.js` | Versioned local storage, **account scope**, pending save, device pool (claim/release), `eraseUser`, sync bookkeeping. |
| `www/js/sync.js` | Local-first cloud backup engine (`CLOUD_BACKUP_DESIGN.md`). |
| `www/js/app.js` | Gate (`applyGateFromPolicy`, `showAuth`), `completeSignIn` → `runAfterSignIn` (claim → unsaved match → backup consent), sign-out / delete, sync scheduling and UI. |
| `www/index.html` | `#pg-auth` (cannot be dismissed), `#pendingCard`, consent/claim dialogs, Settings → Account / Cloud backup / Your data. |

## Session storage
* **iOS / Android:** `@aparajita/capacitor-secure-storage` (MIT, free) → Keychain / Keystore, *AfterFirstUnlock, this device only*. supabase-js `storage` points at it, so the access/refresh tokens and PKCE verifier are in the Keychain.
* If the secure plugin is missing or a write fails on a device the session is **memory-only** (sign in again next launch). Never downgraded to `localStorage`.

## Offline access policy (30 days, approved by the owner)
| Situation | Result |
|---|---|
| No stored session | Gate. |
| Session + server confirmed the account **≤ 30 days ago** | Full access, no blocking network call. Offline banner counts the remaining days. |
| Session but **> 30 days**, never verified, or clock moved back > 1 day | "Confirm your account": one online check; Try again; Sign out. Nothing deleted. |
| Server **definitively** rejects the session | Tokens wiped; sign-in with "Your session has expired… saved data kept on this phone". |
| Offline / timeout / 5xx / paused project | Keep the session; stay within the policy. |
| Session lost during a live match | Sign-in appears **after** the match closes; the match is saved to the account it was played under. |

## Flows
* **Register:** e-mail + password (≥8) → **"Enter your verification code"** screen (cursor in the box, `autocomplete=one-time-code`, numeric keypad). Paste or autofill works (non-digits are dropped); the sixth digit submits automatically (`verifyOtp`, type `signup`), establishes the session and continues to the home screen. *Send a new code* has a 30 s cooldown and invalidates the old code. Wrong, expired and already-used codes show one message (Supabase does not distinguish them) with next steps (retype, new code, or sign in if already confirmed). **The code works from any device**: on another phone use Sign in → *I have a verification code* → e-mail + code. The link (`ai.rugbycoach.app://auth-callback`, PKCE) remains as an alternative on the registering phone; it can fail from some mail apps, hence the code. Signing in with an unconfirmed account opens the same code screen.
* **Forgot password:** *Send reset code* → straight to the **reset code screen** with the generic "if an account exists…" message (no account enumeration; same for unknown addresses). Enter the 6-digit code and a new password (works from any device); *Send a new code* has a cooldown and invalidates the old code. The link → new-password screen remains as an alternative. An interrupted reset is resumed on relaunch (`rk3_recovery_pending`).
* **Sign-out:** `signOut({scope:'local'})`, then the auth keys are always wiped. The library's *echo* `SIGNED_OUT` event is ignored for 2 s so it cannot end the **next** account's session.
* **Delete account:** needs network. If cloud backup is available the cloud data is erased **first** (`sync_delete_all`); a real failure keeps the account. Then the `delete-user` Edge Function. **Decision (19 Dec 2026): erase is the default.** The dialog offers *Export a backup file first*, and a ticked box "erase this account's teams, team sheets, match history and settings from this device". Why: a kept copy goes into the claimable pool, so the next person to register on that phone could claim someone else's squads (possibly children's names). Unticking keeps the old behaviour for coaches who want their data back on a new account. Other accounts on the phone are never touched.

## Deep link
`ai.rugbycoach.app://auth-callback` (iOS `CFBundleURLTypes`, Android intent-filter; bundle id unchanged). Only this scheme+host is accepted; PKCE makes the code useless without this device's verifier. Each URL is processed once.

## App Store note (guideline 5.1.1(v))
Mandatory registration is acceptable where account-based features are central. They are: saved teams and sheets, history, backup and restore. Review notes must explain this and **include a working, e-mail-confirmed review account**. A reviewer may still ask for guest access; do not silently reintroduce one — it needs an owner decision (Issue #3).

## Required Supabase dashboard settings (NOT changed by this branch)
`SUPABASE_DASHBOARD_AUTH_SETUP.md` (custom SMTP, redirect URL, templates, minimum password length). The `delete-user` Edge Function source is not in the repo and must be verified (`AUTH_AND_BACKUP_REVIEW.md` §4).
