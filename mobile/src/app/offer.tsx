import { useState } from 'react';
import { LayoutAnimation, Pressable, StyleSheet, View } from 'react-native';
import { Eyebrow } from '../components/glow';
import { useApi } from '../lib/hooks';
import { colors, LoadError, Screen, Skeleton, T } from '../ui';

type Offer = { one_line: string; model: string[]; agents: string[]; workshop: string[]; faq: { q: string; a: string }[] };

export default function OfferScreen() {
  const offer = useApi<Offer>('/content/offer');
  const [openQ, setOpenQ] = useState<number | null>(null);
  const o = offer.data;
  const toggle = (i: number) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setOpenQ(openQ === i ? null : i);
  };
  return (
    <Screen edges={[]} onRefresh={offer.refresh} refreshing={offer.refreshing}>
      <LoadError error={offer.error} updatedAt={offer.updatedAt} />
      {!o ? (
        <Skeleton lines={8} />
      ) : (
        <>
          <T style={styles.hero}>{o.one_line}</T>
          {([
            ['How it works', o.model],
            ['Who it is for', o.agents],
            ['The workshop', o.workshop],
          ] as const).map(([title, lines]) => (
            <View key={title} style={styles.block}>
              <Eyebrow>{title}</Eyebrow>
              {lines.map((l, i) => (
                <View key={i} style={[styles.point, !!i && styles.rule]}>
                  <T style={styles.n}>{String(i + 1).padStart(2, '0')}</T>
                  <T v="callout" style={{ flex: 1 }}>{l}</T>
                </View>
              ))}
            </View>
          ))}
          {o.faq.length > 0 && (
            <View style={styles.block}>
              <Eyebrow>Replying to comments</Eyebrow>
              {o.faq.map((f, i) => (
                <Pressable key={i} accessibilityRole="button" accessibilityState={{ expanded: openQ === i }} onPress={() => toggle(i)} style={[styles.q, !!i && styles.rule]}>
                  <View style={{ flexDirection: 'row', gap: 12 }}>
                    <T v="callout" style={{ flex: 1, fontWeight: '600' }}>{f.q}</T>
                    <T style={styles.plus}>{openQ === i ? '−' : '+'}</T>
                  </View>
                  {openQ === i && <T v="callout" muted style={{ marginTop: 8 }}>{f.a}</T>}
                </Pressable>
              ))}
            </View>
          )}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { fontSize: 30, lineHeight: 37, fontWeight: '300', letterSpacing: -0.6, color: colors.ink, marginTop: 4, marginBottom: 12 },
  block: { marginTop: 28 },
  point: { flexDirection: 'row', gap: 16, paddingVertical: 14 },
  rule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  n: { fontSize: 15, lineHeight: 21, fontWeight: '300', color: colors.hot, fontVariant: ['tabular-nums'], width: 22 },
  q: { paddingVertical: 16 },
  plus: { fontSize: 22, lineHeight: 22, fontWeight: '200', color: colors.muted },
});
