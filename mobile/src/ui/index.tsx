// The app's one component kit: the desktop creator hub ported to iPhone (DESIGN-v2.md section 6).
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { router, useScrollToTop } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type PressableProps,
  type ScrollViewInstance,
  type StyleProp,
  type TextInputProps,
  type TextProps,
  type ViewStyle,
} from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  SlideInDown,
  SlideInUp,
  SlideOutDown,
  SlideOutUp,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Money } from '../lib/types';
import { APP, ICON, MARK, type IconName } from './icons';
import { colors, font, heroWash, MAX_SCALE, shadowLg, shadowSm, SIDE, space } from './theme';

export { colors, font, space, SIDE };
export type { IconName };

const ok = () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
export const haptic = {
  success: ok,
  light: () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}),
  select: () => Haptics.selectionAsync().catch(() => {}),
  error: () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {}),
};

// ---------- Text ----------

type Variant = 'large' | 'hero' | 'title' | 'h2' | 'row' | 'body' | 'small' | 'label';
const variants: Record<Variant, object> = {
  large: { fontFamily: font.semibold, fontSize: 28, lineHeight: 34, letterSpacing: -0.42 },
  hero: { fontFamily: font.medium, fontSize: 44, lineHeight: 52, letterSpacing: -1.32, fontVariant: ['tabular-nums'] },
  title: { fontFamily: font.semibold, fontSize: 28, lineHeight: 34, letterSpacing: -0.42 },
  h2: { fontFamily: font.semibold, fontSize: 17, lineHeight: 22, letterSpacing: -0.17 },
  row: { fontFamily: font.medium, fontSize: 15, lineHeight: 20 },
  body: { fontFamily: font.regular, fontSize: 15, lineHeight: 20 },
  small: { fontFamily: font.regular, fontSize: 13, lineHeight: 18 },
  label: { fontFamily: font.medium, fontSize: 13, lineHeight: 18 },
};

export function T({
  v = 'body',
  muted,
  color,
  center,
  style,
  ...rest
}: TextProps & { v?: Variant; muted?: boolean; color?: string; center?: boolean }) {
  return (
    <Text
      maxFontSizeMultiplier={MAX_SCALE}
      style={[variants[v], { color: color ?? (muted || v === 'label' ? colors.muted : colors.ink) }, center && { textAlign: 'center' }, style]}
      {...rest}
    />
  );
}

// ---------- Icons ----------

export function Icon({ name, size = 22, color = colors.ink, bold }: { name: IconName; size?: number; color?: string; bold?: boolean }) {
  return <Image source={ICON[name][bold ? 1 : 0]} style={{ width: size, height: size, tintColor: color }} accessible={false} />;
}

export type Platform = keyof typeof APP;
export const hasApp = (p: string): p is Platform => p in APP;

/** The real platform app icon, or a neutral tile when we have none. */
export function AppIcon({ platform, size = 36 }: { platform: string; size?: number }) {
  if (!hasApp(platform))
    return (
      <View style={{ width: size, height: size, borderRadius: size * 0.23, backgroundColor: colors.raised, borderWidth: 1, borderColor: colors.hairline, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="bolt" size={size * 0.55} color={colors.t69} />
      </View>
    );
  return <Image source={APP[platform]} style={{ width: size, height: size }} accessible={false} />;
}

export function Logo({ size = 52 }: { size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.23, backgroundColor: '#000', borderWidth: 1, borderColor: colors.hairline, alignItems: 'center', justifyContent: 'center', boxShadow: shadowSm }}>
      <Image source={MARK} style={{ width: size * 0.6, height: size * 0.6 }} accessibilityLabel="AI Distribution" />
    </View>
  );
}

// ---------- Press (springy press state on every tappable) ----------

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export function Press({ style, children, onPressIn, onPressOut, scaleTo = 0.97, ...rest }: PressableProps & { style?: StyleProp<ViewStyle>; children?: ReactNode; scaleTo?: number }) {
  const s = useSharedValue(1);
  const anim = useAnimatedStyle(() => ({ transform: [{ scale: s.value }], opacity: 1 - (1 - s.value) * 3.3 }));
  return (
    <AnimatedPressable
      {...rest}
      onPressIn={(e) => {
        s.value = withSpring(scaleTo, { stiffness: 300, damping: 22 });
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        s.value = withSpring(1, { stiffness: 300, damping: 22 });
        onPressOut?.(e);
      }}
      style={[style, anim]}
    >
      {children}
    </AnimatedPressable>
  );
}

