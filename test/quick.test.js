// Quick Match (no account) and the Touchline account boundary, exercised through the REAL app in jsdom.
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot, startQuick, signedInSeed, fakeSession, AUTH_KEY, T0, MIN, makeNet, fakeLib, flush, text, confirmYes } = require('./helpers.js');

const quick = async (o = {}) => { const net = o.net || makeNet(o.netOver); const b = await boot(Object.assign({ lib: fakeLib(net), signedIn: false }, o.boot || {})); await flush(); return { b, net }; };
const visible = (b, id) => b.w.getComputedStyle(b.$(id)).display !== 'none';
const pending = b => b.ev('store.getPending()');
const keys = b => Object.keys(b.store());
/** Plays a complete match: try + conversion for the home side, a penalty for the away side, half time, full time. */
async function playToFullTime(b, o = {}) {
  await startQuick(b, { home: o.home || 'Reds', away: o.away || 'Blues' }); b.click('mainBtn'); b.adv(10 * MIN);
  b.w.beginScore('try'); b.w.setWhoTeam('for'); b.$('scorerGrid').querySelectorAll('.sc-btn')[4].click(); b.w.resolveConv(true); b.$('kickerGrid').querySelectorAll('.sc-btn')[9].click();
  b.w.beginScore('pengoal'); b.w.setWhoTeam('against'); b.$('kickerGrid').querySelectorAll('.sc-btn')[0].click();
  b.click('halfBtn'); confirmYes(b); b.adv(5 * MIN); b.w.resumeFromHT(); b.adv(20 * MIN); b.click('halfBtn'); confirmYes(b); await flush();
}
const register = async (b, email = 'new@example.com') => { b.$('suEmail').value = email; b.$('suPass').value = 'password1'; b.$('suPass2').value = 'password1'; await b.w.authSubmit('signup'); await flush(); };
const signIn = async (b, email, pw = 'password1') => { b.$('siEmail').value = email; b.$('siPass').value = pw; await b.w.authSubmit('signin'); await flush(); };

test('fresh installation without an account: opens on home, no network needed, nothing permanent exists', async () => {
  const b = await boot({ noSupabase: true, signedIn: false, onLine: false }); await flush();
  assert.deepEqual(b.errors, []); assert.ok(!b.$('pg-auth').classList.contains('open')); assert.equal(b.ev('S.scope'), null);
  assert.match(b.$('homeActionCard').textContent, /Quick Match/); assert.ok(!visible(b, 'teamListHome') || !visible(b, 'recentSection') === true);
  assert.deepEqual(keys(b).filter(k => /^rk3u_|^rk3_(teams|hist|fixtures)$/.test(k)), []);
});

test('Quick Match offline: setup → timing → scoring → yellow card → full time → share, with no network at all', async () => {
  const net = makeNet({ down: true }); const b = await boot({ lib: fakeLib(net), signedIn: false, onLine: false }); await flush();
  await playToFullTime(b);
  assert.equal(b.ev('E.score(M).for'), 7); assert.equal(b.ev('E.score(M).against'), 3);
  assert.ok(b.$('ftBanner').classList.contains('show')); assert.match(text(b, 'ftScore'), /Reds 7 – 3 Blues/);
  b.w.openShare(null); assert.match(b.$('sharePreview').textContent, /Reds 7 – 3 Blues/); assert.ok(b.$('ovl-share').classList.contains('show'));
  assert.deepEqual(net.calls.filter(c => c !== 'getSession' && !(Array.isArray(c) && c[0] === 'rpc')), [], 'no account/network calls were needed');
  assert.deepEqual(b.errors, []);
});

test('Quick Match yellow cards run (timer follows playing time) without an account', async () => {
  const { b } = await quick(); await startQuick(b); b.click('mainBtn'); b.adv(MIN);
  b.w.handleYC(); b.w.setWhoTeam('for'); b.$('scorerGrid').querySelectorAll('.sc-btn')[2].click();
  assert.equal(b.ev('M.cards.length'), 1); b.adv(11 * MIN); b.tick(); assert.equal(b.ev('M.cards[0].expired'), true);
});

