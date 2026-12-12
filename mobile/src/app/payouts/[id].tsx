import { useLocalSearchParams } from 'expo-router';
import { useApi } from '../../lib/hooks';
import type { PayoutRow } from '../../lib/types';
import { Badge, Figure, LoadError, Row, Screen, Section, Skeleton, space, toneFor } from '../../ui';
import { View } from 'react-native';

export default function Payout() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const p = useApi<PayoutRow>(`/payouts/${id}`);
  const d = p.data;
  return (
    <Screen sheet title="Payout" edges={['bottom']} onRefresh={p.refresh} refreshing={p.refreshing}>
      <LoadError error={p.error} updatedAt={p.updatedAt} />
      {!d ? (
        <Skeleton hero lines={3} />
      ) : (
        <>
          <Figure m={d.amount} />
          <View style={{ marginTop: space.sm }}>
            <Badge label={d.status[0].toUpperCase() + d.status.slice(1)} tone={toneFor(d.status)} />
          </View>
          <Section><Row first title="Requested" subtitle={new Date(d.requested_at).toLocaleString()} />
          {!!d.reference && <Row title="Reference" subtitle={d.reference} />}</Section>
        </>
      )}
    </Screen>
  );
}
