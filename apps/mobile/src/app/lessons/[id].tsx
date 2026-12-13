import * as WebBrowser from 'expo-web-browser';
import { useLocalSearchParams } from 'expo-router';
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
  if (!l) return <Screen edges={[]}><EmptyState title="This lesson is no longer here." /></Screen>;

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
      <Button style={{ marginTop: space.xl }} variant={l.done ? 'secondary' : 'primary'} label={l.done ? 'Undo' : 'Mark as done'} busy={act.busy} onPress={toggle} />
    </Screen>
  );
}
