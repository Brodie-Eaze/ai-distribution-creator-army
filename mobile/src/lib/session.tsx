import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createApi, type Api } from './api';
import { clearToken, getToken, setToken } from './auth';
import { config } from './config';
import { Platform } from 'react-native';
import { Image } from 'expo-image';
import { getPreviewToken } from './preview';
import type { KitItem, Me } from './types';

const WARM = ['/content/kit', '/home', '/results?range=30', '/notifications?limit=30', '/me', '/earnings?range=30'];

type Session = {
  api: Api;
  /** undefined while the keychain is read on launch. */
  signedIn: boolean | undefined;
  signIn: (token: string) => Promise<void>;
  signOut: (opts?: { remote?: boolean; notice?: string }) => Promise<void>;
  notice: string | null;
  updateRequired: boolean;
  previewName: string | null;
};

const Ctx = createContext<Session | null>(null);

// In-memory response cache so a revisited screen paints instantly while it refreshes. Holds no PII and is
// dropped on sign out. shortcut: memory only, add the encrypted on-disk cache from DESIGN 2.3 if offline use matters.
export const responseCache = new Map<string, { data: unknown; at: number }>();

export function SessionProvider({ children }: { children: ReactNode }) {
  const [signedIn, setSignedIn] = useState<boolean | undefined>(() => Platform.OS === 'web' && !getPreviewToken() ? false : undefined);
  const [notice, setNotice] = useState<string | null>(null);
  const [updateRequired, setUpdateRequired] = useState(false);
  const [previewName, setPreviewName] = useState<string | null>(null);
  const signingOut = useRef(false);

  const dropSession = useCallback(async (msg: string | null) => {
    responseCache.clear();
    if (Platform.OS !== 'web') await clearToken().catch(() => {});
    setNotice(msg);
    setSignedIn(false);
  }, []);

  const api = useMemo(
    () =>
      // The unauthorized callback reads the sign-out guard only after a request completes.
      // eslint-disable-next-line react-hooks/refs
      createApi({
        baseUrl: config.apiBaseUrl,
        appVersion: config.appVersion,
        getToken,
        getPreviewToken,
        onUnauthorized: () => {
          if (!signingOut.current) dropSession('Please sign in again.');
        },
        onUpdateRequired: () => setUpdateRequired(true),
      }),
    [dropSession],
  );

  useEffect(() => {
    if (Platform.OS === 'web') {
      if (!getPreviewToken()) return;
      api.get<Me>('/me').then(me => { setPreviewName(me.display_name); setSignedIn(true); }).catch(() => {
        setNotice('This preview is unavailable or expired. Open a new preview from the console.'); setSignedIn(false);
      });
      return;
    }
    getToken().then((t) => setSignedIn(!!t));
  }, [api]);

  // Warm every tab's first request once signed in, so switching tabs paints at once. Creative images too.
  useEffect(() => {
    if (!signedIn) return;
    for (const path of WARM) {
      if (responseCache.has(path)) continue;
      api.get<unknown>(path).then((data) => {
        responseCache.set(path, { data, at: Date.now() });
        if (path === '/content/kit') {
          for (const k of (data as { items?: KitItem[] }).items ?? []) if (k.image_url) Image.prefetch(k.image_url, 'disk').catch(() => {});
        }
      }).catch(() => {});
    }
  }, [api, signedIn]);

  const signIn = useCallback(async (token: string) => {
    await setToken(token);
    setNotice(null);
    setSignedIn(true);
  }, []);

  const signOut = useCallback(
    async (opts: { remote?: boolean; notice?: string } = {}) => {
      if (Platform.OS === 'web') { setNotice('Preview only. Nothing was changed.'); return; }
      signingOut.current = true;
      if (opts.remote !== false) await api.post('/auth/sign-out').catch(() => {});
      await dropSession(opts.notice ?? null);
      signingOut.current = false;
    },
    [api, dropSession],
  );

  const value = useMemo(
    () => ({ api, signedIn, signIn, signOut, notice, updateRequired, previewName }),
    [api, signedIn, signIn, signOut, notice, updateRequired, previewName],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): Session {
  const s = useContext(Ctx);
  if (!s) throw new Error('useSession outside SessionProvider');
  return s;
}
