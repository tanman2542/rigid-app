import { Redirect } from 'expo-router';
import { Text } from 'react-native';
import { Button, Loading, Muted, Screen, H1 } from '@/components/ui';
import { missingProfileMessage, notConnectedMessage, pausedAccountMessage } from '@core/validate.ts';
import { useAuth } from '@/lib/auth';
import { isConfigured, variant } from '@/lib/env';

export default function Index() {
  const { loading, session, profile, profileStatus, refreshProfile, signOut } = useAuth();
  if (!isConfigured) {
    return (
      <Screen style={{ justifyContent: 'center' }}>
        <H1>Setup needed</H1>
        <Muted>{notConnectedMessage()}</Muted>
      </Screen>
    );
  }
  if (loading) return <Loading />;
  if (!session) return <Redirect href="/sign-in" />;
  if (!profile && profileStatus === 'missing') {
    return <Screen style={{ justifyContent: 'center' }}><H1>Not set up yet</H1><Text>{missingProfileMessage(variant)}</Text><Button title="Try again" onPress={refreshProfile} /><Button title="Sign out" kind="secondary" onPress={signOut} /></Screen>;
  }
  if (!profile) {
    return <Screen style={{ justifyContent: 'center' }}><H1>No signal</H1><Text>Connect once to finish signing in on this phone. After that, clocking in works without signal.</Text><Button title="Try again" onPress={refreshProfile} /></Screen>;
  }
  if (!profile.active) {
    return <Screen style={{ justifyContent: 'center' }}><H1>Account paused</H1><Text>{pausedAccountMessage(variant)}</Text></Screen>;
  }
  if (variant === 'owner') {
    if (profile.role !== 'owner') return <Screen style={{ justifyContent: 'center' }}><H1>Owner app</H1><Muted>This app is for the owner. Use RIGID Crew to clock in.</Muted></Screen>;
    return <Redirect href="/dashboard" />;
  }
  if (!profile.location_consent_at) return <Redirect href="/consent" />;
  return <Redirect href="/clock" />;
}
