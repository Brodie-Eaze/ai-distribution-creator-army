import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { ZoomIn } from 'react-native-reanimated';
import { Press } from '../../components/glow';
import { OnboardShell, RuleCards } from '../../components/onboarding';
import { acceptBody, canAccept, ruleCards, summarise, type ConsentItem } from '../../lib/agreement';
import { useAction, useApi } from '../../lib/hooks';
import { useSession } from '../../lib/session';
import type { Me } from '../../lib/types';
import { colors, Field, haptic, Icon, LoadError, Markdown, Screen, Sheet, Skeleton, T, useToast } from '../../ui';

// The shape GET /onboarding/agreement returns (backend/lib/mobile-data.js agreement).
type Agreement = { published: boolean; version: string | null; text_markdown: string; summary_markdown: string; accepted: boolean; accepted_at: string | null; consents: ConsentItem[]; disclosure_markdown: string; message?: string };

export default function AgreementScreen() {
  const { api } = useSession();
  const toast = useToast();
  const a = useApi<Agreement>('/onboarding/agreement');
  const me = useApi<Me>('/me');
  const act = useAction();
  const [ticked, setTicked] = useState<Record<string, boolean>>({});
  const [name, setName] = useState('');
  const [tested, setTested] = useState(false);
  const [full, setFull] = useState(false);
  const d = a.data;
  const link = me.data?.main_link || null;

  if (!d)
    return (
      <Screen edges={['bottom']}>
        <LoadError error={a.error} updatedAt={a.updatedAt} onRetry={a.reload} />
        <Skeleton lines={5} />
      </Screen>
    );

  const sum = summarise(d.summary_markdown);
  // accepted is true only for the version in force, so a material update asks again.
  const done = d.accepted;
  // Opened again to read once setup is finished, it goes back to where it was opened.
  const passed = !!me.data?.path.steps.find((s) => s.key === 'rules')?.done;
  const set = (k: string) => (v: boolean) => setTicked((c) => ({ ...c, [k]: v }));
  // Only an opened browser counts as a check. If it cannot open, nothing is marked.
  const testLink = async () => {
    if (!link) return;
    try {
      await WebBrowser.openBrowserAsync(link);
      haptic.success();
      setTested(true);
    } catch {
      toast('Could not open your link. Try again.', false);
    }
  };
  const accept = async () => {
    if (!d.version) return;
    const r = await act.run(() => api.post<Agreement>('/onboarding/agreement', acceptBody(d.version!, name, d.consents, ticked)));
    if (r) {
      haptic.success();
      toast('Agreement accepted');
      // An update accepted later goes back to where it was opened. Setup carries on to the rules.
      if (!passed) router.replace('/onboarding/rules');
      else if (router.canGoBack()) router.back();
      else router.replace('/home');
    } else if (act.error?.status === 409) a.reload();
  };

  const summary = (
    <>
      <View style={{ gap: 8 }}>
        {sum.bullets.map((t, i) => (
          <View key={i} style={styles.point}>
            <T v="small" allowFontScaling={false} style={styles.num}>{i + 1}</T>
            <T maxFontSizeMultiplier={1.4} style={{ flex: 1, fontSize: 14, lineHeight: 20 }}>{t}</T>
          </View>
        ))}
      </View>
      <Press accessibilityRole="button" accessibilityLabel="Read the full agreement" onPress={() => { haptic.select(); setFull(true); }} style={styles.more}>
        <T style={{ flex: 1 }} maxFontSizeMultiplier={1.4}>Read the full agreement</T>
        <Icon name="chevron.right" size={13} color={colors.faint} />
      </Press>
    </>
  );
  const accepted = done && <T muted style={{ marginTop: 24 }}>{`Accepted ${new Date(d.accepted_at!).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })}.`}</T>;
  const whole = (
    <Sheet visible={full} title="Creator agreement" onClose={() => setFull(false)}>
      <Markdown text={d.text_markdown} />
    </Sheet>
  );
  // Setup finished: an ordinary page to read, with Back in its usual place.
  if (done && passed) return <Screen edges={[]} covered={full}>{summary}{accepted}{whole}</Screen>;

  return (
    <OnboardShell
      step={1}
      title="How this works"
      cta={done ? 'Continue' : 'Agree and continue'}
      onCta={done ? () => router.replace('/onboarding/rules') : accept}
      ctaDisabled={!done && (!d.published || !canAccept(name, d.consents, ticked, tested, !!link))}
      busy={act.busy}
      error={act.error?.message}
    >
      {summary}

      <T v="section" style={{ marginTop: 32, marginBottom: 12 }} accessibilityRole="header">Posting rules</T>
      <RuleCards items={ruleCards(d.disclosure_markdown)} />

      {!d.published ? (
        <T muted style={{ marginTop: 24 }}>{d.message || 'The creator agreement is not available yet.'}</T>
      ) : done ? accepted : (
        <View style={{ marginTop: 32, gap: 8 }}>
          {d.consents.map((c) => <ConsentRow key={c.key} checked={!!ticked[c.key]} onChange={set(c.key)} text={c.label} />)}
          <Field label="Type your full name to sign" value={name} onChangeText={setName} autoCapitalize="words" autoComplete="name" textContentType="name" />
          {!!link && (
            <Press
              accessibilityRole="button"
              accessibilityLabel={tested ? 'Test my link. Checked.' : 'Test my link'}
              onPress={() => void testLink()}
              style={styles.consent}
            >
              <View style={[styles.box, tested && styles.boxOn]}>{tested && <T style={styles.tick} allowFontScaling={false}>{'\u2713'}</T>}</View>
              <View style={{ flex: 1 }}>
                <T maxFontSizeMultiplier={1.4} style={{ fontSize: 14, lineHeight: 20 }}>Test my link</T>
                {tested && <T v="small" muted maxFontSizeMultiplier={1.4}>Checked. It opens.</T>}
              </View>
              <Icon name="arrow.up.right" size={14} color={colors.faint} />
            </Press>
          )}
        </View>
      )}

      {whole}
    </OnboardShell>
  );
}

function ConsentRow({ checked, onChange, text }: { checked: boolean; onChange: (v: boolean) => void; text: string }) {
  return (
    <Press accessibilityRole="checkbox" accessibilityState={{ checked }} accessibilityLabel={text} onPress={() => { haptic.select(); onChange(!checked); }} style={styles.consent}>
      <View style={[styles.box, checked && styles.boxOn]}>
        {checked && <Animated.View entering={ZoomIn.springify().damping(12).stiffness(260)}><T style={styles.tick} allowFontScaling={false}>{'\u2713'}</T></Animated.View>}
      </View>
      <T maxFontSizeMultiplier={1.4} style={{ flex: 1, fontSize: 14, lineHeight: 20 }}>{text}</T>
    </Press>
  );
}

const styles = StyleSheet.create({
  point: { flexDirection: 'row', gap: 14, alignItems: 'flex-start', paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  num: { width: 24, height: 24, borderRadius: 12, textAlign: 'center', lineHeight: 24, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.12)' },
  more: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, marginTop: 16, paddingHorizontal: 16, borderRadius: 16, borderCurve: 'continuous', backgroundColor: 'rgba(255,255,255,0.08)' },
  consent: { flexDirection: 'row', gap: 14, alignItems: 'center', padding: 16, borderRadius: 16, borderCurve: 'continuous', backgroundColor: 'rgba(255,255,255,0.06)', minHeight: 64 },
  box: { width: 26, height: 26, borderRadius: 13, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.4)', alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: colors.pink, borderColor: colors.pink },
  tick: { color: '#fff', fontSize: 14 },
});
