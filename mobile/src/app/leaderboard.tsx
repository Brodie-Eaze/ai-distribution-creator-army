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
          {d.me.rank && (
            <View style={{ marginTop: 26 }}>
              <T v="small" muted>Your place</T>
              <T style={styles.figure}>#{d.me.rank}<T style={styles.of}> of {d.me.of}</T></T>
            </View>
          )}
          <View style={{ marginTop: 18 }}>
            {d.items.map((r, i) => (
              <View key={r.rank} style={[styles.row, !!i && styles.rule, r.me && styles.mine]}>
                <T style={[styles.rank, r.rank <= 3 && styles.top]}>{r.rank}</T>
                <View style={{ flex: 1 }}>
                  <T v="callout" numberOfLines={1}>{r.me ? 'You' : r.name}</T>
                  <T v="caption" muted>{[plural(r.partners, 'sale', 'sales'), plural(r.registrations, 'sign-up', 'sign-ups')].join(' · ')}</T>
                </View>
              </View>
            ))}
          </View>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  figure: { fontSize: 64, lineHeight: 72, fontWeight: '200', letterSpacing: -2.5, color: colors.ink, fontVariant: ['tabular-nums'] },
  of: { fontSize: 22, fontWeight: '300', letterSpacing: 0, color: colors.muted },
  row: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingVertical: 14 },
  rule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  mine: { marginHorizontal: -12, paddingHorizontal: 12, borderRadius: 14, backgroundColor: 'rgba(255,61,119,0.08)', borderTopWidth: 0 },
  rank: { width: 32, fontSize: 20, fontWeight: '300', color: colors.muted, fontVariant: ['tabular-nums'] },
  top: { color: colors.ink },
});
