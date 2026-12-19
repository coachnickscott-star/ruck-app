> **Release preparation update — 18 Dec 2026:** target 1.0.1 with optional cloud backup available, off by default, rather than two releases. This is a release plan, NOT approval to apply the migration or enable the build flag. The owner requested preparation and verification only; migration, merge and Apple submission require separate approval. The current privacy notice has been updated in both `privacy.html` and `www/index.html`; controller Nicholas Scott trading as RugbyCoach.AI, contact hello@rugbycoach.ai (owner verified). Hosted settings were read directly: auth/backup London (eu-west-2), club directory Ireland (eu-west-1); email confirmation on, OTP length six, both templates contain `{{ .Token }}`, app callback allow-listed. Real email and account deletion were owner-tested. All six read-only preflight checks passed; baseline counts recorded privately and must be re-run immediately before applying. No production schema, data, settings or policy was changed during this check. Club directory exposed 569 records when viewed as anon, Chinnor found. The live app remains unchanged.
>
> **Current instructions:** follow the updated `APP_STORE_SUBMISSION_PACK_1.0.1.md`, `ACCEPTANCE_CHECKLIST_1.0.1.md` (all six gates), and `CLOUD_BACKUP_PRODUCTION_PLAN.md`. Older recommendations for backup-off sequencing and the draft wording below are superseded. ICO fee/registration decision, actual provider log classification (retained club search text and user agent directly observed; Search History is collected; linkage/diagnostic categorisation must be verified or conservatively declared) and junior-player/controller-processor obligations remain to confirm before release. Keep player names default OFF. 

# Cloud backup — release approval pack (for the owner)
Prepared 18 Dec 2026. **Production migration applied and verified on 18 Dec 2026 following owner approval. No merge, backup build flag change, privacy-policy publication or Apple submission.** Companion documents: `CLOUD_BACKUP_PRODUCTION_PLAN.md` (the procedure and sign-off block), `PRIVACY_REVIEW.md`, `ACCEPTANCE_CHECKLIST_1.0.1.md`.

## Current decision and deployment record (18 Dec 2026)

- Owner decision: target **1.0.1 with optional cloud backup available but off by default**, names separately off by default. Prior recommendation A below is historical.
- Production migration approved and completed: fresh preflight 7/7 (including index clash check); postflight 14/14 (including both cascade checks and index); account count unchanged, public tables +2, both new tables empty. See execution record in `CLOUD_BACKUP_PRODUCTION_PLAN.md`. Do not reapply unnecessarily.
- Updated privacy policy is already on the feature branch; Nicholas Scott trading as RugbyCoach.AI; hello@rugbycoach.ai; authentication/backup London, club directory Ireland. Owner confirmed contact mailbox.
- Owner approved proposed App Privacy declarations (Email Address, User ID, Other User Content, Search History, and conservative Diagnostics for observed provider logs; no tracking). Use the updated submission pack and verify classifications at entry; nothing saved/submitted in App Store Connect yet. Prior label table below is historical and superseded where inconsistent.
- ICO registration is for the owner to complete. Real production account deletion and auth were owner-tested before migration; cloud-enabled end-to-end production debug test and real-iPhone acceptance remain open. No automatic approval to enable the release flag, merge or submit.

## 0. Original decisions (historical recommendations)
| # | Decision | My recommendation |
|---|---|---|
| 1 | **Sequencing**: (A) submit **1.0.1 with backup OFF** now, enable backup in a later 1.0.2; or (B) hold 1.0.1 and ship it **with backup ON**. | **A.** 1.0.1 is fully tested with backup off. The migration is invisible to the live app and can be applied any time you approve it; the backup build then gets its own TestFlight round, policy and label. |
| 2 | Approve the **production deployment plan** (§1) and sign `CLOUD_BACKUP_PRODUCTION_PLAN.md` §8. | Approve. |
| 3 | Approve the **privacy policy changes** (§4). Needs your answers on controller name, contact address, Supabase region. | Approve with the three answers. |
| 4 | Approve the **App Privacy declarations** (§5) — including one **correction to the 1.0.1 label** (search text). | Approve. |
| 5 | **ICO data-protection fee** (a recurring cost, conflicts with the £0 rule unless you are exempt) — your call; I can't determine it. | Check ico.org.uk's self-assessment before backup ships. |

