import * as WebBrowser from 'expo-web-browser';
import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { useAction, useApi } from '../../lib/hooks';
import { useSession } from '../../lib/session';
import { Button, EmptyState, LoadError, Markdown, Screen, Skeleton, space, T, useToast } from '../../ui';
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
    <Screen title={l.title} onRefresh={lessons.refresh} refreshing={lessons.refreshing}>
      <T v="small" muted>{l.section}</T>
      {l.video && (
        <View style={{ marginTop: space.lg, alignSelf: 'flex-start' }}>
          <Button label="Watch the video" onPress={() => WebBrowser.openBrowserAsync(l.video!.embed_url)} />
        </View>
      )}
      <View style={{ marginTop: space.lg }}>
        <Markdown text={l.body_markdown} />
      </View>
      {!!act.error && <T style={{ marginTop: space.md }}>{act.error.message}</T>}
      <Button style={{ marginTop: space.xl }} variant="primary" label={!l.done ? 'Mark as done' : next ? 'Next lesson' : 'Back to training'} busy={act.busy} onPress={!l.done ? toggle : next ? () => router.replace(`/lessons/${next.id}`) : toList} />
      {l.done && <Button style={{ marginTop: space.sm }} variant="ghost" label="Mark as not done" disabled={act.busy} onPress={toggle} />}
    </Screen>
  );
}
