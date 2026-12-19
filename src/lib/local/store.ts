import { lastCompletePeriod } from '@core/time.ts';
import { newId } from './ids';
import { LOCAL_DB_KEY, SAMPLE, type LocalDb, type LocalJob, type LocalKv, type LocalProfile, type LocalShift, type Row } from './types';

const TZ = 'America/Denver';

function iso(d: Date): string { return d.toISOString(); }

function hoursAgo(now: Date, h: number): Date { return new Date(now.getTime() - h * 3_600_000); }

function atLocal(day: Date, hour: number, minute: number, tz: string): Date {
  // Build a UTC instant for a wall-clock time on `day` in `tz` by scanning nearby hours.
  const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(day);
  const guess = new Date(`${ymd}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00Z`);
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', hour: 'numeric', minute: 'numeric' }).formatToParts(guess);
  const gotH = Number(parts.find((p) => p.type === 'hour')?.value ?? hour);
  const gotM = Number(parts.find((p) => p.type === 'minute')?.value ?? minute);
  return new Date(guess.getTime() + ((hour - gotH) * 60 + (minute - gotM)) * 60_000);
}

function shift(partial: Partial<LocalShift> & Pick<LocalShift, 'id' | 'user_id' | 'job_id' | 'clock_in_at'>): LocalShift {
  return {
    clock_out_at: null, in_lat: null, in_lng: null, in_accuracy_m: null, in_on_site: null,
    out_lat: null, out_lng: null, out_accuracy_m: null, out_on_site: null,
    break_minutes: 0, break_started_at: null, note: null, edited_by: null, edited_at: null, edit_reason: null,
    offline_in: false, offline_out: false, pay_rate: null, created_at: partial.clock_in_at,
    ...partial,
  };
}

