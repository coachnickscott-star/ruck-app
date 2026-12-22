/* RugbyCoach.AI — UI layer. Core logic lives in util/engine/storage/ics/squad (unit-tested);
 * online services live in online.js and are strictly optional. This file must never depend on the network. */
'use strict';
const U = RC.util, E = RC.engine, ICS = RC.ics, SQUAD = RC.squad, T = RC.teams, NATIVE = RC.native.create({ log: (m, e) => console.warn(m, e) });

// ════════════════════════════════════════════════════════
// STORAGE (falls back to memory if localStorage is blocked)
// ════════════════════════════════════════════════════════
function pickStorage() {
  try { const k = '__rk_probe'; localStorage.setItem(k, '1'); localStorage.removeItem(k); return { ls: localStorage, persistent: true }; }
  catch (e) {
    const m = new Map();
    return { persistent: false, ls: { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: k => { m.delete(k); } } };
  }
}
const _st = pickStorage();
const store = RC.storage.createStore(_st.ls);

// ════════════════════════════════════════════════════════
// STATE
// ════════════════════════════════════════════════════════
const S = {
  scope: null,                        // account id the permanent data belongs to; null = signed out (the sign-in gate is shown, nothing permanent is readable)
  user: null,                         // email of the signed-in account; null = signed out (the sign-in gate is shown)
  settings: { dir: 'up', half: '40' },
  teams: [],
  pendType: null, pendSide: null, pendScorer: null, opId: null,
  selScorerNum: null, selKickerNum: null, whoTeamSelected: null,
  editTeamId: null, inlineSheetSide: null,
  _setupForTeamName: '', _setupAgTeamName: '',
  _convTryId: null, _convOutcome: null, _evId: null
};
let M = null;   // the active match (RC.engine state). null when no match is open.

function load() {
  const rep = store.init();
  { const a0 = store.getAccount(); if (a0 && a0.uid) { store.setScope(a0.uid); S.scope = a0.uid; } else document.body.classList.add('signed-out'); }   // synchronous hint; initAuth confirms it
  S.teams = store.getTeams();
  S.settings = store.getSettings(); applyTheme(); applyNativeSettings();
  if (!_st.persistent) setTimeout(() => toast('Storage is unavailable: matches will not be saved if you close the app.', 6000), 500);
  if (store.status.warnings.length) setTimeout(() => toast('Some saved data could not be read and was set aside safely.', 6000), 800);
  return rep;
}
function storageProblem(r) {
  if (!r || r.ok) return false;
  toast(r.error === 'quota' ? 'Your device storage is full — export a backup in Settings and free some space.' : 'Could not save to this device.', 7000);
  return true;
}
function saveTeams() { const r = store.setTeams(S.teams); storageProblem(r); if (r.ok) requestSync('team'); return r; }
function saveSetting(k, v) { S.settings[k] = v; storageProblem(store.setSettings(S.settings)); requestSync('settings'); }
function persistMatch() { if (!M || S._recovering) return; if (M.phase === 'fulltime' && (M.savedToHistory || M.pendingSaved)) return; M.lastSeenAt = Math.max(M.lastSeenAt, Date.now()); const r = store.setActiveMatch(M); if (!r.ok && !S._warnedQuota) { S._warnedQuota = true; storageProblem(r); } }

// ════════════════════════════════════════════════════════
// SMALL UI HELPERS
// ════════════════════════════════════════════════════════
const $ = id => document.getElementById(id);
function gset(id, prop, val) { const el = $(id); if (el) el[prop] = val; }
function gcls(id, method, cls) { const el = $(id); if (el) el.classList[method](cls); }
function show(id, on, disp) { const el = $(id); if (el) el.style.display = on ? (disp || '') : 'none'; }
const esc = U.esc;
let _toastT = null;
function toast(msg, ms) {
  let el = $('toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite'); document.body.appendChild(el); }
  el.textContent = msg; el.classList.add('show');
  clearTimeout(_toastT); _toastT = setTimeout(() => el.classList.remove('show'), ms || 2600);
}
/** Custom confirmation (never touches the match clock). */
function askConfirm(title, sub, okLabel, onOk, danger, onCancel) {
  gset('cfmTitle', 'textContent', title); gset('cfmSub', 'textContent', sub); gset('cfmOk', 'textContent', okLabel || 'OK');
  const ok = $('cfmOk'); ok.style.background = danger ? 'var(--red)' : ''; ok.onclick = () => { $('dlg-confirm').classList.remove('show'); onOk(); };
  $('cfmCancel').onclick = () => { $('dlg-confirm').classList.remove('show'); if (onCancel) onCancel(); };
  $('dlg-confirm').classList.add('show');
}
function openPage(p) { $(p).classList.add('open'); }
function closePage(p) { $(p).classList.remove('open'); if (p === 'pg-match') setTimeout(flushPendingGate, 0); if (p === 'pg-match' || p === 'pg-team-edit' || p === 'pg-setup') requestSync('closed'); }
function openOvl(id) { const el = $(id); el.classList.add('show'); el.onclick = e => { if (e.target === el) closeOvl(id); }; }
function closeOvl(id) { $(id).classList.remove('show'); }
function fmtMs(ms) { return U.fmtMs(ms); }
function sideName(side) { return !M ? '' : side === 'for' ? M.myTeam : M.opp; }

// delegated actions for dynamically generated lists (no inline handlers with interpolated data)
const ACTIONS = {
  teamOpts: d => showTeamOptions(d.id),
  recentOpts: d => showRecentMatchOptions(d.id),
  fixtureStart: d => startMatchFromFixture(+d.idx),
  removeKicker: d => removeKicker(+d.idx, d.inline === '1'),
  kickAdd: d => toggleKickerSelect(+d.num, d.inline === '1'),
  evOpts: d => openEvOpts(d.id),
  dismissCard: d => { E.dismissCard(M, d.id); persistMatch(); renderCards(true); },
  sheetLoad: d => sheetLoad(d.id), sheetDup: d => sheetDup(d.id), sheetDel: d => sheetDel(d.id), oppPick: d => oppPick(+d.i)
};
document.addEventListener('click', e => { const el = e.target.closest && e.target.closest('[data-act]'); if (!el) return; const f = ACTIONS[el.dataset.act]; if (f) f(el.dataset, e); });

// ════════════════════════════════════════════════════════
// AUTHENTICATION — mandatory sign-in gate. Launching never needs the network: the gate decision comes from the
// locally stored session + the offline policy (session.js). The server is consulted in the background.
// ════════════════════════════════════════════════════════
let online = null, sessionAdapter = null;
const A = { level: 'none', view: 'boot', busy: false, pendingEmail: '', lastVerifyErr: null, lastVerifyAt: 0, gatePending: null, signingOut: false, verifying: false, resendTimer: null, deepLinksSeen: {} };
const AUTH_URL = RC.online.CONFIG.authUrl;
const RECOVERY_FLAG = 'rk3_recovery_pending';
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const MIN_NEW_PW = 8;

function isNative() { try { return !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()); } catch (e) { return false; } }
/* The page does not bundle Capacitor's JS runtime, so `Capacitor.registerPlugin` is NOT available on device (verified on the
 * iOS 27 simulator); the native bridge exposes plugins as Capacitor.Plugins.<Name>. registerPlugin is used when present. */
function nativePlugin(name) {
  try { const C = window.Capacitor; if (C && C.Plugins && C.Plugins[name]) return C.Plugins[name]; if (C && typeof C.registerPlugin === 'function') return C.registerPlugin(name); } catch (e) { /* ignore */ }
  return null;
}
function isOffline() { return typeof navigator !== 'undefined' && navigator.onLine === false; }
function matchLive() { return !!M && $('pg-match') && $('pg-match').classList.contains('open'); }
function policyNow(cached) { const acc = store.getAccount(); return RC.session.evaluate({ cached, verifiedAt: acc && acc.verifiedAt, now: Date.now() }); }
function setFlag(k, on) { try { if (on) _st.ls.setItem(k, '1'); else _st.ls.removeItem(k); } catch (e) { /* ignore */ } }
function getFlag(k) { try { return _st.ls.getItem(k) === '1'; } catch (e) { return false; } }

async function initAuth() {
  const native = isNative();
  sessionAdapter = RC.session.createAdapter({
    native, plugin: native ? nativePlugin('SecureStorage') : null, ls: _st.ls,
    onWarn: (why, d) => {
      // The coach-facing warning stays (and the session is NEVER written to plain storage). The cause is logged without any key or value: for the
      // Keychain, osStatus -34018 means this build was not signed with entitlements (a simulator/debug build made without code signing).
      console.warn('[auth] secure storage unavailable: ' + why + (d ? ' op=' + d.op + ' code=' + d.code + ' osStatus=' + d.osStatus : ''));
      setTimeout(() => toast('Could not save your sign-in securely on this device. You may need to sign in again next time.', 7000), 500);
    }
  });
  try { online = RC.online.create(typeof supabase !== 'undefined' ? supabase : undefined, { storage: sessionAdapter }); } catch (e) { online = RC.online.create(undefined); }
  let mig = {}; try { mig = await RC.session.migrateLegacySession(_st.ls, sessionAdapter, AUTH_URL); } catch (e) { /* retried next launch */ }
  const cached = await RC.session.readCached(sessionAdapter, AUTH_URL);
  let acc = store.getAccount();
  const silentClaimOk = !!(cached && acc && acc.email === cached.email);   // the signed-in account is the one this phone already belonged to
  if (cached && !cached.userId && cached.email) cached.userId = 'e_' + cached.email.toLowerCase().replace(/[^a-z0-9]/g, '');   // fallback so local data is still isolated per account
  if (cached && cached.email && (!acc || acc.email !== cached.email)) { store.setAccount(cached.email); acc = store.getAccount(); }
  if (cached && cached.userId) { store.setAccount(cached.email, { uid: cached.userId }); acc = store.getAccount(); }
  // Upgrade from a build that stored the session in plain localStorage: grant the normal offline window from now.
  if (cached && mig.migrated && !(acc && acc.verifiedAt)) { store.markVerified(Date.now()); }
  online.onAuthChange(onAuthEvent);
  window.addEventListener('online', () => { if (S.user) verifyNow(); requestSync('online', 1500); });
  initDeepLinks();
  if (cached && cached.userId) {
    applyScope(cached.userId);
    if (silentClaimOk) { const pool = store.poolSummary(); if (!pool.empty && !pool.claimedBy) { const r = store.claimPool(cached.userId); if (r.ok) { S.teams = store.getTeams(); renderHome(); } } }   // upgrade: existing data follows the existing account, silently
  }
  applyGateFromPolicy(cached, { first: true });
}

/** Launch cover: until the sign-in state is known nothing of the app is visible (body.launching, see index.html). Idempotent. */
function endLaunch() { try { document.body.classList.remove('launching'); } catch (e) { /* ignore */ } }
/** If the sign-in state cannot be determined, fail CLOSED (registration/sign-in gate; saved data stays on the phone, hidden) rather than stay on the cover or expose data. */
function failClosed() { try { S.user = null; A.level = 'none'; applyScope(null); showAuth(store.getLastEmail() ? 'signin' : 'signup', { dismissible: false, force: true }); } catch (e) { console.error('fail-closed failed', e); } finally { endLaunch(); } }
/** Decide what the user sees from local information only; the launch cover is lifted only after that decision is applied. */
function applyGateFromPolicy(cached, o) { try { applyGateInner(cached, o); } finally { endLaunch(); } }
function applyGateInner(cached, o) {
  const verdict = policyNow(cached);
  if (cached && cached.email) S.user = cached.email;
  if (cached && getFlag(RECOVERY_FLAG)) { A.pendingEmail = cached.email || ''; showAuth('newpass'); return; }
  if (verdict.state === 'trusted') { A.level = 'local'; hideAuth(); renderAccount(); verifyNow(); runAfterSignIn(); return; }
  if (verdict.state === 'verify-required') {
    S.user = cached.email; renderAccount();
    showAuth('verify', { reason: verdict.reason });
    verifyNow(); return;
  }
  // No account: registration or sign-in is REQUIRED before anything else. Saved data stays on the phone (hidden, never deleted) and returns after sign-in.
  S.user = null; A.level = 'none'; applyScope(null);
  showAuth(store.getLastEmail() ? 'signin' : 'signup', { dismissible: false, force: true });
}

async function verifyNow() {
  if (!online || !online.available() || A.verifying) return;
  A.verifying = true; setVerifyUi(true);
  const r = await online.verify();
  A.verifying = false; setVerifyUi(false);
  if (r.ok && r.signedOut) { await endSession(r.error || RC.online.MESSAGES['session-invalid']); return; }
  if (r.ok) {
    S.user = r.email; store.setAccount(r.email, r.userId ? { uid: r.userId } : undefined); store.markVerified(Date.now()); store.setLastEmail(r.email);
    A.level = 'remote'; A.lastVerifyErr = null; A.lastVerifyAt = Date.now();
    if (r.userId && !S.scope) applyScope(r.userId);
    if (A.view === 'verify') hideAuth();
    requestSync('verified', 1000);
    renderAccount(); return;
  }
  // Could not reach the server (offline / paused project / timeout): never sign the user out for that.
  A.lastVerifyErr = r;
  const cached = await RC.session.readCached(sessionAdapter, AUTH_URL), v = policyNow(cached);
  if (v.state === 'trusted') { A.level = 'local'; renderAccount(); return; }
  S.user = cached ? cached.email : S.user; renderAccount();
  showAuth('verify', { reason: v.reason, error: r.error });
}
function retryVerify() { A.lastVerifyErr = null; setVerifyUi(true); verifyNow(); }
function setVerifyUi(busy) {
  if (A.view !== 'verify') return;
  const b = $('vfRetry'); if (b) { b.disabled = busy; b.textContent = busy ? 'Checking…' : 'Try again'; }
}
function onAuthEvent(event, session) {
  // The auth library announces our OWN sign-out asynchronously; ignore that echo so it can never end the NEXT account's session.
  if (event === 'SIGNED_OUT' && !A.signingOut && S.user && Date.now() - (A.ownSignOutAt || 0) > 2000) { endSession(RC.online.MESSAGES['session-invalid']); }
  else if (event === 'TOKEN_REFRESHED' && session && session.user) { store.markVerified(Date.now()); A.level = 'remote'; A.lastVerifyErr = null; renderAccount(); }
  else if (event === 'PASSWORD_RECOVERY') { setFlag(RECOVERY_FLAG, true); }
}
/** The server rejected the session (revoked, password changed elsewhere, account deleted) or it lapsed. */
async function endSession(msg) {
  const email = S.user || (store.getAccount() || {}).email; if (email) store.setLastEmail(email);
  try { if (online) await online.clearLocal(); } catch (e) { /* ignore */ }
  store.setAccount(null); S.user = null; A.level = 'none'; setFlag(RECOVERY_FLAG, false);
  // Saved data is kept on the phone and returns when this account signs in again. During a live match the switch waits, so that match is still saved to THIS account.
  if (matchLive()) A.scopeResetPending = true; else applyScope(null);
  showAuth('signin', { email, msg: (msg || RC.online.MESSAGES['session-invalid']) + ' Your saved teams and matches are kept on this phone.', info: true });
}

// ── gate presentation ──
function showAuth(view, o) {
  o = o || {};
  if (matchLive() && !o.force && view !== 'boot') { A.gatePending = { view, o }; renderBanner(); return; }  // never interrupt a live match (an explicit tap on a full-time button passes force)
  A.gatePending = null;
  $('pg-auth').classList.add('open'); authView(view, o);   // the gate can never be dismissed: the app needs an account
}
function hideAuth() { A.gatePending = null; $('pg-auth').classList.remove('open'); A.view = 'none'; renderBanner(); }
function flushPendingGate() {
  if (matchLive()) return;
  if (A.scopeResetPending) { A.scopeResetPending = false; applyScope(null); }
  if (!A.gatePending) return;
  const g = A.gatePending; A.gatePending = null; showAuth(g.view, g.o);
}
function authView(name, o) {
  o = o || {}; A.view = name;
  { const n = $('authSaveNote'), p = store.getPending(); if (n) { if (p && ['signin', 'signup', 'confirm', 'forgot', 'code'].indexOf(name) >= 0) { n.textContent = 'Your finished match (' + pendingSummary(p) + ') is safe on this phone.' + (p.intent === 'save' ? ' It will be saved to your account as soon as you are signed in.' : ''); n.style.display = ''; } else n.style.display = 'none'; } }
  document.querySelectorAll('#pg-auth .auth-view').forEach(v => v.classList.remove('on'));
  const el = $('av-' + name); if (el) el.classList.add('on');
  document.querySelectorAll('#pg-auth .auth-msg').forEach(m => { m.textContent = ''; m.className = 'auth-msg'; });
  ['siRetry', 'suRetry', 'fgRetry'].forEach(id => show(id, false));
  const email = o.email || A.pendingEmail || store.getLastEmail() || '';
  if (name === 'signin') { if (email && !$('siEmail').value) $('siEmail').value = email; if (o.msg) setMsg('siMsg', o.msg, o.info ? 'info' : ''); }
  if (name === 'signup' && email && !$('suEmail').value) $('suEmail').value = email;
  if (name === 'forgot') { $('fgEmail').value = $('siEmail').value || email; }
  if (name === 'code') { $('cdEmail').value = $('fgEmail').value || $('siEmail').value || email; }
  if (name === 'confirm') {
    // Entered after registering (email known) or from sign-in "I have a verification code" (e.g. the code was read on another device).
    const known = !!A.pendingEmail && !o.enterEmail;
    gset('cfEmail', 'textContent', A.pendingEmail); show('cfEmailRow', !known); show('cfIntro', known); $('cfEmailIn').value = known ? '' : (o.email || A.pendingEmail || '');
    $('cfCode').value = ''; show('cfSignin', known); if (known) startResendCooldown(30); else { clearInterval(A.resendTimer); const b = $('cfResend'); b.disabled = false; b.textContent = 'Send a new code'; }
    setTimeout(() => { const f = $(known ? 'cfCode' : 'cfEmailIn'); if (f && A.view === 'confirm') f.focus(); }, 120);
  }
  if (name === 'code') { $('cdCode').value = ''; setTimeout(() => { if (A.view === 'code') { const f = $(($('cdEmail').value ? 'cdCode' : 'cdEmail')); if (f) f.focus(); } }, 120); }
  if (name === 'verify') {
    const reasons = { 'grace-expired': 'It has been more than 30 days since your account was last confirmed online.', 'never-verified': 'We need to confirm your account once with our server.', 'clock-moved-back': 'Your device clock changed, so we need to confirm your account online.' };
    gset('vfTitle', 'textContent', 'Confirm your account');
    gset('vfText', 'textContent', (reasons[o.reason] || 'We need to confirm your account.') + ' Connect to the internet and tap Try again. Your teams and match history are safe on this device.');
    setMsg('vfMsg', o.error || (isOffline() ? RC.online.MESSAGES.offline : ''), '');
  }
}
function setMsg(id, text, cls) { const m = $(id); if (m) { m.textContent = text || ''; m.className = 'auth-msg' + (cls ? ' ' + cls : ''); } }
function togglePw(id, btn) { const i = $(id); const showIt = i.type === 'password'; i.type = showIt ? 'text' : 'password'; btn.textContent = showIt ? 'Hide' : 'Show'; btn.setAttribute('aria-label', showIt ? 'Hide password' : 'Show password'); }
function setBusy(btnId, busy, label) { const b = $(btnId); if (!b) return; if (busy) { b.dataset.label = b.textContent; b.textContent = label || 'Please wait…'; b.disabled = true; } else { b.textContent = b.dataset.label || b.textContent; b.disabled = false; } A.busy = busy; }
function startResendCooldown(sec) {
  clearInterval(A.resendTimer); const b = $('cfResend'); if (!b) return; let left = sec;
  const tick = () => { if (left > 0) { b.disabled = true; b.textContent = 'Send a new code (' + left + 's)'; left--; } else { clearInterval(A.resendTimer); b.disabled = false; b.textContent = 'Send a new code'; } };
  tick(); A.resendTimer = setInterval(tick, 1000);
}

