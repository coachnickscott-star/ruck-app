/* RugbyCoach.AI — OPTIONAL online services (accounts + club search).
 *
 * Nothing here is needed to run a match. Every call:
 *  - is safe when the Supabase library failed to load, the project is paused, or the device is offline;
 *  - is bounded by a timeout so it can never hang the UI;
 *  - resolves to {ok:boolean, ...} with a human-readable `error` instead of throwing / "Load failed".
 * The publishable (anon) keys below are public by design; data safety relies on Supabase RLS
 * (see docs/TECHNICAL_AUDIT.md). No secret keys may ever be added to this file.
 */
(function (root, factory) {
  var req = (typeof require === 'function' && typeof module === 'object');
  var api = factory(req ? require('./util.js') : root.RC.util);
  if (req && module.exports) module.exports = api;
  else { root.RC = root.RC || {}; root.RC.online = api; }
})(typeof self !== 'undefined' ? self : this, function (util) {
  'use strict';

  var CONFIG = {
    authUrl: 'https://nzjdyqugpapamxrfjara.supabase.co',
    authKey: 'sb_publishable_vEibrd8n5z_K2Fw4sIm15Q_bWCjGQOI',
    teamUrl: 'https://miojmtofhahqkdoabett.supabase.co',
    teamKey: 'sb_publishable_zfLZuuXVtsNyELFhqxothg_WllLlbm2'
  };
  var TIMEOUT_MS = 8000;

  function withTimeout(promise, ms) {
    var t;
    var timeout = new Promise(function (_, rej) { t = setTimeout(function () { var e = new Error('timeout'); e.name = 'AbortError'; rej(e); }, ms || TIMEOUT_MS); });
    return Promise.race([Promise.resolve(promise), timeout]).then(function (v) { clearTimeout(t); return v; }, function (e) { clearTimeout(t); throw e; });
  }
  /** Keep only characters that are safe inside a PostgREST ilike filter. */
  function cleanQuery(q) { return String(q || '').replace(/[^A-Za-z0-9 '’.\-]/g, '').trim().slice(0, 40); }

  /**
   * @param lib   the supabase-js global (may be undefined)
   * @param opts  {config, timeoutMs, fetchImpl}
   */
  function create(lib, opts) {
    opts = opts || {};
    var cfg = opts.config || CONFIG, tmo = opts.timeoutMs || TIMEOUT_MS;
    var auth = null, teams = null, initError = null;
    try {
      if (lib && typeof lib.createClient === 'function') {
        auth = lib.createClient(cfg.authUrl, cfg.authKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } });
        teams = lib.createClient(cfg.teamUrl, cfg.teamKey, { auth: { persistSession: false, autoRefreshToken: false } });
      } else initError = 'library-missing';
    } catch (e) { auth = null; teams = null; initError = String(e && e.message || e); }

    function unavailable() { return { ok: false, unavailable: true, error: 'Online services are not available right now. You can keep using RugbyCoach.AI without an account.' }; }

    async function run(fn, context) {
      if (!auth) return unavailable();
      try { return await withTimeout(fn(), tmo); }
      catch (e) { return { ok: false, error: util.friendlyError(e, context || 'auth'), raw: e }; }
    }

    return {
      available: function () { return !!auth; },
      initError: function () { return initError; },
      /** Restores an existing session if there is one. Never throws; never blocks longer than the timeout. */
      getSession: function () {
        return run(async function () {
          var r = await auth.auth.getSession();
          if (r.error) return { ok: false, error: util.friendlyError(r.error, 'auth') };
          var sess = r.data && r.data.session;
          return { ok: true, session: sess || null, email: sess && sess.user ? sess.user.email : null };
        });
      },
      signIn: function (email, password) {
        return run(async function () {
          var r = await auth.auth.signInWithPassword({ email: email, password: password });
          if (r.error) return { ok: false, error: util.friendlyError(r.error, 'auth') };
          return { ok: true, email: r.data.user.email, session: r.data.session };
        });
      },
      /** With email confirmation enabled Supabase returns a user but NO session until the link is tapped. */
      signUp: function (email, password) {
        return run(async function () {
          var r = await auth.auth.signUp({ email: email, password: password });
          if (r.error) return { ok: false, error: util.friendlyError(r.error, 'auth') };
          var u = r.data && r.data.user;
          // Supabase returns an obfuscated user with no identities when the email is already registered.
          if (u && Array.isArray(u.identities) && u.identities.length === 0) return { ok: false, error: util.friendlyError({ message: 'User already registered' }) };
          if (!r.data.session) return { ok: true, needsConfirmation: true, email: u ? u.email : email };
          return { ok: true, email: u.email, session: r.data.session };
        });
      },
      /** Local sign-out always succeeds, even offline. */
      signOut: async function () {
        if (!auth) return { ok: true };
        try { await withTimeout(auth.auth.signOut({ scope: 'local' }), tmo); } catch (e) { /* local session is cleared regardless */ }
        return { ok: true };
      },
      /** Calls the deployed `delete-user` edge function with the user's own access token. */
      deleteAccount: function () {
        return run(async function () {
          var r = await auth.auth.getSession(); var sess = r.data && r.data.session;
          if (!sess) return { ok: false, error: 'Please sign in again before deleting your account.' };
          var f = opts.fetchImpl || (typeof fetch === 'function' ? fetch : null);
          if (!f) return unavailable();
          var res = await f(cfg.authUrl + '/functions/v1/delete-user', { method: 'POST', headers: { Authorization: 'Bearer ' + sess.access_token, 'Content-Type': 'application/json', apikey: cfg.authKey } });
          if (!res.ok) return { ok: false, error: 'We could not delete your account right now (error ' + res.status + '). Please try again later or email hello@rugbycoach.ai.' };
          try { await auth.auth.signOut({ scope: 'local' }); } catch (e) { /* ignore */ }
          return { ok: true };
        });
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
  return { CONFIG: CONFIG, create: create, withTimeout: withTimeout, cleanQuery: cleanQuery };
});
