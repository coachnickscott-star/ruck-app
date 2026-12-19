// Clubs, teams, reusable team sheets, default team, opponents, club suggestions, import parsing/review (pure logic) + storage/sync compatibility.
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../www/js/teams.js');
const SQUAD = require('../www/js/squad.js');
const util = require('../www/js/util.js');
const sync = require('../www/js/sync.js');
const { createStore } = require('../www/js/storage.js');

const sq = (n, p = 'P') => Array.from({ length: n }, (_, i) => ({ num: i + 1, name: p + (i + 1) }));
const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), _m: m }; };

test('a team that only has the OLD single squad shows one virtual sheet; using it promotes it to a real sheet without losing anything', () => {
  const t = { id: 't1', name: 'Reds', squad: sq(15), kickers: [{ num: 10, name: 'P10' }] };
  const list = T.sheetsOf(t); assert.equal(list.length, 1); assert.equal(list[0].id, T.LEGACY_ID); assert.equal(list[0].squad.length, 15);
  const s = T.touchSheet(t, T.LEGACY_ID, 1000); assert.ok(s.id !== T.LEGACY_ID); assert.equal(t.sheets.length, 1); assert.equal(t.sheets[0].usedAt, 1000); assert.equal(t.squad.length, 15);
  assert.deepEqual(T.sheetsOf({ id: 'x', name: 'Empty', squad: [], kickers: [] }), []);
});
test('most recently USED or SAVED sheet is offered first', () => {
  const t = { id: 't', name: 'Reds', squad: [], kickers: [] };
  const a = T.saveSheet(t, { name: 'Week 1', squad: sq(15) }, 1000), b = T.saveSheet(t, { name: 'Week 2', squad: sq(15, 'Q') }, 2000);
  assert.equal(T.latestSheet(t).id, b.id); T.touchSheet(t, a.id, 3000); assert.equal(T.latestSheet(t).id, a.id, 'using Week 1 makes it the latest');
  T.saveSheet(t, { id: b.id, name: 'Week 2', squad: sq(14, 'Q') }, 4000); assert.equal(T.latestSheet(t).id, b.id, 'editing Week 2 makes it the latest');
});
test('save / edit / duplicate / delete sheets keep the team\'s current squad in step and respect the limit', () => {
  const t = { id: 't', name: 'Reds', squad: [], kickers: [] };
  const a = T.saveSheet(t, { name: 'First XV', squad: sq(15), kickers: [{ num: 10, name: 'P10' }] }, 1000);
  assert.deepEqual(t.squad, sq(15)); assert.deepEqual(t.kickers, [{ num: 10, name: 'P10' }]);
  const c1 = T.duplicateSheet(t, a.id, 2000), c2 = T.duplicateSheet(t, a.id, 3000);
  assert.equal(c1.name, 'First XV (copy)'); assert.equal(c2.name, 'First XV (copy 2)'); assert.notEqual(c1.id, a.id);
  c1.squad[0].name = 'Changed'; assert.equal(a.squad[0].name, 'P1', 'a copy is independent');
  T.saveSheet(t, { id: a.id, name: 'First XV', squad: sq(15, 'Z') }, 4000); assert.equal(t.squad[0].name, 'Z1');
  assert.equal(T.deleteSheet(t, a.id), true); assert.equal(t.sheets.length, 2); assert.ok(t.squad.length > 0, 'squad follows the latest remaining sheet');
  for (let i = 0; i < 30; i++) T.saveSheet(t, { name: 'S' + i, squad: [] }, 5000 + i);
  assert.equal(t.sheets.length, T.MAX_SHEETS); assert.equal(T.saveSheet(t, { name: 'one more', squad: [] }, 9000).error, 'limit'); assert.equal(T.duplicateSheet(t, t.sheets[0].id, 9000).error, 'limit');
});
test('default team: the flagged one, else the only team, else none; only one can be default', () => {
  const ts = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }];
  assert.equal(T.defaultTeam(ts), null); assert.equal(T.defaultTeam([ts[0]]).id, 'a');
  assert.deepEqual(T.setDefault(ts, 'b'), ['b']); assert.equal(T.defaultTeam(ts).id, 'b');
  assert.deepEqual(T.setDefault(ts, 'a').sort(), ['a', 'b']); assert.equal(ts.filter(t => t.isDefault).length, 1); assert.equal(T.defaultTeam(ts).id, 'a');
});
test('previous opponents: most recent first, de-duplicated (case/space insensitive), never your own teams', () => {
  const hist = [{ opp: 'Henley', savedAt: '2026-01-02' }, { opp: 'henley ', savedAt: '2026-01-01' }, { opp: 'Reds', savedAt: '2026-01-05' }, { opp: 'Marlow', savedAt: '2026-01-03' }, { opp: '', savedAt: '2026-01-04' }];
  assert.deepEqual(T.recentOpponents(hist, [{ name: 'Reds' }]), ['Marlow', 'Henley']); assert.deepEqual(T.recentOpponents(hist, [], 2), ['Reds', 'Marlow']);
});
test('club suggestions work OFFLINE from own clubs/teams, previous opponents and cached search results; online results are added after, without duplicates', () => {
  const src = { teams: [{ name: 'Reading II', club: 'Reading RFC' }], opponents: ['Redruth RFC', 'Henley'], cache: ['Reigate Priory', 'Reading Abbey'] };
  assert.deepEqual(T.suggest('rea', src), ['Reading RFC', 'Reading II', 'Reading Abbey']);
  assert.deepEqual(T.suggest('red', src), ['Redruth RFC'], 'prefix matches first, then contains');
  assert.deepEqual(T.suggest('ruth', src), ['Redruth RFC']); assert.deepEqual(T.suggest('r', src), [], 'needs two characters');
  assert.deepEqual(T.suggest('rea', Object.assign({ remote: ['READING RFC', 'Reading Blue Coat'] }, src)), ['Reading RFC', 'Reading II', 'Reading Abbey', 'Reading Blue Coat']);
  assert.equal(T.suggest('re', Object.assign({ remote: Array.from({ length: 20 }, (_, i) => 'Re' + i) }, src)).length, 8, 'capped');
});
test('teams are grouped by club (several teams per club); teams without a club stand alone', () => {
  const g = T.groupByClub([{ id: '1', name: '1st XV', club: 'Reading RFC' }, { id: '2', name: 'Solo' }, { id: '3', name: 'U14', club: 'reading rfc' }]);
  assert.deepEqual(g.map(x => [x.club, x.teams.map(t => t.id)]), [['Reading RFC', ['1', '3']], ['Solo', ['2']]]);
});

