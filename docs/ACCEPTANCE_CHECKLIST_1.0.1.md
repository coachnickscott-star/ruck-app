# Final iPhone acceptance — 1.0.1 (do on a real iPhone from TestFlight; ~45 min)
Cloud backup is **OFF** in this build, so `MANUAL_TEST_CHECKLIST.md` §J items 12–20 are *not* part of tonight's gate. Items below are pass/fail; any FAIL = do not submit.
Reference detail: §A–J of `MANUAL_TEST_CHECKLIST.md`.

## Gate 1 — data safety (first)
1. [ ] JSON backup exported from the live App Store build; Finder backup taken.
2. [ ] Install the TestFlight build **over** the live app. Signed-in user: straight to home, all teams/matches/settings present. (A former no-account user: the registration gate; sign in → “Add saved data to this account?” → Yes → everything appears.)

## Gate 2 — account gate and offline (fresh install, or sign out first)
3. [ ] App opens on the registration / sign-in gate. There is no skip, no “Not now”, no guest wording; the app behind it cannot be reached.
4. [ ] Signed in, Airplane mode, force-quit, relaunch: straight to home with no prompt. Match, try+conversion, penalty goal, yellow card (timer pauses with the clock), half time, full time, share sheet shows the score; History shows the match.
5. [ ] Full time shows Share, View Stats, View Timeline and New Match only (no “save to account” prompts).
6. [ ] Force-quit mid-match → recovered; after full time → it is already in History.
7. [ ] Fresh install in Airplane mode: Create account explains a connection is needed; reconnect → works.

## Gate 3 — registration and accounts
8. [ ] Create account with a **real, non-team e-mail**: confirmation e-mail arrives; tap link → app opens signed in.
9. [ ] Wrong password / existing e-mail / no signal: a clear message each time; nothing is lost.
10. [ ] Sign out; sign in again; second account on the same phone sees none of the first account's teams/history; first account gets everything back.
11. [ ] Airplane mode + kill app: opens straight to home (signed-in user), history/teams usable.
12. [ ] Create team + squad, play and finish a match, History shows it, edit an event (score/timeline agree), export JSON → Files, delete a team, import → returns.
13. [ ] Forgot password: e-mail → link opens new-password screen (or enter the code).
14. [ ] Delete account (throw-away) → returns to the registration gate; signing in then fails.

## Gate 4 — match-day
15. [ ] Yellow card with alerts enabled (explanation first, then iOS prompt): lock phone → notification at expiry; pause cancels it, resume reschedules.
16. [ ] Screen stays awake during a match; haptics subtle and switch off in Settings.
17. [ ] One-handed on the smallest phone you own: Pause, Undo, scoring all reachable; dark mode; Dynamic Type large; VoiceOver reads the scoring screen.

## Gate 5 — release hygiene
18. [ ] No ATT prompt; no adverts; Settings → version shows 1.0.1.
19. [ ] Privacy policy URL in App Store Connect opens the new policy.
