import { File, Paths } from 'expo-file-system';
import { useEffect, useState } from 'react';
import { Image, ScrollView, Share, StyleSheet, useWindowDimensions, View } from 'react-native';
import { getToken } from '../lib/auth';
import { config } from '../lib/config';
import type { PlanFile } from '../lib/types';
import { colors, Icon, T, useToast } from '../ui';
import { Press } from './glow';

/** Draft files are private, so every request carries the creator's own session. */
export function useDraftSource() {
  const [token, setToken] = useState<string | null>(null);
  useEffect(() => { let on = true; getToken().then((t) => { if (on) setToken(t); }); return () => { on = false; }; }, []);
  return (name: string) => (token ? { uri: `${config.apiBaseUrl}/drafts/${name}`, headers: { Authorization: `Bearer ${token}` } } : undefined);
}

/** Fetches a file and hands it to the phone's own sheet, where Save to Photos is. The copy is cleared afterwards. */
export async function shareFile(uri: string, name: string, headers?: Record<string, string>) {
  const copy = new File(Paths.cache, name);
  try {
    if (copy.exists) copy.delete();
    await File.downloadFileAsync(uri, copy, { headers });
    await Share.share({ url: copy.uri });
    return true;
  } catch {
    return false;
  } finally {
    if (copy.exists) copy.delete();
  }
}

/** The files as sent, one at a time, swiped in order. */
export function DraftMedia({ files }: { files: PlanFile[] }) {
  const source = useDraftSource(), toast = useToast();
  const width = useWindowDimensions().width - 40;
  const [at, setAt] = useState(0);
  // shortcut: no video player is installed in the app, so a sent video opens through the share sheet. Add expo-video to play it in place.
  const open = async (name: string) => {
    const from = source(name);
    if (from && !(await shareFile(from.uri, name, from.headers))) toast('That video did not open. Try again.');
  };
  return (
    <View>
      <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false} scrollEnabled={files.length > 1} style={{ width, borderRadius: 14, borderCurve: 'continuous', backgroundColor: colors.charcoal }}
        onMomentumScrollEnd={(e) => setAt(Math.round(e.nativeEvent.contentOffset.x / width))}>
        {files.map((f, i) => f.kind === 'video' ? (
          <Press key={f.name} accessibilityRole="button" accessibilityLabel={`Open video, ${i + 1} of ${files.length}`} onPress={() => void open(f.name)} style={[styles.one, { width, height: width * 1.25 }]}>
            <View style={styles.play}><Icon name="play.fill" size={22} color="#0a0a0a" /></View>
          </Press>
        ) : (
          <Image key={f.name} accessibilityLabel={`Photo, ${i + 1} of ${files.length}`} source={source(f.name)} resizeMode="contain" style={{ width, height: width * 1.25 }} />
        ))}
      </ScrollView>
      {files.length > 1 && <T v="small" muted center style={{ marginTop: 8 }}>{`${at + 1} of ${files.length}`}</T>}
    </View>
  );
}

const styles = StyleSheet.create({ one: { alignItems: 'center', justifyContent: 'center' }, play: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff' } });
