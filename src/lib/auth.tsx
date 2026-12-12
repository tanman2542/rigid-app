import type { Session } from '@supabase/supabase-js';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import type { Role } from '@core/types.ts';
import { supabase } from './supabase';
import { resolveProfile, type ProfileStatus } from './profileCache';

export interface Profile { id: string; full_name: string; role: Role; hourly_rate: number | null; active: boolean; location_consent_at: string | null }

interface AuthState { loading: boolean; session: Session | null; profile: Profile | null; profileStatus: ProfileStatus; refreshProfile: () => Promise<void>; signOut: () => Promise<void> }

const Ctx = createContext<AuthState>({ loading: true, session: null, profile: null, profileStatus: 'offline', refreshProfile: async () => {}, signOut: async () => {} });
const KEY = 'rigid.profile';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileStatus, setProfileStatus] = useState<ProfileStatus>('offline');
  const [loading, setLoading] = useState(true);

  const loadProfile = useCallback(async (s: Session | null) => {
    if (!s) { setProfile(null); setProfileStatus('missing'); return; }
    const fetched = await supabase.from('profiles').select('id, full_name, role, hourly_rate, active, location_consent_at').eq('id', s.user.id).maybeSingle()
      .then((r) => ({ data: (r.data as Profile | null) ?? null, error: r.error }), (e: Error) => ({ data: null, error: { message: e.message } }));
    let cached: Profile | null = null;
    try { cached = JSON.parse((await AsyncStorage.getItem(KEY)) ?? 'null'); } catch { cached = null; }
    const r = resolveProfile(fetched, cached, s.user.id);
    setProfile(r.profile); setProfileStatus(r.status);
    if (r.status === 'ok') AsyncStorage.setItem(KEY, JSON.stringify(r.profile)).catch(() => undefined);
  }, []);

  useEffect(() => {
    // Never leave the app stuck on the loading spinner, even if reading the saved login fails.
    supabase.auth.getSession()
      .then(async ({ data }) => { setSession(data.session); await loadProfile(data.session); })
      .catch(() => { setSession(null); setProfile(null); setProfileStatus('missing'); })
      .finally(() => setLoading(false));
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      // Token refreshes happen every hour; the profile only needs reloading on real changes.
      if (event !== 'TOKEN_REFRESHED') loadProfile(s);
    });
    return () => sub.subscription.unsubscribe();
  }, [loadProfile]);

  // Coming back to the app picks up a pause, a role change or a pay change made by Noah.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') supabase.auth.getSession().then(({ data }) => loadProfile(data.session)).catch(() => undefined); });
    return () => sub.remove();
  }, [loadProfile]);

  const value: AuthState = {
    loading, session, profile, profileStatus,
    refreshProfile: () => loadProfile(session),
    signOut: async () => { await AsyncStorage.removeItem(KEY).catch(() => undefined); await supabase.auth.signOut(); },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);
