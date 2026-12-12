import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
export default defineConfig({
  resolve: { alias: {
    '@core': fileURLToPath(new URL('./supabase/functions/_shared/core', import.meta.url)),
    '@/': fileURLToPath(new URL('./src/', import.meta.url)),
    'npm:@supabase/supabase-js@2': fileURLToPath(new URL('./tests/fakes/supabase.ts', import.meta.url)),
  } },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
});
