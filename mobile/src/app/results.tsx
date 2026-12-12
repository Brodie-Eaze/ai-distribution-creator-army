import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Eyebrow, GlowLine, useCountUp } from '../components/glow';
import { Meter } from '../components/meter';
import { plural } from '../lib/format';
import { useApi } from '../lib/hooks';
import type { Counts, Results as ResultsData } from '../lib/types';
import { colors, EmptyState, LoadError, Row, Screen, Section, Segmented, Skeleton, T } from '../ui';

type Range = '7' | '30' | '90' | 'all';
const RANGE_WORD: Record<Range, string> = { '7': 'last 7 days', '30': 'last 30 days', '90': 'last 90 days', all: 'all time' };
const sub = (l: Counts) => `${plural(l.registrations, 'sign-up', 'sign-ups')} · ${plural(l.partners, 'sale', 'sales')}`;

export default function Results() {
  const params = useLocalSearchParams<{ range?: string }>();
  const [range, setRange] = useState<Range>((['7', '30', '90', 'all'].includes(params.range ?? '') ? params.range : '30') as Range);
  const r = useApi<ResultsData>(`/results?range=${range}`);
  const d = r.data;
  const shown = useCountUp(d?.current.clicks ?? 0);
  // Running total, so the line climbs smoothly instead of zigzagging day to day.
  const curve = (d?.daily ?? []).reduce<number[]>((a, x) => [...a, (a.at(-1) ?? 0) + x.clicks], []);
  const prev = d?.previous?.clicks;
  const change = prev ? Math.round(((d!.current.clicks - prev) / prev) * 100) : null;
  const c = d?.current;
  const funnel = c
    ? [
        ['Clicks', c.clicks],
        ['Signed up', c.registrations],
        ['Came to the workshop', c.attended],
        ['Bought a seat', c.partners],
      ] as const
    : [];
  const most = (rows: { clicks: number }[]) => Math.max(1, ...rows.map((x) => x.clicks));

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Screen transparent edges={[]} onRefresh={r.refresh} refreshing={r.refreshing}>
        <LoadError error={r.error} updatedAt={r.updatedAt} onRetry={r.reload} />
        {!d ? (
          <Skeleton hero lines={5} />
        ) : (
          <>
            <View style={{ marginBottom: 18 }}>
              <T v="small" muted>Clicks · {RANGE_WORD[range]}</T>
              <T style={styles.figure}>{Math.round(shown).toLocaleString('en-AU')}</T>
              <T v="sub" muted>
                {sub(d.current)}
                {change !== null && change !== 0 ? `  ·  ${change > 0 ? '↑' : '↓'} ${Math.abs(change)}% on before` : ''}
              </T>
              {curve.length > 1 && curve.at(-1)! > 0 && (
                <View style={{ marginTop: 14, marginHorizontal: -20 }}>
                  <GlowLine values={curve} height={130} />
                </View>
              )}
            </View>
            <Segmented
              options={[
                { key: '7', label: '7D' },
                { key: '30', label: '30D' },
                { key: '90', label: '90D' },
                { key: 'all', label: 'All' },
              ]}
              value={range}
              onChange={setRange}
            />
            {d.current.clicks === 0 ? (
              <EmptyState title="No clicks yet" />
            ) : (
              <>
                <View style={styles.block}>
                  <Eyebrow>Your funnel</Eyebrow>
                  {funnel.map(([label, n], i) => (
                    <Meter key={label} first={!i} label={label} value={n.toLocaleString('en-AU')} pct={n / Math.max(1, c!.clicks)} />
                  ))}
                </View>
                {d.by_platform.length > 0 && (
                  <View style={styles.block}>
                    <Eyebrow>Where they came from</Eyebrow>
                    {d.by_platform.map((l, i) => (
                      <Meter key={l.label} first={!i} label={l.label} value={l.clicks.toLocaleString('en-AU')} sub={sub(l)} pct={l.clicks / most(d.by_platform)} />
                    ))}
                  </View>
                )}
                {d.by_link.length > 0 && (
                  <View style={styles.block}>
                    <Eyebrow>Your links</Eyebrow>
                    {d.by_link.map((l, i) => (
                      <Meter key={l.label} first={!i} label={l.label} value={l.clicks.toLocaleString('en-AU')} sub={sub(l)} pct={l.clicks / most(d.by_link)} />
                    ))}
                  </View>
                )}
              </>
            )}
            <Section>
              <Row first icon="trophy" title="Leaderboard" onPress={() => router.push('/leaderboard')} />
            </Section>
          </>
        )}
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  figure: { fontSize: 64, lineHeight: 72, fontWeight: '200', letterSpacing: -2.5, color: colors.ink, fontVariant: ['tabular-nums'] },
  block: { marginTop: 22, marginBottom: 8 },
});
