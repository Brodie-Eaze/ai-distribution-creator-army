import { useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { colors, Icon, T } from '../ui';
import { Press, ProgressRing, Silhouette } from './glow';

/** Profile photo. Silhouette when there is no photo, never initials. */
export function Avatar({ uri, size = 40, ring, stroke = 3 }: { uri?: string | null; size?: number; ring?: number; stroke?: number }) {
  const [bad, setBad] = useState(false);
  const inner = ring === undefined ? size : size - 8;
  const photo = uri && !bad
    ? <Image source={{ uri }} onError={() => setBad(true)} style={{ width: inner, height: inner, borderRadius: inner / 2, backgroundColor: colors.card }} accessibilityIgnoresInvertColors />
    : <Silhouette size={inner} />;
  return ring === undefined ? photo : <ProgressRing pct={ring} size={size} stroke={stroke}>{photo}</ProgressRing>;
}

/** One style for every section title on a tab: 20/600 on the left, an optional quiet link on the right. */
export function SectionHead({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <View style={styles.head}>
      <T v="section" accessibilityRole="header">{title}</T>
      {!!action && (
        <Press accessibilityRole="link" accessibilityLabel={`${action}, ${title}`} onPress={onAction} hitSlop={12}>
          <T v="sub" muted>{action}</T>
        </Press>
      )}
    </View>
  );
}

/** Tappable row: title and one grey line on the left, a pink countdown chip and a chevron on the right. */
export function CountdownRow({ title, line, chip, onPress, label }: { title: string; line: string; chip: string; onPress: () => void; label: string }) {
  return (
    <Press accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={styles.row}>
      <View style={{ flex: 1 }}>
        <T style={{ fontWeight: '600' }}>{title}</T>
        <T v="small" muted numberOfLines={1} maxFontSizeMultiplier={1.3}>{line}</T>
      </View>
      <View style={styles.chip}>
        <T v="small" color={colors.pink} style={{ fontWeight: '700' }} maxFontSizeMultiplier={1.2} numberOfLines={1}>{chip}</T>
      </View>
      <Icon name="chevron.right" size={13} color={colors.faint} />
    </Press>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginTop: 32, marginBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 72, paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  chip: { height: 28, paddingHorizontal: 12, borderRadius: 14, justifyContent: 'center', backgroundColor: colors.pinkSoft },
});
