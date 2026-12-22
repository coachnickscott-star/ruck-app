// 1.0.2 Build 9 in real WebKit at three iPhone sizes, light and dark: tappable clock, + Goal, timeline Edit, layout.
const AxeBuilder = require('@axe-core/playwright').default;
const fs = require('fs'), path = require('path');
const { test, expect, openHome, ui } = require('./fixtures');
const DIR = path.join(__dirname, '..', 'docs', 'screenshots', 'build9');
const SHOTS = process.env.RC_SHOTS === '1';
const shot = async (page, name, info, scheme) => { if (!SHOTS) return; await page.waitForFunction(() => document.getAnimations().length === 0, null, { timeout: 5000 }).catch(() => {}); await page.waitForTimeout(450); fs.mkdirSync(DIR, { recursive: true }); await page.screenshot({ path: path.join(DIR, info.project.name.split('-')[1] + '-' + scheme + '-' + name + '.png') }); };
const overflowX = page => page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - innerWidth));
const small = (page, scope) => page.evaluate(scope => { const out = []; document.querySelector(scope).querySelectorAll('button,[data-click],select,input').forEach(el => { if (el.closest('.ovl:not(.show),.dlg-overlay:not(.show)')) return; const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden' || el.closest('[hidden]')) return; const r = el.getBoundingClientRect(); if (!r.width || !r.height) return; if (Math.min(r.width, r.height) < 43.5) out.push((el.id || el.className) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height)); }); return out; }, scope);
async function axe(page, label) { await page.waitForTimeout(400); await page.waitForFunction(() => document.getAnimations().length === 0, null, { timeout: 5000 }).catch(() => {}); const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).disableRules(['region', 'landmark-one-main', 'page-has-heading-one']).analyze(); expect.soft(r.violations.map(x => x.id + ': ' + x.nodes.slice(0, 3).map(n => n.target.join(' ')).join(' | ')), label).toEqual([]); }
const inView = async (page, sel) => { const r = await page.locator(sel).boundingBox(), vp = page.viewportSize(); return !!r && r.y >= 0 && r.y + r.height <= vp.height + 1 && r.x >= 0 && r.x + r.width <= vp.width + 1; };

for (const scheme of ['light', 'dark']) {
  test.describe(scheme, () => {
    test.use({ colorScheme: scheme });
    test.beforeEach(async ({ page, signedIn }) => { await openHome(page); });

    test('clock: tap opens the prefilled dialog, no pause, Cancel/Save, no extra visible text; controls and half indicator preserved', async ({ page }, info) => {
      await ui.startMatch(page, { home: 'Windsor DXV', away: 'Maidenhead 2' });
      await expect(page.locator('#clockTap')).toBeDisabled();                                         // nothing to adjust before kick-off
      await ui.play(page);
      await expect(page.getByText('Adjust clock')).toHaveCount(0);
      await expect(page.locator('#timerLbl')).toHaveText('1st half'); await expect(page.locator('#halfBtn')).toBeVisible(); await expect(page.locator('#ycBtn')).toBeVisible(); await expect(page.locator('#mainBtn')).toBeVisible();
      const box = await page.locator('#clockTap').boundingBox(); expect(box.height).toBeGreaterThanOrEqual(44);
      await page.locator('#clockTap').click(); await expect(page.locator('#dlg-clock')).toHaveClass(/show/);
      await expect(page.locator('#clkMin')).toHaveValue(/^\d+$/); await shot(page, '04-clock-dialog', info, scheme);
      expect(await page.evaluate(() => M.phase)).toBe('running');
      await page.locator('#clkCancel').click(); await expect(page.locator('#dlg-clock')).not.toHaveClass(/show/);
      await page.locator('#clockTap').click(); await page.locator('#clkMin').fill('23'); await page.locator('#clkSec').fill('05'); await page.locator('[data-click="applyClockDialog"]').click();
      await expect(page.locator('#timerDisp')).toHaveText(/^23:0[5-9]$/); expect(await page.evaluate(() => M.phase)).toBe('running');
      await ui.pause(page); await page.locator('#clockTap').click(); await expect(page.locator('#clkMin')).toHaveValue('23'); await page.locator('#clkCancel').click();
      expect(await page.evaluate(() => M.phase)).toBe('paused');
    });

    test('goal: + Goal → panel (Penalty goal / Drop goal / Return) → points only after the type; hit areas ≥ 44; scoreboard stays visible', async ({ page }, info) => {
      await ui.startMatch(page, { home: 'Windsor DXV', away: 'Maidenhead 2' }); await ui.play(page);
      await page.evaluate(() => { M.myKickers = [{ num: 10, name: 'Ann Kick' }]; M.mySquad = Array.from({ length: 23 }, (_, i) => ({ num: i + 1, name: i === 9 ? 'Ann Kick' : 'Player ' + (i + 1) })); persistMatch(); renderScoring(); });
      await expect(page.locator('#goalFor')).toHaveText('+3'); await expect(page.locator('#goalAg')).toHaveText('+3'); await expect(page.locator('#quickFor')).toHaveText('+5'); await expect(page.locator('#quickAg')).toHaveText('+5');
      await page.locator('#goalAg').click(); await expect(page.locator('#goalPanel')).toBeVisible();
      for (const s of ['#scoreMyName', '#scoreOppName', '#scoreFor', '#scoreAg', '#timerDisp']) expect(await inView(page, s), s).toBe(true);
      expect(await small(page, '#goalPanel')).toEqual([]); expect(await overflowX(page)).toBe(0); await axe(page, 'goal panel'); await shot(page, '02-goal-selection', info, scheme);
      expect(await ui.score(page)).toEqual(['0', '0']);
      await page.keyboard.press('Escape'); await expect(page.locator('#goalPanel')).toBeHidden(); expect(await ui.score(page)).toEqual(['0', '0']);
      await ui.goal(page, 'against', 'dropgoal'); expect(await ui.score(page)).toEqual(['0', '3']); await ui.unknown(page, 'kickerGrid'); await expect(page.locator('#scorePanel')).toBeHidden();
      await ui.goal(page, 'for', 'pengoal'); expect(await ui.score(page)).toEqual(['3', '3']); await expect(page.locator('#tlBody')).toContainText('Penalty goal by Ann Kick'); await expect(page.locator('#scorePanel')).toBeHidden();
      await page.locator('#goalFor').click(); await page.locator('#gpDrop').click(); await expect(page.locator('#scorePanel')).toBeVisible(); await expect(page.locator('#kickerGrid button')).toHaveCount(25); await shot(page, '03-drop-goal-kicker', info, scheme);
      await page.locator('#spReturn').click(); expect(await page.evaluate(() => M.evs.filter(e => e.type === 'dropgoal' && e.side === 'for').length)).toBe(1);
      await expect(page.locator('#tlEditBadge')).toHaveText('(1)');
    });

    test('timeline: Edit menu → Add missed event / Review scores; outstanding count; layout with long names, cards and no overflow', async ({ page }, info) => {
      await ui.startMatch(page, { home: 'Windsor Rugby Football Club Second XV Vets', away: 'Chinnor Rugby Club Fourth XV Development' }); await ui.play(page);
      await expect(page.locator('#matchTools, #missedScore, #reviewScores')).toHaveCount(0);
      await expect(page.locator('#tlEditBadge')).toBeHidden();
      await ui.tryScore(page, 'for', 4, 'made', 10); await ui.yellowCard(page, 'for', 3); await ui.yellowCard(page, 'against', 5); await ui.yellowCard(page, 'for', 6);
      await page.locator('#quickAg').click(); await page.locator('#spReturn').click();                // one outstanding conversion
      await expect(page.locator('#tlEditBadge')).toHaveText('(1)');
      expect(await overflowX(page)).toBe(0); expect(await small(page, '#pg-match')).toEqual([]); await axe(page, 'match screen'); await shot(page, '01-normal-match-screen', info, scheme);
      await page.locator('#tlEdit').click(); await expect(page.locator('#ovl-tl-edit')).toHaveClass(/show/); expect(await small(page, '#ovl-tl-edit')).toEqual([]); await axe(page, 'edit menu'); await shot(page, '05-timeline-edit-menu', info, scheme);
      await page.locator('#tleCancel').click(); await expect(page.locator('#ovl-tl-edit')).not.toHaveClass(/show/);
      await page.locator('#tlEdit').click(); await page.locator('#tleAdd').click(); await expect(page.locator('#ovl-ev-edit')).toHaveClass(/show/); await expect(page.locator('#edTitle')).toHaveText('Log missed score');
      await page.locator('#edMin').fill('0'); await page.locator('#edPlayer').selectOption('unknown'); await page.locator('#edSave').click(); await expect(page.locator('#ovl-ev-edit')).not.toHaveClass(/show/);
      const mins = await page.evaluate(() => M.evs.filter(e => e.type !== 'sys').map(e => e.ts)); expect(mins).toEqual([...mins].sort((a, b) => a - b));
      await page.locator('#tlEdit').click(); await page.locator('#tleReview').click(); await expect(page.locator('#ovl-checks')).toHaveClass(/show/); await page.locator('#ovl-checks [data-click="closeOvl"]').click();
      await page.locator('#tlBody .tl-row', { hasText: 'Try by' }).first().click(); await expect(page.locator('#ovl-ev-opts')).toHaveClass(/show/);       // rows are still tappable
      // The Timeline gets more of the screen than before: it starts above the bottom edge on every size
      const tl = await page.locator('.tl-card').boundingBox(); expect(tl.y).toBeLessThan(page.viewportSize().height);
    });
  });
}
