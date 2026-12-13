import { BlurView } from 'expo-blur';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useId, useState } from 'react';
import { Pressable, Share, StyleSheet, Switch, Text, View } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  FadeOut,
  interpolateColor,
  SlideInDown,
  SlideOutDown,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { BreathingGlow, Confetti } from '../components/confetti';
import { useCountUp } from '../components/glow';
import { PillButton } from '../components/pill';
import { bareLink, dayLabel, shortLink } from '../lib/format';
import { useApi } from '../lib/hooks';
import type { EarningsFull, Me } from '../lib/types';
import { colors, EmptyState, haptic, LoadError, money, Skeleton, T } from '../ui';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const AnimatedPath = Animated.createAnimatedComponent(Path);
type Sale = EarningsFull['seat_sales'][number];

export default function Celebrate() {
  const { sale: id } = useLocalSearchParams<{ sale?: string }>();
  const e = useApi<EarningsFull>('/earnings?range=30');
  const me = useApi<Me>('/me');
  const insets = useSafeAreaInsets();
  const sales = e.data?.seat_sales;
  const sale = id ? sales?.find((s) => s.id === id) : sales?.slice().sort((a, b) => b.date.localeCompare(a.date))[0];
  const saleKey = sale?.id ?? sale?.date;
  const [share, setShare] = useState(false);
  useEffect(() => { if (saleKey) haptic.success(); }, [saleKey]);
  const done = () => (router.canGoBack() ? router.back() : router.replace('/home'));
  const anchor = insets.top + 190;
  return (
    <View style={styles.root}>
      <Stack.Screen options={{ headerShown: false, presentation: 'fullScreenModal', animation: 'fade', gestureEnabled: false }} />
      {sale ? (
        <>
          <View style={[styles.anchor, { top: anchor }]}>
            <BreathingGlow />
            <Confetti />
          </View>
          <Body sale={sale} link={me.data?.main_link ?? null} top={insets.top + 46} />
          <View style={[styles.foot, { paddingBottom: Math.max(insets.bottom, 16) }]}>
            <Animated.View entering={FadeInDown.delay(2500).duration(350)}>
              <PillButton label="View earnings" onPress={() => router.dismissTo('/earnings')} />
              <View style={styles.row}>
                <Pressable accessibilityRole="button" onPress={() => setShare(true)} style={({ pressed }) => [styles.share, pressed && { opacity: 0.7 }]}>
                  <Text style={styles.shareText}>Share the news</Text>
                </Pressable>
                <Pressable accessibilityRole="button" onPress={done} style={({ pressed }) => [styles.done, pressed && { opacity: 0.7 }]}>
                  <Text style={styles.doneText}>Done</Text>
                </Pressable>
              </View>
            </Animated.View>
          </View>
          {share && <ShareNews sale={sale} me={me.data} onClose={() => setShare(false)} />}
        </>
      ) : (
        <View style={{ padding: 24, paddingTop: insets.top + 60 }}>
          <LoadError error={e.error} updatedAt={e.updatedAt} onRetry={e.reload} />
          {e.loading ? <Skeleton /> : <EmptyState title="Sale details unavailable" />}
          <PillButton variant="glass" label="Done" onPress={done} style={{ marginTop: 20 }} />
        </View>
      )}
    </View>
  );
}

function Body({ sale, link, top }: { sale: Sale; link: string | null; top: number }) {
  const shown = useCountUp(sale.amount.cents / 100, 900);
  const text = new Intl.NumberFormat('en-AU', { style: 'currency', currency: sale.amount.currency, currencyDisplay: 'narrowSymbol' }).format(shown);
  const hold = sale.available_on && /^pending/i.test(sale.state) ? new Date(sale.available_on) : null;
  const j = sale.journey;
  const steps = [
    { label: 'Clicked', at: j?.clicked_at, color: '#fff' },
    { label: 'Workshop', at: j?.workshop_at, color: '#fff' },
    { label: 'Joined', at: sale.date, color: colors.pink },
  ];
  return (
    <View style={[styles.body, { top }]}>
      <Tick />
      <Animated.Text entering={FadeInDown.delay(400).duration(300)} style={styles.earned}>You earned</Animated.Text>
      <Text style={styles.fig} accessibilityLabel={`You earned ${money(sale.amount).amount}`} maxFontSizeMultiplier={1.15} adjustsFontSizeToFit numberOfLines={1}>+{text}</Text>
      <Animated.Text entering={FadeInDown.delay(500).duration(300)} style={styles.joined}>A referral joined as a partner</Animated.Text>
      <Journey steps={steps} />
      <Animated.View entering={FadeInDown.delay(2400).duration(350)} style={styles.after}>
        <View style={styles.pill}>
          <View style={styles.pdot} />
          <Text style={styles.pillText}>{hold ? `On hold until ${dayLabel(hold)}` : 'Ready to request'}</Text>
        </View>
        <Text style={styles.note}>
          {link ? `Through ${shortLink(link)}` : ''}
          {hold ? `${link ? '\n' : ''}If it’s refunded before then, it’s reversed.` : ''}
        </Text>
      </Animated.View>
    </View>
  );
}

