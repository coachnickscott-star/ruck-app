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

  test('no permanent Undo strip; Edit → Undo last event names the event, is ≥44pt and has a clear accessible name', async ({ page }) => {
    await ui.startMatch(page); await ui.play(page); await expect(page.locator('#undoBtn')).toHaveCount(0); await expect(page.locator('.scoring-card')).toHaveCount(0);
    await ui.tryScore(page, 'for', 4, 'none'); await page.locator('#tlEdit').click();
    await expect(page.locator('#tleUndo')).toHaveText(/^Undo last event · Try/); const box = await page.locator('#tleUndo').boundingBox(); expect(box.height).toBeGreaterThanOrEqual(44);
    await expect(page.locator('#tleUndo')).toHaveAttribute('aria-label', /^Undo last event: Try/);
    await page.locator('#tleUndo').click(); await page.locator('#tlEdit').click(); await expect(page.locator('#tleUndo')).toHaveText('Undo last event'); await expect(page.locator('#tleUndo')).toBeDisabled();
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
