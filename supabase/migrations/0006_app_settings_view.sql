-- Non-sensitive settings every signed-in person may read (time zone, company name).
create view public.app_settings as
  select company_name, timezone, overtime_weekly_hours from public.settings where public.is_active_crew();
revoke all on public.app_settings from anon;
grant select on public.app_settings to authenticated;
