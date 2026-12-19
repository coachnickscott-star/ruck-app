// Cloud backup as the USER meets it: the real app (jsdom) + the real SQL (PGlite) behind the fake auth client.
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot, startQuick, signedInSeed, makeNet, fakeLib, flush, confirmYes, MIN, T0 } = require('./helpers.js');
const { makeDb, A, B } = require('./sqlhelper');

const EMAILS = { 'coach@example.com': A, 'second@example.com': B };
async function world(over = {}) {
  const db = await makeDb();
  const net = makeNet(Object.assign({ users: { 'coach@example.com': { password: 'password1', confirmed: true }, 'second@example.com': { password: 'password1', confirmed: true, id: 'u2' } } }, over));
  net.order = [];
  net.rpcHandler = async (fn, args, email) => {
    net.order.push(fn); const uid = EMAILS[email]; if (!uid) { const e = new Error('no such user'); e.code = '28000'; throw e; }
    if (fn === 'sync_push') return db.push(uid, args.p_records, args.p_epoch);
    if (fn === 'sync_pull') return db.pull(uid, args.p_after, args.p_limit);
    if (fn === 'sync_delete_all') return db.wipe(uid);
    throw new Error('unknown rpc ' + fn);
  };
  return { db, net };
}
const device = async (w, o = {}) => { const b = await boot(Object.assign({ lib: fakeLib(w.net), sync: true, seed: signedInSeed(1) }, o)); await flush(); return b; };
const rows = async (db, uid = A) => (await db.sql(`select kind, id, deleted, data from public.sync_records where user_id = $1 order by kind, id`, [uid])).rows;
const addTeam = (b, id, name, squad = '[{ num: 1, name: "Ann Junior" }]') => b.ev(`S.teams.push({ id: '${id}', name: '${name}', league: '', squad: ${squad}, kickers: [] }); saveTeams();`);
const turnOn = async (b, names = true) => { assert.ok(b.$('dlg-sync-consent').classList.contains('show'), 'consent is asked'); assert.equal(b.$('scNames').checked, false, 'player names are OFF unless the coach opts in'); b.$('scNames').checked = names; await b.w.syncConsent(true); await flush(12); };
const status = b => b.$('syncStatus').textContent;
const rpcs = net => net.calls.filter(c => Array.isArray(c) && c[0] === 'rpc').length;

test('production default: cloud backup is OFF — no RPC is ever attempted and no backup UI is shown', async () => {
  const w = await world(); const b = await boot({ lib: fakeLib(w.net), seed: signedInSeed(1) }); await flush();   // no sync flag
  addTeam(b, 't1', 'Reds'); await flush(); assert.equal(rpcs(w.net), 0); assert.equal(b.$('syncSection').style.display, 'none'); assert.ok(!b.$('dlg-sync-consent').classList.contains('show'));
});

test('the user is asked once; turning backup on uploads teams, matches and settings and says so', async () => {
  const w = await world(); const seed = Object.assign(signedInSeed(1), { rk3_meta: JSON.stringify({ schema: 3 }), rk3_teams: JSON.stringify([{ id: 't1', name: 'Reds', league: '', squad: [{ num: 1, name: 'Ann Junior' }], kickers: [] }]), rk3_hist: JSON.stringify([{ v: 3, id: 'm1', myTeam: 'Reds', opp: 'Blues', scFor: 5, scAg: 0, evs: [] }]) });
  const b = await device(w, { seed });
  assert.equal(rpcs(w.net), 0, 'nothing is uploaded before the user agrees'); await turnOn(b);
  assert.deepEqual((await rows(w.db)).map(r => r.kind + ':' + r.id), ['match:m1', 'settings:main', 'team:t1']);
  b.w.openSettings(); assert.notEqual(b.$('syncSection').style.display, 'none'); assert.match(status(b), /Backed up just now/); assert.equal(b.$('syncToggleLbl').textContent, 'Turn off backup');
  const again = await boot({ lib: fakeLib(w.net), sync: true, seed: b.store() }); await flush(); assert.ok(!again.$('dlg-sync-consent').classList.contains('show'), 'not asked again');
  assert.deepEqual(again.errors, []);
});

