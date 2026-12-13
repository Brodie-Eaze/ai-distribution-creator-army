import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { plural } from '../lib/format';
import { useApi } from '../lib/hooks';
import { colors, EmptyState, LoadError, Screen, Segmented, Skeleton, T } from '../ui';

type Row = { rank: number; name: string; me: boolean; partners: number; registrations: number; clicks: number };
type Board = { me: { rank: number | null; of: number | null }; items: Row[] };

export default function Leaderboard() {
  const [range, setRange] = useState<'30' | 'all'>('30');
  const b = useApi<Board>(`/leaderboard?range=${range}`);
  const d = b.data;
  return (
    <Screen edges={['bottom']} onRefresh={b.refresh} refreshing={b.refreshing}>
      <LoadError error={b.error} updatedAt={b.updatedAt} />
      <Segmented options={[{ key: '30', label: 'Last 30 days' }, { key: 'all', label: 'All time' }]} value={range} onChange={setRange} />
      {!d ? <Skeleton lines={6} /> : !d.items.length ? <EmptyState title="No one on the board yet" /> : (
        <>
          <View style={{ marginTop: 8 }} />
          {d.items.map((r) => (
            <View key={r.rank} style={[styles.row, r.me && styles.mine]}>
              <T style={styles.rank}>{r.rank}</T>
              <View style={styles.avatar}><T style={styles.initials}>{initials(r.name)}</T></View>
              <View style={{ flex: 1 }}>
                <T style={styles.name} numberOfLines={1}>{r.me ? 'You' : r.name}</T>
                <T v="small" muted>{plural(r.registrations, 'sign-up', 'sign-ups')}</T>
              </View>
              <T style={styles.value}>{plural(r.partners, 'sale', 'sales')}</T>
            </View>
          ))}
        </>
      )}
    </Screen>
  );
}

const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('');

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingVertical: 8 },
  mine: { marginHorizontal: -16, paddingHorizontal: 16, backgroundColor: colors.popover },
  rank: { width: 22, fontSize: 15, fontWeight: '600', color: colors.muted, fontVariant: ['tabular-nums'] },
  avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.raised, alignItems: 'center', justifyContent: 'center' },
  initials: { fontSize: 14, fontWeight: '600', color: colors.ink },
  name: { fontSize: 15, lineHeight: 20, fontWeight: '600', color: colors.ink },
  value: { fontSize: 15, color: colors.ink, fontVariant: ['tabular-nums'] },
});
