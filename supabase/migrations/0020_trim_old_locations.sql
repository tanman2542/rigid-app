-- Exact GPS points are only needed for a while (to check a punch). After that the
-- on-site yes/no is enough. This clears exact coordinates on finished shifts older
-- than settings.location_keep_days (default 90). Hours, jobs and on-site flags stay.
alter table public.settings add column location_keep_days integer not null default 90
  constraint location_keep_days_range check (location_keep_days between 30 and 730);

-- Clearing coordinates is allowed in approved (locked) pay weeks: hours don't change.
create or replace function public.guard_payroll_lock() returns trigger
language plpgsql security definer set search_path = public as $$
declare lk timestamptz;
  loc text[] := array['in_lat','in_lng','in_accuracy_m','out_lat','out_lng','out_accuracy_m'];
begin
  select payroll_locked_before into lk from public.settings;
  if lk is null then return coalesce(new, old); end if;
  if tg_op = 'INSERT' then
    if new.clock_in_at < lk then raise exception 'That pay week is locked (approved). Unlock it in the owner app to change it.'; end if;
    return new;
  elsif tg_op = 'DELETE' then
    if old.clock_in_at < lk and old.clock_out_at is not null then raise exception 'That pay week is locked (approved). Unlock it in the owner app to change it.'; end if;
    return old;
  end if;
  if (to_jsonb(new) - loc) = (to_jsonb(old) - loc) then return new; end if;
  if (old.clock_out_at is not null and old.clock_in_at < lk) or (new.clock_in_at < lk and old.clock_in_at >= lk) then
    raise exception 'That pay week is locked (approved). Unlock it in the owner app to change it.';
  end if;
  return new;
end $$;

create or replace function public.trim_old_locations() returns integer
language plpgsql security definer set search_path = public as $$
declare n integer; d integer;
begin
  select location_keep_days into d from public.settings;
  update public.shifts set in_lat = null, in_lng = null, in_accuracy_m = null, out_lat = null, out_lng = null, out_accuracy_m = null
   where clock_out_at is not null and clock_out_at < now() - make_interval(days => coalesce(d, 90))
     and (in_lat is not null or out_lat is not null);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.trim_old_locations() from public, anon, authenticated;

-- Daily (needs pg_cron, like the hourly jobs in 0002):
-- select cron.schedule('trim-old-locations', '15 3 * * *', $$select public.trim_old_locations()$$);
