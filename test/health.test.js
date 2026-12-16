'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const hc = require('../scripts/health-check.js');

const env = { SUPABASE_AUTH_URL: 'https://a.example', SUPABASE_AUTH_KEY: 'k1', SUPABASE_CLUBS_URL: 'https://c.example', SUPABASE_CLUBS_KEY: 'k2' };
const resp = (status, body) => ({ status, json: async () => { if (body === undefined) throw new Error('no json'); return body; } });

test('classify: distinguishes auth, permission, network, outage, paused', () => {
  assert.strictEqual(hc.classify({ status: 200, isJson: true, expectJson: true }).category, 'healthy');
  assert.strictEqual(hc.classify({ status: 200, isArray: true, expectArray: true }).ok, true);
  assert.strictEqual(hc.classify({ status: 200, isArray: false, expectArray: true }).category, 'unexpected-response');
  assert.strictEqual(hc.classify({ status: 401 }).category, 'authentication');
  assert.strictEqual(hc.classify({ status: 403 }).category, 'permission');
  assert.strictEqual(hc.classify({ status: 400, code: '42501' }).category, 'permission');
  assert.strictEqual(hc.classify({ status: 404 }).category, 'not-found');
  assert.strictEqual(hc.classify({ status: 503 }).category, 'server-outage');
  assert.strictEqual(hc.classify({ status: 540 }).category, 'paused');
  assert.strictEqual(hc.classify({ networkError: 'timeout' }).category, 'network');
  assert.strictEqual(hc.classify({ status: 401 }).transient, false);
  assert.strictEqual(hc.classify({ status: 503 }).transient, true);
});

test('transient failures are retried, then pass', async () => {
  let n = 0;
  const f = async () => (++n < 3 ? resp(503, {}) : resp(200, []));
  const r = await hc.runCheck(hc.CHECKS[1], env, { fetchImpl: f, backoffMs: 0 });
  assert.strictEqual(r.ok, true); assert.strictEqual(r.attempts, 3);
});

test('definitive failures are not retried', async () => {
  let n = 0;
  const f = async () => { n++; return resp(401, { message: 'Invalid API key' }); };
  const r = await hc.runCheck(hc.CHECKS[0], env, { fetchImpl: f, backoffMs: 0 });
  assert.strictEqual(r.ok, false); assert.strictEqual(r.category, 'authentication'); assert.strictEqual(n, 1);
});

test('network exceptions are classified, retried and bounded', async () => {
  let n = 0;
  const f = async () => { n++; const e = new Error('x'); e.cause = { code: 'ENOTFOUND' }; throw e; };
  const r = await hc.runCheck(hc.CHECKS[0], env, { fetchImpl: f, backoffMs: 0, attempts: 3 });
  assert.strictEqual(r.category, 'network'); assert.strictEqual(n, 3); assert.match(r.detail, /resolve/);
});

test('requests are read-only GETs carrying only the apikey header', async () => {
  const seen = [];
  const f = async (url, init) => { seen.push({ url, init }); return resp(200, url.includes('rest') ? [] : { name: 'GoTrue' }); };
  const out = await hc.main(env, { fetchImpl: f, backoffMs: 0 });
  assert.strictEqual(out.ok, true);
  for (const s of seen) { assert.strictEqual(s.init.method, 'GET'); assert.deepStrictEqual(Object.keys(s.init.headers).sort(), ['accept', 'apikey']); }
  assert.ok(seen[1].url.includes('team_search_index') && seen[1].url.includes('limit=1'));
});

test('output never contains the keys; missing configuration fails', async () => {
  const f = async () => resp(401, { message: 'k1 k2 leaked?' });
  const out = await hc.main(env, { fetchImpl: f, backoffMs: 0 });
  assert.strictEqual(out.ok, false);
  assert.ok(!out.lines.join('\n').includes('k1') && !out.lines.join('\n').includes('k2'));
  const miss = await hc.runCheck(hc.CHECKS[0], {}, {});
  assert.strictEqual(miss.category, 'configuration'); assert.strictEqual(miss.ok, false);
});

test('workflow: daily cron, manual dispatch, read-only permissions, no secrets, public keys match the app', () => {
  const y = fs.readFileSync(__dirname + '/../.github/workflows/supabase-health.yml', 'utf8');
  assert.match(y, /cron: '\d+ \d+ \* \* \*'/); assert.match(y, /workflow_dispatch/); assert.match(y, /contents: read/);
  assert.ok(!/service_role|secrets\./.test(y.replace(/#.*$/gm, '')), 'no secrets or service-role references');
  const cfg = require('../www/js/online.js').CONFIG;
  for (const v of [cfg.authUrl, cfg.authKey, cfg.teamUrl, cfg.teamKey]) assert.ok(y.includes(v), 'workflow config matches app config');
});
