import * as Google from 'expo-auth-session/providers/google';
import { exchangeCodeAsync } from 'expo-auth-session';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Button } from '../ui';
import { config } from '../lib/config';

WebBrowser.maybeCompleteAuthSession();
const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
const clientId = Platform.select({ ios: iosClientId, web: webClientId });

function GoogleButton({ press, disabled }: { press: () => void; disabled?: boolean }) {
  return (
    <Button
      label="Continue with Google"
      onPress={press}
      disabled={disabled}
      leading={
        <Svg width={20} height={20} viewBox="0 0 18 18" accessible={false}>
          <Path
            fill="#4285F4"
            d="M17.64 9.205c0-.639-.057-1.252-.164-1.841H9v3.481h4.844a4.14 4.14 0 0 1-1.796 2.716v2.258h2.908c1.702-1.567 2.684-3.875 2.684-6.614z"
          />
          <Path
            fill="#34A853"
            d="M9 18c2.43 0 4.467-.806 5.956-2.181l-2.908-2.258c-.806.54-1.837.859-3.048.859-2.344 0-4.328-1.583-5.036-3.71H.957v2.331A9 9 0 0 0 9 18z"
          />
          <Path
            fill="#FBBC05"
            d="M3.964 10.71A5.41 5.41 0 0 1 3.682 9c0-.594.102-1.17.282-1.71V4.959H.957A9 9 0 0 0 0 9c0 1.452.348 2.827.957 4.041l3.007-2.331z"
          />
          <Path
            fill="#EA4335"
            d="M9 3.58c1.321 0 2.508.454 3.441 1.346l2.582-2.582C13.463.892 11.426 0 9 0A9 9 0 0 0 .957 4.959L3.964 7.29C4.672 5.163 6.656 3.58 9 3.58z"
          />
        </Svg>
      }
    />
  );
}
type Props = { onToken: (token: string) => Promise<void>; onError: (message: string) => void; busy: boolean };
function Configured({ onToken, onError, busy }: Props) {
  const [request, , prompt] = Google.useIdTokenAuthRequest({
    iosClientId,
    webClientId,
    redirectUri:
      Platform.OS === 'ios' && iosClientId
        ? iosClientId.split('.').reverse().join('.') + ':/oauthredirect'
        : undefined,
    shouldAutoExchangeCode: false,
  });
  const press = async () => {
    if (!request || !clientId) return;
    try {
      const result = await prompt();
      if (result.type === 'cancel' || result.type === 'dismiss') return;
      if (result.type !== 'success') throw new Error();
      const token =
        result.params.id_token ??
        (
          await exchangeCodeAsync(
            {
              clientId,
              code: result.params.code,
              redirectUri: request.redirectUri,
              extraParams: { code_verifier: request.codeVerifier ?? '' },
            },
            Google.discovery,
          )
        ).idToken;
      if (!token) throw new Error();
      await onToken(token);
    } catch {
      onError('Google sign-in could not finish. Try again.');
    }
  };
  return <GoogleButton press={press} disabled={busy || !request} />;
}
export default function GoogleSignIn(props: Props) {
  if (clientId) return <Configured {...props} />;
  return (
    <GoogleButton
      disabled={props.busy}
      press={() => (config.mockMode ? props.onToken('mock') : props.onError('Google sign-in is not set up yet'))}
    />
  );
}
