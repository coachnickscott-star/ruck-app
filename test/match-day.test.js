const test = require('node:test');
const assert = require('node:assert/strict');
const { boot, startQuick, fakeNative, MIN, arm, playerBtn, panelOpen, scoreTry, penTry, kick, pickGoal, unk, undoLastEvent } = require('./helpers');
const T = require('../www/js/teams');
const setup = async cap => {
  const b = await boot({ noSupabase:true, capacitor:cap });
  await startQuick(b); b.click('mainBtn'); b.adv(12 * MIN); b.tick(); return b;
};

test('league search combines both fixture sides, ranks teams first and deduplicates XV aliases', () => {
  const data = { teams:[{ name:'Windsor 2', club:'Windsor RFC' }], fixtures:[{home:'Windsor II',away:'Chinnor 4'},{home:'Maidenhead 2',away:'Windsor RFC 2nd XV'}] };
  assert.deepEqual(T.suggest('Wind',data),['Windsor 2','Windsor RFC']);
  assert.deepEqual(T.suggest('Chinnor IV',data),['Chinnor 4']);
  assert.deepEqual(T.suggest('Maidenhead II',data),['Maidenhead 2']);
});

test('tap a try twice, complete at the break and explicitly acknowledge an unknown scorer', async () => {
  const b = await setup();
  b.click('quickFor'); b.click('quickFor'); arm(b); b.click('spReturn');          // the second tap is ignored: the scoring buttons are replaced by the panel
  assert.equal(b.$('scoreFor').textContent,'5'); assert.equal(b.ev('M.evs.filter(e=>e.type==="try").length'),1);
  assert.equal(b.ev('store.getActiveMatch().evs.at(-1).conv'),'pending');
  b.ev('E.endFirstHalf(M,Date.now()); syncMatchUI()');
  b.click('tlEdit'); b.click('tleReview'); b.$('scoreChecks').firstChild.click();
  b.$('edConv').value='made'; b.$('edPlayer').value='unknown'; b.click('edSave');
  assert.equal(b.$('scoreFor').textContent,'7');
  assert.equal(b.$('outList').children.length,0);
  assert.equal(b.ev('M.evs.find(e=>e.type==="try").scorerUnknown'),true);
  assert.deepEqual(b.errors,[]);
});

test('missed score goes before a later try, future entry is rejected and cancellation is safe', async () => {
  const b = await setup(); const t = b.ev('Date.now()'); b.click('quickAg'); arm(b); b.click('spReturn'); b.at(t);
  b.click('tlEdit'); b.click('tleAdd'); b.$('edMin').value='13'; b.click('edSave');
  assert.match(b.$('edErr').textContent,/later/);
  b.$('edOffsets').lastChild.click(); b.$('edPlayer').value='14'; b.$('edConv').value='made'; b.click('edSave');
  assert.equal(b.ev('M.evs.map(e=>e.type).join()'),'sys,try,conversion,try');
  assert.equal(b.ev('M.evs[1].ts'),7*MIN); assert.equal(b.ev('M.evs[1].scorer'),14);
  assert.equal(b.$('scoreFor').textContent,'7');
  b.click('tlEdit'); b.click('tleAdd'); b.w.closeOvl('ovl-ev-edit'); assert.equal(b.ev('M.evs.length'),4);
  undoLastEvent(b);
  assert.equal(b.$('scoreFor').textContent,'0'); assert.equal(b.$('scoreAg').textContent,'5');
  assert.deepEqual(b.errors,[]);
});

test('widget replay on unlock is idempotent, includes conversion and ignores another match', async () => {
  const cap = fakeNative(), b = await setup(cap);
  const id = b.ev('M.id'), saved = [];
  const actions = [{ match:id,id:'tap1',kind:'try',side:'for',ts:MIN,time:b.ev('Date.now()') },
    {match:id,id:'tap2',kind:'made',target:'tap1'}, {match:'old',id:'tap3',kind:'try',side:'against',ts:MIN}];
  cap.Plugins.Touchline = { exchange:async ({state}) => { saved.push(JSON.parse(state)); return {actions}; } };
  b.w.onVisible(); await b.ev('touchlineChain'); await b.ev('touchlineChain');
  assert.equal(b.ev('store.getActiveMatch().evs.length'),3);
  assert.equal(b.$('scoreFor').textContent,'7'); assert.equal(b.$('scoreAg').textContent,'0');
  assert.deepEqual(saved.at(-1).ack,['tap1','tap2']);
  assert.equal(b.ev('M.evs.find(e=>e.id==="tap1").scorerStepPending'),true,'the scorer is asked for when the app is next opened');
  assert.deepEqual(b.errors,[]);
});

test('full-time correction saves a converted try to history and preserves the final whistle', async () => {
  const b = await setup();
  b.w.finishMatch();
  b.click('tlEdit'); b.click('tleAdd'); b.$('edMin').value='9'; b.$('edConv').value='made'; b.click('edSave');
  assert.equal(b.ev('store.getHistory()[0].scFor'),7);
  assert.equal(b.ev('store.getHistory()[0].evs.at(-1).type'),'sys');
  assert.equal(b.ev('store.getHistory().length'),1);
  assert.deepEqual(b.errors,[]);
});

test('a late score at the whistle precedes the half-time marker even at equal timestamps', async () => {
  const b = await setup();
  b.ev('E.endFirstHalf(M,Date.now()); syncMatchUI()');
  b.click('tlEdit'); b.click('tleAdd'); assert.equal(b.$('edConv').value, 'pending'); b.click('edSave');
  assert.equal(b.ev('M.evs.map(e=>e.type).join()'),'sys,try,sys');
  assert.equal(b.ev('M.evs[1].ts'),12*MIN);
});


