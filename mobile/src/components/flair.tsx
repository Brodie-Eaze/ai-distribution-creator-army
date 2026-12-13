import { useEffect, useId, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withTiming } from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Path, Rect, Stop, Text as SvgText } from 'react-native-svg';
import { colors, T } from '../ui';

const stops = (opacity = 1) => colors.grad.map((c, i) => <Stop key={c} offset={i / 2} stopColor={c} stopOpacity={opacity} />);

// A big figure filled with the brand gradient.
export function GradNumber({ value, size = 104 }: { value: string; size?: number }) {
  const id = useId().replace(/:/g, '');
  const w = Math.ceil(value.length * size * 0.58) + 8, h = Math.ceil(size * 1.08);
  return (
    <Svg width={w} height={h} accessibilityElementsHidden>
      <Defs>
        <LinearGradient id={'n' + id} x1="0" y1="0" x2="1" y2="1">{stops()}</LinearGradient>
      </Defs>
      <SvgText x={0} y={size * 0.9} fontSize={size} fontWeight="200" letterSpacing={-size * 0.04} fill={`url(#n${id})`}>{value}</SvgText>
    </Svg>
  );
}

// Stand-in cover for a text-only creative: the brand gradient, dimmed, with its first letter.
export function Cover({ title, width, height, radius = 12 }: { title: string; width: number; height: number; radius?: number }) {
  const id = useId().replace(/:/g, '');
  return (
    <View style={{ width, height, borderRadius: radius, borderCurve: 'continuous', overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
      <Svg style={StyleSheet.absoluteFill} width={width} height={height}>
        <Defs><LinearGradient id={'c' + id} x1="0" y1="0" x2="1" y2="1">{stops(0.55)}</LinearGradient></Defs>
        <Rect width={width} height={height} fill="#0a0a0a" />
        <Rect width={width} height={height} fill={`url(#c${id})`} />
      </Svg>
      {width < 80
        ? <T style={{ fontSize: width * 0.5, lineHeight: width * 0.62, fontWeight: '200', color: '#fff' }}>{title.trim().charAt(0).toUpperCase()}</T>
        : <T numberOfLines={4} style={{ alignSelf: 'stretch', paddingHorizontal: 12, fontSize: Math.round(width / 7.5), lineHeight: Math.round(width / 6), fontWeight: '300', letterSpacing: -0.2, color: '#fff' }}>{title}</T>}
    </View>
  );
}

// Soft dark fade at the bottom of a tile so white labels read over any image.
export function Fade({ height = '50%' }: { height?: `${number}%` | number }) {
  const id = useId().replace(/:/g, '');
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height }}>
      <Svg width="100%" height="100%">
        <Defs><LinearGradient id={'d' + id} x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor="#000" stopOpacity={0} /><Stop offset="1" stopColor="#000" stopOpacity={0.7} /></LinearGradient></Defs>
        <Rect width="100%" height="100%" fill={`url(#d${id})`} />
      </Svg>
    </View>
  );
}

// A glowing dot that breathes, for anything live.
export function Pulse({ size = 8 }: { size?: number }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withRepeat(withTiming(1, { duration: 1600, easing: Easing.out(Easing.quad) }), -1, false);
  }, [t]);
  const halo = useAnimatedStyle(() => ({ opacity: 0.6 * (1 - t.value), transform: [{ scale: 1 + t.value * 1.8 }] }));
  return (
    <View style={{ width: size, height: size }}>
      <Animated.View style={[StyleSheet.absoluteFill, { borderRadius: size, backgroundColor: colors.grad[1] }, halo]} />
      <View style={[StyleSheet.absoluteFill, { borderRadius: size, backgroundColor: colors.grad[1] }]} />
    </View>
  );
}

// Fades and lifts its child in, staggered by index.
export function Rise({ index = 0, children }: { index?: number; children: React.ReactNode }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withDelay(index * 70, withTiming(1, { duration: 520, easing: Easing.out(Easing.cubic) }));
  }, [t, index]);
  const s = useAnimatedStyle(() => ({ opacity: t.value, transform: [{ translateY: (1 - t.value) * 14 }] }));
  return <Animated.View style={s}>{children}</Animated.View>;
}

// Clicks, sign-ups and sales as one ribbon that narrows at each step.
export function Funnel({ stages }: { stages: { label: string; value: number }[] }) {
  const id = useId().replace(/:/g, '');
  const [w, setW] = useState(0);
  const H = 132, mid = H / 2, top = Math.max(1, stages[0]?.value ?? 1);
  // sqrt keeps a 50:2 drop readable instead of a hairline.
  const half = (v: number) => Math.max(3, (Math.sqrt(v / top) * (H - 8)) / 2);
  const step = stages.length > 1 ? w / (stages.length - 1) : w;
  const xs = stages.map((_, i) => i * step), hs = stages.map((s) => half(s.value));
  const edge = (sign: 1 | -1) => xs.map((x, i) => {
    const y = mid + sign * hs[i];
    if (!i) return `M0 ${y}`;
    const px = xs[i - 1], py = mid + sign * hs[i - 1], cx = (px + x) / 2;
    return `C${cx} ${py} ${cx} ${y} ${x} ${y}`;
  }).join(' ');
  const lower = xs.map((x, i) => ({ x, y: mid + hs[i] })).reverse();
  const back = lower.map((p, i) => {
    if (!i) return `L${p.x} ${p.y}`;
    const q = lower[i - 1], cx = (q.x + p.x) / 2;
    return `C${cx} ${q.y} ${cx} ${p.y} ${p.x} ${p.y}`;
  }).join(' ');
  return (
    <View>
      <View style={styles.funnelLabels}>
        {stages.map((s, i) => (
          <View key={s.label} style={{ flex: 1, alignItems: i === 0 ? 'flex-start' : i === stages.length - 1 ? 'flex-end' : 'center' }}>
            <T style={styles.funnelValue}>{s.value.toLocaleString('en-AU')}</T>
            <T v="caption" muted>{s.label}</T>
          </View>
        ))}
      </View>
      <View style={{ height: H, marginTop: 10 }} onLayout={(e) => setW(e.nativeEvent.layout.width)} accessibilityElementsHidden>
        {w > 0 && (
          <Svg width={w} height={H}>
            <Defs>
              <LinearGradient id={'f' + id} x1="0" y1="0" x2="1" y2="0">{stops(0.34)}</LinearGradient>
              <LinearGradient id={'s' + id} x1="0" y1="0" x2="1" y2="0">{stops()}</LinearGradient>
            </Defs>
            <Path d={`${edge(-1)} ${back} Z`} fill={`url(#f${id})`} />
            <Path d={edge(-1)} stroke={`url(#s${id})`} strokeWidth={1.5} fill="none" />
            <Path d={edge(1)} stroke={`url(#s${id})`} strokeWidth={1.5} fill="none" />
          </Svg>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  funnelLabels: { flexDirection: 'row' },
  funnelValue: { fontSize: 30, lineHeight: 34, fontWeight: '200', letterSpacing: -0.8, color: colors.ink, fontVariant: ['tabular-nums'] },
});
