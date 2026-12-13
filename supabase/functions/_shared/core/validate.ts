const EMAIL = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]{2,}$/;

export function isEmail(s: string | null | undefined): boolean {
  return !!s && s.length <= 254 && EMAIL.test(s.trim());
}

/** Splits "a@x.com, b@y.com" into valid addresses. */
export function parseEmails(s: string | null | undefined): string[] {
  return (s ?? '').split(/[,;\s]+/).map((x) => x.trim()).filter(isEmail);
}

export interface ShiftEdit { clock_in_at: string; clock_out_at: string | null; break_minutes?: number | null; edit_reason?: string | null }

/** Problems with an owner's correction to a shift. Empty list means OK. */
export function validateShiftEdit(e: ShiftEdit, now: Date = new Date()): string[] {
  const errs: string[] = [];
  const a = new Date(e.clock_in_at).getTime();
  const b = e.clock_out_at ? new Date(e.clock_out_at).getTime() : null;
  if (!Number.isFinite(a)) errs.push('Clock-in time is missing.');
  if (b != null && !Number.isFinite(b)) errs.push('Clock-out time is not valid.');
  if (Number.isFinite(a) && a > now.getTime() + 5 * 60_000) errs.push('Clock-in is in the future.');
  if (b != null && Number.isFinite(a) && b <= a) errs.push('Clock-out must be after clock-in.');
  if (b != null && Number.isFinite(a) && b - a > 24 * 3_600_000) errs.push('A shift can be at most 24 hours.');
  const br = e.break_minutes ?? 0;
  if (br < 0 || !Number.isFinite(br)) errs.push('Break minutes must be zero or more.');
  if (b != null && Number.isFinite(a) && b > a && br * 60_000 >= b - a) errs.push('Break is longer than the shift.');
  if (!e.edit_reason || !e.edit_reason.trim()) errs.push('Add a reason for the change.');
  else if (e.edit_reason.trim().length > 480) errs.push('Keep the reason under 480 characters.');
  return errs;
}

export interface JobInput { name: string; contract_value?: number | null; materials_cost?: number | null; estimated_hours?: number | null; geofence_ft?: number | null; lat?: number | null; lng?: number | null; start_date?: string | null; due_date?: string | null; crew_notes?: string | null; owner_notes?: string | null }

/** True for a real calendar day written YYYY-MM-DD. */
export function isDay(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** Day for a payment or expense: blank means today (company time), never a future day. */
export function moneyDay(input: string, today: string): { ok: true; value: string } | { ok: false; error: string } {
  const s = input.trim();
  if (!s) return { ok: true, value: today };
  if (!isDay(s)) return { ok: false, error: 'Write the date like 2026-12-09, or leave it blank for today.' };
  if (s > today) return { ok: false, error: 'That date is in the future.' };
  return { ok: true, value: s };
}

export function validateJob(j: JobInput): string[] {
  const errs: string[] = [];
  if (!j.name || !j.name.trim()) errs.push('Job name is required.');
  for (const [k, label] of [['contract_value', 'Contract'], ['materials_cost', 'Materials'], ['estimated_hours', 'Estimated hours']] as const) {
    const v = j[k];
    if (v != null && (!Number.isFinite(v) || v < 0)) errs.push(`${label} must be zero or more.`);
  }
  if (j.geofence_ft != null && (j.geofence_ft < 50 || j.geofence_ft > 5280)) errs.push('Site radius must be 50 to 5,280 feet.');
  if ((j.lat == null) !== (j.lng == null)) errs.push('Set both latitude and longitude, or neither.');
  if (j.lat != null && (j.lat < -90 || j.lat > 90)) errs.push('Latitude is out of range.');
  if (j.lng != null && (j.lng < -180 || j.lng > 180)) errs.push('Longitude is out of range.');
  if (j.start_date && !isDay(j.start_date)) errs.push('Start date must look like 2027-03-15.');
  if (j.due_date && !isDay(j.due_date)) errs.push('Due date must look like 2027-03-15.');
  if (j.start_date && j.due_date && isDay(j.start_date) && isDay(j.due_date) && j.due_date < j.start_date) errs.push('Due date is before the start date.');
  if ((j.crew_notes ?? '').length > 1000) errs.push('Notes for crew are too long (1,000 characters at most).');
  if ((j.owner_notes ?? '').length > 4000) errs.push('Private notes are too long (4,000 characters at most).');
  return errs;
}

/** Parses "$12,500" or "12500.50" to a number, or null when blank. NaN when invalid. */
export function parseMoney(s: string | null | undefined): number | null {
  const t = (s ?? '').replace(/[$,\s]/g, '');
  if (t === '') return null;
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : NaN;
}

/** Seconds left before another sign-in code can be sent (Supabase allows one a minute by default). */
export function cooldownLeft(sentAtMs: number, nowMs: number, seconds = 60): number {
  if (!sentAtMs) return 0;
  return Math.max(0, Math.ceil((sentAtMs + seconds * 1000 - nowMs) / 1000));
}

/** Email sign-in codes are digits. Drops spaces and words people paste from Mail. */
export function signInCode(raw: string | null | undefined): string {
  return (raw ?? '').replace(/\D/g, '').slice(0, 8);
}

/** The address actually used to send and check a code. Trims a pasted space and ignores caps. */
export function signInEmail(raw: string | null | undefined): string {
  return (raw ?? '').trim().toLowerCase();
}

/** Shown when the email is not a login yet. The owner app must not tell Noah to ask Noah. */
export function unknownEmailMessage(app: 'crew' | 'owner'): string {
  return app === 'owner'
    ? "That email isn't the owner account yet. Create it in setup before this app can sign in."
    : 'That email is not on the crew list. Ask Noah to add you.';
}

/** Sign-in worked, but there is no profile row. */
export function missingProfileMessage(app: 'crew' | 'owner'): string {
  return app === 'owner'
    ? 'Your sign-in worked, but there is no owner profile for this email yet. Finish setup, then try again.'
    : "Your sign-in worked, but Noah hasn't added you to the crew list. Ask him to, then try again.";
}

export function pausedAccountMessage(app: 'crew' | 'owner'): string {
  return app === 'owner'
    ? 'This owner account is switched off. Another owner has to turn it back on.'
    : 'Ask Noah to turn your account back on.';
}

/** Shown when a build was made without the Supabase address. Plain words, with the setting names for whoever is setting it up. */
export function notConnectedMessage(): string {
  return 'This copy of the app is not connected to RIGID yet. Whoever is setting it up adds the project address and anon key (EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY), then installs a new build. Nothing is saved on this phone until then.';
}

export interface InviteInput { full_name: string; email: string; hourly_rate: number | null }

/** Name and pay rate rules for a crew member (Add crew and Edit). */
export function validateNameRate(rawName: unknown, raw: unknown): { ok: true; value: { full_name: string; hourly_rate: number | null } } | { ok: false; error: string } {
  const name = typeof rawName === 'string' ? rawName.trim().replace(/\s+/g, ' ') : '';
  if (!name) return { ok: false, error: 'Add their name.' };
  if (name.length > 80) return { ok: false, error: 'Name is too long (80 letters max).' };
  let rate: number | null = null;
  if (raw != null && raw !== '') {
    if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0 || raw > 500) return { ok: false, error: 'Pay rate must be between $0 and $500 an hour.' };
    rate = Math.round(raw * 100) / 100;
  }
  return { ok: true, value: { full_name: name, hourly_rate: rate } };
}

