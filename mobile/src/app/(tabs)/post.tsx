import { router, useScrollToTop } from 'expo-router';
import { useRef, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { platformLabel } from '../../components/kit';
import { splitRate } from '../../lib/format';
import { useApi } from '../../lib/hooks';
import type { CampaignRow, Drop, Home, KitItem } from '../../lib/types';
import { AppIcon, Badge, Bell, Button, colors, EmptyState, font, haptic, HeroCard, Icon, IconButton, LoadError, Press, shareText, SIDE, Skeleton, space, T, useCopy } from '../../ui';

type Kit = { items: KitItem[] };
type Item = { kind: 'kit'; k: KitItem } | { kind: 'drop'; d: Drop['items'][number] } | { kind: 'campaign'; c: CampaignRow };

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

function PostCard({ platform, kicker, kind, title, body, copyText, onOpen }: { platform: string; kicker: string; kind: string; title: string; body: string; copyText: string; onOpen?: () => void }) {
  const copy = useCopy();
  return (
    <Press accessibilityRole="button" accessibilityLabel={`${kicker} ${kind}. ${title}`} onPress={onOpen} disabled={!onOpen} scaleTo={0.985} style={styles.card}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <AppIcon platform={platform} size={36} />
        <View style={{ flex: 1 }}>
          <T v="small" muted>{kicker}</T>
          <T v="row">{kind}</T>
        </View>
        <Button small variant="primary" icon="copy" label="Copy" onPress={() => copy(copyText, 'Copied with your link')} />
        <IconButton name="share" size={22} label="Share" onPress={() => shareText(copyText)} />
      </View>
      <T v="h2" style={{ marginTop: 14 }}>{title}</T>
      <T numberOfLines={6} color={colors.t69} style={{ marginTop: 6, lineHeight: 22 }}>{body}</T>
    </Press>
  );
}

function CampaignCard({ c }: { c: CampaignRow }) {
  const [fig, unit] = splitRate(c.rate_line);
  const actionLabel = ['Join', 'Apply'].includes(c.state.label);
  return (
    <HeroCard style={{ marginTop: 12, paddingTop: 18, paddingHorizontal: 20, paddingBottom: 20 }} onPress={() => router.push(`/campaigns/${c.id}`)} label={`Paid campaign. ${c.title}. ${c.rate_line}. ${c.state.label}`}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Icon name="megaphone" size={20} color={colors.muted} />
        <T v="small" muted style={{ flex: 1, fontSize: 15 }}>Paid campaign</T>
        {!actionLabel && <Badge label={c.state.label} />}
        <Icon name="right" size={18} color={colors.g7} />
      </View>
      <T v="h2" style={{ marginTop: 12, fontSize: 19, lineHeight: 24 }}>{c.title}</T>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', marginTop: 6 }}>
        <Text maxFontSizeMultiplier={1.2} style={{ fontFamily: font.medium, fontSize: 36, lineHeight: 44, letterSpacing: -1.08, color: colors.ink, fontVariant: ['tabular-nums'] }}>{fig}</Text>
        <Text maxFontSizeMultiplier={1.2} style={{ marginLeft: 8, fontFamily: font.medium, fontSize: 16, color: colors.muted }}>{unit}</Text>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 14 }}>
        {c.platforms.map((p) => (
          <AppIcon key={p} platform={p} size={28} />
        ))}
        {actionLabel && <T v="small" muted style={{ marginLeft: 'auto', fontSize: 15 }}>{c.state.label}</T>}
      </View>
    </HeroCard>
  );
}

export default function Post() {
  const kit = useApi<Kit>('/content/kit');
  const camps = useApi<{ items: CampaignRow[] }>('/campaigns?sort=new');
  const drop = useApi<Drop>('/content/drop');
  const home = useApi<Home>('/home'); // cached; only for the bell dot
  const [pulling, setPulling] = useState(false);
  const ref = useRef<FlatList<Item>>(null);
  useScrollToTop(ref as never);

  // One feed: ready posts and this week's scripts, with a paid campaign after every second post.
  const posts: Item[] = [...(kit.data?.items ?? []).map((k) => ({ kind: 'kit' as const, k })), ...(drop.data?.items ?? []).map((d) => ({ kind: 'drop' as const, d }))];
  const cs = (camps.data?.items ?? []).filter((c) => c.state.label !== 'Closed');
  const items: Item[] = [];
  posts.forEach((p, i) => {
    items.push(p);
    if (i % 2 === 0 && cs[i / 2]) items.push({ kind: 'campaign', c: cs[i / 2] });
  });
  cs.slice(Math.ceil(posts.length / 2)).forEach((c) => items.push({ kind: 'campaign', c }));
  const loaded = kit.data && camps.data;

  const refresh = async () => {
    haptic.light();
    setPulling(true);
    await Promise.all([kit.refresh(), camps.refresh(), drop.refresh()]);
    setPulling(false);
  };

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.bg }}>
      <FlatList
        ref={ref}
        data={items}
        keyExtractor={(it) => (it.kind === 'kit' ? `k${it.k.id}` : it.kind === 'drop' ? `d${it.d.id}` : `c${it.c.id}`)}
        contentContainerStyle={{ paddingHorizontal: SIDE, paddingBottom: 32 }}
        refreshControl={<RefreshControl tintColor={colors.muted} refreshing={pulling} onRefresh={refresh} />}
        ListHeaderComponent={
          <>
            <View style={styles.header}>
              <T v="large" accessibilityRole="header" style={{ flex: 1 }}>Post</T>
              <Bell unread={home.data?.unread_notifications ?? 0} />
            </View>
            <LoadError error={kit.error ?? camps.error} updatedAt={kit.updatedAt} onRetry={refresh} />
          </>
        }
        ListEmptyComponent={
          !loaded ? <Skeleton lines={5} /> : <EmptyState title="No posts right now." reason="New ones drop every week." action={<Button label="Refresh" onPress={refresh} />} />
        }
        renderItem={({ item: it, index }) => (
          <View style={{ marginTop: index === 0 ? space.sm : 0 }}>
            {it.kind === 'campaign' ? (
              <CampaignCard c={it.c} />
            ) : it.kind === 'kit' ? (
              <View style={{ marginTop: index === 0 ? 0 : 12 }}>
                <PostCard platform={it.k.platform} kicker={platformLabel(it.k.platform)} kind={cap(it.k.type)} title={it.k.title} body={it.k.body} copyText={it.k.copy_text} onOpen={() => router.push(`/kit/${it.k.id}`)} />
              </View>
            ) : (
              <View style={{ marginTop: index === 0 ? 0 : 12 }}>
                <PostCard platform="any" kicker="This week" kind="Script" title={it.d.title} body={it.d.script} copyText={it.d.script} />
              </View>
            )}
          </View>
        )}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', minHeight: 64, paddingTop: 6, marginRight: -12 },
  card: { padding: 16, borderRadius: 12, borderWidth: 1, borderColor: colors.hairline, backgroundColor: colors.card, boxShadow: '0px 1px 2px rgba(0,0,0,0.3)' },
});