test('team try immediately records five and opens the scorer step, then conversion with a 60 second countdown that never restarts', async () => {
  const cap = fakeNative(), b = await setup(cap);
  b.click('quickFor');
  assert.equal(b.$('scoreFor').textContent,'5');                                        // saved and shown before anything else
  assert.equal(b.ev('store.getActiveMatch().evs.at(-1).type'),'try');
  assert.ok(!b.$('scorePanel').hidden); assert.equal(b.$('ovl-who').classList.contains('show'),false, 'no full-screen overlay');
  assert.match(b.$('spTitle').textContent,/Who scored/); assert.equal(b.$('scorerGrid').children.length,25, '1–23, Other, Unknown');
  assert.equal(b.$('spPenTry').hidden,false); assert.ok(b.$('scorerGrid').querySelector('.sc-unk'));
  assert.match(b.$('spClock').textContent,/^01:0[0-9]$|^00:5[5-9]$/);
  b.$('scorerGrid').children[13].click();                                              // ghost-tap guard: ignored in the first 350 ms
  assert.equal(b.ev('M.evs.at(-1).scorer'),null);
  arm(b); b.$('scorerGrid').children[13].click();
  assert.equal(b.ev('M.evs.at(-1).scorer'),14);
  assert.match(b.$('spTitle').textContent,/conversion/);
  const t0 = b.ev('M.evs.at(-1).at'); b.adv(10000 - (b.ev('Date.now()') - t0)); b.tick();
  assert.equal(b.$('spClock').textContent,'00:50');
  b.adv(50000); b.tick();
  assert.match(b.$('spClock').textContent,/Conversion time elapsed/); assert.ok(b.$('spClock').classList.contains('elapsed'));
  assert.equal(b.ev('M.evs.at(-1).conv'),'pending'); assert.equal(b.$('scoreFor').textContent,'5','never auto-changed at expiry');
  b.click('spMade');
  assert.equal(b.$('scoreFor').textContent,'7');
  assert.match(b.$('spTitle').textContent,/Who kicked it/);
  arm(b); b.$('kickerGrid').children[9].click();
  assert.equal(b.ev('M.evs.at(-1).kicker'),10); assert.ok(b.$('scorePanel').hidden);
  assert.equal(b.ev('M.evs.filter(e=>e.type==="conversion").length'),1);
  assert.deepEqual(b.errors,[]);
});
test('penalty try is one seven point event and no conversion; opposition kicks follow the same two-tap workflow, then the kicker', async () => {
  const b = await setup();
  penTry(b, 'against');
  assert.equal(b.$('scoreAg').textContent,'7'); assert.equal(b.ev('M.evs.at(-1).type'),'penaltytry');
  assert.ok(b.$('scorePanel').hidden); assert.equal(b.ev('M.evs.filter(e=>e.type==="try").length'),0);
  b.adv(1000); pickGoal(b,'against','pengoal'); assert.equal(b.$('scoreAg').textContent,'10'); assert.equal(b.$('scorePanel').dataset.stage,'kicker', 'opposition penalty: same kicker step as the home team'); arm(b); unk(b);
  b.adv(1000); pickGoal(b,'against','dropgoal'); assert.equal(b.$('scoreAg').textContent,'13'); assert.equal(b.$('scorePanel').dataset.stage,'kicker'); arm(b); unk(b);
  b.adv(1000); pickGoal(b,'for','pengoal'); assert.equal(b.$('scoreFor').textContent,'3');       // recorded first…
  assert.ok(!b.$('scorePanel').hidden); arm(b); b.$('kickerGrid').children[9].click();  // …then the kicker
  assert.equal(b.ev('M.evs.find(e=>e.type==="pengoal"&&e.side==="for").kicker'),10);
  assert.deepEqual(b.errors,[]);
});
test('interrupted scorer and kicker resume directly without Review Scores; the clock never restarts', async () => {
  const cap=fakeNative(), b=await setup(cap);
  b.click('quickFor'); arm(b); b.click('spReturn');                                    // coach sets it aside
  assert.equal(b.$('outList').children.length,1); assert.match(b.$('outList').textContent,/Scorer/);
  b.adv(25000); b.tick(); assert.match(b.$('outList').textContent,/3\ds|2\ds/);
  b.$('outList').firstChild.click(); assert.match(b.$('spClock').textContent,/^00:3\d$/, 'same deadline, not a fresh minute');
  arm(b); b.$('scorerGrid').children[4].click(); arm(b); b.click('spMade');
  assert.equal(b.$('scoreFor').textContent,'7'); assert.equal(b.ev('store.getActiveMatch().evs.find(e=>e.type==="try").kickerPending'),true);
  arm(b); b.click('spReturn');                                                          // leave the kicker for later
  assert.match(b.$('outList').textContent,/Kicker/);
  b.adv(5000); b.$('outList').firstChild.click(); arm(b); unk(b);
  assert.equal(b.$('outList').children.length,0); assert.equal(b.ev('M.evs.find(e=>e.type==="try").kickerUnknown'),true);
  const n=cap.nlog.length; b.adv(60000); b.tick(); assert.equal(cap.nlog.length,n);
  assert.equal(b.$('scoreFor').textContent,'7'); assert.deepEqual(b.errors,[]);
});
