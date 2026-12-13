import { StyleSheet, View } from 'react-native';
import { ago } from '../lib/format';
import type { Results } from '../lib/types';
import { colors, money, T } from '../ui';

type Event = Results['events'][number];
const hot = new Set(['partner', 'commission', 'paid']);
const lit = new Set(['registration', 'attended']);

// One line per thing that happened on the creator's links, newest first (ShopMy and LTK activity pattern).
export function ActivityList({ events, limit, now }: { events: Event[]; limit?: number; now: number }) {
  const list = [...events].sort((a, b) => b.ts.localeCompare(a.ts)).slice(0, limit);
  return (
    <View>
      {list.map((e, i) => (
        <View key={e.ts + e.kind + i} style={styles.row} accessible accessibilityLabel={`${e.text}${e.amount ? ', ' + money(e.amount).amount : ''}, ${ago(e.ts, now)} ago`}>
          <View style={[styles.dot, hot.has(e.kind) ? styles.hot : lit.has(e.kind) ? styles.lit : null]} />
          <T numberOfLines={1} style={{ flex: 1 }}>{e.text} <T muted>{ago(e.ts, now)}</T></T>
          {e.amount && <T style={{ color: 'rgba(255,255,255,0.8)', fontVariant: ['tabular-nums'] }}>{money(e.amount).amount}</T>}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.25)' },
  lit: { backgroundColor: colors.ink },
  hot: { backgroundColor: colors.pink },
});