// ---------- Button ----------

type ButtonProps = {
  label: string;
  onPress?: () => void;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  disabled?: boolean;
  busy?: boolean;
  hint?: string;
  style?: StyleProp<ViewStyle>;
  small?: boolean;
  icon?: IconName;
};

export function Button({ label, onPress, variant = 'secondary', disabled, busy, hint, style, small, icon }: ButtonProps) {
  const off = disabled || busy;
  const [down, setDown] = useState(false);
  const primary = variant === 'primary';
  const ghost = variant === 'ghost';
  const fg = primary ? '#fff' : variant === 'danger' ? colors.danger : ghost ? colors.muted : colors.ink;
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled: !!off, busy: !!busy }}
      disabled={off}
      onPressIn={() => setDown(true)}
      onPressOut={() => setDown(false)}
      onPress={() => {
        if (primary) haptic.light();
        onPress?.();
      }}
      style={[
        styles.btn,
        small && styles.btnSmall,
        primary
          ? { backgroundColor: down ? colors.accentPressed : colors.accent, borderColor: 'transparent', boxShadow: `${shadowSm}, inset 0px 1px 0px rgba(255,255,255,0.12)` }
          : ghost
            ? { backgroundColor: 'transparent', borderColor: 'transparent' }
            : { backgroundColor: down ? colors.g3Pressed : colors.g3, borderColor: colors.input, boxShadow: shadowSm },
        off && { opacity: 0.5 },
        style,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={fg} />
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {icon && <Icon name={icon} size={small ? 16 : 20} color={fg} bold />}
          <Text maxFontSizeMultiplier={1.3} numberOfLines={1} style={{ fontFamily: font.medium, fontSize: small ? 14 : 16, lineHeight: 20, color: fg }}>
            {label}
          </Text>
        </View>
      )}
    </Press>
  );
}

/** Bare 44pt icon button (bell, share, back). */
export function IconButton({ name, label, onPress, dot, size = 24, square }: { name: IconName; label: string; onPress: () => void; dot?: boolean; size?: number; square?: boolean }) {
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        haptic.select();
        onPress();
      }}
      style={square ? [styles.btn, styles.sq] : styles.ibtn}
      hitSlop={6}
    >
      <Icon name={name} size={size} />
      {dot && <View style={styles.bellDot} />}
    </Press>
  );
}

export function Bell({ unread }: { unread: number }) {
  return <IconButton name="bell" label={unread ? `Inbox, ${unread} unread` : 'Inbox'} dot={unread > 0} onPress={() => router.push('/notifications')} />;
}

// ---------- Rows and lists ----------

export function Row({
  title,
  subtitle,
  right,
  onPress,
  dot,
  label,
  children,
  icon,
  leading,
  chevron,
  first,
  titleColor,
}: {
  title: string;
  subtitle?: string | null;
  right?: ReactNode;
  onPress?: () => void;
  dot?: boolean;
  label?: string;
  children?: ReactNode;
  icon?: IconName;
  leading?: ReactNode;
  chevron?: boolean;
  first?: boolean;
  titleColor?: string;
}) {
  const body = (
    <View style={[styles.row, first && { borderTopWidth: 0 }]}>
      {icon ? (
        <View style={styles.ricon}>
          <Icon name={icon} size={22} color={colors.t69} />
        </View>
      ) : (
        leading
      )}
      <View style={{ flex: 1, minWidth: 0 }}>
        <T v="row" numberOfLines={2} color={titleColor}>{title}</T>
        {!!subtitle && <T v="small" muted numberOfLines={2} style={{ marginTop: 1 }}>{subtitle}</T>}
        {children}
      </View>
      {typeof right === 'string' ? (
        <T v="row" style={{ fontVariant: ['tabular-nums'] }}>
          {right}
        </T>
      ) : (
        right
      )}
      {dot && <View style={styles.udot} />}
      {onPress && chevron !== false && <Icon name="right" size={18} color={colors.g7} />}
    </View>
  );
  if (!onPress) return body;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label ?? [title, subtitle, typeof right === 'string' ? right : ''].filter(Boolean).join('. ')}
      onPress={onPress}
      style={({ pressed }) => pressed && { backgroundColor: colors.pressed, marginHorizontal: -SIDE, paddingHorizontal: SIDE }}
    >
      {body}
    </Pressable>
  );
}

