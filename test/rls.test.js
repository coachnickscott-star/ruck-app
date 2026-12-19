'use strict';
// Row-level security, quotas, tombstones, conflicts, epoch and cascade deletion — against REAL Postgres (PGlite).
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeDb, put, del, A, B } = require('./sqlhelper');
const rejects = (p, re) => assert.rejects(p, re);

test('the migration applies cleanly and the tables have RLS enabled', async () => {
  const d = await makeDb();
  const r = await d.sql(`select relname, relrowsecurity from pg_class where relname in ('sync_records','sync_state') order by 1`);
  assert.deepEqual(r.rows.map(x => [x.relname, x.relrowsecurity]), [['sync_records', true], ['sync_state', true]]);
});

test('anonymous (publishable key only) can read nothing and call nothing', async () => {
  const d = await makeDb();
  await d.push(A, [put('team', 't1', { name: 'Reds' })]);
  await rejects(d.as('anon', q => q('select * from public.sync_records')), /permission denied/);
  await rejects(d.push('anon', [put('team', 'x', { name: 'x' })]), /permission denied/);
  await rejects(d.pull('anon'), /permission denied/);
  await rejects(d.wipe('anon'), /permission denied/);
});

test('a signed-in client has NO direct write access (cannot forge rows, revisions or another user_id)', async () => {
  const d = await makeDb();
  await rejects(d.as(A, q => q(`insert into public.sync_records (user_id, kind, id, data, seq) values ($1,'team','t1','{"a":1}',1)`, [A])), /permission denied/);
  await d.push(A, [put('team', 't1', { name: 'Reds' })]);
  await rejects(d.as(A, q => q(`update public.sync_records set data = '{"name":"hacked"}'`)), /permission denied/);
  await rejects(d.as(A, q => q(`delete from public.sync_records`)), /permission denied/);
  await rejects(d.as(A, q => q(`select * from public.sync_state`)), /permission denied/);
  await rejects(d.as(B, q => q(`insert into public.sync_records (user_id, kind, id, data, seq) values ($1,'team','evil','{"a":1}',1)`, [A])), /permission denied/);
  assert.equal((await d.sql(`select count(*)::int n from public.sync_records`)).rows[0].n, 1);
});

test('ISOLATION: user B sees none of user A\'s rows through select, pull or id guessing', async () => {
  const d = await makeDb();
  await d.push(A, [put('team', 'shared-id', { name: 'A team', squad: [{ num: 1, name: 'Junior Player' }] }), put('match', 'm1', { myTeam: 'A' }), put('settings', 'main', { dir: 'up' })]);
  assert.equal((await d.as(B, q => q('select * from public.sync_records'))).rows.length, 0);
  const pb = await d.pull(B); assert.deepEqual(pb.rows, []);
  assert.equal((await d.as(A, q => q('select * from public.sync_records'))).rows.length, 3);
  // B writes the same ids: separate rows, A is untouched
  const rb = await d.push(B, [put('team', 'shared-id', { name: 'B team' })]);
  assert.equal(rb.applied[0].rev, 1); assert.equal(rb.conflicts.length, 0);
  const pa = await d.pull(A); assert.equal(pa.rows.find(r => r.id === 'shared-id').data.name, 'A team');
  const pb2 = await d.pull(B); assert.equal(pb2.rows.length, 1); assert.equal(pb2.rows[0].data.name, 'B team');
  // B cannot delete or conflict-probe A's record: B's delete of 'm1' creates only B's own tombstone
  await d.push(B, [del('match', 'm1', 0)]);
  assert.equal((await d.pull(A)).rows.find(r => r.id === 'm1').deleted, false);
});

test('unauthenticated JWT (no sub) is refused by every function', async () => {
  const d = await makeDb();
  await rejects(d.as(null, q => q(`select public.sync_pull(0, 10)`)), /permission denied|not authenticated/);
});

test('optimistic concurrency: a stale revision is a conflict and NEVER overwrites newer data', async () => {
  const d = await makeDb();
  const r1 = await d.push(A, [put('team', 't1', { name: 'v1' })]); assert.equal(r1.applied[0].rev, 1);
  const r2 = await d.push(A, [put('team', 't1', { name: 'v2' }, 1)]); assert.equal(r2.applied[0].rev, 2);
  const stale = await d.push(A, [put('team', 't1', { name: 'STALE' }, 1)]);
  assert.equal(stale.applied.length, 0); assert.equal(stale.conflicts.length, 1);
  assert.equal(stale.conflicts[0].rev, 2); assert.equal(stale.conflicts[0].data.name, 'v2');
  assert.equal((await d.pull(A)).rows[0].data.name, 'v2');
  // "new" (base 0) on an id that exists is also a conflict, not an overwrite
  const dup = await d.push(A, [put('team', 't1', { name: 'dup' }, 0)]);
  assert.equal(dup.conflicts.length, 1); assert.equal((await d.pull(A)).rows[0].data.name, 'v2');
});