// ── import ──
test('import parser (audit): common sheet layouts, captains, bench, surname-first, tabs; a two-team sheet reads only the FIRST team and says so', () => {
  const names = r => r.players.map(p => p.num + ':' + p.name);
  assert.deepEqual(names(SQUAD.parseSquadDetailed("1. Tom Smith\n2. Jack O'Brien (C)\n3 Ben-Lee Jones\n15) Will Taylor\nReplacements\n16 Sam Hill\n17 Joe Bloggs")), ['1:Tom Smith', "2:Jack O'Brien", '3:Ben-Lee Jones', '15:Will Taylor', '16:Sam Hill', '17:Joe Bloggs']);
  const sn = SQUAD.parseSquadDetailed('1 Smith, Tom\n2 Jones, Ben'); assert.deepEqual(names(sn), ['1:Tom Smith', '2:Ben Jones']); assert.ok(sn.warnings.some(w => /Surname, Forename/.test(w)));
  assert.deepEqual(names(SQUAD.parseSquadDetailed('1\tTom Smith\n2\tJack Jones\nSubs: Sam Hill, Joe Bloggs')), ['1:Tom Smith', '2:Jack Jones', '16:Sam Hill', '17:Joe Bloggs']);
  const two = SQUAD.parseSquadDetailed('Home\n1 Tom Smith\n2 Jack Jones\nAway Team\n1 Dan Roe\n2 Pat Kay'); assert.deepEqual(names(two), ['1:Tom Smith', '2:Jack Jones']); assert.ok(two.warnings.some(w => /second \(away\) team/.test(w)));
  const inline = SQUAD.parseSquadDetailed('1 Tom Smith   Away: Henley\n1 Dan Roe'); assert.deepEqual(names(inline), ['1:Tom Smith']);
  assert.deepEqual(SQUAD.parseSquad('nothing useful here\n2026 season'), []); assert.deepEqual(SQUAD.parseSquad('24 Too High\n0 Zero'), [], 'only shirt numbers 1–23');
  assert.ok(SQUAD.parseSquad('<script>alert(1)</script> 1 Tom\n2 <b>Bob</b>').every(p => !/[<>]/.test(p.name)), 'markup never survives parsing');
});
test('import review model: flags bad numbers, duplicates, names that replace existing players; nothing is pre-selected that would be wrong', () => {
  const rows = T.reviewImport([{ num: 1, name: 'Tom Smith' }, { num: 1, name: 'Dup One' }, { num: 30, name: 'Far Number' }, { num: 2, name: 'New Name' }, { num: 3, name: 'X' }], [{ num: 2, name: 'Old Name' }, { num: 1, name: 'Tom Smith' }]);
  assert.deepEqual(rows.map(r => [r.num, r.include, r.flags.join('+')]), [[1, true, ''], [1, false, 'duplicate+replaces'], [30, false, 'number'], [2, true, 'replaces'], [3, false, 'name']]);
});

