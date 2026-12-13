import { useEffect, useId, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, interpolate, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';
import { colors } from '../ui';

const N = 40;
/** Same burst as the comp: a golden-angle fan, so no two pieces share a path. */
export function pieces(n = N) {
  return Array.from({ length: n }, (_, i) => {
    const a = (((i * 137.5) % 360) * Math.PI) / 180, sp = 60 + ((i * 53) % 150);
    return {
      dx: Math.round(Math.cos(a) * sp * 1.3),
      up: -Math.round(80 + Math.abs(Math.sin(a)) * sp),
      dn: 260 + ((i * 31) % 240),
      rt: ((i * 97) % 720) - 360,
      delay: 620 + (i % 6) * 25,
      pink: i % 3 === 0,
      shape: i % 3 === 0 ? 'dot' : i % 4 === 0 ? 'bar' : 'chip',
    } as const;
  });
}

function Piece({ p }: { p: ReturnType<typeof pieces>[number] }) {
  const t = useSharedValue(0);
  useEffect(() => { t.set(withDelay(p.delay, withTiming(1, { duration: 1800, easing: Easing.bezier(0.33, 0, 0.67, 1) }))); }, [p.delay, t]);
  const style = useAnimatedStyle(() => ({
    opacity: interpolate(t.get(), [0, 0.01, 0.85, 1], [0, 1, 1, 0]),
    transform: [
      { translateX: p.dx * (1 - Math.pow(1 - t.get(), 2)) },
      { translateY: interpolate(t.get(), [0, 0.3, 1], [0, p.up, p.dn]) },
      { rotate: `${interpolate(t.get(), [0, 0.3, 1], [0, p.rt * 0.4, p.rt])}deg` },
    ],
  }));
  const size = p.shape === 'dot' ? { width: 5, height: 5, borderRadius: 2.5 } : p.shape === 'bar' ? { width: 4, height: 10, borderRadius: 1 } : { width: 6, height: 6, borderRadius: 1 };
  return <Animated.View style={[styles.piece, size, { backgroundColor: p.pink ? colors.pink : '#fff' }, style]} />;
}

/** Bursts from its own centre. Renders nothing with Reduce Motion on. */
export function Confetti() {
  const reduce = useReducedMotion();
  const list = useMemo(() => pieces(), []);
  if (reduce) return null;
  return <View pointerEvents="none" style={styles.origin}>{list.map((p, i) => <Piece key={i} p={p} />)}</View>;
}

/** Pink bloom that breathes. Static with Reduce Motion on. */
export function BreathingGlow({ size = 640 }: { size?: number }) {
  const id = useId().replace(/:/g, '');
  const reduce = useReducedMotion();
  const s = useSharedValue(reduce ? 1 : 0.4);
  const o = useSharedValue(reduce ? 1 : 0);
  useEffect(() => {
    if (reduce) return;
    o.set(withDelay(400, withTiming(1, { duration: 1200 })));
    s.set(withDelay(400, withSequence(
      withTiming(1, { duration: 1200, easing: Easing.bezier(0.2, 0.8, 0.2, 1) }),
      withRepeat(withSequence(withTiming(1.08, { duration: 3000, easing: Easing.inOut(Easing.sin) }), withTiming(1, { duration: 3000, easing: Easing.inOut(Easing.sin) })), -1),
    )));
  }, [reduce, s, o]);
  const style = useAnimatedStyle(() => ({ opacity: o.get(), transform: [{ scale: s.get() }] }));
  return (
    <Animated.View pointerEvents="none" style={[{ width: size, height: size, marginLeft: -size / 2, marginTop: -size / 2, position: 'absolute', left: '50%', top: 0 }, style]}>
      <Svg width={size} height={size}>
        <Defs>
          <RadialGradient id={id} cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={colors.pink} stopOpacity="0.46" />
            <Stop offset="0.42" stopColor={colors.pink} stopOpacity="0.16" />
            <Stop offset="0.62" stopColor={colors.pink} stopOpacity="0.04" />
            <Stop offset="0.75" stopColor={colors.pink} stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Circle cx={size / 2} cy={size / 2} r={size / 2} fill={`url(#${id})`} />
      </Svg>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  origin: { position: 'absolute', left: '50%', top: 0, width: 0, height: 0 },
  piece: { position: 'absolute', left: -3, top: 0 },
});
