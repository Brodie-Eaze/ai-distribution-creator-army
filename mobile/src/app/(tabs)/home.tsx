import { router, useFocusEffect } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { useCallback, useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { STEP_ROUTE, STEP_ACTION } from '../../components/path';
import { bareLink } from '../../lib/format';
import { useApi } from '../../lib/hooks';
import { setBadge } from '../../lib/notifications';
import { useSession } from '../../lib/session';
import type { Home as HomeData, Me, Notification } from '../../lib/types';
import { Button, colors, Figure, font, HeroCard, Icon, LoadError, money, Row, Screen, shareText, Skel, space, T, useCopy, useLate } from '../../ui';

/** Opens the sale celebration once per unread sale notification (the "next app open after a sale" rule). */
function useSaleCelebration() {
  const { api } = useSession();
  useFocusEffect(
    useCallback(() => {
      let live = true;
      api
        .get<{ items: Notification[] }>('/notifications?limit=10')
        .then(async (r) => {
          const sale = r.items.find((n) => n.key === 'sale' && !n.read_at);
          if (!sale || !live) return;
          if ((await SecureStore.getItemAsync('celebrated_sale').catch(() => null)) === sale.id) return;
          await SecureStore.setItemAsync('celebrated_sale', sale.id).catch(() => {});
          if (live) router.push('/celebrate');
        })
        .catch(() => {});
      return () => void (live = false);
    }, [api]),
  );
}

export function Segs({ n, of = 5 }: { n: number; of?: number }) {
  return (
    <View style={{ flexDirection: 'row', gap: 4 }} accessible accessibilityLabel={`${n} of ${of} done`}>
      {Array.from({ length: of }, (_, i) => (
        <View key={i} style={{ width: 17, height: 4, borderRadius: 2, backgroundColor: i < n ? colors.accent : colors.secondary }} />
      ))}
    </View>
  );
}

function StepTile({ n, state }: { n: number; state: 'next' | 'done' | 'todo' }) {
  return (
    <View style={[styles.stile, state === 'next' && { backgroundColor: colors.accent, borderColor: 'transparent' }]}>
      {state === 'done' ? <Icon name="check" size={20} /> : <T v="row" color={state === 'next' ? '#fff' : colors.muted}>{n}</T>}
    </View>
  );
}

function Path({ me }: { me: Me }) {
  const steps = me.path.steps;
  const next = steps.find((s) => !s.done);
  return (
    <View style={{ marginTop: space.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <T v="h2" accessibilityRole="header">Your path</T>
        <Segs n={me.path.done} of={me.path.of} />
      </View>
      {next && (
        <HeroCard style={{ marginTop: 14, padding: 20 }} onPress={() => router.push(STEP_ROUTE[next.key] as never)} label={`Up next. ${next.title}`}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <StepTile n={steps.indexOf(next) + 1} state="next" />
            <T v="small" muted style={{ fontSize: 15 }}>Up next</T>
          </View>
          <T style={{ marginTop: 16, fontFamily: font.semibold, fontSize: 22, lineHeight: 28, letterSpacing: -0.33 }}>{next.title}</T>
        </HeroCard>
      )}
      <View style={{ marginTop: 8 }}>
        {steps
          .filter((s) => s !== next)
          .map((s, i) => (
            <Row
              key={s.key}
              first={i === 0}
              leading={<StepTile n={steps.indexOf(s) + 1} state={s.done ? 'done' : 'todo'} />}
              title={s.title}
              titleColor={s.done ? colors.muted : undefined}
              right={s.done ? <T v="small" muted style={{ fontSize: 15 }}>Done</T> : undefined}
              onPress={s.done ? undefined : () => router.push(STEP_ROUTE[s.key] as never)}
              chevron={false}
            />
          ))}
      </View>
    </View>
  );
}

function Loading() {
  const late = useLate();
  if (!late) return null;
  return (
    <>
      <View style={[styles.heroBox, { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.hairline, borderRadius: 12, justifyContent: 'flex-end', padding: 20 }]}>
        <Skel w={120} h={14} />
        <Skel w={190} h={40} style={{ marginTop: 10 }} />
        <Skel w={140} h={16} style={{ marginTop: 10 }} />
      </View>
      <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center', marginTop: 30 }}>
        <Skel w={22} h={22} r={6} />
        <Skel w={180} h={14} />
      </View>
    </>
  );
}

export default function Home() {
  const home = useApi<HomeData>('/home');
  const me = useApi<Me>('/me');
  const copy = useCopy();
  const h = home.data;
  const m = me.data;
  useSaleCelebration();

  useEffect(() => {
    if (h) setBadge(h.unread_notifications);
  }, [h?.unread_notifications]); // eslint-disable-line react-hooks/exhaustive-deps

  const refresh = () => {
    home.refresh();
    me.reload();
  };
  // Required steps only; the optional notifications step never holds back the money Home.
  const onPath = !!m && m.path.steps.some((s) => !s.done && !s.optional);
  const next = m?.path.steps.find((s) => !s.done);
  const ready = h && m;

  const footer = !ready ? (
    <LateButton />
  ) : onPath && next ? (
    <Button variant="primary" label={STEP_ACTION[next.key] ?? 'Continue'} onPress={() => router.push(STEP_ROUTE[next.key] as never)} />
  ) : (
    <Button variant="primary" icon="share" label="Share my link" onPress={() => shareText(m.main_link)} />
  );

  return (
    <Screen title="Home" bell={h?.unread_notifications ?? 0} onRefresh={refresh} refreshing={home.refreshing} footer={footer}>
      <LoadError error={home.error ?? me.error} updatedAt={home.updatedAt} onRetry={refresh} />
      {!ready ? (
        <Loading />
      ) : onPath ? (
        <Path me={m} />
      ) : (
        <>
          <HeroCard cloud style={styles.heroBox} onPress={() => router.navigate('/earnings')} label={`Available to pay out, ${money(h.earnings.available).amount}. ${money(h.earnings.pending).amount} on the way. Opens Earnings.`}>
            <View style={{ position: 'absolute', left: 20, right: 20, bottom: 22 }}>
              <T v="label" style={{ fontSize: 15, lineHeight: 20 }}>Available to pay out</T>
              <Figure m={h.earnings.available} style={{ marginTop: 6 }} />
              <T muted style={{ marginTop: 8, fontSize: 16, lineHeight: 22 }}>
                <T style={{ fontFamily: font.medium, fontSize: 16 }}>{money(h.earnings.pending).amount}</T> on the way
              </T>
            </View>
          </HeroCard>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Your link, ${bareLink(m.main_link)}. Tap to copy.`}
            onPress={() => copy(m.main_link, 'Link copied')}
            style={({ pressed }) => [styles.link, pressed && { opacity: 0.6 }]}
          >
            <View style={{ width: 28, alignItems: 'center' }}>
              <Icon name="link" size={22} color={colors.t69} />
            </View>
            <T v="row" numberOfLines={1} style={{ flex: 1, fontSize: 17 }}>{bareLink(m.main_link)}</T>
            <Icon name="copy" size={22} color={colors.muted} />
          </Pressable>
        </>
      )}
    </Screen>
  );
}

// The 52pt button skeleton, shown only once loading takes longer than 300ms.
function LateButton() {
  const late = useLate();
  return late ? <Skel w="100%" h={52} r={10} /> : <View style={{ height: 52 }} />;
}

const styles = StyleSheet.create({
  heroBox: { height: 356, marginTop: 8 },
  link: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, marginTop: 18 },
  stile: { width: 32, height: 32, borderRadius: 8, borderWidth: 1, borderColor: colors.hairline, backgroundColor: colors.raised, alignItems: 'center', justifyContent: 'center' },
});
