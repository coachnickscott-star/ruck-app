const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../www/js/storage.js');
const E = require('../www/js/engine.js');

class MemLS {
  constructor(init = {}, opts = {}) { this.m = new Map(Object.entries(init)); this.opts = opts; }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { if (this.opts.full) { const e = new Error('full'); e.name = 'QuotaExceededError'; throw e; } this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
}
const J = (o) => JSON.stringify(o);
const legacyTeams = [{ id: 'abc123', name: 'Reading II', league: 'Reg 2', squad: [{ num: 1, name: 'A' }] }]; // no kickers key
const legacyHist = Array.from({ length: 30 }, (_, i) => ({ myTeam: 'R', opp: 'O' + i, scFor: i, scAg: 1, date: '1/1/2026', evs: [{ type: 'try', side: 'ag', ts: 1000, pts: 5 }] }));

test('migration copies legacy data to v3 and NEVER touches legacy keys', () => {
  const ls = new MemLS({ rk_teams2: J(legacyTeams), rk_hist2: J(legacyHist), rk_settings2: J({ dir: 'down', half: '30' }), rk_user2: J('coach@example.com') });
  const before = JSON.stringify([...ls.m.entries()]);
  const st = S.createStore(ls); const rep = st.init();
  assert.equal(rep.migrated, true); assert.equal(rep.teams, 1); assert.equal(rep.matches, 30);
  for (const k of ['rk_teams2', 'rk_hist2', 'rk_settings2', 'rk_user2']) assert.equal(ls.getItem(k), JSON.parse(before).find(e => e[0] === k)[1], k + ' unchanged');
  assert.equal(st.getTeams()[0].kickers.length, 0, 'missing kickers array is normalised');
  assert.equal(st.getSettings().dir, 'down');
  assert.equal(st.getHistory()[0].evs[0].side, 'against', 'legacy ag → against');
  assert.ok(st.getHistory().every(m => m.id), 'every legacy match gets a unique id');
  assert.equal(new Set(st.getHistory().map(m => m.id)).size, 30);
  assert.equal(st.getAccount().email, 'coach@example.com');
});
test('migration is idempotent and does not overwrite later edits', () => {
  const ls = new MemLS({ rk_teams2: J(legacyTeams) }); const st = S.createStore(ls); st.init();
  st.setTeams([...st.getTeams(), { name: 'New side', squad: [] }]);
  S.createStore(ls).init();
  assert.equal(st.getTeams().length, 2);
});
test('fresh install (no legacy data) initialises cleanly', () => {
  const st = S.createStore(new MemLS()); const rep = st.init();
  assert.equal(rep.migrated, false); assert.deepEqual(st.getTeams(), []); assert.deepEqual(st.getHistory(), []); assert.equal(st.getActiveMatch(), null);
  assert.equal(st.getAccount(), null, 'no account record until someone signs in (the sign-in gate is shown)');
});
test('history is not truncated at 30 and is de-duplicated by id', () => {
  const st = S.createStore(new MemLS()); st.init();
  for (let i = 0; i < 75; i++) st.addMatch({ id: 'm' + i, myTeam: 'A', opp: 'B', scFor: 1, scAg: 0, evs: [] });
  assert.equal(st.getHistory().length, 75);
  assert.equal(st.addMatch({ id: 'm5', myTeam: 'A', opp: 'B', scFor: 9, scAg: 0, evs: [] }).duplicate, true);
  assert.equal(st.getHistory().length, 75); assert.equal(st.getHistory().find(m => m.id === 'm5').scFor, 1);
  assert.equal(st.deleteMatch('m5').ok, true); assert.equal(st.getHistory().length, 74);
});
test('corrupt JSON is quarantined, not overwritten or thrown', () => {
  const ls = new MemLS({ rk3_meta: J({ schema: 3 }), rk3_teams: '{not json', rk3_hist: '[[[' });
  const st = S.createStore(ls, { now: () => 42 });
  assert.deepEqual(st.getTeams(), []); assert.deepEqual(st.getHistory(), []);
  assert.equal(ls.getItem('rk_corrupt_rk3_teams_42'), '{not json');
  assert.ok(st.status.warnings.length >= 1);
});
test('quota failure is reported, not swallowed', () => {
  const ls = new MemLS({}, { full: true }); const st = S.createStore(ls);
  const r = st.addMatch({ id: 'x', myTeam: 'A', opp: 'B', evs: [] });
  assert.equal(r.ok, false); assert.equal(r.error, 'quota'); assert.equal(st.status.lastError.error, 'quota');
});
test('legacy in-progress match becomes a PAUSED v2 engine state with cards converted', () => {
  const old = { myTeam: 'R', opp: 'O', scFor: 5, scAg: 0, evs: [{ type: 'try', side: 'for', pts: 5, ts: 600000 }], half: 1, ms: 12 * 60000, running: true,
    halfMins: 40, dir: 'up', kickoffTeam: 'for', ycMins: 10, ycTimers: [{ id: 1, side: 'for', playerNum: 3, playerName: '#3', expiresAtMatchMs: 15 * 60000 }] };
  const st = S.createStore(new MemLS({ rk_match_state: J(old) })); const rep = st.init();
  assert.equal(rep.matchInProgress, true);
  const m = st.getActiveMatch(); assert.equal(m.phase, 'paused'); assert.equal(E.played(m, 0), 12 * 60000);
  assert.equal(E.cardRemainingMs(m, m.cards[0], 0), 3 * 60000);
  assert.equal(E.score(m).for, 5);
});
test('legacy half-time snapshot (count-up) restores as half-time', () => {
  const old = { myTeam: 'R', opp: 'O', evs: [], half: 2, ms: 40 * 60000, running: false, halfMins: 40, dir: 'up', ycTimers: [] };
  const m = S.fromLegacyMatch(old, 0); assert.equal(m.phase, 'halftime'); assert.equal(m.half, 2);
});
test('legacy finished match is not resurrected', () => {
  const st = S.createStore(new MemLS({ rk_match_state: J({ _fullTimeMode: true, evs: [], half: 2, ms: 1 }) })); st.init();
  assert.equal(st.getActiveMatch(), null);
});
test('export contains no credentials/session and import merges without deleting', () => {
  const a = S.createStore(new MemLS()); a.init(); a.setTeams([{ id: 't1', name: 'One', squad: [] }]);
  a.addMatch({ id: 'm1', myTeam: 'A', opp: 'B', evs: [] }); a.setAccount('me@example.com');
  const dump = a.exportAll(); assert.ok(!JSON.stringify(dump).includes('me@example.com'));
  const b = S.createStore(new MemLS()); b.init(); b.setTeams([{ id: 't2', name: 'Two', squad: [] }]);
  const r = b.importAll(JSON.parse(JSON.stringify(dump)));
  assert.equal(r.ok, true); assert.equal(b.getTeams().length, 2); assert.equal(b.getHistory().length, 1);
  assert.equal(b.importAll(dump).matchesAdded, 0, 'second import adds nothing');
  assert.equal(b.importAll({ nope: 1 }).ok, false);
});
test('sign-out only clears account identity, never match data', () => {
  const st = S.createStore(new MemLS()); st.init(); st.setAccount('a@b.co'); st.addMatch({ id: 'm', myTeam: 'A', opp: 'B', evs: [] }); st.setTeams([{ name: 'T', squad: [] }]);
  st.setAccount(null); assert.equal(st.getAccount(), null); assert.equal(st.getHistory().length, 1); assert.equal(st.getTeams().length, 1);
});
test('duplicate save protection end-to-end: same finished match saved twice stores once', () => {
  const st = S.createStore(new MemLS()); st.init();
  const m = E.create({ myTeam: 'A', opp: 'B' }, 0); E.start(m, 0); E.endMatch(m, 1000);
  const rec = E.toHistoryRecord(m, 1000);
  st.addMatch(rec); st.addMatch(rec); assert.equal(st.getHistory().length, 1);
});
test('active match round-trips through storage', () => {
  const st = S.createStore(new MemLS()); st.init();
  const m = E.create({ myTeam: 'A', opp: 'B' }, 0); E.start(m, 0); E.addCard(m, { side: 'for', playerNum: 4 }, 1000);
  st.setActiveMatch(m); const back = st.getActiveMatch(); assert.equal(back.cards.length, 1); assert.equal(back.id, m.id);
  st.clearActiveMatch(); assert.equal(st.getActiveMatch(), null);
});

test('account record: identity + verifiedAt only, never credentials; re-sign-in with the same email keeps `since`', () => {
  let t = 1000; const st = S.createStore(new MemLS(), { now: () => t }); st.init();
  assert.deepEqual(st.markVerified(), { ok: false }, 'nothing to verify without an account');
  st.setAccount('a@b.co'); assert.equal(st.getAccount().verifiedAt, null);
  t = 5000; st.markVerified(); assert.equal(st.getAccount().verifiedAt, 5000);
  const since = st.getAccount().since; t = 9000; st.setAccount('a@b.co'); assert.equal(st.getAccount().since, since); assert.equal(st.getAccount().verifiedAt, 5000);
  st.setAccount('other@b.co'); assert.equal(st.getAccount().verifiedAt, null, 'a different account never inherits trust');
  assert.ok(!/pass|token|secret/i.test(JSON.stringify(st.getAccount())));
});
test('sign-out (setAccount(null)) never touches teams, history, settings or fixtures', () => {
  const st = S.createStore(new MemLS()); st.init(); st.setTeams([{ name: 'Reds', squad: [] }]); st.addMatch({ id: 'm1', myTeam: 'A', opp: 'B', scFor: 1, scAg: 0, evs: [] }); st.setSettings({ dir: 'down', half: '35' });
  st.setAccount('a@b.co'); st.setAccount(null);
  assert.equal(st.getAccount(), null); assert.equal(st.getTeams().length, 1); assert.equal(st.getHistory().length, 1); assert.equal(st.getSettings().half, '35');
});
test('eraseAll removes only this app\'s data (current + legacy + quarantine), nothing else', () => {
  const ls = new MemLS({ rk_teams2: J([{ id: 't', name: 'Old', squad: [] }]), rk_hist2: J([]), unrelated: 'keep' }); const st = S.createStore(ls); st.init();
  st.setTeams([{ name: 'Reds', squad: [] }]); st.setAccount('a@b.co'); st.setLastEmail('a@b.co');
  const r = st.eraseAll(); assert.equal(r.ok, true);
  assert.deepEqual([...ls.m.keys()].filter(k => /^rk/.test(k)), []);
  assert.equal(ls.getItem('unrelated'), 'keep'); assert.deepEqual(st.getTeams(), []); assert.equal(st.getAccount(), null);
});
test('upgrade: legacy rk_user2 email becomes the account record without a trust timestamp', () => {
  const st = S.createStore(new MemLS({ rk_user2: J('coach@club.org'), rk_teams2: J([]) })); st.init();
  assert.equal(st.getAccount().email, 'coach@club.org'); assert.equal(st.getAccount().verifiedAt, undefined);
});
