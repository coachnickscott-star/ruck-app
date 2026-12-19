'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const read = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');

test('release version is consistent across npm, iOS and Android', () => {
  const v = JSON.parse(read('package.json')).version;
  assert.match(v, /^\d+\.\d+\.\d+$/);
  assert.strictEqual(JSON.parse(read('package-lock.json')).version, v, 'package-lock');
  const pbx = read('ios/App/App.xcodeproj/project.pbxproj');
  const mv = [...pbx.matchAll(/MARKETING_VERSION = ([^;]+);/g)].map(m => m[1]);
  assert.ok(mv.length >= 2 && mv.every(x => x === v), 'iOS MARKETING_VERSION ' + mv + ' vs ' + v);
  const bn = [...pbx.matchAll(/CURRENT_PROJECT_VERSION = ([^;]+);/g)].map(m => m[1]);
  assert.ok(bn.length >= 2 && new Set(bn).size === 1 && /^\d+$/.test(bn[0]), 'iOS build numbers agree and are integers: ' + bn);
  const g = read('android/app/build.gradle');
  assert.strictEqual(g.match(/versionName "([^"]+)"/)[1], v, 'Android versionName');
  assert.match(g.match(/versionCode (\d+)/)[1], /^[1-9]\d*$/);
  assert.match(read('www/index.html'), new RegExp('id="appVersion"[^>]*>' + v.replace(/\./g, '\\.') + '<'), 'Settings "App Version" label matches the release');
  const plist = read('ios/App/App/Info.plist');
  assert.match(plist, /CFBundleShortVersionString<\/key>\s*<string>\$\(MARKETING_VERSION\)/);
  assert.match(plist, /CFBundleVersion<\/key>\s*<string>\$\(CURRENT_PROJECT_VERSION\)/);
});
test('bundle identifier is unchanged', () => {
  assert.match(read('ios/App/App.xcodeproj/project.pbxproj'), /PRODUCT_BUNDLE_IDENTIFIER = ai\.rugbycoach\.app;/);
  assert.match(read('capacitor.config.json'), /"appId": "ai\.rugbycoach\.app"/);
});
