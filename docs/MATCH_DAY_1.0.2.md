# RugbyCoach.AI 1.0.2 · build 6

This is the free feature cut-off. Keep release testing, accessibility and fixes in scope. Set-piece analysis and other paid features belong on a later branch.

## Team names

Use one team name. Existing club metadata survives an edit or restore. Search prioritises saved teams, previous opponents and both sides of the signed-in coach's imported fixtures. Cached and online directory names are fallbacks. League aliases such as Windsor II, Windsor RFC 2nd XV and Windsor 2 share a search key. Records, IDs, player lists and historical names remain separate. A typed team never creates a public entry.

The [RFU fixture sync guide](https://help.rfu.com/support/solutions/articles/103000372756-sync-your-team-s-fixtures-to-your-calendar-with-ecal) describes team-specific subscriptions. The app reads supported ICS files or feeds with a home v away summary. It does not read the iPhone calendar or synchronise directly with eCal. For national coverage, seek an authorised league feed with stable team IDs. Keep name corrections as moderated suggestions, with aliases and an audit trail. No public writes or directory migration in this build.

## iPhone release checks

Use the App scheme in ios/App/App.xcodeproj. Run npm ci and npx cap sync ios in a development checkout. Assign the same signing team to App and Touchline. Check the extension has its own bundle identifier ai.rugbycoach.app.Touchline and is embedded in the app. Verify both targets report 1.0.2 (6). Use a signed simulator build for Keychain tests, followed by a physical device. No App Group or push credentials are used. MatchTap is a LiveActivityIntent running in the containing app. The widget targets iOS 17 and later. The in-app flow remains available on older devices.

1. Upgrade a development install with saved teams, a default sheet and a finished match. Confirm the team and sheet IDs survive. Type a team absent from the directory. Import a calendar with numbered opponents. Repeat search offline.
2. Start a match. Tap + Try and immediately lock the screen. Confirm the score advances by five exactly once. Record a successful conversion after authentication. Return to the app, verify seven points, add a scorer, then reopen the match. Repeat with the other team and a missed kick.
3. Start from a locked phone with no event recorded. Authenticate and use the Live Activity for both actions while the app is suspended. Confirm the timeline retains the minute of the tap and no duplicate on repeated foregrounding. Check Dynamic Island, time up and down, pause, yellow-card expiry, half-time, resumed play and full time. Verify ending or discarding removes the activity.
4. With haptics on, check a pulse every ten seconds of foreground play for a pending kick. Confirm a missing scorer alone is silent. Enable locked reminders in Settings. Verify the 10, 20, 30, 40, 50 and 60 second requests, cancellation after resolution, and behaviour when permission is refused or Focus is enabled. iOS controls delivery and vibration.
5. Enter a missed converted try five minutes back. Undo it without losing later events. Check a correction at the break and after full time, then reopen History. Confirm one match, chronological order and the corrected score.
6. Test with poor reception and no connectivity, app termination and recovery, an interrupted save and a different signed-in account. Verify a Lock Screen tap cannot land on another match. Repeat on a small iPhone with VoiceOver and check all scoring and undo controls are reachable.

Build 6: scoring controls sit directly below each team in try, penalty goal, drop goal order. A try saves five points and opens the scorer sheet; penalty try replaces that event with seven points and requires no kick. Scorer selection advances to the conversion result, then kicker. The result is saved before the kicker is chosen. The 60-second wall-clock countdown starts at the original try, does not restart while paused or after locking, and never changes the score on expiry. Foreground reminders request a sustained 500 ms vibration every ten seconds within that window. Physical device confirmation is required for pulse strength and locked delivery.
