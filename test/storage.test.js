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
// Permanent data is per account: these tests act as account 'u1'. Data migrated from earlier versions sits in the unowned device pool until an account claims it.
const mk = (ls, o) => { const st = S.createStore(ls, o); st.setScope('u1'); return st; };
const claim = st => { const r = st.claimPool('u1'); assert.ok(r.ok, 'claim'); return st; };
const legacyTeams = [{ id: 'abc123', name: 'Reading II', league: 'Reg 2', squad: [{ num: 1, name: 'A' }] }]; // no kickers key
const legacyHist = Array.from({ length: 30 }, (_, i) => ({ myTeam: 'R', opp: 'O' + i, scFor: i, scAg: 1, date: '1/1/2026', evs: [{ type: 'try', side: 'ag', ts: 1000, pts: 5 }] }));

test('migration copies legacy data to v3 and NEVER touches legacy keys', () => {
  const ls = new MemLS({ rk_teams2: J(legacyTeams), rk_hist2: J(legacyHist), rk_settings2: J({ dir: 'down', half: '30' }), rk_user2: J('coach@example.com') });
  const before = JSON.stringify([...ls.m.entries()]);
  const st = mk(ls); const rep = st.init(); claim(st);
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
  const ls = new MemLS({ rk_teams2: J(legacyTeams) }); const st = mk(ls); st.init(); claim(st);
  st.setTeams([...st.getTeams(), { name: 'New side', squad: [] }]);
  mk(ls).init();
  assert.equal(st.getTeams().length, 2);
});
test('fresh install (no legacy data) initialises cleanly', () => {
  const st = mk(new MemLS()); const rep = st.init();
  assert.equal(rep.migrated, false); assert.deepEqual(st.getTeams(), []); assert.deepEqual(st.getHistory(), []); assert.equal(st.getActiveMatch(), null);
  assert.equal(st.getAccount(), null, 'no account record until someone signs in (the sign-in gate is shown)');
});
test('history is not truncated at 30 and is de-duplicated by id', () => {
  const st = mk(new MemLS()); st.init();
  for (let i = 0; i < 75; i++) st.addMatch({ id: 'm' + i, myTeam: 'A', opp: 'B', scFor: 1, scAg: 0, evs: [] });
  assert.equal(st.getHistory().length, 75);
  assert.equal(st.addMatch({ id: 'm5', myTeam: 'A', opp: 'B', scFor: 9, scAg: 0, evs: [] }).duplicate, true);
  assert.equal(st.getHistory().length, 75); assert.equal(st.getHistory().find(m => m.id === 'm5').scFor, 1);
  assert.equal(st.deleteMatch('m5').ok, true); assert.equal(st.getHistory().length, 74);
});
test('corrupt JSON is quarantined, not overwritten or thrown', () => {
  const ls = new MemLS({ rk3_meta: J({ schema: 3 }), rk3_teams: '{not json', rk3_hist: '[[[' });
  const st = mk(ls, { now: () => 42 });
  st.poolSummary();   // reads the unowned device pool, where this corrupt data lives
  assert.deepEqual(st.getTeams(), []); assert.deepEqual(st.getHistory(), []);
  assert.equal(ls.getItem('rk_corrupt_rk3_teams_42'), '{not json');
  assert.ok(st.status.warnings.length >= 1);
});
test('quota failure is reported, not swallowed', () => {
  const ls = new MemLS({}, { full: true }); const st = mk(ls);
  const r = st.addMatch({ id: 'x', myTeam: 'A', opp: 'B', evs: [] });
  assert.equal(r.ok, false); assert.equal(r.error, 'quota'); assert.equal(st.status.lastError.error, 'quota');
});
test('legacy in-progress match becomes a PAUSED v2 engine state with cards converted', () => {
  const old = { myTeam: 'R', opp: 'O', scFor: 5, scAg: 0, evs: [{ type: 'try', side: 'for', pts: 5, ts: 600000 }], half: 1, ms: 12 * 60000, running: true,
    halfMins: 40, dir: 'up', kickoffTeam: 'for', ycMins: 10, ycTimers: [{ id: 1, side: 'for', playerNum: 3, playerName: '#3', expiresAtMatchMs: 15 * 60000 }] };
  const st = mk(new MemLS({ rk_match_state: J(old) })); const rep = st.init();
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
  const st = mk(new MemLS({ rk_match_state: J({ _fullTimeMode: true, evs: [], half: 2, ms: 1 }) })); st.init();
  assert.equal(st.getActiveMatch(), null);
});
test('export contains no credentials/session and import merges without deleting', () => {
  const a = mk(new MemLS()); a.init(); a.setTeams([{ id: 't1', name: 'One', squad: [] }]);
  a.addMatch({ id: 'm1', myTeam: 'A', opp: 'B', evs: [] }); a.setAccount('me@example.com');
  const dump = a.exportAll(); assert.ok(!JSON.stringify(dump).includes('me@example.com'));
  const b = mk(new MemLS()); b.init(); b.setTeams([{ id: 't2', name: 'Two', squad: [] }]);
  const r = b.importAll(JSON.parse(JSON.stringify(dump)));
  assert.equal(r.ok, true); assert.equal(b.getTeams().length, 2); assert.equal(b.getHistory().length, 1);
  assert.equal(b.importAll(dump).matchesAdded, 0, 'second import adds nothing');
  assert.equal(b.importAll({ nope: 1 }).ok, false);
});
test('sign-out only clears account identity, never match data', () => {
  const st = mk(new MemLS()); st.init(); st.setAccount('a@b.co'); st.addMatch({ id: 'm', myTeam: 'A', opp: 'B', evs: [] }); st.setTeams([{ name: 'T', squad: [] }]);
  st.setAccount(null); assert.equal(st.getAccount(), null); assert.equal(st.getHistory().length, 1); assert.equal(st.getTeams().length, 1);
});
test('duplicate save protection end-to-end: same finished match saved twice stores once', () => {
  const st = mk(new MemLS()); st.init();
  const m = E.create({ myTeam: 'A', opp: 'B' }, 0); E.start(m, 0); E.endMatch(m, 1000);
  const rec = E.toHistoryRecord(m, 1000);
  st.addMatch(rec); st.addMatch(rec); assert.equal(st.getHistory().length, 1);
});
test('active match round-trips through storage', () => {
  const st = mk(new MemLS()); st.init();
  const m = E.create({ myTeam: 'A', opp: 'B' }, 0); E.start(m, 0); E.addCard(m, { side: 'for', playerNum: 4 }, 1000);
  st.setActiveMatch(m); const back = st.getActiveMatch(); assert.equal(back.cards.length, 1); assert.equal(back.id, m.id);
  st.clearActiveMatch(); assert.equal(st.getActiveMatch(), null);
});