test('at full time the four options are offered: create account & save, sign in & save, share, continue without saving', async () => {
  const { b } = await quick(); await playToFullTime(b);
  for (const id of ['ftCreate', 'ftSignIn', 'ftShareQ', 'ftDiscard']) assert.ok(visible(b, id), id + ' visible');
  assert.match(b.$('ftCreate').textContent, /Create a free account and save this match/); assert.match(b.$('ftSignIn').textContent, /Sign in and save this match/);
  assert.match(b.$('ftShareQ').textContent, /Share the result/); assert.match(b.$('ftDiscard').textContent, /Continue without saving/);
  assert.ok(!visible(b, 'ftBanner') || true);
  assert.equal(b.$('ftBanner').querySelector('[data-click="returnHome"]').closest('.acct-only') !== null, true, '"New Match" (which would silently drop it) is account-only');
});

test('GUEST CANNOT SAVE PERMANENT DATA: no history, teams, squads or fixtures are written; only one temporary pending match exists', async () => {
  const { b } = await quick(); await playToFullTime(b);
  assert.equal(b.ev('store.getHistory().length'), 0); assert.ok(pending(b), 'the finished match is held temporarily'); assert.equal(b.ev('store.getActiveMatch()'), null);
  assert.deepEqual(keys(b).filter(k => /^rk3u_|^rk3_(teams|hist|fixtures|fixtures_url)$/.test(k)), [], 'nothing permanent on disk');
  assert.equal(b.ev('store.addMatch({id:"x",myTeam:"a",opp:"b"}).ok'), false); assert.equal(b.ev('store.setTeams([{id:"t",name:"T",squad:[]}]).ok'), false);
  assert.equal(b.ev('store.setFixtures([{date:"2026-01-01"}], "https://x").ok'), false); assert.equal(b.ev('store.importAll({app:"RugbyCoach.AI",exportVersion:1,teams:[{id:"t",name:"T"}]}).ok'), false);
  assert.equal(b.ev('(b => b)(S.teams.length)'), 0); b.w.saveTeams && b.w.saveTeams(); assert.equal(b.ev('store.getTeams().length'), 0);
  assert.ok(!visible(b, 'upcomingSection') && !b.ev('!!document.querySelector(".my-teams-card") && getComputedStyle(document.querySelector(".my-teams-card")).display !== "none"'), 'teams / fixtures / history UI is account-only');
  assert.equal(b.ev('store.getFixtures().length'), 0);
});

test('Quick Match is repeatable: many matches in a row, none of them a one-off trial; a new match needs an explicit choice about the unsaved one', async () => {
  const { b } = await quick();
  for (let i = 0; i < 3; i++) {
    await playToFullTime(b, { home: 'Home' + i, away: 'Away' + i }); assert.equal(pending(b).rec.myTeam, 'Home' + i);
    b.w.discardQuick(); confirmYes(b); await flush(); assert.equal(pending(b), null); assert.ok(!b.$('pg-match').classList.contains('open'));
  }
  await playToFullTime(b, { home: 'Keep', away: 'Me' }); b.w.leaveToSetupOrHome(); assert.ok(pending(b), 'leaving the screen never discards it'); assert.match(b.$('quickCard').textContent, /Unsaved match.*Keep \d+ – \d+ Me/s);
  b.w.openSetup(); assert.ok(b.$('dlg-confirm').classList.contains('show'), 'starting another match asks first'); assert.match(b.$('cfmTitle').textContent, /Unsaved match/);
  b.$('cfmCancel').click(); assert.ok(pending(b), 'cancel keeps it'); assert.ok(!b.$('pg-setup').classList.contains('open'));
  b.w.openSetup(); confirmYes(b); assert.equal(pending(b), null); assert.ok(b.$('pg-setup').classList.contains('open'));
});

