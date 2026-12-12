import type { Period, Person, Shift } from './types.ts';
import { addLocalDays, formatLocal, hoursInPeriod, startOfLocalWeek } from './time.ts';

export interface PersonHours {
  user_id: string;
  name: string;
  total: number;
  regular: number;
  overtime: number;
  pay: number | null;
}

/**
 * Hours per person in a period, split into regular and overtime by pay week.
 * Overtime is hours over `otWeeklyHours` in each Monday to Sunday week.
 * Overtime pay is 1.5x when the person has a rate.
 */
export function hoursByPerson(shifts: Shift[], people: Person[], period: Period, timeZone: string, otWeeklyHours: number, now: Date = new Date()): PersonHours[] {
  const weeks: Period[] = [];
  let ws = startOfLocalWeek(period.start, timeZone);
  while (ws < period.end) {
    const we = addLocalDays(ws, 7, timeZone);
    weeks.push({ start: ws, end: we });
    ws = we;
  }
  const byId = new Map(people.map((p) => [p.id, p]));
  const out = new Map<string, PersonHours>();
  for (const userId of new Set(shifts.map((s) => s.user_id))) {
    const mine = shifts.filter((s) => s.user_id === userId);
    const p = byId.get(userId);
    const rateOf = (s: Shift) => s.pay_rate ?? p?.hourly_rate ?? null;
    const hasRate = mine.every((s) => rateOf(s) != null);
    let total = 0;
    let overtime = 0;
    let pay = 0;
    for (const w of weeks) {
      // Overtime counts the whole week's hours, even days outside the report period.
      const weekHours = mine.reduce((a, s) => a + hoursInPeriod(s, w, now), 0);
      const clip: Period = { start: new Date(Math.max(w.start.getTime(), period.start.getTime())), end: new Date(Math.min(w.end.getTime(), period.end.getTime())) };
      const inPeriod = mine.reduce((a, s) => a + hoursInPeriod(s, clip, now), 0);
      const before = mine.reduce((a, s) => a + hoursInPeriod(s, { start: w.start, end: clip.start }, now), 0);
      const otBefore = Math.max(0, before - otWeeklyHours);
      const otThrough = Math.max(0, Math.min(weekHours, before + inPeriod) - otWeeklyHours);
      const ot = Math.max(0, otThrough - otBefore);
      total += inPeriod;
      overtime += ot;
      if (hasRate) {
        // Straight time at each shift's rate, plus half the week's average rate for overtime hours.
        const straight = mine.reduce((a, s) => a + hoursInPeriod(s, clip, now) * rateOf(s)!, 0);
        const weekStraight = mine.reduce((a, s) => a + hoursInPeriod(s, w, now) * rateOf(s)!, 0);
        const avg = weekHours > 0 ? weekStraight / weekHours : 0;
        pay += straight + ot * avg * 0.5;
      }
    }
    const regular = total - overtime;
    out.set(userId, {
      user_id: userId, name: p?.full_name ?? 'Unknown', total, regular, overtime,
      pay: hasRate ? pay : null,
    });
  }
  return [...out.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
}

/** Payroll CSV for a pay period: one row per person, plus a total row. Rates come from people. */
export function payrollCsv(rows: PersonHours[], people: Person[], periodLabel: string): string {
  const rate = new Map(people.map((p) => [p.id, p.hourly_rate]));
  const cell = (v: unknown) => { let x = String(v ?? ''); if (/^[=+\-@\t\r]/.test(x)) x = `'${x}`; return /[",\n\r]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x; };
  const r2 = (n: number) => (Math.round(n * 100) / 100).toFixed(2);
  const lines = [['period', 'name', 'rate', 'regular_hours', 'overtime_hours', 'total_hours', 'gross_pay_est']];
  const sorted = [...rows].sort((a, b) => a.name.localeCompare(b.name));
  for (const p of sorted) {
    const rt = rate.get(p.user_id);
    lines.push([periodLabel, p.name, rt != null ? r2(rt) : '', r2(p.regular), r2(p.overtime), r2(p.total), p.pay != null ? r2(p.pay) : '']);
  }
  const sum = (f: (p: PersonHours) => number) => sorted.reduce((a, p) => a + f(p), 0);
  lines.push([periodLabel, 'TOTAL', '', r2(sum((p) => p.regular)), r2(sum((p) => p.overtime)), r2(sum((p) => p.total)), r2(sum((p) => p.pay ?? 0))]);
  return lines.map((l) => l.map(cell).join(',')).join('\r\n') + '\r\n';
}

/** Is this pay period fully covered by the payroll lock? */
export function isPeriodLocked(period: { end: Date }, lockedBefore: string | null | undefined): boolean {
  return !!lockedBefore && new Date(lockedBefore).getTime() >= period.end.getTime();
}

/** A finished shift inside an approved (locked) pay week can't be corrected until the week is unlocked. */
export function isShiftLocked(s: { clock_in_at: string; clock_out_at?: string | null }, lockedBefore: string | null | undefined): boolean {
  return !!lockedBefore && !!s.clock_out_at && new Date(s.clock_in_at).getTime() < new Date(lockedBefore).getTime();
}

/** Last week had work and hasn't been approved: a nudge for the owner before payroll. */
export function needsApproval(lastWeek: { start: Date; end: Date }, shifts: { clock_in_at: string; clock_out_at?: string | null }[], lockedBefore: string | null | undefined): boolean {
  if (isPeriodLocked(lastWeek, lockedBefore)) return false;
  return shifts.some((s) => { const t = new Date(s.clock_in_at).getTime(); return t >= lastWeek.start.getTime() && t < lastWeek.end.getTime(); });
}

/** Why a shift needs the owner's look (empty when it looks fine). */
export function reviewReasons(s: { clock_in_at: string; clock_out_at?: string | null; break_minutes?: number | null; offline_in?: boolean | null; offline_out?: boolean | null; in_on_site?: boolean | null; out_on_site?: boolean | null; edit_reason?: string | null }, now: Date = new Date()): string[] {
  const r: string[] = [];
  if (!s.clock_out_at) r.push('still clocked in');
  if (s.in_on_site === false || s.out_on_site === false) r.push('away from the site');
  if (s.offline_in || s.offline_out) r.push('saved without signal');
  if (s.edit_reason?.startsWith('Auto-closed')) r.push('auto-closed');
  const end = s.clock_out_at ? new Date(s.clock_out_at).getTime() : now.getTime();
  if ((end - new Date(s.clock_in_at).getTime()) / 3_600_000 - (s.break_minutes ?? 0) / 60 > 12) r.push('over 12 hours');
  return r;
}

/** The change the owner sends to clock someone out now. A running break ends and its minutes count as unpaid. */
export function ownerClockOutPatch(s: { break_started_at?: string | null; break_minutes?: number | null }, now: Date = new Date()) {
  const extra = s.break_started_at ? Math.max(Math.ceil((now.getTime() - new Date(s.break_started_at).getTime()) / 60_000), 0) : 0;
  return { clock_out_at: now.toISOString(), break_started_at: null, break_minutes: (s.break_minutes ?? 0) + extra, edit_reason: 'Clocked out by the owner from the dashboard' };
}

/** One person's hours in each of the last `weeks` full pay weeks, oldest first. */
export function weeklyHistory(shifts: Pick<Shift, 'user_id' | 'clock_in_at' | 'clock_out_at' | 'break_minutes'>[], userId: string, weeks: number, now: Date, timeZone: string): number[] {
  const thisWeek = startOfLocalWeek(now, timeZone);
  const mine = shifts.filter((s) => s.user_id === userId);
  const out: number[] = [];
  for (let i = weeks; i >= 1; i--) {
    const period = { start: addLocalDays(thisWeek, -7 * i, timeZone), end: addLocalDays(thisWeek, -7 * (i - 1), timeZone) };
    out.push(mine.reduce((a, s) => a + hoursInPeriod(s, period, now), 0));
  }
  return out;
}

/** A heads-up for the crew when the week is close to (or past) the overtime line. */
export function overtimeHeadsUp(weekHours: number, otAfter: number, warnWithin = 4): string | null {
  if (!(otAfter > 0) || weekHours <= 0) return null;
  const fmt = (h: number) => (Math.round(h * 10) / 10).toString();
  if (weekHours >= otAfter) return `You are in overtime this week (${fmt(weekHours)} h, overtime after ${fmt(otAfter)} h).`;
  if (otAfter - weekHours <= warnWithin) return `${fmt(otAfter - weekHours)} h until overtime this week.`;
  return null;
}

export interface ShiftEditRecord {
  created_at: string; reason: string | null;
  old_clock_in_at: string | null; new_clock_in_at: string | null;
  old_clock_out_at: string | null; new_clock_out_at: string | null;
  old_break_minutes: number | null; new_break_minutes: number | null;
  old_job_id: string | null; new_job_id: string | null;
}
/** One line per saved change, in plain words: what moved, from what, to what. */
export function describeEdit(e: ShiftEditRecord, timeZone: string, jobName: (id: string) => string, who?: string): string {
  const t = (x: string | null) => (x ? formatLocal(x, timeZone) : 'open');
  const parts: string[] = [];
  if (e.old_clock_in_at !== e.new_clock_in_at) parts.push(`clock in ${t(e.old_clock_in_at)} to ${t(e.new_clock_in_at)}`);
  if (e.old_clock_out_at !== e.new_clock_out_at) parts.push(`clock out ${t(e.old_clock_out_at)} to ${t(e.new_clock_out_at)}`);
  if ((e.old_break_minutes ?? 0) !== (e.new_break_minutes ?? 0)) parts.push(`break ${e.old_break_minutes ?? 0} to ${e.new_break_minutes ?? 0} min`);
  if (e.old_job_id !== e.new_job_id && e.old_job_id && e.new_job_id) parts.push(`job ${jobName(e.old_job_id)} to ${jobName(e.new_job_id)}`);
  const what = parts.length ? parts.join('; ') : 'no time change';
  return `${formatLocal(e.created_at, timeZone)}${who ? ` by ${who}` : ''}: ${what}${e.reason ? ` (${e.reason})` : ''}`;
}

/** When someone last clocked in, from the shifts loaded, or null. */
export function lastClockIn(shifts: Pick<Shift, 'user_id' | 'clock_in_at'>[], userId: string): string | null {
  let best: string | null = null;
  for (const s of shifts) if (s.user_id === userId && (best == null || s.clock_in_at > best)) best = s.clock_in_at;
  return best;
}

/** Crew list order: owners, then active crew by name, then switched-off people. */
export function crewOrder<T extends { full_name: string | null; role: string; active: boolean }>(people: T[]): T[] {
  const rank = (p: T) => (p.role === 'owner' ? 0 : p.active ? 1 : 2);
  return [...people].sort((a, b) => rank(a) - rank(b) || (a.full_name ?? '').localeCompare(b.full_name ?? ''));
}