/** Sample company so every Crew and Owner screen has something to show on first open. */
export function seedDb(now: Date = new Date()): LocalDb {
  const last = lastCompletePeriod('weekly', now, TZ);
  const mon = last.start;
  const tue = new Date(mon.getTime() + 86_400_000);
  const wed = new Date(mon.getTime() + 2 * 86_400_000);
  const yesterday = new Date(now.getTime() - 86_400_000);

  const jobs: LocalJob[] = [
    {
      id: SAMPLE.parkCity, name: 'Park City railing', client_name: 'Hillside Homes',
      address: '1880 Park Ave, Park City, UT', lat: 40.6461, lng: -111.4980, geofence_ft: 300,
      contract_value: 18500, materials_cost: 4200, estimated_hours: 80, status: 'active',
      crew_notes: 'Gate code 4412. Park on the street. Ask for Maria.', owner_notes: 'Deposit received.',
      start_date: iso(mon).slice(0, 10), due_date: iso(new Date(now.getTime() + 10 * 86_400_000)).slice(0, 10),
      created_at: iso(hoursAgo(now, 24 * 20)),
    },
    {
      id: SAMPLE.downtown, name: 'Downtown storefront', client_name: 'Main Street Optical',
      address: '312 Main St, Salt Lake City, UT', lat: 40.7608, lng: -111.8910, geofence_ft: 250,
      contract_value: 9200, materials_cost: 2100, estimated_hours: 36, status: 'active',
      crew_notes: 'Load in from the alley. Glass arrives Tuesday.', owner_notes: null,
      start_date: iso(tue).slice(0, 10), due_date: iso(new Date(now.getTime() + 4 * 86_400_000)).slice(0, 10),
      created_at: iso(hoursAgo(now, 24 * 12)),
    },
    {
      id: SAMPLE.heber, name: 'Heber glass wall', client_name: 'Wasatch Dental',
      address: '90 Main St, Heber City, UT', lat: null, lng: null, geofence_ft: 300,
      contract_value: 24000, materials_cost: 8000, estimated_hours: 60, status: 'bid',
      crew_notes: null, owner_notes: 'Waiting on the signed bid.',
      start_date: null, due_date: null, created_at: iso(hoursAgo(now, 24 * 3)),
    },
  ];

  const profiles: LocalProfile[] = [
    { id: SAMPLE.owner, full_name: 'Noah', role: 'owner', hourly_rate: null, active: true, location_consent_at: iso(hoursAgo(now, 24 * 30)), created_at: iso(hoursAgo(now, 24 * 40)) },
    { id: SAMPLE.alex, full_name: 'Alex Rivera', role: 'crew', hourly_rate: 32, active: true, location_consent_at: iso(hoursAgo(now, 24 * 20)), created_at: iso(hoursAgo(now, 24 * 20)) },
    { id: SAMPLE.jordan, full_name: 'Jordan Hale', role: 'crew', hourly_rate: 28, active: true, location_consent_at: iso(hoursAgo(now, 24 * 18)), created_at: iso(hoursAgo(now, 24 * 18)) },
  ];

  const shifts: LocalShift[] = [
    shift({ id: newId(), user_id: SAMPLE.alex, job_id: SAMPLE.parkCity, clock_in_at: iso(atLocal(mon, 7, 0, TZ)), clock_out_at: iso(atLocal(mon, 15, 30, TZ)), break_minutes: 30, in_on_site: true, out_on_site: true, pay_rate: 32, note: 'Set posts on the north run.' }),
    shift({ id: newId(), user_id: SAMPLE.jordan, job_id: SAMPLE.parkCity, clock_in_at: iso(atLocal(mon, 7, 15, TZ)), clock_out_at: iso(atLocal(mon, 15, 0, TZ)), break_minutes: 30, in_on_site: true, out_on_site: true, pay_rate: 28 }),
    shift({ id: newId(), user_id: SAMPLE.alex, job_id: SAMPLE.downtown, clock_in_at: iso(atLocal(tue, 7, 0, TZ)), clock_out_at: iso(atLocal(tue, 16, 0, TZ)), break_minutes: 45, in_on_site: true, out_on_site: true, pay_rate: 32 }),
    shift({ id: newId(), user_id: SAMPLE.jordan, job_id: SAMPLE.downtown, clock_in_at: iso(atLocal(wed, 8, 0, TZ)), clock_out_at: iso(atLocal(wed, 14, 30, TZ)), break_minutes: 30, in_on_site: false, out_on_site: true, pay_rate: 28, note: 'Clocked in from the shop, then drove over.' }),
    shift({ id: newId(), user_id: SAMPLE.alex, job_id: SAMPLE.parkCity, clock_in_at: iso(atLocal(yesterday, 7, 5, TZ)), clock_out_at: iso(atLocal(yesterday, 15, 10, TZ)), break_minutes: 30, in_on_site: true, out_on_site: true, pay_rate: 32 }),
    // Jordan is on the clock so the owner dashboard has someone to see.
    shift({ id: newId(), user_id: SAMPLE.jordan, job_id: SAMPLE.downtown, clock_in_at: iso(hoursAgo(now, 2.5)), in_on_site: true, pay_rate: 28, in_lat: 40.7608, in_lng: -111.8910 }),
  ];

  return {
    users: [
      { id: SAMPLE.owner, email: 'noah@rigid.local' },
      { id: SAMPLE.alex, email: 'alex@rigid.local' },
      { id: SAMPLE.jordan, email: 'jordan@rigid.local' },
    ],
    profiles,
    jobs,
    shifts,
    shift_photos: [],
    settings: {
      id: true, company_name: 'RIGID Steel & Glass', report_email: 'reports@rigid.local',
      report_frequency: 'weekly', report_weekday: 1, report_hour: 6, timezone: TZ,
      overtime_weekly_hours: 40, auto_close_hours: 14, default_hourly_rate: 34,
      labor_burden_pct: 0, payroll_locked_before: null, location_keep_days: 90,
    },
    report_runs: [],
    job_expenses: [
      { id: newId(), job_id: SAMPLE.parkCity, spent_on: iso(mon).slice(0, 10), category: 'materials', amount: 860, note: 'Steel tube', created_at: iso(mon) },
    ],
    job_payments: [
      { id: newId(), job_id: SAMPLE.parkCity, received_on: iso(mon).slice(0, 10), amount: 5000, method: 'check', note: 'Deposit', created_at: iso(mon) },
    ],
    job_assignments: [
      { job_id: SAMPLE.parkCity, user_id: SAMPLE.alex, created_at: iso(mon) },
      { job_id: SAMPLE.downtown, user_id: SAMPLE.jordan, created_at: iso(tue) },
    ],
    shift_edits: [],
    deleted_shifts: [],
    photo_files: {},
  };
}

