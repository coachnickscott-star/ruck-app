# Clubs, teams and team sheets (Sprint 2, free for everyone)

Goal: a returning coach opens the app and is **one tap** from kick-off: the default team and its latest team sheet are already chosen, the opponent is a tap away, and all of it works offline.

## What the coach sees
| Where | What |
|---|---|
| **Home** | "Start match with *<default team>*" card (default team, else the first team) showing the sheet that will be used. One tap opens the setup already filled in. |
| **Team editor** | Team name · **Club** (autocomplete) · League · **Default team** switch · **Saved team sheets** (tap to load, *Copy*, *Delete*) · sheet name + *Save as new sheet* + *Import from file…* · the grid, labelled **Starting XV (1–15)** and **Substitutes (16–23)** · kickers. *Save* updates the sheet being edited. |
| **Team list** | Grouped by club, "Default" badge, sheet count. Team menu → *Make default team*. |
| **Match setup** | Home team = default team; **Team sheet** picker (latest first) per side, so a different sheet can be used for one match; **Previous opponents** chips (from match history); club/team name autocomplete; manual typing always works. |
| **Import** | *Import from file…* (PDF / Word / text) → **review screen**: every player listed with an include tick, editable number and name, warnings (duplicate number, number outside 1–23, replaces an existing player, a second team in the file, surname-first names). Nothing is added until *Add selected players*. |

## Data model (additive — older data and older code keep working)
`team = { id, name, league, squad, kickers }` as before, plus optional `club`, `isDefault` (at most one), `sheets:[{id,name,squad,kickers,updatedAt,usedAt}]` (max 20 per team). `team.squad/kickers` always equal the *current* sheet, so exports, old builds and the cloud engine still understand the team. A team from the published app with only a single squad shows one virtual sheet ("Saved squad"); it becomes a real sheet the first time it is used or saved. **No bulk migration rewrites old data.** Logic is in `www/js/teams.js` (pure, unit-tested).
* **Latest sheet** = most recently *used or saved* (ties: the later one).
* **Historical match sheets are independent:** `engine.create` copies the players into the match; the history record keeps `mySquad/oppSquad/myKickers/oppKickers` and a small `mySheet {id,name}` note. Editing, duplicating or deleting sheets or teams never alters a finished match (tests).
* **Previous opponents** are derived from the account's match history (no new storage, works offline, synced with matches).
* **Club suggestions** come first from the phone — own clubs/teams, previous opponents, and the cache of earlier online results (`rk3_clubcache`, public club names only, device-wide) — then from the online club search when connected. Typing a club that is not found is always allowed.

## Storage, sync, privacy
* Everything is under the existing **account scope** (`rk3u_<id>_teams` / `_hist`); another account on the phone sees none of it (test).
* **Cloud backup:** teams (with club, default flag and sheets) are ordinary `team` records, so they back up and restore with no schema change (test against real SQL). With *player names OFF*, names are stripped from sheets too. Cloud backup remains **off in production** until the owner approves the migration.
* **Free:** none of this is gated.

## Audit: the existing club database (read-only look, 19 Dec 2026)
* Search: `online.searchClubs` queries `team_search_index` (`display_name`, `normalized_name`) on the second Supabase project using its public key; ≤8 results; timeouts and errors return `[]`.
* **Finding:** a read-only request with that public key returned **an empty list (0 rows) and the project's REST schema exposes no tables** to it. So in production the online club search currently suggests **nothing**: either the index is empty or the public key cannot read it (an RLS/grant problem). Nothing was modified. **Nick: please check `team_search_index` in that project (row count; that the anon/publishable role has `select` through RLS).** Until then, suggestions come from the coach's own teams, previous opponents and the cache, and manual entry works.
* The index holds only names (no club ids, regions or team/age-group structure), so *"several teams within a club"* is modelled on the coach's side (`club` field) rather than from the directory.

## Import audit (`www/js/squad.js`)
Deterministic, local, no AI, nothing uploaded. Verified formats: `1. Name`, `1 Name`, `1) Name`, tab separated, `(C)` captain marks, bench after a *Replacements/Subs/Bench* header or `Subs: a, b, c` on one line. **Fixed this sprint:** "Surname, Forename" sheets returned nothing; a sheet listing both teams silently mixed in the away side's players (now only the first team is read, with a warning); inline "Subs:" lists. **Not verified:** real club PDFs/Word files (column layouts and scanned PDFs will not parse). That is why the review screen is mandatory and the import is optional — please try your own sheets (`MANUAL_TEST_CHECKLIST.md` §K).

## Tests
`test/teams.test.js` (14: logic, parser, storage/sync compatibility), `test/teams-app.test.js` (14: repeated preparation, defaults, latest sheet, opponents, offline, isolation, legacy data, import review, XSS), `test/cloud-app.test.js` (+1 round trip), `test/rls.test.js` (+2: epoch required, 5 MB), `e2e/teams.spec.js` (4 × 3 viewports, incl. axe and 44 pt targets).
