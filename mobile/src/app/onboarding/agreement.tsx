import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useAction, useApi } from '../../lib/hooks';
import { useSession } from '../../lib/session';
import { Badge, Button, Check, colors, LoadError, Markdown, Screen, Section, Skeleton, space, T, useToast } from '../../ui';

type Agreement = { version: string; text_markdown: string; accepted_at: string | null; checklist: Record<string, boolean>; disclosure_markdown: string };

const LABELS: Record<string, string> = {
  link_copied: 'I have saved my link',
  agreement: 'I have read the creator agreement',
  disclosure: 'I have read the disclosure rules',
  post_voice: 'I will post in my own voice',
  post_disclosure: 'My #ad label is easy to see',
  first_post: 'I will send each post for review once it is live',
};

export default function AgreementScreen() {
  const { api } = useSession();
  const toast = useToast();
  const a = useApi<Agreement>('/onboarding/agreement');
  const act = useAction();
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  const d = a.data;
  useEffect(() => {
    if (d) setTicks(d.checklist);
  }, [d]);
  const all = !!d && Object.keys(d.checklist).every((k) => ticks[k]);

  const accept = async () => {
    const r = await act.run(() => api.post<Agreement>('/onboarding/agreement', { agreement_version: d!.version, checklist: ticks }));
    if (r) {
      toast('Agreement accepted');
      router.replace('/onboarding/rules');
    } else if (act.error?.status === 409) a.reload();
  };

  return (
    <Screen edges={['bottom']}>
      <LoadError error={a.error} updatedAt={a.updatedAt} onRetry={a.reload} />
      {!d ? (
        <Skeleton lines={10} />
      ) : (
        <>
          <T v="small" muted>Step 1 of 5</T>
          {d.accepted_at && (
            <View style={{ marginTop: space.sm }}>
              <Badge tone="accent" label={`Accepted ${new Date(d.accepted_at).toLocaleDateString()}`} />
            </View>
          )}
          <View style={{ marginTop: space.lg }}>
            <Markdown text={d.text_markdown} />
          </View>
          <Section title="Disclosure rules">
            <Markdown text={d.disclosure_markdown} />
          </Section>
          {!d.accepted_at && (
            <Section title="Before you start">
              {Object.keys(d.checklist).map((k) => (
                <Check key={k} label={LABELS[k] ?? k} value={!!ticks[k]} onChange={(v) => setTicks((t) => ({ ...t, [k]: v }))} />
              ))}
              {!!act.error && <T color={colors.danger}>{act.error.message}</T>}
              <Button style={{ marginTop: space.lg }} variant="primary" label="Accept and continue" disabled={!all} busy={act.busy} onPress={accept} />
            </Section>
          )}
        </>
      )}
    </Screen>
  );
}
