import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { ProgressRing } from '../../../components/glow';
import { StepUpSheet } from '../../../components/stepup';
import { config } from '../../../lib/config';
import { useAction, useApi } from '../../../lib/hooks';
import { useSession } from '../../../lib/session';
import type { Home, Me, Results } from '../../../lib/types';
import {
  Button,
  colors,
  Field,
  LoadError,
  Row,
  Screen,
  Section,
  Sheet,
  Skeleton,
  space,
  T,
  useToast,
} from '../../../ui';

// Everything that used to crowd Me: profile, links, notifications, rules, legal, sign out.
export default function MeTab() {
  const { api, signOut } = useSession();
  const me = useApi<Me>('/me');
  const toast = useToast();
  const act = useAction();
  const [nameOpen, setNameOpen] = useState(false);
  const [name, setName] = useState('');
  const [everywhere, setEverywhere] = useState(false);
  const home = useApi<Home>('/home');
  const res = useApi<Results>('/results?range=all');
  const m = me.data;
  const level = res.data?.milestones.filter((x) => x.done).length ?? 0;
  const goal = res.data?.milestones.find((x) => x.next) ?? res.data?.milestones.find((x) => !x.done);
  const stats = [
    { label: 'Level', value: String(level) },
    { label: 'Sign-ups', value: (res.data?.current.registrations ?? 0).toLocaleString('en-AU') },
    { label: 'Sales', value: (res.data?.current.partners ?? 0).toLocaleString('en-AU') },
    { label: 'Rank', value: home.data?.rank.rank != null ? '#' + home.data.rank.rank : '-' },
  ];

  const patch = async (body: Partial<Me>, ok: string) => {
    const r = await act.run(() => api.patch<Me>('/me', body));
    if (r) {
      me.replace(r);
      setNameOpen(false);
      toast(ok);
    } else toast(act.error?.message ?? 'Could not save', false);
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
    <Screen transparent edges={[]} onRefresh={() => Promise.all([me.refresh(), home.refresh(), res.refresh()])} refreshing={me.refreshing}>
      <LoadError error={me.error} updatedAt={me.updatedAt} onRetry={me.reload} />
      {!m ? (
        <Skeleton lines={8} />
      ) : (
        <>
          <View style={styles.profile}>
            <ProgressRing pct={goal ? goal.have / goal.target : 1} size={88} stroke={3}>
              <View style={styles.avatar}>
                <T style={{ fontSize: 24, fontWeight: '600', color: colors.ink }}>
                  {m.display_name.trim().split(/\s+/).slice(0, 2).map((s) => s[0]).join('').toUpperCase()}
                </T>
              </View>
            </ProgressRing>
            <T style={{ marginTop: 12, fontSize: 20, lineHeight: 25, fontWeight: '700' }} numberOfLines={1}>{m.display_name}</T>
            <T v="sub" muted>@{m.code}</T>
            <View style={styles.stats}>
              {stats.map((s) => (
                <View key={s.label} style={{ flex: 1, alignItems: 'center' }}>
                  <T style={{ fontSize: 20, lineHeight: 25, fontWeight: '700', fontVariant: ['tabular-nums'] }}>{s.value}</T>
                  <T v="small" muted>{s.label}</T>
                </View>
              ))}
            </View>
            <Button small label="Edit profile" style={{ alignSelf: 'stretch' }} onPress={() => { setName(m.display_name); setNameOpen(true); }} />
          </View>
          <Section title="Account">
            <Row first title="Payout details" onPress={() => router.push('/me/payout')} />
            <Row title="Your links" onPress={() => router.push('/links')} />
            <Row title="Notifications" onPress={() => router.push('/me/notifications')} />
          </Section>
          <Section title="Posting">
            <Row first title="Rules" onPress={() => router.push('/onboarding/rules')} />
            <Row title="Disclosure" onPress={() => router.push('/disclosure')} />
          </Section>
          <Section title="Support">
            {!!config.supportEmail && (
              <Row title="Contact the team" onPress={() => Linking.openURL('mailto:' + config.supportEmail)} />
            )}
            <Row title="Creator agreement" onPress={() => router.push('/onboarding/agreement')} />
            {!!config.privacyUrl && (
              <Row title="Privacy policy" onPress={() => WebBrowser.openBrowserAsync(config.privacyUrl)} />
            )}
            {!!config.termsUrl && (
              <Row title="Terms" onPress={() => WebBrowser.openBrowserAsync(config.termsUrl)} />
            )}
          </Section>
          <Section>
            <Row first title="Sign out" titleColor={colors.danger} chevron={false} onPress={() => signOut()} />
            <Row
              title="Sign out everywhere"
              titleColor={colors.danger}
              chevron={false}
              onPress={() => setEverywhere(true)}
            />
            <Row title="Delete account" titleColor={colors.danger} onPress={() => router.push('/me/delete')} />
          </Section>

          <Sheet visible={nameOpen} title="Your name" onClose={() => setNameOpen(false)}>
            <Field
              label="Name"
              value={name}
              onChangeText={setName}
              maxLength={60}
              autoCapitalize="words"
              error={act.error?.message}
              autoFocus
            />
            <Button
              style={{ marginTop: space.lg }}
              variant="primary"
              label="Save"
              disabled={!name.trim()}
              busy={act.busy}
              onPress={() => patch({ display_name: name.trim() }, 'Name saved')}
            />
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
    </View>
  );
}

const styles = StyleSheet.create({
  profile: { alignItems: 'center', marginBottom: 20 },
  avatar: { width: 76, height: 76, borderRadius: 38, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' },
  stats: { flexDirection: 'row', alignSelf: 'stretch', marginTop: 18, marginBottom: 16 },
});
