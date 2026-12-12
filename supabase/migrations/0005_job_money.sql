-- Money in and out per job, owner only.
create table public.job_expenses (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs(id) on delete cascade,
  spent_on date not null default current_date,
  category text not null default 'materials' check (category in ('materials','subcontractor','equipment','permit','fuel','other')),
  amount numeric(12,2) not null check (amount >= 0),
  note text check (note is null or length(note) <= 500),
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now()
);
create index job_expenses_job_idx on public.job_expenses(job_id, spent_on);

create table public.job_payments (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs(id) on delete cascade,
  received_on date not null default current_date,
  amount numeric(12,2) not null check (amount > 0),
  method text check (method is null or method in ('check','card','ach','cash','other')),
  note text check (note is null or length(note) <= 500),
  created_at timestamptz not null default now()
);
create index job_payments_job_idx on public.job_payments(job_id, received_on);

alter table public.job_expenses enable row level security;
alter table public.job_payments enable row level security;
create policy job_expenses_owner on public.job_expenses for all using (public.is_owner()) with check (public.is_owner());
create policy job_payments_owner on public.job_payments for all using (public.is_owner()) with check (public.is_owner());
