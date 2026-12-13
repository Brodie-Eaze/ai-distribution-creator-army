import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, SectionList, View } from 'react-native';
import { ActivityRow, type Folded } from '../components/activity';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { Text } from '@/components/ui/text';
import { cn } from '../lib/utils';
import { routeFromUrl } from '../lib/deeplinks';
import { useApi } from '../lib/hooks';
import { setBadge } from '../lib/notifications';
import { useSession } from '../lib/session';
import type { Notification } from '../lib/types';
import { colors, LoadError, SIDE, Skeleton, space, useToast } from '../ui';

type Inbox = { unread: number; items: Notification[]; next_cursor: string | null };

function group(iso: string) {
  const day = new Date();
  day.setHours(0, 0, 0, 0);
  const t = new Date(iso).getTime();
  return t >= day.getTime() ? 'Today' : t >= day.getTime() - 6 * 864e5 ? 'This week' : 'Earlier';
}

// Repeats in a row fold into one line: three sign-ups read as "3 new sign-ups".
const FOLDS = new Set(['registration', 'content']);
export function fold(list: Notification[]): Folded[] {
  const out: Folded[] = [];
  for (const n of list) {
    const last = out[out.length - 1];
    if (last && FOLDS.has(n.key) && last.key === n.key) last.count += 1;
    else out.push({ ...n, count: 1 });
  }
  return out;
}

const FILTERS = [
  { label: 'All', keep: () => true },
  { label: 'Sign-ups', keep: (k: string) => k === 'registration' },
  { label: 'Sales', keep: (k: string) => /^(sale|sale_made|payout_sent)$/.test(k) },
  { label: 'Updates', keep: (k: string) => !/^(registration|sale|sale_made|payout_sent)$/.test(k) },
];

export default function InboxScreen() {
  const { api } = useSession();
  const inbox = useApi<Inbox>('/notifications?limit=30');
  const [more, setMore] = useState<Notification[]>([]);
  const [cursor, setCursor] = useState<string | null | undefined>(undefined);
  const [loadingMore, setLoadingMore] = useState(false);
  const toast = useToast();
  const [filter, setFilter] = useState(0);
  const d = inbox.data;
  const items = [...new Map([...(d?.items ?? []), ...more].map(n => [n.id, n])).values()].sort((a, b) => b.created_at.localeCompare(a.created_at));
  // What was unread when the screen opened keeps its dot after everything is marked read.
  const loaded = !!d;
  const unread = useMemo(() => new Set((d?.items ?? []).filter((n) => !n.read_at).map((n) => n.id)), [loaded]); // eslint-disable-line react-hooks/exhaustive-deps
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
    .map((title) => ({ title, data: fold(items.filter((n) => group(n.created_at) === title && FILTERS[filter].keep(n.key))) }))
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
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2 pt-1" className="-mx-4 px-4">
            {FILTERS.map((f, i) => (
              <Button key={f.label} size="sm" variant={i === filter ? 'default' : 'secondary'} className="rounded-full px-4" onPress={() => setFilter(i)} accessibilityState={{ selected: i === filter }}>
                <Text>{f.label}</Text>
              </Button>
            ))}
          </ScrollView>
        </>}
        ListEmptyComponent={!d ? <Skeleton lines={6} /> : <Text className="mt-16 text-center text-muted-foreground">Nothing here yet</Text>}
        ListFooterComponent={loadingMore ? <ActivityIndicator color={colors.muted} style={{ marginTop: space.lg }} /> : undefined}
        renderSectionHeader={({ section }) => (
          <Text role="heading" className="mb-2 mt-6 text-sm font-semibold text-muted-foreground">{section.title}</Text>
        )}
        renderItem={({ item: n, index, section }) => (
          <View className={cn('overflow-hidden bg-card', index === 0 && 'rounded-t-2xl', index === section.data.length - 1 && 'rounded-b-2xl')}>
            {index > 0 && <Separator className="ml-[68px]" />}
            <ActivityRow n={n} unread={unread.has(n.id)} onPress={() => open(n)} />
          </View>
        )}
      />
    </>
  );
}

