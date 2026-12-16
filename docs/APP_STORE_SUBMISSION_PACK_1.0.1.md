# App Store submission pack — RugbyCoach.AI 1.0.1 (build 4)
Copy-paste text for App Store Connect. Nothing here has been submitted. Limits: name 30, subtitle 30, keywords 100, promo 170, description 4000.

## Listing
**Name:** RugbyCoach.AI  **Subtitle:** Rugby timer, score & cards  
**Keywords (≤100):** `rugby,timer,scorer,yellow card,coach,touchline,match,score,referee,clock,fixtures,squad`  
**Promotional text:** Track a match in seconds — no account needed. Add a free account to keep your teams, squads and match history.

**Description**
> RugbyCoach.AI is the simple, reliable way to run a rugby match from the touchline.
>
> QUICK MATCH — no account needed
> • Match clock with half-time and full-time, count-up or count-down
> • Score tries, conversions, penalty goals and drop goals with one hand
> • Yellow-card timers that follow playing time exactly, with optional alerts when a card ends
> • Undo, and a match in progress is recovered if the app closes
> • Share the result with your team
>
> TOUCHLINE — free account
> • Permanent match history on your phone
> • Saved teams, squads and fixtures
> • Edit any recorded event afterwards (team, scorer, minute, kicker, conversion)
> • Back up and restore your data as a JSON file
> • Works offline after you have signed in
>
> BUILT FOR MATCH DAY
> • Large touch targets, clear outdoor text, dark mode and VoiceOver support
> • Screen stays on during a match; light haptic feedback (both optional)
> • No adverts and no tracking
>
> Your teams and matches are stored on your phone and kept separate for each account.

**What's New:** use the “What's new” block in `docs/RELEASE_NOTES_1.0.1.md`.  
**Support URL / Privacy Policy URL:** must be live and show the *new* text — see blocker B1 in `RC_1.0.1_STATUS.md`.
**Age rating:** 4+ (no objectionable content, no user-generated content shared with others). **Category:** Sports.

## App Privacy answers (declare exactly this for 1.0.1)
* Data collected: **Contact Info → Email Address** (only if the user creates an account) — linked to the user, **not** used for tracking, purpose App Functionality. Nothing else.
* Tracking: **No.** (No ATT prompt, no ad SDK, no analytics.)
* Do **not** declare User Content yet: cloud backup ships **OFF** in this build (`CONFIG.syncAvailable:false`). Declare it in the release that enables it.
* Export compliance: Info.plist now sets `ITSAppUsesNonExemptEncryption = NO` (only standard HTTPS and the Keychain are used). **You make this legal declaration — confirm it is correct for you.**

## App Review notes (paste into “Notes”)
> RugbyCoach.AI is a rugby match timer and scorer for coaches.
> **No login is needed to use the core function.** Launch the app → “Quick Match” → start a match, score, give a yellow card, finish, and share the result. A free account is optional and only adds saved match history, saved teams/squads/fixtures, event editing, and backup/restore. At full time the app offers “Create account & save”, “Sign in & save”, share, or continue without saving.
> **Demo account (already confirmed; you do not need to receive any email):**
> Email: `<DEMO EMAIL>`  Password: `<DEMO PASSWORD>`
> Sign in via Home → Sign in (or Settings). The demo account has sample teams and a match in History.
> Account deletion: Settings → Account → Delete account (permanent, in-app).
> No advertising, no tracking, no third-party analytics. Yellow-card notifications are optional and only requested after the user switches the feature on in Settings and reads the explanation.
> Sign-in is email + password with our own account; no third-party/social login is offered.

## Creating the App Review demo account (≈10 min, by hand — never commit the credentials)
1. Supabase dashboard → project `nzjdyqugpapamxrfjara` → Authentication → Users → **Add user → Create new user**; e.g. `appreview+rugbycoach@<a domain/inbox you control>`, a strong unique password, and tick **Auto Confirm User** (this bypasses e-mail delivery).
2. Install the release-candidate build (TestFlight) on a phone, sign in as that user and set up the sample data: two teams with squads (1–15), one finished match (a try + conversion, a penalty, a yellow card) so Match History is not empty, and one fixture.
3. Sign out and back in once to prove it, with Airplane Mode on to prove offline use.
4. Put the e-mail/password in the App Store Connect “Sign-in required → Demo account” fields **and** the notes above. Keep the account until the review ends; do not let the Supabase project pause (see `MONITORING.md`).
5. After approval you may delete the user (Authentication → Users).
