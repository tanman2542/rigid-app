import { Stack, type ErrorBoundaryProps } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Text, View } from 'react-native';
import { Button } from '@/components/ui';
import { AuthProvider } from '@/lib/auth';
import { colors } from '@/lib/theme';
import { installWebAlerts } from '@/lib/webAlert';

installWebAlerts();

export default function RootLayout() {
  return (
    <AuthProvider>
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerShown: false }} />
    </AuthProvider>
  );
}

/** Shown instead of a white screen if something crashes. Punches saved on the phone are kept. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return (
    <View style={{ flex: 1, justifyContent: 'center', padding: 24, backgroundColor: colors.bg }}>
      <Text style={{ fontSize: 22, fontWeight: '800', marginBottom: 8 }}>Something went wrong</Text>
      <Text style={{ color: colors.muted, marginBottom: 16 }}>Your saved punches are safe. Try again, and if it keeps happening, tell Noah this message: {error.message.slice(0, 200)}</Text>
      <Button title="Try again" onPress={retry} />
    </View>
  );
}
