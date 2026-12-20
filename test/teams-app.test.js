// Club / team / team-sheet management in the REAL app (jsdom): repeated match preparation, default team, latest sheet, opponents,
// offline use, account isolation, legacy data, import review, XSS. Network is a fake; nothing touches a real service.
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot, signedInSeed, makeNet, fakeLib, flush, confirmYes, T0, MIN } = require('./helpers.js');

const players = n => Array.from({ length: n }, (_, i) => 'Player ' + (i + 1));
const open = async (o = {}) => { const net = o.net || makeNet(o.netOver); const b = await boot(Object.assign({ lib: fakeLib(net), seed: signedInSeed(1) }, o.boot || {})); await flush(); return { b, net }; };
function addTeam(b, { name, club = '', def = false, names = [], sheetName = '', league = '' }) {
  b.w.openAddTeam(); b.$('teTeamName').value = name;
  b.$('teLeague').value = league; b.$('teDefault').checked = def; b.$('teSheetName').value = sheetName;
  names.forEach((n, i) => { b.$('sq_' + (i + 1)).value = n; }); b.w.saveTeam();
  if (club) { b.ev('S.teams').find(t => t.name === name).club = club; b.w.saveTeams(); }
}
const team = (b, name) => b.ev('store.getTeams()').find(t => t.name === name);
async function playAndFinish(b) { b.w.startMatch(); b.click('mainBtn'); b.adv(MIN); b.w.finishMatch(); await flush(); b.w.returnHome(); b.adv(MIN); }

test('REPEATED MATCH PREPARATION: the default team and its latest sheet are ready the moment setup opens — no taps needed', async () => {
  const { b } = await open();
  addTeam(b, { name: 'Reading II', club: 'Reading RFC', def: true, names: players(15), sheetName: 'Week 1' });
  addTeam(b, { name: 'Reading Vets', club: 'Reading RFC', names: players(3).map(n => 'Vet ' + n) });
  assert.equal(b.ev('S.teams.filter(t => t.isDefault).length'), 1);
  for (let round = 1; round <= 3; round++) {
    b.w.openSetup();
    assert.equal(b.$('setupForSel').value, team(b, 'Reading II').id, 'round ' + round + ': default team preselected');
    assert.equal(b.ev('S.mySquad.length'), 15); assert.equal(b.ev('S._setupForTeamName'), 'Reading II');
    assert.notEqual(b.$('setupForSheetRow').style.display, 'none', 'the sheet being used is visible and changeable');
    assert.match(b.$('setupForSheet').selectedOptions[0].textContent, /Week 1/);
    b.$('setupAgSel').value = '_other'; b.w.onSetupTeamSelect('against', '_other'); b.$('setupAgName').value = 'Henley ' + round; await playAndFinish(b);
  }
  assert.equal(b.ev('store.getHistory().length'), 3); assert.equal(b.ev('store.getHistory()[0].mySquad.length'), 15);
  assert.ok(team(b, 'Reading II').sheets[0].usedAt > 0, 'using a sheet is remembered');
});

test('the most recently used sheet is offered next; picking another sheet in setup changes the players for THIS match only', async () => {
  const { b } = await open();
  addTeam(b, { name: 'Reds', def: true, names: players(15), sheetName: 'A side' });
  b.w.openEditTeam(team(b, 'Reds').id); b.$('sq_1').value = 'Changed One'; b.$('teSheetName').value = 'B side'; b.w.saveSheetAsNew();
  assert.equal(team(b, 'Reds').sheets.length, 2, 'saved as a second sheet; the first is kept'); b.w.closePage('pg-team-edit');
  b.w.openSetup(); assert.match(b.$('setupForSheet').selectedOptions[0].textContent, /B side/, 'latest saved is offered first');
  const aId = team(b, 'Reds').sheets.find(s => s.name === 'A side').id;
  b.$('setupForSheet').value = aId; b.w.onSetupSheetSelect('for', aId); assert.equal(b.ev('S.mySquad[0].name'), 'Player 1');
  b.adv(MIN); await playAndFinish(b);
  b.w.openSetup(); assert.match(b.$('setupForSheet').selectedOptions[0].textContent, /A side/, 'the one just used is offered next time');
  assert.equal(b.ev('store.getHistory()[0].mySheet.name'), 'A side');
});

