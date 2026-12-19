# Cloud backup — production migration and rollback plan

**Execution record — 18 Dec 2026: APPLIED AND VERIFIED.** Owner approved the production migration and proposed App Privacy declarations in chat. The authentication project alone was changed through its SQL Editor. Fresh preflight: 6/6 true plus index-name clash check. The tested migration was run unchanged inside an explicit transaction (`BEGIN` / `COMMIT`); Supabase returned success. Postflight: 12/12 true plus the second cascading foreign key and index checks (14/14 total). Existing Auth account count unchanged; public table count increased by exactly two; both new tables empty. Exact account counts retained in private deployment results rather than this repository. No existing table, function or account was modified by the migration. A syntax error in the first read-only combined postflight query (reserved alias) was corrected and the query fully passed. No hosted rollback was exercised. Latest provider backup timestamp was not independently recorded; the free plan does not supply an on-demand snapshot. SQL Editor execution does not establish CLI migration-history registration: reconcile the hosted migration ledger before any future CLI database push, rather than blindly re-running this migration.

**Stop here:** `syncAvailable` remains false in app source, no migration on the club-directory project, no merge, no privacy-policy publication, no App Store Connect changes or submission. Next: §4.5 isolated throw-away account/debug-build test and TestFlight acceptance, with separate approval for enabling the backup build. ICO registration remains the owner's task. Historical procedure and staging evidence follow.

