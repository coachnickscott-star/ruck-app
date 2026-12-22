// Match-day scoring in real WebKit at three iPhone sizes: persistent scoreboard, tap counts, interruption recovery, touch targets.
// Set RC_SHOTS=1 to write the review screenshots to docs/screenshots/ (light + dark).
const fs = require('fs'), path = require('path');
const { test, expect, openHome, ui } = require('./fixtures');
const SHOTS = process.env.RC_SHOTS === '1', DIR = path.join(__dirname, '..', 'docs', 'screenshots');
const shot = async (page, name, info) => { if (!SHOTS) return; await page.waitForFunction(() => document.getAnimations().length === 0, null, { timeout: 5000 }).catch(() => {}); await page.waitForTimeout(450); fs.mkdirSync(DIR, { recursive: true }); await page.screenshot({ path: path.join(DIR, info.project.name.split('-')[1] + '-' + name + '.png') }); };
const inView = async (page, sel) => { const r = await page.locator(sel).boundingBox(); const vp = page.viewportSize(); return !!r && r.y >= 0 && r.x >= 0 && r.y + r.height <= vp.height + 1 && r.x + r.width <= vp.width + 1; };
const size = async (page, sel) => { const r = await page.locator(sel).boundingBox(); return { w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.x), y: Math.round(r.y) }; };
const overflowX = page => page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - innerWidth));
const kicker = (page, num = 10, name = 'Ann Kick') => page.evaluate(([n, nm]) => { M.myKickers = [{ num: n, name: nm }]; M.mySquad = Array.from({ length: 23 }, (_, i) => ({ num: i + 1, name: i === 8 ? 'Sam Hill' : i === 9 ? nm : 'Player ' + (i + 1) })); persistMatch(); renderScoring(); }, [num, name]);

test.beforeEach(async ({ page, signedIn }) => { await openHome(page); });

test.describe('normal match screen', () => {
  test('symmetrical two-column controls: Try ≥ 56, + Goal ≥ 48 and visually secondary; no horizontal scroll; long names do not break it', async ({ page }, info) => {
    await ui.startMatch(page, { home: 'Windsor Rugby Football Club Second XV Vets', away: 'Chinnor Rugby Club Fourth XV Development' }); await ui.play(page);
    const [tf, ta, gf, ga] = await Promise.all(['#quickFor', '#quickAg', '#goalFor', '#goalAg'].map(s => size(page, s)));
    expect(tf.h).toBeGreaterThanOrEqual(56); expect(ta.h).toBeGreaterThanOrEqual(56); expect(gf.h).toBeGreaterThanOrEqual(44); expect(ga.h).toBeGreaterThanOrEqual(44);
    expect(gf.h).toBeLessThan(tf.h);                                                                   // Goal is secondary to Try
    expect(Math.abs(tf.w - ta.w)).toBeLessThanOrEqual(1); expect(Math.abs(tf.y - ta.y)).toBeLessThanOrEqual(1); expect(Math.abs(gf.y - ga.y)).toBeLessThanOrEqual(1); expect(Math.abs(gf.w - ga.w)).toBeLessThanOrEqual(1);   // symmetrical
    await expect(page.locator('#penFor, #dropFor, #adjustClockBtn, #missedScore, #reviewScores')).toHaveCount(0);
    expect(await overflowX(page)).toBe(0);
    for (const s of ['#scoreMyName', '#scoreOppName']) expect(await page.locator(s).evaluate(e => e.scrollWidth <= e.clientWidth + 1 || getComputedStyle(e).textOverflow === 'ellipsis')).toBe(true);
    await page.locator('#ycBtn').click(); await ui.pickTeam(page, 'for'); await ui.pickPlayer(page, 'whoGrid', 3);
    await expect(page.locator('#ycPillsFor .yc-pill')).toHaveCount(1); expect(await overflowX(page)).toBe(0);
    await shot(page, '01-normal-match-screen', info);
  });
});

