import * as Device from 'expo-device';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAction } from '../lib/hooks';
import { landAfterSignIn } from '../lib/land';
import { useSession } from '../lib/session';
import { Banner, Button, colors, IconCloud, Input, Logo, SIDE, T } from '../ui';

type Exchange = { session_token: string };

export default function SignIn() {
  const { api, signIn, notice } = useSession();
  const { width } = useWindowDimensions();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [wait, setWait] = useState(0);
  const send = useAction();
  const check = useAction();

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const requestLink = async () => {
    const r = await send.run(() => api.post<{ message: string }>('/auth/magic-link', { email: email.trim() }));
    if (r) {
      setSent(true);
      setWait(30);
    }
  };

  const exchange = async () => {
    const r = await check.run(() => api.post<Exchange>('/auth/exchange', { email: email.trim(), code, device_label: Device.modelName ?? 'iPhone' }));
    if (r) {
      setCode('');
      await landAfterSignIn(api, () => signIn(r.session_token));
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, backgroundImage: 'radial-gradient(120% 60% at 100% 0%, rgba(59,130,246,0.07), transparent 55%)' }}>
      <SafeAreaView style={{ flex: 1 }}>
        <KeyboardAvoidingView behavior="padding" style={{ flex: 1, paddingHorizontal: SIDE }}>
          <View style={{ flex: 1, justifyContent: 'center', minHeight: 120 }}>
            <View style={{ height: 180, marginHorizontal: 0 }}>
              <IconCloud width={width - SIDE * 2} />
            </View>
          </View>
          <Logo size={52} />
          <T v="large" accessibilityRole="header" style={{ marginTop: 18 }}>Creator hub</T>
          <T muted style={{ marginTop: 4, fontSize: 16 }}>by AI Distribution</T>
          <View style={{ flex: 1, minHeight: 24 }} />
          {!!notice && <Banner text={notice} />}
          {!sent ? (
            <>
              <Input
                accessibilityLabel="Email"
                placeholder="Email"
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                textContentType="emailAddress"
                autoComplete="email"
                returnKeyType="send"
                onSubmitEditing={requestLink}
                editable={!send.busy}
                error={send.error?.message}
              />
              <Button style={{ marginTop: 10 }} variant="primary" label="Email me a sign-in link" busy={send.busy} disabled={!/^\S+@\S+\.\S+$/.test(email.trim())} onPress={requestLink} />
            </>
          ) : (
            <>
              <T v="h2" style={{ marginBottom: 10 }}>Check your email</T>
              <Input
                accessibilityLabel="6 digit code"
                placeholder="6 digit code"
                value={code}
                onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))}
                keyboardType="number-pad"
                textContentType="oneTimeCode"
                autoComplete="one-time-code"
                maxLength={6}
                error={check.error?.message}
              />
              <Button style={{ marginTop: 10 }} variant="primary" label="Sign in" busy={check.busy} disabled={code.length !== 6} onPress={exchange} />
              <View style={{ flexDirection: 'row' }}>
                <Button style={{ flex: 1 }} variant="ghost" label={wait > 0 ? `Resend in ${wait}s` : 'Resend'} disabled={wait > 0 || send.busy} onPress={requestLink} />
                <Button style={{ flex: 1 }} variant="ghost" label="Change email" onPress={() => (setSent(false), setCode(''), check.setError(null))} />
              </View>
            </>
          )}
          <View style={{ height: 16 }} />
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}
