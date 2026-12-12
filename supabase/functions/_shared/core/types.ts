export type Role = 'crew' | 'owner';
export type JobStatus = 'bid' | 'active' | 'done' | 'invoiced' | 'paid';
export type ReportFrequency = 'daily' | 'weekly';

export interface Person {
  id: string;
  full_name: string;
  role: Role;
  hourly_rate: number | null;
  active: boolean;
}

export interface Job {
  id: string;
  name: string;
  address?: string | null;
  client_name?: string | null;
  lat?: number | null;
  lng?: number | null;
  geofence_ft?: number | null;
  contract_value?: number | null;
  materials_cost?: number | null;
  estimated_hours?: number | null;
  status: JobStatus;
  crew_notes?: string | null;
  owner_notes?: string | null;
  start_date?: string | null;
  due_date?: string | null;
}

export interface Shift {
  id: string;
  user_id: string;
  job_id: string;
  clock_in_at: string;
  clock_out_at: string | null;
  in_on_site?: boolean | null;
  out_on_site?: boolean | null;
  break_minutes?: number | null;
  note?: string | null;
  offline_in?: boolean | null;
  offline_out?: boolean | null;
  /** Pay rate saved on the shift when it started, so a later raise doesn't rewrite old labor cost. */
  pay_rate?: number | null;
  /** Why the owner (or the server's auto-close) changed it; empty if never corrected. */
  edit_reason?: string | null;
}

export interface Settings {
  report_email: string | null;
  report_frequency: ReportFrequency;
  report_weekday: number; // 0 = Sunday
  report_hour: number; // 0-23 local
  timezone: string;
  overtime_weekly_hours: number;
  auto_close_hours: number;
}

export interface Period {
  start: Date; // inclusive, UTC instant
  end: Date; // exclusive, UTC instant
}
