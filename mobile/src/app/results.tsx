import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { plural } from '../lib/format';
import { useApi } from '../lib/hooks';
import type { Counts, Me, Results as ResultsData } from '../lib/types';
import { AppIcon, Button, EmptyState, LineChart, LoadError, Row, Screen, Section, Segmented, shareText, Skeleton, T } from '../ui';

const line = (l: Counts) => `${plural(l.clicks, 'click', 'clicks')}. ${plural(l.registrations, 'sign-up', 'sign-ups')}. ${plural(l.partners, 'sale', 'sales')}.`;
type Range = '7' | '30' | '90' | 'all';

export default function Results() {
  const params = useLocalSearchParams<{ range?: string }>();
  const [range, setRange] = useState<Range>((['7', '30', '90', 'all'].includes(params.range ?? '') ? params.range : '30') as Range);
  const r = useApi<ResultsData>(`/results?range=${range}`);
  const me = useApi<Me>('/me');
  const d = r.data;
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
        <EmptyState title="No clicks yet." action={me.data ? <Button variant="primary" icon="share" label="Share my link" onPress={() => shareText(me.data!.main_link)} /> : undefined} />
      ) : (
        <>
          <T v="h2" style={{ fontSize: 20, lineHeight: 26 }}>{line(d.current)}</T>
          <View style={{ marginTop: 18 }}>
            <LineChart values={d.daily.map((x) => x.clicks)} summary={`Clicks per day. ${d.sentence}`} from="Clicks" />
          </View>
          {d.by_platform.length > 0 && (
            <Section title="By platform">
              {d.by_platform.map((l, i) => (
                <Row key={l.label} first={i === 0} leading={<AppIcon platform={l.label.toLowerCase()} size={28} />} title={l.label} subtitle={line(l)} />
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
