-- History of shift corrections: who changed a closed or open shift, from what, to what, and why.
create table public.shift_edits (
  id uuid primary key default gen_random_uuid(),
  shift_id uuid not null references public.shifts(id) on delete cascade,
  edited_by uuid references public.profiles(id),
  reason text,
  old_clock_in_at timestamptz, new_clock_in_at timestamptz,
  old_clock_out_at timestamptz, new_clock_out_at timestamptz,
  old_break_minutes integer, new_break_minutes integer,
  old_job_id uuid, new_job_id uuid,
  created_at timestamptz not null default now()
);
create index shift_edits_shift_idx on public.shift_edits(shift_id, created_at);
alter table public.shift_edits enable row level security;
create policy shift_edits_owner_read on public.shift_edits for select using (public.is_owner());
create policy shift_edits_crew_read_own on public.shift_edits for select using (
  exists (select 1 from public.shifts s where s.id = shift_id and s.user_id = auth.uid()));

-- Logged for owner corrections and server auto-closes; a crew member's own clock-out is not a correction.
create or replace function public.log_shift_edit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (auth.uid() is null or public.is_owner()) and (
       new.clock_in_at is distinct from old.clock_in_at or
       (new.clock_out_at is distinct from old.clock_out_at and (old.clock_out_at is not null or auth.uid() is null or new.user_id <> auth.uid())) or
       new.break_minutes is distinct from old.break_minutes or new.job_id is distinct from old.job_id) then
    insert into public.shift_edits (shift_id, edited_by, reason, old_clock_in_at, new_clock_in_at, old_clock_out_at, new_clock_out_at,
      old_break_minutes, new_break_minutes, old_job_id, new_job_id)
    values (new.id, auth.uid(), new.edit_reason, old.clock_in_at, new.clock_in_at, old.clock_out_at, new.clock_out_at,
      old.break_minutes, new.break_minutes, old.job_id, new.job_id);
  end if;
  return new;
end $$;
create trigger shifts_log_edit after update on public.shifts
  for each row execute function public.log_shift_edit();
