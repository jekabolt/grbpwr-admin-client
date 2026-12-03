import { describe, expect, it } from 'vitest';
import type { GuardPage } from '../guard/pdf-ink';
import { restoreDottedSpur } from './dotted-spur';

const pt = (x: number, y: number) => ({ x, y });
const tip = pt(0, 1.5);
const arc = [pt(-1, 0), pt(-0.5, 0.75), tip, pt(0.5, 0.75), pt(1, 0)];
const dots = [pt(-2, 0), arc[0], pt(0, 0), arc[4], pt(2, 0)];
const ring = [pt(-3, 0), dots[0], ...arc, dots[4], pt(3, 0), pt(3, -5), pt(-3, -5)];
const series = (points: typeof dots, base: number) =>
  points.map((p, i) => ({ size: 'S', clip: String(base), op: base + i, sub: 0, marks: [p] }));
const page: GuardPage = {
  pose: {
    file: 'a',
    page: 0,
    widthMm: 30,
    heightMm: 30,
    residualMm: 0,
    toSheet: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 },
  },
  glyphs: [...series(dots, 10), ...series([tip], 30)],
  styles: [],
  strokes: [],
};
describe('printed dots continuing across a single spur', () => {
  it('uses the centre of the missed mark, including across the ring seam', () => {
    for (const dir of [ring, [...ring].reverse()])
      for (let i = 0; i < ring.length; i++) {
        const rotated = [...dir.slice(i), ...dir.slice(0, i)];
        const result = restoreDottedSpur([...rotated, rotated[0]], tip, [page], 'S');
        expect(result?.at(-1)).toEqual(result?.[0]);
        expect(result?.slice(0, -1)).toHaveLength(ring.length - 2);
        expect(result).toContainEqual(dots[2]);
        expect(result).not.toContainEqual(tip);
      }
  });
  it('declines two distinct continuations and ignores unrelated source files and sizes', () => {
    const competing = series(
      dots.map((p, i) => (i === 2 ? pt(0, -0.2) : p)),
      50,
    );
    expect(
      restoreDottedSpur(ring, tip, [{ ...page, glyphs: [...page.glyphs!, ...competing] }], 'S'),
    ).toBeUndefined();
    expect(restoreDottedSpur(ring, tip, [page], 'M')).toBeUndefined();
    expect(restoreDottedSpur(ring, tip, [page], 'S', 'b')).toBeUndefined();
  });
  it('declines a dash spanning the spur with size dots registered on both sides', () => {
    const alternative = [
      ...series([pt(-3, 0), pt(3, 0)], 50),
      {
        op: 56,
        size: 'S',
        clip: '50',
        sub: 0,
        marks: [pt(-1.5, -0.2), pt(0, -0.2), pt(1.5, -0.2)],
      },
    ];
    expect(
      restoreDottedSpur(ring, tip, [{ ...page, glyphs: [...page.glyphs!, ...alternative] }], 'S'),
    ).toBeUndefined();
  });
  it('keeps paint order across the boundary of the local search', () => {
    const glyphs = page.glyphs!.map((g) => ({ ...g, op: g.op * 2 }));
    glyphs.push({ ...glyphs[0], op: 23, marks: [pt(100, 100)] });
    expect(restoreDottedSpur(ring, tip, [{ ...page, glyphs }], 'S')).toBeUndefined();
  });
  it('preserves both arms of a notch printed as marks or a continuous polyline', () => {
    expect(
      restoreDottedSpur(
        ring,
        tip,
        [{ ...page, glyphs: [...page.glyphs!, ...series(arc, 40)] }],
        'S',
      ),
    ).toBeUndefined();
    const stroke = {
      pts: arc,
      closed: false,
      src: { file: 'a', page: 0, op: 50, sub: 0 },
      style: 0,
      clip: { minX: -5, minY: -5, maxX: 5, maxY: 5 },
    };
    expect(
      restoreDottedSpur(
        ring,
        tip,
        [
          {
            ...page,
            strokes: [stroke],
            styles: [
              {
                id: 0,
                fill: false,
                strokeRgb: [0, 0, 0],
                widthMm: 0.3,
                layer: null,
                clip: null,
                dash: null,
              },
            ],
          },
        ],
        'S',
      ),
    ).toBeUndefined();
  });
});
