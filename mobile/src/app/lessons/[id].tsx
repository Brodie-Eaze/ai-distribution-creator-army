import * as WebBrowser from 'expo-web-browser';
import { useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { Eyebrow, GlowCard, Press } from '../../components/glow';
import { useAction, useApi } from '../../lib/hooks';
import { useSession } from '../../lib/session';
import { Button, EmptyState, Icon, LoadError, Markdown, Screen, Skeleton, space, T, useToast } from '../../ui';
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
      <Eyebrow>{l.section}</Eyebrow>
      {l.video && (
        <Press accessibilityRole="button" accessibilityLabel="Watch the video" onPress={() => WebBrowser.openBrowserAsync(l.video!.embed_url)} style={{ marginTop: space.lg }}>
          <GlowCard style={{ height: 190, alignItems: 'center', justifyContent: 'center', gap: 12 }}>
            <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: 'rgba(255,255,255,0.92)', alignItems: 'center', justifyContent: 'center', paddingLeft: 4 }}>
              <Icon name="play.fill" size={24} color="#0a0a0a" />
            </View>
            <T v="sub" muted>Watch the video</T>
          </GlowCard>
        </Press>
      )}
      <View style={{ marginTop: space.xl }}>
        <Markdown text={l.body_markdown} />
      </View>
      {!!act.error && <T style={{ marginTop: space.md }}>{act.error.message}</T>}
      <Button style={{ marginTop: space.xl }} variant={l.done ? 'secondary' : 'primary'} label={l.done ? 'Undo' : 'Mark as done'} busy={act.busy} onPress={toggle} />
    </Screen>
  );
}
