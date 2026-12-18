// Six-digit e-mail verification (registration) and the matching password-reset code flow, in the REAL app (jsdom) with a fake auth client
// that behaves like Supabase: a new code replaces the old one, a code works once, wrong/expired/used codes are the same error.
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot, makeNet, fakeLib, flush, AUTH_KEY } = require('./helpers.js');

const gate = b => b.$('pg-auth').classList.contains('open');
const view = b => b.ev('A.view');
const msg = (b, id) => b.$(id).textContent;
const open = async (o = {}) => { const net = o.net || makeNet(o.netOver); const b = await boot(Object.assign({ lib: fakeLib(net), signedIn: false }, o.boot || {})); await flush(); return { b, net }; };
const register = async (b, email = 'new@example.com') => { b.$('suEmail').value = email; b.$('suPass').value = 'password1'; b.$('suPass2').value = 'password1'; await b.w.authSubmit('signup'); await flush(); };
const typeCode = async (b, id, text) => { const el = b.$(id); el.value = text; el.dispatchEvent(new b.w.Event('input', { bubbles: true })); await new Promise(r => setTimeout(r, 120)); await flush(); };
const lastCode = (net, to, kind) => net.inbox.filter(m => m.to === to && (!kind || m.kind === kind)).pop().code;
const nextTick = b => { b.ev('clearInterval(A.resendTimer)'); b.$('cfResend').disabled = false; };

test('REGISTRATION shows a dedicated code screen: one-time-code autofill, numeric keypad, focus in the code field, link still mentioned', async () => {
  const { b, net } = await open(); await register(b);
  assert.equal(view(b), 'confirm'); assert.ok(gate(b), 'not signed in yet'); assert.equal(b.$('cfEmail').textContent, 'new@example.com');
  const el = b.$('cfCode'); assert.equal(el.getAttribute('autocomplete'), 'one-time-code'); assert.equal(el.getAttribute('inputmode'), 'numeric'); assert.equal(el.getAttribute('pattern'), '[0-9]*'); assert.equal(el.getAttribute('enterkeyhint'), 'go');
  await new Promise(r => setTimeout(r, 150)); assert.equal(b.w.document.activeElement, el, 'cursor is already in the code field');
  assert.match(b.$('cfLinkNote').textContent, /link/i); assert.equal(net.inbox.length, 1); assert.equal(net.inbox[0].code.length, 6);
  assert.equal(b.$('cfResend').disabled, true, 'resend is on a cooldown'); assert.match(b.$('cfResend').textContent, /\(\d+s\)/);
});

test('typing the sixth digit verifies automatically, establishes the session (verifyOtp type "signup") and continues to the home screen', async () => {
  const { b, net } = await open(); await register(b); const code = lastCode(net, 'new@example.com');
  await typeCode(b, 'cfCode', code.slice(0, 5)); assert.equal(net.calls.filter(c => c[0] === 'otp').length, 0, 'five digits: nothing is sent');
  await typeCode(b, 'cfCode', code);
  const otp = net.calls.filter(c => c[0] === 'otp'); assert.equal(otp.length, 1, 'exactly one verification'); assert.deepEqual(otp[0].slice(1), ['new@example.com', code, 'signup']);
  assert.ok(!gate(b), 'on the home screen'); assert.equal(b.ev('S.user'), 'new@example.com'); assert.equal(b.ev('A.level'), 'remote'); assert.ok(b.w.localStorage.getItem(AUTH_KEY), 'session stored');
  assert.ok(JSON.parse(b.w.localStorage.getItem('rk3_account')).verifiedAt); assert.equal(net.users['new@example.com'].confirmed, true); assert.match(b.$('toast').textContent, /confirmed/i);
  assert.equal(b.$('cfCode').value, '', 'code cleared'); assert.deepEqual(b.errors, []);
});

