const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../www/js/engine.js');
const MIN = 60000, T0 = 1_700_000_000_000;
const mk = (o = {}) => E.create(Object.assign({ myTeam: 'Reds', opp: 'Blues', halfMins: 40, dir: 'up', ycMins: 10 }, o), T0);
const at = (m, sec = 0) => T0 + m * MIN + sec * 1000;

test('clock: start, pause, resume banks playing time exactly', () => {
  const s = mk();
  assert.equal(E.start(s, at(0)).ok, true);
  assert.equal(E.played(s, at(5)), 5 * MIN);
  E.pause(s, at(5));
  assert.equal(E.played(s, at(30)), 5 * MIN, 'paused clock must not advance');
  E.start(s, at(30));
  assert.equal(E.played(s, at(32)), 7 * MIN);
});
test('clock: start/pause are idempotent (no duplicate runs / resets)', () => {
  const s = mk(); E.start(s, at(0)); E.start(s, at(1)); E.start(s, at(2));
  assert.equal(E.played(s, at(3)), 3 * MIN);
  assert.equal(s.evs.filter(e => e.kickoff === 1).length, 1, 'one kick-off event only');
  E.pause(s, at(3)); E.pause(s, at(4));
  assert.equal(E.played(s, at(9)), 3 * MIN);
});
test('count-up display continues 40:00 into the second half', () => {
  const s = mk(); E.start(s, at(0)); E.endFirstHalf(s, at(41));
  assert.equal(s.phase, 'halftime');
  assert.equal(E.played(s, at(60)), 41 * MIN, 'half-time does not advance playing time');
  E.startSecondHalf(s, at(60));
  assert.equal(E.displayMs(s, at(60)), 40 * MIN, 'second half starts at nominal 40:00');
  assert.equal(E.displayMs(s, at(65)), 45 * MIN);
});
test('count-down display resets each half; canonical match minute keeps counting', () => {
  const s = mk({ dir: 'down', halfMins: 20 }); E.start(s, at(0));
  assert.equal(E.displayMs(s, at(5)), 15 * MIN);
  E.endFirstHalf(s, at(20)); E.startSecondHalf(s, at(30));
  assert.equal(E.displayMs(s, at(30)), 20 * MIN);
  assert.equal(E.displayMs(s, at(35)), 15 * MIN);
  assert.equal(E.matchMs(s, at(35)), 25 * MIN, 'event timestamps stay unambiguous in count-down');
});
test('overtime is flagged and count-down goes negative', () => {
  const s = mk({ dir: 'down', halfMins: 10 }); E.start(s, at(0));
  assert.equal(E.isOvertime(s, at(10, 1)), true);
  assert.ok(E.displayMs(s, at(12)) < 0);
});
test('custom durations are honoured and clamped', () => {
  assert.equal(mk({ halfMins: 12 }).halfMins, 12);
  assert.equal(mk({ halfMins: 'x' }).halfMins, 40);
  assert.equal(mk({ halfMins: 9999 }).halfMins, 120);
});
test('early completion from first half and from half-time', () => {
  const a = mk(); E.start(a, at(0)); const r = E.endMatch(a, at(12));
  assert.equal(r.early, true); assert.equal(a.phase, 'fulltime');
  assert.equal(E.endMatch(a, at(13)).noop, true, 'idempotent');
  const b = mk(); E.start(b, at(0)); E.endFirstHalf(b, at(40)); assert.equal(E.endMatch(b, at(45)).early, true);
});
test('normal full time + no events after the end', () => {
  const s = mk(); E.start(s, at(0)); E.endFirstHalf(s, at(40)); E.startSecondHalf(s, at(50));
  assert.equal(E.endMatch(s, at(90)).early, false);
  assert.equal(E.recordPenaltyTry(s, { side: 'for' }, at(91)).ok, false);
});
test('opening/cancelling a dialog is not an engine operation: clock is unchanged', () => {
  const s = mk(); E.start(s, at(0));
  const before = E.played(s, at(10)); // dialog opened at 10 and cancelled at 12: nothing was called
  assert.equal(E.played(s, at(12)) - before, 2 * MIN);
});
test('device clock moving backwards does not freeze or lose time', () => {
  const s = mk(); E.start(s, at(0)); E.tick(s, at(10));
  const info = E.tick(s, at(10) - 30 * MIN);           // clock set back 30 min
  assert.equal(info.clockWentBackwards, true);
  assert.equal(E.played(s, at(10) - 30 * MIN), 10 * MIN);
  assert.equal(E.played(s, at(10) - 29 * MIN), 11 * MIN);
  assert.equal(s.adjustments[0].type, 'clock-went-backwards');
});
test('manual clock correction keeps cards aligned to playing time', () => {
  const s = mk(); E.start(s, at(0)); E.addCard(s, { side: 'for', playerNum: 4 }, at(5));
  E.setDisplayClock(s, 8 * MIN, at(6));                    // coach says it is really 8:00
  assert.equal(E.displayMs(s, at(6)), 8 * MIN);
  assert.equal(E.cardRemainingMs(s, s.cards[0], at(6)), 7 * MIN);
});

