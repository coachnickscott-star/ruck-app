# Final iPhone acceptance — 1.0.1 (do on a real iPhone from TestFlight; ~45 min)
Cloud backup is **OFF** in this build, so `MANUAL_TEST_CHECKLIST.md` §J items 12–20 are *not* part of tonight's gate. Items below are pass/fail; any FAIL = do not submit.
Reference detail: §A–J of `MANUAL_TEST_CHECKLIST.md`.

## Gate 1 — data safety (first)
1. [ ] JSON backup exported from the live App Store build; Finder backup taken.
2. [ ] Install the TestFlight build **over** the live app. Signed-in user: straight to home, all teams/matches/settings present. (A former no-account user: Quick Match home + “Saved data found on this phone”; sign in → “Add saved data to this account?” → Yes → everything appears.)

## Gate 2 — Quick Match (no account; sign out first or fresh install)
3. [ ] App opens on home with no sign-in wall; only Quick Match features visible.
4. [ ] Airplane mode: match, try+conversion, penalty goal, yellow card (timer pauses with the clock), half time, full time, share sheet shows the score.
5. [ ] Full time shows exactly four choices: create account & save · sign in & save · share · continue without saving.
6. [ ] Force-quit mid-match → recovered; after full time → “Unsaved match” still there; History empty.
7. [ ] “Continue without saving” asks to confirm; starting another match while one is unsaved asks first; repeated matches always possible.

## Gate 3 — Touchline (free account)
8. [ ] Create account with a **real, non-team e-mail**: confirmation e-mail arrives; tap link → app opens signed in; the waiting match is saved to History.
9. [ ] Wrong password / existing e-mail / no signal: the waiting match is never lost.
10. [ ] Sign out; sign in again; second account on the same phone sees none of the first account's teams/history; first account gets everything back.
11. [ ] Airplane mode + kill app: opens straight to home (signed-in user), history/teams usable.
12. [ ] Create team + squad, play and finish a match, History shows it, edit an event (score/timeline agree), export JSON → Files, delete a team, import → returns.
13. [ ] Forgot password: e-mail → link opens new-password screen (or enter the code).
14. [ ] Delete account (throw-away) → sign-in then fails.

## Gate 4 — match-day
15. [ ] Yellow card with alerts enabled (explanation first, then iOS prompt): lock phone → notification at expiry; pause cancels it, resume reschedules.
16. [ ] Screen stays awake during a match; haptics subtle and switch off in Settings.
17. [ ] One-handed on the smallest phone you own: Pause, Undo, scoring all reachable; dark mode; Dynamic Type large; VoiceOver reads the scoring screen.

## Gate 5 — release hygiene
18. [ ] No ATT prompt; no adverts; Settings → version shows 1.0.1.
19. [ ] Privacy policy URL in App Store Connect opens the new policy.
