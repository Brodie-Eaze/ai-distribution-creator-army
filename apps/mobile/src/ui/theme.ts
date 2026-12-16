import type { TextStyle } from 'react-native';

// Values match the creator portal (iPhone app).
export const colors = {
  // Same zinc tokens as the creator portal (console.css --page, --s2, --line).
  bg: '#09090b',
  ink: '#ffffff',
  white: '#ffffff',
  card: '#111113',
  // Panels that break up the black. Two steps, so one can sit on the other.
  charcoal: '#1c1c20',
  charcoalUp: '#2b2b30',
  popover: '#18181b',
  secondary: 'rgba(255,255,255,0.14)',
  raised: '#27272a',
  muted: 'rgba(255,255,255,0.55)',
  faint: 'rgba(255,255,255,0.3)',
  hairline: '#1f1f23',
  accent: '#ffffff',
  onAccent: '#000000',
  // The one splash of colour. Rings, unread dots, chart lines. Nowhere else.
  hot: '#ff3d77',
  pink: '#ff3d77',
  grad: ['#ff8a3d', '#ff3d77', '#a855f7'] as const,
  danger: '#ff453a',
  pinkSoft: 'rgba(255,61,119,0.16)',
  // Disabled controls are neutral grey, never a dimmed accent.
  offBg: '#1f1f23',
  offInk: 'rgba(255,255,255,0.32)',
};
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };
export const SIDE = 20;
// One type scale, small like the apps creators live in: 22 page titles, 17 item titles, 15 body, 13 grey labels, 12 captions.
export const variants = {
  large: { fontSize: 22, lineHeight: 28, fontWeight: '600', letterSpacing: -0.4 },
  title: { fontSize: 17, lineHeight: 22, fontWeight: '600', letterSpacing: -0.2 },
  h2: { fontSize: 15, lineHeight: 20, fontWeight: '600' },
  section: { fontSize: 16, lineHeight: 21, fontWeight: '600', letterSpacing: -0.1 },
  body: { fontSize: 15, lineHeight: 21 },
  row: { fontSize: 15, lineHeight: 20 },
  callout: { fontSize: 15, lineHeight: 20 },
  sub: { fontSize: 15, lineHeight: 20 },
  small: { fontSize: 13, lineHeight: 18 },
  label: { fontSize: 13, lineHeight: 18 },
  caption: { fontSize: 12, lineHeight: 16 },
} satisfies Record<string, TextStyle>;
export type Variant = keyof typeof variants;

export const stackOptions = {
  headerLargeTitleEnabled: false,
  headerLargeTitleShadowVisible: false,
  headerLargeStyle: { backgroundColor: 'transparent' },
  headerTransparent: true,
  headerBlurEffect: 'systemChromeMaterialDark',
  headerTintColor: colors.accent,
  headerUserInterfaceStyle: 'dark',
  headerTitleStyle: { color: colors.ink },
  headerLargeTitleStyle: { color: colors.ink },
  headerBackButtonDisplayMode: 'minimal',
  headerShadowVisible: false,
  contentStyle: { backgroundColor: colors.bg },
} as const;
