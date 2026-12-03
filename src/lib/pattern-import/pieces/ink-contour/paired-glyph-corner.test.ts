import { describe, expect, it } from 'vitest';
import type { PtMm } from '../../types';
import type { GuardPage } from '../guard/pdf-ink';
import { pairedGlyphCorner } from './paired-glyph-corner';

const pt = (x: number, y: number): PtMm => ({ x, y });
const at = pt(10, 10);
const ring = [pt(9.55, 10), pt(4, 10), pt(4, 4), pt(10, 4), pt(10, 9.55)];
function source(): GuardPage {
  const box = { minX: 0, maxX: 20, minY: 0, maxY: 20 };
  const mask = [pt(1, 1), pt(19, 1), pt(19, 19), pt(1, 19)];
  const axes = [
    [pt(9, 10), at, pt(10.2, 10.2)],
    [pt(10, 9), at, pt(9.8, 10.2)],
  ];
  const clips = ['x', 'y'];
  return {
    pose: {
      file: 'test',
      page: 0,
      widthMm: 20,
      heightMm: 20,
      residualMm: 0,
      toSheet: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 },
    },
    styles: clips.map((clip, id) => ({
      id,
      clip,
      layer: null,
      fill: false,
      strokeRgb: [0, 0, 0],
      widthMm: 0.3,
      dash: null,
    })),
    glyphClips: { x: { box, masks: [mask] }, y: { box, masks: [mask] } },
    strokes: axes.map((pts, i) => ({
      src: { op: i, sub: 0, file: 'test', page: 0 },
      style: i,
      clip: box,
      closed: false,
      pts,
    })),
    glyphs: [
      ...axes.map((marks, op) => ({ marks, clip: clips[op], size: 'S', op, sub: 0 })),
      ...[pt(8, 10), pt(7, 10), pt(10, 8), pt(10, 7)].map((p, i) => ({
        op: i + 2,
        size: 'S',
        sub: 0,
        marks: [p],
        clip: i % 2 ? undefined : clips[Math.floor(i / 2)],
      })),
    ],
  };
}
const repair = (page: GuardPage) => pairedGlyphCorner(ring, at, [page], 'S', 'test', 0.3);
describe('two clipped size axes meeting at a missed printed corner', () => {
  it('uses the single outgoing row of each print to rejoin a bevelled outline', () => {
    const result = repair(source());
    expect(result).toContainEqual(at);
    expect(result).toContainEqual(pt(9, 10));
    expect(result).toContainEqual(pt(10, 9));
    expect(result).not.toContainEqual(ring[0]);
  });
  it('refuses another continuation, a competing aligned row and marks of another size', () => {
    for (const points of [
      [pt(11, 11), pt(12, 12)],
      [pt(8, 10.02), pt(7, 10.02)],
    ]) {
      const page = source();
      page.glyphs!.push(...points.map((p, i) => ({ op: 20 + i, sub: 0, size: 'S', marks: [p] })));
      expect(repair(page)).toBeUndefined();
    }
    const page = source();
    page.glyphs![3].size = 'M';
    expect(repair(page)).toBeUndefined();
  });
  it('refuses a second print or a missing original clip', () => {
    const page = source();
    page.glyphs!.push({ ...page.glyphs![0] });
    expect(repair(page)).toBeUndefined();
    const hidden = source();
    hidden.glyphClips = undefined;
    expect(repair(hidden)).toBeUndefined();
  });
});
