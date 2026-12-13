import { Pressable, StyleSheet, View } from 'react-native';
import { ago } from '../lib/format';
import type { Notification } from '../lib/types';
import { colors, T } from '../ui';

// One activity line: a glowing dot when unread, bold title with the detail after it, time on the right.
export function ActivityRow({ n, onPress }: { n: Notification; onPress: () => void }) {
  const unread = !n.read_at;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${n.title}. ${n.body}`}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}>
      <View style={[styles.dot, unread ? styles.on : styles.off]} />
      <View style={{ flex: 1 }}>
        <T v="sub" style={{ fontWeight: '600' }} numberOfLines={1}>{n.title}</T>
        {n.body ? <T v="small" muted numberOfLines={1}>{n.body}</T> : null}
      </View>
      <T v="small" muted>{ago(n.created_at)}</T>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 8 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  on: { backgroundColor: '#ffffff' },
  off: { backgroundColor: colors.muted, opacity: 0.35 },
});
