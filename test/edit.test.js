// Editing recorded events: the score, statistics and timeline must stay consistent after any correction.
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../www/js/engine.js');
const T0 = 1_700_000_000_000, MIN = 60000;
const squad = [{ num: 1, name: 'Ann' }, { num: 4, name: 'Bea' }, { num: 9, name: 'Cat' }, { num: 10, name: 'Dee' }];
const opp = [{ num: 2, name: 'Eve' }, { num: 7, name: 'Fay' }];
function mk() { const m = E.create({ myTeam: 'Reds', opp: 'Blues', mySquad: squad, oppSquad: opp, ycMins: 10 }, T0); E.start(m, T0); return m; }
const at = (m, mins) => T0 + mins * MIN;
function tryWithConv(m, mins, side, scorer, outcome, kicker) {
  const r = E.recordTry(m, { side, scorer }, at(m, mins)); if (outcome) E.resolveConversion(m, r.event.id, outcome, kicker, at(m, mins));
  return r.event;
}
const sc = m => E.score(m);
/** Invariants that must hold after every edit. */
function check(m) {
  const s = sc(m); let f = 0, a = 0;
  m.evs.forEach(e => { if (e.side === 'for') f += E.POINTS[e.type] || 0; else if (e.side === 'against') a += E.POINTS[e.type] || 0; assert.equal(e.pts, E.POINTS[e.type] || 0, 'pts match type ' + e.type); });
  assert.deepEqual(s, { for: f, against: a });
  m.evs.filter(e => e.forTry).forEach(c => { const t = m.evs.find(e => e.id === c.forTry); assert.ok(t && t.type === 'try', 'conversion has a try'); assert.equal(c.side, t.side); assert.equal(c.ts, t.ts); assert.equal(m.evs.indexOf(c), m.evs.indexOf(t) + 1, 'conversion directly after its try'); });
  m.evs.filter(e => e.type === 'try' && (e.conv === 'made' || e.conv === 'missed')).forEach(t => assert.ok(m.evs.some(c => c.forTry === t.id), 'resolved try has a conversion event'));
  assert.equal(new Set(m.evs.map(e => e.id)).size, m.evs.length, 'unique ids');
  for (let i = 1; i < m.evs.length; i++) { const p = m.evs[i - 1], c = m.evs[i]; assert.ok((p.half || 1) < (c.half || 1) || p.ts <= c.ts, 'timeline in match order'); }
}