export class LocalStore {
  private db: LocalDb | null = null;
  private loading: Promise<LocalDb> | null = null;
  constructor(private kv: LocalKv) {}

  async load(): Promise<LocalDb> {
    if (this.db) return this.db;
    if (this.loading) return this.loading;
    this.loading = (async () => {
      try {
        const raw = await this.kv.getItem(LOCAL_DB_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as LocalDb;
          if (parsed?.profiles && parsed?.settings) { this.db = parsed; return parsed; }
        }
      } catch { /* corrupt copy: start from sample data */ }
      const fresh = seedDb();
      this.db = fresh;
      await this.kv.setItem(LOCAL_DB_KEY, JSON.stringify(fresh)).catch(() => undefined);
      return fresh;
    })();
    try { return await this.loading; } finally { this.loading = null; }
  }

  async save(): Promise<void> {
    if (!this.db) return;
    await this.kv.setItem(LOCAL_DB_KEY, JSON.stringify(this.db));
  }

  async reset(): Promise<LocalDb> {
    this.db = seedDb();
    await this.kv.setItem(LOCAL_DB_KEY, JSON.stringify(this.db));
    return this.db;
  }

  snapshot(): LocalDb {
    if (!this.db) throw new Error('Local data is not loaded yet.');
    return this.db;
  }
}

export function profileById(db: LocalDb, id: string | null | undefined): LocalProfile | undefined {
  return db.profiles.find((p) => p.id === id);
}

export function isOwner(db: LocalDb, uid: string | null): boolean {
  const p = uid ? profileById(db, uid) : undefined;
  return !!p && p.role === 'owner' && p.active;
}

export function isActive(db: LocalDb, uid: string | null): boolean {
  const p = uid ? profileById(db, uid) : undefined;
  return !!p && p.active;
}

function hoursOf(s: LocalShift, now: Date): number {
  const start = new Date(s.clock_in_at).getTime();
  const end = s.clock_out_at ? new Date(s.clock_out_at).getTime() : now.getTime();
  return Math.max(0, (end - start) / 3_600_000 - (s.break_minutes ?? 0) / 60);
}

function overlaps(a: LocalShift, b: { clock_in_at: string; clock_out_at: string | null }): boolean {
  const a0 = new Date(a.clock_in_at).getTime();
  const a1 = a.clock_out_at ? new Date(a.clock_out_at).getTime() : Number.POSITIVE_INFINITY;
  const b0 = new Date(b.clock_in_at).getTime();
  const b1 = b.clock_out_at ? new Date(b.clock_out_at).getTime() : Number.POSITIVE_INFINITY;
  return a0 < b1 && b0 < a1;
}

function locked(db: LocalDb, clockIn: string, _clockOut: string | null, op: 'insert' | 'update' | 'delete', old?: LocalShift): string | null {
  const lk = db.settings.payroll_locked_before;
  if (!lk) return null;
  if (op === 'insert' && clockIn < lk) return 'That pay week is locked (approved). Unlock it in the owner app to change it.';
  if (op === 'delete' && old && old.clock_in_at < lk && old.clock_out_at) return 'That pay week is locked (approved). Unlock it in the owner app to change it.';
  if (op === 'update' && old) {
    if ((old.clock_out_at && old.clock_in_at < lk) || (clockIn < lk && old.clock_in_at >= lk)) {
      return 'That pay week is locked (approved). Unlock it in the owner app to change it.';
    }
  }
  return null;
}

