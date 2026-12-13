import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { registerDevice } from '../../lib/notifications';
import { useSession } from '../../lib/session';
import { Button, Row, Section, Screen, space, T, useToast } from '../../ui';

// Step 3. The iOS prompt only appears after the creator taps "Turn on notifications" here, never on launch.
export default function TurnOnNotifications() {
  const { api } = useSession();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const done = () => router.replace('/links');

  const turnOn = async () => {
    setBusy(true);
    const r = await registerDevice(api, true).catch(() => 'unavailable' as const);
    setBusy(false);
    if (r === 'registered') toast('Notifications are on');
    else if (r === 'denied') toast('You can turn them on later in Me, Notifications');
    else toast('Notifications could not be set up. Try again in Me, Notifications.');
    done();
  };

  return (
    <Screen edges={['bottom']}>
      <T v="small" muted>Step 3 of 5</T>
      <Section title="Updates">
        <Row first icon="person.badge.plus" title="Workshop sign-ups"/>
        <Row icon="bolt" title="New posts to share"/>
        <Row icon="dollarsign.circle" title="Payouts"/>
      </Section>
      <T muted style={{ marginTop: space.lg }}>You choose each topic in Me. Everything also lands in your inbox.</T>
      <View style={{ gap: space.sm, marginTop: space.xl }}>
        <Button variant="primary" label="Turn on notifications" busy={busy} onPress={turnOn} />
        <Button variant="ghost" label="Not now" onPress={done} />
      </View>
    </Screen>
  );
}
