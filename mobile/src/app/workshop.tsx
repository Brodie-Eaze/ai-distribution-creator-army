import { View } from 'react-native';
import { LinkRow } from '../components/link-row';
import { useApi } from '../lib/hooks';
import type { Home, Me } from '../lib/types';
import { Button, LoadError, Screen, shareText, Skeleton, space, T } from '../ui';

export default function WorkshopScreen() {
  const me = useApi<Me>('/me');
  const home = useApi<Home>('/home');
  const m = me.data, w = home.data?.next_workshop;
  const link = m?.main_link && !m.path.steps.some((s) => s.key === 'rules' && !s.done) ? m.main_link : null;
  const when = w ? new Date(w.starts_at) : null;
  const days = when ? Math.max(0, Math.ceil((when.getTime() - Date.now()) / 86400000)) : null;
  return (
    <Screen edges={['bottom']} onRefresh={me.refresh} refreshing={me.refreshing}
      footer={link ? <Button variant="primary" icon="square.and.arrow.up" label="Share your link" onPress={() => shareText(link)} /> : undefined}>
      <LoadError error={me.error} updatedAt={me.updatedAt} />
      {!m || !home.data ? <Skeleton lines={5} /> : !w ? <T v="title">No workshop booked yet</T> : (
        <View style={{ gap: space.md }}>
          <T v="small" muted>{days === 0 ? 'Live today' : days === 1 ? 'Tomorrow' : `In ${days} days`}</T>
          <T v="title">{w.label}</T>
          <T style={{ fontSize: 17 }}>{w.display}</T>
          {link && <View style={{ marginTop: space.lg }}><LinkRow url={link} /></View>}
        </View>
      )}
    </Screen>
  );
}