export function viewRows(db: LocalDb, table: string, uid: string | null): Row[] {
  const now = new Date();
  if (table === 'crew_jobs') {
    if (!isActive(db, uid)) return [];
    return db.jobs.filter((j) => j.status === 'active').map((j) => ({
      id: j.id, name: j.name, address: j.address, lat: j.lat, lng: j.lng, geofence_ft: j.geofence_ft, crew_notes: j.crew_notes,
      assigned: db.job_assignments.some((a) => a.job_id === j.id && a.user_id === uid),
    }));
  }
  if (table === 'crew_shift_jobs') {
    if (!uid) return [];
    const ids = new Set(db.shifts.filter((s) => s.user_id === uid).map((s) => s.job_id));
    return db.jobs.filter((j) => ids.has(j.id)).map((j) => ({ id: j.id, name: j.name }));
  }
  if (table === 'app_settings') {
    if (!isActive(db, uid)) return [];
    const s = db.settings;
    return [{ company_name: s.company_name, timezone: s.timezone, overtime_weekly_hours: s.overtime_weekly_hours, auto_close_hours: s.auto_close_hours, payroll_locked_before: s.payroll_locked_before }];
  }
  if (table === 'job_costs') {
    if (!isOwner(db, uid)) return [];
    return db.jobs.map((j) => {
      const mine = db.shifts.filter((s) => s.job_id === j.id);
      let hours = 0; let labor = 0;
      for (const s of mine) {
        const h = hoursOf(s, now);
        const rate = s.pay_rate ?? profileById(db, s.user_id)?.hourly_rate ?? db.settings.default_hourly_rate;
        hours += h; labor += h * Number(rate ?? 0);
      }
      return { job_id: j.id, name: j.name, status: j.status, contract_value: j.contract_value, materials_cost: j.materials_cost, estimated_hours: j.estimated_hours, hours: Math.round(hours * 100) / 100, labor_cost: Math.round(labor * 100) / 100 };
    });
  }
  return tableRows(db, table);
}

export function tableRows(db: LocalDb, table: string): Row[] {
  if (table === 'settings') return [db.settings as unknown as Row];
  const bag = db as unknown as Record<string, unknown>;
  const rows = bag[table];
  return Array.isArray(rows) ? rows as Row[] : [];
}

export function canRead(db: LocalDb, table: string, uid: string | null, row: Row): boolean {
  if (!uid) return false;
  if (table === 'crew_jobs' || table === 'crew_shift_jobs' || table === 'app_settings' || table === 'job_costs') return true;
  if (isOwner(db, uid)) return true;
  if (table === 'profiles') return row.id === uid;
  if (table === 'shifts' || table === 'shift_photos') return row.user_id === uid;
  if (table === 'job_assignments') return row.user_id === uid;
  if (table === 'shift_edits') {
    const s = db.shifts.find((x) => x.id === row.shift_id);
    return !!s && s.user_id === uid;
  }
  return false;
}

