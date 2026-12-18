#!/usr/bin/env node
'use strict';
/* Local staging gateway: stands in for the Supabase API gateway + a minimal sign-in service, in front of a REAL PostgREST + Postgres.
 *   /auth/v1/token (password, refresh_token), /auth/v1/user, /auth/v1/logout  -> tiny sign-in service issuing HS256 JWTs (role: authenticated)
 *   /rest/v1/*                                                              -> PostgREST (validates the JWT and switches database role)
 * The publishable key (not a JWT) is mapped to the anon role exactly as the hosted gateway does. NOT the real Supabase Auth (GoTrue):
 * e-mail delivery, confirmation and password rules are not exercised here. Usage: node shim.js  (reads /tmp/rc-staging/env.json) */
const http = require('node:http'), crypto = require('node:crypto'), fs = require('node:fs');
const env = JSON.parse(fs.readFileSync(process.env.RC_STAGING_ENV || '/tmp/rc-staging/env.json', 'utf8'));
const b64 = b => Buffer.from(b).toString('base64url');
const sign = payload => { const h = b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' })), p = b64(JSON.stringify(payload)), s = crypto.createHmac('sha256', env.jwtSecret).update(h + '.' + p).digest('base64url'); return h + '.' + p + '.' + s; };
const verify = t => { try { const [h, p, s] = t.split('.'); if (crypto.createHmac('sha256', env.jwtSecret).update(h + '.' + p).digest('base64url') !== s) return null; const d = JSON.parse(Buffer.from(p, 'base64url')); return d.exp * 1000 > Date.now() ? d : null; } catch (e) { return null; } };
const refresh = new Map();
function session(u) {
  const exp = Math.floor(Date.now() / 1000) + 3600, rt = crypto.randomBytes(12).toString('hex'); refresh.set(rt, u.email);
  const user = { id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, email_confirmed_at: '2026-01-01T00:00:00Z', app_metadata: {}, user_metadata: {}, identities: [{}], created_at: '2026-01-01T00:00:00Z' };
  return { access_token: sign({ sub: u.id, role: 'authenticated', aud: 'authenticated', email: u.email, exp }), token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: rt, user };
}
const send = (res, code, body, h = {}) => { res.writeHead(code, Object.assign({ 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, h)); res.end(body == null ? '' : JSON.stringify(body)); };
http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'); const chunks = []; req.on('data', c => chunks.push(c));
  req.on('end', () => {
    const raw = Buffer.concat(chunks); if (req.method === 'OPTIONS') return send(res, 204, null);
    if (u.pathname.startsWith('/auth/v1/')) {
      let body = {}; try { body = JSON.parse(raw.toString() || '{}'); } catch (e) { /* ignore */ }
      const route = u.pathname.slice(9);
      if (route === 'token' && u.searchParams.get('grant_type') === 'password') { const usr = env.users[String(body.email || '').toLowerCase()]; return usr && usr.password === body.password ? send(res, 200, session(usr)) : send(res, 400, { code: 'invalid_credentials', error_code: 'invalid_credentials', msg: 'Invalid login credentials', message: 'Invalid login credentials' }); }
      if (route === 'token' && u.searchParams.get('grant_type') === 'refresh_token') { const em = refresh.get(body.refresh_token); const usr = em && env.users[em]; return usr ? send(res, 200, session(usr)) : send(res, 400, { code: 'refresh_token_not_found', error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token: Refresh Token Not Found', message: 'Invalid Refresh Token: Refresh Token Not Found' }); }
      if (route === 'user') { const d = verify((req.headers.authorization || '').replace(/^Bearer /, '')); const usr = d && env.users[d.email]; return usr ? send(res, 200, session(usr).user) : send(res, 401, { code: 'bad_jwt', error_code: 'bad_jwt', msg: 'invalid JWT', message: 'invalid JWT' }); }
      if (route === 'logout') return send(res, 204, null);
      return send(res, 404, { msg: 'not mocked' });
    }
    if (u.pathname.startsWith('/rest/v1/')) {
      const headers = Object.assign({}, req.headers); delete headers.host; delete headers['content-length']; delete headers['accept-encoding'];
      const bearer = (headers.authorization || '').replace(/^Bearer /, '');
      if (!bearer || bearer === env.publishableKey || !verify(bearer)) delete headers.authorization;      // publishable key / no user => anon, like the hosted gateway
      const pr = http.request({ host: '127.0.0.1', port: env.postgrestPort, path: u.pathname.slice(8) + u.search, method: req.method, headers: Object.assign(headers, { 'content-length': raw.length }) }, r => {
        const out = []; r.on('data', c => out.push(c)); r.on('end', () => { const h = Object.assign({}, r.headers, { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }); delete h['transfer-encoding']; res.writeHead(r.statusCode, h); res.end(Buffer.concat(out)); });
      });
      pr.on('error', e => send(res, 502, { message: String(e.message) })); return pr.end(raw);
    }
    send(res, 404, { msg: 'not found' });
  });
}).listen(env.port, '127.0.0.1', () => console.log('local staging gateway on http://127.0.0.1:' + env.port));
