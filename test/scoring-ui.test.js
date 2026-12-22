// 1.0.2 build 7 — the scoring workflow through the REAL page (jsdom): half-time / full-time with unresolved conversions, Lock Screen actions,
// upgrade from an older build, settings, and the state handed to the Live Activity.
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot, startQuick, fakeNative, MIN, arm, playerBtn, scoreTry, penTry, kick, pickGoal, confirmYes, T0, unk, undoLastText } = require('./helpers');

const setup = async (cap, opts) => { const b = await boot(Object.assign({ noSupabase: true, capacitor: cap }, opts || {})); await startQuick(b); b.click('mainBtn'); b.adv(12 * MIN); b.tick(); return b; };
const tryId = b => b.ev('M.evs.find(e => e.type === "try").id');

test('T: half-time with an unresolved conversion — nothing is lost, the countdown stays frozen, the chip finishes it after the break', async () => {
  const b = await setup();
  scoreTry(b, 'for', { scorer: 7, conv: 'later' });
  const rem = b.ev('E.convRemainingMs(M, M.evs.find(e=>e.type==="try"), Date.now())');
  b.click('halfBtn'); confirmYes(b); b.adv(15 * MIN); b.tick();
  assert.equal(b.ev('M.phase'), 'halftime'); assert.equal(b.$('outList').children.length, 1); assert.equal(b.$('scoreFor').textContent, '5');
  assert.equal(b.ev('E.convRemainingMs(M, M.evs.find(e=>e.type==="try"), Date.now())'), rem, 'half-time costs no conversion time');
  assert.equal(b.ev('M.evs.find(e=>e.type==="try").conv'), 'pending', 'never auto-missed');
  b.$('outList').firstChild.click(); assert.ok(!b.$('scorePanel').hidden); arm(b); b.click('spMade'); arm(b); b.$('kickerGrid').children[9].click();
  assert.equal(b.$('scoreFor').textContent, '7'); assert.equal(b.$('outList').children.length, 0); assert.deepEqual(b.errors, []);
});

test('U: full time with incomplete details — the match saves normally, details can still be added afterwards and reach History', async () => {
  const b = await setup();
  scoreTry(b, 'for', { scorer: 7, conv: 'later' }); b.w.finishMatch();
  assert.equal(b.ev('store.getHistory().length'), 1); assert.equal(b.ev('store.getHistory()[0].scFor'), 5);
  assert.equal(b.$('outList').children.length, 1, 'still one tap away at full time');
  b.$('outList').firstChild.click(); arm(b); b.click('spMade'); arm(b); unk(b);
  assert.equal(b.ev('store.getHistory()[0].scFor'), 7, 'the correction is written to the saved record'); assert.equal(b.ev('store.getHistory().length'), 1);
  assert.deepEqual(b.errors, []);
});

test('W/X: a Lock Screen try then an in-app correction; repeated taps are idempotent; a stale conversion tap changes nothing but is acknowledged', async () => {
  const cap = fakeNative(), b = await setup(cap), id = b.ev('M.id'), snaps = [];
  let actions = [{ match: id, id: 'lt1', kind: 'try', side: 'for', ts: 12 * MIN, time: b.ev('Date.now()') }];
  cap.Plugins.Touchline = { exchange: async ({ state }) => { snaps.push(JSON.parse(state)); return { actions }; } };
  b.w.onVisible(); await b.ev('touchlineChain'); await b.ev('touchlineChain');
  assert.equal(b.$('scoreFor').textContent, '5'); assert.ok(!b.$('scorePanel').hidden, 'the scorer step reopens by itself after a Lock Screen try'); assert.match(b.$('spTitle').textContent, /Who scored/);
  b.w.onVisible(); b.w.onVisible(); await b.ev('touchlineChain'); assert.equal(b.ev('M.evs.filter(e=>e.type==="try").length'), 1, 'repeated foregrounding never duplicates');
  arm(b); b.$('scorerGrid').children[8].click(); arm(b); b.click('spNone');                         // in-app: scorer 9, no attempt
  assert.equal(b.$('scoreFor').textContent, '5');
  actions = [{ match: id, id: 'lt1', kind: 'try', side: 'for', ts: 12 * MIN, time: 1 }, { match: id, id: 'lt2', kind: 'made', target: 'lt1' }];
  b.w.onVisible(); await b.ev('touchlineChain'); await b.ev('touchlineChain');
  assert.equal(b.$('scoreFor').textContent, '5', 'a stale "Successful" for an already-resolved try does not add points');
  assert.ok(b.ev('M.widgetOps').includes('lt2'), 'but it is acknowledged, so it is never replayed'); assert.equal(b.ev('M.evs.filter(e=>e.type==="conversion").length'), 0);
  assert.deepEqual(b.errors, []);
});

