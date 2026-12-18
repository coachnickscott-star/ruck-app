// LIVE LOCAL STAGING: the REAL app + the REAL supabase-js talking over HTTP to a REAL Postgres (the real migration) behind a REAL PostgREST,
// as two (or three) independent app installations with separate storage. Skipped unless the local staging stack is running:
//   scripts/local-staging/start.sh   then   npm test   (or: node --test test/staging-live.test.js)      stop with scripts/local-staging/stop.sh
// On the Docker stack (`supabase start`) this is the REAL GoTrue, gateway and PostgREST; on the native fallback sign-in is a stand-in (scripts/local-staging/shim.js). Never contacts a hosted project.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { boot, flush, confirmYes, MIN } = require('./helpers.js');

// Prefers the REAL local Supabase stack (Docker: `supabase start` + `node scripts/local-staging/supabase-local-env.js`), else the lighter native stand-in stack.
const ENVF = process.env.RC_STAGING_ENV || ['/tmp/rc-supabase-local/env.json', '/tmp/rc-staging/env.json'].find(f => fs.existsSync(f)) || '/tmp/rc-staging/env.json';
const live = fs.existsSync(ENVF);
const env = live ? JSON.parse(fs.readFileSync(ENVF, 'utf8')) : null;
const BASE = env && (env.base || 'http://127.0.0.1:' + env.port);
const DB = env && (env.db || { host: '127.0.0.1', port: 54329, user: 'postgres', password: '', name: 'postgres' });
const opt = { skip: live ? false : 'local staging stack is not running (scripts/local-staging/start.sh)' };
const until = async (fn, ms = 8000) => { const t0 = Date.now(); for (;;) { try { const v = await fn(); if (v) return v; } catch (e) { /* retry */ } if (Date.now() - t0 > ms) throw new Error('timed out waiting: ' + fn); await new Promise(r => setTimeout(r, 40)); } };

const { spawnSync } = require('node:child_process');
const path = require('node:path');
const PSQL = '/opt/homebrew/opt/postgresql@17/bin/psql';
const ROOT = path.join(__dirname, '..');
const sql = (file, extra = []) => { const r = spawnSync(PSQL, ['-h', DB.host, '-p', String(DB.port), '-U', DB.user, '-d', DB.name, '-q', '-t', '-A', '-F', '|', '-v', 'ON_ERROR_STOP=1', '-f', path.join(ROOT, file), ...extra], { encoding: 'utf8', env: Object.assign({}, process.env, { PGPASSWORD: DB.password || '' }) }); if (r.status !== 0) throw new Error(file + ': ' + r.stderr); return r.stdout.trim().split('\n').filter(Boolean).map(l => l.split('|')); };
const allOk = (file) => { const rows = sql(file); return { rows, ok: rows.length > 0 && rows.every(r => r[1] === 't') }; };
const net = { down: false };
const realFetch = (u, i) => (net.down ? Promise.reject(new TypeError('Load failed')) : fetch(u, i));
const cfg = () => ({ authUrl: BASE, authKey: env.publishableKey, teamUrl: BASE, teamKey: env.publishableKey, syncAvailable: true });
const A = 'a@staging.test', Bm = 'b@staging.test', PW = { [A]: 'staging-pass-A1', [Bm]: 'staging-pass-B1' };   // same on both stacks

async function token(email) { const r = await fetch(BASE + '/auth/v1/token?grant_type=password', { method: 'POST', headers: { apikey: env.publishableKey, 'content-type': 'application/json' }, body: JSON.stringify({ email, password: PW[email] }) }); return (await r.json()).access_token; }
async function cloudRows(email) { const r = await fetch(BASE + '/rest/v1/sync_records?select=kind,id,deleted,data&order=kind,id', { headers: { apikey: env.publishableKey, Authorization: 'Bearer ' + await token(email) } }); return r.json(); }
async function wipe(email) { await fetch(BASE + '/rest/v1/rpc/sync_delete_all', { method: 'POST', headers: { apikey: env.publishableKey, Authorization: 'Bearer ' + await token(email), 'content-type': 'application/json' }, body: '{}' }); }

