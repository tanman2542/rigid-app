import { describe, expect, it } from 'vitest';
import { jobShiftsCsv } from '@core/index.ts';

const people = [{ id: 'u1', full_name: 'Alex', role: 'crew', hourly_rate: 30, active: true }, { id: 'u2', full_name: '=Sam', role: 'crew', hourly_rate: null, active: true }] as never[];
const sh = (id: string, uid: string, inAt: string, outAt: string | null, extra = {}) => ({ id, user_id: uid, job_id: 'j1', clock_in_at: inAt, clock_out_at: outAt, break_minutes: 0, ...extra });

describe('job shifts CSV', () => {
  it('lists shifts oldest first with rates, cost and a total', () => {
    const csv = jobShiftsCsv({ name: 'Smith, rail' }, [
      sh('b', 'u2', '2026-12-09T15:00:00Z', '2026-12-09T19:00:00Z', { note: 'set posts' }),
      sh('a', 'u1', '2026-12-08T15:00:00Z', '2026-12-08T23:30:00Z', { break_minutes: 30, pay_rate: 28 }),
    ], people, 'America/Denver', 34, 0, new Date('2026-12-10T00:00:00Z'));
    const lines = csv.trim().split('\r\n');
    expect(lines[0]).toBe('job,date,person,clock_in,clock_out,break_min,hours,rate,labor_cost,note');
    expect(lines[1]).toContain('"Smith, rail"');
    expect(lines[1]).toContain(',Alex,');
    expect(lines[1]).toContain(',30,8.00,28.00,224.00,');
    expect(lines[2]).toContain(",'=Sam,");
    expect(lines[2]).toContain(',4.00,34.00,136.00,set posts');
    expect(lines[3]).toBe('TOTAL,,,,,,12.00,,360.00,');
  });
  it('adds burden and marks open shifts', () => {
    const csv = jobShiftsCsv({ name: 'J' }, [sh('a', 'u1', '2026-12-09T15:00:00Z', null)], people, 'America/Denver', 34, 25, new Date('2026-12-09T17:00:00Z'));
    expect(csv).toContain('still in');
    expect(csv).toContain('TOTAL,,,,,,2.00,,75.00,labor includes 25% burden');
  });
});

import { jobsSummaryCsv } from '@core/index.ts';
describe('jobs summary CSV', () => {
  it('one row per job by name, blanks where not set', () => {
    const c = (o: object) => ({ job_id: 'x', hours: 10, laborCost: 300, laborLeft: 0, projectedProfit: 700, margin: 0.35, pctUsed: 0.5, overEstimate: false, hoursOver: 0, avgRate: 30, otherCosts: 1000, collected: 500, balanceDue: 1500, ...o });
    const csv = jobsSummaryCsv([
      { job: { name: 'B job', client_name: null, status: 'bid', contract_value: null, estimated_hours: null }, c: c({ projectedProfit: null, margin: null, balanceDue: null, collected: 0 }) },
      { job: { name: 'A job', client_name: 'Smith', status: 'active', contract_value: 2000, estimated_hours: 20 }, c: c({}) },
    ]);
    const lines = csv.trim().split('\r\n');
    expect(lines[0]).toBe('job,client,status,contract,collected,still_owed,estimated_hours,hours,labor_cost,materials_other,projected_profit,margin_pct,profit_per_crew_hour');
    expect(lines[1]).toBe('A job,Smith,active,2000.00,500.00,1500.00,20,10.00,300.00,1000.00,700.00,35.0,35.00');
    expect(lines[2]).toBe('B job,,bid,,0.00,,,10.00,300.00,1000.00,,,');
  });
});

import { weekTimesheetCsv, zonedToUtc } from '@core/index.ts';
import { TZ as TZ2, jobs as fxJobs, people as fxPeople, shift as fxShift } from './fixtures.ts';
describe('week timesheet CSV', () => {
  it('groups shifts in the week by person with subtotals and skips other weeks', () => {
    const at = (d: number, h: number) => zonedToUtc(2026, 12, d, h, 0, TZ2).toISOString();
    const period = { start: zonedToUtc(2026, 12, 7, 0, 0, TZ2), end: zonedToUtc(2026, 12, 14, 0, 0, TZ2) };
    const csv = weekTimesheetCsv([
      fxShift('a', 'u2', 'j2', at(8, 8), at(8, 12)),
      fxShift('b', 'u1', 'j1', at(9, 7), at(9, 15)),
      fxShift('c', 'u1', 'j2', at(10, 7), at(10, 11)),
      fxShift('old', 'u1', 'j1', at(1, 7), at(1, 15)),
    ], fxPeople, fxJobs, period, TZ2, new Date(at(13, 12)));
    const lines = csv.trim().split('\r\n');
    expect(lines[0]).toBe('person,date,job,clock_in,clock_out,break_min,hours');
    expect(lines).toHaveLength(1 + 2 + 1 + 1 + 1);
    expect(lines[1].startsWith('Alex Rivera,')).toBe(true);
    expect(lines[3]).toBe('Alex Rivera total,,,,,,12.00');
    expect(lines[5]).toBe('Sam Lee total,,,,,,4.00');
  });
});