export function applyInsert(db: LocalDb, table: string, uid: string | null, payload: Row | Row[]): { rows: Row[]; error: { message: string; code?: string } | null } {
  if (!uid) return { rows: [], error: { message: 'Sign in first.' } };
  const items = (Array.isArray(payload) ? payload : [payload]).map((x) => ({ ...x }));
  const owner = isOwner(db, uid);
  const now = new Date().toISOString();
  const out: Row[] = [];

  for (const raw of items) {
    if (table === 'jobs') {
      if (!owner) return { rows: [], error: { message: 'Only the owner can add a job.' } };
      const row = {
        id: (raw.id as string) || newId(), name: String(raw.name ?? '').trim(), client_name: raw.client_name ?? null, address: raw.address ?? null,
        lat: raw.lat ?? null, lng: raw.lng ?? null, geofence_ft: raw.geofence_ft ?? 300, contract_value: raw.contract_value ?? null,
        materials_cost: raw.materials_cost ?? null, estimated_hours: raw.estimated_hours ?? null, status: raw.status ?? 'active',
        crew_notes: raw.crew_notes ?? null, owner_notes: raw.owner_notes ?? null, start_date: raw.start_date ?? null, due_date: raw.due_date ?? null,
        created_at: now,
      };
      if (!row.name) return { rows: [], error: { message: 'Job name is required.' } };
      db.jobs.push(row as LocalJob); out.push(row); continue;
    }
    if (table === 'shifts') {
      const userId: string = String(raw.user_id ?? uid);
      if (!owner && userId !== uid) return { rows: [], error: { message: 'You can only clock in for yourself.' } };
      if (!owner && !isActive(db, uid)) return { rows: [], error: { message: 'This account is switched off.' } };
      const job = db.jobs.find((j) => j.id === raw.job_id);
      if (!job) return { rows: [], error: { message: 'That job is missing.' } };
      if (!owner && job.status !== 'active') return { rows: [], error: { message: 'That job is not active.' } };
      let clockIn = typeof raw.clock_in_at === 'string' ? raw.clock_in_at : now;
      let clockOut = (raw.clock_out_at as string | null | undefined) ?? null;
      let offlineIn = !!raw.offline_in;
      let offlineOut = !!raw.offline_out;
      if (!owner) {
        const t = new Date(clockIn).getTime();
        const n = Date.now();
        if (offlineIn && t >= n - 86_400_000 && t <= n + 120_000) clockIn = new Date(Math.min(t, n)).toISOString();
        else { clockIn = now; offlineIn = false; }
        if (clockOut) {
          const o = new Date(clockOut).getTime();
          if (offlineOut && o > new Date(clockIn).getTime() && o <= n + 120_000) clockOut = new Date(Math.min(o, n)).toISOString();
          else { clockOut = null; offlineOut = false; }
        }
      }
      const lockErr = locked(db, clockIn, clockOut, 'insert');
      if (lockErr) return { rows: [], error: { message: lockErr } };
      if (!clockOut && db.shifts.some((s) => s.user_id === userId && !s.clock_out_at)) {
        return { rows: [], error: { message: 'duplicate key value violates unique constraint "shifts_one_open_per_user"', code: '23505' } };
      }
      const candidate = { clock_in_at: clockIn, clock_out_at: clockOut };
      if (db.shifts.some((s) => s.user_id === userId && overlaps(s, candidate))) {
        return { rows: [], error: { message: 'shifts_no_overlap' } };
      }
      const person = profileById(db, userId);
      const pay = owner && raw.pay_rate != null ? Number(raw.pay_rate) : (person?.hourly_rate ?? null);
      const row = shift({
        id: (raw.id as string) || newId(), user_id: userId, job_id: String(raw.job_id), clock_in_at: clockIn, clock_out_at: clockOut,
        in_lat: (raw.in_lat as number | null) ?? null, in_lng: (raw.in_lng as number | null) ?? null, in_accuracy_m: (raw.in_accuracy_m as number | null) ?? null,
        in_on_site: (raw.in_on_site as boolean | null) ?? null, out_lat: (raw.out_lat as number | null) ?? null, out_lng: (raw.out_lng as number | null) ?? null,
        out_accuracy_m: (raw.out_accuracy_m as number | null) ?? null, out_on_site: (raw.out_on_site as boolean | null) ?? null,
        break_minutes: Number(raw.break_minutes ?? 0) || 0, note: (raw.note as string | null) ?? null, edit_reason: (raw.edit_reason as string | null) ?? null,
        offline_in: offlineIn, offline_out: offlineOut, pay_rate: pay, created_at: now,
      });
      db.shifts.push(row); out.push(row as unknown as Row); continue;
    }
    if (table === 'shift_photos') {
      const userId: string = String(raw.user_id ?? uid);
      if (!owner && userId !== uid) return { rows: [], error: { message: 'You can only add your own photos.' } };
      const path = String(raw.storage_path ?? '');
      if (db.shift_photos.some((p) => p.storage_path === path)) return { rows: [], error: { message: 'duplicate key', code: '23505' } };
      const row = { id: (raw.id as string) || newId(), shift_id: String(raw.shift_id), job_id: String(raw.job_id), user_id: userId, storage_path: path, caption: (raw.caption as string | null) ?? null, taken_at: now };
      db.shift_photos.push(row); out.push(row); continue;
    }
    if (table === 'job_assignments') {
      if (!owner) return { rows: [], error: { message: 'Only the owner can assign crew.' } };
      const job_id = String(raw.job_id); const user_id = String(raw.user_id);
      if (db.job_assignments.some((a) => a.job_id === job_id && a.user_id === user_id)) return { rows: [], error: { message: 'duplicate key', code: '23505' } };
      const row = { job_id, user_id, created_at: now };
      db.job_assignments.push(row); out.push(row); continue;
    }
    if (table === 'job_expenses' || table === 'job_payments') {
      if (!owner) return { rows: [], error: { message: 'Only the owner can record money.' } };
      const row = { id: (raw.id as string) || newId(), created_at: now, ...raw };
      (table === 'job_expenses' ? db.job_expenses : db.job_payments).push(row); out.push(row); continue;
    }
    return { rows: [], error: { message: `Cannot add to ${table}.` } };
  }
  return { rows: out, error: null };
}

