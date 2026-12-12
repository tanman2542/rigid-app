import { Stack } from 'expo-router';
export default function JobsLayout() {
  return <Stack screenOptions={{ headerTitleStyle: { fontWeight: '800' } }}><Stack.Screen name="index" options={{ title: 'Jobs' }} /><Stack.Screen name="[id]" options={{ title: 'Job' }} /></Stack>;
}
