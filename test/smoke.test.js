// Browser-level smoke tests: the REAL www/index.html + scripts, run in jsdom with a controllable clock.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { JSDOM, VirtualConsole } = require('jsdom');
const WWW = path.join(__dirname, '..', 'www');
// Scripts are inlined so the page can run on an http://localhost origin (file:// origins cannot hold localStorage).
const inlineScripts = html => html.replace(/<script src="([^"]+)"><\/script>/g, (_, src) => '<script>' + fs.readFileSync(path.join(WWW, src), 'utf8').replace(/<\/script/gi, '<\\/script') + '</script>');

const INDEX = path.join(__dirname, '..', 'www', 'index.html');
const T0 = 1_700_000_000_000, MIN = 60000;

const _doms = [];
test.after(() => { _doms.forEach(d => { try { d.window.close(); } catch (e) {} }); });
async function boot({ seed = {}, noSupabase = false, now = T0 } = {}) {
  const errors = [];
  const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push(String(e.message || e))); vc.on('error', e => errors.push(String(e)));
  let html = fs.readFileSync(INDEX, 'utf8');
  if (noSupabase) html = html.replace('<script src="vendor/supabase.js"></script>', ''); // simulates a library that failed to load / offline CDN
  html = inlineScripts(html);
  const dom = new JSDOM(html, {
    url: 'http://localhost/index.html', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      w.__now = now; w.Date.now = () => w.__now;
      for (const [k, v] of Object.entries(seed)) w.localStorage.setItem(k, v);
      w.fetch = () => Promise.reject(new TypeError('Load failed'));   // airplane mode
      w.navigator.vibrate = () => true;
      w.addEventListener('error', ev => errors.push('window.onerror: ' + ev.message));
    }
  });
  _doms.push(dom);
  await new Promise(r => dom.window.addEventListener('load', r));
  await new Promise(r => setTimeout(r, 20));
  const w = dom.window, $ = id => w.document.getElementById(id);
  const api = {
    w, $, errors, dom,
    ev: code => w.eval(code),
    at: ms => { w.__now = ms; },
    adv: ms => { w.__now += ms; },
    click: id => $(id).click(),
    tick: () => w.uiTick(),
    store: () => JSON.parse(JSON.stringify(Object.fromEntries(Array.from({ length: w.localStorage.length }, (_, i) => [w.localStorage.key(i), w.localStorage.getItem(w.localStorage.key(i))]))))
  };
  return api;
}
const text = (b, id) => b.$(id).textContent;
const playerBtn = (b, gridId, n) => Array.from(b.$(gridId).querySelectorAll('.sc-btn')).find(x => (x.getAttribute('aria-label') || '').startsWith('Number ' + n));
async function startQuick(b, opts = {}) {
  b.w.openSetup(); b.$('setupForSel').value = '_other'; b.w.onSetupTeamSelect('for', '_other'); b.$('setupForName').value = opts.home || 'Reds';
  b.$('setupAgSel').value = '_other'; b.w.onSetupTeamSelect('against', '_other'); b.$('setupAgName').value = opts.away || 'Blues';
  b.$('setupDir').value = opts.dir || 'up'; b.$('setupHalf').value = opts.half || '40'; b.w.startMatch();
}
const confirmYes = b => b.$('cfmOk').click();

test('fresh install in airplane mode with NO supabase library: launches straight to home as a guest', async () => {
  const b = await boot({ noSupabase: true });
  assert.deepEqual(b.errors, []);
  assert.ok(!b.$('pg-login').classList.contains('open'), 'login must not block startup');
  assert.equal(b.ev('typeof supabase'), 'undefined');
  assert.match(b.$('homeActionCard').textContent, /Track a match/);
  assert.equal(b.ev('S.user'), null);
  assert.equal(b.$('accGuest').style.display, '');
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
test('supabase present but unreachable: sign-in fails with a friendly message and the app stays usable', async () => {
  const b = await boot(); await new Promise(r => setTimeout(r, 50));
  b.w.openAccountPage(); b.$('loginEmail').value = 'a@b.co'; b.$('loginPassword').value = 'secret1'; await b.w.doAuth();
  assert.ok(!/load failed/i.test(b.$('loginErr').textContent)); assert.match(b.$('loginErr').textContent, /Could not reach|unavailable|without/i);
  await startQuick(b); assert.ok(b.$('pg-match').classList.contains('open'));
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
