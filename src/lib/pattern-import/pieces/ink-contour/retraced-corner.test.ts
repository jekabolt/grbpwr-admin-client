import { describe, expect, it } from 'vitest';
import type { GuardPage } from '../guard/pdf-ink';
import { restoreRetracedCorner } from './retraced-corner';

const pt = (x: number, y: number) => ({ x, y });
const pivot = pt(10, 10),
  misplaced = pt(10, 9.9);
const ring = [pt(15, 10), misplaced, pivot, pt(10, 5), pt(15, 5)];
const clip = { minX: 0, minY: 0, maxX: 30, maxY: 30 };
function native(y = 10): GuardPage {
  const base = {
    strokeRgb: [0, 0, 0] as [number, number, number],
    widthMm: 0.3,
    layer: null,
    fill: false,
    clip: null,
  };
  return {
    pose: {
      file: 'a',
      page: 0,
      widthMm: 30,
      heightMm: 30,
      residualMm: 0,
      toSheet: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 },
    },
    styles: [
      { ...base, id: 0, dash: [2, 1] },
      { ...base, id: 1, dash: null },
    ],
    printedDashes: [{ size: 'S', dash: [2, 1], width: 0.3 }],
    strokes: [
      [pt(10, 2), pt(10, 6)],
      [pt(10, 7), pt(10, y), pt(13, y)],
      [pt(14, y), pt(19, y)],
    ].map((pts, op) => ({
      pts,
      closed: false,
      src: { file: 'a', page: 0, op, sub: 0 },
      style: op === 1 ? 1 : 0,
      clip,
    })),
  };
}
describe('source-backed fill retrace', () => {
  it('removes the false approach to an owned turn in either winding and across the ring seam', () => {
    for (const dir of [ring, [...ring].reverse()])
      for (let i = 0; i < dir.length; i++) {
        const pts = [...dir.slice(i), ...dir.slice(0, i)];
        const result = restoreRetracedCorner([...pts, pts[0]], [native()], 'S')?.points;
        expect(result?.slice(0, -1)).toEqual(pts.filter((p) => p !== misplaced));
        expect(result?.at(-1)).toEqual(result?.[0]);
      }
  });
  it('keeps derived segments away from both the old and new corner', () => {
    const check = (pts: typeof ring) =>
      restoreRetracedCorner(ring, [native()], 'S', undefined, [{ pts }], 0.3);
    expect(check([pt(14, 4), pt(15, 4)])?.points).toEqual(ring.filter((p) => p !== misplaced));
    expect(check([pt(14, 10.1), pt(15, 10.1)])).toEqual({ at: pivot });
  });
  it('keeps unresolved reversals for review and leaves a real notch alone', () => {
    const competing = native(10.1);
    expect(restoreRetracedCorner(ring, [native(), competing], 'S')).toEqual({ at: pivot });
    const clipped = native();
    clipped.strokes[0].clip = { ...clip, maxY: 3 };
    for (const pages of [[], [clipped]])
      expect(restoreRetracedCorner(ring, pages, 'S')).toEqual({ at: pivot });
    expect(restoreRetracedCorner(ring, [native()], 'M')).toEqual({ at: pivot });
    expect(
      restoreRetracedCorner([ring[0], pt(10.001, 9.9), ...ring.slice(2)], [native()], 'S'),
    ).toBeUndefined();
  });
  it('moves a false tip only when distinct size glyphs support both clipped arms', () => {
    const page = native();
    page.strokes = [];
    const shared = [pt(10.5, 10.5), pt(9.5, 9.5)];
    page.glyphClips = {
      horizontal: { box: clip, masks: [[...shared, pt(5, 9.5), pt(5, 10.5)]] },
      vertical: { box: clip, masks: [[...shared, pt(9.5, 15), pt(10.5, 15)]] },
    };
    page.glyphs = [pt(6, 10), pt(7, 10), pt(10, 12), pt(10, 13)].map((mark, i) => ({
      op: i,
      sub: 0,
      size: 'S',
      clip: i < 2 ? 'horizontal' : 'vertical',
      marks: [mark],
    }));
    const bad = [pt(2, 10), pt(11, 10), pt(10.7, 10), pt(10, 15), pt(2, 15)];
    expect(restoreRetracedCorner(bad, [page], 'S')?.points).toEqual([
      bad[0],
      pivot,
      ...bad.slice(3),
    ]);
    page.glyphs[3].size = 'M';
    expect(restoreRetracedCorner(bad, [page], 'S')).toEqual({ at: bad[1] });
  });
});