test('declining keeps everything local, is not repeated, and Settings can turn it on later', async () => {
  const w = await world(); const b = await device(w); assert.ok(b.$('dlg-sync-consent').classList.contains('show'));
  await b.w.syncConsent(false); await flush(); assert.equal(rpcs(w.net), 0); b.w.openSettings(); assert.match(status(b), /Off: your data is only on this phone/);
  const c = await boot({ lib: fakeLib(w.net), sync: true, seed: b.store() }); await flush(); assert.ok(!c.$('dlg-sync-consent').classList.contains('show'));
  c.w.openSettings(); c.w.syncToggle(); assert.ok(c.$('dlg-sync-consent').classList.contains('show')); await c.w.syncConsent(true); await flush(12); assert.match(status(c), /Backed up/);
});

test('OFFLINE saving then later synchronisation: shows what is waiting, keeps working, and uploads when the network returns', async () => {
  const w = await world(); const b = await device(w); await turnOn(b);
  w.net.down = true; addTeam(b, 't2', 'Offline FC'); await b.w.runSync(); await flush();
  b.w.openSettings(); assert.match(status(b), /Waiting for a connection · 1 change waiting/); assert.equal(b.ev('store.getTeams().length'), 1); assert.deepEqual(b.errors, []);
  assert.ok(!(await rows(w.db)).some(r => r.id === 't2'));
  w.net.down = false; await b.w.runSync(); await flush();
  assert.ok((await rows(w.db)).some(r => r.id === 't2' && !r.deleted)); assert.match(status(b), /Backed up just now/); assert.doesNotMatch(status(b), /waiting/);
});

test('NO NETWORK DEPENDENCY DURING A LIVE MATCH: nothing syncs while a match is open; it catches up afterwards', async () => {
  const w = await world(); const b = await device(w); await turnOn(b);
  const before = rpcs(w.net); await startQuick(b); b.click('mainBtn'); b.adv(MIN);
  addTeam(b, 't9', 'Mid-match team'); b.w.requestSync('x', 0); await b.w.runSync(); await flush(10);
  assert.equal(rpcs(w.net), before, 'zero requests during the match'); assert.equal(b.ev('syncBusy()'), true);
  b.w.beginScore('try'); b.w.setWhoTeam('for'); b.$('scorerGrid').querySelectorAll('.sc-btn')[1].click(); b.w.resolveConv('later');
  b.click('halfBtn'); confirmYes(b); b.adv(MIN); b.w.resumeFromHT(); b.adv(MIN); b.click('halfBtn'); confirmYes(b); await flush(10);
  assert.equal(b.ev('syncBusy()'), false, 'a finished match is not a live match'); b.w.requestSync('x', 0); await b.w.runSync(); await flush(10); b.w.returnHome(); await flush();
  const r = await rows(w.db); assert.ok(r.some(x => x.id === 't9')); assert.ok(r.some(x => x.kind === 'match'), 'the finished match reached the cloud');
});

test('CLOUD RESTORATION ON A NEW DEVICE: sign in, turn backup on, and teams, squads, matches and settings come back', async () => {
  const w = await world(); const a = await device(w); await turnOn(a); addTeam(a, 't1', 'Reds'); a.ev("store.addMatch({ v: 3, id: 'm1', savedAt: '2026-12-01T10:00:00Z', myTeam: 'Reds', opp: 'Blues', scFor: 12, scAg: 7, evs: [] }); saveSetting('half', '30');"); await a.w.runSync(); await flush();
  const n = await device(w, { seed: signedInSeed(1) });    // a brand-new phone: same account, no local data
  assert.equal(n.ev('store.getTeams().length'), 0); await turnOn(n);
  assert.match(n.$('teamListHome').textContent, /Reds/); assert.equal(n.ev('store.getTeams()[0].squad[0].name'), 'Ann Junior'); assert.match(n.$('recentList').textContent, /Reds vs Blues/); assert.equal(n.ev('store.getSettings().half'), '30');
  assert.deepEqual(n.errors, []);
});

test('A MATCH PLAYED BY A NEWLY REGISTERED ACCOUNT IS BACKED UP TOO (register at the gate → play → saved → backup offered → in the cloud)', async () => {
  const w = await world({ confirmEmail: false }); const b = await boot({ lib: fakeLib(w.net), sync: true, signedIn: false }); await flush();
  assert.ok(b.$('pg-auth').classList.contains('open'), 'registration comes first');
  b.$('suEmail').value = 'brand.new@example.com'; EMAILS['brand.new@example.com'] = B; b.$('suPass').value = 'password1'; b.$('suPass2').value = 'password1'; await b.w.authSubmit('signup'); await flush(12);
  assert.ok(b.ev('S.scope'), 'signed in under the new account');
  await startQuick(b, { home: 'Reds', away: 'Blues' }); b.click('mainBtn'); b.adv(10 * MIN); b.click('halfBtn'); confirmYes(b); b.adv(MIN); b.w.resumeFromHT(); b.adv(MIN); b.click('halfBtn'); confirmYes(b); await flush();
  assert.equal(b.ev('store.getHistory().length'), 1); await turnOn(b);
  assert.ok((await rows(w.db, B)).some(r => r.kind === 'match' && !r.deleted)); assert.equal((await rows(w.db, A)).length, 0, 'the other account got nothing');
});

