import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Eyebrow, GlowCard, GradButton } from '../components/glow';
import { PLATFORMS, platformLabel } from '../components/kit';
import { bareLink } from '../lib/format';
import { useAction, useApi } from '../lib/hooks';
import { useSession } from '../lib/session';
import type { Link, Links } from '../lib/types';
import { Button, Chips, colors, EmptyState, Field, IconButton, LoadError, Screen, shareText, Sheet, Skeleton, space, T, useCopy, useToast } from '../ui';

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
  const linkLine = (l: Link, i: number) => (
    <View key={l.id} style={[styles.line, !!i && styles.rule]}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <T v="callout" numberOfLines={1}>{l.label}</T>
        <T v="small" muted numberOfLines={1} ellipsizeMode="middle">{platformLabel(l.source)} · {bareLink(l.url)}</T>
        <T v="caption" muted style={{ marginTop: 4 }}>{l.registrations} sign-ups</T>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <T style={styles.num}>{l.clicks}</T>
        <T v="caption" muted>clicks</T>
      </View>
      {l.archived_at ? (
        <Pressable accessibilityRole="button" disabled={atCap} onPress={() => toggle(l)} style={{ opacity: atCap ? 0.4 : 1, paddingLeft: 8 }}>
          <T v="small">Restore</T>
        </Pressable>
      ) : (
        <IconButton name="doc.on.doc" label="Copy link" onPress={() => copy(l.url)} />
      )}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Screen transparent edges={[]} onRefresh={links.refresh} refreshing={links.refreshing}>
        <LoadError error={links.error} updatedAt={links.updatedAt} />
        {!d ? (
          <Skeleton hero lines={6} />
        ) : (
          <>
            <GlowCard style={{ marginBottom: 26 }}>
              <Eyebrow>{d.main.label}</Eyebrow>
              <T style={styles.url} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{bareLink(d.main.url)}</T>
              <View style={styles.stats}>
                <View>
                  <T style={styles.big}>{d.main.clicks}</T>
                  <T v="caption" muted>clicks</T>
                </View>
                <View>
                  <T style={styles.big}>{d.main.registrations}</T>
                  <T v="caption" muted>sign-ups</T>
                </View>
                <T v="caption" muted style={{ alignSelf: 'flex-end', marginLeft: 'auto' }}>30 days</T>
              </View>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}><GradButton label="Copy link" onPress={() => copy(d.main.url)} /></View>
                <Pressable accessibilityRole="button" onPress={() => shareText(d.main.url)} style={({ pressed }) => [styles.ghost, pressed && { opacity: 0.6 }]}>
                  <T style={{ fontWeight: '600' }}>Share</T>
                </Pressable>
              </View>
            </GlowCard>

            <View style={styles.head}>
              <Eyebrow>Tracking links</Eyebrow>
              <Pressable accessibilityRole="button" disabled={atCap} onPress={() => setOpen(true)} style={{ opacity: atCap ? 0.4 : 1 }}>
                <T v="sub" style={{ fontWeight: '600' }}>New link</T>
              </Pressable>
            </View>
            {atCap && <T v="small" muted style={{ marginBottom: 6 }}>{d.limit} links max. Archive one to add another.</T>}
            {live.length === 0 ? (
              <T muted style={{ paddingVertical: 14 }}>Make a link for each platform you post on.</T>
            ) : (
              live.map((l, i) => (
                <Pressable key={l.id} onLongPress={() => toggle(l)} accessibilityHint="Hold to archive">
                  {linkLine(l, i)}
                </Pressable>
              ))
            )}

            {archived.length > 0 && (
              <View style={{ marginTop: 26 }}>
                <Eyebrow>Archived</Eyebrow>
                {archived.map(linkLine)}
              </View>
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
  url: { fontSize: 24, lineHeight: 30, fontWeight: '300', letterSpacing: -0.4, color: colors.ink, marginTop: 10 },
  stats: { flexDirection: 'row', gap: 28, marginTop: 18, marginBottom: 20 },
  big: { fontSize: 30, lineHeight: 34, fontWeight: '200', letterSpacing: -1, color: colors.ink, fontVariant: ['tabular-nums'] },
  ghost: { height: 52, paddingHorizontal: 22, borderRadius: 26, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.35)' },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14 },
  rule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  num: { fontSize: 24, lineHeight: 28, fontWeight: '200', color: colors.ink, fontVariant: ['tabular-nums'] },
});
