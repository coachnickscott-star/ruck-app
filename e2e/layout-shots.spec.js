// Before/after layout capture. RC_SHOT_DIR=<dir> writes PNGs + metrics JSON for the three viewports, light and dark.
const fs = require('fs'), path = require('path');
const { test, expect, openHome, ui } = require('./fixtures');
const DIR = process.env.RC_SHOT_DIR;
for (const scheme of ['light', 'dark']) {
  test('layout capture ' + scheme, async ({ page, signedIn }, info) => {
    test.skip(!DIR, 'set RC_SHOT_DIR');
    await page.emulateMedia({ colorScheme: scheme });
    await openHome(page);
    await ui.startMatch(page, { home: 'Windsor DXV', away: 'Maidenhead 2' }); await ui.play(page);
    await ui.tryScore(page, 'for', 14, 'made', 10);
    await ui.tryScore(page, 'against', 7, 'none');
    await ui.yellowCard(page, 'for', 3);
    await page.waitForTimeout(500);
    const m = await page.evaluate(() => { const r = s => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { top: Math.round(b.top), bottom: Math.round(b.bottom), h: Math.round(b.height) }; };
      return { vh: innerHeight, scoreboard: r('.score-pill'), timeline: r('.tl-card'), tlBody: r('#tlBody'), scrollH: document.querySelector('#pg-match').scrollHeight }; });
    fs.mkdirSync(DIR, { recursive: true });
    const tag = info.project.name.split('-')[1] + '-' + scheme;
    fs.writeFileSync(path.join(DIR, tag + '.json'), JSON.stringify(m));
    await page.screenshot({ path: path.join(DIR, tag + '.png') });
  });
}