test('HISTORICAL SHEETS ARE INDEPENDENT: editing, duplicating or deleting a sheet or team later never changes a finished match', async () => {
  const { b } = await open();
  addTeam(b, { name: 'Reds', def: true, names: players(15), sheetName: 'Week 1' });
  b.w.openSetup(); await playAndFinish(b); const before = JSON.stringify(b.ev('store.getHistory()[0].mySquad'));
  const id = team(b, 'Reds').id; b.w.openEditTeam(id); for (let i = 1; i <= 15; i++) b.$('sq_' + i).value = 'New ' + i; b.w.saveTeam();
  b.w.openEditTeam(id); b.w.sheetDup(team(b, 'Reds').sheets[0].id); b.w.sheetDel(team(b, 'Reds').sheets[0].id); confirmYes(b); b.w.closePage('pg-team-edit');
  b.ev(`S.teams = S.teams.filter(t => t.name !== 'Reds'); saveTeams();`);
  assert.equal(JSON.stringify(b.ev('store.getHistory()[0].mySquad')), before); assert.equal(b.ev('store.getHistory()[0].mySquad[0].name'), 'Player 1');
});

test('sheets can be loaded, duplicated and deleted from the team editor; loading over unsaved typing asks first', async () => {
  const { b } = await open();
  addTeam(b, { name: 'Reds', names: players(15), sheetName: 'One' }); const id = team(b, 'Reds').id;
  b.w.openEditTeam(id); b.$('sq_2').value = 'Edited'; b.$('teSheetName').value = 'Two'; b.w.saveSheetAsNew(); const [s1, s2] = [team(b, 'Reds').sheets.find(s => s.name === 'One'), team(b, 'Reds').sheets.find(s => s.name === 'Two')];
  b.w.sheetDup(s1.id); assert.ok(team(b, 'Reds').sheets.some(s => s.name === 'One (copy)'), 'duplicated');
  b.$('sq_3').value = 'Unsaved typing'; b.w.sheetLoad(s1.id); assert.ok(b.$('dlg-confirm').classList.contains('show'), 'asks before discarding typing'); b.$('cfmCancel').click();
  assert.equal(b.$('sq_3').value, 'Unsaved typing', 'cancel keeps the typing'); b.w.sheetLoad(s1.id); confirmYes(b); assert.equal(b.$('sq_2').value, 'Player 2', 'loaded sheet One');
  b.w.sheetDel(s2.id); confirmYes(b); assert.ok(!team(b, 'Reds').sheets.some(s => s.name === 'Two')); assert.equal(team(b, 'Reds').sheets.length, 2);
  assert.match(b.$('sheetList').textContent, /One \(copy\)/);
});

test('PREVIOUS OPPONENTS are offered as one-tap suggestions after a match, and a saved team opponent brings its own latest sheet', async () => {
  const { b } = await open();
  addTeam(b, { name: 'Reds', def: true, names: players(15) }); addTeam(b, { name: 'Henley', names: players(15).map(n => 'H ' + n) });
  b.w.openSetup(); assert.equal(b.$('oppSuggest').style.display, 'none', 'nothing to suggest yet');
  b.$('setupAgSel').value = '_other'; b.w.onSetupTeamSelect('against', '_other'); b.$('setupAgName').value = 'Marlow'; await playAndFinish(b);
  b.w.openSetup(); assert.match(b.$('oppSuggest').textContent, /Marlow/); const chip = Array.from(b.$('oppSuggest').querySelectorAll('.chip')).find(c => c.textContent === 'Marlow');
  assert.ok(chip.getBoundingClientRect !== undefined); chip.click(); assert.equal(b.$('setupAgName').value, 'Marlow'); assert.equal(b.ev('S._setupAgTeamName'), 'Marlow');
  b.$('setupAgSel').value = team(b, 'Henley').id; b.w.onSetupTeamSelect('against', team(b, 'Henley').id); assert.equal(b.ev('S.oppSquad.length'), 15, 'saved opponent loads its sheet');
});

