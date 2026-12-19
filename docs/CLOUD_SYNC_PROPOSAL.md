> **Superseded** by `CLOUD_BACKUP_DESIGN.md` (reviewed design) and `CLOUD_BACKUP_PRODUCTION_PLAN.md`. Kept for the record.

# Proposal: secure cloud sync of teams, squads and match history

> **Update (17 Dec 2026): Phase 1 was approved and is implemented locally. The proposal below was reviewed critically and several rules changed (global sequence → per-user counter, permanent tombstones, RPC-only writes, epoch, cloud-wins conflicts, optional player names). The authoritative description is now `CLOUD_BACKUP_DESIGN.md`. The migration is NOT applied to production.**

(Original proposal follows, unchanged, for the record.)

Purpose: give the mandatory account a genuinely useful, account-based function, to address App Store guideline **5.1.1(v)**
("if your app doesn't include significant account-based features, let people use it without a login").
Nothing here has been run against Supabase. All SQL below is a sketch for review. Applying it is a production database change that needs your approval.

## 1. Minimum genuinely useful scope
| Phase | What the coach gets | Why it counts as "account-based" | Effort (est.) |
|---|---|---|---|
| **1 — Cloud backup & restore** (recommended minimum) | Teams, squads, finished matches and settings are saved to the account automatically when online. New phone / reinstall / lost phone → sign in → everything comes back. | Data is tied to the account and survives the device. Solves a real problem today: the App Store build has no backup at all. | ~1–1.5 weeks |
| **2 — Multi-device sync** | Same data on iPhone + iPad (or two coaches' devices sharing one login), with conflict handling. | Classic account feature. | +1 week |
| 3 — Team sharing between coaches | Invite another account to a team. | Strong, but needs a permissions model, invitations and a bigger privacy review. | Later; out of scope. |

**Recommendation: build Phase 1, designed so Phase 2 is additive.** Phase 1 is local-first: the app still works with no network and is still the source of truth during a match.

Not synced, by design: the **live match in progress** (kept local so scoring never depends on the network), the fixtures cache, and anything credential-like.
Does sync *guarantee* App Review approval? **No.** It removes the objection that the account has no function, but the reviewer decides. Keep the demo account and review notes (`RELEASE_CHECKLIST.md` §5).

## 2. Where it lives
The existing **authentication project** (`nzjdyqugpapamxrfjara`). RLS can then use `auth.uid()` directly. The club-search project has a separate user base and must stay read-only/public. No third project is needed (the free plan allows two active projects, both already used).

## 3. Data model (one generic table, all rows owned by one user)
```sql
-- SKETCH ONLY
create table public.sync_records (
  user_id    uuid   not null default auth.uid() references auth.users(id) on delete cascade,
  kind       text   not null check (kind in ('team','match','settings')),
  id         text   not null check (id ~ '^[A-Za-z0-9_-]{1,64}$'),       -- client-generated, same ids the app already uses
  data       jsonb  not null check (octet_length(data::text) <= 262144),   -- 256 KB cap per record
  base_rev   bigint not null default 0,                                    -- the server revision the client edited from
  rev        bigint not null default 1,                                    -- bumped by trigger on every write
  change_seq bigint not null,                                              -- from a sequence; the pull cursor (no clock skew)
  updated_at timestamptz not null default now(),                           -- server time, set by trigger
  deleted_at timestamptz,                                                  -- tombstone, purged after 90 days
  primary key (user_id, kind, id)
);
create index on public.sync_records (user_id, change_seq);
```
Size: a finished match is ~6–10 KB (≈40 events + two squad snapshots); a season of ~50 matches ≈ 0.5 MB per coach.
Per-user cap enforced by trigger (e.g. ≤ 2,000 rows and ≤ 25 MB) so a bug or abuse cannot fill the free 500 MB database.

## 4. Security and RLS
```sql
alter table public.sync_records enable row level security;
revoke all on public.sync_records from anon, public;
grant select, insert, update, delete on public.sync_records to authenticated;
create policy own_rows_select on public.sync_records for select to authenticated using ((select auth.uid()) = user_id);
create policy own_rows_insert on public.sync_records for insert to authenticated with check ((select auth.uid()) = user_id);
create policy own_rows_update on public.sync_records for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy own_rows_delete on public.sync_records for delete to authenticated using ((select auth.uid()) = user_id);
```
* `anon` has **no** access; the publishable key alone can read nothing. `user_id` defaults to `auth.uid()` and the `with check` forbids writing as someone else.
* The client never holds a service-role key. Only the existing `delete-user` Edge Function does (server side).
* Transport TLS; encrypted at rest by Supabase. Not end-to-end encrypted (that would remove server-side deletion/inspection and recovery after a forgotten password); stated honestly in the privacy text. Optional later.
* **Test before production** on a *local* Supabase (`supabase start`, Docker, free): two users A and B; assert B cannot select/update/delete/insert-as A, `anon` gets 0 rows, oversize payloads are rejected, tombstones behave. Migrations live in `supabase/migrations/` in the repo and are reviewed by you before `supabase db push`.
* Writes go through one RPC, `sync_push(records jsonb)`, `SECURITY INVOKER` (so RLS still applies), which does the revision check atomically and returns any conflicts. Reads use plain `select … where change_seq > :cursor order by change_seq limit 500`.

## 5. Offline-first synchronisation
* The existing local store stays authoritative. Every local change to a team / match / setting appends to a small **outbox** `{kind,id,op,baseRev,at}` (localStorage, de-duplicated per record).
* Sync runs: on sign-in, on foreground, ~5 s after a finished match or an edit, when the network returns, and by a manual **Sync now**. It never runs while a match is live; it never blocks the UI; failures back off exponentially and never show an error during a match.
* Requires a valid session. Offline or in the 30-day grace the app works exactly as today and shows "Last synced: 2 days ago". Offline access is unchanged by sync.
* **First sync after upgrading:** upload all existing local records (their ids are already unique), then pull. Nothing is deleted locally. Result is shown ("Saved 6 teams, 41 matches").
* **New device / reinstall:** sign in → pull everything → merge by id. Local records that the server lacks are uploaded.
* Sync is **opt-out at account level, on by default** once the privacy text is approved; a Settings switch "Back up to my account" and "Delete my cloud data" are provided.

## 6. Conflict resolution
| Record | Rule |
|---|---|
| Finished **match** | Ids are unique per match, so two devices never create the same one. Edits are rare; **last writer wins** by server revision. A match edited on two devices before syncing: newest `editedAt` wins and the loser is kept as a local "previous version" (last 20) so nothing is lost silently. |
| **Team / squad** | Optimistic concurrency on `rev`. On conflict: merge the squads **by shirt number** (union; for a number present on both, the newer edit wins), name/league newest wins. |
| **Settings** | Per-key newest wins. |
| **Deletes** | Tombstones (`deleted_at`) kept 90 days so a deleted team does not resurrect from a stale device. Deleting a team does not delete matches already played. |
Time is never taken from the phone clock for ordering: the server assigns `rev`, `change_seq` and `updated_at`.

## 7. Data ownership, export and account deletion
* Every row belongs to exactly one `user_id`; the user can always export everything as JSON (stays free) and can delete cloud data without deleting the account.
* **Account deletion:** `on delete cascade` removes all `sync_records` when the auth user is deleted by the `delete-user` function. **Prerequisite:** verify that function really deletes the auth user (its source is not in the repo). Local data is kept unless the user ticks "erase from this device" (existing behaviour). Backups: Supabase free has none, so deleted data does not linger in backups; your manual dumps (`BACKUP_PROCEDURE.md`) must exclude `sync_records` or be purged on request.
* Other devices of a deleted account hit "session rejected" and return to the gate, keeping local data.

## 8. Privacy and compliance consequences (important)
Syncing makes the service a **controller of personal data it did not hold before**: player names and shirt numbers (some players will be **children**), plus match records.
* The privacy policy must change (what, why, retention, deletion, location) and the App Store privacy label must add *User Content* / *Other user content*, linked to the user, for App Functionality. Needs your approval before release; I would not edit the live policy without it.
* Collect the minimum: option to sync **numbers only, without player names**.
* UK GDPR: lawful basis (contract / legitimate interest), a way to answer deletion/access requests (account deletion + export cover most), and likely **ICO data-protection registration** (a statutory fee for most UK organisations processing personal data; currently roughly £40–£60 a year — verify on ico.org.uk). This is a real recurring cost to decide on.
* Supabase region: confirm it is the region the policy claims (London).

## 9. Likely running costs (verify current Supabase pricing before relying on these)
| Item | Free allowance (Supabase free plan, as I understand it) | Per-coach load | Break-even |
|---|---|---|---|
| Database | 500 MB | ~0.5 MB / season | ~hundreds of coaches for several seasons; trigger caps protect it |
| Egress | 5 GB / month | tens of KB per sync (delta pulls) | far beyond early user counts |
| Auth MAU | 50,000 | 1 | n/a |
| E-mail | built-in sender is test-only (§10 of `SUPABASE_DASHBOARD_AUTH_SETUP.md`) | confirmation + resets | needs a **free-tier** SMTP provider |
| Project pausing | free projects pause after ~1 week of inactivity | real user traffic keeps it active, **not guaranteed**; paused data is restorable for a limited period | Supabase Pro (about US$25/month) removes pausing: a decision point once users depend on cloud data |
* New recurring costs if you proceed: **£0 for infrastructure at launch**, possibly the ICO fee, and Supabase Pro only when the user base or the "cloud data must not pause" expectation justifies it. No paid service is proposed without your approval.

## 10. Risks
1. Sync adds failure modes to a currently very robust offline app → mitigated by local-first, outbox, no sync during matches, and tests for every conflict case with the existing fake-network harness.
2. Free-tier pausing becomes more serious once cloud data is the only copy on a lost phone → keep the health check + manual dumps; consider Pro later.
3. Privacy scope increase (children's names) → numbers-only option, minimal policy text, deletion path.
4. App Review may still judge the account non-essential → keep demo account/notes; the fallback is an optional account (your decision).

## 11. Plan if approved
1. Review/approve this document and the privacy text. 2. Local Supabase project + migration + RLS tests (no production). 3. Client sync module (`www/js/sync.js`) + unit tests with the fake network. 4. Playwright flows (two "devices"). 5. You approve the migration; I apply it to production only then. 6. TestFlight → physical-device checks → release notes/privacy update.