export function Section({ title, action, children, style }: { title?: string; action?: ReactNode; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ marginTop: space.xl }, style]}>
      {(title || action) && (
        <View style={styles.sectionHead}>
          {title ? <T v="h2" accessibilityRole="header">{title}</T> : <View />}
          {action}
        </View>
      )}
      {children}
    </View>
  );
}

// ---------- Badge (hub .pill: secondary fill, radius 6) ----------

export function Badge({ label, tone = 'neutral' }: { label: string; tone?: 'accent' | 'neutral' | 'danger' }) {
  return (
    <View style={[styles.badge, tone === 'danger' && { backgroundColor: 'transparent', borderColor: 'rgba(229,72,77,0.5)' }]} accessible accessibilityLabel={label}>
      {tone === 'accent' && <View style={[styles.udot, { width: 6, height: 6 }]} />}
      <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: font.medium, fontSize: 12, lineHeight: 16, color: tone === 'danger' ? colors.danger : colors.ink }}>{label}</Text>
    </View>
  );
}

export function toneFor(status: string): 'accent' | 'neutral' | 'danger' {
  const s = status.toLowerCase();
  if (['rejected', 'reversed', 'cancelled', 'not approved', 'owed', 'closed'].some((k) => s.includes(k))) return 'danger';
  if (['approved', 'paid', 'available', 'verified'].some((k) => s.includes(k))) return 'accent';
  return 'neutral';
}

// ---------- Screen ----------

/**
 * Tab roots pass `title` (large title left) and `bell`. Pushed screens get the native back chevron from the stack
 * and pass `title` to put the large title first in the content. `footer` docks the one main button.
 */
export function Screen({
  title,
  right,
  bell,
  children,
  onRefresh,
  refreshing = false,
  edges = ['top'],
  footer,
  scroll = true,
}: {
  title?: string;
  right?: ReactNode;
  bell?: number;
  children: ReactNode;
  onRefresh?: () => void;
  refreshing?: boolean;
  edges?: ('top' | 'bottom')[];
  footer?: ReactNode;
  scroll?: boolean;
}) {
  const ref = useRef<ScrollViewInstance>(null);
  useScrollToTop(ref as never); // tapping the active tab scrolls back to the top
  const head = (title || right || bell !== undefined) && (
    <View style={styles.header}>
      {title ? <T v="large" accessibilityRole="header" style={{ flex: 1 }}>{title}</T> : <View style={{ flex: 1 }} />}
      {right}
      {bell !== undefined && <Bell unread={bell} />}
    </View>
  );
  return (
    <SafeAreaView edges={edges} style={{ flex: 1, backgroundColor: colors.bg }}>
      {scroll ? (
        <ScrollView
          ref={ref}
          contentContainerStyle={{ paddingHorizontal: SIDE, paddingBottom: footer ? space.xl : 48, flexGrow: 1 }}
          contentInsetAdjustmentBehavior="automatic"
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          automaticallyAdjustKeyboardInsets
          refreshControl={onRefresh ? <RefreshControl tintColor={colors.muted} refreshing={refreshing} onRefresh={() => (haptic.light(), onRefresh())} /> : undefined}
        >
          {head}
          {children}
        </ScrollView>
      ) : (
        <View style={{ flex: 1, paddingHorizontal: SIDE }}>
          {head}
          {children}
        </View>
      )}
      {footer && <View style={styles.footer}>{footer}</View>}
    </SafeAreaView>
  );
}

// ---------- Hero card + floating real app icon cloud (desktop .herocard/.cloud) ----------

