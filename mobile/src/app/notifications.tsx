import { router, Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, View, RefreshControl, SectionList, StyleSheet } from 'react-native';
import Swipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import { ActivityRow } from '../components/activity';
import { reminderRow, useReminders } from '../components/reminders';
import { routeFromUrl } from '../lib/deeplinks';
import { useApi } from '../lib/hooks';
import { setBadge } from '../lib/notifications';
import { useSession } from '../lib/session';
import type { KitItem, Notification } from '../lib/types';
import { Button, colors, EmptyState, haptic, LoadError, SIDE, Skeleton, space, T, useToast } from '../ui';

type Inbox = { unread: number; items: Notification[]; next_cursor: string | null };

function group(iso: string) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return new Date(iso) >= today ? 'Today' : 'Earlier';
}


export default function InboxScreen() {
  const { api } = useSession();
  const inbox = useApi<Inbox>('/notifications?limit=30');
  const [more, setMore] = useState<Notification[]>([]);
  const [cursor, setCursor] = useState<string | null | undefined>(undefined);
  const [loadingMore, setLoadingMore] = useState(false);
  const [readHere, setReadHere] = useState<Set<string>>(new Set());
  const reminders = useReminders();
  const toast = useToast();
  const kit = useApi<{ items: KitItem[] }>(reminders.due.length ? '/content/kit' : null);
  const localRows = reminders.due.map(r => reminderRow(r, kit.data?.items.find(k => k.id === r.post)?.title ?? 'Your copied post'));
  const d = inbox.data;
  const items = [...new Map([...localRows, ...(d?.items ?? []), ...more].map(n => [n.id, n])).values()].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const next = cursor === undefined ? d?.next_cursor : cursor;

  useEffect(() => {
    if (d) setBadge(d.unread);
  }, [d?.unread]); // eslint-disable-line react-hooks/exhaustive-deps

  const markRead = async (body: { ids: string[] } | { all: true }) => {
    if ('all' in body) reminders.read();
    if ('ids' in body && body.ids[0].startsWith('copy-')) {
      reminders.read(body.ids[0].slice(5));
      return;
    }
    try {
      const r = await api.post<{ unread: number }>('/notifications/read', body);
      const ids = 'ids' in body ? body.ids : items.map(n => n.id);
      setReadHere(s => new Set([...s, ...ids]));
      setBadge(r.unread);
      inbox.reload();
    } catch {
      toast('Could not mark as read. Try again.', false);
    }
  };

  const open = (n: Notification) => {
    if (!n.read_at) markRead({ ids: [n.id] });
    const route = /^(sale|sale_made|payout_sent)$/.test(n.key) ? '/earnings' : routeFromUrl(n.deep_link);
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
        ListHeaderComponent={<>
          <Stack.Screen options={{headerRight:()=>items.some(n=>!n.read_at && !readHere.has(n.id))?<Button small variant="ghost" label="Mark all read" onPress={()=>markRead({all:true})}/>:null}}/>
          <LoadError error={inbox.error} updatedAt={inbox.updatedAt} onRetry={inbox.reload} />
        </>}
        ListEmptyComponent={!d ? <Skeleton lines={6} /> : <EmptyState title="You're all caught up." />}
        ListFooterComponent={loadingMore ? <ActivityIndicator color={colors.muted} style={{ marginTop: space.lg }} /> : undefined}
        renderSectionHeader={({ section }) => (
          <T v="label" accessibilityRole="header" style={{ marginTop: space.lg, marginBottom: 4 }}>
            {section.title}
          </T>
        )}
        renderItem={({ item: n }) => {
          const unread = !n.read_at && !readHere.has(n.id);
          return (
            <Swipeable
              key={unread ? 'unread' : 'read'}
              containerStyle={{backgroundColor:colors.bg}}
              friction={2}
              rightThreshold={40}
              onSwipeableWillOpen={() => { haptic.select(); markRead({ ids: [n.id] }); }}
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
                  <T v="row" color={colors.white}>Mark read</T>
                </Pressable>
              )}
            >
              <View style={{ backgroundColor: colors.bg }}><ActivityRow n={{ ...n, read_at: unread ? null : n.read_at ?? new Date().toISOString() }} onPress={() => open(n)} /></View>
            </Swipeable>
          );
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  swipeAction: { backgroundColor: colors.secondary, justifyContent: 'center', paddingHorizontal: space.lg, borderRadius: 10, marginVertical: 4 },
});
