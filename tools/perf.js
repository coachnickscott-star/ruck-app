// Measures (a) bytes required at startup and (b) DOM mutations per second while the clock runs with two yellow cards.
// Usage: node tools/perf.js            -> measures the working tree
//        node tools/perf.js <git-ref>  -> measures www/ as of that ref (old builds get a stub supabase so they can boot)
const { JSDOM, VirtualConsole } = require('jsdom');
const fs = require('fs'), path = require('path'), cp = require('child_process');
const ref = process.argv[2];
const read = f => ref ? cp.execSync(`git show ${ref}:www/${f}`, { maxBuffer: 1 << 28 }) : fs.readFileSync(path.join(__dirname, '..', 'www', f));
let html = read('index.html').toString('utf8');
const localSrcs = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1]).filter(s => !/^https?:/.test(s));
const startupFiles = ['index.html', ...localSrcs.filter(s => !/pdf|mammoth/.test(s) || !!ref)];
let bytes = 0; startupFiles.forEach(f => { try { bytes += read(f).length; } catch (e) {} });
const ext = [...html.matchAll(/(?:src|href)="(https?:\/\/[^"]+)"/g)].map(m => m[1]).filter(u => !/englandrugby|wa\.me/.test(u));
html = html.replace(/<script src="([^"]+)"><\/script>/g, (_, s) => /^https?:/.test(s) ? '<script>window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:null}}),signOut:async()=>{}},from:()=>({select:()=>({or:()=>({limit:async()=>({data:[]})})})})})}</script>' : '<script>' + (() => { try { return read(s).toString('utf8').replace(/<\/script/gi, '<\\/script'); } catch (e) { return ''; } })() + '</script>');
const vc = new VirtualConsole();
const dom = new JSDOM(html, { url: 'http://localhost/', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc, beforeParse(w) { w.fetch = () => Promise.reject(new Error('offline')); } });
const w = dom.window, $ = id => w.document.getElementById(id);
(async () => {
  await new Promise(r => setTimeout(r, 50));
  w.openSetup(); $('setupForSel').value = '_other'; w.onSetupTeamSelect('for', '_other'); $('setupForName').value = 'A'; $('setupAgSel').value = '_other'; w.onSetupTeamSelect('against', '_other'); $('setupAgName').value = 'B'; w.startMatch();
  w.handleMain();
  if (typeof w.eval('typeof E') !== 'undefined' && w.eval('typeof E') === 'object') { w.eval('E.addCard(M,{side:"for",playerNum:3},Date.now());E.addCard(M,{side:"for",playerNum:4},Date.now());renderCards(true)'); }
  else { w.eval('S.ycTimers=[{id:1,side:"for",playerNum:3,playerName:"#3",expiresAtMatchMs:S.ms+600000},{id:2,side:"for",playerNum:4,playerName:"#4",expiresAtMatchMs:S.ms+600000}];renderYCPills()'); }
  let muts = 0; const mo = new w.MutationObserver(l => { muts += l.length; }); mo.observe(w.document.body, { subtree: true, childList: true, characterData: true, attributes: true });
  const secs = 5; await new Promise(r => setTimeout(r, secs * 1000)); mo.disconnect();
  console.log(JSON.stringify({ ref: ref || 'working-tree', startupBytes: bytes, startupKB: +(bytes / 1024).toFixed(1), externalStartupRequests: ext.length, domMutationsPerSecondWhileRunning: +(muts / secs).toFixed(1) }));
  w.close(); process.exit(0);
})();