// ── storage / sync compatibility ──
test('LEGACY COMPATIBILITY: a team written by an older version is read back unchanged (no new keys invented); new fields round-trip', () => {
  const ls = mem(), store = createStore(ls); store.init(); store.setScope('u1');
  const legacy = { id: 't1', name: 'Reds', league: 'L', squad: [{ num: 1, name: 'Ann' }], kickers: [{ num: 1, name: 'Ann' }] };
  store.setTeams([legacy]); assert.deepEqual(store.getTeams(), [legacy]);
  const rich = { id: 't2', name: 'Reading II', league: '', club: 'Reading RFC', isDefault: true, squad: sq(3), kickers: [], sheets: [{ id: 's1', name: 'Week 1', squad: sq(3), kickers: [], updatedAt: 5, usedAt: 9 }] };
  store.setTeams([legacy, rich]); const back = store.getTeams(); assert.deepEqual(back[1], rich); assert.deepEqual(back[0], legacy);
  assert.deepEqual(store.getTeams()[1].sheets[0], rich.sheets[0]);
});
test('hostile / corrupt sheet data is normalised: ids sanitised, names bounded, at most 20 sheets, junk dropped', () => {
  const store = createStore(mem()); store.init(); store.setScope('u1');
  store.setTeams([{ id: 't1', name: 'Reds', club: '  X'.repeat(40), sheets: [null, 5, { id: '<b>x"', name: 'N'.repeat(100), squad: [{ num: 'a' }, { num: 3, name: 'Ok' }] }].concat(Array.from({ length: 30 }, (_, i) => ({ id: 'z' + i, name: 'n', squad: [] }))) }]);
  const t = store.getTeams()[0]; assert.ok(t.club.length <= 40); assert.ok(t.sheets.length <= 20); assert.equal(t.sheets[0].id, 'bx'); assert.equal(t.sheets[0].name.length, 40); assert.deepEqual(t.sheets[0].squad, [{ num: 3, name: 'Ok' }]);
});
test('cloud backup with player names OFF strips names from reusable sheets too (children\'s names never leave the phone)', () => {
  const t = { id: 't', name: 'Reds', club: 'Reading RFC', squad: sq(2), kickers: [{ num: 1, name: 'P1' }], sheets: [{ id: 's', name: 'Wk1', squad: sq(2), kickers: [{ num: 1, name: 'P1' }], updatedAt: 1, usedAt: 0 }] };
  const out = sync.stripNames('team', t); assert.ok(!/P1|P2/.test(JSON.stringify(out)), JSON.stringify(out)); assert.equal(out.club, 'Reading RFC'); assert.deepEqual(out.sheets[0].squad.map(p => p.num), [1, 2]); assert.equal(t.sheets[0].squad[0].name, 'P1', 'local data untouched');
});
test('club-name cache: device-wide, de-duplicated, bounded; works with no account', () => {
  const store = createStore(mem()); store.init(); assert.deepEqual(store.getClubCache(), []);
  store.addClubCache(['Reading RFC', 'reading rfc', 'Henley RFC', '']); assert.deepEqual(store.getClubCache(), ['Henley RFC', 'Reading RFC']);
  store.addClubCache(Array.from({ length: 400 }, (_, i) => 'Club ' + i)); assert.equal(store.getClubCache().length, 300);
});
test('a finished match keeps its OWN copy of the players, and records which sheet was used', () => {
  const E = require('../www/js/engine.js'), t = { id: 't', name: 'Reds', squad: [], kickers: [] };
  const sh = T.saveSheet(t, { name: 'Week 1', squad: sq(15), kickers: [{ num: 10, name: 'P10' }] }, 1000);
  const m = E.create({ myTeam: 'Reds', opp: 'Blues', halfMins: 40, ycMins: 10, dir: 'up', mySquad: JSON.parse(JSON.stringify(sh.squad)), myKickers: JSON.parse(JSON.stringify(sh.kickers)), oppSquad: [], oppKickers: [] }, 5000);
  m.mySheet = { id: sh.id, name: sh.name }; E.start(m, 5000); E.endMatch(m, 6000);
  const rec = E.toHistoryRecord(m, 7000);
  T.saveSheet(t, { id: sh.id, name: 'Week 1', squad: sq(15, 'LATER'), kickers: [] }, 8000); T.deleteSheet(t, sh.id);
  assert.equal(rec.mySquad[0].name, 'P1', 'history is independent of later sheet edits and deletion'); assert.deepEqual(rec.myKickers, [{ num: 10, name: 'P10' }]); assert.deepEqual(rec.mySheet, { id: sh.id, name: 'Week 1' });
  const store = createStore(mem()); store.init(); store.setScope('u1'); store.addMatch(rec); assert.equal(store.getHistory()[0].mySquad[0].name, 'P1'); assert.equal(store.getHistory()[0].mySheet.name, 'Week 1');
});
