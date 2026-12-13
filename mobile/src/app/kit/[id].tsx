import { useLocalSearchParams } from 'expo-router';
import { Image, Linking, View } from 'react-native';
import { platformLabel } from '../../components/kit';
import { useReminders } from '../../components/reminders';
import { LinkRow } from '../../components/link-row';
import { useApi } from '../../lib/hooks';
import type { KitItem } from '../../lib/types';
import { Button, colors, EmptyState, IconButton, LoadError, Screen, shareText, Skeleton, space, T, useCopy } from '../../ui';

export default function KitDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  // No single item endpoint in API.md. The list is cached, so this is usually instant.
  const kit = useApi<{ items: KitItem[] }>('/content/kit');
  const copy = useCopy();
  const reminders = useReminders();
  const item = kit.data?.items.find((k) => k.id === id);
  if (!kit.data) return <Screen edges={[]}><LoadError error={kit.error} updatedAt={kit.updatedAt} onRetry={kit.reload} /><Skeleton hero lines={6} /></Screen>;
  if (!item) return <Screen edges={[]}><EmptyState title="This post is gone." /></Screen>;
  const link = item.copy_text.slice(item.body.length).trim();
  const paras = item.body.split(/\n{2,}/).filter(Boolean);
  return (
    <Screen
      title="Post"
      edges={['bottom']}
      footer={
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button style={{ flex: 1 }} variant="primary" icon="doc.on.doc" label="Copy caption" onPress={async () => { if (await copy(item.copy_text, 'Copied with your link')) reminders.copied(id); }} />
          <IconButton name="square.and.arrow.up" size={22} label="Share" onPress={() => shareText(item.copy_text)} />
        </View>
      }
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 4 }}>
        <T v="small" muted>{platformLabel(item.platform)} · {item.type}</T>
      </View>

      <T v="title" style={{marginTop:12}}>{item.title}</T>
      {!!item.media_url && (
        <View style={{ marginTop: space.lg, gap: 10 }}>
          {item.media_kind === 'image' && <Image source={{ uri: item.media_url }} style={{ width: '100%', aspectRatio: 4 / 5, borderRadius: 12, backgroundColor: colors.raised }} accessibilityLabel={`Image for ${item.title}`} />}
          <Button variant="secondary" icon={item.media_kind === 'video' ? 'play.fill' : 'arrow.down.circle'} label={item.media_kind === 'video' ? 'Open the reel to save it' : 'Open the image to save it'} onPress={() => Linking.openURL(item.media_url!)} />
        </View>
      )}
      {!item.media_url && !!item.image_url && (
        <Image source={{ uri: item.image_url }} style={{ width: '100%', aspectRatio: 1, borderRadius: 12, marginTop: space.lg, backgroundColor: colors.raised }} accessibilityLabel={`Image for ${item.title}`} />
      )}
      <View style={{ marginTop: 16, gap: 12 }}>
        {paras.map((p, i) => (
          <T key={i} selectable style={{ fontSize: 16, lineHeight: 24 }}>{p}</T>
        ))}
        {/^https?:\/\/\S+$/.test(link) && <LinkRow url={link}/>}
      </View>
      {item.over_limit && <T v="small" color={colors.danger} style={{ marginTop: space.md }}>Too long for {platformLabel(item.platform)} with your link.</T>}
    </Screen>
  );
}
