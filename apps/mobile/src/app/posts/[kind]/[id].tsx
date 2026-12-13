import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { platformLabel } from '../../../components/kit';
import { useAction, useApi } from '../../../lib/hooks';
import { useSession } from '../../../lib/session';
import type { PostDetail, PostRow } from '../../../lib/types';
import { Badge, Button, ContentMenu, colors, Field, LoadError, Row, Screen, Section, Skeleton, space, T, toneFor, useToast } from '../../../ui';

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

function ReviewPost({ id }: { id: string }) {
  const p = useApi<PostRow>(`/posts/review/${id}`);
  const d = p.data;
  return (
    <Screen edges={[]} onRefresh={p.refresh} refreshing={p.refreshing}>
      <LoadError error={p.error} updatedAt={p.updatedAt} />
      {!d ? (
        <Skeleton lines={5} />
      ) : (
        <>
          <T v="title">First three posts review</T>
          <View style={{ marginTop: space.md }}>
            <Badge label={d.status[0].toUpperCase() + d.status.slice(1)} tone={toneFor(d.status)} />
          </View>
          <Section style={{marginTop:12}}><Row first title="Platform" subtitle={platformLabel(d.platform)} />
          <Row title="Submitted" subtitle={when(d.submitted_at)} />
          {!!d.reason && <Row title="Why" subtitle={d.reason} />}
          {!!d.note && <Row title="Note from the team" subtitle={d.note} />}</Section>
          <ContentMenu href={d.url} text={d.url} label="Open the post"><T color={colors.accent} style={{paddingVertical:12}}>Open the post</T></ContentMenu>
        </>
      )}
    </Screen>
  );
}

function CampaignPost({ id }: { id: string }) {
  const { api } = useSession();
  const toast = useToast();
  const p = useApi<PostDetail>(`/posts/campaign/${id}`);
  const act = useAction();
  const [views, setViews] = useState('');
  const [shot, setShot] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const d = p.data;

  // PHPicker on iOS: one chosen image, no photo library permission prompt.
  const pick = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8, allowsMultipleSelection: false });
    if (!r.canceled) setShot(r.assets[0]);
  };

  const report = async () => {
    const form = new FormData();
    form.append('views', String(parseInt(views, 10)));
    if (shot) form.append('screenshot', { uri: shot.uri, name: shot.fileName ?? 'screenshot.jpg', type: shot.mimeType ?? 'image/jpeg' } as unknown as Blob);
    const r = await act.run(() => api.request<PostDetail>(`/posts/campaign/${id}/views`, { method: 'POST', form }));
    if (r) {
      p.replace(r);
      setViews('');
      setShot(null);
      toast('Views sent to the team');
    }
  };

  return (
    <Screen edges={[]} onRefresh={p.refresh} refreshing={p.refreshing}>
      <LoadError error={p.error} updatedAt={p.updatedAt} />
      {!d ? (
        <Skeleton hero lines={6} />
      ) : (
        <>
          <T v="small" muted>{platformLabel(d.platform)} post</T>
          <T v="title" style={{ marginTop: space.xs }}>{d.campaign.title}</T>
          <View style={{ marginTop: space.md }}>
            <Badge label={d.on_hold ? 'On hold' : d.status[0].toUpperCase() + d.status.slice(1)} tone={d.on_hold ? 'neutral' : toneFor(d.status)} />
          </View>
          <T style={{ marginTop: space.lg }}>
            {d.views.toLocaleString()} counted views. Earned {d.earned.display}.
          </T>
          <ContentMenu href={d.url} text={d.url} label="Open the post"><T color={colors.accent} style={{paddingVertical:12}}>Open the post</T></ContentMenu>

          <Section title="Timeline">
            {d.timeline.map((t, i) => (
              <Row key={i} title={t.text} subtitle={[when(t.at), t.source].filter(Boolean).join('. ')} />
            ))}
          </Section>

          {d.window_open && (
            <Section title="Report views">
              {d.window_closes_at && <T v="small" muted>You can report views until {when(d.window_closes_at)}.</T>}
              <Field label="Views" value={views} onChangeText={(v) => setViews(v.replace(/\D/g, '').slice(0, 10))} keyboardType="number-pad" />
              <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.md, alignItems: 'center' }}>
                <Button small label={shot ? 'Change screenshot' : 'Add a screenshot'} onPress={pick} />
                {shot && <T v="small" muted>1 screenshot added</T>}
              </View>
              {!!act.error && <T color={colors.danger} style={{ marginTop: space.md }}>{act.error.message}</T>}
              <Button style={{ marginTop: space.lg }} variant="primary" label="Send views" disabled={!views} busy={act.busy} onPress={report} />
            </Section>
          )}
        </>
      )}
    </Screen>
  );
}

export default function Post() {
  const { kind, id } = useLocalSearchParams<{ kind: string; id: string }>();
  return kind === 'review' ? <ReviewPost id={id} /> : <CampaignPost id={id} />;
}
