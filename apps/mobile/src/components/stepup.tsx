import * as WebBrowser from 'expo-web-browser';
import { useState, type ReactNode } from 'react';
import { Linking, View } from 'react-native';
import { config } from '../lib/config';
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

  // With no email service a code can never arrive, so the button becomes the way that works.
  const off = send.error?.code === 'email_off';
  const instead = () => void (purpose === 'payout_details' ? WebBrowser.openBrowserAsync(new URL('/hub/payouts', config.apiBaseUrl).href).then(close) : Linking.openURL('mailto:' + config.supportEmail));

  const close = () => {
    setSent(null);
    setCode('');
    send.setError(null);
    go.setError(null);
    onClose();
  };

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
      close();
    }
  };

  return (
    <Sheet visible={visible} title={title} onClose={close}>
      {children}
      {!sent ? (
        <>
          {!!send.error && <T color={colors.danger} style={{ marginTop: space.md }}>{send.error.message}</T>}
          <Button style={{ marginTop: space.lg }} variant="primary" label={!off ? 'Email me a code' : purpose === 'payout_details' ? 'Open the website' : 'Email the team'} disabled={!ready} busy={send.busy} onPress={off ? instead : request} />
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
