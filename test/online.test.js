const test = require('node:test');
const assert = require('node:assert/strict');
const O = require('../www/js/online.js');

const fakeLib = (impl = {}) => ({
  createClient: () => ({
    auth: Object.assign({
      getSession: async () => ({ data: { session: null }, error: null }),
      signInWithPassword: async () => ({ data: { user: { email: 'a@b.co' }, session: {} }, error: null }),
      signUp: async () => ({ data: { user: { email: 'a@b.co', identities: [{}] }, session: null }, error: null }),
      signOut: async () => ({ error: null })
    }, impl.auth),
    from: () => ({ select: () => ({ or: () => ({ limit: async () => impl.clubs || { data: [{ display_name: 'Reading RFC' }], error: null } }) }) })
  })
});

test('library missing → calls return a clear "unavailable" result, never throw, never mention guest use', async () => {
  const o = O.create(undefined);
  assert.equal(o.available(), false);
  const r = await o.signIn('a@b.co', 'secret1'); assert.equal(r.ok, false); assert.equal(r.unavailable, true); assert.ok(!/guest|without an account/i.test(r.error));
  assert.deepEqual(await o.searchClubs('read'), []);
  assert.equal((await o.signOut()).ok, true);
  assert.equal((await o.getSession()).ok, false);
});
test('createClient throwing (e.g. bad build) does not break startup', () => {
  const o = O.create({ createClient() { throw new Error('boom'); } });
  assert.equal(o.available(), false); assert.match(o.initError(), /boom/);
});
test('"Load failed" / Failed to fetch become friendly messages', async () => {
  for (const msg of ['Load failed', 'Failed to fetch']) {
    const o = O.create(fakeLib({ auth: { signInWithPassword: async () => { throw new TypeError(msg); } } }));
    const r = await o.signIn('a@b.co', 'secret1'); assert.equal(r.ok, false); assert.ok(!/load failed|failed to fetch/i.test(r.error)); assert.equal(r.kind, 'unreachable'); assert.equal(r.retryable, true); assert.match(r.error, /could not reach/i);
  }
});
test('paused Supabase project (5xx style errors) → friendly message', async () => {
  const o = O.create(fakeLib({ auth: { signInWithPassword: async () => ({ data: {}, error: { message: 'upstream connect error 503 project paused' } }) } }));
  const r = await o.signIn('a@b.co', 'secret1'); assert.match(r.error, /temporarily unavailable/); assert.equal(r.kind, 'unavailable'); assert.equal(r.retryable, true);
});
test('hung request is cut off by the timeout', async () => {
  const o = O.create(fakeLib({ auth: { signInWithPassword: () => new Promise(() => {}) } }), { timeoutMs: 30 });
  const t0 = Date.now(); const r = await o.signIn('a@b.co', 'secret1'); assert.equal(r.ok, false); assert.ok(Date.now() - t0 < 1000);
});
test('invalid credentials message', async () => {
  const o = O.create(fakeLib({ auth: { signInWithPassword: async () => ({ data: {}, error: { message: 'Invalid login credentials' } }) } }));
  assert.equal((await o.signIn('a@b.co', 'x')).error, 'Incorrect email or password.');
});
test('sign-up with email confirmation reports needsConfirmation and is NOT signed in', async () => {
  const o = O.create(fakeLib()); const r = await o.signUp('a@b.co', 'secret1');
  assert.equal(r.ok, true); assert.equal(r.needsConfirmation, true); assert.equal(r.session, undefined);
});
test('sign-up for an existing email (no identities) is reported, not treated as success', async () => {
  const o = O.create(fakeLib({ auth: { signUp: async () => ({ data: { user: { email: 'a@b.co', identities: [] }, session: null }, error: null }) } }));
  assert.equal((await o.signUp('a@b.co', 'secret1')).ok, false);
});
test('signOut works offline (local scope) even if the server call throws', async () => {
  const o = O.create(fakeLib({ auth: { signOut: async () => { throw new TypeError('Load failed'); } } }));
  assert.equal((await o.signOut()).ok, true);
});
test('deleteAccount: requires a session, surfaces server failure, signs out locally on success', async () => {
  let o = O.create(fakeLib());
  assert.match((await o.deleteAccount()).error, /sign in again/);
  const sess = { data: { session: { access_token: 'tok' } } };
  let called; o = O.create(fakeLib({ auth: { getSession: async () => sess } }), { fetchImpl: async (u, i) => { called = { u, i }; return { ok: false, status: 500 }; } });
  const r = await o.deleteAccount(); assert.equal(r.ok, false); assert.match(r.error, /500/); assert.equal(called.i.headers.Authorization, 'Bearer tok');
  o = O.create(fakeLib({ auth: { getSession: async () => sess } }), { fetchImpl: async () => ({ ok: true, status: 200 }) });
  assert.equal((await o.deleteAccount()).ok, true);
});
test('club search sanitises filter characters and degrades to []', async () => {
  assert.equal(O.cleanQuery('rea),or=(id.gt.0'), 'reaorid.gt.0');
  assert.ok(!/[(),=%*]/.test(O.cleanQuery('a),b=(c%*d')));
  const o = O.create(fakeLib()); assert.deepEqual(await o.searchClubs('rea'), ['Reading RFC']);
  assert.deepEqual(await o.searchClubs('r'), []);
  const bad = O.create(fakeLib({ clubs: { data: null, error: { message: 'x' } } })); assert.deepEqual(await bad.searchClubs('rea'), []);
});

