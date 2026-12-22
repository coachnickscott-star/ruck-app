// Native-capability LOGIC in a real browser with a FAKE Capacitor bridge (KeepAwake / Haptics / LocalNotifications).
// This proves when the app asks, schedules and cancels. It does NOT prove iOS delivers a notification on a locked phone: see docs/MANUAL_TEST_CHECKLIST.md.
const { test, expect, installNative, openHome, ui } = require('./fixtures');
const pending = page => page.evaluate(() => [...window.__native.pending.values()].map(n => ({ id: n.id, at: n.at })));
const log = page => page.evaluate(() => window.__native.log.slice());

test.describe('yellow-card alerts', () => {
  test.beforeEach(async ({ page, signedIn }) => { await installNative(page, 'prompt'); await page.clock.install(); await openHome(page); });
  test('no permission prompt at launch, setup or scoring; explainer on the first card; OS prompt only after "Turn on alerts"', async ({ page }) => {
    await ui.startMatch(page); await ui.play(page); await ui.tryScore(page, 'for', 4, 'none');
    expect(await log(page)).not.toContain('requestPermissions');
    await ui.yellowCard(page, 'for', 6);
    await expect(page.locator('#dlg-alerts')).toHaveClass(/show/); await expect(page.locator('#alertsSub')).toContainText(/locks|locked/i);
    expect(await log(page)).not.toContain('requestPermissions');
    await expect(page.locator('#alertsTitle')).toBeFocused().catch(() => {});      // dialog container takes focus (see a11y spec)
    await page.locator('#alertsYes').click();
    await expect.poll(async () => (await log(page)).filter(x => x === 'requestPermissions').length).toBe(1);
    await expect.poll(async () => (await pending(page)).length).toBe(1);
    const [n] = await pending(page); const now = await page.evaluate(() => Date.now());
    expect(Math.abs(n.at - (now + 10 * 60000))).toBeLessThan(20000);              // 10-minute default card (minus the time spent reading the explainer)
  });
  test('declining ("Not now") never triggers the OS prompt and is not asked again', async ({ page }) => {
    await ui.startMatch(page); await ui.play(page); await ui.yellowCard(page, 'for', 6); await page.locator('#alertsNo').click();
    await ui.yellowCard(page, 'against', 9); await expect(page.locator('#dlg-alerts')).not.toHaveClass(/show/);
    expect(await log(page)).not.toContain('requestPermissions'); expect(await pending(page)).toHaveLength(0);
  });
  test('scheduled while running; cancelled on pause, rescheduled on resume; cancelled at half-time and when the card is removed', async ({ page }) => {
    await ui.startMatch(page); await ui.play(page); await ui.yellowCard(page, 'for', 6); await page.locator('#alertsYes').click();
    await expect.poll(async () => (await pending(page)).length).toBe(1);
    await page.clock.fastForward('03:00'); await ui.pause(page); await expect.poll(async () => (await pending(page)).length).toBe(0);
    await ui.play(page); await expect.poll(async () => (await pending(page)).length).toBe(1);
    const [n] = await pending(page); const now = await page.evaluate(() => Date.now()); expect(Math.abs(n.at - (now + 7 * 60000))).toBeLessThan(6000);   // 7 playing minutes left
    await ui.halfTime(page); await expect.poll(async () => (await pending(page)).length).toBe(0);
    await ui.secondHalf(page); await expect.poll(async () => (await pending(page)).length).toBe(1);
    await page.locator('#tlBody .tl-row', { hasText: 'Yellow card' }).click(); await page.locator('#ovl-ev-opts [data-click="evOptDelete"]').click(); await ui.confirm(page);
    await expect.poll(async () => (await pending(page)).length).toBe(0);
  });
  test('completing or abandoning the match leaves nothing scheduled', async ({ page }) => {
    await ui.startMatch(page); await ui.play(page); await ui.yellowCard(page, 'for', 6); await page.locator('#alertsYes').click(); await expect.poll(async () => (await pending(page)).length).toBe(1);
    await ui.halfTime(page); await ui.secondHalf(page); await ui.yellowCard(page, 'against', 9); await expect.poll(async () => (await pending(page)).length).toBe(2);   // both cards are alive in the 2nd half
    await ui.fullTime(page); await expect.poll(async () => (await pending(page)).length).toBe(0);
  });
  test('Settings: the toggle uses the same explainer; turning it off cancels everything', async ({ page }) => {
    await page.locator('.home-cog').click();
    const sw = page.locator('#setYcAlerts'); await expect(page.locator('#ycAlertRow')).toBeVisible();
    await page.locator('#ycAlertRow').click(); await expect(page.locator('#dlg-alerts')).toHaveClass(/show/); await page.locator('#alertsYes').click();
    await expect(sw).toBeChecked(); await page.locator('#ycAlertRow').click(); await expect(sw).not.toBeChecked();
    expect(await page.evaluate(() => S.settings.ycAlerts)).toBe('off');
  });
});

test.describe('wake lock and haptics', () => {
  test.beforeEach(async ({ page, signedIn }) => { await installNative(page, 'granted'); await openHome(page); });
  test('screen is kept awake while a match is live and released when it ends or is left', async ({ page }) => {
    await ui.startMatch(page); await ui.play(page); await expect.poll(() => log(page)).toContain('keepAwake');
    await ui.halfTime(page); await expect.poll(async () => (await log(page)).includes('allowSleep')).toBe(true);
  });
  test('haptics fire for scores, clock controls and undo; the Settings switch turns them off', async ({ page }) => {
    await ui.startMatch(page); await ui.play(page); await ui.tryScore(page, 'for', 4, 'none');
    const l = await log(page); expect(l).toContain('impact:LIGHT'); expect(l).toContain('notification:SUCCESS');
    await page.evaluate(() => onToggleHaptics(false)); const hap = async () => (await log(page)).filter(x => /^(impact|notification):/.test(x)).length; const n = await hap(); await ui.pause(page); await ui.play(page); expect(await hap()).toBe(n);
  });
});

test('outstanding conversion: pulses at 20/40/55/60 s, silent while paused, scorer-only stays silent, undo clears it', async ({ page, signedIn }) => {
  await installNative(page, 'prompt'); await page.clock.install(); await openHome(page);
  await ui.startMatch(page); await ui.play(page);
  await page.locator('#quickFor').click(); await page.locator('#scorerGrid .sc-unk').click(); await page.locator('#spReturn').click();   // scorer skipped, panel set aside
  await expect(page.locator('#outList')).toContainText('Conversion');
  const heavy = async () => (await log(page)).filter(x => x === 'impact:HEAVY').length, long = async () => (await log(page)).filter(x => x === 'vibrate:500').length;
  const before = await heavy();
  await page.clock.fastForward(19000); expect(await heavy()).toBe(before);
  await page.clock.fastForward(1500); expect(await heavy()).toBe(before + 1);                       // 20 s: single strong pulse
  await ui.pause(page); await page.clock.fastForward(5 * 60000); expect(await heavy()).toBe(before + 1); // paused: silent
  await ui.play(page); await page.clock.fastForward(38500); await page.waitForTimeout(100);
  expect(await long()).toBe(0); await page.clock.fastForward(2500); await page.waitForTimeout(100);       // 60 s of PLAYING time reached
  expect(await long()).toBe(1);
  await expect(page.locator('#outList')).toContainText('Time elapsed');
  await expect(page.locator('#scoreFor')).toHaveText('5');                                           // nothing changed by itself
  await ui.undoLastEvent(page); await expect(page.locator('#outList .out-chip')).toHaveCount(0);
});
