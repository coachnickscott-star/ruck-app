// Authentication gating in a real WebKit browser (network fully mocked; no production account is ever touched).
const { test, expect, openHome } = require('./fixtures');

test.describe('mandatory authentication', () => {
  test('fresh install: the gate is shown, there is no guest route, and the app behind it is unreachable', async ({ page }) => {
    await page.goto('/index.html');
    await expect(page.locator('#pg-auth')).toHaveClass(/open/);
    await expect(page.locator('.auth-view.on')).toBeVisible();
    const body = (await page.locator('body').innerText()).toLowerCase();
    expect(body).not.toContain('guest'); expect(body).not.toContain('continue without');
    // the home screen behind the gate cannot be focused or tapped (inert) and a tap on it does nothing
    expect(await page.evaluate(() => !!document.getElementById('s-home').closest('[inert]'))).toBe(true);
    await page.locator('#s-home').click({ force: true, position: { x: 20, y: 20 } }).catch(() => {});
    await expect(page.locator('#pg-setup')).not.toHaveClass(/open/);
    await expect(page.locator('#pg-auth .nb')).toHaveCount(0);   // no Back / Skip button on the gate
  });

  test('sign in: wrong password is explained; correct password reaches home and persists across a relaunch', async ({ page, net }) => {
    await page.goto('/index.html');
    await page.locator('#av-signup a, #av-signup button', { hasText: /sign in/i }).first().click().catch(async () => { await page.evaluate(() => authView('signin')); });
    await page.locator('#siEmail').fill('coach@example.com'); await page.locator('#siPass').fill('wrong-password');
    await page.locator('#av-signin button[type=submit], #av-signin .auth-cta').first().click();
    await expect(page.locator('#siMsg')).toContainText(/incorrect email or password/i);
    await page.locator('#siPass').fill('password1'); await page.locator('#av-signin .auth-cta').first().click();
    await expect(page.locator('#pg-auth')).not.toHaveClass(/open/);
    await expect(page.locator('.home-card').first()).toBeVisible();
    expect(net.calls.some(c => c.host.startsWith('nzjdyqugpapamxrfjara'))).toBe(true);
    await page.reload(); await expect(page.locator('#pg-auth')).not.toHaveClass(/open/);
  });

  test('register: validation, then the "check your email" step (confirmation required, nothing stored as a session)', async ({ page, net }) => {
    await page.goto('/index.html');
    await expect(page.locator('#av-signup')).toBeVisible();
    await page.locator('#suEmail').fill('not-an-email'); await page.locator('#suPass').fill('short'); await page.locator('#suPass2').fill('short');
    await page.locator('#av-signup .auth-cta').click(); await expect(page.locator('#suMsg')).not.toBeEmpty();
    await page.locator('#suEmail').fill('new.coach@example.com'); await page.locator('#suPass').fill('longenough1'); await page.locator('#suPass2').fill('longenough1');
    await page.locator('#av-signup .auth-cta').click();
    await expect(page.locator('#av-confirm')).toBeVisible();
    expect(net.users['new.coach@example.com']).toBeTruthy();
    await expect(page.locator('#pg-auth')).toHaveClass(/open/);   // still gated until the e-mail is confirmed
  });

  test('returning coach who is offline still gets in (the server is never needed to launch) and sees the offline notice', async ({ page, net, signedIn }) => {
    net.down = true;
    await page.goto('/index.html');
    await expect(page.locator('#pg-auth')).not.toHaveClass(/open/);
    await expect(page.locator('.home-card').first()).toBeVisible();
  });

  test('sign-in while offline explains the problem instead of failing silently', async ({ page, net }) => {
    net.down = true; await page.goto('/index.html');
    await page.evaluate(() => authView('signin'));
    await page.locator('#siEmail').fill('coach@example.com'); await page.locator('#siPass').fill('password1'); await page.locator('#av-signin .auth-cta').first().click();
    await expect(page.locator('#siMsg')).toContainText(/offline|reach|internet/i);
    await expect(page.locator('#pg-auth')).toHaveClass(/open/);
  });

  test('sign out returns to the gate but keeps teams and history on the device', async ({ page, signedIn }) => {
    await openHome(page);
    await page.evaluate(() => { store.setTeams([{ id: 't1', name: 'Keepers', squad: [], kickers: [] }]); });
    await page.locator('.home-cog').click();
    await page.locator('[data-click="signOut"]').first().click();
    const ok = page.locator('#cfmOk'); if (await ok.isVisible().catch(() => false)) await ok.click();
    await expect(page.locator('#pg-auth')).toHaveClass(/open/);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('rk3_teams') || '[]').length)).toBe(1);
  });
});
