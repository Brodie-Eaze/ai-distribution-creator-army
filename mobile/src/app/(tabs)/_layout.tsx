import { NativeTabs } from 'expo-router/unstable-native-tabs';
import { colors, haptic } from '../../ui';

const tabs = [
  ['post', 'Creatives', 'square.stack.fill', 'collections'],
  ['home', 'Results', 'chart.line.uptrend.xyaxis', 'insights'],
  ['me', 'Me', 'person.crop.circle', 'account_circle'],
] as const;
export const unstable_settings = { initialRouteName: 'post' };
export default function TabsLayout() {
  return (
    <NativeTabs tintColor={colors.accent} screenListeners={{ tabPress: haptic.select }}>
      {tabs.map(([name, label, sf, md]) => (
        <NativeTabs.Trigger key={name} name={name} contentStyle={{ backgroundColor: colors.bg }}>
          <NativeTabs.Trigger.Icon sf={sf} md={md} />
          <NativeTabs.Trigger.Label>{label}</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
      ))}
    </NativeTabs>
  );
}
