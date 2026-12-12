import { describe, expect, it } from 'vitest';
import { resolveProfile } from '../src/lib/profileCache';

const me = { id: 'u1', full_name: 'Alex', active: true };
describe('profile at launch', () => {
  it('uses the fresh profile when online', () => {
    expect(resolveProfile({ data: { ...me, active: false }, error: null }, me, 'u1')).toEqual({ profile: { ...me, active: false }, status: 'ok' });
  });
  it('falls back to the saved copy with no signal', () => {
    expect(resolveProfile({ data: null, error: { message: 'Network request failed' } }, me, 'u1')).toEqual({ profile: me, status: 'cached' });
  });
  it('never uses another person’s saved copy', () => {
    expect(resolveProfile({ data: null, error: { message: 'Network request failed' } }, me, 'u2')).toEqual({ profile: null, status: 'offline' });
  });
  it('says missing only when the server answers with no row', () => {
    expect(resolveProfile({ data: null, error: null }, me, 'u1')).toEqual({ profile: null, status: 'missing' });
  });
});
