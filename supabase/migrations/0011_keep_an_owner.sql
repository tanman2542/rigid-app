-- Never leave the company without an active owner (that would lock Noah out of everything).
create or replace function public.keep_an_owner() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.role = 'owner' and old.active and (new.role <> 'owner' or not new.active) then
    if not exists (select 1 from public.profiles where id <> old.id and role = 'owner' and active) then
      raise exception 'Make someone else the owner first. The company needs at least one active owner.';
    end if;
  end if;
  return new;
end $$;
create trigger profiles_keep_an_owner before update of role, active on public.profiles
  for each row execute function public.keep_an_owner();

-- Sensible text limits, so one bad request can't store a huge blob.
alter table public.profiles add constraint profiles_name_len check (length(full_name) <= 120);
alter table public.jobs add constraint jobs_name_len check (length(name) <= 120);
alter table public.jobs add constraint jobs_client_len check (client_name is null or length(client_name) <= 120);
alter table public.jobs add constraint jobs_address_len check (address is null or length(address) <= 300);
