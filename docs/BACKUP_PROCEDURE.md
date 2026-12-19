# Supabase backup procedure (free, manual) — NOT yet exercised

Neither project has been touched by this work; nothing here was run (it needs the database passwords, which are not in the repo).
The Supabase **free plan has no downloadable automated backups**; paid plans do. Use this manual routine instead. Cost: £0.

## What is in each project
| Project | Contents | Sensitivity | Backup value |
|---|---|---|---|
| Authentication (`nzjdyqugpapamxrfjara`) | `auth.users` (e-mail addresses, password hashes, metadata), `delete-user` Edge Function | **Personal data** | Losing it means every coach must re-register. Teams/history are local, so no match data is lost. |
| Club search (`miojmtofhahqkdoabett`) | `team_search_index` and its source tables; public club names | Public data | Rebuildable from source lists, but slow to recreate. |

## Procedure (monthly, and before any schema change)
1. Install tools once: `brew install supabase/tap/supabase libpq` (free).
2. Dashboard → project → **Connect** → copy the *Session pooler* connection string (it embeds the DB password; **never commit it**, keep it in the macOS Keychain or a password manager).
3. Club project — schema and data:
   ```
   supabase db dump --db-url "$CLUBS_DB_URL" -f clubs-schema.sql
   supabase db dump --db-url "$CLUBS_DB_URL" --data-only -f clubs-data.sql
   ```
   (Or Table Editor → `team_search_index` → Export CSV for a quick copy.)
4. Auth project — schema and *roles/policies* are safe to keep; the `auth` schema holds personal data:
   ```
   supabase db dump --db-url "$AUTH_DB_URL" -f auth-public-schema.sql                 # public schema, policies
   supabase db dump --db-url "$AUTH_DB_URL" --schema auth --data-only -f auth-users.sql  # PERSONAL DATA — encrypt
   ```
   Also copy the Edge Function source (`supabase functions download delete-user`) into a private repo, and export the e-mail templates and redirect-URL settings by screenshot.
5. Encrypt anything containing personal data before it leaves the dump folder: `age -p -o auth-users.sql.age auth-users.sql && rm auth-users.sql` (free; `brew install age`).
6. Store two copies: an encrypted external drive and a private cloud folder. Keep the last 3.
7. **Test a restore** at least once: `docker run -e POSTGRES_PASSWORD=x -p 5433:5432 postgres:17`, then `psql` the schema and data files into it and run `select count(*) from team_search_index;`.

## Do not
- Put database passwords or service-role keys in GitHub Actions secrets for this: an automated dump would store personal data in workflow artifacts/logs. Keep it manual unless you approve a design (e.g. encrypted artifact, `age` public key only).
- Rely on the health-check workflow as a backup or as a keep-alive (`MONITORING.md`).

## Disaster notes
- If the auth project is lost: create a new project, restore `auth-users.sql` (if a backup exists), update `CONFIG` in `www/js/online.js` and ship an update; users keep local data and are asked to sign in again after the 30-day window.
- Offline-first design limits the blast radius: a Supabase outage never blocks a trusted device from recording a match.
