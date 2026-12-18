'use strict';
// Real Postgres (PGlite = Postgres compiled to WASM, in-process, free) running the REAL migration against a stub of Supabase's auth schema.
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');
const MIGRATION = path.join(__dirname, '..', 'supabase', 'migrations', '20261217000000_cloud_backup.sql');
const STUB = path.join(__dirname, 'sql', 'auth_stub.sql');
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222';

async function makeDb() {
  const db = new PGlite();
  await db.exec(fs.readFileSync(STUB, 'utf8'));
  await db.exec(fs.readFileSync(MIGRATION, 'utf8'));
  await db.exec(`insert into auth.users (id, email) values ('${A}', 'a@example.com'), ('${B}', 'b@example.com')`);
  let queue = Promise.resolve();
  /** Runs fn(q) as the given user (or 'anon' / null for no JWT) with the same role Supabase would use. Serialised: one connection. */
  function as(user, fn) {
    const run = async () => {
      const role = user === 'anon' ? 'anon' : 'authenticated';
      await db.exec(`set role ${role}`);
      await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [user && user !== 'anon' ? user : '']);
      try { return await fn((sql, params) => db.query(sql, params)); }
      finally { await db.exec('reset role'); await db.query(`select set_config('request.jwt.claim.sub', '', false)`); }
    };
    const p = queue.then(run, run); queue = p.catch(() => {}); return p;
  }
  // epoch === undefined behaves like a well-behaved client (it pulled first, so it knows the user's current epoch); explicit null is a client that never pulled.
  const push = async (user, records, epoch) => {
    if (epoch === undefined) {
      epoch = 1; if (user && user !== 'anon') { const e = await db.query('select epoch from public.sync_state where user_id = $1', [user]); if (e.rows[0]) epoch = e.rows[0].epoch; }
    }
    return as(user, async q => (await q('select public.sync_push($1::jsonb, $2) as r', [JSON.stringify(records), epoch])).rows[0].r);
  };
  const pull = (user, after = 0, limit = 500) => as(user, async q => (await q('select public.sync_pull($1, $2) as r', [after, limit])).rows[0].r);
  const wipe = user => as(user, async q => (await q('select public.sync_delete_all() as r')).rows[0].r);
  const sql = (s, p) => db.query(s, p);     // superuser, bypasses RLS: for assertions only
  return { db, as, push, pull, wipe, sql };
}
const put = (kind, id, data, base = 0) => ({ kind, id, op: 'put', base_rev: base, data });
const del = (kind, id, base) => ({ kind, id, op: 'delete', base_rev: base });
module.exports = { makeDb, put, del, A, B };
