import * as Clipboard from 'expo-clipboard';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import type { KitItem } from './types';

const TYPES: Record<string, string> = { mp4: 'video/mp4', mov: 'video/quicktime', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

/** The creative's photo or video, if it has one. */
export const mediaOf = (k: KitItem) => k.media_url ?? k.image_url ?? null;

/**
 * Shares the creative the way it gets posted: the photo or video goes to the share sheet and the
 * caption with the creator's link is put on the clipboard, because Instagram and TikTok drop text
 * passed alongside a file. Returns 'media' or 'text' so the caller can say what happened.
 */
export async function shareCreative(k: KitItem, shareText: (t: string) => Promise<unknown>): Promise<'media' | 'text'> {
  const url = mediaOf(k);
  if (!url || Platform.OS === 'web' || !(await Sharing.isAvailableAsync())) {
    await shareText(k.copy_text);
    return 'text';
  }
  await Clipboard.setStringAsync(k.copy_text);
  const ext = (url.split('?')[0].match(/\.([a-z0-9]{2,4})$/i)?.[1] ?? (k.media_kind === 'video' ? 'mp4' : 'jpg')).toLowerCase();
  const file = new File(Paths.cache, `creative-${k.id}.${ext}`);
  if (!file.exists) await File.downloadFileAsync(url, file);
  await Sharing.shareAsync(file.uri, { mimeType: TYPES[ext], dialogTitle: k.title });
  return 'media';
}
