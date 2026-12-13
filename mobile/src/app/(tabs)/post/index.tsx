import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { FlatList, Image, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { GradButton, Mark } from '../../../components/glow';
import { platformLabel } from '../../../components/kit';
import { useApi } from '../../../lib/hooks';
import type { KitItem } from '../../../lib/types';
import { colors, EmptyState, Icon, IconButton, LoadError, shareText, Skeleton, T, useCopy } from '../../../ui';

const poster = (k: KitItem) => (k.media_kind === 'image' ? k.media_url : null) ?? k.image_url;

function Creative({ item, index, total, height }: { item: KitItem; index: number; total: number; height: number }) {
  const insets = useSafeAreaInsets();
  const copy = useCopy();
  const img = poster(item);
  return (
    <View style={{ height, backgroundColor: '#050505' }}>
      <Pressable accessibilityRole="button" accessibilityLabel={'Open ' + item.title} onPress={() => router.push('/kit/' + item.id)} style={StyleSheet.absoluteFill}>
        {img ? (
          <Image source={{ uri: img }} resizeMode="cover" style={StyleSheet.absoluteFill} accessibilityIgnoresInvertColors />
        ) : (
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
        )}
        {item.media_kind === 'video' && (
          <View style={styles.playWrap} pointerEvents="none">
            <View style={styles.play}><Icon name="play.fill" size={26} color="#0a0a0a" /></View>
          </View>
        )}
      </Pressable>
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
        <T v="sub" style={styles.shadow}>{item.platform === 'any' ? 'Any platform' : platformLabel(item.platform)}</T>
        <T v="sub" style={[styles.shadow, { color: 'rgba(255,255,255,0.7)' }]}>{index + 1} of {total}</T>
      </View>
      <View style={[styles.bottom, { paddingBottom: insets.bottom + 72 }]}>
        <T style={[styles.title, styles.shadow]} numberOfLines={2}>{item.title}</T>
        <T style={[styles.body, styles.shadow]} numberOfLines={3}>{item.body}</T>
        <View style={styles.actions}>
          <View style={{ flex: 1 }}>
            <GradButton label="Share" icon={<Icon name="square.and.arrow.up" size={17} color="#0a0a0a" />} onPress={() => shareText(item.copy_text)} />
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
  const items = kit.data?.items ?? [];
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }} onLayout={(e) => setHeight(e.nativeEvent.layout.height)}>
      <Stack.Screen options={{ headerShown: false }} />
      {!kit.data ? (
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
            renderItem={({ item, index }) => <Creative item={item} index={index} total={items.length} height={height} />}
            pagingEnabled
            showsVerticalScrollIndicator={false}
            getItemLayout={(_, i) => ({ length: height, offset: height * i, index: i })}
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
  playWrap: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  play: { width: 64, height: 64, borderRadius: 32, backgroundColor: 'rgba(255,255,255,0.9)', alignItems: 'center', justifyContent: 'center', paddingLeft: 4 },
  top: { position: 'absolute', left: 20, right: 20, flexDirection: 'row', justifyContent: 'space-between' },
  bottom: { position: 'absolute', left: 20, right: 20, bottom: 0, gap: 8 },
  title: { fontSize: 28, lineHeight: 33, fontWeight: '300', letterSpacing: -0.6, color: '#fff' },
  body: { fontSize: 15, lineHeight: 21, color: 'rgba(255,255,255,0.88)' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10 },
  round: { width: 52, height: 52, borderRadius: 26, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.4)', alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.35)' },
  shadow: { textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 8, textShadowOffset: { width: 0, height: 1 } },
});
