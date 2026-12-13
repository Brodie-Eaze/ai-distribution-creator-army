import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import type { Api } from './api';
import { config } from './config';
import { routeFromNotificationData } from './deeplinks';
import { landing } from './land';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: true,
  }),
});

export type PushStatus = 'granted' | 'denied' | 'undetermined';

export async function pushStatus(): Promise<PushStatus> {
  const p = await Notifications.getPermissionsAsync();
  return p.granted ? 'granted' : p.canAskAgain ? 'undetermined' : 'denied';
}

/**
 * Registers this device for push. `ask` shows the iOS prompt; it is only true after the creator has a reason
 * to want notifications (onboarding step 3 or the switch in Me), never on launch.
 */
export async function registerDevice(api: Api, ask: boolean): Promise<'registered' | 'denied' | 'unavailable'> {
  if (!Device.isDevice) return 'unavailable';
  let perm = await Notifications.getPermissionsAsync();
  if (!perm.granted && ask && perm.canAskAgain) {
    perm = await Notifications.requestPermissionsAsync({
      ios: { allowAlert: true, allowBadge: true, allowSound: true },
    });
  }
  if (!perm.granted) return 'denied';
  const projectId =
    (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId ??
    Constants.easConfig?.projectId;
  if (!projectId) return 'unavailable'; // shortcut: needs `eas init` before push works, see app.json extra.todo
  const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
  const intl = Intl.DateTimeFormat().resolvedOptions();
  await api.post('/devices', {
    platform: Platform.OS,
    push_token: token,
    provider: 'expo',
    app_version: config.appVersion,
    locale: intl.locale,
    time_zone: intl.timeZone,
  });
  return 'registered';
}

/** Opens the right screen when a push is tapped, whether the app was cold, backgrounded or open. */
export function useNotificationRouting(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const sub = Notifications.addNotificationReceivedListener(notification => {
      const route = routeFromNotificationData(notification.request.content.data);
      if (route?.startsWith('/celebrate') && AppState.currentState === 'active' && !landing.active) router.navigate(route);
    });
    return () => sub.remove();
  }, [enabled]);
  const response = Notifications.useLastNotificationResponse();
  const handled = useRef<string | null>(null);
  useEffect(() => {
    if (!enabled || !response || landing.active) return; // landAfterSignIn handles a push held across sign-in
    const id = response.notification.request.identifier;
    if (handled.current === id) return;
    handled.current = id;
    const route = routeFromNotificationData(response.notification.request.content.data);
    if (route) router.push(route as never);
    Notifications.clearLastNotificationResponse();
  }, [enabled, response]);
}

export function setBadge(n: number) {
  Notifications.setBadgeCountAsync(n).catch(() => {});
}

/** Local reminder that opens a kit piece with its caption ready to copy. Returns false when notifications are off. */
export async function remindToPost(item: { id: string; title: string }, at: Date): Promise<boolean> {
  let perm = await Notifications.getPermissionsAsync();
  if (!perm.granted && perm.canAskAgain) perm = await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: true } });
  if (!perm.granted) return false;
  await Notifications.scheduleNotificationAsync({
    content: { title: 'Time to post', body: item.title, data: { url: `creatorarmy://kit/${item.id}` } },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at },
  });
  return true;
}

