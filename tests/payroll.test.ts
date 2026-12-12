import { describe, expect, it } from 'vitest';
import { hoursByPerson, payrollCsv, zonedToUtc, addLocalDays } from '@core/index.ts';
import { TZ, people, shift } from './fixtures.ts';

const day = (d: number, h: number) => zonedToUtc(2026, 12, d, h, 0, TZ).toISOString();

describe('payroll', () => {
  const week = { start: zonedToUtc(2026, 12, 7, 0, 0, TZ), end: zonedToUtc(2026, 12, 14, 0, 0, TZ) };
  it('splits overtime past 40 in a week', () => {
    // Five 9-hour days = 45 h
    const shifts = [7, 8, 9, 10, 11].map((d) => shift(`s${d}`, 'u1', 'j1', day(d, 7), day(d, 16)));
    const [r] = hoursByPerson(shifts, people, week, TZ, 40);
    expect(r.total).toBe(45);
    expect(r.overtime).toBe(5);
    expect(r.regular).toBe(40);
    expect(r.pay).toBe(40 * 30 + 5 * 45);
  });
  it('daily report counts overtime only for hours past 40 so far in the week', () => {
    const shifts = [7, 8, 9, 10, 11].map((d) => shift(`s${d}`, 'u1', 'j1', day(d, 7), day(d, 16)));
    const fri = { start: zonedToUtc(2026, 12, 11, 0, 0, TZ), end: zonedToUtc(2026, 12, 12, 0, 0, TZ) };
    const thu = { start: zonedToUtc(2026, 12, 10, 0, 0, TZ), end: zonedToUtc(2026, 12, 11, 0, 0, TZ) };
    expect(hoursByPerson(shifts, people, fri, TZ, 40)[0].overtime).toBe(5);
    expect(hoursByPerson(shifts, people, thu, TZ, 40)[0].overtime).toBe(0);
  });
  it('null rate gives null pay, sorts by hours', () => {
    const shifts = [shift('a', 'u3', 'j1', day(8, 7), day(8, 9)), shift('b', 'u2', 'j1', day(8, 7), day(8, 15))];
    const r = hoursByPerson(shifts, people, week, TZ, 40);
    expect(r.map((x) => x.user_id)).toEqual(['u2', 'u3']);
    expect(r[1].pay).toBeNull();
  });
  it('two-week period resets overtime each week', () => {
    const two = { start: week.start, end: addLocalDays(week.start, 14, TZ) };
    const shifts = [7, 8, 9, 10, 11, 14, 15, 16, 17, 18].map((d) => shift(`s${d}`, 'u1', 'j1', day(d, 7), day(d, 16)));
    expect(hoursByPerson(shifts, people, two, TZ, 40)[0].overtime).toBe(10);
  });
  it('payroll csv has one row per person and a total', () => {
    const rows = [
      { user_id: 'u2', name: 'Sam Lee', total: 44, regular: 40, overtime: 4, pay: 40 * 25 + 4 * 37.5 },
      { user_id: 'u1', name: '=Alex', total: 10, regular: 10, overtime: 0, pay: null },
    ];
    const csv = payrollCsv(rows, [{ id: 'u1', full_name: '=Alex', role: 'crew', hourly_rate: null, active: true }, { id: 'u2', full_name: 'Sam Lee', role: 'crew', hourly_rate: 25, active: true }] as any, 'Dec 7, 2026 to Dec 13, 2026');
    const lines = csv.trim().split('\r\n');
    expect(lines[0]).toBe('period,name,rate,regular_hours,overtime_hours,total_hours,gross_pay_est');
    expect(lines[1]).toBe('"Dec 7, 2026 to Dec 13, 2026",\'=Alex,,10.00,0.00,10.00,');
    expect(lines[2]).toBe('"Dec 7, 2026 to Dec 13, 2026",Sam Lee,25.00,40.00,4.00,44.00,1150.00');
    expect(lines[3]).toBe('"Dec 7, 2026 to Dec 13, 2026",TOTAL,,50.00,4.00,54.00,1150.00');
  });
  it('a raise mid-week pays each shift at its own rate, overtime at the weekly average', () => {
    const p = [{ id: 'r1', full_name: 'Rae', role: 'crew' as const, hourly_rate: 30, active: true }];
    const wk = { start: zonedToUtc(2026, 12, 7, 0, 0, TZ), end: zonedToUtc(2026, 12, 14, 0, 0, TZ) };
    const d = (day: number, h: number) => zonedToUtc(2026, 12, day, h, 0, TZ).toISOString();
    // 5 days x 10 h = 50 h: first two days at $20, then $30
    const shifts = [7, 8, 9, 10, 11].map((day, i) => shift(`r${day}`, 'r1', 'j1', d(day, 7), d(day, 17), { pay_rate: i < 2 ? 20 : 30 }));
    const [r] = hoursByPerson(shifts, p, wk, TZ, 40);
    expect(r.total).toBeCloseTo(50);
    expect(r.overtime).toBeCloseTo(10);
    // straight 20*20 + 30*30 = 1300, avg 26, OT premium 10 * 13 = 130
    expect(r.pay).toBeCloseTo(1430);
  });
});

