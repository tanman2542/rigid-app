// Turns database and network errors into plain words for crew and Noah.
// Messages our own database rules raise are already plain, so they pass through.

const NAMED: Record<string, string> = {
  jobs_name_len: 'Job name is too long (120 characters at most).',
  jobs_client_len: 'Client name is too long (120 characters at most).',
  jobs_address_len: 'Address is too long (300 characters at most).',
  profiles_name_len: 'Name is too long (120 characters at most).',
  shifts_edit_reason_len: 'Reason is too long (500 characters at most).',
};

export function friendlyError(e: unknown): string {
  const err = (e ?? {}) as { message?: string; code?: string; details?: string; status?: number };
  const msg = String(err.message ?? (typeof e === 'string' ? e : '') ?? '').trim();
  const code = err.code ?? '';
  const low = msg.toLowerCase();
  if (/network request failed|failed to fetch|load failed|timed out|offline/.test(low)) return "No signal. Try again when you're back online.";
  if (/jwt expired|invalid refresh token|refresh token not found|session.*(expired|missing)/.test(low) || err.status === 401) return 'You were signed out. Sign in again.';
  if (err.status === 429 || /rate limit|too many requests|only request this after/.test(low)) return 'Too many tries in a row. Wait a minute, then try again.';
  for (const [name, text] of Object.entries(NAMED)) if (msg.includes(name)) return text;
  if (code === '23P01' || low.includes('no_overlap') || low.includes('exclusion constraint')) return 'That overlaps another shift for the same person. Fix the other shift first.';
  if (code === '23505' || low.includes('duplicate key')) return 'That already exists.';
  if (code === '23503' || low.includes('foreign key')) return 'That is still linked to other records, so it can’t be changed that way.';
  if (code === '23514' || low.includes('violates check constraint')) return 'One of the values is out of range. Check the numbers and try again.';
  if (code === '42501' || low.includes('row-level security') || low.includes('permission denied')) return "You don't have access to do that. Ask Noah if you need it.";
  if (code === '22P02' || low.includes('invalid input syntax')) return 'One of the values is not in the right format.';
  if (err.status && err.status >= 500) return 'The server had a problem. Try again in a minute.';
  return msg || 'Something went wrong. Try again.';
}
