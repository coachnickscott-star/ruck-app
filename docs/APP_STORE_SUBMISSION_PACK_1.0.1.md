# App Store submission pack — RugbyCoach.AI 1.0.1 (build 4)
Copy-paste text for App Store Connect. Nothing here has been submitted. Limits: name 30, subtitle 30, keywords 100, promo 170, description 4000.

## Listing
**Name:** RugbyCoach.AI  **Subtitle:** Rugby timer, score & cards  
**Keywords (≤100):** `rugby,timer,scorer,yellow card,coach,touchline,match,score,referee,clock,fixtures,squad`  
**Promotional text:** Run a rugby match from the touchline: clock, score and yellow cards that follow playing time. Free account; works offline once you are signed in.

**Description**
> RugbyCoach.AI is the simple, reliable way to run a rugby match from the touchline.
>
> FREE ACCOUNT — everything included
> • Create a free account once; after that the app works fully offline
> • Match clock with half-time and full-time, count-up or count-down
> • Score tries, conversions, penalty goals and drop goals with one hand
> • Yellow-card timers that follow playing time exactly, with optional alerts when a card ends
> • Undo, edit any recorded event afterwards (team, scorer, minute, kicker, conversion), and a match in progress is recovered if the app closes
> • Saved teams, squads, fixtures and permanent match history on your phone
> • Share the result with your team
> • Back up and restore your data as a JSON file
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
* Data collected: **Contact Info → Email Address** (every user has an account) — linked to the user, **not** used for tracking, purpose App Functionality. Nothing else.
* Tracking: **No.** (No ATT prompt, no ad SDK, no analytics.)
* Do **not** declare User Content yet: cloud backup ships **OFF** in this build (`CONFIG.syncAvailable:false`). Declare it in the release that enables it.
* Export compliance: Info.plist now sets `ITSAppUsesNonExemptEncryption = NO` (only standard HTTPS and the Keychain are used). **You make this legal declaration — confirm it is correct for you.**

## App Review notes (paste into “Notes”)
> RugbyCoach.AI is a rugby match timer and scorer for coaches.
> **A free account is required** (register or sign in on first launch). It is central to the app: it protects each coach's saved teams, squads, fixtures and match history on the device, and the app works offline for up to 30 days after sign-in.
> Please use the demo account below. Launch the app → sign in → Match Tracker → start a match, score, give a yellow card, finish; the match appears in Recent Matches. Registration itself sends a confirmation e-mail (custom SMTP).
> **Demo account (already confirmed; you do not need to receive any email):**
> Email: `<DEMO EMAIL>`  Password: `<DEMO PASSWORD>`
> The demo account has sample teams and a match in History. Turn on Airplane Mode after signing in to see offline use.
> Account deletion: Settings → Account → Delete account (permanent, in-app).
> No advertising, no tracking, no third-party analytics. Yellow-card notifications are optional and only requested after the user switches the feature on in Settings and reads the explanation.
> Sign-in is email + password with our own account; no third-party/social login is offered.

## Creating the App Review demo account (≈10 min, by hand — never commit the credentials)
1. Supabase dashboard → project `nzjdyqugpapamxrfjara` → Authentication → Users → **Add user → Create new user**; e.g. `appreview+rugbycoach@<a domain/inbox you control>`, a strong unique password, and tick **Auto Confirm User** (this bypasses e-mail delivery).
2. Install the release-candidate build (TestFlight) on a phone, sign in as that user and set up the sample data: two teams with squads (1–15), one finished match (a try + conversion, a penalty, a yellow card) so Match History is not empty, and one fixture.
3. Sign out and back in once to prove it, then force-quit with Airplane Mode on to prove offline launch.
3a. In App Store Connect tick **Sign-in required** and fill the demo account fields (the app has no guest mode, so this is mandatory).
4. Put the e-mail/password in the App Store Connect “Sign-in required → Demo account” fields **and** the notes above. Keep the account until the review ends; do not let the Supabase project pause (see `MONITORING.md`).
5. After approval you may delete the user (Authentication → Users).
