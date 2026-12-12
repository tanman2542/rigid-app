import { describe, expect, it } from 'vitest';
import { formatMoney, formatPct, jobCosting } from '@core/index.ts';
import { jobs, people, shift } from './fixtures.ts';

describe('costing', () => {
  const shifts = [
    shift('s1', 'u1', 'j1', '2026-12-08T14:00:00Z', '2026-12-08T22:00:00Z'), // 8h at 30
    shift('s2', 'u2', 'j1', '2026-12-08T14:00:00Z', '2026-12-08T18:00:00Z'), // 4h at 25
    shift('s3', 'u3', 'j1', '2026-12-08T14:00:00Z', '2026-12-08T16:00:00Z'), // 2h at default 34
    shift('s4', 'u1', 'j2', '2026-12-08T14:00:00Z', '2026-12-08T16:00:00Z'),
  ];
  it('uses each rate and projects labor left', () => {
    const c = jobCosting(jobs[0], shifts, people, 34);
    expect(c.hours).toBe(14);
    expect(c.laborCost).toBe(240 + 100 + 68);
    expect(c.laborLeft).toBeCloseTo(86 * (408 / 14));
    expect(c.projectedProfit).toBeCloseTo(20000 - 6000 - 408 - 86 * (408 / 14));
    expect(c.pctUsed).toBeCloseTo(0.14);
    expect(c.overEstimate).toBe(false);
  });
  it('closed job has no labor left', () => {
    const c = jobCosting(jobs[1], shifts, people, 34);
    expect(c.laborLeft).toBe(0);
    expect(c.projectedProfit).toBe(5000 - 1200 - 60);
  });
  it('over estimate', () => {
    const c = jobCosting({ ...jobs[1], estimated_hours: 1 }, shifts, people, 34);
    expect(c.overEstimate).toBe(true);
    expect(c.hoursOver).toBe(1);
  });
  it('no contract means no profit', () => {
    const c = jobCosting({ id: 'x', name: 'x', status: 'active' }, [], people, 34);
    expect(c.projectedProfit).toBeNull();
    expect(c.margin).toBeNull();
  });
  it('formats money and percent', () => {
    expect(formatMoney(12640.4)).toBe('$12,640');
    expect(formatMoney(-300)).toBe('-$300');
    expect(formatMoney(null)).toBe('—');
    expect(formatPct(0.414)).toBe('41%');
  });
  it('expenses and payments', () => {
    const open = jobCosting(jobs[0], [], people, 34, new Date(), { expenses: 4000, collected: 5000 });
    expect(open.otherCosts).toBe(6000); // budget is larger, more may come
    expect(open.balanceDue).toBe(15000);
    const over = jobCosting(jobs[0], [], people, 34, new Date(), { expenses: 7500 });
    expect(over.otherCosts).toBe(7500);
    const closed = jobCosting(jobs[1], [], people, 34, new Date(), { expenses: 900, collected: 5000 });
    expect(closed.otherCosts).toBe(900); // actuals win once the job is closed
    expect(closed.projectedProfit).toBe(4100);
    expect(closed.balanceDue).toBe(0);
    expect(jobCosting(jobs[1], [], people, 34).otherCosts).toBe(1200); // nothing recorded, use budget
  });
  it('uses precomputed all-time labor when given', () => {
    const c = jobCosting(jobs[0], shifts, people, 34, new Date(), { labor: { hours: 50, cost: 1500 } });
    expect(c.hours).toBe(50);
    expect(c.laborCost).toBe(1500);
    expect(c.laborLeft).toBe(50 * 30);
  });
  it('labor uses the rate saved on each shift', () => {
    const job = jobs.find((j) => j.id === 'j1')!;
    const sh = [shift('a', 'u1', 'j1', '2026-12-08T14:00:00Z', '2026-12-08T22:00:00Z', { pay_rate: 20 })];
    expect(jobCosting(job, sh, people, 34, new Date('2026-12-09T00:00:00Z')).laborCost).toBeCloseTo(160);
  });
  it('labor burden raises job labor cost, not hours', () => {
    const job = jobs.find((j) => j.id === 'j1')!;
    const sh = [shift('a', 'u1', 'j1', '2026-12-08T14:00:00Z', '2026-12-08T22:00:00Z', { pay_rate: 20 })];
    const c = jobCosting(job, sh, people, 34, new Date('2026-12-09T00:00:00Z'), { burdenPct: 25 });
    expect(c.laborCost).toBeCloseTo(200);
    expect(c.hours).toBeCloseTo(8);
    expect(c.avgRate).toBeCloseTo(25);
  });
});

import { totalsBy } from '@core/costing.ts';
describe('totals by category', () => {
  it('groups, rounds and sorts biggest first; blank counts as other', () => {
    const rows = [{ amount: '100.10', category: 'materials' }, { amount: 50, category: 'fuel' }, { amount: 0.2, category: 'materials' }, { amount: 50, category: null }];
    expect(totalsBy(rows, (r) => r.category)).toEqual([
      { key: 'materials', total: 100.3, count: 2 }, { key: 'fuel', total: 50, count: 1 }, { key: 'other', total: 50, count: 1 },
    ]);
  });
});

import { profitPerHour } from '@core/costing.ts';
describe('profit per crew hour', () => {
  it('uses estimate hours while open, real hours when done', () => {
    expect(profitPerHour({ status: 'active', estimated_hours: 40 }, { projectedProfit: 2000, hours: 4 })).toBe(50);
    expect(profitPerHour({ status: 'active', estimated_hours: 40 }, { projectedProfit: 2000, hours: 50 })).toBe(40);
    expect(profitPerHour({ status: 'done', estimated_hours: 40 }, { projectedProfit: 2000, hours: 25 })).toBe(80);
    expect(profitPerHour({ status: 'done', estimated_hours: null }, { projectedProfit: null, hours: 25 })).toBeNull();
    expect(profitPerHour({ status: 'bid', estimated_hours: null }, { projectedProfit: 500, hours: 0 })).toBeNull();
  });
});

describe('bidPreview', () => {
  it('works out labor and profit before a job is saved', async () => {
    const { bidPreview } = await import('@core/index.ts');
    const p = bidPreview({ contract: 10000, materials: 3000, hours: 100, rate: 30, burdenPct: 20 })!;
    expect(p.labor).toBeCloseTo(3600, 5);
    expect(p.profit).toBeCloseTo(3400, 5);
    expect(p.margin).toBeCloseTo(0.34, 5);
    expect(bidPreview({ contract: null, materials: 0, hours: 10, rate: 30 })).toBeNull();
    expect(bidPreview({ contract: 1000, materials: 900, hours: 10, rate: 30 })!.profit).toBeCloseTo(-200, 5);
  });
});
