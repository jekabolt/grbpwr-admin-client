export const stickyStrip = (item: { width: number; height: number }) =>
  Math.min(24, item.width / 8, item.height / 8);
export const stickyPlaceholder = 'Write a note or\n@mention a teammate';

export type TextMark = { from: number; to: number; kind: 'bold' | 'strike' | 'link'; url?: string };
export function linkUrl(text: string) {
  try {
    const u = new URL(text);
    return ['http:', 'https:', 'mailto:'].includes(u.protocol) ? u.href : undefined;
  } catch {
    return undefined;
  }
}
export function toggleMark(marks: TextMark[], mark: TextMark) {
  if (mark.to <= mark.from) return marks;
  const enabled = marks.some((m) => m.kind === mark.kind && m.from <= mark.from && m.to >= mark.to);
  const kept = marks.flatMap((m) => {
    if (m.kind !== mark.kind || m.to <= mark.from || m.from >= mark.to) return [m];
    return [
      { ...m, to: Math.min(m.to, mark.from) },
      { ...m, from: Math.max(m.from, mark.to) },
    ].filter((p) => p.from < p.to);
  });
  return enabled && mark.kind !== 'link' ? kept : [...kept, mark];
}
export function adjustMarks(old: string, next: string, marks?: TextMark[]) {
  if (!marks?.length || old === next) return marks;
  let start = 0,
    suffix = 0;
  while (start < old.length && start < next.length && old[start] === next[start]) start++;
  while (
    suffix < old.length - start &&
    suffix < next.length - start &&
    old[old.length - 1 - suffix] === next[next.length - 1 - suffix]
  )
    suffix++;
  const delta = next.length - old.length,
    end = old.length - suffix;
  const shift = (i: number) => (i <= start ? i : i >= end ? i + delta : start);
  return marks
    .map((m) => ({ ...m, from: shift(m.from), to: shift(m.to) }))
    .filter((m) => m.from < m.to);
}

/** FigJam's text sizes, in board units; any other number is a custom size. */
export const textSizes = { XS: 12, S: 16, M: 24, L: 40, XL: 64, XXL: 96 } as const;
export const textSize = (item: { fontSize?: number }) => item.fontSize ?? textSizes.S;
/** Keep the textarea and the SVG caption on the same baseline, including the default size. */
export const textStyle = (item: { fontSize?: number; kind?: string }) => ({
  fontSize: textSize(item),
  lineHeight: item.fontSize || item.kind === 'sticky' || item.kind === 'text' ? 1.4 : undefined,
});

type Marked = { text: string; marks?: TextMark[] };
/** The toolbar's state of a mark: on when it covers the whole text. */
export const markedAll = ({ text, marks = [] }: Marked, kind: TextMark['kind']) =>
  !!text && marks.some((m) => m.kind === kind && m.from <= 0 && m.to >= text.length);
/** The toolbar's B and S: the whole text, toggled as one. */
export const toggleAll = (item: Marked, kind: 'bold' | 'strike') =>
  toggleMark(item.marks ?? [], { kind, from: 0, to: item.text.length });
/** The toolbar's link: the whole text links to the URL, or to nothing when it is absent. */
export function linkAll({ text, marks = [] }: Marked, url: string | undefined) {
  const kept = marks.filter((m) => m.kind !== 'link');
  return url && text ? [...kept, { kind: 'link' as const, from: 0, to: text.length, url }] : kept;
}

const LIST = /^(\s*)(?:• |\d+\. )?/;
export const bulleted = ({ text }: Marked) => text.split('\n').every((line) => /^\s*• /.test(line));
/** The toolbar's list button: every line gains a bullet, or all bullets go; marks keep their words. */
export function toggleBullets(item: Marked): Marked {
  const on = !bulleted(item);
  // Per line: where its old prefix ends, and how far everything after it moves.
  const lines: { from: number; end: number; start: number; delta: number }[] = [];
  let from = 0,
    delta = 0;
  const text = item.text
    .split('\n')
    .map((line) => {
      const [prefix, spaces] = line.match(LIST)!;
      const next = on ? `${spaces}• ` : spaces;
      const start = from + delta;
      delta += next.length - prefix.length;
      lines.push({ from, end: from + prefix.length, start, delta });
      from += line.length + 1;
      return next + line.slice(prefix.length);
    })
    .join('\n');
  // A line's start stays its start, so a mark over the whole text still covers it; any other
  // index inside an old prefix lands where the new prefix ends.
  const move = (i: number) => {
    const line = lines.findLast((l) => l.from <= i) ?? lines[0];
    return i === line.from ? line.start : Math.max(i, line.end) + line.delta;
  };
  return {
    text,
    marks: item.marks
      ?.map((m) => ({ ...m, from: move(m.from), to: move(m.to) }))
      .filter((m) => m.from < m.to),
  };
}