/** A fresh app installation (own storage) that signs in to `email`; returns once the account is active. */
async function install(email, { seed = null, signIn = true } = {}) {
  const b = await boot({ config: cfg(), signedIn: false, sync: true, seed, now: Date.now(), fetchImpl: realFetch });
  await flush();
  if (signIn) { b.w.authView('signin'); b.$('siEmail').value = email; b.$('siPass').value = PW[email]; await b.w.authSubmit('signin'); await until(() => !b.$('pg-auth').classList.contains('open') && b.ev('S.user') === email); }
  return b;
}
const status = b => b.$('syncStatus').textContent;
async function enableBackup(b, names = true) { await until(() => b.$('dlg-sync-consent').classList.contains('show')); b.$('scNames').checked = names; await b.w.syncConsent(true); await until(() => /Backed up/.test(status(b)), 10000); }
async function syncNow(b) { await b.w.runSync(); await flush(6); }
const players = n => Array.from({ length: n }, (_, i) => ({ num: i + 1, name: 'Player ' + (i + 1) }));
function addTeam(b, t) { b.ev(`S.teams.push(${JSON.stringify(t)}); saveTeams();`); }
async function playMatch(b, opp) { b.w.openSetup(); b.$('setupAgSel').value = '_other'; b.w.onSetupTeamSelect('against', '_other'); b.$('setupAgName').value = opp; b.w.startMatch(); b.click('mainBtn'); b.adv(MIN); b.w.finishMatch(); await flush(); b.w.returnHome(); b.adv(MIN); }
const TEAM = { id: 'tA', name: 'Reading II', league: 'Counties', club: 'Reading RFC', isDefault: true, squad: players(15), kickers: [{ num: 10, name: 'Player 10' }],
  sheets: [{ id: 's1', name: 'Week 1', squad: players(15), kickers: [], updatedAt: 5, usedAt: 9 }, { id: 's2', name: 'Week 2', squad: players(16), kickers: [{ num: 10, name: 'Player 10' }], updatedAt: 7, usedAt: 0 }] };
const reset = async () => { net.down = false; try { sql('supabase/rollback/cloud_backup_enable.sql'); } catch (e) { /* psql unavailable: assume enabled */ } await wipe(A); await wipe(Bm); };

test('BACKUP AND RESTORE across two independent installations: club, default team, team sheets and completed match history', opt, async () => {
  await reset(); const one = await install(A); addTeam(one, TEAM); await playMatch(one, 'Henley'); await enableBackup(one);
  const rows = await cloudRows(A); assert.deepEqual(rows.map(r => r.kind), ['match', 'settings', 'team']); assert.equal(rows.find(r => r.kind === 'team').data.club, 'Reading RFC');
  const two = await install(A); await enableBackup(two); await until(() => two.ev('store.getTeams().length') === 1);
  const t = two.ev('store.getTeams()[0]'); assert.equal(t.club, 'Reading RFC'); assert.equal(t.isDefault, true); assert.equal(t.sheets.length, 2); assert.equal(t.sheets.find(s => s.id === 's2').squad.length, 16);
  assert.equal(two.ev('store.getHistory().length'), 1); assert.equal(two.ev('store.getHistory()[0].opp'), 'Henley'); assert.equal(two.ev('store.getHistory()[0].mySheet.name') !== undefined, true);
  two.w.openSetup(); assert.equal(two.$('setupForSel').value, 'tA', 'default team follows the account'); assert.equal(two.ev('S.mySquad.length') > 0, true, 'latest sheet is loaded'); assert.deepEqual(one.errors, []); assert.deepEqual(two.errors, []);
});

test('ACCOUNT ISOLATION on the real stack: B never sees or changes A\'s data; each token reads only its own rows', opt, async () => {
  await reset(); const a1 = await install(A); addTeam(a1, TEAM); await enableBackup(a1);
  const b1 = await install(Bm); await enableBackup(b1); assert.equal(b1.ev('store.getTeams().length'), 0, 'B restores nothing of A\'s');
  addTeam(b1, { id: 'tA', name: 'B Team', club: 'B Club', squad: players(3), kickers: [] }); await syncNow(b1);        // same id as A's team: must not collide
  const ra = await cloudRows(A), rb = await cloudRows(Bm); assert.equal(ra.find(r => r.id === 'tA').data.name, 'Reading II'); assert.equal(rb.find(r => r.id === 'tA').data.name, 'B Team'); assert.ok(!JSON.stringify(ra).includes('B Team') && !JSON.stringify(rb).includes('Reading'));
  await syncNow(a1); assert.equal(a1.ev('store.getTeams().length'), 1); assert.equal(a1.ev('store.getTeams()[0].name'), 'Reading II');
});

test('OFFLINE SYNCHRONISATION: changes made offline queue, upload on reconnect and appear on the other installation', opt, async () => {
  await reset(); const one = await install(A); addTeam(one, TEAM); await enableBackup(one); const two = await install(A); await enableBackup(two);
  net.down = true; addTeam(one, { id: 'tB', name: 'Reading Vets', club: 'Reading RFC', squad: players(2), kickers: [] }); await playMatch(one, 'Marlow'); await syncNow(one);
  assert.match(status(one), /Waiting for a connection|waiting/i); assert.equal((await cloudRows(A)).length, 2, 'nothing uploaded while offline (the cloud still holds only the earlier team + settings)'); assert.equal(one.ev('store.getTeams().length'), 2, 'local data intact');
  net.down = false; await syncNow(one); await until(() => /Backed up/.test(status(one))); assert.equal((await cloudRows(A)).filter(r => r.kind === 'team').length, 2); assert.equal((await cloudRows(A)).filter(r => r.kind === 'match').length, 1);
  await syncNow(two); assert.equal(two.ev('store.getTeams().length'), 2); assert.equal(two.ev('store.getHistory().length'), 1); assert.ok(two.ev('store.getHistory().some(m => m.opp === "Marlow")'));
});

