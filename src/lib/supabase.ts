import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { AppState } from 'react-native';
import { SUPABASE_ANON_KEY, SUPABASE_URL, isConfigured } from './env';
import { createLocalClient } from './local/client';

const remote = isConfigured
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { storage: AsyncStorage, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false },
  })
  : null;

const local = isConfigured ? null : createLocalClient(AsyncStorage);

/** Live Supabase client when env vars are set; otherwise the on-device backend with the same calls. */
export const supabase: SupabaseClient = (remote ?? local) as unknown as SupabaseClient;

/** Local helpers used by the standalone sign-in screen. Null when Supabase is configured. */
export const localBackend = local;

if (remote) {
  // Refresh the session only while the app is open.
  AppState.addEventListener('change', (state) => {
    if (state === 'active') remote.auth.startAutoRefresh();
    else remote.auth.stopAutoRefresh();
  });
}
