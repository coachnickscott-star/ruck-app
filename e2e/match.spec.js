// Match setup, scoring, editing, yellow cards, recovery, history and settings — real taps in WebKit.
const { test, expect, openHome, ui } = require('./fixtures');

test.beforeEach(async ({ page, signedIn }) => { await openHome(page); });

test.describe('setup and scoring', () => {
  test('setup → kick-off → try + conversion, penalty goal, penalty try: score and timeline agree', async ({ page }) => {
    await ui.startMatch(page);
    await expect(page.locator('#matchTitle')).toHaveText('Reds vs Blues');
    await ui.play(page);
    await ui.tryScore(page, 'for', 4, 'made', 10); expect(await ui.score(page)).toEqual(['7', '0']);
    await ui.penaltyGoal(page, 'against', 2); expect(await ui.score(page)).toEqual(['7', '3']);
    await page.locator('#quickAg').click(); await page.locator('#whoPenaltyTry').click(); expect(await ui.score(page)).toEqual(['7', '10']);
    await expect(page.locator('#tlBody .tl-row')).toHaveCount(5);   // kick-off, try, conversion, penalty goal, penalty try
    await expect(page.locator('#tlBody')).toContainText('Conversion by #10');
  });
  test('missed conversion adds nothing; "decide later" leaves the try pending and the timeline row completes it', async ({ page }) => {
    await ui.startMatch(page); await ui.play(page);
    await ui.tryScore(page, 'for', 4, 'missed', 10); expect(await ui.score(page)).toEqual(['5', '0']);
    await ui.tryScore(page, 'for', 5, 'later'); await expect(page.locator('#tlBody .tl-pend')).toHaveCount(1);
    await page.locator('#tlBody .tl-pend').locator('xpath=ancestor::div[contains(@class,"tl-row")]').click();
    await page.locator('#evOptConv').click(); await page.locator('#ovl-conv [data-click="resolveConv"][data-args="[true]"]').click(); await ui.pickPlayer(page, 'kickerGrid', 10);
    expect(await ui.score(page)).toEqual(['12', '0']);
  });
  test('undo removes the last event', async ({ page }) => {
    await ui.startMatch(page); await ui.play(page); await ui.tryScore(page, 'for', 7, 'none');
    expect(await ui.score(page)).toEqual(['5', '0']);
    await page.locator('#undoBtn').click(); expect(await ui.score(page)).toEqual(['0', '0']);
  });
  test('the clock banks time across pause/resume and half-time; full time saves one history record', async ({ page }) => {
    await page.clock.install(); await ui.startMatch(page); await ui.play(page);
    await page.clock.fastForward('05:00'); await page.clock.runFor(300); await ui.pause(page);
    await expect(page.locator('#timerDisp')).toHaveText(/0[45]:\d\d/);
    await page.clock.fastForward('10:00'); await expect(page.locator('#timerDisp')).toHaveText(/0[45]:\d\d/);   // paused: no drift
    await ui.play(page); await ui.halfTime(page); await ui.secondHalf(page); await ui.fullTime(page);
    await expect(page.locator('#ftBanner')).toBeVisible();
    expect(await page.evaluate(() => store.getHistory().length)).toBe(1);
  });
  test('leaving a live match asks first and never changes the clock', async ({ page }) => {
    await ui.startMatch(page); await ui.play(page);
    await page.locator('#pg-match .nb').first().click(); await expect(page.locator('#dlg-leave')).toHaveClass(/show/);
    await page.locator('#leaveKeep').click(); await expect(page.locator('#dlg-leave')).not.toHaveClass(/show/);
    await expect(page.locator('#mainBtn')).toHaveAttribute('aria-label', 'Pause clock');
  });
});

