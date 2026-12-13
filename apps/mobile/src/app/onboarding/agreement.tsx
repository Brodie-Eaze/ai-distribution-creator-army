import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { ZoomIn } from 'react-native-reanimated';
import { Press } from '../../components/glow';
import { OnboardShell, RuleCards } from '../../components/onboarding';
import { buildChecklist, canAccept, ruleCards, summarise, type Consent } from '../../lib/agreement';
import { useAction, useApi } from '../../lib/hooks';
import { useSession } from '../../lib/session';
import type { Me } from '../../lib/types';
import { colors, haptic, Icon, LoadError, Markdown, Screen, Sheet, Skeleton, T, useToast } from '../../ui';

type Agreement = { version: string; text_markdown: string; accepted_at: string | null; checklist: Record<string, boolean>; disclosure_markdown: string };

export default function AgreementScreen() {
  const { api } = useSession();
  const toast = useToast();
  const a = useApi<Agreement>('/onboarding/agreement');
  const me = useApi<Me>('/me');
  const act = useAction();
  const [consent, setConsent] = useState<Consent>({ agree: false, ad: false, link: false });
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

  const sum = summarise(d.text_markdown);
  const done = !!d.accepted_at;
  const set = (k: keyof Consent) => (v: boolean) => setConsent((c) => ({ ...c, [k]: v }));
  // Only an opened browser counts as a check. If it cannot open, nothing is marked.
  const testLink = async () => {
    if (!link) return;
    try {
      await WebBrowser.openBrowserAsync(link);
      haptic.success();
      set('link')(true);
    } catch {
      toast('Could not open your link. Try again.', false);
    }
  };
  const accept = async () => {
    const checklist = buildChecklist(Object.keys(d.checklist), consent);
    const r = await act.run(() => api.post<Agreement>('/onboarding/agreement', { agreement_version: d.version, checklist }));
    if (r) {
      haptic.success();
      toast('Agreement accepted');
      router.replace('/onboarding/rules');
    } else if (act.error?.status === 409) a.reload();
  };

  return (
    <OnboardShell
      step={1}
      title="How this works"
      lead="Read this once. It takes a minute."
      cta={done ? 'Continue' : 'Agree and continue'}
      onCta={done ? () => router.replace('/onboarding/rules') : accept}
      ctaDisabled={!done && !canAccept(consent, !!link)}
      busy={act.busy}
      error={act.error?.message}
    >
      <View style={{ gap: 8 }}>
        {sum.intro.map((t, i) => <T key={i} maxFontSizeMultiplier={1.4} style={{ fontSize: 16, lineHeight: 23 }}>{t}</T>)}
        {sum.bullets.map((t, i) => (
          <View key={i} style={styles.point}>
            <T v="small" allowFontScaling={false} style={styles.num}>{i + 1}</T>
            <T maxFontSizeMultiplier={1.4} style={{ flex: 1, fontSize: 16, lineHeight: 22 }}>{t}</T>
          </View>
        ))}
      </View>

      <Press accessibilityRole="button" accessibilityLabel="Read the full agreement" onPress={() => { haptic.select(); setFull(true); }} style={styles.more}>
        <T style={{ flex: 1, fontWeight: '600' }} maxFontSizeMultiplier={1.4}>Read the full agreement</T>
        <Icon name="chevron.right" size={13} color={colors.faint} />
      </Press>

      <T v="section" style={{ marginTop: 32, marginBottom: 12 }} accessibilityRole="header">Posting rules</T>
      <RuleCards items={ruleCards(d.disclosure_markdown)} />

      {done ? (
        <T muted style={{ marginTop: 24 }}>{`Accepted ${new Date(d.accepted_at!).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })}.`}</T>
      ) : (
        <View style={{ marginTop: 32, gap: 8 }}>
          <ConsentRow checked={consent.agree} onChange={set('agree')} text="I agree to the creator agreement" />
          <ConsentRow checked={consent.ad} onChange={set('ad')} text="I will show #ad on every paid post" />
          {!!link && (
            <Press
              accessibilityRole="button"
              accessibilityLabel={consent.link ? 'Test my link. Checked.' : 'Test my link'}
              onPress={() => void testLink()}
              style={styles.consent}
            >
              <View style={[styles.box, consent.link && styles.boxOn]}>{consent.link && <T style={styles.tick} allowFontScaling={false}>{'\u2713'}</T>}</View>
              <View style={{ flex: 1 }}>
                <T maxFontSizeMultiplier={1.4} style={{ fontSize: 16, lineHeight: 22, fontWeight: '600' }}>Test my link</T>
                <T v="small" muted maxFontSizeMultiplier={1.4}>{consent.link ? 'Checked. It opens.' : 'Opens your link so you can see it works.'}</T>
              </View>
              <Icon name="arrow.up.right" size={14} color={colors.faint} />
            </Press>
          )}
        </View>
      )}

      <Sheet visible={full} title="Creator agreement" onClose={() => setFull(false)}>
        <Markdown text={d.text_markdown} />
      </Sheet>
    </OnboardShell>
  );
}

function ConsentRow({ checked, onChange, text }: { checked: boolean; onChange: (v: boolean) => void; text: string }) {
  return (
    <Press accessibilityRole="checkbox" accessibilityState={{ checked }} accessibilityLabel={text} onPress={() => { haptic.select(); onChange(!checked); }} style={styles.consent}>
      <View style={[styles.box, checked && styles.boxOn]}>
        {checked && <Animated.View entering={ZoomIn.springify().damping(12).stiffness(260)}><T style={styles.tick} allowFontScaling={false}>{'\u2713'}</T></Animated.View>}
      </View>
      <T maxFontSizeMultiplier={1.4} style={{ flex: 1, fontSize: 16, lineHeight: 22 }}>{text}</T>
    </Press>
  );
}

const styles = StyleSheet.create({
  point: { flexDirection: 'row', gap: 14, alignItems: 'flex-start', paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  num: { width: 24, height: 24, borderRadius: 12, textAlign: 'center', lineHeight: 24, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.12)', fontWeight: '700' },
  more: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, marginTop: 16, paddingHorizontal: 16, borderRadius: 16, borderCurve: 'continuous', backgroundColor: 'rgba(255,255,255,0.08)' },
  consent: { flexDirection: 'row', gap: 14, alignItems: 'center', padding: 16, borderRadius: 16, borderCurve: 'continuous', backgroundColor: 'rgba(255,255,255,0.06)', minHeight: 64 },
  box: { width: 26, height: 26, borderRadius: 13, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.4)', alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: colors.pink, borderColor: colors.pink },
  tick: { color: '#fff', fontSize: 14, fontWeight: '800' },
});
