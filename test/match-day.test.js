const test = require('node:test');
const assert = require('node:assert/strict');
const { boot, startQuick, fakeNative, MIN } = require('./helpers');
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
  b.click('quickFor'); b.click('quickFor');
  assert.equal(b.$('scoreFor').textContent,'5');
  assert.equal(b.ev('store.getActiveMatch().evs.at(-1).conv'),'pending');
  b.ev('E.endFirstHalf(M,Date.now()); syncMatchUI()');
  b.click('reviewScores'); b.$('scoreChecks').firstChild.click();
  b.$('edConv').value='made'; b.$('edPlayer').value='unknown'; b.click('edSave');
  assert.equal(b.$('scoreFor').textContent,'7');
  assert.equal(b.$('scoreTask').style.display,'none');
  assert.equal(b.ev('M.evs.find(e=>e.type==="try").scorerUnknown'),true);
  assert.deepEqual(b.errors,[]);
});

test('missed score goes before a later try, future entry is rejected and cancellation is safe', async () => {
  const b = await setup(); b.click('quickAg');
  b.click('missedScore'); b.$('edMin').value='13'; b.click('edSave');
  assert.match(b.$('edErr').textContent,/later/);
  b.$('edOffsets').lastChild.click(); b.$('edPlayer').value='14'; b.$('edConv').value='made'; b.click('edSave');
  assert.equal(b.ev('M.evs.map(e=>e.type).join()'),'sys,try,conversion,try');
  assert.equal(b.ev('M.evs[1].ts'),7*MIN); assert.equal(b.ev('M.evs[1].scorer'),14);
  assert.equal(b.$('scoreFor').textContent,'7');
  b.click('missedScore'); b.w.closeOvl('ovl-ev-edit'); assert.equal(b.ev('M.evs.length'),4);
  b.click('undoBtn');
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
  assert.deepEqual(saved.at(-1).ack,['tap1','tap2']); assert.equal(saved.at(-1).scorers,1);
  assert.deepEqual(b.errors,[]);
});

test('full-time correction saves a converted try to history and preserves the final whistle', async () => {
  const b = await setup();
  b.w.finishMatch();
  b.click('missedScore'); b.$('edMin').value='9'; b.$('edConv').value='made'; b.click('edSave');
  assert.equal(b.ev('store.getHistory()[0].scFor'),7);
  assert.equal(b.ev('store.getHistory()[0].evs.at(-1).type'),'sys');
  assert.equal(b.ev('store.getHistory().length'),1);
  assert.deepEqual(b.errors,[]);
});

test('a late score at the whistle precedes the half-time marker even at equal timestamps', async () => {
  const b = await setup();
  b.ev('E.endFirstHalf(M,Date.now()); syncMatchUI()');
  b.click('missedScore'); assert.equal(b.$('edConv').value, 'pending'); b.click('edSave');
  assert.equal(b.ev('M.evs.map(e=>e.type).join()'),'sys,try,sys');
  assert.equal(b.ev('M.evs[1].ts'),12*MIN);
});
