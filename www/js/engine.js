/* RugbyCoach.AI — match engine.
 *
 * Pure, DOM-free state machine. Every function takes the current time (`now`, epoch ms) as an
 * argument so tests can drive it with a fake clock and the UI can pass Date.now().
 *
 * Key design points
 *  - `playedMs` is CUMULATIVE PLAYING TIME (clock-running time across both halves). It is banked
 *    on pause / half-time / full-time and is never reset. The DISPLAYED clock is derived from it.
 *  - While running, only `runStartedAt` (wall clock) is needed; elapsed = playedMs + (now - runStartedAt).
 *    There are no intervals in here, so a suspended iOS app cannot "lose" time or double-count it.
 *  - Yellow cards expire on cumulative playing time, so half-time and pauses never consume card time.
 *  - The score is always DERIVED from the event list, so undo/correction can never desynchronise it.
 *  - Every mutating call can carry an `opId`; a repeated opId is ignored (rapid double taps).
 */
(function (root, factory) {
  var api = factory(typeof require === 'function' && typeof module === 'object' ? require('./util.js') : root.RC.util);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.RC = root.RC || {}; root.RC.engine = api; }
})(typeof self !== 'undefined' ? self : this, function (util) {
  'use strict';

  var SCHEMA = 2;
  var POINTS = { try: 5, conversion: 2, 'conversion-missed': 0, pengoal: 3, dropgoal: 3, penaltytry: 7, yc: 0, sys: 0 };
  var SIDES = { for: 1, against: 1 };
  var MAX_OPS = 60;
  var DUP_CARD_WINDOW_MS = 3000;
  /** If a running match was last seen longer ago than this, recovery asks the coach what to do. */
  var RECOVERY_GAP_MS = 15000;

  function normSide(s) { return s === 'ag' || s === 'away' || s === 'opp' ? 'against' : s === 'for' || s === 'home' ? 'for' : s; }

  function create(opts, now) {
    opts = opts || {};
    var halfMins = Math.max(1, Math.min(120, parseInt(opts.halfMins, 10) || 40));
    var ycMins = Math.max(1, Math.min(60, parseInt(opts.ycMins, 10) || 10));
    return {
      v: SCHEMA,
      id: opts.id || util.newId('m'),
      createdAt: now,
      myTeam: opts.myTeam || 'Home',
      opp: opts.opp || 'Away',
      halfMins: halfMins,
      dir: opts.dir === 'down' ? 'down' : 'up',
      ycMins: ycMins,
      kickoffTeam: opts.kickoffTeam === 'against' ? 'against' : 'for',
      mySquad: opts.mySquad || [], oppSquad: opts.oppSquad || [],
      myKickers: opts.myKickers || [], oppKickers: opts.oppKickers || [],
      recordOpp: !!opts.recordOpp,   // "Record opposition players": full scorer/kicker workflow for both teams (default off)
      phase: 'ready',            // ready | running | paused | halftime | fulltime
      half: 1,
      playedMs: 0,               // banked cumulative playing time
      runStartedAt: null,        // wall-clock ms when the clock last started running
      halfStartPlayedMs: 0,      // playedMs at the start of the current half
      firstHalfPlayedMs: null,   // actual length of 1st half, recorded at half-time
      lastSeenAt: now,           // heartbeat, refreshed by touch()
      evs: [], cards: [], ops: [],
      adjustments: [],           // manual clock corrections / recovery choices (audit trail)
      endedAt: null, savedToHistory: false
    };
  }

  // ───────────────────────── clock ─────────────────────────
  function played(s, now) {
    var extra = (s.phase === 'running' && s.runStartedAt != null) ? Math.max(0, now - s.runStartedAt) : 0;
    return s.playedMs + extra;
  }
  function halfElapsed(s, now) { return Math.max(0, played(s, now) - s.halfStartPlayedMs); }
  /** Canonical match minute (always counts up across both halves; 2nd half starts at halfMins). */
  function matchMs(s, now) { return (s.half === 2 ? s.halfMins * 60000 : 0) + halfElapsed(s, now); }
  /** What the big clock shows. Count-down may be negative (overtime). */
  function displayMs(s, now) {
    return s.dir === 'down' ? s.halfMins * 60000 - halfElapsed(s, now) : matchMs(s, now);
  }
  function isOvertime(s, now) { return halfElapsed(s, now) > s.halfMins * 60000; }
  function isRunning(s) { return s.phase === 'running'; }

  function bank(s, now) {
    if (s.phase === 'running' && s.runStartedAt != null) s.playedMs += Math.max(0, now - s.runStartedAt);
    s.runStartedAt = null;
  }
  function touch(s, now) { if (now >= s.lastSeenAt) s.lastSeenAt = now; return s; }

  /**
   * Call on every UI tick / foreground event. Detects the device clock moving BACKWARDS while
   * running (which would otherwise freeze or corrupt the clock). The wall-clock baseline is
   * re-anchored so no playing time is lost; the incident is recorded in `adjustments`.
   */
  function tick(s, now) {
    var info = { clockWentBackwards: false, newlyExpired: [] };
    if (s.phase === 'running') {
      if (now < s.lastSeenAt - 1500) {
        // bank playing time up to the last moment we knew about, then re-anchor to the new "now"
        if (s.runStartedAt != null) s.playedMs += Math.max(0, s.lastSeenAt - s.runStartedAt);
        s.runStartedAt = now;
        s.adjustments.push({ at: now, type: 'clock-went-backwards', byMs: s.lastSeenAt - now });
        info.clockWentBackwards = true;
      }
      s.lastSeenAt = now;
      info.newlyExpired = checkExpiry(s, now);
    }
    return info;
  }

  function sys(s, txt, now) {
    var e = { id: util.newId('e'), type: 'sys', txt: txt, ts: matchMs(s, now), played: played(s, now), half: s.half, at: now, pts: 0 };
    s.evs.push(e); return e;
  }
  function teamName(s, side) { return side === 'for' ? s.myTeam : s.opp; }

  /** Start or resume the clock. Idempotent (a second call while running does nothing). */
  function start(s, now) {
    if (s.phase === 'running') return { ok: true, noop: true };
    if (s.phase !== 'ready' && s.phase !== 'paused') return { ok: false, reason: 'not-startable' };
    var first = s.phase === 'ready' && s.half === 1 && !s.evs.some(function (e) { return e.kickoff === 1; });
    s.phase = 'running'; s.runStartedAt = now; s.lastSeenAt = now;
    if (first) { var e = sys(s, teamName(s, s.kickoffTeam) + ' kicked off', now); e.kickoff = 1; }
    return { ok: true };
  }
  function pause(s, now) {
    if (s.phase !== 'running') return { ok: true, noop: true };
    bank(s, now); s.phase = 'paused'; s.lastSeenAt = now;
    checkExpiry(s, now);
    return { ok: true };
  }
  /** End of first half. Allowed from running or paused. */
  function endFirstHalf(s, now) {
    if (s.half !== 1 || (s.phase !== 'running' && s.phase !== 'paused')) return { ok: false, reason: 'bad-phase' };
    checkExpiry(s, now); bank(s, now);
    s.phase = 'halftime'; s.firstHalfPlayedMs = s.playedMs - s.halfStartPlayedMs; s.lastSeenAt = now;
    sys(s, 'Half time', now);
    return { ok: true };
  }
  function startSecondHalf(s, now) {
    if (s.phase !== 'halftime') return { ok: s.half === 2 && s.phase === 'running', noop: true };
    s.half = 2; s.halfStartPlayedMs = s.playedMs; s.phase = 'running'; s.runStartedAt = now; s.lastSeenAt = now;
    var ko = s.kickoffTeam === 'for' ? 'against' : 'for';
    var e = sys(s, teamName(s, ko) + ' kicked off 2nd half', now); e.kickoff = 2;
    return { ok: true };
  }
  /** Full time (normal) or early completion (from any phase, including half-time). Idempotent. */
  function endMatch(s, now) {
    if (s.phase === 'fulltime') return { ok: true, noop: true };
    checkExpiry(s, now); bank(s, now);
    var early = s.half === 1;
    s.phase = 'fulltime'; s.endedAt = now; s.lastSeenAt = now;
    sys(s, early ? 'Match ended early' : 'Full time', now);
    return { ok: true, early: early };
  }

  /** Coach-entered correction of the DISPLAYED clock. Preserves cards (they follow playing time). */
  function setDisplayClock(s, targetDisplayMs, now) {
    if (s.phase === 'fulltime') return { ok: false };
    var cur = displayMs(s, now);
    var deltaPlayed = s.dir === 'down' ? (cur - targetDisplayMs) : (targetDisplayMs - cur);
    var wasRunning = s.phase === 'running';
    bank(s, now);
    var before = s.playedMs;
    s.playedMs = Math.max(s.halfStartPlayedMs, s.playedMs + deltaPlayed);
    var shift = s.playedMs - before;
    // The 60-second conversion window is measured in playing time: a clock correction must neither expire nor extend a conversion that is still pending.
    if (shift) s.evs.forEach(function (e) { if (e.type === 'try' && e.conv === 'pending' && e.played != null) e.played += shift; });
    if (wasRunning) s.runStartedAt = now;
    s.adjustments.push({ at: now, type: 'manual-clock', deltaMs: deltaPlayed });
    return { ok: true, deltaMs: deltaPlayed };
  }

  // ───────────────────────── events & score ─────────────────────────
  function seenOp(s, opId) { return !!opId && s.ops.indexOf(opId) >= 0; }
  function rememberOp(s, opId) { if (!opId) return; s.ops.push(opId); if (s.ops.length > MAX_OPS) s.ops.shift(); }
  function nameFor(s, side, num) {
    if (!num) return '';
    var sq = side === 'for' ? s.mySquad : s.oppSquad;
    var p = (sq || []).find(function (x) { return x.num === num; });
    return p ? p.name : '';
  }
  function live(s) { return s.phase === 'running' || s.phase === 'paused' || s.phase === 'ready'; }

  function push(s, ev, now) {
    ev.id = ev.id || util.newId('e');
    ev.ts = matchMs(s, now); ev.played = played(s, now); ev.half = s.half; ev.at = now;
    ev.pts = POINTS[ev.type] || 0;
    delete s.insertedScoreId;
    s.evs.push(ev); return ev;
  }

  /** Record a try immediately. Conversion starts as 'pending' and is resolved separately. */
  function recordTry(s, o, now, opId) {
    if (seenOp(s, opId)) return { ok: true, duplicate: true };
    var side = normSide(o.side); if (!SIDES[side]) return { ok: false, reason: 'bad-side' };
    if (s.phase === 'fulltime') return { ok: false, reason: 'match-over' };
    rememberOp(s, opId);
    var ev = push(s, { type: 'try', side: side, scorer: o.scorer || null, scorerName: nameFor(s, side, o.scorer), conv: 'pending' }, now);
    return { ok: true, event: ev };
  }
  /**
   * Resolve (or correct) the conversion for a try. outcome: 'made' | 'missed' | 'none' | 'pending'.
   * Any earlier conversion event for the same try is replaced, so this is also the correction path.
   */
  function resolveConversion(s, tryId, outcome, kicker, now, opId) {
    if (seenOp(s, opId)) return { ok: true, duplicate: true };
    var t = s.evs.find(function (e) { return e.id === tryId && e.type === 'try'; });
    if (!t) return { ok: false, reason: 'no-try' };
    rememberOp(s, opId);
    var idx = s.evs.findIndex(function (e) { return e.forTry === tryId; });
    if (idx >= 0) s.evs.splice(idx, 1);
    delete s.insertedScoreId;
    t.conv = outcome;
    if (outcome === 'made' || outcome === 'missed') {
      var ev = { type: outcome === 'made' ? 'conversion' : 'conversion-missed', side: t.side, kicker: kicker || null, kickerName: nameFor(s, t.side, kicker), forTry: tryId,
        id: util.newId('e'), ts: t.ts, played: t.played, half: t.half, at: now, pts: POINTS[outcome === 'made' ? 'conversion' : 'conversion-missed'] };
      s.evs.splice(s.evs.indexOf(t) + 1, 0, ev); // keep the conversion directly after its try
    }
    return { ok: true };
  }
  function recordKick(s, o, now, opId) {
    if (seenOp(s, opId)) return { ok: true, duplicate: true };
    if (o.type !== 'pengoal' && o.type !== 'dropgoal') return { ok: false, reason: 'bad-type' };
    var side = normSide(o.side); if (!SIDES[side]) return { ok: false, reason: 'bad-side' };
    if (s.phase === 'fulltime') return { ok: false, reason: 'match-over' };
    rememberOp(s, opId);
    return { ok: true, event: push(s, { type: o.type, side: side, kicker: o.kicker || null, kickerName: nameFor(s, side, o.kicker) }, now) };
  }
  function recordPenaltyTry(s, o, now, opId) {
    if (seenOp(s, opId)) return { ok: true, duplicate: true };
    var side = normSide(o.side); if (!SIDES[side]) return { ok: false, reason: 'bad-side' };
    if (s.phase === 'fulltime') return { ok: false, reason: 'match-over' };
    rememberOp(s, opId);
    return { ok: true, event: push(s, { type: 'penaltytry', side: side }, now) };
  }

  function score(s) {
    var r = { for: 0, against: 0 };
    s.evs.forEach(function (e) { if (e.pts && r[e.side] !== undefined) r[e.side] += e.pts; });
    return r;
  }

  /** Remove one event (and what depends on it). Used by undo and by timeline correction. */
  function removeEvent(s, id) {
    var i = s.evs.findIndex(function (e) { return e.id === id; });
    if (i < 0) return { ok: false, reason: 'not-found' };
    var ev = s.evs[i], removed = [ev];
    if (ev.type === 'sys') return { ok: false, reason: 'system-event' };
    if (ev.type === 'try') {
      s.evs = s.evs.filter(function (e) { if (e.forTry === id) { removed.push(e); return false; } return true; });
    }
    if (ev.forTry) {
      var t = s.evs.find(function (e) { return e.id === ev.forTry; });
      if (t) { t.conv = 'pending'; delete t.kickerPending; }
    }
    if (ev.type === 'yc') s.cards = s.cards.filter(function (c) { return c.evId !== id; });
    s.evs = s.evs.filter(function (e) { return e.id !== id; });
    return { ok: true, removed: removed };
  }
  // ───────────────────────── editing ─────────────────────────
  var SCORING_TYPES = { try: 1, pengoal: 1, dropgoal: 1, penaltytry: 1 };
  /** The half an edited timestamp belongs to. Stoppage time in the 1st half legitimately overlaps the start of the 2nd on the canonical minute scale, so inside the overlap the event keeps its half. */
  function halfForTs(s, ev, ts) {
    if (s.half === 1) return 1;
    var B = s.halfMins * 60000, fh = Math.max(B, s.firstHalfPlayedMs || B);
    if (ts < B) return 1;
    if (ts > fh) return 2;
    return ev.half || 2;
  }
  function currentPlayer(ev) { return ev.type === 'try' ? (ev.scorer || null) : ev.type === 'yc' ? null : (ev.kicker || null); }
  function stampEvent(ev, ts, half) {
    ev.played = Math.max(0, (ev.played || 0) + (ts - ev.ts)); ev.ts = ts; ev.half = half;
  }
  /**
   * Correct a recorded event. Everything is validated BEFORE anything is changed, so a rejected edit leaves the match untouched.
   * The score, statistics and timeline are all derived from the event list, so they cannot drift after an edit.
   *
   *  patch.side    'for' | 'against'            (a try's conversion moves with it)
   *  patch.type    'try' | 'pengoal' | 'dropgoal' | 'penaltytry'    (yellow cards cannot change type)
   *  patch.player  shirt number | null          (the scorer of a try, the kicker of a penalty/drop goal, the carded player)
   *  patch.ts      match time in ms             (not for yellow cards: their countdown is anchored to playing time)
   *  patch.conv    'made' | 'missed' | 'none' | 'pending'   (tries only)
   *  patch.kicker  shirt number | null          (who took the conversion)
   * Omitted fields are unchanged. Changing the team clears the player (squads differ) unless a player is supplied.
   * Conversion events cannot be edited directly: edit their try (reason 'edit-the-try').
   */
  function editEvent(s, id, patch, now) {
    patch = patch || {};
    var i = s.evs.findIndex(function (e) { return e.id === id; });
    if (i < 0) return { ok: false, reason: 'not-found' };
    var ev = s.evs[i];
    if (ev.type === 'sys') return { ok: false, reason: 'system-event' };
    if (ev.forTry) return { ok: false, reason: 'edit-the-try' };
    var has = function (k) { return Object.prototype.hasOwnProperty.call(patch, k); };

    var side = has('side') ? normSide(patch.side) : ev.side;
    if (!SIDES[side]) return { ok: false, reason: 'bad-side' };
    var sideChanged = side !== ev.side;

    if (ev.type === 'yc') {
      if (has('type') && patch.type !== 'yc') return { ok: false, reason: 'bad-type' };
      if (has('ts') && Math.round(patch.ts) !== ev.ts) return { ok: false, reason: 'yc-time' };
      var ynum = has('player') ? (patch.player || null) : (sideChanged ? null : ((s.cards.find(function (c) { return c.evId === id; }) || {}).playerNum || null));
      var card = s.cards.find(function (c) { return c.evId === id; });
      var nm = nameFor(s, side, ynum), label = nm ? nm + ' (#' + ynum + ')' : (ynum ? '#' + ynum : '');
      ev.side = side; ev.label = label ? 'Yellow card — ' + label : 'Yellow card'; ev.editedAt = now;
      if (card) { card.side = side; card.playerNum = ynum; card.playerName = label; }
      return { ok: true, event: ev };
    }

    var type = has('type') ? patch.type : ev.type;
    if (!SCORING_TYPES[type]) return { ok: false, reason: 'bad-type' };
    var ts = has('ts') ? Math.round(+patch.ts) : ev.ts;
    if (!isFinite(ts) || ts < 0) return { ok: false, reason: 'bad-time' };
    if (ts !== ev.ts && ts > matchMs(s, now) + 1000) return { ok: false, reason: 'future-time' };
    var player = has('player') ? (patch.player || null) : (sideChanged ? null : currentPlayer(ev));
    var child = s.evs.find(function (e) { return e.forTry === id; });
    var prevConv = ev.type === 'try' ? (child ? (child.type === 'conversion' ? 'made' : 'missed') : (ev.conv || 'pending')) : 'pending';
    var conv = has('conv') ? patch.conv : prevConv;
    if (type === 'try' && ['made', 'missed', 'none', 'pending'].indexOf(conv) < 0) return { ok: false, reason: 'bad-conv' };
    var kicker = has('kicker') ? (patch.kicker || null) : (child && !sideChanged ? child.kicker || null : null);

    // ── validated: mutate ──
    var half = ts !== ev.ts ? halfForTs(s, ev, ts) : ev.half;
    if (child) s.evs.splice(s.evs.indexOf(child), 1);
    ['scorer', 'scorerName', 'kicker', 'kickerName', 'conv'].forEach(function (k) { delete ev[k]; });
    if (type !== 'try' || has('conv') || sideChanged) delete ev.kickerPending;
    ev.type = type; ev.side = side; ev.pts = POINTS[type] || 0; ev.editedAt = now;
    if (type === 'try') { ev.scorer = player; ev.scorerName = nameFor(s, side, player); ev.conv = conv; }
    else if (type === 'pengoal' || type === 'dropgoal') { ev.kicker = player; ev.kickerName = nameFor(s, side, player); }
    stampEvent(ev, ts, half);
    if (type === 'try' && (conv === 'made' || conv === 'missed')) {
      var ct = conv === 'made' ? 'conversion' : 'conversion-missed';
      var c = { type: ct, side: side, kicker: kicker, kickerName: nameFor(s, side, kicker), forTry: id, id: child ? child.id : util.newId('e'),
        ts: ev.ts, played: ev.played, half: ev.half, at: child ? child.at : now, pts: POINTS[ct], editedAt: now };
      s.evs.splice(s.evs.indexOf(ev) + 1, 0, c);
    }
    // keep the timeline in match order; the sort is stable so a try stays directly before its conversion
    var order = s.evs.map(function (e, k) { return { e: e, k: k }; });
    order.sort(function (a, b) { return (a.e.half || 1) - (b.e.half || 1) || a.e.ts - b.e.ts || a.k - b.k; });
    s.evs = order.map(function (o) { return o.e; });
    return { ok: true, event: ev };
  }

  // Insert via the existing validated edit path. Never change the match clock.
  function addScoreAt(s, patch, now, opId) {
    if (seenOp(s, opId)) return { ok:true, duplicate:true };
    if (!patch || !['running','paused','halftime','fulltime'].includes(s.phase) ||
        !['try','pengoal','dropgoal','penaltytry'].includes(patch.type) ||
        !['for','against'].includes(patch.side) || !Number.isFinite(patch.ts) ||
        patch.ts < 0 || patch.ts > matchMs(s, now)) return { ok:false, reason:'future-time' };
    var previousInsert = s.insertedScoreId;
    var ev = push(s, { type:patch.type, side:patch.side }, now);
    // Insert before an end-of-period marker even when the two timestamps tie.
    var last = s.evs[s.evs.length - 2];
    var atEnd = last && last.type === 'sys' && (s.phase === 'halftime' || s.phase === 'fulltime');
    if (atEnd) { s.evs.pop(); s.evs.splice(s.evs.length - 1, 0, ev); }
    var result = editEvent(s, ev.id, patch, now);
    if (!result.ok) { s.evs.splice(s.evs.indexOf(ev), 1); s.insertedScoreId = previousInsert; return result; }
    // A retrospective addition is one undoable action even though its
    // chronological position may be far earlier than the latest event.
    if (!opId) s.insertedScoreId = ev.id;
    rememberOp(s, opId);
    return result;
  }

  /** Undo the most recent non-system event. */
  function undoLast(s) {
    var ev = lastUndoable(s);
    return ev ? removeEvent(s, ev.id) : { ok:false, reason:'nothing-to-undo' };
  }
  function lastUndoable(s) {
    if (s.insertedScoreId) {
      var inserted = s.evs.find(function (e) { return e.id === s.insertedScoreId && e.type !== 'sys'; });
      if (inserted) return inserted;
    }
    for (var i = s.evs.length - 1; i >= 0; i--) if (s.evs[i].type !== 'sys') return s.evs[i];
    return null;
  }

  // ───────────────────────── scoring workflow (1.0.2) ─────────────────────────
  // A try is recorded instantly and then walks through optional steps: scorer → conversion → kicker.
  // Every step is derived from fields on the saved event, so it survives a lock, a call, a force-quit or a lock-screen tap.
  //   scorerStepPending  the scorer has not been answered yet
  //   conv               'pending' until a result is recorded ('made' | 'missed' | 'none')
  //   kickerPending      a made/missed conversion still has no kicker (and none was skipped)
  //   scorerUnknown / kickerUnknown   the coach explicitly chose "unknown" — never treated as incomplete
  //   deferred           the coach deliberately dismissed the panel — never re-opened automatically
  /** World Rugby Law 8.8(c): 60 seconds of PLAYING time from the time the try was awarded (Global Law Trial wording). */
  var CONV_WINDOW_MS = 60000;
  var REMINDER_PATTERNS = {
    escalating: [{ at: 20, kind: 'pulse' }, { at: 40, kind: 'double' }, { at: 55, kind: 'urgent' }, { at: 60, kind: 'final' }],
    every10: [10, 20, 30, 40, 50, 60].map(function (n) { return { at: n, kind: 'reminder' }; })
  };
  function findTry(s, id) { return s.evs.find(function (e) { return e.id === id && e.type === 'try'; }) || null; }
  /** Milliseconds of playing time left to take the conversion. Pauses with the clock; never negative. */
  function convRemainingMs(s, t, now) { return Math.max(0, (t.played || 0) + CONV_WINDOW_MS - played(s, now)); }
  function convElapsedMs(s, t, now) { return Math.max(0, played(s, now) - (t.played || 0)); }
  /** Which step of the workflow a try is waiting on: 'scorer' | 'conversion' | 'kicker' | null (complete). */
  function stepOf(t) {
    if (t && (t.type === 'pengoal' || t.type === 'dropgoal')) return t.kickerPending && !t.kicker ? 'kicker' : null;
    if (!t || t.type !== 'try') return null;
    if (t.scorerStepPending) return 'scorer';
    if (t.conv === 'pending') return 'conversion';
    if (t.kickerPending) return 'kicker';
    if (t.side === 'for' && !t.scorer && !t.scorerUnknown) return 'scorer';   // older builds / a Lock Screen try
    return null;
  }
  /** Every unfinished score, newest first. */
  function outstanding(s, now) {
    var out = [];
    s.evs.forEach(function (t, i) {
      var step = stepOf(t); if (!step) return;
      out.push({ id: t.id, step: step, side: t.side, deferred: !!t.deferred, ts: t.ts, at: t.at, order: i,
        remainingMs: t.conv === 'pending' ? convRemainingMs(s, t, now) : null });
    });
    out.sort(function (a, b) { return (b.at - a.at) || (b.order - a.order); });
    return out;
  }
  /** The workflow to reopen after an interruption: the newest unfinished try the coach has NOT deliberately set aside. */
  function nextInterrupted(s, now) { return outstanding(s, now).find(function (o) { return !o.deferred; }) || null; }
  function designatedKickers(s, side) { return (side === 'for' ? s.myKickers : s.oppKickers) || []; }
  /** A single designated kicker is selected automatically. */
  function autoKicker(s, side) { var k = designatedKickers(s, side); return k.length === 1 ? k[0].num : null; }

  /** Record a try (+5) at once and queue the scorer step. askScorer=false (default for the opposition) skips straight to the conversion. */
  function startTry(s, o, now, opId) {
    var r = recordTry(s, { side: o.side }, now, opId);
    if (!r.ok || r.duplicate) return r;
    r.event.scorerStepPending = !!o.askScorer;
    return r;
  }
  function setScorer(s, id, num, now) {
    var t = findTry(s, id); if (!t) return { ok: false, reason: 'no-try' };
    if (num) { t.scorer = num; t.scorerName = nameFor(s, t.side, num); delete t.scorerUnknown; }
    else { t.scorer = null; t.scorerName = ''; t.scorerUnknown = true; }
    delete t.scorerStepPending; delete t.deferred; t.editedAt = now;
    return { ok: true, event: t };
  }
  /** Replace a try with ONE seven-point penalty try (never 5 + 7). No scorer, no conversion, nothing outstanding. */
  function makePenaltyTry(s, id, now) {
    var t = findTry(s, id); if (!t) return { ok: false, reason: 'no-try' };
    var r = editEvent(s, id, { type: 'penaltytry' }, now); if (!r.ok) return r;
    ['scorerStepPending', 'kickerPending', 'deferred', 'scorerUnknown', 'kickerUnknown'].forEach(function (k) { delete t[k]; });
    return r;
  }
  /**
   * Record the conversion result NOW; ask for the kicker afterwards (askKicker) only if none was supplied.
   * outcome: 'made' | 'missed' | 'none'. Never called automatically at expiry.
   */
  function resolveStep(s, id, outcome, kicker, now, o) {
    o = o || {};
    var t = findTry(s, id); if (!t) return { ok: false, reason: 'no-try' };
    if (['made', 'missed', 'none'].indexOf(outcome) < 0) return { ok: false, reason: 'bad-outcome' };
    if (t.conv === outcome && outcome === 'none') return { ok: true, noop: true };
    var r = resolveConversion(s, id, outcome, outcome === 'none' ? null : (kicker || null), now, o.opId);
    if (!r.ok || r.duplicate) return r;
    delete t.deferred; delete t.kickerUnknown;
    t.kickerPending = (outcome === 'made' || outcome === 'missed') && !kicker && !!o.askKicker;
    if (!t.kickerPending) delete t.kickerPending;
    return { ok: true, event: t };
  }
  /** Set (or explicitly skip, num=null) the kicker of a recorded conversion. */
  function setKicker(s, id, num, now) {
    var t = findTry(s, id); if (!t) return { ok: false, reason: 'no-try' };
    var c = s.evs.find(function (e) { return e.forTry === id; }); if (!c) return { ok: false, reason: 'no-conversion' };
    c.kicker = num || null; c.kickerName = nameFor(s, t.side, num); c.editedAt = now;
    delete t.kickerPending; delete t.deferred;
    if (num) delete t.kickerUnknown; else t.kickerUnknown = true;
    return { ok: true, event: t };
  }
  /** The coach dismissed the panel on purpose: remember it, do not reopen it by itself. */
  function deferStep(s, id, on) {
    var t = s.evs.find(function (e) { return e.id === id; }); if (!t || !stepOf(t)) return { ok: false, reason: 'nothing-outstanding' };
    if (on === false) delete t.deferred; else t.deferred = true;
    return { ok: true };
  }
  /** Reverse a whole scoring sequence (try + conversion, or a penalty try) in one step. */
  function undoSequence(s, id) { return removeEvent(s, id); }
  /** The newest score-bearing event and everything attached to it, for "what will UNDO reverse?" wording. */
  function sequenceOf(s, id) {
    var e = s.evs.find(function (x) { return x.id === id; }); if (!e) return null;
    var kids = s.evs.filter(function (x) { return x.forTry === id; });
    return { event: e, parts: [e].concat(kids), pts: [e].concat(kids).reduce(function (n, x) { return n + (x.pts || 0); }, 0) };
  }
  /**
   * Which reminder, if any, is due now. `fired` is a plain object the caller keeps per try. A reminder that fell
   * more than 2 s behind (phone was locked, app suspended) is marked as passed and NOT replayed.
   * elapsedMs is PLAYING time since the try, so nothing is due while the clock is paused.
   */
  function dueReminder(pattern, elapsedMs, fired) {
    var plan = REMINDER_PATTERNS[pattern] || REMINDER_PATTERNS.escalating, hit = null;
    plan.forEach(function (r) {
      if (fired[r.at] || elapsedMs < r.at * 1000) return;
      fired[r.at] = true;
      if (elapsedMs - r.at * 1000 <= 2000) hit = r;
    });
    return hit;
  }

  // ───────────────────────── yellow cards ─────────────────────────
  /** Any number of simultaneous cards per team. Duplicate-tap protection via opId and a short window. */
  function addCard(s, o, now, opId) {
    if (seenOp(s, opId)) return { ok: true, duplicate: true };
    var side = normSide(o.side); if (!SIDES[side]) return { ok: false, reason: 'bad-side' };
    if (s.phase === 'fulltime') return { ok: false, reason: 'match-over' };
    var num = o.playerNum || null;
    var dup = s.cards.find(function (c) {
      return c.side === side && (c.playerNum || null) === num && num !== null && !c.expired && now - c.createdAt < DUP_CARD_WINDOW_MS;
    });
    if (dup) return { ok: false, reason: 'duplicate', card: dup };
    rememberOp(s, opId);
    var name = nameFor(s, side, num);
    var label = name ? name + ' (#' + num + ')' : (num ? '#' + num : '');
    var durMs = (o.minutes ? Math.max(1, o.minutes) : s.ycMins) * 60000;
    var ev = push(s, { type: 'yc', side: side, label: label ? 'Yellow card — ' + label : 'Yellow card' }, now);
    var card = {
      id: util.newId('c'), evId: ev.id, side: side, playerNum: num, playerName: label,
      durationMs: durMs, startPlayedMs: played(s, now), expiresAtPlayedMs: played(s, now) + durMs,
      half: s.half, createdAt: now, expired: false, expiredAt: null
    };
    s.cards.push(card);
    return { ok: true, card: card, event: ev };
  }
  function cardRemainingMs(s, c, now) { return c.expired ? 0 : Math.max(0, c.expiresAtPlayedMs - played(s, now)); }
  /** Marks cards whose time is up. Returns the cards that expired by this call. */
  function checkExpiry(s, now) {
    var p = played(s, now), out = [];
    s.cards.forEach(function (c) {
      if (!c.expired && p >= c.expiresAtPlayedMs) { c.expired = true; c.expiredAt = now; out.push(c); }
    });
    return out;
  }
  function dismissCard(s, cardId) { s.cards = s.cards.filter(function (c) { return c.id !== cardId; }); }
  /** Milliseconds of playing time until the next live card expires (null if none). Used to schedule notifications. */
  function nextExpiryInMs(s, now) {
    var best = null;
    s.cards.forEach(function (c) { if (!c.expired) { var r = cardRemainingMs(s, c, now); if (best === null || r < best) best = r; } });
    return best;
  }

  // ───────────────────────── persistence / recovery ─────────────────────────
  function serialize(s) { return JSON.stringify(s); }

  /**
   * Rebuild a running match after the app was killed or suspended.
   * Returns {state, needsChoice, gapMs, options} — see applyRecovery for the choices.
   *  - paused / halftime / ready matches restore exactly, with no uncertainty.
   *  - a running match seen within RECOVERY_GAP_MS keeps running seamlessly.
   *  - otherwise the elapsed time while the app was away is uncertain: the coach chooses.
   */
  function recover(saved, now) {
    var s = saved;
    if (s.phase !== 'running') return { state: s, needsChoice: false, gapMs: 0 };
    var gap = now - s.lastSeenAt;
    if (gap < 0) return { state: s, needsChoice: true, gapMs: gap, clockBehind: true };
    if (gap <= RECOVERY_GAP_MS) return { state: s, needsChoice: false, gapMs: gap };
    return { state: s, needsChoice: true, gapMs: gap };
  }
  /**
   * choice:
   *  'continue' — assume the match kept running while the app was away (clock includes the gap)
   *  'lastSeen' — resume paused at the last time the app saw (gap ignored)
   *  'manual'   — pause at the last-seen time and let the coach type the correct clock (use setDisplayClock)
   */
  function applyRecovery(s, choice, now) {
    if (s.phase !== 'running') return s;
    var lastSeen = Math.max(s.runStartedAt != null ? s.runStartedAt : 0, Math.min(s.lastSeenAt, now));
    if (choice === 'continue') {
      s.adjustments.push({ at: now, type: 'recovered-continue', gapMs: Math.max(0, now - s.lastSeenAt) });
      s.lastSeenAt = now; checkExpiry(s, now);
      return s;
    }
    // bank only up to the last heartbeat, then pause
    s.playedMs += Math.max(0, lastSeen - (s.runStartedAt != null ? s.runStartedAt : lastSeen));
    s.runStartedAt = null; s.phase = 'paused'; s.lastSeenAt = now;
    s.adjustments.push({ at: now, type: choice === 'manual' ? 'recovered-manual' : 'recovered-lastseen', gapMs: Math.max(0, now - lastSeen) });
    return s;
  }

  /** Summary record for match history. Stable, versioned, self-contained. */
  function toHistoryRecord(s, now) {
    var sc = score(s);
    return {
      v: SCHEMA, id: s.id, savedAt: new Date(now).toISOString(), startedAt: new Date(s.createdAt).toISOString(),
      myTeam: s.myTeam, opp: s.opp, scFor: sc.for, scAg: sc.against,
      halfMins: s.halfMins, early: s.half === 1,
      evs: JSON.parse(JSON.stringify(s.evs)),
      mySquad: JSON.parse(JSON.stringify(s.mySquad || [])), oppSquad: JSON.parse(JSON.stringify(s.oppSquad || [])),
      myKickers: JSON.parse(JSON.stringify(s.myKickers || [])), oppKickers: JSON.parse(JSON.stringify(s.oppKickers || [])),
      mySheet: s.mySheet ? { id: String(s.mySheet.id), name: String(s.mySheet.name) } : undefined,   // which saved sheet was used (the players themselves are the copies above)
      date: new Date(s.createdAt).toLocaleDateString('en-GB')
    };
  }

  return {
    SCHEMA: SCHEMA, POINTS: POINTS, RECOVERY_GAP_MS: RECOVERY_GAP_MS,
    normSide: normSide, create: create,
    played: played, halfElapsed: halfElapsed, matchMs: matchMs, displayMs: displayMs, isOvertime: isOvertime, isRunning: isRunning,
    tick: tick, touch: touch, start: start, pause: pause, endFirstHalf: endFirstHalf, startSecondHalf: startSecondHalf, endMatch: endMatch, setDisplayClock: setDisplayClock,
    CONV_WINDOW_MS: CONV_WINDOW_MS, REMINDER_PATTERNS: REMINDER_PATTERNS,
    convRemainingMs: convRemainingMs, convElapsedMs: convElapsedMs, stepOf: stepOf, outstanding: outstanding, nextInterrupted: nextInterrupted,
    designatedKickers: designatedKickers, autoKicker: autoKicker, startTry: startTry, setScorer: setScorer, makePenaltyTry: makePenaltyTry,
    resolveStep: resolveStep, setKicker: setKicker, deferStep: deferStep, undoSequence: undoSequence, sequenceOf: sequenceOf, dueReminder: dueReminder,
    recordTry: recordTry, resolveConversion: resolveConversion, recordKick: recordKick, recordPenaltyTry: recordPenaltyTry,
    score: score, addScoreAt: addScoreAt, editEvent: editEvent, removeEvent: removeEvent, undoLast: undoLast, lastUndoable: lastUndoable,
    addCard: addCard, cardRemainingMs: cardRemainingMs, checkExpiry: checkExpiry, dismissCard: dismissCard, nextExpiryInMs: nextExpiryInMs,
    serialize: serialize, recover: recover, applyRecovery: applyRecovery, toHistoryRecord: toHistoryRecord, live: live
  };
});
