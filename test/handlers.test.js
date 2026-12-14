// Guards against the classic single-file-app regression: an inline onclick="foo()" whose function no longer exists.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { JSDOM } = require('jsdom');
const WWW = path.join(__dirname, '..', 'www');

test('every inline event handler in index.html calls a function that exists', () => {
  const html = fs.readFileSync(path.join(WWW, 'index.html'), 'utf8')
    .replace(/<script src="([^"]+)"><\/script>/g, (_, s) => '<script>' + fs.readFileSync(path.join(WWW, s), 'utf8').replace(/<\/script/gi, '<\\/script') + '</script>');
  const dom = new JSDOM(html, { url: 'http://localhost/', runScripts: 'dangerously' }), w = dom.window;
  const names = new Set();
  w.document.querySelectorAll('*').forEach(el => { for (const a of el.attributes) if (/^on/.test(a.name)) for (const m of a.value.matchAll(/(?<![.\w])([A-Za-z_]\w*)\s*\(/g)) names.add(m[1]); });
  ['if', 'function', 'return'].forEach(n => names.delete(n));
  const missing = [...names].filter(n => typeof w[n] !== 'function');
  w.close();
  assert.ok(names.size > 30, 'sanity: found handlers');
  assert.deepEqual(missing, []);
});
