import { router, Stack, useFocusEffect } from 'expo-router';
import { Pulse } from '../../../components/flair';
import { plural } from '../../../lib/format';
import * as SecureStore from 'expo-secure-store';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState, FlatList, type FlatListProps, Image, Pressable, RefreshControl, StyleSheet, View, } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { GradButton, Mark } from '../../../components/glow';
import { platformLabel } from '../../../components/kit';
import { useApi } from '../../../lib/hooks';
import { shareCreative } from '../../../lib/share-media';
import type { KitItem } from '../../../lib/types';
import { colors, EmptyState, haptic, Icon, IconButton, LoadError, shareText, Skeleton, T, useCopy, useToast } from '../../../ui';

const SEEN_KEY = 'seen_creatives';
const poster = (k: KitItem) => (k.media_kind === 'image' ? k.media_url : null) ?? k.image_url;

function Cover() {
  return (
    <View style={styles.cover}>
      <Svg style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id="brand" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor="#3a1d12" />
            <Stop offset="0.45" stopColor="#2a0f24" />
            <Stop offset="1" stopColor="#120a22" />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#brand)" />
      </Svg>
      <Mark size={30} ink="#fff" />
    </View>
  );
}

// Plays muted and loops while it is the creative on screen, like a reel. Tap for sound.
function Reel({ uri, active, muted, onToggle }: { uri: string; active: boolean; muted: boolean; onToggle: () => void }) {
  const player = useVideoPlayer(uri, (p) => { p.loop = true; p.muted = true; });
  // The player is a native object; setting its fields is how expo-video is driven.
  useEffect(() => {
    if (active) player.play();
    else { player.pause(); player.replay(); player.pause(); }
  }, [active, player]);
  useEffect(() => { Object.assign(player, { muted }); }, [muted, player]);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={muted ? 'Turn sound on' : 'Turn sound off'} onPress={onToggle} style={StyleSheet.absoluteFill}>
      <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} />
    </Pressable>
  );
}

