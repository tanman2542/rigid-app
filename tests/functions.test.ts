import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fake } from './fakes/supabase.ts';
import { zonedToUtc } from '@core/index.ts';

const env: Record<string, string> = { SUPABASE_URL: 'https://p.test', SUPABASE_SERVICE_ROLE_KEY: 'svc', SUPABASE_ANON_KEY: 'anon', RESEND_API_KEY: 're_test', REPORT_FROM: 'Reports <r@rigid.test>' };
(globalThis as any).Deno = { env: { get: (k: string) => env[k] } };

const { handler: sendReport } = await import('../supabase/functions/send-report/index.ts');
const { handler: inviteCrew } = await import('../supabase/functions/invite-crew/index.ts');
const { handler: deleteAccount } = await import('../supabase/functions/delete-account/index.ts');

const TZ = 'America/Denver';
const settings = { id: true, company_name: 'RIGID Steel & Glass', report_email: 'noah@rigid.test', report_frequency: 'daily', report_weekday: 1, report_hour: 6, timezone: TZ, overtime_weekly_hours: 40, auto_close_hours: 14, default_hourly_rate: 34 };
const at = (d: number, h: number) => zonedToUtc(2026, 12, d, h, 0, TZ).toISOString();
const seed = () => ({
  settings: [settings],
  profiles: [{ id: 'u1', full_name: 'Alex', role: 'crew', hourly_rate: 30, active: true }],
  jobs: [{ id: 'j1', name: 'Park City railing', status: 'active' }],
  shifts: [{ id: 's1', user_id: 'u1', job_id: 'j1', clock_in_at: at(9, 7), clock_out_at: at(9, 15), break_minutes: 0 }],
  shift_photos: [{ shift_id: 's1', storage_path: 'u1/s1/a.jpg', caption: null }],
  report_runs: [],
});
const call = (body?: unknown, auth = 'Bearer svc') => new Request('https://fn.test', { method: 'POST', headers: { authorization: auth }, body: body ? JSON.stringify(body) : undefined });

let sent: any[] = [];
beforeEach(() => {
  fake.reset(seed()); sent = [];
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(at(10, 6)));
  vi.stubGlobal('fetch', vi.fn(async (_u: string, init: any) => { sent.push(JSON.parse(init.body)); return new Response('{"id":"e1"}', { status: 200 }); }));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('send-report', () => {
  it('rejects callers without the service key who are not the owner', async () => {
    fake.isOwner = false;
    expect((await sendReport(call(undefined, 'Bearer nope'))).status).toBe(401);
  });
  it('sends the daily report once with CSV and photo link', async () => {
    const r = await (await sendReport(call())).json();
    expect(r.sent).toBe(1);
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toEqual(['noah@rigid.test']);
    expect(sent[0].subject).toContain('8.0 h');
    expect(sent[0].html).toContain('https://files.test/u1/s1/a.jpg');
    expect(new TextDecoder().decode(Uint8Array.from(atob(sent[0].attachments[0].content), (c) => c.charCodeAt(0)))).toContain('Park City railing');
    const again = await (await sendReport(call())).json();
    expect(again.skipped).toBeTruthy();
    expect(sent).toHaveLength(1);
  });
  it('skips when not due or no email', async () => {
    vi.setSystemTime(new Date(at(10, 5)));
    expect((await (await sendReport(call())).json()).skipped).toBe('not due');
    vi.setSystemTime(new Date(at(10, 13)));
    expect((await (await sendReport(call())).json()).skipped).toBe('not due');
    vi.setSystemTime(new Date(at(10, 6)));
    fake.tables.settings[0].report_email = null;
    expect((await (await sendReport(call())).json()).skipped).toBeTruthy();
  });
  it('records a failed send', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('bad', { status: 422 })));
    const res = await sendReport(call());
    expect(res.status).toBe(500);
    expect(fake.tables.report_runs[0].status).toBe('failed');
    // Next hourly run retries the same period
    vi.setSystemTime(new Date(at(10, 7)));
    vi.stubGlobal('fetch', vi.fn(async (_u: string, init: any) => { sent.push(JSON.parse(init.body)); return new Response('{}', { status: 200 }); }));
    expect((await (await sendReport(call())).json()).sent).toBe(1);
    expect(fake.tables.report_runs).toHaveLength(1);
    expect(fake.tables.report_runs[0].status).toBe('sent');
  });
  it('lets the owner send a test that does not count as the scheduled run', async () => {
    fake.isOwner = true;
    const r = await (await sendReport(call(undefined, 'Bearer user-jwt'))).json();
    expect(r.test).toBe(true);
    expect(sent[0].subject.startsWith('[Test]')).toBe(true);
    expect(fake.tables.report_runs).toHaveLength(0);
    fake.isOwner = false;
    expect((await sendReport(call(undefined, 'Bearer crew-jwt'))).status).toBe(401);
  });
  it('retries a run stuck in sending for over an hour, not a fresh one', async () => {
    const p = { period_start: zonedToUtc(2026, 12, 9, 0, 0, TZ).toISOString(), period_end: zonedToUtc(2026, 12, 10, 0, 0, TZ).toISOString() };
    fake.tables.report_runs.push({ ...p, status: 'sending', created_at: new Date(Date.now() - 10 * 60_000).toISOString() });
    expect((await (await sendReport(call())).json()).skipped).toBeTruthy();
    fake.tables.report_runs[0].created_at = new Date(Date.now() - 2 * 3_600_000).toISOString();
    expect((await (await sendReport(call())).json()).sent).toBe(1);
  });
});

