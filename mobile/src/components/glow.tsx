import { useEffect, useId, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { colors, T } from '../ui';

// Deep navy card with a blue glow in one corner. The brand moment on Home and Earnings.
export function GlowCard({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const id = useId().replace(/:/g, '');
  return (
    <View style={[styles.card, style]}>
      <Svg style={StyleSheet.absoluteFill} preserveAspectRatio="none" viewBox="0 0 100 100">
        <Defs>
          <LinearGradient id={'bg' + id} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor="#262626" />
            <Stop offset="1" stopColor="#0a0a0a" />
          </LinearGradient>
          <RadialGradient id={'gl' + id} cx="88" cy="0" r="75" gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor="#ffffff" stopOpacity="0.14" />
            <Stop offset="1" stopColor="#ffffff" stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Rect width="100" height="100" fill={`url(#bg${id})`} />
        <Rect width="100" height="100" fill={`url(#gl${id})`} />
      </Svg>
      {children}
    </View>
  );
}

// Running total as a smooth area line. Values are drawn as given; no smoothing of the data itself.
export function Spark({ values, height = 64 }: { values: number[]; height?: number }) {
  const id = useId().replace(/:/g, '');
  const [w, setW] = useState(0);
  const max = Math.max(...values, 1), n = values.length;
  const pts = w && n > 1 ? values.map((v, i) => [(i / (n - 1)) * w, height - 4 - (v / max) * (height - 8)]) : [];
  const line = pts.map(([x, y], i) => (i ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1)).join(' ');
  return (
    <View style={{ height }} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {!!pts.length && (
        <Svg width={w} height={height}>
          <Defs>
            <LinearGradient id={'s' + id} x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0" stopColor={colors.grad[0]} />
              <Stop offset="0.5" stopColor={colors.grad[1]} />
              <Stop offset="1" stopColor={colors.grad[2]} />
            </LinearGradient>
            <LinearGradient id={'f' + id} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={colors.grad[1]} stopOpacity="0.28" />
              <Stop offset="1" stopColor={colors.grad[1]} stopOpacity="0" />
            </LinearGradient>
          </Defs>
          <Path d={`${line} L ${w} ${height} L 0 ${height} Z`} fill={`url(#f${id})`} />
          <Path d={line} stroke={`url(#s${id})`} strokeWidth={2.5} fill="none" strokeLinejoin="round" strokeLinecap="round" />
        </Svg>
      )}
    </View>
  );
}

// Counts up to the figure on first show, then follows it.
export function useCountUp(target: number, ms = 900) {
  const [v, setV] = useState(0);
  useEffect(() => {
    let raf = 0;
    const start = Date.now(), from = 0;
    const tick = () => {
      const t = Math.min(1, (Date.now() - start) / ms);
      setV(from + (target - from) * (1 - Math.pow(1 - t, 3)));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return v;
}

// Pressable that springs down a little when touched, like Instagram buttons.
export function Press({ style, children, ...p }: PressableProps & { style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const s = useSharedValue(1);
  const a = useAnimatedStyle(() => ({ transform: [{ scale: s.get() }] }));
  return (
    <Pressable {...p} style={{ flex: StyleSheet.flatten(style)?.flex }} onPressIn={(e) => { s.set(withSpring(0.96, { damping: 20, stiffness: 400 })); p.onPressIn?.(e); }}
      onPressOut={(e) => { s.set(withSpring(1, { damping: 14, stiffness: 300 })); p.onPressOut?.(e); }}>
      <Animated.View style={[style, a]}>{children}</Animated.View>
    </Pressable>
  );
}

// Avatar with the story-ring gradient.
export function Ring({ children, size = 36 }: { children: ReactNode; size?: number }) {
  const id = useId().replace(/:/g, ''), o = size + 6;
  return (
    <View style={{ width: o, height: o, padding: 2 }}>
      <Svg style={StyleSheet.absoluteFill} width={o} height={o}>
        <Defs>
          <LinearGradient id={'r' + id} x1="0" y1="1" x2="1" y2="0">
            <Stop offset="0" stopColor={colors.grad[0]} />
            <Stop offset="0.5" stopColor={colors.grad[1]} />
            <Stop offset="1" stopColor={colors.grad[2]} />
          </LinearGradient>
        </Defs>
        <Rect width={o} height={o} rx={o / 2} fill={`url(#r${id})`} />
      </Svg>
      <View style={{ flex: 1, borderRadius: size / 2, padding: 1.5, backgroundColor: colors.bg, overflow: 'hidden' }}>{children}</View>
    </View>
  );
}

export const Eyebrow = ({ children }: { children: string }) => (
  <T v="caption" style={{ color: 'rgba(235,235,245,0.6)', letterSpacing: 1.2, fontWeight: '600' }}>{children.toUpperCase()}</T>
);

const styles = StyleSheet.create({
  card: { borderRadius: 24, borderCurve: 'continuous', overflow: 'hidden', padding: 20, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.10)' },
});

// Progress fill in the brand gradient, grows in on mount.
export function Bar({ pct }: { pct: number }) {
  const w = useSharedValue(0);
  useEffect(() => { w.set(withSpring(pct, { damping: 18, stiffness: 90 })); }, [pct, w]);
  const a = useAnimatedStyle(() => ({ width: `${w.get() * 100}%` }));
  return (
    <Animated.View style={[{ height: '100%', borderRadius: 4, overflow: 'hidden' }, a]}>
      <Svg width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 100 1">
        <Defs>
          <LinearGradient id="bar" x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor={colors.grad[0]} />
            <Stop offset="0.5" stopColor={colors.grad[1]} />
            <Stop offset="1" stopColor={colors.grad[2]} />
          </LinearGradient>
        </Defs>
        <Rect width="100" height="1" fill="url(#bar)" />
      </Svg>
    </Animated.View>
  );
}