test('pasted or auto-filled codes with spaces, dashes or letters around them work; non-digits are dropped; the button also works', async () => {
  for (const decorate of [c => c.slice(0, 3) + ' ' + c.slice(3), c => c.slice(0, 3) + '-' + c.slice(3), c => ' ' + c + ' ', c => 'Code: ' + c]) {
    const { b, net } = await open(); await register(b); const code = lastCode(net, 'new@example.com');
    await typeCode(b, 'cfCode', decorate(code)); assert.ok(!gate(b), 'signed in with ' + JSON.stringify(decorate(code)));
  }
  const { b, net } = await open(); await register(b); await typeCode(b, 'cfCode', 'abc12'); assert.equal(b.$('cfCode').value, '12', 'letters are removed as you type');
  b.$('cfCode').value = lastCode(net, 'new@example.com'); b.$('cfCode').dispatchEvent(new b.w.Event('change')); b.$('cfCode').value = lastCode(net, 'new@example.com');
  await b.w.authSubmit('verify'); await flush(); assert.ok(!gate(b), 'the Verify button path works too');
});

test('WRONG code: clear message, stays on the screen, field selected for retyping, no sign-in; the right code then works', async () => {
  const { b, net } = await open(); await register(b); const code = lastCode(net, 'new@example.com'), wrong = code === '111111' ? '222222' : '111111';
  await typeCode(b, 'cfCode', wrong);
  assert.ok(gate(b)); assert.equal(view(b), 'confirm'); assert.match(msg(b, 'cfMsg'), /not right, has expired, or was already used/); assert.match(msg(b, 'cfMsg'), /Send a new code/); assert.match(msg(b, 'cfMsg'), /already confirmed, sign in/);
  assert.equal(b.$('cfVerify').disabled, false, 'button usable again'); assert.equal(b.ev('S.user'), null); assert.equal(b.w.localStorage.getItem(AUTH_KEY), null);
  await typeCode(b, 'cfCode', ''); await typeCode(b, 'cfCode', code); assert.ok(!gate(b));
});

test('fewer than six digits submitted by hand gets a plain instruction and sends nothing; bad / missing email is explained', async () => {
  const { b, net } = await open(); await register(b); b.$('cfCode').value = '12'; await b.w.authSubmit('verify');
  assert.match(msg(b, 'cfMsg'), /6-digit code/); assert.equal(net.calls.filter(c => c[0] === 'otp').length, 0);
  b.w.enterCodeFromSignin(); b.$('cfCode').value = '123456'; b.$('cfEmailIn').value = 'nope'; await b.w.authSubmit('verify'); assert.match(msg(b, 'cfMsg'), /email address you registered with/); assert.equal(net.calls.filter(c => c[0] === 'otp').length, 0);
});

test('PREVIOUSLY USED and EXPIRED codes get the same helpful message (the server does not distinguish them) and offer a fresh code', async () => {
  const { b, net } = await open(); await register(b); const code = lastCode(net, 'new@example.com');
  await typeCode(b, 'cfCode', code); assert.ok(!gate(b));
  await b.w.signOut(); await flush(); b.w.enterCodeFromSignin(); b.$('cfEmailIn').value = 'new@example.com'; await typeCode(b, 'cfCode', code);   // the same code again
  assert.ok(gate(b)); assert.match(msg(b, 'cfMsg'), /expired, or was already used/);
  const { b: c, net: n2 } = await open(); await register(c); const old = lastCode(n2, 'new@example.com'); n2.otp['new@example.com'] = '999999';   // expired / replaced on the server
  await typeCode(c, 'cfCode', old === '999999' ? '123123' : old); assert.match(msg(c, 'cfMsg'), /expired, or was already used/); assert.ok(gate(c));
});

test('RESEND: cooldown shows a countdown; a new code is sent and the old one STOPS working; rate limit and offline are explained', async () => {
  const { b, net } = await open(); await register(b); const first = lastCode(net, 'new@example.com');
  await b.w.resendConfirm(); assert.equal(net.calls.filter(c => c[0] === 'resend').length, 1); b.w.resendConfirm; 
  nextTick(b); await b.w.resendConfirm(); await flush(); const second = lastCode(net, 'new@example.com');
  assert.notEqual(first, second); assert.match(msg(b, 'cfMsg'), /new code is on its way.*no longer works/); assert.equal(b.$('cfResend').disabled, true, 'cooldown restarts');
  await typeCode(b, 'cfCode', first); assert.ok(gate(b), 'the old code is rejected'); assert.match(msg(b, 'cfMsg'), /not right, has expired, or was already used/);
  await typeCode(b, 'cfCode', ''); await typeCode(b, 'cfCode', second); assert.ok(!gate(b), 'the new code works');
  const r = await open(); await register(r.b); nextTick(r.b); r.net.rateLimited = true; await r.b.w.resendConfirm(); await flush(); assert.match(msg(r.b, 'cfMsg'), /Too many attempts/);
  const o = await open(); await register(o.b); nextTick(o.b); o.net.down = true; await o.b.w.resendConfirm(); await flush(); assert.match(msg(o.b, 'cfMsg'), /could not reach|offline|internet/i); o.net.down = false;
  o.net.down = true; await typeCode(o.b, 'cfCode', '123456'); assert.match(msg(o.b, 'cfMsg'), /could not reach|offline|internet/i); assert.ok(gate(o.b), 'nothing lost, can retry');
});

