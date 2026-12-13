import { router, Stack, useFocusEffect } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { useCallback, useState } from 'react';
import { Image, ScrollView, StyleSheet, View } from 'react-native';
import { Pressable } from '../../../ui/pressable';
import { GradButton } from '../../../components/glow';
import { ago, plural } from '../../../lib/format';
import { useApi } from '../../../lib/hooks';
import type { Home, KitItem, Me, Notification, Results as ResultsData } from '../../../lib/types';
import { cell, choose, colors, haptic, Icon, IconButton, LoadError, money, Screen, shareText, SIDE, Skeleton, T, useCopy } from '../../../ui';

type Range = '7' | '30' | '90' | 'all';

export default function Results() {
  const [range, setRange] = useState<Range>('30');
  const r = useApi<ResultsData>(`/results?range=${range}`);
  const home = useApi<Home>('/home');
  const me = useApi<Me>('/me');
  const inbox = useApi<{ items: Notification[]; unread: number }>('/notifications?limit=10');
  const kit = useApi<{ items: KitItem[] }>('/content/kit');
  const board = useApi<{ me: { rank: number | null; of: number | null } }>('/leaderboard?range=30');
  const copy = useCopy();
  const d = r.data, h = home.data, m = me.data, c = d?.current;
  const unread = inbox.data?.unread ?? h?.unread_notifications ?? 0;
  const link = m?.main_link ?? null;
  const workshop = h?.next_workshop ?? null;
  const live = (d?.events ?? []).filter((e) => e.kind !== 'click' && e.kind !== 'partner').slice(0, 6);
  // Instagram-style grid: posts that brought results first, then the newest, six in all.
  const score = (i: KitItem) => (i.results?.sales ?? 0) * 1e6 + (i.results?.signups ?? 0) * 1e3 + (i.results?.clicks ?? 0);
  const posts = [...(kit.data?.items ?? [])].sort((a, b) => score(b) - score(a)).slice(0, 6);
  const refresh = () => Promise.all([r.refresh(), home.refresh(), me.refresh(), inbox.refresh(), board.refresh()]);

  // Results stays live while it is on screen: quiet reloads, no spinner.
  const { reload: reloadResults } = r, { reload: reloadInbox } = inbox;
  useFocusEffect(
    useCallback(() => {
      const t = setInterval(() => { reloadResults(); reloadInbox(); }, 20000);
      return () => clearInterval(t);
    }, [reloadResults, reloadInbox]),
  );

  // A new sale gets its moment once, the first time Results is opened after it lands.
  const sale = inbox.data?.items.find((n) => !n.read_at && ['sale', 'sale_made'].includes(n.key));
  const creatorId = m?.id, noticeId = sale?.id, saleId = sale?.sale_id;
  useFocusEffect(
    useCallback(() => {
      if (!creatorId || !noticeId) return;
      let active = true;
      const key = 'celebrated_sale.' + creatorId;
      (async () => {
        if ((await SecureStore.getItemAsync(key)) === noticeId || !active) return;
        await SecureStore.setItemAsync(key, noticeId);
        if (active) router.push({ pathname: '/celebrate', params: { sale: saleId ?? '' } });
      })().catch(() => {});
      return () => { active = false; };
    }, [creatorId, noticeId, saleId]),
  );

  const pct = (now: number, before?: number | null) => (before ? Math.round(((now - before) / before) * 100) : null);
  const overview = c ? [
    { label: 'Clicks', value: c.clicks, change: pct(c.clicks, d?.previous?.clicks) },
    { label: 'Sign-ups', value: c.registrations, change: pct(c.registrations, d?.previous?.registrations) },
    { label: 'Sales', value: c.partners, change: pct(c.partners, d?.previous?.partners) },
  ] : [];
  const RANGES: Range[] = ['7', '30', '90', 'all'];
  const label = (k: Range) => (k === 'all' ? 'All time' : `Last ${k} days`);
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Screen onRefresh={refresh} refreshing={r.refreshing} transparent>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={styles.top}>
          <T style={styles.h1} accessibilityRole="header">Results</T>
          <IconButton name="bell" label={unread ? 'Inbox, ' + unread + ' unread' : 'Inbox'} dot={unread > 0} onPress={() => router.push('/notifications')} />
        </View>
        <LoadError error={r.error ?? home.error} updatedAt={r.updatedAt} onRetry={refresh} />
        <View style={styles.filter}>
          <Pressable accessibilityRole="button" accessibilityLabel={'Date range, ' + label(range)} onPress={() => choose('Date range', RANGES.map(label), (i) => setRange(RANGES[i]))} style={({ pressed }) => [styles.chip, pressed && { opacity: 0.6 }]}>
            <T style={styles.chipText}>{label(range)}</T>
            <Icon name="chevron.down" size={11} color={colors.ink} />
          </Pressable>
          {range !== 'all' && <T v="small" muted>{span(+range)}</T>}
        </View>
        {!d || !c ? (
          <Skeleton lines={5} />
        ) : (
          <>
            <Section title="Overview" />
            {overview.map((o) => (
              <Row key={o.label} label={o.label} value={o.value.toLocaleString('en-AU')} note={o.change !== null ? `${o.change > 0 ? '+' : ''}${o.change}%` : undefined} />
            ))}
            {h && <Row label="Commission" value={money(h.earnings.available).amount} sub={`${money(h.earnings.pending).amount} on the way`} onPress={() => router.push('/earnings')} />}

            {!!posts.length && (
              <>
                <Section title="Your posts" action="See all" onAction={() => router.push('/post' as never)} />
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -SIDE, marginTop: 6 }} contentContainerStyle={{ paddingHorizontal: SIDE, gap: 8 }}>
                  {posts.map((p) => <PostTile key={p.id} item={p} />)}
                </ScrollView>
              </>
            )}

            {!!live.length && (
              <>
                <Section title="Recent activity" />
                {live.map((e, i) => {
                  const sold = /commission|partner/.test(e.kind);
                  return (
                    <View key={e.ts + e.kind + i} style={styles.row}>
                      <View style={{ flex: 1 }}>
                        <T style={styles.rowLabel} numberOfLines={1}>{sold ? 'Sale' : 'Sign-up' + e.text.replace(/^Sign-up/, '')}</T>
                        <T v="small" muted>{ago(e.ts)}</T>
                      </View>
                      {sold && e.amount ? <T style={styles.rowValue}>{money(e.amount).amount}</T> : null}
                    </View>
                  );
                })}
              </>
            )}

            <Section title="Your links" action="Manage" onAction={() => router.push('/links')} />
            {d.by_link.length ? d.by_link.map((l) => (
              <Row key={l.label} label={l.label} value={l.registrations.toLocaleString('en-AU')} sub={`${plural(l.clicks, 'click', 'clicks')} · ${plural(l.partners, 'sale', 'sales')}`} />
            )) : <T v="sub" muted style={{ paddingVertical: 12 }}>No sign-ups yet</T>}

            <Section title="More" />
            {!!board.data?.me.rank && <Row label="Leaderboard" value={`#${board.data.me.rank} of ${board.data.me.of}`} onPress={() => router.push('/leaderboard' as never)} />}
            {workshop && <Row label="Next workshop" sub={workshop.display} onPress={() => router.push('/workshop')} />}

            {link && (
              <View style={{ marginTop: 32 }}>
                <GradButton label="Share your link" onPress={() => shareText(link)} onLongPress={() => { haptic.light(); copy(link); }} />
              </View>
            )}
            <View style={{ height: 100 }} />
          </>
        )}
      </Screen>
    </View>
  );
}

