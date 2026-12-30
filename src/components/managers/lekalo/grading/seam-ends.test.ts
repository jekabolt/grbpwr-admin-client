import { expect, it } from 'vitest';
import { compareEnds, readEnd, type EndInput } from './seam-ends';
import { dist } from 'lib/grade-map/geom';
import type { ShirtPoint } from '../fixture';

const pt = (x: number, y: number) => ({ x, y });
function panel(direction: number, bottom: number, side: number, slope = 0) {
  return {
    sewing: [pt(0, 0), pt(direction * 80, slope * 80), pt(direction * 80, 110), pt(0, 110)],
    seam: [pt(0, 0), pt(0, 110)],
    cut: [
      pt(-direction * side, -bottom),
      pt(direction * 90, -bottom),
      pt(direction * 90, 120),
      pt(-direction * side, 120),
    ],
  };
}
function rotate(data: EndInput) {
  const turn = (p: ShirtPoint) => pt(-p.y + 302, p.x - 57);
  return { cut: data.cut.map(turn), sewing: data.sewing!.map(turn), seam: data.seam.map(turn) };
}
it('detects a cut step independently of a turn and seam allowance after alignment', () => {
  const a = panel(1, 12, 8),
    b = rotate(panel(-1, 16, 10, Math.tan(Math.PI / 6)));
  const check = compareEnds(a, b)!;
  expect(check.step).toBeCloseTo(4, 8);
  expect(check.angle).toBeCloseTo(30, 8);
  expect(check.a.width?.length).toBeCloseTo(8, 8);
  expect(check.b.width?.length).toBeCloseTo(10, 8);
  expect(dist(check.a.end.point, check.pose.movePoint(check.b.end.point))).toBeCloseTo(4, 8);
  expect(compareEnds(b, a)?.step).toBeCloseTo(-4, 8);
  expect(
    compareEnds({ ...a, seam: [...a.seam].reverse() }, { ...b, seam: [...b.seam].reverse() })
      ?.angle,
  ).toBeCloseTo(0, 8);
});
it('does not imply a correction when contours meet, are missing or face the same way', () => {
  const a = panel(1, 10, 10),
    b = panel(-1, 10, 10);
  expect(compareEnds(a, b)?.step).toBeCloseTo(0, 8);
  expect(compareEnds(a, b)?.angle).toBeCloseTo(0, 8);
  expect(compareEnds(a, rotate(a))).toBeUndefined();
  expect(readEnd({ ...a, sewing: undefined })).toBeUndefined();
  expect(readEnd({ ...a, seam: [pt(0, 5), pt(0, 100)] })).toBeUndefined();
  expect(readEnd({ ...a, seam: [pt(0, 0), pt(0, 7)] })?.width).toBeUndefined();
  expect(readEnd({ ...a, cut: a.sewing })?.end.length).toBe(0);
  expect(readEnd({ ...a, cut: b.cut.map((p) => pt(p.x + 400, p.y)) })).toBeUndefined();
});
