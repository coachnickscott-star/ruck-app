# Privacy review — DRAFT for owner approval

**Updated 18 Dec 2026: sign-in is mandatory again (Issue #3) — there is no no-account mode; cloud backup is free and optional; the policy text on this branch says so (privacy.html and in-app).** Earlier note: updated for mandatory authentication (Dec 2026). `privacy.html` and the in-app Privacy page have now been rewritten on this branch to match the revised model (account required, secure session storage, 30-day offline use, deletion, no ads/analytics, stale “Ruck”/AdMob text removed). **They are drafts: they need the owner's approval before any release, and the open items below must be decided.** The older table is kept for traceability.

## Revised authentication model vs policy (what changed)
| Topic | Policy now says | Reality |
|---|---|---|
| Account | Required to use the app; e-mail + password; password only as salted hash at Supabase | Supabase Auth (project `nzjdyqugpapamxrfjara`). |
| Data on device | Teams/matches stay on the device; **not encrypted by the app**; sign-out does not delete them | `localStorage`; protected by iOS data protection only. |
| Session | Stored in Keychain / Keystore; offline use up to 30 days; re-confirmed online | `@aparajita/capacitor-secure-storage`, AfterFirstUnlock-ThisDeviceOnly (not backed up / synced). |
| Deletion | In-app (online) or by e-mail; optional erase of device data | Edge Function `delete-user` (source not in repo — **verify**). |
| E-mail uses | Sign in, confirmation, password reset, replies; no marketing | **Removed** the previous “future product updates” promise — nothing in the app sends marketing; re-add only if the owner intends to. |
| Tracking / ads / analytics | None | Confirmed: none in the bundle (CI guard). |
| Children | Under-13 sentence retained | – |

### Open items for the owner
1. **Lawful basis / controller identity** (UK GDPR): legal name/address of the controller is not in the policy; add if required. Contact differs between `privacy.html` (gmail) and the app (`hello@rugbycoach.ai`) — pick one.
2. **Supabase region**: the in-app text says “West Europe, London”; confirm in the dashboard (a London project is `eu-west-2`).
3. **Retention** of auth records after deletion / inactive accounts is not stated.
4. App Store **App Privacy** answers: Contact Info → Email, *linked to user*, *not used for tracking*, purpose *App Functionality*; no other data types. (Match data never leaves the device.)
5. Shared-device behaviour: local data is device-wide, not per account (see `AUTH_ARCHITECTURE.md`). Say so in the policy if that is acceptable, or decide on per-account local data.

---
## Earlier comparison (baseline → this branch, before the mandatory-auth decision)


## Behaviour vs current policy (privacy.html, "Last updated 5 April 2026")

| Policy statement | Reality (baseline) | Reality (this branch) |
|---|---|---|
| "When you first open Ruck, we ask for your email address. This is stored locally … used solely to contact you about product updates." | Email + **password** were collected via Supabase Auth (server-side account at `nzjdyqugpapamxrfjara.supabase.co`), mandatory at first launch. The policy describes a different system. | Account is **required** (revised). If created, email + hashed password are held by Supabase Auth. Local copy of the email is kept for display. |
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
> **The short version.** RugbyCoach.AI needs an account to open, but works without internet once you have signed in. Your teams, squads, scores and match history are stored only on your device. We do not run advertising, we do not track you, and we do not use analytics.
>
> **Data stored on your device.** Team names, player names, squads, match events and settings are saved in the app's local storage on your device. We cannot see or recover this data. It stays on your device until you delete it, delete the app, or export a backup file yourself (Settings → Export backup). If you sign out or delete your online account, this local data is not removed.
>
> **Account.** To use the app you create an account; we collect your email address and a password (stored by our authentication provider, Supabase, only as a salted hash). We use your email to let you sign in, to send the confirmation email, and, if you ask us to, to reply to you. Supabase processes this data for us on servers in [region — owner to confirm]. You can delete your account at any time in Settings → Account → Delete account, or by emailing [contact]. Deleting the account removes the email and credentials we hold; it does not affect data stored on your device.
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

## Addendum — native features added since (for owner approval; `privacy.html` NOT changed)
The policy is silent about three on-device features. None sends data anywhere, so there is no *accuracy* breach, but a sentence each avoids surprises:
* **Yellow-card alerts** — "If you turn on yellow-card alerts, the app schedules notifications on your phone. They are created and delivered on the device; no notification data is sent to us or to a push service."
* **Screen stays on / haptics** — "During a live match the app keeps the screen awake and can vibrate lightly. Both can be turned off in Settings."
* **Sharing** — already covered ("passed to the app you choose"); add "Facebook, X" if you want them named, since the share sheet offers them.
Also unresolved from above: controller identity, one contact address, region claim (London), retention wording.
App Store Connect privacy answers: Email Address (linked, App Functionality); no tracking; no third-party advertising; no analytics SDKs.

## Addendum — account-first and cloud backup (18 Dec 2026) — DRAFT for owner approval
`privacy.html` and the in-app Privacy page were rewritten on this branch for the account-first model. **They are drafts: the live policy (GitHub Pages, `main`) is unchanged.**

### What each level processes
| Level | Personal data | Where | Notes |
|---|---|---|---|
| Signed out | Nothing is collected before registration. A match left on the phone by a pre-release build, or one whose account vanished mid-match, stays in device storage until an account saves it or the user discards it. | Device only | Nothing is uploaded. |
| Touchline | E-mail + password hash (Supabase); teams, squads, fixtures, history on the device, **per account** | Supabase (auth) + device | Not encrypted by the app. |
| Cloud backup (if enabled) | Teams, squads (shirt numbers, **optionally names**), finished matches incl. scorer/kicker/carded **player names**, 5 settings | Supabase `public.sync_records`, RLS-restricted | Opt-in with consent; names optional; delete cloud data in Settings; erased on account deletion. |

### Junior players (the sensitive part)
* Names (and, with match records, performance details) of **players who may be under 18** become personal data held by us once backup is on. The coach enters them, not the child.
* Mitigations built: **"Also back up player names" is a separate, default-OFF choice in the consent dialog, changeable in Settings; with it off only shirt numbers and club names leave the phone** (tested: no name reaches the database). Deleting a record erases its payload (tombstone keeps only the id). "Delete my cloud data" and account deletion erase everything.
* Still for the owner: (1) **Default is names OFF** (data minimisation; the consent checkbox `#scNames` starts unticked and says names will not be restored on a new phone). Trade-off: a restored squad shows shirt numbers only unless the coach opted in — decide whether that is the right default; (2) the policy text tells coaches to enter only names they are entitled to record: legal review advised; (3) no age checks exist or are proposed.
* Data subject requests: access/portability = JSON export (free) and the cloud copy equals it; erasure = in-app delete cloud data / delete account; rectification = edit in app (syncs).

### Compliance items needing the owner
1. **UK GDPR:** controller identity, lawful basis (contract for the service; consent for names), retention (until deletion; tombstones keep only ids), international transfers (Supabase region — **verify it is London/EU before the policy says so; the claim was removed from the draft**).
2. **ICO registration/fee** for processing personal data (roughly £40–£60 a year; verify) — a recurring cost to approve.
3. **App Store privacy label:** add *User Content* (linked, App Functionality) **if backup ships on**; Email Address (registered users). No tracking, no ATT.
4. **Single contact address** (`privacy.html` still shows the personal Gmail address; the in-app page showed `hello@rugbycoach.ai`; I did not change this — decision needed).
5. Publish the policy **at the same time** as enabling backup. The draft describes backup as "optional, when available".
6. Not end-to-end encrypted: disclosed; consider whether that is acceptable for junior-player data.


## Release policy update — 18 December 2026

Owner confirmed Nicholas Scott, trading as RugbyCoach.AI (sole trader), and that hello@rugbycoach.ai receives mail. The public `privacy.html` and in-app notice in `www/index.html` now have matching policy text for the intended backup-enabled 1.0.1 update. This supersedes the draft wording above. No policy or build has been published. Names remain off by default, backup remains optional, and the notice distinguishes a coach's choice to back up names from the player's own consent. It describes the actual scope (not fixture calendars or in-progress matches), providers, retention, data subject rights and local/cloud deletion separately.

Before publication: confirm both hosted Supabase project regions and any actual international transfers/safeguards; confirm provider retention and support handling; document controller/processor responsibilities and the appropriate terms and safeguards where clubs upload junior-player data; determine ICO fee status; verify production cloud erasure after the migration; reconcile App Store privacy declarations (including actual search log retention and linkage). The notice does not assert a particular unverified hosting region. Supabase's published Free-plan API/database log retention is one day (https://supabase.com/pricing); automatic daily database backups are not included on Free (https://supabase.com/docs/guides/platform/backups). This wording is not a legal compliance certification. The release approval and migration approvals are still separate.


**Hosted region check (18 Dec 2026):** Directly observed the primary authentication database in West Europe (London), `eu-west-2`, and the club directory in West EU (Ireland), `eu-west-1`. Both policy copies now state these primary regions while noting that provider processing may be international. Actual transfers/safeguards and processor terms still need review; the location of the primary databases alone does not establish that all processing stays there.
