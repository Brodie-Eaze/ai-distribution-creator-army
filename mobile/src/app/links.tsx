import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { GradButton } from '../components/glow';
import { PLATFORMS, platformLabel } from '../components/kit';
import { bareLink } from '../lib/format';
import { useAction, useApi } from '../lib/hooks';
import { useSession } from '../lib/session';
import type { Link, Links } from '../lib/types';
import { Button, Chips, choose, colors, EmptyState, Field, Icon, LoadError, Screen, shareText, Sheet, Skeleton, space, T, useCopy, useToast } from '../ui';

export default function LinksScreen() {
  const { api } = useSession();
  const toast = useToast();
  const copy = useCopy();
  const links = useApi<Links>('/links?range=30');
  const act = useAction();
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState('');
  const [source, setSource] = useState<string | null>(null);
  const d = links.data;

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

  const live = d?.items.filter((l) => !l.archived_at) ?? [];
  const archived = d?.items.filter((l) => l.archived_at) ?? [];
  // Tap a link for its actions, like Instagram's Links list. No hidden long-press.
  const actions = (url: string, l?: Link) => {
    const opts = l?.archived_at ? ['Restore'] : ['Copy link', 'Share', ...(l ? ['Archive'] : [])];
    choose(l?.label ?? 'Main link', opts, (i) => {
      const o = opts[i];
      if (o === 'Copy link') copy(url);
      else if (o === 'Share') shareText(url);
      else if (l) toggle(l);
    });
  };
  const item = (title: string, l: { url: string; clicks: number; registrations: number }, onPress: () => void, muted = false) => (
    <Pressable key={l.url} accessibilityRole="button" accessibilityLabel={title + ', link actions'} onPress={onPress} style={({ pressed }) => [styles.line, pressed && { opacity: 0.5 }]}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <T style={[styles.title, muted && { color: colors.muted }]} numberOfLines={1}>{title}</T>
        <T v="small" muted numberOfLines={1} ellipsizeMode="middle">{bareLink(l.url)}</T>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <T style={styles.num}>{l.registrations.toLocaleString('en-AU')}</T>
        <T v="caption" muted>{l.registrations === 1 ? 'sign-up' : 'sign-ups'}</T>
      </View>
      <Icon name="chevron.right" size={12} color={colors.faint} />
    </Pressable>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Screen transparent edges={[]} onRefresh={links.refresh} refreshing={links.refreshing}
        footer={d ? <GradButton label="Share your link" onPress={() => shareText(d.main.url)} /> : undefined}>
        <LoadError error={links.error} updatedAt={links.updatedAt} />
        {!d ? (
          <Skeleton lines={6} />
        ) : (
          <>
            <T v="small" muted style={{ marginBottom: 4 }}>Sign-ups in the last 30 days</T>
            {item('Main link', d.main, () => actions(d.main.url))}
            {live.map((l) => item(l.label, l, () => actions(l.url, l)))}
            <Pressable accessibilityRole="button" disabled={atCap} onPress={() => setOpen(true)} style={({ pressed }) => [styles.line, { opacity: atCap ? 0.4 : pressed ? 0.5 : 1 }]}>
              <T style={[styles.title, { flex: 1 }]}>Add link</T>
              <Icon name="plus" size={14} color={colors.ink} />
            </Pressable>
            {atCap && <T v="small" muted>{d.limit} links max. Archive one to add another.</T>}

            {archived.length > 0 && (
              <>
                <T v="small" muted style={{ marginTop: 28, marginBottom: 4 }}>Archived</T>
                {archived.map((l) => item(l.label, l, () => actions(l.url, l), true))}
              </>
            )}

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
    </View>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingVertical: 10 },
  title: { fontSize: 15, lineHeight: 20, fontWeight: '600', color: colors.ink },
  num: { fontSize: 15, lineHeight: 20, fontWeight: '600', color: colors.ink, fontVariant: ['tabular-nums'] },
});
