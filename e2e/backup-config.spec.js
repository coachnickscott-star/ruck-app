// The two shipped-or-shippable configurations of cloud backup, asserted explicitly (run with RC_E2E_BACKUP=off|on; default off = what ships today).
const { test, expect, BACKUP_ON, openHome } = require('./fixtures');
const rpcCalls = net => net.calls.filter(c => /\/rpc\/sync_/.test(c.path));

test.describe(BACKUP_ON ? 'backup ENABLED configuration' : 'backup DISABLED configuration (shipped default)', () => {
  test.beforeEach(async ({ page, signedIn }) => { await openHome(page); });   // in the enabled configuration openHome taps "Not now" on the real prompt and asserts names are unticked
  if (BACKUP_ON) {
    test('the coach is asked once; declining keeps everything local and the Settings section offers backup (off), with names still opt-in', async ({ page, net }) => {
      await page.locator('.home-cog').click(); await expect(page.locator('#syncSection')).toBeVisible(); await expect(page.locator('#syncStatus')).toContainText('Off');
      await expect(page.locator('#syncToggleLbl')).toHaveText(/Turn on backup/); expect(rpcCalls(net), 'nothing is uploaded or pulled until the coach opts in').toEqual([]);
      await page.reload(); await expect(page.locator('#pg-auth')).not.toHaveClass(/open/); await expect(page.locator('#dlg-sync-consent')).not.toHaveClass(/show/);   // not asked again
      await page.locator('.home-cog').click(); await page.locator('#syncToggleLbl').dispatchEvent('click'); await expect(page.locator('#dlg-sync-consent')).toHaveClass(/show/); await expect(page.locator('#scNames')).not.toBeChecked();   // re-offered on request, names still default OFF
    });
  } else {
    test('no backup prompt, no backup section, and no backup call is ever made', async ({ page, net }) => {
      await expect(page.locator('#dlg-sync-consent')).not.toHaveClass(/show/);
      await page.locator('.home-cog').click(); await expect(page.locator('#pg-settings')).toHaveClass(/open/); await expect(page.locator('#syncSection')).toBeHidden();
      await page.waitForTimeout(400); expect(rpcCalls(net)).toEqual([]);
    });
  }
});
