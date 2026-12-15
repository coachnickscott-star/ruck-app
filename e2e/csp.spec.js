// CSP investigation (NOT enforced in the release build — see docs/SECURITY_CSP_AND_DEPENDENCIES.md).
// Serves the app with a restrictive Content-Security-Policy header and asserts that the main flows raise zero violations.
const { test, expect, openHome, ui } = require('./fixtures');

const CSP = [
  "default-src 'none'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data:", "font-src 'self'",
  "connect-src 'self' https://nzjdyqugpapamxrfjara.supabase.co https://miojmtofhahqkdoabett.supabase.co",
  "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'"
].join('; ');

test('candidate CSP: no violations through auth-gated home, match, yellow card, edit and settings', async ({ page, signedIn }) => {
  await page.route('**/index.html', async route => { const r = await route.fetch(); await route.fulfill({ response: r, headers: { ...r.headers(), 'content-security-policy': CSP } }); });
  await page.addInitScript(() => { window.__csp = []; document.addEventListener('securitypolicyviolation', e => window.__csp.push(e.violatedDirective + ' ' + (e.blockedURI || '') + ' ' + (e.sourceFile || '') + ':' + e.lineNumber)); });
  const consoleErr = []; page.on('console', m => { if (/content security policy|refused to/i.test(m.text())) consoleErr.push(m.text()); });
  await openHome(page);
  await ui.startMatch(page); await ui.play(page);
  await ui.tryScore(page, 'for', 4, 'made', 10); await ui.yellowCard(page, 'against', 12);
  await page.locator('#tlBody .tl-row', { hasText: 'Try by' }).click();
  await page.locator('#evOptEdit').click(); await expect(page.locator('#ovl-ev-edit')).toHaveClass(/show/); await page.keyboard.press('Escape');
  await page.evaluate(() => openSettings()); await expect(page.locator('#pg-settings')).toHaveClass(/open/);
  expect(await page.evaluate(() => window.__csp)).toEqual([]);
  expect(consoleErr).toEqual([]);
});

test('the candidate CSP really is enforced here (an injected inline handler is blocked)', async ({ page, signedIn }) => {
  await page.route('**/index.html', async route => { const r = await route.fetch(); await route.fulfill({ response: r, headers: { ...r.headers(), 'content-security-policy': CSP } }); });
  await openHome(page);
  const ran = await page.evaluate(() => { window.__x = 0; const b = document.createElement('div'); b.innerHTML = '<img src=data:, onerror="window.__x=1">'; document.body.appendChild(b); return new Promise(r => setTimeout(() => r(window.__x), 300)); });
  expect(ran).toBe(0);
});
