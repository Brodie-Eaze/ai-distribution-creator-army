import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { PLATFORMS, platformLabel } from '../components/kit';
import { newIdempotencyKey } from '../lib/api';
import { routeFromUrl } from '../lib/deeplinks';
import { useAction } from '../lib/hooks';
import { useSession } from '../lib/session';
import { Button, Check, Chips, colors, Field, Screen, Section, space, T, useToast } from '../ui';

type Detect = {
  platform: string | null;
  submittable: { campaign_id: string; title: string; accounts: { id: string; handle: string; verified: boolean }[] }[];
  review_open: boolean;
};

const REVIEW = 'review';

// Remembers that the creator ticked "I've read the requirements" for a campaign, so later posts start ticked.
// Not a secret; SecureStore is just the store this app already has. Campaign ids match [A-Za-z0-9_-].
const ackKey = (campaignId: string) => `req_ack_${campaignId}`;

type When = 'now' | 'today' | 'yesterday';
const WHEN: { key: When; label: string }[] = [
  { key: 'now', label: 'Just now' },
  { key: 'today', label: 'Earlier today' },
  { key: 'yesterday', label: 'Yesterday' },
];
// shortcut: "Earlier today" is halfway between midnight and now, "Yesterday" is 24 hours ago. Add a time picker if the team needs exact times.
function postedAtFor(when: When, now = new Date()): Date {
  if (when === 'now') return now;
  if (when === 'yesterday') return new Date(now.getTime() - 86400_000);
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  return new Date((midnight.getTime() + now.getTime()) / 2);
}
const looksLikeUrl = (s: string) => /^https:\/\/\S+\.\S+/.test(s.trim());

