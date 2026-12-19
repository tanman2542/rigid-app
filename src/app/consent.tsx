import { router } from 'expo-router';
import { useState } from 'react';
import { Text } from 'react-native';
import { Button, Card, H1, Muted, Screen } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { askLocationPermission } from '@/lib/location';
import { supabase } from '@/lib/supabase';

export default function Consent() {
  const { profile, refreshProfile } = useAuth();
  const [busy, setBusy] = useState(false);

  async function agree(withLocation: boolean) {
    if (!profile) return;
    setBusy(true);
    if (withLocation) await askLocationPermission();
    await supabase.from('profiles').update({ location_consent_at: new Date().toISOString() }).eq('id', profile.id);
    await refreshProfile();
    setBusy(false);
    router.replace('/clock');
  }

  return (
    <Screen style={{ justifyContent: 'center' }}>
      <H1>How location works</H1>
      <Card>
        <Text style={{ fontSize: 16, lineHeight: 23 }}>
          When you clock in or out, the app saves where you are at that moment so Noah can see you were at the job site.{'\n\n'}
          It does not follow you during the day or after work.{'\n\n'}
          You can turn location off any time in iPhone Settings or the browser. You can still clock in without it, but your shift will show "location unknown".
        </Text>
      </Card>
      <Button title="Allow location and continue" onPress={() => agree(true)} busy={busy} />
      <Button title="Continue without location" kind="secondary" onPress={() => agree(false)} disabled={busy} />
      <Muted>Photos you add are shared with Noah only.</Muted>
    </Screen>
  );
}
