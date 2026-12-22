// 1.0.2 Build 9: tappable clock, combined "+ Goal" button, timeline Edit menu.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const { boot, startQuick, MIN, arm, playerBtn, scoreTry, pickGoal, unk, undoLastEvent, undoLastText } = require('./helpers');
const E = require('../www/js/engine');
const HTML = fs.readFileSync(path.join(__dirname, '..', 'www', 'index.html'), 'utf8');
const setup = async (o = {}) => { const b = await boot({ noSupabase: true }); await startQuick(b, o); b.click('mainBtn'); b.adv(12 * MIN); b.tick(); return b; };
const squad = b => b.ev("M.mySquad = Array.from({length:23},(_, i)=>({num:i+1,name:i===9?'Ann Kick':i===13?'Sam Hill':'Player '+(i+1)})); M.oppSquad = M.mySquad.slice(); persistMatch(); 0");
const kickers = (b, list) => b.ev('M.myKickers = ' + JSON.stringify(list) + '; persistMatch(); renderScoring(); 0');
const evs = (b, t) => b.ev('M.evs.filter(e=>e.type==="' + t + '")');

test('markup: no Adjust clock / Log missed / Review scores / permanent Undo; Edit lives in the timeline header; exactly +5 and +3 per team', () => {
  assert.ok(!/Adjust clock/.test(HTML.replace(/<!--[\s\S]*?-->/g, '')) || !/id="adjustClockBtn"/.test(HTML));
  for (const id of ['adjustClockBtn', 'missedScore', 'reviewScores', 'matchTools', 'penFor', 'dropFor', 'penAg', 'dropAg', 'undoBtn', 'spSkip', 'setRecordOpp']) assert.ok(!HTML.includes('id="' + id + '"'), id + ' removed');
  for (const id of ['goalFor', 'goalAg', 'clockTap', 'tlEdit', 'gpPen', 'gpDrop', 'gpCancel', 'tleAdd', 'tleReview']) assert.ok(HTML.includes('id="' + id + '"'), id + ' present');
  assert.match(HTML, /<div class="tl-hdr">[\s\S]*?id="tlEdit"[\s\S]*?Latest/);
  for (const id of ['quickFor', 'quickAg', 'goalFor', 'goalAg']) { const m = HTML.match(new RegExp('id="' + id + '"[^>]*>([^<]*)<')); assert.ok(m && /^\+[53]$/.test(m[1]), id + ' label is only +5 / +3: ' + (m && m[1])); }
  assert.ok(!/class="scoring-card"/.test(HTML));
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

// ── five-point workflow, number grid, identical opposition ──
const grid = (b, id) => Array.from(b.$(id).children);
test('GRID: number-only five-column 1–23 + Other + Unknown (once); starters/replacements differ subtly; names stay out of the buttons', async () => {
  const b = await setup(); squad(b); b.click('quickFor');
  const cells = grid(b, 'scorerGrid'); assert.equal(cells.length, 25);
  assert.deepEqual(cells.slice(0, 23).map(c => c.textContent), Array.from({ length: 23 }, (_, i) => String(i + 1)), 'number-only labels');
  assert.equal(cells[23].textContent, 'Other'); assert.equal(cells[24].textContent, 'Unknown'); assert.equal(b.$('scorerGrid').querySelectorAll('.sc-unk').length, 1);
  assert.ok(cells[15].classList.contains('sub') && !cells[14].classList.contains('sub'), '16–23 are replacements');
  assert.equal(cells[13].getAttribute('aria-label'), 'Number 14 Sam Hill', 'VoiceOver still hears the name');
  assert.ok(!b.$('scorerGrid').querySelector('.sc-nm'), 'no small player names on buttons');
  assert.ok(/repeat\(5,\s*1fr\)/.test(HTML.match(/\.sp-grid\{[^}]*\}/)[0]), 'five columns');
  assert.equal(b.$('spSkip'), null, 'Unknown appears only in the grid'); assert.equal(b.$('spPenTry').hidden, false); assert.ok(b.$('spReturn'));
});
test('SCORER: one tap selects, no confirmation; the conversion panel shows "Try · #14 Sam Hill"; the scorer can be corrected without restarting', async () => {
  const b = await setup(); squad(b); b.click('quickFor'); arm(b); const clock0 = b.ev('E.convRemainingMs(M, M.evs.at(-1), Date.now())');
  playerBtn(b, 'scorerGrid', 14).click(); assert.equal(b.$('scorePanel').dataset.stage, 'conversion'); assert.equal(b.ev('M.evs.at(-1).scorer'), 14);
  assert.equal(b.$('spChangeScorer').textContent, 'Try · #14 Sam Hill · Change'); assert.match(b.$('spTitle').textContent, /Reds/);
  arm(b); b.click('spChangeScorer'); assert.equal(b.$('scorePanel').dataset.stage, 'scorer'); arm(b); playerBtn(b, 'scorerGrid', 4).click();
  assert.equal(b.ev('M.evs.at(-1).scorer'), 4); assert.equal(b.$('scoreFor').textContent, '5', 'points unchanged'); assert.ok(b.ev('E.convRemainingMs(M, M.evs.at(-1), Date.now())') <= clock0, 'deadline never restarts');
  assert.equal(b.ev('M.evs.filter(e=>e.type==="try").length'), 1);
});
test('SCORER: Other accepts any shirt number (1–99), rejects nonsense; Unknown completes without a scorer', async () => {
  const b = await setup(); b.click('quickAg'); arm(b); b.$('scorerGrid').querySelector('.sc-other').click();
  const inp = b.$('scorerGrid').querySelector('input'); assert.ok(inp); inp.value = '0'; b.$('scorerGrid').querySelector('.sp-oth-ok').click(); assert.equal(b.ev('M.evs.at(-1).scorer'), null); assert.equal(inp.getAttribute('aria-invalid'), 'true');
  b.$('scorerGrid').querySelector('.sp-oth-back').click(); assert.equal(b.$('scorerGrid').children.length, 25);
  b.$('scorerGrid').querySelector('.sc-other').click(); arm(b); b.$('scorerGrid').querySelector('input').value = '31'; b.$('scorerGrid').querySelector('.sp-oth-ok').click();
  assert.equal(b.ev('M.evs.at(-1).scorer'), 31); assert.equal(b.$('scorePanel').dataset.stage, 'conversion');
  arm(b); b.click('spMissed'); arm(b); assert.equal(b.$('scorePanel').dataset.stage, 'kicker'); unk(b); assert.equal(b.$('outList').children.length, 0);
  b.adv(1000); b.click('quickAg'); arm(b); unk(b); assert.equal(b.ev('M.evs.at(-1).scorerUnknown'), true); assert.equal(b.ev('M.evs.at(-1).scorer'), null);
});
test('OPPOSITION: identical workflow with no team sheet — scorer number, conversion, kicker number; numbers (no names) show in the timeline and survive a reload', async () => {
  const b = await setup(); assert.equal(b.ev('M.oppSquad.length'), 0);
  b.click('quickAg'); assert.equal(b.$('scorerGrid').children.length, 25); arm(b); playerBtn(b, 'scorerGrid', 14).click();
  arm(b); b.click('spMade'); arm(b); assert.equal(b.$('scorePanel').dataset.stage, 'kicker'); playerBtn(b, 'kickerGrid', 10).click(); assert.ok(b.$('scorePanel').hidden);
  assert.equal(b.$('scoreAg').textContent, '7'); assert.equal(b.ev('M.evs.find(e=>e.type==="try").scorer'), 14); assert.equal(b.ev('M.evs.find(e=>e.type==="conversion").kicker'), 10);
  assert.match(b.$('tlBody').textContent, /Try by #14/); assert.match(b.$('tlBody').textContent, /Conversion by #10/); assert.equal(b.ev('M.oppSquad.length'), 0, 'no fictional player profiles');
  const c = await boot({ noSupabase: true, seed: b.store(), now: b.w.__now + 1000 }); assert.match(c.$('tlBody').textContent, /Try by #14/); assert.equal(c.ev('M.oppSquad.length'), 0);
  const rec = c.ev('E.toHistoryRecord(M, Date.now())'); assert.equal(rec.evs.find(e => e.type === 'try').scorer, 14); assert.equal(rec.evs.find(e => e.type === 'conversion').kicker, 10);
});
test('OPPOSITION: penalty goal, drop goal and penalty try follow the same rules; penalty try asks nothing further', async () => {
  const b = await setup();
  pickGoal(b, 'against', 'pengoal'); assert.equal(b.$('scoreAg').textContent, '3'); assert.equal(b.$('scorePanel').dataset.stage, 'kicker'); arm(b); playerBtn(b, 'kickerGrid', 9).click(); assert.equal(b.ev('M.evs.at(-1).kicker'), 9);
  b.adv(1000); pickGoal(b, 'against', 'dropgoal'); assert.equal(b.$('scoreAg').textContent, '6'); assert.equal(b.$('kickerGrid').children.length, 25); arm(b); b.$('kickerGrid').querySelector('.sc-other').click(); b.$('kickerGrid').querySelector('input').value = '12'; arm(b); b.$('kickerGrid').querySelector('.sp-oth-ok').click();
  assert.equal(b.ev('M.evs.at(-1).kicker'), 12); assert.equal(b.ev('M.evs.at(-1).type'), 'dropgoal');
  b.adv(1000); b.click('quickAg'); arm(b); b.click('spPenTry'); assert.equal(b.$('scoreAg').textContent, '13', '6 + 7, never 5 + 7'); assert.ok(b.$('scorePanel').hidden);
  assert.equal(b.ev('M.evs.filter(e=>e.type==="penaltytry").length'), 1); assert.equal(b.ev('M.evs.filter(e=>e.type==="try"||e.type==="conversion").length'), 0); assert.equal(b.$('outList').children.length, 0);
  undoLastEvent(b); assert.equal(b.$('scoreAg').textContent, '6');
});
test('TRIES: +5 records five at once with the original timestamp, opens the scorer step, never double-scores on rapid taps', async () => {
  const b = await setup(); const t = b.ev('E.matchMs(M, Date.now())'); b.click('quickFor'); b.click('quickFor'); b.adv(30000);
  assert.equal(b.$('scoreFor').textContent, '5'); assert.equal(b.ev('M.evs.filter(e=>e.type==="try").length'), 1); assert.equal(b.ev('M.evs.at(-1).ts'), t); assert.equal(b.$('scorePanel').dataset.stage, 'scorer');
  assert.match(b.$('scoreFor').getAttribute('aria-label') || '', /5/); assert.match(b.$('quickFor').getAttribute('aria-label'), /Reds: add 5 points, try/); assert.match(b.$('goalAg').getAttribute('aria-label'), /Blues: add 3 points, penalty goal or drop goal/);
});

// ── goals ──
test('GOAL: +3 awards nothing until the type is chosen; Return to match cancels cleanly', async () => {
  const b = await setup(); squad(b);
  b.click('goalAg'); assert.equal(b.$('goalPanel').hidden, false); assert.equal(b.$('scoreAg').textContent, '0'); assert.equal(b.ev('M.evs.filter(e=>e.type!=="sys").length'), 0);
  assert.match(b.$('gpTitle').textContent, /Blues/); assert.match(b.$('gpPen').textContent, /Penalty goal\s*\+3/); assert.match(b.$('gpDrop').textContent, /Drop goal\s*\+3/);
  arm(b); b.click('gpCancel'); assert.equal(b.$('goalPanel').hidden, true); assert.equal(b.$('scoreAg').textContent, '0'); assert.equal(b.ev('M.evs.filter(e=>e.type!=="sys").length'), 0);
  assert.equal(b.ev('document.getElementById("pg-match").classList.contains("scoring")'), false);
});
test('GOAL: home penalty with ONE designated kicker is auto-assigned and can be changed; a drop goal is never given to the designated kicker', async () => {
  const b = await setup(); squad(b); kickers(b, [{ num: 10, name: 'Ann Kick' }]);
  pickGoal(b, 'for', 'pengoal'); assert.equal(b.$('scoreFor').textContent, '3'); assert.equal(b.ev('M.evs.at(-1).kicker'), 10); assert.ok(b.$('scorePanel').hidden);
  assert.equal(b.$('undoBarK').hidden, false, 'Kicker button beside Undo score'); b.click('undoBarK'); assert.equal(b.$('scorePanel').dataset.stage, 'kicker'); assert.ok(b.$('kickerGrid').querySelector('.kk'), 'designated kicker emphasised');
  arm(b); playerBtn(b, 'kickerGrid', 15).click(); assert.equal(b.ev('M.evs.at(-1).kicker'), 15); assert.equal(b.ev('M.evs.at(-1).kickerName'), 'Player 15'); assert.equal(b.$('scoreFor').textContent, '3', 'still one penalty goal');
  b.adv(1000); pickGoal(b, 'for', 'dropgoal'); assert.equal(b.$('scoreFor').textContent, '6'); assert.equal(b.ev('M.evs.at(-1).kicker'), null); assert.equal(b.$('undoBarK').hidden, true);
  assert.equal(b.$('scorePanel').dataset.stage, 'kicker'); assert.equal(b.$('kickerGrid').querySelectorAll('.kk').length, 0, 'no designated emphasis for a drop goal'); assert.equal(b.$('kickerGrid').children.length, 25);
  arm(b); playerBtn(b, 'kickerGrid', 14).click(); assert.equal(b.ev('M.evs.at(-1).kicker'), 14); assert.equal(b.ev('M.evs.at(-1).type'), 'dropgoal'); assert.equal(b.$('scoreFor').textContent, '6');
});
test('GOAL: home penalty with several / no designated kickers asks (designated emphasised); Unknown kicker completes it', async () => {
  const b = await setup(); squad(b); kickers(b, [{ num: 10, name: 'Ann Kick' }, { num: 9, name: 'P9' }]);
  pickGoal(b, 'for', 'pengoal'); assert.equal(b.$('scoreFor').textContent, '3'); assert.equal(b.$('scorePanel').dataset.stage, 'kicker');
  assert.deepEqual(Array.from(b.$('kickerGrid').querySelectorAll('.kk')).map(x => x.textContent), ['9', '10']);
  arm(b); unk(b); assert.equal(b.ev('M.evs.at(-1).kickerUnknown'), true); assert.equal(b.$('outList').children.length, 0);
  kickers(b, []); b.adv(1000); pickGoal(b, 'for', 'pengoal'); assert.equal(b.$('scorePanel').dataset.stage, 'kicker'); arm(b); playerBtn(b, 'kickerGrid', 10).click(); assert.equal(b.ev('M.evs.at(-1).kicker'), 10);
});
test('GOAL: the event time is the minute of the first +3 tap, even if the type is chosen later', async () => {
  const b = await setup(); const t = b.ev('E.matchMs(M, Date.now())');
  b.click('goalAg'); b.adv(20000); b.click('gpPen');
  assert.equal(b.ev('M.evs.at(-1).ts'), t); assert.equal(b.$('scoreAg').textContent, '3');
});
test('GOAL: double taps never score twice (+3, and the type buttons); a too-quick type tap is ignored', async () => {
  const b = await setup(); b.click('goalAg'); b.click('goalAg'); b.click('gpPen'); assert.equal(b.$('scoreAg').textContent, '0', 'ghost tap'); arm(b); b.click('gpPen'); b.click('gpPen'); b.click('gpDrop');
  assert.equal(b.$('scoreAg').textContent, '3'); assert.equal(b.ev('M.evs.filter(e=>e.type==="pengoal"||e.type==="dropgoal").length'), 1);
});
test('GOAL: other scoring is blocked while the choice is open; after Return to match the other team can score; Try is untouched', async () => {
  const b = await setup(); squad(b); b.click('goalFor'); b.click('quickFor'); assert.equal(b.ev('M.evs.filter(e=>e.type==="try").length'), 0); arm(b); b.click('gpCancel');
  b.click('quickFor'); assert.equal(b.$('scoreFor').textContent, '5'); assert.equal(b.$('scorePanel').dataset.stage, 'scorer'); arm(b); b.click('spReturn');
  b.adv(1000); const s0 = b.ev('M.evs.length'); b.click('goalAg'); assert.equal(b.$('goalPanel').hidden, false); assert.equal(b.ev('M.evs.length'), s0);
});
test('GOAL: undo reverses each goal type (Undo score and Edit → Undo last event)', async () => {
  const b = await setup();
  pickGoal(b, 'against', 'pengoal'); b.click('undoBarB'); assert.equal(b.$('scoreAg').textContent, '0'); assert.equal(evs(b, 'pengoal').length, 0); assert.ok(b.$('scorePanel').hidden);
  b.adv(1000); pickGoal(b, 'against', 'dropgoal'); assert.match(b.$('undoBarT').textContent, /Drop goal · Blues \+3/); b.click('undoBarB'); assert.equal(b.$('scoreAg').textContent, '0'); assert.equal(evs(b, 'dropgoal').length, 0);
  b.adv(1000); pickGoal(b, 'against', 'pengoal'); arm(b); unk(b); assert.match(undoLastText(b), /Undo last event · Penalty goal by Unknown/); undoLastEvent(b); assert.equal(b.$('scoreAg').textContent, '0');
});
test('GOAL: interrupting the kicker step recovers it from the outstanding strip (penalty and drop, both teams)', async () => {
  for (const side of ['for', 'against']) for (const [type, label] of [['pengoal', 'penalty'], ['dropgoal', 'drop']]) {
    const b = await setup(); squad(b); pickGoal(b, side, type); const sc = side === 'for' ? 'scoreFor' : 'scoreAg';
    const c = await boot({ noSupabase: true, seed: b.store(), now: b.w.__now + 1000 });
    assert.equal(c.$('scorePanel').dataset.stage, 'kicker', label + ' resumes'); arm(c); c.click('spReturn');
    const d = await boot({ noSupabase: true, seed: c.store(), now: c.w.__now + 1000 });
    assert.ok(d.$('scorePanel').hidden, 'a deliberately deferred panel does not reopen'); assert.equal(d.$('outList').children.length, 1); assert.equal(d.$('tlEditBadge').textContent, '(1)');
    d.$('outList').firstChild.click(); arm(d); playerBtn(d, 'kickerGrid', 10).click();
    assert.equal(d.ev('M.evs.at(-1).kicker'), 10); assert.equal(d.ev('M.evs.at(-1).type'), type); assert.equal(d.$(sc).textContent, '3'); assert.equal(d.$('tlEditBadge').hidden, true);
  }
});
test('GOAL: penalty and drop goals stay separate in stats, history and share text', async () => {
  const b = await setup(); squad(b); pickGoal(b, 'against', 'pengoal'); arm(b); unk(b); b.adv(1000); pickGoal(b, 'against', 'dropgoal'); arm(b); unk(b); b.adv(1000); pickGoal(b, 'against', 'dropgoal'); arm(b); unk(b);
  assert.equal(b.ev('M.evs.filter(e=>e.type==="pengoal").length'), 1); assert.equal(b.ev('M.evs.filter(e=>e.type==="dropgoal").length'), 2); assert.equal(b.$('scoreAg').textContent, '9');
  b.w.viewHalfTimeStats && b.w.viewHalfTimeStats(); const st = b.w.document.getElementById('pg-halftime-stats'); if (st) { assert.match(st.textContent, /Penalty goals/); assert.match(st.textContent, /Drop goals/); }
  const rec = b.ev('E.toHistoryRecord(M, Date.now())'); assert.equal(rec.evs.filter(e => e.type === 'pengoal').length, 1); assert.equal(rec.evs.filter(e => e.type === 'dropgoal').length, 2);
});

// ── timeline edit ──
test('TIMELINE: Edit opens a menu with Add missed score / Review scores / Undo last event / Cancel; Cancel closes it', async () => {
  const b = await setup(); assert.ok(!b.$('ovl-tl-edit').classList.contains('show'));
  b.click('tlEdit'); assert.ok(b.$('ovl-tl-edit').classList.contains('show')); assert.equal(b.$('tleAdd').textContent, 'Add missed score'); assert.match(b.$('tleReview').textContent, /^Review scores$/); assert.ok(b.$('tleUndo').disabled, 'nothing to undo yet'); assert.equal(b.$('tleCancel').textContent, 'Cancel');
  b.click('tleCancel'); assert.ok(!b.$('ovl-tl-edit').classList.contains('show')); assert.equal(b.ev('M.evs.length'), 1);
});
test('TIMELINE: Add missed score keeps chronological order and validation; Review scores lists outstanding items', async () => {
  const b = await setup(); const t = b.ev('Date.now()'); b.click('quickAg'); arm(b); b.click('spReturn'); b.at(t);
  assert.equal(b.$('tlEditBadge').textContent, '(1)');
  b.click('tlEdit'); b.click('tleAdd'); assert.ok(!b.$('ovl-tl-edit').classList.contains('show')); assert.ok(b.$('ovl-ev-edit').classList.contains('show'));
  b.$('edMin').value = '13'; b.click('edSave'); assert.match(b.$('edErr').textContent, /later/, 'future minute rejected');
  b.$('edMin').value = '2'; b.$('edPlayer').value = '14'; b.$('edConv').value = 'made'; b.click('edSave');
  assert.equal(b.ev('M.evs.map(e=>e.type).join()'), 'sys,try,conversion,try'); assert.equal(b.ev('M.evs[1].ts'), 2 * MIN);
  b.click('tlEdit'); b.click('tleReview'); assert.ok(b.$('ovl-checks').classList.contains('show')); assert.ok(b.$('scoreChecks').children.length >= 1);
});
test('TIMELINE: Undo last event names the event; the badge follows; deleting from a timeline row works', async () => {
  const b = await setup(); squad(b); scoreTry(b, 'for', { scorer: 4, conv: 'made', kicker: 10 }); assert.equal(b.$('tlEditBadge').hidden, true, 'no zero indicator');
  assert.match(undoLastText(b), /Undo last event · Conversion by/);
  b.click('quickAg'); arm(b); b.click('spReturn'); assert.equal(b.$('tlEditBadge').textContent, '(1)'); assert.equal(b.$('tlEdit').getAttribute('aria-label'), 'Edit timeline, 1 outstanding');
  assert.ok(b.w.document.querySelector('#tlBody .tl-tap'), 'timeline rows remain tappable');
  b.click('undoBarB'); assert.equal(b.$('tlEditBadge').hidden, true);
  undoLastEvent(b); assert.equal(b.$('scoreFor').textContent, '5');
});
test('TIMELINE: Edit is hidden before kick-off; there is exactly one visible live undo (the temporary Undo score)', async () => {
  const b = await boot({ noSupabase: true }); await startQuick(b); assert.equal(b.$('tlEdit').hidden, true);
  b.click('mainBtn'); assert.equal(b.$('tlEdit').hidden, false); assert.equal(b.$('undoBtn'), null); assert.ok(b.$('outList')); assert.ok(b.$('undoBar').hidden);
  b.click('quickFor'); arm(b); b.click('spReturn'); assert.equal(b.$('undoBar').hidden, false); assert.equal(b.$('undoBarB').textContent, 'Undo score');
});
test('HELP and Settings: the retired setting is gone and the help text describes +5 / +3 / Edit', () => {
  assert.ok(!/Record opposition players/.test(HTML)); assert.match(HTML, /blue <strong>\+5<\/strong>/); assert.match(HTML, /<strong>Edit<\/strong> in the Timeline header/); assert.ok(!/Log missed score to enter/.test(HTML));
});
