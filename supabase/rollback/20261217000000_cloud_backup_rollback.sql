-- FULL ROLLBACK of 20261217000000_cloud_backup.sql. DESTROYS every user's cloud backup (the phones keep their local data; nothing else is touched).
-- Prefer supabase/rollback/cloud_backup_disable.sql (reversible) if you only need to switch the feature off.
begin;
drop function if exists public.sync_push(jsonb, integer);
drop function if exists public.sync_pull(bigint, integer);
drop function if exists public.sync_delete_all();
drop table if exists public.sync_records;
drop table if exists public.sync_state;
commit;
