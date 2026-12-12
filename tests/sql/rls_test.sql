\set ON_ERROR_STOP 1
-- Helper: act as a user
create or replace function pg_temp.act(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), false); execute 'set role ' || case when u is null then 'postgres' else 'authenticated' end; end $$;
create table if not exists public._results (name text, ok boolean, detail text);
grant all on public._results to authenticated, anon;

create or replace function pg_temp.check(name text, ok boolean, detail text default '') returns void language sql as $$ insert into public._results values (name, ok, detail) $$;

-- Seed: first user becomes owner, others crew
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-000000000001', 'owner@x.test', '{"full_name":"Noah"}'),
 ('00000000-0000-0000-0000-000000000002', 'a@x.test', '{"full_name":"Alex"}'),
 ('00000000-0000-0000-0000-000000000003', 'b@x.test', '{"full_name":"Sam"}'),
 ('00000000-0000-0000-0000-000000000004', 'c@x.test', '{"full_name":"Offline Olly"}');
select pg_temp.check('first user is owner', (select role from profiles where id='00000000-0000-0000-0000-000000000001') = 'owner');
select pg_temp.check('later users are crew', (select role from profiles where id='00000000-0000-0000-0000-000000000002') = 'crew');
insert into jobs (id, name, contract_value, status) values
 ('10000000-0000-0000-0000-000000000001', 'Park City railing', 20000, 'active'),
 ('10000000-0000-0000-0000-000000000002', 'Old job', 5000, 'paid');

update profiles set hourly_rate = 30 where id = '00000000-0000-0000-0000-000000000002';

