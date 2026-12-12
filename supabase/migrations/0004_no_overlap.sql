-- A person can't be on two shifts at once (catches double entries and bad corrections).
create extension if not exists btree_gist;
alter table public.shifts add constraint shifts_no_overlap
  exclude using gist (user_id with =, tstzrange(clock_in_at, coalesce(clock_out_at, 'infinity'::timestamptz), '[)') with &&);
