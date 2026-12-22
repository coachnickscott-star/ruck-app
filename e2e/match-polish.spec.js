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
    await ui.tryScore(page, 'for', 4, 'none'); await expect(page.locator('#undoBtn .undo-tx')).toHaveText(/^Undo last event · Try/);
    const box = await page.locator('#undoBtn').boundingBox(); expect(box.height).toBeGreaterThanOrEqual(44);
    expect((await page.locator('#undoBtn').innerText()).trim()).toMatch(/^Undo last event · Try/);
    await page.locator('#undoBtn').click(); await expect(page.locator('#undoBtn .undo-tx')).toHaveText('Undo last event');
  });
});

test('full-time buttons: Share result, View Stats, View Timeline, Home — equal 8px gaps, ≥44pt, Home saves and leads back to a new match', async ({ page, signedIn }) => {
  await openHome(page); await ui.startMatch(page, { home: 'Windsor', away: 'Visitors' }); await ui.play(page); await ui.tryScore(page, 'for', 4, 'none');
  await ui.halfTime(page); await ui.secondHalf(page); await ui.fullTime(page);
  const btns = page.locator('#ftBanner .ft-btns button'); await expect(btns).toHaveText(['Share result', 'View Stats', 'View Timeline', 'Home']);
  const boxes = []; for (let i = 0; i < 4; i++) boxes.push(await btns.nth(i).boundingBox());
  for (let i = 1; i < 4; i++) expect(Math.round(boxes[i].y - (boxes[i - 1].y + boxes[i - 1].height))).toBe(8);
  boxes.forEach(b => expect(b.height).toBeGreaterThanOrEqual(44));
  await btns.nth(3).click(); await expect(page.locator('#pg-match')).not.toHaveClass(/open/); await expect(page.locator('#recentList')).toContainText('Windsor vs Visitors');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => /^rk3u_.*_hist$/.test(k)))).length)).toBe(1);
  await page.locator('.home-card .home-cta').first().click(); await expect(page.locator('#pg-setup')).toHaveClass(/open/);
});