import { isPeriodLocked } from '@core/payroll.ts';
describe('payroll lock', () => {
  const p = { end: new Date('2026-12-07T07:00:00Z') };
  it('is locked only when the lock reaches the end of the week', () => {
    expect(isPeriodLocked(p, '2026-12-07T07:00:00Z')).toBe(true);
    expect(isPeriodLocked(p, '2026-12-06T07:00:00Z')).toBe(false);
    expect(isPeriodLocked(p, null)).toBe(false);
  });
});

import { isShiftLocked } from '@core/payroll.ts';
describe('locked shifts', () => {
  const lock = '2026-12-07T07:00:00Z';
  it('locks finished shifts that started before the lock only', () => {
    expect(isShiftLocked({ clock_in_at: '2026-12-06T15:00:00Z', clock_out_at: '2026-12-06T23:00:00Z' }, lock)).toBe(true);
    expect(isShiftLocked({ clock_in_at: '2026-12-06T15:00:00Z', clock_out_at: null }, lock)).toBe(false);
    expect(isShiftLocked({ clock_in_at: '2026-12-08T15:00:00Z', clock_out_at: '2026-12-08T23:00:00Z' }, lock)).toBe(false);
    expect(isShiftLocked({ clock_in_at: '2026-12-06T15:00:00Z', clock_out_at: '2026-12-06T23:00:00Z' }, null)).toBe(false);
  });
});

import { needsApproval } from '@core/payroll.ts';
describe('pay week approval nudge', () => {
  const wk = { start: new Date('2026-11-30T07:00:00Z'), end: new Date('2026-12-07T07:00:00Z') };
  const worked = [{ clock_in_at: '2026-12-02T15:00:00Z', clock_out_at: '2026-12-02T23:00:00Z' }];
  it('nudges only when last week had work and is not locked', () => {
    expect(needsApproval(wk, worked, null)).toBe(true);
    expect(needsApproval(wk, worked, '2026-12-07T07:00:00Z')).toBe(false);
    expect(needsApproval(wk, [], null)).toBe(false);
    expect(needsApproval(wk, worked, '2026-11-30T07:00:00Z')).toBe(true);
  });
});

import { reviewReasons } from '@core/payroll.ts';
describe('shift review reasons', () => {
  const base = { clock_in_at: '2026-12-09T14:00:00Z', clock_out_at: '2026-12-09T22:00:00Z', break_minutes: 30 };
  it('is empty for a normal shift', () => { expect(reviewReasons(base)).toEqual([]); });
  it('names each problem', () => {
    expect(reviewReasons({ ...base, in_on_site: false, offline_out: true })).toEqual(['away from the site', 'saved without signal']);
    expect(reviewReasons({ ...base, clock_out_at: '2026-12-10T04:00:00Z', break_minutes: 0, edit_reason: 'Auto-closed after 14 h' })).toEqual(['auto-closed', 'over 12 hours']);
    expect(reviewReasons({ clock_in_at: '2026-12-09T14:00:00Z', clock_out_at: null }, new Date('2026-12-09T15:00:00Z'))).toEqual(['still clocked in']);
  });
});

