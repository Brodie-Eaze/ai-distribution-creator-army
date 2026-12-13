import { router, useFocusEffect } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Pressable } from '../../../ui/pressable';
import { ActivityRow } from '../../../components/activity';
import { GlowLine, GradButton, ProgressRing, Story, useCountUp } from '../../../components/glow';
import { STEP_ROUTE } from '../../../components/path';
import { routeFromUrl } from '../../../lib/deeplinks';
import { useApi } from '../../../lib/hooks';
import { setBadge } from '../../../lib/notifications';
import { useSession } from '../../../lib/session';
import type { Home as Dashboard, EarningsFull, Me, Notification, Results } from '../../../lib/types';
import { colors, haptic, Icon, IconButton, LoadError, money, Screen, shareText, Skeleton, T, useCopy } from '../../../ui';

export default function Home() {
  const home = useApi<Dashboard>('/home');
  const me = useApi<Me>('/me');
  const inbox = useApi<{ items: Notification[]; unread: number }>('/notifications?limit=10');
  const earn = useApi<EarningsFull>('/earnings?range=30');
  const res = useApi<Results>('/results?range=all');
  const level = res.data?.milestones.filter((x) => x.done).length ?? 0;
  const goal = res.data?.milestones.find((x) => x.next) ?? res.data?.milestones.find((x) => !x.done);
  const [now] = useState(() => Date.now());
  const { api } = useSession();
  const copy = useCopy();
  const h = home.data, m = me.data;
  const unread = inbox.data?.unread ?? h?.unread_notifications ?? 0;
  const recent = (inbox.data?.items ?? []).slice(0, 5);

  // A new sale gets its moment once, the first time the app is opened after it lands.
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

  const when = h?.next_workshop ? new Date(h.next_workshop.starts_at) : null;
  const next = m?.path.steps.find((s) => !s.done && STEP_ROUTE[s.key]);
  const link = m?.main_link && !m.path.steps.some((s) => s.key === 'rules' && !s.done) ? m.main_link : null;
  const refresh = () => Promise.all([home.refresh(), me.refresh(), inbox.refresh(), earn.refresh(), res.refresh()]);
  const curve = (earn.data?.series ?? []).reduce<number[]>((a, d) => [...a, (a.at(-1) ?? 0) + d.earned], []);
  const shown = useCountUp((h?.earnings.available.cents ?? 0) / 100);
  const days = when ? Math.max(0, Math.ceil((when.getTime() - now) / 86400000)) : null;
  const open = (n: Notification) => {
    if (!n.read_at) void api.post<{ unread: number }>('/notifications/read', { ids: [n.id] }).then((r) => { setBadge(r.unread); inbox.reload(); }).catch(() => {});
    router.push(routeFromUrl(n.deep_link) ?? '/notifications');
  };
  const first = h?.greeting_name?.split(' ')[0] ?? '';
  const initials = (m?.display_name ?? '').split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  const money0 = (c: number) => new Intl.NumberFormat('en-AU', { style: 'currency', currency: h?.earnings.available.currency ?? 'AUD', currencyDisplay: 'narrowSymbol' }).format(c);
  return (
    <Screen onRefresh={refresh} refreshing={home.refreshing} edges={['top']}>
      <View style={styles.top}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Level ${level}, leaderboard`} onPress={() => router.push('/leaderboard')}>
          <ProgressRing pct={goal ? goal.have / goal.target : 1} size={42}>
            <View style={styles.avatar}><T style={{ fontSize: 12, fontWeight: '600' }}>{initials}</T></View>
          </ProgressRing>
        </Pressable>
        <View style={{ flex: 1 }}>
          <T v="small" muted>{first ? `Hi ${first}` : 'Creator Army'}</T>
          <T style={{ fontSize: 14, fontWeight: '600' }}>Level {level}</T>
        </View>
        <IconButton name="bell" label={unread ? 'Inbox, ' + unread + ' unread' : 'Inbox'} dot={unread > 0} onPress={() => router.push('/notifications')} />
      </View>
      <LoadError error={home.error ?? me.error ?? inbox.error} updatedAt={home.updatedAt} onRetry={refresh} />
      {h ? (
        <>
          <Pressable accessibilityRole="button" accessibilityLabel="Open commission" onPress={() => router.push('/earnings')} style={{ marginTop: 36 }}>
            <T style={styles.figure} accessibilityRole="header">{money0(shown)}</T>
            <T v="sub" muted style={{ marginTop: 2 }}>{money(h.earnings.pending).amount} pending</T>
            {curve.some((v) => v > 0) && <View style={{ marginTop: 12, marginHorizontal: -16 }}><GlowLine values={curve} height={104} /></View>}
          </Pressable>

          {link && (
            <View style={{ marginTop: 28 }}>
              <GradButton label="Share your link" icon={<Icon name="square.and.arrow.up" size={17} color="#0a0a0a" />} onPress={() => shareText(link)} onLongPress={() => { haptic.light(); copy(link); }} />
            </View>
          )}

          <View style={styles.stories}>
            {h.post_of_day && (
              <Story label="Post today" fresh onPress={() => router.push('/kit/' + h.post_of_day!.id)}>
                <View style={styles.storyIn}><Icon name="square.and.pencil" size={20} color={colors.ink} /></View>
              </Story>
            )}
            {when && (
              <Story label={days === 0 ? 'Live today' : 'Workshop'} fresh={days !== null && days <= 1} onPress={() => router.push('/workshop')}>
                <View style={styles.storyIn}>
                  <T style={{ fontSize: 10, fontWeight: '700', color: colors.muted }}>{when.toLocaleDateString('en-AU', { month: 'short' }).toUpperCase()}</T>
                  <T style={{ fontSize: 20, fontWeight: '500', lineHeight: 22 }}>{when.getDate()}</T>
                </View>
              </Story>
            )}
            {h.rank.rank != null && (
              <Story label="Your rank" onPress={() => router.push('/leaderboard')}>
                <View style={styles.storyIn}><T style={{ fontSize: 20, fontWeight: '500' }}>#{h.rank.rank}</T></View>
              </Story>
            )}
            {next ? (
              <Story label="Next step" fresh onPress={() => router.push(STEP_ROUTE[next.key] as never)}>
                <View style={styles.storyIn}><Icon name="arrow.right" size={20} color={colors.ink} /></View>
              </Story>
            ) : (
              <Story label="Your links" onPress={() => router.push('/links')}>
                <View style={styles.storyIn}><Icon name="link" size={20} color={colors.ink} /></View>
              </Story>
            )}
          </View>

          {!!recent.length && (
            <>
              <View style={styles.head}>
                <T v="h2">Activity</T>
                <T v="sub" muted onPress={() => router.push('/notifications')} accessibilityRole="link">See all</T>
              </View>
              {recent.map((n) => <ActivityRow key={n.id} n={{ ...n, count: 1 }} unread={!n.read_at} onPress={() => open(n)} />)}
            </>
          )}
          <View style={{ height: 90 }} />
        </>
      ) : (
        home.loading && <Skeleton lines={5} hero />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 4 },
  avatar: { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' },
  figure: { fontSize: 64, lineHeight: 72, fontWeight: '200', letterSpacing: -2.5, color: colors.ink, fontVariant: ['tabular-nums'] },
  stories: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 40 },
  storyIn: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  head: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginTop: 44, marginBottom: 8 },
});
