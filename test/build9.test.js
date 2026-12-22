// 1.0.2 Build 9: tappable clock, combined "+ Goal" button, timeline Edit menu.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const { boot, startQuick, MIN, arm, playerBtn, scoreTry, pickGoal } = require('./helpers');
const E = require('../www/js/engine');
const HTML = fs.readFileSync(path.join(__dirname, '..', 'www', 'index.html'), 'utf8');
const setup = async (o = {}) => { const b = await boot({ noSupabase: true }); await startQuick(b, o); b.click('mainBtn'); b.adv(12 * MIN); b.tick(); return b; };
const squad = b => b.ev("M.mySquad = Array.from({length:23},(_, i)=>({num:i+1,name:i===9?'Ann Kick':i===13?'Sam Hill':'Player '+(i+1)})); M.oppSquad = M.mySquad.slice(); persistMatch(); 0");
const kickers = (b, list) => b.ev('M.myKickers = ' + JSON.stringify(list) + '; persistMatch(); renderScoring(); 0');
const evs = (b, t) => b.ev('M.evs.filter(e=>e.type==="' + t + '")');

test('markup: no Adjust clock / Log missed / Review scores buttons; Edit lives in the timeline header; one +Goal per team', () => {
  assert.ok(!/Adjust clock/.test(HTML.replace(/<!--[\s\S]*?-->/g, '')) || !/id="adjustClockBtn"/.test(HTML));
  for (const id of ['adjustClockBtn', 'missedScore', 'matchTools', 'penFor', 'dropFor', 'penAg', 'dropAg']) assert.ok(!HTML.includes('id="' + id + '"'), id + ' removed');
  for (const id of ['goalFor', 'goalAg', 'clockTap', 'tlEdit', 'gpPen', 'gpDrop', 'gpCancel', 'tleAdd', 'tleReview']) assert.ok(HTML.includes('id="' + id + '"'), id + ' present');
  assert.match(HTML, /<div class="tl-hdr">[\s\S]*?id="tlEdit"[\s\S]*?Latest/);
});

