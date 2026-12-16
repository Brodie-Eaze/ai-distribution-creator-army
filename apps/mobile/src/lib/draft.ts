import { useEffect, useRef, useState } from 'react';
import { ApiError, type Api } from './api';
import type { PlanFile } from './types';

/** One video or photo on its way to the team. name is what the server calls it once it is up. */
export type Slide = { key: string; kind: PlanFile['kind']; name?: string; uri?: string; type?: string; label?: string; state: 'waiting' | 'going' | 'done' | 'failed'; part?: number; error?: string; /** Separate posts: this one's own words, and why it did not send. */ caption?: string; unsent?: string };
export const MAX_FILE = 100 * 1024 * 1024;

export const moved = (list: Slide[], key: string, to: number) => {
  const one = list.find((s) => s.key === key), rest = list.filter((s) => s.key !== key);
  return one ? [...rest.slice(0, Math.max(0, to)), one, ...rest.slice(Math.max(0, to))] : list;
};
/** Why Send is off, or '' when it can go. */
export const blocked = (slides: Slide[], caption: string, changes: string[], ticked: boolean[]) =>
  !slides.length ? 'Add a video or photo'
    : slides.some((s) => s.state === 'failed') ? 'Try again or remove the file that did not go up'
      : slides.some((s) => s.state !== 'done') ? 'Your files are going up'
        : !caption.trim() ? 'Add a caption'
          : changes.some((_, i) => !ticked[i]) ? 'Tick each change' : '';
/** The same for separate posts, where every file needs its own words. */
export const blockedEach = (slides: Slide[]) => {
  const bare = slides.filter((s) => !s.caption?.trim()).length;
  return blocked(slides, 'x', [], []) || (bare ? `Add ${bare === 1 ? 'a caption' : `${bare} captions`}` : '');
};
/** Sends each file as its own post, in order. One that is refused stays, with the reason, and the rest still go.
 * Being signed out, offline or over a limit would refuse them all, so that stops the run. The server treats a repeat of the same post as the same post. */
export async function sendEach(slides: Slide[], send: (s: Slide) => Promise<unknown>, sent: (key: string) => void, missed: (key: string, why: string) => void) {
  let ok = 0;
  for (const s of slides) {
    try { await send(s); sent(s.key); ok++; } catch (e) {
      missed(s.key, e instanceof Error && e.message ? e.message : 'That did not send. Try again.');
      if (!(e instanceof ApiError) || [0, 401, 429].includes(e.status) || e.status >= 500) break;
    }
  }
  return ok;
}
export const sendBody = (slides: Slide[], o: { item?: string; platform?: string; caption: string; note: string; changes: string[] }) => ({
  ...(o.item ? { item: o.item } : { platform: o.platform }),
  media: slides.map((s) => s.name!),
  caption: o.caption,
  note: o.note,
  ...Object.fromEntries(o.changes.map((_, i) => ['fixed_' + i, 'on'])),
});

/** Sends files up one at a time, in order, while the creator is still writing. The server takes one at a time from each creator. */
export function uploader(api: Pick<Api, 'upload' | 'post'>, changed: (list: Slide[]) => void, wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))) {
  let list: Slide[] = [], busy = false, current: { key: string; stop: AbortController } | null = null;
  const set = (next: Slide[]) => { list = next; changed(list); };
  const patch = (key: string, p: Partial<Slide>) => set(list.map((s) => (s.key === key ? { ...s, ...p } : s)));
  const has = (key: string) => list.some((s) => s.key === key);
  // The server deletes a file nobody sent after a day, so a failed clean up here is safe to leave.
  const release = (name?: string) => { if (name && !list.some((s) => s.name === name)) api.post('/plan/media/remove', { name }).catch(() => {}); };
  const run = async () => {
    if (busy) return;
    busy = true;
    for (let s = list.find((x) => x.state === 'waiting'); s; s = list.find((x) => x.state === 'waiting')) {
      const { key, uri, type, label } = s, stop = new AbortController();
      current = { key, stop };
      patch(key, { state: 'going', part: 0, error: undefined });
      try {
        let got: PlanFile | undefined;
        for (let n = 0; !got; n++) {
          try { got = await api.upload<PlanFile>('/plan/media', { uri: uri!, type: type!, name: label! }, (part) => patch(key, { part }), stop.signal); }
          catch (e) {
            // The last file may still be closing on the server. A busy evening fills every place, so a full server is waited out for about three minutes.
            const full = e instanceof ApiError && e.status === 503;
            if (!(e instanceof ApiError) || ![409, 503].includes(e.status) || n >= (full ? 20 : 2) || !has(key)) throw e;
            await wait(full ? Math.min(1500 * (n + 1), 10000) + Math.random() * 1000 : 1500);
            if (!has(key)) throw e;
          }
        }
        const name = got.name;
        if (!has(key)) release(name);
        else if (list.some((x) => x.key !== key && x.name === name)) patch(key, { state: 'failed', error: 'This file is already in there.' });
        else patch(key, { state: 'done', name, part: 1 });
      } catch (e) {
        patch(key, { state: 'failed', error: e instanceof ApiError && e.message ? e.message : 'That did not go up. Try again.' });
      }
      current = null;
    }
    busy = false;
  };
  return {
    add: (slides: Slide[]) => { set([...list, ...slides]); void run(); },
    retry: (key: string) => { patch(key, { state: 'waiting' }); void run(); },
    move: (key: string, to: number) => set(moved(list, key, to)),
    remove: (key: string) => {
      const gone = list.find((s) => s.key === key);
      set(list.filter((s) => s.key !== key));
      if (current?.key === key) current.stop.abort();
      if (gone?.uri) release(gone.name);
    },
    write: (key: string, p: Pick<Slide, 'caption' | 'unsent'>) => patch(key, p),
    /** This one is with the team now, so it leaves the list and its file stays on the server. */
    sent: (key: string) => set(list.filter((s) => s.key !== key)),
    /** The server lost these. The ones still on the phone go up again, the rest are named so they can be taken out. */
    lost: (names: string[]) => {
      set(list.map((s) => (s.name && names.includes(s.name) ? { ...s, name: undefined, ...(s.uri ? { state: 'waiting' as const } : { state: 'failed' as const, error: 'This file is no longer here. Remove it.' }) } : s)));
      void run();
    },
    /** Leaving without sending. */
    clear: () => { const was = list; set([]); current?.stop.abort(); was.forEach((s) => s.uri && release(s.name)); },
  };
}

export function useSlides(api: Api) {
  const [slides, setSlides] = useState<Slide[]>([]);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  // State, not a memo: React may drop a memo, and the list of files lives in here.
  // eslint-disable-next-line react-hooks/refs
  const [up] = useState(() => uploader(api, (l) => { if (live.current) setSlides(l); }));
  return { slides, up };
}
