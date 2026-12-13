import { BlurView } from 'expo-blur';
import { Stack, useLocalSearchParams } from 'expo-router';
import { Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Enter } from '../../components/glow';
import { GlassChip, Photo } from '../../components/kit-ui';
import { kitChip, kitImage, platformLabel } from '../../components/kit';
import { PillButton, useCopyFlash } from '../../components/pill';
import { reminderTimes, shortLink } from '../../lib/format';
import { useApi } from '../../lib/hooks';
import { remindToPost } from '../../lib/notifications';
import type { KitItem } from '../../lib/types';
import { choose, colors, EmptyState, Icon, LoadError, Screen, shareText, Skeleton, T, useToast } from '../../ui';

export default function KitDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  // No single item endpoint in API.md. The list is cached, so this is usually instant.
  const kit = useApi<{ items: KitItem[] }>('/content/kit');
  const [copied, copy] = useCopyFlash(true);
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const item = kit.data?.items.find((k) => k.id === id);
  if (!kit.data) return <Screen edges={[]}><LoadError error={kit.error} updatedAt={kit.updatedAt} onRetry={kit.reload} /><Skeleton hero lines={6} /></Screen>;
  if (!item) return <Screen edges={[]}><EmptyState title="This post is gone." /></Screen>;
  const link = item.copy_text.slice(item.body.length).trim();
  const paras = item.body.split(/\n{2,}/).filter(Boolean);
  const video = item.media_kind === 'video';
  const foot = 12 + 52 + Math.max(insets.bottom, 12);
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Stack.Screen options={{ title: '', headerLargeTitleEnabled: false, headerTransparent: true }} />
      <ScrollView contentInsetAdjustmentBehavior="never" contentContainerStyle={{ paddingBottom: foot + 24 }}>
        <Photo uri={kitImage(item)} label={`Picture for ${item.title}`} style={styles.hero}>
          {video && (
            <BlurView intensity={30} tint="light" style={styles.play}>
              <Icon name="play.fill" size={24} color="#fff" />
            </BlurView>
          )}
          <GlassChip label={kitChip(item)} style={{ position: 'absolute', left: 16, bottom: 16, height: 26, borderRadius: 13, paddingHorizontal: 10 }} />
        </Photo>
        <View style={{ paddingHorizontal: 20 }}>
          <Enter>
            <T v="title" accessibilityRole="header" style={{ marginTop: 18 }}>{item.title}</T>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 20, marginTop: 4 }}>
              {!!item.media_url && (
                <Pressable accessibilityRole="link" onPress={() => Linking.openURL(item.media_url!)} hitSlop={8} style={{ minHeight: 32, justifyContent: 'center' }}>
                  <T muted style={{ fontWeight: '500' }}>{video ? 'Save the video' : 'Save the image'}</T>
                </Pressable>
              )}
              <Pressable accessibilityRole="button" hitSlop={8} style={{ minHeight: 32, justifyContent: 'center' }}
                onPress={() => { const opts = reminderTimes(); choose('Remind me to post', opts.map((o) => o.label), (i) => void remindToPost(item, opts[i].at).then((ok) => toast(ok ? `Reminder set. ${opts[i].label}.` : 'Turn on notifications in Settings'))); }}>
                <T style={{ fontWeight: '600' }}>Remind me</T>
              </Pressable>
            </View>
          </Enter>
          <Enter i={1} style={styles.caption}>
            {paras.map((p, i) => <T key={i} selectable style={{ color: 'rgba(255,255,255,0.9)', marginTop: i ? 12 : 0 }}>{p}</T>)}
            {/^https?:\/\/\S+$/.test(link) && <T muted numberOfLines={1} accessibilityLabel={`Your link ${shortLink(link)}`} style={{ marginTop: 10 }}>{shortLink(link)}</T>}
          </Enter>
          {item.over_limit && <T v="small" color={colors.danger} style={{ marginTop: 10 }}>Too long for {platformLabel(item.platform)} with your link.</T>}
        </View>
      </ScrollView>
      <BlurView intensity={60} tint="dark" style={[styles.foot, { paddingBottom: Math.max(insets.bottom, 12) }]}>
        <PillButton style={{ flex: 1 }} label="Copy caption" doneLabel="Copied" done={copied} onPress={() => void copy(item.copy_text)} />
        <PillButton variant="glass" label="Share" onPress={() => void shareText(item.copy_text)} style={{ width: 112 }} />
      </BlurView>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { width: '100%', aspectRatio: 4 / 5 },
  play: { position: 'absolute', left: '50%', top: '50%', width: 64, height: 64, marginLeft: -32, marginTop: -32, borderRadius: 32, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.3)' },
  caption: { marginTop: 16, padding: 16, borderRadius: 14, borderCurve: 'continuous', backgroundColor: 'rgba(255,255,255,0.06)' },
  foot: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', gap: 10, paddingTop: 12, paddingHorizontal: 20, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.08)' },
});
