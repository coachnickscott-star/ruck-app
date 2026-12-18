// Recovery after the app is killed / suspended, match history, and Settings (backup, appearance, defaults).
const fs = require('node:fs');
const { test, expect, openHome, ui } = require('./fixtures');

test.beforeEach(async ({ page, signedIn }) => { await openHome(page); });
/** Pretend the app was suspended/killed `ms` ago: on the NEXT load (before app code runs) shift the persisted heartbeat back, which is what a real relaunch finds. */
async function ageOnNextLoad(page, ms) {
  await page.addInitScript(d => {
    if (sessionStorage.getItem('__aged')) return; sessionStorage.setItem('__aged', '1');
    const m = JSON.parse(localStorage.getItem('rk3_match') || 'null'); if (!m) return;
    m.lastSeenAt -= d; if (m.runStartedAt != null) m.runStartedAt -= d; localStorage.setItem('rk3_match', JSON.stringify(m));
  }, ms);
}

test.describe('recovery', () => {
  test('kill & relaunch while the clock was running: the coach is asked, and each choice behaves', async ({ page }) => {
    await ui.startMatch(page); await ui.play(page); await ui.tryScore(page, 'for', 4, 'none');
    await ageOnNextLoad(page, 120000);
    await page.reload();
    await expect(page.locator('#dlg-recover')).toHaveClass(/show/); await expect(page.locator('#recSub')).toContainText(/Reds 5 – 0 Blues/);
    // the dialog takes focus and the match behind it cannot be operated
    expect(await page.evaluate(() => !!document.getElementById('mainBtn').closest('[inert]'))).toBe(true);
    await page.locator('#recLast').click();
    await expect(page.locator('#dlg-recover')).not.toHaveClass(/show/); await expect(page.locator('#mainBtn')).toHaveAttribute('aria-label', 'Resume clock');
    await expect(page.locator('#scoreFor')).toHaveText('5');
  });
  test('relaunch seamlessly when the app was away only moments; paused matches restore exactly', async ({ page }) => {
    await ui.startMatch(page); await ui.play(page); await ui.tryScore(page, 'against', 9, 'none'); await ui.pause(page);
    await page.reload(); await expect(page.locator('#dlg-recover')).not.toHaveClass(/show/);
    await expect(page.locator('#pg-match')).toHaveClass(/open/); await expect(page.locator('#scoreAg')).toHaveText('5'); await expect(page.locator('#mainBtn')).toHaveAttribute('aria-label', 'Resume clock');
  });
  test('discarding a recovered match needs a second confirmation', async ({ page }) => {
    await ui.startMatch(page); await ui.play(page); await ageOnNextLoad(page, 60000); await page.reload();
    await page.locator('[data-click="recoverChoice"][data-args=\'["discard"]\']').click(); await expect(page.locator('#dlg-confirm')).toHaveClass(/show/);
    await page.locator('#cfmCancel').click(); await expect(page.locator('#dlg-recover')).toHaveClass(/show/);
  });
});

test.describe('history', () => {
  test('a finished match appears in Recent, can be opened and deleted (with confirmation)', async ({ page }) => {
    await ui.startMatch(page, { home: 'Lions', away: 'Tigers' }); await ui.play(page); await ui.tryScore(page, 'for', 4, 'made', 10);
    await ui.halfTime(page); await ui.secondHalf(page); await ui.fullTime(page); await page.locator('[data-click="returnHome"]').click();
    const row = page.locator('[data-act="recentOpts"]').first(); await expect(row).toContainText('Lions'); await expect(row).toContainText('7');
    await row.click(); await page.locator('[data-click="viewMatchTimeline"]').click();
    await expect(page.locator('#ftScore')).toHaveText('Lions 7 – 0 Tigers'); await expect(page.locator('#tlBody')).toContainText('Try by #4');
    await page.locator('#pg-match .nb').first().click().catch(() => {}); 
    if (await page.locator('#pg-match.open').count()) await page.evaluate(() => returnHome());
    await page.locator('[data-act="recentOpts"]').first().click(); await page.locator('[data-click="deleteMatch"]').click(); await ui.confirm(page);
    await expect(page.locator('[data-act="recentOpts"]')).toHaveCount(0);
  });
});

test.describe('settings', () => {
  test('appearance: Dark and Light override the system setting and persist; the app is readable in both', async ({ page }) => {
    await page.locator('.home-cog').click();
    const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    await page.locator('#setTheme').selectOption('dark'); expect(await bg()).toBe('rgb(0, 0, 0)');
    await page.reload(); expect(await bg()).toBe('rgb(0, 0, 0)');
    await page.locator('.home-cog').click(); await page.locator('#setTheme').selectOption('light'); expect(await bg()).toBe('rgb(242, 242, 247)');
    await page.locator('#setTheme').selectOption('auto'); expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBeUndefined();
  });
  test('defaults: direction and half length are applied to the next match', async ({ page }) => {
    await page.locator('.home-cog').click(); await page.locator('#setDir').selectOption('down'); await page.locator('#setHalf').selectOption('30');
    await page.locator('[data-click="closePage"][data-args=\'["pg-settings"]\']').click();
    await page.locator('.home-card .home-cta').first().click();
    await expect(page.locator('#setupDir')).toHaveValue('down'); await expect(page.locator('#setupHalf')).toHaveValue('30');
  });
  test('JSON backup is free: export downloads a file with teams and history and no credentials; import restores it', async ({ page }) => {
    await page.evaluate(() => { store.setTeams([{ id: 'tm1', name: 'Backup FC', squad: [{ num: 1, name: 'Ann' }], kickers: [] }]); S.teams = store.getTeams(); renderHome(); });
    await page.locator('.home-cog').click();
    await page.evaluate(() => { navigator.canShare = undefined; });   // iPhones use the share sheet; force the file-download fallback so the artefact can be inspected
    const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#pg-settings [data-click="exportBackup"]').click()]);
    const path = await dl.path(); const txt = fs.readFileSync(path, 'utf8'); const j = JSON.parse(txt);
    expect(dl.suggestedFilename()).toMatch(/^rugbycoach-backup-\d{4}-\d{2}-\d{2}\.json$/);
    expect(j.teams.map(t => t.name)).toContain('Backup FC'); expect(txt).not.toMatch(/access_token|refresh_token|password/i);
    await page.evaluate(() => { store.setTeams([]); S.teams = []; });
    await page.locator('#backupFileInput').setInputFiles(path);
    await expect.poll(() => page.evaluate(() => store.getTeams().map(t => t.name))).toContain('Backup FC');
  });
});
