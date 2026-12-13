import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, RefreshControl, SectionList } from 'react-native';
import { ActivityRow } from '../components/activity';
import { routeFromUrl } from '../lib/deeplinks';
import { useApi } from '../lib/hooks';
import { setBadge } from '../lib/notifications';
import { useSession } from '../lib/session';
import type { Notification } from '../lib/types';
import { colors, EmptyState, LoadError, SIDE, Skeleton, space, T, useToast } from '../ui';

type Inbox = { unread: number; items: Notification[]; next_cursor: string | null };

function group(iso: string) {
  const day = new Date();
  day.setHours(0, 0, 0, 0);
  const t = new Date(iso).getTime();
  return t >= day.getTime() ? 'Today' : t >= day.getTime() - 6 * 864e5 ? 'This week' : 'Earlier';
}

// Instagram folds repeats: three sign-ups in a row become one line.
const FOLD: Record<string, (n: number) => string> = {
  registration: (n) => `${n} people signed up through your link.`,
  content: (n) => `${n} new creatives are ready to post.`,
};
export type Folded = Notification & { count: number };
export function fold(list: Notification[]): Folded[] {
  const out: Folded[] = [];
  for (const n of list) {
    const last = out[out.length - 1];
    if (last && FOLD[n.key] && last.key === n.key) {
      last.count += 1;
      last.body = FOLD[n.key](last.count);
    } else out.push({ ...n, count: 1 });
  }
  return out;
}

export default function InboxScreen() {
  const { api } = useSession();
  const inbox = useApi<Inbox>('/notifications?limit=30');
  const [more, setMore] = useState<Notification[]>([]);
  const [cursor, setCursor] = useState<string | null | undefined>(undefined);
  const [loadingMore, setLoadingMore] = useState(false);
  const toast = useToast();
  const d = inbox.data;
  const items = [...new Map([...(d?.items ?? []), ...more].map(n => [n.id, n])).values()].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const next = cursor === undefined ? d?.next_cursor : cursor;

  const markRead = async (body: { ids: string[] } | { all: true }) => {
    try {
      const r = await api.post<{ unread: number }>('/notifications/read', body);
      setBadge(r.unread);
      inbox.reload();
    } catch {
      toast('Could not mark as read. Try again.', false);
    }
  };

  useEffect(() => {
    if (d?.unread) markRead({ all: true });
  }, [!!d]); // eslint-disable-line react-hooks/exhaustive-deps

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

  const sections = ['Today', 'This week', 'Earlier']
    .map((title) => ({ title, data: fold(items.filter((n) => group(n.created_at) === title)) }))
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
          <LoadError error={inbox.error} updatedAt={inbox.updatedAt} onRetry={inbox.reload} />
        </>}
        ListEmptyComponent={!d ? <Skeleton lines={6} /> : <EmptyState title="You're all caught up." />}
        ListFooterComponent={loadingMore ? <ActivityIndicator color={colors.muted} style={{ marginTop: space.lg }} /> : undefined}
        renderSectionHeader={({ section }) => (
          <T accessibilityRole="header" style={{ fontSize: 17, fontWeight: '700', marginTop: space.lg, marginBottom: 6 }}>
            {section.title}
          </T>
        )}
        renderItem={({ item: n }) => <ActivityRow n={n} onPress={() => open(n)} />}
      />
    </>
  );
}