// The drawn check: a ring, then a tick.
function Tick() {
  const reduce = useReducedMotion();
  const ring = useSharedValue(reduce ? 0 : 151);
  const tick = useSharedValue(reduce ? 0 : 30);
  useEffect(() => {
    if (reduce) return;
    ring.set(withDelay(100, withTiming(0, { duration: 550, easing: Easing.bezier(0.65, 0, 0.35, 1) })));
    tick.set(withDelay(550, withTiming(0, { duration: 300, easing: Easing.out(Easing.cubic) })));
  }, [reduce, ring, tick]);
  const ringProps = useAnimatedProps(() => ({ strokeDashoffset: ring.get() }));
  const tickProps = useAnimatedProps(() => ({ strokeDashoffset: tick.get() }));
  return (
    <Svg width={48} height={48} viewBox="0 0 52 52" style={{ alignSelf: 'center' }} accessibilityElementsHidden>
      <AnimatedCircle cx={26} cy={26} r={24} fill="none" stroke="#fff" strokeWidth={1.6} strokeLinecap="round" strokeDasharray={151} animatedProps={ringProps} transform="rotate(-90 26 26)" />
      <AnimatedPath d="M17 26.5l6 6 12-13" fill="none" stroke="#fff" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={30} animatedProps={tickProps} />
    </Svg>
  );
}

// Clicked, Workshop, Joined. The rail fills white to pink and the dots light in turn. Dates only where the server sent them.
function Journey({ steps }: { steps: { label: string; at?: string | null; color: string }[] }) {
  const id = useId().replace(/:/g, '');
  const reduce = useReducedMotion();
  const fill = useSharedValue(reduce ? 1 : 0);
  useEffect(() => { if (!reduce) fill.set(withDelay(1650, withTiming(1, { duration: 600, easing: Easing.linear }))); }, [reduce, fill]);
  const fillStyle = useAnimatedStyle(() => ({ transform: [{ scaleX: fill.get() }] }));
  return (
    <View style={styles.journey}>
      <View style={styles.rail} />
      <Animated.View style={[styles.rail, { transformOrigin: 'left' }, fillStyle]}>
        <Svg width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 1 1">
          <Defs>
            <LinearGradient id={id} x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0" stopColor="#fff" />
              <Stop offset="1" stopColor={colors.pink} />
            </LinearGradient>
          </Defs>
          <Rect width="1" height="1" fill={`url(#${id})`} />
        </Svg>
      </Animated.View>
      {steps.map((s, i) => (
        <View key={s.label} style={styles.step} accessible accessibilityLabel={`${s.label}${s.at ? ' ' + dayLabel(s.at) : ''}`}>
          <LitDot delay={1600 + i * 325} color={s.color} pulse={i === steps.length - 1} />
          <Text style={styles.stepLabel}>{s.label}</Text>
          {!!s.at && <Text style={styles.stepDate}>{dayLabel(s.at)}</Text>}
        </View>
      ))}
    </View>
  );
}

function LitDot({ delay, color, pulse }: { delay: number; color: string; pulse?: boolean }) {
  const reduce = useReducedMotion();
  const c = useSharedValue(reduce ? 1 : 0);
  const r = useSharedValue(0);
  useEffect(() => {
    if (reduce) return;
    c.set(withDelay(delay, withTiming(1, { duration: 150 })));
    if (pulse) r.set(withDelay(delay + 700, withRepeat(withTiming(1, { duration: 2000, easing: Easing.out(Easing.cubic) }), -1)));
  }, [reduce, delay, pulse, c, r]);
  const dot = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(c.get(), [0, 1], ['#26262a', color]) }));
  const ring = useAnimatedStyle(() => ({ opacity: pulse ? 0.9 * (1 - r.get()) : 0, transform: [{ scale: 0.6 + 1.6 * r.get() }] }));
  return (
    <View style={styles.dotWrap}>
      <Animated.View style={[styles.dot, dot]} />
      {pulse && <Animated.View style={[styles.ring, ring]} />}
    </View>
  );
}

