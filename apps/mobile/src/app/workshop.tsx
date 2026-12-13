import { BlurView } from 'expo-blur';
import { Stack } from 'expo-router';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Enter } from '../components/glow';
import { PillButton, useCopyFlash } from '../components/pill';
import { countdown, shortLink } from '../lib/format';
import { useApi, useNow } from '../lib/hooks';
import type { Home, Me } from '../lib/types';
import { colors, LoadError, shareText, Skeleton, T } from '../ui';

const two = (n: number) => String(n).padStart(2, '0');

export default function WorkshopScreen() {
  const me = useApi<Me>('/me');
  const home = useApi<Home>('/home');
  const now = useNow(1000);
  const insets = useSafeAreaInsets();
  const [copied, copy] = useCopyFlash(false);
  const m = me.data, w = home.data?.next_workshop;
  const link = m?.main_link && !m.path.steps.some((s) => s.key === 'rules' && !s.done) ? m.main_link : null;
  const c = w ? countdown(w.starts_at, now) : null;
  const foot = 12 + 52 + Math.max(insets.bottom, 12);
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Stack.Screen options={{ title: 'Workshop', headerLargeTitleEnabled: false }} />
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: foot + 24 }}>
        <LoadError error={me.error ?? home.error} updatedAt={me.updatedAt} />
        {!m || !home.data ? <Skeleton lines={5} /> : !w || !c ? <T v="title">No workshop booked yet</T> : (
          <>
            <Enter>
              <T v="title" accessibilityRole="header">{w.label}</T>
              <T style={{ marginTop: 4, color: 'rgba(255,255,255,0.85)' }}>{w.display}</T>
            </Enter>
            <Enter i={1}><View style={styles.cd} accessible accessibilityLabel={c.over ? 'Live now' : `Starts in ${c.d} days, ${c.h} hours, ${c.m} minutes`}>
              {([['d', 'Days'], ['h', 'Hours'], ['m', 'Min'], ['s', 'Sec']] as const).map(([k, l]) => (
                <View key={k} style={{ flex: 1 }}>
                  <Text style={styles.num} maxFontSizeMultiplier={1.2} adjustsFontSizeToFit numberOfLines={1}>{k === 'd' ? c[k] : two(c[k])}</Text>
                  <T v="caption" muted>{l}</T>
                </View>
              ))}
            </View></Enter>
            <Enter i={2}>
              <T style={{ marginTop: 16, color: 'rgba(255,255,255,0.7)' }}>Point people to your link before then. Sign-ups from it are credited to you.</T>
              {link && (
                <View style={styles.link}>
                  <T numberOfLines={1} ellipsizeMode="middle" style={{ flex: 1 }}>{shortLink(link)}</T>
                  <PillButton variant="glass" height={40} label="Copy" doneLabel="Copied" done={copied} onPress={() => void copy(link)} style={{ paddingHorizontal: 14 }} />
                </View>
              )}
            </Enter>
          </>
        )}
      </ScrollView>
      {link && (
        <BlurView intensity={60} tint="dark" style={[styles.foot, { paddingBottom: Math.max(insets.bottom, 12) }]}>
          <PillButton style={{ flex: 1 }} label="Share your link" onPress={() => void shareText(link)} />
        </BlurView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  cd: { flexDirection: 'row', marginTop: 22, paddingVertical: 16, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.14)' },
  num: { fontSize: 44, lineHeight: 50, fontWeight: '200', letterSpacing: -1, color: colors.ink, fontVariant: ['tabular-nums'] },
  link: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 16, minHeight: 52, paddingLeft: 16, paddingRight: 6, borderRadius: 14, borderCurve: 'continuous', backgroundColor: 'rgba(255,255,255,0.08)' },
  foot: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', paddingTop: 12, paddingHorizontal: 16, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.08)' },
});
