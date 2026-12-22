// 1.0.2 build 7 — scoring workflow: automatic scorer → conversion → kicker steps, penalty try, playing-time conversion
// window (World Rugby Law 8.8(c)), outstanding / interrupted / deferred state, undo of whole sequences, reminder schedule.
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../www/js/engine.js');

const T0 = 1_700_000_000_000, S = 1000;
const squad = n => Array.from({ length: n }, (_, i) => ({ num: i + 1, name: 'P' + (i + 1) }));
function running(over) {
  const m = E.create(Object.assign({ myTeam: 'Windsor', opp: 'Chinnor', mySquad: squad(23), myKickers: [{ num: 10, name: 'P10' }] }, over || {}), T0);
  E.start(m, T0); return m;
}
const sc = m => E.score(m);

test('law constant: 60 s of PLAYING time (World Rugby Law 8.8(c))', () => assert.equal(E.CONV_WINDOW_MS, 60000));

test('A: home try → scorer → converted by the single designated kicker = 7, nothing outstanding', () => {
  const m = running(); const t = E.startTry(m, { side: 'for', askScorer: true }, T0 + 5 * S, 'o1').event;
  assert.equal(sc(m).for, 5);                                   // five points are recorded immediately
  assert.equal(E.stepOf(t), 'scorer');
  E.setScorer(m, t.id, 8, T0 + 6 * S);
  assert.equal(E.stepOf(t), 'conversion'); assert.equal(t.scorer, 8); assert.equal(t.scorerName, 'P8');
  assert.equal(E.autoKicker(m, 'for'), 10);
  E.resolveStep(m, t.id, 'made', E.autoKicker(m, 'for'), T0 + 20 * S, { askKicker: true });
  assert.equal(sc(m).for, 7); assert.equal(E.stepOf(t), null); assert.equal(E.outstanding(m, T0 + 21 * S).length, 0);
  assert.equal(m.evs.find(e => e.forTry === t.id).kicker, 10);
});

test('B/C: missed conversion and no attempt both finish the try; score stays 5', () => {
  const m = running({ myKickers: [] }); const a = E.startTry(m, { side: 'for', askScorer: true }, T0 + S, 'a').event; E.setScorer(m, a.id, 9, T0 + 2 * S);
  E.resolveStep(m, a.id, 'missed', null, T0 + 10 * S, { askKicker: true });
  assert.equal(sc(m).for, 5); assert.equal(E.stepOf(a), 'kicker');   // result saved FIRST, kicker asked afterwards
  E.setKicker(m, a.id, null, T0 + 12 * S); assert.equal(E.stepOf(a), null); assert.equal(a.kickerUnknown, true);
  const b = E.startTry(m, { side: 'for', askScorer: true }, T0 + 30 * S, 'b').event; E.setScorer(m, b.id, null, T0 + 31 * S);
  E.resolveStep(m, b.id, 'none', null, T0 + 32 * S, { askKicker: true });
  assert.equal(E.stepOf(b), null); assert.equal(sc(m).for, 10);
});

test('conversion result is saved before the kicker is requested (multiple designated kickers)', () => {
  const m = running({ myKickers: [{ num: 10 }, { num: 15 }] }); const t = E.startTry(m, { side: 'for', askScorer: true }, T0, 'x').event; E.setScorer(m, t.id, 4, T0 + S);
  assert.equal(E.autoKicker(m, 'for'), null);
  E.resolveStep(m, t.id, 'made', null, T0 + 5 * S, { askKicker: true });
  assert.equal(sc(m).for, 7); assert.equal(E.stepOf(t), 'kicker');
  E.setKicker(m, t.id, 15, T0 + 9 * S); assert.equal(E.stepOf(t), null); assert.equal(m.evs.find(e => e.forTry === t.id).kicker, 15);
});

test('D: penalty try replaces the 5-point try with ONE 7-point event; undo reverses all of it', () => {
  const m = running(); const t = E.startTry(m, { side: 'for', askScorer: true }, T0 + S, 'p').event;
  assert.equal(sc(m).for, 5);
  assert.equal(E.makePenaltyTry(m, t.id, T0 + 2 * S).ok, true);
  assert.equal(sc(m).for, 7);                                    // never 12
  assert.equal(m.evs.filter(e => e.type === 'try').length, 0); assert.equal(m.evs.filter(e => e.type === 'penaltytry').length, 1);
  assert.equal(E.outstanding(m, T0 + 3 * S).length, 0);          // no scorer, no conversion, no reminders
  assert.equal(E.undoLast(m).ok, true); assert.equal(sc(m).for, 0); assert.equal(m.evs.filter(e => e.type !== 'sys').length, 0);
});