test('OFFLINE: saved clubs, teams, sheets and suggestions all work with no network at all', async () => {
  const net = makeNet({ down: true }); const { b } = await open({ net, boot: { onLine: false } });
  addTeam(b, { name: 'Reading II', club: 'Reading RFC', def: true, names: players(15) });
  const inp = b.$('setupForName'); b.w.openSetup(); b.$('setupForSel').value = '_other'; b.w.onSetupTeamSelect('for', '_other');
  inp.value = 'Read'; inp.dispatchEvent(new b.w.Event('input', { bubbles: true }));
  assert.equal(b.$('clubAcDrop').style.display, 'block', 'suggestions appear without a network'); assert.match(b.$('clubAcDrop').textContent, /Reading RFC/);
  assert.deepEqual(net.calls.filter(c => c !== 'getUser' && c !== 'getSession'), [], 'no network call was needed');
  b.w.closePage('pg-setup'); const re = await open({ net, boot: { onLine: false, seed: b.store() } });
  assert.equal(re.b.ev('store.getTeams()[0].club'), 'Reading RFC'); re.b.w.openSetup(); assert.equal(re.b.ev('S.mySquad.length'), 15, 'default team + sheet after a restart, offline');
});

test('online results are cached on the phone and suggested again offline; user-typed team names are NOT sent anywhere other than the club search', async () => {
  const net = makeNet(); const calls = [];
  const lib = w => { const l = fakeLib(net)(w); const c = l.createClient; l.createClient = (u, k, o) => { const cl = c(u, k, o); if (/miojmtofhahqkdoabett/.test(u)) cl.from = () => ({ select: () => ({ or: () => ({ limit: async () => { calls.push(u); return { data: [{ display_name: 'Reading Blue Coat' }], error: null }; } }) }) }); return cl; }; return l; };
  const b = await boot({ lib, seed: signedInSeed(1) }); await flush();
  b.w.openSetup(); b.$('setupForSel').value = '_other'; b.w.onSetupTeamSelect('for', '_other'); const inp = b.$('setupForName'); inp.value = 'Readi'; inp.focus(); inp.dispatchEvent(new b.w.Event('input', { bubbles: true }));
  await new Promise(r => setTimeout(r, 450)); await flush();
  assert.equal(calls.length, 1); assert.deepEqual(JSON.parse(JSON.stringify(b.ev('store.getClubCache()'))), ['Reading Blue Coat']); assert.match(b.$('clubAcDrop').textContent, /Reading Blue Coat/);
  const off = await boot({ lib: fakeLib(makeNet({ down: true })), seed: Object.assign(b.store()), onLine: false }); await flush();
  off.w.openSetup(); off.$('setupForSel').value = '_other'; off.w.onSetupTeamSelect('for', '_other'); off.$('setupForName').value = 'Readi'; off.$('setupForName').dispatchEvent(new off.w.Event('input', { bubbles: true }));
  assert.match(off.$('clubAcDrop').textContent, /Reading Blue Coat/, 'cached result suggested offline');
});

test('ACCOUNT ISOLATION: another account on the phone sees none of the first account\'s clubs, teams, sheets, default or opponents', async () => {
  const net = makeNet({ users: { 'coach@example.com': { password: 'password1', confirmed: true }, 'second@example.com': { password: 'password1', confirmed: true, id: 'u2' } } });
  const { b } = await open({ net });
  addTeam(b, { name: 'Alpha Team', club: 'Alpha Club', def: true, names: players(15), sheetName: 'Alpha sheet' }); b.w.openSetup(); b.$('setupAgSel').value = '_other'; b.w.onSetupTeamSelect('against', '_other'); b.$('setupAgName').value = 'Alpha Rivals'; await playAndFinish(b);
  await b.w.signOut(); await flush(); b.$('siEmail').value = 'second@example.com'; b.$('siPass').value = 'password1'; await b.w.authSubmit('signin'); await flush();
  assert.equal(b.ev('S.scope'), 'u2'); assert.equal(b.ev('S.teams.length'), 0); b.w.openSetup(); assert.equal(b.$('setupForSel').value, '', 'no default team from another account'); assert.equal(b.ev('S.mySquad.length'), 0);
  assert.equal(b.$('oppSuggest').style.display, 'none', 'no opponents from another account'); assert.ok(!/Alpha/.test(b.$('teamListHome').textContent + b.$('setupForSel').innerHTML));
  b.$('setupForSel').value = '_other'; b.w.onSetupTeamSelect('for', '_other'); b.$('setupForName').value = 'Alph'; b.$('setupForName').dispatchEvent(new b.w.Event('input', { bubbles: true }));
  assert.ok(!/Alpha/.test(b.$('clubAcDrop').textContent), 'suggestions never leak across accounts');
  assert.ok(!JSON.stringify(b.ev('store.exportAll()')).includes('Alpha'), 'export contains only the signed-in account');
});

