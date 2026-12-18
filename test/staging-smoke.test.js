// Verifies the staging smoke script's own logic: it is run against a fake HTTP layer backed by REAL Postgres (PGlite) + the REAL migration.
// This proves the script passes on a correct backend and FAILS on a broken one. It does not (and cannot) prove anything about a live Supabase project.
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeDb, A, B } = require('./sqlhelper');
const { run } = require('../scripts/staging-smoke.js');

const URL = 'https://staging-example.supabase.co', KEY = 'anon-key';
function fakeSupabase(db, { leakRead = false, allowWrite = false } = {}) {
  const users = { 'a@example.com': { id: A, password: 'pw-a' }, 'b@example.com': { id: B, password: 'pw-b' } };
  const json = (status, body) => ({ ok: status < 300, status, json: async () => body });
  const who = h => { const t = (h.Authorization || '').replace('Bearer ', ''); return t === KEY ? 'anon' : t.startsWith('tok:') ? t.slice(4) : null; };
  return async (u, o = {}) => {
    const p = u.replace(URL, ''), h = o.headers || {}, body = o.body ? JSON.parse(o.body) : null;
    if (p.startsWith('/auth/v1/token')) { const x = users[body.email]; return x && x.password === body.password ? json(200, { access_token: 'tok:' + x.id }) : json(400, { msg: 'Invalid login credentials' }); }
    const uid = who(h);
    try {
      if (p.startsWith('/rest/v1/rpc/')) {
        const fn = p.split('/').pop();
        if (fn === 'sync_push') return json(200, await db.push(uid, body.p_records, body.p_epoch));
        if (fn === 'sync_pull') return json(200, await db.pull(uid, body.p_after, body.p_limit));
        if (fn === 'sync_delete_all') return json(200, await db.wipe(uid));
      }
      if (p.startsWith('/rest/v1/sync_records') && !o.method) return json(200, leakRead ? (await db.sql('select * from public.sync_records')).rows : (await db.as(uid, q => q('select * from public.sync_records'))).rows);
      if (p.startsWith('/rest/v1/sync_state') && !o.method) return json(200, (await db.as(uid, q => q('select * from public.sync_state'))).rows);
      if (p.startsWith('/rest/v1/sync_records') && o.method === 'POST') {
        if (allowWrite) return json(201, null);
        await db.as(uid, q => q(`insert into public.sync_records (user_id, kind, id, data, seq) values ($1, 'team', 'forged', '{}'::jsonb, 999)`, [uid])); return json(201, null);
      }
    } catch (e) { return json(/permission denied|not authenticated/i.test(e.message) ? 401 : 400, { message: e.message }); }
    return json(404, {});
  };
}
const cfg = { url: URL, anonKey: KEY, a: { email: 'a@example.com', password: 'pw-a' }, b: { email: 'b@example.com', password: 'pw-b' } };

test('smoke script passes against the real migration', async () => {
  const db = await makeDb(); const rs = await run(cfg, fakeSupabase(db));
  const failed = rs.filter(r => !r.ok); assert.deepEqual(failed, [], JSON.stringify(failed)); assert.ok(rs.length >= 14);
  assert.equal((await db.sql('select count(*)::int n from public.sync_records')).rows[0].n, 0, 'it cleans up after itself');
});
test('smoke script FAILS when isolation is broken (rows leak across users) or direct writes are allowed', async () => {
  const leak = await run(cfg, fakeSupabase(await makeDb(), { leakRead: true })); assert.ok(leak.some(r => !r.ok && /ISOLATION/.test(r.name)));
  const open = await run(cfg, fakeSupabase(await makeDb(), { allowWrite: true })); assert.ok(open.some(r => !r.ok && /direct table writes/.test(r.name)));
});
test('smoke script refuses the production project and missing configuration', async () => {
  await assert.rejects(run({ url: 'https://nzjdyqugpapamxrfjara.supabase.co', anonKey: 'x', a: {}, b: {} }, async () => { throw new Error('must not call'); }), /PRODUCTION/);
  await assert.rejects(run({ url: '', a: {}, b: {} }), /STAGING_URL/);
});
