-- READ-ONLY. Run in the target project's SQL editor BEFORE applying 20261217000000_cloud_backup.sql. Every row must say ok = true.
select 'roles anon + authenticated exist' as check, (select count(*) = 2 from pg_roles where rolname in ('anon', 'authenticated')) as ok
union all select 'auth.uid() exists', exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'auth' and p.proname = 'uid')
union all select 'auth.users exists', to_regclass('auth.users') is not null
union all select 'public.sync_records does not exist yet', to_regclass('public.sync_records') is null
union all select 'public.sync_state does not exist yet', to_regclass('public.sync_state') is null
union all select 'no public.sync_push/sync_pull/sync_delete_all yet', not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('sync_push', 'sync_pull', 'sync_delete_all'));