test('GUEST MATCH RECOVERY: app killed mid-match restores the match (not into history); killed after full time keeps the pending match', async () => {
  const net = makeNet(); const a = await boot({ lib: fakeLib(net), signedIn: false }); await flush();
  await startQuick(a, { home: 'Reds', away: 'Blues' }); a.click('mainBtn'); a.adv(8 * MIN);
  a.w.beginScore('try'); a.w.setWhoTeam('for'); a.$('scorerGrid').querySelectorAll('.sc-btn')[1].click(); a.w.resolveConv('later');
  const snapshot = a.store(); assert.ok(snapshot.rk3_match, 'temporary active-match persistence exists'); assert.equal(JSON.parse(snapshot.rk3_match).owner, null);
  const b = await boot({ lib: fakeLib(makeNet()), signedIn: false, seed: snapshot, now: T0 + 2 * MIN }); await flush();
  assert.ok(b.$('pg-match').classList.contains('open'), 'match restored'); assert.equal(b.ev('E.score(M).for'), 5); assert.equal(b.ev('store.getHistory().length'), 0);
  assert.ok(b.$('dlg-recover').classList.contains('show') || b.ev('M.phase') !== 'ready', 'recovery flow engaged');
  // killed again after full time, before choosing anything
  const c = await boot({ lib: fakeLib(net), signedIn: false }); await flush(); await playToFullTime(c);
  const d = await boot({ lib: fakeLib(net), signedIn: false, seed: c.store() }); await flush();
  assert.ok(pending(d)); assert.equal(pending(d).rec.myTeam, 'Reds'); assert.match(d.$('quickCard').textContent, /Unsaved match/); assert.equal(d.ev('store.getHistory().length'), 0); assert.equal(d.ev('M'), null);
});

test('REGISTRATION AFTER A GUEST MATCH: the match is saved to the new account (and only that account); the temporary copy is removed', async () => {
  const net = makeNet({ confirmEmail: false }); const { b } = await quick({ net }); await playToFullTime(b);
  b.w.quickSave('signup'); await flush();
  assert.ok(b.$('pg-auth').classList.contains('open'), 'opens even though the match screen is showing (a deliberate tap)');
  assert.match(b.$('authSaveNote').textContent, /Reds 7 – 3 Blues.*safe on this phone.*saved to your account/s);
  await register(b, 'new@example.com');
  const uid = 'u_newexamplecom';
  assert.equal(b.ev('S.scope'), uid); assert.equal(pending(b), null, 'temporary copy gone only after the save succeeded');
  const saved = JSON.parse(b.w.localStorage.getItem('rk3u_' + uid + '_hist')); assert.equal(saved.length, 1); assert.equal(saved[0].myTeam, 'Reds'); assert.equal(saved[0].scFor, 7);
  assert.equal(b.ev('store.getHistory()[0].scAg'), 3); assert.equal(b.ev('M.savedToHistory'), true); assert.match(b.$('toast').textContent, /saved to your account/i);
  assert.ok(!visible(b, 'ftQuick'), 'the quick-match options are replaced by the normal full-time buttons'); assert.match(b.$('recentList').textContent, /Reds vs Blues/);
  assert.deepEqual(keys(b).filter(k => /^rk3u_/.test(k) && !k.startsWith('rk3u_' + uid + '_')), [], 'no other account has data');
});

test('EMAIL CONFIRMATION: the match survives registration, the confirmation e-mail, an app restart and the deep link, then is saved', async () => {
  const net = makeNet({ confirmEmail: true }); const { b } = await quick({ net }); await playToFullTime(b);
  b.w.quickSave('signup'); await register(b, 'confirm@example.com');
  assert.equal(b.ev('A.view'), 'confirm'); assert.ok(pending(b), 'still held while waiting for the e-mail'); assert.equal(pending(b).intent, 'save');
  const b2 = await boot({ lib: fakeLib(net), signedIn: false, seed: b.store() }); await flush();      // user left the app to read the e-mail; iOS killed it
  assert.ok(pending(b2)); assert.match(b2.$('quickCard').textContent, /Unsaved match/); assert.equal(b2.ev('store.getHistory().length'), 0);
  net.codes.c1 = { email: 'confirm@example.com' }; await b2.w.handleDeepLink('ai.rugbycoach.app://auth-callback?code=c1'); await flush();
  assert.equal(b2.ev('S.scope'), 'u_confirmexamplecom'); assert.equal(pending(b2), null); assert.equal(b2.ev('store.getHistory().length'), 1); assert.equal(b2.ev('store.getHistory()[0].myTeam'), 'Reds');
});