function endBreak(s: LocalShift, at: Date): void {
  if (!s.break_started_at) return;
  const mins = Math.ceil((at.getTime() - new Date(s.break_started_at).getTime()) / 60_000);
  s.break_minutes = (s.break_minutes ?? 0) + Math.max(0, mins);
  s.break_started_at = null;
}

export function applyUpdate(db: LocalDb, table: string, uid: string | null, match: Row[], patch: Row): { rows: Row[]; error: { message: string } | null } {
  if (!uid) return { rows: [], error: { message: 'Sign in first.' } };
  const owner = isOwner(db, uid);
  const now = new Date();
  const nowIso = now.toISOString();

  if (table === 'settings') {
    if (!owner) return { rows: [], error: { message: 'Only the owner can change settings.' } };
    if (patch.payroll_locked_before && String(patch.payroll_locked_before) > new Date(Date.now() + 86_400_000).toISOString()) {
      return { rows: [], error: { message: 'You can only lock weeks that have ended.' } };
    }
    Object.assign(db.settings, patch);
    return { rows: [db.settings as unknown as Row], error: null };
  }

  const updated: Row[] = [];
  for (const row of match) {
    if (table === 'profiles') {
      const p = db.profiles.find((x) => x.id === row.id);
      if (!p) continue;
      if (!owner && p.id !== uid) return { rows: [], error: { message: 'You can only change your own profile.' } };
      if (!owner && (patch.role !== undefined || patch.hourly_rate !== undefined || patch.active !== undefined)) {
        return { rows: [], error: { message: 'Only the owner can change role, pay rate or active status' } };
      }
      if (p.role === 'owner' && p.active && ((patch.role && patch.role !== 'owner') || patch.active === false)) {
        if (!db.profiles.some((x) => x.id !== p.id && x.role === 'owner' && x.active)) {
          return { rows: [], error: { message: 'Make someone else the owner first. The company needs at least one active owner.' } };
        }
      }
      Object.assign(p, patch); updated.push(p as unknown as Row); continue;
    }
    if (table === 'jobs') {
      if (!owner) return { rows: [], error: { message: 'Only the owner can edit a job.' } };
      const j = db.jobs.find((x) => x.id === row.id);
      if (!j) continue;
      Object.assign(j, patch); updated.push(j as unknown as Row); continue;
    }
    if (table === 'shifts') {
      const s = db.shifts.find((x) => x.id === row.id);
      if (!s) continue;
      if (!owner && s.user_id !== uid) return { rows: [], error: { message: 'You can only change your own shift.' } };
      const old = { ...s };
      const nextIn = (patch.clock_in_at as string | undefined) ?? s.clock_in_at;
      const nextOut = patch.clock_out_at !== undefined ? (patch.clock_out_at as string | null) : s.clock_out_at;
      const lockErr = locked(db, nextIn, nextOut, 'update', old);
      if (lockErr) return { rows: [], error: { message: lockErr } };

      if (!owner) {
        if (s.clock_out_at) return { rows: [], error: { message: 'This shift is closed. Ask the owner to correct it.' } };
        if (patch.user_id && patch.user_id !== s.user_id) return { rows: [], error: { message: 'Crew can only clock out, add a note or take a break' } };
        if (patch.break_started_at !== undefined || patch.clock_out_at !== undefined) {
          if (!s.break_started_at && patch.break_started_at) s.break_started_at = nowIso;
          else if (s.break_started_at && (patch.break_started_at === null || patch.clock_out_at)) endBreak(s, now);
        }
        if (patch.note !== undefined) s.note = (patch.note as string | null) ?? null;
        if (patch.clock_out_at) {
          const want = String(patch.clock_out_at);
          const offline = !!patch.offline_out;
          const t = new Date(want).getTime();
          if (offline && t > new Date(s.clock_in_at).getTime() && t <= Date.now() + 120_000 && t >= Date.now() - 86_400_000) {
            s.clock_out_at = new Date(Math.min(t, Date.now())).toISOString();
            s.offline_out = true;
          } else {
            s.clock_out_at = nowIso;
            s.offline_out = false;
          }
          s.out_lat = (patch.out_lat as number | null) ?? s.out_lat;
          s.out_lng = (patch.out_lng as number | null) ?? s.out_lng;
          s.out_accuracy_m = (patch.out_accuracy_m as number | null) ?? s.out_accuracy_m;
          s.out_on_site = (patch.out_on_site as boolean | null) ?? s.out_on_site;
        }
        updated.push(s as unknown as Row); continue;
      }

      // Owner correction: log history when times, break or job change.
      const changed = (patch.clock_in_at !== undefined && patch.clock_in_at !== s.clock_in_at)
        || (patch.clock_out_at !== undefined && patch.clock_out_at !== s.clock_out_at)
        || (patch.break_minutes !== undefined && patch.break_minutes !== s.break_minutes)
        || (patch.job_id !== undefined && patch.job_id !== s.job_id);
      Object.assign(s, patch);
      if (patch.break_started_at === null && old.break_started_at && patch.break_minutes === undefined) endBreak(s, now);
      s.edited_by = uid; s.edited_at = nowIso;
      if (changed) {
        db.shift_edits.push({
          id: newId(), shift_id: s.id, edited_by: uid, reason: s.edit_reason,
          old_clock_in_at: old.clock_in_at, new_clock_in_at: s.clock_in_at,
          old_clock_out_at: old.clock_out_at, new_clock_out_at: s.clock_out_at,
          old_break_minutes: old.break_minutes, new_break_minutes: s.break_minutes,
          old_job_id: old.job_id, new_job_id: s.job_id, created_at: nowIso,
        });
      }
      if (s.user_id && db.shifts.some((o) => o.id !== s.id && o.user_id === s.user_id && overlaps(o, s))) {
        Object.assign(s, old);
        return { rows: [], error: { message: 'shifts_no_overlap' } };
      }
      updated.push(s as unknown as Row); continue;
    }
    return { rows: [], error: { message: `Cannot update ${table}.` } };
  }
  return { rows: updated, error: null };
}

