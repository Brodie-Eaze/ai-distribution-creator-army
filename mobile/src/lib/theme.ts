import { DarkTheme } from 'expo-router';

type Theme = typeof DarkTheme;

// React Native Reusables theme. The app is dark only, so both keys share one palette.
export const THEME = {
  background: 'hsl(0 0% 0%)',
  foreground: 'hsl(0 0% 98%)',
  card: 'hsl(0 0% 7%)',
  primary: 'hsl(0 0% 98%)',
  border: 'hsl(0 0% 15%)',
  destructive: 'hsl(0 84% 60%)',
};

const dark: Theme = { ...DarkTheme, colors: { ...DarkTheme.colors, background: THEME.background, card: THEME.card, text: THEME.foreground, border: THEME.border, primary: THEME.primary, notification: THEME.destructive } };
export const NAV_THEME: Record<'light' | 'dark', Theme> = { light: dark, dark };
