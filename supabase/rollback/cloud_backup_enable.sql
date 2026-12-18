-- Re-enables cloud backup after cloud_backup_disable.sql.
grant execute on function public.sync_push(jsonb, integer), public.sync_pull(bigint, integer), public.sync_delete_all() to authenticated;
