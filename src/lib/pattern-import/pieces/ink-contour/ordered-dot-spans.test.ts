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
