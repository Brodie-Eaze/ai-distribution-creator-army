/** A script as the creator films it, one shot at a time: what to do, then what to say. Words to say are the ones in double quotes. */
export type Shot = { act: string; say: string };
export function shots(script: string): Shot[] {
  const parts = script.split(/(["“][^"“”]+["”])/), out: Shot[] = [];
  let act = '';
  parts.forEach((t, i) => {
    const said = /^["“]([^"“”]+)["”]$/.exec(t);
    // A quote the sentence carries on after, like Type "hello" into a chat box, is part of the direction.
    if (said && !/^\s*[\p{Ll},]/u.test(parts[i + 1] ?? '')) { out.push({ act: /[\p{L}\p{N}]/u.test(act) ? act.trim() : '', say: said[1].trim() }); act = ''; }
    else act += t;
  });
  // Nothing to say in quotes means the whole script is spoken, so it stays as written.
  if (!out.length) return [{ act: '', say: script.trim() }];
  if (/[\p{L}\p{N}]/u.test(act)) out.push({ act: act.trim(), say: '' });
  return out;
}

/** Scripts end with how to mark the post as an ad. That covers the whole post, so it is read before filming and is not a last shot. */
export function plan(script: string): { note: string; list: Shot[] } {
  const list = shots(script), last = list[list.length - 1];
  return list.length > 1 && !last.say && /#ad\b|paid partnership|disclos/i.test(last.act) ? { note: last.act, list: list.slice(0, -1) } : { note: '', list };
}

const within = (n: number, count: number) => Math.max(0, Math.min(count - 1, n));
/** The shot a tap moves to: back on the left side, on anywhere else. It counts from the shot in view, because the edge of the next card can be what was tapped. */
export const tapTo = (x: number, width: number, at: number, count: number) => within(x < width * 0.3 ? at - 1 : at + 1, count);
/** The shot in view once the cards have moved this far. */
export const shotAt = (offset: number, step: number, count: number) => within(Math.round(offset / step), count);
