import { useState } from 'react';
import { PLATFORMS, platformLabel } from '../../components/kit';
import { useAction, useApi } from '../../lib/hooks';
import { useSession } from '../../lib/session';
import type { Account } from '../../lib/types';
import { Badge, Button, Chips, EmptyState, Field, LoadError, Row, Screen, Section, Sheet, Skeleton, space, T, useToast } from '../../ui';

export default function Accounts() {
  const { api } = useSession();
  const toast = useToast();
  const list = useApi<{ items: Account[]; platforms: string[] }>('/accounts');
  const act = useAction();
  const [open, setOpen] = useState(false);
  const [platform, setPlatform] = useState<string | null>(null);
  const [handle, setHandle] = useState('');
  const d = list.data;

  const add = async () => {
    const r = await act.run(() => api.post<Account>('/accounts', { platform, handle: handle.trim() }));
    if (r) {
      setOpen(false);
      setHandle('');
      toast('Account added');
      list.reload();
    }
  };
  const remove = async (a: Account) => {
    const r = await act.run(async () => (await api.del(`/accounts/${a.id}`), true));
    if (r) {
      toast('Account removed');
      list.reload();
    } else toast(act.error?.message ?? 'Could not remove');
  };

  return (
    <Screen edges={[]} onRefresh={list.refresh} refreshing={list.refreshing}>
      <LoadError error={list.error} updatedAt={list.updatedAt} />
      {!d ? (
        <Skeleton lines={4} />
      ) : (
        <>
          {d.items.length === 0 && <EmptyState title="No accounts yet." reason="Add the accounts you post from." />}
          {d.items.map((a) => (
            <Row key={a.id} title={`@${a.handle}`} subtitle={platformLabel(a.platform)} right={<Badge label={a.verified ? 'Verified' : 'Not verified'} tone={a.verified ? 'accent' : 'neutral'} />}>
              {!a.used && <Button style={{ alignSelf: 'flex-start', marginTop: space.xs }} small variant="ghost" label="Remove" onPress={() => remove(a)} />}
            </Row>
          ))}
          <T v="small" muted style={{ marginTop: space.md }}>The team checks each handle before your first post is approved.</T>
          <Section>
            <Button variant="primary" label="Add an account" onPress={() => setOpen(true)} />
          </Section>
          <Sheet visible={open} title="Add an account" onClose={() => setOpen(false)}>
            <Chips label="Platform" options={(d.platforms.length ? d.platforms : PLATFORMS).map((p) => ({ key: p, label: platformLabel(p) }))} value={platform} onChange={setPlatform} />
            <Field label="Handle" value={handle} onChangeText={setHandle} autoCapitalize="none" autoCorrect={false} placeholder="@yourname" error={act.error?.message} />
            <Button style={{ marginTop: space.lg }} variant="primary" label="Add account" disabled={!platform || !handle.trim()} busy={act.busy} onPress={add} />
          </Sheet>
        </>
      )}
    </Screen>
  );
}
