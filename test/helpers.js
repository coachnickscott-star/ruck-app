// Shared jsdom harness: boots the REAL www/index.html + scripts with a controllable clock and network.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { JSDOM, VirtualConsole } = require('jsdom');
const WWW = path.join(__dirname, '..', 'www');
// Scripts are inlined so the page can run on an http://localhost origin (file:// origins cannot hold localStorage).
const inlineScripts = (html, config) => html.replace(/<script src="([^"]+)"><\/script>/g, (_, src) => '<script>' + (src === 'js/staging-config.js' ? 'Object.assign(RC.online.CONFIG, ' + JSON.stringify(config) + ');' : fs.readFileSync(path.join(WWW, src), 'utf8')).replace(/<\/script/gi, '<\\/script') + '</script>');

const INDEX = path.join(__dirname, '..', 'www', 'index.html');
const T0 = 1_700_000_000_000, MIN = 60000;

const _doms = [];
test.after(() => { _doms.forEach(d => { try { d.window.close(); } catch (e) {} }); });
const AUTH_KEY = 'sb-nzjdyqugpapamxrfjara-auth-token';
const fakeSession = (email = 'coach@example.com', over = {}) => JSON.stringify(Object.assign({ access_token: 'a.b.c', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(T0 / 1000) + 3600, user: { id: 'u1', email } }, over));
/** A returning, signed-in coach whose account was confirmed with the server `daysAgo` days ago. */
const signedInSeed = (daysAgo = 1, email = 'coach@example.com') => ({ [AUTH_KEY]: fakeSession(email), rk3_account: JSON.stringify({ email, since: '2026-01-01T00:00:00Z', verifiedAt: T0 - daysAgo * 86400000 }) });
async function boot({ seed, noSupabase = false, now = T0, lib = null, signedIn = true, onLine = null, capacitor = null, sync = false, config = null, fetchImpl = null } = {}) {
  seed = Object.assign({}, signedIn ? signedInSeed() : {}, seed || {});
  const errors = [];
  const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push(String(e.message || e))); vc.on('error', e => errors.push(String(e)));
  let html = fs.readFileSync(INDEX, 'utf8');
  if (noSupabase || lib) html = html.replace('<script src="vendor/supabase.js"></script>', ''); // simulates a library that failed to load / offline CDN
  // Optional (live-staging tests only): point the app at another backend. Production never takes this path.
  // The backup flag is ALWAYS pinned explicitly, so results never depend on what the working tree's source default happens to be (a debug build
  // carries `syncAvailable: true` locally): off unless the test asks for it (`sync: true`, or `config.syncAvailable`). The source default itself
  // is checked by one dedicated guard test (test/backup-flag.test.js).
  config = Object.assign({ syncAvailable: !!sync }, config || {});
  html = html.replace('<script src="js/app.js"></script>', '<script src="js/staging-config.js"></script><script src="js/app.js"></script>');
  html = inlineScripts(html, config);
  const dom = new JSDOM(html, {
    url: 'http://localhost/index.html', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      w.__now = now; w.Date.now = () => w.__now;
      if (sync) { w.__RC_SYNC = true; w.__RC_SYNC_DELAY = 0; }   // cloud backup is off in production until the owner applies the migration
      for (const [k, v] of Object.entries(seed)) w.localStorage.setItem(k, v);
      w.fetch = fetchImpl || (() => Promise.reject(new TypeError('Load failed')));   // airplane mode unless a real fetch is supplied
      if (fetchImpl) { w.Headers = Headers; w.Request = Request; w.Response = Response; }
      w.navigator.vibrate = () => true;
      if (onLine !== null) Object.defineProperty(w.navigator, 'onLine', { get: () => onLine, configurable: true });
      if (lib) w.supabase = lib(w);
      if (capacitor) w.Capacitor = capacitor;
      w.addEventListener('error', ev => errors.push('window.onerror: ' + ev.message));
    }
  });
  _doms.push(dom);
  await new Promise(r => dom.window.addEventListener('load', r));
  await new Promise(r => setTimeout(r, 20));
  const w = dom.window, $ = id => w.document.getElementById(id);
  const api = {
    w, $, errors, dom,
    ev: code => w.eval(code),
    at: ms => { w.__now = ms; },
    adv: ms => { w.__now += ms; },
    click: id => $(id).click(),
    tick: () => w.uiTick(),
    store: () => JSON.parse(JSON.stringify(Object.fromEntries(Array.from({ length: w.localStorage.length }, (_, i) => [w.localStorage.key(i), w.localStorage.getItem(w.localStorage.key(i))]))))
  };
  return api;
}
const text = (b, id) => b.$(id).textContent;
const playerBtn = (b, gridId, n) => Array.from(b.$(gridId).querySelectorAll('.sc-btn')).find(x => (x.getAttribute('aria-label') || '').startsWith('Number ' + n));
async function startQuick(b, opts = {}) {
  b.w.openSetup(); b.$('setupForSel').value = '_other'; b.w.onSetupTeamSelect('for', '_other'); b.$('setupForName').value = opts.home || 'Reds';
  b.$('setupAgSel').value = '_other'; b.w.onSetupTeamSelect('against', '_other'); b.$('setupAgName').value = opts.away || 'Blues';
  b.$('setupDir').value = opts.dir || 'up'; b.$('setupHalf').value = opts.half || '40'; b.w.startMatch();
}
const confirmYes = b => b.$('cfmOk').click();
// ── scoring through the real inline panel (1.0.2 build 7). Every step is a genuine click; the panel ignores taps for 350 ms after it appears (ghost-tap guard). ──
const arm = b => b.adv(400);
/** Timeline Edit → Undo last event (the only permanent undo now). */
const undoLastEvent = b => { b.click('tlEdit'); b.click('tleUndo'); };
const undoLastText = b => { b.click('tlEdit'); const t = b.$('tleUndo').textContent; b.click('tleCancel'); return t; };
/** The single "Unknown" cell of the open number grid (scorer or kicker step). */
const unk = (b, grid) => { const g = grid ? b.$(grid) : (b.$('scorerGrid').style.display === 'grid' ? b.$('scorerGrid') : b.$('kickerGrid')); g.querySelector('.sc-unk').click(); };
const panelOpen = b => !b.$('scorePanel').hidden;
/** + Try → scorer (home asks; opposition only asks when "Record opposition players" is on) → result. conv: 'made'|'missed'|'none'|'later' (Return to match). */
function scoreTry(b, side, o = {}) {
  b.click(side === 'for' ? 'quickFor' : 'quickAg'); arm(b);
  if (b.$('scorerGrid').style.display === 'grid') { if (o.scorer) playerBtn(b, 'scorerGrid', o.scorer).click(); else unk(b, 'scorerGrid'); arm(b); }
  const conv = 'conv' in o ? o.conv : 'later';
  if (conv === 'later') { b.click('spReturn'); return; }
  b.click({ made: 'spMade', missed: 'spMissed', none: 'spNone' }[conv]); arm(b);
  if (panelOpen(b) && b.$('kickerGrid').style.display === 'grid') { if (o.kicker) playerBtn(b, 'kickerGrid', o.kicker).click(); else unk(b, 'kickerGrid'); arm(b); }
}
function penTry(b, side) { b.click(side === 'for' ? 'quickFor' : 'quickAg'); arm(b); b.click('spPenTry'); arm(b); }
/** Penalty / drop goal. Home with several (or no) designated kickers opens the kicker step. */
/** + Goal → choose Penalty goal / Drop goal (the choice panel ignores taps for 350 ms) → the points are recorded. */
function pickGoal(b, side, type) { b.click(side === 'for' ? 'goalFor' : 'goalAg'); arm(b); b.click(type === 'pengoal' ? 'gpPen' : 'gpDrop'); }
function kick(b, side, type, kicker) {
  pickGoal(b, side, type);
  if (panelOpen(b)) { arm(b); if (kicker) playerBtn(b, 'kickerGrid', kicker).click(); else unk(b, 'kickerGrid'); }
  arm(b);
}


