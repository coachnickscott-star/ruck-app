# RugbyCoach.AI 1.0.2 · build 9 — match-day scoring

This is the final free-tier usability release. Set-piece analysis, AI, payments and other Pro features are out of scope and live on later branches.
Design rule: *the coach should never miss the next phase of play because they are recording the previous one.*

## What a coach sees (build 9)

* **Normal screen** — both teams side by side, identical: a blue **+5** (try) and, beneath it, a grey **+3** (penalty goal or drop goal). No other scoring buttons, icons or captions. VoiceOver reads "Windsor: add 5 points, try" / "Windsor: add 3 points, penalty goal or drop goal".
* **Match clock** — tap the big clock to correct it (prefilled minutes and seconds, Save / Cancel). Opening the editor never pauses, restarts or resets anything; it is unavailable before kick-off, at half time and at full time. A correction shifts any *pending* conversion by the same amount, so it can neither expire nor extend its 60-second window. Yellow cards follow playing time, as before.
* **Scoring never covers the scoreboard.** +5 replaces the scoring buttons with an inline panel; team names, score, clock, half and yellow-card timers stay on screen (the clock card collapses to one row). No full-screen overlay is used for scoring.
* **+5 (try)** → five points are saved and shown at once → **Who scored?** → **conversion** → **kicker** only if one is still missing → back to the normal screen. The coach never needs Review scores for an ordinary sequence.
* **Who scored? / Who kicked it?** — the same picker for both teams: shirt numbers only, five columns (1–5 … 21, 22, 23, **Other**, **Unknown**). 16–23 (replacements) have an outlined look; designated kickers have a blue outline; one tap selects, there is no confirmation. *Other* takes any shirt number 1–99. *Unknown* is a complete answer and is never reminded about. *Penalty try +7* and *Return to match* sit above the grid. With a team sheet the name is attached automatically (VoiceOver reads it; the conversion step shows "Try · #14 George M · Change"); without one only the number is stored. No player profiles are ever created or edited by recording a number.
* **Opposition = home.** The "Record opposition players" setting is retired. Opposition tries ask for the scorer, conversion and kicker exactly like the home team, with the default 1–23 grid when there is no team sheet. Old matches are untouched: an old opposition try without a scorer is not "incomplete".
* **Single designated kicker** is pre-selected ("Kicker: Ann Kick · Change"). Several designated kickers appear as chips; none selected → the result is saved first and the kicker is asked afterwards.
* **Penalty try** *replaces* the 5-point try with one 7-point event (scorer step, either team). No conversion, no reminders, never 5 + 7. Undo reverses all of it.
* **+3** opens a chooser (*Penalty goal +3*, *Drop goal +3*, *Return to match*). Nothing is awarded until the type is chosen; the event keeps the time of the **+3** tap. Penalty goal: a single designated kicker is assigned automatically; otherwise the kicker grid opens (designated kickers outlined). Drop goal: never auto-assigned, full squad. Either: *Unknown* or *Return to match*. A **Kicker** link beside *Undo score* changes an automatically assigned kicker. Penalty goals and drop goals remain separate event types in the timeline, stats, history, reports and exports.
* **Return to match** sets a step aside *deliberately*. It stays in a compact outstanding strip, e.g. **Windsor · Conversion · 34s**, and is **never reopened by itself**. Several outstanding events are listed separately (three shown, then "+N more · Review scores").
* **Undo** — the only undo visible during live play is the temporary **Undo score** notice (≈ 8 s). It reverses the whole sequence it names. While a scoring panel is open it shrinks so it never covers the number grid, and it steps aside while a sheet is open. The permanent "Undo last event" strip is gone: it lives in **Timeline ▸ Edit** and names the event it will reverse.
* **Timeline ▸ Edit** (blue text beside *Latest*) opens a sheet: **Add missed score**, **Review scores**, **Undo last event · <event>**, **Cancel**. A count such as *Edit (2)* appears only while unfinished scores exist. Tapping a timeline row still edits or deletes that event.

### Measured interaction counts (automated, `e2e/final-review.spec.js`)

| Action | Taps |
|---|---|
| +5 → scorer → *Successful* (single designated kicker) | **3** |
| +5 → *Unknown* → *No attempt* (either team) | **3** |
| Opposition +5 → scorer number → *Successful* → kicker number | **4** |
| Penalty try (either team) | **2** |
| Home +3 → Penalty goal (single designated kicker) | **2** |
| Home +3 → Drop goal → kicker number | **3** |
| Opposition +3 → Penalty goal → Unknown kicker | **3** (points are in after 2) |
| Timeline ▸ Edit ▸ Undo last event | **2** |

## Interruption recovery

