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
      <T v="sub" style={{ flex: 1 }} numberOfLines={2}>
        <T v="sub" style={{ fontWeight: '600' }}>{n.title}</T>
        {n.body ? <T v="sub" muted>{'  ' + n.body}</T> : null}
      </T>
      <T v="small" muted>{ago(n.created_at)}</T>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  on: { backgroundColor: '#ff3d77', shadowColor: '#ff3d77', shadowOpacity: 0.9, shadowRadius: 6, shadowOffset: { width: 0, height: 0 } },
  off: { backgroundColor: colors.muted, opacity: 0.35 },
});