import { ownerClockOutPatch } from '@core/payroll.ts';
describe('owner clock-out', () => {
  const now = new Date('2026-12-11T20:00:00Z');
  it('closes the shift now with a reason', () => {
    expect(ownerClockOutPatch({ break_minutes: 15 }, now)).toEqual({ clock_out_at: now.toISOString(), break_started_at: null, break_minutes: 15, edit_reason: 'Clocked out by the owner from the dashboard' });
  });
  it('ends a running break and counts it', () => {
    expect(ownerClockOutPatch({ break_started_at: '2026-12-11T19:30:30Z', break_minutes: 10 }, now).break_minutes).toBe(40);
  });
});

describe('weeklyHistory', () => {
  it('gives each full week oldest first, for one person only', async () => {
    const { weeklyHistory } = await import('@core/index.ts');
    const now = new Date(day(17, 12)); // Thursday Dec 17
    const shifts = [
      shift('a', 'u1', 'j1', day(1, 8), day(1, 16)),   // week of Nov 30: 8 h
      shift('b', 'u1', 'j1', day(8, 8), day(8, 18)),   // week of Dec 7: 10 h
      shift('c', 'u2', 'j1', day(8, 8), day(8, 18)),   // someone else
      shift('d', 'u1', 'j1', day(15, 8), day(15, 12)), // this week: not in history
    ];
    expect(weeklyHistory(shifts, 'u1', 3, now, TZ).map((h) => Math.round(h))).toEqual([0, 8, 10]);
  });
});

describe('overtimeHeadsUp', () => {
  it('warns near and past the line only', async () => {
    const { overtimeHeadsUp } = await import('@core/index.ts');
    expect(overtimeHeadsUp(30, 40)).toBeNull();
    expect(overtimeHeadsUp(37.5, 40)).toBe('2.5 h until overtime this week.');
    expect(overtimeHeadsUp(41.25, 40)).toBe('You are in overtime this week (41.3 h, overtime after 40 h).');
    expect(overtimeHeadsUp(39, 0)).toBeNull();
  });
});

describe('describeEdit', () => {
  it('says what changed in plain words', async () => {
    const { describeEdit } = await import('@core/index.ts');
    const e = { created_at: day(9, 17), reason: 'Forgot to clock out', old_clock_in_at: day(9, 7), new_clock_in_at: day(9, 7), old_clock_out_at: null, new_clock_out_at: day(9, 15), old_break_minutes: 0, new_break_minutes: 30, old_job_id: 'j1', new_job_id: 'j1' };
    const s = describeEdit(e, TZ, () => 'Job', 'Noah');
    expect(s).toContain('by Noah: clock out open to');
    expect(s).toContain('break 0 to 30 min');
    expect(s).toContain('(Forgot to clock out)');
    expect(s).not.toContain('clock in');
    expect(describeEdit({ ...e, old_clock_out_at: day(9, 15), new_break_minutes: 0, old_job_id: 'j1', new_job_id: 'j2' }, TZ, (id) => id === 'j1' ? 'Park City' : 'Lehi')).toContain('job Park City to Lehi');
  });
});

import { crewOrder, lastClockIn } from '@core/payroll.ts';
describe('crew list helpers', () => {
  it('finds the latest clock-in for a person', () => {
    const sh = [{ user_id: 'a', clock_in_at: '2026-12-01T14:00:00Z' }, { user_id: 'a', clock_in_at: '2026-12-08T14:00:00Z' }, { user_id: 'b', clock_in_at: '2026-12-09T14:00:00Z' }];
    expect(lastClockIn(sh, 'a')).toBe('2026-12-08T14:00:00Z');
    expect(lastClockIn(sh, 'z')).toBeNull();
  });
  it('orders owners, active crew by name, then switched off', () => {
    const ppl = [
      { full_name: 'Zed', role: 'crew', active: true }, { full_name: 'Fran', role: 'crew', active: false },
      { full_name: 'Noah', role: 'owner', active: true }, { full_name: 'Alex', role: 'crew', active: true },
    ];
    expect(crewOrder(ppl).map((p) => p.full_name)).toEqual(['Noah', 'Alex', 'Zed', 'Fran']);
  });
});

