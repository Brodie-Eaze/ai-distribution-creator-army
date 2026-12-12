import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { View } from 'react-native';
import { newIdempotencyKey } from '../lib/api';
import { useAction, useApi } from '../lib/hooks';
import { useSession } from '../lib/session';
import type { Earnings, Me } from '../lib/types';
import { Button, colors, Figure, haptic, Sheet, space, T, useToast } from '../ui';

/** The docked Request payout button and its confirm sheet. Every amount comes from the server. */
export function RequestPayout({ e, destination, onDone }: { e: Earnings; destination?: string | null; onDone: () => void }) {
  const { api } = useSession();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const key = useRef(newIdempotencyKey());
  const act = useAction();
  const me = useApi<Me>('/me'); // cached; only used to offer the fix when no payout details are on file
  const noDetails = !e.can_request && me.data?.payout_details.on_file === false;
  const nothing = e.available.cents <= 0;

  const confirm = async () => {
    const r = await act.run(() => api.post('/payouts/request', {}, key.current));
    if (r) {
      haptic.success();
      setOpen(false);
      toast('Payout requested');
      onDone();
    }
  };

  if (noDetails && !nothing) return <Button variant="primary" label="Add payout details" onPress={() => router.push('/me/payout')} />;
  return (
    <>
      <Button
        variant="primary"
        label={nothing ? 'Nothing to pay out yet' : 'Request payout'}
        disabled={!e.can_request}
        onPress={() => {
          key.current = newIdempotencyKey(); // one key per confirm sheet, reused if the creator retries
          act.setError(null);
          setOpen(true);
        }}
      />
      {!e.can_request && !nothing && !!e.why_not && <T v="small" muted center style={{ marginTop: 8 }}>{e.why_not}</T>}
      <Sheet visible={open} title="Request payout" onClose={() => setOpen(false)}>
        <Figure m={e.available} />
        <T muted style={{ marginTop: 4 }}>To {destination ?? 'your payout account'}. The team sends payouts by hand.</T>
        {!!act.error && <T color={colors.danger} style={{ marginTop: space.md }}>{act.error.message}</T>}
        <View style={{ marginTop: space.xl }}>
          <Button variant="primary" label="Request payout" busy={act.busy} onPress={confirm} />
        </View>
      </Sheet>
    </>
  );
}
