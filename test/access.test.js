// Mandatory account gate, offline access for previously signed-in users, account isolation and data preservation, exercised through the REAL app in jsdom.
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

const gated = b => b.$('pg-auth').classList.contains('open');
const signedIn = async (o = {}) => { const net = o.net || makeNet(o.netOver); const b = await boot(Object.assign({ lib: fakeLib(net), seed: signedInSeed(1) }, o.boot || {})); await flush(); return { b, net }; };
const REC = { id: 'held1', myTeam: 'Reds', opp: 'Blues', scFor: 7, scAg: 3, evs: [], half: 40, savedAt: T0 };

test('fresh installation: registration is required, even with no network; the app does not start without an account; nothing permanent exists', async () => {
  const b = await boot({ noSupabase: true, signedIn: false, onLine: false }); await flush();
  assert.deepEqual(b.errors, []); assert.ok(gated(b)); assert.equal(b.ev('A.view'), 'signup'); assert.equal(b.ev('S.scope'), null);
  assert.ok(b.w.document.body.classList.contains('signed-out'));
  b.$('suEmail').value = 'new@example.com'; b.$('suPass').value = 'password1'; b.$('suPass2').value = 'password1'; await b.w.authSubmit('signup'); await flush();
  assert.ok(gated(b), 'cannot get past the gate without an account'); assert.ok(b.$('suMsg').textContent.length > 0, 'a clear message explains why');
  assert.deepEqual(keys(b).filter(k => /^rk3u_|^rk3_(teams|hist|fixtures)$/.test(k)), []);
});

test('the gate offers no way to skip: no guest / Quick Match / "Not now" wording or controls anywhere in the app', async () => {
  const b = await boot({ lib: fakeLib(makeNet()), signedIn: false }); await flush();
  const html = b.w.document.documentElement.outerHTML;
  assert.ok(!/Quick Match|quickSave|quickCard|continue as guest|Continue without (saving|an account)|is-quick/i.test(html), 'no guest-mode markup');
  for (const id of ['authClose', 'quickCard', 'ftQuick']) assert.equal(b.w.document.getElementById(id), null, id + ' must not exist');
  b.w.dispatchEvent(new b.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); assert.ok(gated(b), 'Escape does not dismiss the gate');
});

test('PREVIOUSLY AUTHENTICATED user, no network: opens straight to home, plays a whole match offline and it is saved to their history', async () => {
  const net = makeNet({ down: true }); const { b } = await signedIn({ net, boot: { onLine: false } });
  assert.ok(!gated(b)); assert.equal(b.ev('S.scope'), 'u1');
  await playToFullTime(b);
  assert.equal(b.ev('E.score(M).for'), 7); assert.equal(b.ev('E.score(M).against'), 3); assert.match(text(b, 'ftScore'), /Reds 7 – 3 Blues/);
  assert.equal(b.ev('store.getHistory().length'), 1); assert.equal(b.ev('store.getHistory()[0].myTeam'), 'Reds'); assert.equal(pending(b), null);
  b.w.openShare(null); assert.match(b.$('sharePreview').textContent, /Reds 7 – 3 Blues/);
  assert.deepEqual(net.calls.filter(c => c !== 'getSession' && c !== 'getUser' && !(Array.isArray(c) && c[0] === 'rpc')), [], 'no account/network calls were needed'); assert.deepEqual(b.errors, []);
});

test('full time offers only the normal buttons (share, stats, timeline, new match): no "save to account" prompts, nothing to lose', async () => {
  const { b } = await signedIn(); await playToFullTime(b);
  assert.equal(b.$('ftBanner').querySelector('[data-click="returnHome"]').getAttribute('data-click'), 'returnHome');
  assert.ok(!/Create a free account|Sign in and save|Continue without saving/i.test(b.$('ftBanner').textContent));
  b.w.returnHome(); assert.match(b.$('recentList').textContent, /Reds vs Blues/);
});

test('signed out, the account-only data is unreachable: storage refuses permanent reads and writes (UI and storage agree)', async () => {
  const { b } = await quick();
  assert.equal(b.ev('store.addMatch({id:"x",myTeam:"a",opp:"b"}).ok'), false); assert.equal(b.ev('store.setTeams([{id:"t",name:"T",squad:[]}]).ok'), false);
  assert.equal(b.ev('store.setFixtures([{date:"2026-01-01"}], "https://x").ok'), false); assert.equal(b.ev('store.importAll({app:"RugbyCoach.AI",exportVersion:1,teams:[{id:"t",name:"T"}]}).ok'), false);
  assert.equal(b.ev('store.getTeams().length'), 0); assert.equal(b.ev('store.getHistory().length'), 0); assert.equal(b.ev('store.getFixtures().length'), 0);
  assert.equal(b.w.getComputedStyle(b.$('app')).visibility, 'hidden', 'screens behind the gate are hidden from focus and VoiceOver');
});