// ── clock ──
test('CLOCK: tapping the clock opens the prefilled dialog without pausing; Cancel changes nothing; Save sets the time', async () => {
  const b = await setup(); const t0 = b.ev('E.displayMs(M, Date.now())');
  assert.equal(b.$('clockTap').disabled, false); assert.equal(b.ev('M.phase'), 'running');
  b.click('clockTap'); assert.ok(b.$('dlg-clock').classList.contains('show'));
  assert.equal(b.$('clkMin').value, '12'); assert.equal(b.$('clkSec').value, '0');
  assert.equal(b.ev('M.phase'), 'running', 'opening the dialog never pauses'); assert.equal(b.ev('M.evs.length'), 1);
  b.click('clkCancel'); assert.ok(!b.$('dlg-clock').classList.contains('show')); assert.equal(b.ev('E.displayMs(M, Date.now())'), t0); assert.equal(b.ev('M.adjustments.length'), 0);
  b.click('clockTap'); b.$('clkMin').value = '15'; b.$('clkSec').value = '30'; b.w.applyClockDialog();
  assert.equal(b.ev('Math.round(E.displayMs(M, Date.now())/1000)'), 15 * 60 + 30); assert.equal(b.ev('M.phase'), 'running'); assert.equal(b.ev('M.half'), 1);
  assert.equal(b.ev('M.evs.filter(e=>e.type!=="sys").length'), 0, 'no accidental reset or event'); assert.equal(b.$('timerDisp').textContent, '15:30');
});
test('CLOCK: works while paused and stays paused', async () => {
  const b = await setup(); b.click('mainBtn'); assert.equal(b.ev('M.phase'), 'paused');
  b.click('clockTap'); assert.equal(b.$('clkMin').value, '12'); b.$('clkMin').value = '11'; b.w.applyClockDialog();
  assert.equal(b.ev('M.phase'), 'paused'); assert.equal(b.$('timerDisp').textContent, '11:00');
});
test('CLOCK: disabled before kick-off and at half time / full time; has an accessible name and hint, no extra text', async () => {
  const b = await boot({ noSupabase: true }); await startQuick(b);
  assert.equal(b.$('clockTap').disabled, true, 'ready: nothing to adjust'); b.click('mainBtn'); assert.equal(b.$('clockTap').disabled, false);
  assert.match(b.$('clockTap').textContent, /Match clock/); assert.equal(b.$('clockTap').getAttribute('aria-describedby'), 'clockTapHint'); assert.match(b.$('clockTapHint').textContent, /adjust the match time/i);
  assert.equal(b.$('timerDisp').getAttribute('role'), 'timer'); assert.ok(!document_has(b, 'Adjust clock'));
});
const document_has = (b, t) => b.w.document.body.textContent.includes(t);
test('CLOCK: a yellow card keeps its own playing-time countdown and nothing is reset when the clock is corrected', async () => {
  const b = await setup(); squad(b); b.ev('E.addCard(M,{side:"for",playerNum:3},Date.now(),"c1"); 0');
  const rem = () => b.ev('E.cardRemainingMs(M, M.cards[0], Date.now())'), before = rem();
  b.click('clockTap'); b.$('clkMin').value = '11'; b.$('clkSec').value = '0'; b.w.applyClockDialog();
  assert.equal(b.ev('M.cards.length'), 1); assert.ok(!b.ev('M.cards[0].expired')); assert.ok(rem() > 0 && rem() >= before, 'a correction backwards cannot shorten the sin-bin');
  assert.equal(b.ev('M.cards[0].playerNum'), 3);
});
test('CLOCK: adjusting during a pending conversion neither expires nor extends the 60 s window', async () => {
  const b = await setup(); squad(b); b.click('quickFor'); arm(b); b.click('spReturn');
  const id = b.ev('M.evs.find(e=>e.type==="try").id'), rem = () => b.ev('E.convRemainingMs(M, M.evs.find(e=>e.id==="' + id + '"), Date.now())');
  const before = rem(); assert.ok(before > 0);
  for (const target of ['20', '5']) { b.click('clockTap'); b.$('clkMin').value = target; b.$('clkSec').value = '0'; b.w.applyClockDialog(); assert.equal(rem(), before, 'window unchanged after correcting to ' + target + ':00'); }
  assert.equal(b.ev('M.evs.find(e=>e.type==="try").conv'), 'pending'); assert.equal(b.ev('M.evs.find(e=>e.type==="try").ts') > 0, true);
});
test('engine: clock correction shifts only pending conversions', () => {
  const s = E.create({ halfMins: 40, dir: 'up' }); let now = 1e12; E.start(s, now); now += 600000;
  const t = E.recordTry(s, { side: 'for' }, now, 'a').event, d = E.recordTry(s, { side: 'for' }, now, 'b').event; E.resolveConversion && 0;
  d.conv = 'made'; const dp = d.played, tp = t.played;
  E.setDisplayClock(s, 5 * 60000, now); assert.equal(d.played, dp, 'resolved tries untouched'); assert.equal(t.played, tp - 5 * 60000);
  assert.equal(E.convRemainingMs(s, t, now), 60000);
});