const fmt = (t: number) => new Date(t).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' });
// "14 Nov - 13 Dec" under the filter, like Instagram Insights.
const span = (days: number) => `${fmt(Date.now() - days * 864e5)} - ${fmt(Date.now())}`;

function Section({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <View style={styles.section}>
      <T style={styles.sectionText} accessibilityRole="header">{title}</T>
      {action && <T style={styles.action} onPress={onAction} accessibilityRole="link">{action}</T>}
    </View>
  );
}

function Row({ label, value, sub, note, onPress }: { label: string; value?: string; sub?: string; note?: string; onPress?: () => void }) {
  const inner = (
    <>
      <View style={{ flex: 1 }}>
        <T style={styles.rowLabel} numberOfLines={1}>{label}</T>
        {!!sub && <T v="small" muted numberOfLines={1}>{sub}</T>}
      </View>
      {!!value && <T style={styles.rowValue}>{value}</T>}
      {!!note && <T v="small" muted style={{ minWidth: 44, textAlign: 'right' }}>{note}</T>}
      {onPress && <Icon name="chevron.right" size={12} color={colors.faint} />}
    </>
  );
  return onPress
    ? <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={(st) => [styles.row, ...cell(st)]}>{inner}</Pressable>
    : <View style={styles.row}>{inner}</View>;
}

const TILE_W = 112, TILE_H = 150;
function PostTile({ item }: { item: KitItem }) {
  const image = item.media_kind === 'image' ? item.media_url : !item.media_url ? item.image_url : null;
  const res = item.results;
  const [n, word] = res?.sales ? [res.sales, res.sales === 1 ? 'sale' : 'sales'] : res?.signups ? [res.signups, res.signups === 1 ? 'sign-up' : 'sign-ups'] : [res?.clicks ?? 0, res?.clicks === 1 ? 'click' : 'clicks'];
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Open ${item.title}, ${n} ${word}`} onPress={() => router.push(('/kit/' + item.id) as never)} style={({ pressed }) => [{ width: TILE_W }, pressed && { opacity: 0.6 }]}>
      <View style={styles.thumb}>
        {image ? <Image source={{ uri: image }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : <T style={styles.thumbText} numberOfLines={5}>{item.title}</T>}
      </View>
      <T style={styles.tileValue}>{n.toLocaleString('en-AU')}</T>
      <T v="caption" muted>{word}</T>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 },
  h1: { fontSize: 32, lineHeight: 38, fontWeight: '700', color: colors.ink, letterSpacing: -0.4 },
  filter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 14 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 32, paddingHorizontal: 12, borderRadius: 8, backgroundColor: colors.raised },
  chipText: { fontSize: 14, fontWeight: '600', color: colors.ink },
  section: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginTop: 30, marginBottom: 4 },
  sectionText: { fontSize: 17, lineHeight: 22, fontWeight: '700', color: colors.ink },
  action: { fontSize: 15, color: colors.muted },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingVertical: 8 },
  rowLabel: { fontSize: 15, lineHeight: 20, color: colors.ink },
  rowValue: { fontSize: 15, fontWeight: '600', color: colors.ink, fontVariant: ['tabular-nums'] },
  thumb: { width: TILE_W, height: TILE_H, borderRadius: 6, overflow: 'hidden', backgroundColor: colors.raised, padding: 10, justifyContent: 'flex-end' },
  thumbText: { fontSize: 13, lineHeight: 17, color: colors.ink },
  tileValue: { marginTop: 8, fontSize: 15, fontWeight: '600', color: colors.ink, fontVariant: ['tabular-nums'] },
});
