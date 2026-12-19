// Account screens in a real WebKit browser (network fully mocked; no production account is ever touched).
// Registration or sign-in is REQUIRED: a launch with no session shows the gate, which cannot be dismissed.
const { test, expect, openHome } = require('./fixtures');
const gate = page => page.locator('#pg-auth');

test.describe('accounts', () => {
  test('fresh install: opens on the registration gate; it cannot be skipped; no guest path exists; nothing permanent is stored', async ({ page }) => {
    await page.goto('/index.html');
    await expect(gate(page)).toHaveClass(/open/); await expect(page.locator('#av-signup')).toBeVisible();
    await expect(page.locator('#authClose')).toHaveCount(0); await expect(page.locator('#quickCard')).toHaveCount(0);
    await expect(page.getByText(/Quick Match|without an account|continue as guest/i)).toHaveCount(0);
    await page.keyboard.press('Escape'); await expect(gate(page)).toHaveClass(/open/);
    // the app behind the gate is not reachable by keyboard or screen reader
    await expect(page.locator('#s-home .home-cta').first()).toBeHidden();
    expect(await page.evaluate(() => Object.keys(localStorage).filter(k => /^rk3u_|^rk3_(teams|hist|fixtures)$/.test(k)))).toEqual([]);
  });

  test('sign in: wrong password is explained; correct password reaches the account home and persists across a relaunch', async ({ page, net }) => {
    await page.goto('/index.html'); await page.locator('#av-signup [data-click="authView"]').click();
    await page.locator('#siEmail').fill('coach@example.com'); await page.locator('#siPass').fill('wrong-password');
    await page.locator('#av-signin .auth-cta').first().click();
    await expect(page.locator('#siMsg')).toContainText(/incorrect email or password/i);
    await page.locator('#siPass').fill('password1'); await page.locator('#av-signin .auth-cta').first().click();
    await expect(gate(page)).not.toHaveClass(/open/);
    await expect(page.locator('.my-teams-card')).toBeVisible(); await expect(page.locator('.home-card .home-card-eyebrow').first()).toHaveText('Match Tracker');
    expect(net.calls.some(c => c.host.startsWith('nzjdyqugpapamxrfjara'))).toBe(true);
    await page.reload(); await expect(gate(page)).not.toHaveClass(/open/); await expect(page.locator('.my-teams-card')).toBeVisible();
  });

  test('register: validation, then the "check your email" step (confirmation required, nothing stored as a session)', async ({ page, net }) => {
    await page.goto('/index.html');
    await expect(page.locator('#av-signup')).toBeVisible();
    await page.locator('#suEmail').fill('not-an-email'); await page.locator('#suPass').fill('short'); await page.locator('#suPass2').fill('short');
    await page.locator('#av-signup .auth-cta').click(); await expect(page.locator('#suMsg')).not.toBeEmpty();
    await page.locator('#suEmail').fill('new.coach@example.com'); await page.locator('#suPass').fill('longenough1'); await page.locator('#suPass2').fill('longenough1');
    await page.locator('#av-signup .auth-cta').click();
    await expect(page.locator('#av-confirm')).toBeVisible();
    expect(net.users['new.coach@example.com']).toBeTruthy();
    expect(await page.evaluate(() => Object.keys(localStorage).filter(k => /^sb-.*auth-token$/.test(k)))).toEqual([]);
  });

  test('six-digit verification: register → code screen (autofill attributes) → wrong code explained → paste the right code → home, no tap needed', async ({ page, net }) => {
    await page.goto('/index.html');
    await page.locator('#suEmail').fill('new.coach@example.com'); await page.locator('#suPass').fill('longenough1'); await page.locator('#suPass2').fill('longenough1');
    await page.locator('#av-signup .auth-cta').click();
    await expect(page.locator('#av-confirm')).toBeVisible(); await expect(page.locator('#cfEmail')).toHaveText('new.coach@example.com');
    const code = page.locator('#cfCode'); await expect(code).toHaveAttribute('autocomplete', 'one-time-code'); await expect(code).toHaveAttribute('inputmode', 'numeric'); await expect(code).toBeFocused();
    await code.fill('111111'); await expect(page.locator('#cfMsg')).toContainText(/not right, has expired, or was already used/); await expect(gate(page)).toHaveClass(/open/);
    await code.fill('482 916');                                            // pasted with a space, as an e-mail app or iOS autofill may deliver it
    await expect(gate(page)).not.toHaveClass(/open/); await expect(page.locator('.my-teams-card')).toBeVisible();
    expect(net.calls.some(c => c.path.endsWith('/verify'))).toBe(true);
    expect(await page.evaluate(() => Object.keys(localStorage).filter(k => /^sb-.*auth-token$/.test(k)).length)).toBe(1);
  });

  test('resend: cooldown, then a new code replaces the old one; the old one no longer works', async ({ page, net }) => {
    await page.goto('/index.html');
    await page.locator('#suEmail').fill('new.coach@example.com'); await page.locator('#suPass').fill('longenough1'); await page.locator('#suPass2').fill('longenough1'); await page.locator('#av-signup .auth-cta').click();
    await expect(page.locator('#cfResend')).toBeDisabled(); await expect(page.locator('#cfResend')).toContainText(/\(\d+s\)/);
    await page.evaluate(() => { clearInterval(A.resendTimer); document.getElementById('cfResend').disabled = false; });
    await page.locator('#cfResend').click(); await expect(page.locator('#cfMsg')).toContainText(/new code is on its way/);
    await page.locator('#cfCode').fill('482916'); await expect(page.locator('#cfMsg')).toContainText(/not right, has expired, or was already used/);   // the first code is dead
    await page.locator('#cfCode').fill('730194'); await expect(gate(page)).not.toHaveClass(/open/);
  });

  test('code from another device: on a phone that never registered, "I have a verification code" + e-mail + code signs in', async ({ page, net }) => {
    net.users['multi@example.com'] = { password: 'longenough1', confirmed: false }; net.otp['multi@example.com'] = '482916';
    await page.goto('/index.html'); await page.locator('#av-signup [data-click="authView"]').click(); await page.locator('#av-signin [data-click="enterCodeFromSignin"]').click();
    await expect(page.locator('#av-confirm')).toBeVisible(); await page.locator('#cfEmailIn').fill('multi@example.com'); await page.locator('#cfCode').fill('482916');
    await expect(gate(page)).not.toHaveClass(/open/);
  });

  test('password reset: request → code screen straight away → code + new password', async ({ page, net }) => {
    await page.goto('/index.html'); await page.locator('#av-signup [data-click="authView"]').click(); await page.locator('#av-signin [data-click="authView"][data-args=\'["forgot"]\']').click();
    await page.locator('#fgEmail').fill('coach@example.com'); await page.locator('#av-forgot .auth-cta').click();
    await expect(page.locator('#av-code')).toBeVisible(); await expect(page.locator('#cdMsg')).toContainText(/6-digit code is on its way/); await expect(page.locator('#cdCode')).toHaveAttribute('autocomplete', 'one-time-code');
    await page.locator('#cdCode').fill('615 243'); await page.locator('#cdPass').fill('newpassword9'); await page.locator('#av-code .auth-cta').click();
    await expect(gate(page)).not.toHaveClass(/open/);
  });

  test('returning coach who is offline still gets in (the server is never needed to launch) and can play', async ({ page, net, signedIn }) => {
    net.down = true;
    await page.goto('/index.html');
    await expect(gate(page)).not.toHaveClass(/open/);
    await expect(page.locator('.home-card').first()).toBeVisible();
  });

  test('a first-time user with no network cannot register: a clear message, the gate stays, nothing is lost', async ({ page, net }) => {
    net.down = true; await page.goto('/index.html');
    await page.locator('#suEmail').fill('new.coach@example.com'); await page.locator('#suPass').fill('longenough1'); await page.locator('#suPass2').fill('longenough1');
    await page.locator('#av-signup .auth-cta').click();
    await expect(page.locator('#suMsg')).toContainText(/offline|reach|internet/i); await expect(gate(page)).toHaveClass(/open/);
  });

  test('sign-in while offline explains the problem instead of failing silently', async ({ page, net }) => {
    net.down = true; await page.goto('/index.html'); await page.locator('#av-signup [data-click="authView"]').click();
    await page.locator('#siEmail').fill('coach@example.com'); await page.locator('#siPass').fill('password1'); await page.locator('#av-signin .auth-cta').first().click();
    await expect(page.locator('#siMsg')).toContainText(/offline|reach|internet/i);
    await expect(gate(page)).toHaveClass(/open/);
  });

  test('sign out returns to the sign-in gate and keeps the account\'s teams on the phone (hidden until it signs in again)', async ({ page, signedIn }) => {
    await openHome(page);
    await page.evaluate(() => { S.teams.push({ id: 't1', name: 'Keepers', squad: [], kickers: [] }); saveTeams(); renderHome(); });
    await page.locator('.home-cog').click();
    await page.locator('[data-click="signOut"]').first().click();
    const ok = page.locator('#cfmOk'); if (await ok.isVisible().catch(() => false)) await ok.click();
    await expect(gate(page)).toHaveClass(/open/); await expect(page.locator('#av-signin')).toBeVisible();
    expect(await page.evaluate(() => Object.keys(localStorage).filter(k => /^rk3u_.*_teams$/.test(k)).map(k => JSON.parse(localStorage.getItem(k)).length))).toEqual([1]);
    await expect(page.locator('.my-teams-card')).toBeHidden();
    await page.locator('#siPass').fill('password1'); await page.locator('#av-signin .auth-cta').first().click();
    await expect(gate(page)).not.toHaveClass(/open/); await expect(page.locator('.my-teams-card')).toContainText('Keepers');
  });
});
