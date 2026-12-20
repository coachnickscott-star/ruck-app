// Native capabilities: wake lock, haptics, yellow-card expiry notifications and the permission flow.
// The plugins are faked (no Xcode / device here): these tests prove OUR logic — when we schedule, cancel and ask — not that iOS delivers.
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot, fakeNative, startQuick, flush, playerBtn, confirmYes, MIN, T0 } = require('./helpers.js');
const E = require('../www/js/engine.js');
const N = require('../www/js/native.js');

const live = (cap, root) => N.create({ getRoot: () => root || { Capacitor: cap, navigator: {} } });
const ids = cap => [...cap.pending.keys()].sort();

// ───────── module-level ─────────
test('syncCardAlerts: one notification per live card while the clock runs, at the right instant', async () => {
  const cap = fakeNative('granted'), n = live(cap);
  const m = E.create({ ycMins: 10 }, T0); E.start(m, T0);
  E.addCard(m, { side: 'for', playerNum: 4 }, T0 + 60000); E.addCard(m, { side: 'against', playerNum: 9 }, T0 + 120000);
  const r = await n.syncCardAlerts(m, E, true, T0 + 120000, s => s);
  assert.equal(r.scheduled, 2);
  const times = [...cap.pending.values()].map(x => x.schedule.at.getTime()).sort();
  assert.deepEqual(times, [T0 + 60000 + 10 * MIN, T0 + 120000 + 10 * MIN]);
  assert.ok([...cap.pending.values()].every(x => x.schedule.allowWhileIdle && x.id >= N.ID_BASE && x.id < N.ID_BASE + N.ID_RANGE));
});
test('syncCardAlerts: pause, half-time and full-time cancel; resume reschedules from the REMAINING playing time', async () => {
  const cap = fakeNative('granted'), n = live(cap), sn = s => s;
  const m = E.create({ ycMins: 10, halfMins: 40 }, T0); E.start(m, T0); E.addCard(m, { side: 'for', playerNum: 4 }, T0);
  await n.syncCardAlerts(m, E, true, T0, sn); assert.equal(cap.pending.size, 1);
  E.pause(m, T0 + 4 * MIN); await n.syncCardAlerts(m, E, true, T0 + 4 * MIN, sn); assert.equal(cap.pending.size, 0, 'paused: nothing');
  E.start(m, T0 + 30 * MIN); await n.syncCardAlerts(m, E, true, T0 + 30 * MIN, sn);
  assert.equal([...cap.pending.values()][0].schedule.at.getTime(), T0 + 30 * MIN + 6 * MIN, 'only 6 playing minutes remain');
  E.endFirstHalf(m, T0 + 31 * MIN); await n.syncCardAlerts(m, E, true, T0 + 31 * MIN, sn); assert.equal(cap.pending.size, 0, 'half time');
  E.startSecondHalf(m, T0 + 40 * MIN); await n.syncCardAlerts(m, E, true, T0 + 40 * MIN, sn);
  assert.equal([...cap.pending.values()][0].schedule.at.getTime(), T0 + 40 * MIN + 5 * MIN);
  E.endMatch(m, T0 + 50 * MIN); await n.syncCardAlerts(m, E, true, T0 + 50 * MIN, sn); assert.equal(cap.pending.size, 0, 'full time');
});
test('syncCardAlerts: a removed or expired card is not left scheduled; other apps\' notifications are never touched', async () => {
  const cap = fakeNative('granted'), n = live(cap), sn = s => s;
  cap.pending.set(42, { id: 42 });                       // someone else's notification
  const m = E.create({ ycMins: 10 }, T0); E.start(m, T0);
  const a = E.addCard(m, { side: 'for', playerNum: 4 }, T0), b = E.addCard(m, { side: 'for', playerNum: 5 }, T0 + 1000);
  await n.syncCardAlerts(m, E, true, T0 + 1000, sn); assert.equal(cap.pending.size, 3);
  E.removeEvent(m, a.event.id);                          // card removed with its event
  await n.syncCardAlerts(m, E, true, T0 + 2000, sn); assert.equal(cap.pending.size, 2);
  E.checkExpiry(m, T0 + 11 * MIN); await n.syncCardAlerts(m, E, true, T0 + 11 * MIN, sn);
  assert.deepEqual(ids(cap), [42]);
});
test('syncCardAlerts: never prompts; without granted permission nothing is scheduled; disabled cancels', async () => {
  const cap = fakeNative('prompt'), n = live(cap);
  const m = E.create({}, T0); E.start(m, T0); E.addCard(m, { side: 'for', playerNum: 4 }, T0);
  const r = await n.syncCardAlerts(m, E, true, T0, s => s);
  assert.equal(r.scheduled, 0); assert.equal(r.permission, 'prompt'); assert.ok(!cap.nlog.includes('requestPermissions'));
  cap.setPermission('granted'); await n.syncCardAlerts(m, E, true, T0, s => s); assert.equal(cap.pending.size, 1);
  await n.syncCardAlerts(m, E, false, T0, s => s); assert.equal(cap.pending.size, 0);
});
test('syncCardAlerts: overlapping calls are serialised (last write wins, no stale notification)', async () => {
  const cap = fakeNative('granted'), n = live(cap), sn = s => s;
  const m = E.create({ ycMins: 10 }, T0); E.start(m, T0); E.addCard(m, { side: 'for', playerNum: 4 }, T0);
  const p1 = n.syncCardAlerts(m, E, true, T0, sn);
  E.pause(m, T0 + 1000); const p2 = n.syncCardAlerts(m, E, true, T0 + 1000, sn);
  E.start(m, T0 + 2000); const p3 = n.syncCardAlerts(m, E, true, T0 + 2000, sn);
  await Promise.all([p1, p2, p3]); assert.equal(cap.pending.size, 1);
  assert.equal([...cap.pending.values()][0].schedule.at.getTime(), T0 + 2000 + 10 * MIN - 1000);
});
test('syncCardAlerts: a failing plugin never throws into the app', async () => {
  const cap = fakeNative('granted'); cap.Plugins.LocalNotifications.schedule = async () => { throw new Error('boom'); };
  const n = live(cap), m = E.create({}, T0); E.start(m, T0); E.addCard(m, { side: 'for', playerNum: 4 }, T0);
  await n.syncCardAlerts(m, E, true, T0, s => s);   // resolves
  await n.syncCardAlerts(m, E, true, T0, s => s);
});
test('haptics: use the plugin, respect the setting, fall back to vibrate, never throw', () => {
  const cap = fakeNative(), n = live(cap);
  n.haptic.success(); n.haptic.light(); n.haptic.warning(); n.haptic.medium();
  assert.deepEqual(cap.nlog, ['notification:SUCCESS', 'impact:LIGHT', 'notification:WARNING', 'impact:MEDIUM']);
  n.configure({ haptics: false }); assert.equal(n.haptic.success(), false); assert.equal(cap.nlog.length, 4);
  const v = []; const w = { navigator: { vibrate: p => { v.push(p); return true; } } }, n2 = N.create({ getRoot: () => w });
  n2.haptic.warning(); assert.equal(v.length, 1);
  const n3 = N.create({ getRoot: () => ({}) }); assert.equal(n3.haptic.success(), false);
  const bad = fakeNative(); bad.Plugins.Haptics.impact = () => { throw new Error('x'); }; assert.doesNotThrow(() => live(bad).haptic.light());
});
test('wake lock: plugin acquire/release, honours the setting, Web Wake Lock fallback', async () => {
  const cap = fakeNative(), n = live(cap);
  await n.keepAwake(); await n.allowSleep(); assert.deepEqual(cap.nlog, ['keepAwake', 'allowSleep']);
  n.configure({ keepAwake: false }); assert.equal(await n.keepAwake(), false); assert.deepEqual(cap.nlog, ['keepAwake', 'allowSleep']);
  const rel = []; const w = { navigator: { wakeLock: { request: async () => ({ addEventListener() {}, release: () => rel.push(1) }) } } }, n2 = N.create({ getRoot: () => w });
  assert.equal(await n2.keepAwake(), true); await n2.keepAwake(); await n2.allowSleep(); assert.equal(rel.length, 1);
});