function needOnlineLib(msgId) { if (!online || !online.available()) { setMsg(msgId, RC.online.MESSAGES.unconfigured, ''); return true; } return false; }
async function authSubmit(kind) {
  if (A.busy) return;
  if (kind === 'signin') {
    const email = $('siEmail').value.trim(), pw = $('siPass').value; show('siRetry', false);
    if (!EMAIL_RE.test(email)) return setMsg('siMsg', 'Please enter a valid email address.');
    if (!pw) return setMsg('siMsg', 'Please enter your password.');
    if (needOnlineLib('siMsg')) return;
    setMsg('siMsg', ''); setBusy('siBtn', true, 'Signing in…');
    try {
      const r = await online.signIn(email, pw);
      if (!r.ok) { setMsg('siMsg', r.error); show('siRetry', !!r.retryable); if (r.kind === 'unconfirmed') { A.pendingEmail = email; authView('confirm'); setMsg('cfMsg', 'Your email is not confirmed yet. Enter the 6-digit code we sent you, or tap "Send a new code".', 'info'); } return; }
      completeSignIn(r.email, undefined, r.userId); $('siPass').value = '';
    } finally { setBusy('siBtn', false); }
  } else if (kind === 'signup') {
    const email = $('suEmail').value.trim(), pw = $('suPass').value, pw2 = $('suPass2').value; show('suRetry', false);
    if (!EMAIL_RE.test(email)) return setMsg('suMsg', 'Please enter a valid email address.');
    if (pw.length < MIN_NEW_PW) return setMsg('suMsg', 'Password must be at least ' + MIN_NEW_PW + ' characters.');
    if (pw !== pw2) return setMsg('suMsg', 'The two passwords do not match.');
    if (needOnlineLib('suMsg')) return;
    setMsg('suMsg', ''); setBusy('suBtn', true, 'Creating account…');
    try {
      const r = await online.signUp(email, pw);
      if (!r.ok) { setMsg('suMsg', r.error); show('suRetry', !!r.retryable); return; }
      $('suPass').value = ''; $('suPass2').value = '';
      if (r.needsConfirmation) { A.pendingEmail = r.email; authView('confirm'); return; }
      completeSignIn(r.email, undefined, r.userId);
    } finally { setBusy('suBtn', false); }
  } else if (kind === 'verify') {
    const email = ($('cfEmailRow').style.display !== 'none' ? $('cfEmailIn').value : A.pendingEmail).trim(), code = RC.online.cleanCode($('cfCode').value);
    if (!EMAIL_RE.test(email)) return setMsg('cfMsg', 'Please enter the email address you registered with.');
    if (code.length < 6) return setMsg('cfMsg', RC.online.MESSAGES['bad-code']);
    if (needOnlineLib('cfMsg')) return;
    setMsg('cfMsg', ''); setBusy('cfVerify', true, 'Checking…');
    try {
      const r = await online.verifySignupCode(email, code);
      if (!r.ok) {
        const tail = r.kind === 'expired' ? ' Check the digits, or tap "Send a new code". If you have already confirmed, sign in instead.' : '';
        setMsg('cfMsg', (r.kind === 'expired' ? 'That code is not right, has expired, or was already used.' : r.error) + tail); const f = $('cfCode'); f.focus(); f.select && f.select(); return;
      }
      $('cfCode').value = ''; clearInterval(A.resendTimer);
      completeSignIn(r.email, 'Email confirmed — you are signed in', r.userId);   // establishes the session and continues to the home screen
    } finally { setBusy('cfVerify', false); }
  } else if (kind === 'forgot') {
    const email = $('fgEmail').value.trim(); show('fgRetry', false);
    if (!EMAIL_RE.test(email)) return setMsg('fgMsg', 'Please enter a valid email address.');
    if (needOnlineLib('fgMsg')) return;
    setMsg('fgMsg', ''); setBusy('fgBtn', true, 'Sending…');
    try {
      const r = await online.requestPasswordReset(email);
      if (!r.ok) { setMsg('fgMsg', r.error); show('fgRetry', !!r.retryable); return; }
      A.pendingEmail = email; $('fgEmail').value = email;
      // Same neutral wording whether or not the account exists (no account enumeration). The code screen is the main path; the link still works.
      authView('code', { email }); $('cdEmail').value = email;
      setMsg('cdMsg', 'If an account exists for ' + email + ', a 6-digit code is on its way (check spam too). Enter it below, or tap the link in the email.', 'ok');
    } finally { setBusy('fgBtn', false); }
  } else if (kind === 'code') {
    const email = $('cdEmail').value.trim(), code = $('cdCode').value.trim(), pw = $('cdPass').value;
    if (!EMAIL_RE.test(email)) return setMsg('cdMsg', 'Please enter a valid email address.');
    if (!code) return setMsg('cdMsg', 'Please enter the code from the email.');
    if (pw.length < MIN_NEW_PW) return setMsg('cdMsg', 'Password must be at least ' + MIN_NEW_PW + ' characters.');
    if (needOnlineLib('cdMsg')) return;
    setBusy('cdBtn', true, 'Checking…');
    try {
      const v = await online.verifyRecoveryCode(email, code);
      if (!v.ok) { setMsg('cdMsg', v.error); return; }
      setFlag(RECOVERY_FLAG, true);
      const u = await online.updatePassword(pw);
      if (!u.ok) { setMsg('cdMsg', u.error + ' Your code was accepted, so you can try again.'); return; }
      setFlag(RECOVERY_FLAG, false); $('cdPass').value = ''; $('cdCode').value = ''; completeSignIn(v.email, 'Password updated', v.userId);
    } finally { setBusy('cdBtn', false); }
  } else if (kind === 'newpass') {
    const pw = $('npPass').value, pw2 = $('npPass2').value;
    if (pw.length < MIN_NEW_PW) return setMsg('npMsg', 'Password must be at least ' + MIN_NEW_PW + ' characters.');
    if (pw !== pw2) return setMsg('npMsg', 'The two passwords do not match.');
    if (needOnlineLib('npMsg')) return;
    setBusy('npBtn', true, 'Saving…');
    try {
      const u = await online.updatePassword(pw);
      if (!u.ok) { setMsg('npMsg', u.error); if (u.kind === 'session-invalid') { setFlag(RECOVERY_FLAG, false); authView('forgot'); setMsg('fgMsg', 'That reset link has expired. Request a new one.'); } return; }
      setFlag(RECOVERY_FLAG, false); $('npPass').value = ''; $('npPass2').value = '';
      completeSignIn(u.email || (store.getAccount() || {}).email || S.user, 'Password updated', u.userId);
    } finally { setBusy('npBtn', false); }
  }
}
async function completeSignIn(email, toastMsg, uid) {
  if (!uid) { try { const c = await RC.session.readCached(sessionAdapter, AUTH_URL); uid = c && c.userId; } catch (e) { /* fall back below */ } }
  if (!uid) uid = 'e_' + String(email || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  S.user = email; store.setAccount(email, { uid }); store.markVerified(Date.now()); store.setLastEmail(email);
  A.level = 'remote'; A.lastVerifyErr = null; A.lastVerifyAt = Date.now(); A.pendingEmail = '';
  clearInterval(A.resendTimer); hideAuth();
  if (S.scope !== uid) applyScope(uid); else renderAccount();   // switching accounts on a shared phone swaps to THAT account's data
  toast(toastMsg || 'Signed in'); runAfterSignIn();
}
async function resendConfirm() {
  if ($('cfEmailRow').style.display !== 'none' && $('cfEmailIn').value.trim()) A.pendingEmail = $('cfEmailIn').value.trim();
  if (A.busy) return;
  if (!A.pendingEmail) { setMsg('cfMsg', 'Enter the email address you registered with first.'); return; }
  if (needOnlineLib('cfMsg')) return;
  setMsg('cfMsg', '', 'info'); const r = await online.resendConfirmation(A.pendingEmail);
  if (!r.ok) { setMsg('cfMsg', r.error); return; }
  setMsg('cfMsg', 'A new code is on its way. It can take a minute — check spam too. The previous code no longer works.', 'ok'); startResendCooldown(30); $('cfCode').value = ''; $('cfCode').focus();
}
/** "I have a verification code" on the sign-in screen: e.g. the code was received on another device, or the app was closed after registering. */
function enterCodeFromSignin() { A.pendingEmail = ''; authView('confirm', { enterEmail: true, email: $('siEmail').value.trim() }); }
async function resendResetCode() {
  const email = $('cdEmail').value.trim(); if (A.busy) return;
  if (!EMAIL_RE.test(email)) return setMsg('cdMsg', 'Please enter your account email first.');
  if (needOnlineLib('cdMsg')) return;
  const r = await online.requestPasswordReset(email); if (!r.ok) return setMsg('cdMsg', r.error);
  setMsg('cdMsg', 'If an account exists for ' + email + ', a new code is on its way. The previous code no longer works.', 'ok'); $('cdCode').value = '';
  const b = $('cdResend'); let left = 30; b.disabled = true; clearInterval(A.cdTimer);
  const tick = () => { if (left > 0) { b.textContent = 'Send a new code (' + left-- + 's)'; } else { clearInterval(A.cdTimer); b.disabled = false; b.textContent = 'Send a new code'; } }; tick(); A.cdTimer = setInterval(tick, 1000);
}
/** Keeps only digits (paste, autofill, "123 456"), and submits the sign-up code automatically once six digits are in. */
function initCodeInputs() {
  [['cfCode', true], ['cdCode', false]].forEach(([id, auto]) => {
    const el = $(id); if (!el) return;
    el.addEventListener('input', () => {
      const d = RC.online.cleanCode(el.value).slice(0, 10); if (el.value !== d) el.value = d;
      if (auto && d.length === 6) setTimeout(() => { if (RC.online.cleanCode(el.value).length === 6 && !A.busy && A.view === 'confirm') authSubmit('verify'); }, 60);
    });
  });
}
function confirmedContinue() {
  authView('signin', { email: A.pendingEmail }); setMsg('siMsg', 'Enter your password to finish signing in.', 'info');
}

// ── deep links (email confirmation, password reset) ──
function initDeepLinks() {
  if (!isNative()) return;
  const app = nativePlugin('App'); if (!app) return;
  try { app.addListener('appUrlOpen', ev => { if (ev && ev.url) handleDeepLink(ev.url); }); } catch (e) { /* ignore */ }
  try { app.getLaunchUrl().then(r => { if (r && r.url) handleDeepLink(r.url); }).catch(() => {}); } catch (e) { /* ignore */ }
}
async function handleDeepLink(url) {
  if (!online || !online.available()) return;
  if (A.deepLinksSeen[url]) return; A.deepLinksSeen[url] = 1;
  const r = await online.handleAuthUrl(url);
  if (r.ignored) return;
  if (!r.ok) { A.pendingEmail = A.pendingEmail || ''; showAuth('signin', { msg: r.error, info: false }); return; }
  if (r.recovery) { setFlag(RECOVERY_FLAG, true); S.user = r.email; $('pg-auth').classList.add('open'); authView('newpass'); return; }
  completeSignIn(r.email, 'Email confirmed — you are signed in', r.userId);
}

// ── account screen / status ──
function ageText(ts) { if (!ts) return 'never'; const d = Math.floor((Date.now() - ts) / 86400000); return d <= 0 ? 'today' : d === 1 ? 'yesterday' : d + ' days ago'; }
function renderBanner() {
  const b = $('authBanner'); if (!b) return;
  let msg = '';
  if (A.gatePending) msg = 'Your sign-in needs renewing. You will be asked to sign in when you leave this match — your match is safe.';
  else if (S.user && A.level === 'local' && (A.lastVerifyErr || isOffline())) {
    const acc = store.getAccount() || {}, left = Math.max(0, Math.ceil((RC.session.OFFLINE_GRACE_MS - (Date.now() - (acc.verifiedAt || 0))) / 86400000));
    msg = 'Offline mode — matches and history work normally. Your account will be re-confirmed when you are back online (' + left + (left === 1 ? ' day' : ' days') + ' of offline use left).';
  }
  b.textContent = msg; b.style.display = msg ? '' : 'none';
}
function renderAccount() {
  show('accSignedIn', !!S.user);
  gset('setEmail', 'textContent', S.user || '—');
  const acc = store.getAccount() || {};
  gset('setAuthState', 'textContent', !S.user ? 'Signed out' : A.level === 'remote' ? 'Signed in · online' : 'Offline access · last confirmed ' + ageText(acc.verifiedAt));
  renderBanner();
}
function confirmDeleteAccount() { const c = $('delEraseLocal'); if (c) c.checked = true;   // default: erase this account's data from the phone (export is offered first)
  $('dlg-delete-account').classList.add('show'); }
async function deleteAccount() {
  $('dlg-delete-account').classList.remove('show');
  const erase = !!($('delEraseLocal') && $('delEraseLocal').checked);
  if (isOffline()) { toast('Connect to the internet to delete your account.', 4500); return; }
  if (!online || !online.available()) { toast(RC.online.MESSAGES.unconfigured, 4000); return; }
  toast('Deleting account…');
  A.signingOut = true;
  const uid = S.scope, r = await online.deleteAccount({ wipeCloud: syncAvailable() });
  if (!r.ok) { A.signingOut = false; toast(r.error, 6500); return; }
  store.setAccount(null); S.user = null; A.level = 'none'; store.setLastEmail('');
  if (erase) store.eraseUser(uid); else store.releaseToPool(uid);   // kept data becomes claimable by the next account you create or sign in to
  applyScope(null); closePage('pg-settings'); A.signingOut = false;
  $('siEmail').value = ''; $('suEmail').value = '';
  showAuth('signup', { force: true });
  toast(erase ? 'Account deleted and its data erased from this phone.' : 'Account deleted. Your teams and match history are kept on this phone; create an account to use them again.', 6000);
}
async function signOut() {
  A.signingOut = true;
  try { if (online) await online.signOut(); else if (sessionAdapter) for (const k of RC.session.authKeys(AUTH_URL)) await sessionAdapter.removeItem(k); }
  finally { A.signingOut = false; A.ownSignOutAt = Date.now(); }
  const email = S.user; if (email) store.setLastEmail(email);
  store.setAccount(null); S.user = null; A.level = 'none'; setFlag(RECOVERY_FLAG, false);
  $('siPass').value = ''; closePage('pg-settings'); applyScope(null);
  showAuth('signin', { email, force: true, info: true, msg: 'Signed out. Your teams and match history are kept on this phone and come back when you sign in.' });
}
/** On return to the foreground: re-evaluate the offline window and re-confirm if it has been a while. */
async function recheckAuth() {
  if (!S.user || !sessionAdapter) return;
  const cached = await RC.session.readCached(sessionAdapter, AUTH_URL), v = policyNow(cached);
  if (!cached) { await endSession(RC.online.MESSAGES['session-invalid']); return; }
  if (v.state === 'verify-required') { showAuth('verify', { reason: v.reason }); }
  if (!isOffline() && Date.now() - A.lastVerifyAt > 6 * 3600000) verifyNow(); else renderBanner();
}
function initOnline() { /* retained name for tests/tools: authentication now starts in initAuth() */ return initAuth(); }

// ════════════════════════════════════════════════════════
// ACCOUNT SCOPE · unsaved-match safety net · cloud backup
// ════════════════════════════════════════════════════════
/* Every normal use needs an account (the sign-in gate). Saved data is per account on the device (storage.js enforces the scope: with no
 * scope nothing permanent can be read or written). The ONLY thing held without an account is a finished match whose account vanished
 * (session lost mid-match) or one left by a pre-release build: it waits in the "pending save" slot until it is saved to an account the
 * user signs in to, or explicitly discarded. It is never deleted automatically. */
function applyScope(uid) {
  store.setScope(uid || null); S.scope = store.getScope();   // the store's cleaned id is the single source of truth
  document.body.classList.toggle('signed-out', !S.scope);
  S.teams = store.getTeams(); S.settings = store.getSettings(); applyTheme(); applyNativeSettings();
  initSync(); renderHome(); renderAccount();
  if (!M) { try { restoreActiveMatch(); } catch (e) { console.error('restore failed', e); } }
}
function pendingSummary(p) { const r = p.rec; return r.myTeam + ' ' + r.scFor + ' – ' + r.scAg + ' ' + r.opp; }
function renderPendingCard() {
  const c = $('pendingCard'); if (!c) return;
  const p = S.scope ? store.getPending() : null;
  c.innerHTML = p ? `<div class="held-card"><div class="held-t">Unsaved match</div><div class="held-s">${esc(pendingSummary(p))}: finished but not saved to an account. It stays on this phone until you save or discard it.</div><button class="held-btn" data-click="savePendingNow">Save to my account</button><button class="held-btn sec" data-click="sharePending">Share the result</button><button class="held-btn danger" data-click="discardPending">Discard this match</button></div>` : '';
}
function savePendingNow() { savePendingToAccount(); }
function savePendingToAccount() {
  const p = store.getPending(); if (!p) return true;
  if (!S.scope) return false;
  const r = store.commitPending();
  if (!r.ok) { storageProblem(r); toast('Could not save the match. It is still kept on this phone: try again.', 6000); return false; }
  if (M && M.id === p.rec.id) { M.pendingSaved = false; M.savedToHistory = true; store.clearActiveMatch(); syncMatchUI(); }
  renderHome(); toast('Match saved to your account', 3500); requestSync('match-saved'); return true;
}
function discardPending() {
  askConfirm('Discard this match?', 'This match will not be saved and cannot be recovered. You can share the result first.', 'Discard match', () => {
    store.clearPending(); store.clearActiveMatch();
    if (M) { stopUiTimer(); releaseWakeLock(); scheduleCardAlertsCancel(); M = null; closePage('pg-match'); }
    renderHome(); toast('Match discarded', 2500);
  }, true);
}
function sharePending() { const p = store.getPending(); if (!p) return; gset('sharePreview', 'textContent', 'Full time: ' + pendingSummary(p) + '\n\nScore update via RugbyCoach.AI — live match tracking for grassroots rugby'); openOvl('ovl-share'); }

// ── what happens right after signing in: claim old data → save the waiting match → offer cloud backup ──
function runAfterSignIn() {
  const steps = [offerClaim, handlePending, offerSyncConsent]; let i = 0;
  const next = () => { if (i < steps.length) { const f = steps[i++]; try { f(next); } catch (e) { console.error('post-sign-in step failed', e); next(); } } };
  next();
}
function offerClaim(next) {
  const pool = store.poolSummary();
  if (!S.scope || pool.empty || pool.claimedBy || A.claimAsked) return next();
  A.claimAsked = true;
  gset('clSub', 'textContent', 'This phone has ' + pool.teams + ' team' + (pool.teams === 1 ? '' : 's') + ' and ' + pool.matches + ' match' + (pool.matches === 1 ? '' : 'es') + ' saved by an earlier version. Add them to ' + (S.user || 'this account') + '? They are copied, so they also stay on this phone.');
  S._claimNext = next; $('dlg-claim').classList.add('show');
}
function claimChoice(yes) {
  $('dlg-claim').classList.remove('show');
  if (yes && S.scope) {
    const r = store.claimPool(S.scope);
    if (r.ok) { S.teams = store.getTeams(); renderHome(); toast('Added ' + r.teamsAdded + ' team(s) and ' + r.matchesAdded + ' match(es) to your account', 4000); requestSync('claim'); }
    else toast('Could not add the saved data. It is still safe on this phone.', 5000);
  }
  const n = S._claimNext; S._claimNext = null; if (n) n();
}
function handlePending(next) {
  const p = store.getPending(); if (!p || !S.scope) return next();
  if (p.intent === 'save') { savePendingToAccount(); return next(); }
  askConfirm('Save your unsaved match?', pendingSummary(p) + ' is finished but not saved. Add it to ' + (S.user || 'your account') + '?', 'Save match', () => { savePendingToAccount(); next(); }, false, () => next());
}

// ── cloud backup (Phase 1) ──
let SYNC = null, _syncT = null, _syncRetry = null;
function syncAvailable() { return window.__RC_SYNC === true || RC.online.CONFIG.syncAvailable === true; }
function editorOpen() { return ['pg-team-edit', 'pg-setup', 'pg-sheet-inline'].some(id => { const el = $(id); return !!(el && el.classList.contains('open')); }); }
function syncBusy() { return (!!M && M.phase !== 'fulltime') || editorOpen(); }   // never while a match is in progress (kick-off to full time) or a team is being edited
function initSync() {
  SYNC = null; clearTimeout(_syncT);
  if (!S.scope || !syncAvailable() || !online || !online.available()) { renderSyncSection(); return; }
  SYNC = RC.sync.create({ store, transport: online.syncTransport, isBusy: syncBusy, isOnline: () => !isOffline(), onStatus: renderSyncStatus, onLocalChange: onSyncLocalChange });
  SYNC.refreshStatus(); renderSyncSection();
  if (SYNC.state().enabled) requestSync('start');
}
function requestSync(reason, delay) {
  if (!SYNC || !SYNC.state().enabled) return;
  clearTimeout(_syncT); _syncT = setTimeout(runSync, delay == null ? (window.__RC_SYNC_DELAY != null ? window.__RC_SYNC_DELAY : 2500) : delay);
}
async function runSync() {
  if (!SYNC || !SYNC.state().enabled) return;
  if (syncBusy()) { clearTimeout(_syncT); _syncT = setTimeout(runSync, 15000); return; }
  await SYNC.syncNow();
  const st = SYNC.status();
  if (st.state === 'auth') verifyNow();
  else if (st.state === 'error' || st.state === 'unavailable') { clearTimeout(_syncRetry); _syncRetry = setTimeout(() => requestSync('retry', 0), 5 * 60000); }
}
function onSyncLocalChange(c) {
  S.teams = store.getTeams();
  if (c && c.settings) { S.settings = store.getSettings(); applyTheme(); applyNativeSettings(); syncSettingsToggles(); }
  renderHome();
}
function agoText(ts) { const m = Math.floor((Date.now() - ts) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.floor(m / 60) + ' h ago' : Math.floor(m / 1440) + ' days ago'; }
function renderSyncSection() {
  const sec = $('syncSection'); if (!sec) return;
  const on = !!S.scope && syncAvailable() && !!SYNC; sec.style.display = on ? '' : 'none'; if (!on) return;
  const s = SYNC.state();
  gset('syncToggleLbl', 'textContent', s.paused ? 'Turn backup on again' : s.enabled ? 'Turn off backup' : 'Turn on backup');
  show('syncNowRow', s.enabled && !s.paused); show('syncNamesRow', s.enabled); show('syncWipeRow', true);
  const nm = $('syncNames'); if (nm) nm.checked = s.names !== false;
  renderSyncStatus(SYNC.status());
}
function renderSyncStatus(st) {
  const el = $('syncStatus'); if (!el || !SYNC) return; const s = SYNC.state(), n = st.pending || 0, chg = n + ' change' + (n === 1 ? '' : 's');
  let t;
  if (!s.enabled) t = s.declined ? 'Off: your data is only on this phone' : 'Off';
  else if (s.paused || st.state === 'epoch') t = 'Your cloud backup was deleted from another device. Turn backup on again to back up this phone.';
  else if (st.state === 'syncing') t = 'Backing up…';
  else if (st.state === 'offline') t = 'Waiting for a connection' + (n ? ' · ' + chg + ' waiting' : '');
  else if (st.state === 'unavailable') t = 'Backup is not available right now. Your data is safe on this phone.';
  else if (st.state === 'auth') t = 'Open the app online to refresh your sign-in';
  else if (st.state === 'error') t = st.error || 'Backup problem. Your data is safe on this phone.';
  else t = (n ? chg + ' waiting · ' : '') + 'Backed up ' + (s.lastSyncAt ? agoText(s.lastSyncAt) : 'not yet');
  el.textContent = t; renderConflicts();
}
function renderConflicts() {
  const box = $('syncConflicts'); if (!box || !SYNC) return; const list = store.getConflicts();
  box.innerHTML = list.map(c => {
    const nm = c.local ? (c.local.name || (c.local.myTeam ? c.local.myTeam + ' v ' + c.local.opp : 'an item')) : 'a deleted item';
    const why = c.reason === 'deleted-elsewhere' ? 'was deleted on another device' : c.reason === 'deleted-here-edited-elsewhere' ? 'was deleted here but changed on another device, so it was kept' : 'was replaced by a newer version from another device';
    return `<div class="sync-conf">Your version of <b>${esc(nm)}</b> ${why}.${c.local ? `<br><button data-click="syncRestoreConflict" data-args='${esc(JSON.stringify([c.cid]))}'>Restore my version as a copy</button>` : ''}<button data-click="syncDismissConflict" data-args='${esc(JSON.stringify([c.cid]))}'>Dismiss</button></div>`;
  }).join('');
}
function syncToggle() {
  if (!SYNC) return; const s = SYNC.state();
  if (s.enabled && !s.paused) { SYNC.disable(); renderSyncSection(); return; }
  S._consentNext = null; $('dlg-sync-consent').classList.add('show');
}
function offerSyncConsent(next) {
  if (!SYNC) return next(); const s = SYNC.state();
  if (s.enabled || s.declined || s.consentAt) return next();
  S._consentNext = next; $('dlg-sync-consent').classList.add('show');
}
async function syncConsent(yes) {
  $('dlg-sync-consent').classList.remove('show'); const n = S._consentNext; S._consentNext = null;
  if (SYNC) {
    if (yes) { const names = !!$('scNames').checked, fresh = !!SYNC.state().paused; renderSyncSection(); await SYNC.enable({ names, fresh }); renderSyncSection(); }
    else { SYNC.decline(); renderSyncSection(); }
  }
  if (n) n();
}
function syncNowClick() { if (!SYNC) return; if (isOffline()) { toast('You are offline. Backup will run when you are back online.', 3500); return; } toast('Backing up…', 1500); requestSync('manual', 0); }
function onToggleSyncNames(on) { if (!SYNC) return; SYNC.setNames(!!on); requestSync('names', 0); }
function syncWipe() {
  if (!SYNC) return;
  askConfirm('Delete your cloud data?', 'This removes the copy stored in your account and turns backup off. Your teams and matches stay on this phone.', 'Delete cloud data', async () => {
    if (isOffline()) { toast('Connect to the internet to delete your cloud data.', 4500); return; }
    const r = await SYNC.wipeCloud(); renderSyncSection(); toast(r.ok ? 'Cloud data deleted. Everything is still on this phone.' : (r.error || 'Could not delete cloud data. Try again.'), 5000);
  }, true);
}
function syncRestoreConflict(cid) { if (!SYNC) return; const r = SYNC.restoreConflict(cid); toast(r.ok ? 'Restored as a copy' : 'Could not restore', 2500); renderConflicts(); }
function syncDismissConflict(cid) { if (SYNC) { SYNC.dismissConflict(cid); renderConflicts(); } }

// ════════════════════════════════════════════════════════
// HOME
// ════════════════════════════════════════════════════════
function renderTeamListHome() {
  const c = $('teamListHome');
  if (S.teams.length === 0) { c.innerHTML = '<div class="teams-empty">No teams yet. Create one to get started.</div>'; return; }
  const def = T.defaultTeam(S.teams), ordered = S.teams;
  c.innerHTML = ordered.map(t => { const sub = t.league || '', n = T.sheetsOf(t).length; return `<div class="team-item" role="button" tabindex="0" data-act="teamOpts" data-id="${esc(U.safeId(t.id))}"><div class="team-item-badge">${esc(t.name.substring(0, 2).toUpperCase())}</div><div class="team-item-info"><div class="team-item-name">${esc(t.name)}${def && def.id === t.id ? '<span class="def-pill">Default</span>' : ''}</div><div class="team-item-sub">${esc(sub)}${sub && n ? ' · ' : ''}${n ? n + (n === 1 ? ' sheet' : ' sheets') : ''}</div></div><div class="team-item-chv">›</div></div>`; }).join('');
}
function renderRecentMatches() {
  const h = store.getHistory(), s = $('recentSection'), r = $('recentList');
  if (h.length === 0) { s.style.display = 'none'; r.innerHTML = ''; return; }
  s.style.display = 'block';
  r.innerHTML = h.map(m => `<div class="recent-item" role="button" tabindex="0" data-act="recentOpts" data-id="${esc(U.safeId(m.id))}"><div><div class="ri-teams">${esc(m.myTeam)} vs ${esc(m.opp)}</div><div class="ri-meta">${esc(m.date || '—')}${m.early ? ' · ended early' : ''}</div></div><div class="ri-score">${esc(m.scFor)}–${esc(m.scAg)}</div></div>`).join('');
}
function upcomingFixtures() { const t0 = new Date(new Date().toDateString()); return store.getFixtures().filter(f => new Date(f.date) >= t0); }
function renderUpcomingMatches() {
  const sec = $('upcomingSection'), list = $('upcomingList'); if (!sec || !list) return;
  const up = upcomingFixtures().slice(0, 5);
  if (!up.length) { sec.style.display = 'none'; return; }
  sec.style.display = 'block'; const todayStr = new Date().toDateString();
  list.innerHTML = up.map((f, i) => {
    const d = new Date(f.date), isToday = d.toDateString() === todayStr;
    const label = isToday ? 'Today' : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
    const teams = f.home && f.away ? `${f.home} vs ${f.away}` : f.summary;
    return `<div class="upcoming-item${isToday ? ' today' : ''}"><div class="ui-left"><div class="ui-teams">${esc(teams)}</div>${f.location ? `<div class="ui-meta">${esc(f.location)}</div>` : ''}${isToday ? `<button class="ui-start-btn" data-act="fixtureStart" data-idx="${i}">Start match →</button>` : ''}</div><div class="ui-date${isToday ? ' today-lbl' : ''}">${esc(label)}</div></div>`;
  }).join('');
}
function renderHomeActionCard() {
  const c = $('homeActionCard');
  if (S.teams.length > 0) {
    // One tap to the match setup with the default team and its latest sheet already chosen.
    const t = T.defaultTeam(S.teams) || S.teams[0], sh = T.latestSheet(t);
    const sub = sh ? `Team sheet: ${esc(sh.name)} · ${sh.squad.length} players` : 'Tap to set up a new match with your team.';
    c.innerHTML = `<div class="home-card" data-click="openSetup" data-args='["${esc(U.safeId(t.id))}"]'><div class="home-card-eyebrow">Quick Start</div><div class="home-card-title">Start match with ${esc(t.name)}</div><div class="home-card-sub">${sub}</div><button class="home-cta">Start match →</button></div>`;
  } else {
    c.innerHTML = `<div class="home-card" data-click="openSetup"><div class="home-card-eyebrow">Match Tracker</div><div class="home-card-title">Track a match</div><div class="home-card-sub">Follow the score, log who scored, and share the result in real time.</div><button class="home-cta">Start match →</button></div>`;
  }
}
function renderHome() { renderPendingCard(); renderHomeActionCard(); renderTeamListHome(); renderRecentMatches(); renderUpcomingMatches(); }

function showTeamOptions(id) { S._selectedTeamId = id; const t = S.teams.find(x => x.id === id); if (!t) return; gset('teamOptTeamName', 'textContent', t.name); const d = T.defaultTeam(S.teams), isDef = !!(d && d.id === id); gset('teamOptDefault', 'textContent', isDef ? 'Default team ✓' : 'Make default team'); gset('teamOptDefault', 'disabled', isDef); openOvl('ovl-team-options'); }
function setDefaultFromOptions() { const id = S._selectedTeamId; closeOvl('ovl-team-options'); if (!S.teams.some(t => t.id === id)) return; T.setDefault(S.teams, id); S.teams.forEach(t => { if (!t.isDefault) delete t.isDefault; }); saveTeams(); renderHome(); toast('Default team set'); }
function showRecentMatchOptions(id) { S._selectedMatchId = id; const m = store.getHistory().find(x => x.id === id); if (!m) return; gset('matchOptTitle', 'textContent', `${m.myTeam} vs ${m.opp}`); openOvl('ovl-match-options'); }
function startMatchWithTeam() {
  const t = S.teams.find(x => x.id === S._selectedTeamId); if (!t) return;
  closeOvl('ovl-team-options'); openSetup(t.id);
}
function editTeamFromOptions() { const id = S._selectedTeamId; closeOvl('ovl-team-options'); openEditTeam(id); }
function deleteTeam() {
  const id = S._selectedTeamId, t = S.teams.find(x => x.id === id); if (!t) return;
  closeOvl('ovl-team-options');
  askConfirm('Delete team?', `"${t.name}" and its saved squad will be removed. Past match history is not affected.`, 'Delete', () => {
    S.teams = S.teams.filter(x => x.id !== id); saveTeams(); renderHome();
  }, true);
}
function deleteMatch() {
  const id = S._selectedMatchId; closeOvl('ovl-match-options');
  askConfirm('Delete this match?', 'It will be removed from your match history.', 'Delete', () => { store.deleteMatch(id); renderRecentMatches(); requestSync('match-deleted'); }, true);
}
function openPrivacyPage() { openPage('pg-privacy'); }
function openHelpPage() { openPage('pg-help'); }
function openAddTeam() { S.editTeamId = null; openEditTeam(null); }
function openSettings() {
  openPage('pg-settings'); renderAccount();
  $('setDir').value = S.settings.dir; $('setHalf').value = S.settings.half; syncSettingsToggles();
  const u = store.getFixturesUrl(), inp = $('icsUrlInput'); if (inp && u) inp.value = u;
}

// ════════════════════════════════════════════════════════
// TEAM EDITOR / SQUAD SHEETS (all names rendered through esc / textContent)
// ════════════════════════════════════════════════════════
const clone = o => JSON.parse(JSON.stringify(o));
function openEditTeam(id) {
  S.editTeamId = id; const t = id ? S.teams.find(x => x.id === id) : null;
  S._editTeam = t ? clone(t) : { id: null, name: '', league: '', club: '', squad: [], kickers: [], sheets: [] };
  if (!Array.isArray(S._editTeam.sheets)) S._editTeam.sheets = [];
  const cur = T.latestSheet(S._editTeam); S._editSheetId = cur ? cur.id : null;
  gset('teamEditNavTitle', 'textContent', t ? 'Edit Team' : 'Add Team');
  $('teTeamName').value = t ? t.name : ''; $('teLeague').value = t ? t.league : '';
  const d = T.defaultTeam(S.teams); $('teDefault').checked = !!(t && d && d.id === t.id) || (!t && S.teams.length === 0);
  S._editTeamKickers = cur ? clone(cur.kickers || []) : []; $('teSheetName').value = cur ? cur.name : '';
  renderSquadGrid(cur ? cur.squad : [], false); renderKickersList(S._editTeamKickers, false); renderSheetList(); openPage('pg-team-edit');
}
function renderSquadGrid(squad, inline) {
  const g = $(inline ? 'squadGridInline' : 'squadGrid'); g.innerHTML = '';
  const sec = txt => { const d = document.createElement('div'); d.className = 'sq-sec'; d.textContent = txt; g.appendChild(d); };
  for (let i = 1; i <= 23; i++) {
    if (i === 1) sec('Starting XV (1–15)'); if (i === 16) sec('Substitutes (16–23)');
    const p = squad.find(x => x.num === i);
    const cell = document.createElement('div'); cell.className = 'sq-cell';
    const n = document.createElement('span'); n.className = 'sq-num'; n.textContent = i;
    const inp = document.createElement('input'); inp.type = 'text'; inp.className = 'sq-inp'; inp.id = 'sq_' + i; inp.placeholder = ' '; inp.value = p ? p.name : '';
    inp.setAttribute('aria-label', 'Player ' + i + ' name'); inp.maxLength = 40;
    cell.append(n, inp); g.appendChild(cell);
  }
}
function fmtDay(ms) { return ms ? new Date(ms).toLocaleDateString('en-GB') : ''; }
function renderSheetList() {
  const et = S._editTeam, list = T.sheetsOf(et), c = $('sheetList');
  if (!list.length) { c.innerHTML = '<div class="teams-empty">No saved sheets yet. Fill in the grid and press Save, or import from a file.</div>'; return; }
  c.innerHTML = list.map(sh => { const id = esc(U.safeId(sh.id)), nm = esc(sh.name), when = fmtDay(sh.usedAt || sh.updatedAt), cur = sh.id === S._editSheetId;
    return `<div class="sheet-row${cur ? ' cur' : ''}"><button class="sh-name" data-act="sheetLoad" data-id="${id}" aria-label="Load sheet ${nm}">${nm}${cur ? ' ✓' : ''}<small>${sh.squad.length} players${when ? ' · ' + when : ''}</small></button><button class="sh-b" data-act="sheetDup" data-id="${id}" aria-label="Duplicate sheet ${nm}">Copy</button><button class="sh-b d" data-act="sheetDel" data-id="${id}" aria-label="Delete sheet ${nm}">Delete</button></div>`; }).join('');
}
/** Is the grid different from the sheet it was loaded from? (so loading another sheet can warn instead of silently discarding typing) */
function editorDirty() {
  const cur = S._editSheetId && T.findSheet(S._editTeam, S._editSheetId), sq = JSON.stringify(readSquad($('pg-team-edit'))), kk = JSON.stringify(S._editTeamKickers || []);
  return cur ? (sq !== JSON.stringify(cur.squad || []) || kk !== JSON.stringify(cur.kickers || [])) : (sq !== '[]' || kk !== '[]');
}
function sheetLoad(id) {
  const go = () => { const sh = T.findSheet(S._editTeam, id); if (!sh) return; S._editSheetId = sh.id; S._editTeamKickers = clone(sh.kickers || []); $('teSheetName').value = sh.name; renderSquadGrid(sh.squad, false); renderKickersList(S._editTeamKickers, false); renderSheetList(); toast('Loaded "' + sh.name + '"'); };
  if (id !== S._editSheetId && editorDirty()) askConfirm('Discard changes?', 'The grid has changes that are not saved to its sheet. Load the other sheet anyway?', 'Load sheet', go, true); else go();
}
function sheetDup(id) {
  const r = T.duplicateSheet(S._editTeam, id, Date.now()); if (r.error) { toast(r.error === 'limit' ? 'A team can keep up to ' + T.MAX_SHEETS + ' sheets.' : 'Sheet not found.'); return; }
  if (persistEditorTeam()) { renderSheetList(); toast('Copied as "' + r.name + '"'); }
}
function sheetDel(id) {
  const sh = T.findSheet(S._editTeam, id); if (!sh) return;
  askConfirm('Delete this sheet?', '"' + sh.name + '" will be removed. Past matches keep their own copy of the players.', 'Delete', () => {
    T.deleteSheet(S._editTeam, id);
    if (S._editSheetId === id) { const nx = T.latestSheet(S._editTeam); S._editSheetId = nx ? nx.id : null; S._editTeamKickers = nx ? clone(nx.kickers) : []; $('teSheetName').value = nx ? nx.name : ''; renderSquadGrid(nx ? nx.squad : [], false); renderKickersList(S._editTeamKickers, false); }
    if (persistEditorTeam()) renderSheetList();
  }, true);
}
/** Writes the grid into the sheet being edited (or a new one) on the editor's working copy. */
function captureGrid() {
  const et = S._editTeam, squad = readSquad($('pg-team-edit')), kickers = clone(S._editTeamKickers || []), nm = $('teSheetName').value.trim(), now = Date.now();
  const cur = S._editSheetId && T.findSheet(et, S._editSheetId);
  if (cur && !cur.virtual) { const r = T.saveSheet(et, { id: cur.id, name: nm || cur.name, squad, kickers }, now); return r; }
  if (squad.length || kickers.length) { const r = T.saveSheet(et, { name: nm || (cur ? cur.name : 'Main squad'), squad, kickers }, now); if (!r.error) { S._editSheetId = r.id; $('teSheetName').value = r.name; } return r; }
  return {};
}
/** Commits the working copy to the account's teams (no page change). Returns the stored team or null. */
function persistEditorTeam() {
  const name = $('teTeamName').value.trim(); if (!name) { toast('Team name required'); return null; }
  const et = S._editTeam; let t = S.editTeamId ? S.teams.find(x => x.id === S.editTeamId) : null;
  if (!t) { t = { id: U.newId('t') }; S.teams.push(t); S.editTeamId = t.id; }
  t.name = name; t.league = $('teLeague').value.trim();
  t.squad = clone(et.squad || []); t.kickers = clone(et.kickers || []); t.sheets = clone(et.sheets || []); if (!t.sheets.length) delete t.sheets;
  if ($('teDefault').checked) T.setDefault(S.teams, t.id); else if (t.isDefault) t.isDefault = false;
  S.teams.forEach(x => { if (!x.isDefault) delete x.isDefault; });
  return saveTeams().ok === false ? null : t;
}
function saveSheetAsNew() {
  const et = S._editTeam, squad = readSquad($('pg-team-edit'));
  if (!squad.length) { toast('Enter at least one player first'); return; }
  let nm = $('teSheetName').value.trim() || 'Team sheet'; if (T.sheetsOf(et).some(x => x.name === nm)) nm = nm + ' (new)';
  const r = T.saveSheet(et, { name: nm, squad, kickers: clone(S._editTeamKickers || []) }, Date.now()); if (r.error) { toast('A team can keep up to ' + T.MAX_SHEETS + ' sheets.'); return; }
  S._editSheetId = r.id; $('teSheetName').value = r.name;
  if (persistEditorTeam()) { renderSheetList(); renderHome(); toast('Saved as "' + r.name + '"'); }
}
function readSquad(root) { const sq = []; for (let i = 1; i <= 23; i++) { const e = root.querySelector('#sq_' + i); const nm = e ? e.value.trim() : ''; if (nm) sq.push({ num: i, name: nm }); } return sq; }
function kickerRows(kickers, inline) {
  return '<div style="padding:8px 0">' + kickers.map((k, i) => `<div style="display:flex;align-items:center;justify-content:space-between;padding:8px 12px;border-bottom:.5px solid var(--sep);font-size:14px"><span>#${esc(k.num)} ${esc(k.name)}</span><button class="kick-x" aria-label="Remove kicker ${esc(k.name)}" data-act="removeKicker" data-idx="${i}" data-inline="${inline ? 1 : 0}">×</button></div>`).join('') + '</div>';
}
function renderKickersList(kickers, inline) { const c = $(inline ? 'kickersListInline' : 'kickersList'); c.innerHTML = kickers.length ? kickerRows(kickers, inline) : ''; }
function renderKickersListInline() { renderKickersList(S._inlineTeamKickers || [], true); }
function removeKicker(idx, inline) {
  if (inline) { S._inlineTeamKickers.splice(idx, 1); renderKickersListInline(); }
  else { S._editTeamKickers.splice(idx, 1); renderKickersList(S._editTeamKickers, false); }
}
function autoFillNums() { for (let i = 1; i <= 15; i++) { const e = $('sq_' + i); if (e && !e.value.trim()) e.value = 'Player ' + i; } }
function autoFillInline() { const g = $('squadGridInline'); for (let i = 1; i <= 15; i++) { const e = g.querySelector('#sq_' + i); if (e && !e.value.trim()) e.value = 'Player ' + i; } }
function kickerPickGrid(sq, inline) {
  $('addKickerGrid').innerHTML = sq.map(p => `<button class="sc-btn" id="${inline ? 'aisel_' : 'aksel_'}${p.num}" data-act="kickAdd" data-num="${p.num}" data-inline="${inline ? 1 : 0}"><div class="sc-n">${p.num}</div><div class="sc-nm">${esc(p.name || 'Unnamed')}</div></button>`).join('');
}
function openAddKickerDialog() {
  const sq = readSquad($('pg-team-edit'));
  S._addKickerMode = 'edit'; S._editSquadForKickers = sq; kickerPickGrid(sq, false); openOvl('ovl-add-kicker');
}
function openAddKickerDialogInline() {
  const sq = readSquad($('squadGridInline'));
  if (sq.length === 0) { toast('Enter players first, then add kickers'); return; }
  S._addKickerMode = 'inline'; S._inlineSquadForKickers = sq; kickerPickGrid(sq, true); openOvl('ovl-add-kicker');
}
function toggleKickerSelect(num, inline) {
  const e = $((inline ? 'aisel_' : 'aksel_') + num); if (!e) return;
  const arr = inline ? S._inlineTeamKickers : S._editTeamKickers, idx = arr.findIndex(x => x.num === num);
  if (idx >= 0) { arr.splice(idx, 1); e.classList.remove('sel'); }
  else { const sq = inline ? S._inlineSquadForKickers : S._editSquadForKickers, p = sq && sq.find(x => x.num === num); if (p) { arr.push(p); e.classList.add('sel'); } }
}
function toggleKickerSelectInline(num) { toggleKickerSelect(num, true); }
function confirmAddKicker() {
  if (S._addKickerMode === 'edit') renderKickersList(S._editTeamKickers, false);
  else { if (S.inlineSheetSide === 'for') S._setupForTeamKickers = S._inlineTeamKickers; else S._setupOppTeamKickers = S._inlineTeamKickers; renderKickersListInline(); }
  closeOvl('ovl-add-kicker');
}
function saveTeam() {
  if (!$('teTeamName').value.trim()) { toast('Team name required'); return; }
  const r = captureGrid(); if (r && r.error) { toast('A team can keep up to ' + T.MAX_SHEETS + ' sheets.'); return; }
  if (!persistEditorTeam()) return;
  renderHome(); closePage('pg-team-edit');
}

// ════════════════════════════════════════════════════════
// MATCH SETUP
// ════════════════════════════════════════════════════════
function openSetup(presetTeamId) {
  // Every setup starts clean: nothing from the previous match's squads leaks into this one.
  S._setupForTeamName = ''; S._setupAgTeamName = ''; S.mySquad = []; S.oppSquad = []; S._setupForTeamKickers = []; S._setupOppTeamKickers = [];
  S._setupForTeamId = null; S._setupAgTeamId = null; S._setupForSheetId = null; S._setupAgSheetId = null;
  $('setupForSel').value = ''; $('setupAgName').value = ''; show('setupAgNameRow', false); $('setupAgSel').value = ''; $('setupForName').value = ''; show('setupForNameRow', false);
  show('setupForSheetRow', false); show('setupAgSheetRow', false);
  const std = ['40', '35', '30', '25', '20', '7', '10'], hv = String(S.settings.half || '40');
  if (std.includes(hv)) { $('setupHalf').value = hv; show('customHalfRow', false); $('customHalfVal').value = ''; } else { $('setupHalf').value = 'custom'; show('customHalfRow', true); $('customHalfVal').value = hv; }
  $('setupDir').value = S.settings.dir; $('setupYC').value = '10'; show('customYCRow', false); $('customYCVal').value = '';
  renderSetupTeams(); renderOppSuggest();
  const t = (typeof presetTeamId === 'string' && S.teams.find(x => x.id === presetTeamId)) || T.defaultTeam(S.teams);   // the default team (and its latest sheet) is ready to go
  if (t) selectSetupTeam('for', t.id);
  openPage('pg-setup');
}
function renderSetupTeams() {
  const opts = '<option value="">Choose a saved team…</option>' + S.teams.map(t => `<option value="${esc(U.safeId(t.id))}">${esc(t.name)}</option>`).join('') + '<option value="_other">Type a team name or search England clubs…</option>';
  $('setupForSel').innerHTML = opts; $('setupAgSel').innerHTML = opts;
}
/** Choose a saved team for a side exactly as if it had been picked in the list. */
function selectSetupTeam(side, id) { $(side === 'for' ? 'setupForSel' : 'setupAgSel').value = id; onSetupTeamSelect(side, id); }
function onSetupTeamSelect(side, id) {
  const isFor = side === 'for', row = $(isFor ? 'setupForNameRow' : 'setupAgNameRow');
  const set = (name, squad, kick, tid, sid) => { if (isFor) { S._setupForTeamName = name; S.mySquad = squad; S._setupForTeamKickers = kick; S._setupForTeamId = tid; S._setupForSheetId = sid; } else { S._setupAgTeamName = name; S.oppSquad = squad; S._setupOppTeamKickers = kick; S._setupAgTeamId = tid; S._setupAgSheetId = sid; } };
  show(isFor ? 'setupForSheetRow' : 'setupAgSheetRow', false);
  if (id === '_other') { set('', [], [], null, null); row.style.display = ''; setTimeout(() => $(isFor ? 'setupForName' : 'setupAgName').focus(), 50); return; }
  row.style.display = 'none';
  if (!id) { set('', [], [], null, null); return; }
  const t = S.teams.find(x => x.id === id); if (!t) { set('', [], [], null, null); return; }
  const sh = T.latestSheet(t);   // most recently used / saved sheet is offered first
  set(t.name, clone(sh ? sh.squad : (t.squad || [])), clone(sh ? sh.kickers : (t.kickers || [])), t.id, sh ? sh.id : null);
  renderSetupSheets(side, t, sh ? sh.id : null);
}
function renderSetupSheets(side, team, selId) {
  const isFor = side === 'for', list = T.sheetsOf(team), sel = $(isFor ? 'setupForSheet' : 'setupAgSheet');
  if (!list.length) { show(isFor ? 'setupForSheetRow' : 'setupAgSheetRow', false); return; }
  sel.innerHTML = list.map(x => `<option value="${esc(U.safeId(x.id))}">${esc(x.name)} · ${x.squad.length} players</option>`).join(''); sel.value = selId || list[0].id;
  show(isFor ? 'setupForSheetRow' : 'setupAgSheetRow', true);
}
function onSetupSheetSelect(side, id) {
  const isFor = side === 'for', t = S.teams.find(x => x.id === (isFor ? S._setupForTeamId : S._setupAgTeamId)); if (!t) return;
  const sh = T.findSheet(t, id); if (!sh) return;
  if (isFor) { S.mySquad = clone(sh.squad); S._setupForTeamKickers = clone(sh.kickers); S._setupForSheetId = sh.id; } else { S.oppSquad = clone(sh.squad); S._setupOppTeamKickers = clone(sh.kickers); S._setupAgSheetId = sh.id; }
}
/** Previous opponents (from saved match history, so available offline) as one-tap suggestions. */
function renderOppSuggest() {
  const c = $('oppSuggest'); if (!c) return; const names = T.recentOpponents(store.getHistory(), S.teams, 6); S._oppNames = names;
  if (!names.length) { c.innerHTML = ''; c.style.display = 'none'; return; }
  c.style.display = ''; c.innerHTML = '<div class="lbl">Previous opponents</div>' + names.map((n, i) => `<button type="button" class="chip" data-act="oppPick" data-i="${i}">${esc(n)}</button>`).join('');
}
function oppPick(i) {
  const n = (S._oppNames || [])[i]; if (!n) return;
  const t = S.teams.find(x => T.nameKey(x.name) === T.nameKey(n));
  if (t) { selectSetupTeam('against', t.id); return; }
  $('setupAgSel').value = '_other'; onSetupTeamSelect('against', '_other'); $('setupAgName').value = n; S._setupAgTeamName = n;
}
function handleKickoffToggle(side) { const f = $('toggleFor'), a = $('toggleAg'); if (f.checked && a.checked) { if (side === 'for') a.checked = false; else f.checked = false; } }
function onHalfDurChange() { show('customHalfRow', $('setupHalf').value === 'custom'); }
function onYCDurChange() { show('customYCRow', $('setupYC').value === 'custom'); }
function openTeamSheetForSetup(side) {
  S.inlineSheetSide = side;
  if (side === 'for') {
    const sel = $('setupForSel');
    S._setupForTeamName = sel.value === '_other' ? $('setupForName').value.trim() : sel.value ? sel.options[sel.selectedIndex].text : '';
    S._inlineTeamKickers = S._setupForTeamKickers || [];
  } else {
    const sel = $('setupAgSel');
    if (sel.value === '_other' || !sel.value) S._setupAgTeamName = $('setupAgName').value.trim(); else S._setupAgTeamName = sel.options[sel.selectedIndex].text;
    S._inlineTeamKickers = S._setupOppTeamKickers || [];
  }
  renderSquadGrid((side === 'for' ? S.mySquad : S.oppSquad) || [], true); renderKickersListInline();
  gset('sheetInlineTitle', 'textContent', (side === 'for' ? (S._setupForTeamName || 'Home') : (S._setupAgTeamName || 'Away')) + ' – Team Sheet');
  openPage('pg-sheet-inline');
}
function saveSheetInline() {
  const squad = readSquad($('squadGridInline'));
  if (S.inlineSheetSide === 'for') { S.mySquad = squad; S._setupForTeamKickers = S._inlineTeamKickers; } else { S.oppSquad = squad; S._setupOppTeamKickers = S._inlineTeamKickers; }
  closePage('pg-sheet-inline');
}
function saveTeamFromSheet() {
  const squad = readSquad($('squadGridInline')); if (!squad.length) { toast('Enter at least one player first'); return; }
  let teamName = '';
  if (S.inlineSheetSide === 'for') teamName = $('setupForSel').value === '_other' ? $('setupForName').value.trim() : (S._setupForTeamName || '');
  else teamName = (!$('setupAgSel').value || $('setupAgSel').value === '_other') ? $('setupAgName').value.trim() : (S._setupAgTeamName || '');
  if (!teamName) { toast('Enter a team name on the match setup page first'); return; }
  const kickers = clone(S._inlineTeamKickers || []), existing = S.teams.find(t => T.nameKey(t.name) === T.nameKey(teamName));
  const nameSheet = () => 'Sheet ' + new Date().toLocaleDateString('en-GB');
  if (existing) {
    askConfirm('Save to this team?', `Save this team sheet to "${existing.name}" as a new sheet (your other saved sheets are kept)?`, 'Save sheet', () => {
      const r = T.saveSheet(existing, { name: nameSheet(), squad, kickers }, Date.now()); if (r.error) { toast('A team can keep up to ' + T.MAX_SHEETS + ' sheets.'); return; }
      saveTeams(); renderHome(); toast('Team sheet saved');
    });
    return;
  }
  const t = { id: U.newId('t'), name: teamName, league: '', squad: [], kickers: [] }; T.saveSheet(t, { name: 'Main squad', squad, kickers }, Date.now());
  S.teams.push(t); saveTeams(); renderHome(); renderSetupTeams();
  if (S.inlineSheetSide === 'for') { S._setupForTeamName = teamName; setTimeout(() => { $('setupForSel').value = t.id; show('setupForNameRow', false); }, 50); }
  toast('Team saved');
}

// ── Teamsheet import: deterministic LOCAL parsing only (no data leaves the device) ──
const _loaded = {};
function loadScript(src) {
  if (_loaded[src]) return _loaded[src];
  return (_loaded[src] = new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => { delete _loaded[src]; rej(new Error('Could not load ' + src)); }; document.head.appendChild(s); }));
}
function triggerSheetUpload(side) { S.inlineSheetSide = side; const inp = $('sheetFileInput'); inp.value = ''; inp.click(); }
async function handleSheetFileUpload(e) {
  const file = e.target.files && e.target.files[0]; if (!file) return;
  const side = S.inlineSheetSide;
  toast('Reading file…', 1500);
  try {
    const name = file.name.toLowerCase(); let text = '';
    if (name.endsWith('.pdf')) text = await extractPdfText(file);
    else if (name.endsWith('.docx')) text = await extractDocxText(file);
    else if (name.endsWith('.txt')) text = await file.text();
    else { toast('Please choose a .pdf, .docx or .txt file', 4000); return; }
    const res = SQUAD.parseSquadDetailed(text), squad = res.players;
    if (!squad.length) { toast('Could not find players in that file. You can type the team sheet in manually.', 5000); return; }
    openImportReview(squad, side, res.warnings);
  } catch (err) { console.error('Teamsheet import failed', err); toast('Could not read that file. You can type the team sheet in manually.', 5000); }
}
/** Review screen: nothing is added until the coach confirms. Duplicates, bad numbers and replacements are flagged. */
function currentSquadFor(side) { return side === 'edit' ? readSquad($('pg-team-edit')) : ((side === 'for' ? S.mySquad : S.oppSquad) || []); }
function openImportReview(parsed, side, warnings) {
  S._ir = { side, rows: T.reviewImport(parsed, currentSquadFor(side)) };
  const list = $('irList'); list.textContent = '';
  const flagText = { number: 'Shirt number must be 1–23.', duplicate: 'This number appears more than once.', replaces: 'Replaces the name already on this number.', name: 'Name looks too short.' };
  S._ir.rows.forEach((r, i) => {
    const row = document.createElement('div'); row.className = 'ir-row';
    const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = r.include; cb.id = 'ir_c' + i; cb.setAttribute('aria-label', 'Include ' + (r.name || 'player ' + (i + 1)));
    const num = document.createElement('input'); num.type = 'text'; num.inputMode = 'numeric'; num.id = 'ir_n' + i; num.value = r.num; num.maxLength = 2; num.setAttribute('aria-label', 'Shirt number');
    const nm = document.createElement('input'); nm.type = 'text'; nm.id = 'ir_m' + i; nm.value = r.name; nm.maxLength = 40; nm.setAttribute('aria-label', 'Player name');
    row.append(cb, num, nm); list.appendChild(row);
    if (r.flags.length) { const f = document.createElement('div'); f.className = 'ir-flag'; f.textContent = r.flags.map(x => flagText[x]).join(' '); list.appendChild(f); }
  });
  gset('irNote', 'textContent', S._ir.rows.length + ' players found. ' + (warnings && warnings.length ? warnings.join(' ') + ' ' : '') + 'Nothing is saved until you confirm. Fix any name or number, and untick anyone who should not be added. ' + (side === 'edit' ? '' : 'Players are added to this match; use "Save to team" in the team sheet to keep them.'));
  openOvl('ovl-import-review');
}
function cancelImportReview() { closeOvl('ovl-import-review'); S._ir = null; }
function confirmImportReview() {
  if (!S._ir) return; const picked = [], seen = {};
  for (let i = 0; i < S._ir.rows.length; i++) {
    if (!$('ir_c' + i).checked) continue;
    const num = parseInt($('ir_n' + i).value, 10), name = $('ir_m' + i).value.trim();
    if (!(num >= 1 && num <= 23)) { toast('Shirt numbers must be between 1 and 23.', 4000); return; }
    if (seen[num]) { toast('Number ' + num + ' is used twice. Change one or untick it.', 4000); return; }
    if (name.length < 1) { toast('Every selected player needs a name.', 4000); return; }
    seen[num] = 1; picked.push({ num, name });
  }
  if (!picked.length) { toast('No players selected.', 3000); return; }
  const side = S._ir.side, merged = currentSquadFor(side).filter(p => !seen[p.num]).concat(picked).sort((a, b) => a.num - b.num);
  closeOvl('ovl-import-review'); S._ir = null;
  if (side === 'edit') { renderSquadGrid(merged, false); toast(picked.length + ' players added — press Save to keep them', 4500); return; }
  if (side === 'for') S.mySquad = merged; else S.oppSquad = merged;
  openTeamSheetForSetup(side); toast(picked.length + ' players added to this match', 3500);
}
async function extractPdfText(file) {
  if (typeof pdfjsLib === 'undefined') await loadScript('vendor/pdf.min.js');
  pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';
  const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise; let text = '';
  for (let i = 1; i <= pdf.numPages; i++) {
    const content = await (await pdf.getPage(i)).getTextContent(); let lastY = null, line = '';
    content.items.forEach(it => { const y = it.transform ? Math.round(it.transform[5]) : null; if (lastY !== null && y !== null && Math.abs(y - lastY) > 3) { text += line.trim() + '\n'; line = ''; } line += it.str + ' '; lastY = y; });
    text += line.trim() + '\n';
  }
  return text;
}
async function extractDocxText(file) {
  if (typeof mammoth === 'undefined') await loadScript('vendor/mammoth.browser.min.js');
  return (await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() })).value;
}
function showUploadStatus(msg) {
  let el = $('uploadStatusMsg');
  if (!el) { el = document.createElement('div'); el.id = 'uploadStatusMsg'; el.setAttribute('role', 'status'); el.style.cssText = 'position:fixed;bottom:100px;left:50%;transform:translateX(-50%);background:var(--lbl);color:var(--bg);padding:10px 20px;border-radius:20px;font-size:14px;font-weight:600;z-index:9999;max-width:90vw;text-align:center'; document.body.appendChild(el); }
  el.textContent = msg; el.style.display = 'block';
}
function hideUploadStatus() { const el = $('uploadStatusMsg'); if (el) el.style.display = 'none'; }

