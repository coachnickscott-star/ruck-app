-- Local staging bootstrap: recreates the parts of a Supabase project that the cloud-backup migration depends on, using Supabase's own
-- role names, default privileges and auth.uid() definition. Runs ONLY on the throw-away local cluster (never on a hosted project).
create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;
create role authenticator login noinherit password 'authpw';
grant anon, authenticated, service_role to authenticator;
create schema if not exists auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text unique);
-- as in Supabase: reads the claims PostgREST sets (current: request.jwt.claims JSON; legacy: request.jwt.claim.sub)
create or replace function auth.uid() returns uuid language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid $$;
create or replace function auth.role() returns text language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'))::text $$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid(), auth.role() to anon, authenticated, service_role;
-- Supabase's default privileges for objects created in public (this is what the migration's explicit REVOKEs must override)
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
