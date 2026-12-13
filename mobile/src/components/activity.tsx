import { Pressable, StyleSheet, View } from 'react-native';
import { ago } from '../lib/format';
import type { Notification } from '../lib/types';
import { cell, colors, Icon, type IconName, T } from '../ui';

const SYMBOL: Record<string, IconName> = {
  registration: 'person.fill',
  sale: 'dollarsign',
  sale_made: 'dollarsign',
  payout_sent: 'arrow.down',
  content: 'photo',
  new_campaign: 'megaphone.fill',
  announcement: 'megaphone.fill',
  new_device: 'lock.fill',
};

// One Instagram-style activity line: round badge, bold title running into the detail, time at the end.
export function ActivityRow({ n, onPress }: { n: Notification; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${n.title}. ${n.body}`} style={(st) => [styles.row, ...cell(st)]}>
      <View style={styles.badge}><Icon name={SYMBOL[n.key] ?? 'bell.fill'} size={18} color={colors.ink} /></View>
      <T v="sub" style={{ flex: 1, lineHeight: 20 }} numberOfLines={3}>
        <T v="sub" style={{ fontWeight: '600' }}>{n.title}</T>
        {n.body ? ' ' + n.body : ''}
        <T v="sub" muted>{'  ' + ago(n.created_at)}</T>
      </T>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 8 },
  badge: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.raised, alignItems: 'center', justifyContent: 'center' },
});
