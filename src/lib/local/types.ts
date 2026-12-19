/** Key-value storage used by the on-device backend (AsyncStorage in the app, memory in tests). */
export interface LocalKv {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export type Row = Record<string, unknown>;

export interface LocalUser { id: string; email: string }

export interface LocalProfile {
  id: string;
  full_name: string;
  role: 'crew' | 'owner';
  hourly_rate: number | null;
  active: boolean;
  location_consent_at: string | null;
  created_at: string;
}

export interface LocalJob {
  id: string;
  name: string;
  client_name: string | null;
  address: string | null;
  lat: number | null;
  lng: number | null;
  geofence_ft: number;
  contract_value: number | null;
  materials_cost: number | null;
  estimated_hours: number | null;
  status: 'bid' | 'active' | 'done' | 'invoiced' | 'paid';
  crew_notes: string | null;
  owner_notes: string | null;
  start_date: string | null;
  due_date: string | null;
  created_at: string;
}

export interface LocalShift {
  id: string;
  user_id: string;
  job_id: string;
  clock_in_at: string;
  clock_out_at: string | null;
  in_lat: number | null;
  in_lng: number | null;
  in_accuracy_m: number | null;
  in_on_site: boolean | null;
  out_lat: number | null;
  out_lng: number | null;
  out_accuracy_m: number | null;
  out_on_site: boolean | null;
  break_minutes: number;
  break_started_at: string | null;
  note: string | null;
  edited_by: string | null;
  edited_at: string | null;
  edit_reason: string | null;
  offline_in: boolean;
  offline_out: boolean;
  pay_rate: number | null;
  created_at: string;
}

export interface LocalPhoto {
  id: string;
  shift_id: string;
  job_id: string;
  user_id: string;
  storage_path: string;
  caption: string | null;
  taken_at: string;
}

export interface LocalSettings {
  id: true;
  company_name: string;
  report_email: string | null;
  report_frequency: 'daily' | 'weekly';
  report_weekday: number;
  report_hour: number;
  timezone: string;
  overtime_weekly_hours: number;
  auto_close_hours: number;
  default_hourly_rate: number;
  labor_burden_pct: number;
  payroll_locked_before: string | null;
  location_keep_days: number;
}

export interface LocalDb {
  users: LocalUser[];
  profiles: LocalProfile[];
  jobs: LocalJob[];
  shifts: LocalShift[];
  shift_photos: LocalPhoto[];
  settings: LocalSettings;
  report_runs: Row[];
  job_expenses: Row[];
  job_payments: Row[];
  job_assignments: { job_id: string; user_id: string; created_at: string }[];
  shift_edits: Row[];
  deleted_shifts: Row[];
  /** Photo bytes as data URLs, keyed by storage path. */
  photo_files: Record<string, string>;
}

export interface LocalSession {
  access_token: string;
  token_type: string;
  user: { id: string; email: string };
}

export const LOCAL_DB_KEY = 'rigid.local.db';
export const LOCAL_SESSION_KEY = 'rigid.local.session';

export const SAMPLE = {
  owner: '00000000-0000-4000-8000-000000000001',
  alex: '00000000-0000-4000-8000-000000000002',
  jordan: '00000000-0000-4000-8000-000000000003',
  parkCity: '00000000-0000-4000-8000-000000000101',
  downtown: '00000000-0000-4000-8000-000000000102',
  heber: '00000000-0000-4000-8000-000000000103',
} as const;
