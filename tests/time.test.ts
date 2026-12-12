import { describe, expect, it } from 'vitest';
import { addLocalDays, currentWeek, formatHours, formatTimer, hoursInPeriod, forgotNote, lastCompletePeriod, localParts, looksForgotten, rangeFor, shiftHours, startOfLocalDay, startOfLocalWeek, zonedToUtc } from '@core/index.ts';
import { TZ } from './fixtures.ts';

describe('time', () => {
  it('shiftHours subtracts break and floors at zero', () => {
    expect(shiftHours({ clock_in_at: '2026-12-08T14:00:00Z', clock_out_at: '2026-12-08T22:30:00Z', break_minutes: 30 })).toBe(8);
    expect(shiftHours({ clock_in_at: '2026-12-08T14:00:00Z', clock_out_at: '2026-12-08T14:10:00Z', break_minutes: 30 })).toBe(0);
  });
  it('open shift counts to now', () => {
    expect(shiftHours({ clock_in_at: '2026-12-08T14:00:00Z', clock_out_at: null }, new Date('2026-12-08T16:00:00Z'))).toBe(2);
  });
  it('bad dates give zero', () => {
    expect(shiftHours({ clock_in_at: 'nope', clock_out_at: null })).toBe(0);
  });
  it('formats', () => {
    expect(formatTimer(3_725_000)).toBe('1:02:05');
    expect(formatTimer(-5)).toBe('0:00:00');
    expect(formatHours(7.46)).toBe('7.5');
  });
  it('zonedToUtc handles Denver winter and summer', () => {
    expect(zonedToUtc(2026, 12, 8, 0, 0, TZ).toISOString()).toBe('2026-12-08T07:00:00.000Z');
    expect(zonedToUtc(2026, 7, 8, 0, 0, TZ).toISOString()).toBe('2026-07-08T06:00:00.000Z');
  });
  it('startOfLocalDay near midnight UTC', () => {
    // 2026-12-09T03:00Z is Dec 8, 8 PM in Denver
    expect(startOfLocalDay(new Date('2026-12-09T03:00:00Z'), TZ).toISOString()).toBe('2026-12-08T07:00:00.000Z');
  });
  it('week starts Monday', () => {
    const w = startOfLocalWeek(new Date('2026-12-10T18:00:00Z'), TZ); // Thu Dec 10
    expect(w.toISOString()).toBe('2026-12-07T07:00:00.000Z');
    expect(localParts(w, TZ).weekday).toBe(1);
  });
  it('DST week is 167 hours long', () => {
    const start = zonedToUtc(2026, 3, 2, 0, 0, TZ); // Mon Mar 2, DST starts Sun Mar 8
    const end = addLocalDays(start, 7, TZ);
    expect((end.getTime() - start.getTime()) / 3_600_000).toBe(167);
  });
  it('last complete periods', () => {
    const now = new Date('2026-12-10T18:00:00Z');
    const d = lastCompletePeriod('daily', now, TZ);
    expect(d.start.toISOString()).toBe('2026-12-09T07:00:00.000Z');
    expect(d.end.toISOString()).toBe('2026-12-10T07:00:00.000Z');
    const w = lastCompletePeriod('weekly', now, TZ);
    expect(w.start.toISOString()).toBe('2026-11-30T07:00:00.000Z');
    expect(w.end.toISOString()).toBe('2026-12-07T07:00:00.000Z');
    expect(currentWeek(now, TZ).start.toISOString()).toBe('2026-12-07T07:00:00.000Z');
  });
  it('splits a shift across midnight', () => {
    const day = { start: new Date('2026-12-08T07:00:00Z'), end: new Date('2026-12-09T07:00:00Z') };
    // 10 PM to 2 AM Denver
    const s = { clock_in_at: '2026-12-09T05:00:00Z', clock_out_at: '2026-12-09T09:00:00Z', break_minutes: 0 };
    expect(hoursInPeriod(s, day)).toBe(2);
  });
});

