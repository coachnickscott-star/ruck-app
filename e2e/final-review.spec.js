// 1.0.2 Build 9 final review: the ten review screenshots (RC_SHOTS=1), measured tap counts, and "no scrolling on an iPhone SE" checks.
const fs = require('fs'), path = require('path');
const { test, expect, openHome, ui } = require('./fixtures');
const DIR = path.join(__dirname, '..', 'docs', 'screenshots', 'final');
const SHOTS = process.env.RC_SHOTS === '1';
const shot = async (page, name, info, scheme) => { if (!SHOTS) return; await page.waitForFunction(() => document.getAnimations().length === 0, null, { timeout: 5000 }).catch(() => {}); await page.waitForTimeout(450); fs.mkdirSync(DIR, { recursive: true }); await page.screenshot({ path: path.join(DIR, info.project.name.split('-')[1] + '-' + scheme + '-' + name + '.png') }); };
const inView = async (page, sel) => { const r = await page.locator(sel).boundingBox(), vp = page.viewportSize(); return !!r && r.y >= 0 && r.y + r.height <= vp.height + 1 && r.x >= 0 && r.x + r.width <= vp.width + 1; };
const overflowX = page => page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - innerWidth));
const squad = page => page.evaluate(() => { M.myKickers = []; M.mySquad = Array.from({ length: 23 }, (_, i) => ({ num: i + 1, name: i === 13 ? 'George M' : i === 9 ? 'Ann Kick' : 'Player ' + (i + 1) })); persistMatch(); renderScoring(); });

for (const scheme of ['light', 'dark']) {
  test.describe(scheme, () => {
    test.use({ colorScheme: scheme });
    test.beforeEach(async ({ page, signedIn }) => { await openHome(page); });

    test('review screenshots + every panel fits on screen without scrolling', async ({ page }, info) => {
      await ui.startMatch(page, { home: 'Windsor DXV', away: 'Maidenhead 2' }); await ui.play(page); await squad(page);
      await shot(page, '01-normal-match-screen', info, scheme);
      await ui.yellowCard(page, 'for', 3);
      await page.locator('#quickFor').click(); await expect(page.locator('#scorerGrid')).toBeVisible();
      const must = ['#scoreMyName', '#scoreOppName', '#scoreFor', '#scoreAg', '#timerDisp', '#ycPillsFor .yc-pill', '#spReturn', '#spPenTry', '#scorerGrid .sc-unk', '#scorerGrid .sc-other', '#scorerGrid button:text-is("1")', '#scorerGrid button:text-is("23")'];
      for (const s of must) expect(await inView(page, s), 'scorer step on screen: ' + s).toBe(true);
      expect(await overflowX(page)).toBe(0);
      await shot(page, '02-home-scorer-selection', info, scheme); await shot(page, '10-yellow-card-with-scoring', info, scheme);
      await ui.pickPlayer(page, 'scorerGrid', 14); await expect(page.locator('#spChangeScorer')).toHaveText('Try · #14 George M · Change');
      for (const s of ['#spMade', '#spMissed', '#spNone', '#spReturn', '#spClock', '#spChangeScorer']) expect(await inView(page, s), 'conversion step on screen: ' + s).toBe(true);
      await shot(page, '04-conversion-countdown', info, scheme);
      await page.locator('#spMissed').click(); await expect(page.locator('#kickerGrid')).toBeVisible();
      await page.locator('#spReturn').click();                                                         // leave the kicker step: outstanding
      await expect(page.locator('#outList .out-chip')).toHaveCount(1); await shot(page, '07-outstanding-score-recovery', info, scheme);
      await page.locator('#outList .out-chip').first().click(); await expect(page.locator('#kickerGrid')).toBeVisible();
      for (const s of ['#kickerGrid .sc-unk', '#kickerGrid .sc-other', '#kickerGrid button:text-is("23")', '#spReturn']) expect(await inView(page, s), 'kicker step on screen: ' + s).toBe(true);
      await shot(page, '05-kicker-selection', info, scheme);
      await ui.pickPlayer(page, 'kickerGrid', 10); await expect(page.locator('#scorePanel')).toBeHidden();
      await expect(page.locator('#undoBar')).toBeVisible(); await shot(page, '09-temporary-undo', info, scheme);
      await page.locator('#goalAg').click(); await expect(page.locator('#goalPanel')).toBeVisible();
      for (const s of ['#gpPen', '#gpDrop', '#gpCancel']) expect(await inView(page, s), 'goal chooser on screen: ' + s).toBe(true);
      await shot(page, '06-three-point-chooser', info, scheme); await page.locator('#gpCancel').click();
      await page.locator('#tlEdit').click(); await expect(page.locator('#ovl-tl-edit')).toHaveClass(/show/); await shot(page, '08-timeline-edit-menu', info, scheme);
    });

    test('opposition scorer selection without a team sheet', async ({ page }, info) => {
      await ui.startMatch(page, { home: 'Windsor DXV', away: 'Maidenhead 2' }); await ui.play(page);
      await page.locator('#quickAg').click(); await expect(page.locator('#scorerGrid button')).toHaveCount(25);
      for (const s of ['#spReturn', '#spPenTry', '#scorerGrid .sc-unk', '#scorerGrid button:text-is("23")']) expect(await inView(page, s), s).toBe(true);
      await shot(page, '03-opposition-scorer-no-team-sheet', info, scheme);
    });
  });
}

