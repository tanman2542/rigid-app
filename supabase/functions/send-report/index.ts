// Supabase Edge Function: send-report
// Called hourly by pg_cron. Sends the daily or weekly hours email when it's due.
// Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (set by Supabase), RESEND_API_KEY, REPORT_FROM
// Optional body: { "force": true, "period_start": ISO, "period_end": ISO } to resend a period (owner tools).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { buildReport, lastCompletePeriod, reportDue, parseEmails, shiftHours } from '../_shared/core/index.ts';
import type { Job, Person, Period, Settings, Shift } from '../_shared/core/index.ts';

const PHOTO_LINK_SECONDS = 7 * 24 * 3600;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function toBase64(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

export async function handler(req: Request): Promise<Response> {
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const resendKey = Deno.env.get('RESEND_API_KEY');
  const from = Deno.env.get('REPORT_FROM');
  if (!url || !key) return json({ error: 'Supabase env missing' }, 500);

  // The scheduler calls with the service key. The owner may call with their login to send a test.
  const auth = req.headers.get('authorization') ?? '';
  let test = false;
  if (auth !== `Bearer ${key}`) {
    const anon = Deno.env.get('SUPABASE_ANON_KEY');
    if (!anon) return json({ error: 'unauthorized' }, 401);
    const caller = createClient(url, anon, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
    const { data: isOwner } = await caller.rpc('is_owner');
    if (isOwner !== true) return json({ error: 'unauthorized' }, 401);
    test = true;
  }

  const db = createClient(url, key, { auth: { persistSession: false } });
  const { data: settingsRow, error: sErr } = await db.from('settings').select('*').single();
  if (sErr || !settingsRow) return json({ error: 'settings missing' }, 500);
  const settings = settingsRow as Settings & { company_name: string; default_hourly_rate: number };

  const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
  let period: Period | null;
  if (test) {
    period = lastCompletePeriod(settings.report_frequency, new Date(), settings.timezone);
  } else if (body?.force && body.period_start && body.period_end) {
    period = { start: new Date(body.period_start), end: new Date(body.period_end) };
  } else {
    period = reportDue(settings, new Date());
  }
  if (!period) return json({ skipped: 'not due' });

  const recipients = parseEmails(settings.report_email);
  if (recipients.length === 0) return json({ skipped: 'no report email set' });
  if (!resendKey || !from) return json({ error: 'RESEND_API_KEY or REPORT_FROM missing' }, 500);

  // A test send doesn't count as the scheduled report.
  const claim = test ? { error: null } : await claimRun();
  async function claimRun() {
    return await db.from('report_runs').insert({
      period_start: period!.start.toISOString(), period_end: period!.end.toISOString(), status: 'sending', sent_to: recipients.join(', '),
    }).select('id').single();
  }
  if (claim.error) {
    // A run exists for this period. Retry it only if it failed, or got stuck sending for over an hour.
    const { data: prev } = await db.from('report_runs').select('status, created_at')
      .eq('period_start', period.start.toISOString()).eq('period_end', period.end.toISOString()).maybeSingle();
    const stuck = prev?.status === 'sending' && Date.now() - new Date(prev.created_at).getTime() > 3_600_000;
    const retry = prev?.status === 'failed' || stuck;
    if (!retry && !body?.force) return json({ skipped: 'already sent for this period' });
    await db.from('report_runs').update({ status: 'sending', error: null, created_at: new Date().toISOString(), sent_to: recipients.join(', ') })
      .eq('period_start', period.start.toISOString()).eq('period_end', period.end.toISOString());
  }
  const markRun = async (status: string, error?: string) => test ? undefined : await db.from('report_runs').update({ status, error: error ?? null })
    .eq('period_start', period!.start.toISOString()).eq('period_end', period!.end.toISOString());

  try {
    // Shifts that overlap the period (or are still open and started before its end)
    const { data: shifts, error: shErr } = await db.from('shifts').select('*')
      .lt('clock_in_at', period.end.toISOString())
      .or(`clock_out_at.gte.${period.start.toISOString()},clock_out_at.is.null`);
    if (shErr) throw shErr;
    const [{ data: people }, { data: jobs }] = await Promise.all([
      db.from('profiles').select('id, full_name, role, hourly_rate, active'),
      db.from('jobs').select('*'),
    ]);
    // Hours to date on each job in this report, to compare with its estimate.
    const jobIds = [...new Set((shifts ?? []).map((s) => s.job_id))];
    const { data: allJobShifts } = jobIds.length
      ? await db.from('shifts').select('job_id, clock_in_at, clock_out_at, break_minutes').in('job_id', jobIds)
      : { data: [] as Pick<Shift, 'job_id' | 'clock_in_at' | 'clock_out_at' | 'break_minutes'>[] };
    const jobHoursToDate = new Map<string, number>();
    for (const s of allJobShifts ?? []) jobHoursToDate.set(s.job_id, (jobHoursToDate.get(s.job_id) ?? 0) + shiftHours(s));
    const { data: deletedShifts } = await db.from('deleted_shifts').select('user_id, clock_in_at, reason, deleted_at')
      .gte('deleted_at', period.start.toISOString()).lt('deleted_at', period.end.toISOString());
    const shiftIds = (shifts ?? []).map((s) => s.id);
    const { data: photoRows } = shiftIds.length
      ? await db.from('shift_photos').select('shift_id, storage_path, caption').in('shift_id', shiftIds)
      : { data: [] as { shift_id: string; storage_path: string; caption: string | null }[] };
    // One call for all photo links, not one per photo.
    const photos: { shift_id: string; url: string; caption: string | null }[] = [];
    if (photoRows && photoRows.length) {
      const { data: links } = await db.storage.from('job-photos').createSignedUrls(photoRows.map((p) => p.storage_path), PHOTO_LINK_SECONDS);
      const byPath = new Map((links ?? []).map((l) => [l.path, l.signedUrl]));
      for (const p of photoRows) { const url = byPath.get(p.storage_path); if (url) photos.push({ shift_id: p.shift_id, url, caption: p.caption }); }
    }

    const report = buildReport({
      company: settings.company_name, period, settings,
      people: (people ?? []) as Person[], jobs: (jobs ?? []) as Job[], shifts: (shifts ?? []) as Shift[],
      photos, defaultRate: Number(settings.default_hourly_rate) || 0, jobHoursToDate, deletedShifts: deletedShifts ?? [],
    });

    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from, to: recipients, subject: test ? `[Test] ${report.subject}` : report.subject, html: report.html, text: report.text,
        attachments: [{ filename: `hours-${period.start.toISOString().slice(0, 10)}.csv`, content: toBase64(report.csv) }],
      }),
    });
    if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 300)}`);
    await markRun('sent');
    return json({ sent: recipients.length, test, hours: report.totalHours, shifts: report.shiftCount });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await markRun('failed', msg);
    return json({ error: msg }, 500);
  }
}

if (typeof Deno !== 'undefined' && 'serve' in Deno) Deno.serve(handler);
