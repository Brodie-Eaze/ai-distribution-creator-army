import { router } from 'expo-router';
import { useRef } from 'react';
import { newIdempotencyKey } from '../lib/api';
import { useAction, useApi } from '../lib/hooks';
import { useSession } from '../lib/session';
import type { EarningsFull } from '../lib/types';
import { Eyebrow } from '../components/glow';
import { Button, colors, Figure, haptic, LoadError, Screen, Skeleton, space, T, useToast } from '../ui';

export default function PayoutRequest() {
  const balance = useApi<EarningsFull>('/earnings?range=30');
  const { api } = useSession();
  const act = useAction();
  const key = useRef(newIdempotencyKey());
  const toast = useToast();
  const d = balance.data;
  const confirm = async () => {
    const payout = await act.run(() => api.post('/payouts/request', {}, key.current));
    if (payout) { haptic.success(); router.dismissTo('/earnings'); toast('Payout requested'); }
  };
  return <Screen sheet title="Request payout" edges={['bottom']}>
    <LoadError error={balance.error} updatedAt={balance.updatedAt} onRetry={balance.reload} />
    {d ? <>
      <Eyebrow>Ready to pay out</Eyebrow>
      <Figure m={d.available} />
      <T v="sub" muted>To {d.destination_label ?? 'your payout account'}</T>
      {!!act.error && <T color={colors.danger}>{act.error.message}</T>}
      {!d.can_request && <T muted>{d.why_not}</T>}
      <Button style={{ marginTop: space.xl }} variant="primary" label="Request payout" disabled={!d.can_request} offline={balance.error?.status === 0} busy={act.busy} onPress={confirm} />
    </> : <Skeleton hero />}
  </Screen>;
}
