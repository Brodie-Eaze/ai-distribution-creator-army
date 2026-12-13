import { router, Stack, useFocusEffect } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown, FadeOut } from 'react-native-reanimated';
import { Enter, Press, ProgressRing } from '../../../components/glow';
import { Fade, GlassChip, KitTile, Photo } from '../../../components/kit-ui';
import { kitChip, kitImage, platformLabel, PLATFORMS } from '../../../components/kit';
import { STEP_ROUTE } from '../../../components/path';
import { PillButton, useCopyFlash } from '../../../components/pill';
import { countdownShort, dayLabel, greeting, streakLine, timeLabel, weekLine } from '../../../lib/format';
import { useApi, useNow } from '../../../lib/hooks';
import { useSession } from '../../../lib/session';
import type { Home as Dashboard, KitItem, Me, Notification, Results } from '../../../lib/types';
import { choose, colors, haptic, Icon, IconButton, LoadError, Screen, Skeleton, T, useToast } from '../../../ui';

const FIRST_PLATFORMS = PLATFORMS.filter((p) => !['email', 'other'].includes(p));

export default function Home() {
  const home = useApi<Dashboard>('/home');
  const me = useApi<Me>('/me');
  const inbox = useApi<{ items: Notification[]; unread: number }>('/notifications?limit=10');
  const kit = useApi<{ items: KitItem[] }>('/content/kit');
  const week = useApi<Results>('/results?range=7');
  const res = useApi<Results>('/results?range=all');
  const { api } = useSession();
  const toast = useToast();
  const now = useNow(30000);
  const h = home.data, m = me.data, pick = h?.post_of_day ?? null;
  const unread = inbox.data?.unread ?? h?.unread_notifications ?? 0;
  const level = res.data?.milestones.filter((x) => x.done).length ?? 0;
  const goal = res.data?.milestones.find((x) => x.next) ?? res.data?.milestones.find((x) => !x.done);

  // Celebrate a sale once per notification.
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

  const [copiedCaption, copyCaption] = useCopyFlash(true);
  const [copiedLink, copyLink] = useCopyFlash(false);
  const [postedFor, setPostedFor] = useState<string | null>(null);
  const [plus, setPlus] = useState(0);
  const posted = (!!pick && postedFor === pick.id) || (!!pick && pick.posted_count > 0 && !!h?.posting?.posted_today);

  const send = async (platform: string) => {
    if (!pick) return;
    const extends_ = !h?.posting?.posted_today;
    setPostedFor(pick.id);
    haptic.success();
    if (extends_) setPlus((n) => n + 1);
    try {
      await api.post(`/content/kit/${pick.id}/posted`, { platform });
      home.reload();
      kit.reload();
    } catch {
      setPostedFor(null);
      setPlus(0);
      haptic.error();
      toast('Could not mark it as posted. Try again.');
    }
  };
  const markPosted = () => {
    if (!pick || posted) return;
    if (pick.platform !== 'any') return void send(pick.platform);
    // A piece for any platform needs to know where it went.
    choose('Where did you post it?', FIRST_PLATFORMS.map(platformLabel), (i) => void send(FIRST_PLATFORMS[i]));
  };

  const link = m?.main_link && !m.path.steps.some((s) => s.key === 'rules' && !s.done) ? m.main_link : null;
  const next = m?.path.steps.find((s) => !s.done && STEP_ROUTE[s.key]);
  const refresh = () => Promise.all([home.refresh(), me.refresh(), inbox.refresh(), kit.refresh(), week.refresh(), res.refresh()]);
  const first = h?.greeting_name?.split(' ')[0] ?? '';
  const initials = (m?.display_name ?? '').split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  const more = (kit.data?.items ?? []).filter((k) => !k.banner && k.id !== pick?.id).slice(0, 6);
  const when = h?.next_workshop ? new Date(h.next_workshop.starts_at) : null;
  const streak = streakLine(h?.posting);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Screen onRefresh={refresh} refreshing={home.refreshing} transparent>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={styles.top}>
          <Pressable accessibilityRole="button" accessibilityLabel={`Level ${level}, leaderboard`} onPress={() => router.push('/leaderboard')}>
            <ProgressRing pct={goal ? goal.have / goal.target : 1} size={44}>
              <View style={styles.avatar}><T style={{ fontSize: 14, fontWeight: '600' }}>{initials}</T></View>
            </ProgressRing>
          </Pressable>
          <T accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit style={styles.hello}>{greeting(first)}</T>
          <IconButton name="bell" label={unread ? 'Inbox, ' + unread + ' unread' : 'Inbox'} dot={unread > 0} onPress={() => router.push('/notifications')} />
        </View>
        <LoadError error={home.error ?? me.error ?? inbox.error} updatedAt={home.updatedAt} onRetry={refresh} />
        {h ? (
          <>
            {!!streak && (
              <Enter style={styles.streak}>
                <View style={styles.pdot} />
                <T v="sub" style={{ flex: 1, color: 'rgba(255,255,255,0.85)' }}>{streak}</T>
              </Enter>
            )}

            {next && (
              <Enter i={1}>
                <Press accessibilityRole="button" onPress={() => router.push(STEP_ROUTE[next.key])} style={styles.step}>
                  <View style={{ flex: 1 }}>
                    <T v="caption" muted>Next step</T>
                    <T style={{ fontWeight: '600' }}>{next.title}</T>
                  </View>
                  <Icon name="chevron.right" size={13} color={colors.faint} />
                </Press>
              </Enter>
            )}

            {pick && (
              <>
                <Enter i={1}>
                  <Press accessibilityRole="button" accessibilityLabel={`Today's pick. ${pick.title}`} onPress={() => router.push('/kit/' + pick.id)} style={styles.pick}>
                    <Photo uri={kitImage(pick)} style={StyleSheet.absoluteFill}>
                      <Fade from={0.5} opacity={0.85} />
                      <GlassChip label={kitChip(pick, false)} style={{ position: 'absolute', left: 10, top: 10, height: 24, borderRadius: 12 }} />
                      <View style={styles.pickText}>
                        <T v="caption" style={{ color: 'rgba(255,255,255,0.7)' }}>Today&apos;s pick</T>
                        <T style={styles.pickTitle} numberOfLines={2} maxFontSizeMultiplier={1.2}>{pick.title}</T>
                      </View>
                    </Photo>
                  </Press>
                </Enter>
                <Enter i={2} style={{ marginTop: 12 }}>
                  <PillButton label="Copy caption" doneLabel="Copied" done={copiedCaption} onPress={() => void copyCaption(pick.copy_text)} />
                </Enter>
                <Enter i={3} style={styles.pair}>
                  {link && <PillButton variant="glass" style={{ flex: 1 }} label="Copy my link" doneLabel="Copied" done={copiedLink} onPress={() => void copyLink(link)} />}
                  <PillButton variant="glass" style={{ flex: 1 }} label="Mark as posted" doneLabel="Posted" done={posted} onPress={markPosted} />
                  {plus > 0 && <PlusOne key={plus} />}
                </Enter>
              </>
            )}

            {week.data && (
              <Enter i={4}>
                <T style={styles.week}>
                  {weekLine(week.data.current)}{' '}
                  <T style={{ color: 'rgba(255,255,255,0.5)' }} onPress={() => router.push('/results')} accessibilityRole="link">See results</T>
                </T>
              </Enter>
            )}

            {when && (
              <Enter i={5}>
                <Press accessibilityRole="button" accessibilityLabel={`Next workshop, ${dayLabel(when)}`} onPress={() => router.push('/workshop')} style={styles.ws}>
                  <View style={{ flex: 1 }}>
                    <T style={{ fontWeight: '600' }}>Next workshop</T>
                    <T v="small" style={{ color: 'rgba(255,255,255,0.6)' }}>{dayLabel(when)}, {timeLabel(when)}</T>
                  </View>
                  <Text style={styles.cd} maxFontSizeMultiplier={1.3}>{countdownShort(when, now)}</Text>
                </Press>
              </Enter>
            )}

            {more.length > 0 && (
              <Enter i={6}>
                <View style={styles.head}>
                  <T style={{ fontSize: 20, lineHeight: 25, fontWeight: '600', letterSpacing: -0.2 }} accessibilityRole="header">More from the kit</T>
                  <T v="sub" muted onPress={() => router.navigate('/post')} accessibilityRole="link">See all</T>
                </View>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -16 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}>
                  {more.map((k) => <KitTile key={k.id} item={k} width={132} onPress={() => router.push('/kit/' + k.id)} />)}
                </ScrollView>
              </Enter>
            )}
            <View style={{ height: 24 }} />
          </>
        ) : (
          home.loading && <Skeleton lines={5} hero />
        )}
      </Screen>
    </View>
  );
}

