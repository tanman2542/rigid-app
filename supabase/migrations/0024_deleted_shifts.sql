-- Owner can delete a shift (a test punch or a duplicate) with a reason. A copy is kept, so nothing vanishes without a trace.
create table public.deleted_shifts (
  id uuid primary key default gen_random_uuid(),
  shift_id uuid not null,
  user_id uuid references public.profiles(id),
  job_id uuid references public.jobs(id) on delete set null,
  clock_in_at timestamptz, clock_out_at timestamptz, break_minutes integer, note text,
  deleted_by uuid references public.profiles(id),
  reason text,
  deleted_at timestamptz not null default now()
);
alter table public.deleted_shifts enable row level security;
create policy deleted_shifts_owner_read on public.deleted_shifts for select using (public.is_owner());
revoke all on public.deleted_shifts from anon;

create or replace function public.log_shift_delete() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.deleted_shifts (shift_id, user_id, job_id, clock_in_at, clock_out_at, break_minutes, note, deleted_by, reason)
  values (old.id, old.user_id, old.job_id, old.clock_in_at, old.clock_out_at, old.break_minutes, old.note, auth.uid(),
          nullif(current_setting('rigid.delete_reason', true), ''));
  return old;
end $$;
create trigger shifts_log_delete before delete on public.shifts
  for each row execute function public.log_shift_delete();

-- The app calls this so a reason is required and photos aren't orphaned.
create or replace function public.delete_shift(p_id uuid, p_reason text) returns void
language plpgsql security invoker set search_path = public as $$
begin
  if not public.is_owner() then raise exception 'Only the owner can delete a shift'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Say why you are deleting this shift'; end if;
  if exists (select 1 from public.shift_photos where shift_id = p_id) then raise exception 'This shift has photos. Remove them first so no files are left behind.'; end if;
  perform set_config('rigid.delete_reason', left(trim(p_reason), 300), true);
  delete from public.shifts where id = p_id;
  if not found then raise exception 'Shift not found'; end if;
end $$;
revoke all on function public.delete_shift(uuid, text) from anon;
