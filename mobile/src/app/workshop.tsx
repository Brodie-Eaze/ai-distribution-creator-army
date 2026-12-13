import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Eyebrow, GlowCard } from '../components/glow';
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
      footer={link ? <Button variant="primary" icon="square.and.arrow.up" label="Share your link" onPress={() => shareText(link)} /> : undefined}>
      <LoadError error={me.error} updatedAt={me.updatedAt} />
      {!m || !home.data ? <Skeleton lines={5} hero /> : !w || !when ? <EmptyState title="No workshop booked yet" /> : (
        <>
          <GlowCard>
            <Eyebrow>{days === 0 ? 'Live today' : days === 1 ? 'Tomorrow' : `In ${days} days`}</Eyebrow>
            <View style={styles.date}>
              <T style={styles.day}>{when.getDate()}</T>
              <View style={{ paddingBottom: 14 }}>
                <T style={styles.month}>{when.toLocaleDateString('en-AU', { month: 'long' })}</T>
                <T v="sub" muted>{when.toLocaleDateString('en-AU', { weekday: 'long' })}</T>
              </View>
            </View>
            <T style={styles.label}>{w.label}</T>
            <T v="sub" muted style={{ marginTop: 4 }} numberOfLines={1}>{w.display.includes(',') ? w.display.replace(/^.*?,\s*/, '') : w.display}</T>
          </GlowCard>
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
  date: { flexDirection: 'row', alignItems: 'flex-end', gap: 14, marginTop: 6 },
  day: { fontSize: 96, lineHeight: 104, fontWeight: '200', letterSpacing: -4, color: colors.ink, fontVariant: ['tabular-nums'] },
  month: { fontSize: 24, lineHeight: 28, fontWeight: '300', color: colors.ink },
  label: { fontSize: 22, lineHeight: 28, fontWeight: '300', letterSpacing: -0.3, color: colors.ink, marginTop: 14 },
});
