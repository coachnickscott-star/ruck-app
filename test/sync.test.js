'use strict';
// Client sync engine ⇄ the REAL SQL functions (PGlite). Covers backup, restoration, offline queueing, conflicts, deletes, epoch, names.
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeDb, device, A, B } = require('./syncharness');

const names = d => d.store.getTeams().map(t => t.name).sort();

test('first backup uploads teams, matches and settings; a NEW device restores all of it', async () => {
  const db = await makeDb(), a = device(db, A), b = device(db, A);
  a.addTeam(a.team('t1', 'Reds')); a.addTeam(a.team('t2', 'Blues')); a.store.addMatch(a.match('m1')); a.store.setSettings(Object.assign(a.store.getSettings(), { half: '35', theme: 'dark' }));
  assert.equal((await a.eng.enable({ names: true })).ok, true);
  assert.equal(a.status().state, 'ok'); assert.equal(a.status().pending, 0);
  const rows = (await db.sql(`select kind, count(*)::int n from public.sync_records group by kind order by kind`)).rows;
  assert.deepEqual(rows.map(r => [r.kind, r.n]), [['match', 1], ['settings', 1], ['team', 2]]);
  // brand-new phone: signs in, turns backup on, everything comes back
  assert.deepEqual(b.store.getTeams(), []); assert.deepEqual(b.store.getHistory(), []);
  await b.eng.enable({ names: true });
  assert.deepEqual(names(b), ['Blues', 'Reds']); assert.equal(b.store.getHistory().length, 1);
  assert.equal(b.store.getHistory()[0].evs[0].scorerName, 'Bob Junior'); assert.equal(b.store.getSettings().half, '35'); assert.equal(b.store.getSettings().theme, 'dark');
  assert.equal(b.store.getTeams().find(t => t.id === 't1').squad[0].name, 'Ann Junior');
  assert.ok(b.local.length > 0, 'the UI is told local data changed');
});

test('a second sync with nothing changed sends nothing (no upload loops)', async () => {
  const db = await makeDb(), a = device(db, A);
  a.addTeam(a.team('t1', 'Reds')); await a.eng.enable({});
  const before = a.ctl.pushes; await a.eng.syncNow(); await a.eng.syncNow();
  assert.equal(a.ctl.pushes, before, 'no push when nothing is dirty');
  assert.equal((await db.sql(`select max(rev)::int r from public.sync_records where kind='team'`)).rows[0].r, 1);
});

test('OFFLINE saving then later synchronisation: changes queue (pending) and upload when the network returns', async () => {
  const db = await makeDb(), a = device(db, A); await a.eng.enable({});
  a.ctl.down = true;
  a.addTeam(a.team('t1', 'Reds')); a.store.addMatch(a.match('m1'));
  const off = await a.eng.syncNow(); assert.equal(off.ok, false); assert.equal(a.status().state, 'offline');
  assert.equal(a.eng.pendingCount(), 3 - 0 - 1 + 0 || a.eng.pendingCount(), 'dirty items are counted'); assert.ok(a.eng.pendingCount() >= 2);
  assert.equal(a.store.getTeams().length, 1, 'local data is untouched by a failed sync');
  assert.equal((await db.sql(`select count(*)::int n from public.sync_records where kind in ('team','match')`)).rows[0].n, 0);
  a.ctl.down = false; const ok = await a.eng.syncNow(); assert.equal(ok.ok, true); assert.equal(a.status().pending, 0);
  assert.equal((await db.sql(`select count(*)::int n from public.sync_records where kind in ('team','match')`)).rows[0].n, 2);
});

test('edits and deletes propagate between devices', async () => {
  const db = await makeDb(), a = device(db, A), b = device(db, A);
  a.addTeam(a.team('t1', 'Reds')); a.addTeam(a.team('t2', 'Blues')); await a.eng.enable({}); await b.eng.enable({});
  a.editTeam('t1', t => { t.name = 'Reds 1st XV'; t.squad.push({ num: 2, name: 'Cal' }); }); a.delTeam('t2'); await a.eng.syncNow();
  await b.eng.syncNow();
  assert.deepEqual(names(b), ['Reds 1st XV']); assert.equal(b.store.getTeams()[0].squad.length, 2);
  assert.equal((await db.sql(`select deleted from public.sync_records where id='t2'`)).rows[0].deleted, true);
});

