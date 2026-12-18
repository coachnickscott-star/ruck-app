// Live-match visual refinements in real WebKit: pulsing halo before kick-off (stops at start, off for reduced motion), SVG undo, single status.
const { test, expect, openHome, ui } = require('./fixtures');
const anim = page => page.locator('#mainBtn').evaluate(el => getComputedStyle(el).animationName);

test.describe('live match polish', () => {
  test.beforeEach(async ({ page, signedIn }) => { await openHome(page); });

  test('halo pulses before kick-off, stops immediately at start, never returns; status is one concise line; duration is kept', async ({ page }) => {
    await ui.startMatch(page, { half: '35' });
    await expect(page.locator('#timerLbl')).toHaveText('35 min halves'); await expect(page.locator('#pg-match')).not.toContainText('Tap');
    expect(await anim(page)).toBe('goHalo');
    await ui.play(page); expect(await anim(page)).toBe('none'); await expect(page.locator('#timerLbl')).toHaveText('1st half');
    await ui.pause(page); await expect(page.locator('#timerLbl')).toHaveText('Paused · 1st half'); expect(await anim(page)).toBe('none');
    await ui.play(page); await ui.halfTime(page); await expect(page.locator('#timerLbl')).toHaveText('Half time');
    await ui.secondHalf(page); await expect(page.locator('#timerLbl')).toHaveText('2nd half');
  });

  test('reduced motion: no animation at all, a static soft ring instead', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' }); await ui.startMatch(page);
    expect(await anim(page)).toBe('none'); expect(await page.locator('#mainBtn').evaluate(el => getComputedStyle(el).boxShadow)).toContain('0px 0px 0px 6px');
  });

  test('undo shows a clean SVG icon with the contextual text; the button is still ≥44pt and its name is just the text', async ({ page }) => {
    await ui.startMatch(page); await ui.play(page); await expect(page.locator('#undoBtn svg.undo-ic')).toBeVisible();
    await ui.tryScore(page, 'for', 4, 'none'); await expect(page.locator('#undoBtn .undo-tx')).toHaveText(/^Undo: Try/);
    const box = await page.locator('#undoBtn').boundingBox(); expect(box.height).toBeGreaterThanOrEqual(44);
    expect((await page.locator('#undoBtn').innerText()).trim()).toMatch(/^Undo: Try/);
    await page.locator('#undoBtn').click(); await expect(page.locator('#undoBtn .undo-tx')).toHaveText('Undo last event');
  });
});