// ── Fixtures ──
function fixtureStatus(msg, colour) { const st = $('fixtureImportStatus'); if (st) { st.textContent = msg; st.style.display = 'block'; st.style.color = colour || 'var(--lbl3)'; } }
async function fetchCalendarText(url) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null, t = setTimeout(() => ctrl && ctrl.abort(), 15000);
  try {
    const http = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.CapacitorHttp; // native fetch: no CORS limits
    if (http && typeof http.get === 'function') { const r = await http.get({ url, responseType: 'text' }); if (r.status >= 200 && r.status < 300 && typeof r.data === 'string') return r.data; throw new Error('HTTP ' + r.status); }
    const resp = await fetch(url, { signal: ctrl ? ctrl.signal : undefined, credentials: 'omit', redirect: 'follow' });
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
    const txt = await resp.text(); if (txt.length > 2_000_000) throw new Error('too large'); return txt;
  } finally { clearTimeout(t); }
}
function applyFixtures(fixtures, url) {
  if (!fixtures.length) { fixtureStatus('No fixtures found in that calendar.', 'var(--red)'); return; }
  const r = store.setFixtures(fixtures, url); if (storageProblem(r)) return;
  fixtureStatus(`✓ ${fixtures.length} fixture${fixtures.length !== 1 ? 's' : ''} imported`, 'var(--blue)'); renderUpcomingMatches();
}
async function importFixturesFromUrl() {
  const v = U.validateFixtureUrl($('icsUrlInput').value); if (!v.ok) { fixtureStatus(v.error, 'var(--red)'); return; }
  fixtureStatus('Fetching fixtures…');
  try { applyFixtures(ICS.parseICS(await fetchCalendarText(v.url)), v.url); }
  catch (e) { fixtureStatus('Could not fetch fixtures from that link (it may block apps, or you may be offline). You can download the .ics file and use "Import .ics file" instead.', 'var(--red)'); }
}
async function handleFixtureFileUpload(e) {
  const f = e.target.files && e.target.files[0]; if (!f) return;
  if (f.size > 2_000_000) { fixtureStatus('That file is too large.', 'var(--red)'); return; }
  try { applyFixtures(ICS.parseICS(await f.text()), ''); } catch (err) { fixtureStatus('Could not read that file.', 'var(--red)'); }
  e.target.value = '';
}
function startMatchFromFixture(idx) {
  const f = upcomingFixtures()[idx]; if (!f) return;
  openSetup();
  setTimeout(() => {
    const fill = (selId, nameRowId, nameId, side, nm) => {
      if (!nm) return; const sel = $(selId), m = Array.from(sel.options).find(o => o.text.toLowerCase() === nm.toLowerCase() && o.value && o.value !== '_other');
      if (m) { sel.value = m.value; onSetupTeamSelect(side, m.value); } else { sel.value = '_other'; show(nameRowId, true); $(nameId).value = nm; }
    };
    fill('setupForSel', 'setupForNameRow', 'setupForName', 'for', f.home); fill('setupAgSel', 'setupAgNameRow', 'setupAgName', 'against', f.away);
  }, 100);
}

