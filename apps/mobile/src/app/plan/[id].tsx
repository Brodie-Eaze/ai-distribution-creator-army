import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { DraftMedia } from '../../components/draft-media';
import { Enter } from '../../components/glow';
import { SectionHead } from '../../components/home';
import { platformLabel } from '../../components/kit';
import { PillButton, useCopyFlash } from '../../components/pill';
import { dayLabel, keepTogether } from '../../lib/format';
import { useAction, useApi } from '../../lib/hooks';
import { useSession } from '../../lib/session';
import type { PlanPiece } from '../../lib/types';
import { Button, colors, Field, haptic, LoadError, Row, Screen, shareText, Skeleton, T, useToast } from '../../ui';

const SEND: Record<string, string> = { make: 'Upload', changes: 'Upload a new version', declined: 'Upload a new version' };

export default function PlanDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { api } = useSession();
  const piece = useApi<PlanPiece>(`/plan/${id}`);
  const act = useAction();
  const toast = useToast();
  const [copied, copy] = useCopyFlash(true);
  const [url, setUrl] = useState('');
  const d = piece.data;
  const posted = async () => {
    const r = await act.run(() => api.post<PlanPiece>(`/plan/${id}/posted`, { url: url.trim() }));
    if (r) { piece.replace(r); haptic.success(); toast('Marked as posted'); }
  };
  return (
    <Screen edges={['bottom']} onRefresh={piece.refresh} refreshing={piece.refreshing}>
      <Stack.Screen options={{ title: '', headerLargeTitleEnabled: false }} />
      <LoadError error={piece.error} updatedAt={piece.updatedAt} onRetry={piece.refresh} />
      {!d ? piece.loading && <Skeleton hero lines={6} /> : (
        <>
          {d.files.length > 0 && <Enter style={{ marginBottom: 16 }}><DraftMedia files={d.files} /></Enter>}
          <Enter>
            <T v="small" muted>{[d.label, platformLabel(d.platform), d.due && d.state !== 'posted' ? `Due ${dayLabel(d.due + 'T12:00:00')}` : ''].filter(Boolean).join(' · ')}</T>
            <T accessibilityRole="header" style={styles.title}>{keepTogether(d.title)}</T>
          </Enter>
          {d.changes.length > 0 && (
            <Enter i={1} style={styles.panel}>
              <T v="small" muted accessibilityRole="header">Change</T>
              {d.changes.map((c, i) => <T key={i} selectable style={[styles.point, !!i && styles.line]}>{c}</T>)}
            </Enter>
          )}
          {!!d.reason && (
            <Enter i={1} style={styles.panel}>
              <T v="small" muted accessibilityRole="header">Declined</T>
              <T selectable style={styles.words}>{d.reason}</T>
            </Enter>
          )}
          {!!d.caption && (
            <Enter i={2} style={styles.panel}>
              <T selectable style={styles.words}>{d.caption}</T>
              {!!d.link && <T selectable muted style={{ marginTop: 10 }}>{d.link}</T>}
            </Enter>
          )}
          {!!d.copy_text && (
            <View style={styles.pair}>
              <PillButton style={{ flex: 1 }} label="Copy caption" doneLabel="Copied" done={copied} onPress={() => void copy(d.copy_text!)} />
              <PillButton variant="glass" label="Share" style={{ width: 112 }} onPress={() => void shareText(d.copy_text!)} />
            </View>
          )}
          {d.state === 'approved' && (
            <View style={{ marginTop: 14, gap: 12 }}>
              <Field label="Link to your post" value={url} onChangeText={setUrl} autoCapitalize="none" autoCorrect={false} keyboardType="url" textContentType="URL" placeholder="https://" returnKeyType="done" error={act.error?.message} />
              <Button label="Mark as posted" disabled={!url.trim()} busy={act.busy} onPress={() => void posted()} />
            </View>
          )}
          {!!d.post_url && <PillButton variant="glass" style={{ marginTop: 18 }} label="Open your post" onPress={() => void Linking.openURL(d.post_url!)} />}
          {d.brief !== 'Own idea' && (
            <Enter i={3} style={styles.panel}>
              <T v="small" muted accessibilityRole="header">Brief</T>
              <T selectable style={styles.words}>{d.brief}</T>
            </Enter>
          )}
          {!!d.kit && <View style={{ marginTop: 10 }}><Row first title={d.kit.title} subtitle="Content kit" onPress={() => router.push(`/kit/${d.kit!.id}`)} /></View>}
          {!!SEND[d.state] && (
            <View style={{ marginTop: 22 }}>
              <PillButton label={d.ready ? SEND[d.state] : 'Finish setup'} onPress={() => router.push(d.ready ? { pathname: '/send', params: { item: d.id, ...(d.state === 'make' ? { pick: '1' } : {}) } } : '/home')} />
            </View>
          )}
          {d.earlier.length > 0 && (
            <Enter i={4}>
              <SectionHead title="Earlier versions" />
              {d.earlier.map((v) => (
                <View key={v.version} style={styles.past}>
                  <T v="small" muted>{`Version ${v.version} · ${v.label}`}</T>
                  <T selectable style={styles.words}>{v.reason}</T>
                </View>
              ))}
            </Enter>
          )}
        </>
      )}
    </Screen>
  );
}

const line = { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.14)' };
const styles = StyleSheet.create({
  title: { marginTop: 6, fontSize: 17, lineHeight: 22, fontWeight: '600', letterSpacing: -0.2 },
  words: { color: 'rgba(255,255,255,0.86)', lineHeight: 22 },
  panel: { marginTop: 12, padding: 14, gap: 6, borderRadius: 14, borderCurve: 'continuous', backgroundColor: colors.charcoal },
  point: { paddingVertical: 10, fontSize: 15, lineHeight: 21 },
  line: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.14)' },
  pair: { flexDirection: 'row', gap: 10, marginTop: 18 },
  past: { paddingVertical: 12, gap: 4, ...line },
});
