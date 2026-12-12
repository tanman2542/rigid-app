import type { Period, ReportFrequency, Shift } from './types.ts';

const MS_HOUR = 3_600_000;

/** Hours worked on a shift, minus breaks. Open shifts count up to `now`. Never negative. */
export function shiftHours(shift: Pick<Shift, 'clock_in_at' | 'clock_out_at' | 'break_minutes'>, now: Date = new Date()): number {
  const start = new Date(shift.clock_in_at).getTime();
  const end = shift.clock_out_at ? new Date(shift.clock_out_at).getTime() : now.getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end)) return 0;
  const worked = (end - start) / MS_HOUR - (shift.break_minutes ?? 0) / 60;
  return Math.max(0, worked);
}

/** "7:05:09" style timer text. */
export function formatTimer(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const x = s % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}`;
}

/** Hours to one decimal, e.g. 7.5. */
export function formatHours(h: number): string {
  return (Math.round(h * 10) / 10).toFixed(1);
}

interface LocalParts { year: number; month: number; day: number; hour: number; minute: number; second: number; weekday: number }

const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** Wall-clock parts of an instant in a time zone. */
export function localParts(date: Date, timeZone: string): LocalParts {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
    hour: 'numeric', minute: 'numeric', second: 'numeric', weekday: 'short',
  });
  const p: Record<string, string> = {};
  for (const part of fmt.formatToParts(date)) p[part.type] = part.value;
  return {
    year: Number(p.year), month: Number(p.month), day: Number(p.day),
    hour: Number(p.hour) % 24, minute: Number(p.minute), second: Number(p.second),
    weekday: WEEKDAYS[p.weekday] ?? 0,
  };
}

/** Offset of a time zone from UTC at an instant, in ms (Denver in winter = -7h). */
export function tzOffsetMs(date: Date, timeZone: string): number {
  const p = localParts(date, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** The UTC instant of a local wall-clock time in a time zone. Handles DST. */
export function zonedToUtc(year: number, month: number, day: number, hour: number, minute: number, timeZone: string): Date {
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  let utc = guess - tzOffsetMs(new Date(guess), timeZone);
  const second = guess - tzOffsetMs(new Date(utc), timeZone);
  if (second !== utc) utc = second;
  return new Date(utc);
}

/** Start of the local day containing `date`, as a UTC instant. */
export function startOfLocalDay(date: Date, timeZone: string): Date {
  const p = localParts(date, timeZone);
  return zonedToUtc(p.year, p.month, p.day, 0, 0, timeZone);
}

/** Add whole local days (DST-safe). */
export function addLocalDays(date: Date, days: number, timeZone: string): Date {
  const p = localParts(date, timeZone);
  const d = new Date(Date.UTC(p.year, p.month - 1, p.day + days));
  return zonedToUtc(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), p.hour, p.minute, timeZone);
}

/** Start of the pay week (default Monday) containing `date`. */
export function startOfLocalWeek(date: Date, timeZone: string, weekStartsOn = 1): Date {
  const day0 = startOfLocalDay(date, timeZone);
  const wd = localParts(day0, timeZone).weekday;
  const back = (wd - weekStartsOn + 7) % 7;
  return addLocalDays(day0, -back, timeZone);
}

/** The last complete report period before `now`: yesterday, or last full week. */
export function lastCompletePeriod(frequency: ReportFrequency, now: Date, timeZone: string, weekStartsOn = 1): Period {
  if (frequency === 'daily') {
    const end = startOfLocalDay(now, timeZone);
    return { start: addLocalDays(end, -1, timeZone), end };
  }
  const end = startOfLocalWeek(now, timeZone, weekStartsOn);
  return { start: addLocalDays(end, -7, timeZone), end };
}

/** The current pay week so far. */
export function currentWeek(now: Date, timeZone: string, weekStartsOn = 1): Period {
  const start = startOfLocalWeek(now, timeZone, weekStartsOn);
  return { start, end: addLocalDays(start, 7, timeZone) };
}

export type RangeKind = 'week' | 'lastWeek' | 'month' | 'last30';
export const RANGE_LABELS: Record<RangeKind, string> = { week: 'This week', lastWeek: 'Last week', month: 'This month', last30: 'Last 30 days' };

/** Date range for the owner dashboard, in the company time zone. */
export function rangeFor(kind: RangeKind, now: Date, timeZone: string): Period {
  if (kind === 'week') return currentWeek(now, timeZone);
  if (kind === 'lastWeek') return lastCompletePeriod('weekly', now, timeZone);
  const today = startOfLocalDay(now, timeZone);
  if (kind === 'month') {
    const p = localParts(now, timeZone);
    return { start: zonedToUtc(p.year, p.month, 1, 0, 0, timeZone), end: addLocalDays(today, 1, timeZone) };
  }
  return { start: addLocalDays(today, -29, timeZone), end: addLocalDays(today, 1, timeZone) };
}

/** Hours of a shift that fall inside a period (shifts crossing midnight are split). */
export function hoursInPeriod(shift: Pick<Shift, 'clock_in_at' | 'clock_out_at' | 'break_minutes'>, period: Period, now: Date = new Date()): number {
  const s = new Date(shift.clock_in_at).getTime();
  const e = shift.clock_out_at ? new Date(shift.clock_out_at).getTime() : now.getTime();
  const a = Math.max(s, period.start.getTime());
  const b = Math.min(e, period.end.getTime());
  if (b <= a) return 0;
  const total = e - s;
  const breakShare = total > 0 ? ((shift.break_minutes ?? 0) / 60) * ((b - a) / total) : 0;
  return Math.max(0, (b - a) / MS_HOUR - breakShare);
}

/** Local date and time text for reports, e.g. "Mon Dec 8, 7:02 AM". */
export function formatLocal(date: Date | string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  }).format(new Date(date));
}

/** Local clock time with weekday, e.g. "Wed 7:05 AM". */
export function formatLocalTime(date: Date | string, timeZone: string, withDay = false): string {
  return new Intl.DateTimeFormat('en-US', { timeZone, ...(withDay ? { weekday: 'short' as const } : {}), hour: 'numeric', minute: '2-digit' }).format(new Date(date));
}

/** Local date text, e.g. "Dec 8, 2026". */
export function formatLocalDate(date: Date | string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-US', { timeZone, month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(date));
}

/** Local time text for an edit box, e.g. "2026-12-09 7:05 AM". */
export function toLocalInput(date: Date | string, timeZone: string): string {
  const p = localParts(new Date(date), timeZone);
  const h12 = p.hour % 12 || 12;
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')} ${h12}:${String(p.minute).padStart(2, '0')} ${p.hour < 12 ? 'AM' : 'PM'}`;
}