## 1. Production deployment plan (summary — full steps in `CLOUD_BACKUP_PRODUCTION_PLAN.md`)
About 15 minutes in the Supabase SQL Editor of the production project, on a quiet day:
1. **Baseline** (read-only): record the counts of `auth.users` and public tables; note the latest Supabase backup.
2. **Pre-flight** (read-only, 6 checks, all must be `true`; any false = stop).
3. **Apply** the one migration file, unchanged from the one tested.
4. **Post-flight** (12 checks, all `true`) and **re-run the baseline**: users identical, public tables +2.
5. **Manual test** with a throw-away account on a debug build (flag flipped locally, uncommitted).
6. **Release** the backup-enabled app build separately (TestFlight first). Until that build ships, **no user can use backup** — the live build does not contain the sync code.
Evidence it has been rehearsed: the same pre-flight → apply → post-flight → re-apply → kill switch → full rollback sequence ran on a full local Supabase stack (real Auth, gateway, database), with apps connected: 14/14 smoke, 15/15 live app tests (three repeat runs), 325/325 unit/integration, 195/195 browser.

## 2. Will all existing production user data be preserved? — what I can and cannot confirm
**Confirmed by inspecting the migration (every top-level statement):** it creates two new tables (`sync_state`, `sync_records`), one index, one row-level-security policy (on the new table), three new functions (`sync_push`, `sync_pull`, `sync_delete_all`) and grants/revokes on those new objects only. Its only `ALTER` (enable row-level security) and `DROP` (a policy that does not exist yet, `if exists`) act on the **new** tables, and its `INSERT`/`UPDATE`/`DELETE` statements are inside the new functions and act only on the new tables. It contains **no statement against any existing table or function and none that changes `auth.users` rows**. The only link to existing data is a foreign key *from* the new table *to* `auth.users` (this takes a brief lock on `auth.users`; no row is read or rewritten).
**Guard against name clashes:** the pre-flight fails if any of the new table or function names already exist, so `create … if not exists` / `create or replace` can never silently adopt or overwrite something that is already there.
**Where users' coaching data lives:** teams, squads and matches are on each coach's phone, not in the production database, so the migration cannot reach them. The live App Store build never calls the new functions.
**Tested locally:** the migration was applied to a database that already held users (and re-applied) — existing users and their sign-ins were unaffected; re-applying left backup data intact; the rollback left `auth.users` untouched.
**Production observation (18 Dec 2026):** users unchanged, public tables +2, fresh backup tables empty. This verifies the prescribed preservation baseline, not an exhaustive row-by-row comparison of existing records or a device test.

## 3. Is the migration reversible? — yes, at three levels (tested with live apps connected)
| Level | Action | Effect | Data lost |
|---|---|---|---|
| A. Release control | Don't ship / don't enable the build with `syncAvailable: true` | Backup never appears | none |
| B. Kill switch | Run `supabase/rollback/cloud_backup_disable.sql` (undo: `cloud_backup_enable.sql`) | Instantly stops all backup; apps say “Cloud backup is not available right now”; queued changes resume on enable | **none** |
| C. Full removal | Run `supabase/rollback/20261217000000_cloud_backup_rollback.sql` (one transaction) | Drops only the two tables and three functions | **Only backup copies** (if any exist). Phones keep all local data; nothing in `auth.users` or existing tables is touched. |
**Before anyone has enabled backup, level C is completely lossless** (the new tables are empty). After users have backed up, C deletes their cloud copies, but their phones keep everything. Re-applying after C makes each app pause and ask the user to turn backup on again (the safe behaviour, tested). Honest limit: the rollback was proven on the local stack and the SQL is standard, but not run on the hosted project.

## 4. Historical proposed privacy policy changes (superseded by the updated branch policy)
Current state: the **live** policy (GitHub Pages, `main`) is the old 5 Apr 2026 text. The branch's `privacy.html` and in-app Privacy page are already rewritten for the account-first model (mandatory sign-in, Keychain session, 30-day offline, deletion, backup “when available”). **Publish before the build it describes reaches users.** Further changes I propose (not yet applied to `privacy.html`, so you can edit them first):

1. **Split into two versions by sequencing.** For 1.0.1 *(option A)*: the branch text **minus** the “Cloud backup” section. For the backup build: the branch text **with** the section below.
2. **Replace “Cloud backup (free, when available)” with:**
   > **Cloud backup (optional, free).** Cloud backup is off until you switch it on in Settings and agree to a short explanation. When on, we copy to your account in our Supabase database: your teams and squads (shirt numbers; **player names only if you tick “Also back up player names”, which is off by default and can be changed later**), your reusable team sheets, your finished matches (scores, events and, if you chose to back up names, the names of players involved) and five settings (match length, count direction, appearance, screen-on, haptics). The match you are tracking is never uploaded while it is in progress. Only your account can read your backup (enforced by row-level security). It is encrypted in transit and at rest by our provider but is **not end-to-end encrypted**, so we are technically able to access it. Player names are personal information about those players, some of whom may be under 18: please only record names you are entitled to record. **Deleting:** removing a team or match in the app removes its backup content (a small anonymous marker with only its random ID stays so other devices also remove it); Settings → Cloud backup → Delete my cloud data erases everything we hold for you; deleting your account erases it all. Backup is kept until you delete it.
