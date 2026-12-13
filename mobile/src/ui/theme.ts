import type { TextStyle } from 'react-native';

export const colors = {
  bg: '#000000',
  ink: '#ffffff',
  white: '#ffffff',
  // Astryx (Meta) neutral dark ramp: 10, 15, 65, 35, border 1A.
  card: '#1b1b1b',
  popover: '#262626',
  secondary: '#262626',
  raised: '#262626',
  muted: '#9e9e9e',
  faint: '#525252',
  hairline: 'rgba(255,255,255,0.1)',
  accent: '#ffffff',
  onAccent: '#000000',
  // The one brand colour: unread dots, selected tab rule. Nowhere else.
  hot: '#ff3d77',
  grad: ['#ff8a3d', '#ff3d77', '#a855f7'] as const,
  danger: '#ff453a',
};
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };
export const SIDE = 16;
export const variants = {
  large: { fontSize: 34, lineHeight: 41, fontWeight: '700', letterSpacing: -0.4 },
  title: { fontSize: 22, lineHeight: 28, fontWeight: '700' },
  h2: { fontSize: 17, lineHeight: 22, fontWeight: '600' },
  body: { fontSize: 17, lineHeight: 22 },
  row: { fontSize: 17, lineHeight: 22 },
  callout: { fontSize: 16, lineHeight: 21 },
  sub: { fontSize: 15, lineHeight: 20 },
  small: { fontSize: 13, lineHeight: 18 },
  label: { fontSize: 13, lineHeight: 18 },
  caption: { fontSize: 12, lineHeight: 16 },
} satisfies Record<string, TextStyle>;
export type Variant = keyof typeof variants;

export const stackOptions = {
  headerLargeTitleEnabled: true,
  headerLargeTitleShadowVisible: false,
  headerLargeStyle: { backgroundColor: 'transparent' },
  headerTransparent: true,
  headerBlurEffect: 'systemChromeMaterialDark',
  headerTintColor: colors.accent,
  headerUserInterfaceStyle: 'dark',
  headerTitleStyle: { color: colors.ink, fontWeight: '600' },
  headerLargeTitleStyle: { color: colors.ink, fontWeight: '700' },
  headerBackButtonDisplayMode: 'minimal',
  fullScreenGestureEnabled: true,
  headerShadowVisible: false,
  contentStyle: { backgroundColor: colors.bg },
} as const;
