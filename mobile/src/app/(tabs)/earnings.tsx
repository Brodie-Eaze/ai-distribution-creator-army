import { router } from 'expo-router';
import { View } from 'react-native';
import { RequestPayout } from '../../components/money';
import { plural, readyLine, shortDate as short } from '../../lib/format';
import { useApi } from '../../lib/hooks';
import type { EarningsFull, Home, Money, Results } from '../../lib/types';
import { colors, Figure, font, LineChart, LoadError, money, Row, Screen, Section, Skel, Skeleton, space, T, useLate } from '../../ui';


type H = { key: string; at: string; icon: 'users' | 'megaphone' | 'wallet'; title: string; sub: string; amount: string; pending: boolean; go?: string };

export default function Earnings() {
  const e = useApi<EarningsFull>('/earnings?range=30');
  const r = useApi<Results>('/results?range=30');
  const home = useApi<Home>('/home'); // cached; only for the bell dot
  const late = useLate();
  const d = e.data;

  const amt = (m: Money, sign: string) => `${sign}${money(m).amount}`;
  const history: H[] = d
    ? [
        ...d.seat_sales.map((s, i) => ({ key: `s${i}`, at: s.date, icon: 'users' as const, title: 'Seat sale', sub: readyLine(s.state), amount: amt(s.amount, '+'), pending: !/^available/i.test(s.state) })),
        ...d.campaign_earnings.map((c, i) => ({
          key: `c${i}`,
          at: c.date,
          icon: 'megaphone' as const,
          title: c.reversal ? `${c.campaign}, reversed` : c.campaign,
          sub: readyLine(c.state),
          amount: amt(c.amount, c.reversal ? '−' : '+'),
          pending: !/^available/i.test(c.state),
          go: `/posts/campaign/${c.post_id}`,
        })),
        ...d.history.map((p) => ({ key: `p${p.id}`, at: p.requested_at, icon: 'wallet' as const, title: p.status === 'paid' ? 'Payout sent' : 'Payout requested', sub: short(p.requested_at), amount: amt(p.amount, '−'), pending: p.status !== 'paid', go: `/payouts/${p.id}` })),
      ].sort((a, b) => b.at.localeCompare(a.at))
    : [];

  // Running total of commission earned per day, the desktop Payouts line.
  let run = 0;
  const line = (d?.series ?? []).map((s) => (run += s.earned));
  const c = r.data?.current;

  return (
    <Screen
      title="Earnings"
      bell={home.data?.unread_notifications ?? 0}
      onRefresh={() => (e.refresh(), r.reload())}
      refreshing={e.refreshing}
      footer={d ? <RequestPayout e={d} destination={d.destination_label} onDone={e.reload} /> : late ? <Skel w="100%" h={52} r={10} /> : <View style={{ height: 52 }} />}
    >
      <LoadError error={e.error} updatedAt={e.updatedAt} onRetry={e.reload} />
      {!d ? (
        <Skeleton hero lines={5} />
      ) : (
        <>
          <View accessible accessibilityLabel={`Available to pay out, ${money(d.available).amount}. ${money(d.pending).amount} on the way.`} style={{ marginTop: 8 }}>
            <T v="label" style={{ fontSize: 15, lineHeight: 20 }}>Available to pay out</T>
            <Figure m={d.available} style={{ marginTop: 4 }} />
            <T muted style={{ marginTop: 8, fontSize: 16, lineHeight: 22 }}>
              <T style={{ fontFamily: font.medium, fontSize: 16 }}>{money(d.pending).amount}</T> on the way
            </T>
          </View>
          {line.length > 1 && (
            <View style={{ marginTop: 22 }}>
              <LineChart values={line} summary={`Commission earned over the last 30 days.`} from={short(d.series[0].day)} to={short(d.series[d.series.length - 1].day)} />
            </View>
          )}
          <View style={{ marginTop: 14, borderBottomWidth: 0.5, borderBottomColor: 'rgba(255,255,255,0.12)' }}>
            <Row
              icon="trend"
              title="Results"
              subtitle={c ? `${plural(c.clicks, 'click', 'clicks')}. ${plural(c.registrations, 'sign-up', 'sign-ups')}. ${plural(c.partners, 'sale', 'sales')}.` : ' '}
              onPress={() => router.push('/results')}
            />
          </View>
          {history.length > 0 && (
            <Section title="History">
              {history.map((h, i) => (
                <Row
                  key={h.key}
                  first={i === 0}
                  icon={h.icon}
                  title={h.title}
                  subtitle={h.sub}
                  right={<T v="row" style={{ fontVariant: ['tabular-nums'], fontSize: 16 }} color={h.pending ? colors.muted : colors.ink}>{h.amount}</T>}
                  onPress={h.go ? () => router.push(h.go as never) : undefined}
                  chevron={false}
                />
              ))}
            </Section>
          )}
          <View style={{ height: space.lg }} />
        </>
      )}
    </Screen>
  );
}