Every step is derived from fields saved on the scoring event (`scorerStepPending`, `conv`, `kickerPending`, `scorerUnknown`, `kickerUnknown`, `deferred`), written on every change. Locking the phone, a call, switching app, a force-quit or losing connectivity cannot lose progress. On return (`visibilitychange`, relaunch, Lock Screen tap) the newest unfinished score that was **not** deliberately set aside reopens at the step it stopped on, keeping its original timestamp and conversion deadline. Explicit *Unknown* answers are recorded as unknown and are complete. Older builds' records are read unchanged (no migration).

## The conversion countdown — World Rugby Law 8.8(c)

Verified on 22 Dec 2026 against World Rugby Passport, Law 8: *"Takes the kick within **60 seconds (playing time)** from the time the try was awarded, even if the ball rolls over and has to be placed again."* The page labels clause 8.8(c) a **Global Law Trial**, so competitions may differ (a 30-second wording exists only in a variation page; this is not applied). The window is the single constant `CONV_WINDOW_MS` in `www/js/engine.js`.

* Measured in **playing time** from the moment the try is recorded: it pauses with the match clock, resumes with the right remaining time, and a ten-minute pause costs nothing.
* It is derived (`try.played + 60 s − playing time`), so it survives lock, backgrounding, relaunch and half-time, and **never restarts** between steps.
* A try entered later is measured from its own minute, so a retrospective try already outside the window shows "Conversion time elapsed" rather than a fresh minute.
* Display `01:00 → 00:00`; ≤ 20 s amber, ≤ 10 s red and larger, 0 = **"Conversion time elapsed"**. Never automatically marks a miss and never changes the score. The clock is an aid, not an officiating decision.

## Haptics and reminders

| When (playing time since the try) | Foreground haptic | Locked / background notification |
|---|---|---|
| Try recorded | short confirmation | – |
| 20 s | strong single pulse | "Conversion · 40s left" |
| 40 s | double pulse | "Conversion · 20s left" |
| 55 s | urgent: three pulses | "Conversion · 5s left" |
| 60 s | final sustained 500 ms | "Conversion time elapsed" |

* Foreground haptics use the app's own **Core Haptics** engine (`Touchline.haptic`): one long-lived engine, real continuous events, system-vibration fallback on hardware without a haptic engine. (Capacitor's `Haptics.vibrate(duration)` builds a new engine on every call and falls back to a fixed system buzz that ignores the duration.)
* Reminders count **playing time**: nothing fires while paused. They are cancelled the moment the result is recorded. Setting a try aside is *not* silent (its conversion is still open), but a **missing scorer alone is always silent**. They are suppressed for 6 s after the coach last touched the scorer step. A reminder more than 2 s late (phone was locked) is dropped, never replayed as a burst.
* The earlier every-10-seconds pattern is kept for A/B testing without a Settings option: set `window.__RC_REMINDER = 'every10'` (or `settings.reminderPattern = 'every10'`) before starting a match.
* Respects Settings ▸ **Haptic feedback** and ▸ **Conversion reminders when locked**; yellow-card expiry keeps its own warning haptic and notification channel/ids (`7000000+`, "Yellow card over").
* No duplicates: in the foreground iOS shows no banner or sound for the app's local notifications (Capacitor's notification router), so only the haptic is felt.

### What iOS does NOT guarantee

* **Core Haptics and JavaScript do not run while the phone is locked or the app is backgrounded.** Locked reminders are ordinary local notifications; iOS decides the sound/vibration. Custom vibration *patterns* are **not** available on the Lock Screen.
* Silent mode, **Focus** modes, notification summary, disabled notifications, and Settings ▸ Sounds & Haptics ▸ **System Haptics** off can all suppress them. Time Sensitive delivery needs an entitlement this app does not have.
* A Lock Screen notification can be delayed by iOS under Low Power Mode.
* **None of the pulse strengths has been verified on a physical iPhone by automated tests.** See the device checklist below.

## Live Activity and Dynamic Island

* Lock Screen: team names (scale down for long names), score, half + match clock, active yellow card ("YC #3 · 04:32 +1" when several), and **+ Try** for each team.
* While a conversion is open the panel switches to "**Windsor conversion · 00:38**" with **Successful · Missed · Later**. The countdown and the match clock are drawn by iOS (`Text(timerInterval:)`), so the app does not update the activity every second. While the match is paused the deadline is not offered, so nothing counts down.
* Dynamic Island compact trailing shows the remaining conversion time (not "Kick?"); minimal shows it too.
* The app sends only *open, not set-aside* conversions that still have playing time left, each with its own id. A Lock Screen tap names **one** try by id, so it can never affect another try; a tap for a try already resolved in the app changes nothing and is acknowledged (never replayed). An expired or "Later" conversion no longer blocks the next score. A double tap on **+ Try** within 2 s is one try.
* Taps made while the app is suspended are queued natively and reconciled on foregrounding; a Lock Screen try reopens the scorer step when the app is next opened.
* The activity ends at full time, on discard, and when leaving the match. No names or account data are placed in the activity.
* Display limits: iOS timers show `0:38` (not zero-padded `00:38`); at expiry the activity cannot redraw itself, so the last frame reads `0:00` until the next update or **Later**.

