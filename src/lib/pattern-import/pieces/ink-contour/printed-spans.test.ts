import { describe, expect, it } from 'vitest';
import type { GuardCubic, IRPath, PtMm, Style } from '../../types';
import type { GuardPage } from '../guard/pdf-ink';
import { nativeSpans, sameAxis, splicePrintedSpans } from './printed-spans';

const pt = (x: number, y: number): PtMm => ({ x, y });
const left = [pt(1, 5), pt(6, 5)],
  right = [pt(11, 10), pt(11, 18)];
const turn = [pt(7, 5), pt(11, 5), pt(11, 9)];
function read(legs: PtMm[][], brackets: PtMm[][] = [left, right], curves: GuardCubic[][] = []) {
  const styles: Style[] = [null, [3, 1]].map((dash, id) => ({
    id,
    dash,
    widthMm: 0.3,
    strokeRgb: [0, 0, 0],
    layer: null,
    fill: false,
    clip: null,
  }));
  const paths: IRPath[] = [...legs, ...brackets].map((pts, id) => ({
    pts,
    id,
    style: id < legs.length ? 0 : 1,
    closed: false,
    src: { file: 'p', page: 0, op: id, sub: 0 },
  }));
  const box = { minX: 0, minY: 0, maxX: 50, maxY: 50 };
  const page: GuardPage = {
    pose: {
      file: 'p',
      page: 0,
      widthMm: 50,
      residualMm: 0,
      heightMm: 50,
      toSheet: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 },
    },
    styles,
    strokes: paths.map((p) => ({ ...p, clip: box, curves: curves[p.id] })),
    printedDashes: [{ size: 'S', dash: [3, 1], width: 0.3 }],
    polygonPaint: { paths, straight: new Set(paths.map((p) => p.id)) },
  };
  return nativeSpans(page).get('S') ?? [];
}
describe('geometric solutions between printed pens', () => {
  it('collapses identical, subdivided and reversed paint between the same anchors', () => {
    const expected = read([turn]);
    expect(expected).toHaveLength(1);
    const split = [pt(9, 5), ...turn.slice(1)];
    for (const variants of [
      [turn, turn],
      [turn, turn.slice().reverse()],
      [turn, [pt(9, 5), turn[0]], split.slice().reverse()],
      [[pt(9, 5), turn[0]], split.slice().reverse()],
    ]) {
      const result = read(variants);
      expect(result).toHaveLength(1);
      expect(sameAxis(result[0].points, expected[0].points)).toBe(true);
    }
  });
  it('matches arbitrarily split cubics with reversed drawing direction using the source controls', () => {
    const [a, d] = [turn[0], turn[2]],
      b = pt(9, 5),
      c = pt(11, 7);
    const mix = (p: PtMm, q: PtMm) => pt(p.x + (q.x - p.x) * 0.37, p.y + (q.y - p.y) * 0.37);
    const u = mix(a, b),
      v = mix(b, c),
      w = mix(c, d),
      x = mix(u, v),
      y = mix(v, w),
      h = mix(x, y);
    const cubic = (c1: PtMm, c2: PtMm) => [{ from: 0, to: 1, c1, c2 }];
    const legs = [
        [a, d],
        [a, h],
        [d, h],
      ],
      curves = [cubic(b, c), cubic(u, x), cubic(w, y)];
    expect(read(legs, [left, right], curves)).toHaveLength(1);
    expect(
      read(legs, [left, right], [curves[0], cubic(u, pt(x.x, x.y + 0.0005)), curves[2]]),
    ).toHaveLength(0);
  });
  it('compares a split identifying pen through its full exit', () => {
    const split = pt(11, 11);
    const result = read([turn], [left, right, [split, right[0]], [split, right[1]]]);
    expect(result).toHaveLength(1);
    expect(sameAxis(result[0].points, read([turn])[0].points)).toBe(true);
  });
  it('holds a shifted axis and alternatives with shared entry and exit', () => {
    const shifted = turn.map((p) => pt(p.x + 0.01, p.y + 0.01));
    expect(read([turn, shifted])).toHaveLength(0);
    const detour = [turn[0], pt(8, 5), pt(9, 5.015), pt(10, 5), ...turn.slice(1)];
    expect(read([turn, detour])).toHaveLength(0);
    const branch = [turn[0], pt(10, 5), pt(10, 9)];
    expect(read([turn, branch], [left, right, [pt(10, 10), pt(10, 18)]])).toHaveLength(0);
  });
  it('looks past a shared bracket tip to the first different exit in either direction', () => {
    const other = [right[0], pt(11, 15), pt(13, 18)];
    expect(read([turn], [left, right, other])).toHaveLength(0);
    const incoming = [pt(1, 6), pt(2, 5), left[1]];
    expect(read([turn], [left, incoming, right])).toHaveLength(0);
  });
  it('preserves the full geometry of a unique notch', () => {
    const notch = [turn[0], pt(8, 5), pt(9, 5.65), pt(10, 5), ...turn.slice(1)];
    const result = read([notch, notch.slice().reverse()]);
    expect(result).toHaveLength(1);
    expect(result[0].points).toContainEqual(pt(9, 5.65));
  });
  it('keeps parallel paths distinct in the final splice', () => {
    const ring = [pt(0, 0), pt(20, 0), pt(20, 20), pt(0, 20)];
    const span = { points: [pt(3, 0), pt(7, 0)], ops: [1], page: 0 };
    const shifted = { ...span, points: span.points.map((p) => pt(p.x, p.y + 0.001)) };
    expect(splicePrintedSpans(ring, [span, shifted], 0.3).spans).toHaveLength(0);
  });
});
