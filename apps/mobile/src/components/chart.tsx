import { Fragment, useEffect, useId, useMemo, useState } from 'react';
import { PanResponder, StyleSheet, View } from 'react-native';
import { Text } from '../ui/type';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import { movingAvg, smoothPath, snapIndex, toPoints } from '../lib/chart';
import { colors, haptic } from '../ui';

export type Day = { label: string; clicks: number; signups: number };

// Smooth pink area chart with a dot on every day that had a sign-up. Drag to read a day.
export function AreaChart({ days, height = 170, average }: { days: Day[]; height?: number; average?: boolean }) {
  const id = useId().replace(/:/g, '');
  const reduce = useReducedMotion();
  const [w, setW] = useState(0);
  const [at, setAt] = useState<number | null>(null);
  const n = days.length;
  const pts = useMemo(() => (w ? toPoints(average ? movingAvg(days.map((d) => d.clicks)) : days.map((d) => d.clicks), w, height) : []), [days, w, height, average]);
  const line = smoothPath(pts);

  const reveal = useSharedValue(0);
  useEffect(() => {
    if (!w) return;
    reveal.set(reduce ? w : 0);
    if (!reduce) reveal.set(withTiming(w, { duration: 1100, easing: Easing.bezier(0.4, 0, 0.2, 1) }));
  }, [w, reduce, reveal, days]);
  const clip = useAnimatedStyle(() => ({ width: reveal.get() }));

  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > Math.abs(g.dy) + 2,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (e) => setAt(snapIndex(e.nativeEvent.locationX, w, n)),
        onPanResponderMove: (e) => setAt(snapIndex(e.nativeEvent.locationX, w, n)),
        onPanResponderRelease: () => setAt(null),
        onPanResponderTerminate: () => setAt(null),
      }),
    [w, n],
  );
  // One tick each time the finger lands on a new day.
  useEffect(() => { if (at !== null) haptic.select(); }, [at]);

  const sel = at !== null ? days[at] : null;
  const f = at !== null && n > 1 ? at / (n - 1) : 0;
  return (
    <View style={{ height }} onLayout={(e) => setW(e.nativeEvent.layout.width)} accessible accessibilityLabel={`Clicks per day, last ${n} days`}>
      {!!pts.length && (
        <Animated.View style={[{ height, overflow: 'hidden' }, clip]}>
          <Svg width={w} height={height}>
            <Defs>
              <LinearGradient id={'a' + id} x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={colors.pink} stopOpacity="0.38" />
                <Stop offset="1" stopColor={colors.pink} stopOpacity="0" />
              </LinearGradient>
            </Defs>
            <Path d={`${line} L${w} ${height} L0 ${height}Z`} fill={`url(#a${id})`} />
            <Path d={line} fill="none" stroke="#ff7aa0" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
            {pts.map((p, i) =>
              days[i].signups > 0 ? (
                <Fragment key={i}>
                  <Circle cx={p[0]} cy={p[1]} r={9} fill={colors.pink} opacity={0.3} />
                  <Circle cx={p[0]} cy={p[1]} r={4} fill="#fff" />
                </Fragment>
              ) : null,
            )}
          </Svg>
        </Animated.View>
      )}
      {at !== null && !!pts[at] && sel && (
        <>
          <View pointerEvents="none" style={[styles.cross, { left: pts[at][0], top: 26, bottom: 22 }]} />
          <View pointerEvents="none" style={[styles.dot, { left: pts[at][0] - 4.5, top: pts[at][1] - 4.5 }]} />
          <View pointerEvents="none" style={[styles.tip, f < 0.25 ? { left: 0 } : f > 0.75 ? { right: 0 } : { left: pts[at][0] - 60 }]}>
            <Text style={styles.tipText} numberOfLines={1}>
              {sel.label} {'·'} {sel.clicks} {sel.clicks === 1 ? 'click' : 'clicks'}
              {sel.signups ? ` · ${sel.signups} ${sel.signups === 1 ? 'sign-up' : 'sign-ups'}` : ''}
            </Text>
          </View>
        </>
      )}
      <View style={StyleSheet.absoluteFill} {...pan.panHandlers} />
      <View style={styles.axis} pointerEvents="none">
        <Text style={styles.axisText}>{days[0]?.label}</Text>
        <Text style={styles.axisText}>Today</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  cross: { position: 'absolute', width: 1, backgroundColor: 'rgba(255,255,255,0.4)' },
  dot: { position: 'absolute', width: 9, height: 9, borderRadius: 4.5, backgroundColor: '#fff', shadowColor: '#fff', shadowOpacity: 0.8, shadowRadius: 6, shadowOffset: { width: 0, height: 0 } },
  tip: { position: 'absolute', top: 0, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, backgroundColor: 'rgba(40,40,44,0.92)' },
  tipText: { fontSize: 14, color: colors.ink },
  axis: { position: 'absolute', left: 16, right: 16, bottom: 0, flexDirection: 'row', justifyContent: 'space-between' },
  axisText: { fontSize: 14, color: 'rgba(255,255,255,0.4)' },
});
