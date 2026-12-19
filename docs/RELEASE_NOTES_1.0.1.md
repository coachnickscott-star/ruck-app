# RugbyCoach.AI 1.0.1 — release notes (DRAFT)

Version **1.0.1**, iOS build **4** (previous: 1.0 build 3), Android versionName 1.0.1 / versionCode 2.
*Confirm the build and version codes against App Store Connect / Play Console before uploading; they must be higher than anything already uploaded.*

## What's new (App Store "What's New" text, ≈ 4000 chars max)
Draft for the intended backup-enabled 1.0.1. Do not use until production migration, cloud-enabled candidate and acceptance are approved.
**Reliability**
- The app now opens correctly on the newest iOS versions.
- A match in progress is recovered if the app is closed or the phone restarts, and you choose how to continue.
- Yellow-card timers follow playing time exactly: they pause with the clock, survive half-time and never drift.
- Rapid double-taps can no longer double-count a score or start the clock twice.

**New**
- Create a free account and verify your email with a six-digit code; reset your password in the app.
- Save clubs, multiple teams and reusable team sheets, choose a default team and select recent opponents for quicker match setup.
- Optional free cloud backup and restore for teams, sheets, completed matches and supported settings. Player-name backup is off by default.
- **Edit any recorded event** — fix the team, scorer, minute, kicker or conversion, in a live match or afterwards from History. Score and timeline stay consistent.
- **Yellow-card alerts (optional):** get a notification when a card is over, even with the phone locked. Asked for only after you choose to turn it on.
- **Screen stays on** during a live match; light **haptic feedback** for scores and clock controls (both can be turned off in Settings).
- **Dark mode** (follows the phone, or choose Light/Dark), bigger touch targets, clearer text outdoors, and VoiceOver improvements.
- **Forgot password** and password reset, e-mail confirmation, and clearer sign-in errors.
- **Delete account** and **Sign out** in Settings.

**Changes**
- **Account required:** register or sign in once (free). After that the app works fully offline for up to 30 days between online check-ins. Existing local coaching records can be associated with your signed-in account.
- Once you have signed in, you can use all your saved match features **without internet for up to 30 days** before the app asks you to reconnect once.
- Teams and history are kept per account on your phone, so another account on the same phone cannot open them.
- Your sign-in is now kept in the iPhone's secure storage (Keychain).
- Advertising has been removed.
- Improved live match controls and a clearer Full Time screen with a Home button.

## Upgrade notes
- Existing signed-in users go straight to home. Anyone who used a previous version without signing in will be asked to create an account once; their teams and history are kept.
- JSON backup/restore remains free.

## Internal change list
See `git log ffb5693..HEAD`, `docs/TEST_REPORT.md`, `docs/AUTH_ARCHITECTURE.md`.