test('LEGACY DATA: teams from the published app (single squad, no club/sheets) keep working: default by being the only team, squad loaded, promoted to a sheet on first use; legacy keys untouched', async () => {
  const legacy = { rk_user2: JSON.stringify('coach@example.com'), rk_teams2: JSON.stringify([{ id: 't1', name: 'Reds', league: 'L', squad: players(15).map((n, i) => ({ num: i + 1, name: n })), kickers: [{ num: 10, name: 'Player 10' }] }]) };
  const { b } = await open({ boot: { seed: Object.assign(signedInSeed(1), legacy) } });
  assert.equal(b.ev('S.teams.length'), 1); assert.equal(b.ev('S.teams[0].sheets'), undefined, 'no migration rewrite of old teams');
  b.w.openSetup(); assert.equal(b.$('setupForSel').value, 't1', 'the only team is the default'); assert.equal(b.ev('S.mySquad.length'), 15); assert.match(b.$('setupForSheet').selectedOptions[0].textContent, /Saved squad/);
  await playAndFinish(b); assert.equal(b.ev('S.teams[0].sheets.length'), 1, 'promoted to a real sheet when used'); assert.equal(b.ev('S.teams[0].squad.length'), 15);
  assert.equal(b.w.localStorage.getItem('rk_teams2'), legacy.rk_teams2, 'legacy key byte-identical');
  b.w.openEditTeam('t1'); assert.equal(b.$('sq_15').value, 'Player 15'); assert.match(b.$('sheetList').textContent, /Saved squad/);
});

test('IMPORT REVIEW: nothing is added until the coach confirms; bad numbers/duplicates are blocked; edits made on the review screen are what is added', async () => {
  const { b } = await open();
  addTeam(b, { name: 'Reds', def: true, names: ['Keep One'] }); b.w.openSetup();
  const file = { name: 'sheet.txt', text: async () => '1 Tom Smith\n2 Jack Jones\n2 Jack Again\n3 Ben Lee\nAway Team\n1 Other Side' };
  b.w.triggerSheetUpload('for'); await b.w.handleSheetFileUpload({ target: { files: [file] } }); await flush();
  assert.ok(b.$('ovl-import-review').classList.contains('show')); assert.equal(b.ev('S.mySquad.length'), 1, 'nothing applied yet'); assert.match(b.$('irNote').textContent, /second \(away\) team/);
  assert.equal(b.$('irList').querySelectorAll('.ir-row').length, 3); assert.equal(b.$('ir_n0').value, '1');
  b.$('ir_m1').value = 'Jack Jones (fixed)'; b.$('ir_n2').value = '2'; b.w.confirmImportReview(); assert.match(b.$('toast').textContent, /used twice/); assert.ok(b.$('ovl-import-review').classList.contains('show'), 'stays open on a mistake');
  b.$('ir_n2').value = '99'; b.w.confirmImportReview(); assert.match(b.$('toast').textContent, /between 1 and 23/);
  b.$('ir_n2').value = '3'; b.w.confirmImportReview();
  assert.ok(!b.$('ovl-import-review').classList.contains('show')); assert.deepEqual(JSON.parse(JSON.stringify(b.ev('S.mySquad.map(p => p.num + ":" + p.name)'))), ['1:Tom Smith', '2:Jack Jones (fixed)', '3:Ben Lee'], 'replaced #1, kept the rest; the reviewed edit was used');
  b.w.openSetup(); b.w.triggerSheetUpload('for'); await b.w.handleSheetFileUpload({ target: { files: [file] } }); await flush(); b.w.cancelImportReview(); assert.equal(b.ev('S.mySquad.length'), 1, 'cancel adds nothing'); assert.equal(b.ev('S.mySquad[0].name'), 'Keep One');
  b.w.triggerSheetUpload('for'); await b.w.handleSheetFileUpload({ target: { files: [{ name: 'x.txt', text: async () => 'no players here' }] } }); assert.match(b.$('toast').textContent, /Could not find players/);
  await b.w.handleSheetFileUpload({ target: { files: [{ name: 'x.exe', text: async () => '1 A B' }] } }); assert.match(b.$('toast').textContent, /pdf, .docx or .txt/);
});

