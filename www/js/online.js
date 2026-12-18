/* RugbyCoach.AI — online services: authentication (mandatory) and club-name search (optional).
 *
 * Authentication is required to use the app, but launching the app NEVER depends on a network request:
 * the gate decision is made from the locally stored session (see session.js). Every call here:
 *  - is safe when the Supabase library failed to load, the project is paused, or the device is offline;
 *  - is bounded by a timeout so it can never hang the UI;
 *  - resolves to {ok:boolean, kind, retryable, error} with a human-readable `error` instead of throwing.
 * `kind` separates "no network" from "service unavailable" from "your credentials / link are wrong" so the UI
 * can offer the right action (retry vs. fix the input vs. sign in again).
 * The publishable (anon) keys below are public by design; data safety relies on Supabase RLS
 * (see docs/TECHNICAL_AUDIT.md). No secret keys may ever be added to this file.
 */
(function (root, factory) {
  var req = (typeof require === 'function' && typeof module === 'object');
  var api = factory(req ? require('./util.js') : root.RC.util, req ? require('./session.js') : root.RC.session);
  if (req && module.exports) module.exports = api;
  else { root.RC = root.RC || {}; root.RC.online = api; }
})(typeof self !== 'undefined' ? self : this, function (util, sessionMod) {
  'use strict';

  var CONFIG = {
    authUrl: 'https://nzjdyqugpapamxrfjara.supabase.co',
    authKey: 'sb_publishable_vEibrd8n5z_K2Fw4sIm15Q_bWCjGQOI',
    teamUrl: 'https://miojmtofhahqkdoabett.supabase.co',
    teamKey: 'sb_publishable_zfLZuuXVtsNyELFhqxothg_WllLlbm2',
    // Deep link the confirmation / reset e-mails return to (custom URL scheme registered in the native apps).
    redirectUrl: 'ai.rugbycoach.app://auth-callback',
    // Cloud backup is OFF until the owner approves and applies supabase/migrations/…cloud_backup.sql to the authentication project.
    // While false the app never calls the sync functions (they do not exist on the server yet).
    syncAvailable: false
  };
  var TIMEOUT_MS = 8000;

  function withTimeout(promise, ms) {
    var t;
    var timeout = new Promise(function (_, rej) { t = setTimeout(function () { var e = new Error('timeout'); e.name = 'AbortError'; rej(e); }, ms || TIMEOUT_MS); });
    return Promise.race([Promise.resolve(promise), timeout]).then(function (v) { clearTimeout(t); return v; }, function (e) { clearTimeout(t); throw e; });
  }
  /** Keep only characters that are safe inside a PostgREST ilike filter. */
  /** Codes are pasted or auto-filled with spaces, dashes or other characters; only the digits count. */
  function cleanCode(c) { return String(c == null ? '' : c).replace(/\D+/g, ''); }
  function cleanQuery(q) { return String(q || '').replace(/[^A-Za-z0-9 '’.\-]/g, '').trim().slice(0, 40); }


  // ───────────── error classification ─────────────
  var DEFINITIVE_CODES = /^(refresh_token_not_found|refresh_token_already_used|session_not_found|session_expired|user_not_found|bad_jwt|invalid_grant|user_banned)$/;
  var MESSAGES = {
    offline: 'You are offline. Connect to the internet to continue.',
    unreachable: 'We could not reach the RugbyCoach.AI account service. Your internet may be unstable, or the service may be temporarily unavailable. Please try again.',
    timeout: 'The account service is taking too long to respond. Please try again.',
    unavailable: 'The RugbyCoach.AI account service is temporarily unavailable. Your data on this device is safe. Please try again in a few minutes.',
    'invalid-credentials': 'Incorrect email or password.',
    unconfirmed: 'Please confirm your email address with the 6-digit code (or the link) we sent you, then sign in.',
    exists: 'That email already has an account. Try signing in instead.',
    'rate-limit': 'Too many attempts. Please wait a few minutes and try again.',
    weak: 'Please choose a stronger password (at least 8 characters).',
    'same-password': 'Please choose a password you have not used before.',
    expired: 'That link or code has expired or was already used. Please request a new one.',
    'bad-code': 'Please enter the 6-digit code from the email.',
    'session-invalid': 'Your session has expired. Please sign in again.',
    unconfigured: 'Sign-in is not available in this build. Please update or reinstall the app.',
    'sync-unavailable': 'Cloud backup is not available yet. Your data is safe on this device.',
    'sync-quota': 'Your cloud backup storage limit has been reached. Your data is safe on this device.',
    'sync-too-large': 'A saved item is too large to back up. Your data is safe on this device.',
    'sync-auth': 'Your sign-in needs refreshing before backing up. Open the app while online and try again.'
  };
  /**
   * @returns {kind, error, retryable, definitive}
   *  retryable  — a retry (or waiting for connectivity) may succeed; the stored session must be KEPT.
   *  definitive — the server positively rejected this session/user; it must be discarded.
   */
  function classify(err, o) {
    o = o || {};
    var isOffline = typeof o.isOffline === 'function' ? o.isOffline() : (typeof navigator !== 'undefined' && navigator.onLine === false);
    var msg = String(err && (err.message || err.error_description || err.msg) || ''), low = msg.toLowerCase();
    var code = String(err && (err.code || err.error_code) || '').toLowerCase(), name = err && err.name, status = Number(err && err.status) || 0;
    var kind;
    if (name === 'AbortError' || /timeout|timed out|aborted/.test(low)) kind = isOffline ? 'offline' : 'timeout';
    else if (name === 'AuthRetryableFetchError' || name === 'TypeError' || /load failed|failed to fetch|networkerror|network request failed|fetch failed/.test(low) || (status === 0 && !code && !msg)) kind = isOffline ? 'offline' : 'unreachable';
    else if (DEFINITIVE_CODES.test(code) || /invalid refresh token|refresh token not found|already used/.test(low)) kind = 'session-invalid';
    else if (code === 'invalid_credentials' || /invalid login credentials/.test(low)) kind = 'invalid-credentials';
    else if (code === 'email_not_confirmed' || /email not confirmed/.test(low)) kind = 'unconfirmed';
    else if (code === 'user_already_exists' || code === 'email_exists' || /already registered|already been registered|user already/.test(low)) kind = 'exists';
    else if (/rate_limit/.test(code) || /rate limit|too many|security purposes/.test(low) || status === 429) kind = 'rate-limit';
    else if (/^(pgrst202|pgrst205|42883|42p01|42501)$/.test(code) || /permission denied for (function|table)/.test(low)) kind = 'sync-unavailable';   // function missing, schema dropped, or backup switched off server-side
    else if (code === '53400' || /storage limit/.test(low)) kind = 'sync-quota';
    else if (code === '54000' || /too large|too many records/.test(low)) kind = 'sync-too-large';
    else if (code === '28000' || code === 'pgrst301' || /jwt expired|not authenticated/.test(low)) kind = 'sync-auth';
    else if (code === 'weak_password' || (/password/.test(low) && /(short|least|weak|characters)/.test(low))) kind = 'weak';
    else if (code === 'same_password' || /different from the old password|same as the old/.test(low)) kind = 'same-password';
    else if (code === 'otp_expired' || /expired|invalid or has expired|token has expired|otp/.test(low) || code === 'flow_state_not_found' || code === 'flow_state_expired') kind = 'expired';
    else if (status >= 500 || /5\d\d|server error|unavailable|paused|upstream|bad gateway|gateway/.test(low)) kind = 'unavailable';
    else if ((status === 401 || status === 403) && o.sessionCall === true) kind = 'session-invalid';
    else kind = 'other';
    var out = { kind: kind, retryable: kind === 'offline' || kind === 'unreachable' || kind === 'timeout' || kind === 'unavailable' || kind === 'rate-limit', definitive: kind === 'session-invalid' };
    out.error = MESSAGES[kind] || (msg ? (msg.length > 140 ? msg.slice(0, 137) + '…' : msg) : 'Something went wrong. Please try again.');
    return out;
  }
  function fail(err, o) { var c = classify(err, o); return { ok: false, error: c.error, kind: c.kind, retryable: c.retryable, definitive: c.definitive, raw: err }; }

  /**
   * @param lib   the supabase-js global (may be undefined)
   * @param opts  {config, timeoutMs, fetchImpl, storage (supabase-js storage adapter), isOffline}
   */
  function create(lib, opts) {
    opts = opts || {};
    var cfg = opts.config || CONFIG, tmo = opts.timeoutMs || TIMEOUT_MS;
    var auth = null, teams = null, initError = null, storage = opts.storage || null;
    var errOpts = { isOffline: opts.isOffline };
    try {
      if (lib && typeof lib.createClient === 'function') {
        var authOpts = { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, flowType: 'pkce' };
        if (storage) authOpts.storage = storage;
        auth = lib.createClient(cfg.authUrl, cfg.authKey, { auth: authOpts });
        teams = lib.createClient(cfg.teamUrl, cfg.teamKey, { auth: { persistSession: false, autoRefreshToken: false } });
      } else initError = 'library-missing';
    } catch (e) { auth = null; teams = null; initError = String(e && e.message || e); }

    function unavailable() { return { ok: false, unavailable: true, kind: 'unconfigured', retryable: false, error: MESSAGES.unconfigured }; }
    async function run(fn, sessionCall) {
      if (!auth) return unavailable();
      try { return await withTimeout(fn(), tmo); }
      catch (e) { var c = classify(e, Object.assign({ sessionCall: sessionCall }, errOpts)); return { ok: false, error: c.error, kind: c.kind, retryable: c.retryable, definitive: c.definitive, raw: e }; }
    }
    function check(r, sessionCall) { return r && r.error ? fail(r.error, Object.assign({ sessionCall: sessionCall }, errOpts)) : null; }
    /** Removes every locally stored auth artefact, even if the server cannot be reached. */
    async function clearLocal() {
      if (!storage) return;
      var keys = sessionMod.authKeys(cfg.authUrl);
      for (var i = 0; i < keys.length; i++) { try { await storage.removeItem(keys[i]); } catch (e) { /* ignore */ } }
    }

    return {
      available: function () { return !!auth; },
      initError: function () { return initError; },
      storageKind: function () { return storage && storage.kind || 'default'; },
      clearLocal: clearLocal,

      /**
       * Confirms with the server that the stored session is still valid (refreshing the access token when
       * needed). Used in the background after launch. Distinguishes:
       *   ok + session      → verified now (caller records the time)
       *   ok + signedOut    → the server rejected the session (or none exists): require sign-in
       *   !ok + retryable   → could not reach the server: keep trusting the local session within the policy
       */
      verify: function () {
        return run(async function () {
          var r = await auth.auth.getSession(), bad = check(r, true);
          if (bad) { if (bad.definitive) { await clearLocal(); return { ok: true, signedOut: true, kind: bad.kind, error: bad.error }; } return bad; }
          var sess = r.data && r.data.session;
          if (!sess) return { ok: true, signedOut: true, kind: 'session-invalid', error: MESSAGES['session-invalid'] };
          var u = await auth.auth.getUser(), bad2 = check(u, true);
          if (bad2) { if (bad2.definitive) { await clearLocal(); return { ok: true, signedOut: true, kind: bad2.kind, error: bad2.error }; } return bad2; }
          return { ok: true, session: sess, email: (u.data && u.data.user && u.data.user.email) || (sess.user && sess.user.email) || null, userId: (u.data && u.data.user && u.data.user.id) || (sess.user && sess.user.id) || null };
        });
      },
      /** Local-only read (no server round trip beyond an automatic refresh). */
      getSession: function () {
        return run(async function () {
          var r = await auth.auth.getSession(), bad = check(r, true); if (bad) return bad;
          var sess = r.data && r.data.session;
          return { ok: true, session: sess || null, email: sess && sess.user ? sess.user.email : null };
        });
      },
      signIn: function (email, password) {
        return run(async function () {
          var r = await auth.auth.signInWithPassword({ email: email, password: password }), bad = check(r); if (bad) return bad;
          return { ok: true, email: r.data.user.email, userId: r.data.user.id || null, session: r.data.session };
        });
      },
      /** With email confirmation enabled Supabase returns a user but NO session until the link is tapped. */
      signUp: function (email, password) {
        return run(async function () {
          var r = await auth.auth.signUp({ email: email, password: password, options: { emailRedirectTo: cfg.redirectUrl } }), bad = check(r); if (bad) return bad;
          var u = r.data && r.data.user;
          // Supabase returns an obfuscated user with no identities when the email is already registered.
          if (u && Array.isArray(u.identities) && u.identities.length === 0) return fail({ message: 'User already registered' }, errOpts);
          if (!r.data.session) return { ok: true, needsConfirmation: true, email: u ? u.email : email };
          return { ok: true, email: u.email, userId: u.id || null, session: r.data.session };
        });
      },
      resendConfirmation: function (email) {
        return run(async function () {
          var r = await auth.auth.resend({ type: 'signup', email: email, options: { emailRedirectTo: cfg.redirectUrl } }), bad = check(r); if (bad) return bad;
          return { ok: true };
        });
      },
      /**
       * PRIMARY registration confirmation: the 6-digit code from the sign-up e-mail. Unlike the e-mail link (PKCE: only the device that
       * registered can finish it, and some mail apps cannot open custom-scheme links) the code works from any device that has the
       * address and the code. Establishes the session on success.
       */
      verifySignupCode: function (email, code) {
        return run(async function () {
          var r = await auth.auth.verifyOtp({ email: email, token: cleanCode(code), type: 'signup' }), bad = check(r); if (bad) return bad;
          var u = r.data && r.data.user, sess = r.data && r.data.session;
          if (!sess) return fail({ message: 'Token has expired or is invalid', code: 'otp_expired' }, errOpts);
          return { ok: true, email: u ? u.email : email, userId: u ? u.id || null : null, session: sess };
        });
      },
      /** Always reports success for unknown addresses (no account enumeration). */
      requestPasswordReset: function (email) {
        return run(async function () {
          var r = await auth.auth.resetPasswordForEmail(email, { redirectTo: cfg.redirectUrl }), bad = check(r); if (bad) return bad;
          return { ok: true };
        });
      },
      /** Alternative to the e-mail link: the 6-digit code, when the e-mail template includes it. */
      verifyRecoveryCode: function (email, code) {
        return run(async function () {
          var r = await auth.auth.verifyOtp({ email: email, token: cleanCode(code), type: 'recovery' }), bad = check(r); if (bad) return bad;
          return { ok: true, email: r.data && r.data.user ? r.data.user.email : email, userId: r.data && r.data.user ? r.data.user.id || null : null, session: r.data && r.data.session };
        });
      },
      updatePassword: function (password) {
        return run(async function () {
          var r = await auth.auth.updateUser({ password: password }), bad = check(r, true); if (bad) return bad;
          return { ok: true, email: r.data && r.data.user ? r.data.user.email : null, userId: r.data && r.data.user ? r.data.user.id || null : null };
        });
      },
      /**
       * Handles the deep link opened by a confirmation / reset e-mail. Only our own scheme + host are accepted;
       * any other URL is ignored. PKCE: the link carries ?code=… which is exchanged using the verifier that
       * only this device holds.
       */
      handleAuthUrl: function (raw) {
        var u; try { u = new URL(String(raw)); } catch (e) { return Promise.resolve({ ok: false, ignored: true }); }
        var want; try { want = new URL(cfg.redirectUrl); } catch (e) { want = null; }
        if (!want || u.protocol !== want.protocol || u.hostname !== want.hostname) return Promise.resolve({ ok: false, ignored: true });
        var p = {}; [u.search, u.hash].forEach(function (part) { new URLSearchParams(String(part || '').replace(/^[?#]/, '')).forEach(function (v, k) { if (!(k in p)) p[k] = v; }); });
        if (p.error || p.error_code || p.error_description) {
          var c = classify({ code: p.error_code, message: p.error_description || p.error }, errOpts);
          if (c.kind === 'other') c.kind = 'expired', c.error = MESSAGES.expired;
          return Promise.resolve({ ok: false, kind: c.kind, error: c.error, retryable: false });
        }
        if (!p.code) return Promise.resolve({ ok: false, ignored: true });
        return run(async function () {
          var r = await auth.auth.exchangeCodeForSession(p.code), bad = check(r); if (bad) return bad;
          var sess = r.data && r.data.session;
          return { ok: true, session: sess, email: sess && sess.user ? sess.user.email : null, userId: sess && sess.user ? sess.user.id || null : null, recovery: r.data && r.data.redirectType === 'PASSWORD_RECOVERY' };
        });
      },
      /** cb(event) — events: 'SIGNED_OUT', 'TOKEN_REFRESHED', 'SIGNED_IN', 'PASSWORD_RECOVERY'. Returns an unsubscribe fn. */
      onAuthChange: function (cb) {
        if (!auth) return function () {};
        try { var r = auth.auth.onAuthStateChange(function (event, session) { setTimeout(function () { cb(event, session); }, 0); }); return function () { try { r.data.subscription.unsubscribe(); } catch (e) { /* ignore */ } }; }
        catch (e) { return function () {}; }
      },
      /** Always succeeds locally, even offline: a failed server call must NOT leave the session on the device. */
      signOut: async function () {
        if (auth) { try { await withTimeout(auth.auth.signOut({ scope: 'local' }), tmo); } catch (e) { /* server unreachable */ } }
        await clearLocal();
        return { ok: true };
      },
      /** Calls the deployed `delete-user` edge function with the user's own access token. */
      deleteAccount: function (o) {
        return run(async function () {
          var r = await auth.auth.getSession(); var sess = r.data && r.data.session;
          if (!sess) return { ok: false, kind: 'session-invalid', error: 'Please sign in again before deleting your account.' };
          // Cloud backup is erased FIRST (explicitly, not only via the database cascade). If that fails for a real reason the account is kept.
          if (o && o.wipeCloud) { var w = await auth.rpc('sync_delete_all'); if (w.error) { var wf = fail(w.error, errOpts); if (wf.kind !== 'sync-unavailable') return wf; } }
          var f = opts.fetchImpl || (typeof fetch === 'function' ? fetch : null);
          if (!f) return unavailable();
          var res = await f(cfg.authUrl + '/functions/v1/delete-user', { method: 'POST', headers: { Authorization: 'Bearer ' + sess.access_token, 'Content-Type': 'application/json', apikey: cfg.authKey } });
          if (!res.ok) return { ok: false, kind: res.status >= 500 ? 'unavailable' : 'other', retryable: res.status >= 500, error: 'We could not delete your account right now (error ' + res.status + '). Please try again later or email hello@rugbycoach.ai.' };
          try { await auth.auth.signOut({ scope: 'local' }); } catch (e) { /* ignore */ }
          await clearLocal();
          return { ok: true };
        });
      },
      /** Transport for sync.js: three RPCs on the authentication project (see supabase/migrations). Never throws. */
      syncTransport: {
        pull: function (after, limit) {
          return run(async function () {
            var r = await auth.rpc('sync_pull', { p_after: after || 0, p_limit: limit || 500 }), bad = check(r); if (bad) return bad;
            var d = r.data || {}; return { ok: true, epoch: d.epoch, seq: d.seq, more: !!d.more, rows: Array.isArray(d.rows) ? d.rows : [] };
          });
        },
        push: function (records, epoch) {
          return run(async function () {
            var r = await auth.rpc('sync_push', { p_records: records, p_epoch: epoch == null ? null : epoch }), bad = check(r); if (bad) return bad;
            var d = r.data || {}; return { ok: true, epoch: d.epoch, seq: d.seq, epoch_mismatch: !!d.epoch_mismatch, applied: d.applied || [], conflicts: d.conflicts || [] };
          });
        },
        wipe: function () {
          return run(async function () {
            var r = await auth.rpc('sync_delete_all'), bad = check(r); if (bad) return bad;
            return { ok: true, epoch: r.data && r.data.epoch };
          });
        }
      },
      /** Club-name autocomplete. Returns [] on any failure. */
      searchClubs: async function (q) {
        var c = cleanQuery(q);
        if (!teams || c.length < 2) return [];
        try {
          var r = await withTimeout(teams.from('team_search_index').select('display_name')
            .or('normalized_name.ilike.%' + c.toLowerCase() + '%,display_name.ilike.%' + c + '%').limit(8), tmo);
          return !r.error && Array.isArray(r.data) ? r.data.map(function (x) { return String(x.display_name || ''); }).filter(Boolean) : [];
        } catch (e) { return []; }
      }
    };
  }
  return { CONFIG: CONFIG, MESSAGES: MESSAGES, cleanCode: cleanCode, create: create, classify: classify, withTimeout: withTimeout, cleanQuery: cleanQuery };
});
