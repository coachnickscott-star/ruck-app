/* RugbyCoach.AI — deterministic, local teamsheet parsing (no network, no AI).
 * Accepts text extracted from a PDF/DOCX/pasted text and returns [{num, name}]. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.RC = root.RC || {}; root.RC.squad = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var NAME = "[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ'’.\\-]*(?: [A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ'’.\\-]*){0,4}";
  var HEADER = /^(?:replacements?|subs?|substitutes?|bench|reserves?|finishers?)\s*:?\s*$/i;

  function cleanName(n) {
    return n.replace(/\((?:c|vc|capt(?:ain)?)\)|[©]|\[(?:c|vc)\]/gi, ' ').replace(/\s+/g, ' ').replace(/^[\s.\-–:]+|[\s.\-–:]+$/g, '').trim();
  }

  var SECOND_TEAM = /(?:^|\s)(?:away|visitors?)\s*(?:team|side|xv)?\s*:?(?:\s|$)/i;
  /** @returns {{players:{num:number,name:string}[], warnings:string[]}}  sorted by number, unique, 1–23 only */
  function parseSquadDetailed(text) {
    text = String(text || '').replace(/ /g, ' ');
    var out = {}, nextBench = 16, inBench = false, warnings = [], stopped = false, flipped = 0;
    var lines = text.split(/\n/).map(function (l) { return l.trim(); }).filter(Boolean);
    var numbered = new RegExp('(?:^|\\s)(\\d{1,2})\\s*[.):\\-–]?\\s+(' + NAME + ')(?=\\s+\\d{1,2}\\s*[.):\\-–]?\\s+[A-Za-zÀ-ÿ]|\\s*$)', 'g');
    lines.forEach(function (line) {
      if (stopped) return;
      // A sheet that lists both teams: keep the FIRST team only (the coach reviews the result before anything is added).
      var m2 = SECOND_TEAM.exec(line);
      if (m2) { line = line.slice(0, m2.index).trim(); stopped = true; warnings.push('This file seems to list a second (away) team. Only the first team was read.'); if (!line) return; }
      line = line.replace(/\((?:c|vc|capt(?:ain)?)\)|©|\[(?:c|vc)\]/gi, ' ').replace(/\s+/g, ' ').trim();
      // "12 Smith, Tom" (surname first) → "12 Tom Smith"
      line = line.replace(/(^|\s)(\d{1,2}\s*[.):\-–]?\s+)([A-Za-zÀ-ÖØ-öø-ÿ'’\-]+),\s+([A-Za-zÀ-ÖØ-öø-ÿ'’\-]+(?: [A-Za-zÀ-ÖØ-öø-ÿ'’\-]+)?)(?=\s+\d{1,2}\s*[.):\-–]?\s+[A-Za-zÀ-ÿ]|\s*$)/g, function (_, pre, n, sur, fore) { flipped++; return pre + n + fore + ' ' + sur; });
      if (HEADER.test(line)) { inBench = true; return; }
      var inl = /^(?:replacements?|subs?|substitutes?|bench|reserves?|finishers?)\s*:\s*(.+)$/i.exec(line);   // "Subs: Sam Hill, Joe Bloggs" on one line
      if (inl && !/^\d/.test(inl[1])) { inBench = true; line = inl[1]; }
      var m, found = false;
      numbered.lastIndex = 0;
      while ((m = numbered.exec(line))) {
        var num = +m[1], name = cleanName(m[2]);
        if (num >= 1 && num <= 23 && name.length > 1 && !out[num]) { out[num] = name; found = true; }
      }
      if (!found && inBench) {
        line.split(/[,;]/).forEach(function (part) {
          var n = cleanName(part);
          if (new RegExp('^' + NAME + '$').test(n) && nextBench <= 23) { while (out[nextBench] && nextBench <= 23) nextBench++; if (nextBench <= 23) out[nextBench++] = n; }
        });
      }
    });
    if (flipped) warnings.push('Names written "Surname, Forename" were turned round (' + flipped + '). Check them.');
    var players = Object.keys(out).map(Number).sort(function (a, b) { return a - b; }).map(function (k) { return { num: k, name: out[k] }; });
    if (players.length && players.length < 11) warnings.push('Fewer than 11 players were found (' + players.length + '). Some lines may not have been understood.');
    return { players: players, warnings: warnings };
  }
  function parseSquad(text) { return parseSquadDetailed(text).players; }
  return { parseSquad: parseSquad, parseSquadDetailed: parseSquadDetailed, cleanName: cleanName };
});
