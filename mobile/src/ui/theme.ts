import type { TextStyle } from 'react-native';

export const colors = {
  bg: '#000000',
  ink: '#ffffff',
  white: '#ffffff',
  card: '#121212',
  popover: '#1c1c1e',
  secondary: '#222222',
  raised: '#2c2c2e',
  muted: 'rgba(235,235,245,0.6)',
  faint: 'rgba(235,235,245,0.3)',
  hairline: 'rgba(255,255,255,0.12)',
  accent: '#ffffff',
  onAccent: '#000000',
  // The one splash of colour. Rings, unread dots, chart lines. Nowhere else.
  hot: '#ffffff',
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
