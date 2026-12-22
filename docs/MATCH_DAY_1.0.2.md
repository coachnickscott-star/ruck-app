# RugbyCoach.AI 1.0.2 · build 8 — match-day scoring

This is the final free-tier usability release. Set-piece analysis, AI, payments and other Pro features are out of scope and live on later branches.
Design rule: *the coach should never miss the next phase of play because they are recording the previous one.*

## What a coach sees

* **Normal screen** — both teams side by side, symmetrical: **+ Try** (56 pt), **+ Penalty goal** (48 pt), **+ Drop goal** (44 pt, least prominent, outlined not filled).
* **Scoring never covers the scoreboard.** Tapping + Try replaces the scoring buttons with an inline panel. Team names, score, match clock, half and yellow-card timers stay on screen (the clock card collapses to one row). No full-screen overlay is used for scoring. (Yellow cards still use a sheet; they are not a score.)
* **Try** → five points are saved and shown at once → panel opens on **Who scored?** (shirts 1–23, saved names where known; *Penalty try +7*, *Unknown scorer*, *Return to match*) → **conversion** (team, countdown, kicker, *Successful +2*, *Missed*, *No attempt*, *Penalty try* for the opposition, *Return to match*) → **kicker** only if one is still missing.
* **Single designated kicker** is pre-selected ("Kicker: Ann Kick · Change"). Several designated kickers appear as chips; none selected → the result is saved first and the kicker is asked afterwards.
* **Penalty try** *replaces* the 5-point try with one 7-point event. No scorer, no conversion, no reminders, never 5 + 7. Undo reverses all of it.
* **Opposition** (default): try = 5 + conversion step only; successful +2; missed completes it; penalty goal / drop goal = **one tap, 3 points**. No opposition player or kicker is asked and omitting them is never "incomplete". Settings ▸ **Record opposition players** (default **off**) switches the full workflow on for both teams. Opposition details can still be edited later from the timeline.
* **Return to match** sets the step aside *deliberately*. It stays in a compact outstanding strip, e.g. **Windsor · Conversion · 34s**, one tap from finishing, and is **never reopened by itself**. Several outstanding events are listed separately (three shown, then "+N more · Review scores").
* **Temporary UNDO bar** (≈ 8 s): "Try recorded · Windsor +5 — UNDO SCORE". It reverses the **whole sequence** it names ("Windsor +7 · try + conversion") or the single event ("Penalty goal · Chinnor +3"). The permanent **Undo last event** button is separate and reverses **one** event; the timeline editor is unchanged.
* Review Scores is no longer part of ordinary scoring. It remains available.

### Measured interaction counts (automated, `e2e/match-day.spec.js`)

| Action | Taps |
|---|---|
| Home try → scorer → *Successful* (single designated kicker) | **3** |
| Home penalty try | **2** (+ Try, Penalty try) |
| Opposition penalty goal / drop goal | **1** |
| Record a try (score visible and saved) | **1** tap; the saved score updates before any further step |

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

Use the App scheme, 1.0.2 (8), both targets signed by the same team; extension bundle id `ai.rugbycoach.app.Touchline`.

1. **Upgrade** a device that has Build 4/6 with saved teams, a default sheet and history: everything is still there; an in-progress Build 6 match restores.
2. **Haptic feel** (the only way to judge it): start a match, + Try, *Return to match*, and hold the phone. Feel a single strong pulse at 20 s, a double at 40 s, three at 55 s and a long buzz at 60 s. Pause the clock: nothing. Compare with `__RC_REMINDER='every10'` if wanted. Repeat with System Haptics off, Silent mode on, and a Focus mode.
3. **Lock tests**: + Try then lock immediately; unlock — scorer step is open and the countdown is where it should be. Repeat after the scorer, after the result (before the kicker). Unlock after 90 s: "Conversion time elapsed", score unchanged.
4. **Live Activity**: lock the phone mid-match; tap + Try, then *Successful*; unlock; confirm 7 points once and the scorer step. Tap *Later*; confirm the app lists the conversion and the Lock Screen offers + Try again. Check the Dynamic Island countdown, a long team name, and three yellow cards. End the match: the activity disappears.
5. **Notifications**: with "Conversion reminders when locked" on, lock the phone after a try and note which arrive at 20/40/55/60 s and how they sound/vibrate. Deny permission: nothing is scheduled and nothing breaks.
6. **One-handed, outdoors**: record a converted try in three taps; an opposition penalty in one; a penalty try in two; undo from the bar; correct a score from five minutes ago.
7. **Interruptions**: take a phone call mid-conversion; swipe the app away mid-scorer; airplane mode for a whole half.
8. **Sign-in, backup, deletion** behave as in 1.0.1 (see the acceptance checklist).


## Build 8 regression checks

* On the lock screen let the conversion reach zero. While the buttons are still displayed, try Successful, Missed and Later on separate tries. Each action should clear its own prompt. Only Successful adds two. If the activity has already refreshed, finish the outstanding kick in the app.
* Return after three minutes. No expired pulse should replay. The pending conversion is still editable.
* Record a penalty or drop goal without a designated kicker. Interrupt and relaunch to recover the picker. Return to match leaves an outstanding kicker. Unknown kicker clears it. Verify three points exactly once.
* Change the scorer from the conversion step. Confirm the points, selected kicker and countdown are preserved. Check the small-screen layout and both undo labels.
