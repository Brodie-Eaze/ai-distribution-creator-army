import { router, Stack, useFocusEffect } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { useCallback, useMemo, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { Text } from '../../../ui/type';
import { Enter, Press } from '../../../components/glow';
import { AreaChart } from '../../../components/chart';
import { Avatar, CountdownRow, SectionHead } from '../../../components/home';
import { Fade, GlassChip, KitGrid, Photo, PlayMark } from '../../../components/kit-ui';
import { kitChip, kitImage, nextUp, platformLabel, PLATFORMS } from '../../../components/kit';
import { STEP_ROUTE } from '../../../components/path';
import { PillButton, useCopyFlash } from '../../../components/pill';
import { dayLabel, greeting, plural, resultsLine, timeLabel, untilLine, workshopWhen } from '../../../lib/format';
import { useApi, useNow } from '../../../lib/hooks';
import { inGroup } from '../../../lib/posts';
import { ActivityList } from '../../../components/activity';
import { useSession } from '../../../lib/session';
import type { Home as Dashboard, KitItem, Me, Mine, Notification, Results } from '../../../lib/types';
import { choose, colors, haptic, Icon, IconButton, LoadError, Screen, SIDE, Skeleton, T, useToast } from '../../../ui';

const FIRST_PLATFORMS = PLATFORMS.filter((p) => !['email', 'other'].includes(p));

export default function Home() {
  const home = useApi<Dashboard>('/home');
  const me = useApi<Me>('/me');
  const inbox = useApi<{ items: Notification[]; unread: number }>('/notifications?limit=10');
  const kit = useApi<{ items: KitItem[] }>('/content/kit');
  const week = useApi<Results>('/results?range=7');
  const mine = useApi<Mine>('/content/mine');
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
  const [copiedLink, copyLink] = useCopyFlash(true);
  const [postedFor, setPostedFor] = useState<string | null>(null);
  const posted = (!!pick && postedFor === pick.id) || (!!pick && pick.posted_count > 0 && !!h?.posting?.posted_today);

  const send = async (platform: string) => {
    if (!pick) return;
    setPostedFor(pick.id);
    haptic.success();
    try {
      await api.post(`/content/kit/${pick.id}/posted`, { platform });
      home.reload();
      kit.reload();
    } catch {
      setPostedFor(null);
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
  const todo = mine.data ? inGroup(mine.data.plan, 'todo').concat(inGroup(mine.data.plan, 'approved')) : [];
  const refresh = () => Promise.all([home.refresh(), me.refresh(), inbox.refresh(), kit.refresh(), week.refresh(), mine.refresh()]);
  const first = h?.greeting_name?.split(' ')[0] ?? '';
  const more = nextUp(kit.data?.items ?? [], pick?.id), width = useWindowDimensions().width;
  const when = h?.next_workshop ? new Date(h.next_workshop.starts_at) : null;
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
          <Press accessibilityRole="button" accessibilityLabel="Your profile" onPress={() => { haptic.light(); router.push('/profile'); }} hitSlop={6}>
            <Avatar uri={m?.photo_url} size={36} />
          </Press>
        </View>
        <LoadError error={home.error ?? me.error ?? inbox.error} updatedAt={home.updatedAt} onRetry={refresh} />
        {h ? (
          <>
            {next && (
              <Enter i={1}>
                <Press accessibilityRole="button" onPress={() => { haptic.light(); router.push(STEP_ROUTE[next.key]); }} style={styles.step}>
                  <View style={{ flex: 1 }}>
                    <T v="caption" color={colors.pink}>Next step</T>
                    <T>{next.title}</T>
                  </View>
                  <Icon name="chevron.right" size={13} color={colors.faint} />
                </Press>
              </Enter>
            )}

            {!!m?.main_link && (
              <View style={styles.link}>
                <T numberOfLines={1} style={{ flex: 1 }}>{m.main_link.replace(/^https?:\/\/[^/]+/, '')}</T>
                <PillButton variant="glass" label="Copy my link" doneLabel="Copied" done={copiedLink} onPress={() => void copyLink(m.main_link!)} />
              </View>
            )}

            {pick && (
              // Still from the first frame: a cover that moves reads as a video playing.
              <View>
                <Press accessibilityRole="button" accessibilityLabel={`Today's pick. ${pick.title}. ${kitChip(pick)}`} onPress={() => { haptic.light(); router.push('/kit/' + pick.id); }} style={styles.pick}>
                  <Photo uri={kitImage(pick)} missing={pick.media_kind === 'video' && <View pointerEvents="none" style={{ height: '62%' }}><PlayMark size={56} /></View>} style={StyleSheet.absoluteFill}>
                    <Fade from={0.3} opacity={0.96} />
                    <GlassChip label={kitChip(pick, false)} style={{ position: 'absolute', left: 16, top: 16, height: 26, borderRadius: 13 }} />
                    <View style={styles.pickBottom}>
                      <T v="caption" maxFontSizeMultiplier={1.2} style={{ color: 'rgba(255,255,255,0.7)' }}>Today&apos;s pick</T>
                      <T style={styles.pickTitle} numberOfLines={1} maxFontSizeMultiplier={1.2}>{pick.title}</T>
                      <View style={styles.actions}>
                        <PillButton style={{ flex: 1 }} label="Copy caption" doneLabel="Copied" done={copiedCaption} onPress={() => void copyCaption(pick.copy_text)} />
                        <PillButton style={{ flex: 1 }} variant="glass" label="Mark posted" doneLabel="Posted" done={posted} onPress={markPosted} />
                      </View>
                    </View>
                  </Photo>
                </Press>
              </View>
            )}

            {(todo.length > 0 || !!mine.data?.kit) && (
              <Enter i={2} style={styles.mine}>
                {todo.length > 0 && (
                  <Press accessibilityRole="button" accessibilityLabel={`${plural(todo.length, 'post needs you', 'posts need you')}`} onPress={() => { haptic.light(); if (todo.length === 1) router.push(`/plan/${todo[0].id}`); else router.push('/plan'); }} style={styles.mineRow}>
                    <T style={styles.mineText}>{plural(todo.length, 'post needs you', 'posts need you')}</T>
                    <Icon name="chevron.right" size={13} color={colors.faint} />
                  </Press>
                )}
                {!!mine.data?.kit && (
                  <Press accessibilityRole="button" accessibilityLabel="For you" onPress={() => { haptic.light(); router.push('/for-you'); }} style={[styles.mineRow, todo.length > 0 && styles.mineLine]}>
                    <T style={styles.mineText}>For you</T>
                    <Icon name="chevron.right" size={13} color={colors.faint} />
                  </Press>
                )}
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
                <SectionHead title="More from the kit" action="See all" onAction={() => router.push('/kit')} />
                <KitGrid items={more} width={width} onOpen={(id) => { haptic.light(); router.push('/kit/' + id); }} />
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

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 56 },
  hello: { fontSize: 22, lineHeight: 28, color: colors.ink },
  link: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 10, paddingLeft: 14, paddingRight: 8, paddingVertical: 8, borderRadius: 14, borderCurve: 'continuous', backgroundColor: 'rgba(255,255,255,0.07)' },
  step: { flexDirection: 'row', alignItems: 'center', minHeight: 56, marginBottom: 10, paddingHorizontal: 14, borderRadius: 14, borderCurve: 'continuous', backgroundColor: colors.pinkSoft },
  pick: { aspectRatio: 0.8, borderRadius: 14, borderCurve: 'continuous', overflow: 'hidden', width: '100%', backgroundColor: colors.card },
  pickBottom: { position: 'absolute', left: 14, right: 14, bottom: 14, gap: 2 },
  pickTitle: { fontSize: 14, lineHeight: 20, color: colors.ink },
  actions: { flexDirection: 'row', gap: 8, marginTop: 10 },
  mine: { marginTop: 10, paddingHorizontal: 14, borderRadius: 14, borderCurve: 'continuous', backgroundColor: colors.charcoal },
  mineRow: { flexDirection: 'row', alignItems: 'center', minHeight: 48 },
  mineLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.14)' },
  mineText: { flex: 1, fontSize: 14, lineHeight: 20 },
  week: { marginTop: 32 },
  weekHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  figRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  fig: { fontSize: 34, lineHeight: 40, color: colors.ink, fontVariant: ['tabular-nums'] },
});