test('Lock Screen "Later" sets the conversion aside (no reopen); the snapshot offers only open, undeferred conversions with the shared deadline', async () => {
  const cap = fakeNative(), b = await setup(cap), id = b.ev('M.id'), snaps = []; let actions = [];
  cap.Plugins.Touchline = { exchange: async ({ state }) => { snaps.push(JSON.parse(state)); return { actions }; } };
  b.click('quickFor'); arm(b); b.$('scorerGrid').children[3].click();                              // try + scorer, conversion open
  b.w.syncTouchline(); await b.ev('touchlineChain');
  let s = snaps.at(-1); assert.equal(s.pending.length, 1); assert.ok(s.pending[0].left > 55000 && s.pending[0].left <= 60000); assert.ok(s.pending[0].end > 0); assert.deepEqual(s.reminders, [20, 40, 55, 60]);
  b.click('mainBtn'); b.w.syncTouchline(); await b.ev('touchlineChain'); s = snaps.at(-1);
  assert.equal(s.pending[0].end, 0, 'paused: no wall-clock deadline is offered, so nothing can count down or fire'); b.click('mainBtn');
  actions = [{ match: id, id: 'later1', kind: 'later', target: b.ev('M.evs.find(e=>e.type==="try").id') }];
  b.w.onVisible(); await b.ev('touchlineChain'); await b.ev('touchlineChain');
  assert.equal(b.ev('M.evs.find(e=>e.type==="try").deferred'), true); actions = []; b.w.syncTouchline(); await b.ev('touchlineChain');
  assert.equal(snaps.at(-1).pending.length, 0, 'a set-aside conversion no longer blocks the Lock Screen'); assert.equal(b.$('outList').children.length, 1, 'it is still in the app');
  assert.deepEqual(b.errors, []);
});

test('an older, expired conversion never blocks a later score on the Lock Screen state', async () => {
  const cap = fakeNative(), b = await setup(cap), snaps = [];
  cap.Plugins.Touchline = { exchange: async ({ state }) => { snaps.push(JSON.parse(state)); return { actions: [] }; } };
  scoreTry(b, 'for', { scorer: 5, conv: 'later' }); b.adv(5 * MIN); b.tick();
  b.click('quickAg'); arm(b); b.w.syncTouchline(); await b.ev('touchlineChain');
  const s = snaps.at(-1); assert.equal(s.pending.length, 1, 'only the new try is offered'); assert.equal(s.pending[0].side, 'against');
  assert.equal(b.ev('M.evs.filter(e=>e.type==="try"&&e.conv==="pending").length'), 2, 'the older one is still pending in the app, never auto-resolved');
});

