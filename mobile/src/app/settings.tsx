import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { Linking, View } from 'react-native';
import { StepUpSheet } from '../components/stepup';
import { config } from '../lib/config';
import { useAction, useApi } from '../lib/hooks';
import { useSession } from '../lib/session';
import type { Me } from '../lib/types';
import { Button, colors, Field, LoadError, Row, Screen, Section, Sheet, Skeleton, space, SwitchRow, T, useToast } from '../ui';

// Everything that used to crowd Me: profile, links, notifications, rules, legal, sign out.
export default function Settings() {
  const { api, signOut } = useSession();
  const me = useApi<Me>('/me');
  const toast = useToast();
  const act = useAction();
  const [nameOpen, setNameOpen] = useState(false);
  const [name, setName] = useState('');
  const [everywhere, setEverywhere] = useState(false);
  const m = me.data;

  const patch = async (body: Partial<Me>, ok: string) => {
    const r = await act.run(() => api.patch<Me>('/me', body));
    if (r) {
      me.replace(r);
      setNameOpen(false);
      toast(ok);
    } else toast(act.error?.message ?? 'Could not save', false);
  };

  return (
    <Screen edges={[]} onRefresh={me.refresh} refreshing={me.refreshing}>
      <LoadError error={me.error} updatedAt={me.updatedAt} onRetry={me.reload} />
      {!m ? (
        <Skeleton lines={8} />
      ) : (
        <>
          <Row first icon="user" title={m.display_name} subtitle="Your name" onPress={() => (setName(m.display_name), setNameOpen(true))} />
          <SwitchRow label="Show me on the leaderboard" value={m.leaderboard_visible} onChange={(v) => patch({ leaderboard_visible: v }, v ? 'Your name shows on the leaderboard' : 'You show as Hidden creator')} />
          <Row icon="link" title="Links" onPress={() => router.push('/links')} />
          <Row icon="users" title="Connected accounts" onPress={() => router.push('/me/accounts')} />
          <Row icon="bell" title="Notifications" onPress={() => router.push('/me/notifications')} />

          <Section>
            <Row first icon="info" title="Posting rules" onPress={() => router.push('/disclosure')} />
            <Row icon="megaphone" title="Know the offer" onPress={() => router.push('/offer')} />
            <Row icon="book" title="Creator agreement" onPress={() => router.push('/onboarding/agreement')} />
            {!!config.privacyUrl && <Row icon="eye" title="Privacy policy" onPress={() => WebBrowser.openBrowserAsync(config.privacyUrl)} />}
            {!!config.termsUrl && <Row icon="key" title="Terms" onPress={() => WebBrowser.openBrowserAsync(config.termsUrl)} />}
            {!!config.supportEmail && <Row icon="alert" title="Contact the team" onPress={() => Linking.openURL(`mailto:${config.supportEmail}`)} />}
          </Section>

          <Section>
            <Row first icon="logout" title="Sign out" onPress={() => signOut()} chevron={false} />
            <Row icon="logout" title="Sign out everywhere" onPress={() => setEverywhere(true)} chevron={false} />
            <Row icon="x" title="Delete account" titleColor={colors.danger} onPress={() => router.push('/me/delete')} />
          </Section>

          <Sheet visible={nameOpen} title="Your name" onClose={() => setNameOpen(false)}>
            <Field label="Name" value={name} onChangeText={setName} maxLength={60} autoCapitalize="words" error={act.error?.message} autoFocus />
            <Button style={{ marginTop: space.lg }} variant="primary" label="Save" disabled={!name.trim()} busy={act.busy} onPress={() => patch({ display_name: name.trim() }, 'Name saved')} />
          </Sheet>

          <StepUpSheet
            visible={everywhere}
            purpose="sign_out_everywhere"
            title="Sign out everywhere"
            action="Sign out everywhere"
            onClose={() => setEverywhere(false)}
            onCode={async (code) => {
              await api.post('/auth/sign-out-everywhere', { step_up_code: code });
              await signOut({ remote: false, notice: 'You are signed out on every device.' });
            }}
          >
            <T muted>Every phone and browser, this one too.</T>
          </StepUpSheet>
          <View style={{ height: space.xl }} />
        </>
      )}
    </Screen>
  );
}
