import type { Job, Shift } from '@core/types.ts';
import { supabase } from './supabase';

export interface ShiftRow extends Shift { break_started_at?: string | null; in_lat?: number | null; in_lng?: number | null; out_lat?: number | null; out_lng?: number | null; edit_reason?: string | null; edited_at?: string | null }
export interface CrewJob { id: string; name: string; address: string | null; lat: number | null; lng: number | null; geofence_ft: number; crew_notes?: string | null; assigned?: boolean | null }

function must<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data as T;
}

export async function crewJobs(): Promise<CrewJob[]> {
  return must(await supabase.from('crew_jobs').select('*').order('name'));
}
/** Names of every job this person has worked on, finished ones included. */
export async function myJobNames(): Promise<{ id: string; name: string }[]> {
  return must(await supabase.from('crew_shift_jobs').select('id, name'));
}
/** Owner only: who is on which job, as job id to crew names. */
export async function crewByJob(): Promise<Map<string, string[]>> {
  const rows = must(await supabase.from('job_assignments').select('job_id, profiles(full_name, active)')) as { job_id: string; profiles: { full_name: string | null; active: boolean } | null }[];
  const m = new Map<string, string[]>();
  // People who were switched off drop out of the lineup.
  for (const r of (rows ?? []).filter((x) => x.profiles?.active !== false)) m.set(r.job_id, [...(m.get(r.job_id) ?? []), r.profiles?.full_name || 'Someone']);
  return m;
}
export async function openShift(userId: string): Promise<ShiftRow | null> {
  return must(await supabase.from('shifts').select('*').eq('user_id', userId).is('clock_out_at', null).maybeSingle());
}
export async function myShifts(userId: string, sinceIso: string): Promise<ShiftRow[]> {
  return must(await supabase.from('shifts').select('*').eq('user_id', userId).gte('clock_in_at', sinceIso).order('clock_in_at', { ascending: false }));
}
export async function allJobs(): Promise<Job[]> {
  return must(await supabase.from('jobs').select('*').order('created_at', { ascending: false }));
}
export async function shiftsSince(sinceIso: string): Promise<ShiftRow[]> {
  return must(await supabase.from('shifts').select('*').or(`clock_in_at.gte.${sinceIso},clock_out_at.is.null`).order('clock_in_at', { ascending: false }));
}
export async function shiftsForJob(jobId: string): Promise<ShiftRow[]> {
  return must(await supabase.from('shifts').select('*').eq('job_id', jobId).order('clock_in_at', { ascending: false }));
}
export async function profiles() {
  return must(await supabase.from('profiles').select('id, full_name, role, hourly_rate, active, location_consent_at').order('full_name'));
}
export interface AppSettings {
  company_name: string; report_email: string | null; report_frequency: 'daily' | 'weekly'; report_weekday: number; report_hour: number;
  timezone: string; overtime_weekly_hours: number; auto_close_hours: number; default_hourly_rate: number; labor_burden_pct: number;
  payroll_locked_before?: string | null;
}
export async function getSettings(): Promise<AppSettings> {
  const s = must(await supabase.from('settings').select('*').single()) as AppSettings | null;
  if (!s) throw new Error('Settings row is missing. Run the database setup.');
  return s;
}

export interface Expense { id: string; job_id: string; spent_on: string; category: string; amount: number; note: string | null }
export interface Payment { id: string; job_id: string; received_on: string; amount: number; method: string | null; note: string | null }
export async function jobExpenses(jobId?: string): Promise<Expense[]> {
  let q = supabase.from('job_expenses').select('*').order('spent_on', { ascending: false });
  if (jobId) q = q.eq('job_id', jobId);
  return must(await q);
}
export async function jobPayments(jobId?: string): Promise<Payment[]> {
  let q = supabase.from('job_payments').select('*').order('received_on', { ascending: false });
  if (jobId) q = q.eq('job_id', jobId);
  return must(await q);
}
/** Totals per job id. */
export function sumByJob<T extends { job_id: string; amount: number }>(rows: T[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of rows) m.set(r.job_id, (m.get(r.job_id) ?? 0) + Number(r.amount));
  return m;
}

export interface JobCostRow { job_id: string; hours: number; labor_cost: number }
/** All-time hours and labor per job, computed in the database (owner only). */
export async function jobCostTotals(): Promise<Map<string, { hours: number; cost: number }>> {
  const rows = must(await supabase.from('job_costs').select('job_id, hours, labor_cost')) as JobCostRow[];
  return new Map(rows.map((r) => [r.job_id, { hours: Number(r.hours), cost: Number(r.labor_cost) }]));
}

/** Company time zone and name, readable by crew too. Falls back to Denver. */
export interface CrewSettings { company_name: string; timezone: string; auto_close_hours: number; overtime_weekly_hours: number; payroll_locked_before?: string | null }
export async function appSettings(): Promise<CrewSettings> {
  const { data } = await supabase.from('app_settings').select('company_name, timezone, auto_close_hours, overtime_weekly_hours, payroll_locked_before').maybeSingle();
  return (data as CrewSettings | null) ?? { company_name: 'RIGID Steel & Glass', timezone: 'America/Denver', auto_close_hours: 14, overtime_weekly_hours: 40 };
}

export interface JobPhoto { id: string; shift_id: string; user_id: string; caption: string | null; taken_at: string; storage_path: string; url: string }
/** Newest photos for a job with short-lived links (owner sees all, crew their own). */
export async function jobPhotos(jobId: string, limit = 24): Promise<JobPhoto[]> {
  const rows = must(await supabase.from('shift_photos').select('id, shift_id, user_id, caption, taken_at, storage_path').eq('job_id', jobId).order('taken_at', { ascending: false }).limit(limit)) as (Omit<JobPhoto, 'url'> & { storage_path: string })[];
  if (rows.length === 0) return [];
  const { data } = await supabase.storage.from('job-photos').createSignedUrls(rows.map((r) => r.storage_path), 3600);
  const byPath = new Map((data ?? []).map((d) => [d.path, d.signedUrl]));
  return rows.flatMap((r) => { const url = byPath.get(r.storage_path); return url ? [{ id: r.id, shift_id: r.shift_id, user_id: r.user_id, caption: r.caption, taken_at: r.taken_at, storage_path: r.storage_path, url }] : []; });
}
