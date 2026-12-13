import { Platform } from 'react-native';

let initialized = false;
let token: string | null = null;
export function getPreviewToken(): string | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  if (!initialized) {
    initialized = true;
    const url = new URL(window.location.href);
    token = url.searchParams.get('preview');
    try {
      if (token !== null) window.sessionStorage.setItem('creator_preview', token);
      else token = window.sessionStorage.getItem('creator_preview');
    } catch { /* The in-memory token still works when browser storage is disabled. */ }
    if (url.searchParams.has('preview')) {
      url.searchParams.delete('preview');
      window.history.replaceState(null, '', url.pathname + url.search + url.hash);
    }
  }
  return token;
}
