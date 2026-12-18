# Cloud backup — staging runbook (for Nick)

Goal: prove the migration and the free cloud backup/restore on a **non-production** Supabase before anyone approves production. Nothing in this runbook touches the production project `nzjdyqugpapamxrfjara`; `scripts/staging-smoke.js` refuses to run against it.

## Options (all £0)
| Option | Needs | Status |
|---|---|---|
| **C. Local, no Docker (done 19 Dec 2026)** | Homebrew `postgresql@17` + `postgrest`, Node 22 | **Used.** Real Postgres + real PostgREST + a small sign-in/gateway stand-in. `scripts/local-staging/start.sh` / `stop.sh`. Run `node --test test/staging-live.test.js` and `scripts/staging-smoke.js` against it (below). |
| **A. Local Supabase** (`supabase start`) | Docker Desktop + Supabase CLI | Not installed on this Mac (Docker needs a privileged installer; not installed without your say-so). Closest to production. |
| **B. Throw-away hosted project** | A free Supabase project | The free plan allows two active projects and you use two — pause/delete one first. Recommended once before production to prove the hosted gateway/auth. |

### Option C quick start
```
brew install postgresql@17 postgrest          # once
scripts/local-staging/start.sh                # creates /tmp/rc-staging, applies the REAL migration, prints STAGING_URL
K=$(python3 -c "import json;print(json.load(open('/tmp/rc-staging/env.json'))['publishableKey'])")
STAGING_URL=http://127.0.0.1:54321 STAGING_ANON_KEY=$K USER_A_EMAIL=a@staging.test USER_A_PASSWORD=staging-pass-A1 \
  USER_B_EMAIL=b@staging.test USER_B_PASSWORD=staging-pass-B1 node scripts/staging-smoke.js     # 14 × PASS
node --test test/staging-live.test.js         # real app + real supabase-js, two/three installs (also runs inside `npm test` when the stack is up; skipped otherwise)
scripts/local-staging/stop.sh                 # deletes everything
```
Limits of option C: not the real Supabase Auth or hosted gateway (see `CLOUD_BACKUP_PRODUCTION_PLAN.md` §7).

## Steps
1. Create the staging environment (A or B). Do **not** reuse production data or users.
2. Apply the migration to **staging only**: A) `supabase db reset` (uses `supabase/migrations/`), or B) SQL Editor → paste `supabase/migrations/20261217000000_cloud_backup.sql` → Run.
3. Authentication → Users → add two throw-away users (confirmed), e.g. `yourname+rcA@gmail.com` and `+rcB`.
4. Run (publishable key only; never a service-role key):
   ```
   STAGING_URL=https://<staging>.supabase.co STAGING_ANON_KEY=<publishable key> \
   USER_A_EMAIL=… USER_A_PASSWORD=… USER_B_EMAIL=… USER_B_PASSWORD=… node scripts/staging-smoke.js
   ```
   Expect 14 × `PASS` (this passed on option C on 19 Dec 2026): push without an epoch refused, backup, restore on a fresh device, A/B isolation (RPC and table API), direct writes refused, `sync_state` unreadable, publishable-key-only refused, stale-revision conflict, delete-all + epoch, old-epoch device stopped. Any `FAIL` blocks release; send me the output.
5. App check against staging (a debug build or the simulator, never the App Store build): temporarily point `RC.online.CONFIG` at staging and set `syncAvailable: true` **locally, uncommitted**. Then: sign up → turn on backup (leave "player names" off) → add a team and play a match → second simulator/device signs in as the same user → Settings → backup → everything restored; sign in as B → sees nothing of A's. Turn airplane mode on, record a match, turn it off → it uploads.
6. Delete the staging project/users.

## Before production (needs your explicit approval — not done) — see `CLOUD_BACKUP_PRODUCTION_PLAN.md`
* Steps 2–5 pass on staging. * `delete-user` verified (`AUTH_AND_BACKUP_REVIEW.md` §4). * ~~Decide the per-user cap~~ — set to 5 MB in the migration (19 Dec); `p_epoch` is now required. * Apply the migration to production in the SQL Editor, then flip `syncAvailable` to `true` in a new build; the feature stays invisible in builds that have it `false`.
* Rollback: `drop function sync_push, sync_pull, sync_delete_all; drop table sync_records, sync_state;` removes it entirely; local data on phones is never affected.
