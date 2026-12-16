import { keepTogether } from '../lib/format';
import NativeSegments, { type SegmentedControlProps } from '@react-native-segmented-control/segmented-control';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import Animated, { Easing, FadeInDown, FadeInUp, FadeOutDown, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { Link, router, Stack, useIsFocused, type Href } from 'expo-router';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import {
  createContext,
  Fragment,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from 'react';
import {
  AccessibilityInfo,
  ActionSheetIOS,
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  useWindowDimensions,
  View,
  type StyleProp,
  type TextInputProps,
  type TextProps,
  type ViewStyle,
} from 'react-native';
import { Text, TextInput } from './type';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Money } from '../lib/types';
import { colors, SIDE, space, variants, type Variant } from './theme';

export { colors, SIDE, space };
export type IconName = Extract<SymbolViewProps['name'], string>;
export const haptic = {
  success: () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {}),
  light: () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}),
  select: () => Haptics.selectionAsync().catch(() => {}),
  error: () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {}),
};

export function T({
  v = 'body',
  muted,
  color,
  center,
  style,
  ...props
}: TextProps & { v?: Variant; muted?: boolean; color?: string; center?: boolean }) {
  return (
    <Text
      maxFontSizeMultiplier={v === 'large' || v === 'title' ? 1.35 : undefined}
      {...props}
      style={[
        variants[v],
        { color: color ?? (muted || v === 'label' ? colors.muted : colors.ink), fontVariant: ['tabular-nums'] },
        center && { textAlign: 'center' },
        style,
      ]}
    />
  );
}

export function Icon({ name, size = 20, color = colors.ink }: { name: IconName; size?: number; color?: string }) {
  return (
    <SymbolView
      name={name}
      size={size}
      tintColor={color}
      style={{ width: size, height: size }}
      accessible={false}
    />
  );
}

export function Logo() {
  return (
    <Image
      source={require('../../assets/icon.png')}
      accessibilityLabel="AI Distribution"
      style={{ width: 56, height: 56, borderRadius: 13, borderCurve: 'continuous' }}
    />
  );
}

export function Button({
  label,
  onPress,
  variant = 'secondary',
  disabled,
  busy,
  offline,
  style,
  small,
  icon,
  leading,
}: {
  label: string;
  onPress?: () => void;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  disabled?: boolean;
  busy?: boolean;
  offline?: boolean;
  style?: StyleProp<ViewStyle>;
  small?: boolean;
  icon?: IconName;
  leading?: ReactNode;
}) {
  const off = !!(disabled || busy || offline);
  const dead = !!(disabled || offline);
  const fg = dead ? colors.offInk : variant === 'primary' ? colors.onAccent : variant === 'danger' ? colors.danger : colors.ink;
  const reduce = useReducedMotion();
  const s = useSharedValue(1);
  const a = useAnimatedStyle(() => ({ transform: [{ scale: s.get() }] }));
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: off, busy: !!busy }}
      disabled={off}
      onPress={() => { haptic.light(); onPress?.(); }}
      onPressIn={() => { if (!reduce) s.set(withSpring(0.97, { damping: 20, stiffness: 400 })); }}
      onPressOut={() => { if (!reduce) s.set(withSpring(1, { damping: 14, stiffness: 300 })); }}
    >
      <Animated.View
        style={[
          styles.button,
          {
            minHeight: small ? 36 : 44,
            borderRadius: 10,
            backgroundColor: dead && variant !== 'ghost' ? colors.offBg : variant === 'primary' ? colors.accent : variant === 'ghost' ? 'transparent' : colors.secondary,
          },
          style,
          a,
        ]}
      >
        {busy ? (
          <ActivityIndicator color={fg} />
        ) : (
          <>
            {leading}
            {icon && <Icon name={icon} color={fg} size={18} />}
            <T v={small ? 'sub' : 'h2'} color={fg} center style={{ flexShrink: 1 }}>
              {label}
            </T>
          </>
        )}
      </Animated.View>
    </Pressable>
  );
}

