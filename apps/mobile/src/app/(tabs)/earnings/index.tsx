import { router, useLocalSearchParams } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { Enter, Press, useCountUp } from '../../../components/glow';
import { PillButton } from '../../../components/pill';
import { VTimeline } from '../../../components/timeline';
import { firstKey, holdLine, pendingSteps, phaseOf, readySteps, requestFromLine, untilDate } from '../../../lib/earnings';
import { dayLabel, plural, readyLine } from '../../../lib/format';
import { useApi } from '../../../lib/hooks';
import type { EarningsFull, Home, Me, Results } from '../../../lib/types';
import { colors, Icon, LoadError, money, Screen, Segmented, Skeleton, T } from '../../../ui';

const segments = ['Pending', 'Ready', 'Paid'] as const;
type Segment = (typeof segments)[number];
const segmentOf = (state: string): Segment => (/^paid/i.test(state) ? 'Paid' : /^(available|ready)/i.test(state) ? 'Ready' : 'Pending');

export default function Earnings() {
  const { segment: requested } = useLocalSearchParams<{ segment?: Segment }>();
  const e = useApi<EarningsFull>('/earnings?range=30');
  const me = useApi<Me>('/me');
  const home = useApi<Home>('/home');
  const res = useApi<Results>('/results?range=30');
  const d = e.data;
  const phase = d ? phaseOf(d) : 'hold';
  const segment = requested && segments.includes(requested) ? requested : phase === 'ready' ? 'Ready' : 'Pending';
  const setSegment = (s: Segment) => router.setParams({ segment: s });
  const refresh = () => Promise.all([e.refresh(), me.refresh(), home.refresh(), res.refresh()]);
  const fmt = (m: Parameters<typeof money>[0]) => money(m).amount;

  const hold = d ? pendingSteps(d) : [];
  const ready = d ? readySteps(d) : [];
  const figure = d ? (phase === 'requested' ? d.open_request!.amount : phase === 'ready' ? d.available : d.pending) : null;
  const shown = useCountUp((figure?.cents ?? 0) / 100);
  const cur = figure?.currency ?? 'aud';
  const figureText = new Intl.NumberFormat('en-AU', { style: 'currency', currency: cur, currencyDisplay: 'narrowSymbol' }).format(shown);
  const steps = (phase === 'hold' ? hold : phase === 'ready' ? ready : []).slice(0, 4);

  const lines = d
    ? [
        ...d.seat_sales.map((s) => ({ key: 'sale-' + (s.id ?? s.date), date: s.date, title: 'New partner', amount: fmt(s.amount), state: s.state, on: s.available_on ? new Date(s.available_on) : untilDate(s.state), href: '/earnings-entry?kind=sale&id=' + encodeURIComponent(s.id ?? s.date) })),
        ...d.campaign_earnings.map((c) => ({ key: 'camp-' + c.post_id + c.date, date: c.date, title: c.campaign, amount: (c.reversal && c.amount.cents >= 0 ? '-' : '') + fmt(c.amount), state: c.state, on: untilDate(c.state), href: '/earnings-entry?kind=campaign&id=' + encodeURIComponent(c.post_id + '/' + c.date) })),
      ]
    : [];
  const first = firstKey(lines);
  const rows = lines.filter((l) => segmentOf(l.state) === segment).sort((a, b) => b.date.localeCompare(a.date));
  const needsDetails = me.data?.payout_details.on_file === false;
  const note = phase === 'hold' ? requestFromLine(hold) : null;
  const pick = home.data?.post_of_day;

  return (
    <Screen tab title="Earnings" transparent onRefresh={refresh} refreshing={e.refreshing}>
      <LoadError error={e.error ?? me.error} updatedAt={e.updatedAt} onRetry={refresh} />
      {d && figure ? (
        <>
          <Enter>
            <T v="small" muted>{phase === 'requested' ? 'Payout requested' : phase === 'ready' ? 'Ready to request' : 'On hold'}</T>
            <Text style={styles.fig} maxFontSizeMultiplier={1.2} adjustsFontSizeToFit numberOfLines={1} accessibilityLabel={fmt(figure)}>{figureText}</Text>
            <T v="sub" style={{ color: 'rgba(255,255,255,0.6)' }}>
              {phase === 'requested' ? 'The team sends it by bank transfer.' : phase === 'ready' ? (ready.length ? `${plural(ready.length, 'commission is', 'commissions are')} ready.` : 'Ready to pay out.') : holdLine(hold)}
            </T>
          </Enter>

          {steps.length > 0 && (
            <Enter i={1} style={{ marginTop: 20 }}>
              <VTimeline
                filled={phase !== 'hold'}
                steps={steps.map((s, i) => ({ key: String(i), title: dayLabel(s.on), sub: `${fmt(s.amount)} ${phase === 'hold' ? 'becomes ready' : 'ready'}` }))}
              />
            </Enter>
          )}

          {phase !== 'requested' && (
            <Enter i={2} style={{ marginTop: 8 }}>
              {needsDetails ? (
                <PillButton label="Add payout details" onPress={() => router.push('/me/payout')} />
              ) : (
                <PillButton label="Request payout" disabled={!d.can_request || e.error?.status === 0} onPress={() => router.push('/payout-request')} />
              )}
              {!needsDetails && !d.can_request && !!(note ?? d.why_not) && <T v="small" muted center style={{ marginTop: 10 }}>{note ?? d.why_not}</T>}
            </Enter>
          )}

          <Enter i={3} style={{ marginTop: 26 }}>
            <Segmented options={segments.map((key) => ({ key, label: key }))} value={segment} onChange={setSegment} />
          </Enter>

          {rows.length ? (
            <View>
              {rows.map((l) => (
                <Press key={l.key} accessibilityRole="button" onPress={() => router.push(l.href)} style={styles.row}>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <T style={{ fontWeight: '500' }}>{l.title}</T>
                      {l.key === first && <View style={styles.tag}><Text style={styles.tagText}>Your first</Text></View>}
                    </View>
                    <T v="caption" muted>{dayLabel(l.date)} {'·'} {segment === 'Pending' && l.on ? `Ready ${dayLabel(l.on)}` : readyLine(l.state)}</T>
                  </View>
                  <T style={{ color: 'rgba(255,255,255,0.8)' }}>{l.amount}</T>
                </Press>
              ))}
            </View>
          ) : segment === 'Paid' && !d.history.length ? (
            <View style={styles.empty}>
              <T v="h2">No payouts yet</T>
              <T muted center style={{ marginTop: 6 }}>Your first payout shows here once the team sends it.</T>
              <PillButton variant="glass" height={44} label="Post today's pick" onPress={() => router.push(pick ? '/kit/' + pick.id : '/post')} style={{ marginTop: 18, alignSelf: 'center' }} />
            </View>
          ) : segment !== 'Paid' ? (
            <T v="small" muted center style={{ marginVertical: 26 }}>Nothing {segment.toLowerCase()} right now.</T>
          ) : null}

          {segment === 'Paid' && d.history.length > 0 && (
            <View style={{ marginTop: 20 }}>
              <T v="label" style={{ color: 'rgba(255,255,255,0.5)', marginBottom: 6 }}>Payouts</T>
              {d.history.map((p) => (
                <Press key={p.id} accessibilityRole="button" onPress={() => router.push('/payouts/' + p.id)} style={styles.row}>
                  <View style={{ flex: 1 }}>
                    <T style={{ fontWeight: '500' }}>{p.reference ?? 'Payout request'}</T>
                    <T v="caption" muted>{dayLabel(p.requested_at)} {'·'} {p.status}</T>
                  </View>
                  <T style={{ color: 'rgba(255,255,255,0.8)' }}>{fmt(p.amount)}</T>
                </Press>
              ))}
            </View>
          )}

          {segment !== 'Paid' && d.open_request && (
            <Press accessibilityRole="button" onPress={() => router.push('/payouts/' + d.open_request!.id)} style={[styles.row, { marginTop: 20 }]}>
              <View style={{ flex: 1 }}>
                <T style={{ fontWeight: '500' }}>Payout in progress</T>
                <T v="caption" muted>Requested {dayLabel(d.open_request.requested_at)}</T>
              </View>
              <T style={{ color: 'rgba(255,255,255,0.8)' }}>{fmt(d.open_request.amount)}</T>
            </Press>
          )}

          <Press accessibilityRole="button" onPress={() => router.push('/results')} style={[styles.row, { marginTop: 20 }]}>
            <View style={{ flex: 1 }}>
              <T style={{ fontWeight: '500' }}>Results</T>
              {!!res.data && <T v="caption" muted>{plural(res.data.current.clicks, 'click', 'clicks')} in 30 days</T>}
            </View>
            <Icon name="chevron.right" size={13} color={colors.faint} />
          </Press>
        </>
      ) : (
        e.loading && <Skeleton />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  fig: { fontSize: 56, lineHeight: 64, fontWeight: '300', letterSpacing: -2, color: colors.ink, fontVariant: ['tabular-nums'], marginTop: 2 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 56, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.12)' },
  tag: { paddingHorizontal: 7, paddingVertical: 1, borderRadius: 8, backgroundColor: 'rgba(255,61,119,0.16)' },
  tagText: { fontSize: 11, fontWeight: '600', color: colors.ink },
  empty: { alignItems: 'center', paddingTop: 30, paddingHorizontal: 20 },
});