test('account record: identity + verifiedAt only, never credentials; re-sign-in with the same email keeps `since`', () => {
  let t = 1000; const st = mk(new MemLS(), { now: () => t }); st.init();
  assert.deepEqual(st.markVerified(), { ok: false }, 'nothing to verify without an account');
  st.setAccount('a@b.co'); assert.equal(st.getAccount().verifiedAt, null);
  t = 5000; st.markVerified(); assert.equal(st.getAccount().verifiedAt, 5000);
  const since = st.getAccount().since; t = 9000; st.setAccount('a@b.co'); assert.equal(st.getAccount().since, since); assert.equal(st.getAccount().verifiedAt, 5000);
  st.setAccount('other@b.co'); assert.equal(st.getAccount().verifiedAt, null, 'a different account never inherits trust');
  assert.ok(!/pass|token|secret/i.test(JSON.stringify(st.getAccount())));
});
test('sign-out (setAccount(null)) never touches teams, history, settings or fixtures', () => {
  const st = mk(new MemLS()); st.init(); st.setTeams([{ name: 'Reds', squad: [] }]); st.addMatch({ id: 'm1', myTeam: 'A', opp: 'B', scFor: 1, scAg: 0, evs: [] }); st.setSettings({ dir: 'down', half: '35' });
  st.setAccount('a@b.co'); st.setAccount(null);
  assert.equal(st.getAccount(), null); assert.equal(st.getTeams().length, 1); assert.equal(st.getHistory().length, 1); assert.equal(st.getSettings().half, '35');
});
test('eraseAll removes only this app\'s data (current + legacy + quarantine), nothing else', () => {
  const ls = new MemLS({ rk_teams2: J([{ id: 't', name: 'Old', squad: [] }]), rk_hist2: J([]), unrelated: 'keep' }); const st = mk(ls); st.init();
  st.setTeams([{ name: 'Reds', squad: [] }]); st.setAccount('a@b.co'); st.setLastEmail('a@b.co');
  const r = st.eraseAll(); assert.equal(r.ok, true);
  assert.deepEqual([...ls.m.keys()].filter(k => /^rk/.test(k)), []);
  assert.equal(ls.getItem('unrelated'), 'keep'); assert.deepEqual(st.getTeams(), []); assert.equal(st.getAccount(), null);
});
test('upgrade: legacy rk_user2 email becomes the account record without a trust timestamp', () => {
  const st = mk(new MemLS({ rk_user2: J('coach@club.org'), rk_teams2: J([]) })); st.init();
  assert.equal(st.getAccount().email, 'coach@club.org'); assert.equal(st.getAccount().verifiedAt, undefined);
});

