/* RugbyCoach.AI — local-first cloud backup engine (Phase 1: teams, squads, finished matches, a few settings).
 *
 * The local store is ALWAYS the source of truth and is never blocked by the network. This module only reconciles it with
 * the account's cloud copy (supabase/migrations/…cloud_backup.sql) when the app decides it is safe to (online, signed in,
 * no live match). Design rules (docs/CLOUD_BACKUP_DESIGN.md):
 *  - No change tracking hooks: a record is "dirty" when the hash of what we would upload differs from the hash recorded at the
 *    last successful sync (state.bases). Nothing can be missed by a forgotten code path.
 *  - Every merge of remote rows into local data runs in ONE synchronous block (read → decide → write), so a local edit can never
 *    interleave with it. Pushes record the hash of what was SENT, so edits made while a request was in flight stay dirty.
 *  - Optimistic concurrency by server revision. A conflict never overwrites: the CLOUD version wins and the local version is
 *    archived (store.getConflicts) where the user can restore it as a copy. An edit beats a delete (the record is restored).
 *  - Deletions travel as tombstones; a deleted record is never revived by a stale device (enforced by the server too).
 *  - If the cloud was wiped from another device (epoch changed) this device stops and asks; it never silently re-uploads.
 *  - Player names are optional in the cloud ("names: false" uploads shirt numbers only).
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.RC = root.RC || {}; root.RC.sync = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var SETTING_KEYS = ['dir', 'half', 'theme', 'keepAwake', 'haptics'];   // device permissions (e.g. alerts) are never synced
  var BATCH = 50, MAX_ROUNDS = 4;

  function canon(v) {
    if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
    if (v && typeof v === 'object') return '{' + Object.keys(v).sort().filter(function (k) { return v[k] !== undefined; }).map(function (k) { return JSON.stringify(k) + ':' + canon(v[k]); }).join(',') + '}';
    return JSON.stringify(v === undefined ? null : v);
  }
  function hash(str) {       // two independent 32-bit FNV-1a passes → 64 bits; collisions are not a realistic concern for change detection
    var h1 = 0x811c9dc5, h2 = 0x01000193 ^ 0x9e3779b9;
    for (var i = 0; i < str.length; i++) { var c = str.charCodeAt(i); h1 ^= c; h1 = Math.imul(h1, 0x01000193) >>> 0; h2 ^= c + i; h2 = Math.imul(h2, 0x85ebca6b) >>> 0; }
    return h1.toString(16) + h2.toString(16) + ':' + str.length;
  }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function stripSquad(sq) { return (Array.isArray(sq) ? sq : []).map(function (p) { return { num: p.num, name: '' }; }); }
  /** Removes every player name (squads, kickers, scorers, carded players). Team names are club names and stay. */
  function stripNames(kind, data) {
    var c = clone(data);
    if (kind === 'team') { c.squad = stripSquad(c.squad); c.kickers = stripSquad(c.kickers); (c.sheets || []).forEach(function (sh) { sh.squad = stripSquad(sh.squad); sh.kickers = stripSquad(sh.kickers); }); }
    else if (kind === 'match') {
      ['mySquad', 'oppSquad', 'myKickers', 'oppKickers'].forEach(function (k) { if (Array.isArray(c[k])) c[k] = stripSquad(c[k]); });
      (c.evs || []).forEach(function (e) { ['scorerName', 'kickerName', 'playerName'].forEach(function (k) { if (k in e) e[k] = ''; }); });
    }
    return c;
  }
  function pickSettings(s) { var o = {}; SETTING_KEYS.forEach(function (k) { if (s && s[k] !== undefined) o[k] = s[k]; }); return o; }
  function newId(p) { return p + Math.random().toString(36).slice(2, 10) + Date.now().toString(36); }

  /**
   * @param o {store, transport, now?, isBusy?, isOnline?, onStatus?, onLocalChange?, onSettings?}
   *   transport: {pull(after,limit), push(records,epoch), wipe()}  each → {ok:true,…} | {ok:false, kind, error, retryable}
   */
  function create(o) {
    var store = o.store, tr = o.transport, now = o.now || function () { return Date.now(); }, running = null;
    var status = { state: 'off', lastSyncAt: null, pending: 0, conflicts: 0, error: null, kind: null };

    function emit(p) { Object.assign(status, p); if (o.onStatus) { try { o.onStatus(Object.assign({}, status)); } catch (e) { /* UI must not break sync */ } } }
    function st() {
      var s = store.getSyncState();
      if (!s || s.v !== 1) s = { v: 1, enabled: false, consentAt: null, declined: false, names: true, epoch: null, cursor: 0, lastSyncAt: null, bases: {}, paused: null };
      return s;
    }
    function save(s) { return store.setSyncState(s); }

    // ── local snapshot: key → {kind,id,full,payload,hash} ──
    function snapshot(s) {
      var m = {};
      function add(kind, id, full, payload) { m[kind + ':' + id] = { kind: kind, id: id, full: full, payload: payload, hash: hash(canon(payload)) }; }
      store.getTeams().forEach(function (t) { add('team', t.id, t, s.names ? t : stripNames('team', t)); });
      store.getHistory().forEach(function (x) { add('match', x.id, x, s.names ? x : stripNames('match', x)); });
      var ps = pickSettings(store.getSettings()); add('settings', 'main', ps, ps);
      return m;
    }
    function dirtyOps(s, snap) {
      var ops = [], k;
      for (k in snap) { var b = s.bases[k], e = snap[k]; if (b && b.deleted) continue; if (!b || b.hash !== e.hash) ops.push({ key: k, kind: e.kind, id: e.id, op: 'put', base_rev: b ? b.rev : 0, data: e.payload, hash: e.hash }); }
      for (k in s.bases) { var bb = s.bases[k]; if (!snap[k] && !bb.deleted && bb.kind !== 'settings') ops.push({ key: k, kind: bb.kind, id: bb.id, op: 'delete', base_rev: bb.rev, hash: null }); }
      return ops;
    }

    function archive(entry) { var c = store.getConflicts(); c.push(Object.assign({ cid: newId('c'), at: new Date(now()).toISOString() }, entry)); store.setConflicts(c); }

    /** Merge a page of server rows into local data. SYNCHRONOUS from the first read to the last write. */
    function applyRows(rows, s) {
      var snap = snapshot(s), teams = store.getTeams(), hist = store.getHistory(), settings = store.getSettings(), conflicts = 0;
      var touchedT = false, touchedH = false, touchedS = false;
      rows.forEach(function (row) {
        var key = row.kind + ':' + row.id, base = s.bases[key], local = snap[key];
        if (base && base.rev >= row.rev) return;                                   // already known (includes our own pushes)
        var localDirty = row.kind === 'settings' ? false : (local ? (!base || base.hash !== local.hash) : !!(base && !base.deleted));   // settings: the cloud simply wins, nothing to archive
        if (!base && local && !row.deleted && hash(canon(row.data)) === local.hash) { s.bases[key] = { kind: row.kind, id: row.id, rev: row.rev, hash: local.hash }; return; }   // identical: just adopt
        if (localDirty && (local || (base && !base.deleted))) {
          if (local) { archive({ key: key, kind: row.kind, rid: row.id, reason: row.deleted ? 'deleted-elsewhere' : 'edited-elsewhere', local: local.full }); conflicts++; }
          else if (!row.deleted) { conflicts++; archive({ key: key, kind: row.kind, rid: row.id, reason: 'deleted-here-edited-elsewhere', local: null }); }
        }
        if (row.deleted) {
          if (row.kind === 'team') { teams = teams.filter(function (t) { return t.id !== row.id; }); touchedT = true; }
          else if (row.kind === 'match') { hist = hist.filter(function (x) { return x.id !== row.id; }); touchedH = true; }
          s.bases[key] = { kind: row.kind, id: row.id, rev: row.rev, hash: null, deleted: true };
          return;
        }
        var d = row.data;
        if (row.kind === 'team') { var ti = teams.findIndex(function (t) { return t.id === row.id; }); var tv = Object.assign({}, d, { id: row.id }); if (ti >= 0) teams[ti] = tv; else teams.push(tv); touchedT = true; }
        else if (row.kind === 'match') { var hi = hist.findIndex(function (x) { return x.id === row.id; }); var mv = Object.assign({}, d, { id: row.id }); if (hi >= 0) hist[hi] = mv; else hist.push(mv); touchedH = true; }
        else if (row.kind === 'settings') { settings = Object.assign({}, settings, pickSettings(d)); touchedS = true; }
        s.bases[key] = { kind: row.kind, id: row.id, rev: row.rev, hash: null };  // hash filled after the write below
      });
      if (touchedH) hist.sort(function (a, b) { return String(b.savedAt || '').localeCompare(String(a.savedAt || '')); });
      var wrote = false;
      if (touchedT) { var r1 = store.setTeams(teams); if (!r1.ok) throw writeErr(r1); wrote = true; }
      if (touchedH) { var r2 = store.setHistory(hist); if (!r2.ok) throw writeErr(r2); wrote = true; }
      if (touchedS) { var r3 = store.setSettings(settings); if (!r3.ok) throw writeErr(r3); wrote = true; }
      if (wrote) {
        var after = snapshot(s);                                                     // what the store really holds now (normalised)
        Object.keys(s.bases).forEach(function (k) { var b = s.bases[k]; if (!b.deleted && b.hash === null && after[k]) b.hash = after[k].hash; });
        if (o.onLocalChange) o.onLocalChange({ teams: touchedT, matches: touchedH, settings: touchedS });
      }
      return conflicts;
    }
    function writeErr(r) { var e = new Error('local write failed'); e.local = true; e.result = r; return e; }

    function fail(r) {
      var kind = r && r.kind || 'other', state = kind === 'offline' || kind === 'unreachable' || kind === 'timeout' ? 'offline'
        : kind === 'sync-unavailable' || kind === 'unavailable' ? 'unavailable' : kind === 'sync-auth' || kind === 'session-invalid' ? 'auth' : 'error';
      emit({ state: state, error: (r && r.error) || 'Backup failed.', kind: kind, pending: pending() }); return { ok: false, kind: kind, state: state, error: status.error };
    }
    function pending() { var s = st(); return s.enabled ? dirtyOps(s, snapshot(s)).length : 0; }

    async function syncNow() {
      if (running) return running;
      var s0 = st();
      if (!s0.enabled) { emit({ state: 'off' }); return { ok: false, skipped: 'off' }; }
      if (s0.paused) { emit({ state: 'epoch' }); return { ok: false, skipped: 'paused' }; }
      if (o.isBusy && o.isBusy()) return { ok: false, skipped: 'busy' };
      if (o.isOnline && !o.isOnline()) { emit({ state: 'offline', pending: pending() }); return { ok: false, skipped: 'offline' }; }
      running = (async function () {
        emit({ state: 'syncing', error: null, kind: null });
        var totalConflicts = 0;
        try {
          for (var round = 0; round < MAX_ROUNDS; round++) {
            // ── pull ──
            var s = st(), after = s.cursor || 0;
            for (;;) {
              var pr = await tr.pull(after, 500); if (!pr.ok) return fail(pr);
              s = st();
              if (s.epoch != null && pr.epoch != null && s.epoch !== pr.epoch) { s.paused = 'epoch'; save(s); emit({ state: 'epoch', error: null }); return { ok: false, paused: 'epoch' }; }
              if (s.epoch == null && pr.epoch != null) s.epoch = pr.epoch;
              if (o.isBusy && o.isBusy()) { save(s); return { ok: false, skipped: 'busy' }; }
              totalConflicts += applyRows(pr.rows, s);
              if (pr.rows.length) { after = pr.rows[pr.rows.length - 1].seq; s.cursor = after; }
              var sv = save(s); if (!sv.ok) throw writeErr(sv);
              if (!pr.more) break;
            }
            // ── push ──
            s = st(); var ops = dirtyOps(s, snapshot(s));
            if (!ops.length || s.epoch == null) break;   // the server requires the epoch from a pull; without it we do not write
            var again = false;
            for (var i = 0; i < ops.length; i += BATCH) {
              var batch = ops.slice(i, i + BATCH);
              var res = await tr.push(batch.map(function (x) { return { kind: x.kind, id: x.id, op: x.op, base_rev: x.base_rev, data: x.op === 'put' ? x.data : undefined }; }), st().epoch);
              if (!res.ok) return fail(res);
              s = st();
              if (res.epoch_mismatch) { s.paused = 'epoch'; save(s); emit({ state: 'epoch', error: null }); return { ok: false, paused: 'epoch' }; }
              var byKey = {}; batch.forEach(function (x) { byKey[x.kind + ':' + x.id] = x; });
              (res.applied || []).forEach(function (a) { var x = byKey[a.kind + ':' + a.id]; if (x) s.bases[x.key] = { kind: a.kind, id: a.id, rev: a.rev, hash: x.op === 'delete' ? null : x.hash, deleted: !!a.deleted }; });
              save(s);
              if ((res.conflicts || []).length) { again = true; s = st(); totalConflicts += applyRows(res.conflicts, s); save(s); }
            }
            if (!again) break;
          }
          var fin = st(); fin.lastSyncAt = now(); save(fin);
          var left = dirtyOps(fin, snapshot(fin)).length;
          var cc = store.getConflicts().length;
          emit({ state: 'ok', lastSyncAt: fin.lastSyncAt, pending: left, conflicts: cc, error: null, kind: null });
          return { ok: true, conflicts: totalConflicts, pending: left };
        } catch (e) {
          if (e && e.local) { emit({ state: 'error', kind: 'local', error: e.result && e.result.error === 'quota' ? 'This device is out of storage, so cloud changes could not be applied.' : 'Could not write to this device.' }); return { ok: false, kind: 'local' }; }
          emit({ state: 'error', kind: 'other', error: 'Backup failed unexpectedly. Your data on this device is safe.' }); return { ok: false, kind: 'other' };
        } finally { running = null; }
      })();
      return running;
    }

    // ── user actions ──
    function decline() { var s = st(); s.declined = true; save(s); emit({ state: 'off' }); return { ok: true }; }
    function enable(opts) { var s = st(); s.enabled = true; s.declined = false; s.paused = null; s.consentAt = new Date(now()).toISOString(); if (opts && typeof opts.names === 'boolean') s.names = opts.names;
      if (s.epoch == null || (opts && opts.fresh)) { s.bases = {}; s.cursor = 0; s.epoch = null; }
      save(s); emit({ state: 'idle', pending: pending() }); return syncNow(); }
    function disable() { var s = st(); s.enabled = false; save(s); emit({ state: 'off' }); return { ok: true }; }
    function setNames(on) { var s = st(); s.names = !!on; save(s); emit({ pending: pending() }); return { ok: true }; }
    /** "Delete my cloud data": erases the cloud copy, keeps everything on this device, turns backup off. */
    async function wipeCloud() {
      var r = await tr.wipe(); if (!r.ok) return fail(r);
      var s = st(); s.enabled = false; s.bases = {}; s.cursor = 0; s.epoch = null; s.paused = null; s.lastSyncAt = null; save(s);
      emit({ state: 'off', lastSyncAt: null, pending: 0, error: null }); return { ok: true };
    }
    /** Put a local version that lost a conflict back as a NEW copy (never overwrites anything). */
    function restoreConflict(cid) {
      var list = store.getConflicts(), c = list.find(function (x) { return x.cid === cid; }); if (!c) return { ok: false };
      if (c.local && c.kind === 'team') { var t = clone(c.local); t.id = newId('t'); t.name = String(t.name || 'Team') + ' (my version)'; var ts = store.getTeams(); ts.push(t); var r = store.setTeams(ts); if (!r.ok) return r; }
      else if (c.local && c.kind === 'match') { var m = clone(c.local); m.id = newId('m'); var h = store.getHistory(); h.unshift(m); var r2 = store.setHistory(h); if (!r2.ok) return r2; }
      store.setConflicts(list.filter(function (x) { return x.cid !== cid; })); emit({ conflicts: store.getConflicts().length });
      if (o.onLocalChange) o.onLocalChange({ teams: c.kind === 'team', matches: c.kind === 'match' });
      return { ok: true };
    }
    function dismissConflict(cid) { store.setConflicts(store.getConflicts().filter(function (x) { return x.cid !== cid; })); emit({ conflicts: store.getConflicts().length }); return { ok: true }; }
    function refreshStatus() { var s = st(); emit({ state: !s.enabled ? 'off' : s.paused ? 'epoch' : status.state === 'syncing' ? 'syncing' : (status.state === 'off' ? 'idle' : status.state), lastSyncAt: s.lastSyncAt, pending: s.enabled ? pending() : 0, conflicts: store.getConflicts().length }); return Object.assign({}, status); }

    return { syncNow: syncNow, decline: decline, enable: enable, disable: disable, setNames: setNames, wipeCloud: wipeCloud, restoreConflict: restoreConflict, dismissConflict: dismissConflict,
      status: function () { return Object.assign({}, status); }, refreshStatus: refreshStatus, state: st, isRunning: function () { return !!running; }, pendingCount: pending };
  }
  return { create: create, stripNames: stripNames, pickSettings: pickSettings, canon: canon, hash: hash, SETTING_KEYS: SETTING_KEYS };
});
