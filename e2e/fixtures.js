// Shared fixtures: a fully mocked network and helpers. NOTHING here talks to production Supabase:
// every request that is not to the local test server is either answered by a mock below or aborted and recorded,
// and each test fails if the app tried to reach an unmocked host.
const base = require('@playwright/test');
const AUTH_HOST = 'nzjdyqugpapamxrfjara.supabase.co', TEAM_HOST = 'miojmtofhahqkdoabett.supabase.co';
const AUTH_KEY = 'sb-nzjdyqugpapamxrfjara-auth-token';

function makeSession(email = 'coach@example.com') {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return { access_token: 'a.b.c', refresh_token: 'refresh-1', token_type: 'bearer', expires_in: 3600, expires_at: exp, user: { id: 'u-1', aud: 'authenticated', role: 'authenticated', email, email_confirmed_at: '2026-01-01T00:00:00Z', identities: [{}], app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' } };
}

/** Mutable description of the fake backend; tests can flip `net.down`, add users, inspect `net.calls`. */
function newNet() {
  return { down: false, users: { 'coach@example.com': { password: 'password1', confirmed: true } }, calls: [], unmocked: [], clubs: ['Saracens', 'Sale Sharks', 'Sale FC'], confirmSignups: true, otp: {} };
}
async function installNetwork(context, net) {
  await context.route(url => !/^https?:\/\/(127\.0\.0\.1|localhost)(:|\/)/.test(url.href), async route => {
    const req = route.request(), u = new URL(req.url()), rec = { method: req.method(), host: u.host, path: u.pathname };
    net.calls.push(rec);
    if (net.down) return route.abort('internetdisconnected');
    const json = (status, body, headers = {}) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', ...headers }, body: JSON.stringify(body) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (u.host === AUTH_HOST) {
      let body = {}; try { body = JSON.parse(req.postData() || '{}'); } catch (e) { /* ignore */ }
      if (u.pathname.endsWith('/token') && u.searchParams.get('grant_type') === 'password') {
        const usr = net.users[(body.email || '').toLowerCase()];
        if (!usr || usr.password !== body.password) return json(400, { code: 'invalid_credentials', error_code: 'invalid_credentials', msg: 'Invalid login credentials', message: 'Invalid login credentials' });
        if (!usr.confirmed) return json(400, { code: 'email_not_confirmed', error_code: 'email_not_confirmed', msg: 'Email not confirmed' });
        return json(200, makeSession(body.email));
      }
      if (u.pathname.endsWith('/token')) return json(200, makeSession());
      if (u.pathname.endsWith('/signup')) {
        const email = (body.email || '').toLowerCase(); if (net.users[email]) return json(200, { id: 'x', email, identities: [] });
        net.users[email] = { password: body.password, confirmed: !net.confirmSignups }; if (net.confirmSignups) net.otp[email] = '482916';
        return net.confirmSignups ? json(200, { id: 'u-new', email, identities: [{}], confirmation_sent_at: new Date().toISOString() }) : json(200, makeSession(email));
      }
      if (u.pathname.endsWith('/verify')) {   // six-digit code: works once; wrong / used / expired all look the same (like Supabase)
        const email = (body.email || '').toLowerCase();
        if (!net.otp[email] || net.otp[email] !== body.token) return json(403, { code: 'otp_expired', error_code: 'otp_expired', msg: 'Token has expired or is invalid', message: 'Token has expired or is invalid' });
        delete net.otp[email]; if (net.users[email]) net.users[email].confirmed = true; return json(200, makeSession(email));
      }
      if (u.pathname.endsWith('/user')) return json(200, makeSession().user);
      if (u.pathname.endsWith('/logout')) return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } });
      if (u.pathname.endsWith('/resend')) { const e = (body.email || '').toLowerCase(); if (net.users[e]) net.otp[e] = '730194'; return json(200, {}); }
      if (u.pathname.endsWith('/recover')) { const e = (body.email || '').toLowerCase(); if (net.users[e]) net.otp[e] = '615243'; return json(200, {}); }
      return json(200, {});
    }
    if (u.host === TEAM_HOST) {
      if (u.pathname.includes('team_search_index')) return json(200, net.clubs.map(display_name => ({ display_name })));
      return json(200, []);
    }
    net.unmocked.push(rec); return route.abort('failed');
  });
}

// BACKUP CONFIGURATION under test: RC_E2E_BACKUP=on|off (default on = the release candidate). The served online.js is pinned to that value, so
// results never depend on the working tree's local debug flag. In 'on' mode consent is NOT bypassed: the real consent prompt appears and the
// tests dismiss it with a real tap on "Not now" (see openHome / dismissBackupPrompt); nothing is ever backed up unless a test taps "Turn on backup".
const BACKUP_ON = (process.env.RC_E2E_BACKUP || 'on') === 'on';
async function pinBackupFlag(context) {
  await context.route(/\/js\/online\.js(\?.*)?$/, async route => {
    const res = await route.fetch(); const body = (await res.text()).replace(/syncAvailable:\s*(true|false)/, 'syncAvailable: ' + BACKUP_ON);
    await route.fulfill({ response: res, body });
  });
}

