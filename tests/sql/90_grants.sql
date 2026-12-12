-- Supabase gives these roles table access by default; RLS does the real limiting.
grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to authenticated, service_role;
grant select on public.crew_jobs to authenticated;
grant all on storage.objects to authenticated;
