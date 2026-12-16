export type Block = { kind: 'text'; text: string } | { kind: 'list'; ordered: boolean; items: string[] };
export type Part = { title: string; blocks: Block[] };

/** A lesson as parts: one per heading, each holding paragraphs and lists. Text before the first heading has no title. */
export function lessonParts(md: string): Part[] {
  const parts: Part[] = [{ title: '', blocks: [] }];
  let open: Block | null = null;
  for (const raw of md.split('\n')) {
    const line = raw.trim(), blocks = parts[parts.length - 1].blocks;
    const item = /^(?:[-*]|(\d+)[.)])\s+(.+)$/.exec(line);
    if (!line) { if (open?.kind === 'text') open = null; continue; }
    if (/^#+\s/.test(line)) { parts.push({ title: line.replace(/^#+\s*/, ''), blocks: [] }); open = null; }
    else if (item) {
      const ordered = !!item[1];
      if (open?.kind === 'list' && open.ordered === ordered) open.items.push(item[2]);
      else blocks.push((open = { kind: 'list', ordered, items: [item[2]] }));
    } else if (open?.kind === 'text') open.text += ` ${line}`;
    else blocks.push((open = { kind: 'text', text: line }));
  }
  return parts.filter((p) => p.title || p.blocks.length);
}

/** First sentence as the point, the rest under it. */
export const point = (text: string) => {
  const m = /^(.+?[.!?])\s+(.+)$/s.exec(text.trim());
  return m ? { title: m[1].replace(/\.$/, ''), body: m[2] } : { title: text.trim().replace(/\.$/, ''), body: '' };
};

/** Items kept in the order the team set, under their section. */
export function bySection<X extends { section: string }>(items: X[]) {
  const out: { section: string; items: X[] }[] = [];
  for (const x of items) (out.find((g) => g.section === x.section) ?? out[out.push({ section: x.section, items: [] }) - 1]).items.push(x);
  return out;
}
