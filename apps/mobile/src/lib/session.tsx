import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createApi, type Api } from './api';
import { clearToken, getToken, setToken } from './auth';
import { config } from './config';

type Session = {
  api: Api;
  /** undefined while the keychain is read on launch. */
  signedIn: boolean | undefined;
  signIn: (token: string) => Promise<void>;
  signOut: (opts?: { remote?: boolean; notice?: string }) => Promise<void>;
  notice: string | null;
  updateRequired: boolean;
};

const Ctx = createContext<Session | null>(null);

// In-memory response cache so a revisited screen paints instantly while it refreshes. Holds no PII and is
// dropped on sign out. shortcut: memory only, add the encrypted on-disk cache from DESIGN 2.3 if offline use matters.
export const responseCache = new Map<string, { data: unknown; at: number }>();

export function SessionProvider({ children }: { children: ReactNode }) {
  const [signedIn, setSignedIn] = useState<boolean | undefined>(undefined);
  const [notice, setNotice] = useState<string | null>(null);
  const [updateRequired, setUpdateRequired] = useState(false);
  const signingOut = useRef(false);

  const dropSession = useCallback(async (msg: string | null) => {
    responseCache.clear();
    await clearToken().catch(() => {});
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
        onUnauthorized: () => {
          if (!signingOut.current) dropSession('Please sign in again.');
        },
        onUpdateRequired: () => setUpdateRequired(true),
      }),
    [dropSession],
  );

  useEffect(() => {
    getToken().then((t) => setSignedIn(!!t));
  }, []);

  const signIn = useCallback(async (token: string) => {
    await setToken(token);
    setNotice(null);
    setSignedIn(true);
  }, []);

  const signOut = useCallback(
    async (opts: { remote?: boolean; notice?: string } = {}) => {
      signingOut.current = true;
      if (opts.remote !== false) await api.post('/auth/sign-out').catch(() => {});
      await dropSession(opts.notice ?? null);
      signingOut.current = false;
    },
    [api, dropSession],
  );

  const value = useMemo(
    () => ({ api, signedIn, signIn, signOut, notice, updateRequired }),
    [api, signedIn, signIn, signOut, notice, updateRequired],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): Session {
  const s = useContext(Ctx);
  if (!s) throw new Error('useSession outside SessionProvider');
  return s;
}
