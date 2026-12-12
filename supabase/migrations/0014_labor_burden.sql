-- Payroll taxes, workers' comp and similar, as a percent on top of wages, for job costing only.
alter table public.settings add column labor_burden_pct numeric(5,2) not null default 0
  check (labor_burden_pct between 0 and 100);