test('Y: an install from an older build upgrades without losing data; unfinished tries are picked up; history is untouched', async () => {
  const b1 = await setup(); scoreTry(b1, 'for', { scorer: 4, conv: 'made', kicker: 10 }); b1.w.finishMatch();
  const old = JSON.parse(JSON.stringify(b1.ev('store.getHistory()')));
  const b2 = await boot({ noSupabase: true, seed: b1.store() });
  assert.deepEqual(JSON.parse(JSON.stringify(b2.ev('store.getHistory()'))), old, 'history is byte-for-byte what the old build wrote');
  // a live match saved by Build 6 (flags from that build, no workflow fields from this one)
  const b3 = await setup(); b3.click('quickFor'); arm(b3); b3.w.persistMatch();
  const seed = b3.store(), key = Object.keys(seed).find(k => /^rk3u?_?.*match$/.test(k) && !/hist|pending/.test(k)), m = JSON.parse(seed[key]), t = m.evs.find(e => e.type === 'try');
  delete t.deferred; t.scorerStepPending = true; seed[key] = JSON.stringify(m);
  const b4 = await boot({ noSupabase: true, seed, now: b3.w.__now + 2000 });
  assert.equal(b4.$('scoreFor').textContent, '5'); assert.ok(!b4.$('scorePanel').hidden); assert.match(b4.$('spTitle').textContent, /Who scored/);
  assert.deepEqual(b4.errors, []);
});

test('Z: with haptics OFF and no notification permission nothing vibrates, nothing is scheduled, and scoring still works', async () => {
  const cap = fakeNative('denied'), b = await setup(cap); b.w.onToggleHaptics(false); const n = cap.nlog.length;
  scoreTry(b, 'for', { scorer: 3, conv: 'made', kicker: 10 }); kick(b, 'against', 'pengoal');
  assert.equal(b.$('scoreFor').textContent, '7'); assert.equal(b.$('scoreAg').textContent, '3');
  assert.ok(!cap.nlog.slice(n).some(x => /^(impact|notification|vibrate)/.test(x)), 'no haptic of any kind'); assert.equal(cap.pending.size, 0);
});

