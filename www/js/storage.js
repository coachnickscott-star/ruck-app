/* RugbyCoach.AI — versioned local storage with safe, non-destructive migrations.
 *
 * Principles
 *  - Legacy keys (rk_teams2, rk_hist2, rk_settings2, rk_match_state, rk_fixtures…) are NEVER deleted or
 *    overwritten by a migration. Data is read from them and written to new versioned keys (rk3_*).
 *  - Corrupt JSON is quarantined into rk_corrupt_* (never silently discarded or overwritten).
 *  - Quota / write failures are reported to the caller, never swallowed.
 *  - No silent truncation of match history.
 *  - ACCOUNT SCOPING. Teams, squads, match history and fixtures are only readable/writable while an account scope is set
 *    (setScope(userId)); they live under per-account keys rk3u_<userId>_*, so a second account on the same device cannot see
 *    them and signing out never deletes them. With NO scope (signed out) nothing permanent can be
 *    read or written: the only things kept are the live match (rk3_match) and ONE finished match waiting to be saved
 *    (rk3_pending_save), which is removed as soon as it is saved to an account or explicitly discarded.
 *    Data written by earlier versions (unscoped rk3_* / rk_* keys) is the "device pool": it is never deleted; it is COPIED into an
 *    account only when that account claims it (claimPool). Local data is not app-encrypted (see docs/AUTH_ARCHITECTURE.md).
 *  - Account identity (rk3_account) is separate from device data; signing out never touches match data.
 *    Only an explicit eraseAll() (user ticks "erase data on this device" when deleting their account) removes it.
 */
