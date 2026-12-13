import { Tabs } from 'expo-router';
import { colors } from '../../ui';

export default function WebTabs() {
  return <Tabs screenOptions={{ headerShown: false, tabBarActiveTintColor: colors.accent, tabBarStyle: { backgroundColor: colors.bg }, tabBarIcon: () => null }}>
    <Tabs.Screen name="home" options={{ title: 'Home' }} />
    <Tabs.Screen name="post" options={{ title: 'Post' }} />
    <Tabs.Screen name="earnings" options={{ title: 'Earnings' }} />
    <Tabs.Screen name="me" options={{ title: 'Me' }} />
  </Tabs>;
}
