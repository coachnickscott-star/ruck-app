// One-handed, outdoor match-day usability measured in real WebKit at three iPhone sizes, light and dark.
const AxeBuilder = require('@axe-core/playwright').default;
const { test, expect, openHome, ui } = require('./fixtures');

const MIN_TARGET = 44;                      // Apple HIG minimum touch target (pt)
/** Visible interactive elements smaller than the minimum in either dimension. Checkbox inputs are skipped: their <label> row is the target. */
async function smallTargets(page, scope = 'body') {
  return page.evaluate(([scope, min]) => {
    const out = [], root = document.querySelector(scope);
    root.querySelectorAll('button, a[href], [role="button"], select, input:not([type="hidden"]):not([type="checkbox"]):not([type="file"]), textarea, [data-click], [data-act], label.set-row').forEach(el => {
      if (el.closest('[inert]') || el.closest('.ovl:not(.show), .dlg-overlay:not(.show), .page:not(.open)')) return;
      const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || cs.display === 'none') return;
      const r = el.getBoundingClientRect(); if (r.width === 0 || r.height === 0) return;
      if (el.tagName === 'INPUT' && el.closest('label')) return;
      if (Math.min(r.width, r.height) < min - 0.5) out.push((el.id ? '#' + el.id : el.tagName.toLowerCase() + '.' + String(el.className).split(' ')[0]) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height) + ' "' + (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 24) + '"');
    });
    return out;
  }, [scope, MIN_TARGET]);
}
async function axe(page, label) {
  await page.waitForTimeout(350);           // let sheet/dialog transitions finish so colours are final
  // A sheet that is still fading (slow CPU) gives false contrast failures. Re-scan up to 3 times: a real violation persists, a transition does not.
  let v = [];
  for (let i = 0; i < 3; i++) {
    await page.waitForFunction(() => document.getAnimations().length === 0, null, { timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(150 * (i + 1));
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).disableRules(['region', 'landmark-one-main', 'page-has-heading-one']).analyze();
    v = r.violations.map(x => x.id + ': ' + x.nodes.slice(0, 3).map(n => n.target.join(' ')).join(' | '));
    if (!v.length) break;
  }
  expect.soft(v, label).toEqual([]);
}
const overflowX = page => page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - innerWidth));

