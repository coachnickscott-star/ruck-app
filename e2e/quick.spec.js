// Quick Match in a real WebKit browser: the full journey without an account, and "sign in and save this match".
const { test, expect, ui } = require('./fixtures');

test.describe('Quick Match', () => {
  test('play a whole match without an account, see the four full-time options, share, and discard only after confirming', async ({ page, net }) => {
    net.down = true; await page.goto('/index.html');
    await ui.startMatch(page, { home: 'Windsor', away: 'Visitors' }); await ui.play(page);
    await ui.tryScore(page, 'for', 7, 'made'); await ui.penaltyGoal(page, 'against', 9); await ui.yellowCard(page, 'against', 3);
    expect(await ui.score(page)).toEqual(['7', '3']);
    await ui.halfTime(page); await ui.secondHalf(page); await ui.fullTime(page);
    for (const id of ['#ftCreate', '#ftSignIn', '#ftShareQ', '#ftDiscard']) await expect(page.locator(id)).toBeVisible();
    await expect(page.locator('#ftCreate')).toHaveText('Create a free account and save this match'); await expect(page.locator('#ftSignIn')).toHaveText('Sign in and save this match');
    await expect(page.locator('#ftShareQ')).toHaveText('Share the result'); await expect(page.locator('#ftDiscard')).toHaveText('Continue without saving');
    await page.locator('#ftShareQ').click(); await expect(page.locator('#sharePreview')).toContainText('Windsor 7 – 3 Visitors'); await page.keyboard.press('Escape');
    expect(await page.evaluate(() => Object.keys(localStorage).filter(k => /^rk3u_|^rk3_(teams|hist)$/.test(k)))).toEqual([]);
    await page.locator('#ftDiscard').click(); await expect(page.locator('#dlg-confirm')).toHaveClass(/show/); await page.locator('#cfmCancel').click();
    await expect(page.locator('#ftBanner')).toHaveClass(/show/);
    await page.locator('#ftDiscard').click(); await page.locator('#cfmOk').click(); await expect(page.locator('#pg-match')).not.toHaveClass(/open/);
    expect(await page.evaluate(() => localStorage.getItem('rk3_pending_save'))).toBeNull();
  });

  test('a finished match survives a reload and is saved to the account after "Sign in and save this match"', async ({ page }) => {
    await page.goto('/index.html'); await ui.startMatch(page, { home: 'Windsor', away: 'Visitors' }); await ui.play(page);
    await ui.tryScore(page, 'for', 4, 'none'); await ui.halfTime(page); await ui.secondHalf(page); await ui.fullTime(page);
    await page.reload(); await expect(page.locator('#quickCard')).toContainText('Unsaved match'); await expect(page.locator('#quickCard')).toContainText('Windsor 5 – 0 Visitors');
    await page.locator('#quickCard [data-click="quickSave"][data-args=\'["signin"]\']').click();
    await expect(page.locator('#authSaveNote')).toContainText('Windsor 5 – 0 Visitors');
    await page.locator('#siEmail').fill('coach@example.com'); await page.locator('#siPass').fill('password1'); await page.locator('#av-signin .auth-cta').first().click();
    await expect(page.locator('#pg-auth')).not.toHaveClass(/open/);
    await expect(page.locator('#recentList')).toContainText('Windsor vs Visitors');
    expect(await page.evaluate(() => localStorage.getItem('rk3_pending_save'))).toBeNull();
  });
});
