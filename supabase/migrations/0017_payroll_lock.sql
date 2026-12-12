-- Approve a pay week: once Noah locks it, finished shifts that started before the lock can't be
-- added, changed or deleted by anyone until he unlocks it. Open shifts can still be clocked out.
alter table public.settings add column payroll_locked_before timestamptz;

create or replace function public.check_payroll_lock_setting() returns trigger
language plpgsql as $$
begin
  if new.payroll_locked_before is not null and new.payroll_locked_before > now() + interval '1 day' then
    raise exception 'You can only lock weeks that have ended.';
  end if;
  return new;
end $$;
create trigger settings_lock_check before insert or update of payroll_locked_before on public.settings
  for each row execute function public.check_payroll_lock_setting();

create or replace function public.guard_payroll_lock() returns trigger
language plpgsql security definer set search_path = public as $$
declare lk timestamptz;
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
  if (old.clock_out_at is not null and old.clock_in_at < lk) or (new.clock_in_at < lk and old.clock_in_at >= lk) then
    raise exception 'That pay week is locked (approved). Unlock it in the owner app to change it.';
  end if;
  return new;
end $$;

-- Named zz_ so it runs after the other shift triggers (which set server time on clock-in).
create trigger zz_shifts_payroll_lock before insert or update or delete on public.shifts
  for each row execute function public.guard_payroll_lock();
