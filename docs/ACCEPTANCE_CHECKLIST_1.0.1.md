# Final iPhone acceptance — 1.0.1 (do on a real iPhone from TestFlight; ~45 min)
Target: release 1.0.1 with optional free cloud backup available, off by default. Production migration was applied and verified 18 Dec 2026 (14/14 checks; unchanged account count, two new empty tables); source flag remains OFF until release approval. A local, uncommitted backup-enabled debug build is approved for test-only use. For the intended release candidate all six gates below are required. Items below are pass/fail; any FAIL = do not submit.
Reference detail: §A–J of `MANUAL_TEST_CHECKLIST.md`.

## Verified on production (owner, manual, 18 Dec 2026)
Recorded from the owner's report; I did not perform or observe these.
| Result | What | Checklist items |
|---|---|---|
| ✔ PASS | Registration and **six-digit e-mail verification** against the production project | 8 |
| ✔ PASS | **SMTP delivery** (production custom SMTP) | 8, 13 |
| ✔ PASS | **Password recovery** | 13 |
| ✔ PASS | **In-app account deletion**; the deleted account is absent from Supabase → Authentication → Users (so the `delete-user` function works) | 14 |
Not yet covered by that run (still to tick below): wrong-password / existing-e-mail / no-signal messages (9), second account on one phone (10), airplane-mode and match items (4–7, 11–12, 15–17), upgrade-over-live-app (1–2), release hygiene (18–19). Also still unverified: that deleting an account removes its **cloud backup rows** in production — this can only be tested after the migration is applied (production plan §4.5); it is proven locally (cascade, post-flight row 11).

## Gate 1 — data safety (first)
1. [ ] JSON backup exported from the live App Store build; Finder backup taken.
2. [ ] Install the TestFlight build **over** the live app. Signed-in user: straight to home, all teams/matches/settings present. (A former no-account user: the registration gate; sign in → “Add saved data to this account?” → Yes → everything appears.)

## Gate 2 — account gate and offline (fresh install, or sign out first)
3. [ ] App opens on the registration / sign-in gate. There is no skip, no “Not now”, no guest wording; the app behind it cannot be reached.
4. [ ] Signed in, Airplane mode, force-quit, relaunch: straight to home with no prompt. Match, try+conversion, penalty goal, yellow card (timer pauses with the clock), half time, full time, share sheet shows the score; History shows the match.
5. [ ] Full time shows Share, View Stats, View Timeline and **Home** only (no “save to account” prompts); Home shows the match in Recent Matches and “Start a match” still works from there.
6. [ ] Force-quit mid-match → recovered; after full time → it is already in History.
7. [ ] Fresh install in Airplane mode: Create account explains a connection is needed; reconnect → works.

## Gate 3 — registration and accounts
8. [x] *(owner-verified on production)* Create account with a **real, non-team e-mail**: the e-mail arrives with a **six-digit code**; type it → signed in (the link is only an alternative).
9. [ ] Wrong password / existing e-mail / no signal: a clear message each time; nothing is lost.
10. [ ] Sign out; sign in again; second account on the same phone sees none of the first account's teams/history; first account gets everything back.
11. [ ] Airplane mode + kill app: opens straight to home (signed-in user), history/teams usable.
12. [ ] Create team + squad, play and finish a match, History shows it, edit an event (score/timeline agree), export JSON → Files, delete a team, import → returns.
13. [x] *(owner-verified on production)* Forgot password: e-mail with a six-digit code → enter code + new password → signed in; old password refused.
14. [x] *(owner-verified on production)* Delete account (throw-away) → returns to the registration gate; signing in then fails; the user is gone from Authentication → Users.

## Gate 4 — match-day
15. [ ] Yellow card with alerts enabled (explanation first, then iOS prompt): lock phone → notification at expiry; pause cancels it, resume reschedules.
16. [ ] Screen stays awake during a match; haptics subtle and switch off in Settings.
17. [ ] One-handed on the smallest phone you own: Pause, Undo, scoring all reachable; dark mode; Dynamic Type large; VoiceOver reads the scoring screen.

## Gate 5 — release hygiene
18. [ ] No ATT prompt; no adverts; Settings → version shows 1.0.1.
19. [ ] Privacy policy URL in App Store Connect opens the new policy.

