# Privacy review — DRAFT for owner approval

Nothing in `privacy.html` or the in-app Privacy page has been changed. This compares the published wording with what the app **actually does** after this branch, and proposes replacement text.

## Behaviour vs current policy (privacy.html, "Last updated 5 April 2026")

| Policy statement | Reality (baseline) | Reality (this branch) |
|---|---|---|
| "When you first open Ruck, we ask for your email address. This is stored locally … used solely to contact you about product updates." | Email + **password** were collected via Supabase Auth (server-side account at `nzjdyqugpapamxrfjara.supabase.co`), mandatory at first launch. The policy describes a different system. | Account is **optional**. If created, email + hashed password are held by Supabase Auth. Local copy of the email is kept for display. |
| "This data never leaves your device" (match data) | True for teams/matches/squads. **But**: club-name search sends typed text to a second Supabase project; fixture import sent the user's calendar URL to public CORS proxies; teamsheet text was sent to Anthropic's API (could not authenticate, but the request was attempted). | Club search: typed text (≥ 2 chars) is sent to Supabase *only while typing a team name online*. Fixture import: direct request to the calendar host the user pasted (no proxies). Teamsheet: parsed **locally**, nothing sent. |
| "Ruck may display advertisements via Google AdMob … device identifiers" | True in baseline (banner + interstitial + ATT prompt). | **No advertising, no ATT, no identifiers.** |
| "We do not collect any analytics" | True (none found). | True. |
| "Share … data passed to the platform you choose" | True. | True; sharing is explicit. |
| Third-party fonts | Google Fonts CSS fetched at launch (IP address disclosed to Google). Not mentioned. | Removed. |
| Account deletion | In-app deletion calls an Edge Function (source not in repo, unverified). Policy says nothing; the in-app page says "email us". | In-app deletion unchanged server-side; client now reports failure honestly. Policy should describe it. |
| Contact | privacy.html: `coachnickscott@gmail.com`; in-app: `hello@rugbycoach.ai` | Pick one. |
| App name | "Ruck" | "RugbyCoach.AI" |

## Proposed replacement policy text

> **RugbyCoach.AI — Privacy Policy** · Last updated: [date]
>
> **The short version.** RugbyCoach.AI works without an account and without internet. Your teams, squads, scores and match history are stored only on your device. We do not run advertising, we do not track you, and we do not use analytics.
>
> **Data stored on your device.** Team names, player names, squads, match events and settings are saved in the app's local storage on your device. We cannot see or recover this data. It stays on your device until you delete it, delete the app, or export a backup file yourself (Settings → Export backup). If you sign out or delete your online account, this local data is not removed.
>
> **Optional account.** If you choose to create an account, we collect your email address and a password (stored by our authentication provider, Supabase, only as a salted hash). We use your email to let you sign in, to send the confirmation email, and, if you ask us to, to reply to you. Supabase processes this data for us on servers in [region — owner to confirm]. You can delete your account at any time in Settings → Account → Delete account, or by emailing [contact]. Deleting the account removes the email and credentials we hold; it does not affect data stored on your device.
>
> **Club search.** When you type a team name and your device is online, the text you type (at least two characters) is sent to our club-name database (Supabase) to suggest club names. It is not linked to your account or stored.
>
> **Fixture import.** If you paste a calendar link, the app requests that link directly from the website that hosts it (for example englandrugby.com), so that website will see your device's IP address. We do not receive or store the link or the fixtures; they are saved on your device. You can instead import a downloaded .ics file, which makes no network request.
>
> **Team sheet import.** PDF/Word team sheets are read on your device. They are not uploaded anywhere.
>
> **Sharing.** If you tap Share, the text of the score update is passed to the app you choose (for example WhatsApp). That app's own privacy policy applies. Nothing is shared unless you tap Share.
>
> **What we do not do.** We do not show ads, do not use advertising identifiers, do not track you across apps or websites, do not sell or share your data, and do not use third-party analytics.
>
> **Children.** The app is not directed at children under 13 and we do not knowingly collect their personal information. Team sheets may contain names that you choose to enter; please only enter names you have permission to record.
>
> **Your rights (UK GDPR).** You may ask us to access, correct or delete the personal data we hold (your account email). Contact [contact]. You may complain to the Information Commissioner's Office (ico.org.uk).
>
> **Changes.** If this policy changes materially we will update the date above and describe the change in the app's release notes.
>
> **Contact.** [single contact address]

## Decisions for the owner
1. One contact address (gmail vs `hello@rugbycoach.ai`) and the data controller's legal name/address if required for UK GDPR.
2. Supabase region for the auth project (the in-app text says "West Europe, London"; confirm in the dashboard).
3. App Store Connect → App Privacy questionnaire must match this text (see `RELEASE_CHECKLIST.md`).
4. Whether to keep collecting emails at all once premium is added (StoreKit does not need an account).
