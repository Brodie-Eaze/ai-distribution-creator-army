import { router, Stack, useFocusEffect } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Eyebrow, GlowLine, GradButton, useCountUp } from '../../../components/glow';
import { Meter } from '../../../components/meter';
import { plural } from '../../../lib/format';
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
  const copy = useCopy();
  const d = r.data, h = home.data, m = me.data, c = d?.current;
  const shown = useCountUp(c?.registrations ?? 0);
  const curve = (d?.daily ?? []).reduce<number[]>((a, x) => [...a, (a.at(-1) ?? 0) + x.registrations], []);
  const prev = d?.previous?.registrations;
  const change = prev && c ? Math.round(((c.registrations - prev) / prev) * 100) : null;
  const unread = inbox.data?.unread ?? h?.unread_notifications ?? 0;
  const link = m?.main_link ?? null;
  const workshop = h?.next_workshop ?? null;
  const refresh = () => Promise.all([r.refresh(), home.refresh(), me.refresh(), inbox.refresh()]);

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
            <View style={{ marginTop: 28 }}>
              <T v="small" muted>Sign-ups · {RANGE_WORD[range]}</T>
              <T style={styles.figure} accessibilityRole="header">{Math.round(shown).toLocaleString('en-AU')}</T>
              <T v="sub" muted>
                {plural(c.partners, 'sale', 'sales')} · {plural(c.clicks, 'click', 'clicks')}
                {change ? `  ·  ${change > 0 ? '↑' : '↓'} ${Math.abs(change)}% on before` : ''}
              </T>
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

            {h && (
              <Pressable accessibilityRole="button" accessibilityLabel="Open commission" onPress={() => router.push('/earnings')} style={({ pressed }) => [styles.line, pressed && { opacity: 0.6 }]}>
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

            {link && (
              <View style={{ marginTop: 24 }}>
                <GradButton label="Share your link" icon={<Icon name="square.and.arrow.up" size={17} color="#0a0a0a" />} onPress={() => shareText(link)} onLongPress={() => { haptic.light(); copy(link); }} />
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
  figure: { fontSize: 64, lineHeight: 72, fontWeight: '200', letterSpacing: -2.5, color: colors.ink, fontVariant: ['tabular-nums'] },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 16, marginTop: 18 },
  rule: { marginTop: 0, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  amount: { fontSize: 24, lineHeight: 28, fontWeight: '300', letterSpacing: -0.4, color: colors.ink, fontVariant: ['tabular-nums'] },
  head: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
});
