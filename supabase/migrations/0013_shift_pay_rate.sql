-- Save the pay rate on each shift when it starts. A raise then applies from that day on
-- and doesn't change the labor cost of past jobs.
alter table public.shifts add column pay_rate numeric(8,2) check (pay_rate is null or pay_rate >= 0);
update public.shifts s set pay_rate = p.hourly_rate from public.profiles p where p.id = s.user_id and s.pay_rate is null;

create or replace function public.stamp_shift_rate() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    -- Crew always get their profile rate. The owner (or the server) may set one, else the profile rate.
    if new.pay_rate is null or (auth.uid() is not null and not public.is_owner()) then
      new.pay_rate := (select hourly_rate from public.profiles where id = new.user_id);
    end if;
  elsif auth.uid() is not null and not public.is_owner() then
    new.pay_rate := old.pay_rate; -- crew can't change their rate
  end if;
  return new;
end $$;
create trigger shifts_stamp_rate before insert or update on public.shifts
  for each row execute function public.stamp_shift_rate();

create or replace view public.job_costs with (security_invoker = true) as
select j.id as job_id, j.name, j.status, j.contract_value, j.materials_cost, j.estimated_hours,
  coalesce(sum(greatest(extract(epoch from (coalesce(s.clock_out_at, now()) - s.clock_in_at)) / 3600 - s.break_minutes / 60.0, 0)), 0)::numeric(10,2) as hours,
  coalesce(sum(greatest(extract(epoch from (coalesce(s.clock_out_at, now()) - s.clock_in_at)) / 3600 - s.break_minutes / 60.0, 0)
    * coalesce(s.pay_rate, p.hourly_rate, (select default_hourly_rate from public.settings))), 0)::numeric(12,2) as labor_cost
from public.jobs j
left join public.shifts s on s.job_id = j.id
left join public.profiles p on p.id = s.user_id
where public.is_owner()
group by j.id;
