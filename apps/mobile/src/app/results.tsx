import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AreaChart } from '../components/chart';
import { Enter, useCountUp } from '../components/glow';
import { ActivityList } from '../components/activity';
import { dayLabel, plural, resultsLine } from '../lib/format';
import { useApi, useNow } from '../lib/hooks';
import type { Home, Results as ResultsData } from '../lib/types';
import { colors, EmptyState, Icon, LoadError, Screen, Segmented, Skeleton, T } from '../ui';

type Range = '7' | '30';

function PlainRow({ title, sub, onPress }: { title: string; sub?: string; onPress?: () => void }) {
  const body = (
    <View style={styles.row}>
      <View style={{ flex: 1 }}>
        <T style={{ fontWeight: '500' }}>{title}</T>
        {!!sub && <T v="caption" muted>{sub}</T>}
      </View>
      {onPress && <Icon name="chevron.right" size={13} color={colors.faint} />}
    </View>
  );
  return onPress ? <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>{body}</Pressable> : body;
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
          <Enter>
            <Text style={styles.fig} accessibilityLabel={`${d.current.clicks} clicks`} maxFontSizeMultiplier={1.2}>{shown}<Text style={styles.unit}> clicks</Text></Text>
            <T muted style={{ color: 'rgba(255,255,255,0.6)' }}>{`${plural(d.current.registrations, 'sign-up', 'sign-ups')} · ${plural(d.current.partners, 'new partner', 'new partners')}`}</T>
          </Enter>
          {days.length > 1 && (
            <Enter i={1} style={{ marginHorizontal: -20, marginTop: 14 }}>
              <AreaChart days={days} average={range === '30'} />
            </Enter>
          )}
          {days.some((x) => x.signups > 0) && (
            <View style={styles.legend}>
              <View style={styles.legendDot} />
              <T v="small" muted>Days with a workshop sign-up</T>
            </View>
          )}
          <View style={styles.sect}>
            <T v="label" accessibilityRole="header" style={{ color: 'rgba(255,255,255,0.5)', marginBottom: 6 }}>By link</T>
            {d.by_link.map((l) => <PlainRow key={l.label} title={l.label} sub={resultsLine(l)} />)}
          </View>
          {d.by_platform.length > 1 && (
            <View style={styles.sect}>
              <T v="label" accessibilityRole="header" style={{ color: 'rgba(255,255,255,0.5)', marginBottom: 6 }}>By platform</T>
              {[...d.by_platform].sort((a, b) => b.clicks - a.clicks).map((p) => <PlainRow key={p.label} title={p.label} sub={resultsLine(p)} />)}
            </View>
          )}
          {d.events.length > 0 && (
            <View style={styles.sect}>
              <T v="label" accessibilityRole="header" style={{ color: 'rgba(255,255,255,0.5)', marginBottom: 2 }}>Activity</T>
              <ActivityList events={d.events} now={now} />
            </View>
          )}
          {rank?.rank != null && rank.of != null && (
            <View style={styles.sect}>
              <PlainRow title="Leaderboard" sub={`You are #${rank.rank} of ${rank.of}`} onPress={() => router.push('/leaderboard')} />
            </View>
          )}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  fig: { fontSize: 40, lineHeight: 46, fontWeight: '400', letterSpacing: -1, color: colors.ink, fontVariant: ['tabular-nums'], marginTop: 4 },
  unit: { fontSize: 16, fontWeight: '400', letterSpacing: -0.3, color: 'rgba(255,255,255,0.55)' },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10 },
  legendDot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: '#fff', shadowColor: colors.pink, shadowOpacity: 1, shadowRadius: 5, shadowOffset: { width: 0, height: 0 } },
  sect: { marginTop: 28 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 56, paddingVertical: 8 },
});
