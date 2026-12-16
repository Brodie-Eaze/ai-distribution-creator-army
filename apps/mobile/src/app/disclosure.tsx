import { StyleSheet, View } from 'react-native';
import { Avatar } from '../components/home';
import { Panel, Points } from '../components/learn';
import { useApi } from '../lib/hooks';
import { lessonParts, point } from '../lib/learn';
import type { Me } from '../lib/types';
import { colors, LoadError, Screen, Skeleton, T } from '../ui';

export default function Disclosure() {
  const d = useApi<{ markdown: string }>('/content/disclosure');
  const me = useApi<Me>('/me').data;
  const rules = lessonParts(d.data?.markdown ?? '').flatMap((p) => p.blocks).flatMap((b) => (b.kind === 'text' ? [b.text] : b.items)).map(point);
  return (
    <Screen edges={['bottom']} onRefresh={d.refresh} refreshing={d.refreshing}>
      <LoadError error={d.error} updatedAt={d.updatedAt} onRetry={d.reload} />
      {!d.data ? <Skeleton lines={8} /> : (
        <>
          <T v="title" accessibilityRole="header" style={{ marginBottom: 10 }}>Where the label goes</T>
          <Panel style={{ padding: 0, overflow: 'hidden' }}>
            <View style={styles.who}>
              <Avatar uri={me?.photo_url} size={34} />
              <View style={{ flex: 1 }}>
                <T numberOfLines={1}>{me?.display_name ?? 'You'}</T>
                <T style={styles.mark}>Paid partnership</T>
              </View>
              <T muted>Label</T>
            </View>
            <View style={styles.post}><T muted>Your photo or video</T></View>
            <View style={styles.caption}>
              <T style={{ flex: 1 }}><T style={styles.mark}>#ad</T> Join the next free live workshop.</T>
              <T muted>Caption</T>
            </View>
          </Panel>
          <T v="title" accessibilityRole="header" style={{ marginTop: 24, marginBottom: 10 }}>The rules</T>
          <Panel><Points numbered items={rules} /></Panel>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  who: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14 },
  mark: { color: colors.pink },
  post: { height: 150, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.charcoalUp },
  caption: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14 },
});