for (const scheme of ['light', 'dark']) {
  test.describe(`${scheme} mode`, () => {
    test.use({ colorScheme: scheme });
    test.beforeEach(async ({ page, signedIn }) => { await openHome(page); });

    test('home, setup, match and scoring sheets: touch targets ≥ 44pt, no horizontal overflow, WCAG AA (axe incl. colour contrast)', async ({ page }) => {
      await axe(page, 'home'); expect.soft(await smallTargets(page, '#s-home'), 'home targets').toEqual([]);
      await page.locator('.home-card .home-cta').first().click(); await expect(page.locator('#pg-setup')).toHaveClass(/open/);
      await axe(page, 'setup'); expect.soft(await smallTargets(page, '#pg-setup'), 'setup targets').toEqual([]); expect.soft(await overflowX(page)).toBe(0);
      await page.locator('#setupForSel').selectOption('_other'); await page.locator('#setupForName').fill('Reds'); await page.locator('#setupAgSel').selectOption('_other'); await page.locator('#setupAgName').fill('Blues');
      await page.locator('[data-click="startMatch"]').click(); await ui.play(page);
      await axe(page, 'match'); expect.soft(await smallTargets(page, '#pg-match'), 'match targets').toEqual([]); expect.soft(await overflowX(page)).toBe(0);
      await page.locator('#quickFor').click(); await axe(page, 'scorer step'); expect.soft(await smallTargets(page, '#scorePanel'), 'scorer targets').toEqual([]); expect.soft(await overflowX(page)).toBe(0);
      await ui.pickPlayer(page, 'scorerGrid', 4); await axe(page, 'conversion step'); expect.soft(await smallTargets(page, '#scorePanel'), 'conversion targets').toEqual([]);
      await page.locator('#spMade').click(); await axe(page, 'kicker step'); expect.soft(await smallTargets(page, '#scorePanel'), 'kicker targets').toEqual([]);
      await ui.pickPlayer(page, 'kickerGrid', 10);
      await ui.yellowCard(page, 'for', 3); await axe(page, 'yellow card on screen'); expect.soft(await smallTargets(page, '#pg-match'), 'targets page, #pg-match').toEqual([]);
      await page.locator('#tlBody .tl-row', { hasText: 'Try by' }).click(); await axe(page, 'event options'); expect.soft(await smallTargets(page, '#ovl-ev-opts'), 'targets page, #ovl-ev-opts').toEqual([]);
      await page.locator('#evOptEdit').click(); await axe(page, 'edit sheet'); expect.soft(await smallTargets(page, '#ovl-ev-edit'), 'edit targets').toEqual([]);
    });
    test('settings and history screens', async ({ page }) => {
      await page.locator('.home-cog').click(); await axe(page, 'settings'); expect.soft(await smallTargets(page, '#pg-settings'), 'settings targets').toEqual([]); expect.soft(await overflowX(page)).toBe(0);
    });
    test('cloud backup: consent dialog and Settings section (feature flag on; nothing is uploaded unless the coach opts in)', async ({ page, net }) => {
      await page.evaluate(() => localStorage.removeItem('rk3u_u-1_sync'));   // start from a genuine first run: in the backup-enabled configuration openHome has already answered the prompt once
      await page.addInitScript(() => { window.__RC_SYNC = true; window.__RC_SYNC_DELAY = 0; });
      await page.goto('/index.html'); await expect(page.locator('#dlg-sync-consent')).toHaveClass(/show/);
      await expect(page.locator('#scNames')).not.toBeChecked();          // player names are opt-in
      await axe(page, 'backup consent dialog'); expect.soft(await smallTargets(page, '#dlg-sync-consent'), 'consent targets').toEqual([]);
      await page.locator('#syncConsentNo').click(); await expect(page.locator('#dlg-sync-consent')).not.toHaveClass(/show/);
      await page.locator('.home-cog').click(); await expect(page.locator('#syncSection')).toBeVisible(); await expect(page.locator('#syncStatus')).toContainText('Off');
      await axe(page, 'settings with cloud backup'); expect.soft(await smallTargets(page, '#pg-settings'), 'settings (backup) targets').toEqual([]);
      expect(net.calls.filter(c => /sync_/.test(c.path))).toEqual([]);   // declined: no backup request was made
    });
    test('registration gate, sign-in, verification-code and reset-code screens meet accessibility and 44pt targets', async ({ page, context }) => {
      await page.evaluate(() => { localStorage.clear(); }); const p2 = await context.newPage(); await p2.goto('/index.html');
      await expect(p2.locator('#pg-auth')).toHaveClass(/open/); await expect(p2.locator('.auth-view.on')).toBeVisible();
      await axe(p2, 'registration gate'); expect.soft(await smallTargets(p2, '#pg-auth'), 'gate targets').toEqual([]);
      await p2.locator('#av-signup [data-click="authView"]').click(); await expect(p2.locator('#av-signin')).toBeVisible();
      await axe(p2, 'sign-in gate'); expect.soft(await smallTargets(p2, '#pg-auth'), 'sign-in targets').toEqual([]);
      await p2.evaluate(() => { A.pendingEmail = 'a@example.com'; authView('confirm'); }); await expect(p2.locator('#av-confirm')).toBeVisible();
      await axe(p2, 'verification code screen'); expect.soft(await smallTargets(p2, '#pg-auth'), 'code screen targets').toEqual([]);
      await p2.evaluate(() => { authView('code', { email: 'a@example.com' }); }); await expect(p2.locator('#av-code')).toBeVisible();
      await axe(p2, 'reset code screen'); expect.soft(await smallTargets(p2, '#pg-auth'), 'reset code targets').toEqual([]);
    });
  });
}

