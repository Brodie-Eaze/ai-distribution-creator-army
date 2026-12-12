import { router, useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { GlowLine, GradButton, useCountUp } from '../../../components/glow';
import { readyLine, shortDate } from '../../../lib/format';
import { useApi } from '../../../lib/hooks';
import type { EarningsFull, Me } from '../../../lib/types';
import {
  colors,
  EmptyState,
  LoadError,
  money,
  Row,
  Screen,
  Section,
  Segmented,
  Skeleton,
  T,
} from '../../../ui';

const segments = ['Pending', 'Ready', 'Paid'] as const;
type Segment = (typeof segments)[number];
export default function Earnings() {
  const { segment: requested } = useLocalSearchParams<{ segment?: Segment }>();
  const segment = requested && segments.includes(requested) ? requested : 'Ready';
  const setSegment = (segment: Segment) => router.setParams({ segment });
  const e = useApi<EarningsFull>('/earnings?range=30'),
    me = useApi<Me>('/me');
  const d = e.data;
  const refresh = () => Promise.all([e.refresh(), me.refresh()]);
  const curve = (d?.series ?? []).reduce<number[]>((a, x) => [...a, (a.at(-1) ?? 0) + x.earned], []);
  const shown = useCountUp((d?.available.cents ?? 0) / 100);
  const lines = d
    ? [
        ...d.seat_sales.map((s) => ({
          date: s.date,
          title: s.partner_ref ?? 'Partner commission',
          amount: money(s.amount).amount,
          state: s.state,
          href: '/earnings-entry?kind=sale&id=' + encodeURIComponent(s.id ?? s.date),
        })),
        ...d.campaign_earnings.map((c) => ({
          date: c.date,
          title: c.campaign,
          amount: (c.reversal && c.amount.cents >= 0 ? '-' : '') + money(c.amount).amount,
          state: c.state,
          href: '/earnings-entry?kind=campaign&id=' + encodeURIComponent(c.post_id + '/' + c.date),
        })),
      ]
        .filter(
          (l) =>
            (/^paid/i.test(l.state) ? 'Paid' : /^(available|ready)/i.test(l.state) ? 'Ready' : 'Pending') ===
            segment,
        )
        .sort((a, b) => b.date.localeCompare(a.date))
    : [];
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
    <Screen transparent onRefresh={refresh} refreshing={e.refreshing}>
      <LoadError error={e.error ?? me.error} updatedAt={e.updatedAt} onRetry={refresh} />
      {d ? (
        <>
          <View style={{ marginBottom: 22 }}>
            <T v="small" muted>Ready to pay out</T>
            <T style={styles.figure}>{new Intl.NumberFormat('en-AU', { style: 'currency', currency: d.available.currency, currencyDisplay: 'narrowSymbol' }).format(shown)}</T>
            <T v="sub" muted>{money(d.pending).amount} pending · {money(d.paid).amount} paid</T>
            {curve.some((v) => v > 0) && <View style={{ marginTop: 14, marginHorizontal: -20 }}><GlowLine values={curve} height={120} /></View>}
            <View style={{ marginTop: 16 }}>
              {me.data?.payout_details.on_file === false ? (
                <GradButton label="Add payout details" onPress={() => router.push('/me/payout')} />
              ) : me.data?.payout_details.on_file ? (
                <GradButton label="Request payout" disabled={!d.can_request || e.error?.status === 0} onPress={() => router.push('/payout-request')} />
              ) : null}
            </View>
            {segment === 'Ready' && me.data?.payout_details.on_file && !d.can_request && !!d.why_not && (
              <T v="caption" muted style={{ marginTop: 10, textAlign: 'center' }}>{d.why_not}</T>
            )}
          </View>
          <Segmented
            options={segments.map((key) => ({ key, label: key }))}
            value={segment}
            onChange={setSegment}
          />
          {lines.length ? (
            <Section title="Commission">
              {lines.map((l, i) => (
                <Row
                  first={!i}
                  key={l.href}
                  title={l.title}
                  subtitle={shortDate(l.date) + ' · ' + (segment === 'Pending' ? readyLine(l.state) : segment)}
                  right={l.amount}
                  onPress={() => router.push(l.href)}
                />
              ))}
            </Section>
          ) : (
            <EmptyState title={'No ' + segment.toLowerCase() + ' commission'} />
          )}
          {segment === 'Paid' && d.history.length > 0 && (
            <Section title="Payouts">
              {d.history.map((p, i) => (
                <Row
                  first={!i}
                  key={p.id}
                  title={p.reference ?? 'Payout request'}
                  subtitle={shortDate(p.requested_at) + ' · ' + p.status}
                  right={money(p.amount).amount}
                  onPress={() => router.push('/payouts/' + p.id)}
                />
              ))}
            </Section>
          )}
          {segment !== 'Paid' && d.open_request && (
            <Section>
              <Row
                first
                title="Payout in progress"
                right={money(d.open_request.amount).amount}
                onPress={() => router.push('/payouts/' + d.open_request!.id)}
              />
            </Section>
          )}
          <Section>
            <Row first title="Results" icon="chart.bar" onPress={() => router.push('/results')} />
          </Section>
        </>
      ) : (
        e.loading && <Skeleton />
      )}
    </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  figure: { fontSize: 64, lineHeight: 72, fontWeight: '200', letterSpacing: -2.5, color: colors.ink, fontVariant: ['tabular-nums'] },
});
