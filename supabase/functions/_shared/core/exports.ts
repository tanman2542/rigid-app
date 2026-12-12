// CSV exports for Noah's bookkeeper or spreadsheet. Plain columns, one header row.
import { csvCell } from './report.ts';
import { formatLocal, formatLocalDate, hoursInPeriod, shiftHours } from './time.ts';
import type { Job, Period, Person, Shift } from './types.ts';
import { profitPerHour, type JobCosting } from './costing.ts';

const toCsv = (rows: (string | number)[][]) => rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
const money = (n: number) => n.toFixed(2);

/** Every shift on one job with hours and labor cost, plus a total row. Open shifts count up to now. */
export function jobShiftsCsv(job: Pick<Job, 'name'>, shifts: (Shift & { pay_rate?: number | null })[], people: Person[], timeZone: string, defaultRate: number, burdenPct = 0, now: Date = new Date()): string {
  const person = new Map(people.map((p) => [p.id, p]));
  const rows: (string | number)[][] = [['job', 'date', 'person', 'clock_in', 'clock_out', 'break_min', 'hours', 'rate', 'labor_cost', 'note']];
  let hours = 0, cost = 0;
  const burden = 1 + Math.max(burdenPct, 0) / 100;
  for (const s of [...shifts].sort((a, b) => a.clock_in_at.localeCompare(b.clock_in_at))) {
    const h = shiftHours(s, now);
    const rate = s.pay_rate ?? person.get(s.user_id)?.hourly_rate ?? defaultRate;
    const c = h * rate * burden;
    hours += h; cost += c;
    rows.push([job.name, formatLocalDate(s.clock_in_at, timeZone), person.get(s.user_id)?.full_name ?? 'Unknown', formatLocal(s.clock_in_at, timeZone),
      s.clock_out_at ? formatLocal(s.clock_out_at, timeZone) : 'still in', s.break_minutes ?? 0, h.toFixed(2), money(rate), money(c), s.note ?? '']);
  }
  rows.push(['TOTAL', '', '', '', '', '', hours.toFixed(2), '', money(cost), burdenPct > 0 ? `labor includes ${burdenPct}% burden` : '']);
  return toCsv(rows);
}

/** One row per job with money and hours, for a bookkeeper or a spreadsheet. Blank means not set. */
export function jobsSummaryCsv(rows: { job: Pick<Job, 'name' | 'client_name' | 'status' | 'contract_value' | 'estimated_hours'>; c: JobCosting }[]): string {
  const out: (string | number)[][] = [['job', 'client', 'status', 'contract', 'collected', 'still_owed', 'estimated_hours', 'hours', 'labor_cost', 'materials_other', 'projected_profit', 'margin_pct', 'profit_per_crew_hour']];
  const opt = (n: number | null | undefined) => (n == null ? '' : money(n));
  for (const { job, c } of [...rows].sort((a, b) => a.job.name.localeCompare(b.job.name))) {
    out.push([job.name, job.client_name ?? '', job.status, opt(job.contract_value), money(c.collected), opt(c.balanceDue), job.estimated_hours ?? '',
      c.hours.toFixed(2), money(c.laborCost), money(c.otherCosts), opt(c.projectedProfit), c.margin == null ? '' : (c.margin * 100).toFixed(1), opt(profitPerHour(job, c))]);
  }
  return toCsv(out);
}

/** Every shift in a pay week, grouped by person with a subtotal, so a bookkeeper can check payroll against jobs. */
export function weekTimesheetCsv(shifts: Shift[], people: Person[], jobs: Pick<Job, 'id' | 'name'>[], period: Period, timeZone: string, now: Date = new Date()): string {
  const name = new Map(people.map((p) => [p.id, p.full_name ?? 'Unknown']));
  const job = new Map(jobs.map((j) => [j.id, j.name]));
  const inWeek = shifts.filter((s) => hoursInPeriod(s, period, now) > 0)
    .sort((a, b) => (name.get(a.user_id) ?? '').localeCompare(name.get(b.user_id) ?? '') || a.clock_in_at.localeCompare(b.clock_in_at));
  const rows: (string | number)[][] = [['person', 'date', 'job', 'clock_in', 'clock_out', 'break_min', 'hours']];
  let who: string | null = null, sub = 0;
  const close = () => { if (who != null) rows.push([`${who} total`, '', '', '', '', '', sub.toFixed(2)]); };
  for (const s of inWeek) {
    const n = name.get(s.user_id) ?? 'Unknown';
    if (n !== who) { close(); who = n; sub = 0; }
    const h = hoursInPeriod(s, period, now);
    sub += h;
    rows.push([n, formatLocalDate(s.clock_in_at, timeZone), job.get(s.job_id) ?? 'Unknown job', formatLocal(s.clock_in_at, timeZone),
      s.clock_out_at ? formatLocal(s.clock_out_at, timeZone) : 'still in', s.break_minutes ?? 0, h.toFixed(2)]);
  }
  close();
  return toCsv(rows);
}