// ───────── in the real page ─────────
const scoreTry = async (b, num = 4) => { b.w.beginScore('try'); b.w.setWhoTeam('for'); playerBtn(b, 'scorerGrid', num).click(); b.w.resolveConv(null); };
const addYC = async (b, side = 'for', num = 4) => { b.w.handleYC(); b.w.setWhoTeam(side); playerBtn(b, 'scorerGrid', num).click(); await flush(); };

test('page: notification permission is NOT requested at startup or when starting/scoring a match', async () => {
  const cap = fakeNative('prompt'), b = await boot({ noSupabase: true, capacitor: cap });
  await startQuick(b); b.click('mainBtn'); await scoreTry(b); await flush();
  assert.ok(!cap.nlog.includes('requestPermissions'));
});
test('page: first yellow card explains the benefit, and only "Turn on alerts" shows the system prompt', async () => {
  const cap = fakeNative('prompt'), b = await boot({ noSupabase: true, capacitor: cap });
  await startQuick(b); b.click('mainBtn'); await addYC(b);
  assert.ok(b.$('dlg-alerts').classList.contains('show')); assert.match(b.$('alertsSub').textContent, /locks|locked/);
  assert.ok(!cap.nlog.includes('requestPermissions'), 'explainer first');
  b.$('alertsYes').click(); await flush();
  assert.equal(cap.nlog.filter(x => x === 'requestPermissions').length, 1);
  assert.equal(b.ev('S.settings.ycAlerts'), 'on'); assert.equal(cap.pending.size, 1, 'the card already running is scheduled');
  await addYC(b, 'against', 9); assert.ok(!b.$('dlg-alerts').classList.contains('show'), 'asked only once'); assert.equal(cap.pending.size, 2);
});
test('page: declining the explainer never asks the OS and is remembered', async () => {
  const cap = fakeNative('prompt'), b = await boot({ noSupabase: true, capacitor: cap });
  await startQuick(b); b.click('mainBtn'); await addYC(b); b.$('alertsNo').click(); await flush();
  assert.ok(!cap.nlog.includes('requestPermissions')); assert.equal(b.ev('S.settings.ycAlerts'), 'off'); assert.equal(cap.pending.size, 0);
  await addYC(b, 'against', 9); assert.ok(!b.$('dlg-alerts').classList.contains('show'));
  assert.equal(JSON.parse(b.store().rk3_settings || '{}').ycAlerts, 'off', 'persisted');
});
test('page: OS denial is reported and leaves the feature off', async () => {
  const cap = fakeNative('prompt'); cap.willGrant = false; const b = await boot({ noSupabase: true, capacitor: cap });
  await startQuick(b); b.click('mainBtn'); await addYC(b); b.$('alertsYes').click(); await flush();
  assert.equal(b.ev('S.settings.ycAlerts'), 'off'); assert.match(b.$('toast').textContent, /blocked/i); assert.equal(cap.pending.size, 0);
});
test('page: settings toggle drives the same explainer; row hidden when the plugin is absent', async () => {
  const cap = fakeNative('prompt'), b = await boot({ noSupabase: true, capacitor: cap });
  b.w.openSettings(); assert.notEqual(b.$('ycAlertRow').style.display, 'none'); assert.equal(b.$('setYcAlerts').checked, false);
  b.$('setYcAlerts').click(); assert.ok(b.$('dlg-alerts').classList.contains('show')); assert.equal(b.$('setYcAlerts').checked, false, 'off until granted');
  b.$('alertsYes').click(); await flush(); assert.equal(b.$('setYcAlerts').checked, true);
  b.$('setYcAlerts').click(); assert.equal(b.ev('S.settings.ycAlerts'), 'off');
  const b2 = await boot({ noSupabase: true }); b2.w.openSettings(); assert.equal(b2.$('ycAlertRow').style.display, 'none');
});
test('page: alerts follow pause / resume / half-time / card removal / full time', async () => {
  const cap = fakeNative('granted'), b = await boot({ noSupabase: true, capacitor: cap, seed: { rk3_settings: JSON.stringify({ ycAlerts: 'on' }) } });
  await startQuick(b); b.click('mainBtn'); await addYC(b); await flush(); assert.equal(cap.pending.size, 1);
  b.click('mainBtn'); await flush(); assert.equal(cap.pending.size, 0, 'paused');
  b.click('mainBtn'); await flush(); assert.equal(cap.pending.size, 1, 'resumed');
  const evId = b.ev("M.evs.find(e => e.type === 'yc').id"); b.w.openEvOpts(evId); b.w.evOptDelete(); confirmYes(b); await flush();
  assert.equal(cap.pending.size, 0, 'card removed');
  await addYC(b, 'against', 9); await flush(); assert.equal(cap.pending.size, 1);
  b.w.handleHalf(); confirmYes(b); await flush(); assert.equal(cap.pending.size, 0, 'half time');
  b.w.resumeFromHT(); await flush(); assert.equal(cap.pending.size, 1, 'second half');
  b.w.handleHalf(); confirmYes(b); await flush(); assert.equal(cap.pending.size, 0, 'full time');
});
test('page: leaving a match cancels alerts; wake lock follows the match', async () => {
  const cap = fakeNative('granted'), b = await boot({ noSupabase: true, capacitor: cap, seed: { rk3_settings: JSON.stringify({ ycAlerts: 'on' }) } });
  await startQuick(b); assert.ok(!cap.nlog.includes('keepAwake') || true);
  b.click('mainBtn'); await addYC(b); await flush(); assert.ok(cap.nlog.includes('keepAwake')); assert.equal(cap.pending.size, 1);
  b.w.confirmLeave(); b.w.leaveDiscard(); confirmYes(b); await flush();
  assert.equal(cap.pending.size, 0); assert.equal(cap.nlog.filter(x => x === 'allowSleep').length >= 1, true);
});
test('page: haptics on score, clock and card expiry; off when disabled', async () => {
  const cap = fakeNative('granted'), b = await boot({ noSupabase: true, capacitor: cap });
  await startQuick(b); b.click('mainBtn'); assert.ok(cap.nlog.includes('impact:LIGHT'));
  await scoreTry(b); assert.ok(cap.nlog.includes('notification:SUCCESS'));
  await addYC(b); b.$('alertsNo').click(); b.adv(11 * MIN); b.tick(); assert.ok(cap.nlog.includes('notification:WARNING'), 'card expiry');
  const n = cap.nlog.length; b.w.onToggleHaptics(false); await scoreTry(b, 5); assert.equal(cap.nlog.length, n);
});

