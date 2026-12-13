import { router, Stack, useFocusEffect } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { useCallback, useState } from 'react';
import { Dimensions, Image, Pressable, StyleSheet, View } from 'react-native';
import { Cover, Fade, Funnel, GradNumber, Pulse, Rise } from '../../../components/flair';
import { Ring } from '../../../components/glow';
import { GlowLine, GradButton, useCountUp } from '../../../components/glow';
import { Meter } from '../../../components/meter';
import { ago, plural } from '../../../lib/format';
import { useApi } from '../../../lib/hooks';
import type { Home, KitItem, Me, Notification, Results as ResultsData } from '../../../lib/types';
import { colors, haptic, Icon, IconButton, LoadError, money, Screen, Segmented, shareText, Skeleton, T, useCopy } from '../../../ui';

type Range = '7' | '30' | '90' | 'all';
const RANGE_WORD: Record<Range, string> = { '7': 'last 7 days', '30': 'last 30 days', '90': 'last 90 days', all: 'all time' };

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
  const shown = useCountUp(c?.registrations ?? 0);
  const curve = (d?.daily ?? []).reduce<number[]>((a, x) => [...a, (a.at(-1) ?? 0) + x.registrations], []);
  const activeDays = (d?.daily ?? []).filter((x) => x.registrations > 0).length;
  const prev = d?.previous?.registrations;
  const change = prev && c ? Math.round(((c.registrations - prev) / prev) * 100) : null;
  const unread = inbox.data?.unread ?? h?.unread_notifications ?? 0;
  const link = m?.main_link ?? null;
  const workshop = h?.next_workshop ?? null;
  const next = d?.milestones.find((x) => x.next) ?? null;
  const live = (d?.events ?? []).filter((e) => e.kind !== 'click' && e.kind !== 'partner').slice(0, 6);
  // Instagram-style grid: posts that brought results first, then the newest, six in all.
  const score = (i: KitItem) => (i.results?.sales ?? 0) * 1e6 + (i.results?.signups ?? 0) * 1e3 + (i.results?.clicks ?? 0);
  const posts = [...(kit.data?.items ?? [])].sort((a, b) => score(b) - score(a)).slice(0, 6);
  const name = m?.display_name ?? h?.greeting_name ?? '';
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

  const most = Math.max(1, ...(d?.by_link ?? []).map((l) => l.registrations));
  const pct = (now: number, before?: number | null) => (before ? Math.round(((now - before) / before) * 100) : null);
  const overview = c ? [
    { label: 'Clicks', value: c.clicks, change: pct(c.clicks, d?.previous?.clicks) },
    { label: 'Sign-ups', value: c.registrations, change: pct(c.registrations, d?.previous?.registrations) },
    { label: 'Sales', value: c.partners, change: pct(c.partners, d?.previous?.partners) },
  ] : [];
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Screen onRefresh={refresh} refreshing={r.refreshing} transparent>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={styles.top}>
          <Ring size={44}><View style={styles.face}><T style={styles.initials}>{initials(name)}</T></View></Ring>
          <View style={{ flex: 1 }}>
            <T style={styles.name} numberOfLines={1}>{name || 'Results'}</T>
            {!!m?.code && <T v="caption" muted>@{m.code}</T>}
          </View>
          <IconButton name="bell" label={unread ? 'Inbox, ' + unread + ' unread' : 'Inbox'} dot={unread > 0} onPress={() => router.push('/notifications')} />
        </View>
        <LoadError error={r.error ?? home.error} updatedAt={r.updatedAt} onRetry={refresh} />
        <View style={{ marginTop: 20 }}>
          <Segmented
            options={[{ key: '7', label: '7 days' }, { key: '30', label: '30 days' }, { key: '90', label: '90 days' }, { key: 'all', label: 'All' }]}
            value={range}
            onChange={setRange}
          />
        </View>
        {!d || !c ? (
          <Skeleton hero lines={5} />
        ) : (
          <>
            <View style={{ marginTop: 26 }} accessible accessibilityLabel={`${c.registrations} sign-ups, ${RANGE_WORD[range]}`}>
              <View style={styles.liveRow}>
                <Pulse />
                <T v="small" muted>Sign-ups, {RANGE_WORD[range]}</T>
              </View>
              <View style={styles.heroRow}>
                <GradNumber value={Math.round(shown).toLocaleString('en-AU')} size={84} />
                {!!change && <T style={[styles.delta, change < 0 && styles.down]}>{change > 0 ? '+' : ''}{change}%</T>}
              </View>
              {activeDays >= 3 && (
                <View style={{ marginTop: 4, marginHorizontal: -20 }}><GlowLine values={curve} height={96} /></View>
              )}
            </View>

            <Title>Overview</Title>
            {overview.map((o, i) => (
              <View key={o.label} style={[styles.stat, !!i && styles.rule]}>
                <T style={[styles.statLabel, { flex: 1 }]}>{o.label}</T>
                {o.change !== null && <T style={[styles.chg, o.change < 0 && styles.down]}>{o.change > 0 ? '+' : ''}{o.change}%</T>}
                <T style={styles.statValue}>{o.value.toLocaleString('en-AU')}</T>
              </View>
            ))}
            {h && (
              <Pressable accessibilityRole="button" accessibilityLabel="Open commission" onPress={() => router.push('/earnings')} style={({ pressed }) => [styles.stat, styles.rule, pressed && { opacity: 0.6 }]}>
                <View style={{ flex: 1 }}>
                  <T style={styles.statLabel}>Commission</T>
                  <T v="caption" muted>{money(h.earnings.pending).amount} on the way</T>
                </View>
                <T style={styles.statValue}>{money(h.earnings.available).amount}</T>
                <Icon name="chevron.right" size={13} color={colors.muted} />
              </Pressable>
            )}

            {!!posts.length && (
              <>
                <Title action="See all" onAction={() => router.push('/post' as never)}>Your posts</Title>
                <View style={styles.grid}>
                  {posts.map((p, i) => (
                    <Rise key={p.id} index={i}>
                      <PostTile item={p} />
                    </Rise>
                  ))}
                </View>
              </>
            )}

            {c.clicks > 0 && (
              <>
                <Title>From click to sale</Title>
                <Funnel stages={[{ label: 'Clicks', value: c.clicks }, { label: 'Sign-ups', value: c.registrations }, { label: 'Sales', value: c.partners }]} />
              </>
            )}

            {!!live.length && (
              <>
                <Title>Recent activity</Title>
                {live.map((e, i) => {
                  const sold = /commission|partner/.test(e.kind);
                  return (
                    <Rise key={e.ts + e.kind + i} index={i}>
                      <View style={styles.event}>
                        {sold ? (
                          <Ring size={38}><View style={styles.face}><T style={styles.evMark}>$</T></View></Ring>
                        ) : (
                          <View style={styles.evAvatar}><T style={styles.evMark}>{sourceMark(e.text)}</T></View>
                        )}
                        <T v="sub" style={{ flex: 1 }} numberOfLines={2}>
                          <T v="sub" style={styles.strong}>{sold ? 'You made a sale' : 'Someone signed up'}</T>
                          {sold ? '' : e.text.replace(/^Sign-up/, '')}
                          <T v="sub" muted>  {ago(e.ts)}</T>
                        </T>
                        {e.amount && e.kind === 'commission' ? <GradNumber value={money(e.amount).amount} size={18} /> : null}
                      </View>
                    </Rise>
                  );
                })}
              </>
            )}

            {(next || !!board.data?.me.rank) && <Title>Progress</Title>}
            {next && <Meter first label={'Next: ' + next.label} value={`${Math.min(next.have, next.target).toLocaleString('en-AU')} of ${next.target.toLocaleString('en-AU')}`} pct={Math.min(1, next.have / next.target)} />}
            {!!board.data?.me.rank && (
              <Pressable accessibilityRole="button" accessibilityLabel="Open leaderboard" onPress={() => router.push('/leaderboard' as never)} style={({ pressed }) => [styles.stat, next && styles.rule, pressed && { opacity: 0.6 }]}>
                <T style={[styles.statLabel, { flex: 1 }]}>Leaderboard</T>
                <T style={styles.statValue}>#{board.data.me.rank}<T v="sub" muted> of {board.data.me.of}</T></T>
                <Icon name="chevron.right" size={13} color={colors.muted} />
              </Pressable>
            )}
            {workshop && (
              <Pressable accessibilityRole="button" accessibilityLabel="Open workshop" onPress={() => router.push('/workshop')} style={({ pressed }) => [styles.stat, styles.rule, pressed && { opacity: 0.6 }]}>
                <View style={{ flex: 1 }}>
                  <T style={styles.statLabel}>Next workshop</T>
                  <T v="caption" muted numberOfLines={1}>{workshop.display}</T>
                </View>
                <Icon name="chevron.right" size={13} color={colors.muted} />
              </Pressable>
            )}

            <Title action="Manage" onAction={() => router.push('/links')}>Your links</Title>
            {d.by_link.length ? (
              d.by_link.map((l, i) => (
                <Meter key={l.label} first={!i} label={l.label} value={l.registrations.toLocaleString('en-AU')} sub={`${plural(l.clicks, 'click', 'clicks')} · ${plural(l.partners, 'sale', 'sales')}`} pct={l.registrations / most} />
              ))
            ) : (
              <T v="sub" muted style={{ paddingVertical: 14 }}>No sign-ups yet</T>
            )}

            {link && (
              <View style={{ marginTop: 28 }}>
                <GradButton label="Share your link" onPress={() => shareText(link)} onLongPress={() => { haptic.light(); copy(link); }} />
              </View>
            )}
            <View style={{ height: 90 }} />
          </>
        )}
      </Screen>
    </View>
  );
}