// ───────────── an unsaved match is never destroyed ─────────────
test('a finished match held by a pre-release build survives the gate, an app restart and a failed sign-in, then is OFFERED to the account that signs in', async () => {
  const net = makeNet();
  const seeded = await boot({ lib: fakeLib(net), signedIn: false }); await flush(); seeded.ev('store.setPending(' + JSON.stringify(REC) + ')');
  const b = await boot({ lib: fakeLib(net), signedIn: false, seed: seeded.store() }); await flush();
  assert.ok(gated(b)); assert.ok(pending(b), 'held, not deleted'); assert.match(b.$('authSaveNote').textContent, /Reds 7 – 3 Blues.*safe on this phone/s);
  b.w.authView('signin'); await signIn(b, 'coach@example.com', 'wrong-password'); assert.match(b.$('siMsg').textContent, /Incorrect/); assert.ok(pending(b), 'a failed sign-in keeps it');
  await signIn(b, 'coach@example.com'); assert.ok(!gated(b));
  assert.ok(b.$('dlg-confirm').classList.contains('show')); assert.match(b.$('cfmTitle').textContent, /Save your unsaved match/);
  b.$('cfmCancel').click(); assert.ok(pending(b), '"not now" keeps it'); assert.equal(b.ev('store.getHistory().length'), 0);
  assert.match(b.$('pendingCard').textContent, /Unsaved match.*Reds 7 – 3 Blues/s, 'a signed-in user can still find and save it later');
  b.w.savePendingNow(); await flush(); assert.equal(pending(b), null); assert.equal(b.ev('store.getHistory().length'), 1); assert.equal(b.ev('store.getHistory()[0].id'), 'held1'); assert.equal(b.$('pendingCard').innerHTML, '');
});

test('an unsaved match is only discarded after an explicit, confirmed choice', async () => {
  const { b } = await signedIn(); b.ev('store.setPending(' + JSON.stringify(REC) + ')'); b.w.renderHome();
  b.w.discardPending(); b.$('cfmCancel').click(); assert.ok(pending(b), 'cancel keeps it');
  b.w.discardPending(); confirmYes(b); await flush(); assert.equal(pending(b), null); assert.equal(b.ev('store.getHistory().length'), 0);
});

test('a live match left by a pre-release build (no owner) is not opened behind the gate, and is adopted by the account that signs in', async () => {
  const net = makeNet(); const a = await boot({ lib: fakeLib(net), signedIn: false }); await flush();
  await startQuick(a); a.click('mainBtn'); a.adv(3 * MIN);
  const owned = JSON.parse(a.store().rk3_match); owned.owner = null; const seed = Object.assign(a.store(), { rk3_match: JSON.stringify(owned) });
  const b = await boot({ lib: fakeLib(net), signedIn: false, seed, now: T0 + 3 * MIN }); await flush();
  assert.ok(gated(b)); assert.equal(b.ev('M'), null, 'not opened behind the gate'); assert.ok(b.w.localStorage.getItem('rk3_match'), 'left on the phone');
  await signIn(b, 'coach@example.com'); assert.ok(b.ev('M') !== null, 'restored for the account that signed in'); assert.equal(b.ev('M.owner'), 'u1');
  assert.equal(b.ev('M.myTeam'), 'Reds');
});

test('a session lost at full time never loses the match: it is held, then saved to the account that signs in', async () => {
  const net = makeNet(); const { b } = await signedIn({ net }); await startQuick(b); b.click('mainBtn'); b.adv(MIN);
  b.ev("A.scopeResetPending = false; applyScope(null)");           // the account vanished during the match
  b.w.finishMatch(); await flush();
  assert.ok(pending(b), 'held temporarily'); assert.equal(b.ev('store.getHistory().length'), 0); assert.match(b.$('toast').textContent, /sign in to save/i);
  b.w.returnHome(); b.w.authView('signin'); await signIn(b, 'coach@example.com'); b.$('cfmOk').click(); await flush();
  assert.equal(pending(b), null); assert.equal(b.ev('store.getHistory().length'), 1);
});

