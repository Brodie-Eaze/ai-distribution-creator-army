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
      <Text style={{ fontSize: 11, lineHeight: 13, fontWeight: '800', color: inkOn }} allowFontScaling={false}>{'✓'}</Text>
    </Animated.View>
  );
}

// The 52pt pill used for every main action. Solid is white with black type, glass is a lit translucent pill.
export function PillButton({
  label,
  onPress,
  variant = 'solid',
  done,
  doneLabel,
  disabled,
  style,
  leading,
  height = 52,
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
  height?: number;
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
      onPress={onPress}
      style={[
        styles.pill,
        { minHeight: height, borderRadius: height / 2, backgroundColor: disabled ? colors.offBg : solid ? '#fff' : done ? 'rgba(255,255,255,0.24)' : 'rgba(255,255,255,0.14)' },
        !solid && styles.glass,
        style,
      ]}
    >
      {done && doneLabel ? <Tick color={fg} inkOn={solid ? '#fff' : '#2a2a2e'} /> : leading}
      <Text style={{ fontSize: 16, fontWeight: '600', color: fg }} maxFontSizeMultiplier={1.3} numberOfLines={1} adjustsFontSizeToFit>{shown}</Text>
    </Press>
  );
}

const styles = StyleSheet.create({
  pill: { alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 7, paddingHorizontal: 18 },
  glass: { borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.12)' },
  tick: { width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
});