const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || 'CA';
// Two-letter mark for where a sign-up came from, taken from its link label.
const sourceMark = (text: string) => {
  const t = text.toLowerCase();
  return t.includes('instagram') ? 'IG' : t.includes('tiktok') ? 'TT' : t.includes('youtube') ? 'YT' : t.includes('facebook') ? 'FB' : t.includes('linkedin') ? 'IN' : 'CA';
};

function Title({ children, action, onAction }: { children: string; action?: string; onAction?: () => void }) {
  return (
    <View style={styles.title}>
      <T style={styles.titleText} accessibilityRole="header">{children}</T>
      {action && <T v="sub" muted onPress={onAction} accessibilityRole="link">{action}</T>}
    </View>
  );
}

const TILE = { gap: 3 };
function PostTile({ item }: { item: KitItem }) {
  const image = item.media_kind === 'image' ? item.media_url : !item.media_url ? item.image_url : null;
  const res = item.results;
  const label = res?.signups ? plural(res.signups, 'sign-up', 'sign-ups') : res?.clicks ? plural(res.clicks, 'click', 'clicks') : item.hot ? 'Working now' : null;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Open ${item.title}${label ? ', ' + label : ''}`} onPress={() => router.push(('/kit/' + item.id) as never)} style={({ pressed }) => [styles.tile, pressed && { opacity: 0.75 }]}>
      {image ? <Image source={{ uri: image }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : <View style={StyleSheet.absoluteFill}><Cover title={item.title} width={TILE_W} height={TILE_H} radius={0} /></View>}
      <Fade />
      {!!res?.sales && <View style={styles.saleTag}><T style={styles.saleText}>{plural(res.sales, 'sale', 'sales')}</T></View>}
      {item.media_kind === 'video' && <T style={styles.reel}>Reel</T>}
      {label && <T style={styles.tileLabel}>{label}</T>}
    </Pressable>
  );
}
// Three across, edge to edge, like a profile grid.
const TILE_W = Math.floor((Dimensions.get('window').width - TILE.gap * 2) / 3), TILE_H = Math.round(TILE_W * 4 / 3);

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  face: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  initials: { fontSize: 16, fontWeight: '500', color: colors.ink },
  name: { fontSize: 17, lineHeight: 22, fontWeight: '600', color: colors.ink },
  liveRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  heroRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 12 },
  delta: { fontSize: 15, fontWeight: '600', color: '#ff8a3d', marginBottom: 18 },
  down: { color: colors.muted },
  title: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginTop: 34, marginBottom: 10 },
  titleText: { fontSize: 19, lineHeight: 24, fontWeight: '600', color: colors.ink, letterSpacing: -0.2 },
  stat: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 15 },
  rule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  statLabel: { fontSize: 16, color: colors.ink },
  statValue: { fontSize: 17, fontWeight: '600', color: colors.ink, fontVariant: ['tabular-nums'] },
  chg: { fontSize: 13, fontWeight: '600', color: '#ff8a3d' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: TILE.gap, marginHorizontal: -20 },
  tile: { width: TILE_W, height: TILE_H, overflow: 'hidden', backgroundColor: colors.card, justifyContent: 'flex-end' },
  tileLabel: { margin: 8, fontSize: 13, fontWeight: '600', color: '#fff', textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 6 },
  reel: { position: 'absolute', top: 8, right: 8, fontSize: 11, fontWeight: '600', color: '#fff' },
  saleTag: { position: 'absolute', top: 8, left: 8, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 6, backgroundColor: '#ff3d77' },
  saleText: { fontSize: 11, fontWeight: '700', color: '#fff' },
  event: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  evAvatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  evMark: { fontSize: 13, fontWeight: '600', color: colors.ink },
  strong: { fontWeight: '600', color: colors.ink },
});