// ───────────── account scoping, Quick Match pending save, device pool ─────────────
const rec = (id, extra) => Object.assign({ v: 3, id, savedAt: '2026-12-01T10:00:00Z', myTeam: 'Reds', opp: 'Blues', scFor: 5, scAg: 3, evs: [] }, extra || {});
const team = (id, name) => ({ id, name, league: '', squad: [{ num: 1, name: 'Ann' }], kickers: [] });

test('no account scope: nothing permanent can be read or written (teams, history, fixtures, import)', () => {
  const ls = new MemLS(); const st = S.createStore(ls); st.init();
  assert.equal(st.setTeams([team('t', 'T')]).ok, false); assert.equal(st.addMatch(rec('m')).ok, false); assert.equal(st.setFixtures([{ d: 1 }], 'u').ok, false);
  assert.equal(st.updateMatch(rec('m')).ok, false); assert.equal(st.deleteMatch('m').ok, false); assert.equal(st.setHistory([rec('m')]).ok, false);
  assert.equal(st.importAll({ app: 'RugbyCoach.AI', exportVersion: 1, teams: [team('t', 'T')] }).ok, false);
  assert.deepEqual([st.getTeams(), st.getHistory(), st.getFixtures()], [[], [], []]);
  assert.deepEqual([...ls.m.keys()].filter(k => /^rk3u_|^rk3_(teams|hist|fixtures)/.test(k)), [], 'not one permanent key was written');
});
test('accounts are isolated on one phone: each only sees its own teams and history; switching back restores them; nothing is deleted', () => {
  const ls = new MemLS(); const a = S.createStore(ls); a.init(); a.setScope('user-A'); a.setTeams([team('t1', 'A Team')]); a.addMatch(rec('mA'));
  a.setScope('user-B'); assert.deepEqual([a.getTeams(), a.getHistory()], [[], []]); a.setTeams([team('t1', 'B Team')]); a.addMatch(rec('mB'));
  assert.equal(a.getTeams()[0].name, 'B Team', 'same team id in two accounts does not collide'); assert.equal(a.getHistory()[0].id, 'mB');
  a.setScope('user-A'); assert.equal(a.getTeams()[0].name, 'A Team'); assert.equal(a.getHistory()[0].id, 'mA'); a.setScope(null); assert.deepEqual(a.getTeams(), []);
  assert.ok(ls.getItem('rk3u_user-A_teams') && ls.getItem('rk3u_user-B_teams'));
  assert.equal(a.setScope('../etc/passwd') || a.getScope(), 'etcpasswd', 'user ids are sanitised before they become storage keys');
});
test('pending save: held without an account, never mixed into history, committed to the account that saves it, removed ONLY after the save is verified', () => {
  const ls = new MemLS(); const st = S.createStore(ls); st.init();
  assert.equal(st.setPending(rec('m1', { myTeam: 'Windsor' })).ok, true); assert.equal(st.getPending().rec.myTeam, 'Windsor'); assert.equal(st.getPending().intent, null);
  assert.equal(st.commitPending().ok, false, 'cannot commit without an account'); assert.ok(st.getPending());
  st.setPendingIntent('save'); assert.equal(st.getPending().intent, 'save'); st.setPending(rec('m1', { myTeam: 'Windsor' })); assert.equal(st.getPending().intent, 'save', 'same match keeps its intent');
  st.setScope('user-A'); const r = st.commitPending(); assert.equal(r.ok, true); assert.equal(st.getPending(), null); assert.equal(st.getHistory()[0].myTeam, 'Windsor');
  st.setScope('user-B'); assert.deepEqual(st.getHistory(), [], 'not visible to another account');
  st.setScope('user-A'); st.setPending(rec('m1')); assert.equal(st.commitPending().duplicate, true, 'saving twice stores once'); assert.equal(st.getHistory().length, 1);
});
test('a FAILED save keeps the pending match (storage full), so the user can retry', () => {
  const ls = new MemLS(); const st = S.createStore(ls); st.init(); st.setScope('user-A'); st.setPending(rec('m1'));
  const realSet = ls.setItem.bind(ls); ls.setItem = (k, v) => { if (/_hist$/.test(k)) { const e = new Error('full'); e.name = 'QuotaExceededError'; throw e; } return realSet(k, v); };
  const r = st.commitPending(); assert.equal(r.ok, false); assert.ok(st.getPending(), 'the match is still held'); assert.equal(st.getPending().rec.id, 'm1');
  ls.setItem = realSet; assert.equal(st.commitPending().ok, true); assert.equal(st.getPending(), null);
});
test('device pool: earlier-version data is never deleted, is claimed by ONE account (copied), and cannot be claimed again', () => {
  const ls = new MemLS({ rk_teams2: J([{ id: 't1', name: 'Old Reds', squad: [] }]), rk_hist2: J([{ id: 'm1', myTeam: 'R', opp: 'B', scFor: 1, scAg: 0, evs: [] }]) });
  const st = S.createStore(ls); st.init(); const before = ls.getItem('rk_teams2');
  assert.deepEqual(st.poolSummary(), { teams: 1, matches: 1, fixtures: 0, empty: false, claimedBy: null });
  const r = st.claimPool('user-A'); assert.equal(r.ok, true); assert.equal(r.teamsAdded, 1); assert.equal(st.poolSummary().claimedBy, 'user-A');
  assert.equal(st.claimPool('user-B').ok, false); assert.equal(st.claimPool('user-B').reason, 'claimed'); assert.equal(st.claimPool('user-A').ok, true, 'idempotent for the owner');
  st.setScope('user-A'); assert.equal(st.getTeams().length, 1); st.setScope('user-B'); assert.equal(st.getTeams().length, 0);
  assert.equal(ls.getItem('rk_teams2'), before, 'legacy keys untouched'); assert.ok(ls.getItem('rk3_teams'), 'pool kept');
  st.setScope('user-A'); st.setTeams([team('t9', 'Newer')]); st.claimPool('user-A'); assert.deepEqual(st.getTeams().map(t => t.id).sort(), ['t1', 't9'], 'merge by id: nothing the account already has is overwritten');
});
test('claiming is verified: a full disk leaves the pool unclaimed so it can be retried', () => {
  const ls = new MemLS({ rk_teams2: J([team('t1', 'Old')]) }); const st = S.createStore(ls); st.init();
  const realSet = ls.setItem.bind(ls); ls.setItem = (k) => { if (/^rk3u_/.test(k)) { const e = new Error('full'); e.name = 'QuotaExceededError'; throw e; } return realSet.apply(null, arguments); };
  assert.equal(st.claimPool('user-A').ok, false); assert.equal(st.poolSummary().claimedBy, null);
});
class IterLS extends MemLS { get length() { return this.m.size; } key(i) { return [...this.m.keys()][i] ?? null; } }   // like a real browser: keys can be enumerated
test('erasing ONE account removes its data and the pool it claimed, but not another account or unrelated storage', () => {
  const ls = new IterLS({ rk_teams2: J([team('t1', 'Old')]), unrelated: 'keep' }); const st = S.createStore(ls); st.init(); st.claimPool('user-A');
  st.setScope('user-A'); st.setTeams([team('t1', 'A')]); st.addMatch(rec('mA')); st.setScope('user-B'); st.setTeams([team('t1', 'B')]);
  assert.equal(st.eraseUser('user-A').ok, true);
  st.setScope('user-A'); assert.deepEqual([st.getTeams(), st.getHistory()], [[], []]); st.setScope('user-B'); assert.equal(st.getTeams()[0].name, 'B');
  assert.equal(ls.getItem('rk3_teams'), null); assert.equal(ls.getItem('rk_teams2'), null); assert.equal(ls.getItem('rk3_claim'), null); assert.equal(ls.getItem('unrelated'), 'keep');
  assert.ok(ls.getItem('rk3u_user-B_teams'), 'the other account\'s key is still there');
});
test('after an account is deleted WITHOUT erasing, its data returns to the pool so the next account can claim it', () => {
  const ls = new MemLS(); const st = S.createStore(ls); st.init(); st.setScope('user-A'); st.setTeams([team('t1', 'Mine')]); st.addMatch(rec('mA')); st.claimPool('user-A');
  assert.equal(st.releaseToPool('user-A').ok, true); assert.equal(st.poolSummary().claimedBy, null); assert.equal(st.poolSummary().teams, 1); assert.equal(st.poolSummary().matches, 1);
  assert.equal(st.claimPool('user-B').ok, true); st.setScope('user-B'); assert.equal(st.getTeams()[0].name, 'Mine');
});
test('account record keeps the user id so the scope can be applied synchronously at the next launch', () => {
  const st = S.createStore(new MemLS()); st.init(); st.setAccount('a@b.co', { uid: 'user-A' }); st.markVerified(5); assert.equal(st.getAccount().uid, 'user-A');
  st.setAccount('a@b.co'); assert.equal(st.getAccount().uid, 'user-A', 'kept when the same account is re-saved'); st.setAccount('c@d.co'); assert.equal(st.getAccount().uid, undefined, 'a different account never inherits it');
});
