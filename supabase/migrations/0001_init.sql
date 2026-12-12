-- RIGID Steel & Glass: time clock + owner dashboard
-- Roles: 'crew' clock in/out and see their own shifts; 'owner' sees and edits everything.

create extension if not exists pgcrypto;

-- ── Tables ──────────────────────────────────────────────────────────────
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  role text not null default 'crew' check (role in ('crew','owner')),
  hourly_rate numeric(8,2) check (hourly_rate is null or hourly_rate >= 0),
  active boolean not null default true,
  location_consent_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  client_name text,
  address text,
  lat double precision check (lat is null or lat between -90 and 90),
  lng double precision check (lng is null or lng between -180 and 180),
  geofence_ft integer not null default 300 check (geofence_ft between 50 and 5280),
  contract_value numeric(12,2) check (contract_value is null or contract_value >= 0),
  materials_cost numeric(12,2) check (materials_cost is null or materials_cost >= 0),
  estimated_hours numeric(8,2) check (estimated_hours is null or estimated_hours >= 0),
  status text not null default 'active' check (status in ('bid','active','done','invoiced','paid')),
  created_at timestamptz not null default now(),
  check ((lat is null) = (lng is null))
);

create table public.shifts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete restrict,
  job_id uuid not null references public.jobs(id) on delete restrict,
  clock_in_at timestamptz not null default now(),
  clock_out_at timestamptz,
  in_lat double precision, in_lng double precision, in_accuracy_m real, in_on_site boolean,
  out_lat double precision, out_lng double precision, out_accuracy_m real, out_on_site boolean,
  break_minutes integer not null default 0 check (break_minutes >= 0),
  note text check (note is null or length(note) <= 2000),
  edited_by uuid references public.profiles(id),
  edited_at timestamptz,
  edit_reason text,
  created_at timestamptz not null default now(),
  check (clock_out_at is null or clock_out_at > clock_in_at),
  check (clock_out_at is null or clock_out_at - clock_in_at <= interval '24 hours')
);
-- At most one open shift per person.
create unique index shifts_one_open_per_user on public.shifts(user_id) where clock_out_at is null;
create index shifts_job_idx on public.shifts(job_id, clock_in_at);
create index shifts_user_idx on public.shifts(user_id, clock_in_at);

create table public.shift_photos (
  id uuid primary key default gen_random_uuid(),
  shift_id uuid not null references public.shifts(id) on delete cascade,
  job_id uuid not null references public.jobs(id) on delete restrict,
  user_id uuid not null references public.profiles(id) on delete restrict,
  storage_path text not null unique,
  caption text check (caption is null or length(caption) <= 500),
  taken_at timestamptz not null default now()
);
create index shift_photos_shift_idx on public.shift_photos(shift_id);

create table public.settings (
  id boolean primary key default true check (id),
  company_name text not null default 'RIGID Steel & Glass',
  report_email text,
  report_frequency text not null default 'weekly' check (report_frequency in ('daily','weekly')),
  report_weekday smallint not null default 1 check (report_weekday between 0 and 6),
  report_hour smallint not null default 6 check (report_hour between 0 and 23),
  timezone text not null default 'America/Denver',
  overtime_weekly_hours numeric(5,2) not null default 40,
  auto_close_hours numeric(5,2) not null default 14,
  default_hourly_rate numeric(8,2) not null default 34
);
insert into public.settings default values;

create table public.report_runs (
  id uuid primary key default gen_random_uuid(),
  period_start timestamptz not null,
  period_end timestamptz not null,
  sent_to text,
  status text not null check (status in ('sending','sent','failed','skipped')),
  error text,
  created_at timestamptz not null default now(),
  unique (period_start, period_end)
);

-- ── Helpers ────────────────────────────────────────────────────────────
create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'owner' and active);
$$;

create or replace function public.job_is_active(j uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.jobs where id = j and status = 'active');
$$;

create or replace function public.is_active_crew() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and active);
$$;

-- New sign-ups get a crew profile. The first person ever becomes the owner.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name, role)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', ''),
          case when exists (select 1 from public.profiles) then 'crew' else 'owner' end);
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Crew may not change their own role, rate or active flag.
create or replace function public.guard_profile_update() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if; -- server jobs
  if not public.is_owner() then
    if new.role is distinct from old.role or new.hourly_rate is distinct from old.hourly_rate or new.active is distinct from old.active then
      raise exception 'Only the owner can change role, pay rate or active status';
    end if;
  end if;
  return new;
