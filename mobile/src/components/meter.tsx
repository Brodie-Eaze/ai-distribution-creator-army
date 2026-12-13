import { StyleSheet, View } from 'react-native';
import { Pressable } from '../ui/pressable';
import { colors, T } from '../ui';
import { Bar } from './glow';

// One open line of a breakdown: label, big number on the right, a thin gradient bar for its share.
export function Meter({ label, value, sub, pct, first, onPress }: { label: string; value: string; sub?: string; pct: number; first?: boolean; onPress?: () => void }) {
  const body = (
    <View style={[styles.row, !first && styles.rule]}>
      <View style={styles.top}>
        <T v="callout" style={{ flex: 1 }} numberOfLines={1}>{label}</T>
        <T style={styles.value}>{value}</T>
      </View>
      <View style={styles.track}><Bar pct={Math.max(0.02, Math.min(1, pct))} /></View>
      {!!sub && <T v="caption" muted style={{ marginTop: 6 }}>{sub}</T>}
    </View>
  );
  return onPress ? <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => pressed && { opacity: 0.6 }}>{body}</Pressable> : body;
}

const styles = StyleSheet.create({
  row: { paddingVertical: 14 },
  rule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  top: { flexDirection: 'row', alignItems: 'baseline', gap: 12, marginBottom: 10 },
  value: { fontSize: 16, lineHeight: 20, fontWeight: '600', color: colors.ink, fontVariant: ['tabular-nums'] },
  track: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.07)', overflow: 'hidden' },
});
