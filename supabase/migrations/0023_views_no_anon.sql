-- Belt and braces: signed-out visitors get no access to any view, even ones that already
-- apply row level security (job_costs runs as the caller, so it showed nothing anyway).
revoke all on public.job_costs from anon;
