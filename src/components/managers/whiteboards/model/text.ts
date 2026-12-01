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
