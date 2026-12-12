import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState, Linking, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { config } from '../lib/config';
import { registerDevice, setBadge, useNotificationRouting } from '../lib/notifications';
import { SessionProvider, useSession } from '../lib/session';
import { Button, colors, T, ToastProvider } from '../ui';

SplashScreen.preventAutoHideAsync().catch(() => {});

// Native large titles for list screens; they collapse into the bar on scroll.
const large = {
  headerLargeTitleEnabled: true,
  headerLargeTitleStyle: { fontFamily: 'Inter_600SemiBold', color: colors.ink },
  headerLargeTitleShadowVisible: false,
} as const;

function Gate() {
  const { signedIn, updateRequired, api } = useSession();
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
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.bg },
        headerTintColor: colors.ink,
        headerTitleStyle: { fontFamily: 'Inter_600SemiBold', fontSize: 16 },
        headerShadowVisible: false,
        headerBackButtonDisplayMode: 'minimal',
        contentStyle: { backgroundColor: colors.bg },
      }}
    >
      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="notifications" options={{ title: 'Inbox', ...large }} />
        <Stack.Screen name="campaigns/[id]" options={{ title: '' }} />
        <Stack.Screen name="kit/[id]" options={{ title: '' }} />
        <Stack.Screen name="results" options={{ title: 'Results', ...large }} />
        <Stack.Screen name="settings" options={{ title: 'Settings', ...large }} />
        <Stack.Screen name="training" options={{ title: 'Training', ...large }} />
        <Stack.Screen name="celebrate" options={{ headerShown: false, presentation: 'fullScreenModal', animation: 'fade' }} />
        <Stack.Screen name="posts/[kind]/[id]" options={{ title: '' }} />
        <Stack.Screen name="payouts/[id]" options={{ title: 'Payout', ...large }} />
        <Stack.Screen name="submit" options={{ title: 'Send a post', presentation: 'modal' }} />
        <Stack.Screen name="links" options={{ title: 'Links', ...large }} />
        <Stack.Screen name="leaderboard" options={{ title: 'Leaderboard', ...large }} />
        <Stack.Screen name="offer" options={{ title: 'Know the offer', ...large }} />
        <Stack.Screen name="disclosure" options={{ title: 'Posting rules', presentation: 'modal' }} />
        <Stack.Screen name="lessons/[id]" options={{ title: '' }} />
        <Stack.Screen name="onboarding/agreement" options={{ title: 'Agreement', ...large }} />
        <Stack.Screen name="onboarding/rules" options={{ title: '' }} />
        <Stack.Screen name="onboarding/notifications" options={{ title: '' }} />
        <Stack.Screen name="me/accounts" options={{ title: 'Accounts', ...large }} />
        <Stack.Screen name="me/payout" options={{ title: 'Payout details', ...large }} />
        <Stack.Screen name="me/notifications" options={{ title: 'Notifications', ...large }} />
        <Stack.Screen name="me/delete" options={{ title: 'Delete account', ...large }} />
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
  const [fontsLoaded] = useFonts({
    Inter_400Regular: require('@expo-google-fonts/inter/400Regular/Inter_400Regular.ttf'),
    Inter_500Medium: require('@expo-google-fonts/inter/500Medium/Inter_500Medium.ttf'),
    Inter_600SemiBold: require('@expo-google-fonts/inter/600SemiBold/Inter_600SemiBold.ttf'),
  });
  if (!fontsLoaded) return null;
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.bg }}>
      <SafeAreaProvider>
        <SessionProvider>
          <ToastProvider>
            <StatusBar style="light" />
            <Gate />
          </ToastProvider>
        </SessionProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
