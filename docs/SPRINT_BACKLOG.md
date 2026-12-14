# Sprint backlog (prioritised)

Legend: **P0** before next App Store release · **P1** next sprint · **P2** later. ☐ = not done.

## P0 — gates for release
1. ☐ **Device test of this branch**, esp. upgrade-over-live (`MANUAL_TEST_CHECKLIST.md` A, C). *Owner + me.*
2. ☐ **Confirm the live build's source commit** and reconcile unmerged branches (`develop`, `claude/*`).
3. ☐ **Native build** (Xcode) after AdMob removal; verify no ATT prompt; bump version/build; fix in-app version label (1.3.0 vs Xcode 1.0).
4. ☐ **Owner approves privacy wording**; update `privacy.html`, in-app text, App Store privacy answers.
5. ☐ **Supabase access review**: RLS, `delete-user` function, keep-alive so the free project cannot pause again.
6. ☐ Push to GitHub triggers CI for the first time — fix anything it surfaces.

## P1 — reliability & match-day polish
7. ☐ **Install native plugins** and test on device: `@capacitor-community/keep-awake` (if WKWebView wake-lock proves unreliable), `@capacitor/local-notifications` (yellow-card expiry while locked — iOS cannot run JS in the background, so a *scheduled local notification* is the only way), `@capacitor/haptics`. JS hooks already exist (`scheduleCardAlerts`, `acquireWakeLock`, `notifyHaptic`). Needs notification-permission prompt wording and `NSUserNotificationsUsageDescription`-style copy review.
8. ☐ **Real-browser E2E** (Playwright WebKit) replacing jsdom for layout/touch checks and a screenshot pass on iPhone SE/13/15 Pro Max viewports.
9. ☐ **Dark-mode / outdoor contrast audit** with a measured tool (only the light-mode `--lbl3` and card pill colours were adjusted).
10. ☐ **Accessibility pass with VoiceOver**: ovl/dialog focus management (`role=dialog` added, but focus is not trapped/restored), live-region announcements for score changes, Dynamic Type.
11. ☐ **Edit event** (change scorer/team/minute) — today you can delete & re-add, change a conversion result, and undo.
12. ☐ **Event-less score correction** ("set score to 12–7") if coaches want it; currently corrections go through events so score ≡ timeline.
13. ☐ History: "resume a finished match by mistake" (re-open from history) — risky for data integrity; design first.
14. ☐ Teamsheet import: **unhide the ↑ Upload buttons** (code is ready and unit-tested, UI entry is hidden as in the baseline) after testing against 5 real club PDFs/DOCX; paste-text box and a review screen; test against 5 real PDFs/DOCX from clubs (parser is heuristic).
15. ☐ Squad > 23 players / non-numeric shirt (sevens, subs) — current model is slots 1–23.

## P2 — structure & performance
16. ☐ **Remove the 98 inline `onclick=`** (delegated handlers like the dynamic lists) → then enable a strict **CSP** and test it in WKWebView.
17. ☐ Split `index.html` CSS into `styles.css` and the markup of overlays into templates; move `app.js` rendering into `ui-*.js` modules (match, setup, settings).
18. ☐ IndexedDB: **not needed now** — localStorage holds ~5 MB; a match is a few KB (estimate, not measured on device); export + quota warnings exist. Revisit when branded-scorecard images or season analytics need blob storage (see monetisation).
19. ☐ Lazy-load `vendor/supabase.js` (222 KB): **no longer an option** — authentication is mandatory and needed at launch for the gate/verification.
20. ☐ Android: decide support; remove or use the unused foreground-service plugin; build in Android Studio.
21. ☐ Dependabot/`npm audit` (Capacitor 8.x, sharp) — `npm install` reported advisories; triage.

## Product / growth
22. ☐ Monetisation sprint using `MONETISATION_PLAN.md`.
23. ☐ Distribution: only 32 downloads in six months. App Store listing/ASO (screenshots without ads, keywords: "rugby timer", "yellow card timer", "rugby scorer"), 2–3 club WhatsApp/Facebook-group posts, a short "how coaches use it" video. Cheapest lever, £0.

## Decisions awaiting the owner
* **D1** Merge `feature/reliability-optimisation` into `main`? (no merge was done)
* **D2** Privacy wording & single contact address (`PRIVACY_REVIEW.md`).
* **D3** Install the three optional native plugins (item 7)? Recommended: yes — notifications are the only way to alert a locked phone.
* **D4** Legacy in-progress matches restore *paused* (clock value saved at last event). Accept?
* **D5** Recovery threshold: ask the coach when the app was away > 15 s with the clock running (adjustable constant `RECOVERY_GAP_MS`).
* **D6** Keep JSON backup free (recommended) or make it premium.
* **D7** Keep Android in scope?
