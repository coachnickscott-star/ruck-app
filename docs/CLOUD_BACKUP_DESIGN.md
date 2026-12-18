# Cloud backup (Phase 1): critical review of the proposal and the design as built

Status: **implemented and tested locally; NOT applied to any Supabase project; OFF in the app** (`RC.online.CONFIG.syncAvailable = false`). Applying `supabase/migrations/20261217000000_cloud_backup.sql` to production needs the owner's separate approval. See `CLOUD_SYNC_PROPOSAL.md` for the original proposal.

## 1. Review of the proposal — what was wrong and what changed
| # | Proposal said | Problem found | As built |
|---|---|---|---|
| 1 | `change_seq` from a **global sequence** is the pull cursor | Sequence numbers are issued in call order, not **commit order**. Transaction A takes 5, B takes 6 and commits first; a device pulls "up to 6", then A commits 5 and that row is **skipped forever**. | A **per-user counter** (`sync_state.seq`) advanced inside `sync_push` under a `SELECT … FOR UPDATE` row lock. One user's writers queue up, so seq order == commit order for that user and a pulling device cannot skip a row. |
| 2 | Tombstones purged after 90 days | A device offline for >90 days would then **resurrect** the deleted record (the exact failure we must prevent), and the purge boundary is unsolvable without knowing what the device has seen. | Tombstones are **permanent**, payload erased (`data = null`): ~100 bytes each, counted in the per-user row cap. A deleted id can never be revived: a put against it is refused even with the tombstone's revision, even with `base_rev = 0`. |
| 3 | `SECURITY INVOKER` RPC + write policies | Direct table writes would let a modified client forge `rev`/`seq`, bypass quotas, or write oversize rows. | **No DML grants and no write policies.** All writes go through one `SECURITY DEFINER` function (`search_path` pinned) that validates kind/id/op/size, enforces quotas and does the revision check atomically; it filters by `auth.uid()` itself. Clients can only `SELECT` their own rows. |
| 4 | "Delete my cloud data" simply removes rows | Another signed-in device that still has the data would **silently re-upload it**, undoing the user's deletion. | `sync_state.epoch` is bumped by `sync_delete_all()`. A device with an older epoch gets `epoch_mismatch` (nothing written) and **stops and asks**; re-enabling is an explicit user action. `seq` never resets. |
| 5 | Teams merged by shirt number | With only a team-level edit time, "newer wins per number" is a guess, and a union silently resurrects removed players. | **Cloud version wins** a true conflict deterministically; the losing local version is **archived on the device** and shown in Settings with *Restore my version as a copy* (a new id: nothing is overwritten). *Edit beats delete*: a record deleted here but edited elsewhere is restored and the conflict recorded. |
| 6 | Outbox of changes | Any code path that forgets to enqueue loses data silently. | **No hooks**: a record is dirty when `hash(payload)` ≠ the hash stored at the last successful sync (`state.bases`). Deletions are detected as "base exists, record gone". |
| 7 | Time ordering | Phone clocks are wrong. | The phone clock is **never** used for ordering: the server assigns `rev`/`seq`. |
| 8 | Backup of everything incl. player names | Names of players (some children) are the most sensitive part and not needed to restore a squad's structure. | **Names are optional and OFF by default**: "Also back up player names" (consent dialog + Settings); off ⇒ only shirt numbers and team names are uploaded; local names are never stripped (tested). Turning it on later uploads names. |
| 9 | Sync enabled by default | Uploading personal data before the privacy text is approved. | **Explicit consent dialog** the first time (declining is remembered; Settings can turn it on) **and** the whole feature is behind a compile-time flag that is `false`. |
| 10 | "Local-first" asserted | A merge could interleave with a local edit made while a request is in flight (lost update). | Remote rows are applied in **one synchronous block** (read → decide → write). Pushes record the hash of what was **sent**, so an edit made during the request stays dirty. Sync is **refused while a match is in progress or a team/squad editor is open**. |

## 2. What is backed up
`team` (id, name, league, squad, kickers) · `match` (finished history records incl. event list and squad snapshots) · `settings` (only `dir, half, theme, keepAwake, haptics`; **never** notification state). Not backed up: the live match, fixtures (Phase 2), the auth session, anything credential-like. Free JSON export/import is unchanged.