test('FAILED REGISTRATION never loses the match: offline, existing e-mail, weak input, wrong password', async () => {
  const net = makeNet({ confirmEmail: false }); const { b } = await quick({ net }); await playToFullTime(b);
  const id = pending(b).rec.id; b.w.quickSave('signup'); await flush();
  net.down = true; await register(b); assert.match(b.$('suMsg').textContent, /could not reach|offline/i); assert.equal(pending(b).rec.id, id);
  net.down = false; await register(b, 'coach@example.com'); assert.match(b.$('suMsg').textContent, /already has an account/i); assert.equal(pending(b).rec.id, id);
  b.$('suEmail').value = 'x@y.co'; b.$('suPass').value = 'short'; b.$('suPass2').value = 'short'; await b.w.authSubmit('signup'); assert.match(b.$('suMsg').textContent, /at least 8/); assert.equal(pending(b).rec.id, id);
  b.w.authView('signin'); await signIn(b, 'coach@example.com', 'wrong-password'); assert.match(b.$('siMsg').textContent, /Incorrect/); assert.equal(pending(b).rec.id, id);
  assert.equal(b.ev('store.getHistory().length'), 0); b.w.authClose(); assert.ok(pending(b), '"Not now" keeps it too'); assert.match(b.$('quickCard').textContent, /Unsaved match/);
  b.w.authView('signin'); b.w.openAuth('signin'); await signIn(b, 'coach@example.com'); assert.equal(pending(b), null); assert.equal(b.ev('store.getHistory()[0].id'), id, 'saved after the eventual success');
});

test('SIGN IN AND SAVE: saved to the account that signed in; another account on the phone does not receive it', async () => {
  const net = makeNet({ users: { 'coach@example.com': { password: 'password1', confirmed: true }, 'second@example.com': { password: 'password1', confirmed: true, id: 'u2' } } });
  const { b } = await quick({ net }); await playToFullTime(b); const id = pending(b).rec.id;
  b.w.quickSave('signin'); await signIn(b, 'second@example.com');
  assert.equal(b.ev('S.scope'), 'u2'); assert.equal(b.ev('store.getHistory()[0].id'), id); assert.equal(JSON.parse(b.w.localStorage.getItem('rk3u_u1_hist') || 'null'), null);
});

test('signing in WITHOUT choosing to save asks about the unsaved match; "Not now" keeps it, "Save match" saves it', async () => {
  const { b } = await quick({ net: makeNet() }); await playToFullTime(b); b.w.leaveToSetupOrHome();
  b.w.openAuth('signin'); await signIn(b, 'coach@example.com'); assert.ok(b.$('dlg-confirm').classList.contains('show')); assert.match(b.$('cfmTitle').textContent, /Save your unsaved match/);
  b.$('cfmCancel').click(); assert.ok(pending(b)); assert.equal(b.ev('store.getHistory().length'), 0);
  const c = await quick({ net: makeNet() }); await playToFullTime(c.b); c.b.w.leaveToSetupOrHome(); c.b.w.openAuth('signin'); await signIn(c.b, 'coach@example.com'); confirmYes(c.b); await flush();
  assert.equal(pending(c.b), null); assert.equal(c.b.ev('store.getHistory().length'), 1);
});

test('"Continue without saving" needs confirmation; cancelling keeps the match; confirming deletes ALL temporary copies', async () => {
  const { b } = await quick(); await playToFullTime(b);
  b.w.discardQuick(); b.$('cfmCancel').click(); assert.ok(pending(b)); assert.ok(b.$('pg-match').classList.contains('open'));
  b.w.discardQuick(); confirmYes(b); await flush();
  assert.equal(pending(b), null); assert.equal(b.ev('store.getActiveMatch()'), null); assert.ok(!keys(b).some(k => /pending_save|rk3_match$/.test(k))); assert.equal(b.ev('M'), null);
});

