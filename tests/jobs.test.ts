import { describe, expect, it } from 'vitest';
import { byRisk, collectedPct, filterJobs, statusWarning } from '@core/index.ts';

const jobs = [
  { name: 'Lehi office glass', status: 'done' as const, client_name: 'Acme', address: '1 Main St, Lehi' },
  { name: 'Park City railing', status: 'active' as const, client_name: 'Smith', address: null },
  { name: 'Draper shower', status: 'bid' as const, client_name: null, address: 'Draper' },
  { name: 'Alpine stairs', status: 'active' as const, client_name: 'Jones', address: 'Alpine' },
];

describe('filterJobs', () => {
  it('shows open jobs, active first then bids, by name', () => {
    expect(filterJobs(jobs, '', 'open').map((j) => j.name)).toEqual(['Alpine stairs', 'Park City railing', 'Draper shower']);
  });
  it('searches name, client and address, every word must match', () => {
    expect(filterJobs(jobs, 'acme', 'all').map((j) => j.name)).toEqual(['Lehi office glass']);
    expect(filterJobs(jobs, 'LEHI main', 'all')).toHaveLength(1);
    expect(filterJobs(jobs, 'lehi smith', 'all')).toHaveLength(0);
  });
  it('filters one status', () => {
    expect(filterJobs(jobs, '', 'done').map((j) => j.name)).toEqual(['Lehi office glass']);
    expect(filterJobs(jobs, '', 'all')).toHaveLength(4);
  });
});

describe('dashboard job order', () => {
  const row = (name: string, pctUsed: number | null) => ({ job: { name }, c: { pctUsed } });
  it('puts most over estimate first and no-estimate jobs last', () => {
    expect(byRisk([row('B', 0.5), row('No est', null), row('A', 1.3), row('C', 0.9), row('Also none', null)]).map((r) => r.job.name))
      .toEqual(['A', 'C', 'B', 'Also none', 'No est']);
  });
  it('collected percent', () => {
    expect(collectedPct(10000, 2500)).toBe(0.25);
    expect(collectedPct(null, 100)).toBeNull();
    expect(collectedPct(0, 100)).toBeNull();
    expect(collectedPct(1000, -50)).toBe(0);
  });
});

describe('status change warnings', () => {
  const m = (n: number) => `$${n}`;
  it('warns when marking paid with money owed', () => {
    expect(statusWarning('paid', { status: 'invoiced', balanceDue: 1200, openShifts: 0 }, m)).toMatch(/\$1200 is still owed/);
    expect(statusWarning('paid', { status: 'invoiced', balanceDue: 0, openShifts: 0 }, m)).toBeNull();
    expect(statusWarning('paid', { status: 'invoiced', balanceDue: null, openShifts: 0 }, m)).toBeNull();
  });
  it('warns when closing a job someone is clocked in on', () => {
    expect(statusWarning('done', { status: 'active', balanceDue: 0, openShifts: 2 }, m)).toMatch(/2 crew members are still clocked in/);
    expect(statusWarning('done', { status: 'active', balanceDue: 0, openShifts: 1 }, m)).toMatch(/still clock out/);
    expect(statusWarning('active', { status: 'bid', balanceDue: 5000, openShifts: 0 }, m)).toBeNull();
    expect(statusWarning('done', { status: 'done', balanceDue: 5, openShifts: 1 }, m)).toBeNull();
  });
});

import { defaultJob } from '@core/index.ts';
describe('default job pick', () => {
  const jobs = [{ id: 'a' }, { id: 'b' }];
  it('keeps the current pick, then last used, then the only job', () => {
    expect(defaultJob(jobs, 'b', 'a')).toBe('b');
    expect(defaultJob(jobs, null, 'a')).toBe('a');
    expect(defaultJob(jobs, 'gone', 'gone')).toBeNull();
    expect(defaultJob([{ id: 'x' }], null, null)).toBe('x');
  });
});