test('TOMBSTONES: a stale device cannot resurrect or overwrite a deleted record, and the payload is erased', async () => {
  const d = await makeDb();
  await d.push(A, [put('team', 't1', { name: 'Reds', squad: [{ num: 7, name: 'Child Player' }] })]);
  const dr = await d.push(A, [del('team', 't1', 1)]); assert.equal(dr.applied[0].deleted, true); assert.equal(dr.applied[0].rev, 2);
  const row = (await d.sql(`select data, deleted, rev from public.sync_records where id='t1'`)).rows[0];
  assert.equal(row.deleted, true); assert.equal(row.data, null);   // privacy: the names are gone from the database
  const stale = await d.push(A, [put('team', 't1', { name: 'zombie' }, 1)]);                       // device that never saw the delete
  assert.equal(stale.conflicts[0].deleted, true); assert.equal(stale.applied.length, 0);
  const revive = await d.push(A, [put('team', 't1', { name: 'zombie' }, 2)]);                      // even knowing the tombstone's revision
  assert.equal(revive.conflicts[0].deleted, true);
  const fresh = await d.push(A, [put('team', 't1', { name: 'zombie' }, 0)]);                       // or pretending it was never synced
  assert.equal(fresh.conflicts[0].deleted, true);
  assert.equal((await d.sql(`select deleted from public.sync_records where id='t1'`)).rows[0].deleted, true);
  const again = await d.push(A, [del('team', 't1', 2)]); assert.equal(again.applied[0].rev, 2);      // deleting twice is idempotent
  // the tombstone is delivered to other devices
  const p = await d.pull(A); assert.equal(p.rows[0].deleted, true);
});

test('seq is strictly increasing per user and pull pages in order without gaps', async () => {
  const d = await makeDb();
  for (let i = 0; i < 7; i++) await d.push(A, [put('match', 'm' + i, { i })]);
  await d.push(B, [put('match', 'bx', { i: 0 })]);
  let cursor = 0, seen = [], pages = 0;
  for (;;) { const p = await d.pull(A, cursor, 3); pages++; p.rows.forEach(r => seen.push(r.seq)); if (p.rows.length) cursor = p.rows[p.rows.length - 1].seq; if (!p.more) break; }
  assert.deepEqual(seen, [1, 2, 3, 4, 5, 6, 7]); assert.equal(pages, 3);
  await d.push(A, [put('match', 'm2', { i: 'edited' }, 1)]);                       // an edit moves the row to the end of the feed
  const tail = await d.pull(A, 7); assert.equal(tail.rows.length, 1); assert.equal(tail.rows[0].id, 'm2'); assert.equal(tail.rows[0].seq, 8);
  assert.equal((await d.pull(B)).rows[0].seq, 1);                                  // B's counter is independent
});

test('validation and quotas: bad kind/id/op, oversize record, batch size, row cap', async () => {
  const d = await makeDb();
  await rejects(d.push(A, [put('evil', 'x', { a: 1 })]), /bad kind/);
  await rejects(d.push(A, [put('team', 'has space', { a: 1 })]), /bad id/);
  await rejects(d.push(A, [put('team', "x'; drop table sync_records;--", { a: 1 })]), /bad id/);
  await rejects(d.push(A, [{ kind: 'team', id: 'x', op: 'merge', base_rev: 0, data: {} }]), /bad op/);
  await rejects(d.push(A, [put('team', 'x', 'not-an-object')]), /object/);
  await rejects(d.push(A, [put('team', 'big', { blob: 'x'.repeat(262144) })]), /too large/);
  await rejects(d.push(A, Array.from({ length: 101 }, (_, i) => put('match', 'm' + i, { i }))), /too many/);
  assert.equal((await d.sql(`select count(*)::int n from public.sync_records`)).rows[0].n, 0, 'a rejected call writes nothing');
  await d.sql(`insert into public.sync_records (user_id, kind, id, data, seq) select '${A}', 'match', 'f' || g, '{"a":1}', g from generate_series(1, 5000) g`);
  await rejects(d.push(A, [put('match', 'one-too-many', { a: 1 })]), /limit reached/);
  const ok = await d.push(B, [put('match', 'fine', { a: 1 })]); assert.equal(ok.applied.length, 1, 'one user\'s quota never affects another');
});

