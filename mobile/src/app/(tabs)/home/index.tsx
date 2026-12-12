import { router, Stack, useFocusEffect } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { useCallback, useState } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { ActivityRow } from '../../../components/activity';
import { Bar, Eyebrow, GlowCard, Mark, Press, Spark, useCountUp } from '../../../components/glow';
import { STEP_ROUTE } from '../../../components/path';
import { reminderRow, useReminders } from '../../../components/reminders';
import { routeFromUrl } from '../../../lib/deeplinks';
import { bareLink } from '../../../lib/format';
import { useApi } from '../../../lib/hooks';
import { setBadge } from '../../../lib/notifications';
import { useSession } from '../../../lib/session';
import type { Home as Dashboard, EarningsFull, Me, Notification, Results } from '../../../lib/types';
import { colors, ContentMenu, haptic, Icon, IconButton, LoadError, money, Screen, shareText, Skeleton, T, useCopy, type IconName } from '../../../ui';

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
  return (
    <Screen onRefresh={refresh} refreshing={home.refreshing}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={styles.top}>
        <Image source={require('../../../../assets/mark.png')} style={{ width: 30, height: 30, borderRadius: 8 }} accessibilityIgnoresInvertColors />
        <T style={styles.word} accessibilityRole="header">Creator Army</T>
        <IconButton name="bell" label={unread ? 'Inbox, ' + unread + ' unread' : 'Inbox'} dot={unread > 0} onPress={() => router.push('/notifications')} />
      </View>
      <LoadError error={home.error ?? me.error ?? inbox.error} updatedAt={home.updatedAt} onRetry={refresh} />
      {h ? (
        <>
          <GlowCard silver style={{ marginTop: 4 }}>
            <Pressable accessibilityRole="button" accessibilityLabel="Open earnings" onPress={() => router.navigate('/earnings')}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Eyebrow dark>{h.greeting_name ? `Hi ${h.greeting_name.split(' ')[0]} · Ready to pay out` : 'Ready to pay out'}</Eyebrow>
                <Mark />
              </View>
              <T style={styles.figure} accessibilityRole="header">{new Intl.NumberFormat('en-AU', { style: 'currency', currency: h.earnings.available.currency, currencyDisplay: 'narrowSymbol' }).format(shown)}</T>
              <T v="sub" style={{ color: 'rgba(0,0,0,0.55)' }}>{money(h.earnings.pending).amount} on the way</T>
              {curve.some((v) => v > 0) && <View style={{ marginTop: 10, marginHorizontal: -20 }}><Spark values={curve} height={56} /></View>}
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 12 }}>
                <Eyebrow dark>Creator Army</Eyebrow>
                {!!m?.display_name && <Eyebrow dark>{m?.display_name}</Eyebrow>}
              </View>
            </Pressable>
          </GlowCard>
          {link && (
            <View style={styles.today}>
              <View style={[styles.thumb, { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.secondary }]}>
                <Icon name="link" size={18} color={colors.ink} />
              </View>
              <View style={{ flex: 1 }}><ContentMenu href={link} text={link} label={bareLink(link)}>
                <View>
                  <T v="caption" muted style={{ fontWeight: '700', letterSpacing: 1 }}>YOUR LINK</T>
                  <T v="sub" numberOfLines={1} ellipsizeMode="middle">{bareLink(link)}</T>
                </View>
              </ContentMenu></View>
              <IconButton name="square.and.arrow.up" label="Share link" onPress={() => shareText(link)} />
              <Press accessibilityRole="button" accessibilityLabel="Copy link" onPress={() => { haptic.light(); copy(link); }} style={styles.copy}>
                <T v="small" style={{ fontWeight: '800', color: colors.onAccent }}>Copy</T>
              </Press>
            </View>
          )}

          {h.post_of_day && (
            <Press accessibilityRole="button" accessibilityLabel={"Today's post, " + h.post_of_day.title} onPress={() => router.push('/kit/' + h.post_of_day!.id)} style={styles.today}>
              {h.post_of_day.image_url ? <Image source={{ uri: h.post_of_day.image_url }} style={[styles.thumb, { width: 44, height: 44 }]} /> : <View style={[styles.thumb, { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.secondary }]}><Icon name="square.and.pencil" size={18} color={colors.ink} /></View>}
              <View style={{ flex: 1 }}>
                <T v="caption" muted style={{ fontWeight: '700', letterSpacing: 1 }}>{"TODAY'S POST"}</T>
                <T v="h2" numberOfLines={1}>{h.post_of_day.title}</T>
              </View>
              <Press accessibilityRole="button" accessibilityLabel="Copy caption" onPress={async () => { haptic.light(); await copy(h.post_of_day!.copy_text); }} style={styles.copy}>
                <T v="small" style={{ fontWeight: '800', color: colors.onAccent }}>Copy</T>
              </Press>
            </Press>
          )}

          {goal && (
            <Press accessibilityRole="button" accessibilityLabel={`Level ${level}. Next: ${goal.label}`} onPress={() => router.push('/leaderboard')} style={styles.level}>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
                <T v="h2">Level {level}</T>
                {h.rank.rank != null && <T v="sub" muted>#{h.rank.rank} of {h.rank.of}</T>}
              </View>
              <View style={styles.track}><Bar pct={Math.min(1, goal.have / goal.target)} /></View>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <T v="small" muted>{goal.label}</T>
                <T v="small" muted>{goal.have}/{goal.target}</T>
              </View>
            </Press>
          )}

          {when && (
            <Press accessibilityRole="button" accessibilityLabel={'Next workshop, ' + h.next_workshop!.label} onPress={() => shareText(link ?? h.next_workshop!.label)} style={styles.ticket}>
              <View style={styles.date}>
                <T v="caption" muted style={{ fontWeight: '800' }}>{when.toLocaleDateString('en-AU', { month: 'short' }).toUpperCase()}</T>
                <T v="title" style={{ lineHeight: 26 }}>{when.getDate()}</T>
              </View>
              <View style={{ flex: 1 }}>
                <T v="h2">{h.next_workshop!.label}</T>
                <T v="small" muted>{when.toLocaleString('en-AU', { weekday: 'long', hour: 'numeric', minute: '2-digit' })}</T>
              </View>
              {days !== null && <View style={styles.badge}><T v="caption" style={{ fontWeight: '700' }}>{days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : `In ${days} days`}</T></View>}
            </Press>
          )}
          {next && (
            <Pressable onPress={() => router.push(STEP_ROUTE[next.key])} accessibilityRole="button" style={({ pressed }) => [styles.next, pressed && { opacity: 0.7 }]}>
              <View style={[styles.date, { backgroundColor: colors.accent }]}><Icon name="arrow.right" size={18} color={colors.onAccent} /></View>
              <View style={{ flex: 1 }}>
                <T v="h2">{next.title}</T>
                <T v="small" muted>Next step</T>
              </View>
              <Icon name="chevron.right" size={13} color={colors.faint} />
            </Pressable>
          )}

          <View style={styles.head}>
            <T v="h2">Activity</T>
            <T v="sub" muted onPress={() => router.push('/notifications')} accessibilityRole="link">See all</T>
          </View>
          {recent.length ? recent.map((n) => <ActivityRow key={n.id} n={n} onPress={() => open(n)} />)
            : <T muted style={{ paddingVertical: 12 }}>Clicks, sign-ups and sales show up here.</T>}
          <View style={{ height: 90 }} />
        </>
      ) : (
        home.loading && <Skeleton lines={5} hero />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  figure: { fontSize: 56, lineHeight: 64, fontWeight: '300', letterSpacing: -2, color: '#0a0a0a', fontVariant: ['tabular-nums'], marginTop: 6 },
  ticket: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 12, marginBottom: 10, borderRadius: 18, borderCurve: 'continuous', backgroundColor: colors.card, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  top: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 14 },
  word: { flex: 1, fontSize: 22, fontWeight: '600', letterSpacing: -0.5, color: colors.ink },
  level: { gap: 10, padding: 16, marginTop: 12, marginBottom: 12, borderRadius: 18, borderCurve: 'continuous', backgroundColor: colors.card, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  track: { height: 8, borderRadius: 4, backgroundColor: colors.secondary, overflow: 'hidden' },
  today: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, marginTop: 16, borderRadius: 18, borderCurve: 'continuous', backgroundColor: colors.card, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  thumb: { width: 52, height: 52, borderRadius: 12 },
  copy: { height: 34, paddingHorizontal: 16, borderRadius: 17, justifyContent: 'center', backgroundColor: colors.accent },
  badge: { paddingHorizontal: 10, height: 26, borderRadius: 13, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' },
  next: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 10, marginBottom: 6 },
  date: { width: 48, height: 48, borderRadius: 12, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' },
  head: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginTop: 22, marginBottom: 4 },
});