// [platform, x, y, size, tilt] on a 350pt wide card, the same layout as the desktop hero and the mockups.
const CLOUD: [Platform, number, number, number, number][] = [
  ['instagram', 22, 22, 48, -6],
  ['threads', 104, 66, 40, 4],
  ['zoom', 170, 18, 36, -5],
  ['tiktok', 222, 74, 40, 6],
  ['linkedin', 268, 20, 38, 4],
  ['x', 160, 112, 34, -3],
  ['youtube', 56, 122, 34, 5],
  ['snapchat', 294, 104, 36, 3],
];

function Floater({ p, x, y, s, tilt, i, scale }: { p: Platform; x: number; y: number; s: number; tilt: number; i: number; scale: number }) {
  const reduce = useReducedMotion();
  const t = useSharedValue(0);
  useEffect(() => {
    if (reduce) return;
    const d = 2800 + (i % 4) * 250; // half of the desktop ca-float 5.6s to 7.6s loop
    t.value = withRepeat(withSequence(withTiming(1, { duration: d, easing: Easing.inOut(Easing.sin) }), withTiming(0, { duration: d, easing: Easing.inOut(Easing.sin) })), -1);
  }, [reduce, i, t]);
  const anim = useAnimatedStyle(() => ({ transform: [{ translateY: -5 * t.value }, { rotate: `${tilt + (i % 2 ? 2 : -2) * t.value}deg` }] }));
  return (
    <Animated.View style={[{ position: 'absolute', left: x * scale, top: y, width: s, height: s, borderRadius: s * 0.23, boxShadow: '0px 1px 1px rgba(0,0,0,0.35), 0px 10px 14px rgba(0,0,0,0.45), 0px 24px 30px rgba(0,0,0,0.35)' }, anim]}>
      <AppIcon platform={p} size={s} />
    </Animated.View>
  );
}

export function IconCloud({ width }: { width: number }) {
  const scale = width / 350;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 170 }} accessible={false}>
      {CLOUD.map(([p, x, y, s, tilt], i) => (
        <Floater key={p} p={p} x={x} y={y} s={s} tilt={tilt} i={i} scale={scale} />
      ))}
    </View>
  );
}

export function HeroCard({ children, cloud, style, onPress, label }: { children: ReactNode; cloud?: boolean; style?: StyleProp<ViewStyle>; onPress?: () => void; label?: string }) {
  const { width } = useWindowDimensions();
  const inner = (
    <>
      {cloud && <IconCloud width={width - SIDE * 2} />}
      {children}
    </>
  );
  if (onPress)
    return (
      <Press accessibilityRole="button" accessibilityLabel={label} onPress={onPress} scaleTo={0.985} style={[styles.hero, style]}>
        {inner}
      </Press>
    );
  return <View style={[styles.hero, style]}>{inner}</View>;
}

/** "$24.00" and "AUD" from the server's Money. Formats the server's cents only; never computes a figure. */
export function money(m: Money | undefined | null): { amount: string; cur: string } {
  if (!m) return { amount: '', cur: '' };
  try {
    const amount = new Intl.NumberFormat('en-AU', { style: 'currency', currency: m.currency.toUpperCase(), currencyDisplay: 'narrowSymbol' }).format(m.cents / 100);
    return { amount, cur: m.currency.toUpperCase() };
  } catch {
    return { amount: m.display, cur: '' };
  }
}

export function Figure({ m, size = 44, unit, style }: { m?: Money; size?: number; unit?: string; style?: StyleProp<ViewStyle> }) {
  const { amount, cur } = money(m);
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap' }, style]}>
      <Text maxFontSizeMultiplier={1.2} adjustsFontSizeToFit numberOfLines={1} style={{ fontFamily: font.medium, fontSize: size, lineHeight: size + 8, letterSpacing: -size * 0.03, color: colors.ink, fontVariant: ['tabular-nums'] }}>
        {amount}
      </Text>
      <Text maxFontSizeMultiplier={1.2} style={{ marginLeft: 8, fontFamily: font.medium, fontSize: 15, color: colors.muted }}>{unit ?? cur}</Text>
    </View>
  );
}

// ---------- Line chart (desktop Payouts chart, small) ----------

