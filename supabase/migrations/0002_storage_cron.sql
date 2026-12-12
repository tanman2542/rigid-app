-- Photo storage (private bucket). Paths: <user_id>/<shift_id>/<file>.jpg
insert into storage.buckets (id, name, public) values ('job-photos', 'job-photos', false)
  on conflict (id) do nothing;

create policy "crew upload own photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'job-photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "read own or owner" on storage.objects for select to authenticated
  using (bucket_id = 'job-photos' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_owner()));
create policy "owner delete photos" on storage.objects for delete to authenticated
  using (bucket_id = 'job-photos' and public.is_owner());

-- Close shifts left open too long (forgot to clock out). Marks them for review.
create or replace function public.auto_close_stale_shifts() returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  update public.shifts s set
    clock_out_at = s.clock_in_at + make_interval(hours => least((select auto_close_hours from public.settings), 24)::int),
    edit_reason = 'Auto-closed: forgot to clock out. Please check.',
    edited_at = now()
  where s.clock_out_at is null
    and now() - s.clock_in_at > make_interval(hours => (select auto_close_hours from public.settings)::int);
  get diagnostics n = row_count;
  return n;
end $$;

-- Hourly jobs (needs pg_cron and pg_net enabled in the Supabase dashboard).
-- The report function decides on its own whether a report is due this hour.
-- Replace <PROJECT_REF> and store the service key in Vault as 'service_role_key'.
-- select cron.schedule('auto-close-shifts', '5 * * * *', $$select public.auto_close_stale_shifts()$$);
-- select cron.schedule('send-report', '0 * * * *', $$
--   select net.http_post(
--     url := 'https://<PROJECT_REF>.supabase.co/functions/v1/send-report',
--     headers := jsonb_build_object('Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key'))
--   );
-- $$);
