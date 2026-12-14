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

  /** @returns {{num:number,name:string}[]} sorted by number, unique, 1–23 only */
  function parseSquad(text) {
    text = String(text || '').replace(/ /g, ' ');
    var out = {}, nextBench = 16, inBench = false;
    var lines = text.split(/\n/).map(function (l) { return l.trim(); }).filter(Boolean);
    var numbered = new RegExp('(?:^|\\s)(\\d{1,2})\\s*[.):\\-–]?\\s+(' + NAME + ')(?=\\s+\\d{1,2}\\s*[.):\\-–]?\\s+[A-Za-zÀ-ÿ]|\\s*$)', 'g');
    lines.forEach(function (line) {
      line = line.replace(/\((?:c|vc|capt(?:ain)?)\)|©|\[(?:c|vc)\]/gi, ' ').replace(/\s+/g, ' ').trim();
      if (HEADER.test(line)) { inBench = true; return; }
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
    return Object.keys(out).map(Number).sort(function (a, b) { return a - b; }).map(function (k) { return { num: k, name: out[k] }; });
  }
  return { parseSquad: parseSquad, cleanName: cleanName };
});