(function (root, factory) {
  var req = (typeof require === 'function' && typeof module === 'object');
  var api = factory(req ? require('./util.js') : root.RC.util, req ? require('./engine.js') : root.RC.engine);
  if (req && module.exports) module.exports = api;
  else { root.RC = root.RC || {}; root.RC.storage = api; }
})(typeof self !== 'undefined' ? self : this, function (util, engine) {
  'use strict';

  var SCHEMA = 3;
  var K = {
    meta: 'rk3_meta', teams: 'rk3_teams', hist: 'rk3_hist', settings: 'rk3_settings',
    match: 'rk3_match', fixtures: 'rk3_fixtures', fixturesUrl: 'rk3_fixtures_url', account: 'rk3_account', lastEmail: 'rk3_last_email',
    pending: 'rk3_pending_save', claim: 'rk3_claim'
  };
  var SCOPE_PREFIX = 'rk3u_';
  function cleanUid(u) { var c = String(u == null ? '' : u).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64); return c || null; }
  var LEGACY = {
    user: 'rk_user2', userOld: 'rk_user', settings: 'rk_settings2', teams: 'rk_teams2', hist: 'rk_hist2',
    match: 'rk_match_state', fixtures: 'rk_fixtures', fixturesUrl: 'rk_fixtures_url'
  };
  var DEFAULT_SETTINGS = { dir: 'up', half: '40', keepAwake: true, haptics: true, ycAlerts: 'unset' };

  // ───────────── pure normalisers (also used by tests) ─────────────
  function asArray(v) { return Array.isArray(v) ? v : []; }
  function normSquad(sq) {
    return asArray(sq).filter(function (p) { return p && Number.isFinite(+p.num); })
      .map(function (p) { return { num: +p.num, name: String(p.name == null ? '' : p.name) }; });
  }
  function normTeam(t) {
    if (!t || typeof t !== 'object') return null;
    var name = String(t.name == null ? '' : t.name).trim();
    if (!name) return null;
    var out = {
      id: util.safeId(t.id) || util.newId('t'), name: name, league: String(t.league == null ? '' : t.league),
      squad: normSquad(t.squad), kickers: normSquad(t.kickers)
    };
    // Optional, additive fields (club, default team, reusable team sheets). Absent in data written by older versions.
    if (t.club != null && String(t.club).trim()) out.club = String(t.club).trim().slice(0, 40);
    if (t.isDefault) out.isDefault = true;
    var sheets = asArray(t.sheets).map(normSheet).filter(Boolean).slice(0, 20);
    if (sheets.length) out.sheets = sheets;
    return out;
  }
  function normSheet(s) {
    if (!s || typeof s !== 'object') return null;
    return { id: util.safeId(s.id) || util.newId('s'), name: String(s.name == null ? '' : s.name).trim().slice(0, 40) || 'Team sheet',
      squad: normSquad(s.squad), kickers: normSquad(s.kickers), updatedAt: Number.isFinite(+s.updatedAt) ? +s.updatedAt : 0, usedAt: Number.isFinite(+s.usedAt) ? +s.usedAt : 0 };
  }
  function normEvent(e) {
    if (!e || typeof e !== 'object') return null;
    var o = Object.assign({}, e);
    o.id = util.safeId(o.id) || util.newId('e');
    if (o.side) o.side = engine.normSide(o.side);
    o.ts = Number.isFinite(+o.ts) ? +o.ts : 0;
    o.pts = Number.isFinite(+o.pts) ? +o.pts : (engine.POINTS[o.type] || 0);
    return o;
  }
  /** Legacy (v1) or current history record → current shape. Never throws. */
  function normMatch(m) {
    if (!m || typeof m !== 'object') return null;
    var evs = asArray(m.evs).map(normEvent).filter(Boolean);
    var rec = {
      v: engine.SCHEMA, id: util.safeId(m.id) || util.newId('m'),
      savedAt: m.savedAt || null, startedAt: m.startedAt || null,
      myTeam: String(m.myTeam == null ? '' : m.myTeam), opp: String(m.opp == null ? '' : m.opp),
      scFor: Number.isFinite(+m.scFor) ? +m.scFor : 0, scAg: Number.isFinite(+m.scAg) ? +m.scAg : 0,
      halfMins: m.halfMins || null, early: !!m.early, evs: evs, date: m.date || null, legacy: m.v ? undefined : true
    };
    // optional squad snapshot (lets a finished match be corrected with player names later)
    ['mySquad', 'oppSquad'].forEach(function (k) { if (Array.isArray(m[k]) && m[k].length) rec[k] = normSquad(m[k]); });
    ['myKickers', 'oppKickers'].forEach(function (k) { if (Array.isArray(m[k]) && m[k].length) rec[k] = normSquad(m[k]); });
    if (m.editedAt) rec.editedAt = m.editedAt;
    if (m.mySheet && m.mySheet.id) rec.mySheet = { id: util.safeId(m.mySheet.id), name: String(m.mySheet.name || '').slice(0, 40) };
    return rec;
  }

  /**
   * Convert the pre-v3 in-progress match snapshot (rk_match_state) into an engine state.
   * Elapsed time in a legacy snapshot is not trustworthy (it was only written on events), so
   * the restored match is always PAUSED at the saved clock and the migration is recorded.
   */
  function fromLegacyMatch(old, now) {
    if (!old || typeof old !== 'object') return null;
    var s = engine.create({
      myTeam: old.myTeam, opp: old.opp, halfMins: old.halfMins, dir: old.dir, ycMins: old.ycMins,
      kickoffTeam: old.kickoffTeam === 'against' ? 'against' : 'for',
      mySquad: normSquad(old.mySquad), oppSquad: normSquad(old.oppSquad),
      myKickers: normSquad(old.myTeamKickers), oppKickers: normSquad(old.oppTeamKickers)
    }, now);
    var halfMs = s.halfMins * 60000, ms = Math.max(0, +old.ms || 0), played, htLike = false;
    s.evs = asArray(old.evs).map(normEvent).filter(Boolean);
    if (old.half === 2) {
      if (s.dir === 'up') { htLike = ms <= halfMs; played = ms; }
      else { htLike = ms >= halfMs - 1000; played = htLike ? ms : halfMs + ms; }
      s.half = 2; s.halfStartPlayedMs = halfMs; s.firstHalfPlayedMs = halfMs;
      if (htLike) { played = halfMs; }
    } else { played = ms; }
    s.playedMs = played;
    s.phase = (old.half === 2 && htLike) ? 'halftime' : (s.evs.some(function (e) { return e.type !== 'sys'; }) || played > 0 ? 'paused' : 'ready');
    if (s.phase === 'halftime') { s.half = 2; s.halfStartPlayedMs = played; }
    s.cards = asArray(old.ycTimers).map(function (yc) {
      var rem = yc.expiresAtMatchMs !== undefined ? yc.expiresAtMatchMs - ms : (yc.remainingMs || 0);
      if (!(rem > 0)) return null;
      var label = yc.playerName || '';
      return { id: util.newId('c'), evId: null, side: engine.normSide(yc.side), playerNum: yc.playerNum || null, playerName: label,
        durationMs: (s.ycMins || 10) * 60000, startPlayedMs: played, expiresAtPlayedMs: played + rem, half: s.half, createdAt: now, expired: false, expiredAt: null };
    }).filter(Boolean);
    s.adjustments.push({ at: now, type: 'migrated-from-legacy', legacyRunning: !!old.running });
    s.lastSeenAt = now;
    return s;
  }

  // ───────────── store ─────────────
  function createStore(ls, opts) {
    opts = opts || {};
    var now = opts.now || function () { return Date.now(); };
    var status = { warnings: [], lastError: null };
    var scope = null;                                   // account the permanent data belongs to (null = unregistered)
    function sk(name) { return scope ? SCOPE_PREFIX + scope + '_' + name : null; }
    function setScope(uid) { scope = cleanUid(uid); }
    function getScope() { return scope; }

    function rawGet(k) { try { return ls.getItem(k); } catch (e) { status.lastError = { key: k, error: 'read', message: String(e && e.message) }; return null; } }
    function rawSet(k, str) {
      try { ls.setItem(k, str); return { ok: true }; }
      catch (e) {
        var quota = e && (e.name === 'QuotaExceededError' || e.code === 22 || e.code === 1014 || /quota/i.test(String(e.message)));
        status.lastError = { key: k, error: quota ? 'quota' : 'write', message: String(e && e.message) };
        return { ok: false, error: quota ? 'quota' : 'write' };
      }
    }
    function quarantine(k, raw) {
      var qk = 'rk_corrupt_' + k + '_' + now();
      try { ls.setItem(qk, raw); } catch (e) { /* nothing more we can do */ }
      status.warnings.push('Unreadable data in "' + k + '" was set aside as "' + qk + '".');
    }
    function readJSON(k, fallback) {
      var raw = rawGet(k);
      if (raw == null || raw === '') return fallback;
      try { return JSON.parse(raw); } catch (e) { quarantine(k, raw); return fallback; }
    }
    function writeJSON(k, v) { return rawSet(k, JSON.stringify(v)); }

    /** Idempotent. Copies legacy data into v3 keys the first time; leaves legacy keys untouched. */
    function init() {
      var meta = readJSON(K.meta, null);
      var report = { migrated: false, from: null, teams: 0, matches: 0, matchInProgress: false };
      if (meta && meta.schema >= SCHEMA) return report;
      var legacyTeams = readJSON(LEGACY.teams, null), legacyHist = readJSON(LEGACY.hist, null),
        legacySettings = readJSON(LEGACY.settings, null), legacyMatch = readJSON(LEGACY.match, null),
        legacyFix = readJSON(LEGACY.fixtures, null);
      var had = legacyTeams || legacyHist || legacySettings || legacyMatch || legacyFix;
      if (had) {
        report.migrated = true; report.from = 2;
        if (readJSON(K.teams, null) === null && legacyTeams) {
          var teams = asArray(legacyTeams).map(normTeam).filter(Boolean); report.teams = teams.length; writeJSON(K.teams, teams);
        }
        if (readJSON(K.hist, null) === null && legacyHist) {
          var hist = asArray(legacyHist).map(normMatch).filter(Boolean); report.matches = hist.length; writeJSON(K.hist, hist);
        }
        if (readJSON(K.settings, null) === null && legacySettings) writeJSON(K.settings, Object.assign({}, DEFAULT_SETTINGS, legacySettings));
        if (readJSON(K.fixtures, null) === null && Array.isArray(legacyFix)) writeJSON(K.fixtures, legacyFix);
        var fu = rawGet(LEGACY.fixturesUrl); if (fu && rawGet(K.fixturesUrl) == null) rawSet(K.fixturesUrl, fu);
        if (legacyMatch && readJSON(K.match, null) === null) {
          var conv = (legacyMatch.v >= 2 && legacyMatch.phase) ? legacyMatch : (legacyMatch._fullTimeMode ? null : fromLegacyMatch(legacyMatch, now()));
          if (conv) { writeJSON(K.match, conv); report.matchInProgress = true; }
        }
        var lu = rawGet(LEGACY.user); if (lu && rawGet(K.account) == null) {
          try { var u = JSON.parse(lu); if (typeof u === 'string') rawSet(K.account, JSON.stringify({ email: u, since: null })); } catch (e) { rawSet(K.account, JSON.stringify({ email: lu, since: null })); }
        }
      }
      writeJSON(K.meta, { schema: SCHEMA, migratedAt: new Date(now()).toISOString(), from: report.from });
      return report;
    }

    // teams
    var NO_ACCOUNT = { ok: false, error: 'account', reason: 'unregistered' };
    function getTeams() { return scope ? asArray(readJSON(sk('teams'), [])).map(normTeam).filter(Boolean) : []; }
    function setTeams(arr) { return scope ? writeJSON(sk('teams'), asArray(arr).map(normTeam).filter(Boolean)) : NO_ACCOUNT; }
    // settings
    /** Club names returned by earlier online searches, kept so suggestions work offline. Public club names only; device-wide, not account data. */
    function getClubCache() { var c = readJSON('rk3_clubcache', []); return Array.isArray(c) ? c.filter(function (x) { return typeof x === 'string'; }).slice(0, 300) : []; }
    function addClubCache(names) {
      var cur = getClubCache(), seen = {}; cur.forEach(function (n) { seen[n.toLowerCase()] = 1; });
      (names || []).forEach(function (n) { n = String(n || '').trim().slice(0, 60); if (n && !seen[n.toLowerCase()]) { seen[n.toLowerCase()] = 1; cur.unshift(n); } });
      return writeJSON('rk3_clubcache', cur.slice(0, 300));
    }
    function getSettings() { var s = readJSON(K.settings, {}); return Object.assign({}, DEFAULT_SETTINGS, s && typeof s === 'object' ? s : {}); }
    function setSettings(o) { return writeJSON(K.settings, o); }
    // history — no truncation, de-duplicated by match id
    function getHistory() { return scope ? asArray(readJSON(sk('hist'), [])).map(normMatch).filter(Boolean) : []; }
    function setHistory(arr) { return scope ? writeJSON(sk('hist'), asArray(arr).map(normMatch).filter(Boolean)) : NO_ACCOUNT; }
    function addMatch(rec) {
      if (!scope) return NO_ACCOUNT;
      var h = getHistory(), r = normMatch(rec);
      if (h.some(function (m) { return m.id === r.id; })) return { ok: true, duplicate: true, id: r.id };
      h.unshift(r);
      var w = writeJSON(sk('hist'), h);
      return w.ok ? { ok: true, id: r.id } : w;
    }
    /** Replace a saved match (used when a finished match's events are corrected). Never creates a new record. */
    function updateMatch(rec) {
      if (!scope) return NO_ACCOUNT;
      var h = getHistory(), r = normMatch(rec), i = h.findIndex(function (m) { return m.id === r.id; });
      if (i < 0) return { ok: false, reason: 'not-found' };
      h[i] = r; return writeJSON(sk('hist'), h);
    }
    function deleteMatch(id) {
      if (!scope) return NO_ACCOUNT;
      var h = getHistory(), n = h.filter(function (m) { return m.id !== id; });
      if (n.length === h.length) return { ok: false, reason: 'not-found' };
      return writeJSON(sk('hist'), n);
    }
    // active match
    function getActiveMatch() {
      var m = readJSON(K.match, null);
      return m && typeof m === 'object' && m.v >= 2 && m.phase && Array.isArray(m.evs) ? m : null;
    }
    function setActiveMatch(s) { return writeJSON(K.match, s); }
    function clearActiveMatch() { try { ls.removeItem(K.match); } catch (e) { /* ignore */ } }
    // fixtures
    function getFixtures() { return scope ? asArray(readJSON(sk('fixtures'), [])) : []; }
    function setFixtures(f, url) { if (!scope) return NO_ACCOUNT; var r = writeJSON(sk('fixtures'), f); if (url) rawSet(sk('fixtures_url'), url); return r; }
    function getFixturesUrl() { return scope ? (rawGet(sk('fixtures_url')) || '') : ''; }
    // account record: identity + the last time the SERVER confirmed the account (drives the offline policy).
    // Never contains passwords or tokens — those live in secure storage (session.js).
    function getAccount() { var a = readJSON(K.account, null); return a && a.email ? a : null; }
    function setAccount(email, extra) {
      if (!email) { try { ls.removeItem(K.account); } catch (e) { /* ignore */ } return { ok: true }; }
      var prev = getAccount();
      var rec = { email: String(email), since: prev && prev.email === String(email) && prev.since ? prev.since : new Date(now()).toISOString(), verifiedAt: prev && prev.email === String(email) ? (prev.verifiedAt || null) : null };
      if (extra && extra.verifiedAt !== undefined) rec.verifiedAt = extra.verifiedAt;
      var uid = extra && extra.uid ? cleanUid(extra.uid) : (prev && prev.email === String(email) ? prev.uid : null);   // lets the account scope be applied synchronously at launch
      if (uid) rec.uid = uid;
      return writeJSON(K.account, rec);
    }
    function markVerified(at) { var a = getAccount(); return a ? setAccount(a.email, { verifiedAt: at == null ? now() : at }) : { ok: false }; }
    /** Remembered after sign-out only to pre-fill the sign-in form. */
    function getLastEmail() { return rawGet(K.lastEmail) || ''; }
    function setLastEmail(e) { if (e) rawSet(K.lastEmail, String(e)); }
    /** Deletes everything this app stored on the device (used only when the user explicitly asks for it). */
    function eraseAll() {
      var removed = 0, keys = [];
      var known = Object.keys(K).map(function (n) { return K[n]; }).concat(Object.keys(LEGACY).map(function (n) { return LEGACY[n]; }));
      try { if (typeof ls.length === 'number' && typeof ls.key === 'function') for (var i = 0; i < ls.length; i++) keys.push(ls.key(i)); } catch (e) { /* fall back to known keys */ }
      if (scope) ['teams', 'hist', 'fixtures', 'fixtures_url', 'sync', 'conflicts'].forEach(function (n) { known.push(SCOPE_PREFIX + scope + '_' + n); });
      known.forEach(function (k) { if (keys.indexOf(k) < 0) keys.push(k); });
      keys.forEach(function (k) { if (/^(rk_|rk3_|rk3u_)/.test(k)) { try { ls.removeItem(k); removed++; } catch (e) { /* ignore */ } } });
      return { ok: true, removed: removed };
    }

    /** Everything the coach owns, in one portable object. Contains no credentials or session tokens. */
    function exportAll() {
      return {
        app: 'RugbyCoach.AI', exportVersion: 1, exportedAt: new Date(now()).toISOString(),
        settings: getSettings(), teams: getTeams(), history: getHistory(), fixtures: getFixtures()
      };
    }
    /** Merge a previous export. Existing teams / matches (same id) are kept, nothing is deleted. */
    function importAll(obj) {
      if (!obj || obj.app !== 'RugbyCoach.AI' || !obj.exportVersion) return { ok: false, error: 'This file is not a RugbyCoach.AI backup.' };
      if (!scope) return { ok: false, error: 'Create a free account or sign in to import a backup.' };
      var teams = getTeams(), tIds = {}; teams.forEach(function (t) { tIds[t.id] = 1; });
      var addedT = 0, addedM = 0;
      asArray(obj.teams).map(normTeam).filter(Boolean).forEach(function (t) { if (!tIds[t.id]) { teams.push(t); tIds[t.id] = 1; addedT++; } });
      var hist = getHistory(), hIds = {}; hist.forEach(function (m) { hIds[m.id] = 1; });
      asArray(obj.history).map(normMatch).filter(Boolean).forEach(function (m) { if (!hIds[m.id]) { hist.push(m); hIds[m.id] = 1; addedM++; } });
      hist.sort(function (a, b) { return String(b.savedAt || '').localeCompare(String(a.savedAt || '')); });
      var w1 = writeJSON(sk('teams'), teams); if (!w1.ok) return { ok: false, error: 'Not enough storage space to import.' };
      var w2 = writeJSON(sk('hist'), hist); if (!w2.ok) return { ok: false, error: 'Not enough storage space to import.' };
      return { ok: true, teamsAdded: addedT, matchesAdded: addedM };
    }

    // ───────────── one finished match waiting to be saved by an unregistered user ─────────────
    function getPending() { var p = readJSON(K.pending, null); return p && p.rec && p.rec.id ? p : null; }
    /** intent: 'save' once the user chose "create account / sign in and save this match" (it is then saved automatically after sign-in). */
    function setPending(rec, meta) {
      var r = normMatch(rec); if (!r) return { ok: false, error: 'invalid' };
      var prev = getPending();
      var p = { v: 1, savedAt: prev && prev.rec.id === r.id ? prev.savedAt : new Date(now()).toISOString(), intent: (meta && meta.intent !== undefined ? meta.intent : (prev && prev.rec.id === r.id ? prev.intent : null)) || null, rec: r };
      return writeJSON(K.pending, p);
    }
    function setPendingIntent(intent) { var p = getPending(); if (!p) return { ok: false }; p.intent = intent || null; return writeJSON(K.pending, p); }
    function clearPending() { try { ls.removeItem(K.pending); } catch (e) { /* ignore */ } }
    /** Moves the pending match into the current account's history. The pending copy is removed ONLY after the save is read back. */
    function commitPending() {
      if (!scope) return NO_ACCOUNT;
      var p = getPending(); if (!p) return { ok: false, reason: 'none' };
      var r = addMatch(p.rec); if (!r.ok) return r;
      if (!getHistory().some(function (m) { return m.id === p.rec.id; })) return { ok: false, error: 'verify' };
      clearPending(); return { ok: true, id: p.rec.id, duplicate: !!r.duplicate };
    }

    // ───────────── the "device pool": data from earlier versions, owned by nobody until an account claims it ─────────────
    function getClaim() { var c = readJSON(K.claim, null); return c && c.uid ? c : null; }
    function poolSummary() {
      var t = asArray(readJSON(K.teams, [])).length, h = asArray(readJSON(K.hist, [])).length, f = asArray(readJSON(K.fixtures, [])).length, c = getClaim();
      return { teams: t, matches: h, fixtures: f, empty: !t && !h && !f, claimedBy: c ? c.uid : null };
    }
    /** Copies the pool into account `uid` (merge by id; what the account already has wins). Never deletes the pool. */
    function claimPool(uid) {
      var u = cleanUid(uid); if (!u) return { ok: false, error: 'uid' };
      var c = getClaim(); if (c && c.uid !== u) return { ok: false, reason: 'claimed' };
      var key = function (n) { return SCOPE_PREFIX + u + '_' + n; };
      var teams = asArray(readJSON(key('teams'), [])).map(normTeam).filter(Boolean), tIds = {}; teams.forEach(function (t) { tIds[t.id] = 1; });
      var addedT = 0, addedM = 0;
      asArray(readJSON(K.teams, [])).map(normTeam).filter(Boolean).forEach(function (t) { if (!tIds[t.id]) { teams.push(t); tIds[t.id] = 1; addedT++; } });
      var hist = asArray(readJSON(key('hist'), [])).map(normMatch).filter(Boolean), hIds = {}; hist.forEach(function (m) { hIds[m.id] = 1; });
      asArray(readJSON(K.hist, [])).map(normMatch).filter(Boolean).forEach(function (m) { if (!hIds[m.id]) { hist.push(m); hIds[m.id] = 1; addedM++; } });
      hist.sort(function (a, b) { return String(b.savedAt || '').localeCompare(String(a.savedAt || '')); });
      var w1 = writeJSON(key('teams'), teams), w2 = writeJSON(key('hist'), hist); if (!w1.ok || !w2.ok) return { ok: false, error: 'quota' };
      if (readJSON(key('fixtures'), null) === null) { var fx = readJSON(K.fixtures, null); if (Array.isArray(fx)) writeJSON(key('fixtures'), fx); var fu = rawGet(K.fixturesUrl); if (fu) rawSet(key('fixtures_url'), fu); }
      if (asArray(readJSON(key('teams'), [])).length < teams.length || asArray(readJSON(key('hist'), [])).length < hist.length) return { ok: false, error: 'verify' };
      writeJSON(K.claim, { uid: u, at: new Date(now()).toISOString() });
      return { ok: true, teamsAdded: addedT, matchesAdded: addedM };
    }
    /** Removes ONE account's data from this device (and the pool it claimed). Other accounts on the device are untouched. */
    function eraseUser(uid) {
      var u = cleanUid(uid), removed = 0; if (!u) return { ok: false };
      var keys = [];
      try { if (typeof ls.length === 'number' && typeof ls.key === 'function') for (var i = 0; i < ls.length; i++) keys.push(ls.key(i)); } catch (e) { /* known keys only */ }
      ['teams', 'hist', 'fixtures', 'fixtures_url', 'sync', 'conflicts'].forEach(function (n) { var k = SCOPE_PREFIX + u + '_' + n; if (keys.indexOf(k) < 0) keys.push(k); });
      keys.forEach(function (k) { if (k && k.indexOf(SCOPE_PREFIX + u + '_') === 0) { try { ls.removeItem(k); removed++; } catch (e) { /* ignore */ } } });
      var c = getClaim();
      if (c && c.uid === u) {
        [K.teams, K.hist, K.fixtures, K.fixturesUrl, K.claim, LEGACY.teams, LEGACY.hist, LEGACY.fixtures, LEGACY.fixturesUrl, LEGACY.match].forEach(function (k) { try { if (ls.getItem(k) != null) { ls.removeItem(k); removed++; } } catch (e) { /* ignore */ } });
      }
      return { ok: true, removed: removed };
    }
    /** After an account is deleted WITHOUT erasing the phone: its data becomes claimable by the next account (copied, nothing removed). */
    function releaseToPool(uid) {
      var u = cleanUid(uid); if (!u) return { ok: false };
      var key = function (n) { return SCOPE_PREFIX + u + '_' + n; };
      var teams = asArray(readJSON(K.teams, [])).map(normTeam).filter(Boolean), ids = {}; teams.forEach(function (t) { ids[t.id] = 1; });
      asArray(readJSON(key('teams'), [])).map(normTeam).filter(Boolean).forEach(function (t) { if (!ids[t.id]) { teams.push(t); ids[t.id] = 1; } });
      var hist = asArray(readJSON(K.hist, [])).map(normMatch).filter(Boolean), hi = {}; hist.forEach(function (m) { hi[m.id] = 1; });
      asArray(readJSON(key('hist'), [])).map(normMatch).filter(Boolean).forEach(function (m) { if (!hi[m.id]) { hist.push(m); hi[m.id] = 1; } });
      var w1 = writeJSON(K.teams, teams), w2 = writeJSON(K.hist, hist); if (!w1.ok || !w2.ok) return { ok: false, error: 'quota' };
      var fx = readJSON(key('fixtures'), null); if (Array.isArray(fx) && readJSON(K.fixtures, null) === null) writeJSON(K.fixtures, fx);
      var c = getClaim(); if (c && c.uid === u) { try { ls.removeItem(K.claim); } catch (e) { /* ignore */ } }
      return { ok: true };
    }
    /** Per-account sync bookkeeping and the archive of local versions replaced by a newer cloud version. */
    function getSyncState() { return scope ? readJSON(sk('sync'), null) : null; }
    function setSyncState(o) { return scope ? writeJSON(sk('sync'), o) : NO_ACCOUNT; }
    function getConflicts() { return scope ? asArray(readJSON(sk('conflicts'), [])) : []; }
    function setConflicts(a) { return scope ? writeJSON(sk('conflicts'), asArray(a).slice(-50)) : NO_ACCOUNT; }

    return {
      K: K, status: status, init: init, setScope: setScope, getScope: getScope,
      getPending: getPending, setPending: setPending, setPendingIntent: setPendingIntent, clearPending: clearPending, commitPending: commitPending,
      getClaim: getClaim, poolSummary: poolSummary, claimPool: claimPool, eraseUser: eraseUser, releaseToPool: releaseToPool,
      getSyncState: getSyncState, setSyncState: setSyncState, getConflicts: getConflicts, setConflicts: setConflicts,
      getTeams: getTeams, setTeams: setTeams, getSettings: getSettings, setSettings: setSettings,
      getHistory: getHistory, setHistory: setHistory, addMatch: addMatch, updateMatch: updateMatch, deleteMatch: deleteMatch,
      getActiveMatch: getActiveMatch, setActiveMatch: setActiveMatch, clearActiveMatch: clearActiveMatch,
      getClubCache: getClubCache, addClubCache: addClubCache,
      getFixtures: getFixtures, setFixtures: setFixtures, getFixturesUrl: getFixturesUrl,
      getAccount: getAccount, setAccount: setAccount, markVerified: markVerified, getLastEmail: getLastEmail, setLastEmail: setLastEmail, eraseAll: eraseAll, exportAll: exportAll, importAll: importAll
    };
  }

  return { SCHEMA: SCHEMA, K: K, LEGACY: LEGACY, createStore: createStore, normTeam: normTeam, normMatch: normMatch, fromLegacyMatch: fromLegacyMatch };
});
