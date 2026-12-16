import { View } from 'react-native';
import { useApi } from '../lib/hooks';
import { LoadError, Markdown, Screen, Section, Skeleton, space, T } from '../ui';

type Offer = { one_line: string; model: string[]; agents: string[]; workshop: string[]; faq: { q: string; a: string }[] };

export default function OfferScreen() {
  const offer = useApi<Offer>('/content/offer');
  const o = offer.data;
  return (
    <Screen edges={[]} onRefresh={offer.refresh} refreshing={offer.refreshing}>
      <LoadError error={offer.error} updatedAt={offer.updatedAt} />
      {!o ? (
        <Skeleton lines={8} />
      ) : (
        <>
          <T v="h2" style={{ marginBottom: space.xl }}>{o.one_line}</T>
          {[
            ['How it works', o.model],
            ['The AI agents', [`${o.agents.join(', ')}.`]],
            ['The workshop', o.workshop],
          ].map(([title, lines]) => (
            <Section key={title as string} title={title as string}>
              <Markdown text={(lines as string[]).map((l) => `- ${l}`).join('\n')} />
            </Section>
          ))}
          <Section title="Replying to comments">
            {o.faq.map((f, i) => (
              <View key={i} style={{ marginBottom: space.lg }}>
                <T>{f.q}</T>
                <T muted>{f.a}</T>
              </View>
            ))}
          </Section>
        </>
      )}
    </Screen>
  );
}
