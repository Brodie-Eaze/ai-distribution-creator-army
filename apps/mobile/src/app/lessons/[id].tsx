import * as WebBrowser from 'expo-web-browser';
import { router, useLocalSearchParams } from 'expo-router';
import { LessonBody, Steps } from '../../components/learn';
import { PillButton } from '../../components/pill';
import { keepTogether } from '../../lib/format';
import { useAction, useApi } from '../../lib/hooks';
import { useSession } from '../../lib/session';
import { Button, EmptyState, LoadError, Screen, Skeleton, space, T, useToast } from '../../ui';
import type { Lessons } from '../../lib/types';

export default function Lesson() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { api } = useSession();
  const toast = useToast();
  const lessons = useApi<Lessons>('/lessons');
  const act = useAction();
  const l = lessons.data?.items.find((x) => x.id === id);
  if (!lessons.data) return <Screen edges={[]}><LoadError error={lessons.error} updatedAt={lessons.updatedAt} onRetry={lessons.reload} /><Skeleton lines={6} /></Screen>;
  if (!l) return <Screen edges={[]}><EmptyState title="This lesson is no longer here." action={<Button label="See all training" onPress={() => router.replace('/training')} />} /></Screen>;

  // The next one not read yet, from here round to the start. With none left, the way on is back to the list.
  const all = lessons.data.items, at = all.indexOf(l), next = [...all.slice(at + 1), ...all.slice(0, at)].find((x) => !x.done);
  const toList = () => (router.canGoBack() ? router.back() : router.replace('/training'));
  const toggle = async () => {
    const r = await act.run(() => api.post(`/lessons/${l.id}/${l.done ? 'undo' : 'complete'}`));
    if (r) {
      await lessons.reload();
      toast(l.done ? 'Marked as not done' : 'Marked as done');
    }
  };

  return (
    <Screen
      title="Training"
      onRefresh={lessons.refresh}
      refreshing={lessons.refreshing}
      footer={<PillButton label={!l.done ? 'Mark as done' : next ? 'Next lesson' : 'Back to training'} disabled={act.busy} onPress={!l.done ? toggle : next ? () => router.replace(`/lessons/${next.id}`) : toList} />}
    >
      <Steps done={all.map((x) => x.done)} at={at} />
      <T muted style={{ marginTop: 16 }}>{`${l.section} · Lesson ${at + 1} of ${all.length}`}</T>
      <T v="large" accessibilityRole="header" style={{ marginTop: 4, marginBottom: 18 }}>{keepTogether(l.title)}</T>
      {l.video && <PillButton variant="glass" style={{ marginBottom: 12 }} label="Watch the video" onPress={() => void WebBrowser.openBrowserAsync(l.video!.embed_url)} />}
      <LessonBody text={l.body_markdown} />
      {!!act.error && <T style={{ marginTop: space.md }}>{act.error.message}</T>}
      {l.done && <Button style={{ marginTop: space.md }} variant="ghost" label="Mark as not done" disabled={act.busy} onPress={toggle} />}
    </Screen>
  );
}
