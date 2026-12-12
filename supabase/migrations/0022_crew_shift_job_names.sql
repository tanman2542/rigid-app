-- Crew can see the name of any job they have worked on, even after Noah marks it done,
-- so their week screen never shows a blank "Job". Only id and name; no money or notes.
create or replace view public.crew_shift_jobs as
  select j.id, j.name
  from public.jobs j
  where exists (select 1 from public.shifts s where s.job_id = j.id and s.user_id = auth.uid());
revoke all on public.crew_shift_jobs from anon;
grant select on public.crew_shift_jobs to authenticated;