// ════════════════════════════════════════════════════════
// MATCH — UI driver on top of RC.engine
// ════════════════════════════════════════════════════════
const PAUSE_ICON = '<svg width="13" height="19" viewBox="0 0 13 19" aria-hidden="true" style="display:block;margin:auto"><rect x="0" y="0" width="4" height="19" rx="1.5" fill="currentColor"/><rect x="9" y="0" width="4" height="19" rx="1.5" fill="currentColor"/></svg>';
let _uiTimer = null, _clockTxt = null, _hb = 0, _cardSig = '', _cardEls = new Map();

function startUiTimer() { if (_uiTimer) return; _uiTimer = setInterval(uiTick, 250); }
function stopUiTimer() { if (_uiTimer) { clearInterval(_uiTimer); _uiTimer = null; } }
function uiTick() {
  if (!M || S._recovering) { stopUiTimer(); return; }
  const now = Date.now(), info = E.tick(M, now);
  if (info.clockWentBackwards) { persistMatch(); toast('The phone’s clock changed. Match time has been preserved.', 4000); }
  updClock(now); updCards(now);
  tickConversion(now);
  if (info.newlyExpired.length) onCardsExpired(info.newlyExpired);
  if (now - _hb >= 5000) { _hb = now; persistMatch(); }
  if (M.phase !== 'running' && M.phase !== 'paused') stopUiTimer();
}
function updClock(now, force) {
  const td = $('timerDisp'); if (!td || !M) return;
  now = now || Date.now();
  const abs = Math.abs(E.displayMs(M, now));
  const txt = U.fmtMs(abs);
  const over = E.isOvertime(M, now), key = txt + '|' + over;
  if (!force && key === _clockTxt) return;       // only touch the DOM when the visible value changes
  _clockTxt = key; td.textContent = txt;
  td.classList.toggle('negative', over); const card = document.querySelector('.timer-card'); if (card) card.classList.toggle('overtime', over);
  td.setAttribute('aria-label', (M.dir === 'down' ? 'Time remaining ' : 'Match time ') + txt);
}
// Yellow-card pills: rebuilt only when the card set changes; otherwise only the changed seconds text is touched.
function renderCards(force) {
  if (!M) return;
  const sig = M.cards.map(c => c.id + (c.expired ? 'x' : '')).join(',');
  if (!force && sig === _cardSig) return; _cardSig = sig; _cardEls = new Map();
  [['for', 'ycPillsFor'], ['against', 'ycPillsAg']].forEach(([side, id]) => {
    const el = $(id); if (!el) return; el.textContent = '';
    M.cards.filter(c => c.side === side).forEach(c => {
      const pill = document.createElement('div'); pill.className = 'yc-pill' + (c.expired ? ' expired' : ''); pill.setAttribute('role', 'button'); pill.tabIndex = 0;
      const tm = document.createElement('span'); tm.className = 'yc-pill-time';
      const nm = document.createElement('span'); nm.className = 'yc-pill-name'; nm.textContent = c.expired ? (c.playerName ? c.playerName + ' — back on' : 'Back on') : c.playerName;
      pill.append(tm, nm);
      if (c.expired) { pill.dataset.act = 'dismissCard'; pill.dataset.id = c.id; pill.setAttribute('aria-label', 'Yellow card expired. Tap to dismiss.'); tm.textContent = 'ON'; }
      pill.dataset.t = ''; _cardEls.set(c.id, { tm, pill, last: null, card: c }); el.appendChild(pill);
    });
  });
  updCards(Date.now(), true);
}
function updCards(now, force) {
  if (!M) return;
  if (!_cardSig && !M.cards.length) return;
  const sig = M.cards.map(c => c.id + (c.expired ? 'x' : '')).join(',');
  if (sig !== _cardSig) { renderCards(true); return; }
  _cardEls.forEach((o, id) => {
    const c = M.cards.find(x => x.id === id); if (!c || c.expired) return;
    const rem = E.cardRemainingMs(M, c, now), txt = U.fmtMs(Math.ceil(rem / 1000) * 1000);
    if (force || txt !== o.last) { o.tm.textContent = txt; o.last = txt; o.pill.setAttribute('aria-label', 'Yellow card ' + (c.playerName || '') + ', ' + txt + ' remaining'); }
  });
}
function onCardsExpired(list) {
  persistMatch(); renderCards(true); syncTouchline();
  list.forEach(c => { const m = 'Yellow card over: ' + (c.playerName || '') + ' (' + sideName(c.side) + ') — back on'; toast(m, 6000); announce(m); });
  NATIVE.haptic.warning();
}

