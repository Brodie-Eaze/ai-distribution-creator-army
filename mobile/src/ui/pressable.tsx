import { useState } from 'react';
import { Pressable as RNPressable, type PressableProps, type PressableStateCallbackType, type StyleProp, type ViewStyle } from 'react-native';

// NativeWind's JSX wrapper drops function styles, so this resolves ({ pressed }) => style itself.
export function Pressable({ style, onPressIn, onPressOut, ...p }: Omit<PressableProps, 'style'> & { style?: StyleProp<ViewStyle> | ((s: PressableStateCallbackType) => StyleProp<ViewStyle>) }) {
  const [pressed, setPressed] = useState(false);
  return (
    <RNPressable
      {...p}
      onPressIn={(e) => { setPressed(true); onPressIn?.(e); }}
      onPressOut={(e) => { setPressed(false); onPressOut?.(e); }}
      style={typeof style === 'function' ? style({ pressed }) : style}
    />
  );
}
