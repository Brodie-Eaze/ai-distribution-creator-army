import { requireOptionalNativeModule } from 'expo';
import { useFonts } from 'expo-font';
import { DarkTheme, router, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState, Linking, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Press } from '../components/glow';
import { stackOptions } from '../ui/theme';
import { config } from '../lib/config';
import { registerDevice, setBadge, useNotificationRouting } from '../lib/notifications';
import { SessionProvider, useSession } from '../lib/session';
import { needsClose } from '../lib/sheets';
import { Button, colors, T, ToastProvider } from '../ui';

// Expo's development client can retain a floating gear from a previous launch.
if (__DEV__) requireOptionalNativeModule<{setToolsButtonVisible: (visible:boolean)=>void}>('ExpoDevMenu')?.setToolsButtonVisible(false);
SplashScreen.preventAutoHideAsync().catch(() => {});

// A link that opens the app cold still has the tabs underneath, so there is a way back.
export const unstable_settings = { anchor: '(tabs)' };

const sheet = { headerShown: false, presentation: 'formSheet' as const, sheetAllowedDetents: [0.5, 1], sheetGrabberVisible: true, contentStyle: { backgroundColor: colors.bg } };

const close = { headerLeft: () => <Press accessibilityRole="button" onPress={() => router.back()} style={{ minHeight: 44, minWidth: 44, paddingHorizontal: 8, justifyContent: 'center' }}><T maxFontSizeMultiplier={1.35}>Close</T></Press> };

function Gate() {
  const { signedIn, updateRequired, api } = useSession();
  // A font that will not load never holds the app back: it opens in the phone's own.
  const [loaded, failed] = useFonts({ Geist: require('../../assets/fonts/Geist-Regular.ttf') }), ready = signedIn !== undefined && (loaded || !!failed);
  useNotificationRouting(signedIn === true);

  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => {});
    // Refresh the push token on launch only if permission was already given. Never prompts here.
    if (signedIn) registerDevice(api, false).catch(() => {});
  }, [ready, signedIn, api]);

  // Keep the icon badge in step with the inbox whenever the app comes to the front.
  useEffect(() => {
    if (!signedIn) return;
    const sync = () => api.get<{ unread: number }>('/notifications?limit=1').then((r) => setBadge(r.unread)).catch(() => {});
    sync();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && sync());
    return () => sub.remove();
  }, [signedIn, api]);

  if (!ready) return null;
  if (updateRequired)
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, justifyContent: 'center', padding: 24, gap: 16 }}>
        <T v="title">Please update AI Distribution to keep going.</T>
        {!!config.appStoreId && (
          <Button variant="primary" label="Open the App Store" onPress={() => Linking.openURL(`itms-apps://apps.apple.com/app/id${config.appStoreId}`)} />
        )}
      </View>
    );

  return (
    <Stack screenOptions={({ navigation, route }) => ({ ...stackOptions, ...(needsClose(navigation.getState().routes, route.key) && close) })}>
      <Stack.Screen name="index" options={{headerShown:false}}/>
      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="notifications" options={{ ...sheet, sheetAllowedDetents: [1], headerShown:true, title: 'Inbox' }} />
        <Stack.Screen name="kit/index" options={{ title: 'Content' }} />
        <Stack.Screen name="profile" options={{ title: 'Me' }} />
        <Stack.Screen name="balance" options={{ title: 'Earnings' }} />
        <Stack.Screen name="plan/index" options={{ title: 'Your posts' }} />
        <Stack.Screen name="kit/[id]" options={{ title: 'Post' }} />
        <Stack.Screen name="script/[id]" options={{ title: 'Script' }} />
        <Stack.Screen name="for-you" options={{ title: 'For you' }} />
        <Stack.Screen name="plan/[id]" options={{ title: '' }} />
        <Stack.Screen name="send" options={{ ...close, title: 'Send for approval', presentation: 'modal' }} />
        <Stack.Screen name="results" options={{ title: 'Results' }} />
        <Stack.Screen name="settings" options={{ title: 'Settings' }} />
        <Stack.Screen name="training" options={{ title: 'Training' }} />
        <Stack.Screen name="celebrate" options={{ headerShown: false, presentation: 'fullScreenModal', animation: 'fade', gestureEnabled: false, contentStyle: { backgroundColor: colors.bg } }} />
        <Stack.Screen name="posts/[kind]/[id]" options={{ title: 'Post details' }} />
        <Stack.Screen name="payouts/[id]" options={sheet} />
        <Stack.Screen name="earnings-entry" options={sheet} />
        <Stack.Screen name="payout-request" options={{ ...sheet, sheetAllowedDetents: [0.72, 1], contentStyle: { backgroundColor: '#1c1c1e' } }} />
        <Stack.Screen name="links" options={{ title: 'Your link' }} />
        <Stack.Screen name="leaderboard" options={{ title: 'Leaderboard' }} />
        <Stack.Screen name="offer" options={{ title: 'Know the offer' }} />
        <Stack.Screen name="workshop" options={{ title: 'Workshop' }} />
        <Stack.Screen name="disclosure" options={{ title: 'Disclosure' }} />
        <Stack.Screen name="lessons/[id]" options={{ title: 'Lesson' }} />
        <Stack.Screen name="onboarding/agreement" options={{ title: 'Creator agreement' }} />
        <Stack.Screen name="onboarding/rules" options={{ title: 'Rules' }} />
        <Stack.Screen name="onboarding/notifications" options={{ title: 'Notifications' }} />
        <Stack.Screen name="me/accounts" options={{ title: 'Social accounts' }} />
        <Stack.Screen name="me/payout" options={{ title: 'Payout details' }} />
        <Stack.Screen name="me/notifications" options={{ title: 'Notifications' }} />
        <Stack.Screen name="me/delete" options={{ title: 'Delete account' }} />
      </Stack.Protected>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="sign-in" options={{ headerShown: false }} />
      </Stack.Protected>
      <Stack.Screen name="m/auth" options={{ headerShown: false }} />
      <Stack.Screen name="+not-found" options={{ headerShown: false }} />
    </Stack>
  );
}

export default function Root() {
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.bg }}>
      <SafeAreaProvider><ThemeProvider value={DarkTheme}>
        <SessionProvider>
          <ToastProvider>
            <StatusBar style="light" />
            <Gate />
          </ToastProvider>
        </SessionProvider>
      </ThemeProvider></SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