/** A 1.75pt blue line with a faint blue fill. Drawn with plain views: this build has no SVG module. */
export function LineChart({ values, height = 64, summary, from, to }: { values: number[]; height?: number; summary: string; from?: string; to?: string }) {
  const [w, setW] = useState(0);
  const max = Math.max(1, ...values);
  const pts = values.map((v, i) => [values.length > 1 ? (i * w) / (values.length - 1) : 0, height - 2 - (v / max) * (height - 6)] as const);
  const yAt = (x: number) => {
    const i = Math.min(pts.length - 2, Math.max(0, Math.floor((x / Math.max(1, w)) * (pts.length - 1))));
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[i + 1] ?? pts[i];
    return x2 === x1 ? y1 : y1 + ((y2 - y1) * (x - x1)) / (x2 - x1);
  };
  const cols = w && pts.length > 1 ? Math.ceil(w / 3) : 0;
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={summary}>
      <View style={{ height }} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
        {Array.from({ length: cols }, (_, i) => {
          const top = yAt(i * 3 + 1.5);
          return <View key={`c${i}`} style={{ position: 'absolute', left: i * 3, width: 3, top, bottom: 0, backgroundColor: 'rgba(59,130,246,0.28)' }} />;
        })}
        <View style={[StyleSheet.absoluteFill, { backgroundImage: 'linear-gradient(to bottom, rgba(9,9,11,0), rgba(9,9,11,1))' }]} />
        {w > 0 &&
          pts.slice(1).map(([x2, y2], i) => {
            const [x1, y1] = pts[i];
            const len = Math.hypot(x2 - x1, y2 - y1);
            const deg = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
            return (
              <View
                key={`l${i}`}
                style={{ position: 'absolute', left: x1, top: y1 - 0.875, width: len + 0.8, height: 1.75, borderRadius: 1, backgroundColor: colors.accent, transformOrigin: 'left center', transform: [{ rotate: `${deg}deg` }] }}
              />
            );
          })}
      </View>
      {(from || to) && (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 }}>
          <T v="small" muted style={{ fontSize: 12 }}>{from}</T>
          <T v="small" muted style={{ fontSize: 12 }}>{to}</T>
        </View>
      )}
    </View>
  );
}

// ---------- States ----------

export function Skel({ w, h = 14, r = 8, style }: { w: number | `${number}%`; h?: number; r?: number; style?: StyleProp<ViewStyle> }) {
  const reduce = useReducedMotion();
  const x = useSharedValue(0);
  useEffect(() => {
    if (!reduce) x.value = withRepeat(withTiming(1, { duration: 1200, easing: Easing.linear }), -1);
  }, [reduce, x]);
  const anim = useAnimatedStyle(() => ({ transform: [{ translateX: -200 + x.value * 600 }] }));
  return (
    <View style={[{ width: w, height: h, borderRadius: r, backgroundColor: colors.raised, overflow: 'hidden' }, style]}>
      <Animated.View style={[{ width: 200, height: '100%', backgroundImage: 'linear-gradient(90deg, rgba(255,255,255,0), rgba(255,255,255,0.06), rgba(255,255,255,0))' }, anim]} />
    </View>
  );
}

/** Shows nothing for the first 300ms, then skeleton blocks (DESIGN-v2 section 3). */
export function useLate(ms = 300) {
  const [late, setLate] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setLate(true), ms);
    return () => clearTimeout(t);
  }, [ms]);
  return late;
}

export function Skeleton({ lines = 3, hero }: { lines?: number; hero?: boolean }) {
  const late = useLate();
  if (!late) return null;
  return (
    <View style={{ marginTop: space.lg }} accessibilityLabel="Loading" accessible>
      {hero && <Skel w="60%" h={44} style={{ marginBottom: space.lg }} />}
      {Array.from({ length: lines }, (_, i) => (
        <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56 }}>
          <Skel w={22} h={22} r={6} />
          <View style={{ flex: 1, gap: 6 }}>
            <Skel w={`${80 - (i % 3) * 15}%`} />
            <Skel w={`${45 - (i % 2) * 10}%`} h={10} />
          </View>
        </View>
      ))}
    </View>
  );
}

