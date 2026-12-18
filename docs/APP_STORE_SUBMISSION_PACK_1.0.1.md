# App Store submission pack — RugbyCoach.AI 1.0.1 (build 4)
Copy-paste text for App Store Connect. Nothing here has been submitted. Limits: name 30, subtitle 30, keywords 100, promo 170, description 4000.

## Listing
**Name:** RugbyCoach.AI  **Subtitle:** Rugby timer, score & cards  
**Keywords (≤100):** `rugby,timer,scorer,yellow card,coach,touchline,match,score,referee,clock,fixtures,squad`  
**Promotional text:** Run a rugby match from the touchline: clock, score and yellow cards that follow playing time. Free account, saved teams and optional backup; match tracking works offline after sign-in.

**Description**
> RugbyCoach.AI is the simple, reliable way to run a rugby match from the touchline.
>
> FREE ACCOUNT — all current match tools included
> • Create a free account; match tracking and saved records work offline for up to 30 days between online account checks
> • Match clock with half-time and full-time, count-up or count-down
> • Score tries, conversions, penalty goals and drop goals with one hand
> • Yellow-card timers that follow playing time exactly, with optional alerts when a card ends
> • Undo, edit any recorded event afterwards (team, scorer, minute, kicker, conversion), and a match in progress is recovered if the app closes
> • Saved clubs, teams, reusable team sheets, previous opponents, fixtures and match history on your phone
> • Find club suggestions and load your preferred team sheet for a new match
> • Optional free cloud backup and restore for teams, team sheets, completed matches and supported settings
> • Share the result with your team
> • Back up and restore your data as a JSON file
>
> BUILT FOR MATCH DAY
> • Large touch targets, clear outdoor text, dark mode and VoiceOver support
> • Screen stays on during a match; light haptic feedback (both optional)
> • No adverts and no tracking
>
> Your records are stored on your phone, separate for each account. Cloud backup is optional and off by default; player names are excluded from the dedicated name fields unless you choose to back them up.

**What's New:** use the “What's new” block in `docs/RELEASE_NOTES_1.0.1.md`.  
**Support URL / Privacy Policy URL:** must be live and show the *new* text — see blocker B1 in `RC_1.0.1_STATUS.md`.
**Age rating:** 4+ (no objectionable content, no user-generated content shared with others). **Category:** Sports.

## App Privacy answers — intended backup-enabled 1.0.1 (draft for approval)
Use only after the migration, build flag, live testing and policy publication have been approved. Apple guidance: https://developer.apple.com/app-store/app-privacy-details/.

| Data type | Collected? | Linked to user? | Tracking? | Purpose |
|---|---|---|---|---|
| Contact Info → Email Address | Yes | Yes | No | App Functionality |
| Identifiers → User ID | Yes | Yes | No | App Functionality |
| User Content → Other User Content | Yes (optional cloud backup: teams, sheets, completed matches, optional player names) | Yes | No | App Functionality |
| Search History | Yes — retained query text verified in production gateway logs | Recommend Linked conservatively unless de-identification and no re-linkage are confirmed | No | App Functionality |
| Contact Info → Name | Review/declare if player names are included in opt-in backup (first/last names rather than account display name) | Linked to the submitting account | No | App Functionality |
| Diagnostics → Other Diagnostic Data | Review gateway request metadata retained for security and service troubleshooting | Confirm linkage; use conservative linked classification if not de-identified | No | App Functionality |

- Tracking: No. No ATT prompt, ad SDK or third-party analytics in this release. Production club-directory gateway logs directly showed retained search terms in request URLs and device user-agent data. The search client does not send the authentication-project session. This does not establish that provider logs are de-identified or cannot be linked; Apple treats data as linked unless appropriate de-identification and no re-linkage apply. Review IP addresses, identifiers and technical diagnostics before finalising the answers; do not certify that nothing else is collected until confirmed.
- Apple defines collection as off-device readable data retained beyond the request. Optional backup is disclosed notwithstanding its opt-in design.
- Export compliance: `ITSAppUsesNonExemptEncryption = NO` remains the owner's declaration to verify.
- No claims about Pro or subscriptions in this release.

## App Review notes (paste into “Notes”)
> RugbyCoach.AI is a rugby match timer and scorer for coaches.
> **A free account is required** (register or sign in on first launch). It is central to the app: it protects each coach's saved teams, reusable team sheets and match history, and enables optional account-based cloud backup and restoration of those records across devices. Backup is off by default, and player-name backup is a separate default-off choice. Core match tracking works offline for up to 30 days after sign-in.
> Please use the demo account below. Launch the app → sign in → Match Tracker → start a match, score, give a yellow card, finish; the match appears in Recent Matches. Registration itself sends a confirmation e-mail (custom SMTP).
> **Demo account (already confirmed; you do not need to receive any email):**
> Email: `<DEMO EMAIL>`  Password: `<DEMO PASSWORD>`
> After signing in and enabling optional backup on a fresh review device, pre-seeded sample teams and match history should restore. If no seed has been verified, remove this sentence before submission. Turn on Airplane Mode after signing in to see offline use.
> Account deletion: Settings → Account → Delete account (permanent, in-app).
> No advertising, no tracking, no third-party analytics. Yellow-card notifications are optional and only requested after the user switches the feature on in Settings and reads the explanation.
> Sign-in is email + password with our own account; no third-party/social login is offered.

## Creating the App Review demo account (≈10 min, by hand — never commit the credentials)
1. Supabase dashboard → project `nzjdyqugpapamxrfjara` → Authentication → Users → **Add user → Create new user**; e.g. `appreview+rugbycoach@<a domain/inbox you control>`, a strong unique password, and tick **Auto Confirm User** (this bypasses e-mail delivery).
2. Install the release-candidate build (TestFlight) on a phone, sign in as that user and set up the sample data: two teams with squads (1–15), one finished match (a try + conversion, a penalty, a yellow card) so Match History is not empty, and one fixture. Enable cloud backup (names off) and confirm a separate clean install restores the sample teams and history; fixtures are local only.
3. Sign out and back in once to prove it, then force-quit with Airplane Mode on to prove offline launch.
3a. In App Store Connect tick **Sign-in required** and fill the demo account fields (the app has no guest mode, so this is mandatory).
4. Put the e-mail/password in the App Store Connect “Sign-in required → Demo account” fields **and** the notes above. Keep the account until the review ends; do not let the Supabase project pause (see `MONITORING.md`).
5. After approval you may delete the user (Authentication → Users).