test('PLAYER NAMES OFF: only shirt numbers reach the cloud, names stay on the phone and the setting is changeable', async () => {
  const w = await world(); const b = await device(w); addTeam(b, 't1', 'Reds', '[{ num: 1, name: "Ann Junior" }, { num: 2, name: "Cal Junior" }]');
  await turnOn(b, false);
  assert.ok(!/Junior|Ann|Cal/.test(JSON.stringify(await rows(w.db))), 'no player names in the database'); assert.equal(b.ev('store.getTeams()[0].squad[0].name'), 'Ann Junior');
  b.w.openSettings(); assert.equal(b.$('syncNames').checked, false); b.$('syncNames').checked = true; b.$('syncNames').dispatchEvent(new b.w.Event('change', { bubbles: true })); await flush(6); await b.w.runSync(); await flush();
  assert.ok(/Ann Junior/.test(JSON.stringify(await rows(w.db))), 'names are uploaded only after the user turns them on');
});

test('"Delete my cloud data": removes the cloud copy, keeps the phone\'s data, turns backup off; another device is told to stop', async () => {
  const w = await world(); const a = await device(w); addTeam(a, 't1', 'Reds'); await turnOn(a); const other = await device(w, { seed: signedInSeed(1) }); await turnOn(other);
  assert.ok((await rows(w.db)).length >= 2);
  a.w.openSettings(); a.w.syncWipe(); confirmYes(a); await flush(10);
  assert.equal((await rows(w.db)).length, 0); assert.equal(a.ev('store.getTeams().length'), 1); assert.match(status(a), /^Off/); assert.match(a.$('toast').textContent, /Cloud data deleted/);
  addTeam(other, 'tx', 'New on other'); await other.w.runSync(); await flush(); other.w.openSettings();
  assert.match(status(other), /deleted from another device/); assert.equal((await rows(w.db)).length, 0, 'the other device did not silently re-upload'); assert.equal(other.ev('store.getTeams().length'), 2);
});

test('ACCOUNT DELETION with cloud backup: cloud data is erased FIRST, then the account; a failure to erase keeps the account', async () => {
  const w = await world(); const b = await device(w); addTeam(b, 't1', 'Reds'); await turnOn(b); assert.ok((await rows(w.db)).length > 0);
  const order = []; b.w.fetch = async () => { order.push('delete-user'); return { ok: true, status: 200 }; };
  w.net.order.length = 0; const orig = w.net.rpcHandler; w.net.rpcHandler = async (fn, a, e) => { order.push(fn); return orig(fn, a, e); };
  b.w.openSettings(); b.w.confirmDeleteAccount(); b.$('delEraseLocal').checked = false; await b.w.deleteAccount(); await flush(10);
  assert.deepEqual(order, ['sync_delete_all', 'delete-user']); assert.equal((await rows(w.db)).length, 0, 'no cloud rows remain'); assert.equal(b.ev('S.scope'), null); assert.ok(b.w.localStorage.getItem('rk3_teams'), 'default keeps the phone\'s data, claimable again');
  // a failing erase keeps the account
  const w2 = await world(); const c = await device(w2); await turnOn(c); w2.net.rpcHandler = async fn => { if (fn === 'sync_delete_all') { const e = new Error('Load failed'); throw e; } return {}; };
  let deleted = false; c.w.fetch = async () => { deleted = true; return { ok: true, status: 200 }; }; await c.w.deleteAccount(); await flush(10);
  assert.equal(deleted, false, 'the account was NOT deleted'); assert.equal(c.ev('S.scope'), 'u1'); assert.ok(c.w.localStorage.getItem('sb-nzjdyqugpapamxrfjara-auth-token'));
});

