import '../../global.css';
import { requireOptionalNativeModule } from 'expo';
import { DarkTheme, router, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { PortalHost } from '@rn-primitives/portal';
import { useEffect } from 'react';
import { AppState, Linking, Platform, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { stackOptions } from '../ui/theme';
import { config } from '../lib/config';
import { registerDevice, setBadge, useNotificationRouting } from '../lib/notifications';
import { SessionProvider, useSession } from '../lib/session';
import { Button, colors, T, ToastProvider } from '../ui';

// Expo's development client can retain a floating gear from a previous launch.
if (__DEV__) requireOptionalNativeModule<{setToolsButtonVisible: (visible:boolean)=>void}>('ExpoDevMenu')?.setToolsButtonVisible(false);
SplashScreen.preventAutoHideAsync().catch(() => {});

const sheet = { headerShown: false, presentation: 'formSheet' as const, sheetAllowedDetents: [0.5, 1], sheetGrabberVisible: true, contentStyle: { backgroundColor: colors.bg } };

function Gate() {
  const { signedIn, updateRequired, api, previewName, notice } = useSession();
  useNotificationRouting(signedIn === true);

  useEffect(() => {
    if (signedIn !== undefined) SplashScreen.hideAsync().catch(() => {});
    // Refresh the push token on launch only if permission was already given. Never prompts here.
    if (signedIn) registerDevice(api, false).catch(() => {});
  }, [signedIn, api]);

  // Keep the icon badge in step with the inbox whenever the app comes to the front.
  useEffect(() => {
    if (!signedIn) return;
    const sync = () => api.get<{ unread: number }>('/notifications?limit=1').then((r) => setBadge(r.unread)).catch(() => {});
    sync();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && sync());
    return () => sub.remove();
  }, [signedIn, api]);

  if (signedIn === undefined) return null;
  if (Platform.OS === 'web' && !signedIn) return <View style={{ flex: 1, backgroundColor: colors.bg, justifyContent: 'center', padding: 24, gap: 16 }}><T>Open this from the console Preview page</T>{notice && <T muted>{notice}</T>}</View>;
  if (updateRequired)
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, justifyContent: 'center', padding: 24, gap: 16 }}>
        <T v="title">Please update AI Distribution to keep going.</T>
        {!!config.appStoreId && (
          <Button variant="primary" label="Open the App Store" onPress={() => Linking.openURL(`itms-apps://apps.apple.com/app/id${config.appStoreId}`)} />
        )}
      </View>
    );

  const navigation = (
    <Stack screenOptions={stackOptions}>
      <Stack.Screen name="index" options={{headerShown:false}}/>
      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="notifications" options={{ title: 'Inbox' }} />
        <Stack.Screen name="kit/[id]" options={{ title: 'Post' }} />
        <Stack.Screen name="settings" options={{ title: 'Settings' }} />
        <Stack.Screen name="celebrate" options={sheet} />
        <Stack.Screen name="payouts/[id]" options={sheet} />
        <Stack.Screen name="earnings-entry" options={sheet} />
        <Stack.Screen name="earnings" options={{ title: 'Commission' }} />
        <Stack.Screen name="payout-request" options={sheet} />
        <Stack.Screen name="links" options={{ title: 'Links' }} />
        <Stack.Screen name="workshop" options={{ title: 'Workshop' }} />
        <Stack.Screen name="leaderboard" options={{ title: 'Leaderboard' }} />
        <Stack.Screen name="disclosure" options={{ title: 'Posting rules', presentation: 'modal', headerRight: () => <Button small variant="ghost" label="Done" onPress={() => router.back()} /> }} />
        <Stack.Screen name="onboarding/agreement" options={{ title: 'Agreement' }} />
        <Stack.Screen name="onboarding/rules" options={{ title: 'Rules check' }} />
        <Stack.Screen name="onboarding/notifications" options={{ title: 'Notifications' }} />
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
  return Platform.OS === 'web' ? <View style={{ flex: 1 }}><View style={{ backgroundColor: colors.card, padding: 8 }}><T v="caption">Preview of {previewName}. Read only.</T>{notice && <T v="caption" accessibilityRole="alert">{notice}</T>}</View>{navigation}</View> : navigation;
}

export default function Root() {
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.bg }}>
      <SafeAreaProvider><ThemeProvider value={DarkTheme}>
        <SessionProvider>
          <ToastProvider>
            <StatusBar style="light" />
            <Gate />
            <PortalHost />
          </ToastProvider>
        </SessionProvider>
      </ThemeProvider></SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
