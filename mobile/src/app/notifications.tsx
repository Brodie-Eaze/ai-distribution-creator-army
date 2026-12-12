import { router, Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, SectionList, StyleSheet } from 'react-native';
import Swipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import { routeFromUrl } from '../lib/deeplinks';
import { useApi } from '../lib/hooks';
import { setBadge } from '../lib/notifications';
import { useSession } from '../lib/session';
import type { Notification } from '../lib/types';
import { ago } from '../lib/format';
import { Button, colors, EmptyState, haptic, LoadError, Row, SIDE, Skeleton, space, T, type IconName } from '../ui';

type Inbox = { unread: number; items: Notification[]; next_cursor: string | null };

function group(iso: string) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return new Date(iso) >= today ? 'Today' : 'Earlier';
}

const ICON_FOR = (key: string): IconName =>
  /sale|payout|commission/.test(key) ? 'wallet' : /registration|attended|signup/.test(key) ? 'users' : /reject|changes|fix|security/.test(key) ? 'alert' : /approved|decision/.test(key) ? 'check' : /campaign|announcement/.test(key) ? 'megaphone' : /drop|kit/.test(key) ? 'bolt' : /posted|nudge/.test(key) ? 'plus' : 'bell';

export default function InboxScreen() {
  const { api } = useSession();
  const inbox = useApi<Inbox>('/notifications?limit=30');
  const [more, setMore] = useState<Notification[]>([]);
  const [cursor, setCursor] = useState<string | null | undefined>(undefined);
  const [loadingMore, setLoadingMore] = useState(false);
  const [readHere, setReadHere] = useState<Set<string>>(new Set());
  const d = inbox.data;
  const items = d ? [...d.items, ...more] : [];
  const next = cursor === undefined ? d?.next_cursor : cursor;

  useEffect(() => {
    if (d) setBadge(d.unread);
  }, [d?.unread]); // eslint-disable-line react-hooks/exhaustive-deps

  const markRead = async (body: { ids: string[] } | { all: true }) => {
    if ('ids' in body) setReadHere((s) => new Set([...s, ...body.ids]));
    try {
      const r = await api.post<{ unread: number }>('/notifications/read', body);
      setBadge(r.unread);
      inbox.reload();
    } catch {
      // Read state is cosmetic. The next load fixes it.
    }
  };

  const open = (n: Notification) => {
    if (!n.read_at) markRead({ ids: [n.id] });
    const route = routeFromUrl(n.deep_link);
    if (route) router.push(route as never);
  };

  const loadMore = async () => {
    if (!next || loadingMore) return;
    setLoadingMore(true);
    try {
      const r = await api.get<Inbox>(`/notifications?limit=30&cursor=${encodeURIComponent(next)}`);
      setMore((m) => [...m, ...r.items]);
      setCursor(r.next_cursor);
    } catch {
      // The next scroll to the end tries again.
    } finally {
      setLoadingMore(false);
    }
  };

  const sections = ['Today', 'Earlier']
    .map((title) => ({ title, data: items.filter((n) => group(n.created_at) === title) }))
    .filter((x) => x.data.length);

  return (
    <>
      <Stack.Screen
        options={{
          headerRight: () => (d && d.unread > 0 ? <Button small variant="ghost" label="Mark all read" onPress={() => markRead({ all: true })} /> : null),
        }}
      />
      <SectionList
        style={{ flex: 1, backgroundColor: colors.bg }}
        contentContainerStyle={{ paddingHorizontal: SIDE, paddingBottom: 64 }}
        contentInsetAdjustmentBehavior="automatic"
        sections={sections}
        keyExtractor={(n) => n.id}
        stickySectionHeadersEnabled={false}
        refreshControl={
          <RefreshControl
            tintColor={colors.muted}
            refreshing={inbox.refreshing}
            onRefresh={() => {
              setMore([]);
              setCursor(undefined);
              inbox.refresh();
            }}
          />
        }
        onEndReached={loadMore}
        onEndReachedThreshold={0.5}
        ListHeaderComponent={<LoadError error={inbox.error} updatedAt={inbox.updatedAt} />}
        ListEmptyComponent={!d ? <Skeleton lines={6} /> : <EmptyState title="You're all caught up." />}
        ListFooterComponent={loadingMore ? <ActivityIndicator color={colors.muted} style={{ marginTop: space.lg }} /> : undefined}
        renderSectionHeader={({ section }) => (
          <T v="label" accessibilityRole="header" style={{ marginTop: space.lg, marginBottom: 2 }}>
            {section.title}
          </T>
        )}
        renderItem={({ item: n, index }) => {
          const unread = !n.read_at && !readHere.has(n.id);
          return (
            <Swipeable
              friction={2}
              rightThreshold={40}
              onSwipeableWillOpen={() => haptic.select()}
              enabled={unread}
              renderRightActions={(_p, _t, s) => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Mark read"
                  onPress={() => {
                    markRead({ ids: [n.id] });
                    s.close();
                  }}
                  style={styles.swipeAction}
                >
                  <T v="row" color="#fff">Mark read</T>
                </Pressable>
              )}
            >
              <Row
                first={index === 0}
                icon={ICON_FOR(n.key)}
                dot={unread}
                right={<T v="small" muted style={{ fontSize: 15 }}>{ago(n.created_at)}</T>}
                title={n.title}
                subtitle={n.body}
                label={`${unread ? 'Unread. ' : ''}${n.title}. ${n.body}`}
                onPress={() => open(n)}
              />
            </Swipeable>
          );
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  swipeAction: { backgroundColor: colors.accent, justifyContent: 'center', paddingHorizontal: space.lg, borderRadius: 10, marginVertical: 4 },
});
