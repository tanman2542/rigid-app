import { describe, expect, it } from 'vitest';
import { buildReport, clockOutReminders, csvCell, dayGrid, escapeHtml, nextScheduledAt, reportDue, zonedToUtc } from '@core/index.ts';
import type { Settings } from '@core/index.ts';
import { TZ, jobs, people, shift } from './fixtures.ts';

const day = (d: number, h: number) => zonedToUtc(2026, 12, d, h, 0, TZ).toISOString();

describe('report', () => {
  const period = { start: zonedToUtc(2026, 12, 9, 0, 0, TZ), end: zonedToUtc(2026, 12, 10, 0, 0, TZ) };
  const base = {
    company: 'RIGID Steel & Glass', period, people, jobs, defaultRate: 34,
    settings: { timezone: TZ, overtime_weekly_hours: 40, report_frequency: 'daily' as const },
  };
  it('builds subject, text, html and csv', () => {
    const shifts = [
      shift('s1', 'u1', 'j1', day(9, 7), day(9, 15), { in_on_site: true, out_on_site: false, note: 'Set posts <b>' }),
      shift('s2', 'u2', 'j2', day(9, 8), day(9, 12), { offline_in: true }),
      shift('old', 'u2', 'j2', day(7, 8), day(7, 12)),
    ];
    const r = buildReport({ ...base, shifts, photos: [{ shift_id: 's1', url: 'https://x.test/p.jpg?token=a&b=1' }] });
    expect(r.subject).toBe('RIGID Steel & Glass daily hours: Dec 9, 2026 (12.0 h, 1 to check)');
    expect(r.shiftCount).toBe(2);
    expect(r.text).toContain('Alex Rivera: 8.0 h, $240');
    expect(r.text).toContain('Total: 12.0 h, $340 labor');
    expect(r.html).toContain('$340 labor');
    expect(r.text).toContain('Off-site punches to check: 1');
    expect(r.text).toContain('saved offline (in)');
    expect(r.csv).toContain('saved offline (in)');
    expect(r.html).toContain('Set posts &lt;b&gt;');
    expect(r.html).toContain('token=a&amp;b=1');
    expect(r.html).not.toContain('<b>\'');
    expect(r.csv.split('\r\n')[0]).toBe('date,person,job,clock_in,clock_out,break_min,hours,in_on_site,out_on_site,offline,note,corrected');
    expect(r.csv.trim().split('\r\n')).toHaveLength(3);
    const fixed = buildReport({ ...base, shifts: [shift('s9', 'u1', 'j1', day(9, 7), day(9, 15), { edit_reason: 'Forgot to clock out' })], photos: [] });
    expect(fixed.csv.trim().split('\r\n')[1].endsWith(',Forgot to clock out')).toBe(true);
  });
  it('subject counts what needs a look, and says nothing when all is fine', () => {
    const fine = [shift('s1', 'u1', 'j1', day(9, 7), day(9, 15), { in_on_site: true, out_on_site: true })];
    expect(buildReport({ ...base, shifts: fine, photos: [] }).subject).toMatch(/\(8\.0 h\)$/);
    const busy = [
      shift('s1', 'u1', 'j1', day(9, 7), day(9, 15), { in_on_site: false }),
      shift('s2', 'u2', 'j2', day(9, 8), null),
    ];
    const r = buildReport({ ...base, shifts: busy, photos: [], now: new Date(day(9, 18)), jobHoursToDate: new Map([['j1', 9999]]) });
    expect(r.subject).toMatch(/, 3 to check\)$/);
  });
  it('names photo links by caption and caps them per shift', () => {
    const shifts = [shift('s1', 'u1', 'j1', day(9, 7), day(9, 15))];
    const photos = Array.from({ length: 9 }, (_, i) => ({ shift_id: 's1', url: `https://x.test/${i}.jpg`, caption: i === 0 ? 'Top rail <set> before   grout and the whole east side done' : null }));
    const r = buildReport({ ...base, shifts, photos });
    expect(r.html).toContain('Top rail &lt;set&gt; before grout and the who…</a>');
    expect(r.html).toContain('>photo 2</a>');
    expect(r.html).not.toContain('7.jpg');
    expect(r.html).toContain('+3 more in the app');
    expect(r.text).toContain('+3 more photos in the app');
    expect(r.text.match(/photo: /g)).toHaveLength(6);
  });
  it('shows estimate used to date per job and flags overruns', () => {
    const shifts = [shift('s1', 'u1', 'j1', day(9, 7), day(9, 15))];
    const est = jobs.find((j) => j.id === 'j1')!.estimated_hours!;
    const r = buildReport({ ...base, shifts, photos: [], jobHoursToDate: new Map([['j1', est * 1.1]]) });
    expect(r.text).toContain('(110%, OVER)');
    expect(r.html).toContain('Estimate used');
    expect(buildReport({ ...base, shifts, photos: [] }).text).not.toContain('est. h to date');
  });
  it('empty period still sends a clear report', () => {
    const r = buildReport({ ...base, shifts: [], photos: [] });
    expect(r.text).toContain('No shifts in this period.');
    expect(r.totalHours).toBe(0);
  });
  it('flags open shifts', () => {
    const r = buildReport({ ...base, shifts: [shift('s1', 'u1', 'j1', day(9, 7), null)], photos: [], now: new Date(day(10, 9)) });
    expect(r.text).toContain('Still clocked in: Alex Rivera');
  });
  it('weekly subject shows the date range', () => {
    const wk = { start: zonedToUtc(2026, 11, 30, 0, 0, TZ), end: zonedToUtc(2026, 12, 7, 0, 0, TZ) };
    const r = buildReport({ ...base, period: wk, settings: { ...base.settings, report_frequency: 'weekly' }, shifts: [], photos: [] });
    expect(r.subject).toContain('Nov 30, 2026 to Dec 6, 2026');
  });
  it('weekly grid splits hours by local day, including over midnight', () => {
    const wk = { start: zonedToUtc(2026, 11, 30, 0, 0, TZ), end: zonedToUtc(2026, 12, 7, 0, 0, TZ) };
    const d = (m: number, dd: number, h: number) => zonedToUtc(2026, m, dd, h, 0, TZ).toISOString();
    const shifts = [shift('a', 'u1', 'j1', d(11, 30, 7), d(11, 30, 15)), shift('b', 'u1', 'j1', d(12, 2, 20), d(12, 3, 2)), shift('c', 'u2', 'j2', d(12, 6, 8), d(12, 6, 12))];
    const g = dayGrid(shifts, people, wk, TZ);
    expect(g.days.map((x) => x.label)).toEqual(['Mon 11/30', 'Tue 12/1', 'Wed 12/2', 'Thu 12/3', 'Fri 12/4', 'Sat 12/5', 'Sun 12/6']);
    const alex = g.rows.find((r) => r.name === 'Alex Rivera')!;
    expect(alex.perDay.map((x) => Math.round(x * 10) / 10)).toEqual([8, 0, 4, 2, 0, 0, 0]);
    expect(alex.total).toBeCloseTo(14);
    const r = buildReport({ ...base, period: wk, settings: { ...base.settings, report_frequency: 'weekly' }, shifts, photos: [] });
    expect(r.html).toContain('Hours by day');
    expect(r.html).toContain('Thu 12/3');
    expect(buildReport({ ...base, shifts, photos: [] }).html).not.toContain('Hours by day');
  });
  it('clock-out reminders at 10 h and 1 h before auto-close, future only', () => {
    const inAt = '2026-12-10T14:00:00Z';
    const r = clockOutReminders(inAt, 'Park City railing', 14, new Date(inAt));
    expect(r.map((x) => x.at.toISOString())).toEqual(['2026-12-11T00:00:00.000Z', '2026-12-11T03:00:00.000Z']);
    expect(r[0].body).toContain('Park City railing');
    expect(clockOutReminders(inAt, 'J', 14, new Date('2026-12-11T01:00:00Z'))).toHaveLength(1);
    expect(clockOutReminders(inAt, 'J', 10, new Date(inAt))).toHaveLength(1);
    expect(clockOutReminders(inAt, 'J', 14, new Date('2026-12-11T05:00:00Z'))).toHaveLength(0);
  });
  it('csv guards formulas and quotes', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(escapeHtml(`"'<>&`)).toBe('&quot;&#39;&lt;&gt;&amp;');
  });
  it('reportDue checks hour, weekday and email', () => {
    const s: Settings = { report_email: 'noah@example.com', report_frequency: 'weekly', report_weekday: 1, report_hour: 6, timezone: TZ, overtime_weekly_hours: 40, auto_close_hours: 14 };
    expect(reportDue(s, new Date(day(7, 6)))?.start.toISOString()).toBe(zonedToUtc(2026, 11, 30, 0, 0, TZ).toISOString());
    expect(reportDue(s, new Date(day(7, 5)))).toBeNull(); // before the hour
    expect(reportDue(s, new Date(day(7, 9)))?.start.toISOString()).toBe(zonedToUtc(2026, 11, 30, 0, 0, TZ).toISOString()); // catch-up window
    expect(reportDue(s, new Date(day(7, 12)))).toBeNull(); // window closed
    expect(reportDue(s, new Date(day(8, 6)))).toBeNull(); // wrong weekday
    expect(reportDue({ ...s, report_email: null }, new Date(day(7, 6)))).toBeNull();
    expect(reportDue({ ...s, report_frequency: 'daily' }, new Date(day(8, 6)))).not.toBeNull();
  });
  it('daily report just after midnight covers the right day', () => {
    const s: Settings = { report_email: 'n@x.co', report_frequency: 'daily', report_weekday: 1, report_hour: 0, timezone: TZ, overtime_weekly_hours: 40, auto_close_hours: 14 };
    expect(reportDue(s, new Date(day(10, 0)))?.start.toISOString()).toBe(zonedToUtc(2026, 12, 9, 0, 0, TZ).toISOString());
  });
  it('next send time', () => {
    const s: Settings = { report_email: 'n@x.co', report_frequency: 'weekly', report_weekday: 1, report_hour: 6, timezone: TZ, overtime_weekly_hours: 40, auto_close_hours: 14 };
    expect(nextScheduledAt(s, new Date(day(10, 12))).toISOString()).toBe(day(14, 6));
    expect(nextScheduledAt({ ...s, report_frequency: 'daily' }, new Date(day(10, 5))).toISOString()).toBe(day(10, 6));
    expect(nextScheduledAt({ ...s, report_frequency: 'daily' }, new Date(day(10, 6))).toISOString()).toBe(day(11, 6));
  });
});

