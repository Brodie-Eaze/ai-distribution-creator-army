import * as Clipboard from 'expo-clipboard';
import { router, useLocalSearchParams } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { platformLabel } from '../../components/kit';
import { ApiError, newIdempotencyKey } from '../../lib/api';
import { ago, splitRate } from '../../lib/format';
import { useAction, useApi } from '../../lib/hooks';
import { useSession } from '../../lib/session';
import type { CampaignDetail } from '../../lib/types';
import { AppIcon, Badge, Banner, Button, Check, colors, Field, font, haptic, HeroCard, Input, LoadError, Markdown, money, Row, Screen, Section, Sheet, Skeleton, space, T, useToast } from '../../ui';

type Detect = { platform: string | null; submittable: { campaign_id: string; title: string; accounts: { id: string }[] }[] };
const JOINED = ['submit', 'add_account', 'post_cap'];
// Remembers that the creator confirmed the rules for a campaign, so later posts go straight to the link field.
const ackKey = (id: string) => `req_ack_${id}`;
const looksLikeUrl = (s: string) => /^https:\/\/\S+\.\S+\/\S+/.test(s.trim());

export default function Campaign() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { api } = useSession();
  const toast = useToast();
  const c = useApi<CampaignDetail>(`/campaigns/${id}`);
  const act = useAction();
  const [sheet, setSheet] = useState<'rules' | 'terms' | 'apply' | 'submit' | null>(null);
  const [agree, setAgree] = useState(false);
  const [pitch, setPitch] = useState('');
  const [url, setUrl] = useState('');
  const [urlError, setUrlError] = useState<string | null>(null);
  const [acked, setAcked] = useState(false);
  const key = useRef(newIdempotencyKey());
  const d = c.data;

  const term = (label: string) => d?.terms.find((t) => t.label.toLowerCase().startsWith(label))?.value;
  const [fig, unit] = splitRate(term('you earn') ?? '');
  const cap = term('minimum and maximum')?.match(/to\s+(\S+)$/)?.[1];
  const platforms = (term('platforms') ?? '').split(/,\s*/).filter(Boolean).map((p) => p.toLowerCase());
  const ends = term('submit window') ?? term('dates');

  const change = async (fn: () => Promise<CampaignDetail | true>, ok: string) => {
    const r = await act.run(fn);
    if (!r) return;
    if (r === true) await c.reload();
    else c.replace(r);
    setSheet(null);
    toast(ok);
  };

  const openSubmit = async () => {
    const ok = acked || (await SecureStore.getItemAsync(ackKey(id)).catch(() => null)) === '1';
    setAcked(ok);
    key.current = newIdempotencyKey();
    setUrlError(null);
    act.setError(null);
    setSheet(ok ? 'submit' : 'rules');
    if (ok && !url && (await Clipboard.hasUrlAsync().catch(() => false))) {
      const u = await Clipboard.getUrlAsync().catch(() => null);
      if (u && looksLikeUrl(u)) setUrl(u.trim());
    }
  };

  const onCta = () => {
    if (!d) return;
    switch (d.cta.kind) {
      case 'accept_terms':
        return setSheet('terms');
      case 'apply':
        return setSheet('apply');
      case 'join':
        return change(() => api.post<CampaignDetail>(`/campaigns/${id}/join`), 'Joined');
      case 'add_account':
        return router.push('/me/accounts');
      case 'submit':
        return openSubmit();
    }
  };

  const send = async () => {
    if (!looksLikeUrl(url)) {
      haptic.error();
      return setUrlError('That link does not look like a post');
    }
    const r = await act.run(async () => {
      const det = await api.post<Detect>('/campaigns/detect', { url: url.trim() });
      const mine = det.submittable.find((s) => s.campaign_id === id);
      if (!det.platform) throw new ApiError(400, 'invalid', 'That link does not look like a post', 'url');
      if (!mine?.accounts[0]) throw new ApiError(400, 'invalid', `Add your ${platformLabel(det.platform)} account first.`);
      return api.request(`/campaigns/${id}/submit`, {
        method: 'POST',
        body: { account_id: mine.accounts[0].id, url: url.trim(), posted_at: new Date().toISOString(), confirm: true },
        idempotencyKey: key.current,
      });
    });
    if (!r) return;
    haptic.success();
    setSheet(null);
    setUrl('');
    toast('Sent for review');
    c.reload();
  };

  return (
    <Screen
      edges={['bottom']}
      onRefresh={c.refresh}
      refreshing={c.refreshing}
      footer={
        d && (
          <View style={{ gap: 6 }}>
            <Button variant="primary" icon={d.cta.kind === 'submit' ? 'plus' : undefined} label={d.cta.label} disabled={!d.cta.enabled} busy={act.busy && !sheet} onPress={onCta} />
            {!!d.cta.reason && <T v="small" muted center>{d.cta.reason}</T>}
            {!!act.error && !sheet && <T v="small" color={colors.danger} center>{act.error.message}</T>}
          </View>
        )
      }
    >
      <LoadError error={c.error} updatedAt={c.updatedAt} onRetry={c.reload} />
      {!d ? (
        <Skeleton hero lines={5} />
      ) : (
        <>
          <T v="large" accessibilityRole="header">{d.title}</T>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10 }}>
            {JOINED.includes(d.cta.kind) && <Badge label="Joined" />}
            {!!ends && <T v="small" muted style={{ fontSize: 15 }}>{ends}</T>}
          </View>
          {!!d.declined_reason && <View style={{ marginTop: space.md }}><Banner text={d.declined_reason} tone="danger" /></View>}

          {!!fig && (
            <HeroCard style={{ marginTop: 20, padding: 20 }}>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap' }}>
                <Text maxFontSizeMultiplier={1.2} style={{ fontFamily: font.medium, fontSize: 48, lineHeight: 56, letterSpacing: -1.44, color: colors.ink, fontVariant: ['tabular-nums'] }}>{fig}</Text>
                <Text maxFontSizeMultiplier={1.2} style={{ marginLeft: 8, fontFamily: font.medium, fontSize: 16, color: colors.muted }}>{unit}</Text>
              </View>
              {!!cap && (
                <T muted style={{ marginTop: 6, fontSize: 16 }}>
                  Up to <T style={{ fontFamily: font.medium, fontSize: 16 }}>{cap}</T> a post.
                </T>
              )}
              {platforms.length > 0 && (
                <View style={{ flexDirection: 'row', gap: 8, marginTop: 18 }}>
                  {platforms.map((p) => (
                    <AppIcon key={p} platform={p} size={32} />
                  ))}
                </View>
              )}
            </HeroCard>
          )}

          <View style={{ marginTop: 8 }}>
            <Row first icon="info" title="Rules" onPress={() => setSheet('rules')} />
          </View>

          {d.posts.length > 0 && (
            <Section title="Your posts">
              {d.posts.map((p, i) => (
                <Row
                  key={p.id}
                  first={i === 0}
                  leading={<AppIcon platform={p.platform} size={28} />}
                  title={`${platformLabel(p.platform)} post`}
                  subtitle={p.status === 'pending' ? `Sent ${ago(p.submitted_at)} ago` : `${p.views.toLocaleString('en-AU')} views`}
                  right={
                    p.on_hold ? <Badge label="On hold" /> : p.status === 'pending' ? <Badge label="In review" /> : p.status === 'rejected' ? <Badge label="Needs a fix" tone="danger" /> : <T v="row" style={{ fontSize: 16, fontVariant: ['tabular-nums'] }}>+{money(p.earned).amount}</T>
                  }
                  onPress={() => router.push(`/posts/campaign/${p.id}`)}
                  chevron={false}
                />
              ))}
            </Section>
          )}

          <Sheet visible={sheet === 'rules'} title="Rules" onClose={() => setSheet(null)}>
            <Markdown text={d.brief_markdown.replace(/^##?\s.*\n+/, '')} />
            <View style={{ marginTop: space.lg }}>
              {d.terms.map((t, i) => (
                <Row key={t.label} first={i === 0} title={t.value} subtitle={t.label} />
              ))}
            </View>
            {d.cta.kind === 'submit' && !acked && (
              <Button
                style={{ marginTop: space.lg }}
                variant="primary"
                label="I follow these rules"
                onPress={() => {
                  SecureStore.setItemAsync(ackKey(id), '1').catch(() => {});
                  setAcked(true);
                  setSheet(null);
                  setTimeout(openSubmit, 350); // let the sheet close first
                }}
              />
            )}
            {d.can_leave && <Button style={{ marginTop: space.sm }} variant="ghost" label="Leave campaign" onPress={() => change(() => api.post<CampaignDetail>(`/campaigns/${id}/leave`), 'You left the campaign')} />}
          </Sheet>

          <Sheet visible={sheet === 'submit'} title="Add your post link" onClose={() => setSheet(null)}>
            <Input
              value={url}
              onChangeText={(v) => (setUrl(v), setUrlError(null))}
              onClear={() => setUrl('')}
              placeholder="Paste the link to your post"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              textContentType="URL"
              accessibilityLabel="Post link"
              error={urlError ?? act.error?.message}
            />
            <Button style={{ marginTop: 12 }} variant="primary" label="Send for review" disabled={!url.trim()} busy={act.busy} onPress={send} />
          </Sheet>

          <Sheet visible={sheet === 'terms'} title="Campaign terms" onClose={() => setSheet(null)}>
            <Markdown text={d.terms_doc.markdown.replace(/^#\s.*\n+/, '')} />
            <View style={{ marginTop: space.lg }}>
              <Check label="I accept these terms" value={agree} onChange={setAgree} />
            </View>
            {!!act.error && <T color={colors.danger}>{act.error.message}</T>}
            <Button
              style={{ marginTop: space.lg }}
              variant="primary"
              label="Accept terms"
              disabled={!agree}
              busy={act.busy}
              onPress={() => change(async () => (await api.post('/campaigns/terms', { version: d.terms_doc.version, confirm: true }), true as const), 'Terms accepted')}
            />
          </Sheet>

          <Sheet visible={sheet === 'apply'} title="Apply" onClose={() => setSheet(null)}>
            <Field label="Why you are a good fit" value={pitch} onChangeText={(v) => setPitch(v.slice(0, 1000))} multiline style={{ minHeight: 120, textAlignVertical: 'top' }} error={act.error?.message} />
            <Button style={{ marginTop: space.lg }} variant="primary" label="Apply" disabled={!pitch.trim()} busy={act.busy} onPress={() => change(() => api.post<CampaignDetail>(`/campaigns/${id}/apply`, { pitch: pitch.trim() }), 'Application sent')} />
          </Sheet>
        </>
      )}
    </Screen>
  );
}
