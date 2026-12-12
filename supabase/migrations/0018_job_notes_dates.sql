-- Job notes and dates. Crew notes (gate code, parking, who to ask for) show in the crew app.
-- Private notes stay owner-only, like the money columns.
alter table public.jobs
  add column crew_notes text check (crew_notes is null or length(crew_notes) <= 1000),
  add column owner_notes text check (owner_notes is null or length(owner_notes) <= 4000),
  add column start_date date,
  add column due_date date,
  add constraint jobs_dates_order check (start_date is null or due_date is null or due_date >= start_date);

-- Same view as before with crew_notes added at the end. Still no money or private notes.
create or replace view public.crew_jobs as
  select id, name, address, lat, lng, geofence_ft, crew_notes from public.jobs
  where status = 'active' and public.is_active_crew();
revoke all on public.crew_jobs from anon;
