import { router, Stack, useFocusEffect } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { useCallback, useState } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { Cover, Funnel, GradNumber, Pulse, Rise } from '../../../components/flair';
import { Eyebrow, GlowLine, GradButton, useCountUp } from '../../../components/glow';
import { Meter } from '../../../components/meter';
import { ago, plural } from '../../../lib/format';
import { useApi } from '../../../lib/hooks';
import type { Home, Me, Notification, Results as ResultsData } from '../../../lib/types';
import { colors, haptic, Icon, IconButton, LoadError, money, Screen, Segmented, shareText, Skeleton, T, useCopy } from '../../../ui';

type Range = '7' | '30' | '90' | 'all';
const RANGE_WORD: Record<Range, string> = { '7': 'last 7 days', '30': 'last 30 days', '90': 'last 90 days', all: 'all time' };

export default function Results() {
  const [range, setRange] = useState<Range>('30');
  const r = useApi<ResultsData>(`/results?range=${range}`);
  const home = useApi<Home>('/home');
  const me = useApi<Me>('/me');
  const inbox = useApi<{ items: Notification[]; unread: number }>('/notifications?limit=10');
  const board = useApi<{ me: { rank: number | null; of: number | null } }>('/leaderboard?range=30');
  const copy = useCopy();
  const d = r.data, h = home.data, m = me.data, c = d?.current;
  const shown = useCountUp(c?.registrations ?? 0);
  const curve = (d?.daily ?? []).reduce<number[]>((a, x) => [...a, (a.at(-1) ?? 0) + x.registrations], []);
  const prev = d?.previous?.registrations;
  const change = prev && c ? Math.round(((c.registrations - prev) / prev) * 100) : null;
  const unread = inbox.data?.unread ?? h?.unread_notifications ?? 0;
  const link = m?.main_link ?? null;
  const workshop = h?.next_workshop ?? null;
  const next = d?.milestones.find((x) => x.next) ?? null, best = d?.best_creative ?? null;
  const live = (d?.events ?? []).filter((e) => e.kind !== 'click' && e.kind !== 'partner').slice(0, 6);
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
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Screen onRefresh={refresh} refreshing={r.refreshing} transparent>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={styles.top}>
          <T v="h2" style={{ flex: 1 }}>{h?.greeting_name ? `Hi ${h.greeting_name.split(' ')[0]}` : 'Results'}</T>
          <IconButton name="bell" label={unread ? 'Inbox, ' + unread + ' unread' : 'Inbox'} dot={unread > 0} onPress={() => router.push('/notifications')} />
        </View>
        <LoadError error={r.error ?? home.error} updatedAt={r.updatedAt} onRetry={refresh} />
        {!d || !c ? (
          <Skeleton hero lines={5} />
        ) : (
          <>
            <View style={{ marginTop: 28 }} accessible accessibilityLabel={`${c.registrations} sign-ups, ${RANGE_WORD[range]}`}>
              <View style={styles.liveRow}>
                <Pulse />
                <T v="small" muted>Live  ·  Sign-ups, {RANGE_WORD[range]}</T>
              </View>
              <GradNumber value={Math.round(shown).toLocaleString('en-AU')} />
              {!!change && <T v="sub" muted style={{ marginTop: -4 }}>{change > 0 ? '↑' : '↓'} {Math.abs(change)}% on the period before</T>}
              {curve.length > 1 && curve.at(-1)! > 0 && (
                <View style={{ marginTop: 14, marginHorizontal: -20 }}><GlowLine values={curve} height={120} /></View>
              )}
            </View>
            <View style={{ marginTop: 18 }}>
              <Segmented
                options={[{ key: '7', label: '7D' }, { key: '30', label: '30D' }, { key: '90', label: '90D' }, { key: 'all', label: 'All' }]}
                value={range}
                onChange={setRange}
              />
            </View>

            {c.clicks > 0 && (
              <View style={{ marginTop: 34 }}>
                <Eyebrow>From click to sale</Eyebrow>
                <View style={{ marginTop: 14 }}>
                  <Funnel stages={[{ label: 'Clicks', value: c.clicks }, { label: 'Sign-ups', value: c.registrations }, { label: 'Sales', value: c.partners }]} />
                </View>
              </View>
            )}

            {next && (
              <View style={{ marginTop: 22 }}>
                <Meter first label={'Next: ' + next.label} value={`${Math.min(next.have, next.target).toLocaleString('en-AU')} of ${next.target.toLocaleString('en-AU')}`} pct={Math.min(1, next.have / next.target)} />
              </View>
            )}

            {best && (
              <Pressable accessibilityRole="button" accessibilityLabel={'Open your best post, ' + best.title} onPress={() => router.push(('/kit/' + best.id) as never)} style={({ pressed }) => [styles.line, pressed && { opacity: 0.6 }]}>
                {best.image_url ? <Image source={{ uri: best.image_url }} style={styles.thumb} /> : <Cover title={best.title} width={54} height={72} />}
                <View style={{ flex: 1 }}>
                  <T v="caption" muted>Your best post</T>
                  <T v="callout" numberOfLines={1}>{best.title}</T>
                  <T v="caption" muted>{[best.sales && plural(best.sales, 'sale', 'sales'), best.signups && plural(best.signups, 'sign-up', 'sign-ups'), plural(best.clicks, 'click', 'clicks')].filter(Boolean).join(' · ')}</T>
                </View>
                <Icon name="chevron.right" size={14} color={colors.muted} />
              </Pressable>
            )}

            {!!board.data?.me.rank && (
              <Pressable accessibilityRole="button" accessibilityLabel="Open leaderboard" onPress={() => router.push('/leaderboard' as never)} style={({ pressed }) => [styles.line, pressed && { opacity: 0.6 }]}>
                <View style={{ flex: 1 }}>
                  <T v="callout">Leaderboard</T>
                  <T v="caption" muted>Last 30 days</T>
                </View>
                <T style={styles.amount}>#{board.data.me.rank}<T v="sub" muted> of {board.data.me.of}</T></T>
                <Icon name="chevron.right" size={14} color={colors.muted} />
              </Pressable>
            )}
            {h && (
              <Pressable accessibilityRole="button" accessibilityLabel="Open commission" onPress={() => router.push('/earnings')} style={({ pressed }) => [styles.line, board.data?.me.rank ? styles.rule : null, pressed && { opacity: 0.6 }]}>
                <View style={{ flex: 1 }}>
                  <T v="callout">Commission</T>
                  <T v="caption" muted>{money(h.earnings.pending).amount} on the way</T>
                </View>
                <T style={styles.amount}>{money(h.earnings.available).amount}</T>
                <Icon name="chevron.right" size={14} color={colors.muted} />
              </Pressable>
            )}
            {workshop && (
              <Pressable accessibilityRole="button" accessibilityLabel="Open workshop" onPress={() => router.push('/workshop')} style={({ pressed }) => [styles.line, styles.rule, pressed && { opacity: 0.6 }]}>
                <View style={{ flex: 1 }}>
                  <T v="callout">Next workshop</T>
                  <T v="caption" muted>{workshop.display}</T>
                </View>
                <Icon name="chevron.right" size={14} color={colors.muted} />
              </Pressable>
            )}

            <View style={{ marginTop: 26 }}>
              <View style={styles.head}>
                <Eyebrow>Your links</Eyebrow>
                <T v="sub" muted onPress={() => router.push('/links')} accessibilityRole="link">Manage</T>
              </View>
              {d.by_link.length ? (
                d.by_link.map((l, i) => (
                  <Meter key={l.label} first={!i} label={l.label} value={l.registrations.toLocaleString('en-AU')} sub={`${plural(l.clicks, 'click', 'clicks')} · ${plural(l.partners, 'sale', 'sales')}`} pct={l.registrations / most} />
                ))
              ) : (
                <T v="sub" muted style={{ paddingVertical: 14 }}>No sign-ups yet</T>
              )}
            </View>

            {!!live.length && (
              <View style={{ marginTop: 26 }}>
                <Eyebrow>Latest</Eyebrow>
                {live.map((e, i) => (
                  <Rise key={e.ts + e.kind + i} index={i}>
                  <View style={[styles.event, !!i && styles.rule]}>
                    <View style={[styles.dot, /commission|partner/.test(e.kind) && styles.hot]} />
                    <T v="sub" style={{ flex: 1 }} numberOfLines={1}>{e.text}</T>
                    {e.amount && e.kind === 'commission' ? <GradNumber value={money(e.amount).amount} size={20} /> : null}
                    <T v="small" muted>{ago(e.ts)}</T>
                  </View>
                  </Rise>
                ))}
              </View>
            )}

            {link && (
              <View style={{ marginTop: 24 }}>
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

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 16, marginTop: 18 },
  rule: { marginTop: 0, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  amount: { fontSize: 24, lineHeight: 28, fontWeight: '300', letterSpacing: -0.4, color: colors.ink, fontVariant: ['tabular-nums'] },
  head: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  liveRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 2 },
  thumb: { width: 54, height: 72, borderRadius: 12, borderCurve: 'continuous', backgroundColor: colors.card },
  event: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.55)' },
  hot: { backgroundColor: '#ff3d77', shadowColor: '#ff3d77', shadowOpacity: 1, shadowRadius: 6, shadowOffset: { width: 0, height: 0 } },
});
