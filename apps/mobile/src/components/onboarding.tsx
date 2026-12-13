import { Stack } from 'expo-router';
import { useId, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { useAnimatedRef, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue, type SharedValue } from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, haptic, T } from '../ui';
import { Enter, Press } from './glow';
import { Fade } from './kit-ui';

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
        style={[styles.pink, disabled && { backgroundColor: colors.offBg }]}
      >
        {!disabled && <Svg style={StyleSheet.absoluteFill} preserveAspectRatio="none" viewBox="0 0 100 100">
          <Defs>
            <LinearGradient id={'g' + id} x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor={colors.grad[0]} />
              <Stop offset="0.55" stopColor={colors.grad[1]} />
              <Stop offset="1" stopColor={colors.grad[2]} />
            </LinearGradient>
          </Defs>
          <Rect width="100" height="100" fill={`url(#g${id})`} />
        </Svg>}
        {busy ? <ActivityIndicator color="#fff" /> : <T style={[styles.pinkText, disabled && { color: colors.offInk }]} maxFontSizeMultiplier={1.3} numberOfLines={1}>{label}</T>}
      </Press>
    </View>
  );
}

/** Full-screen step frame: progress, big headline, scrolling body, button pinned above the home indicator. The body is padded by the measured button area so the last row always scrolls clear of it. */
export function OnboardShell({
  step, title, lead, children, cta, onCta, ctaDisabled, busy, secondary, onSecondary, error, footer,
}: {
  step: number; title: string; lead?: string; children?: ReactNode; footer?: ReactNode;
  cta?: string; onCta?: () => void; ctaDisabled?: boolean; busy?: boolean;
  secondary?: string; onSecondary?: () => void; error?: string;
}) {
  const insets = useSafeAreaInsets();
  const [footH, setFootH] = useState(120);
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Stack.Screen options={{ headerShown: false, gestureEnabled: false }} />
      <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 20 }}>
        <StepBar step={step} />
      </View>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 24, paddingBottom: footH + 24 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <Enter>
          <T v="large" accessibilityRole="header">{title}</T>
          {!!lead && <T muted maxFontSizeMultiplier={1.4} style={{ marginTop: 8, fontSize: 17, lineHeight: 24 }}>{lead}</T>}
        </Enter>
        <Enter i={1} style={{ marginTop: 24 }}>{children}</Enter>
      </ScrollView>
      <View pointerEvents="none" style={[styles.fadeWrap, { bottom: footH }]}><Fade from={0} opacity={1} /></View>
      <View onLayout={(e) => setFootH(e.nativeEvent.layout.height)} style={[styles.foot, { paddingBottom: Math.max(insets.bottom, 16) }]}>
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

const GAP = 12;

function RuleCard({ i, n, w, x, title, body }: { i: number; n: number; w: number; x: SharedValue<number>; title: string; body?: string }) {
  // Cards beside the current one sit a little smaller and dimmer, and spring up as they arrive.
  const a = useAnimatedStyle(() => {
    const d = Math.abs(x.get() - i * (w + GAP)) / (w + GAP);
    return { opacity: 1 - Math.min(d, 1) * 0.45, transform: [{ scale: 1 - Math.min(d, 1) * 0.05 }] };
  });
  return (
    <Animated.View style={[styles.card, { width: w }, a]} accessible accessibilityLabel={`Rule ${i + 1} of ${n}. ${title}. ${body ?? ''}`}>
      <T v="caption" muted>{`Rule ${i + 1} of ${n}`}</T>
      <T v="title" style={{ marginTop: 8 }}>{title}</T>
      {!!body && <T muted style={{ marginTop: 8, fontSize: 16, lineHeight: 22 }}>{body}</T>}
    </Animated.View>
  );
}

function Dot({ i, w, x, onPress, label }: { i: number; w: number; x: SharedValue<number>; onPress: () => void; label: string }) {
  const a = useAnimatedStyle(() => {
    const on = 1 - Math.min(Math.abs(x.get() - i * (w + GAP)) / (w + GAP), 1);
    return { width: 6 + on * 12, backgroundColor: on > 0.5 ? colors.ink : 'rgba(255,255,255,0.22)' };
  });
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={{ top: 14, bottom: 14, left: 6, right: 6 }} style={styles.dotHit}>
      <Animated.View style={[styles.dot, a]} />
    </Pressable>
  );
}

/** Rules as swipeable cards, one at a time. The swipe springs, and the dots jump to a card when tapped. */
export function RuleCards({ items }: { items: { title: string; body?: string }[] }) {
  const { width } = useWindowDimensions();
  const w = width - 40;
  const x = useSharedValue(0);
  const ref = useAnimatedRef<Animated.ScrollView>();
  const at = useRef(0);
  const onScroll = useAnimatedScrollHandler((e) => { x.set(e.contentOffset.x); });
  if (!items.length) return null;
  const go = (i: number) => { haptic.select(); ref.current?.scrollTo({ x: i * (w + GAP), animated: true }); };
  return (
    <View>
      <Animated.ScrollView
        ref={ref}
        horizontal
        snapToInterval={w + GAP}
        decelerationRate="fast"
        showsHorizontalScrollIndicator={false}
        onScroll={onScroll}
        scrollEventThrottle={16}
        onMomentumScrollEnd={(e) => { const i = Math.round(e.nativeEvent.contentOffset.x / (w + GAP)); if (i !== at.current) { at.current = i; haptic.select(); } }}
        contentContainerStyle={{ gap: GAP }}
      >
        {items.map((r, i) => <RuleCard key={i} i={i} n={items.length} w={w} x={x} title={r.title} body={r.body} />)}
      </Animated.ScrollView>
      {items.length > 1 && (
        <View style={styles.dots}>
          {items.map((_, i) => <Dot key={i} i={i} w={w} x={x} label={`Rule ${i + 1} of ${items.length}`} onPress={() => go(i)} />)}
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
  foot: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 20, paddingTop: 12, gap: 8, backgroundColor: colors.bg, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  fadeWrap: { position: 'absolute', left: 0, right: 0, height: 28 },
  ghost: { minHeight: 44, alignItems: 'center', justifyContent: 'center', alignSelf: 'center', paddingHorizontal: 16 },
  card: { minHeight: 150, padding: 20, borderRadius: 20, borderCurve: 'continuous', backgroundColor: colors.card, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  dots: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginTop: 8 },
  dotHit: { height: 24, paddingHorizontal: 3, justifyContent: 'center' },
  dot: { height: 6, borderRadius: 3 },
});
