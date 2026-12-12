-- Unpaid breaks: crew tap Start break / End break. The server times the break,
-- so crew can't type break minutes. Clocking out ends an open break.
alter table public.shifts add column break_started_at timestamptz;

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
     or new.in_on_site is distinct from old.in_on_site or new.offline_in is distinct from old.offline_in
     or new.edit_reason is distinct from old.edit_reason or new.edited_by is distinct from old.edited_by then
    raise exception 'Crew can only clock out, add a note or take a break';
  end if;

  -- Breaks are timed by the server.
  new.break_minutes := old.break_minutes;
  if old.break_started_at is null and new.break_started_at is not null then
    new.break_started_at := now();
  elsif old.break_started_at is not null and (new.break_started_at is null or new.clock_out_at is not null) then
    new.break_minutes := old.break_minutes + ceil(extract(epoch from (now() - old.break_started_at)) / 60)::int;
    new.break_started_at := null;
  else
    new.break_started_at := old.break_started_at;
  end if;

  if new.clock_out_at is not null then
    if new.offline_out and new.clock_out_at > old.clock_in_at and new.clock_out_at <= now() + interval '2 minutes'
       and new.clock_out_at >= now() - interval '24 hours' then
      new.clock_out_at := least(new.clock_out_at, now());
    else
      new.clock_out_at := now();
      new.offline_out := false;
    end if;
  end if;
  return new;
end $$;
