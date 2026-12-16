import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { Panel, Steps } from '../components/learn';
import { PillButton } from '../components/pill';
import { keepTogether } from '../lib/format';
import { useApi } from '../lib/hooks';
import { bySection } from '../lib/learn';
import type { Lessons } from '../lib/types';
import { colors, EmptyState, Icon, LoadError, Screen, Section, Skeleton, T } from '../ui';

export default function Training() {
  const lessons = useApi<Lessons>('/lessons');
  const items = lessons.data?.items;
  const next = items?.find((l) => !l.done), done = items?.filter((l) => l.done).length ?? 0;
  const row = (key: string, title: string, go: () => void, first: boolean, ticked?: boolean) => (
    <Pressable key={key} accessibilityRole="button" accessibilityLabel={ticked ? `${title}. Done` : title} onPress={go} style={({ pressed }) => [styles.row, !first && styles.line, pressed && { opacity: 0.6 }]}>
      <T style={{ flex: 1 }}>{keepTogether(title)}</T>
      {ticked ? <T muted>Done</T> : <Icon name="chevron.right" size={13} color={colors.faint} />}
    </Pressable>
  );
  return (
    <Screen edges={['bottom']} onRefresh={lessons.refresh} refreshing={lessons.refreshing}>
      <LoadError error={lessons.error} updatedAt={lessons.updatedAt} onRetry={lessons.reload} />
      {!items ? (
        <Skeleton lines={6} />
      ) : items.length === 0 ? (
        <EmptyState title="No lessons yet." />
      ) : (
        <>
          <Panel style={{ marginBottom: 24, gap: 14 }}>
            <View style={{ gap: 2 }}>
              <T muted>{`${done} of ${items.length} lessons done`}</T>
              <T v="title">{next ? keepTogether(next.title) : 'You have done all the training'}</T>
            </View>
            <Steps done={items.map((l) => l.done)} at={next ? items.indexOf(next) : undefined} />
            {next && <PillButton label={done ? 'Continue' : 'Start'} onPress={() => router.push(`/lessons/${next.id}`)} />}
          </Panel>
          {bySection(items).map((g) => (
            <Section key={g.section} title={g.section}>
              <Panel style={styles.list}>{g.items.map((l, i) => row(l.id, l.title, () => router.push(`/lessons/${l.id}`), i === 0, l.done))}</Panel>
            </Section>
          ))}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: { marginTop: 6, paddingVertical: 0 },
  row: { minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  line: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.14)' },
});
