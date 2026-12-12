-- Guard settings against typos that would break the report schedule or pay math.
create or replace function public.check_settings() returns trigger
language plpgsql as $$
begin
  if not exists (select 1 from pg_timezone_names where name = new.timezone) then
    raise exception 'Unknown time zone: %', new.timezone;
  end if;
  if new.overtime_weekly_hours < 0 or new.overtime_weekly_hours > 80 then raise exception 'Overtime threshold must be 0 to 80 hours'; end if;
  if new.auto_close_hours < 1 or new.auto_close_hours > 24 then raise exception 'Auto-close must be 1 to 24 hours'; end if;
  if new.default_hourly_rate < 0 then raise exception 'Default rate must be zero or more'; end if;
  if new.report_email is not null and length(trim(new.report_email)) = 0 then new.report_email := null; end if;
  return new;
end $$;
create trigger settings_check before insert or update on public.settings
  for each row execute function public.check_settings();
