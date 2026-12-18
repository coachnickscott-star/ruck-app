# Authentication and cloud-backup review (18 Dec 2026, for release 1.0.1 / Issue #3)

Scope: mandatory registration/sign-in, preserving data, offline access, per-account isolation, the Supabase cloud-backup migration, and account lifecycle. **Nothing here touched production.** The backup migration was exercised only against real Postgres running in-process (PGlite); no Supabase project, key or user was contacted.

## 1. What was found
| # | Finding | Severity | Status |
|---|---|---|---|
| 1 | `764014e` had replaced the sign-in requirement with an anonymous **Quick Match** path (home, setup, full-time options, `is-quick` styling, "Not now" on the account page). Contradicts the 18 Dec decision. | P0 | **Removed.** Gate cannot be dismissed (no skip button, Escape ignored, screens behind it hidden from focus/VoiceOver). |
| 2 | With no session, `restoreActiveMatch()` would have opened a live match behind the gate. | P0 | **Fixed.** Not opened when signed out; opens for the account that signs in. |
| 3 | A live match with no `owner` (left by a pre-release build) could be restored for *any* account, but was never claimed by one. | P1 | **Fixed.** Adopted by the account that signs in; a match owned by another account is still untouched. |
| 4 | A held "pending save" match could only be acted on from the Quick Match home card. A signed-in user who tapped "Not now" had no way back to it. | P0 (data) | **Fixed.** `#pendingCard` on the signed-in home: Save / Share / Discard (confirmed). |
| 5 | Sign-out and account deletion left the user on the app home (Quick Match). | P0 | **Fixed.** Both return to the gate (sign-in / register). Data stays on the phone, hidden. |
| 6 | A first-time user with no network cannot register. | Inherent | Documented. The gate explains it in plain language; previously signed-in users are unaffected (30-day offline policy, tested). |
| 7 | The `delete-user` Edge Function (called by `deleteAccount`) has **no source in the repo**. Whether it verifies the caller's JWT, deletes only the caller, and removes related rows cannot be reviewed from here. | P0 external | **Blocker for Nick** (§4). |
| 8 | Registration depends on dashboard settings (custom SMTP, redirect URL, templates, min password length) that this branch cannot change or verify. | P0 external | **Blocker for Nick** (`SUPABASE_DASHBOARD_AUTH_SETUP.md`). |

## 2. Cloud-backup migration review (`supabase/migrations/20261217000000_cloud_backup.sql`)
Read in full. Properties confirmed **by tests against real Postgres** (`test/rls.test.js`, `test/sync.test.js`, `test/cloud-app.test.js`, `test/staging-smoke.test.js`):
* RLS on; clients get `SELECT` on their own rows only; **no** insert/update/delete grant or policy; `sync_state` unreadable. Anonymous callers and JWTs without a subject are refused by every function.
* Isolation: B cannot read, pull, guess ids or forge `user_id`/`rev`/`seq` for A's data.
* Concurrency: a stale revision is a *conflict*, never an overwrite; per-user counter issued under a row lock, so pulling devices cannot skip rows.
* Deletes are permanent tombstones: a stale device cannot resurrect or overwrite a deleted record. "Delete my cloud data" bumps the epoch; other devices stop and ask instead of silently re-uploading.
* Validation: kind/id/op whitelist, 256 KB per record, 100 records per call, 5,000 rows and 5 MB per user.
* Deleting the auth user cascades to every row and the sync state.
* App side: local-first (local save never waits on the network); queued while offline; no network at all during a live match; edits made while a sync is in flight are not lost; conflicts archived and restorable from Settings; player names **off by default**; JSON export stays free.