/** Checks the owner's Add crew form, in the app and again on the server. Returns the clean values or an error. */
export function validateInvite(body: unknown): { ok: true; value: InviteInput } | { ok: false; error: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
  if (!isEmail(email)) return { ok: false, error: 'Enter a valid email.' };
  const nr = validateNameRate(b.full_name, b.hourly_rate);
  if (!nr.ok) return nr;
  return { ok: true, value: { ...nr.value, email } };
}

/** US time zones offered in settings (the database accepts any real zone). */
export const US_ZONES: { id: string; label: string }[] = [
  { id: 'America/Denver', label: 'Mountain' }, { id: 'America/Phoenix', label: 'Arizona' }, { id: 'America/Los_Angeles', label: 'Pacific' },
  { id: 'America/Chicago', label: 'Central' }, { id: 'America/New_York', label: 'Eastern' }, { id: 'America/Anchorage', label: 'Alaska' }, { id: 'Pacific/Honolulu', label: 'Hawaii' },
];

export interface CompanySettingsInput { company_name?: unknown; overtime_weekly_hours?: unknown; auto_close_hours?: unknown }
/** Checks the company settings form. Returns cleaned values or the first problem in plain words. */
export function validateCompanySettings(i: CompanySettingsInput): { ok: true; value: { company_name: string; overtime_weekly_hours: number; auto_close_hours: number } } | { ok: false; error: string } {
  const name = String(i.company_name ?? '').replace(/\s+/g, ' ').trim();
  if (!name || name.length > 80) return { ok: false, error: 'Company name must be 1 to 80 characters.' };
  const ot = Number(String(i.overtime_weekly_hours ?? '').trim());
  if (String(i.overtime_weekly_hours ?? '').trim() === '' || !Number.isFinite(ot) || ot < 0 || ot > 80) return { ok: false, error: 'Overtime starts after 0 to 80 hours a week (40 is the federal rule).' };
  const ac = Number(String(i.auto_close_hours ?? '').trim());
  if (String(i.auto_close_hours ?? '').trim() === '' || !Number.isFinite(ac) || ac < 1 || ac > 24) return { ok: false, error: 'Auto clock-out must be 1 to 24 hours.' };
  return { ok: true, value: { company_name: name, overtime_weekly_hours: Math.round(ot * 100) / 100, auto_close_hours: Math.round(ac * 100) / 100 } };
}

/** Days to keep exact GPS points (matches the database check: 30 to 730). */
export function validateKeepDays(v: unknown): { ok: true; value: number } | { ok: false; error: string } {
  const t = String(v ?? '').trim();
  const n = Number(t);
  if (!t || !Number.isInteger(n) || n < 30 || n > 730) return { ok: false, error: 'Keep exact locations for 30 to 730 days (whole days).' };
  return { ok: true, value: n };
}

/** Text the owner can send a new crew member so they know how to get in. No links: the install link isn't known until go-live. */
export function welcomeText(name: string, email: string, company: string): string {
  const first = name.trim().split(/\s+/)[0] || 'there';
  const addr = email.trim().toLowerCase();
  return `Hi ${first}, you're set up on the ${company} crew app. You'll get an Apple TestFlight email. Install the TestFlight app, then install RIGID Crew. Open it and sign in with ${addr}. It emails you a code, no password. Pick the job, tap Clock in when you arrive, and Clock out when you leave. No signal is fine. The punch sends later.`;
}