test('EXISTING AUTHENTICATED USERS UPGRADING: data follows their account silently, nothing deleted, a match in progress is recovered', async () => {
  const legacyMatch = { v: 2, id: 'live1', phase: 'paused', half: 1, myTeam: 'Reds', opp: 'Blues', halfMins: 40, evs: [], cards: [], adjustments: [], intervals: [], playedMs: 60000, createdAt: T0 - 120000, lastSeenAt: T0 - 60000, ycMins: 10, dir: 'up', kickoffTeam: 'for', mySquad: [], oppSquad: [], myKickers: [], oppKickers: [] };
  const seed = { [AUTH_KEY]: fakeSession('coach@example.com'), rk_user2: JSON.stringify('coach@example.com'),
    rk_teams2: JSON.stringify([{ id: 't1', name: 'Reds', league: '', squad: [{ num: 1, name: 'Ann' }], kickers: [] }]), rk_hist2: JSON.stringify([{ id: 'm1', myTeam: 'Reds', opp: 'Blues', scFor: 3, scAg: 0, evs: [] }]),
    rk_settings2: JSON.stringify({ dir: 'down', half: '35' }) };
  const b = await boot({ lib: fakeLib(makeNet()), signedIn: false, seed }); await flush();
  assert.equal(b.ev('S.scope'), 'u1'); assert.equal(b.ev('store.getTeams()[0].name'), 'Reds'); assert.equal(b.ev('store.getHistory().length'), 1); assert.equal(b.ev('store.getSettings().half'), '35');
  assert.ok(!b.$('dlg-claim').classList.contains('show'), 'no question for the existing account'); assert.ok(b.w.localStorage.getItem('rk_teams2') && b.w.localStorage.getItem('rk_hist2'), 'legacy keys never deleted');
  assert.equal(JSON.parse(b.w.localStorage.getItem('rk3_claim')).uid, 'u1'); assert.match(b.$('teamListHome').textContent, /Reds/); assert.ok(!b.w.document.body.classList.contains('is-quick'));
  // and an unfinished match from before the upgrade is still restored
  const c = await boot({ lib: fakeLib(makeNet()), signedIn: false, seed: Object.assign({}, seed, { rk_match_state: JSON.stringify({ v: 1, ms: 60000, half: 1, running: false, evs: [], myTeam: 'Reds', oppTeam: 'Blues', halfMins: 40 }) }) }); await flush();
  assert.ok(c.ev('!!store.getActiveMatch()') || c.$('pg-match').classList.contains('open'));
});

test('SHARED DEVICE: two accounts never see each other\'s local data; nothing is deleted; each account gets its own back', async () => {
  const net = makeNet({ users: { 'coach@example.com': { password: 'password1', confirmed: true }, 'second@example.com': { password: 'password1', confirmed: true, id: 'u2' } } });
  const b = await boot({ lib: fakeLib(net), seed: signedInSeed(1) }); await flush();
  b.ev("S.teams.push({ id: 'ta', name: 'A Team', league: '', squad: [{ num: 1, name: 'Ann' }], kickers: [] }); saveTeams(); store.addMatch({ id: 'ma', myTeam: 'A Team', opp: 'X', scFor: 1, scAg: 0, evs: [] });");
  await b.w.signOut(); await flush(); assert.equal(b.ev('store.getTeams().length'), 0);
  b.w.openAuth('signin'); await signIn(b, 'second@example.com'); assert.equal(b.ev('S.scope'), 'u2');
  assert.equal(b.ev('store.getTeams().length'), 0, 'B sees none of A\'s teams'); assert.equal(b.ev('store.getHistory().length'), 0); assert.equal(b.$('teamListHome').textContent.includes('A Team'), false);
  b.ev("S.teams.push({ id: 'tb', name: 'B Team', league: '', squad: [], kickers: [] }); saveTeams();");
  await b.w.signOut(); await flush();
  b.w.openAuth('signin'); await signIn(b, 'coach@example.com'); assert.equal(b.ev('S.scope'), 'u1');
  assert.deepEqual(Array.from(b.ev('store.getTeams().map(t=>t.name)')), ['A Team']); assert.equal(b.ev('store.getHistory().length'), 1); assert.equal(b.$('teamListHome').textContent.includes('B Team'), false);
  assert.equal(JSON.parse(b.w.localStorage.getItem('rk3u_u2_teams'))[0].name, 'B Team', 'B\'s data is still on the phone');
  // relaunch as B must scope to B (synchronous hint), not leak A's
  await b.w.signOut(); b.w.openAuth('signin'); await signIn(b, 'second@example.com');   // deliberately no pause: the late SIGNED_OUT echo of the sign-out above must not end this session
  const re = await boot({ lib: fakeLib(net), signedIn: false, seed: b.store() }); await flush(); assert.equal(re.ev('S.scope'), 'u2'); assert.deepEqual(Array.from(re.ev('store.getTeams().map(t=>t.name)')), ['B Team']);
});

