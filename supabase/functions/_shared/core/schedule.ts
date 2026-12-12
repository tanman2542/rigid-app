import type { Period, Settings } from './types.ts';
import { lastCompletePeriod, localParts, zonedToUtc } from './time.ts';

/** The most recent scheduled send time at or before `now`. */
export function lastScheduledAt(settings: Pick<Settings, 'report_frequency' | 'report_weekday' | 'report_hour' | 'timezone'>, now: Date): Date {
  const tz = settings.timezone;
  const p = localParts(now, tz);
  let back = settings.report_frequency === 'weekly' ? (p.weekday - settings.report_weekday + 7) % 7 : 0;
  let at = zonedToUtc(p.year, p.month, p.day - back, settings.report_hour, 0, tz);
  if (at > now) {
    back += settings.report_frequency === 'weekly' ? 7 : 1;
    at = zonedToUtc(p.year, p.month, p.day - back, settings.report_hour, 0, tz);
  }
  return at;
}

/** The next scheduled send time after `now` (shown in the Owner app). */
export function nextScheduledAt(settings: Pick<Settings, 'report_frequency' | 'report_weekday' | 'report_hour' | 'timezone'>, now: Date): Date {
  const last = lastScheduledAt(settings, now);
  const p = localParts(last, settings.timezone);
  const step = settings.report_frequency === 'weekly' ? 7 : 1;
  return zonedToUtc(p.year, p.month, p.day + step, settings.report_hour, 0, settings.timezone);
}

/**
 * Is a report due? The job runs hourly. A report is due from its scheduled time
 * until `graceHours` later, so a missed or failed run catches up on the next run.
 * The caller dedupes with report_runs so it is only ever sent once.
 */
export function reportDue(settings: Settings, now: Date, graceHours = 6): Period | null {
  if (!settings.report_email) return null;
  const at = lastScheduledAt(settings, now);
  if (now.getTime() - at.getTime() >= graceHours * 3_600_000) return null;
  return lastCompletePeriod(settings.report_frequency, at, settings.timezone);
}

export interface Reminder { at: Date; title: string; body: string }

/** Phone reminders for an open shift: at 10 hours, and 1 hour before it closes by itself. Only future ones. */
export function clockOutReminders(clockInIso: string, jobName: string, autoCloseHours: number, now: Date = new Date(), longShiftHours = 10): Reminder[] {
  const start = new Date(clockInIso).getTime();
  const out: Reminder[] = [];
  if (longShiftHours < autoCloseHours - 1) {
    out.push({ at: new Date(start + longShiftHours * 3_600_000), title: 'Still on the clock?', body: `You've been clocked in at ${jobName} for ${longShiftHours} hours. Clock out if you're done.` });
  }
  if (autoCloseHours > 1) {
    out.push({ at: new Date(start + (autoCloseHours - 1) * 3_600_000), title: 'Clock out soon', body: `Your shift at ${jobName} closes by itself in 1 hour and Noah will have to fix the time. Clock out now if you're done.` });
  }
  return out.filter((r) => r.at.getTime() > now.getTime() + 60_000);
}

/** One reminder if a break runs long (default 30 minutes), so unpaid break time doesn't keep running by mistake. */
export function breakReminder(breakStartedIso: string | null | undefined, now: Date = new Date(), minutes = 30): Reminder | null {
  if (!breakStartedIso) return null;
  const at = new Date(new Date(breakStartedIso).getTime() + minutes * 60_000);
  if (at.getTime() <= now.getTime() + 60_000) return null;
  return { at, title: 'Still on break?', body: `Your break has run ${minutes} minutes. Tap End break when you're back to work, or it stays unpaid.` };
}

/**
 * Weekday morning "clock in" reminders for the next week, at hh:mm company time.
 * Skips today once they have clocked in (or the time has passed), and weekends.
 */
export function clockInReminders(timeZone: string, at: string, workedToday: boolean, now: Date = new Date(), days = 7): { at: Date; title: string; body: string }[] {
  const m = /^(\d{1,2}):(\d{2})$/.exec(at);
  if (!m) return [];
  const hour = Number(m[1]), minute = Number(m[2]);
  if (hour > 23 || minute > 59) return [];
  const p = localParts(now, timeZone);
  const out: { at: Date; title: string; body: string }[] = [];
  for (let d = 0; d < days; d++) {
    const when = zonedToUtc(p.year, p.month, p.day + d, hour, minute, timeZone);
    const wd = localParts(when, timeZone).weekday;
    if (wd === 0 || wd === 6) continue;
    if (d === 0 && (workedToday || when.getTime() <= now.getTime())) continue;
    out.push({ at: when, title: 'Clock in', body: 'Starting work? Open the RIGID app and clock in.' });
  }
  return out;
}

/** Dashboard warning when the latest report email did not go out. Newest run first. */
export function reportAlert(runs: { status: string; error?: string | null; created_at: string }[], now: Date = new Date()): string | null {
  const last = runs[0];
  if (!last) return null;
  if (last.status === 'failed') return `The last report email failed to send${last.error ? ` (${last.error.slice(0, 120)})` : ''}. Check the email on the Reports tab, then send a test.`;
  if (last.status === 'sending' && now.getTime() - new Date(last.created_at).getTime() > 2 * 3_600_000) return 'The last report email got stuck sending. It will retry on the next run; you can send a test from the Reports tab.';
  return null;
}
