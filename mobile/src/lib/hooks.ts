import * as Haptics from 'expo-haptics';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from './api';
import { responseCache, useSession } from './session';

/** GET a path, showing the cached copy first. Refetches when the screen regains focus. */
export function useApi<T>(path: string | null) {
  const { api } = useSession();
  const cached = path ? (responseCache.get(path) as { data: T; at: number } | undefined) : undefined;
  const [data, setData] = useState<T | undefined>(cached?.data);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(!cached && !!path);
  const [refreshing, setRefreshing] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<number | null>(cached?.at ?? null);
  const live = useRef(true);
  useEffect(() => () => void (live.current = false), []);

  const load = useCallback(
    async (pull = false) => {
      if (!path) return;
      if (pull) setRefreshing(true);
      try {
        const d = await api.get<T>(path);
        if (!live.current) return;
        const at = Date.now();
        responseCache.set(path, { data: d, at });
        setData(d);
        setUpdatedAt(at);
        setError(null);
      } catch (e) {
        if (live.current) setError(e instanceof ApiError ? e : new ApiError(0, 'offline', 'We could not load this. Pull to try again.'));
      } finally {
        if (live.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [api, path],
  );

  useEffect(() => {
    const c = path ? (responseCache.get(path) as { data: T; at: number } | undefined) : undefined;
    setData(c?.data);
    setUpdatedAt(c?.at ?? null);
    setLoading(!c && !!path);
  }, [path]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const replace = useCallback(
    (d: T) => {
      if (path) responseCache.set(path, { data: d, at: Date.now() });
      setData(d);
    },
    [path],
  );

  return { data, error, loading, refreshing, updatedAt, reload: () => load(false), refresh: () => load(true), replace };
}

/** Runs one change at a time and keeps the server's error text for inline display. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const run = useCallback(async <R,>(fn: () => Promise<R>): Promise<R | undefined> => {
    setBusy(true);
    setError(null);
    try {
      return await fn();
    } catch (e) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      setError(e instanceof ApiError ? e : new ApiError(0, 'error', 'Something went wrong. Try again.'));
      return undefined;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, run, setError };
}
