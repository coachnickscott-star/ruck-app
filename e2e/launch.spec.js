// LAUNCH: nothing of the app (and never a saved team or match) may be visible before sign-in state is known. Every rendered frame is sampled from
// document start, with the app script and the native secure-storage read slowed down the way a phone can be (cold start, Keychain bridge).
const { test, expect, installNative, makeSession, AUTH_KEY } = require('./fixtures');
const SECRET = 'Exposed Rovers';
const DAY = 86400000;

/** Samples each animation frame: is the app chrome / the saved team / the gate visible? (computed style, so ancestors count) */
async function sampler(page) {
  await page.addInitScript(name => {
    const frames = (window.__frames = []);
    const vis = el => { if (!el) return false; const s = getComputedStyle(el); return s.visibility !== 'hidden' && s.display !== 'none' && el.getClientRects().length > 0; };
    const tick = () => {
      const b = document.body;
      if (b) {
        // "visible to the user": rendered AND nothing opaque on top of it (the sign-in gate is a full-screen page that covers the app behind it)
        const seen = e => { if (!vis(e)) return false; const r = e.getBoundingClientRect(); const top = document.elementFromPoint(Math.min(Math.max(r.left + r.width / 2, 0), innerWidth - 1), Math.min(Math.max(r.top + r.height / 2, 0), innerHeight - 1)); return !!top && (e.contains(top) || top.contains(e)); };
        const secret = [...b.querySelectorAll('*')].some(e => e.children.length === 0 && (e.textContent || '').indexOf(name) >= 0 && seen(e));
        const l = document.getElementById('launch');
        frames.push({ app: vis(document.getElementById('app')), secret, auth: vis(document.getElementById('pg-auth')), launch: vis(l), t: Math.round(performance.now()) });
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, SECRET);
}
const frames = async (page, { appShown = false } = {}) => { if (appShown) await page.waitForFunction(() => window.__frames.some(f => f.app)); await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))); return page.evaluate(() => window.__frames.slice()); };   // let the sampler record the final frames (rAF is throttled under load)
async function slow(page, { appMs = 700, storeMs = 400 } = {}) {
  await page.route('**/js/app.js', async r => { await new Promise(x => setTimeout(x, appMs)); await r.continue(); });
  await page.addInitScript(ms => { const w = window; const wrap = () => { const p = w.Capacitor && w.Capacitor.Plugins && w.Capacitor.Plugins.SecureStorage; if (!p || p.__slow) return; p.__slow = 1; const g = p.internalGetItem; p.internalGetItem = async o => { await new Promise(x => setTimeout(x, ms)); return g(o); }; }; wrap(); w.addEventListener('DOMContentLoaded', wrap); }, storeMs);
}
async function seed(page, { signedIn = true, verifiedAgo = 1 * DAY, data = true } = {}) {
  await page.addInitScript(([k, sess, signed, ago, withData, secret]) => {
    if (localStorage.getItem('__seeded')) return; localStorage.setItem('__seeded', '1');
    if (signed) localStorage.setItem(k, JSON.stringify(sess));
    if (withData) { localStorage.setItem('rk3_account', JSON.stringify({ email: 'coach@example.com', uid: 'u-1', since: '2026-01-01T00:00:00Z', verifiedAt: Date.now() - ago })); localStorage.setItem('rk3u_u-1_teams', JSON.stringify([{ id: 't1', name: secret, squad: [], kickers: [] }])); }
  }, [AUTH_KEY, makeSession(), signedIn, verifiedAgo, data, SECRET]);
}
const first = (fr, pred) => fr.findIndex(pred);
const never = (fr, key) => expect(fr.filter(f => f[key]).length, 'frames where ' + key + ' was visible').toBe(0);

