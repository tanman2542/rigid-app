import { describe, expect, it } from 'vitest';
import { createLocalClient } from '../src/lib/local/client.ts';
import { memoryStorage } from '../src/lib/local/memory.ts';
import { SAMPLE } from '../src/lib/local/types.ts';

async function signedIn(userId: string) {
  const client = createLocalClient(memoryStorage());
  await client.auth.signInLocal(userId);
  return client;
}

describe('standalone local backend', () => {
  it('seeds sample people and jobs so both apps have something to show', async () => {
    const owner = await signedIn(SAMPLE.owner);
    const jobs = await owner.from('jobs').select('*');
    const people = await owner.from('profiles').select('id, full_name, role, hourly_rate, active, location_consent_at');
    expect((jobs.data as unknown[]).length).toBeGreaterThanOrEqual(2);
    expect((people.data as { full_name: string }[]).map((p) => p.full_name).sort()).toEqual(['Alex Rivera', 'Jordan Hale', 'Noah']);
    const crewJobs = await (await signedIn(SAMPLE.alex)).from('crew_jobs').select('*');
    expect((crewJobs.data as { name: string }[]).some((j) => j.name === 'Park City railing')).toBe(true);
  });

  it('lets a crew member clock in, take a break, and clock out on the phone', async () => {
    const alex = await signedIn(SAMPLE.alex);
    const inn = await alex.from('shifts').insert({
      user_id: SAMPLE.alex, job_id: SAMPLE.parkCity, in_on_site: true,
    }).select('*').single();
    expect(inn.error).toBeNull();
    const id = (inn.data as { id: string }).id;
    const brk = await alex.from('shifts').update({ break_started_at: new Date().toISOString() }).eq('id', id).select('*').single();
    expect((brk.data as { break_started_at: string | null }).break_started_at).toBeTruthy();
    const end = await alex.from('shifts').update({ break_started_at: null }).eq('id', id).select('*').single();
    expect((end.data as { break_started_at: string | null }).break_started_at).toBeNull();
    const out = await alex.from('shifts').update({ clock_out_at: new Date().toISOString(), note: 'Done for the day' }).eq('id', id).select('*').single();
    expect(out.error).toBeNull();
    expect((out.data as { clock_out_at: string | null; note: string | null }).clock_out_at).toBeTruthy();
    expect((out.data as { note: string | null }).note).toBe('Done for the day');
  });

  it('refuses a second open shift for the same person', async () => {
    const jordan = await signedIn(SAMPLE.jordan);
    const again = await jordan.from('shifts').insert({ user_id: SAMPLE.jordan, job_id: SAMPLE.parkCity }).select('*').single();
    expect(again.error?.message).toMatch(/one_open/);
  });

  it('lets the owner add a job, a crew member, and lock last week', async () => {
    const owner = await signedIn(SAMPLE.owner);
    const job = await owner.from('jobs').insert({ name: 'Test rail', status: 'active' }).select('id').single();
    expect(job.error).toBeNull();
    const invited = await owner.functions.invoke('invite-crew', { body: { full_name: 'Sam Lee', email: 'sam@rigid.local', hourly_rate: 30 } });
    expect(invited.error).toBeNull();
    expect(invited.data).toMatchObject({ ok: true });
    const people = await owner.auth.listPeople();
    expect(people.some((p) => p.full_name === 'Sam Lee')).toBe(true);
    const lock = await owner.from('settings').update({ payroll_locked_before: new Date(Date.now() - 86_400_000).toISOString() }).eq('id', true);
    expect(lock.error).toBeNull();
  });

  it('stores a photo on the phone and returns a local link', async () => {
    const alex = await signedIn(SAMPLE.alex);
    const open = await alex.from('shifts').select('*').eq('user_id', SAMPLE.alex).is('clock_out_at', null).maybeSingle();
    // Alex starts clocked out in the sample data.
    expect(open.data).toBeNull();
    const inn = await alex.from('shifts').insert({ user_id: SAMPLE.alex, job_id: SAMPLE.parkCity }).select('*').single();
    const shiftId = (inn.data as { id: string }).id;
    const path = `${SAMPLE.alex}/${shiftId}/pic.jpg`;
    const up = await alex.storage.from('job-photos').upload(path, new Uint8Array([0xff, 0xd8, 0xff]));
    expect(up.error).toBeNull();
    const rec = await alex.from('shift_photos').insert({ shift_id: shiftId, job_id: SAMPLE.parkCity, user_id: SAMPLE.alex, storage_path: path, caption: 'North rail' });
    expect(rec.error).toBeNull();
    const urls = await alex.storage.from('job-photos').createSignedUrls([path]);
    expect(urls.data?.[0]?.signedUrl?.startsWith('data:image/jpeg')).toBe(true);
  });

  it('keeps crew from reading job money, and lets the owner delete a shift with a reason', async () => {
    const alex = await signedIn(SAMPLE.alex);
    const money = await alex.from('jobs').select('*');
    expect((money.data as unknown[]).length).toBe(0);
    const owner = await signedIn(SAMPLE.owner);
    const shifts = await owner.from('shifts').select('*').eq('user_id', SAMPLE.alex);
    const id = (shifts.data as { id: string }[])[0].id;
    const del = await owner.rpc('delete_shift', { p_id: id, p_reason: 'Test punch' });
    expect(del.error).toBeNull();
    const gone = await owner.from('shifts').select('*').eq('id', id).maybeSingle();
    expect(gone.data).toBeNull();
    const logged = await owner.from('deleted_shifts').select('reason');
    expect((logged.data as { reason: string }[]).some((r) => r.reason === 'Test punch')).toBe(true);
  });

  it('previews a report locally instead of sending email', async () => {
    const owner = await signedIn(SAMPLE.owner);
    const r = await owner.functions.invoke('send-report', { body: { test: true } });
    expect(r.data).toMatchObject({ skipped: expect.stringMatching(/without email/) });
  });
});
