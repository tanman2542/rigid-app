import { Tabs } from 'expo-router/tabs';
import { colors } from '@/lib/theme';

export default function OwnerLayout() {
  return (
    <Tabs screenOptions={{ tabBarActiveTintColor: colors.red, headerTitleStyle: { fontWeight: '800' } }}>
      <Tabs.Screen name="dashboard" options={{ title: 'Dashboard' }} />
      <Tabs.Screen name="jobs" options={{ title: 'Jobs', headerShown: false }} />
      <Tabs.Screen name="shifts" options={{ title: 'Shifts' }} />
      <Tabs.Screen name="crew" options={{ title: 'Crew' }} />
      <Tabs.Screen name="reports" options={{ title: 'Reports' }} />
    </Tabs>
  );
}
