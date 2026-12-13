import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import type { Api } from './api';
import { routeFromNotificationData } from './deeplinks';
import type { Me } from './types';

/** True while sign-in is deciding where to land. useNotificationRouting waits so the two never race. */
export const landing = { active: false };

/**
 * Signs in, then sends a creator who has not finished steps 1 and 2 straight into them. A push tapped while
 * signed out opens only after landing, and only when no onboarding step is due.
 */
export async function landAfterSignIn(api: Api, signIn: () => Promise<void>) {
  landing.active = true;
  try {
    await signIn();
    let next: string | undefined;
    try {
      const me = await api.get<Me>('/me');
      const step = me.path.steps.find((s) => !s.done && (s.key === 'agreement' || s.key === 'rules'));
      next = step && (step.key === 'agreement' ? '/onboarding/agreement' : '/onboarding/rules');
    } catch {
      // Land on Home; onboarding shows again from the path card.
    }
    router.replace(next ?? '/post');
    const held = Notifications.getLastNotificationResponse();
    if (held) {
      const route = next ? null : routeFromNotificationData(held.notification.request.content.data);
      if (route) router.push(route as never);
      Notifications.clearLastNotificationResponse();
    }
  } finally {
    landing.active = false;
  }
}
