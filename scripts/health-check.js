#!/usr/bin/env node
/* RugbyCoach.AI — Supabase health check (read-only, public publishable keys only).
 *
 * Checks, for the two projects the app uses:
 *   1. auth  : GET  <auth>/auth/v1/health          (GoTrue liveness; no user data, no sign-in)
 *   2. clubs : GET  <clubs>/rest/v1/team_search_index?select=display_name&limit=1   (public club list)
 *
 * It never uses a service-role key, never touches user records, never signs anyone in or up, never writes.
 * Exit code 0 only if every check is healthy; 1 otherwise. Output never contains keys or response bodies
 * beyond a short, sanitised error code.
 * Requires Node >= 18 (global fetch). No dependencies.
 */
'use strict';

var CHECKS = [
  { name: 'auth', label: 'Authentication API', path: '/auth/v1/health', urlEnv: 'SUPABASE_AUTH_URL', keyEnv: 'SUPABASE_AUTH_KEY', expectJson: true },
  { name: 'clubs', label: 'Club search (team_search_index)', path: '/rest/v1/team_search_index?select=display_name&limit=1', urlEnv: 'SUPABASE_CLUBS_URL', keyEnv: 'SUPABASE_CLUBS_KEY', expectArray: true }
];

/** Pure classification of one HTTP outcome. Returns {category, ok, transient, detail}. */
function classify(o) {
  if (o.networkError) {
    var n = o.networkError;
    var detail = n === 'timeout' ? 'no response within the time limit'
      : n === 'dns' ? 'host name did not resolve (a paused or deleted project can look like this)'
      : 'connection failed (' + n + ')';
    return { category: 'network', ok: false, transient: true, detail: detail };
  }
  var s = o.status, code = o.code || '';
  if (s >= 200 && s < 300) {
    if (o.expectArray && !o.isArray) return { category: 'unexpected-response', ok: false, transient: false, detail: 'HTTP ' + s + ' but the body was not a JSON array' };
    if (o.expectJson && !o.isJson) return { category: 'unexpected-response', ok: false, transient: false, detail: 'HTTP ' + s + ' but the body was not JSON' };
    return { category: 'healthy', ok: true, transient: false, detail: 'HTTP ' + s };
  }
  if (s === 401) return { category: 'authentication', ok: false, transient: false, detail: 'HTTP 401 — the publishable key was rejected (rotated or revoked?)' };
  if (s === 403 || code === '42501') return { category: 'permission', ok: false, transient: false, detail: 'HTTP ' + s + ' — read access to the table was denied (RLS policy or grant changed?)' };
  if (s === 404) return { category: 'not-found', ok: false, transient: false, detail: 'HTTP 404 — endpoint or table not found (project paused/deleted, or table renamed)' };
  if (s === 429) return { category: 'rate-limited', ok: false, transient: true, detail: 'HTTP 429 — rate limited' };
  if (s === 540 || s === 546) return { category: 'paused', ok: false, transient: false, detail: 'HTTP ' + s + ' — the project appears to be paused' };
  if (s >= 500) return { category: 'server-outage', ok: false, transient: true, detail: 'HTTP ' + s + ' — server error' };
  return { category: 'unexpected-status', ok: false, transient: false, detail: 'HTTP ' + s };
}

function netKind(err) {
  var c = err && (err.cause && err.cause.code || err.code) || '';
  if (err && (err.name === 'TimeoutError' || err.name === 'AbortError')) return 'timeout';
  if (c === 'ENOTFOUND' || c === 'EAI_AGAIN') return 'dns';
  return String(c || 'error').replace(/[^A-Z0-9_a-z-]/g, '').slice(0, 24) || 'error';
}

async function once(check, url, key, timeoutMs, fetchImpl) {
  var t0 = Date.now();
  try {
    var res = await fetchImpl(url.replace(/\/+$/, '') + check.path, {
      method: 'GET',
      headers: { apikey: key, accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'error'
    });
    var body = null, isJson = false, isArray = false, code = '';
    try { body = await res.json(); isJson = true; isArray = Array.isArray(body); if (body && typeof body.code === 'string') code = body.code.slice(0, 16); } catch (e) { /* non-JSON body */ }
    return Object.assign(classify({ status: res.status, code: code, isJson: isJson, isArray: isArray, expectJson: check.expectJson, expectArray: check.expectArray }), { status: res.status, ms: Date.now() - t0 });
  } catch (e) {
    return Object.assign(classify({ networkError: netKind(e) }), { ms: Date.now() - t0 });
  }
}

async function runCheck(check, env, opts) {
  opts = opts || {};
  var url = env[check.urlEnv], key = env[check.keyEnv];
  if (!url || !key) return { name: check.name, label: check.label, ok: false, category: 'configuration', detail: 'missing ' + (url ? check.keyEnv : check.urlEnv), attempts: 0 };
  var attempts = opts.attempts || 3, backoff = opts.backoffMs == null ? 2000 : opts.backoffMs, timeoutMs = opts.timeoutMs || 10000;
  var f = opts.fetchImpl || fetch, last = null;
  for (var i = 1; i <= attempts; i++) {
    last = await once(check, url, key, timeoutMs, f);
    if (last.ok || !last.transient) { last.attempts = i; break; }
    last.attempts = i;
    if (i < attempts) await new Promise(function (r) { setTimeout(r, backoff * i); });
  }
  return { name: check.name, label: check.label, ok: last.ok, category: last.category, detail: last.detail, status: last.status, ms: last.ms, attempts: last.attempts };
}

async function main(env, opts) {
  var results = [];
  for (var i = 0; i < CHECKS.length; i++) results.push(await runCheck(CHECKS[i], env, opts));
  var lines = results.map(function (r) {
    return (r.ok ? 'PASS ' : 'FAIL ') + r.label + ' — ' + r.category + ': ' + r.detail + (r.ms != null ? ' [' + r.ms + ' ms, ' + r.attempts + ' attempt' + (r.attempts === 1 ? '' : 's') + ']' : '');
  });
  var failed = results.filter(function (r) { return !r.ok; });
  return { results: results, lines: lines, ok: failed.length === 0 };
}

module.exports = { CHECKS: CHECKS, classify: classify, netKind: netKind, runCheck: runCheck, main: main };

if (require.main === module) {
  main(process.env).then(function (out) {
    console.log(out.lines.join('\n'));
    var sum = process.env.GITHUB_STEP_SUMMARY;
    if (sum) {
      var md = '### Supabase health — ' + (out.ok ? 'healthy' : 'FAILED') + '\n\n| Check | Result | Detail |\n|---|---|---|\n' +
        out.results.map(function (r) { return '| ' + r.label + ' | ' + (r.ok ? 'pass' : '**fail**') + ' | ' + r.category + ': ' + r.detail + ' |'; }).join('\n') +
        '\n\n_Read-only checks with public publishable keys. A passing run does not prevent free-tier inactivity pauses._\n';
      try { require('fs').appendFileSync(sum, md); } catch (e) { /* ignore */ }
    }
    if (!out.ok) {
      console.log('::error title=Supabase health check failed::' + out.results.filter(function (r) { return !r.ok; }).map(function (r) { return r.name + '=' + r.category; }).join(', '));
      process.exit(1);
    }
  }).catch(function (e) { console.error('Health check crashed:', String(e && e.message || e)); process.exit(2); });
}
