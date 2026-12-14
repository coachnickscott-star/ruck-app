const test = require('node:test');
const assert = require('node:assert/strict');
const U = require('../www/js/util.js');
const { parseICS } = require('../www/js/ics.js');
const { parseSquad } = require('../www/js/squad.js');

test('esc neutralises HTML/script injection in team and player names', () => {
  const evil = `"><img src=x onerror=alert(1)><script>alert('x')</script>'\`&`;
  const out = U.esc(evil);
  assert.ok(!/[<>"'`]/.test(out)); assert.match(out, /&lt;script&gt;/);
  assert.equal(U.esc(null), ''); assert.equal(U.esc(5), '5');
});
test('safeId strips anything that could break out of an attribute', () => {
  assert.equal(U.safeId(`a'b");alert(1)//`), 'abalert1');
});
test('newId is unique across many calls', () => {
  const s = new Set(); for (let i = 0; i < 5000; i++) s.add(U.newId('e')); assert.equal(s.size, 5000);
});
test('fmtMs', () => { assert.equal(U.fmtMs(0), '00:00'); assert.equal(U.fmtMs(61999), '01:01'); assert.equal(U.fmtMs(100 * 60000), '100:00'); assert.equal(U.fmtMs(-5), '00:00'); });
test('fixture URL validation: https only, no creds, no private hosts, webcal rewritten', () => {
  assert.equal(U.validateFixtureUrl('webcal://example.com/a.ics').url, 'https://example.com/a.ics');
  for (const bad of ['', 'http://example.com/a.ics', 'javascript:alert(1)', 'file:///etc/passwd', 'https://user:pw@example.com/a', 'https://localhost/a', 'https://127.0.0.1/a', 'https://192.168.1.5/a', 'https://10.0.0.1/a', 'https://169.254.169.254/latest', 'https://intranet/a', 'not a url'])
    assert.equal(U.validateFixtureUrl(bad).ok, false, bad);
});
test('isSafeExternalUrl', () => { assert.equal(U.isSafeExternalUrl('https://wa.me/?text=x'), true); assert.equal(U.isSafeExternalUrl('javascript:1'), false); });
test('friendlyError never exposes raw "Load failed" and never suggests guest use', () => {
  for (const m of ['Load failed', 'Failed to fetch', 'NetworkError when attempting', 'The request timed out']) {
    const t = U.friendlyError(new TypeError(m), 'auth'); assert.ok(!/load failed/i.test(t)); assert.ok(!/guest|without an account/i.test(t)); assert.match(t, /could not reach|no internet/i);
  }
  assert.equal(U.friendlyError({ message: 'Invalid login credentials' }), 'Incorrect email or password.');
  assert.match(U.friendlyError({ message: 'Email not confirmed' }), /confirm your email/);
  assert.match(U.friendlyError(null, 'auth'), /Could not reach/);
});
test('ICS: folded lines, escapes, UTC and floating times', () => {
  const r = parseICS('BEGIN:VEVENT\r\nSUMMARY:Reading II v Risb\r\n orough\r\nDTSTART:20261220T140000Z\r\nLOCATION:Pitch 1\\, Reading\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nSUMMARY:A vs B\r\nDTSTART;TZID=Europe/London:20261213T103000\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nSUMMARY:no date\r\nEND:VEVENT');
  assert.equal(r.length, 2); assert.equal(r[0].home, 'A'); assert.equal(r[1].away, 'Risborough'); assert.equal(r[1].date, '2026-12-20T14:00:00.000Z'); assert.equal(r[1].location, 'Pitch 1, Reading');
  assert.deepEqual(parseICS('garbage'), []); assert.deepEqual(parseICS(null), []);
});
test('squad parser: numbered lines, captains, bench without numbers', () => {
  const r = parseSquad('1. Oliver Blunt\n2 Will Proctor-Searle (C)\n3 - Sam O\'Neil\nReplacements\nJack Doe, Tom Smith');
  assert.deepEqual(r.map(p => p.num), [1, 2, 3, 16, 17]); assert.equal(r[1].name, 'Will Proctor-Searle');
  assert.deepEqual(parseSquad('nothing useful here'), []); assert.deepEqual(parseSquad(null), []);
  assert.equal(parseSquad('Team: 1 Ann Lee 2 Bob Ray 3 Cy Dee © 15 Eve Fox').length, 4);
  assert.equal(parseSquad('99 Not A Player').length, 0);
});