export function EmptyState({ title, reason, action }: { title: string; reason?: string; action?: ReactNode }) {
  return (
    <View style={{ paddingVertical: space.xxl, gap: space.sm, alignItems: 'center' }}>
      <T v="h2" center>{title}</T>
      {!!reason && <T muted center>{reason}</T>}
      {action && <View style={{ marginTop: space.md, alignSelf: 'stretch' }}>{action}</View>}
    </View>
  );
}

export function Banner({ text, tone = 'neutral' }: { text: string; tone?: 'neutral' | 'danger' }) {
  return (
    <View accessibilityRole="alert" style={styles.banner}>
      {tone === 'danger' && <Icon name="alert" size={18} color={colors.danger} />}
      <T v="small" style={{ flex: 1 }} color={tone === 'danger' ? colors.ink : colors.t69}>{text}</T>
    </View>
  );
}

/** The shared error line for a screen that has (maybe stale) data. */
export function LoadError({ error, updatedAt, onRetry }: { error: { status: number; message: string } | null; updatedAt: number | null; onRetry?: () => void }) {
  if (!error) return null;
  if (error.status === 0 && updatedAt) return <Banner text="Offline. Showing what we had." />;
  const retry = onRetry && !updatedAt && <Button small label="Try again" style={{ alignSelf: 'flex-start', marginBottom: space.md }} onPress={onRetry} />;
  return (
    <>
      <Banner text={error.status === 0 ? 'We could not load this.' : error.message} tone="danger" />
      {retry}
    </>
  );
}

// ---------- Inputs ----------

/** Desktop .ranges segmented control. Never stack two of these. */
export function Segmented<K extends string>({ options, value, onChange }: { options: { key: K; label: string }[]; value: K; onChange: (k: K) => void }) {
  return (
    <View style={styles.seg} accessibilityRole="tablist">
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={o.label}
            onPress={() => {
              haptic.select();
              onChange(o.key);
            }}
            style={[styles.segItem, on && styles.segOn]}
          >
            <T v="label" color={on ? colors.ink : colors.muted} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
              {o.label}
            </T>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Chips<K extends string>({ options, value, onChange, label }: { options: { key: K; label: string }[]; value: K | null; onChange: (k: K) => void; label: string }) {
  return (
    <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            accessibilityLabel={o.label}
            onPress={() => {
              haptic.select();
              onChange(o.key);
            }}
            style={[styles.chip, on && { backgroundColor: colors.secondary, borderColor: colors.input }]}
          >
            <T v="label" color={on ? colors.ink : colors.muted}>{o.label}</T>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Input({ error, onClear, style, ...props }: TextInputProps & { error?: string | null; onClear?: () => void }) {
  const [focus, setFocus] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <View style={[styles.input, focus && styles.inputFocus, !!error && { borderColor: colors.danger }]}>
        <TextInput
          placeholderTextColor={colors.g8}
          maxFontSizeMultiplier={MAX_SCALE}
          style={[{ flex: 1, color: colors.ink, fontFamily: font.regular, fontSize: 16, paddingVertical: 14 }, style]}
          onFocus={(e) => (setFocus(true), props.onFocus?.(e))}
          onBlur={(e) => (setFocus(false), props.onBlur?.(e))}
          {...props}
        />
        {onClear && !!props.value && (
          <Pressable accessibilityRole="button" accessibilityLabel="Clear" onPress={onClear} hitSlop={10} style={{ padding: 6 }}>
            <Icon name="x" size={18} color={colors.muted} />
          </Pressable>
        )}
      </View>
      {!!error && (
        <T v="small" color={colors.danger} accessibilityLiveRegion="polite">
          {error}
        </T>
      )}
    </View>
  );
}

export function Field({ label, error, ...props }: TextInputProps & { label: string; error?: string | null }) {
  return (
    <View style={{ gap: 6, marginTop: space.md }}>
      <T v="label">{label}</T>
      <Input accessibilityLabel={label} error={error} {...props} />
    </View>
  );
}

export function Check({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: value }}
      accessibilityLabel={label}
      onPress={() => {
        haptic.select();
        onChange(!value);
      }}
      style={styles.check}
    >
      <View style={[styles.box, value && { backgroundColor: colors.accent, borderColor: colors.accent }]}>{value && <Icon name="check2" size={16} color="#fff" bold />}</View>
      <T style={{ flex: 1 }}>{label}</T>
    </Pressable>
  );
}

export function SwitchRow({ label, value, onChange, disabled, note }: { label: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean; note?: string }) {
  return (
    <View style={styles.row}>
      <View style={{ flex: 1 }}>
        <T v="row">{label}</T>
        {!!note && <T v="small" muted>{note}</T>}
      </View>
      <Switch accessibilityLabel={label} value={value} onValueChange={onChange} disabled={disabled} trackColor={{ true: colors.accent, false: colors.secondary }} thumbColor={colors.ink} />
    </View>
  );
}

// ---------- Sheet (desktop dialog as a bottom sheet with grabber) ----------

export function Sheet({ visible, title, onClose, children }: { visible: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      {visible && (
        <View style={{ flex: 1, justifyContent: 'flex-end' }}>
          <Animated.View entering={FadeIn.duration(200)} exiting={FadeOut.duration(200)} style={StyleSheet.absoluteFill}>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.6)' }]} onPress={onClose} />
          </Animated.View>
          <Animated.View entering={SlideInDown.springify().damping(24).stiffness(260)} exiting={SlideOutDown.duration(200)} style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 8, maxHeight: height * 0.9 }]}>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={{ alignSelf: 'center', paddingVertical: 8, paddingHorizontal: 30 }}>
              <View style={styles.grab} />
            </Pressable>
            {!!title && <T v="h2" accessibilityRole="header" style={{ fontSize: 20, lineHeight: 26, marginTop: 6 }}>{title}</T>}
            <ScrollView style={{ marginTop: space.md }} contentContainerStyle={{ paddingBottom: 4 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" automaticallyAdjustKeyboardInsets bounces={false}>
              {children}
            </ScrollView>
          </Animated.View>
        </View>
      )}
    </Modal>
  );
}