test('EXISTING AUTHENTICATED USERS UPGRADING: data follows their account silently, nothing deleted, a match in progress is recovered', async () => {
  const legacyMatch = { v: 2, id: 'live1', phase: 'paused', half: 1, myTeam: 'Reds', opp: 'Blues', halfMins: 40, evs: [], cards: [], adjustments: [], intervals: [], playedMs: 60000, createdAt: T0 - 120000, lastSeenAt: T0 - 60000, ycMins: 10, dir: 'up', kickoffTeam: 'for', mySquad: [], oppSquad: [], myKickers: [], oppKickers: [] };
  const seed = { [AUTH_KEY]: fakeSession('coach@example.com'), rk_user2: JSON.stringify('coach@example.com'),
    rk_teams2: JSON.stringify([{ id: 't1', name: 'Reds', league: '', squad: [{ num: 1, name: 'Ann' }], kickers: [] }]), rk_hist2: JSON.stringify([{ id: 'm1', myTeam: 'Reds', opp: 'Blues', scFor: 3, scAg: 0, evs: [] }]),
    rk_settings2: JSON.stringify({ dir: 'down', half: '35' }) };
  const b = await boot({ lib: fakeLib(makeNet()), signedIn: false, seed }); await flush();
  assert.equal(b.ev('S.scope'), 'u1'); assert.equal(b.ev('store.getTeams()[0].name'), 'Reds'); assert.equal(b.ev('store.getHistory().length'), 1); assert.equal(b.ev('store.getSettings().half'), '35');
  assert.ok(!b.$('dlg-claim').classList.contains('show'), 'no question for the existing account'); assert.ok(b.w.localStorage.getItem('rk_teams2') && b.w.localStorage.getItem('rk_hist2'), 'legacy keys never deleted');
  assert.equal(JSON.parse(b.w.localStorage.getItem('rk3_claim')).uid, 'u1'); assert.match(b.$('teamListHome').textContent, /Reds/); assert.ok(!b.w.document.body.classList.contains('signed-out'));
  // and an unfinished match from before the upgrade is still restored
  const c = await boot({ lib: fakeLib(makeNet()), signedIn: false, seed: Object.assign({}, seed, { rk_match_state: JSON.stringify({ v: 1, ms: 60000, half: 1, running: false, evs: [], myTeam: 'Reds', oppTeam: 'Blues', halfMins: 40 }) }) }); await flush();
  assert.ok(c.ev('!!store.getActiveMatch()') || c.$('pg-match').classList.contains('open'));
});

test('SHARED DEVICE: two accounts never see each other\'s local data; nothing is deleted; each account gets its own back', async () => {
  const net = makeNet({ users: { 'coach@example.com': { password: 'password1', confirmed: true }, 'second@example.com': { password: 'password1', confirmed: true, id: 'u2' } } });
  const b = await boot({ lib: fakeLib(net), seed: signedInSeed(1) }); await flush();
  b.ev("S.teams.push({ id: 'ta', name: 'A Team', league: '', squad: [{ num: 1, name: 'Ann' }], kickers: [] }); saveTeams(); store.addMatch({ id: 'ma', myTeam: 'A Team', opp: 'X', scFor: 1, scAg: 0, evs: [] });");
  await b.w.signOut(); await flush(); assert.equal(b.ev('store.getTeams().length'), 0);
  await signIn(b, 'second@example.com'); assert.equal(b.ev('S.scope'), 'u2');
  assert.equal(b.ev('store.getTeams().length'), 0, 'B sees none of A\'s teams'); assert.equal(b.ev('store.getHistory().length'), 0); assert.equal(b.$('teamListHome').textContent.includes('A Team'), false);
  b.ev("S.teams.push({ id: 'tb', name: 'B Team', league: '', squad: [], kickers: [] }); saveTeams();");
  await b.w.signOut(); await flush();
  await signIn(b, 'coach@example.com'); assert.equal(b.ev('S.scope'), 'u1');
  assert.deepEqual(Array.from(b.ev('store.getTeams().map(t=>t.name)')), ['A Team']); assert.equal(b.ev('store.getHistory().length'), 1); assert.equal(b.$('teamListHome').textContent.includes('B Team'), false);
  assert.equal(JSON.parse(b.w.localStorage.getItem('rk3u_u2_teams'))[0].name, 'B Team', 'B\'s data is still on the phone');
  // relaunch as B must scope to B (synchronous hint), not leak A's
  await b.w.signOut(); await signIn(b, 'second@example.com');   // deliberately no pause: the late SIGNED_OUT echo of the sign-out above must not end this session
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
  await signIn(b, 'coach@example.com'); assert.ok(b.$('dlg-claim').classList.contains('show')); b.w.claimChoice(true); await flush();
  await b.w.signOut(); await flush(); assert.ok(gated(b));
  await signIn(b, 'second@example.com'); assert.ok(!b.$('dlg-claim').classList.contains('show')); assert.equal(b.ev('store.getTeams().length'), 0);
});

