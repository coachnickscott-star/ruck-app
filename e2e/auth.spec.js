// Account screens in a real WebKit browser (network fully mocked; no production account is ever touched).
// Registration or sign-in is REQUIRED: a launch with no session shows the gate, which cannot be dismissed.
const { test, expect, openHome } = require('./fixtures');
const gate = page => page.locator('#pg-auth');

test.describe('accounts', () => {
  test('fresh install: opens on the registration gate; it cannot be skipped; no guest path exists; nothing permanent is stored', async ({ page }) => {
    await page.goto('/index.html');
    await expect(gate(page)).toHaveClass(/open/); await expect(page.locator('#av-signup')).toBeVisible();
    await expect(page.locator('#authClose')).toHaveCount(0); await expect(page.locator('#quickCard')).toHaveCount(0);
    await expect(page.getByText(/Quick Match|without an account|continue as guest/i)).toHaveCount(0);
    await page.keyboard.press('Escape'); await expect(gate(page)).toHaveClass(/open/);
    // the app behind the gate is not reachable by keyboard or screen reader
    await expect(page.locator('#s-home .home-cta').first()).toBeHidden();
    expect(await page.evaluate(() => Object.keys(localStorage).filter(k => /^rk3u_|^rk3_(teams|hist|fixtures)$/.test(k)))).toEqual([]);
  });

  test('sign in: wrong password is explained; correct password reaches the account home and persists across a relaunch', async ({ page, net }) => {
    await page.goto('/index.html'); await page.locator('#av-signup [data-click="authView"]').click();
    await page.locator('#siEmail').fill('coach@example.com'); await page.locator('#siPass').fill('wrong-password');
    await page.locator('#av-signin .auth-cta').first().click();
    await expect(page.locator('#siMsg')).toContainText(/incorrect email or password/i);
    await page.locator('#siPass').fill('password1'); await page.locator('#av-signin .auth-cta').first().click();
    await expect(gate(page)).not.toHaveClass(/open/);
    await expect(page.locator('.my-teams-card')).toBeVisible(); await expect(page.locator('.home-card .home-card-eyebrow').first()).toHaveText('Match Tracker');
    expect(net.calls.some(c => c.host.startsWith('nzjdyqugpapamxrfjara'))).toBe(true);
    await page.reload(); await expect(gate(page)).not.toHaveClass(/open/); await expect(page.locator('.my-teams-card')).toBeVisible();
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
    expect(await page.evaluate(() => Object.keys(localStorage).filter(k => /^sb-.*auth-token$/.test(k)))).toEqual([]);
  });

  test('returning coach who is offline still gets in (the server is never needed to launch) and can play', async ({ page, net, signedIn }) => {
    net.down = true;
    await page.goto('/index.html');
    await expect(gate(page)).not.toHaveClass(/open/);
    await expect(page.locator('.home-card').first()).toBeVisible();
  });

  test('a first-time user with no network cannot register: a clear message, the gate stays, nothing is lost', async ({ page, net }) => {
    net.down = true; await page.goto('/index.html');
    await page.locator('#suEmail').fill('new.coach@example.com'); await page.locator('#suPass').fill('longenough1'); await page.locator('#suPass2').fill('longenough1');
    await page.locator('#av-signup .auth-cta').click();
    await expect(page.locator('#suMsg')).toContainText(/offline|reach|internet/i); await expect(gate(page)).toHaveClass(/open/);
  });

  test('sign-in while offline explains the problem instead of failing silently', async ({ page, net }) => {
    net.down = true; await page.goto('/index.html'); await page.locator('#av-signup [data-click="authView"]').click();
    await page.locator('#siEmail').fill('coach@example.com'); await page.locator('#siPass').fill('password1'); await page.locator('#av-signin .auth-cta').first().click();
    await expect(page.locator('#siMsg')).toContainText(/offline|reach|internet/i);
    await expect(gate(page)).toHaveClass(/open/);
  });

  test('sign out returns to the sign-in gate and keeps the account\'s teams on the phone (hidden until it signs in again)', async ({ page, signedIn }) => {
    await openHome(page);
    await page.evaluate(() => { S.teams.push({ id: 't1', name: 'Keepers', squad: [], kickers: [] }); saveTeams(); renderHome(); });
    await page.locator('.home-cog').click();
    await page.locator('[data-click="signOut"]').first().click();
    const ok = page.locator('#cfmOk'); if (await ok.isVisible().catch(() => false)) await ok.click();
    await expect(gate(page)).toHaveClass(/open/); await expect(page.locator('#av-signin')).toBeVisible();
    expect(await page.evaluate(() => Object.keys(localStorage).filter(k => /^rk3u_.*_teams$/.test(k)).map(k => JSON.parse(localStorage.getItem(k)).length))).toEqual([1]);
    await expect(page.locator('.my-teams-card')).toBeHidden();
    await page.locator('#siPass').fill('password1'); await page.locator('#av-signin .auth-cta').first().click();
    await expect(gate(page)).not.toHaveClass(/open/); await expect(page.locator('.my-teams-card')).toContainText('Keepers');
  });
});