test('CONFLICT HANDLING: concurrent edits — cloud version wins deterministically, the other is kept and restorable; a stale delete cannot resurrect', opt, async () => {
  await reset(); const one = await install(A); addTeam(one, TEAM); await enableBackup(one); const two = await install(A); await enableBackup(two);
  net.down = true; two.ev(`S.teams[0].name = 'From install 2'; saveTeams();`); await syncNow(two); net.down = false;
  one.ev(`S.teams[0].name = 'From install 1'; saveTeams();`); await syncNow(one); await until(() => /Backed up/.test(status(one)));
  await syncNow(two); two.w.openSettings(); assert.equal(two.ev('S.teams[0].name'), 'From install 1', 'cloud version wins on the stale install');
  assert.match(two.$('syncConflicts').textContent, /Your version of From install 2 was replaced/); const btn = two.$('syncConflicts').querySelector('[data-click="syncRestoreConflict"]'); assert.ok(btn); btn.click(); await flush();
  assert.deepEqual(Array.from(two.ev('S.teams.map(t => t.name).sort()')), ['From install 1', 'From install 2 (my version)'], 'nothing silently lost');
});

test('DATA DELETION: "Delete my cloud data" empties the cloud for that account only, keeps local data, and the other installation stops instead of re-uploading', opt, async () => {
  await reset(); const one = await install(A); addTeam(one, TEAM); await enableBackup(one); const two = await install(A); await enableBackup(two);
  const other = await install(Bm); addTeam(other, { id: 'tZ', name: 'B only', squad: players(1), kickers: [] }); await enableBackup(other);
  one.w.openSettings(); one.w.syncWipe(); confirmYes(one); await until(async () => (await cloudRows(A)).length === 0, 10000);
  assert.equal(one.ev('store.getTeams().length'), 1, 'local data kept'); assert.match(status(one), /^Off/); assert.ok((await cloudRows(Bm)).length > 0, 'B\'s backup untouched');
  addTeam(two, { id: 'tNew', name: 'New on install 2', squad: players(1), kickers: [] }); await syncNow(two); two.w.openSettings();
  assert.match(status(two), /deleted from another device/); assert.equal((await cloudRows(A)).length, 0, 'install 2 did NOT silently re-upload'); assert.equal(two.ev('store.getTeams().length'), 2);
});

test('PLAYER NAMES OFF on the real stack: only shirt numbers reach the database (squads, kickers, sheets and match records); local names stay', opt, async () => {
  await reset(); const one = await install(A); addTeam(one, TEAM); await playMatch(one, 'Henley'); await enableBackup(one, false);
  const dump = JSON.stringify(await cloudRows(A)); assert.ok(!/Player \d/.test(dump), 'no player names in the database'); assert.ok(/Reading RFC/.test(dump) && /Week 2/.test(dump));
  assert.equal(one.ev('store.getTeams()[0].squad[0].name'), 'Player 1');
});

test('RESTART: an installation keeps its session, backup settings and data across an app restart and syncs again', opt, async () => {
  await reset(); const one = await install(A); addTeam(one, TEAM); await enableBackup(one);
  const again = await install(A, { seed: one.store(), signIn: false }); await until(() => again.ev('S.user') === A); assert.equal(again.ev('store.getTeams().length'), 1);
  addTeam(again, { id: 'tC', name: 'After restart', squad: players(1), kickers: [] }); await syncNow(again); await until(async () => (await cloudRows(A)).filter(r => r.kind === 'team').length === 2, 10000);
});

test('the app cannot write the sync tables directly even with a valid user token (writes only through sync_push), and a missing epoch is refused', opt, async () => {
  await reset(); const tok = await token(A), h = { apikey: env.publishableKey, Authorization: 'Bearer ' + tok, 'content-type': 'application/json' };
  const direct = await fetch(BASE + '/rest/v1/sync_records', { method: 'POST', headers: h, body: JSON.stringify({ kind: 'team', id: 'x', data: {}, seq: 1 }) }); assert.ok(!direct.ok);
  const noEpoch = await fetch(BASE + '/rest/v1/rpc/sync_push', { method: 'POST', headers: h, body: JSON.stringify({ p_records: [], p_epoch: null }) }); assert.ok(!noEpoch.ok); assert.match(JSON.stringify(await noEpoch.json()), /epoch required/);
});

