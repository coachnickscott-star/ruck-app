'use strict';
// Devices = independent local stores sharing one REAL Postgres (PGlite) through the real SQL functions.
const storage = require('../www/js/storage.js');
const sync = require('../www/js/sync.js');
const online = require('../www/js/online.js');
const { makeDb, put, del, A, B } = require('./sqlhelper');

function fakeLS() {
  const m = new Map();
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: k => { m.delete(k); }, get length() { return m.size; }, key: i => Array.from(m.keys())[i] ?? null, _m: m };
}
/** Maps a Postgres error to the same {kind} the real online.js would report. */
function mapErr(e) { const c = online.classify({ code: e.code || (/permission denied/.test(e.message) ? '42501' : ''), message: e.message }, { isOffline: () => false }); return { ok: false, kind: c.kind, error: c.error, retryable: c.retryable }; }
function dbTransport(d, user, ctl) {
  ctl = ctl || {};
  const guard = async fn => { if (ctl.down) return { ok: false, kind: 'unreachable', error: 'offline', retryable: true }; if (ctl.fail) return ctl.fail; try { return await fn(); } catch (e) { return mapErr(e); } };
  return {
    pull: (after, limit) => guard(async () => { if (ctl.onPull) await ctl.onPull(); const r = await d.pull(user, after, limit); return { ok: true, epoch: r.epoch, seq: r.seq, more: r.more, rows: r.rows }; }),
    push: (records, epoch) => guard(async () => { ctl.pushes = (ctl.pushes || 0) + 1; ctl.lastPush = records; if (ctl.onPush) await ctl.onPush(records); const r = await d.push(user, records, epoch); return Object.assign({ ok: true }, r); }),
    wipe: () => guard(async () => { const r = await d.wipe(user); return { ok: true, epoch: r.epoch }; })
  };
}
function device(d, user, o) {
  o = o || {};
  const ls = o.ls || fakeLS(), store = storage.createStore(ls), ctl = o.ctl || {};
  store.setScope(user);
  let busy = false, status = null, local = [];
  const eng = sync.create({ store, transport: dbTransport(d, user, ctl), now: () => (o.now ? o.now() : Date.now()), isBusy: () => busy || !!ctl.busy, onStatus: s => { status = s; }, onLocalChange: c => local.push(c) });
  return { store, eng, ctl, ls, status: () => status, local, team: (id, name, squad) => ({ id, name, league: '', squad: squad || [{ num: 1, name: 'Ann Junior' }], kickers: [] }),
    addTeam(t) { const ts = store.getTeams(); ts.push(t); return store.setTeams(ts); }, editTeam(id, fn) { const ts = store.getTeams(); const t = ts.find(x => x.id === id); fn(t); return store.setTeams(ts); },
    delTeam(id) { return store.setTeams(store.getTeams().filter(t => t.id !== id)); },
    match(id, extra) { return Object.assign({ v: 3, id, savedAt: '2026-12-01T10:00:00Z', myTeam: 'Reds', opp: 'Blues', scFor: 5, scAg: 0, evs: [{ id: 'e' + id, type: 'try', side: 'for', ts: 60000, scorer: 7, scorerName: 'Bob Junior' }], mySquad: [{ num: 7, name: 'Bob Junior' }] }, extra || {}); } };
}
module.exports = { makeDb, device, fakeLS, put, del, A, B, storage, sync };
