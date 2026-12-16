import { BlurView } from 'expo-blur';
import { useId, useState, type ReactNode } from 'react';
import { Image, ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Text } from '../ui/type';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import type { KitItem } from '../lib/types';
import { colors, Icon, SIDE } from '../ui';
import { Press } from './glow';
import { cover, isReel, kitChip, kitImage, kitLabel } from './kit';

type Size = { width: number; height: number };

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

/** Picture that fades in once loaded and falls back to a dark tile. whole shows all of it, otherwise it fills the frame. missing is drawn when there is no picture or it will not load. */
export function Photo({ uri, label, style, children, whole, missing, onSize }: { uri: string | null; label?: string; style?: StyleProp<ViewStyle>; children?: ReactNode; whole?: boolean; missing?: ReactNode; onSize?: (s: Size) => void }) {
  const [pic, setPic] = useState<Size | null>(null), [box, setBox] = useState<Size | null>(null), [bad, setBad] = useState<string | null>(null);
  const at = pic && box && !whole ? cover(pic, box) : null;
  return (
    <View style={[{ backgroundColor: colors.charcoal, overflow: 'hidden' }, style]} onLayout={(e) => { const { width, height } = e.nativeEvent.layout; setBox({ width, height }); }}>
      {!!uri && (
        <Image
          source={{ uri }}
          accessibilityLabel={label}
          resizeMode={whole ? 'contain' : 'cover'}
          onError={() => setBad(uri)}
          onLoad={(e) => { const { width, height } = e.nativeEvent.source; setPic({ width, height }); onSize?.({ width, height }); }}
          style={[StyleSheet.absoluteFill, at && { ...at, right: undefined, bottom: undefined }, { opacity: pic ? 1 : 0 }]}
        />
      )}
      {(!uri || bad === uri) && missing}
      {children}
    </View>
  );
}

/** A video says so on its cover, which also fills the space when it has no picture yet. */
export const PlayMark = ({ size = 48 }: { size?: number }) => (
  <View pointerEvents="none" style={styles.middle}>
    <View style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.2)' }}><Icon name="play.fill" size={size * 0.38} color="#fff" /></View>
  </View>
);

/** The thin strip along the bottom of a picture: the title on one line, what it is under it, and whether this creator has posted it. */
const Strip = ({ item, kind }: { item: KitItem; kind: string }) => (
  <View style={styles.strip}>
    <Text style={styles.stripTitle} numberOfLines={1} maxFontSizeMultiplier={1.2}>{item.title}</Text>
    <View style={styles.stripRow}>
      <Text style={styles.stripSmall} numberOfLines={1} maxFontSizeMultiplier={1.2}>{kind}</Text>
      {item.posted_count > 0 && <Text style={styles.stripSmall} numberOfLines={1} maxFontSizeMultiplier={1.2}>You posted</Text>}
    </View>
  </View>
);

/** One piece: its picture, with the strip along the bottom. */
export function KitTile({ item, onPress, width }: { item: KitItem; onPress: () => void; width?: number }) {
  const uri = kitImage(item);
  return (
    <Press accessibilityRole="button" accessibilityLabel={kitLabel(item)} onPress={onPress} style={width ? { width } : { flex: 1 }}>
      <View style={styles.tile}>
        <Photo uri={uri} missing={isReel(item) && <PlayMark size={40} />} style={{ flex: 1 }} />
        <Strip item={item} kind={isReel(item) ? 'Reel' : kitChip(item, false)} />
      </View>
    </Press>
  );
}

