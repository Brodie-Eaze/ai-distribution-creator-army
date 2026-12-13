import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Ring } from '../components/glow';
import { useApi } from '../lib/hooks';
import { colors, LoadError, Screen, Segmented, Skeleton, T } from '../ui';

type Board = { me: { rank: number | null; of: number | null }; items: { rank: number; name: string; me: boolean; partners: number; registrations: number; clicks: number }[] };

const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

export default function Leaderboard() {
  const [range, setRange] = useState<'30' | 'all'>('30');
  const lb = useApi<Board>(`/leaderboard?range=${range}`);
  const d = lb.data;
  return (
    <Screen edges={[]} onRefresh={lb.refresh} refreshing={lb.refreshing}>
      <LoadError error={lb.error} updatedAt={lb.updatedAt} />
      {!d ? (
        <Skeleton lines={8} hero />
      ) : (
        <>
          {d.me.rank && (
            <View style={{ marginBottom: 22 }} accessible accessibilityLabel={`You are number ${d.me.rank} of ${d.me.of}`}>
              <T v="small" muted>Your rank</T>
              <T style={styles.figure}>#{d.me.rank}</T>
              <T v="sub" muted>of {d.me.of} creators</T>
            </View>
          )}
          <Segmented options={[{ key: '30', label: '30 days' }, { key: 'all', label: 'All time' }]} value={range} onChange={setRange} />
          {d.items.map((r, i) => {
            const face = <View style={styles.face}><T style={{ fontSize: 13, fontWeight: '600' }}>{initials(r.name)}</T></View>;
            return (
              <View key={`${r.rank}-${r.name}`} style={[styles.line, !!i && styles.rule]} accessible
                accessibilityLabel={`Number ${r.rank}, ${r.name}${r.me ? ', you' : ''}. ${r.registrations} sign-ups, ${r.partners} sales, ${r.clicks} clicks.`}>
                <T style={styles.rank}>{r.rank}</T>
                {r.me || r.rank <= 3 ? <Ring size={38}>{face}</Ring> : <View style={styles.plain}>{face}</View>}
                <View style={{ flex: 1, minWidth: 0 }}>
                  <T v="callout" numberOfLines={1} style={r.me && { fontWeight: '600' }}>{r.me ? `${r.name} (you)` : r.name}</T>
                  <T v="small" muted numberOfLines={1}>{r.partners} sales · {r.clicks.toLocaleString('en-AU')} clicks</T>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <T style={styles.num}>{r.registrations}</T>
                  <T v="caption" muted>sign-ups</T>
                </View>
              </View>
            );
          })}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  figure: { fontSize: 64, lineHeight: 72, fontWeight: '200', letterSpacing: -2.5, color: colors.ink, fontVariant: ['tabular-nums'] },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  rule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  rank: { width: 26, fontSize: 20, lineHeight: 24, fontWeight: '200', color: colors.muted, fontVariant: ['tabular-nums'] },
  face: { flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 19, backgroundColor: colors.card },
  plain: { width: 44, height: 44, padding: 3, borderRadius: 22, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.2)' },
  num: { fontSize: 24, lineHeight: 28, fontWeight: '200', color: colors.ink, fontVariant: ['tabular-nums'] },
});
