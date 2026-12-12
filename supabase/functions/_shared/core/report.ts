import type { Job, Period, Person, Settings, Shift } from './types.ts';
import { addLocalDays, formatHours, formatLocal, formatLocalDate, hoursInPeriod, localDay, localParts } from './time.ts';
import { hoursByPerson } from './payroll.ts';
import { formatMoney } from './costing.ts';
import { dueSoon, pastDue, shortDate } from './jobs.ts';

export interface ReportPhoto { shift_id: string; url: string; caption?: string | null }
/** Most photo links listed per shift, so a big photo day doesn't bury the hours. The rest are in the app. */
export const MAX_PHOTO_LINKS = 6;
const shortCaption = (c?: string | null) => { const t = (c ?? '').replace(/\s+/g, ' ').trim(); return t.length > 40 ? `${t.slice(0, 39)}…` : t; };

export interface ReportInput {
  company: string;
  period: Period;
  settings: Pick<Settings, 'timezone' | 'overtime_weekly_hours' | 'report_frequency'>;
  people: Person[];
  jobs: Job[];
  shifts: Shift[];
  photos: ReportPhoto[];
  defaultRate: number;
  now?: Date;
  /** All hours ever logged per job (not just this period), to compare with the estimate. */
  jobHoursToDate?: Map<string, number>;
  /** Shifts the owner deleted during the period, listed so the record stays honest. */
  deletedShifts?: { user_id: string | null; clock_in_at: string | null; reason: string | null; deleted_at: string }[];
}

export interface Report { subject: string; html: string; text: string; csv: string; totalHours: number; shiftCount: number }