test('measured tap counts for the principal workflows', async ({ page, signedIn }, info) => {
  await openHome(page); await ui.startMatch(page); await ui.play(page);
  const counts = {}; let n = 0; const tap = async s => { n++; await page.locator(s).click(); };
  const run = async (name, fn) => { n = 0; await fn(); counts[name] = n; await page.waitForTimeout(30); };
  await page.evaluate(() => { M.myKickers = [{ num: 10, name: 'Ann Kick' }]; persistMatch(); renderScoring(); });
  await run('home try, scorer, conversion made (single designated kicker)', async () => { await tap('#quickFor'); await tap('#scorerGrid button:text-is("9")'); await tap('#spMade'); });
  await run('home try, Unknown scorer, no attempt', async () => { await tap('#quickFor'); await tap('#scorerGrid .sc-unk'); await tap('#spNone'); });
  await run('opposition try, scorer number, conversion made, kicker number', async () => { await tap('#quickAg'); await tap('#scorerGrid button:text-is("14")'); await tap('#spMade'); await tap('#kickerGrid button:text-is("10")'); });
  await run('opposition try, Unknown scorer, no attempt', async () => { await tap('#quickAg'); await tap('#scorerGrid .sc-unk'); await tap('#spNone'); });
  await run('penalty try (either team)', async () => { await tap('#quickFor'); await tap('#spPenTry'); });
  await run('home penalty goal, single designated kicker (auto)', async () => { await tap('#goalFor'); await tap('#gpPen'); });
  await run('home drop goal, kicker number', async () => { await tap('#goalFor'); await tap('#gpDrop'); await tap('#kickerGrid button:text-is("15")'); });
  await run('opposition penalty goal, Unknown kicker', async () => { await tap('#goalAg'); await tap('#gpPen'); await tap('#kickerGrid .sc-unk'); });
  await run('Edit → Undo last event', async () => { await tap('#tlEdit'); await tap('#tleUndo'); });
  expect(counts['home try, scorer, conversion made (single designated kicker)']).toBe(3);
  expect(counts['penalty try (either team)']).toBe(2); expect(counts['home penalty goal, single designated kicker (auto)']).toBe(2);
  if (SHOTS) { fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(path.join(DIR, 'tap-counts.json'), JSON.stringify(counts, null, 2)); }
  console.log('TAP COUNTS ' + JSON.stringify(counts));
});

// The Undo score notice must never cover scoring controls, in any panel step, on any screen.
test('the temporary Undo notice never obscures the open scoring panel (all steps, with a yellow card showing)', async ({ page, signedIn }) => {
  await openHome(page); await ui.startMatch(page, { home: 'Windsor DXV', away: 'Maidenhead 2' }); await ui.play(page); await squad(page); await ui.yellowCard(page, 'for', 3);
  const clear = async (sel, what) => { const bar = await page.locator('#undoBar').boundingBox(), r = await page.locator(sel).last().boundingBox(); expect(r.y + r.height, what + ': ' + sel + ' ends above the notice').toBeLessThanOrEqual(bar.y + 0.5); };
  await page.locator('#quickFor').click(); await expect(page.locator('#undoBar')).toBeVisible();
  await clear('#scorerGrid button', 'scorer step'); await clear('#spReturn', 'scorer step');
  await ui.pickPlayer(page, 'scorerGrid', 14); await clear('#spReturn', 'conversion step'); await clear('#spNone', 'conversion step');
  await page.locator('#spMissed').click(); await expect(page.locator('#kickerGrid')).toBeVisible(); await expect(page.locator('#undoBar')).toBeVisible();
  await clear('#kickerGrid button', 'kicker step'); await clear('#spReturn', 'kicker step');
});

test('the Undo notice steps aside while the Edit sheet is open so Cancel is never covered', async ({ page, signedIn }) => {
  await openHome(page); await ui.startMatch(page); await ui.play(page);
  await page.locator('#quickFor').click(); await page.locator('#spReturn').click(); await expect(page.locator('#undoBar')).toBeVisible();
  await page.locator('#tlEdit').click(); await expect(page.locator('#ovl-tl-edit')).toHaveClass(/show/); await expect(page.locator('#undoBar')).toBeHidden();
  const c = await page.locator('#tleCancel').boundingBox(), vp = page.viewportSize(); expect(c.y + c.height).toBeLessThanOrEqual(vp.height);
  await page.locator('#tleCancel').click(); await expect(page.locator('#undoBar')).toBeVisible();
});
