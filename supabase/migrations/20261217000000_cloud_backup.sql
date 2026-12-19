-- RugbyCoach.AI — cloud backup (Phase 1): teams, squads, finished matches and settings.
--
-- STATUS: NOT APPLIED to any Supabase project. Applying it to production needs the owner's separate approval.
-- Tested locally against real Postgres (PGlite) in test/rls.test.js and test/sync.test.js.
--
-- Design (see docs/CLOUD_SYNC_PROPOSAL.md and the "Review of the proposal" section of docs/CLOUD_BACKUP_DESIGN.md):
--  * Every row belongs to one auth user (user_id). Row-level security lets a user SELECT only their own rows.
--  * Clients can NOT insert/update/delete directly (no DML grants, no write policies). All writes go through
--    sync_push(), which validates, enforces quotas and does optimistic-concurrency checks atomically.
--  * A per-user counter (sync_state.seq) is advanced under a row lock, so sequence numbers are issued in commit order
--    for that user and a pulling device can never skip a row (a plain sequence cannot guarantee that).
--  * Deletes are TOMBSTONES kept forever (payload erased): a stale device can never resurrect a deleted record, and
--    there is no purge window after which a very old device could.
--  * A revision mismatch is a CONFLICT: the write is refused, the server copy is returned, nothing is overwritten.
--  * sync_state.epoch is bumped by sync_delete_all(); devices holding an older epoch must stop and ask the user,
--    so "delete my cloud data" cannot be silently undone by another device re-uploading.
--  * Deleting the auth user cascades to every row.

create table if not exists public.sync_state (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  seq     bigint not null default 0,
  epoch   integer not null default 1
);

create table if not exists public.sync_records (
  user_id    uuid    not null default auth.uid() references auth.users (id) on delete cascade,
  kind       text    not null check (kind in ('team', 'match', 'settings')),
  id         text    not null check (id ~ '^[A-Za-z0-9_-]{1,64}$'),
  data       jsonb,
  rev        bigint  not null default 1 check (rev >= 1),
  seq        bigint  not null,
  deleted    boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, kind, id),
  constraint sync_records_payload check (
    (deleted and data is null)
    or (not deleted and data is not null and jsonb_typeof(data) = 'object' and octet_length(data::text) <= 262144)
  )
);
create index if not exists sync_records_user_seq on public.sync_records (user_id, seq);

alter table public.sync_state   enable row level security;
alter table public.sync_records enable row level security;

revoke all on public.sync_state   from public, anon, authenticated;
revoke all on public.sync_records from public, anon, authenticated;
grant select on public.sync_records to authenticated;           -- RLS below limits this to the caller's own rows

drop policy if exists sync_records_select_own on public.sync_records;
create policy sync_records_select_own on public.sync_records
  for select to authenticated using ((select auth.uid()) = user_id);
-- Intentionally NO insert/update/delete policies and NO sync_state policies: direct writes are denied.

