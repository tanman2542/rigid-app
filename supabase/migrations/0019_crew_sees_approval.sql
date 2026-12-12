-- Crew can see whether a pay week is approved (locked), so the week screen can say so.
-- Only the lock date is added; money and email settings stay owner-only.
create or replace view public.app_settings as
  select company_name, timezone, overtime_weekly_hours, auto_close_hours, payroll_locked_before from public.settings where public.is_active_crew();
revoke all on public.app_settings from anon;
grant select on public.app_settings to authenticated;