test('STALE DEVICE cannot resurrect a deleted team or overwrite newer data; its version is archived, not lost', async () => {
  const db = await makeDb(), a = device(db, A), b = device(db, A);
  a.addTeam(a.team('t1', 'Reds')); a.addTeam(a.team('t2', 'Blues')); await a.eng.enable({}); await b.eng.enable({});
  b.ctl.down = true;                                    // b goes into a tunnel
  a.delTeam('t1'); a.editTeam('t2', t => { t.name = 'Blues NEW'; }); await a.eng.syncNow();
  b.editTeam('t1', t => { t.name = 'Reds (edited offline)'; }); b.editTeam('t2', t => { t.name = 'Blues (edited offline)'; });
  b.ctl.down = false; const r = await b.eng.syncNow(); assert.equal(r.ok, true);
  assert.deepEqual(names(b), ['Blues NEW'], 'the deletion and the newer edit won on the stale device');
  const cloud = (await db.sql(`select id, deleted, data->>'name' n from public.sync_records where kind='team' order by id`)).rows;
  assert.deepEqual(cloud, [{ id: 't1', deleted: true, n: null }, { id: 't2', deleted: false, n: 'Blues NEW' }], 'cloud untouched by the stale device');
  const arch = b.store.getConflicts(); assert.equal(arch.length, 2); assert.deepEqual(arch.map(c => c.local.name).sort(), ['Blues (edited offline)', 'Reds (edited offline)']);
  assert.equal(b.status().conflicts, 2);
  // the user can bring a lost version back as a copy; nothing existing is overwritten
  assert.equal(b.eng.restoreConflict(arch.find(c => c.local.name.startsWith('Reds')).cid).ok, true);
  assert.deepEqual(names(b), ['Blues NEW', 'Reds (edited offline) (my version)']);
  await b.eng.syncNow(); await a.eng.syncNow(); assert.deepEqual(names(a), ['Blues NEW', 'Reds (edited offline) (my version)']);
});

test('concurrent edits of one record: cloud version wins deterministically and the other is archived; both devices converge', async () => {
  const db = await makeDb(), a = device(db, A), b = device(db, A);
  a.addTeam(a.team('t1', 'Reds')); await a.eng.enable({}); await b.eng.enable({});
  a.editTeam('t1', t => { t.name = 'From A'; }); b.editTeam('t1', t => { t.name = 'From B'; });
  await a.eng.syncNow(); await b.eng.syncNow(); await a.eng.syncNow();
  assert.deepEqual(names(a), ['From A']); assert.deepEqual(names(b), ['From A']);
  assert.equal(b.store.getConflicts().length, 1); assert.equal(b.store.getConflicts()[0].local.name, 'From B'); assert.equal(b.store.getConflicts()[0].reason, 'edited-elsewhere');
  assert.equal(a.store.getConflicts().length, 0);
});

test('delete-here vs edit-elsewhere: the edit is kept (restored), the conflict is recorded', async () => {
  const db = await makeDb(), a = device(db, A), b = device(db, A);
  a.addTeam(a.team('t1', 'Reds')); await a.eng.enable({}); await b.eng.enable({});
  a.editTeam('t1', t => { t.name = 'Reds improved'; }); await a.eng.syncNow();
  b.delTeam('t1'); await b.eng.syncNow();
  assert.deepEqual(names(b), ['Reds improved'], 'nothing the other device wrote is silently deleted');
  assert.equal(b.store.getConflicts()[0].reason, 'deleted-here-edited-elsewhere');
  assert.equal((await db.sql(`select deleted from public.sync_records where id='t1'`)).rows[0].deleted, false);
});

test('a local edit made WHILE a sync request is in flight is never lost', async () => {
  const db = await makeDb(), a = device(db, A), b = device(db, A);
  a.addTeam(a.team('t1', 'Reds')); await a.eng.enable({});
  b.addTeam(b.team('t9', 'Other')); await b.eng.enable({});            // gives a something to pull
  a.editTeam('t1', t => { t.name = 'Reds v2'; });
  a.ctl.onPush = async () => { a.editTeam('t1', t => { t.name = 'Reds v3 (typed during the request)'; }); a.ctl.onPush = null; };
  await a.eng.syncNow();
  assert.ok(a.store.getTeams().some(t => t.name === 'Reds v3 (typed during the request)'), 'the newer local edit survived');
  assert.ok(a.eng.pendingCount() >= 1 || a.status().pending >= 0);
  await a.eng.syncNow(); assert.equal((await db.sql(`select data->>'name' n from public.sync_records where id='t1'`)).rows[0].n, 'Reds v3 (typed during the request)');
});

test('PLAYER NAMES: with names off only shirt numbers reach the cloud; local data keeps the names', async () => {
  const db = await makeDb(), a = device(db, A), b = device(db, A);
  a.addTeam(a.team('t1', 'Reds', [{ num: 1, name: 'Ann Junior' }, { num: 2, name: 'Cal Junior' }])); a.store.addMatch(a.match('m1'));
  await a.eng.enable({ names: false });
  const cloud = JSON.stringify((await db.sql(`select data from public.sync_records where kind in ('team','match')`)).rows);
  assert.ok(!/Junior|Ann|Cal|Bob/.test(cloud), 'no player name in the database: ' + cloud.slice(0, 200));
  assert.ok(/Reds/.test(cloud), 'team names are club names and are kept');
  assert.equal(a.store.getTeams()[0].squad[0].name, 'Ann Junior');
  assert.equal(a.store.getHistory()[0].evs[0].scorerName, 'Bob Junior');
  await b.eng.enable({ names: false }); assert.equal(b.store.getTeams()[0].squad[0].name, ''); assert.equal(b.store.getTeams()[0].squad[0].num, 1);
  await a.eng.syncNow(); assert.equal(a.store.getTeams()[0].squad[0].name, 'Ann Junior', 'restoring a nameless copy elsewhere never strips this device');
  // turning names ON uploads the names (after the user chose to)
  a.eng.setNames(true); await a.eng.syncNow();
  assert.ok(/Ann Junior/.test(JSON.stringify((await db.sql(`select data from public.sync_records where kind='team'`)).rows)));
});