test('CONFLICTS ARE VISIBLE AND REVERSIBLE in Settings: a replaced version can be restored as a copy; nothing is silently lost', async () => {
  const w = await world(); const a = await device(w); addTeam(a, 't1', 'Reds'); await turnOn(a); const b = await device(w, { seed: signedInSeed(1) }); await turnOn(b);
  a.ev("S.teams[0].name = 'From phone A'; saveTeams();"); b.ev("S.teams[0].name = 'From phone B'; saveTeams();");
  await a.w.runSync(); await flush(); await b.w.runSync(); await flush(); b.w.openSettings(); b.w.renderSyncStatus && b.w.renderConflicts();
  assert.equal(b.ev('S.teams[0].name'), 'From phone A', 'the cloud version wins'); assert.match(b.$('syncConflicts').textContent, /Your version of From phone B was replaced by a newer version/); assert.match(status(b), /Backed up/);
  const btn = b.$('syncConflicts').querySelector('[data-click="syncRestoreConflict"]'); assert.ok(btn); btn.click(); await flush();
  assert.deepEqual(Array.from(b.ev('S.teams.map(t=>t.name).sort()')), ['From phone A', 'From phone B (my version)']); assert.equal(b.$('syncConflicts').textContent.trim(), '');
});

test('backend not deployed yet (migration not applied): clear status, no crash, local data untouched, no request storm', async () => {
  const w = await world(); w.net.rpcHandler = null; const b = await device(w); addTeam(b, 't1', 'Reds'); b.w.openSettings();
  await b.w.syncConsent(true); await flush(10); assert.match(status(b), /not available right now/); assert.equal(b.ev('store.getTeams().length'), 1); assert.deepEqual(b.errors, []);
  const n = rpcs(w.net); await b.w.runSync(); await flush(); assert.ok(rpcs(w.net) - n <= 2, 'one attempt, then a back-off rather than a loop');
});

test('SIGN-OUT stops backup; a second account on the same phone starts with its own (empty) backup state and never uploads the first account\'s data', async () => {
  const w = await world(); const a = await device(w); addTeam(a, 't1', 'Reds'); await turnOn(a); const before = (await rows(w.db)).length;
  await a.w.signOut(); await flush(); assert.equal(a.ev('SYNC'), null);
  a.$('siEmail').value = 'second@example.com'; a.$('siPass').value = 'password1'; await a.w.authSubmit('signin'); await flush(12);
  assert.equal(a.ev('S.scope'), 'u2'); assert.ok(a.$('dlg-sync-consent').classList.contains('show'), 'B is asked separately'); await a.w.syncConsent(true); await flush(12);
  assert.equal((await rows(w.db, A)).length, before, 'A\'s cloud data is unchanged'); assert.ok(!(await rows(w.db, B)).some(r => r.id === 't1'), 'A\'s team was never uploaded as B\'s'); assert.equal(a.ev('store.getTeams().length'), 0);
});

test('CLUB, DEFAULT TEAM AND TEAM SHEETS back up and restore on a new device (real SQL); with names OFF only shirt numbers leave the phone; stays under the 5 MB cap', async () => {
  const w = await world(); const a = await device(w);
  a.ev(`S.teams.push({ id: 't1', name: 'Reading II', league: '', club: 'Reading RFC', isDefault: true, squad: [{ num: 1, name: 'Ann Junior' }], kickers: [{ num: 1, name: 'Ann Junior' }],
    sheets: [{ id: 's1', name: 'Week 1', squad: [{ num: 1, name: 'Ann Junior' }], kickers: [], updatedAt: 5, usedAt: 9 }, { id: 's2', name: 'Week 2', squad: [{ num: 1, name: 'Ann Junior' }, { num: 2, name: 'Cal Junior' }], kickers: [], updatedAt: 7, usedAt: 0 }] }); saveTeams();`);
  await turnOn(a, false);
  const stored = JSON.stringify(await rows(w.db));
  assert.ok(!/Junior|Ann|Cal/.test(stored), 'no player names (including inside sheets) reach the database'); assert.ok(/Reading RFC/.test(stored) && /Week 2/.test(stored), 'club, default flag and sheet names do');
  assert.ok(Buffer.byteLength(stored) < 5 * 1024 * 1024);
  const n = await device(w, { seed: signedInSeed(1) }); await turnOn(n);
  const t = n.ev('store.getTeams()[0]'); assert.equal(t.club, 'Reading RFC'); assert.equal(t.isDefault, true); assert.equal(t.sheets.length, 2); assert.equal(t.sheets.find(s => s.id === 's2').squad.length, 2);
  n.w.openSetup(); assert.equal(n.$('setupForSel').value, 't1', 'the default team follows the account to the new phone'); assert.equal(n.ev('S._setupForTeamName'), 'Reading II');
});