## 1. What is being approved
| | |
|---|---|
| **Change** | Add 2 tables (`public.sync_records`, `public.sync_state`) and 3 functions (`sync_push`, `sync_pull`, `sync_delete_all`) with row-level security, to the **authentication project** (`nzjdyqugpapamxrfjara`) only. File: `supabase/migrations/20261217000000_cloud_backup.sql`. |
| **Touches existing data?** | **No.** It only adds new objects (all `create … if not exists` / `create or replace`); no existing table, user, policy or function is altered. Safe to run twice. |
| **Cost** | £0. Free-plan limits: 500 MB database; the migration caps each user at **5 MB** (a coach's real backup is a few hundred KB). |
| **User-visible effect** | None until a *new app build* with `syncAvailable: true` is released. Builds already in use keep backup hidden. |
| **Separate decisions this plan does NOT include** | Merging to `main`; the App Store submission; the privacy-policy text and App Privacy label (User Content) for the build that turns backup on. |

## 2. Evidence (all on a local, throw-away stack; no hosted project was contacted)
**Stack (18 Dec 2026, final): the complete local Supabase stack in Docker (`supabase start`, CLI 3.7.0)** — real GoTrue v2.199.0 (Auth), the real Kong gateway, real PostgREST, real Postgres with Supabase's own roles/grants/`auth.uid()`, and the real Mailpit inbox for the real e-mails. The migration is applied by the CLI itself (and again by `supabase db reset`, i.e. from scratch). Auth is configured like production: e-mail confirmation **required**, OTP length **6**, and the two e-mail templates from `SUPABASE_DASHBOARD_AUTH_SETUP.md` §4 (kept as `supabase/templates/*.html`). An earlier run on a lighter native stack with a sign-in stand-in is superseded by this one (same 11 tests passed on both). Still **not** Supabase's *hosted* infrastructure (see §7).
* `scripts/staging-smoke.js`: **14 / 14 PASS**; three deliberate breakages (RLS off, direct-write policy, anonymous execute) — two flipped a check to FAIL as expected, the third is independently refused by the function itself (defence in depth).
* `test/staging-live.test.js` (11 tests, the real app + real `supabase-js` as **two or three independent installs**): backup and restore of club, default team, team sheets and match history; account isolation (same ids, different accounts); offline queue → reconnect → other install receives; concurrent-edit conflict (cloud wins, other version restorable); "Delete my cloud data" (other install stops, no silent re-upload, other account untouched); player names OFF (no names in the database); restart; direct writes and missing epoch refused; **procedure rehearsal** (pre-flight → apply → post-flight → re-apply keeps data → kill switch → full rollback → re-apply).
* **Bug found and fixed by this validation:** with the backup switched off on the server the app showed a raw database message ("permission denied for function sync_pull"); it now says "Cloud backup is not available right now" (`online.js`, unit-tested).
* **Genuine Auth** — `test/auth-real.test.js` (4 tests, the real app + real `supabase-js` + real GoTrue + real e-mails read from Mailpit): registration → real e-mail with the six-digit code (subject and template as designed) → wrong code explained in plain words → resend replaces the old code (the old one then fails) → right code signs in; an unconfirmed account is sent to the code screen, never shown raw service text, and works after confirming; password reset by code (old password refused, new works elsewhere, used code cannot be replayed); **no account enumeration** (reset for an unknown address looks identical and sends no e-mail; registering an existing address signs nobody in, reveals nothing, and does not change the password).
* **Same 11 live backup/restore tests on genuine Auth** (password sign-in through real GoTrue, real gateway, real PostgREST): all pass; the whole live set (15 tests) was run three times in a row without a failure.
* Full regression: **325 / 325** unit + integration (0 skipped, so every live test ran), **195 / 195** browser (WebKit, three iPhone sizes, axe + 44pt).

## 3. Approval checklist (deployment record and remaining items)
- [x] Owner approved §1 and rollback plan; migration applied and postflight passed.
- [x] **`delete-user` Edge Function verified** by the owner on production, 18 Dec 2026. Still to re-check after the migration: the deleted account's backup rows are gone (acceptance item 25).
- [x] Privacy wording, controller and contact confirmed; proposed App Privacy declarations approved by owner. Publication and submission remain separate.
- [x] Player names default **OFF**.
- [ ] Optional (now lower value): the same 14 smoke checks on a **hosted** throw-away project (`CLOUD_BACKUP_STAGING_RUNBOOK.md`, option B). The full local Supabase stack already ran genuine Auth, gateway and PostgREST; what a hosted run would add is only the hosted platform and your SMTP. If you skip it, §4's post-flight and the manual test in §4.5 are the production safety net.
- [x] Production dashboard settings checked against local Auth settings; owner confirmed real-email registration and recovery.
- [ ] A calm moment: not during a match day; you can watch the next 15 minutes.

## 4. Steps (about 15 minutes, Supabase dashboard → *SQL Editor* of project `nzjdyqugpapamxrfjara`)
1. **Snapshot** the current state for the record: Dashboard → Database → Backups (note the latest backup time; the free plan has no on-demand backup, which is acceptable because this change only adds objects). Screenshot *Database → Tables* (public schema). **Record the preservation baseline** (read-only; paste the result into the approval block): `select (select count(*) from auth.users) as users, (select count(*) from information_schema.tables where table_schema = 'public') as public_tables;`
2. **Pre-flight** — paste and run `supabase/checks/cloud_backup_preflight.sql`. Expect **6 rows, all `true`**. If any is false, **stop** and send me the output.
3. **Apply** — paste and run `supabase/migrations/20261217000000_cloud_backup.sql` as one script. Expect "Success. No rows returned" (a NOTICE about a policy that "does not exist, skipping" is normal on first run).
4. **Post-flight** — paste and run `supabase/checks/cloud_backup_postflight.sql`. Expect **12 rows, all `true`**. **Re-run the baseline query from step 1: `users` must be identical and `public_tables` must be exactly 2 higher.** If any is false or different, run the **full rollback** (§5-C) and send me the output.
5. **Manual test with your own account (no new build needed to test the server):** use a debug build pointed at production with `syncAvailable` set to `true` **locally and uncommitted**, sign in as a throw-away account, turn backup on, add a team, confirm *Settings → Cloud backup* says "Backed up", then **Delete my cloud data**. (Production smoke script is deliberately blocked from running against production.)
6. **Release the app** (separate approval): a new build with `CONFIG.syncAvailable = true`, TestFlight first, then the App Store submission with the updated privacy label.

## 5. Rollback — pick the lightest that solves the problem
| Level | When | How | What users see | Data |
|---|---|---|---|---|
| **A. Do nothing / flag** | Problem is in the app build | Ship a build with `syncAvailable: false` (or don't release) | Backup hidden | Nothing lost anywhere |
| **B. Kill switch** (reversible, instant) | Misbehaviour, abuse, capacity worry | Run `supabase/rollback/cloud_backup_disable.sql` (undo: `cloud_backup_enable.sql`) | Settings says "Cloud backup is not available right now"; local data untouched; changes queue and upload after re-enable | Cloud data preserved |
| **C. Full removal** | Post-flight failed, or you want it gone | Run `supabase/rollback/20261217000000_cloud_backup_rollback.sql` (one transaction) | Same message as B | **Deletes all cloud backups** (phones keep local data). If re-applied later, each app notices the reset and asks the user to turn backup on again (tested) |
Rollback never touches `auth.users`, existing tables, or anything on the phones. Tested on the local stack with real apps connected.

## 6. Monitoring after launch (free)
Monthly (`MONITORING.md`): Database size (Dashboard → Reports; alert at 250 MB), count `select count(*) from public.sync_state;`, error rate in *Logs → API* for `rpc/sync_*`. Capacity maths: 5 MB cap × users — the cap is the safety, typical usage is ~0.3 MB/coach.

## 7. Known limits and risks (honest)
* The local Docker stack now proves the SQL, grants, RLS, JWT/role handling, **real GoTrue sign-up / code / reset behaviour**, the real gateway and PostgREST (including its schema reload after the rollback/re-apply rehearsal), the app's sync logic and the rollback mechanics. It does **not** prove: Supabase's *hosted* platform specifics (the production project's own dashboard settings — SMTP, templates, OTP length, redirect URLs, rate limits — which are configuration you set, not code), delivery of **real e-mail** through your production SMTP, the **`delete-user` Edge Function** (its source is not in the repository, so nothing local can exercise it), the club directory table, or real-iPhone behaviour.
* Local Auth settings were copied from what the docs say production has; **the production dashboard must be checked against them** (e-mail confirmation on, OTP length 6, the two templates containing `{{ .Token }}`, redirect `ai.rugbycoach.app://auth-callback` allowed).
* PostgREST exposes the three functions to signed-in users only; a signed-in user could call them directly with a valid token — by design limited to their own rows, 5 MB, 100 records/call, 256 KB/record. There is no per-user rate limit beyond Supabase's platform limits.
* Account deletion: the `delete-user` function was **verified on production by the owner on 18 Dec 2026** (the deleted account is gone from Authentication → Users). That the cascade also removes cloud-backup rows is proven locally and is re-checked in production at §4.5 (checklist item 25) once the tables exist.

## 8. Approval
Owner: Nicholas Scott (approval in chat), 18 Dec 2026. Production deployment approved and executed; separate build/release approval outstanding.
