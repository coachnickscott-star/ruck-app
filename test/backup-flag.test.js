// Release configuration guard. The separate consent tests verify that no sync starts before opt-in.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const src = fs.readFileSync(path.join(__dirname, '..', 'www', 'js', 'online.js'), 'utf8');
test('1.0.1 offers optional backup in the shipped source', () => {
  const m = src.match(/syncAvailable:\s*(true|false)/g);
  assert.equal(m && m.length, 1, 'exactly one syncAvailable setting in online.js');
  assert.equal(/syncAvailable:\s*true/.test(src), true);
  assert.equal(require('../www/js/online.js').CONFIG.syncAvailable, true);
});
