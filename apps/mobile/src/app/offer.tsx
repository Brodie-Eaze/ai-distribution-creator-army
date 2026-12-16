import { View } from 'react-native';
import { Panel, Points, Rich } from '../components/learn';
import { useApi } from '../lib/hooks';
import { LoadError, Screen, Skeleton, T } from '../ui';

type Offer = { one_line: string; model: string[]; agents: string[]; workshop: string[]; faq: { q: string; a: string }[] };

export default function OfferScreen() {
  const offer = useApi<Offer>('/content/offer');
  const o = offer.data;
  return (
    <Screen edges={['bottom']} onRefresh={offer.refresh} refreshing={offer.refreshing}>
      <LoadError error={offer.error} updatedAt={offer.updatedAt} />
      {!o ? (
        <Skeleton lines={8} />
      ) : (
        <>
          <T v="title" style={{ marginBottom: 18 }}>{o.one_line}</T>
          <View style={{ gap: 12 }}>
            <Panel title="How it works"><Points numbered items={o.model.map((body) => ({ body }))} /></Panel>
            <Panel title="The AI agents"><Rich text={`${o.agents.join(', ')}.`} /></Panel>
            <Panel title="The workshop"><Points numbered items={o.workshop.map((body) => ({ body }))} /></Panel>
            <Panel title="Replying to comments"><Points items={o.faq.map((f) => ({ title: f.q, body: f.a }))} /></Panel>
          </View>
        </>
      )}
    </Screen>
  );
}
