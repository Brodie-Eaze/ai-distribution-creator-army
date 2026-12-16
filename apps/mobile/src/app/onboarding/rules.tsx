import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useAction, useApi } from '../../lib/hooks';
import { useSession } from '../../lib/session';
import { Panel, Points } from '../../components/learn';
import { shortDate } from '../../lib/format';
import { OnboardShell, RuleCards } from '../../components/onboarding';
import { Badge, Button, LoadError, Row, Screen, Section, Skeleton, T } from '../../ui';

type Rules = { passed_at: string | null; rules: { title: string; why: string }[]; quiz: { i: number; q: string }[]; pass_mark: number; total: number };
type Graded = { passed: boolean; score: number; total: number; results: { q: string; answer: string; right: boolean; why: string }[] };

export default function RulesCheck() {
  const { api } = useSession();
  const r = useApi<Rules>('/onboarding/rules');
  const act = useAction();
  const [stage, setStage] = useState<'rules' | number | 'done'>('rules');
  const [answers, setAnswers] = useState<Record<string, 'yes' | 'no'>>({});
  const [graded, setGraded] = useState<Graded | null>(null);
  const d = r.data;

  if (!d) return <Screen edges={[]}><LoadError error={r.error} updatedAt={r.updatedAt} onRetry={r.reload} /><Skeleton lines={8} /></Screen>;

  // Passed already: an ordinary page to read, with Back in its usual place.
  if (d.passed_at && !graded)
    return (
      <Screen edges={['bottom']} onRefresh={r.refresh} refreshing={r.refreshing}>
        <T v="large" accessibilityRole="header">{`${d.rules.length} rules for every post`}</T>
        <T muted style={{ marginTop: 4, marginBottom: 18 }}>{`You passed the check on ${shortDate(d.passed_at)}`}</T>
        <Panel><Points numbered items={d.rules.map((x) => ({ title: x.title, body: x.why }))} /></Panel>
      </Screen>
    );

  const answer = async (i: number, a: 'yes' | 'no') => {
    Haptics.selectionAsync().catch(() => {});
    const next = { ...answers, [`q${d.quiz[i].i}`]: a };
    setAnswers(next);
    if (i + 1 < d.quiz.length) return setStage(i + 1);
    const g = await act.run(() => api.post<Graded>('/onboarding/rules', { answers: next }));
    if (g) {
      Haptics.notificationAsync(g.passed ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Warning).catch(() => {});
      setGraded(g);
      setStage('done');
    }
  };

  const twoButtons = (
    <View style={{ gap: 10 }}>
      <Button label="Allowed" busy={act.busy} onPress={() => answer(stage as number, 'yes')} />
      <Button label="Not allowed" busy={act.busy} onPress={() => answer(stage as number, 'no')} />
    </View>
  );

  if (stage === 'rules')
    return (
      <OnboardShell step={2} title="The rules" lead={`Swipe through these. Then ${d.total} quick scenarios. ${d.pass_mark} right to pass.`} cta="Start the check" onCta={() => setStage(0)}>
        <RuleCards items={d.rules.map((x) => ({ title: x.title, body: x.why }))} />
      </OnboardShell>
    );

  if (typeof stage === 'number')
    return (
      <OnboardShell step={2} title={d.quiz[stage].q} lead={`Scenario ${stage + 1} of ${d.quiz.length}`} footer={twoButtons} error={act.error?.message}>
        <Animated.View key={stage} entering={FadeIn.duration(200)} />
      </OnboardShell>
    );

  const g = graded!;
  return (
    <OnboardShell
      step={2}
      title={`${g.passed ? 'You passed.' : 'Not this time.'} ${g.score} of ${g.total} right.`}
      lead={g.passed ? 'Your links are unlocked.' : `You need ${d.pass_mark} right to pass. Read the reasons below and try again.`}
      cta={g.passed ? 'Continue' : 'Try again'}
      onCta={() => {
        if (g.passed) return router.replace('/onboarding/notifications');
        setAnswers({});
        setGraded(null);
        setStage('rules');
        r.reload();
      }}
    >
      <Section>
        {g.results.map((x, i) => (
          <Row key={i} first={!i} title={x.q} subtitle={x.why} right={<Badge label={x.right ? 'Right' : 'Wrong'} tone={x.right ? 'accent' : 'danger'} />} />
        ))}
      </Section>
    </OnboardShell>
  );
}
