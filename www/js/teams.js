/* RugbyCoach.AI — club / team / team-sheet logic (pure, no DOM, no network). UMD: window.RC.teams and CommonJS for tests.
 *
 * Data model (additive to the existing team record, so older data and older code keep working):
 *   team = { id, name, league, squad:[{num,name}], kickers:[{num,name}],      // existing; squad/kickers = the CURRENT sheet's content
 *            club:'Reading RFC',            // optional: the club this team belongs to (several teams per club)
 *            isDefault:true,                // at most one team per account
 *            sheets:[{id,name,squad,kickers,updatedAt,usedAt}] }                // optional reusable sheets, newest first by recency
 * Shirt numbers 1–15 are the starting XV, 16–23 the substitutes. A match takes a COPY of the chosen sheet (engine.create), so later
 * edits to a team or sheet never change a past match. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.RC = root.RC || {}; root.RC.teams = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var MAX_SHEETS = 20, LEGACY_ID = '_legacy';
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function nameKey(s) { return String(s || '').trim().toLowerCase().replace(/\s+/g, ' '); }
  function sheetTime(s) { return Math.max(Number(s.usedAt) || 0, Number(s.updatedAt) || 0); }
  function newSid(now) { return 's_' + Math.floor(now).toString(36) + Math.random().toString(36).slice(2, 8); }

  /** The team's reusable sheets, most recently used/saved first. A team that only has the old single squad gets one virtual sheet. */
  function sheetsOf(team) {
    var all = team && Array.isArray(team.sheets) ? team.sheets : [];
    // newest first; if two share a timestamp, the one added later wins
    var real = all.map(function (x, i) { return { x: x, i: i }; }).sort(function (a, b) { return (sheetTime(b.x) - sheetTime(a.x)) || (b.i - a.i); }).map(function (o) { return o.x; });
    if (real.length) return real;
    if (team && ((team.squad && team.squad.length) || (team.kickers && team.kickers.length))) {
      return [{ id: LEGACY_ID, name: 'Saved squad', squad: team.squad || [], kickers: team.kickers || [], updatedAt: 0, usedAt: 0, virtual: true }];
    }
    return [];
  }
  function latestSheet(team) { return sheetsOf(team)[0] || null; }
  function findSheet(team, id) { return sheetsOf(team).find(function (s) { return s.id === id; }) || null; }

  /** Create or update a sheet; the team's current squad/kickers follow it. Returns the stored sheet. */
  function saveSheet(team, data, now) {
    if (!Array.isArray(team.sheets)) team.sheets = [];
    var name = String(data.name || '').trim().slice(0, 40) || 'Team sheet';
    var sheet = data.id && data.id !== LEGACY_ID ? team.sheets.find(function (s) { return s.id === data.id; }) : null;
    if (!sheet) {
      if (team.sheets.length >= MAX_SHEETS) return { error: 'limit' };
      sheet = { id: newSid(now), name: name, squad: [], kickers: [], updatedAt: now, usedAt: 0 }; team.sheets.push(sheet);
    }
    sheet.name = name; sheet.squad = clone(data.squad || []); sheet.kickers = clone(data.kickers || []); sheet.updatedAt = now;
    team.squad = clone(sheet.squad); team.kickers = clone(sheet.kickers);
    return sheet;
  }
  function duplicateSheet(team, id, now) {
    var src = findSheet(team, id); if (!src) return { error: 'missing' };
    if ((team.sheets || []).length >= MAX_SHEETS) return { error: 'limit' };
    var base = src.name.replace(/ \(copy( \d+)?\)$/, ''), n = 1, name;
    do { name = base + ' (copy' + (n > 1 ? ' ' + n : '') + ')'; n++; } while ((team.sheets || []).some(function (s) { return s.name === name; }));
    if (!Array.isArray(team.sheets)) team.sheets = [];
    var copy = { id: newSid(now), name: name, squad: clone(src.squad), kickers: clone(src.kickers), updatedAt: now, usedAt: 0 }; team.sheets.push(copy);
    return copy;
  }
  function deleteSheet(team, id) {
    if (id === LEGACY_ID) { team.squad = []; team.kickers = []; return true; }
    var before = (team.sheets || []).length; team.sheets = (team.sheets || []).filter(function (s) { return s.id !== id; });
    if (team.sheets.length === before) return false;
    var next = latestSheet(team); team.squad = next ? clone(next.squad) : []; team.kickers = next ? clone(next.kickers) : [];
    return true;
  }
  /** Mark a sheet as just used for a match (makes it the one offered next time). The legacy squad is promoted to a real sheet first. */
  function touchSheet(team, id, now) {
    if (id === LEGACY_ID) { var s = saveSheet(team, { name: 'Saved squad', squad: team.squad, kickers: team.kickers }, now); if (s.error) return null; s.usedAt = now; return s; }
    var sh = (team.sheets || []).find(function (x) { return x.id === id; }); if (!sh) return null; sh.usedAt = now; return sh;
  }

  /** The default team: the one flagged, else the only team, else none. */
  function defaultTeam(teams) {
    var f = (teams || []).find(function (t) { return t.isDefault; });
    return f || ((teams || []).length === 1 ? teams[0] : null);
  }
  function setDefault(teams, id) { var changed = []; teams.forEach(function (t) { var want = t.id === id; if (!!t.isDefault !== want) { t.isDefault = want; changed.push(t.id); } }); return changed; }

  /** Previous opponents, most recent first, de-duplicated; never the coach's own team names. */
  function recentOpponents(history, teams, limit) {
    var own = {}; (teams || []).forEach(function (t) { own[nameKey(t.name)] = 1; });
    var seen = {}, out = [];
    (history || []).slice().sort(function (a, b) { return String(b.savedAt || '').localeCompare(String(a.savedAt || '')); }).forEach(function (m) {
      var n = String(m.opp || '').trim(), k = nameKey(n); if (!n || seen[k] || own[k]) return; seen[k] = 1; out.push(n);
    });
    return out.slice(0, limit || 12);
  }

  /** Autocomplete from what is on the phone (works offline): own clubs/teams, past opponents, earlier search results; then any online results. */
  // Match league aliases without rewriting the coach's spelling or saved records.
  function leagueKey(value) {
    return nameKey(value).replace(/\s+(?:rfc\s+)?(iv|iii|ii|i|v|vi|[1-9])(?:st|nd|rd|th)?(?:\s+xv)?$/, function (_, n) {
      return ' ' + ({ i:1, ii:2, iii:3, iv:4, v:5, vi:6 }[n] || n);
    });
  }
  function suggest(query, src, limit) {
    var q = leagueKey(query); if (q.length < 2) return [];
    var seen = Object.create(null), pre = [], inn = [];
    function add(n) { n = String(n || '').trim(); var k = leagueKey(n); if (!n || seen[k]) return; if (k.indexOf(q) === 0) { seen[k] = 1; pre.push(n); } else if (k.indexOf(q) > 0) { seen[k] = 1; inn.push(n); } }
    (src.teams || []).forEach(function (t) { add(t.name); });
    (src.opponents || []).forEach(add);
    (src.fixtures || []).forEach(function (f) { if (f) { add(f.home); add(f.away); } });
    (src.teams || []).forEach(function (t) { add(t.club); });
    (src.cache || []).forEach(add);
    var local = pre.concat(inn), out = local.slice(0, limit || 8);
    (src.remote || []).forEach(function (n) { n = String(n || '').trim(); var k = leagueKey(n); if (n && !seen[k] && out.length < (limit || 8)) { seen[k] = 1; out.push(n); } });
    return out;
  }
  /** Teams grouped by club (for the home list); teams with no club stand alone under their own name. */
  function groupByClub(teams) {
    var map = {}, order = [];
    (teams || []).forEach(function (t) { var c = (t.club || '').trim() || t.name, k = nameKey(c); if (!map[k]) { map[k] = { club: c, teams: [] }; order.push(k); } map[k].teams.push(t); });
    return order.map(function (k) { return map[k]; });
  }

  /** Review model for an import: flags duplicates and out-of-range numbers; nothing is applied here. */
  function reviewImport(parsed, current) {
    var cur = {}; (current || []).forEach(function (p) { cur[p.num] = p.name; });
    var seen = {};
    return (parsed || []).map(function (p) {
      var num = Number(p.num), name = String(p.name || '').trim(), flags = [];
      if (!(num >= 1 && num <= 23)) flags.push('number');
      if (seen[num]) flags.push('duplicate'); seen[num] = 1;
      if (cur[num] && nameKey(cur[num]) !== nameKey(name)) flags.push('replaces');
      if (name.length < 2) flags.push('name');
      return { num: num, name: name, flags: flags, include: !flags.some(function (f) { return f === 'number' || f === 'duplicate' || f === 'name'; }) };
    });
  }

  return { MAX_SHEETS: MAX_SHEETS, LEGACY_ID: LEGACY_ID, sheetsOf: sheetsOf, latestSheet: latestSheet, findSheet: findSheet, saveSheet: saveSheet, duplicateSheet: duplicateSheet,
    deleteSheet: deleteSheet, touchSheet: touchSheet, defaultTeam: defaultTeam, setDefault: setDefault, recentOpponents: recentOpponents, suggest: suggest,
    groupByClub: groupByClub, reviewImport: reviewImport, nameKey: nameKey };
});
