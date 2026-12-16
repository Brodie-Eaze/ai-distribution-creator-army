import { router, useLocalSearchParams } from 'expo-router';
import { useApi } from '../lib/hooks';
import { readyLine, shortDate } from '../lib/format';
import type { EarningsFull } from '../lib/types';
import { Button, EmptyState, Figure, LoadError, Row, Screen, Skeleton, space } from '../ui';

export default function EarningsEntry() {
  const { kind, id } = useLocalSearchParams<{ kind: string; id: string }>();
  const earnings = useApi<EarningsFull>('/earnings?range=30');
  const d = earnings.data;
  const sale = kind === 'sale' && d?.seat_sales.find(s => (s.id ?? s.date) === id);
  const campaign = kind === 'campaign' && d?.campaign_earnings.find(s => s.post_id + '/' + s.date === id);
  const entry = sale || campaign;
  return <Screen sheet title={campaign ? campaign.campaign : 'Partner commission'} edges={['bottom']}>
    <LoadError error={earnings.error} updatedAt={earnings.updatedAt} onRetry={earnings.reload} />
    {!d ? <Skeleton hero /> : !entry ? <EmptyState title="This entry is unavailable." action={<Button label="See your earnings" onPress={() => router.replace('/balance')} />} /> : <>
      <Figure m={entry.amount} />
      <Row icon="dollarsign.circle" title={readyLine(entry.state)} subtitle={shortDate(entry.date)} />
      {campaign && <Button style={{ marginTop: space.lg }} label="View post" onPress={() => router.replace(`/posts/campaign/${campaign.post_id}`)} />}
    </>}
  </Screen>;
}