export function applyDelete(db: LocalDb, table: string, uid: string | null, match: Row[]): { rows: Row[]; error: { message: string } | null } {
  if (!uid) return { rows: [], error: { message: 'Sign in first.' } };
  const owner = isOwner(db, uid);
  const removed: Row[] = [];
  for (const row of match) {
    if (table === 'job_assignments') {
      if (!owner) return { rows: [], error: { message: 'Only the owner can change who is on a job.' } };
      db.job_assignments = db.job_assignments.filter((a) => !(a.job_id === row.job_id && a.user_id === row.user_id));
      removed.push(row); continue;
    }
    if (table === 'job_expenses' || table === 'job_payments') {
      if (!owner) return { rows: [], error: { message: 'Only the owner can delete money records.' } };
      const bag = table === 'job_expenses' ? db.job_expenses : db.job_payments;
      const i = bag.findIndex((r) => r.id === row.id);
      if (i >= 0) { removed.push(bag[i]); bag.splice(i, 1); }
      continue;
    }
    if (table === 'shift_photos') {
      const p = db.shift_photos.find((x) => x.id === row.id || x.storage_path === row.storage_path);
      if (!p) continue;
      if (!owner && p.user_id !== uid) return { rows: [], error: { message: 'You can only remove your own photos.' } };
      db.shift_photos = db.shift_photos.filter((x) => x.id !== p.id);
      delete db.photo_files[p.storage_path];
      removed.push(p as unknown as Row); continue;
    }
    if (table === 'shifts') {
      if (!owner) return { rows: [], error: { message: 'Only the owner can delete a shift' } };
      const s = db.shifts.find((x) => x.id === row.id);
      if (!s) continue;
      const lockErr = locked(db, s.clock_in_at, s.clock_out_at, 'delete', s);
      if (lockErr) return { rows: [], error: { message: lockErr } };
      db.shifts = db.shifts.filter((x) => x.id !== s.id);
      removed.push(s as unknown as Row); continue;
    }
    return { rows: [], error: { message: `Cannot delete from ${table}.` } };
  }
  return { rows: removed, error: null };
}

