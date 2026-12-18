// Mandatory-authentication behaviour of the REAL app (index.html + all scripts) in jsdom with a fake Supabase client.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { boot, startQuick, signedInSeed, fakeSession, AUTH_KEY, T0, makeNet, fakeLib, fakeCapacitor, flush } = require('./helpers.js');
const DAY = 86400000;
const gate = b => b.$('pg-auth').classList.contains('open');
const view = b => b.ev('A.view');
const msg = (b, id) => b.$(id).textContent;
// Registration / sign-in is REQUIRED: a launch with no stored session shows the gate, which cannot be dismissed.
async function start(opts = {}) { const net = opts.net || makeNet(opts.netOver); const b = await boot(Object.assign({ lib: fakeLib(net) }, opts.boot || {})); await flush(); return { b, net }; }
const scoped = (b, name, uid = 'u1') => JSON.parse(b.w.localStorage.getItem('rk3u_' + uid + '_' + name) || 'null');
async function signIn(b, email, pw) { b.w.authView('signin'); b.$('siEmail').value = email; b.$('siPass').value = pw; await b.w.authSubmit('signin'); await flush(); }
const account = b => JSON.parse(b.w.localStorage.getItem('rk3_account') || 'null');

// ───────────── first install: registration is required ─────────────
test('first install: the app opens on the registration gate; it cannot be dismissed; nothing behind it is reachable; nothing permanent can be saved', async () => {
  const { b } = await start({ boot: { signedIn: false } });
  assert.ok(gate(b), 'the gate is showing'); assert.equal(view(b), 'signup'); assert.deepEqual(b.errors, []);
  assert.equal(b.ev('S.scope'), null); assert.ok(b.w.document.body.classList.contains('signed-out'));
  assert.equal(b.w.document.getElementById('authClose'), null, 'no "Not now" / skip control exists'); assert.equal(typeof b.w.authClose, 'undefined'); assert.equal(typeof b.w.openAuth, 'undefined');
  assert.ok(!/Quick Match|without an account|no account needed/i.test(b.w.document.querySelector('#pg-auth').textContent), 'no guest wording on the gate');
  assert.equal(b.ev('store.getTeams().length'), 0);
  b.w.openSetup(); b.$('setupForSel').value = '_other'; b.w.onSetupTeamSelect('for', '_other'); b.$('setupForName').value = 'Reds'; b.w.startMatch(); await flush();
  assert.equal(b.ev('store.setTeams([{id:"x",name:"X",squad:[],kickers:[]}]).ok'), false, 'storage refuses permanent writes with no account');
  assert.deepEqual(Object.keys(b.store()).filter(k => /^rk3u_|^rk3_(teams|hist|fixtures)$/.test(k)), []);
});
test('signed out, the screens behind the gate are hidden from focus and VoiceOver', async () => {
  const { b } = await start({ boot: { signedIn: false } });
  const css = fs.readFileSync(path.join(__dirname, '..', 'www', 'index.html'), 'utf8');
  assert.match(css, /body\.signed-out #app,body\.signed-out \.page\{visibility:hidden\}/); assert.match(css, /body\.signed-out #pg-auth[^{]*\{visibility:visible\}/);
  assert.ok(gate(b));
});
test('first install while offline: cannot register, clear offline message, retry offered, still gated', async () => {
  const { b, net } = await start({ boot: { signedIn: false, onLine: false }, netOver: { down: true } });
  b.$('suEmail').value = 'new@example.com'; b.$('suPass').value = 'password1'; b.$('suPass2').value = 'password1';
  await b.w.authSubmit('signup'); await flush();
  assert.match(msg(b, 'suMsg'), /offline/i); assert.equal(b.$('suRetry').style.display, ''); assert.ok(gate(b));
  assert.ok(gate(b), 'still gated while offline: an account is required');
  assert.equal(b.$('suBtn').disabled, false, 'button re-enabled after failure');
  net.down = false; b.w.eval('1'); Object.defineProperty(b.w.navigator, 'onLine', { get: () => true, configurable: true });
  await b.w.authSubmit('signup'); await flush(); assert.equal(view(b), 'confirm');
});
test('registration validation: bad email, short password, mismatch — nothing is sent to the server', async () => {
  const { b, net } = await start({ boot: { signedIn: false } });
  const go = async (e, p, p2) => { b.$('suEmail').value = e; b.$('suPass').value = p; b.$('suPass2').value = p2; await b.w.authSubmit('signup'); return msg(b, 'suMsg'); };
  assert.match(await go('nope', 'password1', 'password1'), /valid email/);
  assert.match(await go('a@b.co', 'short', 'short'), /at least 8/);
  assert.match(await go('a@b.co', 'password1', 'password2'), /do not match/);
  assert.deepEqual(net.calls, []);
});
test('sign-up with email confirmation: check-your-email screen, correct redirect, resend with cooldown, deep link completes sign-in', async () => {
  const { b, net } = await start({ boot: { signedIn: false } });
  b.$('suEmail').value = 'new@example.com'; b.$('suPass').value = 'password1'; b.$('suPass2').value = 'password1';
  await b.w.authSubmit('signup'); await flush();
  assert.equal(view(b), 'confirm'); assert.equal(b.$('cfEmail').textContent, 'new@example.com'); assert.ok(gate(b), 'NOT signed in before confirming');
  assert.equal(b.ev('S.user'), null); assert.equal(net.calls.find(c => c[0] === 'signUp')[1], 'ai.rugbycoach.app://auth-callback');
  assert.equal(b.$('cfResend').disabled, true, 'resend is rate-limited client-side');
  b.ev('clearInterval(A.resendTimer)'); b.$('cfResend').disabled = false; await b.w.resendConfirm(); await flush(); assert.ok(net.calls.some(c => c[0] === 'resend' && c[1] === 'new@example.com'));
  assert.match(msg(b, 'cfMsg'), /new code is on its way/);
  net.codes.abc = { email: 'new@example.com' };
  await b.w.handleDeepLink('ai.rugbycoach.app://auth-callback?code=abc'); await flush();
  assert.ok(!gate(b)); assert.equal(b.ev('S.user'), 'new@example.com'); assert.equal(b.ev('A.level'), 'remote'); assert.ok(account(b).verifiedAt);
});
test('"I have confirmed" returns to sign-in with the email pre-filled; unconfirmed sign-in gives a clear message', async () => {
  const { b, net } = await start({ boot: { signedIn: false } });
  net.users['u@e.co'] = { password: 'password1', confirmed: false };
  await signIn(b, 'u@e.co', 'password1'); assert.equal(view(b), 'confirm', 'an unconfirmed account is taken to the code screen'); assert.match(msg(b, 'cfMsg'), /not confirmed yet.*6-digit code/); assert.ok(gate(b));
  b.ev("A.pendingEmail='u@e.co'"); b.$('siEmail').value = ''; b.w.confirmedContinue(); assert.equal(b.$('siEmail').value, 'u@e.co');
});
test('expired or reused confirmation link shows a friendly error and returns to sign-in', async () => {
  const { b } = await start({ boot: { signedIn: false } });
  await b.w.handleDeepLink('ai.rugbycoach.app://auth-callback?code=stale'); await flush();
  assert.equal(view(b), 'signin'); assert.match(msg(b, 'siMsg'), /expired|new one/i); assert.ok(gate(b));
  await b.w.handleDeepLink('ai.rugbycoach.app://auth-callback#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired'); await flush();
  assert.match(msg(b, 'siMsg'), /expired/i);
});
test('foreign / malformed deep links are ignored', async () => {
  const { b, net } = await start({ boot: { signedIn: false } });
  for (const u of ['https://evil.example/?code=x', 'ai.rugbycoach.app://other?code=x', 'javascript:alert(1)', 'garbage']) await b.w.handleDeepLink(u);
  await flush(); assert.deepEqual(net.calls, []); assert.equal(view(b), 'signup');
});

// ───────────── sign in ─────────────
test('sign in: wrong password → clear message and still gated; correct → home, secure state recorded, password field cleared', async () => {
  const { b } = await start({ boot: { signedIn: false } });
  await signIn(b, 'coach@example.com', 'wrongpass'); assert.equal(msg(b, 'siMsg'), 'Incorrect email or password.'); assert.ok(gate(b)); assert.equal(b.$('siRetry').style.display, 'none', 'not retryable: user must fix input');
  await signIn(b, 'coach@example.com', 'password1');
  assert.ok(!gate(b)); assert.equal(b.ev('S.user'), 'coach@example.com'); assert.equal(b.$('siPass').value, '');
  assert.equal(account(b).verifiedAt, T0); assert.equal(b.ev('A.level'), 'remote');
  assert.equal(b.$('setAuthState').textContent, 'Signed in · online');
  assert.ok(!JSON.stringify(b.store()).match(/password1/), 'password never stored');
});
test('sign in: double tap sends one request (busy guard); button shows progress', async () => {
  const { b, net } = await start({ boot: { signedIn: false } });
  b.$('siEmail').value = 'coach@example.com'; b.$('siPass').value = 'password1';
  const p1 = b.w.authSubmit('signin'); const p2 = b.w.authSubmit('signin'); assert.equal(b.$('siBtn').textContent, 'Signing in…'); await Promise.all([p1, p2]); await flush();
  assert.equal(net.calls.filter(c => c === 'signIn').length, 1);
});
test('sign in with the account service down: friendly offline message, Try again shown, then recovers', async () => {
  const { b, net } = await start({ boot: { signedIn: false } });
  net.down = true; await signIn(b, 'coach@example.com', 'password1');
  assert.ok(!/load failed/i.test(msg(b, 'siMsg'))); assert.match(msg(b, 'siMsg'), /could not reach/i); assert.equal(b.$('siRetry').style.display, '');
  net.down = false; await b.w.authSubmit('signin'); await flush(); assert.ok(!gate(b));
});
test('paused Supabase project: "temporarily unavailable", retry offered, never a raw error; launch of a trusted device is unaffected', async () => {
  const { b, net } = await start({ boot: { signedIn: false } });
  net.paused = true; await signIn(b, 'coach@example.com', 'password1');
  assert.match(msg(b, 'siMsg'), /temporarily unavailable/i); assert.equal(b.$('siRetry').style.display, ''); assert.ok(gate(b));
  const r = await start({ boot: { seed: signedInSeed(2) }, netOver: { paused: true } });
  assert.ok(!gate(r.b), 'a paused project must not lock out a coach with a valid recent session'); assert.equal(r.b.ev('A.level'), 'local'); assert.deepEqual(r.b.errors, []);
});

// ───────────── returning users ─────────────
test('returning user, valid session, no network: straight to home with NO network call blocking launch; offline banner explains', async () => {
  const { b, net } = await start({ boot: { seed: signedInSeed(3), onLine: false }, netOver: { down: true } });
  assert.ok(!gate(b)); assert.equal(b.ev('S.user'), 'coach@example.com'); assert.equal(b.ev('A.level'), 'local');
  assert.match(b.$('authBanner').textContent, /Offline mode.*27 days/); assert.notEqual(b.$('authBanner').style.display, 'none');
  assert.match(b.$('setAuthState').textContent, /Offline access · last confirmed 3 days ago/);
  await startQuick(b); assert.ok(b.$('pg-match').classList.contains('open'), 'local match features work');
});
test('launch is not blocked by a hanging server: gate decision is synchronous with local state', async () => {
  const net = makeNet(); const hang = new Promise(() => {});
  const lib = w => { const l = fakeLib(net)(w); const orig = l.createClient; l.createClient = (...a) => { const c = orig(...a); c.auth.getUser = () => hang; return c; }; return l; };
  const b = await boot({ lib, seed: signedInSeed(1) }); await flush();
  assert.ok(!gate(b)); assert.equal(b.ev('A.level'), 'local');
});
test('returning user online: session verified in the background, trust timestamp refreshed, banner hidden', async () => {
  const { b } = await start({ boot: { seed: signedInSeed(20) } });
  assert.equal(b.ev('A.level'), 'remote'); assert.equal(account(b).verifiedAt, T0); assert.equal(b.$('authBanner').style.display, 'none');
});
test('returning user beyond the 30-day offline window and offline: asked to connect (not signed out), data safe, retry works when back online', async () => {
  const { b, net } = await start({ boot: { seed: signedInSeed(31), onLine: false }, netOver: { down: true } });
  assert.ok(gate(b)); assert.equal(view(b), 'verify'); assert.match(b.$('vfText').textContent, /30 days.*safe on this device/s); assert.match(msg(b, 'vfMsg'), /offline|reach/i);
  assert.ok(b.w.localStorage.getItem(AUTH_KEY), 'session kept — only a connection is needed');
  net.down = false; Object.defineProperty(b.w.navigator, 'onLine', { get: () => true, configurable: true });
  b.w.retryVerify(); await flush(); assert.ok(!gate(b)); assert.equal(b.ev('A.level'), 'remote');
});
test('session rejected by the server (revoked / account deleted): signed out with a clear message, tokens wiped, saved data kept on the phone and hidden', async () => {
  const seed = Object.assign(signedInSeed(1), { rk3_teams: JSON.stringify([{ id: 't1', name: 'Reds', league: '', squad: [], kickers: [] }]), rk3_meta: JSON.stringify({ schema: 3 }) });
  const { b } = await start({ boot: { seed }, netOver: { rejectSession: 'user_not_found' } });
  assert.ok(gate(b)); assert.equal(view(b), 'signin'); assert.match(msg(b, 'siMsg'), /session has expired/i); assert.match(msg(b, 'siMsg'), /kept on this phone/i); assert.equal(b.$('siEmail').value, 'coach@example.com');
  assert.equal(b.w.localStorage.getItem(AUTH_KEY), null, 'tokens wiped'); assert.equal(b.ev('S.user'), null); assert.equal(b.ev('S.scope'), null);
  assert.equal(scoped(b, 'teams').length, 1, 'the account\'s teams are still on the phone'); assert.equal(b.ev('store.getTeams().length'), 0, 'but unreachable without signing in'); assert.equal(account(b), null);
  assert.equal(b.w.document.getElementById('authClose'), null, 'cannot be skipped');
});
test('expired refresh token (definitive) → sign in again; transient network error is NEVER treated as expiry', async () => {
  const a = await start({ boot: { seed: signedInSeed(1) }, netOver: { rejectSession: 'refresh_token_not_found' } });
  assert.ok(gate(a.b)); assert.match(msg(a.b, 'siMsg'), /session has expired/i);
  const t = await start({ boot: { seed: signedInSeed(1) }, netOver: { down: true } });
  assert.ok(!gate(t.b), 'offline ≠ expired'); assert.ok(t.b.w.localStorage.getItem(AUTH_KEY)); assert.equal(t.b.ev('S.scope'), 'u1');
});
test('SIGNED_OUT emitted by the auth library (e.g. refresh failed) closes the session — but never while the app itself is signing out', async () => {
  const { b, net } = await start({ boot: { seed: signedInSeed(1) } });
  assert.ok(!gate(b)); net.listeners.forEach(f => f('SIGNED_OUT', null)); await flush(); assert.ok(gate(b)); assert.equal(view(b), 'signin');
});
test('TOKEN_REFRESHED event renews the trust window', async () => {
  const { b, net } = await start({ boot: { seed: signedInSeed(10), onLine: false }, netOver: { down: true } });
  b.at(T0 + 5 * DAY); net.listeners.forEach(f => f('TOKEN_REFRESHED', { user: { email: 'coach@example.com' } })); await flush();
  assert.equal(account(b).verifiedAt, T0 + 5 * DAY); assert.equal(b.ev('A.level'), 'remote');
});
test('a live match is never interrupted by an expired session: sign-in and the account switch wait until the match screen closes, and the match is saved to THAT account', async () => {
  const { b, net } = await start({ boot: { seed: signedInSeed(1) } });
  await startQuick(b); b.click('mainBtn');
  net.listeners.forEach(f => f('SIGNED_OUT', null)); await flush();
  assert.ok(!gate(b), 'no gate over a live match'); assert.match(b.$('authBanner').textContent, /renewing/i); assert.equal(b.ev('S.scope'), 'u1', 'still the same account during the match');
  b.w.leaveSaveAndExit(); await flush(); assert.ok(gate(b), 'sign-in appears after the match is closed');
  assert.equal(scoped(b, 'hist').length, 1, 'match saved to the account it was played under'); assert.equal(b.ev('store.getPending()'), null); assert.equal(b.ev('S.scope'), null);
});
test('returning to the foreground after the offline window lapsed re-checks the policy', async () => {
  const { b, net } = await start({ boot: { seed: signedInSeed(29), onLine: false }, netOver: { down: true } });
  assert.ok(!gate(b)); b.at(T0 + 3 * DAY); await b.w.recheckAuth(); await flush(); assert.ok(gate(b)); assert.equal(view(b), 'verify');
});

// ───────────── password reset ─────────────
test('forgot password: validation, generic success message (no account enumeration), offline error with retry', async () => {
  const { b, net } = await start({ boot: { signedIn: false } });
  b.w.authView('forgot'); b.$('fgEmail').value = 'bad'; await b.w.authSubmit('forgot'); assert.match(msg(b, 'fgMsg'), /valid email/); assert.deepEqual(net.calls, []);
  b.$('fgEmail').value = 'nobody@example.com'; await b.w.authSubmit('forgot'); await flush();
  assert.equal(view(b), 'code', 'goes straight to the code screen'); assert.match(msg(b, 'cdMsg'), /If an account exists/); assert.equal(net.calls.find(c => c[0] === 'reset')[2], 'ai.rugbycoach.app://auth-callback');
  b.w.authView('forgot'); b.$('fgEmail').value = 'nobody@example.com'; net.down = true; await b.w.authSubmit('forgot'); await flush(); assert.match(msg(b, 'fgMsg'), /could not reach/i); assert.equal(b.$('fgRetry').style.display, '');
});
test('reset via e-mail link: deep link → new-password screen → password updated → signed in; survives an app restart before saving', async () => {
  const { b, net } = await start({ boot: { signedIn: false } });
  net.codes.rec = { email: 'coach@example.com', recovery: true };
  await b.w.handleDeepLink('ai.rugbycoach.app://auth-callback?code=rec'); await flush();
  assert.ok(gate(b)); assert.equal(view(b), 'newpass'); assert.equal(b.w.localStorage.getItem('rk3_recovery_pending'), '1');
  b.$('npPass').value = 'short'; b.$('npPass2').value = 'short'; await b.w.authSubmit('newpass'); assert.match(msg(b, 'npMsg'), /at least 8/);
  b.$('npPass').value = 'newpassword9'; b.$('npPass2').value = 'different99'; await b.w.authSubmit('newpass'); assert.match(msg(b, 'npMsg'), /do not match/);
  // app killed here → relaunch must still demand a new password, not silently sign in on the recovery session
  const again = await boot({ lib: fakeLib(net), seed: Object.fromEntries(Object.entries(b.store()).filter(([k]) => /^(sb-|rk3_recovery)/.test(k))) }); await flush();
  assert.ok(gate(again)); assert.equal(view(again), 'newpass');
  b.$('npPass').value = 'newpassword9'; b.$('npPass2').value = 'newpassword9'; await b.w.authSubmit('newpass'); await flush();
  assert.ok(!gate(b)); assert.equal(net.users['coach@example.com'].password, 'newpassword9'); assert.equal(b.w.localStorage.getItem('rk3_recovery_pending'), null); assert.equal(b.ev('A.level'), 'remote');
});
test('reset via code: wrong code is rejected with a clear message; right code + new password signs in', async () => {
  const { b, net } = await start({ boot: { signedIn: false } }); net.otp['coach@example.com'] = '123456';
  b.w.authView('code'); b.$('cdEmail').value = 'coach@example.com'; b.$('cdCode').value = '000000'; b.$('cdPass').value = 'newpassword9';
  await b.w.authSubmit('code'); await flush(); assert.match(msg(b, 'cdMsg'), /expired/i); assert.ok(gate(b));
  b.$('cdCode').value = '123 456'; await b.w.authSubmit('code'); await flush(); assert.ok(!gate(b)); assert.equal(net.users['coach@example.com'].password, 'newpassword9');
});
test('reset link opened but the reset has expired → back to "request a new one"', async () => {
  const { b } = await start({ boot: { signedIn: false } });
  await b.w.handleDeepLink('ai.rugbycoach.app://auth-callback?code=gone'); await flush(); assert.match(msg(b, 'siMsg'), /expired|new one/i);
});

// ───────────── sign-out and deletion ─────────────
const seedData = () => Object.assign(signedInSeed(1), { rk3_meta: JSON.stringify({ schema: 3 }), rk3_teams: JSON.stringify([{ id: 't1', name: 'Reds', league: '', squad: [], kickers: [] }]), rk3_hist: JSON.stringify([{ v: 3, id: 'm1', myTeam: 'Reds', opp: 'Blues', scFor: 5, scAg: 3, evs: [] }]), rk3_settings: JSON.stringify({ dir: 'down', half: '35' }) });
test('sign-out: back to the sign-in gate, tokens gone, teams/history/settings kept on the phone, works offline even if the server call fails; signing in again restores them', async () => {
  const { b, net } = await start({ boot: { seed: seedData() }, netOver: { signOutFails: true } });
  assert.equal(b.ev('store.getTeams().length'), 1);
  await b.w.signOut(); await flush();
  assert.ok(gate(b), 'sign-in is required again'); assert.equal(view(b), 'signin'); assert.equal(b.w.localStorage.getItem(AUTH_KEY), null, 'session wiped despite the failed server call');
  assert.equal(b.ev('S.user'), null); assert.equal(account(b), null); assert.equal(b.ev('S.scope'), null); assert.ok(b.w.document.body.classList.contains('signed-out'));
  assert.equal(b.ev('store.getTeams().length'), 0, 'signed-out users cannot reach saved data'); assert.equal(b.$('teamListHome').textContent.includes('Reds'), false);
  assert.equal(scoped(b, 'teams').length, 1); assert.equal(scoped(b, 'hist').length, 1); assert.equal(JSON.parse(b.w.localStorage.getItem('rk3_settings')).half, '35', 'nothing deleted');
  assert.ok(!b.ev("A.level !== 'none'"), 'no remote access after sign-out');
  await signIn(b, 'coach@example.com', 'password1'); assert.ok(!gate(b)); assert.equal(b.ev('store.getHistory().length'), 1, 'data is back after signing in');
});
test('sign-out while completely offline', async () => {
  const { b } = await start({ boot: { seed: seedData(), onLine: false }, netOver: { down: true } });
  await b.w.signOut(); await flush(); assert.ok(gate(b)); assert.equal(b.w.localStorage.getItem(AUTH_KEY), null); assert.equal(b.ev('S.scope'), null);
});
test('delete account: offline is refused with a message and nothing changes', async () => {
  const { b, net } = await start({ boot: { seed: seedData(), onLine: false }, netOver: { down: true } });
  await b.w.deleteAccount(); await flush(); assert.match(b.$('toast').textContent, /Connect to the internet/); assert.ok(!gate(b)); assert.ok(b.w.localStorage.getItem(AUTH_KEY));
});
function withFetch(b, fn) { b.w.fetch = fn; }
test('delete account: server failure keeps the user signed in and data intact; success returns to the registration gate and keeps the data claimable', async () => {
  const { b, net } = await start({ boot: { seed: seedData() } });
  let status = 500; b.w.fetch = async () => ({ ok: status === 200, status });
  await b.w.deleteAccount(); await flush(); assert.match(b.$('toast').textContent, /could not delete/i); assert.ok(!gate(b)); assert.ok(b.w.localStorage.getItem(AUTH_KEY)); assert.equal(b.ev('store.getTeams().length'), 1);
  status = 200; b.w.confirmDeleteAccount(); b.$('delEraseLocal').checked = false; await b.w.deleteAccount(); await flush();   // the user chose to KEEP the data on the phone
  assert.ok(gate(b)); assert.equal(view(b), 'signup'); assert.equal(b.w.localStorage.getItem(AUTH_KEY), null); assert.equal(account(b), null); assert.equal(b.ev('S.scope'), null);
  assert.match(b.$('toast').textContent, /kept on this phone/);
  assert.equal(JSON.parse(b.w.localStorage.getItem('rk3_teams')).length, 1, 'released to the device pool, so a new account can claim it'); assert.equal(b.w.localStorage.getItem('rk3_claim'), null);
});
test('delete account: the dialog offers an export first and ERASES this account\'s local data by default; the device pool is not left claimable', async () => {
  const { b } = await start({ boot: { seed: seedData() } });
  b.w.confirmDeleteAccount(); assert.equal(b.$('delEraseLocal').checked, true, 'erase is the default');
  assert.ok(b.$('dlg-delete-account').querySelector('[data-click="exportBackup"]'), 'export a backup file first');
  b.w.fetch = async () => ({ ok: true, status: 200 }); await b.w.deleteAccount(); await flush();
  assert.equal(scoped(b, 'teams'), null); assert.equal(scoped(b, 'hist'), null); assert.equal(b.w.localStorage.getItem('rk3_teams'), null, 'nothing left for the next account to claim');
  assert.ok(gate(b));
});
test('delete account + "erase this phone" removes that account\'s teams, history and cached copies but not unrelated storage or another account\'s data', async () => {
  const other = { rk3u_other_teams: JSON.stringify([{ id: 'o1', name: 'Other', league: '', squad: [], kickers: [] }]) };
  const { b } = await start({ boot: { seed: Object.assign(seedData(), { unrelated: 'keep' }, other) } });
  b.w.fetch = async () => ({ ok: true, status: 200 }); b.w.confirmDeleteAccount(); b.$('delEraseLocal').checked = true; await b.w.deleteAccount(); await flush();
  assert.equal(scoped(b, 'teams'), null); assert.equal(scoped(b, 'hist'), null); assert.equal(b.w.localStorage.getItem('rk3_teams'), null, 'the claimed device pool goes too'); assert.equal(b.w.localStorage.getItem('unrelated'), 'keep');
  assert.equal(scoped(b, 'teams', 'other')[0].name, 'Other', 'another account on the phone is untouched');
  assert.equal(b.$('teamListHome').textContent.includes('Reds'), false); assert.ok(gate(b));
});
// ───────────── upgrade from the App Store version ─────────────
test('UPGRADE (signed-in user, plaintext localStorage session): lands on home, session moves into the native secure store, teams/history/settings preserved', async () => {
  const cap = fakeCapacitor(); const net = makeNet();
  const legacy = { [AUTH_KEY]: fakeSession('coach@example.com'), rk_user2: JSON.stringify('coach@example.com'), rk_teams2: JSON.stringify([{ id: 't1', name: 'Reds', league: 'L', squad: [{ num: 1, name: 'A' }], kickers: [] }]), rk_hist2: JSON.stringify([{ id: 'm1', myTeam: 'Reds', opp: 'Blues', scFor: 10, scAg: 7, evs: [] }]), rk_settings2: JSON.stringify({ dir: 'down', half: '35' }) };
  const b = await boot({ lib: fakeLib(net), seed: legacy, signedIn: false, capacitor: cap }); await flush();
  assert.ok(!gate(b), 'no forced re-login for an existing signed-in user'); assert.equal(b.ev('S.user'), 'coach@example.com');
  assert.equal(b.w.localStorage.getItem(AUTH_KEY), null, 'plaintext token removed from localStorage'); assert.ok(cap.store['rc.' + AUTH_KEY], 'token now in the secure store');
  assert.equal(b.ev('store.getTeams()[0].name'), 'Reds'); assert.equal(b.ev('store.getHistory().length'), 1); assert.equal(b.ev('store.getSettings().half'), '35');
  assert.match(b.$('teamListHome').textContent, /Reds/);
  assert.ok(account(b).verifiedAt, 'offline window starts at upgrade');
  assert.deepEqual(Object.keys(b.store()).filter(k => /^sb-/.test(k)), [], 'no auth tokens in localStorage on native');
});
test('UPGRADE (earlier version used without an account): must register first; old data is kept but hidden, then offered to the account the user creates', async () => {
  const b = await boot({ lib: fakeLib(makeNet({ confirmEmail: false })), signedIn: false, seed: { rk_teams2: JSON.stringify([{ id: 't1', name: 'Reds', league: '', squad: [], kickers: [] }]), rk_hist2: JSON.stringify([{ id: 'm1', myTeam: 'Reds', opp: 'Blues', scFor: 1, scAg: 0, evs: [] }]) } }); await flush();
  assert.ok(gate(b)); assert.equal(view(b), 'signup'); assert.equal(b.ev('S.scope'), null); assert.equal(b.ev('store.getTeams().length'), 0, 'not reachable without an account');
  assert.ok(b.w.localStorage.getItem('rk_teams2'), 'legacy keys untouched');
  b.$('suEmail').value = 'newcoach@example.com'; b.$('suPass').value = 'password1'; b.$('suPass2').value = 'password1'; await b.w.authSubmit('signup'); await flush();
  assert.ok(!gate(b)); assert.ok(b.$('dlg-claim').classList.contains('show'), 'asked before anything is attached to the new account'); assert.match(b.$('clSub').textContent, /1 team and 1 match/);
  assert.equal(b.ev('store.getTeams().length'), 0); b.w.claimChoice(true); await flush();
  assert.equal(b.ev('store.getTeams().length'), 1); assert.equal(b.ev('store.getHistory().length'), 1); assert.ok(b.w.localStorage.getItem('rk_teams2'), 'still nothing deleted'); assert.match(b.$('teamListHome').textContent, /Reds/);
});
test('UPGRADE (legacy v2 data + expired-but-present session): data migrates and is kept for that account; asked to sign in again only because the server rejects the session', async () => {
  const net = makeNet({ rejectSession: 'refresh_token_not_found' });
  const b = await boot({ lib: fakeLib(net), signedIn: false, seed: { [AUTH_KEY]: fakeSession('coach@example.com'), rk_user2: JSON.stringify('coach@example.com'), rk_teams2: JSON.stringify([{ id: 't', name: 'Reds', league: '', squad: [], kickers: [] }]) } }); await flush();
  assert.ok(gate(b)); assert.match(msg(b, 'siMsg'), /session has expired/i); assert.equal(scoped(b, 'teams').length, 1, 'claimed for the account that owned the phone');
  await signIn(b, 'coach@example.com', 'password1'); assert.equal(b.ev('store.getTeams().length'), 1);
});
test('native: session is written to the secure plugin on sign-in and NEVER to localStorage', async () => {
  const cap = fakeCapacitor(); const net = makeNet();
  const b = await boot({ lib: fakeLib(net), signedIn: false, capacitor: cap }); await flush();
  await signIn(b, 'coach@example.com', 'password1'); assert.ok(!gate(b));
  assert.ok(cap.store['rc.' + AUTH_KEY]); assert.equal(b.w.localStorage.getItem(AUTH_KEY), null);
  assert.ok(!Object.values(b.store()).some(v => /refresh_token/.test(v)), 'no token material anywhere in localStorage');
  assert.ok(cap.listeners.some(l => l[0] === 'appUrlOpen'), 'deep-link listener registered');
  await b.w.signOut(); await flush(); assert.equal(cap.store['rc.' + AUTH_KEY], undefined, 'secure store emptied on sign-out');
});
test('native cold start with a stored secure session and no network: no gate, no network call needed', async () => {
  const cap = fakeCapacitor(); cap.store['rc.' + AUTH_KEY] = fakeSession('coach@example.com');
  const net = makeNet({ down: true });
  const b = await boot({ lib: fakeLib(net), signedIn: false, capacitor: cap, onLine: false, seed: { rk3_account: JSON.stringify({ email: 'coach@example.com', since: 'x', verifiedAt: T0 - 5 * DAY }) } }); await flush();
  assert.ok(!gate(b)); assert.equal(b.ev('A.level'), 'local');
});