-- Crew A
select pg_temp.act('00000000-0000-0000-0000-000000000002');
select pg_temp.check('crew cannot read jobs table (money)', (select count(*) from jobs) = 0);
select pg_temp.check('crew sees active jobs in crew_jobs', (select count(*) from crew_jobs) = 1);
insert into shifts (user_id, job_id, clock_in_at, pay_rate) values ('00000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '2020-01-01', 999);
select pg_temp.check('crew clock-in uses server time', (select clock_in_at > now() - interval '1 minute' from shifts where user_id = auth.uid()));
select pg_temp.check('shift saves the profile pay rate, not one crew send', (select pay_rate = 30 from shifts where user_id = auth.uid()));
update shifts set pay_rate = 500 where user_id = auth.uid();
select pg_temp.check('crew cannot change a shift pay rate', (select pay_rate = 30 from shifts where user_id = auth.uid()));
do $$ begin
  insert into shifts (user_id, job_id) values ('00000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001');
  perform pg_temp.check('only one open shift', false);
exception when unique_violation then perform pg_temp.check('only one open shift', true); end $$;
do $$ begin
  insert into shifts (user_id, job_id) values ('00000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001');
  perform pg_temp.check('crew cannot clock in someone else', false);
exception when insufficient_privilege then perform pg_temp.check('crew cannot clock in someone else', true); end $$;
do $$ begin
  update profiles set hourly_rate = 99 where id = auth.uid();
  perform pg_temp.check('crew cannot raise own rate', false);
exception when raise_exception then perform pg_temp.check('crew cannot raise own rate', true); end $$;
update profiles set location_consent_at = now() where id = auth.uid();
select pg_temp.check('crew can record location consent', (select location_consent_at is not null from profiles where id = auth.uid()));
select pg_temp.check('crew sees only own profile', (select count(*) from profiles) = 1);
update shifts set break_minutes = 500 where user_id = auth.uid() and clock_out_at is null;
select pg_temp.check('crew cannot type break minutes', (select break_minutes = 0 from shifts where user_id = auth.uid() and clock_out_at is null));
update shifts set break_started_at = '2000-01-01' where user_id = auth.uid() and clock_out_at is null;
select pg_temp.check('break start uses server time', (select break_started_at > now() - interval '1 minute' from shifts where user_id = auth.uid() and clock_out_at is null));
update shifts set break_started_at = null where user_id = auth.uid() and clock_out_at is null;
select pg_temp.check('ending a break adds timed minutes', (select break_minutes = 1 and break_started_at is null from shifts where user_id = auth.uid() and clock_out_at is null));
do $$ begin
  update shifts set edit_reason = 'self-approved' where user_id = auth.uid() and clock_out_at is null;
  perform pg_temp.check('crew cannot write an edit reason', false);
exception when raise_exception then perform pg_temp.check('crew cannot write an edit reason', true); end $$;
update shifts set clock_out_at = '2099-01-01', note = 'done' where user_id = auth.uid() and clock_out_at is null;
-- clock_out set to now(), so equal to clock_in within the same transaction is impossible: tests run in autocommit
select pg_temp.check('crew clock-out uses server time', (select clock_out_at < now() + interval '1 minute' from shifts where user_id = auth.uid()));
do $$ begin
  update shifts set note = 'changed later' where user_id = auth.uid();
  perform pg_temp.check('crew cannot edit closed shift', false);
exception when raise_exception then perform pg_temp.check('crew cannot edit closed shift', true); end $$;
do $$ begin
  insert into shifts (user_id, job_id) values ('00000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002');
  perform pg_temp.check('crew cannot clock in to closed job', false);
exception when insufficient_privilege then perform pg_temp.check('crew cannot clock in to closed job', true); end $$;
select pg_temp.check('crew cannot read settings', (select count(*) from settings) = 0);
select pg_temp.check('crew can read time zone', (select timezone from app_settings) = 'America/Denver');
select pg_temp.check('crew can read auto-close hours', (select auto_close_hours from app_settings) between 4 and 24);
select pg_temp.check('crew cannot read report email', not exists (select 1 from information_schema.columns where table_name = 'app_settings' and column_name = 'report_email'));
select pg_temp.check('crew sees no job costs', (select count(*) from job_costs) = 0);

-- Offline punches (crew C)
select pg_temp.act('00000000-0000-0000-0000-000000000004');
insert into shifts (user_id, job_id, clock_in_at, offline_in) values ('00000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000001', now() - interval '3 hours', true);
select pg_temp.check('offline clock-in keeps phone time', (select now() - clock_in_at between interval '2 hours 59 minutes' and interval '3 hours 1 minute' and offline_in from shifts where user_id = auth.uid() and clock_out_at is null));
update shifts set clock_out_at = now() - interval '1 hour', offline_out = true where user_id = auth.uid() and clock_out_at is null;
select pg_temp.check('offline clock-out keeps phone time', (select count(*) = 1 from shifts where user_id = auth.uid() and offline_out and now() - clock_out_at > interval '59 minutes'));
insert into shifts (user_id, job_id, clock_in_at, offline_in) values ('00000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000001', now() - interval '3 days', true);
select pg_temp.check('offline time older than 24h is replaced by server time', (select clock_in_at > now() - interval '1 minute' and not offline_in from shifts where user_id = auth.uid() and clock_out_at is null));
insert into shifts (user_id, job_id, clock_in_at, clock_out_at, offline_in, offline_out) values ('00000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000001', now() - interval '9 hours', now() - interval '8 hours', true, true);
select pg_temp.check('offline shift can arrive already closed', (select count(*) = 1 from shifts where user_id = auth.uid() and offline_in and offline_out and now() - clock_in_at > interval '8 hours'));
update shifts set clock_out_at = now() + interval '5 hours', offline_out = true where user_id = auth.uid() and clock_out_at is null;
select pg_temp.check('future clock-out is replaced by server time', (select count(*) = 0 from shifts where user_id = auth.uid() and clock_out_at > now() + interval '1 minute'));

-- Crew B can't see A's shift
select pg_temp.act('00000000-0000-0000-0000-000000000003');
select pg_temp.check('crew cannot read others correction history', (select count(*) from shift_edits) = 0);
select pg_temp.check('crew cannot see others shifts', (select count(*) from shifts) = 0);
insert into storage.objects (bucket_id, name) values ('job-photos', '00000000-0000-0000-0000-000000000003/s/p.jpg');
do $$ begin
  insert into storage.objects (bucket_id, name) values ('job-photos', '00000000-0000-0000-0000-000000000002/s/p.jpg');
  perform pg_temp.check('crew cannot upload into another folder', false);
exception when insufficient_privilege then perform pg_temp.check('crew cannot upload into another folder', true); end $$;

-- Owner
select pg_temp.act('00000000-0000-0000-0000-000000000001');
select pg_temp.check('owner reads all jobs', (select count(*) from jobs) = 2);
select pg_temp.check('owner sees all shifts', (select count(distinct user_id) from shifts) = 2);
update shifts set clock_in_at = now() - interval '8 hours', edit_reason = 'fix' where user_id = '00000000-0000-0000-0000-000000000002';
select pg_temp.check('owner correction is logged with reason', (select count(*) = 1 and bool_and(reason = 'fix') from shift_edits));
select pg_temp.check('crew own clock-out not logged as a correction', (select count(*) from shift_edits where edited_by = '00000000-0000-0000-0000-000000000002') = 0);
select pg_temp.check('owner edit is stamped', (select edited_by = auth.uid() and edited_at is not null from shifts where user_id = '00000000-0000-0000-0000-000000000002'));
insert into job_expenses (job_id, amount, category) values ('10000000-0000-0000-0000-000000000001', 1200, 'materials');
insert into job_payments (job_id, amount, method) values ('10000000-0000-0000-0000-000000000001', 10000, 'check');
select pg_temp.check('owner records expenses and payments', (select count(*) from job_expenses) = 1 and (select count(*) from job_payments) = 1);
do $$ begin
  insert into job_payments (job_id, amount) values ('10000000-0000-0000-0000-000000000001', 0);
  perform pg_temp.check('zero payment rejected', false);
exception when check_violation then perform pg_temp.check('zero payment rejected', true); end $$;
insert into shifts (user_id, job_id, clock_in_at, clock_out_at, edit_reason) values ('00000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '2026-01-05 14:00+00', '2026-01-05 22:00+00', 'Added by owner: phone died');
select pg_temp.check('owner can add a missed shift with past times', (select count(*) = 1 from shifts where edit_reason like 'Added by owner%' and clock_in_at = '2026-01-05 14:00+00'));
do $$ begin
  update settings set timezone = 'America/Denvr';
  perform pg_temp.check('bad time zone rejected', false);
exception when raise_exception then perform pg_temp.check('bad time zone rejected', true); end $$;
update settings set report_email = '  ';
select pg_temp.check('blank report email becomes none', (select report_email is null from settings));
update settings set report_email = 'noah@x.test';
select pg_temp.check('owner updates settings', (select report_email = 'noah@x.test' from settings));
do $$ begin
  update settings set labor_burden_pct = 150;
  perform pg_temp.check('labor burden over 100% rejected', false);
exception when check_violation then perform pg_temp.check('labor burden over 100% rejected', true); end $$;
select pg_temp.check('job costs show hours', (select hours from job_costs where name = 'Park City railing') = (select round(sum(extract(epoch from (clock_out_at - clock_in_at)) / 3600 - break_minutes / 60.0)::numeric, 2) from shifts where clock_out_at is not null and job_id = '10000000-0000-0000-0000-000000000001'));
select pg_temp.check('owner sees all photos in storage', (select count(*) from storage.objects) = 1);

-- Crew can't see money
select pg_temp.act('00000000-0000-0000-0000-000000000002');
select pg_temp.check('crew cannot see expenses or payments', (select count(*) from job_expenses) + (select count(*) from job_payments) = 0);
do $$ begin
  insert into job_payments (job_id, amount) values ('10000000-0000-0000-0000-000000000001', 5);
  perform pg_temp.check('crew cannot add payments', false);
exception when insufficient_privilege then perform pg_temp.check('crew cannot add payments', true); end $$;

-- Server: auto-close a forgotten shift
select pg_temp.act(null);
insert into shifts (user_id, job_id, clock_in_at, break_started_at) values ('00000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', now() - interval '20 hours', now() - interval '7 hours');
select pg_temp.check('auto-close closes stale shift', public.auto_close_stale_shifts() = 1);
select pg_temp.check('auto-close ends a running break and counts it', (select break_started_at is null and break_minutes = 60 from shifts where user_id = '00000000-0000-0000-0000-000000000003'));
select pg_temp.check('auto-close is logged', (select count(*) from shift_edits where reason like 'Auto-closed%') = 1);
select pg_temp.check('auto-close sets 14h', (select clock_out_at - clock_in_at = interval '14 hours' from shifts where user_id = '00000000-0000-0000-0000-000000000003'));
do $$ begin
  insert into shifts (user_id, job_id, clock_in_at, clock_out_at) values ('00000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', now() - interval '30 hours', now());
  perform pg_temp.check('shift over 24h rejected', false);
exception when check_violation then perform pg_temp.check('shift over 24h rejected', true); end $$;
-- Overlap guard (as owner)
select pg_temp.act('00000000-0000-0000-0000-000000000001');
do $$ begin
  insert into shifts (user_id, job_id, clock_in_at, clock_out_at) select user_id, job_id, clock_in_at + interval '1 hour', clock_out_at - interval '1 hour' from shifts where user_id = '00000000-0000-0000-0000-000000000003' limit 1;
  perform pg_temp.check('overlapping shifts rejected', false);
exception when exclusion_violation then perform pg_temp.check('overlapping shifts rejected', true); end $$;
insert into shifts (user_id, job_id, clock_in_at, clock_out_at) select user_id, job_id, clock_out_at, clock_out_at + interval '1 hour' from shifts where user_id = '00000000-0000-0000-0000-000000000003' limit 1;
select pg_temp.check('back-to-back shifts allowed', (select count(*) from shifts where user_id = '00000000-0000-0000-0000-000000000003') = 2);
-- A raise doesn't rewrite old shifts
select pg_temp.act('00000000-0000-0000-0000-000000000001');
update profiles set hourly_rate = 45 where id = '00000000-0000-0000-0000-000000000002';
select pg_temp.check('raise keeps old shift rates', (select bool_and(pay_rate = 30) from shifts where user_id = '00000000-0000-0000-0000-000000000002' and clock_in_at < now() - interval '1 minute'));
select pg_temp.check('job costs use the shift rate', (select labor_cost from job_costs where name = 'Park City railing') = (select round(sum((extract(epoch from (s.clock_out_at - s.clock_in_at)) / 3600 - s.break_minutes / 60.0) * coalesce(s.pay_rate, 34))::numeric, 2) from shifts s where s.clock_out_at is not null and s.job_id = '10000000-0000-0000-0000-000000000001') or exists (select 1 from shifts where clock_out_at is null and job_id = '10000000-0000-0000-0000-000000000001'));

-- The last owner can't be switched off or demoted
select pg_temp.act('00000000-0000-0000-0000-000000000001');
do $$ begin
  update profiles set active = false where id = '00000000-0000-0000-0000-000000000001';
  perform pg_temp.check('last owner cannot be switched off', false);
exception when raise_exception then perform pg_temp.check('last owner cannot be switched off', true); end $$;
do $$ begin
  update profiles set role = 'crew' where id = '00000000-0000-0000-0000-000000000001';
  perform pg_temp.check('last owner cannot be demoted', false);
exception when raise_exception then perform pg_temp.check('last owner cannot be demoted', true); end $$;
do $$ begin
  insert into jobs (name) values (repeat('x', 200));
  perform pg_temp.check('job name length capped', false);
exception when check_violation then perform pg_temp.check('job name length capped', true); end $$;
-- Photo take-back: crew can delete their own photo for 24 hours, nobody else's, never older ones
select pg_temp.act('00000000-0000-0000-0000-000000000002');
insert into shift_photos (shift_id, job_id, user_id, storage_path)
  select id, job_id, user_id, '00000000-0000-0000-0000-000000000002/' || id || '/new.jpg' from shifts where user_id = auth.uid() order by clock_in_at limit 1;
select pg_temp.act(null);
insert into shift_photos (shift_id, job_id, user_id, storage_path, taken_at)
  select id, job_id, user_id, '00000000-0000-0000-0000-000000000002/' || id || '/old.jpg', now() - interval '3 days' from shifts where user_id = '00000000-0000-0000-0000-000000000002' order by clock_in_at limit 1;
select pg_temp.act('00000000-0000-0000-0000-000000000003');
delete from shift_photos where storage_path like '%/new.jpg';
select pg_temp.act(null);
select pg_temp.check('crew cannot delete another person''s photo', (select count(*) from shift_photos where storage_path like '%/new.jpg') = 1);
select pg_temp.act('00000000-0000-0000-0000-000000000002');
delete from shift_photos where storage_path like '%/old.jpg';
delete from shift_photos where storage_path like '%/new.jpg';
select pg_temp.act(null);
select pg_temp.check('crew can take back their own photo within a day', (select count(*) from shift_photos where storage_path like '%/new.jpg') = 0);
select pg_temp.check('crew cannot delete their photo after a day', (select count(*) from shift_photos where storage_path like '%/old.jpg') = 1);
select pg_temp.act(null);
select pg_temp.check('photo bucket is private and limited to pictures under 10 MB', (select not public and file_size_limit = 10485760 and allowed_mime_types = array['image/jpeg','image/png','image/heic'] from storage.buckets where id = 'job-photos'));
-- Payroll lock: approved weeks can't change until unlocked
select pg_temp.act('00000000-0000-0000-0000-000000000001');
insert into shifts (user_id, job_id, clock_in_at, clock_out_at) values
  ('00000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000001', now() - interval '30 days', now() - interval '30 days' + interval '4 hours');
update settings set payroll_locked_before = now() - interval '10 days';
do $$ begin
  update shifts set clock_out_at = clock_out_at + interval '1 hour' where user_id = '00000000-0000-0000-0000-000000000004' and clock_in_at < now() - interval '29 days';
  perform pg_temp.check('locked week: owner cannot change a finished shift', false);
exception when raise_exception then perform pg_temp.check('locked week: owner cannot change a finished shift', true); end $$;
do $$ begin
  insert into shifts (user_id, job_id, clock_in_at, clock_out_at) values ('00000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000001', now() - interval '20 days', now() - interval '20 days' + interval '1 hour');
  perform pg_temp.check('locked week: no adding shifts', false);
exception when raise_exception then perform pg_temp.check('locked week: no adding shifts', true); end $$;
do $$ begin
  delete from shifts where user_id = '00000000-0000-0000-0000-000000000004' and clock_in_at < now() - interval '29 days';
  perform pg_temp.check('locked week: no deleting shifts', false);
exception when raise_exception then perform pg_temp.check('locked week: no deleting shifts', true); end $$;
insert into shifts (user_id, job_id, clock_in_at, clock_out_at) values ('00000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000001', now() - interval '5 days', now() - interval '5 days' + interval '1 hour');
select pg_temp.check('after the lock, shifts can still be added', (select count(*) from shifts where user_id = '00000000-0000-0000-0000-000000000004' and clock_in_at > now() - interval '6 days' and clock_in_at < now() - interval '4 days') = 1);
do $$ begin
  update settings set payroll_locked_before = now() + interval '3 days';
  perform pg_temp.check('cannot lock a week that has not ended', false);
exception when raise_exception then perform pg_temp.check('cannot lock a week that has not ended', true); end $$;
update settings set payroll_locked_before = null;
update shifts set clock_out_at = clock_out_at + interval '1 hour' where user_id = '00000000-0000-0000-0000-000000000004' and clock_in_at < now() - interval '29 days';
select pg_temp.check('unlocking allows changes again', (select clock_out_at - clock_in_at = interval '5 hours' from shifts where user_id = '00000000-0000-0000-0000-000000000004' and clock_in_at < now() - interval '29 days'));
-- Job notes: crew see crew notes, never private notes
select pg_temp.act('00000000-0000-0000-0000-000000000001');
update jobs set crew_notes = 'Gate code at the office', owner_notes = 'Client slow to pay' where id = '10000000-0000-0000-0000-000000000001';
do $$ begin
  update jobs set start_date = '2026-12-10', due_date = '2026-12-01' where id = '10000000-0000-0000-0000-000000000001';
  perform pg_temp.check('due date before start date rejected', false);
exception when check_violation then perform pg_temp.check('due date before start date rejected', true); end $$;
select pg_temp.act('00000000-0000-0000-0000-000000000003');
select pg_temp.check('crew see crew notes for active jobs', (select crew_notes from crew_jobs where id = '10000000-0000-0000-0000-000000000001') = 'Gate code at the office');
select pg_temp.check('crew job view has no private notes or money', not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'crew_jobs' and column_name in ('owner_notes', 'contract_value', 'materials_cost')));
-- Crew can't approve pay weeks or touch private job notes
select pg_temp.act('00000000-0000-0000-0000-000000000003');
do $$ begin update settings set payroll_locked_before = now() - interval '2 days'; exception when insufficient_privilege then null; end $$;
do $$ begin update jobs set owner_notes = 'crew wrote this', crew_notes = 'crew wrote this' where id = '10000000-0000-0000-0000-000000000001'; exception when insufficient_privilege then null; end $$;
select pg_temp.act('00000000-0000-0000-0000-000000000001');
select pg_temp.check('crew cannot lock or unlock payroll', (select payroll_locked_before is null from settings limit 1));
select pg_temp.check('crew cannot change job notes', (select owner_notes = 'Client slow to pay' and crew_notes = 'Gate code at the office' from jobs where id = '10000000-0000-0000-0000-000000000001'));
-- Crew see whether a week is approved, but nothing else new
select pg_temp.act('00000000-0000-0000-0000-000000000003');
select pg_temp.check('crew can see the approved-through date', exists (select 1 from information_schema.columns where table_name = 'app_settings' and column_name = 'payroll_locked_before'));
select pg_temp.check('crew still cannot see pay or email settings', not exists (select 1 from information_schema.columns where table_name = 'app_settings' and column_name in ('default_hourly_rate', 'report_email', 'labor_burden_pct')));
-- Switched-off crew and signed-out visitors get nothing
select pg_temp.act(null);
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-000000000005', 'd@x.test', '{"full_name":"Former Fran"}');
select pg_temp.act('00000000-0000-0000-0000-000000000001');
update profiles set active = false where id = '00000000-0000-0000-0000-000000000005';
select pg_temp.act('00000000-0000-0000-0000-000000000005');
select pg_temp.check('switched-off crew see no jobs', not exists (select 1 from crew_jobs));
select pg_temp.check('switched-off crew see no settings', not exists (select 1 from app_settings));
do $$ begin
  insert into shifts (user_id, job_id, clock_in_at) values ('00000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000001', now());
  perform pg_temp.check('switched-off crew cannot clock in', false);
exception when insufficient_privilege or check_violation or raise_exception then perform pg_temp.check('switched-off crew cannot clock in', true); end $$;
select pg_temp.act(null);
set role anon;
do $$ declare n int := 0; begin
  begin select count(*) into n from jobs; exception when insufficient_privilege then n := 0; end;
  perform pg_temp.check('signed-out visitors cannot read jobs', n = 0);
  n := 0;
  begin select count(*) into n from shifts; exception when insufficient_privilege then n := 0; end;
  perform pg_temp.check('signed-out visitors cannot read shifts', n = 0);
  n := 0;
  begin select count(*) into n from profiles; exception when insufficient_privilege then n := 0; end;
  perform pg_temp.check('signed-out visitors cannot read people', n = 0);
  n := 0;
  begin select count(*) into n from job_costs; exception when insufficient_privilege then n := -1; end;
  perform pg_temp.check('signed-out visitors cannot read job money', n = -1);
  n := 0;
  begin select count(*) into n from crew_shift_jobs; exception when insufficient_privilege then n := -1; end;
  perform pg_temp.check('signed-out visitors cannot read job names', n = -1);
end $$;
-- Old exact locations are cleared; hours and on-site flags stay, even in locked weeks
select pg_temp.act(null);
insert into shifts (id, user_id, job_id, clock_in_at, clock_out_at, in_lat, in_lng, in_on_site, out_lat, out_lng, out_on_site) values
  ('30000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', now() - interval '200 days', now() - interval '200 days' + interval '8 hours', 40.6, -111.5, true, 40.6, -111.5, false),
  ('30000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', now() - interval '10 days' - interval '9 hours', now() - interval '10 days', 40.6, -111.5, true, 40.6, -111.5, true);
update settings set payroll_locked_before = now() - interval '2 days';
create temp table trimmed as select public.trim_old_locations() as n;
grant select on trimmed to authenticated;
select pg_temp.check('location trim clears only old shifts', (select n from trimmed) >= 1 and (select in_lat is null and out_lng is null and in_on_site and out_on_site = false and clock_out_at - clock_in_at = interval '8 hours' from shifts where id = '30000000-0000-0000-0000-000000000001'));
select pg_temp.check('recent shifts keep their exact location', (select in_lat is not null from shifts where id = '30000000-0000-0000-0000-000000000002'));
update settings set payroll_locked_before = null;
select pg_temp.act('00000000-0000-0000-0000-000000000002');
do $$ declare n int; begin
  begin perform public.trim_old_locations(); n := 1; exception when insufficient_privilege then n := 0; end;
  perform pg_temp.check('crew cannot run the location trim', n = 0);
end $$;
-- Job assignments: owner assigns, crew see only their own, and it sorts their list
select pg_temp.act('00000000-0000-0000-0000-000000000001');
insert into job_assignments (job_id, user_id) values ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002');
select pg_temp.act('00000000-0000-0000-0000-000000000002');
select pg_temp.check('assigned crew see the job marked as theirs', (select assigned from crew_jobs where id = '10000000-0000-0000-0000-000000000001'));
select pg_temp.act('00000000-0000-0000-0000-000000000003');
select pg_temp.check('other crew see the job as not assigned to them', (select not assigned from crew_jobs where id = '10000000-0000-0000-0000-000000000001'));
select pg_temp.check('crew cannot see who else is assigned', not exists (select 1 from job_assignments));
do $$ begin
  insert into job_assignments (job_id, user_id) values ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000003');
  perform pg_temp.check('crew cannot assign themselves', false);
exception when insufficient_privilege then perform pg_temp.check('crew cannot assign themselves', true); end $$;
-- Finished jobs keep their name on the crew's own shifts
select pg_temp.act(null);
insert into jobs (id, name, contract_value, status) values ('10000000-0000-0000-0000-000000000098', 'Old finished job', 9999, 'done');
insert into shifts (user_id, job_id, clock_in_at, clock_out_at) values ('00000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000098', '2019-06-01 08:00', '2019-06-01 16:00');
select pg_temp.act('00000000-0000-0000-0000-000000000002');
select pg_temp.check('crew see the name of a finished job they worked', (select name from crew_shift_jobs where id = '10000000-0000-0000-0000-000000000098') = 'Old finished job');
select pg_temp.check('crew_shift_jobs shows only id and name', (select count(*) from information_schema.columns where table_name = 'crew_shift_jobs') = 2);
select pg_temp.act('00000000-0000-0000-0000-000000000003');
select pg_temp.check('crew do not see jobs only others worked', not exists (select 1 from crew_shift_jobs where id = '10000000-0000-0000-0000-000000000098'));
-- A job closed mid-shift must not trap anyone on the clock
select pg_temp.act(null);
insert into jobs (id, name, status) values ('10000000-0000-0000-0000-000000000097', 'Closing today', 'active');
update shifts set clock_out_at = now() where user_id = '00000000-0000-0000-0000-000000000004' and clock_out_at is null;
select pg_temp.act('00000000-0000-0000-0000-000000000004');
insert into shifts (user_id, job_id, clock_in_at) values ('00000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000097', now() - interval '1 hour');
select pg_temp.act('00000000-0000-0000-0000-000000000001');
update jobs set status = 'done' where id = '10000000-0000-0000-0000-000000000097';
select pg_temp.act('00000000-0000-0000-0000-000000000004');
do $$ begin
  update shifts set clock_out_at = now() where user_id = '00000000-0000-0000-0000-000000000004' and job_id = '10000000-0000-0000-0000-000000000097' and clock_out_at is null;
  perform pg_temp.check('crew can clock out after the job was closed', exists (select 1 from shifts where job_id = '10000000-0000-0000-0000-000000000097' and clock_out_at is not null));
exception when others then perform pg_temp.check('crew can clock out after the job was closed', false, sqlerrm); end $$;
-- Crew can read the history of their own corrected shifts (shown on their week screen), nobody else's
select pg_temp.act('00000000-0000-0000-0000-000000000002');
select pg_temp.check('crew read their own correction history', (select count(*) from shift_edits where reason = 'fix') >= 1);
select pg_temp.act('00000000-0000-0000-0000-000000000003');
select pg_temp.check('other crew cannot read that history', (select count(*) from shift_edits where reason = 'fix') = 0);
do $$ begin
  insert into shift_edits (shift_id, reason) select id, 'fake' from shifts where user_id = '00000000-0000-0000-0000-000000000003' limit 1;
  perform pg_temp.check('crew cannot write fake history', (select count(*) from shift_edits where reason = 'fake') = 0);
exception when insufficient_privilege then perform pg_temp.check('crew cannot write fake history', true); end $$;
-- Report send log: owner only (it holds the report email address)
select pg_temp.act(null);
insert into report_runs (period_start, period_end, sent_to, status, error) values ('2026-01-01', '2026-01-02', 'boss@x.test', 'failed', 'bad address');
select pg_temp.act('00000000-0000-0000-0000-000000000001');
select pg_temp.check('owner sees the report send log', (select count(*) from report_runs where status = 'failed') = 1);
select pg_temp.act('00000000-0000-0000-0000-000000000002');
select pg_temp.check('crew cannot see the report send log', (select count(*) from report_runs) = 0);
do $$ begin
  insert into report_runs (period_start, period_end, status) values ('2026-02-01', '2026-02-02', 'sent');
  perform pg_temp.check('crew cannot write the report send log', false);
exception when insufficient_privilege then perform pg_temp.check('crew cannot write the report send log', true); end $$;
-- The job list's crew lineup: owner reads assignments joined to names
select pg_temp.act('00000000-0000-0000-0000-000000000001');
select pg_temp.check('owner sees the crew lineup with names', exists (select 1 from job_assignments a join profiles p on p.id = a.user_id where p.full_name is not null));
select pg_temp.act(null);
insert into jobs (id, name) values ('10000000-0000-0000-0000-000000000099', 'Throwaway job');
insert into job_assignments (job_id, user_id) values ('10000000-0000-0000-0000-000000000099', '00000000-0000-0000-0000-000000000002');
delete from jobs where id = '10000000-0000-0000-0000-000000000099';
select pg_temp.check('deleting a job removes its assignments', not exists (select 1 from job_assignments where job_id = '10000000-0000-0000-0000-000000000099'));
-- Self-promotion: crew try to change who they are; postgres checks nothing moved
select pg_temp.act('00000000-0000-0000-0000-000000000002');
do $$ begin update profiles set role = 'owner' where id = auth.uid(); exception when others then null; end $$;
select pg_temp.act('00000000-0000-0000-0000-000000000005');
do $$ begin update profiles set active = true where id = auth.uid(); exception when others then null; end $$;
select pg_temp.act('00000000-0000-0000-0000-000000000003');
do $$ begin update profiles set full_name = 'Hacked' where id = '00000000-0000-0000-0000-000000000002'; exception when others then null; end $$;
select pg_temp.act(null);
select pg_temp.check('crew cannot make themselves owner', (select role from profiles where id = '00000000-0000-0000-0000-000000000002') = 'crew');
select pg_temp.check('switched-off crew cannot switch themselves back on', (select active from profiles where id = '00000000-0000-0000-0000-000000000005') = false);
select pg_temp.check('crew cannot rename someone else', (select full_name from profiles where id = '00000000-0000-0000-0000-000000000002') <> 'Hacked');
-- Time fraud on an open shift: crew try to move their own clock-in or job
select pg_temp.act(null);
insert into shifts (id, user_id, job_id, clock_in_at) values ('20000000-0000-0000-0000-000000000153', '00000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', now() - interval '1 hour');
select pg_temp.act('00000000-0000-0000-0000-000000000003');
do $$ begin update shifts set clock_in_at = now() - interval '9 hours' where id = '20000000-0000-0000-0000-000000000153'; exception when others then null; end $$;
do $$ begin update shifts set job_id = '10000000-0000-0000-0000-000000000002' where id = '20000000-0000-0000-0000-000000000153'; exception when others then null; end $$;
do $$ begin update shifts set user_id = '00000000-0000-0000-0000-000000000002' where id = '20000000-0000-0000-0000-000000000153'; exception when others then null; end $$;
do $$ begin delete from shifts where id = '20000000-0000-0000-0000-000000000153'; exception when others then null; end $$;
select pg_temp.act(null);
select pg_temp.check('crew cannot move their own clock-in earlier', (select clock_in_at > now() - interval '2 hours' from shifts where id = '20000000-0000-0000-0000-000000000153'));
select pg_temp.check('crew cannot move an open shift to another job', (select job_id = '10000000-0000-0000-0000-000000000001' from shifts where id = '20000000-0000-0000-0000-000000000153'));
select pg_temp.check('crew cannot hand their shift to someone else', (select user_id = '00000000-0000-0000-0000-000000000003' from shifts where id = '20000000-0000-0000-0000-000000000153'));
select pg_temp.check('crew cannot delete their own shift', exists (select 1 from shifts where id = '20000000-0000-0000-0000-000000000153'));
delete from shifts where id = '20000000-0000-0000-0000-000000000153';
-- Signed-out visitors: the rest of the private tables
select pg_temp.act(null);
set role anon;
do $$ declare n int; t text; begin
  foreach t in array array['settings','job_expenses','job_payments','shift_edits','shift_photos','report_runs','job_assignments','crew_jobs','app_settings'] loop
    n := 0;
    begin execute format('select count(*) from public.%I', t) into n; exception when insufficient_privilege then n := 0; end;
    perform pg_temp.check('signed-out visitors cannot read ' || t, n = 0);
  end loop;
  n := 0;
  begin select count(*) into n from storage.objects; exception when insufficient_privilege then n := 0; end;
  perform pg_temp.check('signed-out visitors cannot list photos', n = 0);
end $$;
reset role;
-- Deleting a shift: owner only, reason required, copy kept
select pg_temp.act(null);
insert into shifts (id, user_id, job_id, clock_in_at, clock_out_at) values ('20000000-0000-0000-0000-000000000173', '00000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000001', now() - interval '200 days', now() - interval '200 days' + interval '5 minutes');
select pg_temp.act('00000000-0000-0000-0000-000000000002');
do $$ begin perform public.delete_shift('20000000-0000-0000-0000-000000000173', 'mine'); exception when others then null; end $$;
do $$ begin delete from shifts where id = '20000000-0000-0000-0000-000000000173'; exception when others then null; end $$;
select pg_temp.act('00000000-0000-0000-0000-000000000001');
do $$ begin perform public.delete_shift('20000000-0000-0000-0000-000000000173', '  '); exception when others then null; end $$;
select pg_temp.act(null);
select pg_temp.check('crew cannot delete a shift through the delete tool', exists (select 1 from shifts where id = '20000000-0000-0000-0000-000000000173'));
select pg_temp.act('00000000-0000-0000-0000-000000000001');
select public.delete_shift('20000000-0000-0000-0000-000000000173', 'Test punch');
select pg_temp.check('owner can delete a shift with a reason', not exists (select 1 from shifts where id = '20000000-0000-0000-0000-000000000173'));
select pg_temp.check('a deleted shift is kept with who and why', exists (select 1 from deleted_shifts where shift_id = '20000000-0000-0000-0000-000000000173' and reason = 'Test punch' and deleted_by = '00000000-0000-0000-0000-000000000001'));
select pg_temp.act('00000000-0000-0000-0000-000000000002');
select pg_temp.check('crew cannot read deleted shifts', (select count(*) from deleted_shifts) = 0);
select pg_temp.act(null);
-- Deleting inside an approved pay week is refused and leaves no copy behind
select pg_temp.act(null);
insert into shifts (id, user_id, job_id, clock_in_at, clock_out_at) values ('20000000-0000-0000-0000-000000000174', '00000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000001', now() - interval '210 days', now() - interval '210 days' + interval '5 minutes');
update settings set payroll_locked_before = now() - interval '2 days';
select pg_temp.act('00000000-0000-0000-0000-000000000001');
do $$ begin perform public.delete_shift('20000000-0000-0000-0000-000000000174', 'Duplicate'); exception when others then null; end $$;
select pg_temp.act(null);
select pg_temp.check('locked week: delete tool refused', exists (select 1 from shifts where id = '20000000-0000-0000-0000-000000000174'));
select pg_temp.check('locked week: refused delete leaves no copy', not exists (select 1 from deleted_shifts where shift_id = '20000000-0000-0000-0000-000000000174'));
update settings set payroll_locked_before = null;
-- Payment and expense dates default to the company's day
select pg_temp.act(null);
select pg_temp.check('company today follows the company time zone', public.company_today() = (now() at time zone (select timezone from settings limit 1))::date);
select pg_temp.act('00000000-0000-0000-0000-000000000001');
insert into job_payments (job_id, amount, method) values ('10000000-0000-0000-0000-000000000001', 1, 'cash');
select pg_temp.check('a payment with no date gets the company day', (select received_on from job_payments where amount = 1 and method = 'cash' order by created_at desc limit 1) = public.company_today());
select pg_temp.act(null);
delete from job_payments where amount = 1 and method = 'cash';
-- Server-only jobs can't be run from the app
select pg_temp.act('00000000-0000-0000-0000-000000000002');
do $$ declare n int; begin
  begin perform public.auto_close_stale_shifts(); n := 1; exception when insufficient_privilege then n := 0; end;
  perform pg_temp.check('crew cannot run auto-close', n = 0);
end $$;
select pg_temp.act('00000000-0000-0000-0000-000000000001');
do $$ declare n int; begin
  begin perform public.auto_close_stale_shifts(); n := 1; exception when insufficient_privilege then n := 0; end;
  perform pg_temp.check('the owner app cannot run auto-close either (scheduler only)', n = 0);
end $$;
select pg_temp.act(null);
-- History records can't be faked or wiped from the app, even by the owner
select pg_temp.act(null);
insert into deleted_shifts (shift_id, reason) values ('20000000-0000-0000-0000-000000000185', 'real record');
insert into shift_edits (shift_id, reason) select id, 'real edit' from shifts where id = '20000000-0000-0000-0000-000000000174';
select pg_temp.act('00000000-0000-0000-0000-000000000001');
do $$ begin insert into deleted_shifts (shift_id, reason) values ('20000000-0000-0000-0000-000000000186', 'fake'); exception when others then null; end $$;
do $$ begin delete from deleted_shifts where shift_id = '20000000-0000-0000-0000-000000000185'; exception when others then null; end $$;
do $$ begin update deleted_shifts set reason = 'changed' where shift_id = '20000000-0000-0000-0000-000000000185'; exception when others then null; end $$;
do $$ begin delete from shift_edits where reason = 'real edit'; exception when others then null; end $$;
do $$ begin update shift_edits set reason = 'changed' where reason = 'real edit'; exception when others then null; end $$;
select pg_temp.act('00000000-0000-0000-0000-000000000002');
do $$ begin insert into shift_edits (shift_id, reason) select id, 'fake crew edit' from shifts limit 1; exception when others then null; end $$;
select pg_temp.act(null);
select pg_temp.check('owner cannot add a fake deleted-shift record', not exists (select 1 from deleted_shifts where shift_id = '20000000-0000-0000-0000-000000000186'));
select pg_temp.check('owner cannot erase or change a deleted-shift record', exists (select 1 from deleted_shifts where shift_id = '20000000-0000-0000-0000-000000000185' and reason = 'real record'));
select pg_temp.check('owner cannot erase or change shift change history', exists (select 1 from shift_edits where reason = 'real edit'));
select pg_temp.check('crew cannot add fake change history', not exists (select 1 from shift_edits where reason = 'fake crew edit'));
delete from shift_edits where reason = 'real edit'; delete from deleted_shifts where shift_id = '20000000-0000-0000-0000-000000000185';
-- Crew only see their own photos
select pg_temp.act(null);
insert into shift_photos (shift_id, job_id, user_id, storage_path) values ('20000000-0000-0000-0000-000000000174', '10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000004/x/r189.jpg');
select pg_temp.act('00000000-0000-0000-0000-000000000002');
select pg_temp.check('crew cannot see photo files in another person''s folder', (select count(*) from storage.objects where name like '00000000-0000-0000-0000-000000000003/%') = 0);
select pg_temp.check('crew cannot see another person''s photo records', (select count(*) from shift_photos where user_id = '00000000-0000-0000-0000-000000000004') = 0);
do $$ begin insert into shift_photos (shift_id, job_id, user_id, storage_path) values ('20000000-0000-0000-0000-000000000174', '10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000002/x/r189b.jpg'); exception when others then null; end $$;
select pg_temp.act('00000000-0000-0000-0000-000000000003');
select pg_temp.check('crew still see their own photo files', (select count(*) from storage.objects where name like '00000000-0000-0000-0000-000000000003/%') = 1);
select pg_temp.act(null);
select pg_temp.check('crew cannot attach a photo to someone else''s shift', not exists (select 1 from shift_photos where storage_path like '%r189b.jpg'));
delete from shift_photos where storage_path like '%r189%';
-- Correction reasons are capped
select pg_temp.act('00000000-0000-0000-0000-000000000001');
do $$ begin update shifts set edit_reason = repeat('x', 600) where id = '20000000-0000-0000-0000-000000000174'; exception when others then null; end $$;
select pg_temp.act(null);
select pg_temp.check('a correction reason over 500 characters is refused', not exists (select 1 from shifts where length(edit_reason) > 500));
-- Jobs with money records can't be deleted
select pg_temp.act(null);
insert into jobs (id, name, status) values ('10000000-0000-0000-0000-000000000193', 'Money job', 'active');
insert into job_payments (job_id, amount) values ('10000000-0000-0000-0000-000000000193', 500);
insert into job_expenses (job_id, amount) values ('10000000-0000-0000-0000-000000000193', 120);
select pg_temp.act('00000000-0000-0000-0000-000000000001');
do $$ begin delete from jobs where id = '10000000-0000-0000-0000-000000000193'; exception when others then null; end $$;
select pg_temp.act(null);
select pg_temp.check('a job with payments or expenses cannot be deleted', exists (select 1 from jobs where id = '10000000-0000-0000-0000-000000000193') and (select count(*) from job_payments where job_id = '10000000-0000-0000-0000-000000000193') = 1);
delete from job_payments where job_id = '10000000-0000-0000-0000-000000000193';
delete from job_expenses where job_id = '10000000-0000-0000-0000-000000000193';
select pg_temp.act('00000000-0000-0000-0000-000000000001');
delete from jobs where id = '10000000-0000-0000-0000-000000000193';
select pg_temp.act(null);
select pg_temp.check('a job with no records can still be deleted', not exists (select 1 from jobs where id = '10000000-0000-0000-0000-000000000193'));
-- Only crew assignments disappear with a job; every record with hours or money blocks the delete
select pg_temp.act(null);
select pg_temp.check('only job assignments are removed along with a job', (
  select coalesce(array_agg(conrelid::regclass::text order by 1), '{}') from pg_constraint
  where contype = 'f' and confrelid = 'public.jobs'::regclass and confdeltype = 'c') = array['job_assignments']);
select pg_temp.check('deleting a person never deletes their hours', not exists (
  select 1 from pg_constraint where contype = 'f' and confrelid = 'public.profiles'::regclass and confdeltype = 'c'
  and conrelid in ('public.shifts'::regclass, 'public.shift_photos'::regclass, 'public.shift_edits'::regclass, 'public.deleted_shifts'::regclass)));
reset role;
select name, ok, detail from public._results order by ok, name;
select case when bool_and(ok) then 'ALL PASS (' || count(*) || ')' else 'FAILURES: ' || count(*) filter (where not ok) end as summary from public._results;
