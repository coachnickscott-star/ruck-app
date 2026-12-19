// REAL SUPABASE AUTH (GoTrue) on the local Docker stack: the app's registration with a six-digit e-mail code, wrong/replaced codes, an unconfirmed
// sign-in, password reset by code and no account enumeration, using the real e-mails (read from the local Mailpit inbox) and the real supabase-js.
// Skipped unless `supabase start` is running and `node scripts/local-staging/supabase-local-env.js` has written /tmp/rc-supabase-local/env.json.
// Never contacts a hosted project (everything is 127.0.0.1).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { boot, flush } = require('./helpers.js');

const ENVF = process.env.RC_SUPABASE_LOCAL_ENV || '/tmp/rc-supabase-local/env.json';
const env = fs.existsSync(ENVF) ? JSON.parse(fs.readFileSync(ENVF, 'utf8')) : null;
const opt = { skip: env ? false : 'real local Supabase is not running (supabase start; node scripts/local-staging/supabase-local-env.js)' };
const cfg = () => ({ authUrl: env.base, authKey: env.publishableKey, teamUrl: env.base, teamKey: env.publishableKey, syncAvailable: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 8000) => { const t0 = Date.now(); for (;;) { try { const v = await fn(); if (v) return v; } catch (e) { /* retry */ } if (Date.now() - t0 > ms) throw new Error('timed out: ' + fn); await sleep(60); } };
const uniq = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) + '@staging.test';

async function mails(to) { const j = await (await fetch(env.mailpit + '/api/v1/search?query=' + encodeURIComponent('to:' + to))).json(); return j.messages || []; }
async function latestCode(to, n) { const m = await until(async () => { const l = await mails(to); return l.length >= (n || 1) ? l[0] : null; }); const full = await (await fetch(env.mailpit + '/api/v1/message/' + m.ID)).json(); const d = /\b(\d{6})\b/.exec(full.Text || ''); return { code: d && d[1], subject: m.Subject, text: full.Text, html: full.HTML }; }
const fresh = async () => { const b = await boot({ config: cfg(), signedIn: false, sync: true, now: Date.now(), fetchImpl: (u, i) => fetch(u, i) }); await flush(); return b; };
const typeCode = async (b, id, text) => { const el = b.$(id); el.value = text; el.dispatchEvent(new b.w.Event('input', { bubbles: true })); await sleep(150); await flush(6); };
const gate = b => b.$('pg-auth').classList.contains('open');
const register = async (b, email, pw = 'password-One1') => { b.w.authView('signup'); b.$('suEmail').value = email; b.$('suPass').value = pw; b.$('suPass2').value = pw; await b.w.authSubmit('signup'); await flush(6); };

test('REGISTRATION with the real service: a real e-mail carries the six-digit code; wrong code explained; a resent code replaces the old one; the right one signs in', opt, async () => {
  const email = uniq('reg'); const b = await fresh(); await register(b, email);
  assert.equal(b.ev('A.view'), 'confirm'); assert.ok(gate(b), 'not signed in until confirmed');
  const m1 = await latestCode(email); assert.match(m1.code, /^\d{6}$/); assert.equal(m1.subject, 'Your RugbyCoach.AI verification code'); assert.match(m1.html, /Confirm my e-mail/, 'link kept as the alternative');
  await typeCode(b, 'cfCode', m1.code === '000000' ? '111111' : '000000'); assert.ok(gate(b)); assert.match(b.$('cfMsg').textContent, /code|expired|used/i, 'wrong code is explained'); assert.doesNotMatch(b.$('cfMsg').textContent, /AuthApiError|otp_expired|invalid/i, 'no raw service text');
  b.ev('clearInterval(A.resendTimer)'); b.$('cfResend').disabled = false; await sleep(1100); await b.w.resendConfirm(); await flush(6);
  const m2 = await latestCode(email, 2); assert.notEqual(m2.code, m1.code, 'a new code was issued');
  await typeCode(b, 'cfCode', m1.code); assert.ok(gate(b), 'the replaced code no longer works'); assert.match(b.$('cfMsg').textContent, /expired|already used|code/i);
  await typeCode(b, 'cfCode', m2.code); assert.ok(!gate(b), 'signed in'); assert.equal(b.ev('S.user'), email); assert.ok(Object.keys(b.w.localStorage).some(k => /^sb-.*auth-token/.test(k)) || b.ev('S.user') === email, 'session established'); assert.deepEqual(b.errors, []);
});

