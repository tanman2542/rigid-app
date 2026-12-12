-- Auto-close also ends a break left running, counting it up to the auto-close time.
create or replace function public.auto_close_stale_shifts() returns integer
language plpgsql security definer set search_path = public as $$
declare n integer; h integer;
begin
  select least(auto_close_hours, 24)::int into h from public.settings;
  update public.shifts s set
    clock_out_at = s.clock_in_at + make_interval(hours => h),
    break_minutes = s.break_minutes + case
      when s.break_started_at is not null and s.break_started_at < s.clock_in_at + make_interval(hours => h)
      then ceil(extract(epoch from (s.clock_in_at + make_interval(hours => h) - greatest(s.break_started_at, s.clock_in_at))) / 60)::int
      else 0 end,
    break_started_at = null,
    edit_reason = 'Auto-closed: forgot to clock out. Please check.',
    edited_at = now()
  where s.clock_out_at is null
    and now() - s.clock_in_at > make_interval(hours => h);
  get diagnostics n = row_count;
  return n;
end $$;
