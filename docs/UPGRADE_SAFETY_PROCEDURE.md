# Installing the development build over the App Store app on your iPhone — safety procedure

## Finding: the published App Store version has **no JSON backup**
* The JSON backup/restore feature was introduced in commit `a05c16e` ("offline-first app architecture") on `feature/reliability-optimisation`. That commit is **not** an ancestor of `main` (the nearest thing to the published build, `main` @ 489a2e7, 26 Apr 2026; the build-3 bump was 18 Apr 2026). A search of `main`'s `www/` finds no export, download or backup code. The only things it can share are **score text** (share sheet / clipboard).
* Your teams, squads and history in the published app live in the WKWebView's localStorage (`rk_teams2`, `rk_hist2`, `rk_settings2`, `rk_user2`, `rk_match_state`, `rk_fixtures…`). They cannot be exported from inside that version, so the backup has to be made **outside** the app.
* Caveat: I cannot see which commit was actually archived for App Store Connect; neither can any ancestor of `main` export data, so the conclusion holds either way. Please confirm the live version in App Store Connect.

## What I verified (so you know the new build protects data)
Tests prove that legacy `rk_*` data is migrated into the new format without loss, the legacy keys are kept, and a signed-in session moves into the Keychain (`test/storage.test.js`, `test/auth.test.js` "UPGRADE …"). That is code-level proof, **not** a test on your phone.

## The risk to understand
Installing over an app with the **same bundle ID and same signing team** is an *update*: iOS keeps the app's data. The danger is the installer asking you to **delete the app first** (signing team mismatch, or a build/version that is not higher) — **deleting the app erases its data permanently**, and there is no backup. Never delete the app to get past an install error.

## Procedure (in order; stop at any failed check)
**A. Safety net — encrypted full-device backup (reversible, free)**
1. Mac Finder → your iPhone → *General* → **Back up all of the data on your iPhone to this Mac** + tick **Encrypt local backup** (set a password and store it in your password manager — a lost password makes the backup useless). Click *Back Up Now*; wait for it to finish; *Manage Backups* shows today's date.
2. Note the backup date/size. This lets you restore the whole phone to its pre-install state if anything goes wrong. (It restores *everything* on the phone, so do this when nothing else is changing.)
3. Optional: *Archive* that backup in Finder (right-click → Archive) so a later automatic backup can't overwrite it.

**B. Record what you have (2 minutes, low-tech, independent of everything else)**
Screenshot each team's squad list, Settings, and the Recent matches list (and any in-progress match). If everything else failed you could re-enter teams in minutes.

**C. Confirm the update is a genuine in-place update**
1. In App Store Connect confirm the live version/build (we are 1.0.1 build 4; it must be **higher** than every build uploaded, otherwise iOS refuses to update).
2. In Xcode, signing must use the **same Apple Developer team** that published the app (Signing & Capabilities → Team). If Xcode reports a different team or "unable to install … a newer version is already installed", **stop** — do not delete the app.
3. Prefer **TestFlight** to a USB install: upload the archive (you must approve; no submission to App Review is involved), install from TestFlight on top of the App Store version. TestFlight updates keep data and use the real distribution signing, which also validates the Keychain access group and notifications entitlements.

**D. Rehearse first (done / to do)**
* Done: simulator build launches, registration gate, Keychain round trip.
* Recommended before touching the phone: on a spare iPad/iPhone, or after step A on your phone with the **backup in hand**, do the checklist in `MANUAL_TEST_CHECKLIST.md` §A.

**E. Right after installing**
1. Open the app. Expected: still signed in (or one sign-in if you were not), teams/squads/history all present, and the in-progress match (if any) restored **paused**.
2. **Immediately export a JSON backup** (Settings → Back up). Save it to Files/iCloud Drive and e-mail it to yourself. This is the first moment you *can* have a real backup — from now on JSON backup exists.
3. Compare with your screenshots from B.

**F. If anything is missing**
Do **not** open or edit anything further. Restore the encrypted backup from A (Finder → *Restore Backup…*), which returns the phone and the old app exactly as they were. Then tell me what was missing; the legacy data is still in the backup for forensic recovery.

## Optional: pulling your data out of the encrypted backup (not needed unless F happens)
The app's localStorage database sits inside the backup under the app's container (`AppDomain-ai.rugbycoach.app`, a WebKit `localstorage.sqlite3` with keys `rk_teams2`, `rk_hist2`…). Open-source tools such as `iphone_backup_decrypt` (Python) or `idevicebackup2` can extract it with the backup password; I can write a converter into the new JSON backup format using the tested migration code if you ever need it. I have **not** tried this on a real backup.

## Summary
Backup via Finder (encrypted) → screenshots → verify same team & higher build → TestFlight (preferred) or Xcode over the top → immediately export JSON. Never delete the app.