**Review observations (no change made — migration is unapplied, so these can be adopted before it is):**
1. **(resolved 19 Dec — `p_epoch` is now required; `test/rls.test.js` "EPOCH IS REQUIRED")** `sync_push(p_epoch := NULL)` skipped the epoch check. The app always pulls first, so this only matters to a hand-written client; hardening would be to require a non-null epoch once a user's `sync_state` exists. *Recommend, low priority.*
2. Row quota counts tombstones (they are kept forever by design). A very heavy user could eventually hit 5,000 rows. Unlikely for a coach (one row per team/match).
3. **Capacity (resolved 19 Dec):** the cap is now **5 MB per user** in the migration. (Was 50 MB, which times many users would exceed Supabase's free 500 MB database.) Real usage is a few hundred KB per coach. *Recommend lowering the cap to ~5 MB and watching `pg_database_size` in the monthly check* (`MONITORING.md`). Not a cost risk by itself (free plan stops, it does not bill) but it would stop *everyone's* writes.
4. The functions are `SECURITY DEFINER` with a pinned `search_path`, and `EXECUTE` is revoked from `public`/`anon`. Supabase's default privileges can re-grant on new functions, so the staging smoke test checks "publishable key only → refused" against the real platform.
5. PGlite uses a **stub** of Supabase's `auth` schema (`test/sql/auth_stub.sql`: `auth.uid()` reads `request.jwt.claim.sub`). Real Supabase behaviour (PostgREST role switching, JWT validation) is therefore **not** proven until the staging run.

## 3. Verification matrix
| Requirement | Evidence | Status |
|---|---|---|
| Registration required; no guest path | `test/auth.test.js` (gate cannot be dismissed, no skip control/markup), `test/access.test.js`, `e2e/auth.spec.js` | ✔ automated |
| Previously signed-in user records a match offline, saved to history | `test/access.test.js` ("PREVIOUSLY AUTHENTICATED…"), `test/auth.test.js` offline-window tests, `e2e/auth.spec.js` | ✔ automated (jsdom + WebKit); ☐ real iPhone |
| Existing data preserved | legacy-key byte-identity (`test/storage.test.js`), upgrade tests ×4, device-pool claim once, sign-out/delete keep data | ✔ automated; ☐ upgrade over the App Store build on a device |
| Unsaved / live match never destroyed | `test/access.test.js` ×4 | ✔ automated |
| Account isolation (local) | shared-device tests, per-account keys, owner checks | ✔ automated |
| Account isolation (cloud) | `test/rls.test.js`, `test/sync.test.js`, smoke script | ✔ vs real Postgres + stub auth; ☐ live Supabase staging |
| Offline storage, queue, sync, conflict recovery, restore on a new device | `test/sync.test.js`, `test/cloud-app.test.js`, **`test/staging-live.test.js`** (real app + supabase-js + real Postgres/PostgREST, 2–3 installs) | ✔ local staging (19 Dec); ☐ hosted Supabase
| Registration / confirmation / reset (app side) | `test/auth.test.js` (fake auth client) | ✔ app logic; ☐ real e-mail delivery (needs SMTP) |
| Account deletion | `test/auth.test.js`, `test/cloud-app.test.js` (cloud erased first; failure keeps the account) | ✔ app side; ☐ Edge Function unseen |
| Migration applied to **staging** | `scripts/staging-smoke.js` 14/14 + 15 live tests (incl. genuine-Auth `test/auth-real.test.js`) on the **full local Supabase stack in Docker** (18 Dec); `CLOUD_BACKUP_STAGING_RUNBOOK.md` | ✔ local (real GoTrue/gateway/PostgREST); ☐ hosted throw-away project (optional) |
| Migration applied to **production** | `CLOUD_BACKUP_PRODUCTION_PLAN.md` (prepared, awaiting approval) | ☐ **not authorised; not done** |

## 4. `delete-user` — what it must do (for whoever can see the function)
The app POSTs `Authorization: Bearer <user JWT>` + `apikey` to `/functions/v1/delete-user` with an empty body. A correct function must: (a) verify the JWT and take the user id **from the token, never from the body**; (b) delete only that user (`auth.admin.deleteUser`) using the service-role key kept as a function secret, never in the app; (c) return 2xx only on success; (d) allow CORS only if needed. Deleting the auth user cascades to `sync_records`/`sync_state`. Please confirm (a)–(c) in the dashboard and test with a throw-away account (checklist step 8 in `SUPABASE_DASHBOARD_AUTH_SETUP.md`).

## 5. Account deletion and local data (decision 19 Dec 2026)
Question: should confirmed deletion also erase the account's local data? **Yes, by default.** Keeping it put the data in the *device pool*, which any later account on that phone can claim — a privacy leak for squads that may include children's names, and not what "delete my account" means to a user. Implemented: the delete dialog (a) offers **Export a backup file first** (the same JSON as Settings → Your data, no credentials), (b) has the erase option **ticked by default**, (c) cloud data is erased first (unchanged), (d) other accounts' data and unrelated storage are never touched (test `delete account + "erase this phone"`). Unticking keeps the data in the pool for coaches who deliberately want to adopt it. The public club-name cache is not personal data and stays. Tests: `test/auth.test.js`, `test/cloud-app.test.js`.
