import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Image, Linking, StyleSheet, View } from 'react-native';
import { Eyebrow, GradButton, Press } from '../../components/glow';
import { platformLabel } from '../../components/kit';
import { useApi } from '../../lib/hooks';
import type { KitItem } from '../../lib/types';
import { colors, EmptyState, Icon, IconButton, LoadError, Screen, shareText, Skeleton, space, T, useCopy } from '../../ui';

export default function KitDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  // No single item endpoint in API.md. The list is cached, so this is usually instant.
  const kit = useApi<{ items: KitItem[] }>('/content/kit');
  const copy = useCopy();
  const [ratio, setRatio] = useState(4 / 5);
  const [more, setMore] = useState(false);
  const item = kit.data?.items.find((k) => k.id === id);
  if (!kit.data) return <Screen edges={[]}><LoadError error={kit.error} updatedAt={kit.updatedAt} onRetry={kit.reload} /><Skeleton hero lines={6} /></Screen>;
  if (!item) return <Screen edges={[]}><EmptyState title="This post is gone." /></Screen>;
  const paras = item.body.split(/\n{2,}/).filter(Boolean);
  const image = item.media_kind === 'image' ? item.media_url : !item.media_url ? item.image_url : null;
  const copyPost = () => copy(item.copy_text, 'Copied with your link');
  return (
    <Screen
      title="Post"
      edges={['bottom']}
      footer={
        <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
          <View style={{ flex: 1 }}>
            <GradButton label="Share" onPress={() => shareText(item.copy_text)} />
          </View>
          <View style={styles.round}>
            <IconButton name="doc.on.doc" size={20} label="Copy post with your link" onPress={copyPost} />
          </View>
        </View>
      }
    >
      <Eyebrow>{platformLabel(item.platform)}</Eyebrow>
      <View style={{ marginTop: 12 }}>
        {image ? (
          <Image source={{ uri: image }} resizeMode="cover" accessibilityLabel={`Image for ${item.title}`}
            onLoad={(e) => { const { width, height } = e.nativeEvent.source; if (width && height) setRatio(width / height); }}
            style={[styles.media, { aspectRatio: ratio }]} />
        ) : item.media_kind === 'video' && item.media_url ? (
          <Press accessibilityRole="button" accessibilityLabel="Open the reel to save it" onPress={() => Linking.openURL(item.media_url!)} style={[styles.cover, { alignItems: 'center', justifyContent: 'center' }]}>
            <View style={styles.play}><Icon name="play.fill" size={24} color="#0a0a0a" /></View>
          </Press>
        ) : null}
        {item.media_kind === 'image' && !!item.media_url && (
          <Press accessibilityRole="button" accessibilityLabel="Open the image to save it" onPress={() => Linking.openURL(item.media_url!)} style={styles.save}>
            <Icon name="arrow.down.circle" size={17} color={colors.ink} />
            <T v="sub" style={{ fontWeight: '600' }}>Save image</T>
          </Press>
        )}
      </View>
      {item.results && (
        <View style={styles.insights}>
          <T style={styles.insightsTitle}>Post insights</T>
          <View style={{ flexDirection: 'row', marginTop: 14 }}>
            {([['Clicks', item.results.clicks], ['Sign-ups', item.results.signups], ['Sales', item.results.sales]] as const).map(([label, n]) => (
              <View key={label} style={{ flex: 1, alignItems: 'center' }}>
                <T style={styles.insightValue}>{n.toLocaleString('en-AU')}</T>
                <T v="caption" muted>{label}</T>
              </View>
            ))}
          </View>
        </View>
      )}
      <Press accessibilityRole="button" accessibilityLabel={more ? 'Show less' : 'Show the full caption'} onPress={() => setMore(!more)} style={{ marginTop: 22 }}>
        <T selectable style={styles.body} numberOfLines={more ? undefined : 3}>{paras.join('\n\n')}</T>
        {!more && paras.join('').length > 140 && <T v="sub" muted style={{ marginTop: 4 }}>more</T>}
      </Press>
      {item.over_limit && <T v="small" color={colors.danger} style={{ marginTop: space.md }}>Too long for {platformLabel(item.platform)} with your link.</T>}
    </Screen>
  );
}

const styles = StyleSheet.create({
  media: { width: '100%', borderRadius: 20, borderCurve: 'continuous', backgroundColor: colors.card },
  cover: { minHeight: 300, padding: 22, gap: 18, justifyContent: 'space-between', borderRadius: 20, borderCurve: 'continuous', backgroundColor: '#0c0c0c', borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  play: { width: 64, height: 64, borderRadius: 32, backgroundColor: 'rgba(255,255,255,0.92)', alignItems: 'center', justifyContent: 'center', paddingLeft: 4 },
  save: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', paddingVertical: 12 },
  insights: { marginTop: 22, paddingVertical: 18, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  insightsTitle: { fontSize: 17, fontWeight: '600', color: colors.ink },
  insightValue: { fontSize: 26, lineHeight: 32, fontWeight: '600', color: colors.ink, fontVariant: ['tabular-nums'] },
  body: { fontSize: 18, lineHeight: 27, color: colors.ink },
  link: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 22, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  linkIcon: { width: 40, height: 40, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.3)', alignItems: 'center', justifyContent: 'center' },
  round: { width: 52, height: 52, borderRadius: 26, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.32)', alignItems: 'center', justifyContent: 'center' },
});
