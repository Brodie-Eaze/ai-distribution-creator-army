import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { OnboardShell } from '../../components/onboarding';
import { registerDevice } from '../../lib/notifications';
import { useSession } from '../../lib/session';
import { colors, haptic, T, useToast } from '../../ui';

const WHAT = [
  ['Someone signs up', 'Know the moment a workshop sign-up comes from your link.'],
  ['A new post is ready', 'Your next pick is waiting when you are.'],
  ['You get paid', 'Sales and payouts, the second they happen.'],
];

// Step 3. The iOS prompt only appears after the creator taps "Turn on notifications" here, never on launch.
export default function TurnOnNotifications() {
  const { api } = useSession();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  // Home goes under Links so the last setup step has a way back.
  const done = () => { router.replace('/home'); router.push('/links'); };

  const turnOn = async () => {
    setBusy(true);
    const r = await registerDevice(api, true).catch(() => 'unavailable' as const);
    setBusy(false);
    if (r === 'registered') { haptic.success(); toast('Notifications are on'); }
    else if (r === 'denied') toast('You can turn them on later in Me, Notifications');
    else toast('Notifications could not be set up. Try again in Me, Notifications.');
    done();
  };

  return (
    <OnboardShell step={3} title="Never miss a sign-up" lead="Turn on notifications. You choose each topic later in Me." cta="Turn on notifications" onCta={turnOn} busy={busy} secondary="Not now" onSecondary={done}>
      <View>
        {WHAT.map(([t, b], i) => (
          <View key={t} style={[styles.row, i > 0 && styles.sep]}>
            <T style={{ fontSize: 17, fontWeight: '600' }}>{t}</T>
            <T muted style={{ marginTop: 2 }}>{b}</T>
          </View>
        ))}
      </View>
    </OnboardShell>
  );
}

const styles = StyleSheet.create({
  row: { paddingVertical: 16 },
  sep: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
});