// ───────── scoring ─────────
test('all scoring combinations add up', () => {
  const s = mk(); E.start(s, at(0));
  const t1 = E.recordTry(s, { side: 'for', scorer: 8 }, at(1)).event;
  E.resolveConversion(s, t1.id, 'made', 10, at(1));
  const t2 = E.recordTry(s, { side: 'for' }, at(2)).event;
  E.resolveConversion(s, t2.id, 'missed', null, at(2));
  E.recordTry(s, { side: 'against' }, at(3));
  E.recordKick(s, { type: 'pengoal', side: 'against', kicker: 10 }, at(4));
  E.recordKick(s, { type: 'dropgoal', side: 'for' }, at(5));
  E.recordPenaltyTry(s, { side: 'against' }, at(6));
  assert.deepEqual(E.score(s), { for: 5 + 2 + 5 + 3, against: 5 + 3 + 7 });
});
test('a try is recorded immediately; conversion can be resolved later and corrected', () => {
  const s = mk(); E.start(s, at(0));
  const t = E.recordTry(s, { side: 'for', scorer: 9 }, at(1)).event;
  assert.equal(E.score(s).for, 5); assert.equal(t.conv, 'pending');
  E.resolveConversion(s, t.id, 'made', null, at(3));
  assert.equal(E.score(s).for, 7);
  E.resolveConversion(s, t.id, 'missed', null, at(3));   // correction
  assert.equal(E.score(s).for, 5);
  assert.equal(s.evs.filter(e => e.forTry === t.id).length, 1, 'never two conversion events');
  E.resolveConversion(s, t.id, 'none', null, at(3));
  assert.equal(s.evs.filter(e => e.forTry === t.id).length, 0);
});
test('conversion sits right after its try and keeps the try minute', () => {
  const s = mk(); E.start(s, at(0));
  const t = E.recordTry(s, { side: 'for' }, at(1)).event;
  E.recordKick(s, { type: 'pengoal', side: 'against' }, at(2));
  E.resolveConversion(s, t.id, 'made', null, at(5));
  const i = s.evs.indexOf(t);
  assert.equal(s.evs[i + 1].type, 'conversion'); assert.equal(s.evs[i + 1].ts, t.ts);
});
test('scorer and kicker names come from the squad', () => {
  const s = mk({ mySquad: [{ num: 9, name: 'Sam Hill' }, { num: 10, name: 'Al Kick' }] }); E.start(s, at(0));
  const t = E.recordTry(s, { side: 'for', scorer: 9 }, at(1)).event; assert.equal(t.scorerName, 'Sam Hill');
  E.resolveConversion(s, t.id, 'made', 10, at(1)); assert.equal(s.evs[s.evs.length - 1].kickerName, 'Al Kick');
});
test('undo last event reverses the score and timeline together', () => {
  const s = mk(); E.start(s, at(0));
  const t = E.recordTry(s, { side: 'for' }, at(1)).event; E.resolveConversion(s, t.id, 'made', null, at(1));
  assert.equal(E.score(s).for, 7);
  E.undoLast(s); assert.equal(E.score(s).for, 5); assert.equal(t.conv, 'pending', 'try returns to pending');
  E.undoLast(s); assert.equal(E.score(s).for, 0);
  assert.equal(E.undoLast(s).ok, false, 'system events are never undone');
  assert.ok(s.evs.some(e => e.kickoff === 1));
});
test('removing a try removes its conversion; removing a yellow card removes its timer', () => {
  const s = mk(); E.start(s, at(0));
  const t = E.recordTry(s, { side: 'against' }, at(1)).event; E.resolveConversion(s, t.id, 'made', null, at(1));
  E.removeEvent(s, t.id); assert.deepEqual(E.score(s), { for: 0, against: 0 });
  const c = E.addCard(s, { side: 'for', playerNum: 2 }, at(2));
  E.removeEvent(s, c.event.id); assert.equal(s.cards.length, 0);
});
test('rapid duplicate taps (same opId) are ignored', () => {
  const s = mk(); E.start(s, at(0));
  E.recordTry(s, { side: 'for' }, at(1), 'op1'); E.recordTry(s, { side: 'for' }, at(1), 'op1');
  E.recordKick(s, { type: 'pengoal', side: 'for' }, at(1), 'op2'); E.recordKick(s, { type: 'pengoal', side: 'for' }, at(1), 'op2');
  assert.equal(E.score(s).for, 8);
});
test('legacy side identifier "ag" is normalised', () => {
  const s = mk(); E.start(s, at(0)); E.recordTry(s, { side: 'ag' }, at(1));
  assert.equal(E.score(s).against, 5);
  assert.equal(E.recordTry(s, { side: 'nope' }, at(1)).ok, false);
});