## Gate 6 — required for the intended backup-enabled 1.0.1 (`syncAvailable: true`)
Prerequisite: owner has approved `CLOUD_BACKUP_PRODUCTION_PLAN.md` §8 and the migration has been applied and post-flight checked (§4). Use two throw-away accounts and two phones (or phone + simulator). Do not turn backup on for a real coaching account until isolated synthetic-data tests pass.
20. [ ] Settings → Cloud backup → turn on: consent dialog shows, “Also back up player names” is **unticked** by default; after “Back up”, status says Backed up.
21. [ ] Second phone, same account: turn backup on → teams, club, default team, team sheets and match history appear. Dedicated player-name fields restore only if name backup was opted into on the originating phone; do not put names in free-text team/sheet labels.
22. [ ] Airplane mode: edit a team; reconnect → it reaches the second phone.
23. [ ] Account B on a third install never sees account A's data.
24. [ ] Settings → Delete my cloud data → cloud emptied, local data kept, the second phone stops and asks (does not silently re-upload).
25. [ ] Delete account (throw-away that still has a nonempty backup; recreate a fictional team after item 24 if needed) → in Supabase no rows remain for that UUID in either **sync_records** or **sync_state**, and the account is gone from Authentication → Users.
26. [ ] Existing production account (yours): sign in on the upgraded build → all pre-existing teams and matches present before and after enabling backup.
27. [ ] Privacy policy URL shows the cloud-backup policy and the App Privacy label includes User Content (see `APP_STORE_SUBMISSION_PACK_1.0.1.md`).
28. [ ] Import a real club PDF/Word team sheet; verify review screen and correct starting XV/substitutes, then load and reuse the saved sheet for a second match (manual checklist §K).
29. [ ] Confirm the existing blue kickoff halo stops on play; Undo icon and clock status are correct; Full Time buttons have spacing and Home saves the match exactly once.
30. [ ] Fresh install, backup names off: verify names do not restore from cloud, while shirt numbers and team sheets do. Test turning names on and off again using fictional names only.

## Test-only production debug build (before TestFlight)

- On the Mac, fast-forward `feature/reliability-optimisation` only if clean. Keep current simulator data: no uninstall, simulator erase, or local data reset. Export existing test data before switching accounts if needed.
- Install with `npm ci`; run `npm run check`, `npm test` and `npm run test:e2e` against mocks/local Supabase only. The hosted smoke script deliberately refuses production. Record skipped tests separately.
- Locally change **only** `www/js/online.js` from `syncAvailable: false` to `syncAvailable: true` and review the one-line diff. Run `npm run ios:sim:build` (ad-hoc signed and verified; **never build with code signing off: the Keychain then refuses every write, -34018, and sign-in cannot persist** — `NATIVE_AUTH_PERSISTENCE.md`), install the printed `.app` over the existing app with `xcrun simctl install` and launch. Confirm backup settings are visible only after sign-in and that consent remains off by default. Don't commit/push the flag, archive for distribution, or submit. The real-iPhone test is separate.
- Use two distinct new disposable accounts (e.g. fresh Gmail aliases), never a real club squad. Sign in with account A, create fictional club/team, a sheet with synthetic player names, and a completed match. Complete Gate 6 steps 20–23 and 30 before deletion. For a genuinely fresh second install use a separate simulator or phone; do not erase the existing simulator.
- Then test cloud-data deletion with a stale second device, verify local records remain and the stale device does not silently upload. For account deletion verify a fresh nonempty backup first. Filter any dashboard check to the exact test UUID, never inspect unrelated users' records. Counts-only SQL (replace placeholder with the UUID copied from Auth → Users **before deleting**):
  ```sql
  select
    (select count(*) from auth.users where id = '<TEST_UUID>'::uuid) as auth_rows,
    (select count(*) from public.sync_records where user_id = '<TEST_UUID>'::uuid) as backup_rows,
    (select count(*) from public.sync_state where user_id = '<TEST_UUID>'::uuid) as state_rows;
  ```
  Before deleting account expect auth_rows=1, backup_rows>0, state_rows=1; after in-app deletion expect 0/0/0. Never run destructive SQL for these tests. Clean up disposable accounts in-app after recording evidence, leave all other accounts untouched.
- Record pass/fail for each check, native runtime and build commit, without publishing actual email addresses, account UUIDs, player data, or credentials. If any failure, stop and report it. Restore the local flag/source and resync after debug testing unless owner specifically asks to retain it; a release-candidate flag change and TestFlight upload require separate approval.
