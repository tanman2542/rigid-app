-- Noah can put crew on a job. Assigned jobs show first on that person's clock screen.
-- Anyone active can still clock in to any active job (crews move around); this only sorts the list.
create table public.job_assignments (
  job_id uuid not null references public.jobs(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (job_id, user_id)
);
alter table public.job_assignments enable row level security;
create policy job_assignments_owner on public.job_assignments for all using (public.is_owner()) with check (public.is_owner());
create policy job_assignments_crew_read on public.job_assignments for select using (user_id = auth.uid() and public.is_active_crew());
revoke all on public.job_assignments from anon;

-- Same columns as before plus "assigned" for the signed-in person, at the end.
create or replace view public.crew_jobs as
  select j.id, j.name, j.address, j.lat, j.lng, j.geofence_ft, j.crew_notes,
         exists (select 1 from public.job_assignments a where a.job_id = j.id and a.user_id = auth.uid()) as assigned
  from public.jobs j
  where j.status = 'active' and public.is_active_crew();
revoke all on public.crew_jobs from anon;
grant select on public.crew_jobs to authenticated;
