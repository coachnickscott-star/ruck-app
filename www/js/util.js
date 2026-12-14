/* RugbyCoach.AI — small shared helpers (escaping, ids, formatting, URL validation).
 * UMD: works as a browser global (window.RC.util) and as a CommonJS module for tests. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.RC = root.RC || {}; root.RC.util = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' };
  /** Escape any value for safe use in HTML text or quoted attribute context. */
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"'`]/g, function (c) { return ESC[c]; });
  }

  /** Strip an id down to characters that are safe in attributes / selectors. */
  function safeId(v) { return String(v == null ? '' : v).replace(/[^A-Za-z0-9_-]/g, ''); }

  var _seq = 0;
  /** Unique id. Uses crypto.randomUUID / getRandomValues when available. */
  function newId(prefix) {
    var c = (typeof crypto !== 'undefined') ? crypto : null, r;
    if (c && typeof c.randomUUID === 'function') r = c.randomUUID().replace(/-/g, '').slice(0, 20);
    else if (c && typeof c.getRandomValues === 'function') {
      var a = new Uint8Array(10); c.getRandomValues(a);
      r = Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
    } else r = Math.random().toString(16).slice(2, 12) + Math.random().toString(16).slice(2, 12);
    _seq = (_seq + 1) % 1e6;
    return (prefix || 'id') + '_' + r + _seq.toString(36);
  }

  /** mm:ss for a non-negative millisecond value (minutes may exceed 99). */
  function fmtMs(ms) {
    ms = Math.max(0, Math.floor((ms || 0) / 1000));
    var m = Math.floor(ms / 60), s = ms % 60;
    return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }

  /**
   * Validate a user-supplied calendar (ICS) URL. Only public https endpoints are allowed;
   * webcal:// is rewritten to https://. Returns {ok, url} or {ok:false, error}.
   */
  function validateFixtureUrl(raw) {
    raw = String(raw == null ? '' : raw).trim();
    if (!raw) return { ok: false, error: 'Please paste a calendar link first.' };
    var s = raw.replace(/^webcals?:\/\//i, 'https://');
    var u;
    try { u = new URL(s); } catch (e) { return { ok: false, error: 'That does not look like a valid link.' }; }
    if (u.protocol !== 'https:') return { ok: false, error: 'Only secure https:// or webcal:// links are supported.' };
    if (u.username || u.password) return { ok: false, error: 'Links containing a username or password are not supported.' };
    var h = u.hostname.toLowerCase();
    var priv = h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') ||
      /^\[/.test(h) || /^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h) ||
      !/\./.test(h);
    if (priv) return { ok: false, error: 'That address is not a public website.' };
    if (s.length > 2048) return { ok: false, error: 'That link is too long.' };
    return { ok: true, url: u.toString() };
  }

  /** Allow only http(s) targets when opening external links. */
  function isSafeExternalUrl(u) {
    try { var p = new URL(u); return p.protocol === 'https:' || p.protocol === 'http:'; } catch (e) { return false; }
  }

  /** Turn a raw thrown error from the network / Supabase into something a coach can act on. */
  function friendlyError(err, context) {
    var msg = (err && (err.message || err.error_description || err.msg)) ? String(err.message || err.error_description || err.msg) : '';
    var low = msg.toLowerCase();
    var name = err && err.name;
    if (!msg || /load failed|failed to fetch|networkerror|network request failed|timeout|aborted|abort/.test(low) || name === 'AbortError' || name === 'TypeError') {
      return (context === 'auth'
        ? 'Could not reach the sign-in service. Check your connection and try again. You can keep using RugbyCoach.AI without an account.'
        : 'No internet connection or the service is unavailable. Everything else in the app still works offline.');
    }
    if (/invalid login credentials/.test(low)) return 'Incorrect email or password.';
    if (/email not confirmed/.test(low)) return 'Please confirm your email address using the link we sent you, then sign in.';
    if (/already registered|already been registered|user already/.test(low)) return 'That email already has an account. Try signing in instead.';
    if (/rate limit|too many/.test(low)) return 'Too many attempts. Please wait a few minutes and try again.';
    if (/password/.test(low) && /(short|least|weak)/.test(low)) return 'Please choose a longer password (at least 6 characters).';
    if (/5\d\d|server|unavailable|paused|upstream/.test(low)) return 'The service is temporarily unavailable. Please try again later. You can keep using the app without an account.';
    return msg.length > 140 ? msg.slice(0, 137) + '…' : msg;
  }

  return { esc: esc, safeId: safeId, newId: newId, fmtMs: fmtMs, validateFixtureUrl: validateFixtureUrl, isSafeExternalUrl: isSafeExternalUrl, friendlyError: friendlyError };
});