-- ───────────────────────── sync_push ─────────────────────────
-- p_records: [{kind, id, op: 'put'|'delete', base_rev, data}]  (max 100 per call); p_epoch: the epoch returned by the last sync_pull (required)
-- returns {epoch, seq, applied:[{kind,id,rev,seq,deleted}], conflicts:[{kind,id,rev,seq,deleted,data}]}
-- or      {epoch_mismatch:true, epoch}   when the caller's epoch is stale (nothing is written).
create or replace function public.sync_push(p_records jsonb, p_epoch integer)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  uid        uuid := auth.uid();
  st_seq     bigint;
  st_epoch   integer;
  rec        jsonb;
  r_kind     text;
  r_id       text;
  r_op       text;
  r_base     bigint;
  r_data     jsonb;
  cur        public.sync_records%rowtype;
  have_row   boolean;
  applied    jsonb := '[]'::jsonb;
  conflicts  jsonb := '[]'::jsonb;
  row_count  integer;
  byte_count bigint;
  r_bytes    integer;
  MAX_ROWS   constant integer := 5000;
  MAX_BYTES  constant bigint  := 5242880;    -- 5 MB per user (a coach's whole backup is a few hundred KB; keeps the free 500 MB database safe)
begin
  if uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  -- The epoch is REQUIRED: a client that has not pulled yet (so does not know the epoch) can never write, and so can never silently undo "delete my cloud data".
  if p_epoch is null then raise exception 'epoch required: pull before pushing' using errcode = '22023'; end if;
  if p_records is null or jsonb_typeof(p_records) <> 'array' then raise exception 'records must be an array' using errcode = '22023'; end if;
  if jsonb_array_length(p_records) > 100 then raise exception 'too many records in one call' using errcode = '54000'; end if;

  insert into public.sync_state (user_id) values (uid) on conflict (user_id) do nothing;
  -- Row lock: concurrent pushes by the SAME user queue up here, so seq order == commit order for that user.
  select s.seq, s.epoch into st_seq, st_epoch from public.sync_state s where s.user_id = uid for update;

  if p_epoch <> st_epoch then
    return jsonb_build_object('epoch_mismatch', true, 'epoch', st_epoch, 'seq', st_seq);
  end if;

  select count(*), coalesce(sum(octet_length(data::text)), 0) into row_count, byte_count from public.sync_records where user_id = uid;

  for rec in select * from jsonb_array_elements(p_records) loop
    if jsonb_typeof(rec) <> 'object' then raise exception 'bad record' using errcode = '22023'; end if;
    r_kind := rec ->> 'kind';  r_id := rec ->> 'id';  r_op := rec ->> 'op';  r_data := rec -> 'data';
    r_base := coalesce(nullif(rec ->> 'base_rev', '')::bigint, 0);
    if r_kind is null or r_kind not in ('team', 'match', 'settings') then raise exception 'bad kind' using errcode = '22023'; end if;
    if r_id is null or r_id !~ '^[A-Za-z0-9_-]{1,64}$' then raise exception 'bad id' using errcode = '22023'; end if;
    if r_op is null or r_op not in ('put', 'delete') then raise exception 'bad op' using errcode = '22023'; end if;
    if r_base < 0 then raise exception 'bad base_rev' using errcode = '22023'; end if;
    r_bytes := 0;
    if r_op = 'put' then
      if r_data is null or jsonb_typeof(r_data) <> 'object' then raise exception 'put needs an object' using errcode = '22023'; end if;
      r_bytes := octet_length(r_data::text);
      if r_bytes > 262144 then raise exception 'record too large' using errcode = '54000'; end if;
    end if;

    select * into cur from public.sync_records t where t.user_id = uid and t.kind = r_kind and t.id = r_id;
    have_row := found;

    if not have_row then
      -- New id. (base_rev > 0 here means the cloud copy was wiped; the device is simply backing up again.)
      if row_count + 1 > MAX_ROWS or byte_count + r_bytes > MAX_BYTES then raise exception 'cloud storage limit reached' using errcode = '53400'; end if;
      st_seq := st_seq + 1; row_count := row_count + 1; byte_count := byte_count + r_bytes;
      insert into public.sync_records (user_id, kind, id, data, rev, seq, deleted)
        values (uid, r_kind, r_id, case when r_op = 'put' then r_data end, 1, st_seq, r_op = 'delete');
      applied := applied || jsonb_build_object('kind', r_kind, 'id', r_id, 'rev', 1, 'seq', st_seq, 'deleted', r_op = 'delete');
    elsif cur.rev <> r_base then
      conflicts := conflicts || jsonb_build_object('kind', cur.kind, 'id', cur.id, 'rev', cur.rev, 'seq', cur.seq, 'deleted', cur.deleted, 'data', cur.data);
    elsif cur.deleted then
      if r_op = 'delete' then   -- already deleted and the caller knows it: idempotent
        applied := applied || jsonb_build_object('kind', cur.kind, 'id', cur.id, 'rev', cur.rev, 'seq', cur.seq, 'deleted', true);
      else                      -- a deleted id can never be revived
        conflicts := conflicts || jsonb_build_object('kind', cur.kind, 'id', cur.id, 'rev', cur.rev, 'seq', cur.seq, 'deleted', true, 'data', null);
      end if;
    else
      if byte_count + r_bytes > MAX_BYTES then raise exception 'cloud storage limit reached' using errcode = '53400'; end if;
      st_seq := st_seq + 1; byte_count := byte_count + r_bytes;
      update public.sync_records
         set data = case when r_op = 'put' then r_data end, deleted = (r_op = 'delete'),
             rev = cur.rev + 1, seq = st_seq, updated_at = now()
       where user_id = uid and kind = r_kind and id = r_id;
      applied := applied || jsonb_build_object('kind', r_kind, 'id', r_id, 'rev', cur.rev + 1, 'seq', st_seq, 'deleted', r_op = 'delete');
    end if;
  end loop;

  update public.sync_state set seq = st_seq where user_id = uid;
  return jsonb_build_object('epoch', st_epoch, 'seq', st_seq, 'applied', applied, 'conflicts', conflicts);
end;
$$;

-- ───────────────────────── sync_pull ─────────────────────────
-- Rows changed after p_after, oldest first, plus the caller's epoch/seq.
create or replace function public.sync_pull(p_after bigint default 0, p_limit integer default 500)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  st_seq bigint := 0;
  st_epoch integer := 1;
  rows_json jsonb;
  lim integer := least(greatest(coalesce(p_limit, 500), 1), 500);
  n integer;
begin
  if uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  select s.seq, s.epoch into st_seq, st_epoch from public.sync_state s where s.user_id = uid;
  if not found then st_seq := 0; st_epoch := 1; end if;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.seq), '[]'::jsonb), count(*) into rows_json, n from (
    select r.kind, r.id, r.rev, r.seq, r.deleted, r.data
      from public.sync_records r where r.user_id = uid and r.seq > coalesce(p_after, 0) order by r.seq limit lim + 1
  ) x;
  if n > lim then
    return jsonb_build_object('epoch', st_epoch, 'seq', st_seq, 'more', true, 'rows', (select jsonb_agg(e) from (select e from jsonb_array_elements(rows_json) with ordinality as t(e, i) where i <= lim order by i) q));
  end if;
  return jsonb_build_object('epoch', st_epoch, 'seq', st_seq, 'more', false, 'rows', rows_json);
end;
$$;

-- ───────────────────────── sync_delete_all ─────────────────────────
-- "Delete my cloud data": erases every row for the caller and bumps the epoch so other devices stop and ask.
create or replace function public.sync_delete_all()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  new_epoch integer;
  gone bigint;
begin
  if uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  insert into public.sync_state (user_id) values (uid) on conflict (user_id) do nothing;
  perform 1 from public.sync_state where user_id = uid for update;
  with d as (delete from public.sync_records where user_id = uid returning 1) select count(*) into gone from d;
  update public.sync_state set epoch = epoch + 1 where user_id = uid returning epoch into new_epoch;   -- seq is kept: it never goes backwards
  return jsonb_build_object('deleted', gone, 'epoch', new_epoch);
end;
$$;

revoke all on function public.sync_push(jsonb, integer)  from public, anon;
revoke all on function public.sync_pull(bigint, integer) from public, anon;
revoke all on function public.sync_delete_all()          from public, anon;
grant execute on function public.sync_push(jsonb, integer)  to authenticated;
grant execute on function public.sync_pull(bigint, integer) to authenticated;
grant execute on function public.sync_delete_all()          to authenticated;
