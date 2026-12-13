import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useAction, useApi } from '../../lib/hooks';
import { useSession } from '../../lib/session';
import { Badge, Button, colors, LoadError, Row, Screen, Section, Skeleton, space, T } from '../../ui';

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

  if (d.passed_at && !graded)
    return (
      <Screen edges={[]}>
        <T v="title">You passed the rules check.</T>
        <Button style={{ marginTop: space.lg }} variant="primary" label="Continue" onPress={() => router.replace('/onboarding/notifications')} />
        <Section title="The rules">
          {d.rules.map((x) => <Row key={x.title} title={x.title} subtitle={x.why} />)}
        </Section>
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

  return (
    <Screen edges={['bottom']}>
      <T v="small" muted>Step 2 of 5</T>
      {stage === 'rules' && (
        <>
          <T v="title" style={{ marginTop: space.xs }}>The rules</T>
          <T muted style={{ marginTop: space.xs }}>Read these, then answer {d.total} quick scenarios. {d.pass_mark} right to pass.</T>
          <Section style={{marginTop:12}}>{d.rules.map((x, i) => <Row key={x.title} first={!i} title={x.title} subtitle={x.why} />)}</Section>
          <Button style={{ marginTop: space.xl }} variant="primary" label="Start the check" onPress={() => setStage(0)} />
        </>
      )}

      {typeof stage === 'number' && (
        <Animated.View key={stage} entering={FadeIn.duration(200)}>
          <T v="label" style={{ marginTop: space.xs }}>Scenario {stage + 1} of {d.quiz.length}</T>
          <T v="h2" style={{ marginTop: space.md }}>{d.quiz[stage].q}</T>
          <View style={{ gap: space.sm, marginTop: space.xl }}>
            <Button label="Allowed" busy={act.busy} onPress={() => answer(stage, 'yes')} />
            <Button label="Not allowed" busy={act.busy} onPress={() => answer(stage, 'no')} />
          </View>
          {!!act.error && <T color={colors.danger} style={{ marginTop: space.md }}>{act.error.message}</T>}
        </Animated.View>
      )}

      {stage === 'done' && graded && (
        <>
          <T v="title" style={{ marginTop: space.xs }}>
            {graded.passed ? 'You passed.' : 'Not this time.'} {graded.score} of {graded.total} right.
          </T>
          <T muted style={{ marginTop: space.xs }}>
            {graded.passed ? 'Your links are unlocked.' : `You need ${d.pass_mark} right to pass. Read the reasons below and try again.`}
          </T>
          <Button
            style={{ marginTop: space.lg }}
            variant="primary"
            label={graded.passed ? 'Continue' : 'Try again'}
            onPress={() => {
              if (graded.passed) return router.replace('/onboarding/notifications');
              setAnswers({});
              setGraded(null);
              setStage('rules');
              r.reload();
            }}
          />
          <Section title="Your answers">
            {graded.results.map((x, i) => (
              <Row key={i} title={x.q} subtitle={x.why} right={<Badge label={x.right ? 'Right' : 'Wrong'} tone={x.right ? 'accent' : 'danger'} />} />
            ))}
          </Section>
        </>
      )}
    </Screen>
  );
}
