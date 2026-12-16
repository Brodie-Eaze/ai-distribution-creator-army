import { Text as RNText, TextInput as RNTextInput, type TextInputProps, type TextProps } from 'react-native';
import { FONT } from './theme';

// The menu's typeface, the same as both web portals. Every piece of text in the app goes through one of these two.
export const Text = ({ style, ...p }: TextProps) => <RNText {...p} style={[FONT, style]} />;
export const TextInput = ({ style, ...p }: TextInputProps) => <RNTextInput {...p} style={[FONT, style]} />;