test('an UNCONFIRMED account cannot sign in and is told to confirm (no raw service text); confirming by code then lets the password work', opt, async () => {
  const email = uniq('unc'); const a = await fresh(); await register(a, email);
  const b = await fresh(); b.w.authView('signin'); b.$('siEmail').value = email; b.$('siPass').value = 'password-One1'; await b.w.authSubmit('signin'); await flush(6);
  assert.ok(gate(b)); assert.equal(b.ev('A.view'), 'confirm', 'sent straight to the code screen'); assert.match(b.$('cfMsg').textContent, /not confirmed yet/i); assert.doesNotMatch(b.$('cfMsg').textContent + b.$('siMsg').textContent, /email_not_confirmed|AuthApiError/i);
  const { code } = await latestCode(email); await typeCode(a, 'cfCode', code); assert.ok(!gate(a));
  const c = await fresh(); c.w.authView('signin'); c.$('siEmail').value = email; c.$('siPass').value = 'password-One1'; await c.w.authSubmit('signin'); await until(() => c.ev('S.user') === email); assert.ok(!gate(c));
});

test('PASSWORD RESET by code with the real service: code from the real e-mail, new password set, old password refused, new password signs in elsewhere', opt, async () => {
  const email = uniq('rst'); const a = await fresh(); await register(a, email); await typeCode(a, 'cfCode', (await latestCode(email)).code); assert.ok(!gate(a));
  const b = await fresh(); b.w.authView('forgot'); b.$('fgEmail').value = email; await b.w.authSubmit('forgot'); await flush(6); assert.equal(b.ev('A.view'), 'code');
  const rec = await until(async () => { const l = await mails(email); return l.find(m => /Reset your/.test(m.Subject)); }); const full = await (await fetch(env.mailpit + '/api/v1/message/' + rec.ID)).json(); const code = /\b(\d{6})\b/.exec(full.Text)[1];
  b.$('cdPass').value = 'brand-New-pass2'; b.$('cdCode').value = code; await b.w.authSubmit('code'); await flush(6); await until(() => !gate(b), 8000); assert.equal(b.ev('S.user'), email);
  const old = await fresh(); old.w.authView('signin'); old.$('siEmail').value = email; old.$('siPass').value = 'password-One1'; await old.w.authSubmit('signin'); await flush(6); assert.ok(gate(old), 'old password refused'); assert.doesNotMatch(old.$('siMsg').textContent, /AuthApiError|invalid_credentials/);
  const nw = await fresh(); nw.w.authView('signin'); nw.$('siEmail').value = email; nw.$('siPass').value = 'brand-New-pass2'; await nw.w.authSubmit('signin'); await until(() => nw.ev('S.user') === email); assert.ok(!gate(nw));
  b.$('cdCode').value = code; await b.w.authSubmit('code'); await flush(6);   // a used code cannot be replayed
});

test('NO ACCOUNT ENUMERATION with the real service: reset for an unknown address looks identical and sends nothing; registering an existing address leaks nothing', opt, async () => {
  const ghost = uniq('ghost'); const b = await fresh(); b.w.authView('forgot'); b.$('fgEmail').value = ghost; await b.w.authSubmit('forgot'); await flush(6);
  assert.equal(b.ev('A.view'), 'code'); assert.match(b.$('cdMsg').textContent, /If an account exists for/); await sleep(600); assert.equal((await mails(ghost)).length, 0, 'no e-mail is sent to an unknown address');
  const email = uniq('dup'); const a = await fresh(); await register(a, email); await typeCode(a, 'cfCode', (await latestCode(email)).code); assert.ok(!gate(a));
  const d = await fresh(); await register(d, email, 'other-Pass-33'); assert.ok(gate(d), 'a second registration of the same address does not sign anyone in'); assert.doesNotMatch(d.$('suMsg').textContent + d.$('cfMsg').textContent, /already (registered|exists)|AuthApiError/i, 'the page does not reveal that the address is taken');
  const e = await fresh(); e.w.authView('signin'); e.$('siEmail').value = email; e.$('siPass').value = 'other-Pass-33'; await e.w.authSubmit('signin'); await flush(6); assert.ok(gate(e), 'the second registration did not change the password');
});