## Accessibility

44 pt minimum for every control in the panel (axe + size scan at three iPhone sizes, light and dark); scoring buttons 56/48/44 pt; no horizontal scrolling; long names truncate; focus moves to the panel heading on each step and back to the **+ Try** button on close; **Escape** = Return to match; the heading is announced; no new animation (reduced-motion safe); the countdown is text as well as colour and a bar.

## iPhone release checks (physical device — not covered by automation)

Use the App scheme, 1.0.2 (9), both targets signed by the same team; extension bundle id `ai.rugbycoach.app.Touchline`.

1. **Upgrade** a device that has Build 4/6 with saved teams, a default sheet and history: everything is still there; an in-progress Build 6 match restores.
2. **Haptic feel** (the only way to judge it): start a match, + Try, *Return to match*, and hold the phone. Feel a single strong pulse at 20 s, a double at 40 s, three at 55 s and a long buzz at 60 s. Pause the clock: nothing. Compare with `__RC_REMINDER='every10'` if wanted. Repeat with System Haptics off, Silent mode on, and a Focus mode.
3. **Lock tests**: + Try then lock immediately; unlock — scorer step is open and the countdown is where it should be. Repeat after the scorer, after the result (before the kicker). Unlock after 90 s: "Conversion time elapsed", score unchanged.
4. **Live Activity**: lock the phone mid-match; tap + Try, then *Successful*; unlock; confirm 7 points once and the scorer step. Tap *Later*; confirm the app lists the conversion and the Lock Screen offers + Try again. Check the Dynamic Island countdown, a long team name, and three yellow cards. End the match: the activity disappears.
5. **Notifications**: with "Conversion reminders when locked" on, lock the phone after a try and note which arrive at 20/40/55/60 s and how they sound/vibrate. Deny permission: nothing is scheduled and nothing breaks.
6. **One-handed, outdoors, gloved or wet**: record a converted try in three taps; an opposition penalty goal in two plus a kicker number or Unknown; a penalty try in two; undo from the notice; correct a score from five minutes ago via Timeline ▸ Edit.
7. **Interruptions**: take a phone call mid-conversion; swipe the app away mid-scorer; airplane mode for a whole half.
8. **Sign-in, backup, deletion** behave as in 1.0.1 (see the acceptance checklist).


## Build 8 regression checks

* On the lock screen let the conversion reach zero. While the buttons are still displayed, try Successful, Missed and Later on separate tries. Each action should clear its own prompt. Only Successful adds two. If the activity has already refreshed, finish the outstanding kick in the app.
* Return after three minutes. No expired pulse should replay. The pending conversion is still editable.
* Record a penalty or drop goal without a designated kicker. Interrupt and relaunch to recover the picker. Return to match leaves an outstanding kicker. Unknown kicker clears it. Verify three points exactly once.
* Change the scorer from the conversion step. Confirm the points, selected kicker and countdown are preserved. Check the small-screen layout and both undo labels.


## Build 9 device checks

* **Number grid** on the smallest iPhone you own: all five rows (1–23, Other, Unknown) and *Return to match* are visible without scrolling, with a yellow card showing and the *Undo score* notice up. Tap with a wet or gloved thumb: neighbouring numbers should not be hit.
* **Opposition**: record an opposition try with *Other* (e.g. 31) as scorer and an *Unknown* kicker. Check the timeline, Match Stats, the History record and the Share text show "#31" / "Unknown", and that nothing appears in the outstanding strip.
* **Clock tap**: tap the clock while running and paused; Cancel and Save. Confirm play never pauses and a pending conversion countdown is unchanged. Check VoiceOver reads "Match clock … Double tap to adjust the match time".
* **+3**: Return to match leaves no points; choose Penalty goal and check the time is that of the first tap; change an automatic kicker with *Kicker* beside *Undo score*; check a drop goal is never given to the designated kicker.
* **Edit sheet**: *Undo score* notice is hidden while it is open; *Undo last event* names the event; the outstanding count matches the outstanding strip.
* **Upgrade** from Build 8 with an active match and saved history: nothing lost; the retired opposition setting simply disappears.