// ── Native: wake lock, haptics, yellow-card notifications (all optional; see js/native.js) ──
function applyTheme() { const t = S.settings.theme; if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme; }
function onThemeChange(v) { saveSetting('theme', v === 'light' || v === 'dark' ? v : 'auto'); applyTheme(); }
/** Spoken (VoiceOver) status updates that have no visible focus change: score changes, card expiries. */
let _annT = null;
function announce(msg) { const el = $('announcer'); if (!el) return; clearTimeout(_annT); el.textContent = ''; _annT = setTimeout(() => { el.textContent = msg; }, 60); }
function applyNativeSettings() { NATIVE.configure({ haptics: S.settings.haptics !== false, keepAwake: S.settings.keepAwake !== false }); }
function alertsOn() { return S.settings.ycAlerts === 'on'; }
/** Re-sync OS notifications with the engine. Cheap and idempotent: call after anything that can move a card expiry. */
function scheduleCardAlerts() { syncTouchline(); return NATIVE.syncCardAlerts(M, E, alertsOn(), Date.now(), sideName); }
function scheduleCardAlertsCancel() { syncTouchline(true); return NATIVE.cancelCardAlerts(); }
function acquireWakeLock() { return NATIVE.keepAwake(); }
function releaseWakeLock() { return NATIVE.allowSleep(); }

/** Explain the benefit FIRST, then (only if the coach agrees) show the system permission prompt. */
function openAlertsExplainer(after) {
  S._alertsAfter = after || null;
  gset('alertsSub', 'textContent', 'A yellow card is timed on playing time. If your phone locks while the clock runs, the app cannot beep — but iOS can show a notification the moment the card is up, so you never miss when a player can come back. Nothing is sent over the internet and you can turn it off at any time.');
  $('dlg-alerts').classList.add('show');
}
async function alertsExplainerChoice(on) {
  $('dlg-alerts').classList.remove('show');
  const after = S._alertsAfter; S._alertsAfter = null;
  if (!on) { saveSetting('ycAlerts', 'off'); syncSettingsToggles(); if (after) after(); return; }
  const perm = await NATIVE.requestAlertPermission();
  if (perm === 'granted') { await NATIVE.ensureChannel(); saveSetting('ycAlerts', 'on'); toast('Yellow-card alerts are on'); }
  else { saveSetting('ycAlerts', 'off'); toast('Notifications are blocked. You can allow them in your phone\'s Settings → RugbyCoach.AI.', 6000); }
  syncSettingsToggles(); scheduleCardAlerts(); if (after) after();
}
function syncSettingsToggles() {
  const set = (id, v) => { const el = $(id); if (el) el.checked = v; };
  { const t = $('setTheme'); if (t) t.value = S.settings.theme === 'light' || S.settings.theme === 'dark' ? S.settings.theme : 'auto'; }
  set('setKeepAwake', S.settings.keepAwake !== false); set('setHaptics', S.settings.haptics !== false); set('setYcAlerts', alertsOn());
  set('setScoreAlerts', !!S.settings.scoreAlerts);
  show('scoreAlertRow', NATIVE.supportsAlerts() && !!NATIVE.plugin('Touchline'), '');
  show('ycAlertRow', NATIVE.supportsAlerts(), '');
}
function onToggleKeepAwake(on) { saveSetting('keepAwake', !!on); applyNativeSettings(); if (M && (M.phase === 'running' || M.phase === 'paused')) { if (on) acquireWakeLock(); else releaseWakeLock(); } }
function onToggleHaptics(on) { saveSetting('haptics', !!on); applyNativeSettings(); if (on) NATIVE.haptic.light(); }
function onToggleYcAlerts(on) {
  if (!on) { saveSetting('ycAlerts', 'off'); scheduleCardAlerts(); return; }
  $('setYcAlerts').checked = false;           // stays off until permission is actually granted
  openAlertsExplainer();
}
/** First yellow card of a new install: offer the alerts once (never at startup, never again if declined). */
function maybeOfferAlerts() {
  if (S.settings.ycAlerts && S.settings.ycAlerts !== 'unset') return;
  if (!NATIVE.supportsAlerts()) return;
  NATIVE.alertPermission().then(p => { if (p === 'denied') { saveSetting('ycAlerts', 'off'); return; } openAlertsExplainer(); });
}

/** Single source of truth for button / label state, derived from M.phase. */
function syncMatchUI() {
  if (!M) return;
  const ph = M.phase, running = ph === 'running', live = ph === 'running' || ph === 'paused';
  ['quickFor','quickAg','goalFor','goalAg'].forEach(id => { $(id).disabled = !live; });
  if (!live && PNL.goal) PNL.goal = null;
  gset('tlEdit', 'hidden', ph === 'ready' || !!M.viewOnly);
  renderScoring();
  const main = $('mainBtn'); main.innerHTML = running ? PAUSE_ICON : '▶'; main.setAttribute('aria-label', running ? 'Pause clock' : (ph === 'ready' ? 'Start match' : 'Resume clock'));
  main.disabled = !(ph === 'ready' || live); main.classList.toggle('ready', ph === 'ready');   // halo only before kick-off
  const hb = $('halfBtn'); hb.style.display = ''; hb.textContent = M.half === 1 ? 'HT' : 'FT'; hb.disabled = !live; hb.setAttribute('aria-label', M.half === 1 ? 'End first half' : 'End match (full time)');
  $('ycBtn').disabled = !live; $('ycBtn').setAttribute('aria-label', 'Yellow card');
  const td = $('timerDisp'); td.classList.toggle('live', running); td.classList.toggle('paused', ph === 'paused');
  // ONE concise status under the clock: duration before kick-off, then the period; paused keeps the period visible.
  const per = M.half === 1 ? '1st half' : '2nd half';
  gset('timerLbl', 'textContent', ph === 'ready' ? M.halfMins + ' min halves' : running ? per : ph === 'paused' ? 'Paused · ' + per : ph === 'halftime' ? 'Half time' : 'Full time');
  gcls('htBanner', ph === 'halftime' ? 'add' : 'remove', 'show');
  if (ph === 'halftime') { gset('htTimerLbl', 'textContent', 'First half ended at'); gset('htTimerDisp', 'textContent', fmtMs(M.firstHalfPlayedMs)); }
  const ft = ph === 'fulltime'; gcls('ftBanner', ft ? 'add' : 'remove', 'show');
  document.querySelector('.timer-ctrls').style.display = ft ? 'none' : '';
  if (ft) gset('ftScore', 'textContent', scoreLine());
  show('matchShareBtn', true); gset('clockTap', 'disabled', !live);
  updScore(); updUndo(); updClock(Date.now(), true); renderCards(true);
  if (S._recovering) { updClock(M.lastSeenAt, true); return; }
  if (live) startUiTimer(); else stopUiTimer();
  if (live) acquireWakeLock(); else releaseWakeLock();
  scheduleCardAlerts();
}
function scoreLine() { const s = E.score(M); return `${M.myTeam} ${s.for} – ${s.against} ${M.opp}`; }
function updScore() { if (!M) return; const s = E.score(M); gset('scoreFor', 'textContent', String(s.for)); gset('scoreAg', 'textContent', String(s.against)); $('scoreFor').setAttribute('aria-label', M.myTeam + ' score ' + s.for); $('scoreAg').setAttribute('aria-label', M.opp + ' score ' + s.against); }
function evLabel(e) {
  const who = (name, num) => name ? `${name} (#${num})` : num ? `#${num}` : 'Unknown';
  switch (e.type) {
    case 'try': return 'Try by ' + who(e.scorerName, e.scorer);
    case 'conversion': return 'Conversion by ' + who(e.kickerName, e.kicker);
    case 'conversion-missed': return 'Conversion missed by ' + who(e.kickerName, e.kicker);
    case 'pengoal': return 'Penalty goal by ' + who(e.kickerName, e.kicker);
    case 'dropgoal': return 'Drop goal by ' + who(e.kickerName, e.kicker);
    case 'penaltytry': return 'Penalty try';
    case 'yc': return e.label || 'Yellow card';
    default: return e.txt || 'Match event';
  }
}
function tlRows(evs, editable) {
  return evs.map(e => {
    const dot = e.type === 'yc' ? 'yc' : e.type === 'sys' ? 'sys' : e.side === 'for' ? 'for' : 'ag';
    const pending = e.type === 'try' && e.conv === 'pending' && editable ? ' <span class="tl-pend">conversion?</span>' : '';
    const act = editable && e.type !== 'sys' ? ` data-act="evOpts" data-id="${esc(U.safeId(e.id))}" role="button" tabindex="0" aria-label="Event options: ${esc(evLabel(e))}"` : '';
    return `<div class="tl-row${act ? ' tl-tap' : ''}"${act}><div class="tl-dot ${dot}"></div><div class="tl-t">${fmtMs(e.ts)}</div><div class="tl-chip">${esc(e.side === 'for' ? M.myTeam : e.side ? M.opp : 'Match')}</div><div class="tl-lbl">${esc(evLabel(e))}${pending}</div><div class="tl-score">${e.pts ? '+' + e.pts : '—'}</div></div>`;
  }).join('');
}
// ════════════════════════════════════════════════════════
// SCORING PANEL (1.0.2 build 7) — an inline panel that REPLACES the scoring buttons. The scoreboard (team names, score,
// clock, half, yellow cards) never leaves the screen. Every step is derived from the saved event (engine.stepOf), so a
// lock, a call, a force-quit or a Lock Screen tap can never lose progress.
// ════════════════════════════════════════════════════════
const PNL = { goal: null, id: null, kind: 'try', armedUntil: 0, touchedAt: 0, kickerSel: undefined, forced: null, sig: '' };
const _fired = {}, _lastTap = {};
let _undo = null, _undoT = null, _clockSig = '', _chipSig = '';
const UNDO_MS = 8000;
const armMs = () => (typeof window.__RC_GUARD_MS === 'number' ? window.__RC_GUARD_MS : 350);   // __RC_GUARD_MS: test hook shared with a11y.js (automation taps faster than a thumb)
/** Both teams follow the same workflow (1.0.2 build 9): scorers and kickers are asked for by shirt number; names are shown only when a team sheet has them. */
function askPlayers() { return true; }
function reminderPattern() { return (window.__RC_REMINDER === 'every10' || S.settings.reminderPattern === 'every10') ? 'every10' : 'escalating'; }
function findEv(id) { return M && id ? M.evs.find(e => e.id === id) || null : null; }
function squadFor(side) { return (side === 'for' ? M.mySquad : M.oppSquad) || []; }
function tapOk(key) { const now = Date.now(), ms = typeof window.__RC_GUARD_MS === 'number' ? Math.min(600, window.__RC_GUARD_MS * 1.5) : 600; if (ms && now - (_lastTap[key] || 0) < ms) return false; _lastTap[key] = now; return true; }
/** Taps on a panel that has just appeared are ignored for a moment, so the second half of a double tap on "+ Try" can never land on a scorer. */
function panelGuard() { const now = Date.now(); if (armMs() && now < PNL.armedUntil) return false; PNL.touchedAt = now; return true; }
function rearm() { PNL.armedUntil = Date.now() + armMs(); PNL.touchedAt = Date.now(); }
function needsReview(e) { return !!E.stepOf(e); }

function openPanel(id, kind, forced) {
  if (!M || !findEv(id)) return;
  PNL.goal = null; PNL.id = id; PNL.kind = kind || 'try'; PNL.kickerSel = undefined; PNL.forced = forced || null; PNL.sig = ''; rearm();
  const ev = findEv(id); if (ev.type === 'pengoal' || ev.type === 'dropgoal') PNL.kind = 'kick';
  if (ev.deferred) { E.deferStep(M, id, false); persistMatch(); }
  renderScoring();
  const pg = $('pg-match'); if (pg && pg.scrollTo) { try { pg.scrollTo(0, 0); } catch (e) { pg.scrollTop = 0; } }
}
function closePanel(resume) {
  const was = PNL.id; PNL.id = null; PNL.forced = null; PNL.kickerSel = undefined; PNL.sig = '';
  renderScoring();
  if (was) { const ev = findEv(was); const b = ev && $(ev.side === 'for' ? 'quickFor' : 'quickAg'); if (b && !b.disabled && b.focus) { try { b.focus({ preventScroll: true }); } catch (e) { /* ignore */ } } }
  if (resume !== false) resumeWorkflow();
}
function panelStage(ev) {
  if (!ev) return null;
  if (PNL.kind === 'kick') return 'kicker';
  return PNL.forced || E.stepOf(ev);
}
function stepLabel(step) { return step === 'scorer' ? 'Scorer' : step === 'kicker' ? 'Kicker' : 'Conversion'; }
function clockText(rem) { return rem > 0 ? fmtMs(Math.ceil(rem / 1000) * 1000) : 'Conversion time elapsed'; }

function renderScoring() {
  if (!M) return;
  const count = M.evs.filter(needsReview).length;
  const bd = $('tlEditBadge'), ed = $('tlEdit');
  if (bd) { bd.hidden = !count; bd.textContent = count ? '(' + count + ')' : ''; }
  if (ed) ed.setAttribute('aria-label', count ? 'Edit timeline, ' + count + ' outstanding' : 'Edit timeline');
  gset('tleReview', 'textContent', count ? 'Review scores (' + count + ')' : 'Review scores');
  ['For', 'Ag'].forEach((id, i) => { const name = i ? M.opp : M.myTeam; [['quick', '5 points, try'], ['goal', '3 points, penalty goal or drop goal']].forEach(([prefix, label]) => { const b = $(prefix + id); if (b) b.setAttribute('aria-label', name + ': add ' + label); }); });
  renderPanel(); renderGoalPanel(); renderOutstanding(); tickConversion(Date.now(), true);
}

function renderPanel() {
  const el = $('scorePanel'), page = $('pg-match'); if (!el || !page) return;
  const ev = M && findEv(PNL.id), stage = ev && panelStage(ev);
  if (!ev || !stage) { PNL.id = null; el.hidden = true; if (!PNL.goal) page.classList.remove('scoring'); return; }
  const side = ev.side, team = sideName(side), isTry = PNL.kind === 'try', ask = askPlayers(side);
  const designated = E.designatedKickers(M, side), auto = E.autoKicker(M, side);
  const sig = [ev.id, stage, ev.conv, ev.scorer, ev.kickerPending, PNL.kickerSel, ask, designated.length].join('|');
  el.hidden = false; el.dataset.stage = stage; page.classList.add('scoring');
  if (sig === PNL.sig) return; PNL.sig = sig;
  const conv = ev.conv === 'pending';
  const title = stage === 'scorer' ? team + ' try · Who scored?' : stage === 'pick-kicker' ? team + ' · Who kicks?'
    : stage === 'kicker' ? (isTry ? team + ' · Who kicked it?' : team + ' ' + (ev.type === 'dropgoal' ? 'drop goal' : 'penalty goal') + ' · Who kicked it?') : team + ' conversion';
  gset('spTitle', 'textContent', title);
  gset('spSub', 'textContent', stage === 'kicker' && isTry ? 'Result saved: ' + ({ made: 'successful', missed: 'missed' }[ev.conv] || '') : '');
  const scorer = $('spChangeScorer');
  scorer.hidden = !(stage === 'conversion' && ask && isTry && conv);
  scorer.textContent = 'Try · ' + (ev.scorer ? '#' + ev.scorer + (playerName(side, ev.scorer) ? ' ' + playerName(side, ev.scorer) : '') : 'Unknown scorer') + ' · Change';
  scorer.setAttribute('aria-label', 'Scorer: ' + (ev.scorer ? 'number ' + ev.scorer + ' ' + playerName(side, ev.scorer) : 'unknown') + '. Change scorer');
  const grids = { scorerGrid: stage === 'scorer', kickerGrid: stage === 'kicker' || stage === 'pick-kicker' };
  Object.keys(grids).forEach(id => { const g = $(id); g.style.display = grids[id] ? 'grid' : 'none'; if (!grids[id]) g.innerHTML = ''; });
  if (stage === 'scorer') buildNumberGrid('scorerGrid', side, n => { if (panelGuard()) panelPickScorer(n); }, { onUnknown: panelSkip });
  if (grids.kickerGrid) buildKickerGrid(side, ev);
  // conversion buttons + kicker line
  $('spConvBtns').hidden = stage !== 'conversion';
  const kRow = $('spKicker'), chips = $('spChips'); kRow.hidden = true; chips.hidden = true; chips.textContent = '';
  if (stage === 'conversion' && ask && designated.length === 1) {
    const k = PNL.kickerSel !== undefined ? designated.concat(squadFor(side)).find(p => p.num === PNL.kickerSel) || { num: PNL.kickerSel, name: '' } : designated[0];
    gset('spKickerT', 'textContent', 'Kicker: ' + (k.name ? k.name + ' (#' + k.num + ')' : '#' + k.num)); kRow.hidden = false;
  } else if (stage === 'conversion' && ask && designated.length > 1) {
    chips.hidden = false;
    designated.forEach(k => { const b = document.createElement('button'); b.type = 'button'; b.textContent = k.name ? k.name : '#' + k.num; b.setAttribute('aria-pressed', PNL.kickerSel === k.num ? 'true' : 'false'); if (PNL.kickerSel === k.num) b.className = 'sel'; b.onclick = () => { if (!panelGuard()) return; PNL.kickerSel = PNL.kickerSel === k.num ? undefined : k.num; PNL.sig = ''; renderPanel(); }; chips.appendChild(b); });
  }
  const showPen = (stage === 'scorer') || (stage === 'conversion' && conv && !ask);
  $('spPenTry').hidden = !showPen || !isTry;
  $('spClock').style.display = isTry && conv && (stage === 'scorer' || stage === 'conversion') ? '' : 'none'; $('spBarWrap').style.display = $('spClock').style.display;
  _clockSig = '';
  const h = $('spTitle'); h.tabIndex = -1; try { h.focus({ preventScroll: true }); } catch (e) { /* ignore */ }   // VoiceOver reads the new step; keyboard users land inside the panel
  announce(title);
}
function playerName(side, n) { const p = n && squadFor(side).find(x => x.num === n); return p && p.name ? p.name : ''; }
/** Number-only picker, identical for both teams: 1–15 starters, 16–23 replacements, Other (any shirt number) and Unknown. Names come from the team sheet, if there is one, for VoiceOver and the next step. */
function buildNumberGrid(gridId, side, onPick, o) {
  o = o || {}; const g = $(gridId); g.innerHTML = ''; g.style.display = 'grid';
  const kk = new Set((o.designated || []).map(k => k.num));
  const cell = (cls, text, label, fn) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'sc-btn ' + cls; b.textContent = text; b.setAttribute('aria-label', label); b.onclick = fn; g.appendChild(b); return b; };
  for (let n = 1; n <= 23; n++) {
    const nm = playerName(side, n), b = cell((n > 15 ? 'sub' : '') + (kk.has(n) ? ' kk' : ''), String(n), 'Number ' + n + (nm ? ' ' + nm : '') + (kk.has(n) ? ', designated kicker' : '') + (n > 15 ? ', replacement' : ''), () => { g.querySelectorAll('.sc-btn').forEach(x => x.classList.remove('sel')); b.classList.add('sel'); onPick(n); });
  }
  cell('sc-other', 'Other', 'Other shirt number', () => { if (!panelGuard()) return; showOtherEntry(g, onPick, () => buildNumberGrid(gridId, side, onPick, o)); });
  if (o.onUnknown) cell('sc-unk', 'Unknown', 'Unknown player', () => o.onUnknown());
}
function showOtherEntry(g, onPick, back) {
  g.innerHTML = '';
  const inp = document.createElement('input'); inp.type = 'number'; inp.inputMode = 'numeric'; inp.min = '1'; inp.max = '99'; inp.className = 'sp-oth'; inp.setAttribute('aria-label', 'Shirt number');
  const ok = document.createElement('button'); ok.type = 'button'; ok.className = 'sp-oth-ok'; ok.textContent = 'Use number';
  const bk = document.createElement('button'); bk.type = 'button'; bk.className = 'sp-oth-back'; bk.textContent = 'Back to numbers';
  const go = () => { const n = parseInt(inp.value, 10); if (!Number.isInteger(n) || n < 1 || n > 99) { inp.setAttribute('aria-invalid', 'true'); inp.focus(); return; } if (panelGuard()) onPick(n); };
  ok.onclick = go; bk.onclick = back; inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); go(); } };
  g.append(inp, ok, bk); try { inp.focus(); } catch (e) { /* ignore */ }
}
function buildKickerGrid(side, ev) {
  const designated = ev && ev.type === 'dropgoal' ? [] : E.designatedKickers(M, side);   // a drop goal may come from anyone: no designated-kicker emphasis
  const onPick = n => { if (panelGuard()) panelPickKicker(n); };
  buildNumberGrid('kickerGrid', side, onPick, { designated, onUnknown: panelStage(ev) === 'kicker' ? panelSkip : null });
}
function panelChangeScorer() {
  const ev = findEv(PNL.id);
  if (!ev || ev.type !== 'try' || ev.conv !== 'pending' || !panelGuard()) return;
  PNL.forced = 'scorer'; PNL.sig = ''; rearm(); renderPanel();
}
function panelPickScorer(n) {
  const ev = findEv(PNL.id); if (!ev) return;
  PNL.forced = null; E.setScorer(M, ev.id, n, Date.now()); rearm(); afterChange(); persistFinishedEdit(); NATIVE.haptic.light(); advancePanel(ev);
}
function panelSkip() {
  const ev = findEv(PNL.id); if (!ev || !panelGuard()) return;
  const stage = panelStage(ev);
  if (stage === 'scorer') { PNL.forced = null; E.setScorer(M, ev.id, null, Date.now()); } else if (stage === 'kicker') { if (PNL.kind === 'kick') { delete ev.kickerPending; delete ev.deferred; ev.kickerUnknown = true; ev.kicker = null; ev.kickerName = ''; afterChange(); persistFinishedEdit(); closePanel(); return; } E.setKicker(M, ev.id, null, Date.now()); }
  rearm(); afterChange(); persistFinishedEdit(); advancePanel(ev);
}
function panelPickKicker(n) {
  const ev = findEv(PNL.id); if (!ev) return; const now = Date.now();
  if (PNL.forced === 'pick-kicker') { PNL.kickerSel = n; PNL.forced = null; PNL.sig = ''; rearm(); renderPanel(); return; }
  if (PNL.kind === 'kick') E.editEvent(M, ev.id, { player: n }, now); else E.setKicker(M, ev.id, n, now);
  afterChange(); persistFinishedEdit(); NATIVE.haptic.success(); closePanel();
}
function advancePanel(ev) { if (!E.stepOf(ev) && PNL.kind === 'try' && !PNL.forced) closePanel(); else { PNL.forced = PNL.forced === 'conversion' ? null : PNL.forced; PNL.sig = ''; renderScoring(); } }
function panelChangeKicker() { if (!panelGuard()) return; PNL.forced = 'pick-kicker'; PNL.sig = ''; renderPanel(); }
function panelResolve(outcome) {
  const ev = findEv(PNL.id); if (!ev || !panelGuard()) return; const now = Date.now(), side = ev.side, ask = askPlayers(side);
  let kicker = null;
  if (outcome !== 'none' && ask) kicker = PNL.kickerSel !== undefined ? PNL.kickerSel : E.autoKicker(M, side);
  if (outcome !== 'none' && !kicker) { const old = M.evs.find(e => e.forTry === ev.id); if (old && old.kicker) kicker = old.kicker; }   // correcting made ↔ missed keeps the kicker
  const r = E.resolveStep(M, ev.id, outcome, kicker, now, { askKicker: ask }); if (!r.ok) return;
  delete _fired[ev.id]; PNL.kickerSel = undefined; PNL.forced = null; PNL.sig = ''; rearm();
  afterChange(); persistFinishedEdit(); NATIVE.haptic.success();
  const seq = E.sequenceOf(M, ev.id);
  showUndoBar(sideName(side) + ' +' + (seq ? seq.pts : 0) + ' · try' + (outcome === 'made' ? ' + conversion' : outcome === 'missed' ? ', conversion missed' : ', no conversion'), ev.id, 'seq');
  if (E.stepOf(ev)) renderScoring(); else closePanel();
}
function panelPenaltyTry() {
  const ev = findEv(PNL.id); if (!ev || PNL.kind !== 'try' || !panelGuard()) return;
  if (!E.makePenaltyTry(M, ev.id, Date.now()).ok) return;
  delete _fired[ev.id]; afterChange(); persistFinishedEdit(); NATIVE.haptic.success();
  showUndoBar('Penalty try · ' + sideName(ev.side) + ' +7', ev.id, 'seq'); closePanel();
}
/** "Return to match": the coach set this aside on purpose. It stays in the outstanding list and is never reopened by itself. */
function panelReturn() {
  const ev = findEv(PNL.id); if (!ev) { closePanel(false); return; }
  if (!panelGuard()) return;
  if (E.deferStep(M, ev.id).ok) persistMatch();
  closePanel(false); syncTouchline();
}
/** After a lock / call / relaunch / Lock Screen tap: reopen the newest unfinished try that was NOT deliberately set aside. */
function resumeWorkflow() {
  if (!M || M.viewOnly || S._recovering || PNL.id || PNL.goal || M.phase === 'fulltime' || M.phase === 'ready') return;
  if (document.querySelector('.ovl.show, .dlg.show')) return;
  const o = E.nextInterrupted(M, Date.now()); if (o) openPanel(o.id, 'try');
}
function openOutstanding(id) { if (!M || PNL.id) return; openPanel(id, 'try'); }

