import { Tabs } from 'expo-router/tabs';
import { colors } from '@/lib/theme';

export default function CrewLayout() {
  return (
    <Tabs screenOptions={{ tabBarActiveTintColor: colors.red, headerTitleStyle: { fontWeight: '800' } }}>
      <Tabs.Screen name="clock" options={{ title: 'Clock' }} />
      <Tabs.Screen name="week" options={{ title: 'My week' }} />
    </Tabs>
  );
}
