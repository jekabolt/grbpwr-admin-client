import { describe, expect, it } from 'vitest';
import { printedSpans } from './source-span';
const p = (x: number, y: number) => ({ x, y });
const ring = [p(-15, 0), p(-6, 0), p(-2, 0), p(0, 2), p(0, 6), p(0, 15), p(-15, 15)];
const printed = [p(-15, 0), p(0, 0), p(0, 15)];
describe('printed stroke review', () => {
  it('splices between anchors on either traversal of the outline and stroke', () => {
    for (const outline of [ring, ring.slice().reverse()])
      for (const line of [printed, printed.slice().reverse()]) {
        const [option] = printedSpans(outline, p(-1, 1), [line], [printed]);
        expect(option?.patch).toContainEqual(p(0, 0));
        expect(option.points).toContainEqual(p(-15, 15));
      }
  });
  it('refuses the invisible extension of a tiled PDF path', () => {
    expect([
      ...printedSpans(
        ring,
        p(-1, 1),
        [printed],
        [
          [p(-15, 0), p(-5, 0)],
          [p(0, 5), p(0, 15)],
        ],
      ),
    ]).toEqual([]);
  });
});
