import NativeSegments, { type SegmentedControlProps } from '@react-native-segmented-control/segmented-control';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { Link, router, Stack, type Href } from 'expo-router';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import {
  createContext,
  useCallback,
  useContext,
  useId,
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
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextProps,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import type { Money } from '../lib/types';
import { colors, SIDE, space, variants, type Variant } from './theme';
import { WebIcon } from './web-icons';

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
  if (Platform.OS === 'web') return <WebIcon name={name} size={size} color={color} />;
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
  const primary = variant === 'primary';
  const fg = primary ? '#0a0a0a' : variant === 'danger' ? colors.danger : colors.ink;
  const h = small ? 44 : 52;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: off, busy: !!busy }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        {
          minHeight: h,
          borderRadius: h / 2,
          borderWidth: variant === 'ghost' || primary ? 0 : StyleSheet.hairlineWidth,
          borderColor: variant === 'danger' ? 'rgba(255,69,58,0.55)' : 'rgba(255,255,255,0.32)',
          opacity: off ? 0.4 : pressed ? 0.7 : 1,
        },
        primary && !off && styles.glow,
        style,
      ]}
    >
      {primary && <Silver />}
      {busy ? (
        <ActivityIndicator color={fg} />
      ) : (
        <>
          {leading}
          {icon && <Icon name={icon} color={fg} size={17} />}
          <T color={fg} center style={{ flexShrink: 1, fontSize: small ? 15 : 16, fontWeight: '600' }}>
            {label}
          </T>
        </>
      )}
    </Pressable>
  );
}

// The brushed-silver face of every primary button, same as GradButton.
function Silver() {
  const id = useId().replace(/:/g, '');
  return (
    <Svg style={[StyleSheet.absoluteFill, { borderRadius: 26 }]} preserveAspectRatio="none" viewBox="0 0 100 100">
      <Defs>
        <LinearGradient id={'s' + id} x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#ececef" />
          <Stop offset="0.45" stopColor="#c4c4cb" />
          <Stop offset="0.7" stopColor="#dedee3" />
          <Stop offset="1" stopColor="#acacb4" />
        </LinearGradient>
      </Defs>
      <Rect width="100" height="100" fill={`url(#s${id})`} />
    </Svg>
  );
}

// A thin rule in the brand gradient, under the selected tab.
function GradRule() {
  const id = useId().replace(/:/g, '');
  return (
    <Svg width="100%" height={2} preserveAspectRatio="none" viewBox="0 0 100 2">
      <Defs>
        <LinearGradient id={'g' + id} x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor={colors.grad[0]} />
          <Stop offset="0.5" stopColor={colors.grad[1]} />
          <Stop offset="1" stopColor={colors.grad[2]} />
        </LinearGradient>
      </Defs>
      <Rect width="100" height="2" rx="1" fill={`url(#g${id})`} />
    </Svg>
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
            {subtitle}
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
      style={({ pressed }) => ({ opacity: pressed ? 0.55 : 1 })}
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
    <View style={[{ marginTop: 10, marginBottom: 22 }, style]}>
      {(title || action) && (
        <View style={styles.sectionHead}>
          <T v="caption" accessibilityRole="header" style={styles.eyebrow}>
            {title?.toUpperCase()}
          </T>
          {action}
        </View>
      )}
      <View style={styles.group}>{children}</View>
      {!!footer && (
        <T v="small" muted style={{ marginTop: 6 }}>
          {footer}
        </T>
      )}
    </View>
  );
}