// ───────── yellow cards ─────────
test('card expires after 10 playing minutes', () => {
  const s = mk(); E.start(s, at(0)); E.addCard(s, { side: 'for', playerNum: 5 }, at(3));
  assert.equal(E.cardRemainingMs(s, s.cards[0], at(8)), 5 * MIN);
  assert.equal(E.checkExpiry(s, at(12, 59)).length, 0);
  assert.equal(E.checkExpiry(s, at(13)).length, 1);
  assert.equal(s.cards[0].expired, true);
});
test('card time is preserved across half-time (count-up AND count-down)', () => {
  for (const dir of ['up', 'down']) {
    const s = mk({ dir }); E.start(s, at(0));
    E.addCard(s, { side: 'for', playerNum: 5 }, at(37));      // 3 min left in half 1
    E.endFirstHalf(s, at(40));
    assert.equal(E.cardRemainingMs(s, s.cards[0], at(55)), 7 * MIN, dir + ': HT must not consume card time');
    E.startSecondHalf(s, at(55));
    assert.equal(E.cardRemainingMs(s, s.cards[0], at(60)), 2 * MIN, dir);
    assert.equal(E.checkExpiry(s, at(62)).length, 1, dir);
  }
});
test('card timer pauses with the match clock', () => {
  const s = mk(); E.start(s, at(0)); E.addCard(s, { side: 'against', playerNum: 3 }, at(2));
  E.pause(s, at(4)); assert.equal(E.cardRemainingMs(s, s.cards[0], at(30)), 8 * MIN);
  E.start(s, at(30)); assert.equal(E.cardRemainingMs(s, s.cards[0], at(31)), 7 * MIN);
});
test('multiple simultaneous cards, no 2-per-team limit', () => {
  const s = mk(); E.start(s, at(0));
  for (let n = 1; n <= 4; n++) assert.equal(E.addCard(s, { side: 'for', playerNum: n }, at(n)).ok, true);
  E.addCard(s, { side: 'against', playerNum: 1 }, at(5));
  assert.equal(s.cards.length, 5);
  assert.equal(E.nextExpiryInMs(s, at(5)), 6 * MIN, 'soonest card: carded at 1, now 5');
  assert.equal(E.checkExpiry(s, at(11)).length, 1); assert.equal(E.checkExpiry(s, at(14)).length, 3);
});
test('duplicate card for the same player within 3s is rejected; unknown player allowed', () => {
  const s = mk(); E.start(s, at(0));
  assert.equal(E.addCard(s, { side: 'for', playerNum: 7 }, at(1)).ok, true);
  assert.equal(E.addCard(s, { side: 'for', playerNum: 7 }, at(1, 1)).reason, 'duplicate');
  assert.equal(E.addCard(s, { side: 'for' }, at(1)).ok, true); assert.equal(E.addCard(s, { side: 'for' }, at(1)).ok, true);
  assert.equal(E.addCard(s, { side: 'for', playerNum: 7 }, at(1, 10)).ok, true, 'a genuine second card later is fine');
});
test('card duration follows the match setting and custom minutes', () => {
  const s = mk({ ycMins: 2 }); E.start(s, at(0)); E.addCard(s, { side: 'for', playerNum: 1 }, at(0));
  assert.equal(E.cardRemainingMs(s, s.cards[0], at(1)), 1 * MIN);
});
test('expired cards stay visible until dismissed', () => {
  const s = mk({ ycMins: 1 }); E.start(s, at(0)); E.addCard(s, { side: 'for', playerNum: 1 }, at(0)); E.tick(s, at(2));
  assert.equal(s.cards[0].expired, true); E.dismissCard(s, s.cards[0].id); assert.equal(s.cards.length, 0);
});