// ───────────── production-procedure rehearsal (docs/CLOUD_BACKUP_PRODUCTION_PLAN.md) — runs LAST: it drops and re-applies the schema ─────────────
const MIG = 'supabase/migrations/20261217000000_cloud_backup.sql';
const rehearse = Object.assign({}, opt, { skip: (live && require('node:fs').existsSync(PSQL)) ? false : 'local staging stack / psql not available' });

test('REHEARSAL: clean schema → pre-flight passes → apply → post-flight passes → re-applying is safe and keeps data', rehearse, async () => {
  await reset(); sql('supabase/rollback/20261217000000_cloud_backup_rollback.sql');
  assert.ok(allOk('supabase/checks/cloud_backup_preflight.sql').ok, 'pre-flight on a clean project: all true'); sql(MIG);
  const post = allOk('supabase/checks/cloud_backup_postflight.sql'); assert.ok(post.ok, 'post-flight: ' + JSON.stringify(post.rows.filter(r => r[1] !== 't')));
  await new Promise(r => setTimeout(r, 1500));                                       // let PostgREST notice the new functions (schema cache reload)
  await fetch(BASE + '/rest/v1/'); const one = await install(A); addTeam(one, TEAM); await enableBackup(one); const before = (await cloudRows(A)).length; assert.ok(before >= 2);
  sql(MIG); assert.equal((await cloudRows(A)).length, before, 're-applying the migration leaves existing backups untouched'); assert.ok(allOk('supabase/checks/cloud_backup_postflight.sql').rows.slice(0, 11).every(r => r[1] === 't'));
  addTeam(one, { id: 'tAfter', name: 'After re-apply', squad: players(1), kickers: [] }); await syncNow(one); assert.equal((await cloudRows(A)).filter(r => r.kind === 'team').length, 2, 'still syncs');
});

test('KILL SWITCH: disabling cloud backup server-side makes the app say so plainly, loses nothing, and re-enabling resumes with the queued change', rehearse, async () => {
  sql('supabase/rollback/cloud_backup_enable.sql'); await reset(); const one = await install(A); addTeam(one, TEAM); await enableBackup(one);
  sql('supabase/rollback/cloud_backup_disable.sql'); addTeam(one, { id: 'tQ', name: 'Queued', squad: players(1), kickers: [] }); await syncNow(one);
  assert.doesNotMatch(status(one), /permission denied|42501|SQLSTATE/i, 'no raw database error is ever shown'); assert.match(status(one), /not available right now|try again|unavailable/i);
  assert.equal(one.ev('store.getTeams().length'), 2, 'local data untouched'); assert.equal((await cloudRows(A)).filter(r => r.kind === 'team').length, 1, 'the cloud copy is untouched too');
  sql('supabase/rollback/cloud_backup_enable.sql'); await syncNow(one); await until(async () => (await cloudRows(A)).filter(r => r.kind === 'team').length === 2, 10000);
});

test('FULL ROLLBACK: dropping the schema degrades every app gracefully (local data intact, no crash); after re-applying, apps pause and ask, and one tap restores service', rehearse, async () => {
  sql('supabase/rollback/cloud_backup_enable.sql'); await reset(); const one = await install(A); addTeam(one, TEAM); await enableBackup(one);
  sql('supabase/rollback/20261217000000_cloud_backup_rollback.sql'); addTeam(one, { id: 'tR', name: 'During rollback', squad: players(1), kickers: [] }); await syncNow(one);
  assert.match(status(one), /not available right now|unavailable/i); assert.equal(one.ev('store.getTeams().length'), 2); assert.deepEqual(one.errors, []);
  sql(MIG); await new Promise(r => setTimeout(r, 1500)); await syncNow(one);
  // A fresh schema restarts the server epoch at 1, so every app notices the change and STOPS to ask instead of writing (the designed safety).
  one.w.openSettings(); assert.match(status(one), /deleted from another device/); assert.equal((await cloudRows(A)).length, 0, 'nothing was silently re-uploaded'); assert.equal(one.ev('store.getTeams().length'), 2, 'local data intact');
  one.w.syncToggle(); await until(() => one.$('dlg-sync-consent').classList.contains('show') || /Backed up/.test(status(one)), 6000);
  if (one.$('dlg-sync-consent').classList.contains('show')) await one.w.syncConsent(true); await until(() => /Backed up/.test(status(one)), 10000);
  assert.equal((await cloudRows(A)).filter(r => r.kind === 'team').length, 2, 'after the user turns backup on again, everything is backed up');
  assert.ok(allOk('supabase/checks/cloud_backup_postflight.sql').rows.slice(0, 11).every(r => r[1] === 't'));
});
