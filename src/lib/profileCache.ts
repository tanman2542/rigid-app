// Decides which profile to use at launch. Pure, so it's unit tested.
// With no signal the app uses the copy saved on the phone, so crew can still clock in offline.

export type ProfileStatus = 'ok' | 'cached' | 'missing' | 'offline';

export function resolveProfile<P extends { id: string }>(
  fetched: { data: P | null; error: { message?: string } | null },
  cached: P | null,
  userId: string,
): { profile: P | null; status: ProfileStatus } {
  const mine = cached && cached.id === userId ? cached : null;
  // No signal, or a server error (not proof the account is gone): keep the saved copy if there is one.
  if (fetched.error) return mine ? { profile: mine, status: 'cached' } : { profile: null, status: 'offline' };
  if (!fetched.data) return { profile: null, status: 'missing' };
  return { profile: fetched.data, status: 'ok' };
}