test('E/F: opposition try needs no player details by default; opposition penalty try works', () => {
  const m = running(); const t = E.startTry(m, { side: 'against', askScorer: false }, T0 + S, 'o').event;
  assert.equal(E.stepOf(t), 'conversion'); assert.equal(sc(m).against, 5);
  E.resolveStep(m, t.id, 'made', null, T0 + 9 * S, { askKicker: false });
  assert.equal(sc(m).against, 7); assert.equal(E.stepOf(t), null);   // omitted opposition players are NOT "incomplete"
  const u = E.startTry(m, { side: 'against', askScorer: false }, T0 + 40 * S, 'o2').event;
  E.makePenaltyTry(m, u.id, T0 + 41 * S); assert.equal(sc(m).against, 14);
  assert.equal(E.outstanding(m, T0 + 50 * S).length, 0);
});

test('opposition with "Record opposition players" ON uses the full workflow', () => {
  const m = running({ recordOpp: true, oppSquad: squad(15), oppKickers: [{ num: 10 }] }); const t = E.startTry(m, { side: 'against', askScorer: m.recordOpp }, T0, 'q').event;
  assert.equal(E.stepOf(t), 'scorer'); E.setScorer(m, t.id, 7, T0 + S); assert.equal(t.scorer, 7);
  E.resolveStep(m, t.id, 'made', E.autoKicker(m, 'against'), T0 + 5 * S, { askKicker: true }); assert.equal(E.stepOf(t), null);
});

test('G: penalty and drop goals count 3 for each side', () => {
  const m = running();
  E.recordKick(m, { type: 'pengoal', side: 'for' }, T0 + S, 'k1'); E.recordKick(m, { type: 'dropgoal', side: 'for' }, T0 + 2 * S, 'k2');
  E.recordKick(m, { type: 'pengoal', side: 'against' }, T0 + 3 * S, 'k3'); E.recordKick(m, { type: 'dropgoal', side: 'against' }, T0 + 4 * S, 'k4');
  assert.deepEqual(sc(m), { for: 6, against: 6 });
});

test('conversion window follows PLAYING time: pause freezes it, resume continues, never restarts', () => {
  const m = running(); const t = E.startTry(m, { side: 'for', askScorer: true }, T0 + 10 * S, 'w').event;
  assert.equal(E.convRemainingMs(m, t, T0 + 10 * S), 60000);
  assert.equal(E.convRemainingMs(m, t, T0 + 25 * S), 45000);
  E.pause(m, T0 + 30 * S);                                        // L: pause during the countdown (20 s used)
  assert.equal(E.convRemainingMs(m, t, T0 + 30 * S), 40000);
  assert.equal(E.convRemainingMs(m, t, T0 + 30 * S + 10 * 60000), 40000);   // M: prolonged pause changes nothing
  E.start(m, T0 + 30 * S + 10 * 60000);
  assert.equal(E.convRemainingMs(m, t, T0 + 40 * S + 10 * 60000), 30000);
  E.setScorer(m, t.id, 3, T0 + 41 * S + 10 * 60000);              // moving between steps never restarts it
  assert.equal(E.convRemainingMs(m, t, T0 + 40 * S + 10 * 60000), 30000);
});

test('K: after the deadline nothing changes by itself — still pending, score still 5, coach records the actual result', () => {
  const m = running(); const t = E.startTry(m, { side: 'for', askScorer: false }, T0, 'd').event;
  const later = T0 + 5 * 60000;
  assert.equal(E.convRemainingMs(m, t, later), 0); assert.equal(t.conv, 'pending'); assert.equal(sc(m).for, 5);
  E.tick(m, later); assert.equal(t.conv, 'pending'); assert.equal(sc(m).for, 5);
  E.resolveStep(m, t.id, 'made', 10, later, { askKicker: true }); assert.equal(sc(m).for, 7);
});

test('O: a try logged several minutes late does not get a fresh countdown', () => {
  const m = running(); E.pause(m, T0 + 10 * 60000);
  const r = E.addScoreAt(m, { type: 'try', side: 'for', ts: 5 * 60000, conv: 'pending' }, T0 + 10 * 60000);
  assert.equal(r.ok, true); assert.equal(E.convRemainingMs(m, r.event, T0 + 10 * 60000), 0);
});

test('outstanding: interrupted vs deferred vs explicitly unknown vs complete', () => {
  const m = running(); const t = E.startTry(m, { side: 'for', askScorer: true }, T0 + S, 'i').event;
  assert.equal(E.nextInterrupted(m, T0 + 2 * S).id, t.id);        // restore → reopen scorer selection
  E.deferStep(m, t.id);                                           // "Return to match"
  assert.equal(E.nextInterrupted(m, T0 + 3 * S), null);           // never reopened by itself
  assert.equal(E.outstanding(m, T0 + 3 * S).length, 1);           // but still in the persistent list
  E.setScorer(m, t.id, null, T0 + 4 * S);                         // explicitly unknown
  assert.equal(E.stepOf(t), 'conversion'); assert.equal(t.scorerUnknown, true); assert.equal(t.deferred, undefined);
  E.resolveStep(m, t.id, 'none', null, T0 + 5 * S, { askKicker: true }); assert.equal(E.outstanding(m, T0 + 6 * S).length, 0);
});

