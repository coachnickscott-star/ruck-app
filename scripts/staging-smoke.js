#!/usr/bin/env node
'use strict';
/* Cloud-backup smoke test for a NON-PRODUCTION Supabase project (a throw-away project or `supabase start`).
 *
 *   STAGING_URL=https://<staging-ref>.supabase.co STAGING_ANON_KEY=<publishable key> \
 *   USER_A_EMAIL=… USER_A_PASSWORD=… USER_B_EMAIL=… USER_B_PASSWORD=…  node scripts/staging-smoke.js
 *
 * Prerequisites (see docs/CLOUD_BACKUP_STAGING_RUNBOOK.md): the migration is applied to the STAGING project only, and two throw-away
 * users exist there (email confirmed). The script only touches rows of those two users and deletes them again at the end.
 * It REFUSES to run against the production project, and uses only the public (publishable) key: no service-role key is ever needed.
 * Exit code 0 = every check passed.
 */
const PRODUCTION_REFS = ['nzjdyqugpapamxrfjara'];

async function run(cfg, fetchImpl) {
  const f = fetchImpl || fetch, results = [];
  const url = String(cfg.url || '').replace(/\/+$/, '');
  if (!/^https?:\/\//.test(url)) throw new Error('STAGING_URL is required');
  if (PRODUCTION_REFS.some(r => url.includes(r))) throw new Error('Refusing to run against the PRODUCTION project.');
  const check = (name, ok, detail) => { results.push({ name, ok: !!ok, detail: ok ? undefined : detail }); };
  const H = (key, token) => ({ apikey: key, Authorization: 'Bearer ' + (token || key), 'Content-Type': 'application/json' });
  async function login(email, password) {
    const r = await f(url + '/auth/v1/token?grant_type=password', { method: 'POST', headers: H(cfg.anonKey), body: JSON.stringify({ email, password }) });
    const j = await r.json().catch(() => ({})); if (!r.ok || !j.access_token) throw new Error('Could not sign in ' + email + ' (' + r.status + '): ' + (j.msg || j.error_description || j.message || ''));
    return j.access_token;
  }
  const rpc = async (token, fn, body) => { const r = await f(url + '/rest/v1/rpc/' + fn, { method: 'POST', headers: H(cfg.anonKey, token), body: JSON.stringify(body || {}) }); return { status: r.status, ok: r.ok, body: await r.json().catch(() => null) }; };
  const select = async (token, table) => { const r = await f(url + '/rest/v1/' + table + '?select=*', { headers: H(cfg.anonKey, token) }); return { status: r.status, ok: r.ok, body: await r.json().catch(() => null) }; };
  const stamp = Date.now().toString(36);
  const team = { id: 'smoke_t_' + stamp, name: 'Smoke Reds', squad: [{ num: 1 }] }, match = { id: 'smoke_m_' + stamp, myTeam: 'Smoke Reds', opp: 'Blues', scFor: 7, scAg: 3 };
  const tokenA = await login(cfg.a.email, cfg.a.password), tokenB = await login(cfg.b.email, cfg.b.password);
  try {
    await rpc(tokenA, 'sync_delete_all'); await rpc(tokenB, 'sync_delete_all');   // start clean: only these two throw-away users
    const noEpoch = await rpc(tokenA, 'sync_push', { p_records: [{ kind: 'team', id: 'noepoch', op: 'put', base_rev: 0, data: { id: 'noepoch' } }], p_epoch: null });
    check('a push without an epoch is refused (a client must pull first)', !noEpoch.ok, noEpoch);
    const e0 = await rpc(tokenA, 'sync_pull', { p_after: 0, p_limit: 1 }), eB = await rpc(tokenB, 'sync_pull', { p_after: 0, p_limit: 1 });
    const pushA = await rpc(tokenA, 'sync_push', { p_records: [{ kind: 'team', id: team.id, op: 'put', base_rev: 0, data: team }, { kind: 'match', id: match.id, op: 'put', base_rev: 0, data: match }], p_epoch: e0.body && e0.body.epoch });
    check('A can back up a team and a match', pushA.ok && pushA.body && pushA.body.applied && pushA.body.applied.length === 2, pushA);
    const pullA = await rpc(tokenA, 'sync_pull', { p_after: 0, p_limit: 500 });
    check('a fresh device signed into A restores both records', pullA.ok && pullA.body.rows.length === 2 && pullA.body.rows.some(r => r.id === match.id && r.data.scFor === 7), pullA);
    const pullB = await rpc(tokenB, 'sync_pull', { p_after: 0, p_limit: 500 });
    check('ISOLATION: B pulls nothing of A\'s', pullB.ok && pullB.body.rows.length === 0, pullB);
    const selB = await select(tokenB, 'sync_records');
    check('ISOLATION: B cannot read A\'s rows through the table API', selB.ok && Array.isArray(selB.body) && selB.body.length === 0 || !selB.ok, selB);
    const selA = await select(tokenA, 'sync_records');
    check('A can read only A\'s own rows through RLS', selA.ok && Array.isArray(selA.body) && selA.body.length === 2 && new Set(selA.body.map(r => r.user_id)).size === 1, selA);
    const direct = await f(url + '/rest/v1/sync_records', { method: 'POST', headers: H(cfg.anonKey, tokenA), body: JSON.stringify({ kind: 'team', id: 'forged', data: {}, seq: 999 }) });
    check('direct table writes are refused (writes only via sync_push)', !direct.ok, { status: direct.status });
    const stateRead = await select(tokenA, 'sync_state');
    check('sync_state is not readable by clients', !stateRead.ok || (Array.isArray(stateRead.body) && stateRead.body.length === 0), stateRead);
    const anon = await rpc(null, 'sync_pull', { p_after: 0, p_limit: 5 });
    check('a request with only the publishable key (no user) is refused', !anon.ok, anon);
    const bPush = await rpc(tokenB, 'sync_push', { p_records: [{ kind: 'team', id: team.id, op: 'put', base_rev: 0, data: { id: team.id, name: 'B own team' } }], p_epoch: eB.body && eB.body.epoch });
    const aAgain = await rpc(tokenA, 'sync_pull', { p_after: 0, p_limit: 500 });
    check('B can reuse an id without touching A\'s record', bPush.ok && bPush.body.applied.length === 1 && aAgain.body.rows.find(r => r.id === team.id).data.name === 'Smoke Reds', { bPush, aAgain });
    const stale = await rpc(tokenA, 'sync_push', { p_records: [{ kind: 'team', id: team.id, op: 'put', base_rev: 0, data: { id: team.id, name: 'stale overwrite' } }], p_epoch: pullA.body.epoch });
    check('a stale revision is reported as a conflict and does not overwrite', stale.ok && stale.body.conflicts.length === 1 && stale.body.applied.length === 0, stale);
    const wipe = await rpc(tokenA, 'sync_delete_all');
    const after = await rpc(tokenA, 'sync_pull', { p_after: 0, p_limit: 500 });
    check('"Delete my cloud data" erases A\'s rows and bumps the epoch', wipe.ok && after.ok && after.body.rows.length === 0 && after.body.epoch > pullA.body.epoch, { wipe, after });
    const bStill = await rpc(tokenB, 'sync_pull', { p_after: 0, p_limit: 500 });
    check('…and does not touch B', bStill.ok && bStill.body.rows.length === 1, bStill);
    const old = await rpc(tokenA, 'sync_push', { p_records: [{ kind: 'team', id: 'late', op: 'put', base_rev: 0, data: { id: 'late' } }], p_epoch: pullA.body.epoch });
    check('a device holding the OLD epoch is told to stop (epoch_mismatch), nothing is written', old.ok && old.body.epoch_mismatch === true, old);
  } finally { await rpc(tokenA, 'sync_delete_all'); await rpc(tokenB, 'sync_delete_all'); }
  return results;
}

module.exports = { run };
if (require.main === module) {
  const e = process.env, need = ['STAGING_URL', 'STAGING_ANON_KEY', 'USER_A_EMAIL', 'USER_A_PASSWORD', 'USER_B_EMAIL', 'USER_B_PASSWORD'].filter(k => !e[k]);
  if (need.length) { console.error('Missing environment variables: ' + need.join(', ')); process.exit(2); }
  run({ url: e.STAGING_URL, anonKey: e.STAGING_ANON_KEY, a: { email: e.USER_A_EMAIL, password: e.USER_A_PASSWORD }, b: { email: e.USER_B_EMAIL, password: e.USER_B_PASSWORD } })
    .then(rs => { rs.forEach(r => console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok ? '' : '  ' + JSON.stringify(r.detail)))); process.exit(rs.every(r => r.ok) ? 0 : 1); })
    .catch(err => { console.error('ERROR: ' + err.message); process.exit(2); });
}