import { copyJob } from '@core/index.ts';
describe('copy job', () => {
  it('keeps the money and client, drops the site, starts as a bid', () => {
    const c = copyJob({ name: 'Smith shower', client_name: 'Smith', contract_value: 4200, materials_cost: 900, estimated_hours: 16, geofence_ft: 500 });
    expect(c).toMatchObject({ name: 'Smith shower (copy)', client_name: 'Smith', address: null, lat: null, lng: null, contract_value: 4200, estimated_hours: 16, status: 'bid', geofence_ft: 500 });
  });
  it('does not stack (copy) and stays within 120 characters', () => {
    expect(copyJob({ name: 'Smith shower (copy)' }).name).toBe('Smith shower (copy)');
    expect(copyJob({ name: 'x'.repeat(120) }).name.length).toBe(120);
  });
});

import { pastDue } from '@core/index.ts';
describe('past due jobs', () => {
  it('lists open jobs past their due date, latest first', () => {
    const r = pastDue([
      { name: 'A', status: 'active' as const, due_date: '2026-12-01' },
      { name: 'B', status: 'done' as const, due_date: '2026-11-01' },
      { name: 'C', status: 'active' as const, due_date: '2026-12-11' },
      { name: 'D', status: 'bid' as const, due_date: '2026-11-21' },
      { name: 'E', status: 'active' as const, due_date: null },
    ], '2026-12-11');
    expect(r.map((x) => [x.job.name, x.daysLate])).toEqual([['D', 20], ['A', 10]]);
  });
});

import { dueLabel } from '@core/jobs.ts';
describe('due labels', () => {
  const t = '2026-12-11';
  it('says late, today, tomorrow or the date', () => {
    expect(dueLabel({ status: 'active', due_date: '2026-12-08' }, t)).toBe('3 days late');
    expect(dueLabel({ status: 'active', due_date: '2026-12-10' }, t)).toBe('1 day late');
    expect(dueLabel({ status: 'active', due_date: t }, t)).toBe('Due today');
    expect(dueLabel({ status: 'bid', due_date: '2026-12-12' }, t)).toBe('Due tomorrow');
    expect(dueLabel({ status: 'active', due_date: '2027-01-05' }, t)).toBe('Due Jan 5');
  });
  it('says nothing for finished jobs or no date', () => {
    expect(dueLabel({ status: 'done', due_date: '2026-12-01' }, t)).toBeNull();
    expect(dueLabel({ status: 'active', due_date: null }, t)).toBeNull();
  });
});

import { estimateAccuracy } from '@core/jobs.ts';
describe('estimate accuracy', () => {
  it('weights by hours across finished jobs with estimates', () => {
    const r = estimateAccuracy([
      { job: { status: 'paid', estimated_hours: 100 }, c: { hours: 120 } },
      { job: { status: 'done', estimated_hours: 20 }, c: { hours: 18 } },
      { job: { status: 'active', estimated_hours: 50 }, c: { hours: 70 } },
      { job: { status: 'paid', estimated_hours: null }, c: { hours: 30 } },
    ]);
    expect(r?.jobs).toBe(2);
    expect(r?.pctUsed).toBeCloseTo(138 / 120);
  });
  it('waits for at least two finished jobs', () => {
    expect(estimateAccuracy([{ job: { status: 'paid', estimated_hours: 10 }, c: { hours: 12 } }])).toBeNull();
  });
});

import { crewJobOrder } from '@core/jobs.ts';
describe('assigned jobs', () => {
  it('puts assigned jobs first and picks the only assigned one', () => {
    const jobs = [{ id: 'a', name: 'Alpha' }, { id: 'z', name: 'Zion', assigned: true }, { id: 'b', name: 'Beta', assigned: false }];
    expect(crewJobOrder(jobs).map((j) => j.id)).toEqual(['z', 'a', 'b']);
    expect(defaultJob(jobs, null, null)).toBe('z');
    expect(defaultJob(jobs, null, 'a')).toBe('a');
  });
});

