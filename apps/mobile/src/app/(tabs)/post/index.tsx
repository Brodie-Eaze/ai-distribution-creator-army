import { router } from 'expo-router';
import { useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { Enter } from '../../../components/glow';
import { SectionHead } from '../../../components/home';
import { SHOW, shownAs, type Show } from '../../../components/kit';
import { Featured, KitTile } from '../../../components/kit-ui';
import { ScriptList } from '../../../components/scripts';
import { useApi } from '../../../lib/hooks';
import type { Drop, KitItem } from '../../../lib/types';
import { EmptyState, haptic, LoadError, Screen, Segmented, SIDE, Skeleton } from '../../../ui';

const GAP = 6;

/** The desktop Content kit at phone size: All, Reels and Images, the featured pieces, then the grid. */
export function ContentList({ tab }: { tab?: boolean }) {
  const kit = useApi<{ items: KitItem[]; platforms: string[] }>('/content/kit');
  const drop = useApi<Drop>('/content/drop');
  const [show, setShow] = useState<Show>('all');
  const width = useWindowDimensions().width - SIDE * 2, tile = Math.floor((width - GAP) / 2);
  const all = kit.data?.items ?? [], shown = shownAs(all, show), featured = shown.filter((k) => k.banner), rest = shown.filter((k) => !k.banner);
  const refresh = () => Promise.all([kit.refresh(), drop.refresh()]);
  const open = (id: string) => { haptic.light(); router.push('/kit/' + id); };
  return (
    <Screen tab={tab} title="Content" onRefresh={refresh} refreshing={kit.refreshing}>
      <LoadError error={kit.error ?? drop.error} updatedAt={kit.updatedAt} onRetry={refresh} />
      {!kit.data ? kit.loading && <Skeleton hero /> : !all.length ? <EmptyState title="Nothing in the kit yet" /> : (
        <>
          <Segmented options={(Object.keys(SHOW) as Show[]).map((key) => ({ key, label: `${SHOW[key]} ${shownAs(all, key).length}` }))} value={show} onChange={setShow} />
          {featured.length > 0 && <Enter i={0} style={{ marginTop: 12 }}><Featured items={featured} width={width} onOpen={open} /></Enter>}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: GAP, marginTop: 12 }}>
            {rest.map((k) => <KitTile key={k.id} item={k} width={tile} onPress={() => open(k.id)} />)}
          </View>
        </>
      )}
      {show !== 'image' && !!drop.data?.items.length && (
        <View style={{ marginTop: 8 }}>
          <SectionHead title="Scripts to film" />
          <ScriptList items={drop.data.items} />
        </View>
      )}
    </Screen>
  );
}

export default function Content() {
  return <ContentList tab />;
}
