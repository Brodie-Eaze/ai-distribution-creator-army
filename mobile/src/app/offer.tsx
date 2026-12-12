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
          <T v="h2">{o.one_line}</T>
          {[
            ['How it works', o.model],
            ['Who it is for', o.agents],
            ['The workshop', o.workshop],
          ].map(([title, lines]) => (
            <Section key={title as string} title={title as string}>
              <Markdown text={(lines as string[]).map((l) => `- ${l}`).join('\n')} />
            </Section>
          ))}
          <Section title="Replying to comments">
            {o.faq.map((f, i) => (
              <T key={i} style={{ marginBottom: space.md }}>
                <T style={{ fontFamily: 'Inter_600SemiBold' }}>{f.q}</T>
                {'\n'}
                {f.a}
              </T>
            ))}
          </Section>
        </>
      )}
    </Screen>
  );
}