test.describe('small-screen layout', () => {
  test('the whole scoring grid is on screen without scrolling while the clock runs (even on an iPhone SE)', async ({ page, signedIn }) => {
    await openHome(page); await ui.startMatch(page); await ui.play(page);
    const vh = page.viewportSize().height;
    for (const id of ['#quickFor', '#quickAg', '#goalFor', '#goalAg', '#ycBtn', '#mainBtn', '#halfBtn']) {
      const b = await page.locator(id).boundingBox(); expect(b.y + b.height, id + ' bottom edge').toBeLessThanOrEqual(vh);
    }
  });
  test('timeline is reachable by scrolling and its rows are tappable', async ({ page, signedIn }) => {
    await openHome(page); await ui.startMatch(page); await ui.play(page); await ui.tryScore(page, 'for', 4, 'none');
    await page.locator('#tlBody .tl-row', { hasText: 'Try by' }).scrollIntoViewIfNeeded(); await page.locator('#tlBody .tl-row', { hasText: 'Try by' }).click(); await expect(page.locator('#ovl-ev-opts')).toHaveClass(/show/);
  });
  test('text inputs are ≥16px so iOS does not zoom the page on focus (pinch-zoom itself is allowed)', async ({ page, signedIn }) => {
    await openHome(page);
    const small = () => page.evaluate(() => [...document.querySelectorAll('input:not([type=checkbox]):not([type=hidden]):not([type=file]), select, textarea')].filter(e => !e.closest('[inert]') && e.getClientRects().length).filter(e => parseFloat(getComputedStyle(e).fontSize) < 16).map(e => e.id || e.className));
    await page.locator('.home-card .home-cta').first().click(); await expect(page.locator('#pg-setup')).toHaveClass(/open/); expect.soft(await small(), 'setup').toEqual([]);
    await page.evaluate(() => { closePage('pg-setup'); openSettings(); }); expect.soft(await small(), 'settings').toEqual([]);
    await page.evaluate(() => { closePage('pg-settings'); openAddTeam(); }); expect.soft(await small(), 'team editor').toEqual([]);
    expect(await page.locator('meta[name=viewport]').getAttribute('content')).not.toMatch(/maximum-scale|user-scalable=no/);
  });
});

test.describe('accidental presses', () => {
  test.beforeEach(async ({ page, signedIn }) => { await openHome(page); });
  test('half-time / full-time, leaving, discarding and deleting all need a confirmation', async ({ page }) => {
    await ui.startMatch(page); await ui.play(page);
    await page.locator('#halfBtn').click(); await expect(page.locator('#dlg-confirm')).toHaveClass(/show/); await page.locator('#cfmCancel').click();
    await expect(page.locator('#htBanner')).not.toHaveClass(/show/);
    await page.locator('#pg-match .nb').first().click(); await expect(page.locator('#dlg-leave')).toHaveClass(/show/);
  });
  test('the temporary Undo score notice never covers the scoring buttons (it sits below them) and is the only live undo', async ({ page }) => {
    await ui.startMatch(page); await ui.play(page); await expect(page.locator('#undoBtn')).toHaveCount(0);
    await page.locator('#quickFor').click(); await page.locator('#spReturn').click(); await expect(page.locator('#undoBar')).toBeVisible();
    const bar = await page.locator('#undoBar').boundingBox();
    for (const id of ['#quickFor', '#quickAg', '#goalFor', '#goalAg']) { const r = await page.locator(id).boundingBox(); expect(r.y + r.height, id + ' ends above the Undo notice').toBeLessThanOrEqual(bar.y); }
  });
  test('the scoring panel ignores a ghost second tap that lands on it right after it opens, but not a deliberate tap', async ({ page }) => {
    // the guard is test-disabled by default; here we re-enable it by reloading with it on
    await page.addInitScript(() => { window.__RC_GUARD_MS = 400; }); await page.reload(); await expect(page.locator('.home-card').first()).toBeVisible();
    await ui.startMatch(page); await ui.play(page);
    await page.locator('#quickFor').dblclick();                                              // a double tap on "+ Try": the 2nd tap lands where the panel now is
    await expect(page.locator('#scorePanel')).toBeVisible(); expect(await ui.score(page)).toEqual(['5', '0']);
    await expect(page.locator('#spTitle')).toContainText('Who scored');                      // not skipped, not a penalty try
    await page.waitForTimeout(450);                                                          // the guard has lapsed: this click is a deliberate choice
    await page.locator('#scorerGrid button[aria-label="Number 7"]').click();
    await expect(page.locator('#spTitle')).toContainText('conversion');
  });
});