export function deleteShiftRpc(db: LocalDb, uid: string | null, id: string, reason: string): { error: { message: string } | null } {
  if (!isOwner(db, uid)) return { error: { message: 'Only the owner can delete a shift' } };
  if (!reason.trim()) return { error: { message: 'Say why you are deleting this shift' } };
  if (db.shift_photos.some((p) => p.shift_id === id)) return { error: { message: 'This shift has photos. Remove them first so no files are left behind.' } };
  const s = db.shifts.find((x) => x.id === id);
  if (!s) return { error: { message: 'Shift not found' } };
  const lockErr = locked(db, s.clock_in_at, s.clock_out_at, 'delete', s);
  if (lockErr) return { error: { message: lockErr } };
  db.deleted_shifts.push({
    id: newId(), shift_id: s.id, user_id: s.user_id, job_id: s.job_id, clock_in_at: s.clock_in_at, clock_out_at: s.clock_out_at,
    break_minutes: s.break_minutes, note: s.note, deleted_by: uid, reason: reason.trim().slice(0, 300), deleted_at: new Date().toISOString(),
  });
  db.shifts = db.shifts.filter((x) => x.id !== id);
  db.shift_edits = db.shift_edits.filter((e) => e.shift_id !== id);
  return { error: null };
}

export function bytesToDataUrl(body: ArrayBuffer | Uint8Array | string, mime = 'image/jpeg'): string {
  if (typeof body === 'string') return body.startsWith('data:') ? body : `data:${mime};base64,${body}`;
  const bytes = body instanceof Uint8Array ? body : new Uint8Array(body);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  const b64 = typeof btoa === 'function' ? btoa(bin) : base64FromBytes(bytes);
  return `data:${mime};base64,${b64}`;
}

function base64FromBytes(bytes: Uint8Array): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]; const b = bytes[i + 1]; const c = bytes[i + 2];
    out += chars[a >> 2];
    out += chars[((a & 3) << 4) | ((b ?? 0) >> 4)];
    out += i + 1 < bytes.length ? chars[((b & 15) << 2) | ((c ?? 0) >> 6)] : '=';
    out += i + 2 < bytes.length ? chars[c & 63] : '=';
  }
  return out;
}
