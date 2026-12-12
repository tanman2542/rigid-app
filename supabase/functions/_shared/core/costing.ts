import type { Job, Person, Shift } from './types.ts';
import { shiftHours } from './time.ts';

export interface JobMoney { expenses?: number; collected?: number; /** Precomputed all-time labor (from the job_costs view); used instead of shifts when given. */ labor?: { hours: number; cost: number }; /** Percent added to wages for payroll taxes and insurance, e.g. 18. */ burdenPct?: number }

export interface JobCosting {
  job_id: string;
  hours: number;
  laborCost: number;
  laborLeft: number;
  projectedProfit: number | null;
  margin: number | null; // 0..1
  pctUsed: number | null; // hours / estimate, 0..n
  overEstimate: boolean;
  hoursOver: number;
  avgRate: number;
  otherCosts: number; // what counts for materials and other costs in the profit math
  collected: number;
  balanceDue: number | null;
}

const OPEN: Job['status'][] = ['bid', 'active'];

/**
 * Job costing from shifts. Labor uses each person's own rate, or `defaultRate`
 * when a rate is missing. Labor still to come on open jobs is the hours left on
 * the estimate at the job's average rate so far.
 */
export function jobCosting(job: Job, shifts: Shift[], people: Person[], defaultRate: number, now: Date = new Date(), money: JobMoney = {}): JobCosting {
  const rate = new Map(people.map((p) => [p.id, p.hourly_rate ?? defaultRate]));
  let hours = 0;
  let laborCost = 0;
  for (const s of money.labor ? [] : shifts) {
    if (s.job_id !== job.id) continue;
    const h = shiftHours(s, now);
    hours += h;
    laborCost += h * (s.pay_rate ?? rate.get(s.user_id) ?? defaultRate);
  }
  if (money.labor) { hours = Number(money.labor.hours); laborCost = Number(money.labor.cost); }
  const burden = 1 + Math.max(0, money.burdenPct ?? 0) / 100;
  laborCost *= burden;
  const avgRate = hours > 0 ? laborCost / hours : defaultRate * burden;
  const est = job.estimated_hours ?? null;
  const open = OPEN.includes(job.status);
  const laborLeft = open && est != null ? Math.max(est - hours, 0) * avgRate : 0;
  const contract = job.contract_value ?? null;
  // Materials budget vs. recorded expenses: open jobs count whichever is larger (more spending may come);
  // closed jobs use what was actually recorded, falling back to the budget if nothing was recorded.
  const budget = job.materials_cost ?? 0;
  const spent = money.expenses ?? 0;
  const otherCosts = open ? Math.max(budget, spent) : spent > 0 ? spent : budget;
  const projectedProfit = contract == null ? null : contract - otherCosts - laborCost - laborLeft;
  const collected = money.collected ?? 0;
  const balanceDue = contract == null ? null : contract - collected;
  const margin = contract && projectedProfit != null ? projectedProfit / contract : null;
  const pctUsed = est && est > 0 ? hours / est : null;
  const hoursOver = est != null ? Math.max(hours - est, 0) : 0;
  return { job_id: job.id, hours, laborCost, laborLeft, projectedProfit, margin, pctUsed, overEstimate: hoursOver > 0, hoursOver, avgRate, otherCosts, collected, balanceDue };
}

/** Whole dollars, e.g. "$12,640" or "-$300". */
export function formatMoney(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '—';
  const r = Math.round(n);
  return (r < 0 ? '-$' : '$') + Math.abs(r).toLocaleString('en-US');
}

/** "41%" */
export function formatPct(x: number | null | undefined): string {
  if (x == null || !Number.isFinite(x)) return '—';
  return `${Math.round(x * 100)}%`;
}

/** Totals by category (or payment method), biggest first, rounded to cents. */
export function totalsBy<T extends { amount: number | string }>(rows: T[], key: (r: T) => string | null | undefined): { key: string; total: number; count: number }[] {
  const m = new Map<string, { total: number; count: number }>();
  for (const r of rows) {
    const k = key(r) || 'other';
    const cur = m.get(k) ?? { total: 0, count: 0 };
    m.set(k, { total: cur.total + Number(r.amount), count: cur.count + 1 });
  }
  return [...m.entries()].map(([k, v]) => ({ key: k, total: Math.round(v.total * 100) / 100, count: v.count })).sort((a, b) => b.total - a.total || a.key.localeCompare(b.key));
}

/**
 * Projected profit per crew hour: the number that compares a $3,000 shower with a $40,000 railing.
 * Uses the estimate's hours on open jobs (so it isn't huge on day one) and real hours once done.
 */
export function profitPerHour(job: Pick<Job, 'status' | 'estimated_hours'>, c: Pick<JobCosting, 'projectedProfit' | 'hours'>): number | null {
  if (c.projectedProfit == null) return null;
  const open = job.status === 'bid' || job.status === 'active';
  const h = open ? Math.max(c.hours, job.estimated_hours ?? 0) : c.hours;
  return h > 0 ? c.projectedProfit / h : null;
}

/** Quick check of a bid before saving: labor at the default rate (plus burden) and what is left. */
export function bidPreview(x: { contract: number | null; materials: number | null; hours: number | null; rate: number; burdenPct?: number }): { labor: number; profit: number; margin: number } | null {
  if (x.contract == null || x.hours == null || x.contract <= 0) return null;
  const labor = x.hours * x.rate * (1 + (x.burdenPct ?? 0) / 100);
  const profit = x.contract - (x.materials ?? 0) - labor;
  return { labor, profit, margin: profit / x.contract };
}
