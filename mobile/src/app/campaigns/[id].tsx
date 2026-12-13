import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Eyebrow, GlowCard } from '../../components/glow';
import { platformLabel } from '../../components/kit';
import { ago } from '../../lib/format';
import { useAction, useApi } from '../../lib/hooks';
import { useSession } from '../../lib/session';
import type { CampaignDetail } from '../../lib/types';
import { Badge, Banner, Button, Check, colors, Field, LoadError, Markdown, money, Row, Screen, Section, Sheet, Skeleton, space, T, useToast } from '../../ui';

const JOINED = ['submit', 'add_account', 'post_cap'];
export default function Campaign() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { api } = useSession();
  const toast = useToast();
  const c = useApi<CampaignDetail>(`/campaigns/${id}`);
  const act = useAction();
  const [sheet, setSheet] = useState<'terms' | 'apply' | null>(null);
  const [agree, setAgree] = useState(false);
  const [pitch, setPitch] = useState('');
  const d = c.data;

  const term = (label: string) => d?.terms.find((t) => t.label.toLowerCase().startsWith(label))?.value;
  const commission = term('you earn');
  const cap = term('minimum and maximum')?.match(/to\s+(\S+)$/)?.[1];
  const platforms = (term('platforms') ?? '').split(/,\s*/).filter(Boolean).map((p) => p.toLowerCase());
  const ends = (term('submit window') ?? term('dates'))?.replace(/^Until /i, 'Ends ');

  const change = async (fn: () => Promise<CampaignDetail | true>, ok: string) => {
    const r = await act.run(fn);
    if (!r) return;
    if (r === true) await c.reload();
    else c.replace(r);
    setSheet(null);
    toast(ok);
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
        return router.push({ pathname: '/submit', params: { campaign: id } });
    }
  };

  return (
    <Screen
      title={d?.title ?? 'Campaign'}
      edges={['bottom']}
      onRefresh={c.refresh}
      refreshing={c.refreshing}
      footer={
        d && (
          <View style={{ gap: 6 }}>
            <Button variant="primary" icon={d.cta.kind === 'submit' ? 'plus' : undefined} label={d.cta.label} disabled={!d.cta.enabled} offline={c.error?.status === 0} busy={act.busy && !sheet} onPress={onCta} />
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
          <GlowCard style={{ marginBottom: 18 }}>
            <Eyebrow>{JOINED.includes(d.cta.kind) ? 'Joined' : 'Commission'}</Eyebrow>
            {!!commission && !/%/.test(commission) ? (
              <>
                <T style={styles.figure} numberOfLines={1} adjustsFontSizeToFit>{commission.split(' ')[0]}</T>
                <T v="sub" muted>{commission.split(' ').slice(1).join(' ')}</T>
              </>
            ) : (
              <T style={[styles.figure, { fontSize: 32, lineHeight: 40 }]} numberOfLines={2}>{d.title}</T>
            )}
            {(!!cap && !/%/.test(cap)) || !!ends ? (
              <View style={styles.stats}>
                {!!cap && !/%/.test(cap) && (
                  <View>
                    <T style={styles.stat}>{cap}</T>
                    <T v="caption" muted>max per post</T>
                  </View>
                )}
                {!!ends && (
                  <View>
                    <T style={styles.stat}>{ends.replace(/^Ends /i, '')}</T>
                    <T v="caption" muted>{/^Ends /i.test(ends) ? 'last day' : 'dates'}</T>
                  </View>
                )}
              </View>
            ) : null}
          </GlowCard>
          <Section>
            {!!platforms.length && <Row first title="Platforms" right={<T v="sub" muted>{platforms.map(platformLabel).join(', ')}</T>} />}
            <Row first={!platforms.length} title="Rules" onPress={() => router.push({ pathname: '/campaign-rules', params: { id } })} />
          </Section>
          {!!d.declined_reason && <Banner text={d.declined_reason} tone="danger"/>}
          {d.posts.length > 0 && (
            <Section title="Your posts">
              {d.posts.map((p, i) => (
                <Row
                  key={p.id}
                  first={i === 0}
                  title={p.platform === 'instagram' ? 'Instagram post' : p.platform === 'tiktok' ? 'TikTok clip' : platformLabel(p.platform) + ' post'}
                  subtitle={p.status === 'pending' ? `Sent ${ago(p.submitted_at)} ago` : `${p.views.toLocaleString('en-AU')} views`}
                  right={
                    p.on_hold ? <Badge label="On hold" /> : p.status === 'pending' ? <Badge label="Waiting on account" /> : p.status === 'rejected' ? <Badge label="Removed" tone="danger" /> : <T style={styles.earned}>+{money(p.earned).amount}</T>
                  }
                  onPress={() => router.push(`/posts/campaign/${p.id}`)}
                  chevron={false}
                />
              ))}
            </Section>
          )}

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

const styles = StyleSheet.create({
  figure: { fontSize: 56, lineHeight: 64, fontWeight: '200', letterSpacing: -2, color: colors.ink, fontVariant: ['tabular-nums'], marginTop: 8 },
  stats: { flexDirection: 'row', gap: 32, marginTop: 20 },
  stat: { fontSize: 24, lineHeight: 30, fontWeight: '200', letterSpacing: -0.5, color: colors.ink, fontVariant: ['tabular-nums'] },
  earned: { fontSize: 22, lineHeight: 26, fontWeight: '300', color: colors.ink, fontVariant: ['tabular-nums'] },
});
