// Club, team and team-sheet preparation in real WebKit at three iPhone sizes (network mocked; nothing real is touched).
const AxeBuilder = require('@axe-core/playwright').default;
const { test, expect, openHome, ui } = require('./fixtures');

async function smallTargets(page, scope) {
  return page.evaluate(scope => {
    const out = [], root = document.querySelector(scope);
    root.querySelectorAll('button, select, input:not([type="hidden"]):not([type="checkbox"]):not([type="file"]), [data-click], [data-act], label.set-row').forEach(el => {
      if (el.closest('.ovl:not(.show), .dlg-overlay:not(.show), .page:not(.open)')) return;
      const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || cs.display === 'none') return;
      const r = el.getBoundingClientRect(); if (!r.width || !r.height || (el.tagName === 'INPUT' && el.closest('label'))) return;
      if (Math.min(r.width, r.height) < 43.5) out.push((el.id ? '#' + el.id : el.tagName.toLowerCase() + '.' + String(el.className).split(' ')[0]) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
    });
    return out;
  }, scope);
}
async function axe(page, label) {
  await page.waitForTimeout(350); let v = [];
  for (let i = 0; i < 3; i++) {
    await page.waitForFunction(() => document.getAnimations().length === 0, null, { timeout: 5000 }).catch(() => {}); await page.waitForTimeout(150 * (i + 1));
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).disableRules(['region', 'landmark-one-main', 'page-has-heading-one']).analyze();
    v = r.violations.map(x => x.id + ': ' + x.nodes.slice(0, 3).map(n => n.target.join(' ')).join(' | ')); if (!v.length) break;
  }
  expect.soft(v, label).toEqual([]);
}
const fillSquad = async (page, n, prefix = 'Player') => { for (let i = 1; i <= n; i++) await page.locator('#sq_' + i).fill(prefix + ' ' + i); };

