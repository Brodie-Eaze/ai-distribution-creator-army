import { NativeTabs } from 'expo-router/unstable-native-tabs';
import { useUnread } from '../../lib/notifications';
import { colors, haptic } from '../../ui';

const tabs = [
  ['post', 'Creatives', 'square.stack.fill', 'collections'],
  ['home', 'Results', 'chart.line.uptrend.xyaxis', 'insights'],
  ['inbox', 'Inbox', 'bell', 'notifications'],
  ['me', 'Me', 'person.crop.circle', 'account_circle'],
] as const;
export const unstable_settings = { initialRouteName: 'post' };
export default function TabsLayout() {
  const unread = useUnread();
  return (
    <NativeTabs tintColor={colors.accent} screenListeners={{ tabPress: haptic.select }}>
      {tabs.map(([name, label, sf, md]) => (
        <NativeTabs.Trigger key={name} name={name} contentStyle={{ backgroundColor: colors.bg }}>
          <NativeTabs.Trigger.Icon sf={sf} md={md} />
          <NativeTabs.Trigger.Label>{label}</NativeTabs.Trigger.Label>
          {name === 'inbox' && unread > 0 && <NativeTabs.Trigger.Badge>{unread > 99 ? '99+' : String(unread)}</NativeTabs.Trigger.Badge>}
        </NativeTabs.Trigger>
      ))}
    </NativeTabs>
  );
}
