import { useEffect, useState } from 'react';
import { Linking } from 'react-native';
import { useAction, useApi } from '../../lib/hooks';
import { pushStatus, registerDevice, type PushStatus } from '../../lib/notifications';
import { useSession } from '../../lib/session';
import type { Prefs } from '../../lib/types';
import { Banner, Button, LoadError, Screen, Section, Skeleton, space, SwitchRow, T, useToast } from '../../ui';

export default function NotificationPrefs() {
  const { api } = useSession();
  const toast = useToast();
  const prefs = useApi<Prefs>('/notification-preferences');
  const act = useAction();
  const [status, setStatus] = useState<PushStatus | null>(null);
  // If permission is already on, re-send this device's token in case an earlier attempt failed offline.
  useEffect(() => {
    pushStatus()
      .then(async (s) => {
        setStatus(s);
        if (s !== 'granted') return;
        const r = await registerDevice(api, false).catch(() => 'unavailable' as const);
        if (r !== 'registered') toast('Notifications are not reaching this phone yet. Open this screen again later to retry.');
      })
      .catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (body: { show_amounts?: boolean; topics?: Record<string, boolean> }) => {
    const r = await act.run(() => api.put<Prefs>('/notification-preferences', body));
    if (r) prefs.replace(r);
    else toast(act.error?.message ?? 'Could not save');
  };

  const turnOn = async () => {
    const r = await registerDevice(api, true).catch(() => 'unavailable' as const);
    setStatus(await pushStatus());
    toast(r === 'registered' ? 'Notifications are on' : r === 'denied' ? 'Notifications are off in Settings' : 'Notifications could not be set up. Try again later.');
  };

  const d = prefs.data;
  return (
    <Screen edges={[]}>
      <LoadError error={prefs.error} updatedAt={prefs.updatedAt} onRetry={prefs.reload} />
      {status === 'denied' && (
        <>
          <Banner text="Notifications are turned off for this app in iOS Settings. Everything still lands in your inbox." />
          <Button small label="Open Settings" onPress={() => Linking.openSettings()} />
        </>
      )}
      {status === 'undetermined' && <Button variant="primary" label="Turn on notifications" onPress={turnOn} />}
      {!d ? (
        <Skeleton lines={8} />
      ) : (
        <>
          <Section title="Send me">
            {d.topics.map((t) => (
              <SwitchRow
                key={t.key}
                label={t.label}
                value={t.enabled}
                disabled={t.locked}
                note={t.locked ? 'Always on for your security' : undefined}
                onChange={(v) => save({ topics: { [t.key]: v } })}
              />
            ))}
          </Section>
          <Section title="Privacy">
            <SwitchRow
              label="Show amounts in notifications"
              note="Off keeps commission figures off your lock screen."
              value={d.show_amounts}
              onChange={(v) => save({ show_amounts: v })}
            />
          </Section>
          <T v="small" muted style={{ marginTop: space.lg }}>Every notification is also kept in your inbox.</T>
        </>
      )}
    </Screen>
  );
}
