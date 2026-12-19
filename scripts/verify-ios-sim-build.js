#!/usr/bin/env node
'use strict';
/* Verifies that a built iOS SIMULATOR app is signed well enough for the Keychain.
 *
 * Why: an app built with CODE_SIGNING_ALLOWED=NO has no `application-identifier` entitlement, so every Keychain WRITE fails with
 * OSStatus -34018 (errSecMissingEntitlement). The session then lives in memory only and the coach sees "Could not save your sign-in securely
 * on this device" and must sign in again after every launch. An ad-hoc signed simulator build (Xcode's own default) carries the entitlements and works.
 *
 *   node scripts/verify-ios-sim-build.js /path/to/App.app [bundle id]      exit 0 = fine, 1 = unsigned / wrong identity (with the reason)
 */
const { spawnSync } = require('node:child_process');
const path = require('node:path');

/** Pure decision (unit-tested): what is wrong with this signature, if anything. */
function assess(info, bundleId) {
  const problems = [];
  if (!info || !info.signed) problems.push('the app is not code signed at all');
  else {
    if (info.identifier !== bundleId) problems.push('code-signing identifier is "' + info.identifier + '", expected the bundle id "' + bundleId + '" (the build was not signed as this app: linker-signed only)');
    if (!info.hasEntitlements) problems.push('no entitlements are embedded, so the Keychain refuses writes (OSStatus -34018, errSecMissingEntitlement)');
  }
  return { ok: problems.length === 0, problems };
}
/** Reads the signature facts from `codesign -dv` and `otool -l` output text (pure, unit-tested). */
function parse(codesignOut, otoolOut) {
  const id = /^Identifier=(.+)$/m.exec(codesignOut || '');
  const signed = !!id && !/not signed at all/i.test(codesignOut || '');
  return { signed, identifier: id ? id[1].trim() : null, linkerOnly: /linker-signed/.test(codesignOut || ''), hasEntitlements: /sectname __entitlements/.test(otoolOut || '') };
}
function inspect(appPath) {
  const run = (cmd, args) => { const r = spawnSync(cmd, args, { encoding: 'utf8' }); return (r.stdout || '') + '\n' + (r.stderr || ''); };   // codesign writes to stderr
  const exe = path.join(appPath, path.basename(appPath, '.app'));
  return parse(run('codesign', ['-dv', appPath]), run('otool', ['-l', exe]));
}
module.exports = { assess, parse, inspect };

if (require.main === module) {
  const app = process.argv[2], bundleId = process.argv[3] || 'ai.rugbycoach.app';
  if (!app) { console.error('usage: verify-ios-sim-build.js /path/to/App.app [bundle id]'); process.exit(2); }
  const info = inspect(app), r = assess(info, bundleId);
  if (r.ok) { console.log('OK: ' + app + ' is signed as ' + info.identifier + ' with entitlements (Keychain writes will work).'); process.exit(0); }
  console.error('NOT OK: ' + app); r.problems.forEach(p => console.error(' - ' + p)); console.error('Build with scripts/build-ios-sim.sh (ad-hoc signing), never with CODE_SIGNING_ALLOWED=NO.'); process.exit(1);
}