// ───────────── revised authentication model ─────────────
const S = require('../www/js/session.js');
const mem = () => { const m = {}; return { m, kind: 'memory', getItem: async k => (k in m ? m[k] : null), setItem: async (k, v) => { m[k] = v; }, removeItem: async k => { delete m[k]; } }; };

test('classify: offline vs unreachable vs paused project are distinguished and only network-ish kinds are retryable', () => {
  const off = O.classify(new TypeError('Load failed'), { isOffline: () => true });
  assert.equal(off.kind, 'offline'); assert.equal(off.retryable, true);
  assert.equal(O.classify(new TypeError('Failed to fetch'), { isOffline: () => false }).kind, 'unreachable');
  assert.equal(O.classify({ name: 'AuthRetryableFetchError', message: 'x', status: 0 }, { isOffline: () => false }).kind, 'unreachable');
  assert.equal(O.classify({ message: 'timeout', name: 'AbortError' }, { isOffline: () => false }).kind, 'timeout');
  assert.equal(O.classify({ status: 540, message: 'project paused' }).kind, 'unavailable');
  assert.equal(O.classify({ code: 'invalid_credentials', message: 'x' }).retryable, false);
  assert.equal(O.classify({ code: 'email_not_confirmed' }).kind, 'unconfirmed');
  assert.equal(O.classify({ code: 'over_email_send_rate_limit' }).kind, 'rate-limit');
  assert.equal(O.classify({ code: 'otp_expired', message: 'Email link is invalid or has expired' }).kind, 'expired');
  assert.equal(O.classify({ code: 'weak_password' }).kind, 'weak');
  for (const k of ['refresh_token_not_found', 'session_not_found', 'refresh_token_already_used', 'user_not_found']) {
    const c = O.classify({ code: k, status: 400 }); assert.equal(c.kind, 'session-invalid'); assert.equal(c.definitive, true);
  }
  assert.equal(O.classify({ message: 'Invalid Refresh Token: Refresh Token Not Found' }).definitive, true);
});
test('verify(): server unreachable keeps the session (retryable); a definitive rejection signs out and wipes local tokens', async () => {
  const st = mem(); const keys = S.authKeys(O.CONFIG.authUrl); for (const k of keys) await st.setItem(k, 'x');
  let o = O.create(fakeLib({ auth: { getSession: async () => ({ data: { session: { access_token: 't', user: { email: 'a@b.co' } } }, error: null }), getUser: async () => { throw new TypeError('Load failed'); } } }), { storage: st, isOffline: () => true });
  let r = await o.verify(); assert.equal(r.ok, false); assert.equal(r.retryable, true); assert.equal(r.kind, 'offline'); assert.ok(st.m[keys[0]], 'session kept');
  o = O.create(fakeLib({ auth: { getSession: async () => ({ data: { session: { access_token: 't', user: {} } }, error: null }), getUser: async () => ({ data: {}, error: { status: 403, code: 'user_not_found', message: 'User from sub claim in JWT does not exist' } }) } }), { storage: st });
  r = await o.verify(); assert.equal(r.ok, true); assert.equal(r.signedOut, true); assert.deepEqual(Object.keys(st.m), [], 'tokens wiped');
  const st2 = mem(); await st2.setItem(keys[0], 'x');
  o = O.create(fakeLib({ auth: { getSession: async () => ({ data: { session: null }, error: { name: 'AuthApiError', status: 400, code: 'refresh_token_not_found', message: 'Invalid Refresh Token' } }) } }), { storage: st2 });
  r = await o.verify(); assert.equal(r.signedOut, true); assert.equal(r.kind, 'session-invalid'); assert.equal(st2.m[keys[0]], undefined);
});
test('verify(): a RETURNED AuthRetryableFetchError (how real supabase-js reports network failure) keeps the session', async () => {
  const st = mem(); const keys = S.authKeys(O.CONFIG.authUrl); for (const k of keys) await st.setItem(k, 'x');
  const o = O.create(fakeLib({ auth: { getSession: async () => ({ data: { session: { user: {} } }, error: null }), getUser: async () => ({ data: {}, error: { name: 'AuthRetryableFetchError', message: 'Load failed', status: 0 } }) } }), { storage: st, isOffline: () => false });
  const r = await o.verify(); assert.equal(r.ok, false); assert.equal(r.retryable, true); assert.equal(r.kind, 'unreachable'); assert.equal(Object.keys(st.m).length, 3);
  const o2 = O.create(fakeLib({ auth: { getSession: async () => ({ data: { session: null }, error: { name: 'AuthRetryableFetchError', message: 'Load failed', status: 0 } }) } }), { storage: st });
  assert.equal((await o2.verify()).retryable, true); assert.equal(Object.keys(st.m).length, 3, 'getSession network error also keeps tokens');
});
test('verify(): success returns the confirmed email', async () => {
  const o = O.create(fakeLib({ auth: { getSession: async () => ({ data: { session: { user: { email: 's@b.co' } } }, error: null }), getUser: async () => ({ data: { user: { email: 'u@b.co' } }, error: null }) } }));
  const r = await o.verify(); assert.equal(r.ok, true); assert.equal(r.email, 'u@b.co');
});
test('createClient is configured for PKCE, secure storage, no URL session detection', () => {
  let seen; const lib = { createClient: (u, k, opts) => { seen = seen || opts; return fakeLib().createClient(); } };
  const st = mem(); O.create(lib, { storage: st });
  assert.equal(seen.auth.flowType, 'pkce'); assert.equal(seen.auth.storage, st); assert.equal(seen.auth.detectSessionInUrl, false); assert.equal(seen.auth.persistSession, true);
});
test('signOut ALWAYS clears local tokens, even when the server call fails (supabase-js keeps the session on network errors)', async () => {
  const st = mem(); for (const k of S.authKeys(O.CONFIG.authUrl)) await st.setItem(k, 'x');
  const o = O.create(fakeLib({ auth: { signOut: async () => { throw new TypeError('Load failed'); } } }), { storage: st });
  assert.equal((await o.signOut()).ok, true); assert.deepEqual(Object.keys(st.m), []);
  const o2 = O.create(undefined, { storage: st }); await st.setItem('sb-nzjdyqugpapamxrfjara-auth-token', 'x'); await o2.signOut(); assert.deepEqual(Object.keys(st.m), []);
});
test('signUp sends the app deep link as the confirmation redirect; resend / reset use it too', async () => {
  const calls = [];
  const o = O.create(fakeLib({ auth: {
    signUp: async a => { calls.push(['signUp', a.options]); return { data: { user: { email: 'a@b.co', identities: [{}] }, session: null }, error: null }; },
    resend: async a => { calls.push(['resend', a.options, a.type]); return { error: null }; },
    resetPasswordForEmail: async (e, opt) => { calls.push(['reset', opt]); return { data: {}, error: null }; } } }));
  await o.signUp('a@b.co', 'password1'); await o.resendConfirmation('a@b.co'); await o.requestPasswordReset('a@b.co');
  assert.equal(calls[0][1].emailRedirectTo, 'ai.rugbycoach.app://auth-callback'); assert.equal(calls[1][1].emailRedirectTo, 'ai.rugbycoach.app://auth-callback'); assert.equal(calls[1][2], 'signup');
  assert.equal(calls[2][1].redirectTo, 'ai.rugbycoach.app://auth-callback');
});
test('password reset: errors surface (rate limit), success never reveals whether the email exists', async () => {
  let o = O.create(fakeLib({ auth: { resetPasswordForEmail: async () => ({ data: {}, error: { code: 'over_email_send_rate_limit', message: 'x' } }) } }));
  assert.equal((await o.requestPasswordReset('a@b.co')).kind, 'rate-limit');
  o = O.create(fakeLib({ auth: { resetPasswordForEmail: async () => ({ data: {}, error: null }) } }));
  const r = await o.requestPasswordReset('nobody@b.co'); assert.equal(r.ok, true); assert.equal(Object.keys(r).join(), 'ok');
});
test('handleAuthUrl: only our own deep link is accepted; PKCE code is exchanged; recovery is detected; errors are friendly', async () => {
  const seen = []; const o = O.create(fakeLib({ auth: { exchangeCodeForSession: async c => { seen.push(c); return { data: { session: { user: { email: 'a@b.co' } }, redirectType: c === 'rec' ? 'PASSWORD_RECOVERY' : null }, error: null }; } } }));
  assert.equal((await o.handleAuthUrl('https://evil.example/auth-callback?code=x')).ignored, true);
  assert.equal((await o.handleAuthUrl('ai.rugbycoach.app://other?code=x')).ignored, true);
  assert.equal((await o.handleAuthUrl('ai.rugbycoach.app://auth-callback')).ignored, true);
  assert.equal((await o.handleAuthUrl('not a url')).ignored, true);
  assert.deepEqual(seen, []);
  const ok = await o.handleAuthUrl('ai.rugbycoach.app://auth-callback?code=abc'); assert.equal(ok.ok, true); assert.equal(ok.recovery, false); assert.equal(ok.email, 'a@b.co');
  assert.equal((await o.handleAuthUrl('ai.rugbycoach.app://auth-callback?code=rec')).recovery, true);
  const exp = await o.handleAuthUrl('ai.rugbycoach.app://auth-callback#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired');
  assert.equal(exp.ok, false); assert.equal(exp.kind, 'expired'); assert.match(exp.error, /expired/);
});
test('verifyRecoveryCode + updatePassword', async () => {
  let args; const o = O.create(fakeLib({ auth: { verifyOtp: async a => { args = a; return { data: { user: { email: 'a@b.co' }, session: {} }, error: null }; }, updateUser: async () => ({ data: { user: { email: 'a@b.co' } }, error: null }) } }));
  const v = await o.verifyRecoveryCode('a@b.co', '123 456'); assert.equal(v.ok, true); assert.deepEqual(args, { email: 'a@b.co', token: '123456', type: 'recovery' });
  assert.equal((await o.updatePassword('newpassword1')).ok, true);
  const bad = O.create(fakeLib({ auth: { updateUser: async () => ({ data: {}, error: { code: 'same_password', message: 'New password should be different from the old password.' } }) } }));
  assert.equal((await bad.updatePassword('x')).kind, 'same-password');
});
test('deleteAccount wipes local tokens on success and keeps them on failure', async () => {
  const st = mem(); for (const k of S.authKeys(O.CONFIG.authUrl)) await st.setItem(k, 'x');
  const sess = { data: { session: { access_token: 'tok' } } };
  let o = O.create(fakeLib({ auth: { getSession: async () => sess } }), { storage: st, fetchImpl: async () => ({ ok: false, status: 503 }) });
  const f = await o.deleteAccount(); assert.equal(f.ok, false); assert.equal(f.retryable, true); assert.equal(Object.keys(st.m).length, 3);
  o = O.create(fakeLib({ auth: { getSession: async () => sess } }), { storage: st, fetchImpl: async () => ({ ok: true, status: 200 }) });
  assert.equal((await o.deleteAccount()).ok, true); assert.deepEqual(Object.keys(st.m), []);
});

test('backup switched off or schema dropped server-side (permission denied / missing function) is "unavailable", never a raw database message', () => {
  for (const e of [{ code: '42501', message: 'permission denied for function sync_pull' }, { message: 'permission denied for table sync_records' }, { code: 'PGRST202', message: 'Could not find the function' }]) {
    const c = O.classify(e); assert.equal(c.kind, 'sync-unavailable'); assert.ok(!/permission denied|function/.test(c.error), c.error);
  }
});
