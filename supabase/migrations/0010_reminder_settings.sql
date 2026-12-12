-- Crew phones need the auto-close time to schedule a "still on the clock?" reminder.
create or replace view public.app_settings as
  select company_name, timezone, overtime_weekly_hours, auto_close_hours from public.settings where public.is_active_crew();
revoke all on public.app_settings from anon;
grant select on public.app_settings to authenticated;