test('E-MAIL READ ON ANOTHER DEVICE: the code is typed on a different phone that never registered — it signs in there; the link would not (PKCE), the code does', async () => {
  const net = makeNet();
  const a = await open({ net }); await register(a.b, 'multi@example.com');                       // phone A registers
  const code = lastCode(net, 'multi@example.com', 'signup');                                     // read on a laptop / other phone
  const bb = await open({ net });                                                                // phone B: fresh install, no registration state at all
  assert.equal(view(bb.b), 'signup'); bb.b.w.authView('signin'); assert.match(bb.b.$('av-signin').textContent, /I have a verification code/);
  bb.b.w.enterCodeFromSignin(); assert.equal(view(bb.b), 'confirm'); assert.notEqual(bb.b.$('cfEmailRow').style.display, 'none', 'asks for the email on this device');
  bb.b.$('cfEmailIn').value = 'multi@example.com'; await typeCode(bb.b, 'cfCode', code);
  assert.ok(!gate(bb.b), 'phone B is signed in'); assert.equal(bb.b.ev('S.user'), 'multi@example.com'); assert.ok(bb.b.w.localStorage.getItem(AUTH_KEY));
  assert.ok(gate(a.b), 'phone A is untouched and still on its screen (its link/code can still be used there)'); assert.equal(net.users['multi@example.com'].confirmed, true);
});

test('APP CLOSED after registering: relaunch, "I have a verification code", enter the e-mail and code', async () => {
  const net = makeNet(); const a = await open({ net }); await register(a.b, 'killed@example.com'); const code = lastCode(net, 'killed@example.com');
  const b = await open({ net, boot: { seed: a.b.store() } }); assert.ok(gate(b.b)); b.b.w.authView('signin'); b.b.w.enterCodeFromSignin();
  b.b.$('cfEmailIn').value = 'killed@example.com'; await typeCode(b.b, 'cfCode', code); assert.ok(!gate(b.b)); assert.equal(b.b.ev('S.user'), 'killed@example.com');
});

test('the e-mail LINK (deep link) still works as the alternative and closes the code screen', async () => {
  const { b, net } = await open(); await register(b, 'link@example.com'); net.codes.L1 = { email: 'link@example.com' };
  assert.equal(view(b), 'confirm'); await b.w.handleDeepLink('ai.rugbycoach.app://auth-callback?code=L1'); await flush();
  assert.ok(!gate(b)); assert.equal(b.ev('S.user'), 'link@example.com'); assert.match(b.$('toast').textContent, /confirmed/i);
});

test('an unconfirmed account that tries to sign in is taken to the code screen with its e-mail known', async () => {
  const { b, net } = await open(); await register(b, 'late@example.com'); b.w.authView('signin'); b.$('siEmail').value = 'late@example.com'; b.$('siPass').value = 'password1'; await b.w.authSubmit('signin'); await flush();
  assert.equal(view(b), 'confirm'); assert.equal(b.$('cfEmail').textContent, 'late@example.com'); nextTick(b); await b.w.resendConfirm(); await flush(); await typeCode(b, 'cfCode', lastCode(net, 'late@example.com')); assert.ok(!gate(b));
});