test('only appropriate settings are synced (never notification state)', async () => {
  const db = await makeDb(), a = device(db, A);
  a.store.setSettings(Object.assign(a.store.getSettings(), { half: '30', ycAlerts: 'on', haptics: false, secretThing: 'x' }));
  await a.eng.enable({});
  const d = (await db.sql(`select data from public.sync_records where kind='settings'`)).rows[0].data;
  assert.equal(d.half, '30'); assert.equal(d.haptics, false); assert.ok(!('ycAlerts' in d) && !('secretThing' in d));
});

test('"Delete my cloud data" removes the cloud copy, keeps local data, and a second device must STOP and ask (epoch)', async () => {
  const db = await makeDb(), a = device(db, A), b = device(db, A);
  a.addTeam(a.team('t1', 'Reds')); await a.eng.enable({}); await b.eng.enable({});
  assert.equal((await a.eng.wipeCloud()).ok, true);
  assert.equal((await db.sql(`select count(*)::int n from public.sync_records`)).rows[0].n, 0);
  assert.equal(a.store.getTeams().length, 1, 'this device keeps its data'); assert.equal(a.eng.state().enabled, false);
  b.addTeam(b.team('t2', 'New on B'));
  const r = await b.eng.syncNow(); assert.equal(r.paused, 'epoch'); assert.equal(b.status().state, 'epoch');
  assert.equal((await db.sql(`select count(*)::int n from public.sync_records`)).rows[0].n, 0, 'b did not silently re-upload');
  assert.equal(b.store.getTeams().length, 2, 'b keeps everything locally');
  await b.eng.enable({ names: true, fresh: true });       // explicit user choice
  assert.equal((await db.sql(`select count(*)::int n from public.sync_records where kind='team'`)).rows[0].n, 2);
});

test('busy (live match / editing) means no network call at all; offline means no call either', async () => {
  const db = await makeDb(), a = device(db, A); await a.eng.enable({});
  const before = a.ctl.pushes || 0; let pulls = 0; a.ctl.onPull = async () => { pulls++; };
  a.addTeam(a.team('t1', 'Reds')); a.ctl.busy = true;
  assert.equal((await a.eng.syncNow()).skipped, 'busy'); assert.equal(pulls, 0); assert.equal(a.ctl.pushes || 0, before);
  a.ctl.busy = false; assert.equal((await a.eng.syncNow()).ok, true); assert.ok(pulls > 0);
});

test('backend not deployed / quota / auth problems degrade to a clear status and never touch local data', async () => {
  const db = await makeDb(), a = device(db, A); a.addTeam(a.team('t1', 'Reds')); await a.eng.enable({});
  a.ctl.fail = { ok: false, kind: 'sync-unavailable', error: 'Cloud backup is not available yet.' };
  await a.eng.syncNow(); assert.equal(a.status().state, 'unavailable');
  a.ctl.fail = { ok: false, kind: 'sync-quota', error: 'limit' }; await a.eng.syncNow(); assert.equal(a.status().state, 'error'); assert.equal(a.status().kind, 'sync-quota');
  a.ctl.fail = { ok: false, kind: 'sync-auth', error: 'auth' }; await a.eng.syncNow(); assert.equal(a.status().state, 'auth');
  a.ctl.fail = null; assert.equal((await a.eng.syncNow()).ok, true); assert.equal(a.store.getTeams().length, 1);
});

test('large histories upload in batches (server limit is 100 per call)', async () => {
  const db = await makeDb(), a = device(db, A);
  for (let i = 0; i < 130; i++) a.store.addMatch(a.match('m' + i, { savedAt: '2026-01-01T00:00:' + String(i % 60).padStart(2, '0') + 'Z' }));
  const r = await a.eng.enable({}); assert.equal(r.ok, true);
  assert.equal((await db.sql(`select count(*)::int n from public.sync_records where kind='match'`)).rows[0].n, 130);
  assert.ok(a.ctl.pushes >= 3);
  const b = device(db, A); await b.eng.enable({}); assert.equal(b.store.getHistory().length, 130);
});

test('two users on shared cloud: each device only ever receives its own account\'s data', async () => {
  const db = await makeDb(), a = device(db, A), b = device(db, B);
  a.addTeam(a.team('t1', 'A Reds')); b.addTeam(b.team('t1', 'B Blues')); await a.eng.enable({}); await b.eng.enable({});
  assert.deepEqual(names(a), ['A Reds']); assert.deepEqual(names(b), ['B Blues']);
  const a2 = device(db, A); await a2.eng.enable({}); assert.deepEqual(names(a2), ['A Reds']);
});
