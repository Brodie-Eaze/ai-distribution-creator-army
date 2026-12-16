import * as Device from 'expo-device';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { ApiError } from '../../lib/api';
import { useSession } from '../../lib/session';
import { Button, colors, Skeleton, space, T } from '../../ui';
import { landAfterSignIn } from '../../lib/land';

// Universal link target: https://<PUBLIC_URL>/m/auth?t=<token>. Swaps the link token for a session.
export default function MagicLink() {
  const { t } = useLocalSearchParams<{ t?: string }>();
  const { api, signIn } = useSession();
  const [error, setError] = useState<string | null>(null);
  const once = useRef(false);

  useEffect(() => {
    if (once.current || !t) return;
    once.current = true;
    api
      .post<{ session_token: string }>('/auth/exchange', { token: t, device_label: Device.modelName ?? 'iPhone' })
      .then(async (r) => {
        await landAfterSignIn(api, () => signIn(r.session_token));
      })
      .catch((e) => setError(e instanceof ApiError ? e.message : 'That link did not work. Send a new one.'));
  }, [t, api, signIn]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, padding: space.lg, justifyContent: 'center', gap: space.md }}>
      {error || !t ? (
        <>
          <T v="h2">{error ?? 'That link is not complete.'}</T>
          <Button label="Back to sign in" onPress={() => router.replace('/sign-in')} />
        </>
      ) : (
        <>
          <T v="h2">Signing you in</T>
          <Skeleton lines={2} />
        </>
      )}
    </View>
  );
}