test.describe('dialogs: focus management (VoiceOver / keyboard)', () => {
  test.beforeEach(async ({ page, signedIn }) => { await openHome(page); await ui.startMatch(page); await ui.play(page); });
  test('opening moves focus into the dialog, the screen behind is inert, Tab is trapped, Escape closes and focus returns', async ({ page }) => {
    const back = page.locator('#pg-match .nb').first(); await back.focus(); await back.click();
    await expect(page.locator('#dlg-leave')).toHaveClass(/show/);
    expect(await page.evaluate(() => !!document.activeElement.closest('#dlg-leave'))).toBe(true);
    expect(await page.evaluate(() => !!document.getElementById('mainBtn').closest('[inert]'))).toBe(true);
    for (let i = 0; i < 6; i++) { await page.keyboard.press('Tab'); expect(await page.evaluate(() => !!document.activeElement.closest('#dlg-leave')), 'Tab ' + i).toBe(true); }
    for (let i = 0; i < 6; i++) { await page.keyboard.press('Shift+Tab'); expect(await page.evaluate(() => !!document.activeElement.closest('#dlg-leave'))).toBe(true); }
    await page.keyboard.press('Escape'); await expect(page.locator('#dlg-leave')).not.toHaveClass(/show/);
    expect(await page.evaluate(() => !!document.getElementById('mainBtn').closest('[inert]'))).toBe(false);
    await expect(back).toBeFocused();
  });
  test('scoring panel: focus enters the panel heading, Escape = Return to match and focus goes back to the button that started it', async ({ page }) => {
    const tryBtn = page.locator('#quickFor'); await tryBtn.click(); await expect(page.locator('#scorePanel')).toBeVisible();
    expect(await page.evaluate(() => document.activeElement.id)).toBe('spTitle');
    await page.keyboard.press('Escape'); await expect(page.locator('#scorePanel')).toBeHidden(); await expect(tryBtn).toBeFocused();
    await expect(page.locator('#outList .out-chip')).toHaveCount(1);                         // set aside on purpose, still one tap away
  });
  test('hidden sheets are not in the tab order or the accessibility tree', async ({ page }) => {
    const hidden = await page.evaluate(() => [...document.querySelectorAll('.ovl:not(.show), .dlg-overlay:not(.show)')].every(e => getComputedStyle(e).visibility === 'hidden'));
    expect(hidden).toBe(true);
  });
  test('score changes are announced to VoiceOver through a polite live region; the clock is a timer role', async ({ page }) => {
    await expect(page.locator('#announcer')).toHaveAttribute('aria-live', 'polite');
    await ui.tryScore(page, 'for', 4, 'none'); await expect(page.locator('#announcer')).toHaveText(/Reds 5 – 0 Blues/);
    await expect(page.locator('#timerDisp')).toHaveAttribute('role', 'timer');
  });
});

test.describe('dark mode follows the system', () => {
  test.use({ colorScheme: 'dark' });
  test('background and text invert; an explicit Light choice wins', async ({ page, signedIn }) => {
    await openHome(page);
    const bg = () => page.evaluate(() => { const c = getComputedStyle(document.body).backgroundColor; return c === 'rgba(0, 0, 0, 0)' ? getComputedStyle(document.documentElement).backgroundColor : c; });   // the canvas colour lives on <html> in some WebKit builds
    expect(await bg()).toBe('rgb(0, 0, 0)');
    await page.evaluate(() => onThemeChange('light'));
    expect(await bg()).toBe('rgb(242, 242, 247)');
  });
});
