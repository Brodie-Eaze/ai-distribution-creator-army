import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { interpolateColor } from 'react-native-reanimated';
import { keepTogether } from '../lib/format';
import { lessonParts } from '../lib/learn';
import { colors, T } from '../ui';
import { Text } from '../ui/type';

const soft = { color: 'rgba(255,255,255,0.72)' };

export const Panel = ({ title, children, style }: { title?: string; children?: ReactNode; style?: StyleProp<ViewStyle> }) => (
  <View style={[styles.panel, style]}>
    {!!title && <T v="title" accessibilityRole="header" style={styles.title}>{title}</T>}
    {children}
  </View>
);

/** **Words** in white, the rest softer. */
export const Rich = ({ text }: { text: string }) => (
  <T style={soft}>
    {keepTogether(text).split(/(\*\*[^*]+\*\*)/).map((p, i) => (p.startsWith('**') ? <Text key={i} style={{ color: colors.ink }}>{p.slice(2, -2)}</Text> : p))}
  </T>
);

/** Points one under the other with a hairline between. Numbered when the order or the count matters. */
export function Points({ items, numbered }: { items: { title?: string; body?: string }[]; numbered?: boolean }) {
  return (
    <View style={styles.points}>
      {items.map((x, i) => (
        <View key={i} accessible style={[styles.point, i > 0 && styles.line]}>
          {numbered && <T style={styles.n}>{i + 1}</T>}
          <View style={{ flex: 1, gap: 3 }}>
            {!!x.title && <T>{keepTogether(x.title)}</T>}
            {!!x.body && <Rich text={x.body} />}
          </View>
        </View>
      ))}
    </View>
  );
}

export const LessonBody = ({ text }: { text: string }) => (
  <View style={{ gap: 12 }}>
    {lessonParts(text).map((p, i) => (
      <Panel key={i} title={p.title}>
        {p.blocks.map((b, j) => (
          <View key={j} style={j > 0 && { marginTop: 14 }}>
            {b.kind === 'text' ? <Rich text={b.text} /> : <Points numbered={b.ordered} items={b.items.map((body) => ({ body }))} />}
          </View>
        ))}
      </Panel>
    ))}
  </View>
);

/** One piece per lesson, in colour when done. The one you are on is white. */
export const Steps = ({ done, at }: { done: boolean[]; at?: number }) => (
  <View style={styles.steps} accessible accessibilityLabel={`${done.filter(Boolean).length} of ${done.length} done`}>
    {done.map((d, i) => <View key={i} style={[styles.step, d && { backgroundColor: interpolateColor(done.length > 1 ? i / (done.length - 1) : 0, [0, 0.5, 1], [...colors.grad]) }, i === at && { backgroundColor: colors.ink }]} />)}
  </View>
);

const styles = StyleSheet.create({
  panel: { padding: 16, borderRadius: 14, borderCurve: 'continuous', backgroundColor: colors.charcoal },
  title: { marginBottom: 8 },
  points: { marginVertical: -8 },
  point: { flexDirection: 'row', gap: 12, paddingVertical: 12 },
  line: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.14)' },
  n: { width: 16, color: colors.pink, fontVariant: ['tabular-nums'] },
  steps: { flexDirection: 'row', gap: 4 },
  step: { flex: 1, height: 3, borderRadius: 1.5, backgroundColor: 'rgba(255,255,255,0.16)' },
});
