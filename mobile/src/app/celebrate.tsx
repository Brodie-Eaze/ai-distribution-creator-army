import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { Eyebrow } from '../components/glow';
import { useReducedMotion } from 'react-native-reanimated';
import { readyLine, shortDate } from '../lib/format';
import { useApi } from '../lib/hooks';
import type { EarningsFull } from '../lib/types';
import { Button, colors, EmptyState, haptic, LoadError, money, Screen, Skeleton, T } from '../ui';

export default function Celebrate() {
  const { sale: id, alone } = useLocalSearchParams<{ sale?: string; alone?: string }>();
  const e = useApi<EarningsFull>('/earnings?range=30');
  const sales = e.data?.seat_sales;
  const sale = id
    ? sales?.find((s) => s.id === id)
    : sales?.slice().sort((a, b) => b.date.localeCompare(a.date))[0];
  const reduce = useReducedMotion();
  const nav = useNavigation();
  // Celebrate only ever sits on the tabs. If a push or link opened it over another screen, clear the stack and show it alone.
  // The re-opened copy carries alone=1 and never clears again, or it loops.
  useEffect(() => {
    if (alone) return;
    const routes = nav.getState()?.routes ?? [];
    if (routes.length > 2 || (routes.length === 2 && routes[0].name !== '(tabs)')) {
      router.dismissAll();
      router.navigate({ pathname: '/celebrate', params: { sale: id ?? '', alone: '1' } });
    }
  }, [nav, id, alone]);
  const saleKey = sale?.id ?? sale?.date;
  useEffect(() => {
    if (saleKey) haptic.success();
  }, [saleKey]);
  return (
    <Screen sheet edges={['bottom']}>
      <LoadError error={e.error} updatedAt={e.updatedAt} onRetry={e.reload} />
      {sale ? (
        <View style={{ alignItems: 'center', gap: 8, paddingVertical: 16 }}>
          <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: colors.raised, alignItems: 'center', justifyContent: 'center' }}>
            <SymbolView
              name="checkmark"
              tintColor={colors.accent}
              size={34}
              style={{ width: 34, height: 34 }}
              animationSpec={reduce ? undefined : { effect: { type: 'bounce', wholeSymbol: true }, repeatCount: 1 }}
            />
          </View>
          <View style={{ height: 14 }} />
          <Eyebrow>Commission earned</Eyebrow>
          <T style={styles.figure} numberOfLines={1} adjustsFontSizeToFit>+{money(sale.amount).amount}</T>
          <T v="sub" muted>
            {sale.available_on && /^pending/i.test(sale.state)
              ? 'Ready to pay out on ' + shortDate(sale.available_on)
              : readyLine(sale.state)
                  .replace('Ready on', 'Ready to pay out on')
                  .replace('Ready now', 'Ready to pay out now')}
          </T>
        </View>
      ) : e.loading ? (
        <Skeleton />
      ) : (
        <EmptyState title="Sale details unavailable" />
      )}
      <Button
        variant="primary"
        style={{ marginTop: 20 }}
        label="View earnings"
        onPress={() => router.dismissTo('/earnings')}
      />
      <Button
        variant="ghost"
        label="Done"
        onPress={() => (router.canGoBack() ? router.back() : router.replace('/home'))}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  figure: { fontSize: 48, lineHeight: 56, fontWeight: '700', letterSpacing: -0.5, color: colors.ink, fontVariant: ['tabular-nums'] },
});
