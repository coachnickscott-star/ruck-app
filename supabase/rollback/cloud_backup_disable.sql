-- REVERSIBLE kill switch: cloud backup stops working for every app instantly (apps show "Cloud backup is not available right now";
-- nothing is lost on phones or in the database). Undo with cloud_backup_enable.sql.
revoke execute on function public.sync_push(jsonb, integer), public.sync_pull(bigint, integer), public.sync_delete_all() from authenticated;
