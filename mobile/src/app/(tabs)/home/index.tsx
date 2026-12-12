import { router, Stack, useFocusEffect } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityRow } from '../../../components/activity';
import { Aurora, GlowLine, GradButton, ProgressRing, Story, useCountUp } from '../../../components/glow';
import { STEP_ROUTE } from '../../../components/path';
import { reminderRow, useReminders } from '../../../components/reminders';
import { routeFromUrl } from '../../../lib/deeplinks';
import { bareLink } from '../../../lib/format';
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
  const { due, read } = useReminders();
  const { api } = useSession();
  const copy = useCopy();
  const h = home.data, m = me.data;
  const unread = (inbox.data?.unread ?? h?.unread_notifications ?? 0) + due.filter((r) => !r.read).length;
  const recent = [...due.map((r) => reminderRow(r, 'Your copied post')), ...(inbox.data?.items ?? [])]
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, 5);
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
    if (!n.read_at) {
      if (n.id.startsWith('copy-')) read(n.id.slice(5));
      else void api.post<{ unread: number }>('/notifications/read', { ids: [n.id] }).then((r) => { setBadge(r.unread); inbox.reload(); }).catch(() => {});
    }
    router.push(routeFromUrl(n.deep_link) ?? '/notifications');
  };
  const first = h?.greeting_name?.split(' ')[0] ?? '';
  const initials = (m?.display_name ?? '').split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  const money0 = (c: number) => new Intl.NumberFormat('en-AU', { style: 'currency', currency: h?.earnings.available.currency ?? 'AUD', currencyDisplay: 'narrowSymbol' }).format(c);
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Aurora height={520} />
      <Screen onRefresh={refresh} refreshing={home.refreshing} transparent>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={styles.top}>
          <Pressable accessibilityRole="button" accessibilityLabel={`Level ${level}, leaderboard`} onPress={() => router.push('/leaderboard')}>
            <ProgressRing pct={goal ? goal.have / goal.target : 1} size={42}>
              <View style={styles.avatar}><T style={{ fontSize: 13, fontWeight: '600' }}>{initials}</T></View>
            </ProgressRing>
          </Pressable>
          <View style={{ flex: 1 }}>
            <T v="small" muted>{first ? `Hi ${first}` : 'Creator Army'}</T>
            <T style={{ fontSize: 15, fontWeight: '600' }}>Level {level}{h?.rank.rank != null ? `  ·  #${h.rank.rank}` : ''}</T>
          </View>
          <IconButton name="bell" label={unread ? 'Inbox, ' + unread + ' unread' : 'Inbox'} dot={unread > 0} onPress={() => router.push('/notifications')} />
        </View>
        <LoadError error={home.error ?? me.error ?? inbox.error} updatedAt={home.updatedAt} onRetry={refresh} />
        {h ? (
          <>
            <Pressable accessibilityRole="button" accessibilityLabel="Open earnings" onPress={() => router.navigate('/earnings')} style={{ marginTop: 28 }}>
              <T style={styles.figure} accessibilityRole="header">{money0(shown)}</T>
              <T v="sub" muted style={{ marginTop: 2 }}>{money(h.earnings.pending).amount} on the way</T>
              {curve.some((v) => v > 0) && <View style={{ marginTop: 18, marginHorizontal: -20 }}><GlowLine values={curve} height={130} /></View>}
            </Pressable>

            {link && (
              <View style={{ marginTop: 18 }}>
                <GradButton label="Share your link" icon={<Icon name="square.and.arrow.up" size={17} color="#0a0a0a" />} onPress={() => shareText(link)} onLongPress={() => { haptic.light(); copy(link); }} />
                <T v="caption" muted style={{ textAlign: 'center', marginTop: 10 }} onPress={() => { haptic.light(); copy(link); }}>{bareLink(link)}</T>
              </View>
            )}

            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20, marginTop: 26 }} contentContainerStyle={{ paddingHorizontal: 14, gap: 2 }}>
              {h.post_of_day && (
                <Story label="Today" fresh onPress={() => router.push('/kit/' + h.post_of_day!.id)}>
                  <View style={styles.storyIn}><Icon name="square.and.pencil" size={22} color={colors.ink} /></View>
                </Story>
              )}
              {when && (
                <Story label={days === 0 ? 'Live today' : `${days}d`} fresh={days !== null && days <= 1} onPress={() => shareText(link ?? h.next_workshop!.label)}>
                  <View style={styles.storyIn}>
                    <T style={{ fontSize: 9, fontWeight: '700', color: colors.muted }}>{when.toLocaleDateString('en-AU', { month: 'short' }).toUpperCase()}</T>
                    <T style={{ fontSize: 20, fontWeight: '600', lineHeight: 22 }}>{when.getDate()}</T>
                  </View>
                </Story>
              )}
              {h.rank.rank != null && (
                <Story label="Ranks" onPress={() => router.push('/leaderboard')}>
                  <View style={styles.storyIn}><T style={{ fontSize: 18, fontWeight: '600' }}>#{h.rank.rank}</T></View>
                </Story>
              )}
              {next && (
                <Story label="Next step" fresh onPress={() => router.push(STEP_ROUTE[next.key])}>
                  <View style={styles.storyIn}><Icon name="arrow.right" size={20} color={colors.ink} /></View>
                </Story>
              )}
              <Story label="Learn" onPress={() => router.push('/training')}>
                <View style={styles.storyIn}><Icon name="play.fill" size={18} color={colors.ink} /></View>
              </Story>
            </ScrollView>

            <View style={styles.head}>
              <T v="h2">Activity</T>
              <T v="sub" muted onPress={() => router.push('/notifications')} accessibilityRole="link">See all</T>
            </View>
            {recent.map((n) => <ActivityRow key={n.id} n={n} onPress={() => open(n)} />)}
            <View style={{ height: 90 }} />
          </>
        ) : (
          home.loading && <Skeleton lines={5} hero />
        )}
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' },
  figure: { fontSize: 64, lineHeight: 72, fontWeight: '200', letterSpacing: -2.5, color: colors.ink, fontVariant: ['tabular-nums'] },
  storyIn: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  head: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginTop: 26, marginBottom: 4 },
});
