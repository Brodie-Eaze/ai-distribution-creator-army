import { useEffect, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { useAction } from '../lib/hooks';
import { useSession } from '../lib/session';
import { Button, colors, Field, Sheet, space, T } from '../ui';

/** Emails a 6 digit code, then hands it to `onCode`. Used for payout details, deletion and sign out everywhere. */
export function StepUpSheet({
  visible,
  purpose,
  title,
  action,
  onClose,
  onCode,
  children,
  ready = true,
}: {
  visible: boolean;
  purpose: 'payout_details' | 'delete_account' | 'sign_out_everywhere';
  title: string;
  action: string;
  onClose: () => void;
  onCode: (code: string) => Promise<void>;
  children?: ReactNode;
  ready?: boolean;
}) {
  const { api } = useSession();
  const send = useAction();
  const go = useAction();
  const [sent, setSent] = useState<string | null>(null);
  const [code, setCode] = useState('');

  useEffect(() => {
    if (!visible) {
      setSent(null);
      setCode('');
      send.setError(null);
      go.setError(null);
    }
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  const request = async () => {
    const r = await send.run(() => api.post<{ message: string }>('/auth/step-up', { purpose }));
    if (r) setSent(r.message);
  };

  const confirm = async () => {
    const ok = await go.run(async () => {
      await onCode(code);
      return true;
    });
    if (ok) {
      setCode('');
      onClose();
    }
  };

  return (
    <Sheet visible={visible} title={title} onClose={onClose}>
      {children}
      {!sent ? (
        <>
          {!!send.error && <T color={colors.danger} style={{ marginTop: space.md }}>{send.error.message}</T>}
          <Button style={{ marginTop: space.lg }} variant="primary" label="Email me a code" disabled={!ready} busy={send.busy} onPress={request} />
        </>
      ) : (
        <View>
          <T muted style={{ marginTop: space.md }}>{sent}</T>
          <Field
            label="Code"
            value={code}
            onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))}
            keyboardType="number-pad"
            textContentType="oneTimeCode"
            autoComplete="one-time-code"
            error={go.error?.message}
          />
          <Button style={{ marginTop: space.lg }} variant="primary" label={action} disabled={code.length !== 6 || !ready} busy={go.busy} onPress={confirm} />
          <Button variant="ghost" label="Send a new code" onPress={request} />
        </View>
      )}
    </Sheet>
  );
}