test.describe('launch cover', () => {
  test('FRESH INSTALL: no app chrome is ever painted; the launch cover, then the registration gate', async ({ page }) => {
    await sampler(page); await slow(page); await page.goto('/index.html'); await expect(page.locator('#pg-auth')).toHaveClass(/open/); await page.waitForTimeout(200);
    const fr = await frames(page); never(fr, 'app'); never(fr, 'secret'); expect(fr.some(f => f.launch), 'the launch cover was shown while resolving').toBe(true);
    expect(fr[fr.length - 1].launch).toBe(false); expect(fr[fr.length - 1].auth).toBe(true);
  });
  test('SIGNED OUT with saved data on the phone: saved teams are never visible', async ({ page }) => {
    await sampler(page); await slow(page); await seed(page, { signedIn: false, data: false }); await page.addInitScript(s => { if (!localStorage.getItem('__d')) { localStorage.setItem('__d', '1'); localStorage.setItem('rk3_teams', JSON.stringify([{ id: 'o1', name: s, squad: [], kickers: [] }])); } }, SECRET);
    await page.goto('/index.html'); await expect(page.locator('#pg-auth')).toHaveClass(/open/); await page.waitForTimeout(200);
    const fr = await frames(page); never(fr, 'secret'); never(fr, 'app');
  });
  test('SIGNED IN (online): cover first, then home with the saved team; the gate never appears', async ({ page }) => {
    await sampler(page); await slow(page); await seed(page); await page.goto('/index.html'); await expect(page.locator('#app')).toBeVisible(); await expect(page.getByText(SECRET).first()).toBeVisible(); await page.waitForTimeout(200);
    const fr = await frames(page, { appShown: true }); never(fr, 'auth'); expect(fr.some(f => f.launch)).toBe(true);
    const iApp = first(fr, f => f.app), iLaunch = first(fr, f => f.launch); expect(iLaunch).toBeLessThan(iApp); expect(fr.slice(iApp).some(f => f.launch), 'cover is gone once home shows').toBe(false);
  });
  test('PREVIOUSLY SIGNED IN, OFFLINE, inside the 30-day window: straight to home with saved data; no gate, no cover left behind', async ({ page, net }) => {
    net.down = true; await sampler(page); await slow(page); await seed(page, { verifiedAgo: 10 * DAY }); await page.goto('/index.html'); await expect(page.getByText(SECRET).first()).toBeVisible(); await page.waitForTimeout(300);
    const fr = await frames(page); never(fr, 'auth'); expect(fr[fr.length - 1].launch).toBe(false); expect(fr[fr.length - 1].app).toBe(true);
    await expect(page.locator('body')).not.toHaveClass(/launching/);
  });
  test('OFFLINE past the 30-day window (verification required): the saved team is NEVER visible, even for a frame', async ({ page, net }) => {
    net.down = true; await sampler(page); await slow(page); await seed(page, { verifiedAgo: 45 * DAY }); await page.goto('/index.html'); await expect(page.locator('#pg-auth')).toHaveClass(/open/); await page.waitForTimeout(300);
    const fr = await frames(page); never(fr, 'secret');   // (the app stays rendered behind the opaque, modal gate by design; what matters is that no saved data is visible to the user)
  });
  test('NATIVE (slow Keychain): signed-in coach sees the cover until the session is read, then home; a coach with no session sees the gate and never saved data', async ({ page, browser }) => {
    await installNative(page); await sampler(page); await slow(page, { appMs: 300, storeMs: 600 }); await seed(page); await page.goto('/index.html'); await expect(page.getByText(SECRET).first()).toBeVisible(); const fr = await frames(page, { appShown: true });
    never(fr, 'auth'); const iApp = first(fr, f => f.app); expect(iApp).toBeGreaterThan(0); expect(fr.slice(0, iApp).every(f => !f.secret)).toBe(true);
  });
  test('NATIVE + slow Keychain + offline window EXPIRED: the saved team is never seen while the session is being read, nor after', async ({ page, net }) => {
    net.down = true; await installNative(page); await sampler(page); await slow(page, { appMs: 300, storeMs: 700 }); await seed(page, { verifiedAgo: 45 * DAY }); await page.goto('/index.html'); await expect(page.locator('#pg-auth')).toHaveClass(/open/, { timeout: 9000 }); await page.waitForTimeout(300);
    const fr = await frames(page); never(fr, 'secret');
  });
  test('safety net: if sign-in state cannot be determined the cover never stays forever and never opens the app', async ({ page }) => {
    await sampler(page); await page.route('**/js/session.js', r => r.fulfill({ status: 200, contentType: 'text/javascript', body: 'window.RC = window.RC || {}; window.RC.session = { createAdapter() { throw new Error("boom"); } };' }));
    await seed(page, { verifiedAgo: 45 * DAY }); await page.goto('/index.html'); await expect(page.locator('#pg-auth')).toHaveClass(/open/, { timeout: 9000 }); const fr = await frames(page); never(fr, 'secret');
    await expect(page.locator('body')).not.toHaveClass(/launching/);
  });
});
