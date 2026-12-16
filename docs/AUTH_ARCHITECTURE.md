# Access levels and authentication architecture

**Product decision (Dec 2026, supersedes "mandatory account"):** RugbyCoach.AI has three access levels.

| Level | Who | What they can do |
|---|---|---|
| **Quick Match** | unregistered | Time, score, card and share **one match at a time**, repeatably, offline. **Nothing permanent is saved**: no teams, squads, fixtures or match history. |
| **Touchline** (free) | registered account | Everything saved on the device (teams, squads, fixtures, history, settings), JSON export/import, offline access for 30 days between server checks, optional cloud backup. |
| **Pro Coach** (future, paid) | registered + entitled | Performance analysis. **Not implemented**; no payments exist. |

Supabase authentication is unchanged (PKCE, Keychain/Keystore sessions, 30-day offline policy, reset, confirmation, delete). What changed is that **the app no longer requires an account to open**; the account now guards *saved data and cloud backup*.

## Principles
1. **The network is never required to launch or to track a match.** Access level is decided from local state; the server is consulted afterwards in the background.
2. **Offline ≠ unauthenticated ≠ expired.** Only a *definitive* server rejection ends a session. Timeouts, airplane mode, paused projects and 5xx never sign anyone out.
3. **Secrets live in secure storage.** Tokens are never written to `localStorage` on a device.
4. **Local data is never deleted by an authentication event** (sign-out, expiry, rejection, account deletion unless the user ticks "erase from this phone"). It is only **hidden** from anyone who is not the owning account.
5. **A live match is never interrupted** (sign-in screens and account switches wait until the match closes) **and is saved to the account it was played under.**
6. **A match is never lost between "play" and "saved".** It is held until the save is verified or the user explicitly discards it.

## Where data lives (storage.js)
| Key | Contents | Who can read it in the app |
|---|---|---|
| `rk3u_<userId>_teams / _hist / _fixtures / _fixtures_url / _sync / _conflicts` | That account's permanent data and backup bookkeeping | Only that account, only while it is signed in (the store has a *scope*; with no scope every permanent read returns empty and every write is refused) |
| `rk3_match` | The live match (temporary, needed for crash recovery); carries `owner` (account id or `null`) | The owner; a match owned by another account is left untouched, not offered |
| `rk3_pending_save` | ONE finished Quick Match waiting to be saved `{rec, intent}` | Anyone on the phone sees "Unsaved match"; it is saved to whichever account signs in *with the intent to save it* or confirms |
| `rk3_teams / rk3_hist / rk3_fixtures`, `rk_*` | The **device pool**: data written by earlier versions (never deleted) | Nobody, until an account **claims** it (copy, once) |
| `rk3_account` | `{email, since, verifiedAt, uid}`; `uid` lets the scope be applied synchronously at launch | n/a (no credentials) |
| `rk3_settings` | Device preferences (appearance, defaults, haptics…) | Device-wide; a subset is backed up per account when backup is on |

**Honest scope.** Scoping is application-level isolation. Local data is **not encrypted by the app** (it relies on the iPhone passcode and iOS data protection). Someone with the unlocked phone and developer tools can read other accounts' keys. Do not describe this as encryption.

## Access state machine
```
launch ──► read cached session (no network)
            ├─ none ─────────────────────────────► QUICK MATCH   (scope = null; home shows Quick Match + "create account / sign in")
            ├─ session ≤30 days since server confirmed ► TOUCHLINE (scope = user id; background verify)
            ├─ session older / never verified / clock moved back ► "Confirm your account" (needs one online check; Sign out → Quick Match)
            └─ server rejects (definitive) ──────► tokens wiped → QUICK MATCH + "session expired" sign-in page (dismissible); saved data kept & hidden
sign in / register / confirm link ─► TOUCHLINE → claim old data? → save waiting match → offer cloud backup
sign out ─► QUICK MATCH   (data stays on the phone, returns on sign-in)
delete account ─► QUICK MATCH   (cloud data erased first; local data kept (returned to the claimable pool) or erased by choice)
```

## Quick Match
* **Setup:** just two team names (no saved teams exist). No squads can be saved; scorers are picked by shirt number.
* **Full time** shows exactly four options: **Create a free account and save this match · Sign in and save this match · Share the result · Continue without saving** (plus View Stats/Timeline). "New Match" (which could drop an unsaved match) is not offered.
* The finished match is written to `rk3_pending_save` **at full time**, before any choice. It survives: registration, the confirmation e-mail, app kills, deep links, failed registration (offline, existing e-mail, weak password, wrong password), and "Not now". It is removed **only** after `commitPending()` has added it to the account's history *and read it back*, or after an explicit, confirmed "Continue without saving".
* Starting another Quick Match while one is unsaved asks first ("Discard and start new").
* **Repeatable:** there is no counter, trial or flag; every launch is the same.
* `intent: 'save'` is set when the user taps "Create account / Sign in and save this match" (also from the home "Unsaved match" card). After sign-in the match is saved **automatically**. If the user signs in some other way, the app **asks** ("Save your unsaved match?").
* The save target is the account that actually signed in (`rk3u_<thatId>_hist`); other accounts on the phone never receive it.