export function Screen({
  title,
  children,
  onRefresh,
  refreshing = false,
  footer,
  sheet,
  edges,
  transparent,
}: {
  title?: string;
  children: ReactNode;
  onRefresh?: () => void;
  refreshing?: boolean;
  footer?: ReactNode;
  sheet?: boolean;
  edges?: ('top' | 'bottom')[];
  transparent?: boolean;
}) {
  const insets = useSafeAreaInsets();
  return (
    <>
      {title && !sheet && <Stack.Screen options={{ title }} />}
      <ScrollView
        style={{ flex: 1, backgroundColor: transparent ? 'transparent' : colors.bg }}
        contentInsetAdjustmentBehavior="automatic"
        automaticallyAdjustKeyboardInsets
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingHorizontal: SIDE,
          paddingTop: sheet ? 28 : 8,
          paddingBottom: edges?.includes('bottom') ? Math.max(16, insets.bottom) : 16,
        }}
        refreshControl={
          onRefresh ? (
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.muted} />
          ) : undefined
        }
      >
        {sheet && title && (
          <T v="title" accessibilityRole="header" style={{ marginBottom: 16 }}>
            {title}
          </T>
        )}
        {children}
        {footer && <View style={{ marginTop: 16 }}>{footer}</View>}
      </ScrollView>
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
  return <T style={styles.figure} numberOfLines={1} adjustsFontSizeToFit>{money(m).amount}</T>;
}
export function Skeleton({ lines = 3, hero = false }: { lines?: number; hero?: boolean }) {
  return (
    <View
      accessible
      accessibilityLabel="Loading"
      accessibilityState={{ busy: true }}
      style={{ gap: 10, paddingVertical: 10 }}
    >
      {Array.from({ length: Math.min(lines, 5) }, (_, i) => (
        <View
          key={i}
          style={{
            height: hero && i === 0 ? 48 : 30,
            width: i % 2 ? '72%' : '100%',
            borderRadius: 8,
            backgroundColor: colors.card,
          }}
        />
      ))}
    </View>
  );
}
export function EmptyState({ title, reason, action }: { title: string; reason?: string; action?: ReactNode }) {
  return (
    <View style={{ paddingVertical: 20, gap: 8 }}>
      <T style={{ fontSize: 24, lineHeight: 30, fontWeight: '300', letterSpacing: -0.4 }}>{title}</T>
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
    <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityLabel={label} contentContainerStyle={{ gap: 22, paddingVertical: 4 }}>
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable key={o.key} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => { haptic.select(); onChange(o.key); }}
            style={({ pressed }) => ({ paddingTop: 6, gap: 7, opacity: pressed ? 0.6 : 1 })}>
            <T v="callout" style={{ fontWeight: on ? '600' : '400', color: on ? colors.ink : colors.muted }}>{o.label}</T>
            {on ? <GradRule /> : <View style={{ height: 2 }} />}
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
    <View style={{ gap: 8, marginTop: 16 }}>
      <T v="sub" muted>{label}</T>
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
  label,
  value,
  onChange,
  disabled,
  note,
}: {
  label: string;
  value: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  note?: string;
}) {
  return (
    <Row
      title={label}
      subtitle={note}
      right={
        <Switch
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
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const inset = useSafeAreaInsets();
  const show = useCallback((text: string) => {
    clearTimeout(timer.current);
    setMessage(text);
    AccessibilityInfo.announceForAccessibility(text);
    timer.current = setTimeout(() => setMessage(''), 1500);
  }, []);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {!!message && (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            bottom: inset.bottom + 62,
            alignSelf: 'center',
            backgroundColor: colors.secondary,
            paddingHorizontal: 16,
            paddingVertical: 8,
            borderRadius: 12,
          }}
        >
          <T v="sub">{message}</T>
        </View>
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
    <View style={{ gap: 14 }}>
      {text.split(/\n{2,}/).map((block, i) => {
        const heading = /^#+\s/.test(block);
        const items = block.split('\n');
        // A list becomes open numbered lines with hairlines, not bullets.
        if (!heading && items.every((l) => /^\s*([-*]|\d+\.)\s/.test(l)))
          return (
            <View key={i}>
              {items.map((l, j) => (
                <View key={j} style={[styles.mdItem, !!j && styles.separator]}>
                  <T style={styles.mdNum}>{String(j + 1).padStart(2, '0')}</T>
                  <T style={[styles.mdBody, { flex: 1 }]}>{inline(l.replace(/^\s*([-*]|\d+\.)\s+/, ''))}</T>
                </View>
              ))}
            </View>
          );
        return (
          <T key={i} style={heading ? styles.mdHead : styles.mdBody}>
            {inline(block.replace(/^#+\s*/, ''))}
          </T>
        );
      })}
    </View>
  );
}
const inline = (t: string) =>
  t.split(/(\*\*[^*]+\*\*)/).map((part, j) =>
    part.startsWith('**') ? (
      <Text key={j} style={{ fontWeight: '600', color: colors.ink }}>
        {part.slice(2, -2)}
      </Text>
    ) : (
      part
    ),
  );
const styles = StyleSheet.create({
  glow: { shadowColor: '#ffffff', shadowOpacity: 0.16, shadowRadius: 12, shadowOffset: { width: 0, height: 0 } },
  figure: { fontSize: 56, lineHeight: 64, fontWeight: '200', letterSpacing: -2, color: colors.ink, fontVariant: ['tabular-nums'] },
  eyebrow: { flex: 1, color: colors.muted, letterSpacing: 1.2, fontWeight: '600' },
  mdHead: { fontSize: 22, lineHeight: 28, fontWeight: '300', letterSpacing: -0.3, color: colors.ink, marginTop: 6 },
  mdBody: { fontSize: 16, lineHeight: 24, color: 'rgba(235,235,245,0.82)' },
  mdItem: { flexDirection: 'row', gap: 14, paddingVertical: 12 },
  mdNum: { fontSize: 16, lineHeight: 24, fontWeight: '200', color: colors.muted, fontVariant: ['tabular-nums'] },
  button: {
    borderRadius: 12,
    paddingHorizontal: 18,
    paddingVertical: 8,
    overflow: 'hidden',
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
    marginBottom: 4,
  },
  row: {
    minHeight: 56,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  separator: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  input: {
    minHeight: 52,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.24)',
    borderRadius: 14,
    color: colors.ink,
    paddingHorizontal: 16,
    paddingVertical: 11,
    fontSize: 17,
  },
  sheetHead: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
});