end $$;
create trigger profiles_guard before update on public.profiles
  for each row execute function public.guard_profile_update();

-- Crew can only close their own open shift, and only with server time.
create or replace function public.guard_shift_update() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if; -- server jobs (auto-close)
  if public.is_owner() then
    new.edited_by := auth.uid();
    new.edited_at := now();
    return new;
  end if;
  if old.clock_out_at is not null then
    raise exception 'This shift is closed. Ask the owner to correct it.';
  end if;
  if new.user_id <> old.user_id or new.job_id <> old.job_id or new.clock_in_at <> old.clock_in_at
     or new.in_lat is distinct from old.in_lat or new.in_lng is distinct from old.in_lng
     or new.in_on_site is distinct from old.in_on_site then
    raise exception 'Crew can only clock out, add a note or a break';
  end if;
  if new.clock_out_at is not null then
    new.clock_out_at := now();
  end if;
  return new;
end $$;
create trigger shifts_guard before update on public.shifts
  for each row execute function public.guard_shift_update();

-- Crew clock-in always uses server time.
create or replace function public.stamp_shift_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_owner() then
    new.clock_in_at := now();
    new.clock_out_at := null;
  end if;
  return new;
end $$;
create trigger shifts_stamp before insert on public.shifts
  for each row execute function public.stamp_shift_insert();

-- ── Row level security ─────────────────────────────────────────────────
alter table public.profiles enable row level security;
alter table public.jobs enable row level security;
alter table public.shifts enable row level security;
alter table public.shift_photos enable row level security;
alter table public.settings enable row level security;
alter table public.report_runs enable row level security;

create policy profiles_read on public.profiles for select using (id = auth.uid() or public.is_owner());
create policy profiles_update on public.profiles for update using (id = auth.uid() or public.is_owner());

-- Only the owner reads the jobs table (it holds money). Crew use crew_jobs below.
create policy jobs_owner_write on public.jobs for all using (public.is_owner()) with check (public.is_owner());

create policy shifts_read on public.shifts for select using (user_id = auth.uid() or public.is_owner());
create policy shifts_insert on public.shifts for insert with check (
  public.is_owner() or (user_id = auth.uid() and public.is_active_crew()
    and public.job_is_active(job_id)));
create policy shifts_update on public.shifts for update using (user_id = auth.uid() or public.is_owner());
create policy shifts_owner_delete on public.shifts for delete using (public.is_owner());

create policy photos_read on public.shift_photos for select using (user_id = auth.uid() or public.is_owner());
create policy photos_insert on public.shift_photos for insert with check (
  public.is_owner() or (user_id = auth.uid() and exists (
    select 1 from public.shifts s where s.id = shift_id and s.user_id = auth.uid() and s.job_id = shift_photos.job_id)));
create policy photos_owner_delete on public.shift_photos for delete using (public.is_owner());

create policy settings_owner on public.settings for all using (public.is_owner()) with check (public.is_owner());
create policy report_runs_owner_read on public.report_runs for select using (public.is_owner());

-- Crew read active job names and pins through this view. It runs as its owner,
-- so it can see jobs, but it never exposes money columns.
create view public.crew_jobs as
  select id, name, address, lat, lng, geofence_ft from public.jobs
  where status = 'active' and public.is_active_crew();
revoke all on public.crew_jobs from anon;

-- Owner-only job costing (hours and labor at each person's rate).
create view public.job_costs with (security_invoker = true) as
select j.id as job_id, j.name, j.status, j.contract_value, j.materials_cost, j.estimated_hours,
  coalesce(sum(greatest(extract(epoch from (coalesce(s.clock_out_at, now()) - s.clock_in_at)) / 3600 - s.break_minutes / 60.0, 0)), 0)::numeric(10,2) as hours,
  coalesce(sum(greatest(extract(epoch from (coalesce(s.clock_out_at, now()) - s.clock_in_at)) / 3600 - s.break_minutes / 60.0, 0)
    * coalesce(p.hourly_rate, (select default_hourly_rate from public.settings))), 0)::numeric(12,2) as labor_cost
from public.jobs j
left join public.shifts s on s.job_id = j.id
left join public.profiles p on p.id = s.user_id
where public.is_owner()
group by j.id;