test('R: several outstanding events are kept apart, newest first, none lost or duplicated', () => {
  const m = running(); const ids = [];
  for (let i = 0; i < 3; i++) ids.push(E.startTry(m, { side: i === 1 ? 'against' : 'for', askScorer: false }, T0 + (i + 1) * 20 * S, 'r' + i).event.id);
  const o = E.outstanding(m, T0 + 70 * S);
  assert.deepEqual(o.map(x => x.id), ids.slice().reverse());
  E.resolveStep(m, ids[1], 'missed', null, T0 + 71 * S, { askKicker: false });
  assert.deepEqual(E.outstanding(m, T0 + 72 * S).map(x => x.id), [ids[2], ids[0]]);
  assert.equal(sc(m).for, 10); assert.equal(sc(m).against, 5);
});

test('P: undoing a converted try removes the try AND its conversion, leaving unrelated events', () => {
  const m = running(); E.recordKick(m, { type: 'pengoal', side: 'against' }, T0 + S, 'pk');
  const t = E.startTry(m, { side: 'for', askScorer: false }, T0 + 5 * S, 'u').event; E.resolveStep(m, t.id, 'made', 10, T0 + 9 * S, { askKicker: true });
  assert.equal(E.sequenceOf(m, t.id).pts, 7);
  E.undoSequence(m, t.id); assert.deepEqual(sc(m), { for: 0, against: 3 });
});

test('undoing only the conversion returns the try to its conversion step', () => {
  const m = running(); const t = E.startTry(m, { side: 'for', askScorer: false }, T0, 'u2').event; E.resolveStep(m, t.id, 'made', 10, T0 + S, { askKicker: true });
  E.undoLast(m); assert.equal(sc(m).for, 5); assert.equal(E.stepOf(t), 'conversion');
});

test('Q: two quick tries are two distinct events; a repeated opId is ignored', () => {
  const m = running();
  E.startTry(m, { side: 'for', askScorer: false }, T0 + 1000, 'same'); const dup = E.startTry(m, { side: 'for', askScorer: false }, T0 + 1010, 'same');
  assert.equal(dup.duplicate, true); assert.equal(sc(m).for, 5);
  E.startTry(m, { side: 'against', askScorer: false }, T0 + 1500, 'other'); assert.deepEqual(sc(m), { for: 5, against: 5 });
});

test('older builds: a try saved without any workflow fields still reads correctly', () => {
  const m = running(); m.evs.push({ id: 'old1', type: 'try', side: 'for', ts: 1000, played: 1000, half: 1, at: T0, pts: 5, conv: 'none', scorer: 4 });
  m.evs.push({ id: 'old2', type: 'try', side: 'against', ts: 2000, played: 2000, half: 1, at: T0, pts: 5, conv: 'made' });
  assert.equal(E.stepOf(m.evs[m.evs.length - 2]), null); assert.equal(E.stepOf(m.evs[m.evs.length - 1]), null);
  m.evs.push({ id: 'old3', type: 'try', side: 'for', ts: 3000, played: 3000, half: 1, at: T0, pts: 5, conv: 'pending' });
  assert.equal(E.stepOf(m.evs[m.evs.length - 1]), 'conversion');
});

test('reminders: escalating pattern fires 20/40/55/60 once each, in playing time, never replays stale ones', () => {
  const fired = {}, seen = [];
  for (let ms = 0; ms <= 61000; ms += 250) { const r = E.dueReminder('escalating', ms, fired); if (r) seen.push(r.kind + '@' + r.at); }
  assert.deepEqual(seen, ['pulse@20', 'double@40', 'urgent@55', 'final@60']);
  const back = {}; assert.equal(E.dueReminder('escalating', 50000, back), null);      // returning from a long lock: no burst
  assert.equal(E.dueReminder('escalating', 50000, back), null);
  assert.equal(E.dueReminder('escalating', 55200, back).kind, 'urgent');              // …but the next one still fires
});

test('reminders: every-10-seconds comparison pattern is still available', () => {
  const fired = {}, seen = [];
  for (let ms = 0; ms <= 61000; ms += 250) { const r = E.dueReminder('every10', ms, fired); if (r) seen.push(r.at); }
  assert.deepEqual(seen, [10, 20, 30, 40, 50, 60]);
});

test('reminders are not due while the clock is paused (elapsed is playing time)', () => {
  const m = running(); const t = E.startTry(m, { side: 'for', askScorer: false }, T0, 'z').event; E.pause(m, T0 + 10 * S);
  const fired = {}; assert.equal(E.dueReminder('escalating', E.convElapsedMs(m, t, T0 + 5 * 60000), fired), null);
});
