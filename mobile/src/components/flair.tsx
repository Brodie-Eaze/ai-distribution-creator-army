import { useEffect, useId } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withTiming } from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Rect, Stop, Text as SvgText } from 'react-native-svg';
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
