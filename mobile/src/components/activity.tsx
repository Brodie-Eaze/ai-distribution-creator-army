import { Pressable, StyleSheet, View } from 'react-native';
import { ago } from '../lib/format';
import type { Notification } from '../lib/types';
import { colors, Icon, T, type IconName } from '../ui';
import { Ring } from './glow';

export const iconFor = (key: string): IconName =>
  /sale|payout|commission/.test(key) ? 'dollarsign' : /registration|attended|signup/.test(key) ? 'person.2.fill'
  : /reject|changes|fix|security|removed/.test(key) ? 'exclamationmark' : /campaign|announcement/.test(key) ? 'megaphone.fill'
  : /drop|kit/.test(key) ? 'bolt.fill' : /posted|nudge|copy/.test(key) ? 'square.and.pencil' : 'bell.fill';

// One activity line, Instagram style: round icon, bold title with the detail after it, time on the right.
export function ActivityRow({ n, onPress }: { n: Notification; onPress: () => void }) {
  const unread = !n.read_at;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${n.title}. ${n.body}`}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}>
      <Ring size={40} filled={unread}>
        <View style={styles.avatar}><Icon name={iconFor(n.key)} size={17} color={colors.ink} /></View>
      </Ring>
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
  avatar: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