export function IconButton({
  name,
  label,
  onPress,
  dot,
  size = 22,
  color = colors.ink,
}: {
  name: IconName;
  label: string;
  onPress: () => void;
  dot?: boolean;
  size?: number;
  color?: string;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.iconButton, pressed && { opacity: 0.5 }]}>
      <Icon name={name} size={size} color={color} />
      {dot && <View style={[styles.dot, { position: 'absolute', top: 6, right: 7 }]} />}
    </Pressable>
  );
}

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
  chevron = true,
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
    <View style={[styles.row, !first && styles.separator]}>
      {icon && <Icon name={icon} color={colors.ink} />}
      {leading}
      <View style={{ flex: 1, minWidth: 0 }}>
        <T v="row" color={titleColor}>
          {title}
        </T>
        {!!subtitle && (
          <T v="small" muted>
            {keepTogether(subtitle)}
          </T>
        )}
        {children}
      </View>
      {typeof right === 'string' ? <T v="sub">{right}</T> : right}
      {dot && <View style={styles.dot} />}
      {onPress && chevron && <Icon name="chevron.right" size={13} color={colors.faint} />}
    </View>
  );
  return onPress ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })}
    >
      {body}
    </Pressable>
  ) : (
    body
  );
}

export function Section({
  title,
  action,
  children,
  style,
  footer,
}: {
  title?: string;
  action?: ReactNode;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  footer?: string;
}) {
  return (
    <Animated.View entering={FadeInDown.duration(420).easing(Easing.out(Easing.cubic))} style={[{ marginBottom: 18 }, style]}>
      {(title || action) && (
        <View style={styles.sectionHead}>
          <T v="label" accessibilityRole="header" style={{ flex: 1 }}>
            {title}
          </T>
          {action}
        </View>
      )}
      <View style={styles.group}>{children}</View>
      {!!footer && (
        <T v="small" muted style={{ marginHorizontal: 16, marginTop: 6 }}>
          {footer}
        </T>
      )}
    </Animated.View>
  );
}

export function Screen({
  title,
  children,
  onRefresh,
  refreshing = false,
  footer,
  locked,
  sheet,
  edges,
  transparent,
  tab,
  covered,
}: {
  title?: string;
  children: ReactNode;
  onRefresh?: () => void;
  refreshing?: boolean;
  footer?: ReactNode;
  /** With a footer: the page stays still and something inside it scrolls. */
  locked?: boolean;
  sheet?: boolean;
  edges?: ('top' | 'bottom')[];
  transparent?: boolean;
  /** Root of a tab: leaves room under the floating tab bar. */
  tab?: boolean;
  /** A sheet drawn by this page is open: hold still, the keyboard is not for this page. */
  covered?: boolean;
}) {
  const insets = useSafeAreaInsets(), front = useIsFocused(), header = useHeaderHeight(), [frame, setFrame] = useState(0), { fontScale } = useWindowDimensions();
  return (
    <>
      {/* Tab roots draw their own large title: the native one does not collapse under NativeTabs, so it floated over the list. */}
      {title && !sheet && <Stack.Screen options={tab ? { title, headerShown: false } : { title }} />}
      <ScrollView
        style={{ flex: 1, backgroundColor: transparent ? 'transparent' : colors.bg }}
        contentInsetAdjustmentBehavior="automatic"
        // Only the page in front. One behind a sheet would shift under the clock while the sheet's keyboard is up.
        automaticallyAdjustKeyboardInsets={front && !covered}
        scrollEnabled={!locked}
        onLayout={footer ? (e) => setFrame(e.nativeEvent.layout.height) : undefined}
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingHorizontal: SIDE,
          paddingTop: sheet ? 28 : 8,
          // iOS already keeps the list clear of the tab bar.
          // With a fixed footer the page is at least as tall as the space above it, so something can fill it.
          ...(footer ? { [locked ? 'height' : 'minHeight']: frame - header } : null),
          paddingBottom: footer ? 0 : tab ? (Platform.OS === 'ios' ? 16 : insets.bottom + 96) : edges?.includes('bottom') ? Math.max(16, insets.bottom) : 16,
        }}
        refreshControl={
          onRefresh ? (
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.muted} />
          ) : undefined
        }
      >
        {tab && title && !sheet && (
          <T accessibilityRole="header" style={{ fontSize: 22, lineHeight: 28, marginTop: 8, marginBottom: 12 }}>
            {title}
          </T>
        )}
        {sheet && title && (
          <T v="title" accessibilityRole="header" style={{ marginBottom: 16 }}>
            {title}
          </T>
        )}
        {/* A new text size in iOS Settings does not re-measure text already on screen, which then draws cut off. */}
        <Fragment key={fontScale}>{children}</Fragment>
      </ScrollView>
      {/* Stays at the bottom of the screen while the page scrolls above it. */}
      {footer && <View key={`f${fontScale}`} style={{ paddingHorizontal: SIDE, paddingTop: 12, paddingBottom: Math.max(16, insets.bottom), backgroundColor: colors.bg }}>{footer}</View>}
      <ClockStrip />
    </>
  );
}