// ───────── recovery ─────────
test('recovery: paused and half-time matches restore exactly', () => {
  const s = mk(); E.start(s, at(0)); E.pause(s, at(5));
  const j = JSON.parse(E.serialize(s));
  const r = E.recover(j, at(600)); assert.equal(r.needsChoice, false); assert.equal(E.played(r.state, at(600)), 5 * MIN);
});
test('recovery: short gap on a running match continues seamlessly', () => {
  const s = mk(); E.start(s, at(0)); E.tick(s, at(10));
  const r = E.recover(JSON.parse(E.serialize(s)), at(10, 5));
  assert.equal(r.needsChoice, false); assert.equal(E.played(r.state, at(10, 5)), 10 * MIN + 5000);
});
test('recovery: long gap offers continue / last-seen / manual', () => {
  const mkRun = () => { const s = mk(); E.start(s, at(0)); E.addCard(s, { side: 'for', playerNum: 2 }, at(4)); E.tick(s, at(10)); return JSON.parse(E.serialize(s)); };
  const now = at(25);
  let r = E.recover(mkRun(), now); assert.equal(r.needsChoice, true); assert.equal(r.gapMs, 15 * MIN);
  let s = E.applyRecovery(r.state, 'continue', now); assert.equal(s.phase, 'running'); assert.equal(E.played(s, now), 25 * MIN);
  s = E.applyRecovery(E.recover(mkRun(), now).state, 'lastSeen', now);
  assert.equal(s.phase, 'paused'); assert.equal(E.played(s, now), 10 * MIN, 'gap ignored');
  assert.equal(E.cardRemainingMs(s, s.cards[0], now), 4 * MIN);
  s = E.applyRecovery(E.recover(mkRun(), now).state, 'manual', now); assert.equal(s.phase, 'paused');
  E.setDisplayClock(s, 18 * MIN, now); assert.equal(E.displayMs(s, now), 18 * MIN);
  assert.ok(s.adjustments.some(a => a.type === 'recovered-manual'));
});
test('recovery: continued match expires cards that ran out while away', () => {
  const s = mk(); E.start(s, at(0)); E.addCard(s, { side: 'for', playerNum: 2 }, at(1)); E.tick(s, at(2));
  const r = E.recover(JSON.parse(E.serialize(s)), at(30)); const out = E.applyRecovery(r.state, 'continue', at(30));
  assert.equal(out.cards[0].expired, true);
});
test('history record: derived score, unique id, ISO timestamps', () => {
  const s = mk(); E.start(s, at(0)); E.recordTry(s, { side: 'for' }, at(1)); E.endMatch(s, at(80));
  const h = E.toHistoryRecord(s, at(80));
  assert.equal(h.scFor, 5); assert.equal(h.id, s.id); assert.match(h.savedAt, /^\d{4}-\d\d-\d\dT/);
  assert.equal(h.early, true);
});