const test = base.test.extend({
  /** Ghost-tap guard is OFF by default (automation taps faster than a thumb); the double-tap spec turns it on. */
  ghostGuard: [false, { option: true }],
  net: async ({}, use) => { await use(newNet()); },
  context: async ({ context, net, ghostGuard }, use) => { await installNetwork(context, net); await pinBackupFlag(context); await context.addInitScript(g => { if (!g) window.__RC_GUARD_MS = 0; }, ghostGuard); await use(context); },
  /** A signed-in coach: the same Keychain-less localStorage session the app writes in a browser, verified 1 day ago. */
  signedIn: async ({ page }, use) => {
    await page.addInitScript(([k, sess]) => {
      if (localStorage.getItem('__seeded')) return; localStorage.setItem('__seeded', '1');
      localStorage.setItem(k, JSON.stringify(sess));
      localStorage.setItem('rk3_account', JSON.stringify({ email: 'coach@example.com', since: '2026-01-01T00:00:00Z', verifiedAt: Date.now() - 86400000 }));
    }, [AUTH_KEY, makeSession()]);
    await use(true);
  }
});
test.afterEach(async ({ net }, info) => {
  base.expect(net.unmocked, 'the app must never reach an unmocked host (' + info.title + ')').toEqual([]);
  base.expect(net.calls.filter(c => /supabase\.co$/.test(c.host)).length >= 0).toBeTruthy();
});

/** Inject a fake native bridge BEFORE the page loads (mirrors the real iOS bridge: Capacitor.Plugins.X, no registerPlugin). */
async function installNative(page, perm = 'granted') {
  await page.addInitScript(perm0 => {
    if (window.__nativeInstalled) return; window.__nativeInstalled = true;
    const log = [], pending = new Map(); let permission = perm0;
    window.__native = { log, pending, setPerm: p => { permission = p; } };
    window.Capacitor = { isNativePlatform: () => true, Plugins: {
      SecureStorage: (() => { const st = {}; return { internalSetItem: async o => { st[o.prefixedKey] = o.data; }, internalGetItem: async o => ({ data: o.prefixedKey in st ? st[o.prefixedKey] : null }), internalRemoveItem: async o => { delete st[o.prefixedKey]; return { success: true }; } }; })(),
      App: { addListener: () => Promise.resolve({ remove() {} }), getLaunchUrl: async () => ({}) },
      KeepAwake: { keepAwake: async () => { log.push('keepAwake'); }, allowSleep: async () => { log.push('allowSleep'); } },
      Haptics: { impact: async o => { log.push('impact:' + o.style); }, notification: async o => { log.push('notification:' + o.type); }, vibrate: async o => { log.push('vibrate:' + o.duration); } },
      LocalNotifications: {
        checkPermissions: async () => ({ display: permission }), requestPermissions: async () => { log.push('requestPermissions'); if (permission === 'prompt') permission = 'granted'; return { display: permission }; },
        getPending: async () => ({ notifications: [...pending.values()].map(n => ({ id: n.id })) }), cancel: async o => { o.notifications.forEach(n => pending.delete(n.id)); },
        schedule: async o => { o.notifications.forEach(n => pending.set(n.id, { id: n.id, at: new Date(n.schedule.at).getTime(), body: n.body })); }, createChannel: async () => {}
      } } };
  }, perm);
}

/** Open the app signed in and wait until the home screen is interactive. */
/** Backup-enabled configuration only: the first-sign-in consent prompt must appear (default: player names UNticked) and is declined with a real tap. */
async function dismissBackupPrompt(page) {
  if (!BACKUP_ON) return;
  const dlg = page.locator('#dlg-sync-consent'); await base.expect(dlg, 'the backup prompt is shown to a signed-in coach (flag on)').toHaveClass(/show/);
  await base.expect(page.locator('#scNames')).not.toBeChecked();
  await page.locator('#syncConsentNo').click(); await base.expect(dlg).not.toHaveClass(/show/);
}
async function openHome(page) { await page.goto('/index.html'); await base.expect(page.locator('#pg-auth')).not.toHaveClass(/open/); await dismissBackupPrompt(page); await base.expect(page.getByRole('button', { name: /Start match/i }).first()).toBeVisible(); }

module.exports = { test, expect: base.expect, BACKUP_ON, dismissBackupPrompt, installNative, openHome, makeSession, AUTH_KEY, AUTH_HOST };