// Share the news. The amount is hidden until the creator turns it on. Only their own commission, nothing posts for them.
function ShareNews({ sale, me, onClose }: { sale: Sale; me: Me | undefined; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const [show, setShow] = useState(false);
  const amount = `+${money(sale.amount).amount}`;
  const link = me?.main_link ? bareLink(me.main_link) : '';
  const go = async () => {
    haptic.light();
    try {
      await Share.share({ message: `A referral joined as a partner through my link.${show ? ` ${amount} commission.` : ''}${link ? ` ${link}` : ''}` });
    } catch {}
  };
  return (
    <View style={StyleSheet.absoluteFill}>
      <Animated.View entering={FadeIn.duration(200)} exiting={FadeOut.duration(150)} style={StyleSheet.absoluteFill}>
        <Pressable accessibilityLabel="Close" accessibilityRole="button" style={StyleSheet.absoluteFill} onPress={onClose}>
          <BlurView intensity={30} tint="dark" style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.5)' }]} />
        </Pressable>
      </Animated.View>
      <Animated.View entering={SlideInDown.springify().damping(20).stiffness(220)} exiting={SlideOutDown.duration(200)} style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
        <View style={styles.grab} />
        <View style={styles.card}>
          <View style={styles.cardGlow} />
          <T v="caption" style={{ color: 'rgba(255,255,255,0.55)' }}>Creator Army {'·'} AI Distribution</T>
          <Text style={[styles.cardAmount, !show && { letterSpacing: 4, color: 'rgba(255,255,255,0.85)' }]} accessibilityLabel={show ? amount : 'Amount hidden'}>{show ? amount : '••••••'}</Text>
          <Text style={styles.cardLine}>A referral joined as a partner{'\n'}through my link.</Text>
          <T v="small" style={{ position: 'absolute', left: 22, bottom: 20, color: 'rgba(255,255,255,0.6)' }}>{[me?.display_name, link && shortLink(link)].filter(Boolean).join(' · ')}</T>
        </View>
        <View style={styles.srow}>
          <T>Show the amount</T>
          <Switch accessibilityLabel="Show the amount" value={show} onValueChange={(v) => { haptic.select(); setShow(v); }} trackColor={{ true: colors.pink }} thumbColor="#fff" />
        </View>
        <PillButton style={{ marginTop: 16 }} label="Share" onPress={go} />
        <T v="caption" center style={{ color: 'rgba(255,255,255,0.45)', marginTop: 10 }}>Only your own commission. Nothing posts for you.</T>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  anchor: { position: 'absolute', left: 0, right: 0, height: 0 },
  body: { position: 'absolute', left: 20, right: 20 },
  earned: { fontSize: 13, color: 'rgba(255,255,255,0.55)', textAlign: 'center', marginTop: 26 },
  fig: { fontSize: 76, lineHeight: 84, fontWeight: '300', letterSpacing: -3, color: '#fff', textAlign: 'center', marginTop: 2, fontVariant: ['tabular-nums'], textShadowColor: 'rgba(255,61,119,0.55)', textShadowRadius: 28, textShadowOffset: { width: 0, height: 0 } },
  joined: { fontSize: 17, lineHeight: 22, fontWeight: '500', color: 'rgba(255,255,255,0.9)', textAlign: 'center', marginTop: 8 },
  journey: { flexDirection: 'row', marginTop: 58 },
  rail: { position: 'absolute', left: '16.66%', right: '16.66%', top: 9.25, height: 1.5, borderRadius: 1, backgroundColor: 'rgba(255,255,255,0.14)', overflow: 'hidden' },
  step: { flex: 1, alignItems: 'center' },
  dotWrap: { width: 20, height: 20, borderRadius: 10, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 12, height: 12, borderRadius: 6 },
  ring: { position: 'absolute', width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, borderColor: colors.pink },
  stepLabel: { fontSize: 13, fontWeight: '500', color: '#fff', marginTop: 12 },
  stepDate: { fontSize: 12, color: 'rgba(255,255,255,0.45)', marginTop: 2 },
  after: { alignItems: 'center', marginTop: 44 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 28, paddingHorizontal: 12, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.16)' },
  pdot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.pink },
  pillText: { fontSize: 12, fontWeight: '500', color: 'rgba(255,255,255,0.85)' },
  note: { fontSize: 12, lineHeight: 17, color: 'rgba(255,255,255,0.42)', textAlign: 'center', marginTop: 8 },
  foot: { position: 'absolute', left: 20, right: 20, bottom: 0 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 10 },
  share: { minHeight: 44, paddingHorizontal: 16, borderRadius: 22, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.16)' },
  shareText: { fontSize: 15, fontWeight: '500', color: '#fff' },
  done: { minHeight: 44, paddingHorizontal: 16, justifyContent: 'center' },
  doneText: { fontSize: 15, fontWeight: '500', color: 'rgba(255,255,255,0.65)' },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingTop: 8, paddingHorizontal: 16, borderTopLeftRadius: 38, borderTopRightRadius: 38, borderCurve: 'continuous', backgroundColor: '#1c1c1e' },
  grab: { width: 36, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.25)', alignSelf: 'center', marginBottom: 16 },
  card: { height: 300, borderRadius: 22, borderCurve: 'continuous', overflow: 'hidden', backgroundColor: '#050506', padding: 22, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.12)' },
  cardGlow: { position: 'absolute', right: -90, top: -60, width: 340, height: 340, borderRadius: 170, backgroundColor: 'rgba(255,61,119,0.22)' },
  cardAmount: { fontSize: 56, lineHeight: 64, fontWeight: '300', letterSpacing: -2, color: '#fff', marginTop: 70, fontVariant: ['tabular-nums'], textShadowColor: 'rgba(255,61,119,0.5)', textShadowRadius: 24, textShadowOffset: { width: 0, height: 0 } },
  cardLine: { fontSize: 17, lineHeight: 22, fontWeight: '500', color: '#fff', marginTop: 6 },
  srow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 52, marginTop: 16, paddingHorizontal: 16, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.07)' },
});
