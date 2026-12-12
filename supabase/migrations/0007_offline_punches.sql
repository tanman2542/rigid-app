-- Offline punches: when a phone has no signal, the app saves the punch with the phone's time
-- and sends it later. The server accepts a phone time only if it's marked offline, not in the
-- future, and no more than 24 hours old. Offline punches are flagged for the owner.
alter table public.shifts add column offline_in boolean not null default false;
alter table public.shifts add column offline_out boolean not null default false;

create or replace function public.stamp_shift_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_owner() then
    if new.offline_in and new.clock_in_at between now() - interval '24 hours' and now() + interval '2 minutes' then
      new.clock_in_at := least(new.clock_in_at, now());
    else
      new.clock_in_at := now();
      new.offline_in := false;
    end if;
    -- An offline shift may arrive already closed (in and out both happened without signal).
    if new.clock_out_at is not null then
      if new.offline_out and new.clock_out_at > new.clock_in_at and new.clock_out_at <= now() + interval '2 minutes' then
        new.clock_out_at := least(new.clock_out_at, now());
      else
        new.clock_out_at := null;
        new.offline_out := false;
      end if;
    end if;
  end if;
  return new;
end $$;

create or replace function public.guard_shift_update() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if; -- server jobs (auto-close)
  if public.is_owner() then
    new.edited_by := auth.uid();
    new.edited_at := now();
    return new;
  end if;
  if old.clock_out_at is not null then
    raise exception 'This shift is closed. Ask the owner to correct it.';
  end if;
  if new.user_id <> old.user_id or new.job_id <> old.job_id or new.clock_in_at <> old.clock_in_at
     or new.in_lat is distinct from old.in_lat or new.in_lng is distinct from old.in_lng
     or new.in_on_site is distinct from old.in_on_site or new.offline_in is distinct from old.offline_in then
    raise exception 'Crew can only clock out, add a note or a break';
  end if;
  if new.clock_out_at is not null then
    if new.offline_out and new.clock_out_at > old.clock_in_at and new.clock_out_at <= now() + interval '2 minutes'
       and new.clock_out_at >= now() - interval '24 hours' then
      new.clock_out_at := least(new.clock_out_at, now());
    else
      new.clock_out_at := now();
      new.offline_out := false;
    end if;
  end if;
  return new;
end $$;
