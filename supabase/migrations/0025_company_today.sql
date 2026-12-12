-- 'Today' for payments and expenses means the company's day, not the server's UTC day.
create or replace function public.company_today() returns date
language sql stable security definer set search_path = public as $$
  select (now() at time zone coalesce((select timezone from public.settings limit 1), 'America/Denver'))::date
$$;
alter table public.job_expenses alter column spent_on set default public.company_today();
alter table public.job_payments alter column received_on set default public.company_today();