function Creative({ item, index, total, height, active, isNew, muted, onToggleSound }: {
  item: KitItem; index: number; total: number; height: number; active: boolean; isNew: boolean; muted: boolean; onToggleSound: () => void;
}) {
  const insets = useSafeAreaInsets();
  const copy = useCopy();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const img = poster(item);
  const video = item.media_kind === 'video' && item.media_url ? item.media_url : null;
  const share = async () => {
    setBusy(true);
    try {
      if ((await shareCreative(item, shareText)) === 'media') toast('Caption copied. Paste it into your post.');
    } catch {
      toast('Could not get the file. Try again.', false);
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={{ height, backgroundColor: '#050505' }}>
      {video ? (
        <Reel uri={video} active={active} muted={muted} onToggle={onToggleSound} />
      ) : (
        <Pressable accessibilityRole="button" accessibilityLabel={'Open ' + item.title} onPress={() => router.push('/kit/' + item.id)} style={StyleSheet.absoluteFill}>
          {img ? <Image source={{ uri: img }} resizeMode="cover" style={StyleSheet.absoluteFill} accessibilityIgnoresInvertColors /> : <Cover />}
        </Pressable>
      )}
      <Svg style={StyleSheet.absoluteFill} pointerEvents="none">
        <Defs>
          <LinearGradient id="shade" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#000" stopOpacity="0.55" />
            <Stop offset="0.22" stopColor="#000" stopOpacity="0" />
            <Stop offset="0.5" stopColor="#000" stopOpacity="0" />
            <Stop offset="1" stopColor="#000" stopOpacity="0.92" />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#shade)" />
      </Svg>
      <View style={[styles.top, { top: insets.top + 10 }]} pointerEvents="none">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {item.hot && !isNew ? <Pulse /> : isNew ? <View style={styles.newDot} /> : null}
          <T v="sub" style={styles.shadow}>{isNew ? 'New · ' : item.hot ? 'Working now · ' : ''}{item.platform === 'any' ? 'Any platform' : platformLabel(item.platform)}</T>
        </View>
        <T v="sub" style={[styles.shadow, { color: 'rgba(255,255,255,0.7)' }]}>{index + 1} of {total}</T>
      </View>
      {video && (
        <View style={[styles.sound, { top: insets.top + 40 }]} pointerEvents="none">
          <Icon name={muted ? 'speaker.slash.fill' : 'speaker.wave.2.fill'} size={15} color="#fff" />
        </View>
      )}
      <View style={[styles.bottom, { paddingBottom: insets.bottom + 72 }]}>
        <Pressable accessibilityRole="button" accessibilityLabel={'Open ' + item.title} onPress={() => router.push('/kit/' + item.id)} style={{ gap: 8 }}>
          {!!item.results?.clicks && (
            <View style={styles.resultRow}>
              <View style={[styles.resultDot, item.results.sales ? styles.hot : null]} />
              <T v="sub" style={styles.shadow}>{[
                item.results.sales && plural(item.results.sales, 'sale', 'sales'),
                item.results.signups && plural(item.results.signups, 'sign-up', 'sign-ups'),
                plural(item.results.clicks, 'click', 'clicks'),
              ].filter(Boolean).join(' · ')} from your posts</T>
            </View>
          )}
          {!item.results?.clicks && !!item.team_signups_7d && (
            <View style={styles.resultRow}>
              <View style={[styles.resultDot, item.hot ? styles.hot : null]} />
              <T v="sub" style={styles.shadow}>{plural(item.team_signups_7d, 'sign-up', 'sign-ups')} across the team this week</T>
            </View>
          )}
          <T style={[styles.title, styles.shadow]} numberOfLines={2}>{item.title}</T>
          <T style={[styles.body, styles.shadow]} numberOfLines={3}>{item.body}</T>
        </Pressable>
        <View style={styles.actions}>
          <View style={{ flex: 1, opacity: busy ? 0.6 : 1 }}>
            <GradButton label={busy ? 'Getting it ready' : 'Share'} disabled={busy} onPress={share} />
          </View>
          <View style={styles.round}>
            <IconButton name="doc.on.doc" size={20} label="Copy caption and link" onPress={() => copy(item.copy_text, 'Copied with your link')} />
          </View>
        </View>
      </View>
    </View>
  );
}

export default function Creatives() {
  const kit = useApi<{ items: KitItem[] }>('/content/kit');
  const [height, setHeight] = useState(0);
  const [active, setActive] = useState(0);
  const [muted, setMuted] = useState(true);
  const [appActive, setAppActive] = useState(true);
  const [focused, setFocused] = useState(true);
  useFocusEffect(useCallback(() => { setFocused(true); return () => setFocused(false); }, []));
  // Seen ids load once. The order is fixed when the list arrives, so the feed never reshuffles under a thumb.
  const [seen, setSeen] = useState<Set<string> | null>(null);
  const [firstSeen, setFirstSeen] = useState<Set<string>>(new Set());

  useEffect(() => {
    SecureStore.getItemAsync(SEEN_KEY).then((v) => {
      const s = new Set((v ?? '').split(',').filter(Boolean));
      setFirstSeen(new Set(s));
      setSeen(s);
    }).catch(() => setSeen(new Set()));
    const sub = AppState.addEventListener('change', (s) => setAppActive(s === 'active'));
    return () => sub.remove();
  }, []);
  const ready = seen !== null;
  const order = useMemo(() => {
    if (!kit.data || !ready) return [];
    const ids = kit.data.items.map((k) => k.id);
    return [...ids.filter((id) => !firstSeen.has(id)), ...ids.filter((id) => firstSeen.has(id))];
  }, [kit.data, ready, firstSeen]);

  const byId = new Map((kit.data?.items ?? []).map((k) => [k.id, k]));
  const items = order.map((id) => byId.get(id)).filter((k): k is KitItem => !!k);

  const markSeen = useCallback((id: string) => {
    setSeen((s) => {
      if (!s || s.has(id)) return s;
      const next = new Set(s).add(id);
      SecureStore.setItemAsync(SEEN_KEY, [...next].slice(-200).join(',')).catch(() => {});
      return next;
    });
  }, []);
  const onViewable = useCallback(({ viewableItems }: Parameters<NonNullable<FlatListProps<KitItem>['onViewableItemsChanged']>>[0]) => {
    const v = viewableItems[0];
    if (v?.index != null) setActive(v.index);
    if (v?.item) markSeen((v.item as KitItem).id);
  }, [markSeen]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }} onLayout={(e) => setHeight(e.nativeEvent.layout.height)}>
      <Stack.Screen options={{ headerShown: false }} />
      {!kit.data || !seen ? (
        <View style={{ padding: 20, paddingTop: 80 }}>
          <LoadError error={kit.error} updatedAt={kit.updatedAt} onRetry={kit.reload} />
          {kit.loading && <Skeleton hero />}
        </View>
      ) : !items.length ? (
        <View style={{ flex: 1, justifyContent: 'center', padding: 20 }}><EmptyState title="New creatives land here" /></View>
      ) : (
        height > 0 && (
          <FlatList
            data={items}
            keyExtractor={(k) => k.id}
            renderItem={({ item, index }) => (
              <Creative item={item} index={index} total={items.length} height={height} active={focused && appActive && index === active}
                isNew={!firstSeen.has(item.id)} muted={muted} onToggleSound={() => { haptic.light(); setMuted((m) => !m); }} />
            )}
            extraData={[active, muted, focused, appActive]}
            pagingEnabled
            showsVerticalScrollIndicator={false}
            windowSize={3}
            getItemLayout={(_, i) => ({ length: height, offset: height * i, index: i })}
            onViewableItemsChanged={onViewable}
            viewabilityConfig={{ itemVisiblePercentThreshold: 60 }}
            refreshControl={<RefreshControl tintColor="#fff" refreshing={kit.refreshing} onRefresh={kit.refresh} />}
            contentInsetAdjustmentBehavior="never"
          />
        )
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  cover: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#0c0c0c' },
  top: { position: 'absolute', left: 20, right: 20, flexDirection: 'row', justifyContent: 'space-between' },
  newDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#ff3d77', shadowColor: '#ff3d77', shadowOpacity: 0.9, shadowRadius: 6, shadowOffset: { width: 0, height: 0 } },
  sound: { position: 'absolute', right: 20, width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(0,0,0,0.4)', alignItems: 'center', justifyContent: 'center' },
  bottom: { position: 'absolute', left: 20, right: 20, bottom: 0, gap: 8 },
  title: { fontSize: 28, lineHeight: 33, fontWeight: '300', letterSpacing: -0.6, color: '#fff' },
  body: { fontSize: 15, lineHeight: 21, color: 'rgba(255,255,255,0.88)' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10 },
  round: { width: 52, height: 52, borderRadius: 26, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.4)', alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.35)' },
  resultRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  resultDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.7)' },
  hot: { backgroundColor: '#ff3d77', shadowColor: '#ff3d77', shadowOpacity: 1, shadowRadius: 6, shadowOffset: { width: 0, height: 0 } },
  shadow: { textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 8, textShadowOffset: { width: 0, height: 1 } },
});
