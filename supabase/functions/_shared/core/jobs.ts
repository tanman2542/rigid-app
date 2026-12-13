import { directionsUrl } from './geo.ts';
import type { Job, JobStatus } from './types.ts';

export type JobFilter = 'open' | 'all' | JobStatus;
const ORDER: Record<JobStatus, number> = { active: 0, bid: 1, done: 2, invoiced: 3, paid: 4 };

/** Search jobs by name, client or address, filter by status, open jobs first. */
export function filterJobs<T extends Pick<Job, 'name' | 'status'> & { client_name?: string | null; address?: string | null }>(jobs: T[], query: string, filter: JobFilter): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return jobs
    .filter((j) => filter === 'all' ? true : filter === 'open' ? j.status === 'active' || j.status === 'bid' : j.status === filter)
    .filter((j) => {
      const hay = `${j.name} ${j.client_name ?? ''} ${j.address ?? ''}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    })
    .sort((a, b) => ORDER[a.status] - ORDER[b.status] || a.name.localeCompare(b.name));
}

/** Dashboard order: jobs most over estimate first, then the closest to it, then jobs with no estimate by name. */
export function byRisk<T extends { job: { name: string }; c: { pctUsed: number | null } }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => {
    const pa = a.c.pctUsed, pb = b.c.pctUsed;
    if (pa == null && pb == null) return a.job.name.localeCompare(b.job.name);
    if (pa == null) return 1;
    if (pb == null) return -1;
    return pb - pa || a.job.name.localeCompare(b.job.name);
  });
}

/** Share of the contract collected so far, 0..1, or null with no contract. */
export function collectedPct(contract: number | null | undefined, collected: number): number | null {
  return contract && contract > 0 ? Math.max(collected, 0) / contract : null;
}

/** A warning to confirm before changing a job's status, or null when the change is plain. */
export function statusWarning(next: JobStatus, cur: { status: JobStatus; balanceDue: number | null; openShifts: number }, money: (n: number) => string): string | null {
  if (next === cur.status) return null;
  const owed = cur.balanceDue ?? 0;
  if (next === 'paid' && owed > 0.005) return `${money(owed)} is still owed on this job. Mark it paid anyway? Add the payment below if it came in.`;
  if ((next === 'done' || next === 'invoiced' || next === 'paid') && cur.openShifts > 0) return `${cur.openShifts} crew member${cur.openShifts === 1 ? ' is' : 's are'} still clocked in on this job. They can still clock out, but nobody can clock in to it once it's no longer active.`;
  return null;
}

/** Which job to preselect on the clock-in screen: keep the current pick, else the last one used if still active. */
export function defaultJob(jobs: { id: string; assigned?: boolean | null }[], current: string | null, last: string | null): string | null {
  if (current && jobs.some((j) => j.id === current)) return current;
  if (last && jobs.some((j) => j.id === last)) return last;
  const mine = jobs.filter((j) => j.assigned);
  if (mine.length === 1) return mine[0].id;
  return jobs.length === 1 ? jobs[0].id : null;
}

/** A new bid that starts from an old job: same client, estimate and price, new site (no pin, no address). */
export function copyJob(job: Pick<Job, 'name' | 'client_name' | 'contract_value' | 'materials_cost' | 'estimated_hours' | 'geofence_ft'>) {
  const base = job.name.replace(/ \(copy( \d+)?\)$/, '');
  const name = `${base} (copy)`.slice(0, 120);
  return {
    name, client_name: job.client_name ?? null, address: null, lat: null, lng: null,
    geofence_ft: job.geofence_ft ?? 300, contract_value: job.contract_value ?? null,
    materials_cost: job.materials_cost ?? null, estimated_hours: job.estimated_hours ?? null, status: 'bid' as const,
  };
}

/** Active jobs whose due date has passed, as "Name (due Dec 1)" style days late. today is YYYY-MM-DD in the company zone. */
export function pastDue<T extends { name: string; status: JobStatus; due_date?: string | null }>(jobs: T[], today: string): { job: T; daysLate: number }[] {
  return jobs
    .filter((j) => (j.status === 'active' || j.status === 'bid') && j.due_date && j.due_date < today)
    .map((j) => ({ job: j, daysLate: Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${j.due_date}T12:00:00Z`)) / 86_400_000) }))
    .sort((a, b) => b.daysLate - a.daysLate);
}

/** Active or bid jobs due today or in the next `days` days, soonest first, as "Name (Dec 15)". */
export function dueSoon<T extends { name: string; status: JobStatus; due_date?: string | null }>(jobs: T[], today: string, days = 7): T[] {
  const last = new Date(Date.parse(`${today}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
  return jobs
    .filter((j) => (j.status === 'active' || j.status === 'bid') && j.due_date && j.due_date >= today && j.due_date <= last)
    .sort((a, b) => (a.due_date! < b.due_date! ? -1 : a.due_date! > b.due_date! ? 1 : 0));
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Short due-date label for a job row, or null when there is nothing to say. */
/** "Dec 9", or "Dec 9, 2025" when a different year from `today` (YYYY-MM-DD) is given. */
export function shortDate(ymd: string, today?: string): string { const [y, m, d] = ymd.split('-'); return `${MONTHS[Number(m) - 1]} ${Number(d)}${today && today.slice(0, 4) !== y ? `, ${y}` : ''}`; }

export function dueLabel(j: { status: JobStatus; due_date?: string | null }, today: string): string | null {
  if (!j.due_date || (j.status !== 'active' && j.status !== 'bid')) return null;
  const days = Math.round((Date.parse(`${j.due_date}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000);
  if (days < 0) return `${-days} day${days === -1 ? '' : 's'} late`;
  if (days === 0) return 'Due today';
  if (days === 1) return 'Due tomorrow';
  const [, m, d] = j.due_date.split('-');
  return `Due ${MONTHS[Number(m) - 1]} ${Number(d)}`;
}

/** How finished jobs compared with their hour estimates, to help price the next bid. Null until 2 jobs qualify. */
export function estimateAccuracy(rows: { job: { status: JobStatus; estimated_hours?: number | null }; c: { hours: number } }[]): { jobs: number; pctUsed: number } | null {
  const done = rows.filter((r) => (r.job.status === 'done' || r.job.status === 'invoiced' || r.job.status === 'paid') && (r.job.estimated_hours ?? 0) > 0 && r.c.hours > 0);
  if (done.length < 2) return null;
  const est = done.reduce((a, r) => a + (r.job.estimated_hours ?? 0), 0);
  const used = done.reduce((a, r) => a + r.c.hours, 0);
  return { jobs: done.length, pctUsed: used / est };
}

/** Crew job list: jobs Noah assigned to this person first, then the rest, each by name. */
export function crewJobOrder<T extends { name: string; assigned?: boolean | null }>(jobs: T[]): T[] {
  return [...jobs].sort((a, b) => Number(!!b.assigned) - Number(!!a.assigned) || a.name.localeCompare(b.name));
}

export interface SetupStep { label: string; where: string; done: boolean; href: string }
/** One line above the first-run list. */
export function setupIntro(): string {
  return 'Do these once, in order. Tap an open line to go there. This list goes away when they are done.';
}
/** First-run checklist for the owner. Hidden once every step is done. href opens that step. */
export function setupSteps(x: { reportEmail: string | null; jobs: (Pick<Job, 'lat'> & { id?: string })[]; people: { role: string; active: boolean }[] }): SetupStep[] {
  const unpinned = x.jobs.find((j) => j.lat == null);
  return [
    { label: 'Set the email that gets the hours report', where: 'Reports tab', done: !!x.reportEmail?.trim(), href: '/reports' },
    { label: 'Add your first job, with the address and the price', where: 'Jobs tab', done: x.jobs.length > 0, href: '/jobs' },
    { label: 'Stand at that job and tap Set pin here', where: 'open the job', done: x.jobs.some((j) => j.lat != null), href: unpinned?.id ? `/jobs/${unpinned.id}` : '/jobs' },
    { label: 'Add your crew, then text them how to sign in', where: 'Crew tab', done: x.people.some((p) => p.role !== 'owner' && p.active), href: '/crew' },
  ];
}

/** Three lines on the crew clock screen, before anyone is on the clock. Same words as HOW-TO.md. */
export function crewDaySteps(): string[] {
  return [
    'Pick the job and tap Clock in. Allow location when asked. It is saved only then and at clock out, not all day.',
    'Tap Start break for lunch, then End break. Tap Clock out when you leave. Add a photo if the work should be seen.',
    'No signal is fine. The punch stays on this phone and sends when you have service. Do not delete the app until it sends.',
  ];
}

/** Job details to text the crew: where, when and Noah's crew notes. Never money or private notes. */
export function jobSheetText(job: Pick<Job, 'name' | 'address' | 'lat' | 'lng' | 'crew_notes' | 'start_date' | 'due_date'>, company = 'RIGID'): string {
  const lines = [`${company} job: ${job.name}`];
  if (job.address?.trim()) lines.push(`Address: ${job.address.trim()}`);
  const dir = directionsUrl(job);
  if (dir) lines.push(`Directions: ${dir}`);
  if (job.start_date) lines.push(`Starts ${shortDate(job.start_date)}`);
  if (job.due_date) lines.push(`Due ${shortDate(job.due_date)}`);
  if (job.crew_notes?.trim()) lines.push(`Notes: ${job.crew_notes.trim()}`);
  lines.push('Clock in to this job in the RIGID Crew app.');
  return lines.join('\n');
}

const STATUS_WORDS: Record<JobStatus, string> = { bid: 'Bid', active: 'Active', done: 'Done', invoiced: 'Invoiced', paid: 'Paid' };
/** Status as a word for screens, e.g. "Invoiced". */
export function statusLabel(s: JobStatus): string { return STATUS_WORDS[s] ?? s; }

