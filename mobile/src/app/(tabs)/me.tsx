import { router } from 'expo-router';
import { View } from 'react-native';
import { useApi } from '../../lib/hooks';
import type { Home, Me as MeData } from '../../lib/types';
import { colors, font, LoadError, Row, Screen, Skel, Skeleton, T } from '../../ui';

const initials = (n: string) =>
  n.trim().split(/\s+/).slice(0, 2).map((w) => w[0] ?? '').join('').toUpperCase() || '?';

export default function Me() {
  const me = useApi<MeData>('/me');
  const home = useApi<Home>('/home'); // cached; bell dot
  const lb = useApi<{ me: { rank: number | null; of: number | null } }>('/leaderboard?range=30');
  const m = me.data;
  const rank = lb.data?.me.rank;
  return (
    <Screen title="Me" bell={home.data?.unread_notifications ?? 0} onRefresh={me.refresh} refreshing={me.refreshing}>
      <LoadError error={me.error} updatedAt={me.updatedAt} onRetry={me.reload} />
      {!m ? (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 16 }}>
            <Skel w={56} h={56} r={28} />
            <Skel w={140} h={18} />
          </View>
          <Skeleton lines={4} />
        </>
      ) : (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 16 }}>
            <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.hairline, alignItems: 'center', justifyContent: 'center' }}>
              <T style={{ fontFamily: font.medium, fontSize: 18 }}>{initials(m.display_name)}</T>
            </View>
            <View style={{ flex: 1 }}>
              <T style={{ fontFamily: font.semibold, fontSize: 18, lineHeight: 24 }} numberOfLines={1}>{m.display_name}</T>
              <T v="small" muted style={{ marginTop: 2 }}>{m.code}</T>
            </View>
          </View>
          <View style={{ marginTop: 22 }}>
            <Row first icon="trophy" title="Leaderboard" right={rank ? <T v="small" muted style={{ fontSize: 15 }}>#{rank}</T> : undefined} onPress={() => router.push('/leaderboard')} />
            <Row icon="book" title="Training" onPress={() => router.push('/training')} />
            <Row icon="wallet" title="Payout details" onPress={() => router.push('/me/payout')} />
            <Row icon="settings" title="Settings" onPress={() => router.push('/settings')} />
          </View>
        </>
      )}
    </Screen>
  );
}
