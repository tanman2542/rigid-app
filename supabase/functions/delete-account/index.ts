// Supabase Edge Function: delete-account
// A signed-in person deletes their own account (Apple requires this in the app).
// Their login is removed and their name erased. Hours already worked stay, unnamed,
// because Noah needs them for payroll records.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { ownerClockOutPatch } from '../_shared/core/index.ts';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

export async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const url = Deno.env.get('SUPABASE_URL');
  const anon = Deno.env.get('SUPABASE_ANON_KEY');
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !anon || !service) return json({ error: 'Supabase env missing' }, 500);

  const caller = createClient(url, anon, { global: { headers: { Authorization: req.headers.get('authorization') ?? '' } }, auth: { persistSession: false } });
  const { data: who, error: uErr } = await caller.auth.getUser();
  if (uErr || !who?.user) return json({ error: 'Sign in first.' }, 401);
  const uid = who.user.id;

  const admin = createClient(url, service, { auth: { persistSession: false } });
  const { data: me } = await admin.from('profiles').select('role').eq('id', uid).maybeSingle();
  if (me?.role === 'owner') {
    const { data: owners } = await admin.from('profiles').select('id').eq('role', 'owner').eq('active', true);
    if ((owners ?? []).length <= 1) return json({ error: 'You are the only owner. Make someone else the owner first.' }, 400);
  }
  // Close a shift left running so it doesn't sit open until the auto clock-out.
  const { data: open } = await admin.from('shifts').select('id, break_started_at, break_minutes').eq('user_id', uid).is('clock_out_at', null).maybeSingle();
  if (open) {
    const { error: sErr } = await admin.from('shifts').update({ ...ownerClockOutPatch(open), edit_reason: 'Clocked out when the account was deleted' }).eq('id', open.id);
    if (sErr) return json({ error: sErr.message }, 500);
  }
  const { error: pErr } = await admin.from('profiles').update({ full_name: 'Former crew member', active: false, location_consent_at: null }).eq('id', uid);
  if (pErr) return json({ error: pErr.message }, 500);
  // Soft delete keeps the id so past shifts stay linked, but the login and email are gone.
  const { error: dErr } = await admin.auth.admin.deleteUser(uid, true);
  if (dErr) return json({ error: dErr.message }, 500);
  return json({ ok: true });
}

if (typeof Deno !== 'undefined' && 'serve' in Deno) Deno.serve(handler);