describe('report past-due jobs', () => {
  it('lists open jobs past their due date and counts them', () => {
    const period = { start: zonedToUtc(2026, 12, 9, 0, 0, TZ), end: zonedToUtc(2026, 12, 10, 0, 0, TZ) };
    const late = jobs.map((j, i) => (i === 0 ? { ...j, status: 'active' as const, due_date: '2026-12-05' } : j));
    const r = buildReport({ company: 'RIGID', period, people, jobs: late, defaultRate: 34, now: new Date(day(9, 18)),
      settings: { timezone: TZ, overtime_weekly_hours: 40, report_frequency: 'daily' as const }, shifts: [], photos: [] });
    expect(r.text).toContain(`Past due: ${late[0].name} (4 days)`);
    expect(r.html).toContain('Past due:');
    expect(r.subject).toMatch(/, 1 to check\)$/);
  });
});

describe('clockInReminders', () => {
  it('weekday mornings only, skipping today once clocked in', async () => {
    const { clockInReminders } = await import('@core/index.ts');
    const now = new Date(day(9, 6)); // Wednesday Dec 9, 6 AM Denver
    const list = clockInReminders(TZ, '07:00', false, now);
    expect(list.map((r) => r.at.toISOString())).toEqual([day(9, 7), day(10, 7), day(11, 7), day(14, 7), day(15, 7)]);
    expect(clockInReminders(TZ, '07:00', true, now)[0].at.toISOString()).toBe(day(10, 7));
    expect(clockInReminders(TZ, '7:00', false, new Date(day(9, 8)))[0].at.toISOString()).toBe(day(10, 7));
    expect(clockInReminders(TZ, 'soon', false, now)).toEqual([]);
  });
});

