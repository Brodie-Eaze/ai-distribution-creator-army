import { router } from 'expo-router';
import { useState } from 'react';
import { Image, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useDraftSource } from '../../../components/draft-media';
import { Press } from '../../../components/glow';
import { GlassChip } from '../../../components/kit-ui';
import { PillButton } from '../../../components/pill';
import { useApi } from '../../../lib/hooks';
import { groups, inGroup, type Group } from '../../../lib/posts';
import type { Plan, PlanItem } from '../../../lib/types';
import { Chips, colors, haptic, Icon, LoadError, Screen, SIDE, Skeleton, T } from '../../../ui';

const GAP = 3, FIRST = 30;

/** One post as its cover, with where it is up to. */
function Tile({ item, width }: { item: PlanItem; width: number }) {
  const source = useDraftSource(), act = ['changes', 'declined', 'approved', 'make'].includes(item.state);
  return (
    <Press accessibilityRole="button" accessibilityLabel={`${item.title}. ${item.label}`} onPress={() => { haptic.light(); router.push(`/plan/${item.id}`); }} style={[styles.tile, { width, height: width * 1.25 }]}>
      {item.file?.kind === 'image' ? <Image source={source(item.file.name)} resizeMode="cover" style={StyleSheet.absoluteFill} />
        : <View style={styles.blank}><Icon name={item.file ? 'play.fill' : 'plus'} size={22} color={colors.muted} /><T v="small" center numberOfLines={2}>{item.title}</T></View>}
      {item.count > 1 && <View style={styles.many}><Icon name="square.on.square" size={14} color={colors.ink} /></View>}
      {act ? <View style={styles.on}><T v="caption" color="#0a0a0a" numberOfLines={1} maxFontSizeMultiplier={1.1}>{item.label}</T></View>
        : <GlassChip label={item.label} style={styles.state} />}
    </Press>
  );
}

export function PostList({ tab }: { tab?: boolean }) {
  const plan = useApi<Plan>('/plan');
  const [group, setGroup] = useState<Group>('all');
  const [most, setMost] = useState(FIRST);
  const width = Math.floor((useWindowDimensions().width - SIDE * 2 - GAP * 2) / 3);
  const all = plan.data?.items ?? [], tabs = groups(all), at = tabs.some((g) => g.key === group) ? group : 'all', list = inGroup(all, at);
  return (
    <Screen tab={tab} title={tab ? 'Upload' : 'Your posts'} onRefresh={plan.refresh} refreshing={plan.refreshing}>
      <LoadError error={plan.error} updatedAt={plan.updatedAt} onRetry={plan.refresh} />
      {!plan.data ? plan.loading && <Skeleton hero lines={3} /> : (
        <>
          <Press accessibilityRole="button" accessibilityLabel={plan.data.ready ? 'Add videos or photos' : 'Finish setup'} onPress={() => { haptic.light(); router.push(plan.data!.ready ? { pathname: '/send', params: { pick: '1' } } : '/onboarding/agreement'); }} style={styles.drop}>
            <View style={styles.plus}><Icon name={plan.data.ready ? 'plus' : 'lock.fill'} size={20} color="#0a0a0a" /></View>
            <T style={styles.big}>{plan.data.ready ? 'Videos or photos' : 'Finish setup'}</T>
          </Press>
          {all.length > 0 && (
            <>
              <View style={{ marginHorizontal: -SIDE, marginTop: 16, marginBottom: 10, paddingLeft: SIDE }}>
                <Chips label="Your posts" options={tabs} value={at} onChange={(g) => { setGroup(g); setMost(FIRST); }} />
              </View>
              <View style={styles.grid}>{list.slice(0, most).map((i) => <Tile key={i.id} item={i} width={width} />)}</View>
              {list.length > most && <PillButton variant="glass" style={{ marginTop: 16 }} label="Show more" onPress={() => setMost(most + FIRST)} />}
            </>
          )}
        </>
      )}
    </Screen>
  );
}

export default function Upload() {
  return <PostList tab />;
}

const styles = StyleSheet.create({
  drop: { height: 132, borderRadius: 14, borderCurve: 'continuous', backgroundColor: colors.charcoal, alignItems: 'center', justifyContent: 'center', gap: 10 },
  plus: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff' },
  big: { fontSize: 14, lineHeight: 19 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP },
  tile: { borderRadius: 6, borderCurve: 'continuous', overflow: 'hidden', backgroundColor: colors.charcoal },
  blank: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 10, paddingBottom: 26 },
  many: { position: 'absolute', right: 8, top: 8 },
  state: { position: 'absolute', left: 6, bottom: 6, maxWidth: '92%' },
  on: { position: 'absolute', left: 6, bottom: 6, maxWidth: '92%', height: 22, paddingHorizontal: 8, borderRadius: 11, justifyContent: 'center', backgroundColor: '#fff' },
});