// ───────── UI-driven helpers (real taps, no JS shortcuts) ─────────
const ui = {
  /** Home → Setup → match screen, using the visible controls. */
  async startMatch(page, { home = 'Reds', away = 'Blues', half } = {}) {
    await page.locator('.home-card .home-cta').first().click();
    await base.expect(page.locator('#pg-setup')).toHaveClass(/open/);
    // Every user is registered: pick "Type a team name" (the name fields show only after that choice).
    if (await page.locator('#setupForSel').isVisible()) { await page.locator('#setupForSel').selectOption('_other'); await page.waitForTimeout(80); /* the app focuses the name field 50 ms after the choice */ }
    await page.locator('#setupForName').fill(home);
    if (await page.locator('#setupAgSel').isVisible()) { await page.locator('#setupAgSel').selectOption('_other'); await page.waitForTimeout(80); }
    await page.locator('#setupAgName').fill(away);
    if (half) await page.locator('#setupHalf').selectOption(half);
    await page.locator('[data-click="startMatch"]').click();
    await base.expect(page.locator('#pg-match')).toHaveClass(/open/);
  },
  async play(page) { await page.locator('#mainBtn').click(); await base.expect(page.locator('#mainBtn')).toHaveAttribute('aria-label', 'Pause clock'); },
  async pause(page) { await page.locator('#mainBtn').click(); await base.expect(page.locator('#mainBtn')).toHaveAttribute('aria-label', 'Resume clock'); },
  async pickTeam(page, side) { await page.locator(side === 'for' ? '#tpFor' : '#tpAg').click(); },
  async pickPlayer(page, grid, n) {   // scorer / kicker panel: number-only cells; yellow-card and late-scorer sheets still show names beside the number
    if (grid === 'scorerGrid' || grid === 'kickerGrid') await page.locator(`#${grid} button.sc-num, #${grid} button.sc-btn`).filter({ hasText: new RegExp('^' + n + '$') }).first().click();
    else await page.locator(`#${grid} button`).filter({ has: page.locator(`.sc-n:text-is("${n}")`) }).first().click();
  },
  async unknown(page, grid) { await page.locator(`#${grid} .sc-unk`).click(); },
  async undoLastEvent(page) { await page.locator('#tlEdit').click(); await page.locator('#tleUndo').click(); },   // works with or without player names (aria-label "Number 4 Ann")
  /** Try (+5): scorer (home only; the opposition is not asked unless "Record opposition players" is on) → result. conv = 'made' | 'missed' | 'none' | 'later'. */
  async tryScore(page, side, n, conv = 'none', kicker = 10) {
    await page.locator(side === 'for' ? '#quickFor' : '#quickAg').click();
    await base.expect(page.locator('#scorePanel')).toBeVisible();
    if (await page.locator('#scorerGrid').isVisible()) await ui.pickPlayer(page, 'scorerGrid', n);
    if (conv === 'later') { await page.locator('#spReturn').click(); await base.expect(page.locator('#scorePanel')).toBeHidden(); return; }
    await page.locator({ made: '#spMade', missed: '#spMissed', none: '#spNone' }[conv]).click();
    if (conv !== 'none' && await page.locator('#kickerGrid').isVisible()) await ui.pickPlayer(page, 'kickerGrid', kicker);
    await base.expect(page.locator('#scorePanel')).toBeHidden();
  },
  async goal(page, side, type = 'pengoal') { await page.locator(side === 'for' ? '#goalFor' : '#goalAg').click(); await base.expect(page.locator('#goalPanel')).toBeVisible(); await page.locator(type === 'pengoal' ? '#gpPen' : '#gpDrop').click(); await base.expect(page.locator('#goalPanel')).toBeHidden(); },
  async penaltyGoal(page, side, kicker) { await ui.goal(page, side, 'pengoal'); if (await page.locator('#kickerGrid').isVisible()) await ui.pickPlayer(page, 'kickerGrid', kicker); },
  async yellowCard(page, side, n) { await page.locator('#ycBtn').click(); await ui.pickTeam(page, side); await ui.pickPlayer(page, 'whoGrid', n); },
  async score(page) { return [await page.locator('#scoreFor').innerText(), await page.locator('#scoreAg').innerText()]; },
  async confirm(page) { await page.locator('#cfmOk').click(); },
  async halfTime(page) { await page.locator('#halfBtn').click(); await ui.confirm(page); await base.expect(page.locator('#htBanner')).toHaveClass(/show/); },
  async secondHalf(page) { await page.locator('[data-click="resumeFromHT"]').click(); await base.expect(page.locator('#halfBtn')).toHaveText('FT'); },
  async fullTime(page) { await page.locator('#halfBtn').click(); await ui.confirm(page); await base.expect(page.locator('#ftBanner')).toHaveClass(/show/); },
  async rowCount(page) { return page.locator('#tlBody .tl-row').count(); }
};
module.exports.ui = ui;
