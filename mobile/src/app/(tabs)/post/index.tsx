import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { Bar, Mark, Ring } from '../../../components/glow';
import { platformLabel } from '../../../components/kit';
import { useReminders } from '../../../components/reminders';
import { useAction, useApi } from '../../../lib/hooks';
import { useSession } from '../../../lib/session';
import type { CampaignRow, Drop, Home, KitItem } from '../../../lib/types';
import {
  Banner,
  Button,
  Chips,
  choose,
  colors,
  ContentMenu,
  EmptyState,
  IconButton,
  LoadError,
  Row,
  Screen,
  Section,
  Skeleton,
  T,
  shareText,
  useCopy,
  useToast,
} from '../../../ui';

function PostItem({ item, platforms, onPosted }: { item: KitItem; platforms: string[]; onPosted: () => void }) {
  const { api } = useSession(),
    act = useAction(),
    copy = useCopy(),
    toast = useToast(),
    reminders = useReminders();
  const [ratio, setRatio] = useState(1.5);
  const mark = async (platform: string) => {
    const r = await act.run(() =>
      api.post<{ posted_count: number }>('/content/kit/' + item.id + '/posted', { platform }),
    );
    if (r) {
      onPosted();
      toast('Marked as posted');
    }
  };
  return (
    <View style={{ marginBottom: 32, gap: 10 }}>
      <ContentMenu
        href={'/kit/' + item.id}
        text={item.copy_text}
        label={'Open ' + item.title}
        onCopy={() => reminders.copied(item.id)}
      >
        <View style={{ gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Ring size={30}><Image source={require('../../../../assets/icon.png')} style={{ width: '100%', height: '100%' }} /></Ring>
            <View style={{ flex: 1 }}>
              <T v="sub" style={{ fontWeight: '600' }}>{item.platform === 'any' ? 'Any platform' : platformLabel(item.platform)}</T>
              <T v="caption" muted>{item.posted_count ? 'Posted' : 'Ready to post'}</T>
            </View>
          </View>
          {(item.media_kind === 'image' ? item.media_url : item.image_url) ? (
            <Image
              source={{ uri: (item.media_kind === 'image' ? item.media_url : item.image_url)! }}
              accessibilityLabel={item.title}
              resizeMode="cover"
              onLoad={(e) => { const { width, height } = e.nativeEvent.source; if (width && height) setRatio(width / height); }}
              style={{ width: '100%', aspectRatio: ratio, borderRadius: 14, borderCurve: 'continuous', backgroundColor: colors.card }}
            />
          ) : (
            <View style={styles.cover}>
              <Mark size={20} ink="#fff" />
              <T style={styles.coverText} numberOfLines={4}>{item.title}</T>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <View style={{ flex: 1, height: 2, borderRadius: 1, overflow: 'hidden' }}><Bar pct={1} /></View>
                <T v="caption" muted>#ad</T>
              </View>
            </View>
          )}
          <T numberOfLines={3} style={{ lineHeight: 21 }}>{item.body}</T>
        </View>
      </ContentMenu>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <IconButton name="doc.on.doc" label="Copy caption" onPress={async () => { if (await copy(item.copy_text)) reminders.copied(item.id); }} />
        <IconButton name="square.and.arrow.up" label="Share caption" onPress={() => shareText(item.copy_text)} />
        <View style={{ flex: 1 }} />
        <Button small variant={item.posted_count ? 'ghost' : 'primary'} label={item.posted_count ? 'Posted' : 'Mark as posted'} disabled={item.posted_count > 0} busy={act.busy}
          onPress={() => item.platform === 'any' ? choose('Posted on', platforms.map(platformLabel), (i) => mark(platforms[i])) : mark(item.platform)} />
      </View>
      {!!act.error && <Banner tone="danger" text={act.error.message} />}
    </View>
  );
}
export default function Post() {
  const kit = useApi<{ items: KitItem[]; platforms: string[] }>('/content/kit');
  const home = useApi<Home>('/home');
  const campaigns = useApi<{ items: CampaignRow[] }>('/campaigns?sort=new');
  const drop = useApi<Drop>('/content/drop');
  const [platform, setPlatform] = useState('all');
  const platforms = kit.data?.platforms ?? [];
  const options = ['all', ...platforms];
  const today = home.data?.post_of_day;
  const items = (
    today ? [today, ...(kit.data?.items.filter((k) => k.id !== today.id) ?? [])] : (kit.data?.items ?? [])
  ).filter((item) => platform === 'all' || item.platform === platform || item.platform === 'any');
  // The kit count is refreshed after marking, including today's featured post.
  const refresh = () => Promise.all([kit.refresh(), home.refresh(), campaigns.refresh(), drop.refresh()]);
  const copy = useCopy();
  return (
    <Screen onRefresh={refresh} refreshing={kit.refreshing}>
      <Stack.Screen
        options={{
          headerRight: () => (
            <IconButton name="plus" label="Submit post link" onPress={() => router.push('/submit')} />
          ),
        }}
      />
      <Chips label="Platform" options={options.map((p) => ({ key: p, label: p === 'all' ? 'All' : platformLabel(p) }))} value={platform} onChange={setPlatform} />
      <LoadError
        error={kit.error ?? home.error ?? campaigns.error ?? drop.error}
        updatedAt={kit.updatedAt}
        onRetry={refresh}
      />
      <View style={{ marginTop: 16 }}>
        {!kit.data && kit.loading ? (
          <Skeleton hero />
        ) : items.length ? (
          items.map((item) => (
            <PostItem
              key={item.id}
              item={kit.data?.items.find((k) => k.id === item.id) ?? item}
              platforms={platforms}
              onPosted={() => kit.reload()}
            />
          ))
        ) : (
          <EmptyState title="No posts for this platform" />
        )}
      </View>
      {platform === 'all' && !!drop.data?.items.length && (
        <Section title="This week">
          {drop.data.items.map((d, i) => (
            <Row
              first={!i}
              key={d.id}
              title={d.title}
              subtitle={d.script}
              right={<IconButton name="doc.on.doc" label="Copy script" onPress={() => copy(d.script)} />}
            />
          ))}
        </Section>
      )}
      <Section title="Campaigns">
        {campaigns.data?.items
          .filter((c) => c.state.label !== 'Closed' && (platform === 'all' || c.platforms.includes(platform)))
          .map((c, i) => (
            <Row
              first={!i}
              key={c.id}
              title={c.title}
              subtitle={c.state.label}
              onPress={() => router.push('/campaigns/' + c.id)}
            />
          ))}
      </Section>
    </Screen>
  );
}

const styles = StyleSheet.create({
  cover: { minHeight: 220, padding: 20, gap: 18, justifyContent: 'space-between', borderRadius: 16, borderCurve: 'continuous', backgroundColor: '#0c0c0c', borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  coverText: { fontSize: 30, lineHeight: 36, fontWeight: '300', letterSpacing: -0.8, color: colors.ink },
});
