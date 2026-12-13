import { router, Stack, useFocusEffect } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown, FadeOut } from 'react-native-reanimated';
import { Enter, Press } from '../../../components/glow';
import { AreaChart } from '../../../components/chart';
import { Avatar, CountdownRow, SectionHead } from '../../../components/home';
import { Fade, GlassChip, KitTile, Photo } from '../../../components/kit-ui';
import { kitChip, kitImage, platformLabel, PLATFORMS } from '../../../components/kit';
import { STEP_ROUTE } from '../../../components/path';
import { PillButton, useCopyFlash } from '../../../components/pill';
import { dayLabel, greeting, plural, resultsLine, streakLine, streakRing, timeLabel, untilLine, workshopWhen } from '../../../lib/format';
import { useApi, useNow } from '../../../lib/hooks';
import { ActivityList } from '../../../components/activity';
import { useSession } from '../../../lib/session';
import type { Home as Dashboard, KitItem, Me, Notification, Results } from '../../../lib/types';
import { choose, colors, haptic, Icon, IconButton, LoadError, Screen, SIDE, Skeleton, T, useToast } from '../../../ui';

const FIRST_PLATFORMS = PLATFORMS.filter((p) => !['email', 'other'].includes(p));

export default function Home() {
  const home = useApi<Dashboard>('/home');
  const me = useApi<Me>('/me');
  const inbox = useApi<{ items: Notification[]; unread: number }>('/notifications?limit=10');
  const kit = useApi<{ items: KitItem[] }>('/content/kit');
  const week = useApi<Results>('/results?range=7');
  const { api } = useSession();
  const toast = useToast();
  const now = useNow(30000);
  const h = home.data, m = me.data, pick = h?.post_of_day ?? null;
  const unread = inbox.data?.unread ?? h?.unread_notifications ?? 0;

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

  const next = m?.path.steps.find((s) => !s.done && STEP_ROUTE[s.key]);
  const refresh = () => Promise.all([home.refresh(), me.refresh(), inbox.refresh(), kit.refresh(), week.refresh()]);
  const first = h?.greeting_name?.split(' ')[0] ?? '';
  const more = (kit.data?.items ?? []).filter((k) => !k.banner && k.id !== pick?.id).slice(0, 6);
  const when = h?.next_workshop ? new Date(h.next_workshop.starts_at) : null;
  const streak = streakLine(h?.posting);
  const wk = week.data;
  const days = useMemo(() => (wk?.daily ?? []).map((x) => ({ label: dayLabel(x.day + 'T12:00:00'), clicks: x.clicks, signups: x.registrations })), [wk]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Screen tab onRefresh={refresh} refreshing={home.refreshing} transparent>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={styles.top}>
          <View style={{ flex: 1 }}>
            <T accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit style={styles.hello}>{greeting(first)}</T>
          </View>
          <IconButton name="bell" label={unread ? 'Inbox, ' + unread + ' unread' : 'Inbox'} dot={unread > 0} onPress={() => router.push('/notifications')} />
          <Press accessibilityRole="button" accessibilityLabel={`Your profile. ${h?.posting?.streak ?? 0} day streak`} onPress={() => { haptic.light(); router.navigate('/me'); }} hitSlop={6}>
            <Avatar uri={m?.photo_url} size={44} ring={streakRing(h?.posting)} />
          </Press>
        </View>
        {!!streak && h && <T v="small" muted style={styles.streak} maxFontSizeMultiplier={1.2}>{streak}</T>}
        <LoadError error={home.error ?? me.error ?? inbox.error} updatedAt={home.updatedAt} onRetry={refresh} />
        {h ? (
          <>
            {next && (
              <Enter i={1}>
                <Press accessibilityRole="button" onPress={() => { haptic.light(); router.push(STEP_ROUTE[next.key]); }} style={styles.step}>
                  <View style={{ flex: 1 }}>
                    <T v="caption" color={colors.pink} style={{ fontWeight: '700' }}>Next step</T>
                    <T style={{ fontWeight: '600' }}>{next.title}</T>
                  </View>
                  <Icon name="chevron.right" size={13} color={colors.faint} />
                </Press>
              </Enter>
            )}

            {pick && (
              <Enter i={1}>
                <Press accessibilityRole="button" accessibilityLabel={`Today's pick. ${pick.title}`} onPress={() => { haptic.light(); router.push('/kit/' + pick.id); }} style={styles.pick}>
                  <Photo uri={kitImage(pick)} style={StyleSheet.absoluteFill}>
                    <Fade from={0.3} opacity={0.96} />
                    <GlassChip label={kitChip(pick, false)} style={{ position: 'absolute', left: 16, top: 16, height: 26, borderRadius: 13 }} />
                    <View style={styles.pickBottom}>
                      <T v="caption" maxFontSizeMultiplier={1.2} style={{ color: 'rgba(255,255,255,0.7)' }}>Today&apos;s pick</T>
                      <T style={styles.pickTitle} numberOfLines={2} maxFontSizeMultiplier={1.2}>{pick.title}</T>
                      <View style={styles.actions}>
                        <PillButton style={{ flex: 1.4 }} label="Copy caption" doneLabel="Copied" done={copiedCaption} onPress={() => void copyCaption(pick.copy_text)} />
                        <PillButton style={{ flex: 1 }} variant="glass" label="Mark posted" doneLabel="Posted" done={posted} onPress={markPosted} />
                      </View>
                    </View>
                    {plus > 0 && <PlusOne key={plus} />}
                  </Photo>
                </Press>
              </Enter>
            )}

            {wk && (
              <Enter i={3}>
                <Press accessibilityRole="button" accessibilityLabel={`This week. ${resultsLine(wk.current)}. See results`} onPress={() => { haptic.light(); router.push('/results'); }} style={styles.week}>
                  <View style={styles.weekHead}>
                    <T v="caption" muted>This week</T>
                    <Icon name="chevron.right" size={13} color={colors.faint} />
                  </View>
                  <View style={styles.figRow}>
                    <Text style={styles.fig} maxFontSizeMultiplier={1.2}>{wk.current.clicks.toLocaleString('en-AU')}</Text>
                    <T muted style={{ marginBottom: 10 }}>{wk.current.clicks === 1 ? 'click' : 'clicks'}</T>
                  </View>
                  <T style={{ color: 'rgba(255,255,255,0.75)' }} numberOfLines={1} adjustsFontSizeToFit>{`${plural(wk.current.registrations, 'sign-up', 'sign-ups')} · ${plural(wk.current.partners, 'new partner', 'new partners')}`}</T>
                </Press>
                {wk.current.clicks > 0 && days.length > 1 && (
                  <View style={{ marginHorizontal: -SIDE, marginTop: 8 }}>
                    <AreaChart days={days} height={110} />
                  </View>
                )}
              </Enter>
            )}

            {when && (
              <Enter i={4} style={{ marginTop: 20 }}>
                <CountdownRow
                  title="Next workshop"
                  line={`${dayLabel(when)}, ${timeLabel(when)}`}
                  chip={untilLine(when, now)}
                  label={`Next workshop, ${workshopWhen(when, now)}`}
                  onPress={() => { haptic.light(); router.push('/workshop'); }}
                />
              </Enter>
            )}

            {!!wk?.events.length && (
              <Enter i={5}>
                <SectionHead title="Activity" action="See all" onAction={() => router.push('/results')} />
                <ActivityList events={wk.events} limit={3} now={now} />
              </Enter>
            )}

            {more.length > 0 && (
              <Enter i={6}>
                <SectionHead title="More from the kit" action="See all" onAction={() => router.navigate('/post')} />
                <ScrollView horizontal showsHorizontalScrollIndicator={false} decelerationRate="fast" snapToInterval={168} style={{ marginHorizontal: -SIDE }} contentContainerStyle={{ gap: 12, paddingHorizontal: SIDE }}>
                  {more.map((k) => <KitTile key={k.id} item={k} width={156} onPress={() => { haptic.light(); router.push('/kit/' + k.id); }} />)}
                </ScrollView>
              </Enter>
            )}
          </>
        ) : (
          home.loading && <Skeleton lines={3} hero />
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
  top: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 56 },
  streak: { marginTop: -2, marginBottom: 16 },
  hello: { fontSize: 28, lineHeight: 34, fontWeight: '700', letterSpacing: -0.5, color: colors.ink },
  pdot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: colors.pink, shadowColor: colors.pink, shadowOpacity: 0.9, shadowRadius: 5, shadowOffset: { width: 0, height: 0 } },
  step: { flexDirection: 'row', alignItems: 'center', minHeight: 56, marginBottom: 16, paddingHorizontal: 16, borderRadius: 16, borderCurve: 'continuous', backgroundColor: colors.pinkSoft },
  pick: { aspectRatio: 0.8, borderRadius: 28, borderCurve: 'continuous', overflow: 'hidden', width: '100%', backgroundColor: colors.card },
  pickBottom: { position: 'absolute', left: 16, right: 16, bottom: 16, gap: 2 },
  pickTitle: { fontSize: 26, lineHeight: 31, fontWeight: '700', letterSpacing: -0.4, color: colors.ink },
  actions: { flexDirection: 'row', gap: 8, marginTop: 14 },
  plus: { position: 'absolute', right: 20, bottom: 86, flexDirection: 'row', alignItems: 'center', gap: 6 },
  week: { marginTop: 32 },
  weekHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  figRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  fig: { fontSize: 64, lineHeight: 72, fontWeight: '300', letterSpacing: -2.5, color: colors.ink, fontVariant: ['tabular-nums'] },
});
