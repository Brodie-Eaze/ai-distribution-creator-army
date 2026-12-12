// Exact tokens from the desktop creator hub (creator-portal-build/hub.css :root). DESIGN-v2.md section 1.
export const colors = {
  bg: '#09090b', // background
  card: '#0c0c0e',
  popover: '#111113',
  raised: '#18181b', // muted: icon tiles, skeletons, tracks
  secondary: '#27272a',
  g3: '#1c1c20', // neutral button face
  g3Pressed: '#323238',
  g5: '#3f3f46',
  g7: '#52525b',
  g8: '#71717a',
  pressed: '#1f1f23', // accent: pressed row
  ink: '#fafafa',
  t69: '#d4d4d8',
  muted: '#a1a1aa',
  faint: '#71717a',
  hairline: 'rgba(255,255,255,0.08)',
  input: 'rgba(255,255,255,0.12)',
  accent: '#3b82f6',
  accentPressed: '#2f74e8',
  accentSoft: 'rgba(59,130,246,0.14)',
  danger: '#e5484d',
  silverTop: '#27272a',
};

export const font = {
  light: 'Inter_400Regular',
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
};

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };
export const SIDE = 20;

export const shadowSm = '0px 1px 2px rgba(0,0,0,0.3)';
export const shadowLg = '0px 10px 38px -10px rgba(0,0,0,0.6), 0px 10px 20px -15px rgba(0,0,0,0.4)';
// The hub hero card's faint blue corner.
export const heroWash = 'radial-gradient(120% 140% at 100% 0%, rgba(59,130,246,0.07), transparent 55%)';

// Caps Dynamic Type so XXL still fits without breaking layouts.
export const MAX_SCALE = 1.6;
