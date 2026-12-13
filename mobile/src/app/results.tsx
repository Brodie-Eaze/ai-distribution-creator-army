import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import Svg, { Polyline } from 'react-native-svg';
import { plural } from '../lib/format';
import { useApi } from '../lib/hooks';
import type { Counts, Results as ResultsData } from '../lib/types';
import { colors, EmptyState, LoadError, Row, Screen, Section, Segmented, Skeleton, T } from '../ui';

const line = (l: Counts) => `${plural(l.clicks, 'click', 'clicks')}. ${plural(l.registrations, 'sign-up', 'sign-ups')}. ${plural(l.partners, 'sale', 'sales')}.`;
type Range = '7' | '30' | '90' | 'all';

export default function Results() {
  const params = useLocalSearchParams<{ range?: string }>();
  const [range, setRange] = useState<Range>((['7', '30', '90', 'all'].includes(params.range ?? '') ? params.range : '30') as Range);
  const r = useApi<ResultsData>(`/results?range=${range}`);
  const d = r.data;
  const peak = Math.max(1,...(d?.daily ?? []).map(day=>day.clicks));
  return (
    <Screen edges={[]} onRefresh={r.refresh} refreshing={r.refreshing}>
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
      <LoadError error={r.error} updatedAt={r.updatedAt} onRetry={r.reload} />
      {!d ? (
        <Skeleton lines={5} />
      ) : d.current.clicks === 0 ? (
        <EmptyState title="No clicks yet" />
      ) : (
        <>
          <T v="h2" style={{ fontSize: 20, lineHeight: 26 }}>{line(d.current)}</T>
          {d.daily.length>1 && <Svg height={58} width="100%" viewBox="0 0 300 58" preserveAspectRatio="none" accessible accessibilityLabel={d.sentence}>
            <Polyline points={d.daily.map((day,i)=>[i*300/(d.daily.length-1),56-54*day.clicks/peak].join(',')).join(' ')} fill="none" stroke={colors.ink} strokeWidth={2}/>
          </Svg>}
          {d.by_platform.length > 0 && (
            <Section title="By platform">
              {d.by_platform.map((l, i) => (
                <Row key={l.label} first={i === 0} title={l.label} subtitle={line(l)} />
              ))}
            </Section>
          )}
          <Section title="By link">
            {d.by_link.map((l, i) => (
              <Row key={l.label} first={i === 0} icon="link" title={l.label} subtitle={line(l)} />
            ))}
          </Section>
          <Section>
            <Row first icon="trophy" title="Leaderboard" onPress={() => router.push('/leaderboard')} />
          </Section>
        </>
      )}
    </Screen>
  );
}
