import { router } from 'expo-router';
import { useApi } from '../lib/hooks';
import type { Lessons } from '../lib/types';
import { EmptyState, LoadError, Row, Screen, Section, Skeleton } from '../ui';

export default function Training() {
  const lessons = useApi<Lessons>('/lessons');
  const d = lessons.data;
  return (
    <Screen edges={[]} onRefresh={lessons.refresh} refreshing={lessons.refreshing}>
      <LoadError error={lessons.error} updatedAt={lessons.updatedAt} onRetry={lessons.reload} />
      {!d ? (
        <Skeleton lines={6} />
      ) : d.items.length === 0 ? (
        <EmptyState title="No lessons yet." />
      ) : (
        <Section>
          {d.items.map((l, i) => (
            <Row key={l.id} first={i === 0} icon={l.done ? 'checkmark' : 'book'} title={l.title} subtitle={l.section} label={l.done ? `${l.title}. ${l.section}. Done` : undefined} onPress={() => router.push(`/lessons/${l.id}`)} />
          ))}
          <Row icon="sparkles" title="Know the offer" onPress={() => router.push('/offer')} />
        </Section>
      )}
    </Screen>
  );
}