import { parseLocalInput, toLocalInput } from '@core/index.ts';
describe('local time input', () => {
  it('round trips', () => {
    const iso = '2026-12-09T14:05:00.000Z'; // 7:05 AM Denver
    expect(toLocalInput(iso, TZ)).toBe('2026-12-09 7:05 AM');
    expect(parseLocalInput('2026-12-09 7:05 AM', TZ)).toBe(iso);
  });
  it('reads common forms', () => {
    expect(parseLocalInput('2026-12-09 19:05', TZ)).toBe('2026-12-10T02:05:00.000Z');
    expect(parseLocalInput('12/9/2026 7:05pm', TZ)).toBe('2026-12-10T02:05:00.000Z');
    expect(parseLocalInput('12/9/26 12:00 AM', TZ)).toBe('2026-12-09T07:00:00.000Z');
    expect(parseLocalInput('2026-07-09 12:00 PM', TZ)).toBe('2026-07-09T18:00:00.000Z');
  });
  it('reads short forms people type on a phone', () => {
    expect(parseLocalInput('2026-12-09 7pm', TZ)).toBe('2026-12-10T02:00:00.000Z');
    expect(parseLocalInput('2026-12-09 7 AM', TZ)).toBe('2026-12-09T14:00:00.000Z');
    expect(parseLocalInput('12/9/26 7:05p', TZ)).toBe('2026-12-10T02:05:00.000Z');
    expect(parseLocalInput('2026-12-09 7:05 a.', TZ)).toBe('2026-12-09T14:05:00.000Z');
    expect(parseLocalInput('2026-12-09 7', TZ)).toBeNull(); // an hour alone is too easy to misread
  });
  it('rejects nonsense', () => {
    for (const bad of ['', 'tomorrow', '2026-02-30 7:00', '2026-12-09 13:00 PM', '2026-12-09 7:60', '2026-13-01 7:00']) expect(parseLocalInput(bad, TZ)).toBeNull();
  });
});

import { workedMs } from '@core/index.ts';
describe('workedMs', () => {
  const now = new Date('2026-12-10T20:00:00Z');
  it('subtracts finished breaks and pauses during a break', () => {
    expect(workedMs({ clock_in_at: '2026-12-10T14:00:00Z', break_minutes: 30 }, now)).toBe(5.5 * 3_600_000);
    expect(workedMs({ clock_in_at: '2026-12-10T14:00:00Z', break_minutes: 30, break_started_at: '2026-12-10T19:30:00Z' }, now)).toBe(5 * 3_600_000);
  });
  it('closed shift ignores a stale break start', () => {
    expect(workedMs({ clock_in_at: '2026-12-10T14:00:00Z', clock_out_at: '2026-12-10T18:00:00Z', break_started_at: '2026-12-10T17:00:00Z' }, now)).toBe(4 * 3_600_000);
  });
  it('dashboard ranges follow the company time zone', () => {
    const now = zonedToUtc(2026, 12, 10, 9, 0, 'America/Denver');
    const z = (m: number, d: number) => zonedToUtc(2026, m, d, 0, 0, 'America/Denver').getTime();
    expect(rangeFor('week', now, 'America/Denver').start.getTime()).toBe(z(12, 7));
    expect(rangeFor('lastWeek', now, 'America/Denver').start.getTime()).toBe(z(11, 30));
    expect(rangeFor('lastWeek', now, 'America/Denver').end.getTime()).toBe(z(12, 7));
    expect(rangeFor('month', now, 'America/Denver').start.getTime()).toBe(z(12, 1));
    expect(rangeFor('month', now, 'America/Denver').end.getTime()).toBe(z(12, 11));
    expect(rangeFor('last30', now, 'America/Denver').start.getTime()).toBe(z(11, 11));
  });
  it('spots a forgotten clock-out and writes the note', () => {
    const inAt = '2026-12-10T14:00:00Z';
    expect(looksForgotten({ clock_in_at: inAt }, new Date('2026-12-11T01:59:00Z'))).toBe(false);
    expect(looksForgotten({ clock_in_at: inAt }, new Date('2026-12-11T02:01:00Z'))).toBe(true);
    expect(looksForgotten({ clock_in_at: inAt, break_minutes: 30 }, new Date('2026-12-11T02:10:00Z'))).toBe(false);
    expect(looksForgotten({ clock_in_at: inAt, clock_out_at: '2026-12-11T05:00:00Z' }, new Date('2026-12-11T06:00:00Z'))).toBe(false);
    expect(forgotNote(' 4:30 pm ', '')).toBe('Forgot to clock out. Actually stopped around 4:30 pm.');
    expect(forgotNote('4:30', 'Set posts')).toBe('Forgot to clock out. Actually stopped around 4:30. Set posts');
  });
});

