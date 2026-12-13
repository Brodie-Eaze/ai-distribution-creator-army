import { router } from 'expo-router';
import { useId, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { Enter } from '../../../components/glow';
import { KitBanner, KitTile, Photo } from '../../../components/kit-ui';
import { kitImage, layout, platformLabel } from '../../../components/kit';
import { PillButton } from '../../../components/pill';
import { useApi } from '../../../lib/hooks';
import type { Drop, KitItem } from '../../../lib/types';
import { colors, haptic, IconButton, LoadError, Row, Screen, Section, Skeleton, T, useCopy } from '../../../ui';

function ChipFade({ side }: { side: 'left' | 'right' }) {
  const id = useId().replace(/:/g, '');
  return (
    <Svg pointerEvents="none" style={[styles.fade, side === 'left' ? { left: 0, width: 20 } : { right: 0, width: 32 }]} preserveAspectRatio="none" viewBox="0 0 1 1">
      <Defs>
        <LinearGradient id={id} x1={side === 'left' ? '0' : '1'} y1="0" x2={side === 'left' ? '1' : '0'} y2="0">
          <Stop offset="0" stopColor={colors.bg} stopOpacity="1" />
          <Stop offset="1" stopColor={colors.bg} stopOpacity="0" />
        </LinearGradient>
      </Defs>
      <Rect width="1" height="1" fill={`url(#${id})`} />
    </Svg>
  );
}

export default function Post() {
  const kit = useApi<{ items: KitItem[]; platforms: string[] }>('/content/kit');
  const drop = useApi<Drop>('/content/drop');
  const copy = useCopy();
  const [platform, setPlatform] = useState('all');
  const [scrolled, setScrolled] = useState(false);
  const options = ['all', ...(kit.data?.platforms ?? [])];
  const items = useMemo(
    () => (kit.data?.items ?? []).filter((k) => platform === 'all' || k.platform === platform || k.platform === 'any'),
    [kit.data, platform],
  );
  const cells = useMemo(() => layout(items, platform === 'all'), [items, platform]);
  const refresh = () => Promise.all([kit.refresh(), drop.refresh()]);
  return (
    <Screen tab title="Post" onRefresh={refresh} refreshing={kit.refreshing}>
      {options.length > 1 && (
        <View style={{ marginHorizontal: -20 }}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            accessibilityLabel="Platform"
            onScroll={(e) => setScrolled(e.nativeEvent.contentOffset.x > 4)}
            scrollEventThrottle={32}
            contentContainerStyle={{ gap: 8, paddingHorizontal: 20, paddingVertical: 4 }}
          >
            {options.map((p) => {
              const on = p === platform;
              return (
                <Pressable
                  key={p}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  onPress={() => { haptic.select(); setPlatform(p); }}
                  style={({ pressed }) => [styles.chip, { backgroundColor: on ? '#fff' : 'rgba(255,255,255,0.1)', opacity: pressed ? 0.7 : 1 }]}
                >
                  <T style={{ fontWeight: on ? '600' : '400', color: on ? '#0a0a0a' : 'rgba(255,255,255,0.75)' }} maxFontSizeMultiplier={1.3}>{p === 'all' ? 'All' : platformLabel(p)}</T>
                </Pressable>
              );
            })}
          </ScrollView>
          {scrolled && <ChipFade side="left" />}
          <ChipFade side="right" />
        </View>
      )}
      <LoadError error={kit.error ?? drop.error} updatedAt={kit.updatedAt} onRetry={refresh} />
      <View style={{ marginTop: 14, gap: 6 }}>
        {!kit.data && kit.loading ? (
          <Skeleton hero />
        ) : cells.length ? (
          cells.map((c, i) => (
            <Enter key={c.kind === 'banner' ? c.item.id : c.items[0].id} i={i}>
              {c.kind === 'banner' ? (
                <KitBanner item={c.item} onPress={() => router.push('/kit/' + c.item.id)} />
              ) : (
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  {c.items.map((k) => <KitTile key={k.id} item={k} onPress={() => router.push('/kit/' + k.id)} />)}
                  {c.items.length === 1 && <View style={{ flex: 1 }} />}
                </View>
              )}
            </Enter>
          ))
        ) : kit.data ? (
          <Empty text={platform === 'all' ? 'Nothing in the kit yet' : `Nothing for ${platformLabel(platform)} yet`} onAll={platform === 'all' ? undefined : () => setPlatform('all')} cover={kitImage(kit.data.items[0] ?? { media_kind: null, media_url: null, image_url: null })} />
        ) : null}
      </View>
      {platform === 'all' && !!drop.data?.items.length && (
        <Section title="This week" style={{ marginTop: 24 }}>
          {drop.data.items.map((d, i) => (
            <Row first={!i} key={d.id} title={d.title} subtitle={d.script} right={<IconButton name="doc.on.doc" label="Copy script" onPress={() => copy(d.script)} />} />
          ))}
        </Section>
      )}
    </Screen>
  );
}

function Empty({ text, onAll, cover }: { text: string; onAll?: () => void; cover: string | null }) {
  return (
    <View style={styles.empty}>
      <Photo uri={cover} style={styles.emptyPhoto} />
      <T v="h2" style={{ marginTop: 18 }}>{text}</T>
      <T muted center style={{ marginTop: 6, marginBottom: 18 }}>New pieces land in the kit each week.</T>
      {onAll && <PillButton variant="glass" height={44} label="Show all pieces" onPress={onAll} style={{ alignSelf: 'center' }} />}
    </View>
  );
}

const styles = StyleSheet.create({
  chip: { height: 32, paddingHorizontal: 15, borderRadius: 16, justifyContent: 'center' },
  fade: { position: 'absolute', top: 0, bottom: 0 },
  empty: { alignItems: 'center', paddingTop: 40, paddingHorizontal: 20 },
  emptyPhoto: { width: 96, height: 96, borderRadius: 48, borderWidth: 4, borderColor: '#000' },
});
