import { BlurView } from 'expo-blur';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Enter, Press } from '../../components/glow';
import { shareFile } from '../../components/draft-media';
import { Photo } from '../../components/kit-ui';
import { kitImage, platformLabel } from '../../components/kit';
import { PillButton, useCopyFlash } from '../../components/pill';
import { keepTogether, reminderTimes } from '../../lib/format';
import { useApi } from '../../lib/hooks';
import { remindToPost } from '../../lib/notifications';
import type { KitItem } from '../../lib/types';
import { choose, ClockStrip, colors, EmptyState, haptic, Icon, LoadError, Screen, shareText, SIDE, Skeleton, T, useToast } from '../../ui';

export default function KitDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  // No single item endpoint in API.md. The list is cached, so this is usually instant.
  const kit = useApi<{ items: KitItem[] }>('/content/kit');
  const [copied, copy] = useCopyFlash(true);
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { width, height } = useWindowDimensions();
  const [pic, setPic] = useState<{ width: number; height: number } | null>(null);
  const item = kit.data?.items.find((k) => k.id === id);
  if (!kit.data) return <Screen edges={[]}><LoadError error={kit.error} updatedAt={kit.updatedAt} onRetry={kit.reload} /><Skeleton hero lines={6} /></Screen>;
  if (!item) return <Screen edges={[]}><EmptyState title="This post is gone." action={<PillButton label="See the content kit" onPress={() => router.replace('/kit')} />} /></Screen>;
  const parts = item.parts?.length ? item.parts : [{ label: 'Caption', text: item.body }];
  const video = item.media_kind === 'video';
  const foot = 12 + 36 + Math.max(insets.bottom, 12);
  const more = () => {
    const acts = [
      !!item.media_url && [video ? 'Save the video' : 'Save the image', () => { toast('Getting the file'); void shareFile(item.media_url!, item.media_url!.split('/').pop()!).then((ok) => { if (!ok) toast('That file did not download. Try again.'); }); }] as const,
      ['Share the caption', () => void shareText(item.copy_text)] as const,
      ['Remind me to post', () => { const opts = reminderTimes(); choose('Remind me to post', opts.map((o) => o.label), (i) => void remindToPost(item, opts[i].at).then((ok) => toast(ok ? `Reminder set. ${opts[i].label}.` : 'Turn on notifications in Settings'))); }] as const,
    ].filter((x) => !!x);
    choose(item.title, acts.map(([l]) => l), (i) => setTimeout(acts[i][1], 350));
  };
  // A picture keeps its own shape. With none to show, a video still gets a frame to press.
  const shape = pic ? Math.max(pic.width / pic.height, 0.5) : kitImage(item) ? 1 : 16 / 10, wide = width - SIDE * 2, tall = Math.min(wide / shape, height * 0.56);
  // One plain caption needs no name above it. A part the team named keeps its name.
  const plain = parts.filter((x) => x.label !== 'Your link').length < 2;
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Stack.Screen options={{ title: '', headerRight: () => <Press accessibilityRole="button" accessibilityLabel="More" onPress={more} style={styles.more}><Icon name="ellipsis" size={18} /></Press> }} />
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ paddingHorizontal: SIDE, paddingTop: 8, paddingBottom: foot + 24 }}>
        {/* shortcut: no video player is installed in the app, so a video plays in the browser sheet. Add expo-video to play it here. */}
        <Press accessibilityRole={video && item.media_url ? 'button' : undefined} accessibilityLabel={video ? `Play ${item.title}` : undefined} disabled={!video || !item.media_url} onPress={() => { haptic.light(); void WebBrowser.openBrowserAsync(item.media_url!); }}>
          <Photo whole uri={kitImage(item)} onSize={setPic} label={`Picture for ${item.title}`} style={{ width: Math.min(wide, tall * shape), height: tall, alignSelf: 'center', borderRadius: 14, borderCurve: 'continuous' }}>
            {video && <View style={styles.middle}><View style={styles.play}><Icon name="play.fill" size={20} color="#fff" /></View></View>}
          </Photo>
        </Press>
        <T accessibilityRole="header" style={styles.title}>{keepTogether(item.title)}</T>
        <Enter i={1} style={styles.panel}>
          {parts.map((x, i) => (
            <View key={x.label + i} style={[styles.part, !!i && styles.line]}>
              {(!plain || x.label !== 'Caption') && <T v="small" muted accessibilityRole="header">{x.label}</T>}
              <T selectable style={styles.words}>{keepTogether(x.text)}</T>
            </View>
          ))}
        </Enter>
        {item.over_limit && <T v="small" color={colors.danger} style={{ marginTop: 10 }}>Too long for {platformLabel(item.platform)} with your link.</T>}
      </ScrollView>
      <ClockStrip />
      <BlurView intensity={60} tint="dark" style={[styles.foot, { paddingBottom: Math.max(insets.bottom, 12) }]}>
        <PillButton style={{ flex: 1 }} label="Copy caption" doneLabel="Copied" done={copied} onPress={() => void copy(item.copy_text)} />
        <PillButton variant="glass" style={{ flex: 1 }} label="Upload your version" onPress={() => router.push({ pathname: '/send', params: { pick: '1', ...(item.platform === 'any' ? {} : { platform: item.platform }) } })} />
      </BlurView>
    </View>
  );
}

const styles = StyleSheet.create({
  middle: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  play: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.2)' },
  title: { marginTop: 14, marginBottom: 2, fontSize: 17, lineHeight: 22 },
  part: { paddingVertical: 12, gap: 4 },
  line: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.14)' },
  more: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  panel: { marginTop: 12, paddingHorizontal: 14, borderRadius: 14, borderCurve: 'continuous', backgroundColor: colors.charcoal },
  words: { color: 'rgba(255,255,255,0.92)', fontSize: 14, lineHeight: 21 },
  foot: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', gap: 8, paddingTop: 12, paddingHorizontal: 20, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.08)' },
});
