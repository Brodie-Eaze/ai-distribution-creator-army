import { useState } from 'react';
import { plural } from '../lib/format';
import { useApi } from '../lib/hooks';
import { LoadError, Row, Screen, Section, Segmented, Skeleton, T } from '../ui';

type Board = { me: { rank: number | null; of: number | null }; items: { rank: number; name: string; me: boolean; partners: number; registrations: number; clicks: number }[] };

export default function Leaderboard() {
  const [range, setRange] = useState<'30' | 'all'>('30');
  const lb = useApi<Board>(`/leaderboard?range=${range}`);
  const d = lb.data;
  return (
    <Screen edges={[]} onRefresh={lb.refresh} refreshing={lb.refreshing}>
      <Segmented options={[{ key: '30', label: '30 days' }, { key: 'all', label: 'All time' }]} value={range} onChange={setRange} />
      <LoadError error={lb.error} updatedAt={lb.updatedAt} />
      {!d ? (
        <Skeleton lines={8} />
      ) : (
        <>
          {d.me.rank && <T v="h2">You are #{d.me.rank} of {d.me.of}.</T>}
          <Section style={{marginTop:12}}>{d.items.map((r,i) => (
            <Row first={!i} key={`${r.rank}-${r.name}`} dot={r.me} title={`#${r.rank} ${r.me ? `${r.name} (you)` : r.name}`} subtitle={`${plural(r.partners, 'new partner', 'new partners')}. ${plural(r.registrations, 'sign-up', 'sign-ups')}. ${plural(r.clicks, 'click', 'clicks')}.`} />
          ))}</Section>
        </>
      )}
    </Screen>
  );
}