function renderOutstanding() {
  const box = $('outList'); if (!box || !M) return;
  const list = E.outstanding(M, Date.now()).filter(o => o.id !== PNL.id);
  const sig = list.map(o => o.id + o.step + (o.deferred ? 'd' : '')).join(',');
  if (sig === _chipSig) return; _chipSig = sig; box.textContent = '';
  list.slice(0, 3).forEach(o => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'out-chip'; b.dataset.click = 'openOutstanding'; b.dataset.args = JSON.stringify([U.safeId(o.id)]); b.dataset.oid = o.id;
    const t = document.createElement('span'); t.className = 'oc-t'; t.textContent = sideName(o.side) + ' · ' + stepLabel(o.step);
    const r = document.createElement('span'); r.className = 'oc-r'; b.append(t, r); box.appendChild(b);
  });
  if (list.length > 3) { const b = document.createElement('button'); b.type = 'button'; b.className = 'out-chip'; b.dataset.click = 'reviewScores'; b.textContent = '+' + (list.length - 3) + ' more · Review scores'; box.appendChild(b); }
  _chipSig = sig; tickConversion(Date.now(), true);
}
/** Countdown text, outstanding chips and the (foreground) reminder pulses. Cheap: touches the DOM only when a visible value changes. */
function tickConversion(now, force) {
  if (!M) return;
  const ev = PNL.id && PNL.kind === 'try' ? findEv(PNL.id) : null;
  if (ev && ev.conv === 'pending') {
    const rem = E.convRemainingMs(M, ev, now), paused = M.phase !== 'running', sec = Math.ceil(rem / 1000);
    const sig = sec + '|' + paused + '|' + ev.id;
    if (force || sig !== _clockSig) {
      _clockSig = sig; const c = $('spClock'), bar = $('spBar'), wrap = $('spBarWrap');
      c.textContent = clockText(rem); c.className = 'sp-clock' + (rem <= 0 ? ' elapsed' : sec <= 10 ? ' urgent' : sec <= 20 ? ' warn' : '') + (paused && rem > 0 ? ' paused' : '');
      c.setAttribute('aria-label', rem > 0 ? 'Conversion time remaining ' + clockText(rem) + (paused ? ', clock paused' : '') : 'Conversion time elapsed');
      wrap.className = 'sp-bar' + (rem <= 0 ? ' elapsed' : sec <= 10 ? ' urgent' : sec <= 20 ? ' warn' : ''); bar.style.transform = 'scaleX(' + (rem / E.CONV_WINDOW_MS).toFixed(3) + ')';
    }
  }
  document.querySelectorAll('#outList .out-chip[data-oid]').forEach(b => {
    const t = findEv(b.dataset.oid); if (!t) return; const r = b.querySelector('.oc-r');
    const txt = t.conv === 'pending' ? (E.convRemainingMs(M, t, now) > 0 ? Math.ceil(E.convRemainingMs(M, t, now) / 1000) + 's' : 'Time elapsed') : fmtMs(t.ts);
    if (r.textContent !== txt) { r.textContent = txt; b.classList.toggle('elapsed', t.conv === 'pending' && E.convRemainingMs(M, t, now) <= 0); b.setAttribute('aria-label', sideName(t.side) + ' ' + stepLabel(E.stepOf(t)).toLowerCase() + ' outstanding, ' + txt + '. Tap to finish.'); }
  });
  conversionReminders(now);
  if (_undo && now > _undo.until) hideUndoBar();
}
/** Foreground reminders. Playing time only (nothing while paused), never for a missing scorer alone, quiet while the coach is mid-selection. */
function conversionReminders(now) {
  if (!M || M.phase !== 'running' || document.hidden || S._recovering) return;
  const open = PNL.id && PNL.kind === 'try' ? findEv(PNL.id) : null;
  const engaged = !!open && panelStage(open) === 'scorer' && now - PNL.touchedAt < 6000;
  M.evs.forEach(t => {
    if (t.type !== 'try' || t.conv !== 'pending') return;
    const elapsed = E.convElapsedMs(M, t, now); if (elapsed > E.CONV_WINDOW_MS + 2000 || engaged) return;
    const hit = E.dueReminder(reminderPattern(), elapsed, _fired[t.id] || (_fired[t.id] = {}));
    if (hit) NATIVE.haptic.pattern(hit.kind);
  });
}

// ── temporary undo ──
function showUndoBar(label, id, kind) {
  _undo = { id, kind, until: Date.now() + UNDO_MS };
  const ke = kind === 'event' && findEv(id), kb = $('undoBarK'); if (kb) { kb.hidden = !(ke && (ke.type === 'pengoal' || ke.type === 'dropgoal') && ke.kicker); kb.setAttribute('aria-label', 'Change kicker'); }
  gset('undoBarT', 'textContent', label); const b = $('undoBarB'); if (b) b.setAttribute('aria-label', 'Undo score · ' + label); $('undoBar').hidden = false;
  clearTimeout(_undoT); _undoT = setTimeout(hideUndoBar, UNDO_MS); const pg = $('pg-match'); if (pg) pg.classList.add('has-undo');
}
function hideUndoBar() { _undo = null; const kb = $('undoBarK'); if (kb) kb.hidden = true; clearTimeout(_undoT); const b = $('undoBar'); if (b) b.hidden = true; const pg = $('pg-match'); if (pg) pg.classList.remove('has-undo'); }
function undoBarKicker() { const u = _undo, ev = u && findEv(u.id); if (!ev || PNL.id || PNL.goal) return; hideUndoBar(); openPanel(ev.id, 'kick'); }
function undoFromBar() {
  const u = _undo; if (!u || !M) return; hideUndoBar();
  const r = u.kind === 'seq' ? E.undoSequence(M, u.id) : E.removeEvent(M, u.id); if (!r.ok) return;
  if (PNL.id === u.id) PNL.id = null;
  delete _fired[u.id]; afterChange(); persistFinishedEdit(); NATIVE.haptic.light(); announce('Undone'); toast('Undone', 1800);
}

