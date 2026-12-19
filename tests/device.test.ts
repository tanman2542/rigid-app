import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { easBuildEnvError } from '../build-env.js';
import { permissionCopy } from '../permissions.js';

describe('permission copy', () => {
  const privacy = readFileSync(join(__dirname, '../PRIVACY.md'), 'utf8');
  it('each app explains location, camera and photos in a full sentence, and the privacy draft quotes them', () => {
    for (const variant of ['crew', 'owner'] as const) {
      const copy = permissionCopy(variant);
      for (const text of Object.values(copy)) {
        expect(text.startsWith('RIGID')).toBe(true);
        expect(text.endsWith('.')).toBe(true);
        expect(text.length).toBeGreaterThan(40);
        expect(text.toLowerCase()).not.toContain('microphone');
        expect(privacy).toContain(text);
      }
      expect(copy.location.toLowerCase()).toMatch(/only|does not track/);
    }
  });
});

describe('eas build connection', () => {
  it('does not block local checks', () => {
    expect(easBuildEnvError({})).toBeNull();
    expect(easBuildEnvError({ EXPO_PUBLIC_SUPABASE_URL: 'https://example.supabase.co' })).toBeNull();
  });
  it('refuses a phone build that still has the placeholder', () => {
    const err = easBuildEnvError({ EAS_BUILD: 'true', EXPO_PUBLIC_SUPABASE_URL: 'https://YOUR-PROJECT.supabase.co', EXPO_PUBLIC_SUPABASE_ANON_KEY: 'your-anon-key' });
    expect(err).toMatch(/not connected/);
    expect(easBuildEnvError({ EAS_BUILD: 'true', EXPO_PUBLIC_SUPABASE_URL: 'https://example.supabase.co', EXPO_PUBLIC_SUPABASE_ANON_KEY: 'a'.repeat(40) })).toBeTruthy();
  });
  it('allows a phone build that has a real address and key', () => {
    expect(easBuildEnvError({ EAS_BUILD: 'true', EXPO_PUBLIC_SUPABASE_URL: 'https://abcdcompany.supabase.co', EXPO_PUBLIC_SUPABASE_ANON_KEY: 'a'.repeat(40) })).toBeNull();
  });
  it('allows a phone build with no keys, so a standalone copy can be installed', () => {
    expect(easBuildEnvError({ EAS_BUILD: 'true' })).toBeNull();
  });
});
