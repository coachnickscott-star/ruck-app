#!/usr/bin/env bash
# Stops the local staging stack and deletes its data.
D=/tmp/rc-staging; PGBIN=/opt/homebrew/opt/postgresql@17/bin
for p in shim postgrest; do [ -f "$D/$p.pid" ] && kill "$(cat "$D/$p.pid")" 2>/dev/null || true; done
[ -d "$D/pg" ] && "$PGBIN/pg_ctl" -D "$D/pg" -m immediate stop >/dev/null 2>&1 || true
rm -rf "$D"; echo "local staging stopped and removed"