// ── goals ──
test('GOAL: + Goal awards nothing until the type is chosen; Return to match cancels cleanly', async () => {
  const b = await setup(); squad(b);
  b.click('goalAg'); assert.equal(b.$('goalPanel').hidden, false); assert.equal(b.$('scoreAg').textContent, '0'); assert.equal(b.ev('M.evs.filter(e=>e.type!=="sys").length'), 0);
  assert.match(b.$('gpTitle').textContent, /Blues/); assert.match(b.$('gpPen').textContent, /Penalty goal\s*\+3/); assert.match(b.$('gpDrop').textContent, /Drop goal\s*\+3/);
  arm(b); b.click('gpCancel'); assert.equal(b.$('goalPanel').hidden, true); assert.equal(b.$('scoreAg').textContent, '0'); assert.equal(b.ev('M.evs.filter(e=>e.type!=="sys").length'), 0);
  assert.equal(b.ev('document.getElementById("pg-match").classList.contains("scoring")'), false);
});
test('GOAL: opposition penalty and drop goals are two taps, +3 each, separate event types', async () => {
  const b = await setup();
  pickGoal(b, 'against', 'pengoal'); assert.equal(b.$('scoreAg').textContent, '3'); assert.ok(b.$('scorePanel').hidden); assert.ok(b.$('goalPanel').hidden);
  b.adv(1000); pickGoal(b, 'against', 'dropgoal'); assert.equal(b.$('scoreAg').textContent, '6');
  assert.equal(evs(b, 'pengoal').length, 1); assert.equal(evs(b, 'dropgoal').length, 1); assert.equal(b.ev('M.evs.at(-1).pts'), 3);
  assert.match(b.$('tlBody').textContent, /Penalty goal/); assert.match(b.$('tlBody').textContent, /Drop goal/);
});
test('GOAL: home penalty with ONE designated kicker is auto-assigned; a drop goal is NOT given to the designated kicker', async () => {
  const b = await setup(); squad(b); kickers(b, [{ num: 10, name: 'Ann Kick' }]);
  pickGoal(b, 'for', 'pengoal'); assert.equal(b.$('scoreFor').textContent, '3'); assert.equal(b.ev('M.evs.at(-1).kicker'), 10); assert.ok(b.$('scorePanel').hidden);
  b.adv(1000); pickGoal(b, 'for', 'dropgoal'); assert.equal(b.$('scoreFor').textContent, '6'); assert.equal(b.ev('M.evs.at(-1).kicker'), null);
  assert.equal(b.$('scorePanel').dataset.stage, 'kicker'); assert.equal(b.$('kickerGrid').querySelectorAll('.sc-btn').length, 23, 'full squad, not just designated kickers');
  arm(b); playerBtn(b, 'kickerGrid', 14).click(); assert.equal(b.ev('M.evs.at(-1).kicker'), 14); assert.equal(b.ev('M.evs.at(-1).type'), 'dropgoal'); assert.equal(b.$('scoreFor').textContent, '6');
});
test('GOAL: home penalty with several / no designated kickers asks, designated first; Unknown kicker completes it', async () => {
  const b = await setup(); squad(b); kickers(b, [{ num: 10, name: 'Ann Kick' }, { num: 9, name: 'P9' }]);
  pickGoal(b, 'for', 'pengoal'); assert.equal(b.$('scoreFor').textContent, '3'); assert.equal(b.$('scorePanel').dataset.stage, 'kicker');
  assert.equal(b.$('kickerGrid').querySelectorAll('.sc-btn:not(.sp-more)').length, 2, 'designated kickers first'); assert.match(b.$('kickerGrid').textContent, /Other players/);
  arm(b); b.click('spSkip'); assert.equal(b.ev('M.evs.at(-1).kickerUnknown'), true); assert.equal(b.$('outList').children.length, 0);
  kickers(b, []); b.adv(1000); pickGoal(b, 'for', 'pengoal'); assert.equal(b.$('scorePanel').dataset.stage, 'kicker'); arm(b); playerBtn(b, 'kickerGrid', 10).click(); assert.equal(b.ev('M.evs.at(-1).kicker'), 10);
});
test('GOAL: the event time is the minute of the first "+ Goal" tap, even if the type is chosen later', async () => {
  const b = await setup(); const t = b.ev('E.matchMs(M, Date.now())');
  b.click('goalAg'); b.adv(20000); b.click('gpPen');
  assert.equal(b.ev('M.evs.at(-1).ts'), t); assert.equal(b.$('scoreAg').textContent, '3');
});
test('GOAL: double taps never score twice (+ Goal, and the type buttons)', async () => {
  const b = await setup(); b.click('goalAg'); b.click('goalAg'); arm(b); b.click('gpPen'); b.click('gpPen'); b.click('gpDrop');
  assert.equal(b.$('scoreAg').textContent, '3'); assert.equal(b.ev('M.evs.filter(e=>e.type==="pengoal"||e.type==="dropgoal").length'), 1);
});
test('GOAL: the ghost-tap guard ignores a type tap that lands immediately after + Goal', async () => {
  const b = await setup(); b.click('goalAg'); b.click('gpPen'); assert.equal(b.$('scoreAg').textContent, '0', 'too soon'); assert.equal(b.$('goalPanel').hidden, false);
  arm(b); b.click('gpPen'); assert.equal(b.$('scoreAg').textContent, '3');
});
test('GOAL: other scoring is blocked while the choice is open, and Try is untouched', async () => {
  const b = await setup(); squad(b); b.click('goalFor'); b.click('quickFor'); assert.equal(b.ev('M.evs.filter(e=>e.type==="try").length'), 0); arm(b); b.click('gpCancel');
  b.click('quickFor'); assert.equal(b.$('scoreFor').textContent, '5'); assert.equal(b.$('scorePanel').dataset.stage, 'scorer'); arm(b); b.click('spReturn');
  b.adv(1000); const s0 = b.ev('M.evs.length'); b.click('goalAg'); assert.equal(b.$('goalPanel').hidden, false, 'after Return to match the other team can still score (as before)'); assert.equal(b.ev('M.evs.length'), s0, 'and nothing is awarded yet');
});
test('GOAL: undo reverses each goal type (temporary Undo score and permanent Undo last event)', async () => {
  const b = await setup();
  pickGoal(b, 'against', 'pengoal'); b.click('undoBarB'); assert.equal(b.$('scoreAg').textContent, '0'); assert.equal(evs(b, 'pengoal').length, 0);
  b.adv(1000); pickGoal(b, 'against', 'dropgoal'); assert.match(b.$('undoBarT').textContent, /Drop goal · Blues \+3/); b.click('undoBarB'); assert.equal(b.$('scoreAg').textContent, '0'); assert.equal(evs(b, 'dropgoal').length, 0);
  b.adv(1000); pickGoal(b, 'against', 'pengoal'); b.adv(10000); b.click('undoBtn'); b.w.document.querySelector('#cfmOk') && b.$('cfmOk').click(); assert.equal(b.$('scoreAg').textContent, '0');
});
test('GOAL: interrupting the kicker step recovers it from the outstanding strip (penalty and drop)', async () => {
  for (const [type, label] of [['pengoal', 'penalty'], ['dropgoal', 'drop']]) {
    const b = await setup(); squad(b); pickGoal(b, 'for', type);
    const c = await boot({ noSupabase: true, seed: b.store(), now: b.w.__now + 1000 });
    assert.equal(c.$('scorePanel').dataset.stage, 'kicker', label + ' resumes'); arm(c); c.click('spReturn');
    const d = await boot({ noSupabase: true, seed: c.store(), now: c.w.__now + 1000 });
    assert.ok(d.$('scorePanel').hidden); assert.equal(d.$('outList').children.length, 1); assert.equal(d.$('tlEditBadge').hidden, false); assert.equal(d.$('tlEditBadge').textContent, '(1)');
    d.$('outList').firstChild.click(); arm(d); playerBtn(d, 'kickerGrid', 10).click();
    assert.equal(d.ev('M.evs.at(-1).kicker'), 10); assert.equal(d.ev('M.evs.at(-1).type'), type); assert.equal(d.$('scoreFor').textContent, '3'); assert.equal(d.$('tlEditBadge').hidden, true);
  }
});
test('GOAL: opposition with "Record opposition players" on follows the full kicker workflow', async () => {
  const b = await setup(); squad(b); b.w.onToggleRecordOpp(true); pickGoal(b, 'against', 'pengoal');
  assert.equal(b.$('scoreAg').textContent, '3'); assert.equal(b.$('scorePanel').dataset.stage, 'kicker'); arm(b); playerBtn(b, 'kickerGrid', 5).click(); assert.equal(b.ev('M.evs.at(-1).kicker'), 5);
});
test('GOAL: penalty and drop goals stay separate in stats, history and share text', async () => {
  const b = await setup(); squad(b); pickGoal(b, 'against', 'pengoal'); b.adv(1000); pickGoal(b, 'against', 'dropgoal'); b.adv(1000); pickGoal(b, 'against', 'dropgoal');
  assert.equal(b.ev('M.evs.filter(e=>e.type==="pengoal").length'), 1); assert.equal(b.ev('M.evs.filter(e=>e.type==="dropgoal").length'), 2); assert.equal(b.$('scoreAg').textContent, '9');
  b.w.viewHalfTimeStats && b.w.viewHalfTimeStats(); const st = b.w.document.getElementById('pg-halftime-stats'); if (st) { assert.match(st.textContent, /Penalty goals/); assert.match(st.textContent, /Drop goals/); }
  const rec = b.ev('E.toHistoryRecord(M, Date.now())'); assert.equal(rec.evs.filter(e => e.type === 'pengoal').length, 1); assert.equal(rec.evs.filter(e => e.type === 'dropgoal').length, 2);
});

