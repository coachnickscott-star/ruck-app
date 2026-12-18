// Browser-level smoke tests: the REAL www/index.html + scripts, run in jsdom with a controllable clock.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path'), fs = require('node:fs');
const INDEX = path.join(__dirname, '..', 'www', 'index.html');
const { boot, text, playerBtn, startQuick, confirmYes, signedInSeed, T0, MIN } = require('./helpers.js');

test('returning signed-in coach in airplane mode with NO supabase library: launches straight to home, no network needed', async () => {
  const b = await boot({ noSupabase: true });
  assert.deepEqual(b.errors, []);
  assert.ok(!b.$('pg-auth').classList.contains('open'), 'a trusted local session must not be blocked by the network');
  assert.equal(b.ev('typeof supabase'), 'undefined');
  assert.match(b.$('homeActionCard').textContent, /Track a match/);
  assert.equal(b.ev('S.user'), 'coach@example.com');
});
test('offline: create team, start match, score, finish, history saved', async () => {
  const b = await boot({ noSupabase: true });
  b.w.openAddTeam(); b.$('teTeamName').value = 'Reading II'; b.$('teLeague').value = 'Reg 2'; b.$('sq_9').value = 'Sam Hill'; b.$('sq_10').value = 'Al Kick'; b.w.saveTeam();
  assert.match(b.$('teamListHome').textContent, /Reading II/);
  await startQuick(b, { home: 'Reading II', away: 'Risborough' });
  assert.ok(b.$('pg-match').classList.contains('open'));
  b.click('mainBtn'); b.adv(5 * MIN); b.tick();
  assert.equal(text(b, 'timerDisp'), '05:00');
  b.w.beginScore('try'); b.w.setWhoTeam('for'); b.$('scorerGrid').querySelectorAll('.sc-btn')[8].click();
  assert.ok(b.$('ovl-conv').classList.contains('show')); b.w.resolveConv(true); b.$('kickerGrid').querySelectorAll('.sc-btn')[9].click();
  assert.equal(text(b, 'scoreFor'), '7');
  b.w.beginScore('pengoal'); b.w.setWhoTeam('against'); b.$('kickerGrid').querySelectorAll('.sc-btn')[0].click();
  assert.equal(text(b, 'scoreAg'), '3');
  b.click('halfBtn'); confirmYes(b); assert.ok(b.$('htBanner').classList.contains('show'));
  b.adv(10 * MIN); b.w.resumeFromHT(); b.adv(3 * MIN); b.tick();
  assert.equal(text(b, 'timerDisp'), '43:00', 'count-up continues from 40:00 in the 2nd half');
  b.click('halfBtn'); confirmYes(b);
  assert.ok(b.$('ftBanner').classList.contains('show'));
  const hist = b.ev('store.getHistory()'); assert.equal(hist.length, 1); assert.equal(hist[0].scFor, 7); assert.equal(hist[0].scAg, 3);
  assert.equal(b.ev('store.getActiveMatch()'), null, 'active match state is cleaned up at full time');
  assert.match(b.$('recentList').textContent, /Reading II vs Risborough/);
  assert.deepEqual(b.errors, []);
});
test('finishing twice (double tap on Full time) saves exactly one match', async () => {
  const b = await boot({ noSupabase: true }); await startQuick(b); b.click('mainBtn'); b.adv(MIN);
  b.w.finishMatch(); b.w.finishMatch(); b.w.finishMatch();
  assert.equal(b.ev('store.getHistory().length'), 1);
});
test('undo last event and delete-with-confirmation keep score and timeline consistent', async () => {
  const b = await boot({ noSupabase: true }); await startQuick(b); b.click('mainBtn'); b.adv(MIN);
  b.w.beginScore('try'); b.w.setWhoTeam('against'); b.$('scorerGrid').querySelectorAll('.sc-btn')[2].click(); b.w.resolveConv('later');
  assert.equal(text(b, 'scoreAg'), '5'); assert.match(b.$('tlBody').textContent, /conversion\?/);
  assert.match(b.$('undoBtn').textContent, /Undo: Try/);
  b.click('undoBtn'); assert.equal(text(b, 'scoreAg'), '0'); assert.ok(b.$('undoBtn').disabled);
  b.w.beginScore('penaltytry'); b.w.setWhoTeam('for'); assert.equal(text(b, 'scoreFor'), '7');
  const id = b.ev('M.evs.find(e=>e.type==="penaltytry").id'); b.w.openEvOpts(id); b.w.evOptDelete(); assert.equal(text(b, 'scoreFor'), '7', 'delete needs confirmation');
  confirmYes(b); assert.equal(text(b, 'scoreFor'), '0');
});
test('opening and cancelling the leave dialog does not change the clock', async () => {
  const b = await boot({ noSupabase: true }); await startQuick(b); b.click('mainBtn'); b.adv(2 * MIN); b.tick();
  b.w.confirmLeave(); assert.ok(b.$('dlg-leave').classList.contains('show')); b.adv(30000); b.w.closeLeaveDlg(); b.tick();
  assert.equal(text(b, 'timerDisp'), '02:30'); assert.equal(b.ev('M.phase'), 'running');
});
test('tapping the clock buttons rapidly never creates duplicate intervals or resets', async () => {
  const b = await boot({ noSupabase: true }); await startQuick(b);
  let intervals = 0; const orig = b.w.setInterval; b.w.setInterval = (...a) => { intervals++; return orig.apply(b.w, a); };
  b.w.handleMain(); b.w.startUiTimer(); b.w.startUiTimer(); b.w.syncMatchUI(); b.w.syncMatchUI();
  assert.equal(intervals, 1); b.adv(MIN); b.tick(); assert.equal(text(b, 'timerDisp'), '01:00');
});
test('yellow cards: several per team, expiry survives half-time, expired pill is flagged', async () => {
  const b = await boot({ noSupabase: true }); await startQuick(b, { dir: 'down' });
  b.click('mainBtn'); b.adv(30 * MIN);
  for (const n of [3, 4, 5]) { b.w.handleYC(); b.w.setWhoTeam('for'); b.$('scorerGrid').querySelectorAll('.sc-btn')[n - 1].click(); }
  assert.equal(b.$('ycPillsFor').querySelectorAll('.yc-pill').length, 3, 'no 2-card limit');
  b.adv(5 * MIN); b.tick(); b.w.handleHalf(); confirmYes(b); b.adv(20 * MIN); b.w.resumeFromHT();
  assert.equal(text(b, 'timerDisp'), '40:00');
  b.adv(4 * MIN); b.tick(); assert.equal(b.ev('M.cards.filter(c=>c.expired).length'), 0, '5 playing minutes still remain');
  assert.match(b.$('ycPillsFor').querySelector('.yc-pill-time').textContent, /^0[0-1]:\d\d$/);
  b.adv(MIN + 1000); b.tick(); assert.equal(b.$('ycPillsFor').querySelectorAll('.yc-pill.expired').length, 3);
});
test('rapid double-tap on a scorer does not double count', async () => {
  const b = await boot({ noSupabase: true }); await startQuick(b); b.click('mainBtn');
  b.w.beginScore('penaltytry'); b.w.setWhoTeam('for'); b.w.confirmWho(); b.w.confirmWho();
  assert.equal(text(b, 'scoreFor'), '7');
});
test('recovery: app killed while running → restore and offer explicit choices', async () => {
  const b1 = await boot({ noSupabase: true }); await startQuick(b1); b1.click('mainBtn'); b1.adv(10 * MIN); b1.tick();
  b1.w.beginScore('penaltytry'); b1.w.setWhoTeam('for');
  const seed = b1.store(); const killedAt = b1.w.__now;
  const b2 = await boot({ noSupabase: true, seed, now: killedAt + 3 * 1000 });          // relaunched 3s later → seamless
  assert.ok(b2.$('pg-match').classList.contains('open')); assert.ok(!b2.$('dlg-recover').classList.contains('show'));
  assert.equal(b2.ev('M.phase'), 'running'); assert.equal(text(b2, 'scoreFor'), '7');
  const b3 = await boot({ noSupabase: true, seed, now: killedAt + 25 * MIN });          // relaunched 25 min later → ask
  assert.ok(b3.$('dlg-recover').classList.contains('show')); assert.equal(text(b3, 'timerDisp'), '10:00', 'shows last known time while asking');
  b3.w.recoverChoice('lastSeen'); assert.equal(b3.ev('M.phase'), 'paused'); assert.equal(text(b3, 'timerDisp'), '10:00');
  const b4 = await boot({ noSupabase: true, seed, now: killedAt + 25 * MIN }); b4.w.recoverChoice('continue');
  assert.equal(b4.ev('M.phase'), 'running'); b4.tick(); assert.equal(text(b4, 'timerDisp'), '35:00');
  const b5 = await boot({ noSupabase: true, seed, now: killedAt + 25 * MIN }); b5.w.recoverChoice('manual');
  assert.ok(b5.$('dlg-clock').classList.contains('show')); b5.$('clkMin').value = '22'; b5.$('clkSec').value = '30'; b5.w.applyClockDialog(); assert.equal(text(b5, 'timerDisp'), '22:30');
});
test('legacy data from the published app migrates without loss and legacy keys remain', async () => {
  const seed = {
    rk_teams2: JSON.stringify([{ id: 'x1', name: 'Old Boys', league: 'L1', squad: [{ num: 1, name: 'Ann' }] }]),
    rk_hist2: JSON.stringify([{ myTeam: 'Old Boys', opp: 'Rivals', scFor: 12, scAg: 10, date: '1/11/2026', evs: [{ type: 'try', side: 'for', scorer: 1, scorerName: 'Ann', pts: 5, ts: 60000 }] }]),
    rk_user2: JSON.stringify('coach@example.com'), rk_settings2: JSON.stringify({ dir: 'down', half: '30' })
  };
  const b = await boot({ seed, noSupabase: true });
  assert.match(b.$('teamListHome').textContent, /Old Boys/); assert.match(b.$('recentList').textContent, /Old Boys vs Rivals/);
  assert.equal(b.ev('S.settings.dir'), 'down'); assert.equal(b.ev('S.user'), 'coach@example.com');
  const s = b.store(); assert.equal(s.rk_hist2, seed.rk_hist2); assert.equal(s.rk_teams2, seed.rk_teams2);
});
test('settings defaults are actually saved and used for the next match', async () => {
  const b = await boot({ noSupabase: true }); b.w.openSettings(); b.$('setDir').value = 'down'; b.$('setDir').dispatchEvent(new b.w.Event('change')); b.$('setHalf').value = '30'; b.$('setHalf').dispatchEvent(new b.w.Event('change'));
  b.w.openSetup(); assert.equal(b.$('setupDir').value, 'down'); assert.equal(b.$('setupHalf').value, '30');
});
test('XSS: hostile team and player names are rendered as text everywhere', async () => {
  const evil = '"><img src=x onerror="window.__pwned=1"><script>window.__pwned=2</script>';
  const b = await boot({ noSupabase: true });
  b.w.openAddTeam(); b.$('teTeamName').value = evil; b.$('sq_1').value = evil; b.w.saveTeam();
  b.w.openEditTeam(b.ev('S.teams[0].id')); assert.equal(b.$('sq_1').value, evil, 'value round-trips intact');
  await startQuick(b, { home: evil, away: evil });
  b.click('mainBtn'); b.w.beginScore('try'); b.w.setWhoTeam('for'); b.$('scorerGrid').querySelectorAll('.sc-btn')[0].click(); b.w.resolveConv(null);
  b.w.finishMatch(); b.w.viewHalfTimeStats(); b.w.viewHalfTimeTimeline();
  assert.equal(b.w.__pwned, undefined);
  for (const sel of ['#teamListHome', '#recentList', '#tlBody', '#pg-halftime-stats', '#pg-halftime-timeline', '#homeActionCard', '#scorerGrid'])
    assert.equal(b.w.document.querySelectorAll(sel + ' img, ' + sel + ' script').length, 0, sel);
});
test('hostile ids in stored data cannot break out of data attributes', async () => {
  const seed = { rk_teams2: JSON.stringify([{ id: `a"onclick="window.__pwned=1`, name: 'T', squad: [] }]) };
  const b = await boot({ seed, noSupabase: true });
  assert.ok(!/onclick="window/.test(b.$('teamListHome').innerHTML)); assert.equal(b.w.__pwned, undefined);
});
test('advertising is gone: no ad overlay, no AdMob/interstitial code or countdown', async () => {
  const b = await boot({ noSupabase: true });
  for (const id of ['adInterstitial', 'adCloseBtn', 'homeBannerAd']) assert.equal(b.$(id), null, id);
  const src = fs.readFileSync(INDEX, 'utf8') + fs.readFileSync(path.join(__dirname, '../www/js/app.js'), 'utf8');
  assert.ok(!/admob|interstitial|requestTrackingAuthorization|showAdInterstitial/i.test(src));
  await startQuick(b); b.click('mainBtn'); b.w.beginScore('penaltytry'); b.w.setWhoTeam('for');
  assert.ok(!b.w.document.querySelector('.ad-interstitial'), 'scoring must not trigger any overlay');
  assert.ok(!b.$('ovl-share').classList.contains('show'), 'sharing is explicit, never automatic');
});
test('no external network resources are required at startup', () => {
  const html = fs.readFileSync(INDEX, 'utf8');
  assert.ok(!/<link[^>]+https?:\/\//i.test(html)); assert.ok(!/<script[^>]+src="https?:\/\//i.test(html));
  assert.ok(!/api\.anthropic\.com|allorigins|corsproxy|thingproxy/i.test(html + fs.readFileSync(path.join(__dirname, '../www/js/app.js'), 'utf8')));
});

test('backup export/import round-trips through the real UI storage', async () => {
  const b = await boot({ noSupabase: true }); await startQuick(b); b.click('mainBtn'); b.w.finishMatch();
  const dump = b.ev('store.exportAll()'); assert.equal(dump.history.length, 1);
  const b2 = await boot({ noSupabase: true }); const r = b2.ev(`store.importAll(${JSON.stringify(dump)})`); assert.equal(r.matchesAdded, 1); assert.equal(b2.ev('store.getHistory().length'), 1);
});
test('wake lock is requested while a match is live and released at full time', async () => {
  const calls = []; const b = await boot({ noSupabase: true });
  b.w.navigator.wakeLock = { request: async () => { const l = { released: false, addEventListener() {}, release() { calls.push('release'); } }; calls.push('request'); return l; } };
  await startQuick(b); b.click('mainBtn'); await new Promise(r => setTimeout(r, 10)); assert.ok(calls.includes('request'));
  b.w.finishMatch(); assert.ok(calls.includes('release'));
});

test('regression: after a penalty goal / drop goal no sheet is left open underneath (found by the WebKit run)', async () => {
  const b = await boot({ noSupabase: true }); await startQuick(b); b.click('mainBtn');
  for (const ty of ['pengoal', 'dropgoal']) {
    b.w.beginScore(ty); b.w.setWhoTeam('for'); playerBtn(b, 'kickerGrid', 10).click();
    assert.ok(!b.$('ovl-who').classList.contains('show'), ty + ': who-sheet closed'); assert.ok(!b.$('ovl-kicker').classList.contains('show'));
  }
  assert.equal(b.ev('E.score(M).for'), 6);
});

test('LIVE MATCH POLISH: no "Tap ▶ to begin"; duration kept; ONE status under the clock for each phase; play-button halo only before kick-off', async () => {
  const b = await boot({ noSupabase: true }); await startQuick(b, { half: '35' });
  const lbl = () => b.$('timerLbl').textContent, main = b.$('mainBtn');
  assert.equal(b.w.document.getElementById('matchHalfLbl'), null, 'the duplicate half label is gone');
  assert.equal(lbl(), '35 min halves'); assert.ok(!/Tap/.test(b.$('pg-match').textContent), 'no instruction text'); assert.ok(main.classList.contains('ready'), 'halo before kick-off'); assert.equal(main.getAttribute('aria-label'), 'Start match');
  b.click('mainBtn'); assert.equal(lbl(), '1st half'); assert.ok(!main.classList.contains('ready'), 'halo stops the moment the match starts');
  b.adv(MIN); b.click('mainBtn'); assert.equal(lbl(), 'Paused · 1st half'); assert.ok(!main.classList.contains('ready'), 'and never returns on pause');
  b.click('mainBtn'); b.click('halfBtn'); confirmYes(b); assert.equal(lbl(), 'Half time'); assert.ok(!main.classList.contains('ready'));
  b.w.resumeFromHT(); assert.equal(lbl(), '2nd half'); b.click('mainBtn'); assert.equal(lbl(), 'Paused · 2nd half');
  b.click('mainBtn'); b.click('halfBtn'); confirmYes(b); assert.equal(lbl(), 'Full time');
  const css = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'www', 'index.html'), 'utf8');
  assert.match(css, /@media\(prefers-reduced-motion:reduce\)\{#mainBtn\.ready:not\(:disabled\)\{animation:none/, 'reduced motion: no animation');
});
test('LIVE MATCH POLISH: undo uses a monochrome SVG icon (no emoji) and keeps the contextual text of the event being undone', async () => {
  const b = await boot({ noSupabase: true }); await startQuick(b); b.click('mainBtn'); const u = b.$('undoBtn');
  assert.ok(u.querySelector('svg.undo-ic[aria-hidden="true"]'), 'icon is decorative for screen readers'); assert.ok(!/[↩↶↺⟲]|\p{Extended_Pictographic}/u.test(u.textContent), 'no emoji or arrow glyph in the text');
  assert.equal(u.querySelector('.undo-tx').textContent, 'Undo last event'); assert.ok(u.disabled);
  b.w.beginScore('try'); b.w.setWhoTeam('for'); b.$('scorerGrid').querySelectorAll('.sc-btn')[4].click(); b.w.resolveConv(null);
  assert.match(u.querySelector('.undo-tx').textContent, /^Undo: Try/); assert.equal(u.textContent.trim(), u.querySelector('.undo-tx').textContent.trim(), 'accessible name is the text alone'); assert.ok(!u.disabled);
  b.click('undoBtn'); assert.equal(u.querySelector('.undo-tx').textContent, 'Undo last event'); assert.ok(u.disabled);
});

test('FULL-TIME BUTTONS: Share result · View Stats · View Timeline · Home (no "New Match"); Home confirms the match is saved first, and another match can be started from Home', async () => {
  const b = await boot({ noSupabase: true }); await startQuick(b); b.click('mainBtn'); b.adv(MIN); b.w.finishMatch();
  const btns = Array.from(b.$('ftBanner').querySelectorAll('.ft-btns button')).map(x => x.textContent.trim()); assert.deepEqual(btns, ['Share result', 'View Stats', 'View Timeline', 'Home']);
  assert.ok(!/New Match/.test(b.$('ftBanner').textContent));
  assert.equal(b.ev('store.getHistory().length'), 1, 'saved at full time'); b.w.returnHome(); assert.equal(b.ev('store.getHistory().length'), 1, 'still exactly one copy'); assert.ok(!b.$('pg-match').classList.contains('open')); assert.equal(b.ev('M'), null);
  b.w.openSetup(); assert.ok(b.$('pg-setup').classList.contains('open'), 'Start another match from Home'); assert.match(b.$('homeActionCard').textContent, /Start match/);
});
test('Home never drops an unsaved finished match: if saving fails the screen stays and the match is kept; once saving works, Home saves it first', async () => {
  const b = await boot({ noSupabase: true }); await startQuick(b); b.click('mainBtn'); b.adv(MIN);
  const proto = b.w.Storage.prototype, orig = proto.setItem; proto.setItem = function () { throw new b.w.DOMException('full', 'QuotaExceededError'); };
  b.w.finishMatch(); assert.equal(b.ev('store.getHistory().length'), 0, 'full storage: not saved yet');
  b.w.returnHome(); assert.ok(b.$('pg-match').classList.contains('open'), 'stays on the full-time screen'); assert.notEqual(b.ev('M'), null); assert.match(b.$('toast').textContent, /Could not save the match yet/);
  proto.setItem = orig; b.w.returnHome(); assert.equal(b.ev('store.getHistory().length'), 1, 'saved by Home'); assert.ok(!b.$('pg-match').classList.contains('open')); assert.equal(b.ev('M'), null);
});