// "+1 day" drifts up beside the buttons for a moment after a post is marked.
function PlusOne() {
  const [on, setOn] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setOn(false), 1300);
    return () => clearTimeout(t);
  }, []);
  if (!on) return null;
  return (
    <Animated.View entering={FadeInDown.springify().damping(14)} exiting={FadeOut.duration(250)} pointerEvents="none" style={styles.plus}>
      <View style={styles.pdot} />
      <T style={{ fontSize: 13, fontWeight: '600' }}>+1 day</T>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' },
  hello: { flex: 1, fontSize: 28, lineHeight: 34, fontWeight: '700', letterSpacing: -0.5, color: colors.ink },
  streak: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 14 },
  pdot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: colors.pink, shadowColor: colors.pink, shadowOpacity: 0.9, shadowRadius: 5, shadowOffset: { width: 0, height: 0 } },
  step: { flexDirection: 'row', alignItems: 'center', minHeight: 56, marginTop: 12, paddingHorizontal: 16, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.08)' },
  pick: { aspectRatio: 1, marginTop: 12, borderRadius: 20, borderCurve: 'continuous', overflow: 'hidden', width: '100%', shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 18, shadowOffset: { width: 0, height: 10 } },
  pickText: { position: 'absolute', left: 16, right: 16, bottom: 16, gap: 2 },
  pickTitle: { fontSize: 22, lineHeight: 27, fontWeight: '700', letterSpacing: -0.2, color: colors.ink },
  pair: { flexDirection: 'row', gap: 10, marginTop: 10 },
  plus: { position: 'absolute', right: 12, top: -8, flexDirection: 'row', alignItems: 'center', gap: 6 },
  week: { marginTop: 24, fontSize: 15, lineHeight: 21, color: 'rgba(255,255,255,0.85)' },
  ws: { flexDirection: 'row', alignItems: 'center', minHeight: 68, marginTop: 16, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 16, backgroundColor: '#141416' },
  cd: { fontSize: 22, fontWeight: '300', letterSpacing: -0.5, color: colors.ink, fontVariant: ['tabular-nums'] },
  head: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginTop: 32, marginBottom: 10 },
});
