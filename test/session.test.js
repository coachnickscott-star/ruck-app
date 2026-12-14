const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../www/js/session.js');
const URL_ = 'https://nzjdyqugpapamxrfjara.supabase.co';
const DAY = 86400000, NOW = 1_800_000_000_000;
const lsMock = (init = {}) => { const m = Object.assign({}, init); return { m, getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; } }; };
const sessionJson = (email = 'a@b.co') => JSON.stringify({ access_token: 'a', refresh_token: 'r', expires_at: 1, user: { id: 'u', email } });
/** Fake native plugin with the real method names/params of @aparajita/capacitor-secure-storage. */
const fakePlugin = (opts = {}) => { const m = {}, calls = [];
  const need = o => { if (!o || !o.prefixedKey) throw new Error('Missing or empty key param'); return o.prefixedKey; };
  return { m, calls,
  internalSetItem: async o => { const k = need(o); calls.push(['set', o]); if (opts.failWrite) throw new Error('keychain write failed'); m[k] = o.data; },
  internalGetItem: async o => { const k = need(o); if (opts.failRead) throw new Error('boom'); return { data: k in m ? m[k] : null }; },
  internalRemoveItem: async o => { delete m[need(o)]; return { success: true }; } }; };

test('storage key matches supabase-js default for the project', () => {
  assert.equal(S.authStorageKey(URL_), 'sb-nzjdyqugpapamxrfjara-auth-token');
  assert.deepEqual(S.authKeys(URL_), ['sb-nzjdyqugpapamxrfjara-auth-token', 'sb-nzjdyqugpapamxrfjara-auth-token-code-verifier', 'sb-nzjdyqugpapamxrfjara-auth-token-user']);
});
test('native adapter writes to the secure plugin only (never localStorage), this-device-only, prefixed', async () => {
  const ls = lsMock(), p = fakePlugin(), a = S.createAdapter({ native: true, plugin: p, ls });
  await a.setItem('k', 'v'); assert.equal(await a.getItem('k'), 'v');
  assert.deepEqual(ls.m, {}); assert.equal(p.m['rc.k'], 'v');
  assert.equal(p.calls[0][1].access, 3, 'AfterFirstUnlockThisDeviceOnly'); assert.equal(p.calls[0][1].sync, false);
  assert.equal(a.isSecure(), true); assert.equal(a.kind, 'secure');
  await a.removeItem('k'); assert.equal(await a.getItem('k'), null); assert.equal(p.m['rc.k'], undefined);
});
test('secure store failure → in-memory only (NEVER silently downgraded to localStorage) and warns once', async () => {
  const ls = lsMock(), p = fakePlugin({ failWrite: true }); let warns = 0;
  const a = S.createAdapter({ native: true, plugin: p, ls, onWarn: () => warns++ });
  await a.setItem('k', 'secret'); await a.setItem('k2', 'x');
  assert.deepEqual(ls.m, {}, 'nothing in localStorage'); assert.equal(await a.getItem('k'), 'secret', 'still usable for this run');
  assert.equal(a.isSecure(), false); assert.equal(warns, 1);
});
test('browser adapter uses localStorage with the unprefixed key (supabase-js default behaviour)', async () => {
  const ls = lsMock(), a = S.createAdapter({ native: false, ls }); await a.setItem('sb-x-auth-token', 'v');
  assert.equal(ls.m['sb-x-auth-token'], 'v'); assert.equal(a.kind, 'localStorage');
});
test('legacy plaintext session is moved into secure storage and removed from localStorage once verified', async () => {
  const key = S.authStorageKey(URL_), ls = lsMock({ [key]: sessionJson(), rk3_teams: '[]' }), p = fakePlugin(), a = S.createAdapter({ native: true, plugin: p, ls });
  const r = await S.migrateLegacySession(ls, a, URL_);
  assert.deepEqual(r, { migrated: true, hadLegacy: true }); assert.equal(ls.m[key], undefined); assert.equal(p.m['rc.' + key], sessionJson()); assert.equal(ls.m.rk3_teams, '[]', 'app data untouched');
  assert.deepEqual(await S.migrateLegacySession(ls, a, URL_), { migrated: false, hadLegacy: false }, 'idempotent');
});
test('legacy session is KEPT (not lost) if the secure write fails', async () => {
  const key = S.authStorageKey(URL_), ls = lsMock({ [key]: sessionJson() }), a = S.createAdapter({ native: true, plugin: fakePlugin({ failWrite: true }), ls });
  const r = await S.migrateLegacySession(ls, a, URL_); assert.equal(r.migrated, false); assert.equal(ls.m[key], sessionJson());
});
test('readCached extracts identity offline and rejects junk', async () => {
  const key = S.authStorageKey(URL_), a = S.createAdapter({ native: false, ls: lsMock({ [key]: sessionJson('c@d.co') }) });
  assert.equal((await S.readCached(a, URL_)).email, 'c@d.co');
  for (const bad of ['', '{', 'null', '{"access_token":"x"}', '"str"']) assert.equal(await S.readCached(S.createAdapter({ ls: lsMock({ [key]: bad }) }), URL_), null, bad);
});

// ── offline access policy ──
const cached = { email: 'a@b.co' };
test('policy: no session → signed-out (registration / sign-in required)', () => { assert.equal(S.evaluate({ cached: null, verifiedAt: NOW, now: NOW }).state, 'signed-out'); });
test('policy: verified within 30 days → trusted offline, with days remaining', () => {
  const r = S.evaluate({ cached, verifiedAt: NOW - 3 * DAY, now: NOW }); assert.equal(r.state, 'trusted'); assert.equal(r.daysLeft, 27);
  assert.equal(S.evaluate({ cached, verifiedAt: NOW - 30 * DAY, now: NOW }).state, 'trusted', 'boundary day still allowed');
});
test('policy: beyond 30 days, never verified, or clock moved back → must verify online', () => {
  assert.deepEqual(S.evaluate({ cached, verifiedAt: NOW - 31 * DAY, now: NOW }), { state: 'verify-required', reason: 'grace-expired' });
  assert.equal(S.evaluate({ cached, verifiedAt: null, now: NOW }).reason, 'never-verified');
  assert.equal(S.evaluate({ cached, verifiedAt: 0, now: NOW }).reason, 'never-verified');
  assert.equal(S.evaluate({ cached, verifiedAt: NOW + 5 * DAY, now: NOW }).reason, 'clock-moved-back');
  assert.equal(S.evaluate({ cached, verifiedAt: NOW + 3600000, now: NOW }).state, 'trusted', 'small skew tolerated');
});
test('native device WITHOUT the secure plugin: memory only — never localStorage (fail closed)', async () => {
  const ls = lsMock(), a = S.createAdapter({ native: true, plugin: null, ls });
  await a.setItem('sb-x-auth-token', 'tok'); assert.deepEqual(ls.m, {}); assert.equal(await a.getItem('sb-x-auth-token'), 'tok'); assert.equal(a.isSecure(), false); assert.equal(a.kind, 'memory');
  const key = S.authStorageKey(URL_); ls.m[key] = sessionJson();
  assert.equal((await S.migrateLegacySession(ls, a, URL_)).migrated, false); assert.ok(ls.m[key], 'legacy session not lost');
});
