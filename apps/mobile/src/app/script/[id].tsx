import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View, type ScrollViewInstance } from 'react-native';
import { PillButton, useCopyFlash } from '../../components/pill';
import { keepTogether } from '../../lib/format';
import { useApi } from '../../lib/hooks';
import { plan, shotAt, tapTo } from '../../lib/script';
import type { Drop, Mine } from '../../lib/types';
import { colors, EmptyState, haptic, LoadError, Screen, SIDE, Skeleton, T } from '../../ui';

/** One script, one card per shot: what to do, then the words to say. Swipe or tap to move, the left side goes back. */
export default function Script() {
  const { id, mine } = useLocalSearchParams<{ id: string; mine?: string }>();
  const drop = useApi<Drop>(mine ? null : '/content/drop'), kit = useApi<Mine>(mine ? '/content/mine' : null);
  const [copied, copy] = useCopyFlash();
  const rail = useRef<ScrollViewInstance>(null), [at, setAt] = useState(0), { width, fontScale } = useWindowDimensions();
  const src = mine ? kit : drop;
  const week = drop.data?.items.find((x) => x.id === id), idea = kit.data?.kit?.ideas.find((x) => x.id === id);
  const title = week?.title ?? idea?.title, body = week?.script ?? idea?.body ?? '', { note, list } = plan(body);
  // The edge of the next shot shows, so it is plain there is one.
  const card = width - SIDE * 2 - (list.length > 1 ? 24 : 0), step = card + 8;
  // The page stays still and each shot scrolls in its own card. At the accessibility text sizes the title and note
  // would leave the card almost no room, so there the whole page scrolls.
  const locked = fontScale < 1.6;
  const go = (n: number) => { if (n === at) return; haptic.light(); rail.current?.scrollTo({ x: n * step, animated: true }); };
  return (
    <Screen onRefresh={src.refresh} refreshing={src.refreshing} locked={locked && !!title} footer={!!title && (
      <View style={styles.acts}>
        <PillButton style={{ flex: 1 }} label="Upload your take" onPress={() => router.push({ pathname: '/send', params: { pick: '1', ...(idea?.platform && idea.platform !== 'any' ? { platform: idea.platform } : {}) } })} />
        <PillButton variant="glass" style={{ flex: 1 }} label="Copy script" doneLabel="Copied" done={copied} onPress={() => void copy(body)} />
      </View>
    )}>
      <Stack.Screen options={{ title: 'Script' }} />
      <LoadError error={src.error} updatedAt={src.updatedAt} onRetry={src.refresh} />
      {!src.data ? src.loading && <Skeleton lines={8} /> : !title ? <EmptyState title="This script is no longer here" action={<PillButton label="See the content kit" onPress={() => router.replace('/kit')} />} /> : (
        <>
          <T v="title" accessibilityRole="header" style={{ marginTop: 8, marginBottom: 14 }}>{keepTogether(title)}</T>
          {!!note && <View accessible accessibilityLabel={`Ad label. ${note}`} style={styles.ad}><T v="small" muted>Ad label</T><T>{keepTogether(note)}</T></View>}
          <ScrollView ref={rail} horizontal decelerationRate="fast" snapToInterval={step} disableIntervalMomentum showsHorizontalScrollIndicator={false} scrollEnabled={list.length > 1}
            style={styles.rail} contentContainerStyle={{ gap: 8, paddingHorizontal: SIDE }} scrollEventThrottle={32}
            onLayout={() => rail.current?.scrollTo({ x: at * step, animated: false })}
            onScroll={(e) => setAt(shotAt(e.nativeEvent.contentOffset.x, step, list.length))}>
            {list.map((s, i) => (
              <ScrollView key={i} scrollEnabled={locked} directionalLockEnabled alwaysBounceVertical={false} indicatorStyle="white" style={[styles.card, { width: card, opacity: i === at ? 1 : 0.5 }]} contentContainerStyle={{ flexGrow: 1 }}>
                <Pressable style={styles.shot} onPress={(e) => go(tapTo(e.nativeEvent.pageX, width, at, list.length))}
                  accessibilityRole={list.length > 1 ? 'button' : 'text'} accessibilityLabel={[list.length > 1 && `Shot ${i + 1} of ${list.length}`, s.act && `Do: ${s.act}`, s.say && `Say: ${s.say}`].filter(Boolean).join('. ')}>
                  {list.length > 1 && <T v="small">{`Shot ${i + 1} of ${list.length}`}</T>}
                  {!!s.act && <View style={styles.part}><T v="small" muted>Do</T><T>{keepTogether(s.act)}</T></View>}
                  {/* Grows to 51pt, the size body text reaches at the largest setting. Past that a long word is wider than the card and breaks. */}
                  {!!s.say && <View style={styles.part}>{list.length > 1 && <T v="small" muted>Say</T>}<T style={styles.say} maxFontSizeMultiplier={3}>{keepTogether(s.say)}</T></View>}
                </Pressable>
              </ScrollView>
            ))}
          </ScrollView>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  rail: { flexGrow: 1, marginHorizontal: -SIDE },
  card: { borderRadius: 14, borderCurve: 'continuous', backgroundColor: colors.charcoal },
  shot: { flexGrow: 1, padding: 18, gap: 16 },
  part: { gap: 4 },
  ad: { gap: 2, marginBottom: 14 },
  say: { fontSize: 14, lineHeight: 21 },
  acts: { flexDirection: 'row', gap: 8 },
});
