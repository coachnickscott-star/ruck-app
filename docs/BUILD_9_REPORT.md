# RugbyCoach.AI 1.0.2 Build 9: final match-day refinement

Baseline: Build 8 (`d66bcac`), pushed to `feature/free-tier-match-day-ux` before any Build 9 work (fast-forward, nothing overwritten).

## Changes
1. **Tappable clock.** "Adjust clock" removed. The large clock is a button (`#clockTap`) that opens the existing prefilled dialog; subtle pressed state; VoiceOver: "Match clock 12:34" + hint "Double tap to adjust the match time". Disabled before kick-off, at half time and full time. Opening the dialog never pauses.
   Integrity fix (engine): a clock correction now shifts the start of any *pending* conversion by the same amount, so correcting the clock can neither expire nor extend the 60 s window. Yellow cards still follow playing time (unchanged, by design).
2. **One "+ Goal" button per team** under Try. It awards nothing; it opens a compact panel (Penalty goal +3 / Drop goal +3 / Return to match, Escape also cancels). On selection the points are recorded with the minute of the first "+ Goal" tap, then the existing kicker workflow runs. Penalty goal: designated kickers first (single designated kicker auto-assigned, as before). Drop goal: full squad, never auto-assigned. Opposition: two taps, no kicker unless "Record opposition players" is on. `pengoal` / `dropgoal` remain separate event types everywhere. Double taps cannot score twice (panel guard + cleared state before recording).
3. **Timeline "Edit".** "Log missed score" and "Review scores" removed from the match screen. `Edit` in the Timeline header opens a sheet: Add missed event / Review scores / Cancel. A numeric indicator `(n)` appears beside Edit only when unfinished scores exist. Outstanding strip, row tapping and Undo are unchanged.

No schema, storage-format or infrastructure changes.

## Vertical space (identical scenario: 2 tries, 1 yellow card; same viewport)
| Viewport | Scoreboard | Timeline top | Page height |
|---|---|---|---|
| 375×667 | 289 → 239 px | 701 → 559 px (−142) | 1082 → 940 |
| 390×844 | 316 → 266 px | 818 → 672 px (−146) | 1199 → 1053 |
| 430×932 | 316 → 266 px | 818 → 672 px (−146) | 1199 → 1053 |

Screenshots: `docs/screenshots/build9/before` (Build 8) and `.../after` (Build 9), light + dark; flow shots in `docs/screenshots/build9/*.png`.

## Version
`MARKETING_VERSION 1.0.2`, `CURRENT_PROJECT_VERSION 9` for the app and the Touchline (Live Activity) extension; verified in the built app and its `PlugIns/Touchline.appex`. App Store Connect could not be queried: confirm 9 is above the latest uploaded build before upload.
