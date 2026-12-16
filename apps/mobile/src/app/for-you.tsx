import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Enter, Press } from '../components/glow';
import { SectionHead } from '../components/home';
import { KitTile } from '../components/kit-ui';
import { useCopyFlash } from '../components/pill';
import { ScriptList } from '../components/scripts';
import { useApi } from '../lib/hooks';
import type { KitNote, Mine } from '../lib/types';
import { ClockStrip, colors, EmptyState, haptic, Icon, LoadError, Screen, SIDE, Skeleton, T } from '../ui';

/** A guideline by its title, with the full words when opened. */
function Fold({ title, body }: { title: string; body: string }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.row}>
      <Press accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={title} onPress={() => { haptic.select(); setOpen(!open); }} style={styles.head}>
        <T style={[styles.title, { flex: 1 }]}>{title}</T>
        <Icon name={open ? 'chevron.up' : 'chevron.down'} size={13} color={colors.faint} />
      </Press>
      {open && <T selectable style={[styles.body, { paddingBottom: 14 }]}>{body}</T>}
    </View>
  );
}

function Line({ item }: { item: KitNote }) {
  const [copied, copy] = useCopyFlash(false);
  return (
    <Press accessibilityRole="button" accessibilityLabel={`Copy. ${item.body}`} onPress={() => void copy(item.body)} style={[styles.line, copied && { backgroundColor: '#2c2c31' }]}>
      <T style={styles.body}>{item.body}</T>
    </Press>
  );
}

export default function ForYou() {
  const mine = useApi<Mine>('/content/mine');
  const k = mine.data?.kit;
  return (
    <Screen edges={[]} onRefresh={mine.refresh} refreshing={mine.refreshing}>
      <LoadError error={mine.error} updatedAt={mine.updatedAt} onRetry={mine.refresh} />
      {!mine.data ? mine.loading && <Skeleton lines={8} /> : !k ? (
        <EmptyState title="Your kit is on its way" />
      ) : (
        <>
          {k && (
            <Enter i={0}>
              <T v="small" muted>{k.persona}</T>
              {!!k.intro && <T style={styles.intro}>{k.intro}</T>}
            </Enter>
          )}
          {!!k?.ideas.length && (
            <Enter i={2}>
              <SectionHead title="Scripts" />
              <ScriptList items={k.ideas} mine />
            </Enter>
          )}
          {!!k?.pieces.length && (
            <Enter i={3}>
              <SectionHead title="Content kit" />
              <ScrollView horizontal showsHorizontalScrollIndicator={false} decelerationRate="fast" snapToInterval={188} style={{ marginHorizontal: -SIDE }} contentContainerStyle={{ gap: 12, paddingHorizontal: SIDE }}>
                {k.pieces.map(({ item, note }) => (
                  <View key={item.id} style={{ width: 176, gap: 8 }}>
                    <KitTile item={item} width={176} onPress={() => { haptic.light(); router.push('/kit/' + item.id); }} />
                    {!!note && <T v="small" muted>{note}</T>}
                  </View>
                ))}
              </ScrollView>
      <ClockStrip />
            </Enter>
          )}
          {!!k?.messages.length && (
            <Enter i={4}>
              <SectionHead title="Lines" />
              <View style={{ gap: 8 }}>{k.messages.map((x) => <Line key={x.id} item={x} />)}</View>
            </Enter>
          )}
          {!!k?.guidelines.length && (
            <Enter i={5}>
              <SectionHead title="Guidelines" />
              {k.guidelines.map((x) => <Fold key={x.id} title={x.title} body={x.body} />)}
            </Enter>
          )}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  intro: { marginTop: 8, fontSize: 16, lineHeight: 22, fontWeight: '400' },
  row: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.14)' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 60, paddingVertical: 14 },
  line: { paddingHorizontal: 16, paddingVertical: 14, borderRadius: 14, borderCurve: 'continuous', backgroundColor: colors.card },
  title: { fontSize: 16, lineHeight: 22, fontWeight: '500', letterSpacing: -0.2 },
  body: { color: 'rgba(255,255,255,0.78)', lineHeight: 22 },
});
