# RugbyCoach.AI 1.0.1 — release notes (DRAFT)

Version **1.0.1**, iOS build **4** (previous: 1.0 build 3), Android versionName 1.0.1 / versionCode 2.
*Confirm the build and version codes against App Store Connect / Play Console before uploading; they must be higher than anything already uploaded.*

## What's new (App Store "What's New" text, ≈ 4000 chars max)
**Reliability**
- The app now opens correctly on the newest iOS versions.
- A match in progress is recovered if the app is closed or the phone restarts, and you choose how to continue.
- Yellow-card timers follow playing time exactly: they pause with the clock, survive half-time and never drift.
- Rapid double-taps can no longer double-count a score or start the clock twice.

**New**
- **Edit any recorded event** — fix the team, scorer, minute, kicker or conversion, in a live match or afterwards from History. Score and timeline stay consistent.
- **Yellow-card alerts (optional):** get a notification when a card is over, even with the phone locked. Asked for only after you choose to turn it on.
- **Screen stays on** during a live match; light **haptic feedback** for scores and clock controls (both can be turned off in Settings).
- **Dark mode** (follows the phone, or choose Light/Dark), bigger touch targets, clearer text outdoors, and VoiceOver improvements.
- **Forgot password** and password reset, e-mail confirmation, and clearer sign-in errors.
- **Delete account** and **Sign out** in Settings.

**Changes**
- **Quick Match:** you can track a match (timer, scoring, yellow cards, sharing the result) without an account. To save teams, squads, fixtures and match history, create a free account. At full time you can create an account or sign in and save the match, share it, or continue without saving.
- Once you have signed in, you can use all your saved match features **without internet for up to 30 days** before the app asks you to reconnect once.
- Teams and history are kept per account on your phone, so another account on the same phone cannot open them.
- Your sign-in is now kept in the iPhone's secure storage (Keychain).
- Advertising has been removed.
- Your existing teams, squads, match history and settings are kept.

## Upgrade notes
- Existing signed-in users go straight to home. Anyone who used a previous version without signing in will be asked to create an account once; their teams and history are kept.
- JSON backup/restore remains free.

## Internal change list
See `git log ffb5693..HEAD`, `docs/TEST_REPORT.md`, `docs/AUTH_ARCHITECTURE.md`.