## Claiming data from earlier versions (the device pool)
| Situation | Behaviour |
|---|---|
| Upgrading user already signed in, and the stored account matches the session | Pool is **copied silently** into that account. No question. Nothing deleted. |
| Former no-account user (or a different e-mail) signs in / registers | A dialog asks: "Add saved data to this account?" (counts shown). Yes → copied; No → stays hidden and unclaimed (asked again next launch). |
| Pool already claimed | Never offered to anyone else. |
| Account deleted without "erase" | Its data is copied back to the pool and the claim released, so the next account can adopt it. |
Claiming is verified (read-back) before the claim marker is written; a full disk leaves it unclaimed and retryable.

## Shared devices
Switching accounts swaps the scope: B sees none of A's teams, history or fixtures, and A's data is intact when A returns. A's live match is not offered to B. The pool is claimed once. Account B's cloud backup is a separate state (own consent, own cursor); A's data is never uploaded as B's (tested). **Open product question:** a *different person* who knows the device passcode and signs into *their* account sees only their own data in the app.

## Modules
| File | Responsibility |
|---|---|
| `www/js/session.js` | Secure session adapter (Keychain / Keystore), legacy plaintext-session migration, **offline access policy** (`evaluate`). |
| `www/js/online.js` | Supabase auth (PKCE), error classification (incl. `sync-*` kinds), `verify()`, reset, resend, deep links, guaranteed local sign-out, `deleteAccount({wipeCloud})`, `syncTransport`. Returns `userId` from every sign-in path. |
| `www/js/storage.js` | Versioned local storage, **account scope**, pending save, device pool (claim/release), `eraseUser`, sync bookkeeping. |
| `www/js/sync.js` | Local-first cloud backup engine. See `CLOUD_BACKUP_DESIGN.md`. |
| `www/js/app.js` | Access-level state, account page on request (`openAuth`, dismissible), `completeSignIn` → `runAfterSignIn` (claim → pending → backup consent), Quick Match full-time flow, sync scheduling and UI. |
| `www/index.html` | `#pg-auth` (opened on request; "Not now" unless it is a required step such as *Confirm your account* or *New password*), `#quickCard`, full-time options, consent/claim dialogs, Settings → Cloud backup. |

## Session storage
* **iOS / Android:** `@aparajita/capacitor-secure-storage` (MIT, free) → Keychain / Keystore, *AfterFirstUnlock, this device only* (readable for background refresh, excluded from backups, never synced). supabase-js `storage` points at it, so access/refresh tokens and the PKCE verifier are in the Keychain.
* Plugins are reached via `Capacitor.Plugins.<Name>` (verified on device; `registerPlugin` does not exist there). Native calls take `{prefixedKey, data, sync, access}`.
* If the secure plugin is missing or a write fails on a device the session is **memory-only** (sign in again next launch). Never downgraded to `localStorage`.

## Offline access policy (unchanged; 30 days approved by the owner)
| Situation | Result |
|---|---|
| No stored session | Quick Match. |
| Session + server confirmed the account **≤ 30 days ago** | Full Touchline access, no network call blocking launch. Offline banner counts remaining days. |
| Session but **> 30 days**, never verified, or clock moved back > 1 day | "Confirm your account": needs one online check; Try again; Sign out (→ Quick Match). Nothing deleted. |
| Server **definitively** rejects the session | Tokens wiped; sign-in page with "Your session has expired… saved data kept on this phone"; dismissible (Quick Match). |
| Offline / timeout / 5xx / paused project | Keep the session; stay within the policy. |
| Session lost during a live match | Sign-in page **and the account switch** wait until the match closes; the match is saved to the account it was played under. |

## Flows (as before, with these changes)
* **Register / sign in / forgot / code / new password:** unchanged; they open from the Quick Match home, Settings or the full-time options and can be dismissed with **← Not now** (except the required *Confirm your account* and *New password*).
* **Sign-out:** `signOut({scope:'local'})` then always wipes the auth keys (supabase-js keeps the session if the server call fails). Returns to Quick Match. The library's *echo* `SIGNED_OUT` event is ignored for 2 s so it cannot end the **next** account's session (found by the shared-device test).
* **Delete account:** needs network. If cloud backup is available, **cloud data is erased first** (`sync_delete_all`); a real failure there keeps the account. Then the `delete-user` Edge Function. Choice: keep the phone's data (returned to the claimable pool) or erase *that account's* data (other accounts on the phone untouched).

## Upgrade from the App Store build
* Legacy plaintext session → copied to the Keychain, read back, then removed.
* Signed-in users go straight to home; their device data is **silently claimed** by their account; the 30-day window starts at upgrade.
* Former no-account users open on Quick Match; their old data is **kept, hidden, and offered** when they sign in. Nothing is deleted at any step (tested).

## Deep link
`ai.rugbycoach.app://auth-callback` (iOS `CFBundleURLTypes`, Android intent-filter; bundle ID unchanged). Only this scheme+host is accepted; PKCE makes the code useless without this device's verifier. Each URL is processed once.

## Required Supabase dashboard settings (NOT changed by this branch)
See `SUPABASE_DASHBOARD_AUTH_SETUP.md` (custom SMTP, redirect URL, templates, minimum password length). The `delete-user` Edge Function source is not in the repo and still needs verification.
