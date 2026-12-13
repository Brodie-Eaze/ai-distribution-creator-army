import { BlurView } from 'expo-blur';
import { useId, useState, type ReactNode } from 'react';
import { Image, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import type { KitItem } from '../lib/types';
import { colors } from '../ui';
import { Press } from './glow';
import { kitChip, kitImage } from './kit';

export function Fade({ from = 0.4, opacity = 0.85 }: { from?: number; opacity?: number }) {
  const id = useId().replace(/:/g, '');
  return (
    <Svg style={StyleSheet.absoluteFill} preserveAspectRatio="none" viewBox="0 0 1 1" pointerEvents="none">
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <Stop offset={from} stopColor="#000" stopOpacity="0" />
          <Stop offset="1" stopColor="#000" stopOpacity={opacity} />
        </LinearGradient>
      </Defs>
      <Rect width="1" height="1" fill={`url(#${id})`} />
    </Svg>
  );
}

/** Small frosted type chip. */
export function GlassChip({ label, style }: { label: string; style?: StyleProp<ViewStyle> }) {
  return (
    <BlurView intensity={28} tint="dark" style={[styles.chip, style]}>
      <Text style={styles.chipText} numberOfLines={1} maxFontSizeMultiplier={1.2}>{label}</Text>
    </BlurView>
  );
}

/** Picture that fades in once loaded and falls back to a dark tile. */
export function Photo({ uri, label, style, children }: { uri: string | null; label?: string; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  const [ok, setOk] = useState(false);
  return (
    <View style={[{ backgroundColor: '#151517', overflow: 'hidden' }, style]}>
      {!!uri && (
        <Image
          source={{ uri }}
          accessibilityLabel={label}
          resizeMode="cover"
          onLoad={() => setOk(true)}
          style={[StyleSheet.absoluteFill, { opacity: ok ? 1 : 0 }]}
        />
      )}
      {children}
    </View>
  );
}

/** 4:5 tile for the kit grid and the Home row. */
export function KitTile({ item, onPress, width }: { item: KitItem; onPress: () => void; width?: number }) {
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={`${item.title}. ${kitChip(item)}`}
      onPress={onPress}
      style={[{ aspectRatio: 4 / 5, borderRadius: 12, borderCurve: 'continuous', overflow: 'hidden' }, width ? { width } : { flex: 1 }]}
    >
      <Photo uri={kitImage(item)} style={StyleSheet.absoluteFill}>
        <Fade from={0.4} opacity={0.85} />
        <GlassChip label={kitChip(item)} style={styles.tileChip} />
        <Text style={styles.tileTitle} numberOfLines={2} maxFontSizeMultiplier={1.2}>{item.title}</Text>
      </Photo>
    </Press>
  );
}

/** Wide banner, shown where the admin pinned a piece and the filter is All. */
export function KitBanner({ item, onPress }: { item: KitItem; onPress: () => void }) {
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={`${item.title}. ${kitChip(item)}`}
      onPress={onPress}
      style={{ height: 184, borderRadius: 14, borderCurve: 'continuous', overflow: 'hidden', width: '100%' }}
    >
      <Photo uri={kitImage(item)} style={StyleSheet.absoluteFill}>
        <Fade from={0.15} opacity={0.9} />
        <View style={styles.bannerBody}>
          <Text style={styles.bannerSmall} numberOfLines={1}>{kitChip(item)}</Text>
          <Text style={styles.bannerTitle} numberOfLines={2} maxFontSizeMultiplier={1.2}>{item.title}</Text>
          <View style={styles.open}><Text style={{ fontSize: 13, fontWeight: '600', color: '#0a0a0a' }}>Open</Text></View>
        </View>
      </Photo>
    </Press>
  );
}

const styles = StyleSheet.create({
  chip: { height: 22, paddingHorizontal: 8, borderRadius: 11, overflow: 'hidden', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.2)', alignSelf: 'flex-start' },
  chipText: { fontSize: 11, fontWeight: '500', color: colors.ink },
  tileChip: { position: 'absolute', left: 10, top: 10 },
  tileTitle: { position: 'absolute', left: 10, right: 10, bottom: 10, fontSize: 14, lineHeight: 18, fontWeight: '600', color: colors.ink, textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 8 },
  bannerBody: { position: 'absolute', left: 16, right: 16, bottom: 16 },
  bannerSmall: { fontSize: 12, color: 'rgba(255,255,255,0.65)' },
  bannerTitle: { fontSize: 20, lineHeight: 24, fontWeight: '700', letterSpacing: -0.2, color: colors.ink, marginTop: 4 },
  open: { alignSelf: 'flex-start', height: 30, paddingHorizontal: 15, borderRadius: 15, backgroundColor: '#fff', justifyContent: 'center', marginTop: 10 },
});