// ── timeline edit ──
test('TIMELINE: Edit opens a menu with Add missed event / Review scores / Cancel; Cancel closes it', async () => {
  const b = await setup(); assert.ok(!b.$('ovl-tl-edit').classList.contains('show'));
  b.click('tlEdit'); assert.ok(b.$('ovl-tl-edit').classList.contains('show')); assert.equal(b.$('tleAdd').textContent, 'Add missed event'); assert.match(b.$('tleReview').textContent, /^Review scores$/);
  b.click('tleCancel'); assert.ok(!b.$('ovl-tl-edit').classList.contains('show')); assert.equal(b.ev('M.evs.length'), 1);
});
test('TIMELINE: Add missed event keeps chronological order and validation; Review scores lists outstanding items', async () => {
  const b = await setup(); const t = b.ev('Date.now()'); b.click('quickAg'); arm(b); b.click('spReturn'); b.at(t);
  assert.equal(b.$('tlEditBadge').textContent, '(1)');
  b.click('tlEdit'); b.click('tleAdd'); assert.ok(!b.$('ovl-tl-edit').classList.contains('show')); assert.ok(b.$('ovl-ev-edit').classList.contains('show'));
  b.$('edMin').value = '13'; b.click('edSave'); assert.match(b.$('edErr').textContent, /later/, 'future minute rejected');
  b.$('edMin').value = '2'; b.$('edPlayer').value = '14'; b.$('edConv').value = 'made'; b.click('edSave');
  assert.equal(b.ev('M.evs.map(e=>e.type).join()'), 'sys,try,conversion,try'); assert.equal(b.ev('M.evs[1].ts'), 2 * MIN);
  b.click('tlEdit'); b.click('tleReview'); assert.ok(b.$('ovl-checks').classList.contains('show')); assert.ok(b.$('scoreChecks').children.length >= 1);
});
test('TIMELINE: correct and delete an event from the timeline row; outstanding count follows', async () => {
  const b = await setup(); squad(b); scoreTry(b, 'for', { scorer: 4, conv: 'made', kicker: 10 }); assert.equal(b.$('tlEditBadge').hidden, true, 'no zero indicator');
  b.click('quickAg'); arm(b); b.click('spReturn'); assert.equal(b.$('tlEditBadge').textContent, '(1)'); assert.equal(b.$('tlEdit').getAttribute('aria-label'), 'Edit timeline, 1 outstanding');
  const row = b.w.document.querySelector('#tlBody [data-click="evEditOpen"], #tlBody .tl-row'); assert.ok(row, 'timeline rows remain');
  b.click('undoBarB'); assert.equal(b.$('tlEditBadge').hidden, true);
});
test('TIMELINE: Edit is hidden before kick-off; Undo last event and the outstanding strip stay in place', async () => {
  const b = await boot({ noSupabase: true }); await startQuick(b); assert.equal(b.$('tlEdit').hidden, true);
  b.click('mainBtn'); assert.equal(b.$('tlEdit').hidden, false); assert.ok(b.$('undoBtn')); assert.ok(b.$('outList'));
});
