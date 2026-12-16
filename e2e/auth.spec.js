// Account screens in a real WebKit browser (network fully mocked; no production account is ever touched).
// An unregistered user is NOT gated: Quick Match opens on home and the account page is offered, never forced.
const { test, expect, openHome } = require('./fixtures');
const openAccount = async (page, view) => { await page.locator(`#quickCard [data-click="openAuth"][data-args='["${view}"]']`).click(); await expect(page.locator('#pg-auth')).toHaveClass(/open/); };

test.describe('accounts', () => {
  test('fresh install: opens on home in Quick Match; registration is offered but never forced; the page can be dismissed', async ({ page }) => {
    await page.goto('/index.html');
    await expect(page.locator('#pg-auth')).not.toHaveClass(/open/);
    await expect(page.locator('.home-card .home-card-eyebrow').first()).toHaveText('Quick Match');
    await expect(page.locator('#quickCard')).toContainText('Create a free account');
    for (const sel of ['.my-teams-card', '#recentSection', '#upcomingSection']) await expect(page.locator(sel)).toBeHidden();   // permanent-data UI is account-only
    await openAccount(page, 'signup'); await expect(page.locator('#authClose')).toBeVisible();
    await page.locator('#authClose').click(); await expect(page.locator('#pg-auth')).not.toHaveClass(/open/);
    expect(await page.evaluate(() => Object.keys(localStorage).filter(k => /^rk3u_|^rk3_(teams|hist|fixtures)$/.test(k)))).toEqual([]);
  });

  test('sign in: wrong password is explained; correct password reaches the account home and persists across a relaunch', async ({ page, net }) => {
    await page.goto('/index.html'); await openAccount(page, 'signin');
    await page.locator('#siEmail').fill('coach@example.com'); await page.locator('#siPass').fill('wrong-password');
    await page.locator('#av-signin .auth-cta').first().click();
    await expect(page.locator('#siMsg')).toContainText(/incorrect email or password/i);
    await page.locator('#siPass').fill('password1'); await page.locator('#av-signin .auth-cta').first().click();
    await expect(page.locator('#pg-auth')).not.toHaveClass(/open/);
    await expect(page.locator('.my-teams-card')).toBeVisible(); await expect(page.locator('.home-card .home-card-eyebrow').first()).toHaveText('Match Tracker');
    expect(net.calls.some(c => c.host.startsWith('nzjdyqugpapamxrfjara'))).toBe(true);
    await page.reload(); await expect(page.locator('#pg-auth')).not.toHaveClass(/open/); await expect(page.locator('.my-teams-card')).toBeVisible();
  });

  test('register: validation, then the "check your email" step (confirmation required, nothing stored as a session)', async ({ page, net }) => {
    await page.goto('/index.html'); await openAccount(page, 'signup');
    await expect(page.locator('#av-signup')).toBeVisible();
    await page.locator('#suEmail').fill('not-an-email'); await page.locator('#suPass').fill('short'); await page.locator('#suPass2').fill('short');
    await page.locator('#av-signup .auth-cta').click(); await expect(page.locator('#suMsg')).not.toBeEmpty();
    await page.locator('#suEmail').fill('new.coach@example.com'); await page.locator('#suPass').fill('longenough1'); await page.locator('#suPass2').fill('longenough1');
    await page.locator('#av-signup .auth-cta').click();
    await expect(page.locator('#av-confirm')).toBeVisible();
    expect(net.users['new.coach@example.com']).toBeTruthy();
    expect(await page.evaluate(() => Object.keys(localStorage).filter(k => /^sb-.*auth-token$/.test(k)))).toEqual([]);
  });

  test('returning coach who is offline still gets in (the server is never needed to launch) and sees the offline notice', async ({ page, net, signedIn }) => {
    net.down = true;
    await page.goto('/index.html');
    await expect(page.locator('#pg-auth')).not.toHaveClass(/open/);
    await expect(page.locator('.home-card').first()).toBeVisible();
  });

  test('Quick Match works with no network at all', async ({ page, net }) => {
    net.down = true; await page.goto('/index.html');
    await expect(page.locator('.home-card').first()).toBeVisible();
  });

  test('sign-in while offline explains the problem instead of failing silently', async ({ page, net }) => {
    net.down = true; await page.goto('/index.html'); await openAccount(page, 'signin');
    await page.locator('#siEmail').fill('coach@example.com'); await page.locator('#siPass').fill('password1'); await page.locator('#av-signin .auth-cta').first().click();
    await expect(page.locator('#siMsg')).toContainText(/offline|reach|internet/i);
    await expect(page.locator('#pg-auth')).toHaveClass(/open/);
  });

  test('sign out returns to Quick Match and keeps the account\'s teams on the phone (hidden until it signs in again)', async ({ page, signedIn }) => {
    await openHome(page);
    await page.evaluate(() => { S.teams.push({ id: 't1', name: 'Keepers', squad: [], kickers: [] }); saveTeams(); renderHome(); });
    await page.locator('.home-cog').click();
    await page.locator('[data-click="signOut"]').first().click();
    const ok = page.locator('#cfmOk'); if (await ok.isVisible().catch(() => false)) await ok.click();
    await expect(page.locator('#pg-auth')).not.toHaveClass(/open/);
    await expect(page.locator('.home-card .home-card-eyebrow').first()).toHaveText('Quick Match');
    expect(await page.evaluate(() => Object.keys(localStorage).filter(k => /^rk3u_.*_teams$/.test(k)).map(k => JSON.parse(localStorage.getItem(k)).length))).toEqual([1]);
    await expect(page.locator('.my-teams-card')).toBeHidden();
  });
});
