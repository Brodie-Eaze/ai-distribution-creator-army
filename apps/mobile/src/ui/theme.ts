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
// The portals' menu: Geist, regular weight, one tight tracking. Only size tells a title from the text under it.
export const FONT = { fontFamily: 'Geist', fontWeight: '400', letterSpacing: -0.084 } as const;
// One size, the menu's 14, for everything but titles: 22 page titles, 17 screen and item titles.
export const variants = {
  large: { fontSize: 22, lineHeight: 28 },
  title: { fontSize: 17, lineHeight: 22 },
  h2: { fontSize: 14, lineHeight: 20 },
  section: { fontSize: 14, lineHeight: 20 },
  body: { fontSize: 14, lineHeight: 21 },
  row: { fontSize: 14, lineHeight: 20 },
  callout: { fontSize: 14, lineHeight: 20 },
  sub: { fontSize: 14, lineHeight: 20 },
  small: { fontSize: 14, lineHeight: 20 },
  label: { fontSize: 14, lineHeight: 20 },
  caption: { fontSize: 14, lineHeight: 20 },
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
  headerTitleStyle: { color: colors.ink, fontFamily: FONT.fontFamily, fontWeight: FONT.fontWeight },
  headerLargeTitleStyle: { color: colors.ink, fontFamily: FONT.fontFamily, fontWeight: FONT.fontWeight },
  headerBackButtonDisplayMode: 'minimal',
  headerShadowVisible: false,
  contentStyle: { backgroundColor: colors.bg },
} as const;
