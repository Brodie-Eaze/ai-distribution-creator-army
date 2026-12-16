import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useAction, useApi } from '../lib/hooks';
import { useSession } from '../lib/session';
import type { Link, Links } from '../lib/types';
import { PillButton } from '../components/pill';
import { plural, shortLink } from '../lib/format';
import { Button, choose, colors, EmptyState, IconButton, LoadError, Screen, Section, Skeleton, space, T, useCopy, useToast } from '../ui';

export default function LinksScreen() {
  const { api } = useSession();
  const toast = useToast();
  const links = useApi<Links>('/links?range=30');
  const act = useAction();
  const d = links.data;
  const copy = useCopy();

  if (links.error?.code === 'locked')
    return (
      <Screen edges={[]}>
        <EmptyState
          title="Pass the rules check first."
          reason={links.error.message}
          action={<Button variant="primary" label="Take the rules check" onPress={() => router.push('/onboarding/rules')} />}
        />
      </Screen>
    );

  const toggle = async (l: Link) => {
    const r = await act.run(() => api.post<Link>(`/links/${l.id}/${l.archived_at ? 'restore' : 'archive'}`));
    if (r) {
      toast(l.archived_at ? 'Link restored' : 'Link archived');
      links.reload();
    } else toast(act.error?.message ?? 'Could not change the link');
  };
  const stats = (c: { clicks: number; registrations: number }) => `${plural(c.clicks, 'click', 'clicks')} · ${plural(c.registrations, 'sign-up', 'sign-ups')}`;
  const linkRow = (l: Link) => (
    <View key={l.id} style={styles.row}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <T v="row" numberOfLines={1} style={l.archived_at ? { color: colors.muted } : undefined}>{l.label}</T>
        <T v="small" muted numberOfLines={1}>{stats(l)}</T>
      </View>
      {!l.archived_at && <PillButton variant="glass" label="Copy" style={{ paddingHorizontal: 18 }} onPress={() => copy(l.url)} />}
      <IconButton
        name="ellipsis"
        label={`More for ${l.label}`}
        onPress={() => choose(l.label, [l.archived_at ? 'Restore' : 'Archive'], () => void toggle(l))}
      />
    </View>
  );

  return (
    <Screen edges={[]} onRefresh={links.refresh} refreshing={links.refreshing}>
      <LoadError error={links.error} updatedAt={links.updatedAt} />
      {!d ? (
        <Skeleton lines={6} />
      ) : (
        <>
          <View style={styles.main}>
            <T v="caption" muted>{d.main.label}</T>
            <T numberOfLines={1} ellipsizeMode="middle" style={styles.mainUrl}>{shortLink(d.main.url)}</T>
            <T v="small" muted>{stats(d.main)} · 30 days</T>
            <PillButton style={{ marginTop: space.lg }} label="Copy link" onPress={() => copy(d.main.url)} />
          </View>

          {d.items.some((l) => !l.archived_at) && <Section title="Other links">{d.items.filter((l) => !l.archived_at).map(linkRow)}</Section>}

          {d.items.some((l) => l.archived_at) && <Section title="Archived">{d.items.filter((l) => l.archived_at).map(linkRow)}</Section>}

        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  main: { paddingTop: space.sm, paddingBottom: space.xxl },
  mainUrl: { fontSize: 14, lineHeight: 20, marginTop: 4, marginBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 64, paddingVertical: 10 },
});