export function Badge({ label, tone }: { label: string; tone?: 'accent' | 'neutral' | 'danger' }) {
  return (
    <T v="small" color={tone === 'danger' ? colors.danger : tone === 'accent' ? colors.accent : colors.muted}>
      {label}
    </T>
  );
}
export function toneFor(status: string) {
  if (/reject|revers|cancel|not approved|owed|closed/i.test(status)) return 'danger';
  return /approved|paid|available|verified/i.test(status) ? 'accent' : 'neutral';
}
export function money(m: Money) {
  try {
    return {
      amount: new Intl.NumberFormat('en-AU', {
        style: 'currency',
        currency: m.currency,
        currencyDisplay: 'narrowSymbol',
      }).format(m.cents / 100),
      cur: m.currency.toUpperCase(),
    };
  } catch {
    return { amount: m.display, cur: '' };
  }
}
export function Figure({ m }: { m: Money }) {
  const { amount, cur } = money(m);
  return (
    <T v="title">
      {amount}{' '}
      <T v="small" muted>
        {cur}
      </T>
    </T>
  );
}
/** Grey block that breathes. Holds still with Reduce Motion. */
export function Bone({ style }: { style?: StyleProp<ViewStyle> }) {
  const reduce = useReducedMotion();
  const o = useSharedValue(1);
  useEffect(() => {
    if (!reduce) o.set(withRepeat(withSequence(withTiming(0.55, { duration: 800 }), withTiming(1, { duration: 800 })), -1));
  }, [reduce, o]);
  const a = useAnimatedStyle(() => ({ opacity: o.get() }));
  return <Animated.View style={[{ backgroundColor: colors.card, borderRadius: 12 }, style, a]} />;
}
export function Skeleton({ lines = 3, hero = false }: { lines?: number; hero?: boolean }) {
  return (
    <View accessible accessibilityLabel="Loading" accessibilityState={{ busy: true }} style={{ gap: 12, paddingVertical: 8 }}>
      {hero && <Bone style={{ height: 280, borderRadius: 24 }} />}
      {Array.from({ length: Math.min(lines, 5) }, (_, i) => (
        <Bone key={i} style={{ height: hero ? 56 : 30, width: i % 2 ? '72%' : '100%' }} />
      ))}
    </View>
  );
}
export function EmptyState({ title, reason, action }: { title: string; reason?: string; action?: ReactNode }) {
  return (
    <View style={{ paddingVertical: 12, gap: 6 }}>
      <T v="h2">{title}</T>
      {!!reason && <T muted>{reason}</T>}
      {action}
    </View>
  );
}
export function Banner({ text, tone }: { text: string; tone?: 'danger' | 'neutral' }) {
  return (
    <T
      v="sub"
      accessibilityRole="alert"
      color={tone === 'danger' ? colors.danger : colors.muted}
      style={{ paddingVertical: 8 }}
    >
      {text}
    </T>
  );
}
export function LoadError({
  error,
  updatedAt,
  onRetry,
}: {
  error: { status: number; message: string } | null;
  updatedAt: number | null;
  onRetry?: () => void;
}) {
  if (!error) return null;
  return (
    <>
      <Banner
        tone="danger"
        text={error.status === 0 && updatedAt ? 'Offline. Showing saved information.' : error.message}
      />
      {onRetry && <Button small label="Try again" onPress={onRetry} />}
    </>
  );
}

