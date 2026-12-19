// GUARD for the shipped default of cloud backup. The production source must say `syncAvailable: false` until the owner approves the release
// that turns backup on; a debug build carries `true` locally and must never be committed. Run the suite for a backup-enabled debug tree with
//   RC_EXPECT_BACKUP=1 npm test
// (then this guard expects `true`); everywhere else, including CI, it expects `false`. All other tests pin the flag themselves (test/helpers.js, e2e/fixtures.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const src = fs.readFileSync(path.join(__dirname, '..', 'www', 'js', 'online.js'), 'utf8');
const expected = process.env.RC_EXPECT_BACKUP === '1';

test('the source default of CONFIG.syncAvailable is ' + expected + (expected ? ' (backup-enabled debug tree, RC_EXPECT_BACKUP=1)' : ' (production default: backup OFF; never commit the enabled flag)'), () => {
  const m = src.match(/syncAvailable:\s*(true|false)/g);
  assert.equal(m && m.length, 1, 'exactly one syncAvailable setting in online.js');
  assert.equal(/syncAvailable:\s*true/.test(src), expected);
});
