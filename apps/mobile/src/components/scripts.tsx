import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { colors, haptic, Icon, T } from '../ui';
import { Press } from './glow';

/** Scripts to film, by title. The words are on the script's own page. */
export function ScriptList({ items, mine }: { items: { id: string; title: string }[]; mine?: boolean }) {
  return (
    <View style={styles.panel}>
      {items.map((x, i) => (
        <Press key={x.id} accessibilityRole="button" accessibilityLabel={`Script. ${x.title}`} onPress={() => { haptic.light(); router.push({ pathname: '/script/[id]', params: { id: x.id, ...(mine ? { mine: '1' } : {}) } }); }} style={[styles.row, !!i && styles.line]}>
          <T numberOfLines={1} style={{ flex: 1 }}>{x.title}</T>
          <Icon name="chevron.right" size={13} color={colors.faint} />
        </Press>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { paddingHorizontal: 14, borderRadius: 14, borderCurve: 'continuous', backgroundColor: colors.charcoal },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48 },
  line: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.14)' },
});
