import type { Job, Person, Shift } from '@core/index.ts';
export const TZ = 'America/Denver';
export const people: Person[] = [
  { id: 'u1', full_name: 'Alex Rivera', role: 'crew', hourly_rate: 30, active: true },
  { id: 'u2', full_name: 'Sam Lee', role: 'crew', hourly_rate: 25, active: true },
  { id: 'u3', full_name: 'No Rate', role: 'crew', hourly_rate: null, active: true },
  { id: 'o1', full_name: 'Owner', role: 'owner', hourly_rate: null, active: true },
];
export const jobs: Job[] = [
  { id: 'j1', name: 'Park City railing', lat: 40.6461, lng: -111.498, geofence_ft: 300, contract_value: 20000, materials_cost: 6000, estimated_hours: 100, status: 'active' },
  { id: 'j2', name: 'Lehi shower', contract_value: 5000, materials_cost: 1200, estimated_hours: 20, status: 'invoiced' },
];
export function shift(id: string, user_id: string, job_id: string, inAt: string, outAt: string | null, extra: Partial<Shift> = {}): Shift {
  return { id, user_id, job_id, clock_in_at: inAt, clock_out_at: outAt, break_minutes: 0, ...extra };
}
