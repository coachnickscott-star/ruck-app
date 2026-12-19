/* RugbyCoach.AI — authenticated-session storage and the OFFLINE ACCESS POLICY.
 *
 * Storage
 *  - On iOS / Android the Supabase session (access + refresh token, PKCE verifier) is kept in the
 *    Keychain / Android Keystore-backed secure storage (@aparajita/capacitor-secure-storage; native methods take {prefixedKey, data, sync, access}), never in
 *    localStorage. Items are "after first unlock, this device only": readable for background token refresh,
 *    excluded from backups and never synced to other devices.
 *  - If the secure store is unavailable the session is held in memory only (the user signs in again next
 *    launch). It is never silently downgraded to localStorage.
 *  - In a plain browser (development, tests) localStorage is used, because there is no secure store.
 *  - Sessions written by earlier app versions (plain localStorage) are moved into secure storage once.
 *
 * Offline policy (see docs/AUTH_ARCHITECTURE.md)
 *  - A device is "trusted" for OFFLINE_GRACE_MS (30 days) after the last time the server confirmed the
 *    account (successful sign-in, token refresh or getUser). While trusted the coach can use every local
 *    feature with no network. Launching the app never requires a network request.
 *  - After the window, or if the server definitively rejects the session, sign-in is required again.
 *    Local data is never deleted by any of this.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.RC = root.RC || {}; root.RC.session = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DAY = 86400000;
  var OFFLINE_GRACE_MS = 30 * DAY;
  var CLOCK_SKEW_MS = DAY;          // "verified in the future" beyond this means the clock was moved back
  var ACCESS_AFTER_FIRST_UNLOCK_THIS_DEVICE = 3;   // plugin access option (KeychainSwift)
  var PREFIX = 'rc.';

  /** Supabase's default storage key for a project URL, e.g. sb-abcdef-auth-token. */
  function authStorageKey(url) {
    var host = '';
    try { host = new URL(url).hostname; } catch (e) { host = String(url || ''); }
    return 'sb-' + host.split('.')[0] + '-auth-token';
  }
  function authKeys(url) { var k = authStorageKey(url); return [k, k + '-code-verifier', k + '-user']; }

  /**
   * supabase-js compatible async storage.
   * @param o {plugin, native, ls, onWarn}
   */
  function createAdapter(o) {
    o = o || {};
    var plugin = o.plugin, wantNative = !!o.native, native = wantNative && !!plugin, mem = {}, warned = false, degraded = false, lastError = null;
    // On a native device the session must NEVER fall back to localStorage: without the secure plugin it is memory-only.
    var ls = wantNative ? null : o.ls;
    if (wantNative && !plugin) { degraded = true; setTimeout(function () { warn('secure-plugin-missing'); }, 0); }
    /** Safe diagnostic for a failed secure-store call: the operation, the plugin's error code and the numeric OS status ONLY (e.g. -34018 =
     *  errSecMissingEntitlement). Never the key, the value or the plugin's free-text message, so it can be logged and shown without leaking a token. */
    function note(op, e) {
      var code = e && typeof e.code === 'string' && /^[A-Za-z0-9_.-]{1,40}$/.test(e.code) ? e.code : 'unknown';
      var m = e && typeof e.message === 'string' ? /\((-?\d{1,6})\)/.exec(e.message) : null;
      lastError = { op: op, code: code, osStatus: m ? Number(m[1]) : null };
    }
    function warn(msg) { if (!warned) { warned = true; if (o.onWarn) try { o.onWarn(msg, lastError ? { op: lastError.op, code: lastError.code, osStatus: lastError.osStatus } : null); } catch (e) { /* ignore */ } } }
    function memGet(k) { return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null; }

    async function getItem(k) {
      if (native) {
        try { var r = await plugin.internalGetItem({ prefixedKey: PREFIX + k, sync: false }); return r && typeof r.data === 'string' && r.data !== '' ? r.data : memGet(k); }
        catch (e) { degraded = true; note('read', e); warn('secure-read-failed'); return memGet(k); }
      }
      if (ls) { try { return ls.getItem(k); } catch (e) { return memGet(k); } }
      return memGet(k);
    }
    async function setItem(k, v) {
      v = String(v);
      if (native) {
        try { await plugin.internalSetItem({ prefixedKey: PREFIX + k, data: v, sync: false, access: ACCESS_AFTER_FIRST_UNLOCK_THIS_DEVICE }); delete mem[k]; return; }
        catch (e) { degraded = true; note('write', e); warn('secure-write-failed'); mem[k] = v; return; }
      }
      if (ls) { try { ls.setItem(k, v); return; } catch (e) { /* fall through to memory */ } }
      mem[k] = v;
    }
    async function removeItem(k) {
      delete mem[k];
      if (native) { try { await plugin.internalRemoveItem({ prefixedKey: PREFIX + k, sync: false }); } catch (e) { degraded = true; note('remove', e); warn('secure-remove-failed'); } return; }
      if (ls) { try { ls.removeItem(k); } catch (e) { /* ignore */ } }
    }
    return { getItem: getItem, setItem: setItem, removeItem: removeItem, isSecure: function () { return native && !degraded; }, isDegraded: function () { return degraded; }, diagnostics: function () { return lastError ? { op: lastError.op, code: lastError.code, osStatus: lastError.osStatus } : null; }, kind: native ? 'secure' : (ls ? 'localStorage' : 'memory') };
  }

  /**
   * One-off upgrade: copy a session an older build left in localStorage into the (secure) adapter, verify it
   * reads back, then remove the plaintext copy. Never removes the legacy copy unless the new copy is confirmed.
   * Returns {migrated, hadLegacy}.
   */
  async function migrateLegacySession(ls, adapter, url) {
    var out = { migrated: false, hadLegacy: false };
    if (!ls || !adapter || adapter.kind === 'localStorage') return out;
    var key = authStorageKey(url), raw = null;
    try { raw = ls.getItem(key); } catch (e) { return out; }
    if (!raw) return out;
    out.hadLegacy = true;
    var existing = await adapter.getItem(key);
    if (!existing) {
      await adapter.setItem(key, raw);
      if (adapter.isSecure && !adapter.isSecure()) return out;            // keep the legacy copy for a later retry
      if ((await adapter.getItem(key)) !== raw) return out;
    }
    try { ls.removeItem(key); } catch (e) { /* ignore */ }
    out.migrated = true;
    return out;
  }

  /** Reads identity from the stored session WITHOUT any network request. Never throws. */
  async function readCached(adapter, url) {
    var raw; try { raw = await adapter.getItem(authStorageKey(url)); } catch (e) { return null; }
    if (!raw) return null;
    try {
      var s = JSON.parse(raw);
      if (!s || typeof s !== 'object' || !s.refresh_token) return null;
      return { email: s.user && s.user.email ? String(s.user.email) : null, expiresAt: Number(s.expires_at) || 0, userId: s.user && s.user.id ? String(s.user.id) : null };
    } catch (e) { return null; }
  }

  /**
   * The offline access policy as a pure function.
   * @param o {cached: object|null, verifiedAt: ms|null, now: ms, graceMs?}
   * @returns {state, reason, daysLeft?}
   *   state 'signed-out'       no stored session → registration / sign-in required
   *   state 'trusted'          full local access without any network call
   *   state 'verify-required'  a session exists but was not confirmed recently → must reach the server first
   */
  function evaluate(o) {
    var grace = o.graceMs || OFFLINE_GRACE_MS;
    if (!o.cached) return { state: 'signed-out', reason: 'no-session' };
    var v = Number(o.verifiedAt);
    if (!Number.isFinite(v) || v <= 0) return { state: 'verify-required', reason: 'never-verified' };
    if (v - o.now > CLOCK_SKEW_MS) return { state: 'verify-required', reason: 'clock-moved-back' };
    var age = o.now - v;
    if (age > grace) return { state: 'verify-required', reason: 'grace-expired' };
    return { state: 'trusted', reason: 'within-grace', daysLeft: Math.max(0, Math.ceil((grace - age) / DAY)) };
  }

  return { OFFLINE_GRACE_MS: OFFLINE_GRACE_MS, authStorageKey: authStorageKey, authKeys: authKeys, createAdapter: createAdapter,
    migrateLegacySession: migrateLegacySession, readCached: readCached, evaluate: evaluate };
});