import { localDay } from '@core/time.ts';
describe('localDay', () => {
  it('uses the company zone, not UTC', () => {
    expect(localDay(new Date('2026-12-11T05:30:00Z'), 'America/Denver')).toBe('2026-12-10');
    expect(localDay(new Date('2026-12-11T08:30:00Z'), 'America/Denver')).toBe('2026-12-11');
  });
});

describe('todayHours', () => {
  it('adds every shift today and counts only from local midnight', async () => {
    const { todayHours } = await import('@core/index.ts');
    const now = new Date('2026-03-10T20:00:00Z'); // 2 PM in Denver (MDT starts Mar 8)
    const shifts = [
      { clock_in_at: '2026-03-10T05:00:00Z', clock_out_at: '2026-03-10T08:00:00Z', break_minutes: 0 }, // 11 PM to 2 AM: 2 h today
      { clock_in_at: '2026-03-10T14:00:00Z', clock_out_at: '2026-03-10T17:00:00Z', break_minutes: 30 }, // 2.5 h
      { clock_in_at: '2026-03-10T18:00:00Z', clock_out_at: null, break_minutes: 0 }, // running: 2 h
    ];
    expect(todayHours(shifts, TZ, now)).toBeCloseTo(6.5, 5);
    expect(todayHours([], TZ, now)).toBe(0);
  });
});

describe('weekPace', () => {
  it('compares this week so far with the same point last week', async () => {
    const { weekPace, currentWeek } = await import('@core/index.ts');
    const now = new Date('2026-03-18T20:00:00Z'); // Wednesday 2 PM MDT
    const wk = currentWeek(now, TZ);
    const day = 86_400_000;
    const at = (base: Date, d: number, h: number) => new Date(base.getTime() + d * day + h * 3_600_000).toISOString();
    const lastStart = new Date(wk.start.getTime() - 7 * day);
    const shifts = [
      { clock_in_at: at(wk.start, 0, 7), clock_out_at: at(wk.start, 0, 15), break_minutes: 0 }, // 8 h this week
      { clock_in_at: at(lastStart, 0, 7), clock_out_at: at(lastStart, 0, 17), break_minutes: 0 }, // 10 h last week, before the same point
      { clock_in_at: at(lastStart, 5, 7), clock_out_at: at(lastStart, 5, 17), break_minutes: 0 }, // later last week: not counted
    ];
    const p = weekPace(shifts, TZ, now);
    expect(p.thisWeek).toBeCloseTo(8, 5);
    expect(p.lastWeekSoFar).toBeCloseTo(10, 5);
  });
});

import { formatLocalTime } from '@core/time.ts';

describe('formatLocalTime', () => {
  it('shows company time, not phone time', () => {
    expect(formatLocalTime('2026-12-09T14:05:00Z', 'America/Denver')).toBe('7:05 AM');
    expect(formatLocalTime('2026-12-09T14:05:00Z', 'America/Denver', true)).toBe('Wed 7:05 AM');
  });
});

describe('daylight saving days', () => {
  it('a night shift across fall-back counts the extra hour', async () => {
    const { todayHours, shiftHours } = await import('@core/index.ts');
    // Sun Nov 1 2026: clocks go from 2:00 back to 1:00 in Denver. Midnight to 4 AM local is 5 real hours.
    const s = { clock_in_at: zonedToUtc(2026, 11, 1, 0, 0, TZ).toISOString(), clock_out_at: zonedToUtc(2026, 11, 1, 4, 0, TZ).toISOString(), break_minutes: 0 };
    expect(shiftHours(s)).toBeCloseTo(5, 5);
    expect(todayHours([s], TZ, new Date(zonedToUtc(2026, 11, 1, 12, 0, TZ)))).toBeCloseTo(5, 5);
  });
  it('the spring-forward day is 23 hours long', () => {
    const start = startOfLocalDay(zonedToUtc(2026, 3, 8, 12, 0, TZ), TZ);
    expect((addLocalDays(start, 1, TZ).getTime() - start.getTime()) / 3_600_000).toBe(23);
  });
});

import { breakReminder } from '@core/schedule.ts';
describe('breakReminder', () => {
  it('fires 30 minutes into a break, and not for a break already that long', () => {
    const start = '2026-12-09T19:00:00Z';
    expect(breakReminder(start, new Date('2026-12-09T19:05:00Z'))?.at.toISOString()).toBe('2026-12-09T19:30:00.000Z');
    expect(breakReminder(start, new Date('2026-12-09T19:45:00Z'))).toBeNull();
    expect(breakReminder(null)).toBeNull();
  });
});