describe('setupSteps', () => {
  it('ticks off as Noah sets things up', async () => {
    const { setupSteps } = await import('@core/index.ts');
    const fresh = setupSteps({ reportEmail: null, jobs: [], people: [{ role: 'owner', active: true }] });
    expect(fresh.filter((s) => s.done)).toHaveLength(0);
    const ready = setupSteps({ reportEmail: 'x@y.test', jobs: [{ lat: 40 }], people: [{ role: 'owner', active: true }, { role: 'crew', active: true }] });
    expect(ready.every((s) => s.done)).toBe(true);
    expect(setupSteps({ reportEmail: '  ', jobs: [{ lat: null }], people: [{ role: 'crew', active: false }] }).map((s) => s.done)).toEqual([false, true, false, false]);
    const { setupIntro } = await import('@core/jobs.ts');
    expect(setupIntro()).toMatch(/once/);
    expect(fresh.map((s) => s.label).join(' ')).toMatch(/email/);
    expect(fresh.map((s) => s.label).join(' ')).toMatch(/Set pin here/);
    expect(setupSteps({ reportEmail: null, jobs: [{ id: 'j1', lat: null }], people: [] }).map((s) => s.href)).toEqual(['/reports', '/jobs', '/jobs/j1', '/crew']);
    const { crewDaySteps } = await import('@core/jobs.ts');
    expect(crewDaySteps()).toHaveLength(3);
    expect(crewDaySteps()[0]).toMatch(/Clock in/);
    expect(crewDaySteps()[2]).toMatch(/Do not delete the app/);
  });
});

import { dueSoon } from '@core/jobs.ts';
describe('dueSoon', () => {
  it('lists open jobs due within a week, soonest first', () => {
    const jobs = [
      { name: 'Late', status: 'active' as const, due_date: '2026-12-08' },
      { name: 'Friday', status: 'active' as const, due_date: '2026-12-11' },
      { name: 'Today', status: 'bid' as const, due_date: '2026-12-09' },
      { name: 'Next month', status: 'active' as const, due_date: '2027-01-10' },
      { name: 'Done', status: 'done' as const, due_date: '2026-12-10' },
    ];
    expect(dueSoon(jobs, '2026-12-09').map((j) => j.name)).toEqual(['Today', 'Friday']);
  });
});

import { jobSheetText } from '@core/jobs.ts';
describe('jobSheetText', () => {
  it('has where, when and crew notes but never money or private notes', () => {
    const t = jobSheetText({ name: 'Park City railing', address: '1 Main St', lat: null, lng: null, crew_notes: 'Gate code 1234', start_date: '2026-12-14', due_date: '2026-12-18',
      ...({ contract_value: 20000, owner_notes: 'Client pays slow' } as object) });
    expect(t).toContain('Address: 1 Main St');
    expect(t).toContain('Directions: https://maps.apple.com/?daddr=1%20Main%20St');
    expect(t).toContain('Starts Dec 14');
    expect(t).toContain('Due Dec 18');
    expect(t).toContain('Notes: Gate code 1234');
    expect(t).not.toMatch(/20000|20,000|pays slow/);
  });
});

import { statusLabel } from '@core/jobs.ts';
describe('statusLabel', () => {
  it('capitalizes each status', () => {
    expect(['bid', 'active', 'done', 'invoiced', 'paid'].map((x) => statusLabel(x as 'bid'))).toEqual(['Bid', 'Active', 'Done', 'Invoiced', 'Paid']);
  });
});


import { shortDate } from '@core/jobs.ts';
describe('shortDate', () => {
  it('reads like Dec 9', () => { expect(shortDate('2026-12-09')).toBe('Dec 9'); expect(shortDate('2027-01-31')).toBe('Jan 31'); expect(shortDate('2025-12-09', '2026-01-02')).toBe('Dec 9, 2025'); expect(shortDate('2026-12-09', '2026-01-02')).toBe('Dec 9'); });
});