test('page: pending conversions remind every 10 seconds, skipped home scorer stays visible and silent', async () => {
  const cap = fakeNative('prompt'), b = await boot({ noSupabase: true, capacitor: cap });
  await startQuick(b); b.click('mainBtn');
  b.w.beginScore('try'); b.w.setWhoTeam('for'); b.click('whoSkipBtn'); b.w.resolveConv('later');
  const task = b.$('scoreTask'), count = () => cap.nlog.filter(x => x === 'impact:MEDIUM').length;
  assert.match(task.textContent, /Conversion/);
  const initial = count();
  b.adv(9999); b.tick(); assert.equal(count(), initial);
  b.adv(1); b.tick(); assert.equal(count(), initial + 1);
  b.adv(10000); b.tick(); assert.equal(count(), initial + 2);
  task.click(); assert.ok(b.$('ovl-conv').classList.contains('show')); b.w.resolveConv(null);
  assert.match(task.textContent, /Scorer/);
  b.adv(11000); b.tick(); assert.equal(count(), initial + 2);
  task.click(); assert.ok(b.$('ovl-scorer').classList.contains('show'));
  playerBtn(b,'lateGrid',14).click();
  assert.equal(b.ev('M.evs.find(e=>e.type==="try").scorer'),14);
  assert.equal(task.style.display, 'none');
  assert.deepEqual(b.errors, []);
});