test('import into the team editor goes through the same review and only changes the grid until Save', async () => {
  const { b } = await open(); addTeam(b, { name: 'Reds', names: ['Old One'] }); b.w.openEditTeam(team(b, 'Reds').id);
  b.w.triggerSheetUpload('edit'); await b.w.handleSheetFileUpload({ target: { files: [{ name: 's.txt', text: async () => '1 New One\n2 New Two' }] } }); await flush();
  assert.equal(b.$('sq_1').value, 'Old One', 'review first'); b.w.confirmImportReview(); assert.equal(b.$('sq_1').value, 'New One'); assert.equal(b.ev('store.getTeams()[0].squad[0].name'), 'Old One', 'not saved until Save');
  b.w.saveTeam(); assert.equal(b.ev('store.getTeams()[0].squad[1].name'), 'New Two');
});

test('XSS: hostile club, team, sheet and opponent names are inert in every list', async () => {
  const evil = '<img src=x onerror="window.__pwn=1">';
  const { b } = await open(); addTeam(b, { name: evil, club: evil, def: true, names: [evil], sheetName: evil });
  b.w.openSetup(); b.$('setupAgSel').value = '_other'; b.w.onSetupTeamSelect('against', '_other'); b.$('setupAgName').value = evil; await playAndFinish(b);
  b.w.openSetup(); b.w.openEditTeam(b.ev('S.teams[0].id')); b.w.renderHome();
  assert.equal(b.w.__pwn, undefined); assert.equal(b.w.document.querySelectorAll('img[src="x"]').length, 0, 'no injected element anywhere');
  assert.deepEqual(b.errors, []);
});

test('default team can be changed from the team menu, shows a badge, and a deleted default falls back safely', async () => {
  const { b } = await open(); addTeam(b, { name: 'A', def: true, names: players(2) }); addTeam(b, { name: 'B', names: players(2) });
  assert.match(b.$('teamListHome').innerHTML, /def-pill/); b.w.showTeamOptions(team(b, 'B').id); b.w.setDefaultFromOptions();
  assert.equal(b.ev('S.teams.filter(t => t.isDefault).map(t => t.name).join()'), 'B'); b.w.openSetup(); assert.equal(b.ev('S._setupForTeamName'), 'B');
  b.ev(`S.selected = null; S._selectedTeamId = '${team(b, 'B').id}'`); b.w.deleteTeam(); confirmYes(b); b.w.openSetup();
  assert.equal(b.ev('S.teams.length'), 1); assert.equal(b.$('setupForSel').value, team(b, 'A').id, 'the only remaining team is the default');
});

test('SETUP IS CLEAN EACH TIME: no players or kickers leak from the previous match into a new one', async () => {
  const { b } = await open(); addTeam(b, { name: 'Reds', names: players(15) }); addTeam(b, { name: 'Blues', names: players(15) });
  b.w.openSetup(); b.$('setupForSel').value = team(b, 'Reds').id; b.w.onSetupTeamSelect('for', team(b, 'Reds').id); assert.equal(b.ev('S.mySquad.length'), 15);
  b.w.closePage('pg-setup'); b.ev('S.teams.forEach(t => delete t.isDefault)'); b.w.openSetup(); assert.equal(b.$('setupForSel').value === '' || b.ev('S.teams.length') === 1, true); assert.equal(b.ev('S.mySquad.length'), 0, 'fresh setup starts empty');
});
