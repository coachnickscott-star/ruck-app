#!/usr/bin/env bash
# Starts a THROW-AWAY local staging stack: Postgres 17 + PostgREST + gateway shim. Nothing here touches any hosted Supabase project.
# Requires (free, Homebrew): postgresql@17 postgrest, and Node 22+. Data lives in /tmp/rc-staging and is deleted by stop.sh.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"; D=/tmp/rc-staging; PGBIN=/opt/homebrew/opt/postgresql@17/bin; PGPORT=54329; RESTPORT=54330; PORT=54321
export LC_ALL=en_US.UTF-8
[ -d "$D" ] && "$ROOT/scripts/local-staging/stop.sh" >/dev/null 2>&1 || true
mkdir -p "$D"
SECRET="$(openssl rand -hex 32)"; PUBKEY="sb_publishable_local_$(openssl rand -hex 8)"
A=11111111-1111-4111-8111-111111111111; B=22222222-2222-4222-8222-222222222222
"$PGBIN/initdb" -D "$D/pg" -U postgres --auth=trust -E UTF8 >/dev/null
"$PGBIN/pg_ctl" -D "$D/pg" -o "-p $PGPORT -k $D -c listen_addresses=127.0.0.1" -l "$D/pg.log" -w start >/dev/null
PSQL=("$PGBIN/psql" -h 127.0.0.1 -p $PGPORT -U postgres -v ON_ERROR_STOP=1 -q)
"${PSQL[@]}" -f "$ROOT/scripts/local-staging/bootstrap.sql"
"${PSQL[@]}" -f "$ROOT/supabase/migrations/20261217000000_cloud_backup.sql"      # the REAL migration, unchanged
"${PSQL[@]}" -c "insert into auth.users (id, email) values ('$A','a@staging.test'), ('$B','b@staging.test')"
cat > "$D/postgrest.conf" <<CONF
db-uri = "postgres://authenticator:authpw@127.0.0.1:$PGPORT/postgres"
db-schemas = "public"
db-anon-role = "anon"
jwt-secret = "$SECRET"
server-host = "127.0.0.1"
server-port = $RESTPORT
CONF
nohup /opt/homebrew/bin/postgrest "$D/postgrest.conf" > "$D/postgrest.log" 2>&1 & echo $! > "$D/postgrest.pid"
cat > "$D/env.json" <<JSON
{ "port": $PORT, "postgrestPort": $RESTPORT, "jwtSecret": "$SECRET", "publishableKey": "$PUBKEY",
  "users": { "a@staging.test": { "id": "$A", "email": "a@staging.test", "password": "staging-pass-A1" }, "b@staging.test": { "id": "$B", "email": "b@staging.test", "password": "staging-pass-B1" } } }
JSON
nohup node "$ROOT/scripts/local-staging/shim.js" > "$D/shim.log" 2>&1 & echo $! > "$D/shim.pid"
for i in $(seq 1 30); do curl -s -o /dev/null "http://127.0.0.1:$PORT/rest/v1/" && break; sleep 1; done
echo "local staging ready: STAGING_URL=http://127.0.0.1:$PORT  (env: $D/env.json)"
