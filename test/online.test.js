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

test('guest mode: library missing → app keeps working, calls return friendly unavailable', async () => {
  const o = O.create(undefined);
  assert.equal(o.available(), false);
  const r = await o.signIn('a@b.co', 'secret1'); assert.equal(r.ok, false); assert.equal(r.unavailable, true); assert.match(r.error, /without an account/);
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
    const r = await o.signIn('a@b.co', 'secret1'); assert.equal(r.ok, false); assert.ok(!/load failed|failed to fetch/i.test(r.error)); assert.match(r.error, /Could not reach the sign-in service/);
  }
});
test('paused Supabase project (5xx style errors) → friendly message', async () => {
  const o = O.create(fakeLib({ auth: { signInWithPassword: async () => ({ data: {}, error: { message: 'upstream connect error 503 project paused' } }) } }));
  assert.match((await o.signIn('a@b.co', 'secret1')).error, /temporarily unavailable/);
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