test('delete-all erases the caller\'s rows, bumps the epoch, keeps seq monotonic and blocks stale devices', async () => {
  const d = await makeDb();
  const first = await d.push(A, [put('team', 't1', { name: 'Reds' }), put('match', 'm1', { a: 1 })]); assert.equal(first.epoch, 1);
  await d.push(B, [put('team', 'b1', { name: 'Bs' })]);
  const w = await d.wipe(A); assert.equal(w.deleted, 2); assert.equal(w.epoch, 2);
  assert.equal((await d.pull(A)).rows.length, 0);
  assert.equal((await d.pull(B)).rows.length, 1, 'only the caller\'s data is removed');
  const stale = await d.push(A, [put('team', 't1', { name: 'Reds' })], 1);                   // other device, still on epoch 1
  assert.equal(stale.epoch_mismatch, true); assert.equal(stale.epoch, 2);
  assert.equal((await d.pull(A)).rows.length, 0, 'the stale device could not silently re-upload');
  const re = await d.push(A, [put('team', 't1', { name: 'Reds' })], 2); assert.equal(re.applied[0].seq, 3, 'seq continued from 2, never reset');
});

test('ACCOUNT DELETION: deleting the auth user cascades to every synced row and the sync state', async () => {
  const d = await makeDb();
  await d.push(A, [put('team', 't1', { name: 'Reds' }), put('match', 'm1', { a: 1 }), del('match', 'gone', 0)]);
  await d.push(B, [put('team', 'b1', { name: 'Bs' })]);
  await d.sql(`delete from auth.users where id = '${A}'`);
  assert.equal((await d.sql(`select count(*)::int n from public.sync_records where user_id = '${A}'`)).rows[0].n, 0);
  assert.equal((await d.sql(`select count(*)::int n from public.sync_state where user_id = '${A}'`)).rows[0].n, 0);
  assert.equal((await d.sql(`select count(*)::int n from public.sync_records where user_id = '${B}'`)).rows[0].n, 1, 'other users keep their data');
});

test('a batch is applied with per-record conflict reporting (others in the batch still apply)', async () => {
  const d = await makeDb();
  await d.push(A, [put('team', 't1', { name: 'v1' })]);
  await d.push(A, [put('team', 't1', { name: 'v2' }, 1)]);
  const r = await d.push(A, [put('team', 't1', { name: 'stale' }, 1), put('match', 'm1', { ok: true })]);
  assert.equal(r.conflicts.length, 1); assert.equal(r.applied.length, 1); assert.equal(r.applied[0].id, 'm1');
});

test('EPOCH IS REQUIRED: a push with no epoch (a client that never pulled) is refused and writes nothing; a wrong epoch is told to stop', async () => {
  const d = await makeDb();
  await rejects(d.push(A, [put('team', 't1', { a: 1 })], null), /epoch required/);
  assert.equal((await d.sql(`select count(*)::int n from public.sync_records`)).rows[0].n, 0);
  const ok = await d.push(A, [put('team', 't1', { a: 1 })]); assert.equal(ok.applied.length, 1, 'a client that pulled (knows the epoch) can write');
  await d.wipe(A);
  await rejects(d.push(A, [put('team', 't2', { a: 1 })], null), /epoch required/);   // the wipe cannot be undone by an unaware client
  const stale = await d.push(A, [put('team', 't2', { a: 1 })], 1); assert.equal(stale.epoch_mismatch, true); assert.equal((await d.sql(`select count(*)::int n from public.sync_records`)).rows[0].n, 0);
});

test('5 MB PER USER: the cap is enforced per user, in bytes, and one user reaching it never affects another', async () => {
  const d = await makeDb();
  const chunk = i => put('match', 'big' + i, { blob: 'x'.repeat(200000) });          // ~200 KB each, under the 256 KB record limit
  for (let i = 0; i < 25; i++) await d.push(A, [chunk(i)]);                           // ≈ 5.0 MB
  await rejects(d.push(A, Array.from({ length: 5 }, (_, i) => chunk(100 + i))), /limit reached/);
  const total = (await d.sql(`select coalesce(sum(octet_length(data::text)),0)::bigint n from public.sync_records where user_id = '${A}'`)).rows[0].n;
  assert.ok(Number(total) <= 5242880, 'never above 5 MB: ' + total);
  const b = await d.push(B, [chunk(0)]); assert.equal(b.applied.length, 1, 'B is unaffected');
  const del1 = await d.push(A, [del('match', 'big0', 1)]); assert.equal(del1.applied.length, 1, 'a user at the cap can still delete to make room');
});