// ---------- Toast (drops from the top, blue tick) ----------

const ToastCtx = createContext<(msg: string, okTick?: boolean) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const [msg, setMsg] = useState<{ text: string; id: number; ok: boolean } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = useCallback((text: string, okTick = true) => {
    if (timer.current) clearTimeout(timer.current);
    setMsg({ text, id: Date.now(), ok: okTick });
    AccessibilityInfo.announceForAccessibility(text);
    timer.current = setTimeout(() => setMsg(null), 1600 + Math.min(2400, text.length * 30));
  }, []);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {msg && (
        <Animated.View key={msg.id} entering={SlideInUp.springify().stiffness(300).damping(24)} exiting={SlideOutUp.duration(200)} pointerEvents="none" style={[styles.toast, { top: insets.top + 6 }]}>
          {msg.ok && (
            <View style={styles.tick}>
              <Icon name="check2" size={14} color="#fff" bold />
            </View>
          )}
          <T v="row" style={{ flexShrink: 1 }} numberOfLines={2}>{msg.text}</T>
        </Animated.View>
      )}
    </ToastCtx.Provider>
  );
}

export const useToast = () => useContext(ToastCtx);

// ---------- Copy and share ----------

export function useCopy() {
  const toast = useToast();
  return useCallback(
    async (text: string, done = 'Copied') => {
      try {
        await Clipboard.setStringAsync(text);
        ok();
        toast(done);
      } catch {
        toast('Could not copy. Press and hold the text to copy it.', false);
      }
    },
    [toast],
  );
}

export async function shareText(message: string) {
  try {
    const r = await Share.share({ message });
    if (r.action === Share.sharedAction) ok();
  } catch {
    // The creator closed the sheet or sharing is not available. Nothing to report.
  }
}

// ---------- Mini markdown (headings, bullets as rows, paragraphs, bold) ----------