// The package's legacy NativeMethods constructor is absent in RN 0.88, its public props still match.
const SegmentedControl = NativeSegments as unknown as ComponentType<SegmentedControlProps>;
export function Segmented<K extends string>({
  options,
  value,
  onChange,
}: {
  options: { key: K; label: string }[];
  value: K;
  onChange: (v: K) => void;
}) {
  return (
    <SegmentedControl
      appearance="dark"
      values={options.map((o) => o.label)}
      selectedIndex={options.findIndex((o) => o.key === value)}
      onChange={(e) => {
        haptic.select();
        onChange(options[e.nativeEvent.selectedSegmentIndex].key);
      }}
      style={{ marginBottom: 16 }}
    />
  );
}
export function choose(title: string, labels: string[], select: (index: number) => void) {
  if (Platform.OS === 'ios') {
    ActionSheetIOS.showActionSheetWithOptions(
      { title, options: [...labels, 'Cancel'], cancelButtonIndex: labels.length, userInterfaceStyle: 'dark' },
      (i) => {
        if (i < labels.length) {
          haptic.select();
          select(i);
        }
      },
    );
  } else
    Alert.alert(title, undefined, [
      ...labels.map((text, i) => ({ text, onPress: () => select(i) })),
      { text: 'Cancel', style: 'cancel' },
    ]);
}
// Horizontal pills, like the filter row at the top of Instagram search.
export function Chips<K extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { key: K; label: string }[];
  value: K | null;
  onChange: (k: K) => void;
  label: string;
}) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityLabel={label} contentContainerStyle={{ gap: 8, paddingVertical: 4 }}>
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable key={o.key} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => { haptic.select(); onChange(o.key); }}
            style={({ pressed }) => ({ minHeight: 32, paddingHorizontal: 12, borderRadius: 16, justifyContent: 'center', backgroundColor: on ? colors.ink : colors.secondary, opacity: pressed ? 0.7 : 1 })}>
            <T v="small" style={{ color: on ? colors.bg : colors.ink }}>{o.label}</T>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export function Input({
  error,
  onClear,
  style,
  ...props
}: TextInputProps & { error?: string | null; onClear?: () => void }) {
  return (
    <View>
      <TextInput
        {...props}
        clearButtonMode={onClear ? 'while-editing' : 'never'}
        placeholderTextColor={colors.muted}
        selectionColor={colors.accent}
        style={[styles.input, style]}
      />
      {!!error && <Banner tone="danger" text={error} />}
    </View>
  );
}
export function Field({ label, ...props }: TextInputProps & { label: string; error?: string | null }) {
  return (
    <View style={{ gap: 5, marginTop: 12 }}>
      <T v="label">{label}</T>
      <Input accessibilityLabel={label} {...props} />
    </View>
  );
}
export function Check({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: value }}
      onPress={() => {
        haptic.select();
        onChange(!value);
      }}
      style={[styles.row, styles.separator]}
    >
      <Icon name={value ? 'checkmark.circle.fill' : 'circle'} color={value ? colors.accent : colors.muted} />
      <T style={{ flex: 1 }}>{label}</T>
    </Pressable>
  );
}
export function SwitchRow({
  icon,
  label,
  value,
  onChange,
  disabled,
  note,
}: {
  icon?: IconName;
  label: string;
  value: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  note?: string;
}) {
  return (
    <Row
      icon={icon}
      title={label}
      subtitle={note}
      right={
        <Switch
          style={Platform.OS === 'ios' && parseInt(String(Platform.Version), 10) >= 26 && { transform: [{ translateY: 4 }] }} // iOS 26 draws it above the middle of its box
          accessibilityLabel={label}
          value={value}
          disabled={disabled}
          onValueChange={onChange}
          trackColor={{ true: colors.hot }}
          thumbColor="#fff"
        />
      }
    />
  );
}
export function Sheet({
  visible,
  title,
  onClose,
  children,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      allowSwipeDismissal
      onRequestClose={onClose}
    >
      <ScrollView
        style={{ backgroundColor: colors.bg }}
        contentContainerStyle={{ padding: 16, paddingBottom: 48 }}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        contentInsetAdjustmentBehavior="automatic"
      >
        <View style={styles.sheetHead}>
          <T v="title" accessibilityRole="header" style={{ flex: 1 }}>
            {title}
          </T>
          <IconButton name="xmark" label="Close" onPress={onClose} />
        </View>
        {children}
      </ScrollView>
    </Modal>
  );
}
const ToastCtx = createContext<(text: string, ok?: boolean) => void>(() => {});
export function ToastProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState('');
  const [ok, setOk] = useState(true);
  const [stamp, setStamp] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const inset = useSafeAreaInsets();
  const show = useCallback((text: string, good = true) => {
    clearTimeout(timer.current);
    setMessage(text);
    setOk(good);
    setStamp((n) => n + 1);
    AccessibilityInfo.announceForAccessibility(text);
    timer.current = setTimeout(() => setMessage(''), 1500);
  }, []);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {!!message && (
        <Animated.View
          key={message + stamp}
          entering={FadeInUp.springify().damping(16).stiffness(220)}
          exiting={FadeOutDown.duration(180)}
          pointerEvents="none"
          style={{ position: 'absolute', bottom: inset.bottom + 96, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.popover, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline, paddingHorizontal: 16, height: 40, borderRadius: 20 }}
        >
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: ok ? colors.pink : colors.danger }} />
          <T v="sub">{message}</T>
        </Animated.View>
      )}
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);
export function useCopy() {
  const toast = useToast();
  return useCallback(
    async (text: string, done = 'Copied') => {
      try {
        await Clipboard.setStringAsync(text);
        haptic.light();
        toast(done);
        return true;
      } catch {
        toast('Could not copy', false);
        return false;
      }
    },
    [toast],
  );
}
/** Keeps what scrolls out from under the clock and the camera. */
export function ClockStrip() {
  return <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: useSafeAreaInsets().top, backgroundColor: colors.bg }} />;
}
export async function shareText(message: string) {
  try {
    return (await Share.share({ message })).action === Share.sharedAction;
  } catch {
    return false;
  }
}
export function ContentMenu({
  href,
  text,
  children,
  label,
  onCopy,
}: {
  href: Href;
  text: string;
  children: ReactNode;
  label: string;
  onCopy?: () => void;
}) {
  const copy = useCopy();
  return (
    <Link href={href} asChild>
      <Link.Trigger>
        <Pressable accessibilityRole="link" accessibilityLabel={label}>
          {children}
        </Pressable>
      </Link.Trigger>
      <Link.Menu>
        <Link.MenuAction
          icon="doc.on.doc"
          onPress={async () => {
            if (await copy(text)) onCopy?.();
          }}
        >
          Copy
        </Link.MenuAction>
        <Link.MenuAction icon="square.and.arrow.up" onPress={() => shareText(text)}>
          Share
        </Link.MenuAction>
        <Link.MenuAction icon="arrow.up.right.square" onPress={() => router.navigate(href)}>
          Open
        </Link.MenuAction>
      </Link.Menu>
    </Link>
  );
}

