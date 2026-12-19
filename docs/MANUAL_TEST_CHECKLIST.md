# Manual iPhone test checklist

Do these on a **physical iPhone** (ideally also an iPhone SE/mini-size screen) with a build from this branch installed **over the current App Store version**. Tick each line; note iOS version.

## A. Upgrade safety (do first, before opening anything new)
- [ ] On the *App Store* build, create a team with a squad, finish one match, and leave one match **in progress** at ~10:00 with a yellow card running.
- [ ] Install the new build over it (don't delete the app). Launch.
- [ ] Team, squad and finished match are all still there. The in-progress match is restored **paused** at ~10:00 with its card remaining. (Legacy snapshots are restored paused on purpose.)
- [ ] If you were **signed in** on the App Store build: the app opens straight to home (no re-login) and Settings → Account shows your e-mail and “Signed in · online”.
- [ ] If you had never signed in: you see the registration gate once; after registering you are asked "Add saved data to this account?" and your teams and matches are all there.

## B. Authentication
- [ ] Delete the app, reinstall, **Airplane mode on**, launch: “Create your account” gate, no way past it; Create account says you are offline (plain English, Try again), never “Load failed”.
- [ ] Network on: register with a real e-mail → “Check your email”. Resend is disabled for 30 s. Tap the link **on the phone** → app opens, signed in (needs the Redirect URL in Supabase).
- [ ] Register the same e-mail again → “already has an account”.
- [ ] Sign out → gate; wrong password → “Incorrect email or password.”; correct → home. Teams/history unchanged.
- [ ] **Forgot password**: send link → open it on the phone → choose new password → signed in. Kill the app on the new-password screen, relaunch: it asks for the new password again. Old password no longer works.
- [ ] Force-quit, **Airplane mode on**, relaunch: straight to home, orange “Offline mode” banner, Settings shows “Offline access · last confirmed …”; create a team and run a match.
- [ ] Reboot the phone, Airplane mode on, launch: still signed in (Keychain survives reboot).
- [ ] Network on: banner disappears within a few seconds / on next foreground; Settings says “Signed in · online”.
- [ ] In the Supabase dashboard revoke the test user's sessions (or change the password on another device), relaunch online: “Your session has expired” sign-in screen with the e-mail filled in; data still there.
- [ ] (Optional, slow) Set the phone date +31 days, Airplane mode: “Confirm your account” screen; network on → Try again → home. Reset the date.
- [ ] Start a match, expire the session from the dashboard, background/foreground the app: the match is not interrupted; the gate appears only after leaving the match.
- [ ] Settings → Delete account **offline** → “Connect to the internet…”. Online → deleted, back at Create account; with the erase box ticked teams/history are gone, unticked they remain. Signing in with the deleted e-mail fails.

## C. Clock (the important one)
- [ ] Start a match, **lock the phone for 3 min**, unlock: clock shows ≈ +3:00, no jump back to 0, only one clock running.
- [ ] Switch to another app for 2 min and back: same.
- [ ] Pause, lock for 2 min, unlock: still paused at the same time.
- [ ] Start, **force-quit** the app after ~1 min, relaunch immediately (<15 s): match is back and running seamlessly.
- [ ] Start, force-quit, wait 3+ min, relaunch: recovery dialog appears; try each of *clock kept running*, *resume from last saved*, *set the clock myself*. Each does what it says.
- [ ] Back button → *Keep playing* after waiting 20 s: clock did not lose those 20 s.
- [ ] Change the phone's time (Settings → Date & Time, turn off Set Automatically, move back 1 h) while a match runs: clock keeps counting; a toast says time was preserved. Restore automatic time afterwards.
- [ ] Screen stays awake while the match is running **and paused** (set Auto-Lock to 30 s to test). Note: if it still locks, wake-lock isn't honoured in WKWebView — report it; backlog has the native `keep-awake` plugin.
- [ ] Count-down mode with 7-min halves: counts down, goes into overtime styling at 0:00, 2nd half starts again at 7:00.

## D. Yellow cards
- [ ] Give 3 cards to one side; all three pills show; pill text readable in sunlight.
- [ ] Give a card at ~3 min from half time; HT; start 2nd half: remaining time is what was left, not reset.
- [ ] Pause the clock: card time stops. Resume: continues.
- [ ] Let a card expire in the foreground: pill turns red "back on" and the phone buzzes (if haptics reach WKWebView). Tap pill to dismiss.
- [ ] Enable *Settings → Match Day → Yellow-card alerts*: the explanation appears first, then the iOS permission prompt (never at launch). Lock the phone with a card running: a notification arrives at expiry. Pause → no notification; resume → rescheduled; remove the card or finish the match → cancelled.

## E. Scoring / one-handed use
- [ ] Try → tap scorer → "Decide later" → later tap the try in the timeline → add conversion. Score correct.
- [ ] Undo last event (twice in a row); timeline and score agree.
- [ ] Tap a timeline row → Delete (confirms first) → score corrects.
- [ ] Rapid double-tap on a player or on Penalty try: counted once.
- [ ] Every control reachable with the thumb on the smallest iPhone you own; nothing under the home indicator.
- [ ] Wet/gloved finger: can you hit Pause, YC, Undo reliably? (note anything too small)

## F. Sharing, fixtures, teamsheets, backup
- [ ] No share sheet or ad appears after scoring. Share button (top right) opens the preview; WhatsApp/Copy/Share… work.
- [ ] Settings → Import fixtures with a real England Rugby `webcal://` link; fixtures appear. Then try *Import .ics file* with a downloaded file.
- [ ] Teamsheet upload with a real PDF and a .docx: players are pre-filled for review (names may need editing); a junk file gives a polite message.
- [ ] Settings → Export backup shares a `.json` file (or copies it). Import it on a second device or after deleting a team: nothing is deleted, missing items return.
- [ ] Settings → Default direction/half are remembered next match.

## G. Release hygiene
- [ ] No ATT ("Allow tracking") prompt on first launch.
- [ ] App Store Connect: app privacy answers updated (no ads/tracking) — see `docs/PRIVACY_REVIEW.md`.

## H. Native functionality and accessibility added on this branch (device only — NOT verified by automation)
- [ ] Keep-awake: screen stays on while a match runs/paused and is released after full time / leaving (Auto-Lock 30 s). Toggle off in Settings and confirm it can lock.
- [ ] Haptics: subtle taps on scoring, clock controls, undo, half/full time and card expiry; none when disabled in Settings.
- [ ] Notification permission copy reads well; declining leaves the app fully usable; re-enable path works (iOS Settings if denied).
- [ ] Android 13+: POST_NOTIFICATIONS prompt, exact-alarm behaviour while Doze; review manifest permissions for Play policy.
- [ ] VoiceOver: dialogs announce, focus enters and returns, score changes are announced, timeline rows are operable.
- [ ] Dynamic Type at the largest sizes on iPhone SE: nothing clipped.
- [ ] Viewport meta changed: pinch-zoom now works; focusing an input does not zoom the page.
- [ ] Dark mode (system + Settings → Appearance) and outdoor readability in sunlight.
- [ ] Edit event on a finished match from History, then re-open: score and timeline agree.
- [ ] If a CSP is trialled (`SECURITY_CSP_AND_DEPENDENCIES.md`): zero violations in Web Inspector in a TestFlight build.

## I. 30-minute iPhone pass (do this first; everything else is deeper)
Simulator-verified: launch, UIScene, gate on fresh install, Keychain write/read, URL scheme registered. **Everything below needs your phone.**
Use TestFlight or a Xcode run *only after* you have exported a JSON backup from the App Store build (Settings → Back up). Do **not** install over the live app until that backup exists.
1. [ ] Export JSON backup from the current App Store build. Note: team count, last match score.
2. [ ] Install 1.0.1 over it → still signed in (or one registration/sign-in if you never were); teams/history intact (A).
3. [ ] Airplane mode → kill app → open: straight to home with the offline notice (B).
4. [ ] Start a match, score a try + conversion, give a yellow card. Lock the phone. Card-over notification arrives on time (H).
5. [ ] Kill the app mid-match, reopen: recovery offers continue / last-seen (C).
6. [ ] Half-time, full-time, History shows the match; edit an event; share the score via the iOS share sheet and WhatsApp (F).
7. [ ] Export JSON via the share sheet → save to Files → delete a team → Import → team returns (F).
8. [ ] Forgot password → e-mail → tap link opens the app on the new-password screen (B; needs the Supabase redirect URL).
9. [ ] Register a throw-away account, confirm by e-mail, sign out, sign in, **Delete account**, then try signing in again: must fail (B; proves `delete-user`).
10. [ ] Dark mode, Dynamic Type largest, VoiceOver on the scoring screen; use one-handed outdoors in sun.

## J. Account-first, per-account data and cloud backup (iPhone; NOT verifiable in the simulator without UI driving)
Back up first (`UPGRADE_SAFETY_PROCEDURE.md`). Use throw-away accounts.
**Gate and offline**
1. [ ] Fresh install (or Sign out): the app opens on the registration / sign-in gate. There is no "Not now", no skip, no guest wording; swiping or the keyboard cannot reach the app behind it (VoiceOver reads only the gate).
2. [ ] Signed in, then Airplane mode and force-quit and relaunch: straight to home (no sign-in prompt). Start a match, score a try + conversion, a yellow card, half time, full time: History shows it; the share sheet opens with the score.
3. [ ] Fresh install with Airplane mode: Create account explains that a connection is needed; nothing is lost; reconnect and it works.
4. [ ] Force-quit during the match and after full time: the match is restored / in History.
5. [ ] Pre-release leftovers (only if you have a dev build with an unsaved match): after signing in you are asked "Save your unsaved match?"; Not now leaves an *Unsaved match* card on home; Save puts it in History; Discard asks first.
**Registration / sign-in with a waiting match**
7. [ ] With an unsaved match held: the gate says it is safe on this phone; register; open the confirmation e-mail and return; you are asked to save it; Save puts it in History and the card disappears.
8. [ ] Repeat with: wrong password, existing e-mail, no signal — the match is never lost.
9. [ ] Signing in to an existing account offers the held match to *that* account only.
**Shared phone / upgrade**
10. [ ] Account A creates a team; sign out; account B signs in: B sees none of A's data; sign out; A signs in: everything is back.
11. [ ] Upgrade over the App Store build while **signed in**: straight to home, teams/history intact, no questions. Upgrade as a former **no-account** user: the gate; after signing in you are asked "Add saved data to this account?"; Yes → everything appears.
**Cloud backup (only after the migration is applied and syncAvailable is true; two devices)**
12. [ ] Backup consent appears once after sign-in; decline → nothing uploaded; Settings can turn it on.
13. [ ] Turn on (names ticked): status says *Backed up just now*; second phone: sign in, turn on → teams, squads, history, settings appear.
14. [ ] Airplane mode: add a team → status shows "Waiting for a connection · 1 change waiting"; reconnect → *Backed up*.
15. [ ] During a live match no backup activity occurs (watch Settings status afterwards); it catches up after full time.
16. [ ] Edit the same team on both phones while one is offline; reconnect: one version wins, **Settings shows "Your version of … was replaced"** with *Restore my version as a copy*.
17. [ ] Delete a team on phone 1; stale phone 2 (offline) edits it then reconnects: it does **not** come back; its version is archived.
18. [ ] Names off (shirt numbers only): the second phone shows numbers without names.
19. [ ] *Delete my cloud data* on phone 1: phone 2 says the backup was deleted from another device and does **not** re-upload until you turn it on.
20. [ ] Delete account: the cloud data is erased first; the app returns to the registration gate; data kept on the phone is offered to the next account.

## K. Clubs, default team and team sheets (iPhone; Sprint 2)
1. [ ] Create a team: type a club (suggestions appear from your own teams; with signal also from the club list — if the club list stays empty that is the known index issue in `TEAM_MANAGEMENT.md`), tick Default team, fill 1–15 and 16–23, name the sheet, Save.
2. [ ] Home shows "Start match with <team>" with the sheet name; one tap opens setup with the team and sheet already chosen; type only the opponent and Start.
3. [ ] Play a match; next time the same sheet is offered. Make a second sheet (*Save as new sheet*); the one used last is offered first; change it per match from the Team sheet picker.
4. [ ] Previous opponents appear as chips in setup; tap one; a saved team opponent brings its own sheet.
5. [ ] Airplane mode + force-quit: teams, clubs, sheets, default and suggestions still work; no error messages.
6. [ ] Edit a sheet after a match: open that match in History — its players are unchanged. Delete the sheet: history unchanged.
7. [ ] Import your REAL team sheets (PDF, Word, text; e.g. your club's usual format): review screen lists the players; fix/untick; Add; Save. Note any sheet that does not parse and send it to me (the file layout, not player names, is what matters).
8. [ ] Two accounts on one phone: the second sees none of the first's clubs, teams, sheets, default or opponents.
9. [ ] Upgrade over the App Store build: your existing teams appear unchanged, the only team is the default, its squad loads as "Saved squad".
10. [ ] Delete account: *Export a backup file first* works (file in Files/Share); by default everything of that account is erased from the phone; register again → the app starts empty.
11. [ ] VoiceOver: sheet list buttons read "Load sheet X / Duplicate sheet X / Delete sheet X"; the import review rows announce shirt number and name.

## L. Six-digit verification (iPhone; needs the Confirm sign-up e-mail template updated — `SUPABASE_DASHBOARD_AUTH_SETUP.md` §4)
1. [ ] Register with a real inbox: the code screen appears with the keyboard up and the cursor in the code box; the e-mail contains a 6-digit code.
2. [ ] On the phone, the iOS keyboard offers the code above the keys (**From Messages/Mail/Gmail**); tap it → the app signs in by itself and opens home. (Autofill from Gmail depends on iOS recognising the e-mail; if it does not, type or paste the digits.)
3. [ ] Wrong code → message; Send a new code (after the countdown) → the old code is rejected, the new one works.
4. [ ] Read the e-mail on a different device (laptop/other phone), type the code on the phone: works.
5. [ ] Close the app after registering, reopen: Sign in → "I have a verification code" → e-mail + code works.
6. [ ] The e-mail link still works on the same phone (and if Gmail says "couldn't be opened", the code is the way in).
7. [ ] Forgot password: goes to the reset-code screen; code + new password signs you in; unknown address shows the same message.
