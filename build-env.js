/**
 * A TestFlight build with no Supabase address installs an app that cannot sign in.
 * Local checks and `expo export` do not set EAS_BUILD, so they are left alone.
 * Returns a sentence to throw, or null when the build may continue.
 * Plain JS so app.config.ts can import it (Expo does not compile neighboring .ts files).
 * @param {Record<string, string | undefined>} env
 * @returns {string | null}
 */
export function easBuildEnvError(env) {
  if (env.EAS_BUILD !== 'true') return null;
  const url = env.EXPO_PUBLIC_SUPABASE_URL ?? '';
  const key = env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';
  // No keys: the installed app runs on-device with sample data, which is enough to try Crew and Owner.
  if (!url && !key) return null;
  const urlOk = url.startsWith('https://') && !url.includes('YOUR-PROJECT') && !url.includes('example.supabase.co');
  const keyOk = key.length > 20 && key !== 'your-anon-key' && !key.startsWith('check-only');
  if (urlOk && keyOk) return null;
  return 'This iPhone build is not connected to RIGID. Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY as EAS environment variables (do not commit them), then build again. Leave both unset to install a standalone copy that keeps data on the phone.';
}
