import { expect, it } from 'vitest';
import type { GuardPage } from '../guard/pdf-ink';
import { orderedDotSpans } from './ordered-dot-spans';

const origin = { x: 0, y: 0 };
function row(x: number, y: number, start: number) {
  return Array.from({ length: 7 }, (_, i) => ({
    op: start + 5 * i,
    sub: 0,
    size: 'M',
    clip: 'c',
    marks: [{ x: (i - 3) * x || 0, y: (i - 3) * y || 0 }],
  }));
}
function paths(glyphs: NonNullable<GuardPage['glyphs']>) {
  const page = { glyphs, pose: { toSheet: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 } } } as GuardPage;
  return orderedDotSpans([page], 'M', origin);
}
it('retains the independent paint sequences through a crossing of two rows of the same size', () => {
  const a = row(1, 0, 0);
  const b = row(0, 1, 100);
  expect(paths([...a, ...b])).toEqual([a.flatMap((g) => g.marks), b.flatMap((g) => g.marks)]);
});
it('does not bridge a missing dot, a different size or a change of clip', () => {
  const a = row(1, 0, 0);
  expect(paths(a.filter((_, i) => i !== 3))).toEqual([]);
  expect(paths(a.map((g, i) => (i === 3 ? { ...g, size: 'S' } : g)))).toEqual([]);
  expect(paths(a.map((g, i) => (i >= 3 ? { ...g, clip: 'd' } : g)))).toEqual([]);
});
it('follows consecutive dot and dash impressions without reordering marks inside a dash', () => {
  const motifs = [[0], [1, 2, 3], [4], [7, 6, 5], [8], [9, 10, 11]];
  const glyphs = motifs.map((xs, i) => ({
    ...row(1, 0, 0)[0],
    op: 5 * i,
    marks: xs.map((x) => ({ x, y: 0 })),
  }));
  expect(paths(glyphs)).toEqual([Array.from({ length: 12 }, (_, x) => ({ x, y: 0 }))]);
  expect(
    paths(
      glyphs.map((g, i) => (i === 1 ? { ...g, marks: [g.marks[0], g.marks[2], g.marks[1]] } : g)),
    ),
  ).toEqual([]);
});
it('recovers adjacent transpositions and keeps a second nearby row distinct', () => {
  const xs = [0, 2, 1, 3, 5, 4, 6, 8, 7, 9, 10];
  const glyphs = xs.map((x, i) => ({ ...row(1, 0, 0)[0], op: 5 * i, marks: [{ x, y: 0 }] }));
  const other = glyphs.map((g) => ({
    ...g,
    op: g.op + 90,
    marks: g.marks.map((m) => ({ ...m, y: 0.12 })),
  }));
  const result = paths([...glyphs, ...other]);
  expect(result).toHaveLength(2);
  expect(result.map((r) => r.map((p) => p.x))).toEqual(
    [0, 1].map(() => Array.from({ length: 11 }, (_, i) => i)),
  );
});
it('joins repeated stations on tiled copies but retains a divergent continuation', () => {
  const first = row(1, 0, 0);
  const next = first.map((g) => ({
    ...g,
    op: g.op + 100,
    marks: g.marks.map((m) => ({ x: m.x + 2, y: m.y })),
  }));
  expect(paths([...first, ...next])).toEqual([
    Array.from({ length: 9 }, (_, i) => ({ x: i - 3, y: 0 })),
  ]);
  const divergent = next.map((g, i) =>
    i >= 4 ? { ...g, marks: g.marks.map((m) => ({ ...m, y: 0.12 })) } : g,
  );
  expect(paths([...first, ...divergent])).toHaveLength(2);
});
