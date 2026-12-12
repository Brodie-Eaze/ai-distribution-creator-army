import { useLocalSearchParams } from 'expo-router';
import { Image, View } from 'react-native';
import { platformLabel } from '../../components/kit';
import { bareLink } from '../../lib/format';
import { useApi } from '../../lib/hooks';
import type { KitItem } from '../../lib/types';
import { AppIcon, Button, colors, EmptyState, IconButton, LoadError, Screen, shareText, Skeleton, space, T, useCopy } from '../../ui';

export default function KitDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  // No single item endpoint in API.md. The list is cached, so this is usually instant.
  const kit = useApi<{ items: KitItem[] }>('/content/kit');
  const copy = useCopy();
  const item = kit.data?.items.find((k) => k.id === id);
  if (!kit.data) return <Screen edges={[]}><LoadError error={kit.error} updatedAt={kit.updatedAt} onRetry={kit.reload} /><Skeleton hero lines={6} /></Screen>;
  if (!item) return <Screen edges={[]}><EmptyState title="This post is gone." /></Screen>;
  const link = item.copy_text.slice(item.body.length).trim();
  const paras = item.body.split(/\n{2,}/).filter(Boolean);
  return (
    <Screen
      edges={['bottom']}
      footer={
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button style={{ flex: 1 }} variant="primary" icon="copy" label="Copy caption" onPress={() => copy(item.copy_text, 'Copied with your link')} />
          <IconButton square name="share" size={22} label="Share" onPress={() => shareText(item.copy_text)} />
        </View>
      }
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 4 }}>
        <AppIcon platform={item.platform} size={36} />
        <View>
          <T v="small" muted>{platformLabel(item.platform)}</T>
          <T v="row">{item.type[0].toUpperCase() + item.type.slice(1)}</T>
        </View>
      </View>
      <T v="large" style={{ marginTop: 16 }}>{item.title}</T>
      {!!item.image_url && (
        <Image source={{ uri: item.image_url }} style={{ width: '100%', aspectRatio: 1, borderRadius: 12, marginTop: space.lg, backgroundColor: colors.raised }} accessibilityLabel={`Image for ${item.title}`} />
      )}
      <View style={{ marginTop: 16, gap: 12 }}>
        {paras.map((p, i) => (
          <T key={i} selectable style={{ fontSize: 16, lineHeight: 24 }}>{p}</T>
        ))}
        {!!link && (
          <T selectable style={{ fontSize: 16, lineHeight: 24, textDecorationLine: 'underline', textDecorationColor: colors.g5 }}>{bareLink(link)}</T>
        )}
      </View>
      {item.over_limit && <T v="small" color={colors.danger} style={{ marginTop: space.md }}>Too long for {platformLabel(item.platform)} with your link.</T>}
    </Screen>
  );
}
