-- A job that has payments or expenses can't be deleted, so money records are never erased by accident.
-- (Jobs with shifts were already protected.) Finished jobs are marked done or paid instead.
alter table public.job_expenses drop constraint job_expenses_job_id_fkey,
  add constraint job_expenses_job_id_fkey foreign key (job_id) references public.jobs(id) on delete restrict;
alter table public.job_payments drop constraint job_payments_job_id_fkey,
  add constraint job_payments_job_id_fkey foreign key (job_id) references public.jobs(id) on delete restrict;
