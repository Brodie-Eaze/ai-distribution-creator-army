import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { PLATFORMS, platformLabel } from '../components/kit';
import { useAction, useApi } from '../lib/hooks';
import { useSession } from '../lib/session';
import type { Link, Links } from '../lib/types';
import { PillButton } from '../components/pill';
import { shortLink } from '../lib/format';
import { Button, choose, Chips, colors, EmptyState, Field, IconButton, LoadError, Screen, Section, Sheet, Skeleton, space, T, useCopy, useToast } from '../ui';

export default function LinksScreen() {
  const { api } = useSession();
  const toast = useToast();
  const links = useApi<Links>('/links?range=30');
  const act = useAction();
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState('');
  const [source, setSource] = useState<string | null>(null);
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

  const atCap = !!d && d.active >= d.limit;
  const toggle = async (l: Link) => {
    const r = await act.run(() => api.post<Link>(`/links/${l.id}/${l.archived_at ? 'restore' : 'archive'}`));
    if (r) {
      toast(l.archived_at ? 'Link restored' : 'Link archived');
      links.reload();
    } else toast(act.error?.message ?? 'Could not change the link');
  };
  const create = async () => {
    const r = await act.run(() => api.post<Link>('/links', { label: label.trim(), source }));
    if (r) {
      setOpen(false);
      setLabel('');
      setSource(null);
      toast('Link made');
      links.reload();
    }
  };

  const stats = (c: { clicks: number; registrations: number }) => `${c.clicks.toLocaleString('en-AU')} clicks · ${c.registrations.toLocaleString('en-AU')} sign-ups`;
  const linkRow = (l: Link, i: number) => (
    <View key={l.id} style={[styles.row, i > 0 && styles.sep]}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <T v="row" numberOfLines={1} style={l.archived_at ? { color: colors.muted } : undefined}>{l.label}</T>
        <T v="small" muted numberOfLines={1}>{stats(l)}</T>
      </View>
      {!l.archived_at && <PillButton variant="glass" height={36} label="Copy" style={{ paddingHorizontal: 18 }} onPress={() => copy(l.url)} />}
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

          <Section title="Tracking links" action={<Button small variant="ghost" label="New link" disabled={atCap} onPress={() => setOpen(true)} />}>
            {atCap && <T v="small" muted>You can have {d.limit} active links. Archive a link before adding or restoring another.</T>}
            {d.items.filter((l) => !l.archived_at).length === 0 && <T muted style={{ paddingHorizontal: 16, paddingVertical: 14 }}>No tracking links yet.</T>}
            {d.items.filter((l) => !l.archived_at).map((l, i) => linkRow(l, i))}
          </Section>

          {d.items.some((l) => l.archived_at) && <Section title="Archived">{d.items.filter((l) => l.archived_at).map((l, i) => linkRow(l, i))}</Section>}

          <Sheet visible={open} title="New link" onClose={() => setOpen(false)}>
            <Chips
              label="Platform"
              options={PLATFORMS.map((p) => ({ key: p, label: platformLabel(p) }))}
              value={source}
              onChange={(p) => {
                setSource(p);
                if (!label) setLabel(platformLabel(p));
              }}
            />
            <Field label="Label" value={label} onChangeText={(v) => setLabel(v.slice(0, 60))} placeholder="Bio link" error={act.error?.message} />
            <Button style={{ marginTop: space.lg }} variant="primary" label="Make link" disabled={!source || !label.trim()} busy={act.busy} onPress={create} />
          </Sheet>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  main: { paddingTop: space.sm, paddingBottom: space.xxl },
  mainUrl: { fontSize: 24, lineHeight: 30, fontWeight: '600', letterSpacing: -0.4, marginTop: 4, marginBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 64, paddingLeft: 16, paddingRight: 6, paddingVertical: 10 },
  sep: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
});