export default function Submit() {
  const params = useLocalSearchParams<{ campaign?: string; for?: string; url?: string }>();
  const { api } = useSession();
  const toast = useToast();
  const [url, setUrl] = useState(params.url ?? '');
  const [detect, setDetect] = useState<Detect | null>(null);
  const [target, setTarget] = useState<string | null>(null);
  const [account, setAccount] = useState<string | null>(null);
  const [platform, setPlatform] = useState<string | null>(null);
  const [when, setWhen] = useState<When>('now');
  const [confirm, setConfirm] = useState(false);
  const [copied, setCopied] = useState(false);
  const look = useAction();
  const send = useAction();
  const key = useRef(newIdempotencyKey());

  // Offer the copied link without reading it: hasUrlAsync does not trigger the iOS paste prompt.
  useEffect(() => {
    if (!url) Clipboard.hasUrlAsync().then(setCopied).catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!looksLikeUrl(url)) {
      setDetect(null);
      return;
    }
    const t = setTimeout(async () => {
      const d = await look.run(() => api.post<Detect>('/campaigns/detect', { url: url.trim() }));
      if (!d) return;
      setDetect(d);
      setPlatform(d.platform);
      const want = params.for === REVIEW ? REVIEW : params.campaign;
      const ids = [...d.submittable.map((s) => s.campaign_id), ...(d.review_open ? [REVIEW] : [])];
      setTarget(want && ids.includes(want) ? want : ids[0] ?? null);
    }, 400);
    return () => clearTimeout(t);
  }, [url]); // eslint-disable-line react-hooks/exhaustive-deps

  const campaign = detect?.submittable.find((s) => s.campaign_id === target);
  useEffect(() => {
    setAccount(campaign?.accounts[0]?.id ?? null);
    setConfirm(false);
    if (campaign) SecureStore.getItemAsync(ackKey(campaign.campaign_id)).then((v) => setConfirm(v === '1')).catch(() => {});
  }, [campaign?.campaign_id]); // eslint-disable-line react-hooks/exhaustive-deps

  const targets = detect
    ? [...detect.submittable.map((s) => ({ key: s.campaign_id, label: s.title })), ...(detect.review_open ? [{ key: REVIEW, label: 'First three posts review' }] : [])]
    : [];
  const postedAt = postedAtFor(when);
  const ready = looksLikeUrl(url) && !!target && (target === REVIEW ? !!platform : !!account && confirm);

  const submit = async () => {
    const r = await send.run(() =>
      target === REVIEW
        ? api.request<{ id: string }>('/review-posts', { method: 'POST', body: { url: url.trim(), platform }, idempotencyKey: key.current }).then((x) => `/posts/review/${x.id}`)
        : api
            .request<{ deep_link: string }>(`/campaigns/${target}/submit`, {
              method: 'POST',
              body: { account_id: account, url: url.trim(), posted_at: postedAt.toISOString(), confirm: true },
              idempotencyKey: key.current,
            })
            .then((x) => routeFromUrl(x.deep_link) ?? '/post'),
    );
    if (!r) return;
    if (campaign) SecureStore.setItemAsync(ackKey(campaign.campaign_id), '1').catch(() => {});
    key.current = newIdempotencyKey();
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    toast('Sent for review. You will get a notification when the team decides.');
    router.replace(r as never);
  };

  return (
    <Screen
      edges={['bottom']}
      footer={
        <>
          {!!send.error && <T color={colors.danger} style={{ marginBottom: space.sm }} accessibilityLiveRegion="polite">{send.error.message}</T>}
          <Button variant="primary" label="Submit post" disabled={!ready} busy={send.busy} onPress={submit} />
        </>
      }
    >
      <Field
        label="Post link"
        value={url}
        onChangeText={setUrl}
        placeholder="https://"
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        textContentType="URL"
        error={look.error?.field === 'url' || (url && !looksLikeUrl(url)) ? look.error?.message ?? 'Paste the full https link to your post.' : look.error?.message}
      />
      {copied && !url && <T v="small" muted style={{ marginTop: space.sm }}>You have a link copied.</T>}
      {copied && !url && !Clipboard.isPasteButtonAvailable && (
        <Button
          style={{ alignSelf: 'flex-start', marginTop: space.sm }}
          variant="primary"
          small
          label="Use copied link"
          onPress={() => Clipboard.getUrlAsync().then((u) => u && setUrl(u.trim())).catch(() => {})}
        />
      )}
      {Clipboard.isPasteButtonAvailable && !url && (
        <View style={{ marginTop: space.sm, height: 44 }}>
          <Clipboard.ClipboardPasteButton
            style={{ width: 140, height: 44 }}
            acceptedContentTypes={['plain-text', 'url']}
            displayMode="iconAndLabel"
            onPress={(d) => {
              if (d.type === 'text' && d.text) setUrl(d.text.trim());
            }}
          />
        </View>
      )}

      {detect && (
        <>
          <Section title="What is this post for?">
            {targets.length === 0 ? (
              <T muted>Nothing can take this post right now. Join a campaign on the board first.</T>
            ) : targets.length === 1 ? (
              <T>{targets[0].label}</T>
            ) : (
              <Chips label="What is this post for" options={targets} value={target} onChange={setTarget} />
            )}
          </Section>

          {target === REVIEW && (
            <Section title="Platform">
              <T v="small" muted>{detect.platform ? `This looks like ${platformLabel(detect.platform)}. Change it if not.` : 'Pick where you posted it.'}</T>
              <Chips label="Platform" options={PLATFORMS.map((p) => ({ key: p, label: platformLabel(p) }))} value={platform} onChange={setPlatform} />
            </Section>
          )}

          {campaign && (
            <>
              <Section title="Account">
                {campaign.accounts.length === 0 ? (
                  <>
                    <T muted>Add the account you posted from first.</T>
                    <Button style={{ alignSelf: 'flex-start', marginTop: space.sm }} small label="Add an account" onPress={() => router.push('/me/accounts')} />
                  </>
                ) : campaign.accounts.length === 1 ? (
                  <T>@{campaign.accounts[0].handle}{campaign.accounts[0].verified ? '' : '. Not verified'}</T>
                ) : (
                  <Chips
                    label="Account"
                    options={campaign.accounts.map((a) => ({ key: a.id, label: `@${a.handle}${a.verified ? '' : '. Not verified'}` }))}
                    value={account}
                    onChange={setAccount}
                  />
                )}
              </Section>
              <Section title="When you posted it">
                <Chips label="When you posted it" options={WHEN} value={when} onChange={setWhen} />
              </Section>
              <Section>
                <Check label="I've read the requirements and my post follows them" value={confirm} onChange={setConfirm} />
              </Section>
            </>
          )}
        </>
      )}

    </Screen>
  );
}