describe('reportAlert', () => {
  it('warns only when the newest run failed or got stuck', async () => {
    const { reportAlert } = await import('@core/index.ts');
    const now = new Date('2026-12-10T12:00:00Z');
    expect(reportAlert([], now)).toBeNull();
    expect(reportAlert([{ status: 'sent', created_at: '2026-12-10T01:00:00Z' }, { status: 'failed', created_at: '2026-12-09T01:00:00Z' }], now)).toBeNull();
    expect(reportAlert([{ status: 'failed', error: 'Invalid to address', created_at: '2026-12-10T01:00:00Z' }], now)).toMatch(/failed to send \(Invalid to address\)/);
    expect(reportAlert([{ status: 'sending', created_at: '2026-12-10T11:30:00Z' }], now)).toBeNull();
    expect(reportAlert([{ status: 'sending', created_at: '2026-12-10T01:00:00Z' }], now)).toMatch(/stuck/);
  });
});

describe('report due-soon jobs', () => {
  it('lists jobs due in the next week without counting them as problems', () => {
    const period = { start: zonedToUtc(2026, 12, 9, 0, 0, TZ), end: zonedToUtc(2026, 12, 10, 0, 0, TZ) };
    const soon = jobs.map((j, i) => (i === 0 ? { ...j, status: 'active' as const, due_date: '2026-12-12' } : j));
    const r = buildReport({ company: 'RIGID', period, people, jobs: soon, defaultRate: 34, now: new Date(day(9, 18)),
      settings: { timezone: TZ, overtime_weekly_hours: 40, report_frequency: 'daily' as const }, shifts: [], photos: [] });
    expect(r.text).toContain(`Due in the next 7 days: ${soon[0].name} (Dec 12)`);
    expect(r.html).toContain('Due in the next 7 days:');
    expect(r.subject).not.toMatch(/to check/);
  });
});

describe('report deleted shifts', () => {
  it('lists shifts the owner deleted during the period with the reason', () => {
    const period = { start: zonedToUtc(2026, 12, 9, 0, 0, TZ), end: zonedToUtc(2026, 12, 10, 0, 0, TZ) };
    const base = { company: 'RIGID', period, people, jobs, defaultRate: 34, now: new Date(day(9, 18)),
      settings: { timezone: TZ, overtime_weekly_hours: 40, report_frequency: 'daily' as const }, shifts: [], photos: [] };
    const r = buildReport({ ...base, deletedShifts: [
      { user_id: people[1].id, clock_in_at: day(8, 7), reason: 'Duplicate punch', deleted_at: day(9, 10) },
      { user_id: people[1].id, clock_in_at: day(1, 7), reason: 'Old', deleted_at: day(3, 10) },
    ] });
    expect(r.text).toContain(`Shifts deleted by the owner: ${people[1].full_name}`);
    expect(r.text).toContain('(Duplicate punch)');
    expect(r.text).not.toContain('(Old)');
    expect(r.html).toContain('Shifts deleted by the owner:');
    expect(buildReport(base).text).not.toContain('deleted by the owner');
  });
});
