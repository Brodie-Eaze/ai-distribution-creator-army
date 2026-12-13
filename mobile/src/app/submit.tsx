import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { View } from 'react-native';
import { postLink } from '../components/post-link';
import { useReminders } from '../components/reminders';
import { ApiError, newIdempotencyKey } from '../lib/api';
import { useAction } from '../lib/hooks';
import { useSession } from '../lib/session';
import { Button, Chips, colors, haptic, Input, Screen, space, T, useToast } from '../ui';

type Detection = {
  platform: string | null;
  submittable: { campaign_id: string; title: string; accounts: { id: string; handle: string }[] }[];
};
const invalid = 'That link does not look like a post';

export default function Submit() {
  const params = useLocalSearchParams<{ campaign?: string; for?: string; kit?: string; url?: string }>();
  const { api } = useSession();
  const { submitted } = useReminders();
  const toast = useToast();
  const act = useAction();
  const [value, setValue] = useState(params.url ?? '');
  const [choices, setChoices] = useState<Detection>();
  const [target, setTarget] = useState<string>();
  const [account, setAccount] = useState<string>();
  const [error, setError] = useState('');
  const sending = useRef(false);
  const key = useRef(newIdempotencyKey());
  const selected = params.campaign ?? params.for ?? target;
  const candidates = choices?.submittable ?? [];
  const targets = candidates.map(c => ({ key: c.campaign_id, label: c.title }));
  const accounts = candidates.find(c => c.campaign_id === selected)?.accounts ?? [];

  const edit = (text: string) => {
    setValue(text);
    setError('');
    act.setError(null);
    setChoices(undefined);
    setTarget(undefined);
    setAccount(undefined);
    key.current = newIdempotencyKey();
  };

  async function send() {
    if (sending.current) return;
    const url = postLink(value);
    if (!url) { haptic.error(); setError(invalid); return; }
    sending.current = true;
    try {
      const done = await act.run(async () => {
        const d = choices ?? await api.post<Detection>('/campaigns/detect', { url });
        if (!d.platform) throw new ApiError(400, 'invalid', invalid);
        setChoices(d);
        const ids = d.submittable.map(c => c.campaign_id);
        const id = selected ?? (ids.length === 1 ? ids[0] : undefined);
        if (!ids.length || (id && !ids.includes(id))) throw new ApiError(409, 'locked', 'This post cannot be submitted here.');
        if (!id) return false;
        {
          const campaign = d.submittable.find(c => c.campaign_id === id)!;
          if (!campaign.accounts.length) throw new ApiError(400, 'account', 'Add your account for this platform first.');
          const accountId = account ?? (campaign.accounts.length === 1 ? campaign.accounts[0].id : null);
          if (!accountId) { setTarget(id); return false; }
          await api.post('/campaigns/' + id + '/submit', { account_id: accountId, url, posted_at: new Date().toISOString(), confirm: true }, key.current);
        }
        return true;
      });
      if (done) {
        if (params.kit) submitted(params.kit);
        haptic.success();
        if (router.canGoBack()) router.back(); else router.replace('/post');
        toast('Post added');
      }
    } finally { sending.current = false; }
  }

  return <Screen sheet edges={['bottom']}>
    <View style={{ gap: space.md, paddingTop: 0 }}>
      <T v="title" accessibilityRole="header">Submit post</T>
      <Input value={value} onChangeText={edit} onClear={() => edit('')} editable={!act.busy} placeholder="Paste the link to your post" accessibilityLabel="Post link" keyboardType="url" textContentType="URL" autoCapitalize="none" autoCorrect={false} error={error || act.error?.message} />
      {!params.campaign && !params.for && targets.length > 1 && <Chips label="Submit to" options={targets} value={target ?? null} onChange={id => { setTarget(id); setAccount(undefined); }} />}
      {accounts.length > 1 && <Chips label="Account" options={accounts.map(a => ({ key: a.id, label: '@' + a.handle }))} value={account ?? null} onChange={setAccount} />}
      {act.error?.code === 'account' && <Button label="Add an account" onPress={() => router.push('/me/accounts')} />}
      {params.campaign && <T v="small" color={colors.muted}>Sending confirms your post follows the campaign rules.</T>}
      <Button variant="primary" label="Submit" disabled={!value.trim()} busy={act.busy} onPress={send} />
    </View>
  </Screen>;
}
