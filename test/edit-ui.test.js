// Editing events through the real UI (jsdom): dialog flow, score/timeline/history consistency, undo + delete preserved.
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot, startQuick, playerBtn, confirmYes, flush, MIN } = require('./helpers.js');

async function scoreTry(b, side, num, conv, kicker) {
  b.w.beginScore('try'); b.w.setWhoTeam(side); playerBtn(b, 'scorerGrid', num).click();
  if (conv === 'made' || conv === 'missed') { b.w.resolveConv(conv === 'made'); playerBtn(b, 'kickerGrid', kicker).click(); } else b.w.resolveConv(conv === 'none' ? null : 'later');
}
const rowFor = (b, i) => b.w.document.querySelectorAll('#tlBody .tl-row')[i];
const tryId = b => b.ev("M.evs.find(e => e.type === 'try').id");
const openEdit = (b, id) => { b.w.openEvOpts(id); b.$('evOptEdit').click(); };
const score = b => [b.$('scoreFor').textContent, b.$('scoreAg').textContent];

test('timeline row → options → Edit; changing team moves points, conversion and the timeline label', async () => {
  const b = await boot({ noSupabase: true }); await startQuick(b); b.click('mainBtn'); b.adv(5 * MIN); b.tick();
  await scoreTry(b, 'for', 4, 'made', 10); assert.deepEqual(score(b), ['7', '0']);
  const id = tryId(b); openEdit(b, id);
  assert.ok(b.$('ovl-ev-edit').classList.contains('show')); assert.equal(b.$('edTeamFor').getAttribute('aria-pressed'), 'true'); assert.equal(b.$('edPlayer').value, '4'); assert.equal(b.$('edConv').value, 'made'); assert.equal(b.$('edKicker').value, '10');
  b.$('edTeamAg').click(); assert.equal(b.$('edTeamAg').getAttribute('aria-pressed'), 'true'); assert.equal(b.$('edPlayer').value, '', 'player cleared when team changes');
  b.$('edPlayer').value = '7'; b.$('edKicker').value = '2'; b.$('edSave').click();
  assert.deepEqual(score(b), ['0', '7']); assert.ok(!b.$('ovl-ev-edit').classList.contains('show'));
  const rows = [...b.w.document.querySelectorAll('#tlBody .tl-row')].map(r => r.textContent); assert.ok(rows.some(t => /Try by #7/.test(t) && /Blues/.test(t))); assert.ok(rows.some(t => /Conversion by #2/.test(t)));
  assert.equal(b.ev('E.score(M).against'), 7); assert.equal(JSON.parse(b.store().rk3_match).evs.find(e => e.type === 'try').side, 'against', 'persisted');
});
test('tapping a conversion row opens its try; type change to penalty goal drops the conversion', async () => {
  const b = await boot({ noSupabase: true }); await startQuick(b); b.click('mainBtn'); b.adv(MIN);
  await scoreTry(b, 'for', 4, 'made', 10);
  const convId = b.ev("M.evs.find(e => e.type === 'conversion').id"); b.w.openEvOpts(convId); assert.match(b.$('evOptTitle').textContent, /^Try by/); b.$('evOptEdit').click();
  b.$('edType').value = 'pengoal'; b.$('edType').dispatchEvent(new b.w.Event('change', { bubbles: true }));
  assert.equal(b.$('edConvRow').style.display, 'none'); assert.equal(b.$('edPlayerLbl').textContent, 'Kicker');
  b.$('edPlayer').value = '10'; b.$('edSave').click(); assert.deepEqual(score(b), ['3', '0']); assert.equal(b.ev("M.evs.filter(e => e.forTry).length"), 0);
  assert.match(b.w.document.querySelector('#tlBody').textContent, /Penalty goal by #10/);
});
test('minute edit validates; future minutes and blanks are refused with a message and nothing changes', async () => {
  const b = await boot({ noSupabase: true }); await startQuick(b); b.click('mainBtn'); b.adv(5 * MIN); b.tick(); await scoreTry(b, 'for', 4, 'none');
  openEdit(b, tryId(b)); b.$('edMin').value = '70'; b.$('edSave').click();
  assert.match(b.$('edErr').textContent, /later than the match/); assert.ok(b.$('ovl-ev-edit').classList.contains('show')); assert.equal(b.ev("M.evs.find(e => e.type === 'try').ts"), 5 * MIN);
  b.$('edMin').value = ''; b.$('edSave').click(); assert.match(b.$('edErr').textContent, /whole number/);
  b.$('edMin').value = '2'; b.$('edSave').click(); assert.equal(b.ev("M.evs.find(e => e.type === 'try').ts"), 2 * MIN);
  assert.ok(!b.$('ovl-ev-edit').classList.contains('show'));
});
test('yellow card edit: only team/player are offered, the live timer keeps its expiry', async () => {
  const b = await boot({ noSupabase: true }); await startQuick(b); b.click('mainBtn'); b.w.handleYC(); b.w.setWhoTeam('for'); playerBtn(b, 'scorerGrid', 4).click();
  const exp = b.ev('M.cards[0].expiresAtPlayedMs'); const evId = b.ev("M.evs.find(e => e.type === 'yc').id"); openEdit(b, evId);
  assert.equal(b.$('edTypeRow').style.display, 'none'); assert.equal(b.$('edMinRow').style.display, 'none'); assert.equal(b.$('edPlayerLbl').textContent, 'Player carded');
  b.$('edTeamAg').click(); b.$('edPlayer').value = '9'; b.$('edSave').click();
  assert.equal(b.ev('M.cards[0].side'), 'against'); assert.equal(b.ev('M.cards[0].playerNum'), 9); assert.equal(b.ev('M.cards[0].expiresAtPlayedMs'), exp);
  assert.equal(b.w.document.querySelectorAll('#ycPillsAg .yc-pill').length, 1); assert.equal(b.w.document.querySelectorAll('#ycPillsFor .yc-pill').length, 0);
});
test('after full time: edit corrects the score, the saved history record and the home list; reopen from history and edit again', async () => {
  const b = await boot({ noSupabase: true }); await startQuick(b); b.click('mainBtn'); b.adv(3 * MIN); b.tick(); await scoreTry(b, 'for', 4, 'made', 10);
  b.w.finishMatch(); assert.equal(b.ev('store.getHistory()[0].scFor'), 7);
  openEdit(b, tryId(b)); b.$('edConv').value = 'missed'; b.$('edConv').dispatchEvent(new b.w.Event('change', { bubbles: true })); b.$('edSave').click();
  assert.equal(b.ev('store.getHistory()[0].scFor'), 5); assert.equal(b.$('ftScore').textContent, 'Reds 5 – 0 Blues'); assert.equal(b.ev('store.getHistory().length'), 1); assert.ok(b.ev('store.getHistory()[0].editedAt'));
  b.w.returnHome();
  b.ev("S._selectedMatchId = store.getHistory()[0].id"); b.w.viewMatchTimeline();
  assert.ok(b.ev('M.viewOnly')); assert.deepEqual(score(b), ['5', '0']);
  openEdit(b, tryId(b)); b.$('edTeamAg').click(); b.$('edSave').click();
  assert.deepEqual([b.ev('store.getHistory()[0].scFor'), b.ev('store.getHistory()[0].scAg')], [0, 5]); assert.equal(b.$('ftScore').textContent, 'Reds 0 – 5 Blues');
});
test('history view: events can be edited even though the live squads are gone (numbers kept, names from the saved snapshot)', async () => {
  const b = await boot({ noSupabase: true }); b.ev("S.teams = []");
  b.w.openSetup(); b.$('setupForSel').value = '_other'; b.w.onSetupTeamSelect('for', '_other'); b.$('setupForName').value = 'Reds'; b.$('setupAgSel').value = '_other'; b.w.onSetupTeamSelect('against', '_other'); b.$('setupAgName').value = 'Blues'; b.w.startMatch();
  b.ev("M.mySquad = [{num:4,name:'Bea'},{num:9,name:'Cat'}]"); b.click('mainBtn'); b.adv(MIN); await scoreTry(b, 'for', 4, 'none'); b.w.finishMatch(); b.w.returnHome();
  assert.equal(b.ev('store.getHistory()[0].mySquad.length'), 2);
  b.ev("S._selectedMatchId = store.getHistory()[0].id"); b.w.viewMatchTimeline(); openEdit(b, tryId(b)); b.$('edPlayer').value = '9'; b.$('edSave').click();
  assert.equal(b.ev('store.getHistory()[0].evs.find(e => e.type === "try").scorerName'), 'Cat');
});
test('undo and delete still work after an edit; deleting an edited try also removes its conversion', async () => {
  const b = await boot({ noSupabase: true }); await startQuick(b); b.click('mainBtn'); b.adv(MIN);
  await scoreTry(b, 'for', 4, 'made', 10); await scoreTry(b, 'against', 7, 'none'); openEdit(b, tryId(b)); b.$('edTeamAg').click(); b.$('edSave').click(); assert.deepEqual(score(b), ['0', '12']);
  b.w.undoLast(); assert.deepEqual(score(b), ['0', '7']);
  b.w.openEvOpts(tryId(b)); b.w.evOptDelete(); confirmYes(b); assert.deepEqual(score(b), ['0', '0']); assert.equal(b.ev('M.evs.filter(e => e.type !== "sys").length'), 0);
});
test('edit sheet is a labelled dialog with labelled controls (VoiceOver)', async () => {
  const b = await boot({ noSupabase: true }); const d = b.w.document, sheet = b.$('ovl-ev-edit');
  assert.equal(sheet.getAttribute('role'), 'dialog'); assert.equal(sheet.getAttribute('aria-modal'), 'true'); assert.ok(d.getElementById(sheet.getAttribute('aria-labelledby')));
  ['edType', 'edPlayer', 'edMin', 'edConv', 'edKicker'].forEach(id => assert.ok(d.querySelector(`label[for="${id}"]`), 'label for ' + id));
  assert.ok(b.$('edTeamFor').hasAttribute('aria-pressed'));
});