// ── one-tap scoring ──
function quickTry(side) {
  if (!canScore() || S._recovering || PNL.id || PNL.goal || !tapOk('try' + side)) return;
  const r = E.startTry(M, { side, askScorer: askPlayers(side) }, Date.now(), U.newId('op'));
  if (!r.ok || r.duplicate) return;
  afterChange(); NATIVE.haptic.success();                       // confirmation: the five points are already saved
  openPanel(r.event.id, 'try'); showUndoBar('Try recorded · ' + sideName(side) + ' +5', r.event.id, 'seq');
}
/** "+ Goal": nothing is scored yet. The coach picks penalty or drop goal; the minute of THIS tap becomes the event time. */
function openGoal(side) {
  if (!canScore() || S._recovering || PNL.id || PNL.goal || !tapOk('goal' + side)) return;
  PNL.goal = { side, at: Date.now(), armedUntil: Date.now() + armMs() };
  renderGoalPanel();
}
function renderGoalPanel() {
  const el = $('goalPanel'), page = $('pg-match'); if (!el || !page) return;
  if (PNL.goal && (!M || !canScore())) PNL.goal = null;
  if (!PNL.goal) { if (!el.hidden) { el.hidden = true; if (!PNL.id) page.classList.remove('scoring'); } return; }
  const wasHidden = el.hidden; el.hidden = false; page.classList.add('scoring');
  if (wasHidden) {
    gset('gpTitle', 'textContent', sideName(PNL.goal.side) + ' · Goal');
    const h = $('gpTitle'); try { h.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    announce(sideName(PNL.goal.side) + ' goal. Choose penalty goal or drop goal.');
    if (page.scrollTo) { try { page.scrollTo(0, 0); } catch (e) { page.scrollTop = 0; } }
  }
}
function goalCancel() {
  if (!PNL.goal) return; const side = PNL.goal.side; PNL.goal = null; renderGoalPanel();
  const b = $(side === 'for' ? 'goalFor' : 'goalAg'); if (b && !b.disabled && b.focus) { try { b.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
}
function goalPick(type) {
  const g = PNL.goal; if (!g || (type !== 'pengoal' && type !== 'dropgoal')) return;
  if (armMs() && Date.now() < g.armedUntil) return;      // the second half of a double tap on "+ Goal" can never choose a type
  PNL.goal = null; renderGoalPanel();                    // cleared first: a second tap on the same option cannot score again
  recordGoal(g.side, type, g.at);
}
function recordGoal(side, type, at) {
  if (!canScore() || S._recovering || PNL.id) return;
  const kicker = askPlayers(side) && type === 'pengoal' ? E.autoKicker(M, side) : null;   // drop goals: any player may have kicked it, so no designated-kicker default
  const r = E.recordKick(M, { side, type, kicker }, at, U.newId('op')); if (!r.ok || r.duplicate) return;
  if (askPlayers(side) && !kicker) r.event.kickerPending = true;
  afterChange(); NATIVE.haptic.success();
  const label = (type === 'pengoal' ? 'Penalty goal' : 'Drop goal') + ' · ' + sideName(side) + ' +3';
  showUndoBar(label, r.event.id, 'event');
  if (askPlayers(side) && !kicker) openPanel(r.event.id, 'kick');   // points are already saved; the kicker is optional (Skip / Return)
}
// Timeline "Edit": the two administrative actions live here instead of permanent buttons under the scoreboard.
function openTimelineEdit() { if (!M || M.phase === 'ready' || M.viewOnly) return; renderScoring(); updUndo(); openOvl('ovl-tl-edit'); }
function timelineEditPick(which) { closeOvl('ovl-tl-edit'); if (which === 'add') addMissedScore(); else if (which === 'undo') undoLast(); else reviewScores(); }

function reviewScores() {
  if (!M) return;
  const list = $('scoreChecks'); list.textContent = '';
  const tries = M.evs.filter(e => e.type === 'try' || needsReview(e)).sort((a,b) => Number(needsReview(b)) - Number(needsReview(a)));
  if (!tries.length) list.textContent = 'No tries recorded yet.';
  for (const t of tries) {
    const b = document.createElement('button'); b.className = 'score-action';
    const who = t.scorer ? '#' + t.scorer : t.side === 'for' && !t.scorerUnknown ? 'Add scorer' : 'Unknown';
    const result = t.kickerPending ? 'Add kicker' : { made:'Converted', missed:'Missed', none:'No attempt', pending:'Add conversion' }[t.conv];
    b.textContent = [fmtMs(t.ts), sideName(t.side), t.type === 'try' ? who : t.type === 'dropgoal' ? 'Drop goal' : 'Penalty goal', result].join(' · ');
    b.onclick = () => { closeOvl('ovl-checks'); evEditOpen(t.id); };
    list.appendChild(b);
  }
  openOvl('ovl-checks');
}
function addMissedScore() {
  if (!M || M.viewOnly || S._recovering || M.phase === 'ready') return;
  const ts = E.matchMs(M, Date.now());
  evEditOpen(null, { type:'try', side:'for', ts, conv:'pending' });
}
function unknownScorer() { saveLateScorer(S.lateTry, null); }
function saveLateScorer(id, player) {
  const t = M && M.evs.find(e => e.id === id && e.type === 'try');
  closeOvl('ovl-scorer');
  if (!t || t.scorer || !E.editEvent(M, id, { player }, Date.now()).ok) return;
  t.scorerUnknown = !player;
  afterChange(); persistFinishedEdit(); NATIVE.haptic.light();
}
function renderTl() {
  renderScoring();
  const b = $('tlBody'); if (!b || !M) return; b.innerHTML = M.evs.length ? tlRows(M.evs, true) : '<div class="tl-empty">No events yet</div>'; }
function updUndo() {
  const b = $('tleUndo'); if (!b || !M) return; const e = E.lastUndoable(M);
  b.disabled = !e || M.phase === 'fulltime'; const tx = b.querySelector('.tle-undo-t'); if (tx) tx.textContent = e ? 'Undo last event · ' + evLabel(e) : 'Undo last event';
  b.setAttribute('aria-label', e ? 'Undo last event: ' + evLabel(e) : 'Undo last event, nothing to undo');
}
function afterChange() { if (_undo && !findEv(_undo.id)) hideUndoBar(); persistMatch(); updScore(); renderTl(); updUndo(); renderCards(true); scheduleCardAlerts(); if (M && M.phase === 'fulltime') gset('ftScore', 'textContent', scoreLine()); announce(scoreLine()); }

function startMatch() {
  const forSel = $('setupForSel').value;
  let myTeam = forSel === '_other' ? ($('setupForName').value.trim() || 'Home') : (S._setupForTeamName || 'Home');
  if (forSel && forSel !== '_other' && !S._setupForTeamName) { const t = S.teams.find(x => x.id === forSel); if (t) { myTeam = t.name; S.mySquad = JSON.parse(JSON.stringify(t.squad || [])); S._setupForTeamKickers = JSON.parse(JSON.stringify(t.kickers || [])); } }
  const agSel = $('setupAgSel').value;
  const opp = agSel && agSel !== '_other' ? (S._setupAgTeamName || 'Away Team') : ($('setupAgName').value.trim() || 'Away Team');
  const hv = $('setupHalf').value, yv = $('setupYC').value;
  const halfMins = hv === 'custom' ? parseInt($('customHalfVal').value || '40', 10) : parseInt(hv, 10);
  const ycMins = yv === 'custom' ? parseInt($('customYCVal').value || '10', 10) : parseInt(yv, 10);
  if (M && M.phase !== 'fulltime') { toast('A match is already open.'); return; }
  M = E.create({ myTeam, opp, halfMins, ycMins, dir: $('setupDir').value, kickoffTeam: $('toggleAg').checked && !$('toggleFor').checked ? 'against' : 'for',
    recordOpp: true, mySquad: S.mySquad || [], oppSquad: S.oppSquad || [], myKickers: S._setupForTeamKickers || [], oppKickers: S._setupOppTeamKickers || [] }, Date.now());
  M.owner = S.scope || null; _clockTxt = null; _cardSig = ''; S._warnedQuota = false;
  { // remember which saved sheets were used: they are offered first next time. The match keeps its OWN copy of the players (engine.create).
    let touched = false; const now = Date.now();
    [['for', S._setupForTeamId, S._setupForSheetId], ['against', S._setupAgTeamId, S._setupAgSheetId]].forEach(([side, tid, sid]) => {
      const t = tid && S.teams.find(x => x.id === tid); if (!t || !sid) return; const sh = T.touchSheet(t, sid, now);
      if (sh) { touched = true; if (side === 'for') M.mySheet = { id: sh.id, name: sh.name }; else M.oppSheet = { id: sh.id, name: sh.name }; }
    });
    if (touched) saveTeams();
  }
  gset('matchTitle', 'textContent', `${M.myTeam} vs ${M.opp}`); gset('scoreMyName', 'textContent', M.myTeam); gset('scoreOppName', 'textContent', M.opp);
  closePage('pg-setup'); openPage('pg-match'); renderTl(); syncMatchUI(); persistMatch();
}
function handleMain() {
  if (!M) return; const now = Date.now();
  if (M.phase === 'running') E.pause(M, now); else E.start(M, now);
  persistMatch(); renderTl(); syncMatchUI(); NATIVE.haptic.light();
}
function handleHalf() {
  if (!M) return;
  const count = M.evs.filter(needsReview).length;
  const reminder = count ? ' Tap Review scores to finish ' + count + (count === 1 ? ' try.' : ' tries.') : '';
  if (M.half === 1) askConfirm('End first half?', 'The clock stops and half time begins.' + reminder, 'Half time', () => { E.endFirstHalf(M, Date.now()); persistMatch(); renderTl(); syncMatchUI(); NATIVE.haptic.medium(); });
  else askConfirm('End the match?', 'This records full time and saves the match to your history.' + reminder, 'Full time', finishMatch);
}
function resumeFromHT() { if (!M) return; E.startSecondHalf(M, Date.now()); persistMatch(); renderTl(); syncMatchUI(); NATIVE.haptic.light(); }
function saveMatchOnce() {
  if (!M || M.savedToHistory || M.pendingSaved) return true;
  if (!S.scope) {   // No account (session lost mid-match, or a pre-release build): never permanent history. Hold ONE finished match until it is saved to an account or discarded.
    const pr = store.setPending(E.toHistoryRecord(M, Date.now()));
    if (pr.ok) { M.pendingSaved = true; store.clearActiveMatch(); return true; }
    storageProblem(pr); return false;
  }
  const r = store.addMatch(E.toHistoryRecord(M, Date.now()));
  if (r.ok) { M.savedToHistory = true; store.clearActiveMatch(); requestSync('match'); return true; }
  storageProblem(r); return false;
}
function finishMatch() {
  if (!M) return; E.endMatch(M, Date.now());
  const saved = saveMatchOnce(); if (!saved) persistMatch();  // keep the finished match recoverable if saving failed
  renderTl(); syncMatchUI(); renderHome();
  if (saved) toast(S.scope ? 'Match saved to history' : 'Full time — sign in to save this match', S.scope ? 2600 : 5000);
  NATIVE.haptic.medium();
}
function scrollToTimeline() { const tl = document.querySelector('.tl-card'); if (tl) tl.scrollIntoView({ behavior: 'smooth' }); }

// ── leaving ──
function confirmLeave() {
  if (!M || M.phase === 'fulltime' || (M.phase === 'ready' && !M.evs.some(e => e.type !== 'sys'))) { leaveToSetupOrHome(); return; }
  $('dlg-leave').classList.add('show');   // NOTE: deliberately does not touch the match clock
}
function closeLeaveDlg() { $('dlg-leave').classList.remove('show'); }
function leaveSaveAndExit() { closeLeaveDlg(); if (!M) return; E.endMatch(M, Date.now()); saveMatchOnce(); leaveToSetupOrHome(); }
function leaveDiscard() {
  closeLeaveDlg();
  askConfirm('Discard this match?', 'The score and timeline will be deleted and cannot be recovered.', 'Discard', () => leaveToSetupOrHome(), true);
}
function leaveToSetupOrHome() {
  const prev = M;
  if (prev && !prev.viewOnly && prev.phase === 'fulltime' && !prev.savedToHistory && !saveMatchOnce()) return; // never drop an unsaved finished match
  stopUiTimer(); releaseWakeLock(); store.clearActiveMatch(); M = null; _cardSig = ''; _clockTxt = null; scheduleCardAlertsCancel();
  renderHome(); closePage('pg-match');
  if (prev && !prev.viewOnly && prev.phase !== 'fulltime') restoreSetupFromMatch(prev);
}
function restoreSetupFromMatch(m) {
  openSetup();
  const std = ['40', '35', '30', '25', '20', '7', '10'], hv = String(m.halfMins);
  if (std.includes(hv)) { $('setupHalf').value = hv; show('customHalfRow', false); } else { $('setupHalf').value = 'custom'; $('customHalfVal').value = hv; show('customHalfRow', true); }
  $('setupDir').value = m.dir || 'up';
  const yv = String(m.ycMins || 10); if (['10', '5', '2'].includes(yv)) { $('setupYC').value = yv; show('customYCRow', false); } else { $('setupYC').value = 'custom'; $('customYCVal').value = yv; show('customYCRow', true); }
  const pick = (selId, rowId, nameId, side, nm) => { const sel = $(selId), mt = Array.from(sel.options).find(o => o.text === nm && o.value && o.value !== '_other'); if (mt) { sel.value = mt.value; show(rowId, false); onSetupTeamSelect(side, mt.value); } else if (nm) { sel.value = '_other'; show(rowId, true); $(nameId).value = nm; } };
  pick('setupForSel', 'setupForNameRow', 'setupForName', 'for', m.myTeam); pick('setupAgSel', 'setupAgNameRow', 'setupAgName', 'against', m.opp);
  $('toggleFor').checked = m.kickoffTeam === 'for'; $('toggleAg').checked = m.kickoffTeam === 'against';
}
/** Home from the full-time screen: the finished match is confirmed saved FIRST (to history, or held if no account); if saving fails we stay put and nothing is cleared. */
function returnHome() {
  if (M && M.phase === 'fulltime' && !M.viewOnly && !M.savedToHistory && !M.pendingSaved && !saveMatchOnce()) { toast('Could not save the match yet. It is still kept safely: free some space or try again.', 6000); return; }
  stopUiTimer(); releaseWakeLock(); scheduleCardAlertsCancel(); store.clearActiveMatch(); M = null; renderHome(); closePage('pg-match'); }

// ── manual clock correction / crash recovery ──
function openClockDialog(prefillMs) {
  const t = prefillMs != null ? prefillMs : E.displayMs(M, Date.now()), abs = Math.max(0, Math.abs(t));
  $('clkMin').value = Math.floor(abs / 60000); $('clkSec').value = Math.floor((abs % 60000) / 1000); $('dlg-clock').classList.add('show');
}
function applyClockDialog() {
  const m = Math.max(0, parseInt($('clkMin').value || '0', 10)), s = Math.min(59, Math.max(0, parseInt($('clkSec').value || '0', 10)));
  E.setDisplayClock(M, (m * 60 + s) * 1000, Date.now()); $('dlg-clock').classList.remove('show'); persistMatch(); syncMatchUI(); NATIVE.haptic.light(); toast('Clock set to ' + U.fmtMs((m * 60 + s) * 1000));
}
function cancelClockDialog() { $('dlg-clock').classList.remove('show'); }
function showRecoveryDialog(info) {
  const away = Math.max(0, info.gapMs), mins = Math.round(away / 60000);
  gset('recSub', 'textContent', `${scoreLine()}. The app was closed or suspended for about ${mins < 1 ? 'a minute' : mins + ' min'} while the clock was running. Was play continuing?`);
  gset('recContinue', 'textContent', 'Yes — clock kept running');
  gset('recLast', 'textContent', 'No — resume paused at ' + U.fmtMs(Math.abs(E.displayMs(M, M.lastSeenAt))));
  $('dlg-recover').classList.add('show');
}
function recoverChoice(choice) {
  $('dlg-recover').classList.remove('show');
  if (choice === 'discard') {
    askConfirm('Discard this match?', 'The score and timeline will be deleted and cannot be recovered.', 'Discard',
      () => { S._recovering = false; store.clearActiveMatch(); M = null; scheduleCardAlertsCancel(); releaseWakeLock(); closePage('pg-match'); renderHome(); }, true, () => $('dlg-recover').classList.add('show'));
    return;
  }
  S._recovering = false; E.applyRecovery(M, choice, Date.now());
  persistMatch(); renderTl(); syncMatchUI();
  if (choice === 'manual') openClockDialog(E.displayMs(M, Date.now())); else resumeWorkflow();
}

function restoreActiveMatch() {
  const saved = store.getActiveMatch(); if (!saved) return;
  if (!S.scope) return;                                  // signed out: the gate is showing; the live match waits on the device, untouched
  if (saved.owner && saved.owner !== S.scope) return;   // another account's live match: leave it untouched on the device
  if (!saved.owner) saved.owner = S.scope;               // a live match from a pre-release build with no owner is adopted by the account that signs in
  M = saved; _clockTxt = null; _cardSig = '';
  if (M.phase === 'fulltime') { if (!M.savedToHistory) { saveMatchOnce(); renderHome(); } M = null; return; }
  const info = E.recover(M, Date.now());
  gset('matchTitle', 'textContent', `${M.myTeam} vs ${M.opp}`); gset('scoreMyName', 'textContent', M.myTeam); gset('scoreOppName', 'textContent', M.opp);
  openPage('pg-match'); renderTl();
  if (info.needsChoice) {
    // freeze everything until the coach decides: no ticks, no saves, so the "last seen" time is preserved
    S._recovering = true; syncMatchUI(); showRecoveryDialog(info);
  } else { syncMatchUI(); resumeWorkflow(); }   // an interrupted scorer / conversion / kicker step reopens where it stopped
  setTimeout(() => toast('Match restored', 2500), 300);
}

// ════════════════════════════════════════════════════════
// SCORING FLOW
// ════════════════════════════════════════════════════════
function canScore() { return M && (M.phase === 'running' || M.phase === 'paused'); }
/** Build a tappable player grid with textContent only. A tap selects AND proceeds (undo makes this safe, and it is much faster). */
function buildPlayerGrid(gridId, squad, onPick, withSelection) {
  const g = $(gridId); g.innerHTML = ''; g.style.display = 'grid';
  const list = squad && squad.length ? squad : Array.from({ length: 23 }, (_, i) => ({ num: i + 1, name: '' }));
  list.forEach(p => {
    const b = document.createElement('button'); b.className = 'sc-btn'; b.type = 'button';
    const n = document.createElement('div'); n.className = 'sc-n'; n.textContent = p.num || '—'; b.appendChild(n);
    if (p.name) { const nm = document.createElement('div'); nm.className = 'sc-nm'; nm.textContent = p.name; b.appendChild(nm); }
    b.setAttribute('aria-label', 'Number ' + p.num + (p.name ? ' ' + p.name : ''));
    b.onclick = () => { g.querySelectorAll('.sc-btn').forEach(x => x.classList.remove('sel')); b.classList.add('sel'); onPick(p.num); };
    g.appendChild(b);
  });
}

// ── undo / correction ──
function undoLast() {
  if (!canScore()) return; const e = E.lastUndoable(M); if (!e) return;
  const label = evLabel(e), r = E.undoLast(M); if (r.ok) { afterChange(); NATIVE.haptic.light(); toast('Undone: ' + label, 3000); }
}
function openEvOpts(id) {
  let e = M && M.evs.find(x => x.id === id); if (!e) return;
  if (e.forTry) e = M.evs.find(x => x.id === e.forTry) || e;      // a conversion row opens its try
  S._evId = e.id; gset('evOptTitle', 'textContent', evLabel(e)); gset('evOptSub', 'textContent', fmtMs(e.ts) + ' · ' + sideName(e.side));
  show('evOptConv', e.type === 'try', 'block'); gset('evOptConv', 'textContent', e.conv === 'pending' ? 'Add conversion result' : 'Change conversion result');
  show('evOptEdit', true, 'block'); openOvl('ovl-ev-opts');
}
function evOptConv() { const e = M.evs.find(x => x.id === S._evId); closeOvl('ovl-ev-opts'); if (!e || PNL.id) return; openPanel(e.id, 'try', 'conversion'); }
// ── edit a recorded event (live, just finished, or from history) ──
function edSquad(side) {
  const sq = (side === 'for' ? M.mySquad : M.oppSquad) || [];
  return sq.length ? sq : Array.from({ length: 23 }, (_, i) => ({ num: i + 1, name: '' }));
}
function fillPlayerSelect(sel, side, current, noneLabel) {
  sel.textContent = ''; const add = (v, t) => { const o = document.createElement('option'); o.value = v; o.textContent = t; sel.appendChild(o); };
  add('', noneLabel);
  const list = edSquad(side).slice(); if (current && !list.some(p => p.num === current)) list.push({ num: current, name: '' });
  list.forEach(p => add(String(p.num), '#' + p.num + (p.name ? ' ' + p.name : '')));
  sel.value = current ? String(current) : '';
}
function evEditOpen(id, draft) {
  const e = draft || M && M.evs.find(x => x.id === id); if (!e || e.forTry || e.type === 'sys') return;
  const conv = !draft && e.type === 'try' ? M.evs.find(x => x.forTry === e.id) : null;
  S._ed = { id: e.id, side: e.side, isYc: e.type === 'yc', origMin: Math.floor(e.ts / 60000), player: e.type === 'try' ? e.scorer : e.type === 'yc' ? ((M.cards.find(c => c.evId === e.id) || {}).playerNum || null) : e.kicker, kicker: conv ? conv.kicker : null, _playerSide: undefined };
  const d = S._ed;
  d.draft = !!draft;
  gset('edTitle', 'textContent', draft ? 'Log missed score' : 'Edit event');
  gset('edSave', 'textContent', draft ? 'Add score' : 'Save changes');
  gset('edSub', 'textContent', draft ? 'Match time · ' + fmtMs(e.ts) : evLabel(e) + ' · ' + fmtMs(e.ts));
  const offsets = $('edOffsets'); offsets.textContent = '';
  $('edMin').oninput = () => { delete d.exact; };
  if (draft) {
    d.exact = e.ts;
    [0,1,2,5].forEach(n => {
      const b = document.createElement('button'); b.className = 'score-action';
      b.textContent = n ? n + 'm ago' : 'Now';
      b.onclick = () => {
        d.exact = Math.max(0, E.matchMs(M, Date.now()) - n * 60000);
        $('edMin').value = Math.floor(d.exact / 60000);
        gset('edSub','textContent','Match time · ' + fmtMs(d.exact));
      };
      offsets.appendChild(b);
    });
  }
  gset('edTeamFor', 'textContent', M.myTeam); gset('edTeamAg', 'textContent', M.opp);
  $('edType').value = e.type === 'yc' ? 'try' : e.type; $('edMin').value = S._ed.origMin;
  $('edConv').value = e.type !== 'try' ? 'pending' : conv ? (conv.type === 'conversion' ? 'made' : 'missed') : (e.conv || 'pending');
  gset('edErr', 'textContent', ''); evEditRefresh();
  if (e.scorerUnknown && e.type === 'try') $('edPlayer').value = 'unknown';
  openOvl('ovl-ev-edit');
}
/** Re-derive which fields apply (team / event type / conversion choice change what is shown). */
function evEditRefresh() {
  const d = S._ed; if (!d) return;
  const side = d.side, type = d.isYc ? 'yc' : $('edType').value, conv = $('edConv').value;
  $('edTeamFor').setAttribute('aria-pressed', String(side === 'for')); $('edTeamAg').setAttribute('aria-pressed', String(side === 'against'));
  show('edTypeRow', !d.isYc); show('edMinRow', !d.isYc); show('edConvRow', type === 'try'); show('edKickerRow', type === 'try' && (conv === 'made' || conv === 'missed'));
  show('edPlayerRow', type !== 'penaltytry');
  gset('edPlayerLbl', 'textContent', type === 'try' ? 'Scorer' : type === 'yc' ? 'Player carded' : 'Kicker');
  if (d._playerSide !== side || d._playerType !== type) {
    const orig = d._playerSide === undefined, keep = d._playerSide === side; fillPlayerSelect($('edPlayer'), side, orig ? d.player : keep ? Number($('edPlayer').value) || null : null, 'Unknown / not recorded'); fillPlayerSelect($('edKicker'), side, orig ? d.kicker : null, 'Unknown / not recorded'); d._playerSide = side; d._playerType = type;
    if (type === 'try') {
      $('edPlayer').options[0].textContent = 'Not recorded';
      $('edPlayer').appendChild(new Option('Unknown scorer', 'unknown'));
    }
  }
}
function evEditSetTeam(side) { if (!S._ed) return; S._ed.side = side; evEditRefresh(); }
function evEditSave() {
  const d = S._ed; if (!d || !M) return; const e = d.draft || M.evs.find(x => x.id === d.id); if (!e) { closeOvl('ovl-ev-edit'); return; }
  const num = v => v && v !== 'unknown' ? parseInt(v, 10) : null, patch = { side: d.side, player: num($('edPlayer').value) };
  if (!d.isYc) {
    const type = $('edType').value; patch.type = type;
    const mins = $('edMin').valueAsNumber;
    if (!Number.isInteger(mins) || mins < 0) { gset('edErr', 'textContent', 'Enter the match minute as a whole number.'); return; }
    if (d.draft) patch.ts = d.exact != null && Math.floor(d.exact / 60000) === mins ? d.exact : mins * 60000;
    else if (mins !== d.origMin) patch.ts = mins * 60000;
    if (type === 'try') { patch.conv = $('edConv').value; if (patch.conv === 'made' || patch.conv === 'missed') patch.kicker = num($('edKicker').value); }
  }
  const r = d.draft ? E.addScoreAt(M, patch, Date.now()) : E.editEvent(M, d.id, patch, Date.now());
  if (!r.ok) { gset('edErr', 'textContent', r.reason === 'future-time' ? 'That minute is later than the match has reached.' : 'That change is not possible.'); return; }
  delete r.event.kickerPending; delete r.event.scorerStepPending;
  if (patch.type === 'try' && $('edPlayer').value === 'unknown') r.event.scorerUnknown = true;
  else delete r.event.scorerUnknown;
  closeOvl('ovl-ev-edit'); S._ed = null; afterChange(); persistFinishedEdit(); NATIVE.haptic.success(); toast('Event updated — ' + scoreLine(), 3500);
}
/** A finished match keeps its record in history: write the corrected events and score back. */
function persistFinishedEdit() {
  if (!M || M.phase !== 'fulltime' || !M.savedToHistory) return;
  const old = store.getHistory().find(x => x.id === M.id); if (!old) return;
  const rec = E.toHistoryRecord(M, Date.now()); rec.savedAt = old.savedAt; rec.startedAt = old.startedAt; rec.date = old.date; rec.halfMins = old.halfMins; rec.editedAt = new Date().toISOString();
  if (!(rec.mySquad || []).length && old.mySquad) { rec.mySquad = old.mySquad; rec.oppSquad = old.oppSquad; rec.myKickers = old.myKickers; rec.oppKickers = old.oppKickers; }
  storageProblem(store.updateMatch(rec)); renderHome(); requestSync('match-edited');
}
function evOptEdit() { const id = S._evId; closeOvl('ovl-ev-opts'); if (id) evEditOpen(id); }
function evOptShare() { const e = M.evs.find(x => x.id === S._evId); closeOvl('ovl-ev-opts'); if (e) openShare(shareEventFor(e)); }
function evOptDelete() {
  const e = M.evs.find(x => x.id === S._evId); closeOvl('ovl-ev-opts'); if (!e) return;
  askConfirm('Delete this event?', evLabel(e) + ' will be removed and the score corrected.', 'Delete', () => { E.removeEvent(M, e.id); afterChange(); persistFinishedEdit(); toast('Event deleted'); }, true);
}
function shareEventFor(e) {
  if (e.type === 'try') { const c = M.evs.find(x => x.forTry === e.id && x.type === 'conversion'); return { type: c ? 'try+conv' : 'try', side: e.side, ts: e.ts, scorerName: e.scorerName, scorer: e.scorer, kickerName: c ? c.kickerName : '', kicker: c ? c.kicker : null }; }
  return { type: e.type, side: e.side, ts: e.ts, kickerName: e.kickerName, kicker: e.kicker };
}

// ── yellow cards ──
function handleYC() { if (!canScore() || PNL.id) return; S.pendType = 'yc'; S.opId = U.newId('op'); openWhoSheet(); }
function openWhoSheet() {   // yellow cards only: team, then player. (Scoring uses the inline panel, so the scoreboard stays visible.)
  show('whoTeams', true, 'flex'); gset('whoSub', 'textContent', 'Select team, then player'); gset('whoClose', 'textContent', '← Back');
  gset('tpFor', 'textContent', M.myTeam); gset('tpAg', 'textContent', M.opp); gset('whoTitle', 'textContent', 'Yellow card — which team?');
  const g = $('whoGrid'); g.style.display = 'none'; g.innerHTML = ''; show('whoConfirmBtn', false); show('whoSkipBtn', false);
  S.selScorerNum = null; S.whoTeamSelected = null; document.querySelectorAll('.tp-btn').forEach(b => b.classList.remove('sel')); openOvl('ovl-who');
}
function setWhoTeam(side) {
  S.whoTeamSelected = side; document.querySelectorAll('.tp-btn').forEach(b => b.classList.remove('sel')); $(side === 'for' ? 'tpFor' : 'tpAg').classList.add('sel');
  buildPlayerGrid('whoGrid', side === 'for' ? M.mySquad : M.oppSquad, num => { S.selScorerNum = num; confirmWho(); }, true); show('whoConfirmBtn', true); gset('whoSkipBtn', 'textContent', 'No player number'); show('whoSkipBtn', true);
}
function confirmWho(skip) {
  if (!M) return; if (!S.whoTeamSelected) { toast('Select a team first'); return; }
  S.pendSide = S.whoTeamSelected; S.pendScorer = skip ? null : S.selScorerNum; closeOvl('ovl-who'); logYC();
}
function logYC() {
  const r = E.addCard(M, { side: S.pendSide, playerNum: S.pendScorer }, Date.now(), S.opId);
  if (r.reason === 'duplicate') toast('That yellow card was already recorded.');
  S.pendType = null; S.pendSide = null; S.pendScorer = null; if (r.ok && !r.duplicate) { afterChange(); NATIVE.haptic.medium(); maybeOfferAlerts(); }
  if (M.phase === 'running') startUiTimer();
}

// ── stats / timeline viewers (escaped) ──
function viewHalfTimeStats() {
  const evs = M.evs.filter(e => e.type !== 'sys' && e.type !== 'conversion-missed' && e.type !== 'yc'); const mk = () => ({ try: [], pengoal: [], dropgoal: [], conversion: [], penaltytry: [] });
  const A = { for: mk(), against: mk() };
  evs.forEach(e => { const b = A[e.side] && A[e.side][e.type]; if (!b) return; const who = (n, num) => n ? `${n} (#${num})` : num ? `#${num}` : 'Unknown'; b.push({ min: Math.floor((e.ts || 0) / 60000) + "'", label: e.type === 'try' ? who(e.scorerName, e.scorer) : e.type === 'penaltytry' ? 'Penalty try' : who(e.kickerName, e.kicker) }); });
  const block = (label, items) => `<div style="border-bottom:.5px solid var(--sep)"><div class="stats-row" style="border-bottom:none"><span class="stats-label">${label}</span><span class="stats-val">${items.length}</span></div>${items.map(p => `<div style="padding:2px 16px 4px 28px;font-size:12px;color:var(--lbl3)"><span style="font-weight:600;color:var(--lbl);display:inline-block;min-width:30px">${esc(p.min)}</span>${esc(p.label)}</div>`).join('')}${items.length ? '<div style="height:8px"></div>' : ''}</div>`;
  const card = (name, a) => `<div class="stats-card"><div class="stats-card-hdr"><div class="stats-card-title">${esc(name)}</div></div>${block('Tries', a.try)}${block('Penalty goals', a.pengoal)}${block('Drop goals', a.dropgoal)}${block('Conversions', a.conversion)}${block('Penalty tries', a.penaltytry)}</div>`;
  const sc = E.score(M);
  showSubPage('pg-halftime-stats', 'Match Stats', `<div class="page-body"><div class="stats-card"><div class="stats-card-hdr"><div class="stats-card-title">Score</div></div><div style="display:flex;align-items:center;justify-content:space-between;padding:16px;border-bottom:.5px solid var(--sep)"><div><div class="stats-big-score"><span class="stats-team-name">${esc(M.myTeam)}</span>${sc.for}</div></div><div style="text-align:center;color:var(--lbl3)">–</div><div><div class="stats-big-score"><span class="stats-team-name">${esc(M.opp)}</span>${sc.against}</div></div></div></div>${card(M.myTeam, A.for)}${card(M.opp, A.against)}</div>`);
}
function showSubPage(id, title, bodyHtml) {
  closeSubPage(id);
  const pg = document.createElement('div'); pg.className = 'page open'; pg.id = id; pg.style.backgroundColor = 'var(--bg)';
  pg.innerHTML = `<div class="nav"><button class="nb" data-close="${id}">← Back</button><div class="nav-title" role="heading" aria-level="1">${esc(title)}</div><div></div></div>` + bodyHtml;
  $('app').appendChild(pg);
}
function closeSubPage(id) { const pg = $(id); if (pg) pg.remove(); }
function closeStatsModal() { closeSubPage('pg-halftime-stats'); }
function closeTimelineModal() { closeSubPage('pg-halftime-timeline'); }
document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('[data-close]'); if (b) closeSubPage(b.dataset.close); });
function viewHalfTimeTimeline() {
  showSubPage('pg-halftime-timeline', 'Timeline', `<div class="tl-card" style="margin:8px 12px;flex:1"><div id="htTimelineBody" style="padding:0">${M.evs.length ? tlRows(M.evs, false) : '<div class="tl-empty">No events</div>'}</div></div>`);
}
function viewMatchTimeline() {
  const rec = store.getHistory().find(x => x.id === S._selectedMatchId); closeOvl('ovl-match-options'); if (!rec) return;
  if (M && M.phase !== 'fulltime') { toast('Finish or leave the current match first.'); return; }
  const v = E.create({ id: rec.id, myTeam: rec.myTeam, opp: rec.opp, halfMins: rec.halfMins || 40, mySquad: rec.mySquad, oppSquad: rec.oppSquad, myKickers: rec.myKickers, oppKickers: rec.oppKickers }, Date.now()); v.evs = rec.evs;
  { const last = rec.evs.reduce((m, e) => Math.max(m, e.ts || 0), 0); v.playedMs = rec.early ? last : Math.max(0, last - v.halfMins * 60000); } v.phase = 'fulltime'; v.half = rec.early ? 1 : 2; v.savedToHistory = true; v.viewOnly = true; M = v;
  gset('matchTitle', 'textContent', `${rec.myTeam} vs ${rec.opp}`); gset('scoreMyName', 'textContent', rec.myTeam); gset('scoreOppName', 'textContent', rec.opp);
  _cardSig = ''; renderTl(); syncMatchUI(); gset('scoreFor', 'textContent', String(rec.scFor)); gset('scoreAg', 'textContent', String(rec.scAg)); gset('ftScore', 'textContent', `${rec.myTeam} ${rec.scFor} – ${rec.scAg} ${rec.opp}`); openPage('pg-match');
}

// ════════════════════════════════════════════════════════
// SHARE (always explicit and user-initiated — no interruptions after scoring)
// ════════════════════════════════════════════════════════
function buildShareText(ev) {
  const home = M.myTeam, away = M.opp, sc = E.score(M), score = `${home} ${sc.for} – ${sc.against} ${away}`;
  const min = Math.floor((ev.ts || 0) / 60000) + "'", tag = '\n\nScore update via RugbyCoach.AI — live match tracking for grassroots rugby';
  const p = (n, num) => n ? n : num ? `Number ${num}` : 'the team', k = (n, num) => n ? n : num ? `Number ${num}` : 'the kicker', team = ev.side === 'for' ? home : away;
  let h;
  if (ev.type === 'try') h = `🏉 TRY! ${p(ev.scorerName, ev.scorer)} touches down for ${team}!`;
  else if (ev.type === 'try+conv') h = `🏉 TRY & CONVERSION! ${p(ev.scorerName, ev.scorer)} scores, ${k(ev.kickerName, ev.kicker)} adds the extras for ${team}!`;
  else if (ev.type === 'pengoal') h = `🎯 PENALTY! ${k(ev.kickerName, ev.kicker)} splits the posts for ${team}!`;
  else if (ev.type === 'dropgoal') h = `🎯 DROP GOAL! ${k(ev.kickerName, ev.kicker)} for ${team}!`;
  else if (ev.type === 'penaltytry') h = `🏉 PENALTY TRY! ${team} awarded 7 points!`;
  else h = `📊 Score update — ${team}`;
  return `${h}\n${score} | ${min}${tag}`;
}
function openShare(ev) {
  if (!M) return;
  const sc = E.score(M), txt = ev ? buildShareText(ev) : `${M.phase === 'fulltime' ? 'Full time: ' : ''}${M.myTeam} ${sc.for} – ${sc.against} ${M.opp}\n\nScore update via RugbyCoach.AI — live match tracking for grassroots rugby`;
  gset('sharePreview', 'textContent', txt); openOvl('ovl-share');
}
function getShareText() { const el = $('sharePreview'); return el ? el.textContent : ''; }
function openExternal(url) { if (U.isSafeExternalUrl(url)) window.open(url, '_blank', 'noopener'); }
function shareWhatsApp() { openExternal('https://wa.me/?text=' + encodeURIComponent(getShareText())); closeOvl('ovl-share'); }
function shareFacebook() { openExternal('https://www.facebook.com/sharer/sharer.php?quote=' + encodeURIComponent(getShareText())); closeOvl('ovl-share'); }
function shareX() { openExternal('https://twitter.com/intent/tweet?text=' + encodeURIComponent(getShareText())); closeOvl('ovl-share'); }
function shareNative() { const txt = getShareText(); if (navigator.share) navigator.share({ text: txt }).then(() => closeOvl('ovl-share')).catch(() => {}); else copyShare(); }
function copyShare() {
  const txt = getShareText(), done = () => { toast('Copied'); closeOvl('ovl-share'); };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(done, () => toast('Could not copy')); else toast('Copy is not available on this device');
}

// ════════════════════════════════════════════════════════
// BACKUP / EXPORT (local only)
// ════════════════════════════════════════════════════════
async function exportBackup() {
  const json = JSON.stringify(store.exportAll(), null, 2), name = 'rugbycoach-backup-' + new Date().toISOString().slice(0, 10) + '.json';
  try {
    if (typeof File === 'function' && navigator.canShare && navigator.canShare({ files: [new File([json], name, { type: 'application/json' })] })) { await navigator.share({ files: [new File([json], name, { type: 'application/json' })], title: 'RugbyCoach.AI backup' }); return; }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  try { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); toast('Backup saved'); return; } catch (e) { /* fall through */ }
  try { await navigator.clipboard.writeText(json); toast('Backup copied to the clipboard — paste it into Notes or an email to keep it safe.', 5000); } catch (e) { toast('Could not export on this device.'); }
}
async function importBackupFile(e) {
  const f = e.target.files && e.target.files[0]; if (!f) return;
  try { const r = store.importAll(JSON.parse(await f.text())); if (!r.ok) toast(r.error, 5000); else { S.teams = store.getTeams(); renderHome(); toast(`Imported ${r.teamsAdded} team(s) and ${r.matchesAdded} match(es).`, 4000); requestSync('import'); } }
  catch (err) { toast('That file could not be read as a RugbyCoach.AI backup.', 5000); }
  e.target.value = '';
}

// ════════════════════════════════════════════════════════
// CLUB AUTOCOMPLETE (optional; silently disabled when offline)
// ════════════════════════════════════════════════════════
let _acTimer = null, _acInput = null, _acList = [];
function localClubSuggestions(q, remote) {
  return T.suggest(q, { teams: S.teams, opponents: T.recentOpponents(store.getHistory(), S.teams, 40), fixtures: store.getFixtures(), cache: store.getClubCache(), remote }, 8);
}
/** Suggestions come first from this phone (own clubs/teams, previous opponents, earlier search results), so they work offline; online results are added. */
function initClubAutocomplete(inputId) {
  const inp = $(inputId); if (!inp) return;
  inp.addEventListener('input', function () {
    clearTimeout(_acTimer); const q = this.value.trim(); if (q.length < 2) { hideClubAc(); return; }
    const local = localClubSuggestions(q); if (local.length) renderClubAc(inp, local); else hideClubAc();
    if (!online || !online.available() || isOffline()) return;
    _acTimer = setTimeout(() => fetchClubAc(inp, q), 300);
  });
  inp.addEventListener('blur', () => setTimeout(hideClubAc, 300));
}
async function fetchClubAc(inp, q) {
  const names = await online.searchClubs(q); if (names.length) store.addClubCache(names);
  if (document.activeElement !== inp || inp.value.trim() !== q) return;
  const all = localClubSuggestions(q, names); if (!all.length) { hideClubAc(); return; } renderClubAc(inp, all);
}
function renderClubAc(inp, names) {
  const drop = $('clubAcDrop'); if (!drop) return; _acInput = inp; _acList = names;
  const rect = inp.getBoundingClientRect(), vvh = window.visualViewport ? window.visualViewport.height : window.innerHeight, below = vvh - rect.bottom - 8, h = Math.min(220, names.length * 49);
  Object.assign(drop.style, { position: 'fixed', left: '14px', right: '14px', maxHeight: '220px', bottom: 'auto', top: (below >= 100 ? rect.bottom + 4 : Math.max(8, rect.top - h - 4)) + 'px' });
  drop.textContent = ''; names.forEach((n, i) => { const d = document.createElement('div'); d.className = 'club-sug-item'; d.textContent = n; d.dataset.i = i; drop.appendChild(d); });
  drop.style.display = 'block';
}
function hideClubAc() { const d = $('clubAcDrop'); if (d) d.style.display = 'none'; _acInput = null; }
document.addEventListener('pointerdown', e => {
  const it = e.target.closest && e.target.closest('#clubAcDrop .club-sug-item'); if (!it || !_acInput) return; e.preventDefault();
  const name = _acList[+it.dataset.i]; if (name) { _acInput.value = name; if (_acInput.id === 'setupForName') S._setupForTeamName = name; else if (_acInput.id === 'setupAgName') S._setupAgTeamName = name; _acInput.focus(); } hideClubAc();
});

// ════════════════════════════════════════════════════════
// LIFECYCLE
// ════════════════════════════════════════════════════════
/* iOS may suspend JavaScript at any moment. Nothing here depends on timers firing: the engine derives
 * the clock from wall-clock timestamps, state is persisted on every transition and on every hide, and the
 * UI re-syncs from the engine whenever the page becomes visible again. */
async function onScoreAlerts(on) {
  if (on && await NATIVE.requestAlertPermission() !== 'granted') {
    toast('Allow notifications in iPhone Settings to receive conversion reminders.');
    on = false;
  }
  saveSetting('scoreAlerts', !!on); syncSettingsToggles(); syncTouchline();
}

// Only the match engine writes to the timeline. The widget buffers taps while
// WebKit sleeps. Acknowledge them only once the updated match is on disk.
let touchlineChain = Promise.resolve();
function syncTouchline(end = false) {
  const plugin = NATIVE.plugin('Touchline'), match = M;
  if (!plugin || (!end && (!match || S._recovering || match.viewOnly))) return;
  touchlineChain = touchlineChain.then(async () => {
    if (end) return plugin.exchange({ end:true });
    if (match !== M || S._recovering) return;
    const now = Date.now(), s = E.score(match);
    // Only acknowledge commands present in the persisted copy, including after a storage failure.
    const saved = match.widgetOps ? store.getActiveMatch() : null;
    // Only conversions that are still inside their 60 s of PLAYING time, and not set aside, appear on the Lock Screen.
    // An older unfinished conversion therefore can never keep blocking the next score (it stays in the app's outstanding list).
    const running = match.phase === 'running';
    const pending = match.evs.filter(e => e.type === 'try' && e.conv === 'pending' && !e.deferred && E.convRemainingMs(match, e, now) > 0)
      .map(e => { const left = E.convRemainingMs(match, e, now); return { id:e.id, side:e.side, time:e.at, left, end: running ? now + left : 0 }; });
    const live = match.cards.filter(c => !c.expired).sort((a,b) => E.cardRemainingMs(match,a,now)-E.cardRemainingMs(match,b,now));
    const card = live[0];
    const state = {
      id:match.id, home:match.myTeam, away:match.opp, left:s.for, right:s.against,
      phase:match.phase, half:match.half, time:now, clock:E.matchMs(match,now),
      display:E.displayMs(match,now), down:match.dir === 'down',
      card:card ? E.cardRemainingMs(match,card,now) : 0, cards:live.length,
      cardLabel:card ? (card.playerNum ? '#' + card.playerNum : sideName(card.side)) : '',
      pending, reminders:(E.REMINDER_PATTERNS[reminderPattern()] || []).map(r => r.at),
      alerts:!!S.settings.scoreAlerts, ack:saved && saved.id === match.id ? saved.widgetOps || [] : []
    };
    const reply = await plugin.exchange({ state:JSON.stringify(state) });
    if (match !== M || S._recovering || !reply || !reply.actions) return;
    let changed = false;
    for (const a of reply.actions) {
      if (a.match !== M.id || !a.id || !canScore() || (M.widgetOps || []).includes(a.id)) continue;
      const ack = () => { M.widgetOps = (M.widgetOps || []).concat(a.id).slice(-100); changed = true; };
      if (a.kind === 'try' && ['for','against'].includes(a.side) && Number.isFinite(a.ts)) {
        const r = E.addScoreAt(M, { type:'try', side:a.side, ts:Math.max(0, Math.min(a.ts,E.matchMs(M,Date.now()))) }, Date.now(), a.id);
        if (!r.ok || r.duplicate) { if (r.duplicate) ack(); continue; }
        r.event.id = a.id; r.event.at = a.time; r.event.scorerStepPending = askPlayers(a.side);   // the scorer is asked for when the app is next opened
      } else if (['made','missed'].includes(a.kind)) {
        const t = M.evs.find(e => e.id === a.target && e.type === 'try');
        if (!t || t.conv !== 'pending') { ack(); continue; }   // already resolved in the app: a stale Lock Screen tap changes nothing (but is acknowledged, never replayed)
        E.resolveStep(M, t.id, a.kind, askPlayers(t.side) ? E.autoKicker(M, t.side) : null, Date.now(), { askKicker: askPlayers(t.side), opId: a.id });
      } else if (a.kind === 'later') {
        if (!E.deferStep(M, a.target).ok) { ack(); continue; }
      } else continue;
      M.widgetOps = (M.widgetOps || []).concat(a.id).slice(-100); changed = true;
    }
    if (changed) {
      if (store.setActiveMatch(M).ok) { const pe = findEv(PNL.id); if (pe && pe.deferred) closePanel(false); afterChange(); resumeWorkflow(); }   // a Lock Screen "Later" closes the panel that was left open
      else { renderTl(); updScore(); updUndo(); toast('Free storage to save the Lock Screen score.'); }
    }
  }).catch(() => { /* Live Activities are optional. */ });
}
window.addEventListener('touchlineActions', () => {
  if (!document.hidden) syncTouchline();
});
function onHidden() { if (M && M.phase !== 'fulltime') persistMatch(); }
function onVisible() {
  recheckAuth(); requestSync('foreground', 1500); syncTouchline();
  if (!M) return;
  if (S._recovering) return;
  if (canScore()) { uiTick(); startUiTimer(); }
  tickConversion(Date.now(), true); resumeWorkflow();
  if (M.phase === 'running' || M.phase === 'paused') acquireWakeLock();
  updClock(Date.now(), true);
}
document.addEventListener('visibilitychange', () => { if (document.hidden) onHidden(); else onVisible(); });
window.addEventListener('pagehide', onHidden);
window.addEventListener('pageshow', e => { if (e.persisted) onVisible(); });
window.addEventListener('beforeunload', onHidden);

function bindSettings() {
  $('setDir').addEventListener('change', e => saveSetting('dir', e.target.value));
  $('setHalf').addEventListener('change', e => saveSetting('half', e.target.value));
}

/* Explicit registry of the functions markup may invoke via data-click / data-change / data-submit (no inline handlers,
 * so a strict Content-Security-Policy without 'unsafe-inline' scripts is possible). Names not listed here can never be called from markup. */
const MARKUP_ACTIONS = {
  cancelImportReview, claimChoice, enterCodeFromSignin, resendResetCode, confirmImportReview, discardPending, onSetupSheetSelect, saveSheetAsNew, setDefaultFromOptions, onToggleSyncNames, savePendingNow, sharePending, syncConsent, syncDismissConflict, syncNowClick, syncRestoreConflict, syncToggle, syncWipe,
  alertsExplainerChoice,
  applyClockDialog,
  authSubmit,
  authView,
  autoFillInline,
  autoFillNums,
  cancelClockDialog,
  clickEl,
  closeDlg,
  closeLeaveDlg,
  closeOvl,
  closePage,
  confirmAddKicker,
  confirmDeleteAccount,
  confirmLeave,
  confirmWho,
  confirmedContinue,
  copyShare,
  deleteAccount,
  deleteMatch,
  deleteTeam,
  editTeamFromOptions,
  quickTry, openGoal, goalPick, goalCancel, openTimelineEdit, timelineEditPick, reviewScores, addMissedScore, unknownScorer,
  panelResolve, panelPenaltyTry, panelSkip, panelReturn, panelChangeScorer, panelChangeKicker, undoFromBar, undoBarKicker, openOutstanding,
  evOptConv,
  evOptDelete,
  evOptEdit,
  evEditSetTeam,
  evEditRefresh,
  evEditSave,
  onThemeChange,
  evOptShare,
  exportBackup,
  handleFixtureFileUpload,
  handleHalf,
  handleKickoffToggle,
  handleMain,
  handleSheetFileUpload,
  handleYC,
  importBackupFile,
  importFixturesFromUrl,
  leaveDiscard,
  leaveSaveAndExit,
  onHalfDurChange,
  onSetupTeamSelect,
  onScoreAlerts, onToggleHaptics,
  onToggleKeepAwake,
  onToggleYcAlerts,
  onYCDurChange,
  openAddKickerDialog,
  openAddKickerDialogInline,
  openAddTeam,
  openClockDialog,
  openHelpPage,
  openPrivacyPage,
  openSettings,
  openSetup,
  openShare,
  openTeamSheetForSetup,
  recoverChoice,
  resendConfirm,
  resumeFromHT,
  retryVerify,
  returnHome,
  saveSheetInline,
  saveTeam,
  saveTeamFromSheet,
  scrollToTimeline,
  setWhoTeam,
  shareFacebook,
  shareNative,
  shareWhatsApp,
  signOut,
  startMatch,
  startMatchWithTeam,
  togglePw,
  triggerSheetUpload,
  undoLast,
  viewHalfTimeStats,
  viewHalfTimeTimeline,
  viewMatchTimeline
};
function clickEl(id) { const el = $(id); if (el) el.click(); }
function closeDlg(id) { const el = $(id); if (el) el.classList.remove('show'); }
function markupArgs(el, ev) {
  let args = []; try { args = JSON.parse(el.dataset.args || '[]'); } catch (e) { args = []; }
  return args.map(a => a === '$el' ? el : a === '$value' ? el.value : a === '$checked' ? el.checked : a === '$event' ? ev : a);
}
function dispatchMarkup(kind, ev) {
  const el = ev.target.closest && ev.target.closest('[data-' + kind + ']'); if (!el) return;
  const f = MARKUP_ACTIONS[el.dataset[kind]]; if (typeof f !== 'function') return;
  if (kind === 'submit' || el.tagName === 'A') ev.preventDefault();
  if (el.disabled) return;
  f.apply(null, markupArgs(el, ev));
}
document.addEventListener('click', e => dispatchMarkup('click', e));
document.addEventListener('change', e => dispatchMarkup('change', e));
document.addEventListener('submit', e => dispatchMarkup('submit', e));
// role="button" elements that are not real buttons must work from the keyboard / VoiceOver activation too
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && PNL.id && !document.querySelector('.ovl.show, .dlg.show')) { e.preventDefault(); panelReturn(); return; }
  if (e.key === 'Escape' && PNL.goal && !document.querySelector('.ovl.show, .dlg.show')) { e.preventDefault(); goalCancel(); return; }
  if ((e.key !== 'Enter' && e.key !== ' ') || !e.target.matches) return;
  if (e.target.matches('[role="button"][tabindex]:not(button)')) { e.preventDefault(); e.target.click(); }
});

// ════════════════════════════════════════════════════════
// INIT — fully offline: the sign-in gate is decided from the locally stored session, the server is consulted afterwards
// ════════════════════════════════════════════════════════
function init() {
  try { load(); } catch (e) { console.error('load failed', e); }
  renderHome(); bindSettings();
  try { RC.a11y.init(document); } catch (e) { console.error('a11y init failed', e); }
  initCodeInputs(); initClubAutocomplete('setupForName'); initClubAutocomplete('setupAgName'); initClubAutocomplete('teTeamName');
  try { restoreActiveMatch(); } catch (e) { console.error('restore failed', e); }
  setTimeout(() => { if (document.body.classList.contains('launching')) { console.error('sign-in state not determined in time'); failClosed(); } }, 8000);
  initAuth().catch(e => { console.error('auth init failed', e); failClosed(); });
}
init();
