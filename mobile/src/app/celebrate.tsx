import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, FadeIn, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSpring, withTiming } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { readyLine } from '../lib/format';
import { useApi } from '../lib/hooks';
import type { EarningsFull, Me } from '../lib/types';
import { Button, colors, font, haptic, Logo, money, shareText, SIDE, T } from '../ui';

// The blue and white burst around the logo: dots, bars and streaks (the mockup's golden angle layout).
const BITS = Array.from({ length: 90 }, (_, i) => {
  const a = (i * 137.5 * Math.PI) / 180;
  const r = 70 + ((i * 53) % 190);
  const kind = i % 3;
  return {
    dx: Math.cos(a) * r,
    dy: Math.sin(a) * r * 0.8,
    rot: (a * 57.3 + 90) % 360,
    color: i % 4 ? colors.accent : i % 8 ? colors.ink : '#60a5fa',
    op: 0.45 + (i % 5) * 0.12,
    w: kind === 0 ? 6 : kind === 1 ? 10 : 3,
    h: kind === 0 ? 6 : kind === 1 ? 4 : 10 + (i % 4) * 4,
  };
});

function Bit({ b, reduce }: { b: (typeof BITS)[number]; reduce: boolean }) {
  const t = useSharedValue(reduce ? 1 : 0);
  useEffect(() => {
    if (!reduce) t.value = withTiming(1, { duration: 1400, easing: Easing.out(Easing.cubic) });
  }, [reduce, t]);
  const s = useAnimatedStyle(() => ({
    opacity: b.op * Math.min(1, t.value * 3),
    transform: [{ translateX: b.dx * t.value }, { translateY: b.dy * t.value + 18 * t.value * t.value }, { rotate: `${b.rot + 90 * t.value}deg` }],
  }));
  return <Animated.View style={[{ position: 'absolute', width: b.w, height: b.h, borderRadius: b.w / 2, backgroundColor: b.color }, s]} />;
}

export default function Celebrate() {
  const reduce = useReducedMotion();
  const e = useApi<EarningsFull>('/earnings?range=30');
  const me = useApi<Me>('/me');
  const sale = e.data?.seat_sales.slice().sort((a, b) => b.date.localeCompare(a.date))[0];
  const target = sale?.amount.cents ?? 0;
  const [shown, setShown] = useState(0);
  const logo = useSharedValue(reduce ? 1 : 0.6);
  const logoStyle = useAnimatedStyle(() => ({ transform: [{ scale: logo.value }] }));

  useEffect(() => {
    haptic.success();
    if (!reduce) logo.value = withDelay(80, withSpring(1, { stiffness: 260, damping: 14 }));
  }, [reduce, logo]);

  // Count up over 600ms in tabular figures.
  useEffect(() => {
    if (!target) return;
    if (reduce) return setShown(target);
    const start = Date.now();
    const id = setInterval(() => {
      const k = Math.min(1, (Date.now() - start) / 600);
      setShown(Math.round(target * (1 - Math.pow(1 - k, 3))));
      if (k >= 1) clearInterval(id);
    }, 16);
    return () => clearInterval(id);
  }, [target, reduce]);

  const ready = sale ? readyLine(sale.state).replace(/^Ready on/, 'Ready to pay out on').replace(/^Ready now$/, 'Ready to pay out now') : ' ';
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, backgroundImage: 'radial-gradient(120% 60% at 100% 0%, rgba(59,130,246,0.07), transparent 55%)' }}>
      <SafeAreaView style={{ flex: 1 }}>
        <View style={styles.burst} pointerEvents="none">
          <View style={styles.halo} />
          {BITS.map((b, i) => (
            <Bit key={i} b={b} reduce={reduce} />
          ))}
          <Animated.View style={logoStyle}>
            <Logo size={96} />
          </Animated.View>
        </View>
        {sale && (
          <Animated.View entering={FadeIn.duration(300)} style={{ alignItems: 'center', paddingHorizontal: SIDE }} accessible accessibilityLabel={`You made a sale. Plus ${money(sale.amount).amount}. ${ready}`}>
            <T muted style={{ fontSize: 16, fontFamily: font.medium }}>You made a sale</T>
            <Text maxFontSizeMultiplier={1.1} adjustsFontSizeToFit numberOfLines={1} style={styles.fig}>
              +{money({ ...sale.amount, cents: shown }).amount}
            </Text>
            <T muted style={{ fontSize: 16 }}>{ready}</T>
          </Animated.View>
        )}
        <View style={{ flex: 1 }} />
        <View style={{ paddingHorizontal: SIDE, paddingBottom: 8, gap: 6 }}>
          <Button variant="primary" icon="share" label="Share my link" disabled={!me.data} onPress={() => me.data && shareText(me.data.main_link)} />
          <Button variant="ghost" label="Done" onPress={() => (router.canGoBack() ? router.back() : router.replace('/home'))} />
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  burst: { height: 470, alignItems: 'center', justifyContent: 'center', marginTop: -20 },
  halo: { position: 'absolute', width: 420, height: 420, borderRadius: 210, backgroundImage: 'radial-gradient(closest-side, rgba(59,130,246,0.16), transparent)' },
  fig: { fontFamily: font.medium, fontSize: 60, lineHeight: 72, letterSpacing: -1.8, color: colors.ink, fontVariant: ['tabular-nums'], marginVertical: 4 },
});
