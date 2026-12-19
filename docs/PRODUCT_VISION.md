# Product vision — Free (Touchline) and Pro Coach

Status: **agreed direction, not implemented.** Pricing and final premium scope are subject to owner approval.
Nothing in this document is built; the app currently ships only the free tier below.

## Account first (decision 18 Dec 2026, Issue #3 — supersedes Quick Match)
Every user registers or signs in before normal use; there is no anonymous or guest path. Previously signed-in coaches can record matches offline (30-day window). Everything that exists today stays free, including cloud backup/restore and JSON export. Legacy and held matches are never destroyed: they are claimed by, or offered to, the account that signs in. Pro (set-piece tracking) is a later, separate release.

## Touchline — Free (registered account)
- Free **account** (e-mail + password, Supabase) is required to use the app (the sign-in gate cannot be skipped).
- Offline match tracking for previously authenticated users (30-day offline window; see `AUTH_ARCHITECTURE.md`).
- Match timer and scoring.
- Yellow-card management (countdowns that follow playing time, optional local alerts).
- Teams and squads.
- Fixtures (.ics / link import).
- Match history.
- Event editing and undo.
- Score sharing.
- JSON backups (always free; never a paid feature).
- **Cloud backup and restore** of teams, squads, finished matches and a few settings to the account (Phase 1: built and tested locally, **not yet applied/enabled**; player names optional; see `CLOUD_BACKUP_DESIGN.md`).
- No advertising.

## Pro Coach — Premium
**Performance analysis rather than basic match recording.** The match screen becomes an **Open Play dashboard** with
**context-sensitive event controls**: the controls shown depend on the phase of play, so the coach is always one or two
taps from the next event and never navigates menus mid-match. The match clock is visible throughout.

### First workflow: scrums
```
Open Play → Scrum Awarded → [Windsor | Visitor] → Scrum Won / Lost → Reason → (auto) Open Play
```
Rules that the design must satisfy:
1. **Real team names.** The awarded-to choice shows the actual match team names (e.g. "Windsor" / "Visitor"), never "Home/Away" or "For/Against".
2. **Clock always visible** on every step.
3. **Automatic return to Open Play** after the reason is chosen. **No success screen** and **no "Record another scrum" button**.
4. **Scrum resets do not inflate opportunities.** A reset (collapsed, wheeled, re-set) is recorded as a child of the same scrum
   (`resetCount` on one `scrumId`), so "scrums awarded" counts opportunities, not attempts. Win % = won ÷ opportunities.
5. Every step is reachable one-handed and each wrong tap is recoverable by the existing Undo (undo removes the last *step*, then the whole scrum).
6. Works fully offline, stored with the match, and survives kill-and-relaunch recovery exactly like today's events.

### Event model (design constraints, to be specified before building)
The current model is a flat list of score/card events (`try`, `conversion`, `pengoal`, `dropgoal`, `penaltytry`, `yc`, `sys`).
Premium needs *structured, multi-step possessions*, so the next model should:
- Keep the existing score events and their invariants untouched (free tier must not regress). Score is derived from events only.
- Add an `analysis` event family, each with `{id, matchId, ts (playing ms), half, team, kind, outcome, reason, parentId?, meta}`.
- Represent a multi-step workflow as **one** event that is completed in steps (draft → complete), so recovery and undo treat it atomically.
- Be versioned (`exportVersion`) and **additive**: old backups import into new versions and old versions ignore unknown kinds.
- Be able to express, in later phases: **lineouts** (throw, jumper, won/lost/stolen, reason), **restarts** (kick-off/22 restarts, won/lost),
  **penalties** (conceded/awarded, reason, outcome), **turnovers** (won/lost, how), **attacking efficiency** (22m entries → points),
  **half-time insights** (generated locally from the events), **season statistics** (aggregated across history, locally).
- Compute every insight **on the device from recorded events**. No paid AI API calls; no data leaves the device for analysis.

### Constraints that carry over
- £0 additional recurring cost; no paid AI APIs; JSON backup stays free; an account is required to use the app; existing user data preserved;
  iOS first with Android compatibility; no advertising.
- Payments are **out of scope until approved** (App Store in-app purchase is required for iOS digital features; see `MONETISATION_PLAN.md`).

### Before premium development starts (readiness)
| Needed | State |
|---|---|
| Free version validated on a physical iPhone (`MANUAL_TEST_CHECKLIST.md`) | **Outstanding** |
| 1.0.1 released and stable | Not started |
| Event-model spec (above) reviewed and approved | To write, then approve |
| Entitlement design: how Pro is unlocked offline for an authenticated user | Decision needed (depends on payments approach) |
| Pricing & scope | Owner decision |

## Sprint 2 status (19 Dec 2026) — free team preparation
Done: club field with local + online autocomplete and manual entry, multiple teams per club, default team, saved team sheets (load / duplicate / edit / save, starting XV + substitutes + kickers), latest sheet offered automatically, previous opponents, import with a review screen, historical match sheets independent of later changes, all inside account scope and the cloud-backup design (`TEAM_MANAGEMENT.md`). Still open from Issue #3: validating the import against real club sheets, club-directory data, Pro set pieces.