## 3. Algorithm (www/js/sync.js)
1. Preconditions: backup enabled, online, no match in progress, no editor open. Otherwise: no network call at all.
2. **Pull** pages (500) after `cursor`. For each row: ignore if `base.rev ≥ row.rev` (our own pushes echo back); otherwise if local is unchanged → apply; if local changed → **conflict** (cloud wins, local archived); if identical → adopt. Update `cursor`. Check `epoch`.
3. **Push** dirty records in batches of 50 with `base_rev`. The server applies those whose `rev` matches and returns the rest as conflicts (with the server copy), which re-enter step 2. Up to 4 rounds.
4. Record `lastSyncAt`; status = backed up / waiting / offline / error.

## 4. Failure behaviour (all keep local data untouched)
| Cause | Status shown | Action |
|---|---|---|
| Offline / timeout / unreachable | "Waiting for a connection · N changes waiting" | retried on foreground / `online` / manual |
| Backend not deployed or project paused | "Backup is not available right now" | back-off 5 min, no loop |
| Token needs refresh | "Open the app online to refresh your sign-in" | triggers a background verify |
| Quota (5,000 rows or 50 MB per user; 256 KB per record) | the server's message | user informed; nothing lost |
| Another device deleted the cloud data | "…deleted from another device. Turn backup on again" | explicit user action |
| Local write failure (disk full) | "This device is out of storage…" | no partial state |

## 5. Security summary
RLS: select-own only. `anon` has no access (tested). `authenticated` cannot write or read `sync_state`. `SECURITY DEFINER` functions pin `search_path`, revoke `PUBLIC`/`anon`, validate every field (ids match `^[A-Za-z0-9_-]{1,64}$`, so no SQL/path injection), and take `uid` only from `auth.uid()`. Deleting the auth user cascades to every row. No service-role key is used by the client.
**Not end-to-end encrypted** (Supabase encrypts at rest and in transit). That is a deliberate trade-off (recovery after a lost password, server-side deletion); it is disclosed in the privacy text.

## 6. Verification
* `test/rls.test.js` (12): real Postgres (PGlite) running the **actual migration** against a stub of Supabase's `auth` schema and roles: anon blocked, no direct writes, two-user isolation, conflicts, tombstones, cursor/pagination, validation and quotas, epoch, cascade deletion. Mutation-checked (policy `true`, direct-insert grant, revivable tombstones, stale-overwrite, no cascade: each caught).
* `test/sync.test.js` (15): the client against the same SQL: first backup, restore on a new device, no upload loops, offline queue then sync, edits/deletes propagating, stale device cannot resurrect/overwrite, concurrent edits converge, edit-vs-delete, edit during an in-flight request, names off, settings subset, wipe + epoch, busy/offline = no call, error states, batches >100, per-account isolation. Mutation-checked (archive removed, deletes not pushed, names ignored, base hash from current local, remote delete not applied).
* `test/cloud-app.test.js` (13): the real app + real SQL: consent, offline-then-sync, **no requests during a match**, restoration on a new device, a match by a newly registered account → cloud, names off, delete cloud data, **account deletion erases cloud data first**, visible/reversible conflicts, backend missing, sign-out/second account.
**Limits of the tests:** PGlite is single-connection, so true concurrent transactions are not exercised; ordering safety rests on the row lock (standard Postgres semantics). PostgREST/RPC request-size limits and Supabase's JWT plumbing are not exercised (the stub reproduces `auth.uid()` and the role switch). Run the migration once on a free local Supabase (`supabase start`, Docker) before production.

## 7. Applying it (needs owner approval)
1. Review the migration and this document. 2. (Recommended) `supabase start` locally and run the SQL tests there. 3. Back up the auth project first (`BACKUP_PROCEDURE.md`). 4. `supabase db push` (or paste the SQL in the dashboard SQL editor) on the **authentication project only**. 5. Publish the approved privacy text. 6. Set `syncAvailable: true`, ship a TestFlight build, run `MANUAL_TEST_CHECKLIST.md` §J on two devices.
**Rollback:** `drop function public.sync_push, public.sync_pull, public.sync_delete_all; drop table public.sync_records, public.sync_state;` (devices keep all local data; the app shows "not available right now").

## 8. Cost
No new service. Free-plan limits: 500 MB database (≈0.5 MB per coach per season; capped at 50 MB per user by the function), 5 GB egress (deltas only). Recurring costs remain: none for infrastructure at launch; possibly the ICO data-protection fee (see `PRIVACY_REVIEW.md`); Supabase Pro only if project pausing becomes unacceptable once cloud data is the only copy.
