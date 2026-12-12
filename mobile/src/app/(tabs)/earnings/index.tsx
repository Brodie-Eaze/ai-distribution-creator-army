import { router, useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { Eyebrow, GlowCard, Mark, Press, Spark, useCountUp } from '../../../components/glow';
import { readyLine, shortDate } from '../../../lib/format';
import { useApi } from '../../../lib/hooks';
import type { EarningsFull, Me } from '../../../lib/types';
import {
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
    <Screen onRefresh={refresh} refreshing={e.refreshing}>
      <LoadError error={e.error ?? me.error} updatedAt={e.updatedAt} onRetry={refresh} />
      {d ? (
        <>
          <GlowCard silver style={{ marginBottom: 16 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Eyebrow dark>Ready to pay out</Eyebrow>
              <Mark />
            </View>
            <T style={styles.figure}>{new Intl.NumberFormat('en-AU', { style: 'currency', currency: d.available.currency, currencyDisplay: 'narrowSymbol' }).format(shown)}</T>
            <T v="sub" style={{ color: 'rgba(0,0,0,0.55)' }}>{money(d.pending).amount} pending · {money(d.paid).amount} paid</T>
            {curve.some((v) => v > 0) && <View style={{ marginTop: 10, marginHorizontal: -20 }}><Spark values={curve} height={56} /></View>}
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 12 }}>
              <Eyebrow dark>Creator Army</Eyebrow>
              {!!me.data?.display_name && <Eyebrow dark>{me.data?.display_name}</Eyebrow>}
            </View>
            {me.data?.payout_details.on_file === false ? (
              <Press accessibilityRole="button" onPress={() => router.push('/me/payout')} style={styles.cta}><T v="sub" style={styles.ctaText}>Add payout details</T></Press>
            ) : me.data?.payout_details.on_file ? (
              <Press accessibilityRole="button" disabled={!d.can_request || e.error?.status === 0} onPress={() => router.push('/payout-request')}
                style={[styles.cta, (!d.can_request || e.error?.status === 0) && { opacity: 0.4 }]}><T v="sub" style={styles.ctaText}>Request payout</T></Press>
            ) : null}
            {segment === 'Ready' && me.data?.payout_details.on_file && !d.can_request && !!d.why_not && (
              <T v="caption" style={{ color: 'rgba(0,0,0,0.5)', marginTop: 10, textAlign: 'center' }}>{d.why_not}</T>
            )}
          </GlowCard>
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
  );
}

const styles = StyleSheet.create({
  figure: { fontSize: 56, lineHeight: 64, fontWeight: '300', letterSpacing: -2, color: '#0a0a0a', fontVariant: ['tabular-nums'], marginTop: 6 },
  cta: { height: 46, borderRadius: 23, marginTop: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: '#0a0a0a' },
  ctaText: { fontWeight: '700', color: '#fff' },
});