/** Controllable fake of the Supabase auth client. `net` is shared & mutable so tests can flip the network mid-test. */
function makeNet(over = {}) {
  return Object.assign({
    down: false,            // true → every request fails like airplane mode ("Load failed")
    paused: false,          // true → project paused: 540 from the server
    rejectSession: null,    // e.g. 'user_not_found' | 'refresh_token_not_found' → server rejects the stored session
    confirmEmail: true, signOutFails: false, users: { 'coach@example.com': { password: 'password1', confirmed: true } },
    codes: {}, calls: [], listeners: [], otp: {}, inbox: [], codeSeq: 0
  }, over);
}
function fakeLib(net) {
  // A "sent e-mail": a fresh 6-digit code that replaces any earlier one for that address (like Supabase), recorded in net.inbox for tests to read on "another device".
  const issueCode = (email, kind) => { const code = String(100000 + ((++net.codeSeq * 7919 + 482916) % 900000)); net.otp[email] = code; net.inbox.push({ to: email, kind, code }); return code; };
  return w => ({
    createClient(url, key, opts) {
      const st = opts && opts.auth && opts.auth.storage || { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} };
      const KEY = 'sb-nzjdyqugpapamxrfjara-auth-token';
      const gate = () => { if (net.down) throw new TypeError('Load failed'); if (net.paused) { const e = new Error('project paused'); e.status = 540; e.name = 'AuthRetryableFetchError'; throw e; } };
      const mkSession = email => ({ access_token: 'a.b.c', refresh_token: 'r' + Math.random(), expires_in: 3600, expires_at: Math.floor(w.Date.now() / 1000) + 3600, user: { id: (net.users[email] && net.users[email].id) || 'u1', email, identities: [{}] } });
      const save = async s => { await st.setItem(KEY, JSON.stringify(s)); return s; };
      const emit = (ev, s) => net.listeners.forEach(f => f(ev, s));
      return {
        // Cloud backup RPCs: net.rpcHandler(fn, args, email) is supplied by tests that run the REAL SQL (PGlite). Absent = the migration is not applied.
        async rpc(fn, args) {
          net.calls.push(['rpc', fn]); if (net.down) return { data: null, error: { name: 'TypeError', message: 'Load failed' } };
          const raw = await st.getItem(KEY); if (!raw) return { data: null, error: { code: '28000', message: 'not authenticated' } };
          if (!net.rpcHandler) return { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.' + fn } };
          try { return { data: await net.rpcHandler(fn, args, JSON.parse(raw).user.email), error: null }; } catch (e) { return { data: null, error: { code: e.code || '', message: e.message } }; }
        },
        from: () => ({ select: () => ({ or: () => ({ limit: async () => ({ data: [], error: null }) }) }) }),
        auth: {
          async getSession() { const raw = await st.getItem(KEY); if (!raw) return { data: { session: null }, error: null }; const s = JSON.parse(raw);
            if (net.rejectSession && net.rejectSession !== 'user_not_found') { await st.removeItem(KEY); return { data: { session: null }, error: { name: 'AuthApiError', status: 400, code: net.rejectSession, message: 'Invalid Refresh Token' } }; }
            return { data: { session: s }, error: null }; },
          async getUser() { net.calls.push('getUser'); if (net.down || net.paused) return { data: {}, error: { name: 'AuthRetryableFetchError', message: net.paused ? 'project paused' : 'Load failed', status: net.paused ? 540 : 0 } }; /* real supabase-js RETURNS network errors here */ if (net.rejectSession === 'user_not_found') return { data: {}, error: { status: 403, code: 'user_not_found', message: 'User from sub claim in JWT does not exist' } };
            const s = JSON.parse(await st.getItem(KEY)); return { data: { user: s.user }, error: null }; },
          async signInWithPassword({ email, password }) { net.calls.push('signIn'); gate(); const u = net.users[email];
            if (!u || u.password !== password) return { data: {}, error: { status: 400, code: 'invalid_credentials', message: 'Invalid login credentials' } };
            if (!u.confirmed) return { data: {}, error: { status: 400, code: 'email_not_confirmed', message: 'Email not confirmed' } };
            const s = await save(mkSession(email)); emit('SIGNED_IN', s); return { data: { user: s.user, session: s }, error: null }; },
          async signUp({ email, password, options }) { net.calls.push(['signUp', options && options.emailRedirectTo]); gate();
            if (net.users[email]) return { data: { user: { email, identities: [] }, session: null }, error: null };
            net.users[email] = { password, confirmed: !net.confirmEmail, id: 'u_' + email.toLowerCase().replace(/[^a-z0-9]/g, '') };
            if (net.confirmEmail) { issueCode(email, 'signup'); return { data: { user: { email, identities: [{}] }, session: null }, error: null }; }
            const s = await save(mkSession(email)); return { data: { user: s.user, session: s }, error: null }; },
          async resend(a) { net.calls.push(['resend', a.email]); gate(); if (net.rateLimited) return { data: {}, error: { status: 429, code: 'over_email_send_rate_limit', message: 'email rate limit exceeded' } }; if (net.users[a.email] && !net.users[a.email].confirmed) issueCode(a.email, 'signup'); return { data: {}, error: null }; },
          async resetPasswordForEmail(email, o) { net.calls.push(['reset', email, o && o.redirectTo]); gate(); if (net.users[email]) issueCode(email, 'recovery'); return { data: {}, error: null }; },
          async exchangeCodeForSession(code) { net.calls.push(['exchange', code]); gate(); const c = net.codes[code];
            if (!c) return { data: {}, error: { status: 400, code: 'flow_state_not_found', message: 'invalid flow state, no valid flow state found' } };
            const s = await save(mkSession(c.email)); return { data: { session: s, user: s.user, redirectType: c.recovery ? 'PASSWORD_RECOVERY' : null }, error: null }; },
          async verifyOtp({ email, token, type }) { net.calls.push(['otp', email, token, type]); gate(); if (!net.otp[email] || net.otp[email] !== token) return { data: {}, error: { status: 403, code: 'otp_expired', message: 'Token has expired or is invalid' } };
            delete net.otp[email];   // a code works once
            if (type === 'signup' && net.users[email]) net.users[email].confirmed = true;
            const s = await save(mkSession(email)); emit('SIGNED_IN', s); return { data: { user: s.user, session: s }, error: null }; },
          async updateUser({ password }) { net.calls.push(['update', password]); gate(); const raw = await st.getItem(KEY); if (!raw) return { data: {}, error: { status: 401, code: 'session_not_found', message: 'Auth session missing!' } };
            const s = JSON.parse(raw); if (net.users[s.user.email].password === password) return { data: {}, error: { code: 'same_password', message: 'New password should be different from the old password.' } };
            net.users[s.user.email].password = password; return { data: { user: s.user }, error: null }; },
          async signOut() { net.calls.push('signOut'); if (net.signOutFails || net.down) throw new TypeError('Load failed'); await st.removeItem(KEY); emit('SIGNED_OUT', null); return { error: null }; },
          onAuthStateChange(cb) { net.listeners.push(cb); return { data: { subscription: { unsubscribe() { net.listeners = net.listeners.filter(f => f !== cb); } } } }; }
        }
      };
    }
  });
}
/** Fake of the native secure-storage plugin (same method names / params as @aparajita/capacitor-secure-storage). */
function fakeCapacitor() {
  const store = {}, calls = [];
  // Strict like the real native plugin: a call without `prefixedKey` is rejected ("Missing or empty key param").
  const need = o => { if (!o || typeof o.prefixedKey !== 'string' || !o.prefixedKey) throw Object.assign(new Error('Missing or empty key param'), { code: 'missingKey' }); return o.prefixedKey; };
  const plugin = {
    internalSetItem: async o => { const k = need(o); if (typeof o.data !== 'string') throw new Error('invalid data'); calls.push(['set', k]); store[k] = o.data; },
    internalGetItem: async o => { const k = need(o); return { data: k in store ? store[k] : null }; },
    internalRemoveItem: async o => { const k = need(o); delete store[k]; return { success: true }; }
  };
  const listeners = [];
  const app = { addListener: (n, f) => { listeners.push([n, f]); return Promise.resolve({ remove() {} }); }, getLaunchUrl: async () => ({}) };
  // Mirrors the real iOS bridge (verified on device): plugins live on Capacitor.Plugins and registerPlugin does NOT exist.
  return { store, calls, listeners, isNativePlatform: () => true, Plugins: { SecureStorage: plugin, App: app } };
}
/** Fake of the three optional native plugins (KeepAwake, Haptics, LocalNotifications) on top of fakeCapacitor(). `perm` = initial notification permission. */
function fakeNative(perm = 'prompt') {
  const cap = fakeCapacitor(), log = [], pending = new Map(); let permission = perm;
  cap.nlog = log; cap.pending = pending; cap.setPermission = p => { permission = p; };
  Object.assign(cap.Plugins, {
    KeepAwake: { keepAwake: async () => { log.push('keepAwake'); }, allowSleep: async () => { log.push('allowSleep'); }, isSupported: async () => ({ isSupported: true }) },
    Haptics: { impact: async o => { log.push('impact:' + o.style); }, notification: async o => { log.push('notification:' + o.type); }, vibrate: async o => { log.push('vibrate:' + o.duration); } },
    LocalNotifications: {
      checkPermissions: async () => { log.push('checkPermissions'); return { display: permission }; },
      requestPermissions: async () => { log.push('requestPermissions'); if (permission === 'prompt') permission = cap.willGrant === false ? 'denied' : 'granted'; return { display: permission }; },
      getPending: async () => ({ notifications: [...pending.values()].map(n => ({ id: n.id })) }),
      cancel: async o => { log.push('cancel:' + o.notifications.map(n => n.id).join(',')); o.notifications.forEach(n => pending.delete(n.id)); },
      schedule: async o => { o.notifications.forEach(n => { pending.set(n.id, n); log.push('schedule:' + n.id); }); return { notifications: o.notifications }; },
      createChannel: async () => { log.push('createChannel'); }
    }
  });
  return cap;
}
const flush = async (n = 6) => { for (let i = 0; i < n; i++) await new Promise(r => setTimeout(r, 5)); };

module.exports = { arm, panelOpen, scoreTry, penTry, kick, pickGoal, unk, undoLastEvent, undoLastText, makeNet, fakeLib, fakeCapacitor, fakeNative, flush, boot, text, playerBtn, startQuick, confirmYes, signedInSeed, fakeSession, AUTH_KEY, T0, MIN, WWW };
