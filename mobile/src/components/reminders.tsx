import * as SecureStore from 'expo-secure-store';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { useSession } from '../lib/session';
import type { Me, Notification } from '../lib/types';

const hour = 3600_000;
type Reminder = { post: string; due: number; read: boolean };
const storeOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
const context = createContext({
  due: [] as Reminder[],
  copied: (_post: string) => {},
  read: (_post?: string) => {},
  submitted: (_post: string) => {},
});

export const useReminders = () => useContext(context);

export function reminderRow(r: Reminder, title: string): Notification {
  return {
    id: 'copy-' + r.post, key: 'posted_nudge', title: 'Posted it? Add the link', body: title,
    deep_link: 'creatorarmy://submit?kit=' + encodeURIComponent(r.post),
    created_at: new Date(r.due).toISOString(), read_at: r.read ? new Date(r.due).toISOString() : null,
  };
}

// Keep only the kit ID and read time on the device. Captions and links stay in the API.
export function ReminderProvider({ children }: { children: ReactNode }) {
  const { api, signedIn } = useSession();
  const [items, setItems] = useState<Reminder[]>([]);
  const [now, setNow] = useState(Date.now);
  const queue = useRef(Promise.resolve());
  const generation = useRef(0);
  const owner = useRef('');

  const update = useCallback((change?: (old: Reminder[]) => Reminder[]) => {
    const session = generation.current;
    queue.current = queue.current.then(async () => {
      if (session !== generation.current || !signedIn) return;
      const id = owner.current || (await api.get<Me>('/me')).id;
      if (session !== generation.current) return;
      owner.current = id;
      const key = 'caption_reminders.' + id;
      const previous: Reminder[] = JSON.parse(await SecureStore.getItemAsync(key) ?? '[]');
      const next = change ? change(previous) : previous;
      if (change) await SecureStore.setItemAsync(key, JSON.stringify(next), storeOptions);
      if (generation.current === session) setItems(next);
    }).catch(() => {});
  }, [api, signedIn]);

  useEffect(() => {
    owner.current = '';
    // Discard the previous creator's reminders as soon as their session changes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setItems([]);
    if (signedIn) update();
    const session = generation.current;
    return () => { generation.current = session + 1; };
  }, [signedIn, update]);

  useEffect(() => {
    const active = AppState.addEventListener('change', (state) => {
      if (state === 'active') { setNow(Date.now()); update(); }
    });
    const next = Math.min(...items.filter(r => r.due > now).map(r => r.due));
    const timer = Number.isFinite(next) ? setTimeout(() => setNow(Date.now()), Math.max(0, next - Date.now())) : undefined;
    return () => { clearTimeout(timer); active.remove(); };
  }, [items, now, update]);

  return <context.Provider value={{
    due: signedIn ? items.filter(r => r.due <= now) : [],
    copied: post => update(old => [...old.filter(r => r.post !== post), { post, due: Date.now() + hour, read: false }]),
    read: post => update(old => old.map(r => r.due <= Date.now() && (!post || r.post === post) ? { ...r, read: true } : r)),
    submitted: post => update(old => old.filter(r => r.post !== post)),
  }}>{children}</context.Provider>;
}
