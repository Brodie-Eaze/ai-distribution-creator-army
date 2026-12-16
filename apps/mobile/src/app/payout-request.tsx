import { router } from 'expo-router';
import { useEffect, useRef } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '../ui/type';
import { useCountUp } from '../components/glow';
import { PillButton } from '../components/pill';
import { newIdempotencyKey } from '../lib/api';
import { notReadyReason, pendingSteps } from '../lib/earnings';
import { useAction, useApi } from '../lib/hooks';
import { useSession } from '../lib/session';
import type { EarningsFull, Me } from '../lib/types';
import { colors, haptic, LoadError, money, Skeleton, T, useToast } from '../ui';

// Back to the page that opened this. A deep link has none, so it lands on a tab.
const leave = (tab: '/home' | '/earnings') => (router.canGoBack() ? router.back() : router.replace(tab));

export default function PayoutRequest() {
  const balance = useApi<EarningsFull>('/earnings?range=30');
  const me = useApi<Me>('/me');
  const { api } = useSession();
  const act = useAction();
  const key = useRef(newIdempotencyKey());
  const toast = useToast();
  const d = balance.data;
  const fmt = (m: Parameters<typeof money>[0]) => money(m).amount;
  const shown = useCountUp((d?.available.cents ?? 0) / 100, 700);
  const confirm = async () => {
    const payout = await act.run(() => api.post('/payouts/request', {}, key.current));
    if (payout) { haptic.success(); leave('/earnings'); toast('Payout requested'); }
  };
  const needsDetails = me.data?.payout_details.on_file === false;
  const addDetails = () => { router.dismiss(); router.push('/me/payout?next=request'); };
  // A deep link or push can land here too early. Nothing ready, or onboarding unfinished: leave instead of showing a dead sheet.
  const onboarding = me.data?.path.steps.some((s) => !s.done && (s.key === 'agreement' || s.key === 'rules')) ?? false;
  const skip = !!d && !!me.data && (onboarding || (d.available.cents === 0 && !d.open_request));
  useEffect(() => { if (skip) leave(onboarding ? '/home' : '/earnings'); }, [skip, onboarding]);
  const steps = d ? pendingSteps(d) : [];
  const ready = !!d && d.can_request;
  const reason = d && !ready ? notReadyReason(d, steps, fmt) : null;
  const text = new Intl.NumberFormat('en-AU', { style: 'currency', currency: d?.available.currency ?? 'aud', currencyDisplay: 'narrowSymbol' }).format(shown);
  return (
    <ScrollView style={{ backgroundColor: '#1c1c1e' }} contentContainerStyle={styles.body} contentInsetAdjustmentBehavior="never">
      <T v="h2" center accessibilityRole="header">Request payout</T>
      <LoadError error={balance.error} updatedAt={balance.updatedAt} onRetry={balance.reload} />
      {d ? (
        <>
          <Text style={styles.fig} maxFontSizeMultiplier={1.2} adjustsFontSizeToFit numberOfLines={1} accessibilityLabel={fmt(d.available)}>{text}</Text>
          <T v="small" center style={{ color: 'rgba(255,255,255,0.5)', marginTop: 4 }}>{ready ? 'Ready to request' : 'Ready to request today'}</T>
          <View style={styles.group}>
            <Line k="To" v={d.destination_label ? d.destination_label.replace(/^the /, '').replace(/^./, (c) => c.toUpperCase()) : needsDetails ? 'Not added yet' : 'Your payout account'} />
            <Line k="How" v="Bank transfer by the team" border />
            {!ready && d.pending.cents > 0 && <Line k="On hold" v={fmt(d.pending)} border />}
          </View>
          {!!act.error && <T v="small" color={colors.danger} center style={{ marginTop: 12 }}>{act.error.message}</T>}
          {needsDetails ? (
            <PillButton style={{ marginTop: 22 }} label="Add payout details" onPress={addDetails} />
          ) : (
            <PillButton style={{ marginTop: 22 }} label="Request payout" disabled={!ready || balance.error?.status === 0 || act.busy} onPress={confirm} />
          )}
          <T v="small" center style={{ color: 'rgba(255,255,255,0.55)', marginTop: 10 }}>{needsDetails ? 'Add where to send it first.' : ready ? '' : reason}</T>
        </>
      ) : (
        <Skeleton hero />
      )}
    </ScrollView>
  );
}

function Line({ k, v, border }: { k: string; v: string; border?: boolean }) {
  return (
    <View style={[styles.line, border && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.1)' }]}>
      <T muted>{k}</T>
      <T style={{ flexShrink: 1, textAlign: 'right' }}>{v}</T>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: 20, paddingTop: 30, paddingBottom: 40 },
  fig: { fontSize: 40, lineHeight: 46, color: colors.ink, textAlign: 'center', marginTop: 24, fontVariant: ['tabular-nums'] },
  group: { marginTop: 26, borderRadius: 12, borderCurve: 'continuous', backgroundColor: 'rgba(255,255,255,0.07)' },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingHorizontal: 16, paddingVertical: 13 },
});