test.describe('editing', () => {
  test('edit a try: team, scorer, minute and conversion — score, timeline and stats stay consistent', async ({ page }) => {
    await page.clock.install(); await ui.startMatch(page); await ui.play(page); await page.clock.fastForward('12:00');
    await ui.tryScore(page, 'for', 4, 'made', 10); expect(await ui.score(page)).toEqual(['7', '0']);
    await page.locator('#tlBody .tl-row', { hasText: 'Try by' }).click(); await page.locator('#evOptEdit').click();
    await expect(page.locator('#ovl-ev-edit')).toHaveClass(/show/);
    await page.locator('#edTeamAg').click(); await page.locator('#edPlayer').selectOption('9'); await page.locator('#edMin').fill('3');
    await page.locator('#edConv').selectOption('missed'); await page.locator('#edKicker').selectOption('2');
    await page.locator('#edSave').click();
    expect(await ui.score(page)).toEqual(['0', '5']);
    await expect(page.locator('#tlBody')).toContainText('Try by #9'); await expect(page.locator('#tlBody')).toContainText('Conversion missed by #2');
    expect(await page.evaluate(() => { const t = M.evs.find(e => e.type === 'try'); return [t.side, t.ts]; })).toEqual(['against', 180000]);
    // stats view is derived from the same events
    await page.evaluate(() => viewHalfTimeStats()); await expect(page.locator('#pg-halftime-stats')).toContainText('#9');
  });
  test('delete an event (with confirmation) and undo still work after editing', async ({ page }) => {
    await ui.startMatch(page); await ui.play(page); await ui.tryScore(page, 'for', 4, 'made', 10); await ui.tryScore(page, 'against', 7, 'none');
    await page.locator('#tlBody .tl-row', { hasText: 'Try by #4' }).click(); await page.locator('#evOptEdit').click(); await page.locator('#edTeamAg').click(); await page.locator('#edSave').click();
    expect(await ui.score(page)).toEqual(['0', '12']);
    await page.locator('#undoBtn').click(); expect(await ui.score(page)).toEqual(['0', '7']);
    await page.locator('#tlBody .tl-row', { hasText: 'Try by' }).click(); await page.locator('#ovl-ev-opts [data-click="evOptDelete"]').click(); await ui.confirm(page);
    expect(await ui.score(page)).toEqual(['0', '0']);
  });
  test('a finished match can be corrected from History and the history list shows the new score', async ({ page }) => {
    await ui.startMatch(page); await ui.play(page); await ui.tryScore(page, 'for', 4, 'made', 10); await ui.halfTime(page); await ui.secondHalf(page); await ui.fullTime(page);
    await page.locator('[data-click="returnHome"]').click();
    await expect(page.locator('#recentList, #s-home').first()).toContainText('Reds');
    await page.locator('[data-act="recentOpts"]').first().click(); await page.locator('[data-click="viewMatchTimeline"]').click();
    await page.locator('#tlBody .tl-row', { hasText: 'Try by' }).click(); await page.locator('#evOptEdit').click(); await page.locator('#edConv').selectOption('none'); await page.locator('#edSave').click();
    expect(await page.evaluate(() => store.getHistory()[0].scFor)).toBe(5);
    await expect(page.locator('#ftScore')).toHaveText('Reds 5 – 0 Blues');
  });
});

test.describe('yellow cards', () => {
  test('card timer counts playing time only: pauses with the clock, expires, "back on" pill is dismissable', async ({ page }) => {
    await page.clock.install(); await ui.startMatch(page); await ui.play(page);
    await ui.yellowCard(page, 'for', 6);
    await expect(page.locator('#ycPillsFor .yc-pill')).toHaveCount(1); await expect(page.locator('#ycPillsFor .yc-pill-time')).toContainText(/(09|10):\d\d/);
    await page.clock.fastForward('04:00'); await ui.pause(page);
    await page.clock.fastForward('20:00');                                           // paused for 20 minutes: nothing expires
    await expect(page.locator('#ycPillsFor .yc-pill')).not.toHaveClass(/expired/);
    await ui.play(page); await page.clock.fastForward('06:30'); await page.clock.runFor(500);
    await expect(page.locator('#ycPillsFor .yc-pill')).toHaveClass(/expired/);
    await page.locator('#ycPillsFor .yc-pill').click(); await expect(page.locator('#ycPillsFor .yc-pill')).toHaveCount(0);
  });
  test('two simultaneous cards (both teams) are tracked independently', async ({ page }) => {
    await ui.startMatch(page); await ui.play(page);
    await ui.yellowCard(page, 'for', 3); await ui.yellowCard(page, 'against', 8);
    await expect(page.locator('.yc-pill')).toHaveCount(2);
  });
  test('removing a card event removes its timer', async ({ page }) => {
    await ui.startMatch(page); await ui.play(page); await ui.yellowCard(page, 'for', 3);
    await page.locator('#tlBody .tl-row', { hasText: 'Yellow card' }).click(); await page.locator('#ovl-ev-opts [data-click="evOptDelete"]').click(); await ui.confirm(page);
    await expect(page.locator('.yc-pill')).toHaveCount(0);
  });
});
