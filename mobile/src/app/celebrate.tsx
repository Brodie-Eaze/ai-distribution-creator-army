import { router, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect } from 'react';
import { View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { readyLine, shortDate } from '../lib/format';
import { useApi } from '../lib/hooks';
import type { EarningsFull } from '../lib/types';
import { Button, colors, EmptyState, haptic, LoadError, money, Screen, Skeleton, T } from '../ui';

export default function Celebrate() {
  const { sale: id } = useLocalSearchParams<{ sale?: string }>();
  const e = useApi<EarningsFull>('/earnings?range=30');
  const sales = e.data?.seat_sales;
  const sale = id
    ? sales?.find((s) => s.id === id)
    : sales?.slice().sort((a, b) => b.date.localeCompare(a.date))[0];
  const reduce = useReducedMotion();
  const saleKey = sale?.id ?? sale?.date;
  useEffect(() => {
    if (saleKey) haptic.success();
  }, [saleKey]);
  return (
    <Screen sheet edges={['bottom']}>
      <LoadError error={e.error} updatedAt={e.updatedAt} onRetry={e.reload} />
      {sale ? (
        <View style={{ alignItems: 'center', gap: 8, paddingVertical: 16 }}>
          <SymbolView
            name="checkmark.circle.fill"
            tintColor={colors.accent}
            size={54}
            style={{ width: 54, height: 54, marginBottom: 8 }}
            animationSpec={reduce ? undefined : { effect: { type: 'bounce', wholeSymbol: true }, repeatCount: 1 }}
          />
          <T v="h2">Commission earned</T>
          <T v="large">+{money(sale.amount).amount}</T>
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
        style={{ marginTop: 12 }}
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
