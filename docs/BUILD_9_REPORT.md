# RugbyCoach.AI 1.0.2 Build 9: final free-tier match-day pass

Baseline: `fec7fa1` (reviewed Build 9 interim). Work is on `feature/free-tier-match-day-ux`; nothing merged, nothing uploaded.

## Requirement check
1. **Layout** – Back/title/Share, clock+half, HT/Play/YC, scoreboard, yellow cards, scoring buttons or panel, outstanding strip, Timeline with Edit/Latest. Permanent Log missed score / Review scores / Undo last event removed with their containers.
2. **Clock** – tap to adjust; unchanged guards; pending conversions unaffected by corrections.
3. **Buttons** – exactly **+5** (blue) and **+3** (grey) per team, identical for both; labelled for VoiceOver.
4. **+5 flow** – five points at once, original timestamp, 60 s countdown, scorer → conversion → kicker (only if needed) → back to the match; inline, scoreboard visible; rapid taps cannot double-score.
5. **Scorer picker** – number-only five-column grid 1–23, Other, Unknown (once); starters/replacements differ subtly; one tap, no confirmation; ≥ 44 pt; fits an iPhone SE; name+number shown on the conversion step; scorer can be corrected without restarting.
6. **Opposition** – identical workflow, setting retired, default grid without a team sheet, numbers stored independent of names, shown in timeline/history/stats/share, preserved through reload and backup (backup with names off strips names only). No player profiles created.
7. **Penalty try** – one 7-point event from the scorer step for either team; no conversion/reminders; undo reverses it.
8. **+3** – chooser; nothing awarded until the type is chosen; first-tap time kept; designated/auto/changed kicker for penalty goals (Kicker link beside Undo score); drop goal full squad, never auto; Unknown and Return; separate event types.
9. **Conversion** – unchanged 60 s playing-time countdown, pause with the clock, never restarts, expiry never auto-misses.
10. **Interruptions** – unchanged: lock, calls, background, force-quit, offline; deferred panels never reopen; Unknown never reminded.
11. **Duplicate controls** – removed; only the temporary 8 s *Undo score* notice remains during live play and it no longer covers controls.
12. **Timeline Edit** – Add missed score / Review scores / Undo last event · <event> / Cancel; count only when non-zero.
13. **Live Activity / lock screen** – native code untouched; lock-screen tries for either team now queue the scorer step like the app; stale/duplicate protection tests unchanged and passing.
14. **Protected** – auth, backup, offline, teams, sheets, kickers, history, cards, half time, reports, sharing, accessibility, dark mode all covered by the existing suites (all passing).

## Vertical space (identical scenario: 2 tries + 1 yellow card; same viewports; light)
| Viewport | Build 8 timeline top | Build 9 final | Recovered | Timeline visible without scrolling |
|---|---|---|---|---|
| 375×667 | 701 px | 503 px | **198 px** | 0 → 95 px |
| 390×844 | 818 px | 592 px | **226 px** | 0 → 183 px |
| 430×932 | 818 px | 592 px | **226 px** | 45 → 220 px |

Comparison images: `docs/screenshots/final/compare/` (Build 8 vs Build 9). The ten review screenshots at three sizes, light and dark: `docs/screenshots/final/` (`01-normal-match-screen` … `10-yellow-card-with-scoring`).

## Tap counts
See `docs/MATCH_DAY_1.0.2.md` and `docs/screenshots/final/tap-counts.json`. Home converted try with a single designated kicker: **3**. Penalty try: **2**. Home penalty goal (designated kicker): **2**. Opposition try fully numbered: **4**.

## Release
Marketing version 1.0.2, build **9** kept (assumed not yet uploaded; confirm in App Store Connect). App and Touchline extension both read 1.0.2 (9). Capacitor synced. Details in the delivery report.
