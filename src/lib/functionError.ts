import { friendlyError } from '@core/errors.ts';

/** The plain reason an Edge Function sent back (like "You are the only owner"), not the generic "non-2xx" message. */
export async function functionError(e: unknown): Promise<string> {
  const ctx = (e as { context?: { json?: () => Promise<{ error?: string }> } })?.context;
  try { const b = await ctx?.json?.(); if (b?.error) return b.error; } catch { /* body was not JSON */ }
  return friendlyError(e);
}