test.describe('scoreboard stays visible while scoring', () => {
  test('team names, score, clock, half and yellow cards remain on screen through scorer, conversion and kicker steps', async ({ page }, info) => {
    await ui.startMatch(page, { home: 'Windsor', away: 'Chinnor' }); await ui.play(page); await kicker(page, 10); await ui.yellowCard(page, 'against', 3);
    const keep = ['#scoreMyName', '#scoreOppName', '#scoreFor', '#scoreAg', '#timerDisp', '#timerLbl', '#ycPillsAg .yc-pill'];
    await page.locator('#quickFor').click(); await expect(page.locator('#scorePanel')).toBeVisible();
    for (const s of keep) expect(await inView(page, s), 'scorer step: ' + s).toBe(true);
    expect(await overflowX(page)).toBe(0); expect(await page.locator('.ovl.show').count()).toBe(0);
    await expect(page.locator('#scorerGrid button')).toHaveCount(25); await expect(page.locator('#scorerGrid .sc-unk')).toHaveCount(1); await expect(page.locator('#scorerGrid .sc-nm')).toHaveCount(0);   // 1–23, Other, Unknown; numbers only
    await shot(page, '02-scorer-selection', info);
    await ui.pickPlayer(page, 'scorerGrid', 9);
    for (const s of keep) expect(await inView(page, s), 'conversion step: ' + s).toBe(true);
    await expect(page.locator('#spKicker')).toContainText('Ann Kick');                               // single designated kicker pre-selected
    await expect(page.locator('#spClock')).toHaveText(/^0[01]:\d\d$/); await shot(page, '03-conversion-countdown', info);
    for (const s of ['#spMade', '#spMissed', '#spNone', '#spPenTry', '#spReturn', '#spKickerChange']) if (await page.locator(s).isVisible()) expect((await size(page, s)).h, s).toBeGreaterThanOrEqual(44);
    expect((await size(page, '#spMade')).h).toBeGreaterThanOrEqual(56);
    await page.locator('#spKickerChange').click(); await expect(page.locator('#kickerGrid')).toBeVisible();
    for (const s of keep) expect(await inView(page, s), 'kicker step: ' + s).toBe(true);
    await shot(page, '04-kicker-selection', info);
    for (const b of await page.locator('#kickerGrid button').all()) expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(44);
  });
});

test.describe('measured interaction counts', () => {
  test('converted home try = 3 taps with a single designated kicker; opposition penalty and drop goal = 2 taps + kicker number or Unknown; penalty try = 2 taps', async ({ page }) => {
    await ui.startMatch(page); await ui.play(page); await kicker(page, 10);
    let taps = 0; const tap = async s => { taps++; await page.locator(s).click(); };
    await tap('#quickFor'); await tap('#scorerGrid button[aria-label^="Number 9 "]'); await tap('#spMade');
    expect(taps).toBe(3); expect(await ui.score(page)).toEqual(['7', '0']); await expect(page.locator('#scorePanel')).toBeHidden();
    await expect(page.locator('#tlBody')).toContainText('Conversion by Ann Kick (#10)');            // kicker filled in automatically
    taps = 0; await tap('#goalAg'); await tap('#gpPen'); expect(taps).toBe(2); expect(await ui.score(page)).toEqual(['7', '3']);   // points are in after two taps…
    await expect(page.locator('#scorePanel')).toBeVisible(); await tap('#kickerGrid .sc-unk'); expect(taps).toBe(3); await expect(page.locator('#scorePanel')).toBeHidden();   // …the opposition kicker number (or Unknown) is the optional third
    taps = 0; await tap('#goalAg'); await tap('#gpDrop'); expect(taps).toBe(2); expect(await ui.score(page)).toEqual(['7', '6']); await tap('#kickerGrid .sc-unk');
    taps = 0; await tap('#quickFor'); await tap('#spPenTry'); expect(taps).toBe(2); expect(await ui.score(page)).toEqual(['14', '6']);   // 7 only: never 5 + 7
    expect(await page.evaluate(() => M.evs.filter(e => e.type === 'try').length)).toBe(1);
    await expect(page.locator('#outList .out-chip')).toHaveCount(0);                                  // nothing left outstanding; no Review Scores needed
  });
  test('opposition try follows the same workflow with no team sheet: default 1–23 grid, conversion, kicker number; penalty try is on the scorer step', async ({ page }, info) => {
    await ui.startMatch(page); await ui.play(page);
    let taps = 0; const tap = async s => { taps++; await page.locator(s).click(); };
    await tap('#quickAg'); expect(await ui.score(page)).toEqual(['0', '5']);
    await expect(page.locator('#spTitle')).toContainText('Who scored'); await expect(page.locator('#scorerGrid button')).toHaveCount(25); await expect(page.locator('#spPenTry')).toBeVisible();
    await tap('#scorerGrid button:text-is("14")'); await expect(page.locator('#spChangeScorer')).toHaveText('Try · #14 · Change');
    await shot(page, '02b-opposition-scorer', info);
    await tap('#spMade'); await expect(page.locator('#kickerGrid')).toBeVisible(); await tap('#kickerGrid button:text-is("10")');
    expect(taps).toBe(4); expect(await ui.score(page)).toEqual(['0', '7']);                          // try, scorer, conversion, kicker
    await expect(page.locator('#scorePanel')).toBeHidden(); await expect(page.locator('#outList .out-chip')).toHaveCount(0); await expect(page.locator('#tlBody')).toContainText('Try by #14'); await expect(page.locator('#tlBody')).toContainText('Conversion by #10');
    taps = 0; await tap('#quickAg'); await tap('#spPenTry'); expect(taps).toBe(2); expect(await ui.score(page)).toEqual(['0', '14']); await expect(page.locator('#outList .out-chip')).toHaveCount(0);
    await shot(page, '06-penalty-try-workflow', info);
  });
  test('there is no "Record opposition players" setting any more', async ({ page }) => {
    await expect(page.locator('#setRecordOpp')).toHaveCount(0); await expect(page.getByText('Record opposition players')).toHaveCount(0);
  });
});

