// Supabase Edge Function: invite-crew
// The owner adds a crew member. Creates their login (no password; they sign in by email code),
// sets name and pay rate. Only an active owner may call it.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { validateInvite } from '../_shared/core/validate.ts';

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
  const { data: isOwner, error: oErr } = await caller.rpc('is_owner');
  if (oErr || isOwner !== true) return json({ error: 'Only the owner can add crew.' }, 403);

  const check = validateInvite(await req.json().catch(() => null));
  if (!check.ok) return json({ error: check.error }, 400);
  const { email, full_name: name, hourly_rate: rate } = check.value;

  const admin = createClient(url, service, { auth: { persistSession: false } });
  const { data: created, error: cErr } = await admin.auth.admin.createUser({ email, email_confirm: true, user_metadata: { full_name: name } });
  if (cErr) {
    const msg = /already/i.test(cErr.message) ? 'That email already has an account. If they were switched off, switch them back on in the list below.' : cErr.message;
    return json({ error: msg }, 400);
  }
  const { error: pErr } = await admin.from('profiles').update({ full_name: name, hourly_rate: rate, role: 'crew', active: true }).eq('id', created.user.id);
  if (pErr) {
    // Don't leave a half-made login behind; the owner can just try again.
    await admin.auth.admin.deleteUser(created.user.id);
    return json({ error: `Could not save their name and rate, so the invite was undone. Try again. (${pErr.message})` }, 500);
  }
  return json({ ok: true, user_id: created.user.id });
}

if (typeof Deno !== 'undefined' && 'serve' in Deno) Deno.serve(handler);
