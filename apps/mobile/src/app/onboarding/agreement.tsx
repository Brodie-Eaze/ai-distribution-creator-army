import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { OnboardShell, RuleCards } from '../../components/onboarding';
import { ruleCards, summarise } from '../../lib/agreement';
import { useAction, useApi } from '../../lib/hooks';
import { useSession } from '../../lib/session';
import { colors, haptic, LoadError, Markdown, Screen, Skeleton, T, useToast } from '../../ui';

type Agreement = { version: string; text_markdown: string; accepted_at: string | null; checklist: Record<string, boolean>; disclosure_markdown: string };

export default function AgreementScreen() {
  const { api } = useSession();
  const toast = useToast();
  const a = useApi<Agreement>('/onboarding/agreement');
  const act = useAction();
  const [agreed, setAgreed] = useState(false);
  const [full, setFull] = useState(false);
  const d = a.data;

  if (!d)
    return (
      <Screen edges={['bottom']}>
        <LoadError error={a.error} updatedAt={a.updatedAt} onRetry={a.reload} />
        <Skeleton lines={10} />
      </Screen>
    );

  const sum = summarise(d.text_markdown);
  const done = !!d.accepted_at;
  const accept = async () => {
    // One consent covers every item the server lists. The server still receives each key.
    const checklist = Object.fromEntries(Object.keys(d.checklist).map((k) => [k, true]));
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
      ctaDisabled={!done && !agreed}
      busy={act.busy}
      error={act.error?.message}
    >
      <View style={{ gap: 10 }}>
        {sum.intro.map((t, i) => <T key={i} maxFontSizeMultiplier={1.4} style={{ fontSize: 16, lineHeight: 23 }}>{t}</T>)}
        {sum.bullets.map((t, i) => (
          <View key={i} style={styles.point}>
            <T v="small" allowFontScaling={false} style={styles.num}>{i + 1}</T>
            <T maxFontSizeMultiplier={1.4} style={{ flex: 1, fontSize: 16, lineHeight: 22 }}>{t}</T>
          </View>
        ))}
      </View>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: full }} onPress={() => { haptic.select(); setFull((v) => !v); }} style={styles.more} hitSlop={8}>
        <T style={{ fontWeight: '600' }}>{full ? 'Hide the full agreement' : 'Read the full agreement'}</T>
      </Pressable>
      {full && <View style={styles.full}><Markdown text={d.text_markdown} /></View>}

      <T v="h2" style={{ marginTop: 32, marginBottom: 14 }} accessibilityRole="header">Posting rules</T>
      <RuleCards items={ruleCards(d.disclosure_markdown)} />

      {done ? (
        <T muted style={{ marginTop: 24 }}>{`Accepted ${new Date(d.accepted_at!).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })}.`}</T>
      ) : (
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: agreed }}
          onPress={() => { haptic.select(); setAgreed((v) => !v); }}
          style={styles.consent}
        >
          <View style={[styles.box, agreed && styles.boxOn]}>{agreed && <T style={styles.tick} allowFontScaling={false}>{'✓'}</T>}</View>
          <T maxFontSizeMultiplier={1.4} style={{ flex: 1, fontSize: 16, lineHeight: 22 }}>I have read this, I will show #ad on every paid post, and I will post in my own voice.</T>
        </Pressable>
      )}
    </OnboardShell>
  );
}

const styles = StyleSheet.create({
  point: { flexDirection: 'row', gap: 14, alignItems: 'flex-start', paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  num: { width: 24, height: 24, borderRadius: 12, textAlign: 'center', lineHeight: 24, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.12)', fontWeight: '700' },
  more: { minHeight: 44, justifyContent: 'center', marginTop: 8 },
  full: { marginTop: 4, borderRadius: 14, backgroundColor: colors.card, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  consent: { flexDirection: 'row', gap: 14, alignItems: 'center', marginTop: 28, padding: 16, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.06)', minHeight: 64 },
  box: { width: 26, height: 26, borderRadius: 13, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.4)', alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: colors.pink, borderColor: colors.pink },
  tick: { color: '#fff', fontSize: 14, fontWeight: '800' },
});
