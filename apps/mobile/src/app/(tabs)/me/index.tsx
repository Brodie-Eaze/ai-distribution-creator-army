import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { Press } from '../../../components/glow';
import { Avatar } from '../../../components/home';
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
    <Screen tab title="Me" edges={[]} onRefresh={() => Promise.all([me.refresh(), results.refresh()])} refreshing={me.refreshing}>
      <LoadError error={me.error} updatedAt={me.updatedAt} onRetry={me.reload} />
      {!m ? (
        <Skeleton lines={8} />
      ) : (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 20, marginBottom: 14 }}>
            <Pressable accessibilityRole="button" accessibilityLabel={`Level ${level}, leaderboard`} onPress={() => router.push('/leaderboard')}>
              <Avatar uri={me.data?.photo_url} size={88} stroke={4} ring={goal ? goal.have / goal.target : 1} />
            </Pressable>
            <View style={{ flex: 1, flexDirection: 'row' }}>
              {([['Clicks', results.data?.current.clicks], ['Sign-ups', results.data?.current.registrations], ['Partners', results.data?.current.partners]] as const).map(([l, n]) => (
                <View key={l} style={{ flex: 1, alignItems: 'center' }}>
                  <T style={{ fontWeight: '300', fontSize: 24, lineHeight: 30, color: colors.ink, fontVariant: ['tabular-nums'] }}>{n == null ? '-' : n.toLocaleString('en-AU')}</T>
                  <T v="caption" muted>{l}</T>
                </View>
              ))}
            </View>
          </View>
          <T v="h2" style={{ fontWeight: '700' }}>{m.display_name}</T>
          <T v="sub" muted>@{m.code}</T>
          <Pressable accessibilityRole="button" accessibilityLabel={`Level ${level}${goal ? `, ${goal.have} of ${goal.target} ${goal.label.replace(/^\d+\s*/, '')}` : ''}. Leaderboard`} onPress={() => router.push('/leaderboard')} style={{ marginTop: 14 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 }}>
              <T v="small" style={{ fontWeight: '600' }}>Level {level}</T>
              {goal && <T v="small" muted>{`${goal.have}/${goal.target} ${goal.label.replace(/^\d+\s*/, '')}`}</T>}
            </View>
            <View style={styles.track}>
              <Svg width={`${Math.round(Math.min(1, goal ? goal.have / goal.target : 1) * 100)}%`} height={4}>
                <Defs><LinearGradient id="lvl" x1="0" y1="0" x2="1" y2="0"><Stop offset="0" stopColor={colors.grad[0]} /><Stop offset="0.5" stopColor={colors.grad[1]} /><Stop offset="1" stopColor={colors.grad[2]} /></LinearGradient></Defs>
                <Rect width="100%" height={4} rx={2} fill="url(#lvl)" />
              </Svg>
            </View>
          </Pressable>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 20, marginBottom: 24 }}>
            <Press accessibilityRole="button" onPress={() => { setName(m.display_name); setNameOpen(true); }} style={styles.pill}><T v="sub" style={{ fontWeight: '700' }}>Edit profile</T></Press>
            <Press accessibilityRole="button" onPress={() => router.push('/leaderboard')} style={styles.pill}><T v="sub" style={{ fontWeight: '700' }}>Leaderboard</T></Press>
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
            <Row icon="sparkles" title="Know the offer" onPress={() => router.push('/offer')} />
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
          </StepUpSheet>
          <View style={{ height: space.xl }} />
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  track: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.12)', overflow: 'hidden' },
  pill: { flex: 1, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)' } });