/** Three across and edge to edge, like a profile grid. The covers do the talking: a title shows only where there is no cover. */
export function KitGrid({ items, width, onOpen }: { items: KitItem[]; width: number; onOpen: (id: string) => void }) {
  const w = (width - 4) / 3;
  return (
    <View style={styles.grid}>
      {items.map((item) => {
        const name = <Text style={[styles.tileTitle, styles.gridTitle]} numberOfLines={4} maxFontSizeMultiplier={1.2}>{item.title}</Text>;
        return (
          <Press key={item.id} accessibilityRole="button" accessibilityLabel={kitLabel(item)} onPress={() => onOpen(item.id)} style={{ width: w }}>
            <Photo uri={kitImage(item)} missing={name} style={{ width: w, aspectRatio: 3 / 4 }}>
              {isReel(item) && <View pointerEvents="none" style={styles.gridMark}><Icon name="play.fill" size={12} color="#fff" /></View>}
            </Photo>
          </Press>
        );
      })}
    </View>
  );
}

/** The team's pinned pieces, in the desktop's metal frame. They sit side by side so the grid is never pushed off the screen. */
export function Featured({ items, width, onOpen }: { items: KitItem[]; width: number; onOpen: (id: string) => void }) {
  const id = useId().replace(/:/g, ''), w = items.length > 1 ? width - 24 : width, h = Math.round(w * 0.64);
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} decelerationRate="fast" snapToInterval={w + 8} scrollEnabled={items.length > 1} style={{ marginHorizontal: -SIDE }} contentContainerStyle={{ gap: 8, paddingHorizontal: SIDE }}>
      {items.map((item) => (
        <Press key={item.id} accessibilityRole="button" accessibilityLabel={`Featured. ${kitLabel(item)}`} onPress={() => onOpen(item.id)} style={{ width: w }}>
          <View style={{ width: w, height: h, borderRadius: 14, borderCurve: 'continuous', overflow: 'hidden' }}>
            <Photo uri={kitImage(item)} style={{ flex: 1 }} />
            <Strip item={item} kind={kitChip(item)} />
            <Svg pointerEvents="none" style={StyleSheet.absoluteFill} width={w} height={h}>
              <Defs>
                <LinearGradient id={id} x1="0" y1="0" x2="1" y2="1">
                  <Stop offset="0" stopColor="#fafafa" /><Stop offset="0.3" stopColor="#71717a" /><Stop offset="0.6" stopColor="#d4d4d8" /><Stop offset="1" stopColor="#52525b" />
                </LinearGradient>
              </Defs>
              <Rect x="0.75" y="0.75" width={w - 1.5} height={h - 1.5} rx="13.5" fill="none" stroke={`url(#${id})`} strokeWidth="1.5" />
              <Path d={`M${w / 2 - 54} 0.75h108l-11 21h-86z`} fill="#0b0b0d" stroke={`url(#${id})`} strokeWidth="1" />
            </Svg>
            <Text style={styles.featured} maxFontSizeMultiplier={1}>FEATURED</Text>
          </View>
        </Press>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  middle: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  chip: { height: 22, paddingHorizontal: 8, borderRadius: 11, overflow: 'hidden', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.2)', alignSelf: 'flex-start' },
  chipText: { fontSize: 14, color: colors.ink },
  tile: { width: '100%', aspectRatio: 3 / 4, overflow: 'hidden', borderRadius: 14, borderCurve: 'continuous' },
  strip: { paddingHorizontal: 12, paddingVertical: 8, backgroundColor: colors.charcoal },
  stripRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  stripTitle: { fontSize: 14, lineHeight: 19, color: colors.ink },
  stripSmall: { fontSize: 13, lineHeight: 18, color: 'rgba(255,255,255,0.6)' },
  tileTitle: { fontSize: 14, lineHeight: 20, color: colors.ink },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 2, marginHorizontal: -SIDE },
  gridTitle: { margin: 8, marginRight: 24 },
  gridMark: { position: 'absolute', top: 8, right: 8, shadowColor: '#000', shadowOpacity: 0.6, shadowRadius: 3, shadowOffset: { width: 0, height: 0 } },
  featured: { position: 'absolute', top: 5, left: 0, right: 0, textAlign: 'center', fontSize: 10, lineHeight: 13, letterSpacing: 1.4, color: '#e4e4e7' },
});
