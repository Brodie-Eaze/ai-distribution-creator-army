import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { Press } from '../../../components/glow';
import { StepUpSheet } from '../../../components/stepup';
import { config } from '../../../lib/config';
import { useAction, useApi } from '../../../lib/hooks';
import { useSession } from '../../../lib/session';
import type { Me } from '../../../lib/types';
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
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
    <Screen transparent edges={[]} onRefresh={me.refresh} refreshing={me.refreshing}>
      <LoadError error={me.error} updatedAt={me.updatedAt} onRetry={me.reload} />
      {!m ? (
        <Skeleton lines={8} />
      ) : (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16, marginBottom: 24 }}>
            <View style={styles.avatar}>
              <T style={{ fontSize: 24, fontWeight: '300', color: colors.ink }}>
                {m.display_name.trim().split(/\s+/).slice(0, 2).map((s) => s[0]).join('').toUpperCase()}
              </T>
            </View>
            <View style={{ flex: 1 }}>
              <T style={{ fontSize: 24, lineHeight: 30, fontWeight: '300', letterSpacing: -0.5 }} numberOfLines={1}>{m.display_name}</T>
              <T v="sub" muted>@{m.code}</T>
            </View>
            <Press accessibilityRole="button" onPress={() => { setName(m.display_name); setNameOpen(true); }} style={styles.pill}><T v="sub" style={{ fontWeight: '600' }}>Edit</T></Press>
          </View>
          <Section title="Account">
            <Row first icon="building.columns" title="Payout details" onPress={() => router.push('/me/payout')} />
            <Row icon="link" title="Your links" onPress={() => router.push('/links')} />
          </Section>
          <Section title="Posting">
            <Row first icon="checkmark.shield" title="Rules" onPress={() => router.push('/onboarding/rules')} />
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

const styles = StyleSheet.create({ avatar: { width: 64, height: 64, borderRadius: 32, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' }, pill: { paddingHorizontal: 18, height: 36, borderRadius: 20, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.32)' } });