test('opposition scoring is identical to the home workflow: no setting, shirt number asked, Unknown is a complete answer and never nags', async () => {
  const b = await setup(); assert.equal(b.$('setRecordOpp'), null, 'the "Record opposition players" setting is retired');
  b.click('quickAg'); assert.match(b.$('spTitle').textContent, /Who scored/); assert.equal(b.$('scorerGrid').children.length, 25, 'default 1–23 grid, Other, Unknown (no team sheet needed)');
  arm(b); playerBtn(b, 'scorerGrid', 14).click(); assert.equal(b.ev('M.evs.at(-1).scorer'), 14); assert.equal(b.ev('M.evs.at(-1).scorerName'), '');
  arm(b); b.click('spMissed'); arm(b); assert.equal(b.$('scorePanel').hidden, false, 'result recorded first, then the kicker is asked'); unk(b);
  assert.equal(b.$('outList').children.length, 0, 'an explicit "unknown" is a complete answer');
  b.adv(2000); b.click('quickAg'); arm(b); unk(b); arm(b); b.click('spNone'); assert.equal(b.$('outList').children.length, 0); assert.equal(b.$('tlEditBadge').hidden, true);
  assert.match(b.$('tlBody').textContent, /Try by #14/);
});

test('a double tap on + Try is one try; the panel ignores a ghost tap in its first moments; legitimate successive scores are not slowed', async () => {
  const b = await setup();
  b.click('quickFor'); b.click('quickFor'); assert.equal(b.ev('M.evs.filter(e=>e.type==="try").length'), 1);
  unk(b); assert.match(b.$('spTitle').textContent, /Who scored/, 'ghost tap on Skip ignored'); arm(b); unk(b); assert.match(b.$('spTitle').textContent, /conversion/);
  arm(b); b.click('spNone'); pickGoal(b,'against','pengoal'); assert.equal(b.$('scoreAg').textContent, '3', 'the other team can score straight away');
  arm(b); unk(b); b.adv(300); pickGoal(b,'against','dropgoal'); assert.equal(b.$('scoreAg').textContent, '6');
});

test('the temporary UNDO says what it reverses: a whole sequence, or one event, and the permanent Undo is unchanged', async () => {
  const b = await setup(); pickGoal(b,'against','pengoal'); assert.match(b.$('undoBarT').textContent, /Penalty goal · Blues \+3/); arm(b); unk(b);
  scoreTry(b, 'for', { scorer: 4, conv: 'made', kicker: 10 }); assert.match(b.$('undoBarT').textContent, /\+7 · try \+ conversion/);
  assert.match(undoLastText(b), /Undo last event · Conversion/, 'Undo last event (in Edit) = the single last event');
  b.click('undoBarB'); assert.equal(b.$('scoreFor').textContent, '0'); assert.equal(b.$('scoreAg').textContent, '3'); assert.ok(b.$('undoBar').hidden);
  assert.equal(b.ev('M.evs.filter(e=>e.type==="pengoal").length'), 1);
});

test('penalty try via the panel cancels reminders and leaves nothing outstanding, and undo reverses it completely', async () => {
  const cap = fakeNative(), b = await setup(cap); penTry(b, 'for');
  assert.equal(b.$('scoreFor').textContent, '7'); assert.equal(b.$('outList').children.length, 0); assert.ok(b.$('scorePanel').hidden);
  b.click('undoBarB'); assert.equal(b.$('scoreFor').textContent, '0'); assert.equal(b.ev('M.evs.filter(e=>e.type!=="sys").length'), 0);
});

test('Build 8: returning after three minutes never replays the final pulse', async () => {
  const cap = fakeNative(), b = await setup(cap);
  b.click('quickAg'); arm(b); b.click('spReturn');
  const n = cap.nlog.length;
  b.adv(180000); b.w.onVisible(); b.tick();
  assert.equal(cap.nlog.slice(n).filter(x => /vibrate|impact:|notification:/.test(x)).length, 0);
  assert.equal(b.ev('M.evs.at(-1).conv'), 'pending');
  assert.equal(b.$('scoreAg').textContent, '5');
});
for (const [button, goalType] of [['penFor', 'pengoal'], ['dropFor', 'dropgoal']]) {
  test('Build 8: ' + button + ' survives interruption, explicit return and selection', async () => {
    const b = await setup(); pickGoal(b, 'for', goalType);
    const reload = async page => boot({ noSupabase:true, seed:page.store(), now:page.w.__now + 1000 });
    const c = await reload(b);
    assert.equal(c.$('scorePanel').dataset.stage, 'kicker');
    arm(c); c.click('spReturn');
    const d = await reload(c);
    assert.ok(d.$('scorePanel').hidden);
    assert.equal(d.$('outList').children.length, 1);
    d.$('outList').firstChild.click(); arm(d); playerBtn(d,'kickerGrid',10).click();
    assert.equal(d.ev('M.evs.at(-1).kicker'), 10);
    assert.equal(d.$('scoreFor').textContent, '3');
    assert.equal(d.$('outList').children.length, 0);
    assert.deepEqual(d.errors, []);
  });
}
test('Build 8: unknown kicker is complete; changing scorer preserves points and original deadline', async () => {
  const b = await setup(); pickGoal(b,'for','pengoal'); arm(b); unk(b);
  assert.equal(b.ev('M.evs.at(-1).kickerUnknown'), true);
  assert.equal(b.$('outList').children.length,0);
  b.click('quickFor'); arm(b); playerBtn(b,'scorerGrid',4).click();
  assert.match(b.$('spChangeScorer').textContent,/#4/);
  b.adv(15000); b.click('spChangeScorer'); arm(b); playerBtn(b,'scorerGrid',14).click();
  assert.equal(b.ev('M.evs.at(-1).scorer'),14);
  assert.equal(b.$('scoreFor').textContent,'8');
  assert.equal(b.$('spClock').textContent,'00:45');
  assert.deepEqual(b.errors,[]);
});