export function Markdown({ text }: { text: string }) {
  const blocks = (text ?? '').split(/\n{2,}/);
  return (
    <View style={{ gap: space.md }}>
      {blocks.map((b, i) => {
        const lines = b.split('\n');
        if (/^#{1,6}\s/.test(b)) return <T key={i} v="h2">{b.replace(/^#+\s*/, '')}</T>;
        if (lines.every((l) => /^\s*[-*]\s/.test(l)))
          return (
            <View key={i}>
              {lines.map((l, j) => (
                <View key={j} style={[styles.mdRow, j === 0 && { borderTopWidth: 0 }]}>
                  <Icon name="check" size={20} color={colors.t69} />
                  <T style={{ flex: 1 }}>{inline(l.replace(/^\s*[-*]\s/, ''))}</T>
                </View>
              ))}
            </View>
          );
        return <T key={i} color={colors.t69} style={{ fontSize: 16, lineHeight: 24 }}>{inline(b)}</T>;
      })}
    </View>
  );
}

function inline(s: string) {
  return s.split(/(\*\*[^*]+\*\*)/).map((part, i) =>
    part.startsWith('**') ? (
      <Text key={i} style={{ fontFamily: font.semibold, color: colors.ink }}>
        {part.slice(2, -2)}
      </Text>
    ) : (
      part
    ),
  );
}

const styles = StyleSheet.create({
  btn: { minHeight: 52, borderRadius: 10, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  btnSmall: { minHeight: 36, borderRadius: 8, paddingHorizontal: 14 },
  sq: { width: 52, paddingHorizontal: 0 },
  ibtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
  bellDot: { position: 'absolute', top: 9, right: 10, width: 9, height: 9, borderRadius: 5, backgroundColor: colors.accent, borderWidth: 2, borderColor: colors.bg },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.12)' },
  ricon: { width: 28, alignItems: 'center' },
  udot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.accent },
  sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 24, paddingHorizontal: 9, borderRadius: 6, backgroundColor: colors.secondary, borderWidth: 1, borderColor: 'transparent' },
  header: { flexDirection: 'row', alignItems: 'center', minHeight: 64, paddingTop: 6, marginRight: -12 },
  hero: { borderRadius: 12, borderWidth: 1, borderColor: colors.hairline, backgroundColor: colors.card, backgroundImage: heroWash, boxShadow: shadowSm, overflow: 'hidden' },
  footer: { paddingHorizontal: SIDE, paddingTop: 12, paddingBottom: 12, backgroundImage: 'linear-gradient(to bottom, rgba(9,9,11,0), rgba(9,9,11,0.92) 28%, #09090b)', marginTop: -24 },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 36, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 10, backgroundColor: colors.popover, borderWidth: 1, borderColor: colors.hairline, marginBottom: space.md },
  seg: { flexDirection: 'row', gap: 2, height: 36, padding: 3, borderRadius: 10, backgroundColor: colors.raised, marginBottom: space.md },
  segItem: { flex: 1, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center', borderRadius: 7, borderWidth: 1, borderColor: 'transparent' },
  segOn: { backgroundColor: colors.bg, borderColor: colors.hairline, boxShadow: shadowSm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.sm },
  chip: { minHeight: 40, paddingHorizontal: 14, borderRadius: 8, borderWidth: 1, borderColor: colors.hairline, justifyContent: 'center' },
  input: { flexDirection: 'row', alignItems: 'center', minHeight: 52, borderRadius: 10, borderWidth: 1, borderColor: colors.input, backgroundColor: 'rgba(255,255,255,0.03)', paddingLeft: 14, paddingRight: 8, boxShadow: shadowSm },
  inputFocus: { borderColor: colors.accent, boxShadow: '0px 0px 0px 3px rgba(59,130,246,0.25)' },
  check: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 48 },
  box: { width: 24, height: 24, borderRadius: 6, borderWidth: 1, borderColor: colors.input, alignItems: 'center', justifyContent: 'center' },
  sheet: { borderTopLeftRadius: 12, borderTopRightRadius: 12, backgroundColor: colors.popover, borderTopWidth: 1, borderColor: colors.hairline, boxShadow: shadowLg, paddingHorizontal: SIDE },
  grab: { width: 36, height: 5, borderRadius: 3, backgroundColor: colors.g5 },
  toast: { position: 'absolute', left: SIDE, right: SIDE, minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 10, backgroundColor: colors.popover, borderWidth: 1, borderColor: colors.hairline, boxShadow: shadowLg },
  tick: { width: 22, height: 22, borderRadius: 11, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  mdRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.12)' },
});
