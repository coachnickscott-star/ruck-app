/* RugbyCoach.AI — iCalendar (.ics) fixture parsing. Pure; no network. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.RC = root.RC || {}; root.RC.ics = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function unfold(text) { return String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n[ \t]/g, ''); }
  function unescapeText(v) { return String(v || '').replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').trim(); }

  /** DTSTART value → ISO string. A trailing Z means UTC; otherwise the time is floating/local. */
  function parseDate(v) {
    var m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(String(v || '').trim());
    if (!m) return null;
    var y = +m[1], mo = +m[2] - 1, d = +m[3], h = m[4] ? +m[4] : 14, mi = m[5] ? +m[5] : 0;
    var dt = m[7] ? new Date(Date.UTC(y, mo, d, h, mi, 0)) : new Date(y, mo, d, h, mi, 0);
    return isNaN(dt.getTime()) ? null : dt;
  }

  function parseICS(text) {
    var events = [];
    var blocks = unfold(text).split('BEGIN:VEVENT').slice(1);
    blocks.forEach(function (block) {
      block = block.split('END:VEVENT')[0];
      var props = {};
      block.split('\n').forEach(function (line) {
        var i = line.indexOf(':'); if (i < 1) return;
        var key = line.slice(0, i).split(';')[0].toUpperCase();
        if (!(key in props)) props[key] = line.slice(i + 1);
      });
      var summary = unescapeText(props.SUMMARY), date = parseDate(props.DTSTART);
      if (!summary || !date) return;
      var home = '', away = '';
      var vs = summary.match(/^(.+?)\s+v(?:s|\.)?\s+(.+)$/i);
      if (vs) { home = vs[1].trim(); away = vs[2].trim(); }
      events.push({ summary: summary.slice(0, 200), home: home.slice(0, 100), away: away.slice(0, 100), date: date.toISOString(), location: unescapeText(props.LOCATION).slice(0, 200) });
    });
    return events.sort(function (a, b) { return new Date(a.date) - new Date(b.date); });
  }
  return { parseICS: parseICS, parseDate: parseDate };
});
