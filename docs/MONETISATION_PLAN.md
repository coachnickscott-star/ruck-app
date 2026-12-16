# Monetisation plan — £9.99 one-off premium unlock (PROPOSAL; nothing implemented)

## Principles
* **Everything that works today stays free**: match timing, scoring, cards, timeline, teams/squads, unlimited local history, sharing, basic export/backup.
* Premium = *new* capability layered on top. No existing user loses anything → no grandfathering logic is needed, which is the safest possible compatibility story.
* One non-consumable IAP, **no subscription**; a free account is required to *save* data (Quick Match needs none; product decision 17 Dec 2026) but features work offline after sign-in.
* £0 recurring cost: StoreKit needs no server. (Apple's commission is a cost of sale, not a recurring expense; confirm Small Business Program eligibility — 15 % rate — in App Store Connect.)

## What exists today vs what must be built

| Proposed premium feature | Exists now? | Work needed | Depends on |
|---|---|---|---|
| Data export (JSON backup/restore) | **Yes — implemented on this branch** (free). | Premium tier could add CSV / PDF export. | `storage.exportAll()` |
| Match history | Yes, unlimited (cap removed). | Search/filter, tags (season, competition). | History records now have ids & ISO dates |
| Basic stats (tries, pens, drops, conversions, per-team) | Yes — HT/FT "View Stats" page. | — | `evs` |
| Player stats (tries, kicks, cards per player) | **Data exists** (events carry `scorer`, `kicker`, names, cards) but no aggregation/UI. | Aggregation module + screen; stable player identity (currently name/number per match, not a player id). | New `stats.js` (pure, testable); decide player identity rules |
| Season statistics | No. | Season concept (date range / tags), W/D/L, points for/against, top scorers, trends. | Player stats; fixtures/dates; history ids |
| Advanced match reports | No. | Per-half summary, score progression chart, card log, kicking %, possession-free stats, shareable report page. | `stats.js`; chart rendering (SVG, no library) |
| Branded scorecards (club colours/logo) | No (plain text share). | Image rendering (canvas → PNG), logo import from Photos (needs file/photo access → privacy text), templates, share-as-image. | Native share-with-file (already used for backup); local image storage (IndexedDB) |
| Cloud backup / sync (future) | No. | Needs accounts + server storage → **recurring cost & GDPR scope**. Defer; use iCloud via native file export as a £0 interim (user-initiated). | Out of scope for v1 |

## StoreKit options

| Option | Pros | Cons |
|---|---|---|
| **A. Small local Capacitor plugin on StoreKit 2** (Swift, ~150 lines: `products`, `purchase`, `restore`, `currentEntitlements`) | No third-party dependency or data flow, full control, offline entitlement via on-device verified transactions. | Written/tested only on a Mac with Xcode; owner-maintained. |
| **B. Community plugin** (e.g. a maintained Capacitor StoreKit-2 plugin — verify currency & Capacitor 8 support at sprint time) | Faster. | Dependency risk/abandonment; audit its code and privacy manifest. |
| **C. RevenueCat SDK** | Receipt handling, analytics, A/B pricing. | Third-party service receives purchase + app-user IDs (privacy-policy change); free tier limits; more than needed for one SKU. |

**Recommendation: A** (or B if a well-maintained plugin passes a code review), not C.

## Behaviour requirements
* **Product**: non-consumable `ai.rugbycoach.app.premium` at Tier "£9.99" (UK).
* **Purchase restoration**: visible "Restore purchases" in Settings (App Store requirement) → `AppStore.sync()` / re-read `Transaction.currentEntitlements`.
* **Offline entitlement**: StoreKit 2 verifies signed transactions on-device. Cache `{entitled:true, verifiedAt}` in `localStorage` for instant start; re-verify on launch when possible; **never downgrade a previously verified entitlement because the network is down**. Refunds/revocations are picked up by `Transaction.updates` when online.
* **Family Sharing**: decide on/off (default off for simplicity).
* **Independent of the app account**: entitlement belongs to the Apple ID (StoreKit), so it survives sign-out / account deletion and needs no server.
* **UI**: premium features visible but locked with a single calm upsell sheet; **no interruptions during a live match** (no prompts when the clock is running).
* **Testing**: StoreKit configuration file for Xcode; TestFlight sandbox purchase; refund/restore; airplane-mode launch after purchase.
* **Compliance**: price/terms in the paywall, privacy text updated if any new data flows, App Store review notes with a sandbox path.

## Proposed implementation plan (≈ 3 focused sessions)
1. **Foundations (½ session)** — `entitlements.js` (pure; `isPremium()`, `feature gates`, cached state, tests with a fake StoreKit bridge). No UI.
2. **StoreKit bridge (1 session, needs Mac + Xcode)** — Option A plugin, StoreKit config file, restore flow, manual test script.
3. **First premium feature (1 session)** — recommended: *Player & season stats* (pure `stats.js` + screens), because the data already exists and it is the clearest value to a coach. Then branded scorecards, then PDF/CSV export.
4. **Paywall + release (½ session)** — upsell sheet, restore button, App Store metadata, privacy update, TestFlight.

## Risks / open questions for the product sprint
* Player identity across matches (typed names) needs a rule: match by squad slot of a saved team? by normalised name?
* Free-vs-premium line for *export*: this branch ships JSON backup free (safety/data-ownership); premium could be formatted reports only.
* Pricing research: £9.99 one-off vs £4.99; consider an intro price.
* With 32 downloads in six months, distribution (not pricing) is the bottleneck — see backlog.
