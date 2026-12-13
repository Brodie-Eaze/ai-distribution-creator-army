import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Eyebrow } from '../components/glow';
import { LinkRow } from '../components/link-row';
import { useApi } from '../lib/hooks';
import type { Home, Me } from '../lib/types';
import { Button, colors, EmptyState, LoadError, Screen, shareText, Skeleton, T } from '../ui';

export default function WorkshopScreen() {
  const me = useApi<Me>('/me');
  const home = useApi<Home>('/home');
  const [now] = useState(() => Date.now());
  const m = me.data, w = home.data?.next_workshop;
  const link = m?.main_link && !m.path.steps.some((s) => s.key === 'rules' && !s.done) ? m.main_link : null;
  const when = w ? new Date(w.starts_at) : null;
  const days = when ? Math.max(0, Math.ceil((when.getTime() - now) / 86400000)) : null;
  return (
    <Screen edges={['bottom']} onRefresh={me.refresh} refreshing={me.refreshing}
      footer={link ? <Button variant="primary" label="Share your link" onPress={() => shareText(link)} /> : undefined}>
      <LoadError error={me.error} updatedAt={me.updatedAt} />
      {!m || !home.data ? <Skeleton lines={5} hero /> : !w || !when ? <EmptyState title="No workshop booked yet" /> : (
        <>
          <T v="small" muted>{days === 0 ? 'Live today' : days === 1 ? 'Tomorrow' : `In ${days} days`}</T>
          <T style={styles.when}>{w.display.split(' at ')[0]}</T>
          {w.display.includes(' at ') && <T v="sub" muted numberOfLines={1}>{w.display.split(' at ').slice(1).join(' at ')}</T>}
          <T style={styles.label}>{w.label}</T>
          {link && (
            <View style={{ marginTop: 28 }}>
              <Eyebrow>Your link</Eyebrow>
              <LinkRow url={link} />
            </View>
          )}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  when: { marginTop: 4, fontSize: 22, lineHeight: 28, fontWeight: '700', color: colors.ink },
  label: { marginTop: 18, fontSize: 17, lineHeight: 22, fontWeight: '600', color: colors.ink },
});
