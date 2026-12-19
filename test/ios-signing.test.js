// Regression for the native sign-in persistence bug: a simulator build made WITHOUT code signing has no entitlements, the Keychain refuses every
// write (OSStatus -34018) and the session cannot be saved. These tests pin the verifier (real `codesign`/`otool` outputs captured from both builds)
// and make sure no committed script or npm command builds an unsigned app.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { assess, parse } = require('../scripts/verify-ios-sim-build.js');
const ROOT = path.join(__dirname, '..');
const BUNDLE = 'ai.rugbycoach.app';

// Captured from the two real builds (identifiers and sizes as printed by the tools).
const UNSIGNED = { codesign: 'Executable=/tmp/rc-dd/App.app/App\nIdentifier=App\nFormat=app bundle with Mach-O thin (arm64)\nCodeDirectory v=20400 size=412 flags=0x20002(adhoc,linker-signed) hashes=10+0 location=embedded\nSignature=adhoc\n', otool: 'Section\n  sectname __text\n   segname __TEXT\n' };
const SIGNED = { codesign: 'Executable=/tmp/rc-dd2/App.app/App\nIdentifier=ai.rugbycoach.app\nFormat=app bundle with Mach-O thin (arm64)\nCodeDirectory v=20400 size=298 flags=0x2(adhoc) hashes=3+3 location=embedded\nSignature=adhoc\nTeamIdentifier=not set\n', otool: 'Section\n  sectname __entitlements\n   segname __TEXT\n      size 0x000000000000010e\n' };

test('an UNSIGNED / linker-signed simulator build is rejected, with the real reason (identifier + missing entitlements, -34018)', () => {
  const r = assess(parse(UNSIGNED.codesign, UNSIGNED.otool), BUNDLE); assert.equal(r.ok, false);
  assert.ok(r.problems.some(p => /identifier is "App"/.test(p))); assert.ok(r.problems.some(p => /-34018/.test(p) && /entitlements/.test(p)));
});
test('an ad-hoc signed simulator build (bundle id + embedded entitlements) is accepted', () => { assert.deepEqual(assess(parse(SIGNED.codesign, SIGNED.otool), BUNDLE), { ok: true, problems: [] }); });
test('a completely unsigned app, and a signed app with no entitlements, are both rejected', () => {
  assert.equal(assess(parse('/x/App.app: code object is not signed at all\n', ''), BUNDLE).ok, false);
  assert.equal(assess(parse(SIGNED.codesign, 'no entitlements section here'), BUNDLE).ok, false);
});
test('no committed script or npm command builds the app without code signing', () => {
  const files = ['package.json', ...fs.readdirSync(path.join(ROOT, 'scripts')).filter(f => /\.(sh|js)$/.test(f)).map(f => path.join('scripts', f)), ...fs.readdirSync(path.join(ROOT, 'scripts', 'local-staging')).map(f => path.join('scripts', 'local-staging', f)), '.github/workflows/ci.yml'];
  for (const f of files) { if (/verify-ios-sim-build\.js$/.test(f)) continue;   /* its message names the flag only to forbid it */ assert.ok(!/CODE_SIGNING_ALLOWED\s*=\s*NO/.test(fs.readFileSync(path.join(ROOT, f), 'utf8')), f + ' must not build unsigned (Keychain -34018)'); }
});
test('the canonical simulator build script signs ad hoc and verifies the result before handing it back', () => {
  const s = fs.readFileSync(path.join(ROOT, 'scripts', 'build-ios-sim.sh'), 'utf8');
  assert.match(s, /CODE_SIGN_IDENTITY="-"/); assert.match(s, /CODE_SIGNING_ALLOWED=YES/); assert.match(s, /verify-ios-sim-build\.js/);
});