describe('invite-crew', () => {
  it('only the owner can add crew', async () => {
    fake.isOwner = false;
    expect((await inviteCrew(call({ full_name: 'Sam', email: 'sam@x.test' }, 'Bearer user'))).status).toBe(403);
  });
  it('validates and creates the crew login with name and rate', async () => {
    expect((await inviteCrew(call({ full_name: 'Sam', email: 'bad' }))).status).toBe(400);
    expect((await inviteCrew(call({ full_name: { x: 1 }, email: 'sam@x.test' }))).status).toBe(400);
    expect((await inviteCrew(call({ full_name: 'Sam', email: 'sam@x.test', hourly_rate: -5 }))).status).toBe(400);
    const r = await (await inviteCrew(call({ full_name: 'Sam', email: 'Sam@X.test', hourly_rate: 28 }))).json();
    expect(r.ok).toBe(true);
    expect(fake.createdUsers[0].email).toBe('sam@x.test');
    expect(fake.tables.profiles.find((p) => p.id === r.user_id)).toMatchObject({ full_name: 'Sam', hourly_rate: 28 });
    expect((await inviteCrew(call({ full_name: 'Sam', email: 'sam@x.test' }))).status).toBe(400);
  });
  it('undoes the login if the name and rate cannot be saved', async () => {
    fake.failUpdates = true;
    const res = await inviteCrew(call({ full_name: 'Pat', email: 'pat@x.test' }));
    expect(res.status).toBe(500);
    expect((await res.json()).error).toMatch(/undone/);
    expect(fake.deletedUsers.map((d) => d.id)).toEqual([fake.createdUsers[0].id]);
  });
});

describe('delete-account', () => {
  it('needs a signed-in user', async () => {
    fake.currentUser = null;
    expect((await deleteAccount(call({}, 'Bearer x'))).status).toBe(401);
  });
  it('erases the name, deactivates and soft-deletes the login, keeping hours', async () => {
    const r = await (await deleteAccount(call({}, 'Bearer x'))).json();
    expect(r.ok).toBe(true);
    expect(fake.tables.profiles[0]).toMatchObject({ full_name: 'Former crew member', active: false });
    expect(fake.deletedUsers).toEqual([{ id: 'u1', soft: true }]);
    expect(fake.tables.shifts).toHaveLength(1);
  });
  it('clocks out a shift that is still running, counting a running break', async () => {
    fake.tables.shifts.push({ id: 's2', user_id: 'u1', job_id: 'j1', clock_in_at: at(10, 2), clock_out_at: null, break_minutes: 10, break_started_at: at(10, 5) });
    expect((await (await deleteAccount(call({}, 'Bearer x'))).json()).ok).toBe(true);
    expect(fake.tables.shifts[1]).toMatchObject({ clock_out_at: at(10, 6), break_started_at: null, break_minutes: 70, edit_reason: 'Clocked out when the account was deleted' });
    expect(fake.tables.shifts[0].edit_reason).toBeUndefined();
  });
  it('the only owner cannot delete themselves', async () => {
    fake.tables.profiles[0].role = 'owner';
    expect((await deleteAccount(call({}, 'Bearer x'))).status).toBe(400);
    expect(fake.deletedUsers).toHaveLength(0);
  });
});
