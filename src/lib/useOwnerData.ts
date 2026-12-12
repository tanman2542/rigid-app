import { friendlyError } from '@core/errors.ts';
import { useCallback, useEffect, useState } from 'react';
import type { Job, Person } from '@core/types.ts';
import { allJobs, getSettings, jobExpenses, jobPayments, jobCostTotals, profiles, shiftsSince, sumByJob, type ShiftRow } from './data';

export interface OwnerData { jobs: Job[]; people: Person[]; shifts: ShiftRow[]; expensesByJob: Map<string, number>; laborByJob: Map<string, { hours: number; cost: number }>; paymentsByJob: Map<string, number>; settings: { timezone: string; default_hourly_rate: number; overtime_weekly_hours: number; labor_burden_pct: number; payroll_locked_before: string | null; report_email: string | null } }

/** Loads jobs, people, settings and shifts since a date. */
export function useOwnerData(sinceIso: string) {
  const [data, setData] = useState<OwnerData | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [jobs, people, shifts, settings, ex, pay, labor] = await Promise.all([allJobs(), profiles(), shiftsSince(sinceIso), getSettings(), jobExpenses(), jobPayments(), jobCostTotals()]);
      setData({ jobs, people: people as Person[], shifts, expensesByJob: sumByJob(ex), laborByJob: labor, paymentsByJob: sumByJob(pay), settings: { timezone: settings.timezone, default_hourly_rate: Number(settings.default_hourly_rate), overtime_weekly_hours: Number(settings.overtime_weekly_hours), labor_burden_pct: Number(settings.labor_burden_pct ?? 0), payroll_locked_before: settings.payroll_locked_before ?? null, report_email: settings.report_email ?? null } });
    } catch (e) { setError(friendlyError(e)); }
    setLoading(false);
  }, [sinceIso]);
  useEffect(() => { load(); }, [load]);
  return { data, error, loading, reload: load };
}