export function escapeHtml(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

/** RFC 4180 cell, and guards against spreadsheet formula injection. */
export function csvCell(v: unknown): string {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** "phone time" note for punches saved without signal. */
export function offlineText(s: Pick<Shift, 'offline_in' | 'offline_out'>): string {
  if (s.offline_in && s.offline_out) return 'saved offline (in and out)';
  if (s.offline_in) return 'saved offline (in)';
  if (s.offline_out) return 'saved offline (out)';
  return '';
}

function onSiteText(v: boolean | null | undefined): string {
  return v === true ? 'yes' : v === false ? 'NO' : 'unknown';
}

export interface DayGrid { days: { label: string; start: Date }[]; rows: { name: string; perDay: number[]; total: number }[] }

/** Hours per person per local day, for the weekly email. Shifts over midnight split across both days. */
export function dayGrid(shifts: Shift[], people: Person[], period: Period, timeZone: string, now: Date = new Date()): DayGrid {
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const days: { label: string; start: Date }[] = [];
  for (let d = period.start; d < period.end && days.length < 31; d = addLocalDays(d, 1, timeZone)) {
    const p = localParts(d, timeZone);
    const wd = new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay();
    days.push({ label: `${names[wd]} ${p.month}/${p.day}`, start: d });
  }
  const person = new Map(people.map((p) => [p.id, p.full_name]));
  const byUser = new Map<string, number[]>();
  for (const s of shifts) {
    const row = byUser.get(s.user_id) ?? days.map(() => 0);
    days.forEach((d, i) => {
      const end = i + 1 < days.length ? days[i + 1].start : period.end;
      row[i] += hoursInPeriod(s, { start: d.start, end }, now);
    });
    byUser.set(s.user_id, row);
  }
  const rows = [...byUser.entries()]
    .map(([id, perDay]) => ({ name: person.get(id) ?? 'Unknown', perDay, total: perDay.reduce((a, b) => a + b, 0) }))
    .filter((r) => r.total > 0)
    .sort((a, b) => a.name.localeCompare(b.name));
  return { days, rows };
}

/** Builds the daily or weekly email: subject, HTML, plain text and a CSV of every shift. */
export function buildReport(input: ReportInput): Report {
  const { company, period, settings, people, jobs, photos, defaultRate } = input;
  const now = input.now ?? new Date();
  const tz = settings.timezone;
  const shifts = input.shifts
    .filter((s) => hoursInPeriod(s, period, now) > 0 || (s.clock_out_at == null && new Date(s.clock_in_at) < period.end))
    .sort((a, b) => a.clock_in_at.localeCompare(b.clock_in_at));
  const person = new Map(people.map((p) => [p.id, p]));
  const job = new Map(jobs.map((j) => [j.id, j]));

  const byPerson = hoursByPerson(shifts, people, period, tz, settings.overtime_weekly_hours, now);
  const byJob = new Map<string, { hours: number; cost: number }>();
  for (const s of shifts) {
    const h = hoursInPeriod(s, period, now);
    const rate = s.pay_rate ?? person.get(s.user_id)?.hourly_rate ?? defaultRate;
    const cur = byJob.get(s.job_id) ?? { hours: 0, cost: 0 };
    cur.hours += h;
    cur.cost += h * rate;
    byJob.set(s.job_id, cur);
  }
  const totalHours = byPerson.reduce((a, p) => a + p.total, 0);
  const totalLabor = [...byJob.values()].reduce((a, j) => a + j.cost, 0);
  const lastDay = new Date(period.end.getTime() - 1);
  const range = settings.report_frequency === 'daily'
    ? formatLocalDate(period.start, tz)
    : `${formatLocalDate(period.start, tz)} to ${formatLocalDate(lastDay, tz)}`;
  const kind = settings.report_frequency === 'daily' ? 'Daily' : 'Weekly';
  const openShifts = shifts.filter((s) => !s.clock_out_at);
  const offSite = shifts.filter((s) => s.in_on_site === false || s.out_on_site === false);
  const photosByShift = new Map<string, ReportPhoto[]>();
  for (const p of photos) photosByShift.set(p.shift_id, [...(photosByShift.get(p.shift_id) ?? []), p]);

  const jobRows = [...byJob.entries()]
    .map(([id, v]) => {
      const est = job.get(id)?.estimated_hours ?? null;
      const toDate = input.jobHoursToDate?.get(id) ?? null;
      return { name: job.get(id)?.name ?? 'Unknown job', ...v, est, toDate, pct: est && toDate != null ? toDate / est : null };
    })
    .sort((a, b) => b.hours - a.hours);
  // Things Noah should look at, counted in the subject so he can tell from the inbox.
  const late = pastDue(jobs, localDay(now, tz));
  const lateText = late.map(({ job: lj, daysLate }) => `${lj.name} (${daysLate} day${daysLate === 1 ? '' : 's'})`).join(', ');
  const soonText = dueSoon(jobs, localDay(now, tz)).map((j) => `${j.name} (${shortDate(j.due_date!)})`).join(', ');
  const deleted = (input.deletedShifts ?? []).filter((d) => { const t = new Date(d.deleted_at).getTime(); return t >= period.start.getTime() && t < period.end.getTime(); });
  const deletedText = deleted.map((d) => `${person.get(d.user_id ?? '')?.full_name ?? 'Unknown'}${d.clock_in_at ? `, ${formatLocal(d.clock_in_at, tz)}` : ''} (${d.reason?.trim() || 'no reason'})`).join('; ');
  const toCheck = openShifts.length + offSite.length + jobRows.filter((j) => j.pct != null && j.pct > 1).length + late.length;
  const subject = `${company} ${kind.toLowerCase()} hours: ${range} (${formatHours(totalHours)} h${toCheck ? `, ${toCheck} to check` : ''})`;
  const estText = (j: { est: number | null; toDate: number | null; pct: number | null }) =>
    j.pct == null ? '' : `${formatHours(j.toDate!)} of ${formatHours(j.est!)} est. h to date (${Math.round(j.pct * 100)}%${j.pct > 1 ? ', OVER' : ''})`;

  // Plain text
  const t: string[] = [`${company} ${kind} hours report`, range, ...(shifts.length ? [`Total: ${formatHours(totalHours)} h, ${formatMoney(totalLabor)} labor (before payroll taxes)`] : []), ''];
  if (shifts.length === 0) t.push('No shifts in this period.');
  if (openShifts.length) t.push(`Still clocked in: ${openShifts.map((s) => person.get(s.user_id)?.full_name ?? 'Unknown').join(', ')}`, '');
  if (offSite.length) t.push(`Off-site punches to check: ${offSite.length}`, '');
  if (late.length) t.push(`Past due: ${lateText}`, '');
  if (soonText) t.push(`Due in the next 7 days: ${soonText}`, '');
  if (deleted.length) t.push(`Shifts deleted by the owner: ${deletedText}`, '');
  t.push('Hours by person');
  for (const p of byPerson) t.push(`- ${p.name}: ${formatHours(p.total)} h${p.overtime > 0 ? ` (${formatHours(p.overtime)} overtime)` : ''}${p.pay != null ? `, ${formatMoney(p.pay)}` : ''}`);
  t.push('', 'Hours by job');
  for (const j of jobRows) t.push(`- ${j.name}: ${formatHours(j.hours)} h, ${formatMoney(j.cost)} labor${estText(j) ? `. ${estText(j)}` : ''}`);
  t.push('', 'Shifts');
  for (const s of shifts) {
    const who = person.get(s.user_id)?.full_name ?? 'Unknown';
    const where = job.get(s.job_id)?.name ?? 'Unknown job';
    const out = s.clock_out_at ? formatLocal(s.clock_out_at, tz) : 'still in';
    const off = offlineText(s);
    t.push(`- ${who} at ${where}: ${formatLocal(s.clock_in_at, tz)} to ${out}, ${formatHours(hoursInPeriod(s, period, now))} h, on site in ${onSiteText(s.in_on_site)} / out ${onSiteText(s.out_on_site)}${off ? `, ${off}` : ''}${s.note ? `. Note: ${s.note}` : ''}`);
    const ps = photosByShift.get(s.id) ?? [];
    for (const ph of ps.slice(0, MAX_PHOTO_LINKS)) t.push(`    photo: ${ph.url}${ph.caption ? ` (${shortCaption(ph.caption)})` : ''}`);
    if (ps.length > MAX_PHOTO_LINKS) t.push(`    +${ps.length - MAX_PHOTO_LINKS} more photos in the app`);
  }
  t.push('', 'Photo links expire after 7 days. The CSV attached has every shift.');
  const text = t.join('\n');

  // HTML
  const red = '#C3161C';
  const th = 'style="text-align:left;padding:6px 8px;border-bottom:2px solid #ddd;font-size:13px"';
  const td = 'style="padding:6px 8px;border-bottom:1px solid #eee;font-size:13px;vertical-align:top"';
  const h: string[] = [];
  h.push(`<div style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#141414;max-width:680px">`);
  h.push(`<h2 style="margin:0 0 4px;color:${red}">${escapeHtml(company)} ${kind} hours</h2>`);
  h.push(`<div style="color:#555;margin-bottom:16px">${escapeHtml(range)} · ${formatHours(totalHours)} hours · ${shifts.length} shifts${shifts.length ? ` · ${formatMoney(totalLabor)} labor` : ''}</div>`);
  if (shifts.length === 0) h.push(`<p>No shifts in this period.</p>`);
  if (openShifts.length) h.push(`<p style="background:#FFF4E5;padding:8px 10px;border-radius:6px">Still clocked in: ${openShifts.map((s) => escapeHtml(person.get(s.user_id)?.full_name ?? 'Unknown')).join(', ')}</p>`);
  if (offSite.length) h.push(`<p style="background:#FDECEC;padding:8px 10px;border-radius:6px">${offSite.length} punch${offSite.length === 1 ? '' : 'es'} away from the job site. Marked NO below.</p>`);
  if (late.length) h.push(`<p style="background:#FDECEC;padding:8px 10px;border-radius:6px">Past due: ${escapeHtml(lateText)}</p>`);
  if (soonText) h.push(`<p style="background:#F2F2F2;padding:8px 10px;border-radius:6px">Due in the next 7 days: ${escapeHtml(soonText)}</p>`);
  if (deleted.length) h.push(`<p style="background:#F2F2F2;padding:8px 10px;border-radius:6px">Shifts deleted by the owner: ${escapeHtml(deletedText)}</p>`);
  h.push(`<h3>Hours by person</h3><table cellspacing="0" style="border-collapse:collapse;width:100%"><tr><th ${th}>Name</th><th ${th}>Regular</th><th ${th}>Overtime</th><th ${th}>Total</th><th ${th}>Pay est.</th></tr>`);
  for (const p of byPerson) h.push(`<tr><td ${td}>${escapeHtml(p.name)}</td><td ${td}>${formatHours(p.regular)}</td><td ${td}>${formatHours(p.overtime)}</td><td ${td}><b>${formatHours(p.total)}</b></td><td ${td}>${formatMoney(p.pay)}</td></tr>`);
  h.push(`</table>`);
  if (settings.report_frequency === 'weekly' && shifts.length) {
    const g = dayGrid(shifts, people, period, tz, now);
    h.push(`<h3>Hours by day</h3><table cellspacing="0" style="border-collapse:collapse;width:100%"><tr><th ${th}>Name</th>${g.days.map((d) => `<th ${th}>${d.label}</th>`).join('')}<th ${th}>Total</th></tr>`);
    for (const r of g.rows) h.push(`<tr><td ${td}>${escapeHtml(r.name)}</td>${r.perDay.map((x) => `<td ${td}>${x > 0 ? formatHours(x) : '-'}</td>`).join('')}<td ${td}><b>${formatHours(r.total)}</b></td></tr>`);
    h.push(`</table>`);
  }
  h.push(`<h3>Hours by job</h3><table cellspacing="0" style="border-collapse:collapse;width:100%"><tr><th ${th}>Job</th><th ${th}>Hours</th><th ${th}>Labor</th><th ${th}>Estimate used</th></tr>`);
  for (const j of jobRows) h.push(`<tr><td ${td}>${escapeHtml(j.name)}</td><td ${td}>${formatHours(j.hours)}</td><td ${td}>${formatMoney(j.cost)}</td><td ${td}>${j.pct == null ? '-' : `<span style="color:${j.pct > 1 ? red : '#141414'}">${Math.round(j.pct * 100)}%</span> <span style="color:#777">(${formatHours(j.toDate!)} of ${formatHours(j.est!)} h)</span>`}</td></tr>`);
  h.push(`</table><h3>Shifts</h3><table cellspacing="0" style="border-collapse:collapse;width:100%"><tr><th ${th}>Who</th><th ${th}>Job</th><th ${th}>In</th><th ${th}>Out</th><th ${th}>Hours</th><th ${th}>On site</th></tr>`);
  for (const s of shifts) {
    const ps = photosByShift.get(s.id) ?? [];
    const pics = ps.slice(0, MAX_PHOTO_LINKS).map((p, i) => `<a href="${escapeHtml(p.url)}">${escapeHtml(shortCaption(p.caption) || `photo ${i + 1}`)}</a>`).join(' · ')
      + (ps.length > MAX_PHOTO_LINKS ? ` · +${ps.length - MAX_PHOTO_LINKS} more in the app` : '');
    const extra = [offlineText(s) ? `<i>${offlineText(s)}</i>` : '', s.note ? `Note: ${escapeHtml(s.note)}` : '', pics].filter(Boolean).join('<br>');
    const os = (v: boolean | null | undefined) => v === false ? `<b style="color:${red}">NO</b>` : onSiteText(v);
    h.push(`<tr><td ${td}>${escapeHtml(person.get(s.user_id)?.full_name ?? 'Unknown')}</td><td ${td}>${escapeHtml(job.get(s.job_id)?.name ?? 'Unknown job')}${extra ? `<br><span style="color:#555">${extra}</span>` : ''}</td><td ${td}>${escapeHtml(formatLocal(s.clock_in_at, tz))}</td><td ${td}>${s.clock_out_at ? escapeHtml(formatLocal(s.clock_out_at, tz)) : '<i>still in</i>'}</td><td ${td}>${formatHours(hoursInPeriod(s, period, now))}</td><td ${td}>in ${os(s.in_on_site)} / out ${os(s.out_on_site)}</td></tr>`);
  }
  h.push(`</table><p style="color:#777;font-size:12px;margin-top:16px">Photo links expire after 7 days. The attached CSV has every shift.</p></div>`);
  const html = h.join('');

  // CSV
  const rows = [['date', 'person', 'job', 'clock_in', 'clock_out', 'break_min', 'hours', 'in_on_site', 'out_on_site', 'offline', 'note', 'corrected']];
  for (const s of shifts) {
    rows.push([
      formatLocalDate(s.clock_in_at, tz), person.get(s.user_id)?.full_name ?? 'Unknown', job.get(s.job_id)?.name ?? 'Unknown job',
      formatLocal(s.clock_in_at, tz), s.clock_out_at ? formatLocal(s.clock_out_at, tz) : '', String(s.break_minutes ?? 0),
      formatHours(hoursInPeriod(s, period, now)), onSiteText(s.in_on_site), onSiteText(s.out_on_site), offlineText(s), s.note ?? '', s.edit_reason ?? '',
    ]);
  }
  const csv = rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
  return { subject, html, text, csv, totalHours, shiftCount: shifts.length };
}