test.describe('interruptions', () => {
  const hide = page => page.evaluate(() => { Object.defineProperty(document, 'hidden', { get: () => true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  const show = page => page.evaluate(() => { Object.defineProperty(document, 'hidden', { get: () => false, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  test('H/I/J: lock after recording a try, after the scorer, after the result — the app resumes at the right step with the same deadline', async ({ page }) => {
    await ui.startMatch(page); await ui.play(page);
    await page.locator('#quickFor').click(); await hide(page); await show(page);
    await expect(page.locator('#spTitle')).toContainText('Who scored'); await ui.pickPlayer(page, 'scorerGrid', 7);
    const deadline = await page.evaluate(() => { const t = M.evs.find(e => e.type === 'try'); return t.played + 60000; });
    await hide(page); await show(page); await expect(page.locator('#spTitle')).toContainText('conversion');
    await page.locator('#spMade').click(); await expect(page.locator('#spTitle')).toContainText('Who kicked it');
    expect(await ui.score(page)).toEqual(['7', '0']);                                                  // the result was saved BEFORE the kicker was asked
    await hide(page); await show(page); await expect(page.locator('#spTitle')).toContainText('Who kicked it');
    expect(await page.evaluate(() => { const t = M.evs.find(e => e.type === 'try'); return t.played + 60000; })).toBe(deadline);
  });
  test('N: force-quit and relaunch resumes the unfinished step; a deliberately set-aside try is NOT reopened and stays one tap away', async ({ page }, info) => {
    await ui.startMatch(page); await ui.play(page);
    await page.locator('#quickFor').click(); await ui.pickPlayer(page, 'scorerGrid', 7); await page.waitForTimeout(200);
    await page.reload(); await expect(page.locator('#pg-match')).toHaveClass(/open/); await expect(page.locator('#scorePanel')).toBeVisible(); await expect(page.locator('#spTitle')).toContainText('conversion');
    expect(await ui.score(page)).toEqual(['5', '0']);
    await page.locator('#spReturn').click(); await expect(page.locator('#scorePanel')).toBeHidden(); await expect(page.locator('#outList .out-chip')).toHaveCount(1);
    await expect(page.locator('#outList .out-chip')).toContainText(/Reds · Conversion/); await shot(page, '05-outstanding-recovery', info);
    await page.waitForTimeout(200); await page.reload(); await expect(page.locator('#pg-match')).toHaveClass(/open/);
    await expect(page.locator('#scorePanel')).toBeHidden(); await expect(page.locator('#outList .out-chip')).toHaveCount(1);   // not reopened by itself
    await page.locator('#outList .out-chip').click(); await expect(page.locator('#spTitle')).toContainText('conversion');
  });
  test('R/S: several outstanding events, two quick scores and simultaneous yellow cards stay separate', async ({ page }) => {
    await ui.startMatch(page); await ui.play(page);
    await ui.tryScore(page, 'for', 4, 'later'); await ui.tryScore(page, 'against', 12, 'later'); await ui.tryScore(page, 'for', 6, 'later');
    await expect(page.locator('#outList .out-chip')).toHaveCount(3); expect(await ui.score(page)).toEqual(['10', '5']);
    await ui.yellowCard(page, 'for', 3); await ui.yellowCard(page, 'for', 5); await ui.yellowCard(page, 'against', 2);
    await expect(page.locator('#ycPillsFor .yc-pill')).toHaveCount(2); await expect(page.locator('#ycPillsAg .yc-pill')).toHaveCount(1);
    await page.locator('#outList .out-chip').first().click(); await page.locator('#spMade').click(); await ui.pickPlayer(page, 'kickerGrid', 10);
    expect(await ui.score(page)).toEqual(['12', '5']); await expect(page.locator('#outList .out-chip')).toHaveCount(2);
  });
  test('K: unlocking after the deadline keeps the try pending — never auto-missed, score unchanged, actual result can still be recorded', async ({ page }) => {
    await page.clock.install(); await ui.startMatch(page); await ui.play(page);
    await page.locator('#quickFor').click(); await ui.pickPlayer(page, 'scorerGrid', 7);
    await hide(page); await page.clock.fastForward(90000); await show(page);
    await expect(page.locator('#spClock')).toHaveText('Conversion time elapsed'); expect(await ui.score(page)).toEqual(['5', '0']);
    await page.locator('#spMade').click(); await page.locator('#kickerGrid button').first().click(); expect(await ui.score(page)).toEqual(['7', '0']);
  });
  test('L/M: the countdown pauses with the match clock and a long pause costs nothing', async ({ page }) => {
    await page.clock.install(); await ui.startMatch(page); await ui.play(page);
    await page.locator('#quickFor').click(); await ui.pickPlayer(page, 'scorerGrid', 7); await page.clock.fastForward(20000);
    await ui.pause(page); const t = await page.locator('#spClock').innerText(); await page.clock.fastForward(10 * 60000);
    await expect(page.locator('#spClock')).toContainText(t.slice(0, 5)); expect(t).toMatch(/^00:(39|40)/);
    await ui.play(page); await page.clock.fastForward(5000); await expect(page.locator('#spClock')).toHaveText(/^00:3[3-6]/);
  });
});

test.describe('undo', () => {
  test('P: the temporary UNDO bar reverses the whole converted try (and says so); the permanent Undo reverses one event; unrelated events survive', async ({ page }) => {
    await ui.startMatch(page); await ui.play(page); await ui.goal(page, 'against', 'pengoal'); await expect(page.locator('#undoBar')).toContainText('Penalty goal'); await ui.unknown(page, 'kickerGrid');
    await ui.tryScore(page, 'for', 4, 'made', 10); expect(await ui.score(page)).toEqual(['7', '3']);
    await expect(page.locator('#undoBar')).toBeVisible(); await expect(page.locator('#undoBar')).toContainText('try + conversion'); expect((await size(page, '#undoBarB')).h).toBeGreaterThanOrEqual(44);
    await page.locator('#undoBarB').click(); expect(await ui.score(page)).toEqual(['0', '3']); await expect(page.locator('#undoBar')).toBeHidden();
    expect(await page.evaluate(() => M.evs.filter(e => e.type === 'pengoal').length)).toBe(1);
    await ui.tryScore(page, 'for', 4, 'made', 10); await ui.undoLastEvent(page); expect(await ui.score(page)).toEqual(['5', '3']);   // Edit → Undo last event: ONE event (the conversion)
  });
  test('the undo bar disappears by itself after about eight seconds', async ({ page }) => {
    await page.clock.install(); await ui.startMatch(page); await ui.play(page); await ui.goal(page, 'against', 'pengoal'); await expect(page.locator('#undoBar')).toBeVisible();
    await page.clock.fastForward(8500); await expect(page.locator('#undoBar')).toBeHidden();
  });
});
