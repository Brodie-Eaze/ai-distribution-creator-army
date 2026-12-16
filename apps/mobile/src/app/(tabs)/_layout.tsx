import { NativeTabs } from 'expo-router/unstable-native-tabs';
import { colors, haptic } from '../../ui';

const tabs = [
  ['home', 'Home', 'house.fill', 'home'],
  ['post', 'Content', 'square.grid.2x2.fill', 'grid_view'],
  ['upload', 'Upload', 'plus.app.fill', 'add_box'],
  ['earnings', 'Earnings', 'dollarsign.circle', 'payments'],
  ['me', 'Me', 'person.crop.circle', 'account_circle'],
] as const;
export default function TabsLayout() {
  return (
    <NativeTabs tintColor={colors.pink} screenListeners={{ tabPress: haptic.select }}>
      {tabs.map(([name, label, sf, md]) => (
        <NativeTabs.Trigger key={name} name={name} contentStyle={{ backgroundColor: colors.bg }}>
          <NativeTabs.Trigger.Icon sf={sf} md={md} />
          <NativeTabs.Trigger.Label>{label}</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
      ))}
    </NativeTabs>
  );
}
