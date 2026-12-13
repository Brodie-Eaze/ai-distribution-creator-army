import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { Press, ProgressRing } from '../../../components/glow';
import { StepUpSheet } from '../../../components/stepup';
import { config } from '../../../lib/config';
import { useAction, useApi } from '../../../lib/hooks';
import { useSession } from '../../../lib/session';
import type { Me, Results } from '../../../lib/types';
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
  SwitchRow,
  T,
  useToast,
} from '../../../ui';

// Everything that used to crowd Me: profile, links, notifications, rules, legal, sign out.
export default function MeTab() {
  const { api, signOut } = useSession();
  const me = useApi<Me>('/me');
  const results = useApi<Results>('/results?range=all');
  const toast = useToast();
  const act = useAction();
  const [nameOpen, setNameOpen] = useState(false);
  const [name, setName] = useState('');
  const [everywhere, setEverywhere] = useState(false);
  const m = me.data;
  const level = results.data?.milestones.filter((x) => x.done).length ?? 0;
  const goal = results.data?.milestones.find((x) => x.next) ?? results.data?.milestones.find((x) => !x.done);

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
    <Screen transparent edges={[]} onRefresh={() => Promise.all([me.refresh(), results.refresh()])} refreshing={me.refreshing}>
      <LoadError error={me.error} updatedAt={me.updatedAt} onRetry={me.reload} />
      {!m ? (
        <Skeleton lines={8} />
      ) : (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 20, marginBottom: 14 }}>
            <Pressable accessibilityRole="button" accessibilityLabel={`Level ${level}, leaderboard`} onPress={() => router.push('/leaderboard')}>
              <ProgressRing pct={goal ? goal.have / goal.target : 1} size={88} stroke={4}>
                <View style={{ width: 74, height: 74, borderRadius: 37, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' }}>
                  <T style={{ fontSize: 26, fontWeight: '300', color: colors.ink, letterSpacing: 0.5, paddingHorizontal: 6 }}>
                    {m.display_name.trim().split(/\s+/).slice(0, 2).map((s) => s[0]).join('').toUpperCase()}
                  </T>
                </View>
              </ProgressRing>
            </Pressable>
            <View style={{ flex: 1, flexDirection: 'row' }}>
              {([['Clicks', results.data?.current.clicks], ['Sign-ups', results.data?.current.registrations], ['Partners', results.data?.current.partners]] as const).map(([l, n]) => (
                <View key={l} style={{ flex: 1, alignItems: 'center' }}>
                  <T style={{ fontWeight: '200', fontSize: 28, lineHeight: 34, letterSpacing: -0.6, color: colors.ink, fontVariant: ['tabular-nums'] }}>{(n ?? 0).toLocaleString('en-AU')}</T>
                  <T v="caption" muted>{l}</T>
                </View>
              ))}
            </View>
          </View>
          <T style={{ fontSize: 26, lineHeight: 32, fontWeight: '300', letterSpacing: -0.5 }}>{m.display_name}</T>
          <T v="sub" muted>@{m.code} · Level {level}{goal ? ` · ${goal.have}/${goal.target} ${goal.label.replace(/^\d+\s*/, '')}` : ''}</T>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 14, marginBottom: 24 }}>
            <Press accessibilityRole="button" onPress={() => { setName(m.display_name); setNameOpen(true); }} style={styles.pill}><T v="sub" style={{ fontWeight: '600' }}>Edit profile</T></Press>
            <Press accessibilityRole="button" onPress={() => router.push('/leaderboard')} style={styles.pill}><T v="sub" style={{ fontWeight: '600' }}>Leaderboard</T></Press>
          </View>
          <Section title="Account">
            <Row first icon="building.columns" title="Payout details" onPress={() => router.push('/me/payout')} />
            <Row icon="person.2" title="Social accounts" onPress={() => router.push('/me/accounts')} />
            <Row icon="link" title="Your links" onPress={() => router.push('/links')} />
            <SwitchRow
              label="Show on leaderboard"
              value={m.leaderboard_visible}
              onChange={(v) => patch({ leaderboard_visible: v }, 'Visibility saved')}
            />
          </Section>
          <Section title="Learn">
            <Row first icon="play.rectangle" title="Training" onPress={() => router.push('/training')} />
            <Row icon="checkmark.shield" title="Rules" onPress={() => router.push('/onboarding/rules')} />
            <Row icon="number" title="Disclosure" onPress={() => router.push('/disclosure')} />
          </Section>
          <Section>
            <Row first title="Notifications" icon="bell" onPress={() => router.push('/me/notifications')} />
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

const styles = StyleSheet.create({ pill: { flex: 1, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.32)' } });
