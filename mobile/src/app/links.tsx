import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { PLATFORMS, platformLabel } from '../components/kit';
import { useAction, useApi } from '../lib/hooks';
import { useSession } from '../lib/session';
import type { Link, Links } from '../lib/types';
import { Button, Chips, EmptyState, Field, LoadError, Row, Screen, Section, shareText, Sheet, Skeleton, space, T, useCopy, useToast } from '../ui';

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

  const linkRow = (l: Link) => (
    <Row key={l.id} title={l.label} subtitle={`${platformLabel(l.source)}. ${l.clicks} clicks, ${l.registrations} sign-ups in 30 days`}>
      <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.xs }}>
        {!l.archived_at && <Button small label="Share" onPress={() => shareText(l.url)} />}
        {!l.archived_at && <Button small label="Copy" onPress={() => copy(l.url, 'Link copied')} />}
        <Button small variant="ghost" label={l.archived_at ? 'Restore' : 'Archive'} disabled={!!l.archived_at && atCap} onPress={() => toggle(l)} />
      </View>
    </Row>
  );

  return (
    <Screen edges={[]} onRefresh={links.refresh} refreshing={links.refreshing}>
      <LoadError error={links.error} updatedAt={links.updatedAt} />
      {!d ? (
        <Skeleton lines={6} />
      ) : (
        <>
          <T v="label">{d.main.label}</T>
          <T selectable style={{ marginTop: space.xs }}>{d.main.url}</T>
          <T v="small" muted>{d.main.clicks} clicks, {d.main.registrations} sign-ups in 30 days</T>
          <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.md }}>
            <Button variant="primary" small label="Share" onPress={() => shareText(d.main.url)} />
            <Button small label="Copy" onPress={() => copy(d.main.url, 'Link copied')} />
          </View>

          <Section title="Tracking links" action={<Button small variant="ghost" label="New link" disabled={atCap} onPress={() => setOpen(true)} />}>
            {atCap && <T v="small" muted>You can have {d.limit} active links. Archive a link before adding or restoring another.</T>}
            {d.items.filter((l) => !l.archived_at).length === 0 && <T muted>Make a link for each platform you post on.</T>}
            {d.items.filter((l) => !l.archived_at).map(linkRow)}
          </Section>

          {d.items.some((l) => l.archived_at) && <Section title="Archived">{d.items.filter((l) => l.archived_at).map(linkRow)}</Section>}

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