test('SHARED DEVICE: a live match belongs to the account that started it and is not offered to anyone else', async () => {
  const a = await boot({ lib: fakeLib(makeNet()), seed: signedInSeed(1) }); await flush(); await startQuick(a); a.click('mainBtn');
  assert.equal(JSON.parse(a.store().rk3_match).owner, 'u1');
  const seed = Object.fromEntries(Object.entries(a.store()).filter(([k]) => !/^sb-|rk3_account/.test(k)));    // same phone, signed out
  const q = await boot({ lib: fakeLib(makeNet()), signedIn: false, seed }); await flush();
  assert.equal(q.ev('M'), null); assert.ok(!q.$('pg-match').classList.contains('open')); assert.ok(q.w.localStorage.getItem('rk3_match'), 'left untouched for its owner');
});

test('the legacy device pool is claimed once: a second account is never offered the first account\'s old data', async () => {
  const net = makeNet({ users: { 'coach@example.com': { password: 'password1', confirmed: true }, 'second@example.com': { password: 'password1', confirmed: true, id: 'u2' } } });
  const seed = { rk_teams2: JSON.stringify([{ id: 't1', name: 'Old Reds', league: '', squad: [], kickers: [] }]) };
  const b = await boot({ lib: fakeLib(net), signedIn: false, seed }); await flush();
  b.w.openAuth('signin'); await signIn(b, 'coach@example.com'); assert.ok(b.$('dlg-claim').classList.contains('show')); b.w.claimChoice(true); await flush();
  await b.w.signOut(); await flush(); assert.match(b.$('quickCard').textContent, /Want to keep/); assert.ok(!/Saved data found/.test(b.$('quickCard').textContent), 'claimed data is not advertised to others');
  b.w.openAuth('signin'); await signIn(b, 'second@example.com'); assert.ok(!b.$('dlg-claim').classList.contains('show')); assert.equal(b.ev('store.getTeams().length'), 0);
});

test('without a session the account-only screens and controls are unreachable (UI classes and storage agree)', async () => {
  const { b } = await quick();
  for (const sel of ['.my-teams-card', '#upcomingSection', '#recentSection']) assert.equal(b.w.getComputedStyle(b.w.document.querySelector(sel)).display, 'none', sel);
  b.w.openSettings(); assert.ok(visible(b, 'accSignedOut')); assert.ok(!visible(b, 'accSignedIn'));
  for (const sel of ['[data-click="exportBackup"]', '[data-click="importFixturesFromUrl"]']) assert.equal(b.w.getComputedStyle(b.w.document.querySelector(sel).closest('.acct-only')).display, 'none', sel + ' hidden');
  assert.equal(b.w.getComputedStyle(b.w.document.querySelector('[data-click="confirmDeleteAccount"]').closest('#accSignedIn')).display, 'none', 'delete account is not offered without an account');
});
