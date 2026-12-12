import { Tabs } from 'expo-router';
import type { ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, font, haptic, Icon, type IconName } from '../../ui';

// The desktop sidebar as a 4 tab bar, same line icons. Inbox is the bell on every tab, not a tab.
const TABS: Record<string, { label: string; icon: IconName }> = {
  home: { label: 'Home', icon: 'home' },
  post: { label: 'Post', icon: 'bolt' },
  earnings: { label: 'Earnings', icon: 'wallet' },
  me: { label: 'Me', icon: 'user' },
};

type BottomTabBarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>['tabBar']>>[0];

// shortcut: the runtime tab bar props differ from the published types in this expo-router build, so accept both shapes.
function TabBar(props: BottomTabBarProps) {
  const { state } = props;
  const legacy = (props as unknown as { navigation?: { emit: BottomTabBarProps['emitter']['emit']; navigate: (name: string, params?: object) => void } }).navigation;
  const emit: BottomTabBarProps['emitter']['emit'] = (e) => (props.emitter ?? legacy)!.emit(e);
  const go = (key: string, name: string, params?: object) => (props.navigateToTab ? props.navigateToTab(key) : legacy?.navigate(name, params));
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 8) }]} accessibilityRole="tablist">
      {state.routes.map((r, i) => {
        const on = state.index === i;
        const t = TABS[r.name] ?? { label: r.name, icon: 'home' };
        return (
          <Pressable
            key={r.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={t.label}
            onPress={() => {
              // tabPress also drives useScrollToTop when the active tab is tapped again.
              const e = emit({ type: 'tabPress', target: r.key, canPreventDefault: true });
              haptic.select();
              if (!on && !e.defaultPrevented) go(r.key, r.name, r.params as object | undefined);
            }}
            style={({ pressed }) => [styles.item, pressed && { opacity: 0.6 }]}
          >
            <Icon name={t.icon} size={24} bold={on} color={on ? colors.ink : colors.g8} />
            <Text maxFontSizeMultiplier={1.2} style={[styles.label, { color: on ? colors.ink : colors.g8 }]}>{t.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export default function TabsLayout() {
  return (
    <Tabs screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.bg } }} tabBar={(p) => <TabBar {...p} />}>
      <Tabs.Screen name="home" />
      <Tabs.Screen name="post" />
      <Tabs.Screen name="earnings" />
      <Tabs.Screen name="me" />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  // shortcut: solid rgba bar, no blur; this build ships no blur module. Add expo-blur for the translucent desktop topbar look.
  bar: { flexDirection: 'row', backgroundColor: 'rgba(9,9,11,0.96)', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.12)', paddingTop: 8, paddingHorizontal: 8 },
  item: { flex: 1, alignItems: 'center', gap: 4, minHeight: 49 },
  label: { fontFamily: font.medium, fontSize: 10, lineHeight: 12 },
});
