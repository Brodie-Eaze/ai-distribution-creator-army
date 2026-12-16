import * as Clipboard from 'expo-clipboard';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { ZoomIn } from 'react-native-reanimated';
import { colors, haptic, useToast } from '../ui';
import { Press } from './glow';

/** True for a moment after flash(). Drives the in-place "Copied" state. */
export function useFlash(ms = 1600) {
  const [on, setOn] = useState(false);
  const t = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(t.current), []);
  const flash = useCallback(() => {
    setOn(true);
    clearTimeout(t.current);
    t.current = setTimeout(() => setOn(false), ms);
  }, [ms]);
  return [on, flash] as const;
}

/** Copies to the clipboard with a haptic, turns the button into "Copied" in place and drops a "Copied" toast. */
export function useCopyFlash(strong = true) {
  const [on, flash] = useFlash();
  const toast = useToast();
  const copy = useCallback(
    async (text: string) => {
      try {
        await Clipboard.setStringAsync(text);
        (strong ? haptic.success : haptic.light)();
        flash();
        toast('Copied');
        return true;
      } catch {
        return false;
      }
    },
    [flash, strong, toast],
  );
  return [on, copy] as const;
}

/** The round tick that pops in beside a label once something is done. */
export function Tick({ color, inkOn }: { color: string; inkOn: string }) {
  return (
    <Animated.View entering={ZoomIn.springify().damping(12).stiffness(260)} style={[styles.tick, { backgroundColor: color }]}>
      <Text style={{ fontSize: 9, lineHeight: 11, fontWeight: '800', color: inkOn }} allowFontScaling={false}>{'✓'}</Text>
    </Animated.View>
  );
}

// The one button for every main action, kept slim so the post stays the biggest thing on screen. It is 36 high and takes a touch over 44.
export function PillButton({
  label,
  onPress,
  variant = 'solid',
  done,
  doneLabel,
  disabled,
  style,
  leading,
}: {
  label: string;
  onPress: () => void;
  variant?: 'solid' | 'glass';
  /** Swaps the label for doneLabel with a tick, in place. */
  done?: boolean;
  doneLabel?: string;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  leading?: ReactNode;
}) {
  const solid = variant === 'solid';
  const fg = disabled ? colors.offInk : solid ? '#0a0a0a' : colors.ink;
  const shown = done && doneLabel ? doneLabel : label;
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={shown}
      accessibilityLiveRegion="polite"
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      hitSlop={4}
      onPress={onPress}
      style={[
        styles.pill,
        { backgroundColor: disabled ? colors.offBg : solid ? '#fff' : done ? 'rgba(255,255,255,0.24)' : 'rgba(255,255,255,0.14)' },
        !solid && styles.glass,
        style,
      ]}
    >
      {done && doneLabel ? <Tick color={fg} inkOn={solid ? '#fff' : '#2a2a2e'} /> : leading}
      <Text style={{ fontSize: 14, fontWeight: '600', color: fg }} maxFontSizeMultiplier={1.3} numberOfLines={1} adjustsFontSizeToFit>{shown}</Text>
    </Press>
  );
}

const styles = StyleSheet.create({
  pill: { alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6, minHeight: 36, paddingHorizontal: 14, borderRadius: 10, borderCurve: 'continuous' },
  glass: { borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.12)' },
  tick: { width: 15, height: 15, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
});