test.describe('team and team-sheet preparation', () => {
  test.beforeEach(async ({ page, signedIn }) => { await openHome(page); });

  test('a returning coach: create club + default team + sheet once; every later match needs one tap on Start, and previous opponents are one tap away', async ({ page }) => {
    await page.locator('[data-click="openAddTeam"]').first().click(); await expect(page.locator('#pg-team-edit')).toHaveClass(/open/);
    await page.locator('#teTeamName').fill('Reading II'); await page.locator('#teClub').fill('Reading RFC');
    await expect(page.locator('#teDefault')).toBeChecked();          // the first team is the default
    await page.locator('#teSheetName').fill('Saturday XV'); await fillSquad(page, 15);
    await page.locator('#pg-team-edit .nb.r').click(); await expect(page.locator('#pg-team-edit')).not.toHaveClass(/open/);
    await expect(page.locator('#teamListHome')).toContainText('Reading II'); await expect(page.locator('#teamListHome .def-pill')).toHaveText('Default'); await expect(page.locator('#teamListHome')).toContainText('1 sheet');
    for (const opp of ['Henley', 'Marlow']) {
      await page.locator('.home-card .home-cta').first().click(); await expect(page.locator('#pg-setup')).toHaveClass(/open/);
      await expect(page.locator('#setupForSel')).not.toHaveValue(''); await expect(page.locator('#setupForSheetRow')).toBeVisible(); await expect(page.locator('#setupForSheet')).toContainText('Saturday XV');
      await page.locator('#setupAgSel').selectOption('_other'); await page.waitForTimeout(80); await page.locator('#setupAgName').fill(opp);
      await page.locator('[data-click="startMatch"]').click(); await expect(page.locator('#pg-match')).toHaveClass(/open/); await expect(page.locator('#matchTitle')).toHaveText('Reading II vs ' + opp);
      await ui.play(page); await ui.tryScore(page, 'for', 4, 'none'); await ui.halfTime(page); await ui.secondHalf(page); await ui.fullTime(page);
      await page.locator('#ftBanner [data-click="returnHome"]').click(); await expect(page.locator('#pg-match')).not.toHaveClass(/open/);
    }
    await page.locator('.home-card .home-cta').first().click();
    await expect(page.locator('#oppSuggest')).toContainText('Marlow'); await expect(page.locator('#oppSuggest')).toContainText('Henley');
    await page.locator('#oppSuggest .chip', { hasText: 'Henley' }).click(); await expect(page.locator('#setupAgName')).toHaveValue('Henley');
    expect(await page.evaluate(() => Object.keys(localStorage).filter(k => /^rk3u_.*_teams$/.test(k)).length)).toBe(1);
  });

  test('club suggestions come from saved teams while offline; typing a new club is always possible (manual entry)', async ({ page, net }) => {
    await page.evaluate(() => { S.teams.push({ id: 't1', name: 'Reading II', club: 'Reading RFC', league: '', squad: [], kickers: [] }); saveTeams(); renderHome(); });
    net.down = true;
    await page.locator('.home-card .home-cta').first().click(); await page.locator('#setupForSel').selectOption('_other'); await page.waitForTimeout(80);
    await page.locator('#setupForName').pressSequentially('Read'); await expect(page.locator('#clubAcDrop')).toBeVisible(); await expect(page.locator('#clubAcDrop .club-sug-item').first()).toHaveText('Reading RFC');
    await page.locator('#setupForName').fill('Totally New RFC'); await page.locator('#setupAgSel').selectOption('_other'); await page.waitForTimeout(80); await page.locator('#setupAgName').fill('Someone');
    await page.locator('[data-click="startMatch"]').click(); await expect(page.locator('#matchTitle')).toHaveText('Totally New RFC vs Someone');
  });

  test('import from a file shows a review screen first; nothing is added until confirmed', async ({ page }) => {
    await page.locator('[data-click="openAddTeam"]').first().click(); await page.locator('#teTeamName').fill('Reds');
    const chooser = page.waitForEvent('filechooser'); await page.locator('#sheetsCard [data-click="triggerSheetUpload"]').click();
    await (await chooser).setFiles({ name: 'sheet.txt', mimeType: 'text/plain', buffer: Buffer.from('1 Tom Smith\n2 Jack Jones\n3 Ben Lee\nSubs: Sam Hill') });
    await expect(page.locator('#ovl-import-review')).toHaveClass(/show/); await expect(page.locator('#irList .ir-row')).toHaveCount(4); await expect(page.locator('#sq_1')).toHaveValue('');
    await page.locator('#ir_m1').fill('Jack Jones Jr'); await page.locator('#ir_c3').uncheck();
    await page.locator('#irOk').click(); await expect(page.locator('#ovl-import-review')).not.toHaveClass(/show/);
    await expect(page.locator('#sq_2')).toHaveValue('Jack Jones Jr'); await expect(page.locator('#sq_16')).toHaveValue('');
  });

  test('accessibility and 44pt targets: team editor with sheets, setup with sheet + opponents, import review', async ({ page }) => {
    await page.evaluate(() => { S.teams.push({ id: 't1', name: 'Reading II', club: 'Reading RFC', league: '', isDefault: true, squad: [{ num: 1, name: 'Ann' }], kickers: [], sheets: [{ id: 's1', name: 'Week 1', squad: [{ num: 1, name: 'Ann' }], kickers: [], updatedAt: 1, usedAt: 2 }, { id: 's2', name: 'Week 2', squad: [{ num: 1, name: 'Bo' }], kickers: [], updatedAt: 3, usedAt: 0 }] }); saveTeams();
      store.addMatch({ id: 'm1', savedAt: '2026-01-01T10:00:00Z', myTeam: 'Reading II', opp: 'Henley', scFor: 1, scAg: 0, evs: [] }); renderHome(); });
    await page.evaluate(() => openEditTeam('t1')); await expect(page.locator('#sheetList .sheet-row')).toHaveCount(2);
    await axe(page, 'team editor'); expect.soft(await smallTargets(page, '#pg-team-edit'), 'team editor targets').toEqual([]);
    await page.evaluate(() => { closePage('pg-team-edit'); openSetup(); }); await expect(page.locator('#oppSuggest')).toContainText('Henley');
    await axe(page, 'match setup'); expect.soft(await smallTargets(page, '#pg-setup'), 'setup targets').toEqual([]);
    await page.evaluate(() => { openImportReview([{ num: 1, name: 'Tom Smith' }, { num: 1, name: 'Dup' }, { num: 40, name: 'Far' }], 'for', ['Check these.']); }); await expect(page.locator('#ovl-import-review')).toHaveClass(/show/);
    await axe(page, 'import review'); expect.soft(await smallTargets(page, '#ovl-import-review'), 'review targets').toEqual([]);
  });
});