test('local data and held matches are unaffected: a code sign-in offers legacy data / unsaved match exactly like a password sign-in', async () => {
  const net = makeNet({ confirmEmail: true }); const seeded = await open({ net }); seeded.b.ev('store.setPending({id:"p1",myTeam:"Reds",opp:"Blues",scFor:7,scAg:3,evs:[]})');
  const b = await open({ net, boot: { seed: Object.assign((st => { delete st.rk3_meta; return st; })(seeded.b.store()), { rk_teams2: JSON.stringify([{ id: 't1', name: 'Old Reds', league: '', squad: [], kickers: [] }]) }) } });
  assert.match(b.b.$('authSaveNote').textContent, /safe on this phone/); await register(b.b, 'keep@example.com'); await typeCode(b.b, 'cfCode', lastCode(net, 'keep@example.com'));
  assert.ok(!gate(b.b)); assert.ok(b.b.$('dlg-claim').classList.contains('show'), 'asked about the old teams'); assert.ok(b.b.ev('store.getPending()'), 'held match still safe'); assert.ok(b.b.w.localStorage.getItem('rk_teams2'), 'legacy key untouched');
});

// ───────────── password reset ─────────────
test('PASSWORD RESET: requesting a code goes straight to the code screen (neutral wording), digits-only input, new password, signed in', async () => {
  const net = makeNet(); const { b } = await open({ net }); b.w.authView('forgot'); b.$('fgEmail').value = 'coach@example.com'; await b.w.authSubmit('forgot'); await flush();
  assert.equal(view(b), 'code'); assert.equal(b.$('cdEmail').value, 'coach@example.com'); assert.match(msg(b, 'cdMsg'), /6-digit code is on its way/); assert.equal(b.$('cdCode').getAttribute('autocomplete'), 'one-time-code');
  const code = lastCode(net, 'coach@example.com', 'recovery'); b.$('cdPass').value = 'newpassword9'; await typeCode(b, 'cdCode', code.slice(0, 3) + ' ' + code.slice(3)); assert.equal(b.$('cdCode').value, code, 'spaces removed');
  assert.ok(gate(b), 'no auto-submit here: a new password is needed too'); await b.w.authSubmit('code'); await flush();
  assert.ok(!gate(b)); assert.equal(net.users['coach@example.com'].password, 'newpassword9'); assert.equal(b.ev('S.user'), 'coach@example.com'); assert.equal(b.w.localStorage.getItem('rk3_recovery_pending'), null);
});
test('reset for an UNKNOWN address looks identical (no account enumeration) and the code screen explains what to do if nothing arrives', async () => {
  const { b } = await open(); b.w.authView('forgot'); b.$('fgEmail').value = 'nobody@example.com'; await b.w.authSubmit('forgot'); await flush();
  assert.equal(view(b), 'code'); assert.match(msg(b, 'cdMsg'), /If an account exists for nobody@example.com/); assert.match(b.$('av-code').textContent, /Send a new code/);
});
test('reset code: wrong / used / replaced codes are explained; resend invalidates the old code and has a cooldown', async () => {
  const net = makeNet(); const { b } = await open({ net }); b.w.authView('forgot'); b.$('fgEmail').value = 'coach@example.com'; await b.w.authSubmit('forgot'); await flush();
  const first = lastCode(net, 'coach@example.com', 'recovery'); b.$('cdPass').value = 'newpassword9';
  await b.w.resendResetCode(); await flush(); const second = lastCode(net, 'coach@example.com', 'recovery'); assert.notEqual(first, second); assert.equal(b.$('cdResend').disabled, true); assert.match(b.$('cdResend').textContent, /\(\d+s\)/);
  b.$('cdCode').value = first; await b.w.authSubmit('code'); await flush(); assert.ok(gate(b)); assert.match(msg(b, 'cdMsg'), /expired|already used/i);
  b.$('cdCode').value = second; await b.w.authSubmit('code'); await flush(); assert.ok(!gate(b));
  b.ev('clearInterval(A.cdTimer)');
});
test('reset link (deep link) remains the alternative', async () => {
  const net = makeNet(); const { b } = await open({ net }); net.codes.rec = { email: 'coach@example.com', recovery: true };
  b.w.authView('forgot'); b.$('fgEmail').value = 'coach@example.com'; await b.w.authSubmit('forgot'); await flush(); await b.w.handleDeepLink('ai.rugbycoach.app://auth-callback?code=rec'); await flush();
  assert.equal(view(b), 'newpass');
});
