import { Stack } from 'expo-router';
import { stackOptions } from '../../../ui/theme';

export default function Layout() {
  return (
    <Stack screenOptions={stackOptions}>
      <Stack.Screen name="index" options={{ title: 'Home', headerShown: false }} />
    </Stack>
  );
}