/**
 * Parses local time typed by the owner: "2026-12-09 7:05 AM", "2026-12-09 19:05",
 * "12/9/2026 7:05pm", "12/9/26 7am". Returns an ISO instant, or null when it can't be read.
 */
export function parseLocalInput(text: string, timeZone: string): string | null {
  const t = text.trim().toUpperCase().replace(/\s+/g, ' ');
  let y: number, mo: number, d: number, rest: string;
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})[ T](.+)$/);
  if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; rest = m[4]; }
  else {
    m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4}) (.+)$/);
    if (!m) return null;
    mo = +m[1]; d = +m[2]; y = +m[3] < 100 ? 2000 + +m[3] : +m[3]; rest = m[4];
  }
  // "7:05 AM", "19:05", "7am", "7 PM", "7:05p"
  const tm = rest.match(/^(\d{1,2})(?::(\d{2}))?\s?(AM|PM|A|P)?\.?$/);
  if (!tm || (tm[2] == null && !tm[3])) return null;
  let h = +tm[1]; const min = tm[2] == null ? 0 : +tm[2];
  if (tm[3]) { if (h < 1 || h > 12) return null; h = (h % 12) + (tm[3].startsWith('P') ? 12 : 0); }
  if (h > 23 || min > 59 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const check = new Date(Date.UTC(y, mo - 1, d));
  if (check.getUTCMonth() !== mo - 1) return null; // e.g. Feb 30
  return zonedToUtc(y, mo, d, h, min, timeZone).toISOString();
}

/** Paid time so far on a shift in ms: excludes finished breaks and pauses during a break in progress. */
export function workedMs(shift: { clock_in_at: string; clock_out_at?: string | null; break_minutes?: number | null; break_started_at?: string | null }, now: Date = new Date()): number {
  const end = shift.clock_out_at ? new Date(shift.clock_out_at).getTime() : now.getTime();
  const onBreak = !shift.clock_out_at && shift.break_started_at ? Math.max(0, end - new Date(shift.break_started_at).getTime()) : 0;
  return Math.max(0, end - new Date(shift.clock_in_at).getTime() - (shift.break_minutes ?? 0) * 60_000 - onBreak);
}

/** An open shift this long probably means someone forgot to clock out. */
export function looksForgotten(shift: { clock_in_at: string; clock_out_at?: string | null; break_minutes?: number | null; break_started_at?: string | null }, now: Date = new Date(), hours = 12): boolean {
  return !shift.clock_out_at && workedMs(shift, now) >= hours * 3_600_000;
}

/** Note text for a late clock-out, so Noah can fix the time. */
export function forgotNote(stoppedAt: string, existing: string): string {
  const head = `Forgot to clock out. Actually stopped around ${stoppedAt.trim()}.`;
  return existing.trim() ? `${head} ${existing.trim()}` : head;
}

/** The local calendar day of an instant, as YYYY-MM-DD. */
export function localDay(date: Date, timeZone: string): string {
  const p = localParts(date, timeZone);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

/** Hours worked so far today (local day), across every shift, the open one included. */
export function todayHours(
  shifts: Pick<Shift, 'clock_in_at' | 'clock_out_at' | 'break_minutes'>[],
  timeZone: string,
  now: Date = new Date(),
): number {
  const start = startOfLocalDay(now, timeZone);
  const period = { start, end: addLocalDays(start, 1, timeZone) };
  return shifts.reduce((a, s) => a + hoursInPeriod(s, period, now), 0);
}

/** Crew hours this week so far, and last week up to the same day and time, to compare pace. */
export function weekPace(
  shifts: Pick<Shift, 'clock_in_at' | 'clock_out_at' | 'break_minutes'>[],
  timeZone: string,
  now: Date = new Date(),
): { thisWeek: number; lastWeekSoFar: number } {
  const wk = currentWeek(now, timeZone);
  const lastStart = addLocalDays(wk.start, -7, timeZone);
  const lastNow = new Date(lastStart.getTime() + (now.getTime() - wk.start.getTime()));
  const thisWeek = shifts.reduce((a, s) => a + hoursInPeriod(s, { start: wk.start, end: now }, now), 0);
  const lastWeekSoFar = shifts.reduce((a, s) => a + hoursInPeriod(s, { start: lastStart, end: lastNow }, now), 0);
  return { thisWeek, lastWeekSoFar };
}
