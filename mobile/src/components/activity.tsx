import { Pressable, StyleSheet, View } from 'react-native';
import { ago } from '../lib/format';
import type { Notification } from '../lib/types';
import { colors, Icon, T, type IconName } from '../ui';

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
      <View style={[styles.avatar, unread && { backgroundColor: colors.accent }]}>
        <Icon name={iconFor(n.key)} size={17} color={unread ? colors.onAccent : colors.ink} />
      </View>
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
  avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.secondary, alignItems: 'center', justifyContent: 'center' },
});
