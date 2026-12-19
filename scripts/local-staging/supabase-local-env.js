#!/usr/bin/env node
'use strict';
/* Prepares the REAL local Supabase stack (`supabase start`, Docker) for the live tests: registers two throw-away users through the genuine
 * Auth service (signup -> 6-digit code from the local Mailpit inbox -> verify), and writes /tmp/rc-supabase-local/env.json.
 * Local only: it refuses anything that is not 127.0.0.1. Idempotent. */
const fs = require('node:fs'), path = require('node:path'), { execFileSync } = require('node:child_process');
const OUT = process.env.RC_LOCAL_ENV_DIR || '/tmp/rc-supabase-local';
const st = {}; execFileSync('supabase', ['status', '-o', 'env'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split('\n').forEach(l => { const m = l.match(/^(\w+)="?(.*?)"?$/); if (m) st[m[1]] = m[2]; });
if (!/^http:\/\/127\.0\.0\.1:/.test(st.API_URL || '')) throw new Error('local Supabase is not running on 127.0.0.1');
const USERS = { 'a@staging.test': 'staging-pass-A1', 'b@staging.test': 'staging-pass-B1' };
const H = { apikey: st.PUBLISHABLE_KEY, 'content-type': 'application/json' };
const post = (p, b) => fetch(st.API_URL + p, { method: 'POST', headers: H, body: JSON.stringify(b) }).then(async r => ({ status: r.status, body: await r.json().catch(() => ({})) }));
async function code(email, since) {
  for (let i = 0; i < 40; i++) {
    const list = await (await fetch(st.MAILPIT_URL + '/api/v1/messages')).json();
    const m = (list.messages || []).find(x => x.To.some(t => t.Address === email) && new Date(x.Created).getTime() >= since);
    if (m) { const full = await (await fetch(st.MAILPIT_URL + '/api/v1/message/' + m.ID)).json(); const d = /\b(\d{6})\b/.exec(full.Text || ''); if (d) return d[1]; }
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error('no e-mail code for ' + email);
}
(async () => {
  for (const [email, password] of Object.entries(USERS)) {
    const login = await post('/auth/v1/token?grant_type=password', { email, password });
    if (login.body.access_token) continue;
    const t0 = Date.now() - 2000, su = await post('/auth/v1/signup', { email, password });
    if (su.status >= 400) throw new Error('signup ' + email + ': ' + JSON.stringify(su.body));
    const v = await post('/auth/v1/verify', { type: 'signup', email, token: await code(email, t0) });
    if (!v.body.access_token) throw new Error('verify ' + email + ': ' + JSON.stringify(v.body));
  }
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'env.json'), JSON.stringify({ real: true, port: Number(new URL(st.API_URL).port), base: st.API_URL, mailpit: st.MAILPIT_URL, publishableKey: st.PUBLISHABLE_KEY,
    db: { host: '127.0.0.1', port: Number(new URL(st.DB_URL).port), user: 'postgres', password: 'postgres', name: 'postgres' }, users: Object.fromEntries(Object.entries(USERS).map(([e, p]) => [e, { email: e, password: p }])) }, null, 1));
  console.log('real local Supabase ready; env written to ' + path.join(OUT, 'env.json'));
})().catch(e => { console.error(e.message); process.exit(1); });