3. **Add (device features, from the earlier privacy addendum):**
   > **On-device features.** If you switch on yellow-card alerts, the app schedules notifications on your phone; they are created and delivered on the device and nothing is sent to us or to a push service. During a live match the app keeps the screen awake and can vibrate lightly; both can be turned off in Settings.
4. **Club search wording — correct it.** The draft says the typed text “is not linked to your account”. That is true (it goes to a separate club-name database with no sign-in), but it is **not** accurate to imply nothing is kept: our hosting provider's technical logs may briefly record the request. Proposed: *“…it is not linked to your account; our hosting provider's short-lived technical logs may record it, together with your device's IP address.”*
5. **Retention:** *“We keep your account and any backup until you delete them. After you delete your account we remove your e-mail, sign-in and backup from our live systems; our provider may keep encrypted infrastructure backups for a short period [owner: confirm the period in Supabase].”*
6. **Controller and contact (needs you):** legal name/address of the controller if required; **one** contact address (the policy shows `coachnickscott@gmail.com`; the app's in-app page shows `hello@rugbycoach.ai`). I have not changed either.
7. **Region (needs you):** I removed the claim “West Europe, London” from the draft because I could not verify it. Check Supabase → Project Settings → Infrastructure, then state it (and note the club-name database is a *separate* project: `Settings → Infrastructure` for that one too).
8. **Rights (UK GDPR)** and ICO complaint line: unchanged from the draft. **Legal review is advised** for the junior-player paragraph; I am not a lawyer.

## 5. Historical Apple App Privacy draft (use updated submission pack)
**Tracking: No** for both builds (no ATT, no ad SDK, no analytics, no data broker). **Third parties:** Supabase acts as our service provider (processor) only. Age rating 4+ stays; this is not a Kids Category app.
| Data type (Apple category) | In 1.0.1 (backup off) | In the backup build | Linked to user? | Tracking? | Purpose |
|---|---|---|---|---|---|
| Contact Info → **Email Address** | Collected | Collected | Yes | No | App Functionality |
| Identifiers → **User ID** (the account's internal ID) | Collected — *recommended, conservative* | Collected | Yes | No | App Functionality |
| User Content → **Other User Content** (teams, squads, optional player names, match records) | **Not collected** | **Collected** (only when the user turns backup on) | Yes | No | App Functionality |
| **Search History** (club-name text typed in club search, sent to the club-name database) | Collected — *see note* | Collected | **No** (no session is sent) | No | App Functionality |
Everything else (location, contacts, photos, health, financial, purchases, browsing history, usage data, diagnostics, sensitive info, other data): **not collected**. Notifications are local, so no push token is collected.
**Notes and judgement calls (yours to make):**
* **1.0.1 correction.** The submission pack says “Email Address only”. Club search was added after that was written. Apple counts data as collected when it is sent off the device and retained beyond serving the request; provider logs make that arguable. Over-declaring costs nothing; under-declaring risks a rejection or a later correction. I recommend declaring Search History (not linked) in 1.0.1.
* **User ID**: arguable (some apps declare only Email); I recommend including it for the same reason.
* Apple's “optional data collection” relief may apply to backup (user-initiated, consented, not core), but I do not recommend relying on it: declare **Other User Content**.
* **Export compliance** (`ITSAppUsesNonExemptEncryption = NO`) stays your legal declaration.
* Account-deletion rule (5.1.1(v)): satisfied in-app (you verified it on production).
* Review notes for the backup build should say: backup is optional, off by default, player names are a separate default-off choice.

## 6. Historical alternative sequencing (not selected)
1. Now: approve §4.1 (policy without backup), §5 for 1.0.1; publish policy; complete the remaining checklist items 1–7, 9–12, 15–19 on a real iPhone; submit 1.0.1.
2. Any quiet day after §2 approval: apply the migration (§1). Invisible to the live app.
3. Then: backup build (`syncAvailable: true`) → checklist Gate 6 on TestFlight → policy with backup + label with User Content → submission. Each step needs its own approval.

## 7. Approval record
Owner: Nicholas Scott — 18 Dec 2026 (approval in chat)
- [x] Sequencing B, optional backup in 1.0.1
- [x] Production plan approved and migration completed
- [x] Privacy changes/controller/contact approved
- [x] Proposed App Privacy declarations approved
- [ ] ICO registration confirmed
*Even when approved, each of these remains a separate go-ahead: apply the migration · merge to `main` · enable backup in a build · submit to Apple.*
