/* RugbyCoach.AI — native capabilities (screen wake, haptics, yellow-card expiry notifications).
 *
 * Everything here is OPTIONAL and fails soft: in a browser, or if a plugin is missing, calls quietly do nothing
 * (the Web Wake Lock / navigator.vibrate are used as fallbacks where they exist). The page does not bundle
 * Capacitor's JS runtime, so plugins are reached through `Capacitor.Plugins.<Name>`.
 *
 * Notifications: iOS cannot run JavaScript while the phone is locked, so a yellow card that expires while the
 * device is locked can only be announced by a *scheduled local notification*. `syncCardAlerts` is therefore
 * IDEMPOTENT and is called after every change that can move an expiry (start / pause / resume / half-time /
 * full-time / card added or removed / clock corrected / recovery): it cancels every notification this app
 * scheduled and re-schedules one per live card, only while the clock is running. Calls are serialised so two
 * quick changes can never interleave and leave a stale notification behind.
 *
 * Permission is never requested here unless `requestAlertPermission` is called, which the UI only does after
 * the user has read an explanation and chosen to turn the feature on.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.RC = root.RC || {}; root.RC.native = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /** Notification ids owned by this app live in [BASE, BASE+RANGE). */
  var ID_BASE = 7000000, ID_RANGE = 100000;
  var CHANNEL = 'yellow-cards';

  function create(opts) {
    opts = opts || {};
    var getRoot = opts.getRoot || function () { return typeof window !== 'undefined' ? window : {}; };
    var chain = Promise.resolve();       // serialises every notification mutation
    var wl = null;                       // Web Wake Lock sentinel (fallback)
    var wantAwake = false;
    var state = { haptics: true, keepAwake: true };
    var log = opts.log || function () {};

    function plugins() { var w = getRoot(); return (w.Capacitor && w.Capacitor.Plugins) || {}; }
    function plugin(name) { return plugins()[name] || null; }
    function nav() { var w = getRoot(); return w.navigator || {}; }
    function configure(o) { if (o && typeof o.haptics === 'boolean') state.haptics = o.haptics; if (o && typeof o.keepAwake === 'boolean') state.keepAwake = o.keepAwake; }
    function enqueue(fn) { chain = chain.then(fn).catch(function (e) { log('native op failed', e); }); return chain; }

    // ───────── wake lock ─────────
    /** Keep the screen on. Safe to call repeatedly. Returns a promise that never rejects. */
    function keepAwake() {
      wantAwake = true;
      if (!state.keepAwake) return Promise.resolve(false);
      var P = plugin('KeepAwake');
      if (P && P.keepAwake) { return Promise.resolve().then(function () { return P.keepAwake(); }).then(function () { return true; }, function () { return false; }); }
      var n = nav();
      if (!n.wakeLock || wl) return Promise.resolve(!!wl);
      return n.wakeLock.request('screen').then(function (s) { wl = s; s.addEventListener('release', function () { if (wl === s) wl = null; }); return true; }, function () { wl = null; return false; });
    }
    /** Release the wake lock (match paused is still "active tracking", so callers release only when the match screen is left or the match ends). */
    function allowSleep() {
      wantAwake = false;
      var P = plugin('KeepAwake'), out = [];
      // calls are made synchronously so the lock is released the instant the match ends
      try { if (P && P.allowSleep) out.push(Promise.resolve(P.allowSleep()).catch(function () {})); } catch (e) { /* ignore */ }
      if (wl) { var s = wl; wl = null; try { out.push(Promise.resolve(s.release()).catch(function () {})); } catch (e) { /* ignore */ } }
      return Promise.all(out).then(function () { return true; });
    }
    function isAwake() { return wantAwake; }

    // ───────── haptics ─────────
    function buzz(kind) {
      if (!state.haptics) return false;
      var H = plugin('Haptics');
      try {
        if (H) {
          // fire-and-forget; haptics must never delay or break scoring
          var p;
          if (kind === 'success') p = H.notification && H.notification({ type: 'SUCCESS' });
          else if (kind === 'warning') p = H.notification && H.notification({ type: 'WARNING' });
          else if (kind === 'reminder') p = H.vibrate ? H.vibrate({ duration: 500 }) : H.notification && H.notification({ type: 'WARNING' });
          else if (kind === 'heavy') p = H.impact && H.impact({ style: 'HEAVY' });
          else if (kind === 'medium') p = H.impact && H.impact({ style: 'MEDIUM' });
          else p = H.impact && H.impact({ style: 'LIGHT' });
          if (p && p.catch) p.catch(function () {});
          return true;
        }
        var n = nav();
        if (n.vibrate) { n.vibrate(kind === 'reminder' ? 500 : kind === 'warning' ? [120, 80, 120] : kind === 'success' ? 25 : 12); return true; }
      } catch (e) { /* optional */ }
      return false;
    }
    // ───────── escalating conversion reminders ─────────
    // Foreground only: iOS never runs JavaScript or Core Haptics while the phone is locked or the app is in the background.
    // Preferred path is the app's own Touchline plugin (Core Haptics: a real sustained 'continuous' event, with a
    // system-vibration fallback). Without it the Capacitor Haptics plugin / navigator.vibrate approximate the pattern.
    var PATTERNS = {
      pulse:   { steps: [[0, 'heavy']],                                   web: [300] },
      double:  { steps: [[0, 'heavy'], [220, 'heavy']],                    web: [200, 100, 200] },
      urgent:  { steps: [[0, 'heavy'], [140, 'heavy'], [280, 'heavy']],    web: [150, 80, 150, 80, 300] },
      final:   { steps: [[0, 'vibrate500']],                               web: [500] },
      reminder:{ steps: [[0, 'vibrate500']],                               web: [500] },   // the earlier every-10-seconds comparison pattern
      confirm: { steps: [[0, 'success']],                                  web: [25] }
    };
    function pattern(kind) {
      if (!state.haptics) return false;
      var spec = PATTERNS[kind]; if (!spec) return buzz('reminder');
      var T = plugin('Touchline');
      try {
        if (T && T.haptic) { var p = T.haptic({ pattern: kind }); if (p && p.catch) p.catch(function () { /* optional */ }); return true; }
        var H = plugin('Haptics');
        if (H) {
          var fire = function (kind) { if (!state.haptics) return; var q = kind === 'heavy' ? H.impact && H.impact({ style: 'HEAVY' }) : kind === 'success' ? H.notification && H.notification({ type: 'SUCCESS' }) : H.vibrate && H.vibrate({ duration: 500 }); if (q && q.catch) q.catch(function () {}); };
          spec.steps.forEach(function (st) { if (st[0] === 0) fire(st[1]); else setTimeout(function () { fire(st[1]); }, st[0]); });
          return true;
        }
        var n = nav(); if (n.vibrate) { n.vibrate(spec.web); return true; }
      } catch (e) { /* optional */ }
      return false;
    }
    var haptic = {
      light: function () { return buzz('light'); },        // clock start/stop, taps on controls
      success: function () { return buzz('success'); },    // a score was recorded
      warning: function () { return buzz('warning'); },    // a yellow card expired
      medium: function () { return buzz('medium'); },
      heavy: function () { return buzz('heavy'); },
      reminder: function () { return buzz('reminder'); },
      pattern: pattern
    };

    // ───────── notifications ─────────
    function supportsAlerts() { var LN = plugin('LocalNotifications'); return !!(LN && LN.schedule); }
    /** Current permission WITHOUT prompting: 'granted' | 'denied' | 'prompt' | 'unsupported'. */
    function alertPermission() {
      var LN = plugin('LocalNotifications'); if (!LN || !LN.checkPermissions) return Promise.resolve('unsupported');
      return Promise.resolve().then(function () { return LN.checkPermissions(); }).then(function (r) { return normPerm(r && r.display); }, function () { return 'unsupported'; });
    }
    /** Shows the system permission prompt. Call ONLY after the user chose to enable the feature. */
    function requestAlertPermission() {
      var LN = plugin('LocalNotifications'); if (!LN || !LN.requestPermissions) return Promise.resolve('unsupported');
      return Promise.resolve().then(function () { return LN.requestPermissions(); }).then(function (r) { return normPerm(r && r.display); }, function () { return 'denied'; });
    }
    function normPerm(d) { return d === 'granted' ? 'granted' : d === 'denied' ? 'denied' : d ? 'prompt' : 'unsupported'; }

    function ours(n) { return n && n.id >= ID_BASE && n.id < ID_BASE + ID_RANGE; }
    function cancelOurs(LN) {
      return Promise.resolve(LN.getPending()).then(function (p) {
        var ids = ((p && p.notifications) || []).filter(ours).map(function (n) { return { id: n.id }; });
        return ids.length ? LN.cancel({ notifications: ids }) : null;
      });
    }
    function cardName(c, sideName) { return (c.playerName || 'Player') + ' (' + sideName(c.side) + ')'; }

    /**
     * Make the OS's pending notifications match the match state.
     *  enabled: the user's setting ('on'); when false everything of ours is cancelled and nothing scheduled.
     *  match:   the engine state (or null).  E: engine module.  Only schedules while the clock is running, because
     *           cards expire on PLAYING time: paused / half-time / full-time cards never expire by wall clock.
     * Never prompts for permission; if permission is not already granted nothing is scheduled.
     * Resolves to {scheduled:n, cancelled:true} (for tests / diagnostics).
     */
    function syncCardAlerts(match, E, enabled, now, sideName) {
      return enqueue(function () {
        var LN = plugin('LocalNotifications'); if (!LN || !LN.schedule) return { scheduled: 0, unsupported: true };
        return cancelOurs(LN).then(function () {
          if (!enabled || !match || match.phase !== 'running') return { scheduled: 0 };
          var live = (match.cards || []).filter(function (c) { return !c.expired; });
          if (!live.length) return { scheduled: 0 };
          return alertPermission().then(function (perm) {
            if (perm !== 'granted') return { scheduled: 0, permission: perm };
            var items = live.map(function (c, i) {
              var at = new Date(now + Math.max(1000, E.cardRemainingMs(match, c, now)));
              return { id: ID_BASE + i, title: 'Yellow card over', body: cardName(c, sideName || function (s) { return s; }) + ' can return', schedule: { at: at, allowWhileIdle: true }, channelId: CHANNEL, extra: { cardId: c.id } };
            });
            return Promise.resolve(LN.schedule({ notifications: items })).then(function () { return { scheduled: items.length }; });
          });
        });
      });
    }
    /** Cancel everything this app scheduled (match left / discarded / completed / sign-out). */
    function cancelCardAlerts() {
      return enqueue(function () { var LN = plugin('LocalNotifications'); if (!LN || !LN.getPending) return null; return cancelOurs(LN); });
    }
    /** Android 8+ needs a channel; harmless elsewhere. */
    function ensureChannel() {
      var LN = plugin('LocalNotifications'); if (!LN || !LN.createChannel) return Promise.resolve();
      return Promise.resolve().then(function () { return LN.createChannel({ id: CHANNEL, name: 'Yellow card alerts', description: 'Tells you when a yellow-carded player can return', importance: 4, visibility: 1, vibration: true }); }).catch(function () {});
    }

    return {
      configure: configure, plugin: plugin,
      keepAwake: keepAwake, allowSleep: allowSleep, isAwake: isAwake,
      haptic: haptic,
      supportsAlerts: supportsAlerts, alertPermission: alertPermission, requestAlertPermission: requestAlertPermission,
      syncCardAlerts: syncCardAlerts, cancelCardAlerts: cancelCardAlerts, ensureChannel: ensureChannel,
      flush: function () { return chain; }
    };
  }

  return { create: create, ID_BASE: ID_BASE, ID_RANGE: ID_RANGE, CHANNEL: CHANNEL };
});
