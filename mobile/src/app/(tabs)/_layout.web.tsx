import { Tabs } from 'expo-router';
import { colors } from '../../ui';

export default function WebTabs() {
  return <Tabs screenOptions={{ headerShown: false, tabBarActiveTintColor: colors.accent, tabBarStyle: { backgroundColor: colors.bg }, tabBarIcon: () => null }}>
    <Tabs.Screen name="post" options={{ title: 'Creatives' }} />
    <Tabs.Screen name="home" options={{ title: 'Results' }} />
    <Tabs.Screen name="inbox" options={{ title: 'Inbox' }} />
    <Tabs.Screen name="me" options={{ title: 'Me' }} />
  </Tabs>;
}
