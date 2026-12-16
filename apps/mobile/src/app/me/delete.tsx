import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { StepUpSheet } from '../../components/stepup';
import { newIdempotencyKey } from '../../lib/api';
import { useApi } from '../../lib/hooks';
import { useSession } from '../../lib/session';
import type { Money, PayoutRow } from '../../lib/types';
import { Banner, Button, Field, LoadError, Screen, Section, Skeleton, space, T } from '../../ui';

type Info = { available: Money; open_request: PayoutRow | null; blocked_reason: string | null; explain: string[] };

export default function DeleteAccount() {
  const { api, signOut } = useSession();
  const info = useApi<Info>('/account/delete');
  const [typed, setTyped] = useState('');
  const [open, setOpen] = useState(false);
  const key = useRef(newIdempotencyKey());
  const d = info.data;

  return (
    <Screen edges={[]} covered={open}>
      <LoadError error={info.error} updatedAt={info.updatedAt} onRetry={info.reload} />
      {!d ? (
        <Skeleton lines={5} />
      ) : (
        <>
          <T v="h2">What happens</T>
          {d.explain.map((e, i) => (
            <T key={i} style={{ marginTop: space.sm }}>
              {i + 1}. {e}
            </T>
          ))}
          {d.available.cents > 0 && (
            <Section>
              <T style={{ marginTop: space.md }}>You have {d.available.display} available to pay out.</T>
              <Button style={{ marginTop: space.sm, alignSelf: 'flex-start' }} label="Request payout first" onPress={() => router.push('/payout-request')} />
            </Section>
          )}
          {d.blocked_reason ? (
            <Section>
              <Banner text={d.blocked_reason} />
            </Section>
          ) : (
            <Section title="Confirm">
              <Field label="Type DELETE to confirm" value={typed} onChangeText={setTyped} autoCapitalize="characters" autoCorrect={false} />
              <Button style={{ marginTop: space.lg }} variant="danger" label="Delete my account" disabled={typed !== 'DELETE'} onPress={() => setOpen(true)} />
            </Section>
          )}
          <StepUpSheet
            visible={open}
            purpose="delete_account"
            title="Delete account"
            action="Delete my account"
            onClose={() => setOpen(false)}
            onCode={async (code) => {
              const r = await api.request<{ message: string }>('/account/delete', {
                method: 'POST',
                body: { confirm: 'DELETE', step_up_code: code },
                idempotencyKey: key.current,
              });
              await signOut({ remote: false, notice: r.message });
            }}
          >
            <T muted>This cannot be undone from the app.</T>
          </StepUpSheet>
        </>
      )}
    </Screen>
  );
}
