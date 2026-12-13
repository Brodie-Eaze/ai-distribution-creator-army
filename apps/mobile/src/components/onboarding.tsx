import { Stack } from 'expo-router';
import { useId, useState, type ReactNode } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, haptic, T } from '../ui';
import { Enter, Press } from './glow';

export const ONBOARDING_STEPS = 5;

/** Five segments across the top. Steps before the current one are full, the current one is half lit. */
export function StepBar({ step }: { step: number }) {
  return (
    <View style={styles.bar} accessible accessibilityRole="progressbar" accessibilityLabel={`Step ${step} of ${ONBOARDING_STEPS}`} accessibilityValue={{ min: 1, max: ONBOARDING_STEPS, now: step }}>
      {Array.from({ length: ONBOARDING_STEPS }, (_, i) => (
        <View key={i} style={styles.seg}>
          <View style={[styles.fill, { width: i < step - 1 ? '100%' : i === step - 1 ? '55%' : '0%' }]} />
        </View>
      ))}
    </View>
  );
}

/** The one primary action of an onboarding step: pink gradient pill with a soft pink glow. */
export function PinkButton({ label, onPress, disabled, busy }: { label: string; onPress: () => void; disabled?: boolean; busy?: boolean }) {
  const id = useId().replace(/:/g, '');
  const off = disabled || busy;
  return (
    <View style={off ? undefined : styles.glow}>
      <Press
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled: !!off, busy: !!busy }}
        disabled={off}
        onPress={() => { haptic.light(); onPress(); }}
        style={[styles.pink, { opacity: disabled ? 0.4 : 1 }]}
      >
        <Svg style={StyleSheet.absoluteFill} preserveAspectRatio="none" viewBox="0 0 100 100">
          <Defs>
            <LinearGradient id={'g' + id} x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor={colors.grad[0]} />
              <Stop offset="0.55" stopColor={colors.grad[1]} />
              <Stop offset="1" stopColor={colors.grad[2]} />
            </LinearGradient>
          </Defs>
          <Rect width="100" height="100" fill={`url(#g${id})`} />
        </Svg>
        {busy ? <ActivityIndicator color="#fff" /> : <T style={styles.pinkText} maxFontSizeMultiplier={1.3} numberOfLines={1}>{label}</T>}
      </Press>
    </View>
  );
}

/** Full-screen step frame: progress, big headline, scrolling body, button pinned above the home indicator. */
export function OnboardShell({
  step, title, lead, children, cta, onCta, ctaDisabled, busy, secondary, onSecondary, error, footer,
}: {
  step: number; title: string; lead?: string; children?: ReactNode; footer?: ReactNode;
  cta?: string; onCta?: () => void; ctaDisabled?: boolean; busy?: boolean;
  secondary?: string; onSecondary?: () => void; error?: string;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Stack.Screen options={{ headerShown: false, gestureEnabled: false }} />
      <View style={{ paddingTop: insets.top + 10, paddingHorizontal: 20 }}>
        <StepBar step={step} />
      </View>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 28, paddingBottom: 24 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <Enter>
          <T v="large" accessibilityRole="header">{title}</T>
          {!!lead && <T muted maxFontSizeMultiplier={1.4} style={{ marginTop: 10, fontSize: 17, lineHeight: 24 }}>{lead}</T>}
        </Enter>
        <Enter i={1} style={{ marginTop: 24 }}>{children}</Enter>
      </ScrollView>
      <View style={[styles.foot, { paddingBottom: Math.max(insets.bottom, 16) }]}>
        {!!error && <T v="small" color={colors.danger} center accessibilityRole="alert">{error}</T>}
        {footer ?? (!!cta && <PinkButton label={cta} onPress={onCta ?? (() => {})} disabled={ctaDisabled} busy={busy} />)}
        {!!secondary && (
          <Press accessibilityRole="button" onPress={() => { haptic.select(); onSecondary?.(); }} style={styles.ghost}>
            <T muted style={{ fontWeight: '500' }}>{secondary}</T>
          </Press>
        )}
      </View>
    </View>
  );
}

/** Rules as swipeable cards, one at a time, with dots. */
export function RuleCards({ items }: { items: { title: string; body?: string }[] }) {
  const { width } = useWindowDimensions();
  const w = width - 40;
  const [at, setAt] = useState(0);
  if (!items.length) return null;
  return (
    <View>
      <ScrollView
        horizontal
        pagingEnabled
        snapToInterval={w + 12}
        decelerationRate="fast"
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={(e) => { const i = Math.round(e.nativeEvent.contentOffset.x / (w + 12)); if (i !== at) { setAt(i); haptic.select(); } }}
        contentContainerStyle={{ gap: 12 }}
        style={{ marginHorizontal: -0 }}
      >
        {items.map((r, i) => (
          <View key={i} style={[styles.card, { width: w }]} accessible accessibilityLabel={`Rule ${i + 1} of ${items.length}. ${r.title}. ${r.body ?? ''}`}>
            <T v="caption" muted>{`Rule ${i + 1} of ${items.length}`}</T>
            <T v="title" style={{ marginTop: 8 }}>{r.title}</T>
            {!!r.body && <T muted style={{ marginTop: 8, fontSize: 16, lineHeight: 22 }}>{r.body}</T>}
          </View>
        ))}
      </ScrollView>
      {items.length > 1 && (
        <View style={styles.dots} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {items.map((_, i) => <View key={i} style={[styles.dot, i === at && styles.dotOn]} />)}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', gap: 6 },
  seg: { flex: 1, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.14)', overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 2, backgroundColor: colors.pink },
  glow: { borderRadius: 28, shadowColor: colors.pink, shadowOpacity: 0.55, shadowRadius: 18, shadowOffset: { width: 0, height: 6 } },
  pink: { height: 56, borderRadius: 28, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  pinkText: { fontSize: 17, fontWeight: '700', color: '#fff' },
  foot: { paddingHorizontal: 20, paddingTop: 12, gap: 10, backgroundColor: colors.bg, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  ghost: { minHeight: 44, alignItems: 'center', justifyContent: 'center', alignSelf: 'center', paddingHorizontal: 16 },
  card: { minHeight: 150, padding: 20, borderRadius: 20, borderCurve: 'continuous', backgroundColor: colors.card, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  dots: { flexDirection: 'row', gap: 6, justifyContent: 'center', marginTop: 14 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.22)' },
  dotOn: { backgroundColor: colors.ink },
});
