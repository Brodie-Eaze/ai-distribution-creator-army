import { useEffect, useId, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withSpring, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Defs, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { colors, T } from '../ui';

// Shiny dark card: warm glows in two corners, a diagonal sheen and a lit top edge, like a premium payment card.
export function GlowCard({ children, style, silver }: { children: ReactNode; style?: StyleProp<ViewStyle>; silver?: boolean }) {
  const id = useId().replace(/:/g, '');
  if (silver) return (
    <View style={[styles.card, { borderColor: 'rgba(255,255,255,0.6)' }, style]}>
      <Svg style={StyleSheet.absoluteFill} preserveAspectRatio="none" viewBox="0 0 100 100">
        <Defs>
          <LinearGradient id={'m' + id} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor="#f7f7f8" />
            <Stop offset="0.45" stopColor="#d9d9de" />
            <Stop offset="0.7" stopColor="#eeeef1" />
            <Stop offset="1" stopColor="#c7c7cd" />
          </LinearGradient>
          <LinearGradient id={'sh' + id} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0.25" stopColor="#ffffff" stopOpacity="0" />
            <Stop offset="0.4" stopColor="#ffffff" stopOpacity="0.7" />
            <Stop offset="0.55" stopColor="#ffffff" stopOpacity="0" />
          </LinearGradient>
        </Defs>
        <Rect width="100" height="100" fill={`url(#m${id})`} />
        <Rect width="100" height="100" fill={`url(#sh${id})`} />
      </Svg>
      {children}
    </View>
  );
  return (
    <View style={[styles.card, style]}>
      <Svg style={StyleSheet.absoluteFill} preserveAspectRatio="none" viewBox="0 0 100 100">
        <Defs>
          <LinearGradient id={'bg' + id} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor="#1f1a22" />
            <Stop offset="1" stopColor="#09080b" />
          </LinearGradient>
          <RadialGradient id={'a' + id} cx="100" cy="0" r="80" gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor={colors.grad[2]} stopOpacity="0.38" />
            <Stop offset="1" stopColor={colors.grad[2]} stopOpacity="0" />
          </RadialGradient>
          <RadialGradient id={'b' + id} cx="0" cy="100" r="75" gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor={colors.grad[0]} stopOpacity="0.26" />
            <Stop offset="1" stopColor={colors.grad[0]} stopOpacity="0" />
          </RadialGradient>
          <LinearGradient id={'sh' + id} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0.3" stopColor="#ffffff" stopOpacity="0" />
            <Stop offset="0.45" stopColor="#ffffff" stopOpacity="0.09" />
            <Stop offset="0.6" stopColor="#ffffff" stopOpacity="0" />
          </LinearGradient>
        </Defs>
        <Rect width="100" height="100" fill={`url(#bg${id})`} />
        <Rect width="100" height="100" fill={`url(#a${id})`} />
        <Rect width="100" height="100" fill={`url(#b${id})`} />
        <Rect width="100" height="100" fill={`url(#sh${id})`} />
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
  // Smooth curve through the points (monotone-ish cubic), so a running total reads as a rise, not a staircase.
  const line = pts.map(([x, y], i) => {
    if (!i) return `M${x.toFixed(1)} ${y.toFixed(1)}`;
    const [px, py] = pts[i - 1], mx = (px + x) / 2;
    return `C${mx.toFixed(1)} ${py.toFixed(1)} ${mx.toFixed(1)} ${y.toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)}`;
  }).join(' ');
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
export function Ring({ children, size = 36, filled }: { children: ReactNode; size?: number; filled?: boolean }) {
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
      <View style={{ flex: 1, borderRadius: size / 2, padding: 1.5, backgroundColor: filled ? 'transparent' : colors.bg, overflow: 'hidden' }}>
        <View style={{ flex: 1, borderRadius: size / 2, backgroundColor: filled ? 'transparent' : colors.card, overflow: 'hidden' }}>{children}</View>
      </View>
    </View>
  );
}

export const Eyebrow = ({ children, dark }: { children: string; dark?: boolean }) => (
  <T v="caption" style={{ color: dark ? 'rgba(0,0,0,0.5)' : 'rgba(235,235,245,0.6)', letterSpacing: 1.2, fontWeight: '600' }}>{children.toUpperCase()}</T>
);

const styles = StyleSheet.create({
  card: { borderRadius: 24, borderCurve: 'continuous', overflow: 'hidden', padding: 20, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.16)', borderTopColor: 'rgba(255,255,255,0.28)' },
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

// Small formation mark for cards: gradient leader, then the army.
export function Mark({ size = 22, ink = '#0a0a0a' }: { size?: number; ink?: string }) {
  const id = useId().replace(/:/g, '');
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48">
      <Defs>
        <LinearGradient id={'h' + id} x1="0" y1="1" x2="1" y2="0">
          <Stop offset="0" stopColor={colors.grad[0]} />
          <Stop offset="0.5" stopColor={colors.grad[1]} />
          <Stop offset="1" stopColor={colors.grad[2]} />
        </LinearGradient>
      </Defs>
      <Circle cx="24" cy="12.6" r="5.4" fill={`url(#h${id})`} />
      <Circle cx="17.4" cy="24" r="5.4" fill={ink} /><Circle cx="30.6" cy="24" r="5.4" fill={ink} />
      <Circle cx="10.8" cy="35.4" r="5.4" fill={ink} opacity={0.5} /><Circle cx="24" cy="35.4" r="5.4" fill={ink} opacity={0.5} /><Circle cx="37.2" cy="35.4" r="5.4" fill={ink} opacity={0.5} />
    </Svg>
  );
}

const Grad = ({ id, x1 = '0', y1 = '1', x2 = '1', y2 = '0' }: { id: string; x1?: string; y1?: string; x2?: string; y2?: string }) => (
  <LinearGradient id={id} x1={x1} y1={y1} x2={x2} y2={y2}>
    <Stop offset="0" stopColor={colors.grad[0]} />
    <Stop offset="0.5" stopColor={colors.grad[1]} />
    <Stop offset="1" stopColor={colors.grad[2]} />
  </LinearGradient>
);

// Soft colour light that drifts slowly behind the hero. Pure decoration, so it ignores touches and screen readers.
export function Aurora({ height }: { height: number }) {
  const t = useSharedValue(0);
  useEffect(() => { t.set(withRepeat(withTiming(1, { duration: 9000, easing: Easing.inOut(Easing.sin) }), -1, true)); }, [t]);
  const a = useAnimatedStyle(() => ({ transform: [{ translateX: -30 + t.get() * 60 }, { translateY: -10 + t.get() * 20 }] }));
  const b = useAnimatedStyle(() => ({ transform: [{ translateX: 30 - t.get() * 60 }, { scale: 1 + t.get() * 0.15 }] }));
  const blob = (c: string, o: number) => (
    <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
      <Defs><RadialGradient id={'au' + c.slice(1)} cx="50" cy="50" r="50" gradientUnits="userSpaceOnUse"><Stop offset="0" stopColor={c} stopOpacity={o} /><Stop offset="1" stopColor={c} stopOpacity="0" /></RadialGradient></Defs>
      <Rect width="100" height="100" fill={`url(#au${c.slice(1)})`} />
    </Svg>
  );
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[StyleSheet.absoluteFill, { height, overflow: 'hidden' }]}>
      <Animated.View style={[{ position: 'absolute', width: '90%', height: height * 0.9, left: '-20%', top: -height * 0.2 }, a]}>{blob(colors.grad[0], 0.35)}</Animated.View>
      <Animated.View style={[{ position: 'absolute', width: '90%', height: height * 0.85, right: '-25%', top: -height * 0.1 }, b]}>{blob(colors.grad[2], 0.4)}</Animated.View>
      <Animated.View style={[{ position: 'absolute', width: '70%', height: height * 0.55, left: '20%', top: height * 0.4 }, a]}>{blob(colors.grad[1], 0.22)}</Animated.View>
    </View>
  );
}

// The earnings line with a neon glow: wide faint strokes under a crisp gradient one.
export function GlowLine({ values, height = 120 }: { values: number[]; height?: number }) {
  const id = useId().replace(/:/g, '');
  const [w, setW] = useState(0);
  const max = Math.max(...values, 1), n = values.length;
  const pts = w && n > 1 ? values.map((v, i) => [12 + (i / (n - 1)) * (w - 36), height - 10 - (v / max) * (height - 30)]) : [];
  const d = pts.map(([x, y], i) => {
    if (!i) return `M${x.toFixed(1)} ${y.toFixed(1)}`;
    const [px, py] = pts[i - 1], mx = (px + x) / 2;
    return `C${mx.toFixed(1)} ${py.toFixed(1)} ${mx.toFixed(1)} ${y.toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)}`;
  }).join(' ');
  const last = pts.at(-1);
  return (
    <View style={{ height }} onLayout={(e) => setW(e.nativeEvent.layout.width)} accessibilityElementsHidden>
      {!!pts.length && (
        <Svg width={w} height={height}>
          <Defs>
            <Grad id={'g' + id} y1="0" y2="0" />
            <LinearGradient id={'f' + id} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={colors.grad[1]} stopOpacity="0.25" />
              <Stop offset="1" stopColor={colors.grad[1]} stopOpacity="0" />
            </LinearGradient>
          </Defs>
          <Path d={`${d} L ${last?.[0] ?? w} ${height} L ${pts[0]?.[0] ?? 0} ${height} Z`} fill={`url(#f${id})`} />
          <Path d={d} stroke={`url(#g${id})`} strokeWidth={14} strokeOpacity={0.12} fill="none" strokeLinecap="round" />
          <Path d={d} stroke={`url(#g${id})`} strokeWidth={6} strokeOpacity={0.25} fill="none" strokeLinecap="round" />
          <Path d={d} stroke={`url(#g${id})`} strokeWidth={2.5} fill="none" strokeLinecap="round" />
          {last && <Circle cx={last[0]} cy={last[1]} r={11} fill={colors.grad[2]} opacity={0.3} />}
          {last && <Circle cx={last[0]} cy={last[1]} r={5} fill="#fff" />}
        </Svg>
      )}
    </View>
  );
}

// Gradient ring that fills to show progress, around any avatar.
export function ProgressRing({ pct, size = 40, stroke = 3, children }: { pct: number; size?: number; stroke?: number; children: ReactNode }) {
  const id = useId().replace(/:/g, '');
  const r = (size - stroke) / 2, c = 2 * Math.PI * r;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Defs><Grad id={'p' + id} /></Defs>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke="rgba(255,255,255,0.12)" strokeWidth={stroke} fill="none" />
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={`url(#p${id})`} strokeWidth={stroke} fill="none" strokeLinecap="round"
          strokeDasharray={`${c * Math.max(0.02, Math.min(1, pct))} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      </Svg>
      {children}
    </View>
  );
}

// The one big action: full-width brushed-silver pill.
export function GradButton({ label, icon, onPress, onLongPress }: { label: string; icon?: ReactNode; onPress: () => void; onLongPress?: () => void }) {
  const id = useId().replace(/:/g, '');
  return (
    <Press accessibilityRole="button" accessibilityLabel={label} onPress={onPress} onLongPress={onLongPress} style={{ height: 56, borderRadius: 28, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 }}>
      <Svg style={StyleSheet.absoluteFill} preserveAspectRatio="none" viewBox="0 0 100 100">
        <Defs>
          <LinearGradient id={'b' + id} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor="#ffffff" />
            <Stop offset="0.45" stopColor="#d4d4da" />
            <Stop offset="0.7" stopColor="#f2f2f5" />
            <Stop offset="1" stopColor="#bdbdc4" />
          </LinearGradient>
        </Defs>
        <Rect width="100" height="100" fill={`url(#b${id})`} />
      </Svg>
      {icon}
      <T style={{ fontSize: 17, fontWeight: '700', color: '#0a0a0a' }}>{label}</T>
    </Press>
  );
}

// A story bubble: gradient ring when there is something new, label under it.
export function Story({ label, fresh, onPress, children }: { label: string; fresh?: boolean; onPress: () => void; children: ReactNode }) {
  return (
    <Press accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={{ width: 76, alignItems: 'center', gap: 6 }}>
      {fresh ? <Ring size={62}>{children}</Ring> : (
        <View style={{ width: 68, height: 68, borderRadius: 34, padding: 3, borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)' }}>
          <View style={{ flex: 1, borderRadius: 31, backgroundColor: colors.card, overflow: 'hidden' }}>{children}</View>
        </View>
      )}
      <T v="caption" numberOfLines={1} style={{ color: fresh ? colors.ink : colors.muted }}>{label}</T>
    </Press>
  );
}