test('edit team: score moves, the conversion moves with its try, the player is cleared unless supplied', () => {
  const m = mk(); const t = tryWithConv(m, 3, 'for', 4, 'made', 10); assert.deepEqual(sc(m), { for: 7, against: 0 });
  const r = E.editEvent(m, t.id, { side: 'against' }, at(m, 5)); assert.ok(r.ok);
  assert.deepEqual(sc(m), { for: 0, against: 7 }); assert.equal(t.scorer, null); assert.equal(m.evs.find(e => e.forTry === t.id).kicker, null); check(m);
  E.editEvent(m, t.id, { player: 7, kicker: 2 }, at(m, 5)); assert.equal(t.scorerName, 'Fay'); assert.equal(m.evs.find(e => e.forTry === t.id).kickerName, 'Eve'); check(m);
});
test('edit scorer: name comes from the squad of the try\'s team; unknown number keeps number with no name', () => {
  const m = mk(); const t = tryWithConv(m, 3, 'for', 4);
  E.editEvent(m, t.id, { player: 9 }, at(m, 4)); assert.deepEqual([t.scorer, t.scorerName], [9, 'Cat']);
  E.editEvent(m, t.id, { player: 15 }, at(m, 4)); assert.deepEqual([t.scorer, t.scorerName], [15, '']);
  E.editEvent(m, t.id, { player: null }, at(m, 4)); assert.equal(t.scorer, null); check(m);
});
test('edit kicker of a penalty / drop goal', () => {
  const m = mk(); const r = E.recordKick(m, { type: 'pengoal', side: 'for', kicker: 10 }, at(m, 8)).event;
  E.editEvent(m, r.id, { player: 4 }, at(m, 9)); assert.deepEqual([r.kicker, r.kickerName], [4, 'Bea']); assert.equal(sc(m).for, 3); check(m);
});
test('edit type: try ⇄ penalty goal ⇄ drop goal ⇄ penalty try keeps score and conversions consistent', () => {
  const m = mk(); const t = tryWithConv(m, 3, 'for', 4, 'made', 10); assert.equal(sc(m).for, 7);
  E.editEvent(m, t.id, { type: 'pengoal' }, at(m, 4)); assert.equal(sc(m).for, 3); assert.ok(!m.evs.some(e => e.forTry), 'conversion removed'); assert.equal(t.kicker, 4); assert.ok(!('scorer' in t)); check(m);
  E.editEvent(m, t.id, { type: 'dropgoal' }, at(m, 4)); assert.equal(sc(m).for, 3); assert.equal(t.kicker, 4); check(m);
  E.editEvent(m, t.id, { type: 'penaltytry' }, at(m, 4)); assert.equal(sc(m).for, 7); check(m);
  E.editEvent(m, t.id, { type: 'try', player: 9 }, at(m, 4)); assert.equal(sc(m).for, 5); assert.equal(t.conv, 'pending'); assert.equal(t.scorerName, 'Cat'); check(m);
  E.editEvent(m, t.id, { conv: 'made', kicker: 10 }, at(m, 4)); assert.equal(sc(m).for, 7); check(m);
});
test('edit conversion outcome: made / missed / none / pending, kicker retained or changed', () => {
  const m = mk(); const t = tryWithConv(m, 3, 'for', 4, 'made', 10);
  E.editEvent(m, t.id, { conv: 'missed' }, at(m, 4)); assert.equal(sc(m).for, 5); const c = () => m.evs.find(e => e.forTry === t.id);
  assert.equal(c().type, 'conversion-missed'); assert.equal(c().kicker, 10); check(m);
  E.editEvent(m, t.id, { conv: 'made', kicker: 1 }, at(m, 4)); assert.equal(sc(m).for, 7); assert.equal(c().kickerName, 'Ann'); check(m);
  E.editEvent(m, t.id, { conv: 'none' }, at(m, 4)); assert.equal(sc(m).for, 5); assert.ok(!c()); assert.equal(t.conv, 'none'); check(m);
  E.editEvent(m, t.id, { conv: 'pending' }, at(m, 4)); assert.equal(t.conv, 'pending'); check(m);
});
test('edit minute: reorders the timeline, keeps a conversion with its try, moves nothing else', () => {
  const m = mk(); const a = tryWithConv(m, 10, 'for', 4, 'made', 10), b = tryWithConv(m, 20, 'against', 7, 'missed', 2), c = E.recordKick(m, { type: 'pengoal', side: 'for', kicker: 10 }, at(m, 25)).event;
  E.editEvent(m, c.id, { ts: 5 * MIN }, at(m, 26));
  assert.deepEqual(m.evs.filter(e => e.type !== 'sys').map(e => e.id), [c.id, a.id, m.evs.find(e => e.forTry === a.id).id, b.id, m.evs.find(e => e.forTry === b.id).id]); check(m);
  E.editEvent(m, a.id, { ts: 22 * MIN }, at(m, 26)); assert.equal(m.evs.find(e => e.forTry === a.id).ts, 22 * MIN); assert.deepEqual(sc(m), { for: 10, against: 5 }); check(m);
});
test('edit minute: rejects negative, non-numeric and future times; a rejected edit changes nothing', () => {
  const m = mk(); const t = tryWithConv(m, 3, 'for', 4, 'made', 10); const before = JSON.stringify(m.evs);
  for (const p of [{ ts: -1 }, { ts: NaN }, { ts: 90 * MIN }, { type: 'sys' }, { side: 'x' }, { conv: 'huh' }, { type: 'yc' }])
    assert.equal(E.editEvent(m, t.id, p, at(m, 4)).ok, false, JSON.stringify(p));
  assert.equal(JSON.stringify(m.evs), before);
});
test('edit across half-time: half is derived from the new minute', () => {
  const m = mk(); const t = tryWithConv(m, 10, 'for', 4);
  E.endFirstHalf(m, at(m, 41)); E.startSecondHalf(m, at(m, 51)); const u = tryWithConv(m, 60, 'against', 7);
  assert.equal(t.half, 1); assert.equal(u.half, 2);
  E.editEvent(m, u.id, { ts: 20 * MIN }, at(m, 61)); assert.equal(u.half, 1); assert.ok(m.evs.indexOf(u) < m.evs.findIndex(e => e.txt === 'Half time')); check(m);
  E.editEvent(m, t.id, { ts: 45 * MIN }, at(m, 61)); assert.equal(t.half, 2); assert.ok(m.evs.indexOf(t) > m.evs.findIndex(e => e.txt === 'Half time')); check(m);
});
test('yellow card: team and player editable, countdown and notification inputs untouched, type/minute rejected', () => {
  const m = mk(); const r = E.addCard(m, { side: 'for', playerNum: 4 }, at(m, 2)); const card = r.card, exp = card.expiresAtPlayedMs;
  assert.ok(E.editEvent(m, r.event.id, { player: 9 }, at(m, 3)).ok); assert.deepEqual([card.playerNum, card.playerName], [9, 'Cat (#9)']); assert.equal(r.event.label, 'Yellow card — Cat (#9)');
  E.editEvent(m, r.event.id, { side: 'against' }, at(m, 3)); assert.equal(card.side, 'against'); assert.equal(card.playerNum, null); assert.equal(r.event.label, 'Yellow card');
  E.editEvent(m, r.event.id, { side: 'against', player: 2 }, at(m, 3)); assert.equal(card.playerName, 'Eve (#2)');
  assert.equal(card.expiresAtPlayedMs, exp); assert.equal(sc(m).for + sc(m).against, 0);
  assert.equal(E.editEvent(m, r.event.id, { type: 'try' }, at(m, 3)).reason, 'bad-type'); assert.equal(E.editEvent(m, r.event.id, { ts: 1 }, at(m, 3)).reason, 'yc-time');
});
test('conversion rows and system rows are not directly editable', () => {
  const m = mk(); const t = tryWithConv(m, 3, 'for', 4, 'made', 10); const c = m.evs.find(e => e.forTry === t.id);
  assert.equal(E.editEvent(m, c.id, { side: 'against' }, at(m, 4)).reason, 'edit-the-try');
  assert.equal(E.editEvent(m, m.evs.find(e => e.type === 'sys').id, {}, at(m, 4)).reason, 'system-event');
  assert.equal(E.editEvent(m, 'nope', {}, at(m, 4)).reason, 'not-found');
});
test('edit then undo / delete still work and keep the invariants', () => {
  const m = mk(); const a = tryWithConv(m, 3, 'for', 4, 'made', 10), b = tryWithConv(m, 6, 'against', 7);
  E.editEvent(m, a.id, { side: 'against', player: 2, kicker: 7 }, at(m, 7)); assert.deepEqual(sc(m), { for: 0, against: 12 }); check(m);
  E.undoLast(m); assert.deepEqual(sc(m), { for: 0, against: 7 }); check(m);      // undoes b (last event), not the edited try
  E.removeEvent(m, a.id); assert.deepEqual(sc(m), { for: 0, against: 0 }); assert.ok(!m.evs.some(e => e.forTry)); check(m);
  void b;
});
test('editing works after full time (score from the edited events)', () => {
  const m = mk(); const t = tryWithConv(m, 10, 'for', 4, 'made', 10); E.endMatch(m, at(m, 80));
  assert.ok(E.editEvent(m, t.id, { side: 'against', ts: 12 * MIN }, at(m, 90)).ok); assert.deepEqual(sc(m), { for: 0, against: 7 }); check(m);
  assert.deepEqual([E.toHistoryRecord(m, at(m, 90)).scFor, E.toHistoryRecord(m, at(m, 90)).scAg], [0, 7]);
});
test('property: random edit sequences never break the invariants', () => {
  let seed = 7; const rnd = n => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  for (let run = 0; run < 40; run++) {
    const m = mk(); const ids = [];
    for (let i = 0; i < 6; i++) { const k = rnd(4); const mins = 1 + rnd(30), side = rnd(2) ? 'for' : 'against';
      if (k === 0) ids.push(tryWithConv(m, mins, side, 1 + rnd(10), ['made', 'missed', 'none', null][rnd(4)], 1 + rnd(10)).id);
      else if (k === 1) ids.push(E.recordKick(m, { type: 'pengoal', side, kicker: 1 + rnd(10) }, at(m, mins)).event.id);
      else if (k === 2) ids.push(E.recordPenaltyTry(m, { side }, at(m, mins)).event.id);
      else ids.push(E.addCard(m, { side, playerNum: 1 + rnd(10) }, at(m, mins)).event.id); }
    for (let i = 0; i < 25; i++) {
      const id = ids[rnd(ids.length)]; if (!m.evs.some(e => e.id === id)) continue;
      const p = {}; if (rnd(2)) p.side = rnd(2) ? 'for' : 'against'; if (rnd(2)) p.type = ['try', 'pengoal', 'dropgoal', 'penaltytry'][rnd(4)];
      if (rnd(2)) p.player = rnd(3) ? 1 + rnd(10) : null; if (rnd(2)) p.ts = rnd(35) * MIN; if (rnd(2)) p.conv = ['made', 'missed', 'none', 'pending'][rnd(4)]; if (rnd(2)) p.kicker = 1 + rnd(10);
      E.editEvent(m, id, p, at(m, 40)); check(m);
      if (rnd(8) === 0) { E.undoLast(m); check(m); }
    }
  }
});
