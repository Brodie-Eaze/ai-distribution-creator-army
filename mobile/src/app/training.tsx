import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { Bar, Eyebrow, GlowCard, GradButton, Press, ProgressRing } from '../components/glow';
import { useApi } from '../lib/hooks';
import type { Lessons } from '../lib/types';
import { colors, EmptyState, Icon, LoadError, Screen, Skeleton, T } from '../ui';

export default function Training() {
  const lessons = useApi<Lessons>('/lessons');
  const d = lessons.data;
  const done = d?.items.filter((l) => l.done).length ?? 0;
  const next = d?.items.find((l) => !l.done);
  const sections = [...new Set(d?.items.map((l) => l.section) ?? [])];
  return (
    <Screen edges={[]} onRefresh={lessons.refresh} refreshing={lessons.refreshing}>
      <LoadError error={lessons.error} updatedAt={lessons.updatedAt} onRetry={lessons.reload} />
      {!d ? (
        <Skeleton lines={6} hero />
      ) : d.items.length === 0 ? (
        <EmptyState title="No lessons yet." />
      ) : (
        <>
          <View style={{ marginBottom: 24 }}>
            <T style={styles.figure}>{done}<T style={styles.of}> of {d.items.length}</T></T>
            <T v="sub" muted>lessons done</T>
            <View style={styles.track}><Bar pct={Math.max(0.02, done / d.items.length)} /></View>
          </View>
          {next && (
            <GlowCard style={{ marginBottom: 12 }}>
              <Eyebrow>Up next</Eyebrow>
              <T style={styles.next} numberOfLines={2}>{next.title}</T>
              <T v="sub" muted style={{ marginBottom: 20 }}>{next.section}</T>
              <GradButton label="Start lesson" icon={<Icon name="play.fill" size={15} color="#0a0a0a" />} onPress={() => router.push(`/lessons/${next.id}`)} />
            </GlowCard>
          )}
          {sections.map((s) => (
            <View key={s} style={{ marginTop: 26 }}>
              <Eyebrow>{s}</Eyebrow>
              {d.items.filter((l) => l.section === s).map((l, i) => (
                <Press key={l.id} accessibilityRole="button" accessibilityLabel={`${l.title}${l.done ? ', done' : ''}`} onPress={() => router.push(`/lessons/${l.id}`)} style={[styles.line, !!i && styles.rule]}>
                  {l.done ? (
                    <ProgressRing pct={1} size={34} stroke={2.5}><Icon name="checkmark" size={14} color={colors.ink} /></ProgressRing>
                  ) : (
                    <View style={styles.dot}><T style={styles.n}>{d.items.indexOf(l) + 1}</T></View>
                  )}
                  <T v="callout" style={{ flex: 1 }} numberOfLines={1} color={l.done ? colors.muted : colors.ink}>{l.title}</T>
                  <Icon name="chevron.right" size={13} color={colors.faint} />
                </Press>
              ))}
            </View>
          ))}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  figure: { fontSize: 64, lineHeight: 72, fontWeight: '200', letterSpacing: -2.5, color: colors.ink, fontVariant: ['tabular-nums'] },
  of: { fontSize: 28, fontWeight: '200', color: colors.muted, letterSpacing: -0.5 },
  track: { height: 4, borderRadius: 2, marginTop: 16, backgroundColor: 'rgba(255,255,255,0.07)', overflow: 'hidden' },
  next: { fontSize: 26, lineHeight: 32, fontWeight: '300', letterSpacing: -0.5, color: colors.ink, marginTop: 10 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14 },
  rule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  dot: { width: 34, height: 34, borderRadius: 17, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' },
  n: { fontSize: 13, fontWeight: '300', color: colors.muted, fontVariant: ['tabular-nums'] },
});
