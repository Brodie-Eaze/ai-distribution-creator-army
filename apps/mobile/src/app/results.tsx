import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../ui/type';
import { AreaChart } from '../components/chart';
import { Enter, useCountUp } from '../components/glow';
import { ActivityList } from '../components/activity';
import { dayLabel, plural, resultsLine } from '../lib/format';
import { useApi, useNow } from '../lib/hooks';
import type { Home, Results as ResultsData } from '../lib/types';
import { colors, EmptyState, Icon, LoadError, Screen, Segmented, Skeleton, T } from '../ui';

type Range = '7' | '30';

type Row = ResultsData['by_link'][number];

// One table per split. The bar is that row's clicks against the biggest row, so the best link or platform stands out.
function Split({ title, rows }: { title: string; rows: Row[] }) {
  const list = [...rows].sort((a, b) => b.clicks - a.clicks), top = Math.max(1, ...list.map((r) => r.clicks));
  return (
    <View style={styles.panel}>
      <View style={styles.cols}>
        <T accessibilityRole="header" style={styles.name}>{title}</T>
        {['Clicks', 'Sign\u2011ups', 'Partners'].map((c) => <Text key={c} style={styles.head} numberOfLines={1} maxFontSizeMultiplier={1.2} accessibilityElementsHidden>{c}</Text>)}
      </View>
      {list.map((r) => (
        <View key={r.label} style={styles.row} accessible accessibilityLabel={`${r.label}, ${resultsLine(r)}`}>
          <View style={styles.cols}>
            <T numberOfLines={1} style={styles.name}>{r.label}</T>
            {[r.clicks, r.registrations, r.partners].map((n, i) => <Text key={i} style={[styles.num, !n && styles.zero]} maxFontSizeMultiplier={1.2}>{n}</Text>)}
          </View>
          <View style={styles.track}><View style={[styles.bar, { width: `${(r.clicks / top) * 100}%` }]} /></View>
        </View>
      ))}
    </View>
  );
}

export default function Results() {
  const params = useLocalSearchParams<{ range?: string }>();
  const [range, setRange] = useState<Range>(params.range === '7' ? '7' : '30');
  const r = useApi<ResultsData>(`/results?range=${range}`);
  const now = useNow(30000);
  const home = useApi<Home>('/home');
  const d = r.data;
  const days = useMemo(() => (d?.daily ?? []).map((x) => ({ label: dayLabel(x.day + 'T12:00:00'), clicks: x.clicks, signups: x.registrations })), [d]);
  const shown = Math.round(useCountUp(d?.current.clicks ?? 0, 700));
  const rank = home.data?.rank;
  return (
    <Screen edges={['bottom']} onRefresh={r.refresh} refreshing={r.refreshing}>
      <Stack.Screen options={{ title: 'Results', headerLargeTitleEnabled: false }} />
      <Segmented options={[{ key: '7' as Range, label: '7 days' }, { key: '30' as Range, label: '30 days' }]} value={range} onChange={setRange} />
      <LoadError error={r.error} updatedAt={r.updatedAt} onRetry={r.reload} />
      {!d ? (
        <Skeleton lines={5} />
      ) : d.current.clicks === 0 ? (
        <EmptyState title="No clicks yet" />
      ) : (
        <>
          <Enter style={[styles.panel, styles.hero]}>
            <Text style={styles.fig} accessibilityLabel={`${d.current.clicks} clicks`} maxFontSizeMultiplier={1.2}>{shown}<Text style={styles.unit}> clicks</Text></Text>
            <T muted>{`${plural(d.current.registrations, 'sign-up', 'sign-ups')} · ${plural(d.current.partners, 'new partner', 'new partners')}`}</T>
            {days.length > 1 && (
              <View style={styles.chart}>
                <AreaChart days={days} average={range === '30'} />
              </View>
            )}
            {days.some((x) => x.signups > 0) && (
              <View style={styles.legend}>
                <View style={styles.legendDot} />
                <T muted>Days with a workshop sign-up</T>
              </View>
            )}
          </Enter>
          <Enter i={1}><Split title="By link" rows={d.by_link} /></Enter>
          {d.by_platform.length > 1 && <Enter i={2}><Split title="By platform" rows={d.by_platform} /></Enter>}
          {d.events.length > 0 && (
            <View style={styles.panel}>
              <T accessibilityRole="header">Activity</T>
              <ActivityList events={d.events} now={now} />
            </View>
          )}
          {rank?.rank != null && rank.of != null && (
            <Pressable accessibilityRole="button" onPress={() => router.push('/leaderboard')} style={({ pressed }) => [styles.panel, styles.rank, pressed && { backgroundColor: colors.charcoalUp }]}>
              <T style={styles.name}>Leaderboard</T>
              <T muted>{`#${rank.rank} of ${rank.of}`}</T>
              <Icon name="chevron.right" size={13} color={colors.faint} />
            </Pressable>
          )}
        </>
      )}
      {!!d && (
        <Pressable accessibilityRole="button" onPress={() => router.push('/links')} style={({ pressed }) => [styles.panel, styles.rank, pressed && { backgroundColor: colors.charcoalUp }]}>
          <T style={styles.name}>Your link</T>
          <Icon name="chevron.right" size={13} color={colors.faint} />
        </Pressable>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  panel: { marginTop: 12, paddingHorizontal: 16, paddingVertical: 14, borderRadius: 14, borderCurve: 'continuous', backgroundColor: colors.charcoal },
  hero: { marginTop: 4, overflow: 'hidden' },
  fig: { fontSize: 40, lineHeight: 46, color: colors.ink, fontVariant: ['tabular-nums'] },
  unit: { fontSize: 14, color: colors.muted },
  chart: { marginHorizontal: -16, marginTop: 14 },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 },
  legendDot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: '#fff', shadowColor: colors.pink, shadowOpacity: 1, shadowRadius: 5, shadowOffset: { width: 0, height: 0 } },
  cols: { flexDirection: 'row', alignItems: 'center' },
  name: { flex: 1 },
  head: { width: 70, textAlign: 'right', fontSize: 14, lineHeight: 20, color: colors.muted },
  num: { width: 70, textAlign: 'right', fontSize: 14, lineHeight: 20, color: colors.ink, fontVariant: ['tabular-nums'] },
  zero: { color: colors.faint },
  row: { paddingTop: 14, gap: 8 },
  track: { height: 4, borderRadius: 2, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.08)' },
  bar: { height: 4, borderRadius: 2, backgroundColor: colors.pink },
  rank: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48 },
});