export function Markdown({ text }: { text: string }) {
  return (
    <View style={{ gap: 12 }}>
      {text.split(/\n{2,}/).map((block, i) => {
        const heading = /^#+\s/.test(block);
        return (
          <T key={i} v={heading ? 'h2' : 'body'} style={heading ? { marginTop: i ? 12 : 0 } : { color: 'rgba(255,255,255,0.72)' }}>
            {keepTogether(block)
              .replace(/^#+\s*/, '')
              .replace(/\n[-*] /g, '\n\n').replace(/^[-*] /, '')
              .split(/(\*\*[^*]+\*\*)/)
              .map((part, j) =>
                part.startsWith('**') ? (
                  <Text key={j}>
                    {part.slice(2, -2)}
                  </Text>
                ) : (
                  part
                ),
              )}
          </T>
        );
      })}
    </View>
  );
}
const styles = StyleSheet.create({
  button: {
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.hot },
  group: {},
  sectionHead: {
    minHeight: 24,
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 2,
  },
  row: {
    minHeight: 52,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  separator: {},
  input: {
    minHeight: 50,
    backgroundColor: colors.card,
    borderRadius: 10,
    color: colors.ink,
    paddingHorizontal: 16,
    paddingVertical: 11,
    fontSize: 17,
  },
  sheetHead: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
});
