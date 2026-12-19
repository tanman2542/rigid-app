import Constants from 'expo-constants';
export type Variant = 'crew' | 'owner';
export const variant: Variant = (Constants.expoConfig?.extra as { variant?: Variant } | undefined)?.variant ?? 'crew';
export const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
export const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';
export const isConfigured = SUPABASE_URL.startsWith('https://') && SUPABASE_ANON_KEY.length > 20;
/** True when the app keeps data and sign-in on this phone, with no Supabase or email account. */
export const isStandalone = !isConfigured;
