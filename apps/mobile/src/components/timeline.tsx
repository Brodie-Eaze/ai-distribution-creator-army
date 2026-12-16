import { useEffect, useId } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from '../ui/type';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { colors } from '../ui';

export type Step = { key: string; title: string; sub: string };

// Vertical timeline. When filled, a white to pink line draws down the rail and the dots light up.
export function VTimeline({ steps, filled }: { steps: Step[]; filled: boolean }) {
  const id = useId().replace(/:/g, '');
  const reduce = useReducedMotion();
  const f = useSharedValue(0);
  useEffect(() => {
    const to = filled ? 1 : 0;
    f.set(reduce ? to : withDelay(200, withTiming(to, { duration: 900, easing: Easing.bezier(0.4, 0, 0.2, 1) })));
  }, [filled, reduce, f]);
  const fill = useAnimatedStyle(() => ({ transform: [{ scaleY: f.get() }] }));
  return (
    <View style={styles.wrap} accessibilityRole="list">
      <View style={styles.track} />
      <Animated.View style={[styles.track, { backgroundColor: 'transparent', transformOrigin: 'top' }, fill]}>
        <Svg width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 1 1">
          <Defs>
            <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor="#fff" />
              <Stop offset="1" stopColor={colors.pink} />
            </LinearGradient>
          </Defs>
          <Rect width="1" height="1" fill={`url(#${id})`} />
        </Svg>
      </Animated.View>
      {steps.map((s) => (
        <View key={s.key} style={styles.row} accessible accessibilityLabel={`${s.title}. ${s.sub}`}>
          <View style={[styles.dot, filled && styles.dotOn]} />
          <Text style={styles.title}>{s.title}</Text>
          <Text style={styles.sub}>{s.sub}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingLeft: 28 },
  track: { position: 'absolute', left: 5, top: 10, bottom: 10, width: 1.5, borderRadius: 1, backgroundColor: 'rgba(255,255,255,0.14)' },
  row: { paddingTop: 6, paddingBottom: 14 },
  dot: { position: 'absolute', left: -28, top: 9, width: 12, height: 12, borderRadius: 6, backgroundColor: colors.bg, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.4)' },
  dotOn: { backgroundColor: '#fff', borderColor: '#fff', shadowColor: '#fff', shadowOpacity: 0.6, shadowRadius: 6, shadowOffset: { width: 0, height: 0 } },
  title: { fontSize: 14, lineHeight: 20, color: colors.ink },
  sub: { fontSize: 14, lineHeight: 20, color: colors.muted },
});
